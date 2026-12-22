"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Building2,
  Clock,
  FolderKanban,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { apiUrl } from "@/lib/api";
import { clientSearchEngine, InstantSearchDoc } from "@/lib/dataCache";

type SearchTypeFilter = "ALL" | "publication" | "project" | "researcher" | "department";

const RECENT_KEY = "kmutnb_recent_searches_v1";

const TYPE_TABS: { id: SearchTypeFilter; label: string }[] = [
  { id: "ALL", label: "ทั้งหมด" },
  { id: "publication", label: "ผลงานตีพิมพ์" },
  { id: "project", label: "ทุนและโครงการวิจัย" },
  { id: "researcher", label: "คณาจารย์และนักวิจัย" },
  { id: "department", label: "ภาควิชา" },
];

const QUICK_SUGGESTIONS = [
  "Machine Learning",
  "วิทยาการคอมพิวเตอร์",
  "Fundamental Fund",
  "สมการ",
  "อนุชิต",
  "Q1",
];

function getTypeMeta(type: InstantSearchDoc["type"]) {
  switch (type) {
    case "publication":
      return {
        label: "ผลงานตีพิมพ์",
        icon: BookOpen,
        chipClass: "bg-[#F1F3FE] text-[#5668CD] border-[#D5DCFB]",
        iconBg: "bg-[#F1F3FE] text-[#7F91EE]",
      };
    case "project":
      return {
        label: "โครงการทุนวิจัย",
        icon: FolderKanban,
        chipClass: "bg-[#EFFAF8] text-[#2F8B7A] border-[#BDE9E1]",
        iconBg: "bg-[#EFFAF8] text-[#49AD9B]",
      };
    case "researcher":
      return {
        label: "นักวิจัย",
        icon: Users,
        chipClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
        iconBg: "bg-emerald-50 text-[#15803D]",
      };
    default:
      return {
        label: "หน่วยงาน / ภาควิชา",
        icon: Building2,
        chipClass: "bg-sky-50 text-sky-800 border-sky-200",
        iconBg: "bg-sky-50 text-sky-700",
      };
  }
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            key={i}
            className="rounded-xs bg-[#E6EAFE] px-0.5 font-semibold text-[#283585]"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export default function InstantSearchModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter>("ALL");
  const [activeIndex, setActiveIndex] = useState(0);
  const [indexReady, setIndexReady] = useState(clientSearchEngine.isReady());
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(0, 5);
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [fallbackResults, setFallbackResults] = useState<InstantSearchDoc[] | null>(null);

  // Ensure client search index is warm immediately
  useEffect(() => {
    if (!clientSearchEngine.isReady()) {
      clientSearchEngine.warmUp().then(() => {
        setIndexReady(clientSearchEngine.isReady());
      });
    }
  }, []);

  // Focus input instantaneously when opened
  useEffect(() => {
    if (!open) return;
    if (!clientSearchEngine.isReady()) {
      clientSearchEngine.warmUp().then(() => setIndexReady(clientSearchEngine.isReady()));
    }
    const frame = requestAnimationFrame(() => {
      setActiveIndex(0);
      setIndexReady(clientSearchEngine.isReady());
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Zero-latency synchronous client search (< 1ms) whenever index is warm
  const localSearch = useMemo(() => {
    if (!indexReady) return null;
    return clientSearchEngine.search(query, typeFilter, 12);
  }, [indexReady, query, typeFilter]);

  // Fallback to server-side /api/search/instant ONLY while client index is still downloading
  useEffect(() => {
    if (!open || indexReady) {
      return;
    }
    let cancelled = false;
    fetch(
      apiUrl(
        `/api/search/instant?q=${encodeURIComponent(query)}&type=${typeFilter}&limit=12`
      )
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setFallbackResults(data.results || []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, indexReady, query, typeFilter]);

  const results = useMemo(
    () => (localSearch ? localSearch.results : open && !indexReady ? fallbackResults ?? [] : []),
    [localSearch, open, indexReady, fallbackResults]
  );
  const totalMatches = localSearch?.totalMatches ?? results.length;
  const totalIndexed = localSearch?.totalIndexed ?? clientSearchEngine.getTotalIndexed();
  const safeActiveIndex = results.length > 0 ? Math.min(activeIndex, results.length - 1) : 0;

  const saveRecent = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    const next = [clean, ...recentSearches.filter((x) => x !== clean)].slice(0, 5);
    setRecentSearches(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const navigateToHref = (href: string) => {
    onClose();
    router.push(href);
    try {
      const target = new URL(href, window.location.origin);
      if (target.pathname === pathname) {
        window.dispatchEvent(
          new CustomEvent("kmutnb:url-sync", {
            detail: { pathname: target.pathname, search: target.search },
          })
        );
      }
    } catch {
      // ignore malformed URL
    }
  };

  const navigateToResult = (doc: InstantSearchDoc) => {
    if (query.trim()) saveRecent(query);
    navigateToHref(doc.href);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length ? (prev - 1 + results.length) % results.length : 0
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results[safeActiveIndex]) {
        navigateToResult(results[safeActiveIndex]);
      } else if (query.trim()) {
        saveRecent(query);
        navigateToHref(`/records?q=${encodeURIComponent(query.trim())}`);
      }
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-80 flex items-start justify-center bg-slate-950/45 px-3 pt-16 sm:pt-24 backdrop-blur-[3px] animate-[fadeIn_120ms_ease-out]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="ระบบค้นหาด่วนแบบทันที"
    >
      <div className="surface-float w-full max-w-2xl overflow-hidden rounded-2xl border border-gray-200/90 bg-white">
        {/* Search Input Row */}
        <div className="flex items-center gap-3 border-b border-gray-200/80 px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-[#7F91EE]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="พิมพ์คำค้นหา: ชื่อบทความ, เลขสัญญา, ชื่ออาจารย์, รหัส DOI, หรือภาควิชา..."
            className="w-full bg-transparent text-sm sm:text-base text-gray-900 placeholder-gray-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label="ล้างคำค้นหา"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex items-center rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500 hover:bg-gray-100"
          >
            ESC
          </button>
        </div>

        {/* Instant 0ms Category Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/80 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {TYPE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  typeFilter === tab.id
                    ? "bg-[#7F91EE] text-white shadow-2xs"
                    : "text-gray-600 hover:bg-white hover:text-gray-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 text-[10px] font-medium text-gray-500 tabular-nums">
            {totalIndexed > 0 && (
              <span>ฐานข้อมูล {totalIndexed.toLocaleString()} รายการ</span>
            )}
          </div>
        </div>

        {/* Quick Chips when empty */}
        {!query.trim() && (
          <div className="border-b border-gray-100 px-4 py-2.5 space-y-2 bg-white">
            {recentSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 text-gray-400 mr-1">
                  <Clock className="h-3 w-3" />
                  <span>ค้นหาล่าสุด:</span>
                </span>
                {recentSearches.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setQuery(item)}
                    className="rounded-full border border-[#E6E9F4] bg-[#F8F9FD] px-2.5 py-0.5 text-gray-700 hover:border-[#AEB9F2] hover:bg-[#F1F3FE] hover:text-[#5668CD] transition"
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1 text-gray-400 mr-1">
                <Sparkles className="h-3 w-3 text-[#5EC4B2]" />
                <span>คำค้นยอดนิยม:</span>
              </span>
              {QUICK_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setQuery(s)}
                  className="rounded-full border border-[#D5DCFB] bg-[#F1F3FE]/80 px-2.5 py-0.5 text-[#5668CD] font-medium hover:bg-[#E6EAFE] transition"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Instant Results List */}
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-gray-100 bg-white">
          {results.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-2">
              <p className="text-sm font-semibold text-gray-700">
                ไม่พบข้อมูลที่ตรงกับ &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-gray-400">
                ลองเปลี่ยนหมวดหมู่เป็น &ldquo;ทั้งหมด&rdquo; หรือใช้คำค้นที่สั้นลง
              </p>
            </div>
          ) : (
            results.map((doc, idx) => {
              const meta = getTypeMeta(doc.type);
              const Icon = meta.icon;
              const isActive = idx === safeActiveIndex;
              return (
                <button
                  key={`${doc.type}-${doc.id}-${idx}`}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => navigateToResult(doc)}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition ${
                    isActive ? "bg-[#F1F3FE]/85" : "hover:bg-[#F8F9FD]"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-black/5 ${meta.iconBg}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-xs sm:text-sm font-semibold text-gray-900">
                        <HighlightText text={doc.title} query={query} />
                      </p>
                    </div>
                    {doc.subtitle && (
                      <p className="mt-0.5 truncate text-[11px] text-gray-500">
                        <HighlightText text={doc.subtitle} query={query} />
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${meta.chipClass}`}
                    >
                      {doc.badge || meta.label}
                    </span>
                    <ArrowRight
                      className={`h-3.5 w-3.5 transition ${
                        isActive ? "text-[#5668CD] translate-x-0.5" : "text-gray-300"
                      }`}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Telemetry & Keyboard Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200/80 bg-gray-50 px-4 py-2 text-[11px] text-gray-500">
          <div className="flex items-center gap-3">
            <span>
              <strong className="text-gray-700">↑↓</strong> เลือกรายการ
            </span>
            <span>
              <strong className="text-gray-700">Enter</strong> เปิดดูรายละเอียด
            </span>
          </div>
          <div className="tabular-nums">
            {query.trim() ? (
              <span>
                พบ <strong className="text-gray-800">{totalMatches.toLocaleString()}</strong> รายการ
              </span>
            ) : (
              <span>รายการแนะนำสำหรับสืบค้น</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
