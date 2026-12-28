import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasAnyRequiredPermission, requireAuthAndPermission } from "@/lib/auth";
import {
  buildCompletedRefundCentsByOrder,
  buildTimeBuckets,
  computeOrderReceivableCents,
  formatNowTimeLabel,
  fromCents,
  getCurrentPeriod,
  getRangeStartDate,
  parseStrictNumber,
  parseTimeRange,
  round2,
  safePercent,
  sumAmounts,
  toCents,
  toWan,
} from "./_helpers";

export const dynamic = "force-dynamic";

type LedgerFilterType = "ALL" | "INCOME" | "REFUND" | "PURCHASE";

interface LedgerEntry {
  id: string;
  txNo: string;
  direction: "IN" | "OUT";
  txType: "INCOME" | "REFUND" | "PURCHASE";
  txTypeLabel: string;
  counterparty: string;
  channel: string;
  paymentMethod: string;
  amount: number;
  status: string;
  statusLabel: string;
  refNo: string;
  createdAt: string;
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING_AUDIT: "待审核",
  PENDING_CONFIRM: "待确认",
  PENDING_SHIP: "待发货",
  PARTIAL_SHIPPED: "部分发货",
  COMPLETED: "已完成",
  CLOSED: "已关闭",
};

const AFTER_SALE_STATUS_LABELS: Record<string, string> = {
  PENDING: "待审核",
  COMPLETED: "已退款",
  REJECTED: "已驳回",
};

const PO_STATUS_LABELS: Record<string, string> = {
  PENDING_AUDIT: "待审批",
  PENDING_ORDER: "待下单",
  PURCHASING: "采购中",
  ARRIVED: "已到货",
  COMPLETED: "已完成",
  CLOSED: "已关闭",
};

// PurchaseOrder 暂无独立付款状态字段；PURCHASING / ARRIVED / COMPLETED 代表已下单采购额（用于估算现金流，非实付凭证）
const ORDERED_PO_STATUSES = new Set(["PURCHASING", "ARRIVED", "COMPLETED"]);

// 营销页（/admin/marketing）明确字段白名单：仅暴露页面渲染所需字段，杜绝泄露任何财务明细或用户 PII
const MARKETING_CAMPAIGN_SELECT = {
  id: true,
  name: true,
  dateRange: true,
  progress: true,
  status: true,
  budget: true,
} as const;

const MARKETING_REVIEW_SELECT = {
  id: true,
  rating: true,
  content: true,
  reply: true,
  createdAt: true,
  product: { select: { name: true } },
  user: { select: { nickname: true } },
} as const;

const CATEGORY_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#6366f1", "#ec4899", "#14b8a6"];

function parseLedgerType(raw: string | null): { valid: boolean; type: LedgerFilterType } {
  if (!raw || raw === "ALL") return { valid: true, type: "ALL" };
  if (raw === "INCOME" || raw === "REFUND" || raw === "PURCHASE") {
    return { valid: true, type: raw };
  }
  return { valid: false, type: "ALL" };
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAuthAndPermission(req, [
      "finance:read",
      "finance:*",
      "content:marketing",
      "content:*",
    ]);
    if (!authCheck.ok) return authCheck.response;

    const { permissions } = authCheck.auth;
    const canReadFinance = hasAnyRequiredPermission(permissions, [
      "finance:read",
      "finance:*",
    ]);
    const canWriteFinance = hasAnyRequiredPermission(permissions, [
      "finance:write",
      "finance:*",
    ]);
    const canReadReviews = hasAnyRequiredPermission(permissions, [
      "trade:review",
      "trade:*",
      "content:marketing",
      "content:*",
      "finance:read",
      "finance:*",
    ]);

    // 仅具备营销/内容权限的非财务账号：仅返回营销页所需的最小 campaigns/reviews 字段，严禁泄露任何财务全响应
    if (!canReadFinance) {
      const [campaigns, reviews] = await Promise.all([
        prisma.campaign.findMany({
          select: MARKETING_CAMPAIGN_SELECT,
        }),
        canReadReviews
          ? prisma.review.findMany({
              select: MARKETING_REVIEW_SELECT,
              orderBy: { createdAt: "desc" },
            })
          : Promise.resolve([]),
      ]);
      return NextResponse.json({
        scope: "marketing-only",
        campaigns,
        reviews,
      });
    }

    const { searchParams } = new URL(req.url);
    const parsedRange = parseTimeRange(searchParams.get("range"));
    if (!parsedRange.valid) {
      return NextResponse.json(
        { error: "不支持的时间范围参数，仅支持 7d / month / 6m" },
        { status: 400 }
      );
    }

    const parsedType = parseLedgerType(searchParams.get("type"));
    if (!parsedType.valid) {
      return NextResponse.json(
        { error: "不支持的流水类型参数，仅支持 ALL / INCOME / REFUND / PURCHASE" },
        { status: 400 }
      );
    }

    const range = parsedRange.range;
    const ledgerType = parsedType.type;
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const now = new Date();
    const rangeStart = getRangeStartDate(range, now);
    const buckets = buildTimeBuckets(range, now);

    const [budgets, campaigns, reviews, orders, afterSales, purchaseOrders] = await Promise.all([
      prisma.budgetItem.findMany({ orderBy: { id: "asc" } }),
      prisma.campaign.findMany({ select: MARKETING_CAMPAIGN_SELECT }),
      prisma.review.findMany({
        select: {
          id: true,
          rating: true,
          content: true,
          reply: true,
          createdAt: true,
          product: { select: { id: true, name: true } },
          user: { select: { id: true, nickname: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.order.findMany({
        include: {
          items: {
            include: {
              product: { select: { category: true, costPrice: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.afterSale.findMany({
        include: {
          order: { select: { orderNo: true, customerName: true, channel: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.purchaseOrder.findMany({
        include: { supplier: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    // 按时间范围筛选真实业务数据
    const scopedOrders = orders.filter((o) => o.createdAt >= rangeStart);
    const validScopedOrders = scopedOrders.filter((o) => o.status !== "CLOSED");
    const completedScopedAfterSales = afterSales.filter(
      (a) => a.status === "COMPLETED" && a.updatedAt >= rangeStart
    );
    const pendingScopedAfterSales = afterSales.filter(
      (a) => a.status === "PENDING" && a.createdAt >= rangeStart
    );
    const scopedPOs = purchaseOrders.filter(
      (p) => p.createdAt >= rangeStart && ORDERED_PO_STATUSES.has(p.status)
    );

    // 1. 交易流水聚合（与净现金流严格一致：Order 有效收款 + COMPLETED 售后退款 + 有效采购支出）
    const allLedger: LedgerEntry[] = [
      ...validScopedOrders.map((o) => ({
        id: `ord-${o.id}`,
        txNo: `SK-${o.orderNo}`,
        direction: "IN" as const,
        txType: "INCOME" as const,
        txTypeLabel: "销售收款",
        counterparty: o.customerName,
        channel: o.channel,
        paymentMethod: o.paymentMethod,
        amount: round2(o.totalAmount),
        status: o.status,
        statusLabel: ORDER_STATUS_LABELS[o.status] || o.status,
        refNo: o.orderNo,
        createdAt: o.createdAt.toISOString(),
      })),
      ...completedScopedAfterSales.map((a) => ({
        id: `ref-${a.id}`,
        txNo: a.refundNo,
        direction: "OUT" as const,
        txType: "REFUND" as const,
        txTypeLabel: "售后退款",
        counterparty: a.order.customerName,
        channel: a.order.channel,
        paymentMethod: a.refundChannel,
        amount: round2(a.refundAmount),
        status: a.status,
        statusLabel: AFTER_SALE_STATUS_LABELS[a.status] || a.status,
        refNo: a.order.orderNo,
        createdAt: a.updatedAt.toISOString(),
      })),
      ...scopedPOs.map((po) => ({
        id: `po-${po.id}`,
        txNo: `FK-${po.poNo}`,
        direction: "OUT" as const,
        txType: "PURCHASE" as const,
        txTypeLabel: "已下单采购额",
        counterparty: po.supplier.name,
        channel: po.category,
        paymentMethod: "已下单估算（无付款字段）",
        amount: round2(po.amount),
        status: po.status,
        statusLabel: PO_STATUS_LABELS[po.status] || po.status,
        refNo: po.poNo,
        createdAt: po.createdAt.toISOString(),
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const filteredLedger = allLedger.filter((row) => {
      if (ledgerType !== "ALL" && row.txType !== ledgerType) return false;
      if (search) {
        const hay = `${row.txNo} ${row.refNo} ${row.counterparty} ${row.channel} ${row.paymentMethod} ${row.txTypeLabel}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const ledgerTotalIn = sumAmounts(
      filteredLedger.filter((r) => r.direction === "IN").map((r) => r.amount)
    );
    const ledgerTotalOut = sumAmounts(
      filteredLedger.filter((r) => r.direction === "OUT").map((r) => r.amount)
    );

    // 2. 核心财务指标（100% 源自 SQLite 真实记录，使用整数分计算）
    const totalRevenue = sumAmounts(validScopedOrders.map((o) => o.totalAmount));
    let totalCostCents = 0;
    for (const order of validScopedOrders) {
      for (const item of order.items) {
        const unitCost =
          item.product && item.product.costPrice > 0
            ? item.product.costPrice
            : round2(item.unitPrice * 0.5);
        totalCostCents += Math.round(item.quantity * toCents(unitCost));
      }
    }
    const totalCost = fromCents(totalCostCents);
    const grossProfit = round2(totalRevenue - totalCost);
    const grossMargin = totalRevenue > 0 ? safePercent(grossProfit, totalRevenue) : 0;

    // 仅 COMPLETED 退款计入实际退款支出与净现金流；PENDING 单独作为待审核负债/待办
    const completedRefund = sumAmounts(completedScopedAfterSales.map((a) => a.refundAmount));
    const pendingRefundAmount = sumAmounts(pendingScopedAfterSales.map((a) => a.refundAmount));
    const pendingRefundCount = pendingScopedAfterSales.length;
    const purchaseOutflow = sumAmounts(scopedPOs.map((p) => p.amount));
    const netCashFlow = round2(totalRevenue - completedRefund - purchaseOutflow);

    // 3. 营收与毛利率趋势（按时间桶真实聚合，完整保留负毛利率）
    const revenueCostTrend = buckets.map((bucket) => {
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
        cost,
        profit: round2(rev - cost),
      };
    });

    // 4. 收入结构环形图（按商品分类 & 按销售渠道）
    const categoryCentsMap = new Map<string, number>();
    const channelCentsMap = new Map<string, number>();
    for (const order of validScopedOrders) {
      const orderCents = toCents(order.totalAmount);
      channelCentsMap.set(
        order.channel,
        (channelCentsMap.get(order.channel) || 0) + orderCents
      );
      if (order.items.length > 0) {
        const lineWeights = order.items.map((item) => ({
          cat: item.product?.category || "其他品类",
          weight: Math.max(0, Math.round(item.quantity * toCents(item.unitPrice))),
        }));
        const totalWeight = lineWeights.reduce((sum, lw) => sum + lw.weight, 0);
        if (totalWeight > 0) {
          let allocated = 0;
          let maxIdx = 0;
          const shares = lineWeights.map((lw, idx) => {
            if (lw.weight > lineWeights[maxIdx].weight) maxIdx = idx;
            const share = Math.floor((orderCents * lw.weight) / totalWeight);
            allocated += share;
            return share;
          });
          shares[maxIdx] += orderCents - allocated;
          lineWeights.forEach((lw, idx) => {
            categoryCentsMap.set(lw.cat, (categoryCentsMap.get(lw.cat) || 0) + shares[idx]);
          });
        } else {
          const fallbackCat = lineWeights[0]?.cat || "其他品类";
          categoryCentsMap.set(
            fallbackCat,
            (categoryCentsMap.get(fallbackCat) || 0) + orderCents
          );
        }
      } else {
        categoryCentsMap.set(
          "其他品类",
          (categoryCentsMap.get("其他品类") || 0) + orderCents
        );
      }
    }

    const revenueByCategory = Array.from(categoryCentsMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, cents], idx) => ({
        label,
        value: fromCents(cents),
        color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
      }));

    const revenueByChannel = Array.from(channelCentsMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, cents], idx) => ({
        label,
        value: fromCents(cents),
        color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
      }));

    // 5. 应收账款账龄分析（扣除已完成退款后的剩余应收，整数分计算；全额退款即使仍为 PENDING_SHIP 也计 0 且不入账龄/催收；待审退款不扣减）
    const completedRefundCentsByOrder = buildCompletedRefundCentsByOrder(afterSales);
    const receivableOrders = orders
      .filter((o) => !["COMPLETED", "CLOSED"].includes(o.status))
      .map((o) => ({
        order: o,
        remainingCents: computeOrderReceivableCents(
          o.totalAmount,
          completedRefundCentsByOrder.get(o.id) || 0
        ),
      }))
      .filter((entry) => entry.remainingCents > 0);

    const agingBuckets = [
      { range: "0-30天", minDays: 0, maxDays: 30, color: "#10b981", cents: 0, count: 0 },
      { range: "31-60天", minDays: 31, maxDays: 60, color: "#3b82f6", cents: 0, count: 0 },
      { range: "61-90天", minDays: 61, maxDays: 90, color: "#f59e0b", cents: 0, count: 0 },
      { range: "90天以上", minDays: 91, maxDays: Infinity, color: "#ef4444", cents: 0, count: 0 },
    ];

    const msPerDay = 24 * 60 * 60 * 1000;
    for (const { order, remainingCents } of receivableOrders) {
      const ageDays = Math.max(0, Math.floor((now.getTime() - order.createdAt.getTime()) / msPerDay));
      const target = agingBuckets.find((b) => ageDays >= b.minDays && ageDays <= b.maxDays) || agingBuckets[0];
      target.cents += remainingCents;
      target.count += 1;
    }

    const receivableTotal = fromCents(agingBuckets.reduce((s, b) => s + b.cents, 0));
    const arAging = agingBuckets.map((b) => {
      const amountYuan = fromCents(b.cents);
      return {
        range: b.range,
        amount: toWan(amountYuan), // 万元，兼容已有前端结构
        amountYuan,
        count: b.count,
        ratio: receivableTotal > 0 ? safePercent(amountYuan, receivableTotal) : 0,
        color: b.color,
      };
    });

    // 6. 现金流趋势图（与净现金流/流水口径严格统一：仅 COMPLETED 退款计入实际流出）
    const cashFlowTrend = buckets.map((bucket) => {
      const inflow = sumAmounts(
        validScopedOrders
          .filter((o) => o.createdAt >= bucket.start && o.createdAt <= bucket.end)
          .map((o) => o.totalAmount)
      );
      const refundOut = sumAmounts(
        completedScopedAfterSales
          .filter((a) => a.updatedAt >= bucket.start && a.updatedAt <= bucket.end)
          .map((a) => a.refundAmount)
      );
      const poOut = sumAmounts(
        scopedPOs
          .filter((p) => p.createdAt >= bucket.start && p.createdAt <= bucket.end)
          .map((p) => p.amount)
      );
      const outflow = round2(refundOut + poOut);
      return {
        label: bucket.label,
        inflow,
        outflow,
        netFlow: round2(inflow - outflow),
      };
    });

    // 7. 预算执行情况（带精确偏差与偏差率）
    const enrichedBudgets = budgets.map((b) => {
      const diff = round2(b.actualAmt - b.budgetAmt);
      const diffRate = b.budgetAmt > 0 ? safePercent(diff, b.budgetAmt) : 0;
      const executionRate = b.budgetAmt > 0 ? safePercent(b.actualAmt, b.budgetAmt) : 0;
      return {
        ...b,
        budgetAmt: round2(b.budgetAmt),
        actualAmt: round2(b.actualAmt),
        diff,
        diffRate,
        executionRate,
      };
    });

    // 8. 费用报销与发票统计（按最新账期汇总真实 BudgetItem 费用科目 + Order/PO 发票口径）
    const activePeriod =
      enrichedBudgets.length > 0
        ? [...enrichedBudgets].map((b) => b.period).sort().slice(-1)[0]
        : getCurrentPeriod(now);
    const expenseSubjects = enrichedBudgets.filter(
      (b) =>
        b.period === activePeriod &&
        ["销售费用", "管理费用", "财务费用"].includes(b.subject)
    );
    const expenseBudgetTotal = sumAmounts(expenseSubjects.map((e) => e.budgetAmt));
    const expenseActualTotal = sumAmounts(expenseSubjects.map((e) => e.actualAmt));
    const completedOrders = orders.filter((o) => o.status === "COMPLETED");
    const pendingInvoiceOrders = orders.filter((o) =>
      ["PENDING_SHIP", "PARTIAL_SHIPPED", "PENDING_CONFIRM", "PENDING_AUDIT"].includes(o.status)
    );
    const outputInvoiceAmount = sumAmounts(completedOrders.map((o) => o.totalAmount));
    const pendingInvoiceAmount = sumAmounts(pendingInvoiceOrders.map((o) => o.totalAmount));
    const inputInvoiceAmount = sumAmounts(
      purchaseOrders
        .filter((p) => ["ARRIVED", "COMPLETED"].includes(p.status))
        .map((p) => p.amount)
    );

    const expenseAndInvoice = {
      activePeriod,
      expenseBudgetWan: expenseBudgetTotal,
      expenseActualWan: expenseActualTotal,
      expenseExecutionRate: safePercent(expenseActualTotal, expenseBudgetTotal),
      outputInvoiceCount: completedOrders.length,
      outputInvoiceAmount,
      pendingInvoiceCount: pendingInvoiceOrders.length,
      pendingInvoiceAmount,
      inputInvoiceCount: purchaseOrders.filter((p) => ["ARRIVED", "COMPLETED"].includes(p.status)).length,
      inputInvoiceAmount,
    };

    // 9. 动态 AI 经营洞察（基于真实 SQLite 聚合结果实时生成）
    const topCategory = revenueByCategory[0];
    const overBudgetExpenses = expenseSubjects.filter((e) => e.actualAmt > e.budgetAmt);
    const overdueAr = arAging
      .filter((a) => a.range === "61-90天" || a.range === "90天以上")
      .reduce((sum, a) => round2(sum + a.amountYuan), 0);

    const insights: string[] = [
      `所选周期内有效销售营收 ¥${totalRevenue.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}，综合毛利率 ${grossMargin.toFixed(2)}%${
        topCategory ? `，核心贡献品类为「${topCategory.label}」（¥${topCategory.value.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}）。` : "。"
      }`,
      `当前待核销应收账款（已扣减已完成退款）共 ${receivableOrders.length} 笔、合计 ¥${receivableTotal.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}${
        overdueAr > 0
          ? `，其中 61 天以上高风险账龄 ¥${overdueAr.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}，建议优先催收。`
          : "，账龄均在 60 天内，整体回款结构健康。"
      }`,
      `本期已完成退款 ¥${completedRefund.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}、已下单采购额 ¥${purchaseOutflow.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}（采购单无付款状态字段，净现金流按已下单采购额估算）；另有待审核退款负债 ${pendingRefundCount} 笔（¥${pendingRefundAmount.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}）。`,
      overBudgetExpenses.length > 0
        ? `费用预算预警：${overBudgetExpenses.map((e) => e.subject).join("、")}已超出 ${activePeriod} 预算，建议复核费用审批单。`
        : `${activePeriod} 账期三项期间费用实际执行 ${expenseActualTotal.toFixed(2)} 万元 / 预算 ${expenseBudgetTotal.toFixed(2)} 万元（执行率 ${safePercent(expenseActualTotal, expenseBudgetTotal).toFixed(1)}%），费用控制良好。`,
    ];

    return NextResponse.json({
      scope: "finance-full",
      canWriteFinance,
      range,
      updatedAt: now.toISOString(),
      summary: {
        totalRevenue,
        totalCost,
        grossProfit,
        grossMargin,
        totalRefund: completedRefund,
        completedRefund,
        pendingRefundAmount,
        pendingRefundCount,
        receivableTotal,
        purchaseOutflow,
        netCashFlow,
        cashFlowBasis: "已下单采购额估算（PurchaseOrder 暂未记录付款状态，净现金流非实付凭证）",
      },
      revenueCostTrend,
      revenueByCategory,
      revenueByChannel,
      cashFlowTrend,
      budgets: enrichedBudgets,
      arAging,
      expenseAndInvoice,
      ledger: filteredLedger,
      ledgerSummary: {
        totalIn: ledgerTotalIn,
        totalOut: ledgerTotalOut,
        netAmount: round2(ledgerTotalIn - ledgerTotalOut),
        count: filteredLedger.length,
      },
      insights,
      // 保留 marketing/page.tsx 依赖字段
      campaigns,
      reviews,
    });
  } catch (error) {
    console.error("GET /api/finance failed:", error);
    return NextResponse.json({ error: "加载财务中心数据失败，请稍后重试" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const authCheck = await requireAuthAndPermission(req, [
      "finance:write",
      "finance:*",
    ]);
    if (!authCheck.ok) return authCheck.response;
    const actorLabel = `${authCheck.auth.user.nickname || authCheck.auth.user.username} (${authCheck.auth.user.username})`;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "请求体格式无效，请提供 JSON 数据" }, { status: 400 });
    }

    const { id, budgetAmt, actualAmt, idempotencyKey } = body as {
      id?: unknown;
      budgetAmt?: unknown;
      actualAmt?: unknown;
      idempotencyKey?: unknown;
    };

    if (typeof id !== "string" || !id.trim()) {
      return NextResponse.json({ error: "缺少有效的预算科目 ID" }, { status: 400 });
    }

    const parsedBudget = parseStrictNumber(budgetAmt);
    if (parsedBudget === null || parsedBudget < 0 || parsedBudget > 1_000_000_000) {
      return NextResponse.json({ error: "预算金额必须为 0 至 10 亿之间的有效数字" }, { status: 400 });
    }

    let parsedActual: number | undefined;
    if (actualAmt !== undefined) {
      const numActual = parseStrictNumber(actualAmt);
      if (numActual === null || numActual < 0 || numActual > 1_000_000_000) {
        return NextResponse.json({ error: "实际金额必须为 0 至 10 亿之间的有效数字" }, { status: 400 });
      }
      parsedActual = round2(numActual);
    }

    const normalizedBudget = round2(parsedBudget);
    const normalizedKey =
      typeof idempotencyKey === "string" && idempotencyKey.trim()
        ? idempotencyKey.trim().slice(0, 80)
        : null;

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.budgetItem.findUnique({ where: { id: id.trim() } });
      if (!existing) {
        return { notFound: true as const };
      }

      // 幂等防重：仅在同一逻辑操作重试（携带相同 idempotencyKey）时命中去重；不同操作携带独立键不会误去重
      if (normalizedKey) {
        const dupLog = await tx.activityLog.findFirst({
          where: {
            type: "FINANCE",
            detail: { contains: `[key:${normalizedKey}]` },
          },
        });
        if (dupLog) {
          return { notFound: false as const, deduplicated: true, budget: existing };
        }
      }

      const nextActual = parsedActual !== undefined ? parsedActual : round2(existing.actualAmt);
      const isNoOp =
        toCents(existing.budgetAmt) === toCents(normalizedBudget) &&
        toCents(existing.actualAmt) === toCents(nextActual);

      if (isNoOp) {
        return { notFound: false as const, deduplicated: true, budget: existing };
      }

      const updated = await tx.budgetItem.update({
        where: { id: existing.id },
        data: {
          budgetAmt: normalizedBudget,
          ...(parsedActual !== undefined ? { actualAmt: nextActual } : {}),
        },
      });

      const keyTag = normalizedKey ? ` [key:${normalizedKey}]` : "";
      await tx.activityLog.create({
        data: {
          type: "FINANCE",
          title: "财务预算已调整",
          detail: `操作人：${actorLabel} · 科目【${existing.subject}】预算由 ${round2(existing.budgetAmt).toFixed(2)} 万调整为 ${normalizedBudget.toFixed(2)} 万${keyTag}`,
          timeLabel: formatNowTimeLabel(),
        },
      });

      return { notFound: false as const, deduplicated: false, budget: updated };
    });

    if (result.notFound) {
      return NextResponse.json({ error: "未找到对应的预算科目记录" }, { status: 404 });
    }

    const diff = round2(result.budget.actualAmt - result.budget.budgetAmt);
    const diffRate =
      result.budget.budgetAmt > 0 ? safePercent(diff, result.budget.budgetAmt) : 0;

    return NextResponse.json({
      deduplicated: result.deduplicated,
      budget: {
        ...result.budget,
        budgetAmt: round2(result.budget.budgetAmt),
        actualAmt: round2(result.budget.actualAmt),
        diff,
        diffRate,
        executionRate:
          result.budget.budgetAmt > 0
            ? safePercent(result.budget.actualAmt, result.budget.budgetAmt)
            : 0,
      },
    });
  } catch (error) {
    console.error("PATCH /api/finance failed:", error);
    return NextResponse.json({ error: "更新预算科目失败，请稍后重试" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAuthAndPermission(req, [
      "finance:write",
      "finance:*",
    ]);
    if (!authCheck.ok) return authCheck.response;
    const actorLabel = `${authCheck.auth.user.nickname || authCheck.auth.user.username} (${authCheck.auth.user.username})`;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "请求体格式无效，请提供 JSON 数据" }, { status: 400 });
    }

    const { period, subject, budgetAmt, actualAmt, yoyPercent, momPercent } = body as {
      period?: unknown;
      subject?: unknown;
      budgetAmt?: unknown;
      actualAmt?: unknown;
      yoyPercent?: unknown;
      momPercent?: unknown;
    };

    if (typeof subject !== "string" || !subject.trim()) {
      return NextResponse.json({ error: "预算科目名称不能为空" }, { status: 400 });
    }

    const normalizedPeriod =
      typeof period === "string" && period.trim() ? period.trim() : getCurrentPeriod();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(normalizedPeriod)) {
      return NextResponse.json({ error: "账期格式必须为 YYYY-MM（如 2026-12）" }, { status: 400 });
    }
    const normalizedSubject = subject.trim();
    const numBudget = parseStrictNumber(budgetAmt);
    const numActual = actualAmt === undefined ? 0 : parseStrictNumber(actualAmt);
    const numYoy = yoyPercent === undefined ? 0 : parseStrictNumber(yoyPercent);
    const numMom = momPercent === undefined ? 0 : parseStrictNumber(momPercent);

    if (
      numBudget === null ||
      numBudget < 0 ||
      numBudget > 1_000_000_000 ||
      numActual === null ||
      numActual < 0 ||
      numActual > 1_000_000_000
    ) {
      return NextResponse.json({ error: "预算金额与实际金额必须为 0 至 10 亿之间的有效数字" }, { status: 400 });
    }
    if (numYoy === null || numMom === null) {
      return NextResponse.json({ error: "同比与环比必须为有效数字" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      // 事务内防重：同一账期+科目禁止重复创建
      const duplicate = await tx.budgetItem.findFirst({
        where: { period: normalizedPeriod, subject: normalizedSubject },
      });
      if (duplicate) {
        return { duplicated: true as const, budget: duplicate };
      }

      const created = await tx.budgetItem.create({
        data: {
          period: normalizedPeriod,
          subject: normalizedSubject,
          budgetAmt: round2(numBudget),
          actualAmt: round2(numActual),
          yoyPercent: round2(numYoy),
          momPercent: round2(numMom),
        },
      });

      await tx.activityLog.create({
        data: {
          type: "FINANCE",
          title: "新增财务预算科目",
          detail: `操作人：${actorLabel} · 账期 ${normalizedPeriod} 新增科目【${normalizedSubject}】，预算 ${round2(numBudget).toFixed(2)} 万`,
          timeLabel: formatNowTimeLabel(),
        },
      });

      return { duplicated: false as const, budget: created };
    });

    if (result.duplicated) {
      return NextResponse.json(
        { error: `账期 ${normalizedPeriod} 已存在科目「${normalizedSubject}」，请勿重复创建` },
        { status: 400 }
      );
    }

    return NextResponse.json({ budget: result.budget }, { status: 201 });
  } catch (error) {
    console.error("POST /api/finance failed:", error);
    return NextResponse.json({ error: "新增预算科目失败，请稍后重试" }, { status: 500 });
  }
}
