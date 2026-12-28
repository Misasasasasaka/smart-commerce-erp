import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/format";
import { STORE_COUPONS } from "@/components/store/coupons";

export const dynamic = "force-dynamic";

/**
 * C 端买家专用只读导购降级接口（与 Agent 6 的 /api/ai/guide 保持完全一致的数据契约）。
 * 仅读取 ON_SALE、非隐藏分类且有现货的公开商品与优惠券规则，绝不暴露内部 ERP 营收/利润/成本/补货信息。
 */
export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "导购推荐请求解析失败" }, { status: 400 });
    }

    const query: string = typeof body?.query === "string" ? body.query.trim() : "";
    const rawBudget =
      body?.budget !== undefined && body?.budget !== "" ? Number(body.budget) : undefined;
    const category: string = typeof body?.category === "string" ? body.category.trim() : "";

    let maxBudget =
      Number.isFinite(rawBudget) && (rawBudget as number) > 0
        ? (rawBudget as number)
        : undefined;
    if (!maxBudget && query) {
      const budgetMatch = query.match(/(\d{2,5})\s*(元|块|以下|以内|内)/);
      if (budgetMatch) {
        maxBudget = Number(budgetMatch[1]);
      }
    }

    const hiddenCategories = await prisma.category.findMany({
      where: { status: "HIDDEN" },
      select: { name: true },
    });
    const hiddenCategoryList = hiddenCategories.map((c) => c.name);

    const products = await prisma.product.findMany({
      where: {
        status: "ON_SALE",
        stock: { gt: 0 },
        AND: [
          ...(hiddenCategoryList.length > 0
            ? [{ category: { notIn: hiddenCategoryList } }]
            : []),
          ...(category ? [{ category: { contains: category } }] : []),
        ],
        ...(maxBudget ? { price: { lte: maxBudget } } : {}),
      },
      select: {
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
      },
      orderBy: { totalSales: "desc" },
    });

    const visibleProducts = products.filter((p) => !hiddenCategoryList.includes(p.category));

    const keywords: string[] = query
      .toLowerCase()
      .split(/[\s,，、。？！]+/)
      .filter((k: string) => k.length > 0);

    const scored = visibleProducts
      .map((p) => {
        const haystack =
          `${p.name} ${p.category} ${p.brand} ${p.spec} ${p.description}`.toLowerCase();
        const matchScore = keywords.reduce(
          (acc: number, kw: string) => (haystack.includes(kw) ? acc + 2 : acc),
          0
        );
        return { product: p, score: matchScore };
      })
      .sort((a, b) => b.score - a.score || b.product.totalSales - a.product.totalSales)
      .slice(0, 4)
      .map((entry) => entry.product);

    const isCouponAsk = /优惠|满减|券|凑单|折扣|活动/.test(query);
    const couponHint = isCouponAsk
      ? `\n\n当前可用满减券：${STORE_COUPONS.map((c) => `${c.label}（${c.code}）`).join("、")}。`
      : "";

    const summary =
      scored.length > 0
        ? `根据你的需求${maxBudget ? `（预算 ¥${maxBudget} 以内）` : ""}，为你精选 ${scored.length} 款现货高口碑商品：` +
          scored.map((p) => `${p.name}（${formatCurrency(p.price, false)}）`).join("、") +
          `。${couponHint}`
        : `暂未找到完全符合筛选条件${maxBudget ? `（¥${maxBudget} 以内）` : ""}的现货商品，建议放宽预算或更换关键词再试。${couponHint}`;

    return NextResponse.json({
      summary,
      recommendations: scored,
    });
  } catch {
    return NextResponse.json({ error: "导购推荐服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}
