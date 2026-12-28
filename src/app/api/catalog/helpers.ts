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

const CATALOG_WRITE_ROLES = new Set(["ADMIN", "OPERATOR"]);

export interface AuthResult {
  ok: true;
  actor: string;
  role: string;
}

export interface AuthFailure {
  ok: false;
  response: NextResponse;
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
 * 商品与内容中心管理写操作授权校验（与 Agent 6 / Master 统一鉴权对接点）。
 *
 * 规则：
 * 1. 若配置了 CATALOG_ADMIN_API_KEY，则校验 x-api-key 或 Authorization: Bearer。
 * 2. 若请求携带用户身份（x-user-id / x-username / x-user-role 或对应 cookie），
 *    查库校验用户状态为 ACTIVE 且角色具备 catalog/content 写权限（ADMIN / OPERATOR），否则返回 403。
 * 3. 若显式开启 CATALOG_ENFORCE_AUTH=true 且未携带身份凭证，则返回 401。
 * 4. 在 Agent 6 统一登录态尚未合入前的本地演示模式，校验库中存在有效管理账号后放行，便于 Master 平滑替换。
 */
export async function requireCatalogWriteAuth(
  req: NextRequest
): Promise<AuthResult | AuthFailure> {
  const configuredKey = process.env.CATALOG_ADMIN_API_KEY?.trim();
  if (configuredKey) {
    const headerKey = req.headers.get("x-api-key")?.trim();
    const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (headerKey !== configuredKey && bearer !== configuredKey) {
      return {
        ok: false,
        response: NextResponse.json({ error: "缺少有效管理员接口密钥" }, { status: 401 }),
      };
    }
  }

  const userId = req.headers.get("x-user-id")?.trim() || req.cookies.get("sc_user_id")?.value?.trim();
  const username =
    req.headers.get("x-username")?.trim() || req.cookies.get("sc_username")?.value?.trim();
  const headerRole = (
    req.headers.get("x-user-role")?.trim() ||
    req.headers.get("x-admin-role")?.trim() ||
    req.cookies.get("sc_user_role")?.value?.trim() ||
    ""
  ).toUpperCase();

  // 若携带了 userId 或 username，以数据库真实用户状态与角色为准
  if (userId || username) {
    const user = await prisma.user.findFirst({
      where: userId ? { id: userId } : { username },
      select: { nickname: true, username: true, role: true, status: true },
    });

    if (!user) {
      return {
        ok: false,
        response: NextResponse.json({ error: "当前登录用户不存在或凭证无效" }, { status: 401 }),
      };
    }
    if (user.status !== "ACTIVE") {
      return {
        ok: false,
        response: NextResponse.json({ error: "当前账号已被禁用，无权执行管理写操作" }, { status: 403 }),
      };
    }

    const roleRecord = await prisma.role.findUnique({
      where: { roleKey: user.role },
      select: { permissions: true, status: true },
    });

    const hasCatalogPermission =
      CATALOG_WRITE_ROLES.has(user.role) ||
      (roleRecord?.status === "ACTIVE" &&
        /(^|,)(all:\*|catalog:\*|content:\*)(,|$)/.test(roleRecord.permissions));

    if (!hasCatalogPermission) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `当前角色（${user.role}）无商品与内容中心写操作权限，仅限 ADMIN 或 OPERATOR` },
          { status: 403 }
        ),
      };
    }

    return { ok: true, actor: user.nickname || user.username, role: user.role };
  }

  // 裸角色头仅用于阻断非授权角色；严格鉴权模式下禁止凭未签名裸角色头放行
  if (headerRole && !CATALOG_WRITE_ROLES.has(headerRole)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `当前角色（${headerRole}）无商品与内容中心写操作权限，仅限 ADMIN 或 OPERATOR` },
        { status: 403 }
      ),
    };
  }

  // 严格鉴权开关开启时，拒绝无身份凭证的写请求
  if (process.env.CATALOG_ENFORCE_AUTH === "true") {
    return {
      ok: false,
      response: NextResponse.json({ error: "未登录或缺少管理员鉴权凭证，禁止写操作" }, { status: 401 }),
    };
  }

  // 本地演示兼容模式（等待 Agent 6 / Master 统一会话中间件合入）：校验系统内存在启用的管理角色账号
  const fallbackAdmin = await prisma.user.findFirst({
    where: { role: { in: ["ADMIN", "OPERATOR"] }, status: "ACTIVE" },
    select: { nickname: true, role: true },
  });

  if (!fallbackAdmin) {
    return {
      ok: false,
      response: NextResponse.json({ error: "系统缺少有效的管理员授权账号，禁止写操作" }, { status: 403 }),
    };
  }

  return { ok: true, actor: fallbackAdmin.nickname || "商品中心", role: fallbackAdmin.role };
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
