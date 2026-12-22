"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderKanban,
  Globe2,
  GraduationCap,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";
import { getCached, setCached } from "@/lib/dataCache";
import { useRealtimeRefresh } from "../components/RealtimeProvider";

type Author = {
  id: number;
  researcher_id: number;
  full_name_th: string;
  full_name_en: string;
  prefix_title: string;
  academic_position?: string | null;
  is_internal?: boolean;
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

type LinkedProjectSummary = {
  id: number;
  project_code?: string | null;
  title_th?: string | null;
  status?: string | null;
  status_group?: "CLOSED" | "EXTENDED" | "ONGOING";
  has_extension?: boolean;
  extended_end_date_th?: string | null;
  contract_start_date_th?: string | null;
  contract_end_date_th?: string | null;
  is_overdue?: boolean;
  deadline_alert_text?: string | null;
};

type Publication = {
  id: number;
  title_th?: string | null;
  title_en: string;
  publication_type?: string | null;
  related_project?: string | null;
  is_student_graduation?: string | null;
  database_source?: string | null;
  volume?: string | null;
  issue_number?: string | null;
  page_range?: string | null;
  doi?: string | null;
  scopus_id?: string | null;
  external_url?: string | null;
  quartile?: string | null;
  percentile?: number | null;
  accepted_date?: string | null;
  online_first_date?: string | null;
  published_date?: string | null;
  publication_year?: number | null;
  status?: string | null;
  journal_id?: number | null;
  journal_name?: string | null;
  issn?: string | null;
  lead_researcher_name?: string | null;
  has_external_coauthor?: boolean;
  linked_project?: LinkedProjectSummary | null;
  source_sheet?: string | null;
  source_row_number?: number | null;
  source_file?: string | null;
  source_raw_data?: Record<string, unknown> | null;
  excel_pub_subtype?: string | null;
  conference_name?: string | null;
  conference_location?: string | null;
  conference_country?: string | null;
  conference_level?: string | null;
  conference_start_date?: string | null;
  conference_end_date?: string | null;
  team_roles?: string | null;
  data_source_origin?: string | null;
  excel_lead_author?: string | null;
  authors: Author[];
  sdgs: SDG[];
  departments?: PublicationDepartment[];
  unmapped_department_reason?: string | null;
};

const PAGE_SIZE = 25;

const PUB_EXCEL_PRIORITY_KEYS = [
  "ชื่อบทความ (English)",
  "ชื่อบทความ (ภาษาไทย)",
  "ชื่อบทความประชุมวิชาการ (English)",
  "ชื่อบทความประชุมวิชาการ (ภาษาไทย)",
  "ประเภทบทความวารสาร",
  "ประเภทบทความประชุมวิชาการ",
  "วารสาร/หนังสือ ที่ตีพิมพ์",
  "ชื่อการประชุม",
  "สถานที่จัดการประชุม",
  "ประเทศ",
  "ระดับบทความ",
  "วันที่เริ่มการประชุม (พ.ศ.)",
  "วันที่สิ้นสุดการประชุม (พ.ศ.)",
  "ISSN",
  "Accepted Data",
  "Online-First Date",
  "Published Date",
  "วันเดือนปี ที่ตีพิมพ์",
  "ปีที่ (Volume)",
  "Volume",
  "ฉบับที่ (Number)",
  "หน้าที่ตีพิมพ์",
  "ฐานข้อมูลบทความ",
  "Quartile",
  "Percentile",
  "รหัส DOI",
  "Scopus ID",
  "External URL",
  "SDG",
  "หัวหน้าทีม/เจ้าของผลงาน",
  "ทีมนักวิจัย",
  "ตำแหน่งในทีม",
  "นักวิจัยภายใน",
  "นักวิจัยภายนอก",
  "คณะ/สำนัก/สถาบัน",
  "คณะ/สถานที่ทำงาน",
  "โครงการวิจัย/บริการวิชาการ ที่เกี่ยวข้อง",
  "เป็นบทความวารสารที่นักวิจัยใช้จบการศึกษาเอง",
  "เป็นบทความประชุมวิชาการที่นักวิจัยใช้จบการศึกษาเอง",
  "เป็นบทความที่ตีพิมพ์ในวารสาร",
  "บทความวารสารที่เกี่ยวช้อง",
  "แหล่งที่มาของข้อมูล",
  "Status",
];

function extractPubRawEntries(rawData?: Record<string, unknown> | null): { key: string; value: string }[] {
  if (!rawData || typeof rawData !== "object") return [];
  const skipMetaKeys = new Set(["ที่", "ผู้สร้างข้อมูลคนแรก", "ผู้แก้ไขข้อมูลล่าสุด"]);
  const entries: { key: string; value: string; order: number }[] = [];
  for (const [k, v] of Object.entries(rawData)) {
    if (v === null || v === undefined || skipMetaKeys.has(k)) continue;
    const text = String(v).trim();
    if (!text || text.toLowerCase() === "nan" || text.toLowerCase() === "none" || text === "-") {
      continue;
    }
    const idx = PUB_EXCEL_PRIORITY_KEYS.indexOf(k);
    entries.push({ key: k, value: text, order: idx >= 0 ? idx : 1000 });
  }
  entries.sort((a, b) => a.order - b.order);
  return entries.map(({ key, value }) => ({ key, value }));
}

function getQuartileBadge(q?: string | null) {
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

function getPublicationTypeLabel(type?: string | null): string {
  const t = (type || "").trim();
  if (t === "Journal Article") return "บทความวารสาร";
  if (t === "Conference Proceeding") return "ประชุมวิชาการ";
  if (t === "Review") return "Review Article";
  if (t === "Book Chapter") return "Book Chapter";
  return t || "บทความวารสาร";
}

function formatThaiDate(iso?: string | null): string {
  if (!iso) return "-";
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  const yearBe = parseInt(match[1], 10) + 543;
  const monthIdx = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);
  const months = [
    "ม.ค.",
    "ก.พ.",
    "มี.ค.",
    "เม.ย.",
    "พ.ค.",
    "มิ.ย.",
    "ก.ค.",
    "ส.ค.",
    "ก.ย.",
    "ต.ค.",
    "พ.ย.",
    "ธ.ค.",
  ];
  return `${day} ${months[monthIdx] || match[2]} ${yearBe}`;
}

function buildApaCitation(pub: Publication): string {
  const authorNames = (pub.authors || [])
    .map((a) => a.full_name_en || a.full_name_th)
    .filter(Boolean);
  const authorsPart =
    authorNames.length > 0
      ? authorNames.slice(0, 6).join(", ") + (authorNames.length > 6 ? ", et al." : "")
      : pub.lead_researcher_name || "Unknown Author";
  const yearPart = pub.publication_year ? `(${pub.publication_year})` : "(n.d.)";
  const titlePart = pub.title_en || pub.title_th || "Untitled";
  const journalPart = pub.journal_name || "";
  const volIssue = [
    pub.volume ? `${pub.volume}` : "",
    pub.issue_number ? `(${pub.issue_number})` : "",
  ]
    .filter(Boolean)
    .join("");
  const pagesPart = pub.page_range ? `, ${pub.page_range}` : "";
  const doiPart = pub.doi
    ? ` https://doi.org/${pub.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")}`
    : "";
  return `${authorsPart} ${yearPart}. ${titlePart}. ${journalPart}${
    volIssue ? `, ${volIssue}` : ""
  }${pagesPart}.${doiPart}`.trim();
}

function buildDoiHref(doi: string): string {
  return doi.startsWith("http") ? doi : `https://doi.org/${doi}`;
}

export default function RecordsPage() {
  const [publications, setPublications] = useState<Publication[]>([]);
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedQuartile, setSelectedQuartile] = useState<string>("ALL");
  const [selectedPublicationType, setSelectedPublicationType] = useState<string>("ALL");
  const [selectedDatabase, setSelectedDatabase] = useState<string>("ALL");
  const [selectedCollab, setSelectedCollab] = useState<string>("ALL");
  const [selectedDepartment, setSelectedDepartment] = useState<string>("ALL");
  const [departments, setDepartments] = useState<string[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>("ALL");
  const [knownYears, setKnownYears] = useState<number[]>(() => {
    const years = new Set<number>();
    const cachedAll = getCached<Publication[]>("publications:default");
    if (cachedAll) {
      cachedAll.forEach((p) => {
        if (p.publication_year) years.add(p.publication_year);
      });
    }
    const cachedStats = getCached<{ yearly_trend?: { year?: number }[] }>("stats");
    if (cachedStats?.yearly_trend) {
      cachedStats.yearly_trend.forEach((item) => {
        if (item.year) years.add(item.year);
      });
    }
    return Array.from(years).sort((a, b) => b - a);
  });
  const [selectedSdg, setSelectedSdg] = useState<string>("ALL");
  const [currentPage, setCurrentPage] = useState(1);

  const [activeModalPub, setActiveModalPub] = useState<Publication | null>(null);
  const [modalDetailLoading, setModalDetailLoading] = useState(false);
  const [showExcelTable, setShowExcelTable] = useState(true);
  const [copiedCitation, setCopiedCitation] = useState(false);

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
    const applySearch = (searchStr: string, resetUnset = false) => {
      const params = new URLSearchParams(searchStr);
      const q = params.get("search") || params.get("q");
      const pubType = params.get("type") || params.get("publication_type");
      const quartile = params.get("quartile");
      const db = params.get("database_source") || params.get("db");
      const dept = params.get("department");
      const pubIdParam = params.get("pubId");

      if (q) setSearchQuery(q);
      else if (resetUnset) setSearchQuery("");

      if (pubType) setSelectedPublicationType(pubType);
      else if (resetUnset) setSelectedPublicationType("ALL");

      if (quartile) setSelectedQuartile(quartile.toUpperCase());
      else if (resetUnset) setSelectedQuartile("ALL");

      if (db) setSelectedDatabase(db);
      else if (resetUnset) setSelectedDatabase("ALL");

      if (dept) setSelectedDepartment(dept);
      else if (resetUnset) setSelectedDepartment("ALL");

      if (resetUnset) {
        setSelectedCollab("ALL");
        setSelectedYear("ALL");
        setSelectedSdg("ALL");
        setCurrentPage(1);
      }

      if (pubIdParam && /^\d+$/.test(pubIdParam)) {
        setModalDetailLoading(true);
        fetch(apiUrl(`/api/publications/${pubIdParam}`))
          .then((res) => (res.ok ? res.json() : null))
          .then((fullData: Publication | null) => {
            if (fullData) setActiveModalPub(fullData);
          })
          .catch(() => {})
          .finally(() => setModalDetailLoading(false));
      }
    };

    const timer = setTimeout(() => {
      applySearch(window.location.search, false);
      setInitialized(true);
    }, 0);

    const handleUrlSync = (event: Event) => {
      const detail = (event as CustomEvent<{ pathname?: string; search?: string }>).detail;
      if (detail?.pathname === "/records") {
        applySearch(detail.search || "", true);
      }
    };
    window.addEventListener("kmutnb:url-sync", handleUrlSync);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("kmutnb:url-sync", handleUrlSync);
    };
  }, []);

  const fetchPublications = async (silent = false) => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.append("q", searchQuery.trim());
    if (selectedQuartile !== "ALL") params.append("quartile", selectedQuartile);
    if (selectedPublicationType !== "ALL")
      params.append("publication_type", selectedPublicationType);
    if (selectedDatabase !== "ALL") params.append("database_source", selectedDatabase);
    if (selectedCollab !== "ALL") params.append("collab", selectedCollab);
    if (selectedDepartment !== "ALL") params.append("department", selectedDepartment);
    if (selectedYear !== "ALL") params.append("year", selectedYear);
    if (selectedSdg !== "ALL") params.append("sdg", selectedSdg);

    const qs = params.toString();
    const cacheKey = qs ? `publications:${qs}` : "publications:default";
    const cached = getCached<Publication[]>(cacheKey);
    if (cached) {
      setPublications(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }

    try {
      const res = await fetch(apiUrl(`/api/publications?${qs}`));
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : [];
        setPublications(list);
        setCached(cacheKey, list);
        if (list.length > 0) {
          setKnownYears((prev) => {
            const years = new Set<number>(prev);
            let changed = false;
            list.forEach((p: Publication) => {
              if (p.publication_year && !years.has(p.publication_year)) {
                years.add(p.publication_year);
                changed = true;
              }
            });
            return changed ? Array.from(years).sort((a, b) => b - a) : prev;
          });
        }
      } else if (!silent && !cached) {
        setPublications([]);
      }
    } catch {
      console.warn("Backend API (/api/publications) is currently unreachable.");
      if (!silent && !cached) setPublications([]);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialized) return;
    // 0ms immediate fetch when switching tabs/dropdowns; tiny 60ms debounce only while typing
    const delay = searchQuery.trim() ? 60 : 0;
    const timer = setTimeout(() => {
      setCurrentPage(1);
      void fetchPublications();
    }, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    initialized,
    searchQuery,
    selectedQuartile,
    selectedPublicationType,
    selectedDatabase,
    selectedCollab,
    selectedDepartment,
    selectedYear,
    selectedSdg,
  ]);

  const fetchDepartments = () => {
    const cached = getCached<{ name: string }[]>("departments");
    if (cached) {
      setDepartments(cached.map((item) => item.name));
    }
    fetch(apiUrl("/api/departments"))
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setCached("departments", data);
          setDepartments(data.map((item: { name: string }) => item.name));
        }
      })
      .catch(() => {
        if (!cached) setDepartments([]);
      });
  };

  const fetchAllYears = () => {
    fetch(apiUrl("/api/stats"))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.yearly_trend && Array.isArray(data.yearly_trend)) {
          setCached("stats", data);
          setKnownYears((prev) => {
            const years = new Set<number>(prev);
            data.yearly_trend.forEach((item: { year?: number }) => {
              if (typeof item.year === "number" && item.year > 1900) {
                years.add(item.year);
              }
            });
            return Array.from(years).sort((a, b) => b - a);
          });
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDepartments();
      fetchAllYears();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useRealtimeRefresh(["publications", "researchers", "import", "database"], () => {
    if (initialized) {
      fetchPublications(true);
    }
    fetchDepartments();
    fetchAllYears();
  });

  useEffect(() => {
    if (!feedbackToast) return;
    const t = setTimeout(() => setFeedbackToast(null), 4000);
    return () => clearTimeout(t);
  }, [feedbackToast]);

  const availableYears = useMemo(() => {
    const years = new Set<number>(knownYears);
    publications.forEach((p) => {
      if (p.publication_year) years.add(p.publication_year);
    });
    if (selectedYear !== "ALL") {
      const parsed = Number(selectedYear);
      if (!Number.isNaN(parsed) && parsed > 1900) years.add(parsed);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [knownYears, publications, selectedYear]);

  const summaryStats = useMemo(() => {
    let journalCount = 0;
    let proceedingCount = 0;
    let q1Count = 0;
    let extCollabCount = 0;
    for (const p of publications) {
      if (p.publication_type === "Conference Proceeding") proceedingCount += 1;
      else journalCount += 1;
      if ((p.quartile || "").toUpperCase() === "Q1") q1Count += 1;
      if (p.has_external_coauthor) extCollabCount += 1;
    }
    return {
      total: publications.length,
      journalCount,
      proceedingCount,
      q1Count,
      extCollabCount,
    };
  }, [publications]);

  const totalPages = Math.max(1, Math.ceil(publications.length / PAGE_SIZE));
  const paginatedPublications = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return publications.slice(start, start + PAGE_SIZE);
  }, [publications, currentPage]);

  const openPublicationModal = async (pub: Publication) => {
    setCopiedCitation(false);
    setShowExcelTable(true);
    setActiveModalPub(pub);
    setModalDetailLoading(true);
    try {
      const res = await fetch(apiUrl(`/api/publications/${pub.id}`));
      if (res.ok) {
        const fullData: Publication = await res.json();
        setActiveModalPub(fullData);
      }
    } catch {
      console.warn("Unable to load extended publication details.");
    } finally {
      setModalDetailLoading(false);
    }
  };

  const handleCopyCitation = async (pub: Publication) => {
    const citation = buildApaCitation(pub);
    try {
      await navigator.clipboard.writeText(citation);
      setCopiedCitation(true);
      setTimeout(() => setCopiedCitation(false), 2000);
    } catch {
      setFeedbackToast({ type: "error", message: "ไม่สามารถคัดลอกข้อความอ้างอิงอัตโนมัติได้" });
    }
  };

  const handleExport = (format: "xlsx" | "csv") => {
    setIsExporting(format);
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.append("q", searchQuery.trim());
    if (selectedQuartile !== "ALL") params.append("quartile", selectedQuartile);
    if (selectedPublicationType !== "ALL")
      params.append("publication_type", selectedPublicationType);
    if (selectedDatabase !== "ALL") params.append("database_source", selectedDatabase);
    if (selectedCollab !== "ALL") params.append("collab", selectedCollab);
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
    selectedDatabase !== "ALL" ||
    selectedCollab !== "ALL" ||
    selectedDepartment !== "ALL" ||
    selectedYear !== "ALL" ||
    selectedSdg !== "ALL";

  const activeInternalAuthors = useMemo(
    () => (activeModalPub?.authors || []).filter((a) => a.is_internal !== false),
    [activeModalPub]
  );
  const activeExternalAuthors = useMemo(
    () => (activeModalPub?.authors || []).filter((a) => a.is_internal === false),
    [activeModalPub]
  );
  const activeExcelEntries = useMemo(
    () => extractPubRawEntries(activeModalPub?.source_raw_data),
    [activeModalPub]
  );

  return (
    <main className="flex-1 bg-transparent text-gray-900">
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

        {/* Soft Institutional Page Header Banner */}
        <div className="page-header-institutional rounded-2xl p-5 sm:p-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#5668CD]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="text-gray-800 font-medium">ผลงานตีพิมพ์</span>
            </nav>
            <div className="section-accent-bar">
              <h1 className="font-heading text-2xl font-bold text-gray-900">
                ทะเบียนผลงานตีพิมพ์และบทความวิชาการ
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                สืบค้นบทความวารสารและประชุมวิชาการ ตรวจสอบระดับ Quartile ฐานข้อมูลดัชนี คณะผู้วิจัย และเปิดลิงก์บทความต้นฉบับ (DOI) ได้โดยตรง
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenCreate}
              className="btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium"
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

        {/* Live Summary Strip (Clickable Quick Filters) */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <button
            type="button"
            onClick={() => {
              setSelectedPublicationType("ALL");
              setSelectedQuartile("ALL");
              setSelectedCollab("ALL");
            }}
            className={`surface-card rounded-xl p-4 text-left transition hover:border-gray-400 ${
              selectedPublicationType === "ALL" &&
              selectedQuartile === "ALL" &&
              selectedCollab === "ALL"
                ? "ring-1 ring-gray-300"
                : ""
            }`}
          >
            <div className="text-[11px] font-medium text-gray-500">ผลงานตามเงื่อนไข</div>
            <div className="mt-1 font-heading text-2xl font-bold text-gray-900 tabular-nums">
              {loading ? "—" : summaryStats.total.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">
              วารสาร {summaryStats.journalCount.toLocaleString()} • ประชุมวิชาการ{" "}
              {summaryStats.proceedingCount.toLocaleString()}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setSelectedPublicationType((prev) =>
                prev === "Journal Article" ? "ALL" : "Journal Article"
              )
            }
            className={`surface-card rounded-xl p-4 text-left transition hover:border-blue-300 ${
              selectedPublicationType === "Journal Article"
                ? "border-blue-400 bg-blue-50/45 ring-1 ring-blue-300"
                : ""
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-gray-500">
              <span>บทความวารสาร</span>
              {selectedPublicationType === "Journal Article" && (
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">
                  กำลังกรอง
                </span>
              )}
            </div>
            <div className="mt-1 font-heading text-2xl font-bold text-blue-700 tabular-nums">
              {loading ? "—" : summaryStats.journalCount.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">
              Journal Article • คลิกเพื่อดูรายการ
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setSelectedPublicationType((prev) =>
                prev === "Conference Proceeding" ? "ALL" : "Conference Proceeding"
              )
            }
            className={`surface-card rounded-xl p-4 text-left transition hover:border-amber-300 ${
              selectedPublicationType === "Conference Proceeding"
                ? "border-amber-400 bg-amber-50/45 ring-1 ring-amber-300"
                : ""
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-gray-500">
              <span>บทความประชุมวิชาการ</span>
              {selectedPublicationType === "Conference Proceeding" && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                  กำลังกรอง
                </span>
              )}
            </div>
            <div className="mt-1 font-heading text-2xl font-bold text-amber-700 tabular-nums">
              {loading ? "—" : summaryStats.proceedingCount.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">
              Conference Paper / Proceeding • คลิกเพื่อดูรายการ
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setSelectedQuartile((prev) => (prev === "Q1" ? "ALL" : "Q1"))
            }
            className={`surface-card rounded-xl p-4 text-left transition hover:border-emerald-300 ${
              selectedQuartile === "Q1"
                ? "border-emerald-400 bg-emerald-50/40 ring-1 ring-emerald-300"
                : ""
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-gray-500">
              <span>บทความระดับ Tier Q1</span>
              {selectedQuartile === "Q1" && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                  กำลังกรอง
                </span>
              )}
            </div>
            <div className="mt-1 font-heading text-2xl font-bold text-emerald-700 tabular-nums">
              {loading ? "—" : summaryStats.q1Count.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">
              {summaryStats.total > 0
                ? `คิดเป็น ${Math.round((summaryStats.q1Count / summaryStats.total) * 100)}% ของผลลัพธ์ • คลิกเพื่อกรอง`
                : "ควอไทล์ที่ 1"}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setSelectedCollab((prev) =>
                prev === "EXTERNAL_COAUTHOR" ? "ALL" : "EXTERNAL_COAUTHOR"
              )
            }
            className={`surface-card rounded-xl p-4 text-left transition hover:border-[#AEB9F2] ${
              selectedCollab === "EXTERNAL_COAUTHOR"
                ? "border-[#7F91EE] bg-[#F1F3FE]/50 ring-1 ring-[#AEB9F2]"
                : ""
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-gray-500">
              <span>ร่วมมือผู้วิจัยภายนอก/ต่างชาติ</span>
              {selectedCollab === "EXTERNAL_COAUTHOR" && (
                <span className="rounded bg-[#E6EAFE] px-1.5 py-0.5 text-[10px] font-semibold text-[#5668CD]">
                  กำลังกรอง
                </span>
              )}
            </div>
            <div className="mt-1 font-heading text-2xl font-bold text-[#5668CD] tabular-nums">
              {loading ? "—" : summaryStats.extCollabCount.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">
              มีผู้แต่งร่วมภายนอก มจพ. • คลิกเพื่อกรอง
            </div>
          </button>
        </section>

        {/* Search & Filter Panel */}
        <section className="surface-card rounded-xl p-5 space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="ค้นหาชื่อบทความ ชื่ออาจารย์ผู้วิจัย ชื่อวารสาร รหัส DOI, Scopus EID หรือโครงการวิจัยที่เกี่ยวข้อง..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-md border border-gray-300 bg-white py-2.5 pl-10 pr-9 text-sm text-gray-900 placeholder-gray-400 focus:border-[#5668CD] focus:outline-none"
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
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#5668CD] focus:outline-none"
              >
                <option value="ALL">ประเภท: ทั้งหมด</option>
                <option value="Journal Article">บทความวารสาร</option>
                <option value="Conference Proceeding">บทความประชุมวิชาการ</option>
                <option value="Review">Review Article</option>
              </select>

              <select
                value={selectedDatabase}
                onChange={(e) => setSelectedDatabase(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#5668CD] focus:outline-none"
              >
                <option value="ALL">ฐานข้อมูล: ทั้งหมด</option>
                <option value="Scopus">Scopus</option>
                <option value="Web of Science">Web of Science</option>
                <option value="TCI">TCI</option>
              </select>

              <select
                value={selectedCollab}
                onChange={(e) => setSelectedCollab(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#5668CD] focus:outline-none"
              >
                <option value="ALL">ลักษณะผลงาน: ทั้งหมด</option>
                <option value="EXTERNAL_COAUTHOR">ร่วมมือภายนอก/ต่างชาติ</option>
                <option value="GRADUATION">ใช้ประกอบการสำเร็จการศึกษา</option>
              </select>

              <select
                value={selectedDepartment}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                className="max-w-[280px] truncate rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#5668CD] focus:outline-none"
              >
                <option value="ALL">หน่วยงาน / ภาควิชา: ทั้งหมด</option>
                {departments.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
                <option value="OTHER_FACULTY">สังกัดคณะอื่น (ไม่พบในทำเนียบคณะวิทย์ฯ)</option>
                <option value="NO_INTERNAL">ไม่มีข้อมูลผู้วิจัยภายใน</option>
                <option value="UNASSIGNED">ไม่สามารถระบุภาควิชาทั้งหมด</option>
              </select>

              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#5668CD] focus:outline-none"
              >
                <option value="ALL">ปีที่ตีพิมพ์: ทั้งหมด</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    ปี {yr} (พ.ศ. {yr + 543})
                  </option>
                ))}
              </select>

              <select
                value={selectedSdg}
                onChange={(e) => setSelectedSdg(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:border-[#5668CD] focus:outline-none"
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
                        ? "border-[#5668CD] bg-[#F1F3FE] text-[#5668CD] font-semibold"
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

        {/* Result Count & Page Info Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
          <span>
            แสดง{" "}
            <strong className="text-gray-900 tabular-nums">
              {publications.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, publications.length)}
            </strong>{" "}
            จากทั้งหมด{" "}
            <strong className="text-gray-900 tabular-nums">
              {publications.length.toLocaleString()}
            </strong>{" "}
            รายการ (หน้า {currentPage} / {totalPages})
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSelectedQuartile("ALL");
                setSelectedPublicationType("ALL");
                setSelectedDatabase("ALL");
                setSelectedCollab("ALL");
                setSelectedDepartment("ALL");
                setSelectedYear("ALL");
                setSelectedSdg("ALL");
              }}
              className="font-medium text-[#5668CD] hover:underline"
            >
              ล้างตัวกรองทั้งหมด
            </button>
          )}
        </div>

        {/* Publications List — Researcher-First Priority */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-36 rounded-xl border border-gray-200 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : publications.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white py-16 text-center">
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
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#5668CD] px-4 py-2 text-xs font-medium text-white hover:bg-[#3D4EB3]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>เพิ่มผลงานใหม่</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {paginatedPublications.map((pub) => {
              const internalAuthors = (pub.authors || []).filter((a) => a.is_internal !== false);
              const externalAuthors = (pub.authors || []).filter((a) => a.is_internal === false);
              const internalNames = internalAuthors
                .map((a) => `${a.prefix_title ? `${a.prefix_title} ` : ""}${a.full_name_th || a.full_name_en}`)
                .filter(Boolean);

              return (
                <article
                  key={pub.id}
                  onClick={() => openPublicationModal(pub)}
                  className="surface-card-hover group cursor-pointer rounded-xl p-5 hover:border-[#AEB9F2]"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-2.5">
                      {/* Row 1: Priority Badges (Quartile, Type, Index DB, Year, Department, Collab) */}
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getQuartileBadge(
                            pub.quartile
                          )}`}
                        >
                          {pub.quartile || "Unranked"}
                          {pub.percentile ? ` • ${pub.percentile}%` : ""}
                        </span>

                        <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700">
                          {getPublicationTypeLabel(pub.publication_type)}
                          {pub.excel_pub_subtype &&
                          pub.excel_pub_subtype !== "Article" &&
                          pub.excel_pub_subtype !== "Conference Paper"
                            ? ` • ${pub.excel_pub_subtype}`
                            : pub.excel_pub_subtype === "Book Chapter"
                              ? " • Book Chapter"
                              : ""}
                        </span>

                        {pub.conference_level && (
                          <span className="rounded border border-blue-200 bg-blue-50/70 px-2 py-0.5 text-[11px] font-medium text-blue-800">
                            {pub.conference_level}
                          </span>
                        )}

                        {pub.database_source && (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50/70 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                            <Database className="h-3 w-3 text-amber-600" />
                            <span>{pub.database_source}</span>
                          </span>
                        )}

                        {pub.has_external_coauthor && (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            <Globe2 className="h-3 w-3 text-[#15803D]" />
                            <span>ร่วมมือภายนอก</span>
                          </span>
                        )}

                        {pub.is_student_graduation?.trim().toUpperCase() === "Y" && (
                          <span className="inline-flex items-center gap-1 rounded border border-[#D5DCFB] bg-[#F1F3FE]/80 px-2 py-0.5 text-[11px] font-medium text-[#5668CD]">
                            <GraduationCap className="h-3 w-3" />
                            <span>สำเร็จการศึกษา</span>
                          </span>
                        )}

                        {pub.departments && pub.departments.length > 0 ? (
                          pub.departments.slice(0, 3).map((department) => (
                            <span
                              key={department.name}
                              className={`rounded border px-2 py-0.5 text-[11px] ${
                                department.is_primary
                                  ? "border-[#D5DCFB] bg-[#F1F3FE] text-[#5668CD] font-medium"
                                  : "border-gray-200 bg-gray-50 text-gray-600"
                              }`}
                            >
                              {department.name}
                            </span>
                          ))
                        ) : pub.unmapped_department_reason ? (
                          <span
                            title={pub.unmapped_department_reason}
                            className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50/80 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                          >
                            <AlertCircle className="h-3 w-3 text-amber-600 shrink-0" />
                            <span>ระบุภาควิชาไม่ได้: {pub.unmapped_department_reason}</span>
                          </span>
                        ) : null}

                        {pub.publication_year && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 ml-auto sm:ml-0">
                            <Calendar className="h-3 w-3" />
                            <span>{pub.publication_year}</span>
                          </span>
                        )}
                      </div>

                      {/* Row 2: Title */}
                      <div>
                        <h2 className="font-heading text-base font-semibold text-gray-900 group-hover:text-[#5668CD] transition leading-snug line-clamp-2">
                          {pub.title_en || pub.title_th}
                        </h2>
                        {pub.title_th && pub.title_th !== pub.title_en && (
                          <p className="mt-0.5 text-xs text-gray-500 line-clamp-1">{pub.title_th}</p>
                        )}
                      </div>

                      {/* Row 3: Faculty Authors Highlighted + External Co-authors */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-700">
                        <Users className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                        <span className="font-medium text-gray-900 line-clamp-1">
                          {internalNames.length > 0
                            ? internalNames.join(", ")
                            : pub.lead_researcher_name ||
                              (pub.authors || []).map((a) => a.full_name_en || a.full_name_th).join(", ") ||
                              "ไม่ระบุผู้แต่ง"}
                        </span>
                        {externalAuthors.length > 0 && (
                          <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600 shrink-0">
                            + ผู้ร่วมวิจัยภายนอก {externalAuthors.length} คน
                          </span>
                        )}
                      </div>

                      {/* Row 4: Journal / Conference Venue + Excel Column Highlights */}
                      {(pub.journal_name || pub.conference_name) && (
                        <div className="space-y-1">
                          {pub.journal_name && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500">
                              <Building2 className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                              <span className="font-medium text-gray-800">{pub.journal_name}</span>
                              {pub.issn && <span className="text-[11px]">ISSN: {pub.issn}</span>}
                              {pub.volume && <span>• Vol. {pub.volume}</span>}
                              {pub.issue_number && <span>No. {pub.issue_number}</span>}
                              {pub.page_range && <span>pp. {pub.page_range}</span>}
                              {pub.published_date && (
                                <span className="text-[11px] text-gray-400">
                                  • ตีพิมพ์ {formatThaiDate(pub.published_date)}
                                </span>
                              )}
                            </div>
                          )}
                          {(pub.conference_name || pub.conference_location || pub.team_roles) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-gray-600">
                              {pub.conference_name && (
                                <span className="inline-flex items-center gap-1 max-w-xl truncate">
                                  <Globe2 className="h-3 w-3 text-gray-400 shrink-0" />
                                  <span className="truncate">งานประชุม: {pub.conference_name}</span>
                                </span>
                              )}
                              {(pub.conference_location || pub.conference_country) && (
                                <span className="inline-flex items-center gap-1 text-gray-500">
                                  <MapPin className="h-3 w-3 text-gray-400 shrink-0" />
                                  <span>
                                    {[pub.conference_location, pub.conference_country]
                                      .filter(Boolean)
                                      .join(", ")}
                                  </span>
                                </span>
                              )}
                              {pub.data_source_origin && (
                                <span className="text-gray-400">
                                  • แหล่งข้อมูล: {pub.data_source_origin}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Row 5: SDGs & Related Project */}
                      {((pub.sdgs && pub.sdgs.length > 0) || pub.related_project) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {pub.sdgs?.map((sdg) => (
                            <span
                              key={sdg.code}
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                            >
                              {sdg.code}
                            </span>
                          ))}
                          {pub.related_project && (
                            <span className="inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] text-gray-600 max-w-md truncate">
                              <FolderKanban className="h-3 w-3 text-[#5668CD] shrink-0" />
                              <span className="truncate">โครงการ: {pub.related_project}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Right Column: Direct Links + Actions */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 lg:flex-col lg:items-end lg:border-t-0 lg:pt-0"
                    >
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openPublicationModal(pub)}
                          className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-[#5668CD] hover:text-[#5668CD] transition"
                        >
                          ดูรายละเอียด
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

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {pub.doi && (
                          <a
                            href={buildDoiHref(pub.doi)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-[#D5DCFB] bg-[#F1F3FE]/80 px-2 py-0.5 text-[11px] font-semibold text-[#5668CD] hover:bg-[#E6EAFE]"
                          >
                            <span>เปิด DOI</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {pub.external_url && (
                          <a
                            href={pub.external_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:border-gray-400 hover:text-gray-900"
                          >
                            <span>ต้นฉบับ</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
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
              onClick={() => {
                setCurrentPage((p) => Math.max(1, p - 1));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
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
              onClick={() => {
                setCurrentPage((p) => Math.min(totalPages, p + 1));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              disabled={currentPage === totalPages}
              className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
            >
              <span>ถัดไป</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* PUBLICATION DETAIL MODAL (Researcher-First Information Hierarchy) */}
        {/* ================================================================= */}
        {activeModalPub && (
          <div
            onClick={() => setActiveModalPub(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/55 p-4 backdrop-blur-[1px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getQuartileBadge(
                        activeModalPub.quartile
                      )}`}
                    >
                      {activeModalPub.quartile || "Unranked"}
                      {activeModalPub.percentile ? ` • Percentile ${activeModalPub.percentile}%` : ""}
                    </span>
                    <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700">
                      {getPublicationTypeLabel(activeModalPub.publication_type)}
                    </span>
                    {activeModalPub.database_source && (
                      <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                        {activeModalPub.database_source}
                      </span>
                    )}
                    {activeModalPub.publication_year && (
                      <span className="text-xs text-gray-500">
                        ปี {activeModalPub.publication_year} (พ.ศ.{" "}
                        {activeModalPub.publication_year + 543})
                      </span>
                    )}
                  </div>
                  <h2 className="font-heading text-lg font-bold text-gray-900 leading-snug">
                    {activeModalPub.title_en || activeModalPub.title_th}
                  </h2>
                  {activeModalPub.title_th &&
                    activeModalPub.title_th !== activeModalPub.title_en && (
                      <p className="text-xs text-gray-500">{activeModalPub.title_th}</p>
                    )}
                  {(!activeModalPub.departments || activeModalPub.departments.length === 0) &&
                    activeModalPub.unmapped_department_reason && (
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900">
                        <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span>ระบุภาควิชาไม่ได้: {activeModalPub.unmapped_department_reason}</span>
                      </div>
                    )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModalPub(null)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 shrink-0"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
                {/* 1. Direct Access Actions (DOI / External Source / Copy APA Citation) */}
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#D5DCFB] bg-[#F1F3FE]/50 p-3.5">
                  {activeModalPub.doi && (
                    <a
                      href={buildDoiHref(activeModalPub.doi)}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium"
                    >
                      <span>เปิดบทความผ่าน DOI</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {activeModalPub.external_url && (
                    <a
                      href={activeModalPub.external_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-800 hover:border-[#5668CD] hover:text-[#5668CD] transition"
                    >
                      <span>เปิดหน้าบทความต้นฉบับ</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopyCitation(activeModalPub)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                  >
                    {copiedCitation ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#15803D]" />
                        <span className="text-[#15803D] font-semibold">คัดลอกการอ้างอิงแล้ว</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-gray-500" />
                        <span>คัดลอกการอ้างอิง (APA)</span>
                      </>
                    )}
                  </button>
                </div>

                {/* 2. Core Bibliographic & Timeline Grid */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-1.5">
                    <span className="font-semibold text-gray-500">วารสาร / แหล่งตีพิมพ์</span>
                    <p className="text-sm font-bold text-gray-900">
                      {activeModalPub.journal_name || "-"}
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-gray-500">
                      <span>ISSN: {activeModalPub.issn || "-"}</span>
                      <span>
                        Vol. {activeModalPub.volume || "-"} / No.{" "}
                        {activeModalPub.issue_number || "-"} / pp.{" "}
                        {activeModalPub.page_range || "-"}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-1.5">
                    <span className="font-semibold text-gray-500">ไทม์ไลน์การตีพิมพ์</span>
                    <div className="space-y-1 text-[11px] text-gray-700">
                      <div className="flex justify-between">
                        <span className="text-gray-500">วันตีพิมพ์ (Published):</span>
                        <span className="font-semibold text-gray-900">
                          {formatThaiDate(activeModalPub.published_date)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">ออนไลน์ก่อนพิมพ์ (Online-First):</span>
                        <span>{formatThaiDate(activeModalPub.online_first_date)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">วันตอบรับ (Accepted):</span>
                        <span>{formatThaiDate(activeModalPub.accepted_date)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-1.5">
                    <span className="font-semibold text-gray-500">รหัสอ้างอิงและฐานข้อมูลดัชนี</span>
                    <div className="space-y-1 text-[11px] text-gray-700">
                      <div>
                        <span className="text-gray-500">ฐานข้อมูล: </span>
                        <span className="font-semibold text-gray-900">
                          {activeModalPub.database_source || "-"}
                        </span>
                      </div>
                      <div className="break-all">
                        <span className="text-gray-500">DOI: </span>
                        <span className="font-mono text-gray-900">{activeModalPub.doi || "-"}</span>
                      </div>
                      <div>
                        <span className="text-gray-500">Scopus EID: </span>
                        <span className="font-mono text-gray-900">
                          {activeModalPub.scopus_id || "-"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-1.5">
                    <span className="font-semibold text-gray-500">บริบทและเกณฑ์คุณภาพ</span>
                    <div className="space-y-1 text-[11px] text-gray-700">
                      <div>
                        <span className="text-gray-500">ระดับคุณภาพ: </span>
                        <span className="font-semibold text-gray-900">
                          {activeModalPub.quartile || "Unranked"}
                          {activeModalPub.percentile
                            ? ` (Percentile ${activeModalPub.percentile}%)`
                            : ""}
                        </span>
                      </div>
                      <div>
                        <span className="text-gray-500">ใช้ประกอบการสำเร็จการศึกษา: </span>
                        <span className="font-semibold text-gray-900">
                          {activeModalPub.is_student_graduation?.trim().toUpperCase() === "Y"
                            ? "ใช่ (นักวิจัย/นักศึกษาใช้สำเร็จการศึกษา)"
                            : "ไม่ใช่"}
                        </span>
                      </div>
                      <div>
                        <span className="text-gray-500">ความร่วมมือภายนอก: </span>
                        <span className="font-semibold text-gray-900">
                          {activeModalPub.has_external_coauthor
                            ? `มีผู้ร่วมวิจัยภายนอก ${activeExternalAuthors.length} คน`
                            : "นักวิจัยภายใน มจพ."}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Related Project (if linked — includes Grant Extension / Overdue Alert) */}
                {activeModalPub.related_project && (
                  <div
                    className={`rounded-lg border p-3.5 space-y-2 ${
                      activeModalPub.linked_project?.is_overdue
                        ? "border-red-300 bg-red-50/70"
                        : "border-amber-200 bg-amber-50/50"
                    }`}
                  >
                    {activeModalPub.linked_project?.deadline_alert_text && (
                      <p className="text-xs font-bold text-[#991B1B]">
                        {activeModalPub.linked_project.deadline_alert_text}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="text-[11px] font-semibold text-amber-900">
                          โครงการวิจัย / บริการวิชาการที่เกี่ยวข้อง
                          {activeModalPub.linked_project?.project_code
                            ? ` (${activeModalPub.linked_project.project_code})`
                            : ""}
                        </div>
                        <p className="text-xs font-medium text-gray-900">
                          {activeModalPub.related_project}
                        </p>
                        {activeModalPub.linked_project && (
                          <p className="text-[11px] text-gray-600">
                            สถานะโครงการ:{" "}
                            <strong>
                              {activeModalPub.linked_project.status_group === "CLOSED"
                                ? "ปิดทุนแล้ว"
                                : activeModalPub.linked_project.has_extension
                                  ? `ขยายเวลาถึง ${activeModalPub.linked_project.extended_end_date_th || "-"}`
                                  : activeModalPub.linked_project.status || "อยู่ระหว่างดำเนินการ"}
                            </strong>
                            {activeModalPub.linked_project.contract_start_date_th &&
                            activeModalPub.linked_project.contract_end_date_th
                              ? ` • สัญญา ${activeModalPub.linked_project.contract_start_date_th} – ${activeModalPub.linked_project.contract_end_date_th}`
                              : ""}
                          </p>
                        )}
                      </div>
                      <Link
                        href={`/projects?q=${encodeURIComponent(
                          activeModalPub.linked_project?.project_code ||
                            activeModalPub.related_project.slice(0, 40)
                        )}`}
                        className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50 shrink-0"
                      >
                        <span>ดูในทะเบียนทุน</span>
                        <ChevronRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                )}

                {/* 4. Authors: Split Internal KMUTNB vs External Collaborators */}
                <div className="space-y-3">
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-gray-600">
                      นักวิจัยภายในคณะวิทยาศาสตร์ประยุกต์ / มจพ. ({activeInternalAuthors.length} คน)
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {activeInternalAuthors.length > 0 ? (
                        activeInternalAuthors.map((auth, idx) => (
                          <Link
                            key={auth.id || idx}
                            href={`/researchers?q=${encodeURIComponent(
                              auth.full_name_th || auth.full_name_en || ""
                            )}`}
                            className="group rounded-lg border border-[#D5DCFB] bg-[#F1F3FE]/50 px-3 py-2 text-xs hover:border-[#5668CD] hover:bg-[#F1F3FE] transition"
                          >
                            <div className="font-semibold text-gray-900 group-hover:text-[#5668CD]">
                              {auth.prefix_title ? `${auth.prefix_title} ` : ""}
                              {auth.full_name_th || auth.full_name_en}
                            </div>
                            <div className="text-[11px] text-gray-500">
                              {auth.department_name || auth.faculty_name || "มจพ."}
                              {auth.author_role ? ` • ${auth.author_role}` : ""}
                            </div>
                          </Link>
                        ))
                      ) : (
                        <span className="text-xs text-gray-400">ไม่พบรายชื่อผู้แต่งภายใน</span>
                      )}
                    </div>
                  </div>

                  {activeExternalAuthors.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-gray-600">
                        ผู้ร่วมวิจัยภายนอก / นานาชาติ ({activeExternalAuthors.length} คน)
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {activeExternalAuthors.map((auth, idx) => (
                          <span
                            key={auth.id || idx}
                            className="rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-700"
                          >
                            {auth.prefix_title ? `${auth.prefix_title} ` : ""}
                            {auth.full_name_en || auth.full_name_th}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. SDGs */}
                {activeModalPub.sdgs && activeModalPub.sdgs.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-gray-600">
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

                {/* 6. Full Original Excel Columns Table */}
                <div className="border-t border-gray-200 pt-4 space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowExcelTable((prev) => !prev)}
                    className="flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 text-xs font-semibold text-emerald-950 hover:bg-emerald-50 transition"
                  >
                    <span className="flex flex-wrap items-center gap-2 text-left">
                      <FileSpreadsheet className="h-4 w-4 text-[#15803D] shrink-0" />
                      <span>
                        รายละเอียดตามคอลัมน์ในไฟล์ Excel ต้นฉบับ ({activeExcelEntries.length} คอลัมน์)
                      </span>
                      {activeModalPub.source_sheet && (
                        <span className="rounded bg-white border border-emerald-200 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                          ชีต: {activeModalPub.source_sheet}
                          {activeModalPub.source_row_number
                            ? ` • แถว ${activeModalPub.source_row_number}`
                            : ""}
                        </span>
                      )}
                    </span>
                    {modalDetailLoading ? (
                      <span className="text-[11px] text-gray-500">กำลังโหลดคอลัมน์ Excel...</span>
                    ) : showExcelTable ? (
                      <ChevronUp className="h-4 w-4 text-emerald-700 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-emerald-700 shrink-0" />
                    )}
                  </button>

                  {showExcelTable && (
                    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                      {activeExcelEntries.length > 0 ? (
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-gray-200 bg-gray-50 text-[11px] text-gray-500">
                              <th className="w-44 sm:w-64 px-3.5 py-2 font-semibold border-r border-gray-200">
                                ชื่อคอลัมน์ใน Excel
                              </th>
                              <th className="px-3.5 py-2 font-semibold">ข้อมูลที่บันทึกไว้</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {activeExcelEntries.map((entry, idx) => {
                              const isUrl = /^https?:\/\//i.test(entry.value);
                              return (
                                <tr
                                  key={`${entry.key}-${idx}`}
                                  className="align-top hover:bg-gray-50/70"
                                >
                                  <th className="w-44 sm:w-64 bg-gray-50/70 px-3.5 py-2 font-medium text-gray-700 border-r border-gray-200">
                                    {entry.key}
                                  </th>
                                  <td className="px-3.5 py-2 text-gray-900 whitespace-pre-wrap break-words">
                                    {isUrl ? (
                                      <a
                                        href={entry.value}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-[#5668CD] hover:underline break-all"
                                      >
                                        <span>{entry.value}</span>
                                        <ExternalLink className="h-3 w-3 shrink-0" />
                                      </a>
                                    ) : (
                                      entry.value
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      ) : !modalDetailLoading ? (
                        <p className="p-4 text-xs text-gray-500">
                          รายการนี้ถูกเพิ่มผ่านระบบโดยตรง (ไม่มีข้อมูลคอลัมน์จากไฟล์ Excel ต้นฉบับ)
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50 px-6 py-3">
                <span className="text-[11px] text-gray-500 truncate max-w-md">
                  {activeModalPub.source_file
                    ? `ไฟล์อ้างอิง: ${activeModalPub.source_file}${
                        activeModalPub.source_sheet ? ` (ชีต: ${activeModalPub.source_sheet}` : ""
                      }${
                        activeModalPub.source_row_number
                          ? `, แถวที่ ${activeModalPub.source_row_number})`
                          : activeModalPub.source_sheet
                            ? ")"
                            : ""
                      }`
                    : `รหัสอ้างอิงบทความ: #${activeModalPub.id}`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const p = activeModalPub;
                      setActiveModalPub(null);
                      handleOpenEdit(p);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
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
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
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
            <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-xl">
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
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">ISSN</label>
                      <input
                        type="text"
                        value={formData.issn}
                        onChange={(e) => setFormData({ ...formData, issn: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Volume</label>
                      <input
                        type="text"
                        value={formData.volume}
                        onChange={(e) => setFormData({ ...formData, volume: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Issue</label>
                      <input
                        type="text"
                        value={formData.issue_number}
                        onChange={(e) => setFormData({ ...formData, issue_number: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Pages</label>
                      <input
                        type="text"
                        value={formData.page_range}
                        onChange={(e) => setFormData({ ...formData, page_range: e.target.value })}
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-[#5668CD] focus:outline-none"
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
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#5668CD] px-5 py-2 text-xs font-medium text-white hover:bg-[#3D4EB3] disabled:opacity-50"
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
