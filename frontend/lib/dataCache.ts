import { apiUrl } from "./api";

type CacheEntry<T = unknown> = {
  data: T;
  timestamp: number;
};

const responseCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<unknown>>();
const DEFAULT_TTL_MS = 60_000;

export function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  return entry.data as T;
}

export function setCached<T>(key: string, data: T): void {
  responseCache.set(key, { data, timestamp: Date.now() });
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

export async function fetchWithCache<T>(
  key: string,
  path: string,
  options?: { force?: boolean; ttlMs?: number }
): Promise<T | null> {
  const ttl = options?.ttlMs ?? DEFAULT_TTL_MS;
  const cached = responseCache.get(key);
  if (!options?.force && cached && Date.now() - cached.timestamp < ttl) {
    return cached.data as T;
  }

  const existing = inflightRequests.get(key);
  if (existing) {
    return existing as Promise<T | null>;
  }

  const req = fetch(apiUrl(path))
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as T;
      setCached(key, json);
      return json;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(key);
    });

  inflightRequests.set(key, req);
  return req;
}

/**
 * Prefetch a route's primary API data on hover/idle so clicking a tab or menu
 * renders data immediately in 0ms without a blank loading state.
 */
export function prefetchRouteData(href: string): void {
  if (typeof window === "undefined") return;
  if (href === "/") {
    void fetchWithCache("stats", "/api/stats");
    void fetchWithCache("kpi:2569", "/api/kpi/stats?year=2569");
  } else if (href.startsWith("/dashboard")) {
    void fetchWithCache("dashboard:ALL:ALL", "/api/dashboard/analytics");
    void fetchWithCache("kpi:2569", "/api/kpi/stats?year=2569");
  } else if (href.startsWith("/records")) {
    void fetchWithCache("departments", "/api/departments");
    void fetchWithCache("publications:default", "/api/publications?");
  } else if (href.startsWith("/projects")) {
    void fetchWithCache("funding-sources", "/api/funding-sources");
    void fetchWithCache("projects:default", "/api/projects?limit=20&offset=0");
  } else if (href.startsWith("/researchers")) {
    void fetchWithCache("researchers", "/api/researchers");
  }
}

// ============================================================================
// ZERO-LATENCY CLIENT-SIDE HYBRID SEARCH ENGINE (INVERTED INDEX + TRIGRAM)
// ============================================================================

export type InstantSearchDoc = {
  type: "publication" | "project" | "researcher" | "department";
  id: number;
  title: string;
  subtitle: string;
  badge: string;
  meta: string;
  year: number | null;
  href: string;
  code: string;
  b?: number;
  s?: string;
};

type SearchIndexBundle = {
  version: number;
  build_ms: number;
  total: number;
  featured: InstantSearchDoc[];
  items: InstantSearchDoc[];
};

const TOKEN_RE = /[a-z0-9ก-๛]+/gi;

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function tokenize(text: string): string[] {
  const m = normalizeText(text).match(TOKEN_RE);
  return m ? m : [];
}

function trigrams(text: string): string[] {
  const compact = normalizeText(text).replace(/\s+/g, "");
  if (compact.length < 3) return compact ? [compact] : [];
  const out: string[] = [];
  for (let i = 0; i <= compact.length - 3; i++) {
    out.push(compact.slice(i, i + 3));
  }
  return out;
}

class ClientInstantSearchEngine {
  private items: InstantSearchDoc[] = [];
  private featured: InstantSearchDoc[] = [];
  private inverted = new Map<string, number[]>();
  private trigramIdx = new Map<string, number[]>();
  private ready = false;
  private loadingPromise: Promise<void> | null = null;
  private version = 0;

  isReady(): boolean {
    return this.ready;
  }

  getTotalIndexed(): number {
    return this.items.length;
  }

  invalidate(): void {
    this.ready = false;
    invalidateCache("search:index");
  }

  async warmUp(force = false): Promise<void> {
    if (this.ready && !force) return;
    if (this.loadingPromise && !force) return this.loadingPromise;

    this.loadingPromise = fetchWithCache<SearchIndexBundle>(
      "search:index",
      "/api/search/index",
      { force, ttlMs: 120_000 }
    )
      .then((bundle) => {
        if (!bundle || !Array.isArray(bundle.items)) return;
        if (this.ready && bundle.version === this.version && !force) return;

        const inv = new Map<string, number[]>();
        const tgMap = new Map<string, number[]>();

        bundle.items.forEach((doc, idx) => {
          const text = doc.s || normalizeText(`${doc.title} ${doc.subtitle} ${doc.code}`);
          const seenTok = new Set<string>();
          for (const tok of tokenize(text)) {
            if (seenTok.has(tok)) continue;
            seenTok.add(tok);
            let arr = inv.get(tok);
            if (!arr) {
              arr = [];
              inv.set(tok, arr);
            }
            arr.push(idx);
          }

          // Index title + code trigrams for sub-ms Thai & substring lookups
          const primary = normalizeText(`${doc.code} ${doc.title} ${doc.meta}`);
          const seenTg = new Set<string>();
          for (const tg of trigrams(primary)) {
            if (seenTg.has(tg)) continue;
            seenTg.add(tg);
            let arr = tgMap.get(tg);
            if (!arr) {
              arr = [];
              tgMap.set(tg, arr);
            }
            arr.push(idx);
          }
        });

        this.items = bundle.items;
        this.featured = bundle.featured || [];
        this.inverted = inv;
        this.trigramIdx = tgMap;
        this.version = bundle.version;
        this.ready = true;
      })
      .finally(() => {
        this.loadingPromise = null;
      });

    return this.loadingPromise;
  }

  search(
    query: string,
    type: "ALL" | "publication" | "project" | "researcher" | "department" = "ALL",
    limit = 12
  ): {
    results: InstantSearchDoc[];
    totalMatches: number;
    elapsedMs: number;
    totalIndexed: number;
  } {
    const t0 = performance.now();
    const qNorm = normalizeText(query);

    if (!qNorm) {
      const base = this.featured.length > 0 ? this.featured : this.items.slice(0, 16);
      const filtered = base
        .filter((d) => type === "ALL" || d.type === type)
        .slice(0, limit);
      return {
        results: filtered,
        totalMatches: filtered.length,
        elapsedMs: Math.max(0.01, Number((performance.now() - t0).toFixed(2))),
        totalIndexed: this.items.length,
      };
    }

    const tokens = tokenize(qNorm);
    const scoreMap = new Map<number, number>();

    // 1. Inverted Token Index O(1) lookup
    for (const tok of tokens) {
      const exactList = this.inverted.get(tok);
      if (exactList) {
        for (let i = 0; i < exactList.length; i++) {
          const idx = exactList[i];
          scoreMap.set(idx, (scoreMap.get(idx) || 0) + 45);
        }
      }
    }

    // 2. Character Trigram lookup (Thai & partial substring)
    const qTgs = trigrams(qNorm);
    if (qTgs.length > 0) {
      const lists: number[][] = [];
      for (const tg of qTgs) {
        const arr = this.trigramIdx.get(tg);
        if (arr && arr.length > 0) lists.push(arr);
      }
      if (lists.length > 0) {
        lists.sort((a, b) => a.length - b.length);
        let candidates = new Set<number>(lists[0]);
        for (let i = 1; i < Math.min(lists.length, 5); i++) {
          const nextSet = new Set<number>(lists[i]);
          const inter = new Set<number>();
          candidates.forEach((id) => {
            if (nextSet.has(id)) inter.add(id);
          });
          if (inter.size > 0) candidates = inter;
          else break;
        }
        candidates.forEach((idx) => {
          scoreMap.set(idx, (scoreMap.get(idx) || 0) + 25);
        });
      }
    }

    // 3. Fallback prefix/substring scan if query is very short (1-2 chars) or no trigram hit
    if (scoreMap.size < limit && qNorm.length >= 1) {
      for (let idx = 0; idx < this.items.length; idx++) {
        if (scoreMap.has(idx)) continue;
        const doc = this.items[idx];
        if (type !== "ALL" && doc.type !== type) continue;
        const haystack = doc.s || normalizeText(doc.title);
        if (haystack.includes(qNorm)) {
          scoreMap.set(idx, 18);
        }
      }
    }

    // 4. Field-weighted relevance ranking
    const ranked: { idx: number; score: number }[] = [];
    scoreMap.forEach((base, idx) => {
      const doc = this.items[idx];
      if (!doc) return;
      if (type !== "ALL" && doc.type !== type) return;

      const titleNorm = normalizeText(doc.title);
      const codeNorm = normalizeText(doc.code || "");
      const hay = doc.s || titleNorm;

      let score = base + (doc.b || 0);
      if (codeNorm && codeNorm.includes(qNorm)) {
        score += codeNorm === qNorm ? 130 : 80;
      }
      if (titleNorm.startsWith(qNorm)) {
        score += 90;
      } else if (titleNorm.includes(qNorm)) {
        score += 50;
      } else if (hay.includes(qNorm)) {
        score += 22;
      }

      if (tokens.length > 1) {
        let matched = 0;
        for (const tok of tokens) {
          if (hay.includes(tok)) matched++;
        }
        if (matched === tokens.length) score += 45;
        else score -= (tokens.length - matched) * 12;
      }

      if (score > 0) {
        ranked.push({ idx, score });
      }
    });

    ranked.sort((a, b) => b.score - a.score);
    const results = ranked.slice(0, limit).map((r) => this.items[r.idx]);

    return {
      results,
      totalMatches: ranked.length,
      elapsedMs: Math.max(0.01, Number((performance.now() - t0).toFixed(2))),
      totalIndexed: this.items.length,
    };
  }
}

export const clientSearchEngine = new ClientInstantSearchEngine();
