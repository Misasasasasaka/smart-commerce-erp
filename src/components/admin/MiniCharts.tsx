"use client";

import React from "react";

export function ComboBarLineChart({
  data,
}: {
  data: Array<{ label: string; bar: number; line: number }>;
}) {
  const maxBar = Math.max(...data.map((d) => d.bar), 1);
  const maxLine = Math.max(...data.map((d) => d.line), 1);
  const width = 420;
  const height = 180;
  const padX = 28;
  const padY = 20;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const step = plotW / Math.max(data.length, 1);

  const points = data
    .map((d, i) => {
      const x = padX + step * i + step / 2;
      const y = padY + plotH - (d.line / maxLine) * plotH * 0.85;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44">
      {[0, 0.25, 0.5, 0.75, 1].map((r, i) => (
        <line
          key={i}
          x1={padX}
          x2={width - padX}
          y1={padY + plotH * r}
          y2={padY + plotH * r}
          stroke="#e2e8f0"
          strokeDasharray="3 3"
        />
      ))}
      {data.map((d, i) => {
        const barW = Math.min(22, step * 0.45);
        const barH = (d.bar / maxBar) * plotH * 0.9;
        const x = padX + step * i + (step - barW) / 2;
        const y = padY + plotH - barH;
        return (
          <g key={d.label}>
            <rect x={x} y={y} width={barW} height={barH} rx="4" fill="#3b82f6" />
            <text
              x={x + barW / 2}
              y={height - 4}
              textAnchor="middle"
              className="fill-slate-400 text-[10px]"
            >
              {d.label}
            </text>
          </g>
        );
      })}
      <polyline fill="none" stroke="#10b981" strokeWidth="2.5" points={points} />
      {data.map((d, i) => {
        const x = padX + step * i + step / 2;
        const y = padY + plotH - (d.line / maxLine) * plotH * 0.85;
        return <circle key={i} cx={x} cy={y} r="3.5" fill="#10b981" stroke="#fff" strokeWidth="1.5" />;
      })}
    </svg>
  );
}

export function DonutChart({
  segments,
  centerLabel,
  centerValue,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  centerLabel: string;
  centerValue: string;
}) {
  const total = Math.max(
    segments.reduce((s, item) => s + item.value, 0),
    1
  );
  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex items-center gap-5">
      <div className="relative w-32 h-32 shrink-0">
        <svg viewBox="0 0 120 120" className="w-32 h-32 -rotate-90">
          <circle cx="60" cy="60" r={r} fill="none" stroke="#f1f5f9" strokeWidth="16" />
          {segments.map((seg) => {
            const len = (seg.value / total) * c;
            const el = (
              <circle
                key={seg.label}
                cx="60"
                cy="60"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="16"
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
              />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] text-slate-400">{centerLabel}</span>
          <span className="text-base font-bold text-slate-800">{centerValue}</span>
        </div>
      </div>

      <div className="flex-1 space-y-2 text-xs">
        {segments.map((seg) => {
          const pct = ((seg.value / total) * 100).toFixed(1);
          return (
            <div key={seg.label} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: seg.color }} />
                <span className="text-slate-600 truncate">{seg.label}</span>
              </div>
              <span className="font-medium text-slate-800 shrink-0">
                {seg.value} ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function WarehouseHeatmap({
  bins,
}: {
  bins: Array<{ zone: string; slot: number; utilization: number }>;
}) {
  const zones = ["A区", "B区", "C区", "D区", "E区"];
  const slots = Array.from({ length: 10 }, (_, i) => i + 1);

  const getBg = (u: number) => {
    if (u >= 80) return "bg-[#1d4ed8] text-white";
    if (u >= 60) return "bg-[#3b82f6] text-white";
    if (u >= 40) return "bg-[#93c5fd] text-slate-800";
    if (u >= 20) return "bg-[#bfdbfe] text-slate-700";
    return "bg-[#e0f2fe] text-slate-600";
  };

  return (
    <div className="space-y-1.5">
      {zones.map((zone) => (
        <div key={zone} className="flex items-center gap-1.5">
          <span className="w-8 text-xs text-slate-500 shrink-0">{zone}</span>
          <div className="grid grid-cols-10 gap-1 flex-1">
            {slots.map((slot) => {
              const bin = bins.find((b) => b.zone === zone && b.slot === slot);
              const u = bin?.utilization ?? 35;
              return (
                <div
                  key={slot}
                  title={`${zone}-${String(slot).padStart(2, "0")} 利用率 ${u}%`}
                  className={`h-7 rounded text-[10px] font-medium flex items-center justify-center cursor-default transition hover:opacity-85 ${getBg(
                    u
                  )}`}
                >
                  {u}%
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-1.5 pt-1">
        <span className="w-8" />
        <div className="grid grid-cols-10 gap-1 flex-1 text-center text-[10px] text-slate-400">
          {slots.map((s) => (
            <span key={s}>{String(s).padStart(2, "0")}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
