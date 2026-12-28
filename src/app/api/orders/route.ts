import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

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

function makeLedgerNo(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.floor(10000 + Math.random() * 89999);
  return `SL-${prefix}-${datePart}-${rand}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL";
    const channel = searchParams.get("channel") || "ALL";
    const paymentMethod = searchParams.get("paymentMethod") || "ALL";
    const region = searchParams.get("region") || "ALL";
    const q = searchParams.get("q")?.trim() || "";

    const where: Record<string, unknown> = {};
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
      prisma.order.findMany(),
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

// C 端下单（事务内原子扣减库存 + 创建订单 + 写入库存流水与动态）
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      productId,
      quantity = 1,
      customerName = "青柠气泡水",
      shippingAddr,
      paymentMethod = "微信支付",
    } = body;

    const qty = Number(quantity);
    if (!productId || !Number.isInteger(qty) || qty <= 0) {
      return NextResponse.json({ error: "商品 ID 或下单数量无效" }, { status: 400 });
    }

    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) {
      return NextResponse.json({ error: "商品不存在" }, { status: 404 });
    }
    if (product.stock < qty) {
      return NextResponse.json({ error: "商品库存不足" }, { status: 400 });
    }

    let buyer = await prisma.user.findFirst({ where: { role: "BUYER" } });
    if (!buyer) {
      buyer = await prisma.user.create({
        data: {
          username: `buyer_${Date.now()}`,
          nickname: customerName,
          email: `buyer_${Date.now()}@example.com`,
          role: "BUYER",
        },
      });
    }

    const orderNo = `XL-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 89999)}`;
    const totalAmount = Number((product.price * qty).toFixed(2));

    const order = await prisma.$transaction(async (tx) => {
      const deducted = await tx.product.updateMany({
        where: { id: product.id, stock: { gte: qty } },
        data: {
          stock: { decrement: qty },
          totalSales: { increment: qty },
        },
      });
      if (deducted.count === 0) {
        throw new Error("INSUFFICIENT_STOCK");
      }

      const freshProduct = await tx.product.findUnique({ where: { id: product.id } });

      const created = await tx.order.create({
        data: {
          orderNo,
          userId: buyer.id,
          customerName,
          region: buyer.region || "华东区",
          channel: "线上商城",
          paymentMethod,
          totalAmount,
          status: "PENDING_SHIP",
          salesRep: "线上自营",
          shippingAddr: shippingAddr || "上海市浦东新区张江高科技园区",
          items: {
            create: [
              {
                productId: product.id,
                productName: product.name,
                spec: product.spec,
                unitPrice: product.price,
                quantity: qty,
              },
            ],
          },
        },
        include: { items: true },
      });

      await tx.stockLedger.create({
        data: {
          ledgerNo: makeLedgerNo("OD"),
          skuCode: product.skuCode,
          productName: product.name,
          warehouse: product.warehouse,
          changeType: "ORDER_DEDUCT",
          delta: -qty,
          balanceAfter: freshProduct?.stock ?? Math.max(0, product.stock - qty),
          refNo: orderNo,
          operator: "系统自动",
        },
      });

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: "C 端商城新订单",
          detail: `买家【${customerName}】下单 ${product.name} × ${qty}，金额 ¥${totalAmount}`,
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

// B 端订单状态流转（支持单笔与批量，强制状态机校验 + 取消回补库存 + 写入 ActivityLog）
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      id,
      ids,
      status,
      carrier,
      trackingNo,
      note,
    } = body as {
      id?: string;
      ids?: string[];
      status?: string;
      carrier?: string;
      trackingNo?: string;
      note?: string;
    };

    if (!isValidStatus(status)) {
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
        return { notFound: true as const, updated: [], skipped: [] as Array<{ id: string; orderNo: string; reason: string }> };
      }

      const updated: Array<{ id: string; orderNo: string; status: string }> = [];
      const skipped: Array<{ id: string; orderNo: string; reason: string }> = [];

      for (const order of orders) {
        const current = order.status as OrderStatus;
        const allowed = ALLOWED_TRANSITIONS[current] || [];

        if (!allowed.includes(status)) {
          const reason = `订单 ${order.orderNo} 当前状态为「${STATUS_ZH[current] || current}」，不允许流转至「${STATUS_ZH[status]}」`;
          if (!isBatch) {
            throw new Error(`INVALID_TRANSITION:${reason}`);
          }
          skipped.push({ id: order.id, orderNo: order.orderNo, reason });
          continue;
        }

        // 若存在待审核售后单且准备关闭订单，先拦截要求处理售后，避免状态割裂
        if (
          status === "CLOSED" &&
          order.afterSales.some((a) => a.status === "PENDING")
        ) {
          const reason = `订单 ${order.orderNo} 存在待审核售后单，请先在售后管理处理后再关闭订单`;
          if (!isBatch) {
            throw new Error(`CONFLICT:${reason}`);
          }
          skipped.push({ id: order.id, orderNo: order.orderNo, reason });
          continue;
        }

        // 若存在已完成退款且准备发货，禁止发货
        if (
          (status === "COMPLETED" || status === "PARTIAL_SHIPPED") &&
          order.afterSales.some((a) => a.status === "COMPLETED")
        ) {
          const reason = `订单 ${order.orderNo} 已存在已完成退款记录，禁止发货`;
          if (!isBatch) {
            throw new Error(`INVALID_TRANSITION:${reason}`);
          }
          skipped.push({ id: order.id, orderNo: order.orderNo, reason });
          continue;
        }

        const updateData: Record<string, unknown> = { status };
        if (status === "COMPLETED" || status === "PARTIAL_SHIPPED") {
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

        // 取消/关闭未发货订单时回补库存并写入库存流水
        if (status === "CLOSED") {
          for (const item of order.items) {
            const prod = await tx.product.findUnique({ where: { id: item.productId } });
            if (prod) {
              const updatedProd = await tx.product.update({
                where: { id: prod.id },
                data: { stock: { increment: item.quantity } },
              });
              await tx.stockLedger.create({
                data: {
                  ledgerNo: makeLedgerNo("CL"),
                  skuCode: prod.skuCode,
                  productName: prod.name,
                  warehouse: prod.warehouse,
                  changeType: "ADJUST",
                  delta: item.quantity,
                  balanceAfter: updatedProd.stock,
                  refNo: order.orderNo,
                  operator: "订单关闭回补",
                },
              });
            }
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
          `状态由「${STATUS_ZH[current] || current}」变更为「${STATUS_ZH[status]}」`,
        ];
        if (updateData.carrier && updateData.trackingNo) {
          detailParts.push(`物流 ${String(updateData.carrier)} ${String(updateData.trackingNo)}`);
        }
        if (status === "CLOSED" && order.items.length > 0) {
          detailParts.push("已自动回补商品库存");
        }
        if (note?.trim()) {
          detailParts.push(`备注：${note.trim()}`);
        }

        await tx.activityLog.create({
          data: {
            type: "ORDER",
            title: actionTitleMap[status],
            detail: detailParts.join(" · "),
            timeLabel: "刚刚",
          },
        });

        updated.push({ id: order.id, orderNo: order.orderNo, status });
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
