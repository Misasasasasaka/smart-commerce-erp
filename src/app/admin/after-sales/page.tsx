"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AFTER_SALE_STATUS_LABEL, formatCurrency } from "@/lib/format";

interface AfterSaleRow {
  id: string;
  refundNo: string;
  productName: string;
  spec: string;
  quantity: number;
  refundAmount: number;
  refundType: string;
  reason: string;
  status: string;
  order: { orderNo: string };
  user: { nickname: string };
}

export default function AdminAfterSalesPage() {
  const [items, setItems] = useState<AfterSaleRow[]>([]);
  const [summary, setSummary] = useState({ totalCount: 0, totalAmount: 0, refundedAmount: 0 });
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState("ALL");

  const load = useCallback(async () => {
    const res = await fetch(`/api/after-sales?status=${status}`);
    const data = await res.json();
    setItems(data.items || []);
    setSummary(data.summary || { totalCount: 0, totalAmount: 0, refundedAmount: 0 });
    setCounts(data.counts || {});
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAudit(id: string, nextStatus: "COMPLETED" | "REJECTED") {
    await fetch("/api/after-sales", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: nextStatus }),
    });
    load();
  }

  return (
    <div className="space-y-5">
      {/* 顶部三栏汇总（复刻参考图售后页） */}
      <div className="saas-card p-6 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-center">
        <div className="py-2">
          <div className="text-xs text-slate-500">退货/退款订单量</div>
          <div className="text-2xl font-bold text-[#1677ff] mt-2">{summary.totalCount}</div>
        </div>
        <div className="py-2">
          <div className="text-xs text-slate-500">售后总金额</div>
          <div className="text-2xl font-bold text-[#1677ff] mt-2">{formatCurrency(summary.totalAmount)}</div>
        </div>
        <div className="py-2">
          <div className="text-xs text-slate-500">已完成退款金额</div>
          <div className="text-2xl font-bold text-[#1677ff] mt-2">{formatCurrency(summary.refundedAmount)}</div>
        </div>
      </div>

      {/* 列表卡片 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-500 mr-2">退货状态：</span>
          {[
            { key: "ALL", label: "全部订单" },
            { key: "PENDING", label: "待审核" },
            { key: "COMPLETED", label: "已完成退款" },
            { key: "REJECTED", label: "审核未通过" },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatus(t.key)}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium border transition ${
                status === t.key
                  ? "bg-[#1677ff] text-white border-[#1677ff]"
                  : "bg-white text-slate-600 border-slate-200 hover:border-[#1677ff]"
              }`}
            >
              {t.label} {counts[t.key] ?? 0}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-xs">
              <tr>
                <th className="p-3">订单编号 / 退款单号</th>
                <th className="p-3">商品信息</th>
                <th className="p-3">用户昵称</th>
                <th className="p-3">退款金额</th>
                <th className="p-3">退货类型</th>
                <th className="p-3">申请原因</th>
                <th className="p-3">状态</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const st = AFTER_SALE_STATUS_LABEL[item.status] || {
                  label: item.status,
                  color: "bg-slate-100",
                };
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="p-3 font-mono text-xs">
                      <div className="text-slate-800">{item.order.orderNo}</div>
                      <div className="text-slate-400">{item.refundNo}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-slate-900">{item.productName}</div>
                      <div className="text-xs text-slate-400">
                        {item.spec} × {item.quantity}
                      </div>
                    </td>
                    <td className="p-3 text-slate-700">{item.user.nickname}</td>
                    <td className="p-3 font-semibold text-rose-600">
                      {formatCurrency(item.refundAmount)}
                    </td>
                    <td className="p-3 text-xs text-slate-600">
                      {item.refundType === "REFUND_ONLY" ? "仅退款" : "退货退款"}
                    </td>
                    <td className="p-3 text-xs text-slate-500 max-w-xs truncate">{item.reason}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded border text-xs ${st.color}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="p-3 text-xs space-x-2">
                      {item.status === "PENDING" ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleAudit(item.id, "COMPLETED")}
                            className="text-emerald-600 font-medium hover:underline"
                          >
                            同意退款
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAudit(item.id, "REJECTED")}
                            className="text-rose-500 hover:underline"
                          >
                            驳回
                          </button>
                        </>
                      ) : (
                        <span className="text-slate-400">已处理</span>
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
  );
}
