"use client";

import React, { useMemo, useState } from "react";

function defaultCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Math.abs(value) >= 10000) {
    return `${(value / 10000).toFixed(2)}万`;
  }
  return value.toLocaleString("zh-CN", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function ComboBarLineChart({
  data,
  barLabel = "销售额",
  lineLabel = "毛利率",
  barUnit = "元",
  lineUnit = "%",
  barColor = "#3b82f6",
  lineColor = "#10b981",
  barFormatter,
  lineFormatter,
}: {
  data: Array<{ label: string; bar: number; line: number }>;
  barLabel?: string;
  lineLabel?: string;
  barUnit?: string;
  lineUnit?: string;
  barColor?: string;
  lineColor?: string;
  barFormatter?: (v: number) => string;
  lineFormatter?: (v: number) => string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showBar, setShowBar] = useState(true);
  const [showLine, setShowLine] = useState(true);

  const safeData = data.length > 0 ? data : [{ label: "暂无", bar: 0, line: 0 }];
  const maxBar = Math.max(...safeData.map((d) => Math.max(0, d.bar)), 1);
  const maxLine = Math.max(...safeData.map((d) => Math.max(0, d.line)), 1);

  const width = 460;
  const height = 196;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const step = plotW / Math.max(safeData.length, 1);

  const formatBarVal = (v: number) =>
    barFormatter ? barFormatter(v) : `${defaultCompactNumber(v)}${barUnit}`;
  const formatLineVal = (v: number) =>
    lineFormatter ? lineFormatter(v) : `${v.toFixed(1)}${lineUnit}`;

  const points = safeData
    .map((d, i) => {
      const x = padLeft + step * i + step / 2;
      const y = padTop + plotH - (Math.max(0, d.line) / maxLine) * plotH * 0.85;
      return `${x},${y}`;
    })
    .join(" ");

  const activeItem = hoveredIdx !== null ? safeData[hoveredIdx] : null;
  const activeLeftPct =
    hoveredIdx !== null
      ? Math.min(Math.max(((padLeft + step * hoveredIdx + step / 2) / width) * 100, 18), 82)
      : 50;

  return (
    <div className="w-full space-y-2">
      {/* 可交互图例 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowBar((prev) => (prev && !showLine ? true : !prev))}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border transition ${
              showBar
                ? "border-[var(--el-border-color-light)] text-[var(--el-text-color-regular)] bg-[var(--el-fill-color-light)]"
                : "border-transparent text-[var(--el-text-color-secondary)] opacity-50 line-through"
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: barColor }} />
            {barLabel}
          </button>
          <button
            type="button"
            onClick={() => setShowLine((prev) => (prev && !showBar ? true : !prev))}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border transition ${
              showLine
                ? "border-[var(--el-border-color-light)] text-[var(--el-text-color-regular)] bg-[var(--el-fill-color-light)]"
                : "border-transparent text-[var(--el-text-color-secondary)] opacity-50 line-through"
            }`}
          >
            <span className="w-2.5 h-0.5 rounded-full" style={{ backgroundColor: lineColor }} />
            {lineLabel}
          </button>
        </div>
        <span className="text-[10px] text-[var(--el-text-color-secondary)]">悬停查看明细 · 点击图例筛选</span>
      </div>

      {/* 响应式 SVG + 悬浮 Tooltip */}
      <div
        className="relative w-full overflow-hidden"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {activeItem && (
          <div
            className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-lg px-2.5 py-1.5 text-[11px] shadow-md border whitespace-nowrap transition-all"
            style={{
              left: `${activeLeftPct}%`,
              backgroundColor: "var(--el-bg-color)",
              borderColor: "var(--el-border-color-light)",
              color: "var(--el-text-color-primary)",
            }}
          >
            <div className="font-semibold mb-0.5">{activeItem.label}</div>
            {showBar && (
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1 text-[var(--el-text-color-secondary)]">
                  <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: barColor }} />
                  {barLabel}
                </span>
                <span className="font-medium">{formatBarVal(activeItem.bar)}</span>
              </div>
            )}
            {showLine && (
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1 text-[var(--el-text-color-secondary)]">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: lineColor }} />
                  {lineLabel}
                </span>
                <span className="font-medium">{formatLineVal(activeItem.line)}</span>
              </div>
            )}
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-48 block select-none"
          role="img"
          aria-label={`${barLabel}与${lineLabel}趋势图`}
        >
          {/* 水平网格线与左侧刻度 */}
          {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
            const y = padTop + plotH * r;
            const tickVal = maxBar * (1 - r);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--el-border-color-light)"
                  strokeDasharray="3 3"
                />
                {i % 2 === 0 && (
                  <text
                    x={padLeft - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="var(--el-text-color-secondary)"
                    fontSize="9"
                  >
                    {defaultCompactNumber(tickVal)}
                  </text>
                )}
              </g>
            );
          })}

          {/* 悬停高亮背景列 */}
          {hoveredIdx !== null && (
            <rect
              x={padLeft + step * hoveredIdx}
              y={padTop}
              width={step}
              height={plotH}
              rx="4"
              fill="var(--el-color-primary)"
              fillOpacity="0.08"
            />
          )}

          {/* 柱状系列 */}
          {safeData.map((d, i) => {
            const barW = Math.min(26, Math.max(10, step * 0.44));
            const barH = showBar ? (Math.max(0, d.bar) / maxBar) * plotH * 0.88 : 0;
            const x = padLeft + step * i + (step - barW) / 2;
            const y = padTop + plotH - barH;
            const isHovered = hoveredIdx === i;
            return (
              <g key={`${d.label}-${i}`}>
                {showBar && (
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(barH, d.bar > 0 ? 3 : 0)}
                    rx="4"
                    fill={barColor}
                    fillOpacity={hoveredIdx === null || isHovered ? 0.92 : 0.45}
                    className="transition-opacity duration-150"
                  />
                )}
                <text
                  x={padLeft + step * i + step / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fill={isHovered ? "var(--el-text-color-primary)" : "var(--el-text-color-secondary)"}
                  fontSize="10"
                  fontWeight={isHovered ? 600 : 400}
                >
                  {d.label}
                </text>
              </g>
            );
          })}

          {/* 折线系列 */}
          {showLine && safeData.length > 1 && (
            <polyline
              fill="none"
              stroke={lineColor}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={points}
            />
          )}
          {showLine &&
            safeData.map((d, i) => {
              const x = padLeft + step * i + step / 2;
              const y = padTop + plotH - (Math.max(0, d.line) / maxLine) * plotH * 0.85;
              const isHovered = hoveredIdx === i;
              return (
                <circle
                  key={`pt-${i}`}
                  cx={x}
                  cy={y}
                  r={isHovered ? 5 : 3.5}
                  fill={lineColor}
                  stroke="var(--el-bg-color)"
                  strokeWidth="2"
                />
              );
            })}

          {/* 透明交互热区 */}
          {safeData.map((d, i) => (
            <rect
              key={`hit-${d.label}-${i}`}
              x={padLeft + step * i}
              y={padTop}
              width={step}
              height={plotH + padBottom}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(i)}
              onFocus={() => setHoveredIdx(i)}
              onClick={() => setHoveredIdx(hoveredIdx === i ? null : i)}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}

export function DonutChart({
  segments,
  centerLabel,
  centerValue,
  valueFormatter,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  centerLabel: string;
  centerValue: string;
  valueFormatter?: (v: number) => string;
}) {
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [hiddenLabels, setHiddenLabels] = useState<Record<string, boolean>>({});

  const visibleSegments = useMemo(
    () => segments.filter((s) => !hiddenLabels[s.label]),
    [segments, hiddenLabels]
  );

  const activeSegments = visibleSegments.length > 0 ? visibleSegments : segments;
  const total = Math.max(
    activeSegments.reduce((s, item) => s + Math.max(0, item.value), 0),
    1
  );

  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;

  const hoveredSeg = hoveredLabel
    ? activeSegments.find((s) => s.label === hoveredLabel) || null
    : null;

  const toggleSegment = (label: string) => {
    setHiddenLabels((prev) => {
      const next = { ...prev, [label]: !prev[label] };
      const remaining = segments.filter((s) => !next[s.label]);
      if (remaining.length === 0) return prev;
      return next;
    });
  };

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative w-32 h-32 shrink-0">
        <svg viewBox="0 0 120 120" className="w-32 h-32 -rotate-90">
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="var(--el-fill-color-light)"
            strokeWidth="16"
          />
          {activeSegments.map((seg) => {
            const safeVal = Math.max(0, seg.value);
            const len = (safeVal / total) * c;
            const isHovered = hoveredLabel === seg.label;
            const el = (
              <circle
                key={seg.label}
                cx="60"
                cy="60"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHovered ? 19 : 16}
                strokeOpacity={hoveredLabel && !isHovered ? 0.35 : 1}
                strokeDasharray={`${len} ${Math.max(c - len, 0)}`}
                strokeDashoffset={-offset}
                className="cursor-pointer transition-all duration-150"
                onMouseEnter={() => setHoveredLabel(seg.label)}
                onMouseLeave={() => setHoveredLabel(null)}
              />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          <span className="text-[11px] text-[var(--el-text-color-secondary)] truncate max-w-[84px]">
            {hoveredSeg ? hoveredSeg.label : centerLabel}
          </span>
          <span className="text-sm font-bold text-[var(--el-text-color-primary)] truncate max-w-[88px]">
            {hoveredSeg
              ? `${((Math.max(0, hoveredSeg.value) / total) * 100).toFixed(1)}%`
              : centerValue}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-1.5 text-xs">
        {segments.map((seg) => {
          const isHidden = Boolean(hiddenLabels[seg.label]);
          const isHovered = hoveredLabel === seg.label;
          const pct = isHidden ? "0.0" : ((Math.max(0, seg.value) / total) * 100).toFixed(1);
          const displayVal = valueFormatter ? valueFormatter(seg.value) : String(seg.value);
          return (
            <button
              key={seg.label}
              type="button"
              onClick={() => toggleSegment(seg.label)}
              onMouseEnter={() => !isHidden && setHoveredLabel(seg.label)}
              onMouseLeave={() => setHoveredLabel(null)}
              className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-left transition ${
                isHovered ? "bg-[var(--el-fill-color-light)]" : "hover:bg-[var(--el-fill-color-light)]/70"
              } ${isHidden ? "opacity-45 line-through" : ""}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: seg.color }} />
                <span className="text-[var(--el-text-color-regular)] truncate">{seg.label}</span>
              </div>
              <span className="font-medium text-[var(--el-text-color-primary)] shrink-0">
                {displayVal} ({pct}%)
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CashFlowMultiLineChart({
  data,
  valueFormatter,
}: {
  data: Array<{ label: string; inflow: number; outflow: number; netFlow: number }>;
  valueFormatter?: (v: number) => string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [visible, setVisible] = useState({
    inflow: true,
    outflow: true,
    netFlow: true,
  });

  const seriesConfig = [
    { key: "inflow" as const, label: "资金流入", color: "#10b981" },
    { key: "outflow" as const, label: "资金流出", color: "#f59e0b" },
    { key: "netFlow" as const, label: "净现金流", color: "#3b82f6" },
  ];

  const safeData =
    data.length > 0 ? data : [{ label: "暂无", inflow: 0, outflow: 0, netFlow: 0 }];

  const activeKeys = seriesConfig.filter((s) => visible[s.key]).map((s) => s.key);
  const allVals: number[] = [];
  for (const d of safeData) {
    for (const k of activeKeys) {
      allVals.push(d[k]);
    }
  }
  const rawMin = allVals.length ? Math.min(...allVals, 0) : 0;
  const rawMax = allVals.length ? Math.max(...allVals, 1) : 1;
  const span = Math.max(rawMax - rawMin, 1);

  const width = 460;
  const height = 200;
  const padLeft = 54;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const step = plotW / Math.max(safeData.length, 1);

  const mapY = (val: number) => padTop + plotH - ((val - rawMin) / span) * plotH;
  const zeroY = mapY(0);

  const fmt = (v: number) => (valueFormatter ? valueFormatter(v) : `¥${defaultCompactNumber(v)}`);

  const toggleSeries = (key: "inflow" | "outflow" | "netFlow") => {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.inflow && !next.outflow && !next.netFlow) return prev;
      return next;
    });
  };

  const activeItem = hoveredIdx !== null ? safeData[hoveredIdx] : null;
  const activeLeftPct =
    hoveredIdx !== null
      ? Math.min(Math.max(((padLeft + step * hoveredIdx + step / 2) / width) * 100, 20), 80)
      : 50;

  return (
    <div className="w-full space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          {seriesConfig.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleSeries(s.key)}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border transition ${
                visible[s.key]
                  ? "border-[var(--el-border-color-light)] text-[var(--el-text-color-regular)] bg-[var(--el-fill-color-light)]"
                  : "border-transparent text-[var(--el-text-color-secondary)] opacity-50 line-through"
              }`}
            >
              <span className="w-2.5 h-0.5 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
            </button>
          ))}
        </div>
        <span className="text-[10px] text-[var(--el-text-color-secondary)]">悬停对比三项现金流</span>
      </div>

      <div
        className="relative w-full overflow-hidden"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {activeItem && (
          <div
            className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-lg px-2.5 py-1.5 text-[11px] shadow-md border whitespace-nowrap"
            style={{
              left: `${activeLeftPct}%`,
              backgroundColor: "var(--el-bg-color)",
              borderColor: "var(--el-border-color-light)",
              color: "var(--el-text-color-primary)",
            }}
          >
            <div className="font-semibold mb-0.5">{activeItem.label}</div>
            {seriesConfig
              .filter((s) => visible[s.key])
              .map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1 text-[var(--el-text-color-secondary)]">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-medium">{fmt(activeItem[s.key])}</span>
                </div>
              ))}
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-48 block select-none"
          role="img"
          aria-label="现金流多折线趋势图"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
            const y = padTop + plotH * r;
            const tick = rawMax - span * r;
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--el-border-color-light)"
                  strokeDasharray="3 3"
                />
                {i % 2 === 0 && (
                  <text
                    x={padLeft - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="var(--el-text-color-secondary)"
                    fontSize="9"
                  >
                    {defaultCompactNumber(tick)}
                  </text>
                )}
              </g>
            );
          })}

          {rawMin < 0 && rawMax > 0 && (
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={zeroY}
              y2={zeroY}
              stroke="var(--el-text-color-secondary)"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
          )}

          {hoveredIdx !== null && (
            <line
              x1={padLeft + step * hoveredIdx + step / 2}
              x2={padLeft + step * hoveredIdx + step / 2}
              y1={padTop}
              y2={padTop + plotH}
              stroke="var(--el-color-primary)"
              strokeDasharray="3 3"
              strokeOpacity="0.6"
            />
          )}

          {seriesConfig
            .filter((s) => visible[s.key])
            .map((s) => {
              const pts = safeData
                .map((d, i) => `${padLeft + step * i + step / 2},${mapY(d[s.key])}`)
                .join(" ");
              return (
                <g key={s.key}>
                  {safeData.length > 1 && (
                    <polyline
                      fill="none"
                      stroke={s.color}
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={pts}
                    />
                  )}
                  {safeData.map((d, i) => {
                    const x = padLeft + step * i + step / 2;
                    const y = mapY(d[s.key]);
                    const isHovered = hoveredIdx === i;
                    return (
                      <circle
                        key={`${s.key}-${i}`}
                        cx={x}
                        cy={y}
                        r={isHovered ? 4.5 : 3}
                        fill={s.color}
                        stroke="var(--el-bg-color)"
                        strokeWidth="1.5"
                      />
                    );
                  })}
                </g>
              );
            })}

          {safeData.map((d, i) => {
            const x = padLeft + step * i + step / 2;
            const isHovered = hoveredIdx === i;
            return (
              <g key={`x-${d.label}-${i}`}>
                <text
                  x={x}
                  y={height - 6}
                  textAnchor="middle"
                  fill={isHovered ? "var(--el-text-color-primary)" : "var(--el-text-color-secondary)"}
                  fontSize="10"
                  fontWeight={isHovered ? 600 : 400}
                >
                  {d.label}
                </text>
                <rect
                  x={padLeft + step * i}
                  y={padTop}
                  width={step}
                  height={plotH + padBottom}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onClick={() => setHoveredIdx(hoveredIdx === i ? null : i)}
                />
              </g>
            );
          })}
        </svg>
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
    if (u >= 40) return "bg-[#93c5fd] text-slate-900 dark:bg-[#2563eb]/70 dark:text-slate-100";
    if (u >= 20) return "bg-[#bfdbfe] text-slate-800 dark:bg-[#1e3a8a]/70 dark:text-slate-200";
    return "bg-[#e0f2fe] text-slate-700 dark:bg-[#172554]/80 dark:text-slate-300";
  };

  return (
    <div className="space-y-1.5">
      {zones.map((zone) => (
        <div key={zone} className="flex items-center gap-1.5">
          <span className="w-8 text-xs text-[var(--el-text-color-secondary)] shrink-0">{zone}</span>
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
        <div className="grid grid-cols-10 gap-1 flex-1 text-center text-[10px] text-[var(--el-text-color-secondary)]">
          {slots.map((s) => (
            <span key={s}>{String(s).padStart(2, "0")}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
