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
  CLOSED: { label: "已关闭", color: "bg-slate-100 text-slate-500 border-slate-200" },
};
