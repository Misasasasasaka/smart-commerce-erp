"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  ChevronRight,
  ClipboardList,
  CloudSun,
  CreditCard,
  FileText,
  Package,
  RefreshCw,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import { AiAssistantCard } from "@/components/admin/AiAssistantCard";
import { ComboBarLineChart, DonutChart } from "@/components/admin/MiniCharts";
import { formatCurrency, formatDateTime, formatRelativeTime } from "@/lib/format";

type TimeRange = "7d" | "month" | "6m";
type PendingTab = "all" | "procurement" | "sales" | "afterSale" | "inventory";

interface PendingBusinessItem {
  id: string;
  category: "procurement" | "sales" | "afterSale" | "inventory";
  categoryLabel: string;
  code: string;
  title: string;
  subtitle: string;
  amount: number | null;
  badge: string;
  badgeTone: "amber" | "blue" | "rose" | "indigo" | "emerald";
  href: string;
  createdAt: string;
}

interface DashboardData {
  range: TimeRange;
  updatedAt: string;
  financialsRestricted?: boolean;
  operator?: {
    username: string;
    nickname: string;
    role: string;
  };
  kpis: {
    totalSales: number | null;
    totalPurchase: number | null;
    inventoryAsset: number | null;
    receivable: number | null;
    totalOrders: number;
    totalRefund: number | null;
    pendingRefundAmount: number | null;
    grossMargin: number | null;
    netSales: number | null;
  };
  salesTrend: Array<{
    label: string;
    bar: number;
    line: number;
    orderCount: number;
  }>;
  stockAlerts: {
    highStockCount: number;
    lowStockCount: number;
    outOfStockCount: number;
    expiringCount: number;
  };
  orderStatusCounts: {
    COMPLETED: number;
    IN_PROGRESS: number;
    PENDING_SHIP: number;
    CLOSED: number;
  };
  pendingTasks: {
    ordersToShip: number;
    poToArrive: number;
    afterSalesPending: number;
    ordersToAudit: number;
  };
  pendingItems: PendingBusinessItem[];
  pendingCounts: {
    all: number;
    procurement: number;
    sales: number;
    afterSale: number;
    inventory: number;
  };
  activities: Array<{
    id: string;
    type: string;
    title: string;
    detail: string;
    timeLabel: string;
    createdAt?: string;
  }>;
}

const RANGE_OPTIONS: Array<{ value: TimeRange; label: string }> = [
  { value: "7d", label: "近7天" },
  { value: "month", label: "本月" },
  { value: "6m", label: "近6个月" },
];

const PENDING_TABS: Array<{ key: PendingTab; label: string }> = [
  { key: "all", label: "全部" },
  { key: "procurement", label: "采购" },
  { key: "sales", label: "销售" },
  { key: "afterSale", label: "售后" },
  { key: "inventory", label: "库存" },
];

const QUICK_LINKS = [
  { label: "新增销售订单", href: "/admin/orders", icon: ClipboardList, bg: "bg-blue-500/15 text-blue-500" },
  { label: "新增采购订单", href: "/admin/procurement", icon: ShoppingCart, bg: "bg-emerald-500/15 text-emerald-500" },
  { label: "商品资料", href: "/admin/products", icon: Package, bg: "bg-amber-500/15 text-amber-500" },
  { label: "售后审核", href: "/admin/after-sales", icon: FileText, bg: "bg-rose-500/15 text-rose-500" },
  { label: "库存查询", href: "/admin/inventory", icon: Box, bg: "bg-teal-500/15 text-teal-500" },
  { label: "应收应付", href: "/admin/finance", icon: CreditCard, bg: "bg-indigo-500/15 text-indigo-500" },
  { label: "营销评价", href: "/admin/marketing", icon: Users, bg: "bg-purple-500/15 text-purple-500" },
  { label: "AI 配置", href: "/admin/settings", icon: Wallet, bg: "bg-sky-500/15 text-sky-500" },
];

const BADGE_STYLES: Record<PendingBusinessItem["badgeTone"], string> = {
  amber: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  blue: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  rose: "bg-rose-500/15 text-rose-500 border-rose-500/30",
  indigo: "bg-indigo-500/15 text-indigo-500 border-indigo-500/30",
  emerald: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
};

const CATEGORY_PILL: Record<PendingBusinessItem["category"], string> = {
  procurement: "bg-emerald-500/15 text-emerald-500",
  sales: "bg-blue-500/15 text-blue-500",
  afterSale: "bg-rose-500/15 text-rose-500",
  inventory: "bg-amber-500/15 text-amber-500",
};

export default function AdminDashboardPage() {
  const [range, setRange] = useState<TimeRange>("month");
  const [activeTab, setActiveTab] = useState<PendingTab>("all");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // 仅在客户端挂载后初始化并按 30s 轻量刷新相对时间，避免 SSR 水合不一致
  const [nowMs, setNowMs] = useState<number | null>(null);

  // 防止快速切换时间范围时旧请求晚于新请求返回并覆盖状态
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadDashboard = useCallback(async (selectedRange: TimeRange, isManualRefresh = false) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++requestIdRef.current;

    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/dashboard?range=${selectedRange}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const json = await res.json();
      if (reqId !== requestIdRef.current) return;
      if (!res.ok) {
        throw new Error(json?.error || "工作台数据加载失败");
      }
      setData(json);
    } catch (err) {
      if (controller.signal.aborted || reqId !== requestIdRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : "网络异常，请重试");
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadDashboard(range, false);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [range, loadDashboard]);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const openAi = () => window.dispatchEvent(new CustomEvent("open-ai-assistant"));

  const rangeLabel = RANGE_OPTIONS.find((r) => r.value === range)?.label || "本月";

  const kpiCards = [
    {
      title: `销售金额 (${rangeLabel})`,
      value: data ? (data.kpis.totalSales !== null ? formatCurrency(data.kpis.totalSales) : "无财务权限") : "—",
      subtext: data
        ? data.kpis.grossMargin !== null
          ? `综合毛利率 ${data.kpis.grossMargin.toFixed(1)}% · 共 ${data.kpis.totalOrders} 笔`
          : `共 ${data.kpis.totalOrders} 笔订单`
        : "加载中...",
      subTone:
        data && data.kpis.grossMargin !== null && data.kpis.grossMargin < 0
          ? "text-rose-500"
          : "text-emerald-500",
      iconBg: "bg-[#1677ff]",
      icon: ShoppingCart,
    },
    {
      title: `采购金额 (${rangeLabel})`,
      value: data ? (data.kpis.totalPurchase !== null ? formatCurrency(data.kpis.totalPurchase) : "无财务权限") : "—",
      subtext: data ? `待到货采购单 ${data.pendingTasks.poToArrive} 笔` : "加载中...",
      subTone: "text-[var(--el-text-color-secondary)]",
      iconBg: "bg-emerald-500",
      icon: Package,
    },
    {
      title: "库存资产估值 (实时)",
      value: data ? (data.kpis.inventoryAsset !== null ? formatCurrency(data.kpis.inventoryAsset) : "无财务权限") : "—",
      subtext: data
        ? `低库存 ${data.stockAlerts.lowStockCount} · 缺货 ${data.stockAlerts.outOfStockCount}`
        : "加载中...",
      subTone:
        data && data.stockAlerts.outOfStockCount > 0
          ? "text-rose-500"
          : "text-amber-500",
      iconBg: "bg-amber-500",
      icon: Box,
    },
    {
      title: "待核销应收账款",
      value: data ? (data.kpis.receivable !== null ? formatCurrency(data.kpis.receivable) : "无财务权限") : "—",
      subtext: data
        ? data.kpis.totalRefund !== null && data.kpis.pendingRefundAmount !== null
          ? `已退 ${formatCurrency(data.kpis.totalRefund, false)} · 待审退款 ${formatCurrency(data.kpis.pendingRefundAmount, false)}`
          : "仅财务授权角色可见金额明细"
        : "加载中...",
      subTone: "text-blue-500",
      iconBg: "bg-blue-500",
      icon: Wallet,
    },
  ];

  const orderSegments = [
    { label: "已完成", value: data?.orderStatusCounts.COMPLETED ?? 0, color: "#3b82f6" },
    { label: "执行中", value: data?.orderStatusCounts.IN_PROGRESS ?? 0, color: "#10b981" },
    { label: "待发货", value: data?.orderStatusCounts.PENDING_SHIP ?? 0, color: "#f59e0b" },
    { label: "已关闭", value: data?.orderStatusCounts.CLOSED ?? 0, color: "#94a3b8" },
  ];

  const filteredPending = useMemo(() => {
    const items = data?.pendingItems || [];
    if (activeTab === "all") return items;
    return items.filter((item) => item.category === activeTab);
  }, [data?.pendingItems, activeTab]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* 左侧主内容区 (9 cols) */}
      <div className="xl:col-span-9 space-y-5">
        {/* 顶部问候与时间维度控制栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[var(--el-text-color-primary)]">{data?.operator?.nickname || "随心系"}，欢迎回来！</h2>
            <p className="text-xs text-[var(--el-text-color-secondary)] mt-1">
              实时掌握 C 端商城交易、供应链采购、库存与财务数据
              {data?.updatedAt ? ` · 最近同步 ${formatDateTime(data.updatedAt)}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 时间范围切换 */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg border"
              style={{
                backgroundColor: "var(--el-fill-color-light)",
                borderColor: "var(--el-border-color-light)",
              }}
            >
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setRange(opt.value)}
                    className={`px-3 py-1.5 text-xs rounded-md font-medium whitespace-nowrap transition ${
                      active
                        ? "bg-[#1677ff] text-white shadow-sm"
                        : "text-[var(--el-text-color-regular)] hover:text-[var(--el-text-color-primary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* 一键刷新 */}
            <button
              type="button"
              onClick={() => loadDashboard(range, true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border font-medium whitespace-nowrap transition hover:border-[#1677ff] hover:text-[#1677ff] disabled:opacity-60"
              style={{
                backgroundColor: "var(--el-bg-color)",
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-regular)",
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              刷新
            </button>

            <Link
              href="/store"
              className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border font-medium whitespace-nowrap transition hover:border-[#1677ff] hover:text-[#1677ff]"
              style={{
                backgroundColor: "var(--el-bg-color)",
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-regular)",
              }}
            >
              前往 C 端商城
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* 错误提示条 */}
        {errorMsg && (
          <div className="saas-card p-3 border-rose-500/40 flex items-center justify-between gap-3 text-xs text-rose-500">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => loadDashboard(range, true)}
              className="px-2.5 py-1 rounded bg-rose-500 text-white hover:bg-rose-600 transition"
            >
              重试
            </button>
          </div>
        )}

        {/* 4 大 KPI 卡片 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpiCards.map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.title} className="saas-card p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-[var(--el-text-color-secondary)] truncate">{c.title}</div>
                  {loading && !data ? (
                    <div className="h-6 w-28 mt-2 rounded bg-[var(--el-fill-color-light)] animate-pulse" />
                  ) : (
                    <div className="text-lg font-bold text-[var(--el-text-color-primary)] mt-1.5 truncate">
                      {c.value}
                    </div>
                  )}
                  <div className={`text-[11px] mt-1 font-medium truncate ${c.subTone}`}>{c.subtext}</div>
                </div>
                <div
                  className={`w-11 h-11 rounded-full ${c.iconBg} text-white flex items-center justify-center shrink-0 shadow-sm`}
                >
                  <Icon className="w-5 h-5" />
                </div>
              </div>
            );
          })}
        </div>

        {/* 中部图表行：销售趋势 + 订单概况 + 库存预警 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="saas-card p-5 lg:col-span-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">
                销售趋势 ({rangeLabel})
              </h3>
              <Link href="/admin/finance" className="text-xs text-[#1677ff] hover:underline">
                财务详情
              </Link>
            </div>
            <ComboBarLineChart
              data={data?.salesTrend || []}
              barLabel="销售额"
              lineLabel="毛利率"
              barFormatter={(v) => formatCurrency(v, false)}
              lineFormatter={(v) => `${v.toFixed(1)}%`}
            />
          </div>

          <div className="saas-card p-5 lg:col-span-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">订单执行概况</h3>
              <Link href="/admin/orders" className="text-xs text-[#1677ff] hover:underline">
                详情
              </Link>
            </div>
            <DonutChart
              segments={orderSegments}
              centerLabel="订单总数"
              centerValue={`${data?.kpis.totalOrders ?? 0} 笔`}
              valueFormatter={(v) => `${v} 笔`}
            />
          </div>

          <div className="saas-card p-5 lg:col-span-3 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">库存预警</h3>
              <Link href="/admin/inventory" className="text-xs text-[#1677ff] hover:underline">
                更多
              </Link>
            </div>
            <div className="space-y-3 text-sm">
              <Link href="/admin/inventory" className="flex items-center justify-between hover:opacity-80">
                <span className="text-[var(--el-text-color-regular)]">高库存商品</span>
                <span className="font-bold text-rose-500">{data?.stockAlerts.highStockCount ?? 0} 个</span>
              </Link>
              <Link href="/admin/inventory" className="flex items-center justify-between hover:opacity-80">
                <span className="text-[var(--el-text-color-regular)]">低库存预警</span>
                <span className="font-bold text-amber-500">{data?.stockAlerts.lowStockCount ?? 0} 个</span>
              </Link>
              <Link href="/admin/inventory" className="flex items-center justify-between hover:opacity-80">
                <span className="text-[var(--el-text-color-regular)] flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                  缺货商品
                </span>
                <span className="font-bold text-rose-500">
                  {data?.stockAlerts.outOfStockCount ?? 0} 个
                </span>
              </Link>
              <Link href="/admin/inventory" className="flex items-center justify-between hover:opacity-80">
                <span className="text-[var(--el-text-color-regular)]">临期/滞销关注</span>
                <span className="font-bold text-blue-500">
                  {data?.stockAlerts.expiringCount ?? 0} 个
                </span>
              </Link>
            </div>
          </div>
        </div>

        {/* 底部行：待处理业务多 Tab + 最近业务动态 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="saas-card p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">待处理业务</h3>
              <div className="flex flex-wrap items-center gap-1">
                {PENDING_TABS.map((tab) => {
                  const count = data?.pendingCounts[tab.key] ?? 0;
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition inline-flex items-center gap-1 ${
                        active
                          ? "bg-[#1677ff] text-white"
                          : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] hover:text-[var(--el-text-color-primary)]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                          active
                            ? "bg-white/20 text-white"
                            : "bg-[var(--el-bg-color)] text-[var(--el-text-color-secondary)]"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {loading && !data ? (
              <div className="space-y-2.5 py-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-11 rounded-lg bg-[var(--el-fill-color-light)] animate-pulse" />
                ))}
              </div>
            ) : filteredPending.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--el-text-color-secondary)]">
                当前分类暂无待处理事项，业务运转顺畅。
              </div>
            ) : (
              <div className="divide-y divide-[var(--el-border-color-light)]">
                {filteredPending.slice(0, 7).map((item) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    className="flex items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--el-fill-color-light)] transition group"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${
                            CATEGORY_PILL[item.category]
                          }`}
                        >
                          {item.categoryLabel}
                        </span>
                        <span className="font-mono text-xs text-[#1677ff] shrink-0">{item.code}</span>
                        <span className="text-xs font-medium text-[var(--el-text-color-primary)] truncate">
                          {item.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--el-text-color-secondary)] truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {item.amount !== null && (
                        <span className="text-xs font-semibold text-[var(--el-text-color-primary)] hidden sm:inline">
                          {formatCurrency(item.amount)}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                          BADGE_STYLES[item.badgeTone]
                        }`}
                      >
                        {item.badge}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] group-hover:text-[#1677ff] transition" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="saas-card p-5 lg:col-span-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-[var(--el-text-color-primary)]">最近业务动态</h3>
              <span className="text-xs text-[var(--el-text-color-secondary)]">实时同步</span>
            </div>
            {loading && !data ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-10 rounded bg-[var(--el-fill-color-light)] animate-pulse" />
                ))}
              </div>
            ) : (data?.activities || []).length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--el-text-color-secondary)]">
                暂无业务动态记录
              </div>
            ) : (
              <div className="space-y-3.5">
                {(data?.activities || []).slice(0, 6).map((act) => (
                  <div key={act.id} className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#1677ff] mt-1.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--el-text-color-primary)] truncate">
                          {act.title}
                        </div>
                        <div className="text-[11px] text-[var(--el-text-color-secondary)] truncate mt-0.5">
                          {act.detail}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-[var(--el-text-color-secondary)] shrink-0">
                      {(act.createdAt && nowMs !== null ? formatRelativeTime(act.createdAt, nowMs) : "") ||
                        act.timeLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 右侧固定功能栏 (3 cols) */}
      <div className="xl:col-span-3 space-y-5">
        <AiAssistantCard userName="随心系" onAskClick={openAi} />

        {/* 快捷入口 */}
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3.5">
            <span className="text-sm font-semibold text-[var(--el-text-color-primary)]">快捷入口</span>
            <Link href="/admin/settings" className="text-xs text-[#1677ff]">
              编辑
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {QUICK_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex flex-col items-center text-center group"
                >
                  <div
                    className={`w-10 h-10 rounded-xl ${item.bg} flex items-center justify-center group-hover:scale-105 transition`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] text-[var(--el-text-color-regular)] mt-1.5 leading-tight">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* 任务提醒 */}
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-[var(--el-text-color-primary)]">任务提醒</span>
            <Link href="/admin/orders" className="text-xs text-[#1677ff]">
              更多 &gt;
            </Link>
          </div>
          <div className="space-y-2.5 text-xs">
            <Link href="/admin/orders" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-[var(--el-text-color-regular)]">销售订单待发货</span>
              <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500 font-semibold">
                {data?.pendingTasks.ordersToShip ?? 0}
              </span>
            </Link>
            <Link href="/admin/after-sales" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-[var(--el-text-color-regular)]">售后退款待审核</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 font-semibold">
                {data?.pendingTasks.afterSalesPending ?? 0}
              </span>
            </Link>
            <Link href="/admin/procurement" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-[var(--el-text-color-regular)]">采购订单待到货</span>
              <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 font-semibold">
                {data?.pendingTasks.poToArrive ?? 0}
              </span>
            </Link>
            <Link href="/admin/orders" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-[var(--el-text-color-regular)]">销售大单待审核</span>
              <span className="px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-500 font-semibold">
                {data?.pendingTasks.ordersToAudit ?? 0}
              </span>
            </Link>
          </div>
        </div>

        {/* 今日信息 */}
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-[var(--el-text-color-primary)]">今日信息</span>
            <span className="text-xs text-[var(--el-text-color-secondary)]">运营日历</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <CloudSun className="w-10 h-10 text-amber-400" />
              <div>
                <div className="text-xl font-bold text-[var(--el-text-color-primary)]">22°C</div>
                <div className="text-xs text-[var(--el-text-color-secondary)]">多云转晴</div>
              </div>
            </div>
            <div className="text-xs text-[var(--el-text-color-secondary)] space-y-1 text-right">
              <div>空气质量：良</div>
              <div>湿度：58%</div>
              <div>风向：东南风 2级</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
