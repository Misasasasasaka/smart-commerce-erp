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
  createdAt: true,
} as const;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const idsParam = searchParams.get("ids")?.trim() || "";

    const hiddenCategories = await prisma.category.findMany({
      where: { status: "HIDDEN" },
      select: { name: true },
    });
    const hiddenCategorySet = new Set(hiddenCategories.map((c) => c.name));
    const hiddenCategoryList = Array.from(hiddenCategorySet);

    // 购物车显式可购性核验模式：仅返回必要可购性状态，不暴露隐藏分类或内部审核/违规状态、成本与仓储字段
    if (idsParam) {
      const requestedIds = Array.from(
        new Set(
          idsParam
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        )
      ).slice(0, 100);

      const found = await prisma.product.findMany({
        where: { id: { in: requestedIds } },
        select: {
          id: true,
          status: true,
          category: true,
          stock: true,
          price: true,
          originalPrice: true,
          spec: true,
        },
      });
      const foundMap = new Map(found.map((p) => [p.id, p]));
      const availability: Record<
        string,
        {
          exists: boolean;
          available: boolean;
          status: "ON_SALE" | "OUT_OF_STOCK" | "UNAVAILABLE";
          stock: number;
          price: number;
          originalPrice: number;
          spec: string;
          reason?: string;
        }
      > = {};

      for (const id of requestedIds) {
        const p = foundMap.get(id);
        if (!p || p.status !== "ON_SALE" || hiddenCategorySet.has(p.category)) {
          availability[id] = {
            exists: Boolean(p && p.status === "ON_SALE" && !hiddenCategorySet.has(p.category)),
            available: false,
            status: "UNAVAILABLE",
            stock: 0,
            price: 0,
            originalPrice: 0,
            spec: "",
            reason: "商品已下架或暂不可购",
          };
        } else if (p.stock <= 0) {
          availability[id] = {
            exists: true,
            available: false,
            status: "OUT_OF_STOCK",
            stock: 0,
            price: p.price,
            originalPrice: p.originalPrice,
            spec: p.spec,
            reason: "商品已售罄",
          };
        } else {
          availability[id] = {
            exists: true,
            available: true,
            status: "ON_SALE",
            stock: p.stock,
            price: p.price,
            originalPrice: p.originalPrice,
            spec: p.spec,
          };
        }
      }

      return NextResponse.json({ availability });
    }

    const category = searchParams.get("category")?.trim() || "ALL";
    const q = searchParams.get("q")?.trim() || "";
    const sort = searchParams.get("sort")?.trim() || "sales_desc";
    const inStockOnly = searchParams.get("inStockOnly") === "true";

    const isHiddenRequested = category !== "ALL" && hiddenCategorySet.has(category);

    const visibleBaseWhere: Record<string, unknown> = {
      status: "ON_SALE",
      ...(hiddenCategoryList.length > 0
        ? { category: { notIn: hiddenCategoryList } }
        : {}),
    };

    const where: Record<string, unknown> = { ...visibleBaseWhere };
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

    const [filteredProducts, allVisibleOnSale, activeCategories, campaigns, reviewAgg] =
      await Promise.all([
        isHiddenRequested
          ? Promise.resolve([])
          : prisma.product.findMany({ where, select: PUBLIC_PRODUCT_SELECT }),
        prisma.product.findMany({
          where: visibleBaseWhere,
          select: { id: true, category: true, stock: true },
        }),
        prisma.category.findMany({
          where: { status: "ACTIVE" },
          orderBy: { sortOrder: "asc" },
          select: { name: true },
        }),
        prisma.campaign.findMany({
          where: { status: "进行中" },
          orderBy: { progress: "desc" },
          select: {
            id: true,
            name: true,
            dateRange: true,
            status: true,
          },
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
        status: "ON_SALE" as const,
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
    for (const p of allVisibleOnSale) {
      if (!hiddenCategorySet.has(p.category)) {
        catCountMap.set(p.category, (catCountMap.get(p.category) || 0) + 1);
      }
    }

    const orderedCatNames: string[] = [];
    for (const c of activeCategories) {
      if (catCountMap.has(c.name)) {
        orderedCatNames.push(c.name);
      }
    }
    for (const name of Array.from(catCountMap.keys())) {
      if (!orderedCatNames.includes(name) && !hiddenCategorySet.has(name)) {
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
        totalOnSale: allVisibleOnSale.length,
        inStockCount: allVisibleOnSale.filter((p) => p.stock > 0).length,
      },
    });
  } catch {
    return NextResponse.json({ error: "加载商城商品列表失败，请稍后重试" }, { status: 500 });
  }
}
