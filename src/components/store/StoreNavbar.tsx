"use client";

import React from "react";
import Link from "next/link";
import { LayoutDashboard, PackageCheck, ShoppingBag } from "lucide-react";

export function StoreNavbar() {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link href="/store" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#1677ff] text-white flex items-center justify-center shadow-sm">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-slate-900 leading-tight">智联优品商城</div>
            <div className="text-[11px] text-slate-400">C 端买家前台 · 实时联动 ERP 库存</div>
          </div>
        </Link>

        <div className="flex items-center gap-3">
          <Link
            href="/store/orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-slate-600 hover:bg-slate-100 font-medium"
          >
            <PackageCheck className="w-4 h-4 text-[#1677ff]" />
            我的订单与售后
          </Link>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-medium shadow-sm transition"
          >
            <LayoutDashboard className="w-4 h-4" />
            进入 B 端运营后台
          </Link>
        </div>
      </div>
    </header>
  );
}
