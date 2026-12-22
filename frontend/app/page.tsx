"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Check,
  Clock,
  Coins,
  Download,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  Library,
  Newspaper,
  Search,
  SlidersHorizontal,
  UploadCloud,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";
import {
  clientSearchEngine,
  getCached,
  InstantSearchDoc,
  setCached,
} from "@/lib/dataCache";
import { useRealtimeRefresh } from "./components/RealtimeProvider";

type StatsSummary = {
  total_publications?: number;
  total_projects?: number;
  total_researchers?: number;
  quartile_distribution?: Record<string, number>;
};

type DashboardOverview = {
  total_publications?: number;
  journal_count?: number;
  proceeding_count?: number;
  q1_count?: number;
  total_projects?: number;
  internal_projects?: number;
  external_projects?: number;
  total_researchers?: number;
  internal_researchers?: number;
  external_researchers?: number;
  department_count?: number;
  journal_venue_count?: number;
  total_budget?: number;
};

type KpiData = {
  fiscal_year: string | number;
  is_all: boolean;
  available_years: number[];
  targets: {
    scopus: number;
    international: number;
    industry: number;
  };
  scopus: {
    current: number;
    target: number;
    percent: number;
    article_count: number;
    proceeding_count: number;
  };
  international: {
    current: number;
    target: number;
    percent: number;
  };
  industry: {
    current: number;
    target: number;
    percent: number;
  };
};

type ReportItem = {
  id: number;
  title: string;
  author_name?: string;
  lead_author?: string;
  journal_conference?: string;
  journal?: string;
  issue?: string;
  volume?: string;
  pages?: string;
  category?: string;
  inter_author?: string;
  inter_address?: string;
  publisher?: string;
  industry_org?: string;
  year?: number;
};

type DepartmentMatrixItem = {
  department: string;
  code: string;
  researcher_count: number;
  publication_count: number;
  q1_count: number;
  project_count: number;
  total_budget: number;
  overdue_project_count: number;
};

type RecentPublicationItem = {
  id: number;
  title_en?: string | null;
  title_th?: string | null;
  journal_name?: string | null;
  publication_type?: string | null;
  quartile?: string | null;
  publication_year?: number | null;
  lead_researcher_name?: string | null;
  doi?: string | null;
  departments?: { name: string; is_primary?: boolean }[];
};

type UrgentProjectItem = {
  id: number;
  project_code?: string | null;
  title_th?: string | null;
  fiscal_year?: number | null;
  department_name?: string | null;
  deadline_alert_text?: string | null;
  is_overdue?: boolean;
  has_extension?: boolean;
  status_group?: string | null;
};

function getQuartileBadgeStyle(quartile?: string | null): string {
  switch ((quartile || "").toUpperCase()) {
    case "Q1":
      return "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]";
    case "Q2":
      return "border-[#D5DCFB] bg-[#F1F3FE] text-[#5668CD]";
    case "Q3":
      return "border-slate-200 bg-slate-50 text-slate-600";
    case "Q4":
      return "border-red-200 bg-red-50 text-[#991B1B]";
    default:
      return "border-[#E6E9F4] bg-[#F5F6FB] text-[#5B6472]";
  }
}

export default function HomePage() {
  const router = useRouter();
  const [stats, setStats] = useState<StatsSummary | null>(() => getCached<StatsSummary>("stats"));
  const [overview, setOverview] = useState<DashboardOverview | null>(
    () => getCached<DashboardOverview>("home:overview")
  );
  const [kpiData, setKpiData] = useState<KpiData | null>(() => getCached<KpiData>("kpi:2569"));
  const [departments, setDepartments] = useState<DepartmentMatrixItem[]>(
    () => getCached<DepartmentMatrixItem[]>("home:departments") ?? []
  );
  const [recentPubs, setRecentPubs] = useState<RecentPublicationItem[]>(
    () => getCached<RecentPublicationItem[]>("home:recent-pubs") ?? []
  );
  const [urgentProjects, setUrgentProjects] = useState<UrgentProjectItem[]>(
    () => getCached<UrgentProjectItem[]>("home:urgent-projects") ?? []
  );
  const [urgentTotal, setUrgentTotal] = useState<number>(
    () => getCached<number>("home:urgent-total") ?? 0
  );
  const [feedsLoading, setFeedsLoading] = useState(
    () => !getCached<DepartmentMatrixItem[]>("home:departments")
  );
  const [loading, setLoading] = useState(() => !getCached<StatsSummary>("stats"));
  const [apiOffline, setApiOffline] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [heroSearchOpen, setHeroSearchOpen] = useState(false);
  const [heroIndexReady, setHeroIndexReady] = useState(() => clientSearchEngine.isReady());
  const heroSearchRef = useRef<HTMLFormElement | null>(null);
  const [selectedKpiYear, setSelectedKpiYear] = useState<string>("2569");

  // Edit Targets Modal State (stored as strings so clearing input never forces a leading "0")
  const [showTargetModal, setShowTargetModal] = useState(false);
  const [editScopusTarget, setEditScopusTarget] = useState("290");
  const [editInterTarget, setEditInterTarget] = useState("80");
  const [editIndustryTarget, setEditIndustryTarget] = useState("4");
  const [targetFormError, setTargetFormError] = useState<string | null>(null);
  const [isSavingTargets, setIsSavingTargets] = useState(false);

  // Plan Dept Report Modal State
  const [activeReportModal, setActiveReportModal] = useState<
    "scopus" | "international" | "industry" | null
  >(null);
  const [reportItems, setReportItems] = useState<ReportItem[]>([]);
  const [reportTotal, setReportTotal] = useState(0);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportSearch, setReportSearch] = useState("");

  const fetchGeneralStats = async (silent = false) => {
    try {
      const res = await fetch(apiUrl("/api/stats"));
      if (res.ok) {
        const data = await res.json();
        setStats(data);
        setCached("stats", data);
        setApiOffline(false);
      } else {
        setApiOffline(true);
      }
    } catch {
      setApiOffline(true);
      console.warn("Backend API (/api/stats) is currently unreachable.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchKpiStats = async (year: string) => {
    const cached = getCached<KpiData>(`kpi:${year}`);
    if (cached) setKpiData(cached);
    try {
      const res = await fetch(apiUrl(`/api/kpi/stats?year=${encodeURIComponent(year)}`));
      if (res.ok) {
        const data = await res.json();
        setKpiData(data);
        setCached(`kpi:${year}`, data);
        setEditScopusTarget(String(data.targets?.scopus ?? 290));
        setEditInterTarget(String(data.targets?.international ?? 80));
        setEditIndustryTarget(String(data.targets?.industry ?? 4));
        setApiOffline(false);
      } else {
        setApiOffline(true);
      }
    } catch {
      setApiOffline(true);
      console.warn("Backend API (/api/kpi/stats) is currently unreachable.");
    }
  };

  const fetchHomeFeeds = async (silent = false) => {
    try {
      const [dashRes, pubRes, extRes] = await Promise.all([
        fetch(apiUrl("/api/dashboard/analytics")),
        fetch(apiUrl("/api/publications?limit=5")),
        fetch(apiUrl("/api/projects?status_group=EXTENDED&limit=4")),
      ]);
      if (dashRes.ok) {
        const dashJson = await dashRes.json();
        const ov = (dashJson?.overview ?? null) as DashboardOverview | null;
        if (ov) {
          setOverview(ov);
          setCached("home:overview", ov);
        }
        const matrix = Array.isArray(dashJson?.department_matrix)
          ? (dashJson.department_matrix as DepartmentMatrixItem[])
          : [];
        setDepartments(matrix);
        setCached("home:departments", matrix);
      }
      if (pubRes.ok) {
        const pubJson = await pubRes.json();
        const topFive = Array.isArray(pubJson)
          ? (pubJson.slice(0, 5) as RecentPublicationItem[])
          : [];
        setRecentPubs(topFive);
        setCached("home:recent-pubs", topFive);
      }
      if (extRes.ok) {
        const extJson = await extRes.json();
        const items = Array.isArray(extJson?.data)
          ? (extJson.data.slice(0, 4) as UrgentProjectItem[])
          : [];
        const total = Number(extJson?.total ?? items.length);
        setUrgentProjects(items);
        setUrgentTotal(total);
        setCached("home:urgent-projects", items);
        setCached("home:urgent-total", total);
      }
    } catch {
      console.warn("Unable to load Home page live feed widgets.");
    } finally {
      if (!silent) setFeedsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchGeneralStats(Boolean(getCached<StatsSummary>("stats")));
      void fetchHomeFeeds(Boolean(getCached<DepartmentMatrixItem[]>("home:departments")));
    }, 0);
    if (!clientSearchEngine.isReady()) {
      clientSearchEngine.warmUp().then(() => setHeroIndexReady(clientSearchEngine.isReady()));
    }
    const handleOutside = (e: MouseEvent) => {
      if (heroSearchRef.current && !heroSearchRef.current.contains(e.target as Node)) {
        setHeroSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleOutside);
    };
  }, []);

  const heroInstantSearch = useMemo(() => {
    if (!heroIndexReady) return null;
    return clientSearchEngine.search(searchQuery, "ALL", 7);
  }, [heroIndexReady, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchKpiStats(selectedKpiYear);
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedKpiYear]);

  useRealtimeRefresh(
    ["publications", "projects", "researchers", "kpi", "import", "database"],
    () => {
      void fetchGeneralStats(true);
      void fetchKpiStats(selectedKpiYear);
      void fetchHomeFeeds(true);
    }
  );

  const sanitizePositiveIntInput = (raw: string) =>
    raw.replace(/\D/g, "").replace(/^0+/, "");

  const openTargetModal = () => {
    setEditScopusTarget(String(kpiData?.targets?.scopus ?? 290));
    setEditInterTarget(String(kpiData?.targets?.international ?? 80));
    setEditIndustryTarget(String(kpiData?.targets?.industry ?? 4));
    setTargetFormError(null);
    setShowTargetModal(true);
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    const scopusNum = parseInt(editScopusTarget, 10);
    const interNum = parseInt(editInterTarget, 10);
    const industryNum = parseInt(editIndustryTarget, 10);

    if (
      !Number.isFinite(scopusNum) || scopusNum < 1 ||
      !Number.isFinite(interNum) || interNum < 1 ||
      !Number.isFinite(industryNum) || industryNum < 1
    ) {
      setTargetFormError("กรุณากรอกเป้าหมายเป็นจำนวนเต็มมากกว่า 0 ให้ครบทั้ง 3 ข้อ");
      return;
    }

    setTargetFormError(null);
    setIsSavingTargets(true);
    try {
      const res = await fetch(apiUrl("/api/kpi/targets"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fiscal_year: selectedKpiYear,
          scopus_target: scopusNum,
          international_target: interNum,
          industry_target: industryNum,
        }),
      });
      if (res.ok) {
        setShowTargetModal(false);
        fetchKpiStats(selectedKpiYear);
      } else {
        setTargetFormError("ไม่สามารถบันทึกเป้าหมายได้ กรุณาลองใหม่อีกครั้ง");
      }
    } catch {
      setApiOffline(true);
      setTargetFormError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ในขณะนี้");
      console.warn("Unable to save KPI targets while Backend API is offline.");
    } finally {
      setIsSavingTargets(false);
    }
  };

  const openReportModal = async (type: "scopus" | "international" | "industry") => {
    setActiveReportModal(type);
    setReportLoading(true);
    setReportSearch("");
    try {
      const res = await fetch(
        apiUrl(`/api/kpi/report?type=${type}&year=${encodeURIComponent(selectedKpiYear)}&limit=50`)
      );
      if (res.ok) {
        const data = await res.json();
        setReportItems(data.data || []);
        setReportTotal(data.total || 0);
      }
    } catch {
      setReportItems([]);
      setReportTotal(0);
      console.warn("Unable to fetch KPI report while Backend API is offline.");
    } finally {
      setReportLoading(false);
    }
  };

  const handleReportSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReportModal) return;
    setReportLoading(true);
    try {
      const res = await fetch(
        apiUrl(
          `/api/kpi/report?type=${activeReportModal}&year=${encodeURIComponent(
            selectedKpiYear
          )}&q=${encodeURIComponent(reportSearch)}&limit=50`
        )
      );
      if (res.ok) {
        const data = await res.json();
        setReportItems(data.data || []);
        setReportTotal(data.total || 0);
      }
    } catch {
      setReportItems([]);
      setReportTotal(0);
      console.warn("Unable to search KPI report while Backend API is offline.");
    } finally {
      setReportLoading(false);
    }
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      router.push("/records");
      return;
    }
    router.push(`/records?search=${encodeURIComponent(trimmed)}`);
  };

  const totalPubs = overview?.total_publications ?? stats?.total_publications ?? 0;
  const totalGrants = overview?.total_projects ?? stats?.total_projects ?? 0;
  const totalResearchers = overview?.total_researchers ?? stats?.total_researchers ?? 0;
  const q1Count = overview?.q1_count ?? stats?.quartile_distribution?.["Q1"] ?? 0;
  const totalBudget = overview?.total_budget ?? 0;
  const totalBudgetLabel =
    overview === null
      ? "—"
      : totalBudget >= 1_000_000
      ? `${(totalBudget / 1_000_000).toLocaleString("th-TH", { maximumFractionDigits: 1 })} ลบ.`
      : `${totalBudget.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บ.`;
  const tilesReady = overview !== null;

  const academicWorkTiles = [
    {
      label: "ทุนวิจัยภายใน",
      sublabel: "Internal Grants",
      value: overview?.internal_projects ?? 0,
      href: "/projects?source=INTERNAL",
      Icon: FolderKanban,
    },
    {
      label: "ทุนวิจัยภายนอก",
      sublabel: "External Grants",
      value: overview?.external_projects ?? 0,
      href: "/projects?source=EXTERNAL",
      Icon: Globe,
    },
    {
      label: "บทความวารสาร",
      sublabel: "Publication",
      value: overview?.journal_count ?? 0,
      href: "/records?type=Journal%20Article",
      Icon: Newspaper,
    },
    {
      label: "บทความประชุมวิชาการ",
      sublabel: "Proceeding",
      value: overview?.proceeding_count ?? 0,
      href: "/records?type=Conference%20Proceeding",
      Icon: FileText,
    },
    {
      label: "ผลงานระดับ Tier Q1",
      sublabel: "Quartile 1",
      value: q1Count,
      href: "/records?quartile=Q1",
      Icon: Award,
    },
    {
      label: "นักวิจัยภายในคณะฯ",
      sublabel: "Internal Researchers",
      value: overview?.internal_researchers ?? 0,
      href: "/researchers",
      Icon: UserCheck,
    },
    {
      label: "หน่วยงาน / ภาควิชา",
      sublabel: "Official Departments",
      value: overview?.department_count ?? departments.length,
      href: "/dashboard",
      Icon: Building2,
    },
    {
      label: "แหล่งตีพิมพ์",
      sublabel: "Journals & Venues",
      value: overview?.journal_venue_count ?? 0,
      href: "/dashboard",
      Icon: Library,
    },
  ];

  const scopusPercent = kpiData?.scopus?.percent ?? 0;
  const scopusAchieved = scopusPercent >= 100;
  const internationalPercent = kpiData?.international?.percent ?? 0;
  const internationalAchieved = internationalPercent >= 100;
  const industryPercent = kpiData?.industry?.percent ?? 0;
  const industryAchieved = industryPercent >= 100;

  return (
    <main className="flex-1 bg-[#F5F6FB] text-[#374151]">
      {/* ===================================================================== */}
      {/* 1. HERO BANNER (matches research.kmutnb.ac.th full-bleed under nav)   */}
      {/* ===================================================================== */}
      <section
        className={`relative flex min-h-105 sm:min-h-115 lg:min-h-125 items-center bg-[#232732] ${
          heroSearchOpen ? "z-40" : "z-10"
        }`}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src="/kmutnb-campus-banner.jpg"
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover object-[center_45%] brightness-[0.68]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-linear-to-b from-black/55 via-black/48 to-black/62"
          />
        </div>

        <div className="relative z-10 w-full mx-auto max-w-4xl px-4 pt-28 pb-16 sm:px-6 sm:pt-32 sm:pb-20 lg:px-8 lg:pt-36 lg:pb-24 text-center">
          <div className="space-y-6">
            <div className="space-y-2.5">
              <h1 className="font-heading text-2xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-white leading-[1.3]">
                ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์
              </h1>
              <p className="font-heading text-base sm:text-xl lg:text-[22px] font-normal text-[#6BD1BE] tracking-wide">
                Faculty of Applied Science Research &amp; Publication Management System
              </p>
            </div>

            {/* Clean solid white search bar */}
            <form ref={heroSearchRef} onSubmit={handleGlobalSearch} className="relative mx-auto max-w-2xl pt-2">
              <div className="flex overflow-hidden rounded-sm bg-white shadow-[0_10px_28px_-6px_rgba(0,0,0,0.35)] focus-within:ring-2 focus-within:ring-[#6BD1BE]/60 transition-shadow">
                <div className="relative flex flex-1 items-center">
                  <Search className="pointer-events-none absolute left-4 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onFocus={() => {
                      setHeroSearchOpen(true);
                      if (!clientSearchEngine.isReady()) {
                        clientSearchEngine.warmUp().then(() => setHeroIndexReady(clientSearchEngine.isReady()));
                      }
                    }}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setHeroSearchOpen(true);
                    }}
                    placeholder="สืบค้นชื่อบทความ ชื่ออาจารย์ผู้วิจัย รหัส DOI หรือเลขที่โครงการ..."
                    className="w-full bg-transparent py-3.5 pl-11 pr-9 text-sm text-[#1F2937] placeholder:text-slate-400 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      aria-label="ล้างคำค้นหา"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="btn-primary px-7 py-3.5 text-sm font-semibold shrink-0 border-y-0 border-r-0 rounded-none"
                >
                  สืบค้น
                </button>
              </div>

              {/* Instant Dropdown Results */}
              {heroSearchOpen && heroInstantSearch && heroInstantSearch.results.length > 0 && (
                <div className="surface-float absolute left-0 right-0 top-full mt-2 z-50 overflow-hidden rounded-md text-left animate-[fadeIn_100ms_ease-out]">
                  <div className="flex items-center justify-between border-b border-[#E6E9F4] bg-[#F8F9FD] px-4 py-2 text-[11px]">
                    <span className="font-semibold text-[#4B5563]">
                      {searchQuery.trim()
                        ? `ผลการสืบค้นเบื้องต้น (${heroInstantSearch.totalMatches.toLocaleString()} รายการ)`
                        : "รายการแนะนำและทางลัดสืบค้นข้อมูลงานวิจัย"}
                    </span>
                    <span className="text-[#7C8594]">คลิกเพื่อเปิดดูรายละเอียด</span>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#EEF0F7] bg-white">
                    {heroInstantSearch.results.map((doc: InstantSearchDoc, idx: number) => (
                      <button
                        key={`${doc.type}-${doc.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          setHeroSearchOpen(false);
                          router.push(doc.href);
                        }}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[#F3F5FE] transition-colors"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#EFFAF8] text-[#49AD9B]">
                          {doc.type === "publication" ? (
                            <BookOpen className="h-3.5 w-3.5" />
                          ) : doc.type === "project" ? (
                            <FolderKanban className="h-3.5 w-3.5 text-[#7F91EE]" />
                          ) : doc.type === "researcher" ? (
                            <Users className="h-3.5 w-3.5 text-[#49AD9B]" />
                          ) : (
                            <Building2 className="h-3.5 w-3.5 text-[#7F91EE]" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[#1F2937]">
                            {doc.title}
                          </p>
                          {doc.subtitle && (
                            <p className="truncate text-[11px] text-[#6B7280]">{doc.subtitle}</p>
                          )}
                        </div>
                        <span className="shrink-0 rounded border border-[#E6E9F4] bg-[#F5F6FB] px-2 py-0.5 text-[10px] font-semibold text-[#5668CD]">
                          {doc.badge}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-white/85">
                <span className="text-white/65">เข้าถึงด่วน:</span>
                <Link
                  href="/dashboard"
                  className="hover:text-[#7CE0CE] transition-colors"
                >
                  แดชบอร์ดภาพรวม
                </Link>
                <span className="h-3 w-px bg-white/25" aria-hidden="true" />
                <Link
                  href="/records"
                  className="hover:text-[#7CE0CE] transition-colors"
                >
                  ผลงานตีพิมพ์
                </Link>
                <span className="h-3 w-px bg-white/25" aria-hidden="true" />
                <Link
                  href="/projects"
                  className="hover:text-[#7CE0CE] transition-colors"
                >
                  ทุนและโครงการวิจัย
                </Link>
                <span className="h-3 w-px bg-white/25" aria-hidden="true" />
                <Link
                  href="/researchers"
                  className="hover:text-[#7CE0CE] transition-colors"
                >
                  คณาจารย์และนักวิจัย
                </Link>
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 2. EXECUTIVE SUMMARY BAR (distinct 4-column horizontal layout)        */}
      {/* ===================================================================== */}
      <section className="relative z-20 -mt-9 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl overflow-hidden rounded-lg border border-[#E6E9F4] bg-white shadow-[0_12px_30px_-10px_rgba(79,96,168,0.16)]">
          <div className="h-1 w-full bg-linear-to-r from-[#5EC4B2] via-[#7F91EE] to-[#5EC4B2]" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px sm:bg-[#EEF0F7] lg:gap-0 lg:bg-transparent lg:divide-x lg:divide-[#EEF0F7]">
            <Link
              href="/records"
              className="group flex items-center gap-4 bg-white px-6 py-5 transition-colors hover:bg-[#F8F9FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7F91EE]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#F1F3FE] text-[#7F91EE] transition-transform duration-150 group-hover:scale-105">
                <BookOpen className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#6B7280] truncate">
                  ผลงานตีพิมพ์ทั้งหมด
                </div>
                <div className="mt-0.5 font-heading text-2xl font-bold text-[#1F2937] tabular-nums group-hover:text-[#5668CD] transition-colors">
                  {loading && !overview ? "—" : totalPubs.toLocaleString()}
                </div>
                <div className="text-[11px] text-[#8B93A3] truncate">
                  วารสารและประชุมวิชาการ
                </div>
              </div>
            </Link>

            <Link
              href="/projects"
              className="group flex items-center gap-4 bg-white px-6 py-5 transition-colors hover:bg-[#F8F9FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5EC4B2]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#EFFAF8] text-[#49AD9B] transition-transform duration-150 group-hover:scale-105">
                <FolderKanban className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#6B7280] truncate">
                  โครงการทุนวิจัย
                </div>
                <div className="mt-0.5 font-heading text-2xl font-bold text-[#1F2937] tabular-nums group-hover:text-[#2F8B7A] transition-colors">
                  {loading && !overview ? "—" : totalGrants.toLocaleString()}
                </div>
                <div className="text-[11px] text-[#8B93A3] truncate">
                  ทุนภายในและภายนอกคณะฯ
                </div>
              </div>
            </Link>

            <Link
              href="/researchers"
              className="group flex items-center gap-4 bg-white px-6 py-5 transition-colors hover:bg-[#F8F9FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7F91EE]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#F1F3FE] text-[#5B6ED6] transition-transform duration-150 group-hover:scale-105">
                <Users className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#6B7280] truncate">
                  นักวิจัยในฐานข้อมูล
                </div>
                <div className="mt-0.5 font-heading text-2xl font-bold text-[#1F2937] tabular-nums group-hover:text-[#5668CD] transition-colors">
                  {loading && !overview ? "—" : totalResearchers.toLocaleString()}
                </div>
                <div className="text-[11px] text-[#8B93A3] truncate">
                  คณาจารย์และผู้ร่วมวิจัย
                </div>
              </div>
            </Link>

            <Link
              href="/dashboard"
              className="group flex items-center gap-4 bg-white px-6 py-5 transition-colors hover:bg-[#F8F9FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5EC4B2]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#EFFAF8] text-[#2F8B7A] transition-transform duration-150 group-hover:scale-105">
                <Coins className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#6B7280] truncate">
                  งบประมาณทุนวิจัยรวม
                </div>
                <div className="mt-0.5 font-heading text-2xl font-bold text-[#1F2937] tabular-nums group-hover:text-[#2F8B7A] transition-colors">
                  {totalBudgetLabel}
                </div>
                <div className="text-[11px] text-[#8B93A3] truncate">
                  มูลค่าทุนสะสมทั้งหมด
                </div>
              </div>
            </Link>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 3. ACADEMIC WORKS 4×2 ICON TILE GRID (exact screenshot layout)        */}
      {/* ===================================================================== */}
      <section className="mx-auto max-w-6xl px-4 pt-14 pb-10 sm:px-6 lg:px-8">
        <div className="mb-10 text-center">
          <h2 className="font-heading text-2xl sm:text-[28px] font-bold tracking-tight text-[#374151]">
            ข้อมูลและผลงานวิชาการ
          </h2>
          <p className="mt-1.5 text-sm text-[#6B7280]">
            Academic Works &amp; Research Database Overview
          </p>
        </div>

        <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
          {academicWorkTiles.map(({ label, sublabel, value, href, Icon }) => (
            <Link
              key={label}
              href={href}
              className="surface-card-hover group flex flex-col items-center justify-center rounded-md px-5 py-8 text-center"
            >
              <Icon className="h-8 w-8 text-[#5EC4B2] stroke-[1.75] transition-transform duration-150 group-hover:scale-105" />
              <div className="mt-4 text-[15px] font-semibold text-[#374151] leading-snug">
                {label}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B93A3]">
                {sublabel}
              </div>
              <div className="mt-2 font-heading text-2xl sm:text-[26px] font-bold text-[#7F91EE] tabular-nums">
                {tilesReady ? value.toLocaleString() : "—"}
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* MAIN BODY SECTIONS                                                    */}
      {/* ===================================================================== */}
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-8 space-y-12">
        {/* Offline Notice */}
        {apiOffline && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <div>
              <span className="font-semibold">
                ไม่สามารถเชื่อมต่อฐานข้อมูลหลังบ้าน ({apiUrl("")})
              </span>
              <span className="sm:ml-2 text-amber-800">
                ขณะนี้แสดงผลในโหมดออฟไลน์ กรุณาเปิด Backend API แล้วกดเชื่อมต่อใหม่
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setFeedsLoading(true);
                void fetchGeneralStats();
                void fetchKpiStats(selectedKpiYear);
                void fetchHomeFeeds();
              }}
              className="shrink-0 rounded-sm border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100/60 transition"
            >
              เชื่อมต่อใหม่
            </button>
          </div>
        )}

        {/* =================================================================== */}
        {/* 4. PLAN KPI TARGETS SECTION                                         */}
        {/* =================================================================== */}
        <section
          id="kpi-section"
          className="surface-card scroll-mt-24 rounded-md overflow-hidden"
        >
          <div className="section-header-warm flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="section-accent-bar">
              <h2 className="font-heading text-lg font-bold text-[#1F2937]">
                ตัวชี้วัดและเป้าหมายตามแผนปฏิบัติราชการ
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                ติดตามผลการดำเนินงานด้านวิจัย 3 ตัวชี้วัดหลัก พร้อมตรวจสอบและส่งออกรายงานนำส่งฝ่ายแผนงาน
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-sm border border-[#D3D8EA] bg-white px-3 py-1.5 text-xs">
                <span className="text-[#6B7280]">ปีงบประมาณ</span>
                <select
                  value={selectedKpiYear}
                  onChange={(e) => setSelectedKpiYear(e.target.value)}
                  className="bg-transparent font-semibold text-[#1F2937] focus:outline-none cursor-pointer"
                >
                  {(kpiData?.available_years && kpiData.available_years.length > 0
                    ? kpiData.available_years
                    : [2569, 2568, 2567, 2566, 2565]
                  ).map((y) => (
                    <option key={y} value={String(y)}>
                      พ.ศ. {y}
                    </option>
                  ))}
                  <option value="ALL">ทั้งหมด (สะสม)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={openTargetModal}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#D3D8EA] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F5F6FB] transition-colors"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#7F91EE]" />
                <span>กำหนดเป้าหมาย</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 divide-y divide-[#E6E9F4] md:grid-cols-3 md:divide-y-0 md:divide-x">
            {/* KPI 3.1 Scopus */}
            <div className="flex flex-col justify-between bg-white p-6 space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-sm border border-[#D5DCFB] bg-[#F1F3FE] px-2.5 py-0.5 text-[11px] font-semibold text-[#5668CD]">
                    ตัวชี้วัด 3.1 • Scopus
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      scopusAchieved
                        ? "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]"
                        : "border-[#E6E9F4] bg-[#F5F6FB] text-[#5B6472]"
                    }`}
                  >
                    {scopusAchieved ? <Check className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                    {scopusAchieved ? "บรรลุเป้า" : "กำลังดำเนินการ"}
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-[#1F2937]">
                    บทความตีพิมพ์ในฐานข้อมูล Scopus
                  </h3>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-heading text-3xl font-bold text-[#7F91EE] tabular-nums">
                      {(kpiData?.scopus?.current ?? 0).toLocaleString()}
                    </span>
                    <span className="text-xs text-[#6B7280] tabular-nums">
                      / {(kpiData?.targets?.scopus ?? 290).toLocaleString()} เรื่อง
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-[#ECEFFA] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        scopusAchieved ? "bg-[#5EC4B2]" : "bg-[#7F91EE]"
                      }`}
                      style={{ width: `${Math.min(100, scopusPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[#6B7280]">
                    <span>ความคืบหน้า</span>
                    <span className={`font-semibold tabular-nums ${scopusAchieved ? "text-[#2F8B7A]" : "text-[#5668CD]"}`}>
                      {scopusPercent}%
                    </span>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 rounded-sm border border-[#E6E9F4] bg-[#F8F9FD] p-3 text-xs">
                  <div>
                    <dt className="text-[11px] text-[#6B7280]">วารสาร (Article)</dt>
                    <dd className="mt-0.5 font-semibold text-[#374151] tabular-nums">
                      {(kpiData?.scopus?.article_count ?? 0).toLocaleString()} เรื่อง
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#6B7280]">ประชุมวิชาการ</dt>
                    <dd className="mt-0.5 font-semibold text-[#374151] tabular-nums">
                      {(kpiData?.scopus?.proceeding_count ?? 0).toLocaleString()} เรื่อง
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-[#EEF0F7]">
                <button
                  type="button"
                  onClick={() => openReportModal("scopus")}
                  className="btn-primary flex-1 inline-flex items-center justify-center gap-1.5 rounded-sm px-3 py-2 text-xs font-semibold"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>ดูรายการนำส่ง</span>
                </button>
                <a
                  href={apiUrl(`/api/kpi/export?type=scopus&year=${encodeURIComponent(selectedKpiYear)}`)}
                  title="ส่งออกไฟล์ Excel"
                  className="btn-mint inline-flex items-center gap-1 rounded-sm px-3 py-2 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Excel</span>
                </a>
              </div>
            </div>

            {/* KPI 3.2 International */}
            <div className="flex flex-col justify-between bg-white p-6 space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-sm border border-[#BDE9E1] bg-[#EFFAF8] px-2.5 py-0.5 text-[11px] font-semibold text-[#2F8B7A]">
                    ตัวชี้วัด 3.2 • นานาชาติ
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      internationalAchieved
                        ? "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]"
                        : "border-[#E6E9F4] bg-[#F5F6FB] text-[#5B6472]"
                    }`}
                  >
                    {internationalAchieved ? <Check className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                    {internationalAchieved ? "บรรลุเป้า" : "กำลังดำเนินการ"}
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-[#1F2937]">
                    ความร่วมมือกับนักวิจัยต่างประเทศ
                  </h3>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-heading text-3xl font-bold text-[#49AD9B] tabular-nums">
                      {(kpiData?.international?.current ?? 0).toLocaleString()}
                    </span>
                    <span className="text-xs text-[#6B7280] tabular-nums">
                      / {(kpiData?.targets?.international ?? 80).toLocaleString()} เรื่อง
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-[#E6F5F2] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#5EC4B2] transition-all duration-500"
                      style={{ width: `${Math.min(100, internationalPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[#6B7280]">
                    <span>ความคืบหน้า</span>
                    <span className="font-semibold text-[#2F8B7A] tabular-nums">
                      {internationalPercent}%
                    </span>
                  </div>
                </div>

                <p className="rounded-sm border border-[#E6E9F4] bg-[#F8F9FD] p-3 text-[11px] leading-relaxed text-[#5B6472]">
                  เกณฑ์ฝ่ายแผนงาน: พิจารณาจากบทความร่วมกับบุคลากรสังกัดองค์กรต่างประเทศ พร้อมชื่อ Inter Author และสำนักพิมพ์
                </p>
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-[#EEF0F7]">
                <button
                  type="button"
                  onClick={() => openReportModal("international")}
                  className="btn-primary flex-1 inline-flex items-center justify-center gap-1.5 rounded-sm px-3 py-2 text-xs font-semibold"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>ดูรายการนำส่ง</span>
                </button>
                <a
                  href={apiUrl(`/api/kpi/export?type=international&year=${encodeURIComponent(selectedKpiYear)}`)}
                  title="ส่งออกไฟล์ Excel"
                  className="btn-mint inline-flex items-center gap-1 rounded-sm px-3 py-2 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Excel</span>
                </a>
              </div>
            </div>

            {/* KPI 3.3 Industry */}
            <div className="flex flex-col justify-between bg-white p-6 space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-sm border border-[#D5DCFB] bg-[#F1F3FE] px-2.5 py-0.5 text-[11px] font-semibold text-[#5668CD]">
                    ตัวชี้วัด 3.3 • ภาคอุตสาหกรรม
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      industryAchieved
                        ? "border-[#BDE9E1] bg-[#EFFAF8] text-[#2F8B7A]"
                        : "border-[#E6E9F4] bg-[#F5F6FB] text-[#5B6472]"
                    }`}
                  >
                    {industryAchieved ? <Check className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                    {industryAchieved ? "บรรลุเป้า" : "กำลังดำเนินการ"}
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-[#1F2937]">
                    ความร่วมมือกับภาคอุตสาหกรรม
                  </h3>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-heading text-3xl font-bold text-[#7F91EE] tabular-nums">
                      {(kpiData?.industry?.current ?? 0).toLocaleString()}
                    </span>
                    <span className="text-xs text-[#6B7280] tabular-nums">
                      / {(kpiData?.targets?.industry ?? 4).toLocaleString()} เรื่อง
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-[#ECEFFA] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        industryAchieved ? "bg-[#5EC4B2]" : "bg-[#7F91EE]"
                      }`}
                      style={{ width: `${Math.min(100, industryPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[#6B7280]">
                    <span>ความคืบหน้า</span>
                    <span className={`font-semibold tabular-nums ${industryAchieved ? "text-[#2F8B7A]" : "text-[#5668CD]"}`}>
                      {industryPercent}%
                    </span>
                  </div>
                </div>

                <p className="rounded-sm border border-[#E6E9F4] bg-[#F8F9FD] p-3 text-[11px] leading-relaxed text-[#5B6472]">
                  เกณฑ์ฝ่ายแผนงาน: บทความตีพิมพ์และโครงการที่ร่วมมือกับหน่วยงานภาครัฐและภาคเอกชนทั้งในและต่างประเทศ
                </p>
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-[#EEF0F7]">
                <button
                  type="button"
                  onClick={() => openReportModal("industry")}
                  className="btn-primary flex-1 inline-flex items-center justify-center gap-1.5 rounded-sm px-3 py-2 text-xs font-semibold"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>ดูรายการนำส่ง</span>
                </button>
                <a
                  href={apiUrl(`/api/kpi/export?type=industry&year=${encodeURIComponent(selectedKpiYear)}`)}
                  title="ส่งออกไฟล์ Excel"
                  className="btn-mint inline-flex items-center gap-1 rounded-sm px-3 py-2 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Excel</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* 5. GRANT CATEGORIES + QUICK ACTIONS                                 */}
        {/* =================================================================== */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Structured Grant Classification */}
          <section className="surface-card lg:col-span-7 rounded-md overflow-hidden">
            <div className="section-header-warm flex items-center justify-between px-6 py-4">
              <div className="section-accent-bar">
                <h2 className="font-heading text-base font-bold text-[#1F2937]">
                  หมวดหมู่ทุนอุดหนุนการวิจัย
                </h2>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  เลือกกรองโครงการวิจัยตามแหล่งทุนภายในคณะฯ และหน่วยงานภายนอก
                </p>
              </div>
              <Link
                href="/projects"
                className="text-xs font-semibold text-[#5668CD] hover:text-[#3D4EB3] hover:underline shrink-0"
              >
                ดูทั้งหมด →
              </Link>
            </div>

            <div className="divide-y divide-[#EEF0F7]">
              <div className="p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#1F2937]">
                    1. ทุนวิจัยภายในมหาวิทยาลัยและคณะวิทยาศาสตร์ประยุกต์
                  </h3>
                  <span className="rounded-sm border border-[#D5DCFB] bg-[#F1F3FE] px-2 py-0.5 text-[11px] font-semibold text-[#5668CD] shrink-0">
                    ทุนภายใน
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {["FF", "New", "Know", "Basic", "PHD", "PostDoc"].map((tag) => (
                    <Link
                      key={tag}
                      href={`/projects?source=INTERNAL&tag=${encodeURIComponent(tag)}`}
                      className="rounded-sm border border-[#E6E9F4] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold text-[#374151] hover:border-[#7F91EE] hover:bg-[#F1F3FE] hover:text-[#5668CD] transition-colors"
                    >
                      {tag}
                    </Link>
                  ))}
                  <Link
                    href="/projects?source=INTERNAL&tag=sci-"
                    className="rounded-sm border border-[#C7D0F6] bg-[#F1F3FE] px-3 py-1.5 text-xs font-semibold text-[#5668CD] hover:bg-[#7F91EE] hover:text-white transition-colors"
                  >
                    ทุนวิจัยคณะวิทยาศาสตร์ประยุกต์ (Sci. Applied Grant)
                  </Link>
                </div>
              </div>

              <div className="p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#1F2937]">
                    2. ทุนวิจัยภายนอกคณะวิทยาศาสตร์ประยุกต์
                  </h3>
                  <span className="rounded-sm border border-[#BDE9E1] bg-[#EFFAF8] px-2 py-0.5 text-[11px] font-semibold text-[#2F8B7A] shrink-0">
                    ทุนภายนอก
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    {
                      label: "หน่วยงานภาครัฐ (วช. / บพข. / สกสว.)",
                      href: "/projects?source=EXTERNAL&program=EXT_GOV",
                    },
                    {
                      label: "บริษัทเอกชน (Private Company)",
                      href: "/projects?source=EXTERNAL&program=EXT_PRIVATE",
                    },
                    {
                      label: "ภาคอุตสาหกรรม (Industry)",
                      href: `/projects?source=EXTERNAL&program=EXT_PRIVATE&q=${encodeURIComponent("อุตสาหกรรม")}`,
                    },
                  ].map((item) => (
                    <Link
                      key={item.label}
                      href={item.href}
                      className="rounded-sm border border-[#E6E9F4] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold text-[#374151] hover:border-[#5EC4B2] hover:bg-[#EFFAF8] hover:text-[#2F8B7A] transition-colors"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Right: Clean Operational Menu List */}
          <section className="surface-card lg:col-span-5 rounded-md overflow-hidden">
            <div className="section-header-warm px-6 py-4">
              <div className="section-accent-bar">
                <h2 className="font-heading text-base font-bold text-[#1F2937]">
                  งานปฏิบัติการส่วนงานวิจัย
                </h2>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  ทางลัดสำหรับจัดการทะเบียนข้อมูลและนำเข้าชุดข้อมูล
                </p>
              </div>
            </div>

            <div className="divide-y divide-[#EEF0F7]">
              <Link
                href="/records"
                className="group flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-[#F5F6FB] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-[#EFFAF8] text-[#49AD9B]">
                    <BookOpen className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1F2937] group-hover:text-[#5668CD]">
                      จัดการทะเบียนผลงานตีพิมพ์
                    </div>
                    <div className="text-xs text-[#6B7280] truncate">
                      เพิ่ม แก้ไข กรองตามภาควิชา Quartile และ SDG
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-[#7F91EE] shrink-0" />
              </Link>

              <Link
                href="/projects"
                className="group flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-[#F5F6FB] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-[#F1F3FE] text-[#7F91EE]">
                    <FolderKanban className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1F2937] group-hover:text-[#5668CD]">
                      ตรวจสอบสถานะโครงการทุนวิจัย
                    </div>
                    <div className="text-xs text-[#6B7280] truncate">
                      ติดตามงบประมาณ เลขที่สัญญา และปีงบประมาณ
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-[#7F91EE] shrink-0" />
              </Link>

              <Link
                href="/researchers"
                className="group flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-[#F5F6FB] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-[#EFFAF8] text-[#49AD9B]">
                    <Users className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1F2937] group-hover:text-[#5668CD]">
                      สืบค้นประวัติผลงานรายนักวิจัย
                    </div>
                    <div className="text-xs text-[#6B7280] truncate">
                      ดูสรุปสัดส่วน Q1–Q4 และรายชื่อบทความรายบุคคล
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-[#7F91EE] shrink-0" />
              </Link>

              <Link
                href="/upload"
                className="group flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-[#F5F6FB] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-[#F1F3FE] text-[#7F91EE]">
                    <UploadCloud className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1F2937] group-hover:text-[#5668CD]">
                      นำเข้าชุดข้อมูลจากไฟล์ Excel
                    </div>
                    <div className="text-xs text-[#6B7280] truncate">
                      อัปโหลดไฟล์ .xlsx จากระบบวิจัย มจพ. และส่วนงานวิจัย
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-[#7F91EE] shrink-0" />
              </Link>
            </div>
          </section>
        </div>

        {/* =================================================================== */}
        {/* 6. OFFICIAL DEPARTMENTS OVERVIEW (8 หน่วยงานทางการ)                 */}
        {/* =================================================================== */}
        <section>
          <div className="mb-8 text-center">
            <h2 className="font-heading text-2xl font-bold text-[#374151]">
              หน่วยงานและภาควิชาทางการ
            </h2>
            <p className="mt-1 text-sm text-[#6B7280]">
              สรุปงานวิจัยแยกตาม 8 หน่วยงานคณะวิทยาศาสตร์ประยุกต์ •{" "}
              <Link href="/dashboard" className="font-semibold text-[#5668CD] hover:underline">
                เปรียบเทียบในแดชบอร์ด →
              </Link>
            </p>
          </div>

          {feedsLoading && departments.length === 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <div key={n} className="h-36 rounded-md border border-[#E6E9F4] bg-white animate-pulse" />
              ))}
            </div>
          ) : departments.length === 0 ? (
            <div className="surface-card rounded-md px-4 py-10 text-center text-xs text-[#6B7280]">
              ยังไม่มีข้อมูลรายหน่วยงานในขณะนี้ กรุณาตรวจสอบการเชื่อมต่อฐานข้อมูล
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {departments.map((dept) => {
                const cleanName = dept.department.replace(/\s*\([A-Z]+\)$/, "");
                return (
                  <Link
                    key={dept.department}
                    href={`/records?department=${encodeURIComponent(dept.department)}`}
                    className="surface-card-hover group flex flex-col justify-between rounded-md p-5"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-sm bg-[#F1F3FE] px-2 py-0.5 text-[11px] font-bold text-[#5668CD]">
                          {dept.code}
                        </span>
                        <span className="text-[11px] text-[#6B7280] tabular-nums">
                          นักวิจัย {dept.researcher_count} ท่าน
                        </span>
                      </div>
                      <h3 className="text-[13px] font-semibold text-[#1F2937] leading-snug line-clamp-2 group-hover:text-[#5668CD] transition-colors">
                        {cleanName}
                      </h3>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-1 border-t border-[#EEF0F7] pt-3 text-center tabular-nums">
                      <div>
                        <div className="text-sm font-bold text-[#7F91EE]">
                          {dept.publication_count.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-[#6B7280]">บทความ</div>
                      </div>
                      <div className="border-x border-[#EEF0F7]">
                        <div className="text-sm font-bold text-[#49AD9B]">
                          {dept.q1_count.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-[#6B7280]">Q1</div>
                      </div>
                      <div>
                        <div className="text-sm font-bold text-[#4B5563]">
                          {dept.project_count.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-[#6B7280]">ทุนวิจัย</div>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* =================================================================== */}
        {/* 7. URGENT GRANT EXTENSIONS (matches Awards 4-column card row)       */}
        {/*    IMPORTANT: Deep crimson #991B1B alert text preserved!            */}
        {/* =================================================================== */}
        <section>
          <div className="mb-8 text-center">
            <h2 className="font-heading text-2xl font-bold text-[#374151]">
              โครงการที่ขอขยายเวลาและเลยกำหนด
            </h2>
            <p className="mt-1 text-sm text-[#6B7280]">
              แจ้งเตือนติดตามการปิดทุนวิจัย
              {urgentTotal > 0 ? ` (ทั้งหมด ${urgentTotal.toLocaleString()} โครงการ)` : ""} •{" "}
              <Link
                href="/projects?status_group=EXTENDED"
                className="font-semibold text-[#5668CD] hover:underline"
              >
                ดูทั้งหมด →
              </Link>
            </p>
          </div>

          {feedsLoading && urgentProjects.length === 0 ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-48 rounded-md border border-[#E6E9F4] bg-white animate-pulse" />
              ))}
            </div>
          ) : urgentProjects.length === 0 ? (
            <div className="surface-card rounded-md px-6 py-10 text-center text-xs text-[#6B7280]">
              ไม่มีโครงการที่ขอขยายเวลาหรือเลยกำหนดในขณะนี้
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {urgentProjects.map((proj) => {
                const yearBe =
                  proj.fiscal_year && proj.fiscal_year < 2500
                    ? proj.fiscal_year + 543
                    : proj.fiscal_year;
                return (
                  <div
                    key={proj.id}
                    className="surface-card-hover flex flex-col justify-between rounded-md p-6 text-center"
                  >
                    <div className="space-y-2.5">
                      <h3 className="text-[13px] font-semibold text-[#1F2937] leading-snug line-clamp-3">
                        {proj.project_code ? `[${proj.project_code}] ` : ""}
                        {proj.title_th || "ไม่ระบุชื่อโครงการ"}
                      </h3>
                      <p className="text-xs text-[#6B7280] line-clamp-1">
                        {proj.department_name
                          ? proj.department_name.replace(/\s*\([A-Z]+\)$/, "")
                          : "ไม่ระบุหน่วยงาน"}
                        {yearBe ? ` • ปี ${yearBe}` : ""}
                      </p>
                      {proj.deadline_alert_text && (
                        <p className="inline-flex items-start justify-center gap-1 text-[11px] font-extrabold text-[#991B1B] leading-snug">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{proj.deadline_alert_text}</span>
                        </p>
                      )}
                    </div>

                    <Link
                      href={`/projects?projectId=${proj.id}`}
                      className="btn-primary mt-5 inline-flex w-full items-center justify-center rounded-sm px-4 py-2 text-xs font-semibold"
                    >
                      ดูรายละเอียดโครงการ
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* =================================================================== */}
        {/* 8. RECENT PUBLICATIONS (5 latest)                                   */}
        {/* =================================================================== */}
        <section className="surface-card rounded-md overflow-hidden">
          <div className="section-header-warm flex items-center justify-between px-6 py-4">
            <div className="section-accent-bar">
              <h2 className="font-heading text-base font-bold text-[#1F2937]">
                ผลงานตีพิมพ์ล่าสุดของคณะฯ
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                รายการบทความวารสารและประชุมวิชาการที่มีข้อมูลล่าสุดในฐานข้อมูล
              </p>
            </div>
            <Link
              href="/records"
              className="text-xs font-semibold text-[#5668CD] hover:underline shrink-0"
            >
              ดูทั้งหมด →
            </Link>
          </div>

          <div className="divide-y divide-[#EEF0F7]">
            {feedsLoading && recentPubs.length === 0 ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-14 rounded-sm bg-[#F5F6FB] animate-pulse" />
                ))}
              </div>
            ) : recentPubs.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-[#6B7280]">
                ยังไม่มีรายการผลงานตีพิมพ์ที่พร้อมแสดงผล
              </div>
            ) : (
              recentPubs.map((pub) => {
                const title = pub.title_en || pub.title_th || "ไม่ระบุชื่อบทความ";
                const primaryDept =
                  pub.departments?.find((d) => d.is_primary)?.name ||
                  pub.departments?.[0]?.name;
                return (
                  <div
                    key={pub.id}
                    className="px-6 py-4 hover:bg-[#F8F9FD] transition-colors"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[11px] mb-1.5">
                      {pub.quartile && (
                        <span
                          className={`rounded-sm border px-1.5 py-0.5 font-bold ${getQuartileBadgeStyle(
                            pub.quartile
                          )}`}
                        >
                          {pub.quartile}
                        </span>
                      )}
                      {primaryDept && (
                        <span className="rounded-sm border border-[#E6E9F4] bg-[#F5F6FB] px-2 py-0.5 text-[#5B6472] truncate max-w-56">
                          {primaryDept.replace(/\s*\([A-Z]+\)$/, "")}
                        </span>
                      )}
                      {pub.publication_year && (
                        <span className="ml-auto text-[#6B7280] tabular-nums">
                          พ.ศ. {pub.publication_year + 543}
                        </span>
                      )}
                    </div>

                    <Link
                      href={`/records?pubId=${pub.id}`}
                      className="block text-sm font-semibold text-[#1F2937] leading-snug hover:text-[#5668CD] transition-colors line-clamp-2"
                    >
                      {title}
                    </Link>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
                      <span className="truncate max-w-xl">
                        {pub.journal_name || "ไม่ระบุแหล่งตีพิมพ์"}
                        {pub.lead_researcher_name ? ` • ${pub.lead_researcher_name}` : ""}
                      </span>
                      {pub.doi && (
                        <a
                          href={pub.doi.startsWith("http") ? pub.doi : `https://doi.org/${pub.doi}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#49AD9B] hover:underline shrink-0"
                        >
                          <span>DOI</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* ===================================================================== */}
      {/* MODAL 1: CONFIGURE KPI TARGETS                                        */}
      {/* ===================================================================== */}
      {showTargetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-md rounded-md border border-[#E6E9F4] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E6E9F4] bg-[#F8F9FD] px-5 py-4">
              <h3 className="font-heading text-sm font-bold text-[#1F2937]">
                กำหนดเป้าหมายตัวชี้วัด ({selectedKpiYear === "ALL" ? "ทั้งหมดสะสม" : `ปีงบประมาณ ${selectedKpiYear}`})
              </h3>
              <button
                type="button"
                onClick={() => setShowTargetModal(false)}
                className="rounded-sm p-1 text-[#6B7280] hover:bg-[#ECEFFA] hover:text-[#1F2937]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTargets} className="p-5 space-y-4">
              {targetFormError && (
                <div className="rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {targetFormError}
                </div>
              )}

              <div>
                <label
                  htmlFor="target-scopus"
                  className="block text-xs font-semibold text-[#374151] mb-1"
                >
                  1. เป้าหมายตีพิมพ์ในฐานข้อมูล Scopus (เรื่อง)
                </label>
                <input
                  id="target-scopus"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="กรอกจำนวน เช่น 290"
                  value={editScopusTarget}
                  onChange={(e) => {
                    setEditScopusTarget(sanitizePositiveIntInput(e.target.value));
                    if (targetFormError) setTargetFormError(null);
                  }}
                  className="w-full rounded-sm border border-[#D3D8EA] px-3 py-2 text-sm text-[#1F2937] tabular-nums placeholder:text-slate-400 focus:border-[#7F91EE] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#6B7280]">เกณฑ์มาตรฐานแผนงานคณะ: 290 เรื่อง</p>
              </div>

              <div>
                <label
                  htmlFor="target-inter"
                  className="block text-xs font-semibold text-[#374151] mb-1"
                >
                  2. เป้าหมายความร่วมมือนานาชาติ (เรื่อง)
                </label>
                <input
                  id="target-inter"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="กรอกจำนวน เช่น 80"
                  value={editInterTarget}
                  onChange={(e) => {
                    setEditInterTarget(sanitizePositiveIntInput(e.target.value));
                    if (targetFormError) setTargetFormError(null);
                  }}
                  className="w-full rounded-sm border border-[#D3D8EA] px-3 py-2 text-sm text-[#1F2937] tabular-nums placeholder:text-slate-400 focus:border-[#7F91EE] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#6B7280]">เกณฑ์มาตรฐานแผนงานคณะ: 80 เรื่อง</p>
              </div>

              <div>
                <label
                  htmlFor="target-industry"
                  className="block text-xs font-semibold text-[#374151] mb-1"
                >
                  3. เป้าหมายความร่วมมือภาคอุตสาหกรรม (เรื่อง)
                </label>
                <input
                  id="target-industry"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="กรอกจำนวน เช่น 4"
                  value={editIndustryTarget}
                  onChange={(e) => {
                    setEditIndustryTarget(sanitizePositiveIntInput(e.target.value));
                    if (targetFormError) setTargetFormError(null);
                  }}
                  className="w-full rounded-sm border border-[#D3D8EA] px-3 py-2 text-sm text-[#1F2937] tabular-nums placeholder:text-slate-400 focus:border-[#7F91EE] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#6B7280]">เกณฑ์มาตรฐานแผนงานคณะ: 4 เรื่อง</p>
              </div>

              <div className="flex justify-end gap-2 border-t border-[#EEF0F7] pt-4">
                <button
                  type="button"
                  onClick={() => setShowTargetModal(false)}
                  className="rounded-sm border border-[#D3D8EA] bg-white px-4 py-2 text-xs font-medium text-[#374151] hover:bg-[#F5F6FB]"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSavingTargets}
                  className="btn-primary rounded-sm px-4 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {isSavingTargets ? "กำลังบันทึก..." : "บันทึกเป้าหมาย"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: PLAN DEPARTMENT DATA REPORT                                  */}
      {/* ===================================================================== */}
      {activeReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 sm:p-6">
          <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-md border border-[#E6E9F4] bg-white shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E9F4] bg-[#F8F9FD] px-6 py-4">
              <div>
                <h3 className="font-heading text-base font-bold text-[#1F2937]">
                  {activeReportModal === "scopus" &&
                    "ตัวชี้วัด 3.1 ทะเบียนผลงานตีพิมพ์ Scopus นำส่งฝ่ายแผนงาน"}
                  {activeReportModal === "international" &&
                    "ตัวชี้วัด 3.2 ทะเบียนผลงานความร่วมมือนานาชาติ นำส่งฝ่ายแผนงาน"}
                  {activeReportModal === "industry" &&
                    "ตัวชี้วัด 3.3 ทะเบียนผลงานความร่วมมือภาคอุตสาหกรรม นำส่งฝ่ายแผนงาน"}
                </h3>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  ปีงบประมาณ {selectedKpiYear} • ทั้งหมด {reportTotal.toLocaleString()} รายการ
                </p>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={apiUrl(
                    `/api/kpi/export?type=${activeReportModal}&year=${encodeURIComponent(
                      selectedKpiYear
                    )}`
                  )}
                  className="btn-mint inline-flex items-center gap-1.5 rounded-sm px-3.5 py-2 text-xs font-semibold"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>ส่งออก Excel (.xlsx)</span>
                </a>
                <button
                  type="button"
                  onClick={() => setActiveReportModal(null)}
                  className="rounded-sm p-1.5 text-[#6B7280] hover:bg-[#ECEFFA] hover:text-[#1F2937]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="border-b border-[#E6E9F4] bg-white px-6 py-3">
              <form onSubmit={handleReportSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={reportSearch}
                    onChange={(e) => setReportSearch(e.target.value)}
                    placeholder="ค้นหาชื่ออาจารย์ ชื่อบทความ ชื่อวารสาร หรือหน่วยงาน..."
                    className="w-full rounded-sm border border-[#D3D8EA] bg-white py-2 pl-9 pr-3 text-xs text-[#1F2937] placeholder-slate-400 focus:border-[#7F91EE] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="btn-primary rounded-sm px-4 py-2 text-xs font-semibold"
                >
                  ค้นหา
                </button>
              </form>
            </div>

            <div className="flex-1 overflow-auto p-6">
              {reportLoading ? (
                <div className="flex flex-col items-center justify-center py-20 space-y-2 text-xs text-[#6B7280]">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#7F91EE] border-t-transparent" />
                  <span>กำลังโหลดข้อมูลรายงาน...</span>
                </div>
              ) : reportItems.length === 0 ? (
                <div className="py-20 text-center text-xs text-[#6B7280]">
                  ไม่พบข้อมูลตามเงื่อนไขที่ค้นหา
                </div>
              ) : (
                <table className="w-full border-collapse border border-[#E6E9F4] text-left text-xs">
                  <thead>
                    <tr className="bg-[#EEF1FC] border-b border-[#E6E9F4] text-[#374151]">
                      <th className="w-12 border-r border-[#E6E9F4] px-3 py-2.5 text-center font-semibold">
                        ลำดับ
                      </th>
                      {activeReportModal === "scopus" && (
                        <>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            เจ้าของบทความ
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            ชื่อบทความ
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            วารสาร / งานประชุม
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 text-center font-semibold">
                            ฉบับ/ปีที่
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 text-center font-semibold">
                            เลขหน้า
                          </th>
                          <th className="px-3 py-2.5 font-semibold">ประเภท</th>
                        </>
                      )}
                      {activeReportModal === "international" && (
                        <>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            ชื่อบทความ
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            ชื่อวารสาร
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            อาจารย์ มจพ.
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            Inter Author
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            สังกัด/ที่อยู่ต่างชาติ
                          </th>
                          <th className="px-3 py-2.5 font-semibold">Publisher</th>
                        </>
                      )}
                      {activeReportModal === "industry" && (
                        <>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            เจ้าของบทความ
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            ชื่อบทความ / โครงการ
                          </th>
                          <th className="border-r border-[#E6E9F4] px-3 py-2.5 font-semibold">
                            วารสาร / รหัสโครงการ
                          </th>
                          <th className="px-3 py-2.5 font-semibold">หน่วยงานภาคอุตสาหกรรม</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F7]">
                    {reportItems.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-[#F8F9FD]">
                        <td className="border-r border-[#E6E9F4] px-3 py-2.5 text-center font-mono text-[#6B7280]">
                          {idx + 1}
                        </td>
                        {activeReportModal === "scopus" && (
                          <>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 font-medium text-[#1F2937]">
                              {item.author_name}
                            </td>
                            <td className="max-w-xs border-r border-[#E6E9F4] px-3 py-2.5 text-[#374151]">
                              {item.title}
                            </td>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 text-[#6B7280]">
                              {item.journal_conference}
                            </td>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 text-center font-mono text-[#6B7280]">
                              {item.issue}/{item.volume}
                            </td>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 text-center font-mono text-[#6B7280]">
                              {item.pages}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-block rounded-sm px-2 py-0.5 text-[11px] font-medium ${
                                  item.category?.includes("วารสาร")
                                    ? "bg-[#F1F3FE] text-[#5668CD]"
                                    : "bg-[#EFFAF8] text-[#2F8B7A]"
                                }`}
                              >
                                {item.category}
                              </span>
                            </td>
                          </>
                        )}
                        {activeReportModal === "international" && (
                          <>
                            <td className="max-w-xs border-r border-[#E6E9F4] px-3 py-2.5 font-medium text-[#1F2937]">
                              {item.title}
                            </td>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 text-[#6B7280]">
                              {item.journal}
                            </td>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 font-medium text-[#1F2937]">
                              {item.lead_author}
                            </td>
                            <td className="max-w-xs border-r border-[#E6E9F4] px-3 py-2.5 italic text-[#4B5563]">
                              {item.inter_author}
                            </td>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 text-[#6B7280]">
                              {item.inter_address}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-[#2F8B7A]">
                              {item.publisher}
                            </td>
                          </>
                        )}
                        {activeReportModal === "industry" && (
                          <>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 font-medium text-[#1F2937]">
                              {item.lead_author}
                            </td>
                            <td className="max-w-xs border-r border-[#E6E9F4] px-3 py-2.5 text-[#374151]">
                              {item.title}
                            </td>
                            <td className="border-r border-[#E6E9F4] px-3 py-2.5 text-[#6B7280]">
                              {item.journal}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-[#5668CD]">
                              {item.industry_org}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#E6E9F4] bg-[#F8F9FD] px-6 py-3 text-xs text-[#6B7280]">
              <span>แสดงตัวอย่าง 50 รายการแรก (ไฟล์ Excel ส่งออกข้อมูลครบทุกรายการ)</span>
              <button
                type="button"
                onClick={() => setActiveReportModal(null)}
                className="rounded-sm border border-[#D3D8EA] bg-white px-4 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F5F6FB]"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
