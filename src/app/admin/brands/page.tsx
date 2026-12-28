"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  LayoutGrid,
  List,
  Loader2,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Tag,
  Trash2,
  TrendingUp,
  X,
  AlertTriangle,
} from "lucide-react";

interface BrandRow {
  id: string;
  name: string;
  logoEmoji: string;
  origin: string;
  description: string;
  status: "ACTIVE" | "DISABLED";
  productCount: number;
  onSaleCount: number;
  totalStock: number;
  totalSales: number;
  createdAt: string;
}

interface Summary {
  total: number;
  active: number;
  disabled: number;
  totalOnSaleProducts: number;
  totalSales: number;
}

interface BrandFormState {
  name: string;
  logoEmoji: string;
  origin: string;
  description: string;
  status: "ACTIVE" | "DISABLED";
}

const EMPTY_FORM: BrandFormState = {
  name: "",
  logoEmoji: "🏷️",
  origin: "上海",
  description: "",
  status: "ACTIVE",
};

const EMOJI_PRESETS = ["✨", "🌲", "⚡", "🎧", "🏷️", "👟", "👜", "🧥", "⌚", "📱", "🏠", "💎"];

const INPUT_CLASS =
  "w-full px-3 py-2 text-sm rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff]";

export default function AdminBrandsPage() {
  const [items, setItems] = useState<BrandRow[]>([]);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    active: 0,
    disabled: 0,
    totalOnSaleProducts: 0,
    totalSales: 0,
  });
  const [origins, setOrigins] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ status?: number; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const [viewMode, setViewMode] = useState<"card" | "table">("card");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [originFilter, setOriginFilter] = useState("ALL");
  const [productFilter, setProductFilter] = useState("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<BrandFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<BrandRow | null>(null);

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
      if (originFilter !== "ALL") params.set("origin", originFilter);
      if (productFilter !== "ALL") params.set("productFilter", productFilter);

      const res = await fetch(`/api/catalog/brands?${params.toString()}`, { signal: controller.signal });
      const data = await res.json();
      if (seq !== loadSeqRef.current) return;
      if (!res.ok) {
        const msg = data.error || "加载品牌列表失败";
        setLoadError({ status: res.status, message: msg });
        showToast("error", msg);
        return;
      }
      setItems(data.brands || []);
      setSummary(
        data.summary || {
          total: 0,
          active: 0,
          disabled: 0,
          totalOnSaleProducts: 0,
          totalSales: 0,
        }
      );
      setOrigins(data.origins || []);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq !== loadSeqRef.current) return;
      setLoadError({ message: "网络异常，加载品牌列表失败" });
      showToast("error", "网络异常，加载品牌列表失败");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [q, statusFilter, originFilter, productFilter, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }

  function openEdit(row: BrandRow) {
    setEditingId(row.id);
    setForm({
      name: row.name,
      logoEmoji: row.logoEmoji,
      origin: row.origin,
      description: row.description,
      status: row.status,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast("error", "请输入品牌名称");
      return;
    }

    setSaving(true);
    try {
      const method = editingId ? "PUT" : "POST";
      const res = await fetch("/api/catalog/brands", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          name: form.name.trim(),
          logoEmoji: form.logoEmoji.trim() || "🏷️",
          origin: form.origin.trim() || "中国",
          description: form.description.trim(),
          status: form.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "保存品牌失败");
        return;
      }
      setModalOpen(false);
      showToast("success", editingId ? "品牌信息已更新" : "品牌已创建");
      load();
    } catch {
      showToast("error", "网络异常，保存品牌失败");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(row: BrandRow) {
    const nextStatus = row.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    try {
      const res = await fetch("/api/catalog/brands", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "状态切换失败");
        return;
      }
      showToast("success", `品牌【${row.name}】已${nextStatus === "ACTIVE" ? "启用" : "停用"}`);
      load();
    } catch {
      showToast("error", "网络异常，状态切换失败");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/catalog/brands?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "删除品牌失败");
        setDeleteTarget(null);
        return;
      }
      showToast("success", `品牌【${deleteTarget.name}】已删除`);
      setDeleteTarget(null);
      load();
    } catch {
      showToast("error", "网络异常，删除品牌失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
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
          { label: "合作品牌总数", value: summary.total, icon: Tag, accent: "text-[#409eff]" },
          { label: "启用品牌数", value: summary.active, icon: CheckCircle2, accent: "text-emerald-500" },
          { label: "在售商品覆盖", value: summary.totalOnSaleProducts, icon: ShoppingBag, accent: "text-indigo-500" },
          { label: "品牌累计销量", value: summary.totalSales.toLocaleString(), icon: TrendingUp, accent: "text-amber-500" },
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

      {/* Header + Toolbar */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Tag className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">品牌管理</h2>
              <p className="text-xs text-[var(--el-text-color-secondary)]">
                支持卡片/表格双视图切换、品牌档案维护及按在售商品数筛选
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Dual View Switcher */}
            <div className="inline-flex rounded-lg border border-[var(--el-border-color-light)] p-0.5 bg-[var(--el-fill-color-light)]">
              <button
                type="button"
                onClick={() => setViewMode("card")}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition ${
                  viewMode === "card"
                    ? "bg-[#409eff] text-white shadow-sm"
                    : "text-[var(--el-text-color-regular)]"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                卡片
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition ${
                  viewMode === "table"
                    ? "bg-[#409eff] text-white shadow-sm"
                    : "text-[var(--el-text-color-regular)]"
                }`}
              >
                <List className="w-3.5 h-3.5" />
                表格
              </button>
            </div>

            <a
              href="/api/catalog/export?type=brands"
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
              新增品牌
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "ALL", label: "全部在售覆盖" },
              { key: "HAS_ON_SALE", label: "有在售商品 (>0)" },
              { key: "HIGH_COVERAGE", label: "主力品牌 (≥2款)" },
              { key: "NO_ON_SALE", label: "暂无在售 (0款)" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setProductFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  productFilter === tab.key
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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
            >
              <option value="ALL">全部状态</option>
              <option value="ACTIVE">启用中</option>
              <option value="DISABLED">已停用</option>
            </select>

            <select
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
            >
              <option value="ALL">全部产地</option>
              {origins.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-[var(--el-text-color-secondary)] absolute left-3 top-2.5" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索品牌名 / 产地 / 简介"
                className="pl-9 pr-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff] w-full sm:w-56"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Content Area */}
      {loading ? (
        <div className="saas-card py-16 flex flex-col items-center justify-center gap-2 text-[var(--el-text-color-secondary)] text-sm">
          <Loader2 className="w-6 h-6 animate-spin text-[#409eff]" />
          <span>正在加载品牌数据...</span>
        </div>
      ) : loadError ? (
        <div className="saas-card py-14 px-4 flex flex-col items-center justify-center gap-3 text-center">
          <AlertTriangle className="w-8 h-8 text-amber-500" />
          <div className="text-sm font-medium text-[var(--el-text-color-primary)]">
            {loadError.status === 401
              ? "当前未登录或会话已过期"
              : loadError.status === 403
              ? "当前账号缺少品牌管理查看权限"
              : "品牌数据加载失败"}
          </div>
          <p className="text-xs text-[var(--el-text-color-secondary)] max-w-md">{loadError.message}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {loadError.status === 401 && (
              <Link
                href="/login?redirect=/admin/brands"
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
        <div className="saas-card py-16 px-4 flex flex-col items-center justify-center gap-2.5 text-[var(--el-text-color-secondary)] text-sm">
          <Package className="w-8 h-8 opacity-40" />
          <span>暂无符合筛选条件的品牌</span>
          {(q.trim() || statusFilter !== "ALL" || originFilter !== "ALL" || productFilter !== "ALL") && (
            <button
              onClick={() => {
                setQ("");
                setStatusFilter("ALL");
                setOriginFilter("ALL");
                setProductFilter("ALL");
              }}
              className="px-3 py-1.5 rounded-lg text-xs border border-[var(--el-border-color-light)] text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)] transition"
            >
              重置筛选条件
            </button>
          )}
        </div>
      ) : viewMode === "card" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {items.map((b) => (
            <div key={b.id} className="saas-card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-11 h-11 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-2xl">
                    {b.logoEmoji}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full border ${
                        b.onSaleCount > 0
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                          : "bg-slate-500/10 text-[var(--el-text-color-secondary)] border-[var(--el-border-color-light)]"
                      }`}
                    >
                      在售 {b.onSaleCount} 款
                    </span>
                    {b.status === "DISABLED" && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-500 border border-rose-500/25">
                        已停用
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="font-bold text-[var(--el-text-color-primary)]">{b.name}</div>
                  <div className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
                    产地 / 总部：{b.origin} · 全部 SKU：{b.productCount} 款
                  </div>
                </div>

                <p className="text-xs text-[var(--el-text-color-regular)] leading-relaxed min-h-[36px]">
                  {b.description || "平台精选合作品牌，品质溯源保障。"}
                </p>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--el-border-color-light)] text-xs">
                  <div>
                    <div className="text-[var(--el-text-color-secondary)]">总库存</div>
                    <div className="font-semibold text-[var(--el-text-color-primary)]">
                      {b.totalStock.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--el-text-color-secondary)]">累计销量</div>
                    <div className="font-semibold text-[var(--el-text-color-primary)]">
                      {b.totalSales.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--el-border-color-light)] text-xs">
                <Link
                  href={`/admin/products?brand=${encodeURIComponent(b.name)}`}
                  className="inline-flex items-center gap-1 text-[#409eff] hover:underline"
                >
                  查看商品
                  <ExternalLink className="w-3 h-3" />
                </Link>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => openEdit(b)}
                    className="text-[var(--el-text-color-regular)] hover:text-[#409eff]"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStatus(b)}
                    className="text-[var(--el-text-color-regular)] hover:text-[#409eff]"
                  >
                    {b.status === "ACTIVE" ? "停用" : "启用"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(b)}
                    className="text-rose-500 hover:underline"
                  >
                    删除
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="saas-card p-5 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)] text-xs">
              <tr>
                <th className="p-3">品牌</th>
                <th className="p-3">产地 / 总部</th>
                <th className="p-3">在售 / 全部商品</th>
                <th className="p-3">总库存</th>
                <th className="p-3">累计销量</th>
                <th className="p-3">状态</th>
                <th className="p-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--el-border-color-light)]">
              {items.map((b) => (
                <tr key={b.id} className="hover:bg-[var(--el-fill-color-light)] transition-colors">
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-blue-500/10 flex items-center justify-center text-lg">
                        {b.logoEmoji}
                      </div>
                      <div>
                        <div className="font-semibold text-[var(--el-text-color-primary)]">{b.name}</div>
                        <div className="text-xs text-[var(--el-text-color-secondary)] line-clamp-1 max-w-xs">
                          {b.description || "暂无简介"}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="p-3 text-[var(--el-text-color-regular)]">{b.origin}</td>
                  <td className="p-3">
                    <Link
                      href={`/admin/products?brand=${encodeURIComponent(b.name)}`}
                      className="text-xs font-semibold text-[#409eff] hover:underline"
                    >
                      {b.onSaleCount} / {b.productCount} 款
                    </Link>
                  </td>
                  <td className="p-3 text-[var(--el-text-color-regular)]">{b.totalStock.toLocaleString()}</td>
                  <td className="p-3 font-medium text-[var(--el-text-color-primary)]">
                    {b.totalSales.toLocaleString()}
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded border text-xs ${
                        b.status === "ACTIVE"
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                          : "bg-slate-500/10 text-[var(--el-text-color-secondary)] border-[var(--el-border-color-light)]"
                      }`}
                    >
                      {b.status === "ACTIVE" ? "启用中" : "已停用"}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => openEdit(b)}
                        className="inline-flex items-center gap-1 text-[#409eff] hover:underline"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(b)}
                        className="text-[var(--el-text-color-regular)] hover:text-[#409eff] hover:underline"
                      >
                        {b.status === "ACTIVE" ? "停用" : "启用"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(b)}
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
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="saas-card max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                {editingId ? "编辑品牌档案" : "新增合作品牌"}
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
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">品牌名称 *</label>
                <input
                  required
                  placeholder="请输入品牌名称"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">产地 / 总部</label>
                  <input
                    placeholder="如 上海"
                    value={form.origin}
                    onChange={(e) => setForm({ ...form, origin: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">状态</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as "ACTIVE" | "DISABLED" })}
                    className={INPUT_CLASS}
                  >
                    <option value="ACTIVE">启用中</option>
                    <option value="DISABLED">已停用</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">品牌图标 Emoji</label>
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  {EMOJI_PRESETS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setForm({ ...form, logoEmoji: em })}
                      className={`w-8 h-8 rounded-lg border text-base flex items-center justify-center transition ${
                        form.logoEmoji === em
                          ? "border-[#409eff] bg-blue-500/15"
                          : "border-[var(--el-border-color-light)] hover:border-[#409eff]"
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
                <input
                  placeholder="或自定义输入 Emoji"
                  value={form.logoEmoji}
                  onChange={(e) => setForm({ ...form, logoEmoji: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">品牌简介</label>
                <textarea
                  rows={3}
                  placeholder="简述品牌定位、主打品类与供应链优势"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className={INPUT_CLASS}
                />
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
            <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">确认删除品牌？</h3>
            <p className="text-xs text-[var(--el-text-color-regular)] leading-relaxed">
              即将删除品牌 <span className="font-semibold text-[var(--el-text-color-primary)]">【{deleteTarget.name}】</span>。
              {deleteTarget.productCount > 0 ? (
                <span className="block mt-2 text-rose-500 font-medium">
                  当前品牌下仍关联 {deleteTarget.productCount} 款商品，系统将拦截删除操作，请先迁移商品品牌。
                </span>
              ) : (
                "该品牌下暂无关联商品，删除后不可恢复。"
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500 text-white text-xs font-medium disabled:opacity-50"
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
