import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  acquireLoginAttemptSlot,
  attachSessionCookie,
  AuthConfigError,
  clearLoginFailures,
  clearSessionCookie,
  createSessionToken,
  getAuthRuntimeStatus,
  MAX_PASSWORD_LENGTH,
  MAX_USERNAME_LENGTH,
  recordLoginFailure,
  requireAuthAndPermission,
  verifyUserCredential,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

const GENERIC_LOGIN_ERROR = {
  error: "用户名或密码错误",
  code: "INVALID_CREDENTIALS",
} as const;

export async function GET(req: NextRequest) {
  const runtime = await getAuthRuntimeStatus();

  if (!runtime.sessionSecretReady) {
    return NextResponse.json(
      {
        authenticated: false,
        authReady: false,
        passwordRequired: true,
        demoLoginEnabled: false,
        authMode: runtime.authMode,
        code: "AUTH_NOT_CONFIGURED",
        error: runtime.configError,
      },
      { status: 503 }
    );
  }

  const check = await requireAuthAndPermission(req, []);
  if (!check.ok) {
    return NextResponse.json(
      {
        authenticated: false,
        authReady: runtime.authReady,
        passwordRequired: !runtime.demoLoginEnabled,
        demoLoginEnabled: runtime.demoLoginEnabled,
        authMode: runtime.authMode,
        error: runtime.authReady ? "未登录" : runtime.configError || "认证服务尚未就绪",
      },
      { status: 401 }
    );
  }

  return NextResponse.json({
    authenticated: true,
    authReady: runtime.authReady,
    passwordRequired: !runtime.demoLoginEnabled,
    demoLoginEnabled: runtime.demoLoginEnabled,
    authMode: runtime.authMode,
    user: check.auth.user,
    permissions: check.auth.permissions,
  });
}

export async function POST(req: NextRequest) {
  const runtime = await getAuthRuntimeStatus();
  if (!runtime.authReady) {
    return NextResponse.json(
      {
        error: runtime.configError || "服务端认证尚未配置完成，已按安全失败策略拒绝登录",
        code: "AUTH_NOT_CONFIGURED",
        authMode: runtime.authMode,
      },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const password =
      typeof body?.password === "string"
        ? body.password
        : typeof body?.passcode === "string"
          ? body.passcode
          : "";

    if (!username) {
      return NextResponse.json({ error: "请输入登录用户名" }, { status: 400 });
    }
    if (username.length > MAX_USERNAME_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json(
        { error: `用户名或密码长度超出限制（用户名 <= ${MAX_USERNAME_LENGTH}，密码 <= ${MAX_PASSWORD_LENGTH}）` },
        { status: 400 }
      );
    }

    const slot = acquireLoginAttemptSlot(req, username);
    if (!slot.allowed) {
      return NextResponse.json(
        {
          error: `登录请求过于频繁或失败次数过多，请在 ${slot.retryAfterSec} 秒后重试`,
          code: "RATE_LIMITED",
          retryAfterSec: slot.retryAfterSec,
        },
        {
          status: 429,
          headers: { "Retry-After": String(slot.retryAfterSec) },
        }
      );
    }

    let userRecord: {
      id: string;
      username: string;
      nickname: string;
      email: string;
      role: string;
      region: string;
      status: string;
      passwordHash: string | null;
    } | null = null;
    try {
      userRecord = await prisma.user.findUnique({
        where: { username },
        select: {
          id: true,
          username: true,
          nickname: true,
          email: true,
          role: true,
          region: true,
          status: true,
          passwordHash: true,
        },
      });

      if (runtime.credentialsConfigured) {
        if (!password) {
          recordLoginFailure(req, username);
          return NextResponse.json({ error: "请输入该账号的独立密码" }, { status: 400 });
        }
        const valid = verifyUserCredential(username, password, userRecord?.passwordHash);
        if (!valid || !userRecord) {
          recordLoginFailure(req, username);
          return NextResponse.json(GENERIC_LOGIN_ERROR, { status: 401 });
        }
      } else if (!runtime.demoLoginEnabled) {
        return NextResponse.json(
          {
            error: "服务端未配置按账号独立凭据，且演示登录未启用，拒绝登录",
            code: "AUTH_NOT_CONFIGURED",
          },
          { status: 503 }
        );
      } else if (!userRecord) {
        recordLoginFailure(req, username);
        return NextResponse.json(GENERIC_LOGIN_ERROR, { status: 401 });
      }

      if (userRecord.status !== "ACTIVE") {
        recordLoginFailure(req, username);
        return NextResponse.json(GENERIC_LOGIN_ERROR, { status: 401 });
      }

      clearLoginFailures(req, username);
    } finally {
      slot.release();
    }

    const roleRecord = await prisma.role.findUnique({
      where: { roleKey: userRecord.role },
      select: { permissions: true, status: true },
    });

    const permissions =
      roleRecord && roleRecord.status === "ACTIVE"
        ? roleRecord.permissions
            .split(",")
            .map((p) => p.trim())
            .filter(Boolean)
        : [];

    const token = createSessionToken(userRecord.id);

    await prisma.activityLog.create({
      data: {
        type: "AUTH",
        title: "服务端会话登录",
        detail: `账号 ${userRecord.username}（角色：${userRecord.role}，模式：${runtime.authMode}）完成认证`,
        timeLabel: "刚刚",
      },
    });

    const safeUser = {
      id: userRecord.id,
      username: userRecord.username,
      nickname: userRecord.nickname,
      email: userRecord.email,
      role: userRecord.role,
      region: userRecord.region,
      status: userRecord.status,
    };

    const res = NextResponse.json({
      authenticated: true,
      authMode: runtime.authMode,
      user: safeUser,
      permissions,
    });
    attachSessionCookie(res, token);
    return res;
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "登录请求解析失败" }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false, message: "已退出登录" });
  clearSessionCookie(res);
  return res;
}
