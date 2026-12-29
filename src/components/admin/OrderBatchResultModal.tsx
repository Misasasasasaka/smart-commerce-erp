"use client";

import React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Filter,
  Lightbulb,
  X,
  XCircle,
} from "lucide-react";
import { ORDER_STATUS_LABEL } from "@/lib/format";
import { useAccessibleDialog } from "@/hooks/useAccessibleDialog";

export type BatchActionStatus = "PENDING_SHIP" | "COMPLETED" | "CLOSED";

export const BATCH_ACTION_META: Record<
  BatchActionStatus,
  { label: string; shortLabel: string; targetLabel: string }
> = {
  PENDING_SHIP: {
    label: "批量审核通过",
    shortLabel: "审核通过",
    targetLabel: "待发货",
  },
  COMPLETED: {
    label: "批量标记发货",
    shortLabel: "标记发货",
    targetLabel: "已完成",
  },
  CLOSED: {
    label: "批量取消关闭",
    shortLabel: "取消关闭",
    targetLabel: "已关闭",
  },
};

export interface PreflightOrderLike {
  id: string;
  orderNo: string;
  status: string;
  totalAmount: number;
  afterSales?: Array<{
    status: string;
    refundAmount?: number;
  }>;
}

export interface BatchSkippedDetail {
  id?: string;
  orderNo: string;
  reason: string;
  currentStatus?: string;
  skipCode?: string;
  suggestedAction?: string;
  /** 是否允许点击跳转订单详情（原始 orderNo 为空/空白或 skipCode===NOT_FOUND 时为 false） */
  inspectable?: boolean;
}

export interface BatchUpdatedDetail {
  id?: string;
  orderNo: string;
  status?: string;
}

export interface BatchPreflightResult {
  action: BatchActionStatus;
  eligibleIds: string[];
  eligibleCount: number;
  prefiltered: BatchSkippedDetail[];
  disabledReason: string | null;
}

export interface BatchResultState {
  action: BatchActionStatus;
  actionLabel: string;
  selectedTotal: number;
  submittedCount: number;
  updatedCount: number;
  updated: BatchUpdatedDetail[];
  prefiltered: BatchSkippedDetail[];
  backendSkippedCount: number;
  backendSkipped: BatchSkippedDetail[];
  requestError?: string | null;
}

const DARK_SAFE_STATUS_BADGE: Record<string, string> = {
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

function toCents(amount: number): number {
  return Math.round(Number(amount || 0) * 100);
}

function hasPendingAfterSale(order: PreflightOrderLike): boolean {
  return Array.isArray(order.afterSales) && order.afterSales.some((a) => a.status === "PENDING");
}

function isFullyRefundedOrder(order: PreflightOrderLike): boolean {
  const orderTotalCents = toCents(order.totalAmount);
  if (orderTotalCents <= 0) return false;
  const completedRefundCents = (order.afterSales || [])
    .filter((a) => a.status === "COMPLETED")
    .reduce((sum, a) => sum + toCents(Number(a.refundAmount || 0)), 0);
  return completedRefundCents >= orderTotalCents;
}

function getStatusLabel(status?: string): string {
  if (!status) return "未知状态";
  return ORDER_STATUS_LABEL[status]?.label || status;
}

/**
 * 基于列表可见的明确规则执行前端预检（不放宽后端规则；无法从列表可靠推断的校验如库存台账证据/部分退款明细绑定交由后端最终决定）。
 */
export function evaluateBatchPreflight(
  selectedOrders: PreflightOrderLike[],
  action: BatchActionStatus
): BatchPreflightResult {
  const eligibleIds: string[] = [];
  const prefiltered: BatchSkippedDetail[] = [];

  for (const order of selectedOrders) {
    const statusLabel = getStatusLabel(order.status);

    if (action === "PENDING_SHIP") {
      if (order.status === "PENDING_AUDIT" || order.status === "PENDING_CONFIRM") {
        eligibleIds.push(order.id);
      } else {
        const suggestedAction =
          order.status === "PENDING_SHIP" || order.status === "PARTIAL_SHIPPED"
            ? "该订单已通过审核，可直接安排发货"
            : order.status === "COMPLETED" || order.status === "CLOSED"
            ? "该订单已处于终态，无需再次审核"
            : undefined;
        prefiltered.push({
          id: order.id,
          orderNo: order.orderNo,
          currentStatus: order.status,
          skipCode: "PRECHECK_INVALID_STATUS",
          reason: `当前状态为「${statusLabel}」，仅「待审核」「待确认」订单可执行批量审核通过`,
          suggestedAction,
        });
      }
      continue;
    }

    if (action === "COMPLETED") {
      if (order.status !== "PENDING_SHIP" && order.status !== "PARTIAL_SHIPPED") {
        const suggestedAction =
          order.status === "PENDING_AUDIT" || order.status === "PENDING_CONFIRM"
            ? "请先审核通过，再执行发货"
            : order.status === "COMPLETED"
            ? "该订单已完成发货；如需补录运单号请进入订单详情"
            : order.status === "CLOSED"
            ? "已关闭订单不可发货"
            : undefined;
        prefiltered.push({
          id: order.id,
          orderNo: order.orderNo,
          currentStatus: order.status,
          skipCode: "PRECHECK_INVALID_STATUS",
          reason: `当前状态为「${statusLabel}」，仅「待发货」「部分发货」订单可执行批量标记发货`,
          suggestedAction,
        });
        continue;
      }
      if (hasPendingAfterSale(order)) {
        prefiltered.push({
          id: order.id,
          orderNo: order.orderNo,
          currentStatus: order.status,
          skipCode: "PRECHECK_PENDING_AFTER_SALE",
          reason: "存在待审核售后单，禁止发货",
          suggestedAction: "请先在售后管理处理待审核售后单",
        });
        continue;
      }
      if (isFullyRefundedOrder(order)) {
        prefiltered.push({
          id: order.id,
          orderNo: order.orderNo,
          currentStatus: order.status,
          skipCode: "PRECHECK_FULLY_REFUNDED",
          reason: "已完成累计退款已达订单总额（已全额退款），禁止发货",
          suggestedAction: "请核对关联售后退款记录，全额退款订单不可发货",
        });
        continue;
      }
      eligibleIds.push(order.id);
      continue;
    }

    // CLOSED
    if (
      order.status !== "PENDING_AUDIT" &&
      order.status !== "PENDING_CONFIRM" &&
      order.status !== "PENDING_SHIP"
    ) {
      const suggestedAction =
        order.status === "PARTIAL_SHIPPED" || order.status === "COMPLETED"
          ? "已发货订单不可直接关闭，请走售后退款流程"
          : order.status === "CLOSED"
          ? "该订单已处于关闭状态"
          : undefined;
      prefiltered.push({
        id: order.id,
        orderNo: order.orderNo,
        currentStatus: order.status,
        skipCode: "PRECHECK_INVALID_STATUS",
        reason: `当前状态为「${statusLabel}」，仅「待审核」「待确认」「待发货」订单可执行批量取消关闭`,
        suggestedAction,
      });
      continue;
    }
    if (hasPendingAfterSale(order)) {
      prefiltered.push({
        id: order.id,
        orderNo: order.orderNo,
        currentStatus: order.status,
        skipCode: "PRECHECK_PENDING_AFTER_SALE",
        reason: "存在待审核售后单，请先处理售后后再关闭订单",
        suggestedAction: "请先在售后管理处理待审核售后单",
      });
      continue;
    }
    eligibleIds.push(order.id);
  }

  let disabledReason: string | null = null;
  if (eligibleIds.length === 0) {
    if (selectedOrders.length === 0) {
      disabledReason = "请先勾选订单";
    } else if (action === "PENDING_SHIP") {
      disabledReason = `当前已选 ${selectedOrders.length} 笔订单均不符合「批量审核通过」条件（仅待审核、待确认可执行）`;
    } else if (action === "COMPLETED") {
      disabledReason = `当前已选 ${selectedOrders.length} 笔订单均不符合「批量标记发货」条件（需待发货/部分发货、无待审核售后且未全额退款）`;
    } else {
      disabledReason = `当前已选 ${selectedOrders.length} 笔订单均不符合「批量取消关闭」条件（需待审核/待确认/待发货且无待审核售后）`;
    }
  }

  return {
    action,
    eligibleIds,
    eligibleCount: eligibleIds.length,
    prefiltered,
    disabledReason,
  };
}

/**
 * 安全解析批量 PATCH 响应，兼容旧版 {id, orderNo, reason} 与新版可选增强字段
 * (currentStatus, skipCode, suggestedAction)，并在缺字段时降级而不崩溃。
 */
export function normalizeBatchPatchResponse(raw: unknown): {
  updatedCount: number;
  skippedCount: number;
  updated: BatchUpdatedDetail[];
  skipped: BatchSkippedDetail[];
} {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawUpdated = Array.isArray(obj.updated) ? obj.updated : [];
  const rawSkipped = Array.isArray(obj.skipped) ? obj.skipped : [];

  const updated: BatchUpdatedDetail[] = rawUpdated
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => {
      const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : undefined;
      const orderNo =
        typeof item.orderNo === "string" && item.orderNo.trim()
          ? item.orderNo.trim()
          : id
          ? `订单ID: ${id}`
          : "未知订单";
      return {
        id,
        orderNo,
        status: typeof item.status === "string" && item.status.trim() ? item.status.trim() : undefined,
      };
    });

  const skipped: BatchSkippedDetail[] = rawSkipped
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => {
      const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : undefined;
      const rawOrderNo = typeof item.orderNo === "string" ? item.orderNo.trim() : "";
      const skipCode =
        typeof item.skipCode === "string" && item.skipCode.trim()
          ? item.skipCode.trim()
          : undefined;
      const inspectable = Boolean(id && rawOrderNo && skipCode !== "NOT_FOUND");
      const orderNo = rawOrderNo
        ? rawOrderNo
        : id
        ? `订单ID: ${id}`
        : skipCode === "NOT_FOUND"
        ? "未知订单（已不存在）"
        : "未知订单";
      return {
        id,
        orderNo,
        reason:
          typeof item.reason === "string" && item.reason.trim()
            ? item.reason.trim()
            : skipCode === "NOT_FOUND"
            ? "订单不存在或已被删除"
            : "服务端未返回具体跳过原因",
        currentStatus:
          typeof item.currentStatus === "string" && item.currentStatus.trim()
            ? item.currentStatus.trim()
            : undefined,
        skipCode,
        suggestedAction:
          typeof item.suggestedAction === "string" && item.suggestedAction.trim()
            ? item.suggestedAction.trim()
            : undefined,
        inspectable,
      };
    });

  const updatedCount =
    typeof obj.updatedCount === "number" && Number.isFinite(obj.updatedCount) && obj.updatedCount >= 0
      ? obj.updatedCount
      : updated.length;

  const skippedCount =
    typeof obj.skippedCount === "number" && Number.isFinite(obj.skippedCount) && obj.skippedCount >= 0
      ? obj.skippedCount
      : skipped.length;

  return { updatedCount, skippedCount, updated, skipped };
}

interface OrderBatchResultModalProps {
  result: BatchResultState | null;
  onClose: () => void;
  onInspectOrder: (orderId: string) => void;
}

export function OrderBatchResultModal({
  result,
  onClose,
  onInspectOrder,
}: OrderBatchResultModalProps) {
  const open = Boolean(result);
  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    open,
    onClose,
  });

  if (!result) return null;

  const hasError = Boolean(result.requestError);
  const isZeroSuccess = result.updatedCount === 0;
  const hasBackendSkips = result.backendSkippedCount > 0 || result.backendSkipped.length > 0;
  const hasPrefiltered = result.prefiltered.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-batch-result-title"
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] border border-[var(--el-border-color-light)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--el-border-color-light)] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            {hasError || isZeroSuccess ? (
              <XCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <h2
                id="order-batch-result-title"
                className="text-sm font-bold text-[var(--el-text-color-primary)]"
              >
                {result.actionLabel}执行结果
              </h2>
              <p className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
                本次勾选 {result.selectedTotal} 笔 · 实际提交服务端 {result.submittedCount} 笔
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭批量结果弹窗"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)] hover:text-[var(--el-text-color-primary)] transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="px-4 sm:px-5 py-3 border-b border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)]/70 shrink-0 space-y-2.5">
          <div className="grid grid-cols-3 gap-2 sm:gap-3 text-xs">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 [html.dark_&]:border-emerald-800/60 [html.dark_&]:bg-emerald-950/40 px-3 py-2">
              <div className="text-[11px] text-emerald-700 [html.dark_&]:text-emerald-300">
                成功更新
              </div>
              <div className="text-base font-bold text-emerald-700 [html.dark_&]:text-emerald-300 mt-0.5">
                {result.updatedCount} 笔
              </div>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 [html.dark_&]:border-amber-800/60 [html.dark_&]:bg-amber-950/40 px-3 py-2">
              <div className="text-[11px] text-amber-700 [html.dark_&]:text-amber-300">
                前端预过滤忽略
              </div>
              <div className="text-base font-bold text-amber-700 [html.dark_&]:text-amber-300 mt-0.5">
                {result.prefiltered.length} 笔
              </div>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 [html.dark_&]:border-rose-800/60 [html.dark_&]:bg-rose-950/40 px-3 py-2">
              <div className="text-[11px] text-rose-700 [html.dark_&]:text-rose-300">
                后端实际跳过
              </div>
              <div className="text-base font-bold text-rose-700 [html.dark_&]:text-rose-300 mt-0.5">
                {result.backendSkippedCount} 笔
              </div>
            </div>
          </div>

          {hasError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 [html.dark_&]:border-rose-800/60 [html.dark_&]:bg-rose-950/50 [html.dark_&]:text-rose-300 px-3 py-2 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">服务端请求失败</div>
                <div className="mt-0.5">{result.requestError}</div>
              </div>
            </div>
          )}

          {!hasError && isZeroSuccess && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 [html.dark_&]:border-rose-800/60 [html.dark_&]:bg-rose-950/50 [html.dark_&]:text-rose-300 px-3 py-2 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>本次批量操作未更新任何订单，请根据下方明细逐笔处理。</span>
            </div>
          )}
        </div>

        {/* Scrollable Details Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 text-xs">
          {/* Backend Skipped Section */}
          {hasBackendSkips && (
            <section aria-label="后端实际跳过明细" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-rose-600 [html.dark_&]:text-rose-400 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  后端实际跳过（{result.backendSkippedCount} 笔）
                </h3>
                <span className="text-[11px] text-[var(--el-text-color-secondary)]">
                  已提交至服务端，因业务校验或并发状态变更被拦截
                </span>
              </div>

              {result.backendSkippedCount > result.backendSkipped.length && (
                <div className="px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[11px] text-[var(--el-text-color-secondary)]">
                  服务端共跳过 {result.backendSkippedCount} 笔，返回了 {result.backendSkipped.length} 条明细。
                </div>
              )}

              {result.backendSkipped.length === 0 ? (
                <div className="px-3 py-3 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                  服务端未返回逐笔跳过明细，请刷新列表后检查相关订单状态。
                </div>
              ) : (
                <ul className="space-y-2">
                  {result.backendSkipped.map((item, idx) => (
                    <li
                      key={`${item.id || item.orderNo}-backend-${idx}`}
                      className="p-3 rounded-lg border border-rose-200/80 bg-rose-50/40 [html.dark_&]:border-rose-900/60 [html.dark_&]:bg-rose-950/20 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          {item.id && item.inspectable !== false && item.skipCode !== "NOT_FOUND" ? (
                            <button
                              type="button"
                              onClick={() => onInspectOrder(item.id!)}
                              className="inline-flex items-center gap-1 font-mono font-semibold text-[#409eff] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#409eff] rounded"
                            >
                              {item.orderNo}
                              <Eye className="w-3 h-3 shrink-0" />
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[var(--el-text-color-primary)]">
                              <span>{item.orderNo}</span>
                              {(item.skipCode === "NOT_FOUND" || item.inspectable === false) && (
                                <span className="font-sans text-[10px] font-normal text-[var(--el-text-color-secondary)]">
                                  {item.skipCode === "NOT_FOUND"
                                    ? "（记录不存在，无法查看详情）"
                                    : "（缺少订单号，无法查看详情）"}
                                </span>
                              )}
                            </span>
                          )}
                          {item.currentStatus && (
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[11px] ${
                                DARK_SAFE_STATUS_BADGE[item.currentStatus] ||
                                "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)]"
                              }`}
                            >
                              {getStatusLabel(item.currentStatus)}
                            </span>
                          )}
                          {item.skipCode && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] font-mono text-[10px] text-[var(--el-text-color-secondary)]">
                              {item.skipCode}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-medium text-rose-600 [html.dark_&]:text-rose-400">
                          后端跳过
                        </span>
                      </div>
                      <div className="text-[var(--el-text-color-regular)] leading-relaxed">
                        {item.reason}
                      </div>
                      {item.suggestedAction && (
                        <div className="flex items-start gap-1.5 text-[11px] text-[#409eff] pt-0.5">
                          <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>建议：{item.suggestedAction}</span>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Frontend Prefiltered Section */}
          {hasPrefiltered && (
            <section aria-label="前端预过滤忽略明细" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-amber-600 [html.dark_&]:text-amber-400 flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 shrink-0" />
                  前端预过滤已忽略（{result.prefiltered.length} 笔）
                </h3>
                <span className="text-[11px] text-[var(--el-text-color-secondary)]">
                  提交前已自动排除，未发送至服务端
                </span>
              </div>

              <ul className="space-y-2">
                {result.prefiltered.map((item, idx) => (
                  <li
                    key={`${item.id || item.orderNo}-prefilter-${idx}`}
                    className="p-3 rounded-lg border border-amber-200/80 bg-amber-50/40 [html.dark_&]:border-amber-900/60 [html.dark_&]:bg-amber-950/20 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {item.id ? (
                          <button
                            type="button"
                            onClick={() => onInspectOrder(item.id!)}
                            className="inline-flex items-center gap-1 font-mono font-semibold text-[#409eff] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#409eff] rounded"
                          >
                            {item.orderNo}
                            <Eye className="w-3 h-3 shrink-0" />
                          </button>
                        ) : (
                          <span className="font-mono font-semibold text-[var(--el-text-color-primary)]">
                            {item.orderNo}
                          </span>
                        )}
                        {item.currentStatus && (
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[11px] ${
                              DARK_SAFE_STATUS_BADGE[item.currentStatus] ||
                              "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)]"
                            }`}
                          >
                            {getStatusLabel(item.currentStatus)}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-amber-600 [html.dark_&]:text-amber-400">
                        前端预过滤
                      </span>
                    </div>
                    <div className="text-[var(--el-text-color-regular)] leading-relaxed">
                      {item.reason}
                    </div>
                    {item.suggestedAction && (
                      <div className="flex items-start gap-1.5 text-[11px] text-[#409eff] pt-0.5">
                        <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>建议：{item.suggestedAction}</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Updated Orders Section */}
          {result.updated.length > 0 && (
            <section aria-label="已成功更新订单" className="space-y-2">
              <h3 className="font-semibold text-emerald-600 [html.dark_&]:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                已成功更新（{result.updatedCount} 笔）
              </h3>
              <div className="flex flex-wrap gap-2">
                {result.updated.map((item, idx) =>
                  item.id ? (
                    <button
                      key={`${item.id}-updated-${idx}`}
                      type="button"
                      onClick={() => onInspectOrder(item.id!)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/50 text-emerald-700 hover:border-[#409eff] hover:text-[#409eff] [html.dark_&]:border-emerald-800/60 [html.dark_&]:bg-emerald-950/30 [html.dark_&]:text-emerald-300 transition font-mono"
                    >
                      <span>{item.orderNo}</span>
                      <Eye className="w-3 h-3 shrink-0" />
                    </button>
                  ) : (
                    <span
                      key={`${item.orderNo}-updated-${idx}`}
                      className="inline-flex items-center px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/50 text-emerald-700 [html.dark_&]:border-emerald-800/60 [html.dark_&]:bg-emerald-950/30 [html.dark_&]:text-emerald-300 font-mono"
                    >
                      {item.orderNo}
                    </span>
                  )
                )}
              </div>
            </section>
          )}

          {hasError && !hasBackendSkips && !hasPrefiltered && result.updated.length === 0 && (
            <div className="px-3.5 py-3 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)] leading-relaxed">
              本次已提交 {result.submittedCount} 笔订单执行「{result.actionLabel}」，因请求异常未能确认服务端执行结果。请关闭本弹窗并刷新订单列表后核对状态，避免重复操作。
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-[var(--el-text-color-secondary)]">
            点击订单号将关闭本弹窗并打开对应订单详情抽屉
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:bg-[#1677ff] transition"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
