"use client";

import React from "react";

export interface HeatmapBinItem {
  id: string;
  warehouse: string;
  zone: string;
  slot: number;
  utilization: number;
  skuCount: number;
}

interface InteractiveWarehouseHeatmapProps {
  bins: HeatmapBinItem[];
  selectedBinId?: string | null;
  onSelectBin: (bin: HeatmapBinItem) => void;
}

const ZONES = ["A区", "B区", "C区", "D区", "E区"];
const SLOTS = Array.from({ length: 10 }, (_, i) => i + 1);

// 使用显式十六进制文字色，避免被 globals.css 中 html.dark .text-slate-* 覆盖导致浅蓝底白字不可读
function getHeatClass(utilization: number): string {
  if (utilization >= 80) return "bg-[#1d4ed8] text-[#ffffff]";
  if (utilization >= 60) return "bg-[#3b82f6] text-[#ffffff]";
  if (utilization >= 40) return "bg-[#93c5fd] text-[#0f172a]";
  if (utilization >= 20) return "bg-[#bfdbfe] text-[#1e293b]";
  return "bg-[#e0f2fe] text-[#334155]";
}

export function InteractiveWarehouseHeatmap({
  bins,
  selectedBinId,
  onSelectBin,
}: InteractiveWarehouseHeatmapProps) {
  return (
    <div className="overflow-x-auto pb-1">
      <div className="min-w-[360px] space-y-1.5 select-none">
      {ZONES.map((zone) => (
        <div key={zone} className="flex items-center gap-1.5">
          <span className="w-8 text-xs text-[var(--el-text-color-secondary)] shrink-0">{zone}</span>
          <div className="grid grid-cols-10 gap-1 flex-1">
            {SLOTS.map((slot) => {
              const bin = bins.find((b) => b.zone === zone && b.slot === slot);
              const u = bin?.utilization ?? 0;
              const isSelected = Boolean(bin && selectedBinId === bin.id);
              const label = `${zone}-${String(slot).padStart(2, "0")}`;
              return (
                <button
                  key={slot}
                  type="button"
                  disabled={!bin}
                  onClick={() => bin && onSelectBin(bin)}
                  title={
                    bin
                      ? `${bin.warehouse} ${label} · 利用率 ${u}% · ${bin.skuCount} 款 SKU（点击调整）`
                      : `${label} 未初始化`
                  }
                  className={`h-8 rounded text-[10px] font-semibold flex items-center justify-center transition hover:scale-105 hover:ring-2 hover:ring-[#409eff] focus:outline-none ${getHeatClass(
                    u
                  )} ${isSelected ? "ring-2 ring-amber-400 scale-105" : ""} ${
                    !bin ? "opacity-40 cursor-not-allowed" : "cursor-pointer"
                  }`}
                >
                  {u}%
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="flex items-center gap-1.5 pt-1">
        <span className="w-8" />
        <div className="grid grid-cols-10 gap-1 flex-1 text-center text-[10px] text-[var(--el-text-color-secondary)]">
          {SLOTS.map((s) => (
            <span key={s}>{String(s).padStart(2, "0")}</span>
          ))}
        </div>
      </div>
      </div>
    </div>
  );
}
