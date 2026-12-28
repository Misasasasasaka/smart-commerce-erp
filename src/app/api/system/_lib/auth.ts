import { NextResponse } from "next/server";
import {
  attachSessionCookie as sharedAttachSessionCookie,
  AuthConfigError,
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  createSessionToken,
  getAuthRuntimeStatus,
  getServerSigningSecret,
  hasAnyRequiredPermission,
  hashPasswordScrypt,
  isProductionRuntime,
  isSessionSecretReady,
  loadEnvPerAccountCredentials,
  recordLoginFailure,
  requireAuthAndPermission,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signPayloadToken,
  USER_PUBLIC_SELECT,
  verifyPayloadToken,
  verifyUserCredential,
  type AuthenticatedContext,
  type AuthRuntimeStatus,
} from "@/lib/auth";

export {
  AuthConfigError,
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  createSessionToken,
  getAuthRuntimeStatus,
  getServerSigningSecret,
  hasAnyRequiredPermission,
  hashPasswordScrypt,
  isProductionRuntime,
  isSessionSecretReady,
  loadEnvPerAccountCredentials as loadPerAccountCredentials,
  recordLoginFailure,
  requireAuthAndPermission,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signPayloadToken,
  USER_PUBLIC_SELECT,
  verifyPayloadToken,
  verifyUserCredential,
  type AuthenticatedContext,
  type AuthRuntimeStatus,
};

export function verifyPerAccountPassword(
  username: string,
  password: string,
  dbPasswordHash?: string | null
): boolean {
  return verifyUserCredential(username, password, dbPasswordHash);
}

export function attachSessionCookie(res: NextResponse, token: string, _req?: unknown): void {
  sharedAttachSessionCookie(res, token);
}
