import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "@/lib/auth";
import { formatNowLabel } from "@/app/api/warehouse/_shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, [
      "procurement:supplier",
      "procurement:receive",
      "procurement:read",
      "warehouse:inventory",
    ]);
    if (!gate.ok) return gate.response;

    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim() || "";
    const category = searchParams.get("category")?.trim() || "ALL";

    const allSuppliers = await prisma.supplier.findMany({
      include: {
        purchaseOrders: {
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: [{ rating: "desc" }, { createdAt: "desc" }],
    });

    const categories = Array.from(new Set(allSuppliers.map((s) => s.category))).filter(Boolean);

    const filtered = allSuppliers.filter((s) => {
      if (category !== "ALL" && s.category !== category) return false;
      if (!q) return true;
      const lower = q.toLowerCase();
      return (
        s.name.toLowerCase().includes(lower) ||
        s.category.toLowerCase().includes(lower) ||
        s.contactName.toLowerCase().includes(lower) ||
        s.contactPhone.toLowerCase().includes(lower)
      );
    });

    const items = filtered.map((s) => {
      const totalOrders = s.purchaseOrders.length;
      const totalAmount = s.purchaseOrders.reduce((sum, po) => sum + po.amount, 0);
      const completedOrders = s.purchaseOrders.filter(
        (po) => po.status === "COMPLETED" || po.status === "ARRIVED"
      ).length;
      const pendingOrders = s.purchaseOrders.filter((po) => po.status === "PENDING_AUDIT").length;
      const inProgressOrders = s.purchaseOrders.filter((po) => po.status === "PURCHASING").length;

      return {
        ...s,
        stats: {
          totalOrders,
          totalAmount,
          completedOrders,
          pendingOrders,
          inProgressOrders,
        },
      };
    });

    const supplierCount = allSuppliers.length;
    const avgRating =
      supplierCount > 0
        ? Number((allSuppliers.reduce((sum, s) => sum + s.rating, 0) / supplierCount).toFixed(1))
        : 0;
    const avgOnTimeRate =
      supplierCount > 0
        ? Number((allSuppliers.reduce((sum, s) => sum + s.onTimeRate, 0) / supplierCount).toFixed(1))
        : 0;
    const totalPoAmount = allSuppliers.reduce(
      (sum, s) => sum + s.purchaseOrders.reduce((acc, po) => acc + po.amount, 0),
      0
    );

    return NextResponse.json({
      items,
      categories,
      summary: {
        supplierCount,
        avgRating,
        avgOnTimeRate,
        totalPoAmount,
      },
    });
  } catch (err) {
    console.error("GET /api/warehouse/suppliers error:", err);
    return NextResponse.json({ error: "获取供应商列表失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, [
      "procurement:supplier",
      "procurement:write",
    ]);
    if (!gate.ok) return gate.response;
    const operator = gate.auth.user.nickname || gate.auth.user.username;

    const body = await req.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const category = typeof body.category === "string" ? body.category.trim() : "综合供应链";
    const contactName = typeof body.contactName === "string" ? body.contactName.trim() : "";
    const contactPhone = typeof body.contactPhone === "string" ? body.contactPhone.trim() : "";
    const rating = body.rating !== undefined && body.rating !== "" ? Number(body.rating) : 95.0;
    const onTimeRate =
      body.onTimeRate !== undefined && body.onTimeRate !== "" ? Number(body.onTimeRate) : 96.0;

    if (!name) {
      return NextResponse.json({ error: "请填写供应商公司名称" }, { status: 400 });
    }
    if (!contactName) {
      return NextResponse.json({ error: "请填写联系人姓名" }, { status: 400 });
    }
    if (!contactPhone) {
      return NextResponse.json({ error: "请填写联系电话" }, { status: 400 });
    }
    if (!Number.isFinite(rating) || rating < 0 || rating > 100) {
      return NextResponse.json({ error: "综合评分须在 0 到 100 之间" }, { status: 400 });
    }
    if (!Number.isFinite(onTimeRate) || onTimeRate < 0 || onTimeRate > 100) {
      return NextResponse.json({ error: "准时交付率须在 0 到 100 之间" }, { status: 400 });
    }

    const existing = await prisma.supplier.findUnique({ where: { name } });
    if (existing) {
      return NextResponse.json({ error: "该供应商名称已存在" }, { status: 400 });
    }

    const supplier = await prisma.$transaction(async (tx) => {
      const created = await tx.supplier.create({
        data: {
          name,
          category: category || "综合供应链",
          contactName,
          contactPhone,
          rating: Number(rating.toFixed(1)),
          onTimeRate: Number(onTimeRate.toFixed(1)),
        },
        include: { purchaseOrders: true },
      });

      await tx.activityLog.create({
        data: {
          type: "PURCHASE",
          title: "新增合作供应商",
          detail: `供应商【${created.name}】（${created.category}）已入库建档（操作人：${operator}）`,
          timeLabel: formatNowLabel(),
        },
      });

      return created;
    });

    return NextResponse.json({ supplier }, { status: 201 });
  } catch (err) {
    console.error("POST /api/warehouse/suppliers error:", err);
    return NextResponse.json({ error: "新增供应商失败" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, [
      "procurement:supplier",
      "procurement:write",
    ]);
    if (!gate.ok) return gate.response;
    const operator = gate.auth.user.nickname || gate.auth.user.username;

    const body = await req.json();
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "缺少供应商 ID" }, { status: 400 });
    }

    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "供应商不存在" }, { status: 404 });
    }

    const name = typeof body.name === "string" ? body.name.trim() : existing.name;
    const category = typeof body.category === "string" ? body.category.trim() : existing.category;
    const contactName =
      typeof body.contactName === "string" ? body.contactName.trim() : existing.contactName;
    const contactPhone =
      typeof body.contactPhone === "string" ? body.contactPhone.trim() : existing.contactPhone;
    const rating =
      body.rating !== undefined && body.rating !== "" ? Number(body.rating) : existing.rating;
    const onTimeRate =
      body.onTimeRate !== undefined && body.onTimeRate !== ""
        ? Number(body.onTimeRate)
        : existing.onTimeRate;

    if (!name) {
      return NextResponse.json({ error: "供应商名称不能为空" }, { status: 400 });
    }
    if (!contactName) {
      return NextResponse.json({ error: "联系人不能为空" }, { status: 400 });
    }
    if (!contactPhone) {
      return NextResponse.json({ error: "联系电话不能为空" }, { status: 400 });
    }
    if (!Number.isFinite(rating) || rating < 0 || rating > 100) {
      return NextResponse.json({ error: "综合评分须在 0 到 100 之间" }, { status: 400 });
    }
    if (!Number.isFinite(onTimeRate) || onTimeRate < 0 || onTimeRate > 100) {
      return NextResponse.json({ error: "准时交付率须在 0 到 100 之间" }, { status: 400 });
    }

    if (name !== existing.name) {
      const conflict = await prisma.supplier.findUnique({ where: { name } });
      if (conflict) {
        return NextResponse.json({ error: "目标供应商名称已被占用" }, { status: 400 });
      }
    }

    const supplier = await prisma.$transaction(async (tx) => {
      const updated = await tx.supplier.update({
        where: { id },
        data: {
          name,
          category: category || existing.category,
          contactName,
          contactPhone,
          rating: Number(rating.toFixed(1)),
          onTimeRate: Number(onTimeRate.toFixed(1)),
        },
        include: {
          purchaseOrders: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.activityLog.create({
        data: {
          type: "PURCHASE",
          title: "更新供应商档案",
          detail: `供应商【${updated.name}】资料已更新，准时率 ${updated.onTimeRate}%（操作人：${operator}）`,
          timeLabel: formatNowLabel(),
        },
      });

      return updated;
    });

    return NextResponse.json({ supplier });
  } catch (err) {
    console.error("PATCH /api/warehouse/suppliers error:", err);
    return NextResponse.json({ error: "更新供应商信息失败" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const gate = await requireAuthAndPermission(req, [
      "procurement:supplier",
      "procurement:write",
    ]);
    if (!gate.ok) return gate.response;
    const operator = gate.auth.user.nickname || gate.auth.user.username;

    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "缺少供应商 ID" }, { status: 400 });
    }

    const existing = await prisma.supplier.findUnique({
      where: { id },
      include: { purchaseOrders: { select: { id: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "供应商不存在" }, { status: 404 });
    }
    if (existing.purchaseOrders.length > 0) {
      return NextResponse.json(
        { error: `该供应商存在 ${existing.purchaseOrders.length} 笔关联采购单，无法删除` },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.supplier.delete({ where: { id } });
      await tx.activityLog.create({
        data: {
          type: "PURCHASE",
          title: "删除供应商档案",
          detail: `供应商【${existing.name}】已删除（操作人：${operator}）`,
          timeLabel: formatNowLabel(),
        },
      });
    });
    return NextResponse.json({ deletedId: id });
  } catch (err) {
    console.error("DELETE /api/warehouse/suppliers error:", err);
    return NextResponse.json({ error: "删除供应商失败" }, { status: 500 });
  }
}
