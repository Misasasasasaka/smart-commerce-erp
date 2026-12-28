import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";
import { formatNowLabel, parseStrictInteger } from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, ["warehouse:bins"]);
    if (!gate.ok) return gate.response;

    const warehouse = new URL(req.url).searchParams.get("warehouse")?.trim() || "";
    const where = warehouse && warehouse !== "ALL" ? { warehouse } : {};

    const bins = await prisma.warehouseBin.findMany({
      where,
      orderBy: [{ zone: "asc" }, { slot: "asc" }],
    });

    const avgUtilization =
      bins.length > 0
        ? Number((bins.reduce((sum, b) => sum + b.utilization, 0) / bins.length).toFixed(1))
        : 0;
    const highLoadCount = bins.filter((b) => b.utilization >= 80).length;
    const lowLoadCount = bins.filter((b) => b.utilization < 30).length;

    return NextResponse.json({
      bins,
      summary: {
        totalBins: bins.length,
        avgUtilization,
        highLoadCount,
        lowLoadCount,
      },
    });
  } catch (err) {
    console.error("GET /api/warehouse/bins error:", err);
    return NextResponse.json({ error: "获取库位热力图数据失败" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, ["warehouse:bins"]);
    if (!gate.ok) return gate.response;
    const operator = gate.auth.user.nickname || gate.auth.user.username;

    const body = await req.json();
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const warehouse = typeof body.warehouse === "string" ? body.warehouse.trim() : "主仓库";
    const zone = typeof body.zone === "string" ? body.zone.trim() : "";
    const slot = parseStrictInteger(body.slot);
    const utilization = parseStrictInteger(body.utilization);
    const hasSkuCount = body.skuCount !== undefined && body.skuCount !== null && body.skuCount !== "";
    const skuCount = hasSkuCount ? parseStrictInteger(body.skuCount) : undefined;

    if (utilization === null || utilization < 0 || utilization > 100) {
      return NextResponse.json({ error: "库位利用率必须为 0 到 100 之间的整数" }, { status: 400 });
    }
    if (hasSkuCount && (skuCount === null || skuCount === undefined || skuCount < 0)) {
      return NextResponse.json({ error: "SKU 数量必须为大于等于 0 的整数" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const target = id
        ? await tx.warehouseBin.findUnique({ where: { id } })
        : zone && slot !== null
          ? await tx.warehouseBin.findUnique({
              where: { warehouse_zone_slot: { warehouse, zone, slot } },
            })
          : null;

      if (!target) {
        return { error: "指定库位不存在", status: 404 as const };
      }

      const nextSkuCount =
        skuCount !== undefined && skuCount !== null ? skuCount : Math.max(0, Math.round(utilization / 4));

      const bin = await tx.warehouseBin.update({
        where: { id: target.id },
        data: {
          utilization,
          skuCount: nextSkuCount,
        },
      });

      await tx.activityLog.create({
        data: {
          type: "STOCK",
          title: "库位利用率已调整",
          detail: `${bin.warehouse} ${bin.zone}-${String(bin.slot).padStart(2, "0")} 利用率由 ${target.utilization}% 调整为 ${bin.utilization}%（存放 ${bin.skuCount} 款 SKU；操作人：${operator}）`,
          timeLabel: formatNowLabel(),
        },
      });

      const allBins = await tx.warehouseBin.findMany();
      const avgUtilization =
        allBins.length > 0
          ? Number((allBins.reduce((sum, b) => sum + b.utilization, 0) / allBins.length).toFixed(1))
          : 0;

      return { bin, avgUtilization, status: 200 as const };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      bin: result.bin,
      avgUtilization: result.avgUtilization,
    });
  } catch (err) {
    console.error("PATCH /api/warehouse/bins error:", err);
    return NextResponse.json({ error: "更新库位利用率失败" }, { status: 500 });
  }
}
