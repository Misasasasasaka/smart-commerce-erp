export function formatCurrency(value: number, showDecimals = true): string {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(value);
}

export function formatWan(value: number): string {
  return `¥ ${(value / 10000).toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} 万`;
}

export function formatDateTime(date: string | Date): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * 将合法日期格式化为本地时区相对时间文案：
 * - 1 分钟内（0 <= diff < 60s）：刚刚
 * - 1 小时内（60s <= diff < 60m）：X分钟前
 * - 当天（含未来同一天，避免误报「刚刚」）：今天 HH:mm
 * - 昨天（按本地自然日跨午夜计算）：昨天 HH:mm
 * - 更早（或未来非当天）：MM-DD HH:mm
 * - 非法日期：返回空字符串（避免输出 NaN 或误报「刚刚」）
 */
export function formatRelativeTime(input: string | Date, nowInput?: Date | number): string {
  if (input === null || input === undefined || input === "") {
    return "";
  }
  const target = input instanceof Date ? new Date(input.getTime()) : new Date(input);
  const targetMs = target.getTime();
  if (Number.isNaN(targetMs)) {
    return "";
  }

  const now =
    nowInput instanceof Date
      ? new Date(nowInput.getTime())
      : typeof nowInput === "number"
      ? new Date(nowInput)
      : new Date();
  const nowMs = now.getTime();
  if (Number.isNaN(nowMs)) {
    return "";
  }

  const diffMs = nowMs - targetMs;

  if (diffMs >= 0 && diffMs < 60_000) {
    return "刚刚";
  }

  if (diffMs >= 60_000 && diffMs < 3_600_000) {
    return `${Math.floor(diffMs / 60_000)}分钟前`;
  }

  const hhmm = `${pad2(target.getHours())}:${pad2(target.getMinutes())}`;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();

  if (startOfTarget === startOfToday) {
    return `今天 ${hhmm}`;
  }
  if (startOfTarget === startOfYesterday) {
    return `昨天 ${hhmm}`;
  }

  return `${pad2(target.getMonth() + 1)}-${pad2(target.getDate())} ${hhmm}`;
}

export const ORDER_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  PENDING_AUDIT: { label: "待审核", color: "bg-amber-50 text-amber-600 border-amber-200" },
  PENDING_CONFIRM: { label: "待确认", color: "bg-sky-50 text-sky-600 border-sky-200" },
  PENDING_SHIP: { label: "待发货", color: "bg-blue-50 text-blue-600 border-blue-200" },
  PARTIAL_SHIPPED: { label: "部分发货", color: "bg-indigo-50 text-indigo-600 border-indigo-200" },
  COMPLETED: { label: "已完成", color: "bg-emerald-50 text-emerald-600 border-emerald-200" },
  CLOSED: { label: "已关闭", color: "bg-slate-100 text-slate-500 border-slate-200" },
};

export const PRODUCT_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ON_SALE: { label: "上架中", color: "bg-emerald-50 text-emerald-600 border-emerald-200" },
  OFF_SALE: { label: "已下架", color: "bg-slate-100 text-slate-600 border-slate-200" },
  VIOLATION: { label: "违规下架", color: "bg-rose-50 text-rose-600 border-rose-200" },
  PENDING_AUDIT: { label: "审核中", color: "bg-amber-50 text-amber-600 border-amber-200" },
  AUDIT_FAILED: { label: "审核失败", color: "bg-red-50 text-red-600 border-red-200" },
  AUDIT_PASSED: { label: "审核通过", color: "bg-blue-50 text-blue-600 border-blue-200" },
};

export const AFTER_SALE_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  PENDING: { label: "待审核", color: "bg-amber-50 text-amber-600 border-amber-200" },
  COMPLETED: { label: "已完成退款", color: "bg-emerald-50 text-emerald-600 border-emerald-200" },
  REJECTED: { label: "审核未通过", color: "bg-rose-50 text-rose-600 border-rose-200" },
};

export const PO_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  PENDING_AUDIT: { label: "待审批", color: "bg-amber-50 text-amber-600 border-amber-200" },
  PENDING_ORDER: { label: "待下单", color: "bg-sky-50 text-sky-600 border-sky-200" },
  PURCHASING: { label: "采购中", color: "bg-blue-50 text-blue-600 border-blue-200" },
  ARRIVED: { label: "已到货", color: "bg-emerald-50 text-emerald-600 border-emerald-200" },
  COMPLETED: { label: "已完成", color: "bg-slate-100 text-slate-600 border-slate-200" },
  CLOSED: { label: "已关闭", color: "bg-slate-100 text-slate-600 border-slate-200" },
};
