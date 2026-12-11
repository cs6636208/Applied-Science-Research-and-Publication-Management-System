"use client";

import { ChangeEvent, DragEvent, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  RefreshCw,
  UploadCloud,
  Users,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

type IngestionStats = {
  inserted_publications?: number;
  skipped_publications?: number;
  inserted_researchers?: number;
  inserted_journals?: number;
  inserted_authors_links?: number;
  inserted_sdgs?: number;
  projects?: number;
  rows?: number;
  accepted?: number;
};

type UploadResult = {
  success: boolean;
  message: string;
  stats?: IngestionStats;
  count?: number;
};

const SUPPORTED_COLUMNS = [
  "ชื่อบทความ (Title / Title_TH / Title_EN)",
  "ผู้แต่ง (Authors)",
  "วารสาร (Journal)",
  "ปีที่ตีพิมพ์ (Year)",
  "Quartile (Q1–Q4)",
  "Percentile",
  "DOI",
  "Scopus ID",
  "SDG Goals",
  "Volume / Issue / Pages",
  "ชื่อโครงการ / หัวหน้าโครงการ",
  "ประเภททุน / แหล่งทุน",
  "งบประมาณสนับสนุน",
  "ปีงบประมาณ / สถานะ",
];

export default function UploadPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);

  const uploadFile = async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);

    setLoading(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const response = await fetch(apiUrl("/api/upload"), {
        method: "POST",
        body: formData,
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || data.message || "การอัปโหลดล้มเหลว");
      }

      setResult(data);
      setFileName(file.name);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "ไม่สามารถเชื่อมต่อ Backend API เพื่อประมวลผลไฟล์ได้"
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setFileName(file.name);
      uploadFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setFileName(file.name);
      uploadFile(file);
    }
  };

  return (
    <main className="flex-1 bg-[#F8F9FA] text-gray-900">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Clean Single-Level Page Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-gray-200 pb-5">
          <div>
            <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-gray-500">
              <Link href="/" className="hover:text-[#C2410C]">
                หน้าแรก
              </Link>
              <span>/</span>
              <span className="text-gray-800 font-medium">นำเข้าข้อมูล Excel</span>
            </nav>
            <h1 className="font-heading text-2xl font-bold text-gray-900">
              นำเข้าข้อมูลวิจัยและทุนจากไฟล์ Excel
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              รองรับไฟล์ .xlsx และ .xls สำหรับบทความตีพิมพ์และโครงการทุนวิจัยหลาย Sheet อัตโนมัติ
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

        {/* Upload Zone */}
        {!result && (
          <section className="rounded-lg border border-gray-200 bg-white p-6 sm:p-8 space-y-6">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center transition ${
                dragging
                  ? "border-[#C2410C] bg-orange-50/50"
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
                <div className="space-y-1">
                  <h2 className="font-heading text-base font-semibold text-gray-900">
                    กำลังประมวลผลไฟล์...
                  </h2>
                  <p className="text-xs text-gray-500">
                    กำลังตรวจสอบหัวตาราง จับคู่นักวิจัย วารสาร และเชื่อมโยงฐานข้อมูล
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <h2 className="font-heading text-base font-semibold text-gray-900">
                      {fileName || "ลากไฟล์ Excel (.xlsx, .xls) มาวางในพื้นที่นี้"}
                    </h2>
                    <p className="mt-1 text-xs text-gray-500">
                      หรือคลิกปุ่มด้านล่างเพื่อเลือกไฟล์จากเครื่องคอมพิวเตอร์ของคุณ
                    </p>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-md bg-[#C2410C] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#9A3412] transition"
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      <span>เลือกไฟล์ Excel</span>
                    </button>
                  </div>

                  <input
                    ref={inputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="border-t border-gray-100 pt-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-gray-700">
                คอลัมน์ข้อมูลที่ระบบรองรับการตรวจจับอัตโนมัติ (Auto-detection)
              </h3>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {SUPPORTED_COLUMNS.map((col) => (
                  <span
                    key={col}
                    className="rounded border border-gray-200 bg-gray-50 px-2.5 py-1 text-gray-600"
                  >
                    {col}
                  </span>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Success Summary */}
        {result && (
          <section className="rounded-lg border border-emerald-200 bg-white p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 text-[#15803D]">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="font-heading text-lg font-bold text-gray-900">
                  นำเข้าข้อมูลสำเร็จเรียบร้อย
                </h2>
                <p className="text-xs text-gray-600 mt-0.5">{result.message}</p>
              </div>
            </div>

            {result.stats && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-md border border-gray-200 bg-gray-50 p-4 text-center">
                  <BookOpen className="mx-auto h-4 w-4 text-[#C2410C] mb-1.5" />
                  <div className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                    {result.stats.inserted_publications ?? 0}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">บทความตีพิมพ์</div>
                </div>

                <div className="rounded-md border border-gray-200 bg-gray-50 p-4 text-center">
                  <Users className="mx-auto h-4 w-4 text-[#D97706] mb-1.5" />
                  <div className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                    {result.stats.inserted_researchers ?? 0}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">นักวิจัยใหม่</div>
                </div>

                <div className="rounded-md border border-gray-200 bg-gray-50 p-4 text-center">
                  <Building2 className="mx-auto h-4 w-4 text-gray-600 mb-1.5" />
                  <div className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                    {result.stats.inserted_journals ?? 0}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">วารสารใหม่</div>
                </div>

                <div className="rounded-md border border-gray-200 bg-gray-50 p-4 text-center">
                  <Layers className="mx-auto h-4 w-4 text-[#15803D] mb-1.5" />
                  <div className="font-heading text-2xl font-bold text-gray-900 tabular-nums">
                    {result.stats.inserted_sdgs ?? 0}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">แท็ก SDG</div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3 border-t border-gray-100 pt-5">
              <Link
                href="/records"
                className="inline-flex items-center gap-2 rounded-md bg-[#C2410C] px-4 py-2 text-xs font-medium text-white hover:bg-[#9A3412] transition"
              >
                <span>ไปที่ทะเบียนผลงานตีพิมพ์</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setFileName("");
                }}
                className="rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
              >
                นำเข้าไฟล์อื่นเพิ่มเติม
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
