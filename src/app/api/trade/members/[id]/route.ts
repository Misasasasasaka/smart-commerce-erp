import { requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function resolveMemberTier(totalSpent: number) {
  if (totalSpent >= 10000) {
    return { key: "GOLD", label: "金卡 VIP" };
  }
  if (totalSpent >= 150) {
    return { key: "SILVER", label: "银卡会员" };
  }
  return { key: "NORMAL", label: "普通会员" };
}

export async function GET(
  _req: NextRequest,
  context: { params: { id: string } }
) {
  const __auth = await requireAuthAndPermission(_req, ["trade:member", "trade:read", "trade:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const id = context.params.id;
    const member = await prisma.user.findUnique({
      where: { id },
      include: {
        orders: {
          include: {
            items: true,
          },
          orderBy: { createdAt: "desc" },
        },
        afterSales: {
          include: {
            order: { select: { orderNo: true, status: true } },
          },
          orderBy: { createdAt: "desc" },
        },
        reviews: {
          include: {
            product: { select: { name: true, skuCode: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!member) {
      return NextResponse.json({ error: "会员不存在" }, { status: 404 });
    }

    const validOrders = member.orders.filter((o) => o.status !== "CLOSED");
    const totalSpent = Number(
      validOrders.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)
    );
    const totalRefunded = Number(
      member.afterSales
        .filter((a) => a.status === "COMPLETED")
        .reduce((s, a) => s + a.refundAmount, 0)
        .toFixed(2)
    );
    const tier = resolveMemberTier(totalSpent);

    return NextResponse.json({
      member: {
        id: member.id,
        username: member.username,
        nickname: member.nickname,
        email: member.email,
        region: member.region,
        status: member.status,
        createdAt: member.createdAt,
        tierKey: tier.key,
        tierLabel: tier.label,
        stats: {
          orderCount: member.orders.length,
          validOrderCount: validOrders.length,
          totalSpent,
          refundCount: member.afterSales.length,
          totalRefunded,
          reviewCount: member.reviews.length,
        },
        orders: member.orders,
        afterSales: member.afterSales,
        reviews: member.reviews,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "查询会员详情失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
