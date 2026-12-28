import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status")?.trim() || "ALL";
    const q = searchParams.get("q")?.trim() || "";

    const where: Record<string, unknown> = {};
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

    const [orders, allOrderStatuses, allReviews] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          items: {
            include: {
              product: {
                select: { id: true, imageEmoji: true, skuCode: true, status: true },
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
        select: { status: true },
      }),
      prisma.review.findMany({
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

    const reviewByUserProduct = new Map<
      string,
      { id: string; rating: number; content: string; createdAt: Date }
    >();
    for (const r of allReviews) {
      reviewByUserProduct.set(`${r.userId}:${r.productId}`, {
        id: r.id,
        rating: r.rating,
        content: r.content,
        createdAt: r.createdAt,
      });
    }

    const counts: Record<string, number> = {
      ALL: allOrderStatuses.length,
      PENDING_SHIP: 0,
      PARTIAL_SHIPPED: 0,
      COMPLETED: 0,
      PENDING_AUDIT: 0,
      PENDING_CONFIRM: 0,
      CLOSED: 0,
    };
    for (const o of allOrderStatuses) {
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
      afterSales: order.afterSales,
      items: order.items.map((it) => {
        const existingReview = reviewByUserProduct.get(`${order.userId}:${it.productId}`) || null;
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
      orders: enrichedOrders,
      counts,
    });
  } catch {
    return NextResponse.json({ error: "加载买家订单列表失败，请稍后重试" }, { status: 500 });
  }
}
