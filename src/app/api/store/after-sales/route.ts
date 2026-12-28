import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  allocateOrderItemCents,
  computeIncrementalItemRefundCents,
  fromCents,
  toCents,
} from "@/components/store/refund-allocation";
import { requireAuthAndPermission } from "@/lib/auth";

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
    const sessionCheck = await requireAuthAndPermission(req, []);
    if (!sessionCheck.ok) {
      return sessionCheck.response;
    }
    const buyer = sessionCheck.auth.user;

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求体 JSON 格式无效" }, { status: 400 });
    }

    const orderId = String(body.orderId || "").trim();
    const orderItemId = String(body.orderItemId || body.itemId || "").trim();
    const rawQuantity =
      body.quantity !== undefined && body.quantity !== null && body.quantity !== ""
        ? Number(body.quantity)
        : undefined;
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
    if (rawQuantity !== undefined && (!Number.isInteger(rawQuantity) || rawQuantity <= 0)) {
      return NextResponse.json({ error: "退款数量必须为正整数" }, { status: 400 });
    }

    const afterSale = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          items: {
            include: {
              product: { select: { id: true, skuCode: true } },
            },
          },
          afterSales: true,
        },
      });

      if (!order) {
        throw new AfterSaleError("订单不存在", 404);
      }

      if (order.userId !== buyer.id) {
        throw new AfterSaleError("无权对他人订单发起售后申请", 403);
      }

      if (order.status === "CLOSED") {
        throw new AfterSaleError("已关闭订单无法发起售后申请", 400);
      }

      if (order.items.length === 0) {
        throw new AfterSaleError("订单无关联商品明细，无法发起售后", 400);
      }

      // 仅 PENDING / COMPLETED 占用可退额度；REJECTED（已取消/驳回）自动恢复可退资格
      const activeAfterSales = order.afterSales.filter(
        (a) => a.status === "PENDING" || a.status === "COMPLETED"
      );
      const orderTotalCents = toCents(order.totalAmount);
      const activeTotalCents = activeAfterSales.reduce((sum, a) => sum + toCents(a.refundAmount), 0);
      const remainingOrderCents = Math.max(0, orderTotalCents - activeTotalCents);
      const itemAllocationsCents = allocateOrderItemCents(order.items, order.totalAmount);

      let productName: string;
      let spec: string;
      let quantity: number;
      let refundAmount: number;
      let boundOrderItemId: string | null = null;
      let boundProductId: string | null = null;
      let boundSkuCode: string | null = null;

      if (orderItemId) {
        const targetItem = order.items.find((it) => it.id === orderItemId);
        if (!targetItem) {
          throw new AfterSaleError("所选商品明细不存在于该订单中", 400);
        }

        // 若已存在未绑定单品 orderItemId 的整单售后，则禁止再拆单申请
        const wholeOrderActive = activeAfterSales.find((a) => !a.orderItemId);
        if (wholeOrderActive) {
          throw new AfterSaleError(
            `该订单已存在整单售后单（${wholeOrderActive.refundNo}），请勿重复提交`,
            409
          );
        }

        // 原生按 AfterSale.orderItemId 统计已占用数量与已退整数分，同名同规格不同 SKU 精准隔离
        const itemActiveSales = activeAfterSales.filter((a) => a.orderItemId === targetItem.id);
        const claimedQtyForItem = itemActiveSales.reduce((sum, a) => sum + a.quantity, 0);
        const claimedCentsForItem = itemActiveSales.reduce(
          (sum, a) => sum + toCents(a.refundAmount),
          0
        );
        const remainingQtyForItem = Math.max(0, targetItem.quantity - claimedQtyForItem);

        if (remainingQtyForItem <= 0) {
          throw new AfterSaleError(
            `商品明细「${targetItem.productName}」可退数量已全部申请完毕，请勿重复提交`,
            409
          );
        }

        const reqQty = rawQuantity !== undefined ? rawQuantity : remainingQtyForItem;
        if (reqQty > remainingQtyForItem) {
          throw new AfterSaleError(
            `当前商品明细剩余可退数量为 ${remainingQtyForItem} 件，无法申请 ${reqQty} 件`,
            400
          );
        }

        if (remainingOrderCents <= 0) {
          throw new AfterSaleError("该订单可退金额已全部申请完毕", 409);
        }

        const itemTotalCents = itemAllocationsCents.get(targetItem.id) ?? 0;
        const refundCents = computeIncrementalItemRefundCents({
          itemTotalCents,
          totalQty: targetItem.quantity,
          claimedQty: claimedQtyForItem,
          claimedCents: claimedCentsForItem,
          requestQty: reqQty,
          remainingOrderCents,
        });
        if (refundCents <= 0) {
          throw new AfterSaleError("该商品明细剩余可退金额已为 0，请勿重复提交", 409);
        }

        productName = targetItem.productName;
        spec = targetItem.spec;
        quantity = reqQty;
        refundAmount = fromCents(refundCents);
        boundOrderItemId = targetItem.id;
        boundProductId = targetItem.productId;
        boundSkuCode = targetItem.product?.skuCode || null;
      } else {
        // 整单售后：若该订单已有任何进行中或已完成售后（整单或单品），阻止重复整单申请
        const existingActive = activeAfterSales[0];
        if (existingActive) {
          throw new AfterSaleError(
            `该订单已存在售后单（${existingActive.refundNo}），不可再发起整单退款，请针对剩余未退商品明细单独申请`,
            409
          );
        }

        if (order.items.length === 1) {
          const onlyItem = order.items[0];
          productName = onlyItem.productName;
          spec = onlyItem.spec;
          quantity = onlyItem.quantity;
          refundAmount = order.totalAmount;
          boundOrderItemId = onlyItem.id;
          boundProductId = onlyItem.productId;
          boundSkuCode = onlyItem.product?.skuCode || null;
        } else {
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

      const created = await tx.afterSale.create({
        data: {
          refundNo,
          orderId: order.id,
          userId: buyer.id,
          orderItemId: boundOrderItemId,
          productId: boundProductId,
          skuCode: boundSkuCode,
          productName,
          spec,
          quantity,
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
          detail: `订单 ${order.orderNo} 申请${refundType === "REFUND_ONLY" ? "仅退款" : "退货退款"} ¥${refundAmount}（${productName}，共 ${quantity} 件${boundSkuCode ? `，SKU ${boundSkuCode}` : ""}；${reason.slice(0, 60)}）`,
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
