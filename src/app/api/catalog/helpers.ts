import { NextRequest, NextResponse } from "next/server";
import {
  requireAuthAndPermission,
  SESSION_COOKIE_NAME,
  type AuthenticatedContext,
} from "@/lib/auth";

export const VALID_PRODUCT_STATUSES = new Set([
  "ON_SALE",
  "OFF_SALE",
  "VIOLATION",
  "PENDING_AUDIT",
  "AUDIT_FAILED",
  "AUDIT_PASSED",
]);

export type CatalogAuthResult =
  | { ok: true; auth: AuthenticatedContext; actor: string }
  | { ok: false; response: NextResponse };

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
 * 直接委托 Master PR #7 共享鉴权基础模块 `src/lib/auth.ts` 的 `requireAuthAndPermission`：
 * - HMAC-SHA256 签名 `sc_session` Cookie + 实时 Prisma User/Role 细粒度权限校验；
 * - 操作人取自真实服务端会话 `auth.user.nickname || auth.user.username`。
 */
export async function requireCatalogAuth(
  req: NextRequest,
  requiredPermissions: string[] = []
): Promise<CatalogAuthResult> {
  const result = await requireAuthAndPermission(req, requiredPermissions);
  if (!result.ok) {
    return { ok: false, response: result.response };
  }
  return {
    ok: true,
    auth: result.auth,
    actor: result.auth.user.nickname || result.auth.user.username,
  };
}

/**
 * 尝试解析当前请求是否具备指定后台权限（用于 GET /api/products 区分公开 C 端视图与管理端完整视图）。
 * 未携带有效签名会话或不具备权限时返回 null。
 */
export async function tryGetCatalogAuth(
  req: NextRequest,
  requiredPermissions: string[]
): Promise<{ auth: AuthenticatedContext; actor: string } | null> {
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
