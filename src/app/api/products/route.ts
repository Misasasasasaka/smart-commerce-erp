import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasAnyRequiredPermission, requireAuthAndPermission } from "@/lib/auth";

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
  status: true,
  imageEmoji: true,
  description: true,
  createdAt: true,
} as const;

const ADMIN_PRODUCT_READ_PERMS = [
  "catalog:read",
  "catalog:write",
  "catalog:*",
  "warehouse:read",
  "warehouse:*",
  "procurement:read",
  "procurement:*",
  "orders:read",
  "orders:*",
  "dashboard:read",
  "dashboard:*",
];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() || "";
  const rawStatus = searchParams.get("status")?.trim() || "";
  const category = searchParams.get("category") || "ALL";

  const authCheck = await requireAuthAndPermission(req, []);
  const isStaffReader =
    authCheck.ok && hasAnyRequiredPermission(authCheck.auth.permissions, ADMIN_PRODUCT_READ_PERMS);

  // 非后台授权用户（匿名或 BUYER）：默认拒绝缺 status 的全量请求，仅允许显式 status=ON_SALE，且排除 HIDDEN 分类并最小化字段
  if (!isStaffReader) {
    if (rawStatus.toUpperCase() !== "ON_SALE") {
      if (!authCheck.ok) {
        return authCheck.response;
      }
      return NextResponse.json(
        { error: "权限不足：仅允许查询公开在售商品（status=ON_SALE）", code: "FORBIDDEN" },
        { status: 403 }
      );
    }

    const hiddenCategories = await prisma.category.findMany({
      where: { status: "HIDDEN" },
      select: { name: true },
    });
    const hiddenCategoryNames = hiddenCategories.map((c) => c.name);

    const publicWhere: Record<string, unknown> = {
      status: "ON_SALE",
    };
    const andFilters: Record<string, unknown>[] = [];
    if (hiddenCategoryNames.length > 0) {
      andFilters.push({ category: { notIn: hiddenCategoryNames } });
    }
    if (category !== "ALL") {
      andFilters.push({ category });
    }
    if (q) {
      andFilters.push({
        OR: [
          { name: { contains: q } },
          { skuCode: { contains: q } },
          { spec: { contains: q } },
        ],
      });
    }
    if (andFilters.length > 0) {
      publicWhere.AND = andFilters;
    }

    const [products, publicMeta] = await Promise.all([
      prisma.product.findMany({
        where: publicWhere,
        select: PUBLIC_PRODUCT_SELECT,
        orderBy: { createdAt: "desc" },
      }),
      prisma.product.findMany({
        where: {
          status: "ON_SALE",
          ...(hiddenCategoryNames.length > 0
            ? { category: { notIn: hiddenCategoryNames } }
            : {}),
        },
        select: { category: true },
      }),
    ]);

    const categories = Array.from(new Set(publicMeta.map((p) => p.category)));
    return NextResponse.json({
      products,
      counts: { ON_SALE: publicMeta.length },
      categories,
    });
  }

  // 后台授权角色视图
  const status = rawStatus || "ALL";
  const where: Record<string, unknown> = {};
  if (status !== "ALL") where.status = status;
  if (category !== "ALL") where.category = category;
  if (q) {
    where.OR = [
      { name: { contains: q } },
      { skuCode: { contains: q } },
      { spec: { contains: q } },
    ];
  }

  const [products, allProducts] = await Promise.all([
    prisma.product.findMany({ where, orderBy: { createdAt: "desc" } }),
    prisma.product.findMany({ select: { status: true, category: true } }),
  ]);

  const counts = allProducts.reduce<Record<string, number>>((acc, p) => {
    acc[p.status] = (acc[p.status] || 0) + 1;
    acc.ALL = (acc.ALL || 0) + 1;
    return acc;
  }, {});

  const categories = Array.from(new Set(allProducts.map((p) => p.category)));

  return NextResponse.json({ products, counts, categories });
}

export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["catalog:write", "catalog:*"]);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const skuCode = body.skuCode || `PROD${Date.now().toString().slice(-10)}`;

  const product = await prisma.product.create({
    data: {
      skuCode,
      name: body.name,
      category: body.category || "服饰鞋靴",
      spec: body.spec || "默认规格",
      warehouse: body.warehouse || "主仓库",
      price: Number(body.price) || 99,
      originalPrice: Number(body.originalPrice) || Number(body.price) || 129,
      costPrice: Number(body.costPrice) || Math.round((Number(body.price) || 99) * 0.5),
      stock: Number(body.stock) || 100,
      safetyStock: Number(body.safetyStock) || 50,
      status: body.status || "ON_SALE",
      imageEmoji: body.imageEmoji || "🛍️",
      description: body.description || "平台精选优质商品，支持 7 天无理由退换。",
    },
  });

  await prisma.activityLog.create({
    data: {
      type: "STOCK",
      title: "新增上架商品",
      detail: `操作人 ${authCheck.auth.user.username} 录入商品【${product.name}】(${product.skuCode})`,
      timeLabel: "刚刚",
    },
  });

  return NextResponse.json({ product }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["catalog:write", "catalog:*"]);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const ids: string[] = Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "请先选择商品" }, { status: 400 });
  }

  const data: Record<string, unknown> = {};
  if (body.status) data.status = body.status;
  if (body.price !== undefined) data.price = Number(body.price);
  if (body.stock !== undefined) data.stock = Number(body.stock);

  await prisma.product.updateMany({
    where: { id: { in: ids } },
    data,
  });

  return NextResponse.json({ updated: ids.length });
}
