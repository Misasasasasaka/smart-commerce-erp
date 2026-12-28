"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Package,
  Search,
  Send,
  Truck,
  X,
} from "lucide-react";
import { formatCurrency, formatDateTime, ORDER_STATUS_LABEL } from "@/lib/format";

interface ShipmentOrder {
  id: string;
  orderNo: string;
  customerName: string;
  region: string;
  channel: string;
  shippingAddr: string;
  totalAmount: number;
  status: string;
  carrier: string | null;
  trackingNo: string | null;
  createdAt: string;
  updatedAt: string;
  fullRefunded: boolean;
  allItemsRefunded?: boolean;
  hasPendingAfterSale: boolean;
  hasAmbiguousAfterSale?: boolean;
  hasPartialCompletedRefund?: boolean;
  totalOrderedQty?: number;
  totalRefundedQty?: number;
  totalEffectiveQty?: number;
  isShipped: boolean;
  isMissingTracking: boolean;
  isPendingShip: boolean;
  isBlocked: boolean;
  deductionEvidence: "LEDGER_CONFIRMED" | "LEGACY_CHECKOUT_EVIDENCE" | "UNVERIFIED_MISSING_LEDGER";
  items: Array<{
    id: string;
    productName: string;
    spec: string;
    unitPrice: number;
    quantity: number;
    orderedQty?: number;
    refundedQty?: number;
    effectiveQty?: number;
    product?: {
      skuCode: string;
      warehouse: string;
    };
  }>;
}

interface ShipmentSummary {
  totalCount: number;
  pendingShipCount: number;
  missingTrackingCount: number;
  shippedCount: number;
  pendingAuditCount: number;
  blockedCount: number;
}

const CARRIERS = ["顺丰速运", "京东物流", "中通快递", "圆通速递", "韵达快递"];

const ORDER_BADGE_CLASS: Record<string, string> = {
  PENDING_AUDIT: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  PENDING_CONFIRM: "bg-sky-500/15 text-sky-500 border-sky-500/30",
  PENDING_SHIP: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  PARTIAL_SHIPPED: "bg-indigo-500/15 text-indigo-500 border-indigo-500/30",
  COMPLETED: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  CLOSED: "bg-slate-500/15 text-slate-500 border-slate-500/30",
};

export default function AdminShipmentsPage() {
  const [orders, setOrders] = useState<ShipmentOrder[]>([]);
  const [summary, setSummary] = useState<ShipmentSummary>({
    totalCount: 0,
    pendingShipCount: 0,
    missingTrackingCount: 0,
    shippedCount: 0,
    pendingAuditCount: 0,
    blockedCount: 0,
  });

  const [statusTab, setStatusTab] = useState("ALL");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  // 批量发货/补录运单
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchCarrier, setBatchCarrier] = useState("顺丰速运");
  const [batchSubmitting, setBatchSubmitting] = useState(false);

  // 单笔发货 / 补录运单弹窗
  const [shippingOrder, setShippingOrder] = useState<ShipmentOrder | null>(null);
  const [carrier, setCarrier] = useState("顺丰速运");
  const [trackingNo, setTrackingNo] = useState("");
  const [reconciliationDecision, setReconciliationDecision] = useState<"" | "DEDUCT_NOW" | "ALREADY_DEDUCTED">("");
  const [shipSubmitting, setShipSubmitting] = useState(false);
  const [shipError, setShipError] = useState<string | null>(null);

  // 物流单详情抽屉
  const [detailOrder, setDetailOrder] = useState<ShipmentOrder | null>(null);

  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusTab !== "ALL") params.set("status", statusTab);
      if (query.trim()) params.set("q", query.trim());

      const res = await fetch(`/api/warehouse/shipments?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "加载发货列表失败");
        return;
      }
      const nextItems: ShipmentOrder[] = data.items || [];
      setOrders(nextItems);
      if (data.summary) setSummary(data.summary);
      setSelectedIds((prev) =>
        prev.filter((id) =>
          nextItems.some(
            (o) =>
              o.id === id &&
              (o.isMissingTracking ||
                (o.isPendingShip && o.deductionEvidence !== "UNVERIFIED_MISSING_LEDGER"))
          )
        )
      );
      setDetailOrder((prev) => (prev ? nextItems.find((o) => o.id === prev.id) || prev : null));
    } catch {
      showToast("error", "网络异常，无法加载发货列表");
    } finally {
      setLoading(false);
    }
  }, [statusTab, query, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 150);
    return () => clearTimeout(timer);
  }, [load]);

  const actionableOrders = orders.filter(
    (o) =>
      o.isMissingTracking ||
      (o.isPendingShip && o.deductionEvidence !== "UNVERIFIED_MISSING_LEDGER")
  );
  const allActionableSelected =
    actionableOrders.length > 0 && actionableOrders.every((o) => selectedIds.includes(o.id));

  function toggleSelectAll() {
    if (allActionableSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(actionableOrders.map((o) => o.id));
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSingleShip(e: React.FormEvent) {
    e.preventDefault();
    if (!shippingOrder) return;
    setShipError(null);
    setShipSubmitting(true);
    try {
      const res = await fetch("/api/warehouse/shipments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: shippingOrder.id,
          carrier,
          trackingNo: trackingNo.trim() || undefined,
          reconciliationDecision: reconciliationDecision || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setShipError(data.error || "操作失败");
        return;
      }
      const modeHint =
        data.mode === "BACKFILL_TRACKING"
          ? "已补录运单（历史已完成订单未重复扣库存）"
          : data.mode === "SHIPPED_REUSED_ORDER_DEDUCT"
            ? "已确认发货（复用 ORDER_DEDUCT 预扣，未重复扣库存）"
            : data.mode === "SHIPPED_REUSED_LEGACY_DEDUCT"
              ? "已确认发货（识别旧版商城下单已扣库存，未二次扣减）"
              : data.mode === "SHIPPED_MANUAL_CONFIRMED_DEDUCTED"
                ? "已确认发货（人工核对历史已扣库存，仅写运单）"
                : "已出库发货并同步记录出库流水";
      showToast(
        "success",
        `订单 ${shippingOrder.orderNo} ${modeHint}（${data.item.carrier} ${data.item.trackingNo}）`
      );
      setShippingOrder(null);
      setTrackingNo("");
      await load();
    } catch {
      setShipError("网络异常，请稍后重试");
    } finally {
      setShipSubmitting(false);
    }
  }

  async function handleBatchShip() {
    if (selectedIds.length === 0) return;
    setBatchSubmitting(true);
    try {
      const res = await fetch("/api/warehouse/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderIds: selectedIds,
          carrier: batchCarrier,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "批量发货失败");
        return;
      }
      const skipMsg = data.skipped?.length ? `，跳过 ${data.skipped.length} 笔` : "";
      showToast(
        "success",
        `已批量处理 ${data.shippedCount} 笔 ${batchCarrier} 运单${skipMsg}`
      );
      setSelectedIds([]);
      await load();
    } catch {
      showToast("error", "网络异常，批量发货失败");
    } finally {
      setBatchSubmitting(false);
    }
  }

  const tabs = [
    { key: "ALL", label: "全部订单", count: summary.totalCount },
    { key: "PENDING_SHIP", label: "待发货", count: summary.pendingShipCount },
    { key: "MISSING_TRACKING", label: "待补录运单", count: summary.missingTrackingCount },
    { key: "SHIPPED", label: "已录运单", count: summary.shippedCount },
    { key: "PENDING_AUDIT", label: "待审核", count: summary.pendingAuditCount },
    { key: "BLOCKED", label: "已关闭/退款", count: summary.blockedCount },
  ];

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`flex items-center justify-between gap-2 px-4 py-2.5 rounded-lg border text-xs font-medium ${
            toast.type === "success"
              ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
              : "bg-rose-500/15 text-rose-500 border-rose-500/30"
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {toast.text}
          </span>
          <button type="button" onClick={() => setToast(null)} aria-label="关闭提示">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI 行 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">待发货订单</div>
          <div className="text-xl font-bold text-[#409eff] mt-1">{summary.pendingShipCount} 单</div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            支持批量一键生成运单出库
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">已完成待补录运单</div>
          <div className="text-xl font-bold text-amber-500 mt-1">
            {summary.missingTrackingCount} 单
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            支持补录物流信息，不重复扣库存
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">已录入运单</div>
          <div className="text-xl font-bold text-emerald-500 mt-1">{summary.shippedCount} 单</div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            总订单 {summary.totalCount} 单
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">禁发拦截（待审/关闭/退款）</div>
          <div className="text-xl font-bold text-rose-500 mt-1">
            {summary.pendingAuditCount + summary.blockedCount} 单
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            待审核 {summary.pendingAuditCount} · 关闭/退款 {summary.blockedCount}
          </div>
        </div>
      </div>

      {/* 主表格卡片 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#409eff] shrink-0" />
            <div>
              <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">
                发货与物流单管理
              </h2>
              <p className="text-xs text-[var(--el-text-color-secondary)]">
                复用已扣减订单流水防重扣、支持已完成订单补录运单、严格拦截已关闭与全额退款订单
              </p>
            </div>
          </div>

          {/* 批量发货工具栏 */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={batchCarrier}
              onChange={(e) => setBatchCarrier(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
            >
              {CARRIERS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={selectedIds.length === 0 || batchSubmitting}
              onClick={handleBatchShip}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-50 text-white text-xs font-medium transition"
            >
              <Send className="w-3.5 h-3.5" />
              {batchSubmitting
                ? "处理中..."
                : `批量一键生成运单${selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}`}
            </button>
          </div>
        </div>

        {/* 状态 Tab + 搜索 */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {tabs.map((t) => {
              const active = statusTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setStatusTab(t.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    active
                      ? "bg-[#409eff] text-white border-[#409eff]"
                      : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-[#409eff]"
                  }`}
                >
                  {t.label} ({t.count})
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜订单号 / 客户 / 运单号 / 地址..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
              <tr>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="全选可操作订单"
                    checked={allActionableSelected}
                    disabled={actionableOrders.length === 0}
                    onChange={toggleSelectAll}
                    className="accent-[#409eff]"
                  />
                </th>
                <th className="p-3">订单编号</th>
                <th className="p-3">收货客户</th>
                <th className="p-3">商品明细</th>
                <th className="p-3">收货地址</th>
                <th className="p-3">承运商 / 运单号</th>
                <th className="p-3">状态</th>
                <th className="p-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--el-border-color-light)]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    正在加载发货单...
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    当前筛选条件下暂无订单
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const st = ORDER_STATUS_LABEL[o.status] || { label: o.status, color: "" };
                  const badgeCls =
                    ORDER_BADGE_CLASS[o.status] ||
                    "bg-slate-500/15 text-slate-500 border-slate-500/30";
                  const canAction = o.isMissingTracking || (o.isPendingShip && o.deductionEvidence !== "UNVERIFIED_MISSING_LEDGER");

                  return (
                    <tr key={o.id} className="hover:bg-[var(--el-fill-color-light)] transition">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          disabled={!canAction}
                          checked={selectedIds.includes(o.id)}
                          onChange={() => toggleSelectOne(o.id)}
                          aria-label={`选择订单 ${o.orderNo}`}
                          className="accent-[#409eff] disabled:opacity-30"
                        />
                      </td>
                      <td className="p-3 font-mono text-[#409eff] whitespace-nowrap">{o.orderNo}</td>
                      <td className="p-3 font-medium text-[var(--el-text-color-primary)]">
                        <div>{o.customerName}</div>
                        <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                          {formatCurrency(o.totalAmount)} · {o.region}
                        </div>
                      </td>
                      <td className="p-3 text-[var(--el-text-color-regular)] space-y-0.5">
                        {o.items.map((i) => {
                          const eff = i.effectiveQty ?? i.quantity;
                          const ref = i.refundedQty ?? 0;
                          if (eff === 0 && ref > 0) {
                            return (
                              <div key={i.id} className="text-[11px] text-[var(--el-text-color-secondary)] line-through">
                                {i.productName} ×{i.quantity}（已退×{ref}·不发）
                              </div>
                            );
                          }
                          if (ref > 0) {
                            return (
                              <div key={i.id}>
                                <span className="font-medium text-[var(--el-text-color-primary)]">
                                  {i.productName} 实发×{eff}
                                </span>
                                <span className="ml-1 text-[11px] text-amber-500">
                                  （原{i.quantity}/已退{ref}）
                                </span>
                              </div>
                            );
                          }
                          return (
                            <div key={i.id}>
                              {i.productName} ×{eff}
                            </div>
                          );
                        })}
                      </td>
                      <td className="p-3 text-[var(--el-text-color-secondary)] max-w-xs truncate">
                        {o.shippingAddr}
                      </td>
                      <td className="p-3 font-mono">
                        {o.trackingNo ? (
                          <div>
                            <span className="text-[var(--el-text-color-primary)]">{o.carrier}</span>
                            <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                              {o.trackingNo}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[var(--el-text-color-secondary)]">
                            {o.isMissingTracking ? "已完成·缺运单" : "未录入运单"}
                          </span>
                        )}
                      </td>
                      <td className="p-3 whitespace-nowrap space-y-1">
                        <div>
                          <span className={`px-2 py-0.5 rounded border ${badgeCls}`}>
                            {st.label}
                          </span>
                        </div>
                        {(o.fullRefunded || o.allItemsRefunded) && (
                          <div className="text-[10px] text-rose-500">已全额/全量退款</div>
                        )}
                        {!o.fullRefunded && o.hasPendingAfterSale && (
                          <div className="text-[10px] text-rose-500 font-medium">待审售后·暂禁发货</div>
                        )}
                        {!o.fullRefunded && o.hasAmbiguousAfterSale && (
                          <div className="text-[10px] text-rose-500 font-medium">旧售后缺绑定·拦截</div>
                        )}
                        {o.hasPartialCompletedRefund && (
                          <div className="text-[10px] text-sky-500 font-medium">
                            部分退款·发剩余 {o.totalEffectiveQty ?? 0} 件
                          </div>
                        )}
                        {o.isPendingShip && o.deductionEvidence === "LEDGER_CONFIRMED" && (
                          <div className="text-[10px] text-emerald-500">已写预扣流水</div>
                        )}
                        {o.isPendingShip && o.deductionEvidence === "LEGACY_CHECKOUT_EVIDENCE" && (
                          <div className="text-[10px] text-sky-500">旧商城下单已预扣</div>
                        )}
                        {o.isPendingShip && o.deductionEvidence === "UNVERIFIED_MISSING_LEDGER" && (
                          <div className="text-[10px] text-amber-500 font-medium">缺预扣流水·需人工核对</div>
                        )}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap space-x-2">
                        {o.isPendingShip && (
                          <button
                            type="button"
                            onClick={() => {
                              setDetailOrder(null);
                              setShippingOrder(o);
                              setCarrier("顺丰速运");
                              setTrackingNo("");
                              setReconciliationDecision("");
                              setShipError(null);
                            }}
                            className="text-[#409eff] font-medium hover:underline"
                          >
                            录入运单发货
                          </button>
                        )}
                        {o.isMissingTracking && (
                          <button
                            type="button"
                            onClick={() => {
                              setDetailOrder(null);
                              setShippingOrder(o);
                              setCarrier("顺丰速运");
                              setTrackingNo("");
                              setReconciliationDecision("");
                              setShipError(null);
                            }}
                            className="text-amber-500 font-medium hover:underline"
                          >
                            补录运单
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailOrder(o)}
                          className="inline-flex items-center gap-1 text-[var(--el-text-color-regular)] hover:text-[#409eff]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {o.isShipped ? "物流详情" : "详情"}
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

      {/* 单笔发货 / 补录运单弹窗 */}
      {shippingOrder && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSingleShip}
            className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                {shippingOrder.isMissingTracking ? "历史已完成订单补录运单" : "录入物流单并确认发货"}
              </h3>
              <button
                type="button"
                onClick={() => setShippingOrder(null)}
                className="text-[var(--el-text-color-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {shippingOrder.isMissingTracking && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-500 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  该订单状态已为「已完成」但缺少运单号。本次操作仅补录承运商与快递单号，不会重复扣减库存或写入负流水。
                </span>
              </div>
            )}

            {shippingOrder.isPendingShip &&
              shippingOrder.deductionEvidence === "UNVERIFIED_MISSING_LEDGER" && (
                <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-xs space-y-2">
                  <div className="flex items-start gap-2 text-amber-500 font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      该订单缺少逐 SKU 的 ORDER_DEDUCT 预扣流水，且无旧版商城下单扣减证据。为防止重复扣减或漏扣，请人工核对后选择处理方式：
                    </span>
                  </div>
                  <div className="space-y-1.5 pl-6">
                    <label className="flex items-start gap-2 cursor-pointer text-[var(--el-text-color-primary)]">
                      <input
                        type="radio"
                        name="reconciliationDecision"
                        value="DEDUCT_NOW"
                        checked={reconciliationDecision === "DEDUCT_NOW"}
                        onChange={() => setReconciliationDecision("DEDUCT_NOW")}
                        className="mt-0.5"
                      />
                      <span>确认下单未扣库存 → 本次发货扣减库存并写入 OUTBOUND 流水</span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer text-[var(--el-text-color-primary)]">
                      <input
                        type="radio"
                        name="reconciliationDecision"
                        value="ALREADY_DEDUCTED"
                        checked={reconciliationDecision === "ALREADY_DEDUCTED"}
                        onChange={() => setReconciliationDecision("ALREADY_DEDUCTED")}
                        className="mt-0.5"
                      />
                      <span>确认历史已扣库存 → 仅发货写运单，不重复扣减库存</span>
                    </label>
                  </div>
                </div>
              )}

            <div className="p-3 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">订单编号</span>
                <span className="font-mono font-semibold text-[#409eff]">
                  {shippingOrder.orderNo}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">收货客户</span>
                <span className="text-[var(--el-text-color-primary)]">
                  {shippingOrder.customerName}
                </span>
              </div>
              <div className="text-[var(--el-text-color-secondary)] truncate">
                收货地址：{shippingOrder.shippingAddr}
              </div>
              {shippingOrder.hasPartialCompletedRefund && (
                <div className="pt-1.5 mt-1.5 border-t border-[var(--el-border-color-light)] space-y-0.5">
                  <div className="text-sky-500 font-medium">
                    本次仅发剩余有效商品（共 {shippingOrder.totalEffectiveQty ?? 0} 件，已剔除退款 {shippingOrder.totalRefundedQty ?? 0} 件）：
                  </div>
                  {shippingOrder.items
                    .filter((it) => (it.effectiveQty ?? it.quantity) > 0)
                    .map((it) => (
                      <div key={it.id} className="text-[var(--el-text-color-primary)]">
                        · {it.productName} × {it.effectiveQty ?? it.quantity}
                      </div>
                    ))}
                </div>
              )}
            </div>

            {shipError && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs">
                {shipError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">物流承运商</label>
                <select
                  value={carrier}
                  onChange={(e) => setCarrier(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                >
                  {CARRIERS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                  快递运单号（留空则按承运商规则自动生成）
                </label>
                <input
                  placeholder="例如：SF14892038123"
                  value={trackingNo}
                  onChange={(e) => setTrackingNo(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShippingOrder(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={
                  shipSubmitting ||
                  (shippingOrder.isPendingShip &&
                    shippingOrder.deductionEvidence === "UNVERIFIED_MISSING_LEDGER" &&
                    !reconciliationDecision)
                }
                className="px-4 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-60 text-white text-xs font-medium"
              >
                {shipSubmitting
                  ? "提交中..."
                  : shippingOrder.isMissingTracking
                    ? "确认补录运单"
                    : "确认发货"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 物流单详情抽屉 */}
      {detailOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex justify-end"
          onClick={() => setDetailOrder(null)}
        >
          <div
            className="w-full max-w-lg h-full bg-[var(--el-bg-color)] border-l border-[var(--el-border-color-light)] p-6 overflow-y-auto space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                  物流单详情
                </h3>
                <p className="text-xs font-mono text-[#409eff] mt-0.5">{detailOrder.orderNo}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">承运商</span>
                <span className="font-semibold text-[var(--el-text-color-primary)]">
                  {detailOrder.carrier || "尚未分配"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">运单号</span>
                <span className="font-mono text-[#409eff]">
                  {detailOrder.trackingNo || "待生成"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">收货客户</span>
                <span className="text-[var(--el-text-color-primary)]">
                  {detailOrder.customerName}（{detailOrder.region}）
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[var(--el-text-color-secondary)] shrink-0">收货地址</span>
                <span className="text-right text-[var(--el-text-color-regular)]">
                  {detailOrder.shippingAddr}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">订单金额</span>
                <span className="font-semibold text-[var(--el-text-color-primary)]">
                  {formatCurrency(detailOrder.totalAmount)}
                </span>
              </div>
            </div>

            {/* 出库商品清单 */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--el-text-color-primary)]">
                <Package className="w-4 h-4 text-[#409eff]" />
                出库商品清单（有效 {detailOrder.items.filter((it) => (it.effectiveQty ?? it.quantity) > 0).length} / 原订 {detailOrder.items.length}）
              </div>
              {detailOrder.items.map((item) => {
                const eff = item.effectiveQty ?? item.quantity;
                const ref = item.refundedQty ?? 0;
                const fullyRefundedItem = eff === 0 && ref > 0;
                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] flex items-center justify-between text-xs ${
                      fullyRefundedItem ? "opacity-60" : ""
                    }`}
                  >
                    <div>
                      <div
                        className={`font-medium text-[var(--el-text-color-primary)] ${
                          fullyRefundedItem ? "line-through" : ""
                        }`}
                      >
                        {item.productName}
                      </div>
                      <div className="text-[11px] text-[var(--el-text-color-secondary)] mt-0.5">
                        规格：{item.spec}
                        {item.product?.skuCode ? ` · SKU: ${item.product.skuCode}` : ""}
                        {item.product?.warehouse ? ` · ${item.product.warehouse}` : ""}
                      </div>
                      {ref > 0 && (
                        <div className="text-[11px] text-amber-500 mt-0.5">
                          原订 {item.quantity} · 已退 {ref} · {fullyRefundedItem ? "已全退不发货" : `实发 ${eff}`}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-[var(--el-text-color-primary)]">
                        {fullyRefundedItem ? "不发货" : `实发 × ${eff}`}
                      </div>
                      <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                        {formatCurrency(item.unitPrice)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 履约节点 */}
            <div className="space-y-2.5">
              <div className="text-sm font-semibold text-[var(--el-text-color-primary)]">
                履约节点追踪
              </div>
              <div className="space-y-3 pl-3 border-l-2 border-[var(--el-border-color-light)] text-xs">
                <div>
                  <div className="font-medium text-[var(--el-text-color-primary)]">
                    订单创建（{detailOrder.channel}）
                  </div>
                  <div className="text-[var(--el-text-color-secondary)]">
                    {formatDateTime(detailOrder.createdAt)}
                  </div>
                </div>
                {detailOrder.trackingNo ? (
                  <div>
                    <div className="font-medium text-emerald-500">
                      已录入物流 · {detailOrder.carrier}（{detailOrder.trackingNo}）
                    </div>
                    <div className="text-[var(--el-text-color-secondary)]">
                      {formatDateTime(detailOrder.updatedAt)}
                    </div>
                  </div>
                ) : detailOrder.isMissingTracking ? (
                  <div>
                    <div className="font-medium text-amber-500">已完成待补录运单</div>
                    <div className="text-[var(--el-text-color-secondary)]">
                      可点击「补录运单」回填物流单号（不重复扣库存）
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="font-medium text-[var(--el-text-color-secondary)]">
                      当前状态：{ORDER_STATUS_LABEL[detailOrder.status]?.label || detailOrder.status}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
