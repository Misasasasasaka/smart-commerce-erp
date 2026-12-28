import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "../_lib/auth";

export const dynamic = "force-dynamic";

export interface PermissionGroup {
  groupKey: string;
  groupName: string;
  permissions: Array<{ code: string; label: string }>;
}

const PERMISSION_CATALOG: PermissionGroup[] = [
  {
    groupKey: "all",
    groupName: "全局超级权限",
    permissions: [{ code: "all:*", label: "全部模块超级权限" }],
  },
  {
    groupKey: "catalog",
    groupName: "商品与内容中心",
    permissions: [
      { code: "catalog:*", label: "商品中心全部权限" },
      { code: "catalog:category", label: "商品分类管理" },
      { code: "catalog:brand", label: "品牌管理" },
      { code: "catalog:product", label: "商品 SKU 维护" },
      { code: "content:*", label: "内容与营销运营" },
    ],
  },
  {
    groupKey: "procurement",
    groupName: "采购与供应商",
    permissions: [
      { code: "procurement:*", label: "采购中心全部权限" },
      { code: "procurement:supplier", label: "供应商档案维护" },
      { code: "procurement:order", label: "采购订单创建/审批" },
      { code: "procurement:receive", label: "采购到货验收" },
    ],
  },
  {
    groupKey: "warehouse",
    groupName: "仓储与库存",
    permissions: [
      { code: "warehouse:*", label: "仓储中心全部权限" },
      { code: "warehouse:stock", label: "库存查询与预警" },
      { code: "warehouse:shipment", label: "订单发货打单" },
      { code: "warehouse:ledger", label: "库存流水审计" },
    ],
  },
  {
    groupKey: "trade",
    groupName: "交易与售后",
    permissions: [
      { code: "trade:*", label: "交易中心全部权限" },
      { code: "trade:member", label: "会员管理" },
      { code: "trade:order", label: "销售订单审核" },
      { code: "trade:aftersale", label: "售后退款审核" },
      { code: "trade:review", label: "交易评价回复" },
    ],
  },
  {
    groupKey: "finance",
    groupName: "财务与分析",
    permissions: [
      { code: "finance:view", label: "查看交易流水与预算" },
      { code: "finance:reconcile", label: "财务对账与核销" },
    ],
  },
  {
    groupKey: "system",
    groupName: "系统管理与 AI",
    permissions: [
      { code: "system:user", label: "用户账号管理" },
      { code: "system:role", label: "角色权限配置" },
      { code: "system:menu", label: "菜单路由查看" },
      { code: "system:settings", label: "系统与 AI 配置" },
      { code: "ai:action", label: "AI 确认式业务写入" },
    ],
  },
];

const ROLE_KEY_REGEX = /^[A-Z][A-Z0-9_]{1,31}$/;

function isPrismaUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  if ("code" in err && (err as { code?: unknown }).code === "P2002") return true;
  if ("message" in err && typeof (err as { message?: unknown }).message === "string") {
    const msg = (err as { message: string }).message;
    if (msg.includes("Unique constraint failed") || msg.includes("UNIQUE constraint failed")) {
      return true;
    }
  }
  return false;
}

function normalizePermissions(input: unknown): string {
  const list = Array.isArray(input)
    ? input.filter((p): p is string => typeof p === "string")
    : typeof input === "string"
      ? input.split(",")
      : [];

  const cleaned = Array.from(
    new Set(
      list
        .map((p) => p.trim())
        .filter((p) => p.length > 0 && /^[a-z0-9_:*.-]+$/i.test(p))
    )
  );
  return cleaned.join(",");
}

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:role"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  try {
    const [roles, users] = await Promise.all([
      prisma.role.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.user.findMany({ select: { role: true } }),
    ]);

    const countMap = users.reduce<Record<string, number>>((acc, u) => {
      acc[u.role] = (acc[u.role] || 0) + 1;
      return acc;
    }, {});

    return NextResponse.json({
      items: roles.map((r) => ({
        ...r,
        permissionList: r.permissions
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean),
        userCount: countMap[r.roleKey] || 0,
      })),
      permissionCatalog: PERMISSION_CATALOG,
    });
  } catch {
    return NextResponse.json({ error: "获取角色列表失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:role"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  try {
    const body = await req.json();
    const roleName = typeof body?.roleName === "string" ? body.roleName.trim() : "";
    const roleKey = typeof body?.roleKey === "string" ? body.roleKey.trim().toUpperCase() : "";
    const description =
      typeof body?.description === "string" && body.description.trim()
        ? body.description.trim()
        : "自定义业务角色";
    const permissions = normalizePermissions(body?.permissions);

    if (!roleName || roleName.length > 40) {
      return NextResponse.json({ error: "角色名称不能为空且不超过 40 字" }, { status: 400 });
    }
    if (!ROLE_KEY_REGEX.test(roleKey)) {
      return NextResponse.json(
        { error: "角色标识需以大写字母开头，由 2-32 位大写字母、数字或下划线组成（如 FINANCE_AUDITOR）" },
        { status: 400 }
      );
    }
    if (!permissions) {
      return NextResponse.json({ error: "请至少为该角色勾选一个权限点" }, { status: 400 });
    }

    const role = await prisma.role.create({
      data: {
        roleName,
        roleKey,
        description,
        permissions,
        status: "ACTIVE",
      },
    });

    await prisma.activityLog.create({
      data: {
        type: "SYSTEM",
        title: "新增 RBAC 角色",
        detail: `操作人 ${authCheck.auth.user.username} 创建角色 ${role.roleName}（${role.roleKey}），权限数 ${permissions.split(",").length} 项`,
        timeLabel: "刚刚",
      },
    });

    return NextResponse.json(
      {
        item: {
          ...role,
          permissionList: role.permissions.split(",").filter(Boolean),
          userCount: 0,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (isPrismaUniqueConstraintError(err)) {
      return NextResponse.json(
        { error: "该角色标识已存在，请勿重复创建", code: "DUPLICATE_CONFLICT" },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "新增角色失败" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:role"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";

    if (!id) {
      return NextResponse.json({ error: "缺少角色 ID" }, { status: 400 });
    }

    const updateData: {
      roleName?: string;
      description?: string;
      permissions?: string;
      status?: string;
    } = {};

    if (typeof body?.roleName === "string") {
      const trimmed = body.roleName.trim();
      if (!trimmed) {
        return NextResponse.json({ error: "角色名称不能为空" }, { status: 400 });
      }
      updateData.roleName = trimmed;
    }

    if (typeof body?.description === "string") {
      updateData.description = body.description.trim();
    }

    if (body?.permissions !== undefined) {
      const normalized = normalizePermissions(body.permissions);
      if (!normalized) {
        return NextResponse.json({ error: "角色至少需保留一个权限点" }, { status: 400 });
      }
      updateData.permissions = normalized;
    }

    if (typeof body?.status === "string") {
      const nextStatus = body.status.trim().toUpperCase();
      if (nextStatus !== "ACTIVE" && nextStatus !== "DISABLED") {
        return NextResponse.json({ error: "无效的角色状态" }, { status: 400 });
      }
      updateData.status = nextStatus;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "未提供需要更新的字段" }, { status: 400 });
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const existing = await tx.role.findUnique({ where: { id } });
      if (!existing) {
        return { error: "目标角色不存在", status: 404 as const };
      }

      if (
        existing.roleKey === "ADMIN" &&
        updateData.permissions !== undefined &&
        !updateData.permissions.split(",").includes("all:*")
      ) {
        return {
          error: "超级管理员（ADMIN）必须保留 all:* 全局权限以防系统锁死",
          status: 400 as const,
        };
      }

      if (existing.roleKey === "ADMIN" && updateData.status === "DISABLED") {
        return { error: "禁止停用超级管理员（ADMIN）角色", status: 400 as const };
      }

      const role = await tx.role.update({
        where: { id },
        data: updateData,
      });
      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "更新角色权限配置",
          detail: `操作人 ${authCheck.auth.user.username} 已持久化更新角色 ${role.roleName}（${role.roleKey}）权限配置`,
          timeLabel: "刚刚",
        },
      });
      const userCount = await tx.user.count({ where: { role: role.roleKey } });
      return { role, userCount, status: 200 as const };
    });

    if ("error" in txResult) {
      return NextResponse.json({ error: txResult.error }, { status: txResult.status });
    }

    return NextResponse.json({
      item: {
        ...txResult.role,
        permissionList: txResult.role.permissions.split(",").filter(Boolean),
        userCount: txResult.userCount,
      },
    });
  } catch (err) {
    if (isPrismaUniqueConstraintError(err)) {
      return NextResponse.json(
        { error: "角色唯一标识冲突，请刷新后重试", code: "DUPLICATE_CONFLICT" },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "更新角色权限失败" }, { status: 500 });
  }
}
