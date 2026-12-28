export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseJsonBody, requireCatalogAuth } from "@/app/api/catalog/helpers";

const VALID_STATUSES = new Set(["ACTIVE", "HIDDEN"]);

function generateCategoryCode(): string {
  const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `CAT-${Date.now().toString().slice(-4)}${suffix}`;
}

export async function GET(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:read", "catalog:write", "catalog:*"]);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim() || "";
    const status = searchParams.get("status") || "ALL";
    const parentName = searchParams.get("parentName") || "ALL";

    const where: Record<string, unknown> = {};
    if (status !== "ALL" && VALID_STATUSES.has(status)) {
      where.status = status;
    }
    if (parentName !== "ALL") {
      where.parentName = parentName;
    }
    if (q) {
      where.OR = [
        { name: { contains: q } },
        { code: { contains: q } },
        { parentName: { contains: q } },
      ];
    }

    const [categories, allCategories, productCounts, onSaleCounts] = await Promise.all([
      prisma.category.findMany({
        where,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      }),
      prisma.category.findMany({
        select: { status: true, parentName: true },
      }),
      prisma.product.groupBy({
        by: ["category"],
        _count: { _all: true },
      }),
      prisma.product.groupBy({
        by: ["category"],
        where: { status: "ON_SALE" },
        _count: { _all: true },
      }),
    ]);

    const totalMap = new Map(productCounts.map((item) => [item.category, item._count._all]));
    const onSaleMap = new Map(onSaleCounts.map((item) => [item.category, item._count._all]));

    const items = categories.map((c) => ({
      ...c,
      productCount: totalMap.get(c.name) ?? 0,
      onSaleCount: onSaleMap.get(c.name) ?? 0,
    }));

    const summary = {
      total: allCategories.length,
      active: allCategories.filter((c) => c.status === "ACTIVE").length,
      hidden: allCategories.filter((c) => c.status === "HIDDEN").length,
      totalProducts: productCounts.reduce((acc, item) => acc + item._count._all, 0),
    };

    const parentNames = Array.from(new Set(allCategories.map((c) => c.parentName).filter(Boolean)));

    return NextResponse.json({ categories: items, summary, parentNames });
  } catch (error) {
    console.error("[GET /api/catalog/categories]", error);
    return NextResponse.json({ error: "获取商品分类列表失败" }, { status: 500 });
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
    const rawCode = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    const parentName = typeof body.parentName === "string" && body.parentName.trim() ? body.parentName.trim() : "顶级分类";
    const status = typeof body.status === "string" && VALID_STATUSES.has(body.status) ? body.status : "ACTIVE";
    const sortOrder =
      body.sortOrder === undefined || body.sortOrder === null || body.sortOrder === ""
        ? 10
        : Number(body.sortOrder);

    if (!name) {
      return NextResponse.json({ error: "分类名称不能为空" }, { status: 400 });
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      return NextResponse.json({ error: "排序值必须为大于等于 0 的整数" }, { status: 400 });
    }

    const code = rawCode || generateCategoryCode();

    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.category.findFirst({
        where: { OR: [{ name }, { code }] },
      });
      if (existing) {
        if (existing.name === name) {
          throw new Error("DUPLICATE_NAME");
        }
        throw new Error("DUPLICATE_CODE");
      }

      const category = await tx.category.create({
        data: { name, code, parentName, sortOrder, status },
      });

      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "新增商品分类",
          detail: `分类【${category.name}】(${category.code}) 已创建，上级类目：${category.parentName}（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return category;
    });

    return NextResponse.json({ category: { ...created, productCount: 0, onSaleCount: 0 } }, { status: 201 });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "DUPLICATE_NAME") {
        return NextResponse.json({ error: "分类名称已存在，请更换名称" }, { status: 400 });
      }
      if (error.message === "DUPLICATE_CODE") {
        return NextResponse.json({ error: "分类编码已存在，请更换编码" }, { status: 400 });
      }
    }
    console.error("[POST /api/catalog/categories]", error);
    return NextResponse.json({ error: "创建商品分类失败" }, { status: 500 });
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
      return NextResponse.json({ error: "缺少分类 ID" }, { status: 400 });
    }

    const name = body.name !== undefined ? String(body.name).trim() : undefined;
    const code = body.code !== undefined ? String(body.code).trim().toUpperCase() : undefined;
    const parentName = body.parentName !== undefined ? String(body.parentName).trim() : undefined;
    const status = body.status !== undefined ? String(body.status) : undefined;
    const sortOrder =
      body.sortOrder !== undefined
        ? body.sortOrder === null || body.sortOrder === ""
          ? NaN
          : Number(body.sortOrder)
        : undefined;

    if (name !== undefined && !name) {
      return NextResponse.json({ error: "分类名称不能为空" }, { status: 400 });
    }
    if (code !== undefined && !code) {
      return NextResponse.json({ error: "分类编码不能为空" }, { status: 400 });
    }
    if (status !== undefined && !VALID_STATUSES.has(status)) {
      return NextResponse.json({ error: "分类状态不合法，仅支持 ACTIVE 或 HIDDEN" }, { status: 400 });
    }
    if (sortOrder !== undefined && (!Number.isInteger(sortOrder) || sortOrder < 0)) {
      return NextResponse.json({ error: "排序值必须为大于等于 0 的整数" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.category.findUnique({ where: { id } });
      if (!current) {
        throw new Error("NOT_FOUND");
      }

      if (name && name !== current.name) {
        const dupName = await tx.category.findUnique({ where: { name } });
        if (dupName) throw new Error("DUPLICATE_NAME");
      }
      if (code && code !== current.code) {
        const dupCode = await tx.category.findUnique({ where: { code } });
        if (dupCode) throw new Error("DUPLICATE_CODE");
      }

      const category = await tx.category.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(code !== undefined ? { code } : {}),
          ...(parentName !== undefined ? { parentName: parentName || "顶级分类" } : {}),
          ...(sortOrder !== undefined ? { sortOrder } : {}),
          ...(status !== undefined ? { status } : {}),
        },
      });

      if (name && name !== current.name) {
        await tx.product.updateMany({
          where: { category: current.name },
          data: { category: name },
        });
      }

      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "更新商品分类",
          detail: `分类【${category.name}】(${category.code}) 配置已更新，当前状态：${category.status === "ACTIVE" ? "显示中" : "已隐藏"}（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return category;
    });

    return NextResponse.json({ category: updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "商品分类不存在" }, { status: 404 });
      }
      if (error.message === "DUPLICATE_NAME") {
        return NextResponse.json({ error: "分类名称已存在，请更换名称" }, { status: 400 });
      }
      if (error.message === "DUPLICATE_CODE") {
        return NextResponse.json({ error: "分类编码已存在，请更换编码" }, { status: 400 });
      }
    }
    console.error("[PUT/PATCH /api/catalog/categories]", error);
    return NextResponse.json({ error: "更新商品分类失败" }, { status: 500 });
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
      return NextResponse.json({ error: "缺少要删除的分类 ID" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const category = await tx.category.findUnique({ where: { id } });
      if (!category) {
        throw new Error("NOT_FOUND");
      }

      const linkedCount = await tx.product.count({
        where: { category: category.name },
      });
      if (linkedCount > 0) {
        throw new Error(`HAS_PRODUCTS:${linkedCount}`);
      }

      await tx.category.delete({ where: { id } });
      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "删除商品分类",
          detail: `已删除分类【${category.name}】(${category.code})（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return category;
    });

    return NextResponse.json({ deleted: true, id: result.id });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "商品分类不存在" }, { status: 404 });
      }
      if (error.message.startsWith("HAS_PRODUCTS:")) {
        const count = error.message.split(":")[1];
        return NextResponse.json(
          { error: `该分类下仍关联 ${count} 款商品，请先调整商品分类后再删除` },
          { status: 400 }
        );
      }
    }
    console.error("[DELETE /api/catalog/categories]", error);
    return NextResponse.json({ error: "删除商品分类失败" }, { status: 500 });
  }
}
