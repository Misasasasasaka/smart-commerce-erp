import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE_NAME = "sc_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours

const globalForSecret = globalThis as unknown as {
  __smartCommerceEphemeralSessionSecret?: Buffer;
};

/**
 * 获取服务端签名密钥：
 * - 优先读取环境变量 SESSION_SECRET（长度至少 16 位）
 * - 未配置时在进程启动时生成 32 字节加密随机内存密钥（绝不使用硬编码密钥）
 */
export function getServerSigningSecret(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret.length >= 16) {
    return createHash("sha256").update(envSecret, "utf8").digest();
  }
  if (!globalForSecret.__smartCommerceEphemeralSessionSecret) {
    globalForSecret.__smartCommerceEphemeralSessionSecret = randomBytes(32);
  }
  return globalForSecret.__smartCommerceEphemeralSessionSecret;
}

export function signPayloadToken(payloadObj: Record<string, unknown>, purpose: string): string {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = createHmac("sha256", getServerSigningSecret())
    .update(`${purpose}:${payloadB64}`, "utf8")
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

export function verifyPayloadToken<T>(token: string, purpose: string): T | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = createHmac("sha256", getServerSigningSecret())
    .update(`${purpose}:${payloadB64}`, "utf8")
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const json = Buffer.from(payloadB64, "base64url").toString("utf8");
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

interface SessionPayload {
  uid: string;
  iat: number;
  exp: number;
  nonce: string;
}

export function createSessionToken(userId: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    uid: userId,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    nonce: randomBytes(8).toString("hex"),
  };
  return signPayloadToken(payload as unknown as Record<string, unknown>, "session");
}

export function attachSessionCookie(res: NextResponse, token: string, req: NextRequest): void {
  const host = req.headers.get("host") || "";
  const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: process.env.NODE_ENV === "production" && !isLocal,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export interface AuthenticatedContext {
  user: {
    id: string;
    username: string;
    nickname: string;
    role: string;
    status: string;
  };
  permissions: string[];
}

export function hasAnyRequiredPermission(
  granted: string[],
  required: string[]
): boolean {
  if (required.length === 0) return true;
  if (granted.includes("all:*")) return true;

  for (const reqPerm of required) {
    if (granted.includes(reqPerm)) return true;
    const [modulePrefix] = reqPerm.split(":");
    if (modulePrefix && granted.includes(`${modulePrefix}:*`)) {
      return true;
    }
  }
  return false;
}

/**
 * 服务端严格身份与 RBAC 权限校验：
 * - 仅信任服务端 HMAC 签名 HttpOnly Cookie（绝不信任客户端自定义 Header 或前端传参角色）
 * - 每次请求实时回查 Prisma User 与 Role 表，停用或权限变更立即生效
 * - 未登录/签名无效/会话过期 -> 401
 * - 账号已停用/角色停用/缺少权限点 -> 403
 */
export async function requireAuthAndPermission(
  req: NextRequest,
  requiredPermissions: string[]
): Promise<
  | { ok: true; auth: AuthenticatedContext }
  | { ok: false; response: NextResponse }
> {
  const rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  if (!rawToken) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "未登录，请先完成服务端身份认证", code: "UNAUTHENTICATED" },
        { status: 401 }
      ),
    };
  }

  const payload = verifyPayloadToken<SessionPayload>(rawToken, "session");
  const now = Math.floor(Date.now() / 1000);
  if (!payload || !payload.uid || typeof payload.exp !== "number" || payload.exp <= now) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "会话无效或已过期，请重新登录", code: "SESSION_INVALID" },
        { status: 401 }
      ),
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.uid },
    select: {
      id: true,
      username: true,
      nickname: true,
      role: true,
      status: true,
    },
  });

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "认证账号不存在，请重新登录", code: "UNAUTHENTICATED" },
        { status: 401 }
      ),
    };
  }

  if (user.status !== "ACTIVE") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "当前账号已被停用，拒绝访问", code: "ACCOUNT_DISABLED" },
        { status: 403 }
      ),
    };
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

  if (!hasAnyRequiredPermission(permissions, requiredPermissions)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `权限不足：当前角色 ${user.role} 缺少所需权限（${requiredPermissions.join(" 或 ")}）`,
          code: "FORBIDDEN",
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    auth: {
      user,
      permissions,
    },
  };
}

export function verifyOptionalEnvPasscode(inputPasscode: string): {
  required: boolean;
  valid: boolean;
} {
  const configured = (process.env.ERP_LOGIN_PASSCODE || "").trim();
  if (!configured) {
    return { required: false, valid: true };
  }
  const a = createHash("sha256").update(configured, "utf8").digest();
  const b = createHash("sha256").update(inputPasscode || "", "utf8").digest();
  return { required: true, valid: timingSafeEqual(a, b) };
}
