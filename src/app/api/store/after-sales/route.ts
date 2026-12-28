import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

class AfterSaleError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const ALLOWED_TYPES = ["REFUND_ONLY", "RETURN_REFUND"];

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求体 JSON 格式无效" }, { status: 400 });
    }

    const orderId = String(body.orderId || "").trim();
    const itemId = body.itemId ? String(body.itemId).trim() : "";
    const refundType = String(body.refundType || "RETURN_REFUND").trim();
    const reason = String(body.reason || "").trim();

    if (!orderId) {
      return NextResponse.json({ error: "缺少订单 ID" }, { status: 400 });
    }
    if (!ALLOWED_TYPES.includes(refundType)) {
      return NextResponse.json({ error: "无效的售后类型" }, { status: 400 });
    }
    if (!reason || reason.length < 2) {
      return NextResponse.json({ error: "请填写售后原因（至少 2 个字符）" }, { status: 400 });
    }

    const afterSale = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true, afterSales: true },
      });

      if (!order) {
        throw new AfterSaleError("订单不存在", 404);
      }

      if (order.status === "CLOSED") {
        throw new AfterSaleError("已关闭订单无法发起售后申请", 400);
      }

      // 防重复申请：若已有待审核或已完成的售后单则拦截
      const activeRefund = order.afterSales.find(
        (a) => a.status === "PENDING" || a.status === "COMPLETED"
      );
      if (activeRefund) {
        throw new AfterSaleError(
          `该订单已存在售后单（${activeRefund.refundNo}），请勿重复提交`,
          409
        );
      }

      const targetItem =
        (itemId ? order.items.find((it) => it.id === itemId) : null) || order.items[0];
      const refundAmount =
        itemId && targetItem
          ? Math.min(order.totalAmount, Number((targetItem.unitPrice * targetItem.quantity).toFixed(2)))
          : order.totalAmount;

      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
      const refundNo = `RF-${datePart}-${rand}`;

      const created = await tx.afterSale.create({
        data: {
          refundNo,
          orderId: order.id,
          userId: order.userId,
          productName: targetItem?.productName || "商城订单商品",
          spec: targetItem?.spec || "默认规格",
          quantity: targetItem?.quantity || 1,
          refundAmount,
          refundType,
          refundChannel: `${order.paymentMethod}原路退回`,
          reason: reason.slice(0, 300),
          status: "PENDING",
        },
      });

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: "收到 C 端售后申请",
          detail: `订单 ${order.orderNo} 申请${refundType === "REFUND_ONLY" ? "仅退款" : "退货退款"} ¥${refundAmount}（${reason.slice(0, 60)}）`,
          timeLabel: "刚刚",
        },
      });

      return created;
    });

    return NextResponse.json({ afterSale }, { status: 201 });
  } catch (err) {
    if (err instanceof AfterSaleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: "售后单号冲突，请重新提交" }, { status: 409 });
    }
    return NextResponse.json({ error: "提交售后申请失败，请稍后重试" }, { status: 500 });
  }
}
