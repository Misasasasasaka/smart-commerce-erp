"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import { formatCurrency, PRODUCT_STATUS_LABEL } from "@/lib/format";

interface Product {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  safetyStock: number;
  totalSales: number;
  status: string;
  imageEmoji: string;
}

const STATUS_TABS = [
  { key: "ALL", label: "全部" },
  { key: "ON_SALE", label: "上架中" },
  { key: "OFF_SALE", label: "已下架" },
  { key: "VIOLATION", label: "违规下架" },
  { key: "PENDING_AUDIT", label: "审核中" },
];

export default function AdminProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState("ALL");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    name: "",
    category: "服饰鞋靴",
    spec: "默认/均码",
    price: "169",
    originalPrice: "259",
    stock: "500",
    imageEmoji: "👕",
  });

  const load = useCallback(async () => {
    const params = new URLSearchParams({ status, q });
    const res = await fetch(`/api/products?${params.toString()}`);
    const data = await res.json();
    setProducts(data.products || []);
    setCounts(data.counts || {});
  }, [status, q]);

  useEffect(() => {
    load();
  }, [load]);

  async function batchUpdate(nextStatus: string) {
    if (selected.length === 0) return;
    await fetch("/api/products", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: selected, status: nextStatus }),
    });
    setSelected([]);
    load();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    await fetch("/api/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setShowAdd(false);
    setForm({ name: "", category: "服饰鞋靴", spec: "默认/均码", price: "169", originalPrice: "259", stock: "500", imageEmoji: "👕" });
    load();
  }

  return (
    <div className="space-y-4">
      {/* 顶部操作与筛选 */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-medium shadow-sm"
            >
              <Plus className="w-4 h-4" />
              新增商品
            </button>
            <button
              type="button"
              onClick={() => batchUpdate("ON_SALE")}
              disabled={selected.length === 0}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 hover:border-[#1677ff] disabled:opacity-40"
            >
              批量上架
            </button>
            <button
              type="button"
              onClick={() => batchUpdate("OFF_SALE")}
              disabled={selected.length === 0}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 hover:border-rose-400 disabled:opacity-40"
            >
              批量下架
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索商品名称 / ID / 规格"
                className="pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1677ff] w-64"
              />
            </div>
          </div>
        </div>

        {/* 状态 Tabs */}
        <div className="flex flex-wrap border-b border-slate-200 gap-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatus(t.key)}
              className={`px-4 py-2 text-sm font-medium rounded-t-lg transition ${
                status === t.key
                  ? "bg-[#1677ff] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {t.label} ({counts[t.key] ?? 0})
            </button>
          ))}
        </div>

        {/* 商品列表 */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-xs">
              <tr>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={products.length > 0 && selected.length === products.length}
                    onChange={(e) =>
                      setSelected(e.target.checked ? products.map((p) => p.id) : [])
                    }
                  />
                </th>
                <th className="p-3">商品信息 / ID</th>
                <th className="p-3">分类 / 规格</th>
                <th className="p-3">库存</th>
                <th className="p-3">售价</th>
                <th className="p-3">原价</th>
                <th className="p-3">总销量</th>
                <th className="p-3">状态</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => {
                const st = PRODUCT_STATUS_LABEL[p.status] || {
                  label: p.status,
                  color: "bg-slate-100 text-slate-600",
                };
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={selected.includes(p.id)}
                        onChange={(e) =>
                          setSelected((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                          )
                        }
                      />
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-xl">
                          {p.imageEmoji}
                        </div>
                        <div>
                          <div className="font-medium text-slate-900">{p.name}</div>
                          <div className="text-xs text-slate-400 font-mono">ID: {p.skuCode}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-xs text-slate-600">
                      <div>{p.category}</div>
                      <div className="text-slate-400">{p.spec}</div>
                    </td>
                    <td className="p-3">
                      <span
                        className={`font-semibold ${
                          p.stock < p.safetyStock ? "text-rose-600" : "text-slate-800"
                        }`}
                      >
                        {p.stock}
                      </span>
                    </td>
                    <td className="p-3 font-semibold text-slate-900">{formatCurrency(p.price)}</td>
                    <td className="p-3 text-slate-400 line-through">
                      {formatCurrency(p.originalPrice)}
                    </td>
                    <td className="p-3 text-slate-700">{p.totalSales.toLocaleString()}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded border text-xs ${st.color}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => {
                          fetch("/api/products", {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              id: p.id,
                              status: p.status === "ON_SALE" ? "OFF_SALE" : "ON_SALE",
                            }),
                          }).then(load);
                        }}
                        className="text-xs text-[#1677ff] hover:underline"
                      >
                        {p.status === "ON_SALE" ? "下架" : "上架"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 新增商品弹窗 */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">新增上架商品</h3>
            <div className="space-y-3 text-sm">
              <input
                required
                placeholder="商品名称（例：轻量防水冲锋衣）"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  placeholder="分类"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg"
                />
                <input
                  placeholder="规格（例：黑色/L码）"
                  value={form.spec}
                  onChange={(e) => setForm({ ...form, spec: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <input
                  type="number"
                  placeholder="售价"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg"
                />
                <input
                  type="number"
                  placeholder="原价"
                  value={form.originalPrice}
                  onChange={(e) => setForm({ ...form, originalPrice: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg"
                />
                <input
                  type="number"
                  placeholder="库存"
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#1677ff] text-white text-sm font-medium"
              >
                确认上架
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
