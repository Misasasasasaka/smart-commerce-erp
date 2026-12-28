"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trash2,
} from "lucide-react";
import { useCart } from "@/components/store/CartContext";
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
    selectedItems,
    selectedCount,
    selectedSubtotal,
    selectedOriginalSubtotal,
    updateQuantity,
    removeItem,
    toggleSelect,
    toggleSelectAll,
    clearSelected,
    syncProductStocks,
  } = useCart();

  const [customerName, setCustomerName] = useState("青柠气泡水");
  const [region, setRegion] = useState("华东区");
  const [shippingAddr, setShippingAddr] = useState("上海市浦东新区张江高科技园区科苑路 88 号");
  const [paymentMethod, setPaymentMethod] = useState("微信支付");
  const [couponCode, setCouponCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderResult, setOrderResult] = useState<{
    order: CreatedOrder;
    discountAmount: number;
    couponCode: string | null;
  } | null>(null);

  // 幂等键：仅当购物车或结算参数变化时刷新，防止连续双击造成重复下单
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const checkoutFingerprint = useMemo(
    () =>
      JSON.stringify({
        items: selectedItems.map((i) => ({ id: i.productId, q: i.quantity, s: i.spec })),
        customerName: customerName.trim(),
        region,
        shippingAddr: shippingAddr.trim(),
        paymentMethod,
        couponCode,
      }),
    [selectedItems, customerName, region, shippingAddr, paymentMethod, couponCode]
  );

  useEffect(() => {
    idempotencyKeyRef.current = createIdempotencyKey();
  }, [checkoutFingerprint]);

  // 页面加载时同步最新库存与价格
  useEffect(() => {
    let active = true;
    fetch("/api/store/products")
      .then((res) => res.json())
      .then((data) => {
        if (!active || !Array.isArray(data.products)) return;
        const map: Record<string, { stock: number; price: number }> = {};
        for (const p of data.products) {
          map[p.id] = { stock: p.stock, price: p.price };
        }
        syncProductStocks(map);
      })
      .catch(() => {
        // ignore background sync failure
      });
    return () => {
      active = false;
    };
  }, [syncProductStocks]);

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
  const allSelected = items.length > 0 && items.every((i) => i.selected);

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || selectedItems.length === 0) return;

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/store/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          items: selectedItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            spec: i.spec,
          })),
          customerName,
          region,
          shippingAddr,
          paymentMethod,
          couponCode: couponCode || undefined,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "下单失败，请检查库存与填写信息");
        return;
      }

      setOrderResult({
        order: data.order,
        discountAmount: data.discountAmount || 0,
        couponCode: data.couponCode || null,
      });
      clearSelected();
      setCouponCode("");
    } catch {
      setError("网络请求异常，请稍后重试");
    } finally {
      setSubmitting(false);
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

      {!hydrated ? (
        <div className="saas-card p-10 text-center text-sm text-[var(--el-text-color-secondary)]">
          正在加载购物车数据...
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
            <div className="px-5 py-3.5 border-b border-[var(--el-border-color-light)] flex items-center justify-between text-xs sm:text-sm">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-medium text-[var(--el-text-color-primary)]">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => toggleSelectAll(e.target.checked)}
                  className="rounded accent-[#1677ff]"
                />
                全选（共 {items.length} 款商品）
              </label>
              <span className="text-xs text-[var(--el-text-color-secondary)]">
                已勾选 {selectedCount} 件
              </span>
            </div>

            <div className="divide-y divide-[var(--el-border-color-light)]">
              {items.map((item) => (
                <div key={item.productId} className="p-4 sm:p-5 flex items-start gap-3.5">
                  <input
                    type="checkbox"
                    checked={item.selected}
                    disabled={item.stock <= 0}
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
                        <div className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
                          规格：{item.spec} · 实时库存 {item.stock} 件
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(item.productId)}
                        aria-label={`删除 ${item.name}`}
                        className="p-1.5 rounded-lg text-[var(--el-text-color-secondary)] hover:text-rose-500 hover:bg-[var(--el-fill-color-light)] transition"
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
                            disabled={item.quantity <= 1}
                            className="px-2.5 py-1.5 text-[var(--el-text-color-regular)] disabled:opacity-40 hover:bg-[var(--el-fill-color-light)]"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-3 text-xs sm:text-sm font-semibold text-[var(--el-text-color-primary)]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                            disabled={item.quantity >= item.stock}
                            className="px-2.5 py-1.5 text-[var(--el-text-color-regular)] disabled:opacity-40 hover:bg-[var(--el-fill-color-light)]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="text-sm font-bold text-[var(--el-text-color-primary)] min-w-[76px] text-right">
                          {formatCurrency(item.price * item.quantity)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Right: Checkout Form */}
          <form onSubmit={handleCheckout} className="saas-card p-5 space-y-5">
            <h2 className="text-base font-bold text-[var(--el-text-color-primary)] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#1677ff]" />
              确认结算信息
            </h2>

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
                      disabled={!eligible}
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
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#1677ff]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--el-text-color-secondary)]">所在区域</label>
                  <select
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#1677ff]"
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
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#1677ff]"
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
                  rows={2}
                  value={shippingAddr}
                  onChange={(e) => setShippingAddr(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] focus:outline-none focus:border-[#1677ff]"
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
              disabled={submitting || selectedItems.length === 0}
              className="w-full py-3 rounded-xl bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? "事务下单处理中..." : `提交订单并模拟支付 (${formatCurrency(finalPayAmount)})`}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
