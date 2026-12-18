"use client";

import { useState } from "react";

export type PubYearPoint = {
  year_ce: number;
  year_be: number;
  journal: number;
  proceeding: number;
  q1_count: number;
  q2_count: number;
  q1_rate: number;
  total: number;
};

export type ProjYearPoint = {
  year_ce: number;
  year_be: number;
  internal_count: number;
  external_count: number;
  total_count: number;
  total_budget: number;
};

export type DonutSegment = {
  label: string;
  value: number;
  color: string;
  sublabel?: string;
};

export function formatBahtCompact(amount: number): string {
  if (!amount) return "0 บาท";
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(2)} ลบ.`;
  if (amount >= 1_000) return `${Math.round(amount / 1_000).toLocaleString("th-TH")} พัน`;
  return `${Math.round(amount).toLocaleString("th-TH")} บ.`;
}

function niceTicks(maxVal: number, count = 4): number[] {
  if (maxVal <= 0) return [0, 1, 2, 3, 4];
  const rawStep = maxVal / count;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const top = Math.ceil(maxVal / step) * step;
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) {
    ticks.push(Math.round((top / count) * i));
  }
  return ticks;
}

/**
 * Interactive Stacked Column + Q1 Trend Line SVG Chart
 */
export function PubsComboTrendChart({
  data,
  selectedYearBe,
  onSelectYear,
}: {
  data: PubYearPoint[];
  selectedYearBe?: string;
  onSelectYear?: (yearBe: string) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.length) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400">
        ไม่มีข้อมูลแนวโน้มผลงานตีพิมพ์ในช่วงที่เลือก
      </div>
    );
  }

  const width = 640;
  const height = 260;
  const padL = 44;
  const padR = 18;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(4, ...data.map((d) => d.total));
  const ticks = niceTicks(maxVal, 4);
  const yMax = ticks[ticks.length - 1] || maxVal;

  const stepX = plotW / data.length;
  const barW = Math.min(40, Math.max(16, stepX * 0.56));
  const yScale = (v: number) => padT + plotH - (v / yMax) * plotH;

  const q1Points = data
    .map((d, i) => {
      const cx = padL + stepX * i + stepX / 2;
      const cy = yScale(d.q1_count);
      return `${cx},${cy}`;
    })
    .join(" ");

  const active = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="space-y-3">
      {/* Legend + Hover Live Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3.5 text-gray-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#EA580C]" />
            <span>บทความวารสาร (Journal)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#F59E0B]" />
            <span>ประชุมวิชาการ (Proceeding)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 bg-[#15803D] inline-block rounded" />
            <span className="h-2 w-2 rounded-full bg-[#15803D] -ml-2" />
            <span>บทความระดับ Q1</span>
          </span>
        </div>

        <div className="min-h-[22px] text-right">
          {active ? (
            <span className="inline-flex flex-wrap items-center gap-2 rounded-md border border-orange-200 bg-orange-50/90 px-2.5 py-0.5 text-[11px] font-medium text-gray-800 tabular-nums">
              <strong className="text-[#C2410C]">พ.ศ. {active.year_be}</strong>
              <span>รวม {active.total.toLocaleString()}</span>
              <span className="text-gray-300">|</span>
              <span>วารสาร {active.journal.toLocaleString()}</span>
              <span>ประชุม {active.proceeding.toLocaleString()}</span>
              <span className="text-gray-300">|</span>
              <strong className="text-[#15803D]">
                Q1: {active.q1_count.toLocaleString()} ({active.q1_rate}%)
              </strong>
            </span>
          ) : (
            <span className="text-[11px] text-gray-400">
              วางเมาส์บนแท่งกราฟเพื่อดูสถิติ หรือคลิกเพื่อกรองปี
            </span>
          )}
        </div>
      </div>

      {/* SVG Plot */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-64 w-full min-w-[460px] select-none"
          role="img"
          aria-label="กราฟแนวโน้มผลงานตีพิมพ์รายปีและบทความระดับ Q1"
        >
          {/* Horizontal gridlines & Y-axis labels */}
          {ticks.map((t) => {
            const y = yScale(t);
            return (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={t === 0 ? "#CBD5E1" : "#E5E7EB"}
                  strokeDasharray={t === 0 ? undefined : "3 3"}
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-gray-400 text-[10px] tabular-nums"
                >
                  {t}
                </text>
              </g>
            );
          })}

          {/* Stacked Bars */}
          {data.map((d, i) => {
            const cx = padL + stepX * i + stepX / 2;
            const x = cx - barW / 2;
            const journalH = (d.journal / yMax) * plotH;
            const procH = (d.proceeding / yMax) * plotH;
            const yJournal = padT + plotH - journalH;
            const yProc = yJournal - procH;
            const isHovered = hoverIdx === i;
            const isSelected = selectedYearBe && selectedYearBe === String(d.year_be);

            return (
              <g
                key={d.year_ce}
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => onSelectYear?.(String(d.year_be))}
              >
                {/* Hover / Selected column backdrop */}
                {(isHovered || isSelected) && (
                  <rect
                    x={padL + stepX * i + 2}
                    y={padT - 4}
                    width={stepX - 4}
                    height={plotH + 4}
                    rx={6}
                    fill={isSelected ? "#FFF7ED" : "#F8FAFC"}
                    stroke={isSelected ? "#FDBA74" : "none"}
                    strokeWidth="1"
                  />
                )}

                {/* Proceeding (top stack) */}
                {d.proceeding > 0 && (
                  <rect
                    x={x}
                    y={yProc}
                    width={barW}
                    height={Math.max(1.5, procH)}
                    rx={3}
                    fill={isHovered ? "#D97706" : "#F59E0B"}
                    className="transition-colors"
                  />
                )}

                {/* Journal (bottom stack) */}
                {d.journal > 0 && (
                  <rect
                    x={x}
                    y={yJournal}
                    width={barW}
                    height={Math.max(1.5, journalH)}
                    rx={d.proceeding > 0 ? 1 : 3}
                    fill={isHovered ? "#C2410C" : "#EA580C"}
                    className="transition-colors"
                  />
                )}

                {/* Total label above bar */}
                <text
                  x={cx}
                  y={Math.min(yProc, yJournal) - 5}
                  textAnchor="middle"
                  className={`text-[10px] font-bold tabular-nums ${
                    isHovered || isSelected ? "fill-[#C2410C]" : "fill-gray-600"
                  }`}
                >
                  {d.total}
                </text>

                {/* X-axis label */}
                <text
                  x={cx}
                  y={height - 14}
                  textAnchor="middle"
                  className={`text-[10px] font-semibold tabular-nums ${
                    isSelected ? "fill-[#C2410C]" : "fill-gray-700"
                  }`}
                >
                  {d.year_be}
                </text>
                <text
                  x={cx}
                  y={height - 3}
                  textAnchor="middle"
                  className="fill-gray-400 text-[9px] tabular-nums"
                >
                  ({d.year_ce})
                </text>
              </g>
            );
          })}

          {/* Q1 Trend Line Overlay */}
          {data.length > 1 && (
            <polyline
              fill="none"
              stroke="#15803D"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={q1Points}
              className="pointer-events-none"
            />
          )}
          {data.map((d, i) => {
            const cx = padL + stepX * i + stepX / 2;
            const cy = yScale(d.q1_count);
            const isHovered = hoverIdx === i;
            return (
              <circle
                key={`q1-${d.year_ce}`}
                cx={cx}
                cy={cy}
                r={isHovered ? 5 : 3.5}
                fill="#FFFFFF"
                stroke="#15803D"
                strokeWidth="2.2"
                className="pointer-events-none transition-all"
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/**
 * Interactive Grants & Budget Column Chart (Toggle Count vs Budget)
 */
export function GrantsDualChart({
  data,
  mode,
  selectedYearBe,
  onSelectYear,
}: {
  data: ProjYearPoint[];
  mode: "count" | "budget";
  selectedYearBe?: string;
  onSelectYear?: (yearBe: string) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.length) {
    return (
      <div className="flex h-60 items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400">
        ไม่มีข้อมูลโครงการทุนวิจัยในช่วงที่เลือก
      </div>
    );
  }

  const width = 640;
  const height = 248;
  const padL = 52;
  const padR = 16;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const rawValues = data.map((d) =>
    mode === "budget" ? d.total_budget / 1_000_000 : d.total_count
  );
  const maxVal = Math.max(mode === "budget" ? 1 : 4, ...rawValues);
  const ticks = niceTicks(maxVal, 4);
  const yMax = ticks[ticks.length - 1] || maxVal;

  const stepX = plotW / data.length;
  const barW = Math.min(36, Math.max(14, stepX * 0.56));
  const yScale = (v: number) => padT + plotH - (v / yMax) * plotH;

  const active = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-3.5 text-gray-600">
          {mode === "count" ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#D97706]" />
                <span>ทุนภายใน มจพ. / คณะฯ</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#15803D]" />
                <span>ทุนภายนอก</span>
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#15803D]" />
              <span>งบประมาณสนับสนุนรวม (ล้านบาท)</span>
            </span>
          )}
        </div>

        <div className="min-h-[22px] text-right">
          {active ? (
            <span className="inline-flex flex-wrap items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/90 px-2.5 py-0.5 text-[11px] font-medium text-gray-800 tabular-nums">
              <strong className="text-emerald-800">ปีงบ {active.year_be}</strong>
              <span>{active.total_count} โครงการ (ใน {active.internal_count} / นอก {active.external_count})</span>
              <span className="text-gray-300">|</span>
              <strong className="text-[#15803D]">{formatBahtCompact(active.total_budget)}</strong>
            </span>
          ) : (
            <span className="text-[11px] text-gray-400">
              วางเมาส์เพื่อดูยอดงบประมาณและจำนวนโครงการรายปี
            </span>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-60 w-full min-w-[460px] select-none"
          role="img"
          aria-label="กราฟสถิติโครงการทุนวิจัยและงบประมาณรายปี"
        >
          {ticks.map((t) => {
            const y = yScale(t);
            return (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={t === 0 ? "#CBD5E1" : "#E5E7EB"}
                  strokeDasharray={t === 0 ? undefined : "3 3"}
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-gray-400 text-[10px] tabular-nums"
                >
                  {mode === "budget" ? `${t} ล.` : t}
                </text>
              </g>
            );
          })}

          {data.map((d, i) => {
            const cx = padL + stepX * i + stepX / 2;
            const x = cx - barW / 2;
            const isHovered = hoverIdx === i;
            const isSelected = selectedYearBe && selectedYearBe === String(d.year_be);

            const budgetM = d.total_budget / 1_000_000;
            const budgetH = (budgetM / yMax) * plotH;
            const intH = (d.internal_count / yMax) * plotH;
            const extH = (d.external_count / yMax) * plotH;

            const topY =
              mode === "budget"
                ? padT + plotH - budgetH
                : padT + plotH - intH - extH;

            return (
              <g
                key={d.year_ce}
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => onSelectYear?.(String(d.year_be))}
              >
                {(isHovered || isSelected) && (
                  <rect
                    x={padL + stepX * i + 2}
                    y={padT - 4}
                    width={stepX - 4}
                    height={plotH + 4}
                    rx={6}
                    fill={isSelected ? "#ECFDF5" : "#F8FAFC"}
                    stroke={isSelected ? "#6EE7B7" : "none"}
                  />
                )}

                {mode === "budget" ? (
                  <rect
                    x={x}
                    y={padT + plotH - budgetH}
                    width={barW}
                    height={Math.max(2, budgetH)}
                    rx={3}
                    fill={isHovered ? "#166534" : "#15803D"}
                    className="transition-colors"
                  />
                ) : (
                  <>
                    {d.external_count > 0 && (
                      <rect
                        x={x}
                        y={padT + plotH - intH - extH}
                        width={barW}
                        height={Math.max(2, extH)}
                        rx={3}
                        fill={isHovered ? "#166534" : "#15803D"}
                      />
                    )}
                    {d.internal_count > 0 && (
                      <rect
                        x={x}
                        y={padT + plotH - intH}
                        width={barW}
                        height={Math.max(2, intH)}
                        rx={d.external_count > 0 ? 1 : 3}
                        fill={isHovered ? "#B45309" : "#D97706"}
                      />
                    )}
                  </>
                )}

                <text
                  x={cx}
                  y={topY - 5}
                  textAnchor="middle"
                  className={`text-[10px] font-bold tabular-nums ${
                    isHovered || isSelected ? "fill-emerald-800" : "fill-gray-600"
                  }`}
                >
                  {mode === "budget"
                    ? budgetM >= 1
                      ? `${budgetM.toFixed(1)}`
                      : budgetM > 0
                        ? budgetM.toFixed(2)
                        : "0"
                    : d.total_count}
                </text>

                <text
                  x={cx}
                  y={height - 14}
                  textAnchor="middle"
                  className={`text-[10px] font-semibold tabular-nums ${
                    isSelected ? "fill-emerald-800" : "fill-gray-700"
                  }`}
                >
                  {d.year_be}
                </text>
                <text
                  x={cx}
                  y={height - 3}
                  textAnchor="middle"
                  className="fill-gray-400 text-[9px] tabular-nums"
                >
                  ({d.year_ce})
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/**
 * Interactive Donut Chart with Center KPI & Hover Legend
 */
export function InteractiveDonutChart({
  segments,
  centerValue,
  centerLabel,
}: {
  segments: DonutSegment[];
  centerValue: string;
  centerLabel: string;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const arcs = segments
    .filter((s) => s.value > 0)
    .reduce<Array<DonutSegment & { dash: number; offset: number; percent: number; _nextCum: number }>>(
      (acc, seg) => {
        const prevCum = acc.length > 0 ? acc[acc.length - 1]._nextCum : 0;
        const ratio = seg.value / total;
        const dash = ratio * circumference;
        const offset = -prevCum * circumference;
        acc.push({
          ...seg,
          dash,
          offset,
          percent: Math.round(ratio * 1000) / 10,
          _nextCum: prevCum + ratio,
        });
        return acc;
      },
      []
    );

  const activeSeg = arcs.find((a) => a.label === hovered);

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0">
        <svg
          viewBox="0 0 144 144"
          className="h-full w-full -rotate-90 drop-shadow-[0_3px_6px_rgba(15,23,42,0.08)]"
        >
          <circle cx="72" cy="72" r={radius} fill="none" stroke="#ECEFF3" strokeWidth="18" />
          {arcs.map((arc) => (
            <circle
              key={arc.label}
              cx="72"
              cy="72"
              r={radius}
              fill="none"
              stroke={arc.color}
              strokeWidth={hovered === arc.label ? "22" : "18"}
              strokeDasharray={`${arc.dash} ${circumference}`}
              strokeDashoffset={arc.offset}
              className="transition-all duration-200 cursor-pointer"
              onMouseEnter={() => setHovered(arc.label)}
              onMouseLeave={() => setHovered(null)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-6 flex flex-col items-center justify-center rounded-full bg-white text-center px-2 shadow-[inset_0_1px_3px_rgba(15,23,42,0.06)]">
          <span className="font-heading text-lg font-bold text-gray-900 tabular-nums">
            {activeSeg ? activeSeg.value.toLocaleString() : centerValue}
          </span>
          <span className="text-[10px] text-gray-500 leading-tight mt-0.5 line-clamp-2">
            {activeSeg ? `${activeSeg.label} (${activeSeg.percent}%)` : centerLabel}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-1.5">
        {segments.map((seg) => {
          const pct = total > 0 ? ((seg.value / total) * 100).toFixed(1) : "0.0";
          const isHover = hovered === seg.label;
          return (
            <div
              key={seg.label}
              onMouseEnter={() => setHovered(seg.label)}
              onMouseLeave={() => setHovered(null)}
              className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition cursor-default ${
                isHover ? "bg-gray-100" : ""
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="truncate font-medium text-gray-700">{seg.label}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-bold text-gray-900">{seg.value.toLocaleString()}</span>
                <span className="w-11 text-right text-[11px] text-gray-500">{pct}%</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Compact Executive Radial Gauge Ring
 */
export function CircularGauge({
  percent,
  valueLabel,
  label,
  sublabel,
  color,
}: {
  percent: number;
  valueLabel: string;
  label: string;
  sublabel?: string;
  color: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 24;
  const circ = 2 * Math.PI * r;
  const dash = (clamped / 100) * circ;

  return (
    <div className="flex items-center gap-3 rounded-lg border border-gray-100 bg-gray-50/70 px-3 py-2.5">
      <div className="relative h-14 w-14 shrink-0">
        <svg viewBox="0 0 60 60" className="h-full w-full -rotate-90">
          <circle cx="30" cy="30" r={r} fill="none" stroke="#E5E7EB" strokeWidth="6" />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circ}`}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-gray-900 tabular-nums">
          {valueLabel}
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-xs font-semibold text-gray-800 truncate">{label}</div>
        {sublabel && <div className="text-[11px] text-gray-500 truncate mt-0.5">{sublabel}</div>}
      </div>
    </div>
  );
}
