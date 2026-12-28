import { requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  formatNowLabel,
  generateBusinessNo,
  generateTrackingNo,
} from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

const SHIPPABLE_STATUSES = ["PENDING_SHIP", "PENDING_CONFIRM", "PARTIAL_SHIPPED"];

interface OrderWithItemsAndRefunds {
  id: string;
  orderNo: string;
  customerName: string;
  totalAmount: number;
  status: string;
  carrier: string | null;
  trackingNo: string | null;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    quantity: number;
    product: {
      id: string;
      skuCode: string;
      warehouse: string;
      stock: number;
    };
  }>;
  afterSales: Array<{
    id: string;
    status: string;
    refundAmount: number;
  }>;
}

function getCompletedRefundAmount(order: {
  afterSales: Array<{ status: string; refundAmount: number }>;
}): number {
  return order.afterSales
    .filter((a) => a.status === "COMPLETED")
    .reduce((sum, a) => sum + a.refundAmount, 0);
}

function isOrderFullyRefunded(order: {
  totalAmount: number;
  afterSales: Array<{ status: string; refundAmount: number }>;
}): boolean {
  const refunded = getCompletedRefundAmount(order);
  return order.totalAmount > 0 && refunded >= order.totalAmount - 0.001;
}

type ShipmentMode = "SHIPPED_REUSED_ORDER_DEDUCT" | "SHIPPED_WITH_OUTBOUND" | "BACKFILL_TRACKING";

/**
 * 事务内执行单笔订单发货或已完成订单运单补录：
 * 1. CLOSED / 全额退款 / PENDING_AUDIT 严格拦截；
 * 2. COMPLETED 且缺 trackingNo：仅补录承运商与运单号，绝不重复扣库存或写负数流水；
 * 3. 待发货订单：若 StockLedger 已有 ORDER_DEDUCT，复用原扣减并仅记录非库存变动的发货确认（ActivityLog），
 *    杜绝重复负流水；若无 ORDER_DEDUCT，则在事务内原子防负扣减 Product.stock 并写入 OUTBOUND 流水，保证余额与流水严格一致。
 */
async function executeOrderShipmentInTx(
  tx: Prisma.TransactionClient,
  order: OrderWithItemsAndRefunds,
  carrier: string,
  trackingNoInput: string,
  operator: string
): Promise<
  | {
      ok: true;
      mode: ShipmentMode;
      trackingNo: string;
      stockDeducted: boolean;
      reusedOrderDeduct: boolean;
    }
  | { ok: false; error: string; status: 400 | 409 }
> {
  if (order.trackingNo) {
    return { ok: false, error: "该订单已录入运单发货，请勿重复操作", status: 409 };
  }
  if (order.status === "CLOSED") {
    return { ok: false, error: "该订单已关闭/取消，不可发货或补录运单", status: 400 };
  }
  if (isOrderFullyRefunded(order)) {
    return { ok: false, error: "该订单已完成全额退款，禁止发货", status: 400 };
  }

  const finalTrackingNo = trackingNoInput || generateTrackingNo(carrier);

  // 分支 A：历史已完成但缺少运单号的订单（如由 /admin/orders 直接置为 COMPLETED）——仅补录物流，不扣库存、不写流水
  if (order.status === "COMPLETED") {
    const updated = await tx.order.updateMany({
      where: {
        id: order.id,
        status: "COMPLETED",
        trackingNo: null,
      },
      data: {
        carrier,
        trackingNo: finalTrackingNo,
      },
    });
    if (updated.count === 0) {
      return { ok: false, error: "订单物流信息已被其他操作更新，请刷新后重试", status: 409 };
    }

    await tx.activityLog.create({
      data: {
        type: "STOCK",
        title: "已完成订单补录运单",
        detail: `已完成订单 ${order.orderNo}（${order.customerName}）已补录 ${carrier} 运单号 ${finalTrackingNo}（仅补录物流，未重复扣减库存）`,
        timeLabel: formatNowLabel(),
      },
    });

    return {
      ok: true,
      mode: "BACKFILL_TRACKING",
      trackingNo: finalTrackingNo,
      stockDeducted: false,
      reusedOrderDeduct: true,
    };
  }

  // 分支 B：非待发货状态（如 PENDING_AUDIT）拦截
  if (!SHIPPABLE_STATUSES.includes(order.status)) {
    return { ok: false, error: "该订单尚未通过审核或状态不可发货", status: 400 };
  }

  // 乐观锁：仅更新尚未录入运单且处于可发货状态的订单
  const updatedCount = await tx.order.updateMany({
    where: {
      id: order.id,
      trackingNo: null,
      status: { in: SHIPPABLE_STATUSES },
    },
    data: {
      carrier,
      trackingNo: finalTrackingNo,
      status: "COMPLETED",
    },
  });

  if (updatedCount.count === 0) {
    return { ok: false, error: "订单状态已变更，请刷新后重试", status: 409 };
  }

  // 按 SKU 汇总订单明细数量
  const skuTotals = new Map<
    string,
    { productId: string; productName: string; warehouse: string; quantity: number }
  >();
  for (const item of order.items) {
    const prev = skuTotals.get(item.product.skuCode);
    if (prev) {
      prev.quantity += item.quantity;
    } else {
      skuTotals.set(item.product.skuCode, {
        productId: item.product.id,
        productName: item.productName,
        warehouse: item.product.warehouse,
        quantity: item.quantity,
      });
    }
  }

  // 查询该订单已存在的 ORDER_DEDUCT 或 OUTBOUND 流水，防止重复记负流水
  const existingLedgers = await tx.stockLedger.findMany({
    where: {
      refNo: order.orderNo,
      changeType: { in: ["ORDER_DEDUCT", "OUTBOUND"] },
    },
    select: { skuCode: true, changeType: true },
  });
  const alreadyDeductedSkus = new Set(existingLedgers.map((l) => l.skuCode));

  let deductedAny = false;
  let reusedAny = false;

  for (const [skuCode, agg] of Array.from(skuTotals.entries())) {
    if (alreadyDeductedSkus.has(skuCode)) {
      // 已存在 ORDER_DEDUCT（或 OUTBOUND），复用原扣减，不重复扣库存也不写第二条负数流水
      reusedAny = true;
      continue;
    }

    // 未在下单阶段写过 ORDER_DEDUCT 的渠道/线下订单：发货时真实原子扣减库存并写入 OUTBOUND 流水，保证 delta 与 balanceAfter 严格一致
    const decRes = await tx.product.updateMany({
      where: {
        id: agg.productId,
        stock: { gte: agg.quantity },
      },
      data: {
        stock: { decrement: agg.quantity },
      },
    });
    if (decRes.count === 0) {
      throw new Error(`INSUFFICIENT_STOCK:${agg.productName}:${agg.quantity}`);
    }

    const updatedProduct = await tx.product.findUniqueOrThrow({
      where: { id: agg.productId },
      select: { stock: true },
    });

    await tx.stockLedger.create({
      data: {
        ledgerNo: generateBusinessNo("SL"),
        skuCode,
        productName: agg.productName,
        warehouse: agg.warehouse,
        changeType: "OUTBOUND",
        delta: -agg.quantity,
        balanceAfter: updatedProduct.stock,
        refNo: order.orderNo,
        operator,
      },
    });
    deductedAny = true;
  }

  const mode: ShipmentMode = deductedAny
    ? "SHIPPED_WITH_OUTBOUND"
    : "SHIPPED_REUSED_ORDER_DEDUCT";

  await tx.activityLog.create({
    data: {
      type: "STOCK",
      title: deductedAny ? "订单出库发货完成" : "订单发货确认（复用下单扣减）",
      detail: deductedAny
        ? `订单 ${order.orderNo}（${order.customerName}）已通过 ${carrier} 发出，运单号 ${finalTrackingNo}，已同步扣减库存并写入出库流水`
        : `订单 ${order.orderNo}（${order.customerName}）已通过 ${carrier} 发出，运单号 ${finalTrackingNo}（库存已于下单时通过 ORDER_DEDUCT 扣减，本次仅做发货确认）`,
      timeLabel: formatNowLabel(),
    },
  });

  return {
    ok: true,
    mode,
    trackingNo: finalTrackingNo,
    stockDeducted: deductedAny,
    reusedOrderDeduct: reusedAny && !deductedAny,
  };
}

export async function GET(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["warehouse:shipment", "warehouse:read", "warehouse:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL"; // ALL | PENDING_SHIP | MISSING_TRACKING | SHIPPED | PENDING_AUDIT | BLOCKED
    const q = searchParams.get("q")?.trim() || "";

    const allOrders = await prisma.order.findMany({
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                skuCode: true,
                warehouse: true,
                stock: true,
                unit: true,
              },
            },
          },
        },
        afterSales: {
          select: {
            id: true,
            refundNo: true,
            status: true,
            refundAmount: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const enriched = allOrders.map((o) => {
      const fullRefunded = isOrderFullyRefunded(o);
      const hasPendingAfterSale = o.afterSales.some((a) => a.status === "PENDING");
      const isShipped = Boolean(o.trackingNo);
      const isMissingTracking = !o.trackingNo && o.status === "COMPLETED" && !fullRefunded;
      const isPendingShip =
        !o.trackingNo && SHIPPABLE_STATUSES.includes(o.status) && !fullRefunded;
      const isBlocked = o.status === "CLOSED" || fullRefunded;

      return {
        ...o,
        fullRefunded,
        hasPendingAfterSale,
        isShipped,
        isMissingTracking,
        isPendingShip,
        isBlocked,
      };
    });

    const items = enriched.filter((o) => {
      if (status === "PENDING_SHIP" && !o.isPendingShip) return false;
      if (status === "MISSING_TRACKING" && !o.isMissingTracking) return false;
      if (status === "SHIPPED" && !o.isShipped) return false;
      if (status === "PENDING_AUDIT" && o.status !== "PENDING_AUDIT") return false;
      if (status === "BLOCKED" && !o.isBlocked) return false;
      if (!q) return true;
      const lower = q.toLowerCase();
      return (
        o.orderNo.toLowerCase().includes(lower) ||
        o.customerName.toLowerCase().includes(lower) ||
        (o.trackingNo || "").toLowerCase().includes(lower) ||
        (o.carrier || "").toLowerCase().includes(lower) ||
        o.shippingAddr.toLowerCase().includes(lower)
      );
    });

    return NextResponse.json({
      items,
      summary: {
        totalCount: enriched.length,
        pendingShipCount: enriched.filter((o) => o.isPendingShip).length,
        missingTrackingCount: enriched.filter((o) => o.isMissingTracking).length,
        shippedCount: enriched.filter((o) => o.isShipped).length,
        pendingAuditCount: enriched.filter((o) => o.status === "PENDING_AUDIT" && !o.isBlocked).length,
        blockedCount: enriched.filter((o) => o.isBlocked).length,
      },
    });
  } catch (err) {
    console.error("GET /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "获取发货列表失败" }, { status: 500 });
  }
}

// 单笔录入运单发货 / 已完成缺运单补录（事务防重 + 与 ORDER_DEDUCT 余额流水一致）
export async function PATCH(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["warehouse:shipment", "warehouse:write", "warehouse:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const carrier =
      typeof body.carrier === "string" && body.carrier.trim() ? body.carrier.trim() : "顺丰速运";
    const trackingInput = typeof body.trackingNo === "string" ? body.trackingNo.trim() : "";
    const operator =
      typeof body.operator === "string" && body.operator.trim() ? body.operator.trim() : "陈仓管";

    if (!id) {
      return NextResponse.json({ error: "缺少订单 ID" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  skuCode: true,
                  warehouse: true,
                  stock: true,
                },
              },
            },
          },
          afterSales: {
            select: {
              id: true,
              status: true,
              refundAmount: true,
            },
          },
        },
      });

      if (!order) {
        return { error: "订单不存在", status: 404 as const };
      }

      const exec = await executeOrderShipmentInTx(tx, order, carrier, trackingInput, operator);
      if (!exec.ok) {
        return { error: exec.error, status: exec.status };
      }

      const updatedOrder = await tx.order.findUnique({
        where: { id: order.id },
        include: { items: true },
      });

      return {
        item: updatedOrder,
        mode: exec.mode,
        stockDeducted: exec.stockDeducted,
        reusedOrderDeduct: exec.reusedOrderDeduct,
        status: 200 as const,
      };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      item: result.item,
      mode: result.mode,
      stockDeducted: result.stockDeducted,
      reusedOrderDeduct: result.reusedOrderDeduct,
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("INSUFFICIENT_STOCK:")) {
      const [, productName, qty] = err.message.split(":");
      return NextResponse.json(
        { error: `商品【${productName}】当前可用库存不足 ${qty}，无法出库发货` },
        { status: 400 }
      );
    }
    console.error("PATCH /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "发货操作失败" }, { status: 500 });
  }
}

// 批量一键生成运单发货 / 批量补录缺失运单（事务内逐单校验防重 + 复用 ORDER_DEDUCT 不重扣）
export async function POST(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["warehouse:shipment", "warehouse:write", "warehouse:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const body = await req.json();
    const rawIds: unknown[] = Array.isArray(body.orderIds) ? body.orderIds : [];
    const orderIds = Array.from(
      new Set(rawIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0))
    );
    const carrier =
      typeof body.carrier === "string" && body.carrier.trim() ? body.carrier.trim() : "顺丰速运";
    const operator =
      typeof body.operator === "string" && body.operator.trim() ? body.operator.trim() : "陈仓管";

    if (orderIds.length === 0) {
      return NextResponse.json({ error: "请至少选择一笔待发货或待补录运单的订单" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({
        where: { id: { in: orderIds } },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  skuCode: true,
                  warehouse: true,
                  stock: true,
                },
              },
            },
          },
          afterSales: {
            select: {
              id: true,
              status: true,
              refundAmount: true,
            },
          },
        },
      });

      const orderMap = new Map(orders.map((o) => [o.id, o]));
      const shippedOrders: Array<{
        id: string;
        orderNo: string;
        carrier: string;
        trackingNo: string;
        mode: ShipmentMode;
        stockDeducted: boolean;
      }> = [];
      const skipped: Array<{ id: string; orderNo: string; reason: string }> = [];

      for (const orderId of orderIds) {
        const order = orderMap.get(orderId);
        if (!order) {
          skipped.push({ id: orderId, orderNo: orderId, reason: "订单不存在" });
          continue;
        }

        const exec = await executeOrderShipmentInTx(tx, order, carrier, "", operator);
        if (!exec.ok) {
          skipped.push({ id: order.id, orderNo: order.orderNo, reason: exec.error });
          continue;
        }

        shippedOrders.push({
          id: order.id,
          orderNo: order.orderNo,
          carrier,
          trackingNo: exec.trackingNo,
          mode: exec.mode,
          stockDeducted: exec.stockDeducted,
        });
      }

      return { shippedOrders, skipped };
    });

    if (result.shippedOrders.length === 0) {
      return NextResponse.json(
        {
          error: "所选订单均不符合发货或补录运单条件",
          skipped: result.skipped,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      shippedCount: result.shippedOrders.length,
      shippedOrders: result.shippedOrders,
      skipped: result.skipped,
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("INSUFFICIENT_STOCK:")) {
      const [, productName, qty] = err.message.split(":");
      return NextResponse.json(
        { error: `批量发货中断：商品【${productName}】库存不足 ${qty}，整批已回滚` },
        { status: 400 }
      );
    }
    console.error("POST /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "批量发货失败" }, { status: 500 });
  }
}
