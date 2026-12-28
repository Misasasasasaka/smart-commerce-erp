"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  ChevronDown,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  UserCheck,
  X,
} from "lucide-react";
import { useCart } from "./CartContext";
import { buildSafeLoginUrl, useBuyerSession } from "./BuyerSessionContext";
import {
  getCurrentTheme,
  initThemeTransition,
  ThemeMode,
  toggleThemeWithRipple,
} from "@/lib/theme-animation";

export function StoreNavbar() {
  const pathname = usePathname();
  const { totalCount, setDrawerOpen, hydrated, showToast } = useCart();
  const { buyer, logout, loggingOut, logoutError, clearLogoutError } = useBuyerSession();

  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountMenuOpen && !mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAccountMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        accountMenuOpen &&
        accountMenuRef.current &&
        !accountMenuRef.current.contains(e.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [accountMenuOpen, mobileMenuOpen]);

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

  async function handleLogout() {
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    const res = await logout();
    if (res.ok) {
      showToast("已安全退出登录");
    }
  }

  const loginHref = buildSafeLoginUrl(pathname || "/store");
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
          {/* Unified Auth Entry */}
          {buyer ? (
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-xs font-medium text-[var(--el-text-color-primary)] hover:border-[#1677ff] transition"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="max-w-[76px] truncate hidden min-[400px]:inline">
                  {buyer.nickname}
                </span>
                <ChevronDown className="w-3 h-3 text-[var(--el-text-color-secondary)]" />
              </button>

              {accountMenuOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-xl bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] shadow-xl p-2 z-50 space-y-1">
                  <div className="px-2.5 py-1.5 border-b border-[var(--el-border-color-light)]">
                    <div className="text-xs font-semibold text-[var(--el-text-color-primary)] truncate">
                      {buyer.nickname}
                    </div>
                    <div className="text-[11px] text-[var(--el-text-color-secondary)] truncate">
                      @{buyer.username} · {buyer.region}
                    </div>
                  </div>
                  <Link
                    href="/store/orders"
                    onClick={() => setAccountMenuOpen(false)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[var(--el-text-color-primary)] hover:bg-[var(--el-fill-color-light)] flex items-center gap-1.5"
                  >
                    <PackageCheck className="w-3.5 h-3.5 text-[#1677ff]" />
                    我的订单与售后
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5 border-t border-[var(--el-border-color-light)] mt-1 pt-2"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    退出登录
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              href={loginHref}
              data-testid="store-navbar-login-link"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 h-9 rounded-lg border border-[#1677ff]/40 bg-[var(--el-color-primary-light-9)] text-xs font-semibold text-[#1677ff] dark:text-[#409eff] hover:bg-[#1677ff] hover:text-white transition"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>买家登录</span>
            </Link>
          )}

          {/* Quick Cart Drawer Button */}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="打开购物车抽屉"
            className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)] hover:border-[#1677ff] hover:text-[#1677ff] transition"
          >
            <ShoppingCart className="w-4 h-4" />
            {hydrated && totalCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                {totalCount > 99 ? "99+" : totalCount}
              </span>
            )}
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={theme === "dark" ? "切换到浅色主题" : "切换到深色主题"}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)] hover:border-[#1677ff] hover:text-[#1677ff] transition"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Admin Portal Link */}
          <Link
            href="/admin"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-[var(--el-border-color-light)] text-xs font-medium text-[var(--el-text-color-regular)] hover:border-[#1677ff] hover:text-[#1677ff] transition"
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            ERP 后台
          </Link>

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="展开导航菜单"
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)]"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] px-4 py-3 space-y-2">
          <div className="flex flex-col gap-1">
            <Link
              href="/store"
              className={`px-3 py-2 rounded-lg text-sm font-medium ${
                isHome
                  ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff]"
                  : "text-[var(--el-text-color-regular)]"
              }`}
            >
              精选首页
            </Link>
            <Link
              href="/store/cart"
              className={`px-3 py-2 rounded-lg text-sm font-medium flex items-center justify-between ${
                isCart
                  ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff]"
                  : "text-[var(--el-text-color-regular)]"
              }`}
            >
              <span>购物车与结算中心</span>
              {hydrated && totalCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-xs font-semibold">
                  {totalCount}
                </span>
              )}
            </Link>
            <Link
              href="/store/orders"
              className={`px-3 py-2 rounded-lg text-sm font-medium ${
                isOrders
                  ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff]"
                  : "text-[var(--el-text-color-regular)]"
              }`}
            >
              我的订单与售后
            </Link>
            <Link
              href="/admin"
              className="px-3 py-2 rounded-lg text-sm font-medium text-[var(--el-text-color-secondary)]"
            >
              进入 B 端 ERP 后台
            </Link>
          </div>

          <div className="pt-2 border-t border-[var(--el-border-color-light)]">
            {buyer ? (
              <div className="flex items-center justify-between px-3 py-1.5">
                <div className="text-xs text-[var(--el-text-color-primary)] font-medium">
                  已登录：{buyer.nickname}（@{buyer.username}）
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs text-rose-500 font-medium"
                >
                  退出登录
                </button>
              </div>
            ) : (
              <Link
                href={loginHref}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1677ff] text-white text-xs font-semibold"
              >
                <LogIn className="w-3.5 h-3.5" />
                前往统一安全登录页
              </Link>
            )}
          </div>
        </div>
      )}
      {logoutError && (
        <div
          role="alert"
          data-testid="logout-error-banner"
          className="border-t border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
        >
          <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
              <span>{logoutError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                data-testid="retry-logout-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500 hover:bg-rose-600 disabled:opacity-50 text-white font-medium transition"
              >
                <RefreshCw className={`w-3 h-3 ${loggingOut ? "animate-spin" : ""}`} />
                {loggingOut ? "正在重试..." : "重试退出"}
              </button>
              <button
                type="button"
                onClick={clearLogoutError}
                aria-label="关闭登出失败提示"
                className="p-1 rounded hover:bg-rose-500/15 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
