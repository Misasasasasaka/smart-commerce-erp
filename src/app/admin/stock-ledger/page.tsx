"use client";

import React, { useEffect, useState } from "react";
import { ListChecks } from "lucide-react";
import { formatDateTime } from "@/lib/format";

interface LedgerRow {
  id: string;
  ledgerNo: string;
  skuCode: string;
  productName: string;
  warehouse: string;
  changeType: string;
  delta: number;
  balanceAfter: number;
  refNo: string;
  operator: string;
  createdAt: string;
}

const TYPE_LABEL: Record<string, { label: string; cls: string }> = {
  INBOUND: { label: "采购入库", cls: "bg-emerald-50 text-emerald-600 border-emerald-200" },
  OUTBOUND: { label: "出库发货", cls: "bg-amber-50 text-amber-600 border-amber-200" },
  ORDER_DEDUCT: { label: "订单扣减", cls: "bg-blue-50 text-blue-600 border-blue-200" },
  ADJUST: { label: "盘点调账", cls: "bg-purple-50 text-purple-600 border-purple-200" },
};

export default function AdminStockLedgerPage() {
  const [items, setItems] = useState<LedgerRow[]>([]);

  useEffect(() => {
    fetch("/api/modules?type=stock-ledger")
      .then((r) => r.json())
      .then((d) => setItems(d.items || []));
  }, []);

  return (
    <div className="saas-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <ListChecks className="w-5 h-5 text-[#409eff]" />
        <div>
          <h2 className="text-base font-bold text-slate-900">库存流水账本</h2>
          <p className="text-xs text-slate-400">全链路追溯每一笔采购入库、订单扣减、销售出库与盘点调拨记录</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="p-3">流水单号</th>
              <th className="p-3">商品 / SKU</th>
              <th className="p-3">仓库</th>
              <th className="p-3">变动类型</th>
              <th className="p-3">变动数量</th>
              <th className="p-3">变动后结存</th>
              <th className="p-3">关联业务单号</th>
              <th className="p-3">操作人</th>
              <th className="p-3">记录时间</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((row) => {
              const t = TYPE_LABEL[row.changeType] || { label: row.changeType, cls: "bg-slate-100" };
              return (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="p-3 font-mono text-[#409eff]">{row.ledgerNo}</td>
                  <td className="p-3">
                    <div className="font-medium text-slate-900">{row.productName}</div>
                    <div className="text-slate-400 font-mono">{row.skuCode}</div>
                  </td>
                  <td className="p-3 text-slate-600">{row.warehouse}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded border ${t.cls}`}>{t.label}</span>
                  </td>
                  <td className={`p-3 font-bold ${row.delta >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    {row.delta >= 0 ? `+${row.delta}` : row.delta}
                  </td>
                  <td className="p-3 font-semibold text-slate-800">{row.balanceAfter}</td>
                  <td className="p-3 font-mono text-slate-500">{row.refNo}</td>
                  <td className="p-3 text-slate-600">{row.operator}</td>
                  <td className="p-3 text-slate-400">{formatDateTime(row.createdAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
