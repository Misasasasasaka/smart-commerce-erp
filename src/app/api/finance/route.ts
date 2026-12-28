import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission, USER_PUBLIC_SELECT } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["finance:read", "finance:*"]);
  if (!authCheck.ok) return authCheck.response;

  const [budgets, campaigns, reviews] = await Promise.all([
    prisma.budgetItem.findMany(),
    prisma.campaign.findMany(),
    prisma.review.findMany({
      include: { product: true, user: { select: USER_PUBLIC_SELECT } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const arAging = [
    { range: "0-30天", amount: 1245.6, ratio: 53.11, color: "#10b981" },
    { range: "31-60天", amount: 623.45, ratio: 26.57, color: "#3b82f6" },
    { range: "61-90天", amount: 298.67, ratio: 12.73, color: "#f59e0b" },
    { range: "90天以上", amount: 177.95, ratio: 7.59, color: "#ef4444" },
  ];

  const insights = [
    "本月营收较上月增长 18.42%，主要受鞋靴与数码配件线上销售增长驱动。",
    "毛利率较上月提升 2.35 个百分点至 28.64%，盈利能力持续改善。",
    "应收账款较上月增加 8.15%，建议重点跟进 61 天以上账龄客户回款进度。",
    "经营现金流净流入 1,236.45 万元，同比提升 23.18%，资金周转健康。",
  ];

  return NextResponse.json({
    budgets,
    arAging,
    insights,
    campaigns,
    reviews,
  });
}
