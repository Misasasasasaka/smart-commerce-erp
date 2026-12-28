"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bot, MessageCircle, Send, ShoppingCart, Sparkles, X } from "lucide-react";
import { useCart } from "./CartContext";
import { formatCurrency } from "@/lib/format";

interface GuideProductRec {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  brand: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  totalSales: number;
  imageEmoji: string;
  description: string;
}

interface GuideMessage {
  role: "user" | "assistant";
  content: string;
  recommendations?: GuideProductRec[];
}

const BUYER_QUICK_PROMPTS = [
  "预算 150 元内推荐什么高性价比好物？",
  "推荐适合日常通勤的现货鞋靴或外套",
  "预算 300 元以内的数码配件有哪些？",
  "现在有哪些满减优惠券适合凑单？",
];

function parseBuyerIntent(text: string): { query: string; budget?: number; category?: string } {
  const budgetMatch = text.match(/(\d{2,5})\s*(元|块|以下|以内|内)/);
  const budget = budgetMatch ? Number(budgetMatch[1]) : undefined;

  let category: string | undefined;
  if (/鞋|运动鞋|皮鞋/.test(text)) category = /运动|慢跑/.test(text) ? "运动户外" : "鞋靴";
  else if (/男装|夹克/.test(text)) category = "男装";
  else if (/女装|牛仔裤|衬衫裙|裙/.test(text)) category = "女装";
  else if (/数码|耳机|键盘/.test(text)) category = "数码配件";
  else if (/箱包|双肩包|包/.test(text)) category = "箱包配饰";

  return { query: text, budget, category };
}

export function StoreAiGuide() {
  const { addItem } = useCart();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<GuideMessage[]>([
    {
      role: "assistant",
      content:
        "你好！我是智联优品「AI 智能导购」（买家只读导购通道）。告诉我你的预算、品类或使用场景，我结合实时在售现货为你挑商品，支持一键加购。",
    },
  ]);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  async function sendQuestion(text: string) {
    const q = text.trim();
    if (!q || loading) return;

    setMessages((prev) => [...prev, { role: "user", content: q }]);
    setInput("");
    setLoading(true);

    try {
      const payload = parseBuyerIntent(q);
      // 优先调用 Agent 6 的买家专用只读导购接口 /api/ai/guide；
      // 若尚未合入 PR #1 返回 404，则自动降级到同契约的买家只读接口 /api/store/guide（绝不调用内部 /api/ai/chat）
      let res = await fetch("/api/ai/guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 404) {
        res = await fetch("/api/store/guide", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.error || "暂时无法获取导购推荐，请稍后再试。" },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: data.summary || "为你找到以下精选现货商品：",
            recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "网络请求异常，请确认服务正常后重试。" },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => {
        listRef.current?.scrollTo({
          top: listRef.current.scrollHeight,
          behavior: "smooth",
        });
      }, 60);
    }
  }

  return (
    <div className="fixed bottom-4 right-4 z-40" data-testid="store-ai-guide-container">
      {open ? (
        <div className="w-[calc(100vw-2rem)] sm:w-[375px] h-[520px] max-h-[calc(100dvh-5.5rem)] rounded-2xl bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-[#1677ff] to-indigo-600 text-white flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-semibold flex items-center gap-1.5">
                  AI 智能导购
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/20 font-normal">
                    现货推荐
                  </span>
                </div>
                <div className="text-[11px] text-blue-100">按预算与场景为你挑选现货好物</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="收起 AI 导购"
              className="p-1 rounded-lg hover:bg-white/15 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Messages */}
          <div
            ref={listRef}
            className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[var(--el-bg-color-page)]"
          >
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[#1677ff] text-white rounded-br-sm"
                      : "bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] text-[var(--el-text-color-primary)] rounded-bl-sm shadow-sm"
                  }`}
                >
                  {m.content}
                  {m.recommendations && m.recommendations.length > 0 && (
                    <div className="mt-2.5 space-y-2">
                      {m.recommendations.map((rec) => (
                        <div
                          key={rec.id}
                          className="rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] p-2.5 flex items-center gap-2.5"
                        >
                          <Link
                            href={`/store/product/${rec.id}`}
                            onClick={() => setOpen(false)}
                            className="w-10 h-10 rounded-lg bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] flex items-center justify-center text-xl shrink-0"
                          >
                            {rec.imageEmoji}
                          </Link>
                          <div className="flex-1 min-w-0">
                            <Link
                              href={`/store/product/${rec.id}`}
                              onClick={() => setOpen(false)}
                              className="text-xs font-semibold text-[var(--el-text-color-primary)] hover:text-[#1677ff] block truncate"
                            >
                              {rec.name}
                            </Link>
                            <div className="text-[10px] text-[var(--el-text-color-secondary)] truncate">
                              {rec.spec} · 现货 {rec.stock} 件
                            </div>
                            <div className="flex items-center justify-between mt-1">
                              <span className="text-xs font-bold text-rose-500">
                                {formatCurrency(rec.price)}
                              </span>
                              <button
                                type="button"
                                disabled={rec.stock <= 0}
                                onClick={() =>
                                  addItem({
                                    productId: rec.id,
                                    skuCode: rec.skuCode,
                                    name: rec.name,
                                    category: rec.category,
                                    spec: rec.spec,
                                    price: rec.price,
                                    originalPrice: rec.originalPrice,
                                    stock: rec.stock,
                                    imageEmoji: rec.imageEmoji,
                                    quantity: 1,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[10px] font-medium"
                              >
                                <ShoppingCart className="w-3 h-3" />
                                加购
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-1.5 text-xs text-[var(--el-text-color-secondary)] pl-1">
                <Sparkles className="w-3.5 h-3.5 text-[#1677ff] animate-pulse" />
                正在为你挑选现货好物...
              </div>
            )}
          </div>

          {/* Quick prompts */}
          <div className="px-3 py-2 border-t border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] flex gap-1.5 overflow-x-auto no-scrollbar">
            {BUYER_QUICK_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => sendQuestion(p)}
                className="shrink-0 text-[11px] px-2.5 py-1 rounded-full bg-[var(--el-fill-color-light)] hover:bg-[var(--el-color-primary-light-9)] hover:text-[#1677ff] text-[var(--el-text-color-regular)] border border-[var(--el-border-color-light)] transition"
              >
                {p}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuestion(input);
            }}
            className="p-2.5 border-t border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入预算（如200元内）、品类或场景..."
              className="flex-1 px-3 py-2 text-xs sm:text-sm rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#1677ff]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="发送给 AI 导购"
              className="px-3 py-2 rounded-xl bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white transition"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="打开 AI 智能导购"
          data-testid="store-ai-guide-btn"
          className="group inline-flex items-center justify-center gap-2 h-12 min-w-[48px] px-3 min-[380px]:px-4 rounded-full bg-gradient-to-r from-[#1677ff] to-indigo-600 hover:from-[#1d4ed8] hover:to-indigo-700 text-white shadow-lg hover:shadow-xl transition"
        >
          <MessageCircle className="w-5 h-5 shrink-0" />
          <span className="text-sm font-semibold hidden min-[380px]:inline">AI 导购</span>
        </button>
      )}
    </div>
  );
}
