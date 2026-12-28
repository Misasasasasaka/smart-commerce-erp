"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Tag } from "lucide-react";

interface BrandRow {
  id: string;
  name: string;
  logoEmoji: string;
  origin: string;
  description: string;
  status: string;
  productCount: number;
}

export default function AdminBrandsPage() {
  const [items, setItems] = useState<BrandRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", logoEmoji: "🏷️", origin: "上海", description: "" });

  const load = useCallback(async () => {
    const res = await fetch("/api/modules?type=brands");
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
      body: JSON.stringify({ type: "brands", ...form }),
    });
    setShowAdd(false);
    setForm({ name: "", logoEmoji: "🏷️", origin: "上海", description: "" });
    load();
  }

  return (
    <div className="space-y-4">
      <div className="saas-card p-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Tag className="w-5 h-5 text-[#409eff]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">品牌管理</h2>
            <p className="text-xs text-slate-400">管理合作品牌与自营品牌档案及在售 SKU 覆盖度</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium"
        >
          <Plus className="w-4 h-4" />
          新增品牌
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {items.map((b) => (
          <div key={b.id} className="saas-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="w-11 h-11 rounded-xl bg-blue-50 flex items-center justify-center text-2xl">
                {b.logoEmoji}
              </div>
              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200">
                在售 {b.productCount} 款
              </span>
            </div>
            <div>
              <div className="font-bold text-slate-900">{b.name}</div>
              <div className="text-xs text-slate-400 mt-0.5">产地 / 总部：{b.origin}</div>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed min-h-[36px]">
              {b.description || "平台精选合作品牌，品质溯源保障。"}
            </p>
          </div>
        ))}
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAdd} className="saas-card max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">新增品牌</h3>
            <div className="space-y-3 text-sm">
              <input
                required
                placeholder="品牌名称"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  placeholder="产地/城市"
                  value={form.origin}
                  onChange={(e) => setForm({ ...form, origin: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
                />
                <input
                  placeholder="图标 Emoji"
                  value={form.logoEmoji}
                  onChange={(e) => setForm({ ...form, logoEmoji: e.target.value })}
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
                />
              </div>
              <textarea
                rows={3}
                placeholder="品牌简介"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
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
                确认创建
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
