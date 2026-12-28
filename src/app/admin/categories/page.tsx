"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FolderTree,
  Layers,
  Loader2,
  Package,
  Plus,
  Search,
  Trash2,
  X,
  AlertCircle,
  AlertTriangle,
} from "lucide-react";

interface CategoryRow {
  id: string;
  name: string;
  code: string;
  parentName: string;
  sortOrder: number;
  status: "ACTIVE" | "HIDDEN";
  productCount: number;
  onSaleCount: number;
  createdAt: string;
}

interface Summary {
  total: number;
  active: number;
  hidden: number;
  totalProducts: number;
}

interface CategoryFormState {
  id?: string;
  name: string;
  code: string;
  parentName: string;
  sortOrder: string;
  status: "ACTIVE" | "HIDDEN";
}

const EMPTY_FORM: CategoryFormState = {
  name: "",
  code: "",
  parentName: "服饰鞋包",
  sortOrder: "10",
  status: "ACTIVE",
};

const INPUT_CLASS =
  "w-full px-3 py-2 text-sm rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff]";

export default function AdminCategoriesPage() {
  const [items, setItems] = useState<CategoryRow[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, active: 0, hidden: 0, totalProducts: 0 });
  const [parentNames, setParentNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ status?: number; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [parentFilter, setParentFilter] = useState("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CategoryFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<CategoryRow | null>(null);

  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      loadAbortRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const load = useCallback(async () => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const seq = ++loadSeqRef.current;

    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (parentFilter !== "ALL") params.set("parentName", parentFilter);

      const res = await fetch(`/api/catalog/categories?${params.toString()}`, { signal: controller.signal });
      const data = await res.json();
      if (seq !== loadSeqRef.current) return;
      if (!res.ok) {
        const msg = data.error || "加载分类列表失败";
        setLoadError({ status: res.status, message: msg });
        showToast("error", msg);
        return;
      }
      setItems(data.categories || []);
      setSummary(data.summary || { total: 0, active: 0, hidden: 0, totalProducts: 0 });
      setParentNames(data.parentNames || []);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq !== loadSeqRef.current) return;
      setLoadError({ message: "网络异常，加载分类列表失败" });
      showToast("error", "网络异常，加载分类列表失败");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [q, statusFilter, parentFilter, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditingId(null);
    const maxSort = items.reduce((max, c) => Math.max(max, c.sortOrder), 0);
    setForm({ ...EMPTY_FORM, sortOrder: String(maxSort + 1) });
    setModalOpen(true);
  }

  function openEdit(row: CategoryRow) {
    setEditingId(row.id);
    setForm({
      id: row.id,
      name: row.name,
      code: row.code,
      parentName: row.parentName,
      sortOrder: String(row.sortOrder),
      status: row.status,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast("error", "请输入分类名称");
      return;
    }
    const sortNum = Number(form.sortOrder);
    if (!Number.isInteger(sortNum) || sortNum < 0) {
      showToast("error", "排序值必须为大于等于 0 的整数");
      return;
    }

    setSaving(true);
    try {
      const method = editingId ? "PUT" : "POST";
      const res = await fetch("/api/catalog/categories", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          name: form.name.trim(),
          code: form.code.trim() || undefined,
          parentName: form.parentName.trim() || "顶级分类",
          sortOrder: sortNum,
          status: form.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "保存分类失败");
        return;
      }
      setModalOpen(false);
      showToast("success", editingId ? "商品分类已更新" : "商品分类已创建");
      load();
    } catch {
      showToast("error", "网络异常，保存分类失败");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(row: CategoryRow) {
    const nextStatus = row.status === "ACTIVE" ? "HIDDEN" : "ACTIVE";
    try {
      const res = await fetch("/api/catalog/categories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "状态切换失败");
        return;
      }
      showToast("success", `分类【${row.name}】已${nextStatus === "ACTIVE" ? "启用显示" : "隐藏"}`);
      load();
    } catch {
      showToast("error", "网络异常，状态切换失败");
    }
  }

  async function adjustSort(row: CategoryRow, delta: number) {
    const nextOrder = Math.max(0, row.sortOrder + delta);
    if (nextOrder === row.sortOrder) return;
    try {
      const res = await fetch("/api/catalog/categories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, sortOrder: nextOrder }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "排序调整失败");
        return;
      }
      showToast("success", `分类【${row.name}】排序已调整为 ${nextOrder}`);
      load();
    } catch {
      showToast("error", "网络异常，排序调整失败");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/catalog/categories?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "删除分类失败");
        setDeleteTarget(null);
        return;
      }
      showToast("success", `分类【${deleteTarget.name}】已删除`);
      setDeleteTarget(null);
      load();
    } catch {
      showToast("error", "网络异常，删除分类失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm ${
            feedback.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
              : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "全部分类", value: summary.total, icon: FolderTree, accent: "text-[#409eff]" },
          { label: "前台显示中", value: summary.active, icon: Eye, accent: "text-emerald-500" },
          { label: "已隐藏分类", value: summary.hidden, icon: EyeOff, accent: "text-amber-500" },
          { label: "覆盖商品 SKU", value: summary.totalProducts, icon: Package, accent: "text-indigo-500" },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="saas-card p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-[var(--el-text-color-secondary)]">{card.label}</div>
                <div className="text-2xl font-bold mt-1 text-[var(--el-text-color-primary)]">{card.value}</div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-[var(--el-fill-color-light)] flex items-center justify-center">
                <Icon className={`w-5 h-5 ${card.accent}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Card */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FolderTree className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">商品分类管理</h2>
              <p className="text-xs text-[var(--el-text-color-secondary)]">
                维护类目层级、排序与前台显隐；删除前自动校验关联商品
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/catalog/export?type=categories"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs font-medium text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff] transition"
            >
              <Download className="w-3.5 h-3.5" />
              导出 CSV
            </a>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:opacity-90 transition"
            >
              <Plus className="w-4 h-4" />
              新增分类
            </button>
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "ALL", label: `全部 (${summary.total})` },
              { key: "ACTIVE", label: `显示中 (${summary.active})` },
              { key: "HIDDEN", label: `已隐藏 (${summary.hidden})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  statusFilter === tab.key
                    ? "bg-[#409eff] text-white"
                    : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] hover:text-[#409eff]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={parentFilter}
              onChange={(e) => setParentFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
            >
              <option value="ALL">全部上级类目</option>
              {parentNames.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-[var(--el-text-color-secondary)] absolute left-3 top-2.5" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索分类名 / 编码 / 上级类目"
                className="pl-9 pr-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff] w-full sm:w-60"
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-[var(--el-text-color-secondary)] text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-[#409eff]" />
              <span>正在加载商品分类...</span>
            </div>
          ) : loadError ? (
            <div className="py-14 px-4 flex flex-col items-center justify-center gap-3 text-center">
              <AlertTriangle className="w-8 h-8 text-amber-500" />
              <div className="text-sm font-medium text-[var(--el-text-color-primary)]">
                {loadError.status === 401
                  ? "当前未登录或会话已过期"
                  : loadError.status === 403
                  ? "当前账号缺少商品分类查看权限"
                  : "分类数据加载失败"}
              </div>
              <p className="text-xs text-[var(--el-text-color-secondary)] max-w-md">{loadError.message}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {loadError.status === 401 && (
                  <Link
                    href="/login?redirect=/admin/categories"
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#409eff] text-white hover:bg-[#337ecc] transition"
                  >
                    前往安全登录
                  </Link>
                )}
                <button
                  onClick={() => load()}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--el-border-color-light)] text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)] transition"
                >
                  重新加载
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 px-4 flex flex-col items-center justify-center gap-2.5 text-[var(--el-text-color-secondary)] text-sm">
              <Layers className="w-8 h-8 opacity-40" />
              <span>暂无符合条件的商品分类</span>
              {(q.trim() || statusFilter !== "ALL" || parentFilter !== "ALL") && (
                <button
                  onClick={() => {
                    setQ("");
                    setStatusFilter("ALL");
                    setParentFilter("ALL");
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs border border-[var(--el-border-color-light)] text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)] transition"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)] text-xs">
                <tr>
                  <th className="p-3">分类编码</th>
                  <th className="p-3">分类名称</th>
                  <th className="p-3">上级类目</th>
                  <th className="p-3">排序权重</th>
                  <th className="p-3">关联商品（在售 / 总计）</th>
                  <th className="p-3">前台状态</th>
                  <th className="p-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--el-border-color-light)]">
                {items.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--el-fill-color-light)] transition-colors">
                    <td className="p-3 font-mono text-xs text-[#409eff]">{c.code}</td>
                    <td className="p-3 font-medium text-[var(--el-text-color-primary)]">{c.name}</td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{c.parentName}</td>
                    <td className="p-3">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="font-mono text-xs px-2 py-0.5 rounded bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)]">
                          {c.sortOrder}
                        </span>
                        <button
                          type="button"
                          title="排序前移 (-1)"
                          onClick={() => adjustSort(c, -1)}
                          disabled={c.sortOrder <= 0}
                          className="p-1 rounded hover:bg-[var(--el-border-color-light)] text-[var(--el-text-color-secondary)] disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="排序后移 (+1)"
                          onClick={() => adjustSort(c, 1)}
                          className="p-1 rounded hover:bg-[var(--el-border-color-light)] text-[var(--el-text-color-secondary)]"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="p-3">
                      <Link
                        href={`/admin/products?category=${encodeURIComponent(c.name)}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#409eff] hover:underline"
                      >
                        <span>{c.onSaleCount}</span>
                        <span className="text-[var(--el-text-color-secondary)]">/ {c.productCount} 款</span>
                      </Link>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded border text-xs ${
                          c.status === "ACTIVE"
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                            : "bg-slate-500/10 text-[var(--el-text-color-secondary)] border-[var(--el-border-color-light)]"
                        }`}
                      >
                        {c.status === "ACTIVE" ? "显示中" : "已隐藏"}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-2.5 text-xs">
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="inline-flex items-center gap-1 text-[#409eff] hover:underline"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStatus(c)}
                          className="text-[var(--el-text-color-regular)] hover:text-[#409eff] hover:underline"
                        >
                          {c.status === "ACTIVE" ? "隐藏" : "启用"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          className="inline-flex items-center gap-1 text-rose-500 hover:underline"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="saas-card max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                {editingId ? "编辑商品分类" : "新增商品分类"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-[var(--el-text-color-secondary)] hover:text-[var(--el-text-color-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">分类名称 *</label>
                <input
                  required
                  placeholder="例如：家居生活"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">
                    分类编码（留空自动生成）
                  </label>
                  <input
                    placeholder="如 CAT-HOME"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">上级类目</label>
                  <input
                    placeholder="如 服饰鞋包"
                    value={form.parentName}
                    onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">排序权重（越小越靠前）</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={form.sortOrder}
                    onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">前台状态</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as "ACTIVE" | "HIDDEN" })}
                    className={INPUT_CLASS}
                  >
                    <option value="ACTIVE">显示中</option>
                    <option value="HIDDEN">已隐藏</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingId ? "保存修改" : "确认创建"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="saas-card max-w-sm w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">确认删除分类？</h3>
            <p className="text-xs text-[var(--el-text-color-regular)] leading-relaxed">
              即将删除商品分类 <span className="font-semibold text-[var(--el-text-color-primary)]">【{deleteTarget.name}】</span>。
              {deleteTarget.productCount > 0 ? (
                <span className="block mt-2 text-rose-500 font-medium">
                  当前分类下仍关联 {deleteTarget.productCount} 款商品，系统将拦截删除操作，请先迁移商品分类。
                </span>
              ) : (
                "该分类下暂无关联商品，删除后不可恢复。"
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500 text-white text-xs font-medium hover:opacity-90 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
