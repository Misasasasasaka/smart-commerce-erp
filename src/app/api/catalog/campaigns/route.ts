export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseJsonBody, requireCatalogAuth } from "@/app/api/catalog/helpers";

const VALID_STATUSES = new Set(["进行中", "已完成", "未开始", "已暂停"]);

export async function GET(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["content:read", "content:write", "content:*"]);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim() || "";
    const status = searchParams.get("status") || "ALL";

    const where: Record<string, unknown> = {};
    if (status !== "ALL" && VALID_STATUSES.has(status)) {
      where.status = status;
    }
    if (q) {
      where.OR = [
        { name: { contains: q } },
        { dateRange: { contains: q } },
      ];
    }

    const [campaigns, allCampaigns] = await Promise.all([
      prisma.campaign.findMany({ where, orderBy: { id: "desc" } }),
      prisma.campaign.findMany(),
    ]);

    const totalBudget = allCampaigns.reduce((sum, c) => sum + c.budget, 0);
    const activeBudget = allCampaigns
      .filter((c) => c.status === "进行中")
      .reduce((sum, c) => sum + c.budget, 0);
    const completedBudget = allCampaigns
      .filter((c) => c.status === "已完成")
      .reduce((sum, c) => sum + c.budget, 0);
    const avgProgress =
      allCampaigns.length > 0
        ? Math.round(allCampaigns.reduce((sum, c) => sum + c.progress, 0) / allCampaigns.length)
        : 0;

    const summary = {
      totalCount: allCampaigns.length,
      activeCount: allCampaigns.filter((c) => c.status === "进行中").length,
      completedCount: allCampaigns.filter((c) => c.status === "已完成").length,
      pausedCount: allCampaigns.filter((c) => c.status === "已暂停").length,
      upcomingCount: allCampaigns.filter((c) => c.status === "未开始").length,
      totalBudget,
      activeBudget,
      completedBudget,
      avgProgress,
    };

    return NextResponse.json({ campaigns, summary });
  } catch (error) {
    console.error("[GET /api/catalog/campaigns]", error);
    return NextResponse.json({ error: "获取营销活动列表失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["content:write", "content:*"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const dateRange = typeof body.dateRange === "string" ? body.dateRange.trim() : "";
    const budget =
      body.budget === undefined || body.budget === null || body.budget === "" ? 0 : Number(body.budget);
    const progress =
      body.progress === undefined || body.progress === null || body.progress === "" ? 0 : Number(body.progress);
    let status = typeof body.status === "string" && VALID_STATUSES.has(body.status) ? body.status : "进行中";

    if (!name) {
      return NextResponse.json({ error: "活动名称不能为空" }, { status: 400 });
    }
    if (!dateRange) {
      return NextResponse.json({ error: "活动周期不能为空" }, { status: 400 });
    }
    if (!Number.isFinite(budget) || budget < 0) {
      return NextResponse.json({ error: "活动预算不能为负数" }, { status: 400 });
    }
    if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
      return NextResponse.json({ error: "活动进度必须为 0 到 100 之间的整数" }, { status: 400 });
    }

    if (progress === 100 && body.status === undefined) {
      status = "已完成";
    }

    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.campaign.findFirst({
        where: { name, dateRange },
      });
      if (existing) {
        throw new Error("DUPLICATE_CAMPAIGN");
      }

      const campaign = await tx.campaign.create({
        data: { name, dateRange, budget, progress, status },
      });

      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "新增营销活动",
          detail: `营销活动【${campaign.name}】已创建，预算 ¥${campaign.budget.toLocaleString()}，周期 ${campaign.dateRange}（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return campaign;
    });

    return NextResponse.json({ campaign: created }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "DUPLICATE_CAMPAIGN") {
      return NextResponse.json({ error: "相同名称与周期的营销活动已存在" }, { status: 400 });
    }
    console.error("[POST /api/catalog/campaigns]", error);
    return NextResponse.json({ error: "创建营销活动失败" }, { status: 500 });
  }
}

async function handleUpdate(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["content:write", "content:*"]);
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "缺少营销活动 ID" }, { status: 400 });
    }

    const name = body.name !== undefined ? String(body.name).trim() : undefined;
    const dateRange = body.dateRange !== undefined ? String(body.dateRange).trim() : undefined;
    const budget =
      body.budget !== undefined
        ? body.budget === null || body.budget === ""
          ? NaN
          : Number(body.budget)
        : undefined;
    const progress =
      body.progress !== undefined
        ? body.progress === null || body.progress === ""
          ? NaN
          : Number(body.progress)
        : undefined;
    const status = body.status !== undefined ? String(body.status) : undefined;

    if (name !== undefined && !name) {
      return NextResponse.json({ error: "活动名称不能为空" }, { status: 400 });
    }
    if (dateRange !== undefined && !dateRange) {
      return NextResponse.json({ error: "活动周期不能为空" }, { status: 400 });
    }
    if (budget !== undefined && (!Number.isFinite(budget) || budget < 0)) {
      return NextResponse.json({ error: "活动预算不能为负数" }, { status: 400 });
    }
    if (progress !== undefined && (!Number.isInteger(progress) || progress < 0 || progress > 100)) {
      return NextResponse.json({ error: "活动进度必须为 0 到 100 之间的整数" }, { status: 400 });
    }
    if (status !== undefined && !VALID_STATUSES.has(status)) {
      return NextResponse.json({ error: "活动状态不合法" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.campaign.findUnique({ where: { id } });
      if (!current) {
        throw new Error("NOT_FOUND");
      }

      const nextName = name ?? current.name;
      const nextDateRange = dateRange ?? current.dateRange;
      if (nextName !== current.name || nextDateRange !== current.dateRange) {
        const dup = await tx.campaign.findFirst({
          where: { name: nextName, dateRange: nextDateRange, NOT: { id } },
        });
        if (dup) throw new Error("DUPLICATE_CAMPAIGN");
      }

      const nextStatus =
        status !== undefined
          ? status
          : progress === 100
          ? "已完成"
          : progress !== undefined && current.status === "已完成" && progress < 100
          ? "进行中"
          : current.status;

      const nextProgress =
        progress !== undefined
          ? progress
          : status === "已完成"
          ? 100
          : current.progress;

      const campaign = await tx.campaign.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(dateRange !== undefined ? { dateRange } : {}),
          ...(budget !== undefined ? { budget } : {}),
          progress: nextProgress,
          status: nextStatus,
        },
      });

      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "更新营销活动",
          detail: `营销活动【${campaign.name}】状态更新为 ${campaign.status}（进度 ${campaign.progress}%，操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });

      return campaign;
    });

    return NextResponse.json({ campaign: updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NOT_FOUND") {
        return NextResponse.json({ error: "营销活动不存在" }, { status: 404 });
      }
      if (error.message === "DUPLICATE_CAMPAIGN") {
        return NextResponse.json({ error: "相同名称与周期的营销活动已存在" }, { status: 400 });
      }
    }
    console.error("[PUT/PATCH /api/catalog/campaigns]", error);
    return NextResponse.json({ error: "更新营销活动失败" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  return handleUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleUpdate(req);
}

export async function DELETE(req: NextRequest) {
  const auth = await requireCatalogAuth(req, ["content:delete", "content:write", "content:*"]);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    let id = searchParams.get("id")?.trim() || "";
    if (!id) {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return parsed.response;
      id = typeof parsed.data.id === "string" ? parsed.data.id.trim() : "";
    }
    if (!id) {
      return NextResponse.json({ error: "缺少营销活动 ID" }, { status: 400 });
    }

    const deleted = await prisma.$transaction(async (tx) => {
      const current = await tx.campaign.findUnique({ where: { id } });
      if (!current) {
        throw new Error("NOT_FOUND");
      }
      await tx.campaign.delete({ where: { id } });
      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "删除营销活动",
          detail: `已删除营销活动【${current.name}】（操作人：${auth.actor}）`,
          timeLabel: "刚刚",
        },
      });
      return current;
    });

    return NextResponse.json({ deleted: true, id: deleted.id });
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "营销活动不存在" }, { status: 404 });
    }
    console.error("[DELETE /api/catalog/campaigns]", error);
    return NextResponse.json({ error: "删除营销活动失败" }, { status: 500 });
  }
}
