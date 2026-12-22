"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Coins,
  ExternalLink,
  FolderKanban,
  GitMerge,
  Globe2,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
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
  department_id?: number | null;
  department_name?: string | null;
  is_internal: boolean;
  is_current_staff?: boolean;
  publication_count: number;
  project_count?: number;
};

type ResearcherAlias = {
  id?: number;
  alias_name: string;
  alias_type: string;
};

type DepartmentOption = {
  id: number;
  name: string;
};

type AffiliationStatusOption = "CURRENT_STAFF" | "INTERNAL" | "EXTERNAL";

type ResearcherFormState = {
  prefix_title: string;
  full_name_th: string;
  full_name_en: string;
  academic_position: string;
  position_type: string;
  department_id: string;
  affiliation_status: AffiliationStatusOption;
  save_old_name_as_alias: boolean;
  old_name_alias_type: "former_surname" | "spelling";
};

const PREFIX_SUGGESTIONS = [
  "ศ.ดร.",
  "รศ.ดร.",
  "ผศ.ดร.",
  "อ.ดร.",
  "ดร.",
  "ศ.",
  "รศ.",
  "ผศ.",
  "อ.",
  "นาย",
  "นาง",
  "นางสาว",
  "Prof. Dr.",
  "Assoc. Prof. Dr.",
  "Asst. Prof. Dr.",
  "Dr.",
];

const ACADEMIC_POSITION_SUGGESTIONS = [
  "ศาสตราจารย์",
  "รองศาสตราจารย์",
  "ผู้ช่วยศาสตราจารย์",
  "อาจารย์",
  "นักวิจัย",
  "เจ้าหน้าที่บริหารงานทั่วไป",
  "นักวิทยาศาสตร์",
];

const POSITION_TYPE_SUGGESTIONS = [
  "สายวิชาการ",
  "สายสนับสนุนวิชาการ",
  "นักวิจัยภายนอก",
];

const EMPTY_RESEARCHER_FORM: ResearcherFormState = {
  prefix_title: "",
  full_name_th: "",
  full_name_en: "",
  academic_position: "",
  position_type: "",
  department_id: "",
  affiliation_status: "CURRENT_STAFF",
  save_old_name_as_alias: false,
  old_name_alias_type: "former_surname",
};

function researcherToFormState(r: ResearcherSummary): ResearcherFormState {
  const affiliation_status: AffiliationStatusOption = r.is_current_staff
    ? "CURRENT_STAFF"
    : r.is_internal
      ? "INTERNAL"
      : "EXTERNAL";
  return {
    prefix_title: r.prefix_title || "",
    full_name_th: r.full_name_th || "",
    full_name_en: r.full_name_en || "",
    academic_position: r.academic_position || "",
    position_type: r.position_type || "",
    department_id: r.department_id ? String(r.department_id) : "",
    affiliation_status,
    save_old_name_as_alias: false,
    old_name_alias_type: "former_surname",
  };
}

type ProjectFullDetail = {
  id: number;
  project_code?: string | null;
  title_th?: string | null;
  title_en?: string | null;
  fiscal_year?: number | null;
  budget?: string | number | null;
  status?: string | null;
  status_group?: string | null;
  program_name_th?: string | null;
  program_label?: string | null;
  funding_source_name?: string | null;
  department_name?: string | null;
  contract_start_date_th?: string | null;
  contract_end_date_th?: string | null;
  extended_end_date_th?: string | null;
  deadline_alert_text?: string | null;
  is_overdue?: boolean;
  publication_output?: string | null;
  utilization?: string | null;
  remarks?: string | null;
  installments?: { label: string; value: string }[];
  researchers?: {
    researcher_id: number;
    prefix_title?: string | null;
    full_name_th?: string | null;
    full_name_en?: string | null;
    department_name?: string | null;
    role?: string | null;
  }[];
};

type PublicationFullDetail = {
  id: number;
  title_en?: string | null;
  title_th?: string | null;
  publication_type?: string | null;
  database_source?: string | null;
  quartile?: string | null;
  percentile?: number | null;
  published_date?: string | null;
  accepted_date?: string | null;
  online_first_date?: string | null;
  publication_year?: number | null;
  journal_name?: string | null;
  issn?: string | null;
  volume?: string | null;
  issue_number?: string | null;
  page_range?: string | null;
  doi?: string | null;
  scopus_id?: string | null;
  external_url?: string | null;
  related_project?: string | null;
  conference_name?: string | null;
  conference_location?: string | null;
  conference_country?: string | null;
  departments?: { name: string; is_primary?: boolean }[];
  sdgs?: { code: string; description_th?: string }[];
  authors?: {
    researcher_id: number;
    prefix_title?: string | null;
    full_name_th?: string | null;
    full_name_en?: string | null;
    is_internal?: boolean;
    author_role?: string | null;
    department_name?: string | null;
  }[];
  linked_project?: {
    id: number;
    project_code?: string | null;
    title_th?: string | null;
  } | null;
};

type ResearcherProject = {
  id: number;
  project_code?: string | null;
  title_th?: string | null;
  title_en?: string | null;
  fiscal_year?: number | null;
  budget?: number | null;
  status?: string | null;
  funding_source_name?: string | null;
  funding_source_type?: string | null;
  role?: string | null;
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
  total_projects?: number;
  quartile_counts: Record<string, number>;
  publications: ResearcherPublication[];
  projects?: ResearcherProject[];
  aliases?: ResearcherAlias[];
};

type AffiliationFilter = "ALL" | "CURRENT_STAFF" | "INTERNAL" | "EXTERNAL";

const THAI_CHAR_RE = /[\u0E00-\u0E7F]/;
const INITIAL_SHOW_COUNT = 36;
const SHOW_MORE_STEP = 36;

function hasThaiName(res: ResearcherSummary): boolean {
  return THAI_CHAR_RE.test(res.full_name_th || "");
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

export default function ResearchersPage() {
  const [researchers, setResearchers] = useState<ResearcherSummary[]>(
    () => getCached<ResearcherSummary[]>("researchers") ?? []
  );
  const [loading, setLoading] = useState(() => !getCached<ResearcherSummary[]>("researchers"));
  const [searchQuery, setSearchQuery] = useState("");
  const [affiliationTab, setAffiliationTab] = useState<AffiliationFilter>("ALL");
  const [selectedDepartment, setSelectedDepartment] = useState<string>("ALL");
  const [thaiLimit, setThaiLimit] = useState(INITIAL_SHOW_COUNT);
  const [englishLimit, setEnglishLimit] = useState(INITIAL_SHOW_COUNT);

  const [activeResearcherId, setActiveResearcherId] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<ResearcherDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Departments lookup for Edit / Create forms
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);

  // Edit researcher state (inside profile modal)
  const [openEditOnLoad, setOpenEditOnLoad] = useState(false);
  const [showEditBox, setShowEditBox] = useState(false);
  const [editForm, setEditForm] = useState<ResearcherFormState>(EMPTY_RESEARCHER_FORM);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editNotice, setEditNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingResearcher, setDeletingResearcher] = useState(false);

  // Alias add/remove state inside edit panel
  const [newAliasName, setNewAliasName] = useState("");
  const [newAliasType, setNewAliasType] = useState<"former_surname" | "spelling">("former_surname");
  const [aliasBusy, setAliasBusy] = useState(false);

  // Create new researcher modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState<ResearcherFormState>(EMPTY_RESEARCHER_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Merge duplicate / former-surname tool state (inside profile modal)
  const [showMergeBox, setShowMergeBox] = useState(false);
  const [mergeSearch, setMergeSearch] = useState("");
  const [mergeAliasType, setMergeAliasType] = useState<"former_surname" | "spelling">("former_surname");
  const [mergingId, setMergingId] = useState<number | null>(null);
  const [mergeNotice, setMergeNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Nested item preview state (clicking a project or publication inside the researcher profile modal)
  const [inspectItem, setInspectItem] = useState<
    | { kind: "project"; id: number; loading: boolean; data: ProjectFullDetail | null; error?: string }
    | { kind: "publication"; id: number; loading: boolean; data: PublicationFullDetail | null; error?: string }
    | null
  >(null);

  const openProjectInspect = async (projectId: number) => {
    setInspectItem({ kind: "project", id: projectId, loading: true, data: null });
    try {
      const res = await fetch(apiUrl(`/api/projects/${projectId}`));
      if (!res.ok) throw new Error("ไม่สามารถโหลดรายละเอียดโครงการวิจัยได้");
      const json: ProjectFullDetail = await res.json();
      setInspectItem({ kind: "project", id: projectId, loading: false, data: json });
    } catch (err) {
      setInspectItem({
        kind: "project",
        id: projectId,
        loading: false,
        data: null,
        error: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการโหลดข้อมูล",
      });
    }
  };

  const openPublicationInspect = async (pubId: number) => {
    setInspectItem({ kind: "publication", id: pubId, loading: true, data: null });
    try {
      const res = await fetch(apiUrl(`/api/publications/${pubId}`));
      if (!res.ok) throw new Error("ไม่สามารถโหลดรายละเอียดบทความได้");
      const json: PublicationFullDetail = await res.json();
      setInspectItem({ kind: "publication", id: pubId, loading: false, data: json });
    } catch (err) {
      setInspectItem({
        kind: "publication",
        id: pubId,
        loading: false,
        data: null,
        error: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการโหลดข้อมูล",
      });
    }
  };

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
    const applySearch = (searchStr: string, resetUnset = false) => {
      const params = new URLSearchParams(searchStr);
      const q = params.get("q") || params.get("search");
      const aff = params.get("type")?.toUpperCase();
      const dept = params.get("department");

      if (q) setSearchQuery(q);
      else if (resetUnset) setSearchQuery("");

      if (aff === "CURRENT_STAFF" || aff === "INTERNAL" || aff === "EXTERNAL") {
        setAffiliationTab(aff);
      } else if (resetUnset) {
        setAffiliationTab("ALL");
      }

      if (dept) setSelectedDepartment(dept);
      else if (resetUnset) setSelectedDepartment("ALL");
    };

    const timer = setTimeout(() => {
      applySearch(window.location.search, false);
      void fetchResearchers();
      fetch(apiUrl("/api/departments"))
        .then((res) => (res.ok ? res.json() : []))
        .then((rows) => {
          if (Array.isArray(rows)) {
            setDepartments(rows.map((d: DepartmentOption) => ({ id: d.id, name: d.name })));
          }
        })
        .catch(() => {});
    }, 0);

    const handleUrlSync = (event: Event) => {
      const detail = (event as CustomEvent<{ pathname?: string; search?: string }>).detail;
      if (detail?.pathname === "/researchers") {
        applySearch(detail.search || "", true);
      }
    };
    window.addEventListener("kmutnb:url-sync", handleUrlSync);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("kmutnb:url-sync", handleUrlSync);
    };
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
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      setShowMergeBox(false);
      setMergeSearch("");
      setMergeNotice(null);
      setInspectItem(null);
      setEditNotice(null);
      setConfirmDelete(false);
      setNewAliasName("");
      if (!activeResearcherId) {
        setDetailData(null);
        setShowEditBox(false);
        setOpenEditOnLoad(false);
        return;
      }

      const fetchDetail = async () => {
        setDetailLoading(true);
        try {
          const res = await fetch(apiUrl(`/api/researchers/${activeResearcherId}`));
          if (!cancelled && res.ok) {
            const data: ResearcherDetail = await res.json();
            setDetailData(data);
            setEditForm(researcherToFormState(data));
            if (openEditOnLoad) {
              setShowEditBox(true);
              setOpenEditOnLoad(false);
            } else {
              setShowEditBox(false);
            }
          }
        } catch {
          console.warn("Backend API (researcher profile) is currently unreachable.");
          if (!cancelled) setDetailData(null);
        } finally {
          if (!cancelled) setDetailLoading(false);
        }
      };

      void fetchDetail();
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeResearcherId]);

  // Reset pagination whenever filters change
  useEffect(() => {
    const timer = setTimeout(() => {
      setThaiLimit(INITIAL_SHOW_COUNT);
      setEnglishLimit(INITIAL_SHOW_COUNT);
    }, 0);
    return () => clearTimeout(timer);
  }, [searchQuery, affiliationTab, selectedDepartment]);

  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    researchers.forEach((r) => {
      if (r.department_name) set.add(r.department_name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "th"));
  }, [researchers]);

  // Tab counts (respecting search query so numbers stay meaningful)
  const tabCounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let all = 0;
    let currentStaff = 0;
    let internal = 0;
    let external = 0;

    for (const r of researchers) {
      if (q) {
        const matched =
          r.full_name_th?.toLowerCase().includes(q) ||
          r.full_name_en?.toLowerCase().includes(q) ||
          r.prefix_title?.toLowerCase().includes(q) ||
          r.department_name?.toLowerCase().includes(q) ||
          r.faculty_name_th?.toLowerCase().includes(q) ||
          r.academic_position?.toLowerCase().includes(q);
        if (!matched) continue;
      }
      all += 1;
      if (r.is_current_staff) currentStaff += 1;
      if (r.is_internal) internal += 1;
      else external += 1;
    }
    return { all, currentStaff, internal, external };
  }, [researchers, searchQuery]);

  // Filtered list split cleanly into Thai names (top) & English names (bottom)
  const { thaiResearchers, englishResearchers } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const thai: ResearcherSummary[] = [];
    const english: ResearcherSummary[] = [];

    for (const r of researchers) {
      if (affiliationTab === "CURRENT_STAFF" && !r.is_current_staff) continue;
      if (affiliationTab === "INTERNAL" && !r.is_internal) continue;
      if (affiliationTab === "EXTERNAL" && r.is_internal) continue;

      if (selectedDepartment !== "ALL" && affiliationTab !== "EXTERNAL") {
        if (selectedDepartment === "UNASSIGNED") {
          if (r.department_name) continue;
        } else if (r.department_name !== selectedDepartment) {
          continue;
        }
      }

      if (q) {
        const matched =
          r.full_name_th?.toLowerCase().includes(q) ||
          r.full_name_en?.toLowerCase().includes(q) ||
          r.prefix_title?.toLowerCase().includes(q) ||
          r.department_name?.toLowerCase().includes(q) ||
          r.faculty_name_th?.toLowerCase().includes(q) ||
          r.academic_position?.toLowerCase().includes(q);
        if (!matched) continue;
      }

      if (hasThaiName(r)) {
        thai.push(r);
      } else {
        english.push(r);
      }
    }

    return { thaiResearchers: thai, englishResearchers: english };
  }, [researchers, searchQuery, affiliationTab, selectedDepartment]);

  const mergeCandidates = useMemo(() => {
    const q = mergeSearch.trim().toLowerCase();
    if (!q || !activeResearcherId) return [];
    return researchers
      .filter(
        (r) =>
          r.id !== activeResearcherId &&
          (r.full_name_th?.toLowerCase().includes(q) ||
            r.full_name_en?.toLowerCase().includes(q) ||
            r.department_name?.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [mergeSearch, researchers, activeResearcherId]);

  const handleMergeIntoActive = async (source: ResearcherSummary) => {
    if (!activeResearcherId) return;
    setMergingId(source.id);
    setMergeNotice(null);
    try {
      const res = await fetch(apiUrl("/api/researchers/merge"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_id: source.id,
          target_id: activeResearcherId,
          alias_type: mergeAliasType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถรวมรายชื่อได้");
      }
      setMergeNotice({ type: "success", text: data.message || "รวมรายชื่อสำเร็จ" });
      setMergeSearch("");
      await fetchResearchers(true);
      const profRes = await fetch(apiUrl(`/api/researchers/${activeResearcherId}`));
      if (profRes.ok) {
        setDetailData(await profRes.json());
      }
    } catch (err) {
      setMergeNotice({
        type: "error",
        text: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการรวมรายชื่อ",
      });
    } finally {
      setMergingId(null);
    }
  };

  const refreshActiveProfile = async (id: number) => {
    const profRes = await fetch(apiUrl(`/api/researchers/${id}`));
    if (profRes.ok) {
      const updated: ResearcherDetail = await profRes.json();
      setDetailData(updated);
      setEditForm(researcherToFormState(updated));
    }
  };

  const handleOpenEditFromCard = (e: React.MouseEvent, res: ResearcherSummary) => {
    e.stopPropagation();
    setOpenEditOnLoad(true);
    setEditForm(researcherToFormState(res));
    setActiveResearcherId(res.id);
  };

  const handleToggleEditBox = () => {
    if (!detailData) return;
    if (!showEditBox) {
      setEditForm(researcherToFormState(detailData));
      setShowMergeBox(false);
      setInspectItem(null);
      setConfirmDelete(false);
      setEditNotice(null);
    }
    setShowEditBox((prev) => !prev);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeResearcherId || !detailData) return;

    if (!editForm.full_name_th.trim() && !editForm.full_name_en.trim()) {
      setEditNotice({ type: "error", text: "กรุณาระบุชื่อ-นามสกุล (ภาษาไทยหรือภาษาอังกฤษอย่างน้อย 1 ช่อง)" });
      return;
    }

    setSavingEdit(true);
    setEditNotice(null);
    try {
      const is_internal = editForm.affiliation_status !== "EXTERNAL";
      const is_current_staff = editForm.affiliation_status === "CURRENT_STAFF";
      const payload = {
        prefix_title: editForm.prefix_title.trim() || null,
        full_name_th: editForm.full_name_th.trim() || editForm.full_name_en.trim(),
        full_name_en: editForm.full_name_en.trim() || null,
        academic_position: editForm.academic_position.trim() || null,
        position_type: editForm.position_type.trim() || null,
        department_id: is_internal && editForm.department_id ? Number(editForm.department_id) : null,
        is_internal,
        is_current_staff,
        save_old_name_as_alias: editForm.save_old_name_as_alias,
        old_name_alias_type: editForm.old_name_alias_type,
      };

      const res = await fetch(apiUrl(`/api/researchers/${activeResearcherId}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถบันทึกการแก้ไขได้");
      }

      await Promise.all([fetchResearchers(true), refreshActiveProfile(activeResearcherId)]);
      setShowEditBox(false);
      setEditNotice({ type: "success", text: data.message || "บันทึกการแก้ไขข้อมูลเรียบร้อยแล้ว" });
    } catch (err) {
      setEditNotice({
        type: "error",
        text: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการบันทึกข้อมูล",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddAlias = async () => {
    if (!activeResearcherId || !newAliasName.trim()) return;
    setAliasBusy(true);
    setEditNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/researchers/${activeResearcherId}/aliases`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alias_name: newAliasName.trim(),
          alias_type: newAliasType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถเพิ่มชื่อเดิมได้");
      }
      setNewAliasName("");
      await refreshActiveProfile(activeResearcherId);
      setEditNotice({ type: "success", text: "เพิ่มชื่อเดิม/ตัวสะกดอื่นเรียบร้อยแล้ว" });
    } catch (err) {
      setEditNotice({
        type: "error",
        text: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการเพิ่มชื่อเดิม",
      });
    } finally {
      setAliasBusy(false);
    }
  };

  const handleDeleteAlias = async (aliasId?: number) => {
    if (!activeResearcherId || !aliasId) return;
    setAliasBusy(true);
    setEditNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/researchers/${activeResearcherId}/aliases/${aliasId}`), {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถลบชื่อเดิมได้");
      }
      await refreshActiveProfile(activeResearcherId);
    } catch (err) {
      setEditNotice({
        type: "error",
        text: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการลบชื่อเดิม",
      });
    } finally {
      setAliasBusy(false);
    }
  };

  const handleDeleteResearcher = async () => {
    if (!activeResearcherId) return;
    setDeletingResearcher(true);
    setEditNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/researchers/${activeResearcherId}`), {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถลบข้อมูลนักวิจัยได้");
      }
      setActiveResearcherId(null);
      await fetchResearchers(true);
    } catch (err) {
      setEditNotice({
        type: "error",
        text: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการลบข้อมูล",
      });
    } finally {
      setDeletingResearcher(false);
    }
  };

  const handleCreateResearcher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.full_name_th.trim() && !createForm.full_name_en.trim()) {
      setCreateError("กรุณาระบุชื่อ-นามสกุล (ภาษาไทยหรือภาษาอังกฤษอย่างน้อย 1 ช่อง)");
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const is_internal = createForm.affiliation_status !== "EXTERNAL";
      const is_current_staff = createForm.affiliation_status === "CURRENT_STAFF";
      const res = await fetch(apiUrl("/api/researchers"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prefix_title: createForm.prefix_title.trim() || null,
          full_name_th: createForm.full_name_th.trim() || createForm.full_name_en.trim(),
          full_name_en: createForm.full_name_en.trim() || null,
          academic_position: createForm.academic_position.trim() || null,
          position_type: createForm.position_type.trim() || null,
          department_id: is_internal && createForm.department_id ? Number(createForm.department_id) : null,
          is_internal,
          is_current_staff,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ไม่สามารถเพิ่มข้อมูลนักวิจัยได้");
      }
      setShowCreateModal(false);
      setCreateForm(EMPTY_RESEARCHER_FORM);
      await fetchResearchers(true);
      if (data.id) {
        setActiveResearcherId(data.id);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการเพิ่มข้อมูล");
    } finally {
      setCreating(false);
    }
  };

  const totalFiltered = thaiResearchers.length + englishResearchers.length;
  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    affiliationTab !== "ALL" ||
    selectedDepartment !== "ALL";

  const renderResearcherCard = (res: ResearcherSummary) => {
    const isThai = hasThaiName(res);
    const primaryName = isThai
      ? `${res.prefix_title ? `${res.prefix_title} ` : ""}${res.full_name_th}`
      : `${res.prefix_title ? `${res.prefix_title} ` : ""}${res.full_name_en || res.full_name_th}`;

    const showSecondaryEn =
      isThai &&
      Boolean(res.full_name_en) &&
      res.full_name_en?.trim().toLowerCase() !== res.full_name_th?.trim().toLowerCase();

    const initials = (res.full_name_th || res.full_name_en || "R").trim().slice(0, 2).toUpperCase();
    const affiliationLabel = res.is_internal
      ? res.department_name || res.faculty_name_th || "คณะวิทยาศาสตร์ประยุกต์ มจพ."
      : "นักวิจัยภายนอก / สถาบันความร่วมมือ";

    return (
      <div
        key={res.id}
        role="button"
        tabIndex={0}
        onClick={() => setActiveResearcherId(res.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setActiveResearcherId(res.id);
          }
        }}
        className="surface-card-hover group flex flex-col justify-between rounded-xl p-5 text-left hover:border-[#AEB9F2] cursor-pointer"
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                  res.is_internal
                    ? "bg-[#F1F3FE] border-[#D5DCFB] text-[#5668CD]"
                    : "bg-sky-50 border-sky-200 text-sky-700"
                }`}
              >
                {initials}
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  res.is_current_staff
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : res.is_internal
                      ? "border-[#D5DCFB] bg-[#F1F3FE]/80 text-[#5668CD]"
                      : "border-sky-200/80 bg-sky-50/70 text-sky-800"
                }`}
              >
                {res.is_current_staff ? (
                  <>
                    <BadgeCheck className="h-3 w-3" />
                    <span>บุคลากรปัจจุบัน</span>
                  </>
                ) : res.is_internal ? (
                  <>
                    <UserCheck className="h-3 w-3" />
                    <span>อดีต / ภายใน มจพ.</span>
                  </>
                ) : (
                  <>
                    <Globe2 className="h-3 w-3" />
                    <span>ภายนอก</span>
                  </>
                )}
              </span>
            </div>

            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700 tabular-nums">
                <BookOpen className="h-3 w-3 text-[#5668CD]" />
                {res.publication_count} บทความ
              </span>
              {(res.project_count ?? 0) > 0 && (
                <span className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900 tabular-nums">
                  <FolderKanban className="h-3 w-3 text-amber-600" />
                  {res.project_count} โครงการ
                </span>
              )}
            </div>
          </div>

          <div>
            <h3 className="font-heading text-sm font-bold text-gray-900 group-hover:text-[#5668CD] line-clamp-1">
              {primaryName}
            </h3>
            {showSecondaryEn && (
              <p className="mt-0.5 text-xs text-gray-500 line-clamp-1">{res.full_name_en}</p>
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
              {res.is_internal ? (
                <Building2 className="h-3.5 w-3.5 text-gray-400 shrink-0" />
              ) : (
                <Globe2 className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              )}
              <span className="truncate">{affiliationLabel}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3 text-xs font-medium text-gray-500">
          <span className="inline-flex items-center gap-1 group-hover:text-[#5668CD]">
            <span>ดูประวัติผลงานวิจัย</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
          <button
            type="button"
            onClick={(e) => handleOpenEditFromCard(e, res)}
            title="แก้ไขข้อมูลนักวิจัย"
            className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-gray-500 hover:border-[#D5DCFB] hover:bg-[#F1F3FE] hover:text-[#5668CD] transition"
          >
            <Pencil className="h-3 w-3" />
            <span>แก้ไข</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <main className="flex-1 bg-transparent text-gray-900">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Soft Institutional Page Header Banner */}
        <div className="page-header-institutional rounded-2xl p-5 sm:p-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#5668CD]">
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
                แยกหมวดหมู่อาจารย์/นักวิจัยภายใน มจพ. และนักวิจัยภายนอก พร้อมจัดกลุ่มรายชื่อภาษาไทยและภาษาอังกฤษอย่างชัดเจน
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => {
                setCreateForm(EMPTY_RESEARCHER_FORM);
                setCreateError(null);
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#5668CD] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3D4EB3] transition"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>เพิ่มคณาจารย์ / นักวิจัย</span>
            </button>
            <Link
              href="/records"
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#5668CD]" />
              <span>ดูผลงานตีพิมพ์ทั้งหมด</span>
            </Link>
          </div>
        </div>

        {/* Category Tabs (Internal vs External) + Search & Department Filter */}
        <div className="surface-card rounded-xl p-4 sm:p-5 space-y-4">
          {/* Affiliation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-gray-100/90 p-1">
              <button
                type="button"
                onClick={() => setAffiliationTab("ALL")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  affiliationTab === "ALL"
                    ? "bg-white text-gray-900 shadow-2xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <Users className="h-3.5 w-3.5 text-gray-500" />
                <span>ทั้งหมด</span>
                <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-700 tabular-nums">
                  {tabCounts.all.toLocaleString()}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAffiliationTab("CURRENT_STAFF")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  affiliationTab === "CURRENT_STAFF"
                    ? "bg-[#15803D] text-white shadow-2xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <BadgeCheck className="h-3.5 w-3.5" />
                <span>บุคลากรคณะวิทย์ปัจจุบัน</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    affiliationTab === "CURRENT_STAFF"
                      ? "bg-white/20 text-white"
                      : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {tabCounts.currentStaff.toLocaleString()}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAffiliationTab("INTERNAL")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  affiliationTab === "INTERNAL"
                    ? "bg-[#5668CD] text-white shadow-2xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>ภายในทั้งหมด (รวมอดีต)</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    affiliationTab === "INTERNAL"
                      ? "bg-white/20 text-white"
                      : "bg-[#E6EAFE] text-[#5668CD]"
                  }`}
                >
                  {tabCounts.internal.toLocaleString()}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAffiliationTab("EXTERNAL");
                  setSelectedDepartment("ALL");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  affiliationTab === "EXTERNAL"
                    ? "bg-sky-700 text-white shadow-2xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <Globe2 className="h-3.5 w-3.5" />
                <span>นักวิจัยภายนอก / นานาชาติ</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    affiliationTab === "EXTERNAL"
                      ? "bg-white/20 text-white"
                      : "bg-sky-100 text-sky-800"
                  }`}
                >
                  {tabCounts.external.toLocaleString()}
                </span>
              </button>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setAffiliationTab("ALL");
                  setSelectedDepartment("ALL");
                }}
                className="text-xs font-medium text-[#5668CD] hover:underline"
              >
                ล้างตัวกรองทั้งหมด
              </button>
            )}
          </div>

          {/* Search Input + Department Dropdown */}
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder="ค้นหาตามชื่อ-นามสกุล (ไทย/อังกฤษ) คำนำหน้า ตำแหน่งทางวิชาการ หรือภาควิชา..."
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

            {affiliationTab !== "EXTERNAL" && availableDepartments.length > 0 && (
              <select
                value={selectedDepartment}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                className="sm:w-72 rounded-md border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-700 focus:border-[#5668CD] focus:outline-none"
              >
                <option value="ALL">ภาควิชา / หน่วยงาน: ทั้งหมด</option>
                {availableDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
                <option value="UNASSIGNED">ยังไม่ระบุสังกัดภาควิชา</option>
              </select>
            )}
          </div>
        </div>

        {/* Summary Count Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              พบอาจารย์และนักวิจัย{" "}
              <strong className="text-gray-900 tabular-nums">
                {totalFiltered.toLocaleString()}
              </strong>{" "}
              ท่าน
            </span>
            <span className="text-gray-300">•</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F3FE] border border-[#D5DCFB] px-2.5 py-0.5 text-[11px] font-medium text-[#5668CD] tabular-nums">
              รายชื่อภาษาไทย {thaiResearchers.length.toLocaleString()} ท่าน
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums">
              รายชื่อภาษาอังกฤษ {englishResearchers.length.toLocaleString()} ท่าน
            </span>
          </div>
        </div>

        {/* Researchers Lists (Thai Section on Top, English Section Clearly Separated Below) */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-40 rounded-lg border border-gray-200 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : totalFiltered === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-white py-16 text-center">
            <Users className="mx-auto h-10 w-10 text-gray-300" />
            <h3 className="mt-3 font-heading text-sm font-semibold text-gray-900">
              ไม่พบรายชื่อนักวิจัยตามเงื่อนไขที่เลือก
            </h3>
            <p className="mt-1 text-xs text-gray-500">ลองเปลี่ยนหมวดหมู่หรือคำค้นหาใหม่อีกครั้ง</p>
          </div>
        ) : (
          <div className="space-y-10">
            {/* SECTION 1: THAI NAMES (TOP) */}
            {thaiResearchers.length > 0 && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D5DCFB] pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-6 items-center rounded-md bg-[#5668CD] px-2 text-[11px] font-bold text-white">
                      TH
                    </span>
                    <h2 className="font-heading text-base font-bold text-gray-900">
                      รายชื่อภาษาไทย
                    </h2>
                    <span className="rounded-full bg-[#F1F3FE] border border-[#D5DCFB] px-2.5 py-0.5 text-xs font-semibold text-[#5668CD] tabular-nums">
                      {thaiResearchers.length.toLocaleString()} ท่าน
                    </span>
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums">
                    แสดง {Math.min(thaiLimit, thaiResearchers.length).toLocaleString()} จาก{" "}
                    {thaiResearchers.length.toLocaleString()} ท่าน
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {thaiResearchers.slice(0, thaiLimit).map(renderResearcherCard)}
                </div>

                {thaiLimit < thaiResearchers.length && (
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setThaiLimit((prev) => prev + SHOW_MORE_STEP)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                      <span>
                        แสดงรายชื่อภาษาไทยเพิ่มเติม (+
                        {Math.min(SHOW_MORE_STEP, thaiResearchers.length - thaiLimit)})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setThaiLimit(thaiResearchers.length)}
                      className="rounded-md px-3 py-2 text-xs font-medium text-[#5668CD] hover:bg-[#F1F3FE] transition"
                    >
                      แสดงทั้งหมด ({thaiResearchers.length.toLocaleString()})
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* SECTION 2: ENGLISH NAMES (CLEARLY SEPARATED BELOW) */}
            {englishResearchers.length > 0 && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/90 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-6 items-center rounded-md bg-slate-700 px-2 text-[11px] font-bold text-white">
                      EN
                    </span>
                    <h2 className="font-heading text-base font-bold text-gray-900">
                      รายชื่อภาษาอังกฤษ (English Names)
                    </h2>
                    <span className="rounded-full bg-slate-100 border border-slate-300 px-2.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                      {englishResearchers.length.toLocaleString()} ท่าน
                    </span>
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums">
                    แสดง {Math.min(englishLimit, englishResearchers.length).toLocaleString()} จาก{" "}
                    {englishResearchers.length.toLocaleString()} ท่าน
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {englishResearchers.slice(0, englishLimit).map(renderResearcherCard)}
                </div>

                {englishLimit < englishResearchers.length && (
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEnglishLimit((prev) => prev + SHOW_MORE_STEP)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                      <span>
                        แสดงรายชื่อภาษาอังกฤษเพิ่มเติม (+
                        {Math.min(SHOW_MORE_STEP, englishResearchers.length - englishLimit)})
                      </span>
                    </button>
                    {englishResearchers.length <= 200 && (
                      <button
                        type="button"
                        onClick={() => setEnglishLimit(englishResearchers.length)}
                        className="rounded-md px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
                      >
                        แสดงทั้งหมด ({englishResearchers.length.toLocaleString()})
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* Researcher Profile Modal */}
        {activeResearcherId && (
          <div
            onClick={() => setActiveResearcherId(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl"
            >
              <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
                <div className="flex items-center gap-3.5">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${
                      detailData?.is_internal === false
                        ? "bg-sky-50 border-sky-200 text-sky-700"
                        : "bg-[#F1F3FE] border-[#D5DCFB] text-[#5668CD]"
                    }`}
                  >
                    {detailData
                      ? (detailData.full_name_th || detailData.full_name_en || "R")
                          .trim()
                          .slice(0, 2)
                          .toUpperCase()
                      : "R"}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-heading text-lg font-bold text-gray-900">
                        {detailData?.prefix_title ? `${detailData.prefix_title} ` : ""}
                        {detailData?.full_name_th || detailData?.full_name_en}
                      </h2>
                      {detailData && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            detailData.is_current_staff
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : detailData.is_internal
                                ? "border-[#D5DCFB] bg-[#F1F3FE] text-[#5668CD]"
                                : "border-sky-200 bg-sky-50 text-sky-800"
                          }`}
                        >
                          {detailData.is_current_staff
                            ? "บุคลากรคณะวิทย์ปัจจุบัน"
                            : detailData.is_internal
                              ? "อดีตบุคลากร / ภายใน มจพ."
                              : "นักวิจัยภายนอก / นานาชาติ"}
                        </span>
                      )}
                    </div>
                    {detailData?.full_name_en &&
                      detailData.full_name_en.trim().toLowerCase() !==
                        (detailData.full_name_th || "").trim().toLowerCase() && (
                        <p className="text-xs text-gray-500">{detailData.full_name_en}</p>
                      )}
                    {detailData?.aliases && detailData.aliases.length > 0 && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-gray-400">ชื่อเดิม/ตัวสะกดอื่น:</span>
                        {detailData.aliases.map((al) => (
                          <span
                            key={al.alias_name}
                            className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-gray-600"
                          >
                            {al.alias_name}
                            {al.alias_type === "former_surname" ? " (นามสกุลเดิม)" : ""}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                      {detailData?.academic_position && (
                        <span className="rounded bg-gray-100 px-2 py-0.5 font-medium">
                          {detailData.academic_position}
                        </span>
                      )}
                      <span>
                        {detailData?.is_internal === false
                          ? "นักวิจัยภายนอก / สถาบันความร่วมมือ"
                          : detailData?.department_name ||
                            detailData?.faculty_name_th ||
                            "คณะวิทยาศาสตร์ประยุกต์ มจพ."}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {detailData && (
                    <>
                      <button
                        type="button"
                        onClick={handleToggleEditBox}
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                          showEditBox
                            ? "border-[#5668CD] bg-[#5668CD] text-white"
                            : "border-[#D5DCFB] bg-[#F1F3FE]/80 text-[#5668CD] hover:bg-[#E6EAFE]/75"
                        }`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{showEditBox ? "ปิดฟอร์มแก้ไข" : "แก้ไขข้อมูล"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowEditBox(false);
                          setShowMergeBox((prev) => !prev);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                          showMergeBox
                            ? "border-[#5668CD] bg-[#F1F3FE] text-[#5668CD]"
                            : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                        }`}
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                        <span>รวมชื่อซ้ำ/นามสกุลเดิม</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveResearcherId(null)}
                    className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Global Edit Success/Error Toast inside Modal (visible even after closing form) */}
              {editNotice && !showEditBox && (
                <div
                  className={`mx-6 mt-4 flex items-center justify-between gap-2 rounded-md border px-3.5 py-2.5 text-xs ${
                    editNotice.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-red-200 bg-red-50 text-red-700"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    {editNotice.type === "success" ? (
                      <Check className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                    )}
                    <span>{editNotice.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditNotice(null)}
                    className="rounded p-0.5 hover:bg-black/5"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Expandable Edit Researcher Panel */}
              {showEditBox && detailData && (
                <form
                  onSubmit={handleSaveEdit}
                  className="border-b border-[#D5DCFB] bg-[#F1F3FE]/45 px-6 py-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                      <Pencil className="h-4 w-4 text-[#5668CD]" />
                      <span>แก้ไขข้อมูลคณาจารย์ / นักวิจัย</span>
                    </h3>
                    <span className="text-[11px] text-gray-500">
                      ID #{detailData.id} • หากเปลี่ยนภาควิชาหรือสถานะ ระบบจะอัปเดตหมวดหมู่ผลงานตีพิมพ์ให้อัตโนมัติ
                    </span>
                  </div>

                  {editNotice && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs ${
                        editNotice.type === "success"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-red-200 bg-red-50 text-red-700"
                      }`}
                    >
                      {editNotice.text}
                    </div>
                  )}

                  {/* Affiliation Status Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-gray-700">
                      สถานะสังกัด
                    </label>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {(
                        [
                          {
                            value: "CURRENT_STAFF",
                            label: "บุคลากรคณะวิทย์ปัจจุบัน",
                            desc: "แสดงในแท็บบุคลากรปัจจุบัน",
                            activeClass: "border-emerald-600 bg-emerald-50 text-emerald-900",
                          },
                          {
                            value: "INTERNAL",
                            label: "อดีตบุคลากร / ภายใน มจพ.",
                            desc: "เกษียณ / ย้าย / หน่วยงานอื่นใน มจพ.",
                            activeClass: "border-[#5668CD] bg-[#F1F3FE] text-[#3D4EB3]",
                          },
                          {
                            value: "EXTERNAL",
                            label: "นักวิจัยภายนอก / นานาชาติ",
                            desc: "สถาบันภายนอก ไม่สังกัดภาควิชา",
                            activeClass: "border-sky-600 bg-sky-50 text-sky-900",
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setEditForm((prev) => ({
                              ...prev,
                              affiliation_status: opt.value,
                              department_id: opt.value === "EXTERNAL" ? "" : prev.department_id,
                            }))
                          }
                          className={`rounded-lg border px-3 py-2 text-left transition ${
                            editForm.affiliation_status === opt.value
                              ? opt.activeClass
                              : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                          }`}
                        >
                          <div className="text-xs font-semibold">{opt.label}</div>
                          <div className="text-[11px] opacity-80">{opt.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Name & Prefix Fields */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-3 space-y-1">
                      <label className="block text-xs font-semibold text-gray-700">
                        คำนำหน้า
                      </label>
                      <input
                        type="text"
                        list="researcher-prefix-list"
                        value={editForm.prefix_title}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, prefix_title: e.target.value }))
                        }
                        placeholder="เช่น ผศ.ดร., รศ.ดร., นาย"
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-5 space-y-1">
                      <label className="block text-xs font-semibold text-gray-700">
                        ชื่อ-นามสกุล (ภาษาไทย)
                      </label>
                      <input
                        type="text"
                        value={editForm.full_name_th}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, full_name_th: e.target.value }))
                        }
                        placeholder="ชื่อ-นามสกุล ไม่ต้องใส่คำนำหน้า"
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <label className="block text-xs font-semibold text-gray-700">
                        ชื่อ-นามสกุล (ภาษาอังกฤษ)
                      </label>
                      <input
                        type="text"
                        value={editForm.full_name_en}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, full_name_en: e.target.value }))
                        }
                        placeholder="เช่น Somchai Jaidee"
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Auto-offer saving old name as alias when Thai name changes */}
                  {detailData.full_name_th &&
                    editForm.full_name_th.trim() &&
                    editForm.full_name_th.trim().toLowerCase() !==
                      detailData.full_name_th.trim().toLowerCase() && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs">
                        <label className="inline-flex items-center gap-2 text-amber-950 font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.save_old_name_as_alias}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                save_old_name_as_alias: e.target.checked,
                              }))
                            }
                            className="rounded border-amber-400 text-[#5668CD] focus:ring-[#5668CD]"
                          />
                          <span>
                            เก็บชื่อเดิม &ldquo;{detailData.full_name_th}&rdquo; เป็นชื่อเดิม/นามสกุลเดิม (Alias) เพื่อจับคู่ไฟล์ Excel ในอนาคต
                          </span>
                        </label>
                        {editForm.save_old_name_as_alias && (
                          <select
                            value={editForm.old_name_alias_type}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                old_name_alias_type: e.target.value as "former_surname" | "spelling",
                              }))
                            }
                            className="rounded border border-amber-300 bg-white px-2 py-1 text-[11px] text-gray-700"
                          >
                            <option value="former_surname">เปลี่ยนนามสกุล / ชื่อเดิม</option>
                            <option value="spelling">พิมพ์สะกดต่างกัน</option>
                          </select>
                        )}
                      </div>
                    )}

                  {/* Department, Academic Position, Position Type */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-gray-700">
                        ภาควิชา / หน่วยงาน
                      </label>
                      <select
                        value={editForm.department_id}
                        disabled={editForm.affiliation_status === "EXTERNAL"}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, department_id: e.target.value }))
                        }
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none disabled:bg-gray-100 disabled:text-gray-400"
                      >
                        <option value="">
                          {editForm.affiliation_status === "EXTERNAL"
                            ? "— ไม่ระบุ (นักวิจัยภายนอก) —"
                            : "— ยังไม่ระบุสังกัดภาควิชา —"}
                        </option>
                        {departments.map((dept) => (
                          <option key={dept.id} value={String(dept.id)}>
                            {dept.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-gray-700">
                        ตำแหน่งทางวิชาการ
                      </label>
                      <input
                        type="text"
                        list="researcher-academic-pos-list"
                        value={editForm.academic_position}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, academic_position: e.target.value }))
                        }
                        placeholder="เช่น ผู้ช่วยศาสตราจารย์, อาจารย์"
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-gray-700">
                        ประเภทบุคลากร
                      </label>
                      <input
                        type="text"
                        list="researcher-pos-type-list"
                        value={editForm.position_type}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, position_type: e.target.value }))
                        }
                        placeholder="เช่น สายวิชาการ, สายสนับสนุน"
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Manage Aliases Inline */}
                  <div className="rounded-lg border border-gray-200 bg-white p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-gray-700">
                      ชื่อเดิม / ตัวสะกดอื่น (Aliases) — ใช้ช่วยจับคู่ชื่ออัตโนมัติตอนนำเข้าไฟล์ Excel
                    </div>
                    {detailData.aliases && detailData.aliases.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {detailData.aliases.map((al) => (
                          <span
                            key={al.id ?? al.alias_name}
                            className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-[11px] text-gray-700"
                          >
                            <span>
                              {al.alias_name}
                              {al.alias_type === "former_surname"
                                ? " (นามสกุลเดิม)"
                                : al.alias_type === "spelling"
                                  ? " (สะกดอื่น)"
                                  : ""}
                            </span>
                            {al.id && (
                              <button
                                type="button"
                                disabled={aliasBusy}
                                onClick={() => void handleDeleteAlias(al.id)}
                                title="ลบชื่อเดิมนี้"
                                className="rounded-full p-0.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-gray-400">ยังไม่มีชื่อเดิมหรือตัวสะกดอื่นที่บันทึกไว้</p>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={newAliasName}
                        onChange={(e) => setNewAliasName(e.target.value)}
                        placeholder="เพิ่มชื่อเดิม หรือตัวสะกดอื่น..."
                        className="flex-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                      />
                      <select
                        value={newAliasType}
                        onChange={(e) =>
                          setNewAliasType(e.target.value as "former_surname" | "spelling")
                        }
                        className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-700"
                      >
                        <option value="former_surname">นามสกุลเดิม / ชื่อเดิม</option>
                        <option value="spelling">พิมพ์สะกดต่างกัน</option>
                      </select>
                      <button
                        type="button"
                        disabled={aliasBusy || !newAliasName.trim()}
                        onClick={() => void handleAddAlias()}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>เพิ่มชื่อเดิม</span>
                      </button>
                    </div>
                  </div>

                  {/* Form Footer Actions + Delete */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div>
                      {!confirmDelete ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>ลบรายชื่อนี้</span>
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs">
                          <span className="font-medium text-red-800">
                            ยืนยันลบรายชื่อนี้? (ผูกกับ {detailData.total_publications} บทความ,{" "}
                            {detailData.total_projects ?? 0} โครงการ)
                          </span>
                          <button
                            type="button"
                            disabled={deletingResearcher}
                            onClick={() => void handleDeleteResearcher()}
                            className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {deletingResearcher ? "กำลังลบ..." : "ยืนยันลบ"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="rounded border border-gray-300 bg-white px-2 py-1 text-[11px] text-gray-600 hover:bg-gray-50"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowEditBox(false);
                          setConfirmDelete(false);
                        }}
                        className="rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="submit"
                        disabled={savingEdit}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#5668CD] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3D4EB3] disabled:opacity-50 transition"
                      >
                        {savingEdit ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        <span>{savingEdit ? "กำลังบันทึก..." : "บันทึกการแก้ไข"}</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Expandable Merge Duplicate / Former Surname Panel */}
              {showMergeBox && detailData && (
                <div className="border-b border-[#D5DCFB] bg-[#F1F3FE]/50 px-6 py-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-gray-800">
                      ค้นหารายชื่อซ้ำหรือนามสกุลเดิม เพื่อรวมเข้ามาที่{" "}
                      <span className="text-[#5668CD]">{detailData.full_name_th}</span>
                    </div>
                    <select
                      value={mergeAliasType}
                      onChange={(e) =>
                        setMergeAliasType(e.target.value as "former_surname" | "spelling")
                      }
                      className="rounded border border-gray-300 bg-white px-2 py-1 text-[11px] text-gray-700"
                    >
                      <option value="former_surname">สาเหตุ: เปลี่ยนนามสกุล / ชื่อเดิม</option>
                      <option value="spelling">สาเหตุ: พิมพ์สะกดต่างกัน</option>
                    </select>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                    <input
                      type="text"
                      value={mergeSearch}
                      onChange={(e) => setMergeSearch(e.target.value)}
                      placeholder="พิมพ์ชื่อหรือนามสกุลเดิมที่ต้องการยุบรวม..."
                      className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                    />
                  </div>

                  {mergeNotice && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs ${
                        mergeNotice.type === "success"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-red-200 bg-red-50 text-red-700"
                      }`}
                    >
                      {mergeNotice.text}
                    </div>
                  )}

                  {mergeSearch.trim() && (
                    <div className="max-h-44 overflow-y-auto divide-y divide-gray-100 rounded-md border border-gray-200 bg-white">
                      {mergeCandidates.length === 0 ? (
                        <div className="px-3 py-3 text-center text-xs text-gray-400">
                          ไม่พบรายชื่อที่ตรงกัน
                        </div>
                      ) : (
                        mergeCandidates.map((cand) => (
                          <div
                            key={cand.id}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-gray-900 truncate">
                                {cand.prefix_title ? `${cand.prefix_title} ` : ""}
                                {cand.full_name_th || cand.full_name_en}
                              </div>
                              <div className="text-[11px] text-gray-500">
                                {cand.department_name || (cand.is_internal ? "ภายใน มจพ." : "ภายนอก")} •{" "}
                                {cand.publication_count} บทความ • {cand.project_count ?? 0} โครงการ
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={mergingId !== null}
                              onClick={() => void handleMergeIntoActive(cand)}
                              className="shrink-0 rounded bg-[#5668CD] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#3D4EB3] disabled:opacity-50"
                            >
                              {mergingId === cand.id ? "กำลังรวม..." : "รวมเข้าโปรไฟล์นี้"}
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="p-6">
                {inspectItem ? (
                  <div className="space-y-5">
                    {/* Sub-detail Top Navigation Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3">
                      <button
                        type="button"
                        onClick={() => setInspectItem(null)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>กลับไปหน้าโปรไฟล์นักวิจัย</span>
                      </button>

                      <Link
                        href={
                          inspectItem.kind === "project"
                            ? `/projects?projectId=${inspectItem.id}`
                            : `/records?pubId=${inspectItem.id}`
                        }
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#5668CD] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3D4EB3] transition"
                      >
                        <span>
                          {inspectItem.kind === "project"
                            ? "เปิดดูเต็มในหน้าทุนและโครงการวิจัย"
                            : "เปิดดูเต็มในหน้าผลงานตีพิมพ์"}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    {inspectItem.loading ? (
                      <div className="flex h-52 items-center justify-center gap-2 text-xs text-gray-500">
                        <Loader2 className="h-4 w-4 animate-spin text-[#5668CD]" />
                        <span>กำลังโหลดรายละเอียด...</span>
                      </div>
                    ) : inspectItem.error || !inspectItem.data ? (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-6 text-center text-xs text-red-700">
                        {inspectItem.error || "ไม่พบข้อมูลที่ต้องการ"}
                      </div>
                    ) : inspectItem.kind === "project" ? (
                      (() => {
                        const proj = inspectItem.data;
                        const fyBe = proj.fiscal_year
                          ? proj.fiscal_year < 2500
                            ? proj.fiscal_year + 543
                            : proj.fiscal_year
                          : null;
                        const budgetNum = proj.budget ? Number(proj.budget) : 0;
                        return (
                          <div className="space-y-4">
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {proj.project_code && (
                                  <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
                                    รหัส {proj.project_code}
                                  </span>
                                )}
                                {fyBe && (
                                  <span className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-gray-700">
                                    ปีงบประมาณ พ.ศ. {fyBe}
                                  </span>
                                )}
                                {proj.program_label && (
                                  <span className="rounded border border-[#D5DCFB] bg-[#F1F3FE] px-2 py-0.5 font-medium text-[#5668CD]">
                                    {proj.program_label}
                                  </span>
                                )}
                                {proj.status && (
                                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                                    {proj.status}
                                  </span>
                                )}
                              </div>

                              <h3 className="font-heading text-base font-bold text-gray-900 leading-snug">
                                {proj.title_th || proj.title_en}
                              </h3>
                              {proj.title_en && proj.title_en !== proj.title_th && (
                                <p className="text-xs text-gray-500">{proj.title_en}</p>
                              )}
                            </div>

                            {proj.deadline_alert_text && (
                              <div
                                className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                                  proj.is_overdue
                                    ? "border-red-200 bg-red-50 text-red-800"
                                    : "border-amber-200 bg-amber-50 text-amber-900"
                                }`}
                              >
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                <span>{proj.deadline_alert_text}</span>
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 space-y-1">
                                <div className="text-[11px] text-gray-500 flex items-center gap-1">
                                  <Coins className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>งบประมาณที่ได้รับ</span>
                                </div>
                                <div className="font-heading text-base font-bold text-emerald-800 tabular-nums">
                                  {budgetNum > 0
                                    ? `${Math.round(budgetNum).toLocaleString("th-TH")} บาท`
                                    : "ไม่ระบุ"}
                                </div>
                              </div>

                              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 space-y-1">
                                <div className="text-[11px] text-gray-500 flex items-center gap-1">
                                  <Calendar className="h-3.5 w-3.5 text-amber-600" />
                                  <span>ระยะเวลาสัญญา</span>
                                </div>
                                <div className="font-semibold text-gray-800">
                                  {proj.contract_start_date_th || "-"} ถึง{" "}
                                  {proj.extended_end_date_th || proj.contract_end_date_th || "-"}
                                </div>
                              </div>

                              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 space-y-1">
                                <div className="text-[11px] text-gray-500">แหล่งทุน / ประเภททุน</div>
                                <div className="font-semibold text-gray-800">
                                  {proj.funding_source_name || proj.program_name_th || "-"}
                                </div>
                              </div>

                              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 space-y-1">
                                <div className="text-[11px] text-gray-500">หน่วยงาน / ภาควิชา</div>
                                <div className="font-semibold text-gray-800">
                                  {proj.department_name || "คณะวิทยาศาสตร์ประยุกต์ มจพ."}
                                </div>
                              </div>
                            </div>

                            {proj.researchers && proj.researchers.length > 0 && (
                              <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-2">
                                <div className="text-xs font-semibold text-gray-700">
                                  คณะผู้วิจัย ({proj.researchers.length} ท่าน)
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {proj.researchers.map((r) => (
                                    <span
                                      key={r.researcher_id}
                                      className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-800"
                                    >
                                      <span>
                                        {r.prefix_title ? `${r.prefix_title} ` : ""}
                                        {r.full_name_th || r.full_name_en}
                                      </span>
                                      {r.role && (
                                        <span className="text-[10px] text-gray-400">({r.role})</span>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {proj.installments && proj.installments.length > 0 && (
                              <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-2">
                                <div className="text-xs font-semibold text-gray-700">
                                  การเบิกจ่ายงบประมาณรายงวด
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {proj.installments.map((inst) => (
                                    <span
                                      key={inst.label}
                                      className="rounded border border-emerald-200 bg-emerald-50/60 px-2.5 py-1 text-xs text-emerald-900"
                                    >
                                      <strong>{inst.label}:</strong> {inst.value}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {(proj.publication_output || proj.utilization || proj.remarks) && (
                              <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-4 space-y-2 text-xs text-gray-700">
                                {proj.publication_output && (
                                  <div>
                                    <span className="font-semibold text-gray-900">การเผยแพร่/ตีพิมพ์: </span>
                                    <span>{proj.publication_output}</span>
                                  </div>
                                )}
                                {proj.utilization && (
                                  <div>
                                    <span className="font-semibold text-gray-900">การนำไปใช้ประโยชน์: </span>
                                    <span>{proj.utilization}</span>
                                  </div>
                                )}
                                {proj.remarks && (
                                  <div>
                                    <span className="font-semibold text-gray-900">หมายเหตุ: </span>
                                    <span>{proj.remarks}</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      (() => {
                        const pub = inspectItem.data;
                        return (
                          <div className="space-y-4">
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span
                                  className={`rounded border px-2 py-0.5 font-semibold ${getQuartileBadge(
                                    pub.quartile
                                  )}`}
                                >
                                  {pub.quartile || "Unranked"}
                                  {pub.percentile ? ` • Percentile ${pub.percentile}%` : ""}
                                </span>
                                {pub.publication_type && (
                                  <span className="rounded bg-gray-100 px-2 py-0.5 font-medium text-gray-700">
                                    {pub.publication_type}
                                  </span>
                                )}
                                {pub.database_source && (
                                  <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
                                    {pub.database_source}
                                  </span>
                                )}
                                {pub.publication_year && (
                                  <span className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-gray-700">
                                    ปี {pub.publication_year} (พ.ศ. {pub.publication_year + 543})
                                  </span>
                                )}
                              </div>

                              <h3 className="font-heading text-base font-bold text-gray-900 leading-snug">
                                {pub.title_en || pub.title_th}
                              </h3>
                              {pub.title_th && pub.title_th !== pub.title_en && (
                                <p className="text-xs text-gray-500">{pub.title_th}</p>
                              )}
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 space-y-1">
                                <div className="text-[11px] text-gray-500">วารสาร / งานประชุมวิชาการ</div>
                                <div className="font-semibold text-gray-900">
                                  {pub.journal_name || pub.conference_name || "-"}
                                </div>
                                <div className="text-[11px] text-gray-500">
                                  {[
                                    pub.issn ? `ISSN: ${pub.issn}` : null,
                                    pub.volume ? `Vol. ${pub.volume}` : null,
                                    pub.issue_number ? `No. ${pub.issue_number}` : null,
                                    pub.page_range ? `pp. ${pub.page_range}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" • ") || "—"}
                                </div>
                              </div>

                              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 space-y-1">
                                <div className="text-[11px] text-gray-500">ข้อมูลอ้างอิง & วันที่</div>
                                <div className="font-semibold text-gray-800">
                                  ตีพิมพ์: {pub.published_date || "-"}
                                </div>
                                {pub.scopus_id && (
                                  <div className="text-[11px] text-gray-500">Scopus ID: {pub.scopus_id}</div>
                                )}
                              </div>
                            </div>

                            {pub.authors && pub.authors.length > 0 && (
                              <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-2">
                                <div className="text-xs font-semibold text-gray-700">
                                  คณะผู้แต่ง ({pub.authors.length} ท่าน)
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {pub.authors.map((a, idx) => (
                                    <span
                                      key={`${a.researcher_id}-${idx}`}
                                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${
                                        a.is_internal !== false
                                          ? "border-[#D5DCFB] bg-[#F1F3FE]/80 text-[#3D4EB3]"
                                          : "border-sky-200 bg-sky-50/70 text-sky-900"
                                      }`}
                                    >
                                      <span>
                                        {a.prefix_title ? `${a.prefix_title} ` : ""}
                                        {a.full_name_th || a.full_name_en}
                                      </span>
                                      {a.author_role && (
                                        <span className="text-[10px] opacity-75">({a.author_role})</span>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {((pub.departments && pub.departments.length > 0) ||
                              (pub.sdgs && pub.sdgs.length > 0)) && (
                              <div className="flex flex-wrap gap-1.5 text-[11px]">
                                {pub.departments?.map((d) => (
                                  <span
                                    key={d.name}
                                    className="rounded border border-[#D5DCFB] bg-[#F1F3FE] px-2.5 py-0.5 font-medium text-[#5668CD]"
                                  >
                                    {d.name}
                                  </span>
                                ))}
                                {pub.sdgs?.map((s) => (
                                  <span
                                    key={s.code}
                                    className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-800"
                                  >
                                    {s.code}
                                  </span>
                                ))}
                              </div>
                            )}

                            {pub.related_project && (
                              <div className="rounded-lg border border-amber-200/80 bg-amber-50/40 p-3.5 text-xs space-y-1">
                                <div className="text-[11px] font-semibold text-amber-800">
                                  โครงการวิจัยที่เกี่ยวข้อง
                                </div>
                                <div className="text-gray-800">{pub.related_project}</div>
                                {pub.linked_project && (
                                  <button
                                    type="button"
                                    onClick={() => void openProjectInspect(pub.linked_project!.id)}
                                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#5668CD] hover:underline"
                                  >
                                    <span>เปิดดูรายละเอียดโครงการนี้</span>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}

                            {(pub.doi || pub.external_url) && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {pub.doi && (
                                  <a
                                    href={
                                      pub.doi.startsWith("http")
                                        ? pub.doi
                                        : `https://doi.org/${pub.doi}`
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-md border border-[#D5DCFB] bg-[#F1F3FE] px-3 py-1.5 text-xs font-semibold text-[#5668CD] hover:bg-[#E6EAFE] transition"
                                  >
                                    <span>เปิดบทความผ่าน DOI: {pub.doi}</span>
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                                {pub.external_url && (
                                  <a
                                    href={pub.external_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                                  >
                                    <span>เปิดลิงก์ต้นฉบับ</span>
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                ) : detailLoading ? (
                  <div className="flex h-48 items-center justify-center text-xs text-gray-500">
                    กำลังโหลดข้อมูลนักวิจัย...
                  </div>
                ) : detailData ? (
                  <div className="space-y-6">
                    {/* Summary Counts */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                      <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-center">
                        <div className="text-xs text-gray-500">บทความตีพิมพ์</div>
                        <div className="mt-1 font-heading text-xl font-bold text-gray-900 tabular-nums">
                          {detailData.total_publications}
                        </div>
                      </div>
                      <div className="rounded-md border border-amber-200 bg-amber-50/70 p-3 text-center">
                        <div className="text-xs font-semibold text-amber-800">โครงการทุนวิจัย</div>
                        <div className="mt-1 font-heading text-xl font-bold text-amber-900 tabular-nums">
                          {detailData.total_projects ?? detailData.projects?.length ?? 0}
                        </div>
                      </div>
                      <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3 text-center">
                        <div className="text-xs font-semibold text-emerald-700">Quartile 1</div>
                        <div className="mt-1 font-heading text-xl font-bold text-emerald-800 tabular-nums">
                          {detailData.quartile_counts?.["Q1"] || 0}
                        </div>
                      </div>
                      <div className="rounded-md border border-[#D5DCFB] bg-[#F1F3FE]/70 p-3 text-center">
                        <div className="text-xs font-semibold text-[#5668CD]">Quartile 2</div>
                        <div className="mt-1 font-heading text-xl font-bold text-[#3D4EB3] tabular-nums">
                          {detailData.quartile_counts?.["Q2"] || 0}
                        </div>
                      </div>
                      <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3 text-center">
                        <div className="text-xs font-semibold text-amber-700">Quartile 3</div>
                        <div className="mt-1 font-heading text-xl font-bold text-amber-800 tabular-nums">
                          {detailData.quartile_counts?.["Q3"] || 0}
                        </div>
                      </div>
                      <div className="rounded-md border border-red-200 bg-red-50/60 p-3 text-center">
                        <div className="text-xs font-semibold text-red-700">Quartile 4</div>
                        <div className="mt-1 font-heading text-xl font-bold text-red-800 tabular-nums">
                          {detailData.quartile_counts?.["Q4"] || 0}
                        </div>
                      </div>
                    </div>

                    {/* Research Projects List (when available) */}
                    {(detailData.projects?.length ?? 0) > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                          <FolderKanban className="h-3.5 w-3.5 text-amber-600" />
                          <span>โครงการทุนวิจัยที่รับผิดชอบ ({detailData.projects!.length} โครงการ)</span>
                        </h3>
                        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                          {detailData.projects!.map((proj) => {
                            const fyBe = proj.fiscal_year
                              ? proj.fiscal_year < 2500
                                ? proj.fiscal_year + 543
                                : proj.fiscal_year
                              : null;
                            return (
                              <button
                                key={proj.id}
                                type="button"
                                onClick={() => void openProjectInspect(proj.id)}
                                className="group w-full text-left rounded-md border border-amber-200/80 bg-amber-50/35 p-3.5 space-y-1.5 transition hover:border-amber-400 hover:bg-amber-50/80 hover:shadow-2xs cursor-pointer"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    {proj.project_code && (
                                      <span className="rounded bg-white border border-amber-200 px-2 py-0.5 font-semibold text-amber-900">
                                        รหัส {proj.project_code}
                                      </span>
                                    )}
                                    {fyBe && (
                                      <span className="rounded bg-white border border-gray-200 px-2 py-0.5 text-gray-700">
                                        ปีงบ {fyBe}
                                      </span>
                                    )}
                                    {proj.funding_source_name && (
                                      <span className="rounded bg-white border border-gray-200 px-2 py-0.5 text-gray-700">
                                        {proj.funding_source_name}
                                      </span>
                                    )}
                                    {proj.budget && proj.budget > 0 && (
                                      <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-800 tabular-nums">
                                        {Math.round(proj.budget).toLocaleString("th-TH")} บาท
                                      </span>
                                    )}
                                    {proj.status && (
                                      <span className="rounded bg-gray-100 px-2 py-0.5 text-gray-600">
                                        {proj.status}
                                      </span>
                                    )}
                                  </div>
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-800 opacity-75 group-hover:opacity-100 shrink-0">
                                    <span>ดูรายละเอียด</span>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </span>
                                </div>
                                <h4 className="text-sm font-semibold text-gray-900 group-hover:text-[#5668CD] leading-snug transition">
                                  {proj.title_th || proj.title_en}
                                </h4>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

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
                              role="button"
                              tabIndex={0}
                              onClick={() => void openPublicationInspect(p.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  void openPublicationInspect(p.id);
                                }
                              }}
                              className="group rounded-md border border-gray-200 bg-gray-50/60 p-4 space-y-1.5 transition hover:border-[#AEB9F2] hover:bg-[#F1F3FE]/45 hover:shadow-2xs cursor-pointer"
                            >
                              <div className="flex items-start justify-between gap-2">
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
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-gray-500 group-hover:text-[#5668CD] shrink-0">
                                  <span>ดูรายละเอียด</span>
                                  <ChevronRight className="h-3.5 w-3.5" />
                                </span>
                              </div>

                              <h4 className="text-sm font-semibold text-gray-900 group-hover:text-[#5668CD] leading-snug transition">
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
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[#5668CD] hover:underline"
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

        {/* Create New Researcher Modal */}
        {showCreateModal && (
          <div
            onClick={() => setShowCreateModal(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4"
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreateResearcher}
              className="w-full max-w-2xl rounded-lg border border-gray-200 bg-white shadow-xl overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F1F3FE] border border-[#D5DCFB] text-[#5668CD]">
                    <UserPlus className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-heading text-base font-bold text-gray-900">
                      เพิ่มข้อมูลคณาจารย์ / นักวิจัยใหม่
                    </h2>
                    <p className="text-xs text-gray-500">
                      เพิ่มรายชื่อเข้าสู่ทำเนียบคณาจารย์และนักวิจัยของระบบ
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {createError && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {createError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-gray-700">สถานะสังกัด</label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        {
                          value: "CURRENT_STAFF",
                          label: "บุคลากรคณะวิทย์ปัจจุบัน",
                          activeClass: "border-emerald-600 bg-emerald-50 text-emerald-900",
                        },
                        {
                          value: "INTERNAL",
                          label: "อดีตบุคลากร / ภายใน มจพ.",
                          activeClass: "border-[#5668CD] bg-[#F1F3FE] text-[#3D4EB3]",
                        },
                        {
                          value: "EXTERNAL",
                          label: "นักวิจัยภายนอก / นานาชาติ",
                          activeClass: "border-sky-600 bg-sky-50 text-sky-900",
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setCreateForm((prev) => ({
                            ...prev,
                            affiliation_status: opt.value,
                            department_id: opt.value === "EXTERNAL" ? "" : prev.department_id,
                          }))
                        }
                        className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                          createForm.affiliation_status === opt.value
                            ? opt.activeClass
                            : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3 space-y-1">
                    <label className="block text-xs font-semibold text-gray-700">คำนำหน้า</label>
                    <input
                      type="text"
                      list="researcher-prefix-list"
                      value={createForm.prefix_title}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, prefix_title: e.target.value }))
                      }
                      placeholder="เช่น ผศ.ดร."
                      className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-5 space-y-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      ชื่อ-นามสกุล (ภาษาไทย)
                    </label>
                    <input
                      type="text"
                      value={createForm.full_name_th}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, full_name_th: e.target.value }))
                      }
                      placeholder="เช่น สมชาย ใจดี"
                      className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4 space-y-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      ชื่อ-นามสกุล (ภาษาอังกฤษ)
                    </label>
                    <input
                      type="text"
                      value={createForm.full_name_en}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, full_name_en: e.target.value }))
                      }
                      placeholder="เช่น Somchai Jaidee"
                      className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      ภาควิชา / หน่วยงาน
                    </label>
                    <select
                      value={createForm.department_id}
                      disabled={createForm.affiliation_status === "EXTERNAL"}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, department_id: e.target.value }))
                      }
                      className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none disabled:bg-gray-100 disabled:text-gray-400"
                    >
                      <option value="">
                        {createForm.affiliation_status === "EXTERNAL"
                          ? "— ไม่ระบุ (นักวิจัยภายนอก) —"
                          : "— ยังไม่ระบุสังกัดภาควิชา —"}
                      </option>
                      {departments.map((dept) => (
                        <option key={dept.id} value={String(dept.id)}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      ตำแหน่งทางวิชาการ
                    </label>
                    <input
                      type="text"
                      list="researcher-academic-pos-list"
                      value={createForm.academic_position}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, academic_position: e.target.value }))
                      }
                      placeholder="เช่น ผู้ช่วยศาสตราจารย์"
                      className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      ประเภทบุคลากร
                    </label>
                    <input
                      type="text"
                      list="researcher-pos-type-list"
                      value={createForm.position_type}
                      onChange={(e) =>
                        setCreateForm((prev) => ({ ...prev, position_type: e.target.value }))
                      }
                      placeholder="เช่น สายวิชาการ"
                      className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#5668CD] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-gray-200 bg-gray-50 px-6 py-3.5">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#5668CD] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3D4EB3] disabled:opacity-50"
                >
                  {creating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" />
                  )}
                  <span>{creating ? "กำลังบันทึก..." : "เพิ่มรายชื่อ"}</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Shared Datalists for Prefix & Positions */}
        <datalist id="researcher-prefix-list">
          {PREFIX_SUGGESTIONS.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
        <datalist id="researcher-academic-pos-list">
          {ACADEMIC_POSITION_SUGGESTIONS.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
        <datalist id="researcher-pos-type-list">
          {POSITION_TYPE_SUGGESTIONS.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      </div>
    </main>
  );
}
