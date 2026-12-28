"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  ClipboardList,
  CloudSun,
  CreditCard,
  FileText,
  Package,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import { AiAssistantCard } from "@/components/admin/AiAssistantCard";
import { ComboBarLineChart, DonutChart } from "@/components/admin/MiniCharts";
import { formatCurrency, ORDER_STATUS_LABEL } from "@/lib/format";

interface DashboardData {
  kpis: {
    totalSales: number;
    totalPurchase: number;
    inventoryAsset: number;
    receivable: number;
    totalOrders: number;
    totalRefund: number;
  };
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
  recentOrders: Array<{
    id: string;
    orderNo: string;
    customerName: string;
    totalAmount: number;
    status: string;
    salesRep: string;
  }>;
  activities: Array<{
    id: string;
    type: string;
    title: string;
    detail: string;
    timeLabel: string;
  }>;
}

const SALES_TREND = [
  { label: "2026-07", bar: 520, line: 24 },
  { label: "2026-08", bar: 780, line: 32 },
  { label: "2026-09", bar: 660, line: 27 },
  { label: "2026-10", bar: 890, line: 35 },
  { label: "2026-11", bar: 1050, line: 33 },
  { label: "2026-12", bar: 1260, line: 41 },
];

const QUICK_LINKS = [
  { label: "新增销售订单", href: "/admin/orders", icon: ClipboardList, bg: "bg-blue-50 text-blue-600" },
  { label: "新增采购订单", href: "/admin/procurement", icon: ShoppingCart, bg: "bg-emerald-50 text-emerald-600" },
  { label: "商品资料", href: "/admin/products", icon: Package, bg: "bg-amber-50 text-amber-600" },
  { label: "售后审核", href: "/admin/after-sales", icon: FileText, bg: "bg-rose-50 text-rose-600" },
  { label: "库存查询", href: "/admin/inventory", icon: Box, bg: "bg-teal-50 text-teal-600" },
  { label: "应收应付", href: "/admin/finance", icon: CreditCard, bg: "bg-indigo-50 text-indigo-600" },
  { label: "营销评价", href: "/admin/marketing", icon: Users, bg: "bg-purple-50 text-purple-600" },
  { label: "AI 配置", href: "/admin/settings", icon: Wallet, bg: "bg-sky-50 text-sky-600" },
];

export default function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  }, []);

  const openAi = () => window.dispatchEvent(new CustomEvent("open-ai-assistant"));

  const kpiCards = [
    {
      title: "销售金额 (实时累计)",
      value: data ? formatCurrency(data.kpis.totalSales) : "¥ 272,075.00",
      trend: "较上月 ↑ 12.45%",
      trendUp: true,
      iconBg: "bg-[#1677ff]",
      icon: ShoppingCart,
    },
    {
      title: "采购金额 (本月)",
      value: data ? formatCurrency(data.kpis.totalPurchase) : "¥ 318,600.00",
      trend: "较上月 ↓ 4.32%",
      trendUp: false,
      iconBg: "bg-emerald-500",
      icon: Package,
    },
    {
      title: "库存资产估值",
      value: data ? formatCurrency(data.kpis.inventoryAsset) : "¥ 512,480.00",
      trend: "较上月 ↑ 7.89%",
      trendUp: true,
      iconBg: "bg-amber-500",
      icon: Box,
    },
    {
      title: "应收账款",
      value: "¥ 2,345.67 万",
      trend: "较上月 ↑ 8.15%",
      trendUp: true,
      iconBg: "bg-blue-500",
      icon: Wallet,
    },
  ];

  const orderSegments = [
    { label: "已完成", value: data?.orderStatusCounts.COMPLETED ?? 2, color: "#3b82f6" },
    { label: "执行中", value: data?.orderStatusCounts.IN_PROGRESS ?? 2, color: "#10b981" },
    { label: "待发货", value: data?.orderStatusCounts.PENDING_SHIP ?? 2, color: "#f59e0b" },
    { label: "已关闭", value: data?.orderStatusCounts.CLOSED ?? 0, color: "#94a3b8" },
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* 左侧主内容区 (9 cols) */}
      <div className="xl:col-span-9 space-y-5">
        {/* 问候语 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">随心系，欢迎回来！</h2>
            <p className="text-xs text-slate-500 mt-1">
              实时掌握 C 端商城交易、供应链采购、库存与财务数据，点击右侧智能助手可随时自然语言查数。
            </p>
          </div>
          <Link
            href="/store"
            className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg bg-white border border-slate-200 hover:border-[#1677ff] text-slate-700 hover:text-[#1677ff] font-medium transition"
          >
            前往 C 端商城测试下单
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* 4 大 KPI 卡片 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpiCards.map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.title} className="saas-card p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 truncate">{c.title}</div>
                  <div className="text-lg font-bold text-slate-900 mt-1.5 truncate">{c.value}</div>
                  <div
                    className={`text-[11px] mt-1 font-medium ${
                      c.trendUp ? "text-rose-500" : "text-emerald-600"
                    }`}
                  >
                    {c.trend}
                  </div>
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
              <h3 className="text-sm font-semibold text-slate-800">销售趋势 (近6个月)</h3>
              <span className="text-[11px] text-slate-400">柱: 销售额(万) · 线: 毛利率(%)</span>
            </div>
            <ComboBarLineChart data={SALES_TREND} />
          </div>

          <div className="saas-card p-5 lg:col-span-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-800">订单执行概况</h3>
              <Link href="/admin/orders" className="text-xs text-[#1677ff] hover:underline">
                详情
              </Link>
            </div>
            <DonutChart
              segments={orderSegments}
              centerLabel="订单总数"
              centerValue={`${data?.kpis.totalOrders ?? 6} 笔`}
            />
          </div>

          <div className="saas-card p-5 lg:col-span-3 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-800">库存预警</h3>
              <Link href="/admin/inventory" className="text-xs text-[#1677ff] hover:underline">
                更多
              </Link>
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">高库存商品</span>
                <span className="font-bold text-rose-500">{data?.stockAlerts.highStockCount ?? 2} 个</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">低库存预警</span>
                <span className="font-bold text-amber-500">{data?.stockAlerts.lowStockCount ?? 4} 个</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                  缺货商品
                </span>
                <span className="font-bold text-rose-600">{data?.stockAlerts.outOfStockCount ?? 1} 个</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">临期/滞销关注</span>
                <span className="font-bold text-blue-600">{data?.stockAlerts.expiringCount ?? 5} 个</span>
              </div>
            </div>
          </div>
        </div>

        {/* 底部行：待处理订单 + 最近业务动态 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="saas-card p-5 lg:col-span-7">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-slate-800">最新业务订单（含 C 端实时订单）</h3>
              <Link href="/admin/orders" className="text-xs text-[#1677ff] hover:underline">
                查看全部订单 &gt;
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-100">
                  <tr>
                    <th className="py-2 font-medium">订单编号</th>
                    <th className="py-2 font-medium">客户 / 买家</th>
                    <th className="py-2 font-medium">金额</th>
                    <th className="py-2 font-medium">状态</th>
                    <th className="py-2 font-medium">归属</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.recentOrders || []).map((o) => {
                    const st = ORDER_STATUS_LABEL[o.status] || {
                      label: o.status,
                      color: "bg-slate-100 text-slate-600",
                    };
                    return (
                      <tr key={o.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 font-mono text-[#1677ff]">{o.orderNo}</td>
                        <td className="py-2.5 text-slate-700">{o.customerName}</td>
                        <td className="py-2.5 font-semibold text-slate-900">
                          {formatCurrency(o.totalAmount)}
                        </td>
                        <td className="py-2.5">
                          <span className={`px-2 py-0.5 rounded border text-[11px] ${st.color}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="py-2.5 text-slate-500">{o.salesRep}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="saas-card p-5 lg:col-span-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-slate-800">最近业务动态</h3>
              <span className="text-xs text-slate-400">实时同步</span>
            </div>
            <div className="space-y-3.5">
              {(data?.activities || []).slice(0, 5).map((act) => (
                <div key={act.id} className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-[#1677ff] mt-1.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">{act.title}</div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">{act.detail}</div>
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">{act.timeLabel}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 右侧固定功能栏 (3 cols) —— 1:1 对齐参考图 */}
      <div className="xl:col-span-3 space-y-5">
        <AiAssistantCard userName="随心系" onAskClick={openAi} />

        {/* 快捷入口 */}
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3.5">
            <span className="text-sm font-semibold text-slate-800">快捷入口</span>
            <Link href="/admin/settings" className="text-xs text-[#1677ff]">
              编辑
            </Link>
          </div>
          <div className="grid grid-cols-4 gap-2.5">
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
                  <span className="text-[11px] text-slate-600 mt-1.5 leading-tight">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* 任务提醒 */}
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-slate-800">任务提醒</span>
            <Link href="/admin/orders" className="text-xs text-[#1677ff]">
              更多 &gt;
            </Link>
          </div>
          <div className="space-y-2.5 text-xs">
            <Link href="/admin/orders" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-slate-600">销售订单待发货</span>
              <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 font-semibold">
                {data?.pendingTasks.ordersToShip ?? 2}
              </span>
            </Link>
            <Link href="/admin/after-sales" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-slate-600">售后退款待审核</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-600 font-semibold">
                {data?.pendingTasks.afterSalesPending ?? 2}
              </span>
            </Link>
            <Link href="/admin/procurement" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-slate-600">采购订单待到货</span>
              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 font-semibold">
                {data?.pendingTasks.poToArrive ?? 1}
              </span>
            </Link>
            <Link href="/admin/orders" className="flex items-center justify-between py-1 hover:text-[#1677ff]">
              <span className="text-slate-600">销售大单待审核</span>
              <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-600 font-semibold">
                {data?.pendingTasks.ordersToAudit ?? 1}
              </span>
            </Link>
          </div>
        </div>

        {/* 今日信息 */}
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-slate-800">今日信息</span>
            <span className="text-xs text-slate-400">运营日历</span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <CloudSun className="w-10 h-10 text-amber-400" />
              <div>
                <div className="text-xl font-bold text-slate-800">22°C</div>
                <div className="text-xs text-slate-500">多云转晴</div>
              </div>
            </div>
            <div className="text-xs text-slate-500 space-y-1 text-right">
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
