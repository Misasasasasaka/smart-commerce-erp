"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Crown,
  Eye,
  Mail,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Users,
  X,
} from "lucide-react";
import {
  AFTER_SALE_STATUS_LABEL,
  formatCurrency,
  formatDateTime,
  ORDER_STATUS_LABEL,
} from "@/lib/format";

interface MemberRow {
  id: string;
  username: string;
  nickname: string;
  email: string;
  region: string;
  status: string;
  orderCount: number;
  validOrderCount: number;
  totalSpent: number;
  refundCount: number;
  reviewCount: number;
  tierKey: "GOLD" | "SILVER" | "NORMAL";
  tierLabel: string;
  lastOrderAt: string | null;
  createdAt: string;
}

interface MemberDetail {
  id: string;
  username: string;
  nickname: string;
  email: string;
  region: string;
  status: string;
  createdAt: string;
  tierKey: "GOLD" | "SILVER" | "NORMAL";
  tierLabel: string;
  stats: {
    orderCount: number;
    validOrderCount: number;
    totalSpent: number;
    refundCount: number;
    totalRefunded: number;
    reviewCount: number;
  };
  orders: Array<{
    id: string;
    orderNo: string;
    totalAmount: number;
    status: string;
    channel: string;
    paymentMethod: string;
    createdAt: string;
    items: Array<{ id: string; productName: string; spec: string; quantity: number; unitPrice: number }>;
  }>;
  afterSales: Array<{
    id: string;
    refundNo: string;
    productName: string;
    spec: string;
    quantity: number;
    refundAmount: number;
    refundType: string;
    reason: string;
    status: string;
    createdAt: string;
    order: { orderNo: string; status: string };
  }>;
}

const TIER_BADGE: Record<string, string> = {
  GOLD: "bg-amber-50 text-amber-700 border-amber-300 [html.dark_&]:bg-amber-950/50 [html.dark_&]:text-amber-300 [html.dark_&]:border-amber-700/70",
  SILVER:
    "bg-slate-100 text-slate-700 border-slate-300 [html.dark_&]:bg-slate-800 [html.dark_&]:text-slate-200 [html.dark_&]:border-slate-600",
  NORMAL:
    "bg-blue-50 text-blue-700 border-blue-200 [html.dark_&]:bg-blue-950/50 [html.dark_&]:text-blue-300 [html.dark_&]:border-blue-800/60",
};

export default function AdminMembersPage() {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [summary, setSummary] = useState({
    totalMembers: 0,
    goldCount: 0,
    silverCount: 0,
    normalCount: 0,
    totalGmv: 0,
  });

  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("ALL");
  const [sortBy, setSortBy] = useState("totalSpent_desc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 详情抽屉（按 memberId + requestToken 绑定，切换时立即清空旧 detail 防止慢加载串显）
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"orders" | "afterSales">("orders");
  const [detail, setDetail] = useState<MemberDetail | null>(null);
  const activeMemberIdRef = useRef<string | null>(null);
  const drawerRequestTokenRef = useRef<number>(0);

  const closeDrawer = useCallback(() => {
    drawerRequestTokenRef.current += 1;
    activeMemberIdRef.current = null;
    setDrawerOpen(false);
    setDrawerLoading(false);
    setDetail(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (tier !== "ALL") params.set("tier", tier);
      if (sortBy) params.set("sortBy", sortBy);
      const res = await fetch(`/api/trade/members?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "加载会员数据失败");
        return;
      }
      setMembers(data.items || []);
      setSummary(
        data.summary || {
          totalMembers: 0,
          goldCount: 0,
          silverCount: 0,
          normalCount: 0,
          totalGmv: 0,
        }
      );
    } catch {
      setError("网络异常，无法加载会员数据");
    } finally {
      setLoading(false);
    }
  }, [q, tier, sortBy]);

  useEffect(() => {
    load();
  }, [load]);

  async function openMemberDetail(id: string) {
    const requestToken = ++drawerRequestTokenRef.current;
    activeMemberIdRef.current = id;
    setDetail(null);
    setDrawerOpen(true);
    setDrawerLoading(true);
    setDrawerTab("orders");
    try {
      const res = await fetch(`/api/trade/members/${id}`);
      const data = await res.json();
      if (drawerRequestTokenRef.current !== requestToken || activeMemberIdRef.current !== id) {
        return;
      }
      if (!res.ok) {
        closeDrawer();
        setError(data.error || "加载会员详情失败");
        return;
      }
      setDetail(data.member);
    } catch {
      if (drawerRequestTokenRef.current !== requestToken || activeMemberIdRef.current !== id) {
        return;
      }
      closeDrawer();
      setError("加载会员详情失败");
    } finally {
      if (drawerRequestTokenRef.current === requestToken) {
        setDrawerLoading(false);
      }
    }
  }

  return (
    <div className="space-y-5">
      {/* 顶部会员分层 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">注册会员总数</div>
          <div className="text-xl font-bold text-[var(--el-text-color-primary)] mt-1">
            {summary.totalMembers} 人
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            普通 {summary.normalCount} · 银卡 {summary.silverCount} · 金卡 {summary.goldCount}
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">金卡 VIP 会员</div>
          <div className="text-xl font-bold text-amber-600 [html.dark_&]:text-amber-400 mt-1">
            {summary.goldCount} 人
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            有效消费满 ¥10,000 自动晋升
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">银卡会员</div>
          <div className="text-xl font-bold text-[#409eff] mt-1">{summary.silverCount} 人</div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            有效消费满 ¥150 自动晋升
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-[var(--el-text-color-secondary)]">会员累计有效消费</div>
          <div className="text-xl font-bold text-emerald-600 [html.dark_&]:text-emerald-400 mt-1">
            {formatCurrency(summary.totalGmv)}
          </div>
          <div className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            按实时非关闭订单统计
          </div>
        </div>
      </div>

      {/* 主列表卡片 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold text-[var(--el-text-color-primary)]">会员管理</h2>
              <p className="text-xs text-[var(--el-text-color-secondary)]">
                支持会员搜索、消费排序、自动分层标签，点击查看历史订单与售后详情
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
        </div>

        {/* 筛选与排序栏 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQ(searchInput.trim());
            }}
            className="flex items-center gap-1.5 flex-1 min-w-[220px]"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索会员昵称 / 账号 / 邮箱 / 区域..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#409eff]"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:bg-[#1677ff]"
            >
              搜索
            </button>
            {(q || tier !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setQ("");
                  setTier("ALL");
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-secondary)]"
              >
                重置
              </button>
            )}
          </form>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-blank)] text-[var(--el-text-color-primary)]"
          >
            <option value="totalSpent_desc">按消费额从高到低</option>
            <option value="totalSpent_asc">按消费额从低到高</option>
            <option value="orderCount_desc">按下单数从高到低</option>
            <option value="createdAt_desc">按最新注册时间</option>
          </select>
        </div>

        {/* 分层 Tab */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: "ALL", label: "全部会员" },
            { key: "GOLD", label: "金卡 VIP" },
            { key: "SILVER", label: "银卡会员" },
            { key: "NORMAL", label: "普通会员" },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTier(t.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                tier === t.key
                  ? "bg-[#409eff] text-white border-[#409eff]"
                  : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)] border-transparent hover:border-[#409eff]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 [html.dark_&]:bg-rose-950/50 [html.dark_&]:border-rose-800/60 [html.dark_&]:text-rose-300">
            {error}
          </div>
        )}

        {/* 表格 */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
              <tr>
                <th className="p-3">会员昵称 / 账号</th>
                <th className="p-3">会员分层</th>
                <th className="p-3">联系邮箱</th>
                <th className="p-3">所在区域</th>
                <th className="p-3">下单数</th>
                <th className="p-3">有效消费额</th>
                <th className="p-3">售后次数</th>
                <th className="p-3">注册时间</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--el-border-color-light)]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    正在加载会员列表...
                  </td>
                </tr>
              ) : error && members.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center space-y-2">
                    <div className="text-rose-600 [html.dark_&]:text-rose-400">{error}</div>
                    <button
                      type="button"
                      onClick={load}
                      className="px-3 py-1 rounded-lg border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] hover:border-[#409eff] hover:text-[#409eff]"
                    >
                      重新加载
                    </button>
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-[var(--el-text-color-secondary)]">
                    暂无符合条件的会员记录
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr
                    key={m.id}
                    className="hover:bg-[var(--el-fill-color-light)]/70 transition-colors cursor-pointer"
                    onClick={() => openMemberDetail(m.id)}
                  >
                    <td className="p-3">
                      <div className="font-semibold text-[var(--el-text-color-primary)]">
                        {m.nickname}
                      </div>
                      <div className="text-[11px] text-[var(--el-text-color-secondary)] font-mono">
                        @{m.username}
                      </div>
                    </td>
                    <td className="p-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${
                          TIER_BADGE[m.tierKey] || TIER_BADGE.NORMAL
                        }`}
                      >
                        {m.tierKey === "GOLD" && <Crown className="w-3 h-3" />}
                        {m.tierLabel}
                      </span>
                    </td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{m.email}</td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{m.region}</td>
                    <td className="p-3 font-medium text-[var(--el-text-color-primary)]">
                      {m.orderCount} 笔
                    </td>
                    <td className="p-3 font-bold text-[#409eff]">{formatCurrency(m.totalSpent)}</td>
                    <td className="p-3 text-[var(--el-text-color-regular)]">{m.refundCount} 次</td>
                    <td className="p-3 text-[var(--el-text-color-secondary)] whitespace-nowrap">
                      {formatDateTime(m.createdAt)}
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openMemberDetail(m.id);
                        }}
                        className="inline-flex items-center gap-1 text-[#409eff] hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        详情
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 会员详情抽屉 */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[1px]"
          onClick={closeDrawer}
        >
          <div
            className="w-full max-w-xl h-full bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] border-l border-[var(--el-border-color-light)] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--el-border-color-light)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--el-color-primary-light-9)] text-[#409eff] font-bold flex items-center justify-center text-sm">
                  {detail?.nickname?.slice(0, 1) || "会"}
                </div>
                <div>
                  <div className="text-sm font-bold flex items-center gap-2">
                    {detail?.nickname || "会员详情"}
                    {detail && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${
                          TIER_BADGE[detail.tierKey] || TIER_BADGE.NORMAL
                        }`}
                      >
                        {detail.tierKey === "GOLD" && <Crown className="w-3 h-3" />}
                        {detail.tierLabel}
                      </span>
                    )}
                  </div>
                  {detail && (
                    <div className="text-xs text-[var(--el-text-color-secondary)] font-mono">
                      @{detail.username} · 注册于 {formatDateTime(detail.createdAt)}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {drawerLoading || !detail ? (
                <div className="py-16 text-center text-[var(--el-text-color-secondary)]">
                  正在加载会员档案...
                </div>
              ) : (
                <>
                  {/* 联系信息与核心指标 */}
                  <div className="flex flex-wrap gap-4 text-[var(--el-text-color-regular)]">
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#409eff]" />
                      {detail.email}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#409eff]" />
                      {detail.region}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]">
                      <div className="text-[var(--el-text-color-secondary)]">有效消费额</div>
                      <div className="text-base font-bold text-[#409eff] mt-1">
                        {formatCurrency(detail.stats.totalSpent)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]">
                      <div className="text-[var(--el-text-color-secondary)]">历史订单</div>
                      <div className="text-base font-bold mt-1">{detail.stats.orderCount} 笔</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)]">
                      <div className="text-[var(--el-text-color-secondary)]">售后退款</div>
                      <div className="text-base font-bold text-rose-500 mt-1">
                        {detail.stats.refundCount} 次
                      </div>
                    </div>
                  </div>

                  {/* 子标签切换 */}
                  <div className="flex gap-2 border-b border-[var(--el-border-color-light)] pb-2">
                    <button
                      type="button"
                      onClick={() => setDrawerTab("orders")}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium ${
                        drawerTab === "orders"
                          ? "bg-[#409eff] text-white"
                          : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)]"
                      }`}
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      历史订单 ({detail.orders.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerTab("afterSales")}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium ${
                        drawerTab === "afterSales"
                          ? "bg-[#409eff] text-white"
                          : "bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)]"
                      }`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      售后记录 ({detail.afterSales.length})
                    </button>
                  </div>

                  {drawerTab === "orders" ? (
                    detail.orders.length === 0 ? (
                      <div className="py-10 text-center text-[var(--el-text-color-secondary)]">
                        该会员暂无历史订单
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {detail.orders.map((o) => (
                          <div
                            key={o.id}
                            className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-semibold text-[#409eff]">
                                {o.orderNo}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)]">
                                {ORDER_STATUS_LABEL[o.status]?.label || o.status}
                              </span>
                            </div>
                            <div className="space-y-1">
                              {o.items.map((it) => (
                                <div
                                  key={it.id}
                                  className="flex justify-between text-[var(--el-text-color-regular)]"
                                >
                                  <span>
                                    {it.productName}（{it.spec}）× {it.quantity}
                                  </span>
                                  <span>{formatCurrency(it.unitPrice * it.quantity)}</span>
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center justify-between pt-1.5 border-t border-[var(--el-border-color-light)] text-[var(--el-text-color-secondary)]">
                              <span>
                                {o.channel} · {o.paymentMethod} · {formatDateTime(o.createdAt)}
                              </span>
                              <span className="font-bold text-[var(--el-text-color-primary)]">
                                {formatCurrency(o.totalAmount)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  ) : detail.afterSales.length === 0 ? (
                    <div className="py-10 text-center text-[var(--el-text-color-secondary)]">
                      该会员暂无售后记录
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {detail.afterSales.map((a) => (
                        <div
                          key={a.id}
                          className="p-3.5 rounded-xl border border-[var(--el-border-color-light)] space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-semibold">{a.refundNo}</span>
                            <span className="px-2 py-0.5 rounded bg-[var(--el-fill-color-light)] text-[var(--el-text-color-regular)]">
                              {AFTER_SALE_STATUS_LABEL[a.status]?.label || a.status}
                            </span>
                          </div>
                          <div className="text-[var(--el-text-color-regular)]">
                            {a.productName}（{a.spec}）× {a.quantity} ·{" "}
                            {a.refundType === "RETURN_REFUND" ? "退货退款" : "仅退款"}
                          </div>
                          <div className="text-[var(--el-text-color-secondary)]">
                            原因：{a.reason}
                          </div>
                          <div className="flex items-center justify-between pt-1 text-[var(--el-text-color-secondary)]">
                            <span>订单 {a.order.orderNo}</span>
                            <span className="font-bold text-rose-500">
                              {formatCurrency(a.refundAmount)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
