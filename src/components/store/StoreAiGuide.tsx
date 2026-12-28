"use client";

import React, { useRef, useState } from "react";
import { Bot, MessageCircle, Send, Sparkles, X } from "lucide-react";

interface GuideMessage {
  role: "user" | "assistant";
  content: string;
  cards?: Array<{ label: string; value: string; hint?: string }>;
}

const BUYER_QUICK_PROMPTS = [
  "预算 200 元内推荐什么高性价比好物？",
  "哪些热销商品库存充足、适合日常通勤？",
  "帮我生成热销鞋服的穿搭和卖点建议",
  "现在有哪些满减优惠活动适合凑单？",
];

export function StoreAiGuide() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<GuideMessage[]>([
    {
      role: "assistant",
      content:
        "你好！我是智联优品 **AI 智能导购**。告诉我你的预算、尺码或使用场景（如通勤、运动、送礼），我结合实时商品库存为你挑选最合适的好物。",
    },
  ]);
  const listRef = useRef<HTMLDivElement>(null);

  async function sendQuestion(text: string) {
    const q = text.trim();
    if (!q || loading) return;

    setMessages((prev) => [...prev, { role: "user", content: q }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: q,
          pageContext: "C端买家商城",
        }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || data.error || "暂时无法获取导购建议，请稍后再试。",
          cards: Array.isArray(data.cards) ? data.cards : undefined,
        },
      ]);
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
    <div className="fixed bottom-5 right-5 z-40">
      {open ? (
        <div className="w-[calc(100vw-2.5rem)] sm:w-[370px] h-[510px] max-h-[80vh] rounded-2xl bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] shadow-2xl flex flex-col overflow-hidden">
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
                    实时库存
                  </span>
                </div>
                <div className="text-[11px] text-blue-100">按预算与场景为你挑选好物</div>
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
                  className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[#1677ff] text-white rounded-br-sm"
                      : "bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] text-[var(--el-text-color-primary)] rounded-bl-sm shadow-sm"
                  }`}
                >
                  {m.content}
                  {m.cards && m.cards.length > 0 && (
                    <div className="mt-2.5 space-y-1.5">
                      {m.cards.map((c, ci) => (
                        <div
                          key={ci}
                          className="rounded-lg bg-[var(--el-color-primary-light-9)] border border-[var(--el-border-color-light)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[var(--el-text-color-primary)] truncate">
                              {c.label}
                            </div>
                            {c.hint && (
                              <div className="text-[10px] text-[var(--el-text-color-secondary)]">
                                {c.hint}
                              </div>
                            )}
                          </div>
                          <div className="text-xs font-bold text-[#1677ff] shrink-0">
                            {c.value}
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
                正在为你检索商城实时数据...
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
              placeholder="输入预算、场景或想找的商品..."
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
          className="group inline-flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-[#1677ff] to-indigo-600 hover:from-[#1d4ed8] hover:to-indigo-700 text-white shadow-lg hover:shadow-xl transition"
        >
          <MessageCircle className="w-5 h-5" />
          <span className="text-sm font-semibold">AI 导购</span>
        </button>
      )}
    </div>
  );
}
