import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  hasAnyRequiredPermission,
  requireAuthAndPermission,
  USER_PUBLIC_SELECT,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

const AFTER_SALE_STAFF_READ_PERMS = [
  "orders:read",
  "orders:write",
  "orders:*",
  "after-sales:read",
  "after-sales:write",
  "after-sales:*",
  "dashboard:read",
  "dashboard:*",
];

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, []);
  if (!authCheck.ok) return authCheck.response;

  const isStaff = hasAnyRequiredPermission(authCheck.auth.permissions, AFTER_SALE_STAFF_READ_PERMS);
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
      { refundNo: { contains: q } },
      { productName: { contains: q } },
      { order: { orderNo: { contains: q } } },
    ];
  }

  const summaryWhere = isStaff ? {} : { userId: authCheck.auth.user.id };

  const [items, all] = await Promise.all([
    prisma.afterSale.findMany({
      where,
      include: { order: true, user: { select: USER_PUBLIC_SELECT } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.afterSale.findMany({ where: summaryWhere }),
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

// C 端买家提交售后/退款申请（绑定会话用户并持久化稳定 orderItemId / productId / skuCode）
export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, []);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const { orderId, itemId, refundType = "RETURN_REFUND", reason = "商品尺码/规格不合适" } = body;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { include: { product: { select: { skuCode: true } } } } },
  });
  if (!order) {
    return NextResponse.json({ error: "订单不存在" }, { status: 404 });
  }

  const isStaff = hasAnyRequiredPermission(authCheck.auth.permissions, [
    "orders:write",
    "orders:*",
    "after-sales:write",
    "after-sales:*",
  ]);
  if (!isStaff && order.userId !== authCheck.auth.user.id) {
    return NextResponse.json({ error: "无权为其他买家的订单提交售后申请" }, { status: 403 });
  }

  const targetItem = itemId
    ? order.items.find((it) => it.id === itemId)
    : order.items[0];
  if (itemId && !targetItem) {
    return NextResponse.json({ error: "订单中不存在指定商品明细" }, { status: 400 });
  }

  const refundNo = `RF-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 899)}`;

  const record = await prisma.afterSale.create({
    data: {
      refundNo,
      orderId: order.id,
      userId: order.userId,
      orderItemId: targetItem?.id ?? null,
      productId: targetItem?.productId ?? null,
      skuCode: targetItem?.product?.skuCode ?? null,
      productName: targetItem?.productName || "商城订单商品",
      spec: targetItem?.spec || "默认规格",
      quantity: targetItem?.quantity || 1,
      refundAmount: itemId && targetItem ? Number((targetItem.unitPrice * targetItem.quantity).toFixed(2)) : order.totalAmount,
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
      detail: `订单 ${order.orderNo} 申请退款 ¥${record.refundAmount}（${reason}）`,
      timeLabel: "刚刚",
    },
  });

  return NextResponse.json({ afterSale: record }, { status: 201 });
}

// B 端审核通过或驳回（严格要求后台写权限）
export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, [
    "orders:write",
    "orders:*",
    "after-sales:write",
    "after-sales:*",
  ]);
  if (!authCheck.ok) return authCheck.response;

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
