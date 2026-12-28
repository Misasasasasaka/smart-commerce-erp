export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseJsonBody, requireCatalogAuth } from "@/app/api/catalog/helpers";

const VALID_STATUSES = new Set(["ACTIVE", "DISABLED"]);

export async function GET(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:read", "catalog:write", "catalog:*"]);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim() || "";
    const status = searchParams.get("status") || "ALL";
    const origin = searchParams.get("origin") || "ALL";
    const productFilter = searchParams.get("productFilter") || "ALL";

    const where: Record<string, unknown> = {};
    if (status !== "ALL" && VALID_STATUSES.has(status)) {
      where.status = status;
    }
    if (origin !== "ALL") {
      where.origin = origin;
    }
    if (q) {
      where.OR = [
        { name: { contains: q } },
        { origin: { contains: q } },
        { description: { contains: q } },
      ];
    }

    const [brands, allBrands, allProducts] = await Promise.all([
      prisma.brand.findMany({ where, orderBy: { createdAt: "desc" } }),
      prisma.brand.findMany({ select: { status: true, origin: true } }),
      prisma.product.findMany({
        select: { brand: true, status: true, stock: true, totalSales: true },
      }),
    ]);

    const statsMap = new Map<
      string,
      { totalCount: number; onSaleCount: number; totalStock: number; totalSales: number }
    >();

    for (const p of allProducts) {
      const prev = statsMap.get(p.brand) || {
        totalCount: 0,
        onSaleCount: 0,
        totalStock: 0,
        totalSales: 0,
      };
      prev.totalCount += 1;
      if (p.status === "ON_SALE") prev.onSaleCount += 1;
      prev.totalStock += p.stock;
      prev.totalSales += p.totalSales;
      statsMap.set(p.brand, prev);
    }

    let items = brands.map((b) => {
      const stat = statsMap.get(b.name) || {
        totalCount: 0,
        onSaleCount: 0,
        totalStock: 0,
        totalSales: 0,
      };
      return {
        ...b,
        productCount: stat.totalCount,
        onSaleCount: stat.onSaleCount,
        totalStock: stat.totalStock,
        totalSales: stat.totalSales,
      };
    });

    if (productFilter === "HAS_ON_SALE") {
      items = items.filter((b) => b.onSaleCount > 0);
    } else if (productFilter === "NO_ON_SALE") {
      items = items.filter((b) => b.onSaleCount === 0);
    } else if (productFilter === "HIGH_COVERAGE") {
      items = items.filter((b) => b.onSaleCount >= 2);
    }

    const summary = {
      total: allBrands.length,
      active: allBrands.filter((b) => b.status === "ACTIVE").length,
      disabled: allBrands.filter((b) => b.status === "DISABLED").length,
      totalOnSaleProducts: allProducts.filter((p) => p.status === "ON_SALE").length,
      totalSales: allProducts.reduce((acc, p) => acc + p.totalSales, 0),
    };

    const origins = Array.from(new Set(allBrands.map((b) => b.origin).filter(Boolean)));

    return NextResponse.json({ brands: items, summary, origins });
  } catch (error) {
    console.error("[GET /api/catalog/brands]", error);
    return NextResponse.json({ error: "获取品牌列表失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:write", "catalog:*"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const logoEmoji = typeof body.logoEmoji === "string" && body.logoEmoji.trim() ? body.logoEmoji.trim() : "🏷️";
    const origin = typeof body.origin === "string" && body.origin.trim() ? body.origin.trim() : "中国";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const status = typeof body.status === "string" && VALID_STATUSES.has(body.status) ? body.status : "ACTIVE";

    if (!name) {
      return NextResponse.json({ error: "品牌名称不能为空" }, { status: 400 });
    }

    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.brand.findUnique({ where: { name } });
      if (existing) {
        throw new Error("DUPLICATE_NAME");
      }

      const brand = await tx.brand.create({
        data: { name, logoEmoji, origin, description, status },
      });

      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "新增合作品牌",
          detail: `品牌【${brand.name}】（产地：${brand.origin}）已录入档案（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return brand;
    });

    return NextResponse.json(
      { brand: { ...created, productCount: 0, onSaleCount: 0, totalStock: 0, totalSales: 0 } },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof Error && error.message === "DUPLICATE_NAME") {
      return NextResponse.json({ error: "品牌名称已存在，请勿重复创建" }, { status: 400 });
    }
    console.error("[POST /api/catalog/brands]", error);
    return NextResponse.json({ error: "创建品牌失败" }, { status: 500 });
  }
}

async function handleUpdate(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:write", "catalog:*"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "缺少品牌 ID" }, { status: 400 });
    }

    const name = body.name !== undefined ? String(body.name).trim() : undefined;
    const logoEmoji = body.logoEmoji !== undefined ? String(body.logoEmoji).trim() : undefined;
    const origin = body.origin !== undefined ? String(body.origin).trim() : undefined;
    const description = body.description !== undefined ? String(body.description).trim() : undefined;
    const status = body.status !== undefined ? String(body.status) : undefined;

    if (name !== undefined && !name) {
      return NextResponse.json({ error: "品牌名称不能为空" }, { status: 400 });
    }
    if (status !== undefined && !VALID_STATUSES.has(status)) {
      return NextResponse.json({ error: "品牌状态不合法，仅支持 ACTIVE 或 DISABLED" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.brand.findUnique({ where: { id } });
      if (!current) {
        throw new Error("NOT_FOUND");
      }

      if (name && name !== current.name) {
        const dup = await tx.brand.findUnique({ where: { name } });
        if (dup) throw new Error("DUPLICATE_NAME");
      }

      const brand = await tx.brand.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(logoEmoji !== undefined ? { logoEmoji: logoEmoji || "🏷️" } : {}),
          ...(origin !== undefined ? { origin: origin || "中国" } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(status !== undefined ? { status } : {}),
        },
      });

      if (name && name !== current.name) {
        await tx.product.updateMany({
          where: { brand: current.name },
          data: { brand: name },
        });
      }

      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "更新品牌档案",
          detail: `品牌【${brand.name}】档案信息已更新（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return brand;
    });

    return NextResponse.json({ brand: updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "品牌不存在" }, { status: 404 });
      }
      if (error.message === "DUPLICATE_NAME") {
        return NextResponse.json({ error: "品牌名称已存在，请更换名称" }, { status: 400 });
      }
    }
    console.error("[PUT/PATCH /api/catalog/brands]", error);
    return NextResponse.json({ error: "更新品牌失败" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  return handleUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleUpdate(req);
}

export async function DELETE(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:delete", "catalog:write", "catalog:*"]);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    let id = searchParams.get("id")?.trim() || "";
    if (!id) {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return parsed.response;
      id = typeof parsed.data.id === "string" ? parsed.data.id.trim() : "";
    }

    if (!id) {
      return NextResponse.json({ error: "缺少要删除的品牌 ID" }, { status: 400 });
    }

    const deleted = await prisma.$transaction(async (tx) => {
      const brand = await tx.brand.findUnique({ where: { id } });
      if (!brand) {
        throw new Error("NOT_FOUND");
      }

      const linkedCount = await tx.product.count({ where: { brand: brand.name } });
      if (linkedCount > 0) {
        throw new Error(`HAS_PRODUCTS:${linkedCount}`);
      }

      await tx.brand.delete({ where: { id } });
      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "删除品牌档案",
          detail: `已删除品牌【${brand.name}】（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return brand;
    });

    return NextResponse.json({ deleted: true, id: deleted.id });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "品牌不存在" }, { status: 404 });
      }
      if (error.message.startsWith("HAS_PRODUCTS:")) {
        const count = error.message.split(":")[1];
        return NextResponse.json(
          { error: `该品牌下仍关联 ${count} 款商品，请先修改商品品牌后再删除` },
          { status: 400 }
        );
      }
    }
    console.error("[DELETE /api/catalog/brands]", error);
    return NextResponse.json({ error: "删除品牌失败" }, { status: 500 });
  }
}
