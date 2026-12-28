import { randomBytes } from "crypto";
import { prisma } from "./prisma";
import { formatCurrency } from "./format";
import { hasAnyRequiredPermission, signPayloadToken } from "@/app/api/system/_lib/auth";

export interface LowStockProductItem {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  stock: number;
  safetyStock: number;
  suggestedRestock: number;
  costPrice: number;
  price: number;
  unit: string;
  warehouse: string;
}

export interface SupplierSummary {
  id: string;
  name: string;
  category: string;
  rating: number;
  onTimeRate: number;
}

export interface BusinessSnapshot {
  authorizedModules: string[];
  totalOrders?: number;
  totalSales?: number;
  pendingShipOrders?: number;
  pendingAuditOrders?: number;
  lowStockProducts: LowStockProductItem[];
  pendingAfterSales: Array<{
    refundNo: string;
    productName: string;
    refundAmount: number;
    reason: string;
  }>;
  totalRefundAmount?: number;
  budgetSummary: Array<{
    subject: string;
    budgetAmt: number;
    actualAmt: number;
    variancePct: number;
  }>;
  topProducts: Array<{
    id: string;
    skuCode: string;
    name: string;
    category: string;
    price: number;
    totalSales: number;
    stock: number;
    imageEmoji: string;
    description: string;
  }>;
  suppliers: SupplierSummary[];
  purchaseSummary?: {
    totalCount: number;
    pendingAuditCount: number;
    totalAmount: number;
  };
  systemSummary?: {
    totalUsers: number;
    activeUsers: number;
    roleCount: number;
  };
}

export interface AiMetricCard {
  label: string;
  value: string;
  hint?: string;
  tone?: "primary" | "warning" | "danger" | "success";
}

export interface PurchaseOrderDraftItem {
  skuCode: string;
  productName: string;
  category: string;
  warehouse: string;
  currentStock: number;
  safetyStock: number;
  quantity: number;
  unit: string;
  unitCost: number;
  estimatedAmount: number;
  supplierId: string;
  supplierName: string;
  expectedDate: string;
}

export interface SignedPurchaseDraftPayload {
  actionId: string;
  type: "CREATE_PURCHASE_ORDERS";
  issuedByUserId: string;
  issuedByUsername: string;
  exp: number;
  items: Array<{
    skuCode: string;
    supplierId: string;
    maxQuantity: number;
    quantity: number;
    expectedDate: string;
  }>;
}

export interface AiPendingAction {
  actionId: string;
  draftToken: string;
  issuedByUsername: string;
  expiresAt: string;
  type: "CREATE_PURCHASE_ORDERS";
  title: string;
  summary: string;
  totalQuantity: number;
  totalAmount: number;
  items: PurchaseOrderDraftItem[];
}

export interface AiReplyPayload {
  answer: string;
  cards?: AiMetricCard[];
  pendingAction?: AiPendingAction;
}

export interface ChatPermissionRequirement {
  moduleLabel: string;
  requiredPermissions: string[];
}

const DRAFT_TTL_MS = 30 * 60 * 1000; // 30 minutes

/**
 * 严格校验金额精度（精确到分，最多两位小数），拒绝 <= 0、非有限值或小数分（如 10.123），绝不静默四舍五入。
 */
export function parseExactCents(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const text = String(value);
  if (/e/i.test(text)) return null;
  const dotIdx = text.indexOf(".");
  if (dotIdx !== -1 && text.length - dotIdx - 1 > 2) {
    return null;
  }
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  if (Math.abs(cents / 100 - value) > 1e-9) return null;
  return cents;
}


export function getQuickPromptsByPageContext(pageContext: string): string[] {
  const ctx = (pageContext || "").toLowerCase();

  if (ctx.includes("库存") || ctx.includes("仓储") || ctx.includes("采购") || ctx.includes("供应商") || ctx.includes("流水")) {
    return [
      "帮我把低库存商品生成一张采购补货单",
      "哪些商品低于安全库存，给出补货建议",
      "当前采购订单待审批和总额情况如何？",
      "分析各仓库缺货风险并给出优先级",
    ];
  }

  if (ctx.includes("售后") || ctx.includes("退款") || ctx.includes("评价")) {
    return [
      "帮我查看待审核的售后退款订单",
      "售后退款主要原因分布和改进建议",
      "当前累计售后退款金额是多少？",
      "帮我把低库存商品生成一张采购补货单",
    ];
  }

  if (ctx.includes("订单") || ctx.includes("发货") || ctx.includes("会员")) {
    return [
      "当前有多少待发货和待审核订单？",
      "汇报今日销售订单总额与履约状态",
      "帮我查看待审核的售后退款订单",
      "帮我把低库存商品生成一张采购补货单",
    ];
  }

  if (ctx.includes("商品") || ctx.includes("分类") || ctx.includes("品牌") || ctx.includes("内容")) {
    return [
      "为热销商品生成一组高转化卖点文案",
      "当前销量排名前五的商品有哪些？",
      "哪些商品低于安全库存，给出补货建议",
      "帮我把低库存商品生成一张采购补货单",
    ];
  }

  if (ctx.includes("财务") || ctx.includes("预算") || ctx.includes("交易流水")) {
    return [
      "分析本月财务预算执行与毛利情况",
      "本月净利润与预算偏差是多少？",
      "汇总当前销售总额、采购总额与售后退款",
      "帮我把低库存商品生成一张采购补货单",
    ];
  }

  if (ctx.includes("用户") || ctx.includes("角色") || ctx.includes("菜单") || ctx.includes("配置") || ctx.includes("系统")) {
    return [
      "查看当前系统用户数量与 RBAC 角色概览",
      "帮我把低库存商品生成一张采购补货单",
      "汇报今日平台核心经营数据摘要",
      "哪些商品低于安全库存，给出补货建议",
    ];
  }

  return [
    "帮我把低库存商品生成一张采购补货单",
    "哪些商品低于安全库存，给出补货建议",
    "帮我查看待审核的售后退款订单",
    "分析本月财务预算执行与毛利情况",
  ];
}

export function detectRestockActionIntent(question: string): boolean {
  const q = question.toLowerCase();
  const hasRestockSubject =
    q.includes("补货") ||
    q.includes("采购单") ||
    q.includes("采购订单") ||
    q.includes("低库存");
  const hasActionVerb =
    q.includes("生成") ||
    q.includes("创建") ||
    q.includes("新建") ||
    q.includes("下单") ||
    q.includes("草稿") ||
    q.includes("一键") ||
    q.includes("发起");
  return hasRestockSubject && hasActionVerb;
}

/**
 * 按提问意图识别所需业务模块权限，用于 POST /api/ai/chat 的按模块 RBAC 鉴权：
 * 避免低权限账号通过 AI 对话读取财务、采购、仓储或系统管理数据。
 */
export function detectRequiredChatPermissions(question: string): ChatPermissionRequirement {
  const q = question.toLowerCase();

  if (detectRestockActionIntent(question)) {
    return {
      moduleLabel: "AI 采购补货草稿生成",
      requiredPermissions: ["ai:action", "procurement:order"],
    };
  }

  if (
    q.includes("财务") ||
    q.includes("毛利") ||
    q.includes("营收") ||
    q.includes("预算") ||
    q.includes("利润") ||
    q.includes("对账") ||
    q.includes("核销") ||
    q.includes("资金") ||
    q.includes("成本")
  ) {
    return {
      moduleLabel: "财务与预算分析",
      requiredPermissions: ["finance:view", "finance:reconcile"],
    };
  }

  if (q.includes("用户") || q.includes("角色") || q.includes("权限") || q.includes("rbac")) {
    return {
      moduleLabel: "系统与 RBAC 管理",
      requiredPermissions: ["system:user", "system:role", "system:settings"],
    };
  }

  if (q.includes("采购") || q.includes("供应商")) {
    return {
      moduleLabel: "采购与供应商中心",
      requiredPermissions: ["procurement:order", "procurement:supplier", "procurement:receive"],
    };
  }

  if (q.includes("库存") || q.includes("补货") || q.includes("缺货") || q.includes("预警") || q.includes("仓库")) {
    return {
      moduleLabel: "仓储与库存预警",
      requiredPermissions: ["warehouse:stock", "warehouse:ledger", "procurement:order", "ai:action"],
    };
  }

  if (q.includes("售后") || q.includes("退款") || q.includes("退货")) {
    return {
      moduleLabel: "交易售后与退款",
      requiredPermissions: ["trade:aftersale", "trade:order"],
    };
  }

  if (q.includes("订单") || q.includes("发货") || q.includes("履约")) {
    return {
      moduleLabel: "交易订单与履约",
      requiredPermissions: ["trade:order", "warehouse:shipment"],
    };
  }

  if (q.includes("文案") || q.includes("卖点") || q.includes("标题")) {
    return {
      moduleLabel: "商品内容与营销文案",
      requiredPermissions: ["catalog:product", "content:*"],
    };
  }

  if (q.includes("推荐") || q.includes("导购") || q.includes("买什么") || q.includes("好物") || q.includes("热销") || q.includes("商品")) {
    return {
      moduleLabel: "商品中心分析",
      requiredPermissions: ["catalog:product", "trade:order"],
    };
  }

  return {
    moduleLabel: "授权模块经营概览",
    requiredPermissions: [],
  };
}

/**
 * 按当前登录用户的 RBAC 权限裁剪数据库查询快照：
 * 未授权模块的数据绝不从数据库加载，也绝不注入 LLM 上下文，杜绝越权或提示词注入泄密。
 */
export async function collectScopedBusinessSnapshot(
  permissions: string[]
): Promise<BusinessSnapshot> {
  const canTradeOrder = hasAnyRequiredPermission(permissions, ["trade:order", "warehouse:shipment", "finance:view"]);
  const canAfterSale = hasAnyRequiredPermission(permissions, ["trade:aftersale", "trade:order"]);
  const canFinance = hasAnyRequiredPermission(permissions, ["finance:view", "finance:reconcile"]);
  const canProcurement = hasAnyRequiredPermission(permissions, [
    "procurement:order",
    "procurement:supplier",
    "procurement:receive",
    "ai:action",
  ]);
  const canWarehouse = hasAnyRequiredPermission(permissions, [
    "warehouse:stock",
    "warehouse:ledger",
    "procurement:order",
    "ai:action",
  ]);
  const canCatalog = hasAnyRequiredPermission(permissions, [
    "catalog:product",
    "trade:order",
    "content:*",
  ]);
  const canSystem = hasAnyRequiredPermission(permissions, [
    "system:user",
    "system:role",
    "system:settings",
  ]);

  const authorizedModules: string[] = [];
  if (canTradeOrder) authorizedModules.push("trade:order");
  if (canAfterSale) authorizedModules.push("trade:aftersale");
  if (canFinance) authorizedModules.push("finance");
  if (canProcurement) authorizedModules.push("procurement");
  if (canWarehouse) authorizedModules.push("warehouse");
  if (canCatalog) authorizedModules.push("catalog");
  if (canSystem) authorizedModules.push("system");

  const [orders, products, afterSales, budgets, suppliers, purchaseOrders, users, roleCount] =
    await Promise.all([
      canTradeOrder
        ? prisma.order.findMany({ select: { totalAmount: true, status: true } })
        : Promise.resolve([]),
      canWarehouse || canCatalog
        ? prisma.product.findMany({
            orderBy: { totalSales: "desc" },
            select: {
              id: true,
              skuCode: true,
              name: true,
              category: true,
              price: true,
              costPrice: true,
              stock: true,
              safetyStock: true,
              unit: true,
              warehouse: true,
              status: true,
              totalSales: true,
              imageEmoji: true,
              description: true,
            },
          })
        : Promise.resolve([]),
      canAfterSale
        ? prisma.afterSale.findMany({
            orderBy: { createdAt: "desc" },
            select: { refundNo: true, productName: true, refundAmount: true, reason: true, status: true },
          })
        : Promise.resolve([]),
      canFinance
        ? prisma.budgetItem.findMany({
            select: { subject: true, budgetAmt: true, actualAmt: true },
          })
        : Promise.resolve([]),
      canProcurement
        ? prisma.supplier.findMany({
            orderBy: { rating: "desc" },
            select: { id: true, name: true, category: true, rating: true, onTimeRate: true },
          })
        : Promise.resolve([]),
      canProcurement
        ? prisma.purchaseOrder.findMany({ select: { amount: true, status: true } })
        : Promise.resolve([]),
      canSystem
        ? prisma.user.findMany({ select: { status: true } })
        : Promise.resolve([]),
      canSystem ? prisma.role.count() : Promise.resolve(0),
    ]);

  const lowStockProducts: LowStockProductItem[] = canWarehouse
    ? products
        .filter((p) => p.stock < p.safetyStock)
        .sort((a, b) => a.stock / Math.max(a.safetyStock, 1) - b.stock / Math.max(b.safetyStock, 1))
        .map((p) => ({
          id: p.id,
          skuCode: p.skuCode,
          name: p.name,
          category: p.category,
          stock: p.stock,
          safetyStock: p.safetyStock,
          suggestedRestock: Math.max(p.safetyStock * 2 - p.stock, 100),
          costPrice: p.costPrice,
          price: p.price,
          unit: p.unit || "件",
          warehouse: p.warehouse,
        }))
    : [];

  const pendingAfterSales = canAfterSale
    ? afterSales
        .filter((a) => a.status === "PENDING")
        .map((a) => ({
          refundNo: a.refundNo,
          productName: a.productName,
          refundAmount: a.refundAmount,
          reason: a.reason,
        }))
    : [];

  const budgetSummary = canFinance
    ? budgets.map((b) => ({
        subject: b.subject,
        budgetAmt: b.budgetAmt,
        actualAmt: b.actualAmt,
        variancePct:
          b.budgetAmt > 0
            ? Number((((b.actualAmt - b.budgetAmt) / b.budgetAmt) * 100).toFixed(2))
            : 0,
      }))
    : [];

  return {
    authorizedModules,
    totalOrders: canTradeOrder ? orders.length : undefined,
    totalSales: canTradeOrder ? orders.reduce((sum, o) => sum + o.totalAmount, 0) : undefined,
    pendingShipOrders: canTradeOrder
      ? orders.filter((o) => o.status === "PENDING_SHIP").length
      : undefined,
    pendingAuditOrders: canTradeOrder
      ? orders.filter((o) => o.status === "PENDING_AUDIT").length
      : undefined,
    lowStockProducts,
    pendingAfterSales,
    totalRefundAmount: canAfterSale
      ? afterSales.reduce((sum, a) => sum + a.refundAmount, 0)
      : undefined,
    budgetSummary,
    topProducts: canCatalog
      ? products
          .filter((p) => p.status === "ON_SALE" && p.stock > 0)
          .slice(0, 5)
          .map((p) => ({
          id: p.id,
          skuCode: p.skuCode,
          name: p.name,
          category: p.category,
          price: p.price,
          totalSales: p.totalSales,
          stock: p.stock,
          imageEmoji: p.imageEmoji,
          description: p.description,
        }))
      : [],
    suppliers: canProcurement ? suppliers : [],
    purchaseSummary: canProcurement
      ? {
          totalCount: purchaseOrders.length,
          pendingAuditCount: purchaseOrders.filter((po) => po.status === "PENDING_AUDIT").length,
          totalAmount: purchaseOrders.reduce((sum, po) => sum + po.amount, 0),
        }
      : undefined,
    systemSummary: canSystem
      ? {
          totalUsers: users.length,
          activeUsers: users.filter((u) => u.status === "ACTIVE").length,
          roleCount,
        }
      : undefined,
  };
}

function matchSupplierForCategory(
  category: string,
  suppliers: SupplierSummary[]
): SupplierSummary | undefined {
  if (suppliers.length === 0) return undefined;
  const cat = category.toLowerCase();

  if (cat.includes("数码") || cat.includes("电子") || cat.includes("耳机") || cat.includes("键盘")) {
    return suppliers.find((s) => s.category.includes("电子")) || suppliers[0];
  }
  if (cat.includes("鞋") || cat.includes("运动")) {
    return suppliers.find((s) => s.category.includes("鞋")) || suppliers[0];
  }
  if (cat.includes("男装") || cat.includes("女装") || cat.includes("服饰")) {
    return suppliers.find((s) => s.category.includes("成衣") || s.category.includes("面料")) || suppliers[0];
  }
  if (cat.includes("箱包") || cat.includes("配饰") || cat.includes("包装")) {
    return suppliers.find((s) => s.category.includes("包装")) || suppliers[0];
  }
  return suppliers[0];
}

function getExpectedDeliveryDate(daysAhead = 7): string {
  const date = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

/**
 * 生成服务端签名采购草稿：
 * - 强绑定发起用户（issuedByUserId / issuedByUsername）与 30 分钟有效期（exp）
 * - 确认写入接口 /api/ai/action 将验证草稿发起人与当前登录会话为同一用户，防止跨账号重放
 */
export function buildRestockDraftAction(
  snapshot: BusinessSnapshot,
  issuer: { id: string; username: string }
): AiPendingAction | null {
  if (snapshot.lowStockProducts.length === 0 || snapshot.suppliers.length === 0) {
    return null;
  }

  const expectedDate = getExpectedDeliveryDate(7);
  const items: PurchaseOrderDraftItem[] = [];
  const MAX_RESTOCK_QTY_PER_ITEM = 100000;
  for (const p of snapshot.lowStockProducts.slice(0, 6)) {
    const unitCostCents = parseExactCents(p.costPrice);
    if (unitCostCents === null) continue;
    const clampedQuantity = Math.min(
      Math.max(1, Math.trunc(p.suggestedRestock)),
      MAX_RESTOCK_QTY_PER_ITEM
    );
    const totalCents = unitCostCents * clampedQuantity;
    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) continue;
    const supplier = matchSupplierForCategory(p.category, snapshot.suppliers) || snapshot.suppliers[0];
    items.push({
      skuCode: p.skuCode,
      productName: p.name,
      category: p.category,
      warehouse: p.warehouse,
      currentStock: p.stock,
      safetyStock: p.safetyStock,
      quantity: clampedQuantity,
      unit: p.unit || "件",
      unitCost: unitCostCents / 100,
      estimatedAmount: totalCents / 100,
      supplierId: supplier.id,
      supplierName: supplier.name,
      expectedDate,
    });
  }
  if (items.length === 0) return null;

  const totalQuantity = items.reduce((sum, i) => sum + i.quantity, 0);
  const totalAmount = items.reduce((sum, i) => sum + i.estimatedAmount, 0);
  const randomSuffix = randomBytes(4).toString("hex");
  const actionId = `po-draft-${Date.now()}-${randomSuffix}`;
  const exp = Date.now() + DRAFT_TTL_MS;

  const signedPayload: SignedPurchaseDraftPayload = {
    actionId,
    type: "CREATE_PURCHASE_ORDERS",
    issuedByUserId: issuer.id,
    issuedByUsername: issuer.username,
    exp,
    items: items.map((i) => ({
      skuCode: i.skuCode,
      supplierId: i.supplierId,
      maxQuantity: Math.min(Math.max(i.quantity * 2, 1000), 100000),
      quantity: i.quantity,
      expectedDate: i.expectedDate,
    })),
  };

  const draftToken = signPayloadToken(
    signedPayload as unknown as Record<string, unknown>,
    "ai-po-draft"
  );

  return {
    actionId,
    draftToken,
    issuedByUsername: issuer.username,
    expiresAt: new Date(exp).toISOString(),
    type: "CREATE_PURCHASE_ORDERS",
    title: `低库存补货采购草稿（${items.length} 款 SKU）`,
    summary: `基于实时安全库存水位生成，预计补货总量 ${totalQuantity} 件，预估采购总额 ${formatCurrency(totalAmount)}（仅限发起账号 ${issuer.username} 在 30 分钟内确认，确认时由服务端按数据库实时成本重算并写入待审批采购单）。`,
    totalQuantity,
    totalAmount,
    items,
  };
}

export function buildLocalAiReply(
  question: string,
  pageContext: string,
  snapshot: BusinessSnapshot,
  issuer: { id: string; username: string },
  precomputedDraft?: AiPendingAction
): AiReplyPayload {
  const q = question.toLowerCase();

  // 1. 确认式采购补货单草稿（Human-in-the-Loop）
  if (detectRestockActionIntent(question)) {
    const draft = precomputedDraft ?? buildRestockDraftAction(snapshot, issuer);
    if (!draft) {
      return {
        answer:
          snapshot.lowStockProducts.length === 0
            ? "当前实时库存检测显示所有商品均高于安全库存线，无需生成补货采购单。"
            : "当前系统尚未维护可用供应商档案，请先在「采购中心 → 供应商」新增供应商后再发起补货。",
      };
    }

    const lines = draft.items.map(
      (item, idx) =>
        `${idx + 1}. **${item.productName}**（\`${item.skuCode}\` · ${item.warehouse}）：现存 ${item.currentStock} / 安全线 ${item.safetyStock}，建议补货 **${item.quantity} ${item.unit}**，匹配供应商 **${item.supplierName}**，预估 **${formatCurrency(item.estimatedAmount)}**`
    );

    return {
      answer: `已根据实时数据库低库存商品为你拟定 **${draft.items.length} 笔采购补货草稿**（尚未写入数据库，仅限当前账号 \`${issuer.username}\` 在 30 分钟内确认）：\n\n${lines.join("\n")}\n\n请核对下方结构化采购草稿卡片，确认无误后点击 **「确认创建采购单」** 即可由服务端验签并按数据库成本重算后正式写入 \`PurchaseOrder\`。`,
      cards: [
        {
          label: "待补货 SKU",
          value: `${draft.items.length} 款`,
          hint: "低于安全库存线",
          tone: "warning",
        },
        {
          label: "预计采购总额",
          value: formatCurrency(draft.totalAmount, false),
          hint: `合计 ${draft.totalQuantity} 件`,
          tone: "primary",
        },
      ],
      pendingAction: draft,
    };
  }

  // 2. 库存与补货分析
  if (q.includes("库存") || q.includes("补货") || q.includes("缺货") || q.includes("预警")) {
    if (!snapshot.authorizedModules.includes("warehouse")) {
      return {
        answer: "当前账号未获授权查看仓储库存数据，无法评估库存健康状态。",
      };
    }
    const lines = snapshot.lowStockProducts.map(
      (p, idx) =>
        `${idx + 1}. **${p.name}**（${p.warehouse}）：当前库存 ${p.stock}，安全线 ${p.safetyStock}，建议补货 **${p.suggestedRestock} ${p.unit}**`
    );
    return {
      answer:
        lines.length > 0
          ? `实时检索数据库发现 **${lines.length} 款商品低于安全库存**：\n\n${lines.join("\n")}\n\n如具备采购权限，你可以直接对我说 **「帮我把低库存商品生成一张采购补货单」**，我将为你生成可确认的采购草稿。`
          : "当前所有在售商品库存均高于安全库存线，仓储状态健康。",
      cards: snapshot.lowStockProducts.slice(0, 3).map((p) => ({
        label: p.name,
        value: `${p.stock} / ${p.safetyStock}`,
        hint: `建议补货 +${p.suggestedRestock} ${p.unit}`,
        tone: p.stock === 0 ? "danger" : "warning",
      })),
    };
  }

  // 3. 采购概况
  if (q.includes("采购") || q.includes("供应商")) {
    const summary = snapshot.purchaseSummary;
    const topSup = snapshot.suppliers
      .slice(0, 3)
      .map((s, i) => `${i + 1}. **${s.name}**（${s.category}）：评分 ${s.rating}，准时率 ${s.onTimeRate}%`)
      .join("\n");
    return {
      answer: `当前采购中心共有 **${summary?.totalCount ?? 0} 笔采购单**（其中 **${summary?.pendingAuditCount ?? 0} 笔待审批**），累计采购总额 **${formatCurrency(summary?.totalAmount ?? 0)}**。\n\n优质合作供应商 Top 3：\n${topSup || "暂无供应商记录。"}`,
      cards: [
        {
          label: "采购单总数",
          value: `${summary?.totalCount ?? 0} 笔`,
          hint: `待审批 ${summary?.pendingAuditCount ?? 0} 笔`,
          tone: "primary",
        },
        {
          label: "累计采购额",
          value: formatCurrency(summary?.totalAmount ?? 0, false),
          hint: `${snapshot.suppliers.length} 家供应商`,
          tone: "success",
        },
      ],
    };
  }

  // 4. 售后与退款
  if (q.includes("售后") || q.includes("退款") || q.includes("退货")) {
    const pendingList = snapshot.pendingAfterSales
      .map(
        (a, i) =>
          `${i + 1}. \`${a.refundNo}\` · **${a.productName}**（${formatCurrency(a.refundAmount)}）：${a.reason}`
      )
      .join("\n");
    return {
      answer: `当前售后中心共有 **${snapshot.pendingAfterSales.length} 笔待审核退款**，累计售后总额 **${formatCurrency(snapshot.totalRefundAmount ?? 0)}**：\n\n${pendingList || "暂无待审核售后单。"}\n\n**审核建议**：未发货前“多拍/错拍”类仅退款可优先快速通过；鞋服尺码类退货建议在详情页强化尺码对照表以降低退货率。`,
      cards: [
        {
          label: "待审核售后",
          value: `${snapshot.pendingAfterSales.length} 笔`,
          tone: snapshot.pendingAfterSales.length > 0 ? "warning" : "success",
        },
        {
          label: "售后总金额",
          value: formatCurrency(snapshot.totalRefundAmount ?? 0),
          tone: "danger",
        },
      ],
    };
  }

  // 5. 财务与预算
  if (
    q.includes("财务") ||
    q.includes("毛利") ||
    q.includes("营收") ||
    q.includes("预算") ||
    q.includes("利润") ||
    q.includes("对账") ||
    q.includes("核销")
  ) {
    const rev = snapshot.budgetSummary.find((b) => b.subject === "营业收入");
    const profit = snapshot.budgetSummary.find((b) => b.subject === "净利润");
    const gross = snapshot.budgetSummary.find((b) => b.subject === "毛利");
    if (snapshot.budgetSummary.length === 0) {
      return { answer: "当前数据库暂无财务预算科目数据。" };
    }
    return {
      answer: `本月财务预算执行情况：\n- **营业收入**：实际 ¥${rev?.actualAmt ?? 0} 万（较预算 ${rev && rev.variancePct >= 0 ? "+" : ""}${rev?.variancePct ?? 0}%）\n- **毛利**：实际 ¥${gross?.actualAmt ?? 0} 万（较预算 ${gross && gross.variancePct >= 0 ? "+" : ""}${gross?.variancePct ?? 0}%）\n- **净利润**：实际 ¥${profit?.actualAmt ?? 0} 万（较预算 ${profit && profit.variancePct >= 0 ? "+" : ""}${profit?.variancePct ?? 0}%）\n\n费用端整体受控，建议重点跟进高账龄应收账款回款进度。`,
      cards: [
        {
          label: "本月营收",
          value: `¥${rev?.actualAmt ?? 0}万`,
          hint: `预算偏差 ${rev && rev.variancePct >= 0 ? "+" : ""}${rev?.variancePct ?? 0}%`,
          tone: "primary",
        },
        {
          label: "本月净利润",
          value: `¥${profit?.actualAmt ?? 0}万`,
          hint: `预算偏差 ${profit && profit.variancePct >= 0 ? "+" : ""}${profit?.variancePct ?? 0}%`,
          tone: "success",
        },
      ],
    };
  }

  // 6. 订单与履约
  if (q.includes("订单") || q.includes("发货") || q.includes("履约")) {
    return {
      answer: `实时订单中心统计如下：\n- **累计订单**：**${snapshot.totalOrders ?? 0} 笔**，销售总额 **${formatCurrency(snapshot.totalSales ?? 0)}**\n- **待发货订单**：**${snapshot.pendingShipOrders ?? 0} 笔**（建议尽快安排仓配打单发货）\n- **待审核订单**：**${snapshot.pendingAuditOrders ?? 0} 笔**（含大额渠道订单，请优先复核）`,
      cards: [
        {
          label: "累计销售额",
          value: formatCurrency(snapshot.totalSales ?? 0, false),
          hint: `共 ${snapshot.totalOrders ?? 0} 笔`,
          tone: "primary",
        },
        {
          label: "待发货 / 待审核",
          value: `${snapshot.pendingShipOrders ?? 0} / ${snapshot.pendingAuditOrders ?? 0}`,
          hint: "需优先处理",
          tone: "warning",
        },
      ],
    };
  }

  // 7. 系统与 RBAC 权限
  if (q.includes("用户") || q.includes("角色") || q.includes("权限") || q.includes("rbac")) {
    return {
      answer: `当前系统管理模块实时状态：\n- **系统账号**：共 **${snapshot.systemSummary?.totalUsers ?? 0} 个**，其中 **${snapshot.systemSummary?.activeUsers ?? 0} 个正常启用**\n- **RBAC 角色**：已配置 **${snapshot.systemSummary?.roleCount ?? 0} 个角色**\n\n你可以前往「系统管理 → 用户管理 / 角色管理」维护成员账号与细粒度权限点。`,
      cards: [
        {
          label: "正常启用账号",
          value: `${snapshot.systemSummary?.activeUsers ?? 0} / ${snapshot.systemSummary?.totalUsers ?? 0}`,
          tone: "success",
        },
        {
          label: "RBAC 角色数",
          value: `${snapshot.systemSummary?.roleCount ?? 0} 个`,
          tone: "primary",
        },
      ],
    };
  }

  // 8. 营销文案（优先于通用热销导购分支）
  if (q.includes("文案") || q.includes("卖点") || q.includes("标题")) {
    const top = snapshot.topProducts[0];
    return {
      answer: `基于当前热销商品 **${top?.name ?? "复古擦色小皮鞋"}** 为你生成一组高转化电商文案：\n\n- **主标题**：【手工擦色】头层软牛皮复古小皮鞋｜厚底显高防滑通勤百搭款\n- **核心卖点**：① 精选头层软牛皮，久穿不磨脚；② 轻量缓震橡胶底，全天暴走无压力；③ 经典英伦擦色质感，牛仔裤/半裙轻松驾驭\n- **促销引导语**：年终双旦限时立减 ¥80，下单享 7 天无理由退换与运费险！`,
    };
  }

  // 9. 热销商品分析（先筛选 ON_SALE 且 stock > 0 再取销量排行，绝不因前 5 售罄而误报无在售）
  if (q.includes("推荐") || q.includes("导购") || q.includes("买什么") || q.includes("好物") || q.includes("热销") || q.includes("商品")) {
    if (!snapshot.authorizedModules.includes("catalog")) {
      return {
        answer: "当前账号缺少商品目录读取权限，无法查询在售商品推荐。",
      };
    }
    const inStockTop = snapshot.topProducts.filter((p) => p.stock > 0);
    const recs = inStockTop
      .slice(0, 4)
      .map(
        (p, i) =>
          `${i + 1}. ${p.imageEmoji} **${p.name}**（${formatCurrency(p.price)} · 累计销量 ${p.totalSales.toLocaleString()} · 库存 ${p.stock}）：${p.description}`
      )
      .join("\n");
    return {
      answer: `当前商品中心销量领先的现货商品：\n\n${recs || "当前暂无库存充足的在售商品。"}\n\n如需生成对应卖点文案或按库存排查，请直接告诉我。`,
      cards: inStockTop.slice(0, 3).map((p) => ({
        label: p.name,
        value: formatCurrency(p.price, false),
        hint: `销量 ${p.totalSales} · 库存 ${p.stock}`,
        tone: "primary",
      })),
    };
  }

  // 10. 默认授权模块摘要（严格仅展示当前账号有权限的模块数据）
  const bullets: string[] = [];
  const cards: AiMetricCard[] = [];

  if (snapshot.totalOrders !== undefined && snapshot.totalSales !== undefined) {
    bullets.push(
      `- **销售概况**：累计订单 **${snapshot.totalOrders} 笔**，交易总额 **${formatCurrency(snapshot.totalSales)}**，待发货 **${snapshot.pendingShipOrders ?? 0} 笔**、待审核 **${snapshot.pendingAuditOrders ?? 0} 笔**。`
    );
    cards.push({
      label: "实时订单总额",
      value: formatCurrency(snapshot.totalSales, false),
      hint: `共 ${snapshot.totalOrders} 笔`,
      tone: "primary",
    });
  }

  if (snapshot.authorizedModules.includes("warehouse")) {
    bullets.push(
      `- **库存预警**：当前有 **${snapshot.lowStockProducts.length} 款商品低于安全库存**。`
    );
    cards.push({
      label: "低库存预警",
      value: `${snapshot.lowStockProducts.length} 款`,
      hint: "仓储授权视图",
      tone: snapshot.lowStockProducts.length > 0 ? "warning" : "success",
    });
  }

  if (snapshot.authorizedModules.includes("trade:aftersale")) {
    bullets.push(
      `- **售后概况**：当前有 **${snapshot.pendingAfterSales.length} 笔售后退款**待审核。`
    );
    cards.push({
      label: "待审售后",
      value: `${snapshot.pendingAfterSales.length} 笔`,
      hint: "售后授权视图",
      tone: snapshot.pendingAfterSales.length > 0 ? "danger" : "success",
    });
  }

  return {
    answer: `你好 **${issuer.username}**！我是智联云 **AI 智能经营助手**（当前页面：\`${pageContext || "工作台总览"}\`）。以下为基于你当前 RBAC 授权范围（\`${snapshot.authorizedModules.join(", ") || "基础只读"}\`）检索到的实时动态：\n\n${bullets.join("\n") || "- 当前已就绪，请向我提问你拥有访问权限的业务模块数据。"}`,
    cards: cards.length > 0 ? cards : undefined,
  };
}
