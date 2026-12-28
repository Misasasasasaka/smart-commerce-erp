"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Star } from "lucide-react";
import { formatCurrency, PO_STATUS_LABEL } from "@/lib/format";

interface PoRow {
  id: string;
  poNo: string;
  materialName: string;
  category: string;
  quantity: number;
  unit: string;
  amount: number;
  expectedDate: string;
  status: string;
  supplier: { name: string };
}

interface SupplierRow {
  id: string;
  name: string;
  category: string;
  rating: number;
  onTimeRate: number;
}

export default function AdminProcurementPage() {
  const [pos, setPos] = useState<PoRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [summary, setSummary] = useState({ totalAmount: 0, pendingCount: 0, supplierCount: 0, avgOnTimeRate: 96.32 });
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ materialName: "", supplierId: "", quantity: "500", amount: "32000", expectedDate: "2027-01-12" });

  const load = useCallback(async () => {
    const res = await fetch("/api/procurement");
    const data = await res.json();
    setPos(data.purchaseOrders || []);
    setSuppliers(data.suppliers || []);
    setSummary(data.summary || { totalAmount: 0, pendingCount: 0, supplierCount: 0, avgOnTimeRate: 96.32 });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.materialName.trim()) return;
    await fetch("/api/procurement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setShowAdd(false);
    setForm({ materialName: "", supplierId: "", quantity: "500", amount: "32000", expectedDate: "2027-01-12" });
    load();
  }

  return (
    <div className="space-y-5">
      {/* KPI 行 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">本月采购金额</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{formatCurrency(summary.totalAmount)}</div>
          <div className="text-xs text-rose-500 mt-1">较上月 ↑ 12.45%</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">待审批采购单</div>
          <div className="text-xl font-bold text-amber-600 mt-1">{summary.pendingCount} 单</div>
          <div className="text-xs text-slate-400 mt-1">需采购经理审批</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">合作供应商总数</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{summary.supplierCount} 家</div>
          <div className="text-xs text-emerald-600 mt-1">较上月 ↑ 4 家</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">平均到货及时率</div>
          <div className="text-xl font-bold text-[#1677ff] mt-1">{summary.avgOnTimeRate}%</div>
          <div className="text-xs text-emerald-600 mt-1">较上月 ↑ 2.51%</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 采购订单列表 */}
        <div className="saas-card p-5 lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">采购订单列表</h3>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1677ff] text-white text-xs font-medium hover:bg-[#1d4ed8]"
            >
              <Plus className="w-3.5 h-3.5" />
              新建采购单
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-2.5">采购单号</th>
                  <th className="p-2.5">供应商</th>
                  <th className="p-2.5">物料 / 商品名称</th>
                  <th className="p-2.5">数量</th>
                  <th className="p-2.5">预计到货</th>
                  <th className="p-2.5">金额</th>
                  <th className="p-2.5">状态</th>
                  <th className="p-2.5">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pos.map((po) => {
                  const st = PO_STATUS_LABEL[po.status] || { label: po.status, color: "bg-slate-100" };
                  return (
                    <tr key={po.id} className="hover:bg-slate-50/70">
                      <td className="p-2.5 font-mono text-[#1677ff]">{po.poNo}</td>
                      <td className="p-2.5 text-slate-700">{po.supplier.name}</td>
                      <td className="p-2.5 font-medium text-slate-900">{po.materialName}</td>
                      <td className="p-2.5 text-slate-600">
                        {po.quantity.toLocaleString()} {po.unit}
                      </td>
                      <td className="p-2.5 text-slate-500">{po.expectedDate}</td>
                      <td className="p-2.5 font-semibold text-slate-900">{formatCurrency(po.amount)}</td>
                      <td className="p-2.5">
                        <span className={`px-2 py-0.5 rounded border ${st.color}`}>{st.label}</span>
                      </td>
                      <td className="p-2.5">
                        {po.status === "PENDING_AUDIT" && (
                          <button
                            type="button"
                            onClick={() =>
                              fetch("/api/procurement", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: po.id, status: "PURCHASING" }),
                              }).then(load)
                            }
                            className="text-[#1677ff] hover:underline"
                          >
                            批准采购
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

        {/* 供应商评分排行 */}
        <div className="saas-card p-5 lg:col-span-4 space-y-4">
          <h3 className="text-sm font-semibold text-slate-800">供应商评分排行</h3>
          <div className="space-y-3">
            {suppliers.map((s, idx) => (
              <div key={s.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-slate-50">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-[#1677ff] text-white font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 truncate">{s.name}</div>
                    <div className="text-slate-400">{s.category} · 准时率 {s.onTimeRate}%</div>
                  </div>
                </div>
                <div className="flex items-center gap-1 font-bold text-amber-500 shrink-0">
                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                  {s.rating}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">新建采购订单</h3>
            <div className="space-y-3 text-sm">
              <input
                required
                placeholder="采购物料 / 补货商品名称"
                value={form.materialName}
                onChange={(e) => setForm({ ...form, materialName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
              <select
                value={form.supplierId}
                onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              >
                <option value="">默认首选供应商</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.category})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="数量"
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg"
                />
                <input
                  type="number"
                  placeholder="采购金额(元)"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-600"
              >
                取消
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#1677ff] text-white text-sm font-medium">
                提交审批
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
