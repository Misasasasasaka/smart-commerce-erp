"use client";

import React from "react";
import { CheckCircle2 } from "lucide-react";
import { BuyerSessionProvider } from "./BuyerSessionContext";
import { CartProvider, useCart } from "./CartContext";
import { StoreNavbar } from "./StoreNavbar";
import { CartDrawer } from "./CartDrawer";
import { StoreAiGuide } from "./StoreAiGuide";

function StoreToast() {
  const { toastMessage } = useCart();
  if (!toastMessage) return null;
  return (
    <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-medium shadow-xl flex items-center gap-2 pointer-events-none max-w-[90vw] truncate">
      <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
      <span className="truncate">{toastMessage}</span>
    </div>
  );
}

export function StoreShell({ children }: { children: React.ReactNode }) {
  return (
    <BuyerSessionProvider>
      <CartProvider>
        <div className="min-h-screen bg-[var(--el-bg-color-page)] text-[var(--el-text-color-primary)] transition-colors">
          <StoreNavbar />
          <StoreToast />
          {children}
          <CartDrawer />
          <StoreAiGuide />
        </div>
      </CartProvider>
    </BuyerSessionProvider>
  );
}
