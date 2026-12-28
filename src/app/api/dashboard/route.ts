import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["dashboard:read", "dashboard:*"]);
  if (!authCheck.ok) return authCheck.response;

  const [orders, products, afterSales, purchaseOrders, activities, campaigns] = await Promise.all([
    prisma.order.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.product.findMany({ orderBy: { totalSales: "desc" } }),
    prisma.afterSale.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.purchaseOrder.findMany({ include: { supplier: true }, orderBy: { createdAt: "desc" } }),
    prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
    prisma.campaign.findMany(),
  ]);

  const totalSales = orders.reduce((s, o) => s + o.totalAmount, 0);
  const totalPurchase = purchaseOrders.reduce((s, p) => s + p.amount, 0);
  const inventoryAsset = products.reduce((s, p) => s + p.stock * (p.costPrice || p.price * 0.5), 0);
  const totalRefund = afterSales.reduce((s, a) => s + a.refundAmount, 0);

  const highStockCount = products.filter((p) => p.stock > p.safetyStock * 1.5).length;
  const lowStockCount = products.filter((p) => p.stock > 0 && p.stock < p.safetyStock).length;
  const outOfStockCount = products.filter((p) => p.stock === 0).length;

  const orderStatusCounts = {
    COMPLETED: orders.filter((o) => o.status === "COMPLETED").length,
    IN_PROGRESS: orders.filter((o) =>
      ["PENDING_AUDIT", "PENDING_CONFIRM", "PARTIAL_SHIPPED"].includes(o.status)
    ).length,
    PENDING_SHIP: orders.filter((o) => o.status === "PENDING_SHIP").length,
    CLOSED: orders.filter((o) => o.status === "CLOSED").length,
  };

  return NextResponse.json({
    kpis: {
      totalSales,
      totalPurchase,
      inventoryAsset,
      receivable: 23456700,
      totalOrders: orders.length,
      totalRefund,
    },
    stockAlerts: {
      highStockCount,
      lowStockCount,
      outOfStockCount,
      expiringCount: 5,
    },
    orderStatusCounts,
    pendingTasks: {
      ordersToShip: orderStatusCounts.PENDING_SHIP,
      poToArrive: purchaseOrders.filter((p) => p.status === "PURCHASING").length,
      afterSalesPending: afterSales.filter((a) => a.status === "PENDING").length,
      ordersToAudit: orders.filter((o) => o.status === "PENDING_AUDIT").length,
    },
    recentOrders: orders.slice(0, 5),
    activities,
    campaigns,
  });
}
