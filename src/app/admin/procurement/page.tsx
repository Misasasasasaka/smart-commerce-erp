"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  PackageCheck,
  Plus,
  Search,
  Star,
  X,
} from "lucide-react";
import { formatCurrency, PO_STATUS_LABEL } from "@/lib/format";

interface PoRow {
  id: string;
  poNo: string;
  materialName: string;
  category: string;
  quantity: number;
  unit: string;
  amount: number;
  expectedDate: string;
  status: string;
  supplier: { id: string; name: string };
}

interface SupplierRow {
  id: string;
  name: string;
  category: string;
  rating: number;
  onTimeRate: number;
}

interface ProductOption {
  id: string;
  skuCode: string;
  name: string;
  spec: string;
  category: string;
  warehouse: string;
  stock: number;
  safetyStock: number;
  unit: string;
}

interface PoSummary {
  totalCount: number;
  totalAmount: number;
  pendingCount: number;
  purchasingCount: number;
  arrivedCount: number;
  completedCount: number;
  closedCount: number;
  supplierCount: number;
  avgOnTimeRate: number;
}

const PO_BADGE_CLASS: Record<string, string> = {
  PENDING_AUDIT: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  PURCHASING: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  ARRIVED: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  COMPLETED: "bg-slate-500/15 text-slate-500 border-slate-500/30",
  CLOSED: "bg-rose-500/15 text-rose-500 border-rose-500/30",
};

export default function AdminProcurementPage() {
  const [pos, setPos] = useState<PoRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [summary, setSummary] = useState<PoSummary>({
    totalCount: 0,
    totalAmount: 0,
    pendingCount: 0,
    purchasingCount: 0,
    arrivedCount: 0,
    completedCount: 0,
    closedCount: 0,
    supplierCount: 0,
    avgOnTimeRate: 0,
  });

  const [statusTab, setStatusTab] = useState("ALL");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // 新建采购单弹窗
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    materialName: "",
    supplierId: "",
    category: "",
    quantity: "500",
    unit: "件",
    amount: "32000",
    expectedDate: "2027-01-12",
  });
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // 到货入库弹窗
  const [receivingPo, setReceivingPo] = useState<PoRow | null>(null);
  const [targetProductId, setTargetProductId] = useState("");
  const [receiveQty, setReceiveQty] = useState("");
  const [receiveOperator, setReceiveOperator] = useState("陈仓管");
  const [receiveSubmitting, setReceiveSubmitting] = useState(false);
  const [receiveError, setReceiveError] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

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
      if (statusTab !== "ALL") params.set("status", statusTab);
      if (query.trim()) params.set("q", query.trim());

      const res = await fetch(`/api/procurement?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "加载采购订单失败");
        return;
      }
      setPos(data.purchaseOrders || []);
      setSuppliers(data.suppliers || []);
      setProducts(data.products || []);
      if (data.summary) setSummary(data.summary);
    } catch {
      showToast("error", "网络异常，无法获取采购订单");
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

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    if (!form.materialName.trim()) {
      setCreateError("请填写采购物料或补货商品名称");
      return;
    }

    setCreateSubmitting(true);
    try {
      const res = await fetch("/api/procurement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error || "提交采购单失败");
        return;
      }
      setShowAdd(false);
      setForm({
        materialName: "",
        supplierId: "",
        category: "",
        quantity: "500",
        unit: "件",
        amount: "32000",
        expectedDate: "2027-01-12",
      });
      showToast("success", `采购单 ${data.purchaseOrder.poNo} 已提交审批`);
      await load();
    } catch {
      setCreateError("网络异常，请重试");
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleStatusTransition(po: PoRow, nextStatus: string, successText: string) {
    setBusyId(po.id);
    try {
      const res = await fetch("/api/procurement", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: po.id, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "状态更新失败");
        return;
      }
      showToast("success", `${po.poNo} ${successText}`);
      await load();
    } catch {
      showToast("error", "网络异常，操作失败");
    } finally {
      setBusyId(null);
    }
  }

  function openReceiveModal(po: PoRow) {
    setReceivingPo(po);
    setReceiveQty(String(po.quantity));
    setReceiveError(null);
    const matched =
      products.find(
        (p) => po.materialName.includes(p.name) || p.name.includes(po.materialName)
      ) ||
      products.find((p) => p.category === po.category) ||
      products[0];
    setTargetProductId(matched?.id || "");
  }

  async function handleConfirmReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingPo) return;
    setReceiveError(null);
    const qty = Math.trunc(Number(receiveQty));
    if (!Number.isFinite(qty) || qty <= 0) {
      setReceiveError("实际入库数量必须为正整数");
      return;
    }

    setReceiveSubmitting(true);
    try {
      const res = await fetch("/api/procurement", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: receivingPo.id,
          status: "ARRIVED",
          targetProductId: targetProductId || undefined,
          receiveQuantity: qty,
          operator: receiveOperator.trim() || "陈仓管",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReceiveError(data.error || "到货入库失败");
        return;
      }

      const ledgerInfo = data.ledger
        ? `，已写入库存流水 ${data.ledger.ledgerNo}（+${data.ledger.delta}，结存 ${data.ledger.balanceAfter}）`
        : "";
      showToast("success", `采购单 ${receivingPo.poNo} 已到货入库${ledgerInfo}`);
      setReceivingPo(null);
      await load();
    } catch {
      setReceiveError("网络异常，请重试");
    } finally {
      setReceiveSubmitting(false);
    }
  }

  const tabs = [
    { key: "ALL", label: "全部", count: summary.totalCount },
    { key: "PENDING_AUDIT", label: "待审批", count: summary.pendingCount },
    { key: "PURCHASING", label: "采购中", count: summary.purchasingCount },
    { key: "ARRIVED", label: "已到货", count: summary.arrivedCount },
    { key: "COMPLETED", label: "已完成", count: summary.completedCount },
  ];

  const selectedProduct = products.find((p) => p.id === targetProductId);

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
          <div className="text-xs text-[var(--el-text-color-secondary)]">采购总金额</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {formatCurrency(summary.totalAmount)}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            共 {summary.totalCount} 笔采购单
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">待审批采购单</div>
          <div className="text-xl font-bold text-amber-500 mt-1">{summary.pendingCount} 单</div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            采购中 {summary.purchasingCount} 单待到货
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">合作供应商总数</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {summary.supplierCount} 家
          </div>
          <div className="text-xs text-emerald-500 mt-1">已到货 {summary.arrivedCount} · 已完成 {summary.completedCount}</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">平均到货及时率</div>
          <div className="text-xl font-bold text-[#409eff] mt-1">{summary.avgOnTimeRate}%</div>
          <div className="text-xs text-emerald-500 mt-1">到货自动联动库存与流水</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 采购订单列表 */}
        <div className="saas-card p-5 lg:col-span-8 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">
                采购订单与审批入库闭环
              </h3>
              <p className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
                待审批 → 批准采购 → 确认到货入库（事务内自动补货并记入库存流水） → 验收结单
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setShowAdd(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] text-white text-xs font-medium transition shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              新建采购单
            </button>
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

            <div className="relative w-full md:w-56">
              <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜单号 / 物料 / 供应商..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                <tr>
                  <th className="p-2.5">采购单号</th>
                  <th className="p-2.5">供应商</th>
                  <th className="p-2.5">物料 / 商品名称</th>
                  <th className="p-2.5">数量</th>
                  <th className="p-2.5">预计到货</th>
                  <th className="p-2.5">金额</th>
                  <th className="p-2.5">状态</th>
                  <th className="p-2.5 text-right">流转操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--el-border-color-light)]">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                      正在加载采购订单...
                    </td>
                  </tr>
                ) : pos.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                      当前筛选条件下暂无采购订单
                    </td>
                  </tr>
                ) : (
                  pos.map((po) => {
                    const st = PO_STATUS_LABEL[po.status] || { label: po.status, color: "" };
                    const badgeCls =
                      PO_BADGE_CLASS[po.status] ||
                      "bg-slate-500/15 text-slate-500 border-slate-500/30";
                    const isBusy = busyId === po.id;
                    return (
                      <tr key={po.id} className="hover:bg-[var(--el-fill-color-light)] transition">
                        <td className="p-2.5 font-mono text-[#409eff] whitespace-nowrap">
                          {po.poNo}
                        </td>
                        <td className="p-2.5 text-[var(--el-text-color-regular)]">
                          {po.supplier.name}
                        </td>
                        <td className="p-2.5 font-medium text-[var(--el-text-color-primary)]">
                          <div>{po.materialName}</div>
                          <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                            {po.category}
                          </div>
                        </td>
                        <td className="p-2.5 text-[var(--el-text-color-regular)] whitespace-nowrap">
                          {po.quantity.toLocaleString()} {po.unit}
                        </td>
                        <td className="p-2.5 text-[var(--el-text-color-secondary)] whitespace-nowrap">
                          {po.expectedDate}
                        </td>
                        <td className="p-2.5 font-semibold text-[var(--el-text-color-primary)] whitespace-nowrap">
                          {formatCurrency(po.amount)}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded border ${badgeCls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap space-x-2">
                          {po.status === "PENDING_AUDIT" && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleStatusTransition(po, "PURCHASING", "已批准进入采购中")
                                }
                                className="text-[#409eff] hover:underline font-medium disabled:opacity-50"
                              >
                                批准采购
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleStatusTransition(po, "CLOSED", "已驳回关闭")
                                }
                                className="text-rose-500 hover:underline disabled:opacity-50"
                              >
                                驳回
                              </button>
                            </>
                          )}
                          {po.status === "PURCHASING" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openReceiveModal(po)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 hover:bg-emerald-500/25 font-medium disabled:opacity-50"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              确认到货入库
                            </button>
                          )}
                          {po.status === "ARRIVED" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleStatusTransition(po, "COMPLETED", "已验收结单")
                              }
                              className="text-[#409eff] hover:underline font-medium disabled:opacity-50"
                            >
                              验收结单
                            </button>
                          )}
                          {(po.status === "COMPLETED" || po.status === "CLOSED") && (
                            <span className="text-[var(--el-text-color-secondary)]">已归档</span>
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

        {/* 供应商评分排行 */}
        <div className="saas-card p-5 lg:col-span-4 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">
            供应商评分排行
          </h3>
          <div className="space-y-2.5">
            {suppliers.map((s, idx) => (
              <div
                key={s.id}
                className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-[#409eff] text-white font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--el-text-color-primary)] truncate">
                      {s.name}
                    </div>
                    <div className="text-[var(--el-text-color-secondary)]">
                      {s.category} · 准时率 {s.onTimeRate}%
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 font-bold text-amber-500 shrink-0">
                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                  {s.rating.toFixed(1)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 新建采购订单弹窗 */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                新建采购订单
              </h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="text-[var(--el-text-color-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs">
                {createError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                  采购物料 / 补货商品名称 *
                </label>
                <input
                  required
                  placeholder="例如：极简降噪蓝牙头戴耳机补货"
                  value={form.materialName}
                  onChange={(e) => setForm({ ...form, materialName: e.target.value })}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                />
              </div>

              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">选择供应商</label>
                <select
                  value={form.supplierId}
                  onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                >
                  <option value="">默认评分最高供应商</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">数量 *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">单位</label>
                  <input
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    金额(元) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                  预计到货日期
                </label>
                <input
                  type="date"
                  value={form.expectedDate}
                  onChange={(e) => setForm({ ...form, expectedDate: e.target.value })}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={createSubmitting}
                className="px-4 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-60 text-white text-xs font-medium"
              >
                {createSubmitting ? "提交中..." : "提交审批"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 确认到货入库弹窗 */}
      {receivingPo && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReceive}
            className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                确认到货入库
              </h3>
              <button
                type="button"
                onClick={() => setReceivingPo(null)}
                className="text-[var(--el-text-color-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">采购单号</span>
                <span className="font-mono font-semibold text-[#409eff]">{receivingPo.poNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">采购物料</span>
                <span className="font-medium text-[var(--el-text-color-primary)]">
                  {receivingPo.materialName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--el-text-color-secondary)]">供应商</span>
                <span className="text-[var(--el-text-color-regular)]">
                  {receivingPo.supplier.name}
                </span>
              </div>
            </div>

            {receiveError && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs">
                {receiveError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                  入库目标商品 SKU（事务内自动累加库存并写入流水）
                </label>
                <select
                  value={targetProductId}
                  onChange={(e) => setTargetProductId(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.skuCode}] {p.name}（当前 {p.stock}/{p.safetyStock} · {p.warehouse}）
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    实收数量 *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={receiveQty}
                    onChange={(e) => setReceiveQty(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    验收仓管员
                  </label>
                  <input
                    value={receiveOperator}
                    onChange={(e) => setReceiveOperator(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              </div>

              {selectedProduct && (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 text-[11px]">
                  入库后【{selectedProduct.name}】预计结存：
                  <span className="font-bold ml-1">
                    {selectedProduct.stock + Math.max(0, Math.trunc(Number(receiveQty) || 0))}{" "}
                    {selectedProduct.unit}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReceivingPo(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={receiveSubmitting}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-medium"
              >
                {receiveSubmitting ? "入库处理中..." : "确认入库并记账"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
