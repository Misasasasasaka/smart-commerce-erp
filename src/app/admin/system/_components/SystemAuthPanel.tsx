"use client";

import React, { useState } from "react";
import { KeyRound, Loader2, LogIn, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";

export interface SessionUser {
  id: string;
  username: string;
  nickname: string;
  role: string;
  status: string;
}

interface SystemAuthPanelProps {
  status: "unauthenticated" | "forbidden" | "authenticated";
  errorMessage?: string;
  currentUser?: SessionUser | null;
  passcodeRequired?: boolean;
  onAuthChanged: () => void;
}

export function SystemAuthPanel({
  status,
  errorMessage,
  currentUser,
  passcodeRequired = true,
  onAuthChanged,
}: SystemAuthPanelProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState("");

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (loading || !username.trim()) return;
    setLoading(true);
    setSubmitError("");
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password: password || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || "登录认证失败");
        return;
      }
      setPassword("");
      window.dispatchEvent(new CustomEvent("auth-session-changed"));
      onAuthChanged();
    } catch {
      setSubmitError("网络异常，无法完成登录认证");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setLoading(true);
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
      window.dispatchEvent(new CustomEvent("auth-session-changed"));
      onAuthChanged();
    } finally {
      setLoading(false);
    }
  }

  if (status === "authenticated" && currentUser) {
    return (
      <div
        className="saas-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{ borderColor: "var(--el-border-color-light)" }}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          <span style={{ color: "var(--el-text-color-primary)" }}>
            当前服务端签名会话：<strong>{currentUser.nickname}</strong>（
            <code className="font-mono">{currentUser.username}</code> · {currentUser.role}）
          </span>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={handleLogout}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border transition hover:opacity-80"
          style={{
            borderColor: "var(--el-border-color-light)",
            color: "var(--el-text-color-regular)",
          }}
        >
          <LogOut className="w-3.5 h-3.5" />
          退出登录
        </button>
      </div>
    );
  }

  return (
    <div className="saas-card max-w-lg mx-auto p-6 space-y-4">
      <div className="flex items-start gap-3">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            status === "forbidden"
              ? "bg-rose-500/10 text-rose-500"
              : "bg-blue-500/10 text-[#409eff]"
          }`}
        >
          {status === "forbidden" ? (
            <ShieldAlert className="w-5 h-5" />
          ) : (
            <KeyRound className="w-5 h-5" />
          )}
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
            {status === "forbidden" ? "权限不足（HTTP 403）" : "需要服务端身份认证（HTTP 401）"}
          </h3>
          <p className="text-xs leading-relaxed" style={{ color: "var(--el-text-color-secondary)" }}>
            {errorMessage ||
              "系统管理、内部 AI 经营助手与采购写入接口已启用服务端按账号独立凭据校验与 RBAC 权限门禁。请使用具备相应权限的账号登录。"}
          </p>
        </div>
      </div>

      {status === "forbidden" && currentUser && (
        <div
          className="p-3 rounded-lg border text-xs flex items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--el-fill-color-light)",
            borderColor: "var(--el-border-color-light)",
          }}
        >
          <span style={{ color: "var(--el-text-color-regular)" }}>
            当前账号：<code className="font-mono">{currentUser.username}</code>（{currentUser.role}）
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={handleLogout}
            className="text-[#409eff] hover:underline font-medium"
          >
            退出并切换账号
          </button>
        </div>
      )}

      <form onSubmit={handleLogin} className="space-y-3 text-sm">
        {submitError && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs">
            {submitError}
          </div>
        )}

        <div>
          <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
            登录用户名
          </label>
          <input
            required
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="请输入后端已配置凭据的账号名"
            className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[#409eff]"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
              color: "var(--el-text-color-primary)",
            }}
          />
        </div>

        {passcodeRequired && (
          <div>
            <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
              账号独立密码（服务端按账号 scrypt 哈希校验）
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入该账号的独立密码"
              className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[#409eff]"
              style={{
                backgroundColor: "var(--el-fill-color-light)",
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-primary)",
              }}
            />
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2 px-4 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              正在验证账号凭据...
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4" />
              验证凭据并登录
            </>
          )}
        </button>
      </form>
    </div>
  );
}
