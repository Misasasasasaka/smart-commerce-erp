"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  PackageCheck,
  RefreshCw,
  Search,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { AFTER_SALE_STATUS_LABEL, formatCurrency, formatDateTime, ORDER_STATUS_LABEL } from "@/lib/format";

interface AfterSaleRow {
  id: string;
  refundNo: string;
  productName: string;
  spec: string;
  quantity: number;
  refundAmount: number;
  refundType: string;
  refundChannel: string;
  reason: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  order: {
    id: string;
    orderNo: string;
    status: string;
    totalAmount: number;
    channel: string;
    paymentMethod: string;
  };
  user: {
    id: string;
    nickname: string;
    username: string;
    region: string;
  };
}

const DARK_SAFE_AFTERSALE_BADGE: Record<string, string> = {
  PENDING:
    "bg-amber-50 text-amber-700 border-amber-200 [html.dark_&]:bg-amber-950/50 [html.dark_&]:text-amber-300 [html.dark_&]:border-amber-800/60",
  COMPLETED:
    "bg-emerald-50 text-emerald-700 border-emerald-200 [html.dark_&]:bg-emerald-950/50 [html.dark_&]:text-emerald-300 [html.dark_&]:border-emerald-800/60",
  REJECTED:
    "bg-rose-50 text-rose-700 border-rose-200 [html.dark_&]:bg-rose-950/50 [html.dark_&]:text-rose-300 [html.dark_&]:border-rose-800/60",
};

export default function AdminAfterSalesPage() {
  const [items, setItems] = useState<AfterSaleRow[]>([]);
  const [summary, setSummary] = useState({ totalCount: 0, totalAmount: 0, refundedAmount: 0 });
  const [counts, setCounts] = useState<Record<string, number>>({});

  const [status, setStatus] = useState("ALL");
  const [refundType, setRefundType] = useState("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loadedFilterKey, setLoadedFilterKey] = useState<string | null>(null);

  // 审核详情弹窗（AI 建议按 refundId + requestToken 严格绑定，切换或关闭后丢弃旧异步响应）
  const [activeItem, setActiveItem] = useState<AfterSaleRow | null>(null);
  const [auditNote, setAuditNote] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAdviceByRefundId, setAiAdviceByRefundId] = useState<Record<string, string>>({});
  const activeRefundIdRef = useRef<string | null>(null);
  const aiAdviceTokenRef = useRef<number>(0);

  // 防止筛选切换/慢 GET 乱序覆盖，以及单条/批量审核同步重入
  const loadRequestIdRef = useRef<number>(0);
  const loadAbortControllerRef = useRef<AbortController | null>(null);
  const loadingRef = useRef<boolean>(true);
  const submittingRef = useRef<boolean>(false);
  const activeFilterKey = `${status}|${refundType}|${q}`;
  const activeFilterKeyRef = useRef<string>(activeFilterKey);
  const prevFilterKeyRef = useRef<string>(activeFilterKey);
  const loadedFilterKeyRef = useRef<string | null>(null);
  const itemsRef = useRef<AfterSaleRow[]>([]);
  const latestLoadRef = useRef<() => Promise<void>>(async () => {});

  const closeModal = useCallback(() => {
    aiAdviceTokenRef.current += 1;
    activeRefundIdRef.current = null;
    setActiveItem(null);
    setAiLoading(false);
  }, []);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const load = useCallback(async () => {
    loadAbortControllerRef.current?.abort();
    const controller = new AbortController();
    loadAbortControllerRef.current = controller;
    const reqId = ++loadRequestIdRef.current;
    const requestFilterKey = `${status}|${refundType}|${q}`;

    loadingRef.current = true;
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (status !== "ALL") params.set("status", status);
      if (refundType !== "ALL") params.set("refundType", refundType);
      if (q) params.set("q", q);
      const res = await fetch(
        `/api/after-sales${params.toString() ? `?${params.toString()}` : ""}`,
        { cache: "no-store", signal: controller.signal }
      );
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted || reqId !== loadRequestIdRef.current) return;
      if (!res.ok) {
        const msg = data.error || "加载售后列表失败";
        loadedFilterKeyRef.current = null;
        itemsRef.current = [];
        setLoadedFilterKey(null);
        setItems([]);
        setSelectedIds([]);
        setLoadError(msg);
        showToast("error", msg);
        return;
      }
      const nextItems: AfterSaleRow[] = data.items || [];
      loadedFilterKeyRef.current = requestFilterKey;
      itemsRef.current = nextItems;
      setLoadedFilterKey(requestFilterKey);
      setItems(nextItems);
      setSelectedIds((prev) =>
        activeFilterKeyRef.current === requestFilterKey
          ? prev.filter((id) => nextItems.some((row) => row.id === id && row.status === "PENDING"))
          : []
      );
      setSummary(data.summary || { totalCount: 0, totalAmount: 0, refundedAmount: 0 });
      setCounts(data.counts || {});
    } catch {
      if (controller.signal.aborted || reqId !== loadRequestIdRef.current) return;
      loadedFilterKeyRef.current = null;
      itemsRef.current = [];
      setLoadedFilterKey(null);
      setItems([]);
      setSelectedIds([]);
      setLoadError("网络异常，无法加载售后数据");
      showToast("error", "网络异常，无法加载售后数据");
    } finally {
      if (reqId === loadRequestIdRef.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [status, refundType, q, showToast]);

  latestLoadRef.current = load;
  activeFilterKeyRef.current = activeFilterKey;

  useEffect(() => {
    if (prevFilterKeyRef.current !== activeFilterKey) {
      prevFilterKeyRef.current = activeFilterKey;
      setSelectedIds([]);
    }
    load();
    return () => {
      loadAbortControllerRef.current?.abort();
    };
  }, [activeFilterKey, load]);

  function openModal(item: AfterSaleRow) {
    aiAdviceTokenRef.current += 1;
    activeRefundIdRef.current = item.id;
    setActiveItem(item);
    setAuditNote("");
    setAiLoading(false);
  }

  const isQueryReady = !loading && !loadError && loadedFilterKey === activeFilterKey;
  const isQueryReadySync = () =>
    !loadingRef.current && loadedFilterKeyRef.current === activeFilterKeyRef.current;

  async function handleAudit(id: string, nextStatus: "COMPLETED" | "REJECTED", note?: string) {
    if (
      submittingRef.current ||
      !isQueryReadySync() ||
      !itemsRef.current.some((row) => row.id === id && row.status === "PENDING")
    ) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch("/api/after-sales", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: nextStatus, auditNote: note }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "售后审核失败");
        return;
      }

      if (nextStatus === "COMPLETED") {
        const restockedList = Array.isArray(data.restockedItems) && data.restockedItems.length > 0
          ? data.restockedItems
          : data.restocked
          ? [data.restocked]
          : [];
        const restockTip =
          restockedList.length > 0
            ? `，已自动回补库存：${restockedList
                .map((r: { productName: string; quantity: number; balanceAfter: number }) => `${r.productName} +${r.quantity}（结余 ${r.balanceAfter}）`)
                .join("、")}`
            : "";
        showToast("success", `已同意退款${restockTip}`);
      } else {
        showToast("success", "已驳回该售后申请");
      }

      setSelectedIds((prev) => prev.filter((itemId) => itemId !== id));
      window.dispatchEvent(new CustomEvent("after-sales-updated"));
      closeModal();
      await latestLoadRef.current();
    } catch {
      showToast("error", "网络异常，审核请求未完成");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const pendingItems = items.filter((item) => item.status === "PENDING");
  const selectedPendingIds = selectedIds.filter((id) =>
    pendingItems.some((item) => item.id === id)
  );
  const allPendingSelected =
    pendingItems.length > 0 && selectedPendingIds.length === pendingItems.length;

  function toggleSelectAllPending() {
    if (!isQueryReadySync() || submitting || submittingRef.current) return;
    if (allPendingSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingItems.map((item) => item.id));
    }
  }

  function toggleSelectItem(id: string) {
    if (!isQueryReadySync() || submitting || submittingRef.current) return;
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  }

  async function handleBatchAudit(nextStatus: "COMPLETED" | "REJECTED") {
    if (
      !isQueryReadySync() ||
      submitting ||
      submittingRef.current ||
      selectedPendingIds.length === 0
    ) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    const targetIds = [...selectedPendingIds];
    const succeededIds: string[] = [];
    const failedItems: Array<{ id: string; error: string }> = [];

    try {
      for (const id of targetIds) {
        try {
          const res = await fetch("/api/after-sales", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, status: nextStatus }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            failedItems.push({ id, error: data.error || "售后审核失败" });
            continue;
          }
          succeededIds.push(id);
        } catch {
          failedItems.push({ id, error: "网络异常，审核请求未完成" });
        }
      }

      if (succeededIds.length > 0) {
        setSelectedIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
        if (activeRefundIdRef.current && succeededIds.includes(activeRefundIdRef.current)) {
          closeModal();
        }
        window.dispatchEvent(new CustomEvent("after-sales-updated"));
        await latestLoadRef.current();
      }

      if (succeededIds.length > 0 && failedItems.length === 0) {
        showToast(
          "success",
          nextStatus === "COMPLETED"
            ? `已批量同意 ${succeededIds.length} 条售后退款`
            : `已批量驳回 ${succeededIds.length} 条售后申请`
        );
      } else if (succeededIds.length > 0 && failedItems.length > 0) {
        showToast(
          "error",
          `批量审核部分成功：成功 ${succeededIds.length} 条，失败 ${failedItems.length} 条（${failedItems[0].error}）`
        );
      } else if (failedItems.length > 0) {
        showToast(
          "error",
          `批量审核失败（${failedItems.length} 条）：${failedItems[0].error}`
        );
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function requestAiAdvice(item: AfterSaleRow) {
    const targetRefundId = item.id;
    const requestToken = ++aiAdviceTokenRef.current;
    activeRefundIdRef.current = targetRefundId;
    setAiLoading(true);
    setAiAdviceByRefundId((prev) => {
      const next = { ...prev };
      delete next[targetRefundId];
      return next;
    });

    const isStillCurrent = () =>
      aiAdviceTokenRef.current === requestToken &&
      activeRefundIdRef.current === targetRefundId;

    try {
      const prompt = `请针对售后退款单 ${item.refundNo}（订单号 ${item.order.orderNo}，商品 ${item.productName} ${item.spec} × ${item.quantity}，退款金额 ¥${item.refundAmount}，类型：${
        item.refundType === "RETURN_REFUND" ? "退货退款" : "仅退款"
      }，买家：${item.user.nickname}，申请原因：${item.reason}）给出简洁的售后审核建议与风险核查要点。`;
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: prompt, pageContext: "售后管理" }),
      });
      const data = await res.json();
      if (!isStillCurrent()) return;

      const replyText = !res.ok
        ? data.error || "暂时无法获取 AI 审核建议"
        : data.reply || "建议核实物流签收与商品完好度后再决定同意或驳回。";

      setAiAdviceByRefundId((prev) => ({ ...prev, [targetRefundId]: replyText }));
    } catch {
      if (!isStillCurrent()) return;
      setAiAdviceByRefundId((prev) => ({
        ...prev,
        [targetRefundId]: "AI 服务请求失败，请稍后重试。",
      }));
    } finally {
      if (aiAdviceTokenRef.current === requestToken) {
        setAiLoading(false);
      }
    }
  }

  return (
    <div className="space-y-5">
      {/* 操作反馈 */}
      {feedback && (
        <div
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
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 顶部三栏汇总 */}
      <div className="saas-card p-6 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--el-border-color-light)] text-center">
        <div className="py-2">
          <div className="text-xs text-[var(--el-text-color-secondary)]">退货/退款订单量</div>
          <div className="text-2xl font-bold text-[#409eff] mt-2">{summary.totalCount}</div>
        </div>
        <div className="py-2">
          <div className="text-xs text-[var(--el-text-color-secondary)]">售后总金额</div>
          <div className="text-2xl font-bold text-[#409eff] mt-2">
            {formatCurrency(summary.totalAmount)}
          </div>
        </div>
        <div className="py-2">
          <div className="text-xs text-[var(--el-text-color-secondary)]">已完成退款金额</div>
          <div className="text-2xl font-bold text-emerald-600 [html.dark_&]:text-emerald-400 mt-2">
            {formatCurrency(summary.refundedAmount)}
          </div>
        </div>
      </div>

      {/* 列表卡片 */}
      <div className="saas-card p-5 space-y-4">
        {/* 多维筛选 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const nextQ = searchInput.trim();
              if (nextQ !== q) {
                setSelectedIds([]);
                setQ(nextQ);
              }
            }}
            className="flex items-center gap-1.5 flex-1 min-w-[220px]"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索订单号 / 退款单号 / 商品名称 / 买家昵称..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:bg-[#1677ff] transition"
            >
              搜索
            </button>
            {(q || refundType !== "ALL" || status !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setSelectedIds([]);
                  setQ("");
                  setRefundType("ALL");
                  setStatus("ALL");
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-secondary)] hover:text-[var(--el-text-color-primary)]"
              >
                重置
              </button>
            )}
          </form>

          <select
            value={refundType}
            onChange={(e) => {
              const nextType = e.target.value;
              if (nextType !== refundType) {
                setSelectedIds([]);
                setRefundType(nextType);
              }
            }}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
          >
            <option value="ALL">全部退款类型</option>
            <option value="RETURN_REFUND">退货退款（自动回补库存）</option>
            <option value="REFUND_ONLY">仅退款</option>
          </select>

          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
        </div>

        {/* 状态 Tab */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[var(--el-text-color-secondary)] mr-1">售后状态：</span>
          {[
            { key: "ALL", label: "全部申请" },
            { key: "PENDING", label: "待审核" },
            { key: "COMPLETED", label: "已完成退款" },
            { key: "REJECTED", label: "审核未通过" },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                if (t.key !== status) {
                  setSelectedIds([]);
                  setStatus(t.key);
                }
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                status === t.key
                  ? "bg-[#409eff] text-white border-[#409eff]"
                  : "bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-[#409eff]"
              }`}
            >
              {t.label} ({counts[t.key] ?? 0})
            </button>
          ))}
        </div>

        {/* 批量审核操作栏 */}
        {isQueryReady && selectedPendingIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--el-color-primary-light-5)] bg-[var(--el-color-primary-light-9)] text-xs">
            <span className="font-medium text-[var(--el-text-color-primary)]">
              已选择 <strong className="text-[#409eff]">{selectedPendingIds.length}</strong> 条待审核售后
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!isQueryReady || submitting}
                onClick={() => handleBatchAudit("COMPLETED")}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                批量同意退款
              </button>
              <button
                type="button"
                disabled={!isQueryReady || submitting}
                onClick={() => handleBatchAudit("REJECTED")}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border border-rose-300 [html.dark_&]:border-rose-800 text-rose-600 [html.dark_&]:text-rose-400 font-medium hover:bg-rose-50 [html.dark_&]:hover:bg-rose-950/40 disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" />
                批量驳回
              </button>
              <button
                type="button"
                disabled={!isQueryReady || submitting}
                onClick={() => setSelectedIds([])}
                className="px-2.5 py-1 rounded-lg border border-[var(--el-border-color-light)] text-[var(--el-text-color-secondary)] hover:text-[var(--el-text-color-primary)] disabled:opacity-50"
              >
                取消选择
              </button>
            </div>
          </div>
        )}

        {/* 表格 */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
              <tr>
                <th className="p-3 w-9">
                  <input
                    type="checkbox"
                    aria-label="全选待审核售后单"
                    checked={allPendingSelected}
                    disabled={pendingItems.length === 0 || !isQueryReady || submitting}
                    onChange={toggleSelectAllPending}
                    className="rounded border-[var(--el-border-color-light)] accent-[#409eff] cursor-pointer disabled:cursor-not-allowed"
                  />
                </th>
                <th className="p-3">订单编号 / 退款单号</th>
                <th className="p-3">商品信息</th>
                <th className="p-3">用户昵称</th>
                <th className="p-3">退款金额</th>
                <th className="p-3">退货类型</th>
                <th className="p-3">申请原因</th>
                <th className="p-3">状态</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--el-border-color-light)]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    正在加载售后数据...
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center space-y-2">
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
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    暂无符合条件的售后申请
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const st = AFTER_SALE_STATUS_LABEL[item.status] || {
                    label: item.status,
                    color: "",
                  };
                  const badgeCls =
                    DARK_SAFE_AFTERSALE_BADGE[item.status] ||
                    "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)]";
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[var(--el-fill-color-light)]/70 transition-colors"
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`选择售后单 ${item.refundNo}`}
                          checked={selectedIds.includes(item.id)}
                          disabled={item.status !== "PENDING" || !isQueryReady || submitting}
                          onChange={() => toggleSelectItem(item.id)}
                          className="rounded border-[var(--el-border-color-light)] accent-[#409eff] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="p-3 font-mono">
                        <div className="text-[var(--el-text-color-primary)] font-medium">
                          {item.order.orderNo}
                        </div>
                        <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                          {item.refundNo}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-[var(--el-text-color-primary)]">
                          {item.productName}
                        </div>
                        <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                          {item.spec} × {item.quantity}
                        </div>
                      </td>
                      <td className="p-3 text-[var(--el-text-color-regular)]">
                        {item.user.nickname}
                      </td>
                      <td className="p-3 font-semibold text-rose-600 [html.dark_&]:text-rose-400">
                        {formatCurrency(item.refundAmount)}
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] ${
                            item.refundType === "RETURN_REFUND"
                              ? "bg-blue-50 text-blue-700 [html.dark_&]:bg-blue-950/50 [html.dark_&]:text-blue-300"
                              : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)]"
                          }`}
                        >
                          {item.refundType === "REFUND_ONLY" ? "仅退款" : "退货退款"}
                        </span>
                      </td>
                      <td className="p-3 text-[var(--el-text-color-secondary)] max-w-[200px] truncate">
                        {item.reason}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded border inline-block ${badgeCls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => openModal(item)}
                          className="text-[#409eff] font-medium hover:underline"
                        >
                          {item.status === "PENDING" ? "审核详情" : "查看详情"}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 售后审核详情弹窗 */}
      {activeItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="w-full max-w-xl rounded-2xl bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] border border-[var(--el-border-color-light)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-[var(--el-border-color-light)] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  售后审核详情
                  <span
                    className={`text-xs font-medium px-2 py-0.5 rounded border ${
                      DARK_SAFE_AFTERSALE_BADGE[activeItem.status] || ""
                    }`}
                  >
                    {AFTER_SALE_STATUS_LABEL[activeItem.status]?.label || activeItem.status}
                  </span>
                </h3>
                <div className="text-xs font-mono text-[var(--el-text-color-secondary)] mt-0.5">
                  {activeItem.refundNo} · 申请于 {formatDateTime(activeItem.createdAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-1">
                  <div className="text-[var(--el-text-color-secondary)]">关联销售订单</div>
                  <div className="font-mono font-semibold">{activeItem.order.orderNo}</div>
                  <div className="text-[var(--el-text-color-secondary)]">
                    订单状态：{ORDER_STATUS_LABEL[activeItem.order.status]?.label || activeItem.order.status}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-1">
                  <div className="text-[var(--el-text-color-secondary)]">申请退款金额</div>
                  <div className="text-lg font-bold text-rose-600 [html.dark_&]:text-rose-400">
                    {formatCurrency(activeItem.refundAmount)}
                  </div>
                  <div className="text-[var(--el-text-color-secondary)]">
                    退回渠道：{activeItem.refundChannel}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold break-words">
                    {activeItem.productName}（{activeItem.spec}）× {activeItem.quantity}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[var(--el-color-primary-light-9)] text-[#409eff]">
                    {activeItem.refundType === "RETURN_REFUND" ? "退货退款" : "仅退款"}
                  </span>
                </div>
                <div className="text-[var(--el-text-color-regular)]">
                  买家：{activeItem.user.nickname}（{activeItem.user.region}）
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)]">
                  <span className="text-[var(--el-text-color-secondary)]">退款原因：</span>
                  {activeItem.reason}
                </div>
              </div>

              {activeItem.status === "PENDING" &&
                (activeItem.refundType === "RETURN_REFUND" ||
                  ["PENDING_AUDIT", "PENDING_CONFIRM", "PENDING_SHIP"].includes(
                    activeItem.order.status
                  )) && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 [html.dark_&]:bg-emerald-950/40 [html.dark_&]:border-emerald-800/60 [html.dark_&]:text-emerald-300">
                    <PackageCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {activeItem.refundType === "RETURN_REFUND" ? (
                        <>
                          本单为<strong>退货退款</strong>，同意后系统将在事务内自动按商品回补库存并写入入库流水（StockLedger）。
                        </>
                      ) : (
                        <>
                          本单为<strong>未发货仅退款</strong>，同意后系统将在事务内自动释放下单时已扣减的库存并写入库存流水（StockLedger）；已发货仅退款不回补库存。
                        </>
                      )}
                    </span>
                  </div>
                )}

              {/* AI 审核建议 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--el-text-color-primary)]">
                    AI 辅助审核
                  </span>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => requestAiAdvice(activeItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--el-color-primary-light-9)] border border-[var(--el-color-primary-light-5)] text-[#409eff] font-medium hover:opacity-90 disabled:opacity-50"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? "animate-pulse" : ""}`} />
                    {aiLoading ? "正在生成 AI 审核建议..." : "AI 审核建议"}
                  </button>
                </div>
                {aiAdviceByRefundId[activeItem.id] && (
                  <div className="p-3 rounded-xl border border-[var(--el-color-primary-light-5)] bg-[var(--el-color-primary-light-9)] text-[var(--el-text-color-primary)] whitespace-pre-wrap leading-relaxed">
                    {aiAdviceByRefundId[activeItem.id]}
                  </div>
                )}
              </div>

              {/* 审核备注 */}
              {activeItem.status === "PENDING" && (
                <div className="space-y-1.5">
                  <label className="block font-medium text-[var(--el-text-color-regular)]">
                    审核备注（选填，将记入业务动态）
                  </label>
                  <textarea
                    rows={2}
                    value={auditNote}
                    onChange={(e) => setAuditNote(e.target.value)}
                    placeholder="填写核实情况或驳回理由..."
                    className="w-full px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
                  />
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-[var(--el-border-color-light)] flex flex-wrap items-center justify-end gap-2">
              {activeItem.status === "PENDING" ? (
                <>
                  <button
                    type="button"
                    disabled={
                      submitting ||
                      !isQueryReady ||
                      !items.some((row) => row.id === activeItem.id && row.status === "PENDING")
                    }
                    onClick={() => handleAudit(activeItem.id, "REJECTED", auditNote)}
                    className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg border border-rose-300 [html.dark_&]:border-rose-800 text-rose-600 [html.dark_&]:text-rose-400 text-xs font-medium hover:bg-rose-50 [html.dark_&]:hover:bg-rose-950/40 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    驳回申请
                  </button>
                  <button
                    type="button"
                    disabled={
                      submitting ||
                      !isQueryReady ||
                      !items.some((row) => row.id === activeItem.id && row.status === "PENDING")
                    }
                    onClick={() => handleAudit(activeItem.id, "COMPLETED", auditNote)}
                    className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    同意退款
                  </button>
                </>
              ) : (
                <span className="text-xs text-[var(--el-text-color-secondary)] mr-auto">
                  该售后单已审结，防重保护已锁定不可二次操作
                </span>
              )}
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)]"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
