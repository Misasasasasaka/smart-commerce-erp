"use client";

import React from "react";
import { Bot, Database, ShieldCheck } from "lucide-react";

export default function AdminSettingsPage() {
  return (
    <div className="max-w-3xl space-y-5">
      <div className="saas-card p-6 space-y-3">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Bot className="w-5 h-5 text-[#1677ff]" />
          AI 智能助手模型配置
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          平台 AI 助手后端接口（<code>/api/ai/chat</code>）原生兼容 OpenAI Chat Completions 协议，可直接接入 OpenAI、New API 中转、DeepSeek 或 Gemini OpenAI 兼容端点。在项目根目录 <code>.env</code> 中配置以下变量即可生效：
        </p>
        <pre className="p-4 rounded-lg bg-slate-900 text-slate-100 text-xs overflow-x-auto">
{`AI_API_BASE_URL="https://api.openai.com/v1"
AI_API_KEY="sk-your-key"
AI_MODEL="gpt-4o-mini"`}
        </pre>
        <p className="text-xs text-emerald-600">
          提示：当 AI_API_KEY 留空时，系统会自动启用内置「数据库直连智能分析引擎」，无需 Key 即可实时问答库存、售后、订单与财务数据。
        </p>
      </div>

      <div className="saas-card p-6 space-y-3">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Database className="w-5 h-5 text-emerald-600" />
          数据库状态与切换说明
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          当前使用 <strong>Prisma ORM + SQLite</strong> 实现本地零配置持久化存储；如需部署至生产环境 PostgreSQL，只需修改 <code>prisma/schema.prisma</code> 的 <code>provider</code> 并更新 <code>DATABASE_URL</code>。
        </p>
      </div>

      <div className="saas-card p-6 space-y-2">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900">
          <ShieldCheck className="w-5 h-5 text-indigo-600" />
          角色权限概览（RBAC）
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
            <div className="font-semibold text-slate-800">超级管理员 (ADMIN)</div>
            <div className="text-slate-500 mt-1">全模块读写、财务报表、系统设置与 AI 助手全权限</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
            <div className="font-semibold text-slate-800">运营专员 (OPERATOR)</div>
            <div className="text-slate-500 mt-1">商品上下架、订单发货、售后退款审核与营销活动</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
            <div className="font-semibold text-slate-800">C 端买家 (BUYER)</div>
            <div className="text-slate-500 mt-1">商城浏览、SKU 下单结算、物流查看与售后退款申请</div>
          </div>
        </div>
      </div>
    </div>
  );
}
