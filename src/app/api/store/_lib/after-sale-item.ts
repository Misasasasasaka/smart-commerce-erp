/**
 * 持久稳定 orderItemId 协同辅助模块：
 * - 在主审尚未向共享 prisma/schema.prisma 的 AfterSale 表新增 `orderItemId String?` 字段前，
 *   将单品售后的 `orderItemId` 编码为稳定前缀 `[orderItemId:<id>] ` 持久化至 `AfterSale.reason`，
 *   确保同一订单下「同名同规格但不同 SKU / 不同 OrderItem」可按 `orderItemId` 精准独立退款与防重，
 *   绝不因 `(productName, spec)` 碰撞误拦或错退。
 * - 待主审将 `AfterSale.orderItemId` 合入共享 schema 后，仅需在本模块与调用处切换至原生列。
 */

const ORDER_ITEM_TAG_REGEX = /^\[orderItemId:([A-Za-z0-9_-]+)\]\s*/;

export function encodeReasonWithOrderItemId(reason: string, orderItemId?: string | null): string {
  const cleanReason = stripOrderItemIdTag(reason).trim().slice(0, 260);
  if (!orderItemId) return cleanReason;
  return `[orderItemId:${orderItemId}] ${cleanReason}`;
}

export function extractOrderItemIdFromReason(reason: string | null | undefined): string | null {
  if (!reason) return null;
  const match = ORDER_ITEM_TAG_REGEX.exec(reason);
  return match ? match[1] : null;
}

export function stripOrderItemIdTag(reason: string | null | undefined): string {
  if (!reason) return "";
  return reason.replace(ORDER_ITEM_TAG_REGEX, "").trim();
}
