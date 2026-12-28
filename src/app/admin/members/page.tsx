"use client";

import React, { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { formatCurrency, formatDateTime } from "@/lib/format";

interface MemberRow {
  id: string;
  username: string;
  nickname: string;
  email: string;
  region: string;
  status: string;
  orderCount: number;
  totalSpent: number;
  refundCount: number;
  createdAt: string;
}

export default function AdminMembersPage() {
  const [members, setMembers] = useState<MemberRow[]>([]);

  useEffect(() => {
    fetch("/api/modules?type=members")
      .then((r) => r.json())
      .then((d) => setMembers(d.items || []));
  }, []);

  return (
    <div className="saas-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Users className="w-5 h-5 text-[#409eff]" />
        <div>
          <h2 className="text-base font-bold text-slate-900">会员管理</h2>
          <p className="text-xs text-slate-400">查看 C 端注册会员的消费统计、活跃地区与售后记录</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-500 text-xs">
            <tr>
              <th className="p-3">会员昵称 / 账号</th>
              <th className="p-3">联系邮箱</th>
              <th className="p-3">所在区域</th>
              <th className="p-3">下单数</th>
              <th className="p-3">累计消费</th>
              <th className="p-3">售后次数</th>
              <th className="p-3">注册时间</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {members.map((m) => (
              <tr key={m.id} className="hover:bg-slate-50/70">
                <td className="p-3">
                  <div className="font-semibold text-slate-900">{m.nickname}</div>
                  <div className="text-xs text-slate-400 font-mono">@{m.username}</div>
                </td>
                <td className="p-3 text-xs text-slate-600">{m.email}</td>
                <td className="p-3 text-xs text-slate-600">{m.region}</td>
                <td className="p-3 font-medium text-slate-800">{m.orderCount} 笔</td>
                <td className="p-3 font-bold text-[#409eff]">{formatCurrency(m.totalSpent)}</td>
                <td className="p-3 text-xs text-slate-600">{m.refundCount} 次</td>
                <td className="p-3 text-xs text-slate-400">{formatDateTime(m.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
