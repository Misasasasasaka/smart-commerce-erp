export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildProductFilterWhere,
  filterProductsByStockAlert,
  requireCatalogAuth,
} from "@/app/api/catalog/helpers";

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Prevent CSV formula injection when opened in Excel
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") || "products";

  const requiredPermissions =
    type === "campaigns"
      ? ["content:export", "content:read", "content:write", "content:*"]
      : ["catalog:export", "catalog:read", "catalog:write", "catalog:*"];

  const auth = await requireCatalogAuth(req, requiredPermissions);
  if (!auth.ok) return auth.response;

  try {
    const stamp = new Date().toISOString().slice(0, 10);

    if (type === "products") {
      const idsParam = searchParams.get("ids")?.trim() || "";
      let where: Record<string, unknown> = {};
      let stockAlert = "ALL";

      if (idsParam) {
        where = { id: { in: idsParam.split(",").filter(Boolean) } };
      } else {
        const filterResult = buildProductFilterWhere(searchParams);
        if (!filterResult.ok) {
          return filterResult.response;
        }
        where = filterResult.where;
        stockAlert = filterResult.stockAlert;
      }

      const rawProducts = await prisma.product.findMany({
        where,
        orderBy: { createdAt: "desc" },
      });

      const products = idsParam ? rawProducts : filterProductsByStockAlert(rawProducts, stockAlert);

      const csv = buildCsv(
        [
          "SKU编码",
          "商品名称",
          "分类",
          "品牌",
          "规格",
          "仓库",
          "售价(元)",
          "原价(元)",
          "成本价(元)",
          "当前库存",
          "安全库存",
          "单位",
          "总销量",
          "状态",
          "卖点描述",
        ],
        products.map((p) => [
          p.skuCode,
          p.name,
          p.category,
          p.brand,
          p.spec,
          p.warehouse,
          p.price,
          p.originalPrice,
          p.costPrice,
          p.stock,
          p.safetyStock,
          p.unit,
          p.totalSales,
          p.status,
          p.description,
        ])
      );

      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="products-${stamp}.csv"`,
        },
      });
    }

    if (type === "categories") {
      const [categories, counts] = await Promise.all([
        prisma.category.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] }),
        prisma.product.groupBy({ by: ["category"], _count: { _all: true } }),
      ]);
      const countMap = new Map(counts.map((c) => [c.category, c._count._all]));
      const csv = buildCsv(
        ["分类编码", "分类名称", "上级类目", "排序", "关联商品数", "状态"],
        categories.map((c) => [
          c.code,
          c.name,
          c.parentName,
          c.sortOrder,
          countMap.get(c.name) ?? 0,
          c.status === "ACTIVE" ? "显示中" : "已隐藏",
        ])
      );
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="categories-${stamp}.csv"`,
        },
      });
    }

    if (type === "brands") {
      const [brands, products] = await Promise.all([
        prisma.brand.findMany({ orderBy: { createdAt: "desc" } }),
        prisma.product.findMany({ select: { brand: true, status: true, totalSales: true } }),
      ]);
      const csv = buildCsv(
        ["品牌名称", "产地", "状态", "全部商品数", "在售商品数", "总销量", "品牌简介"],
        brands.map((b) => {
          const list = products.filter((p) => p.brand === b.name);
          const onSale = list.filter((p) => p.status === "ON_SALE").length;
          const sales = list.reduce((s, p) => s + p.totalSales, 0);
          return [b.name, b.origin, b.status === "ACTIVE" ? "启用" : "停用", list.length, onSale, sales, b.description];
        })
      );
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="brands-${stamp}.csv"`,
        },
      });
    }

    if (type === "campaigns") {
      const campaigns = await prisma.campaign.findMany({ orderBy: { id: "desc" } });
      const csv = buildCsv(
        ["活动名称", "活动周期", "预算(元)", "完成进度(%)", "状态"],
        campaigns.map((c) => [c.name, c.dateRange, c.budget, c.progress, c.status])
      );
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="campaigns-${stamp}.csv"`,
        },
      });
    }

    return NextResponse.json({ error: "不支持的导出类型" }, { status: 400 });
  } catch (error) {
    console.error("[GET /api/catalog/export]", error);
    return NextResponse.json({ error: "导出 CSV 失败" }, { status: 500 });
  }
}
