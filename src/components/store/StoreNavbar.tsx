"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  UserCheck,
  UserCircle2,
  X,
} from "lucide-react";
import { useCart } from "./CartContext";
import { useBuyerSession } from "./BuyerSessionContext";
import { getCurrentTheme, initThemeTransition, ThemeMode, toggleThemeWithRipple } from "@/lib/theme-animation";

export function StoreNavbar() {
  const pathname = usePathname();
  const { totalCount, setDrawerOpen, hydrated, showToast } = useCart();
  const { buyer, demoBuyers, loginAs, logout } = useBuyerSession();

  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  useEffect(() => {
    const initial = initThemeTransition();
    setTheme(initial);
  }, []);

  async function handleToggleTheme(e: React.MouseEvent<HTMLButtonElement>) {
    const next = await toggleThemeWithRipple(e);
    setTheme(next);
  }

  useEffect(() => {
    setTheme(getCurrentTheme());
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
  }, [pathname]);

  async function handleSwitchBuyer(username: string, nickname: string) {
    const res = await loginAs(username);
    if (res.ok) {
      showToast(`已切换买家会话：${nickname}`);
      setAccountMenuOpen(false);
      setMobileMenuOpen(false);
    } else {
      showToast(res.error || "登录失败");
    }
  }

  async function handleLogout() {
    await logout();
    showToast("已退出买家会话");
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
  }

  const isHome = pathname === "/store";
  const isCart = pathname === "/store/cart";
  const isOrders = pathname === "/store/orders";

  return (
    <header className="sticky top-0 z-30 bg-[var(--el-bg-color)]/95 backdrop-blur border-b border-[var(--el-border-color-light)] transition-colors">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
        <Link href="/store" className="flex items-center gap-2 sm:gap-2.5 shrink-0 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#1677ff] text-white flex items-center justify-center shadow-sm shrink-0">
            <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-[var(--el-text-color-primary)] leading-tight text-sm sm:text-base truncate">
              智联优品商城
            </div>
            <div className="text-[11px] text-[var(--el-text-color-secondary)] hidden sm:block">
              C 端买家前台 · 实时联动 ERP 库存
            </div>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center gap-1.5">
          <Link
            href="/store"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition ${
              isHome
                ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff] dark:text-[#409eff]"
                : "text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)]"
            }`}
          >
            <Store className="w-4 h-4" />
            精选首页
          </Link>

          <Link
            href="/store/cart"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition ${
              isCart
                ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff] dark:text-[#409eff]"
                : "text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)]"
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            结算中心
            {hydrated && totalCount > 0 && (
              <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[11px] font-semibold inline-flex items-center justify-center">
                {totalCount > 99 ? "99+" : totalCount}
              </span>
            )}
          </Link>

          <Link
            href="/store/orders"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition ${
              isOrders
                ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff] dark:text-[#409eff]"
                : "text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)]"
            }`}
          >
            <PackageCheck className="w-4 h-4" />
            我的订单与售后
          </Link>
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Buyer Signed Session Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-xs font-medium text-[var(--el-text-color-primary)] hover:border-[#1677ff] transition"
            >
              {buyer ? (
                <UserCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <UserCircle2 className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] shrink-0" />
              )}
              <span className="max-w-[72px] truncate hidden min-[400px]:inline">
                {buyer ? buyer.nickname : "买家登录"}
              </span>
              <ChevronDown className="w-3 h-3 text-[var(--el-text-color-secondary)]" />
            </button>

            {accountMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 rounded-xl bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] shadow-xl p-2 z-50 space-y-1">
                <div className="px-2.5 py-1.5 text-[11px] text-[var(--el-text-color-secondary)] border-b border-[var(--el-border-color-light)]">
                  {buyer ? `当前签名会话：${buyer.nickname} (${buyer.username})` : "选择演示买家建立签名会话"}
                </div>
                {demoBuyers.map((db) => (
                  <button
                    key={db.username}
                    type="button"
                    onClick={() => handleSwitchBuyer(db.username, db.nickname)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition ${
                      buyer?.username === db.username
                        ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff] font-semibold"
                        : "text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)]"
                    }`}
                  >
                    <span>{db.nickname}</span>
                    <span className="text-[10px] text-[var(--el-text-color-secondary)]">
                      {db.region}
                    </span>
                  </button>
                ))}
                {buyer && (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5 border-t border-[var(--el-border-color-light)] mt-1 pt-2"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    退出登录
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="打开快捷购物车"
            className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)] hover:border-[#1677ff] hover:text-[#1677ff] transition"
          >
            <ShoppingCart className="w-4 h-4" />
            {hydrated && totalCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow">
                {totalCount > 99 ? "99+" : totalCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label="切换浅色或暗黑主题"
            title={theme === "dark" ? "切换到浅色模式" : "切换到暗黑模式"}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)] hover:border-[#1677ff] hover:text-[#1677ff] transition"
          >
            {theme === "dark" ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <Link
            href="/admin"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-xs sm:text-sm font-medium shadow-sm transition"
          >
            <LayoutDashboard className="w-4 h-4" />
            进入 B 端后台
          </Link>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="展开导航菜单"
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--el-border-color-light)] text-[var(--el-text-color-regular)]"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] px-4 py-3 space-y-1.5">
          <Link
            href="/store"
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)]"
          >
            <Store className="w-4 h-4 text-[#1677ff]" />
            精选首页
          </Link>
          <Link
            href="/store/cart"
            className="flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)]"
          >
            <span className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-[#1677ff]" />
              购物车与结算中心
            </span>
            {hydrated && totalCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-xs">
                {totalCount}
              </span>
            )}
          </Link>
          <Link
            href="/store/orders"
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)]"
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
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-[#1677ff] text-white"
          >
            <LayoutDashboard className="w-4 h-4" />
            <span className="hidden sm:inline">进入 B 端运营后台</span>
          </Link>
        </div>
      )}
    </header>
  );
}
