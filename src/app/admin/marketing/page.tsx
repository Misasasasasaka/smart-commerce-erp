"use client";

import Link from "next/link";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  Loader2,
  Megaphone,
  Plus,
  Search,
  Star,
  Target,
  Trash2,
  Wallet,
  X,
  AlertTriangle,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";

interface Campaign {
  id: string;
  name: string;
  dateRange: string;
  progress: number;
  status: string;
  budget: number;
}

interface CampaignSummary {
  totalCount: number;
  activeCount: number;
  completedCount: number;
  pausedCount: number;
  upcomingCount: number;
  totalBudget: number;
  activeBudget: number;
  completedBudget: number;
  avgProgress: number;
}

interface ReviewItem {
  id: string;
  rating: number;
  content: string;
  reply: string | null;
  product: { name: string };
  user: { nickname: string };
}

interface CampaignFormState {
  name: string;
  dateRange: string;
  budget: string;
  progress: string;
  status: string;
}

const EMPTY_FORM: CampaignFormState = {
  name: "",
  dateRange: "2027-01-01 ~ 2027-01-31",
  budget: "80000",
  progress: "0",
  status: "进行中",
};

const STATUS_STYLE: Record<string, string> = {
  进行中: "bg-blue-500/10 text-[#409eff] border-blue-500/25",
  已完成: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
  未开始: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25",
  已暂停: "bg-slate-500/10 text-[var(--el-text-color-secondary)] border-[var(--el-border-color-light)]",
};

const INPUT_CLASS =
  "w-full px-3 py-2 text-sm rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff]";

export default function AdminMarketingPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [summary, setSummary] = useState<CampaignSummary>({
    totalCount: 0,
    activeCount: 0,
    completedCount: 0,
    pausedCount: 0,
    upcomingCount: 0,
    totalBudget: 0,
    activeBudget: 0,
    completedBudget: 0,
    avgProgress: 0,
  });
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ status?: number; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [draftProgress, setDraftProgress] = useState<Record<string, number>>({});

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CampaignFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<Campaign | null>(null);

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

  const loadCampaigns = useCallback(async () => {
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

      const res = await fetch(`/api/catalog/campaigns?${params.toString()}`, { signal: controller.signal });
      const data = await res.json();
      if (seq !== loadSeqRef.current) return;
      if (!res.ok) {
        const msg = data.error || "加载营销活动失败";
        setLoadError({ status: res.status, message: msg });
        showToast("error", msg);
        return;
      }
      setCampaigns(data.campaigns || []);
      if (data.summary) setSummary(data.summary);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq !== loadSeqRef.current) return;
      setLoadError({ message: "网络异常，加载营销活动失败" });
      showToast("error", "网络异常，加载营销活动失败");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [q, statusFilter, showToast]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  useEffect(() => {
    fetch("/api/finance")
      .then((r) => r.json())
      .then((data) => setReviews(data.reviews || []))
      .catch(() => {
        // non-blocking secondary feed
      });
  }, []);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }

  function openEdit(c: Campaign) {
    setEditingId(c.id);
    setForm({
      name: c.name,
      dateRange: c.dateRange,
      budget: String(c.budget),
      progress: String(c.progress),
      status: c.status,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.dateRange.trim()) {
      showToast("error", "请完整填写活动名称与周期");
      return;
    }
    const budget = Number(form.budget);
    const progress = Number(form.progress);
    if (!Number.isFinite(budget) || budget < 0) {
      showToast("error", "预算金额不能为负数");
      return;
    }
    if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
      showToast("error", "进度必须为 0 ~ 100 之间的整数");
      return;
    }

    setSaving(true);
    try {
      const method = editingId ? "PUT" : "POST";
      const res = await fetch("/api/catalog/campaigns", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          name: form.name.trim(),
          dateRange: form.dateRange.trim(),
          budget,
          progress,
          status: form.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "保存营销活动失败");
        return;
      }
      setModalOpen(false);
      showToast("success", editingId ? "营销活动已更新" : "营销活动已创建");
      loadCampaigns();
    } catch {
      showToast("error", "网络异常，保存营销活动失败");
    } finally {
      setSaving(false);
    }
  }

  async function updateProgress(campaign: Campaign, nextProgress: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(nextProgress)));
    try {
      const res = await fetch("/api/catalog/campaigns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: campaign.id, progress: clamped }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "更新进度失败");
        return;
      }
      setDraftProgress((prev) => {
        const next = { ...prev };
        delete next[campaign.id];
        return next;
      });
      showToast("success", `活动【${campaign.name}】进度已更新为 ${clamped}%`);
      loadCampaigns();
    } catch {
      showToast("error", "网络异常，更新进度失败");
    }
  }

  async function toggleStatus(campaign: Campaign) {
    const nextStatus = campaign.status === "已完成" ? "进行中" : "已完成";
    try {
      const res = await fetch("/api/catalog/campaigns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: campaign.id, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "切换状态失败");
        return;
      }
      showToast("success", `活动【${campaign.name}】状态已切换为「${nextStatus}」`);
      loadCampaigns();
    } catch {
      showToast("error", "网络异常，切换状态失败");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/catalog/campaigns?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "删除活动失败");
        setDeleteTarget(null);
        return;
      }
      showToast("success", `活动【${deleteTarget.name}】已删除`);
      setDeleteTarget(null);
      loadCampaigns();
    } catch {
      showToast("error", "网络异常，删除活动失败");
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

      {/* Budget & Progress KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: "活动总数 / 进行中",
            value: `${summary.totalCount} / ${summary.activeCount}`,
            sub: `已完成 ${summary.completedCount} 场`,
            icon: Megaphone,
            accent: "text-[#409eff]",
          },
          {
            label: "营销总预算汇总",
            value: formatCurrency(summary.totalBudget, false),
            sub: `已完成预算 ${formatCurrency(summary.completedBudget, false)}`,
            icon: Wallet,
            accent: "text-emerald-500",
          },
          {
            label: "进行中活动预算",
            value: formatCurrency(summary.activeBudget, false),
            sub: summary.totalBudget > 0 ? `占总预算 ${Math.round((summary.activeBudget / summary.totalBudget) * 100)}%` : "占比 0%",
            icon: Target,
            accent: "text-indigo-500",
          },
          {
            label: "平均执行进度",
            value: `${summary.avgProgress}%`,
            sub: "支持卡片内滑块实时同步",
            icon: CheckCircle2,
            accent: "text-amber-500",
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="saas-card p-4 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs text-[var(--el-text-color-secondary)]">{card.label}</div>
                <div className="text-xl font-bold mt-1 text-[var(--el-text-color-primary)]">{card.value}</div>
                <div className="text-[11px] text-[var(--el-text-color-secondary)] mt-0.5">{card.sub}</div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-[var(--el-fill-color-light)] flex items-center justify-center shrink-0">
                <Icon className={`w-5 h-5 ${card.accent}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Campaigns Section */}
        <div className="saas-card p-5 lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-[#409eff]" />
              <div>
                <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">内容运营与营销活动</h2>
                <p className="text-xs text-[var(--el-text-color-secondary)]">
                  支持活动全生命周期管理、进度条实时调整与预算统计
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <a
                href="/api/catalog/export?type=campaigns"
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
                新增活动
              </button>
            </div>
          </div>

          {/* Filter Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {["ALL", "进行中", "已完成", "未开始", "已暂停"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                    statusFilter === st
                      ? "bg-[#409eff] text-white"
                      : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] hover:text-[#409eff]"
                  }`}
                >
                  {st === "ALL" ? "全部状态" : st}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[var(--el-text-color-secondary)] absolute left-3 top-2.5" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索活动名称 / 周期"
                className="pl-9 pr-3 py-2 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#409eff] w-full sm:w-52"
              />
            </div>
          </div>

          {/* Campaign Cards */}
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-[var(--el-text-color-secondary)] text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-[#409eff]" />
              <span>正在加载营销活动...</span>
            </div>
          ) : loadError ? (
            <div className="py-14 px-4 flex flex-col items-center justify-center gap-3 text-center">
              <AlertTriangle className="w-8 h-8 text-amber-500" />
              <div className="text-sm font-medium text-[var(--el-text-color-primary)]">
                {loadError.status === 401
                  ? "当前未登录或会话已过期"
                  : loadError.status === 403
                  ? "当前账号缺少营销活动查看权限"
                  : "营销活动加载失败"}
              </div>
              <p className="text-xs text-[var(--el-text-color-secondary)] max-w-md">{loadError.message}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {loadError.status === 401 && (
                  <Link
                    href="/login?redirect=/admin/marketing"
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#409eff] text-white hover:bg-[#337ecc] transition"
                  >
                    前往安全登录
                  </Link>
                )}
                <button
                  onClick={() => loadCampaigns()}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--el-border-color-light)] text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)] transition"
                >
                  重新加载
                </button>
              </div>
            </div>
          ) : campaigns.length === 0 ? (
            <div className="py-16 px-4 flex flex-col items-center justify-center gap-2.5 text-[var(--el-text-color-secondary)] text-sm">
              <Megaphone className="w-8 h-8 opacity-40" />
              <span>暂无符合条件的营销活动</span>
              {(q.trim() || statusFilter !== "ALL") && (
                <button
                  onClick={() => {
                    setQ("");
                    setStatusFilter("ALL");
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs border border-[var(--el-border-color-light)] text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)] transition"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => {
                const displayProgress = draftProgress[c.id] ?? c.progress;
                return (
                  <div
                    key={c.id}
                    className="p-4 rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-[var(--el-text-color-primary)]">{c.name}</span>
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full border ${
                            STATUS_STYLE[c.status] || STATUS_STYLE["进行中"]
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 text-xs">
                        <button
                          type="button"
                          onClick={() => toggleStatus(c)}
                          className="text-[#409eff] hover:underline"
                        >
                          {c.status === "已完成" ? "重新开启" : "标记完成"}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="inline-flex items-center gap-1 text-[var(--el-text-color-regular)] hover:text-[#409eff]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          编辑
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
                    </div>

                    <div className="text-xs text-[var(--el-text-color-secondary)] flex flex-wrap items-center justify-between gap-2">
                      <span>活动周期：{c.dateRange}</span>
                      <span className="font-medium text-[var(--el-text-color-primary)]">
                        预算：{formatCurrency(c.budget, false)}
                      </span>
                    </div>

                    {/* Real-time Interactive Progress Control */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--el-text-color-secondary)]">执行进度（拖动滑块或点击快捷步进）</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateProgress(c, displayProgress - 10)}
                            disabled={displayProgress <= 0}
                            className="px-1.5 py-0.5 rounded border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[11px] text-[var(--el-text-color-regular)] hover:border-[#409eff] disabled:opacity-40"
                          >
                            -10%
                          </button>
                          <span className="font-mono font-semibold text-[#409eff] w-10 text-center">
                            {displayProgress}%
                          </span>
                          <button
                            type="button"
                            onClick={() => updateProgress(c, displayProgress + 10)}
                            disabled={displayProgress >= 100}
                            className="px-1.5 py-0.5 rounded border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[11px] text-[var(--el-text-color-regular)] hover:border-[#409eff] disabled:opacity-40"
                          >
                            +10%
                          </button>
                        </div>
                      </div>

                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={displayProgress}
                        onChange={(e) =>
                          setDraftProgress((prev) => ({ ...prev, [c.id]: Number(e.target.value) }))
                        }
                        onMouseUp={(e) => updateProgress(c, Number((e.target as HTMLInputElement).value))}
                        onTouchEnd={(e) => updateProgress(c, Number((e.target as HTMLInputElement).value))}
                        onKeyUp={(e) => updateProgress(c, Number((e.target as HTMLInputElement).value))}
                        className="w-full accent-[#409eff] cursor-pointer"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Secondary Panel: Buyer Reviews Snapshot */}
        <div className="saas-card p-5 lg:col-span-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">近期买家口碑动态</h3>
            <span className="text-xs text-[var(--el-text-color-secondary)]">{reviews.length} 条</span>
          </div>

          {reviews.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--el-text-color-secondary)]">暂无买家评价数据</div>
          ) : (
            <div className="space-y-3">
              {reviews.map((r) => (
                <div
                  key={r.id}
                  className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--el-text-color-primary)] truncate">
                      {r.user.nickname} · <span className="text-[#409eff]">{r.product.name}</span>
                    </span>
                    <span className="flex items-center gap-0.5 text-amber-500 shrink-0">
                      {Array.from({ length: r.rating }).map((_, i) => (
                        <Star key={i} className="w-3.5 h-3.5 fill-amber-400" />
                      ))}
                    </span>
                  </div>
                  <p className="text-[var(--el-text-color-regular)] leading-relaxed">{r.content}</p>
                  {r.reply && (
                    <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-[var(--el-text-color-regular)]">
                      <span className="font-medium text-[#409eff]">商家回复：</span>
                      {r.reply}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="saas-card max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                {editingId ? "编辑营销活动" : "新增营销活动"}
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
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">活动名称 *</label>
                <input
                  required
                  placeholder="例如：春节年货节满减专场"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">活动周期 *</label>
                <input
                  required
                  placeholder="例如：2027-01-15 ~ 2027-02-05"
                  value={form.dateRange}
                  onChange={(e) => setForm({ ...form, dateRange: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">预算金额 (¥)</label>
                  <input
                    required
                    type="number"
                    min={0}
                    step="100"
                    value={form.budget}
                    onChange={(e) => setForm({ ...form, budget: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">活动状态</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className={INPUT_CLASS}
                  >
                    <option value="进行中">进行中</option>
                    <option value="已完成">已完成</option>
                    <option value="未开始">未开始</option>
                    <option value="已暂停">已暂停</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--el-text-color-secondary)] mb-1">
                  当前进度：{form.progress}%
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Number(form.progress)}
                  onChange={(e) => setForm({ ...form, progress: e.target.value })}
                  className="w-full accent-[#409eff]"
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
            <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">确认删除营销活动？</h3>
            <p className="text-xs text-[var(--el-text-color-regular)] leading-relaxed">
              即将删除营销活动 <span className="font-semibold text-[var(--el-text-color-primary)]">【{deleteTarget.name}】</span>，删除后不可恢复。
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
