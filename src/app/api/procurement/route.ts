import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatNowLabel, generateBusinessNo, parseStrictInteger } from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING_AUDIT: ["PURCHASING", "CLOSED"],
  PURCHASING: ["ARRIVED", "CLOSED"],
  ARRIVED: ["COMPLETED"],
  COMPLETED: [],
  CLOSED: [],
};

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL";
    const q = searchParams.get("q")?.trim() || "";

    const [allPurchaseOrders, suppliers, products] = await Promise.all([
      prisma.purchaseOrder.findMany({
        include: { supplier: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.supplier.findMany({ orderBy: { rating: "desc" } }),
      prisma.product.findMany({
        select: {
          id: true,
          skuCode: true,
          name: true,
          spec: true,
          category: true,
          warehouse: true,
          stock: true,
          safetyStock: true,
          unit: true,
        },
        orderBy: { stock: "asc" },
      }),
    ]);

    const purchaseOrders = allPurchaseOrders.filter((po) => {
      if (status !== "ALL" && po.status !== status) return false;
      if (!q) return true;
      const lower = q.toLowerCase();
      return (
        po.poNo.toLowerCase().includes(lower) ||
        po.materialName.toLowerCase().includes(lower) ||
        po.category.toLowerCase().includes(lower) ||
        po.supplier.name.toLowerCase().includes(lower)
      );
    });

    const totalAmount = allPurchaseOrders.reduce((s, p) => s + p.amount, 0);
    const pendingCount = allPurchaseOrders.filter((p) => p.status === "PENDING_AUDIT").length;
    const purchasingCount = allPurchaseOrders.filter((p) => p.status === "PURCHASING").length;
    const arrivedCount = allPurchaseOrders.filter((p) => p.status === "ARRIVED").length;
    const completedCount = allPurchaseOrders.filter((p) => p.status === "COMPLETED").length;
    const closedCount = allPurchaseOrders.filter((p) => p.status === "CLOSED").length;
    const avgOnTimeRate =
      suppliers.length > 0
        ? Number((suppliers.reduce((s, sp) => s + sp.onTimeRate, 0) / suppliers.length).toFixed(2))
        : 0;

    return NextResponse.json({
      purchaseOrders,
      suppliers,
      products,
      summary: {
        totalCount: allPurchaseOrders.length,
        totalAmount,
        pendingCount,
        purchasingCount,
        arrivedCount,
        completedCount,
        closedCount,
        supplierCount: suppliers.length,
        avgOnTimeRate,
      },
    });
  } catch (err) {
    console.error("GET /api/procurement error:", err);
    return NextResponse.json({ error: "获取采购订单失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const materialName = typeof body.materialName === "string" ? body.materialName.trim() : "";
    const quantity = parseStrictInteger(body.quantity);
    const amount = Number(body.amount);
    const unit = typeof body.unit === "string" && body.unit.trim() ? body.unit.trim() : "件";
    const expectedDate =
      typeof body.expectedDate === "string" && body.expectedDate.trim()
        ? body.expectedDate.trim()
        : new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10);

    if (!materialName) {
      return NextResponse.json({ error: "请填写采购物料或补货商品名称" }, { status: 400 });
    }
    if (quantity === null || quantity <= 0) {
      return NextResponse.json({ error: "采购数量必须为大于 0 的整数" }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount < 0) {
      return NextResponse.json({ error: "采购金额不能为负数" }, { status: 400 });
    }

    let supplier = body.supplierId
      ? await prisma.supplier.findUnique({ where: { id: String(body.supplierId) } })
      : await prisma.supplier.findFirst({ orderBy: { rating: "desc" } });

    if (!supplier) {
      return NextResponse.json({ error: "所选供应商不存在，请先维护供应商档案" }, { status: 400 });
    }

    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : supplier.category;

    const poNo = generateBusinessNo("PO");
    const purchaseOrder = await prisma.$transaction(async (tx) => {
      const created = await tx.purchaseOrder.create({
        data: {
          poNo,
          supplierId: supplier.id,
          materialName,
          category,
          quantity,
          unit,
          amount: Number(amount.toFixed(2)),
          expectedDate,
          status: "PENDING_AUDIT",
        },
        include: { supplier: true },
      });

      await tx.activityLog.create({
        data: {
          type: "PURCHASE",
          title: "新建采购申请单",
          detail: `采购单 ${created.poNo}（${created.materialName} × ${created.quantity}${created.unit}）已提交待审批`,
          timeLabel: formatNowLabel(),
        },
      });

      return created;
    });

    return NextResponse.json({ purchaseOrder }, { status: 201 });
  } catch (err) {
    console.error("POST /api/procurement error:", err);
    return NextResponse.json({ error: "创建采购订单失败" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const targetStatus = typeof body.status === "string" ? body.status.trim() : "";
    const targetProductId =
      typeof body.targetProductId === "string" && body.targetProductId.trim()
        ? body.targetProductId.trim()
        : null;
    const operator =
      typeof body.operator === "string" && body.operator.trim() ? body.operator.trim() : "陈仓管";
    const hasCustomReceiveQty =
      body.receiveQuantity !== undefined && body.receiveQuantity !== null && body.receiveQuantity !== "";
    const customReceiveQty = hasCustomReceiveQty ? parseStrictInteger(body.receiveQuantity) : null;

    if (!id || !targetStatus) {
      return NextResponse.json({ error: "缺少采购单 ID 或目标状态" }, { status: 400 });
    }
    if (hasCustomReceiveQty && (customReceiveQty === null || customReceiveQty <= 0)) {
      return NextResponse.json({ error: "实际到货入库数量必须为正整数" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { supplier: true },
      });

      if (!current) {
        return { error: "采购订单不存在", status: 404 as const };
      }

      const allowed = ALLOWED_TRANSITIONS[current.status] || [];
      if (!allowed.includes(targetStatus)) {
        return {
          error: `当前采购单状态为「${current.status}」，无法变更为「${targetStatus}」（请勿重复操作）`,
          status: 409 as const,
        };
      }

      // 到货入库前置校验（放在 updateMany 之前，避免失败时误提交状态变更）
      let preValidatedProduct = null;
      if (targetStatus === "ARRIVED") {
        const existingInbound = await tx.stockLedger.findFirst({
          where: { refNo: current.poNo, changeType: "INBOUND" },
        });
        if (existingInbound) {
          throw new Error("DUPLICATE_INBOUND");
        }
        if (targetProductId) {
          preValidatedProduct = await tx.product.findUnique({ where: { id: targetProductId } });
          if (!preValidatedProduct) {
            throw new Error("TARGET_PRODUCT_NOT_FOUND");
          }
        }
      }

      // 条件更新防并发重复提交（乐观锁）
      const updatedCount = await tx.purchaseOrder.updateMany({
        where: { id: current.id, status: current.status },
        data: { status: targetStatus },
      });

      if (updatedCount.count === 0) {
        return { error: "采购单状态已被其他操作更新，请刷新后重试", status: 409 as const };
      }

      let restockedProduct: {
        id: string;
        skuCode: string;
        name: string;
        stock: number;
      } | null = null;
      let ledgerRecord: {
        id: string;
        ledgerNo: string;
        delta: number;
        balanceAfter: number;
      } | null = null;

      if (targetStatus === "PURCHASING") {
        await tx.activityLog.create({
          data: {
            type: "PURCHASE",
            title: "采购单审批通过",
            detail: `采购单 ${current.poNo}（${current.supplier.name}）已批准采购，数量 ${current.quantity}${current.unit}`,
            timeLabel: formatNowLabel(),
          },
        });
      } else if (targetStatus === "CLOSED") {
        await tx.activityLog.create({
          data: {
            type: "PURCHASE",
            title: "采购单已关闭",
            detail: `采购单 ${current.poNo}（${current.materialName}）已被驳回或取消`,
            timeLabel: formatNowLabel(),
          },
        });
      } else if (targetStatus === "ARRIVED") {
        let product = preValidatedProduct;

        if (!product) {
          const allProducts = await tx.product.findMany({ orderBy: { stock: "asc" } });
          product =
            allProducts.find(
              (p) =>
                current.materialName.includes(p.name) ||
                p.name.includes(current.materialName) ||
                current.materialName.includes(p.skuCode)
            ) ||
            allProducts.find((p) => p.category === current.category) ||
            allProducts[0] ||
            null;
        }

        const receiveQty = customReceiveQty ?? current.quantity;

        if (product) {
          const updatedProduct = await tx.product.update({
            where: { id: product.id },
            data: { stock: { increment: receiveQty } },
          });

          const ledger = await tx.stockLedger.create({
            data: {
              ledgerNo: generateBusinessNo("SL"),
              skuCode: updatedProduct.skuCode,
              productName: updatedProduct.name,
              warehouse: updatedProduct.warehouse,
              changeType: "INBOUND",
              delta: receiveQty,
              balanceAfter: updatedProduct.stock,
              refNo: current.poNo,
              operator,
            },
          });

          restockedProduct = {
            id: updatedProduct.id,
            skuCode: updatedProduct.skuCode,
            name: updatedProduct.name,
            stock: updatedProduct.stock,
          };
          ledgerRecord = {
            id: ledger.id,
            ledgerNo: ledger.ledgerNo,
            delta: ledger.delta,
            balanceAfter: ledger.balanceAfter,
          };

          await tx.activityLog.create({
            data: {
              type: "PURCHASE",
              title: "采购到货入库完成",
              detail: `采购单 ${current.poNo} 到货入库 +${receiveQty}${updatedProduct.unit} 至【${updatedProduct.name}】（结存 ${updatedProduct.stock}），流水号 ${ledger.ledgerNo}`,
              timeLabel: formatNowLabel(),
            },
          });
        } else {
          await tx.activityLog.create({
            data: {
              type: "PURCHASE",
              title: "采购单已到货",
              detail: `采购单 ${current.poNo}（${current.materialName}）已确认到货`,
              timeLabel: formatNowLabel(),
            },
          });
        }
      } else if (targetStatus === "COMPLETED") {
        await tx.activityLog.create({
          data: {
            type: "PURCHASE",
            title: "采购单验收结单",
            detail: `采购单 ${current.poNo}（${current.materialName}）已完成最终质检与结单`,
            timeLabel: formatNowLabel(),
          },
        });
      }

      const purchaseOrder = await tx.purchaseOrder.findUnique({
        where: { id: current.id },
        include: { supplier: true },
      });

      return { purchaseOrder, restockedProduct, ledger: ledgerRecord, status: 200 as const };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      purchaseOrder: result.purchaseOrder,
      restockedProduct: result.restockedProduct,
      ledger: result.ledger,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "DUPLICATE_INBOUND") {
      return NextResponse.json(
        { error: "该采购单已完成入库记账，禁止重复入库" },
        { status: 409 }
      );
    }
    if (err instanceof Error && err.message === "TARGET_PRODUCT_NOT_FOUND") {
      return NextResponse.json(
        { error: "指定的入库目标商品不存在" },
        { status: 400 }
      );
    }
    console.error("PATCH /api/procurement error:", err);
    return NextResponse.json({ error: "更新采购订单状态失败" }, { status: 500 });
  }
}
