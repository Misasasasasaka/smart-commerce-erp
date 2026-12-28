"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export interface BuyerProfile {
  id: string;
  username: string;
  nickname: string;
  region: string;
  role: string;
}

export interface DemoBuyerOption {
  username: string;
  nickname: string;
  region: string;
}

interface BuyerSessionContextValue {
  buyer: BuyerProfile | null;
  demoBuyers: DemoBuyerOption[];
  loading: boolean;
  loginAs: (username: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const BuyerSessionContext = createContext<BuyerSessionContextValue | null>(null);

export function BuyerSessionProvider({ children }: { children: React.ReactNode }) {
  const [buyer, setBuyer] = useState<BuyerProfile | null>(null);
  const [demoBuyers, setDemoBuyers] = useState<DemoBuyerOption[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/store/session", { cache: "no-store" });
      const data = await res.json();
      if (res.ok) {
        setBuyer(data.authenticated ? data.buyer : null);
        setDemoBuyers(Array.isArray(data.demoBuyers) ? data.demoBuyers : []);
      }
    } catch {
      // ignore network error during background check
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const loginAs = useCallback(async (username: string) => {
    try {
      const res = await fetch("/api/store/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || "登录失败" };
      }
      setBuyer(data.buyer);
      return { ok: true };
    } catch {
      return { ok: false, error: "网络异常，请重试" };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/store/session", { method: "DELETE" });
    } finally {
      setBuyer(null);
    }
  }, []);

  const value = useMemo<BuyerSessionContextValue>(
    () => ({
      buyer,
      demoBuyers,
      loading,
      loginAs,
      logout,
      refresh,
    }),
    [buyer, demoBuyers, loading, loginAs, logout, refresh]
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
