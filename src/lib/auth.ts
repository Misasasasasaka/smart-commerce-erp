import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE_NAME = "sc_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
export const MIN_PRODUCTION_SESSION_SECRET_LEN = 32;
export const MIN_DEV_SESSION_SECRET_LEN = 16;

export class AuthConfigError extends Error {
  readonly code = "AUTH_NOT_CONFIGURED";
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

const globalForSecret = globalThis as unknown as {
  __smartCommerceDevOnlySessionSecret?: Buffer;
};

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * 服务端会话签名密钥（生产环境严格 fail-closed）：
 * - 生产环境（NODE_ENV === "production"）必须配置 >= 32 字符的高熵 SESSION_SECRET，
 *   缺失或过短时直接抛出 AuthConfigError，绝不回退默认或随机密钥。
 * - 非生产环境优先使用 SESSION_SECRET（>= 16 字符），未配置时仅在本地进程内生成临时密钥。
 * - 与 Agent 6 的 sc_session 签名契约 100% 字节级兼容。
 */
export function getServerSigningSecret(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (isProductionRuntime()) {
    if (envSecret.length < MIN_PRODUCTION_SESSION_SECRET_LEN) {
      throw new AuthConfigError(
        `生产环境未配置合法的 SESSION_SECRET（需至少 ${MIN_PRODUCTION_SESSION_SECRET_LEN} 位高熵随机字符串），服务端认证已按安全失败策略拒绝服务`
      );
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

export function isSessionSecretReady(): boolean {
  try {
    getServerSigningSecret();
    return true;
  } catch {
    return false;
  }
}

/**
 * 生成按用户独立的 scrypt 加盐哈希：
 * 格式：scrypt$<saltHex(16..128 hex)>$<derivedKeyHex(128 hex / 64 bytes)>
 */
export function hashPasswordScrypt(password: string, saltHex?: string): string {
  const salt = saltHex || randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function parseScryptHash(encoded: string | null | undefined): { salt: string; hashBuf: Buffer } | null {
  if (typeof encoded !== "string") return null;
  const parts = encoded.trim().split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return null;
  const [, salt, hashHex] = parts;
  if (!/^[a-fA-F0-9]{16,128}$/.test(salt)) return null;
  if (!/^[a-fA-F0-9]{128}$/.test(hashHex)) return null;
  return { salt, hashBuf: Buffer.from(hashHex, "hex") };
}

const DUMMY_SCRYPT_SALT = "00112233445566778899aabbccddeeff";
const DUMMY_SCRYPT_HASH = Buffer.alloc(64, 0);

export function verifyScryptHash(password: string, encodedHash: string | null | undefined): boolean {
  const parsed = parseScryptHash(encodedHash);
  if (!parsed) {
    const dummy = scryptSync(password || "", DUMMY_SCRYPT_SALT, 64);
    timingSafeEqual(dummy, DUMMY_SCRYPT_HASH);
    return false;
  }
  const derived = scryptSync(password, parsed.salt, 64);
  if (derived.length !== parsed.hashBuf.length) return false;
  return timingSafeEqual(derived, parsed.hashBuf);
}

/**
 * 解析环境变量中的按用户名独立凭据映射（ERP_AUTH_CREDENTIALS_JSON）：
 * 仅接受 { "<username>": "scrypt$<saltHex>$<hashHex>" }，绝不支持明文或共享口令。
 */
export function loadEnvPerAccountCredentials(): {
  configured: boolean;
  validEntries: Map<string, string>;
  error?: string;
} {
  const raw = (process.env.ERP_AUTH_CREDENTIALS_JSON || "").trim();
  const validEntries = new Map<string, string>();
  if (!raw) {
    return { configured: false, validEntries };
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        configured: false,
        validEntries,
        error: "ERP_AUTH_CREDENTIALS_JSON 必须为按用户名映射的 JSON 对象",
      };
    }
    for (const [username, encoded] of Object.entries(parsed as Record<string, unknown>)) {
      const cleanUser = username.trim();
      if (!cleanUser || typeof encoded !== "string") continue;
      if (parseScryptHash(encoded)) {
        validEntries.set(cleanUser, encoded.trim());
      }
    }
    if (validEntries.size === 0) {
      return {
        configured: false,
        validEntries,
        error: "ERP_AUTH_CREDENTIALS_JSON 未包含合法的 scrypt$<salt>$<hash> 凭据",
      };
    }
    return { configured: true, validEntries };
  } catch {
    return {
      configured: false,
      validEntries,
      error: "ERP_AUTH_CREDENTIALS_JSON 解析失败",
    };
  }
}

/**
 * 校验单账号独立凭据：
 * 1. 优先校验数据库 User.passwordHash（按用户独立存储的 scrypt 哈希）
 * 2. 兼容回退环境变量 ERP_AUTH_CREDENTIALS_JSON 中绑定到该 username 的独立 scrypt 哈希
 * 3. 无默认生产密码、无共享口令
 */
export function verifyUserCredential(
  username: string,
  password: string,
  dbPasswordHash: string | null | undefined
): boolean {
  if (dbPasswordHash && parseScryptHash(dbPasswordHash)) {
    return verifyScryptHash(password, dbPasswordHash);
  }
  const envCreds = loadEnvPerAccountCredentials();
  const envHash = envCreds.validEntries.get(username);
  return verifyScryptHash(password, envHash);
}

export interface AuthRuntimeStatus {
  isProduction: boolean;
  sessionSecretReady: boolean;
  credentialsConfigured: boolean;
  demoLoginEnabled: boolean;
  authReady: boolean;
  authMode: "per-account-scrypt" | "dev-demo-explicit" | "unconfigured-fail-closed";
  configError?: string;
}

/**
 * 获取当前服务端认证状态（生产环境严格 fail-closed）：
 * - 生产环境永远禁用演示免密登录（demoLoginEnabled 恒为 false）
 * - 数据库已有至少一个带合法 passwordHash 的用户，或配置了 ERP_AUTH_CREDENTIALS_JSON，即进入 per-account-scrypt 模式
 */
export async function getAuthRuntimeStatus(): Promise<AuthRuntimeStatus> {
  const isProd = isProductionRuntime();
  const secretReady = isSessionSecretReady();
  const envCreds = loadEnvPerAccountCredentials();

  if (!secretReady) {
    return {
      isProduction: isProd,
      sessionSecretReady: false,
      credentialsConfigured: envCreds.configured,
      demoLoginEnabled: false,
      authReady: false,
      authMode: "unconfigured-fail-closed",
      configError: `生产环境未配置合法的 SESSION_SECRET（至少 ${MIN_PRODUCTION_SESSION_SECRET_LEN} 位），认证服务已按安全失败策略拒绝`,
    };
  }

  let dbHasCredentials = false;
  try {
    const count = await prisma.user.count({
      where: { passwordHash: { not: null } },
    });
    dbHasCredentials = count > 0;
  } catch {
    dbHasCredentials = false;
  }

  const credentialsConfigured = dbHasCredentials || envCreds.configured;
  if (credentialsConfigured) {
    return {
      isProduction: isProd,
      sessionSecretReady: true,
      credentialsConfigured: true,
      demoLoginEnabled: false,
      authReady: true,
      authMode: "per-account-scrypt",
    };
  }

  const demoEnabled = !isProd && process.env.ALLOW_DEMO_LOGIN === "true";
  if (demoEnabled) {
    return {
      isProduction: false,
      sessionSecretReady: true,
      credentialsConfigured: false,
      demoLoginEnabled: true,
      authReady: true,
      authMode: "dev-demo-explicit",
    };
  }

  return {
    isProduction: isProd,
    sessionSecretReady: true,
    credentialsConfigured: false,
    demoLoginEnabled: false,
    authReady: false,
    authMode: "unconfigured-fail-closed",
    configError:
      envCreds.error ||
      (isProd
        ? "生产环境未配置按账号独立的密码哈希凭据（User.passwordHash 或 ERP_AUTH_CREDENTIALS_JSON），已按安全失败策略拒绝登录"
        : "未配置按账号独立密码哈希凭据，且开发演示登录默认关闭"),
  };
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

export interface SessionPayload {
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
    secure: isProductionRuntime() && !isLocal,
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
    email: string;
    role: string;
    region: string;
    status: string;
  };
  permissions: string[];
}

export function hasAnyRequiredPermission(granted: string[], required: string[]): boolean {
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
 * 服务端严格身份与 RBAC 权限校验（全站统一契约）：
 * - 绝不信任 x-username / x-role / x-user-id 等任何客户端可伪造 Header
 * - 仅信任服务端 HMAC-SHA256 签名的 HttpOnly sc_session Cookie
 * - 每次请求实时回查 Prisma User 与 Role，停用或权限收回立即生效
 * - 生产环境 SESSION_SECRET 缺失或过短 -> 503 AUTH_NOT_CONFIGURED
 */
export async function requireAuthAndPermission(
  req: NextRequest,
  requiredPermissions: string[] = []
): Promise<
  | { ok: true; auth: AuthenticatedContext }
  | { ok: false; response: NextResponse }
> {
  if (!isSessionSecretReady()) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `生产环境未配置合法的 SESSION_SECRET（至少 ${MIN_PRODUCTION_SESSION_SECRET_LEN} 位），服务已按安全失败策略拒绝访问`,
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
        { error: "未登录，请先完成服务端身份认证", code: "UNAUTHENTICATED" },
        { status: 401 }
      ),
    };
  }

  let payload: SessionPayload | null = null;
  try {
    payload = verifyPayloadToken<SessionPayload>(rawToken, "session");
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: err.message, code: err.code },
          { status: 503 }
        ),
      };
    }
    payload = null;
  }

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
