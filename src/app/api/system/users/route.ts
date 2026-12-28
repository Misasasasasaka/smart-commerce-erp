import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthAndPermission } from "../_lib/auth";

export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set(["ACTIVE", "DISABLED"]);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,32}$/;

const USER_PUBLIC_SELECT = {
  id: true,
  username: true,
  nickname: true,
  email: true,
  role: true,
  region: true,
  status: true,
  createdAt: true,
} as const;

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

export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:user"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  try {
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const role = (searchParams.get("role") || "").trim().toUpperCase();
    const status = (searchParams.get("status") || "").trim().toUpperCase();

    const [allUsers, roles] = await Promise.all([
      prisma.user.findMany({
        select: USER_PUBLIC_SELECT,
        orderBy: { createdAt: "desc" },
      }),
      prisma.role.findMany({
        select: { roleKey: true, roleName: true, status: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const filtered = allUsers.filter((u) => {
      if (role && role !== "ALL" && u.role !== role) return false;
      if (status && status !== "ALL" && u.status !== status) return false;
      if (search) {
        const target = `${u.username} ${u.nickname} ${u.email} ${u.region}`.toLowerCase();
        if (!target.includes(search)) return false;
      }
      return true;
    });

    const summary = {
      total: allUsers.length,
      active: allUsers.filter((u) => u.status === "ACTIVE").length,
      disabled: allUsers.filter((u) => u.status === "DISABLED").length,
      staff: allUsers.filter((u) => u.role !== "BUYER").length,
    };

    return NextResponse.json({
      items: filtered,
      roles,
      summary,
    });
  } catch {
    return NextResponse.json({ error: "获取系统用户列表失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:user"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  try {
    const body = await req.json();
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const nickname = typeof body?.nickname === "string" ? body.nickname.trim() : "";
    const emailInput = typeof body?.email === "string" ? body.email.trim() : "";
    const role = typeof body?.role === "string" ? body.role.trim().toUpperCase() : "OPERATOR";
    const region = typeof body?.region === "string" && body.region.trim() ? body.region.trim() : "华东区";

    if (!USERNAME_REGEX.test(username)) {
      return NextResponse.json(
        { error: "用户名需为 3-32 位字母、数字、下划线或点号" },
        { status: 400 }
      );
    }

    const email = emailInput || `${username}@smartcommerce.local`;
    if (!EMAIL_REGEX.test(email)) {
      return NextResponse.json({ error: "请输入有效的邮箱地址" }, { status: 400 });
    }

    const existingRoles = await prisma.role.findMany({ select: { roleKey: true } });
    const allowedRoleKeys = new Set([...existingRoles.map((r) => r.roleKey), "BUYER"]);
    if (!allowedRoleKeys.has(role)) {
      return NextResponse.json({ error: `无效的角色标识：${role}` }, { status: 400 });
    }

    const user = await prisma.user.create({
      data: {
        username,
        nickname: nickname || username,
        email,
        role,
        region,
        status: "ACTIVE",
      },
      select: USER_PUBLIC_SELECT,
    });

    await prisma.activityLog.create({
      data: {
        type: "SYSTEM",
        title: "新增系统用户",
        detail: `操作人 ${authCheck.auth.user.username} 创建账号 ${user.username}（${user.nickname}），分配角色 ${user.role}`,
        timeLabel: "刚刚",
      },
    });

    return NextResponse.json({ item: user }, { status: 201 });
  } catch (err) {
    if (isPrismaUniqueConstraintError(err)) {
      return NextResponse.json(
        { error: "该用户名或邮箱已被占用，请勿重复提交", code: "DUPLICATE_CONFLICT" },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "新增用户失败，请检查表单内容" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAndPermission(req, ["system:user"]);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    if (!id) {
      return NextResponse.json({ error: "缺少用户 ID" }, { status: 400 });
    }

    // 密码重置请求：仅记录审计日志，如实说明未发送邮件、尚未实现邮件与密码存储服务
    if (action === "reset_password") {
      const existing = await prisma.user.findUnique({
        where: { id },
        select: USER_PUBLIC_SELECT,
      });
      if (!existing) {
        return NextResponse.json({ error: "目标用户不存在" }, { status: 404 });
      }

      await prisma.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "记录密码重置请求（未发送邮件）",
          detail: `操作人 ${authCheck.auth.user.username} 为账号 ${existing.username}（${existing.nickname}）提交了密码重置请求（仅记录请求，当前尚未实现邮件发送服务）`,
          timeLabel: "刚刚",
        },
      });

      return NextResponse.json({
        item: existing,
        emailSent: false,
        resetNotice: `仅记录账号 ${existing.username} 的密码重置请求至系统审计日志，未发送任何邮件（当前系统尚未实现邮件发送与密码存储功能）。`,
      });
    }

    const updateData: {
      nickname?: string;
      email?: string;
      role?: string;
      region?: string;
      status?: string;
    } = {};

    if (typeof body?.nickname === "string") {
      const trimmed = body.nickname.trim();
      if (!trimmed) {
        return NextResponse.json({ error: "姓名/昵称不能为空" }, { status: 400 });
      }
      updateData.nickname = trimmed;
    }

    if (typeof body?.email === "string") {
      const trimmed = body.email.trim();
      if (!EMAIL_REGEX.test(trimmed)) {
        return NextResponse.json({ error: "请输入有效的邮箱地址" }, { status: 400 });
      }
      updateData.email = trimmed;
    }

    if (typeof body?.role === "string") {
      updateData.role = body.role.trim().toUpperCase();
    }

    if (typeof body?.region === "string" && body.region.trim()) {
      updateData.region = body.region.trim();
    }

    if (typeof body?.status === "string") {
      const nextStatus = body.status.trim().toUpperCase();
      if (!VALID_STATUSES.has(nextStatus)) {
        return NextResponse.json({ error: "无效的账号状态" }, { status: 400 });
      }
      updateData.status = nextStatus;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "未提供需要更新的字段" }, { status: 400 });
    }

    // 所有校验（含最后一个活跃 ADMIN 防护）放入同一事务内执行
    const txResult = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id },
        select: USER_PUBLIC_SELECT,
      });
      if (!existing) {
        return { error: "目标用户不存在", status: 404 as const };
      }

      if (updateData.email && updateData.email !== existing.email) {
        const conflict = await tx.user.findUnique({
          where: { email: updateData.email },
          select: { id: true },
        });
        if (conflict) {
          return {
            error: "该邮箱已被其他账号使用",
            code: "DUPLICATE_CONFLICT",
            status: 409 as const,
          };
        }
      }

      if (updateData.role) {
        const existingRoles = await tx.role.findMany({ select: { roleKey: true } });
        const allowedRoleKeys = new Set([...existingRoles.map((r) => r.roleKey), "BUYER"]);
        if (!allowedRoleKeys.has(updateData.role)) {
          return { error: `无效的角色标识：${updateData.role}`, status: 400 as const };
        }
      }

      // 仅当目标账号当前为 ACTIVE 且角色为 ADMIN 时，校验移除管理员权限后是否仍有其他活跃 ADMIN
      const willReduceActiveAdminCount =
        existing.role === "ADMIN" &&
        existing.status === "ACTIVE" &&
        ((updateData.status !== undefined && updateData.status !== "ACTIVE") ||
          (updateData.role !== undefined && updateData.role !== "ADMIN"));

      if (willReduceActiveAdminCount) {
        const activeAdmins = await tx.user.count({
          where: { role: "ADMIN", status: "ACTIVE" },
        });
        if (activeAdmins <= 1) {
          return {
            error: "系统至少需保留一名处于启用状态的超级管理员（ADMIN）",
            status: 400 as const,
          };
        }
      }

      const updated = await tx.user.update({
        where: { id },
        data: updateData,
        select: USER_PUBLIC_SELECT,
      });

      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "更新系统用户信息",
          detail: `操作人 ${authCheck.auth.user.username} 更新账号 ${updated.username}（角色：${updated.role}，状态：${updated.status}）`,
          timeLabel: "刚刚",
        },
      });

      return { user: updated, status: 200 as const };
    });

    if ("error" in txResult) {
      return NextResponse.json(
        { error: txResult.error, ...(txResult.code ? { code: txResult.code } : {}) },
        { status: txResult.status }
      );
    }

    return NextResponse.json({ item: txResult.user });
  } catch (err) {
    if (isPrismaUniqueConstraintError(err)) {
      return NextResponse.json(
        { error: "该邮箱已被其他账号占用，请更换后重试", code: "DUPLICATE_CONFLICT" },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "更新用户信息失败" }, { status: 500 });
  }
}
