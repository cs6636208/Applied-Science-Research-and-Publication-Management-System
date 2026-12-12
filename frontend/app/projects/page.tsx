"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FolderKanban,
  Search,
  User,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

type ProjectResearcher = {
  researcher_id: number;
  prefix_title?: string | null;
  full_name_th: string;
  full_name_en?: string | null;
  academic_position?: string | null;
  department_name?: string | null;
  role: string;
};

type Project = {
  id: number;
  project_code: string | null;
  title_th: string | null;
  title_en: string | null;
  project_type: string | null;
  fiscal_year: number | null;
  start_date: string | null;
  end_date: string | null;
  budget: string | null;
  status: string | null;
  funding_source_name: string | null;
  funding_source_type: string | null;
  researchers: ProjectResearcher[];
};

type ProjectDetail = Project & {
  source_file?: string | null;
  source_sheet?: string | null;
  source_row_number?: number | null;
  source_raw_data?: Record<string, unknown> | null;
};

const FISCAL_YEARS = [2569, 2568, 2567, 2566, 2565, 2564];
const INTERNAL_TAGS = ["FF", "New", "Know", "Basic", "PHD", "PostDoc", "sci-"];
const EXTERNAL_TAGS = [
  { label: "ภาครัฐ (วช./อว./บพข.)", key: "วิจัย" },
  { label: "บริษัทเอกชน", key: "บริษัท" },
  { label: "ภาคอุตสาหกรรม", key: "อุตสาหกรรม" },
];

const WORKFLOW_STEPS = [
  { key: "disburse", label: "เบิกงบประมาณ" },
  { key: "progress", label: "รายงานความก้าวหน้า" },
  { key: "final", label: "ส่งรายงานฉบับสมบูรณ์" },
  { key: "closed", label: "ปิดโครงการ" },
];

function getWorkflowStepIndex(status?: string | null, rawData?: Record<string, unknown> | null): number {
  const statusText = (status || "").toLowerCase();
  const hasClosedDate = Boolean(
    rawData &&
      Object.entries(rawData).some(
        ([k, v]) => k.includes("วันที่ปิดทุน") && v !== null && String(v).trim() !== ""
      )
  );
  // "สิ้นสุดสัญญา" (Contract End Date) is NOT "ปิดทุน" (Closed Grant).
  if (statusText.includes("ยังไม่ปิดทุน") || statusText.includes("ขยายเวลา")) {
    return 1;
  }
  if (
    statusText.includes("ปิดทุน") ||
    statusText.includes("ปิดโครงการ") ||
    statusText.includes("เสร็จสิ้น") ||
    hasClosedDate
  ) {
    return 3;
  }
  if (statusText.includes("ฉบับสมบูรณ์") || statusText.includes("ส่งเล่ม") || statusText.includes("ตีพิมพ์")) {
    return 2;
  }
  if (statusText.includes("ความก้าวหน้า") || statusText.includes("รายงาน") || statusText.includes("50%")) {
    return 1;
  }
  return 0;
}

function inferFiscalYear(year: number | null, code?: string | null): string {
  if (year) return String(year < 2500 ? year + 543 : year);
  if (code) {
    const match = code.match(/(?:^|-)(\d{2})(?:-|$)/);
    if (match) {
      const twoDigit = parseInt(match[1], 10);
      if (twoDigit >= 55 && twoDigit <= 75) return `25${twoDigit}`;
    }
    const fiveDigit = code.match(/^(\d{2})\d{4}/);
    if (fiveDigit) {
      const twoDigit = parseInt(fiveDigit[1], 10);
      if (twoDigit >= 55 && twoDigit <= 75) return `25${twoDigit}`;
    }
  }
  return "-";
}

function extractRawEntries(rawData?: Record<string, unknown> | null): { key: string; value: string }[] {
  if (!rawData || typeof rawData !== "object") return [];
  const entries: { key: string; value: string }[] = [];
  for (const [k, v] of Object.entries(rawData)) {
    if (v === null || v === undefined) continue;
    const text = String(v).trim();
    if (!text || text.toLowerCase() === "nan" || text.toLowerCase() === "none" || text === "-") {
      continue;
    }
    const label = k.startsWith("column_") ? `คอลัมน์เพิ่มเติม (${k.replace("column_", "#")})` : k;
    entries.push({ key: label, value: text });
  }
  return entries;
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);

  const [searchTerm, setSearchTerm] = useState("");
  const [sourceType, setSourceType] = useState<"ALL" | "INTERNAL" | "EXTERNAL">("ALL");
  const [subTypeFilter, setSubTypeFilter] = useState<string>("ALL");
  const [selectedYear, setSelectedYear] = useState<string>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [initialized, setInitialized] = useState(false);

  // Detail modal state
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const limit = 20;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tag = params.get("tag");
    const source = params.get("source");
    if (source === "INTERNAL" || source === "EXTERNAL") {
      setSourceType(source);
    }
    if (tag) {
      setSubTypeFilter(tag);
      if (!source && INTERNAL_TAGS.includes(tag)) {
        setSourceType("INTERNAL");
      }
    }
    setInitialized(true);
  }, []);

  useEffect(() => {
    if (!initialized) return;
    fetchProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, currentPage, sourceType, subTypeFilter, selectedYear]);

  const fetchProjects = async () => {
    setLoading(true);
    try {
      const offset = (currentPage - 1) * limit;
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });

      const parts = [];
      if (searchTerm.trim()) parts.push(searchTerm.trim());
      if (subTypeFilter !== "ALL") parts.push(subTypeFilter);
      if (parts.length > 0) params.set("q", parts.join(" "));

      if (sourceType !== "ALL") params.set("source_type", sourceType);
      if (selectedYear !== "ALL") {
        const y = parseInt(selectedYear, 10);
        params.set("year", String(y > 2500 ? y - 543 : y));
      }

      const res = await fetch(apiUrl(`/api/projects?${params.toString()}`));
      if (res.ok) {
        const data = await res.json();
        setProjects(data.data || []);
        setTotalCount(data.total || 0);
      } else {
        setProjects([]);
        setTotalCount(0);
      }
    } catch {
      console.warn("Backend API (/api/projects) is currently unreachable.");
      setProjects([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  };

  const openProjectDetail = async (proj: Project) => {
    setActiveProject(proj);
    setDetailLoading(true);
    try {
      const res = await fetch(apiUrl(`/api/projects/${proj.id}`));
      if (res.ok) {
        const fullData: ProjectDetail = await res.json();
        setActiveProject(fullData);
      }
    } catch {
      console.warn("Unable to load extended project details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCurrentPage(1);
    fetchProjects();
  };

  const resetFilters = () => {
    setSearchTerm("");
    setSourceType("ALL");
    setSubTypeFilter("ALL");
    setSelectedYear("ALL");
    setCurrentPage(1);
  };

  const totalPages = Math.ceil(totalCount / limit) || 1;

  const formatBudget = (val: string | null) => {
    if (!val) return "ไม่ระบุ";
    const num = parseFloat(val);
    if (Number.isNaN(num)) return val;
    return `${num.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`;
  };

  const classifyGrant = (proj: Project) => {
    const code = (proj.project_code || "").toUpperCase();
    const title = (proj.title_th || proj.title_en || "").toUpperCase();
    const fs = (proj.funding_source_name || "").toUpperCase();
    const isExt =
      proj.funding_source_type === "EXTERNAL" || proj.project_type === "external_grant";

    if (isExt) {
      if (fs.includes("บริษัท") || fs.includes("จำกัด") || fs.includes("มหาชน")) {
        return {
          main: "ทุนวิจัยภายนอก",
          sub: "บริษัทเอกชน",
          badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
        };
      }
      if (fs.includes("อุตสาหกรรม") || fs.includes("เซอร์วิส") || title.includes("อุตสาหกรรม")) {
        return {
          main: "ทุนวิจัยภายนอก",
          sub: "ภาคอุตสาหกรรม",
          badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
        };
      }
      return {
        main: "ทุนวิจัยภายนอก",
        sub: "ภาครัฐ (วช./อว./บพข.)",
        badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    }

    if (code.includes("SCI-") || title.includes("คณะวิทยาศาสตร์ประยุกต์")) {
      return {
        main: "ทุนวิจัยภายใน มจพ.",
        sub: "ทุนวิจัยคณะวิทยาศาสตร์ประยุกต์",
        badge: "bg-orange-50 text-[#C2410C] border-orange-200",
      };
    }
    if (code.includes("-FF-")) {
      return {
        main: "ทุนวิจัยภายใน มจพ.",
        sub: "FF (Fundamental Fund)",
        badge: "bg-amber-50 text-amber-800 border-amber-200",
      };
    }
    if (code.includes("-NEW-")) {
      return {
        main: "ทุนวิจัยภายใน มจพ.",
        sub: "New (นักวิจัยรุ่นใหม่)",
        badge: "bg-amber-50 text-amber-800 border-amber-200",
      };
    }
    if (code.includes("-KNOW-")) {
      return {
        main: "ทุนวิจัยภายใน มจพ.",
        sub: "Know (ยกระดับองค์ความรู้)",
        badge: "bg-amber-50 text-amber-800 border-amber-200",
      };
    }
    if (code.includes("-BASIC-")) {
      return {
        main: "ทุนวิจัยภายใน มจพ.",
        sub: "Basic (วิจัยพื้นฐาน)",
        badge: "bg-amber-50 text-amber-800 border-amber-200",
      };
    }
    if (code.includes("-PHD-")) {
      return {
        main: "ทุนวิจัยภายใน มจพ.",
        sub: "PHD (ปริญญาเอก)",
        badge: "bg-amber-50 text-amber-800 border-amber-200",
      };
    }
    if (code.includes("-POSTDOC-")) {
      return {
        main: "ทุนวิจัยภายใน มจพ.",
        sub: "PostDoc (หลังปริญญาเอก)",
        badge: "bg-amber-50 text-amber-800 border-amber-200",
      };
    }
    return {
      main: "ทุนวิจัยภายใน มจพ.",
      sub: "ทุนอุดหนุนวิจัย มจพ.",
      badge: "bg-amber-50 text-amber-800 border-amber-200",
    };
  };

  const hasActiveFilter =
    searchTerm.trim() !== "" ||
    sourceType !== "ALL" ||
    subTypeFilter !== "ALL" ||
    selectedYear !== "ALL";

  const activeGrantMeta = activeProject ? classifyGrant(activeProject) : null;
  const activeStepIdx = activeProject
    ? getWorkflowStepIndex(activeProject.status, activeProject.source_raw_data)
    : 0;
  const rawEntries = activeProject ? extractRawEntries(activeProject.source_raw_data) : [];

  return (
    <main className="flex-1 bg-transparent text-gray-900">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Clean Single-Level Page Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-gray-200 pb-5">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#C2410C]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="text-gray-800 font-medium">ทุนและโครงการวิจัย</span>
            </nav>
            <h1 className="font-heading text-2xl font-bold text-gray-900">
              ทะเบียนทุนและโครงการวิจัย
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              จำแนกทุนวิจัยภายในมหาวิทยาลัย ทุนคณะวิทยาศาสตร์ประยุกต์ และทุนวิจัยจากหน่วยงานภายนอก — คลิกที่โครงการเพื่อดูรายละเอียดทั้งหมด
            </p>
          </div>

          <div className="text-xs text-gray-600 tabular-nums">
            ทั้งหมด{" "}
            <span className="font-heading text-base font-bold text-gray-900">
              {totalCount.toLocaleString()}
            </span>{" "}
            โครงการ
          </div>
        </div>

        {/* Filter Bar */}
        <section className="surface-card rounded-xl p-5 space-y-4">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 md:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ค้นหาชื่อโครงการ เลขที่สัญญา แหล่งทุน หรือชื่อหัวหน้าโครงการ..."
                className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder-gray-400 focus:border-[#C2410C] focus:outline-none"
              />
            </div>

            <div className="surface-recessed inline-flex rounded-lg p-0.5 text-xs">
              {(
                [
                  { id: "ALL", label: "ทั้งหมด" },
                  { id: "INTERNAL", label: "ทุนภายใน มจพ." },
                  { id: "EXTERNAL", label: "ทุนภายนอก" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSourceType(tab.id);
                    setSubTypeFilter("ALL");
                    setCurrentPage(1);
                  }}
                  className={`rounded px-3 py-1.5 font-medium transition ${
                    sourceType === tab.id
                      ? "bg-white text-[#C2410C] shadow-2xs font-semibold"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(e.target.value);
                setCurrentPage(1);
              }}
              className="rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 focus:border-[#C2410C] focus:outline-none"
            >
              <option value="ALL">ทุกปีงบประมาณ</option>
              {FISCAL_YEARS.map((y) => (
                <option key={y} value={y}>
                  ปีงบประมาณ {y}
                </option>
              ))}
            </select>

            <button
              type="submit"
              className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium"
            >
              <Search className="h-3.5 w-3.5" />
              <span>ค้นหา</span>
            </button>
          </form>

          {/* Compact Grant Sub-type Chips */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-gray-500 mr-1">ประเภททุน:</span>
              {INTERNAL_TAGS.map((tag) => {
                const active = subTypeFilter === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setSubTypeFilter(active ? "ALL" : tag);
                      setSourceType(active ? "ALL" : "INTERNAL");
                      setCurrentPage(1);
                    }}
                    className={`rounded px-2.5 py-1 font-medium border transition ${
                      active
                        ? "border-amber-400 bg-amber-50 text-amber-900 font-semibold"
                        : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 hover:text-gray-900"
                    }`}
                  >
                    {tag === "sci-" ? "ทุนคณะวิทย์ฯ (sci-)" : tag}
                  </button>
                );
              })}
              <span className="mx-1 text-gray-300">|</span>
              {EXTERNAL_TAGS.map((ext) => {
                const active = subTypeFilter === ext.key;
                return (
                  <button
                    key={ext.key}
                    type="button"
                    onClick={() => {
                      setSubTypeFilter(active ? "ALL" : ext.key);
                      setSourceType(active ? "ALL" : "EXTERNAL");
                      setCurrentPage(1);
                    }}
                    className={`rounded px-2.5 py-1 font-medium border transition ${
                      active
                        ? "border-emerald-400 bg-emerald-50 text-emerald-900 font-semibold"
                        : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 hover:text-gray-900"
                    }`}
                  >
                    {ext.label}
                  </button>
                );
              })}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#C2410C] hover:underline"
              >
                <X className="h-3.5 w-3.5" />
                <span>ล้างตัวกรอง</span>
              </button>
            )}
          </div>
        </section>

        {/* Results Info */}
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span>
            แสดงผลลัพธ์ <strong className="text-gray-900">{projects.length}</strong> จากทั้งหมด{" "}
            <strong className="text-gray-900">{totalCount.toLocaleString()}</strong> โครงการ
          </span>
          <span>
            หน้า {currentPage} / {totalPages}
          </span>
        </div>

        {/* Projects List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-32 rounded-lg border border-gray-200 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-white py-16 text-center">
            <FolderKanban className="mx-auto h-10 w-10 text-gray-300" />
            <h3 className="mt-3 font-heading text-sm font-semibold text-gray-900">
              ไม่พบข้อมูลโครงการวิจัยตามเงื่อนไขที่ค้นหา
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              ลองปรับคำค้นหาหรือล้างตัวกรองเพื่อดูโครงการทั้งหมด
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {projects.map((proj) => {
              const grant = classifyGrant(proj);
              return (
                <article
                  key={proj.id}
                  onClick={() => openProjectDetail(proj)}
                  className="surface-card-hover group cursor-pointer rounded-xl p-5 hover:border-orange-300 space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-gray-100 px-2 py-0.5 font-mono font-semibold text-gray-800">
                        {proj.project_code || `#${proj.id}`}
                      </span>
                      <span className="text-gray-500">
                        ปีงบประมาณ {inferFiscalYear(proj.fiscal_year, proj.project_code)}
                      </span>
                    </div>

                    <span
                      className={`rounded border px-2.5 py-0.5 text-[11px] font-medium ${grant.badge}`}
                    >
                      {grant.sub}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-heading text-base font-semibold text-gray-900 group-hover:text-[#C2410C] transition leading-snug">
                      {proj.title_th || proj.title_en || "ไม่ระบุชื่อโครงการ"}
                    </h2>
                    {proj.title_en && proj.title_th && (
                      <p className="mt-0.5 text-xs text-gray-500">{proj.title_en}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 rounded-md bg-gray-50 p-3.5 text-xs sm:grid-cols-3">
                    <div>
                      <div className="flex items-center gap-1 text-[11px] text-gray-500">
                        <User className="h-3.5 w-3.5 text-gray-400" />
                        <span>หัวหน้าโครงการ / ผู้วิจัย</span>
                      </div>
                      <div className="mt-1 font-medium text-gray-900">
                        {proj.researchers && proj.researchers.length > 0 ? (
                          proj.researchers.map((r, i) => (
                            <span key={r.researcher_id || i} className="block">
                              {r.prefix_title ? `${r.prefix_title} ` : ""}
                              {r.full_name_th || "ไม่ระบุชื่อ"}
                              {r.role ? ` (${r.role})` : ""}
                            </span>
                          ))
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center gap-1 text-[11px] text-gray-500">
                        <Building className="h-3.5 w-3.5 text-gray-400" />
                        <span>แหล่งทุนสนับสนุน</span>
                      </div>
                      <p className="mt-1 font-medium text-gray-900">
                        {proj.funding_source_name || grant.main}
                      </p>
                    </div>

                    <div>
                      <div className="text-[11px] text-gray-500">งบประมาณสนับสนุน</div>
                      <p className="mt-1 font-semibold text-[#15803D] tabular-nums">
                        {formatBudget(proj.budget)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-amber-600" />
                      <span>สถานะ:</span>
                      <strong className="font-medium text-gray-800">
                        {proj.status || "อยู่ระหว่างดำเนินโครงการตามสัญญา"}
                      </strong>
                    </span>

                    <span className="inline-flex items-center gap-1 font-medium text-[#C2410C] group-hover:underline">
                      <span>ดูรายละเอียดโครงการ</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {!loading && totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-200 pt-5">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>ก่อนหน้า</span>
            </button>

            <span className="text-xs text-gray-600 tabular-nums">
              หน้า <strong>{currentPage}</strong> จาก {totalPages}
            </span>

            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
            >
              <span>ถัดไป</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* PROJECT DETAIL MODAL (คลิกดูรายละเอียดเต็ม + ข้อมูลต้นทาง Excel)    */}
        {/* ================================================================= */}
        {activeProject && (
          <div
            onClick={() => setActiveProject(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-gray-100 px-2 py-0.5 font-mono font-semibold text-gray-800">
                      {activeProject.project_code || `#${activeProject.id}`}
                    </span>
                    {activeGrantMeta && (
                      <span
                        className={`rounded border px-2 py-0.5 text-[11px] font-medium ${activeGrantMeta.badge}`}
                      >
                        {activeGrantMeta.sub}
                      </span>
                    )}
                    <span className="text-gray-500">
                      ปีงบประมาณ {inferFiscalYear(activeProject.fiscal_year, activeProject.project_code)}
                    </span>
                  </div>
                  <h2 className="font-heading text-lg font-bold text-gray-900 leading-snug">
                    {activeProject.title_th || activeProject.title_en || "ไม่ระบุชื่อโครงการ"}
                  </h2>
                  {activeProject.title_en && activeProject.title_th && (
                    <p className="text-xs text-gray-500">{activeProject.title_en}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setActiveProject(null)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 shrink-0"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                {/* 4-Stage Project Tracking Stepper */}
                <div className="rounded-md border border-gray-200 bg-gray-50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-gray-700">สถานะการติดตามโครงการ</span>
                    <span className="font-semibold text-[#C2410C]">
                      {activeProject.status || "อยู่ระหว่างดำเนินโครงการตามสัญญา"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {WORKFLOW_STEPS.map((step, idx) => {
                      const done = idx <= activeStepIdx;
                      return (
                        <div
                          key={step.key}
                          className={`flex items-center gap-1.5 rounded border px-2.5 py-2 text-[11px] font-medium ${
                            done
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border-gray-200 bg-white text-gray-400"
                          }`}
                        >
                          <CheckCircle2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              done ? "text-[#15803D]" : "text-gray-300"
                            }`}
                          />
                          <span className="truncate">
                            {idx + 1}. {step.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Key Info Grid */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                  <div className="rounded-md border border-gray-200 p-4 space-y-1.5">
                    <div className="font-semibold text-gray-500">แหล่งทุนและงบประมาณ</div>
                    <p className="font-semibold text-gray-900">
                      {activeProject.funding_source_name || activeGrantMeta?.main || "-"}
                    </p>
                    <p className="text-base font-bold text-[#15803D] tabular-nums">
                      {formatBudget(activeProject.budget)}
                    </p>
                  </div>

                  <div className="rounded-md border border-gray-200 p-4 space-y-1.5">
                    <div className="font-semibold text-gray-500">ระยะเวลาโครงการ</div>
                    <div className="flex items-center gap-1.5 text-gray-800">
                      <Calendar className="h-3.5 w-3.5 text-gray-400" />
                      <span>
                        {activeProject.start_date || activeProject.end_date
                          ? `${activeProject.start_date || "-"} ถึง ${activeProject.end_date || "-"}`
                          : `ปีงบประมาณ ${inferFiscalYear(
                              activeProject.fiscal_year,
                              activeProject.project_code
                            )}`}
                      </span>
                    </div>
                    <p className="text-gray-500">
                      ประเภททุน: {activeProject.funding_source_type === "EXTERNAL" ? "ทุนวิจัยภายนอก" : "ทุนวิจัยภายใน"}
                    </p>
                  </div>
                </div>

                {/* Researchers List */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-gray-500">หัวหน้าโครงการและคณะผู้วิจัย</h3>
                  <div className="flex flex-wrap gap-2">
                    {activeProject.researchers && activeProject.researchers.length > 0 ? (
                      activeProject.researchers.map((r, idx) => (
                        <div
                          key={r.researcher_id || idx}
                          className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs"
                        >
                          <div className="font-semibold text-gray-900">
                            {r.prefix_title ? `${r.prefix_title} ` : ""}
                            {r.full_name_th || r.full_name_en || "ไม่ระบุชื่อ"}
                          </div>
                          <div className="text-[11px] text-gray-500">
                            {r.role || "ผู้วิจัย"}
                            {r.department_name ? ` • ${r.department_name}` : ""}
                          </div>
                        </div>
                      ))
                    ) : (
                      <span className="text-xs text-gray-400">ไม่พบข้อมูลผู้วิจัยในตารางเชื่อมโยง</span>
                    )}
                  </div>
                </div>

                {/* Full Details from Original Source Workbook (Excel) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
                      <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
                      <span>รายละเอียดครบถ้วนจากทะเบียนข้อมูลต้นทาง</span>
                    </h3>
                    {detailLoading && (
                      <span className="text-[11px] text-gray-400">กำลังโหลดข้อมูลเพิ่มเติม...</span>
                    )}
                  </div>

                  {rawEntries.length > 0 ? (
                    <div className="overflow-hidden rounded-md border border-gray-200">
                      <table className="w-full border-collapse text-left text-xs">
                        <tbody className="divide-y divide-gray-200">
                          {rawEntries.map((entry, idx) => (
                            <tr key={`${entry.key}-${idx}`} className="align-top">
                              <th className="w-44 sm:w-56 bg-gray-50 px-3.5 py-2.5 font-medium text-gray-600 border-r border-gray-200">
                                {entry.key}
                              </th>
                              <td className="px-3.5 py-2.5 text-gray-900 whitespace-pre-wrap break-words">
                                {entry.value}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : !detailLoading ? (
                    <p className="rounded-md border border-dashed border-gray-200 bg-gray-50 p-4 text-xs text-gray-500">
                      ยังไม่มีข้อมูลเพิ่มเติมจากไฟล์ทะเบียนต้นทางสำหรับโครงการนี้
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50 px-6 py-3 text-[11px] text-gray-500">
                <span className="truncate">
                  {activeProject.source_file
                    ? `แหล่งข้อมูล: ${activeProject.source_file}${
                        activeProject.source_sheet ? ` (Sheet: ${activeProject.source_sheet}` : ""
                      }${activeProject.source_row_number ? `, แถวที่ ${activeProject.source_row_number})` : activeProject.source_sheet ? ")" : ""}`
                    : `รหัสอ้างอิงในระบบ: #${activeProject.id}`}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveProject(null)}
                  className="rounded-md border border-gray-300 bg-white px-4 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
