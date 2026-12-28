"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Edit3,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  UserCog,
  X,
} from "lucide-react";
import { SessionUser, SystemAuthPanel } from "../_components/SystemAuthPanel";
import { useAccessibleDialog } from "@/hooks/useAccessibleDialog";

interface UserRow {
  id: string;
  username: string;
  nickname: string;
  email: string;
  role: string;
  region: string;
  status: string;
  createdAt: string;
}

interface RoleOption {
  roleKey: string;
  roleName: string;
  status: string;
}

interface UserSummary {
  total: number;
  active: number;
  disabled: number;
  staff: number;
}

const REGIONS = ["华东区", "华南区", "华北区", "西南区", "西北区", "华中区"];

export default function AdminSystemUsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [summary, setSummary] = useState<UserSummary>({ total: 0, active: 0, disabled: 0, staff: 0 });
  const [loading, setLoading] = useState(true);
  const [authState, setAuthState] = useState<"authenticated" | "unauthenticated" | "forbidden">("authenticated");
  const [authError, setAuthError] = useState("");
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [passcodeRequired, setPasscodeRequired] = useState(false);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    username: "",
    nickname: "",
    email: "",
    role: "OPERATOR",
    region: "华东区",
  });

  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetLoading, setResetLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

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
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (roleFilter !== "ALL") params.set("role", roleFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      const res = await fetch(`/api/system/users?${params.toString()}`);
      const data = await res.json();
      if (res.status === 401) {
        setAuthState("unauthenticated");
        setAuthError(data.error || "请先完成服务端身份认证");
        return;
      }
      if (res.status === 403) {
        setAuthState("forbidden");
        setAuthError(data.error || "当前角色无权访问用户管理");
        return;
      }
      if (res.ok) {
        setAuthState("authenticated");
        setAuthError("");
        setUsers(data.items || []);
        setRoles(data.roles || []);
        if (data.summary) setSummary(data.summary);
      } else {
        setFeedback({ type: "error", text: data.error || "加载用户列表失败" });
      }
    } catch {
      setFeedback({ type: "error", text: "网络异常，无法加载用户列表" });
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter]);

  useEffect(() => {
    loadSession();
    load();
  }, [loadSession, load]);

  const userDialogRef = useAccessibleDialog<HTMLFormElement>({
    open: Boolean(modalMode),
    canClose: !submitting,
    onClose: () => setModalMode(null),
  });

  const resetDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: Boolean(resetTarget),
    canClose: !resetLoading,
    onClose: () => setResetTarget(null),
  });

  function handleAuthChanged() {
    loadSession();
    load();
  }

  function openCreateModal() {
    setModalMode("create");
    setEditingUser(null);
    setFormError("");
    setForm({ username: "", nickname: "", email: "", role: "OPERATOR", region: "华东区" });
  }

  function openEditModal(user: UserRow) {
    setModalMode("edit");
    setEditingUser(user);
    setFormError("");
    setForm({
      username: user.username,
      nickname: user.nickname,
      email: user.email,
      role: user.role,
      region: user.region,
    });
  }

  async function handleSubmitForm(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    setSubmitting(true);

    try {
      const isCreate = modalMode === "create";
      const res = await fetch("/api/system/users", {
        method: isCreate ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isCreate
            ? form
            : {
                id: editingUser?.id,
                nickname: form.nickname,
                email: form.email,
                role: form.role,
                region: form.region,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "保存失败，请检查表单内容");
        return;
      }

      setModalMode(null);
      setEditingUser(null);
      setFeedback({
        type: "success",
        text: isCreate ? `已新增用户 ${data.item.username}` : `已更新用户 ${data.item.username}`,
      });
      load();
    } catch {
      setFormError("网络异常，保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(user: UserRow) {
    setFeedback(null);
    try {
      const nextStatus = user.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
      const res = await fetch("/api/system/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "状态切换失败" });
        return;
      }
      setFeedback({
        type: "success",
        text: `账号 ${user.username} 已${nextStatus === "ACTIVE" ? "启用" : "停用"}`,
      });
      load();
    } catch {
      setFeedback({ type: "error", text: "网络异常，状态切换失败" });
    }
  }

  async function handleConfirmResetPassword() {
    if (!resetTarget || resetLoading) return;
    setResetLoading(true);
    try {
      const res = await fetch("/api/system/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: resetTarget.id, action: "reset_password" }),
      });
      const data = await res.json();
      if (res.ok) {
        setFeedback({
          type: "success",
          text: data.resetNotice || "仅记录密码重置请求，未发送邮件（尚未实现邮件服务）",
        });
        setResetTarget(null);
      } else {
        setFeedback({ type: "error", text: data.error || "记录密码重置请求失败" });
      }
    } catch {
      setFeedback({ type: "error", text: "网络异常，无法记录密码重置请求" });
    } finally {
      setResetLoading(false);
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

  const roleNameMap = roles.reduce<Record<string, string>>((acc, r) => {
    acc[r.roleKey] = r.roleName;
    return acc;
  }, {});
  roleNameMap.BUYER = "C 端会员";

  return (
    <div className="space-y-4">
      <SystemAuthPanel
        status="authenticated"
        currentUser={currentUser}
        passcodeRequired={passcodeRequired}
        onAuthChanged={handleAuthChanged}
      />

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "系统总账号", value: summary.total, accent: "var(--el-color-primary)" },
          { label: "正常启用", value: summary.active, accent: "#10b981" },
          { label: "已停用账号", value: summary.disabled, accent: "#f59e0b" },
          { label: "后台员工账号", value: summary.staff, accent: "#6366f1" },
        ].map((card) => (
          <div key={card.label} className="saas-card p-4">
            <div className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
              {card.label}
            </div>
            <div className="text-2xl font-bold mt-1" style={{ color: card.accent }}>
              {card.value}
            </div>
          </div>
        ))}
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

      {/* Main Card */}
      <div className="saas-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCog className="w-5 h-5 text-[#409eff]" />
            <div>
              <h2 className="text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
                系统用户管理
              </h2>
              <p className="text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                管理后台运营、仓管、客服与前台会员账号状态、角色与安全审计
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border text-xs transition hover:opacity-80"
              style={{
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-regular)",
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#409eff] hover:bg-[#1677ff] text-white text-xs font-medium transition"
            >
              <Plus className="w-4 h-4" />
              新增账号
            </button>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: "var(--el-text-color-secondary)" }}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索用户名、姓名、邮箱或区域..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border focus:outline-none focus:border-[#409eff]"
              style={{
                backgroundColor: "var(--el-fill-color-light)",
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-primary)",
              }}
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border focus:outline-none focus:border-[#409eff]"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
              color: "var(--el-text-color-primary)",
            }}
          >
            <option value="ALL">全部角色</option>
            {roles.map((r) => (
              <option key={r.roleKey} value={r.roleKey}>
                {r.roleName} ({r.roleKey})
              </option>
            ))}
            <option value="BUYER">C 端会员 (BUYER)</option>
          </select>

          <div
            className="inline-flex rounded-lg p-0.5 border text-xs"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
            }}
          >
            {[
              { key: "ALL", label: "全部" },
              { key: "ACTIVE", label: "正常" },
              { key: "DISABLED", label: "已停用" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded-md transition ${
                  statusFilter === tab.key ? "bg-[#409eff] text-white font-medium" : ""
                }`}
                style={
                  statusFilter !== tab.key
                    ? { color: "var(--el-text-color-regular)" }
                    : undefined
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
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
                <th className="p-3">用户名</th>
                <th className="p-3">姓名 / 昵称</th>
                <th className="p-3">邮箱</th>
                <th className="p-3">角色标识</th>
                <th className="p-3">所属区域</th>
                <th className="p-3">状态</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--el-border-color-light)" }}>
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#409eff]" />
                      正在加载系统用户数据...
                    </span>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                    未找到符合筛选条件的账号记录
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr
                    key={u.id}
                    className="transition-colors hover:bg-blue-500/5"
                    style={{ borderColor: "var(--el-border-color-light)" }}
                  >
                    <td className="p-3 font-mono text-xs text-[#409eff]">{u.username}</td>
                    <td className="p-3 font-medium" style={{ color: "var(--el-text-color-primary)" }}>
                      {u.nickname}
                    </td>
                    <td className="p-3 text-xs" style={{ color: "var(--el-text-color-secondary)" }}>
                      {u.email}
                    </td>
                    <td className="p-3">
                      <span
                        className="px-2 py-0.5 rounded text-xs font-medium"
                        style={{
                          backgroundColor: "var(--el-color-primary-light-9)",
                          color: "var(--el-color-primary)",
                        }}
                      >
                        {roleNameMap[u.role] || u.role} ({u.role})
                      </span>
                    </td>
                    <td className="p-3 text-xs" style={{ color: "var(--el-text-color-regular)" }}>
                      {u.region}
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded border text-xs ${
                          u.status === "ACTIVE"
                            ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                            : "bg-slate-500/10 text-slate-400 border-slate-500/30"
                        }`}
                      >
                        {u.status === "ACTIVE" ? "正常" : "已停用"}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1 text-[#409eff] hover:underline"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(u)}
                          className={u.status === "ACTIVE" ? "text-amber-500 hover:underline" : "text-emerald-500 hover:underline"}
                        >
                          {u.status === "ACTIVE" ? "停用" : "启用"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetTarget(u)}
                          className="inline-flex items-center gap-1 hover:underline"
                          style={{ color: "var(--el-text-color-secondary)" }}
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          重置密码
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit User Modal */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => !submitting && setModalMode(null)}
        >
          <form
            ref={userDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={modalMode === "create" ? "新增后台账号" : "编辑后台账号"}
            onSubmit={handleSubmitForm}
            onClick={(e) => e.stopPropagation()}
            className="saas-card max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
                {modalMode === "create" ? "新增后台账号" : `编辑账号：${editingUser?.username}`}
              </h3>
              <button
                type="button"
                aria-label="关闭账号弹窗"
                disabled={submitting}
                onClick={() => !submitting && setModalMode(null)}
                className="disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ color: "var(--el-text-color-secondary)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs">
                {formError}
              </div>
            )}

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
                  登录用户名
                </label>
                <input
                  required
                  disabled={modalMode === "edit"}
                  placeholder="例如：ops_wang（3-32 位字母数字下划线）"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm disabled:opacity-60 focus:outline-none focus:border-[#409eff]"
                  style={{
                    backgroundColor: "var(--el-fill-color-light)",
                    borderColor: "var(--el-border-color-light)",
                    color: "var(--el-text-color-primary)",
                  }}
                />
              </div>

              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
                  显示姓名 / 昵称
                </label>
                <input
                  required
                  placeholder="请输入姓名或昵称"
                  value={form.nickname}
                  onChange={(e) => setForm({ ...form, nickname: e.target.value })}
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
                  联系邮箱
                </label>
                <input
                  type="email"
                  placeholder="留空将默认生成 username@smartcommerce.local"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[#409eff]"
                  style={{
                    backgroundColor: "var(--el-fill-color-light)",
                    borderColor: "var(--el-border-color-light)",
                    color: "var(--el-text-color-primary)",
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
                    分配角色
                  </label>
                  <select
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[#409eff]"
                    style={{
                      backgroundColor: "var(--el-fill-color-light)",
                      borderColor: "var(--el-border-color-light)",
                      color: "var(--el-text-color-primary)",
                    }}
                  >
                    {roles.map((r) => (
                      <option key={r.roleKey} value={r.roleKey}>
                        {r.roleName} ({r.roleKey})
                      </option>
                    ))}
                    <option value="BUYER">C 端会员 (BUYER)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs mb-1" style={{ color: "var(--el-text-color-secondary)" }}>
                    所属区域
                  </label>
                  <select
                    value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:border-[#409eff]"
                    style={{
                      backgroundColor: "var(--el-fill-color-light)",
                      borderColor: "var(--el-border-color-light)",
                      color: "var(--el-text-color-primary)",
                    }}
                  >
                    {REGIONS.map((reg) => (
                      <option key={reg} value={reg}>
                        {reg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => !submitting && setModalMode(null)}
                className="px-4 py-2 rounded-lg border text-xs disabled:opacity-40 disabled:cursor-not-allowed"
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
                {submitting ? "保存中..." : modalMode === "create" ? "确认新增" : "保存修改"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Request Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => !resetLoading && setResetTarget(null)}
        >
          <div
            ref={resetDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="记录密码重置请求"
            onClick={(e) => e.stopPropagation()}
            className="saas-card max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--el-text-color-primary)" }}>
              <KeyRound className="w-5 h-5 text-amber-500" />
              记录密码重置请求
            </div>
            <p className="text-xs leading-relaxed" style={{ color: "var(--el-text-color-regular)" }}>
              本操作仅在系统审计日志中为账号 <strong className="font-mono">{resetTarget.username}</strong>（{resetTarget.nickname}）记录一次密码重置请求。
              <strong>当前系统尚未实现邮件发送服务与密码字段存储，不会实际发送邮件，也不会生成明文密码。</strong>
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={resetLoading}
                onClick={() => !resetLoading && setResetTarget(null)}
                className="px-4 py-2 rounded-lg border text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  borderColor: "var(--el-border-color-light)",
                  color: "var(--el-text-color-regular)",
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={resetLoading}
                onClick={handleConfirmResetPassword}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-medium"
              >
                {resetLoading ? "记录中..." : "仅记录重置请求"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
