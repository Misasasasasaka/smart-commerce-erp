export interface AdminMenuItem {
  id: string;
  label: string;
  href?: string;
  icon:
    | "dashboard"
    | "catalog"
    | "category"
    | "brand"
    | "product"
    | "procurement"
    | "supplier"
    | "purchase"
    | "warehouse"
    | "stock"
    | "shipment"
    | "ledger"
    | "trade"
    | "member"
    | "order"
    | "aftersale"
    | "review"
    | "content"
    | "finance"
    | "system"
    | "user"
    | "role"
    | "menu"
    | "settings"
    | "store";
  badge?: string;
  requiredPermissions?: string[];
  children?: AdminMenuItem[];
}

/**
 * 与 GET /api/after-sales 中 canViewAllAfterSales 保持一致的全站售后查看权限集合。
 * 仅用于前端导航展示与按需拉取全站 PENDING 汇总，绝不作为安全边界。
 */
export const AFTER_SALES_VIEW_PERMISSIONS: string[] = ["trade:aftersale", "trade:order"];

const VALID_PERMISSION_PATTERN = /^[a-z0-9_.-]+:[a-z0-9_*.-]+$/i;

/**
 * 左侧导航栏完整菜单树
 * 各叶子节点的 requiredPermissions 严格对齐对应后端 API 路由的实际 RBAC 校验与 src/lib/auth.ts 的 wildcard/any-match 规则。
 */
export const ADMIN_MENU_TREE: AdminMenuItem[] = [
  {
    id: "dashboard",
    label: "电商工作台",
    href: "/admin",
    icon: "dashboard",
    requiredPermissions: ["dashboard:view", "finance:read"],
  },
  {
    id: "catalog-group",
    label: "商品中心",
    icon: "catalog",
    children: [
      {
        id: "categories",
        label: "商品分类",
        href: "/admin/categories",
        icon: "category",
        requiredPermissions: ["catalog:read", "catalog:write"],
      },
      {
        id: "brands",
        label: "品牌管理",
        href: "/admin/brands",
        icon: "brand",
        requiredPermissions: ["catalog:read", "catalog:write"],
      },
      {
        id: "products",
        label: "商品管理",
        href: "/admin/products",
        icon: "product",
        requiredPermissions: ["catalog:read", "catalog:write"],
      },
    ],
  },
  {
    id: "procurement-group",
    label: "采购中心",
    icon: "procurement",
    children: [
      {
        id: "suppliers",
        label: "供应商",
        href: "/admin/suppliers",
        icon: "supplier",
        requiredPermissions: [
          "procurement:supplier",
          "procurement:receive",
          "procurement:read",
          "warehouse:inventory",
        ],
      },
      {
        id: "procurement",
        label: "采购订单",
        href: "/admin/procurement",
        icon: "purchase",
        requiredPermissions: ["procurement:read", "procurement:receive", "warehouse:inventory"],
      },
    ],
  },
  {
    id: "warehouse-group",
    label: "仓储中心",
    icon: "warehouse",
    children: [
      {
        id: "inventory",
        label: "库存管理",
        href: "/admin/inventory",
        icon: "stock",
        requiredPermissions: ["warehouse:inventory"],
      },
      {
        id: "shipments",
        label: "发货管理",
        href: "/admin/shipments",
        icon: "shipment",
        requiredPermissions: ["warehouse:shipment"],
      },
      {
        id: "stock-ledger",
        label: "库存流水",
        href: "/admin/stock-ledger",
        icon: "ledger",
        requiredPermissions: ["warehouse:ledger"],
      },
    ],
  },
  {
    id: "trade-group",
    label: "交易中心",
    icon: "trade",
    children: [
      {
        id: "members",
        label: "会员管理",
        href: "/admin/members",
        icon: "member",
        requiredPermissions: ["trade:member"],
      },
      {
        id: "orders",
        label: "订单管理",
        href: "/admin/orders",
        icon: "order",
        requiredPermissions: ["trade:order", "warehouse:shipment", "trade:aftersale", "trade:member"],
      },
      {
        id: "after-sales",
        label: "售后管理",
        href: "/admin/after-sales",
        icon: "aftersale",
        requiredPermissions: AFTER_SALES_VIEW_PERMISSIONS,
      },
      {
        id: "reviews",
        label: "交易评价",
        href: "/admin/reviews",
        icon: "review",
        requiredPermissions: ["trade:review"],
      },
    ],
  },
  {
    id: "content-group",
    label: "内容中心",
    icon: "content",
    children: [
      {
        id: "marketing",
        label: "内容运营",
        href: "/admin/marketing",
        icon: "content",
        requiredPermissions: ["content:read", "content:write"],
      },
    ],
  },
  {
    id: "finance-group",
    label: "财务中心",
    icon: "finance",
    children: [
      {
        id: "finance",
        label: "交易流水",
        href: "/admin/finance",
        icon: "finance",
        requiredPermissions: ["finance:read"],
      },
    ],
  },
  {
    id: "system-group",
    label: "系统管理",
    icon: "system",
    children: [
      {
        id: "sys-users",
        label: "用户管理",
        href: "/admin/system/users",
        icon: "user",
        requiredPermissions: ["system:user"],
      },
      {
        id: "sys-roles",
        label: "角色管理",
        href: "/admin/system/roles",
        icon: "role",
        requiredPermissions: ["system:role"],
      },
      {
        id: "sys-menus",
        label: "菜单管理",
        href: "/admin/system/menus",
        icon: "menu",
        requiredPermissions: ["system:menu"],
      },
      {
        id: "sys-settings",
        label: "系统与 AI 配置",
        href: "/admin/settings",
        icon: "settings",
        requiredPermissions: ["system:settings"],
      },
    ],
  },
  {
    id: "storefront",
    label: "C 端买家商城",
    href: "/store",
    icon: "store",
  },
];

export function isValidAdminPath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value !== "/admin" && !value.startsWith("/admin/")) return false;
  if (value.includes("//") || value.includes("\\") || value.includes("..")) return false;
  if (/[?#\s]/.test(value)) return false;
  return true;
}

export function normalizeGrantedPermissions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || !VALID_PERMISSION_PATTERN.test(trimmed)) continue;
    unique.add(trimmed);
  }
  return Array.from(unique);
}

/**
 * 与 src/lib/auth.ts 的 hasAnyRequiredPermission 保持一致的客户端只读匹配逻辑：
 * - 仅用于导航菜单显示过滤，不构成服务端授权边界
 * - 未加载/非法权限数组默认 fail-closed
 */
export function hasAnyMenuPermission(
  granted: string[] | null | undefined,
  required?: string[]
): boolean {
  if (!Array.isArray(granted)) return false;
  if (!required || required.length === 0) return true;

  const cleanGranted = normalizeGrantedPermissions(granted);
  if (cleanGranted.length === 0) return false;
  if (cleanGranted.includes("all:*")) return true;

  for (const reqPerm of required) {
    if (cleanGranted.includes(reqPerm)) return true;
    const colonIdx = reqPerm.indexOf(":");
    if (colonIdx > 0) {
      const modulePrefix = reqPerm.slice(0, colonIdx);
      if (cleanGranted.includes(`${modulePrefix}:*`)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 按会话真实权限过滤菜单树：
 * - 未认证/未加载会话时 fail-closed 返回空数组
 * - 叶子节点无权则隐藏；分组下无任何可见叶子则隐藏整个分组
 */
export function filterMenuTreeByPermissions(
  menus: AdminMenuItem[],
  granted: string[] | null | undefined,
  isAuthenticated: boolean
): AdminMenuItem[] {
  if (!isAuthenticated || !Array.isArray(granted)) return [];

  const result: AdminMenuItem[] = [];
  for (const item of menus) {
    if (item.children && item.children.length > 0) {
      const visibleChildren = filterMenuTreeByPermissions(item.children, granted, isAuthenticated);
      if (visibleChildren.length > 0) {
        result.push({
          ...item,
          children: visibleChildren,
        });
      }
    } else if (hasAnyMenuPermission(granted, item.requiredPermissions)) {
      result.push(item);
    }
  }
  return result;
}

export function collectAdminMenuGroupIds(menus: AdminMenuItem[] = ADMIN_MENU_TREE): string[] {
  const ids: string[] = [];
  for (const item of menus) {
    if (item.children?.length) {
      ids.push(item.id);
      ids.push(...collectAdminMenuGroupIds(item.children));
    }
  }
  return ids;
}

export function collectAccessibleAdminPaths(menus: AdminMenuItem[]): string[] {
  const paths: string[] = [];
  const walk = (list: AdminMenuItem[]) => {
    for (const item of list) {
      if (item.children?.length) {
        walk(item.children);
      } else if (item.href && isValidAdminPath(item.href)) {
        paths.push(item.href);
      }
    }
  };
  walk(menus);
  return Array.from(new Set(paths));
}

export function findMenuTrailByPath(
  menus: AdminMenuItem[],
  pathname: string,
  trail: AdminMenuItem[] = []
): AdminMenuItem[] {
  for (const item of menus) {
    const nextTrail = [...trail, item];
    if (item.href && item.href === pathname) {
      return nextTrail;
    }
    if (item.children?.length) {
      const found = findMenuTrailByPath(item.children, pathname, nextTrail);
      if (found.length > 0) return found;
    }
  }
  return [];
}

export function findMenuTitleByPath(pathname: string): string {
  const trail = findMenuTrailByPath(ADMIN_MENU_TREE, pathname);
  if (trail.length > 0) return trail[trail.length - 1].label;
  return "电商工作台";
}
