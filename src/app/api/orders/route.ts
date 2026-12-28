import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") || "ALL";
  const q = searchParams.get("q")?.trim() || "";

  const where: Record<string, unknown> = {};
  if (status !== "ALL") where.status = status;
  if (q) {
    where.OR = [
      { orderNo: { contains: q } },
      { customerName: { contains: q } },
    ];
  }

  const [orders, allOrders] = await Promise.all([
    prisma.order.findMany({
      where,
      include: { items: true, afterSales: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.order.findMany(),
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

// C 端下单（事务内扣减库存 + 创建订单 + 写入动态）
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { productId, quantity = 1, customerName = "青柠气泡水", shippingAddr, paymentMethod = "微信支付" } = body;

  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) {
    return NextResponse.json({ error: "商品不存在" }, { status: 404 });
  }
  if (product.stock < quantity) {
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
  const totalAmount = Number((product.price * quantity).toFixed(2));

  const order = await prisma.$transaction(async (tx) => {
    await tx.product.update({
      where: { id: product.id },
      data: {
        stock: { decrement: quantity },
        totalSales: { increment: quantity },
      },
    });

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
              quantity,
            },
          ],
        },
      },
      include: { items: true },
    });

    await tx.activityLog.create({
      data: {
        type: "ORDER",
        title: "C 端商城新订单",
        detail: `买家【${customerName}】下单 ${product.name} × ${quantity}，金额 ¥${totalAmount}`,
        timeLabel: "刚刚",
      },
    });

    return created;
  });

  return NextResponse.json({ order }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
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
