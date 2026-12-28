"use client";

import React from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import { ADMIN_MENU_TREE, AdminMenuItem } from "@/lib/admin-menu";

function flattenMenus(items: AdminMenuItem[], depth = 0): Array<{ item: AdminMenuItem; depth: number }> {
  const result: Array<{ item: AdminMenuItem; depth: number }> = [];
  for (const item of items) {
    result.push({ item, depth });
    if (item.children?.length) {
      result.push(...flattenMenus(item.children, depth + 1));
    }
  }
  return result;
}

export default function AdminSystemMenusPage() {
  const rows = flattenMenus(ADMIN_MENU_TREE);

  return (
    <div className="saas-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Menu className="w-5 h-5 text-[#409eff]" />
        <div>
          <h2 className="text-base font-bold text-slate-900">菜单与路由结构管理</h2>
          <p className="text-xs text-slate-400">当前左侧多级导航菜单树与 Next.js App Router 页面映射总览</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-500 text-xs">
            <tr>
              <th className="p-3">菜单名称</th>
              <th className="p-3">节点类型</th>
              <th className="p-3">路由路径</th>
              <th className="p-3">快速跳转</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(({ item, depth }) => {
              const isDir = Boolean(item.children?.length);
              return (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="p-3 font-medium text-slate-900" style={{ paddingLeft: `${12 + depth * 24}px` }}>
                    {depth > 0 && <span className="text-slate-300 mr-1.5">└─</span>}
                    {item.label}
                  </td>
                  <td className="p-3 text-xs">
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        isDir
                          ? "bg-blue-50 text-[#409eff] border-blue-200"
                          : "bg-emerald-50 text-emerald-600 border-emerald-200"
                      }`}
                    >
                      {isDir ? "目录分组" : "功能页面"}
                    </span>
                  </td>
                  <td className="p-3 font-mono text-xs text-slate-500">{item.href || "-"}</td>
                  <td className="p-3 text-xs">
                    {item.href ? (
                      <Link href={item.href} className="text-[#409eff] hover:underline">
                        打开页面
                      </Link>
                    ) : (
                      <span className="text-slate-400">父级分组</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
