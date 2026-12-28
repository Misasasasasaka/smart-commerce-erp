import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasAnyRequiredPermission, requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ORDER_STAFF_READ_PERMS = [
  "orders:read",
  "orders:write",
  "orders:*",
  "warehouse:read",
  "warehouse:*",
  "dashboard:read",
  "dashboard:*",
];

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, []);
  if (!authCheck.ok) return authCheck.response;

  const isStaff = hasAnyRequiredPermission(authCheck.auth.permissions, ORDER_STAFF_READ_PERMS);
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") || "ALL";
  const q = searchParams.get("q")?.trim() || "";

  const where: Record<string, unknown> = {};
  if (!isStaff) {
    where.userId = authCheck.auth.user.id;
  }
  if (status !== "ALL") where.status = status;
  if (q) {
    where.OR = [
      { orderNo: { contains: q } },
      { customerName: { contains: q } },
    ];
  }

  const summaryWhere = isStaff ? {} : { userId: authCheck.auth.user.id };

  const [orders, allOrders] = await Promise.all([
    prisma.order.findMany({
      where,
      include: { items: true, afterSales: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.order.findMany({ where: summaryWhere }),
  ]);

  const totalAmount = allOrders.reduce((s, o) => s + o.totalAmount, 0);
  const shippedAmount = allOrders
    .filter((o) => ["COMPLETED", "PARTIAL_SHIPPED"].includes(o.status))
    .reduce((s, o) => s + o.totalAmount, 0);

  const regionMap = new Map<string, number>();
  for (const o of allOrders) {
    regionMap.set(o.region, (regionMap.get(o.region) || 0) + o.totalAmount);
  }
  const regionRanking = Array.from(regionMap.entries())
    .map(([region, amount]) => ({ region, amount }))
    .sort((a, b) => b.amount - a.amount);

  return NextResponse.json({
    orders,
    summary: {
      totalAmount,
      totalCount: allOrders.length,
      shippedAmount,
      unshippedAmount: Math.max(0, totalAmount - shippedAmount),
    },
    regionRanking,
  });
}

// C 端下单（严格绑定登录会话账号 + 原子防超卖扣减 + ORDER_DEDUCT 库存流水）
export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, []);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const { productId, quantity = 1, shippingAddr, paymentMethod = "微信支付" } = body;
  const qty = Number(quantity);
  if (!productId || !Number.isInteger(qty) || qty <= 0) {
    return NextResponse.json({ error: "商品与购买数量参数无效" }, { status: 400 });
  }

  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product || product.status !== "ON_SALE") {
    return NextResponse.json({ error: "商品不存在或已下架" }, { status: 404 });
  }

  const buyer = authCheck.auth.user;
  const customerName =
    typeof body.customerName === "string" && body.customerName.trim()
      ? body.customerName.trim()
      : buyer.nickname;

  const orderNo = `XL-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 89999)}`;
  const totalAmount = Number((product.price * qty).toFixed(2));

  try {
    const order = await prisma.$transaction(async (tx) => {
      const deducted = await tx.product.updateMany({
        where: { id: product.id, status: "ON_SALE", stock: { gte: qty } },
        data: {
          stock: { decrement: qty },
          totalSales: { increment: qty },
        },
      });
      if (deducted.count === 0) {
        throw new Error("INSUFFICIENT_STOCK");
      }

      const freshProduct = await tx.product.findUniqueOrThrow({ where: { id: product.id } });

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

      const ledgerNo = `SL-OD-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(10000 + Math.random() * 89999)}`;
      await tx.stockLedger.create({
        data: {
          ledgerNo,
          skuCode: freshProduct.skuCode,
          productName: freshProduct.name,
          warehouse: freshProduct.warehouse,
          changeType: "ORDER_DEDUCT",
          delta: -qty,
          balanceAfter: freshProduct.stock,
          refNo: orderNo,
          operator: buyer.username,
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
      return NextResponse.json({ error: "商品库存不足" }, { status: 400 });
    }
    return NextResponse.json({ error: "下单失败，请稍后重试" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["orders:write", "orders:*"]);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const { id, status } = body;
  if (!id || !status) {
    return NextResponse.json({ error: "缺少订单 ID 或状态" }, { status: 400 });
  }
  const order = await prisma.order.update({
    where: { id },
    data: { status },
  });
  return NextResponse.json({ order });
}
