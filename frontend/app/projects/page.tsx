"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderKanban,
  Search,
  User,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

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
  researchers: {
    researcher_id: number;
    full_name_th: string;
    role: string;
  }[];
};

const FISCAL_YEARS = [2569, 2568, 2567, 2566, 2565, 2564];
const INTERNAL_TAGS = ["FF", "New", "Know", "Basic", "PHD", "PostDoc", "sci-"];
const EXTERNAL_TAGS = [
  { label: "ภาครัฐ (วช./อว./บพข.)", key: "วิจัย" },
  { label: "บริษัทเอกชน", key: "บริษัท" },
  { label: "ภาคอุตสาหกรรม", key: "อุตสาหกรรม" },
];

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

  const displayYear = (year: number | null) => {
    if (!year) return "-";
    return year < 2500 ? year + 543 : year;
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

  return (
    <main className="flex-1 bg-[#F8F9FA] text-gray-900">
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
              จำแนกทุนวิจัยภายในมหาวิทยาลัย ทุนคณะวิทยาศาสตร์ประยุกต์ และทุนวิจัยจากหน่วยงานภายนอก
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
        <section className="rounded-lg border border-gray-200 bg-white p-5 space-y-4">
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

            <div className="inline-flex rounded-md border border-gray-300 bg-gray-50 p-0.5 text-xs">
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
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#C2410C] px-4 py-2 text-xs font-medium text-white hover:bg-[#9A3412] transition"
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
                  className="rounded-lg border border-gray-200 bg-white p-5 hover:border-gray-300 transition space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-gray-100 px-2 py-0.5 font-mono font-semibold text-gray-800">
                        {proj.project_code || `#${proj.id}`}
                      </span>
                      <span className="text-gray-500">
                        ปีงบประมาณ {displayYear(proj.fiscal_year)}
                      </span>
                    </div>

                    <span
                      className={`rounded border px-2.5 py-0.5 text-[11px] font-medium ${grant.badge}`}
                    >
                      {grant.sub}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-heading text-base font-semibold text-gray-900 leading-snug">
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
      </div>
    </main>
  );
}
