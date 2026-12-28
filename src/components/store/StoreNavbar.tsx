"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { LayoutDashboard, LogIn, LogOut, PackageCheck, ShoppingBag } from "lucide-react";

interface SessionUser {
  username: string;
  nickname: string;
  role: string;
}

export function StoreNavbar() {
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.authenticated && data?.user) {
          setUser(data.user);
        }
      })
      .catch(() => {});
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/session", { method: "DELETE" });
    setUser(null);
    window.location.reload();
  }

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
        <Link href="/store" className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-[#1677ff] text-white flex items-center justify-center shadow-sm">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-slate-900 leading-tight">智联优品商城</div>
            <div className="text-[11px] text-slate-400">C 端买家前台 · 实时联动 ERP 库存</div>
          </div>
        </Link>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/store/orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-slate-600 hover:bg-slate-100 font-medium"
          >
            <PackageCheck className="w-4 h-4 text-[#1677ff]" />
            <span className="hidden sm:inline">我的订单与售后</span>
          </Link>
          {user ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-slate-600 hover:bg-slate-100 font-medium"
              title={`已登录：${user.nickname}（点击退出）`}
            >
              <LogOut className="w-4 h-4 text-slate-500" />
              <span className="hidden sm:inline">{user.nickname}</span>
            </button>
          ) : (
            <Link
              href="/login?redirect=/store"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-sm text-slate-700 hover:bg-slate-50 font-medium"
            >
              <LogIn className="w-4 h-4 text-[#1677ff]" />
              登录
            </Link>
          )}
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-medium shadow-sm transition"
          >
            <LayoutDashboard className="w-4 h-4" />
            <span className="hidden sm:inline">进入 B 端运营后台</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
