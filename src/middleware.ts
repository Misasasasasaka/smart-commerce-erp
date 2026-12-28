import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "sc_session";
const MIN_PRODUCTION_SESSION_SECRET_LEN = 32;
const MIN_DEV_SESSION_SECRET_LEN = 16;
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const SESSION_CLOCK_SKEW_SECONDS = 60;

function base64UrlToUint8Array(b64url: string): Uint8Array | null {
  try {
    const padded =
      b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Edge Runtime 真实密码学验签（Web Crypto HMAC-SHA256 + 过期时间检查）：
 * - 绝不以 Cookie 存在即放行；必须验签且校验 uid 与 exp
 * - 与 Node 端 src/lib/auth.ts & Agent 6 的 sc_session 签名算法 100% 一致
 */
async function verifyEdgeSessionToken(
  token: string,
  envSecret: string
): Promise<{ valid: boolean; uid?: string }> {
  if (!token) return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return { valid: false };

  const encoder = new TextEncoder();
  const keyHash = await crypto.subtle.digest("SHA-256", encoder.encode(envSecret));
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    keyHash,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", hmacKey, encoder.encode(`session:${payloadB64}`));
  const expectedSig = uint8ArrayToBase64Url(new Uint8Array(sigBuf));

  if (!constantTimeEqualStrings(providedSig, expectedSig)) {
    return { valid: false };
  }

  const payloadBytes = base64UrlToUint8Array(payloadB64);
  if (!payloadBytes) return { valid: false };

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      uid?: unknown;
      iat?: unknown;
      exp?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    if (typeof parsed.uid !== "string" || !parsed.uid) return { valid: false };
    if (typeof parsed.iat !== "number" || !Number.isSafeInteger(parsed.iat)) return { valid: false };
    if (typeof parsed.exp !== "number" || !Number.isSafeInteger(parsed.exp)) return { valid: false };
    if (parsed.iat > now + SESSION_CLOCK_SKEW_SECONDS) return { valid: false };
    if (parsed.exp <= now) return { valid: false };
    if (parsed.exp - parsed.iat <= 0 || parsed.exp - parsed.iat > SESSION_TTL_SECONDS) {
      return { valid: false };
    }
    return { valid: true, uid: parsed.uid };
  } catch {
    return { valid: false };
  }
}

function isPublicApiRequest(
  pathname: string,
  method: string,
  searchParams: URLSearchParams
): boolean {
  // 认证入口始终放行（内部自行执行 fail-closed、限流与凭据校验）
  if (
    pathname === "/api/auth/session" ||
    pathname === "/api/system/auth"
  ) {
    return true;
  }
  // C 端公开导购接口（仅查询在售商品公开字段）
  if ((pathname === "/api/ai/guide" || pathname === "/api/store/guide") && method === "POST") {
    return true;
  }
  // C 端公开商品目录与详情（仅 GET）
  if (
    (pathname === "/api/store/products" || pathname.startsWith("/api/store/products/")) &&
    method === "GET"
  ) {
    return true;
  }
  // /api/products 默认拒绝匿名访问，仅当显式指定 status=ON_SALE 时放行（且 handler 同步执行公开字段最小化过滤）
  if (pathname === "/api/products" && method === "GET") {
    const explicitStatus = searchParams.get("status")?.trim().toUpperCase();
    return explicitStatus === "ON_SALE";
  }
  return false;
}

export async function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const method = req.method.toUpperCase();

  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const isApiRoute = pathname.startsWith("/api/");

  if (!isAdminPage && !isApiRoute) {
    return NextResponse.next();
  }

  if (isApiRoute && isPublicApiRequest(pathname, method, searchParams)) {
    return NextResponse.next();
  }

  const isProd = process.env.NODE_ENV === "production";
  const envSecret = (process.env.SESSION_SECRET || "").trim();

  // 生产环境严格 fail-closed：未配置 >= 32 位 SESSION_SECRET 拒绝一切受保护页面与接口
  if (isProd && envSecret.length < MIN_PRODUCTION_SESSION_SECRET_LEN) {
    if (isApiRoute) {
      return NextResponse.json(
        {
          error: `生产环境未配置合法的 SESSION_SECRET（至少 ${MIN_PRODUCTION_SESSION_SECRET_LEN} 位），全局安全网关已拒绝访问`,
          code: "AUTH_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("error", "auth_not_configured");
    return NextResponse.redirect(loginUrl);
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value || "";

  // 有可用 SESSION_SECRET 时，Edge 网关直接执行密码学 HMAC-SHA256 验签与过期校验
  if (envSecret.length >= MIN_DEV_SESSION_SECRET_LEN) {
    const verified = await verifyEdgeSessionToken(token, envSecret);
    if (!verified.valid) {
      if (isApiRoute) {
        return NextResponse.json(
          { error: "未登录或会话签名无效，请先完成服务端身份认证", code: "UNAUTHENTICATED" },
          { status: 401 }
        );
      }
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // 非生产本地开发未设置 SESSION_SECRET 时，至少要求存在合法结构 token，并由 Node 路由完成实时验签与 RBAC
  if (!token || token.split(".").length !== 2) {
    if (isApiRoute) {
      return NextResponse.json(
        { error: "未登录，请先完成服务端身份认证", code: "UNAUTHENTICATED" },
        { status: 401 }
      );
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/:path*"],
};
