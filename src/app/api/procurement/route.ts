import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["procurement:read", "procurement:*"]);
  if (!authCheck.ok) return authCheck.response;

  const [purchaseOrders, suppliers] = await Promise.all([
    prisma.purchaseOrder.findMany({
      include: { supplier: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.supplier.findMany({ orderBy: { rating: "desc" } }),
  ]);

  const totalAmount = purchaseOrders.reduce((s, p) => s + p.amount, 0);
  const pendingCount = purchaseOrders.filter((p) => p.status === "PENDING_AUDIT").length;
  const avgOnTimeRate =
    suppliers.length > 0
      ? Number((suppliers.reduce((s, sp) => s + sp.onTimeRate, 0) / suppliers.length).toFixed(2))
      : 96.32;

  return NextResponse.json({
    purchaseOrders,
    suppliers,
    summary: {
      totalAmount,
      pendingCount,
      supplierCount: suppliers.length,
      avgOnTimeRate,
    },
  });
}

export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["procurement:write", "procurement:*"]);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  let supplierId = body.supplierId;
  if (!supplierId) {
    const first = await prisma.supplier.findFirst();
    supplierId = first?.id;
  }
  if (!supplierId) {
    return NextResponse.json({ error: "请先维护供应商" }, { status: 400 });
  }

  const poNo = `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 899)}`;
  const po = await prisma.purchaseOrder.create({
    data: {
      poNo,
      supplierId,
      materialName: body.materialName || "热销商品补货物料",
      category: body.category || "成衣面料",
      quantity: Number(body.quantity) || 500,
      unit: body.unit || "件",
      amount: Number(body.amount) || 25000,
      expectedDate: body.expectedDate || "2027-01-10",
      status: "PENDING_AUDIT",
    },
    include: { supplier: true },
  });

  return NextResponse.json({ purchaseOrder: po }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["procurement:write", "procurement:*"]);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const po = await prisma.purchaseOrder.update({
    where: { id: body.id },
    data: { status: body.status },
  });
  return NextResponse.json({ purchaseOrder: po });
}
