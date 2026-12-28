"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Package,
  Search,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  X,
} from "lucide-react";
import { useCart } from "@/components/store/CartContext";
import { STORE_COUPONS } from "@/components/store/coupons";
import { formatCurrency } from "@/lib/format";

interface StoreProduct {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  brand: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  totalSales: number;
  imageEmoji: string;
  description: string;
  reviewCount: number;
  avgRating: number;
  discountRate: number | null;
}

interface CategoryStat {
  name: string;
  count: number;
}

interface CampaignBanner {
  id: string;
  name: string;
  dateRange: string;
  progress: number;
  status: string;
}

interface HeroSlide {
  badge: string;
  title: string;
  subtitle: string;
  gradient: string;
  ctaLabel: string;
  ctaHref: string;
}

const DEFAULT_GRADIENTS = [
  "from-[#1677ff] via-blue-600 to-indigo-600",
  "from-indigo-600 via-violet-600 to-fuchsia-600",
  "from-emerald-600 via-teal-600 to-cyan-600",
];

export default function StorefrontPage() {
  const router = useRouter();
  const { addItem, totalCount, selectedSubtotal, setDrawerOpen, hydrated, syncProductStocks } =
    useCart();

  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [categories, setCategories] = useState<CategoryStat[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignBanner[]>([]);
  const [category, setCategory] = useState("ALL");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [sort, setSort] = useState("sales_desc");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        category,
        q: debouncedQ,
        sort,
        inStockOnly: String(inStockOnly),
      });
      const res = await fetch(`/api/store/products?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "加载商品失败");
      }
      const list: StoreProduct[] = data.products || [];
      setProducts(list);
      setCategories(data.categories || []);
      setCampaigns(data.campaigns || []);

      if (list.length > 0) {
        const stockMap: Record<string, { stock: number; price: number }> = {};
        for (const p of list) {
          stockMap[p.id] = { stock: p.stock, price: p.price };
        }
        syncProductStocks(stockMap);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "网络异常，请重试");
    } finally {
      setLoading(false);
    }
  }, [category, debouncedQ, sort, inStockOnly, syncProductStocks]);

  useEffect(() => {
    load();
  }, [load]);

  const heroSlides: HeroSlide[] =
    campaigns.length > 0
      ? campaigns.slice(0, 3).map((c, idx) => ({
          badge: `${c.status} · ${c.dateRange}`,
          title: c.name,
          subtitle:
            idx === 0
              ? "全场满 199 减 20、满 399 减 50、满 599 减 80，所有库存实时同步自 ERP 仓储系统。"
              : idx === 1
                ? "多商品一键合并结算，下单自动扣减库存并生成库存流水，支持全程物流与售后评价。"
                : "右下角全新 AI 智能导购已上线，按你的预算与场景实时推荐高性价比现货好物。",
          gradient: DEFAULT_GRADIENTS[idx % DEFAULT_GRADIENTS.length],
          ctaLabel: idx === 0 ? "前往结算中心" : "查看我的订单",
          ctaHref: idx === 0 ? "/store/cart" : "/store/orders",
        }))
      : [
          {
            badge: "年终双旦大促 · C 端下单实时扣减 ERP 库存",
            title: "智联优品精选商城",
            subtitle:
              "所有商品库存与价格直接同步自 B 端 ERP 数据库，支持购物车多品结算、优惠券满减与售后评价闭环。",
            gradient: DEFAULT_GRADIENTS[0],
            ctaLabel: "查看我的订单",
            ctaHref: "/store/orders",
          },
        ];

  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % heroSlides.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [heroSlides.length]);

  const activeSlide = heroSlides[slideIdx % heroSlides.length];

  function handleAddToCart(p: StoreProduct) {
    addItem({
      productId: p.id,
      skuCode: p.skuCode,
      name: p.name,
      category: p.category,
      spec: p.spec,
      price: p.price,
      originalPrice: p.originalPrice,
      stock: p.stock,
      imageEmoji: p.imageEmoji,
      quantity: 1,
    });
  }

  function handleBuyNow(p: StoreProduct) {
    const res = addItem({
      productId: p.id,
      skuCode: p.skuCode,
      name: p.name,
      category: p.category,
      spec: p.spec,
      price: p.price,
      originalPrice: p.originalPrice,
      stock: p.stock,
      imageEmoji: p.imageEmoji,
      quantity: 1,
    });
    if (res.ok) {
      router.push("/store/cart");
    }
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      {/* Campaign Hero Carousel */}
      <section
        className={`relative rounded-2xl bg-gradient-to-r ${activeSlide.gradient} text-white p-5 sm:p-8 shadow-md overflow-hidden transition-all`}
      >
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-white/15 backdrop-blur">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{activeSlide.badge}</span>
            </div>
            <h1 className="text-xl sm:text-3xl font-bold tracking-tight">
              {activeSlide.title}
            </h1>
            <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
              {activeSlide.subtitle}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {STORE_COUPONS.map((c) => (
                <span
                  key={c.code}
                  className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-black/20 backdrop-blur border border-white/15"
                >
                  <Tag className="w-3 h-3" />
                  {c.label}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href={activeSlide.ctaHref}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white text-[#1677ff] text-sm font-semibold hover:bg-blue-50 transition shadow-sm"
            >
              {activeSlide.ctaLabel}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-medium backdrop-blur border border-white/20 transition"
            >
              <ShoppingCart className="w-4 h-4" />
              购物车 {hydrated && totalCount > 0 ? `(${totalCount})` : ""}
            </button>
          </div>
        </div>

        {/* Carousel Controls */}
        {heroSlides.length > 1 && (
          <div className="mt-5 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {heroSlides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`切换到第 ${idx + 1} 张活动横幅`}
                  onClick={() => setSlideIdx(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === slideIdx % heroSlides.length ? "w-6 bg-white" : "w-2 bg-white/40"
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="上一张活动横幅"
                onClick={() =>
                  setSlideIdx((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)
                }
                className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="下一张活动横幅"
                onClick={() => setSlideIdx((prev) => (prev + 1) % heroSlides.length)}
                className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Filter & Sort Toolbar */}
      <section className="saas-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Categories */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategory("ALL")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition border ${
                category === "ALL"
                  ? "bg-[#1677ff] text-white border-[#1677ff] shadow-sm"
                  : "bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-[#1677ff]"
              }`}
            >
              全部商品
            </button>
            {categories.map((cat) => (
              <button
                key={cat.name}
                type="button"
                onClick={() => setCategory(cat.name)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition border ${
                  category === cat.name
                    ? "bg-[#1677ff] text-white border-[#1677ff] shadow-sm"
                    : "bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)] border-[var(--el-border-color-light)] hover:border-[#1677ff]"
                }`}
              >
                {cat.name}
                <span className="ml-1 opacity-75">({cat.count})</span>
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[var(--el-text-color-secondary)] absolute left-3 top-2.5" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索商品名称、品牌或规格..."
              className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] border border-[var(--el-border-color-light)] rounded-full focus:outline-none focus:border-[#1677ff]"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label="清空搜索关键词"
                className="absolute right-2.5 top-2 p-0.5 rounded-full text-[var(--el-text-color-secondary)] hover:text-[var(--el-text-color-primary)] hover:bg-[var(--el-bg-color)] transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Sort & Stock Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--el-border-color-light)] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[var(--el-text-color-secondary)]">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              排序：
            </span>
            {[
              { value: "sales_desc", label: "销量优先" },
              { value: "price_asc", label: "价格从低到高" },
              { value: "price_desc", label: "价格从高到低" },
              { value: "discount_desc", label: "折扣力度" },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSort(opt.value)}
                className={`px-2.5 py-1 rounded-lg transition ${
                  sort === opt.value
                    ? "bg-[var(--el-color-primary-light-9)] text-[#1677ff] font-semibold"
                    : "text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[var(--el-text-color-regular)]">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => setInStockOnly(e.target.checked)}
              className="rounded accent-[#1677ff]"
            />
            仅看有货商品
          </label>
        </div>
      </section>

      {/* Error State */}
      {error && (
        <div className="saas-card p-6 text-center space-y-3 border-rose-500/30">
          <p className="text-sm text-rose-500">{error}</p>
          <button
            type="button"
            onClick={load}
            className="px-4 py-2 rounded-lg bg-[#1677ff] text-white text-xs font-medium"
          >
            重新加载
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="saas-card overflow-hidden animate-pulse">
              <div className="h-44 bg-[var(--el-fill-color-light)]" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 w-2/3 rounded bg-[var(--el-fill-color-light)]" />
                <div className="h-3 w-full rounded bg-[var(--el-fill-color-light)]" />
                <div className="h-3 w-1/2 rounded bg-[var(--el-fill-color-light)]" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && products.length === 0 && (
        <div className="saas-card p-12 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--el-fill-color-light)] flex items-center justify-center">
            <Package className="w-7 h-7 text-[var(--el-text-color-secondary)]" />
          </div>
          <div className="text-base font-semibold text-[var(--el-text-color-primary)]">
            未找到符合条件的商品
          </div>
          <p className="text-xs text-[var(--el-text-color-secondary)]">
            试试清空关键词或切换其他分类查看全部精选好物
          </p>
          <button
            type="button"
            onClick={() => {
              setCategory("ALL");
              setQ("");
              setInStockOnly(false);
              setSort("sales_desc");
            }}
            className="px-4 py-2 rounded-lg bg-[#1677ff] text-white text-xs font-medium"
          >
            重置筛选条件
          </button>
        </div>
      )}

      {/* Product Grid */}
      {!loading && !error && products.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {products.map((p) => {
            const isLowStock = p.stock > 0 && p.stock <= 10;
            return (
              <article
                key={p.id}
                className="saas-card overflow-hidden flex flex-col justify-between hover:shadow-lg hover:border-[#1677ff]/40 transition group"
              >
                <div>
                  <Link
                    href={`/store/product/${p.id}`}
                    className="block h-44 bg-gradient-to-br from-[var(--el-fill-color-light)] to-[var(--el-color-primary-light-9)] flex items-center justify-center text-6xl relative overflow-hidden"
                  >
                    <span className="group-hover:scale-110 transition-transform duration-300">
                      {p.imageEmoji}
                    </span>
                    <span className="absolute top-3 left-3 text-[11px] px-2 py-0.5 rounded-full bg-[var(--el-bg-color)]/90 text-[var(--el-text-color-regular)] border border-[var(--el-border-color-light)]">
                      {p.category}
                    </span>
                    {p.discountRate && (
                      <span className="absolute bottom-3 left-3 text-[11px] px-2 py-0.5 rounded-full bg-rose-500 text-white font-semibold shadow-sm">
                        {p.discountRate} 折
                      </span>
                    )}
                    <span
                      className={`absolute top-3 right-3 text-[11px] px-2 py-0.5 rounded-full font-medium border ${
                        p.stock <= 0
                          ? "bg-slate-500/15 text-slate-500 border-slate-500/20"
                          : isLowStock
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25"
                            : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                      }`}
                    >
                      {p.stock <= 0 ? "已售罄" : isLowStock ? `仅剩 ${p.stock} 件` : `现货 ${p.stock} 件`}
                    </span>
                  </Link>

                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--el-text-color-secondary)]">
                      <span>{p.brand}</span>
                      <span className="inline-flex items-center gap-1 text-amber-500 font-medium">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {p.avgRating.toFixed(1)}
                        <span className="text-[var(--el-text-color-secondary)] font-normal">
                          ({p.reviewCount}评)
                        </span>
                      </span>
                    </div>

                    <Link
                      href={`/store/product/${p.id}`}
                      className="block font-bold text-[var(--el-text-color-primary)] hover:text-[#1677ff] text-base line-clamp-1 transition"
                    >
                      {p.name}
                    </Link>

                    <p className="text-xs text-[var(--el-text-color-secondary)] line-clamp-2 min-h-[32px]">
                      {p.description}
                    </p>

                    <div className="text-xs text-[var(--el-text-color-secondary)] flex items-center justify-between gap-2">
                      <span className="truncate min-w-0">规格：{p.spec}</span>
                      <span className="shrink-0">已售 {p.totalSales.toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                <div className="px-4 pb-4 pt-3 border-t border-[var(--el-border-color-light)] space-y-3">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <span className="text-lg font-bold text-rose-500">
                        {formatCurrency(p.price)}
                      </span>
                      {p.originalPrice > p.price && (
                        <span className="text-xs text-[var(--el-text-color-secondary)] line-through ml-1.5">
                          {formatCurrency(p.originalPrice)}
                        </span>
                      )}
                    </div>
                    <Link
                      href={`/store/product/${p.id}`}
                      className="text-xs text-[#1677ff] hover:underline"
                    >
                      查看详情
                    </Link>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={p.stock <= 0}
                      onClick={() => handleAddToCart(p)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#1677ff] text-[#1677ff] hover:bg-[var(--el-color-primary-light-9)] disabled:opacity-40 disabled:cursor-not-allowed disabled:border-[var(--el-border-color-light)] disabled:text-[var(--el-text-color-secondary)] text-xs font-medium transition"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      加入购物车
                    </button>
                    <button
                      type="button"
                      disabled={p.stock <= 0}
                      onClick={() => handleBuyNow(p)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] disabled:bg-slate-400 dark:disabled:bg-slate-600 disabled:cursor-not-allowed text-white text-xs font-medium transition"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      {p.stock > 0 ? "立即购买" : "已售罄"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Floating Cart Bar (bottom-left, compact on <=320px so it never collides with bottom-right AI Guide) */}
      {hydrated && totalCount > 0 && (
        <div className="fixed bottom-4 left-4 z-30" data-testid="store-floating-cart">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-2 px-2.5 min-[380px]:px-3.5 py-2 rounded-full bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] shadow-xl hover:border-[#1677ff] transition max-w-[calc(100vw-6.5rem)]"
          >
            <span className="relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#1677ff] text-white shrink-0">
              <ShoppingCart className="w-4 h-4" />
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                {totalCount > 99 ? "99+" : totalCount}
              </span>
            </span>
            <div className="text-left pr-1 min-w-0">
              <div className="text-[11px] text-[var(--el-text-color-secondary)] leading-tight hidden min-[380px]:block">
                购物车已选
              </div>
              <div className="text-xs sm:text-sm font-bold text-rose-500 leading-tight truncate">
                {formatCurrency(selectedSubtotal)}
              </div>
            </div>
          </button>
        </div>
      )}
    </main>
  );
}
