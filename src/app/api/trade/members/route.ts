import { requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export type MemberTierKey = "GOLD" | "SILVER" | "NORMAL";

function resolveMemberTier(totalSpent: number): {
  key: MemberTierKey;
  label: string;
} {
  if (totalSpent >= 10000) {
    return { key: "GOLD", label: "金卡 VIP" };
  }
  if (totalSpent >= 150) {
    return { key: "SILVER", label: "银卡会员" };
  }
  return { key: "NORMAL", label: "普通会员" };
}

export async function GET(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["trade:member", "trade:read", "trade:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim().toLowerCase() || "";
    const tierFilter = searchParams.get("tier") || "ALL";
    const regionFilter = searchParams.get("region") || "ALL";
    const sortBy = searchParams.get("sortBy") || "totalSpent_desc";

    const users = await prisma.user.findMany({
      where: { role: "BUYER" },
      include: {
        orders: {
          orderBy: { createdAt: "desc" },
        },
        afterSales: {
          orderBy: { createdAt: "desc" },
        },
        reviews: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const enriched = users.map((u) => {
      const validOrders = u.orders.filter((o) => o.status !== "CLOSED");
      const totalSpent = Number(
        validOrders.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)
      );
      const tier = resolveMemberTier(totalSpent);
      const lastOrderAt = u.orders[0]?.createdAt ?? null;
      return {
        id: u.id,
        username: u.username,
        nickname: u.nickname,
        email: u.email,
        region: u.region,
        status: u.status,
        orderCount: u.orders.length,
        validOrderCount: validOrders.length,
        totalSpent,
        refundCount: u.afterSales.length,
        reviewCount: u.reviews.length,
        tierKey: tier.key,
        tierLabel: tier.label,
        lastOrderAt,
        createdAt: u.createdAt,
      };
    });

    const summary = {
      totalMembers: enriched.length,
      goldCount: enriched.filter((m) => m.tierKey === "GOLD").length,
      silverCount: enriched.filter((m) => m.tierKey === "SILVER").length,
      normalCount: enriched.filter((m) => m.tierKey === "NORMAL").length,
      totalGmv: Number(enriched.reduce((s, m) => s + m.totalSpent, 0).toFixed(2)),
    };

    const regions = Array.from(new Set(enriched.map((m) => m.region).filter(Boolean)));

    let filtered = enriched;
    if (q) {
      filtered = filtered.filter(
        (m) =>
          m.nickname.toLowerCase().includes(q) ||
          m.username.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q) ||
          m.region.toLowerCase().includes(q)
      );
    }
    if (tierFilter !== "ALL") {
      filtered = filtered.filter((m) => m.tierKey === tierFilter);
    }
    if (regionFilter !== "ALL") {
      filtered = filtered.filter((m) => m.region === regionFilter);
    }

    filtered.sort((a, b) => {
      switch (sortBy) {
        case "totalSpent_asc":
          return a.totalSpent - b.totalSpent;
        case "orderCount_desc":
          return b.orderCount - a.orderCount || b.totalSpent - a.totalSpent;
        case "createdAt_desc":
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case "totalSpent_desc":
        default:
          return b.totalSpent - a.totalSpent;
      }
    });

    return NextResponse.json({
      items: filtered,
      summary,
      regions,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "查询会员列表失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
