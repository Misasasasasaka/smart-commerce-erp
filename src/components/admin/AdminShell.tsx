"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  Bot,
  Box,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Home,
  Mail,
  Megaphone,
  Package,
  RotateCcw,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
} from "lucide-react";
import { AiAssistantDrawer } from "./AiAssistantDrawer";

const NAV_ITEMS = [
  { href: "/admin", label: "首页总览", icon: Home },
  { href: "/admin/products", label: "商品管理", icon: Package },
  { href: "/admin/orders", label: "销售管理", icon: ClipboardList },
  { href: "/admin/after-sales", label: "售后管理", icon: RotateCcw },
  { href: "/admin/procurement", label: "采购管理", icon: ShoppingCart },
  { href: "/admin/inventory", label: "库存管理", icon: Box },
  { href: "/admin/finance", label: "财务管理", icon: CreditCard },
  { href: "/admin/marketing", label: "营销与评价", icon: Megaphone },
  { href: "/admin/settings", label: "系统与 AI", icon: Settings },
];

const QUICK_REPORTS = [
  { label: "销售订单执行表", href: "/admin/orders" },
  { label: "采购订单执行表", href: "/admin/procurement" },
  { label: "库存余额表", href: "/admin/inventory" },
  { label: "应收应付明细表", href: "/admin/finance" },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((item) =>
    item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href)
  );
  const pageTitle = currentNav?.label || "首页总览";

  return (
    <div className="min-h-screen flex bg-[#f5f7fa]">
      {/* Left Sidebar */}
      <aside
        className={`${
          collapsed ? "w-16" : "w-56"
        } bg-white border-r border-slate-200/80 flex flex-col justify-between transition-all duration-200 shrink-0 sticky top-0 h-screen`}
      >
        <div>
          {/* Logo */}
          <div className="h-16 px-4 flex items-center gap-2.5 border-b border-slate-100">
            <div className="w-8 h-8 rounded-lg bg-[#1677ff] text-white flex items-center justify-center shrink-0 shadow-sm">
              <ShoppingBag className="w-4 h-4" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-[#1677ff] leading-tight truncate">
                  智联云 ERP
                </div>
                <div className="text-[11px] text-slate-400 truncate">电商与企业数字化平台</div>
              </div>
            )}
          </div>

          {/* Nav Menu */}
          <nav className="p-2.5 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    active
                      ? "bg-blue-50 text-[#1677ff]"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#1677ff]" : "text-slate-400"}`} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          {/* 常用报表 */}
          {!collapsed && (
            <div className="mt-4 px-4 pt-4 border-t border-slate-100">
              <div className="text-xs font-semibold text-slate-400 mb-2 flex items-center justify-between">
                <span>常用报表</span>
                <BarChart3 className="w-3.5 h-3.5" />
              </div>
              <div className="space-y-1.5">
                {QUICK_REPORTS.map((r) => (
                  <Link
                    key={r.label}
                    href={r.href}
                    className="block text-xs text-slate-500 hover:text-[#1677ff] py-1 truncate"
                  >
                    • {r.label}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Collapse footer */}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="h-11 px-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-50"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          {!collapsed && <span>收起菜单</span>}
        </button>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200/80 px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-semibold text-slate-800">{pageTitle}</h1>
            <Link
              href="/store"
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-blue-50 text-[#1677ff] hover:bg-blue-100 font-medium transition"
            >
              <Store className="w-3.5 h-3.5" />
              访问 C 端买家商城
            </Link>
          </div>

          <div className="hidden md:flex items-center flex-1 max-w-md relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3" />
            <input
              type="text"
              placeholder="搜索菜单、商品、订单号或报表数据..."
              className="w-full pl-9 pr-4 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-full focus:outline-none focus:border-[#1677ff] focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setAiOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#1677ff] text-xs font-medium transition"
            >
              <Bot className="w-4 h-4" />
              AI 助手
            </button>

            <button type="button" className="relative p-2 text-slate-500 hover:text-slate-800">
              <Bell className="w-4 h-4" />
              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center">
                8
              </span>
            </button>
            <button type="button" className="relative p-2 text-slate-500 hover:text-slate-800">
              <Mail className="w-4 h-4" />
              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center">
                5
              </span>
            </button>

            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-[#1677ff] text-white text-xs font-bold flex items-center justify-center">
                随
              </div>
              <span className="text-sm font-medium text-slate-700 hidden sm:inline">随心系</span>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-5 lg:p-6">
          {/* Allow dashboard page to open drawer via custom event */}
          <AiTriggerListener onOpen={() => setAiOpen(true)} />
          {children}
        </main>

        <footer className="px-6 py-3 text-xs text-slate-400 flex items-center justify-between border-t border-slate-200/60 bg-white/60">
          <span>© 2026 Smart Commerce ERP · 智联云电商与数字化管理平台</span>
          <span>当前版本: V3.2.1</span>
        </footer>
      </div>

      <AiAssistantDrawer open={aiOpen} onClose={() => setAiOpen(false)} pageContext={pageTitle} />
    </div>
  );
}

function AiTriggerListener({ onOpen }: { onOpen: () => void }) {
  React.useEffect(() => {
    const handler = () => onOpen();
    window.addEventListener("open-ai-assistant", handler);
    return () => window.removeEventListener("open-ai-assistant", handler);
  }, [onOpen]);
  return null;
}
