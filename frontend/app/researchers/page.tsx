"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Building2,
  ChevronRight,
  ExternalLink,
  GraduationCap,
  Search,
  Users,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";
import { getCached, setCached } from "@/lib/dataCache";
import { useRealtimeRefresh } from "../components/RealtimeProvider";

type ResearcherSummary = {
  id: number;
  prefix_title?: string | null;
  full_name_th: string;
  full_name_en?: string | null;
  academic_position?: string | null;
  position_type?: string | null;
  faculty_id?: number | null;
  faculty_name_th?: string | null;
  is_internal: boolean;
  publication_count: number;
};

type ResearcherPublication = {
  id: number;
  title_en: string;
  title_th?: string | null;
  publication_type?: string | null;
  quartile?: string | null;
  percentile?: number | null;
  published_date?: string | null;
  publication_year?: number | null;
  doi?: string | null;
  scopus_id?: string | null;
  journal_name?: string | null;
  author_role: string;
  author_order: number;
};

type ResearcherDetail = ResearcherSummary & {
  total_publications: number;
  quartile_counts: Record<string, number>;
  publications: ResearcherPublication[];
};

function getQuartileBadge(q?: string | null) {
  switch (q?.toUpperCase()) {
    case "Q1":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "Q2":
      return "bg-orange-50 text-[#C2410C] border-orange-200";
    case "Q3":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "Q4":
      return "bg-red-50 text-red-800 border-red-200";
    default:
      return "bg-gray-100 text-gray-600 border-gray-200";
  }
}

export default function ResearchersPage() {
  const [researchers, setResearchers] = useState<ResearcherSummary[]>(
    () => getCached<ResearcherSummary[]>("researchers") ?? []
  );
  const [loading, setLoading] = useState(() => !getCached<ResearcherSummary[]>("researchers"));
  const [searchQuery, setSearchQuery] = useState("");
  const [activeResearcherId, setActiveResearcherId] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<ResearcherDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchResearchers = async (silent = false) => {
    const cached = getCached<ResearcherSummary[]>("researchers");
    if (cached) {
      setResearchers(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const res = await fetch(apiUrl("/api/researchers"));
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : [];
        setResearchers(list);
        setCached("researchers", list);
      }
    } catch {
      console.warn("Backend API (/api/researchers) is currently unreachable.");
      if (!silent && !cached) setResearchers([]);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q") || params.get("search");
    if (q) setSearchQuery(q);
    fetchResearchers();
  }, []);

  useRealtimeRefresh(["researchers", "publications", "projects", "import", "database"], () => {
    fetchResearchers(true);
    if (activeResearcherId) {
      fetch(apiUrl(`/api/researchers/${activeResearcherId}`))
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) setDetailData(data);
        })
        .catch(() => {});
    }
  });

  useEffect(() => {
    if (!activeResearcherId) {
      setDetailData(null);
      return;
    }

    const fetchDetail = async () => {
      setDetailLoading(true);
      try {
        const res = await fetch(apiUrl(`/api/researchers/${activeResearcherId}`));
        if (res.ok) {
          const data = await res.json();
          setDetailData(data);
        }
      } catch {
        console.warn("Backend API (researcher profile) is currently unreachable.");
        setDetailData(null);
      } finally {
        setDetailLoading(false);
      }
    };

    fetchDetail();
  }, [activeResearcherId]);

  const filteredResearchers = researchers.filter((r) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.full_name_th?.toLowerCase().includes(q) ||
      r.full_name_en?.toLowerCase().includes(q) ||
      r.faculty_name_th?.toLowerCase().includes(q) ||
      r.academic_position?.toLowerCase().includes(q)
    );
  });

  return (
    <main className="flex-1 bg-transparent text-gray-900">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Soft Institutional Page Header Banner */}
        <div className="page-header-institutional rounded-2xl p-5 sm:p-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#C2410C]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="text-gray-800 font-medium">คณาจารย์และนักวิจัย</span>
            </nav>
            <div className="section-accent-bar">
              <h1 className="font-heading text-2xl font-bold text-gray-900">
                ทำเนียบคณาจารย์และนักวิจัย
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                รายชื่อคณาจารย์ นักวิจัย ตำแหน่งทางวิชาการ และประวัติผลงานตีพิมพ์ คณะวิทยาศาสตร์ประยุกต์
              </p>
            </div>
          </div>

          <Link
            href="/records"
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition self-start sm:self-auto"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#C2410C]" />
            <span>ดูผลงานตีพิมพ์ทั้งหมด</span>
          </Link>
        </div>

        {/* Search Input */}
        <div className="surface-card rounded-xl p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="ค้นหาตามชื่อ-นามสกุลนักวิจัย ตำแหน่งทางวิชาการ หรือสังกัด..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-md border border-gray-300 bg-white py-2.5 pl-10 pr-9 text-sm text-gray-900 placeholder-gray-400 focus:border-[#C2410C] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Count Row */}
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span>
            พบอาจารย์และนักวิจัย{" "}
            <strong className="text-gray-900 tabular-nums">
              {filteredResearchers.length.toLocaleString()}
            </strong>{" "}
            ท่าน
          </span>
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="font-medium text-[#C2410C] hover:underline"
            >
              ล้างคำค้นหา
            </button>
          )}
        </div>

        {/* Researchers Grid */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-40 rounded-lg border border-gray-200 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : filteredResearchers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-white py-16 text-center">
            <Users className="mx-auto h-10 w-10 text-gray-300" />
            <h3 className="mt-3 font-heading text-sm font-semibold text-gray-900">
              ไม่พบรายชื่อนักวิจัยตามคำค้นหา
            </h3>
            <p className="mt-1 text-xs text-gray-500">ลองเปลี่ยนคำค้นหาใหม่อีกครั้ง</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredResearchers.map((res) => {
              const displayName = `${res.prefix_title ? `${res.prefix_title} ` : ""}${
                res.full_name_th || res.full_name_en
              }`;
              const initials = (res.full_name_th || res.full_name_en || "R").slice(0, 2);

              return (
                <button
                  key={res.id}
                  type="button"
                  onClick={() => setActiveResearcherId(res.id)}
                  className="surface-card-hover group flex flex-col justify-between rounded-xl p-5 text-left hover:border-orange-300"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-50 border border-orange-200 text-xs font-bold text-[#C2410C]">
                        {initials}
                      </div>
                      <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700 tabular-nums">
                        <BookOpen className="h-3 w-3 text-[#C2410C]" />
                        {res.publication_count} ผลงาน
                      </span>
                    </div>

                    <div>
                      <h2 className="font-heading text-sm font-bold text-gray-900 group-hover:text-[#C2410C] line-clamp-1">
                        {displayName}
                      </h2>
                      {res.full_name_en && (
                        <p className="mt-0.5 text-xs text-gray-500 line-clamp-1">
                          {res.full_name_en}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1 text-xs text-gray-500">
                      {res.academic_position && (
                        <div className="flex items-center gap-1.5 text-gray-700">
                          <GraduationCap className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                          <span className="truncate">{res.academic_position}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                        <span className="truncate">
                          {res.faculty_name_th || "คณะวิทยาศาสตร์ประยุกต์"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3 text-xs font-medium text-gray-500 group-hover:text-[#C2410C]">
                    <span>ดูประวัติผลงานวิจัย</span>
                    <ChevronRight className="h-4 w-4" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Researcher Profile Modal */}
        {activeResearcherId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4">
            <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl">
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-orange-50 border border-orange-200 text-sm font-bold text-[#C2410C]">
                    {detailData
                      ? (detailData.full_name_th || detailData.full_name_en || "R").slice(0, 2)
                      : "R"}
                  </div>
                  <div>
                    <h2 className="font-heading text-lg font-bold text-gray-900">
                      {detailData?.prefix_title ? `${detailData.prefix_title} ` : ""}
                      {detailData?.full_name_th || detailData?.full_name_en}
                    </h2>
                    {detailData?.full_name_en && (
                      <p className="text-xs text-gray-500">{detailData.full_name_en}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                      {detailData?.academic_position && (
                        <span className="rounded bg-gray-100 px-2 py-0.5 font-medium">
                          {detailData.academic_position}
                        </span>
                      )}
                      <span>{detailData?.faculty_name_th || "คณะวิทยาศาสตร์ประยุกต์"}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveResearcherId(null)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6">
                {detailLoading ? (
                  <div className="flex h-48 items-center justify-center text-xs text-gray-500">
                    กำลังโหลดข้อมูลนักวิจัย...
                  </div>
                ) : detailData ? (
                  <div className="space-y-6">
                    {/* Summary Counts */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                      <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-center">
                        <div className="text-xs text-gray-500">ผลงานทั้งหมด</div>
                        <div className="mt-1 font-heading text-xl font-bold text-gray-900 tabular-nums">
                          {detailData.total_publications}
                        </div>
                      </div>
                      <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3 text-center">
                        <div className="text-xs font-semibold text-emerald-700">Quartile 1</div>
                        <div className="mt-1 font-heading text-xl font-bold text-emerald-800 tabular-nums">
                          {detailData.quartile_counts?.["Q1"] || 0}
                        </div>
                      </div>
                      <div className="rounded-md border border-orange-200 bg-orange-50/60 p-3 text-center">
                        <div className="text-xs font-semibold text-[#C2410C]">Quartile 2</div>
                        <div className="mt-1 font-heading text-xl font-bold text-[#9A3412] tabular-nums">
                          {detailData.quartile_counts?.["Q2"] || 0}
                        </div>
                      </div>
                      <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3 text-center">
                        <div className="text-xs font-semibold text-amber-700">Quartile 3</div>
                        <div className="mt-1 font-heading text-xl font-bold text-amber-800 tabular-nums">
                          {detailData.quartile_counts?.["Q3"] || 0}
                        </div>
                      </div>
                      <div className="col-span-2 sm:col-span-1 rounded-md border border-red-200 bg-red-50/60 p-3 text-center">
                        <div className="text-xs font-semibold text-red-700">Quartile 4</div>
                        <div className="mt-1 font-heading text-xl font-bold text-red-800 tabular-nums">
                          {detailData.quartile_counts?.["Q4"] || 0}
                        </div>
                      </div>
                    </div>

                    {/* Publications List */}
                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                        รายการบทความตีพิมพ์ ({detailData.publications.length} รายการ)
                      </h3>

                      {detailData.publications.length === 0 ? (
                        <p className="text-xs text-gray-500">ยังไม่มีรายการผลงานในระบบ</p>
                      ) : (
                        <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                          {detailData.publications.map((p) => (
                            <div
                              key={p.id}
                              className="rounded-md border border-gray-200 bg-gray-50/60 p-4 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span
                                  className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getQuartileBadge(
                                    p.quartile
                                  )}`}
                                >
                                  {p.quartile || "Unranked"}
                                </span>
                                {p.percentile && (
                                  <span className="rounded bg-white border border-gray-200 px-2 py-0.5 text-[11px] text-gray-600">
                                    Percentile: {p.percentile}%
                                  </span>
                                )}
                                <span className="rounded bg-white border border-gray-200 px-2 py-0.5 text-[11px] text-gray-700">
                                  {p.author_role || `ผู้แต่งลำดับที่ ${p.author_order}`}
                                </span>
                                {p.publication_year && (
                                  <span className="text-[11px] text-gray-500">
                                    ปี {p.publication_year}
                                  </span>
                                )}
                              </div>

                              <h4 className="text-sm font-semibold text-gray-900 leading-snug">
                                {p.title_en || p.title_th}
                              </h4>

                              {p.journal_name && (
                                <p className="text-xs text-gray-600">{p.journal_name}</p>
                              )}

                              {p.doi && (
                                <a
                                  href={
                                    p.doi.startsWith("http") ? p.doi : `https://doi.org/${p.doi}`
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C2410C] hover:underline"
                                >
                                  <span>DOI: {p.doi}</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
