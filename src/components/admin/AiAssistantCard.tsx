"use client";

import React from "react";

interface AiAssistantCardProps {
  userName?: string;
  onAskClick: () => void;
}

export function AiAssistantCard({ userName = "随心系", onAskClick }: AiAssistantCardProps) {
  return (
    <div className="saas-card p-5">
      <div className="text-[15px] font-semibold text-slate-800 mb-3">智能助手</div>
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
            {/* 头部外壳 */}
            <rect x="20" y="16" width="60" height="40" rx="18" fill="url(#botBody)" stroke="#bfdbfe" strokeWidth="2" />
            {/* 两侧耳罩 */}
            <rect x="13" y="29" width="7" height="14" rx="3.5" fill="#64748b" />
            <rect x="80" y="29" width="7" height="14" rx="3.5" fill="#64748b" />
            {/* 黑色面罩 */}
            <rect x="27" y="23" width="46" height="26" rx="11" fill="url(#botScreen)" />
            {/* 发光青蓝色眼睛 */}
            <rect x="37" y="30" width="7" height="10" rx="3.5" fill="#38bdf8" />
            <rect x="56" y="30" width="7" height="10" rx="3.5" fill="#38bdf8" />
            {/* 微笑 */}
            <path d="M46 43 Q50 46 54 43" stroke="#38bdf8" strokeWidth="2" fill="none" strokeLinecap="round" />
            {/* 身体 */}
            <rect x="31" y="59" width="38" height="27" rx="12" fill="url(#botBody)" stroke="#bfdbfe" strokeWidth="2" />
            {/* 胸口能量环 */}
            <circle cx="50" cy="72" r="6" fill="#2563eb" />
            <circle cx="50" cy="72" r="2.5" fill="#7dd3fc" />
            {/* 挥手右臂 */}
            <path d="M69 68 Q83 62 86 52" stroke="#cbd5e1" strokeWidth="6" strokeLinecap="round" fill="none" />
            <circle cx="87" cy="50" r="4" fill="#93c5fd" />
            {/* 左臂 */}
            <path d="M31 68 Q22 72 20 80" stroke="#cbd5e1" strokeWidth="6" strokeLinecap="round" fill="none" />
          </svg>
        </div>

        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-bold text-slate-900">Hi, {userName}</div>
          <div className="text-xs text-slate-500 mt-1 mb-3">您好！我是您的智能助手</div>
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
