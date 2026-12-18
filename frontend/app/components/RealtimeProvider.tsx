"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { RefreshCw, X } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { clientSearchEngine, invalidateCache, prefetchRouteData } from "@/lib/dataCache";

export type RealtimeStatus = "connecting" | "connected" | "reconnecting" | "offline";

export type RealtimeEvent = {
  id: number;
  entity: string;
  action: string;
  record_id?: number | null;
  summary: string;
  timestamp: string;
  meta?: {
    entities?: string[];
    [key: string]: unknown;
  };
};

type ListenerFn = (event: RealtimeEvent) => void;

type RealtimeContextValue = {
  status: RealtimeStatus;
  lastEvent: RealtimeEvent | null;
  lastSyncedAt: string | null;
  subscribe: (fn: ListenerFn) => () => void;
};

const RealtimeContext = createContext<RealtimeContextValue>({
  status: "connecting",
  lastEvent: null,
  lastSyncedAt: null,
  subscribe: () => () => {},
});

const CHANNEL_NAME = "kmutnb-research-realtime";

function formatThaiTime(date = new Date()): string {
  return date.toLocaleTimeString("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const [lastEvent, setLastEvent] = useState<RealtimeEvent | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toastEvent, setToastEvent] = useState<RealtimeEvent | null>(null);

  const listenersRef = useRef<Set<ListenerFn>>(new Set());
  const seenEventIdsRef = useRef<Set<number>>(new Set());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hiddenAtRef = useRef<number | null>(null);

  const dispatchEvent = useCallback((event: RealtimeEvent, fromBroadcast = false) => {
    // Deduplicate across SSE + BroadcastChannel
    if (event.id > 0) {
      if (seenEventIdsRef.current.has(event.id)) {
        return;
      }
      seenEventIdsRef.current.add(event.id);
      if (seenEventIdsRef.current.size > 200) {
        const first = seenEventIdsRef.current.values().next().value;
        if (first !== undefined) seenEventIdsRef.current.delete(first);
      }
    }

    setLastEvent(event);
    setLastSyncedAt(formatThaiTime());
    setToastEvent(event);

    // Keep client SWR cache & instant search index synchronized in Real-Time
    if (event.action !== "visibility_sync") {
      invalidateCache();
      clientSearchEngine.invalidate();
      void clientSearchEngine.warmUp(true);
    }

    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastEvent(null);
    }, 4500);

    listenersRef.current.forEach((fn) => {
      try {
        fn(event);
      } catch (err) {
        console.warn("Realtime listener error:", err);
      }
    });

    if (!fromBroadcast && typeof BroadcastChannel !== "undefined") {
      try {
        const ch = new BroadcastChannel(CHANNEL_NAME);
        ch.postMessage(event);
        ch.close();
      } catch {
        // Ignore cross-tab channel errors
      }
    }
  }, []);

  const subscribe = useCallback((fn: ListenerFn) => {
    listenersRef.current.add(fn);
    return () => {
      listenersRef.current.delete(fn);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let es: EventSource | null = null;
    let errorCount = 0;
    let hadError = false;

    const connect = () => {
      try {
        es = new EventSource(apiUrl("/api/events/stream"));
      } catch {
        setStatus("offline");
        return;
      }

      es.addEventListener("connected", () => {
        const shouldResync = hadError;
        errorCount = 0;
        hadError = false;
        setStatus("connected");
        setLastSyncedAt(formatThaiTime());

        if (shouldResync) {
          const recoveryEvent: RealtimeEvent = {
            id: 0,
            entity: "database",
            action: "reconnect_sync",
            summary: "เชื่อมต่อฐานข้อมูลเรียบร้อย — แสดงข้อมูลล่าสุดแล้ว",
            timestamp: new Date().toISOString(),
          };
          dispatchEvent(recoveryEvent, true);
        }
      });

      es.addEventListener("open", () => {
        errorCount = 0;
        setStatus("connected");
      });

      es.addEventListener("data_changed", (msg: MessageEvent) => {
        try {
          const parsed: RealtimeEvent = JSON.parse(msg.data);
          dispatchEvent(parsed, false);
        } catch (err) {
          console.warn("Failed to parse SSE data_changed payload:", err);
        }
      });

      es.onerror = () => {
        hadError = true;
        errorCount += 1;
        if (errorCount >= 3) {
          setStatus("offline");
        } else {
          setStatus("reconnecting");
        }
      };
    };

    connect();

    // Background pre-warm Instant Search index + core route data so clicks open in 0ms
    const warmTimer = setTimeout(() => {
      void clientSearchEngine.warmUp();
      prefetchRouteData("/dashboard");
      prefetchRouteData("/records");
      prefetchRouteData("/projects");
    }, 350);

    // Cross-tab BroadcastChannel listener
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = (msg: MessageEvent) => {
          if (msg.data && typeof msg.data === "object" && "entity" in msg.data) {
            dispatchEvent(msg.data as RealtimeEvent, true);
          }
        };
      } catch {
        channel = null;
      }
    }

    // Silent resync when returning to an idle tab (> 15 seconds hidden)
    const handleVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else if (hiddenAtRef.current && Date.now() - hiddenAtRef.current > 15000) {
        hiddenAtRef.current = null;
        setLastSyncedAt(formatThaiTime());
        const synthetic: RealtimeEvent = {
          id: 0,
          entity: "database",
          action: "visibility_sync",
          summary: "",
          timestamp: new Date().toISOString(),
        };
        listenersRef.current.forEach((fn) => {
          try {
            fn(synthetic);
          } catch {
            // ignore
          }
        });
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearTimeout(warmTimer);
      if (es) es.close();
      if (channel) channel.close();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [dispatchEvent]);

  return (
    <RealtimeContext.Provider value={{ status, lastEvent, lastSyncedAt, subscribe }}>
      {children}

      {/* Subtle Institutional Data Update Notification */}
      {toastEvent && toastEvent.summary && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[60] flex max-w-sm items-start gap-2.5 rounded-xl border border-emerald-200 bg-white/95 px-3.5 py-2.5 shadow-[0_10px_28px_-6px_rgba(15,23,42,0.18)] backdrop-blur-md"
        >
          <span className="mt-1 inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-600" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
              <RefreshCw className="h-3 w-3" />
              <span>ปรับปรุงข้อมูลล่าสุดแล้ว</span>
              {lastSyncedAt && (
                <span className="font-normal text-gray-400">• {lastSyncedAt} น.</span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-gray-700 leading-snug line-clamp-2">
              {toastEvent.summary}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToastEvent(null)}
            className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            aria-label="ปิดการแจ้งเตือน"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}

/**
 * Subscribe a page's silent data-refresh callback to real-time backend updates.
 * Automatically debounces rapid bursts (300ms) and avoids stale closures.
 */
export function useRealtimeRefresh(entities: string[], onRefresh: () => void) {
  const { subscribe } = useRealtime();
  const callbackRef = useRef(onRefresh);

  useEffect(() => {
    callbackRef.current = onRefresh;
  }, [onRefresh]);

  const entitiesKey = entities.join(",");

  useEffect(() => {
    const allowed = new Set(entitiesKey.split(",").filter(Boolean));
    let timer: ReturnType<typeof setTimeout> | null = null;

    const unsubscribe = subscribe((event) => {
      const eventEntities = event.meta?.entities || [];
      const matched =
        allowed.has("*") ||
        event.entity === "database" ||
        event.entity === "import" ||
        allowed.has(event.entity) ||
        eventEntities.some((e) => allowed.has(e));

      if (!matched) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        callbackRef.current();
      }, 300);
    });

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [subscribe, entitiesKey]);
}
