import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  attachSessionCookie,
  AuthConfigError,
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  createSessionToken,
  getAuthRuntimeStatus,
  recordLoginFailure,
  requireAuthAndPermission,
  verifyPerAccountPassword,
} from "../_lib/auth";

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
        passcodeRequired: true,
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
        passcodeRequired: !runtime.demoLoginEnabled,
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
    passcodeRequired: !runtime.demoLoginEnabled,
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

    // 单实例防爆破限流检查（按 IP 与 IP+账号 滑动窗口）
    const limitCheck = checkLoginRateLimit(req, username);
    if (!limitCheck.allowed) {
      return NextResponse.json(
        {
          error: `登录失败次数过多，请在 ${limitCheck.retryAfterSec} 秒后重试`,
          code: "RATE_LIMITED",
          retryAfterSeconds: limitCheck.retryAfterSec,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(limitCheck.retryAfterSec),
          },
        }
      );
    }

    if (!runtime.credentialsConfigured && !runtime.demoLoginEnabled) {
      return NextResponse.json(
        {
          error: "服务端未配置按账号凭据，且演示登录未启用，拒绝登录",
          code: "AUTH_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    if (runtime.credentialsConfigured && !password) {
      return NextResponse.json({ error: "请输入该账号的独立密码" }, { status: 400 });
    }

    const userWithHash = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        nickname: true,
        role: true,
        status: true,
        passwordHash: true,
      },
    });

    if (runtime.credentialsConfigured) {
      const valid = verifyPerAccountPassword(username, password, userWithHash?.passwordHash);
      if (!valid || !userWithHash || userWithHash.status !== "ACTIVE") {
        recordLoginFailure(req, username);
        return NextResponse.json(GENERIC_LOGIN_ERROR, { status: 401 });
      }
    } else if (!userWithHash || userWithHash.status !== "ACTIVE") {
      recordLoginFailure(req, username);
      return NextResponse.json(GENERIC_LOGIN_ERROR, { status: 401 });
    }

    const user = {
      id: userWithHash.id,
      username: userWithHash.username,
      nickname: userWithHash.nickname,
      role: userWithHash.role,
      status: userWithHash.status,
    };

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
    clearLoginFailures(req, username);

    await prisma.activityLog.create({
      data: {
        type: "AUTH",
        title: "后台会话登录",
        detail: `账号 ${user.username}（角色：${user.role}，模式：${runtime.authMode}）完成身份认证并建立服务端签名会话`,
        timeLabel: "刚刚",
      },
    });

    const res = NextResponse.json({
      authenticated: true,
      authMode: runtime.authMode,
      user,
      permissions,
    });
    attachSessionCookie(res, token, req);
    return res;
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "登录请求解析失败" }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false, message: "已退出登录" });
  clearSessionCookie(res);
  return res;
}
