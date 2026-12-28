import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category")?.trim() || "ALL";
    const q = searchParams.get("q")?.trim() || "";
    const sort = searchParams.get("sort")?.trim() || "sales_desc";
    const inStockOnly = searchParams.get("inStockOnly") === "true";

    const where: Record<string, unknown> = { status: "ON_SALE" };
    if (category && category !== "ALL") {
      where.category = category;
    }
    if (inStockOnly) {
      where.stock = { gt: 0 };
    }
    if (q) {
      where.OR = [
        { name: { contains: q } },
        { skuCode: { contains: q } },
        { brand: { contains: q } },
        { spec: { contains: q } },
        { description: { contains: q } },
      ];
    }

    const [filteredProducts, allOnSale, activeCategories, campaigns, reviewAgg] =
      await Promise.all([
        prisma.product.findMany({ where }),
        prisma.product.findMany({
          where: { status: "ON_SALE" },
          select: { id: true, category: true, stock: true, safetyStock: true },
        }),
        prisma.category.findMany({
          where: { status: "ACTIVE" },
          orderBy: { sortOrder: "asc" },
        }),
        prisma.campaign.findMany({
          where: { status: "进行中" },
          orderBy: { progress: "desc" },
        }),
        prisma.review.groupBy({
          by: ["productId"],
          _count: { id: true },
          _avg: { rating: true },
        }),
      ]);

    const reviewMap = new Map<string, { reviewCount: number; avgRating: number }>();
    for (const r of reviewAgg) {
      reviewMap.set(r.productId, {
        reviewCount: r._count.id,
        avgRating: Number((r._avg.rating || 5).toFixed(1)),
      });
    }

    const enriched = filteredProducts.map((p) => {
      const stats = reviewMap.get(p.id) || { reviewCount: 0, avgRating: 5.0 };
      const discountRate =
        p.originalPrice > p.price && p.originalPrice > 0
          ? Number(((p.price / p.originalPrice) * 10).toFixed(1))
          : null;
      return {
        ...p,
        reviewCount: stats.reviewCount,
        avgRating: stats.avgRating,
        discountRate,
      };
    });

    enriched.sort((a, b) => {
      switch (sort) {
        case "price_asc":
          return a.price - b.price;
        case "price_desc":
          return b.price - a.price;
        case "discount_desc": {
          const da = a.originalPrice > 0 ? (a.originalPrice - a.price) / a.originalPrice : 0;
          const db = b.originalPrice > 0 ? (b.originalPrice - b.price) / b.originalPrice : 0;
          return db - da;
        }
        case "newest":
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case "sales_desc":
        default:
          return b.totalSales - a.totalSales;
      }
    });

    const catCountMap = new Map<string, number>();
    for (const p of allOnSale) {
      catCountMap.set(p.category, (catCountMap.get(p.category) || 0) + 1);
    }

    const orderedCatNames: string[] = [];
    for (const c of activeCategories) {
      if (catCountMap.has(c.name)) {
        orderedCatNames.push(c.name);
      }
    }
    for (const name of Array.from(catCountMap.keys())) {
      if (!orderedCatNames.includes(name)) {
        orderedCatNames.push(name);
      }
    }

    const categories = orderedCatNames.map((name) => ({
      name,
      count: catCountMap.get(name) || 0,
    }));

    return NextResponse.json({
      products: enriched,
      categories,
      campaigns,
      summary: {
        totalOnSale: allOnSale.length,
        inStockCount: allOnSale.filter((p) => p.stock > 0).length,
        lowStockCount: allOnSale.filter((p) => p.stock > 0 && p.stock < p.safetyStock).length,
      },
    });
  } catch {
    return NextResponse.json({ error: "加载商城商品列表失败，请稍后重试" }, { status: 500 });
  }
}
