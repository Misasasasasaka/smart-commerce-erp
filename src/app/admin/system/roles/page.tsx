"use client";

import React, { useEffect, useState } from "react";
import { Shield } from "lucide-react";

interface RoleRow {
  id: string;
  roleName: string;
  roleKey: string;
  description: string;
  permissions: string;
  status: string;
  userCount: number;
}

export default function AdminSystemRolesPage() {
  const [roles, setRoles] = useState<RoleRow[]>([]);

  useEffect(() => {
    fetch("/api/modules?type=roles")
      .then((r) => r.json())
      .then((d) => setRoles(d.items || []));
  }, []);

  return (
    <div className="saas-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Shield className="w-5 h-5 text-[#409eff]" />
        <div>
          <h2 className="text-base font-bold text-slate-900">角色与权限管理</h2>
          <p className="text-xs text-slate-400">基于 RBAC 模型按岗位划分电商运营、仓储、客服与管理员权限</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {roles.map((r) => (
          <div key={r.id} className="p-4 rounded-xl border border-slate-200/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-bold text-slate-900">{r.roleName}</span>
                <span className="ml-2 text-xs font-mono px-2 py-0.5 rounded bg-blue-50 text-[#409eff]">
                  {r.roleKey}
                </span>
              </div>
              <span className="text-xs text-slate-500">已分配 {r.userCount} 人</span>
            </div>
            <p className="text-xs text-slate-500">{r.description}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {r.permissions.split(",").map((perm) => (
                <span
                  key={perm}
                  className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600"
                >
                  {perm}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
