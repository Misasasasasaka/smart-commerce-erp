import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const PUBLIC_PRODUCT_SELECT = {
  id: true,
  skuCode: true,
  name: true,
  category: true,
  brand: true,
  spec: true,
  price: true,
  originalPrice: true,
  stock: true,
  unit: true,
  totalSales: true,
  imageEmoji: true,
  description: true,
} as const;

export async function GET(
  _req: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const id = context.params.id?.trim();
    if (!id) {
      return NextResponse.json({ error: "缺少商品 ID" }, { status: 400 });
    }

    const hiddenCategories = await prisma.category.findMany({
      where: { status: "HIDDEN" },
      select: { name: true },
    });
    const hiddenCategorySet = new Set(hiddenCategories.map((c) => c.name));
    const hiddenCategoryList = Array.from(hiddenCategorySet);

    const product = await prisma.product.findFirst({
      where: {
        status: "ON_SALE",
        OR: [{ id }, { skuCode: id }],
      },
      select: {
        ...PUBLIC_PRODUCT_SELECT,
        reviews: {
          include: {
            user: {
              select: { nickname: true, region: true },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!product || hiddenCategorySet.has(product.category)) {
      return NextResponse.json({ error: "商品不存在或已下架" }, { status: 404 });
    }

    const [brandInfo, relatedProducts] = await Promise.all([
      prisma.brand.findFirst({
        where: { name: product.brand, status: "ACTIVE" },
        select: {
          name: true,
          logoEmoji: true,
          origin: true,
          description: true,
        },
      }),
      prisma.product.findMany({
        where: {
          status: "ON_SALE",
          id: { not: product.id },
          ...(hiddenCategoryList.length > 0
            ? { category: { notIn: hiddenCategoryList } }
            : {}),
        },
        select: PUBLIC_PRODUCT_SELECT,
        orderBy: [{ totalSales: "desc" }],
        take: 8,
      }),
    ]);

    const sortedRelated = [
      ...relatedProducts.filter((p) => p.category === product.category),
      ...relatedProducts.filter((p) => p.category !== product.category),
    ].slice(0, 4);

    const distribution: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let ratingSum = 0;
    for (const r of product.reviews) {
      const clamped = Math.min(5, Math.max(1, r.rating));
      distribution[clamped] = (distribution[clamped] || 0) + 1;
      ratingSum += clamped;
    }
    const reviewCount = product.reviews.length;
    const avgRating = reviewCount > 0 ? Number((ratingSum / reviewCount).toFixed(1)) : 5.0;

    const discountRate =
      product.originalPrice > product.price && product.originalPrice > 0
        ? Number(((product.price / product.originalPrice) * 10).toFixed(1))
        : null;

    return NextResponse.json({
      product: {
        id: product.id,
        skuCode: product.skuCode,
        name: product.name,
        category: product.category,
        brand: product.brand,
        spec: product.spec,
        price: product.price,
        originalPrice: product.originalPrice,
        stock: product.stock,
        unit: product.unit,
        totalSales: product.totalSales,
        status: "ON_SALE",
        imageEmoji: product.imageEmoji,
        description: product.description,
        discountRate,
      },
      brandInfo,
      reviews: product.reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        content: r.content,
        reply: r.reply,
        createdAt: r.createdAt,
        buyerName: r.user.nickname,
        buyerRegion: r.user.region,
      })),
      reviewStats: {
        count: reviewCount,
        avgRating,
        distribution,
      },
      relatedProducts: sortedRelated,
    });
  } catch {
    return NextResponse.json({ error: "加载商品详情失败，请稍后重试" }, { status: 500 });
  }
}
