"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Copy,
  MessageSquarePlus,
  Package,
  RotateCcw,
  Search,
  Star,
  Truck,
  X,
} from "lucide-react";
import { useCart } from "@/components/store/CartContext";
import {
  AFTER_SALE_STATUS_LABEL,
  formatCurrency,
  formatDateTime,
  ORDER_STATUS_LABEL,
} from "@/lib/format";

interface OrderItemView {
  id: string;
  productId: string;
  productName: string;
  spec: string;
  quantity: number;
  unitPrice: number;
  imageEmoji: string;
  review: { id: string; rating: number; content: string } | null;
}

interface AfterSaleView {
  id: string;
  refundNo: string;
  refundType: string;
  refundAmount: number;
  reason: string;
  status: string;
  createdAt: string;
}

interface BuyerOrder {
  id: string;
  orderNo: string;
  customerName: string;
  region: string;
  totalAmount: number;
  paymentMethod: string;
  shippingAddr: string;
  carrier: string | null;
  trackingNo: string | null;
  status: string;
  createdAt: string;
  items: OrderItemView[];
  afterSales: AfterSaleView[];
}

const STATUS_TABS = [
  { key: "ALL", label: "全部订单" },
  { key: "PENDING_SHIP", label: "待发货" },
  { key: "PARTIAL_SHIPPED", label: "部分发货" },
  { key: "COMPLETED", label: "已完成" },
  { key: "PENDING_AUDIT", label: "待审核" },
  { key: "CLOSED", label: "已关闭" },
];

const REFUND_REASONS = [
  "尺码/规格不合适，申请退货退款",
  "未发货前多拍/拍错，申请仅退款",
  "商品与描述存在差异",
  "物流外包装破损",
];

const REVIEW_TAGS = ["发货很快", "做工精致", "尺码标准", "性价比超高", "包装完好"];

function getOrderBadgeClass(status: string): string {
  switch (status) {
    case "COMPLETED":
      return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25";
    case "PENDING_SHIP":
      return "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25";
    case "PARTIAL_SHIPPED":
      return "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25";
    case "PENDING_AUDIT":
    case "PENDING_CONFIRM":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25";
    default:
      return "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/25";
  }
}

export default function StoreOrdersPage() {
  const { showToast } = useCart();

  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState("ALL");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [copiedNo, setCopiedNo] = useState<string | null>(null);

  // After-sale modal state
  const [refundOrder, setRefundOrder] = useState<BuyerOrder | null>(null);
  const [refundType, setRefundType] = useState("RETURN_REFUND");
  const [reason, setReason] = useState(REFUND_REASONS[0]);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundSubmitting, setRefundSubmitting] = useState(false);

  // Review modal state
  const [reviewTarget, setReviewTarget] = useState<{
    order: BuyerOrder;
    item: OrderItemView;
  } | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewContent, setReviewContent] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ status, q: debouncedQ });
      const res = await fetch(`/api/store/orders?${params.toString()}`);
      const data = await res.json();
      setOrders(data.orders || []);
      setCounts(data.counts || {});
    } finally {
      setLoading(false);
    }
  }, [status, debouncedQ]);

  useEffect(() => {
    load();
  }, [load]);

  function copyTracking(no: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(no).catch(() => {});
    }
    setCopiedNo(no);
    showToast(`已复制快递单号 ${no}`);
    setTimeout(() => setCopiedNo(null), 1800);
  }

  async function submitRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundOrder || refundSubmitting) return;
    setRefundError(null);
    setRefundSubmitting(true);
    try {
      const res = await fetch("/api/store/after-sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: refundOrder.id,
          refundType,
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRefundError(data.error || "提交售后申请失败");
        return;
      }
      showToast(`售后申请 ${data.afterSale.refundNo} 已提交`);
      setRefundOrder(null);
      load();
    } catch {
      setRefundError("网络异常，请重试");
    } finally {
      setRefundSubmitting(false);
    }
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewTarget || reviewSubmitting) return;
    setReviewError(null);
    setReviewSubmitting(true);
    try {
      const res = await fetch("/api/store/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: reviewTarget.order.id,
          productId: reviewTarget.item.productId,
          rating,
          content: reviewContent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReviewError(data.error || "提交评价失败");
        return;
      }
      showToast("评价已发布，感谢您的真实反馈！");
      setReviewTarget(null);
      setReviewContent("");
      setRating(5);
      load();
    } catch {
      setReviewError("网络异常，请重试");
    } finally {
      setReviewSubmitting(false);
    }
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-20 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--el-text-color-primary)]">
            我的订单与售后中心
          </h1>
          <p className="text-xs text-[var(--el-text-color-secondary)] mt-1">
            查看实时物流单号、发起售后/退款申请，并对已完成订单提交真实买家评价（同步至商品详情与 B 端评价管理）。
          </p>
        </div>
        <Link href="/store" className="text-sm text-[#1677ff] hover:underline">
          返回继续购物
        </Link>
      </div>

      {/* Status Tabs + Search */}
      <section className="saas-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_TABS.map((tab) => {
            const active = status === tab.key;
            const cnt = counts[tab.key] ?? 0;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatus(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  active
                    ? "bg-[#1677ff] text-white shadow-sm"
                    : "text-[var(--el-text-color-regular)] hover:bg-[var(--el-fill-color-light)]"
                }`}
              >
                {tab.label}
                <span className={`ml-1 ${active ? "text-blue-100" : "text-[var(--el-text-color-secondary)]"}`}>
                  ({cnt})
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-[var(--el-text-color-secondary)] absolute left-3 top-2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索订单号、商品或运单号..."
            className="w-full pl-9 pr-3 py-1.5 text-xs sm:text-sm rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] placeholder:text-[var(--el-text-color-secondary)] focus:outline-none focus:border-[#1677ff]"
          />
        </div>
      </section>

      {/* Order List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="saas-card p-5 h-36 animate-pulse bg-[var(--el-bg-color)]" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="saas-card p-12 text-center space-y-3">
          <Package className="w-10 h-10 mx-auto text-[var(--el-text-color-secondary)]" />
          <div className="text-sm font-semibold text-[var(--el-text-color-primary)]">
            暂无符合条件的订单
          </div>
          <Link
            href="/store"
            className="inline-block px-4 py-2 rounded-lg bg-[#1677ff] text-white text-xs font-medium"
          >
            去逛商城下单
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => {
            const st = ORDER_STATUS_LABEL[o.status] || { label: o.status, color: "" };
            const latestRefund = o.afterSales[0] || null;
            const hasActiveRefund = o.afterSales.some(
              (a) => a.status === "PENDING" || a.status === "COMPLETED"
            );

            return (
              <article key={o.id} className="saas-card p-5 space-y-3.5">
                {/* Order Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--el-border-color-light)] text-xs">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono font-semibold text-[var(--el-text-color-primary)]">
                      {o.orderNo}
                    </span>
                    <span className="text-[var(--el-text-color-secondary)]">
                      {formatDateTime(o.createdAt)}
                    </span>
                    <span className="text-[var(--el-text-color-regular)]">
                      买家：{o.customerName}（{o.region}）
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${getOrderBadgeClass(
                      o.status
                    )}`}
                  >
                    {st.label}
                  </span>
                </div>

                {/* Logistics Bar */}
                {(o.carrier || o.trackingNo) && (
                  <div className="px-3.5 py-2 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-[var(--el-text-color-regular)]">
                      <Truck className="w-4 h-4 text-[#1677ff] shrink-0" />
                      <span>
                        物流承运商：<strong className="text-[var(--el-text-color-primary)]">{o.carrier || "平台合作快递"}</strong>
                      </span>
                      {o.trackingNo && (
                        <span>
                          · 快递单号：<code className="font-mono text-[#1677ff]">{o.trackingNo}</code>
                        </span>
                      )}
                    </div>
                    {o.trackingNo && (
                      <button
                        type="button"
                        onClick={() => copyTracking(o.trackingNo!)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] text-[var(--el-text-color-regular)] hover:border-[#1677ff] hover:text-[#1677ff] transition"
                      >
                        {copiedNo === o.trackingNo ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            复制单号
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Items */}
                <div className="space-y-2.5">
                  {o.items.map((it) => (
                    <div
                      key={it.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-1"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Link
                          href={`/store/product/${it.productId}`}
                          className="w-11 h-11 rounded-xl bg-[var(--el-fill-color-light)] border border-[var(--el-border-color-light)] flex items-center justify-center text-xl shrink-0"
                        >
                          {it.imageEmoji}
                        </Link>
                        <div className="min-w-0">
                          <Link
                            href={`/store/product/${it.productId}`}
                            className="text-sm font-medium text-[var(--el-text-color-primary)] hover:text-[#1677ff] block truncate"
                          >
                            {it.productName}
                          </Link>
                          <div className="text-xs text-[var(--el-text-color-secondary)]">
                            {it.spec} · {formatCurrency(it.unitPrice)} × {it.quantity}
                          </div>
                        </div>
                      </div>

                      {/* Review button for COMPLETED orders */}
                      {o.status === "COMPLETED" && (
                        <div>
                          {it.review ? (
                            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              已评价 {it.review.rating}.0
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget({ order: o, item: it });
                                setRating(5);
                                setReviewContent("");
                                setReviewError(null);
                              }}
                              className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-[#1677ff] text-[#1677ff] hover:bg-[var(--el-color-primary-light-9)] font-medium transition"
                            >
                              <MessageSquarePlus className="w-3.5 h-3.5" />
                              发表评价
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Footer: Address, Amount & After-Sale */}
                <div className="pt-3 border-t border-[var(--el-border-color-light)] flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[var(--el-text-color-secondary)] max-w-md truncate">
                    收货地址：{o.shippingAddr}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 ml-auto">
                    <div className="text-right">
                      <div className="text-[11px] text-[var(--el-text-color-secondary)]">
                        {o.paymentMethod}
                      </div>
                      <div className="text-base font-bold text-[var(--el-text-color-primary)]">
                        {formatCurrency(o.totalAmount)}
                      </div>
                    </div>

                    {latestRefund && (
                      <div className="text-xs px-3 py-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25">
                        售后 {latestRefund.refundNo} ·{" "}
                        {AFTER_SALE_STATUS_LABEL[latestRefund.status]?.label || latestRefund.status}
                      </div>
                    )}

                    {!hasActiveRefund && o.status !== "CLOSED" && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundOrder(o);
                          setRefundType(o.status === "PENDING_SHIP" ? "REFUND_ONLY" : "RETURN_REFUND");
                          setReason(
                            o.status === "PENDING_SHIP" ? REFUND_REASONS[1] : REFUND_REASONS[0]
                          );
                          setRefundError(null);
                        }}
                        className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-[var(--el-border-color-light)] hover:border-rose-400 hover:text-rose-500 text-[var(--el-text-color-regular)] transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        申请售后/退款
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* After-Sale Modal */}
      {refundOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setRefundOrder(null)}
        >
          <form
            onSubmit={submitRefund}
            onClick={(e) => e.stopPropagation()}
            className="bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                申请售后退款
              </h3>
              <button
                type="button"
                onClick={() => setRefundOrder(null)}
                className="p-1 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[var(--el-fill-color-light)] text-xs text-[var(--el-text-color-regular)] space-y-1">
              <div>
                订单号：<span className="font-mono font-semibold">{refundOrder.orderNo}</span>
              </div>
              <div>
                预计退款金额：
                <strong className="text-rose-500">{formatCurrency(refundOrder.totalAmount)}</strong>（
                {refundOrder.paymentMethod}原路退回）
              </div>
            </div>

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <label className="text-xs text-[var(--el-text-color-secondary)]">售后类型</label>
                <select
                  value={refundType}
                  onChange={(e) => setRefundType(e.target.value)}
                  className="w-full px-3 py-2 border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] rounded-lg focus:outline-none focus:border-[#1677ff]"
                >
                  <option value="RETURN_REFUND">退货退款</option>
                  <option value="REFUND_ONLY">仅退款</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {REFUND_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
                      reason === r
                        ? "border-[#1677ff] bg-[var(--el-color-primary-light-9)] text-[#1677ff]"
                        : "border-[var(--el-border-color-light)] text-[var(--el-text-color-secondary)]"
                    }`}
                  >
                    {r.slice(0, 12)}...
                  </button>
                ))}
              </div>

              <textarea
                required
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] rounded-lg focus:outline-none focus:border-[#1677ff]"
                placeholder="请详细描述退款原因"
              />
            </div>

            {refundError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {refundError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundOrder(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-sm text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={refundSubmitting}
                className="px-4 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white text-sm font-medium"
              >
                {refundSubmitting ? "提交中..." : "提交售后申请"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Buyer Review Modal */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setReviewTarget(null)}
        >
          <form
            onSubmit={submitReview}
            onClick={(e) => e.stopPropagation()}
            className="bg-[var(--el-bg-color)] border border-[var(--el-border-color-light)] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--el-text-color-primary)]">
                发表商品评价
              </h3>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="p-1 rounded-lg text-[var(--el-text-color-secondary)] hover:bg-[var(--el-fill-color-light)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[var(--el-fill-color-light)] flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-[var(--el-bg-color)] flex items-center justify-center text-2xl border border-[var(--el-border-color-light)]">
                {reviewTarget.item.imageEmoji}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--el-text-color-primary)] truncate">
                  {reviewTarget.item.productName}
                </div>
                <div className="text-xs text-[var(--el-text-color-secondary)]">
                  {reviewTarget.item.spec} · 订单 {reviewTarget.order.orderNo}
                </div>
              </div>
            </div>

            {/* Star Picker */}
            <div className="space-y-1.5">
              <div className="text-xs text-[var(--el-text-color-secondary)]">综合评分</div>
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setRating(s)}
                    aria-label={`${s} 星`}
                    className="p-1 transition hover:scale-110"
                  >
                    <Star
                      className={`w-7 h-7 ${
                        s <= rating
                          ? "fill-amber-400 text-amber-400"
                          : "text-slate-300 dark:text-slate-600"
                      }`}
                    />
                  </button>
                ))}
                <span className="text-xs font-medium text-amber-500 ml-1">{rating}.0 分</span>
              </div>
            </div>

            {/* Quick Tags */}
            <div className="flex flex-wrap gap-1.5">
              {REVIEW_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setReviewContent((prev) => (prev.includes(tag) ? prev : `${prev ? prev + "，" : ""}${tag}`))
                  }
                  className="text-[11px] px-2.5 py-1 rounded-full bg-[var(--el-fill-color-light)] hover:bg-[var(--el-color-primary-light-9)] hover:text-[#1677ff] text-[var(--el-text-color-regular)] border border-[var(--el-border-color-light)] transition"
                >
                  + {tag}
                </button>
              ))}
            </div>

            <textarea
              required
              rows={4}
              value={reviewContent}
              onChange={(e) => setReviewContent(e.target.value)}
              placeholder="分享一下宝贝的做工、尺码或使用体验（至少 2 字）..."
              className="w-full px-3 py-2 text-sm border border-[var(--el-border-color-light)] bg-[var(--el-fill-color-light)] text-[var(--el-text-color-primary)] rounded-lg focus:outline-none focus:border-[#1677ff]"
            />

            {reviewError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {reviewError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="px-4 py-2 rounded-lg border border-[var(--el-border-color-light)] text-sm text-[var(--el-text-color-regular)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={reviewSubmitting || reviewContent.trim().length < 2}
                className="px-4 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white text-sm font-medium"
              >
                {reviewSubmitting ? "发布中..." : "发布评价"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
