"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { ArrowRight, Minus, Plus, ShoppingCart, Trash2, X } from "lucide-react";
import { getMaxPurchasableQty, useCart } from "./CartContext";
import { STORE_COUPONS } from "./coupons";
import { formatCurrency } from "@/lib/format";

export function CartDrawer() {
  const {
    items,
    drawerOpen,
    setDrawerOpen,
    checkoutLocked,
    unavailableCount,
    selectedCount,
    selectedSubtotal,
    updateQuantity,
    removeItem,
    removeUnavailableItems,
    toggleSelect,
    toggleSelectAll,
  } = useCart();

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen, setDrawerOpen]);

  if (!drawerOpen) return null;

  const availableItems = items.filter((i) => !i.unavailable && i.stock > 0);
  const allSelected = availableItems.length > 0 && availableItems.every((i) => i.selected);
  const nextCoupon = STORE_COUPONS.find((c) => selectedSubtotal < c.minSpend);
  const bestCoupon = [...STORE_COUPONS].reverse().find((c) => selectedSubtotal >= c.minSpend);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
      onClick={() => setDrawerOpen(false)}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="购物车抽屉"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-[var(--el-bg-color)] border-l border-[var(--el-border-color-light)] shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--el-border-color-light)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-[#1677ff]" />
            <h2 className="font-bold text-base text-[var(--el-text-color-primary)]">
              购物车（{items.length} 款）
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="关闭购物车抽屉"
            className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)] hover:text-[var(--el-text-color-primary)] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Promo Bar */}
        {items.length > 0 && (
          <div className="px-5 py-2.5 text-xs bg-[var(--el-color-primary-light-9)] border-b border-[var(--el-border-color-light)] text-[var(--el-text-color-regular)] flex items-center justify-between gap-2">
            {checkoutLocked ? (
              <span className="text-amber-600 dark:text-amber-400 font-medium">
                订单正在提交中，购物车已临时锁定
              </span>
            ) : bestCoupon ? (
              <span>
                已享优惠门槛：<strong className="text-[#1677ff]">{bestCoupon.label}</strong>（结算页可勾选）
              </span>
            ) : nextCoupon ? (
              <span>
                再买 <strong className="text-rose-500">{formatCurrency(nextCoupon.minSpend - selectedSubtotal)}</strong> 可享{" "}
                <strong>{nextCoupon.label}</strong>
              </span>
            ) : (
              <span>全场享包邮与 7 天无理由退换</span>
            )}
          </div>
        )}

        {/* Item List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[var(--el-bg-color-page)]">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-[var(--el-fill-color-light)] flex items-center justify-center text-3xl">
                🛒
              </div>
              <div className="text-sm font-medium text-[var(--el-text-color-primary)]">
                购物车还是空的
              </div>
              <p className="text-xs text-[var(--el-text-color-secondary)] max-w-[220px]">
                去商城逛逛精选好物，支持多商品合并结算与满减优惠券。
              </p>
              <Link
                href="/store"
                onClick={() => setDrawerOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-xs font-medium transition"
              >
                去挑选商品
              </Link>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-1 text-xs text-[var(--el-text-color-secondary)]">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    disabled={checkoutLocked || availableItems.length === 0}
                    onChange={(e) => toggleSelectAll(e.target.checked)}
                    className="rounded border-[var(--el-border-color-light)] accent-[#1677ff]"
                  />
                  全选可购商品
                </label>
                <div className="flex items-center gap-2">
                  {unavailableCount > 0 && (
                    <button
                      type="button"
                      disabled={checkoutLocked}
                      onClick={removeUnavailableItems}
                      className="text-rose-500 hover:underline disabled:opacity-40"
                    >
                      清理失效({unavailableCount})
                    </button>
                  )}
                  <span>已选 {selectedCount} 件</span>
                </div>
              </div>

              {items.map((item) => {
                const isUnavailable = Boolean(item.unavailable) || item.stock <= 0;
                return (
                  <div
                    key={item.productId}
                    className={`saas-card p-3 flex items-start gap-3 transition ${
                      isUnavailable ? "opacity-65" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!isUnavailable && item.selected}
                      disabled={checkoutLocked || isUnavailable}
                      onChange={() => toggleSelect(item.productId)}
                      className="mt-4 rounded border-[var(--el-border-color-light)] accent-[#1677ff]"
                    />
                    <Link
                      href={`/store/product/${item.productId}`}
                      onClick={() => setDrawerOpen(false)}
                      className="w-14 h-14 rounded-xl bg-[var(--el-fill-color-light)] flex items-center justify-center text-2xl shrink-0 border border-[var(--el-border-color-light)]"
                    >
                      {item.imageEmoji}
                    </Link>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/store/product/${item.productId}`}
                          onClick={() => setDrawerOpen(false)}
                          className="text-sm font-semibold text-[var(--el-text-color-primary)] hover:text-[#1677ff] line-clamp-1"
                        >
                          {item.name}
                        </Link>
                        <button
                          type="button"
                          disabled={checkoutLocked}
                          onClick={() => removeItem(item.productId)}
                          aria-label={`移除 ${item.name}`}
                          className="text-[var(--el-text-color-secondary)] hover:text-rose-500 disabled:opacity-40 p-0.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-[11px] text-[var(--el-text-color-secondary)] flex items-center gap-1.5">
                        <span>{item.spec}</span>
                        {isUnavailable ? (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500 font-medium">
                            {item.unavailableReason || "不可购买"}
                          </span>
                        ) : (
                          <span>· 库存 {item.stock} 件</span>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-sm font-bold text-rose-500">
                          {formatCurrency(item.price)}
                        </span>
                        <div className="inline-flex items-center rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)]">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                            disabled={checkoutLocked || isUnavailable || item.quantity <= 1}
                            aria-label="减少数量"
                            className="p-1 text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--el-fill-color-light)]"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2.5 text-xs font-medium text-[var(--el-text-color-primary)]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                            disabled={checkoutLocked || isUnavailable || item.quantity >= getMaxPurchasableQty(item.stock)}
                            aria-label="增加数量"
                            className="p-1 text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--el-fill-color-light)]"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="p-4 border-t border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[var(--el-text-color-secondary)]">
                已选 {selectedCount} 件可购商品合计
              </span>
              <span className="text-lg font-bold text-rose-500">
                {formatCurrency(selectedSubtotal)}
              </span>
            </div>
            <Link
              href="/store/cart"
              onClick={() => setDrawerOpen(false)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-semibold shadow-sm transition"
            >
              前往结算中心
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}
      </aside>
    </div>
  );
}
