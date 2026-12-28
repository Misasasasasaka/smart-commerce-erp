import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSignedBuyerSession } from "../_lib/buyer-session";
import {
  encodeReasonWithOrderItemId,
  extractOrderItemIdFromReason,
  stripOrderItemIdTag,
} from "../_lib/after-sale-item";

export const dynamic = "force-dynamic";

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
    const sessionCheck = await requireSignedBuyerSession(req);
    if (!sessionCheck.ok) {
      return sessionCheck.response;
    }
    const buyer = sessionCheck.buyer;

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求体 JSON 格式无效" }, { status: 400 });
    }

    const orderId = String(body.orderId || "").trim();
    // 优先接收标准字段 orderItemId，兼容历史别名 itemId
    const orderItemId = String(body.orderItemId || body.itemId || "").trim();
    const refundType = String(body.refundType || "RETURN_REFUND").trim();
    const rawReason = stripOrderItemIdTag(String(body.reason || "")).trim();

    if (!orderId) {
      return NextResponse.json({ error: "缺少订单 ID" }, { status: 400 });
    }
    if (!ALLOWED_TYPES.includes(refundType)) {
      return NextResponse.json({ error: "无效的售后类型" }, { status: 400 });
    }
    if (!rawReason || rawReason.length < 2) {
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

      // 严格归属校验：禁止越权对他人订单发起售后
      if (order.userId !== buyer.id) {
        throw new AfterSaleError("无权对他人订单发起售后申请", 403);
      }

      if (order.status === "CLOSED") {
        throw new AfterSaleError("已关闭订单无法发起售后申请", 400);
      }

      if (order.items.length === 0) {
        throw new AfterSaleError("订单无关联商品明细，无法发起售后", 400);
      }

      const activeAfterSales = order.afterSales.filter(
        (a) => a.status === "PENDING" || a.status === "COMPLETED"
      );
      const activeTotalAmount = Number(
        activeAfterSales.reduce((sum, a) => sum + a.refundAmount, 0).toFixed(2)
      );
      const remainingRefundable = Math.max(
        0,
        Number((order.totalAmount - activeTotalAmount).toFixed(2))
      );

      let productName: string;
      let spec: string;
      let quantity: number;
      let refundAmount: number;
      let persistedOrderItemId: string | null = null;

      if (orderItemId) {
        const targetItem = order.items.find((it) => it.id === orderItemId);
        if (!targetItem) {
          throw new AfterSaleError("所选商品明细不存在于该订单中", 400);
        }

        // 若已存在未绑定单品 orderItemId 的整单售后，则禁止再拆单申请
        const wholeOrderActive = activeAfterSales.find(
          (a) => !extractOrderItemIdFromReason(a.reason)
        );
        if (wholeOrderActive) {
          throw new AfterSaleError(
            `该订单已存在整单售后单（${wholeOrderActive.refundNo}），请勿重复提交`,
            409
          );
        }

        // 精准按持久 orderItemId 防重（即使同订单内存在同名同规格的不同 SKU 也不会碰撞）
        const duplicateItemActive = activeAfterSales.find(
          (a) => extractOrderItemIdFromReason(a.reason) === targetItem.id
        );
        if (duplicateItemActive) {
          throw new AfterSaleError(
            `该商品明细已存在售后单（${duplicateItemActive.refundNo}），请勿重复提交`,
            409
          );
        }

        if (remainingRefundable <= 0) {
          throw new AfterSaleError("该订单可退金额已全部申请完毕", 409);
        }

        // 按优惠券后实付总额等比折算该订单明细可退金额，并用 remainingRefundable 兜底防超退
        const itemsSubtotal = order.items.reduce(
          (sum, it) => sum + it.unitPrice * it.quantity,
          0
        );
        const itemGross = targetItem.unitPrice * targetItem.quantity;
        const ratio = itemsSubtotal > 0 ? Math.min(1, order.totalAmount / itemsSubtotal) : 1;

        productName = targetItem.productName;
        spec = targetItem.spec;
        quantity = targetItem.quantity;
        refundAmount = Math.min(
          remainingRefundable,
          Number(Math.max(0.01, itemGross * ratio).toFixed(2))
        );
        persistedOrderItemId = targetItem.id;
      } else {
        // 整单售后：若该订单已有任何进行中或已完成售后（整单或部分），阻止重复提交
        const existingActive = activeAfterSales[0];
        if (existingActive) {
          throw new AfterSaleError(
            `该订单已存在售后单（${existingActive.refundNo}），请勿重复提交`,
            409
          );
        }

        if (order.items.length === 1) {
          const onlyItem = order.items[0];
          productName = onlyItem.productName;
          spec = onlyItem.spec;
          quantity = onlyItem.quantity;
          refundAmount = order.totalAmount;
          persistedOrderItemId = onlyItem.id;
        } else {
          // 多商品整单售后：保留全部商品名称、各自数量、合并规格与总退货件数
          productName = order.items
            .map((it) => `${it.productName}×${it.quantity}`)
            .join(" + ");
          spec = order.items
            .map((it) => `${it.productName}(${it.spec})`)
            .join(" / ");
          quantity = order.items.reduce((sum, it) => sum + it.quantity, 0);
          refundAmount = order.totalAmount;
        }
      }

      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
      const refundNo = `RF-${datePart}-${rand}`;

      const persistedReason = encodeReasonWithOrderItemId(rawReason, persistedOrderItemId);

      const created = await tx.afterSale.create({
        data: {
          refundNo,
          orderId: order.id,
          userId: buyer.id,
          productName,
          spec,
          quantity,
          refundAmount,
          refundType,
          refundChannel: `${order.paymentMethod}原路退回`,
          reason: persistedReason,
          status: "PENDING",
        },
      });

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: "收到 C 端售后申请",
          detail: `订单 ${order.orderNo} 申请${refundType === "REFUND_ONLY" ? "仅退款" : "退货退款"} ¥${refundAmount}（${productName}，共 ${quantity} 件${persistedOrderItemId ? `，明细 ${persistedOrderItemId}` : ""}；${rawReason.slice(0, 60)}）`,
          timeLabel: "刚刚",
        },
      });

      return {
        ...created,
        orderItemId: persistedOrderItemId,
        reason: rawReason,
      };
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
