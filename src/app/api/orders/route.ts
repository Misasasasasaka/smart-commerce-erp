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

function isValidStatus(s: unknown): s is OrderStatus {
  return typeof s === "string" && (VALID_ORDER_STATUSES as readonly string[]).includes(s);
}

function toCents(amount: number): number {
  return Math.round(Number(amount || 0) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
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

    const targetIds: string[] = Array.isArray(ids) && ids.length > 0 ? ids : id ? [id] : [];
    if (targetIds.length === 0) {
      return NextResponse.json({ error: "缺少订单 ID" }, { status: 400 });
    }

    const isBatch = Array.isArray(ids) && ids.length > 0;

    const result = await prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({
        where: { id: { in: targetIds } },
        include: { items: true, afterSales: true },
      });

      if (orders.length === 0) {
        return {
          notFound: true as const,
          updated: [],
          skipped: [] as Array<{ id: string; orderNo: string; reason: string }>,
        };
      }

      const updated: Array<{ id: string; orderNo: string; status: string }> = [];
      const skipped: Array<{ id: string; orderNo: string; reason: string }> = [];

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
            skipped.push({ id: order.id, orderNo: order.orderNo, reason });
            continue;
          }
          if (order.trackingNo) {
            const reason = `订单 ${order.orderNo} 已录入物流单号（${order.trackingNo}），禁止重复发货或覆盖`;
            if (!isBatch) throw new Error(`CONFLICT:${reason}`);
            skipped.push({ id: order.id, orderNo: order.orderNo, reason });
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
            skipped.push({ id: order.id, orderNo: order.orderNo, reason });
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
          skipped.push({ id: order.id, orderNo: order.orderNo, reason });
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
          skipped.push({ id: order.id, orderNo: order.orderNo, reason });
          continue;
        }

        // 发货前置守卫：存在待审核售后或全额退款一律拦截；部分已完成退款仅允许发净剩余未退商品（历史无明细 ID 模糊退款按安全失败拦截）
        let shipRemainingSummary = "";
        if (resolvedStatus === "COMPLETED" || resolvedStatus === "PARTIAL_SHIPPED") {
          if (order.afterSales.some((a) => a.status === "PENDING")) {
            const reason = `订单 ${order.orderNo} 存在待审核售后单，禁止发货`;
            if (!isBatch) throw new Error(`INVALID_TRANSITION:${reason}`);
            skipped.push({ id: order.id, orderNo: order.orderNo, reason });
            continue;
          }
          if (isFullyRefunded) {
            const reason = `订单 ${order.orderNo} 已全额退款，禁止发货`;
            if (!isBatch) throw new Error(`INVALID_TRANSITION:${reason}`);
            skipped.push({ id: order.id, orderNo: order.orderNo, reason });
            continue;
          }
          const completedRefunds = order.afterSales.filter((a) => a.status === "COMPLETED");
          if (completedRefunds.length > 0) {
            const refundedQtyByItemId = new Map<string, number>();
            let hasAmbiguousLegacyRefund = false;
            for (const a of completedRefunds) {
              if (a.orderItemId && order.items.some((it) => it.id === a.orderItemId)) {
                refundedQtyByItemId.set(
                  a.orderItemId,
                  (refundedQtyByItemId.get(a.orderItemId) || 0) + a.quantity
                );
              } else if (a.productId) {
                const matched = order.items.filter((it) => it.productId === a.productId);
                if (matched.length === 1) {
                  refundedQtyByItemId.set(
                    matched[0].id,
                    (refundedQtyByItemId.get(matched[0].id) || 0) + a.quantity
                  );
                } else {
                  hasAmbiguousLegacyRefund = true;
                  break;
                }
              } else {
                hasAmbiguousLegacyRefund = true;
                break;
              }
            }
            if (hasAmbiguousLegacyRefund) {
              const reason = `订单 ${order.orderNo} 存在缺少明细 ID 的历史已完成退款记录，请人工核对后再发货`;
              if (!isBatch) throw new Error(`CONFLICT:${reason}`);
              skipped.push({ id: order.id, orderNo: order.orderNo, reason });
              continue;
            }
            const remainingItems = order.items
              .map((it) => ({
                productName: it.productName,
                remainingQty: Math.max(0, it.quantity - (refundedQtyByItemId.get(it.id) || 0)),
              }))
              .filter((it) => it.remainingQty > 0);
            if (remainingItems.length === 0) {
              const reason = `订单 ${order.orderNo} 所有商品明细均已退款，无可发剩余数量`;
              if (!isBatch) throw new Error(`INVALID_TRANSITION:${reason}`);
              skipped.push({ id: order.id, orderNo: order.orderNo, reason });
              continue;
            }
            shipRemainingSummary = `（部分退款后仅发净剩余：${remainingItems.map((it) => `${it.productName}×${it.remainingQty}`).join("、")}）`;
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
          skipped.push({ id: order.id, orderNo: order.orderNo, reason });
          continue;
        }

        // 取消/关闭未发货订单时按「未曾回补过的剩余数量」回补库存，彻底杜绝与售后退款重复回补
        let restoredTotalUnits = 0;
        if (resolvedStatus === "CLOSED") {
          const refNos = [order.orderNo, ...order.afterSales.map((a) => a.refundNo)];
          const existingRestocks = await tx.stockLedger.findMany({
            where: { refNo: { in: refNos }, delta: { gt: 0 } },
          });
          const restockedBySku = new Map<string, number>();
          for (const sl of existingRestocks) {
            restockedBySku.set(sl.skuCode, (restockedBySku.get(sl.skuCode) || 0) + sl.delta);
          }

          let seq = 0;
          for (const item of order.items) {
            const prod = await tx.product.findUnique({ where: { id: item.productId } });
            if (!prod) continue;
            const alreadyRestocked = restockedBySku.get(prod.skuCode) || 0;
            const remainingToRestore = Math.max(0, item.quantity - alreadyRestocked);
            // 先扣减本次已消耗的已回补额度，防止同一订单同 SKU 多行重复计算
            restockedBySku.set(prod.skuCode, Math.max(0, alreadyRestocked - item.quantity));
            if (remainingToRestore <= 0) continue;
            const updatedProd = await tx.product.update({
              where: { id: prod.id },
              data: { stock: { increment: remainingToRestore } },
            });
            seq += 1;
            restoredTotalUnits += remainingToRestore;
            await tx.stockLedger.create({
              data: {
                ledgerNo: makeLedgerNo("CL", seq),
                skuCode: prod.skuCode,
                productName: prod.name,
                warehouse: prod.warehouse,
                changeType: "ADJUST",
                delta: remainingToRestore,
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

        updated.push({ id: order.id, orderNo: order.orderNo, status: resolvedStatus });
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
      return NextResponse.json({ order: freshOrder });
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
