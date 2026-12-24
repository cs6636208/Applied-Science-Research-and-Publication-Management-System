"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronRight,
  Download,
  Factory,
  FileSpreadsheet,
  Filter,
  FolderKanban,
  Globe2,
  GraduationCap,
  Layers,
  LayoutDashboard,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { apiUrl } from "@/lib/api";
import { getCached, setCached } from "@/lib/dataCache";
import { useRealtimeRefresh } from "../components/RealtimeProvider";
import {
  CircularGauge,
  DonutSegment,
  GrantsDualChart,
  InteractiveDonutChart,
  ProjYearPoint,
  PubsComboTrendChart,
  PubYearPoint,
} from "./components/BiCharts";
import AiAssistantDrawer from "./components/AiAssistantDrawer";

type InternalProgramStat = {
  key: string;
  label: string;
  count: number;
  budget: number;
  closed_count: number;
  extended_count: number;
  overdue_count: number;
};

type ExternalCategoryStat = {
  key: string;
  label: string;
  count: number;
  budget: number;
};

type HighlightedExtendedProject = {
  id: number;
  project_code?: string | null;
  title_th: string;
  fiscal_year?: number | null;
  department_name?: string | null;
  status?: string | null;
  has_extension?: boolean;
  extended_end_date_th?: string | null;
  deadline_alert_text?: string | null;
  is_overdue?: boolean;
};

type DepartmentMatrixRow = {
  department: string;
  code: string;
  researcher_count: number;
  publication_count: number;
  journal_count: number;
  proceeding_count: number;
  q1_count: number;
  q1_rate: number;
  avg_percentile: number | null;
  project_count: number;
  total_budget: number;
  closed_project_count: number;
  overdue_project_count: number;
  pubs_per_researcher: number;
};

type TopJournalRow = {
  id: number;
  journal_name: string;
  issn?: string | null;
  pub_count: number;
  q1_count: number;
  top_quartile: string;
  avg_percentile: number | null;
};

type TopResearcherRow = {
  id: number;
  name: string;
  department: string;
  publication_count: number;
  q1_count: number;
  q2_count: number;
  avg_percentile: number | null;
};

type AnalyticsResponse = {
  filters: {
    year: number | string;
    department: string;
    available_years: number[];
    available_departments: string[];
  };
  overview: {
    total_publications: number;
    journal_count: number;
    proceeding_count: number;
    q1_count: number;
    q1_rate: number;
    q2_count: number;
    q1_q2_count: number;
    q1_q2_rate: number;
    avg_percentile: number | null;
    international_collab_count: number;
    international_collab_rate: number;
    student_graduation_count: number;
    student_graduation_rate: number;
    total_projects: number;
    internal_projects: number;
    external_projects: number;
    closed_projects: number;
    closure_rate_pct: number;
    total_budget: number;
    internal_budget: number;
    external_budget: number;
    avg_budget_per_project: number;
    total_researchers: number;
    internal_researchers: number;
    external_researchers: number;
    department_count: number;
    journal_venue_count: number;
    publisher_count: number;
    overdue_projects: number;
    extended_projects: number;
    yoy_pub_growth?: {
      growth_pct: number | null;
      latest_year_be: number | null;
      prev_year_be: number | null;
      latest_count: number;
      prev_count: number;
    };
  };
  data_txt?: {
    internal_programs: InternalProgramStat[];
    external_categories: ExternalCategoryStat[];
    sci_applied_tracking: {
      total: number;
      total_budget: number;
      closed_count: number;
      extended_count: number;
      overdue_count: number;
      ongoing_count: number;
      highlighted_extended: HighlightedExtendedProject[];
    };
    paper_scopus: {
      total: number;
      scopus_indexed: number;
      journal_total: number;
      article_count: number;
      journal_other_count: number;
      proceeding_total: number;
      conference_paper_count: number;
      book_chapter_count: number;
    };
    publishers: {
      total: number;
      domestic_count: number;
      international_count: number;
    };
  };
  department_matrix: DepartmentMatrixRow[];
  top_journals: TopJournalRow[];
  publications_by_year: PubYearPoint[];
  quartile_distribution: { quartile: string; count: number }[];
  publications_by_department: { department: string; count: number }[];
  projects_by_year: ProjYearPoint[];
  project_status_breakdown: { status_group: string; count: number }[];
  top_sdgs: { code: string; description_th: string; count: number }[];
  top_researchers: TopResearcherRow[];
};

type KpiStats = {
  fiscal_year: string | number;
  targets: { scopus: number; international: number; industry: number };
  scopus: {
    current: number;
    target: number;
    percent: number;
    article_count: number;
    proceeding_count: number;
  };
  international: { current: number; target: number; percent: number };
  industry: { current: number; target: number; percent: number };
  available_years: number[];
};

type KpiReportRow = {
  id: number;
  owner_name?: string;
  title?: string;
  journal_name?: string;
  issue_number?: string;
  volume?: string;
  page_range?: string;
  pub_type?: string;
  inter_authors?: string;
  inter_affiliation?: string;
  publisher?: string;
  industry_org?: string;
};

type DashboardTab = "OVERVIEW" | "GRANTS" | "PUBLICATIONS" | "PLAN_KPI";
type DeptSortKey =
  | "publication_count"
  | "q1_count"
  | "q1_rate"
  | "project_count"
  | "total_budget"
  | "pubs_per_researcher";

function formatMillions(amount: number): string {
  if (!amount) return "0 บาท";
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(2)} ล้านบาท`;
  }
  return `${Math.round(amount).toLocaleString("th-TH")} บาท`;
}

function formatBaht(amount: number): string {
  if (!amount) return "0 บาท";
  return `${Math.round(amount).toLocaleString("th-TH")} บาท`;
}

function getQuartileChipClass(q: string) {
  switch (q?.toUpperCase()) {
    case "Q1":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "Q2":
      return "bg-[#F1F3FE] text-[#5668CD] border-[#D5DCFB]";
    case "Q3":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "Q4":
      return "bg-red-50 text-red-800 border-red-200";
    default:
      return "bg-gray-100 text-gray-600 border-gray-200";
  }
}

export default function DashboardPage() {
  // Global BI Dashboard Filters & Perspective Tab
  const [activeTab, setActiveTab] = useState<DashboardTab>("OVERVIEW");
  const [filterYear, setFilterYear] = useState<string>("ALL");
  const [filterDepartment, setFilterDepartment] = useState<string>("ALL");
  const [deptSortKey, setDeptSortKey] = useState<DeptSortKey>("publication_count");

  const [data, setData] = useState<AnalyticsResponse | null>(() =>
    getCached<AnalyticsResponse>("dashboard:ALL:ALL")
  );
  const [loading, setLoading] = useState(() => !getCached<AnalyticsResponse>("dashboard:ALL:ALL"));
  const [offline, setOffline] = useState(false);
  const [projectChartMode, setProjectChartMode] = useState<"count" | "budget">("count");

  // DATA.txt Pillar 3: Plan KPI Report state
  const [aiOpen, setAiOpen] = useState(false);
  const [kpiYear, setKpiYear] = useState<string>("2569");
  const [kpiStats, setKpiStats] = useState<KpiStats | null>(() => getCached<KpiStats>("kpi:2569"));
  const [activePlanTab, setActivePlanTab] = useState<"scopus" | "international" | "industry">(
    "scopus"
  );
  const [planSearch, setPlanSearch] = useState("");
  const [planRows, setPlanRows] = useState<KpiReportRow[]>([]);
  const [planTotal, setPlanTotal] = useState(0);
  const [planLoading, setPlanLoading] = useState(false);

  const fetchAnalytics = async (
    silent = false,
    yearVal = filterYear,
    deptVal = filterDepartment,
    retriesLeft = 1
  ) => {
    const cacheKey = `dashboard:${yearVal}:${deptVal}`;
    const cached = getCached<AnalyticsResponse>(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
      setOffline(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const params = new URLSearchParams();
      if (yearVal && yearVal !== "ALL") params.set("year", yearVal);
      if (deptVal && deptVal !== "ALL") params.set("department", deptVal);
      const qs = params.toString();
      const res = await fetch(apiUrl(`/api/dashboard/analytics${qs ? `?${qs}` : ""}`));
      if (res.ok) {
        const json: AnalyticsResponse = await res.json();
        setData(json);
        setCached(cacheKey, json);
        setOffline(false);
      } else {
        setOffline(true);
      }
    } catch {
      if (retriesLeft > 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        await fetchAnalytics(true, yearVal, deptVal, retriesLeft - 1);
        return;
      }
      console.warn("Backend API (/api/dashboard/analytics) is unreachable.");
      setOffline(true);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchKpiStats = async (year: string, retriesLeft = 1) => {
    const cached = getCached<KpiStats>(`kpi:${year}`);
    if (cached) setKpiStats(cached);
    try {
      const res = await fetch(apiUrl(`/api/kpi/stats?year=${encodeURIComponent(year)}`));
      if (res.ok) {
        const json: KpiStats = await res.json();
        setKpiStats(json);
        setCached(`kpi:${year}`, json);
      }
    } catch {
      if (retriesLeft > 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        await fetchKpiStats(year, retriesLeft - 1);
        return;
      }
      console.warn("Unable to load KPI stats for dashboard.");
    }
  };

  const fetchPlanReportRows = async (
    tab: "scopus" | "international" | "industry",
    year: string,
    q: string,
    silent = false
  ) => {
    if (!silent) setPlanLoading(true);
    try {
      const params = new URLSearchParams({
        type: tab,
        year,
        limit: "12",
        offset: "0",
      });
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(apiUrl(`/api/kpi/report?${params.toString()}`));
      if (res.ok) {
        const json = await res.json();
        setPlanRows(json.data || []);
        setPlanTotal(json.total || 0);
      } else if (!silent) {
        setPlanRows([]);
        setPlanTotal(0);
      }
    } catch {
      if (!silent) {
        setPlanRows([]);
        setPlanTotal(0);
      }
    } finally {
      if (!silent) setPlanLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAnalytics(false, filterYear, filterDepartment);
      if (filterYear !== "ALL") {
        setKpiYear(filterYear);
      }
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterYear, filterDepartment]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchKpiStats(kpiYear);
    }, 0);
    return () => clearTimeout(timer);
  }, [kpiYear]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchPlanReportRows(activePlanTab, kpiYear, planSearch);
    }, 200);
    return () => clearTimeout(timer);
  }, [activePlanTab, kpiYear, planSearch]);

  useRealtimeRefresh(
    ["publications", "projects", "researchers", "kpi", "import", "database"],
    () => {
      fetchAnalytics(true, filterYear, filterDepartment);
      fetchKpiStats(kpiYear);
      fetchPlanReportRows(activePlanTab, kpiYear, planSearch, true);
    }
  );

  const ov = data?.overview;
  const dt = data?.data_txt;
  const availableYears = data?.filters?.available_years ?? [2569, 2568, 2567, 2566, 2565];
  const availableDepartments = data?.filters?.available_departments ?? [];
  const hasActiveFilter = filterYear !== "ALL" || filterDepartment !== "ALL";

  const pubsByYear = data?.publications_by_year ?? [];
  const projsByYear = data?.projects_by_year ?? [];
  const topJournals = data?.top_journals ?? [];
  const topResearchers = data?.top_researchers ?? [];
  const sdgs = data?.top_sdgs ?? [];
  const maxSdgCount = Math.max(1, ...sdgs.map((s) => s.count));

  const internalPrograms = dt?.internal_programs ?? [];
  const maxInternalCount = Math.max(1, ...internalPrograms.map((p) => p.count));
  const externalCategories = dt?.external_categories ?? [];
  const sciTracking = dt?.sci_applied_tracking;
  const paperScopus = dt?.paper_scopus;
  const publishersInfo = dt?.publishers;

  const sortedDepartmentMatrix = useMemo(() => {
    const list = [...(data?.department_matrix ?? [])];
    list.sort((a, b) => (b[deptSortKey] ?? 0) - (a[deptSortKey] ?? 0));
    return list;
  }, [data?.department_matrix, deptSortKey]);

  const maxDeptPub = Math.max(1, ...sortedDepartmentMatrix.map((d) => d.publication_count));
  const maxDeptBudget = Math.max(1, ...sortedDepartmentMatrix.map((d) => d.total_budget));

  const quartileColors: Record<string, string> = {
    Q1: "#15803D",
    Q2: "#7F91EE",
    Q3: "#E5B567",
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
    ขอขยายเวลา: "#991B1B",
    เลยกำหนดปิดทุน: "#DC2626",
    "ยังไม่ปิดทุน / ขอขยายเวลา": "#DC2626",
    อยู่ระหว่างดำเนินโครงการ: "#5EC4B2",
    ไม่ระบุสถานะในเอกสาร: "#9CA3AF",
  };

  const statusSegments: DonutSegment[] = (data?.project_status_breakdown ?? []).map((s) => ({
    label: s.status_group,
    value: s.count,
    color: statusColors[s.status_group] || "#6B7280",
  }));

  const paperSubtypeSegments: DonutSegment[] = paperScopus
    ? [
        { label: "Article (วารสาร)", value: paperScopus.article_count, color: "#7F91EE" },
        {
          label: "Conference Paper (ประชุมวิชาการ)",
          value: paperScopus.conference_paper_count,
          color: "#49AD9B",
        },
        {
          label: "Book Chapter (บทในหนังสือ)",
          value: paperScopus.book_chapter_count,
          color: "#15803D",
        },
        ...(paperScopus.journal_other_count > 0
          ? [
              {
                label: "Review / อื่นๆ (วารสาร)",
                value: paperScopus.journal_other_count,
                color: "#64748B",
              },
            ]
          : []),
      ]
    : [];

  const handleToggleYearFromChart = (yearBe: string) => {
    setFilterYear((prev) => (prev === yearBe ? "ALL" : yearBe));
  };

  const handleToggleDepartmentFromMatrix = (deptName: string) => {
    setFilterDepartment((prev) => (prev === deptName ? "ALL" : deptName));
  };

  const yoy = ov?.yoy_pub_growth;

  return (
    <main className="flex-1 bg-transparent text-gray-900">
      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 space-y-6">
        {/* ================================================================= */}
        {/* EXECUTIVE BI HEADER & GLOBAL INTERACTIVE FILTER BAR               */}
        {/* ================================================================= */}
        <section className="page-header-institutional rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-1">
              <nav className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
                <Link href="/" className="hover:text-[#5668CD]">
                  หน้าแรก
                </Link>
                <span>/</span>
                <span className="font-semibold text-gray-800">แดชบอร์ดภาพรวมสถิติงานวิจัย</span>
              </nav>

              <h1 className="font-heading text-2xl font-bold text-gray-900 tracking-tight">
                แดชบอร์ดสรุปข้อมูลสถิติงานวิจัยและงบประมาณ
              </h1>
              <p className="text-xs sm:text-sm text-gray-500">
                สรุปสถิติผลงานตีพิมพ์ โครงการทุนวิจัย งบประมาณ และตัวชี้วัดตามแผนปฏิบัติการ คณะวิทยาศาสตร์ประยุกต์ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ
              </p>
            </div>

            {/* Global Filter Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs">
                <Filter className="h-3.5 w-3.5 text-[#5668CD]" />
                <select
                  aria-label="กรองตามปีงบประมาณ"
                  value={filterYear}
                  onChange={(e) => setFilterYear(e.target.value)}
                  className="bg-transparent font-semibold text-gray-800 focus:outline-none cursor-pointer"
                >
                  <option value="ALL">ปีงบประมาณ: รวมทุกปี</option>
                  {availableYears.map((y) => (
                    <option key={y} value={String(y)}>
                      ปี พ.ศ. {y} (ค.ศ. {y - 543})
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs">
                <Building2 className="h-3.5 w-3.5 text-[#49AD9B]" />
                <select
                  aria-label="กรองตามหน่วยงาน / ภาควิชา"
                  value={filterDepartment}
                  onChange={(e) => setFilterDepartment(e.target.value)}
                  className="max-w-[230px] truncate bg-transparent font-semibold text-gray-800 focus:outline-none cursor-pointer"
                >
                  <option value="ALL">หน่วยงาน / ภาควิชา: ทั้งคณะ (8 แห่ง)</option>
                  {availableDepartments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterYear("ALL");
                    setFilterDepartment("ALL");
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D5DCFB] bg-[#F1F3FE] px-2.5 py-1.5 text-xs font-semibold text-[#5668CD] hover:bg-[#E6EAFE] transition"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>ล้างตัวกรอง</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  fetchAnalytics(false, filterYear, filterDepartment);
                  fetchKpiStats(kpiYear);
                  fetchPlanReportRows(activePlanTab, kpiYear, planSearch);
                }}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>รีเฟรช</span>
              </button>

              <button
                type="button"
                onClick={() => setAiOpen(true)}
                className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C6F3EA]" />
                <span>ผู้ช่วย AI</span>
              </button>
            </div>
          </div>

          {/* Active Scope Banner when filtered */}
          {hasActiveFilter && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D5DCFB] bg-[#F1F3FE]/80 px-3.5 py-2 text-xs text-[#283585]">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-[#5668CD]" />
                <span>กำลังแสดงสถิติเฉพาะ:</span>
                {filterYear !== "ALL" && (
                  <span className="rounded bg-white px-2 py-0.5 font-bold text-[#5668CD] border border-[#D5DCFB]">
                    ปีงบประมาณ พ.ศ. {filterYear}
                  </span>
                )}
                {filterDepartment !== "ALL" && (
                  <span className="rounded bg-white px-2 py-0.5 font-bold text-gray-900 border border-[#D5DCFB]">
                    {filterDepartment}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-[#3D4EB3]">
                คลิกแท่งกราฟปีหรือแถวภาควิชาซ้ำเพื่อสลับ/ยกเลิกตัวกรองได้ทันที
              </span>
            </div>
          )}

          {/* Dashboard Perspective Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-3">
            {(
              [
                { id: "OVERVIEW", label: "ภาพรวมสถิติงานวิจัย", icon: LayoutDashboard },
                { id: "GRANTS", label: "ทุนวิจัยและติดตามสัญญา (หมวด 1)", icon: FolderKanban },
                { id: "PUBLICATIONS", label: "ผลงานตีพิมพ์ Paper_Scopus (หมวด 2)", icon: BookOpen },
                { id: "PLAN_KPI", label: "ตัวชี้วัดนำส่งงานแผน KPI 3.1–3.3 (หมวด 3)", icon: Target },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    isActive
                      ? "bg-[#5668CD] text-white shadow-sm"
                      : "bg-gray-50 text-gray-600 hover:bg-gray-100 hover:text-gray-900 border border-gray-200/80"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {offline && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                ไม่สามารถเชื่อมต่อระบบฐานข้อมูลได้ในขณะนี้ กรุณาตรวจสอบการทำงานของเซิร์ฟเวอร์บริการข้อมูล
              </span>
            </div>
            <button
              type="button"
              onClick={() => fetchAnalytics(false, filterYear, filterDepartment)}
              className="rounded-md bg-amber-700 px-3 py-1 font-semibold text-white hover:bg-amber-800"
            >
              โหลดข้อมูลใหม่
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* 6 EXECUTIVE STATISTICAL KPI CARDS (ALWAYS VISIBLE)                */}
        {/* ================================================================= */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {/* KPI 1: Total Publications */}
          <div className="surface-card-hover rounded-xl border-t-[3px] border-t-[#7F91EE] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500">
              <span>ผลงานตีพิมพ์รวม</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F1F3FE] border border-[#E6E9F4]">
                <BookOpen className="h-3.5 w-3.5 text-[#7F91EE]" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : (ov?.total_publications ?? 0).toLocaleString()}
              </span>
              {yoy && yoy.growth_pct !== null && (
                <span
                  title={`เทียบปี พ.ศ. ${yoy.latest_year_be} (${yoy.latest_count}) กับ พ.ศ. ${yoy.prev_year_be} (${yoy.prev_count})`}
                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    yoy.growth_pct >= 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {yoy.growth_pct >= 0 ? (
                    <ArrowUpRight className="h-3 w-3" />
                  ) : (
                    <ArrowDownRight className="h-3 w-3" />
                  )}
                  {Math.abs(yoy.growth_pct)}%
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-gray-500 tabular-nums">
              <span>วารสาร {(ov?.journal_count ?? 0).toLocaleString()}</span>
              <span>ประชุม {(ov?.proceeding_count ?? 0).toLocaleString()}</span>
            </div>
          </div>

          {/* KPI 2: Q1 & Quality Percentile */}
          <div className="surface-card-hover rounded-xl border-t-[3px] border-t-[#15803D] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500">
              <span>คุณภาพ Q1 / Percentile</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-100">
                <Award className="h-3.5 w-3.5 text-[#15803D]" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : (ov?.q1_count ?? 0).toLocaleString()}
              </span>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#15803D] tabular-nums">
                Q1 {ov?.q1_rate ?? 0}%
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-gray-500 tabular-nums">
              <span>Q1+Q2 {ov?.q1_q2_rate ?? 0}%</span>
              <span>เฉลี่ย P{ov?.avg_percentile ?? "—"}</span>
            </div>
          </div>

          {/* KPI 3: International Collaboration */}
          <div className="surface-card-hover rounded-xl border-t-[3px] border-t-[#0284C7] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500">
              <span>ร่วมมือต่างชาติ</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 border border-sky-100">
                <Globe2 className="h-3.5 w-3.5 text-sky-700" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : (ov?.international_collab_count ?? 0).toLocaleString()}
              </span>
              <span className="text-[11px] font-bold text-sky-700 tabular-nums">
                ({ov?.international_collab_rate ?? 0}%)
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-gray-500 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <GraduationCap className="h-3 w-3 text-gray-400" />
                บัณฑิตศึกษา {ov?.student_graduation_count ?? 0}
              </span>
              <span>วารสาร {ov?.journal_venue_count ?? 0}</span>
            </div>
          </div>

          {/* KPI 4: Research Projects */}
          <div className="surface-card-hover rounded-xl border-t-[3px] border-t-[#5EC4B2] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500">
              <span>โครงการทุนวิจัย</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EFFAF8] border border-[#BDE9E1]">
                <FolderKanban className="h-3.5 w-3.5 text-[#49AD9B]" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : (ov?.total_projects ?? 0).toLocaleString()}
              </span>
              <span className="text-[11px] text-gray-500">โครงการ</span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] tabular-nums">
              <span className="text-gray-500">
                ใน {ov?.internal_projects ?? 0} / นอก {ov?.external_projects ?? 0}
              </span>
              {(ov?.overdue_projects ?? 0) > 0 && (
                <span className="font-bold text-[#991B1B]">เลยกำหนด {ov?.overdue_projects}</span>
              )}
            </div>
          </div>

          {/* KPI 5: Total Research Budget */}
          <div className="surface-card-hover rounded-xl border-t-[3px] border-t-[#15803D] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500">
              <span>งบประมาณวิจัยรวม</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-100">
                <Wallet className="h-3.5 w-3.5 text-[#15803D]" />
              </span>
            </div>
            <div className="mt-2 font-heading text-xl font-bold text-gray-900 tabular-nums truncate">
              {loading ? "—" : formatMillions(ov?.total_budget ?? 0)}
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-gray-500 tabular-nums">
              <span>เฉลี่ย/โครงการ</span>
              <span className="font-semibold text-gray-800">
                {formatBaht(ov?.avg_budget_per_project ?? 0)}
              </span>
            </div>
          </div>

          {/* KPI 6: Closure Rate & Faculty Capacity */}
          <div className="surface-card-hover rounded-xl border-t-[3px] border-t-[#B91C1C] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500">
              <span>อัตราปิดทุน / บุคลากร</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 border border-red-100">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#5668CD]" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : `${ov?.closure_rate_pct ?? 0}%`}
              </span>
              <span className="text-[11px] text-gray-500 tabular-nums">
                ({ov?.closed_projects ?? 0} ปิดแล้ว)
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-gray-500 tabular-nums">
              <span>บุคลากร {ov?.internal_researchers ?? 0} ท่าน</span>
              <span>{ov?.department_count ?? 8} ภาควิชา</span>
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* TAB 1: EXECUTIVE BI OVERVIEW (CHARTS + SCORECARDS + LEADERBOARDS) */}
        {/* ================================================================= */}
        {activeTab === "OVERVIEW" && (
          <div className="space-y-6">
            {/* ROW 1: Publications Combo Trend Chart (7 cols) + Quartile Quality Breakdown (5 cols) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="surface-card lg:col-span-7 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="section-accent-bar">
                    <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-[#7F91EE]" />
                      <span>แนวโน้มผลงานตีพิมพ์รายปี & เส้นคุณภาพระดับ Q1</span>
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      เปรียบเทียบสัดส่วนบทความวารสาร (Journal) vs ประชุมวิชาการ (Proceeding) พร้อมเส้นแนวโน้มบทความ Q1
                    </p>
                  </div>
                  <Link
                    href="/records"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#5668CD] hover:underline"
                  >
                    <span>ดูทั้งหมด</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {loading ? (
                  <div className="h-64 rounded-xl bg-gray-50 animate-pulse" />
                ) : (
                  <PubsComboTrendChart
                    data={pubsByYear}
                    selectedYearBe={filterYear !== "ALL" ? filterYear : undefined}
                    onSelectYear={handleToggleYearFromChart}
                  />
                )}
              </section>

              <section className="surface-card lg:col-span-5 rounded-2xl p-6 space-y-5 flex flex-col justify-between">
                <div className="section-accent-bar">
                  <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                    <Award className="h-4 w-4 text-[#15803D]" />
                    <span>ดัชนีคุณภาพวารสาร (Quartile Q1–Q4)</span>
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    การกระจายระดับควอไทล์และค่าเฉลี่ย Percentile ของผลงานตีพิมพ์
                  </p>
                </div>

                {loading ? (
                  <div className="h-44 rounded-xl bg-gray-50 animate-pulse" />
                ) : (
                  <InteractiveDonutChart
                    segments={quartileSegments}
                    centerValue={(ov?.total_publications ?? 0).toLocaleString()}
                    centerLabel="ผลงานทั้งหมด"
                  />
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
                  <CircularGauge
                    percent={ov?.q1_q2_rate ?? 0}
                    valueLabel={`${ov?.q1_q2_rate ?? 0}%`}
                    label="สัดส่วน Q1 + Q2"
                    sublabel={`${(ov?.q1_q2_count ?? 0).toLocaleString()} บทความระดับสูง`}
                    color="#15803D"
                  />
                  <CircularGauge
                    percent={ov?.avg_percentile ?? 0}
                    valueLabel={ov?.avg_percentile ? `P${ov.avg_percentile}` : "—"}
                    label="ค่าเฉลี่ย Percentile"
                    sublabel="คุณภาพเฉลี่ยในฐาน Scopus"
                    color="#7F91EE"
                  />
                </div>
              </section>
            </div>

            {/* ROW 2: Grants & Budget Dual Chart (7 cols) + Contract Status & Risk Monitor (5 cols) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="surface-card lg:col-span-7 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="section-accent-bar">
                    <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-[#49AD9B]" />
                      <span>สถิติโครงการทุนวิจัยและงบประมาณรายปีงบประมาณ</span>
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      สลับมุมมองระหว่างจำนวนโครงการ (ภายใน/ภายนอก) และมูลค่างบประมาณสนับสนุน (ล้านบาท)
                    </p>
                  </div>

                  <div className="surface-recessed inline-flex rounded-lg p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setProjectChartMode("count")}
                      className={`rounded-md px-2.5 py-1 font-semibold transition ${
                        projectChartMode === "count"
                          ? "bg-white text-gray-900 shadow-xs"
                          : "text-gray-500 hover:text-gray-800"
                      }`}
                    >
                      จำนวนโครงการ
                    </button>
                    <button
                      type="button"
                      onClick={() => setProjectChartMode("budget")}
                      className={`rounded-md px-2.5 py-1 font-semibold transition ${
                        projectChartMode === "budget"
                          ? "bg-white text-gray-900 shadow-xs"
                          : "text-gray-500 hover:text-gray-800"
                      }`}
                    >
                      งบประมาณ (ลบ.)
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div className="h-60 rounded-xl bg-gray-50 animate-pulse" />
                ) : (
                  <GrantsDualChart
                    data={projsByYear}
                    mode={projectChartMode}
                    selectedYearBe={filterYear !== "ALL" ? filterYear : undefined}
                    onSelectYear={handleToggleYearFromChart}
                  />
                )}
              </section>

              <section className="surface-card lg:col-span-5 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
                <div className="flex items-start justify-between gap-2">
                  <div className="section-accent-bar">
                    <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                      <FolderKanban className="h-4 w-4 text-[#5668CD]" />
                      <span>สถานะสัญญาโครงการและความเสี่ยง</span>
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      คำนวณจากวันที่ปิดทุนและรอบสัญญาปีงบประมาณ (1 ต.ค. – 30 ก.ย.)
                    </p>
                  </div>
                  <Link
                    href="/projects"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#5668CD] hover:underline shrink-0"
                  >
                    <span>ติดตามทุน</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {loading ? (
                  <div className="h-44 rounded-xl bg-gray-50 animate-pulse" />
                ) : (
                  <InteractiveDonutChart
                    segments={statusSegments}
                    centerValue={(ov?.total_projects ?? 0).toLocaleString()}
                    centerLabel="โครงการทั้งหมด"
                  />
                )}

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
                    <div className="text-[10px] font-medium text-emerald-800">ปิดทุนแล้ว</div>
                    <div className="font-heading text-base font-bold text-[#15803D] tabular-nums">
                      {(ov?.closed_projects ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-red-200 bg-red-50/80 p-2.5">
                    <div className="text-[10px] font-medium text-[#991B1B]">ขอขยายเวลา</div>
                    <div className="font-heading text-base font-bold text-[#991B1B] tabular-nums">
                      {(ov?.extended_projects ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-red-200 bg-red-50/80 p-2.5">
                    <div className="text-[10px] font-medium text-[#991B1B]">เลยกำหนด</div>
                    <div className="font-heading text-base font-bold text-[#991B1B] tabular-nums">
                      {(ov?.overdue_projects ?? 0).toLocaleString()}
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* ROW 3: 8-DEPARTMENT STATISTICAL PERFORMANCE MATRIX */}
            <section className="surface-card rounded-2xl p-6 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="section-accent-bar">
                  <h2 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[#5668CD]" />
                    <span>ตารางวิเคราะห์สถิติเปรียบเทียบรายหน่วยงาน / ภาควิชา (8 หน่วยงานทางการ)</span>
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    แสดงครบทั้งจำนวนบุคลากร ผลงานตีพิมพ์ คุณภาพ Q1 โครงการทุน งบประมาณ และค่าผลิตภาพ (ผลงาน/นักวิจัย) — คลิกแถวเพื่อกรองแดชบอร์ดทั้งหน้า
                  </p>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs">
                  <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" />
                  <span className="text-gray-500">เรียงตาม:</span>
                  <select
                    value={deptSortKey}
                    onChange={(e) => setDeptSortKey(e.target.value as DeptSortKey)}
                    className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-800 focus:border-[#5668CD] focus:outline-none"
                  >
                    <option value="publication_count">ผลงานตีพิมพ์รวม</option>
                    <option value="q1_count">จำนวนบทความ Q1</option>
                    <option value="q1_rate">สัดส่วน % Q1</option>
                    <option value="project_count">จำนวนโครงการทุนวิจัย</option>
                    <option value="total_budget">งบประมาณทุนวิจัยรวม</option>
                    <option value="pubs_per_researcher">อัตราผลงานต่อนักวิจัย</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-gray-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-gray-50 text-[11px] font-semibold text-gray-600 border-b border-gray-200">
                    <tr>
                      <th className="px-3.5 py-3">หน่วยงาน / ภาควิชา</th>
                      <th className="px-3 py-3 text-right">นักวิจัย</th>
                      <th className="px-3 py-3 text-right min-w-[140px]">ผลงานตีพิมพ์</th>
                      <th className="px-3 py-3 text-right">วารสาร / ประชุม</th>
                      <th className="px-3 py-3 text-right">บทความ Q1 (% Q1)</th>
                      <th className="px-3 py-3 text-right">ผลงาน/คน</th>
                      <th className="px-3 py-3 text-right">โครงการทุน</th>
                      <th className="px-3.5 py-3 text-right min-w-[145px]">งบประมาณรวม</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {loading ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-gray-400">
                          กำลังประมวลผลตารางสถิติรายภาควิชา...
                        </td>
                      </tr>
                    ) : (
                      sortedDepartmentMatrix.map((row) => {
                        const isSelected = filterDepartment === row.department;
                        const pubBarW = Math.max(
                          3,
                          Math.round((row.publication_count / maxDeptPub) * 100)
                        );
                        const budgetBarW = Math.max(
                          3,
                          Math.round((row.total_budget / maxDeptBudget) * 100)
                        );
                        return (
                          <tr
                            key={row.department}
                            onClick={() => handleToggleDepartmentFromMatrix(row.department)}
                            className={`cursor-pointer transition ${
                              isSelected
                                ? "bg-[#F1F3FE]/95 hover:bg-[#E6EAFE]/75"
                                : "hover:bg-gray-50/90"
                            }`}
                          >
                            <td className="px-3.5 py-3">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex h-6 min-w-[38px] items-center justify-center rounded-md px-1.5 text-[10px] font-bold ${
                                    isSelected
                                      ? "bg-[#5668CD] text-white"
                                      : "bg-[#F1F3FE] text-[#5668CD] border border-[#D5DCFB]"
                                  }`}
                                >
                                  {row.code}
                                </span>
                                <span className="font-semibold text-gray-900">
                                  {row.department.replace(/\s*\([A-Z]+\)$/, "")}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-medium text-gray-700 tabular-nums">
                              {row.researcher_count}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">
                              <div className="font-bold text-gray-900">
                                {row.publication_count.toLocaleString()}
                              </div>
                              <div className="mt-1 ml-auto h-1.5 w-24 rounded-full bg-gray-100 overflow-hidden">
                                <div
                                  style={{ width: `${pubBarW}%` }}
                                  className="h-full rounded-full bg-[#7F91EE]"
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right text-gray-600 tabular-nums">
                              {row.journal_count} / {row.proceeding_count}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">
                              <span className="font-bold text-[#15803D]">{row.q1_count}</span>
                              <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                {row.q1_rate}%
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-gray-800 tabular-nums">
                              {row.pubs_per_researcher.toFixed(2)}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">
                              <span className="font-bold text-gray-900">{row.project_count}</span>
                              {row.overdue_project_count > 0 && (
                                <span className="ml-1 text-[10px] font-semibold text-[#991B1B]">
                                  (เลย {row.overdue_project_count})
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-3 text-right tabular-nums">
                              <div className="font-semibold text-[#15803D]">
                                {formatMillions(row.total_budget)}
                              </div>
                              <div className="mt-1 ml-auto h-1.5 w-24 rounded-full bg-gray-100 overflow-hidden">
                                <div
                                  style={{ width: `${budgetBarW}%` }}
                                  className="h-full rounded-full bg-[#15803D]"
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* ROW 4: 3 STATISTICAL LEADERBOARDS (RESEARCHERS / JOURNALS / SDGs) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Top Researchers */}
              <section className="surface-card lg:col-span-4 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-heading text-sm font-bold text-gray-900 flex items-center gap-1.5">
                      <Users className="h-4 w-4 text-[#5668CD]" />
                      <span>อันดับนักวิจัยผลงานตีพิมพ์สูงสุด</span>
                    </h2>
                    <p className="text-[11px] text-gray-500">บุคลากรภายในคณะวิทยาศาสตร์ประยุกต์</p>
                  </div>
                  <Link
                    href="/researchers"
                    className="text-[11px] font-semibold text-[#5668CD] hover:underline"
                  >
                    ทั้งหมด →
                  </Link>
                </div>

                <div className="divide-y divide-gray-100">
                  {topResearchers.slice(0, 7).map((r, idx) => (
                    <Link
                      key={r.id}
                      href={`/researchers?q=${encodeURIComponent(r.name)}`}
                      className="flex items-center justify-between gap-2 py-2.5 hover:bg-[#F1F3FE]/50 -mx-2 px-2 rounded-lg transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                            idx < 3
                              ? "bg-[#5668CD] text-white"
                              : "bg-gray-100 text-gray-600"
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-gray-900">
                            {r.name}
                          </div>
                          <div className="truncate text-[10px] text-gray-500">{r.department}</div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-bold text-gray-900">
                          {r.publication_count} เรื่อง
                        </div>
                        <div className="text-[10px] font-semibold text-[#15803D]">
                          Q1: {r.q1_count} {r.avg_percentile ? `• P${r.avg_percentile}` : ""}
                        </div>
                      </div>
                    </Link>
                  ))}
                  {!loading && topResearchers.length === 0 && (
                    <p className="py-6 text-center text-xs text-gray-400">
                      ไม่พบข้อมูลนักวิจัยในช่วงที่เลือก
                    </p>
                  )}
                </div>
              </section>

              {/* Top Journals */}
              <section className="surface-card lg:col-span-4 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-heading text-sm font-bold text-gray-900 flex items-center gap-1.5">
                      <BookOpen className="h-4 w-4 text-[#49AD9B]" />
                      <span>วารสารที่ตีพิมพ์มากที่สุด (Top Journals)</span>
                    </h2>
                    <p className="text-[11px] text-gray-500">
                      จำแนกตามจำนวนบทความ ควอไทล์ และ Percentile
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-gray-100">
                  {topJournals.slice(0, 7).map((j, idx) => (
                    <Link
                      key={j.id}
                      href={`/records?q=${encodeURIComponent(j.journal_name)}`}
                      className="flex items-center justify-between gap-2 py-2.5 hover:bg-[#EFFAF8]/60 -mx-2 px-2 rounded-lg transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-gray-900">
                            {j.journal_name}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-gray-500">
                            {j.top_quartile && j.top_quartile !== "-" && (
                              <span
                                className={`rounded border px-1 py-0 text-[9px] font-bold ${getQuartileChipClass(
                                  j.top_quartile
                                )}`}
                              >
                                {j.top_quartile}
                              </span>
                            )}
                            {j.avg_percentile && <span>เฉลี่ย P{j.avg_percentile}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-bold text-gray-900">{j.pub_count} เรื่อง</div>
                        {j.q1_count > 0 && (
                          <div className="text-[10px] font-semibold text-[#15803D]">
                            Q1: {j.q1_count}
                          </div>
                        )}
                      </div>
                    </Link>
                  ))}
                  {!loading && topJournals.length === 0 && (
                    <p className="py-6 text-center text-xs text-gray-400">
                      ไม่พบข้อมูลวารสารในช่วงที่เลือก
                    </p>
                  )}
                </div>
              </section>

              {/* Top SDGs */}
              <section className="surface-card lg:col-span-4 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-heading text-sm font-bold text-gray-900 flex items-center gap-1.5">
                      <Globe2 className="h-4 w-4 text-[#15803D]" />
                      <span>เป้าหมายการพัฒนาที่ยั่งยืน (SDGs)</span>
                    </h2>
                    <p className="text-[11px] text-gray-500">
                      ความสอดคล้องของงานวิจัยกับเป้าหมาย SDGs โลก
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {sdgs.slice(0, 7).map((s) => {
                    const widthPct = Math.max(5, Math.round((s.count / maxSdgCount) * 100));
                    return (
                      <div key={s.code} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-gray-800">
                            <strong className="text-[#15803D] mr-1">{s.code}</strong>
                            {s.description_th}
                          </span>
                          <span className="shrink-0 font-bold text-gray-900 tabular-nums">
                            {s.count.toLocaleString()}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                          <div
                            style={{ width: `${widthPct}%` }}
                            className="h-full rounded-full bg-linear-to-r from-[#15803D] to-[#22C55E]"
                          />
                        </div>
                      </div>
                    );
                  })}
                  {!loading && sdgs.length === 0 && (
                    <p className="py-6 text-center text-xs text-gray-400">
                      ไม่พบข้อมูล SDGs ในช่วงที่เลือก
                    </p>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: DATA.txt หมวด 1 — โครงการทุนวิจัย & ระบบติดตามทุนคณะฯ      */}
        {/* ================================================================= */}
        {activeTab === "GRANTS" && (
          <section className="surface-card rounded-2xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-4">
              <div>
                <span className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                  <Layers className="h-3 w-3" />
                  <span>หมวดที่ 1 • โครงการทุนวิจัย (2 ประเภทหลัก)</span>
                </span>
                <h2 className="mt-1.5 font-heading text-lg font-bold text-gray-900">
                  จำแนกทุนวิจัยภายใน มจพ. (7 ประเภท), ทุนภายนอก (3 ประเภท) และการติดตามทุนคณะฯ
                </h2>
              </div>
              <Link
                href="/projects"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#5668CD] hover:underline"
              >
                <span>เปิดทะเบียนโครงการทุนวิจัย</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* 1.1 Internal Grants (7 types) */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <h3 className="font-semibold text-gray-800">
                    1.1 ทุนวิจัยภายใน มจพ. และคณะวิทยาศาสตร์ประยุกต์ (7 ประเภท)
                  </h3>
                  <span className="font-semibold text-[#15803D] tabular-nums">
                    {formatMillions(ov?.internal_budget ?? 0)}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {internalPrograms.map((prog) => {
                    const widthPct = Math.max(4, (prog.count / maxInternalCount) * 100);
                    return (
                      <Link
                        key={prog.key}
                        href={`/projects?program=${prog.key}`}
                        className="group block rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 hover:border-[#AEB9F2] hover:bg-[#F1F3FE]/40 transition"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-gray-900 group-hover:text-[#5668CD]">
                            {prog.label}
                          </span>
                          <div className="flex items-center gap-3 tabular-nums">
                            <span className="text-[11px] font-medium text-[#15803D]">
                              {prog.budget > 0 ? formatMillions(prog.budget) : "ไม่ระบุงบในไฟล์"}
                            </span>
                            <span className="rounded bg-white border border-gray-200 px-2 py-0.5 font-bold text-gray-900">
                              {prog.count.toLocaleString()} โครงการ
                            </span>
                          </div>
                        </div>
                        <div className="mt-2 h-1.5 w-full rounded-full bg-gray-200/80 overflow-hidden">
                          <div
                            style={{ width: `${widthPct}%` }}
                            className={`h-full rounded-full ${
                              prog.key === "SCI_APPLIED" ? "bg-[#5668CD]" : "bg-[#D97706]"
                            }`}
                          />
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-gray-500">
                          <span>ปิดทุนแล้ว {prog.closed_count}</span>
                          {prog.extended_count > 0 && (
                            <span className="font-semibold text-[#991B1B]">
                              ขอขยายเวลา {prog.extended_count}
                            </span>
                          )}
                          {prog.overdue_count > 0 && (
                            <span className="text-[#991B1B]">เลยกำหนด {prog.overdue_count}</span>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* 1.2 External Grants + Sci. Applied Tracking Box */}
              <div className="lg:col-span-5 space-y-5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <h3 className="font-semibold text-gray-800">
                      1.2 ทุนวิจัยภายนอก (3 ประเภท)
                    </h3>
                    <span className="font-semibold text-[#15803D] tabular-nums">
                      {formatMillions(ov?.external_budget ?? 0)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {externalCategories.map((ext) => (
                      <Link
                        key={ext.key}
                        href={
                          ext.key === "EXT_GOV"
                            ? "/projects?program=EXT_GOV"
                            : "/projects?program=EXT_PRIVATE"
                        }
                        className="flex items-center justify-between rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5 text-xs hover:bg-emerald-50 transition"
                      >
                        <span className="font-semibold text-emerald-950">{ext.label}</span>
                        <div className="text-right tabular-nums">
                          <span className="font-bold text-gray-900">{ext.count} โครงการ</span>
                          <span className="ml-2 text-[11px] font-medium text-[#15803D]">
                            ({formatMillions(ext.budget)})
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>

                {sciTracking && (
                  <div className="rounded-xl border border-[#D5DCFB] bg-linear-to-br from-[#F1F3FE]/70 via-white to-red-50/30 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-heading text-sm font-bold text-gray-900">
                        ระบบติดตามทุนวิจัยคณะวิทยาศาสตร์ประยุกต์
                      </h3>
                      <Link
                        href="/projects?program=SCI_APPLIED"
                        className="text-[11px] font-semibold text-[#5668CD] hover:underline"
                      >
                        ติดตามทั้งหมด →
                      </Link>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
                      <div className="rounded-md border border-gray-200 bg-white p-2">
                        <div className="text-[10px] text-gray-500">ทั้งหมด</div>
                        <div className="font-heading text-base font-bold text-gray-900 tabular-nums">
                          {sciTracking.total}
                        </div>
                      </div>
                      <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-2">
                        <div className="text-[10px] text-emerald-800">ปิดทุนแล้ว</div>
                        <div className="font-heading text-base font-bold text-[#15803D] tabular-nums">
                          {sciTracking.closed_count}
                        </div>
                      </div>
                      <div className="rounded-md border border-red-200 bg-red-50/70 p-2">
                        <div className="text-[10px] text-[#991B1B]">ขอขยายเวลา</div>
                        <div className="font-heading text-base font-bold text-[#991B1B] tabular-nums">
                          {sciTracking.extended_count}
                        </div>
                      </div>
                      <div className="rounded-md border border-red-200 bg-red-50/70 p-2">
                        <div className="text-[10px] text-[#991B1B]">เลยกำหนด</div>
                        <div className="font-heading text-base font-bold text-[#991B1B] tabular-nums">
                          {sciTracking.overdue_count}
                        </div>
                      </div>
                    </div>

                    {sciTracking.highlighted_extended.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-semibold text-[#991B1B] flex items-center gap-1">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>โครงการขอขยายเวลาและเลยกำหนดปิดทุน</span>
                        </div>
                        <div className="divide-y divide-red-100 rounded-lg border border-red-200/80 bg-white">
                          {sciTracking.highlighted_extended.slice(0, 5).map((item) => (
                            <Link
                              key={item.id}
                              href={`/projects?q=${encodeURIComponent(
                                item.project_code || (item.title_th || "").slice(0, 20)
                              )}`}
                              className="block px-3 py-2 hover:bg-red-50/40 transition"
                            >
                              {item.deadline_alert_text && (
                                <p className="text-[11px] font-extrabold text-[#991B1B]">
                                  {item.deadline_alert_text}
                                </p>
                              )}
                              <p className="text-xs font-medium text-gray-800 line-clamp-1">
                                {item.project_code ? `[${item.project_code}] ` : ""}
                                {item.title_th}
                              </p>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* TAB 3: DATA.txt หมวด 2 — Paper_Scopus (Article / Conf / Chapter)  */}
        {/* ================================================================= */}
        {activeTab === "PUBLICATIONS" && (
          <section className="surface-card rounded-2xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-4">
              <div>
                <span className="inline-flex items-center gap-1 rounded bg-[#F1F3FE] border border-[#D5DCFB] px-2 py-0.5 text-[11px] font-semibold text-[#5668CD]">
                  <BookOpen className="h-3 w-3" />
                  <span>หมวดที่ 2 • Paper_Scopus (2 ประเภทหลัก)</span>
                </span>
                <h2 className="mt-1.5 font-heading text-lg font-bold text-gray-900">
                  โครงสร้างผลงานตีพิมพ์: บทความวารสาร (Article) และบทความประชุมวิชาการ (Conference Paper / Book Chapter)
                </h2>
              </div>
              <Link
                href="/records"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#5668CD] hover:underline"
              >
                <span>เปิดทะเบียนผลงานตีพิมพ์</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-center">
              <div className="lg:col-span-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Link
                  href="/records?type=Journal%20Article"
                  className="rounded-xl border border-[#D5DCFB] bg-[#F1F3FE]/50 p-4 space-y-3 hover:border-[#5668CD] transition"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#5668CD]">
                      2.1 บทความวารสาร (Publication)
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#5668CD]" />
                  </div>
                  <div className="font-heading text-3xl font-bold text-gray-900 tabular-nums">
                    {(paperScopus?.journal_total ?? ov?.journal_count ?? 0).toLocaleString()}
                  </div>
                  <div className="space-y-1 border-t border-[#E0E5FA] pt-2 text-xs text-gray-700">
                    <div className="flex justify-between">
                      <span>• Article</span>
                      <strong className="tabular-nums">
                        {(paperScopus?.article_count ?? 0).toLocaleString()} เรื่อง
                      </strong>
                    </div>
                    {(paperScopus?.journal_other_count ?? 0) > 0 && (
                      <div className="flex justify-between text-gray-500">
                        <span>• Review / Note / อื่นๆ</span>
                        <span className="tabular-nums">
                          {paperScopus?.journal_other_count.toLocaleString()} เรื่อง
                        </span>
                      </div>
                    )}
                  </div>
                </Link>

                <Link
                  href="/records?type=Conference%20Proceeding"
                  className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-3 hover:border-amber-500 transition"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900">
                      2.2 ประชุมวิชาการ (Proceeding)
                    </span>
                    <ChevronRight className="h-4 w-4 text-amber-700" />
                  </div>
                  <div className="font-heading text-3xl font-bold text-gray-900 tabular-nums">
                    {(paperScopus?.proceeding_total ?? ov?.proceeding_count ?? 0).toLocaleString()}
                  </div>
                  <div className="space-y-1 border-t border-amber-200/60 pt-2 text-xs text-gray-700">
                    <div className="flex justify-between">
                      <span>• Conference Paper</span>
                      <strong className="tabular-nums">
                        {(paperScopus?.conference_paper_count ?? 0).toLocaleString()} เรื่อง
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>• Book Chapter</span>
                      <strong className="tabular-nums">
                        {(paperScopus?.book_chapter_count ?? 0).toLocaleString()} เรื่อง
                      </strong>
                    </div>
                  </div>
                </Link>

                <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 flex items-center justify-between">
                    <span className="text-gray-600">อยู่ในฐานข้อมูล Scopus</span>
                    <strong className="font-heading text-base text-gray-900 tabular-nums">
                      {(paperScopus?.scopus_indexed ?? 0).toLocaleString()} เรื่อง
                    </strong>
                  </div>
                  <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 flex items-center justify-between">
                    <span className="text-gray-600">สำนักพิมพ์ (Publisher)</span>
                    <strong className="font-heading text-sm text-gray-900 tabular-nums">
                      ต่างประเทศ {(publishersInfo?.international_count ?? 0).toLocaleString()} / ไทย{" "}
                      {(publishersInfo?.domestic_count ?? 0).toLocaleString()}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                <InteractiveDonutChart
                  segments={paperSubtypeSegments}
                  centerValue={(paperScopus?.total ?? ov?.total_publications ?? 0).toLocaleString()}
                  centerLabel="Paper_Scopus รวม"
                />
              </div>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* TAB 4: DATA.txt หมวด 3 — ตัวชี้วัดนำส่งงานแผน (KPI 3.1 – 3.3)      */}
        {/* ================================================================= */}
        {activeTab === "PLAN_KPI" && (
          <section className="surface-card rounded-2xl p-6 space-y-5">
            <div className="flex flex-col gap-3 border-b border-gray-100 pb-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  <Target className="h-3 w-3" />
                  <span>หมวดที่ 3 • ข้อมูลนำส่งงานแผน (ตัวชี้วัด KPI 3.1 – 3.3)</span>
                </span>
                <h2 className="mt-1.5 font-heading text-lg font-bold text-gray-900">
                  ติดตามเป้าหมาย KPI รายปีและตรวจสอบตารางข้อมูลส่งงานแผน (Scopus / นานาชาติ / อุตสาหกรรม)
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={kpiYear}
                  onChange={(e) => setKpiYear(e.target.value)}
                  className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 focus:border-[#5668CD] focus:outline-none"
                >
                  {(kpiStats?.available_years ?? [2569, 2568, 2567, 2566, 2565]).map((y) => (
                    <option key={y} value={String(y)}>
                      ปีงบประมาณ พ.ศ. {y}
                    </option>
                  ))}
                  <option value="ALL">รวมทุกปีงบประมาณ</option>
                </select>

                <a
                  href={apiUrl(
                    `/api/kpi/export?type=${activePlanTab}&year=${encodeURIComponent(kpiYear)}`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 transition"
                >
                  <Download className="h-3.5 w-3.5 text-[#15803D]" />
                  <span>
                    ส่งออก Excel งานแผน (
                    {activePlanTab === "scopus"
                      ? "3.1"
                      : activePlanTab === "international"
                        ? "3.2"
                        : "3.3"}
                    )
                  </span>
                </a>
              </div>
            </div>

            {/* 3 Interactive KPI Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <button
                type="button"
                onClick={() => setActivePlanTab("scopus")}
                className={`text-left rounded-xl border p-4 space-y-2.5 transition ${
                  activePlanTab === "scopus"
                    ? "border-[#5668CD] bg-[#F1F3FE]/60 ring-1 ring-[#5668CD]/30"
                    : "border-gray-200 bg-white hover:border-[#D5DCFB]"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-gray-900">3.1 ตีพิมพ์ในฐานข้อมูล Scopus</span>
                  <FileSpreadsheet className="h-4 w-4 text-[#7F91EE]" />
                </div>
                <div className="flex items-baseline justify-between">
                  <div>
                    <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                      {(kpiStats?.scopus.current ?? 0).toLocaleString()}
                    </span>
                    <span className="ml-1.5 text-xs text-gray-500">
                      / เป้า {(kpiStats?.scopus.target ?? 290).toLocaleString()} Paper
                    </span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-bold tabular-nums ${
                      (kpiStats?.scopus.percent ?? 0) >= 100
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-[#E6EAFE] text-[#5668CD]"
                    }`}
                  >
                    {kpiStats?.scopus.percent ?? 0}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, kpiStats?.scopus.percent ?? 0)}%` }}
                    className="h-full rounded-full bg-[#7F91EE]"
                  />
                </div>
                <div className="text-[11px] text-gray-500">
                  วารสาร {kpiStats?.scopus.article_count ?? 0} • ประชุมวิชาการ{" "}
                  {kpiStats?.scopus.proceeding_count ?? 0}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActivePlanTab("international")}
                className={`text-left rounded-xl border p-4 space-y-2.5 transition ${
                  activePlanTab === "international"
                    ? "border-emerald-600 bg-emerald-50/50 ring-1 ring-emerald-600/30"
                    : "border-gray-200 bg-white hover:border-emerald-200"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-gray-900">3.2 ความร่วมมือกับนานาชาติ</span>
                  <Globe2 className="h-4 w-4 text-[#15803D]" />
                </div>
                <div className="flex items-baseline justify-between">
                  <div>
                    <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                      {(kpiStats?.international.current ?? 0).toLocaleString()}
                    </span>
                    <span className="ml-1.5 text-xs text-gray-500">
                      / เป้า {(kpiStats?.international.target ?? 80).toLocaleString()} Paper
                    </span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-bold tabular-nums ${
                      (kpiStats?.international.percent ?? 0) >= 100
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {kpiStats?.international.percent ?? 0}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, kpiStats?.international.percent ?? 0)}%` }}
                    className="h-full rounded-full bg-[#15803D]"
                  />
                </div>
                <div className="text-[11px] text-gray-500">
                  ระบุ inter author, สังกัดต่างประเทศ และ Publisher (ไทย/ต่างประเทศ)
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActivePlanTab("industry")}
                className={`text-left rounded-xl border p-4 space-y-2.5 transition ${
                  activePlanTab === "industry"
                    ? "border-amber-600 bg-amber-50/50 ring-1 ring-amber-600/30"
                    : "border-gray-200 bg-white hover:border-amber-200"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-gray-900">3.3 ความร่วมมือภาคอุตสาหกรรม</span>
                  <Factory className="h-4 w-4 text-[#49AD9B]" />
                </div>
                <div className="flex items-baseline justify-between">
                  <div>
                    <span className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                      {(kpiStats?.industry.current ?? 0).toLocaleString()}
                    </span>
                    <span className="ml-1.5 text-xs text-gray-500">
                      / เป้า {(kpiStats?.industry.target ?? 4).toLocaleString()} Paper
                    </span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-bold tabular-nums ${
                      (kpiStats?.industry.percent ?? 0) >= 100
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {kpiStats?.industry.percent ?? 0}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, kpiStats?.industry.percent ?? 0)}%` }}
                    className="h-full rounded-full bg-[#D97706]"
                  />
                </div>
                <div className="text-[11px] text-gray-500">
                  ร่วมกับหน่วยงานภาคอุตสาหกรรม (ภาครัฐ/เอกชนในและต่างประเทศ)
                </div>
              </button>
            </div>

            {/* Live Searchable Plan Report Table */}
            <div className="space-y-3 pt-1">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-gray-600">
                  ตารางรายละเอียดส่งงานแผน:{" "}
                  <strong className="text-gray-900">
                    {activePlanTab === "scopus"
                      ? "3.1 บทความในฐานข้อมูล Scopus"
                      : activePlanTab === "international"
                        ? "3.2 บทความความร่วมมือกับนานาชาติ"
                        : "3.3 ผลงานความร่วมมือกับภาคอุตสาหกรรม"}
                  </strong>{" "}
                  <span className="text-gray-500">
                    (แสดง {planRows.length} จาก {planTotal.toLocaleString()} รายการ)
                  </span>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                  <input
                    type="text"
                    value={planSearch}
                    onChange={(e) => setPlanSearch(e.target.value)}
                    placeholder="ค้นหาชื่อบทความ เจ้าของบทความ วารสาร..."
                    className="w-full rounded-md border border-gray-300 bg-white py-1.5 pl-8 pr-3 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-gray-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-gray-50 text-[11px] font-semibold text-gray-600 border-b border-gray-200">
                    {activePlanTab === "scopus" ? (
                      <tr>
                        <th className="px-3 py-2.5 w-10">#</th>
                        <th className="px-3 py-2.5">ชื่อเจ้าของบทความ (ชื่อนามสกุล+ตำแหน่ง)</th>
                        <th className="px-3 py-2.5">ชื่อบทความ</th>
                        <th className="px-3 py-2.5">ชื่อวารสาร/งานประชุม</th>
                        <th className="px-3 py-2.5 text-center">ฉบับที่ (No.)</th>
                        <th className="px-3 py-2.5 text-center">ปีที่ (Vol.)</th>
                        <th className="px-3 py-2.5 text-center">หน้า</th>
                        <th className="px-3 py-2.5">ประเภท</th>
                      </tr>
                    ) : activePlanTab === "international" ? (
                      <tr>
                        <th className="px-3 py-2.5 w-10">#</th>
                        <th className="px-3 py-2.5">ชื่อบทความ / ชื่อวารสาร</th>
                        <th className="px-3 py-2.5">ชื่อเจ้าของบทความ</th>
                        <th className="px-3 py-2.5">Inter Author (นักวิจัยต่างชาติ)</th>
                        <th className="px-3 py-2.5">Inter (สังกัด/ที่อยู่)</th>
                        <th className="px-3 py-2.5">Publisher</th>
                      </tr>
                    ) : (
                      <tr>
                        <th className="px-3 py-2.5 w-10">#</th>
                        <th className="px-3 py-2.5">ชื่อหัวหน้าโครงการ</th>
                        <th className="px-3 py-2.5">ชื่อโครงการวิจัย</th>
                        <th className="px-3 py-2.5">รหัสโครงการ</th>
                        <th className="px-3 py-2.5">ชื่อหน่วยงานภาคอุตสาหกรรม</th>
                      </tr>
                    )}
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {planLoading ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-gray-400">
                          กำลังโหลดรายการนำส่งงานแผน...
                        </td>
                      </tr>
                    ) : planRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-gray-400">
                          ไม่พบข้อมูลในหมวดนี้สำหรับปีงบประมาณที่เลือก
                        </td>
                      </tr>
                    ) : (
                      planRows.map((row, idx) => (
                        <tr key={row.id || idx} className="align-top hover:bg-gray-50/80">
                          <td className="px-3 py-2.5 text-gray-400 tabular-nums">{idx + 1}</td>
                          {activePlanTab === "scopus" ? (
                            <>
                              <td className="px-3 py-2.5 font-medium text-gray-900 min-w-[160px]">
                                {row.owner_name || "-"}
                              </td>
                              <td className="px-3 py-2.5 text-gray-800 max-w-xs">
                                <Link
                                  href={`/records?pubId=${row.id}`}
                                  className="line-clamp-2 font-medium text-gray-900 hover:text-[#5668CD] hover:underline"
                                >
                                  {row.title || "-"}
                                </Link>
                              </td>
                              <td className="px-3 py-2.5 text-gray-700 max-w-[180px]">
                                <span className="line-clamp-2">{row.journal_name || "-"}</span>
                              </td>
                              <td className="px-3 py-2.5 text-center text-gray-600">
                                {row.issue_number || "-"}
                              </td>
                              <td className="px-3 py-2.5 text-center text-gray-600">
                                {row.volume || "-"}
                              </td>
                              <td className="px-3 py-2.5 text-center text-gray-600">
                                {row.page_range || "-"}
                              </td>
                              <td className="px-3 py-2.5">
                                <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700">
                                  {row.pub_type || "Publication"}
                                </span>
                              </td>
                            </>
                          ) : activePlanTab === "international" ? (
                            <>
                              <td className="px-3 py-2.5 max-w-xs">
                                <Link
                                  href={`/records?pubId=${row.id}`}
                                  className="font-medium text-gray-900 line-clamp-2 hover:text-[#5668CD] hover:underline"
                                >
                                  {row.title || "-"}
                                </Link>
                                <div className="text-[11px] text-gray-500 mt-0.5">
                                  {row.journal_name || "-"}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-medium text-gray-900 min-w-[150px]">
                                {row.owner_name || "-"}
                              </td>
                              <td className="px-3 py-2.5 text-gray-700 max-w-[180px]">
                                <span className="line-clamp-2">{row.inter_authors || "-"}</span>
                              </td>
                              <td className="px-3 py-2.5 text-gray-600 max-w-[180px]">
                                <span className="line-clamp-2">
                                  {row.inter_affiliation || "-"}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-gray-700">
                                {row.publisher || "ต่างประเทศ"}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-2.5 font-medium text-gray-900 min-w-[160px]">
                                {row.owner_name || "-"}
                              </td>
                              <td className="px-3 py-2.5 text-gray-800 max-w-sm">
                                <Link
                                  href={`/projects?projectId=${row.id}`}
                                  className="line-clamp-2 font-medium text-gray-900 hover:text-[#5668CD] hover:underline"
                                >
                                  {row.title || "-"}
                                </Link>
                              </td>
                              <td className="px-3 py-2.5 text-gray-700">
                                {row.journal_name || "-"}
                              </td>
                              <td className="px-3 py-2.5 font-medium text-amber-900">
                                {row.industry_org || "-"}
                              </td>
                            </>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* AI Assistant Drawer (Grounded RAG + Gemini + Edge TTS / ElevenLabs / Browser Voice) */}
      <AiAssistantDrawer
        activeYear={filterYear}
        activeDepartment={filterDepartment}
        open={aiOpen}
        onOpenChange={setAiOpen}
        onApplyFilters={(year, department) => {
          const nextYear = year && year !== "ALL" ? year : "ALL";
          setFilterYear(nextYear);
          if (nextYear !== "ALL") {
            setKpiYear(nextYear);
          }
          setFilterDepartment(
            department && department !== "ALL" && department !== "COMPARE"
              ? department
              : "ALL"
          );
        }}
      />
    </main>
  );
}
