import { prisma } from "./prisma";
import { formatCurrency } from "./format";

export interface BusinessSnapshot {
  totalOrders: number;
  totalSales: number;
  pendingShipOrders: number;
  pendingAuditOrders: number;
  lowStockProducts: Array<{
    skuCode: string;
    name: string;
    stock: number;
    safetyStock: number;
    suggestedRestock: number;
    warehouse: string;
  }>;
  pendingAfterSales: Array<{
    refundNo: string;
    productName: string;
    refundAmount: number;
    reason: string;
  }>;
  totalRefundAmount: number;
  budgetSummary: Array<{
    subject: string;
    budgetAmt: number;
    actualAmt: number;
    variancePct: number;
  }>;
  topProducts: Array<{
    name: string;
    price: number;
    totalSales: number;
    stock: number;
  }>;
}

export async function collectBusinessSnapshot(): Promise<BusinessSnapshot> {
  const [orders, products, afterSales, budgets] = await Promise.all([
    prisma.order.findMany(),
    prisma.product.findMany({ orderBy: { totalSales: "desc" } }),
    prisma.afterSale.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.budgetItem.findMany(),
  ]);

  const totalSales = orders.reduce((sum, o) => sum + o.totalAmount, 0);
  const pendingShipOrders = orders.filter((o) => o.status === "PENDING_SHIP").length;
  const pendingAuditOrders = orders.filter((o) => o.status === "PENDING_AUDIT").length;

  const lowStockProducts = products
    .filter((p) => p.stock < p.safetyStock)
    .map((p) => ({
      skuCode: p.skuCode,
      name: p.name,
      stock: p.stock,
      safetyStock: p.safetyStock,
      suggestedRestock: Math.max(p.safetyStock * 2 - p.stock, 100),
      warehouse: p.warehouse,
    }));

  const pendingAfterSales = afterSales
    .filter((a) => a.status === "PENDING")
    .map((a) => ({
      refundNo: a.refundNo,
      productName: a.productName,
      refundAmount: a.refundAmount,
      reason: a.reason,
    }));

  const totalRefundAmount = afterSales.reduce((sum, a) => sum + a.refundAmount, 0);

  const budgetSummary = budgets.map((b) => ({
    subject: b.subject,
    budgetAmt: b.budgetAmt,
    actualAmt: b.actualAmt,
    variancePct: Number((((b.actualAmt - b.budgetAmt) / b.budgetAmt) * 100).toFixed(2)),
  }));

  return {
    totalOrders: orders.length,
    totalSales,
    pendingShipOrders,
    pendingAuditOrders,
    lowStockProducts,
    pendingAfterSales,
    totalRefundAmount,
    budgetSummary,
    topProducts: products.slice(0, 5).map((p) => ({
      name: p.name,
      price: p.price,
      totalSales: p.totalSales,
      stock: p.stock,
    })),
  };
}

export function buildLocalAiReply(
  question: string,
  pageContext: string,
  snapshot: BusinessSnapshot
): { answer: string; cards?: Array<{ label: string; value: string; hint?: string }> } {
  const q = question.toLowerCase();

  if (q.includes("库存") || q.includes("补货") || q.includes("缺货") || q.includes("预警")) {
    const lines = snapshot.lowStockProducts.map(
      (p, idx) =>
        `${idx + 1}. **${p.name}**（${p.warehouse}）：当前库存 ${p.stock}，安全线 ${p.safetyStock}，建议补货 **${p.suggestedRestock} 件**`
    );
    return {
      answer:
        lines.length > 0
          ? `实时检索数据库发现 **${lines.length} 款商品低于安全库存**：\n\n${lines.join("\n")}\n\n建议优先对缺货或库存低于 50% 安全线的 SKU 发起采购申请，避免大促期间断货。`
          : "当前所有在售商品库存均高于安全库存线，仓储状态健康。",
      cards: snapshot.lowStockProducts.slice(0, 3).map((p) => ({
        label: p.name,
        value: `${p.stock} / ${p.safetyStock}`,
        hint: `建议补货 +${p.suggestedRestock}`,
      })),
    };
  }

  if (q.includes("售后") || q.includes("退款") || q.includes("退货")) {
    const pendingList = snapshot.pendingAfterSales
      .map(
        (a, i) =>
          `${i + 1}. \`${a.refundNo}\` · **${a.productName}**（${formatCurrency(a.refundAmount)}）：${a.reason}`
      )
      .join("\n");
    return {
      answer: `当前售后中心共有 **${snapshot.pendingAfterSales.length} 笔待审核退款**，累计售后总额 **${formatCurrency(snapshot.totalRefundAmount)}**：\n\n${pendingList || "暂无待审核售后单。"}\n\n**审核建议**：未发货前“多拍/错拍”类仅退款可优先快速通过；鞋服尺码类退货建议在详情页强化尺码对照表以降低退货率。`,
      cards: [
        { label: "待审核售后", value: `${snapshot.pendingAfterSales.length} 笔` },
        { label: "售后总金额", value: formatCurrency(snapshot.totalRefundAmount) },
      ],
    };
  }

  if (q.includes("财务") || q.includes("毛利") || q.includes("营收") || q.includes("预算") || q.includes("利润")) {
    const rev = snapshot.budgetSummary.find((b) => b.subject === "营业收入");
    const profit = snapshot.budgetSummary.find((b) => b.subject === "净利润");
    const gross = snapshot.budgetSummary.find((b) => b.subject === "毛利");
    return {
      answer: `本月财务预算执行整体超预期：\n- **营业收入**：实际 ¥${rev?.actualAmt ?? 3268.88} 万（较预算 +${rev?.variancePct ?? 8.96}%）\n- **毛利**：实际 ¥${gross?.actualAmt ?? 935.73} 万（较预算 +${gross?.variancePct ?? 11.4}%）\n- **净利润**：实际 ¥${profit?.actualAmt ?? 548.2} 万（较预算 +${profit?.variancePct ?? 30.52}%）\n\n费用端（销售/管理/财务费用）均控制在预算以内，建议重点跟进 61 天以上应收账款回款进度。`,
      cards: [
        { label: "本月营收", value: `¥${rev?.actualAmt ?? 3268.88}万`, hint: `预算偏差 +${rev?.variancePct ?? 8.96}%` },
        { label: "本月净利润", value: `¥${profit?.actualAmt ?? 548.2}万`, hint: `预算偏差 +${profit?.variancePct ?? 30.52}%` },
      ],
    };
  }

  if (q.includes("文案") || q.includes("卖点") || q.includes("标题")) {
    const top = snapshot.topProducts[0];
    return {
      answer: `基于当前热销商品 **${top?.name ?? "复古擦色小皮鞋"}** 为你生成一组高转化电商文案：\n\n- **主标题**：【手工擦色】头层软牛皮复古小皮鞋｜厚底显高防滑通勤百搭款\n- **核心卖点**：① 精选头层软牛皮，久穿不磨脚；② 轻量缓震橡胶底，全天暴走无压力；③ 经典英伦擦色质感，牛仔裤/半裙轻松驾驭\n- **促销引导语**：年终双旦限时立减 ¥80，下单享 7 天无理由退换与运费险！`,
    };
  }

  return {
    answer: `你好！我是智联云 **AI 智能经营助手**（当前页面：\`${pageContext || "工作台总览"}\`）。基于平台实时数据库为你汇报今日核心动态：\n\n- **销售概况**：累计订单 **${snapshot.totalOrders} 笔**，交易总额 **${formatCurrency(snapshot.totalSales)}**，待发货 **${snapshot.pendingShipOrders} 笔**、待审核 **${snapshot.pendingAuditOrders} 笔**。\n- **风险提醒**：目前有 **${snapshot.lowStockProducts.length} 款商品低于安全库存**，以及 **${snapshot.pendingAfterSales.length} 笔售后退款**待审核。\n\n你可以直接问我：“哪些商品需要补货？”、“帮我分析本月财务预算执行”、“查看待审核售后订单”或“生成热销商品卖点文案”。`,
    cards: [
      { label: "实时订单总额", value: formatCurrency(snapshot.totalSales, false), hint: `共 ${snapshot.totalOrders} 笔` },
      { label: "低库存预警", value: `${snapshot.lowStockProducts.length} 款`, hint: "建议尽快补货" },
      { label: "待审售后", value: `${snapshot.pendingAfterSales.length} 笔`, hint: "点击售后页处理" },
    ],
  };
}
