"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  MessageSquareText,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { formatDateTime } from "@/lib/format";

interface ReviewRow {
  id: string;
  rating: number;
  content: string;
  reply: string | null;
  createdAt: string;
  product: { id: string; name: string; skuCode: string; imageEmoji?: string };
  user: { id: string; nickname: string; username: string };
}

function buildPoliteFallbackReply(review: ReviewRow): string {
  if (review.rating >= 4) {
    return `尊敬的${review.user.nickname}您好，非常感谢您选购「${review.product.name}」并留下宝贵好评！您的满意是我们持续提升品质与服务的动力，期待您的再次光临！`;
  }
  return `尊敬的${review.user.nickname}您好，非常抱歉「${review.product.name}」未能完全达到您的预期。我们已记录您的反馈并将持续改进，如您在使用中遇到任何问题，欢迎随时联系在线客服为您妥善处理！`;
}

export default function AdminReviewsPage() {
  const [items, setItems] = useState<ReviewRow[]>([]);
  const [summary, setSummary] = useState({
    totalCount: 0,
    repliedCount: 0,
    unrepliedCount: 0,
    avgRating: 0,
    goodRate: 0,
  });

  const [rating, setRating] = useState("ALL");
  const [replyStatus, setReplyStatus] = useState("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [aiGeneratingId, setAiGeneratingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftsByReviewId, setDraftsByReviewId] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 严格绑定当前正在编辑的 reviewId 与递增请求 token，切换编辑或取消后立即丢弃旧异步 AI 响应
  const activeEditIdRef = useRef<string | null>(null);
  const aiRequestTokenRef = useRef<number>(0);

  const openEditor = useCallback((reviewId: string, initialText?: string) => {
    aiRequestTokenRef.current += 1;
    activeEditIdRef.current = reviewId;
    setEditingId(reviewId);
    setAiGeneratingId(null);
    if (initialText !== undefined) {
      setDraftsByReviewId((prev) => ({ ...prev, [reviewId]: initialText }));
    }
  }, []);

  const closeEditor = useCallback(() => {
    aiRequestTokenRef.current += 1;
    activeEditIdRef.current = null;
    setEditingId(null);
    setAiGeneratingId(null);
  }, []);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (rating !== "ALL") params.set("rating", rating);
      if (replyStatus !== "ALL") params.set("replyStatus", replyStatus);
      if (q) params.set("q", q);
      const res = await fetch(`/api/trade/reviews?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || "加载评价失败";
        setLoadError(msg);
        showToast("error", msg);
        return;
      }
      setItems(data.items || []);
      setSummary(
        data.summary || {
          totalCount: 0,
          repliedCount: 0,
          unrepliedCount: 0,
          avgRating: 0,
          goodRate: 0,
        }
      );
    } catch {
      setLoadError("网络异常，无法加载评价数据");
      showToast("error", "网络异常，无法加载评价数据");
    } finally {
      setLoading(false);
    }
  }, [rating, replyStatus, q, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitReply(id: string) {
    const currentDraft = (draftsByReviewId[id] || "").trim();
    if (!currentDraft) {
      showToast("error", "请输入回复内容");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/trade/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, reply: currentDraft }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "保存回复失败");
        return;
      }
      closeEditor();
      setDraftsByReviewId((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      showToast("success", "商家回复已保存并同步入库");
      await load();
    } catch {
      showToast("error", "网络异常，保存回复失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function generateAiReply(review: ReviewRow) {
    const targetReviewId = review.id;
    const requestToken = ++aiRequestTokenRef.current;
    activeEditIdRef.current = targetReviewId;
    setEditingId(targetReviewId);
    setAiGeneratingId(targetReviewId);

    const isStillCurrent = () =>
      aiRequestTokenRef.current === requestToken &&
      activeEditIdRef.current === targetReviewId;

    try {
      const prompt = `请以电商客服口吻，为买家「${review.user.nickname}」对商品「${review.product.name}」的 ${review.rating} 星评价（内容：“${review.content}”）撰写一条简短真诚、礼貌得体的商家回复（80字以内，直接输出回复正文）。`;
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: prompt, pageContext: "交易评价" }),
      });
      const data = await res.json();

      // 若期间用户已切换到其他评价或关闭了编辑框，直接丢弃旧响应
      if (!isStillCurrent()) return;

      const generatedText =
        res.ok && data.mode === "llm" && typeof data.reply === "string" && data.reply.trim()
          ? data.reply.trim()
          : buildPoliteFallbackReply(review);

      setDraftsByReviewId((prev) => ({ ...prev, [targetReviewId]: generatedText }));
    } catch {
      if (!isStillCurrent()) return;
      setDraftsByReviewId((prev) => ({
        ...prev,
        [targetReviewId]: buildPoliteFallbackReply(review),
      }));
    } finally {
      if (aiRequestTokenRef.current === requestToken) {
        setAiGeneratingId(null);
      }
    }
  }

  return (
    <div className="space-y-5">
      {/* 操作反馈 */}
      {feedback && (
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-xs font-medium ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-700 [html.dark_&]:bg-emerald-950/50 [html.dark_&]:border-emerald-800/60 [html.dark_&]:text-emerald-300"
              : "bg-rose-50 border-rose-200 text-rose-700 [html.dark_&]:bg-rose-950/50 [html.dark_&]:border-rose-800/60 [html.dark_&]:text-rose-300"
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

      {/* 顶部评价 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">累计评价数</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {summary.totalCount} 条
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">综合平均评分</div>
          <div className="text-xl font-bold text-amber-500 mt-1">{summary.avgRating} ★</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">好评率（≥4星）</div>
          <div className="text-xl font-bold text-emerald-600 [html.dark_&]:text-emerald-400 mt-1">
            {summary.goodRate}%
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">待回复评价</div>
          <div className="text-xl font-bold text-[#409eff] mt-1">{summary.unrepliedCount} 条</div>
        </div>
      </div>

      {/* 主卡片 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquareText className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">
                交易评价管理
              </h2>
              <p className="text-xs text-[var(--el-text-color-secondary)]">
                按星级与回复状态筛选买家评价，支持编辑/更新回复与 AI 生成礼貌回复
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
        </div>

        {/* 筛选栏 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQ(searchInput.trim());
            }}
            className="flex items-center gap-1.5 flex-1 min-w-[200px]"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索商品名称 / 买家昵称 / 评价内容..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:bg-[#1677ff]"
            >
              搜索
            </button>
            {(q || rating !== "ALL" || replyStatus !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setQ("");
                  setRating("ALL");
                  setReplyStatus("ALL");
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-secondary)]"
              >
                重置
              </button>
            )}
          </form>

          <select
            value={rating}
            onChange={(e) => setRating(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
          >
            <option value="ALL">全部星级</option>
            <option value="5">5 星好评</option>
            <option value="4">4 星</option>
            <option value="3">3 星中评</option>
            <option value="2">2 星</option>
            <option value="1">1 星差评</option>
          </select>

          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "ALL", label: `全部 (${summary.totalCount})` },
              { key: "UNREPLIED", label: `待回复 (${summary.unrepliedCount})` },
              { key: "REPLIED", label: `已回复 (${summary.repliedCount})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setReplyStatus(t.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                  replyStatus === t.key
                    ? "bg-[#409eff] text-white border-[#409eff]"
                    : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-transparent hover:border-[#409eff]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* 评价卡片列表 */}
        {loading ? (
          <div className="py-12 text-center text-xs text-[var(--el-text-color-secondary)]">
            正在加载评价列表...
          </div>
        ) : loadError && items.length === 0 ? (
          <div className="py-12 text-center text-xs space-y-2">
            <div className="text-rose-600 [html.dark_&]:text-rose-400">{loadError}</div>
            <button
              type="button"
              onClick={load}
              className="px-3 py-1 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff]"
            >
              重新加载
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--el-text-color-secondary)]">
            暂无符合条件的商品评价
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((r) => {
              const isEditing = editingId === r.id;
              const currentDraft = draftsByReviewId[r.id] ?? "";
              return (
                <div
                  key={r.id}
                  className="p-4 rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] space-y-2.5 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[var(--el-text-color-primary)]">
                      {r.user.nickname}
                      <span className="text-xs font-normal text-[var(--el-text-color-secondary)] ml-2">
                        评价商品：
                        <span className="text-[#409eff]">
                          {r.product.imageEmoji ? `${r.product.imageEmoji} ` : ""}
                          {r.product.name}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-[var(--el-text-color-secondary)]">
                        {formatDateTime(r.createdAt)}
                      </span>
                      <div className="flex items-center gap-0.5 text-amber-500">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${
                              i < r.rating
                                ? "fill-amber-400 text-amber-400"
                                : "text-[var(--el-border-color-light)]"
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--el-text-color-regular)] leading-relaxed">
                    {r.content}
                  </p>

                  {isEditing ? (
                    <div className="space-y-2 pt-1">
                      <textarea
                        rows={3}
                        value={currentDraft}
                        onChange={(e) =>
                          setDraftsByReviewId((prev) => ({
                            ...prev,
                            [r.id]: e.target.value,
                          }))
                        }
                        placeholder="输入商家回复内容..."
                        className="w-full px-3 py-2 text-xs border border-[var(--el-border-color-light)] rounded-lg bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={aiGeneratingId === r.id}
                          onClick={() => generateAiReply(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--el-color-primary-light-9)] border border-[var(--el-color-primary-light-5)] text-[#409eff] text-xs font-medium hover:opacity-90 disabled:opacity-50"
                        >
                          <Sparkles
                            className={`w-3.5 h-3.5 ${aiGeneratingId === r.id ? "animate-pulse" : ""}`}
                          />
                          {aiGeneratingId === r.id ? "AI 生成中..." : "AI 生成礼貌回复"}
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={closeEditor}
                            className="px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-secondary)]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={submitting || !currentDraft.trim()}
                            onClick={() => submitReply(r.id)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:bg-[#1677ff] disabled:opacity-50"
                          >
                            {r.reply ? "保存修改" : "发送回复"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : r.reply ? (
                    <div className="p-3 rounded-lg bg-[var(--el-color-primary-light-9)] border border-[var(--el-color-primary-light-5)]/60 text-xs text-[var(--el-text-color-regular)] flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                      <div className="min-w-0 break-words">
                        <span className="font-semibold text-[#409eff]">商家回复：</span>
                        {r.reply}
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditor(r.id, r.reply || "")}
                        className="inline-flex items-center gap-1 text-[#409eff] hover:underline shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        编辑回复
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => openEditor(r.id, draftsByReviewId[r.id] ?? "")}
                        className="text-xs text-[#409eff] font-medium hover:underline"
                      >
                        回复此评价
                      </button>
                      <button
                        type="button"
                        disabled={aiGeneratingId === r.id}
                        onClick={() => generateAiReply(r)}
                        className="inline-flex items-center gap-1 text-xs text-[#409eff] hover:underline disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        AI 生成礼貌回复
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
