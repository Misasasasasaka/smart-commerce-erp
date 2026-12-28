"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, Plus, Star } from "lucide-react";

interface SupplierRow {
  id: string;
  name: string;
  category: string;
  rating: number;
  onTimeRate: number;
  contactName: string;
  contactPhone: string;
  purchaseOrders: Array<{ id: string; amount: number }>;
}

export default function AdminSuppliersPage() {
  const [items, setItems] = useState<SupplierRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", category: "成衣面料", contactName: "", contactPhone: "" });

  const load = useCallback(async () => {
    const res = await fetch("/api/modules?type=suppliers");
    const data = await res.json();
    setItems(data.items || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    await fetch("/api/modules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "suppliers", ...form }),
    });
    setShowAdd(false);
    setForm({ name: "", category: "成衣面料", contactName: "", contactPhone: "" });
    load();
  }

  return (
    <div className="space-y-4">
      <div className="saas-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">供应商档案与绩效</h2>
              <p className="text-xs text-slate-400">集中管理上游供应商资质、交付准时率与历史采购合作记录</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium"
          >
            <Plus className="w-4 h-4" />
            新增供应商
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-xs">
              <tr>
                <th className="p-3">供应商名称</th>
                <th className="p-3">主营品类</th>
                <th className="p-3">联系人</th>
                <th className="p-3">联系电话</th>
                <th className="p-3">综合评分</th>
                <th className="p-3">到货准时率</th>
                <th className="p-3">历史采购单</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="p-3 font-semibold text-slate-900">{s.name}</td>
                  <td className="p-3 text-slate-600">{s.category}</td>
                  <td className="p-3 text-slate-700">{s.contactName}</td>
                  <td className="p-3 font-mono text-xs text-slate-500">{s.contactPhone}</td>
                  <td className="p-3">
                    <span className="inline-flex items-center gap-1 font-bold text-amber-500">
                      <Star className="w-3.5 h-3.5 fill-amber-400" />
                      {s.rating.toFixed(1)}
                    </span>
                  </td>
                  <td className="p-3 font-medium text-emerald-600">{s.onTimeRate}%</td>
                  <td className="p-3 text-slate-700">{s.purchaseOrders?.length ?? 0} 单</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAdd} className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">新增供应商</h3>
            <div className="space-y-3 text-sm">
              <input
                required
                placeholder="供应商公司名称"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
              <input
                placeholder="主营品类"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  placeholder="联系人"
                  value={form.contactName}
                  onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
                />
                <input
                  placeholder="联系电话"
                  value={form.contactPhone}
                  onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs text-slate-600"
              >
                取消
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium">
                保存
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
