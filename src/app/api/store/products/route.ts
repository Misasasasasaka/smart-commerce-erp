import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const idsParam = searchParams.get("ids")?.trim() || "";

    // 购物车显式库存与上架状态核验模式（包含已下架、审核中、售罄或已删除商品）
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
          stock: true,
          price: true,
          originalPrice: true,
          spec: true,
          name: true,
        },
      });
      const foundMap = new Map(found.map((p) => [p.id, p]));
      const availability: Record<
        string,
        {
          exists: boolean;
          status: string;
          stock: number;
          price: number;
          originalPrice: number;
          spec: string;
          available: boolean;
          reason?: string;
        }
      > = {};

      for (const id of requestedIds) {
        const p = foundMap.get(id);
        if (!p) {
          availability[id] = {
            exists: false,
            status: "DELETED",
            stock: 0,
            price: 0,
            originalPrice: 0,
            spec: "",
            available: false,
            reason: "商品已失效或删除",
          };
        } else if (p.status !== "ON_SALE") {
          availability[id] = {
            exists: true,
            status: p.status,
            stock: 0,
            price: p.price,
            originalPrice: p.originalPrice,
            spec: p.spec,
            available: false,
            reason: "商品已下架",
          };
        } else if (p.stock <= 0) {
          availability[id] = {
            exists: true,
            status: p.status,
            stock: 0,
            price: p.price,
            originalPrice: p.originalPrice,
            spec: p.spec,
            available: false,
            reason: "商品已售罄",
          };
        } else {
          availability[id] = {
            exists: true,
            status: p.status,
            stock: p.stock,
            price: p.price,
            originalPrice: p.originalPrice,
            spec: p.spec,
            available: true,
          };
        }
      }

      return NextResponse.json({ availability });
    }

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
