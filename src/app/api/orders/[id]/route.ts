import { hasAnyRequiredPermission, requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

interface TimelineStep {
  key: string;
  label: string;
  completed: boolean;
  current: boolean;
  time?: string;
  description?: string;
}

function buildStatusTimeline(order: {
  status: string;
  createdAt: Date;
  updatedAt: Date;
  carrier: string | null;
  trackingNo: string | null;
  afterSales: Array<{ refundNo: string; status: string; refundAmount: number; createdAt: Date }>;
}): TimelineStep[] {
  const isClosed = order.status === "CLOSED";
  const orderFlow = ["PENDING_AUDIT", "PENDING_SHIP", "PARTIAL_SHIPPED", "COMPLETED"];
  const currentIdx = orderFlow.indexOf(order.status === "PENDING_CONFIRM" ? "PENDING_AUDIT" : order.status);

  const steps: TimelineStep[] = [
    {
      key: "CREATED",
      label: "订单创建",
      completed: true,
      current: false,
      time: order.createdAt.toISOString(),
      description: "买家已下单并生成销售单据",
    },
    {
      key: "PENDING_AUDIT",
      label: "订单审核",
      completed: !isClosed && (currentIdx > 0 || order.status === "COMPLETED"),
      current: order.status === "PENDING_AUDIT" || order.status === "PENDING_CONFIRM",
      description:
        order.status === "PENDING_AUDIT" || order.status === "PENDING_CONFIRM"
          ? "等待运营审核确认"
          : "审核已完成",
    },
    {
      key: "PENDING_SHIP",
      label: "仓储待发货",
      completed: !isClosed && (currentIdx >= 2 || order.status === "COMPLETED"),
      current: order.status === "PENDING_SHIP",
      description:
        order.status === "PENDING_SHIP" ? "已进入履约队列，等待打包出库" : "已完成出库配货",
    },
    {
      key: "SHIPPED",
      label: order.status === "PARTIAL_SHIPPED" ? "部分发货" : "物流发货与签收",
      completed: !isClosed && order.status === "COMPLETED",
      current: order.status === "PARTIAL_SHIPPED" || order.status === "COMPLETED",
      time: order.carrier || order.trackingNo ? order.updatedAt.toISOString() : undefined,
      description:
        order.carrier && order.trackingNo
          ? `${order.carrier} · 单号 ${order.trackingNo}`
          : order.status === "COMPLETED"
          ? "已完成（待补录物流单号）"
          : "暂无物流单号",
    },
  ];

  if (isClosed) {
    steps.push({
      key: "CLOSED",
      label: "订单已关闭",
      completed: true,
      current: true,
      time: order.updatedAt.toISOString(),
      description:
        order.afterSales.some((a) => a.status === "COMPLETED")
          ? "因售后退款完成自动关闭"
          : "订单已取消关闭并回补库存",
    });
  }

  return steps;
}

export async function GET(
  req: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const id = context.params.id;
    const __auth = await requireAuthAndPermission(req, []);
    if (!__auth.ok) return __auth.response;
    const __isStaff = hasAnyRequiredPermission(__auth.auth.permissions, [
      "trade:order", "orders:read", "orders:*", "warehouse:shipment", "warehouse:*", "dashboard:view", "dashboard:read",
    ]);
    const requesterUserId = __isStaff ? "" : __auth.auth.user.id;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            nickname: true,
            email: true,
            region: true,
            status: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                skuCode: true,
                warehouse: true,
                stock: true,
                imageEmoji: true,
              },
            },
          },
        },
        afterSales: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: "订单不存在" }, { status: 404 });
    }

    // 买家作用域防越权查询其他买家订单（真实登录态门禁由 Agent 6 与 Master 统一接入）
    if (requesterUserId && order.userId !== requesterUserId) {
      return NextResponse.json({ error: "无权查看其他买家的订单详情" }, { status: 403 });
    }

    const [logs, stockLedgers] = await Promise.all([
      prisma.activityLog.findMany({
        where: { detail: { contains: order.orderNo } },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.stockLedger.findMany({
        where: {
          OR: [
            { refNo: order.orderNo },
            ...(order.afterSales.length > 0
              ? order.afterSales.map((a) => ({ refNo: a.refundNo }))
              : []),
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);

    const timeline = buildStatusTimeline(order);

    return NextResponse.json({
      order,
      timeline,
      logs,
      stockLedgers,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "查询订单详情失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
