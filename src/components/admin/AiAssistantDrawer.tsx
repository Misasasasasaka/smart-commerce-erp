"use client";

import React, { useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  cards?: Array<{ label: string; value: string; hint?: string }>;
}

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  pageContext: string;
}

const QUICK_PROMPTS = [
  "哪些商品低于安全库存，给出补货建议",
  "帮我查看待审核的售后退款订单",
  "分析本月财务预算执行与毛利情况",
  "为热销商品生成一组高转化卖点文案",
];

export function AiAssistantDrawer({ open, onClose, pageContext }: AiAssistantDrawerProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content: `你好！我是智联云 **AI 智能助手**。我已直连当前平台真实数据库，可以直接帮你查库存预警、审售后退款、看财务预算或撰写商品文案。`,
    },
  ]);

  if (!open) return null;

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
        body: JSON.stringify({ message: q, pageContext }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || data.error || "暂时无法获取回答，请稍后再试。",
          cards: data.cards,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "网络请求失败，请确认本地服务正常运行。" },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col border-l border-slate-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-blue-50 to-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1677ff] text-white flex items-center justify-center shadow-sm">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
                智联云 AI 智能助手
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-normal">
                  实时数据库
                </span>
              </div>
              <div className="text-xs text-slate-500">当前上下文：{pageContext}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/60">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-[#1677ff] text-white rounded-br-sm"
                    : "bg-white border border-slate-200 text-slate-700 rounded-bl-sm shadow-sm"
                }`}
              >
                {m.content}
                {m.cards && m.cards.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-2">
                    {m.cards.map((c, ci) => (
                      <div
                        key={ci}
                        className="rounded-lg bg-blue-50/70 border border-blue-100 px-3 py-2 flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-medium text-slate-700">{c.label}</div>
                          {c.hint && <div className="text-[11px] text-slate-500">{c.hint}</div>}
                        </div>
                        <div className="text-sm font-bold text-[#1677ff]">{c.value}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 pl-2">
              <Sparkles className="w-4 h-4 text-[#1677ff] animate-pulse" />
              正在查询数据库并生成分析...
            </div>
          )}
        </div>

        {/* Quick prompts */}
        <div className="px-4 py-2.5 border-t border-slate-100 bg-white flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => sendQuestion(prompt)}
              className="text-xs px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-[#1677ff] text-slate-600 transition"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="问我销量、库存、退款、财务或商品文案..."
            className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:border-[#1677ff]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-3.5 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white text-sm font-medium flex items-center gap-1"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
