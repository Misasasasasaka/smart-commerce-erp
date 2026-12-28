"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { StoreNavbar } from "@/components/store/StoreNavbar";
import { formatCurrency, formatDateTime, ORDER_STATUS_LABEL } from "@/lib/format";

interface BuyerOrder {
  id: string;
  orderNo: string;
  customerName: string;
  totalAmount: number;
  paymentMethod: string;
  status: string;
  createdAt: string;
  items: Array<{ id: string; productName: string; spec: string; quantity: number; unitPrice: number }>;
  afterSales: Array<{ id: string; refundNo: string; status: string }>;
}

export default function StoreOrdersPage() {
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [refundOrder, setRefundOrder] = useState<BuyerOrder | null>(null);
  const [refundType, setRefundType] = useState("RETURN_REFUND");
  const [reason, setReason] = useState("尺码/规格不合适，申请退货退款");

  const load = useCallback(async () => {
    const res = await fetch("/api/orders", { cache: "no-store" });
    if (res.status === 401) {
      setRequiresLogin(true);
      setOrders([]);
      return;
    }
    setRequiresLogin(false);
    const data = await res.json();
    setOrders(data.orders || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function submitRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundOrder) return;
    const res = await fetch("/api/after-sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderId: refundOrder.id,
        refundType,
        reason,
      }),
    });
    if (res.status === 401) {
      window.location.href = "/login?redirect=/store/orders";
      return;
    }
    setRefundOrder(null);
    load();
  }

  return (
    <div className="min-h-screen bg-[#f5f7fa]">
      <StoreNavbar />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">我的订单与售后</h1>
            <p className="text-xs text-slate-500 mt-1">
              在这里发起售后退款后，B 端「售后管理」页面将立即同步待审核记录。
            </p>
          </div>
          <Link href="/store" className="text-sm text-[#1677ff] hover:underline">
            返回继续购物
          </Link>
        </div>

        {requiresLogin && (
          <div className="saas-card p-6 text-center space-y-3">
            <div className="text-base font-semibold text-slate-900">请先登录后查看我的订单与售后</div>
            <p className="text-xs text-slate-500">
              订单与售后记录受服务端签名会话保护，登录后将自动返回本页。
            </p>
            <Link
              href="/login?redirect=/store/orders"
              className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-medium"
            >
              前往安全登录
            </Link>
          </div>
        )}

        <div className="space-y-3">
          {orders.map((o) => {
            const st = ORDER_STATUS_LABEL[o.status] || { label: o.status, color: "bg-slate-100" };
            const hasRefund = o.afterSales && o.afterSales.length > 0;
            return (
              <div key={o.id} className="saas-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-slate-800">{o.orderNo}</span>
                    <span className="text-slate-400">{formatDateTime(o.createdAt)}</span>
                    <span className="text-slate-500">买家：{o.customerName}</span>
                  </div>
                  <span className={`px-2 py-0.5 rounded border ${st.color}`}>{st.label}</span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    {o.items.map((it) => (
                      <div key={it.id} className="text-sm text-slate-800">
                        <span className="font-medium">{it.productName}</span>
                        <span className="text-xs text-slate-400 ml-2">
                          {it.spec} × {it.quantity}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-xs text-slate-400">{o.paymentMethod}</div>
                      <div className="text-base font-bold text-slate-900">
                        {formatCurrency(o.totalAmount)}
                      </div>
                    </div>

                    {hasRefund ? (
                      <Link
                        href="/admin/after-sales"
                        className="text-xs px-3 py-1.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200"
                      >
                        已申请售后 ({o.afterSales[0].refundNo})
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRefundOrder(o)}
                        className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:border-rose-400 hover:text-rose-600 text-slate-600 transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        申请售后/退款
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {refundOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={submitRefund} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">申请售后退款</h3>
            <div className="text-xs text-slate-500">
              订单号：<span className="font-mono text-slate-800">{refundOrder.orderNo}</span> · 退款金额{" "}
              <strong className="text-rose-600">{formatCurrency(refundOrder.totalAmount)}</strong>
            </div>
            <div className="space-y-3 text-sm">
              <select
                value={refundType}
                onChange={(e) => setRefundType(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              >
                <option value="RETURN_REFUND">退货退款</option>
                <option value="REFUND_ONLY">仅退款</option>
              </select>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                placeholder="请描述退款原因"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundOrder(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-600"
              >
                取消
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#1677ff] text-white text-sm font-medium">
                提交售后申请
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
