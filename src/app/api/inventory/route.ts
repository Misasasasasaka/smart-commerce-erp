import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["warehouse:read", "warehouse:*"]);
  if (!authCheck.ok) return authCheck.response;

  const [products, bins, tasks] = await Promise.all([
    prisma.product.findMany({ orderBy: { stock: "asc" } }),
    prisma.warehouseBin.findMany({ orderBy: [{ zone: "asc" }, { slot: "asc" }] }),
    prisma.warehouseTask.findMany({ orderBy: { createdAt: "desc" } }),
  ]);

  const totalValue = products.reduce((s, p) => s + p.stock * (p.costPrice || p.price * 0.5), 0);
  const lowStockCount = products.filter((p) => p.stock < p.safetyStock).length;
  const avgUtilization =
    bins.length > 0
      ? Number((bins.reduce((s, b) => s + b.utilization, 0) / bins.length).toFixed(1))
      : 76.8;

  const byWarehouseMap = new Map<string, number>();
  for (const p of products) {
    const val = p.stock * (p.costPrice || p.price * 0.5);
    byWarehouseMap.set(p.warehouse, (byWarehouseMap.get(p.warehouse) || 0) + val);
  }
  const warehouseDistribution = Array.from(byWarehouseMap.entries()).map(([name, value]) => ({
    name,
    value: Math.round(value),
  }));

  return NextResponse.json({
    products,
    bins,
    tasks,
    summary: {
      totalValue,
      lowStockCount,
      avgUtilization,
      outboundCount: tasks.filter((t) => t.type === "OUTBOUND").length,
      inboundCount: tasks.filter((t) => t.type === "INBOUND").length,
    },
    warehouseDistribution,
  });
}

export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["warehouse:write", "warehouse:*"]);
  if (!authCheck.ok) return authCheck.response;

  const body = await req.json();
  const { productId, delta } = body;
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) {
    return NextResponse.json({ error: "商品不存在" }, { status: 404 });
  }
  const nextStock = Math.max(0, product.stock + Number(delta || 0));
  const updated = await prisma.product.update({
    where: { id: productId },
    data: { stock: nextStock },
  });
  return NextResponse.json({ product: updated });
}
