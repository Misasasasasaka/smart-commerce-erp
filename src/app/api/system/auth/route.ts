import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  attachSessionCookie,
  clearSessionCookie,
  createSessionToken,
  requireAuthAndPermission,
  verifyOptionalEnvPasscode,
} from "../_lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const passcodeRequired = Boolean((process.env.ERP_LOGIN_PASSCODE || "").trim());
  const check = await requireAuthAndPermission(req, []);
  if (!check.ok) {
    return NextResponse.json(
      {
        authenticated: false,
        passcodeRequired,
        authMode: passcodeRequired
          ? "env-passcode-signed-cookie"
          : "demo-username-signed-cookie",
        error: "未登录",
      },
      { status: 401 }
    );
  }

  return NextResponse.json({
    authenticated: true,
    passcodeRequired,
    authMode: passcodeRequired
      ? "env-passcode-signed-cookie"
      : "demo-username-signed-cookie",
    user: check.auth.user,
    permissions: check.auth.permissions,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const passcode = typeof body?.passcode === "string" ? body.passcode : "";

    if (!username) {
      return NextResponse.json({ error: "请输入登录用户名" }, { status: 400 });
    }

    const passcodeCheck = verifyOptionalEnvPasscode(passcode);
    if (passcodeCheck.required && !passcodeCheck.valid) {
      return NextResponse.json({ error: "访问口令不正确" }, { status: 401 });
    }

    if (!passcodeCheck.required && process.env.ALLOW_DEMO_LOGIN === "false") {
      return NextResponse.json(
        { error: "当前环境已关闭演示登录，请配置服务端认证口令或等待主审接入密码字段" },
        { status: 403 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        nickname: true,
        role: true,
        status: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: "账号不存在" }, { status: 401 });
    }

    if (user.status !== "ACTIVE") {
      return NextResponse.json({ error: "该账号已停用，无法登录" }, { status: 403 });
    }

    const roleRecord = await prisma.role.findUnique({
      where: { roleKey: user.role },
      select: { permissions: true, status: true },
    });

    const permissions =
      roleRecord && roleRecord.status === "ACTIVE"
        ? roleRecord.permissions
            .split(",")
            .map((p) => p.trim())
            .filter(Boolean)
        : [];

    const token = createSessionToken(user.id);

    await prisma.activityLog.create({
      data: {
        type: "AUTH",
        title: "后台会话登录",
        detail: `账号 ${user.username}（角色：${user.role}）建立了服务端签名会话`,
        timeLabel: "刚刚",
      },
    });

    const res = NextResponse.json({
      authenticated: true,
      user,
      permissions,
    });
    attachSessionCookie(res, token, req);
    return res;
  } catch {
    return NextResponse.json({ error: "登录请求解析失败" }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false, message: "已退出登录" });
  clearSessionCookie(res);
  return res;
}
