export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const VALID_PRODUCT_STATUSES = new Set([
  "ON_SALE",
  "OFF_SALE",
  "VIOLATION",
  "PENDING_AUDIT",
  "AUDIT_FAILED",
  "AUDIT_PASSED",
]);

function generateLedgerNo(suffix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `SL-${datePart}-${suffix}-${rand}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim() || "";
    const status = searchParams.get("status") || "ALL";
    const category = searchParams.get("category") || "ALL";
    const brand = searchParams.get("brand") || "ALL";
    const warehouse = searchParams.get("warehouse") || "ALL";
    const stockAlert = searchParams.get("stockAlert") || "ALL"; // ALL | LOW | OUT | NORMAL
    const minPriceRaw = searchParams.get("minPrice");
    const maxPriceRaw = searchParams.get("maxPrice");
    const sort = searchParams.get("sort") || "newest";

    const where: Record<string, unknown> = {};
    if (status !== "ALL" && VALID_PRODUCT_STATUSES.has(status)) where.status = status;
    if (category !== "ALL") where.category = category;
    if (brand !== "ALL") where.brand = brand;
    if (warehouse !== "ALL") where.warehouse = warehouse;

    if (q) {
      where.OR = [
        { name: { contains: q } },
        { skuCode: { contains: q } },
        { spec: { contains: q } },
        { brand: { contains: q } },
        { category: { contains: q } },
      ];
    }

    const priceFilter: Record<string, number> = {};
    if (minPriceRaw !== null && minPriceRaw !== "") {
      const minP = Number(minPriceRaw);
      if (!Number.isFinite(minP) || minP < 0) {
        return NextResponse.json({ error: "最低售价必须为非负数字" }, { status: 400 });
      }
      priceFilter.gte = minP;
    }
    if (maxPriceRaw !== null && maxPriceRaw !== "") {
      const maxP = Number(maxPriceRaw);
      if (!Number.isFinite(maxP) || maxP < 0) {
        return NextResponse.json({ error: "最高售价必须为非负数字" }, { status: 400 });
      }
      priceFilter.lte = maxP;
    }
    if (
      priceFilter.gte !== undefined &&
      priceFilter.lte !== undefined &&
      priceFilter.gte > priceFilter.lte
    ) {
      return NextResponse.json({ error: "最低售价不能高于最高售价" }, { status: 400 });
    }
    if (Object.keys(priceFilter).length > 0) {
      where.price = priceFilter;
    }

    let orderBy: Record<string, "asc" | "desc"> = { createdAt: "desc" };
    if (sort === "price_asc") orderBy = { price: "asc" };
    else if (sort === "price_desc") orderBy = { price: "desc" };
    else if (sort === "stock_asc") orderBy = { stock: "asc" };
    else if (sort === "sales_desc") orderBy = { totalSales: "desc" };

    const [rawProducts, allProducts, categoryRows, brandRows] = await Promise.all([
      prisma.product.findMany({ where, orderBy }),
      prisma.product.findMany({
        select: { status: true, category: true, brand: true, warehouse: true, stock: true, safetyStock: true },
      }),
      prisma.category.findMany({ select: { name: true }, orderBy: { sortOrder: "asc" } }),
      prisma.brand.findMany({ select: { name: true }, orderBy: { createdAt: "desc" } }),
    ]);

    let products = rawProducts;
    if (stockAlert === "LOW") {
      products = products.filter((p) => p.stock < p.safetyStock);
    } else if (stockAlert === "OUT") {
      products = products.filter((p) => p.stock === 0);
    } else if (stockAlert === "NORMAL") {
      products = products.filter((p) => p.stock >= p.safetyStock);
    }

    const counts = allProducts.reduce<Record<string, number>>((acc, p) => {
      acc[p.status] = (acc[p.status] || 0) + 1;
      acc.ALL = (acc.ALL || 0) + 1;
      return acc;
    }, {});

    const lowStockCount = allProducts.filter((p) => p.stock < p.safetyStock).length;
    const outOfStockCount = allProducts.filter((p) => p.stock === 0).length;

    const categories = Array.from(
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
  try {
    const body = await req.json();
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
      body.originalPrice === undefined || body.originalPrice === "" ? price : Number(body.originalPrice);
    const costPrice =
      body.costPrice === undefined || body.costPrice === "" ? Number((price * 0.5).toFixed(2)) : Number(body.costPrice);
    const stock = body.stock === undefined || body.stock === "" ? 0 : Number(body.stock);
    const safetyStock = body.safetyStock === undefined || body.safetyStock === "" ? 50 : Number(body.safetyStock);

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
            operator: "商品中心",
          },
        });
      }

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "新增上架商品",
          detail: `商品【${created.name}】(${created.skuCode}) 已录入系统，初始库存 ${created.stock}${created.unit}`,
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
  try {
    const body = await req.json();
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

    const price = body.price !== undefined ? Number(body.price) : undefined;
    const originalPrice = body.originalPrice !== undefined ? Number(body.originalPrice) : undefined;
    const costPrice = body.costPrice !== undefined ? Number(body.costPrice) : undefined;
    const stock = body.stock !== undefined ? Number(body.stock) : undefined;
    const safetyStock = body.safetyStock !== undefined ? Number(body.safetyStock) : undefined;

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

    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.product.findUnique({ where: { id } });
      if (!current) {
        throw new Error("NOT_FOUND");
      }

      if (skuCode && skuCode !== current.skuCode) {
        const dup = await tx.product.findUnique({ where: { skuCode } });
        if (dup) throw new Error("DUPLICATE_SKU");
      }

      const product = await tx.product.update({
        where: { id },
        data: {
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
          ...(stock !== undefined ? { stock } : {}),
          ...(safetyStock !== undefined ? { safetyStock } : {}),
        },
      });

      if (stock !== undefined && stock !== current.stock) {
        const delta = stock - current.stock;
        await tx.stockLedger.create({
          data: {
            ledgerNo: generateLedgerNo("ADJ"),
            skuCode: product.skuCode,
            productName: product.name,
            warehouse: product.warehouse,
            changeType: "ADJUST",
            delta,
            balanceAfter: product.stock,
            refNo: `EDIT-${product.skuCode}`,
            operator: "商品中心",
          },
        });
      }

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "编辑商品档案",
          detail: `商品【${product.name}】(${product.skuCode}) 信息已更新，售价 ¥${product.price}，库存 ${product.stock}`,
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
    }
    console.error("[PUT /api/products]", error);
    return NextResponse.json({ error: "编辑商品失败" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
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

    // Price batch mode: SET | INCREASE | DECREASE | PERCENT (e.g. 90 means 90% of current price)
    const VALID_PRICE_MODES = new Set(["SET", "INCREASE", "DECREASE", "PERCENT"]);
    const priceMode = body.priceMode !== undefined ? String(body.priceMode) : undefined;
    if (priceMode !== undefined && !VALID_PRICE_MODES.has(priceMode)) {
      return NextResponse.json({ error: "调价模式不合法" }, { status: 400 });
    }
    const priceValue =
      body.priceValue !== undefined
        ? Number(body.priceValue)
        : body.price !== undefined
        ? Number(body.price)
        : undefined;

    if (priceValue !== undefined) {
      if (!Number.isFinite(priceValue) || priceValue < 0) {
        return NextResponse.json({ error: "调价数值必须为大于等于 0 的数字" }, { status: 400 });
      }
      if (priceMode === "PERCENT" && (priceValue <= 0 || priceValue > 1000)) {
        return NextResponse.json({ error: "折扣/比例调价须在 1% ~ 1000% 之间" }, { status: 400 });
      }
    }

    // Stock batch mode: SET | ADD | SUBTRACT
    const VALID_STOCK_MODES = new Set(["SET", "ADD", "SUBTRACT"]);
    const stockMode = body.stockMode !== undefined ? String(body.stockMode) : undefined;
    if (stockMode !== undefined && !VALID_STOCK_MODES.has(stockMode)) {
      return NextResponse.json({ error: "库存调整模式不合法" }, { status: 400 });
    }
    const stockValue =
      body.stockValue !== undefined
        ? Number(body.stockValue)
        : body.stock !== undefined
        ? Number(body.stock)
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
              operator: "商品中心",
            },
          });
        }
      }

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "批量更新商品",
          detail: `共批量更新 ${targets.length} 款商品（${actions.join("、")}）`,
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
  try {
    const { searchParams } = new URL(req.url);
    const queryId = searchParams.get("id")?.trim();
    let ids: string[] = queryId ? [queryId] : [];

    if (ids.length === 0) {
      try {
        const body = await req.json();
        if (Array.isArray(body.ids)) {
          ids = body.ids.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0);
        } else if (typeof body.id === "string" && body.id.trim()) {
          ids = [body.id.trim()];
        }
      } catch {
        // ignore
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
          detail: `已删除 ${targets.length} 款无历史交易关联的商品`,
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
