"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  Filter,
  History,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

type AiChartDatum = {
  label: string;
  value: number;
  secondary?: number;
  primary_label?: string;
  secondary_label?: string;
  note?: string;
  color?: string;
  secondary_color?: string;
};

type AiChartSpec = {
  type: "bar" | "horizontal_bar" | "donut" | "line" | "grouped_bar";
  title: string;
  unit?: string;
  primary_label?: string;
  secondary_label?: string;
  data: AiChartDatum[];
};

type AiFiltersUsed = {
  year?: string;
  department?: string;
};

type AiHistoryItem = {
  id: number;
  session_id?: string;
  question: string;
  answer: string;
  intent?: string;
  mode?: string;
  filters_used?: AiFiltersUsed;
  latency_ms?: number | null;
  created_at?: string;
};

type AiTableSpec = {
  title: string;
  columns: string[];
  rows: (string | number)[][];
};

type AiAlertItem = {
  title: string;
  department?: string;
  alert_text: string;
  href: string;
};

type AiSourceLink = {
  label: string;
  href: string;
};

type AiMetricCard = {
  label: string;
  value: string;
  sub?: string;
  tone?: "primary" | "mint" | "crimson" | "muted";
};

type AiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  speechText?: string;
  metrics?: AiMetricCard[];
  chart?: AiChartSpec | null;
  table?: AiTableSpec | null;
  alerts?: AiAlertItem[];
  sources?: AiSourceLink[];
  suggestions?: string[];
  filtersUsed?: AiFiltersUsed | null;
  mode?: string;
  notice?: string | null;
  error?: boolean;
};

type AiStatus = {
  llm_mode: "gemini" | "local_rag";
  llm_model: string;
  gemini_configured: boolean;
  voice_stt_mode: "elevenlabs" | "browser_speech";
  voice_tts_mode: "elevenlabs" | "edge_tts" | "browser_speech";
  elevenlabs_configured: boolean;
  edge_tts_available?: boolean;
  tts_model?: string;
  tts_voices?: { th?: string; en?: string };
  semantic?: {
    pgvector_available?: boolean;
    concept_clusters?: number;
    embeddings_count?: number;
    gemini_embedding_configured?: boolean;
  };
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const SUGGESTED_QUESTIONS = [
  "ทำรายงานสรุปผู้บริหารปี 2569 ให้หน่อย",
  "เปรียบเทียบวิทยาการคอมพิวเตอร์กับคณิตศาสตร์",
  "ปีนี้ภาควิชาไหนได้รับทุนวิจัยมากที่สุด?",
  "ภาควิชาไหนค้างปิดทุนหรือเลยกำหนดมากที่สุด",
  "มีบทความเกี่ยวกับ Machine Learning บ้างไหม",
  "เปรียบเทียบปี 2567 กับ 2568",
];

function downloadTableCsv(table: AiTableSpec) {
  const esc = (v: string | number) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [table.columns.map(esc).join(","), ...table.rows.map((r) => r.map(esc).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(table.title || "ai_report").replace(/[^\wก-๛-]+/g, "_")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function cleanTextForSpeech(raw: string): string {
  return (raw || "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`#>]+/g, " ")
    .replace(/•/g, " ")
    .replace(/\bลบ\./g, "ล้านบาท")
    .replace(/\s+/g, " ")
    .trim();
}

function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  target: "th" | "en"
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const match = voices.filter((v) => v.lang.toLowerCase().startsWith(target));
  if (!match.length) return null;

  const preferred =
    target === "th"
      ? ["premwadee", "niwat", "google", "pattara", "kanya", "natural"]
      : ["aria", "jenny", "google us english", "samantha", "natural", "en-us"];

  for (const kw of preferred) {
    const found = match.find(
      (v) => v.name.toLowerCase().includes(kw) || v.lang.toLowerCase() === kw
    );
    if (found) return found;
  }
  return match[0];
}

function splitBilingualSegments(
  text: string,
  defaultLang: "th" | "en"
): { text: string; lang: "th" | "en" }[] {
  const hasThai = /[ก-๛]/.test(text);
  if (!hasThai) return [{ text, lang: "en" }];
  if (defaultLang === "en" && !hasThai) return [{ text, lang: "en" }];

  // Split out longer English phrases (2+ words or 5+ Latin chars) so English names/titles pronounce naturally
  const re = /([A-Za-z][A-Za-z0-9&'.,-]{4,}(?:\s+[A-Za-z0-9&'.,-]+)*)/g;
  const segments: { text: string; lang: "th" | "en" }[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIndex) {
      const before = text.slice(lastIndex, m.index).trim();
      if (before) segments.push({ text: before, lang: "th" });
    }
    const enChunk = m[0].trim();
    if (enChunk) segments.push({ text: enChunk, lang: "en" });
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex).trim();
    if (tail) segments.push({ text: tail, lang: "th" });
  }
  return segments.length ? segments : [{ text, lang: defaultLang }];
}

async function loadBrowserVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return existing;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", finish, { once: true });
    setTimeout(finish, 450);
  });
}

function renderRichLines(text: string) {
  const lines = (text || "").split("\n");
  return lines.map((line, idx) => {
    if (!line.trim()) return <div key={idx} className="h-1.5" />;
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <p key={idx} className="leading-relaxed">
        {parts.map((part, pIdx) =>
          part.startsWith("**") && part.endsWith("**") ? (
            <strong key={pIdx} className="font-semibold text-[#1F2937]">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <span key={pIdx}>{part}</span>
          )
        )}
      </p>
    );
  });
}

function formatHistoryTime(iso?: string): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("th-TH", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function niceAxisTicks(maxVal: number, steps = 4): number[] {
  const safeMax = Math.max(1, maxVal);
  const rawStep = safeMax / steps;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = Math.max(1, Math.ceil((norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag));
  return Array.from({ length: steps + 1 }, (_, i) => step * i);
}

function AiInlineChart({ chart }: { chart: AiChartSpec }) {
  const gradientId = useId().replace(/:/g, "");
  if (!chart?.data || chart.data.length === 0) return null;
  const maxVal = Math.max(...chart.data.map((d) => Number(d.value) || 0), 1);

  if (chart.type === "line") {
    const hasSecondary = chart.data.some((d) => typeof d.secondary === "number");
    const primaryLabel =
      chart.primary_label || chart.data.find((d) => d.primary_label)?.primary_label || "จำนวน";
    const secondaryLabel =
      chart.secondary_label || chart.data.find((d) => d.secondary_label)?.secondary_label || "รอง";
    const primaryColor = chart.data.find((d) => d.color)?.color || "#7F91EE";
    const secondaryColor = chart.data.find((d) => d.secondary_color)?.secondary_color || "#5EC4B2";

    const allValues = chart.data.flatMap((d) => [
      Math.max(0, Number(d.value) || 0),
      ...(typeof d.secondary === "number" ? [Math.max(0, Number(d.secondary) || 0)] : []),
    ]);
    const ticks = niceAxisTicks(Math.max(...allValues, 1), 3);
    const yMax = ticks[ticks.length - 1] || 1;

    const width = 380;
    const height = 186;
    const padL = 38;
    const padR = 20;
    const padT = 22;
    const padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baseY = padT + plotH;

    const getX = (idx: number) =>
      chart.data.length === 1 ? padL + plotW / 2 : padL + (idx / (chart.data.length - 1)) * plotW;
    const getY = (val: number) => padT + plotH - (Math.max(0, val) / yMax) * plotH;

    const primaryCoords = chart.data.map((d, i) => ({
      x: getX(i),
      y: getY(Number(d.value) || 0),
      val: Number(d.value) || 0,
      datum: d,
    }));
    const secondaryCoords = hasSecondary
      ? chart.data.map((d, i) => ({
          x: getX(i),
          y: getY(Number(d.secondary) || 0),
          val: Number(d.secondary) || 0,
          datum: d,
        }))
      : [];

    const primaryPoints = primaryCoords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const secondaryPoints = secondaryCoords
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
    const areaPath =
      primaryCoords.length >= 2
        ? `M ${primaryCoords[0].x.toFixed(1)} ${baseY.toFixed(1)} ` +
          primaryCoords.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") +
          ` L ${primaryCoords[primaryCoords.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} Z`
        : "";
    const fillId = `ai-line-fill-${gradientId}`;

    return (
      <div className="rounded-md border border-[#E6E9F4] bg-[#F8F9FD] p-3.5 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-xs font-semibold text-[#1F2937]">{chart.title}</div>
          {chart.unit && <span className="text-[10px] text-[#6B7280]">หน่วย: {chart.unit}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#5B6472]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: primaryColor }} />
            <span>{primaryLabel}</span>
          </span>
          {hasSecondary && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: secondaryColor }} />
              <span>{secondaryLabel}</span>
            </span>
          )}
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-44 w-full select-none"
          role="img"
          aria-label={chart.title}
        >
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primaryColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={primaryColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {ticks.map((t) => {
            const y = getY(t);
            return (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={t === 0 ? "#CBD5E1" : "#E6E9F4"}
                  strokeDasharray={t === 0 ? undefined : "3 3"}
                  strokeWidth="1"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#6B7280"
                  className="tabular-nums"
                >
                  {t.toLocaleString()}
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill={`url(#${fillId})`} />}

          {primaryCoords.length >= 2 && (
            <polyline
              fill="none"
              stroke={primaryColor}
              strokeWidth="2.4"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={primaryPoints}
            />
          )}

          {hasSecondary && secondaryCoords.length >= 2 && (
            <polyline
              fill="none"
              stroke={secondaryColor}
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={secondaryPoints}
            />
          )}

          {hasSecondary &&
            secondaryCoords.map((p, i) => {
              const pMatch = primaryCoords[i];
              const tooClose = pMatch && Math.abs(pMatch.y - p.y) < 15;
              const labelY = tooClose ? Math.min(baseY - 4, p.y + 13) : Math.max(10, p.y - 7);
              return (
                <g key={`sec-${p.datum.label}-${i}`}>
                  <circle cx={p.x} cy={p.y} r="3.2" fill="#FFFFFF" stroke={secondaryColor} strokeWidth="2">
                    <title>
                      {`${p.datum.label} · ${secondaryLabel}: ${p.val.toLocaleString()} ${chart.unit || ""}`}
                    </title>
                  </circle>
                  <text
                    x={p.x}
                    y={labelY}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="600"
                    fill="#2F8B7A"
                    className="tabular-nums"
                  >
                    {p.val.toLocaleString()}
                  </text>
                </g>
              );
            })}

          {primaryCoords.map((p, i) => (
            <g key={`pri-${p.datum.label}-${i}`}>
              <circle cx={p.x} cy={p.y} r="3.6" fill="#FFFFFF" stroke={primaryColor} strokeWidth="2.2">
                <title>
                  {`${p.datum.label} · ${primaryLabel}: ${p.val.toLocaleString()} ${chart.unit || ""}${
                    p.datum.note ? ` (${p.datum.note})` : ""
                  }`}
                </title>
              </circle>
              <text
                x={p.x}
                y={Math.max(10, p.y - 8)}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="#1F2937"
                className="tabular-nums"
              >
                {p.val.toLocaleString()}
              </text>
              <text x={p.x} y={height - 10} textAnchor="middle" fontSize="9.5" fill="#5B6472">
                {p.datum.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  }

  if (chart.type === "grouped_bar") {
    const primaryLabel =
      chart.primary_label || chart.data.find((d) => d.primary_label)?.primary_label || "ค่าหลัก";
    const secondaryLabel =
      chart.secondary_label || chart.data.find((d) => d.secondary_label)?.secondary_label || "ค่ารอง";
    const primaryColor = chart.data.find((d) => d.color)?.color || "#7F91EE";
    const secondaryColor = chart.data.find((d) => d.secondary_color)?.secondary_color || "#5EC4B2";

    const allValues = chart.data.flatMap((d) => [
      Math.max(0, Number(d.value) || 0),
      Math.max(0, Number(d.secondary) || 0),
    ]);
    const ticks = niceAxisTicks(Math.max(...allValues, 1), 3);
    const yMax = ticks[ticks.length - 1] || 1;

    const width = 380;
    const height = 186;
    const padL = 38;
    const padR = 14;
    const padT = 22;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baseY = padT + plotH;
    const groupW = plotW / chart.data.length;
    const barGap = 4;
    const barW = Math.min(28, Math.max(12, (groupW * 0.68 - barGap) / 2));
    const getY = (val: number) => padT + plotH - (Math.max(0, val) / yMax) * plotH;

    return (
      <div className="rounded-md border border-[#E6E9F4] bg-[#F8F9FD] p-3.5 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-xs font-semibold text-[#1F2937]">{chart.title}</div>
          {chart.unit && <span className="text-[10px] text-[#6B7280]">หน่วย: {chart.unit}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#5B6472]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: primaryColor }} />
            <span>{primaryLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: secondaryColor }} />
            <span>{secondaryLabel}</span>
          </span>
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-44 w-full select-none"
          role="img"
          aria-label={chart.title}
        >
          {ticks.map((t) => {
            const y = getY(t);
            return (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={t === 0 ? "#CBD5E1" : "#E6E9F4"}
                  strokeDasharray={t === 0 ? undefined : "3 3"}
                  strokeWidth="1"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#6B7280"
                  className="tabular-nums"
                >
                  {t.toLocaleString()}
                </text>
              </g>
            );
          })}

          {chart.data.map((d, i) => {
            const priVal = Math.max(0, Number(d.value) || 0);
            const secVal = Math.max(0, Number(d.secondary) || 0);
            const cx = padL + groupW * i + groupW / 2;
            const x1 = cx - barW - barGap / 2;
            const x2 = cx + barGap / 2;
            const y1 = getY(priVal);
            const y2 = getY(secVal);
            const h1 = Math.max(priVal > 0 ? 3 : 0, baseY - y1);
            const h2 = Math.max(secVal > 0 ? 3 : 0, baseY - y2);
            const shortLabel = d.label.length > 22 ? `${d.label.slice(0, 20)}…` : d.label;

            return (
              <g key={`${d.label}-${i}`}>
                <rect
                  x={x1}
                  y={baseY - h1}
                  width={barW}
                  height={h1}
                  rx="2"
                  fill={d.color || primaryColor}
                >
                  <title>{`${d.label} · ${primaryLabel}: ${priVal.toLocaleString()} ${chart.unit || ""}`}</title>
                </rect>
                <text
                  x={x1 + barW / 2}
                  y={Math.max(10, baseY - h1 - 5)}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#1F2937"
                  className="tabular-nums"
                >
                  {priVal.toLocaleString()}
                </text>

                <rect
                  x={x2}
                  y={baseY - h2}
                  width={barW}
                  height={h2}
                  rx="2"
                  fill={d.secondary_color || secondaryColor}
                >
                  <title>{`${d.label} · ${secondaryLabel}: ${secVal.toLocaleString()} ${chart.unit || ""}`}</title>
                </rect>
                <text
                  x={x2 + barW / 2}
                  y={Math.max(10, baseY - h2 - 5)}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#2F8B7A"
                  className="tabular-nums"
                >
                  {secVal.toLocaleString()}
                </text>

                <text x={cx} y={height - 12} textAnchor="middle" fontSize="9.5" fill="#4B5563">
                  <title>{d.label}</title>
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  if (chart.type === "donut") {
    const total = chart.data.reduce((sum, d) => sum + Math.max(0, Number(d.value) || 0), 0) || 1;
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    const segments = chart.data.reduce<{ item: AiChartDatum; dash: number; offset: number }[]>(
      (acc, item) => {
        const val = Math.max(0, Number(item.value) || 0);
        const dash = (val / total) * circumference;
        const offset = acc.reduce((sum, s) => sum + s.dash, 0);
        acc.push({ item, dash, offset });
        return acc;
      },
      []
    );
    return (
      <div className="rounded-md border border-[#E6E9F4] bg-[#F8F9FD] p-3.5 space-y-2.5">
        <div className="text-xs font-semibold text-[#1F2937]">{chart.title}</div>
        <div className="flex flex-col sm:flex-row items-center gap-4">
          <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0 -rotate-90">
            <circle cx="50" cy="50" r={radius} fill="none" stroke="#E6E9F4" strokeWidth="14" />
            {segments.map(({ item, dash, offset }, i) => (
              <circle
                key={`${item.label}-${i}`}
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke={item.color || "#7F91EE"}
                strokeWidth="14"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
              />
            ))}
          </svg>
          <div className="flex-1 w-full space-y-1.5 text-[11px]">
            {chart.data.map((d, i) => {
              const pct = ((Number(d.value) / total) * 100).toFixed(1);
              return (
                <div key={`${d.label}-${i}`} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-xs"
                      style={{ backgroundColor: d.color || "#7F91EE" }}
                    />
                    <span className="truncate text-[#374151]">{d.label}</span>
                  </span>
                  <span className="shrink-0 font-semibold text-[#1F2937] tabular-nums">
                    {Number(d.value).toLocaleString()} {chart.unit || ""} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Horizontal bar & vertical bar rendered cleanly with responsive accessible widths
  if (chart.type === "bar") {
    return (
      <div className="rounded-md border border-[#E6E9F4] bg-[#F8F9FD] p-3.5 space-y-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-xs font-semibold text-[#1F2937]">{chart.title}</div>
          {chart.unit && <span className="text-[10px] text-[#6B7280]">หน่วย: {chart.unit}</span>}
        </div>
        <div className="grid grid-flow-col auto-cols-fr items-end gap-2 pt-3 h-36">
          {chart.data.map((d, i) => {
            const pct = Math.max(6, Math.round(((Number(d.value) || 0) / maxVal) * 100));
            return (
              <div key={`${d.label}-${i}`} className="flex flex-col items-center justify-end h-full min-w-0">
                <span className="text-[10px] font-bold text-[#1F2937] tabular-nums mb-1">
                  {Number(d.value).toLocaleString()}
                </span>
                <div className="w-full flex-1 flex items-end justify-center px-0.5">
                  <div
                    className="w-full max-w-10 rounded-t-sm transition-all duration-300"
                    style={{
                      height: `${pct}%`,
                      backgroundColor: d.color || "#7F91EE",
                    }}
                    title={`${d.label}: ${d.value}${d.note ? ` (${d.note})` : ""}`}
                  />
                </div>
                <span className="mt-1.5 text-[10px] text-[#5B6472] text-center truncate w-full">
                  {d.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-[#E6E9F4] bg-[#F8F9FD] p-3.5 space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-xs font-semibold text-[#1F2937]">{chart.title}</div>
        {chart.unit && <span className="text-[10px] text-[#6B7280]">หน่วย: {chart.unit}</span>}
      </div>
      <div className="space-y-2">
        {chart.data.map((d, i) => {
          const pct = Math.max(3, Math.round(((Number(d.value) || 0) / maxVal) * 100));
          return (
            <div key={`${d.label}-${i}`} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-[#374151] font-medium">{d.label}</span>
                <span className="shrink-0 font-semibold text-[#1F2937] tabular-nums">
                  {Number(d.value).toLocaleString()} {chart.unit || ""}
                  {d.note ? <span className="font-normal text-[#6B7280]"> · {d.note}</span> : null}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#E6E9F4] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${pct}%`, backgroundColor: d.color || "#7F91EE" }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AiAssistantDrawer({
  activeYear,
  activeDepartment,
  open,
  onOpenChange,
  onApplyFilters,
}: {
  activeYear: string;
  activeDepartment: string;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onApplyFilters?: (year: string, department: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "สวัสดีครับ ผมคือ **ผู้ช่วยวิเคราะห์ข้อมูลงานวิจัย (AI Assistant)** คณะวิทยาศาสตร์ประยุกต์ มจพ.\nสามารถพิมพ์หรือกดปุ่มไมโครโฟนเพื่อถามข้อมูลจริงจากฐานข้อมูลได้ เช่น งบประมาณทุนวิจัยรายภาควิชา, KPI 3.1–3.3, ผลงาน Q1–Q4 หรือโครงการขอขยายเวลา/เลยกำหนดครับ",
      mode: "system",
    },
  ]);

  // Multi-turn context, filter sync & chat history states
  const [chatContext, setChatContext] = useState<Record<string, unknown>>({});
  const [appliedFilterMsgId, setAppliedFilterMsgId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState<AiHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Voice states (supports both Thai th-TH & English en-US)
  const [voiceLang, setVoiceLang] = useState<"th" | "en">("th");
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const speechQueueAbortRef = useRef(false);
  const audioObjectUrlRef = useRef<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const updateVoices = () => setAvailableVoices(window.speechSynthesis.getVoices());
    updateVoices();
    window.speechSynthesis.addEventListener("voiceschanged", updateVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", updateVoices);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    fetch(apiUrl("/api/ai/status"))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setStatus(data);
      })
      .catch(() => {
        setStatus(null);
      });
  }, [open]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, sending]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      stopListening();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopSpeaking = () => {
    speechQueueAbortRef.current = true;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioObjectUrlRef.current) {
      URL.revokeObjectURL(audioObjectUrlRef.current);
      audioObjectUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  };

  const fetchChatHistory = async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch(apiUrl("/api/ai/history?limit=15"));
      if (!res.ok) {
        setHistoryError("ไม่สามารถดึงประวัติการสนทนาได้ในขณะนี้");
        return;
      }
      const data = await res.json();
      setHistoryItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setHistoryError("เชื่อมต่อเซิร์ฟเวอร์ประวัติการสนทนาไม่สำเร็จ");
    } finally {
      setHistoryLoading(false);
    }
  };

  const toggleHistoryView = () => {
    setShowHistory((prev) => {
      const next = !prev;
      if (next) void fetchChatHistory();
      return next;
    });
  };

  const applyFiltersFromMessage = (msg: AiMessage) => {
    if (!onApplyFilters || !msg.filtersUsed) return;
    const fu = msg.filtersUsed;
    const nextYear = fu.year && fu.year !== "ALL" ? String(fu.year) : "ALL";
    const nextDept =
      fu.department && fu.department !== "ALL" && fu.department !== "COMPARE"
        ? String(fu.department)
        : "ALL";
    onApplyFilters(nextYear, nextDept);
    setAppliedFilterMsgId(msg.id);
    setTimeout(() => {
      setAppliedFilterMsgId((prev) => (prev === msg.id ? null : prev));
    }, 2500);
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setListening(false);
  };

  const sendMessage = async (rawText?: string, fromVoice = false) => {
    const query = (rawText ?? input).trim();
    if (!query || sending) return;

    const userMsg: AiMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: query,
    };
    const nextHistory = [...messages, userMsg]
      .filter((m) => m.id !== "welcome" && !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    if (!rawText) setInput("");
    setShowHistory(false);
    setSending(true);
    setVoiceNote(null);

    try {
      const res = await fetch(apiUrl("/api/ai/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: query,
          year: activeYear || "ALL",
          department: activeDepartment || "ALL",
          language: voiceLang,
          history: nextHistory,
          context: chatContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            content: data?.error || "เกิดข้อผิดพลาดในการประมวลผลคำถาม กรุณาลองใหม่อีกครั้ง",
            error: true,
          },
        ]);
      } else {
        if (data.context && typeof data.context === "object") {
          setChatContext(data.context);
        }
        const assistantMsg: AiMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: data.answer || "ไม่พบข้อมูลที่ตรงกับคำถามนี้",
          speechText: data.speech_text || undefined,
          metrics: Array.isArray(data.metrics) ? data.metrics : [],
          chart: data.chart || null,
          table: data.table || null,
          alerts: Array.isArray(data.alerts) ? data.alerts : [],
          sources: Array.isArray(data.sources) ? data.sources : [],
          suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
          filtersUsed:
            data.filters_used && typeof data.filters_used === "object" ? data.filters_used : null,
          mode: data.mode,
          notice: data.notice || null,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (autoSpeak || fromVoice) {
          void speakMessage(assistantMsg);
        }
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: "ไม่สามารถเชื่อมต่อ Backend API ได้ กรุณาตรวจสอบว่าเซิร์ฟเวอร์ Flask กำลังทำงานอยู่",
          error: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const speakMessage = async (msg: AiMessage) => {
    if (speakingId === msg.id) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    speechQueueAbortRef.current = false;
    setSpeakingId(msg.id);
    setVoiceNote(null);

    const spokenSource = msg.speechText || msg.content;
    // 1. Try backend MP3 TTS (ElevenLabs eleven_v3 or free Microsoft Edge TTS Premwadee/Aria)
    if (status?.elevenlabs_configured || status?.voice_tts_mode === "edge_tts") {
      try {
        const res = await fetch(apiUrl("/api/ai/speak"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: spokenSource, language: voiceLang }),
        });
        if (speechQueueAbortRef.current) return;
        if (res.ok && res.headers.get("content-type")?.includes("audio")) {
          const blob = await res.blob();
          if (speechQueueAbortRef.current) return;
          const url = URL.createObjectURL(blob);
          audioObjectUrlRef.current = url;
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => {
            if (audioObjectUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioObjectUrlRef.current = null;
            }
            if (audioRef.current === audio) audioRef.current = null;
            setSpeakingId(null);
          };
          audio.onerror = () => {
            if (audioObjectUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioObjectUrlRef.current = null;
            }
            if (audioRef.current === audio) audioRef.current = null;
            setSpeakingId(null);
          };
          await audio.play();
          return;
        }
      } catch {
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current = null;
        }
        if (audioObjectUrlRef.current) {
          URL.revokeObjectURL(audioObjectUrlRef.current);
          audioObjectUrlRef.current = null;
        }
        if (speechQueueAbortRef.current) return;
        // fall through to browser speechSynthesis
      }
    }
    if (speechQueueAbortRef.current) return;

    // 2. Smart Bilingual Browser TTS Fallback (explicitly selects Thai & English voices)
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setVoiceNote("เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง");
      setSpeakingId(null);
      return;
    }

    const voices = availableVoices.length ? availableVoices : await loadBrowserVoices();
    const clean = cleanTextForSpeech(spokenSource);
    const hasThai = /[ก-๛]/.test(clean);
    const thVoice = pickBestVoice(voices, "th");
    const enVoice = pickBestVoice(voices, "en");

    // Do NOT silently fall back to an English voice for Thai text!
    if (hasThai && !thVoice) {
      setSpeakingId(null);
      setVoiceNote(
        "เบราว์เซอร์นี้ยังไม่มีเสียงภาษาไทยติดตั้งอยู่ (จึงอ่านภาษาไทยไม่ได้) — แนะนำเปิดด้วย Microsoft Edge ที่มีเสียงไทย Premwadee ในตัว, ติดตั้งชุดเสียงภาษาไทยใน Windows, หรือใส่ ELEVENLABS_API_KEY (รุ่น eleven_v3) ใน backend/.env ครับ"
      );
      return;
    }

    const segments =
      hasThai && thVoice && enVoice
        ? splitBilingualSegments(clean, voiceLang)
        : [{ text: clean, lang: (hasThai ? "th" : "en") as "th" | "en" }];

    let index = 0;
    const speakNext = () => {
      if (speechQueueAbortRef.current || index >= segments.length) {
        setSpeakingId(null);
        return;
      }
      const seg = segments[index++];
      const utter = new SpeechSynthesisUtterance(seg.text);
      const chosenVoice = seg.lang === "th" ? thVoice : enVoice;
      if (chosenVoice) {
        utter.voice = chosenVoice;
        utter.lang = chosenVoice.lang;
      } else {
        utter.lang = seg.lang === "th" ? "th-TH" : "en-US";
      }
      utter.rate = seg.lang === "th" ? 1.0 : 0.98;
      utter.onend = () => speakNext();
      utter.onerror = () => speakNext();
      window.speechSynthesis.speak(utter);
    };

    speakNext();
  };

  const startBrowserSpeechRecognition = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setVoiceNote("เบราว์เซอร์นี้ไม่รองรับการพูดเป็นข้อความ (แนะนำ Chrome / Edge)");
      return;
    }

    const rec = new SR();
    rec.lang = voiceLang === "en" ? "en-US" : "th-TH";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;
    setListening(true);
    setVoiceNote(
      voiceLang === "en"
        ? "Listening in English... Please speak your question."
        : "กำลังฟังเสียงภาษาไทย... พูดคำถามของคุณได้เลยครับ"
    );

    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || "";
      setListening(false);
      recognitionRef.current = null;
      if (transcript) {
        setInput(transcript);
        setVoiceNote(null);
        void sendMessage(transcript, true);
      } else {
        setVoiceNote("ไม่ได้ยินข้อความชัดเจน กรุณาลองพูดใหม่อีกครั้ง");
      }
    };
    rec.onerror = (ev) => {
      setListening(false);
      recognitionRef.current = null;
      if (ev.error === "not-allowed") {
        setVoiceNote("กรุณาอนุญาตการใช้ไมโครโฟนในเบราว์เซอร์ก่อนใช้งานเสียงครับ");
      } else {
        setVoiceNote("ไม่สามารถรับเสียงได้ กรุณาลองใหม่อีกครั้งหรือพิมพ์คำถามแทน");
      }
    };
    rec.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    rec.start();
  };

  const toggleVoiceInput = async () => {
    if (listening) {
      stopListening();
      setVoiceNote(null);
      return;
    }
    stopSpeaking();
    setVoiceNote(null);

    // Use ElevenLabs Scribe STT via MediaRecorder when key is configured
    if (status?.elevenlabs_configured && typeof navigator !== "undefined" && navigator.mediaDevices) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        recorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          setListening(false);
          const blob = new Blob(chunks, { type: "audio/webm" });
          if (blob.size < 400) {
            setVoiceNote("เสียงสั้นเกินไป กรุณาลองพูดใหม่อีกครั้ง");
            return;
          }
          setTranscribing(true);
          setVoiceNote("กำลังแปลงเสียงเป็นข้อความด้วย ElevenLabs...");
          try {
            const fd = new FormData();
            fd.append("audio", blob, "question.webm");
            fd.append("language", voiceLang);
            const res = await fetch(apiUrl("/api/ai/transcribe"), {
              method: "POST",
              body: fd,
            });
            const data = await res.json();
            if (res.ok && data.text) {
              setInput(data.text);
              setVoiceNote(null);
              void sendMessage(data.text, true);
            } else {
              setVoiceNote(data?.message || "แปลงเสียงไม่สำเร็จ กรุณาใช้การพิมพ์หรือลองใหม่");
            }
          } catch {
            setVoiceNote("เชื่อมต่อระบบแปลงเสียงไม่สำเร็จ");
          } finally {
            setTranscribing(false);
          }
        };

        recorder.start();
        setListening(true);
        setVoiceNote("กำลังบันทึกเสียง (ElevenLabs)... กดปุ่มหยุดเมื่อพูดจบครับ");
        return;
      } catch {
        setVoiceNote("ไม่สามารถเข้าถึงไมโครโฟนได้ กำลังสลับไปใช้ระบบเสียงของเบราว์เซอร์...");
      }
    }

    startBrowserSpeechRecognition();
  };

  const resetChat = () => {
    stopSpeaking();
    stopListening();
    setVoiceNote(null);
    setChatContext({});
    setMessages((prev) => prev.slice(0, 1));
  };

  const copyMessage = async (msg: AiMessage) => {
    try {
      const plain = msg.content.replace(/\*\*/g, "");
      await navigator.clipboard.writeText(plain);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <>
      {/* Clean floating trigger button positioned above Footer scroll-to-top */}
      {!open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="เปิดผู้ช่วย AI วิเคราะห์ข้อมูลงานวิจัย"
          className="fixed bottom-20 right-6 z-40 inline-flex items-center gap-2 rounded-full border border-[#7284E8] bg-[#7F91EE] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_10px_24px_-6px_rgba(99,115,175,0.48)] transition-all hover:bg-[#6C7FE4] hover:-translate-y-0.5"
        >
          <Sparkles className="h-4 w-4 text-[#C6F3EA]" />
          <span className="hidden sm:inline">ผู้ช่วย AI</span>
        </button>
      )}

      {/* Drawer Overlay + Slide-Over Panel */}
      {open && (
        <div
          className="fixed inset-0 z-70 flex justify-end bg-slate-900/25 backdrop-blur-[1px] animate-[fadeIn_120ms_ease-out]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="ผู้ช่วย AI วิเคราะห์ข้อมูลงานวิจัย"
            className={`relative flex h-full w-full flex-col bg-white border-l border-[#DCE1F2] shadow-2xl transition-all duration-200 ${
              expanded ? "max-w-2xl" : "max-w-md sm:max-w-lg"
            }`}
          >
            {/* Top accent bar matching site theme */}
            <div className="h-1 w-full shrink-0 bg-linear-to-r from-[#5EC4B2] via-[#7F91EE] to-[#5EC4B2]" />

            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[#E6E9F4] bg-[#F8F9FD] px-4 py-3.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#F1F3FE] border border-[#D5DCFB] text-[#5668CD]">
                  <Bot className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-heading text-sm font-bold text-[#1F2937] truncate">
                    ผู้ช่วย AI วิเคราะห์ข้อมูลงานวิจัย
                  </h2>
                  <p className="text-[11px] text-[#6B7280] truncate">
                    {status?.gemini_configured
                      ? `อ้างอิงฐานข้อมูลกลาง · ${status.llm_model}`
                      : "อ้างอิงข้อมูลจริงจากฐานข้อมูลกลาง"}
                    {" · "}
                    {status?.elevenlabs_configured
                      ? "เสียง ElevenLabs"
                      : status?.voice_tts_mode === "edge_tts"
                      ? "เสียง Premwadee/Aria (ฟรี)"
                      : "เสียงเบราว์เซอร์"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak) stopSpeaking();
                    setAutoSpeak((prev) => !prev);
                  }}
                  title={autoSpeak ? "ปิดอ่านเสียงอัตโนมัติ" : "เปิดอ่านเสียงอัตโนมัติหลังตอบ"}
                  className={`inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[10px] font-semibold border transition-colors ${
                    autoSpeak
                      ? "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]"
                      : "border-transparent text-[#6B7280] hover:bg-[#ECEFFA] hover:text-[#1F2937]"
                  }`}
                >
                  {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{autoSpeak ? "เสียงเปิด" : "เสียงปิด"}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleHistoryView}
                  title="ประวัติคำถามล่าสุด"
                  aria-label="ประวัติคำถามล่าสุด"
                  className={`rounded-sm p-1.5 border transition-colors ${
                    showHistory
                      ? "border-[#D5DCFB] bg-[#F1F3FE] text-[#5668CD]"
                      : "border-transparent text-[#6B7280] hover:bg-[#ECEFFA] hover:text-[#1F2937]"
                  }`}
                >
                  <History className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={resetChat}
                  title="ล้างประวัติสนทนา"
                  className="rounded-sm p-1.5 text-[#6B7280] hover:bg-[#ECEFFA] hover:text-[#1F2937]"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  title={expanded ? "ย่อความกว้าง" : "ขยายความกว้าง"}
                  className="hidden sm:inline-flex rounded-sm p-1.5 text-[#6B7280] hover:bg-[#ECEFFA] hover:text-[#1F2937]"
                >
                  {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    stopListening();
                    onOpenChange(false);
                  }}
                  title="ปิดหน้าต่าง"
                  className="rounded-sm p-1.5 text-[#6B7280] hover:bg-[#ECEFFA] hover:text-[#1F2937]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Active Dashboard Filter Context Strip */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EEF0F7] bg-white px-4 py-2 text-[11px] text-[#5B6472] shrink-0">
              <span>บริบทตัวกรองปัจจุบัน:</span>
              <span className="rounded-sm border border-[#E6E9F4] bg-[#F5F6FB] px-2 py-0.5 font-semibold text-[#374151]">
                {activeYear === "ALL" ? "ทุกปีงบประมาณ" : `พ.ศ. ${activeYear}`}
              </span>
              <span className="rounded-sm border border-[#E6E9F4] bg-[#F5F6FB] px-2 py-0.5 font-semibold text-[#374151] truncate max-w-52">
                {activeDepartment === "ALL"
                  ? "ทั้งคณะ (8 หน่วยงาน)"
                  : activeDepartment.replace(/\s*\([A-Z]+\)$/, "")}
              </span>
            </div>

            {/* Recent History Panel or Active Chat Messages */}
            {showHistory ? (
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-[#F5F6FB]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1F2937]">
                    <History className="h-3.5 w-3.5 text-[#5668CD]" />
                    <span>ประวัติคำถามล่าสุด</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void fetchChatHistory()}
                      disabled={historyLoading}
                      className="inline-flex items-center gap-1 rounded-sm border border-[#E6E9F4] bg-white px-2 py-1 text-[10px] font-medium text-[#5B6472] hover:bg-[#F1F3FE] hover:text-[#5668CD] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${historyLoading ? "animate-spin" : ""}`} />
                      <span>รีเฟรช</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowHistory(false)}
                      className="inline-flex items-center gap-1 rounded-sm border border-[#D5DCFB] bg-[#F1F3FE] px-2 py-1 text-[10px] font-semibold text-[#5668CD] hover:bg-[#E6EAFE]"
                    >
                      <span>กลับไปสนทนา</span>
                    </button>
                  </div>
                </div>

                {historyLoading ? (
                  <div className="flex items-center justify-center gap-2 rounded-lg border border-[#E6E9F4] bg-white py-8 text-xs text-[#6B7280]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#7F91EE]" />
                    <span>กำลังโหลดประวัติการสนทนา...</span>
                  </div>
                ) : historyError ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800">
                    {historyError}
                  </div>
                ) : historyItems.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#D3D8EA] bg-white/80 px-4 py-8 text-center text-xs text-[#6B7280]">
                    ยังไม่มีประวัติการสนทนาที่บันทึกไว้
                  </div>
                ) : (
                  <div className="space-y-2">
                    {historyItems.map((item) => {
                      const yr = item.filters_used?.year;
                      const dp = item.filters_used?.department;
                      const timeText = formatHistoryTime(item.created_at);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setShowHistory(false);
                            void sendMessage(item.question);
                          }}
                          className="w-full rounded-lg border border-[#E6E9F4] bg-white p-3 text-left transition-colors hover:border-[#7F91EE] hover:bg-[#F8F9FD]"
                        >
                          <div className="text-xs font-semibold text-[#1F2937] line-clamp-2">
                            {item.question}
                          </div>
                          {item.answer && (
                            <p className="mt-1 text-[11px] text-[#5B6472] line-clamp-2">
                              {item.answer.replace(/\*\*/g, "")}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-[#6B7280]">
                            <div className="flex flex-wrap items-center gap-1">
                              {yr && yr !== "ALL" && (
                                <span className="rounded-sm bg-[#F1F3FE] px-1.5 py-0.5 font-medium text-[#5668CD]">
                                  พ.ศ. {yr}
                                </span>
                              )}
                              {dp && dp !== "ALL" && dp !== "COMPARE" && (
                                <span className="max-w-36 truncate rounded-sm bg-[#EFFAF8] px-1.5 py-0.5 font-medium text-[#2F8B7A]">
                                  {dp.replace(/\s*\([A-Z]+\)$/, "")}
                                </span>
                              )}
                              {timeText && <span>{timeText}</span>}
                            </div>
                            <span className="font-semibold text-[#5668CD]">ถามซ้ำ</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#F5F6FB]">
              {/* Starter Suggestion Chips */}
              {messages.length <= 1 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-[#6B7280]">คำถามตัวอย่าง:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTED_QUESTIONS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void sendMessage(q)}
                        className="rounded-full border border-[#D5DCFB] bg-white px-3 py-1.5 text-left text-[11px] font-medium text-[#5668CD] hover:border-[#7F91EE] hover:bg-[#F1F3FE] transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`w-full rounded-lg px-3.5 py-2.5 text-xs sm:text-[13px] space-y-3 ${
                      msg.role === "user"
                        ? "max-w-[85%] bg-[#7F91EE] text-white font-medium shadow-xs"
                        : msg.error
                        ? "border border-red-200 bg-red-50 text-red-800"
                        : "border border-[#E6E9F4] bg-white text-[#374151] shadow-[0_2px_8px_rgba(99,115,175,0.06)]"
                    }`}
                  >
                    <div className="space-y-1">
                      {msg.role === "user" ? msg.content : renderRichLines(msg.content)}
                    </div>

                    {msg.notice && (
                      <div className="rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                        {msg.notice}
                      </div>
                    )}

                    {/* Overdue / Extended Grant Alerts (deep crimson #991B1B preserved) */}
                    {msg.alerts && msg.alerts.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {msg.alerts.map((al, idx) => (
                          <Link
                            key={`${al.href}-${idx}`}
                            href={al.href}
                            className="block rounded-md border border-red-200/80 bg-[#FEF6F6] p-2.5 hover:bg-red-50 transition-colors"
                          >
                            <p className="inline-flex items-start gap-1.5 text-[11px] font-extrabold text-[#991B1B]">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                              <span>{al.alert_text}</span>
                            </p>
                            <p className="mt-1 text-xs font-semibold text-[#1F2937] line-clamp-2">
                              {al.title}
                            </p>
                            {al.department && (
                              <p className="mt-0.5 text-[10px] text-[#6B7280]">{al.department}</p>
                            )}
                          </Link>
                        ))}
                      </div>
                    )}

                    {/* Executive KPI Metric Cards */}
                    {msg.metrics && msg.metrics.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-0.5">
                        {msg.metrics.map((m, mIdx) => {
                          const toneCls =
                            m.tone === "crimson"
                              ? "border-red-200 bg-[#FEF6F6] text-[#991B1B]"
                              : m.tone === "mint"
                              ? "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]"
                              : m.tone === "muted"
                              ? "border-[#E6E9F4] bg-[#F8F9FD] text-[#4B5563]"
                              : "border-[#D5DCFB] bg-[#F1F3FE] text-[#3D4EB3]";
                          return (
                            <div key={`${m.label}-${mIdx}`} className={`rounded-md border px-2.5 py-2 ${toneCls}`}>
                              <div className="text-[10px] opacity-85 truncate">{m.label}</div>
                              <div className="font-heading text-sm sm:text-base font-bold tabular-nums leading-snug">
                                {m.value}
                              </div>
                              {m.sub && <div className="text-[10px] opacity-75 truncate">{m.sub}</div>}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Grounded Chart */}
                    {msg.chart && <AiInlineChart chart={msg.chart} />}

                    {/* Grounded Table */}
                    {msg.table && msg.table.rows.length > 0 && (
                      <div className="overflow-x-auto rounded-md border border-[#E6E9F4]">
                        <div className="flex items-center justify-between gap-2 bg-[#F8F9FD] px-3 py-1.5 text-[11px] font-semibold text-[#1F2937] border-b border-[#E6E9F4]">
                          <span className="truncate">{msg.table.title}</span>
                          <button
                            type="button"
                            onClick={() => downloadTableCsv(msg.table!)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-[#D5DCFB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#5668CD] hover:bg-[#F1F3FE]"
                          >
                            <Download className="h-2.5 w-2.5" />
                            <span>CSV</span>
                          </button>
                        </div>
                        <table className="w-full text-left text-[11px] border-collapse">
                          <thead className="bg-[#F1F3FE] text-[#374151]">
                            <tr>
                              {msg.table.columns.map((col) => (
                                <th key={col} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EEF0F7] bg-white">
                            {msg.table.rows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-[#F8F9FD]">
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={`px-2.5 py-1.5 text-[#374151] ${
                                      cIdx > 0 ? "tabular-nums whitespace-nowrap" : ""
                                    }`}
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Footer: Sources, Filter Sync & Voice Playback */}
                    {msg.role === "assistant" && !msg.error && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF0F7] pt-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {onApplyFilters &&
                            msg.filtersUsed &&
                            ((msg.filtersUsed.year && msg.filtersUsed.year !== "ALL") ||
                              (msg.filtersUsed.department &&
                                msg.filtersUsed.department !== "ALL" &&
                                msg.filtersUsed.department !== "COMPARE")) && (
                              <button
                                type="button"
                                onClick={() => applyFiltersFromMessage(msg)}
                                className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                  appliedFilterMsgId === msg.id
                                    ? "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]"
                                    : "border-[#D5DCFB] bg-[#F1F3FE] text-[#5668CD] hover:border-[#7F91EE] hover:bg-[#E6EAFE]"
                                }`}
                              >
                                {appliedFilterMsgId === msg.id ? (
                                  <>
                                    <Check className="h-2.5 w-2.5" />
                                    <span>ใช้ตัวกรองแล้ว</span>
                                  </>
                                ) : (
                                  <>
                                    <Filter className="h-2.5 w-2.5" />
                                    <span>นำไปกรองบน Dashboard</span>
                                  </>
                                )}
                              </button>
                            )}

                          {(msg.sources || []).map((src, sIdx) => (
                            <Link
                              key={`${src.href}-${sIdx}`}
                              href={src.href}
                              className="inline-flex items-center gap-1 rounded-sm border border-[#E6E9F4] bg-[#F8F9FD] px-2 py-0.5 text-[10px] font-medium text-[#5668CD] hover:border-[#7F91EE] hover:bg-[#F1F3FE] transition-colors"
                            >
                              <span>{src.label}</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </Link>
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void copyMessage(msg)}
                            className="inline-flex items-center gap-1 rounded-sm border border-[#E6E9F4] bg-white px-2 py-0.5 text-[10px] font-medium text-[#5B6472] hover:bg-[#F8F9FD] transition-colors"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-2.5 w-2.5 text-[#2F8B7A]" />
                                <span className="text-[#2F8B7A]">คัดลอกแล้ว</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-2.5 w-2.5" />
                                <span>คัดลอก</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => void speakMessage(msg)}
                            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                              speakingId === msg.id
                                ? "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]"
                                : "border-[#E6E9F4] bg-white text-[#5B6472] hover:bg-[#F1F3FE] hover:text-[#5668CD]"
                            }`}
                          >
                            {speakingId === msg.id ? (
                              <>
                                <Square className="h-2.5 w-2.5 fill-current" />
                                <span>หยุดอ่าน</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" />
                                <span>ฟังคำตอบ</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Follow-up Suggestion Chips */}
                    {msg.role === "assistant" && msg.suggestions && msg.suggestions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.suggestions.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => void sendMessage(s)}
                            className="rounded-full border border-[#D5DCFB] bg-[#F8F9FD] px-2.5 py-1 text-[10px] font-medium text-[#5668CD] hover:border-[#7F91EE] hover:bg-[#F1F3FE] transition-colors"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2 rounded-lg border border-[#E6E9F4] bg-white px-3.5 py-3 text-xs text-[#5B6472] shadow-xs w-fit">
                  <Loader2 className="h-4 w-4 animate-spin text-[#7F91EE]" />
                  <span>กำลังค้นหาและวิเคราะห์ข้อมูลจากฐานข้อมูล...</span>
                </div>
              )}

              <div ref={endRef} />
            </div>
            )}

            {/* Voice feedback bar */}
            {voiceNote && (
              <div className="border-t border-[#D5DCFB] bg-[#F1F3FE] px-4 py-2 text-[11px] text-[#3D4EB3] flex items-center justify-between gap-2 shrink-0">
                <span>{voiceNote}</span>
                <button
                  type="button"
                  onClick={() => setVoiceNote(null)}
                  className="text-[#5668CD] hover:underline shrink-0"
                >
                  ปิด
                </button>
              </div>
            )}

            {/* Input Footer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="border-t border-[#E6E9F4] bg-white p-3 shrink-0"
            >
              <div className="flex items-center gap-2">
                {/* Compact Thai / English voice language switch */}
                <div
                  role="group"
                  aria-label="เลือกภาษาสำหรับเสียงพูดและอ่านออกเสียง"
                  className="inline-flex shrink-0 overflow-hidden rounded-md border border-[#D3D8EA] bg-[#F8F9FD] text-[11px] font-semibold"
                >
                  <button
                    type="button"
                    onClick={() => setVoiceLang("th")}
                    className={`px-2 py-2.5 transition-colors ${
                      voiceLang === "th"
                        ? "bg-[#5EC4B2] text-white"
                        : "text-[#5B6472] hover:bg-[#ECEFFA]"
                    }`}
                  >
                    ไทย
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceLang("en")}
                    className={`px-2 py-2.5 transition-colors ${
                      voiceLang === "en"
                        ? "bg-[#7F91EE] text-white"
                        : "text-[#5B6472] hover:bg-[#ECEFFA]"
                    }`}
                  >
                    EN
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void toggleVoiceInput()}
                  disabled={transcribing || sending}
                  title={
                    listening
                      ? "หยุดบันทึกเสียง"
                      : voiceLang === "en"
                      ? "Speak your question in English"
                      : "พูดถามด้วยเสียงภาษาไทย"
                  }
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md border transition-colors ${
                    listening
                      ? "border-red-300 bg-red-50 text-[#991B1B] animate-pulse"
                      : "border-[#D3D8EA] bg-[#F8F9FD] text-[#49AD9B] hover:border-[#5EC4B2] hover:bg-[#EFFAF8]"
                  }`}
                >
                  {transcribing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : listening ? (
                    <Square className="h-4 w-4 fill-current" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>

                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={sending || transcribing}
                  placeholder="พิมพ์หรือพูดคำถาม เช่น ปีนี้ภาควิชาไหนได้ทุนมากสุด..."
                  className="h-10 flex-1 rounded-md border border-[#D3D8EA] bg-[#F8F9FD] px-3 text-xs sm:text-sm text-[#1F2937] placeholder:text-slate-400 focus:border-[#7F91EE] focus:bg-white focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={!input.trim() || sending || transcribing}
                  aria-label="ส่งคำถาม"
                  className="btn-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-md disabled:opacity-45"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1.5 text-[10px] text-[#8B93A3] text-center">
                คำตอบอ้างอิงเฉพาะข้อมูลจริงในฐานข้อมูลคณะฯ · ตรวจสอบตัวเลขต้นทางได้ผ่านลิงก์อ้างอิง
              </p>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}
