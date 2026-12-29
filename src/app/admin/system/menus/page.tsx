"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  FileCode2,
  Menu,
  Search,
} from "lucide-react";
import { ADMIN_MENU_TREE, AdminMenuItem } from "@/lib/admin-menu";

function collectDirectoryIds(items: AdminMenuItem[]): string[] {
  const ids: string[] = [];
  for (const item of items) {
    if (item.children?.length) {
      ids.push(item.id);
      ids.push(...collectDirectoryIds(item.children));
    }
  }
  return ids;
}

function filterMenuTree(
  items: AdminMenuItem[],
  keyword: string,
  nodeType: "ALL" | "DIR" | "PAGE"
): AdminMenuItem[] {
  const kw = keyword.trim().toLowerCase();
  const result: AdminMenuItem[] = [];

  for (const item of items) {
    const isDir = Boolean(item.children?.length);
    const filteredChildren = item.children ? filterMenuTree(item.children, keyword, nodeType) : [];
    const permMatch = (item.requiredPermissions || []).some((perm) =>
      perm.toLowerCase().includes(kw)
    );
    const selfTextMatch =
      !kw ||
      item.label.toLowerCase().includes(kw) ||
      item.id.toLowerCase().includes(kw) ||
      (item.href || "").toLowerCase().includes(kw) ||
      permMatch;

    const selfTypeMatch =
      nodeType === "ALL" || (nodeType === "DIR" && isDir) || (nodeType === "PAGE" && !isDir);

    if ((selfTextMatch && selfTypeMatch) || filteredChildren.length > 0) {
      result.push({
        ...item,
        children:
          filteredChildren.length > 0
            ? filteredChildren
            : item.children && selfTextMatch && nodeType === "ALL"
              ? item.children
              : undefined,
      });
    }
  }

  return result;
}

interface FlattenedRow {
  item: AdminMenuItem;
  depth: number;
  isDir: boolean;
  childCount: number;
}

export default function AdminSystemMenusPage() {
  const allDirIds = useMemo(() => collectDirectoryIds(ADMIN_MENU_TREE), []);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    allDirIds.reduce<Record<string, boolean>>((acc, id) => {
      acc[id] = true;
      return acc;
    }, {})
  );
  const [search, setSearch] = useState("");
  const [nodeType, setNodeType] = useState<"ALL" | "DIR" | "PAGE">("ALL");
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const stats = useMemo(() => {
    let total = 0;
    let dirs = 0;
    let pages = 0;
    const walk = (list: AdminMenuItem[]) => {
      for (const item of list) {
        total += 1;
        if (item.children?.length) {
          dirs += 1;
          walk(item.children);
        } else {
          pages += 1;
        }
      }
    };
    walk(ADMIN_MENU_TREE);
    return { total, dirs, pages };
  }, []);

  const filteredTree = useMemo(
    () => filterMenuTree(ADMIN_MENU_TREE, search, nodeType),
    [search, nodeType]
  );

  const visibleRows = useMemo(() => {
    const rows: FlattenedRow[] = [];
    const forceExpand = Boolean(search.trim()) || nodeType === "PAGE";

    const walk = (items: AdminMenuItem[], depth = 0) => {
      for (const item of items) {
        const isDir = Boolean(item.children?.length);
        rows.push({
          item,
          depth,
          isDir,
          childCount: item.children?.length || 0,
        });
        if (isDir && (forceExpand || expanded[item.id])) {
          walk(item.children!, depth + 1);
        }
      }
    };

    walk(filteredTree);
    return rows;
  }, [filteredTree, expanded, search, nodeType]);

  function toggleNode(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function expandAll() {
    setExpanded(
      allDirIds.reduce<Record<string, boolean>>((acc, id) => {
        acc[id] = true;
        return acc;
      }, {})
    );
  }

  function collapseAll() {
    setExpanded({});
  }

  async function handleCopyPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      setCopiedPath(path);
      setTimeout(() => setCopiedPath(null), 1500);
    } catch {
      // 剪贴板不可用时静默忽略
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="saas-card p-4">
          <div className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            菜单节点总数
          </div>
          <div className="text-2xl font-bold mt-1" style={{ color: "var(--el-color-primary)" }}>
            {stats.total}
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            一级目录分组
          </div>
          <div className="text-2xl font-bold mt-1 text-indigo-500">{stats.dirs}</div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            可访问功能页面
          </div>
          <div className="text-2xl font-bold mt-1 text-emerald-500">{stats.pages}</div>
        </div>
      </div>

      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Menu className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
                菜单与路由结构管理
              </h2>
              <p className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                支持树形展开/折叠、按名称/路径/权限标识检索菜单节点，以及一键跳转预览
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={expandAll}
              className="px-3 py-1.5 rounded-lg border text-xs transition hover:opacity-80"
              style={{
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-regular)",
              }}
            >
              全部展开
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="px-3 py-1.5 rounded-lg border text-xs transition hover:opacity-80"
              style={{
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-regular)",
              }}
            >
              全部折叠
            </button>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: "var(--el-text-color-secondary)" }}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索菜单名称、节点 ID、路由路径或权限标识..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border focus:outline-none focus:border-[#409eff]"
              style={{
                backgroundColor: "var(--el-fill-color-light)",
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-primary)",
              }}
            />
          </div>

          <div
            className="inline-flex rounded-lg p-0.5 border text-xs"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
            }}
          >
            {[
              { key: "ALL", label: "全部节点" },
              { key: "DIR", label: "目录分组" },
              { key: "PAGE", label: "功能页面" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setNodeType(tab.key as "ALL" | "DIR" | "PAGE")}
                className={`px-3 py-1.5 rounded-md transition ${
                  nodeType === tab.key ? "bg-[#409eff] text-white font-medium" : ""
                }`}
                style={
                  nodeType !== tab.key
                    ? { color: "var(--el-text-color-regular)" }
                    : undefined
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tree Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead
              className="text-xs"
              style={{
                backgroundColor: "var(--el-fill-color-light)",
                color: "var(--el-text-color-secondary)",
              }}
            >
              <tr>
                <th className="p-3">菜单树结构</th>
                <th className="p-3">节点标识</th>
                <th className="p-3">节点类型</th>
                <th className="p-3">路由路径</th>
                <th className="p-3">权限要求</th>
                <th className="p-3">快速操作</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--el-border-color-light)" }}>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                    未找到匹配的菜单节点
                  </td>
                </tr>
              ) : (
                visibleRows.map(({ item, depth, isDir, childCount }) => {
                  const isOpen = Boolean(search.trim()) || nodeType === "PAGE" || Boolean(expanded[item.id]);
                  const hasDynamicBadge = item.id === "after-sales";
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-blue-500/5"
                      style={{ borderColor: "var(--el-border-color-light)" }}
                    >
                      <td
                        className="p-3 font-medium"
                        style={{
                          paddingLeft: `${12 + depth * 26}px`,
                          color: "var(--el-text-color-primary)",
                        }}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {isDir ? (
                            <button
                              type="button"
                              onClick={() => toggleNode(item.id)}
                              className="p-0.5 rounded hover:bg-blue-500/10"
                              aria-label={isOpen ? "折叠目录" : "展开目录"}
                            >
                              {isOpen ? (
                                <ChevronDown className="w-4 h-4 text-[#409eff]" />
                              ) : (
                                <ChevronRight className="w-4 h-4" style={{ color: "var(--el-text-color-secondary)" }} />
                              )}
                            </button>
                          ) : (
                            <span className="w-5 inline-block text-center text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                              {depth > 0 ? "└" : "•"}
                            </span>
                          )}
                          {isDir ? (
                            isOpen ? (
                              <FolderOpen className="w-4 h-4 text-[#409eff]" />
                            ) : (
                              <Folder className="w-4 h-4 text-[#409eff]" />
                            )
                          ) : (
                            <FileCode2 className="w-4 h-4 text-emerald-500" />
                          )}
                          <span>{item.label}</span>
                          {isDir && (
                            <span className="text-[11px]" style={{ color: "var(--el-text-color-secondary)" }}>
                              ({childCount})
                            </span>
                          )}
                          {hasDynamicBadge && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-500/10 text-rose-500 border border-rose-500/25 text-[10px] font-medium">
                              动态角标
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3 font-mono text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                        {item.id}
                      </td>

                      <td className="p-3 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            isDir
                              ? "bg-blue-500/10 text-[#409eff] border-blue-500/30"
                              : "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                          }`}
                        >
                          {isDir ? "目录分组" : "功能页面"}
                        </span>
                      </td>

                      <td className="p-3 font-mono text-xs" style={{ color: "var(--el-text-color-regular)" }}>
                        {item.href || "-"}
                      </td>

                      <td className="p-3 text-xs">
                        {isDir ? (
                          <span style={{ color: "var(--el-text-color-secondary)" }}>随子菜单联动</span>
                        ) : item.requiredPermissions && item.requiredPermissions.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {item.requiredPermissions.map((perm) => (
                              <span
                                key={perm}
                                className="px-1.5 py-0.5 rounded border font-mono text-[11px]"
                                style={{
                                  backgroundColor: "var(--el-fill-color-light)",
                                  borderColor: "var(--el-border-color-light)",
                                  color: "var(--el-text-color-regular)",
                                }}
                              >
                                {perm}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: "var(--el-text-color-secondary)" }}>公开入口</span>
                        )}
                      </td>

                      <td className="p-3 text-xs">
                        {item.href ? (
                          <div className="flex items-center gap-3">
                            <Link
                              href={item.href}
                              className="inline-flex items-center gap-1 text-[#409eff] hover:underline font-medium"
                            >
                              跳转预览
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => handleCopyPath(item.href!)}
                              className="inline-flex items-center gap-1 hover:underline"
                              style={{ color: "var(--el-text-color-secondary)" }}
                            >
                              {copiedPath === item.href ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" />
                                  <span className="text-emerald-500">已复制</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  复制路径
                                </>
                              )}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleNode(item.id)}
                            className="text-xs hover:underline"
                            style={{ color: "var(--el-text-color-secondary)" }}
                          >
                            {isOpen ? "折叠子菜单" : "展开子菜单"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
