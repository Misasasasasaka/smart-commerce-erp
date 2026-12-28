export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildProductFilterWhere,
  filterProductsByStockAlert,
  parseJsonBody,
  requireCatalogAuth,
  tryGetCatalogAuth,
  VALID_PRODUCT_STATUSES,
} from "@/app/api/catalog/helpers";

function generateLedgerNo(suffix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `SL-${datePart}-${suffix}-${rand}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sort = searchParams.get("sort") || "newest";
    const rawStatusParam = searchParams.get("status");
    const requestedStatus = rawStatusParam ? rawStatusParam.trim().toUpperCase() : null;
    const requestedWarehouse = searchParams.get("warehouse")?.trim() || "ALL";
    const requestedStockAlert = searchParams.get("stockAlert")?.trim() || "ALL";
    const requestedScope = searchParams.get("scope")?.trim().toLowerCase() || "";

    // 判断是否显式请求了内部管理视图（非 ON_SALE 状态、仓库/库存预警筛选或 scope=admin）
    const requestsAdminOnlyView =
      (requestedStatus !== null && requestedStatus !== "ON_SALE") ||
      requestedWarehouse !== "ALL" ||
      requestedStockAlert !== "ALL" ||
      requestedScope === "admin";

    if (requestsAdminOnlyView) {
      const authCheck = await requireCatalogAuth(req, ["catalog:read", "catalog:write"]);
      if (!authCheck.ok) return authCheck.response;
    }

    const adminAuth = requestsAdminOnlyView
      ? { authorized: true as const }
      : (await tryGetCatalogAuth(req, ["catalog:read", "catalog:write"]))
      ? { authorized: true as const }
      : { authorized: false as const };

    const filterResult = buildProductFilterWhere(searchParams);
    if (!filterResult.ok) {
      return filterResult.response;
    }

    let orderBy: Record<string, "asc" | "desc"> = { createdAt: "desc" };
    if (sort === "price_asc") orderBy = { price: "asc" };
    else if (sort === "price_desc") orderBy = { price: "desc" };
    else if (sort === "stock_asc") orderBy = { stock: "asc" };
    else if (sort === "sales_desc") orderBy = { totalSales: "desc" };

    // 公开 C 端模式（匿名或无商品目录读权限的已登录买家/其他角色）：
    // 强制仅返回 ON_SALE 商品、过滤 HIDDEN 分类（含显式指定隐藏分类时返回空）、且仅返回最小公共字段
    if (!adminAuth.authorized) {
      const explicitStatus = searchParams.get("status")?.trim().toUpperCase() || "";
      if (explicitStatus !== "ON_SALE") {
        return NextResponse.json(
          { error: "权限不足：非授权管理账号仅允许显式查询公开在售商品（status=ON_SALE）", code: "FORBIDDEN" },
          { status: 403 }
        );
      }
      const [categoryRows, allOnSalePublic] = await Promise.all([
        prisma.category.findMany({
          select: { name: true, status: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        }),
        prisma.product.findMany({
          where: { status: "ON_SALE" },
          select: { category: true, brand: true },
        }),
      ]);

      const hiddenCategoryNames = new Set(
        categoryRows.filter((c) => c.status === "HIDDEN").map((c) => c.name)
      );
      const hiddenCategoryLower = new Set(
        Array.from(hiddenCategoryNames).map((n) => n.toLowerCase())
      );

      const requestedCategory = searchParams.get("category")?.trim() || "ALL";
      const publicWhere: Record<string, unknown> = {
        ...filterResult.where,
        status: "ON_SALE",
      };
      delete publicWhere.warehouse;

      let publicProducts: Array<{
        id: string;
        skuCode: string;
        name: string;
        category: string;
        brand: string;
        spec: string;
        price: number;
        originalPrice: number;
        stock: number;
        unit: string;
        totalSales: number;
        imageEmoji: string;
        description: string;
      }> = [];

      if (requestedCategory !== "ALL" && hiddenCategoryLower.has(requestedCategory.toLowerCase())) {
        publicProducts = [];
      } else {
        if (hiddenCategoryNames.size > 0 && requestedCategory === "ALL") {
          publicWhere.category = { notIn: Array.from(hiddenCategoryNames) };
        }
        publicProducts = await prisma.product.findMany({
          where: publicWhere,
          orderBy,
          select: {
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
            imageEmoji: true,
            description: true,
          },
        });
      }

      const visibleOnSaleProducts = allOnSalePublic.filter(
        (p) => !hiddenCategoryNames.has(p.category)
      );
      const onSaleCategorySet = new Set(visibleOnSaleProducts.map((p) => p.category));
      const orderedActiveCategories = categoryRows
        .filter((c) => c.status !== "HIDDEN" && onSaleCategorySet.has(c.name))
        .map((c) => c.name);
      const categories = Array.from(
        new Set([...orderedActiveCategories, ...Array.from(onSaleCategorySet)])
      );
      const brands = Array.from(new Set(visibleOnSaleProducts.map((p) => p.brand)));

      return NextResponse.json({
        products: publicProducts,
        categories,
        brands,
      });
    }

    // 后台已登录且具备 catalog:read / catalog:write 权限的完整管理模式
    const [rawProducts, allProducts, categoryRows, brandRows] = await Promise.all([
      prisma.product.findMany({ where: filterResult.where, orderBy }),
      prisma.product.findMany({
        select: { status: true, category: true, brand: true, warehouse: true, stock: true, safetyStock: true },
      }),
      prisma.category.findMany({
        select: { name: true, status: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      }),
      prisma.brand.findMany({ select: { name: true }, orderBy: { createdAt: "desc" } }),
    ]);

    const products = filterProductsByStockAlert(rawProducts, filterResult.stockAlert);

    const counts = allProducts.reduce<Record<string, number>>((acc, p) => {
      acc[p.status] = (acc[p.status] || 0) + 1;
      acc.ALL = (acc.ALL || 0) + 1;
      return acc;
    }, {});

    const lowStockCount = allProducts.filter((p) => p.stock < p.safetyStock).length;
    const outOfStockCount = allProducts.filter((p) => p.stock === 0).length;

    const hiddenCategoryNames = new Set(
      categoryRows.filter((c) => c.status === "HIDDEN").map((c) => c.name)
    );
    const onSaleCategorySet = new Set(
      allProducts
        .filter((p) => p.status === "ON_SALE" && !hiddenCategoryNames.has(p.category))
        .map((p) => p.category)
    );
    const orderedActiveCategories = categoryRows
      .filter((c) => c.status !== "HIDDEN" && onSaleCategorySet.has(c.name))
      .map((c) => c.name);
    const categories = Array.from(
      new Set([...orderedActiveCategories, ...Array.from(onSaleCategorySet)])
    );

    const adminCategories = Array.from(
      new Set([...categoryRows.map((c) => c.name), ...allProducts.map((p) => p.category)])
    );

    const brands = Array.from(
      new Set([...brandRows.map((b) => b.name), ...allProducts.map((p) => p.brand)])
    );
    const warehouses = Array.from(
      new Set(["主仓库", "成品仓", "辅材仓", ...allProducts.map((p) => p.warehouse)])
    );

    return NextResponse.json({
      products,
      counts,
      categories,
      adminCategories,
      brands,
      warehouses,
      lowStockCount,
      outOfStockCount,
    });
  } catch (error) {
    console.error("[GET /api/products]", error);
    return NextResponse.json({ error: "获取商品列表失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:write"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const skuCode =
      typeof body.skuCode === "string" && body.skuCode.trim()
        ? body.skuCode.trim().toUpperCase()
        : `PROD${Date.now().toString().slice(-10)}`;
    const category = typeof body.category === "string" && body.category.trim() ? body.category.trim() : "服饰鞋靴";
    const brand = typeof body.brand === "string" && body.brand.trim() ? body.brand.trim() : "智联自营";
    const spec = typeof body.spec === "string" && body.spec.trim() ? body.spec.trim() : "默认规格";
    const warehouse = typeof body.warehouse === "string" && body.warehouse.trim() ? body.warehouse.trim() : "主仓库";
    const unit = typeof body.unit === "string" && body.unit.trim() ? body.unit.trim() : "件";
    const status =
      typeof body.status === "string" && VALID_PRODUCT_STATUSES.has(body.status) ? body.status : "ON_SALE";
    const imageEmoji = typeof body.imageEmoji === "string" && body.imageEmoji.trim() ? body.imageEmoji.trim() : "🛍️";
    const description =
      typeof body.description === "string" && body.description.trim()
        ? body.description.trim()
        : "平台精选优质商品，支持 7 天无理由退换。";

    const price = body.price === undefined || body.price === null || body.price === "" ? NaN : Number(body.price);
    const originalPrice =
      body.originalPrice === undefined || body.originalPrice === null || body.originalPrice === ""
        ? price
        : Number(body.originalPrice);
    const costPrice =
      body.costPrice === undefined || body.costPrice === null || body.costPrice === ""
        ? Number((price * 0.5).toFixed(2))
        : Number(body.costPrice);
    const stock = body.stock === undefined || body.stock === null || body.stock === "" ? 0 : Number(body.stock);
    const safetyStock =
      body.safetyStock === undefined || body.safetyStock === null || body.safetyStock === ""
        ? 50
        : Number(body.safetyStock);

    if (!name) {
      return NextResponse.json({ error: "商品名称不能为空" }, { status: 400 });
    }
    if (!Number.isFinite(price) || price < 0) {
      return NextResponse.json({ error: "商品售价必须为大于等于 0 的数字" }, { status: 400 });
    }
    if (!Number.isFinite(originalPrice) || originalPrice < 0) {
      return NextResponse.json({ error: "商品原价必须为大于等于 0 的数字" }, { status: 400 });
    }
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      return NextResponse.json({ error: "商品成本价必须为大于等于 0 的数字" }, { status: 400 });
    }
    if (!Number.isInteger(stock) || stock < 0) {
      return NextResponse.json({ error: "库存数量必须为大于等于 0 的整数" }, { status: 400 });
    }
    if (!Number.isInteger(safetyStock) || safetyStock < 0) {
      return NextResponse.json({ error: "安全库存必须为大于等于 0 的整数" }, { status: 400 });
    }

    const product = await prisma.$transaction(async (tx) => {
      const existing = await tx.product.findUnique({ where: { skuCode } });
      if (existing) {
        throw new Error("DUPLICATE_SKU");
      }

      const created = await tx.product.create({
        data: {
          skuCode,
          name,
          category,
          brand,
          spec,
          warehouse,
          price,
          originalPrice,
          costPrice,
          stock,
          safetyStock,
          unit,
          status,
          imageEmoji,
          description,
        },
      });

      if (created.stock > 0) {
        await tx.stockLedger.create({
          data: {
            ledgerNo: generateLedgerNo("INIT"),
            skuCode: created.skuCode,
            productName: created.name,
            warehouse: created.warehouse,
            changeType: "INBOUND",
            delta: created.stock,
            balanceAfter: created.stock,
            refNo: created.skuCode,
            operator: auth.actor,
          },
        });
      }

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "新增上架商品",
          detail: `商品【${created.name}】(${created.skuCode}) 已录入系统，初始库存 ${created.stock}${created.unit}（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return created;
    });

    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "DUPLICATE_SKU") {
      return NextResponse.json({ error: "SKU 编码已存在，请更换编码" }, { status: 400 });
    }
    console.error("[POST /api/products]", error);
    return NextResponse.json({ error: "创建商品失败" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:write"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "缺少商品 ID" }, { status: 400 });
    }

    const name = body.name !== undefined ? String(body.name).trim() : undefined;
    const skuCode = body.skuCode !== undefined ? String(body.skuCode).trim().toUpperCase() : undefined;
    const category = body.category !== undefined ? String(body.category).trim() : undefined;
    const brand = body.brand !== undefined ? String(body.brand).trim() : undefined;
    const spec = body.spec !== undefined ? String(body.spec).trim() : undefined;
    const warehouse = body.warehouse !== undefined ? String(body.warehouse).trim() : undefined;
    const unit = body.unit !== undefined ? String(body.unit).trim() : undefined;
    const status = body.status !== undefined ? String(body.status) : undefined;
    const imageEmoji = body.imageEmoji !== undefined ? String(body.imageEmoji).trim() : undefined;
    const description = body.description !== undefined ? String(body.description).trim() : undefined;

    const price =
      body.price !== undefined
        ? body.price === null || body.price === ""
          ? NaN
          : Number(body.price)
        : undefined;
    const originalPrice =
      body.originalPrice !== undefined
        ? body.originalPrice === null || body.originalPrice === ""
          ? NaN
          : Number(body.originalPrice)
        : undefined;
    const costPrice =
      body.costPrice !== undefined
        ? body.costPrice === null || body.costPrice === ""
          ? NaN
          : Number(body.costPrice)
        : undefined;
    const stock =
      body.stock !== undefined
        ? body.stock === null || body.stock === ""
          ? NaN
          : Number(body.stock)
        : undefined;
    const safetyStock =
      body.safetyStock !== undefined
        ? body.safetyStock === null || body.safetyStock === ""
          ? NaN
          : Number(body.safetyStock)
        : undefined;

    const expectedStock =
      body.expectedStock !== undefined && body.expectedStock !== null && body.expectedStock !== ""
        ? Number(body.expectedStock)
        : undefined;
    const expectedUpdatedAtRaw =
      typeof body.expectedUpdatedAt === "string" && body.expectedUpdatedAt.trim()
        ? body.expectedUpdatedAt.trim()
        : undefined;
    const expectedUpdatedAt = expectedUpdatedAtRaw ? new Date(expectedUpdatedAtRaw) : undefined;

    if (name !== undefined && !name) {
      return NextResponse.json({ error: "商品名称不能为空" }, { status: 400 });
    }
    if (skuCode !== undefined && !skuCode) {
      return NextResponse.json({ error: "SKU 编码不能为空" }, { status: 400 });
    }
    if (status !== undefined && !VALID_PRODUCT_STATUSES.has(status)) {
      return NextResponse.json({ error: "商品状态不合法" }, { status: 400 });
    }
    if (price !== undefined && (!Number.isFinite(price) || price < 0)) {
      return NextResponse.json({ error: "商品售价不能为负数" }, { status: 400 });
    }
    if (originalPrice !== undefined && (!Number.isFinite(originalPrice) || originalPrice < 0)) {
      return NextResponse.json({ error: "商品原价不能为负数" }, { status: 400 });
    }
    if (costPrice !== undefined && (!Number.isFinite(costPrice) || costPrice < 0)) {
      return NextResponse.json({ error: "商品成本价不能为负数" }, { status: 400 });
    }
    if (stock !== undefined && (!Number.isInteger(stock) || stock < 0)) {
      return NextResponse.json({ error: "库存数量必须为大于等于 0 的整数" }, { status: 400 });
    }
    if (safetyStock !== undefined && (!Number.isInteger(safetyStock) || safetyStock < 0)) {
      return NextResponse.json({ error: "安全库存必须为大于等于 0 的整数" }, { status: 400 });
    }
    if (expectedStock !== undefined && (!Number.isInteger(expectedStock) || expectedStock < 0)) {
      return NextResponse.json({ error: "expectedStock 必须为大于等于 0 的整数" }, { status: 400 });
    }
    if (expectedUpdatedAt && Number.isNaN(expectedUpdatedAt.getTime())) {
      return NextResponse.json({ error: "expectedUpdatedAt 时间格式不合法" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.product.findUnique({ where: { id } });
      if (!current) {
        throw new Error("NOT_FOUND");
      }

      if (skuCode && skuCode !== current.skuCode) {
        const dup = await tx.product.findUnique({ where: { skuCode } });
        if (dup) throw new Error("DUPLICATE_SKU");
      }

      const baseData: Record<string, unknown> = {
        ...(name !== undefined ? { name } : {}),
        ...(skuCode !== undefined ? { skuCode } : {}),
        ...(category !== undefined ? { category: category || current.category } : {}),
        ...(brand !== undefined ? { brand: brand || current.brand } : {}),
        ...(spec !== undefined ? { spec: spec || current.spec } : {}),
        ...(warehouse !== undefined ? { warehouse: warehouse || current.warehouse } : {}),
        ...(unit !== undefined ? { unit: unit || current.unit } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(imageEmoji !== undefined ? { imageEmoji: imageEmoji || current.imageEmoji } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(price !== undefined ? { price } : {}),
        ...(originalPrice !== undefined ? { originalPrice } : {}),
        ...(costPrice !== undefined ? { costPrice } : {}),
        ...(safetyStock !== undefined ? { safetyStock } : {}),
      };

      let product;
      let stockChanged = false;
      let stockDelta = 0;

      if (stock !== undefined) {
        // 绝对库存变更必须携带旧库存或版本号，防止并发订单扣减被静默覆盖
        if (expectedStock === undefined && !expectedUpdatedAt) {
          throw new Error("MISSING_STOCK_GUARD");
        }

        const baseStock = expectedStock !== undefined ? expectedStock : current.stock;
        const guardWhere: Record<string, unknown> = { id, stock: baseStock };
        if (expectedUpdatedAt) {
          guardWhere.updatedAt = expectedUpdatedAt;
        }

        const res = await tx.product.updateMany({
          where: guardWhere,
          data: {
            ...baseData,
            stock,
          },
        });

        if (res.count === 0) {
          const latest = await tx.product.findUnique({
            where: { id },
            select: { stock: true, updatedAt: true },
          });
          if (!latest) throw new Error("NOT_FOUND");
          throw new Error(`STOCK_CONFLICT:${latest.stock}:${latest.updatedAt.toISOString()}`);
        }

        const refreshed = await tx.product.findUnique({ where: { id } });
        if (!refreshed) throw new Error("NOT_FOUND");
        product = refreshed;

        stockDelta = stock - baseStock;
        stockChanged = stockDelta !== 0;
      } else {
        // 未显式变更库存时绝不写入 stock 字段，完全保留实时库存（如并发下单扣减结果）
        product = await tx.product.update({
          where: { id },
          data: baseData,
        });
      }

      if (stockChanged) {
        await tx.stockLedger.create({
          data: {
            ledgerNo: generateLedgerNo("ADJ"),
            skuCode: product.skuCode,
            productName: product.name,
            warehouse: product.warehouse,
            changeType: "ADJUST",
            delta: stockDelta,
            balanceAfter: product.stock,
            refNo: `EDIT-${product.skuCode}`,
            operator: auth.actor,
          },
        });
      }

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "编辑商品档案",
          detail: stockChanged
            ? `商品【${product.name}】(${product.skuCode}) 信息已更新，售价 ¥${product.price}，库存调整为 ${product.stock}（操作人：${auth.actor}）`
            : `商品【${product.name}】(${product.skuCode}) 基础信息已更新，售价 ¥${product.price}（实时库存 ${product.stock} 未改动，操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return product;
    });

    return NextResponse.json({ product: updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "商品不存在" }, { status: 404 });
      }
      if (error.message === "DUPLICATE_SKU") {
        return NextResponse.json({ error: "SKU 编码已存在，请更换编码" }, { status: 400 });
      }
      if (error.message === "MISSING_STOCK_GUARD") {
        return NextResponse.json(
          { error: "修改绝对库存时必须提供 expectedStock 或 expectedUpdatedAt 并发校验参数" },
          { status: 400 }
        );
      }
      if (error.message.startsWith("STOCK_CONFLICT:")) {
        const parts = error.message.split(":");
        const currentStock = Number(parts[1]);
        const currentUpdatedAt = parts.slice(2).join(":");
        return NextResponse.json(
          {
            error: `库存已被并发订单或其他操作变更（当前最新库存为 ${currentStock}），已阻止覆盖，请刷新后重新确认`,
            currentStock,
            currentUpdatedAt,
          },
          { status: 409 }
        );
      }
    }
    console.error("[PUT /api/products]", error);
    return NextResponse.json({ error: "编辑商品失败" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:write"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    const rawIds: string[] = Array.isArray(body.ids)
      ? body.ids.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0)
      : typeof body.id === "string" && body.id.trim()
      ? [body.id.trim()]
      : [];
    const ids = Array.from(new Set(rawIds));

    if (ids.length === 0) {
      return NextResponse.json({ error: "请先选择商品" }, { status: 400 });
    }

    const status = body.status !== undefined ? String(body.status) : undefined;
    if (status !== undefined && !VALID_PRODUCT_STATUSES.has(status)) {
      return NextResponse.json({ error: "商品状态不合法" }, { status: 400 });
    }

    const VALID_PRICE_MODES = new Set(["SET", "INCREASE", "DECREASE", "PERCENT"]);
    const priceMode = body.priceMode !== undefined ? String(body.priceMode) : undefined;
    if (priceMode !== undefined && !VALID_PRICE_MODES.has(priceMode)) {
      return NextResponse.json({ error: "调价模式不合法" }, { status: 400 });
    }
    const priceValue =
      body.priceValue !== undefined
        ? body.priceValue === null || body.priceValue === ""
          ? NaN
          : Number(body.priceValue)
        : body.price !== undefined
        ? body.price === null || body.price === ""
          ? NaN
          : Number(body.price)
        : undefined;

    if (priceValue !== undefined) {
      if (!Number.isFinite(priceValue) || priceValue < 0) {
        return NextResponse.json({ error: "调价数值必须为大于等于 0 的数字" }, { status: 400 });
      }
      if (priceMode === "PERCENT" && (priceValue <= 0 || priceValue > 1000)) {
        return NextResponse.json({ error: "折扣/比例调价须大于 0% 且不超过 1000%" }, { status: 400 });
      }
    }

    const VALID_STOCK_MODES = new Set(["SET", "ADD", "SUBTRACT"]);
    const stockMode = body.stockMode !== undefined ? String(body.stockMode) : undefined;
    if (stockMode !== undefined && !VALID_STOCK_MODES.has(stockMode)) {
      return NextResponse.json({ error: "库存调整模式不合法" }, { status: 400 });
    }
    const stockValue =
      body.stockValue !== undefined
        ? body.stockValue === null || body.stockValue === ""
          ? NaN
          : Number(body.stockValue)
        : body.stock !== undefined
        ? body.stock === null || body.stock === ""
          ? NaN
          : Number(body.stock)
        : undefined;

    if (stockValue !== undefined && (!Number.isInteger(stockValue) || stockValue < 0)) {
      return NextResponse.json({ error: "库存调整值必须为大于等于 0 的整数" }, { status: 400 });
    }

    if (status === undefined && priceValue === undefined && stockValue === undefined) {
      return NextResponse.json({ error: "请提供至少一项需要批量更新的字段" }, { status: 400 });
    }

    const updatedCount = await prisma.$transaction(async (tx) => {
      const targets = await tx.product.findMany({ where: { id: { in: ids } } });
      if (targets.length === 0) {
        throw new Error("NOT_FOUND");
      }

      const actions: string[] = [];
      if (status) actions.push(`状态改为 ${status}`);
      if (priceValue !== undefined) actions.push("批量调价");
      if (stockValue !== undefined) actions.push("批量调库存");

      for (let i = 0; i < targets.length; i++) {
        const item = targets[i];
        const updateData: Record<string, unknown> = {};

        if (status !== undefined) {
          updateData.status = status;
        }

        if (priceValue !== undefined) {
          const mode = priceMode || "SET";
          let nextPrice = item.price;
          if (mode === "SET") nextPrice = priceValue;
          else if (mode === "INCREASE") nextPrice = Number((item.price + priceValue).toFixed(2));
          else if (mode === "DECREASE") nextPrice = Number((item.price - priceValue).toFixed(2));
          else if (mode === "PERCENT") nextPrice = Number(((item.price * priceValue) / 100).toFixed(2));

          if (nextPrice < 0) {
            throw new Error(`NEGATIVE_PRICE:${item.name}`);
          }
          updateData.price = nextPrice;
        }

        let nextStock: number | undefined;
        if (stockValue !== undefined) {
          const mode = stockMode || "SET";
          if (mode === "SET") nextStock = stockValue;
          else if (mode === "ADD") nextStock = item.stock + stockValue;
          else if (mode === "SUBTRACT") nextStock = item.stock - stockValue;

          if (nextStock !== undefined && nextStock < 0) {
            throw new Error(`NEGATIVE_STOCK:${item.name}`);
          }
          updateData.stock = nextStock;
        }

        await tx.product.update({
          where: { id: item.id },
          data: updateData,
        });

        if (nextStock !== undefined && nextStock !== item.stock) {
          await tx.stockLedger.create({
            data: {
              ledgerNo: generateLedgerNo(`B${i + 1}`),
              skuCode: item.skuCode,
              productName: item.name,
              warehouse: item.warehouse,
              changeType: "ADJUST",
              delta: nextStock - item.stock,
              balanceAfter: nextStock,
              refNo: "BATCH-ADJUST",
              operator: auth.actor,
            },
          });
        }
      }

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "批量更新商品",
          detail: `共批量更新 ${targets.length} 款商品（${actions.join("、")}，操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return targets.length;
    });

    return NextResponse.json({ updated: updatedCount });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "未找到所选商品" }, { status: 404 });
      }
      if (error.message.startsWith("NEGATIVE_PRICE:")) {
        const name = error.message.split(":")[1];
        return NextResponse.json({ error: `调价后商品【${name}】售价将为负数，已取消整批操作` }, { status: 400 });
      }
      if (error.message.startsWith("NEGATIVE_STOCK:")) {
        const name = error.message.split(":")[1];
        return NextResponse.json({ error: `调整后商品【${name}】库存将为负数，已取消整批操作` }, { status: 400 });
      }
    }
    console.error("[PATCH /api/products]", error);
    return NextResponse.json({ error: "批量更新商品失败" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["catalog:delete", "catalog:write"]);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const queryId = searchParams.get("id")?.trim();
    let ids: string[] = queryId ? [queryId] : [];

    if (ids.length === 0) {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return parsed.response;
      const body = parsed.data;
      if (Array.isArray(body.ids)) {
        ids = body.ids.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0);
      } else if (typeof body.id === "string" && body.id.trim()) {
        ids = [body.id.trim()];
      }
    }

    ids = Array.from(new Set(ids));
    if (ids.length === 0) {
      return NextResponse.json({ error: "请指定要删除的商品 ID" }, { status: 400 });
    }

    const deletedCount = await prisma.$transaction(async (tx) => {
      const targets = await tx.product.findMany({
        where: { id: { in: ids } },
        include: {
          _count: {
            select: { orderItems: true, reviews: true },
          },
        },
      });

      if (targets.length === 0) {
        throw new Error("NOT_FOUND");
      }

      const blocked = targets.find((p) => p._count.orderItems > 0 || p._count.reviews > 0);
      if (blocked) {
        throw new Error(`HAS_REFS:${blocked.name}`);
      }

      await tx.product.deleteMany({ where: { id: { in: targets.map((p) => p.id) } } });
      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "删除商品档案",
          detail: `已删除 ${targets.length} 款无历史交易关联的商品（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return targets.length;
    });

    return NextResponse.json({ deleted: deletedCount });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "商品不存在" }, { status: 404 });
      }
      if (error.message.startsWith("HAS_REFS:")) {
        const name = error.message.split(":")[1];
        return NextResponse.json(
          { error: `商品【${name}】存在历史订单或评价记录，禁止物理删除，请改为「下架」` },
          { status: 400 }
        );
      }
    }
    console.error("[DELETE /api/products]", error);
    return NextResponse.json({ error: "删除商品失败" }, { status: 500 });
  }
}
