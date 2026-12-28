"use client";

import React, { useCallback, useEffect, useState } from "react";
import { formatCurrency, formatDateTime, ORDER_STATUS_LABEL } from "@/lib/format";

interface OrderRow {
  id: string;
  orderNo: string;
  customerName: string;
  region: string;
  channel: string;
  totalAmount: number;
  status: string;
  salesRep: string;
  createdAt: string;
}

const TABS = [
  { key: "ALL", label: "全部" },
  { key: "PENDING_AUDIT", label: "待审核" },
  { key: "PENDING_SHIP", label: "待发货" },
  { key: "PARTIAL_SHIPPED", label: "部分发货" },
  { key: "COMPLETED", label: "已完成" },
];

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [summary, setSummary] = useState({ totalAmount: 0, totalCount: 0, shippedAmount: 0, unshippedAmount: 0 });
  const [regions, setRegions] = useState<Array<{ region: string; amount: number }>>([]);
  const [status, setStatus] = useState("ALL");

  const load = useCallback(async () => {
    const res = await fetch(`/api/orders?status=${status}`);
    const data = await res.json();
    setOrders(data.orders || []);
    setSummary(data.summary || { totalAmount: 0, totalCount: 0, shippedAmount: 0, unshippedAmount: 0 });
    setRegions(data.regionRanking || []);
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  async function updateStatus(id: string, next: string) {
    await fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: next }),
    });
    load();
  }

  return (
    <div className="space-y-5">
      {/* 顶部销售汇总 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">本月订单总金额</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{formatCurrency(summary.totalAmount)}</div>
          <div className="text-xs text-rose-500 mt-1">较上月 ↑ 16.42%</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">本月订单数量</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{summary.totalCount} 单</div>
          <div className="text-xs text-emerald-600 mt-1">较上月 ↑ 12.18%</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">已出库履约金额</div>
          <div className="text-xl font-bold text-[#1677ff] mt-1">{formatCurrency(summary.shippedAmount)}</div>
          <div className="text-xs text-slate-400 mt-1">履约进度正常</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">待发货/待审核金额</div>
          <div className="text-xl font-bold text-amber-600 mt-1">{formatCurrency(summary.unshippedAmount)}</div>
          <div className="text-xs text-slate-400 mt-1">需及时安排出库</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 区域销售排名 */}
        <div className="saas-card p-5 lg:col-span-4">
          <h3 className="text-sm font-semibold text-slate-800 mb-4">区域销售排名</h3>
          <div className="space-y-3">
            {regions.map((r, idx) => (
              <div key={r.region} className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-5 h-5 rounded text-xs font-bold flex items-center justify-center ${
                      idx === 0
                        ? "bg-rose-500 text-white"
                        : idx === 1
                        ? "bg-blue-500 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="text-slate-700">{r.region}</span>
                </div>
                <span className="font-semibold text-slate-900">{formatCurrency(r.amount)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 销售订单列表 */}
        <div className="saas-card p-5 lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">销售订单列表</h3>
            <div className="flex flex-wrap gap-1">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setStatus(t.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                    status === t.key ? "bg-[#1677ff] text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-2.5">订单号</th>
                  <th className="p-2.5">客户名称</th>
                  <th className="p-2.5">渠道</th>
                  <th className="p-2.5">订单金额</th>
                  <th className="p-2.5">状态</th>
                  <th className="p-2.5">下单时间</th>
                  <th className="p-2.5">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => {
                  const st = ORDER_STATUS_LABEL[o.status] || { label: o.status, color: "bg-slate-100" };
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="p-2.5 font-mono text-[#1677ff]">{o.orderNo}</td>
                      <td className="p-2.5 font-medium text-slate-800">{o.customerName}</td>
                      <td className="p-2.5 text-slate-500">{o.channel}</td>
                      <td className="p-2.5 font-semibold text-slate-900">{formatCurrency(o.totalAmount)}</td>
                      <td className="p-2.5">
                        <span className={`px-2 py-0.5 rounded border ${st.color}`}>{st.label}</span>
                      </td>
                      <td className="p-2.5 text-slate-400">{formatDateTime(o.createdAt)}</td>
                      <td className="p-2.5 space-x-2">
                        {o.status === "PENDING_AUDIT" && (
                          <button
                            type="button"
                            onClick={() => updateStatus(o.id, "PENDING_SHIP")}
                            className="text-[#1677ff] hover:underline"
                          >
                            审核通过
                          </button>
                        )}
                        {o.status === "PENDING_SHIP" && (
                          <button
                            type="button"
                            onClick={() => updateStatus(o.id, "COMPLETED")}
                            className="text-emerald-600 hover:underline"
                          >
                            确认发货
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
