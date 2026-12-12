"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  FolderKanban,
  RefreshCw,
  Users,
  Wallet,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

type AnalyticsResponse = {
  overview: {
    total_publications: number;
    journal_count: number;
    proceeding_count: number;
    q1_count: number;
    q1_rate: number;
    total_projects: number;
    internal_projects: number;
    external_projects: number;
    total_budget: number;
    internal_budget: number;
    external_budget: number;
    total_researchers: number;
    internal_researchers: number;
    external_researchers: number;
    department_count: number;
    journal_venue_count: number;
    publisher_count: number;
  };
  publications_by_year: {
    year_ce: number;
    year_be: number;
    journal: number;
    proceeding: number;
    total: number;
  }[];
  quartile_distribution: { quartile: string; count: number }[];
  publications_by_department: { department: string; count: number }[];
  projects_by_year: {
    year_ce: number;
    year_be: number;
    internal_count: number;
    external_count: number;
    total_count: number;
    total_budget: number;
  }[];
  project_status_breakdown: { status_group: string; count: number }[];
  top_sdgs: { code: string; description_th: string; count: number }[];
  top_researchers: {
    id: number;
    name: string;
    department: string;
    publication_count: number;
  }[];
};

type DonutSegment = {
  label: string;
  value: number;
  color: string;
};

function formatMillions(amount: number): string {
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(2)} ล้านบาท`;
  }
  return `${Math.round(amount).toLocaleString("th-TH")} บาท`;
}

function DonutChart({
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

  let cumulative = 0;
  const arcs = segments
    .filter((s) => s.value > 0)
    .map((seg) => {
      const ratio = seg.value / total;
      const dash = ratio * circumference;
      const offset = -cumulative * circumference;
      cumulative += ratio;
      return { ...seg, dash, offset, percent: Math.round(ratio * 1000) / 10 };
    });

  const activeSeg = arcs.find((a) => a.label === hovered);

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 144 144" className="h-full w-full -rotate-90 drop-shadow-[0_3px_6px_rgba(15,23,42,0.10)]">
          <circle
            cx="72"
            cy="72"
            r={radius}
            fill="none"
            stroke="#ECEFF3"
            strokeWidth="18"
          />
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

      <div className="flex-1 w-full space-y-2">
        {segments.map((seg) => {
          const pct = total > 0 ? ((seg.value / total) * 100).toFixed(1) : "0.0";
          const isHover = hovered === seg.label;
          return (
            <div
              key={seg.label}
              onMouseEnter={() => setHovered(seg.label)}
              onMouseLeave={() => setHovered(null)}
              className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-xs transition cursor-default ${
                isHover ? "bg-gray-100" : ""
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="text-gray-700 truncate">{seg.label}</span>
              </div>
              <div className="shrink-0 tabular-nums">
                <span className="font-semibold text-gray-900">
                  {seg.value.toLocaleString()}
                </span>
                <span className="ml-1.5 text-[11px] text-gray-400">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [projectChartMode, setProjectChartMode] = useState<"count" | "budget">("count");

  const fetchAnalytics = async () => {
    setLoading(true);
    try {
      const res = await fetch(apiUrl("/api/dashboard/analytics"));
      if (res.ok) {
        const json: AnalyticsResponse = await res.json();
        setData(json);
        setOffline(false);
      } else {
        setOffline(true);
      }
    } catch {
      console.warn("Backend API (/api/dashboard/analytics) is unreachable.");
      setOffline(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const ov = data?.overview;
  const pubsByYear = data?.publications_by_year ?? [];
  const maxPubYear = Math.max(1, ...pubsByYear.map((r) => r.total));

  const projsByYear = data?.projects_by_year ?? [];
  const maxProjCount = Math.max(1, ...projsByYear.map((r) => r.total_count));
  const maxProjBudget = Math.max(1, ...projsByYear.map((r) => r.total_budget));

  const depts = data?.publications_by_department ?? [];
  const maxDeptCount = Math.max(1, ...depts.map((d) => d.count));

  const sdgs = data?.top_sdgs ?? [];
  const maxSdgCount = Math.max(1, ...sdgs.map((s) => s.count));

  const quartileColors: Record<string, string> = {
    Q1: "#15803D",
    Q2: "#EA580C",
    Q3: "#D97706",
    Q4: "#DC2626",
    Unranked: "#9CA3AF",
  };

  const quartileSegments: DonutSegment[] = (data?.quartile_distribution ?? []).map((q) => ({
    label: q.quartile === "Unranked" ? "ไม่ระบุ Quartile" : `Quartile ${q.quartile}`,
    value: q.count,
    color: quartileColors[q.quartile] || "#9CA3AF",
  }));

  const statusColors: Record<string, string> = {
    ปิดทุนแล้ว: "#15803D",
    "ยังไม่ปิดทุน / ขอขยายเวลา": "#DC2626",
    อยู่ระหว่างดำเนินโครงการ: "#D97706",
    ไม่ระบุสถานะในเอกสาร: "#9CA3AF",
  };

  const statusSegments: DonutSegment[] = (data?.project_status_breakdown ?? []).map((s) => ({
    label: s.status_group,
    value: s.count,
    color: statusColors[s.status_group] || "#6B7280",
  }));

  return (
    <main className="flex-1 bg-transparent text-gray-900">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Clean Single-Level Page Header */}
        <div className="flex flex-col gap-3 border-b border-gray-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#C2410C]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="font-medium text-gray-800">แดชบอร์ดภาพรวม</span>
            </nav>
            <h1 className="font-heading text-2xl font-bold text-gray-900">
              แดชบอร์ดสรุปภาพรวมงานวิจัยและผลงานตีพิมพ์
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              สถิติองค์รวม แนวโน้มรายปี งบประมาณทุนวิจัย และคุณภาพผลงาน คณะวิทยาศาสตร์ประยุกต์ มจพ.
            </p>
          </div>

          <button
            type="button"
            onClick={fetchAnalytics}
            disabled={loading}
            className="inline-flex items-center gap-1.5 self-start rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>รีเฟรชข้อมูล</span>
          </button>
        </div>

        {offline && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            ไม่สามารถดึงข้อมูลจาก Backend API (`/api/dashboard/analytics`) ได้ในขณะนี้ กรุณาตรวจสอบว่าเปิดเซิร์ฟเวอร์พอร์ต 5000 แล้ว
          </div>
        )}

        {/* 1. EXECUTIVE SUMMARY METRIC CARDS */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="surface-card-hover rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-gray-500">
              <span>ผลงานตีพิมพ์ทั้งหมด</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 border border-orange-100 shadow-2xs">
                <BookOpen className="h-4 w-4 text-[#EA580C]" />
              </span>
            </div>
            <div className="mt-2 font-heading text-3xl font-bold text-gray-900 tabular-nums">
              {loading ? "—" : (ov?.total_publications ?? 0).toLocaleString()}
            </div>
            <div className="mt-2 flex items-center gap-3 text-[11px] text-gray-500">
              <span>วารสาร {(ov?.journal_count ?? 0).toLocaleString()}</span>
              <span className="text-gray-300">|</span>
              <span>ประชุมวิชาการ {(ov?.proceeding_count ?? 0).toLocaleString()}</span>
            </div>
          </div>

          <div className="surface-card-hover rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-gray-500">
              <span>โครงการทุนวิจัยทั้งหมด</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 border border-amber-100 shadow-2xs">
                <FolderKanban className="h-4 w-4 text-[#D97706]" />
              </span>
            </div>
            <div className="mt-2 font-heading text-3xl font-bold text-gray-900 tabular-nums">
              {loading ? "—" : (ov?.total_projects ?? 0).toLocaleString()}
            </div>
            <div className="mt-2 flex items-center gap-3 text-[11px] text-gray-500">
              <span>ทุนภายใน {(ov?.internal_projects ?? 0).toLocaleString()}</span>
              <span className="text-gray-300">|</span>
              <span>ทุนภายนอก {(ov?.external_projects ?? 0).toLocaleString()}</span>
            </div>
          </div>

          <div className="surface-card-hover rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-gray-500">
              <span>งบประมาณวิจัยสะสม</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-100 shadow-2xs">
                <Wallet className="h-4 w-4 text-[#15803D]" />
              </span>
            </div>
            <div className="mt-2 font-heading text-2xl sm:text-3xl font-bold text-gray-900 tabular-nums">
              {loading ? "—" : formatMillions(ov?.total_budget ?? 0)}
            </div>
            <div className="mt-2 flex items-center gap-3 text-[11px] text-gray-500">
              <span>ภายใน {formatMillions(ov?.internal_budget ?? 0)}</span>
              <span className="text-gray-300">|</span>
              <span>ภายนอก {formatMillions(ov?.external_budget ?? 0)}</span>
            </div>
          </div>

          <div className="surface-card-hover rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-gray-500">
              <span>บทความระดับ Tier Q1</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 border border-red-100 shadow-2xs">
                <Award className="h-4 w-4 text-[#DC2626]" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-heading text-3xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : (ov?.q1_count ?? 0).toLocaleString()}
              </span>
              <span className="text-xs font-semibold text-[#15803D] tabular-nums">
                ({ov?.q1_rate ?? 0}%)
              </span>
            </div>
            <div className="mt-2 flex items-center gap-3 text-[11px] text-gray-500">
              <span>บุคลากรภายใน {(ov?.internal_researchers ?? 0).toLocaleString()} ท่าน</span>
              <span className="text-gray-300">|</span>
              <span>วารสาร {(ov?.journal_venue_count ?? 0).toLocaleString()} แห่ง</span>
            </div>
          </div>
        </section>

        {/* 2. ROW 1 CHARTS: PUBLICATIONS BY YEAR (STACKED BAR) + QUARTILE DONUT */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Stacked Column Chart: Publications by Year */}
          <section className="surface-card lg:col-span-7 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-base font-bold text-gray-900">
                  แนวโน้มผลงานตีพิมพ์รายปี (บทความวารสาร vs ประชุมวิชาการ)
                </h2>
                <p className="text-xs text-gray-500">
                  จำแนกปริมาณบทความวารสาร (Publication) และบทความประชุมวิชาการ (Proceeding)
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-gray-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#EA580C]" />
                  วารสาร
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#F59E0B]" />
                  ประชุมวิชาการ
                </span>
              </div>
            </div>

            {loading ? (
              <div className="h-56 rounded bg-gray-50 animate-pulse" />
            ) : pubsByYear.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-gray-400">
                ยังไม่มีข้อมูลรายปี
              </div>
            ) : (
              <div
                className="flex h-60 items-end justify-around gap-3 border-b border-gray-200 px-2 pt-6 pb-2"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(to top, transparent 0, transparent 47px, rgba(226, 230, 236, 0.55) 47px, rgba(226, 230, 236, 0.55) 48px)",
                }}
              >
                {pubsByYear.map((item) => {
                  const totalPct = Math.max(4, (item.total / maxPubYear) * 100);
                  const journalRatio = item.total > 0 ? (item.journal / item.total) * 100 : 0;
                  const procRatio = item.total > 0 ? (item.proceeding / item.total) * 100 : 0;
                  return (
                    <div
                      key={item.year_ce}
                      className="group relative flex h-full flex-1 max-w-20 flex-col items-center justify-end"
                    >
                      <span className="mb-1.5 text-xs font-semibold text-gray-800 tabular-nums">
                        {item.total.toLocaleString()}
                      </span>
                      <div
                        style={{ height: `${totalPct}%` }}
                        className="flex w-full max-w-12 flex-col justify-end overflow-hidden rounded-t-md shadow-[0_3px_8px_-2px_rgba(15,23,42,0.18)] transition-transform duration-200 group-hover:scale-[1.04]"
                        title={`พ.ศ. ${item.year_be}: วารสาร ${item.journal} เรื่อง, ประชุมวิชาการ ${item.proceeding} เรื่อง`}
                      >
                        {item.proceeding > 0 && (
                          <div
                            style={{
                              height: `${procRatio}%`,
                              background: "linear-gradient(180deg, #FBBF24 0%, #D97706 100%)",
                            }}
                            className="w-full"
                          />
                        )}
                        {item.journal > 0 && (
                          <div
                            style={{
                              height: `${journalRatio}%`,
                              background: "linear-gradient(180deg, #F97316 0%, #C2410C 100%)",
                            }}
                            className="w-full"
                          />
                        )}
                      </div>
                      <span className="mt-2 text-xs font-medium text-gray-600 tabular-nums">
                        {item.year_be}
                      </span>
                      <span className="text-[10px] text-gray-400 tabular-nums">
                        ({item.journal}/{item.proceeding})
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Donut Chart: Quartile Distribution */}
          <section className="surface-card lg:col-span-5 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-heading text-base font-bold text-gray-900">
                สัดส่วนระดับคุณภาพวารสาร (Quartile)
              </h2>
              <p className="text-xs text-gray-500">
                จำนวนและร้อยละของผลงานตีพิมพ์จำแนกตาม Quartile Q1–Q4
              </p>
            </div>

            {loading ? (
              <div className="h-44 rounded bg-gray-50 animate-pulse" />
            ) : (
              <DonutChart
                segments={quartileSegments}
                centerValue={(ov?.total_publications ?? 0).toLocaleString()}
                centerLabel="บทความทั้งหมด"
              />
            )}
          </section>
        </div>

        {/* 3. ROW 2 CHARTS: PROJECTS & BUDGET BY YEAR + PROJECT STATUS DONUT */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Projects & Budget by Year */}
          <section className="surface-card lg:col-span-7 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-heading text-base font-bold text-gray-900">
                  โครงการทุนวิจัยและงบประมาณสนับสนุนรายปีงบประมาณ
                </h2>
                <p className="text-xs text-gray-500">
                  แสดงสถิติย้อนหลัง 10 ปีงบประมาณ (พ.ศ. {projsByYear[0]?.year_be ?? "—"}–
                  {projsByYear[projsByYear.length - 1]?.year_be ?? "—"})
                </p>
              </div>

              <div className="surface-recessed inline-flex rounded-lg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setProjectChartMode("count")}
                  className={`rounded px-3 py-1 font-medium transition ${
                    projectChartMode === "count"
                      ? "bg-white text-[#C2410C] shadow-2xs font-semibold"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  จำนวนโครงการ
                </button>
                <button
                  type="button"
                  onClick={() => setProjectChartMode("budget")}
                  className={`rounded px-3 py-1 font-medium transition ${
                    projectChartMode === "budget"
                      ? "bg-white text-[#15803D] shadow-2xs font-semibold"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  งบประมาณ (ล้านบาท)
                </button>
              </div>
            </div>

            {loading ? (
              <div className="h-56 rounded bg-gray-50 animate-pulse" />
            ) : projsByYear.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-gray-400">
                ยังไม่มีข้อมูลโครงการรายปี
              </div>
            ) : (
              <div
                className="flex h-60 items-end justify-between gap-2 border-b border-gray-200 px-1 pt-6 pb-2"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(to top, transparent 0, transparent 47px, rgba(226, 230, 236, 0.55) 47px, rgba(226, 230, 236, 0.55) 48px)",
                }}
              >
                {projsByYear.map((item) => {
                  const pct =
                    projectChartMode === "count"
                      ? Math.max(4, (item.total_count / maxProjCount) * 100)
                      : Math.max(4, (item.total_budget / maxProjBudget) * 100);
                  const extRatio =
                    item.total_count > 0 ? (item.external_count / item.total_count) * 100 : 0;
                  const intRatio =
                    item.total_count > 0 ? (item.internal_count / item.total_count) * 100 : 0;

                  return (
                    <div
                      key={item.year_ce}
                      className="group flex h-full flex-1 flex-col items-center justify-end"
                    >
                      <span className="mb-1 text-[11px] font-semibold text-gray-700 tabular-nums">
                        {projectChartMode === "count"
                          ? item.total_count
                          : (item.total_budget / 1_000_000).toFixed(1)}
                      </span>
                      <div
                        style={{ height: `${pct}%` }}
                        className="flex w-full max-w-10 flex-col justify-end overflow-hidden rounded-t-md shadow-[0_3px_8px_-2px_rgba(15,23,42,0.18)] transition-transform duration-200 group-hover:scale-[1.04]"
                        title={`ปี ${item.year_be}: ภายใน ${item.internal_count} ทุน, ภายนอก ${item.external_count} ทุน, งบรวม ${formatMillions(item.total_budget)}`}
                      >
                        {projectChartMode === "count" ? (
                          <>
                            {item.external_count > 0 && (
                              <div
                                style={{
                                  height: `${extRatio}%`,
                                  background: "linear-gradient(180deg, #22C55E 0%, #15803D 100%)",
                                }}
                                className="w-full"
                              />
                            )}
                            {item.internal_count > 0 && (
                              <div
                                style={{
                                  height: `${intRatio}%`,
                                  background: "linear-gradient(180deg, #F59E0B 0%, #B45309 100%)",
                                }}
                                className="w-full"
                              />
                            )}
                          </>
                        ) : (
                          <div
                            style={{
                              background: "linear-gradient(180deg, #22C55E 0%, #15803D 100%)",
                            }}
                            className="h-full w-full"
                          />
                        )}
                      </div>
                      <span className="mt-2 text-[11px] font-medium text-gray-600 tabular-nums">
                        {String(item.year_be).slice(-2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-gray-500">
              {projectChartMode === "count" ? (
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#D97706]" />
                    ทุนวิจัยภายใน
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#15803D]" />
                    ทุนวิจัยภายนอก
                  </span>
                </div>
              ) : (
                <span>หน่วย: ล้านบาท (รวมทุนวิจัยภายในและภายนอก)</span>
              )}
              <span>แกน X: ปีงบประมาณ พ.ศ. (2 หลักท้าย)</span>
            </div>
          </section>

          {/* Donut Chart: Project Status */}
          <section className="surface-card lg:col-span-5 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="font-heading text-base font-bold text-gray-900">
                สถานะโครงการทุนวิจัยทั้งหมด
              </h2>
              <p className="text-xs text-gray-500">
                แยกสถานะปิดทุนจริงออกจากวันสิ้นสุดสัญญาอย่างชัดเจน
              </p>
            </div>

            {loading ? (
              <div className="h-44 rounded bg-gray-50 animate-pulse" />
            ) : (
              <DonutChart
                segments={statusSegments}
                centerValue={(ov?.total_projects ?? 0).toLocaleString()}
                centerLabel="โครงการทั้งหมด"
              />
            )}

            <p className="rounded-md bg-gray-50 p-3 text-[11px] text-gray-600 leading-relaxed">
              หมายเหตุ: วันที่ <strong>“สิ้นสุดสัญญา”</strong> คือวันครบกำหนดระยะเวลาตามสัญญา ไม่ใช่การ{" "}
              <strong>“ปิดทุน”</strong> โครงการจะนับว่าปิดทุนแล้วเมื่อมีการยืนยันปิดทุนในทะเบียนเท่านั้น
            </p>
          </section>
        </div>

        {/* 4. ROW 3: PUBLICATIONS BY DEPARTMENT + TOP SDGS + TOP RESEARCHERS */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Publications by Department */}
          <section className="surface-card lg:col-span-6 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#C2410C]" />
                  <span>ผลงานตีพิมพ์แยกตามภาควิชา (Top 10)</span>
                </h2>
                <p className="text-xs text-gray-500">คลิกชื่อภาควิชาเพื่อไปดูรายการบทความ</p>
              </div>
              <Link href="/records" className="text-xs font-medium text-[#C2410C] hover:underline">
                ดูทั้งหมด →
              </Link>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-7 rounded bg-gray-50 animate-pulse" />
                ))}
              </div>
            ) : depts.length === 0 ? (
              <p className="py-8 text-center text-xs text-gray-400">ยังไม่มีข้อมูลภาควิชา</p>
            ) : (
              <div className="space-y-3">
                {depts.map((dept) => {
                  const pct = Math.max(3, (dept.count / maxDeptCount) * 100);
                  return (
                    <div key={dept.department} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-gray-800 truncate pr-3">
                          {dept.department}
                        </span>
                        <span className="font-semibold text-gray-900 tabular-nums shrink-0">
                          {dept.count.toLocaleString()} เรื่อง
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full rounded-full bg-[#EA580C]"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Top SDGs & Top Researchers Stacked */}
          <div className="lg:col-span-6 space-y-6">
            {/* Top Researchers */}
            <section className="surface-card rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#15803D]" />
                  <span>คณาจารย์ที่มีผลงานตีพิมพ์สูงสุด</span>
                </h2>
                <Link
                  href="/researchers"
                  className="text-xs font-medium text-[#C2410C] hover:underline"
                >
                  ทำเนียบนักวิจัย →
                </Link>
              </div>

              {loading ? (
                <div className="space-y-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-9 rounded bg-gray-50 animate-pulse" />
                  ))}
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {(data?.top_researchers ?? []).map((r, idx) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[11px] font-bold text-gray-700 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-gray-900 truncate">{r.name}</div>
                          <div className="text-[11px] text-gray-500 truncate">{r.department}</div>
                        </div>
                      </div>
                      <span className="rounded bg-orange-50 px-2.5 py-1 text-xs font-semibold text-[#C2410C] tabular-nums shrink-0">
                        {r.publication_count} เรื่อง
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Top SDGs */}
            {sdgs.length > 0 && (
              <section className="surface-card rounded-xl p-6 space-y-4">
                <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#15803D]" />
                  <span>เป้าหมายการพัฒนาที่ยั่งยืน (Top SDG Goals)</span>
                </h2>
                <div className="space-y-2.5">
                  {sdgs.map((sdg) => {
                    const pct = Math.max(4, (sdg.count / maxSdgCount) * 100);
                    return (
                      <div key={sdg.code} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-gray-700 truncate">
                            <strong className="font-semibold text-[#15803D]">{sdg.code}</strong>{" "}
                            {sdg.description_th}
                          </span>
                          <span className="font-semibold text-gray-900 tabular-nums shrink-0">
                            {sdg.count}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                          <div
                            style={{ width: `${pct}%` }}
                            className="h-full rounded-full bg-[#15803D]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
