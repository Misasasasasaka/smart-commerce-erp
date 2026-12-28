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
  children?: AdminMenuItem[];
}

/**
 * 左侧导航栏完整菜单树（对齐参考项目全部分栏条目，内容与后端全部为本项目原创实现）
 */
export const ADMIN_MENU_TREE: AdminMenuItem[] = [
  {
    id: "dashboard",
    label: "电商工作台",
    href: "/admin",
    icon: "dashboard",
  },
  {
    id: "catalog-group",
    label: "商品中心",
    icon: "catalog",
    children: [
      { id: "categories", label: "商品分类", href: "/admin/categories", icon: "category" },
      { id: "brands", label: "品牌管理", href: "/admin/brands", icon: "brand" },
      { id: "products", label: "商品管理", href: "/admin/products", icon: "product" },
    ],
  },
  {
    id: "procurement-group",
    label: "采购中心",
    icon: "procurement",
    children: [
      { id: "suppliers", label: "供应商", href: "/admin/suppliers", icon: "supplier" },
      { id: "procurement", label: "采购订单", href: "/admin/procurement", icon: "purchase" },
    ],
  },
  {
    id: "warehouse-group",
    label: "仓储中心",
    icon: "warehouse",
    children: [
      { id: "inventory", label: "库存管理", href: "/admin/inventory", icon: "stock" },
      { id: "shipments", label: "发货管理", href: "/admin/shipments", icon: "shipment" },
      { id: "stock-ledger", label: "库存流水", href: "/admin/stock-ledger", icon: "ledger" },
    ],
  },
  {
    id: "trade-group",
    label: "交易中心",
    icon: "trade",
    children: [
      { id: "members", label: "会员管理", href: "/admin/members", icon: "member" },
      { id: "orders", label: "订单管理", href: "/admin/orders", icon: "order" },
      { id: "after-sales", label: "售后管理", href: "/admin/after-sales", icon: "aftersale", badge: "2" },
      { id: "reviews", label: "交易评价", href: "/admin/reviews", icon: "review" },
    ],
  },
  {
    id: "content-group",
    label: "内容中心",
    icon: "content",
    children: [
      { id: "marketing", label: "内容运营", href: "/admin/marketing", icon: "content" },
    ],
  },
  {
    id: "finance-group",
    label: "财务中心",
    icon: "finance",
    children: [
      { id: "finance", label: "交易流水", href: "/admin/finance", icon: "finance" },
    ],
  },
  {
    id: "system-group",
    label: "系统管理",
    icon: "system",
    children: [
      { id: "sys-users", label: "用户管理", href: "/admin/system/users", icon: "user" },
      { id: "sys-roles", label: "角色管理", href: "/admin/system/roles", icon: "role" },
      { id: "sys-menus", label: "菜单管理", href: "/admin/system/menus", icon: "menu" },
      { id: "sys-settings", label: "系统与 AI 配置", href: "/admin/settings", icon: "settings" },
    ],
  },
  {
    id: "storefront",
    label: "C 端买家商城",
    href: "/store",
    icon: "store",
  },
];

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
