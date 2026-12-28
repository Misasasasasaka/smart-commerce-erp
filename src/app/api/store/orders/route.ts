import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSignedBuyerSession } from "../_lib/buyer-session";
import {
  extractOrderItemIdFromReason,
  stripOrderItemIdTag,
} from "../_lib/after-sale-item";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sessionCheck = await requireSignedBuyerSession(req);
    if (!sessionCheck.ok) {
      return sessionCheck.response;
    }
    const buyer = sessionCheck.buyer;

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status")?.trim() || "ALL";
    const q = searchParams.get("q")?.trim() || "";

    // 严格按签名会话 userId 隔离，忽略任何客户端伪造的 userId 参数
    const where: Record<string, unknown> = { userId: buyer.id };
    if (status && status !== "ALL") {
      where.status = status;
    }
    if (q) {
      where.OR = [
        { orderNo: { contains: q } },
        { customerName: { contains: q } },
        { trackingNo: { contains: q } },
        { items: { some: { productName: { contains: q } } } },
      ];
    }

    const [orders, myOrderStatuses, myReviews] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          items: {
            include: {
              product: {
                select: { id: true, imageEmoji: true, skuCode: true },
              },
            },
          },
          afterSales: {
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.order.findMany({
        where: { userId: buyer.id },
        select: { status: true },
      }),
      prisma.review.findMany({
        where: { userId: buyer.id },
        select: {
          id: true,
          productId: true,
          userId: true,
          rating: true,
          content: true,
          createdAt: true,
        },
      }),
    ]);

    const reviewByProduct = new Map<
      string,
      { id: string; rating: number; content: string; createdAt: Date }
    >();
    for (const r of myReviews) {
      reviewByProduct.set(r.productId, {
        id: r.id,
        rating: r.rating,
        content: r.content,
        createdAt: r.createdAt,
      });
    }

    const counts: Record<string, number> = {
      ALL: myOrderStatuses.length,
      PENDING_SHIP: 0,
      PARTIAL_SHIPPED: 0,
      COMPLETED: 0,
      PENDING_AUDIT: 0,
      PENDING_CONFIRM: 0,
      CLOSED: 0,
    };
    for (const o of myOrderStatuses) {
      counts[o.status] = (counts[o.status] || 0) + 1;
    }

    const enrichedOrders = orders.map((order) => ({
      id: order.id,
      orderNo: order.orderNo,
      userId: order.userId,
      customerName: order.customerName,
      region: order.region,
      channel: order.channel,
      paymentMethod: order.paymentMethod,
      totalAmount: order.totalAmount,
      status: order.status,
      shippingAddr: order.shippingAddr,
      carrier: order.carrier,
      trackingNo: order.trackingNo,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      afterSales: order.afterSales.map((a) => ({
        ...a,
        orderItemId: extractOrderItemIdFromReason(a.reason),
        reason: stripOrderItemIdTag(a.reason),
      })),
      items: order.items.map((it) => {
        const existingReview = reviewByProduct.get(it.productId) || null;
        return {
          id: it.id,
          productId: it.productId,
          productName: it.productName,
          spec: it.spec,
          unitPrice: it.unitPrice,
          quantity: it.quantity,
          imageEmoji: it.product?.imageEmoji || "🛍️",
          skuCode: it.product?.skuCode || "",
          review: existingReview,
        };
      }),
    }));

    return NextResponse.json({
      buyerId: buyer.id,
      orders: enrichedOrders,
      counts,
      buyer: {
        id: buyer.id,
        username: buyer.username,
        nickname: buyer.nickname,
        region: buyer.region,
      },
    });
  } catch {
    return NextResponse.json({ error: "加载订单列表失败，请稍后重试" }, { status: 500 });
  }
}
