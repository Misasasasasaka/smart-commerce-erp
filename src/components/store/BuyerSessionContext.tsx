"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

export interface BuyerProfile {
  id: string;
  username: string;
  nickname: string;
  email?: string;
  region: string;
  role: string;
}

interface BuyerSessionContextValue {
  buyer: BuyerProfile | null;
  loading: boolean;
  logout: () => Promise<void>;
  refresh: () => Promise<BuyerProfile | null>;
  redirectToLogin: (targetPath?: string) => void;
}

const BuyerSessionContext = createContext<BuyerSessionContextValue | null>(null);

/**
 * 构造安全的同源登录跳转链接（防止开放重定向）：
 * 仅允许以单斜杠 `/` 开头且非 `//`、非 `/login` 的同源站内路径。
 */
export function buildSafeLoginUrl(targetPath?: string): string {
  let raw = targetPath;
  if (!raw && typeof window !== "undefined") {
    raw = `${window.location.pathname}${window.location.search}`;
  }
  const safePath =
    raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/login")
      ? raw
      : "/store";
  return `/login?redirect=${encodeURIComponent(safePath)}`;
}

export function BuyerSessionProvider({ children }: { children: React.ReactNode }) {
  const [buyer, setBuyer] = useState<BuyerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const sessionGenRef = useRef(0);

  const refresh = useCallback(async (): Promise<BuyerProfile | null> => {
    const reqGen = ++sessionGenRef.current;
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (sessionGenRef.current !== reqGen) return null;
      if (!res.ok) {
        setBuyer(null);
        return null;
      }
      const data = await res.json().catch(() => ({}));
      if (sessionGenRef.current !== reqGen) return null;
      const nextBuyer =
        data?.authenticated && data?.user
          ? ({
              id: String(data.user.id),
              username: String(data.user.username),
              nickname: String(data.user.nickname || data.user.username),
              email: data.user.email ? String(data.user.email) : undefined,
              region: String(data.user.region || "华东区"),
              role: String(data.user.role || "BUYER"),
            } as BuyerProfile)
          : null;
      setBuyer(nextBuyer);
      return nextBuyer;
    } catch {
      if (sessionGenRef.current === reqGen) {
        setBuyer(null);
      }
      return null;
    } finally {
      if (sessionGenRef.current === reqGen) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    sessionGenRef.current += 1;
    setBuyer(null);
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
    } catch {
      // ignore network error on sign-out
    }
  }, []);

  const redirectToLogin = useCallback((targetPath?: string) => {
    sessionGenRef.current += 1;
    setBuyer(null);
    if (typeof window !== "undefined") {
      window.location.assign(buildSafeLoginUrl(targetPath));
    }
  }, []);

  const value = useMemo<BuyerSessionContextValue>(
    () => ({
      buyer,
      loading,
      logout,
      refresh,
      redirectToLogin,
    }),
    [buyer, loading, logout, refresh, redirectToLogin]
  );

  return (
    <BuyerSessionContext.Provider value={value}>
      {children}
    </BuyerSessionContext.Provider>
  );
}

export function useBuyerSession(): BuyerSessionContextValue {
  const ctx = useContext(BuyerSessionContext);
  if (!ctx) {
    throw new Error("useBuyerSession must be used within BuyerSessionProvider");
  }
  return ctx;
}
