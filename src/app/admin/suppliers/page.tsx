"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  Plus,
  Search,
  Star,
  X,
  AlertCircle,
  Package,
} from "lucide-react";
import { formatCurrency, PO_STATUS_LABEL } from "@/lib/format";

interface SupplierPo {
  id: string;
  poNo: string;
  materialName: string;
  category: string;
  quantity: number;
  unit: string;
  amount: number;
  expectedDate: string;
  status: string;
  createdAt: string;
}

interface SupplierRow {
  id: string;
  name: string;
  category: string;
  rating: number;
  onTimeRate: number;
  contactName: string;
  contactPhone: string;
  createdAt: string;
  purchaseOrders: SupplierPo[];
  stats: {
    totalOrders: number;
    totalAmount: number;
    completedOrders: number;
    pendingOrders: number;
    inProgressOrders: number;
  };
}

interface SupplierSummary {
  supplierCount: number;
  avgRating: number;
  avgOnTimeRate: number;
  totalPoAmount: number;
}

interface SupplierFormState {
  name: string;
  category: string;
  contactName: string;
  contactPhone: string;
  rating: string;
  onTimeRate: string;
}

const EMPTY_FORM: SupplierFormState = {
  name: "",
  category: "成衣面料",
  contactName: "",
  contactPhone: "",
  rating: "95.0",
  onTimeRate: "96.0",
};

const PO_BADGE_CLASS: Record<string, string> = {
  PENDING_AUDIT: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  PURCHASING: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  ARRIVED: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  COMPLETED: "bg-slate-500/15 text-slate-500 border-slate-500/30",
  CLOSED: "bg-rose-500/15 text-rose-500 border-rose-500/30",
};

export default function AdminSuppliersPage() {
  const [items, setItems] = useState<SupplierRow[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [summary, setSummary] = useState<SupplierSummary>({
    supplierCount: 0,
    avgRating: 0,
    avgOnTimeRate: 0,
    totalPoAmount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [detailSupplier, setDetailSupplier] = useState<SupplierRow | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (selectedCategory !== "ALL") params.set("category", selectedCategory);
      const res = await fetch(`/api/warehouse/suppliers?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "加载供应商失败");
        return;
      }
      const nextItems: SupplierRow[] = data.items || [];
      setItems(nextItems);
      setCategories(data.categories || []);
      setSummary(
        data.summary || { supplierCount: 0, avgRating: 0, avgOnTimeRate: 0, totalPoAmount: 0 }
      );
      setDetailSupplier((prev) =>
        prev ? nextItems.find((s) => s.id === prev.id) || prev : null
      );
    } catch {
      showToast("error", "网络异常，无法获取供应商列表");
    } finally {
      setLoading(false);
    }
  }, [query, selectedCategory, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 150);
    return () => clearTimeout(timer);
  }, [load]);

  function openCreateModal() {
    setDetailSupplier(null);
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormError(null);
    setModalMode("create");
  }

  function openEditModal(s: SupplierRow) {
    setDetailSupplier(null);
    setForm({
      name: s.name,
      category: s.category,
      contactName: s.contactName,
      contactPhone: s.contactPhone,
      rating: String(s.rating),
      onTimeRate: String(s.onTimeRate),
    });
    setEditingId(s.id);
    setFormError(null);
    setModalMode("edit");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!form.name.trim() || !form.contactName.trim() || !form.contactPhone.trim()) {
      setFormError("请完整填写供应商名称、联系人及联系电话");
      return;
    }

    setSubmitting(true);
    try {
      const method = modalMode === "edit" ? "PATCH" : "POST";
      const payload =
        modalMode === "edit"
          ? { id: editingId, ...form }
          : { ...form };

      const res = await fetch("/api/warehouse/suppliers", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "保存失败");
        return;
      }

      setModalMode(null);
      setEditingId(null);
      setForm(EMPTY_FORM);
      showToast("success", modalMode === "edit" ? "供应商档案已更新" : "新供应商已建档");
      await load();
    } catch {
      setFormError("网络异常，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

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
          <div className="text-xs text-[var(--el-text-color-secondary)]">合作供应商总数</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {summary.supplierCount} 家
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            覆盖 {categories.length} 个主营品类
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">平均综合评分</div>
          <div className="text-xl font-bold text-amber-500 mt-1 flex items-center gap-1.5">
            <Star className="w-4 h-4 fill-amber-400" />
            {summary.avgRating.toFixed(1)}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">满分 100 分绩效考核</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">平均准时交付率</div>
          <div className="text-xl font-bold text-emerald-500 mt-1">
            {summary.avgOnTimeRate.toFixed(1)}%
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">SLA 目标 ≥ 95.0%</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">累计采购合作额</div>
          <div className="text-xl font-bold text-[#409eff] mt-1">
            {formatCurrency(summary.totalPoAmount)}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">关联历史采购订单汇总</div>
        </div>
      </div>

      {/* 主列表卡片 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#409eff] shrink-0" />
            <div>
              <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">
                供应商档案与绩效
              </h2>
              <p className="text-xs text-[var(--el-text-color-secondary)]">
                支持搜索、新增、编辑资料，点击行或「查看采购单」追溯历史合作与准时交付率
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] text-white text-xs font-medium transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            新增供应商
          </button>
        </div>

        {/* 搜索与品类筛选 */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索供应商名称、品类、联系人或电话..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {["ALL", ...categories].map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    active
                      ? "bg-[#409eff] text-white border-[#409eff]"
                      : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-[#409eff]"
                  }`}
                >
                  {cat === "ALL" ? "全部品类" : cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* 表格 */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
              <tr>
                <th className="p-3">供应商名称</th>
                <th className="p-3">主营品类</th>
                <th className="p-3">联系人</th>
                <th className="p-3">联系电话</th>
                <th className="p-3">综合评分</th>
                <th className="p-3">准时交付率</th>
                <th className="p-3">历史采购单</th>
                <th className="p-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--el-border-color-light)]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    正在加载供应商数据...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    暂无匹配的供应商记录
                  </td>
                </tr>
              ) : (
                items.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setDetailSupplier(s)}
                    className="hover:bg-[var(--el-fill-color-light)] cursor-pointer transition"
                  >
                    <td className="p-3 font-semibold text-[var(--el-text-color-primary)]">
                      {s.name}
                    </td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{s.category}</td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{s.contactName}</td>
                    <td className="p-3 font-mono text-[var(--el-text-color-secondary)]">
                      {s.contactPhone}
                    </td>
                    <td className="p-3">
                      <span className="inline-flex items-center gap-1 font-bold text-amber-500">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        {s.rating.toFixed(1)}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-2 min-w-[100px]">
                        <div className="flex-1 h-1.5 rounded-full bg-[var(--el-fill-color-light)] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              s.onTimeRate >= 95 ? "bg-emerald-500" : "bg-amber-500"
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, s.onTimeRate))}%` }}
                          />
                        </div>
                        <span className="font-medium text-emerald-500 shrink-0">
                          {s.onTimeRate.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-[var(--el-text-color-primary)]">
                        {s.stats.totalOrders} 单
                      </div>
                      <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                        {formatCurrency(s.stats.totalAmount)}
                      </div>
                    </td>
                    <td
                      className="p-3 text-right space-x-2 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setDetailSupplier(s)}
                        className="inline-flex items-center gap-1 text-[#409eff] hover:underline font-medium"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        采购单
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(s)}
                        className="inline-flex items-center gap-1 text-[var(--el-text-color-regular)] hover:text-[#409eff] font-medium"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        编辑
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 新增 / 编辑供应商弹窗 */}
      {modalMode && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                {modalMode === "edit" ? "编辑供应商档案" : "新增供应商"}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="text-[var(--el-text-color-secondary)] hover:text-[var(--el-text-color-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs">
                {formError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                  供应商公司名称 *
                </label>
                <input
                  required
                  placeholder="例如：杭州智造供应链有限公司"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                />
              </div>

              <div>
                <label className="block mb-1 text-[var(--el-text-color-secondary)]">主营品类</label>
                <input
                  placeholder="例如：成衣面料 / 电子元器件"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">联系人 *</label>
                  <input
                    required
                    placeholder="联系人姓名"
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    联系电话 *
                  </label>
                  <input
                    required
                    placeholder="138-xxxx-xxxx"
                    value={form.contactPhone}
                    onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    综合评分 (0-100)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={form.rating}
                    onChange={(e) => setForm({ ...form, rating: e.target.value })}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[var(--el-text-color-secondary)]">
                    准时交付率 (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={form.onTimeRate}
                    onChange={(e) => setForm({ ...form, onTimeRate: e.target.value })}
                    className="w-full px-3 py-2 border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-60 text-white text-xs font-medium"
              >
                {submitting ? "保存中..." : "保存"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 供应商历史采购单与绩效抽屉 */}
      {detailSupplier && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex justify-end"
          onClick={() => setDetailSupplier(null)}
        >
          <div
            className="w-full max-w-xl h-full bg-[var(--el-bg-color)] border-l border-[var(--el-border-color-light)] p-6 overflow-y-auto space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                  {detailSupplier.name}
                </h3>
                <p className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
                  主营品类：{detailSupplier.category} · 联系人：{detailSupplier.contactName}（
                  {detailSupplier.contactPhone}）
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(detailSupplier)}
                  className="px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff]"
                >
                  编辑资料
                </button>
                <button
                  type="button"
                  onClick={() => setDetailSupplier(null)}
                  className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 绩效指标卡 */}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]">
                <div className="text-[11px] text-[var(--el-text-color-secondary)]">准时交付率</div>
                <div className="text-lg font-bold text-emerald-500 mt-1">
                  {detailSupplier.onTimeRate.toFixed(1)}%
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--el-bg-color)] mt-1.5 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{ width: `${Math.min(100, detailSupplier.onTimeRate)}%` }}
                  />
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]">
                <div className="text-[11px] text-[var(--el-text-color-secondary)]">综合绩效评分</div>
                <div className="text-lg font-bold text-amber-500 mt-1 flex items-center gap-1">
                  <Star className="w-4 h-4 fill-amber-400" />
                  {detailSupplier.rating.toFixed(1)}
                </div>
                <div className="text-[11px] text-[var(--el-text-color-secondary)] mt-1">
                  {detailSupplier.rating >= 95 ? "S 级核心供应商" : "A 级优选供应商"}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]">
                <div className="text-[11px] text-[var(--el-text-color-secondary)]">累计采购额</div>
                <div className="text-base font-bold text-[#409eff] mt-1">
                  {formatCurrency(detailSupplier.stats.totalAmount)}
                </div>
                <div className="text-[11px] text-[var(--el-text-color-secondary)] mt-1">
                  共 {detailSupplier.stats.totalOrders} 笔 · 已履约 {detailSupplier.stats.completedOrders} 笔
                </div>
              </div>
            </div>

            {/* 历史采购单列表 */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--el-text-color-primary)]">
                <Package className="w-4 h-4 text-[#409eff]" />
                历史采购单记录（{detailSupplier.purchaseOrders.length}）
              </div>

              {detailSupplier.purchaseOrders.length === 0 ? (
                <div className="p-8 text-center rounded-lg border border-dashed border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-secondary)]">
                  该供应商暂无历史采购单
                </div>
              ) : (
                <div className="space-y-2.5">
                  {detailSupplier.purchaseOrders.map((po) => {
                    const st = PO_STATUS_LABEL[po.status] || { label: po.status, color: "" };
                    const badgeCls =
                      PO_BADGE_CLASS[po.status] ||
                      "bg-slate-500/15 text-slate-500 border-slate-500/30";
                    return (
                      <div
                        key={po.id}
                        className="p-3.5 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#409eff]">{po.poNo}</span>
                          <span className={`px-2 py-0.5 rounded border ${badgeCls}`}>
                            {st.label}
                          </span>
                        </div>
                        <div className="font-medium text-[var(--el-text-color-primary)]">
                          {po.materialName}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--el-text-color-secondary)]">
                          <span>
                            数量：{po.quantity.toLocaleString()} {po.unit}
                          </span>
                          <span>预计到货：{po.expectedDate}</span>
                          <span className="font-semibold text-[var(--el-text-color-primary)]">
                            {formatCurrency(po.amount)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
