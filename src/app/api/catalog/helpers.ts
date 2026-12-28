import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const VALID_PRODUCT_STATUSES = new Set([
  "ON_SALE",
  "OFF_SALE",
  "VIOLATION",
  "PENDING_AUDIT",
  "AUDIT_FAILED",
  "AUDIT_PASSED",
]);

/**
 * 与 Master PR #7 (feat/shared-auth-foundation, 6242de9) src/lib/auth.ts 100% 字节兼容的会话鉴权守卫。
 *
 * 设计说明：
 * - PR #7 尚未合入 main，因此本分支暂不直接 import "@/lib/auth"（避免脱离 PR #7 编译失败）。
 * - 签名算法（HMAC-SHA256 + SHA-256 派生密钥 + `session:${payloadB64}`）、Cookie 名称（`sc_session`）、
 *   生产环境 fail-closed（SESSION_SECRET < 32 位返回 503 AUTH_NOT_CONFIGURED）、
 *   实时数据库 User/Role 校验及返回结构 `{ ok: true, auth: { user, permissions } } | { ok: false, response }`
 *   与 PR #7 `requireAuthAndPermission` 完全一致。
 * - 严禁信任任何客户端伪造头（x-username / x-user-id / x-user-role / x-admin-role）、未签名 Cookie、
 *   环境变量绕过开关或公共共享 API Key 作为身份凭证。
 * - 待 PR #7 合入 main 后，可直接将本文件中的 `requireCatalogAuth` 替换为对 `@/lib/auth` `requireAuthAndPermission` 的透传调用。
 */

export const SESSION_COOKIE_NAME = "sc_session";
const MIN_PRODUCTION_SESSION_SECRET_LEN = 32;
const MIN_DEV_SESSION_SECRET_LEN = 16;

export interface SessionPayload {
  uid: string;
  iat: number;
  exp: number;
  nonce: string;
}

export interface AuthUser {
  id: string;
  username: string;
  nickname: string;
  email: string;
  role: string;
  region: string;
  status: string;
}

export interface AuthContext {
  user: AuthUser;
  permissions: string[];
}

export type CatalogAuthResult =
  | { ok: true; auth: AuthContext; actor: string }
  | { ok: false; response: NextResponse };

export class AuthConfigError extends Error {
  code: string;
  constructor(message: string, code = "AUTH_NOT_CONFIGURED") {
    super(message);
    this.name = "AuthConfigError";
    this.code = code;
  }
}

const globalForCatalogAuth = globalThis as unknown as {
  __smartCommerceDevOnlySessionSecret?: Buffer;
};

function getSessionSecret(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  const isProd = process.env.NODE_ENV === "production";

  if (isProd) {
    if (envSecret.length < MIN_PRODUCTION_SESSION_SECRET_LEN) {
      throw new AuthConfigError(
        `生产环境未配置长度 >= ${MIN_PRODUCTION_SESSION_SECRET_LEN} 位的 SESSION_SECRET，认证服务已按安全失败策略拒绝访问`
      );
    }
    return createHash("sha256").update(envSecret, "utf8").digest();
  }

  if (envSecret.length >= MIN_DEV_SESSION_SECRET_LEN) {
    return createHash("sha256").update(envSecret, "utf8").digest();
  }

  if (!globalForCatalogAuth.__smartCommerceDevOnlySessionSecret) {
    globalForCatalogAuth.__smartCommerceDevOnlySessionSecret = randomBytes(32);
  }
  return globalForCatalogAuth.__smartCommerceDevOnlySessionSecret;
}

function signPayload(payloadB64: string, secret: Buffer): string {
  return createHmac("sha256", secret).update(`session:${payloadB64}`, "utf8").digest("base64url");
}

function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const secret = getSessionSecret();
  const expectedSig = signPayload(payloadB64, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Partial<SessionPayload>;
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof parsed.uid !== "string" ||
      !parsed.uid ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= now
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      iat: parsed.iat,
      exp: parsed.exp,
      nonce: typeof parsed.nonce === "string" ? parsed.nonce : "",
    };
  } catch {
    return null;
  }
}

export function hasAnyRequiredPermission(granted: string[], required: string[]): boolean {
  if (required.length === 0) return true;
  if (granted.includes("all:*")) return true;
  return required.some((reqPerm) => {
    if (granted.includes(reqPerm)) return true;
    const colonIdx = reqPerm.indexOf(":");
    if (colonIdx > 0) {
      const modulePrefix = reqPerm.slice(0, colonIdx);
      if (granted.includes(`${modulePrefix}:*`)) return true;
    }
    return false;
  });
}

/**
 * 统一解析 JSON 请求体，畸形 JSON 或非对象载荷直接返回 400。
 */
export async function parseJsonBody(
  req: NextRequest
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        response: NextResponse.json({ error: "请求体必须为有效的 JSON 对象" }, { status: 400 }),
      };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "请求体 JSON 格式不正确，请检查后重试" }, { status: 400 }),
    };
  }
}

/**
 * 严格 fail-closed 服务端会话鉴权与实时 RBAC 权限校验。
 * - 仅信任经 HMAC-SHA256 签名的 `sc_session` Cookie；
 * - 实时查库校验 User 存在且 status === "ACTIVE"；
 * - 实时查库校验 Role 存在且 status === "ACTIVE"，并按细粒度权限列表放行。
 */
export async function requireCatalogAuth(
  req: NextRequest,
  requiredPermissions: string[] = []
): Promise<CatalogAuthResult> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    try {
      getSessionSecret();
    } catch (err) {
      if (err instanceof AuthConfigError) {
        return {
          ok: false,
          response: NextResponse.json({ error: err.message, code: err.code }, { status: 503 }),
        };
      }
    }
    return {
      ok: false,
      response: NextResponse.json(
        { error: "未登录，请先完成身份认证后再访问该接口", code: "UNAUTHENTICATED" },
        { status: 401 }
      ),
    };
  }

  let payload: SessionPayload | null = null;
  try {
    payload = verifySessionToken(token);
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return {
        ok: false,
        response: NextResponse.json({ error: err.message, code: err.code }, { status: 503 }),
      };
    }
    payload = null;
  }

  if (!payload) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "会话已失效或签名无效，请重新登录", code: "SESSION_INVALID" },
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
        { error: "会话对应账号不存在，请重新登录", code: "SESSION_INVALID" },
        { status: 401 }
      ),
    };
  }

  if (user.status !== "ACTIVE") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "当前账号已被停用，禁止执行该操作", code: "ACCOUNT_DISABLED" },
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
          error: `当前角色（${user.role}）缺少所需权限：${requiredPermissions.join(" / ")}`,
          code: "FORBIDDEN",
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    auth: { user, permissions },
    actor: user.nickname || user.username,
  };
}

/**
 * 尝试解析当前请求是否具备指定后台权限（用于 GET /api/products 区分公开 C 端视图与管理端完整视图）。
 * 未携带有效签名会话或不具备权限时返回 null，绝不抛出未捕获异常。
 */
export async function tryGetCatalogAuth(
  req: NextRequest,
  requiredPermissions: string[]
): Promise<{ auth: AuthContext; actor: string } | null> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const result = await requireCatalogAuth(req, requiredPermissions);
    if (!result.ok) return null;
    return { auth: result.auth, actor: result.actor };
  } catch {
    return null;
  }
}

export interface ProductFilterResult {
  ok: true;
  where: Record<string, unknown>;
  stockAlert: string;
}

export interface ProductFilterError {
  ok: false;
  response: NextResponse;
}

/**
 * 统一商品列表查询与 CSV 导出的筛选谓词构造，确保关键词（含 category）、分类、品牌、价格区间、库存预警完全一致。
 */
export function buildProductFilterWhere(
  searchParams: URLSearchParams
): ProductFilterResult | ProductFilterError {
  const q = searchParams.get("q")?.trim() || "";
  const status = searchParams.get("status") || "ALL";
  const category = searchParams.get("category") || "ALL";
  const brand = searchParams.get("brand") || "ALL";
  const warehouse = searchParams.get("warehouse") || "ALL";
  const stockAlert = searchParams.get("stockAlert") || "ALL";
  const minPriceRaw = searchParams.get("minPrice");
  const maxPriceRaw = searchParams.get("maxPrice");

  const where: Record<string, unknown> = {};
  if (status !== "ALL" && VALID_PRODUCT_STATUSES.has(status)) where.status = status;
  if (category !== "ALL") where.category = category;
  if (brand !== "ALL") where.brand = brand;
  if (warehouse !== "ALL") where.warehouse = warehouse;

  if (q) {
    where.OR = [
      { name: { contains: q } },
      { skuCode: { contains: q } },
      { spec: { contains: q } },
      { brand: { contains: q } },
      { category: { contains: q } },
    ];
  }

  const priceFilter: Record<string, number> = {};
  if (minPriceRaw !== null && minPriceRaw !== "") {
    const minP = Number(minPriceRaw);
    if (!Number.isFinite(minP) || minP < 0) {
      return {
        ok: false,
        response: NextResponse.json({ error: "最低售价必须为非负数字" }, { status: 400 }),
      };
    }
    priceFilter.gte = minP;
  }
  if (maxPriceRaw !== null && maxPriceRaw !== "") {
    const maxP = Number(maxPriceRaw);
    if (!Number.isFinite(maxP) || maxP < 0) {
      return {
        ok: false,
        response: NextResponse.json({ error: "最高售价必须为非负数字" }, { status: 400 }),
      };
    }
    priceFilter.lte = maxP;
  }
  if (
    priceFilter.gte !== undefined &&
    priceFilter.lte !== undefined &&
    priceFilter.gte > priceFilter.lte
  ) {
    return {
      ok: false,
      response: NextResponse.json({ error: "最低售价不能高于最高售价" }, { status: 400 }),
    };
  }
  if (Object.keys(priceFilter).length > 0) {
    where.price = priceFilter;
  }

  return { ok: true, where, stockAlert };
}

export function filterProductsByStockAlert<T extends { stock: number; safetyStock: number }>(
  products: T[],
  stockAlert: string
): T[] {
  if (stockAlert === "LOW") {
    return products.filter((p) => p.stock < p.safetyStock);
  }
  if (stockAlert === "OUT") {
    return products.filter((p) => p.stock === 0);
  }
  if (stockAlert === "NORMAL") {
    return products.filter((p) => p.stock >= p.safetyStock);
  }
  return products;
}
