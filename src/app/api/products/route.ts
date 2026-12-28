import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() || "";
  const status = searchParams.get("status") || "ALL";
  const category = searchParams.get("category") || "ALL";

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
      detail: `商品【${product.name}】(${product.skuCode}) 已录入系统`,
      timeLabel: "刚刚",
    },
  });

  return NextResponse.json({ product }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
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
