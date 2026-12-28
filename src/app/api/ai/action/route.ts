import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/format";

interface DraftItemInput {
  skuCode?: string;
  productName?: string;
  category?: string;
  quantity?: number;
  unit?: string;
  unitCost?: number;
  estimatedAmount?: number;
  supplierId?: string;
  expectedDate?: string;
}

interface NormalizedPurchaseOrderItem {
  materialName: string;
  category: string;
  quantity: number;
  unit: string;
  amount: number;
  supplierId: string;
  expectedDate: string;
}

const globalForAiActionLock = globalThis as unknown as {
  aiActionInFlight?: Set<string>;
};

const inFlightActions = globalForAiActionLock.aiActionInFlight ?? new Set<string>();
if (!globalForAiActionLock.aiActionInFlight) {
  globalForAiActionLock.aiActionInFlight = inFlightActions;
}

function isValidDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export async function POST(req: NextRequest) {
  let actionId = "";

  try {
    const body = await req.json();
    const type = typeof body?.type === "string" ? body.type.trim() : "";
    actionId = typeof body?.actionId === "string" ? body.actionId.trim() : "";
    const rawItems: DraftItemInput[] = Array.isArray(body?.items) ? body.items : [];

    if (type !== "CREATE_PURCHASE_ORDERS") {
      return NextResponse.json({ error: "不支持的 AI 确认操作类型" }, { status: 400 });
    }

    if (!actionId || actionId.length < 6 || actionId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(actionId)) {
      return NextResponse.json({ error: "缺少合法的操作幂等标识 actionId" }, { status: 400 });
    }

    if (rawItems.length === 0 || rawItems.length > 20) {
      return NextResponse.json({ error: "采购草稿明细为空或超出单次创建上限（最多 20 条）" }, { status: 400 });
    }

    if (inFlightActions.has(actionId)) {
      return NextResponse.json(
        { error: "该采购草稿正在提交处理中，请勿重复点击", duplicate: true },
        { status: 409 }
      );
    }

    inFlightActions.add(actionId);

    const actionMarker = `[actionId:${actionId}]`;

    const allSuppliers = await prisma.supplier.findMany({ orderBy: { rating: "desc" } });
    if (allSuppliers.length === 0) {
      return NextResponse.json({ error: "系统中尚无可用供应商，请先维护供应商资料" }, { status: 400 });
    }
    const supplierMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const fallbackSupplier = allSuppliers[0];

    const normalizedItems: NormalizedPurchaseOrderItem[] = [];
    for (const item of rawItems) {
      const productName = typeof item.productName === "string" ? item.productName.trim() : "";
      const skuCode = typeof item.skuCode === "string" ? item.skuCode.trim() : "";
      const quantity = Math.round(Number(item.quantity));
      const unitCost = Number(item.unitCost);
      const amount =
        Number.isFinite(Number(item.estimatedAmount)) && Number(item.estimatedAmount) > 0
          ? Math.round(Number(item.estimatedAmount))
          : Math.round(quantity * (Number.isFinite(unitCost) && unitCost > 0 ? unitCost : 50));

      if (!productName) {
        return NextResponse.json({ error: "采购明细缺少商品名称" }, { status: 400 });
      }
      if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 100000) {
        return NextResponse.json(
          { error: `商品「${productName}」补货数量不合法（需为 1-100000 的整数）` },
          { status: 400 }
        );
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
        return NextResponse.json({ error: `商品「${productName}」预估采购金额不合法` }, { status: 400 });
      }

      const supplier =
        (typeof item.supplierId === "string" && supplierMap.get(item.supplierId)) ||
        fallbackSupplier;

      const expectedDate =
        typeof item.expectedDate === "string" && isValidDateString(item.expectedDate)
          ? item.expectedDate
          : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      normalizedItems.push({
        materialName: skuCode ? `${productName} (${skuCode} 补货)` : `${productName} 补货`,
        category:
          typeof item.category === "string" && item.category.trim()
            ? item.category.trim()
            : supplier.category,
        quantity,
        unit: typeof item.unit === "string" && item.unit.trim() ? item.unit.trim() : "件",
        amount,
        supplierId: supplier.id,
        expectedDate,
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const existingLog = await tx.activityLog.findFirst({
        where: {
          type: "AI_ACTION",
          detail: { contains: actionMarker },
        },
      });

      if (existingLog) {
        return { duplicate: true as const, createdOrders: [] };
      }

      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const createdOrders = [];

      for (let i = 0; i < normalizedItems.length; i++) {
        const entry = normalizedItems[i];
        const randomTag = randomBytes(3).toString("hex").toUpperCase();
        const poNo = `PO-${datePart}-AI${randomTag}${i + 1}`;
        const created = await tx.purchaseOrder.create({
          data: {
            poNo,
            supplierId: entry.supplierId,
            materialName: entry.materialName,
            category: entry.category,
            quantity: entry.quantity,
            unit: entry.unit,
            amount: entry.amount,
            expectedDate: entry.expectedDate,
            status: "PENDING_AUDIT",
          },
          include: { supplier: true },
        });
        createdOrders.push(created);
      }

      const totalAmount = createdOrders.reduce((sum, po) => sum + po.amount, 0);
      const poNos = createdOrders.map((po) => po.poNo).join("、");

      await tx.activityLog.create({
        data: {
          type: "AI_ACTION",
          title: "AI 确认创建采购补货单",
          detail: `通过 AI 助手确认生成 ${createdOrders.length} 张采购单（${poNos}），总金额 ${formatCurrency(totalAmount)} ${actionMarker}`,
          timeLabel: "刚刚",
        },
      });

      return { duplicate: false as const, createdOrders };
    });

    if (result.duplicate) {
      return NextResponse.json(
        { error: "该采购补货草稿已确认创建，请勿重复提交", duplicate: true },
        { status: 409 }
      );
    }

    const totalAmount = result.createdOrders.reduce((sum, po) => sum + po.amount, 0);

    return NextResponse.json(
      {
        actionId,
        count: result.createdOrders.length,
        totalAmount,
        createdOrders: result.createdOrders.map((po) => ({
          id: po.id,
          poNo: po.poNo,
          materialName: po.materialName,
          supplierName: po.supplier.name,
          quantity: po.quantity,
          unit: po.unit,
          amount: po.amount,
          status: po.status,
          expectedDate: po.expectedDate,
        })),
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "确认创建采购单失败，请检查参数后重试" }, { status: 500 });
  } finally {
    if (actionId) {
      inFlightActions.delete(actionId);
    }
  }
}
