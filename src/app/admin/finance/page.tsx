"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  CashFlowMultiLineChart,
  ComboBarLineChart,
  DonutChart,
} from "@/components/admin/MiniCharts";
import { formatCurrency, formatDateTime } from "@/lib/format";

type TimeRange = "7d" | "month" | "6m";
type LedgerType = "ALL" | "INCOME" | "REFUND" | "PURCHASE";
type StructureMode = "category" | "channel";

interface BudgetRow {
  id: string;
  period: string;
  subject: string;
  budgetAmt: number;
  actualAmt: number;
  yoyPercent: number;
  momPercent: number;
  diff: number;
  diffRate: number;
  executionRate: number;
}

interface AgingRow {
  range: string;
  amount: number;
  amountYuan: number;
  count: number;
  ratio: number;
  color: string;
}

interface LedgerRow {
  id: string;
  txNo: string;
  direction: "IN" | "OUT";
  txType: "INCOME" | "REFUND" | "PURCHASE";
  txTypeLabel: string;
  counterparty: string;
  channel: string;
  paymentMethod: string;
  amount: number;
  status: string;
  statusLabel: string;
  refNo: string;
  createdAt: string;
}

interface FinancePayload {
  scope?: "finance-full" | "marketing-only";
  canWriteFinance?: boolean;
  range: TimeRange;
  updatedAt: string;
  summary: {
    totalRevenue: number;
    totalCost: number;
    grossProfit: number;
    grossMargin: number;
    totalRefund: number;
    completedRefund: number;
    pendingRefundAmount: number;
    pendingRefundCount: number;
    receivableTotal: number;
    purchaseOutflow: number;
    netCashFlow: number;
  };
  revenueCostTrend: Array<{
    label: string;
    bar: number;
    line: number;
    cost: number;
    profit: number;
  }>;
  revenueByCategory: Array<{ label: string; value: number; color: string }>;
  revenueByChannel: Array<{ label: string; value: number; color: string }>;
  cashFlowTrend: Array<{
    label: string;
    inflow: number;
    outflow: number;
    netFlow: number;
  }>;
  budgets: BudgetRow[];
  arAging: AgingRow[];
  expenseAndInvoice: {
    activePeriod: string;
    expenseBudgetWan: number;
    expenseActualWan: number;
    expenseExecutionRate: number;
    outputInvoiceCount: number;
    outputInvoiceAmount: number;
    pendingInvoiceCount: number;
    pendingInvoiceAmount: number;
    inputInvoiceCount: number;
    inputInvoiceAmount: number;
  };
  ledger: LedgerRow[];
  ledgerSummary: {
    totalIn: number;
    totalOut: number;
    netAmount: number;
    count: number;
  };
  insights: string[];
}

const RANGE_OPTIONS: Array<{ value: TimeRange; label: string }> = [
  { value: "7d", label: "近7天" },
  { value: "month", label: "本月" },
  { value: "6m", label: "近6个月" },
];

const LEDGER_TABS: Array<{ value: LedgerType; label: string }> = [
  { value: "ALL", label: "全部流水" },
  { value: "INCOME", label: "销售收款" },
  { value: "REFUND", label: "售后退款" },
  { value: "PURCHASE", label: "已下单采购" },
];

function getCurrentLocalPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function generateOperationKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 严格校验非空非负数字：清空输入必须拒绝，仅明确输入 "0" 等合法数字才允许
 */
function parseRequiredNonNegative(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0 || num > 1_000_000_000) return null;
  return num;
}

/**
 * 对来自用户/业务文本的 CSV 单元格防御公式注入（含前导空白 + =/+/-/@/\t/\r）
 */
function escapeCsvTextCell(value: string): string {
  const str = String(value);
  const neutralized = /^[\s\u00A0]*[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

/**
 * 数值列保持纯数字格式（正数不带前导 +，负数直接输出 -123.45），兼顾表格求和与安全
 */
function formatCsvNumericCell(direction: "IN" | "OUT", amount: number): string {
  const signed = direction === "IN" ? Math.abs(amount) : -Math.abs(amount);
  return signed.toFixed(2);
}

export default function AdminFinancePage() {
  const [range, setRange] = useState<TimeRange>("month");
  const [ledgerType, setLedgerType] = useState<LedgerType>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [structureMode, setStructureMode] = useState<StructureMode>("category");

  const [data, setData] = useState<FinancePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 防止快速切换时间范围/筛选Tab/搜索词时旧请求覆盖新结果
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // 预算行内编辑状态 + 每次逻辑操作独立的幂等键（仅同一失败重试时复用）
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBudgetVal, setEditBudgetVal] = useState("");
  const [editActualVal, setEditActualVal] = useState("");
  const [savingBudget, setSavingBudget] = useState(false);
  const editOpKeyRef = useRef<string | null>(null);
  const editingIdRef = useRef<string | null>(null);

  // 新增预算科目表单状态（明确当前/用户选择的账期，不取数据库第一条）
  const [showAddBudget, setShowAddBudget] = useState(false);
  const [newPeriod, setNewPeriod] = useState<string>(() => getCurrentLocalPeriod());
  const [newSubject, setNewSubject] = useState("");
  const [newBudgetAmt, setNewBudgetAmt] = useState("");
  const [newActualAmt, setNewActualAmt] = useState("0");
  const [addingBudget, setAddingBudget] = useState(false);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3500);
  }, []);

  const loadFinance = useCallback(
    async (
      selectedRange: TimeRange,
      selectedType: LedgerType,
      keyword: string,
      isManual = false
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const reqId = ++requestIdRef.current;

      if (isManual) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          range: selectedRange,
          type: selectedType,
        });
        if (keyword.trim()) {
          params.set("search", keyword.trim());
        }
        const res = await fetch(`/api/finance?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json();
        if (reqId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(json?.error || "财务数据加载失败");
        }
        if (json?.scope === "marketing-only" || !json?.summary) {
          setData(null);
          throw new Error("权限不足：当前账号仅具备营销/内容查看权限，无财务中心明细访问权限");
        }
        setData(json);
      } catch (err) {
        if (controller.signal.aborted || reqId !== requestIdRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : "网络异常，请重试");
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    loadFinance(range, ledgerType, appliedSearch, false);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [range, ledgerType, appliedSearch, loadFinance]);

  const startEditBudget = (row: BudgetRow) => {
    if (savingBudget) return;
    editingIdRef.current = row.id;
    setEditingId(row.id);
    setEditBudgetVal(row.budgetAmt.toFixed(2));
    setEditActualVal(row.actualAmt.toFixed(2));
    // 每次进入新的编辑操作时生成全新的幂等键
    editOpKeyRef.current = generateOperationKey("bgt");
  };

  const cancelEditBudget = () => {
    editingIdRef.current = null;
    setEditingId(null);
    setEditBudgetVal("");
    setEditActualVal("");
    editOpKeyRef.current = null;
  };

  const handleEditBudgetInputChange = (val: string) => {
    setEditBudgetVal(val);
    // 用户修改了目标数值，视为新的逻辑编辑操作，轮换幂等键
    editOpKeyRef.current = generateOperationKey("bgt");
  };

  const handleEditActualInputChange = (val: string) => {
    setEditActualVal(val);
    editOpKeyRef.current = generateOperationKey("bgt");
  };

  const saveBudgetRow = async (row: BudgetRow) => {
    const parsedBudget = parseRequiredNonNegative(editBudgetVal);
    if (parsedBudget === null) {
      showToast("error", "预算金额不能为空，且须为 0 至 10 亿之间的有效数字（如需清零请明确输入 0）");
      return;
    }
    const parsedActual = parseRequiredNonNegative(editActualVal);
    if (parsedActual === null) {
      showToast("error", "实际金额不能为空，且须为 0 至 10 亿之间的有效数字（如需清零请明确输入 0）");
      return;
    }

    // 同一逻辑操作重试时复用现有 editOpKeyRef，成功后立即清空
    if (!editOpKeyRef.current) {
      editOpKeyRef.current = generateOperationKey("bgt");
    }
    const opKey = editOpKeyRef.current;

    setSavingBudget(true);
    try {
      const res = await fetch("/api/finance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: row.id,
          budgetAmt: parsedBudget,
          actualAmt: parsedActual,
          idempotencyKey: opKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "保存预算失败");
      }
      if (editingIdRef.current === row.id) {
        cancelEditBudget();
      }
      showToast(
        "success",
        json.deduplicated
          ? `科目「${row.subject}」数值无变化`
          : `科目「${row.subject}」预算已更新并写入数据库`
      );
      await loadFinance(range, ledgerType, appliedSearch, true);
    } catch (err) {
      // 请求失败时保留 editOpKeyRef，用户点击“保存”重试将复用同一幂等键
      showToast("error", err instanceof Error ? err.message : "保存预算失败，可点击保存重试");
    } finally {
      setSavingBudget(false);
    }
  };

  const handleAddBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const periodTrimmed = newPeriod.trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodTrimmed)) {
      showToast("error", "请选择或输入有效的账期（格式 YYYY-MM，如 2026-12）");
      return;
    }
    const subject = newSubject.trim();
    if (!subject) {
      showToast("error", "请输入预算科目名称");
      return;
    }
    const budgetAmt = parseRequiredNonNegative(newBudgetAmt);
    if (budgetAmt === null) {
      showToast("error", "本月预算不能为空，且须为非负数字（如需为 0 请明确输入 0）");
      return;
    }
    const actualAmt = parseRequiredNonNegative(newActualAmt);
    if (actualAmt === null) {
      showToast("error", "本月实际不能为空，且须为非负数字（如需为 0 请明确输入 0）");
      return;
    }

    setAddingBudget(true);
    try {
      const res = await fetch("/api/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          period: periodTrimmed,
          subject,
          budgetAmt,
          actualAmt,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "新增预算科目失败");
      }
      setNewSubject("");
      setNewBudgetAmt("");
      setNewActualAmt("0");
      setNewPeriod(getCurrentLocalPeriod());
      setShowAddBudget(false);
      showToast("success", `已新增 ${periodTrimmed} 预算科目「${subject}」`);
      await loadFinance(range, ledgerType, appliedSearch, true);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "新增预算科目失败");
    } finally {
      setAddingBudget(false);
    }
  };

  const exportLedgerCsv = () => {
    const rows = data?.ledger || [];
    if (rows.length === 0) {
      showToast("error", "当前筛选条件下没有可导出的流水记录");
      return;
    }
    const headers = [
      "流水单号",
      "收支方向",
      "业务类型",
      "往来方",
      "渠道/分类",
      "结算方式",
      "金额(元)",
      "状态",
      "关联单号",
      "时间",
    ];
    const csvLines = [
      headers.map(escapeCsvTextCell).join(","),
      ...rows.map((r) =>
        [
          escapeCsvTextCell(r.txNo),
          escapeCsvTextCell(r.direction === "IN" ? "收入" : "支出"),
          escapeCsvTextCell(r.txTypeLabel),
          escapeCsvTextCell(r.counterparty),
          escapeCsvTextCell(r.channel),
          escapeCsvTextCell(r.paymentMethod),
          formatCsvNumericCell(r.direction, r.amount),
          escapeCsvTextCell(r.statusLabel),
          escapeCsvTextCell(r.refNo),
          escapeCsvTextCell(formatDateTime(r.createdAt)),
        ].join(",")
      ),
    ];

    const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `smart-commerce-ledger-${range}-${ledgerType.toLowerCase()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast("success", `已导出 ${rows.length} 条交易流水 CSV`);
  };

  const rangeLabel = RANGE_OPTIONS.find((r) => r.value === range)?.label || "本月";
  const structureSegments =
    structureMode === "category"
      ? data?.revenueByCategory || []
      : data?.revenueByChannel || [];

  return (
    <div className="space-y-5">
      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--el-text-color-primary)]">财务中心与经营分析</h2>
          <p className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            实时聚合销售收款、已完成退款、已下单采购额估算与预算执行数据
            {data?.updatedAt ? ` · 更新于 ${formatDateTime(data.updatedAt)}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center p-0.5 rounded-lg border"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
            }}
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`px-3 py-1.5 text-xs rounded-md font-medium whitespace-nowrap transition ${
                  range === opt.value
                    ? "bg-[#1677ff] text-white shadow-sm"
                    : "text-[var(--el-text-color-regular)] hover:text-[var(--el-text-color-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadFinance(range, ledgerType, appliedSearch, true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border font-medium whitespace-nowrap transition hover:border-[#1677ff] hover:text-[#1677ff] disabled:opacity-60"
            style={{
              backgroundColor: "var(--el-bg-color)",
              borderColor: "var(--el-border-color-light)",
              color: "var(--el-text-color-regular)",
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            刷新
          </button>

          <button
            type="button"
            onClick={exportLedgerCsv}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg bg-[#1677ff] hover:bg-blue-600 text-white font-medium whitespace-nowrap transition shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            导出流水 CSV
          </button>
        </div>
      </div>

      {/* 操作反馈 Toast */}
      {toast && (
        <div
          className={`saas-card px-4 py-2.5 text-xs font-medium flex items-center justify-between ${
            toast.type === "success"
              ? "border-emerald-500/40 text-emerald-500"
              : "border-rose-500/40 text-rose-500"
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="saas-card p-3 border-rose-500/40 flex items-center justify-between text-xs text-rose-500">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => loadFinance(range, ledgerType, appliedSearch, true)}
            className="px-2.5 py-1 rounded bg-rose-500 text-white"
          >
            重试
          </button>
        </div>
      )}

      {/* 4 大财务核心指标 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">有效营收 ({rangeLabel})</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {data ? formatCurrency(data.summary.totalRevenue) : "—"}
          </div>
          <div
            className={`text-xs mt-1 ${
              (data?.summary.grossProfit ?? 0) < 0 ? "text-rose-500" : "text-emerald-500"
            }`}
          >
            毛利 {data ? formatCurrency(data.summary.grossProfit) : "—"}
          </div>
        </div>

        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">综合毛利率</div>
          <div
            className={`text-xl font-bold mt-1 ${
              (data?.summary.grossMargin ?? 0) < 0
                ? "text-rose-500"
                : "text-emerald-500"
            }`}
          >
            {data ? `${data.summary.grossMargin.toFixed(2)}%` : "—"}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            商品成本 {data ? formatCurrency(data.summary.totalCost) : "—"}
          </div>
        </div>

        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">待核销应收账款</div>
          <div className="text-xl font-bold text-amber-500 mt-1">
            {data ? formatCurrency(data.summary.receivableTotal) : "—"}
          </div>
          <div className="text-xs text-amber-500 mt-1">
            待审退款负债 {data ? `${formatCurrency(data.summary.pendingRefundAmount, false)} (${data.summary.pendingRefundCount}笔)` : "—"}
          </div>
        </div>

        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">估算净现金流 ({rangeLabel})</div>
          <div
            className={`text-xl font-bold mt-1 ${
              (data?.summary.netCashFlow ?? 0) >= 0
                ? "text-[#1677ff]"
                : "text-rose-500"
            }`}
          >
            {data ? formatCurrency(data.summary.netCashFlow) : "—"}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            已退 {data ? formatCurrency(data.summary.completedRefund, false) : "—"} · 已下单采购{" "}
            {data ? formatCurrency(data.summary.purchaseOutflow, false) : "—"}
          </div>
        </div>
      </div>

      {/* 图表行 1：营收与毛利率趋势 + 收入结构环形图 + AI 经营洞察 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="saas-card p-5 lg:col-span-5">
          <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)] mb-3">
            营收与毛利率趋势 ({rangeLabel})
          </h3>
          <ComboBarLineChart
            data={data?.revenueCostTrend || []}
            barLabel="销售营收"
            lineLabel="毛利率"
            barFormatter={(v) => formatCurrency(v, false)}
            lineFormatter={(v) => `${v.toFixed(1)}%`}
          />
        </div>

        <div className="saas-card p-5 lg:col-span-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">收入结构分布</h3>
            <div
              className="inline-flex rounded-md p-0.5 border text-[11px]"
              style={{
                backgroundColor: "var(--el-fill-color-light)",
                borderColor: "var(--el-border-color-light)",
              }}
            >
              <button
                type="button"
                onClick={() => setStructureMode("category")}
                className={`px-2 py-0.5 rounded whitespace-nowrap transition ${
                  structureMode === "category"
                    ? "bg-[#1677ff] text-white"
                    : "text-[var(--el-text-color-regular)]"
                }`}
              >
                按品类
              </button>
              <button
                type="button"
                onClick={() => setStructureMode("channel")}
                className={`px-2 py-0.5 rounded whitespace-nowrap transition ${
                  structureMode === "channel"
                    ? "bg-[#1677ff] text-white"
                    : "text-[var(--el-text-color-regular)]"
                }`}
              >
                按渠道
              </button>
            </div>
          </div>
          <DonutChart
            segments={structureSegments}
            centerLabel={structureMode === "category" ? "品类数" : "渠道数"}
            centerValue={`${structureSegments.length} 项`}
            valueFormatter={(v) => formatCurrency(v, false)}
            emptyText="当前时间范围内暂无营收分布数据"
          />
        </div>

        <div className="saas-card p-5 lg:col-span-3">
          <div className="flex items-center gap-1.5 mb-3">
            <Sparkles className="w-4 h-4 text-[#1677ff]" />
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">AI 经营洞察</h3>
          </div>
          <ul className="space-y-2.5 text-xs text-[var(--el-text-color-regular)] leading-relaxed">
            {(data?.insights || []).map((text, idx) => (
              <li
                key={idx}
                className="p-2.5 rounded-lg border"
                style={{
                  backgroundColor: "var(--el-color-primary-light-9)",
                  borderColor: "var(--el-color-primary-light-5)",
                }}
              >
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 图表行 2：现金流趋势 + 应收账龄 + 费用报销与发票统计 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="saas-card p-5 lg:col-span-5">
          <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)] mb-3">
            估计现金流趋势 ({rangeLabel} · 按已下单采购额估算)
          </h3>
          <CashFlowMultiLineChart
            data={data?.cashFlowTrend || []}
            valueFormatter={(v) => formatCurrency(v, false)}
          />
        </div>

        <div className="saas-card p-5 lg:col-span-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">应收账款账龄分析</h3>
            <span className="text-xs text-[var(--el-text-color-secondary)]">
              合计 {data ? formatCurrency(data.summary.receivableTotal, false) : "—"}
            </span>
          </div>
          <div className="space-y-3.5 text-xs">
            {(data?.arAging || []).map((a) => (
              <div key={a.range} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[var(--el-text-color-regular)]">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: a.color }} />
                    <span>{a.range}</span>
                    <span className="text-[11px] text-[var(--el-text-color-secondary)]">({a.count} 笔)</span>
                  </span>
                  <span className="font-semibold text-[var(--el-text-color-primary)]">
                    {formatCurrency(a.amountYuan, false)} ({a.ratio.toFixed(1)}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--el-fill-color-light)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, a.ratio)}%`, background: a.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="saas-card p-5 lg:col-span-3 flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-1.5">
            <Receipt className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">费用报销与发票统计</h3>
          </div>

          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-[var(--el-fill-color-light)] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[var(--el-text-color-secondary)]">
                  期间费用执行率 ({data?.expenseAndInvoice.activePeriod || getCurrentLocalPeriod()})
                </span>
                <span className="font-bold text-[#1677ff]">
                  {data ? `${data.expenseAndInvoice.expenseExecutionRate.toFixed(1)}%` : "—"}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[var(--el-border-color-light)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#1677ff]"
                  style={{
                    width: `${Math.min(100, data?.expenseAndInvoice.expenseExecutionRate ?? 0)}%`,
                  }}
                />
              </div>
              <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                实际 {data?.expenseAndInvoice.expenseActualWan.toFixed(2) ?? "0.00"} 万 / 预算{" "}
                {data?.expenseAndInvoice.expenseBudgetWan.toFixed(2) ?? "0.00"} 万
              </div>
            </div>

            <div className="flex items-center justify-between py-1 border-b border-[var(--el-border-color-light)]">
              <span className="text-[var(--el-text-color-regular)]">销项已开票 ({data?.expenseAndInvoice.outputInvoiceCount ?? 0}单)</span>
              <span className="font-semibold text-emerald-500">
                {data ? formatCurrency(data.expenseAndInvoice.outputInvoiceAmount, false) : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between py-1 border-b border-[var(--el-border-color-light)]">
              <span className="text-[var(--el-text-color-regular)]">待开票订单 ({data?.expenseAndInvoice.pendingInvoiceCount ?? 0}单)</span>
              <span className="font-semibold text-amber-500">
                {data ? formatCurrency(data.expenseAndInvoice.pendingInvoiceAmount, false) : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-[var(--el-text-color-regular)]">采购进项票 ({data?.expenseAndInvoice.inputInvoiceCount ?? 0}单)</span>
              <span className="font-semibold text-[var(--el-text-color-primary)]">
                {data ? formatCurrency(data.expenseAndInvoice.inputInvoiceAmount, false) : "—"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 预算执行情况表（支持在线编辑并持久化到 BudgetItem） */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">
              预算执行情况表（单位：万元）
            </h3>
            <p className="text-[11px] text-[var(--el-text-color-secondary)] mt-0.5">
              点击行内「编辑」可修改预算与实际值，确认后以事务方式持久化到数据库并写入财务动态。
            </p>
          </div>
          {data?.canWriteFinance !== false && (
            <button
              type="button"
              onClick={() => {
                setShowAddBudget((v) => {
                  if (!v) setNewPeriod(getCurrentLocalPeriod());
                  return !v;
                });
              }}
              className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border font-medium whitespace-nowrap transition hover:border-[#1677ff] hover:text-[#1677ff]"
              style={{
                backgroundColor: "var(--el-bg-color)",
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-regular)",
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              {showAddBudget ? "收起新增" : "新增预算科目"}
            </button>
          )}
        </div>

        {showAddBudget && (
          <form
            onSubmit={handleAddBudget}
            className="p-3.5 rounded-lg border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end text-xs"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
            }}
          >
            <label className="space-y-1">
              <span className="text-[var(--el-text-color-secondary)]">账期 (YYYY-MM)</span>
              <input
                type="month"
                required
                value={newPeriod}
                onChange={(e) => setNewPeriod(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus:border-[#1677ff]"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-primary)",
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--el-text-color-secondary)]">科目名称</span>
              <input
                type="text"
                required
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                placeholder="例如：研发费用"
                className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus:border-[#1677ff]"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-primary)",
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--el-text-color-secondary)]">本月预算（万元）</span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={newBudgetAmt}
                onChange={(e) => setNewBudgetAmt(e.target.value)}
                placeholder="100.00"
                className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus:border-[#1677ff]"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-primary)",
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--el-text-color-secondary)]">本月实际（万元）</span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={newActualAmt}
                onChange={(e) => setNewActualAmt(e.target.value)}
                placeholder="0.00"
                className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus:border-[#1677ff]"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-primary)",
                }}
              />
            </label>
            <button
              type="submit"
              disabled={addingBudget}
              className="px-3 py-1.5 rounded-md bg-[#1677ff] hover:bg-blue-600 text-white font-medium disabled:opacity-60"
            >
              {addingBudget ? "提交中..." : "确认新增"}
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
              <tr>
                <th className="p-3">账期</th>
                <th className="p-3">科目</th>
                <th className="p-3">本月预算</th>
                <th className="p-3">本月实际</th>
                <th className="p-3">偏差</th>
                <th className="p-3">偏差率</th>
                <th className="p-3">同比</th>
                <th className="p-3">环比</th>
                <th className="p-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--el-border-color-light)]">
              {(data?.budgets || []).map((b) => {
                const isEditing = editingId === b.id;
                return (
                  <tr key={b.id} className="hover:bg-[var(--el-fill-color-light)]/60">
                    <td className="p-3 font-mono text-[var(--el-text-color-secondary)]">{b.period}</td>
                    <td className="p-3 font-semibold text-[var(--el-text-color-primary)]">{b.subject}</td>
                    <td className="p-3">
                      {isEditing ? (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`${b.subject}预算金额`}
                          value={editBudgetVal}
                          onChange={(e) => handleEditBudgetInputChange(e.target.value)}
                          className="w-24 px-2 py-1 rounded border text-xs outline-none focus:border-[#1677ff]"
                          style={{
                            backgroundColor: "var(--el-bg-color)",
                            borderColor: "var(--el-border-color-light)",
                            color: "var(--el-text-color-primary)",
                          }}
                        />
                      ) : (
                        <span className="text-[var(--el-text-color-regular)]">{b.budgetAmt.toFixed(2)}</span>
                      )}
                    </td>
                    <td className="p-3">
                      {isEditing ? (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`${b.subject}实际金额`}
                          value={editActualVal}
                          onChange={(e) => handleEditActualInputChange(e.target.value)}
                          className="w-24 px-2 py-1 rounded border text-xs outline-none focus:border-[#1677ff]"
                          style={{
                            backgroundColor: "var(--el-bg-color)",
                            borderColor: "var(--el-border-color-light)",
                            color: "var(--el-text-color-primary)",
                          }}
                        />
                      ) : (
                        <span className="font-semibold text-[var(--el-text-color-primary)]">
                          {b.actualAmt.toFixed(2)}
                        </span>
                      )}
                    </td>
                    <td
                      className={`p-3 font-medium ${
                        b.diff >= 0 ? "text-emerald-500" : "text-rose-500"
                      }`}
                    >
                      {b.diff >= 0 ? "+" : ""}
                      {b.diff.toFixed(2)}
                    </td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{b.diffRate.toFixed(2)}%</td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{b.yoyPercent.toFixed(2)}%</td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{b.momPercent.toFixed(2)}%</td>
                    <td className="p-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={savingBudget}
                            onClick={() => saveBudgetRow(b)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1677ff] hover:bg-blue-600 text-white font-medium disabled:opacity-60"
                          >
                            <Check className="w-3 h-3" />
                            保存
                          </button>
                          <button
                            type="button"
                            disabled={savingBudget}
                            onClick={cancelEditBudget}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[var(--el-text-color-regular)]"
                            style={{ borderColor: "var(--el-border-color-light)" }}
                          >
                            取消
                          </button>
                        </div>
                      ) : data?.canWriteFinance !== false ? (
                        <button
                          type="button"
                          disabled={savingBudget}
                          onClick={() => startEditBudget(b)}
                          className="inline-flex items-center gap-1 text-[#1677ff] hover:underline font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Edit3 className="w-3 h-3" />
                          编辑
                        </button>
                      ) : (
                        <span className="text-[var(--el-text-color-secondary)]">只读</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 交易流水明细实时表格 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#1677ff]" />
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">
              交易流水明细（有效订单 / 已完成退款 / 已下单采购额估算）
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-500 font-medium">
              收入：{data ? formatCurrency(data.ledgerSummary.totalIn) : "—"}
            </span>
            <span className="px-2.5 py-1 rounded-md bg-rose-500/15 text-rose-500 font-medium">
              估算流出：{data ? formatCurrency(data.ledgerSummary.totalOut) : "—"}
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] font-semibold">
              净额：{data ? formatCurrency(data.ledgerSummary.netAmount) : "—"}
            </span>
          </div>
        </div>

        {/* 筛选 Tab + 搜索框 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {LEDGER_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setLedgerType(tab.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                  ledgerType === tab.value
                    ? "bg-[#1677ff] text-white"
                    : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] hover:text-[var(--el-text-color-primary)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchInput);
            }}
            className="flex items-center gap-2 w-full sm:w-auto"
          >
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--el-text-color-secondary)]" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索单号、客户、供应商或支付方式..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none focus:border-[#1677ff]"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-primary)",
                }}
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[var(--el-fill-color-light)] border text-xs font-medium text-[var(--el-text-color-primary)] hover:border-[#1677ff]"
              style={{ borderColor: "var(--el-border-color-light)" }}
            >
              筛选
            </button>
            {appliedSearch && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setAppliedSearch("");
                }}
                className="text-xs text-[var(--el-text-color-secondary)] hover:text-[#1677ff]"
              >
                重置
              </button>
            )}
          </form>
        </div>

        {/* 流水表格 */}
        {loading && !data ? (
          <div className="space-y-2.5 py-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 rounded bg-[var(--el-fill-color-light)] animate-pulse" />
            ))}
          </div>
        ) : (data?.ledger || []).length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--el-text-color-secondary)]">
            当前筛选条件下暂无交易流水记录。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                <tr>
                  <th className="p-3">流水单号</th>
                  <th className="p-3">业务类型</th>
                  <th className="p-3">往来方</th>
                  <th className="p-3">渠道 / 分类</th>
                  <th className="p-3">结算方式</th>
                  <th className="p-3">金额</th>
                  <th className="p-3">状态</th>
                  <th className="p-3">发生时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--el-border-color-light)]">
                {(data?.ledger || []).map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--el-fill-color-light)]/60">
                    <td className="p-3 font-mono text-[#1677ff] whitespace-nowrap">{row.txNo}</td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          row.txType === "INCOME"
                            ? "bg-emerald-500/15 text-emerald-500"
                            : row.txType === "REFUND"
                            ? "bg-rose-500/15 text-rose-500"
                            : "bg-amber-500/15 text-amber-500"
                        }`}
                      >
                        {row.txTypeLabel}
                      </span>
                    </td>
                    <td className="p-3 font-medium text-[var(--el-text-color-primary)]">{row.counterparty}</td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{row.channel}</td>
                    <td className="p-3 text-[var(--el-text-color-secondary)]">{row.paymentMethod}</td>
                    <td
                      className={`p-3 font-semibold whitespace-nowrap ${
                        row.direction === "IN"
                          ? "text-emerald-500"
                          : "text-rose-500"
                      }`}
                    >
                      {row.direction === "IN" ? "+" : "-"}
                      {formatCurrency(row.amount)}
                    </td>
                    <td className="p-3 whitespace-nowrap text-[var(--el-text-color-regular)]">
                      {row.statusLabel}
                    </td>
                    <td className="p-3 whitespace-nowrap text-[var(--el-text-color-secondary)]">
                      {formatDateTime(row.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
