"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Plus,
  Search,
  Settings2,
  Shield,
  X,
} from "lucide-react";
import { SessionUser, SystemAuthPanel } from "../_components/SystemAuthPanel";

interface RoleRow {
  id: string;
  roleName: string;
  roleKey: string;
  description: string;
  permissions: string;
  permissionList: string[];
  status: string;
  userCount: number;
}

interface PermissionGroup {
  groupKey: string;
  groupName: string;
  permissions: Array<{ code: string; label: string }>;
}

export default function AdminSystemRolesPage() {
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [catalog, setCatalog] = useState<PermissionGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [authState, setAuthState] = useState<"authenticated" | "unauthenticated" | "forbidden">("authenticated");
  const [authError, setAuthError] = useState("");
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [passcodeRequired, setPasscodeRequired] = useState(false);

  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingRole, setEditingRole] = useState<RoleRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const [roleName, setRoleName] = useState("");
  const [roleKey, setRoleKey] = useState("");
  const [description, setDescription] = useState("");
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session");
      const data = await res.json();
      setPasscodeRequired(Boolean(data?.passwordRequired ?? data?.passcodeRequired));
      if (res.ok && data?.authenticated) {
        setCurrentUser(data.user || null);
      } else {
        setCurrentUser(null);
      }
    } catch {
      setCurrentUser(null);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/system/roles");
      const data = await res.json();
      if (res.status === 401) {
        setAuthState("unauthenticated");
        setAuthError(data.error || "请先完成服务端身份认证");
        return;
      }
      if (res.status === 403) {
        setAuthState("forbidden");
        setAuthError(data.error || "当前角色无权访问角色权限管理");
        return;
      }
      if (res.ok) {
        setAuthState("authenticated");
        setAuthError("");
        setRoles(data.items || []);
        setCatalog(data.permissionCatalog || []);
      } else {
        setFeedback({ type: "error", text: data.error || "加载角色列表失败" });
      }
    } catch {
      setFeedback({ type: "error", text: "网络异常，无法加载角色列表" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
    load();
  }, [loadSession, load]);

  const hasRoleModalOpen = Boolean(modalMode);
  useEffect(() => {
    if (!hasRoleModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [hasRoleModalOpen]);

  useEffect(() => {
    if (!hasRoleModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        setModalMode(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasRoleModalOpen, submitting]);

  function handleAuthChanged() {
    loadSession();
    load();
  }

  function openCreateModal() {
    setModalMode("create");
    setEditingRole(null);
    setFormError("");
    setRoleName("");
    setRoleKey("");
    setDescription("");
    setSelectedPerms(["catalog:product", "trade:order"]);
  }

  function openEditModal(role: RoleRow) {
    setModalMode("edit");
    setEditingRole(role);
    setFormError("");
    setRoleName(role.roleName);
    setRoleKey(role.roleKey);
    setDescription(role.description);
    setSelectedPerms(
      role.permissionList?.length
        ? role.permissionList
        : role.permissions.split(",").map((p) => p.trim()).filter(Boolean)
    );
  }

  function togglePermission(code: string) {
    setSelectedPerms((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  }

  function toggleGroupPermissions(group: PermissionGroup) {
    const groupCodes = group.permissions.map((p) => p.code);
    const allSelected = groupCodes.every((code) => selectedPerms.includes(code));
    if (allSelected) {
      setSelectedPerms((prev) => prev.filter((c) => !groupCodes.includes(c)));
    } else {
      setSelectedPerms((prev) => Array.from(new Set([...prev, ...groupCodes])));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    setSubmitting(true);

    try {
      const isCreate = modalMode === "create";
      const res = await fetch("/api/system/roles", {
        method: isCreate ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isCreate
            ? {
                roleName,
                roleKey,
                description,
                permissions: selectedPerms,
              }
            : {
                id: editingRole?.id,
                roleName,
                description,
                permissions: selectedPerms,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "保存角色失败");
        return;
      }

      setModalMode(null);
      setEditingRole(null);
      setFeedback({
        type: "success",
        text: isCreate
          ? `已新增角色「${data.item.roleName}」并持久化至数据库`
          : `已更新角色「${data.item.roleName}」的权限配置`,
      });
      load();
    } catch {
      setFormError("网络异常，保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  if (authState !== "authenticated") {
    return (
      <div className="py-6">
        <SystemAuthPanel
          status={authState}
          errorMessage={authError}
          currentUser={currentUser}
          passcodeRequired={passcodeRequired}
          onAuthChanged={handleAuthChanged}
        />
      </div>
    );
  }

  const filteredRoles = roles.filter((r) => {
    if (!search.trim()) return true;
    const kw = search.trim().toLowerCase();
    return (
      r.roleName.toLowerCase().includes(kw) ||
      r.roleKey.toLowerCase().includes(kw) ||
      r.description.toLowerCase().includes(kw) ||
      r.permissions.toLowerCase().includes(kw)
    );
  });

  const totalAssignedUsers = roles.reduce((sum, r) => sum + r.userCount, 0);

  return (
    <div className="space-y-4">
      <SystemAuthPanel
        status="authenticated"
        currentUser={currentUser}
        passcodeRequired={passcodeRequired}
        onAuthChanged={handleAuthChanged}
      />

      {/* KPI */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="saas-card p-4">
          <div className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            RBAC 角色总数
          </div>
          <div className="text-2xl font-bold mt-1" style={{ color: "var(--el-color-primary)" }}>
            {roles.length}
          </div>
        </div>
        <div className="saas-card p-4">
          <div className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            已分配岗位成员
          </div>
          <div className="text-2xl font-bold mt-1 text-emerald-500">{totalAssignedUsers}</div>
        </div>
        <div className="saas-card p-4 col-span-2 md:col-span-1">
          <div className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            可配置权限点总数
          </div>
          <div className="text-2xl font-bold mt-1 text-indigo-500">
            {catalog.reduce((sum, g) => sum + g.permissions.length, 0)}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg px-4 py-2.5 text-xs flex items-center justify-between border ${
            feedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
              : "border-rose-500/30 bg-rose-500/10 text-rose-500"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
                角色与权限管理（RBAC）
              </h2>
              <p className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                新增岗位角色并按模块细粒度勾选权限点，实时持久化写入 Prisma Role 表并即时生效于服务端接口门禁
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: "var(--el-text-color-secondary)" }}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选角色或权限标识..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border focus:outline-none focus:border-[#409eff]"
                style={{
                  backgroundColor: "var(--el-fill-color-light)",
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-primary)",
                }}
              />
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] text-white text-xs font-medium transition"
            >
              <Plus className="w-4 h-4" />
              新增角色
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            <span className="inline-flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#409eff]" />
              正在加载角色与权限配置...
            </span>
          </div>
        ) : filteredRoles.length === 0 ? (
          <div className="py-10 text-center text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
            未找到匹配的角色记录
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredRoles.map((r) => {
              const perms = r.permissions.split(",").map((p) => p.trim()).filter(Boolean);
              return (
                <div
                  key={r.id}
                  className="p-4 rounded-xl border space-y-3 flex flex-col justify-between"
                  style={{
                    backgroundColor: "var(--el-fill-color-light)",
                    borderColor: "var(--el-border-color-light)",
                  }}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center flex-wrap gap-2">
                        <span className="font-bold text-sm" style={{ color: "var(--el-text-color-primary)" }}>
                          {r.roleName}
                        </span>
                        <span
                          className="text-xs font-mono px-2 py-0.5 rounded"
                          style={{
                            backgroundColor: "var(--el-color-primary-light-9)",
                            color: "var(--el-color-primary)",
                          }}
                        >
                          {r.roleKey}
                        </span>
                      </div>
                      <span className="text-xs shrink-0" style={{ color: "var(--el-text-color-secondary)" }}>
                        已分配 {r.userCount} 人
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed" style={{ color: "var(--el-text-color-regular)" }}>
                      {r.description}
                    </p>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {perms.map((perm) => (
                        <span
                          key={perm}
                          className="text-[11px] font-mono px-2 py-0.5 rounded border"
                          style={{
                            backgroundColor: "var(--el-bg-color)",
                            borderColor: "var(--el-border-color-light)",
                            color: "var(--el-text-color-regular)",
                          }}
                        >
                          {perm}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div
                    className="pt-2.5 border-t flex items-center justify-between text-xs"
                    style={{ borderColor: "var(--el-border-color-light)" }}
                  >
                    <span style={{ color: "var(--el-text-color-secondary)" }}>
                      共 {perms.length} 项权限
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditModal(r)}
                      className="inline-flex items-center gap-1 text-[#409eff] hover:underline font-medium"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      配置权限点
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Role & Permissions Modal */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => !submitting && setModalMode(null)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label={modalMode === "create" ? "新增 RBAC 角色" : "编辑角色权限"}
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="saas-card max-w-2xl w-full max-h-[90dvh] flex flex-col shadow-xl overflow-hidden"
          >
            <div
              className="px-6 py-4 border-b flex items-center justify-between"
              style={{ borderColor: "var(--el-border-color-light)" }}
            >
              <h3 className="text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
                {modalMode === "create"
                  ? "新增 RBAC 角色"
                  : `编辑角色权限：${editingRole?.roleName} (${editingRole?.roleKey})`}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                style={{ color: "var(--el-text-color-secondary)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
                    角色名称
                  </label>
                  <input
                    required
                    placeholder="例如：财务审计员"
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[#409eff]"
                    style={{
                      backgroundColor: "var(--el-fill-color-light)",
                      borderColor: "var(--el-border-color-light)",
                      color: "var(--el-text-color-primary)",
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
                    角色标识（大写英文/下划线）
                  </label>
                  <input
                    required
                    disabled={modalMode === "edit"}
                    placeholder="例如：FINANCE_AUDITOR"
                    value={roleKey}
                    onChange={(e) => setRoleKey(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 border rounded-lg text-sm font-mono disabled:opacity-60 focus:outline-none focus:border-[#409eff]"
                    style={{
                      backgroundColor: "var(--el-fill-color-light)",
                      borderColor: "var(--el-border-color-light)",
                      color: "var(--el-text-color-primary)",
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
                  岗位职责说明
                </label>
                <input
                  placeholder="简要描述该角色的职责范围"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[#409eff]"
                  style={{
                    backgroundColor: "var(--el-fill-color-light)",
                    borderColor: "var(--el-border-color-light)",
                    color: "var(--el-text-color-primary)",
                  }}
                />
              </div>

              {/* Permission Checkboxes */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold" style={{ color: "var(--el-text-color-primary)" }}>
                    勾选角色权限点（已选 {selectedPerms.length} 项）
                  </span>
                </div>

                <div className="space-y-2.5">
                  {catalog.map((group) => {
                    const groupCodes = group.permissions.map((p) => p.code);
                    const allChecked = groupCodes.every((c) => selectedPerms.includes(c));
                    return (
                      <div
                        key={group.groupKey}
                        className="rounded-lg border p-3 space-y-2"
                        style={{
                          backgroundColor: "var(--el-fill-color-light)",
                          borderColor: "var(--el-border-color-light)",
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold" style={{ color: "var(--el-text-color-primary)" }}>
                            {group.groupName}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleGroupPermissions(group)}
                            className="text-[11px] text-[#409eff] hover:underline"
                          >
                            {allChecked ? "取消全选" : "全选本组"}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {group.permissions.map((perm) => {
                            const checked = selectedPerms.includes(perm.code);
                            return (
                              <label
                                key={perm.code}
                                className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-md border cursor-pointer transition"
                                style={{
                                  backgroundColor: checked
                                    ? "var(--el-color-primary-light-9)"
                                    : "var(--el-bg-color)",
                                  borderColor: checked
                                    ? "var(--el-color-primary-light-5)"
                                    : "var(--el-border-color-light)",
                                  color: "var(--el-text-color-primary)",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePermission(perm.code)}
                                  className="accent-[#409eff]"
                                />
                                <span className="truncate">{perm.label}</span>
                                <span
                                  className="ml-auto font-mono text-[10px]"
                                  style={{ color: "var(--el-text-color-secondary)" }}
                                >
                                  {perm.code}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div
              className="px-6 py-3.5 border-t flex justify-end gap-2"
              style={{ borderColor: "var(--el-border-color-light)" }}
            >
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="px-4 py-2 rounded-lg border text-xs"
                style={{
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-regular)",
                }}
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] disabled:opacity-50 text-white text-xs font-medium"
              >
                {submitting ? "保存中..." : "持久化保存权限"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
