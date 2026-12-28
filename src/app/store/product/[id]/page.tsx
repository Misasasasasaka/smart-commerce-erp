"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Truck,
} from "lucide-react";
import { getMaxPurchasableQty, MAX_CART_ITEM_QTY, useCart } from "@/components/store/CartContext";
import { formatCurrency, formatDateTime } from "@/lib/format";

interface ProductDetail {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  brand: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  unit: string;
  totalSales: number;
  status: string;
  imageEmoji: string;
  description: string;
  discountRate: number | null;
}

interface ReviewItem {
  id: string;
  rating: number;
  content: string;
  reply: string | null;
  createdAt: string;
  buyerName: string;
  buyerRegion: string;
}

interface RelatedProduct {
  id: string;
  name: string;
  category: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  imageEmoji: string;
}

interface ProductDetailResponse {
  product: ProductDetail;
  brandInfo: { name: string; logoEmoji: string; origin: string; description: string } | null;
  reviews: ReviewItem[];
  reviewStats: {
    count: number;
    avgRating: number;
    distribution: Record<number, number>;
  };
  relatedProducts: RelatedProduct[];
}

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { addItem } = useCart();

  const routeProductId = typeof params?.id === "string" ? params.id : "";
  const [data, setData] = useState<ProductDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);

  const requestGenRef = useRef(0);
  const activeProductIdRef = useRef("");
  const abortControllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (!routeProductId) return;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const reqGen = ++requestGenRef.current;
    activeProductIdRef.current = routeProductId;

    // 切换商品路由时立即清空旧商品状态，杜绝慢响应覆盖或误购上一个商品
    setData(null);
    setError(null);
    setLoading(true);
    setQty(1);

    try {
      const res = await fetch(`/api/store/products/${encodeURIComponent(routeProductId)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({}));
      if (requestGenRef.current !== reqGen || activeProductIdRef.current !== routeProductId) {
        return;
      }
      if (!res.ok) {
        throw new Error(json.error || "商品加载失败");
      }
      if (!json?.product || json.product.id !== routeProductId) {
        throw new Error("商品数据与当前页面不匹配，请重新加载");
      }
      setData(json);
      setQty(1);
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        return;
      }
      if (requestGenRef.current !== reqGen || activeProductIdRef.current !== routeProductId) {
        return;
      }
      setData(null);
      setError(e instanceof Error ? e.message : "加载商品详情失败");
    } finally {
      if (requestGenRef.current === reqGen && activeProductIdRef.current === routeProductId) {
        setLoading(false);
      }
    }
  }, [routeProductId]);

  useEffect(() => {
    void load();
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [load]);

  if (loading) {
    return (
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="saas-card p-8 animate-pulse grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="h-80 rounded-2xl bg-[var(--el-fill-color-light)]" />
          <div className="space-y-4">
            <div className="h-6 w-3/4 rounded bg-[var(--el-fill-color-light)]" />
            <div className="h-10 w-1/3 rounded bg-[var(--el-fill-color-light)]" />
            <div className="h-24 w-full rounded bg-[var(--el-fill-color-light)]" />
          </div>
        </div>
      </main>
    );
  }

  if (error || !data || data.product.id !== routeProductId) {
    return (
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <div className="saas-card p-10 text-center space-y-4">
          <div className="text-4xl">📦</div>
          <h1 className="text-lg font-bold text-[var(--el-text-color-primary)]">
            {error || "商品不存在"}
          </h1>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => load()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-primary)] hover:border-[#1677ff] text-sm font-medium transition"
            >
              重新加载
            </button>
            <Link
              href="/store"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1677ff] text-white text-sm font-medium"
            >
              <ArrowLeft className="w-4 h-4" />
              返回商城首页
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { product, brandInfo, reviews, reviewStats, relatedProducts } = data;
  const maxBuyQty = getMaxPurchasableQty(product.stock);
  const canBuy =
    !loading &&
    product.id === routeProductId &&
    product.status === "ON_SALE" &&
    maxBuyQty > 0;
  const safeQty = Math.max(1, Math.min(Math.max(1, maxBuyQty), qty));
  const savings = Math.max(0, Number((product.originalPrice - product.price).toFixed(2)));

  function handleAddToCart() {
    if (!canBuy || product.id !== routeProductId) return;
    addItem({
      productId: product.id,
      skuCode: product.skuCode,
      name: product.name,
      category: product.category,
      spec: product.spec,
      price: product.price,
      originalPrice: product.originalPrice,
      stock: product.stock,
      imageEmoji: product.imageEmoji,
      quantity: safeQty,
    });
  }

  function handleBuyNow() {
    if (!canBuy || product.id !== routeProductId) return;
    const res = addItem({
      productId: product.id,
      skuCode: product.skuCode,
      name: product.name,
      category: product.category,
      spec: product.spec,
      price: product.price,
      originalPrice: product.originalPrice,
      stock: product.stock,
      imageEmoji: product.imageEmoji,
      quantity: safeQty,
    });
    if (res.ok) {
      router.push("/store/cart");
    }
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-20 space-y-8">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-xs text-[var(--el-text-color-secondary)]">
        <Link href="/store" className="hover:text-[#1677ff] inline-flex items-center gap-1">
          <ArrowLeft className="w-3.5 h-3.5" />
          商城首页
        </Link>
        <span>/</span>
        <span>{product.category}</span>
        <span>/</span>
        <span className="text-[var(--el-text-color-primary)] truncate">{product.name}</span>
      </nav>

      {/* Main Product Card */}
      <section className="saas-card p-5 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Left Visual */}
        <div className="space-y-4">
          <div className="h-72 sm:h-96 rounded-2xl bg-gradient-to-br from-[var(--el-fill-color-light)] to-[var(--el-color-primary-light-9)] border border-[var(--el-border-color-light)] flex items-center justify-center text-8xl relative">
            <span>{product.imageEmoji}</span>
            {product.discountRate && (
              <span className="absolute top-4 left-4 px-3 py-1 rounded-full bg-rose-500 text-white text-xs font-bold shadow">
                限时 {product.discountRate} 折
              </span>
            )}
            <span className="absolute bottom-4 right-4 px-3 py-1 rounded-full bg-[var(--el-bg-color)]/90 text-[var(--el-text-color-secondary)] text-xs border border-[var(--el-border-color-light)] font-mono">
              SKU: {product.skuCode}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
            <div className="p-2.5 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-1">
              <Truck className="w-4 h-4 mx-auto text-[#1677ff]" />
              <div className="font-medium text-[var(--el-text-color-primary)]">
                官方直发
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-1">
              <RotateCcw className="w-4 h-4 mx-auto text-emerald-500" />
              <div className="font-medium text-[var(--el-text-color-primary)]">7天无理由</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] space-y-1">
              <ShieldCheck className="w-4 h-4 mx-auto text-amber-500" />
              <div className="font-medium text-[var(--el-text-color-primary)]">正品保障</div>
            </div>
          </div>
        </div>

        {/* Right Info & Actions */}
        <div className="flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--el-color-primary-light-9)] text-[#1677ff] font-medium">
                {brandInfo ? `${brandInfo.logoEmoji} ${brandInfo.name}` : product.brand}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                {product.category}
              </span>
              <span className="inline-flex items-center gap-1 text-amber-500 font-medium ml-auto">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {reviewStats.avgRating.toFixed(1)}（{reviewStats.count} 条评价）
              </span>
            </div>

            <h1 className="text-2xl font-bold text-[var(--el-text-color-primary)] leading-snug">
              {product.name}
            </h1>

            <p className="text-sm text-[var(--el-text-color-regular)] leading-relaxed">
              {product.description}
            </p>

            {/* Price Box */}
            <div className="p-4 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-xs text-[var(--el-text-color-secondary)]">双旦大促价</div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-3xl font-bold text-rose-500">
                    {formatCurrency(product.price)}
                  </span>
                  {product.originalPrice > product.price && (
                    <span className="text-sm text-[var(--el-text-color-secondary)] line-through">
                      {formatCurrency(product.originalPrice)}
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right text-xs space-y-1">
                {savings > 0 && (
                  <div className="inline-block px-2 py-0.5 rounded bg-rose-500/10 text-rose-500 font-medium">
                    立省 {formatCurrency(savings)}
                  </div>
                )}
                <div className="text-[var(--el-text-color-secondary)]">
                  累计已售 {product.totalSales.toLocaleString()} {product.unit}
                </div>
              </div>
            </div>

            {/* Real Catalog SKU Spec (only real inventory record, no fabricated variants) */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--el-text-color-secondary)]">
                在售库存规格（严格对应真实 SKU）
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#1677ff] bg-[var(--el-color-primary-light-9)] text-[#1677ff]">
                  <span>{product.spec}</span>
                  <span className="font-mono text-[10px] opacity-75">{product.skuCode}</span>
                </span>
              </div>
            </div>

            {/* Quantity & Real Stock */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3">
                <span className="text-xs font-medium text-[var(--el-text-color-secondary)]">
                  购买数量
                </span>
                <div className="inline-flex items-center rounded-xl border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)]">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    disabled={!canBuy || qty <= 1}
                    aria-label="减少数量"
                    className="px-3 py-2 text-[var(--el-text-color-regular)] disabled:opacity-40 hover:bg-[var(--el-fill-color-light)]"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, maxBuyQty)}
                    value={safeQty}
                    onChange={(e) => {
                      const val = Math.floor(Number(e.target.value) || 1);
                      setQty(Math.max(1, Math.min(Math.max(1, maxBuyQty), val)));
                    }}
                    className="w-16 text-center text-sm font-semibold bg-transparent text-[var(--el-text-color-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(Math.max(1, maxBuyQty), q + 1))}
                    disabled={!canBuy || safeQty >= maxBuyQty}
                    aria-label="增加数量"
                    className="px-3 py-2 text-[var(--el-text-color-regular)] disabled:opacity-40 hover:bg-[var(--el-fill-color-light)]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {product.stock > MAX_CART_ITEM_QTY && (
                  <span className="text-[11px] text-[var(--el-text-color-secondary)]">
                    单次限购 {MAX_CART_ITEM_QTY} 件
                  </span>
                )}
              </div>

              <div className="text-xs flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-[var(--el-text-color-secondary)]" />
                {canBuy ? (
                  <span
                    className={
                      product.stock <= 10
                        ? "text-amber-500 font-medium"
                        : "text-emerald-600 dark:text-emerald-400 font-medium"
                    }
                  >
                    实时库存 {product.stock} {product.unit}
                  </span>
                ) : (
                  <span className="text-rose-500 font-medium">当前暂不可售</span>
                )}
              </div>
            </div>
          </div>

          {/* CTA Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-[var(--el-border-color-light)]">
            <button
              type="button"
              disabled={!canBuy}
              onClick={handleAddToCart}
              className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-[#1677ff] text-[#1677ff] hover:bg-[var(--el-color-primary-light-9)] disabled:opacity-40 font-semibold text-sm transition"
            >
              <ShoppingCart className="w-4 h-4" />
              加入购物车
            </button>
            <button
              type="button"
              disabled={!canBuy}
              onClick={handleBuyNow}
              className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#1677ff] hover:bg-[#1d4ed8] disabled:bg-slate-400 text-white font-semibold text-sm shadow-sm transition"
            >
              <ShoppingBag className="w-4 h-4" />
              {canBuy ? `立即购买 (${formatCurrency(product.price * qty)})` : "商品已售罄/下架"}
            </button>
          </div>
        </div>
      </section>

      {/* Buyer Reviews Section */}
      <section className="saas-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--el-border-color-light)]">
          <div>
            <h2 className="text-lg font-bold text-[var(--el-text-color-primary)]">
              买家真实评价（{reviewStats.count}）
            </h2>
            <p className="text-xs text-[var(--el-text-color-secondary)] mt-0.5">
              评价数据实时来自 Prisma 数据库，已完成订单可在「我的订单与售后」发表评价
            </p>
          </div>
          <Link
            href="/store/orders"
            className="text-xs font-medium text-[#1677ff] hover:underline"
          >
            去我的订单写评价 →
          </Link>
        </div>

        {/* Rating Breakdown */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 items-center p-4 rounded-xl bg-[var(--el-fill-color-light)]">
          <div className="text-center space-y-1">
            <div className="text-4xl font-bold text-amber-500">
              {reviewStats.avgRating.toFixed(1)}
            </div>
            <div className="flex items-center justify-center gap-1">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star
                  key={s}
                  className={`w-4 h-4 ${
                    s <= Math.round(reviewStats.avgRating)
                      ? "fill-amber-400 text-amber-400"
                      : "text-slate-300 dark:text-slate-600"
                  }`}
                />
              ))}
            </div>
            <div className="text-xs text-[var(--el-text-color-secondary)]">
              共 {reviewStats.count} 条真实买家评价
            </div>
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            {[5, 4, 3, 2, 1].map((star) => {
              const cnt = reviewStats.distribution[star] || 0;
              const pct = reviewStats.count > 0 ? Math.round((cnt / reviewStats.count) * 100) : 0;
              return (
                <div key={star} className="flex items-center gap-2.5 text-xs">
                  <span className="w-8 text-right text-[var(--el-text-color-regular)]">
                    {star} 星
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-[var(--el-border-color-light)] overflow-hidden">
                    <div
                      className="h-full bg-amber-400 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-10 text-[var(--el-text-color-secondary)]">{cnt} 条</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Review List */}
        {reviews.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--el-text-color-secondary)]">
            暂无买家评价，下单收货后欢迎来分享你的真实体验！
          </div>
        ) : (
          <div className="divide-y divide-[var(--el-border-color-light)]">
            {reviews.map((r) => (
              <div key={r.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-[#1677ff]/15 text-[#1677ff] text-xs font-bold flex items-center justify-center">
                      {r.buyerName.slice(0, 1)}
                    </div>
                    <span className="text-sm font-semibold text-[var(--el-text-color-primary)]">
                      {r.buyerName}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--el-fill-color-light)] text-[var(--el-text-color-secondary)]">
                      {r.buyerRegion}
                    </span>
                    <span className="inline-flex items-center gap-0.5 ml-1">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-3.5 h-3.5 ${
                            s <= r.rating
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-300 dark:text-slate-600"
                          }`}
                        />
                      ))}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--el-text-color-secondary)]">
                    {formatDateTime(r.createdAt)}
                  </span>
                </div>
                <p className="text-sm text-[var(--el-text-color-regular)] leading-relaxed pl-9">
                  {r.content}
                </p>
                {r.reply && (
                  <div className="ml-9 p-3 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] text-xs text-[var(--el-text-color-regular)] flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#1677ff] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-[var(--el-text-color-primary)]">
                        商家回复：
                      </span>
                      {r.reply}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--el-text-color-primary)]">猜你喜欢</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {relatedProducts.map((rp) => (
              <Link
                key={rp.id}
                href={`/store/product/${rp.id}`}
                className="saas-card overflow-hidden hover:border-[#1677ff]/50 transition group"
              >
                <div className="h-32 bg-[var(--el-fill-color-light)] flex items-center justify-center text-5xl">
                  <span className="group-hover:scale-110 transition-transform">{rp.imageEmoji}</span>
                </div>
                <div className="p-3 space-y-1">
                  <div className="text-sm font-semibold text-[var(--el-text-color-primary)] line-clamp-1">
                    {rp.name}
                  </div>
                  <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                    {rp.spec}
                  </div>
                  <div className="text-sm font-bold text-rose-500">
                    {formatCurrency(rp.price)}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
