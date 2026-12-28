export type TimeRange = "7d" | "month" | "6m";

/**
 * 将金额转换为整数分，避免 IEEE-754 浮点精度漂移
 */
export function toCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.sign(value) * Math.round((Math.abs(value) + Number.EPSILON) * 100);
}

/**
 * 将整数分还原为精确到两位小数的元
 */
export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

/**
 * 四舍五入保留 2 位小数（正负数对称，无半位偏差）
 */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return (Math.sign(value) * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100;
}

/**
 * 严格解析有限数值，拒绝空字符串、null、布尔值或非数字
 */
export function parseStrictNumber(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * 使用整数分求和，消除累加浮点误差
 */
export function sumAmounts(values: number[]): number {
  let totalCents = 0;
  for (const v of values) {
    totalCents += toCents(v);
  }
  return fromCents(totalCents);
}

/**
 * 元转万元（精确 2 位小数）
 */
export function toWan(yuan: number): number {
  return round2(toCents(yuan) / 1_000_000);
}

/**
 * 安全计算百分比 (numerator / denominator) * 100
 */
export function safePercent(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return 0;
  }
  return round2((numerator / denominator) * 100);
}

/**
 * 解析并校验时间范围参数
 */
export function parseTimeRange(raw: string | null): { valid: boolean; range: TimeRange } {
  if (!raw || raw === "month") return { valid: true, range: "month" };
  if (raw === "7d" || raw === "6m") return { valid: true, range: raw };
  return { valid: false, range: "month" };
}

/**
 * 获取当前年月（YYYY-MM）
 */
export function getCurrentPeriod(now = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`;
}

/**
 * 获取时间范围的起始时间
 */
export function getRangeStartDate(range: TimeRange, now = new Date()): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === "7d") {
    start.setDate(start.getDate() - 6);
    return start;
  }
  if (range === "month") {
    start.setDate(1);
    return start;
  }
  // 6m: 最近 6 个自然月（含本月）
  start.setDate(1);
  start.setMonth(start.getMonth() - 5);
  return start;
}

export interface TimeBucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
}

/**
 * 按 7d / month / 6m 生成有序时间桶，用于真实数据库记录分桶聚合
 */
export function buildTimeBuckets(range: TimeRange, now = new Date()): TimeBucket[] {
  const buckets: TimeBucket[] = [];

  if (range === "7d") {
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - offset);
      const end = new Date(d);
      end.setHours(23, 59, 59, 999);
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      buckets.push({
        key: `${d.getFullYear()}-${mm}-${dd}`,
        label: `${mm}-${dd}`,
        start: d,
        end,
      });
    }
    return buckets;
  }

  if (range === "month") {
    const year = now.getFullYear();
    const month = now.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const mm = String(month + 1).padStart(2, "0");
    const spans: Array<[number, number]> = [
      [1, 5],
      [6, 10],
      [11, 15],
      [16, 20],
      [21, 25],
      [26, daysInMonth],
    ];
    for (const [sDay, eDay] of spans) {
      const start = new Date(year, month, sDay, 0, 0, 0, 0);
      const end = new Date(year, month, eDay, 23, 59, 59, 999);
      buckets.push({
        key: `${year}-${mm}-${String(sDay).padStart(2, "0")}`,
        label: `${mm}-${String(eDay).padStart(2, "0")}`,
        start,
        end,
      });
    }
    return buckets;
  }

  // 6m: 最近 6 个月
  for (let offset = 5; offset >= 0; offset--) {
    const start = new Date(now.getFullYear(), now.getMonth() - offset, 1, 0, 0, 0, 0);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0, 23, 59, 59, 999);
    const yyyy = start.getFullYear();
    const mm = String(start.getMonth() + 1).padStart(2, "0");
    buckets.push({
      key: `${yyyy}-${mm}`,
      label: `${yyyy}-${mm}`,
      start,
      end,
    });
  }
  return buckets;
}

/**
 * 格式化时间标签（用于写入 ActivityLog）
 */
export function formatNowTimeLabel(now = new Date()): string {
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `今天 ${hh}:${mm}`;
}
/**
 * 汇总每笔订单已完成的退款总额（单位：整数分）。
 * 仅统计 status === "COMPLETED" 的售后退款；PENDING（待审核）与 REJECTED 不扣减应收账款。
 */
export function buildCompletedRefundCentsByOrder(
  afterSales: ReadonlyArray<{ orderId: string; status: string; refundAmount: number }>
): Map<string, number> {
  const map = new Map<string, number>();
  for (const a of afterSales) {
    if (a.status !== "COMPLETED") continue;
    const cents = Math.max(0, toCents(a.refundAmount));
    map.set(a.orderId, (map.get(a.orderId) || 0) + cents);
  }
  return map;
}

/**
 * 计算单笔未完成订单扣除已完成退款后的剩余应收金额（单位：整数分，下限为 0）。
 */
export function computeOrderReceivableCents(
  orderTotalAmount: number,
  completedRefundCents: number
): number {
  return Math.max(0, toCents(orderTotalAmount) - Math.max(0, completedRefundCents));
}
