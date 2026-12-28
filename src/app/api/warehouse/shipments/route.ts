import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  formatNowLabel,
  generateBusinessNo,
  generateTrackingNo,
} from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

const SHIPPABLE_STATUSES = ["PENDING_SHIP", "PENDING_CONFIRM", "PARTIAL_SHIPPED"];

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL"; // ALL | PENDING_SHIP | SHIPPED | PENDING_AUDIT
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
      },
      orderBy: { createdAt: "desc" },
    });

    const isShipped = (o: (typeof allOrders)[number]) =>
      Boolean(o.trackingNo) || o.status === "COMPLETED";
    const isPendingShip = (o: (typeof allOrders)[number]) =>
      !o.trackingNo && SHIPPABLE_STATUSES.includes(o.status);

    const items = allOrders.filter((o) => {
      if (status === "PENDING_SHIP" && !isPendingShip(o)) return false;
      if (status === "SHIPPED" && !isShipped(o)) return false;
      if (status === "PENDING_AUDIT" && o.status !== "PENDING_AUDIT") return false;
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
        totalCount: allOrders.length,
        pendingShipCount: allOrders.filter(isPendingShip).length,
        shippedCount: allOrders.filter(isShipped).length,
        pendingAuditCount: allOrders.filter((o) => o.status === "PENDING_AUDIT").length,
      },
    });
  } catch (err) {
    console.error("GET /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "获取发货列表失败" }, { status: 500 });
  }
}

// 单笔录入运单发货（事务防重 + 写入出库流水与业务动态）
export async function PATCH(req: NextRequest) {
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
                  name: true,
                  warehouse: true,
                  stock: true,
                },
              },
            },
          },
        },
      });

      if (!order) {
        return { error: "订单不存在", status: 404 as const };
      }
      if (order.trackingNo || order.status === "COMPLETED") {
        return { error: "该订单已发货，请勿重复生成运单", status: 409 as const };
      }
      if (order.status === "CLOSED") {
        return { error: "该订单已关闭，无法发货", status: 400 as const };
      }
      if (!SHIPPABLE_STATUSES.includes(order.status)) {
        return { error: "该订单尚未通过审核，暂不可发货", status: 400 as const };
      }

      const finalTrackingNo = trackingInput || generateTrackingNo(carrier);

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
        return { error: "订单状态已变更，请刷新后重试", status: 409 as const };
      }

      // 按 SKU 汇总数量后幂等写入出库发货流水（下单时已预占扣减库存，此处记录出库核销流水不重复扣库存）
      const skuTotals = new Map<
        string,
        { productName: string; warehouse: string; stock: number; quantity: number }
      >();
      for (const item of order.items) {
        const prev = skuTotals.get(item.product.skuCode);
        if (prev) {
          prev.quantity += item.quantity;
        } else {
          skuTotals.set(item.product.skuCode, {
            productName: item.productName,
            warehouse: item.product.warehouse,
            stock: item.product.stock,
            quantity: item.quantity,
          });
        }
      }
      for (const [skuCode, agg] of Array.from(skuTotals.entries())) {
        const exists = await tx.stockLedger.findFirst({
          where: {
            refNo: order.orderNo,
            skuCode,
            changeType: "OUTBOUND",
          },
        });
        if (!exists) {
          await tx.stockLedger.create({
            data: {
              ledgerNo: generateBusinessNo("SL"),
              skuCode,
              productName: agg.productName,
              warehouse: agg.warehouse,
              changeType: "OUTBOUND",
              delta: -agg.quantity,
              balanceAfter: agg.stock,
              refNo: order.orderNo,
              operator,
            },
          });
        }
      }

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "订单出库发货完成",
          detail: `订单 ${order.orderNo}（${order.customerName}）已通过 ${carrier} 发出，运单号 ${finalTrackingNo}`,
          timeLabel: formatNowLabel(),
        },
      });

      const updatedOrder = await tx.order.findUnique({
        where: { id: order.id },
        include: { items: true },
      });

      return { item: updatedOrder, status: 200 as const };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ item: result.item });
  } catch (err) {
    console.error("PATCH /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "发货操作失败" }, { status: 500 });
  }
}

// 批量一键生成运单发货（事务内逐单校验防重 + 写入出库流水）
export async function POST(req: NextRequest) {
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
      return NextResponse.json({ error: "请至少选择一笔待发货订单" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({
        where: { id: { in: orderIds } },
        include: {
          items: {
            include: {
              product: {
                select: {
                  skuCode: true,
                  warehouse: true,
                  stock: true,
                },
              },
            },
          },
        },
      });

      const orderMap = new Map(orders.map((o) => [o.id, o]));
      const shippedOrders: Array<{ id: string; orderNo: string; carrier: string; trackingNo: string }> =
        [];
      const skipped: Array<{ id: string; orderNo: string; reason: string }> = [];

      for (const orderId of orderIds) {
        const order = orderMap.get(orderId);
        if (!order) {
          skipped.push({ id: orderId, orderNo: orderId, reason: "订单不存在" });
          continue;
        }
        if (order.trackingNo || order.status === "COMPLETED") {
          skipped.push({ id: order.id, orderNo: order.orderNo, reason: "已发货" });
          continue;
        }
        if (!SHIPPABLE_STATUSES.includes(order.status)) {
          skipped.push({ id: order.id, orderNo: order.orderNo, reason: "未审核或状态不可发货" });
          continue;
        }

        const trackingNo = generateTrackingNo(carrier);
        const updatedCount = await tx.order.updateMany({
          where: {
            id: order.id,
            trackingNo: null,
            status: { in: SHIPPABLE_STATUSES },
          },
          data: {
            carrier,
            trackingNo,
            status: "COMPLETED",
          },
        });

        if (updatedCount.count === 0) {
          skipped.push({ id: order.id, orderNo: order.orderNo, reason: "并发状态已变更" });
          continue;
        }

        const skuTotals = new Map<
          string,
          { productName: string; warehouse: string; stock: number; quantity: number }
        >();
        for (const item of order.items) {
          const prev = skuTotals.get(item.product.skuCode);
          if (prev) {
            prev.quantity += item.quantity;
          } else {
            skuTotals.set(item.product.skuCode, {
              productName: item.productName,
              warehouse: item.product.warehouse,
              stock: item.product.stock,
              quantity: item.quantity,
            });
          }
        }
        for (const [skuCode, agg] of Array.from(skuTotals.entries())) {
          const exists = await tx.stockLedger.findFirst({
            where: {
              refNo: order.orderNo,
              skuCode,
              changeType: "OUTBOUND",
            },
          });
          if (!exists) {
            await tx.stockLedger.create({
              data: {
                ledgerNo: generateBusinessNo("SL"),
                skuCode,
                productName: agg.productName,
                warehouse: agg.warehouse,
                changeType: "OUTBOUND",
                delta: -agg.quantity,
                balanceAfter: agg.stock,
                refNo: order.orderNo,
                operator,
              },
            });
          }
        }

        shippedOrders.push({
          id: order.id,
          orderNo: order.orderNo,
          carrier,
          trackingNo,
        });
      }

      if (shippedOrders.length > 0) {
        await tx.activityLog.create({
          data: {
            type: "STOCK",
            title: "批量出库发货完成",
            detail: `批量发出 ${shippedOrders.length} 笔订单（${carrier}）：${shippedOrders
              .map((o) => o.orderNo)
              .join("、")}`,
            timeLabel: formatNowLabel(),
          },
        });
      }

      return { shippedOrders, skipped };
    });

    if (result.shippedOrders.length === 0) {
      return NextResponse.json(
        {
          error: "所选订单均不符合待发货条件",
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
    console.error("POST /api/warehouse/shipments error:", err);
    return NextResponse.json({ error: "批量发货失败" }, { status: 500 });
  }
}
