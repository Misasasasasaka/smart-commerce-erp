import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasAnyRequiredPermission, requireAuthAndPermission } from "@/lib/auth";
import {
  buildCompletedRefundCentsByOrder,
  buildTimeBuckets,
  computeOrderReceivableCents,
  fromCents,
  getRangeStartDate,
  parseTimeRange,
  round2,
  safePercent,
  sumAmounts,
  toCents,
} from "../finance/_helpers";

export const dynamic = "force-dynamic";

interface PendingBusinessItem {
  id: string;
  category: "procurement" | "sales" | "afterSale" | "inventory";
  categoryLabel: string;
  code: string;
  title: string;
  subtitle: string;
  amount: number | null;
  badge: string;
  badgeTone: "amber" | "blue" | "rose" | "indigo" | "emerald";
  href: string;
  createdAt: string;
}

const ORDER_PENDING_STATUSES = ["PENDING_AUDIT", "PENDING_CONFIRM", "PENDING_SHIP", "PARTIAL_SHIPPED"];
const PO_PENDING_STATUSES = ["PENDING_AUDIT", "PENDING_ORDER", "PURCHASING"];

const ORDER_STATUS_TEXT: Record<string, { label: string; tone: PendingBusinessItem["badgeTone"] }> = {
  PENDING_AUDIT: { label: "待审核", tone: "amber" },
  PENDING_CONFIRM: { label: "待确认", tone: "blue" },
  PENDING_SHIP: { label: "待发货", tone: "indigo" },
  PARTIAL_SHIPPED: { label: "部分发货", tone: "blue" },
};

const PO_STATUS_TEXT: Record<string, { label: string; tone: PendingBusinessItem["badgeTone"] }> = {
  PENDING_AUDIT: { label: "待审批", tone: "amber" },
  PENDING_ORDER: { label: "待下单", tone: "blue" },
  PURCHASING: { label: "采购中", tone: "indigo" },
};

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAuthAndPermission(req, [
      "dashboard:view",
      "dashboard:*",
      "finance:read",
      "finance:*",
    ]);
    if (!authCheck.ok) return authCheck.response;

    const { user, permissions } = authCheck.auth;
    const canViewFinancials = hasAnyRequiredPermission(permissions, [
      "finance:read",
      "finance:*",
    ]);

    const { searchParams } = new URL(req.url);
    const parsedRange = parseTimeRange(searchParams.get("range"));
    if (!parsedRange.valid) {
      return NextResponse.json(
        { error: "不支持的时间范围参数，仅支持 7d / month / 6m" },
        { status: 400 }
      );
    }

    const range = parsedRange.range;
    const now = new Date();
    const rangeStart = getRangeStartDate(range, now);
    const buckets = buildTimeBuckets(range, now);

    const [orders, products, afterSales, purchaseOrders, activities, campaigns] = await Promise.all([
      prisma.order.findMany({
        include: {
          items: {
            include: {
              product: {
                select: { costPrice: true, category: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.product.findMany({ orderBy: { totalSales: "desc" } }),
      prisma.afterSale.findMany({
        include: {
          order: { select: { orderNo: true, customerName: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.purchaseOrder.findMany({
        include: { supplier: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
      prisma.campaign.findMany(),
    ]);

    // 按所选时间范围过滤交易数据
    const scopedOrders = orders.filter((o) => o.createdAt >= rangeStart);
    const scopedPOs = purchaseOrders.filter((p) => p.createdAt >= rangeStart);
    const scopedAfterSales = afterSales.filter((a) => a.createdAt >= rangeStart);

    const validScopedOrders = scopedOrders.filter((o) => o.status !== "CLOSED");
    const totalSales = sumAmounts(validScopedOrders.map((o) => o.totalAmount));
    const totalPurchase = sumAmounts(
      scopedPOs.filter((p) => ["PURCHASING", "ARRIVED", "COMPLETED"].includes(p.status)).map((p) => p.amount)
    );
    // 统一退款口径：仅 COMPLETED 计入已发生退款支出；PENDING 单独作为待审核负债/待办
    const totalRefund = sumAmounts(
      afterSales
        .filter((a) => a.status === "COMPLETED" && a.updatedAt >= rangeStart)
        .map((a) => a.refundAmount)
    );
    const pendingRefundAmount = sumAmounts(
      scopedAfterSales.filter((a) => a.status === "PENDING").map((a) => a.refundAmount)
    );

    // 实时库存资产估值（整数分累加）
    let inventoryAssetCents = 0;
    for (const p of products) {
      const unitCost = p.costPrice > 0 ? p.costPrice : round2(p.price * 0.5);
      inventoryAssetCents += Math.round(p.stock * toCents(unitCost));
    }
    const inventoryAsset = fromCents(inventoryAssetCents);

    // 真实应收账款：未完成且未关闭的销售订单扣除已完成退款后的剩余应收（整数分计算；待审退款不扣减）
    const completedRefundCentsByOrder = buildCompletedRefundCentsByOrder(afterSales);
    let receivableCents = 0;
    for (const o of orders) {
      if (!ORDER_PENDING_STATUSES.includes(o.status)) continue;
      receivableCents += computeOrderReceivableCents(
        o.totalAmount,
        completedRefundCentsByOrder.get(o.id) || 0
      );
    }
    const receivable = fromCents(receivableCents);

    // 计算时间范围内的真实毛利率（保留负值）
    let scopedCostCents = 0;
    for (const order of validScopedOrders) {
      for (const item of order.items) {
        const unitCost =
          item.product && item.product.costPrice > 0
            ? item.product.costPrice
            : round2(item.unitPrice * 0.5);
        scopedCostCents += Math.round(item.quantity * toCents(unitCost));
      }
    }
    const scopedCost = fromCents(scopedCostCents);
    const grossMargin = totalSales > 0 ? safePercent(totalSales - scopedCost, totalSales) : 0;

    // 真实分桶销售趋势（柱：销售额元，线：毛利率%，完整保留负毛利率）
    const salesTrend = buckets.map((bucket) => {
      const bucketOrders = validScopedOrders.filter(
        (o) => o.createdAt >= bucket.start && o.createdAt <= bucket.end
      );
      const rev = sumAmounts(bucketOrders.map((o) => o.totalAmount));
      let costCents = 0;
      for (const order of bucketOrders) {
        for (const item of order.items) {
          const unitCost =
            item.product && item.product.costPrice > 0
              ? item.product.costPrice
              : round2(item.unitPrice * 0.5);
          costCents += Math.round(item.quantity * toCents(unitCost));
        }
      }
      const cost = fromCents(costCents);
      const margin = rev > 0 ? safePercent(rev - cost, rev) : 0;
      return {
        label: bucket.label,
        bar: rev,
        line: margin,
        orderCount: bucketOrders.length,
      };
    });

    // 库存预警（全量实时）
    const highStockCount = products.filter((p) => p.stock > p.safetyStock * 1.5).length;
    const lowStockCount = products.filter((p) => p.stock > 0 && p.stock < p.safetyStock).length;
    const outOfStockCount = products.filter((p) => p.stock === 0).length;
    const expiringCount = products.filter(
      (p) => p.status !== "ON_SALE" || (p.stock > 0 && p.totalSales < 4000)
    ).length;

    // 订单状态分布（按所选时间范围）
    const orderStatusCounts = {
      COMPLETED: scopedOrders.filter((o) => o.status === "COMPLETED").length,
      IN_PROGRESS: scopedOrders.filter((o) =>
        ["PENDING_AUDIT", "PENDING_CONFIRM", "PARTIAL_SHIPPED"].includes(o.status)
      ).length,
      PENDING_SHIP: scopedOrders.filter((o) => o.status === "PENDING_SHIP").length,
      CLOSED: scopedOrders.filter((o) => o.status === "CLOSED").length,
    };

    // 构建「待处理业务」多 Tab 数据（全量待办，确保运营不漏单）
    const pendingItems: PendingBusinessItem[] = [
      ...purchaseOrders
        .filter((po) => PO_PENDING_STATUSES.includes(po.status))
        .map((po) => {
          const st = PO_STATUS_TEXT[po.status] || { label: po.status, tone: "blue" as const };
          return {
            id: `po-${po.id}`,
            category: "procurement" as const,
            categoryLabel: "采购",
            code: po.poNo,
            title: po.materialName,
            subtitle: `${po.supplier.name} · 预计到货 ${po.expectedDate}`,
            amount: round2(po.amount),
            badge: st.label,
            badgeTone: st.tone,
            href: "/admin/procurement",
            createdAt: po.createdAt.toISOString(),
          };
        }),
      ...orders
        .filter((o) => ORDER_PENDING_STATUSES.includes(o.status))
        .map((o) => {
          const st = ORDER_STATUS_TEXT[o.status] || { label: o.status, tone: "blue" as const };
          return {
            id: `order-${o.id}`,
            category: "sales" as const,
            categoryLabel: "销售",
            code: o.orderNo,
            title: o.customerName,
            subtitle: `${o.channel} · ${o.paymentMethod} · 负责人 ${o.salesRep}`,
            amount: round2(o.totalAmount),
            badge: st.label,
            badgeTone: st.tone,
            href: "/admin/orders",
            createdAt: o.createdAt.toISOString(),
          };
        }),
      ...afterSales
        .filter((a) => a.status === "PENDING")
        .map((a) => ({
          id: `aftersale-${a.id}`,
          category: "afterSale" as const,
          categoryLabel: "售后",
          code: a.refundNo,
          title: `${a.productName} (${a.spec})`,
          subtitle: `${a.order.customerName} · ${a.reason}`,
          amount: round2(a.refundAmount),
          badge: "待审核退款",
          badgeTone: "rose" as const,
          href: "/admin/after-sales",
          createdAt: a.createdAt.toISOString(),
        })),
      ...products
        .filter((p) => p.stock < p.safetyStock)
        .map((p) => ({
          id: `stock-${p.id}`,
          category: "inventory" as const,
          categoryLabel: "库存",
          code: p.skuCode,
          title: `${p.name} (${p.spec})`,
          subtitle: `${p.warehouse} · 当前库存 ${p.stock} / 安全库存 ${p.safetyStock}`,
          amount: null,
          badge: p.stock === 0 ? "已缺货" : "低库存预警",
          badgeTone: (p.stock === 0 ? "rose" : "amber") as PendingBusinessItem["badgeTone"],
          href: "/admin/inventory",
          createdAt: p.updatedAt.toISOString(),
        })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const pendingCounts = {
      all: pendingItems.length,
      procurement: pendingItems.filter((i) => i.category === "procurement").length,
      sales: pendingItems.filter((i) => i.category === "sales").length,
      afterSale: pendingItems.filter((i) => i.category === "afterSale").length,
      inventory: pendingItems.filter((i) => i.category === "inventory").length,
    };

    const safePendingItems = canViewFinancials
      ? pendingItems
      : pendingItems.map((item) => ({ ...item, amount: null }));

    const redactFinancialText = (text: string): string =>
      text
        .replace(/(?:¥|￥|RMB\s*)[\d,]+(?:\.\d+)?(?:\s*万)?/gi, "[金额已脱敏]")
        .replace(/[\d,]+(?:\.\d+)?\s*(?:万元|元)/g, "[金额已脱敏]");

    const safeActivities = canViewFinancials
      ? activities
      : activities
          .filter((a) => a.type !== "FINANCE")
          .map((a) => ({
            ...a,
            title: redactFinancialText(a.title),
            detail: redactFinancialText(a.detail),
          }));

    const safeCampaigns = canViewFinancials
      ? campaigns
      : campaigns.map(({ budget: _omitBudget, ...rest }) => rest);

    return NextResponse.json({
      range,
      updatedAt: now.toISOString(),
      financialsRestricted: !canViewFinancials,
      operator: {
        username: user.username,
        nickname: user.nickname,
        role: user.role,
      },
      kpis: {
        totalSales: canViewFinancials ? totalSales : null,
        totalPurchase: canViewFinancials ? totalPurchase : null,
        inventoryAsset: canViewFinancials ? inventoryAsset : null,
        receivable: canViewFinancials ? receivable : null,
        totalOrders: scopedOrders.length,
        totalRefund: canViewFinancials ? totalRefund : null,
        pendingRefundAmount: canViewFinancials ? pendingRefundAmount : null,
        grossMargin: canViewFinancials ? grossMargin : null,
        netSales: canViewFinancials ? round2(totalSales - totalRefund) : null,
      },
      salesTrend: canViewFinancials ? salesTrend : [],
      stockAlerts: {
        highStockCount,
        lowStockCount,
        outOfStockCount,
        expiringCount,
      },
      orderStatusCounts,
      pendingTasks: {
        ordersToShip: orders.filter((o) => o.status === "PENDING_SHIP").length,
        poToArrive: purchaseOrders.filter((p) => p.status === "PURCHASING").length,
        afterSalesPending: afterSales.filter((a) => a.status === "PENDING").length,
        ordersToAudit: orders.filter((o) => o.status === "PENDING_AUDIT").length,
      },
      pendingItems: safePendingItems,
      pendingCounts,
      recentOrders: scopedOrders.slice(0, 6).map((o) => ({
        id: o.id,
        orderNo: o.orderNo,
        customerName: o.customerName,
        totalAmount: canViewFinancials ? round2(o.totalAmount) : null,
        status: o.status,
        salesRep: o.salesRep,
        channel: o.channel,
        createdAt: o.createdAt.toISOString(),
      })),
      activities: safeActivities,
      campaigns: safeCampaigns,
    });
  } catch (error) {
    console.error("GET /api/dashboard failed:", error);
    return NextResponse.json({ error: "加载工作台看板数据失败，请稍后重试" }, { status: 500 });
  }
}
