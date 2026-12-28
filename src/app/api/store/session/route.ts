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
  verifyUserCredential,
} from "@/lib/auth";
import { requireSignedBuyerSession } from "../_lib/buyer-session";

export const dynamic = "force-dynamic";

const GENERIC_LOGIN_ERROR = {
  error: "用户名或密码错误",
  code: "INVALID_CREDENTIALS",
} as const;

export async function GET(req: NextRequest) {
  try {
    const runtime = await getAuthRuntimeStatus();
    if (!runtime.sessionSecretReady) {
      return NextResponse.json(
        {
          authenticated: false,
          authReady: false,
          passwordRequired: true,
          demoLoginEnabled: false,
          buyer: null,
          demoBuyers: [],
          code: "AUTH_NOT_CONFIGURED",
          error: runtime.configError,
        },
        { status: 503 }
      );
    }

    // 仅在非生产且显式开启演示模式时暴露演示买家列表
    const demoBuyers = runtime.demoLoginEnabled
      ? await prisma.user.findMany({
          where: { role: "BUYER", status: "ACTIVE" },
          select: { username: true, nickname: true, region: true },
          orderBy: { createdAt: "asc" },
          take: 8,
        })
      : [];

    const check = await requireSignedBuyerSession(req);
    if (!check.ok) {
      return NextResponse.json({
        authenticated: false,
        authReady: runtime.authReady,
        passwordRequired: !runtime.demoLoginEnabled,
        demoLoginEnabled: runtime.demoLoginEnabled,
        buyer: null,
        demoBuyers,
      });
    }

    return NextResponse.json({
      authenticated: true,
      authReady: runtime.authReady,
      passwordRequired: !runtime.demoLoginEnabled,
      demoLoginEnabled: runtime.demoLoginEnabled,
      buyer: {
        id: check.buyer.id,
        username: check.buyer.username,
        nickname: check.buyer.nickname,
        region: check.buyer.region,
        role: check.buyer.role,
      },
      demoBuyers,
    });
  } catch {
    return NextResponse.json({ error: "获取登录状态失败" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const runtime = await getAuthRuntimeStatus();
  if (!runtime.authReady) {
    return NextResponse.json(
      {
        error: runtime.configError || "服务端认证尚未配置完成，已按安全失败策略拒绝登录",
        code: "AUTH_NOT_CONFIGURED",
      },
      { status: 503 }
    );
  }

  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求体 JSON 格式无效" }, { status: 400 });
    }

    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!username) {
      return NextResponse.json({ error: "请输入买家账号用户名" }, { status: 400 });
    }

    const rate = checkLoginRateLimit(req, username);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `登录失败次数过多，请在 ${rate.retryAfterSec} 秒后重试`,
          code: "RATE_LIMITED",
          retryAfterSec: rate.retryAfterSec,
        },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        nickname: true,
        region: true,
        role: true,
        status: true,
        passwordHash: true,
      },
    });

    if (runtime.credentialsConfigured) {
      if (!password) {
        recordLoginFailure(req, username);
        return NextResponse.json({ error: "请输入该账号的独立密码" }, { status: 400 });
      }
      const valid = verifyUserCredential(username, password, user?.passwordHash);
      if (!valid || !user || user.role !== "BUYER") {
        recordLoginFailure(req, username);
        return NextResponse.json(GENERIC_LOGIN_ERROR, { status: 401 });
      }
    } else if (!runtime.demoLoginEnabled) {
      return NextResponse.json(
        {
          error: "生产或未配置凭据环境下已禁用免密演示登录",
          code: "AUTH_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    } else if (!user || user.role !== "BUYER") {
      recordLoginFailure(req, username);
      return NextResponse.json(GENERIC_LOGIN_ERROR, { status: 401 });
    }

    if (user.status !== "ACTIVE") {
      return NextResponse.json({ error: "该买家账号已被停用" }, { status: 403 });
    }

    clearLoginFailures(req, username);
    const token = createSessionToken(user.id);
    const res = NextResponse.json({
      authenticated: true,
      buyer: {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        region: user.region,
        role: user.role,
      },
    });
    attachSessionCookie(res, token);
    return res;
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 });
    }
    return NextResponse.json({ error: "买家登录失败，请稍后重试" }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false, buyer: null });
  clearSessionCookie(res);
  return res;
}
