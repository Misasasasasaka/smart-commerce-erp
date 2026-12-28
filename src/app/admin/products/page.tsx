"use client";

import Link from "next/link";
import { useAccessibleDialog } from "@/hooks/useAccessibleDialog";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  Loader2,
  Package,
  PackageX,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";

interface Product {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  brand: string;
  spec: string;
  warehouse: string;
  price: number;
  originalPrice: number;
  costPrice: number;
  stock: number;
  safetyStock: number;
  unit: string;
  totalSales: number;
  status: string;
  imageEmoji: string;
  description: string;
  updatedAt: string;
}

interface ProductFormState {
  skuCode: string;
  name: string;
  category: string;
  brand: string;
  spec: string;
  warehouse: string;
  unit: string;
  price: string;
  originalPrice: string;
  costPrice: string;
  stock: string;
  safetyStock: string;
  status: string;
  imageEmoji: string;
  description: string;
}

const STATUS_TABS = [
  { key: "ALL", label: "全部" },
  { key: "ON_SALE", label: "上架中" },
  { key: "OFF_SALE", label: "已下架" },
  { key: "PENDING_AUDIT", label: "审核中" },
  { key: "VIOLATION", label: "违规下架" },
];

const DARK_SAFE_STATUS: Record<string, { label: string; cls: string }> = {
  ON_SALE: {
    label: "上架中",
    cls: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
  },
  OFF_SALE: {
    label: "已下架",
    cls: "bg-slate-500/10 text-[var(--el-text-color-secondary)] border-[var(--el-border-color-light)]",
  },
  VIOLATION: {
    label: "违规下架",
    cls: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25",
  },
  PENDING_AUDIT: {
    label: "审核中",
    cls: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25",
  },
  AUDIT_FAILED: {
    label: "审核失败",
    cls: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/25",
  },
  AUDIT_PASSED: {
    label: "审核通过",
    cls: "bg-blue-500/10 text-[#409eff] border-blue-500/25",
  },
};

const EMOJI_CHOICES = ["🛍️", "👞", "🧥", "👟", "👖", "👗", "🎧", "⌨️", "🎒", "👕", "⌚", "📱"];

const EMPTY_FORM: ProductFormState = {
  skuCode: "",
  name: "",
  category: "鞋靴",
  brand: "智联优品",
  spec: "默认/均码",
  warehouse: "主仓库",
  unit: "件",
  price: "169",
  originalPrice: "259",
  costPrice: "85",
  stock: "200",
  safetyStock: "100",
  status: "ON_SALE",
  imageEmoji: "🛍️",
  description: "",
};

const INPUT_CLASS =
  "w-full px-3 py-2 text-sm rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff]";

const FILTER_INPUT_CLASS =
  "px-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff]";

export default function AdminProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [categories, setCategories] = useState<string[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [warehouses, setWarehouses] = useState<string[]>(["主仓库", "成品仓", "辅材仓"]);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [outOfStockCount, setOutOfStockCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ status?: number; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Filters
  const [status, setStatus] = useState("ALL");
  const [q, setQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [brandFilter, setBrandFilter] = useState("ALL");
  const [stockAlert, setStockAlert] = useState("ALL");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState("newest");
  const [filtersReady, setFiltersReady] = useState(false);

  // Selection & Batch
  const [selected, setSelected] = useState<string[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchEnablePrice, setBatchEnablePrice] = useState(true);
  const [batchPriceMode, setBatchPriceMode] = useState<"SET" | "INCREASE" | "DECREASE" | "PERCENT">("PERCENT");
  const [batchPriceValue, setBatchPriceValue] = useState("90");
  const [batchEnableStock, setBatchEnableStock] = useState(false);
  const [batchStockMode, setBatchStockMode] = useState<"SET" | "ADD" | "SUBTRACT">("ADD");
  const [batchStockValue, setBatchStockValue] = useState("50");

  // Drawer (Create / Edit) + Optimistic Stock Guard + AI Session Binding
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingInitialStock, setEditingInitialStock] = useState<number | null>(null);
  const [editingInitialUpdatedAt, setEditingInitialUpdatedAt] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [aiGenerating, setAiGenerating] = useState(false);

  // Refs for race-condition protection & AI editor-session isolation
  const loadAbortRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);
  const editorSessionRef = useRef(0);
  const aiAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  // Toast
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      loadAbortRef.current?.abort();
      aiAbortRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Read initial ?brand= / ?category= query params safely on client mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const b = sp.get("brand");
      const c = sp.get("category");
      if (b) setBrandFilter(b);
      if (c) setCategoryFilter(c);
    }
    setFiltersReady(true);
  }, []);

  const buildFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (status !== "ALL") params.set("status", status);
    if (q.trim()) params.set("q", q.trim());
    if (categoryFilter !== "ALL") params.set("category", categoryFilter);
    if (brandFilter !== "ALL") params.set("brand", brandFilter);
    if (stockAlert !== "ALL") params.set("stockAlert", stockAlert);
    if (minPrice.trim()) params.set("minPrice", minPrice.trim());
    if (maxPrice.trim()) params.set("maxPrice", maxPrice.trim());
    if (sort !== "newest") params.set("sort", sort);
    return params;
  }, [status, q, categoryFilter, brandFilter, stockAlert, minPrice, maxPrice, sort]);

  const load = useCallback(async () => {
    if (!filtersReady) return;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const seq = ++loadSeqRef.current;

    setLoading(true);
    setLoadError(null);
    try {
      const params = buildFilterParams();
      params.set("scope", "admin");
      const res = await fetch(`/api/products?${params.toString()}`, { signal: controller.signal });
      const data = await res.json();
      if (seq !== loadSeqRef.current) return;

      if (!res.ok) {
        const msg = data.error || "加载商品列表失败";
        setLoadError({ status: res.status, message: msg });
        showToast("error", msg);
        return;
      }
      setProducts(data.products || []);
      setCounts(data.counts || {});
      setCategories(data.adminCategories || data.categories || []);
      setBrands(data.brands || []);
      if (Array.isArray(data.warehouses) && data.warehouses.length > 0) {
        setWarehouses(data.warehouses);
      }
      setLowStockCount(data.lowStockCount ?? 0);
      setOutOfStockCount(data.outOfStockCount ?? 0);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq !== loadSeqRef.current) return;
      setLoadError({ message: "网络异常，加载商品列表失败" });
      showToast("error", "网络异常，加载商品列表失败");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [filtersReady, buildFilterParams, showToast]);

  useEffect(() => {
    setSelected([]);
    load();
  }, [load]);

  function resetFilters() {
    setQ("");
    setStatus("ALL");
    setCategoryFilter("ALL");
    setBrandFilter("ALL");
    setStockAlert("ALL");
    setMinPrice("");
    setMaxPrice("");
    setSort("newest");
  }

  function invalidateEditorSession() {
    editorSessionRef.current += 1;
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiGenerating(false);
  }

  function closeDrawer() {
    invalidateEditorSession();
    setDrawerOpen(false);
  }

  const drawerDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: drawerOpen,
    canClose: !saving,
    onClose: closeDrawer,
  });

  const batchDialogRef = useAccessibleDialog<HTMLFormElement>({
    open: batchModalOpen,
    canClose: !saving,
    onClose: () => setBatchModalOpen(false),
  });

  const deleteDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: Boolean(deleteTarget),
    canClose: !saving,
    onClose: () => setDeleteTarget(null),
  });

  function openCreateDrawer() {
    invalidateEditorSession();
    setEditingId(null);
    setEditingInitialStock(null);
    setEditingInitialUpdatedAt(null);
    setForm({
      ...EMPTY_FORM,
      category: categories[0] || "鞋靴",
      brand: brands[0] || "智联优品",
      warehouse: warehouses[0] || "主仓库",
    });
    setDrawerOpen(true);
  }

  function openEditDrawer(p: Product) {
    invalidateEditorSession();
    setEditingId(p.id);
    setEditingInitialStock(p.stock);
    setEditingInitialUpdatedAt(p.updatedAt);
    setForm({
      skuCode: p.skuCode,
      name: p.name,
      category: p.category,
      brand: p.brand,
      spec: p.spec,
      warehouse: p.warehouse,
      unit: p.unit,
      price: String(p.price),
      originalPrice: String(p.originalPrice),
      costPrice: String(p.costPrice),
      stock: String(p.stock),
      safetyStock: String(p.safetyStock),
      status: p.status,
      imageEmoji: p.imageEmoji,
      description: p.description,
    });
    setDrawerOpen(true);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast("error", "请输入商品名称");
      return;
    }
    const price = Number(form.price);
    const originalPrice = Number(form.originalPrice || form.price);
    const costPrice = Number(form.costPrice || 0);
    const stock = Number(form.stock || 0);
    const safetyStock = Number(form.safetyStock || 0);

    if (
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(originalPrice) ||
      originalPrice < 0 ||
      !Number.isFinite(costPrice) ||
      costPrice < 0
    ) {
      showToast("error", "售价、原价、成本价必须为大于等于 0 的数字");
      return;
    }
    if (!Number.isInteger(stock) || stock < 0 || !Number.isInteger(safetyStock) || safetyStock < 0) {
      showToast("error", "库存和安全库存必须为大于等于 0 的整数");
      return;
    }

    const payload: Record<string, unknown> = {
      ...(editingId ? { id: editingId } : {}),
      skuCode: form.skuCode.trim() || undefined,
      name: form.name.trim(),
      category: form.category.trim() || "服饰鞋靴",
      brand: form.brand.trim() || "智联优品",
      spec: form.spec.trim() || "默认规格",
      warehouse: form.warehouse.trim() || "主仓库",
      unit: form.unit.trim() || "件",
      price,
      originalPrice,
      costPrice,
      safetyStock,
      status: form.status,
      imageEmoji: form.imageEmoji.trim() || "🛍️",
      description: form.description.trim(),
    };

    if (!editingId) {
      payload.stock = stock;
    } else if (editingInitialStock !== null && stock !== editingInitialStock) {
      // 仅当操作员显式修改了库存值时才提交 stock，并附带旧库存/版本做并发冲突校验
      payload.stock = stock;
      payload.expectedStock = editingInitialStock;
      if (editingInitialUpdatedAt) {
        payload.expectedUpdatedAt = editingInitialUpdatedAt;
      }
    }

    setSaving(true);
    try {
      const method = editingId ? "PUT" : "POST";
      const res = await fetch("/api/products", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && typeof data.currentStock === "number") {
          setEditingInitialStock(data.currentStock);
          if (typeof data.currentUpdatedAt === "string") {
            setEditingInitialUpdatedAt(data.currentUpdatedAt);
          }
          setForm((prev) => ({ ...prev, stock: String(data.currentStock) }));
          load();
        }
        showToast("error", data.error || "保存商品失败");
        return;
      }
      closeDrawer();
      showToast("success", editingId ? `商品【${form.name.trim()}】已更新` : `商品【${form.name.trim()}】已创建`);
      load();
    } catch {
      showToast("error", "网络异常，保存商品失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateAiCopy() {
    if (!form.name.trim()) {
      showToast("error", "请先填写商品名称，再生成 AI 卖点文案");
      return;
    }

    // 绑定当前商品编辑会话，若中途关闭抽屉或切换其他商品则丢弃旧异步响应
    const sessionId = editorSessionRef.current;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    const snapshotName = form.name.trim();
    const snapshotBrand = form.brand;
    const snapshotCategory = form.category;
    const snapshotSpec = form.spec;
    const snapshotPrice = form.price;
    const snapshotOriginalPrice = form.originalPrice;
    const snapshotWarehouse = form.warehouse;

    setAiGenerating(true);
    try {
      const prompt = `请为电商商品「${snapshotName}」（品牌：${snapshotBrand}，分类：${snapshotCategory}，规格：${snapshotSpec}，售价：¥${snapshotPrice}，原价：¥${snapshotOriginalPrice}）撰写一段 50-90 字的中文高转化卖点文案，突出核心材质/功能与性价比，直接输出文案正文。`;
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: prompt,
          pageContext: "商品管理",
        }),
        signal: controller.signal,
      });
      const data = await res.json();

      // 若在请求期间用户关闭了抽屉或切换到了其他商品，直接丢弃过期响应
      if (editorSessionRef.current !== sessionId) return;

      if (!res.ok) {
        showToast("error", data.error || "AI 文案生成失败");
        return;
      }

      if (data.mode === "llm" && typeof data.reply === "string" && data.reply.trim()) {
        setForm((prev) => ({ ...prev, description: data.reply.trim() }));
        showToast("success", `已通过 AI 模型（${data.model || "LLM"}）生成卖点文案`);
      } else {
        const discountHint =
          Number(snapshotOriginalPrice) > Number(snapshotPrice)
            ? `限时直降 ¥${Math.round(Number(snapshotOriginalPrice) - Number(snapshotPrice))}，`
            : "";
        const synthesized = `【${snapshotBrand}·${snapshotCategory}甄选】${snapshotName}（${snapshotSpec}），严选质感工艺打造，兼顾日常实用与舒适体验。${discountHint}到手价仅 ¥${snapshotPrice}，${snapshotWarehouse}现货直发，支持 7 天无理由退换。`;
        setForm((prev) => ({ ...prev, description: synthesized }));
        showToast("success", "已调用 /api/ai/chat（本地智能引擎模式）生成商品卖点文案");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (editorSessionRef.current !== sessionId) return;
      showToast("error", "调用 AI 文案接口失败，请稍后重试");
    } finally {
      if (editorSessionRef.current === sessionId) {
        setAiGenerating(false);
        if (aiAbortRef.current === controller) {
          aiAbortRef.current = null;
        }
      }
    }
  }

  async function batchStatusUpdate(nextStatus: string, targetIds?: string[]) {
    const ids = targetIds || selected;
    if (ids.length === 0) return;
    setSaving(true);
    try {
      const res = await fetch("/api/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "批量状态更新失败");
        return;
      }
      if (!targetIds) setSelected([]);
      showToast("success", `已更新 ${data.updated} 款商品状态`);
      load();
    } catch {
      showToast("error", "网络异常，状态更新失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleBatchAdjustSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selected.length === 0) return;
    if (!batchEnablePrice && !batchEnableStock) {
      showToast("error", "请至少勾选「批量改价」或「批量改库存」其中一项");
      return;
    }

    const payload: Record<string, unknown> = { ids: selected };
    if (batchEnablePrice) {
      const pv = Number(batchPriceValue);
      if (!Number.isFinite(pv) || pv < 0) {
        showToast("error", "调价数值不能为负数");
        return;
      }
      payload.priceMode = batchPriceMode;
      payload.priceValue = pv;
    }
    if (batchEnableStock) {
      const sv = Number(batchStockValue);
      if (!Number.isInteger(sv) || sv < 0) {
        showToast("error", "库存调整值必须为大于等于 0 的整数");
        return;
      }
      payload.stockMode = batchStockMode;
      payload.stockValue = sv;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "批量调价/改库存失败");
        return;
      }
      setBatchModalOpen(false);
      setSelected([]);
      showToast("success", `已批量更新 ${data.updated} 款商品并同步库存流水`);
      load();
    } catch {
      showToast("error", "网络异常，批量更新失败");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/products?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "删除商品失败");
        setDeleteTarget(null);
        return;
      }
      showToast("success", `商品【${deleteTarget.name}】已删除`);
      setDeleteTarget(null);
      setSelected((prev) => prev.filter((id) => id !== deleteTarget.id));
      load();
    } catch {
      showToast("error", "网络异常，删除商品失败");
    } finally {
      setSaving(false);
    }
  }

  function handleExportCsv() {
    const params = buildFilterParams();
    params.set("type", "products");
    if (selected.length > 0) {
      params.set("ids", selected.join(","));
    }
    window.location.href = `/api/catalog/export?${params.toString()}`;
    showToast("success", selected.length > 0 ? `正在导出已勾选的 ${selected.length} 款商品 CSV` : "正在导出当前筛选结果 CSV");
  }

  const parsedPrice = Number(form.price);
  const parsedCost = Number(form.costPrice);
  const grossMargin =
    Number.isFinite(parsedPrice) && parsedPrice > 0 && Number.isFinite(parsedCost) && parsedCost >= 0
      ? (((parsedPrice - parsedCost) / parsedPrice) * 100).toFixed(1)
      : "--";

  const isEditingStockChanged =
    editingId !== null && editingInitialStock !== null && Number(form.stock) !== editingInitialStock;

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

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "商品 SKU 总数", value: counts.ALL ?? 0, icon: Package, accent: "text-[#409eff]", onClick: () => { setStatus("ALL"); setStockAlert("ALL"); } },
          { label: "在售上架中", value: counts.ON_SALE ?? 0, icon: CheckCircle2, accent: "text-emerald-500", onClick: () => { setStatus("ON_SALE"); setStockAlert("ALL"); } },
          { label: "低于安全库存", value: lowStockCount, icon: AlertTriangle, accent: "text-amber-500", onClick: () => { setStatus("ALL"); setStockAlert("LOW"); } },
          { label: "已售罄 (0 库存)", value: outOfStockCount, icon: PackageX, accent: "text-rose-500", onClick: () => { setStatus("ALL"); setStockAlert("OUT"); } },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="saas-card p-4 flex items-center justify-between text-left hover:border-[#409eff] transition"
            >
              <div>
                <div className="text-xs text-[var(--el-text-color-secondary)]">{card.label}</div>
                <div className="text-2xl font-bold mt-1 text-[var(--el-text-color-primary)]">{card.value}</div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-[var(--el-fill-color-light)] flex items-center justify-center">
                <Icon className={`w-5 h-5 ${card.accent}`} />
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Card */}
      <div className="saas-card p-5 space-y-4">
        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCreateDrawer}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#409eff] hover:opacity-90 text-white text-xs font-medium shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              新增商品
            </button>
            <button
              type="button"
              onClick={() => batchStatusUpdate("ON_SALE")}
              disabled={selected.length === 0 || saving}
              className="px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff] disabled:opacity-40 transition"
            >
              批量上架 {selected.length > 0 ? `(${selected.length})` : ""}
            </button>
            <button
              type="button"
              onClick={() => batchStatusUpdate("OFF_SALE")}
              disabled={selected.length === 0 || saving}
              className="px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-rose-400 hover:text-rose-500 disabled:opacity-40 transition"
            >
              批量下架
            </button>
            <button
              type="button"
              onClick={() => setBatchModalOpen(true)}
              disabled={selected.length === 0 || saving}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff] disabled:opacity-40 transition"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              批量改价 / 改库存
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff] transition"
            >
              <Download className="w-3.5 h-3.5" />
              导出 CSV
            </button>
          </div>

          <div className="relative w-full sm:w-auto">
            <Search className="w-4 h-4 text-[var(--el-text-color-secondary)] absolute left-3 top-2.5" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索商品名称 / SKU / 规格 / 品牌 / 分类"
              className="pl-9 pr-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff] w-full sm:w-64"
            />
          </div>
        </div>

        {/* Multi-condition Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2 p-3 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={FILTER_INPUT_CLASS}
          >
            <option value="ALL">全部分类</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className={FILTER_INPUT_CLASS}
          >
            <option value="ALL">全部品牌</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={stockAlert}
            onChange={(e) => setStockAlert(e.target.value)}
            className={FILTER_INPUT_CLASS}
          >
            <option value="ALL">全部库存状态</option>
            <option value="LOW">低于安全库存</option>
            <option value="OUT">已售罄 (=0)</option>
            <option value="NORMAL">库存充足</option>
          </select>

          <input
            type="number"
            min={0}
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            placeholder="最低售价 (¥)"
            className={FILTER_INPUT_CLASS}
          />

          <input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="最高售价 (¥)"
            className={FILTER_INPUT_CLASS}
          />

          <select value={sort} onChange={(e) => setSort(e.target.value)} className={FILTER_INPUT_CLASS}>
            <option value="newest">最新创建</option>
            <option value="sales_desc">销量从高到低</option>
            <option value="price_asc">售价从低到高</option>
            <option value="price_desc">售价从高到低</option>
            <option value="stock_asc">库存从低到高</option>
          </select>

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff] transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            重置筛选
          </button>
        </div>

        {/* Status Tabs */}
        <div className="flex flex-wrap border-b border-[var(--el-border-color-light)] gap-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatus(t.key)}
              className={`px-4 py-2 text-xs font-medium rounded-t-lg transition ${
                status === t.key
                  ? "bg-[#409eff] text-white"
                  : "text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)]"
              }`}
            >
              {t.label} ({counts[t.key] ?? 0})
            </button>
          ))}
        </div>

        {/* Product Table */}
        <div className="overflow-x-auto">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-[var(--el-text-color-secondary)] text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-[#409eff]" />
              <span>正在加载商品列表...</span>
            </div>
          ) : loadError ? (
            <div className="py-14 px-4 flex flex-col items-center justify-center gap-3 text-center">
              <AlertTriangle className="w-8 h-8 text-amber-500" />
              <div className="text-sm font-medium text-[var(--el-text-color-primary)]">
                {loadError.status === 401
                  ? "当前未登录或会话已过期"
                  : loadError.status === 403
                  ? "当前账号缺少商品管理查看权限"
                  : "商品列表加载失败"}
              </div>
              <p className="text-xs text-[var(--el-text-color-secondary)] max-w-md">{loadError.message}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {loadError.status === 401 && (
                  <Link
                    href="/login?redirect=/admin/products"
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
          ) : products.length === 0 ? (
            <div className="py-16 px-4 flex flex-col items-center justify-center gap-2.5 text-[var(--el-text-color-secondary)] text-sm">
              <Package className="w-8 h-8 opacity-40" />
              <span>暂无符合条件的商品</span>
              {(q.trim() || status !== "ALL" || categoryFilter !== "ALL" || brandFilter !== "ALL" || stockAlert !== "ALL" || minPrice.trim() || maxPrice.trim()) && (
                <button
                  onClick={() => {
                    setQ("");
                    setStatus("ALL");
                    setCategoryFilter("ALL");
                    setBrandFilter("ALL");
                    setStockAlert("ALL");
                    setMinPrice("");
                    setMaxPrice("");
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
                  <th className="p-3 w-10">
                    <input
                      type="checkbox"
                      checked={products.length > 0 && selected.length === products.length}
                      onChange={(e) => setSelected(e.target.checked ? products.map((p) => p.id) : [])}
                    />
                  </th>
                  <th className="p-3">商品信息 / SKU</th>
                  <th className="p-3">分类 / 品牌 / 仓库</th>
                  <th className="p-3">库存 / 安全线</th>
                  <th className="p-3">售价 / 成本</th>
                  <th className="p-3">总销量</th>
                  <th className="p-3">状态</th>
                  <th className="p-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--el-border-color-light)]">
                {products.map((p) => {
                  const st = DARK_SAFE_STATUS[p.status] || {
                    label: p.status,
                    cls: "bg-slate-500/10 text-[var(--el-text-color-secondary)] border-[var(--el-border-color-light)]",
                  };
                  const isLowStock = p.stock < p.safetyStock;
                  return (
                    <tr key={p.id} className="hover:bg-[var(--el-fill-color-light)] transition-colors">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selected.includes(p.id)}
                          onChange={(e) =>
                            setSelected((prev) =>
                              e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                            )
                          }
                        />
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-lg bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] flex items-center justify-center text-xl shrink-0">
                            {p.imageEmoji}
                          </div>
                          <div>
                            <div className="font-medium text-[var(--el-text-color-primary)]">{p.name}</div>
                            <div className="text-xs text-[var(--el-text-color-secondary)] font-mono">
                              {p.skuCode} · {p.spec}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 text-xs">
                        <div className="text-[var(--el-text-color-primary)] font-medium">
                          {p.category} · {p.brand}
                        </div>
                        <div className="text-[var(--el-text-color-secondary)]">{p.warehouse}</div>
                      </td>
                      <td className="p-3 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-semibold text-sm ${
                              p.stock === 0
                                ? "text-rose-500"
                                : isLowStock
                                ? "text-amber-500"
                                : "text-[var(--el-text-color-primary)]"
                            }`}
                          >
                            {p.stock}
                          </span>
                          <span className="text-[var(--el-text-color-secondary)]">/ {p.safetyStock} {p.unit}</span>
                        </div>
                        {isLowStock && (
                          <span className="inline-block mt-0.5 text-[11px] text-rose-500">
                            {p.stock === 0 ? "已售罄" : "低于安全线"}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-xs">
                        <div className="font-semibold text-sm text-[var(--el-text-color-primary)]">
                          {formatCurrency(p.price)}
                        </div>
                        <div className="text-[var(--el-text-color-secondary)]">
                          <span className="line-through mr-1.5">{formatCurrency(p.originalPrice)}</span>
                          <span>成本 {formatCurrency(p.costPrice)}</span>
                        </div>
                      </td>
                      <td className="p-3 text-[var(--el-text-color-regular)] font-medium">
                        {p.totalSales.toLocaleString()}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded border text-xs ${st.cls}`}>{st.label}</span>
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center gap-2.5 text-xs">
                          <button
                            type="button"
                            onClick={() => openEditDrawer(p)}
                            className="inline-flex items-center gap-1 text-[#409eff] hover:underline"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            编辑
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              batchStatusUpdate(p.status === "ON_SALE" ? "OFF_SALE" : "ON_SALE", [p.id])
                            }
                            className="text-[var(--el-text-color-regular)] hover:text-[#409eff] hover:underline"
                          >
                            {p.status === "ON_SALE" ? "下架" : "上架"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="inline-flex items-center gap-1 text-rose-500 hover:underline"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            删除
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Create / Edit Slide-over Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex justify-end"
          onClick={() => !saving && closeDrawer()}
        >
          <div
            ref={drawerDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? "编辑商品档案" : "新增商品档案"}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl h-full overflow-y-auto shadow-2xl border-l border-[var(--el-border-color-light)] flex flex-col"
            style={{ backgroundColor: "var(--el-bg-color)" }}
          >
            <div
              className="px-6 py-4 border-b border-[var(--el-border-color-light)] flex items-center justify-between sticky top-0 z-10"
              style={{ backgroundColor: "var(--el-bg-color)" }}
            >
              <div>
                <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                  {editingId ? "编辑商品档案" : "新增商品档案"}
                </h3>
                <p className="text-xs text-[var(--el-text-color-secondary)]">
                  支持完整 SKU 属性、成本/安全库存配置与 AI 一键卖点文案生成
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭商品编辑抽屉"
                disabled={saving}
                onClick={() => !saving && closeDrawer()}
                className="p-1.5 rounded-lg hover:bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-6 space-y-4 flex-1 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">商品名称 *</label>
                  <input
                    required
                    placeholder="例如：轻量防水冲锋衣"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">
                    SKU 编码（留空自动生成）
                  </label>
                  <input
                    placeholder="如 PROD20261228001"
                    value={form.skuCode}
                    onChange={(e) => setForm({ ...form, skuCode: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">规格型号</label>
                  <input
                    placeholder="如 黑色/L码"
                    value={form.spec}
                    onChange={(e) => setForm({ ...form, spec: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">所属分类</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className={INPUT_CLASS}
                  >
                    {Array.from(new Set([...categories, form.category].filter(Boolean))).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">所属品牌</label>
                  <select
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    className={INPUT_CLASS}
                  >
                    {Array.from(new Set([...brands, form.brand].filter(Boolean))).map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">归属仓库</label>
                  <select
                    value={form.warehouse}
                    onChange={(e) => setForm({ ...form, warehouse: e.target.value })}
                    className={INPUT_CLASS}
                  >
                    {Array.from(new Set([...warehouses, form.warehouse].filter(Boolean))).map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">商品状态</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className={INPUT_CLASS}
                  >
                    <option value="ON_SALE">上架中</option>
                    <option value="OFF_SALE">已下架</option>
                    <option value="PENDING_AUDIT">审核中</option>
                    <option value="VIOLATION">违规下架</option>
                  </select>
                </div>
              </div>

              {/* Pricing Section */}
              <div className="p-3.5 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--el-text-color-primary)]">价格与毛利配置</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    预计毛利率：{grossMargin}%
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">售价 (¥) *</label>
                    <input
                      required
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.price}
                      onChange={(e) => setForm({ ...form, price: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">划线原价 (¥)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.originalPrice}
                      onChange={(e) => setForm({ ...form, originalPrice: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">成本价 (¥)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.costPrice}
                      onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>

              {/* Stock Section */}
              <div className="space-y-1.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">当前库存 *</label>
                    <input
                      required
                      type="number"
                      min={0}
                      step={1}
                      value={form.stock}
                      onChange={(e) => setForm({ ...form, stock: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">安全库存预警线</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={form.safetyStock}
                      onChange={(e) => setForm({ ...form, safetyStock: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">计量单位</label>
                    <input
                      placeholder="件 / 双 / 台"
                      value={form.unit}
                      onChange={(e) => setForm({ ...form, unit: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                {editingId && editingInitialStock !== null && (
                  <p
                    className={`text-[11px] ${
                      isEditingStockChanged
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-[var(--el-text-color-secondary)]"
                    }`}
                  >
                    {isEditingStockChanged
                      ? `已显式调整库存（打开时为 ${editingInitialStock}）：保存时将执行并发库存冲突校验并原子记录库存流水。`
                      : `打开时库存为 ${editingInitialStock}，未改动库存字段，保存描述/价格等编辑不会覆盖实时订单库存。`}
                  </p>
                )}
              </div>

              {/* Emoji Picker */}
              <div>
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">商品展示图标</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {EMOJI_CHOICES.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setForm({ ...form, imageEmoji: em })}
                      className={`w-8 h-8 rounded-lg border text-base flex items-center justify-center transition ${
                        form.imageEmoji === em
                          ? "border-[#409eff] bg-blue-500/15"
                          : "border-[var(--el-border-color-light)] hover:border-[#409eff]"
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              {/* Description + AI Generate Button */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-[var(--el-text-color-secondary)]">商品详情与卖点文案</label>
                  <button
                    type="button"
                    onClick={handleGenerateAiCopy}
                    disabled={aiGenerating}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-gradient-to-r from-[#409eff] to-indigo-500 text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 transition"
                  >
                    {aiGenerating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    AI 一键生成卖点文案
                  </button>
                </div>
                <textarea
                  rows={4}
                  placeholder="输入商品核心卖点、材质工艺及适用场景，或点击上方 AI 按钮一键生成"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--el-border-color-light)]">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => !saving && closeDrawer()}
                  className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingId ? "保存修改" : "确认创建"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Price / Stock Adjust Modal */}
      {batchModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !saving && setBatchModalOpen(false)}
        >
          <form
            ref={batchDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="批量改价与改库存"
            onSubmit={handleBatchAdjustSubmit}
            onClick={(e) => e.stopPropagation()}
            className="saas-card max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                批量改价 / 改库存（已选 {selected.length} 款）
              </h3>
              <button
                type="button"
                aria-label="关闭批量调整弹窗"
                disabled={saving}
                onClick={() => !saving && setBatchModalOpen(false)}
                className="text-[var(--el-text-color-secondary)] hover:text-[var(--el-text-color-primary)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-sm">
              {/* Batch Price */}
              <div className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--el-text-color-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchEnablePrice}
                    onChange={(e) => setBatchEnablePrice(e.target.checked)}
                  />
                  启用批量改价
                </label>
                {batchEnablePrice && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={batchPriceMode}
                      onChange={(e) =>
                        setBatchPriceMode(e.target.value as "SET" | "INCREASE" | "DECREASE" | "PERCENT")
                      }
                      className={INPUT_CLASS}
                    >
                      <option value="PERCENT">按原售价百分比 (%)</option>
                      <option value="SET">统一设为固定价 (¥)</option>
                      <option value="INCREASE">统一加价 (+¥)</option>
                      <option value="DECREASE">统一降价 (-¥)</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={batchPriceValue}
                      onChange={(e) => setBatchPriceValue(e.target.value)}
                      placeholder={batchPriceMode === "PERCENT" ? "如 90 表示9折" : "金额"}
                      className={INPUT_CLASS}
                    />
                  </div>
                )}
              </div>

              {/* Batch Stock */}
              <div className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--el-text-color-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchEnableStock}
                    onChange={(e) => setBatchEnableStock(e.target.checked)}
                  />
                  启用批量改库存（自动记入库存流水）
                </label>
                {batchEnableStock && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={batchStockMode}
                      onChange={(e) => setBatchStockMode(e.target.value as "SET" | "ADD" | "SUBTRACT")}
                      className={INPUT_CLASS}
                    >
                      <option value="ADD">批量增加库存 (+)</option>
                      <option value="SUBTRACT">批量扣减库存 (-)</option>
                      <option value="SET">统一设为固定值</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={batchStockValue}
                      onChange={(e) => setBatchStockValue(e.target.value)}
                      placeholder="数量"
                      className={INPUT_CLASS}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => !saving && setBatchModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                确认批量更新
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !saving && setDeleteTarget(null)}
        >
          <div
            ref={deleteDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="确认删除商品"
            onClick={(e) => e.stopPropagation()}
            className="saas-card max-w-sm w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">确认删除商品？</h3>
            <p className="text-xs text-[var(--el-text-color-regular)] leading-relaxed">
              即将删除商品 <span className="font-semibold text-[var(--el-text-color-primary)]">【{deleteTarget.name}】</span>（{deleteTarget.skuCode}）。
              若该商品存在历史订单或评价记录，系统将自动拦截并提示改用「下架」。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => !saving && setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed"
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
