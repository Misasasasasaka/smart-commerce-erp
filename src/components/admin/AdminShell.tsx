"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bot,
  Box,
  Building2,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FolderTree,
  ListChecks,
  LogOut,
  Megaphone,
  Menu as MenuIconGlyph,
  MessageSquareText,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  Tag,
  Truck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import {
  ADMIN_MENU_TREE,
  AFTER_SALES_VIEW_PERMISSIONS,
  AdminMenuItem,
  collectAccessibleAdminPaths,
  collectAdminMenuGroupIds,
  filterMenuTreeByPermissions,
  findMenuTrailByPath,
  hasAnyMenuPermission,
  normalizeGrantedPermissions,
} from "@/lib/admin-menu";
import { initThemeTransition, ThemeMode, toggleThemeWithRipple } from "@/lib/theme-animation";
import { AiAssistantDrawer } from "./AiAssistantDrawer";
import { TagsBar } from "./TagsBar";

interface SessionUser {
  id: string;
  username: string;
  nickname: string;
  role: string;
}

type SessionStatus = "loading" | "authenticated" | "unauthenticated";

const SIDEBAR_GROUPS_STORAGE_PREFIX = "sc_admin_sidebar_groups_";
const SIDEBAR_COLLAPSE_STORAGE_PREFIX = "sc_admin_sidebar_collapse_";
const FOCUS_RECHECK_COOLDOWN_MS = 1500;
const VALID_GROUP_IDS = new Set<string>(collectAdminMenuGroupIds(ADMIN_MENU_TREE));

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function isSameSessionUser(a: SessionUser | null, b: SessionUser): boolean {
  if (!a) return false;
  return (
    a.id === b.id &&
    a.username === b.username &&
    a.nickname === b.nickname &&
    a.role === b.role
  );
}

function createDefaultOpenGroups(): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  VALID_GROUP_IDS.forEach((id) => {
    result[id] = false;
  });
  return result;
}

function getSidebarGroupsKey(userId: string): string {
  return `${SIDEBAR_GROUPS_STORAGE_PREFIX}${userId}`;
}

function getSidebarCollapseKey(userId: string): string {
  return `${SIDEBAR_COLLAPSE_STORAGE_PREFIX}${userId}`;
}

function readStoredOpenGroups(userId: string): Record<string, boolean> {
  const defaults = createDefaultOpenGroups();
  if (typeof window === "undefined") return defaults;

  try {
    const raw = window.localStorage.getItem(getSidebarGroupsKey(userId));
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return defaults;
    }

    const next = { ...defaults };
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (VALID_GROUP_IDS.has(key) && typeof value === "boolean") {
        next[key] = value;
      }
    }
    return next;
  } catch {
    return defaults;
  }
}

function readStoredCollapse(userId: string): boolean {
  if (typeof window === "undefined") return false;

  try {
    const raw = window.localStorage.getItem(getSidebarCollapseKey(userId));
    if (raw === "true") return true;
    if (raw === "false") return false;
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    return parsed === true;
  } catch {
    return false;
  }
}

function writeLocalStorageSafe(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // localStorage 不可用或配额满时静默降级
  }
}

function applyRouteParentGroups(
  groups: Record<string, boolean>,
  trail: AdminMenuItem[]
): Record<string, boolean> {
  if (trail.length <= 1) return groups;
  let changed = false;
  const next = { ...groups };
  trail.slice(0, -1).forEach((g) => {
    if (VALID_GROUP_IDS.has(g.id) && !next[g.id]) {
      next[g.id] = true;
      changed = true;
    }
  });
  return changed ? next : groups;
}

function MenuIcon({ name, className = "w-[17px] h-[17px]" }: { name: AdminMenuItem["icon"]; className?: string }) {
  switch (name) {
    case "dashboard":
      return <BarChart3 className={className} />;
    case "catalog":
    case "product":
      return <Package className={className} />;
    case "category":
      return <FolderTree className={className} />;
    case "brand":
      return <Tag className={className} />;
    case "procurement":
      return <ShoppingBag className={className} />;
    case "supplier":
      return <Building2 className={className} />;
    case "purchase":
      return <FileSpreadsheet className={className} />;
    case "warehouse":
    case "stock":
      return <Box className={className} />;
    case "shipment":
      return <Truck className={className} />;
    case "ledger":
      return <ListChecks className={className} />;
    case "trade":
      return <ShoppingCart className={className} />;
    case "member":
      return <Users className={className} />;
    case "order":
      return <ClipboardList className={className} />;
    case "aftersale":
      return <RotateCcw className={className} />;
    case "review":
      return <MessageSquareText className={className} />;
    case "content":
      return <Megaphone className={className} />;
    case "finance":
      return <CreditCard className={className} />;
    case "user":
      return <UserCog className={className} />;
    case "role":
      return <Shield className={className} />;
    case "menu":
      return <MenuIconGlyph className={className} />;
    case "store":
      return <Store className={className} />;
    case "system":
    case "settings":
    default:
      return <Settings className={className} />;
  }
}

/**
 * 后台整体框架（Layout + AppAside + SideMenu + Header + TagsBar）
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isCollapse, setIsCollapse] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [aiOpen, setAiOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("loading");
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [sessionPermissions, setSessionPermissions] = useState<string[]>([]);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(createDefaultOpenGroups);
  const [hydratedSidebarUserId, setHydratedSidebarUserId] = useState<string | null>(null);
  const [pendingAfterSalesCount, setPendingAfterSalesCount] = useState(0);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const sessionReqSeqRef = useRef(0);
  const sessionAbortRef = useRef<AbortController | null>(null);
  const sessionInFlightRef = useRef(false);
  const lastSessionCheckAtRef = useRef(0);
  const isLoggingOutRef = useRef(false);
  const activeSessionUserIdRef = useRef<string | null>(null);
  const afterSalesReqSeqRef = useRef(0);
  const afterSalesAbortRef = useRef<AbortController | null>(null);
  const lastAutoExpandedRouteKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const initial = initThemeTransition();
    setTheme(initial);
  }, []);

  // 立即按 fail-closed 清空旧用户会话、角标、TagsBar 与侧边栏持久化作用域
  const resetSessionFailClosed = useCallback((nextStatus: SessionStatus) => {
    afterSalesAbortRef.current?.abort();
    afterSalesReqSeqRef.current += 1;
    activeSessionUserIdRef.current = null;
    setPendingAfterSalesCount(0);
    setSessionUser(null);
    setSessionPermissions([]);
    setSessionStatus(nextStatus);
    setHydratedSidebarUserId(null);
    setOpenGroups(createDefaultOpenGroups());
    setIsCollapse(false);
    lastAutoExpandedRouteKeyRef.current = null;
  }, []);

  // 拉取实时服务端会话与 RBAC 权限（取消旧请求 + 递增序号防串号，未认证/失效 fail-closed）
  const fetchSession = useCallback(
    async ({
      failClosedBeforeFetch = false,
      redirectOnUnauth = true,
    }: {
      failClosedBeforeFetch?: boolean;
      redirectOnUnauth?: boolean;
    } = {}) => {
      if (isLoggingOutRef.current) return;

      sessionAbortRef.current?.abort();
      const controller = new AbortController();
      sessionAbortRef.current = controller;
      const reqSeq = ++sessionReqSeqRef.current;
      sessionInFlightRef.current = true;
      lastSessionCheckAtRef.current = Date.now();

      if (failClosedBeforeFetch) {
        resetSessionFailClosed("loading");
      }

      try {
        const res = await fetch("/api/auth/session", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (isLoggingOutRef.current || reqSeq !== sessionReqSeqRef.current || controller.signal.aborted) {
          return;
        }

        if (res.status === 401 || res.status === 403) {
          resetSessionFailClosed("unauthenticated");
          if (redirectOnUnauth) {
            router.replace(`/login?redirect=${encodeURIComponent(pathname || "/admin")}`);
          }
          return;
        }

        const data = await res.json().catch(() => null);
        if (isLoggingOutRef.current || reqSeq !== sessionReqSeqRef.current || controller.signal.aborted) {
          return;
        }

        if (
          res.ok &&
          data?.authenticated === true &&
          data?.user &&
          typeof data.user.id === "string" &&
          data.user.id.trim().length > 0
        ) {
          const nextUser = data.user as SessionUser;
          const nextPermissions = normalizeGrantedPermissions(data.permissions);
          if (activeSessionUserIdRef.current && activeSessionUserIdRef.current !== nextUser.id) {
            afterSalesAbortRef.current?.abort();
            afterSalesReqSeqRef.current += 1;
            setPendingAfterSalesCount(0);
            setAccountMenuOpen(false);
            setHydratedSidebarUserId(null);
          }
          activeSessionUserIdRef.current = nextUser.id;
          setSessionUser((prev) => (isSameSessionUser(prev, nextUser) ? prev : nextUser));
          setSessionPermissions((prev) =>
            areStringArraysEqual(prev, nextPermissions) ? prev : nextPermissions
          );
          setSessionStatus("authenticated");
        } else {
          resetSessionFailClosed("unauthenticated");
        }
      } catch {
        if (isLoggingOutRef.current || reqSeq !== sessionReqSeqRef.current || controller.signal.aborted) {
          return;
        }
        resetSessionFailClosed("unauthenticated");
      } finally {
        if (reqSeq === sessionReqSeqRef.current) {
          sessionInFlightRef.current = false;
        }
      }
    },
    [pathname, router, resetSessionFailClosed]
  );

  // 路由变化时校验实时服务端会话
  useEffect(() => {
    void fetchSession({ failClosedBeforeFetch: false, redirectOnUnauth: true });
    return () => {
      sessionAbortRef.current?.abort();
    };
  }, [fetchSession]);

  // 监听同页登出/登录换号（SystemAuthPanel 派发的 auth-session-changed）：
  // 立即 fail-closed 清空旧用户状态并取消旧请求，再拉取最新真实 session；忽略自身注销派发
  useEffect(() => {
    const handleAuthSessionChanged = () => {
      if (isLoggingOutRef.current) return;
      setAccountMenuOpen(false);
      void fetchSession({ failClosedBeforeFetch: true, redirectOnUnauth: false });
    };
    window.addEventListener("auth-session-changed", handleAuthSessionChanged);
    return () => window.removeEventListener("auth-session-changed", handleAuthSessionChanged);
  }, [fetchSession]);

  // 跨标签页切换/返回焦点时低频去重回检会话，防止跨 Tab 换号或登出后残留旧账号菜单/标签/角标
  useEffect(() => {
    const handleWindowResume = () => {
      if (isLoggingOutRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (sessionInFlightRef.current) return;
      if (Date.now() - lastSessionCheckAtRef.current < FOCUS_RECHECK_COOLDOWN_MS) return;
      void fetchSession({ failClosedBeforeFetch: false, redirectOnUnauth: true });
    };
    window.addEventListener("focus", handleWindowResume);
    document.addEventListener("visibilitychange", handleWindowResume);
    return () => {
      window.removeEventListener("focus", handleWindowResume);
      document.removeEventListener("visibilitychange", handleWindowResume);
    };
  }, [fetchSession]);

  const isAuthenticated = sessionStatus === "authenticated" && Boolean(sessionUser);

  const visibleMenuTree = useMemo(
    () => filterMenuTreeByPermissions(ADMIN_MENU_TREE, sessionPermissions, isAuthenticated),
    [sessionPermissions, isAuthenticated]
  );

  const accessibleAdminPaths = useMemo(
    () => collectAccessibleAdminPaths(visibleMenuTree),
    [visibleMenuTree]
  );

  const canViewAllAfterSales = useMemo(
    () => isAuthenticated && hasAnyMenuPermission(sessionPermissions, AFTER_SALES_VIEW_PERMISSIONS),
    [isAuthenticated, sessionPermissions]
  );

  const breadcrumbTrail = useMemo(() => findMenuTrailByPath(ADMIN_MENU_TREE, pathname), [pathname]);

  // 按会话 userId 独立 hydration 侧边栏分组展开态与折叠态（防止旧账号状态串写到新账号）
  useEffect(() => {
    if (!isAuthenticated || !sessionUser?.id) {
      setHydratedSidebarUserId(null);
      setOpenGroups(createDefaultOpenGroups());
      setIsCollapse(false);
      lastAutoExpandedRouteKeyRef.current = null;
      return;
    }

    if (hydratedSidebarUserId !== sessionUser.id) {
      const restoredGroups = readStoredOpenGroups(sessionUser.id);
      const mergedGroups = applyRouteParentGroups(restoredGroups, breadcrumbTrail);
      const restoredCollapse = readStoredCollapse(sessionUser.id);

      setOpenGroups(mergedGroups);
      setIsCollapse(restoredCollapse);
      setHydratedSidebarUserId(sessionUser.id);
      lastAutoExpandedRouteKeyRef.current = `${sessionUser.id}::${pathname}`;
    }
  }, [isAuthenticated, sessionUser?.id, hydratedSidebarUserId, breadcrumbTrail, pathname]);

  // 路由切换时自动展开当前路由父分组；同一路由下手动折叠不会被重渲染强行展开
  useEffect(() => {
    if (isAuthenticated && sessionUser?.id && hydratedSidebarUserId !== sessionUser.id) {
      return;
    }

    const routeKey = `${sessionUser?.id || "anon"}::${pathname}`;
    if (lastAutoExpandedRouteKeyRef.current === routeKey) {
      return;
    }
    lastAutoExpandedRouteKeyRef.current = routeKey;

    if (breadcrumbTrail.length > 1) {
      setOpenGroups((prev) => applyRouteParentGroups(prev, breadcrumbTrail));
    }
  }, [pathname, breadcrumbTrail, isAuthenticated, sessionUser?.id, hydratedSidebarUserId]);

  // 仅在当前账号完成 hydration 后写入对应 userId 的 localStorage
  useEffect(() => {
    if (!isAuthenticated || !sessionUser?.id || hydratedSidebarUserId !== sessionUser.id) {
      return;
    }
    writeLocalStorageSafe(getSidebarGroupsKey(sessionUser.id), JSON.stringify(openGroups));
  }, [isAuthenticated, sessionUser?.id, hydratedSidebarUserId, openGroups]);

  useEffect(() => {
    if (!isAuthenticated || !sessionUser?.id || hydratedSidebarUserId !== sessionUser.id) {
      return;
    }
    writeLocalStorageSafe(getSidebarCollapseKey(sessionUser.id), String(isCollapse));
  }, [isAuthenticated, sessionUser?.id, hydratedSidebarUserId, isCollapse]);

  // 动态售后待审核角标：仅在具备全站售后查看权限时请求 GET /api/after-sales?status=PENDING
  const fetchPendingAfterSales = useCallback(async () => {
    if (!canViewAllAfterSales) {
      afterSalesAbortRef.current?.abort();
      afterSalesReqSeqRef.current += 1;
      setPendingAfterSalesCount(0);
      return;
    }

    afterSalesAbortRef.current?.abort();
    const controller = new AbortController();
    afterSalesAbortRef.current = controller;
    const reqSeq = ++afterSalesReqSeqRef.current;

    try {
      const res = await fetch("/api/after-sales?status=PENDING", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (reqSeq !== afterSalesReqSeqRef.current || controller.signal.aborted) return;

      if (res.status === 401 || res.status === 403 || !res.ok) {
        setPendingAfterSalesCount(0);
        return;
      }

      const data = await res.json().catch(() => null);
      if (reqSeq !== afterSalesReqSeqRef.current || controller.signal.aborted) return;

      const rawPending = data?.counts?.PENDING;
      if (typeof rawPending === "number" && Number.isFinite(rawPending) && rawPending > 0) {
        setPendingAfterSalesCount(Math.floor(rawPending));
      } else {
        setPendingAfterSalesCount(0);
      }
    } catch {
      if (reqSeq !== afterSalesReqSeqRef.current || controller.signal.aborted) return;
      setPendingAfterSalesCount(0);
    }
  }, [canViewAllAfterSales]);

  // 权限就绪、账号变化或路由变化时刷新待处理售后数；无权或登出立即清零
  useEffect(() => {
    void fetchPendingAfterSales();
    return () => {
      afterSalesAbortRef.current?.abort();
    };
  }, [fetchPendingAfterSales, sessionUser?.id, pathname]);

  // 监听业务页面派发的 after-sales-updated 事件实时刷新角标
  useEffect(() => {
    const handleAfterSalesUpdated = () => {
      void fetchPendingAfterSales();
    };
    window.addEventListener("after-sales-updated", handleAfterSalesUpdated);
    return () => window.removeEventListener("after-sales-updated", handleAfterSalesUpdated);
  }, [fetchPendingAfterSales]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    const handler = () => setAiOpen(true);
    window.addEventListener("open-ai-assistant", handler);
    return () => window.removeEventListener("open-ai-assistant", handler);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const dynamicBadges = useMemo<Record<string, string | undefined>>(
    () => ({
      "after-sales":
        canViewAllAfterSales && pendingAfterSalesCount > 0
          ? pendingAfterSalesCount > 99
            ? "99+"
            : String(pendingAfterSalesCount)
          : undefined,
    }),
    [canViewAllAfterSales, pendingAfterSalesCount]
  );

  const breadcrumbNames =
    breadcrumbTrail.length > 0 ? breadcrumbTrail.map((item) => item.label) : ["电商工作台"];
  const pageTitle = breadcrumbNames[breadcrumbNames.length - 1];

  async function handleToggleTheme(e: React.MouseEvent) {
    const next = await toggleThemeWithRipple(e);
    setTheme(next);
  }

  async function handleLogout() {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;
    setAccountMenuOpen(false);
    sessionAbortRef.current?.abort();
    sessionReqSeqRef.current += 1;
    sessionInFlightRef.current = false;
    resetSessionFailClosed("unauthenticated");
    try {
      const res = await fetch("/api/auth/session", { method: "DELETE" });
      if (res.ok) {
        resetSessionFailClosed("unauthenticated");
        window.dispatchEvent(new CustomEvent("auth-session-changed"));
      }
    } catch {
      // ignore network error and redirect to login
    }
    router.replace("/login");
    router.refresh();
  }

  function toggleGroup(id: string) {
    if (isCollapse) {
      setIsCollapse(false);
      setOpenGroups((prev) => ({ ...prev, [id]: true }));
      return;
    }
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const displayName = sessionUser?.nickname || sessionUser?.username || "未登录";
  const avatarGlyph = displayName.slice(0, 1).toUpperCase();

  return (
    <div className="h-screen w-full overflow-hidden flex" style={{ backgroundColor: "var(--el-bg-color-page)" }}>
      {/* 左侧导航栏（210px 展开 / 64px 收起） */}
      <aside
        aria-label="后台主导航"
        className="hidden lg:flex flex-col h-full shrink-0 border-r overflow-hidden"
        style={{
          width: isCollapse ? "64px" : "210px",
          transition: "width 0.25s ease",
          backgroundColor: "var(--el-bg-color)",
          borderColor: "var(--el-border-color-light)",
        }}
      >
        <Link
          href="/admin"
          className="flex items-center gap-[10px] h-[60px] px-[18px] shrink-0 overflow-hidden"
        >
          <div className="w-[28px] h-[28px] rounded-lg bg-[#409eff] text-white flex items-center justify-center shrink-0 shadow-sm">
            <ShoppingBag className="w-4 h-4" />
          </div>
          {!isCollapse && (
            <span
              className="text-[16px] font-semibold whitespace-nowrap truncate"
              style={{ color: "var(--el-text-color-primary)" }}
            >
              优选商城 ERP
            </span>
          )}
        </Link>

        <nav className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-1">
          {visibleMenuTree.map((item) => (
            <SideMenuNode
              key={item.id}
              item={item}
              pathname={pathname}
              isCollapse={isCollapse}
              openGroups={openGroups}
              dynamicBadges={dynamicBadges}
              onToggleGroup={toggleGroup}
            />
          ))}
        </nav>
      </aside>

      {/* 右侧主体容器 */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        <header
          className="flex items-center justify-between h-[60px] shrink-0 px-4"
          style={{ backgroundColor: "var(--el-bg-color)" }}
        >
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              title="打开导航菜单"
              aria-label="打开导航菜单"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded hover:text-[#409eff] transition-colors"
              style={{ color: "var(--el-text-color-regular)" }}
            >
              <MenuIconGlyph className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              title={isCollapse ? "展开菜单" : "收起菜单"}
              aria-label={isCollapse ? "展开侧边菜单" : "收起侧边菜单"}
              onClick={() => setIsCollapse((c) => !c)}
              className="hidden lg:inline-flex p-1 rounded hover:text-[#409eff] transition-colors"
              style={{ color: "var(--el-text-color-regular)" }}
            >
              {isCollapse ? (
                <PanelLeftOpen className="w-[18px] h-[18px]" />
              ) : (
                <PanelLeftClose className="w-[18px] h-[18px]" />
              )}
            </button>

            <ol className="flex items-center gap-2 text-[14px] truncate">
              {breadcrumbNames.map((name, idx) => {
                const isLast = idx === breadcrumbNames.length - 1;
                return (
                  <li key={`${name}-${idx}`} className="flex items-center gap-2">
                    {idx > 0 && <span style={{ color: "var(--el-text-color-secondary)" }}>/</span>}
                    <span
                      className={isLast ? "font-medium" : ""}
                      style={{
                        color: isLast
                          ? "var(--el-text-color-primary)"
                          : "var(--el-text-color-secondary)",
                      }}
                    >
                      {name}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setAiOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition-colors"
              style={{
                backgroundColor: "var(--el-color-primary-light-9)",
                color: "var(--el-color-primary)",
              }}
            >
              <Bot className="w-4 h-4" />
              <span>AI 助手</span>
            </button>

            <button
              type="button"
              title="切换主题"
              aria-label="切换主题"
              onClick={handleToggleTheme}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg hover:text-[#409eff] transition-colors"
              style={{ color: "var(--el-text-color-regular)" }}
            >
              {theme === "dark" ? <Moon className="w-[18px] h-[18px]" /> : <Sun className="w-[18px] h-[18px]" />}
            </button>

            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                aria-label="账号菜单"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((o) => !o)}
                className="flex items-center gap-2 text-[12px] outline-none"
                style={{ color: "var(--el-text-color-regular)" }}
              >
                <div className="w-[30px] h-[30px] rounded-full bg-[#409eff] text-white text-xs font-semibold flex items-center justify-center">
                  {avatarGlyph}
                </div>
                <span className="hidden sm:inline">{displayName}</span>
                {sessionUser?.role && (
                  <span
                    className="hidden md:inline text-[10px] px-1.5 py-0.5 rounded font-mono"
                    style={{
                      backgroundColor: "var(--el-fill-color-light)",
                      color: "var(--el-text-color-secondary)",
                    }}
                  >
                    {sessionUser.role}
                  </span>
                )}
                <span style={{ color: "var(--el-text-color-secondary)" }}>⌄</span>
              </button>

              {accountMenuOpen && (
                <div
                  className="absolute right-0 mt-2 w-44 rounded-lg border shadow-lg py-1 z-40 text-xs"
                  style={{
                    backgroundColor: "var(--el-bg-color)",
                    borderColor: "var(--el-border-color-light)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      router.push("/admin");
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-blue-50/70 dark:hover:bg-white/5 hover:text-[#409eff]"
                  >
                    返回电商工作台
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      router.push("/store");
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-blue-50/70 dark:hover:bg-white/5 hover:text-[#409eff]"
                  >
                    访问 C 端买家商城
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setAiOpen(true);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-blue-50/70 dark:hover:bg-white/5 hover:text-[#409eff]"
                  >
                    打开 AI 智能助手
                  </button>
                  <div className="my-1 border-t" style={{ borderColor: "var(--el-border-color-light)" }} />
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full text-left px-3.5 py-2 text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>退出登录</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <TagsBar
          userId={sessionUser?.id ?? null}
          sessionReady={isAuthenticated}
          allowedPaths={accessibleAdminPaths}
        />

        <main
          className="flex-1 min-h-0 p-4 overflow-auto"
          style={{ backgroundColor: "var(--el-bg-color-page)" }}
        >
          {children}
        </main>
      </div>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="后台导航菜单"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            className="relative z-10 w-[240px] max-w-[82vw] h-full flex flex-col border-r shadow-xl"
            style={{
              backgroundColor: "var(--el-bg-color)",
              borderColor: "var(--el-border-color-light)",
            }}
          >
            <div
              className="flex items-center justify-between h-[60px] px-4 border-b shrink-0"
              style={{ borderColor: "var(--el-border-color-light)" }}
            >
              <Link
                href="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5"
              >
                <div className="w-[28px] h-[28px] rounded-lg bg-[#409eff] text-white flex items-center justify-center shrink-0 shadow-sm">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <span
                  className="text-[15px] font-semibold whitespace-nowrap"
                  style={{ color: "var(--el-text-color-primary)" }}
                >
                  优选商城 ERP
                </span>
              </Link>
              <button
                type="button"
                aria-label="关闭导航菜单"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                style={{ color: "var(--el-text-color-regular)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-1">
              {visibleMenuTree.map((item) => (
                <SideMenuNode
                  key={`mobile-${item.id}`}
                  item={item}
                  pathname={pathname}
                  isCollapse={false}
                  openGroups={openGroups}
                  dynamicBadges={dynamicBadges}
                  onToggleGroup={toggleGroup}
                />
              ))}
            </nav>
          </aside>
        </div>
      )}

      <AiAssistantDrawer open={aiOpen} onClose={() => setAiOpen(false)} pageContext={pageTitle} />
    </div>
  );
}

function SideMenuNode({
  item,
  pathname,
  isCollapse,
  openGroups,
  dynamicBadges,
  onToggleGroup,
  depth = 0,
}: {
  item: AdminMenuItem;
  pathname: string;
  isCollapse: boolean;
  openGroups: Record<string, boolean>;
  dynamicBadges: Record<string, string | undefined>;
  onToggleGroup: (id: string) => void;
  depth?: number;
}) {
  const hasChildren = Boolean(item.children && item.children.length > 0);
  const isOpen = Boolean(openGroups[item.id]);
  const isActive = item.href ? pathname === item.href : false;
  const hasActiveChild = hasChildren && item.children!.some((c) => c.href === pathname);
  const badgeText = dynamicBadges[item.id] ?? item.badge;

  const paddingLeft = isCollapse ? "22px" : `${20 + depth * 20}px`;

  if (hasChildren) {
    return (
      <div>
        <button
          type="button"
          title={isCollapse ? item.label : undefined}
          aria-expanded={!isCollapse ? isOpen : undefined}
          onClick={() => onToggleGroup(item.id)}
          className="w-full flex items-center justify-between h-[48px] pr-4 text-[14px] transition-colors hover:bg-blue-50/50 dark:hover:bg-white/5"
          style={{
            paddingLeft,
            color: hasActiveChild ? "var(--el-color-primary)" : "var(--el-text-color-primary)",
          }}
        >
          <span className="flex items-center gap-[10px] min-w-0">
            <MenuIcon name={item.icon} />
            {!isCollapse && <span className="truncate">{item.label}</span>}
          </span>
          {!isCollapse && (
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                isOpen ? "rotate-180" : ""
              }`}
              style={{ color: "var(--el-text-color-secondary)" }}
            />
          )}
        </button>

        {!isCollapse && isOpen && (
          <div>
            {item.children!.map((child) => (
              <SideMenuNode
                key={child.id}
                item={child}
                pathname={pathname}
                isCollapse={isCollapse}
                openGroups={openGroups}
                dynamicBadges={dynamicBadges}
                onToggleGroup={onToggleGroup}
                depth={depth + 1}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <Link
      href={item.href || "/admin"}
      title={isCollapse ? item.label : undefined}
      className="flex items-center justify-between h-[46px] pr-4 text-[14px] transition-colors hover:bg-blue-50/50 dark:hover:bg-white/5"
      style={{
        paddingLeft,
        color: isActive ? "var(--el-color-primary)" : "var(--el-text-color-primary)",
        backgroundColor: isActive ? "var(--el-color-primary-light-9)" : "transparent",
        fontWeight: isActive ? 500 : 400,
      }}
    >
      <span className="flex items-center gap-[10px] min-w-0">
        <MenuIcon name={item.icon} />
        {!isCollapse && <span className="truncate">{item.label}</span>}
      </span>
      {!isCollapse && badgeText && (
        <span
          aria-label={`${item.label}待处理 ${badgeText} 条`}
          className="ml-2 min-w-[18px] text-center px-[5px] text-[10px] leading-[16px] rounded-[8px] bg-[#f56c6c] text-white font-medium"
        >
          {badgeText}
        </span>
      )}
    </Link>
  );
}
