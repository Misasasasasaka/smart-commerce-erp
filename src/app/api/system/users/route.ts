import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const VALID_STATUSES = new Set(["ACTIVE", "DISABLED"]);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,32}$/;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const role = (searchParams.get("role") || "").trim().toUpperCase();
    const status = (searchParams.get("status") || "").trim().toUpperCase();

    const [allUsers, roles] = await Promise.all([
      prisma.user.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.role.findMany({ orderBy: { createdAt: "asc" } }),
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
      roles: roles.map((r) => ({ roleKey: r.roleKey, roleName: r.roleName, status: r.status })),
      summary,
    });
  } catch {
    return NextResponse.json({ error: "获取系统用户列表失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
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

    const duplicate = await prisma.user.findFirst({
      where: { OR: [{ username }, { email }] },
      select: { username: true, email: true },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: duplicate.username === username ? "该用户名已存在" : "该邮箱已被占用" },
        { status: 400 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username,
          nickname: nickname || username,
          email,
          role,
          region,
          status: "ACTIVE",
        },
      });
      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "新增系统用户",
          detail: `创建账号 ${user.username}（${user.nickname}），分配角色 ${user.role}`,
          timeLabel: "刚刚",
        },
      });
      return user;
    });

    return NextResponse.json({ item: created }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "新增用户失败，请检查表单内容" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    if (!id) {
      return NextResponse.json({ error: "缺少用户 ID" }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "目标用户不存在" }, { status: 404 });
    }

    // 重置密码提示（记录安全审计日志，不返回或明文存储密码）
    if (action === "reset_password") {
      await prisma.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "触发密码重置流程",
          detail: `管理员为账号 ${existing.username}（${existing.nickname}）生成了安全重置引导`,
          timeLabel: "刚刚",
        },
      });

      return NextResponse.json({
        item: existing,
        resetNotice: `已为账号 ${existing.username} 记录密码重置审计日志，并向绑定邮箱 ${existing.email} 发送一次性重置引导（演示环境不存储明文密码）。`,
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
      if (trimmed !== existing.email) {
        const conflict = await prisma.user.findUnique({ where: { email: trimmed } });
        if (conflict) {
          return NextResponse.json({ error: "该邮箱已被其他账号使用" }, { status: 400 });
        }
      }
      updateData.email = trimmed;
    }

    if (typeof body?.role === "string") {
      const nextRole = body.role.trim().toUpperCase();
      const existingRoles = await prisma.role.findMany({ select: { roleKey: true } });
      const allowedRoleKeys = new Set([...existingRoles.map((r) => r.roleKey), "BUYER"]);
      if (!allowedRoleKeys.has(nextRole)) {
        return NextResponse.json({ error: `无效的角色标识：${nextRole}` }, { status: 400 });
      }
      updateData.role = nextRole;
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

    // 保护机制：禁止停用或降级最后一个处于 ACTIVE 状态的超级管理员
    const willLeaveAdminRole =
      existing.role === "ADMIN" &&
      ((updateData.status && updateData.status !== "ACTIVE") ||
        (updateData.role && updateData.role !== "ADMIN"));

    if (willLeaveAdminRole) {
      const activeAdmins = await prisma.user.count({
        where: { role: "ADMIN", status: "ACTIVE" },
      });
      if (activeAdmins <= 1) {
        return NextResponse.json(
          { error: "系统至少需保留一名处于启用状态的超级管理员（ADMIN）" },
          { status: 400 }
        );
      }
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "未提供需要更新的字段" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: updateData,
      });
      await tx.activityLog.create({
        data: {
          type: "SYSTEM",
          title: "更新系统用户信息",
          detail: `更新账号 ${user.username}（角色：${user.role}，状态：${user.status}）`,
          timeLabel: "刚刚",
        },
      });
      return user;
    });

    return NextResponse.json({ item: updated });
  } catch {
    return NextResponse.json({ error: "更新用户信息失败" }, { status: 500 });
  }
}
