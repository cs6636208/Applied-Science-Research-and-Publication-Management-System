"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  BookOpen,
  Building,
  Building2,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coins,
  ExternalLink,
  FileSpreadsheet,
  FolderKanban,
  Info,
  Layers,
  Loader2,
  Search,
  Sparkles,
  User,
  Users,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";
import { getCached, setCached } from "@/lib/dataCache";
import { useRealtimeRefresh } from "../components/RealtimeProvider";

type ProjectResearcher = {
  researcher_id: number;
  prefix_title?: string | null;
  full_name_th: string;
  full_name_en?: string | null;
  academic_position?: string | null;
  department_name?: string | null;
  role: string;
};

type InstallmentItem = {
  label: string;
  value: string;
};

type ProjectExtensionItem = {
  id?: number;
  source: "EXCEL" | "SYSTEM";
  previous_end_date?: string | null;
  requested_end_date?: string | null;
  approved_end_date?: string | null;
  approved_end_date_th?: string | null;
  reason?: string | null;
  status?: string | null;
  created_at?: string | null;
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
  status_group?: "CLOSED" | "EXTENDED" | "ONGOING";
  contract_start_date?: string | null;
  contract_end_date?: string | null;
  contract_start_date_th?: string | null;
  contract_end_date_th?: string | null;
  contract_dates_source?: "EXCEL" | "FISCAL_YEAR_DEFAULT" | "UNKNOWN";
  has_extension?: boolean;
  extended_end_date?: string | null;
  extended_end_date_th?: string | null;
  extension_note?: string | null;
  extensions?: ProjectExtensionItem[];
  effective_deadline?: string | null;
  effective_deadline_th?: string | null;
  is_overdue?: boolean;
  overdue_days?: number;
  deadline_alert_level?: "CLOSED" | "NORMAL" | "DUE_SOON" | "EXTENDED_ACTIVE" | "OVERDUE" | "OVERDUE_EXTENDED";
  deadline_alert_text?: string | null;
  funding_source_id?: number | null;
  funding_source_name: string | null;
  funding_source_type: string | null;
  program_group: string;
  program_label: string;
  program_name_th: string;
  program_summary: string;
  program_url: string;
  program_portal_url?: string;
  agency_url: string;
  agency_description?: string;
  department_name?: string | null;
  research_category?: string | null;
  closed_date?: string | null;
  coordinating_agency?: string | null;
  publication_output?: string | null;
  utilization?: string | null;
  installments?: InstallmentItem[];
  advisor_name?: string | null;
  fellow_name?: string | null;
  nationality?: string | null;
  remarks?: string | null;
  source_sheet?: string | null;
  researchers: ProjectResearcher[];
};

type ProjectDetail = Project & {
  program_who_is_eligible?: string;
  program_activities?: string[];
  program_official_label?: string;
  program_portal_label?: string;
  source_file?: string | null;
  source_row_number?: number | null;
  source_raw_data?: Record<string, unknown> | null;
};

type ProjectSummary = {
  total_projects: number;
  total_budget: number;
  closed_count: number;
  ongoing_count: number;
  extended_count: number;
  overdue_count: number;
};

type GrantProgramInfo = {
  key: string;
  short_label: string;
  name_th: string;
  name_en: string;
  category: "INTERNAL" | "EXTERNAL";
  what_it_does: string;
  who_is_eligible: string;
  activities: string[];
  official_url: string;
  official_label: string;
  portal_url: string;
  portal_label: string;
  project_count: number;
  total_budget: number;
  closed_count: number;
  ongoing_count: number;
  extended_count: number;
  year_min: number | null;
  year_max: number | null;
};

type FundingAgencyInfo = {
  id: number;
  name: string;
  source_type: "INTERNAL" | "EXTERNAL";
  program_group: string;
  project_count: number;
  total_budget: number;
  official_url: string;
  description: string;
};

const LEGACY_TAG_MAP: Record<string, { program: string; source: "INTERNAL" | "EXTERNAL" }> = {
  FF: { program: "FF", source: "INTERNAL" },
  NEW: { program: "NEW", source: "INTERNAL" },
  KNOW: { program: "KNOW", source: "INTERNAL" },
  BASIC: { program: "BASIC", source: "INTERNAL" },
  PHD: { program: "PHD", source: "INTERNAL" },
  POSTDOC: { program: "POSTDOC", source: "INTERNAL" },
  "SCI-": { program: "SCI_APPLIED", source: "INTERNAL" },
  SCI_APPLIED: { program: "SCI_APPLIED", source: "INTERNAL" },
  EXT_GOV: { program: "EXT_GOV", source: "EXTERNAL" },
  EXT_PRIVATE: { program: "EXT_PRIVATE", source: "EXTERNAL" },
};

const WORKFLOW_STEPS = [
  { key: "disburse", label: "เบิกงบประมาณ" },
  { key: "progress", label: "รายงานความก้าวหน้า" },
  { key: "final", label: "ส่งรายงานฉบับสมบูรณ์" },
  { key: "closed", label: "ปิดโครงการ" },
];

function getWorkflowStepIndex(proj: Project): number {
  if (proj.status_group === "CLOSED") return 3;
  if (proj.status_group === "EXTENDED") return 1;
  const statusText = (proj.status || "").toLowerCase();
  if (
    statusText.includes("ฉบับสมบูรณ์") ||
    statusText.includes("ส่งเล่ม") ||
    statusText.includes("ตีพิมพ์") ||
    Boolean(proj.publication_output)
  ) {
    return 2;
  }
  if (
    statusText.includes("ความก้าวหน้า") ||
    statusText.includes("รายงาน") ||
    statusText.includes("50%") ||
    (proj.installments && proj.installments.length >= 2)
  ) {
    return 1;
  }
  return 0;
}

const THAI_MONTH_CLIENT: Record<string, number> = {
  "มกราคม": 1, "ม.ค.": 1, "มค.": 1, "มค": 1,
  "กุมภาพันธ์": 2, "ก.พ.": 2, "กพ.": 2, "กพ": 2,
  "มีนาคม": 3, "มี.ค.": 3, "มีค.": 3, "มีค": 3,
  "เมษายน": 4, "เม.ย.": 4, "เมย.": 4, "เมย": 4,
  "พฤษภาคม": 5, "พ.ค.": 5, "พค.": 5, "พค": 5,
  "มิถุนายน": 6, "มิ.ย.": 6, "มิย.": 6, "มิย": 6,
  "กรกฎาคม": 7, "ก.ค.": 7, "กค.": 7, "กค": 7,
  "สิงหาคม": 8, "ส.ค.": 8, "สค.": 8, "สค": 8,
  "กันยายน": 9, "ก.ย.": 9, "กย.": 9, "กย": 9,
  "ตุลาคม": 10, "ต.ค.": 10, "ตค.": 10, "ตค": 10,
  "พฤศจิกายน": 11, "พ.ย.": 11, "พย.": 11, "พย": 11,
  "ธันวาคม": 12, "ธ.ค.": 12, "ธค.": 12, "ธค": 12,
};

function parseClientThaiEndDate(text?: string | null): Date | null {
  if (!text) return null;
  const monthKeys = Object.keys(THAI_MONTH_CLIENT).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(?:(\\d{1,2})\\s+)?(${monthKeys.map((k) => k.replace(/\./g, "\\.")).join("|")})\\s*\\.?\\s*(\\d{2,4})`, "g");
  let lastDate: Date | null = null;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const dayStr = m[1];
    const mo = THAI_MONTH_CLIENT[m[2]] || THAI_MONTH_CLIENT[m[2].replace(/\.$/, "")];
    let y = parseInt(m[3], 10);
    if (y < 100) y = 2500 + y - 543;
    else if (y >= 2400) y = y - 543;
    if (mo && y >= 1990 && y <= 2100) {
      const lastDay = new Date(y, mo, 0).getDate();
      const d = dayStr ? Math.min(parseInt(dayStr, 10), lastDay) : lastDay;
      lastDate = new Date(y, mo - 1, d);
    }
  }
  return lastDate;
}

function formatDateBE(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear() + 543}`;
}

function resolveProjectAlert(proj: Project): {
  text: string | null;
  isOverdue: boolean;
  isExtended: boolean;
  level: string;
} {
  // Prefer backend-computed alert whenever available
  if (proj.deadline_alert_text !== undefined) {
    return {
      text: proj.deadline_alert_text || null,
      isOverdue: Boolean(proj.is_overdue),
      isExtended: Boolean(proj.has_extension || proj.status_group === "EXTENDED"),
      level: proj.deadline_alert_level || "NORMAL",
    };
  }

  // Client-side fallback (keeps UI accurate even before Flask restart)
  const st = (proj.status || "").trim();
  const remarks = (proj.remarks || "").trim();
  const isClosed =
    proj.status_group === "CLOSED" ||
    ((st.includes("ปิดทุน") || st.includes("ปิดโครงการ") || st === "คืนทุน") &&
      !st.includes("ยังไม่ปิดทุน") &&
      !st.includes("ขยาย"));
  if (isClosed) {
    return { text: null, isOverdue: false, isExtended: false, level: "CLOSED" };
  }

  const extSource = st.includes("ขยาย") ? st : remarks.includes("ขยาย") ? remarks : "";
  const isExtended = Boolean(extSource);
  let targetDate: Date | null = extSource ? parseClientThaiEndDate(extSource) : null;

  if (!targetDate && proj.end_date) {
    const parsed = new Date(proj.end_date);
    if (!Number.isNaN(parsed.getTime())) targetDate = parsed;
  }
  if (!targetDate) {
    const fyStr = inferFiscalYear(proj.fiscal_year, proj.project_code);
    const fyBe = parseInt(fyStr, 10);
    if (!Number.isNaN(fyBe) && fyBe >= 2550) {
      targetDate = new Date(fyBe - 543, 8, 30); // 30 ก.ย.
    }
  }
  if (!targetDate) {
    return { text: null, isOverdue: false, isExtended, level: "NORMAL" };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((targetDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const beStr = formatDateBE(targetDate);

  if (diffDays < 0) {
    return {
      text: `ต้องปฏิบัติแล้วเสร็จภายใน ${beStr} (เลยกำหนด)`,
      isOverdue: true,
      isExtended,
      level: isExtended ? "OVERDUE_EXTENDED" : "OVERDUE",
    };
  }
  if (isExtended) {
    return {
      text: `ต้องปฏิบัติแล้วเสร็จภายใน ${beStr} (อยู่ระหว่างขยายเวลา)`,
      isOverdue: false,
      isExtended: true,
      level: "EXTENDED_ACTIVE",
    };
  }
  if (diffDays <= 90) {
    return {
      text: `ต้องปฏิบัติแล้วเสร็จภายใน ${beStr} (ใกล้ครบกำหนด)`,
      isOverdue: false,
      isExtended: false,
      level: "DUE_SOON",
    };
  }
  return { text: null, isOverdue: false, isExtended: false, level: "NORMAL" };
}

function getStatusBadge(statusGroup?: string, statusText?: string | null, isOverdue?: boolean) {
  const st = (statusText || "").trim();
  if (st === "คืนทุน") {
    return {
      label: "คืนทุน",
      className: "border-slate-300 bg-slate-100 text-slate-700",
      dot: "bg-slate-500",
    };
  }
  if (statusGroup === "CLOSED") {
    return {
      label: "ปิดทุนแล้ว",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
      dot: "bg-[#15803D]",
    };
  }
  if (statusGroup === "EXTENDED" || st.includes("ขยาย")) {
    return {
      label: "ขอขยายเวลา",
      className: isOverdue
        ? "border-red-300 bg-red-50 text-[#991B1B]"
        : "border-[#D5DCFB] bg-[#F1F3FE] text-[#5668CD]",
      dot: isOverdue ? "bg-[#991B1B]" : "bg-[#7F91EE]",
    };
  }
  if (st.includes("50%") || st.includes("รายงานความก้าวหน้า")) {
    return {
      label: "รายงานความก้าวหน้า",
      className: "border-blue-200 bg-blue-50 text-blue-800",
      dot: "bg-blue-600",
    };
  }
  if (isOverdue) {
    return {
      label: "เลยกำหนดปิดทุน",
      className: "border-red-300 bg-red-50 text-[#991B1B]",
      dot: "bg-[#991B1B]",
    };
  }
  return {
    label: "อยู่ระหว่างดำเนินการ",
    className: "border-amber-200 bg-amber-50 text-amber-800",
    dot: "bg-amber-500",
  };
}

function getProgramBadgeClass(programGroup: string, sourceType?: string | null) {
  if (sourceType === "EXTERNAL" || programGroup.startsWith("EXT_")) {
    return "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100";
  }
  if (programGroup === "SCI_APPLIED") {
    return "bg-[#F1F3FE] text-[#5668CD] border-[#D5DCFB] hover:bg-[#E6EAFE]";
  }
  return "bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100";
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

function formatBudget(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "ไม่ระบุ";
  const num = typeof val === "number" ? val : parseFloat(val);
  if (Number.isNaN(num) || num <= 0) return "ไม่ระบุ";
  return `${num.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`;
}

function formatBudgetCompact(val: number): string {
  if (!val || val <= 0) return "0 บาท";
  if (val >= 1_000_000) {
    return `${(val / 1_000_000).toLocaleString("th-TH", { maximumFractionDigits: 2 })} ล้านบาท`;
  }
  return `${val.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`;
}

const PROJECT_EXCEL_PRIORITY_KEYS = [
  "เลขที่สัญญา",
  "เลขที่สัญญารับทุน",
  "เลขที่คำรับรอง",
  "Proposal ID",
  "ชื่อโครงการ",
  "ชื่อโครงการวิจัย",
  "ชื่อโครงการภาษาไทย",
  "โครงการทุนวิจัย",
  "ชื่อโครงการภาษาอังกฤษ",
  "ชื่อโครงการภาษอังกฤษ",
  "ชื่อโครงการวิจัย (EN)",
  "ประเภทงานวิจัย",
  "ประเภททุน",
  "แหล่งทุน",
  "ภาครัฐ/เอกชน",
  "ปีงบประมาณ",
  "ภาควิชา",
  "ส่วนงาน",
  "คณะ",
  "คณะ/วิทยาลัย",
  "สังกัดหน่วยงานย่อยของนักวิจัย (ตอนเสนอขอ)",
  "หัวหน้าโครงการ",
  "ชื่อหัวหน้าโครงการ",
  "ชื่อหัวหน้าโครงการวิจัย",
  "หัวหน้าโครงการ/ผู้จัดการโครงการ",
  "ชื่อ-สกุล",
  "คณะผู้วิจัย",
  "ชื่อนักศึกษาผู้รับทุน",
  "ชื่อนักวิจัยผู้รับทุน",
  "ชื่ออาจารย์ที่ปรึกษา",
  "ชื่ออาจารย์ที่ปรึกษา (ภาษาไทย)",
  "ชื่ออาจารย์ที่ปรึกษา (ภาษาอังกฤษ)",
  "Nationality",
  "งบประมาณ",
  "งบประมาณสนับสนุน",
  "งบประมาณที่ได้รับ",
  "งบประมาณที่ได้รับจัดสรร",
  "งบประมาณที่เสนอขอ (บาท)",
  "ยอดเงินที่ได้รวม",
  "งวดที่ 1",
  "งวดที่ 2",
  "งวดที่ 3",
  "เริ่มสัญญา",
  "สิ้นสุดสัญญา",
  "สิ่นสุดสัญญา",
  "สถานะ",
  "การดำเนินการ",
  "ทำสัญญา",
  "วันที่ปิดทุน",
  "หน่วยงานที่ผ่านเรื่อง",
  "ตีพิมพ์",
  "ตีพิมพ์ ในวารสาร",
  "นำผลงานไปเสนอ",
  "นำไปใช้ประโยชน์",
  "ฐานข้อมูล",
  "จำนวนบทความ",
  "หมายเหตุ",
];

function extractRawEntries(rawData?: Record<string, unknown> | null): { key: string; value: string }[] {
  if (!rawData || typeof rawData !== "object") return [];
  const entries: { key: string; value: string; order: number }[] = [];
  for (const [k, v] of Object.entries(rawData)) {
    if (v === null || v === undefined) continue;
    const text = String(v).trim();
    if (!text || text.toLowerCase() === "nan" || text.toLowerCase() === "none" || text === "-") {
      continue;
    }
    const isGeneric = k.startsWith("column_");
    const priorityIdx = PROJECT_EXCEL_PRIORITY_KEYS.indexOf(k);
    const order = priorityIdx >= 0 ? priorityIdx : isGeneric ? 2000 : 1000;
    const label = isGeneric ? `คอลัมน์เพิ่มเติม (${k.replace("column_", "#")})` : k;
    entries.push({ key: label, value: text, order });
  }
  entries.sort((a, b) => a.order - b.order);
  return entries.map(({ key, value }) => ({ key, value }));
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [summary, setSummary] = useState<ProjectSummary>({
    total_projects: 0,
    total_budget: 0,
    closed_count: 0,
    ongoing_count: 0,
    extended_count: 0,
    overdue_count: 0,
  });

  // Grant source catalog
  const [programs, setPrograms] = useState<GrantProgramInfo[]>([]);
  const [agencies, setAgencies] = useState<FundingAgencyInfo[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([2569, 2568, 2567, 2566, 2565, 2564]);

  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [sourceType, setSourceType] = useState<"ALL" | "INTERNAL" | "EXTERNAL">("ALL");
  const [programGroup, setProgramGroup] = useState<string>("ALL");
  const [agencyId, setAgencyId] = useState<string>("ALL");
  const [selectedYear, setSelectedYear] = useState<string>("ALL");
  const [statusGroup, setStatusGroup] = useState<string>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [initialized, setInitialized] = useState(false);
  const [urlSyncTick, setUrlSyncTick] = useState(0);

  // Modals
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showRawTable, setShowRawTable] = useState(true);

  // Grant Extension Form state inside Project Detail Modal
  const [isExtensionFormOpen, setIsExtensionFormOpen] = useState(false);
  const [extDateInput, setExtDateInput] = useState("");
  const [extReasonInput, setExtReasonInput] = useState("");
  const [extStatusInput, setExtStatusInput] = useState("อนุมัติขยายเวลา");
  const [extSubmitting, setExtSubmitting] = useState(false);
  const [extError, setExtError] = useState<string | null>(null);
  const [extSuccess, setExtSuccess] = useState<string | null>(null);

  // Funding Source Info Modal ("กดลิงก์เข้าไปดูแหล่งทุนว่าทำอะไรบ้าง")
  const [activeGrantModal, setActiveGrantModal] = useState<GrantProgramInfo | null>(null);
  const [isSourceDirectoryOpen, setIsSourceDirectoryOpen] = useState(false);

  const limit = 20;

  useEffect(() => {
    fetch(apiUrl("/api/funding-sources"))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        setPrograms(data.programs || []);
        setAgencies(data.agencies || []);
        if (Array.isArray(data.available_years) && data.available_years.length > 0) {
          setAvailableYears(data.available_years);
        }
      })
      .catch(() => {
        console.warn("Unable to load funding sources catalog.");
      });
  }, []);

  const fetchProjects = async (silent = false) => {
    const offset = (currentPage - 1) * limit;
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });

    if (searchTerm.trim()) params.set("q", searchTerm.trim());
    if (sourceType !== "ALL") params.set("source_type", sourceType);
    if (programGroup !== "ALL") params.set("program_group", programGroup);
    if (agencyId !== "ALL") params.set("funding_source_id", agencyId);
    if (statusGroup !== "ALL") params.set("status_group", statusGroup);
    if (selectedYear !== "ALL") params.set("year", selectedYear);

    const qs = params.toString();
    const isDefault = qs === `limit=${limit}&offset=0`;
    const cacheKey = isDefault ? "projects:default" : `projects:${qs}`;
    const cached = getCached<{ data?: Project[]; total?: number; summary?: ProjectSummary }>(
      cacheKey
    );
    if (cached) {
      setProjects(cached.data || []);
      setTotalCount(cached.total || 0);
      if (cached.summary) setSummary(cached.summary);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }

    try {
      const res = await fetch(apiUrl(`/api/projects?${qs}`));
      if (res.ok) {
        const data = await res.json();
        setProjects(data.data || []);
        setTotalCount(data.total || 0);
        if (data.summary) setSummary(data.summary);
        setCached(cacheKey, data);
      } else if (!silent && !cached) {
        setProjects([]);
        setTotalCount(0);
      }
    } catch {
      console.warn("Backend API (/api/projects) is currently unreachable.");
      if (!silent && !cached) {
        setProjects([]);
        setTotalCount(0);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    const applySearch = (searchStr: string, resetUnset = false) => {
      const params = new URLSearchParams(searchStr);
      const tag = params.get("tag");
      const program = params.get("program");
      const source = params.get("source");
      const statusGroupParam = params.get("status_group")?.trim().toUpperCase();
      const q = params.get("q") || params.get("search");
      const year = params.get("year");
      const projectIdParam = params.get("projectId");

      const resolvedKey = (program || tag || "").trim().toUpperCase();
      const mappedTag = resolvedKey ? LEGACY_TAG_MAP[resolvedKey] : undefined;

      if (q) setSearchTerm(q);
      else if (tag && !mappedTag && !program) setSearchTerm(tag);
      else if (resetUnset) setSearchTerm("");

      if (year) setSelectedYear(year);
      else if (resetUnset) setSelectedYear("ALL");

      if (source === "INTERNAL" || source === "EXTERNAL") {
        setSourceType(source);
      } else if (mappedTag) {
        setSourceType(mappedTag.source);
      } else if (resetUnset) {
        setSourceType("ALL");
      }

      if (
        statusGroupParam === "CLOSED" ||
        statusGroupParam === "ONGOING" ||
        statusGroupParam === "EXTENDED" ||
        statusGroupParam === "OVERDUE"
      ) {
        setStatusGroup(statusGroupParam);
      } else if (resetUnset) {
        setStatusGroup("ALL");
      }

      if (mappedTag) {
        setProgramGroup(mappedTag.program);
      } else if (program) {
        setProgramGroup(program.toUpperCase());
      } else if (resetUnset) {
        setProgramGroup("ALL");
      }

      if (resetUnset) {
        setAgencyId("ALL");
        setCurrentPage(1);
        setUrlSyncTick((prev) => prev + 1);
      }

      if (projectIdParam && /^\d+$/.test(projectIdParam)) {
        setDetailLoading(true);
        fetch(apiUrl(`/api/projects/${projectIdParam}`))
          .then((res) => (res.ok ? res.json() : null))
          .then((fullData: ProjectDetail | null) => {
            if (fullData) setActiveProject(fullData);
          })
          .catch(() => {})
          .finally(() => setDetailLoading(false));
      }
    };

    const timer = setTimeout(() => {
      applySearch(window.location.search, false);
      setInitialized(true);
    }, 0);

    const handleUrlSync = (event: Event) => {
      const detail = (event as CustomEvent<{ pathname?: string; search?: string }>).detail;
      if (detail?.pathname === "/projects") {
        applySearch(detail.search || "", true);
      }
    };
    window.addEventListener("kmutnb:url-sync", handleUrlSync);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("kmutnb:url-sync", handleUrlSync);
    };
  }, []);

  useEffect(() => {
    if (!initialized) return;
    const timer = setTimeout(() => {
      void fetchProjects();
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, currentPage, sourceType, programGroup, agencyId, selectedYear, statusGroup, urlSyncTick]);

  useRealtimeRefresh(["projects", "researchers", "import", "database"], () => {
    if (initialized) {
      fetchProjects(true);
    }
    if (activeProject?.id) {
      fetch(apiUrl(`/api/projects/${activeProject.id}`))
        .then((res) => (res.ok ? res.json() : null))
        .then((fullData: ProjectDetail | null) => {
          if (fullData) setActiveProject(fullData);
        })
        .catch(() => {});
    }
  });

  const openProjectDetail = async (proj: Project) => {
    setActiveProject(proj);
    setShowRawTable(true);
    setIsExtensionFormOpen(false);
    setExtError(null);
    setExtSuccess(null);
    setExtDateInput("");
    setExtReasonInput("");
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

  const handleSubmitExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    if (!extDateInput) {
      setExtError("กรุณาระบุวันที่สิ้นสุดใหม่ที่ขอขยายเวลา");
      return;
    }
    setExtSubmitting(true);
    setExtError(null);
    setExtSuccess(null);
    try {
      const res = await fetch(apiUrl(`/api/projects/${activeProject.id}/extensions`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requested_end_date: extDateInput,
          reason: extReasonInput.trim() || "ขอขยายระยะเวลาดำเนินโครงการเนื่องจากงานวิจัย/การตีพิมพ์ยังไม่แล้วเสร็จตามรอบปีงบประมาณ",
          status: extStatusInput,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถบันทึกการขยายเวลาโครงการได้");
      }
      setActiveProject(data.project);
      setIsExtensionFormOpen(false);
      setExtDateInput("");
      setExtReasonInput("");
      setExtSuccess("บันทึกการขยายระยะเวลาโครงการเรียบร้อยแล้ว");
      fetchProjects();
    } catch (err) {
      setExtError(err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์");
    } finally {
      setExtSubmitting(false);
    }
  };

  const openGrantInfoByKey = (key: string) => {
    const found = programs.find((p) => p.key === key);
    if (found) {
      setActiveGrantModal(found);
    } else {
      setIsSourceDirectoryOpen(true);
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
    setProgramGroup("ALL");
    setAgencyId("ALL");
    setSelectedYear("ALL");
    setStatusGroup("ALL");
    setCurrentPage(1);
  };

  const selectProgram = (prog: GrantProgramInfo) => {
    const isSame = programGroup === prog.key;
    setProgramGroup(isSame ? "ALL" : prog.key);
    setSourceType(isSame ? "ALL" : prog.category);
    setAgencyId("ALL");
    setCurrentPage(1);
  };

  const selectAgency = (agency: FundingAgencyInfo) => {
    setAgencyId(String(agency.id));
    setProgramGroup("ALL");
    setSourceType(agency.source_type);
    setCurrentPage(1);
    setIsSourceDirectoryOpen(false);
    setActiveGrantModal(null);
  };

  const selectedProgramInfo = useMemo(
    () => programs.find((p) => p.key === programGroup) || null,
    [programs, programGroup]
  );

  const selectedAgencyInfo = useMemo(
    () => agencies.find((a) => String(a.id) === agencyId) || null,
    [agencies, agencyId]
  );

  const internalPrograms = useMemo(
    () => programs.filter((p) => p.category === "INTERNAL"),
    [programs]
  );
  const externalPrograms = useMemo(
    () => programs.filter((p) => p.category === "EXTERNAL"),
    [programs]
  );

  const totalPages = Math.ceil(totalCount / limit) || 1;
  const hasActiveFilter =
    searchTerm.trim() !== "" ||
    sourceType !== "ALL" ||
    programGroup !== "ALL" ||
    agencyId !== "ALL" ||
    selectedYear !== "ALL" ||
    statusGroup !== "ALL";

  const activeStepIdx = activeProject ? getWorkflowStepIndex(activeProject) : 0;
  const activeAlert = activeProject ? resolveProjectAlert(activeProject) : null;
  const activeStatusMeta = activeProject
    ? getStatusBadge(activeProject.status_group, activeProject.status, activeAlert?.isOverdue)
    : null;
  const rawEntries = activeProject ? extractRawEntries(activeProject.source_raw_data) : [];

  return (
    <main className="flex-1 bg-transparent text-gray-900">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Soft Institutional Page Header Banner */}
        <div className="page-header-institutional rounded-2xl p-5 sm:p-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#5668CD]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="text-gray-800 font-medium">ทุนและโครงการวิจัย</span>
            </nav>
            <div className="section-accent-bar">
              <h1 className="font-heading text-2xl font-bold text-gray-900">
                ทะเบียนทุนและโครงการวิจัย
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                สืบค้นโครงการวิจัย ตรวจสอบงบประมาณ สถานะการปิดทุน และคลิกเข้าถึงข้อมูลแหล่งทุนและเว็บไซต์หน่วยงานผู้ให้ทุนได้โดยตรง
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSourceDirectoryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#D5DCFB] bg-[#F1F3FE] px-3.5 py-2 text-xs font-semibold text-[#5668CD] hover:bg-[#E6EAFE] transition"
            >
              <Building2 className="h-4 w-4" />
              <span>ข้อมูลแหล่งทุนทั้งหมด ({agencies.length || 19})</span>
            </button>
            <a
              href="http://sci.kmutnb.ac.th/rp/home"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
            >
              <span>ระบบเสนอโครงการคณะฯ</span>
              <ExternalLink className="h-3.5 w-3.5 text-gray-400" />
            </a>
          </div>
        </div>

        {/* Live Filtered Summary Bar */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="surface-card rounded-xl p-4">
            <div className="text-[11px] font-medium text-gray-500">โครงการตามเงื่อนไข</div>
            <div className="mt-1 font-heading text-2xl font-bold text-gray-900 tabular-nums">
              {loading ? "—" : summary.total_projects.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">โครงการวิจัย</div>
          </div>

          <div className="surface-card rounded-xl p-4">
            <div className="text-[11px] font-medium text-gray-500">งบประมาณสนับสนุนรวม</div>
            <div className="mt-1 font-heading text-2xl font-bold text-[#15803D] tabular-nums">
              {loading ? "—" : formatBudgetCompact(summary.total_budget)}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500 tabular-nums">
              {loading ? "" : `${summary.total_budget.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`}
            </div>
          </div>

          <div className="surface-card rounded-xl p-4">
            <div className="text-[11px] font-medium text-gray-500">ปิดทุนเรียบร้อยแล้ว</div>
            <div className="mt-1 font-heading text-2xl font-bold text-emerald-700 tabular-nums">
              {loading ? "—" : summary.closed_count.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">
              {summary.total_projects > 0
                ? `${Math.round((summary.closed_count / summary.total_projects) * 100)}% ของรายการที่แสดง`
                : "โครงการ"}
            </div>
          </div>

          <div className="surface-card rounded-xl p-4">
            <div className="text-[11px] font-medium text-gray-500">เลยกำหนดปิดทุน / ขยายเวลา</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-heading text-2xl font-bold text-[#991B1B] tabular-nums">
                {loading ? "—" : summary.overdue_count.toLocaleString()}
              </span>
              {!loading && summary.extended_count > 0 && (
                <span className="rounded bg-red-50 border border-red-200 px-1.5 py-0.5 text-[10px] font-semibold text-[#991B1B]">
                  ขยายเวลา {summary.extended_count}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setStatusGroup(statusGroup === "OVERDUE" ? "ALL" : "OVERDUE");
                  setCurrentPage(1);
                }}
                className="font-semibold text-[#991B1B] hover:underline"
              >
                {statusGroup === "OVERDUE" ? "แสดงทั้งหมด" : "ดูรายการเลยกำหนด →"}
              </button>
              <span className="text-gray-300">|</span>
              <button
                type="button"
                onClick={() => {
                  setStatusGroup(statusGroup === "EXTENDED" ? "ALL" : "EXTENDED");
                  setCurrentPage(1);
                }}
                className="font-semibold text-[#5668CD] hover:underline"
              >
                ดูรายการขยายทุน
              </button>
            </div>
          </div>
        </section>

        {/* Filter & Grant Program Selector */}
        <section className="surface-card rounded-xl p-5 space-y-4">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ค้นหาชื่อโครงการ เลขที่สัญญา ชื่อหัวหน้าโครงการ ภาควิชา หรือแหล่งทุน..."
                className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder-gray-400 focus:border-[#5668CD] focus:outline-none"
              />
            </div>

            <div className="surface-recessed inline-flex rounded-lg p-0.5 text-xs shrink-0">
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
                    setProgramGroup("ALL");
                    setAgencyId("ALL");
                    setCurrentPage(1);
                  }}
                  className={`rounded px-3 py-1.5 font-medium transition ${
                    sourceType === tab.id
                      ? "bg-white text-[#5668CD] shadow-2xs font-semibold"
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
              className="rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 focus:border-[#5668CD] focus:outline-none"
            >
              <option value="ALL">ทุกปีงบประมาณ (2555–2569)</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  ปีงบประมาณ {y}
                </option>
              ))}
            </select>

            <select
              value={statusGroup}
              onChange={(e) => {
                setStatusGroup(e.target.value);
                setCurrentPage(1);
              }}
              className="rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 focus:border-[#5668CD] focus:outline-none"
            >
              <option value="ALL">สถานะ: ทั้งหมด</option>
              <option value="OVERDUE">เลยกำหนดปิดทุน (Overdue)</option>
              <option value="EXTENDED">มีการขยายเวลาโครงการ (Extended)</option>
              <option value="ONGOING">อยู่ระหว่างดำเนินการ</option>
              <option value="CLOSED">ปิดทุนแล้ว</option>
            </select>

            <button
              type="submit"
              className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium shrink-0"
            >
              <Search className="h-3.5 w-3.5" />
              <span>ค้นหา</span>
            </button>
          </form>

          {/* Accurate Grant Program Chips with live counts + Info trigger */}
          <div className="space-y-2.5 border-t border-gray-100 pt-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-gray-600 flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-[#5668CD]" />
                <span>เลือกประเภทแหล่งทุน (คลิกเพื่อกรองและดูรายละเอียดแหล่งทุน):</span>
              </span>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#5668CD] hover:underline"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>ล้างตัวกรองทั้งหมด</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {internalPrograms.map((prog) => {
                const active = programGroup === prog.key;
                return (
                  <button
                    key={prog.key}
                    type="button"
                    onClick={() => selectProgram(prog)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium border transition ${
                      active
                        ? "border-[#5668CD] bg-[#F1F3FE] text-[#5668CD] font-semibold shadow-2xs"
                        : "border-gray-200 bg-gray-50 text-gray-700 hover:border-[#D5DCFB] hover:bg-[#F1F3FE]/50"
                    }`}
                  >
                    <span>{prog.short_label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                        active ? "bg-[#5668CD] text-white" : "bg-white text-gray-500 border border-gray-200"
                      }`}
                    >
                      {prog.project_count}
                    </span>
                  </button>
                );
              })}

              {externalPrograms.length > 0 && <span className="mx-1 text-gray-300">|</span>}

              {externalPrograms.map((prog) => {
                const active = programGroup === prog.key;
                return (
                  <button
                    key={prog.key}
                    type="button"
                    onClick={() => selectProgram(prog)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium border transition ${
                      active
                        ? "border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold shadow-2xs"
                        : "border-emerald-200/80 bg-emerald-50/40 text-emerald-800 hover:border-emerald-400 hover:bg-emerald-50"
                    }`}
                  >
                    <span>{prog.short_label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                        active ? "bg-emerald-700 text-white" : "bg-white text-emerald-700 border border-emerald-200"
                      }`}
                    >
                      {prog.project_count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Active Grant Program / Agency Explanation Banner ("ดูได้ว่าทุนนี้ทำอะไรบ้าง + ลิงก์ทางการ") */}
        {(selectedProgramInfo || selectedAgencyInfo) && (
          <section className="rounded-xl border border-[#D5DCFB] bg-linear-to-r from-[#F1F3FE]/80 via-[#EFFAF8]/50 to-white p-5 shadow-2xs">
            {selectedProgramInfo ? (
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-2 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded bg-[#5668CD] px-2 py-0.5 text-[11px] font-semibold text-white">
                      <Info className="h-3 w-3" />
                      <span>รายละเอียดแหล่งทุน</span>
                    </span>
                    <span className="text-xs font-medium text-gray-500">
                      {selectedProgramInfo.name_en}
                    </span>
                    {selectedProgramInfo.year_min && selectedProgramInfo.year_max && (
                      <span className="text-xs text-gray-500">
                        • ปีงบประมาณ พ.ศ. {selectedProgramInfo.year_min}–{selectedProgramInfo.year_max}
                      </span>
                    )}
                  </div>
                  <h2 className="font-heading text-lg font-bold text-gray-900">
                    {selectedProgramInfo.name_th}
                  </h2>
                  <p className="text-xs sm:text-sm leading-relaxed text-gray-700">
                    {selectedProgramInfo.what_it_does}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600 pt-1">
                    <span>
                      <strong className="text-gray-800">ผู้มีสิทธิ์รับทุน:</strong>{" "}
                      {selectedProgramInfo.who_is_eligible}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap lg:flex-col items-start lg:items-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveGrantModal(selectedProgramInfo)}
                    className="btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>ดูรายละเอียดว่าทุนนี้ทำอะไรบ้าง</span>
                  </button>
                  <a
                    href={selectedProgramInfo.official_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-[#5668CD] hover:text-[#5668CD] transition"
                  >
                    <span>{selectedProgramInfo.official_label}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ) : selectedAgencyInfo ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[#5668CD]">
                    กำลังกรองตามหน่วยงานผู้ให้ทุน
                  </div>
                  <h2 className="font-heading text-base font-bold text-gray-900">
                    {selectedAgencyInfo.name}
                  </h2>
                  <p className="text-xs text-gray-600">{selectedAgencyInfo.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={selectedAgencyInfo.official_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium"
                  >
                    <span>เข้าสู่เว็บไซต์แหล่งทุน</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ) : null}
          </section>
        )}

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

        {/* Projects List — Prioritized for User Clarity */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-40 rounded-xl border border-gray-200 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white py-16 text-center">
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
              const cardAlert = resolveProjectAlert(proj);
              const statusMeta = getStatusBadge(proj.status_group, proj.status, cardAlert.isOverdue);
              const primaryResearcher = proj.researchers?.[0];
              const extraResearcherCount = Math.max((proj.researchers?.length || 0) - 1, 0);

              return (
                <article
                  key={proj.id}
                  onClick={() => openProjectDetail(proj)}
                  className="surface-card-hover group cursor-pointer rounded-xl p-5 hover:border-[#AEB9F2] space-y-3.5"
                >
                  {/* Top Meta Row: Contract Code, Fiscal Year, Department | Deep Crimson Deadline + Program + Status */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-gray-100 px-2 py-0.5 font-mono font-semibold text-gray-800">
                        {proj.project_code || `รหัสโครงการ #${proj.id}`}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded bg-gray-50 border border-gray-200 px-2 py-0.5 text-[11px] font-medium text-gray-700">
                        <Calendar className="h-3 w-3 text-gray-400" />
                        <span>ปีงบประมาณ {inferFiscalYear(proj.fiscal_year, proj.project_code)}</span>
                      </span>
                      {proj.department_name && (
                        <span className="rounded border border-[#D5DCFB] bg-[#F1F3FE]/80 px-2 py-0.5 text-[11px] font-medium text-[#5668CD]">
                          {proj.department_name}
                        </span>
                      )}
                      {proj.research_category && (
                        <span className="hidden sm:inline-block rounded bg-gray-50 border border-gray-200 px-2 py-0.5 text-[11px] text-gray-600">
                          {proj.research_category}
                        </span>
                      )}
                      {proj.source_sheet && (
                        <span className="hidden md:inline-flex items-center gap-1 rounded bg-emerald-50/70 border border-emerald-200/80 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                          <FileSpreadsheet className="h-3 w-3 text-[#15803D]" />
                          <span>Excel ชีต: {proj.source_sheet}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {cardAlert.text && (
                        <span
                          className={`inline-flex items-center gap-1 text-[12px] font-extrabold tracking-tight ${
                            cardAlert.isOverdue
                              ? "text-[#991B1B]"
                              : cardAlert.level === "EXTENDED_ACTIVE"
                                ? "text-[#B91C1C]"
                                : "text-[#B45309]"
                          }`}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{cardAlert.text}</span>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openGrantInfoByKey(proj.program_group);
                        }}
                        title="คลิกดูรายละเอียดแหล่งทุนนี้ว่าทำอะไรบ้าง"
                        className={`inline-flex items-center gap-1 rounded border px-2.5 py-0.5 text-[11px] font-semibold transition ${getProgramBadgeClass(
                          proj.program_group,
                          proj.funding_source_type
                        )}`}
                      >
                        <Info className="h-3 w-3" />
                        <span>{proj.program_label}</span>
                      </button>

                      <span
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.className}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>
                  </div>

                  {/* Project Title + Extension Sub-context */}
                  <div className="space-y-1">
                    {cardAlert.isExtended && proj.status_group !== "CLOSED" && (
                      <div className="flex flex-wrap items-center gap-2">
                        {proj.contract_end_date_th && (
                          <span className="rounded bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-[#991B1B]">
                            ขยายเวลาจากสัญญาเดิม {proj.contract_end_date_th}
                          </span>
                        )}
                        {proj.extension_note && (
                          <span className="text-[11px] font-medium text-[#991B1B]">
                            {proj.extension_note}
                          </span>
                        )}
                      </div>
                    )}
                    {!cardAlert.text && cardAlert.isExtended && proj.status_group === "CLOSED" && (
                      <p className="text-[11px] font-medium text-emerald-700">
                        เคยขอขยายเวลาถึง {proj.extended_end_date_th || "-"} • ปิดทุนเรียบร้อยแล้ว
                      </p>
                    )}

                    <h2 className="font-heading text-base font-semibold text-gray-900 group-hover:text-[#5668CD] transition leading-snug">
                      {proj.title_th || proj.title_en || "ไม่ระบุชื่อโครงการ"}
                    </h2>
                    {proj.title_en && proj.title_th && proj.title_en !== proj.title_th && (
                      <p className="mt-0.5 text-xs text-gray-500 line-clamp-1">{proj.title_en}</p>
                    )}
                  </div>

                  {/* 4 Key User-Prioritized Details */}
                  <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-100 bg-gray-50/90 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    {/* 1. PI / Researcher */}
                    <div>
                      <div className="flex items-center gap-1 text-[11px] text-gray-500">
                        <User className="h-3.5 w-3.5 text-gray-400" />
                        <span>หัวหน้าโครงการ / ผู้รับทุน</span>
                      </div>
                      <div className="mt-1 font-semibold text-gray-900">
                        {primaryResearcher ? (
                          <span>
                            {primaryResearcher.prefix_title ? `${primaryResearcher.prefix_title} ` : ""}
                            {primaryResearcher.full_name_th || primaryResearcher.full_name_en}
                            {extraResearcherCount > 0 && (
                              <span className="ml-1 font-normal text-gray-500">
                                (+{extraResearcherCount} คน)
                              </span>
                            )}
                          </span>
                        ) : proj.fellow_name ? (
                          <span>{proj.fellow_name}</span>
                        ) : (
                          <span className="text-gray-400">ไม่ระบุ</span>
                        )}
                      </div>
                      {proj.advisor_name && (
                        <div className="mt-0.5 text-[11px] text-gray-500 truncate">
                          ที่ปรึกษา: {proj.advisor_name}
                        </div>
                      )}
                    </div>

                    {/* 2. Funding Source (Clickable Link!) */}
                    <div>
                      <div className="flex items-center gap-1 text-[11px] text-gray-500">
                        <Building className="h-3.5 w-3.5 text-gray-400" />
                        <span>แหล่งทุนสนับสนุน</span>
                      </div>
                      <div className="mt-1 flex items-start gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openGrantInfoByKey(proj.program_group);
                          }}
                          className="text-left font-semibold text-gray-900 hover:text-[#5668CD] hover:underline leading-snug"
                        >
                          {proj.funding_source_name || proj.program_name_th}
                        </button>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                        <a
                          href={proj.agency_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-0.5 font-medium text-[#5668CD] hover:underline"
                        >
                          <span>เว็บไซต์แหล่งทุน</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                        {proj.coordinating_agency && (
                          <span className="text-gray-400">• ผ่าน {proj.coordinating_agency}</span>
                        )}
                      </div>
                    </div>

                    {/* 3. Budget */}
                    <div>
                      <div className="flex items-center gap-1 text-[11px] text-gray-500">
                        <Coins className="h-3.5 w-3.5 text-gray-400" />
                        <span>งบประมาณสนับสนุน</span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-[#15803D] tabular-nums">
                        {formatBudget(proj.budget)}
                      </p>
                      {proj.installments && proj.installments.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-gray-500">
                          บันทึกเบิกจ่ายแล้ว {proj.installments.length} งวด
                        </p>
                      )}
                    </div>

                    {/* 4. Schedule / Closed Date / Extension */}
                    <div>
                      <div className="flex items-center gap-1 text-[11px] text-gray-500">
                        <Clock className="h-3.5 w-3.5 text-gray-400" />
                        <span>
                          {proj.closed_date
                            ? "วันที่ปิดทุน"
                            : proj.has_extension
                              ? "กำหนดส่งหลังขยายเวลา"
                              : "ระยะเวลาสัญญา"}
                        </span>
                      </div>
                      <p
                        className={`mt-1 font-semibold line-clamp-2 ${
                          proj.is_overdue ? "text-[#991B1B]" : "text-gray-800"
                        }`}
                      >
                        {proj.closed_date
                          ? proj.closed_date
                          : proj.has_extension && proj.extended_end_date_th
                            ? `ขยายถึง ${proj.extended_end_date_th}`
                            : proj.contract_start_date_th && proj.contract_end_date_th
                              ? `${proj.contract_start_date_th} – ${proj.contract_end_date_th}`
                              : proj.status || "อยู่ระหว่างดำเนินโครงการตามสัญญา"}
                      </p>
                      {proj.extension_note && !proj.closed_date && (
                        <p className="mt-0.5 text-[11px] text-[#991B1B]/90 line-clamp-1">
                          {proj.extension_note}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Footer Row: Output snippet + Detail CTA */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                    <div className="min-w-0 flex-1 truncate">
                      {proj.publication_output ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-800">
                          <Award className="h-3.5 w-3.5 text-[#15803D] shrink-0" />
                          <span className="truncate">ผลผลิต/เผยแพร่: {proj.publication_output}</span>
                        </span>
                      ) : proj.utilization ? (
                        <span className="inline-flex items-center gap-1.5 text-gray-700">
                          <Sparkles className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                          <span className="truncate">การใช้ประโยชน์: {proj.utilization}</span>
                        </span>
                      ) : (
                        <span>
                          คลิกที่การ์ดเพื่อดูรายละเอียดสัญญา แหล่งทุน และข้อมูลทะเบียนต้นทางครบถ้วน
                        </span>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 font-semibold text-[#5668CD] group-hover:underline shrink-0">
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
        {/* MODAL 1: PROJECT DETAIL MODAL (Prioritized + Grant Source Links)  */}
        {/* ================================================================= */}
        {activeProject && (
          <div
            onClick={() => setActiveProject(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/55 p-4 backdrop-blur-[1px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-gray-100 px-2 py-0.5 font-mono font-semibold text-gray-800">
                      {activeProject.project_code || `รหัสโครงการ #${activeProject.id}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => openGrantInfoByKey(activeProject.program_group)}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${getProgramBadgeClass(
                        activeProject.program_group,
                        activeProject.funding_source_type
                      )}`}
                    >
                      <Info className="h-3 w-3" />
                      <span>{activeProject.program_label}</span>
                    </button>
                    {activeStatusMeta && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold ${activeStatusMeta.className}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${activeStatusMeta.dot}`} />
                        <span>{activeStatusMeta.label}</span>
                      </span>
                    )}
                    <span className="text-gray-500">
                      ปีงบประมาณ {inferFiscalYear(activeProject.fiscal_year, activeProject.project_code)}
                    </span>
                  </div>
                  <h2 className="font-heading text-lg font-bold text-gray-900 leading-snug">
                    {activeProject.title_th || activeProject.title_en || "ไม่ระบุชื่อโครงการ"}
                  </h2>
                  {activeProject.title_en &&
                    activeProject.title_th &&
                    activeProject.title_en !== activeProject.title_th && (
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
              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {/* 0. Deep Crimson KMUTNB Overdue / Extension Alert Banner (Matches E-Saraban Style) */}
                {activeProject.deadline_alert_text && (
                  <div
                    className={`rounded-lg border px-4 py-3.5 space-y-1.5 ${
                      activeProject.is_overdue
                        ? "border-red-300 bg-red-50/80"
                        : "border-amber-300 bg-amber-50/80"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p
                        className={`inline-flex items-center gap-2 text-sm font-bold ${
                          activeProject.is_overdue ? "text-[#991B1B]" : "text-[#B45309]"
                        }`}
                      >
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>{activeProject.deadline_alert_text}</span>
                      </p>
                      {activeProject.is_overdue && activeProject.overdue_days ? (
                        <span className="rounded bg-[#991B1B] px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                          เลยกำหนด {activeProject.overdue_days.toLocaleString()} วัน
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-gray-700">
                      ระยะเวลาสัญญาเดิม:{" "}
                      <strong className="text-gray-900">
                        {activeProject.contract_start_date_th || "-"} –{" "}
                        {activeProject.contract_end_date_th || "-"}
                      </strong>
                      {activeProject.contract_dates_source === "FISCAL_YEAR_DEFAULT"
                        ? " (รอบปีงบประมาณปกติ 1 ต.ค. – 30 ก.ย.)"
                        : " (ระบุในสัญญารับทุน)"}
                      {activeProject.has_extension && activeProject.extended_end_date_th
                        ? ` • ขยายเวลาถึง ${activeProject.extended_end_date_th}`
                        : ""}
                    </p>
                    {activeProject.extension_note && (
                      <p className="text-xs font-medium text-[#991B1B]">
                        บันทึกการขยายเวลา: {activeProject.extension_note}
                      </p>
                    )}
                  </div>
                )}

                {/* 1. Core Key Info (What Users Care About Most) */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 text-xs">
                  {/* Funding Source + Direct Links */}
                  <div className="rounded-lg border border-[#D5DCFB] bg-[#F1F3FE]/50 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-gray-600">แหล่งทุนสนับสนุน</span>
                      <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-gray-700 border border-gray-200">
                        {activeProject.funding_source_type === "EXTERNAL"
                          ? "ทุนภายนอก"
                          : "ทุนภายใน มจพ."}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-gray-900 leading-snug">
                      {activeProject.funding_source_name || activeProject.program_name_th}
                    </p>
                    <p className="text-[11px] leading-relaxed text-gray-600 line-clamp-3">
                      {activeProject.agency_description || activeProject.program_summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openGrantInfoByKey(activeProject.program_group)}
                        className="inline-flex items-center gap-1 rounded border border-[#AEB9F2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5668CD] hover:bg-[#F1F3FE]"
                      >
                        <BookOpen className="h-3 w-3" />
                        <span>ดูว่าทุนนี้ทำอะไรบ้าง</span>
                      </button>
                      <a
                        href={activeProject.agency_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-[#5668CD] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#3D4EB3]"
                      >
                        <span>เว็บไซต์แหล่งทุน</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>

                  {/* Budget & Installments */}
                  <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-2">
                    <div className="font-semibold text-gray-600">งบประมาณและการเบิกจ่าย</div>
                    <p className="text-xl font-bold text-[#15803D] tabular-nums">
                      {formatBudget(activeProject.budget)}
                    </p>
                    {activeProject.installments && activeProject.installments.length > 0 ? (
                      <div className="space-y-1 pt-1 border-t border-gray-100">
                        {activeProject.installments.map((inst) => (
                          <div
                            key={inst.label}
                            className="flex items-center justify-between text-[11px] text-gray-700"
                          >
                            <span className="text-gray-500">{inst.label}</span>
                            <span className="font-medium">{inst.value}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-gray-500">
                        {activeProject.coordinating_agency
                          ? `หน่วยงานประสานงาน/ผ่านเรื่อง: ${activeProject.coordinating_agency}`
                          : "งบประมาณตามบันทึกในสัญญารับทุน"}
                      </p>
                    )}
                  </div>

                  {/* Contract Timeline & Closed Date */}
                  <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-1.5">
                    <div className="font-semibold text-gray-600">ระยะเวลาสัญญาและการปิดทุน</div>
                    <div className="flex items-center gap-1.5 font-medium text-gray-900">
                      <Calendar className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                      <span>
                        {activeProject.contract_start_date_th && activeProject.contract_end_date_th
                          ? `${activeProject.contract_start_date_th} ถึง ${activeProject.contract_end_date_th}`
                          : `ปีงบประมาณ พ.ศ. ${inferFiscalYear(
                              activeProject.fiscal_year,
                              activeProject.project_code
                            )}`}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      {activeProject.contract_dates_source === "EXCEL"
                        ? "อ้างอิงวันเริ่ม–สิ้นสุดสัญญาจากไฟล์ทะเบียนต้นทาง"
                        : "อ้างอิงรอบสัญญาทุนวิจัยปกติ (1 ตุลาคม – 30 กันยายน)"}
                    </p>
                    {activeProject.closed_date ? (
                      <p className="text-[11px] font-semibold text-emerald-700">
                        วันที่ปิดทุน: {activeProject.closed_date}
                      </p>
                    ) : activeProject.is_overdue ? (
                      <p className="text-[11px] font-bold text-[#991B1B]">
                        {activeProject.deadline_alert_text}
                      </p>
                    ) : (
                      <p className="text-[11px] text-amber-700">
                        สถานะ: {activeProject.status || "อยู่ระหว่างดำเนินโครงการ (ยังไม่ปิดทุน)"}
                      </p>
                    )}
                    {activeProject.remarks && (
                      <p className="text-[11px] text-gray-500 pt-0.5">
                        หมายเหตุ: {activeProject.remarks}
                      </p>
                    )}
                  </div>

                  {/* Department & Research Category */}
                  <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-1.5">
                    <div className="font-semibold text-gray-600">ภาควิชาและประเภทงานวิจัย</div>
                    <p className="font-semibold text-gray-900">
                      {activeProject.department_name || "คณะวิทยาศาสตร์ประยุกต์ มจพ."}
                    </p>
                    <p className="text-[11px] text-gray-600">
                      ประเภทงานวิจัย: {activeProject.research_category || activeProject.program_label}
                    </p>
                    {activeProject.coordinating_agency && (
                      <p className="text-[11px] text-gray-500">
                        หน่วยงานที่ผ่านเรื่อง: {activeProject.coordinating_agency}
                      </p>
                    )}
                  </div>
                </div>

                {/* 2. Researchers / Advisors (Clickable to Researchers Directory) */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-gray-600 flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-gray-400" />
                    <span>หัวหน้าโครงการและคณะผู้วิจัย</span>
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {(() => {
                      const normFellow = (activeProject.fellow_name || "").trim().toLowerCase();
                      const fellowMatchedInResearchers =
                        Boolean(normFellow) &&
                        (activeProject.researchers || []).some((r) => {
                          const candidates = [
                            r.full_name_th,
                            r.full_name_en,
                            `${r.prefix_title || ""} ${r.full_name_th || ""}`,
                            `${r.prefix_title || ""} ${r.full_name_en || ""}`,
                          ]
                            .map((s) => (s || "").trim().toLowerCase())
                            .filter(Boolean);
                          return candidates.some(
                            (c) => c === normFellow || c.includes(normFellow) || normFellow.includes(c)
                          );
                        });

                      return (
                        <>
                          {activeProject.researchers && activeProject.researchers.length > 0 ? (
                            activeProject.researchers.map((r, idx) => {
                              const displayName = `${r.prefix_title ? `${r.prefix_title} ` : ""}${
                                r.full_name_th || r.full_name_en || "ไม่ระบุชื่อ"
                              }`;
                              const isFellowCard =
                                Boolean(normFellow) &&
                                [r.full_name_th, r.full_name_en, displayName]
                                  .map((s) => (s || "").trim().toLowerCase())
                                  .some(
                                    (c) =>
                                      Boolean(c) &&
                                      (c === normFellow || c.includes(normFellow) || normFellow.includes(c))
                                  );
                              return (
                                <Link
                                  key={r.researcher_id || idx}
                                  href={`/researchers?q=${encodeURIComponent(r.full_name_th || r.full_name_en || "")}`}
                                  className={`group rounded-lg border px-3 py-2 text-xs transition ${
                                    isFellowCard
                                      ? "border-amber-200 bg-amber-50/60 hover:border-amber-300"
                                      : "border-gray-200 bg-gray-50 hover:border-[#AEB9F2] hover:bg-[#F1F3FE]/60"
                                  }`}
                                >
                                  <div className="font-semibold text-gray-900 group-hover:text-[#5668CD]">
                                    {displayName}
                                  </div>
                                  <div
                                    className={`text-[11px] ${
                                      isFellowCard ? "text-amber-800" : "text-gray-500"
                                    }`}
                                  >
                                    {isFellowCard
                                      ? `ผู้รับทุน${activeProject.nationality ? ` • ${activeProject.nationality}` : ""}`
                                      : `${r.role || "ผู้วิจัย"}${r.department_name ? ` • ${r.department_name}` : ""}`}
                                  </div>
                                </Link>
                              );
                            })
                          ) : (
                            !activeProject.fellow_name && (
                              <span className="text-xs text-gray-400">
                                ไม่พบรายชื่อผู้วิจัยในตารางเชื่อมโยง
                              </span>
                            )
                          )}
                          {activeProject.fellow_name && !fellowMatchedInResearchers && (
                            <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs">
                              <div className="font-semibold text-gray-900">
                                {activeProject.fellow_name}
                              </div>
                              <div className="text-[11px] text-amber-800">
                                ผู้รับทุน{activeProject.nationality ? ` • ${activeProject.nationality}` : ""}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* 3. Research Outcomes / Publication / Utilization */}
                {(activeProject.publication_output || activeProject.utilization) && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 space-y-2 text-xs">
                    <h3 className="font-semibold text-emerald-900 flex items-center gap-1.5">
                      <Award className="h-4 w-4 text-[#15803D]" />
                      <span>ผลลัพธ์ การเผยแพร่ และการนำไปใช้ประโยชน์</span>
                    </h3>
                    {activeProject.publication_output && (
                      <p className="text-gray-800">
                        <strong className="text-gray-900">การเผยแพร่/ตีพิมพ์:</strong>{" "}
                        {activeProject.publication_output}
                      </p>
                    )}
                    {activeProject.utilization && (
                      <p className="text-gray-800">
                        <strong className="text-gray-900">การนำไปใช้ประโยชน์:</strong>{" "}
                        {activeProject.utilization}
                      </p>
                    )}
                  </div>
                )}

                {/* 4. 4-Stage Project Tracking Stepper */}
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-gray-700">ขั้นตอนการติดตามทุนวิจัย (4 ระยะ)</span>
                    <span className="font-semibold text-[#5668CD]">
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

                {/* 4.5 Process ขยายเวลา / ขยายทุนโครงการ (Grant Extension History & Request) */}
                <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-gray-800 flex items-center gap-1.5">
                        <CalendarPlus className="h-4 w-4 text-[#991B1B]" />
                        <span>ประวัติและกระบวนการขยายเวลาโครงการ (Grant Extension)</span>
                      </h3>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        กรณีนักวิจัยดำเนินงานหรือตีพิมพ์ไม่ทันรอบสัญญาปกติ (1 ต.ค. – 30 ก.ย.) ระบบจะแสดงวันครบกำหนดใหม่และสถานะเลยกำหนดเป็นสีแดงเข้ม
                      </p>
                    </div>
                    {activeProject.status_group !== "CLOSED" && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsExtensionFormOpen((prev) => !prev);
                          setExtError(null);
                          setExtSuccess(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-[#991B1B] hover:bg-red-100 transition shrink-0"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        <span>{isExtensionFormOpen ? "ปิดแบบฟอร์ม" : "+ บันทึกขอขยายเวลา"}</span>
                      </button>
                    )}
                  </div>

                  {extSuccess && (
                    <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                      {extSuccess}
                    </div>
                  )}

                  {isExtensionFormOpen && (
                    <form
                      onSubmit={handleSubmitExtension}
                      className="rounded-lg border border-red-200 bg-red-50/40 p-3.5 space-y-3"
                    >
                      {extError && (
                        <p className="text-xs font-semibold text-[#991B1B]">{extError}</p>
                      )}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            วันสิ้นสุดใหม่ที่ขยายเวลา (ค.ศ. ในปฏิทิน) *
                          </label>
                          <input
                            type="date"
                            required
                            value={extDateInput}
                            onChange={(e) => setExtDateInput(e.target.value)}
                            className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#991B1B] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            สถานะคำขอขยายเวลา
                          </label>
                          <select
                            value={extStatusInput}
                            onChange={(e) => setExtStatusInput(e.target.value)}
                            className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#991B1B] focus:outline-none"
                          >
                            <option value="อนุมัติขยายเวลา">อนุมัติขยายเวลา</option>
                            <option value="อยู่ระหว่างพิจารณาขยายเวลา">อยู่ระหว่างพิจารณาขยายเวลา</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                          เหตุผลการขอขยายเวลา / รายละเอียดการขยายทุน
                        </label>
                        <input
                          type="text"
                          placeholder="เช่น ขอขยายเวลา 6 เดือน เนื่องจากอยู่ระหว่างรอผลการตีพิมพ์บทความวิชาการ"
                          value={extReasonInput}
                          onChange={(e) => setExtReasonInput(e.target.value)}
                          className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#991B1B] focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setIsExtensionFormOpen(false)}
                          className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                        >
                          ยกเลิก
                        </button>
                        <button
                          type="submit"
                          disabled={extSubmitting}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#991B1B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#7F1D1D] disabled:opacity-50"
                        >
                          {extSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>บันทึกวันขยายเวลา</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {activeProject.extensions && activeProject.extensions.length > 0 ? (
                    <div className="space-y-2">
                      {activeProject.extensions.map((ext, idx) => (
                        <div
                          key={ext.id || `${ext.source}-${idx}`}
                          className="rounded-md border border-red-200/80 bg-red-50/40 px-3.5 py-2.5 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[#991B1B]">
                              {ext.approved_end_date_th
                                ? `ต้องปฏิบัติแล้วเสร็จภายใน ${ext.approved_end_date_th}${
                                    activeProject.is_overdue ? " (เลยกำหนด)" : ""
                                  }`
                                : ext.status || "ขยายระยะเวลาโครงการ"}
                            </span>
                            <span className="rounded bg-white border border-red-200 px-2 py-0.5 text-[10px] font-semibold text-gray-700">
                              {ext.source === "EXCEL" ? "จากไฟล์ Excel ต้นทาง" : ext.status || "บันทึกในระบบ"}
                            </span>
                          </div>
                          {ext.reason && <p className="text-gray-700">{ext.reason}</p>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-md border border-dashed border-gray-200 bg-gray-50 px-3 py-2.5 text-[11px] text-gray-500">
                      ยังไม่มีบันทึกการขอขยายเวลาสำหรับโครงการนี้ (ใช้กำหนดสิ้นสุดตามสัญญาปกติ{" "}
                      {activeProject.contract_end_date_th || "-"})
                    </p>
                  )}
                </div>

                {/* 5. Original Excel Columns Table (Open by default for direct inspection) */}
                <div className="border-t border-gray-200 pt-4 space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowRawTable((prev) => !prev)}
                    className="flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 text-xs font-semibold text-emerald-950 hover:bg-emerald-50 transition"
                  >
                    <span className="flex flex-wrap items-center gap-2 text-left">
                      <FileSpreadsheet className="h-4 w-4 text-[#15803D] shrink-0" />
                      <span>
                        รายละเอียดตามคอลัมน์ในไฟล์ Excel ต้นฉบับ ({rawEntries.length} คอลัมน์)
                      </span>
                      {activeProject.source_sheet && (
                        <span className="rounded bg-white border border-emerald-200 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                          ชีต: {activeProject.source_sheet}
                          {activeProject.source_row_number
                            ? ` • แถว ${activeProject.source_row_number}`
                            : ""}
                        </span>
                      )}
                    </span>
                    {detailLoading ? (
                      <span className="text-[11px] text-gray-500">กำลังโหลดคอลัมน์ Excel...</span>
                    ) : showRawTable ? (
                      <ChevronUp className="h-4 w-4 text-emerald-700 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-emerald-700 shrink-0" />
                    )}
                  </button>

                  {showRawTable && (
                    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                      {rawEntries.length > 0 ? (
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-gray-200 bg-gray-50 text-[11px] text-gray-500">
                              <th className="w-44 sm:w-60 px-3.5 py-2 font-semibold border-r border-gray-200">
                                ชื่อคอลัมน์ใน Excel
                              </th>
                              <th className="px-3.5 py-2 font-semibold">ข้อมูลที่บันทึกไว้</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {rawEntries.map((entry, idx) => (
                              <tr key={`${entry.key}-${idx}`} className="align-top hover:bg-gray-50/70">
                                <th className="w-44 sm:w-60 bg-gray-50/70 px-3.5 py-2 font-medium text-gray-700 border-r border-gray-200">
                                  {entry.key}
                                </th>
                                <td className="px-3.5 py-2 text-gray-900 whitespace-pre-wrap break-words">
                                  {entry.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : !detailLoading ? (
                        <p className="p-4 text-xs text-gray-500">
                          ไม่พบข้อมูลดิบเพิ่มเติมจากไฟล์ต้นทางสำหรับโครงการนี้
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50 px-6 py-3 text-[11px] text-gray-500">
                <span className="truncate">
                  {activeProject.source_file
                    ? `ไฟล์อ้างอิง: ${activeProject.source_file}${
                        activeProject.source_sheet ? ` (ชีต: ${activeProject.source_sheet}` : ""
                      }${
                        activeProject.source_row_number
                          ? `, แถวที่ ${activeProject.source_row_number})`
                          : activeProject.source_sheet
                            ? ")"
                            : ""
                      }`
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

        {/* ================================================================= */}
        {/* MODAL 2: GRANT PROGRAM INFO MODAL ("ทุนนี้ทำอะไรบ้าง + ลิงก์")      */}
        {/* ================================================================= */}
        {activeGrantModal && (
          <div
            onClick={() => setActiveGrantModal(null)}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/55 p-4 backdrop-blur-[1px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
            >
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4 bg-linear-to-r from-[#F1F3FE]/80 to-white">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1 rounded bg-[#5668CD] px-2 py-0.5 text-[10px] font-semibold text-white">
                    {activeGrantModal.category === "EXTERNAL"
                      ? "แหล่งทุนวิจัยภายนอก"
                      : "แหล่งทุนวิจัยภายใน มจพ."}
                  </span>
                  <h2 className="font-heading text-lg font-bold text-gray-900">
                    {activeGrantModal.name_th}
                  </h2>
                  <p className="text-xs text-gray-500">{activeGrantModal.name_en}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveGrantModal(null)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
                {/* Live stats for this grant program */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-center">
                    <div className="text-[11px] text-gray-500">จำนวนโครงการทั้งหมด</div>
                    <div className="mt-1 font-heading text-xl font-bold text-gray-900 tabular-nums">
                      {activeGrantModal.project_count.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-center">
                    <div className="text-[11px] text-gray-500">งบประมาณรวม</div>
                    <div className="mt-1 font-heading text-lg font-bold text-[#15803D] tabular-nums">
                      {formatBudgetCompact(activeGrantModal.total_budget)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-center">
                    <div className="text-[11px] text-gray-500">ช่วงปีงบประมาณ</div>
                    <div className="mt-1 font-heading text-lg font-bold text-gray-900 tabular-nums">
                      {activeGrantModal.year_min && activeGrantModal.year_max
                        ? activeGrantModal.year_min === activeGrantModal.year_max
                          ? `${activeGrantModal.year_max}`
                          : `${activeGrantModal.year_min}–${activeGrantModal.year_max}`
                        : "-"}
                    </div>
                  </div>
                </div>

                {/* What it does */}
                <div className="space-y-1.5">
                  <h3 className="font-semibold text-gray-800">วัตถุประสงค์และลักษณะของทุน</h3>
                  <p className="text-sm leading-relaxed text-gray-700">
                    {activeGrantModal.what_it_does}
                  </p>
                </div>

                {/* Activities */}
                <div className="space-y-2">
                  <h3 className="font-semibold text-gray-800">ทุนนี้สนับสนุนและดำเนินการอะไรบ้าง</h3>
                  <ul className="space-y-1.5">
                    {activeGrantModal.activities.map((act, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 rounded-md border border-gray-100 bg-gray-50 px-3 py-2 text-gray-700"
                      >
                        <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                        <span>{act}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Eligibility */}
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5">
                  <span className="font-semibold text-amber-900">กลุ่มเป้าหมาย / ผู้มีสิทธิ์รับทุน: </span>
                  <span className="text-gray-800">{activeGrantModal.who_is_eligible}</span>
                </div>

                {/* Specific Agencies under this Grant Program */}
                {agencies.filter((a) => a.program_group === activeGrantModal.key).length > 0 && (
                  <div className="space-y-2">
                    <h3 className="font-semibold text-gray-800">
                      หน่วยงาน / แหล่งทุนในกลุ่มนี้ (คลิกเพื่อดูโครงการหรือเข้าสู่เว็บไซต์)
                    </h3>
                    <div className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                      {agencies
                        .filter((a) => a.program_group === activeGrantModal.key)
                        .map((agency) => (
                          <div
                            key={agency.id}
                            className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-gray-50"
                          >
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => selectAgency(agency)}
                                className="text-left font-semibold text-gray-900 hover:text-[#5668CD] hover:underline"
                              >
                                {agency.name}
                              </button>
                              <div className="text-[11px] text-gray-500">
                                {agency.project_count} โครงการ • {formatBudgetCompact(agency.total_budget)}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => selectAgency(agency)}
                                className="rounded border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-100"
                              >
                                ดูโครงการ
                              </button>
                              <a
                                href={agency.official_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded border border-[#D5DCFB] bg-[#F1F3FE] px-2.5 py-1 text-[11px] font-medium text-[#5668CD] hover:bg-[#E6EAFE]"
                              >
                                <span>เว็บไซต์</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* Official Links */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
                  <a
                    href={activeGrantModal.official_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium"
                  >
                    <span>{activeGrantModal.official_label}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <a
                    href={activeGrantModal.portal_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    <span>{activeGrantModal.portal_label}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-gray-200 bg-gray-50 px-6 py-3">
                <button
                  type="button"
                  onClick={() => {
                    setProgramGroup(activeGrantModal.key);
                    setSourceType(activeGrantModal.category);
                    setAgencyId("ALL");
                    setCurrentPage(1);
                    setActiveGrantModal(null);
                    setActiveProject(null);
                  }}
                  className="text-xs font-semibold text-[#5668CD] hover:underline"
                >
                  กรองดูโครงการทั้งหมดในกลุ่มทุนนี้ ({activeGrantModal.project_count} โครงการ) →
                </button>
                <button
                  type="button"
                  onClick={() => setActiveGrantModal(null)}
                  className="rounded-md border border-gray-300 bg-white px-4 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
                >
                  ปิด
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* MODAL 3: ALL FUNDING SOURCES DIRECTORY (19 หน่วยงาน/แหล่งทุน)      */}
        {/* ================================================================= */}
        {isSourceDirectoryOpen && (
          <div
            onClick={() => setIsSourceDirectoryOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/55 p-4 backdrop-blur-[1px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
            >
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
                <div>
                  <h2 className="font-heading text-lg font-bold text-gray-900">
                    ทำเนียบแหล่งทุนและหน่วยงานผู้สนับสนุนงานวิจัย
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    คลิกเลือกแหล่งทุนเพื่อกรองดูโครงการวิจัย หรือคลิกลิงก์เพื่อเข้าสู่เว็บไซต์ทางการของหน่วยงาน
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSourceDirectoryOpen(false)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                {/* Internal & External Grant Programs */}
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    หมวดหมู่ประเภททุน ({programs.length} ประเภท)
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {programs.map((prog) => (
                      <div
                        key={prog.key}
                        className="rounded-lg border border-gray-200 bg-gray-50/70 p-4 space-y-2 hover:border-[#AEB9F2] transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-heading text-sm font-bold text-gray-900">
                            {prog.name_th}
                          </h4>
                          <span className="rounded bg-white border border-gray-200 px-2 py-0.5 text-[11px] font-semibold text-gray-700 shrink-0 tabular-nums">
                            {prog.project_count} โครงการ
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 line-clamp-2">{prog.what_it_does}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                          <span className="font-semibold text-[#15803D]">
                            {formatBudgetCompact(prog.total_budget)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setIsSourceDirectoryOpen(false);
                                setActiveGrantModal(prog);
                              }}
                              className="font-semibold text-[#5668CD] hover:underline"
                            >
                              ดูรายละเอียด
                            </button>
                            <a
                              href={prog.official_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-gray-600 hover:text-gray-900"
                            >
                              <span>เว็บไซต์</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* External Agencies List */}
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    รายชื่อแหล่งทุนภายนอกทั้งหมด ({agencies.filter((a) => a.source_type === "EXTERNAL").length} หน่วยงาน)
                  </h3>
                  <div className="divide-y divide-gray-200 rounded-lg border border-gray-200">
                    {agencies
                      .filter((a) => a.source_type === "EXTERNAL")
                      .map((agency) => (
                        <div
                          key={agency.id}
                          className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-gray-50"
                        >
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => selectAgency(agency)}
                              className="text-left text-xs font-semibold text-gray-900 hover:text-[#5668CD] hover:underline"
                            >
                              {agency.name}
                            </button>
                            <p className="text-[11px] text-gray-500">{agency.description}</p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 text-xs">
                            <div className="text-right tabular-nums">
                              <div className="font-semibold text-gray-900">
                                {agency.project_count} โครงการ
                              </div>
                              <div className="text-[11px] text-[#15803D]">
                                {formatBudgetCompact(agency.total_budget)}
                              </div>
                            </div>
                            <a
                              href={agency.official_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                            >
                              <span>เว็บไซต์</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end border-t border-gray-200 bg-gray-50 px-6 py-3">
                <button
                  type="button"
                  onClick={() => setIsSourceDirectoryOpen(false)}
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
