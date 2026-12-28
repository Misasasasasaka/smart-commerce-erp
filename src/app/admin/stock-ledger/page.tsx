"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Download,
  ListChecks,
  Search,
  X,
} from "lucide-react";
import { formatDateTime } from "@/lib/format";

interface LedgerRow {
  id: string;
  ledgerNo: string;
  skuCode: string;
  productName: string;
  warehouse: string;
  changeType: string;
  delta: number;
  balanceAfter: number;
  refNo: string;
  operator: string;
  createdAt: string;
}

interface LedgerSummary {
  totalCount: number;
  allCount: number;
  inboundTotal: number;
  outboundTotal: number;
  orderDeductTotal: number;
  adjustNet: number;
}

const TYPE_META: Record<string, { label: string; cls: string }> = {
  INBOUND: {
    label: "采购入库",
    cls: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  },
  OUTBOUND: {
    label: "出库发货",
    cls: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  },
  ORDER_DEDUCT: {
    label: "订单扣减",
    cls: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  },
  ADJUST: {
    label: "盘点调账",
    cls: "bg-purple-500/15 text-purple-500 border-purple-500/30",
  },
};

const TYPE_TABS = [
  { key: "ALL", label: "全部流水" },
  { key: "INBOUND", label: "采购入库" },
  { key: "ORDER_DEDUCT", label: "订单扣减" },
  { key: "OUTBOUND", label: "出库发货" },
  { key: "ADJUST", label: "盘点调账" },
];

export default function AdminStockLedgerPage() {
  const [items, setItems] = useState<LedgerRow[]>([]);
  const [warehouses, setWarehouses] = useState<string[]>([]);
  const [summary, setSummary] = useState<LedgerSummary>({
    totalCount: 0,
    allCount: 0,
    inboundTotal: 0,
    outboundTotal: 0,
    orderDeductTotal: 0,
    adjustNet: 0,
  });

  const [changeType, setChangeType] = useState("ALL");
  const [warehouse, setWarehouse] = useState("ALL");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (extra?: Record<string, string>) => {
      const params = new URLSearchParams();
      if (changeType !== "ALL") params.set("changeType", changeType);
      if (warehouse !== "ALL") params.set("warehouse", warehouse);
      if (query.trim()) params.set("q", query.trim());
      if (extra) {
        Object.entries(extra).forEach(([k, v]) => params.set(k, v));
      }
      return params.toString();
    },
    [changeType, warehouse, query]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/warehouse/stock-ledger?${buildParams()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "加载库存流水失败");
        return;
      }
      setItems(data.items || []);
      setWarehouses(data.warehouses || []);
      if (data.summary) setSummary(data.summary);
    } catch {
      setError("网络异常，无法获取库存流水");
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 150);
    return () => clearTimeout(timer);
  }, [load]);

  function handleExportCsv() {
    const url = `/api/warehouse/stock-ledger?${buildParams({ format: "csv" })}`;
    const link = document.createElement("a");
    link.href = url;
    link.download = `stock-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const warehouseOptions = Array.from(new Set(["主仓库", "成品仓", "辅材仓", ...warehouses]));

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-lg border bg-rose-500/15 text-rose-500 border-rose-500/30 text-xs font-medium">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={load}
              className="px-2 py-0.5 rounded border border-rose-500/40 hover:bg-rose-500/20 transition"
            >
              重试
            </button>
            <button type="button" onClick={() => setError(null)} aria-label="关闭错误">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 流水汇总 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">当前筛选流水数</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {summary.totalCount} 条
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            总账本共 {summary.allCount} 条记录
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">筛选内累计入库</div>
          <div className="text-xl font-bold text-emerald-500 mt-1">
            +{summary.inboundTotal.toLocaleString()}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">采购到货与手动入库</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">筛选内出库 / 扣减</div>
          <div className="text-xl font-bold text-amber-500 mt-1">
            -{(summary.outboundTotal + summary.orderDeductTotal).toLocaleString()}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            出库 {summary.outboundTotal} · 订单扣减 {summary.orderDeductTotal}
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">筛选内盘点净调账</div>
          <div className="text-xl font-bold text-purple-500 mt-1">
            {summary.adjustNet >= 0 ? `+${summary.adjustNet}` : summary.adjustNet}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">支持按条件一键导出 CSV</div>
        </div>
      </div>

      {/* 流水列表主卡片 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ListChecks className="w-5 h-5 text-[#409eff] shrink-0" />
            <div>
              <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">
                库存流水账本
              </h2>
              <p className="text-xs text-[var(--el-text-color-secondary)]">
                全链路追溯采购入库、订单扣减、出库发货与盘点调账，支持多维筛选与 CSV 导出
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={items.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-50 text-white text-xs font-medium transition shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            导出 CSV ({items.length})
          </button>
        </div>

        {/* 筛选栏 */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {TYPE_TABS.map((t) => {
              const active = changeType === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setChangeType(t.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    active
                      ? "bg-[#409eff] text-white border-[#409eff]"
                      : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-[#409eff]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <select
              value={warehouse}
              onChange={(e) => setWarehouse(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
            >
              <option value="ALL">全部仓库</option>
              {warehouseOptions.map((wh) => (
                <option key={wh} value={wh}>
                  {wh}
                </option>
              ))}
            </select>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜 SKU / 商品名 / 关联单号 / 操作人..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
              />
            </div>
          </div>
        </div>

        {/* 表格 */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
              <tr>
                <th className="p-3">流水单号</th>
                <th className="p-3">商品 / SKU</th>
                <th className="p-3">仓库</th>
                <th className="p-3">变动类型</th>
                <th className="p-3">变动数量</th>
                <th className="p-3">变动后结存</th>
                <th className="p-3">关联业务单号</th>
                <th className="p-3">操作人</th>
                <th className="p-3">记录时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--el-border-color-light)]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    正在加载库存流水...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center">
                    <div className="flex flex-col items-center gap-2 text-rose-500">
                      <span>库存流水加载失败：{error}</span>
                      <button
                        type="button"
                        onClick={load}
                        className="px-3 py-1 rounded-lg border border-rose-500/40 hover:bg-rose-500/15 text-xs font-medium transition"
                      >
                        重新加载
                      </button>
                    </div>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    暂无匹配的库存流水记录
                  </td>
                </tr>
              ) : (
                items.map((row) => {
                  const t = TYPE_META[row.changeType] || {
                    label: row.changeType,
                    cls: "bg-slate-500/15 text-slate-500 border-slate-500/30",
                  };
                  return (
                    <tr key={row.id} className="hover:bg-[var(--el-fill-color-light)] transition">
                      <td className="p-3 font-mono text-[#409eff] whitespace-nowrap">
                        {row.ledgerNo}
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-[var(--el-text-color-primary)]">
                          {row.productName}
                        </div>
                        <div className="text-[var(--el-text-color-secondary)] font-mono">
                          {row.skuCode}
                        </div>
                      </td>
                      <td className="p-3 text-[var(--el-text-color-regular)] whitespace-nowrap">
                        {row.warehouse}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded border ${t.cls}`}>{t.label}</span>
                      </td>
                      <td
                        className={`p-3 font-bold whitespace-nowrap ${
                          row.delta >= 0 ? "text-emerald-500" : "text-rose-500"
                        }`}
                      >
                        {row.delta >= 0 ? `+${row.delta}` : row.delta}
                      </td>
                      <td className="p-3 font-semibold text-[var(--el-text-color-primary)]">
                        {row.balanceAfter}
                      </td>
                      <td className="p-3 font-mono text-[var(--el-text-color-secondary)] whitespace-nowrap">
                        {row.refNo}
                      </td>
                      <td className="p-3 text-[var(--el-text-color-regular)] whitespace-nowrap">
                        {row.operator}
                      </td>
                      <td className="p-3 text-[var(--el-text-color-secondary)] whitespace-nowrap">
                        {formatDateTime(row.createdAt)}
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
  );
}
