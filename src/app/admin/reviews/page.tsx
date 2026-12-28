"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MessageSquareText, Star } from "lucide-react";

interface ReviewRow {
  id: string;
  rating: number;
  content: string;
  reply: string | null;
  product: { name: string; skuCode: string };
  user: { nickname: string };
}

export default function AdminReviewsPage() {
  const [items, setItems] = useState<ReviewRow[]>([]);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/modules?type=reviews");
    const data = await res.json();
    setItems(data.items || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function submitReply(id: string) {
    if (!replyText.trim()) return;
    await fetch("/api/modules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "reviews", id, reply: replyText.trim() }),
    });
    setReplyingId(null);
    setReplyText("");
    load();
  }

  return (
    <div className="saas-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <MessageSquareText className="w-5 h-5 text-[#409eff]" />
        <div>
          <h2 className="text-base font-bold text-slate-900">交易评价管理</h2>
          <p className="text-xs text-slate-400">集中查看买家商品评价，支持商家实时回复入库</p>
        </div>
      </div>

      <div className="space-y-3">
        {items.map((r) => (
          <div key={r.id} className="p-4 rounded-xl border border-slate-200/80 space-y-2.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">
                {r.user.nickname}
                <span className="text-xs font-normal text-slate-400 ml-2">
                  评价商品：<span className="text-[#409eff]">{r.product.name}</span>
                </span>
              </div>
              <div className="flex items-center gap-0.5 text-amber-500">
                {Array.from({ length: r.rating }).map((_, i) => (
                  <Star key={i} className="w-4 h-4 fill-amber-400" />
                ))}
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">{r.content}</p>

            {r.reply ? (
              <div className="p-2.5 rounded-lg bg-blue-50/60 text-xs text-slate-600">
                <span className="font-semibold text-[#409eff]">商家回复：</span>
                {r.reply}
              </div>
            ) : replyingId === r.id ? (
              <div className="flex items-center gap-2 pt-1">
                <input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="输入商家回复内容..."
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-transparent"
                />
                <button
                  type="button"
                  onClick={() => submitReply(r.id)}
                  className="px-3 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium"
                >
                  发送回复
                </button>
                <button
                  type="button"
                  onClick={() => setReplyingId(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-500"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setReplyingId(r.id);
                  setReplyText("感谢您的宝贵反馈，我们将持续优化商品与服务体验！");
                }}
                className="text-xs text-[#409eff] hover:underline"
              >
                回复此评价
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
