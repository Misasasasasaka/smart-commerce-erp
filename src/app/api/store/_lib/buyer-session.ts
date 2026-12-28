import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  clearSessionCookie,
  createSessionToken,
  requireAuthAndPermission,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";

export { SESSION_COOKIE_NAME };

export function createBuyerSessionToken(userId: string): string {
  return createSessionToken(userId);
}

export function attachBuyerSessionCookie(
  res: NextResponse,
  token: string,
  _req?: NextRequest
): void {
  attachSessionCookie(res, token);
}

export function clearBuyerSessionCookie(res: NextResponse): void {
  clearSessionCookie(res);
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
 * 复用全站统一 src/lib/auth.ts 的服务端签名 HttpOnly Cookie + 实时 DB 状态校验：
 * - 生产环境 SESSION_SECRET 缺失/过短 -> 503 fail-closed
 * - 账号停用立即拦截 -> 403 ACCOUNT_DISABLED
 * - 绝不信任客户端传参 userId / Header
 */
export async function requireSignedBuyerSession(
  req: NextRequest
): Promise<
  | { ok: true; buyer: SessionBuyer }
  | { ok: false; response: NextResponse }
> {
  const check = await requireAuthAndPermission(req, []);
  if (!check.ok) {
    return { ok: false, response: check.response };
  }
  const u = check.auth.user;
  return {
    ok: true,
    buyer: {
      id: u.id,
      username: u.username,
      nickname: u.nickname,
      region: u.region,
      role: u.role,
      status: u.status,
    },
  };
}
