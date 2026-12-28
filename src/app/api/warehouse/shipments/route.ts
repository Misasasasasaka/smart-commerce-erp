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

interface AfterSaleRecord {
  id: string;
  refundNo: string;
  orderItemId: string | null;
  productId: string | null;
  skuCode: string | null;
  productName: string;
  quantity: number;
  refundAmount: number;
  refundType: string;
  status: string;
}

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
    spec?: string;
    unitPrice?: number;
    quantity: number;
    product: {
      id: string;
      skuCode: string;
      warehouse: string;
      stock: number;
      unit?: string;
    };
  }>;
  afterSales: AfterSaleRecord[];
}

interface EffectiveOrderItemPlan {
  itemId: string;
  productId: string;
  skuCode: string;
  productName: string;
  warehouse: string;
  orderedQty: number;
  refundedQty: number;
  effectiveQty: number;
}

interface EffectiveSkuAggregate {
  productId: string;
  productName: string;
  warehouse: string;
  orderedQty: number;
  refundedQty: number;
  effectiveQty: number;
}

interface OrderShipmentItemPlan {
  itemPlans: EffectiveOrderItemPlan[];
  effectiveSkuTotals: Map<string, EffectiveSkuAggregate>;
  totalOrderedQty: number;
  totalRefundedQty: number;
  totalEffectiveQty: number;
  hasPendingAfterSale: boolean;
  hasAmbiguousAfterSale: boolean;
  ambiguousRefundNos: string[];
  hasPartialCompletedRefund: boolean;
  allItemsRefunded: boolean;
  fullRefunded: boolean;
}

interface UncoveredSkuItem {
  skuCode: string;
  productId: string;
  productName: string;
  warehouse: string;
  orderedQty: number;
  coveredQty: number;
  remainingQty: number;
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

function serializeAfterSaleSnapshot(
  afterSales: Array<{ id: string; status: string; quantity: number; refundAmount: number }>
): string {
  return afterSales
    .map((a) => `${a.id}:${a.status}:${a.quantity}:${toCents(a.refundAmount)}`)
    .sort()
    .join("|");
}

/**
 * 基于原生 AfterSale.orderItemId / productId / skuCode 逐明细计算已完成退款数量与剩余有效可发数量：
 * - 优先精确匹配 orderItemId；
 * - 其次匹配稳定 productId / skuCode（若两者同时提供必须一致，且仅在唯一命中 1 条 OrderItem 时归属）；
 * - 缺少稳定绑定（旧模糊记录）、悬空绑定、多行歧义或超量退款均按 fail-closed 拦截，绝不按模糊商品名猜测。
 */
function buildOrderShipmentItemPlan(order: OrderWithItemsAndRefunds): OrderShipmentItemPlan {
  const fullRefunded = isOrderFullyRefunded(order);
  const pendingAfterSales = order.afterSales.filter((a) => a.status === "PENDING");
  const completedAfterSales = order.afterSales.filter((a) => a.status === "COMPLETED");

  const refundedByItemId = new Map<string, number>();
  const ambiguousRefundNos: string[] = [];

  for (const a of completedAfterSales) {
    if (!Number.isInteger(a.quantity) || a.quantity <= 0) {
      ambiguousRefundNos.push(a.refundNo);
      continue;
    }

    let matchedItem: OrderWithItemsAndRefunds["items"][number] | null = null;

    if (a.orderItemId) {
      const byId = order.items.find((it) => it.id === a.orderItemId) || null;
      if (byId) {
        const productOk = !a.productId || byId.productId === a.productId;
        const skuOk = !a.skuCode || byId.product.skuCode === a.skuCode;
        if (productOk && skuOk) {
          matchedItem = byId;
        }
      }
    } else if (a.productId || a.skuCode) {
      const matches = order.items.filter((it) => {
        const productOk = !a.productId || it.productId === a.productId;
        const skuOk = !a.skuCode || it.product.skuCode === a.skuCode;
        return productOk && skuOk;
      });
      if (matches.length === 1) {
        matchedItem = matches[0];
      }
    }

    if (!matchedItem) {
      // 旧模糊记录或无法唯一归属：严格 fail-closed
      ambiguousRefundNos.push(a.refundNo);
      continue;
    }

    refundedByItemId.set(matchedItem.id, (refundedByItemId.get(matchedItem.id) || 0) + a.quantity);
  }

  const itemPlans: EffectiveOrderItemPlan[] = [];
  const effectiveSkuTotals = new Map<string, EffectiveSkuAggregate>();
  let totalOrderedQty = 0;
  let totalRefundedQty = 0;
  let totalEffectiveQty = 0;

  for (const item of order.items) {
    const rawRefunded = refundedByItemId.get(item.id) || 0;
    if (rawRefunded > item.quantity) {
      ambiguousRefundNos.push(`OVER_REFUND:${item.id}`);
    }
    const refundedQty = Math.min(item.quantity, rawRefunded);
    const effectiveQty = Math.max(0, item.quantity - refundedQty);

    totalOrderedQty += item.quantity;
    totalRefundedQty += refundedQty;
    totalEffectiveQty += effectiveQty;

    itemPlans.push({
      itemId: item.id,
      productId: item.product.id,
      skuCode: item.product.skuCode,
      productName: item.productName,
      warehouse: item.product.warehouse,
      orderedQty: item.quantity,
      refundedQty,
      effectiveQty,
    });

    // 仅将仍有剩余有效可发件数（effectiveQty > 0）的明细纳入发货与库存核算；已全退明细彻底剔除
    if (effectiveQty > 0) {
      const prev = effectiveSkuTotals.get(item.product.skuCode);
      if (prev) {
        prev.orderedQty += item.quantity;
        prev.refundedQty += refundedQty;
        prev.effectiveQty += effectiveQty;
      } else {
        effectiveSkuTotals.set(item.product.skuCode, {
          productId: item.product.id,
          productName: item.productName,
          warehouse: item.product.warehouse,
          orderedQty: item.quantity,
          refundedQty,
          effectiveQty,
        });
      }
    }
  }

  const hasPendingAfterSale = pendingAfterSales.length > 0;
  const hasAmbiguousAfterSale = ambiguousRefundNos.length > 0;
  const allItemsRefunded = order.items.length > 0 && totalEffectiveQty === 0;
  const hasPartialCompletedRefund =
    completedAfterSales.length > 0 && !fullRefunded && !allItemsRefunded && !hasAmbiguousAfterSale;

  return {
    itemPlans,
    effectiveSkuTotals,
    totalOrderedQty,
    totalRefundedQty,
    totalEffectiveQty,
    hasPendingAfterSale,
    hasAmbiguousAfterSale,
    ambiguousRefundNos,
    hasPartialCompletedRefund,
    allItemsRefunded,
    fullRefunded,
  };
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
 * 持久库存预扣契约判定（含售后回库对账）：
 * 1. 仅针对剩余有效待发 SKU（effectiveQty > 0）核算库存预扣覆盖：
 *    - grossDeducted = 同订单 ORDER_DEDUCT / OUTBOUND 负向流水累计扣减量
 *    - restoredQty = 同订单 orderNo 及关联售后单 refundNo 的正向回补流水（INBOUND / ADJUST，delta > 0）累计回库量
 *    - netDeducted = Math.max(0, grossDeducted - restoredQty)
 *    - remainingQty = Math.max(0, effectiveQty - netDeducted)
 * 2. LEDGER_CONFIRMED：所有剩余有效待发 SKU 均满足 netDeducted >= effectiveQty（remainingQty === 0）；
 * 3. LEGACY_CHECKOUT_EVIDENCE：兼容旧版 POST /api/orders（无 ORDER_DEDUCT 但有 ±15s 同事务 ActivityLog），
 *    且原始下单量扣除已回补量后仍覆盖 effectiveQty；
 * 4. UNVERIFIED_MISSING_LEDGER：存在 remainingQty > 0 的未覆盖 SKU，严禁自动扣库，需人工确认且仅扣 remainingQty。
 */
async function resolveOrderStockEvidenceInTx(
  tx: Prisma.TransactionClient,
  order: OrderWithItemsAndRefunds,
  plan: OrderShipmentItemPlan
): Promise<{
  evidence: DeductionEvidence;
  uncoveredItems: UncoveredSkuItem[];
}> {
  const relatedRefNos = Array.from(
    new Set([order.orderNo, ...order.afterSales.map((a) => a.refundNo)])
  );

  const relatedLedgers = await tx.stockLedger.findMany({
    where: {
      refNo: { in: relatedRefNos },
    },
    select: { refNo: true, skuCode: true, changeType: true, delta: true },
  });

  const grossDeductedBySku = new Map<string, number>();
  const restoredBySku = new Map<string, number>();
  let orderDeductLedgerCount = 0;

  for (const l of relatedLedgers) {
    if (
      l.refNo === order.orderNo &&
      (l.changeType === "ORDER_DEDUCT" || l.changeType === "OUTBOUND") &&
      l.delta < 0
    ) {
      orderDeductLedgerCount += 1;
      grossDeductedBySku.set(l.skuCode, (grossDeductedBySku.get(l.skuCode) || 0) + Math.abs(l.delta));
    } else if (l.delta > 0) {
      restoredBySku.set(l.skuCode, (restoredBySku.get(l.skuCode) || 0) + l.delta);
    }
  }

  const uncoveredItems: UncoveredSkuItem[] = [];
  for (const [skuCode, agg] of Array.from(plan.effectiveSkuTotals.entries())) {
    const grossDeducted = grossDeductedBySku.get(skuCode) || 0;
    const restoredQty = restoredBySku.get(skuCode) || 0;
    const netDeducted = Math.max(0, grossDeducted - restoredQty);
    const remainingQty = Math.max(0, agg.effectiveQty - netDeducted);
    if (remainingQty > 0) {
      uncoveredItems.push({
        skuCode,
        productId: agg.productId,
        productName: agg.productName,
        warehouse: agg.warehouse,
        orderedQty: agg.effectiveQty,
        coveredQty: netDeducted,
        remainingQty,
      });
    }
  }

  if (plan.effectiveSkuTotals.size > 0 && uncoveredItems.length === 0) {
    return { evidence: "LEDGER_CONFIRMED", uncoveredItems: [] };
  }

  // 兼容旧版 /api/orders 下单路径：未写 ORDER_DEDUCT 但同事务扣减库存并写入了精确匹配的 ActivityLog
  if (orderDeductLedgerCount === 0 && isLegacyStoreCheckoutOrderShape(order)) {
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
        const singleSku = order.items[0].product.skuCode;
        const agg = plan.effectiveSkuTotals.get(singleSku);
        const restoredQty = restoredBySku.get(singleSku) || 0;
        const legacyNetDeducted = Math.max(0, order.items[0].quantity - restoredQty);
        if (agg && legacyNetDeducted >= agg.effectiveQty) {
          return { evidence: "LEGACY_CHECKOUT_EVIDENCE", uncoveredItems: [] };
        }
      }
    }
  }

  return { evidence: "UNVERIFIED_MISSING_LEDGER", uncoveredItems };
}

/**
 * 事务内执行单笔订单发货或已完成订单运单补录：
 * 1. CLOSED / 全额退款 / 全明细已退 / 待审售后 / 旧模糊售后记录 / PENDING_AUDIT 严格拦截；
 * 2. COMPLETED 且缺 trackingNo：仅补录承运商与运单号，绝不重复扣库存或写负数流水；
 * 3. 待发货订单：仅处理剩余有效可发件数（effectiveQty > 0），已退且回库明细绝不再发或扣库；
 * 4. updateMany 持写锁后二次复核 afterSale 快照，防并发退款与发货竞态（冲突即回滚 409）。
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
      shippedItems: Array<{ skuCode: string; productName: string; quantity: number }>;
    }
  | { ok: false; error: string; code?: string; status: 400 | 409 }
> {
  if (order.trackingNo) {
    return { ok: false, error: "该订单已录入运单发货，请勿重复操作", code: "ALREADY_SHIPPED", status: 409 };
  }
  if (order.status === "CLOSED") {
    return { ok: false, error: "该订单已关闭/取消，不可发货或补录运单", code: "ORDER_CLOSED", status: 400 };
  }

  const plan = buildOrderShipmentItemPlan(order);

  if (plan.fullRefunded) {
    return { ok: false, error: "该订单已完成全额退款，禁止发货", code: "ORDER_FULL_REFUNDED", status: 400 };
  }
  if (plan.allItemsRefunded) {
    return { ok: false, error: "该订单全部商品明细已完成退款，无剩余可发商品", code: "ORDER_ALL_ITEMS_REFUNDED", status: 400 };
  }

  const finalTrackingNo = trackingNoInput || generateTrackingNo(carrier);

  // 分支 A：历史已完成但缺少运单号的订单——仅补录物流，不扣库存、不写流水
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
      shippedItems: plan.itemPlans
        .filter((it) => it.effectiveQty > 0)
        .map((it) => ({ skuCode: it.skuCode, productName: it.productName, quantity: it.effectiveQty })),
    };
  }

  // 分支 B：非待发货状态（如 PENDING_AUDIT）拦截
  if (!SHIPPABLE_STATUSES.includes(order.status)) {
    return { ok: false, error: "该订单尚未通过审核或状态不可发货", code: "INVALID_STATUS", status: 400 };
  }

  // 待审售后严格阻发（完结前禁止发货）
  if (plan.hasPendingAfterSale) {
    return {
      ok: false,
      code: "PENDING_AFTER_SALE",
      error: `订单【${order.orderNo}】存在待审核的售后/退款申请，审核完结前禁止发货`,
      status: 400,
    };
  }

  // 缺少稳定 orderItemId / productId / skuCode 绑定的历史已完成售后记录：fail-closed
  if (plan.hasAmbiguousAfterSale) {
    return {
      ok: false,
      code: "AMBIGUOUS_AFTER_SALE",
      error: `订单【${order.orderNo}】存在缺少稳定明细/SKU 绑定的历史已完成售后记录（${plan.ambiguousRefundNos.join("、")}），无法安全核算剩余可发件数，已按安全策略拦截`,
      status: 409,
    };
  }

  // 持久库存预扣契约校验（仅核算剩余有效待发 SKU，并与已回库流水对账）
  const { evidence, uncoveredItems } = await resolveOrderStockEvidenceInTx(tx, order, plan);

  if (evidence === "UNVERIFIED_MISSING_LEDGER" && !reconciliationDecision) {
    return {
      ok: false,
      code: "MISSING_DEDUCTION_EVIDENCE",
      error: `订单【${order.orderNo}】剩余待发商品缺少足额的 ORDER_DEDUCT 净预扣流水，且无旧版商城下单扣减证据。为防止二次扣减或漏扣，禁止自动发货；请人工核对后明确选择【确认未扣库存并出库扣减】或【确认历史已扣仅发货】`,
      status: 409,
    };
  }

  const preSnapshot = serializeAfterSaleSnapshot(order.afterSales);

  // 乐观锁：仅更新尚未录入运单且处于可发货状态的订单（写锁生效）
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

  // 写锁后二次复核售后快照，防止并发提交/审核售后与发货竞态
  const latestAfterSales = await tx.afterSale.findMany({
    where: { orderId: order.id },
    select: { id: true, status: true, quantity: true, refundAmount: true },
  });
  if (serializeAfterSaleSnapshot(latestAfterSales) !== preSnapshot) {
    throw new Error("CONCURRENT_AFTER_SALE_CHANGE");
  }

  let deductedAny = false;

  // 仅当运营员对未覆盖/部分覆盖剩余有效明细显式确认 DEDUCT_NOW 时，逐 SKU 仅扣 remainingQty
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

  const shippedItems = plan.itemPlans
    .filter((it) => it.effectiveQty > 0)
    .map((it) => ({ skuCode: it.skuCode, productName: it.productName, quantity: it.effectiveQty }));
  const shippedSummaryText = shippedItems.map((s) => `${s.productName} ×${s.quantity}`).join("、");
  const excludedSummary = plan.itemPlans
    .filter((it) => it.refundedQty > 0)
    .map((it) => `${it.productName} 已退×${it.refundedQty}`)
    .join("、");
  const partialNote = excludedSummary ? `；实发：${shippedSummaryText}（剔除已退：${excludedSummary}）` : "";

  let mode: ShipmentMode;
  let logTitle: string;
  let logDetail: string;

  if (evidence === "LEDGER_CONFIRMED") {
    mode = "SHIPPED_REUSED_ORDER_DEDUCT";
    logTitle = "订单发货确认（复用下单扣减）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）已通过 ${carrier} 发出，运单号 ${finalTrackingNo}（剩余有效商品净预扣流水已覆盖，未重复扣减库存${partialNote}；操作人：${operator}）`;
  } else if (evidence === "LEGACY_CHECKOUT_EVIDENCE") {
    mode = "SHIPPED_REUSED_LEGACY_DEDUCT";
    logTitle = "订单发货确认（识别旧版商城下单已扣库存）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）已通过 ${carrier} 发出，运单号 ${finalTrackingNo}（已按旧版 /api/orders 同事务下单证据确认库存已预扣，未二次扣减${partialNote}；操作人：${operator}）`;
  } else if (reconciliationDecision === "DEDUCT_NOW" && deductedAny) {
    mode = "SHIPPED_WITH_OUTBOUND";
    logTitle = "订单出库发货完成（人工核对补扣）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）经人工核对确认补扣剩余未覆盖库存，已通过 ${carrier} 发出（运单号 ${finalTrackingNo}${partialNote}；操作人：${operator}）`;
  } else {
    mode = "SHIPPED_MANUAL_CONFIRMED_DEDUCTED";
    logTitle = "订单发货确认（人工核对历史已扣库存）";
    logDetail = `订单 ${order.orderNo}（${order.customerName}）经人工核对确认历史已扣库存，已通过 ${carrier} 发出（运单号 ${finalTrackingNo}），本次仅发货写运单未重复扣减${partialNote}（操作人：${operator}）`;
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
    shippedItems,
  };
}

export async function GET(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, ["warehouse:shipment"]);
    if (!gate.ok) return gate.response;

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL"; // ALL | PENDING_SHIP | MISSING_TRACKING | SHIPPED | PENDING_AUDIT | BLOCKED
    const q = searchParams.get("q")?.trim() || "";

    const [allOrders, allLedgers, legacyOrderLogs] = await Promise.all([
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
              orderItemId: true,
              productId: true,
              skuCode: true,
              productName: true,
              quantity: true,
              refundAmount: true,
              refundType: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.stockLedger.findMany({
        select: { refNo: true, skuCode: true, changeType: true, delta: true },
      }),
      prisma.activityLog.findMany({
        where: { type: "ORDER", title: "C 端商城新订单" },
        select: { detail: true, createdAt: true },
      }),
    ]);

    // 按 refNo 索引全部扣减流水与正向回补流水（零 N+1）
    const grossDeductByRefSku = new Map<string, Map<string, number>>();
    const positiveByRefSku = new Map<string, Map<string, number>>();
    for (const l of allLedgers) {
      if ((l.changeType === "ORDER_DEDUCT" || l.changeType === "OUTBOUND") && l.delta < 0) {
        let skuMap = grossDeductByRefSku.get(l.refNo);
        if (!skuMap) {
          skuMap = new Map<string, number>();
          grossDeductByRefSku.set(l.refNo, skuMap);
        }
        skuMap.set(l.skuCode, (skuMap.get(l.skuCode) || 0) + Math.abs(l.delta));
      } else if (l.delta > 0) {
        let skuMap = positiveByRefSku.get(l.refNo);
        if (!skuMap) {
          skuMap = new Map<string, number>();
          positiveByRefSku.set(l.refNo, skuMap);
        }
        skuMap.set(l.skuCode, (skuMap.get(l.skuCode) || 0) + l.delta);
      }
    }

    const enriched = allOrders.map((o) => {
      const plan = buildOrderShipmentItemPlan(o);
      const isShipped = Boolean(o.trackingNo);
      const isClosedOrAllRefunded = o.status === "CLOSED" || plan.fullRefunded || plan.allItemsRefunded;
      const isMissingTracking = !o.trackingNo && o.status === "COMPLETED" && !isClosedOrAllRefunded;
      const isBlockedByAfterSale =
        !o.trackingNo &&
        SHIPPABLE_STATUSES.includes(o.status) &&
        (plan.hasPendingAfterSale || plan.hasAmbiguousAfterSale);
      const isBlocked = isClosedOrAllRefunded || isBlockedByAfterSale;
      const isPendingShip =
        !o.trackingNo && SHIPPABLE_STATUSES.includes(o.status) && !isBlocked;

      const grossMap = grossDeductByRefSku.get(o.orderNo);
      const relatedRefNos = [o.orderNo, ...o.afterSales.map((a) => a.refundNo)];
      const restoredBySku = new Map<string, number>();
      for (const ref of relatedRefNos) {
        const posMap = positiveByRefSku.get(ref);
        if (!posMap) continue;
        for (const [sku, qty] of Array.from(posMap.entries())) {
          restoredBySku.set(sku, (restoredBySku.get(sku) || 0) + qty);
        }
      }

      let allCoveredByLedger = plan.effectiveSkuTotals.size > 0;
      for (const [skuCode, agg] of Array.from(plan.effectiveSkuTotals.entries())) {
        const gross = grossMap?.get(skuCode) || 0;
        const restored = restoredBySku.get(skuCode) || 0;
        const net = Math.max(0, gross - restored);
        if (net < agg.effectiveQty) {
          allCoveredByLedger = false;
          break;
        }
      }

      let deductionEvidence: DeductionEvidence = "UNVERIFIED_MISSING_LEDGER";
      if (allCoveredByLedger) {
        deductionEvidence = "LEDGER_CONFIRMED";
      } else if (!grossMap && isLegacyStoreCheckoutOrderShape(o)) {
        const expectedDetail = buildLegacyCheckoutLogDetail(o);
        if (
          expectedDetail &&
          legacyOrderLogs.some(
            (log) =>
              log.detail === expectedDetail &&
              Math.abs(log.createdAt.getTime() - o.createdAt.getTime()) <= 15_000
          )
        ) {
          const singleSku = o.items[0].product.skuCode;
          const agg = plan.effectiveSkuTotals.get(singleSku);
          const restored = restoredBySku.get(singleSku) || 0;
          if (agg && Math.max(0, o.items[0].quantity - restored) >= agg.effectiveQty) {
            deductionEvidence = "LEGACY_CHECKOUT_EVIDENCE";
          }
        }
      }

      const planMap = new Map(plan.itemPlans.map((ip) => [ip.itemId, ip]));
      const enrichedItems = o.items.map((it) => {
        const ip = planMap.get(it.id);
        return {
          ...it,
          orderedQty: ip?.orderedQty ?? it.quantity,
          refundedQty: ip?.refundedQty ?? 0,
          effectiveQty: ip?.effectiveQty ?? it.quantity,
        };
      });

      return {
        ...o,
        items: enrichedItems,
        fullRefunded: plan.fullRefunded,
        allItemsRefunded: plan.allItemsRefunded,
        hasPendingAfterSale: plan.hasPendingAfterSale,
        hasAmbiguousAfterSale: plan.hasAmbiguousAfterSale,
        hasPartialCompletedRefund: plan.hasPartialCompletedRefund,
        totalOrderedQty: plan.totalOrderedQty,
        totalRefundedQty: plan.totalRefundedQty,
        totalEffectiveQty: plan.totalEffectiveQty,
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

// 单笔录入运单发货 / 已完成缺运单补录（逐明细剩余有效件数 + 持久库存预扣对账 + 并发售后防竞态）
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
              refundNo: true,
              orderItemId: true,
              productId: true,
              skuCode: true,
              productName: true,
              quantity: true,
              refundAmount: true,
              refundType: true,
              status: true,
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
        shippedItems: exec.shippedItems,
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
      shippedItems: result.shippedItems,
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "CONCURRENT_AFTER_SALE_CHANGE") {
        return NextResponse.json(
          {
            error: "检测到并发售后/退款状态变更，本次发货已安全回滚，请刷新后核对再操作",
            code: "CONCURRENT_AFTER_SALE_CHANGE",
          },
          { status: 409 }
        );
      }
      if (err.message.startsWith("INSUFFICIENT_STOCK:")) {
        const [, productName, qty] = err.message.split(":");
        return NextResponse.json(
          { error: `商品【${productName}】当前可用库存不足 ${qty}，无法出库发货`, code: "INSUFFICIENT_STOCK" },
          { status: 400 }
        );
      }
    }
    console.error("PATCH /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "发货操作失败" }, { status: 500 });
  }
}

// 批量一键生成运单发货 / 批量补录缺失运单（仅处理剩余有效可发件数，待审/模糊售后/无预扣证据自动跳过）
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
              refundNo: true,
              orderItemId: true,
              productId: true,
              skuCode: true,
              productName: true,
              quantity: true,
              refundAmount: true,
              refundType: true,
              status: true,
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
        shippedItems: Array<{ skuCode: string; productName: string; quantity: number }>;
      }> = [];
      const skipped: Array<{ id: string; orderNo: string; code?: string; reason: string }> = [];

      for (const orderId of orderIds) {
        const order = orderMap.get(orderId);
        if (!order) {
          skipped.push({ id: orderId, orderNo: orderId, code: "NOT_FOUND", reason: "订单不存在" });
          continue;
        }

        // 批量发货不传递 reconciliationDecision，确保无预扣证据/待审售后/旧模糊售后订单绝不被盲目发货或扣库存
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
          shippedItems: exec.shippedItems,
        });
      }

      return { shippedOrders, skipped };
    });

    if (result.shippedOrders.length === 0) {
      return NextResponse.json(
        {
          error: "所选订单均不符合自动发货条件（可能存在待审售后、旧售后缺绑定、缺少预扣流水或已关闭/全退）",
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
    if (err instanceof Error) {
      if (err.message === "CONCURRENT_AFTER_SALE_CHANGE") {
        return NextResponse.json(
          {
            error: "批量发货中断：检测到并发售后/退款状态变更，整批已安全回滚，请刷新后重试",
            code: "CONCURRENT_AFTER_SALE_CHANGE",
          },
          { status: 409 }
        );
      }
      if (err.message.startsWith("INSUFFICIENT_STOCK:")) {
        const [, productName, qty] = err.message.split(":");
        return NextResponse.json(
          { error: `批量发货中断：商品【${productName}】库存不足 ${qty}，整批已回滚`, code: "INSUFFICIENT_STOCK" },
          { status: 400 }
        );
      }
    }
    console.error("POST /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "批量发货失败" }, { status: 500 });
  }
}
