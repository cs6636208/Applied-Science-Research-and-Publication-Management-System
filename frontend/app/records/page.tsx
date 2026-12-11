"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

type Author = {
  id: number;
  researcher_id: number;
  full_name_th: string;
  full_name_en: string;
  prefix_title: string;
  author_role: string;
  author_order: number;
  faculty_name?: string;
  department_name?: string | null;
};

type PublicationDepartment = {
  name: string;
  author_count: number;
  is_primary: boolean;
};

type SDG = {
  id: number;
  code: string;
  description_th: string;
};

type Publication = {
  id: number;
  title_th?: string | null;
  title_en: string;
  publication_type?: string | null;
  volume?: string | null;
  issue_number?: string | null;
  page_range?: string | null;
  doi?: string | null;
  scopus_id?: string | null;
  external_url?: string | null;
  quartile?: string | null;
  percentile?: number | null;
  published_date?: string | null;
  publication_year?: number | null;
  status?: string | null;
  journal_id?: number | null;
  journal_name?: string | null;
  issn?: string | null;
  lead_researcher_name?: string | null;
  authors: Author[];
  sdgs: SDG[];
  departments?: PublicationDepartment[];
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

export default function RecordsPage() {
  const [publications, setPublications] = useState<Publication[]>([]);
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedQuartile, setSelectedQuartile] = useState<string>("ALL");
  const [selectedPublicationType, setSelectedPublicationType] = useState<string>("ALL");
  const [selectedDepartment, setSelectedDepartment] = useState<string>("ALL");
  const [departments, setDepartments] = useState<string[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>("ALL");
  const [selectedSdg, setSelectedSdg] = useState<string>("ALL");
  const [activeModalPub, setActiveModalPub] = useState<Publication | null>(null);

  const [isExporting, setIsExporting] = useState<string | null>(null);
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingPubId, setEditingPubId] = useState<number | null>(null);
  const [formData, setFormData] = useState({
    title_en: "",
    title_th: "",
    publication_type: "Journal Article",
    journal_name: "",
    issn: "",
    volume: "",
    issue_number: "",
    page_range: "",
    doi: "",
    scopus_id: "",
    external_url: "",
    quartile: "Q1",
    percentile: "",
    published_date: "",
    publication_year: new Date().getFullYear().toString(),
    authors_str: "",
    selected_sdgs: [] as string[],
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedbackToast, setFeedbackToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("search") || params.get("q");
    if (q) setSearchQuery(q);
    setInitialized(true);
  }, []);

  const fetchPublications = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.append("q", searchQuery.trim());
      if (selectedQuartile !== "ALL") params.append("quartile", selectedQuartile);
      if (selectedPublicationType !== "ALL")
        params.append("publication_type", selectedPublicationType);
      if (selectedDepartment !== "ALL") params.append("department", selectedDepartment);
      if (selectedYear !== "ALL") params.append("year", selectedYear);
      if (selectedSdg !== "ALL") params.append("sdg", selectedSdg);

      const res = await fetch(apiUrl(`/api/publications?${params.toString()}`));
      if (res.ok) {
        const data = await res.json();
        setPublications(Array.isArray(data) ? data : []);
      } else {
        setPublications([]);
      }
    } catch {
      console.warn("Backend API (/api/publications) is currently unreachable.");
      setPublications([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialized) return;
    const timer = setTimeout(() => {
      fetchPublications();
    }, 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    initialized,
    searchQuery,
    selectedQuartile,
    selectedPublicationType,
    selectedDepartment,
    selectedYear,
    selectedSdg,
  ]);

  useEffect(() => {
    fetch(apiUrl("/api/departments"))
      .then((res) => (res.ok ? res.json() : []))
      .then((data) =>
        setDepartments(Array.isArray(data) ? data.map((item: { name: string }) => item.name) : [])
      )
      .catch(() => setDepartments([]));
  }, []);

  useEffect(() => {
    if (!feedbackToast) return;
    const t = setTimeout(() => setFeedbackToast(null), 4000);
    return () => clearTimeout(t);
  }, [feedbackToast]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    publications.forEach((p) => {
      if (p.publication_year) years.add(p.publication_year);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [publications]);

  const handleExport = (format: "xlsx" | "csv") => {
    setIsExporting(format);
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.append("q", searchQuery.trim());
    if (selectedQuartile !== "ALL") params.append("quartile", selectedQuartile);
    if (selectedPublicationType !== "ALL")
      params.append("publication_type", selectedPublicationType);
    if (selectedDepartment !== "ALL") params.append("department", selectedDepartment);
    if (selectedYear !== "ALL") params.append("year", selectedYear);
    if (selectedSdg !== "ALL") params.append("sdg", selectedSdg);
    params.append("format", format);

    window.open(apiUrl(`/api/publications/export?${params.toString()}`), "_blank");
    setTimeout(() => setIsExporting(null), 1200);
  };

  const handleOpenCreate = () => {
    setEditingPubId(null);
    setFormData({
      title_en: "",
      title_th: "",
      publication_type: "Journal Article",
      journal_name: "",
      issn: "",
      volume: "",
      issue_number: "",
      page_range: "",
      doi: "",
      scopus_id: "",
      external_url: "",
      quartile: "Q1",
      percentile: "",
      published_date: "",
      publication_year: new Date().getFullYear().toString(),
      authors_str: "",
      selected_sdgs: [],
    });
    setFormError(null);
    setIsFormModalOpen(true);
  };

  const handleOpenEdit = (pub: Publication) => {
    setEditingPubId(pub.id);
    const authorsStr = pub.authors
      ? pub.authors
          .map(
            (a) =>
              `${a.prefix_title ? `${a.prefix_title} ` : ""}${a.full_name_th || a.full_name_en}`
          )
          .join(", ")
      : "";
    const sdgList = pub.sdgs ? pub.sdgs.map((s) => s.code) : [];

    setFormData({
      title_en: pub.title_en || "",
      title_th: pub.title_th || "",
      publication_type: pub.publication_type || "Journal Article",
      journal_name: pub.journal_name || "",
      issn: pub.issn || "",
      volume: pub.volume || "",
      issue_number: pub.issue_number || "",
      page_range: pub.page_range || "",
      doi: pub.doi || "",
      scopus_id: pub.scopus_id || "",
      external_url: pub.external_url || "",
      quartile: pub.quartile || "Q1",
      percentile: pub.percentile ? pub.percentile.toString() : "",
      published_date: pub.published_date ? pub.published_date.slice(0, 10) : "",
      publication_year: pub.publication_year ? pub.publication_year.toString() : "",
      authors_str: authorsStr,
      selected_sdgs: sdgList,
    });
    setFormError(null);
    setIsFormModalOpen(true);
  };

  const toggleSdg = (code: string) => {
    setFormData((prev) => ({
      ...prev,
      selected_sdgs: prev.selected_sdgs.includes(code)
        ? prev.selected_sdgs.filter((s) => s !== code)
        : [...prev.selected_sdgs, code],
    }));
  };

  const handleSavePublication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title_en.trim() && !formData.title_th.trim()) {
      setFormError("กรุณาระบุชื่อบทความ (ภาษาอังกฤษ หรือ ภาษาไทย)");
      return;
    }
    setIsSubmitting(true);
    setFormError(null);

    const payload = {
      title_en: formData.title_en.trim(),
      title_th: formData.title_th.trim() || null,
      publication_type: formData.publication_type,
      journal_name: formData.journal_name.trim() || null,
      issn: formData.issn.trim() || null,
      volume: formData.volume.trim() || null,
      issue_number: formData.issue_number.trim() || null,
      page_range: formData.page_range.trim() || null,
      doi: formData.doi.trim() || null,
      scopus_id: formData.scopus_id.trim() || null,
      external_url: formData.external_url.trim() || null,
      quartile: formData.quartile || null,
      percentile: formData.percentile ? parseFloat(formData.percentile) : null,
      published_date: formData.published_date || null,
      publication_year: formData.publication_year
        ? parseInt(formData.publication_year, 10)
        : null,
      authors: formData.authors_str.trim() || null,
      sdgs: formData.selected_sdgs.length > 0 ? formData.selected_sdgs : null,
    };

    try {
      const url = editingPubId
        ? apiUrl(`/api/publications/${editingPubId}`)
        : apiUrl("/api/publications");
      const method = editingPubId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "เกิดข้อผิดพลาดในการบันทึกข้อมูล");
      }

      setIsFormModalOpen(false);
      setActiveModalPub(null);
      setFeedbackToast({
        type: "success",
        message: editingPubId
          ? "แก้ไขข้อมูลผลงานวิจัยสำเร็จเรียบร้อย"
          : "เพิ่มผลงานวิจัยใหม่สำเร็จเรียบร้อย",
      });
      fetchPublications();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePublication = async (pubId: number, title: string) => {
    if (!confirm(`คุณต้องการลบผลงาน "${title}" หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้`)) {
      return;
    }
    try {
      const res = await fetch(apiUrl(`/api/publications/${pubId}`), {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถลบผลงานได้");
      }

      setActiveModalPub(null);
      setFeedbackToast({ type: "success", message: "ลบผลงานวิจัยสำเร็จเรียบร้อยแล้ว" });
      fetchPublications();
    } catch (err) {
      setFeedbackToast({
        type: "error",
        message: err instanceof Error ? err.message : "ไม่สามารถลบผลงานได้",
      });
    }
  };

  const hasFilters =
    searchQuery.trim() !== "" ||
    selectedQuartile !== "ALL" ||
    selectedPublicationType !== "ALL" ||
    selectedDepartment !== "ALL" ||
    selectedYear !== "ALL" ||
    selectedSdg !== "ALL";

  return (
    <main className="flex-1 bg-[#F8F9FA] text-gray-900">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Toast Feedback */}
        {feedbackToast && (
          <div
            className={`fixed bottom-6 right-6 z-50 flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
              feedbackToast.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-red-200 bg-red-50 text-red-900"
            }`}
          >
            {feedbackToast.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            )}
            <span>{feedbackToast.message}</span>
            <button
              type="button"
              onClick={() => setFeedbackToast(null)}
              className="ml-1 rounded p-0.5 text-gray-500 hover:text-gray-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Single-Level Clean Page Header */}
        <div className="flex flex-col gap-4 border-b border-gray-200 pb-5 md:flex-row md:items-end md:justify-between">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#C2410C]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="text-gray-800 font-medium">ผลงานตีพิมพ์</span>
            </nav>
            <h1 className="font-heading text-2xl font-bold text-gray-900">
              ทะเบียนผลงานตีพิมพ์และบทความวิชาการ
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              สืบค้น คัดกรอง จัดการ และส่งออกรายงานบทความวารสารและประชุมวิชาการ คณะวิทยาศาสตร์ประยุกต์
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#C2410C] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#9A3412] transition"
            >
              <Plus className="h-4 w-4" />
              <span>เพิ่มผลงานใหม่</span>
            </button>

            <div className="inline-flex items-center rounded-md border border-gray-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => handleExport("xlsx")}
                disabled={isExporting !== null}
                className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[#15803D]" />
                <span>{isExporting === "xlsx" ? "กำลังส่งออก..." : "Excel"}</span>
              </button>
              <span className="h-4 w-px bg-gray-200" />
              <button
                type="button"
                onClick={() => handleExport("csv")}
                disabled={isExporting !== null}
                className="inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                <span>CSV</span>
              </button>
            </div>

            <Link
              href="/upload"
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
              <span>นำเข้า Excel</span>
            </Link>
          </div>
        </div>

        {/* Search & Filter Panel */}
        <section className="rounded-lg border border-gray-200 bg-white p-5 space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="ค้นหาตามชื่อบทความ ชื่ออาจารย์ผู้วิจัย ชื่อวารสาร หรือรหัส DOI..."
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

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={selectedPublicationType}
                onChange={(e) => setSelectedPublicationType(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#C2410C] focus:outline-none"
              >
                <option value="ALL">ประเภท: ทั้งหมด</option>
                <option value="Journal Article">บทความวารสาร</option>
                <option value="Conference Proceeding">บทความประชุมวิชาการ</option>
              </select>

              <select
                value={selectedDepartment}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#C2410C] focus:outline-none"
              >
                <option value="ALL">ภาควิชา: ทั้งหมด</option>
                {departments.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </select>

              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#C2410C] focus:outline-none"
              >
                <option value="ALL">ปีที่ตีพิมพ์: ทั้งหมด</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    ปี {yr}
                  </option>
                ))}
              </select>

              <select
                value={selectedSdg}
                onChange={(e) => setSelectedSdg(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#C2410C] focus:outline-none"
              >
                <option value="ALL">SDG: ทั้งหมด</option>
                {Array.from({ length: 17 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={`SDG-${n}`}>
                    SDG-{n}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-xs">
              <span className="mr-1 text-gray-500">Quartile:</span>
              {["ALL", "Q1", "Q2", "Q3", "Q4"].map((q) => {
                const active = selectedQuartile === q;
                return (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setSelectedQuartile(q)}
                    className={`rounded px-2.5 py-1 font-medium border transition ${
                      active
                        ? "border-[#C2410C] bg-orange-50 text-[#C2410C] font-semibold"
                        : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 hover:text-gray-900"
                    }`}
                  >
                    {q === "ALL" ? "ทั้งหมด" : q}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Result Count Bar */}
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span>
            พบผลงานทั้งหมด{" "}
            <strong className="text-gray-900 tabular-nums">
              {publications.length.toLocaleString()}
            </strong>{" "}
            รายการ
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSelectedQuartile("ALL");
                setSelectedPublicationType("ALL");
                setSelectedDepartment("ALL");
                setSelectedYear("ALL");
                setSelectedSdg("ALL");
              }}
              className="font-medium text-[#C2410C] hover:underline"
            >
              ล้างตัวกรองทั้งหมด
            </button>
          )}
        </div>

        {/* Publications List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-32 rounded-lg border border-gray-200 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : publications.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-white py-16 text-center">
            <BookOpen className="mx-auto h-10 w-10 text-gray-300" />
            <h2 className="mt-3 font-heading text-sm font-semibold text-gray-900">
              ไม่พบผลงานตีพิมพ์ตามเงื่อนไขที่เลือก
            </h2>
            <p className="mt-1 text-xs text-gray-500">
              ลองปรับคำค้นหา ตัวกรอง หรือเพิ่มผลงานใหม่เข้าสู่ระบบ
            </p>
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#C2410C] px-4 py-2 text-xs font-medium text-white hover:bg-[#9A3412]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>เพิ่มผลงานใหม่</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {publications.map((pub) => {
              const authorsText = pub.authors
                ? pub.authors.map((a) => a.full_name_th || a.full_name_en).join(", ")
                : "";
              return (
                <article
                  key={pub.id}
                  className="rounded-lg border border-gray-200 bg-white p-5 hover:border-gray-300 transition"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getQuartileBadge(
                            pub.quartile
                          )}`}
                        >
                          {pub.quartile || "Unranked"}
                        </span>

                        {pub.percentile && (
                          <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] text-gray-700">
                            Percentile {pub.percentile}%
                          </span>
                        )}

                        <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">
                          {pub.publication_type || "Journal Article"}
                        </span>

                        {pub.departments?.map((department) => (
                          <span
                            key={department.name}
                            className={`rounded border px-2 py-0.5 text-[11px] ${
                              department.is_primary
                                ? "border-orange-200 bg-orange-50 text-[#C2410C] font-medium"
                                : "border-gray-200 bg-gray-50 text-gray-600"
                            }`}
                          >
                            {department.name}
                          </span>
                        ))}

                        {pub.publication_year && (
                          <span className="inline-flex items-center gap-1 text-gray-500">
                            <Calendar className="h-3.5 w-3.5" />
                            <span>{pub.publication_year}</span>
                          </span>
                        )}
                      </div>

                      <h2
                        onClick={() => setActiveModalPub(pub)}
                        className="cursor-pointer font-heading text-base font-semibold text-gray-900 hover:text-[#C2410C] transition line-clamp-2"
                      >
                        {pub.title_en || pub.title_th}
                      </h2>

                      {pub.title_th && pub.title_th !== pub.title_en && (
                        <p className="text-xs text-gray-500 line-clamp-1">{pub.title_th}</p>
                      )}

                      <div className="flex items-center gap-2 text-xs text-gray-700">
                        <Users className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                        <span className="line-clamp-1">
                          {authorsText || pub.lead_researcher_name || "ไม่ระบุผู้แต่ง"}
                        </span>
                      </div>

                      {pub.journal_name && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500">
                          <Building2 className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                          <span className="font-medium text-gray-700">{pub.journal_name}</span>
                          {pub.volume && <span>Vol. {pub.volume}</span>}
                          {pub.issue_number && <span>No. {pub.issue_number}</span>}
                          {pub.page_range && <span>pp. {pub.page_range}</span>}
                        </div>
                      )}

                      {pub.sdgs && pub.sdgs.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {pub.sdgs.map((sdg) => (
                            <span
                              key={sdg.code}
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                            >
                              {sdg.code}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-gray-100 pt-3 lg:flex-col lg:items-end lg:border-t-0 lg:pt-0">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveModalPub(pub)}
                          className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                        >
                          รายละเอียด
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(pub)}
                          title="แก้ไขผลงาน"
                          className="rounded-md border border-gray-200 bg-white p-1.5 text-gray-500 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDeletePublication(
                              pub.id,
                              pub.title_en || pub.title_th || "ผลงาน"
                            )
                          }
                          title="ลบผลงาน"
                          className="rounded-md border border-gray-200 bg-white p-1.5 text-gray-500 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {pub.doi && (
                        <a
                          href={pub.doi.startsWith("http") ? pub.doi : `https://doi.org/${pub.doi}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#C2410C] hover:underline"
                        >
                          <span>DOI</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Publication Detail Modal */}
        {activeModalPub && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4">
            <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl">
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getQuartileBadge(
                        activeModalPub.quartile
                      )}`}
                    >
                      {activeModalPub.quartile || "Unranked"}
                    </span>
                    {activeModalPub.publication_year && (
                      <span className="text-xs text-gray-500">
                        ปี {activeModalPub.publication_year}
                      </span>
                    )}
                  </div>
                  <h2 className="font-heading text-lg font-bold text-gray-900 leading-snug pt-1">
                    {activeModalPub.title_en || activeModalPub.title_th}
                  </h2>
                  {activeModalPub.title_th && activeModalPub.title_th !== activeModalPub.title_en && (
                    <p className="text-xs text-gray-500">{activeModalPub.title_th}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModalPub(null)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                  <div className="rounded-md border border-gray-200 bg-gray-50 p-4 space-y-1">
                    <span className="font-semibold text-gray-500">วารสาร / แหล่งตีพิมพ์</span>
                    <p className="font-semibold text-gray-900">
                      {activeModalPub.journal_name || "-"}
                    </p>
                    {activeModalPub.issn && (
                      <p className="text-gray-500">ISSN: {activeModalPub.issn}</p>
                    )}
                  </div>

                  <div className="rounded-md border border-gray-200 bg-gray-50 p-4 space-y-1">
                    <span className="font-semibold text-gray-500">ฉบับและเลขหน้า</span>
                    <p className="text-gray-800">
                      Volume: {activeModalPub.volume || "-"} | Issue:{" "}
                      {activeModalPub.issue_number || "-"}
                    </p>
                    <p className="text-gray-500">Pages: {activeModalPub.page_range || "-"}</p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-gray-500">คณะผู้วิจัยและผู้แต่ง</h3>
                  <div className="flex flex-wrap gap-2">
                    {activeModalPub.authors && activeModalPub.authors.length > 0 ? (
                      activeModalPub.authors.map((auth, idx) => (
                        <div
                          key={idx}
                          className="rounded-md border border-gray-200 bg-white px-3 py-2 text-xs"
                        >
                          <div className="font-semibold text-gray-900">
                            {auth.prefix_title} {auth.full_name_th || auth.full_name_en}
                          </div>
                          <div className="text-[11px] text-gray-500">
                            {auth.author_role || `ลำดับที่ ${auth.author_order}`}
                          </div>
                        </div>
                      ))
                    ) : (
                      <span className="text-xs text-gray-400">ไม่พบรายชื่อผู้แต่ง</span>
                    )}
                  </div>
                </div>

                {activeModalPub.sdgs && activeModalPub.sdgs.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-gray-500">
                      เป้าหมายการพัฒนาที่ยั่งยืน (SDGs)
                    </h3>
                    <div className="space-y-1.5">
                      {activeModalPub.sdgs.map((sdg) => (
                        <div
                          key={sdg.code}
                          className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs text-gray-700"
                        >
                          <span className="font-semibold text-emerald-800 shrink-0">
                            {sdg.code}
                          </span>
                          <span>{sdg.description_th}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(activeModalPub.doi || activeModalPub.scopus_id) && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4 text-xs">
                    {activeModalPub.doi && (
                      <a
                        href={
                          activeModalPub.doi.startsWith("http")
                            ? activeModalPub.doi
                            : `https://doi.org/${activeModalPub.doi}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md border border-orange-200 bg-orange-50 px-3 py-1.5 font-medium text-[#C2410C] hover:bg-orange-100"
                      >
                        <span>DOI: {activeModalPub.doi}</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {activeModalPub.scopus_id && (
                      <span className="rounded-md border border-gray-200 bg-gray-50 px-3 py-1.5 text-gray-700">
                        Scopus EID: {activeModalPub.scopus_id}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      const p = activeModalPub;
                      setActiveModalPub(null);
                      handleOpenEdit(p);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>แก้ไขข้อมูล</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDeletePublication(
                        activeModalPub.id,
                        activeModalPub.title_en || activeModalPub.title_th || "ผลงาน"
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>ลบผลงาน</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Create / Edit Form Modal */}
        {isFormModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4">
            <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
                <div>
                  <h2 className="font-heading text-lg font-bold text-gray-900">
                    {editingPubId ? "แก้ไขข้อมูลผลงานวิจัย" : "เพิ่มผลงานวิจัยใหม่"}
                  </h2>
                  <p className="text-xs text-gray-500">
                    ระบบจะเชื่อมโยงข้อมูลวารสาร รายชื่อผู้แต่ง และเป้าหมาย SDG อัตโนมัติ
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSavePublication} className="p-6 space-y-6">
                {formError && (
                  <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-gray-700">1. ข้อมูลชื่อบทความ</h3>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      ชื่อบทความภาษาอังกฤษ (Title EN) <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Deep Learning Framework for Smart City Optimization"
                      value={formData.title_en}
                      onChange={(e) => setFormData({ ...formData, title_en: e.target.value })}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      ชื่อบทความภาษาไทย (Title TH)
                    </label>
                    <input
                      type="text"
                      value={formData.title_th}
                      onChange={(e) => setFormData({ ...formData, title_th: e.target.value })}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-gray-700">2. วารสารและการตีพิมพ์</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        ชื่อวารสาร / งานประชุม
                      </label>
                      <input
                        type="text"
                        value={formData.journal_name}
                        onChange={(e) => setFormData({ ...formData, journal_name: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">ISSN</label>
                      <input
                        type="text"
                        value={formData.issn}
                        onChange={(e) => setFormData({ ...formData, issn: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        ประเภทผลงาน
                      </label>
                      <select
                        value={formData.publication_type}
                        onChange={(e) =>
                          setFormData({ ...formData, publication_type: e.target.value })
                        }
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      >
                        <option value="Journal Article">บทความวารสาร (Journal Article)</option>
                        <option value="Conference Proceeding">
                          บทความประชุมวิชาการ (Proceeding)
                        </option>
                        <option value="Review">Review Paper</option>
                        <option value="Book Chapter">Book Chapter</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Quartile
                      </label>
                      <select
                        value={formData.quartile}
                        onChange={(e) => setFormData({ ...formData, quartile: e.target.value })}
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      >
                        <option value="Q1">Quartile 1 (Q1)</option>
                        <option value="Q2">Quartile 2 (Q2)</option>
                        <option value="Q3">Quartile 3 (Q3)</option>
                        <option value="Q4">Quartile 4 (Q4)</option>
                        <option value="Unranked">Unranked</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Percentile (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={formData.percentile}
                        onChange={(e) => setFormData({ ...formData, percentile: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Volume</label>
                      <input
                        type="text"
                        value={formData.volume}
                        onChange={(e) => setFormData({ ...formData, volume: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Issue</label>
                      <input
                        type="text"
                        value={formData.issue_number}
                        onChange={(e) => setFormData({ ...formData, issue_number: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Pages</label>
                      <input
                        type="text"
                        value={formData.page_range}
                        onChange={(e) => setFormData({ ...formData, page_range: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        วันที่ตีพิมพ์
                      </label>
                      <input
                        type="date"
                        value={formData.published_date}
                        onChange={(e) =>
                          setFormData({ ...formData, published_date: e.target.value })
                        }
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        ปีที่ตีพิมพ์ (ค.ศ. / พ.ศ.)
                      </label>
                      <input
                        type="number"
                        value={formData.publication_year}
                        onChange={(e) =>
                          setFormData({ ...formData, publication_year: e.target.value })
                        }
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-gray-700">3. คณะผู้วิจัยและผู้แต่ง</h3>
                  <textarea
                    rows={2}
                    placeholder="ผศ.ดร.สมชาย ใจดี, รศ.ดร.วิชัย สุขเกษม (คั่นด้วยเครื่องหมายจุลภาค)"
                    value={formData.authors_str}
                    onChange={(e) => setFormData({ ...formData, authors_str: e.target.value })}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                  />
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-gray-700">4. รหัสอ้างอิงและลิงก์</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">DOI</label>
                      <input
                        type="text"
                        value={formData.doi}
                        onChange={(e) => setFormData({ ...formData, doi: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Scopus EID
                      </label>
                      <input
                        type="text"
                        value={formData.scopus_id}
                        onChange={(e) => setFormData({ ...formData, scopus_id: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        External URL
                      </label>
                      <input
                        type="text"
                        value={formData.external_url}
                        onChange={(e) => setFormData({ ...formData, external_url: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-gray-700">
                    5. เป้าหมายการพัฒนาที่ยั่งยืน (SDG Goals)
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: 17 }, (_, i) => `SDG-${i + 1}`).map((code) => {
                      const selected = formData.selected_sdgs.includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => toggleSdg(code)}
                          className={`rounded border px-2.5 py-1 text-xs font-medium transition ${
                            selected
                              ? "border-emerald-600 bg-emerald-50 text-emerald-800 font-semibold"
                              : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300"
                          }`}
                        >
                          {code}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 border-t border-gray-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setIsFormModalOpen(false)}
                    className="rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#C2410C] px-5 py-2 text-xs font-medium text-white hover:bg-[#9A3412] disabled:opacity-50"
                  >
                    {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{editingPubId ? "บันทึกการแก้ไข" : "บันทึกผลงานใหม่"}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
