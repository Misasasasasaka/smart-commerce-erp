"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Truck,
  X,
  XCircle,
  AlertCircle,
  Clock,
  RotateCcw,
} from "lucide-react";
import { formatCurrency, formatDateTime, ORDER_STATUS_LABEL } from "@/lib/format";
import { useAccessibleDialog } from "@/hooks/useAccessibleDialog";
import {
  BATCH_ACTION_META,
  type BatchActionStatus,
  type BatchResultState,
  evaluateBatchPreflight,
  normalizeBatchPatchResponse,
  OrderBatchResultModal,
} from "@/components/admin/OrderBatchResultModal";

interface OrderItemRow {
  id: string;
  productId: string;
  productName: string;
  spec: string;
  unitPrice: number;
  quantity: number;
  product?: { skuCode: string; imageEmoji: string; warehouse: string; stock?: number };
}

interface AfterSaleBrief {
  id: string;
  refundNo: string;
  refundAmount: number;
  refundType: string;
  reason: string;
  status: string;
  createdAt: string;
}

interface OrderRow {
  id: string;
  orderNo: string;
  customerName: string;
  region: string;
  channel: string;
  paymentMethod: string;
  totalAmount: number;
  status: string;
  salesRep: string;
  shippingAddr: string;
  carrier: string | null;
  trackingNo: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItemRow[];
  afterSales: AfterSaleBrief[];
}

interface TimelineStep {
  key: string;
  label: string;
  completed: boolean;
  current: boolean;
  time?: string;
  description?: string;
}

interface ActivityLogRow {
  id: string;
  title: string;
  detail: string;
  timeLabel: string;
  createdAt: string;
}

interface StockLedgerRow {
  id: string;
  ledgerNo: string;
  skuCode: string;
  productName: string;
  changeType: string;
  delta: number;
  balanceAfter: number;
  refNo: string;
  operator: string;
  createdAt: string;
}

interface OrderDetailPayload {
  order: OrderRow;
  timeline: TimelineStep[];
  logs: ActivityLogRow[];
  stockLedgers?: StockLedgerRow[];
}

const TABS = [
  { key: "ALL", label: "全部" },
  { key: "PENDING_AUDIT", label: "待审核" },
  { key: "PENDING_CONFIRM", label: "待确认" },
  { key: "PENDING_SHIP", label: "待发货" },
  { key: "PARTIAL_SHIPPED", label: "部分发货" },
  { key: "COMPLETED", label: "已完成" },
  { key: "CLOSED", label: "已关闭" },
];

const DARK_SAFE_ORDER_BADGE: Record<string, string> = {
  PENDING_AUDIT:
    "bg-amber-50 text-amber-700 border-amber-200 [html.dark_&]:bg-amber-950/50 [html.dark_&]:text-amber-300 [html.dark_&]:border-amber-800/60",
  PENDING_CONFIRM:
    "bg-sky-50 text-sky-700 border-sky-200 [html.dark_&]:bg-sky-950/50 [html.dark_&]:text-sky-300 [html.dark_&]:border-sky-800/60",
  PENDING_SHIP:
    "bg-blue-50 text-blue-700 border-blue-200 [html.dark_&]:bg-blue-950/50 [html.dark_&]:text-blue-300 [html.dark_&]:border-blue-800/60",
  PARTIAL_SHIPPED:
    "bg-indigo-50 text-indigo-700 border-indigo-200 [html.dark_&]:bg-indigo-950/50 [html.dark_&]:text-indigo-300 [html.dark_&]:border-indigo-800/60",
  COMPLETED:
    "bg-emerald-50 text-emerald-700 border-emerald-200 [html.dark_&]:bg-emerald-950/50 [html.dark_&]:text-emerald-300 [html.dark_&]:border-emerald-800/60",
  CLOSED:
    "bg-slate-100 text-slate-600 border-slate-200 [html.dark_&]:bg-slate-800/70 [html.dark_&]:text-slate-300 [html.dark_&]:border-slate-700",
};

const AFTER_SALE_BADGE: Record<string, { label: string; cls: string }> = {
  PENDING: {
    label: "待审核",
    cls: "bg-amber-50 text-amber-700 border-amber-200 [html.dark_&]:bg-amber-950/50 [html.dark_&]:text-amber-300 [html.dark_&]:border-amber-800/60",
  },
  COMPLETED: {
    label: "已退款",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200 [html.dark_&]:bg-emerald-950/50 [html.dark_&]:text-emerald-300 [html.dark_&]:border-emerald-800/60",
  },
  REJECTED: {
    label: "已驳回",
    cls: "bg-rose-50 text-rose-700 border-rose-200 [html.dark_&]:bg-rose-950/50 [html.dark_&]:text-rose-300 [html.dark_&]:border-rose-800/60",
  },
};

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [summary, setSummary] = useState({
    totalAmount: 0,
    totalCount: 0,
    shippedAmount: 0,
    unshippedAmount: 0,
  });
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [regions, setRegions] = useState<Array<{ region: string; amount: number }>>([]);
  const [channels, setChannels] = useState<string[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<string[]>([]);

  const [status, setStatus] = useState("ALL");
  const [channel, setChannel] = useState("ALL");
  const [paymentMethod, setPaymentMethod] = useState("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeBatchAction, setActiveBatchAction] = useState<BatchActionStatus | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [batchResult, setBatchResult] = useState<BatchResultState | null>(null);

  const submittingRef = useRef(false);
  const batchMutationPendingRef = useRef(false);
  const loadRequestTokenRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const fallbackFocusRef = useRef<HTMLButtonElement>(null);
  const focusRestoreRafRef = useRef<number | null>(null);
  const batchResultOpenRef = useRef(false);
  const detailOpenRef = useRef(false);

  // 详情抽屉状态（按 orderId + requestToken 绑定，切换时立即清空旧 detail 并禁用操作）
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<OrderDetailPayload | null>(null);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [shipCarrier, setShipCarrier] = useState("顺丰速运");
  const [shipTrackingNo, setShipTrackingNo] = useState("");
  const activeOrderIdRef = useRef<string | null>(null);
  const detailRequestTokenRef = useRef<number>(0);

  const restoreFocusIfLost = useCallback(() => {
    if (typeof window === "undefined") return;
    if (focusRestoreRafRef.current !== null) {
      window.cancelAnimationFrame(focusRestoreRafRef.current);
    }
    focusRestoreRafRef.current = window.requestAnimationFrame(() => {
      focusRestoreRafRef.current = null;
      // 若另一层对话框已处于打开状态，绝不覆盖其内部焦点
      if (batchResultOpenRef.current || detailOpenRef.current) {
        return;
      }
      const active = document.activeElement;
      const focusLost =
        !active ||
        active === document.body ||
        active === document.documentElement ||
        !(active instanceof HTMLElement) ||
        !active.isConnected;
      if (focusLost) {
        const target = fallbackFocusRef.current;
        if (target && target.isConnected && !target.disabled) {
          target.focus();
        }
      }
    });
  }, []);

  const closeDetail = useCallback(() => {
    detailOpenRef.current = false;
    detailRequestTokenRef.current += 1;
    activeOrderIdRef.current = null;
    setActiveOrderId(null);
    setDetailOpen(false);
    setDetailLoading(false);
    setDetail(null);
  }, []);

  const closeBatchResultModal = useCallback(() => {
    batchResultOpenRef.current = false;
    setBatchResult(null);
  }, []);

  const detailDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: detailOpen,
    canClose: !submitting,
    onClose: closeDetail,
  });

  const anyDialogOpen = Boolean(batchResult) || detailOpen;
  const wasAnyDialogOpenRef = useRef(false);

  useEffect(() => {
    batchResultOpenRef.current = Boolean(batchResult);
    detailOpenRef.current = detailOpen;

    if (wasAnyDialogOpenRef.current && !anyDialogOpen) {
      restoreFocusIfLost();
    }
    wasAnyDialogOpenRef.current = anyDialogOpen;
  }, [anyDialogOpen, batchResult, detailOpen, restoreFocusIfLost]);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setFeedback({ type, text });
    toastTimerRef.current = setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      if (focusRestoreRafRef.current !== null) {
        window.cancelAnimationFrame(focusRestoreRafRef.current);
        focusRestoreRafRef.current = null;
      }
    };
  }, []);

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (status !== "ALL") params.set("status", status);
    if (channel !== "ALL") params.set("channel", channel);
    if (paymentMethod !== "ALL") params.set("paymentMethod", paymentMethod);
    if (q) params.set("q", q);
    return params.toString();
  }, [status, channel, paymentMethod, q]);

  const load = useCallback(async () => {
    const requestToken = ++loadRequestTokenRef.current;
    setLoading(true);
    setLoadError(null);
    setSelectedIds([]);
    try {
      const qs = buildQueryString();
      const res = await fetch(`/api/orders${qs ? `?${qs}` : ""}`);
      let data: Record<string, unknown> | null = null;
      try {
        const parsed = await res.json();
        if (parsed && typeof parsed === "object") {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        data = null;
      }
      if (loadRequestTokenRef.current !== requestToken) {
        return;
      }
      if (!res.ok) {
        const msg =
          (typeof data?.error === "string" && data.error.trim()) ||
          (res.status === 401
            ? "登录已失效，请重新登录"
            : res.status === 403
            ? "无权限查看订单列表"
            : "加载订单失败");
        setLoadError(msg);
        showToast("error", msg);
        return;
      }
      const nextOrders = Array.isArray(data?.orders) ? (data.orders as OrderRow[]) : [];
      const nextSummary =
        data?.summary && typeof data.summary === "object"
          ? (data.summary as {
              totalAmount: number;
              totalCount: number;
              shippedAmount: number;
              unshippedAmount: number;
            })
          : { totalAmount: 0, totalCount: 0, shippedAmount: 0, unshippedAmount: 0 };
      const nextCounts =
        data?.counts && typeof data.counts === "object"
          ? (data.counts as Record<string, number>)
          : {};
      const nextRegions = Array.isArray(data?.regionRanking)
        ? (data.regionRanking as Array<{ region: string; amount: number }>)
        : [];
      const nextFilters =
        data?.filters && typeof data.filters === "object"
          ? (data.filters as { channels?: string[]; paymentMethods?: string[] })
          : {};

      setOrders(nextOrders);
      setSummary(nextSummary);
      setCounts(nextCounts);
      setRegions(nextRegions);
      setChannels(Array.isArray(nextFilters.channels) ? nextFilters.channels : []);
      setPaymentMethods(
        Array.isArray(nextFilters.paymentMethods) ? nextFilters.paymentMethods : []
      );
      setSelectedIds([]);
    } catch {
      if (loadRequestTokenRef.current !== requestToken) {
        return;
      }
      setLoadError("网络异常，无法加载订单数据");
      showToast("error", "网络异常，无法加载订单数据");
    } finally {
      if (loadRequestTokenRef.current === requestToken) {
        setLoading(false);
      }
    }
  }, [buildQueryString, showToast]);

  const latestLoadRef = useRef(load);
  latestLoadRef.current = load;

  useEffect(() => {
    load();
  }, [load]);

  // 仅保留当前列表中可见且存在的订单选择，杜绝 Tab/筛选/刷新切换后的过期 selection
  const visibleSelectedOrders = useMemo(() => {
    if (selectedIds.length === 0 || orders.length === 0) return [];
    const idSet = new Set(selectedIds);
    return orders.filter((o) => idSet.has(o.id));
  }, [orders, selectedIds]);

  const visibleSelectedIds = useMemo(
    () => visibleSelectedOrders.map((o) => o.id),
    [visibleSelectedOrders]
  );

  const visibleSelectedIdSet = useMemo(
    () => new Set(visibleSelectedIds),
    [visibleSelectedIds]
  );

  useEffect(() => {
    if (!selectAllCheckboxRef.current) return;
    selectAllCheckboxRef.current.indeterminate =
      visibleSelectedIds.length > 0 && visibleSelectedIds.length < orders.length;
  }, [visibleSelectedIds.length, orders.length]);

  const batchPreflight = useMemo(
    () => ({
      PENDING_SHIP: evaluateBatchPreflight(visibleSelectedOrders, "PENDING_SHIP"),
      COMPLETED: evaluateBatchPreflight(visibleSelectedOrders, "COMPLETED"),
      CLOSED: evaluateBatchPreflight(visibleSelectedOrders, "CLOSED"),
    }),
    [visibleSelectedOrders]
  );

  const hasAnyBatchExecutable =
    batchPreflight.PENDING_SHIP.eligibleCount > 0 ||
    batchPreflight.COMPLETED.eligibleCount > 0 ||
    batchPreflight.CLOSED.eligibleCount > 0;

  const hasAnyPrefiltered =
    batchPreflight.PENDING_SHIP.prefiltered.length > 0 ||
    batchPreflight.COMPLETED.prefiltered.length > 0 ||
    batchPreflight.CLOSED.prefiltered.length > 0;

  const openBatchResultModal = useCallback(
    (nextResult: BatchResultState) => {
      batchResultOpenRef.current = true;
      closeDetail();
      setBatchResult(nextResult);
    },
    [closeDetail]
  );

  const openDetail = useCallback(
    async (orderId: string, options?: { allowDuringSubmit?: boolean }) => {
      if (batchMutationPendingRef.current) {
        return;
      }
      if (submittingRef.current && !options?.allowDuringSubmit) {
        return;
      }
      batchResultOpenRef.current = false;
      detailOpenRef.current = true;
      setBatchResult(null);
      const requestToken = ++detailRequestTokenRef.current;
      activeOrderIdRef.current = orderId;
      setActiveOrderId(orderId);
      setDetail(null);
      setDetailOpen(true);
      setDetailLoading(true);
      try {
        const res = await fetch(`/api/orders/${orderId}`);
        let data: Record<string, unknown> | null = null;
        try {
          const parsed = await res.json();
          if (parsed && typeof parsed === "object") {
            data = parsed as Record<string, unknown>;
          }
        } catch {
          data = null;
        }
        if (detailRequestTokenRef.current !== requestToken || activeOrderIdRef.current !== orderId) {
          return;
        }
        if (!res.ok || !data?.order) {
          showToast(
            "error",
            (typeof data?.error === "string" && data.error.trim()) || "加载订单详情失败"
          );
          closeDetail();
          return;
        }
        const payload = data as unknown as OrderDetailPayload;
        setDetail(payload);
        setShipCarrier(payload.order?.carrier || "顺丰速运");
        setShipTrackingNo(payload.order?.trackingNo || "");
      } catch {
        if (detailRequestTokenRef.current !== requestToken || activeOrderIdRef.current !== orderId) {
          return;
        }
        showToast("error", "加载订单详情失败");
        closeDetail();
      } finally {
        if (detailRequestTokenRef.current === requestToken) {
          setDetailLoading(false);
        }
      }
    },
    [showToast, closeDetail]
  );

  const handleInspectOrderFromBatchResult = useCallback(
    (orderId: string) => {
      void openDetail(orderId, { allowDuringSubmit: true });
    },
    [openDetail]
  );

  async function updateSingleStatus(
    id: string,
    next: string,
    extra?: { carrier?: string; trackingNo?: string; action?: string }
  ) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: next, ...extra }),
      });
      let data: Record<string, unknown> | null = null;
      try {
        const parsed = await res.json();
        if (parsed && typeof parsed === "object") {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        data = null;
      }
      if (!res.ok) {
        showToast(
          "error",
          (typeof data?.error === "string" && data.error.trim()) || "订单状态更新失败"
        );
        return;
      }
      const label = ORDER_STATUS_LABEL[next]?.label || next;
      showToast("success", `订单状态已更新为「${label}」`);
      await latestLoadRef.current();
      if (detailOpen && activeOrderIdRef.current === id) {
        await openDetail(id, { allowDuringSubmit: true });
      }
    } catch {
      showToast("error", "请求失败，请重试");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleBatchAction(next: BatchActionStatus) {
    if (submittingRef.current || visibleSelectedOrders.length === 0) return;

    const preflight = evaluateBatchPreflight(visibleSelectedOrders, next);
    const actionLabel = BATCH_ACTION_META[next].label;
    if (preflight.eligibleIds.length === 0) {
      showToast("error", preflight.disabledReason || `当前所选订单均不符合「${actionLabel}」条件`);
      return;
    }

    closeDetail();
    batchMutationPendingRef.current = true;
    submittingRef.current = true;
    setSubmitting(true);
    setActiveBatchAction(next);

    const selectedTotal = visibleSelectedOrders.length;
    const submittedCount = preflight.eligibleIds.length;
    const prefiltered = preflight.prefiltered;

    try {
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: preflight.eligibleIds, status: next }),
      });

      let rawData: Record<string, unknown> | null = null;
      try {
        const parsed = await res.json();
        if (parsed && typeof parsed === "object") {
          rawData = parsed as Record<string, unknown>;
        }
      } catch {
        rawData = null;
      }

      // PATCH 变更已完成，释放 mutation 门禁；后续 post-PATCH 列表刷新期间仍保持 submitting 锁，
      // 仅允许结果弹窗内授权的订单号跳转详情，行内详情按钮与筛选控件继续禁用。
      batchMutationPendingRef.current = false;

      if (!res.ok) {
        const serverError =
          typeof rawData?.error === "string" && rawData.error.trim()
            ? rawData.error.trim()
            : null;
        const errorMsg =
          serverError ||
          (res.status === 401
            ? "登录已失效，请重新登录后再执行批量操作"
            : res.status === 403
            ? "无权限执行该批量订单操作"
            : `${actionLabel}失败（HTTP ${res.status}）`);
        showToast("error", errorMsg);
        openBatchResultModal({
          action: next,
          actionLabel,
          selectedTotal,
          submittedCount,
          updatedCount: 0,
          updated: [],
          prefiltered,
          backendSkippedCount: 0,
          backendSkipped: [],
          requestError: errorMsg,
        });
        return;
      }

      const normalized = normalizeBatchPatchResponse(rawData);
      const ignoredCount = prefiltered.length;
      const backendSkippedCount = normalized.skippedCount;

      if (ignoredCount === 0 && backendSkippedCount === 0) {
        if (normalized.updatedCount > 0) {
          showToast("success", `${actionLabel}成功，共更新 ${normalized.updatedCount} 笔订单`);
        } else {
          const emptyMsg = `${actionLabel}未更新任何订单，请刷新后核对订单状态`;
          showToast("error", emptyMsg);
          openBatchResultModal({
            action: next,
            actionLabel,
            selectedTotal,
            submittedCount,
            updatedCount: 0,
            updated: [],
            prefiltered: [],
            backendSkippedCount: 0,
            backendSkipped: [],
            requestError: null,
          });
        }
      } else {
        const summaryParts: string[] = [`成功 ${normalized.updatedCount} 笔`];
        if (ignoredCount > 0) {
          summaryParts.push(`已自动忽略 ${ignoredCount} 笔不可操作订单`);
        }
        if (backendSkippedCount > 0) {
          summaryParts.push(`后端跳过 ${backendSkippedCount} 笔`);
        }
        showToast(
          normalized.updatedCount > 0 ? "success" : "error",
          `${actionLabel}完成：${summaryParts.join("，")}`
        );
        openBatchResultModal({
          action: next,
          actionLabel,
          selectedTotal,
          submittedCount,
          updatedCount: normalized.updatedCount,
          updated: normalized.updated,
          prefiltered,
          backendSkippedCount,
          backendSkipped: normalized.skipped,
          requestError: null,
        });
      }

      await latestLoadRef.current();
    } catch {
      batchMutationPendingRef.current = false;
      const netError = "网络异常，批量操作请求失败，请检查网络后重试";
      showToast("error", netError);
      openBatchResultModal({
        action: next,
        actionLabel,
        selectedTotal,
        submittedCount,
        updatedCount: 0,
        updated: [],
        prefiltered,
        backendSkippedCount: 0,
        backendSkipped: [],
        requestError: netError,
      });
    } finally {
      batchMutationPendingRef.current = false;
      submittingRef.current = false;
      setSubmitting(false);
      setActiveBatchAction(null);
    }
  }

  function toggleSelectAll() {
    if (submittingRef.current || orders.length === 0) return;
    if (visibleSelectedIds.length === orders.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(orders.map((o) => o.id));
    }
  }

  function toggleSelectOne(id: string) {
    if (submittingRef.current) return;
    setSelectedIds((prev) => {
      const currentVisible = prev.filter((item) => orders.some((o) => o.id === item));
      return currentVisible.includes(id)
        ? currentVisible.filter((x) => x !== id)
        : [...currentVisible, id];
    });
  }

  function handleExportCsv() {
    const qs = buildQueryString();
    window.location.href = `/api/orders/export${qs ? `?${qs}` : ""}`;
  }

  return (
    <div className="space-y-5">
      {/* 操作反馈提示 */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-xs font-medium ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-700 [html.dark_&]:bg-emerald-950/50 [html.dark_&]:border-emerald-800/60 [html.dark_&]:text-emerald-300"
              : "bg-rose-50 border-rose-200 text-rose-700 [html.dark_&]:bg-rose-950/50 [html.dark_&]:border-rose-800/60 [html.dark_&]:text-rose-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 顶部销售汇总 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">有效订单总金额</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {formatCurrency(summary.totalAmount)}
          </div>
          <div className="text-xs text-emerald-600 [html.dark_&]:text-emerald-400 mt-1">不含已关闭取消订单</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">累计订单数量</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {summary.totalCount} 单
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            待审 {counts.PENDING_AUDIT ?? 0} · 待发 {counts.PENDING_SHIP ?? 0}
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">已出库履约金额</div>
          <div className="text-xl font-bold text-[#409eff] mt-1">
            {formatCurrency(summary.shippedAmount)}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">已完成与部分发货合计</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">待发货/待审核金额</div>
          <div className="text-xl font-bold text-amber-600 [html.dark_&]:text-amber-400 mt-1">
            {formatCurrency(summary.unshippedAmount)}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">需及时审核并安排出库</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 区域销售排名 */}
        <div className="saas-card p-5 lg:col-span-3">
          <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)] mb-4">
            区域有效销售排名
          </h3>
          {regions.length === 0 ? (
            <div className="text-xs text-[var(--el-text-color-secondary)] py-6 text-center">
              暂无区域统计数据
            </div>
          ) : (
            <div className="space-y-3">
              {regions.map((r, idx) => (
                <div key={r.region} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-5 h-5 rounded text-xs font-bold flex items-center justify-center ${
                        idx === 0
                          ? "bg-rose-500 text-white"
                          : idx === 1
                          ? "bg-[#409eff] text-white"
                          : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)]"
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-[var(--el-text-color-regular)]">{r.region}</span>
                  </div>
                  <span className="font-semibold text-[var(--el-text-color-primary)]">
                    {formatCurrency(r.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 销售订单列表 */}
        <div className="saas-card p-5 lg:col-span-9 space-y-4">
          {/* 标题与导出/刷新 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">销售订单列表</h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff] transition"
              >
                <Download className="w-3.5 h-3.5" />
                导出 CSV
              </button>
              <button
                ref={fallbackFocusRef}
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (submittingRef.current) return;
                  void load();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff] transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                刷新
              </button>
            </div>
          </div>

          {/* 多条件筛选栏 */}
          <div className="flex flex-wrap items-center gap-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (submittingRef.current) return;
                setSelectedIds([]);
                setQ(searchInput.trim());
              }}
              className="flex items-center gap-1.5 flex-1 min-w-[200px]"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchInput}
                  disabled={submitting}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="搜索订单号 / 客户名 / 物流单号..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff] disabled:opacity-50"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-3 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:bg-[#1677ff] transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                搜索
              </button>
              {(q || channel !== "ALL" || paymentMethod !== "ALL" || status !== "ALL") && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (submittingRef.current) return;
                    setSelectedIds([]);
                    setSearchInput("");
                    setQ("");
                    setChannel("ALL");
                    setPaymentMethod("ALL");
                    setStatus("ALL");
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-secondary)] hover:text-[var(--el-text-color-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  重置
                </button>
              )}
            </form>

            <select
              value={channel}
              disabled={submitting}
              onChange={(e) => {
                if (submittingRef.current) return;
                setSelectedIds([]);
                setChannel(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <option value="ALL">全部渠道</option>
              {channels.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={paymentMethod}
              disabled={submitting}
              onChange={(e) => {
                if (submittingRef.current) return;
                setSelectedIds([]);
                setPaymentMethod(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <option value="ALL">全部支付方式</option>
              {paymentMethods.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          {/* 状态 Tab */}
          <div className="flex flex-wrap gap-1.5">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (submittingRef.current) return;
                  setSelectedIds([]);
                  setStatus(t.key);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition disabled:opacity-50 disabled:cursor-not-allowed ${
                  status === t.key
                    ? "bg-[#409eff] text-white border-[#409eff]"
                    : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-transparent hover:border-[#409eff]"
                }`}
              >
                {t.label} ({counts[t.key] ?? 0})
              </button>
            ))}
          </div>

          {/* 批量操作条（实时预检计数 + 不可执行置灰提示） */}
          {visibleSelectedOrders.length > 0 && (
            <div className="space-y-2 px-3.5 py-2.5 rounded-lg bg-[var(--el-color-primary-light-9)] border border-[var(--el-color-primary-light-5)] text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-medium text-[#409eff]">
                    已选中 {visibleSelectedOrders.length} 笔订单
                  </span>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setSelectedIds([])}
                    className="text-[11px] text-[var(--el-text-color-secondary)] hover:text-[#409eff] underline disabled:opacity-40"
                  >
                    清空选择
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      {
                        action: "PENDING_SHIP" as const,
                        cls: "bg-[#409eff] text-white hover:bg-[#1677ff]",
                      },
                      {
                        action: "COMPLETED" as const,
                        cls: "bg-emerald-600 text-white hover:bg-emerald-700",
                      },
                      {
                        action: "CLOSED" as const,
                        cls: "bg-rose-500 text-white hover:bg-rose-600",
                      },
                    ] as const
                  ).map(({ action, cls }) => {
                    const pref = batchPreflight[action];
                    const isDisabled = submitting || pref.eligibleCount === 0;
                    const isRunning = submitting && activeBatchAction === action;
                    const titleText =
                      pref.disabledReason ??
                      (pref.prefiltered.length > 0
                        ? `将仅提交 ${pref.eligibleCount} 笔符合条件的订单，自动忽略 ${pref.prefiltered.length} 笔不可操作订单`
                        : `将提交 ${pref.eligibleCount} 笔订单执行${BATCH_ACTION_META[action].label}`);
                    return (
                      <button
                        key={action}
                        type="button"
                        disabled={isDisabled}
                        title={titleText}
                        onClick={() => handleBatchAction(action)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-medium transition disabled:opacity-45 disabled:cursor-not-allowed ${cls}`}
                      >
                        {isRunning && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>
                          {isRunning
                            ? "处理中..."
                            : `${BATCH_ACTION_META[action].label} (${pref.eligibleCount})`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {!hasAnyBatchExecutable ? (
                <div className="text-[11px] text-amber-700 [html.dark_&]:text-amber-300">
                  当前所选 {visibleSelectedOrders.length} 笔订单均无可执行批量动作（仅待审核/待确认可审核，待发货/部分发货且无待审售后与全额退款可发货，未发货且无待审售后可关闭）。
                </div>
              ) : hasAnyPrefiltered ? (
                <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                  智能预检：括号内为当前可提交数量，点击后将自动忽略不可操作订单并在结果弹窗展示完整跳过明细；最终业务校验以后端为准。
                </div>
              ) : null}
            </div>
          )}

          {/* 数据表格 */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                <tr>
                  <th className="p-2.5 w-8">
                    <input
                      ref={selectAllCheckboxRef}
                      type="checkbox"
                      disabled={loading || submitting || orders.length === 0}
                      checked={orders.length > 0 && visibleSelectedIds.length === orders.length}
                      onChange={toggleSelectAll}
                      aria-label="全选订单"
                    />
                  </th>
                  <th className="p-2.5">订单号</th>
                  <th className="p-2.5">客户名称</th>
                  <th className="p-2.5">渠道 / 支付</th>
                  <th className="p-2.5">订单金额</th>
                  <th className="p-2.5">状态</th>
                  <th className="p-2.5">下单时间</th>
                  <th className="p-2.5">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--el-border-color-light)]">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                      正在加载订单数据...
                    </td>
                  </tr>
                ) : loadError && orders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center space-y-2">
                      <div className="text-rose-600 [html.dark_&]:text-rose-400">{loadError}</div>
                      <button
                        type="button"
                        onClick={load}
                        className="px-3 py-1 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff]"
                      >
                        重新加载
                      </button>
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                      暂无符合条件的销售订单
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => {
                    const st = ORDER_STATUS_LABEL[o.status] || { label: o.status, color: "" };
                    const badgeCls =
                      DARK_SAFE_ORDER_BADGE[o.status] ||
                      "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)]";
                    const hasRefund = o.afterSales && o.afterSales.length > 0;
                    return (
                      <tr
                        key={o.id}
                        className="hover:bg-[var(--el-fill-color-light)]/70 transition-colors"
                      >
                        <td className="p-2.5">
                          <input
                            type="checkbox"
                            disabled={submitting}
                            checked={visibleSelectedIdSet.has(o.id)}
                            onChange={() => toggleSelectOne(o.id)}
                            aria-label={`选择订单 ${o.orderNo}`}
                          />
                        </td>
                        <td className="p-2.5">
                          <button
                            type="button"
                            disabled={submitting}
                            title={submitting ? "批量操作执行中，请稍候" : undefined}
                            onClick={() => openDetail(o.id)}
                            className="font-mono text-[#409eff] hover:underline text-left disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {o.orderNo}
                          </button>
                          {hasRefund && (
                            <div className="text-[11px] text-amber-600 [html.dark_&]:text-amber-400 mt-0.5">
                              含 {o.afterSales.length} 条售后
                            </div>
                          )}
                        </td>
                        <td className="p-2.5">
                          <div className="font-medium text-[var(--el-text-color-primary)]">
                            {o.customerName}
                          </div>
                          <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                            {o.region}
                          </div>
                        </td>
                        <td className="p-2.5 text-[var(--el-text-color-regular)]">
                          <div>{o.channel}</div>
                          <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                            {o.paymentMethod}
                          </div>
                        </td>
                        <td className="p-2.5 font-semibold text-[var(--el-text-color-primary)]">
                          {formatCurrency(o.totalAmount)}
                        </td>
                        <td className="p-2.5">
                          <span className={`px-2 py-0.5 rounded border inline-block ${badgeCls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="p-2.5 text-[var(--el-text-color-secondary)] whitespace-nowrap">
                          {formatDateTime(o.createdAt)}
                        </td>
                        <td className="p-2.5 whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            disabled={submitting}
                            title={submitting ? "批量操作执行中，请稍候" : undefined}
                            onClick={() => openDetail(o.id)}
                            className="inline-flex items-center gap-0.5 text-[#409eff] hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            详情
                          </button>
                          {(o.status === "PENDING_AUDIT" || o.status === "PENDING_CONFIRM") && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => updateSingleStatus(o.id, "PENDING_SHIP")}
                              className="text-[#409eff] hover:underline disabled:opacity-50"
                            >
                              审核通过
                            </button>
                          )}
                          {(o.status === "PENDING_SHIP" || o.status === "PARTIAL_SHIPPED") && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => updateSingleStatus(o.id, "COMPLETED")}
                              className="text-emerald-600 [html.dark_&]:text-emerald-400 hover:underline disabled:opacity-50"
                            >
                              标记发货
                            </button>
                          )}
                          {(o.status === "PENDING_AUDIT" ||
                            o.status === "PENDING_CONFIRM" ||
                            o.status === "PENDING_SHIP") && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => updateSingleStatus(o.id, "CLOSED")}
                              className="text-rose-500 hover:underline disabled:opacity-50"
                            >
                              关闭
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 批量操作完整结果与跳过明细弹窗（需手动关闭，不自动消失） */}
      <OrderBatchResultModal
        result={batchResult}
        onClose={closeBatchResultModal}
        onInspectOrder={handleInspectOrderFromBatchResult}
      />

      {/* 订单详情抽屉 */}
      {detailOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[1px]"
          onClick={() => !submitting && closeDetail()}
        >
          <div
            ref={detailDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="订单详情"
            className="w-full max-w-2xl h-full bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] border-l border-[var(--el-border-color-light)] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[var(--el-border-color-light)] flex items-center justify-between">
              <div>
                <div className="text-sm font-bold flex items-center gap-2">
                  订单详情
                  {detail?.order && (
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded border ${
                        DARK_SAFE_ORDER_BADGE[detail.order.status] || ""
                      }`}
                    >
                      {ORDER_STATUS_LABEL[detail.order.status]?.label || detail.order.status}
                    </span>
                  )}
                </div>
                {detail?.order && (
                  <div className="text-xs font-mono text-[var(--el-text-color-secondary)] mt-0.5">
                    {detail.order.orderNo} · 下单于 {formatDateTime(detail.order.createdAt)}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="关闭订单详情抽屉"
                disabled={submitting}
                onClick={() => !submitting && closeDetail()}
                className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {detailLoading || !detail ? (
                <div className="py-16 text-center text-[var(--el-text-color-secondary)]">
                  正在加载订单详情...
                </div>
              ) : (
                <>
                  {/* 收货地址与物流 */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] space-y-1.5">
                      <div className="font-semibold flex items-center gap-1.5 text-[var(--el-text-color-primary)]">
                        <MapPin className="w-3.5 h-3.5 text-[#409eff]" />
                        客户与收货信息
                      </div>
                      <div className="text-[var(--el-text-color-regular)]">
                        客户：{detail.order.customerName}（{detail.order.region}）
                      </div>
                      <div className="text-[var(--el-text-color-secondary)]">
                        地址：{detail.order.shippingAddr}
                      </div>
                      <div className="text-[var(--el-text-color-secondary)]">
                        渠道：{detail.order.channel} · 支付：{detail.order.paymentMethod}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] space-y-1.5">
                      <div className="font-semibold flex items-center gap-1.5 text-[var(--el-text-color-primary)]">
                        <Truck className="w-3.5 h-3.5 text-emerald-500" />
                        物流履约信息
                      </div>
                      <div className="text-[var(--el-text-color-regular)]">
                        承运商：{detail.order.carrier || "暂未发货"}
                      </div>
                      <div className="text-[var(--el-text-color-secondary)] font-mono">
                        运单号：{detail.order.trackingNo || "—"}
                      </div>
                      <div className="text-[var(--el-text-color-secondary)]">
                        负责人：{detail.order.salesRep}
                      </div>
                    </div>
                  </div>

                  {/* 已完成无运单号仅补录物流（不扣减库存） */}
                  {detail.order.status === "COMPLETED" && !detail.order.trackingNo && (
                    <div className="p-3.5 rounded-xl border border-[var(--el-color-primary-light-5)] bg-[var(--el-color-primary-light-9)] space-y-2.5">
                      <div className="font-semibold text-[#409eff]">
                        补录物流单号（已完成订单仅补录运单，不重复扣库存）
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={shipCarrier}
                          onChange={(e) => setShipCarrier(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)]"
                        >
                          <option value="顺丰速运">顺丰速运</option>
                          <option value="京东物流">京东物流</option>
                          <option value="中通快递">中通快递</option>
                          <option value="圆通速递">圆通速递</option>
                        </select>
                        <input
                          value={shipTrackingNo}
                          onChange={(e) => setShipTrackingNo(e.target.value)}
                          placeholder="输入物流单号（留空将自动生成）"
                          className="px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)]"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          updateSingleStatus(detail.order.id, "COMPLETED", {
                            action: "BACKFILL_TRACKING",
                            carrier: shipCarrier,
                            trackingNo: shipTrackingNo,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#409eff] text-white font-medium hover:bg-[#1677ff] disabled:opacity-50"
                      >
                        仅补录物流单号
                      </button>
                    </div>
                  )}

                  {/* 快速发货表单（待发货/部分发货可见） */}
                  {(detail.order.status === "PENDING_SHIP" ||
                    detail.order.status === "PARTIAL_SHIPPED") && (
                    <div className="p-3.5 rounded-xl border border-[var(--el-color-primary-light-5)] bg-[var(--el-color-primary-light-9)] space-y-2.5">
                      <div className="font-semibold text-[#409eff]">快速标记发货</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={shipCarrier}
                          onChange={(e) => setShipCarrier(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)]"
                        >
                          <option value="顺丰速运">顺丰速运</option>
                          <option value="京东物流">京东物流</option>
                          <option value="中通快递">中通快递</option>
                          <option value="圆通速递">圆通速递</option>
                        </select>
                        <input
                          value={shipTrackingNo}
                          onChange={(e) => setShipTrackingNo(e.target.value)}
                          placeholder="物流单号（留空将自动生成）"
                          className="px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)]"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            updateSingleStatus(detail.order.id, "COMPLETED", {
                              carrier: shipCarrier,
                              trackingNo: shipTrackingNo,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-50"
                        >
                          确认全部发货
                        </button>
                        {detail.order.status === "PENDING_SHIP" && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              updateSingleStatus(detail.order.id, "PARTIAL_SHIPPED", {
                                carrier: shipCarrier,
                                trackingNo: shipTrackingNo,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#409eff] text-white font-medium hover:bg-[#1677ff] disabled:opacity-50"
                          >
                            标记部分发货
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 商品明细 */}
                  <div className="space-y-2">
                    <div className="font-semibold flex items-center gap-1.5 text-[var(--el-text-color-primary)]">
                      <Package className="w-3.5 h-3.5 text-[#409eff]" />
                      商品明细（{detail.order.items.length} 项）
                    </div>
                    <div className="rounded-xl border border-[var(--el-border-color-light)] overflow-x-auto">
                      <table className="w-full min-w-[440px] text-left">
                        <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                          <tr>
                            <th className="p-2.5">商品</th>
                            <th className="p-2.5">规格</th>
                            <th className="p-2.5">单价</th>
                            <th className="p-2.5">数量</th>
                            <th className="p-2.5 text-right">小计</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--el-border-color-light)]">
                          {detail.order.items.map((it) => (
                            <tr key={it.id}>
                              <td className="p-2.5 font-medium">
                                <div>
                                  {it.product?.imageEmoji ? `${it.product.imageEmoji} ` : ""}
                                  {it.productName}
                                </div>
                                {it.product?.skuCode && (
                                  <div className="text-[11px] font-mono text-[var(--el-text-color-secondary)]">
                                    {it.product.skuCode}
                                  </div>
                                )}
                              </td>
                              <td className="p-2.5 text-[var(--el-text-color-secondary)]">
                                {it.spec}
                              </td>
                              <td className="p-2.5">{formatCurrency(it.unitPrice)}</td>
                              <td className="p-2.5">× {it.quantity}</td>
                              <td className="p-2.5 text-right font-semibold">
                                {formatCurrency(it.unitPrice * it.quantity)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="px-3 py-2.5 bg-[var(--el-fill-color-light)] flex justify-end items-center gap-2 border-t border-[var(--el-border-color-light)]">
                        <span className="text-[var(--el-text-color-secondary)]">订单实付总额：</span>
                        <span className="text-base font-bold text-[#409eff]">
                          {formatCurrency(detail.order.totalAmount)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 关联售后单 */}
                  <div className="space-y-2">
                    <div className="font-semibold flex items-center gap-1.5 text-[var(--el-text-color-primary)]">
                      <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
                      关联售后单（{detail.order.afterSales.length}）
                    </div>
                    {detail.order.afterSales.length === 0 ? (
                      <div className="p-3 rounded-xl border border-[var(--el-border-color-light)] text-[var(--el-text-color-secondary)]">
                        该订单暂无关联售后记录
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {detail.order.afterSales.map((a) => {
                          const ab = AFTER_SALE_BADGE[a.status] || { label: a.status, cls: "" };
                          return (
                            <div
                              key={a.id}
                              className="p-3 rounded-xl border border-[var(--el-border-color-light)] flex flex-wrap items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-mono font-semibold text-[var(--el-text-color-primary)]">
                                  {a.refundNo}
                                  <span className="ml-2 font-sans text-[11px] font-normal text-[var(--el-text-color-secondary)]">
                                    {a.refundType === "RETURN_REFUND" ? "退货退款" : "仅退款"}
                                  </span>
                                </div>
                                <div className="text-[var(--el-text-color-secondary)] mt-0.5">
                                  原因：{a.reason}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-rose-500">
                                  {formatCurrency(a.refundAmount)}
                                </span>
                                <span className={`px-2 py-0.5 rounded border ${ab.cls}`}>
                                  {ab.label}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 状态流转时间线 */}
                  <div className="space-y-2">
                    <div className="font-semibold flex items-center gap-1.5 text-[var(--el-text-color-primary)]">
                      <Clock className="w-3.5 h-3.5 text-[#409eff]" />
                      状态流转时间线
                    </div>
                    <div className="p-4 rounded-xl border border-[var(--el-border-color-light)] space-y-3">
                      {detail.timeline.map((step, i) => (
                        <div key={step.key} className="flex gap-3">
                          <div className="flex flex-col items-center">
                            <span
                              className={`w-2.5 h-2.5 rounded-full mt-1 ${
                                step.key === "CLOSED"
                                  ? "bg-rose-500"
                                  : step.completed || step.current
                                  ? "bg-[#409eff]"
                                  : "bg-[var(--el-border-color-light)]"
                              }`}
                            />
                            {i < detail.timeline.length - 1 && (
                              <span className="w-px flex-1 bg-[var(--el-border-color-light)] my-1" />
                            )}
                          </div>
                          <div className="pb-2">
                            <div className="font-semibold text-[var(--el-text-color-primary)] flex items-center gap-2">
                              {step.label}
                              {step.current && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--el-color-primary-light-9)] text-[#409eff]">
                                  当前节点
                                </span>
                              )}
                            </div>
                            {step.description && (
                              <div className="text-[var(--el-text-color-secondary)] mt-0.5">
                                {step.description}
                              </div>
                            )}
                            {step.time && (
                              <div className="text-[11px] text-[var(--el-text-color-secondary)] mt-0.5">
                                {formatDateTime(step.time)}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 关联库存流水 */}
                  {detail.stockLedgers && detail.stockLedgers.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-semibold text-[var(--el-text-color-primary)]">
                        关联库存流水（{detail.stockLedgers.length}）
                      </div>
                      <div className="space-y-1.5">
                        {detail.stockLedgers.map((sl) => (
                          <div
                            key={sl.id}
                            className="p-2.5 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <span className="font-mono font-medium text-[var(--el-text-color-primary)]">
                                {sl.ledgerNo}
                              </span>
                              <span className="ml-2 text-[var(--el-text-color-secondary)]">
                                {sl.productName}（{sl.operator}）
                              </span>
                            </div>
                            <div className="font-mono">
                              <span
                                className={
                                  sl.delta >= 0
                                    ? "text-emerald-600 [html.dark_&]:text-emerald-400 font-semibold"
                                    : "text-rose-600 [html.dark_&]:text-rose-400 font-semibold"
                                }
                              >
                                {sl.delta >= 0 ? `+${sl.delta}` : sl.delta}
                              </span>
                              <span className="ml-2 text-[var(--el-text-color-secondary)]">
                                结余 {sl.balanceAfter}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 业务动态日志 */}
                  {detail.logs.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-semibold text-[var(--el-text-color-primary)]">
                        关联操作日志
                      </div>
                      <div className="space-y-1.5">
                        {detail.logs.map((log) => (
                          <div
                            key={log.id}
                            className="p-2.5 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-[var(--el-text-color-primary)]">
                                {log.title}
                              </span>
                              <span className="text-[11px] text-[var(--el-text-color-secondary)]">
                                {formatDateTime(log.createdAt)}
                              </span>
                            </div>
                            <div className="text-[var(--el-text-color-secondary)] mt-0.5">
                              {log.detail}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Drawer Footer（当前请求订单加载完成前严禁渲染/触发变更按钮） */}
            {!detailLoading && detail?.order && detail.order.id === activeOrderId && (
              <div className="px-5 py-3.5 border-t border-[var(--el-border-color-light)] flex flex-wrap items-center justify-end gap-2">
                {(detail.order.status === "PENDING_AUDIT" ||
                  detail.order.status === "PENDING_CONFIRM") && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => updateSingleStatus(detail.order.id, "PENDING_SHIP")}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:bg-[#1677ff] disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    审核通过
                  </button>
                )}
                {(detail.order.status === "PENDING_AUDIT" ||
                  detail.order.status === "PENDING_CONFIRM" ||
                  detail.order.status === "PENDING_SHIP") && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => updateSingleStatus(detail.order.id, "CLOSED")}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg border border-rose-300 [html.dark_&]:border-rose-800 text-rose-600 [html.dark_&]:text-rose-400 text-xs font-medium hover:bg-rose-50 [html.dark_&]:hover:bg-rose-950/40 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    取消关闭订单
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => !submitting && closeDetail()}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  关闭抽屉
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
