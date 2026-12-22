"use client";

import { ChangeEvent, DragEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Coins,
  CopyCheck,
  Download,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe2,
  Layers,
  RefreshCw,
  Sparkles,
  UploadCloud,
  Users,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

type IngestionStats = {
  rows?: number;
  accepted?: number;
  skipped_rows?: number;
  projects?: number;
  skipped_projects?: number;
  total_budget?: number;
  publications?: number;
  inserted_publications?: number;
  skipped_publications?: number;
  journals?: number;
  inserted_journals?: number;
  sdgs?: number;
  inserted_sdgs?: number;
  researchers?: number;
  new_researchers?: number;
  inserted_researchers?: number;
  publishers?: number;
  skipped_publishers?: number;
  research_units?: number;
  skipped_units?: number;
  sheets?: string[];
};

type UploadResultItem = {
  id: string;
  fileName: string;
  success: boolean;
  message: string;
  error?: string;
  dataset_type?: string;
  dataset_label_th?: string;
  category?: string;
  route?: string;
  route_label?: string;
  sheets?: string[];
  stats?: IngestionStats;
  count?: number;
};

type MetricCard = {
  label: string;
  value: string;
  sublabel?: string;
  icon: typeof BookOpen;
  iconColor: string;
};

const AUTO_DETECT_TYPES = [
  {
    key: "internal_grant",
    title: "ทุนวิจัยภายใน มจพ. / ทุนคณะฯ",
    desc: "FF, New, Know, Basic, PhD, PostDoc, ทุนคณะวิทย์ฯ",
    icon: FolderKanban,
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    iconColor: "text-amber-600",
  },
  {
    key: "external_grant",
    title: "ทุนวิจัยภายนอก",
    desc: "หน่วยงานภาครัฐ บริษัทเอกชน ภาคอุตสาหกรรม",
    icon: Building2,
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    iconColor: "text-indigo-600",
  },
  {
    key: "journal_publication",
    title: "บทความวารสาร (Journal)",
    desc: "Scopus / WoS, Quartile, Percentile, DOI, SDG",
    icon: BookOpen,
    badgeClass: "bg-[#F1F3FE] text-[#5668CD] border-[#D5DCFB]",
    iconColor: "text-[#5668CD]",
  },
  {
    key: "conference_publication",
    title: "บทความประชุมวิชาการ (Proceeding)",
    desc: "Conference Paper, Book Chapter, งานประชุม",
    icon: FileText,
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    iconColor: "text-sky-600",
  },
  {
    key: "researcher",
    title: "รายชื่อบุคลากรและนักวิจัย",
    desc: "ชื่อ-นามสกุล สังกัดภาควิชา (8 หน่วยงาน)",
    icon: Users,
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    iconColor: "text-emerald-600",
  },
  {
    key: "publisher",
    title: "สำนักพิมพ์ & หน่วยวิจัย",
    desc: "Publisher ใน/นอกประเทศ และตารางส่งงานแผน",
    icon: Globe2,
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    iconColor: "text-slate-600",
  },
];

function formatBudgetCompact(amount?: number): { main: string; sub?: string } {
  const val = Number(amount || 0);
  if (val <= 0) return { main: "0 บ." };
  if (val >= 1_000_000) {
    return {
      main: `${(val / 1_000_000).toFixed(2)} ลบ.`,
      sub: `${Math.round(val).toLocaleString("th-TH")} บาท`,
    };
  }
  return { main: `${Math.round(val).toLocaleString("th-TH")} บ.` };
}

function getTypeStyle(datasetType?: string) {
  switch (datasetType) {
    case "internal_grant":
      return {
        label: "ทุนวิจัยภายใน มจพ. / ทุนคณะฯ",
        badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
        accentBorder: "border-amber-200/90",
        iconBg: "bg-amber-50 text-amber-700 border-amber-200",
        icon: FolderKanban,
        defaultRoute: "/projects",
        defaultRouteLabel: "ไปที่ทะเบียนทุนและโครงการวิจัย",
      };
    case "external_grant":
      return {
        label: "ทุนวิจัยภายนอก",
        badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
        accentBorder: "border-indigo-200/90",
        iconBg: "bg-indigo-50 text-indigo-700 border-indigo-200",
        icon: Building2,
        defaultRoute: "/projects",
        defaultRouteLabel: "ไปที่ทะเบียนทุนและโครงการวิจัย",
      };
    case "conference_publication":
      return {
        label: "บทความประชุมวิชาการ (Proceeding)",
        badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
        accentBorder: "border-sky-200/90",
        iconBg: "bg-sky-50 text-sky-700 border-sky-200",
        icon: FileText,
        defaultRoute: "/records",
        defaultRouteLabel: "ไปที่ทะเบียนผลงานตีพิมพ์",
      };
    case "journal_publication":
      return {
        label: "บทความวารสาร (Journal)",
        badgeClass: "bg-[#F1F3FE] text-[#5668CD] border-[#D5DCFB]",
        accentBorder: "border-[#D5DCFB]",
        iconBg: "bg-[#F1F3FE] text-[#5668CD] border-[#D5DCFB]",
        icon: BookOpen,
        defaultRoute: "/records",
        defaultRouteLabel: "ไปที่ทะเบียนผลงานตีพิมพ์",
      };
    case "researcher":
      return {
        label: "รายชื่อบุคลากรและนักวิจัย",
        badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
        accentBorder: "border-emerald-200/90",
        iconBg: "bg-emerald-50 text-emerald-700 border-emerald-200",
        icon: Users,
        defaultRoute: "/researchers",
        defaultRouteLabel: "ไปที่ทำเนียบคณาจารย์และนักวิจัย",
      };
    case "publisher":
      return {
        label: "รายชื่อสำนักพิมพ์ (ใน/นอกประเทศ)",
        badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
        accentBorder: "border-slate-200",
        iconBg: "bg-slate-100 text-slate-700 border-slate-200",
        icon: Globe2,
        defaultRoute: "/dashboard",
        defaultRouteLabel: "ไปที่แดชบอร์ดภาพรวม",
      };
    case "research_unit":
      return {
        label: "ข้อมูลหน่วยวิจัย / ตารางส่งงานแผน",
        badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
        accentBorder: "border-teal-200/90",
        iconBg: "bg-teal-50 text-teal-700 border-teal-200",
        icon: Layers,
        defaultRoute: "/dashboard",
        defaultRouteLabel: "ไปที่แดชบอร์ดภาพรวม",
      };
    default:
      return {
        label: "ชุดข้อมูลงานวิจัย",
        badgeClass: "bg-gray-100 text-gray-700 border-gray-200",
        accentBorder: "border-gray-200",
        iconBg: "bg-gray-100 text-gray-700 border-gray-200",
        icon: FileSpreadsheet,
        defaultRoute: "/dashboard",
        defaultRouteLabel: "ไปที่แดชบอร์ดภาพรวม",
      };
  }
}

function buildMetricCards(item: UploadResultItem): MetricCard[] {
  const s = item.stats || {};
  const dtype = item.dataset_type;

  if (dtype === "internal_grant" || dtype === "external_grant") {
    const budget = formatBudgetCompact(s.total_budget);
    return [
      {
        label: "โครงการที่เพิ่มใหม่",
        value: (s.projects ?? 0).toLocaleString("th-TH"),
        sublabel: "รายการในฐานข้อมูล",
        icon: FolderKanban,
        iconColor: "text-amber-600",
      },
      {
        label: "แถวที่ประมวลผล",
        value: (s.rows ?? 0).toLocaleString("th-TH"),
        sublabel: item.sheets?.length ? `จาก ${item.sheets.length} ชีต` : undefined,
        icon: FileSpreadsheet,
        iconColor: "text-gray-600",
      },
      {
        label: "ข้ามรายการซ้ำ",
        value: (s.skipped_projects ?? 0).toLocaleString("th-TH"),
        sublabel: "มีอยู่ในระบบแล้ว",
        icon: CopyCheck,
        iconColor: "text-slate-500",
      },
      {
        label: "งบประมาณรวมที่นำเข้า",
        value: budget.main,
        sublabel: budget.sub ?? (s.new_researchers ? `นักวิจัยใหม่ +${s.new_researchers}` : undefined),
        icon: Coins,
        iconColor: "text-[#15803D]",
      },
    ];
  }

  if (dtype === "journal_publication" || dtype === "conference_publication") {
    const insertedPubs = s.publications ?? s.inserted_publications ?? 0;
    const skippedPubs = s.skipped_publications ?? 0;
    const newJournals = s.journals ?? s.inserted_journals ?? 0;
    const newResearchers = s.new_researchers ?? s.inserted_researchers ?? 0;
    const newSdgs = s.sdgs ?? s.inserted_sdgs ?? 0;
    return [
      {
        label: dtype === "conference_publication" ? "บทความประชุมวิชาการใหม่" : "บทความวารสารใหม่",
        value: insertedPubs.toLocaleString("th-TH"),
        sublabel: s.rows ? `จาก ${s.rows.toLocaleString("th-TH")} แถว` : undefined,
        icon: dtype === "conference_publication" ? FileText : BookOpen,
        iconColor: dtype === "conference_publication" ? "text-sky-600" : "text-[#5668CD]",
      },
      {
        label: "ข้ามรายการซ้ำ",
        value: skippedPubs.toLocaleString("th-TH"),
        sublabel: "DOI / ชื่อเรื่องซ้ำ",
        icon: CopyCheck,
        iconColor: "text-slate-500",
      },
      {
        label: "วารสาร / แหล่งตีพิมพ์ใหม่",
        value: newJournals.toLocaleString("th-TH"),
        sublabel: newSdgs > 0 ? `เชื่อมแท็ก SDG +${newSdgs}` : undefined,
        icon: Building2,
        iconColor: "text-gray-600",
      },
      {
        label: "นักวิจัยใหม่",
        value: newResearchers.toLocaleString("th-TH"),
        sublabel: "เพิ่มในทำเนียบอัตโนมัติ",
        icon: Users,
        iconColor: "text-[#49AD9B]",
      },
    ];
  }

  if (dtype === "researcher") {
    const totalProcessed = s.researchers ?? 0;
    const newlyAdded = s.new_researchers ?? 0;
    const updatedExisting = Math.max(0, totalProcessed - newlyAdded);
    return [
      {
        label: "บุคลากรที่เพิ่มใหม่",
        value: newlyAdded.toLocaleString("th-TH"),
        icon: Users,
        iconColor: "text-emerald-600",
      },
      {
        label: "อัปเดตข้อมูลเดิม",
        value: updatedExisting.toLocaleString("th-TH"),
        icon: CopyCheck,
        iconColor: "text-amber-600",
      },
      {
        label: "รายชื่อที่ประมวลผล",
        value: totalProcessed.toLocaleString("th-TH"),
        icon: CheckCircle2,
        iconColor: "text-gray-700",
      },
      {
        label: "แถวทั้งหมดในไฟล์",
        value: (s.rows ?? 0).toLocaleString("th-TH"),
        icon: FileSpreadsheet,
        iconColor: "text-gray-500",
      },
    ];
  }

  if (dtype === "publisher") {
    return [
      {
        label: "สำนักพิมพ์ที่เพิ่มใหม่",
        value: (s.publishers ?? 0).toLocaleString("th-TH"),
        icon: Globe2,
        iconColor: "text-indigo-600",
      },
      {
        label: "ข้ามรายการซ้ำ",
        value: (s.skipped_publishers ?? 0).toLocaleString("th-TH"),
        icon: CopyCheck,
        iconColor: "text-slate-500",
      },
      {
        label: "แถวที่ประมวลผล",
        value: (s.rows ?? 0).toLocaleString("th-TH"),
        icon: FileSpreadsheet,
        iconColor: "text-gray-600",
      },
      {
        label: "ชีตที่นำเข้า",
        value: (item.sheets?.length ?? 0).toLocaleString("th-TH"),
        icon: Layers,
        iconColor: "text-[#15803D]",
      },
    ];
  }

  // research_unit or generic fallback
  return [
    {
      label: "รายการที่เพิ่มใหม่",
      value: (s.research_units ?? item.count ?? 0).toLocaleString("th-TH"),
      icon: Layers,
      iconColor: "text-teal-600",
    },
    {
      label: "ข้ามรายการซ้ำ",
      value: (s.skipped_units ?? s.skipped_rows ?? 0).toLocaleString("th-TH"),
      icon: CopyCheck,
      iconColor: "text-slate-500",
    },
    {
      label: "แถวที่ประมวลผล",
      value: (s.rows ?? 0).toLocaleString("th-TH"),
      icon: FileSpreadsheet,
      iconColor: "text-gray-600",
    },
    {
      label: "ชีตที่นำเข้า",
      value: (item.sheets?.length ?? 0).toLocaleString("th-TH"),
      icon: BookOpen,
      iconColor: "text-gray-600",
    },
  ];
}

type WebkitEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitEntry[]) => void, err?: (e: unknown) => void) => void;
  };
};

async function readEntryFiles(entry: WebkitEntry): Promise<File[]> {
  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (f) => resolve([f]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const collected: File[] = [];
    const readBatch = (): Promise<WebkitEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([])
        );
      });
    while (true) {
      const batch = await readBatch();
      if (!batch.length) break;
      for (const child of batch) {
        const nested = await readEntryFiles(child);
        collected.push(...nested);
      }
    }
    return collected;
  }
  return [];
}

async function extractFilesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const items = dt.items ? Array.from(dt.items) : [];
  if (items.length > 0) {
    const entries: WebkitEntry[] = [];
    for (const item of items) {
      const withEntry = item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null };
      if (typeof withEntry.webkitGetAsEntry === "function") {
        const entry = withEntry.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }
    if (entries.length > 0) {
      const nestedLists = await Promise.all(entries.map((entry) => readEntryFiles(entry)));
      const flat = nestedLists.flat();
      if (flat.length > 0) return flat;
    }

    const fromItems = items
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);
    if (fromItems.length > 0) return fromItems;
  }

  return dt.files ? Array.from(dt.files) : [];
}

export default function UploadPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<UploadResultItem[]>([]);

  const uploadFiles = useCallback(async (fileList: File[]) => {
    const excelFiles = fileList.filter(
      (f) => /\.(xlsx|xls)$/i.test(f.name) && !f.name.startsWith("~$")
    );
    if (excelFiles.length === 0) {
      setErrorMsg(
        fileList.length === 0
          ? "ไม่พบไฟล์จากการลากวาง — กรุณาลากไฟล์จาก Windows File Explorer หรือคลิกปุ่มเลือกไฟล์ด้านล่าง (การลากจากแถบข้างของโปรแกรมโค้ดบางตัวอาจไม่ส่งไฟล์เข้าเบราว์เซอร์)"
          : "กรุณาเลือกไฟล์ Excel นามสกุล .xlsx หรือ .xls เท่านั้น"
      );
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setResults([]);

    const batchResults: UploadResultItem[] = [];

    for (let i = 0; i < excelFiles.length; i++) {
      const file = excelFiles[i];
      setProgressText(
        excelFiles.length > 1
          ? `กำลังวิเคราะห์และนำเข้าไฟล์ ${i + 1} / ${excelFiles.length}: ${file.name}`
          : `กำลังวิเคราะห์โครงสร้างไฟล์และแยกประเภทอัตโนมัติ: ${file.name}`
      );

      const formData = new FormData();
      formData.append("file", file);

      try {
        const response = await fetch(apiUrl("/api/upload"), {
          method: "POST",
          body: formData,
        });
        const data = await response.json();

        if (!response.ok || !data.success) {
          batchResults.push({
            id: `${Date.now()}-${i}`,
            fileName: file.name,
            success: false,
            message: "",
            error: data.error || data.message || "การนำเข้าไฟล์ล้มเหลว",
          });
        } else {
          batchResults.push({
            id: `${Date.now()}-${i}`,
            fileName: data.original_filename || file.name,
            success: true,
            message: data.message || "นำเข้าข้อมูลสำเร็จ",
            dataset_type: data.dataset_type,
            dataset_label_th: data.dataset_label_th,
            category: data.category,
            route: data.route,
            route_label: data.route_label,
            sheets: Array.isArray(data.sheets) ? data.sheets : [],
            stats: data.stats,
            count: data.count,
          });
        }
      } catch (err) {
        batchResults.push({
          id: `${Date.now()}-${i}`,
          fileName: file.name,
          success: false,
          message: "",
          error:
            err instanceof Error
              ? err.message
              : "ไม่สามารถเชื่อมต่อ Backend API เพื่อประมวลผลไฟล์ได้",
        });
      }
    }

    setResults(batchResults);
    setProgressText("");
    setLoading(false);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }, []);

  // Full-window drag-and-drop so dropping anywhere on the page works cleanly and never opens the file in browser
  useEffect(() => {
    const onWindowDragEnter = (e: globalThis.DragEvent) => {
      e.preventDefault();
      if (loading) return;
      dragCounterRef.current += 1;
      setDragging(true);
    };
    const onWindowDragOver = (e: globalThis.DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = loading ? "none" : "copy";
      }
    };
    const onWindowDragLeave = (e: globalThis.DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setDragging(false);
      }
    };
    const onWindowDrop = (e: globalThis.DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setDragging(false);
      if (loading || !e.dataTransfer) return;
      void extractFilesFromDataTransfer(e.dataTransfer).then((files) => {
        void uploadFiles(files);
      });
    };

    window.addEventListener("dragenter", onWindowDragEnter);
    window.addEventListener("dragover", onWindowDragOver);
    window.addEventListener("dragleave", onWindowDragLeave);
    window.addEventListener("drop", onWindowDrop);
    return () => {
      window.removeEventListener("dragenter", onWindowDragEnter);
      window.removeEventListener("dragover", onWindowDragOver);
      window.removeEventListener("dragleave", onWindowDragLeave);
      window.removeEventListener("drop", onWindowDrop);
    };
  }, [loading, uploadFiles]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      void uploadFiles(files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setDragging(false);
    if (loading || !e.dataTransfer) return;
    void extractFilesFromDataTransfer(e.dataTransfer).then((files) => {
      void uploadFiles(files);
    });
  };

  const successCount = results.filter((r) => r.success).length;
  const failCount = results.length - successCount;

  return (
    <main className="relative flex-1 bg-transparent text-gray-900">
      {/* Full-page drag overlay so user sees immediate drop target anywhere on /upload */}
      {dragging && !loading && (
        <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-[#3D4EB3]/12 backdrop-blur-[2px]">
          <div className="rounded-2xl border-2 border-dashed border-[#5668CD] bg-white/95 px-10 py-8 text-center shadow-2xl">
            <UploadCloud className="mx-auto h-10 w-10 text-[#5668CD]" />
            <p className="mt-3 font-heading text-lg font-bold text-gray-900">
              วางไฟล์หรือโฟลเดอร์ Excel ที่นี่ได้เลย
            </p>
            <p className="mt-1 text-xs text-gray-500">
              ระบบจะแยกประเภทและนำเข้าทุกไฟล์ (.xlsx, .xls) ให้อัตโนมัติ
            </p>
          </div>
        </div>
      )}

      {/* Hidden shared multi-file input */}
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Unified Institutional Page Header */}
        <div className="page-header-institutional rounded-2xl p-5 sm:p-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="section-accent-bar">
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#5668CD]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="text-gray-800 font-medium">นำเข้าข้อมูล Excel</span>
            </nav>
            <h1 className="font-heading text-2xl font-bold text-gray-900">
              นำเข้าข้อมูลวิจัยและทุนจากไฟล์ Excel
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              จุดอัปโหลดเดียวครบทุกประเภท — ระบบวิเคราะห์โครงสร้างคอลัมน์และแยกประเภทข้อมูลให้อัตโนมัติ (รองรับหลายไฟล์พร้อมกัน)
            </p>
          </div>

          <a
            href="/kmutnb_publication_template.xlsx"
            download="kmutnb_publication_template.xlsx"
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition self-start sm:self-auto"
          >
            <Download className="h-3.5 w-3.5 text-[#15803D]" />
            <span>ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx)</span>
          </a>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Unified Auto-Detect Upload Zone */}
        {results.length === 0 && (
          <section className="surface-card rounded-xl p-6 sm:p-8 space-y-6">
            <div
              onClick={() => {
                if (!loading) inputRef.current?.click();
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = loading ? "none" : "copy";
                if (!loading) setDragging(true);
              }}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center transition ${
                loading ? "cursor-wait" : "cursor-pointer"
              } ${
                dragging
                  ? "border-[#5668CD] bg-[#F1F3FE]/60"
                  : "border-gray-300 bg-gray-50/60 hover:border-gray-400"
              }`}
            >
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white border border-gray-200 text-[#15803D]">
                {loading ? (
                  <RefreshCw className="h-6 w-6 animate-spin" />
                ) : (
                  <UploadCloud className="h-6 w-6" />
                )}
              </div>

              {loading ? (
                <div className="space-y-1.5 max-w-lg">
                  <h2 className="font-heading text-base font-semibold text-gray-900">
                    กำลังประมวลผลและแยกประเภทไฟล์อัตโนมัติ...
                  </h2>
                  <p className="text-xs text-gray-600">{progressText}</p>
                  <p className="text-[11px] text-gray-400">
                    กำลังตรวจสอบหัวคอลัมน์ แยกหมวดหมู่ จับคู่นักวิจัย แหล่งทุน และบันทึกลงฐานข้อมูล
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <h2 className="font-heading text-base font-semibold text-gray-900">
                      ลากไฟล์หรือโฟลเดอร์ Excel (.xlsx, .xls) มาวางในพื้นที่นี้ได้เลย
                    </h2>
                    <p className="mt-1 text-xs text-gray-500">
                      โยนไฟล์ทุนวิจัย บทความวารสาร บทความประชุมวิชาการ หรือรายชื่อบุคลากรรวมกันได้ ระบบจะแยกประเภทให้เอง
                    </p>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        inputRef.current?.click();
                      }}
                      className="btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm font-medium"
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      <span>เลือกไฟล์ Excel (เลือกได้หลายไฟล์)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Supported Auto-Classification Matrix */}
            <div className="border-t border-gray-100 pt-5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                <Sparkles className="h-3.5 w-3.5 text-[#5668CD]" />
                <span>ประเภทไฟล์ที่ระบบตรวจจับและแยกหมวดหมู่อัตโนมัติ (Auto-Classification)</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {AUTO_DETECT_TYPES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.key}
                      className="flex items-start gap-2.5 rounded-lg border border-gray-200/80 bg-gray-50/70 p-3"
                    >
                      <div
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border bg-white ${item.badgeClass}`}
                      >
                        <Icon className={`h-3.5 w-3.5 ${item.iconColor}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-gray-800 leading-snug">
                          {item.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-gray-500 leading-snug">
                          {item.desc}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* Per-File Auto-Classified Results */}
        {results.length > 0 && (
          <div className="space-y-4">
            {/* Multi-file summary banner (when >1 file) */}
            {results.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-5 py-3.5 shadow-2xs">
                <div className="flex items-center gap-2.5 text-sm">
                  <CheckCircle2 className="h-5 w-5 text-[#15803D]" />
                  <span className="font-heading font-semibold text-gray-900">
                    ประมวลผลครบ {results.length} ไฟล์
                  </span>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    สำเร็จ {successCount} ไฟล์
                  </span>
                  {failCount > 0 && (
                    <span className="rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                      ไม่สำเร็จ {failCount} ไฟล์
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResults([]);
                    setErrorMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>นำเข้าไฟล์เพิ่มเติม</span>
                </button>
              </div>
            )}

            {results.map((item) => {
              if (!item.success) {
                return (
                  <section
                    key={item.id}
                    className="rounded-xl border border-red-200 bg-white p-6 space-y-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 border border-red-200 text-red-600">
                        <AlertCircle className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="font-heading text-base font-bold text-gray-900 truncate">
                          ไม่สามารถนำเข้าไฟล์: {item.fileName}
                        </h2>
                        <p className="mt-0.5 text-xs text-red-700">{item.error}</p>
                      </div>
                    </div>
                  </section>
                );
              }

              const style = getTypeStyle(item.dataset_type);
              const TypeIcon = style.icon;
              const cards = buildMetricCards(item);
              const targetRoute = item.route || style.defaultRoute;
              const targetRouteLabel = item.route_label || style.defaultRouteLabel;

              return (
                <section
                  key={item.id}
                  className={`rounded-xl border ${style.accentBorder} bg-white p-6 sm:p-7 space-y-5 shadow-2xs`}
                >
                  {/* Header with Auto-Detected Type Badge */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border ${style.iconBg}`}
                      >
                        <CheckCircle2 className="h-6 w-6" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-heading text-lg font-bold text-gray-900">
                            นำเข้าข้อมูลสำเร็จเรียบร้อย
                          </h2>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${style.badgeClass}`}
                          >
                            <TypeIcon className="h-3 w-3" />
                            <span>{item.dataset_label_th || style.label}</span>
                          </span>
                        </div>
                        <p className="mt-1 text-xs font-medium text-gray-700 flex items-center gap-1.5">
                          <FileSpreadsheet className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                          <span className="truncate">{item.fileName}</span>
                        </p>
                        <p className="mt-1 text-xs text-gray-600 leading-relaxed">{item.message}</p>
                      </div>
                    </div>
                  </div>

                  {/* Sheet Pills (when multi-sheet workbook) */}
                  {item.sheets && item.sheets.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-gray-500 font-medium mr-1">
                        ชีตที่อ่านข้อมูล ({item.sheets.length}):
                      </span>
                      {item.sheets.slice(0, 12).map((sh) => (
                        <span
                          key={sh}
                          className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-gray-600"
                        >
                          {sh}
                        </span>
                      ))}
                      {item.sheets.length > 12 && (
                        <span className="text-gray-400">
                          +{item.sheets.length - 12} ชีต
                        </span>
                      )}
                    </div>
                  )}

                  {/* Tailored 4-Card Stats for this Dataset Type */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {cards.map((card) => {
                      const CardIcon = card.icon;
                      return (
                        <div
                          key={card.label}
                          className="rounded-lg border border-gray-200 bg-gray-50/80 p-4 text-center"
                        >
                          <CardIcon className={`mx-auto h-4 w-4 ${card.iconColor} mb-1.5`} />
                          <div className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                            {card.value}
                          </div>
                          <div className="text-xs font-medium text-gray-600 mt-0.5">
                            {card.label}
                          </div>
                          {card.sublabel && (
                            <div className="text-[11px] text-gray-400 mt-0.5 truncate">
                              {card.sublabel}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Dynamic Action Buttons */}
                  <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
                    <Link
                      href={targetRoute}
                      className="inline-flex items-center gap-2 rounded-md bg-[#5668CD] px-4 py-2 text-xs font-medium text-white hover:bg-[#3D4EB3] transition"
                    >
                      <span>{targetRouteLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>

                    {targetRoute !== "/dashboard" && (
                      <Link
                        href="/dashboard"
                        className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                      >
                        <span>ดูแดชบอร์ดภาพรวม</span>
                      </Link>
                    )}

                    {results.length === 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setResults([]);
                          setErrorMsg(null);
                        }}
                        className="rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                      >
                        นำเข้าไฟล์อื่นเพิ่มเติม
                      </button>
                    )}
                  </div>
                </section>
              );
            })}

            {results.length > 0 && failCount === results.length && (
              <div className="flex justify-start">
                <button
                  type="button"
                  onClick={() => {
                    setResults([]);
                    setErrorMsg(null);
                  }}
                  className="rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                >
                  ลองอัปโหลดใหม่อีกครั้ง
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
