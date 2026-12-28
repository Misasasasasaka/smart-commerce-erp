"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { DonutChart } from "@/components/admin/MiniCharts";
import { formatCurrency } from "@/lib/format";
import { useAccessibleDialog } from "@/hooks/useAccessibleDialog";
import {
  HeatmapBinItem,
  InteractiveWarehouseHeatmap,
} from "./InteractiveWarehouseHeatmap";

interface StockProduct {
  id: string;
  skuCode: string;
  name: string;
  spec: string;
  category: string;
  warehouse: string;
  stock: number;
  safetyStock: number;
  unit: string;
  costPrice: number;
  price: number;
}

interface TaskItem {
  id: string;
  taskNo: string;
  type: string;
  partnerName: string;
  priority: string;
  status: string;
  plannedTime: string;
}

interface InventorySummary {
  totalValue: number;
  totalSkuCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  avgUtilization: number;
  outboundCount: number;
  inboundCount: number;
}

export default function AdminInventoryPage() {
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [warehouses, setWarehouses] = useState<string[]>([]);
  const [bins, setBins] = useState<HeatmapBinItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [summary, setSummary] = useState<InventorySummary>({
    totalValue: 0,
    totalSkuCount: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    avgUtilization: 0,
    outboundCount: 0,
    inboundCount: 0,
  });
  const [whDist, setWhDist] = useState<Array<{ name: string; value: number }>>([]);

  // 筛选状态
  const [selectedWarehouse, setSelectedWarehouse] = useState("ALL");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  // 库位热力图编辑弹窗
  const [editingBin, setEditingBin] = useState<HeatmapBinItem | null>(null);
  const [binUtilization, setBinUtilization] = useState(50);
  const [binSkuCount, setBinSkuCount] = useState(10);
  const [binSubmitting, setBinSubmitting] = useState(false);
  const [binError, setBinError] = useState<string | null>(null);

  // 自定义库存调整弹窗
  const [adjustProduct, setAdjustProduct] = useState<StockProduct | null>(null);
  const [adjustMode, setAdjustMode] = useState<"INBOUND" | "OUTBOUND" | "ADJUST">("INBOUND");
  const [adjustQty, setAdjustQty] = useState("100");
  const [adjustTargetStock, setAdjustTargetStock] = useState("");
  const [adjustRefNo, setAdjustRefNo] = useState("");
  const [adjustOperator, setAdjustOperator] = useState("陈仓管");
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const binDialogRef = useAccessibleDialog<HTMLFormElement>({
    open: Boolean(editingBin),
    canClose: !binSubmitting,
    onClose: () => setEditingBin(null),
  });

  const adjustDialogRef = useAccessibleDialog<HTMLFormElement>({
    open: Boolean(adjustProduct),
    canClose: !adjustSubmitting,
    onClose: () => setAdjustProduct(null),
  });

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedWarehouse !== "ALL") params.set("warehouse", selectedWarehouse);
      if (lowStockOnly) params.set("lowStock", "true");
      if (query.trim()) params.set("q", query.trim());

      const res = await fetch(`/api/inventory?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "加载库存数据失败");
        return;
      }
      setProducts(data.products || []);
      setWarehouses(data.warehouses || []);
      setBins(data.bins || []);
      setTasks(data.tasks || []);
      if (data.summary) setSummary(data.summary);
      setWhDist(data.warehouseDistribution || []);
    } catch {
      showToast("error", "网络异常，无法加载库存数据");
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouse, lowStockOnly, query, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 150);
    return () => clearTimeout(timer);
  }, [load]);

  function openBinModal(bin: HeatmapBinItem) {
    setEditingBin(bin);
    setBinUtilization(bin.utilization);
    setBinSkuCount(bin.skuCount);
    setBinError(null);
  }

  async function handleSaveBin(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBin) return;
    setBinError(null);
    setBinSubmitting(true);
    try {
      const res = await fetch("/api/warehouse/bins", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingBin.id,
          utilization: binUtilization,
          skuCount: binSkuCount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBinError(data.error || "更新库位失败");
        return;
      }
      const code = `${editingBin.zone}-${String(editingBin.slot).padStart(2, "0")}`;
      showToast("success", `库位 ${code} 利用率已更新为 ${data.bin.utilization}%`);
      setEditingBin(null);
      await load();
    } catch {
      setBinError("网络异常，请重试");
    } finally {
      setBinSubmitting(false);
    }
  }

  function openAdjustModal(product: StockProduct, defaultMode: "INBOUND" | "OUTBOUND" | "ADJUST") {
    setAdjustProduct(product);
    setAdjustMode(defaultMode);
    setAdjustQty(defaultMode === "OUTBOUND" ? String(Math.min(50, Math.max(1, product.stock))) : "100");
    setAdjustTargetStock(String(product.stock));
    setAdjustRefNo("");
    setAdjustError(null);
  }

  async function handleQuickInbound(product: StockProduct) {
    try {
      const res = await fetch("/api/inventory", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          mode: "INBOUND",
          quantity: 100,
          operator: "陈仓管",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "快捷入库失败");
        return;
      }
      showToast(
        "success",
        `【${product.name}】快捷入库 +100，结存 ${data.product.stock}（流水 ${data.ledger.ledgerNo}）`
      );
      await load();
    } catch {
      showToast("error", "网络异常，入库失败");
    }
  }

  async function handleSubmitAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustProduct) return;
    setAdjustError(null);

    const payload: Record<string, unknown> = {
      productId: adjustProduct.id,
      mode: adjustMode,
      refNo: adjustRefNo.trim() || undefined,
      operator: adjustOperator.trim() || "陈仓管",
    };

    if (adjustMode === "ADJUST") {
      const target = Math.trunc(Number(adjustTargetStock));
      if (!Number.isFinite(target) || target < 0) {
        setAdjustError("实盘库存必须为大于等于 0 的整数");
        return;
      }
      if (target === adjustProduct.stock) {
        setAdjustError("实盘库存与当前账面库存一致，无需调账");
        return;
      }
      payload.targetStock = target;
    } else {
      const qty = Math.trunc(Number(adjustQty));
      if (!Number.isFinite(qty) || qty <= 0) {
        setAdjustError("变动数量必须为大于 0 的整数");
        return;
      }
      if (adjustMode === "OUTBOUND" && qty > adjustProduct.stock) {
        setAdjustError(`库存不足，最多可出库 ${adjustProduct.stock} ${adjustProduct.unit}`);
        return;
      }
      payload.quantity = qty;
    }

    setAdjustSubmitting(true);
    try {
      const res = await fetch("/api/inventory", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setAdjustError(data.error || "库存调整失败");
        return;
      }
      const deltaStr = data.ledger.delta >= 0 ? `+${data.ledger.delta}` : String(data.ledger.delta);
      showToast(
        "success",
        `【${adjustProduct.name}】调账成功（${deltaStr}，结存 ${data.product.stock}），流水号 ${data.ledger.ledgerNo}`
      );
      setAdjustProduct(null);
      await load();
    } catch {
      setAdjustError("网络异常，请稍后重试");
    } finally {
      setAdjustSubmitting(false);
    }
  }

  const colors = ["#3b82f6", "#10b981", "#f59e0b", "#6366f1"];
  const donutSegments = whDist.map((w, i) => ({
    label: w.name,
    value: w.value,
    color: colors[i % colors.length],
  }));

  const warehouseTabs = ["ALL", ...Array.from(new Set(["主仓库", "成品仓", "辅材仓", ...warehouses]))];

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

      {/* 4 大库存 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">当前库存总额（成本估值）</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {formatCurrency(summary.totalValue)}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            共 {summary.totalSkuCount} 款 SKU 在库管理
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">库位平均利用率</div>
          <div className="text-xl font-bold text-emerald-500 mt-1">{summary.avgUtilization}%</div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            A-E 区共 {bins.length || 50} 个可交互库位
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">低库存预警 SKU</div>
          <div className="text-xl font-bold text-rose-500 mt-1">{summary.lowStockCount} 款</div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            其中零库存 {summary.outOfStockCount} 款
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">今日出入库任务</div>
          <div className="text-xl font-bold text-[#409eff] mt-1">
            {summary.outboundCount + summary.inboundCount} 单
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            出库 {summary.outboundCount} · 入库 {summary.inboundCount}
          </div>
        </div>
      </div>

      {/* 可交互热力图 + 分仓库占比 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="saas-card p-5 lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">
                仓库库位热力图（主仓库 · 点击任意库位调整利用率）
              </h3>
              <p className="text-[11px] text-[var(--el-text-color-secondary)] mt-0.5">
                A–E 区 × 01–10 实时库容监控，修改后即时写入数据库
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--el-text-color-secondary)]">
              <span>空闲</span>
              <span className="w-3 h-3 rounded bg-[#e0f2fe] dark:bg-sky-900/70 border border-sky-200/70 dark:border-sky-700/70" />
              <span className="w-3 h-3 rounded bg-[#93c5fd]" />
              <span className="w-3 h-3 rounded bg-[#3b82f6]" />
              <span className="w-3 h-3 rounded bg-[#1d4ed8]" />
              <span>满载</span>
            </div>
          </div>
          <InteractiveWarehouseHeatmap
            bins={bins}
            selectedBinId={editingBin?.id}
            onSelectBin={openBinModal}
          />
        </div>

        <div className="saas-card p-5 lg:col-span-5 flex flex-col justify-center">
          <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)] mb-4">
            库存分布（按仓库成本估值）
          </h3>
          <DonutChart
            segments={
              donutSegments.length ? donutSegments : [{ label: "主仓库", value: 100, color: "#3b82f6" }]
            }
            centerLabel="库位覆盖"
            centerValue={`${whDist.length || 1} 仓`}
          />
        </div>
      </div>

      {/* 实时库存明细 + 今日仓储任务 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="saas-card p-5 lg:col-span-8 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">
              实时库存明细（入库 / 出库 / 盘点强制写入流水）
            </h3>
            <button
              type="button"
              onClick={() => setLowStockOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                lowStockOnly
                  ? "bg-amber-500/15 text-amber-500 border-amber-500/40"
                  : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-amber-500"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              仅看低库存预警 ({summary.lowStockCount})
            </button>
          </div>

          {/* 仓库筛选 Tab + 搜索 */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {warehouseTabs.map((wh) => {
                const active = selectedWarehouse === wh;
                return (
                  <button
                    key={wh}
                    type="button"
                    onClick={() => setSelectedWarehouse(wh)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                      active
                        ? "bg-[#409eff] text-white border-[#409eff]"
                        : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-[#409eff]"
                    }`}
                  >
                    {wh === "ALL" ? "全部仓库" : wh}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full md:w-56">
              <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜 SKU / 商品名称 / 规格..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                <tr>
                  <th className="p-2.5">SKU 编码</th>
                  <th className="p-2.5">商品名称</th>
                  <th className="p-2.5">仓库</th>
                  <th className="p-2.5">可用库存</th>
                  <th className="p-2.5">安全库存</th>
                  <th className="p-2.5">状态</th>
                  <th className="p-2.5 text-right">库存操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--el-border-color-light)]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                      正在加载库存明细...
                    </td>
                  </tr>
                ) : products.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                      暂无符合筛选条件的库存商品
                    </td>
                  </tr>
                ) : (
                  products.map((p) => {
                    const isOut = p.stock === 0;
                    const isLow = p.stock < p.safetyStock;
                    return (
                      <tr key={p.id} className="hover:bg-[var(--el-fill-color-light)] transition">
                        <td className="p-2.5 font-mono text-[#409eff] whitespace-nowrap">
                          {p.skuCode}
                        </td>
                        <td className="p-2.5 font-medium text-[var(--el-text-color-primary)]">
                          {p.name}{" "}
                          <span className="text-[var(--el-text-color-secondary)]">({p.spec})</span>
                        </td>
                        <td className="p-2.5 text-[var(--el-text-color-regular)] whitespace-nowrap">
                          {p.warehouse}
                        </td>
                        <td className="p-2.5 font-bold text-[var(--el-text-color-primary)]">
                          {p.stock} {p.unit}
                        </td>
                        <td className="p-2.5 text-[var(--el-text-color-secondary)]">
                          {p.safetyStock}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded border ${
                              isOut
                                ? "bg-rose-500/15 text-rose-500 border-rose-500/30"
                                : isLow
                                  ? "bg-amber-500/15 text-amber-500 border-amber-500/30"
                                  : "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                            }`}
                          >
                            {isOut ? "已售罄" : isLow ? "低库存" : "正常"}
                          </span>
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => handleQuickInbound(p)}
                            className="text-[#409eff] hover:underline font-medium"
                          >
                            +100入库
                          </button>
                          <button
                            type="button"
                            onClick={() => openAdjustModal(p, "INBOUND")}
                            className="inline-flex items-center gap-1 text-[var(--el-text-color-regular)] hover:text-[#409eff] font-medium"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            调整/盘点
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

        {/* 今日仓储任务 */}
        <div className="saas-card p-5 lg:col-span-4 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">今日仓储任务</h3>
          <div className="space-y-2.5">
            {tasks.map((t) => (
              <div
                key={t.id}
                className="p-3 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[#409eff]">{t.taskNo}</span>
                  <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-500 border border-blue-500/25">
                    {t.status}
                  </span>
                </div>
                <div className="font-medium text-[var(--el-text-color-primary)] mt-1">
                  {t.partnerName}
                </div>
                <div className="text-[var(--el-text-color-secondary)] mt-1 flex items-center justify-between">
                  <span>优先级：{t.priority}</span>
                  <span>{t.plannedTime}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 库位详情与利用率调整弹窗 */}
      {editingBin && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !binSubmitting && setEditingBin(null)}
        >
          <form
            ref={binDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="库位详情与利用率调整"
            onSubmit={handleSaveBin}
            onClick={(e) => e.stopPropagation()}
            className="saas-card max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                  库位详情：{editingBin.zone}-{String(editingBin.slot).padStart(2, "0")}
                </h3>
                <p className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
                  所属仓库：{editingBin.warehouse}
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭库位弹窗"
                disabled={binSubmitting}
                onClick={() => !binSubmitting && setEditingBin(null)}
                className="text-[var(--el-text-color-secondary)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {binError && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs">
                {binError}
              </div>
            )}

            <div className="space-y-4 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[var(--el-text-color-secondary)]">库位利用率 (%)</label>
                  <span className="font-bold text-sm text-[#409eff]">{binUtilization}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={binUtilization}
                  onChange={(e) => setBinUtilization(Number(e.target.value))}
                  className="w-full accent-[#409eff]"
                />
                <div className="flex items-center justify-between mt-2 gap-2">
                  {[20, 50, 75, 90].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBinUtilization(preset)}
                      className="flex-1 py-1 rounded border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] hover:border-[#409eff]"
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    精确利用率 (0-100)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={binUtilization}
                    onChange={(e) =>
                      setBinUtilization(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                    }
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    存放 SKU 数量
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={binSkuCount}
                    onChange={(e) => setBinSkuCount(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={binSubmitting}
                onClick={() => !binSubmitting && setEditingBin(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={binSubmitting}
                className="px-4 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-60 text-white text-xs font-medium"
              >
                {binSubmitting ? "保存中..." : "更新库位"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 自定义入库 / 出库 / 盘点调账弹窗 */}
      {adjustProduct && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !adjustSubmitting && setAdjustProduct(null)}
        >
          <form
            ref={adjustDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="库存入库出库盘点调账"
            onSubmit={handleSubmitAdjust}
            onClick={(e) => e.stopPropagation()}
            className="saas-card max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                  库存入库 / 出库 / 盘点调账
                </h3>
                <p className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
                  {adjustProduct.name}（{adjustProduct.skuCode} · 当前 {adjustProduct.stock}{" "}
                  {adjustProduct.unit}）
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭库存调账弹窗"
                disabled={adjustSubmitting}
                onClick={() => !adjustSubmitting && setAdjustProduct(null)}
                className="text-[var(--el-text-color-secondary)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {adjustError && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs">
                {adjustError}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 text-xs">
              {(
                [
                  { key: "INBOUND", label: "入库补货 (+)" },
                  { key: "OUTBOUND", label: "出库调拨 (-)" },
                  { key: "ADJUST", label: "实盘调账" },
                ] as const
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => {
                    setAdjustMode(m.key);
                    setAdjustError(null);
                  }}
                  className={`py-2 rounded-lg border font-medium transition ${
                    adjustMode === m.key
                      ? "bg-[#409eff] text-white border-[#409eff]"
                      : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="space-y-3 text-xs">
              {adjustMode === "ADJUST" ? (
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    盘点实盘库存（≥ 0，当前账面 {adjustProduct.stock}）
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={adjustTargetStock}
                    onChange={(e) => setAdjustTargetStock(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    {adjustMode === "INBOUND" ? "入库数量" : "出库数量（不可大于当前库存）"} *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={adjustMode === "OUTBOUND" ? adjustProduct.stock : undefined}
                    required
                    value={adjustQty}
                    onChange={(e) => setAdjustQty(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    关联业务单号（选填）
                  </label>
                  <input
                    placeholder="留空自动生成单号"
                    value={adjustRefNo}
                    onChange={(e) => setAdjustRefNo(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">操作人</label>
                  <input
                    value={adjustOperator}
                    onChange={(e) => setAdjustOperator(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={adjustSubmitting}
                onClick={() => !adjustSubmitting && setAdjustProduct(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={adjustSubmitting}
                className="px-4 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-60 text-white text-xs font-medium"
              >
                {adjustSubmitting ? "记账中..." : "确认提交并写流水"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
