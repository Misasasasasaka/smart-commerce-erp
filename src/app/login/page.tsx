"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Loader2, Lock, ShieldCheck, ShoppingBag, User } from "lucide-react";
import { initThemeTransition } from "@/lib/theme-animation";

interface SessionStatusResponse {
  authenticated?: boolean;
  authReady?: boolean;
  passwordRequired?: boolean;
  demoLoginEnabled?: boolean;
  authMode?: string;
  error?: string;
}

/**
 * 使用 URL 同源规范化校验 redirect 参数，严格拦截：
 * - 跨域 URL（https://attacker.example）
 * - 混合斜杠 / 反斜杠开放重定向（/\attacker.example、//attacker.example）
 * - 控制字符与回环 /login
 */
function getSafeRedirectPath(raw: string | null): string {
  if (!raw || typeof raw !== "string") return "/admin";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.includes("\\") || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return "/admin";
  }
  const baseOrigin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://smart-commerce-erp.local";
  try {
    const parsed = new URL(trimmed, baseOrigin);
    if (parsed.origin !== baseOrigin) return "/admin";
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("/login")) {
      return "/admin";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/admin";
  }
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = getSafeRedirectPath(searchParams.get("redirect"));

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [status, setStatus] = useState<SessionStatusResponse | null>(null);

  useEffect(() => {
    initThemeTransition();
  }, []);

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as SessionStatusResponse;
        setStatus(data);
        if (res.ok && data.authenticated) {
          router.replace(redirectTarget);
        }
      })
      .catch(() => {
        setStatus({ authReady: false, error: "无法连接服务端认证接口" });
      });
  }, [redirectTarget, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "登录失败，请检查账号与密码");
        return;
      }
      router.replace(redirectTarget);
      router.refresh();
    } catch {
      setErrorMsg("网络请求异常，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  const isUnconfigured = status !== null && status.authReady === false;

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{ backgroundColor: "var(--el-bg-color-page)" }}
    >
      <div
        className="w-full max-w-md rounded-2xl border shadow-lg p-6 sm:p-8 space-y-6"
        style={{
          backgroundColor: "var(--el-bg-color)",
          borderColor: "var(--el-border-color-light)",
        }}
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#409eff] text-white flex items-center justify-center shadow-sm shrink-0">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold" style={{ color: "var(--el-text-color-primary)" }}>
              优选商城 ERP 安全登录
            </h1>
            <p className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
              服务端签名 HttpOnly 会话与 RBAC 权限认证
            </p>
          </div>
        </div>

        {isUnconfigured && (
          <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>服务端认证尚未配置完成（Fail-Closed）</span>
            </div>
            <p style={{ color: "var(--el-text-color-regular)" }}>
              {status?.error || "请在服务端配置强 SESSION_SECRET 与按账号独立密码哈希凭据后再登录。"}
            </p>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-500 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium" style={{ color: "var(--el-text-color-regular)" }}>
              用户名
            </label>
            <div className="relative">
              <User
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: "var(--el-text-color-secondary)" }}
              />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="请输入系统账号或买家用户名"
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border focus:outline-none focus:border-[#409eff]"
                style={{
                  backgroundColor: "var(--el-fill-color-light)",
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-primary)",
                }}
              />
            </div>
          </div>

          {!status?.demoLoginEnabled && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium" style={{ color: "var(--el-text-color-regular)" }}>
                账号独立密码
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                  style={{ color: "var(--el-text-color-secondary)" }}
                />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入该账号的独立密码"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border focus:outline-none focus:border-[#409eff]"
                  style={{
                    backgroundColor: "var(--el-fill-color-light)",
                    borderColor: "var(--el-border-color-light)",
                    color: "var(--el-text-color-primary)",
                  }}
                />
              </div>
            </div>
          )}

          {status?.demoLoginEnabled && (
            <div className="p-2.5 rounded-lg border border-blue-500/30 bg-blue-500/10 text-xs flex items-center gap-2 text-blue-600 dark:text-blue-400">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>当前处于本地非生产显式演示模式（生产环境默认禁用）。</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || isUnconfigured}
            className="w-full py-2.5 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在验证身份...</span>
              </>
            ) : (
              <span>登录系统</span>
            )}
          </button>
        </form>

        <div
          className="pt-3 border-t flex items-center justify-between text-xs"
          style={{ borderColor: "var(--el-border-color-light)", color: "var(--el-text-color-secondary)" }}
        >
          <Link href="/store" className="text-[#409eff] hover:underline">
            返回 C 端买家商城
          </Link>
          <span>受服务端签名会话保护</span>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen flex items-center justify-center text-sm"
          style={{ backgroundColor: "var(--el-bg-color-page)", color: "var(--el-text-color-secondary)" }}
        >
          正在加载登录页...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
