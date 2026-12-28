"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Lock,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trash2,
  UserCheck,
} from "lucide-react";
import { getMaxPurchasableQty, useCart } from "@/components/store/CartContext";
import { buildSafeLoginUrl, useBuyerSession } from "@/components/store/BuyerSessionContext";
import { calculateCouponDiscount, STORE_COUPONS } from "@/components/store/coupons";
import { formatCurrency } from "@/lib/format";

interface CreatedOrder {
  id: string;
  orderNo: string;
  totalAmount: number;
  paymentMethod: string;
  shippingAddr: string;
  customerName: string;
  items: Array<{
    id: string;
    productName: string;
    spec: string;
    unitPrice: number;
    quantity: number;
  }>;
}

const REGIONS = ["华东区", "华南区", "华北区", "西南区", "华中区", "西北区"];
const PAYMENT_METHODS = ["微信支付", "支付宝", "银行卡"];

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `idem_${crypto.randomUUID()}`;
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function StoreCartPage() {
  const {
    items,
    hydrated,
    checkoutLocked,
    setCheckoutLocked,
    unavailableCount,
    selectedItems,
    selectedCount,
    selectedSubtotal,
    selectedOriginalSubtotal,
    updateQuantity,
    removeItem,
    removeUnavailableItems,
    toggleSelect,
    toggleSelectAll,
    reconcileCheckedOutItems,
    syncCartAvailability,
    showToast,
  } = useCart();

  const { buyer, redirectToLogin } = useBuyerSession();

  const [customerName, setCustomerName] = useState("青柠气泡水");
  const [region, setRegion] = useState("华东区");
  const [shippingAddr, setShippingAddr] = useState("上海市浦东新区张江高科技园区科苑路 88 号");
  const [paymentMethod, setPaymentMethod] = useState("微信支付");
  const [couponCode, setCouponCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncingStock, setSyncingStock] = useState(false);
  const [orderResult, setOrderResult] = useState<{
    order: CreatedOrder;
    discountAmount: number;
    couponCode: string | null;
  } | null>(null);

  useEffect(() => {
    if (buyer) {
      setCustomerName(buyer.nickname);
      setRegion(buyer.region || "华东区");
    }
  }, [buyer]);

  // 幂等键：仅当购物车或结算参数变化时刷新，防止连续双击造成重复下单
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const checkoutFingerprint = useMemo(
    () =>
      JSON.stringify({
        buyerId: buyer?.id || "",
        items: selectedItems.map((i) => ({ id: i.productId, q: i.quantity, s: i.spec })),
        customerName: customerName.trim(),
        region,
        shippingAddr: shippingAddr.trim(),
        paymentMethod,
        couponCode,
      }),
    [buyer?.id, selectedItems, customerName, region, shippingAddr, paymentMethod, couponCode]
  );

  useEffect(() => {
    idempotencyKeyRef.current = createIdempotencyKey();
  }, [checkoutFingerprint]);

  // 按购物车所有 productId 显式核验实时上架状态、库存、价格与规格，
  // 下架/失效商品自动标记不可购并取消勾选，避免单件过期商品阻断全单结算
  const cartIdsKey = useMemo(
    () =>
      Array.from(new Set(items.map((i) => i.productId)))
        .sort()
        .join(","),
    [items]
  );

  const syncCartStock = useCallback(async () => {
    if (!cartIdsKey) {
      setSyncError(null);
      return;
    }
    setSyncingStock(true);
    setSyncError(null);
    try {
      const res = await fetch(`/api/store/products?ids=${encodeURIComponent(cartIdsKey)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.availability) {
        throw new Error(data.error || "实时库存核验失败，请稍后重试");
      }
      syncCartAvailability(data.availability);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "实时库存核验失败，请检查网络后重试");
    } finally {
      setSyncingStock(false);
    }
  }, [cartIdsKey, syncCartAvailability]);

  useEffect(() => {
    if (!hydrated || !cartIdsKey) return;
    void syncCartStock();
  }, [hydrated, cartIdsKey, syncCartStock]);

  // 如果当前选中优惠券不再满足门槛则自动取消选中
  useEffect(() => {
    if (!couponCode) return;
    const { error: cErr } = calculateCouponDiscount(selectedSubtotal, couponCode);
    if (cErr) {
      setCouponCode("");
    }
  }, [selectedSubtotal, couponCode]);

  const { discountAmount } = useMemo(
    () => calculateCouponDiscount(selectedSubtotal, couponCode),
    [selectedSubtotal, couponCode]
  );

  const finalPayAmount = useMemo(
    () =>
      selectedItems.length > 0
        ? Number(Math.max(0.01, selectedSubtotal - discountAmount).toFixed(2))
        : 0,
    [selectedItems.length, selectedSubtotal, discountAmount]
  );

  const productDiscountSaved = Math.max(
    0,
    Number((selectedOriginalSubtotal - selectedSubtotal).toFixed(2))
  );
  const availableItems = items.filter((i) => !i.unavailable && i.stock > 0);
  const allSelected = availableItems.length > 0 && availableItems.every((i) => i.selected);

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || checkoutLocked || selectedItems.length === 0) return;
    if (!buyer) {
      redirectToLogin("/store/cart");
      return;
    }

    // 捕获本次提交的商品快照并锁定购物车，防止请求期间误改状态导致误删其他商品
    const submittedSnapshot = selectedItems.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      spec: i.spec,
    }));

    setError(null);
    setSubmitting(true);
    setCheckoutLocked(true);
    try {
      const res = await fetch("/api/store/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          items: submittedSnapshot,
          customerName,
          region,
          shippingAddr,
          paymentMethod,
          couponCode: couponCode || undefined,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        redirectToLogin("/store/cart");
        return;
      }
      if (!res.ok) {
        setError(data.error || "下单失败，请检查库存与填写信息");
        return;
      }

      setOrderResult({
        order: data.order,
        discountAmount: data.discountAmount || 0,
        couponCode: data.couponCode || null,
      });
      // 仅按本次提交快照精准核销对应商品与数量
      reconcileCheckedOutItems(submittedSnapshot);
      setCouponCode("");
    } catch {
      setError("网络请求异常，请稍后重试");
    } finally {
      setSubmitting(false);
      setCheckoutLocked(false);
    }
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--el-text-color-primary)]">
            购物车与多商品结算中心
          </h1>
          <p className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            支持多款商品合并结算、优惠券满减，下单时通过数据库事务原子扣减库存并写入库存流水。
          </p>
        </div>
        <Link
          href="/store"
          className="inline-flex items-center gap-1.5 text-sm text-[#1677ff] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          返回继续挑选
        </Link>
      </div>

      {/* Order Confirmation Banner */}
      {orderResult && (
        <section className="saas-card p-6 border-emerald-500/40 bg-emerald-500/5 space-y-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <h2 className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                下单成功！库存已实时扣减并同步至 B 端 ERP
              </h2>
              <div className="text-xs sm:text-sm text-[var(--el-text-color-regular)] flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  订单号：<strong className="font-mono">{orderResult.order.orderNo}</strong>
                </span>
                <span>收货人：{orderResult.order.customerName}</span>
                <span>支付方式：{orderResult.order.paymentMethod}</span>
                <span>
                  实付金额：
                  <strong className="text-rose-500">
                    {formatCurrency(orderResult.order.totalAmount)}
                  </strong>
                </span>
                {orderResult.couponCode && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    已用券 {orderResult.couponCode} 省 {formatCurrency(orderResult.discountAmount)}
                  </span>
                )}
              </div>
              <div className="pt-2 space-y-1 text-xs text-[var(--el-text-color-secondary)]">
                {orderResult.order.items.map((it) => (
                  <div key={it.id}>
                    · {it.productName}（{it.spec}）× {it.quantity} —{" "}
                    {formatCurrency(it.unitPrice * it.quantity)}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pl-9">
            <Link
              href="/store/orders"
              className="px-4 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-xs font-semibold transition"
            >
              前往我的订单中心
            </Link>
            <Link
              href="/admin/orders"
              className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] hover:border-[#1677ff] text-xs font-medium transition"
            >
              前往 B 端后台发货
            </Link>
            <Link
              href="/admin/stock-ledger"
              className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] hover:border-[#1677ff] text-xs font-medium transition"
            >
              查看库存流水记录
            </Link>
          </div>
        </section>
      )}

      {syncError && items.length > 0 && (
        <div className="saas-card p-3.5 border-amber-500/35 bg-amber-500/5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-700 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{syncError}</span>
          </div>
          <button
            type="button"
            disabled={syncingStock}
            onClick={() => void syncCartStock()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-50 font-medium transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingStock ? "animate-spin" : ""}`} />
            {syncingStock ? "核验中..." : "重新核验库存"}
          </button>
        </div>
      )}

      {!hydrated ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-pulse">
          <div className="lg:col-span-2 saas-card p-5 space-y-4">
            <div className="h-5 w-44 rounded bg-[var(--el-fill-color-light)]" />
            {[1, 2].map((n) => (
              <div key={n} className="flex gap-3 pt-3 border-t border-[var(--el-border-color-light)]">
                <div className="w-16 h-16 rounded-xl bg-[var(--el-fill-color-light)] shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-2/3 rounded bg-[var(--el-fill-color-light)]" />
                  <div className="h-3 w-1/3 rounded bg-[var(--el-fill-color-light)]" />
                  <div className="h-4 w-24 rounded bg-[var(--el-fill-color-light)]" />
                </div>
              </div>
            ))}
          </div>
          <div className="saas-card p-5 space-y-3">
            <div className="h-5 w-32 rounded bg-[var(--el-fill-color-light)]" />
            <div className="h-10 w-full rounded-lg bg-[var(--el-fill-color-light)]" />
            <div className="h-10 w-full rounded-lg bg-[var(--el-fill-color-light)]" />
            <div className="h-11 w-full rounded-xl bg-[var(--el-fill-color-light)]" />
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="saas-card p-12 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[var(--el-fill-color-light)] flex items-center justify-center">
            <ShoppingCart className="w-8 h-8 text-[var(--el-text-color-secondary)]" />
          </div>
          <div className="text-base font-semibold text-[var(--el-text-color-primary)]">
            购物车当前为空
          </div>
          <p className="text-xs text-[var(--el-text-color-secondary)]">
            挑选心仪商品加入购物车，可享满 199 减 20、满 399 减 50、满 599 减 80 优惠。
          </p>
          <Link
            href="/store"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-semibold transition"
          >
            去逛商城首页
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left: Cart Items */}
          <section className="lg:col-span-2 saas-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--el-border-color-light)] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-medium text-[var(--el-text-color-primary)]">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={checkoutLocked || availableItems.length === 0}
                  onChange={(e) => toggleSelectAll(e.target.checked)}
                  className="rounded accent-[#1677ff]"
                />
                全选可购商品（{availableItems.length}/{items.length} 款）
              </label>

              <div className="flex items-center gap-3 text-xs">
                {unavailableCount > 0 && (
                  <button
                    type="button"
                    disabled={checkoutLocked}
                    onClick={removeUnavailableItems}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 disabled:opacity-40 font-medium transition"
                  >
                    一键清理失效商品 ({unavailableCount})
                  </button>
                )}
                <span className="text-[var(--el-text-color-secondary)]">
                  已勾选 {selectedCount} 件
                </span>
              </div>
            </div>

            {unavailableCount > 0 && (
              <div className="px-5 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  检测到 {unavailableCount} 款已下架或售罄商品，已自动取消勾选，不会影响其余可购商品正常结算。
                </span>
              </div>
            )}

            <div className="divide-y divide-[var(--el-border-color-light)]">
              {items.map((item) => {
                const isUnavailable = Boolean(item.unavailable) || item.stock <= 0;
                return (
                  <div
                    key={item.productId}
                    className={`p-4 sm:p-5 flex items-start gap-3.5 ${
                      isUnavailable ? "opacity-65 bg-[var(--el-fill-color-light)]/50" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!isUnavailable && item.selected}
                      disabled={checkoutLocked || isUnavailable}
                      onChange={() => toggleSelect(item.productId)}
                      className="mt-5 rounded accent-[#1677ff]"
                    />

                    <Link
                      href={`/store/product/${item.productId}`}
                      className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] flex items-center justify-center text-3xl shrink-0"
                    >
                      {item.imageEmoji}
                    </Link>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <Link
                            href={`/store/product/${item.productId}`}
                            className="font-semibold text-sm sm:text-base text-[var(--el-text-color-primary)] hover:text-[#1677ff] line-clamp-1"
                          >
                            {item.name}
                          </Link>
                          <div className="text-xs text-[var(--el-text-color-secondary)] mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>规格：{item.spec}</span>
                            {isUnavailable ? (
                              <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-500 font-medium">
                                {item.unavailableReason || "已下架/不可购"}
                              </span>
                            ) : (
                              <span>· 实时库存 {item.stock} 件</span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={checkoutLocked}
                          onClick={() => removeItem(item.productId)}
                          aria-label={`删除 ${item.name}`}
                          className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:text-rose-500 hover:bg-[var(--el-fill-color-light)] disabled:opacity-40 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-base font-bold text-rose-500">
                            {formatCurrency(item.price)}
                          </span>
                          {item.originalPrice > item.price && (
                            <span className="text-xs text-[var(--el-text-color-secondary)] line-through">
                              {formatCurrency(item.originalPrice)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="inline-flex items-center rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)]">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                              disabled={checkoutLocked || isUnavailable || item.quantity <= 1}
                              aria-label="减少数量"
                              className="px-2.5 py-1.5 text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--el-fill-color-light)]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-3 text-xs sm:text-sm font-semibold text-[var(--el-text-color-primary)]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                              disabled={checkoutLocked || isUnavailable || item.quantity >= getMaxPurchasableQty(item.stock)}
                              aria-label="增加数量"
                              className="px-2.5 py-1.5 text-[var(--el-text-color-regular)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--el-fill-color-light)]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="text-sm font-bold text-[var(--el-text-color-primary)] min-w-[76px] text-right">
                            {isUnavailable ? "--" : formatCurrency(item.price * item.quantity)}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Right: Checkout Form */}
          <form onSubmit={handleCheckout} className="saas-card p-5 space-y-5 lg:sticky lg:top-20">
            <h2 className="text-base font-bold text-[var(--el-text-color-primary)] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#1677ff]" />
              确认结算信息
            </h2>

            {/* Signed Buyer Session Gate */}
            {buyer ? (
              <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>
                  已认证买家会话：<strong>{buyer.nickname}</strong>（{buyer.username}）
                </span>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>下单前请先完成统一安全登录</span>
                </div>
                <Link
                  href={buildSafeLoginUrl("/store/cart")}
                  data-testid="cart-login-link"
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white font-semibold transition"
                >
                  前往登录
                </Link>
              </div>
            )}

            {/* Coupons */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--el-text-color-secondary)] flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-rose-500" />
                模拟优惠券 / 满减抵扣
              </div>
              <div className="space-y-1.5">
                {STORE_COUPONS.map((c) => {
                  const eligible = selectedSubtotal >= c.minSpend;
                  const active = couponCode === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      disabled={checkoutLocked || !eligible}
                      onClick={() => setCouponCode(active ? "" : c.code)}
                      className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition flex items-center justify-between ${
                        active
                          ? "border-[#1677ff] bg-[var(--el-color-primary-light-9)] text-[#1677ff]"
                          : eligible
                            ? "border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] hover:border-[#1677ff]"
                            : "border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)] opacity-60 cursor-not-allowed"
                      }`}
                    >
                      <div>
                        <div className="font-semibold">{c.label}</div>
                        <div className="text-[11px] opacity-80">{c.description}</div>
                      </div>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-black/5 dark:bg-white/10">
                        {active ? "已选" : eligible ? c.code : `差¥${(c.minSpend - selectedSubtotal).toFixed(0)}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Shipping Details */}
            <div className="space-y-3 text-xs sm:text-sm pt-2 border-t border-[var(--el-border-color-light)]">
              <div className="text-xs font-medium text-[var(--el-text-color-secondary)] flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#1677ff]" />
                收货信息与支付方式
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[var(--el-text-color-secondary)]">收货人昵称</label>
                <input
                  required
                  disabled={checkoutLocked}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] disabled:opacity-60 focus:outline-none focus:border-[#1677ff]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--el-text-color-secondary)]">所在区域</label>
                  <select
                    disabled={checkoutLocked}
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] disabled:opacity-60 focus:outline-none focus:border-[#1677ff]"
                  >
                    {REGIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--el-text-color-secondary)]">支付方式</label>
                  <select
                    disabled={checkoutLocked}
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] disabled:opacity-60 focus:outline-none focus:border-[#1677ff]"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[var(--el-text-color-secondary)]">详细收货地址</label>
                <textarea
                  required
                  disabled={checkoutLocked}
                  rows={2}
                  value={shippingAddr}
                  onChange={(e) => setShippingAddr(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] disabled:opacity-60 focus:outline-none focus:border-[#1677ff]"
                />
              </div>
            </div>

            {/* Price Breakdown */}
            <div className="space-y-2 pt-3 border-t border-[var(--el-border-color-light)] text-xs">
              <div className="flex justify-between text-[var(--el-text-color-regular)]">
                <span>商品总额（{selectedCount} 件）</span>
                <span>{formatCurrency(selectedSubtotal)}</span>
              </div>
              {productDiscountSaved > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>活动直降已省</span>
                  <span>-{formatCurrency(productDiscountSaved)}</span>
                </div>
              )}
              {discountAmount > 0 && (
                <div className="flex justify-between text-rose-500 font-medium">
                  <span>优惠券抵扣（{couponCode}）</span>
                  <span>-{formatCurrency(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-[var(--el-text-color-regular)]">
                <span>运费</span>
                <span className="text-emerald-600 dark:text-emerald-400">免运费</span>
              </div>
              <div className="flex items-baseline justify-between pt-2 border-t border-[var(--el-border-color-light)]">
                <span className="text-sm font-semibold text-[var(--el-text-color-primary)]">
                  实付合计
                </span>
                <span className="text-2xl font-bold text-rose-500">
                  {formatCurrency(finalPayAmount)}
                </span>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || checkoutLocked || !buyer || selectedItems.length === 0}
              className="w-full py-3 rounded-xl bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting
                ? "事务下单处理中..."
                : !buyer
                  ? "请先登录买家账号"
                  : `提交订单并模拟支付 (${formatCurrency(finalPayAmount)})`}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
