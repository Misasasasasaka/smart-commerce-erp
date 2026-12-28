import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/format";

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
  totalSales: true,
  imageEmoji: true,
  description: true,
} as const;

/**
 * C 端公开商品导购接口：
 * - 严格仅查询 status = "ON_SALE" 且 stock > 0 的公开在售商品
 * - 同步排除 Category 表中状态为 HIDDEN 的隐藏分类商品
 * - 显式使用 PUBLIC_PRODUCT_SELECT，绝不查询或返回成本价、安全库存、仓库、采购或财务等内部字段
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const query: string =
      typeof body?.query === "string" ? body.query.trim().slice(0, 200) : "";
    const maxBudget = body?.budget !== undefined ? Number(body.budget) : undefined;
    const category: string =
      typeof body?.category === "string" ? body.category.trim().slice(0, 50) : "";

    const hiddenCategories = await prisma.category.findMany({
      where: { status: "HIDDEN" },
      select: { name: true },
    });
    const hiddenCategoryNames = hiddenCategories.map((c) => c.name);

    const products = await prisma.product.findMany({
      where: {
        status: "ON_SALE",
        stock: { gt: 0 },
        AND: [
          ...(hiddenCategoryNames.length > 0
            ? [{ category: { notIn: hiddenCategoryNames } }]
            : []),
          ...(category ? [{ category: { contains: category } }] : []),
        ],
        ...(Number.isFinite(maxBudget) && (maxBudget as number) > 0
          ? { price: { lte: maxBudget as number } }
          : {}),
      },
      select: PUBLIC_PRODUCT_SELECT,
      orderBy: { totalSales: "desc" },
    });

    const keywords: string[] = query
      .toLowerCase()
      .split(/[\s,，、。？！]+/)
      .filter((k: string) => k.length > 0);

    const scored = products
      .map((p) => {
        const haystack = `${p.name} ${p.category} ${p.brand} ${p.spec} ${p.description}`.toLowerCase();
        const matchScore = keywords.reduce(
          (acc: number, kw: string) => (haystack.includes(kw) ? acc + 2 : acc),
          0
        );
        return { product: p, score: matchScore };
      })
      .sort((a, b) => b.score - a.score || b.product.totalSales - a.product.totalSales)
      .slice(0, 4)
      .map((entry) => entry.product);

    const summary =
      scored.length > 0
        ? `根据你的需求，为你精选 ${scored.length} 款现货高口碑商品：` +
          scored.map((p) => `${p.name}（${formatCurrency(p.price, false)}）`).join("、") +
          "。"
        : "暂未找到完全符合筛选条件的现货商品，建议放宽预算或更换关键词再试。";

    return NextResponse.json({
      summary,
      recommendations: scored.map((p) => ({
        id: p.id,
        skuCode: p.skuCode,
        name: p.name,
        category: p.category,
        brand: p.brand,
        spec: p.spec,
        price: p.price,
        originalPrice: p.originalPrice,
        stock: p.stock,
        totalSales: p.totalSales,
        imageEmoji: p.imageEmoji,
        description: p.description,
      })),
    });
  } catch {
    return NextResponse.json({ error: "导购推荐请求解析失败" }, { status: 400 });
  }
}
