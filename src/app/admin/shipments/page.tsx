"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Truck } from "lucide-react";
import { formatCurrency, ORDER_STATUS_LABEL } from "@/lib/format";

interface ShipmentOrder {
  id: string;
  orderNo: string;
  customerName: string;
  shippingAddr: string;
  totalAmount: number;
  status: string;
  carrier: string | null;
  trackingNo: string | null;
  items: Array<{ id: string; productName: string; quantity: number }>;
}

export default function AdminShipmentsPage() {
  const [orders, setOrders] = useState<ShipmentOrder[]>([]);
  const [shippingOrder, setShippingOrder] = useState<ShipmentOrder | null>(null);
  const [carrier, setCarrier] = useState("顺丰速运");
  const [trackingNo, setTrackingNo] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/modules?type=shipments");
    const data = await res.json();
    setOrders(data.items || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleShip(e: React.FormEvent) {
    e.preventDefault();
    if (!shippingOrder) return;
    await fetch("/api/modules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "shipments",
        id: shippingOrder.id,
        carrier,
        trackingNo: trackingNo.trim() || `SF${Date.now().toString().slice(-10)}`,
      }),
    });
    setShippingOrder(null);
    setTrackingNo("");
    load();
  }

  return (
    <div className="space-y-4">
      <div className="saas-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Truck className="w-5 h-5 text-[#409eff]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">发货与物流单管理</h2>
            <p className="text-xs text-slate-400">对接 C 端与渠道订单，录入物流承运商与快递单号完成出库发货</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="p-3">订单编号</th>
                <th className="p-3">收货客户</th>
                <th className="p-3">商品明细</th>
                <th className="p-3">收货地址</th>
                <th className="p-3">承运商 / 运单号</th>
                <th className="p-3">状态</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => {
                const st = ORDER_STATUS_LABEL[o.status] || { label: o.status, color: "bg-slate-100" };
                return (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="p-3 font-mono text-[#409eff]">{o.orderNo}</td>
                    <td className="p-3 font-medium text-slate-900">
                      <div>{o.customerName}</div>
                      <div className="text-slate-400">{formatCurrency(o.totalAmount)}</div>
                    </td>
                    <td className="p-3 text-slate-700">
                      {o.items.map((i) => `${i.productName} ×${i.quantity}`).join("、")}
                    </td>
                    <td className="p-3 text-slate-500 max-w-xs truncate">{o.shippingAddr}</td>
                    <td className="p-3 font-mono">
                      {o.trackingNo ? (
                        <div>
                          <span className="text-slate-800">{o.carrier}</span>
                          <div className="text-slate-400">{o.trackingNo}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400">未录入运单</span>
                      )}
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded border ${st.color}`}>{st.label}</span>
                    </td>
                    <td className="p-3">
                      {!o.trackingNo ? (
                        <button
                          type="button"
                          onClick={() => setShippingOrder(o)}
                          className="text-[#409eff] font-medium hover:underline"
                        >
                          录入运单发货
                        </button>
                      ) : (
                        <span className="text-emerald-600">已发出</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {shippingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleShip} className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">录入物流单并确认发货</h3>
            <div className="text-xs text-slate-500">
              订单号：<span className="font-mono text-slate-800">{shippingOrder.orderNo}</span>
            </div>
            <div className="space-y-3 text-sm">
              <select
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              >
                <option value="顺丰速运">顺丰速运</option>
                <option value="京东物流">京东物流</option>
                <option value="中通快递">中通快递</option>
                <option value="圆通速递">圆通速递</option>
              </select>
              <input
                placeholder="快递单号（留空则自动生成）"
                value={trackingNo}
                onChange={(e) => setTrackingNo(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShippingOrder(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs text-slate-600"
              >
                取消
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium">
                确认发货
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
