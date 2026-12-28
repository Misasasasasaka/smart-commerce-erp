import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

const MODULE_PERMISSION_MAP: Record<string, string[]> = {
  categories: ["catalog:category", "catalog:*"],
  brands: ["catalog:brand", "catalog:*"],
  suppliers: ["procurement:supplier", "procurement:*"],
  shipments: ["warehouse:shipment", "warehouse:*"],
  "stock-ledger": ["warehouse:ledger", "warehouse:*"],
  members: ["trade:member", "trade:*"],
  reviews: ["trade:review", "trade:*"],
  users: ["system:user"],
  roles: ["system:role"],
};

const VALID_CATEGORY_STATUSES = new Set(["ACTIVE", "HIDDEN"]);
const VALID_USER_STATUSES = new Set(["ACTIVE", "DISABLED"]);
const SHIPPABLE_ORDER_STATUSES = new Set(["PENDING_CONFIRM", "PENDING_SHIP", "PARTIAL_SHIPPED"]);

export async function GET(req: NextRequest) {
  const type = (new URL(req.url).searchParams.get("type") || "").trim();
  const requiredPerms = MODULE_PERMISSION_MAP[type];
  if (!requiredPerms) {
    const authOnly = await requireAuthAndPermission(req, []);
    if (!authOnly.ok) return authOnly.response;
    return NextResponse.json({ error: "未知模块类型" }, { status: 400 });
  }

  const authCheck = await requireAuthAndPermission(req, requiredPerms);
  if (!authCheck.ok) return authCheck.response;

  switch (type) {
    case "categories": {
      const [categories, products] = await Promise.all([
        prisma.category.findMany({ orderBy: { sortOrder: "asc" } }),
        prisma.product.findMany({ select: { category: true } }),
      ]);
      const countMap = products.reduce<Record<string, number>>((acc, p) => {
        acc[p.category] = (acc[p.category] || 0) + 1;
        return acc;
      }, {});
      return NextResponse.json({
        items: categories.map((c) => ({ ...c, productCount: countMap[c.name] || 0 })),
      });
    }

    case "brands": {
      const [brands, products] = await Promise.all([
        prisma.brand.findMany({ orderBy: { createdAt: "desc" } }),
        prisma.product.findMany({ select: { brand: true } }),
      ]);
      const countMap = products.reduce<Record<string, number>>((acc, p) => {
        acc[p.brand] = (acc[p.brand] || 0) + 1;
        return acc;
      }, {});
      return NextResponse.json({
        items: brands.map((b) => ({ ...b, productCount: countMap[b.name] || 0 })),
      });
    }

    case "suppliers": {
      const suppliers = await prisma.supplier.findMany({
        include: { purchaseOrders: true },
        orderBy: { rating: "desc" },
      });
      return NextResponse.json({ items: suppliers });
    }

    case "shipments": {
      const orders = await prisma.order.findMany({
        include: { items: true, afterSales: true },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ items: orders });
    }

    case "stock-ledger": {
      const items = await prisma.stockLedger.findMany({ orderBy: { createdAt: "desc" } });
      return NextResponse.json({ items });
    }

    case "members": {
      const members = await prisma.user.findMany({
        where: { role: "BUYER" },
        select: {
          id: true,
          username: true,
          nickname: true,
          email: true,
          region: true,
          status: true,
          createdAt: true,
          orders: true,
          afterSales: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({
        items: members.map((m) => ({
          id: m.id,
          username: m.username,
          nickname: m.nickname,
          email: m.email,
          region: m.region,
          status: m.status,
          orderCount: m.orders.length,
          totalSpent: m.orders.reduce((s, o) => s + o.totalAmount, 0),
          refundCount: m.afterSales.length,
          createdAt: m.createdAt,
        })),
      });
    }

    case "reviews": {
      const items = await prisma.review.findMany({
        include: {
          product: true,
          user: {
            select: {
              id: true,
              username: true,
              nickname: true,
              role: true,
              region: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ items });
    }

    case "users": {
      const items = await prisma.user.findMany({
        select: {
          id: true,
          username: true,
          nickname: true,
          email: true,
          role: true,
          region: true,
          status: true,
          avatar: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ items });
    }

    case "roles": {
      const [roles, users] = await Promise.all([
        prisma.role.findMany({ orderBy: { createdAt: "asc" } }),
        prisma.user.findMany({ select: { role: true } }),
      ]);
      const countMap = users.reduce<Record<string, number>>((acc, u) => {
        acc[u.role] = (acc[u.role] || 0) + 1;
        return acc;
      }, {});
      return NextResponse.json({
        items: roles.map((r) => ({ ...r, userCount: countMap[r.roleKey] || 0 })),
      });
    }

    default:
      return NextResponse.json({ error: "未知模块类型" }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, []);
  if (!authCheck.ok) return authCheck.response;
  return NextResponse.json(
    {
      error: "旧版 /api/modules 写入入口已下线，请改用对应业务模块专用接口（含完整库存/售后/财务事务与 RBAC 守卫）",
      code: "LEGACY_ENDPOINT_REMOVED",
    },
    { status: 410 }
  );
}

export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, []);
  if (!authCheck.ok) return authCheck.response;
  return NextResponse.json(
    {
      error: "旧版 /api/modules 变更入口已下线，请改用对应业务模块专用接口（含完整库存/售后/财务事务与 RBAC 守卫）",
      code: "LEGACY_ENDPOINT_REMOVED",
    },
    { status: 410 }
  );
}
