import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * 与 Agent 6（src/app/api/system/_lib/auth.ts）保持 100% 协议兼容的签名会话工具：
 * - Cookie 名：sc_session（HttpOnly + SameSite=Lax + Path=/）
 * - 密钥派生：优先 SHA256(SESSION_SECRET)（>=16位），否则共享进程级随机内存密钥
 * - 签名载荷：base64url(JSON).base64url(HMAC-SHA256("session:" + payloadB64))
 * 待主审合入 PR #1 后，可由主审统一抽离至 src/lib/session.ts 供系统与商城共享。
 */
export const SESSION_COOKIE_NAME = "sc_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60;

const globalForSecret = globalThis as unknown as {
  __smartCommerceEphemeralSessionSecret?: Buffer;
};

function getServerSigningSecret(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret.length >= 16) {
    return createHash("sha256").update(envSecret, "utf8").digest();
  }
  if (!globalForSecret.__smartCommerceEphemeralSessionSecret) {
    globalForSecret.__smartCommerceEphemeralSessionSecret = randomBytes(32);
  }
  return globalForSecret.__smartCommerceEphemeralSessionSecret;
}

interface SessionPayload {
  uid: string;
  iat: number;
  exp: number;
  nonce: string;
}

export function createBuyerSessionToken(userId: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    uid: userId,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    nonce: randomBytes(8).toString("hex"),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getServerSigningSecret())
    .update(`session:${payloadB64}`, "utf8")
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = createHmac("sha256", getServerSigningSecret())
    .update(`session:${payloadB64}`, "utf8")
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed?.uid || typeof parsed.exp !== "number" || parsed.exp <= now) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function attachBuyerSessionCookie(
  res: NextResponse,
  token: string,
  req: NextRequest
): void {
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

export function clearBuyerSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export interface SessionBuyer {
  id: string;
  username: string;
  nickname: string;
  region: string;
  role: string;
  status: string;
}

/**
 * 严格校验服务端签名 HttpOnly Cookie，绝不信任客户端传参 userId / Header。
 */
export async function requireSignedBuyerSession(
  req: NextRequest
): Promise<
  | { ok: true; buyer: SessionBuyer }
  | { ok: false; response: NextResponse }
> {
  const rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  if (!rawToken) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "请先登录买家账号后再操作", code: "UNAUTHENTICATED" },
        { status: 401 }
      ),
    };
  }

  const payload = verifySessionToken(rawToken);
  if (!payload) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "登录会话无效或已过期，请重新登录", code: "SESSION_INVALID" },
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
      region: true,
      role: true,
      status: true,
    },
  });

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "账号不存在，请重新登录", code: "UNAUTHENTICATED" },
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

  return { ok: true, buyer: user };
}
