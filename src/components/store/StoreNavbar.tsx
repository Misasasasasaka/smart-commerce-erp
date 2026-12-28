"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Menu,
  Moon,
  PackageCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  X,
} from "lucide-react";
import { useCart } from "./CartContext";
import { getCurrentTheme, initThemeTransition, ThemeMode, toggleThemeWithRipple } from "@/lib/theme-animation";

export function StoreNavbar() {
  const pathname = usePathname();
  const { totalCount, setDrawerOpen, hydrated } = useCart();
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
  }, [pathname]);

  const isHome = pathname === "/store";
  const isCart = pathname === "/store/cart";
  const isOrders = pathname === "/store/orders";

  return (
    <header className="sticky top-0 z-30 bg-[var(--el-bg-color)]/95 backdrop-blur border-b border-[var(--el-border-color-light)] transition-colors">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link href="/store" className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-[#1677ff] text-white flex items-center justify-center shadow-sm">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-[var(--el-text-color-primary)] leading-tight text-sm sm:text-base">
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
        <div className="flex items-center gap-2">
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
            我的订单与售后
          </Link>
          <Link
            href="/admin"
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-[#1677ff] text-white"
          >
            <LayoutDashboard className="w-4 h-4" />
            进入 B 端运营后台
          </Link>
        </div>
      )}
    </header>
  );
}
