import { USER_PUBLIC_SELECT } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

class ReviewError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const productId = searchParams.get("productId")?.trim();

    const hiddenCategories = await prisma.category.findMany({
      where: { status: "HIDDEN" },
      select: { name: true },
    });
    const hiddenCategoryList = hiddenCategories.map((c) => c.name);

    const where: Record<string, unknown> = {
      product: {
        status: "ON_SALE",
        ...(hiddenCategoryList.length > 0
          ? { category: { notIn: hiddenCategoryList } }
          : {}),
      },
    };
    if (productId) {
      where.productId = productId;
    }

    const reviews = await prisma.review.findMany({
      where,
      include: {
        user: { select: { id: true, nickname: true, region: true } },
        product: { select: { id: true, name: true, spec: true, imageEmoji: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      reviews: reviews.map((r) => ({
        id: r.id,
        productId: r.productId,
        productName: r.product.name,
        spec: r.product.spec,
        imageEmoji: r.product.imageEmoji,
        rating: r.rating,
        content: r.content,
        reply: r.reply,
        createdAt: r.createdAt,
        buyerName: r.user.nickname,
        buyerRegion: r.user.region,
      })),
    });
  } catch {
    return NextResponse.json({ error: "获取商品评价失败" }, { status: 500 });
  }
}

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
    const productId = String(body.productId || "").trim();
    const rating = Number(body.rating);
    const content = String(body.content || "").trim();

    if (!orderId || !productId) {
      return NextResponse.json({ error: "缺少订单或商品信息" }, { status: 400 });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ error: "评分需为 1 到 5 星整数" }, { status: 400 });
    }
    if (content.length < 2 || content.length > 500) {
      return NextResponse.json({ error: "评价内容需在 2 到 500 字之间" }, { status: 400 });
    }

    const review = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true, user: { select: USER_PUBLIC_SELECT } },
      });

      if (!order) {
        throw new ReviewError("订单不存在", 404);
      }

      // 严格归属校验：禁止替他人订单发表评价
      if (order.userId !== buyer.id) {
        throw new ReviewError("无权对他人订单提交商品评价", 403);
      }

      if (order.status !== "COMPLETED") {
        throw new ReviewError("仅已完成的订单可提交商品评价", 400);
      }

      const matchedItem = order.items.find((it) => it.productId === productId);
      if (!matchedItem) {
        throw new ReviewError("该订单中不包含所选商品", 400);
      }

      const existing = await tx.review.findFirst({
        where: {
          productId,
          userId: buyer.id,
        },
      });
      if (existing) {
        throw new ReviewError("您已评价过该商品，请勿重复提交", 409);
      }

      const created = await tx.review.create({
        data: {
          productId,
          userId: buyer.id,
          rating,
          content,
        },
        include: {
          user: { select: { nickname: true, region: true } },
          product: { select: { name: true } },
        },
      });

      await tx.activityLog.create({
        data: {
          type: "ORDER",
          title: "收到买家商品评价",
          detail: `买家【${buyer.nickname}】给【${matchedItem.productName}】打了 ${rating} 星：${content.slice(0, 40)}`,
          timeLabel: "刚刚",
        },
      });

      return {
        id: created.id,
        productId: created.productId,
        productName: created.product.name,
        rating: created.rating,
        content: created.content,
        reply: created.reply,
        createdAt: created.createdAt,
        buyerName: created.user.nickname,
        buyerRegion: created.user.region,
      };
    });

    return NextResponse.json({ review }, { status: 201 });
  } catch (err) {
    if (err instanceof ReviewError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "提交评价失败，请稍后重试" }, { status: 500 });
  }
}
