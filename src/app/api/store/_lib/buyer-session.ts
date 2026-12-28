import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE_NAME = "sc_session";
export const MIN_PRODUCTION_SESSION_SECRET_LEN = 32;
export const MIN_DEV_SESSION_SECRET_LEN = 16;

const globalForSecret = globalThis as unknown as {
  __smartCommerceDevOnlySessionSecret?: Buffer;
};

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * 读取服务端会话验签密钥（与主审 PR #7 src/lib/auth.ts 100% 字节级兼容，且生产环境严格 fail-closed）：
 * - 生产环境必须配置 >= 32 字符的 SESSION_SECRET，缺失或过短时拒绝服务（503 AUTH_NOT_CONFIGURED）。
 * - 非生产环境优先使用 SESSION_SECRET（>= 16 字符），与主审 #7 共享同一派生算法。
 * - 本文件仅保留只读验签（不提供任何独立签发会话能力），待主审 PR #7 合入 main 后直接替换为
 *   `import { requireAuthAndPermission } from "@/lib/auth"`。
 */
function getSigningSecret(): Buffer | null {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (isProductionRuntime()) {
    if (envSecret.length < MIN_PRODUCTION_SESSION_SECRET_LEN) {
      return null;
    }
    return createHash("sha256").update(envSecret, "utf8").digest();
  }

  if (envSecret.length >= MIN_DEV_SESSION_SECRET_LEN) {
    return createHash("sha256").update(envSecret, "utf8").digest();
  }

  if (!globalForSecret.__smartCommerceDevOnlySessionSecret) {
    globalForSecret.__smartCommerceDevOnlySessionSecret = randomBytes(32);
  }
  return globalForSecret.__smartCommerceDevOnlySessionSecret;
}

export interface SessionPayload {
  uid: string;
  iat: number;
  exp: number;
  nonce: string;
}

function verifySessionToken(token: string, secret: Buffer): SessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = createHmac("sha256", secret)
    .update(`session:${payloadB64}`, "utf8")
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.uid !== "string" || !parsed.uid) return null;
    if (typeof parsed.exp !== "number" || parsed.exp <= now) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedBuyer {
  id: string;
  username: string;
  nickname: string;
  email: string;
  role: string;
  region: string;
  status: string;
}

/**
 * 严格校验服务端签名 HttpOnly sc_session Cookie（只读验签，绝不信任客户端传参 userId）：
 * - 未配置合法生产密钥 -> 503 AUTH_NOT_CONFIGURED
 * - 缺失或签名无效/过期 -> 401 UNAUTHENTICATED
 * - 账号已停用 -> 403 ACCOUNT_DISABLED
 */
export async function requireSignedBuyerSession(
  req: NextRequest
): Promise<
  | { ok: true; buyer: AuthenticatedBuyer }
  | { ok: false; response: NextResponse }
> {
  const secret = getSigningSecret();
  if (!secret) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `生产环境未配置合法的 SESSION_SECRET（至少 ${MIN_PRODUCTION_SESSION_SECRET_LEN} 位），认证服务已按安全失败策略拒绝访问`,
          code: "AUTH_NOT_CONFIGURED",
        },
        { status: 503 }
      ),
    };
  }

  const rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  if (!rawToken) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "请先登录账号后再执行此操作", code: "UNAUTHENTICATED" },
        { status: 401 }
      ),
    };
  }

  const payload = verifySessionToken(rawToken, secret);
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
      email: true,
      role: true,
      region: true,
      status: true,
    },
  });

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "当前会话账号不存在，请重新登录", code: "UNAUTHENTICATED" },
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
