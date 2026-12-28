"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Search, ShoppingBag, Sparkles } from "lucide-react";
import { StoreNavbar } from "@/components/store/StoreNavbar";
import { formatCurrency } from "@/lib/format";

interface StoreProduct {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  spec: string;
  price: number;
  originalPrice: number;
  stock: number;
  totalSales: number;
  imageEmoji: string;
  description: string;
}

export default function StorefrontPage() {
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState("ALL");
  const [q, setQ] = useState("");
  const [checkoutProduct, setCheckoutProduct] = useState<StoreProduct | null>(null);
  const [qty, setQty] = useState(1);
  const [customerName, setCustomerName] = useState("青柠气泡水");
  const [paymentMethod, setPaymentMethod] = useState("微信支付");
  const [orderSuccess, setOrderSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ status: "ON_SALE", category, q });
    const res = await fetch(`/api/products?${params.toString()}`);
    const data = await res.json();
    setProducts(data.products || []);
    setCategories(data.categories || []);
  }, [category, q]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!checkoutProduct || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: checkoutProduct.id,
          quantity: qty,
          customerName,
          paymentMethod,
        }),
      });
      if (res.status === 401) {
        window.location.href = "/login?redirect=/store";
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setOrderSuccess(data.order.orderNo);
        setCheckoutProduct(null);
        setQty(1);
        load();
      } else {
        alert(data.error || "下单失败");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f7fa]">
      <StoreNavbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Hero Banner */}
        <section className="rounded-2xl bg-gradient-to-r from-[#1677ff] via-blue-600 to-indigo-600 text-white p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-md">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-white/15 backdrop-blur">
              <Sparkles className="w-3.5 h-3.5" />
              年终双旦大促 · C 端下单实时扣减 ERP 库存
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold">智联优品精选商城</h1>
            <p className="text-sm text-blue-100 max-w-xl">
              所有商品库存与价格直接同步自 B 端 ERP 数据库。在这里下单或申请售后后，可立即切换到 B 端后台查看实时订单、库存变化与 AI 助手分析。
            </p>
          </div>
          <Link
            href="/store/orders"
            className="px-4 py-2.5 rounded-xl bg-white text-[#1677ff] text-sm font-semibold hover:bg-blue-50 transition shrink-0"
          >
            查看我的订单 &amp; 申请售后
          </Link>
        </section>

        {orderSuccess && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-emerald-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>
                下单成功！订单号 <strong className="font-mono">{orderSuccess}</strong> 已写入真实数据库并扣减库存。
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium">
              <Link href="/store/orders" className="text-emerald-700 underline">
                去订单中心查看
              </Link>
              <Link href="/admin/orders" className="text-[#1677ff] underline">
                去 B 端后台发货
              </Link>
            </div>
          </div>
        )}

        {/* 分类与搜索 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {["ALL", ...categories].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                  category === cat
                    ? "bg-[#1677ff] text-white shadow-sm"
                    : "bg-white text-slate-600 border border-slate-200 hover:border-[#1677ff]"
                }`}
              >
                {cat === "ALL" ? "全部商品" : cat}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索精选好物..."
              className="pl-9 pr-4 py-2 text-sm bg-white border border-slate-200 rounded-full focus:outline-none focus:border-[#1677ff] w-60"
            />
          </div>
        </div>

        {/* 商品网格 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {products.map((p) => (
            <div key={p.id} className="saas-card overflow-hidden flex flex-col justify-between hover:shadow-md transition">
              <div>
                <div className="h-44 bg-gradient-to-br from-slate-50 to-blue-50/70 flex items-center justify-center text-6xl relative">
                  <span>{p.imageEmoji}</span>
                  <span className="absolute top-3 left-3 text-[11px] px-2 py-0.5 rounded-full bg-white/90 text-slate-600 border border-slate-200">
                    {p.category}
                  </span>
                  <span className="absolute top-3 right-3 text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-[#1677ff] font-medium">
                    剩余 {p.stock} 件
                  </span>
                </div>

                <div className="p-4 space-y-2">
                  <h2 className="font-bold text-slate-900 text-base line-clamp-1">{p.name}</h2>
                  <p className="text-xs text-slate-500 line-clamp-2 min-h-[32px]">{p.description}</p>
                  <div className="text-xs text-slate-400">规格：{p.spec} · 已售 {p.totalSales.toLocaleString()}</div>
                </div>
              </div>

              <div className="px-4 pb-4 pt-2 flex items-center justify-between border-t border-slate-100">
                <div>
                  <span className="text-lg font-bold text-rose-600">{formatCurrency(p.price)}</span>
                  <span className="text-xs text-slate-400 line-through ml-1.5">
                    {formatCurrency(p.originalPrice)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={p.stock <= 0}
                  onClick={() => {
                    setCheckoutProduct(p);
                    setQty(1);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] disabled:bg-slate-300 text-white text-xs font-medium transition"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  {p.stock > 0 ? "立即购买" : "已售罄"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </main>

      {/* 下单结算弹窗 */}
      {checkoutProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCheckout} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">确认订单并支付</h3>
            <div className="p-3 rounded-xl bg-slate-50 flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg bg-white flex items-center justify-center text-2xl border border-slate-200">
                {checkoutProduct.imageEmoji}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-slate-900 truncate">{checkoutProduct.name}</div>
                <div className="text-xs text-slate-500">{checkoutProduct.spec}</div>
                <div className="text-sm font-bold text-rose-600 mt-0.5">
                  {formatCurrency(checkoutProduct.price)}
                </div>
              </div>
            </div>

            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">购买数量</span>
                <input
                  type="number"
                  min={1}
                  max={checkoutProduct.stock}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                  className="w-24 px-3 py-1.5 border border-slate-200 rounded-lg text-center"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">收货人昵称</span>
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-44 px-3 py-1.5 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">支付方式</span>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-44 px-3 py-1.5 border border-slate-200 rounded-lg"
                >
                  <option value="微信支付">微信支付</option>
                  <option value="支付宝">支付宝</option>
                  <option value="银行卡">银行卡</option>
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-400">实付合计</div>
                <div className="text-xl font-bold text-rose-600">
                  {formatCurrency(checkoutProduct.price * qty)}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCheckoutProduct(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-600"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] text-white text-sm font-medium"
                >
                  {submitting ? "提交中..." : "立即支付"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
