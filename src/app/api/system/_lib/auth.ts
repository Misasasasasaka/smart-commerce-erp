import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE_NAME = "sc_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const MIN_PRODUCTION_SESSION_SECRET_LEN = 32;
const MIN_DEV_SESSION_SECRET_LEN = 16;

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
 * 服务端签名密钥获取（生产环境严格 fail-closed）：
 * - 生产环境（NODE_ENV === "production"）必须配置至少 32 位高熵 SESSION_SECRET，
 *   缺失或过短时直接抛出 AuthConfigError，绝不降级到内存随机密钥或硬编码密钥。
 * - 非生产环境若未配置 SESSION_SECRET，仅生成进程内临时随机密钥供本地调试使用。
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
 * 生成按账号绑定的 scrypt 哈希凭据字符串：
 * 格式：scrypt$<saltHex(>=16 hex)>$<derivedKeyHex(128 hex / 64 bytes)>
 */
export function hashPasswordScrypt(password: string, saltHex?: string): string {
  const salt = saltHex || randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function parseScryptHash(encoded: string): { salt: string; hashBuf: Buffer } | null {
  if (typeof encoded !== "string") return null;
  const parts = encoded.trim().split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return null;
  const [, salt, hashHex] = parts;
  if (!/^[a-fA-F0-9]{16,128}$/.test(salt)) return null;
  if (!/^[a-fA-F0-9]{128}$/.test(hashHex)) return null;
  return { salt, hashBuf: Buffer.from(hashHex, "hex") };
}

/**
 * 解析按用户名绑定的服务端凭据配置（ERP_AUTH_CREDENTIALS_JSON）：
 * - 仅接受 JSON 对象：{ "<username>": "scrypt$<saltHex>$<hashHex>" }
 * - 拒绝明文密码与共享口令，无任何默认或硬编码凭据
 */
export function loadPerAccountCredentials(): {
  configured: boolean;
  validEntries: Map<string, { salt: string; hashBuf: Buffer }>;
  error?: string;
} {
  const raw = (process.env.ERP_AUTH_CREDENTIALS_JSON || "").trim();
  const validEntries = new Map<string, { salt: string; hashBuf: Buffer }>();
  if (!raw) {
    return { configured: false, validEntries };
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        configured: false,
        validEntries,
        error: "ERP_AUTH_CREDENTIALS_JSON 格式错误，必须为按用户名映射的 JSON 对象",
      };
    }

    for (const [username, encoded] of Object.entries(parsed as Record<string, unknown>)) {
      const cleanUser = username.trim();
      if (!cleanUser || typeof encoded !== "string") continue;
      const parsedHash = parseScryptHash(encoded);
      if (parsedHash) {
        validEntries.set(cleanUser, parsedHash);
      }
    }

    if (validEntries.size === 0) {
      return {
        configured: false,
        validEntries,
        error: "ERP_AUTH_CREDENTIALS_JSON 中未包含合法的 scrypt$<salt>$<hash> 账号凭据",
      };
    }

    return { configured: true, validEntries };
  } catch {
    return {
      configured: false,
      validEntries,
      error: "ERP_AUTH_CREDENTIALS_JSON 解析失败，请检查 JSON 语法",
    };
  }
}

/**
 * 演示登录门禁（严格 fail-closed）：
 * - 生产环境（NODE_ENV === "production"，含 next start）永远禁止无凭据演示登录
 * - 非生产环境仅在未配置按账号凭据且显式设置 ALLOW_DEMO_LOGIN="true" 时才允许
 */
export function isDemoLoginEnabled(): boolean {
  if (isProductionRuntime()) return false;
  const creds = loadPerAccountCredentials();
  if (creds.configured) return false;
  return process.env.ALLOW_DEMO_LOGIN === "true";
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

export function getAuthRuntimeStatus(): AuthRuntimeStatus {
  const isProd = isProductionRuntime();
  const secretReady = isSessionSecretReady();
  const creds = loadPerAccountCredentials();
  const demoEnabled = !isProd && !creds.configured && process.env.ALLOW_DEMO_LOGIN === "true";

  if (!secretReady) {
    return {
      isProduction: isProd,
      sessionSecretReady: false,
      credentialsConfigured: creds.configured,
      demoLoginEnabled: false,
      authReady: false,
      authMode: "unconfigured-fail-closed",
      configError: `生产环境未配置合法的 SESSION_SECRET（至少 ${MIN_PRODUCTION_SESSION_SECRET_LEN} 位），认证服务已安全拒绝`,
    };
  }

  if (creds.configured) {
    return {
      isProduction: isProd,
      sessionSecretReady: true,
      credentialsConfigured: true,
      demoLoginEnabled: false,
      authReady: true,
      authMode: "per-account-scrypt",
    };
  }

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
      creds.error ||
      (isProd
        ? "生产环境未配置按账号绑定的服务端凭据（ERP_AUTH_CREDENTIALS_JSON），已按安全失败策略拒绝无凭据登录"
        : "未配置按账号绑定的服务端凭据（ERP_AUTH_CREDENTIALS_JSON），且开发演示模式默认关闭"),
  };
}

const DUMMY_SCRYPT_SALT = "00112233445566778899aabbccddeeff";
const DUMMY_SCRYPT_HASH = Buffer.alloc(64, 0);

/**
 * 校验单账号独立凭据（抗时序攻击、防跨账号冒充）：
 * - 仅匹配该 username 绑定的独立 scrypt 哈希，不允许共享口令切换任意角色
 */
export function verifyPerAccountPassword(username: string, password: string): boolean {
  const creds = loadPerAccountCredentials();
  if (!creds.configured) return false;
  const entry = creds.validEntries.get(username);
  if (!entry) {
    // 恒定时间假校验，避免通过耗时枚举存在哪些凭据账号
    const dummy = scryptSync(password || "", DUMMY_SCRYPT_SALT, 64);
    timingSafeEqual(dummy, DUMMY_SCRYPT_HASH);
    return false;
  }
  const derived = scryptSync(password, entry.salt, 64);
  if (derived.length !== entry.hashBuf.length) return false;
  return timingSafeEqual(derived, entry.hashBuf);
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
 * 服务端严格身份与 RBAC 权限校验（Fail-Closed）：
 * - 生产环境 SESSION_SECRET 缺失或长度不足 -> 503 AUTH_NOT_CONFIGURED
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
