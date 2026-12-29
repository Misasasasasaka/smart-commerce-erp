import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasAnyRequiredPermission, requireAuthAndPermission } from "@/lib/auth";

const VALID_ORDER_STATUSES = [
  "PENDING_AUDIT",
  "PENDING_CONFIRM",
  "PENDING_SHIP",
  "PARTIAL_SHIPPED",
  "COMPLETED",
  "CLOSED",
] as const;

type OrderStatus = (typeof VALID_ORDER_STATUSES)[number];

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_AUDIT: ["PENDING_CONFIRM", "PENDING_SHIP", "CLOSED"],
  PENDING_CONFIRM: ["PENDING_SHIP", "CLOSED"],
  PENDING_SHIP: ["PARTIAL_SHIPPED", "COMPLETED", "CLOSED"],
  PARTIAL_SHIPPED: ["COMPLETED"],
  COMPLETED: [],
  CLOSED: [],
};

const STATUS_ZH: Record<string, string> = {
  PENDING_AUDIT: "待审核",
  PENDING_CONFIRM: "待确认",
  PENDING_SHIP: "待发货",
  PARTIAL_SHIPPED: "部分发货",
  COMPLETED: "已完成",
  CLOSED: "已关闭",
};

type OrderBatchSkipCode =
  | "INVALID_TRANSITION"
  | "PENDING_AFTERSALE"
  | "FULLY_REFUNDED"
  | "MISSING_STOCK_EVIDENCE"
  | "CONFLICT"
  | "NOT_FOUND";

interface BatchSkippedItem {
  id: string;
  orderNo: string;
  reason: string;
  currentStatus: OrderStatus | null;
  skipCode: OrderBatchSkipCode;
  suggestedAction: string;
}

function getInvalidTransitionSuggestion(current: OrderStatus, target: OrderStatus): string {
  if (current === target) {
    switch (current) {
      case "PENDING_AUDIT":
        return "订单已处于待审核状态，无需重复操作";
      case "PENDING_CONFIRM":
        return "订单已处于待确认状态，无需重复操作";
      case "PENDING_SHIP":
        return "订单已处于待发货状态，无需重复审核";
      case "PARTIAL_SHIPPED":
        return "订单已处于部分发货状态，无需重复操作";
      case "COMPLETED":
        return "已完成订单无需重复发货";
      case "CLOSED":
        return "订单已关闭，无需重复关闭";
    }
  }

  if (current === "PENDING_AUDIT") {
    if (target === "COMPLETED" || target === "PARTIAL_SHIPPED") {
      return "待审订单请先审核通过（转为待发货）后再发货";
    }
  }

  if (current === "PENDING_CONFIRM") {
    if (target === "COMPLETED" || target === "PARTIAL_SHIPPED") {
      return "待确认订单请先确认（转为待发货）后再发货";
    }
    if (target === "PENDING_AUDIT") {
      return "待确认订单无法退回待审核，请直接确认或关闭订单";
    }
  }

  if (current === "PENDING_SHIP") {
    if (target === "PENDING_AUDIT" || target === "PENDING_CONFIRM") {
      return "待发货订单已完成审核，无需退回，可直接安排发货或关闭";
    }
  }

  if (current === "PARTIAL_SHIPPED") {
    if (target === "CLOSED") {
      return "部分发货订单不支持直接关闭，请先完成剩余发货或前往售后管理处理";
    }
    return "部分发货订单无法退回前置状态，请继续完成剩余发货";
  }

  if (current === "COMPLETED") {
    if (target === "CLOSED") {
      return "已完成订单不支持直接关闭，如需退款请前往售后管理处理";
    }
    if (target === "PARTIAL_SHIPPED") {
      return "已完成订单无需重复发货";
    }
    return "已完成订单已履约结束，无法退回前置状态";
  }

  if (current === "CLOSED") {
    return "已关闭订单不可再次流转，无需执行此操作";
  }

  return `请先将「${STATUS_ZH[current] || current}」订单流转至合法前置状态后再操作`;
}

function isValidStatus(s: unknown): s is OrderStatus {
  return typeof s === "string" && (VALID_ORDER_STATUSES as readonly string[]).includes(s);
}

function toCents(amount: number): number {
  return Math.round(Number(amount || 0) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

interface RemainingShipItem {
  orderItemId: string;
  productId: string;
  productName: string;
  spec: string;
  orderedQuantity: number;
  refundedQuantity: number;
  remainingQuantity: number;
}

/**
 * 按原生稳定绑定（orderItemId / productId / skuCode）计算订单各商品明细的未退款剩余件数，与仓储发货严格一致：
 * - 优先精确匹配 orderItemId（若同时提供 productId/skuCode 则必须一致）；
 * - 其次仅当提供了稳定 productId 或 skuCode 且唯一命中 1 条 OrderItem 时归属；
 * - 绝不凭商品名/规格或单行订单猜测缺失原生绑定的历史售后记录；
 * - 绝不将超量退款（rawRefunded > orderedQuantity）clamp 成合法值，一律 fail-closed 抛出 CONFLICT。
 */
function resolveRemainingShippableItems(order: {
  orderNo: string;
  totalAmount: number;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    spec: string;
    quantity: number;
    product?: { id: string; skuCode: string; name: string; warehouse: string } | null;
  }>;
  afterSales: Array<{
    id: string;
    refundNo: string;
    status: string;
    orderItemId?: string | null;
    productId?: string | null;
    skuCode?: string | null;
    productName: string;
    spec: string;
    quantity: number;
    refundAmount: number;
  }>;
}): RemainingShipItem[] {
  const completed = order.afterSales.filter((a) => a.status === "COMPLETED");
  const refundedByItemId = new Map<string, number>();

  for (const a of completed) {
    if (!Number.isInteger(a.quantity) || a.quantity <= 0) {
      throw new Error(
        `CONFLICT:订单 ${order.orderNo} 售后单 ${a.refundNo} 退款数量非法（${a.quantity}），已按 fail-closed 拦截，请人工核对`
      );
    }

    let matchedItem: (typeof order.items)[number] | null = null;

    if (a.orderItemId) {
      const byId = order.items.find((it) => it.id === a.orderItemId) || null;
      if (byId) {
        const productOk = !a.productId || byId.productId === a.productId;
        const skuOk = !a.skuCode || byId.product?.skuCode === a.skuCode;
        if (productOk && skuOk) {
          matchedItem = byId;
        }
      }
    } else if (a.productId || a.skuCode) {
      const matches = order.items.filter((it) => {
        const productOk = !a.productId || it.productId === a.productId;
        const skuOk = !a.skuCode || it.product?.skuCode === a.skuCode;
        return productOk && skuOk;
      });
      if (matches.length === 1) {
        matchedItem = matches[0];
      }
    }

    if (!matchedItem) {
      throw new Error(
        `CONFLICT:订单 ${order.orderNo} 售后单 ${a.refundNo} 缺少有效稳定明细绑定（orderItemId/productId/skuCode）或存在多行歧义，已按 fail-closed 拦截，请人工核对`
      );
    }

    refundedByItemId.set(matchedItem.id, (refundedByItemId.get(matchedItem.id) || 0) + a.quantity);
  }

  return order.items.map((it) => {
    const rawRefunded = refundedByItemId.get(it.id) || 0;
    if (rawRefunded > it.quantity) {
      throw new Error(
        `CONFLICT:订单 ${order.orderNo} 明细 ${it.id} 累计已完成退款数量（${rawRefunded}）超过下单数量（${it.quantity}），已按 fail-closed 拦截，请人工核对`
      );
    }
    return {
      orderItemId: it.id,
      productId: it.productId,
      productName: it.productName,
      spec: it.spec,
      orderedQuantity: it.quantity,
      refundedQuantity: rawRefunded,
      remainingQuantity: it.quantity - rawRefunded,
    };
  });
}

function makeLedgerNo(prefix: string, seq = 0): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.floor(10000 + Math.random() * 89999);
  return `SL-${prefix}-${datePart}-${rand}${seq > 0 ? `-${seq}` : ""}`;
}

export async function GET(req: NextRequest) {
  try {
    const authResult = await requireAuthAndPermission(req, []);
    if (!authResult.ok) return authResult.response;

    const { user, permissions } = authResult.auth;
    const canViewAllOrders = hasAnyRequiredPermission(permissions, [
      "trade:order",
      "warehouse:shipment",
      "trade:aftersale",
      "trade:member",
    ]);

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL";
    const channel = searchParams.get("channel") || "ALL";
    const paymentMethod = searchParams.get("paymentMethod") || "ALL";
    const region = searchParams.get("region") || "ALL";
    const q = searchParams.get("q")?.trim() || "";
    const requestedUserId = searchParams.get("userId")?.trim() || "";
    const buyerScopeId = canViewAllOrders ? requestedUserId : user.id;

    const where: Record<string, unknown> = {};
    if (buyerScopeId) where.userId = buyerScopeId;
    if (status !== "ALL") where.status = status;
    if (channel !== "ALL") where.channel = channel;
    if (paymentMethod !== "ALL") where.paymentMethod = paymentMethod;
    if (region !== "ALL") where.region = region;
    if (q) {
      where.OR = [
        { orderNo: { contains: q } },
        { customerName: { contains: q } },
        { trackingNo: { contains: q } },
      ];
    }

    const summaryWhere = buyerScopeId ? { userId: buyerScopeId } : {};

    const [orders, allOrders] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          items: { include: { product: { select: { skuCode: true, imageEmoji: true, warehouse: true } } } },
          afterSales: { orderBy: { createdAt: "desc" } },
          user: { select: { id: true, nickname: true, username: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.order.findMany({ where: summaryWhere }),
    ]);

    const activeOrders = allOrders.filter((o) => o.status !== "CLOSED");
    const totalAmount = activeOrders.reduce((s, o) => s + o.totalAmount, 0);
    const shippedAmount = activeOrders
      .filter((o) => ["COMPLETED", "PARTIAL_SHIPPED"].includes(o.status))
      .reduce((s, o) => s + o.totalAmount, 0);

    const counts: Record<string, number> = {
      ALL: allOrders.length,
      PENDING_AUDIT: 0,
      PENDING_CONFIRM: 0,
      PENDING_SHIP: 0,
      PARTIAL_SHIPPED: 0,
      COMPLETED: 0,
      CLOSED: 0,
    };
    const regionMap = new Map<string, number>();
    const channelSet = new Set<string>();
    const paymentSet = new Set<string>();

    for (const o of allOrders) {
      counts[o.status] = (counts[o.status] || 0) + 1;
      if (o.status !== "CLOSED") {
        regionMap.set(o.region, (regionMap.get(o.region) || 0) + o.totalAmount);
      }
      if (o.channel) channelSet.add(o.channel);
      if (o.paymentMethod) paymentSet.add(o.paymentMethod);
    }

    const regionRanking = Array.from(regionMap.entries())
      .map(([reg, amount]) => ({ region: reg, amount }))
      .sort((a, b) => b.amount - a.amount);

    return NextResponse.json({
      orders,
      summary: {
        totalAmount,
        totalCount: allOrders.length,
        shippedAmount,
        unshippedAmount: Math.max(0, totalAmount - shippedAmount),
      },
      counts,
      regionRanking,
      filters: {
        channels: Array.from(channelSet),
        paymentMethods: Array.from(paymentSet),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "查询订单失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// C 端下单（事务内原子扣减库存 + 创建订单 + 写入库存流水与动态，兼容单品与多商品 items）
export async function POST(req: NextRequest) {
  try {
    const authResult = await requireAuthAndPermission(req, []);
    if (!authResult.ok) return authResult.response;

    const { user, permissions } = authResult.auth;
    const canActOnBehalf = hasAnyRequiredPermission(permissions, ["trade:order"]);

    const body = await req.json();
    const {
      productId,
      quantity = 1,
      items: rawItems,
      userId,
      customerName = "青柠气泡水",
      shippingAddr,
      paymentMethod = "微信支付",
    } = body as {
      productId?: string;
      quantity?: number;
      items?: Array<{ productId: string; quantity: number }>;
      userId?: string;
      customerName?: string;
      shippingAddr?: string;
      paymentMethod?: string;
    };

    const lineInputs: Array<{ productId: string; quantity: number }> =
      Array.isArray(rawItems) && rawItems.length > 0
        ? rawItems.map((it) => ({ productId: String(it.productId || ""), quantity: Number(it.quantity) }))
        : [{ productId: String(productId || ""), quantity: Number(quantity) }];

    if (
      lineInputs.length === 0 ||
      lineInputs.some((it) => !it.productId || !Number.isInteger(it.quantity) || it.quantity <= 0)
    ) {
      return NextResponse.json({ error: "商品 ID 或下单数量无效" }, { status: 400 });
    }

    // 合并重复 productId
    const mergedMap = new Map<string, number>();
    for (const it of lineInputs) {
      mergedMap.set(it.productId, (mergedMap.get(it.productId) || 0) + it.quantity);
    }
    const mergedLines = Array.from(mergedMap.entries()).map(([pid, qty]) => ({
      productId: pid,
      quantity: qty,
    }));

    const products = await prisma.product.findMany({
      where: { id: { in: mergedLines.map((l) => l.productId) } },
    });
    const prodMap = new Map(products.map((p) => [p.id, p]));

    for (const line of mergedLines) {
      const prod = prodMap.get(line.productId);
      if (!prod) {
        return NextResponse.json({ error: "商品不存在" }, { status: 404 });
      }
      if (prod.stock < line.quantity) {
        return NextResponse.json({ error: `商品【${prod.name}】库存不足` }, { status: 400 });
      }
    }

    const targetUserId = canActOnBehalf && userId?.trim() ? userId.trim() : user.id;
    const buyer = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!buyer) {
      return NextResponse.json({ error: "买家账号不存在" }, { status: 404 });
    }

    const orderNo = `XL-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 89999)}`;
    const totalAmountCents = mergedLines.reduce(
      (sum, l) => sum + toCents(prodMap.get(l.productId)?.price || 0) * l.quantity,
      0
    );
    const totalAmount = fromCents(totalAmountCents);

    const order = await prisma.$transaction(async (tx) => {
      const ledgerPayloads: Array<{
        skuCode: string;
        productName: string;
        warehouse: string;
        qty: number;
        balanceAfter: number;
      }> = [];

      for (const line of mergedLines) {
        const prod = prodMap.get(line.productId)!;
        const deducted = await tx.product.updateMany({
          where: { id: prod.id, stock: { gte: line.quantity } },
          data: {
            stock: { decrement: line.quantity },
            totalSales: { increment: line.quantity },
          },
        });
        if (deducted.count === 0) {
          throw new Error("INSUFFICIENT_STOCK");
        }
        const freshProd = await tx.product.findUnique({ where: { id: prod.id } });
        ledgerPayloads.push({
          skuCode: prod.skuCode,
          productName: prod.name,
          warehouse: prod.warehouse,
          qty: line.quantity,
          balanceAfter: freshProd?.stock ?? Math.max(0, prod.stock - line.quantity),
        });
      }

      const created = await tx.order.create({
        data: {
          orderNo,
          userId: buyer.id,
          customerName: customerName || buyer.nickname,
          region: buyer.region || "华东区",
          channel: "线上商城",
          paymentMethod,
          totalAmount,
          status: "PENDING_SHIP",
          salesRep: "线上自营",
          shippingAddr: shippingAddr || "上海市浦东新区张江高科技园区",
          items: {
            create: mergedLines.map((line) => {
              const prod = prodMap.get(line.productId)!;
              return {
                productId: prod.id,
                productName: prod.name,
                spec: prod.spec,
                unitPrice: prod.price,
                quantity: line.quantity,
              };
            }),
          },
        },
        include: { items: true },
      });

      for (let i = 0; i < ledgerPayloads.length; i++) {
        const lp = ledgerPayloads[i];
        await tx.stockLedger.create({
          data: {
            ledgerNo: makeLedgerNo("OD", i + 1),
            skuCode: lp.skuCode,
            productName: lp.productName,
            warehouse: lp.warehouse,
            changeType: "ORDER_DEDUCT",
            delta: -lp.qty,
            balanceAfter: lp.balanceAfter,
            refNo: orderNo,
            operator: "系统自动",
          },
        });
      }

      const summaryTitle =
        mergedLines.length === 1
          ? `${prodMap.get(mergedLines[0].productId)!.name} × ${mergedLines[0].quantity}`
          : `${prodMap.get(mergedLines[0].productId)!.name} 等 ${mergedLines.length} 件商品`;

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: "C 端商城新订单",
          detail: `买家【${created.customerName}】下单 ${summaryTitle}，金额 ¥${totalAmount}`,
          timeLabel: "刚刚",
        },
      });

      return created;
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT_STOCK") {
      return NextResponse.json({ error: "商品库存不足，请刷新后重试" }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : "创建订单失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// B 端订单状态流转（严格状态机 + 已完成无运单号仅补录物流 + 取消按未回补差额恢复库存 + 写 ActivityLog）
export async function PATCH(req: NextRequest) {
  try {
    const authResult = await requireAuthAndPermission(req, [
      "trade:order",
      "warehouse:shipment",
    ]);
    if (!authResult.ok) return authResult.response;

    const body = await req.json();
    const {
      id,
      ids,
      status,
      action,
      carrier,
      trackingNo,
      note,
    } = body as {
      id?: string;
      ids?: string[];
      status?: string;
      action?: string;
      carrier?: string;
      trackingNo?: string;
      note?: string;
    };

    const isBackfillTracking = action === "BACKFILL_TRACKING";
    const resolvedStatus = isBackfillTracking ? "COMPLETED" : status;

    if (!isValidStatus(resolvedStatus)) {
      return NextResponse.json({ error: "无效的目标订单状态" }, { status: 400 });
    }

    const isBatch = Array.isArray(ids) && ids.length > 0;
    const targetIds: string[] = isBatch
      ? Array.from(
          new Set(
            ids
              .filter((item): item is string => typeof item === "string")
              .map((item) => item.trim())
              .filter(Boolean)
          )
        )
      : typeof id === "string" && id.trim()
        ? [id.trim()]
        : [];
    if (targetIds.length === 0) {
      return NextResponse.json({ error: "缺少订单 ID" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({
        where: { id: { in: targetIds } },
        include: {
          items: {
            include: {
              product: { select: { id: true, skuCode: true, name: true, warehouse: true } },
            },
          },
          afterSales: true,
        },
      });

      if (orders.length === 0) {
        return {
          notFound: true as const,
          updated: [],
          skipped: [] as BatchSkippedItem[],
        };
      }

      const updated: Array<{
        id: string;
        orderNo: string;
        status: string;
        shippedItems?: RemainingShipItem[];
      }> = [];
      const skipped: BatchSkippedItem[] = [];

      if (isBatch) {
        const foundIds = new Set(orders.map((o) => o.id));
        for (const reqId of targetIds) {
          if (!foundIds.has(reqId)) {
            skipped.push({
              id: reqId,
              orderNo: "",
              reason: `订单 ${reqId} 不存在或已被删除`,
              currentStatus: null,
              skipCode: "NOT_FOUND",
              suggestedAction: "该订单不存在或已被删除，请刷新订单列表后重试",
            });
          }
        }
      }

      for (const order of orders) {
        const current = order.status as OrderStatus;

        // 统一使用整数分计算已完成累计退款额（杜绝 9.99/10.00 元精度误判）
        const orderTotalCents = toCents(order.totalAmount);
        const completedRefundCents = order.afterSales
          .filter((a) => a.status === "COMPLETED")
          .reduce((sum, a) => sum + toCents(a.refundAmount), 0);
        const isFullyRefunded = completedRefundCents >= orderTotalCents;

        // 场景 A：已完成订单且无运单号，仅允许补录物流单号（不改状态、不重复扣库存）
        const wantsTrackingBackfill =
          current === "COMPLETED" &&
          resolvedStatus === "COMPLETED" &&
          (isBackfillTracking || Boolean(trackingNo?.trim()) || Boolean(carrier?.trim()));

        if (wantsTrackingBackfill) {
          if (isFullyRefunded) {
            const reason = `订单 ${order.orderNo} 已全额退款，禁止补录发货物流`;
            if (!isBatch) throw new Error(`INVALID_TRANSITION:${reason}`);
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason,
              currentStatus: current,
              skipCode: "FULLY_REFUNDED",
              suggestedAction: "订单已全额退款，无需补录物流单号",
            });
            continue;
          }
          if (order.trackingNo) {
            const reason = `订单 ${order.orderNo} 已录入物流单号（${order.trackingNo}），禁止重复发货或覆盖`;
            if (!isBatch) throw new Error(`CONFLICT:${reason}`);
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason,
              currentStatus: current,
              skipCode: "CONFLICT",
              suggestedAction: "订单已录入物流单号，无需重复补录或覆盖",
            });
            continue;
          }
          const finalCarrier = carrier?.trim() || order.carrier || "顺丰速运";
          const finalTracking =
            trackingNo?.trim() ||
            `SF${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 89)}`;

          const lock = await tx.order.updateMany({
            where: { id: order.id, status: "COMPLETED", trackingNo: null },
            data: { carrier: finalCarrier, trackingNo: finalTracking },
          });
          if (lock.count === 0) {
            const reason = `订单 ${order.orderNo} 物流单号已被其他操作更新，请刷新重试`;
            if (!isBatch) throw new Error(`CONFLICT:${reason}`);
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason,
              currentStatus: current,
              skipCode: "CONFLICT",
              suggestedAction: "订单物流已被其他操作更新，请刷新订单列表后重试",
            });
            continue;
          }

          await tx.activityLog.create({
            data: {
              type: "ORDER",
              title: "补录订单物流单号",
              detail: `订单号 ${order.orderNo}（已完成）补录物流 ${finalCarrier} ${finalTracking}（仅补录单号，不扣减库存）`,
              timeLabel: "刚刚",
            },
          });

          updated.push({ id: order.id, orderNo: order.orderNo, status: "COMPLETED" });
          continue;
        }

        // 场景 B：标准状态机流转校验
        const allowed = ALLOWED_TRANSITIONS[current] || [];
        if (!allowed.includes(resolvedStatus)) {
          const reason = `订单 ${order.orderNo} 当前状态为「${STATUS_ZH[current] || current}」，不允许流转至「${STATUS_ZH[resolvedStatus]}」`;
          if (!isBatch) {
            throw new Error(`INVALID_TRANSITION:${reason}`);
          }
          skipped.push({
            id: order.id,
            orderNo: order.orderNo,
            reason,
            currentStatus: current,
            skipCode: "INVALID_TRANSITION",
            suggestedAction: getInvalidTransitionSuggestion(current, resolvedStatus),
          });
          continue;
        }

        // 若存在待审核售后单且准备关闭订单，拦截要求先处理售后
        if (
          resolvedStatus === "CLOSED" &&
          order.afterSales.some((a) => a.status === "PENDING")
        ) {
          const reason = `订单 ${order.orderNo} 存在待审核售后单，请先在售后管理处理后再关闭订单`;
          if (!isBatch) {
            throw new Error(`CONFLICT:${reason}`);
          }
          skipped.push({
            id: order.id,
            orderNo: order.orderNo,
            reason,
            currentStatus: current,
            skipCode: "PENDING_AFTERSALE",
            suggestedAction: "存在待审核售后单，请先前往售后管理处理后再关闭订单",
          });
          continue;
        }

        // 发货前置守卫：存在待审核售后或全额退款一律拦截；部分已完成退款仅允许发净剩余未退商品（历史无明细 ID 模糊退款按安全失败拦截）
        let remainingShipItems: RemainingShipItem[] = [];
        if (resolvedStatus === "COMPLETED" || resolvedStatus === "PARTIAL_SHIPPED") {
          if (order.afterSales.some((a) => a.status === "PENDING")) {
            const reason = `订单 ${order.orderNo} 存在待审核售后单，禁止发货`;
            if (!isBatch) throw new Error(`CONFLICT:${reason}`);
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason,
              currentStatus: current,
              skipCode: "PENDING_AFTERSALE",
              suggestedAction: "存在待审核售后单，请先前往售后管理处理后再发货",
            });
            continue;
          }
          if (isFullyRefunded) {
            const reason = `订单 ${order.orderNo} 已全额退款，禁止发货`;
            if (!isBatch) throw new Error(`INVALID_TRANSITION:${reason}`);
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason,
              currentStatus: current,
              skipCode: "FULLY_REFUNDED",
              suggestedAction: "订单已全额退款，无需发货，请核对订单状态或关闭订单",
            });
            continue;
          }
          try {
            const allItemStates = resolveRemainingShippableItems(order);
            remainingShipItems = allItemStates.filter((it) => it.remainingQuantity > 0);
          } catch (e) {
            const msg = e instanceof Error ? e.message : "CONFLICT:无法确认剩余可发货商品";
            if (!isBatch) throw new Error(msg);
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason: msg.replace(/^(CONFLICT|INVALID_TRANSITION):/, ""),
              currentStatus: current,
              skipCode: "CONFLICT",
              suggestedAction: "售后退款明细绑定存在异常或超量，请前往售后管理人工核对后再发货",
            });
            continue;
          }
          if (order.items.length > 0 && remainingShipItems.length === 0) {
            const reason = `订单 ${order.orderNo} 所有商品明细均已退款，无可发剩余数量`;
            if (!isBatch) throw new Error(`INVALID_TRANSITION:${reason}`);
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason,
              currentStatus: current,
              skipCode: "FULLY_REFUNDED",
              suggestedAction: "订单全部商品均已退款且无可发数量，无需发货，请核对或关闭订单",
            });
            continue;
          }
        }

        // 关闭前置校验：
        // 1) 若存在已完成售后，先按原生稳定绑定核算未退上限（历史歧义/超量退款 fail-closed）
        // 2) 按 SKU 一次性汇总未退剩余量与真实订单扣减/回补台账证据；缺少 ORDER_DEDUCT/OUTBOUND 负向台账证据且仍有未退商品时按 409 fail-closed 拦截，绝不凭空回补库存
        const remainingQtyByItemId = new Map<string, number>();
        const closeRestockPlan: Array<{
          productId: string;
          skuCode: string;
          productName: string;
          warehouse: string;
          toRestore: number;
        }> = [];
        if (resolvedStatus === "CLOSED") {
          if (order.afterSales.some((a) => a.status === "COMPLETED")) {
            try {
              const itemStates = resolveRemainingShippableItems(order);
              for (const st of itemStates) {
                remainingQtyByItemId.set(st.orderItemId, st.remainingQuantity);
              }
            } catch (e) {
              const msg = e instanceof Error ? e.message : "CONFLICT:无法确认可回补库存明细";
              if (!isBatch) throw new Error(msg);
              skipped.push({
                id: order.id,
                orderNo: order.orderNo,
                reason: msg.replace(/^(CONFLICT|INVALID_TRANSITION):/, ""),
                currentStatus: current,
                skipCode: "CONFLICT",
                suggestedAction: "售后退款明细绑定存在异常或超量，请前往售后管理人工核对后再关闭订单",
              });
              continue;
            }
          }

          const refundRefSet = new Set(order.afterSales.map((a) => a.refundNo));
          const refNos = [order.orderNo, ...Array.from(refundRefSet)];
          const relatedLedgers = await tx.stockLedger.findMany({
            where: { refNo: { in: refNos } },
            select: { refNo: true, skuCode: true, changeType: true, delta: true },
          });

          const deductedBySku = new Map<string, number>();
          const restockedBySku = new Map<string, number>();
          for (const sl of relatedLedgers) {
            if (
              sl.refNo === order.orderNo &&
              (sl.changeType === "ORDER_DEDUCT" || sl.changeType === "OUTBOUND") &&
              sl.delta < 0
            ) {
              deductedBySku.set(sl.skuCode, (deductedBySku.get(sl.skuCode) || 0) + Math.abs(sl.delta));
            } else if (
              sl.delta > 0 &&
              ((sl.refNo === order.orderNo && sl.changeType === "ADJUST") ||
                (refundRefSet.has(sl.refNo) &&
                  (sl.changeType === "INBOUND" || sl.changeType === "ADJUST")))
            ) {
              restockedBySku.set(sl.skuCode, (restockedBySku.get(sl.skuCode) || 0) + sl.delta);
            }
          }

          const skuAgg = new Map<
            string,
            {
              productId: string;
              skuCode: string;
              productName: string;
              warehouse: string;
              orderedQty: number;
              unrefundedRemainingQty: number;
            }
          >();
          for (const item of order.items) {
            const prod =
              item.product ||
              (await tx.product.findUnique({
                where: { id: item.productId },
                select: { id: true, skuCode: true, name: true, warehouse: true },
              }));
            if (!prod) continue;
            const itemRemaining = remainingQtyByItemId.has(item.id)
              ? remainingQtyByItemId.get(item.id)!
              : item.quantity;
            const existing = skuAgg.get(prod.skuCode);
            if (existing) {
              existing.orderedQty += item.quantity;
              existing.unrefundedRemainingQty += itemRemaining;
            } else {
              skuAgg.set(prod.skuCode, {
                productId: prod.id,
                skuCode: prod.skuCode,
                productName: prod.name,
                warehouse: prod.warehouse,
                orderedQty: item.quantity,
                unrefundedRemainingQty: itemRemaining,
              });
            }
          }

          let missingEvidenceSku: string | null = null;
          for (const agg of Array.from(skuAgg.values())) {
            const deductedQty = deductedBySku.get(agg.skuCode) || 0;
            const alreadyRestocked = restockedBySku.get(agg.skuCode) || 0;
            if (agg.unrefundedRemainingQty > 0 && deductedQty <= 0) {
              missingEvidenceSku = agg.skuCode;
              break;
            }
            const unrestockedCap = Math.max(0, deductedQty - alreadyRestocked);
            const toRestore = Math.min(agg.unrefundedRemainingQty, unrestockedCap);
            if (toRestore > 0) {
              closeRestockPlan.push({
                productId: agg.productId,
                skuCode: agg.skuCode,
                productName: agg.productName,
                warehouse: agg.warehouse,
                toRestore,
              });
            }
          }

          if (missingEvidenceSku) {
            const reason = `订单 ${order.orderNo} 商品 ${missingEvidenceSku} 缺少有效的库存预扣/出库台账证据（ORDER_DEDUCT/OUTBOUND），无法安全回补库存，请人工核对后再关闭`;
            if (!isBatch) {
              throw new Error(`CONFLICT:${reason}`);
            }
            skipped.push({
              id: order.id,
              orderNo: order.orderNo,
              reason,
              currentStatus: current,
              skipCode: "MISSING_STOCK_EVIDENCE",
              suggestedAction: "缺少库存预扣或出库台账证据，请先前往库存流水核对台账后再关闭订单",
            });
            continue;
          }
        }

        const updateData: Record<string, unknown> = { status: resolvedStatus };
        if (resolvedStatus === "COMPLETED" || resolvedStatus === "PARTIAL_SHIPPED") {
          updateData.carrier = carrier?.trim() || order.carrier || "顺丰速运";
          updateData.trackingNo =
            trackingNo?.trim() ||
            order.trackingNo ||
            `SF${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 89)}`;
        }

        // 乐观锁：确保并发下状态未被他人篡改
        const lock = await tx.order.updateMany({
          where: { id: order.id, status: current },
          data: updateData,
        });

        if (lock.count === 0) {
          const reason = `订单 ${order.orderNo} 状态已发生并发变更，请刷新后重试`;
          if (!isBatch) {
            throw new Error(`CONFLICT:${reason}`);
          }
          skipped.push({
            id: order.id,
            orderNo: order.orderNo,
            reason,
            currentStatus: current,
            skipCode: "CONFLICT",
            suggestedAction: "订单状态已被其他操作并发修改，请刷新订单列表后重试",
          });
          continue;
        }

        // 取消/关闭未发货订单时按已校验通过的 SKU 计划执行库存回补（严格受限于真实 ORDER_DEDUCT/OUTBOUND 扣减台账证据）
        let restoredTotalUnits = 0;
        if (resolvedStatus === "CLOSED" && closeRestockPlan.length > 0) {
          let seq = 0;
          for (const plan of closeRestockPlan) {
            const updatedProd = await tx.product.update({
              where: { id: plan.productId },
              data: { stock: { increment: plan.toRestore } },
            });
            seq += 1;
            restoredTotalUnits += plan.toRestore;
            await tx.stockLedger.create({
              data: {
                ledgerNo: makeLedgerNo("CL", seq),
                skuCode: plan.skuCode,
                productName: plan.productName,
                warehouse: plan.warehouse,
                changeType: "ADJUST",
                delta: plan.toRestore,
                balanceAfter: updatedProd.stock,
                refNo: order.orderNo,
                operator: "订单关闭回补",
              },
            });
          }
        }

        const actionTitleMap: Record<OrderStatus, string> = {
          PENDING_AUDIT: "订单状态更新",
          PENDING_CONFIRM: "订单已转待确认",
          PENDING_SHIP: "订单审核通过",
          PARTIAL_SHIPPED: "订单部分发货",
          COMPLETED: "订单确认发货完成",
          CLOSED: "订单已取消关闭",
        };

        const detailParts = [
          `订单号 ${order.orderNo}`,
          `状态由「${STATUS_ZH[current] || current}」变更为「${STATUS_ZH[resolvedStatus]}」`,
        ];
        if (updateData.carrier && updateData.trackingNo) {
          detailParts.push(`物流 ${String(updateData.carrier)} ${String(updateData.trackingNo)}`);
        }
        if (
          (resolvedStatus === "COMPLETED" || resolvedStatus === "PARTIAL_SHIPPED") &&
          remainingShipItems.length > 0 &&
          order.afterSales.some((a) => a.status === "COMPLETED")
        ) {
          const shippedDesc = remainingShipItems
            .map((it) => `${it.productName} × ${it.remainingQuantity}`)
            .join("、");
          detailParts.push(`部分退款后仅发剩余未退商品：${shippedDesc}`);
        }
        if (resolvedStatus === "CLOSED" && restoredTotalUnits > 0) {
          detailParts.push(`已自动回补商品库存 +${restoredTotalUnits}`);
        }
        if (note?.trim()) {
          detailParts.push(`备注：${note.trim()}`);
        }

        await tx.activityLog.create({
          data: {
            type: "ORDER",
            title: actionTitleMap[resolvedStatus],
            detail: detailParts.join(" · "),
            timeLabel: "刚刚",
          },
        });

        updated.push({
          id: order.id,
          orderNo: order.orderNo,
          status: resolvedStatus,
          ...(remainingShipItems.length > 0 ? { shippedItems: remainingShipItems } : {}),
        });
      }

      return { notFound: false as const, updated, skipped };
    });

    if (result.notFound) {
      return NextResponse.json({ error: "订单不存在" }, { status: 404 });
    }

    if (!isBatch) {
      const freshOrder = await prisma.order.findUnique({
        where: { id: targetIds[0] },
        include: { items: true, afterSales: true },
      });
      const firstUpdated = result.updated[0];
      return NextResponse.json({
        order: freshOrder,
        ...(firstUpdated?.shippedItems ? { shippedItems: firstUpdated.shippedItems } : {}),
      });
    }

    return NextResponse.json({
      updatedCount: result.updated.length,
      skippedCount: result.skipped.length,
      updated: result.updated,
      skipped: result.skipped,
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message.startsWith("INVALID_TRANSITION:")) {
        return NextResponse.json({ error: err.message.replace("INVALID_TRANSITION:", "") }, { status: 400 });
      }
      if (err.message.startsWith("CONFLICT:")) {
        return NextResponse.json({ error: err.message.replace("CONFLICT:", "") }, { status: 409 });
      }
    }
    const message = err instanceof Error ? err.message : "更新订单状态失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
