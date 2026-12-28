"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FolderTree, Plus } from "lucide-react";

interface CategoryRow {
  id: string;
  name: string;
  code: string;
  parentName: string;
  sortOrder: number;
  status: string;
  productCount: number;
}

export default function AdminCategoriesPage() {
  const [items, setItems] = useState<CategoryRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", parentName: "服饰鞋包", sortOrder: "10" });

  const load = useCallback(async () => {
    const res = await fetch("/api/modules?type=categories");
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
      body: JSON.stringify({ type: "categories", ...form }),
    });
    setShowAdd(false);
    setForm({ name: "", code: "", parentName: "服饰鞋包", sortOrder: "10" });
    load();
  }

  async function toggleStatus(row: CategoryRow) {
    await fetch("/api/modules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "categories",
        id: row.id,
        status: row.status === "ACTIVE" ? "HIDDEN" : "ACTIVE",
      }),
    });
    load();
  }

  return (
    <div className="space-y-4">
      <div className="saas-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderTree className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">商品分类管理</h2>
              <p className="text-xs text-slate-400">维护商城类目层级与排序，关联 C 端导航与商品归类</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium hover:opacity-90"
          >
            <Plus className="w-4 h-4" />
            新增分类
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-xs">
              <tr>
                <th className="p-3">分类编码</th>
                <th className="p-3">分类名称</th>
                <th className="p-3">上级类目</th>
                <th className="p-3">排序</th>
                <th className="p-3">关联商品数</th>
                <th className="p-3">状态</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="p-3 font-mono text-xs text-[#409eff]">{c.code}</td>
                  <td className="p-3 font-medium text-slate-900">{c.name}</td>
                  <td className="p-3 text-slate-600">{c.parentName}</td>
                  <td className="p-3 text-slate-600">{c.sortOrder}</td>
                  <td className="p-3 font-semibold text-slate-800">{c.productCount}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded border text-xs ${
                        c.status === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-600 border-emerald-200"
                          : "bg-slate-100 text-slate-500 border-slate-200"
                      }`}
                    >
                      {c.status === "ACTIVE" ? "显示中" : "已隐藏"}
                    </span>
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => toggleStatus(c)}
                      className="text-xs text-[#409eff] hover:underline"
                    >
                      {c.status === "ACTIVE" ? "隐藏" : "启用"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAdd} className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">新增商品分类</h3>
            <div className="space-y-3 text-sm">
              <input
                required
                placeholder="分类名称（例：家居生活）"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  placeholder="分类编码（可选）"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
                />
                <input
                  placeholder="上级类目"
                  value={form.parentName}
                  onChange={(e) => setForm({ ...form, parentName: e.target.value })}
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
                保存分类
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
