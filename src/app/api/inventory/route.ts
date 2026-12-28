import { requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatNowLabel, generateBusinessNo, parseStrictInteger } from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["warehouse:stock", "warehouse:read", "warehouse:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const warehouse = searchParams.get("warehouse") || "ALL";
    const lowStockOnly = searchParams.get("lowStock") === "true";
    const q = searchParams.get("q")?.trim() || "";

    const [allProducts, bins, tasks] = await Promise.all([
      prisma.product.findMany({ orderBy: { stock: "asc" } }),
      prisma.warehouseBin.findMany({ orderBy: [{ zone: "asc" }, { slot: "asc" }] }),
      prisma.warehouseTask.findMany({ orderBy: { createdAt: "desc" } }),
    ]);

    const warehouses = Array.from(new Set(allProducts.map((p) => p.warehouse))).filter(Boolean);

    const products = allProducts.filter((p) => {
      if (warehouse !== "ALL" && p.warehouse !== warehouse) return false;
      if (lowStockOnly && p.stock >= p.safetyStock) return false;
      if (!q) return true;
      const lower = q.toLowerCase();
      return (
        p.skuCode.toLowerCase().includes(lower) ||
        p.name.toLowerCase().includes(lower) ||
        p.spec.toLowerCase().includes(lower) ||
        p.category.toLowerCase().includes(lower)
      );
    });

    const totalValue = allProducts.reduce((s, p) => s + p.stock * (p.costPrice || p.price * 0.5), 0);
    const lowStockCount = allProducts.filter((p) => p.stock < p.safetyStock).length;
    const outOfStockCount = allProducts.filter((p) => p.stock === 0).length;
    const avgUtilization =
      bins.length > 0
        ? Number((bins.reduce((s, b) => s + b.utilization, 0) / bins.length).toFixed(1))
        : 0;

    const byWarehouseMap = new Map<string, number>();
    for (const p of allProducts) {
      const val = p.stock * (p.costPrice || p.price * 0.5);
      byWarehouseMap.set(p.warehouse, (byWarehouseMap.get(p.warehouse) || 0) + val);
    }
    const warehouseDistribution = Array.from(byWarehouseMap.entries()).map(([name, value]) => ({
      name,
      value: Math.round(value),
    }));

    return NextResponse.json({
      products,
      warehouses,
      bins,
      tasks,
      summary: {
        totalValue,
        totalSkuCount: allProducts.length,
        lowStockCount,
        outOfStockCount,
        avgUtilization,
        outboundCount: tasks.filter((t) => t.type === "OUTBOUND").length,
        inboundCount: tasks.filter((t) => t.type === "INBOUND").length,
      },
      warehouseDistribution,
    });
  } catch (err) {
    console.error("GET /api/inventory error:", err);
    return NextResponse.json({ error: "获取库存数据失败" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["warehouse:stock", "warehouse:write", "warehouse:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const body = await req.json();
    const productId = typeof body.productId === "string" ? body.productId.trim() : "";
    const rawMode = typeof body.mode === "string" ? body.mode.trim().toUpperCase() : "";
    const operator =
      typeof body.operator === "string" && body.operator.trim() ? body.operator.trim() : "陈仓管";
    const refNoInput =
      typeof body.refNo === "string" && body.refNo.trim() ? body.refNo.trim() : "";

    if (!productId) {
      return NextResponse.json({ error: "缺少商品 ID" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) {
        return { error: "商品不存在", status: 404 as const };
      }

      let delta = 0;
      let changeType: "INBOUND" | "OUTBOUND" | "ADJUST" = "ADJUST";

      if (rawMode === "INBOUND") {
        const qty = parseStrictInteger(body.quantity ?? body.delta);
        if (qty === null || qty <= 0) {
          return { error: "入库数量必须为大于 0 的整数", status: 400 as const };
        }
        delta = qty;
        changeType = "INBOUND";
      } else if (rawMode === "OUTBOUND") {
        const rawOut = body.quantity !== undefined ? body.quantity : body.delta;
        const parsedOut = parseStrictInteger(rawOut);
        const qty = parsedOut !== null ? Math.abs(parsedOut) : null;
        if (qty === null || qty <= 0) {
          return { error: "出库数量必须为大于 0 的整数", status: 400 as const };
        }
        delta = -qty;
        changeType = "OUTBOUND";
      } else if (rawMode === "ADJUST") {
        const hasTarget = body.targetStock !== undefined && body.targetStock !== null && body.targetStock !== "";
        if (hasTarget) {
          const targetStock = parseStrictInteger(body.targetStock);
          if (targetStock === null || targetStock < 0) {
            return { error: "盘点实盘库存必须为大于等于 0 的整数", status: 400 as const };
          }
          delta = targetStock - product.stock;
        } else {
          const parsedDelta = parseStrictInteger(body.delta);
          if (parsedDelta === null) {
            return { error: "盘点调整量必须为有效整数", status: 400 as const };
          }
          delta = parsedDelta;
        }
        if (delta === 0) {
          return { error: "盘点调整前后库存无变化，请输入有效变动量", status: 400 as const };
        }
        changeType = "ADJUST";
      } else {
        // 兼容直接传 { productId, delta } 的调用
        const parsedDelta = parseStrictInteger(body.delta);
        if (parsedDelta === null || parsedDelta === 0) {
          return { error: "库存变动数量必须为非零整数", status: 400 as const };
        }
        delta = parsedDelta;
        changeType = delta > 0 ? "INBOUND" : "OUTBOUND";
      }

      if (product.stock + delta < 0) {
        return {
          error: `库存不足，无法扣减 ${Math.abs(delta)} ${product.unit}（当前可用库存：${product.stock} ${product.unit}）`,
          status: 400 as const,
        };
      }

      let updatedProduct;
      if (delta < 0) {
        // 原子条件扣减，杜绝并发扣成负数
        const dec = Math.abs(delta);
        const updated = await tx.product.updateMany({
          where: { id: productId, stock: { gte: dec } },
          data: { stock: { decrement: dec } },
        });
        if (updated.count === 0) {
          return {
            error: "库存不足或已被并发扣减，请刷新库存后重试",
            status: 409 as const,
          };
        }
        updatedProduct = await tx.product.findUniqueOrThrow({ where: { id: productId } });
      } else {
        updatedProduct = await tx.product.update({
          where: { id: productId },
          data: { stock: { increment: delta } },
        });
      }

      const defaultRefPrefix =
        changeType === "INBOUND" ? "RK" : changeType === "OUTBOUND" ? "CK" : "PD";
      const refNo = refNoInput || generateBusinessNo(defaultRefPrefix);

      const ledger = await tx.stockLedger.create({
        data: {
          ledgerNo: generateBusinessNo("SL"),
          skuCode: updatedProduct.skuCode,
          productName: updatedProduct.name,
          warehouse: updatedProduct.warehouse,
          changeType,
          delta,
          balanceAfter: updatedProduct.stock,
          refNo,
          operator,
        },
      });

      const actionLabel =
        changeType === "INBOUND" ? "入库" : changeType === "OUTBOUND" ? "出库" : "盘点调账";
      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: `库存${actionLabel}变动`,
          detail: `【${updatedProduct.name}】${actionLabel} ${delta > 0 ? `+${delta}` : delta}${updatedProduct.unit}，当前结存 ${updatedProduct.stock}${updatedProduct.unit}（单号 ${refNo}）`,
          timeLabel: formatNowLabel(),
        },
      });

      return { product: updatedProduct, ledger, status: 200 as const };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ product: result.product, ledger: result.ledger });
  } catch (err) {
    console.error("PATCH /api/inventory error:", err);
    return NextResponse.json({ error: "库存调整失败" }, { status: 500 });
  }
}
