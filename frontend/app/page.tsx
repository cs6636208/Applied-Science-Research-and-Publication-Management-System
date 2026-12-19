"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  Clock,
  Download,
  FileDown,
  FileSpreadsheet,
  FolderKanban,
  Search,
  SlidersHorizontal,
  UploadCloud,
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

export default function HomePage() {
  const router = useRouter();
  const [stats, setStats] = useState<StatsSummary | null>(() => getCached<StatsSummary>("stats"));
  const [kpiData, setKpiData] = useState<KpiData | null>(() => getCached<KpiData>("kpi:2569"));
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

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchGeneralStats(Boolean(getCached<StatsSummary>("stats")));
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

  const totalPubs = stats?.total_publications ?? 0;
  const totalGrants = stats?.total_projects ?? 0;
  const totalResearchers = stats?.total_researchers ?? 0;
  const q1Count = stats?.quartile_distribution?.["Q1"] ?? 0;
  const q1Percentage = totalPubs > 0 ? Math.round((q1Count / totalPubs) * 100) : 0;

  const scopusPercent = kpiData?.scopus?.percent ?? 0;
  const scopusAchieved = scopusPercent >= 100;
  const internationalPercent = kpiData?.international?.percent ?? 0;
  const internationalAchieved = internationalPercent >= 100;
  const industryPercent = kpiData?.industry?.percent ?? 0;
  const industryAchieved = industryPercent >= 100;

  return (
    <main className="flex-1 bg-transparent text-gray-900">
      {/* ===================================================================== */}
      {/* 1. INSTITUTIONAL HEADER BANNER WITH KMUTNB CAMPUS PHOTO               */}
      {/* ===================================================================== */}
      <section
        className={`relative flex min-h-[380px] sm:min-h-[430px] lg:min-h-[480px] xl:min-h-[520px] items-center bg-gray-900 shadow-[inset_0_-24px_40px_-20px_rgba(0,0,0,0.45)] ${
          heroSearchOpen ? "z-40" : "z-10"
        }`}
      >
        {/* Background Campus Image clipped cleanly without trapping search dropdown */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src="/kmutnb-campus-banner.jpg"
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover object-[center_44%] scale-[1.02] blur-[1px] brightness-[0.74]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(15, 23, 42, 0.58) 0%, rgba(17, 24, 39, 0.70) 52%, rgba(15, 23, 42, 0.78) 100%)",
            }}
          />
        </div>

        <div className="relative z-10 w-full mx-auto max-w-4xl px-4 pt-16 pb-24 sm:px-6 sm:pt-20 sm:pb-28 lg:px-8 lg:pt-24 lg:pb-32 text-center">
          <div className="space-y-5">
            <div>
              <p className="text-xs sm:text-sm font-semibold tracking-wide text-amber-300">
                มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ • คณะวิทยาศาสตร์ประยุกต์
              </p>
              <h1 className="mt-2 font-heading text-2xl sm:text-3xl lg:text-[36px] font-bold tracking-tight text-white leading-snug drop-shadow-xs">
                ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm lg:text-base text-gray-200">
                Faculty of Applied Science Research and Publication Management System
              </p>
            </div>

            {/* Integrated Centered Instant Search Bar (0ms On-Click Popover) */}
            <form ref={heroSearchRef} onSubmit={handleGlobalSearch} className="relative mx-auto max-w-2xl">
              <div className="flex overflow-hidden rounded-xl border border-white/30 bg-white shadow-[0_14px_34px_-8px_rgba(0,0,0,0.42)] focus-within:border-[#EA580C] focus-within:ring-2 focus-within:ring-orange-400/40 transition">
                <div className="relative flex flex-1 items-center">
                  <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#C2410C]" />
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
                    className="w-full bg-transparent py-3.5 pl-10 pr-8 text-sm text-gray-900 placeholder-gray-400 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                      aria-label="ล้างคำค้นหา"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="btn-primary px-6 py-3.5 text-sm font-semibold shrink-0"
                >
                  สืบค้น
                </button>
              </div>

              {/* Instant Dropdown Results */}
              {heroSearchOpen && heroInstantSearch && heroInstantSearch.results.length > 0 && (
                <div className="surface-float absolute left-0 right-0 top-full mt-2 z-50 overflow-hidden rounded-2xl text-left animate-[fadeIn_100ms_ease-out]">
                  <div className="flex items-center justify-between border-b border-gray-100 bg-gray-50/90 px-4 py-2 text-[11px]">
                    <span className="font-semibold text-gray-600">
                      {searchQuery.trim()
                        ? `ผลการสืบค้นเบื้องต้น (${heroInstantSearch.totalMatches.toLocaleString()} รายการ)`
                        : "รายการแนะนำและทางลัดสืบค้นข้อมูลงานวิจัย"}
                    </span>
                    <span className="text-gray-400">คลิกเพื่อเปิดดูรายละเอียด</span>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-gray-100 bg-white">
                    {heroInstantSearch.results.map((doc: InstantSearchDoc, idx: number) => (
                      <button
                        key={`${doc.type}-${doc.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          setHeroSearchOpen(false);
                          router.push(doc.href);
                        }}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-orange-50/70 transition"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-[#C2410C]">
                          {doc.type === "publication" ? (
                            <BookOpen className="h-3.5 w-3.5" />
                          ) : doc.type === "project" ? (
                            <FolderKanban className="h-3.5 w-3.5 text-[#D97706]" />
                          ) : doc.type === "researcher" ? (
                            <Users className="h-3.5 w-3.5 text-[#15803D]" />
                          ) : (
                            <Building2 className="h-3.5 w-3.5 text-sky-700" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-gray-900">
                            {doc.title}
                          </p>
                          {doc.subtitle && (
                            <p className="truncate text-[11px] text-gray-500">{doc.subtitle}</p>
                          )}
                        </div>
                        <span className="shrink-0 rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-bold text-gray-700">
                          {doc.badge}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-gray-200">
                <span className="text-gray-300">เข้าถึงด่วน:</span>
                <Link href="/dashboard" className="font-medium text-white hover:text-amber-300 transition">
                  แดชบอร์ดภาพรวม
                </Link>
                <Link href="/records" className="font-medium text-white hover:text-amber-300 transition">
                  ทะเบียนผลงานตีพิมพ์
                </Link>
                <Link href="/projects" className="font-medium text-white hover:text-amber-300 transition">
                  ทะเบียนทุนวิจัย
                </Link>
                <Link href="/researchers" className="font-medium text-white hover:text-amber-300 transition">
                  ทำเนียบนักวิจัย
                </Link>
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 2. FLOATING OVERLAPPING SUMMARY METRICS BAR UNDER BANNER              */}
      {/* ===================================================================== */}
      <section className="relative z-20 -mt-11 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Link
              href="/records"
              className="surface-card-hover surface-float group rounded-xl border-t-[3px] border-t-[#EA580C] p-4 sm:p-5 text-center hover:border-orange-300 hover:border-t-[#EA580C]"
            >
              <div className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-gray-600">
                <span className="h-2 w-2 rounded-full bg-[#EA580C] shadow-[0_0_0_3px_rgba(234,88,12,0.14)]" />
                <span>ผลงานตีพิมพ์ทั้งหมด</span>
              </div>
              <div className="mt-2 font-heading text-2xl sm:text-3xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : totalPubs.toLocaleString()}
              </div>
              <p className="mt-1 text-[11px] text-gray-500 group-hover:text-[#C2410C] transition">
                Publication &amp; Proceeding
              </p>
            </Link>

            <Link
              href="/projects"
              className="surface-card-hover surface-float group rounded-xl border-t-[3px] border-t-[#D97706] p-4 sm:p-5 text-center hover:border-amber-300 hover:border-t-[#D97706]"
            >
              <div className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-gray-600">
                <span className="h-2 w-2 rounded-full bg-[#D97706] shadow-[0_0_0_3px_rgba(217,119,6,0.14)]" />
                <span>โครงการทุนวิจัย</span>
              </div>
              <div className="mt-2 font-heading text-2xl sm:text-3xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : totalGrants.toLocaleString()}
              </div>
              <p className="mt-1 text-[11px] text-gray-500 group-hover:text-[#B45309] transition">
                ทุนภายในและภายนอก
              </p>
            </Link>

            <Link
              href="/researchers"
              className="surface-card-hover surface-float group rounded-xl border-t-[3px] border-t-[#15803D] p-4 sm:p-5 text-center hover:border-emerald-300 hover:border-t-[#15803D]"
            >
              <div className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-gray-600">
                <span className="h-2 w-2 rounded-full bg-[#15803D] shadow-[0_0_0_3px_rgba(21,128,61,0.14)]" />
                <span>คณาจารย์และนักวิจัย</span>
              </div>
              <div className="mt-2 font-heading text-2xl sm:text-3xl font-bold text-gray-900 tabular-nums">
                {loading ? "—" : totalResearchers.toLocaleString()}
              </div>
              <p className="mt-1 text-[11px] text-gray-500 group-hover:text-[#15803D] transition">
                ทำเนียบนักวิจัยคณะฯ
              </p>
            </Link>

            <Link
              href="/records"
              className="surface-card-hover surface-float group rounded-xl border-t-[3px] border-t-[#DC2626] p-4 sm:p-5 text-center hover:border-red-300 hover:border-t-[#DC2626]"
            >
              <div className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-gray-600">
                <span className="h-2 w-2 rounded-full bg-[#DC2626] shadow-[0_0_0_3px_rgba(220,38,38,0.14)]" />
                <span>ผลงานระดับ Tier Q1</span>
              </div>
              <div className="mt-2 flex items-baseline justify-center gap-1.5">
                <span className="font-heading text-2xl sm:text-3xl font-bold text-gray-900 tabular-nums">
                  {loading ? "—" : q1Count.toLocaleString()}
                </span>
                <span className="text-xs font-semibold text-[#15803D] tabular-nums">
                  ({q1Percentage}%)
                </span>
              </div>
              <p className="mt-1 text-[11px] text-gray-500">
                สัดส่วนบทความควอไทล์ที่ 1
              </p>
            </Link>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* MAIN BODY                                                             */}
      {/* ===================================================================== */}
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
        {/* Offline Notice (clean inline banner) */}
        {apiOffline && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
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
                fetchGeneralStats();
                fetchKpiStats(selectedKpiYear);
              }}
              className="shrink-0 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100/60 transition"
            >
              เชื่อมต่อใหม่
            </button>
          </div>
        )}

        {/* =================================================================== */}
        {/* 2. PLAN KPI TARGETS SECTION                                         */}
        {/* =================================================================== */}
        <section
          id="kpi-section"
          className="surface-card scroll-mt-24 rounded-xl overflow-hidden"
        >
          <div className="section-header-warm flex flex-col gap-4 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="section-accent-bar">
              <h2 className="font-heading text-base font-bold text-gray-900">
                ตัวชี้วัดและเป้าหมายตามแผนปฏิบัติราชการ (Plan KPI Targets)
              </h2>
              <p className="mt-0.5 text-xs text-gray-500">
                ติดตามผลการดำเนินงานด้านวิจัย 3 ตัวชี้วัดหลัก พร้อมตรวจสอบและส่งออกรายงานนำส่งฝ่ายแผนงาน
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs">
                <span className="text-gray-500">ปีงบประมาณ</span>
                <select
                  value={selectedKpiYear}
                  onChange={(e) => setSelectedKpiYear(e.target.value)}
                  className="bg-transparent font-semibold text-gray-900 focus:outline-none cursor-pointer"
                >
                  <option value="2569">พ.ศ. 2569</option>
                  <option value="2568">พ.ศ. 2568</option>
                  <option value="2567">พ.ศ. 2567</option>
                  <option value="2566">พ.ศ. 2566</option>
                  <option value="2565">พ.ศ. 2565</option>
                  <option value="ALL">ทั้งหมด (สะสม)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={openTargetModal}
                className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-gray-500" />
                <span>กำหนดเป้าหมาย</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 divide-y divide-gray-200 md:grid-cols-3 md:divide-y-0 md:divide-x">
            {/* KPI 3.1 Scopus */}
            <div className="flex flex-col justify-between p-6 space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#C2410C]">ตัวชี้วัด 3.1 • Scopus</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      scopusAchieved
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {scopusAchieved ? <Check className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                    {scopusAchieved ? "บรรลุเป้า" : "กำลังดำเนินการ"}
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-gray-900">
                    บทความตีพิมพ์ในฐานข้อมูล Scopus
                  </h3>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-heading text-3xl font-bold text-gray-900 tabular-nums">
                      {(kpiData?.scopus?.current ?? 0).toLocaleString()}
                    </span>
                    <span className="text-xs text-gray-500 tabular-nums">
                      / {(kpiData?.targets?.scopus ?? 290).toLocaleString()} เรื่อง
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        scopusAchieved ? "bg-[#15803D]" : "bg-[#EA580C]"
                      }`}
                      style={{ width: `${Math.min(100, scopusPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-gray-500">
                    <span>ความคืบหน้า</span>
                    <span className="font-semibold text-gray-700 tabular-nums">
                      {scopusPercent}%
                    </span>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 rounded-md bg-gray-50 p-3 text-xs">
                  <div>
                    <dt className="text-[11px] text-gray-500">วารสาร (Article)</dt>
                    <dd className="mt-0.5 font-semibold text-gray-900 tabular-nums">
                      {(kpiData?.scopus?.article_count ?? 0).toLocaleString()} เรื่อง
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-gray-500">ประชุมวิชาการ</dt>
                    <dd className="mt-0.5 font-semibold text-gray-900 tabular-nums">
                      {(kpiData?.scopus?.proceeding_count ?? 0).toLocaleString()} เรื่อง
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => openReportModal("scopus")}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-gray-500" />
                  <span>ดูรายการนำส่ง</span>
                </button>
                <a
                  href={apiUrl(`/api/kpi/export?type=scopus&year=${encodeURIComponent(selectedKpiYear)}`)}
                  title="ส่งออกไฟล์ Excel"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-600/20 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D] hover:bg-emerald-100 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Excel</span>
                </a>
              </div>
            </div>

            {/* KPI 3.2 International */}
            <div className="flex flex-col justify-between p-6 space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#B91C1C]">
                    ตัวชี้วัด 3.2 • นานาชาติ
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      internationalAchieved
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {internationalAchieved ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                    {internationalAchieved ? "บรรลุเป้า" : "กำลังดำเนินการ"}
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-gray-900">
                    ความร่วมมือกับนักวิจัยต่างประเทศ
                  </h3>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-heading text-3xl font-bold text-gray-900 tabular-nums">
                      {(kpiData?.international?.current ?? 0).toLocaleString()}
                    </span>
                    <span className="text-xs text-gray-500 tabular-nums">
                      / {(kpiData?.targets?.international ?? 80).toLocaleString()} เรื่อง
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        internationalAchieved ? "bg-[#15803D]" : "bg-[#DC2626]"
                      }`}
                      style={{ width: `${Math.min(100, internationalPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-gray-500">
                    <span>ความคืบหน้า</span>
                    <span className="font-semibold text-gray-700 tabular-nums">
                      {internationalPercent}%
                    </span>
                  </div>
                </div>

                <p className="rounded-md bg-gray-50 p-3 text-[11px] leading-relaxed text-gray-600">
                  เกณฑ์ฝ่ายแผนงาน: พิจารณาจากบทความร่วมกับบุคลากรสังกัดองค์กรต่างประเทศ พร้อมชื่อ Inter Author และสำนักพิมพ์
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => openReportModal("international")}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-gray-500" />
                  <span>ดูรายการนำส่ง</span>
                </button>
                <a
                  href={apiUrl(
                    `/api/kpi/export?type=international&year=${encodeURIComponent(selectedKpiYear)}`
                  )}
                  title="ส่งออกไฟล์ Excel"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-600/20 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D] hover:bg-emerald-100 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Excel</span>
                </a>
              </div>
            </div>

            {/* KPI 3.3 Industry */}
            <div className="flex flex-col justify-between p-6 space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#15803D]">
                    ตัวชี้วัด 3.3 • ภาคอุตสาหกรรม
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      industryAchieved
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {industryAchieved ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                    {industryAchieved ? "บรรลุเป้า" : "กำลังดำเนินการ"}
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-gray-900">
                    ความร่วมมือกับภาคอุตสาหกรรม
                  </h3>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-heading text-3xl font-bold text-gray-900 tabular-nums">
                      {(kpiData?.industry?.current ?? 0).toLocaleString()}
                    </span>
                    <span className="text-xs text-gray-500 tabular-nums">
                      / {(kpiData?.targets?.industry ?? 4).toLocaleString()} เรื่อง
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#15803D] transition-all duration-500"
                      style={{ width: `${Math.min(100, industryPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-gray-500">
                    <span>ความคืบหน้า</span>
                    <span className="font-semibold text-gray-700 tabular-nums">
                      {industryPercent}%
                    </span>
                  </div>
                </div>

                <p className="rounded-md bg-gray-50 p-3 text-[11px] leading-relaxed text-gray-600">
                  เกณฑ์ฝ่ายแผนงาน: บทความตีพิมพ์และโครงการที่ร่วมมือกับหน่วยงานภาครัฐและภาคเอกชนทั้งในและต่างประเทศ
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => openReportModal("industry")}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-gray-500" />
                  <span>ดูรายการนำส่ง</span>
                </button>
                <a
                  href={apiUrl(`/api/kpi/export?type=industry&year=${encodeURIComponent(selectedKpiYear)}`)}
                  title="ส่งออกไฟล์ Excel"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-600/20 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D] hover:bg-emerald-100 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Excel</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* 3. BOTTOM WORKSPACE: GRANT CATEGORIES + QUICK ACTIONS               */}
        {/* =================================================================== */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Structured Grant Classification */}
          <section className="surface-card lg:col-span-7 rounded-xl overflow-hidden">
            <div className="section-header-warm flex items-center justify-between px-6 py-4">
              <div className="section-accent-bar">
                <h2 className="font-heading text-base font-bold text-gray-900">
                  หมวดหมู่ทุนอุดหนุนการวิจัย
                </h2>
                <p className="mt-0.5 text-xs text-gray-500">
                  เลือกกรองโครงการวิจัยตามแหล่งทุนภายในคณะฯ และหน่วยงานภายนอก
                </p>
              </div>
              <Link
                href="/projects"
                className="text-xs font-medium text-[#C2410C] hover:underline shrink-0"
              >
                ดูทั้งหมด →
              </Link>
            </div>

            <div className="divide-y divide-gray-100">
              <div className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900">
                    1. ทุนวิจัยภายในมหาวิทยาลัยและคณะวิทยาศาสตร์ประยุกต์
                  </h3>
                  <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                    ทุนภายใน
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {["FF", "New", "Know", "Basic", "PHD", "PostDoc"].map((tag) => (
                    <Link
                      key={tag}
                      href={`/projects?tag=${encodeURIComponent(tag)}`}
                      className="rounded-md border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-orange-300 hover:bg-orange-50 hover:text-[#C2410C] transition"
                    >
                      {tag}
                    </Link>
                  ))}
                  <Link
                    href="/projects?tag=sci-"
                    className="rounded-md border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-medium text-[#C2410C] hover:bg-orange-100 transition"
                  >
                    ทุนวิจัยคณะวิทยาศาสตร์ประยุกต์ (Sci. Applied Grant)
                  </Link>
                </div>
              </div>

              <div className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900">
                    2. ทุนวิจัยภายนอกคณะวิทยาศาสตร์ประยุกต์
                  </h3>
                  <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                    ทุนภายนอก
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "หน่วยงานภาครัฐ (วช. / บพข. / สกสว.)", query: "วิจัย" },
                    { label: "บริษัทเอกชน (Private Company)", query: "บริษัท" },
                    { label: "ภาคอุตสาหกรรม (Industry)", query: "อุตสาหกรรม" },
                  ].map((item) => (
                    <Link
                      key={item.label}
                      href={`/projects?source=EXTERNAL&tag=${encodeURIComponent(item.query)}`}
                      className="rounded-md border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-[#15803D] transition"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Right: Clean Operational Menu List */}
          <section className="surface-card lg:col-span-5 rounded-xl overflow-hidden">
            <div className="section-header-warm px-6 py-4">
              <div className="section-accent-bar">
                <h2 className="font-heading text-base font-bold text-gray-900">
                  งานปฏิบัติการส่วนงานวิจัย
                </h2>
                <p className="mt-0.5 text-xs text-gray-500">
                  ทางลัดสำหรับจัดการทะเบียนข้อมูลและนำเข้าชุดข้อมูล
                </p>
              </div>
            </div>

            <div className="divide-y divide-gray-100">
              <Link
                href="/records"
                className="group flex items-center justify-between gap-4 px-6 py-4 hover:bg-gray-50 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <BookOpen className="h-4 w-4 text-[#EA580C] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-gray-900 group-hover:text-[#C2410C]">
                      จัดการทะเบียนผลงานตีพิมพ์
                    </div>
                    <div className="text-xs text-gray-500 truncate">
                      เพิ่ม แก้ไข กรองตามภาควิชา Quartile และ SDG
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-gray-400 group-hover:text-[#C2410C] shrink-0" />
              </Link>

              <Link
                href="/projects"
                className="group flex items-center justify-between gap-4 px-6 py-4 hover:bg-gray-50 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FolderKanban className="h-4 w-4 text-[#D97706] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-gray-900 group-hover:text-[#C2410C]">
                      ตรวจสอบสถานะโครงการทุนวิจัย
                    </div>
                    <div className="text-xs text-gray-500 truncate">
                      ติดตามงบประมาณ เลขที่สัญญา และปีงบประมาณ
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-gray-400 group-hover:text-[#C2410C] shrink-0" />
              </Link>

              <Link
                href="/researchers"
                className="group flex items-center justify-between gap-4 px-6 py-4 hover:bg-gray-50 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Users className="h-4 w-4 text-[#DC2626] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-gray-900 group-hover:text-[#C2410C]">
                      สืบค้นประวัติผลงานรายนักวิจัย
                    </div>
                    <div className="text-xs text-gray-500 truncate">
                      ดูสรุปสัดส่วน Q1–Q4 และรายชื่อบทความรายบุคคล
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-gray-400 group-hover:text-[#C2410C] shrink-0" />
              </Link>

              <Link
                href="/upload"
                className="group flex items-center justify-between gap-4 px-6 py-4 hover:bg-gray-50 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <UploadCloud className="h-4 w-4 text-[#15803D] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-gray-900 group-hover:text-[#15803D]">
                      นำเข้าชุดข้อมูลจากไฟล์ Excel
                    </div>
                    <div className="text-xs text-gray-500 truncate">
                      อัปโหลดไฟล์ .xlsx จากระบบวิจัย มจพ. และส่วนงานวิจัย
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-gray-400 group-hover:text-[#15803D] shrink-0" />
              </Link>
            </div>
          </section>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MODAL 1: CONFIGURE KPI TARGETS                                        */}
      {/* ===================================================================== */}
      {showTargetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4">
          <div className="w-full max-w-md rounded-lg border border-gray-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <h3 className="font-heading text-sm font-bold text-gray-900">
                กำหนดเป้าหมายตัวชี้วัด ({selectedKpiYear === "ALL" ? "ทั้งหมดสะสม" : `ปีงบประมาณ ${selectedKpiYear}`})
              </h3>
              <button
                type="button"
                onClick={() => setShowTargetModal(false)}
                className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTargets} className="p-5 space-y-4">
              {targetFormError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {targetFormError}
                </div>
              )}

              <div>
                <label
                  htmlFor="target-scopus"
                  className="block text-xs font-semibold text-gray-700 mb-1"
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
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 tabular-nums placeholder:text-gray-400 focus:border-[#C2410C] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-gray-500">เกณฑ์มาตรฐานแผนงานคณะ: 290 เรื่อง</p>
              </div>

              <div>
                <label
                  htmlFor="target-inter"
                  className="block text-xs font-semibold text-gray-700 mb-1"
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
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 tabular-nums placeholder:text-gray-400 focus:border-[#C2410C] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-gray-500">เกณฑ์มาตรฐานแผนงานคณะ: 80 เรื่อง</p>
              </div>

              <div>
                <label
                  htmlFor="target-industry"
                  className="block text-xs font-semibold text-gray-700 mb-1"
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
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 tabular-nums placeholder:text-gray-400 focus:border-[#C2410C] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-gray-500">เกณฑ์มาตรฐานแผนงานคณะ: 4 เรื่อง</p>
              </div>

              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowTargetModal(false)}
                  className="rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSavingTargets}
                  className="rounded-md bg-[#C2410C] px-4 py-2 text-xs font-medium text-white hover:bg-[#9A3412] disabled:opacity-50"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4 sm:p-6">
          <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-6 py-4">
              <div>
                <h3 className="font-heading text-base font-bold text-gray-900">
                  {activeReportModal === "scopus" &&
                    "ตัวชี้วัด 3.1 ทะเบียนผลงานตีพิมพ์ Scopus นำส่งฝ่ายแผนงาน"}
                  {activeReportModal === "international" &&
                    "ตัวชี้วัด 3.2 ทะเบียนผลงานความร่วมมือนานาชาติ นำส่งฝ่ายแผนงาน"}
                  {activeReportModal === "industry" &&
                    "ตัวชี้วัด 3.3 ทะเบียนผลงานความร่วมมือภาคอุตสาหกรรม นำส่งฝ่ายแผนงาน"}
                </h3>
                <p className="mt-0.5 text-xs text-gray-500">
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
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#15803D] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#166534] transition"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>ส่งออก Excel (.xlsx)</span>
                </a>
                <button
                  type="button"
                  onClick={() => setActiveReportModal(null)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="border-b border-gray-200 bg-gray-50 px-6 py-3">
              <form onSubmit={handleReportSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    type="text"
                    value={reportSearch}
                    onChange={(e) => setReportSearch(e.target.value)}
                    placeholder="ค้นหาชื่ออาจารย์ ชื่อบทความ ชื่อวารสาร หรือหน่วยงาน..."
                    className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-xs text-gray-900 placeholder-gray-400 focus:border-[#C2410C] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-md bg-[#C2410C] px-4 py-2 text-xs font-medium text-white hover:bg-[#9A3412]"
                >
                  ค้นหา
                </button>
              </form>
            </div>

            <div className="flex-1 overflow-auto p-6">
              {reportLoading ? (
                <div className="flex flex-col items-center justify-center py-20 space-y-2 text-xs text-gray-500">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#C2410C] border-t-transparent" />
                  <span>กำลังโหลดข้อมูลรายงาน...</span>
                </div>
              ) : reportItems.length === 0 ? (
                <div className="py-20 text-center text-xs text-gray-500">
                  ไม่พบข้อมูลตามเงื่อนไขที่ค้นหา
                </div>
              ) : (
                <table className="w-full border-collapse border border-gray-200 text-left text-xs">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-gray-700">
                      <th className="w-12 border-r border-gray-200 px-3 py-2.5 text-center font-semibold">
                        ลำดับ
                      </th>
                      {activeReportModal === "scopus" && (
                        <>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            เจ้าของบทความ
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            ชื่อบทความ
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            วารสาร / งานประชุม
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 text-center font-semibold">
                            ฉบับ/ปีที่
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 text-center font-semibold">
                            เลขหน้า
                          </th>
                          <th className="px-3 py-2.5 font-semibold">ประเภท</th>
                        </>
                      )}
                      {activeReportModal === "international" && (
                        <>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            ชื่อบทความ
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            ชื่อวารสาร
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            อาจารย์ มจพ.
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            Inter Author
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            สังกัด/ที่อยู่ต่างชาติ
                          </th>
                          <th className="px-3 py-2.5 font-semibold">Publisher</th>
                        </>
                      )}
                      {activeReportModal === "industry" && (
                        <>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            เจ้าของบทความ
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            ชื่อบทความ / โครงการ
                          </th>
                          <th className="border-r border-gray-200 px-3 py-2.5 font-semibold">
                            วารสาร / รหัสโครงการ
                          </th>
                          <th className="px-3 py-2.5 font-semibold">หน่วยงานภาคอุตสาหกรรม</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {reportItems.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-gray-50/80">
                        <td className="border-r border-gray-200 px-3 py-2.5 text-center font-mono text-gray-500">
                          {idx + 1}
                        </td>
                        {activeReportModal === "scopus" && (
                          <>
                            <td className="border-r border-gray-200 px-3 py-2.5 font-medium text-gray-900">
                              {item.author_name}
                            </td>
                            <td className="max-w-xs border-r border-gray-200 px-3 py-2.5 text-gray-800">
                              {item.title}
                            </td>
                            <td className="border-r border-gray-200 px-3 py-2.5 text-gray-600">
                              {item.journal_conference}
                            </td>
                            <td className="border-r border-gray-200 px-3 py-2.5 text-center font-mono text-gray-600">
                              {item.issue}/{item.volume}
                            </td>
                            <td className="border-r border-gray-200 px-3 py-2.5 text-center font-mono text-gray-600">
                              {item.pages}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                                  item.category?.includes("วารสาร")
                                    ? "bg-orange-50 text-[#C2410C]"
                                    : "bg-amber-50 text-amber-800"
                                }`}
                              >
                                {item.category}
                              </span>
                            </td>
                          </>
                        )}
                        {activeReportModal === "international" && (
                          <>
                            <td className="max-w-xs border-r border-gray-200 px-3 py-2.5 font-medium text-gray-900">
                              {item.title}
                            </td>
                            <td className="border-r border-gray-200 px-3 py-2.5 text-gray-600">
                              {item.journal}
                            </td>
                            <td className="border-r border-gray-200 px-3 py-2.5 font-medium text-gray-900">
                              {item.lead_author}
                            </td>
                            <td className="max-w-xs border-r border-gray-200 px-3 py-2.5 italic text-gray-700">
                              {item.inter_author}
                            </td>
                            <td className="border-r border-gray-200 px-3 py-2.5 text-gray-600">
                              {item.inter_address}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-[#15803D]">
                              {item.publisher}
                            </td>
                          </>
                        )}
                        {activeReportModal === "industry" && (
                          <>
                            <td className="border-r border-gray-200 px-3 py-2.5 font-medium text-gray-900">
                              {item.lead_author}
                            </td>
                            <td className="max-w-xs border-r border-gray-200 px-3 py-2.5 text-gray-800">
                              {item.title}
                            </td>
                            <td className="border-r border-gray-200 px-3 py-2.5 text-gray-600">
                              {item.journal}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-[#C2410C]">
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

            <div className="flex items-center justify-between border-t border-gray-200 bg-gray-50 px-6 py-3 text-xs text-gray-500">
              <span>แสดงตัวอย่าง 50 รายการแรก (ไฟล์ Excel ส่งออกข้อมูลครบทุกรายการ)</span>
              <button
                type="button"
                onClick={() => setActiveReportModal(null)}
                className="rounded-md border border-gray-300 bg-white px-4 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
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
