"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Database,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { SessionUser, SystemAuthPanel } from "../system/_components/SystemAuthPanel";

interface AiHealthPayload {
  status?: string;
  ok: boolean;
  mode?: "llm" | "local-db-engine";
  model?: string;
  baseUrlHost?: string;
  apiKeyConfigured?: boolean;
  apiKeyStatusLabel?: string;
  llmReachable?: boolean | null;
  dbConnected?: boolean;
  dbStats?: {
    products: number;
    orders: number;
    users: number;
    roles: number;
    purchaseOrders: number;
  };
  latencyMs?: number;
  message?: string;
  checkedAt: string;
}

interface RoleItem {
  id: string;
  roleName: string;
  roleKey: string;
  description: string;
  userCount: number;
}

export default function AdminSettingsPage() {
  const [health, setHealth] = useState<AiHealthPayload | null>(null);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [rolesNotice, setRolesNotice] = useState("");
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [passcodeRequired, setPasscodeRequired] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");

  const fetchStatus = useCallback(async (probeUpstream: boolean) => {
    setChecking(true);
    setCheckError("");
    try {
      const res = await fetch("/api/ai/health", {
        method: probeUpstream ? "POST" : "GET",
      });
      const data = await res.json();
      if (res.ok) {
        setHealth(data);
      } else {
        setCheckError(data.error || "检测 AI 服务状态失败");
      }
    } catch {
      setCheckError("网络异常，无法连接 /api/ai/health");
    } finally {
      setChecking(false);
    }
  }, []);

  const fetchAuthAndRoles = useCallback(async () => {
    try {
      const authRes = await fetch("/api/auth/session");
      const authData = await authRes.json();
      setPasscodeRequired(Boolean(authData?.passwordRequired ?? authData?.passcodeRequired));
      if (authRes.ok && authData?.authenticated) {
        setCurrentUser(authData.user || null);
      } else {
        setCurrentUser(null);
      }
    } catch {
      setCurrentUser(null);
    }

    try {
      const rolesRes = await fetch("/api/system/roles");
      const rolesData = await rolesRes.json();
      if (rolesRes.ok && Array.isArray(rolesData?.items)) {
        setRoles(rolesData.items);
        setRolesNotice("");
      } else {
        setRoles([]);
        setRolesNotice(rolesData?.error || "需具备角色管理权限后方可查看实时 RBAC 详情");
      }
    } catch {
      setRoles([]);
      setRolesNotice("暂时无法加载实时角色概览");
    }
  }, []);

  useEffect(() => {
    fetchStatus(false);
    fetchAuthAndRoles();
  }, [fetchStatus, fetchAuthAndRoles]);

  function openAiDrawer() {
    window.dispatchEvent(new CustomEvent("open-ai-assistant"));
  }

  return (
    <div className="max-w-4xl space-y-5">
      {/* Server-Side Auth Session Bar */}
      <SystemAuthPanel
        status={currentUser ? "authenticated" : "unauthenticated"}
        currentUser={currentUser}
        passcodeRequired={passcodeRequired}
        errorMessage="在此建立服务端签名 HttpOnly 会话后，即可在系统管理页面与 AI 确认式采购写库接口中通过 RBAC 权限校验。"
        onAuthChanged={() => { fetchAuthAndRoles(); fetchStatus(false); }}
      />

      {/* AI Service Configuration & Connectivity Check */}
      <div className="saas-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
            <Bot className="w-5 h-5 text-[#409eff]" />
            AI 智能助手模型配置与连通性检测
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openAiDrawer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition hover:opacity-85"
              style={{
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-primary)",
              }}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#409eff]" />
              打开 AI 助手
            </button>
            <button
              type="button"
              disabled={checking}
              onClick={() => fetchStatus(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-50 text-white text-xs font-medium transition"
            >
              {checking ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  正在检测...
                </>
              ) : (
                <>
                  <Activity className="w-3.5 h-3.5" />
                  AI 服务连通性检测
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Health Result */}
        {checkError && (
          <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{checkError}</span>
          </div>
        )}

        {health && health.mode && (
          <div
            className="rounded-xl border p-4 space-y-3"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                {health.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span style={{ color: "var(--el-text-color-primary)" }}>
                  当前运行模式：
                  {health.mode === "llm" ? "OpenAI 兼容大模型模式 (LLM)" : "本地数据库直连引擎 (Local DB Engine)"}
                </span>
              </div>
              <span className="text-[11px] font-mono" style={{ color: "var(--el-text-color-secondary)" }}>
                延迟 {health.latencyMs} ms · 检测于 {new Date(health.checkedAt).toLocaleTimeString("zh-CN")}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div
                className="p-2.5 rounded-lg border"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                }}
              >
                <div style={{ color: "var(--el-text-color-secondary)" }}>当前模型</div>
                <div className="font-mono font-semibold mt-0.5 truncate" style={{ color: "var(--el-text-color-primary)" }}>
                  {health.model}
                </div>
              </div>
              <div
                className="p-2.5 rounded-lg border"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                }}
              >
                <div style={{ color: "var(--el-text-color-secondary)" }}>API 密钥状态</div>
                <div className="font-medium mt-0.5" style={{ color: health.apiKeyConfigured ? "#10b981" : "var(--el-color-primary)" }}>
                  {health.apiKeyStatusLabel}
                </div>
              </div>
              <div
                className="p-2.5 rounded-lg border"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                }}
              >
                <div style={{ color: "var(--el-text-color-secondary)" }}>上游端点</div>
                <div className="font-mono text-[11px] mt-0.5 truncate" style={{ color: "var(--el-text-color-regular)" }}>
                  {health.baseUrlHost}
                </div>
              </div>
              <div
                className="p-2.5 rounded-lg border"
                style={{
                  backgroundColor: "var(--el-bg-color)",
                  borderColor: "var(--el-border-color-light)",
                }}
              >
                <div style={{ color: "var(--el-text-color-secondary)" }}>数据库连接</div>
                <div className={`font-semibold mt-0.5 ${health.dbConnected ? "text-emerald-500" : "text-rose-500"}`}>
                  {health.dbConnected ? "正常在线" : "连接异常"}
                </div>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: "var(--el-text-color-regular)" }}>
              {health.message}
            </p>
          </div>
        )}

        <p className="text-xs leading-relaxed" style={{ color: "var(--el-text-color-secondary)" }}>
          平台 AI 助手后端接口（<code>/api/ai/chat</code>、<code>/api/ai/action</code>、<code>/api/ai/health</code>）原生兼容 OpenAI Chat Completions 协议，且服务端绝不向浏览器暴露明文密钥。在项目根目录 <code>.env</code> 中配置以下变量即可切换至外部大模型：
        </p>
        <pre
          className="p-4 rounded-lg text-xs overflow-x-auto border font-mono"
          style={{
            backgroundColor: "var(--el-fill-color-light)",
            borderColor: "var(--el-border-color-light)",
            color: "var(--el-text-color-primary)",
          }}
        >
{`AI_API_BASE_URL="https://api.openai.com/v1"
AI_API_KEY="sk-your-key"
AI_MODEL="gpt-4o-mini"`}
        </pre>
      </div>

      {/* Database Status */}
      <div className="saas-card p-6 space-y-3">
        <div className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
          <Database className="w-5 h-5 text-emerald-500" />
          数据库状态与实时记录概览
        </div>
        <p className="text-xs leading-relaxed" style={{ color: "var(--el-text-color-secondary)" }}>
          当前使用 <strong>Prisma ORM + SQLite</strong> 实现本地零配置持久化存储；所有 AI 确认式采购写库与 RBAC 角色用户变更均通过 <code>prisma.$transaction</code> 原子写入数据库。
        </p>
        {health?.dbConnected && health.dbStats && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1 text-xs">
            {[
              { label: "商品 SKU", value: health.dbStats.products },
              { label: "销售订单", value: health.dbStats.orders },
              { label: "采购订单", value: health.dbStats.purchaseOrders },
              { label: "系统用户", value: health.dbStats.users },
              { label: "RBAC 角色", value: health.dbStats.roles },
            ].map((item) => (
              <div
                key={item.label}
                className="p-3 rounded-lg border text-center"
                style={{
                  backgroundColor: "var(--el-fill-color-light)",
                  borderColor: "var(--el-border-color-light)",
                }}
              >
                <div className="text-lg font-bold" style={{ color: "var(--el-color-primary)" }}>
                  {item.value}
                </div>
                <div className="mt-0.5" style={{ color: "var(--el-text-color-secondary)" }}>
                  {item.label}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* RBAC Overview */}
      <div className="saas-card p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
            <ShieldCheck className="w-5 h-5 text-indigo-500" />
            角色权限概览（RBAC 实时同步）
          </div>
          <Link
            href="/admin/system/roles"
            className="inline-flex items-center gap-1 text-xs text-[#409eff] hover:underline font-medium"
          >
            管理角色权限
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>

        {roles.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
            {roles.map((r) => (
              <div
                key={r.id}
                className="p-3.5 rounded-lg border space-y-1"
                style={{
                  backgroundColor: "var(--el-fill-color-light)",
                  borderColor: "var(--el-border-color-light)",
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold" style={{ color: "var(--el-text-color-primary)" }}>
                    {r.roleName} ({r.roleKey})
                  </span>
                  <span style={{ color: "var(--el-text-color-secondary)" }}>{r.userCount} 人</span>
                </div>
                <div style={{ color: "var(--el-text-color-secondary)" }}>{r.description}</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            {rolesNotice || "暂无角色数据"}
          </p>
        )}
      </div>
    </div>
  );
}
