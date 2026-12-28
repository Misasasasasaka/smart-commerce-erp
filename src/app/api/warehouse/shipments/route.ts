import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";
import {
  formatNowLabel,
  generateBusinessNo,
  generateTrackingNo,
} from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

const SHIPPABLE_STATUSES = ["PENDING_SHIP", "PENDING_CONFIRM", "PARTIAL_SHIPPED"];

export type DeductionEvidence =
  | "LEDGER_CONFIRMED"
  | "LEGACY_CHECKOUT_EVIDENCE"
  | "UNVERIFIED_MISSING_LEDGER";

export type ReconciliationDecision = "DEDUCT_NOW" | "ALREADY_DEDUCTED";

type ShipmentMode =
  | "SHIPPED_REUSED_ORDER_DEDUCT"
  | "SHIPPED_REUSED_LEGACY_DEDUCT"
  | "SHIPPED_MANUAL_CONFIRMED_DEDUCTED"
  | "SHIPPED_WITH_OUTBOUND"
  | "BACKFILL_TRACKING";

interface OrderWithItemsAndRefunds {
  id: string;
  orderNo: string;
  customerName: string;
  channel: string;
  salesRep: string;
  totalAmount: number;
  status: string;
  carrier: string | null;
  trackingNo: string | null;
  createdAt: Date;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    quantity: number;
    product: {
      id: string;
      skuCode: string;
      warehouse: string;
      stock: number;
    };
  }>;
  afterSales: Array<{
    id: string;
    status: string;
    refundAmount: number;
  }>;
}

function toCents(amount: number): number {
  return Math.round(amount * 100);
}

function getCompletedRefundCents(order: {
  afterSales: Array<{ status: string; refundAmount: number }>;
}): number {
  return order.afterSales
    .filter((a) => a.status === "COMPLETED")
    .reduce((sum, a) => sum + toCents(a.refundAmount), 0);
}

// 与 Agent 3 统一采用整数分口径判定全额退款，杜绝浮点容差导致剩 1 分钱被误判为全额退款而阻发
function isOrderFullyRefunded(order: {
  totalAmount: number;
  afterSales: Array<{ status: string; refundAmount: number }>;
}): boolean {
  const totalCents = toCents(order.totalAmount);
  const refundedCents = getCompletedRefundCents(order);
  return totalCents > 0 && refundedCents >= totalCents;
}

function aggregateOrderSkuTotals(order: OrderWithItemsAndRefunds) {
  const skuTotals = new Map<
    string,
    { productId: string; productName: string; warehouse: string; quantity: number }
  >();
  for (const item of order.items) {
    const prev = skuTotals.get(item.product.skuCode);
    if (prev) {
      prev.quantity += item.quantity;
    } else {
      skuTotals.set(item.product.skuCode, {
        productId: item.product.id,
        productName: item.productName,
        warehouse: item.product.warehouse,
        quantity: item.quantity,
      });
    }
  }
  return skuTotals;
}

function buildLegacyCheckoutLogDetail(order: {
  customerName: string;
  totalAmount: number;
  items: Array<{ productName: string; quantity: number }>;
}): string | null {
  if (order.items.length !== 1) return null;
  const item = order.items[0];
  return `买家【${order.customerName}】下单 ${item.productName} × ${item.quantity}，金额 ¥${order.totalAmount}`;
}

function isLegacyStoreCheckoutOrderShape(order: {
  orderNo: string;
  channel: string;
  salesRep: string;
  items: Array<{ productName: string; quantity: number }>;
}): boolean {
  return (
    order.orderNo.startsWith("XL-") &&
    order.channel === "线上商城" &&
    order.salesRep === "线上自营" &&
    order.items.length === 1
  );
}

/**
 * 持久库存预扣契约判定：
 * 1. LEDGER_CONFIRMED：StockLedger 中存在对应 refNo === order.orderNo 的 ORDER_DEDUCT/OUTBOUND 流水，
 *    且逐 SKU 累计扣减量覆盖全部订单明细数量；
 * 2. LEGACY_CHECKOUT_EVIDENCE：兼容尚未升级的旧版 POST /api/orders（下单事务已扣 Product.stock 但未写 ORDER_DEDUCT），
 *    仅在订单形态（XL- / 线上商城 / 线上自营 / 单明细）与同事务写入的 ActivityLog（±15s 时间窗）完全吻合时判定为已预扣；
 * 3. UNVERIFIED_MISSING_LEDGER：缺少可靠预扣证据的历史/线下/手工订单，严禁盲目再次扣减库存，必须人工核对确认。
 */
interface UncoveredSkuItem {
  skuCode: string;
  productId: string;
  productName: string;
  warehouse: string;
  orderedQty: number;
  coveredQty: number;
  remainingQty: number;
}

async function resolveOrderStockEvidenceInTx(
  tx: Prisma.TransactionClient,
  order: OrderWithItemsAndRefunds
): Promise<{
  evidence: DeductionEvidence;
  skuTotals: Map<string, { productId: string; productName: string; warehouse: string; quantity: number }>;
  uncoveredItems: UncoveredSkuItem[];
}> {
  const skuTotals = aggregateOrderSkuTotals(order);

  const existingLedgers = await tx.stockLedger.findMany({
    where: {
      refNo: order.orderNo,
      changeType: { in: ["ORDER_DEDUCT", "OUTBOUND"] },
    },
    select: { skuCode: true, delta: true },
  });

  const deductedQtyBySku = new Map<string, number>();
  for (const l of existingLedgers) {
    const deducted = Math.max(0, -l.delta);
    deductedQtyBySku.set(l.skuCode, (deductedQtyBySku.get(l.skuCode) || 0) + deducted);
  }

  const uncoveredItems: UncoveredSkuItem[] = [];
  for (const [skuCode, agg] of Array.from(skuTotals.entries())) {
    const coveredQty = deductedQtyBySku.get(skuCode) || 0;
    const remainingQty = Math.max(0, agg.quantity - coveredQty);
    if (remainingQty > 0) {
      uncoveredItems.push({
        skuCode,
        productId: agg.productId,
        productName: agg.productName,
        warehouse: agg.warehouse,
        orderedQty: agg.quantity,
        coveredQty,
        remainingQty,
      });
    }
  }

  if (skuTotals.size > 0 && uncoveredItems.length === 0) {
    return { evidence: "LEDGER_CONFIRMED", skuTotals, uncoveredItems: [] };
  }

  // 兼容旧版 /api/orders 下单路径：未写 ORDER_DEDUCT 但同事务扣减库存并写入了精确匹配的 ActivityLog
  if (existingLedgers.length === 0 && isLegacyStoreCheckoutOrderShape(order)) {
    const expectedDetail = buildLegacyCheckoutLogDetail(order);
    if (expectedDetail) {
      const windowStart = new Date(order.createdAt.getTime() - 15_000);
      const windowEnd = new Date(order.createdAt.getTime() + 15_000);
      const legacyLog = await tx.activityLog.findFirst({
        where: {
          type: "ORDER",
          title: "C 端商城新订单",
          detail: expectedDetail,
          createdAt: { gte: windowStart, lte: windowEnd },
        },
        select: { id: true },
      });
      if (legacyLog) {
        return { evidence: "LEGACY_CHECKOUT_EVIDENCE", skuTotals, uncoveredItems: [] };
      }
    }
  }

  return { evidence: "UNVERIFIED_MISSING_LEDGER", skuTotals, uncoveredItems };
}

/**
 * 事务内执行单笔订单发货或已完成订单运单补录：
 * 1. CLOSED / 全额退款 / PENDING_AUDIT 严格拦截；
 * 2. COMPLETED 且缺 trackingNo：仅补录承运商与运单号，绝不重复扣库存或写负数流水；
 * 3. 待发货订单：先按持久预扣契约校验扣减证据（在 updateMany 之前校验，失败不改变任何状态与库存）：
 *    - LEDGER_CONFIRMED / LEGACY_CHECKOUT_EVIDENCE：直接复用已有预扣，不重扣库存、不写负 OUTBOUND 流水；
 *    - UNVERIFIED_MISSING_LEDGER：未提供人工核对决策时返回 409 MISSING_DEDUCTION_EVIDENCE；
 *      仅当运营员显式传入 DEDUCT_NOW 或 ALREADY_DEDUCTED 时按确认结果执行。
 */
async function executeOrderShipmentInTx(
  tx: Prisma.TransactionClient,
  order: OrderWithItemsAndRefunds,
  carrier: string,
  trackingNoInput: string,
  operator: string,
  reconciliationDecision?: ReconciliationDecision
): Promise<
  | {
      ok: true;
      mode: ShipmentMode;
      evidence: DeductionEvidence;
      trackingNo: string;
      stockDeducted: boolean;
      reusedOrderDeduct: boolean;
    }
  | { ok: false; error: string; code?: string; status: 400 | 409 }
> {
  if (order.trackingNo) {
    return { ok: false, error: "该订单已录入运单发货，请勿重复操作", code: "ALREADY_SHIPPED", status: 409 };
  }
  if (order.status === "CLOSED") {
    return { ok: false, error: "该订单已关闭/取消，不可发货或补录运单", code: "ORDER_CLOSED", status: 400 };
  }
  if (isOrderFullyRefunded(order)) {
    return { ok: false, error: "该订单已完成全额退款，禁止发货", code: "ORDER_FULL_REFUNDED", status: 400 };
  }

  const finalTrackingNo = trackingNoInput || generateTrackingNo(carrier);

  // 分支 A：历史已完成但缺少运单号的订单（如由 /admin/orders 直接置为 COMPLETED）——仅补录物流，不扣库存、不写流水
  if (order.status === "COMPLETED") {
    const updated = await tx.order.updateMany({
      where: {
        id: order.id,
        status: "COMPLETED",
        trackingNo: null,
      },
      data: {
        carrier,
        trackingNo: finalTrackingNo,
      },
    });
    if (updated.count === 0) {
      return { ok: false, error: "订单物流信息已被其他操作更新，请刷新后重试", code: "CONFLICT", status: 409 };
    }

    await tx.activityLog.create({
      data: {
        type: "STOCK",
        title: "已完成订单补录运单",
        detail: `已完成订单 ${order.orderNo}（${order.customerName}）已补录 ${carrier} 运单号 ${finalTrackingNo}（仅补录物流，未重复扣减库存；操作人：${operator}）`,
        timeLabel: formatNowLabel(),
      },
    });

    return {
      ok: true,
      mode: "BACKFILL_TRACKING",
      evidence: "LEDGER_CONFIRMED",
      trackingNo: finalTrackingNo,
      stockDeducted: false,
      reusedOrderDeduct: true,
    };
  }

  // 分支 B：非待发货状态（如 PENDING_AUDIT）拦截
  if (!SHIPPABLE_STATUSES.includes(order.status)) {
    return { ok: false, error: "该订单尚未通过审核或状态不可发货", code: "INVALID_STATUS", status: 400 };
  }

  // 持久库存预扣契约校验（在更新订单状态前执行，防止无证据订单被盲目扣库存或改状态）
  const { evidence, uncoveredItems } = await resolveOrderStockEvidenceInTx(tx, order);

  if (evidence === "UNVERIFIED_MISSING_LEDGER" && !reconciliationDecision) {
    return {
      ok: false,
      code: "MISSING_DEDUCTION_EVIDENCE",
      error: `订单【${order.orderNo}】缺少逐 SKU 的 ORDER_DEDUCT 预扣流水，且无旧版商城下单扣减证据。为防止二次扣减或漏扣，禁止自动发货；请人工核对后明确选择【确认未扣库存并出库扣减】或【确认历史已扣仅发货】`,
      status: 409,
    };
  }

  // 乐观锁：仅更新尚未录入运单且处于可发货状态的订单
  const updatedCount = await tx.order.updateMany({
    where: {
      id: order.id,
      trackingNo: null,
      status: { in: SHIPPABLE_STATUSES },
    },
    data: {
      carrier,
      trackingNo: finalTrackingNo,
      status: "COMPLETED",
    },
  });

  if (updatedCount.count === 0) {
    return { ok: false, error: "订单状态已变更，请刷新后重试", code: "CONFLICT", status: 409 };
  }

  let deductedAny = false;

  // 仅当运营员对无预扣/部分预扣订单显式确认 DEDUCT_NOW 时，逐 SKU 仅对剩余未覆盖数量（orderedQty - coveredQty）执行原子扣减与 OUTBOUND 记账
  if (evidence === "UNVERIFIED_MISSING_LEDGER" && reconciliationDecision === "DEDUCT_NOW") {
    for (const item of uncoveredItems) {
      if (item.remainingQty <= 0) continue;

      const decRes = await tx.product.updateMany({
        where: {
          id: item.productId,
          stock: { gte: item.remainingQty },
        },
        data: {
          stock: { decrement: item.remainingQty },
        },
      });
      if (decRes.count === 0) {
        throw new Error(`INSUFFICIENT_STOCK:${item.productName}:${item.remainingQty}`);
      }

      const updatedProduct = await tx.product.findUniqueOrThrow({
        where: { id: item.productId },
        select: { stock: true },
      });

      await tx.stockLedger.create({
        data: {
          ledgerNo: generateBusinessNo("SL"),
          skuCode: item.skuCode,
          productName: item.productName,
          warehouse: item.warehouse,
          changeType: "OUTBOUND",
          delta: -item.remainingQty,
          balanceAfter: updatedProduct.stock,
          refNo: order.orderNo,
          operator,
        },
      });
      deductedAny = true;
    }
  }

  let mode: ShipmentMode;
  let logTitle: string;
  let logDetail: string;

  if (evidence === "LEDGER_CONFIRMED") {
    mode = "SHIPPED_REUSED_ORDER_DEDUCT";
    logTitle = "订单发货确认（复用下单扣减）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）已通过 ${carrier} 发出，运单号 ${finalTrackingNo}（已存在逐 SKU ORDER_DEDUCT 流水，未重复扣减库存；操作人：${operator}）`;
  } else if (evidence === "LEGACY_CHECKOUT_EVIDENCE") {
    mode = "SHIPPED_REUSED_LEGACY_DEDUCT";
    logTitle = "订单发货确认（识别旧版商城下单已扣库存）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）已通过 ${carrier} 发出，运单号 ${finalTrackingNo}（已按旧版 /api/orders 同事务下单证据确认库存已预扣，未二次扣减；操作人：${operator}）`;
  } else if (reconciliationDecision === "DEDUCT_NOW" && deductedAny) {
    mode = "SHIPPED_WITH_OUTBOUND";
    logTitle = "订单出库发货完成（人工核对补扣）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）经人工核对确认下单未扣库存，已通过 ${carrier} 发出（运单号 ${finalTrackingNo}），并同步扣减库存及写入 OUTBOUND 流水（操作人：${operator}）`;
  } else {
    mode = "SHIPPED_MANUAL_CONFIRMED_DEDUCTED";
    logTitle = "订单发货确认（人工核对历史已扣库存）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）经人工核对确认历史已扣库存，已通过 ${carrier} 发出（运单号 ${finalTrackingNo}），本次仅发货写运单未重复扣减（操作人：${operator}）`;
  }

  await tx.activityLog.create({
    data: {
      type: "STOCK",
      title: logTitle,
      detail: logDetail,
      timeLabel: formatNowLabel(),
    },
  });

  return {
    ok: true,
    mode,
    evidence,
    trackingNo: finalTrackingNo,
    stockDeducted: deductedAny,
    reusedOrderDeduct: !deductedAny,
  };
}

export async function GET(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, ["warehouse:shipment"]);
    if (!gate.ok) return gate.response;

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL"; // ALL | PENDING_SHIP | MISSING_TRACKING | SHIPPED | PENDING_AUDIT | BLOCKED
    const q = searchParams.get("q")?.trim() || "";

    const [allOrders, deductLedgers, legacyOrderLogs] = await Promise.all([
      prisma.order.findMany({
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  skuCode: true,
                  warehouse: true,
                  stock: true,
                  unit: true,
                },
              },
            },
          },
          afterSales: {
            select: {
              id: true,
              refundNo: true,
              status: true,
              refundAmount: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.stockLedger.findMany({
        where: { changeType: { in: ["ORDER_DEDUCT", "OUTBOUND"] } },
        select: { refNo: true, skuCode: true, delta: true },
      }),
      prisma.activityLog.findMany({
        where: { type: "ORDER", title: "C 端商城新订单" },
        select: { detail: true, createdAt: true },
      }),
    ]);

    const ledgerByOrderSku = new Map<string, Map<string, number>>();
    for (const l of deductLedgers) {
      let skuMap = ledgerByOrderSku.get(l.refNo);
      if (!skuMap) {
        skuMap = new Map<string, number>();
        ledgerByOrderSku.set(l.refNo, skuMap);
      }
      skuMap.set(l.skuCode, (skuMap.get(l.skuCode) || 0) + Math.max(0, -l.delta));
    }

    const enriched = allOrders.map((o) => {
      const fullRefunded = isOrderFullyRefunded(o);
      const hasPendingAfterSale = o.afterSales.some((a) => a.status === "PENDING");
      const isShipped = Boolean(o.trackingNo);
      const isMissingTracking = !o.trackingNo && o.status === "COMPLETED" && !fullRefunded;
      const isPendingShip =
        !o.trackingNo && SHIPPABLE_STATUSES.includes(o.status) && !fullRefunded;
      const isBlocked = o.status === "CLOSED" || fullRefunded;

      const skuTotals = aggregateOrderSkuTotals(o);
      const skuMap = ledgerByOrderSku.get(o.orderNo);
      let allCoveredByLedger = skuTotals.size > 0;
      for (const [skuCode, agg] of Array.from(skuTotals.entries())) {
        if ((skuMap?.get(skuCode) || 0) < agg.quantity) {
          allCoveredByLedger = false;
          break;
        }
      }

      let deductionEvidence: DeductionEvidence = "UNVERIFIED_MISSING_LEDGER";
      if (allCoveredByLedger) {
        deductionEvidence = "LEDGER_CONFIRMED";
      } else if (!skuMap && isLegacyStoreCheckoutOrderShape(o)) {
        const expectedDetail = buildLegacyCheckoutLogDetail(o);
        if (
          expectedDetail &&
          legacyOrderLogs.some(
            (log) =>
              log.detail === expectedDetail &&
              Math.abs(log.createdAt.getTime() - o.createdAt.getTime()) <= 15_000
          )
        ) {
          deductionEvidence = "LEGACY_CHECKOUT_EVIDENCE";
        }
      }

      return {
        ...o,
        fullRefunded,
        hasPendingAfterSale,
        isShipped,
        isMissingTracking,
        isPendingShip,
        isBlocked,
        deductionEvidence,
      };
    });

    const items = enriched.filter((o) => {
      if (status === "PENDING_SHIP" && !o.isPendingShip) return false;
      if (status === "MISSING_TRACKING" && !o.isMissingTracking) return false;
      if (status === "SHIPPED" && !o.isShipped) return false;
      if (status === "PENDING_AUDIT" && o.status !== "PENDING_AUDIT") return false;
      if (status === "BLOCKED" && !o.isBlocked) return false;
      if (!q) return true;
      const lower = q.toLowerCase();
      return (
        o.orderNo.toLowerCase().includes(lower) ||
        o.customerName.toLowerCase().includes(lower) ||
        (o.trackingNo || "").toLowerCase().includes(lower) ||
        (o.carrier || "").toLowerCase().includes(lower) ||
        o.shippingAddr.toLowerCase().includes(lower)
      );
    });

    return NextResponse.json({
      items,
      summary: {
        totalCount: enriched.length,
        pendingShipCount: enriched.filter((o) => o.isPendingShip).length,
        missingTrackingCount: enriched.filter((o) => o.isMissingTracking).length,
        shippedCount: enriched.filter((o) => o.isShipped).length,
        pendingAuditCount: enriched.filter((o) => o.status === "PENDING_AUDIT" && !o.isBlocked).length,
        blockedCount: enriched.filter((o) => o.isBlocked).length,
        unverifiedCount: enriched.filter(
          (o) => o.isPendingShip && o.deductionEvidence === "UNVERIFIED_MISSING_LEDGER"
        ).length,
      },
    });
  } catch (err) {
    console.error("GET /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "获取发货列表失败" }, { status: 500 });
  }
}

// 单笔录入运单发货 / 已完成缺运单补录（持久库存预扣契约 + 人工核对兜底）
export async function PATCH(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, ["warehouse:shipment"]);
    if (!gate.ok) return gate.response;
    const operator = gate.auth.user.nickname || gate.auth.user.username;

    const body = await req.json();
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const carrier =
      typeof body.carrier === "string" && body.carrier.trim() ? body.carrier.trim() : "顺丰速运";
    const trackingInput = typeof body.trackingNo === "string" ? body.trackingNo.trim() : "";
    const rawDecision = typeof body.reconciliationDecision === "string" ? body.reconciliationDecision.trim() : "";
    const reconciliationDecision: ReconciliationDecision | undefined =
      rawDecision === "DEDUCT_NOW" || rawDecision === "ALREADY_DEDUCTED"
        ? rawDecision
        : undefined;

    if (!id) {
      return NextResponse.json({ error: "缺少订单 ID" }, { status: 400 });
    }
    if (rawDecision && !reconciliationDecision) {
      return NextResponse.json({ error: "无效的库存核对决策参数" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  skuCode: true,
                  warehouse: true,
                  stock: true,
                },
              },
            },
          },
          afterSales: {
            select: {
              id: true,
              status: true,
              refundAmount: true,
            },
          },
        },
      });

      if (!order) {
        return { error: "订单不存在", code: "NOT_FOUND", status: 404 as const };
      }

      const exec = await executeOrderShipmentInTx(
        tx,
        order,
        carrier,
        trackingInput,
        operator,
        reconciliationDecision
      );
      if (!exec.ok) {
        return { error: exec.error, code: exec.code, status: exec.status };
      }

      const updatedOrder = await tx.order.findUnique({
        where: { id: order.id },
        include: { items: true },
      });

      return {
        item: updatedOrder,
        mode: exec.mode,
        evidence: exec.evidence,
        stockDeducted: exec.stockDeducted,
        reusedOrderDeduct: exec.reusedOrderDeduct,
        status: 200 as const,
      };
    });

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error, code: result.code },
        { status: result.status }
      );
    }

    return NextResponse.json({
      item: result.item,
      mode: result.mode,
      evidence: result.evidence,
      stockDeducted: result.stockDeducted,
      reusedOrderDeduct: result.reusedOrderDeduct,
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("INSUFFICIENT_STOCK:")) {
      const [, productName, qty] = err.message.split(":");
      return NextResponse.json(
        { error: `商品【${productName}】当前可用库存不足 ${qty}，无法出库发货`, code: "INSUFFICIENT_STOCK" },
        { status: 400 }
      );
    }
    console.error("PATCH /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "发货操作失败" }, { status: 500 });
  }
}

// 批量一键生成运单发货 / 批量补录缺失运单（绝不对无预扣证据订单盲目扣库存，缺少证据自动跳过并提示人工核对）
export async function POST(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, ["warehouse:shipment"]);
    if (!gate.ok) return gate.response;
    const operator = gate.auth.user.nickname || gate.auth.user.username;

    const body = await req.json();
    const rawIds: unknown[] = Array.isArray(body.orderIds) ? body.orderIds : [];
    const orderIds = Array.from(
      new Set(rawIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0))
    );
    const carrier =
      typeof body.carrier === "string" && body.carrier.trim() ? body.carrier.trim() : "顺丰速运";

    if (orderIds.length === 0) {
      return NextResponse.json({ error: "请至少选择一笔待发货或待补录运单的订单" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({
        where: { id: { in: orderIds } },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  skuCode: true,
                  warehouse: true,
                  stock: true,
                },
              },
            },
          },
          afterSales: {
            select: {
              id: true,
              status: true,
              refundAmount: true,
            },
          },
        },
      });

      const orderMap = new Map(orders.map((o) => [o.id, o]));
      const shippedOrders: Array<{
        id: string;
        orderNo: string;
        carrier: string;
        trackingNo: string;
        mode: ShipmentMode;
        evidence: DeductionEvidence;
        stockDeducted: boolean;
      }> = [];
      const skipped: Array<{ id: string; orderNo: string; code?: string; reason: string }> = [];

      for (const orderId of orderIds) {
        const order = orderMap.get(orderId);
        if (!order) {
          skipped.push({ id: orderId, orderNo: orderId, code: "NOT_FOUND", reason: "订单不存在" });
          continue;
        }

        // 批量发货不传递 reconciliationDecision，确保无预扣证据订单绝不被盲目扣库存
        const exec = await executeOrderShipmentInTx(tx, order, carrier, "", operator, undefined);
        if (!exec.ok) {
          skipped.push({
            id: order.id,
            orderNo: order.orderNo,
            code: exec.code,
            reason: exec.error,
          });
          continue;
        }

        shippedOrders.push({
          id: order.id,
          orderNo: order.orderNo,
          carrier,
          trackingNo: exec.trackingNo,
          mode: exec.mode,
          evidence: exec.evidence,
          stockDeducted: exec.stockDeducted,
        });
      }

      return { shippedOrders, skipped };
    });

    if (result.shippedOrders.length === 0) {
      return NextResponse.json(
        {
          error: "所选订单均不符合自动发货条件（可能缺少预扣流水需单笔人工核对、或已关闭/退款）",
          skipped: result.skipped,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      shippedCount: result.shippedOrders.length,
      shippedOrders: result.shippedOrders,
      skipped: result.skipped,
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("INSUFFICIENT_STOCK:")) {
      const [, productName, qty] = err.message.split(":");
      return NextResponse.json(
        { error: `批量发货中断：商品【${productName}】库存不足 ${qty}，整批已回滚`, code: "INSUFFICIENT_STOCK" },
        { status: 400 }
      );
    }
    console.error("POST /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "批量发货失败" }, { status: 500 });
  }
}
