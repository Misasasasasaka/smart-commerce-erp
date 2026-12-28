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
      { refundNo: { contains: q } },
      { productName: { contains: q } },
      { order: { orderNo: { contains: q } } },
    ];
  }

  const [items, all] = await Promise.all([
    prisma.afterSale.findMany({
      where,
      include: { order: true, user: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.afterSale.findMany(),
  ]);

  const totalCount = all.length;
  const totalAmount = all.reduce((s, a) => s + a.refundAmount, 0);
  const refundedAmount = all
    .filter((a) => a.status === "COMPLETED")
    .reduce((s, a) => s + a.refundAmount, 0);

  const counts = {
    ALL: all.length,
    PENDING: all.filter((a) => a.status === "PENDING").length,
    COMPLETED: all.filter((a) => a.status === "COMPLETED").length,
    REJECTED: all.filter((a) => a.status === "REJECTED").length,
  };

  return NextResponse.json({
    items,
    summary: { totalCount, totalAmount, refundedAmount },
    counts,
  });
}

// C 端买家提交售后/退款申请
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { orderId, refundType = "RETURN_REFUND", reason = "商品尺码/规格不合适" } = body;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) {
    return NextResponse.json({ error: "订单不存在" }, { status: 404 });
  }

  const firstItem = order.items[0];
  const refundNo = `RF-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 899)}`;

  const record = await prisma.afterSale.create({
    data: {
      refundNo,
      orderId: order.id,
      userId: order.userId,
      productName: firstItem?.productName || "商城订单商品",
      spec: firstItem?.spec || "默认规格",
      quantity: firstItem?.quantity || 1,
      refundAmount: order.totalAmount,
      refundType,
      refundChannel: `${order.paymentMethod}原路退回`,
      reason,
      status: "PENDING",
    },
  });

  await prisma.activityLog.create({
    data: {
      type: "ORDER",
      title: "收到新售后申请",
      detail: `订单 ${order.orderNo} 申请退款 ¥${order.totalAmount}（${reason}）`,
      timeLabel: "刚刚",
    },
  });

  return NextResponse.json({ afterSale: record }, { status: 201 });
}

// B 端审核通过或驳回
export async function PATCH(req: NextRequest) {
  const body = await req.json();
  const { id, status } = body;
  if (!id || !["COMPLETED", "REJECTED"].includes(status)) {
    return NextResponse.json({ error: "无效的审核参数" }, { status: 400 });
  }
  const updated = await prisma.afterSale.update({
    where: { id },
    data: { status },
  });
  return NextResponse.json({ afterSale: updated });
}
