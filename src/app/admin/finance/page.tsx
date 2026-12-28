"use client";

import React, { useEffect, useState } from "react";
import { ComboBarLineChart } from "@/components/admin/MiniCharts";

interface BudgetRow {
  id: string;
  subject: string;
  budgetAmt: number;
  actualAmt: number;
  yoyPercent: number;
  momPercent: number;
}

interface AgingRow {
  range: string;
  amount: number;
  ratio: number;
  color: string;
}

const REV_COST_TREND = [
  { label: "12-01", bar: 1850, line: 27 },
  { label: "12-05", bar: 2150, line: 29 },
  { label: "12-10", bar: 2420, line: 34 },
  { label: "12-15", bar: 2680, line: 31 },
  { label: "12-20", bar: 2940, line: 36 },
  { label: "12-28", bar: 3269, line: 38 },
];

export default function AdminFinancePage() {
  const [budgets, setBudgets] = useState<BudgetRow[]>([]);
  const [arAging, setArAging] = useState<AgingRow[]>([]);
  const [insights, setInsights] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/finance")
      .then((r) => r.json())
      .then((data) => {
        setBudgets(data.budgets || []);
        setArAging(data.arAging || []);
        setInsights(data.insights || []);
      });
  }, []);

  return (
    <div className="space-y-5">
      {/* 4 大财务指标 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">本月营收</div>
          <div className="text-xl font-bold text-slate-900 mt-1">¥ 3,268.88 万</div>
          <div className="text-xs text-rose-500 mt-1">较上月 ↑ 18.42%</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">毛利率</div>
          <div className="text-xl font-bold text-emerald-600 mt-1">28.64%</div>
          <div className="text-xs text-emerald-600 mt-1">较上月 ↑ 2.35 个百分点</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">应收账款</div>
          <div className="text-xl font-bold text-amber-600 mt-1">¥ 2,345.67 万</div>
          <div className="text-xs text-rose-500 mt-1">较上月 ↑ 8.15%</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs text-slate-500">经营净现金流</div>
          <div className="text-xl font-bold text-[#1677ff] mt-1">¥ 1,236.45 万</div>
          <div className="text-xs text-rose-500 mt-1">较上月 ↑ 23.18%</div>
        </div>
      </div>

      {/* 营收趋势 + 应收账龄 + 经营洞察 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="saas-card p-5 lg:col-span-5">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">营收与毛利率趋势</h3>
          <ComboBarLineChart data={REV_COST_TREND} />
        </div>

        <div className="saas-card p-5 lg:col-span-4">
          <h3 className="text-sm font-semibold text-slate-800 mb-4">应收账款账龄分析</h3>
          <div className="space-y-3 text-xs">
            {arAging.map((a) => (
              <div key={a.range} className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: a.color }} />
                    {a.range}
                  </span>
                  <span className="font-semibold text-slate-800">
                    ¥{a.amount.toFixed(2)}万 ({a.ratio}%)
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${a.ratio}%`, background: a.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="saas-card p-5 lg:col-span-3">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">AI 经营洞察</h3>
          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
            {insights.map((text, idx) => (
              <li key={idx} className="p-2.5 rounded-lg bg-blue-50/60 border border-blue-100">
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 预算执行情况表 */}
      <div className="saas-card p-5">
        <h3 className="text-sm font-semibold text-slate-800 mb-4">预算执行情况表（单位：万元）</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="p-3">科目</th>
                <th className="p-3">本月预算</th>
                <th className="p-3">本月实际</th>
                <th className="p-3">偏差</th>
                <th className="p-3">偏差率</th>
                <th className="p-3">同比</th>
                <th className="p-3">环比</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {budgets.map((b) => {
                const diff = b.actualAmt - b.budgetAmt;
                const diffPct = (diff / b.budgetAmt) * 100;
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="p-3 font-semibold text-slate-800">{b.subject}</td>
                    <td className="p-3 text-slate-600">{b.budgetAmt.toFixed(2)}</td>
                    <td className="p-3 font-semibold text-slate-900">{b.actualAmt.toFixed(2)}</td>
                    <td className={`p-3 font-medium ${diff >= 0 ? "text-emerald-600" : "text-rose-500"}`}>
                      {diff >= 0 ? "+" : ""}
                      {diff.toFixed(2)}
                    </td>
                    <td className="p-3 text-slate-600">{diffPct.toFixed(2)}%</td>
                    <td className="p-3 text-slate-600">{b.yoyPercent}%</td>
                    <td className="p-3 text-slate-600">{b.momPercent}%</td>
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
