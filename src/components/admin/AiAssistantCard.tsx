"use client";

import React, { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

interface AiAssistantCardProps {
  userName?: string;
  onAskClick: () => void;
}

export function AiAssistantCard({ userName = "随心系", onAskClick }: AiAssistantCardProps) {
  const [engineLabel, setEngineLabel] = useState<string>("实时数据库引擎");

  useEffect(() => {
    let active = true;
    fetch("/api/ai/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setEngineLabel(data.mode === "llm" ? `LLM · ${data.model}` : "本地数据库引擎");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="saas-card p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="text-[15px] font-semibold" style={{ color: "var(--el-text-color-primary)" }}>
          智能助手
        </div>
        <span
          className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full"
          style={{
            backgroundColor: "var(--el-color-primary-light-9)",
            color: "var(--el-color-primary)",
          }}
        >
          <Sparkles className="w-3 h-3" />
          {engineLabel}
        </span>
      </div>
      <div className="flex items-center gap-4">
        {/* 3D 风格友好机器人形象 */}
        <div className="relative shrink-0 w-20 h-20 flex items-center justify-center">
          <svg viewBox="0 0 100 100" className="w-20 h-20 drop-shadow-sm">
            <defs>
              <linearGradient id="botBody" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="100%" stopColor="#dbeafe" />
              </linearGradient>
              <linearGradient id="botScreen" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#0f172a" />
                <stop offset="100%" stopColor="#1e293b" />
              </linearGradient>
            </defs>
            <rect x="20" y="16" width="60" height="40" rx="18" fill="url(#botBody)" stroke="#bfdbfe" strokeWidth="2" />
            <rect x="13" y="29" width="7" height="14" rx="3.5" fill="#64748b" />
            <rect x="80" y="29" width="7" height="14" rx="3.5" fill="#64748b" />
            <rect x="27" y="23" width="46" height="26" rx="11" fill="url(#botScreen)" />
            <rect x="37" y="30" width="7" height="10" rx="3.5" fill="#38bdf8" />
            <rect x="56" y="30" width="7" height="10" rx="3.5" fill="#38bdf8" />
            <path d="M46 43 Q50 46 54 43" stroke="#38bdf8" strokeWidth="2" fill="none" strokeLinecap="round" />
            <rect x="31" y="59" width="38" height="27" rx="12" fill="url(#botBody)" stroke="#bfdbfe" strokeWidth="2" />
            <circle cx="50" cy="72" r="6" fill="#2563eb" />
            <circle cx="50" cy="72" r="2.5" fill="#7dd3fc" />
            <path d="M69 68 Q83 62 86 52" stroke="#cbd5e1" strokeWidth="6" strokeLinecap="round" fill="none" />
            <circle cx="87" cy="50" r="4" fill="#93c5fd" />
            <path d="M31 68 Q22 72 20 80" stroke="#cbd5e1" strokeWidth="6" strokeLinecap="round" fill="none" />
          </svg>
        </div>

        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-bold" style={{ color: "var(--el-text-color-primary)" }}>
            Hi, {userName}
          </div>
          <div className="text-xs mt-1 mb-3" style={{ color: "var(--el-text-color-secondary)" }}>
            支持实时查数与确认式一键补货
          </div>
          <button
            type="button"
            onClick={onAskClick}
            className="w-full py-2 px-4 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-medium transition shadow-sm"
          >
            向我提问
          </button>
        </div>
      </div>
    </div>
  );
}
