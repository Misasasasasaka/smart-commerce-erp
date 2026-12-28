export interface RefundAllocatableItem {
  id: string;
  unitPrice: number;
  quantity: number;
}

export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

/**
 * 确定性整数分分摊（最大余数法 / Hamilton Method + 稳定 orderItemId 字典序 tie-break）：
 * - 顺序无关：无论单品退款按正序、反序或任意顺序申请，每条 OrderItem 的可退整数分总额唯一确定。
 * - 总额守恒：所有 OrderItem 分配的整数分之和严格等于订单实付总额（orderTotalCents），杜绝 0.01 元尾差滞留。
 * - 建议由主审抽提至共享 src/lib/refund-allocation.ts 供 Agent 1 与 Agent 3 共用。
 */
export function allocateOrderItemCents(
  items: RefundAllocatableItem[],
  orderTotalAmount: number
): Map<string, number> {
  const result = new Map<string, number>();
  const orderTotalCents = Math.max(0, toCents(orderTotalAmount));
  if (items.length === 0 || orderTotalCents === 0) {
    for (const item of items) result.set(item.id, 0);
    return result;
  }

  const normalized = items.map((item) => {
    const qty = Math.max(0, Math.floor(item.quantity));
    const lineCents = Math.max(0, toCents(item.unitPrice * qty));
    return { id: item.id, lineCents };
  });

  const totalLineCents = normalized.reduce((sum, it) => sum + it.lineCents, 0);
  if (totalLineCents <= 0) {
    const sorted = [...normalized].sort((a, b) => a.id.localeCompare(b.id));
    const base = Math.floor(orderTotalCents / sorted.length);
    const rem = orderTotalCents % sorted.length;
    sorted.forEach((it, idx) => result.set(it.id, base + (idx < rem ? 1 : 0)));
    return result;
  }

  const totalBig = BigInt(orderTotalCents);
  const weightSumBig = BigInt(totalLineCents);

  const rows = normalized.map((it) => {
    const numerator = totalBig * BigInt(it.lineCents);
    const floorCents = Number(numerator / weightSumBig);
    const remainder = numerator % weightSumBig;
    return { id: it.id, floorCents, remainder };
  });

  const allocated = rows.reduce((sum, r) => sum + r.floorCents, 0);
  let leftover = orderTotalCents - allocated;

  const ranked = [...rows].sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder > a.remainder ? 1 : -1;
    }
    return a.id.localeCompare(b.id);
  });

  for (let i = 0; i < ranked.length && leftover > 0; i += 1) {
    ranked[i].floorCents += 1;
    leftover -= 1;
  }

  for (const r of ranked) {
    result.set(r.id, r.floorCents);
  }
  return result;
}

/**
 * 计算单条 OrderItem 累计退款至 cumulativeQty 件时的累计目标金额（整数分）：
 * - cumulativeQty = 0 => 0
 * - cumulativeQty = totalQty => itemTotalCents（精确守恒）
 * - 单调非减，同 SKU 分批部分数量退款时每笔差额之和严格等于 itemTotalCents。
 */
export function computeItemCumulativeTargetCents(
  itemTotalCents: number,
  totalQty: number,
  cumulativeQty: number
): number {
  const safeTotalCents = Math.max(0, Math.round(itemTotalCents));
  const safeTotalQty = Math.max(1, Math.floor(totalQty));
  const clampedK = Math.max(0, Math.min(safeTotalQty, Math.floor(cumulativeQty)));
  if (clampedK === 0) return 0;
  if (clampedK === safeTotalQty) return safeTotalCents;

  const basePerUnit = Math.floor(safeTotalCents / safeTotalQty);
  const remainder = safeTotalCents % safeTotalQty;
  return basePerUnit * clampedK + Math.min(clampedK, remainder);
}

/**
 * 基于“每明细累计退款目标差额”计算本次部分/全量退款的精确整数分：
 * thisRefundCents = cumulativeTarget(claimedQty + requestQty) - claimedCents
 * 并受该明细剩余可退额与整单剩余可退额双重封顶。
 */
export function computeIncrementalItemRefundCents(params: {
  itemTotalCents: number;
  totalQty: number;
  claimedQty: number;
  claimedCents: number;
  requestQty: number;
  remainingOrderCents: number;
}): number {
  const { itemTotalCents, totalQty, claimedQty, claimedCents, requestQty, remainingOrderCents } =
    params;
  const safeTotalQty = Math.max(1, Math.floor(totalQty));
  const safeClaimedQty = Math.max(0, Math.min(safeTotalQty, Math.floor(claimedQty)));
  const safeReqQty = Math.max(0, Math.min(safeTotalQty - safeClaimedQty, Math.floor(requestQty)));
  if (safeReqQty <= 0 || remainingOrderCents <= 0) return 0;

  const targetCumCents = computeItemCumulativeTargetCents(
    itemTotalCents,
    safeTotalQty,
    safeClaimedQty + safeReqQty
  );
  const safeClaimedCents = Math.max(0, Math.round(claimedCents));
  const deltaCents = Math.max(0, targetCumCents - safeClaimedCents);
  const itemRemainingCents = Math.max(0, Math.round(itemTotalCents) - safeClaimedCents);
  return Math.min(deltaCents, itemRemainingCents, Math.max(0, Math.round(remainingOrderCents)));
}
