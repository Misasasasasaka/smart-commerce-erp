import { requireAuthAndPermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { escapeCsvCell } from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

const CHANGE_TYPE_CN: Record<string, string> = {
  INBOUND: "采购入库",
  OUTBOUND: "出库发货",
  ORDER_DEDUCT: "订单扣减",
  ADJUST: "盘点调账",
};

export async function GET(req: NextRequest) {
  const __auth = await requireAuthAndPermission(req, ["warehouse:ledger", "warehouse:stock", "warehouse:read", "warehouse:*"]);
  if (!__auth.ok) return __auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const changeType = searchParams.get("changeType") || "ALL";
    const warehouse = searchParams.get("warehouse") || "ALL";
    const q = searchParams.get("q")?.trim() || "";
    const format = searchParams.get("format") || "json";

    const allItems = await prisma.stockLedger.findMany({
      orderBy: { createdAt: "desc" },
    });

    const warehouses = Array.from(new Set(allItems.map((i) => i.warehouse))).filter(Boolean);

    const items = allItems.filter((row) => {
      if (changeType !== "ALL" && row.changeType !== changeType) return false;
      if (warehouse !== "ALL" && row.warehouse !== warehouse) return false;
      if (!q) return true;
      const lower = q.toLowerCase();
      return (
        row.ledgerNo.toLowerCase().includes(lower) ||
        row.skuCode.toLowerCase().includes(lower) ||
        row.productName.toLowerCase().includes(lower) ||
        row.refNo.toLowerCase().includes(lower) ||
        row.operator.toLowerCase().includes(lower)
      );
    });

    if (format === "csv") {
      const header = [
        "流水单号",
        "SKU编码",
        "商品名称",
        "仓库",
        "变动类型",
        "变动数量",
        "变动后结存",
        "关联业务单号",
        "操作人",
        "记录时间",
      ];

      const lines = [
        header.map((col) => escapeCsvCell(col)).join(","),
        ...items.map((row) =>
          [
            escapeCsvCell(row.ledgerNo),
            escapeCsvCell(row.skuCode),
            escapeCsvCell(row.productName),
            escapeCsvCell(row.warehouse),
            escapeCsvCell(CHANGE_TYPE_CN[row.changeType] || row.changeType),
            escapeCsvCell(row.delta),
            escapeCsvCell(row.balanceAfter),
            escapeCsvCell(row.refNo),
            escapeCsvCell(row.operator),
            escapeCsvCell(row.createdAt.toISOString()),
          ].join(",")
        ),
      ];

      const csvBody = `\uFEFF${lines.join("\r\n")}`;
      const fileDate = new Date().toISOString().slice(0, 10);
      return new NextResponse(csvBody, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="stock-ledger-${fileDate}.csv"`,
        },
      });
    }

    const inboundTotal = items
      .filter((i) => i.changeType === "INBOUND")
      .reduce((s, i) => s + i.delta, 0);
    const outboundTotal = items
      .filter((i) => i.changeType === "OUTBOUND")
      .reduce((s, i) => s + Math.abs(i.delta), 0);
    const orderDeductTotal = items
      .filter((i) => i.changeType === "ORDER_DEDUCT")
      .reduce((s, i) => s + Math.abs(i.delta), 0);
    const adjustNet = items
      .filter((i) => i.changeType === "ADJUST")
      .reduce((s, i) => s + i.delta, 0);

    return NextResponse.json({
      items,
      warehouses,
      summary: {
        totalCount: items.length,
        allCount: allItems.length,
        inboundTotal,
        outboundTotal,
        orderDeductTotal,
        adjustNet,
      },
    });
  } catch (err) {
    console.error("GET /api/warehouse/stock-ledger error:", err);
    return NextResponse.json({ error: "获取库存流水失败" }, { status: 500 });
  }
}
