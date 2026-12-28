"use client";

import React, { useCallback, useEffect, useState } from "react";
import { DonutChart, WarehouseHeatmap } from "@/components/admin/MiniCharts";
import { formatCurrency } from "@/lib/format";

interface StockProduct {
  id: string;
  skuCode: string;
  name: string;
  spec: string;
  warehouse: string;
  stock: number;
  safetyStock: number;
  unit: string;
  costPrice: number;
  price: number;
}

interface BinItem {
  zone: string;
  slot: number;
  utilization: number;
}

interface TaskItem {
  id: string;
  taskNo: string;
  type: string;
  partnerName: string;
  priority: string;
  status: string;
  plannedTime: string;
}

export default function AdminInventoryPage() {
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [bins, setBins] = useState<BinItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [summary, setSummary] = useState({
    totalValue: 0,
    lowStockCount: 0,
    avgUtilization: 76.8,
    outboundCount: 0,
    inboundCount: 0,
  });
  const [whDist, setWhDist] = useState<Array<{ name: string; value: number }>>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/inventory");
    const data = await res.json();
    setProducts(data.products || []);
    setBins(data.bins || []);
    setTasks(data.tasks || []);
    setSummary(data.summary || { totalValue: 0, lowStockCount: 0, avgUtilization: 76.8, outboundCount: 0, inboundCount: 0 });
    setWhDist(data.warehouseDistribution || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function adjustStock(productId: string, delta: number) {
    await fetch("/api/inventory", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, delta }),
    });
    load();
  }

  const colors = ["#3b82f6", "#10b981", "#f59e0b", "#6366f1"];
  const donutSegments = whDist.map((w, i) => ({
    label: w.name,
    value: w.value,
    color: colors[i % colors.length],
  }));

  return (
    <div className="space-y-5">
      {/* 4 大库存 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">当前库存总额（成本估值）</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{formatCurrency(summary.totalValue)}</div>
          <div className="text-xs text-rose-500 mt-1">较昨日 ↑ 8.32%</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">库位利用率</div>
          <div className="text-xl font-bold text-emerald-600 mt-1">{summary.avgUtilization}%</div>
          <div className="text-xs text-slate-400 mt-1">A-E 区共 50 个核心库位</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">低库存预警 SKU</div>
          <div className="text-xl font-bold text-rose-600 mt-1">{summary.lowStockCount} 款</div>
          <div className="text-xs text-slate-400 mt-1">低于安全库存线</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">今日出入库任务</div>
          <div className="text-xl font-bold text-[#1677ff] mt-1">
            {summary.outboundCount + summary.inboundCount} 单
          </div>
          <div className="text-xs text-slate-400 mt-1">
            出库 {summary.outboundCount} · 入库 {summary.inboundCount}
          </div>
        </div>
      </div>

      {/* 热力图 + 分仓库占比 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="saas-card p-5 lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-800">仓库库位分布 (热力图 · 主仓库)</h3>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span>低</span>
              <span className="w-3 h-3 rounded bg-[#e0f2fe]" />
              <span className="w-3 h-3 rounded bg-[#93c5fd]" />
              <span className="w-3 h-3 rounded bg-[#3b82f6]" />
              <span className="w-3 h-3 rounded bg-[#1d4ed8]" />
              <span>满载</span>
            </div>
          </div>
          <WarehouseHeatmap bins={bins} />
        </div>

        <div className="saas-card p-5 lg:col-span-5 flex flex-col justify-center">
          <h3 className="text-sm font-semibold text-slate-800 mb-4">库存分布 (按仓库估值)</h3>
          <DonutChart
            segments={donutSegments.length ? donutSegments : [{ label: "主仓库", value: 100, color: "#3b82f6" }]}
            centerLabel="库位覆盖"
            centerValue={`${whDist.length || 1} 仓`}
          />
        </div>
      </div>

      {/* 实时库存明细 + 今日出入库任务 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="saas-card p-5 lg:col-span-8">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">实时库存明细（支持快捷入库/调拨）</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-2.5">物料/SKU 编码</th>
                  <th className="p-2.5">商品名称</th>
                  <th className="p-2.5">仓库</th>
                  <th className="p-2.5">可用库存</th>
                  <th className="p-2.5">安全库存</th>
                  <th className="p-2.5">状态</th>
                  <th className="p-2.5">快捷补货</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => {
                  const isLow = p.stock < p.safetyStock;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="p-2.5 font-mono text-[#1677ff]">{p.skuCode}</td>
                      <td className="p-2.5 font-medium text-slate-800">
                        {p.name} <span className="text-slate-400">({p.spec})</span>
                      </td>
                      <td className="p-2.5 text-slate-600">{p.warehouse}</td>
                      <td className="p-2.5 font-bold text-slate-900">{p.stock}</td>
                      <td className="p-2.5 text-slate-500">{p.safetyStock}</td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            isLow
                              ? "bg-amber-50 text-amber-600 border-amber-200"
                              : "bg-emerald-50 text-emerald-600 border-emerald-200"
                          }`}
                        >
                          {isLow ? "低库存" : "正常"}
                        </span>
                      </td>
                      <td className="p-2.5 space-x-2">
                        <button
                          type="button"
                          onClick={() => adjustStock(p.id, 100)}
                          className="text-[#1677ff] hover:underline font-medium"
                        >
                          +100入库
                        </button>
                        <button
                          type="button"
                          onClick={() => adjustStock(p.id, -50)}
                          className="text-slate-500 hover:underline"
                        >
                          -50调出
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="saas-card p-5 lg:col-span-4">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">今日仓储任务</h3>
          <div className="space-y-2.5">
            {tasks.map((t) => (
              <div key={t.id} className="p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[#1677ff]">{t.taskNo}</span>
                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-600">{t.status}</span>
                </div>
                <div className="font-medium text-slate-800 mt-1">{t.partnerName}</div>
                <div className="text-slate-400 mt-1 flex items-center justify-between">
                  <span>优先级：{t.priority}</span>
                  <span>{t.plannedTime}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
