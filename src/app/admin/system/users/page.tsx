"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, UserCog } from "lucide-react";

interface UserRow {
  id: string;
  username: string;
  nickname: string;
  email: string;
  role: string;
  region: string;
  status: string;
}

export default function AdminSystemUsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ username: "", nickname: "", email: "", role: "OPERATOR", region: "华东区" });

  const load = useCallback(async () => {
    const res = await fetch("/api/modules?type=users");
    const data = await res.json();
    setUsers(data.items || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.username.trim()) return;
    await fetch("/api/modules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "users", ...form }),
    });
    setShowAdd(false);
    setForm({ username: "", nickname: "", email: "", role: "OPERATOR", region: "华东区" });
    load();
  }

  async function toggleStatus(u: UserRow) {
    await fetch("/api/modules", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "users",
        id: u.id,
        status: u.status === "ACTIVE" ? "DISABLED" : "ACTIVE",
      }),
    });
    load();
  }

  return (
    <div className="space-y-4">
      <div className="saas-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserCog className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">系统用户管理</h2>
              <p className="text-xs text-slate-400">管理后台运营、仓管、客服与前台会员账号状态与角色</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] text-white text-xs font-medium"
          >
            <Plus className="w-4 h-4" />
            新增账号
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-xs">
              <tr>
                <th className="p-3">用户名</th>
                <th className="p-3">姓名 / 昵称</th>
                <th className="p-3">邮箱</th>
                <th className="p-3">角色标识</th>
                <th className="p-3">所属区域</th>
                <th className="p-3">状态</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="p-3 font-mono text-xs text-[#409eff]">{u.username}</td>
                  <td className="p-3 font-medium text-slate-900">{u.nickname}</td>
                  <td className="p-3 text-xs text-slate-500">{u.email}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-[#409eff] text-xs font-medium">
                      {u.role}
                    </span>
                  </td>
                  <td className="p-3 text-xs text-slate-600">{u.region}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded border text-xs ${
                        u.status === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-600 border-emerald-200"
                          : "bg-slate-100 text-slate-500 border-slate-200"
                      }`}
                    >
                      {u.status === "ACTIVE" ? "正常" : "已停用"}
                    </span>
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => toggleStatus(u)}
                      className="text-xs text-[#409eff] hover:underline"
                    >
                      {u.status === "ACTIVE" ? "停用" : "启用"}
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
            <h3 className="text-base font-bold text-slate-900">新增后台账号</h3>
            <div className="space-y-3 text-sm">
              <input
                required
                placeholder="登录用户名（英文字母）"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
              <input
                placeholder="显示姓名/昵称"
                value={form.nickname}
                onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              />
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-transparent"
              >
                <option value="OPERATOR">电商运营 (OPERATOR)</option>
                <option value="WAREHOUSE">仓库管理员 (WAREHOUSE)</option>
                <option value="SERVICE">电商客服 (SERVICE)</option>
                <option value="ADMIN">超级管理员 (ADMIN)</option>
              </select>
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
                确认新增
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
