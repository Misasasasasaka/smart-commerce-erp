import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const type = new URL(req.url).searchParams.get("type") || "";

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
        include: { items: true },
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
        include: { orders: true, afterSales: true },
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
        include: { product: true, user: true },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ items });
    }

    case "users": {
      const items = await prisma.user.findMany({ orderBy: { createdAt: "desc" } });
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
  const body = await req.json();
  const { type } = body;

  if (type === "categories") {
    const created = await prisma.category.create({
      data: {
        name: body.name,
        code: body.code || `CAT-${Date.now().toString().slice(-4)}`,
        parentName: body.parentName || "顶级分类",
        sortOrder: Number(body.sortOrder) || 10,
      },
    });
    return NextResponse.json({ item: created }, { status: 201 });
  }

  if (type === "brands") {
    const created = await prisma.brand.create({
      data: {
        name: body.name,
        logoEmoji: body.logoEmoji || "🏷️",
        origin: body.origin || "中国",
        description: body.description || "",
      },
    });
    return NextResponse.json({ item: created }, { status: 201 });
  }

  if (type === "suppliers") {
    const created = await prisma.supplier.create({
      data: {
        name: body.name,
        category: body.category || "综合供应链",
        contactName: body.contactName || "业务经理",
        contactPhone: body.contactPhone || "138-0000-0000",
        rating: Number(body.rating) || 95.0,
        onTimeRate: Number(body.onTimeRate) || 96.0,
      },
    });
    return NextResponse.json({ item: created }, { status: 201 });
  }

  if (type === "users") {
    const created = await prisma.user.create({
      data: {
        username: body.username,
        nickname: body.nickname || body.username,
        email: body.email || `${body.username}@smartcommerce.local`,
        role: body.role || "OPERATOR",
        region: body.region || "华东区",
      },
    });
    return NextResponse.json({ item: created }, { status: 201 });
  }

  return NextResponse.json({ error: "不支持的新增类型" }, { status: 400 });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json();
  const { type } = body;

  if (type === "shipments") {
    const updated = await prisma.order.update({
      where: { id: body.id },
      data: {
        carrier: body.carrier || "顺丰速运",
        trackingNo: body.trackingNo || `SF${Date.now().toString().slice(-10)}`,
        status: "COMPLETED",
      },
    });
    return NextResponse.json({ item: updated });
  }

  if (type === "reviews") {
    const updated = await prisma.review.update({
      where: { id: body.id },
      data: { reply: body.reply },
    });
    return NextResponse.json({ item: updated });
  }

  if (type === "categories") {
    const updated = await prisma.category.update({
      where: { id: body.id },
      data: { status: body.status },
    });
    return NextResponse.json({ item: updated });
  }

  if (type === "users") {
    const updated = await prisma.user.update({
      where: { id: body.id },
      data: { status: body.status },
    });
    return NextResponse.json({ item: updated });
  }

  return NextResponse.json({ error: "不支持的更新类型" }, { status: 400 });
}
