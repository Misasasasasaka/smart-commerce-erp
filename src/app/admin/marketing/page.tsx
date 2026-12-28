"use client";

import React, { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { formatCurrency } from "@/lib/format";

interface Campaign {
  id: string;
  name: string;
  dateRange: string;
  progress: number;
  status: string;
  budget: number;
}

interface ReviewItem {
  id: string;
  rating: number;
  content: string;
  reply: string | null;
  product: { name: string };
  user: { nickname: string };
}

export default function AdminMarketingPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);

  useEffect(() => {
    fetch("/api/finance")
      .then((r) => r.json())
      .then((data) => {
        setCampaigns(data.campaigns || []);
        setReviews(data.reviews || []);
      });
  }, []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="saas-card p-5 lg:col-span-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-800">营销活动与业务进展</h3>
        <div className="space-y-4">
          {campaigns.map((c) => (
            <div key={c.id} className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60 space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-sm text-slate-900">{c.name}</div>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full ${
                    c.status === "已完成" ? "bg-emerald-50 text-emerald-600" : "bg-blue-50 text-[#1677ff]"
                  }`}
                >
                  {c.status}
                </span>
              </div>
              <div className="text-xs text-slate-500 flex items-center justify-between">
                <span>周期：{c.dateRange}</span>
                <span>预算：{formatCurrency(c.budget, false)}</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div className="h-full bg-[#1677ff] rounded-full" style={{ width: `${c.progress}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="saas-card p-5 lg:col-span-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-800">买家评价管理</h3>
        <div className="space-y-3">
          {reviews.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl border border-slate-100 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">
                  {r.user.nickname} · <span className="text-[#1677ff]">{r.product.name}</span>
                </span>
                <span className="flex items-center gap-0.5 text-amber-500">
                  {Array.from({ length: r.rating }).map((_, i) => (
                    <Star key={i} className="w-3.5 h-3.5 fill-amber-400" />
                  ))}
                </span>
              </div>
              <p className="text-slate-600 leading-relaxed">{r.content}</p>
              {r.reply && (
                <div className="p-2 rounded-lg bg-blue-50/60 text-slate-600">
                  <span className="font-medium text-[#1677ff]">商家回复：</span>
                  {r.reply}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
