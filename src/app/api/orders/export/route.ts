import { requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const STATUS_LABEL: Record<string, string> = {
  PENDING_AUDIT: "待审核",
  PENDING_CONFIRM: "待确认",
  PENDING_SHIP: "待发货",
  PARTIAL_SHIPPED: "部分发货",
  COMPLETED: "已完成",
  CLOSED: "已关闭",
};

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? "");
  // 防止 Excel/Sheets CSV 公式注入
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["trade:order", "orders:read", "orders:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "ALL";
    const channel = searchParams.get("channel") || "ALL";
    const paymentMethod = searchParams.get("paymentMethod") || "ALL";
    const region = searchParams.get("region") || "ALL";
    const q = searchParams.get("q")?.trim() || "";

    const where: Record<string, unknown> = {};
    if (status !== "ALL") where.status = status;
    if (channel !== "ALL") where.channel = channel;
    if (paymentMethod !== "ALL") where.paymentMethod = paymentMethod;
    if (region !== "ALL") where.region = region;
    if (q) {
      where.OR = [
        { orderNo: { contains: q } },
        { customerName: { contains: q } },
        { trackingNo: { contains: q } },
      ];
    }

    const orders = await prisma.order.findMany({
      where,
      include: { items: true, afterSales: true },
      orderBy: { createdAt: "desc" },
    });

    const headers = [
      "订单号",
      "客户名称",
      "区域",
      "渠道",
      "支付方式",
      "商品明细",
      "订单金额(元)",
      "状态",
      "物流公司",
      "物流单号",
      "收货地址",
      "关联售后数",
      "下单时间",
    ];

    const rows = orders.map((o) => {
      const itemsText = o.items
        .map((it) => `${it.productName}(${it.spec})x${it.quantity}`)
        .join("；");
      return [
        o.orderNo,
        o.customerName,
        o.region,
        o.channel,
        o.paymentMethod,
        itemsText,
        o.totalAmount.toFixed(2),
        STATUS_LABEL[o.status] || o.status,
        o.carrier || "",
        o.trackingNo || "",
        o.shippingAddr,
        o.afterSales.length,
        o.createdAt.toISOString(),
      ]
        .map(escapeCsvCell)
        .join(",");
    });

    // UTF-8 BOM 保证 Excel 打开中文不乱码
    const csv = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
    const filename = `orders-${new Date().toISOString().slice(0, 10)}.csv`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "导出订单失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
