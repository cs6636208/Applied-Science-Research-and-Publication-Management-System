import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.join(FRONTEND_DIR, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    if (specifier.startsWith("./")) {
      const sibling = path.join(path.dirname(relPath), `${specifier.slice(2)}.ts`);
      return loadTsModule(sibling, mocks);
    }
    return require(specifier);
  };

  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: customRequire,
    process,
    console,
    Date,
    Map,
    Set,
    Promise,
    performance: globalThis.performance,
    get fetch() {
      return globalThis.fetch;
    },
    get window() {
      return globalThis.window;
    },
  };
  vm.runInNewContext(outputText, sandbox, { filename: fullPath });
  return mod.exports;
}

// ============================================================================
// 1. API URL HELPER TESTS (lib/api.ts)
// ============================================================================

test("apiUrl normalizes leading slashes and uses configured base URL", () => {
  const api = loadTsModule("lib/api.ts");
  assert.equal(api.apiUrl("/api/health"), `${api.API_BASE_URL}/api/health`);
  assert.equal(api.apiUrl("api/stats"), `${api.API_BASE_URL}/api/stats`);
  assert.equal(api.apiUrl(""), `${api.API_BASE_URL}/`);
});

// ============================================================================
// 2. SWR CACHE, PREFETCHING & CLIENT SEARCH ENGINE TESTS (lib/dataCache.ts)
// ============================================================================

test("SWR cache getCached, setCached, and invalidateCache work as expected", () => {
  const cache = loadTsModule("lib/dataCache.ts");
  cache.invalidateCache();

  assert.equal(cache.getCached("stats"), null);
  cache.setCached("stats", { total_publications: 1672 });
  cache.setCached("kpi:2569", { scopus: { current: 100 } });
  cache.setCached("kpi:2568", { scopus: { current: 250 } });

  assert.deepEqual(cache.getCached("stats"), { total_publications: 1672 });

  // Prefix invalidation clears only matching keys
  cache.invalidateCache("kpi:");
  assert.equal(cache.getCached("kpi:2569"), null);
  assert.equal(cache.getCached("kpi:2568"), null);
  assert.deepEqual(cache.getCached("stats"), { total_publications: 1672 });

  // Full invalidation clears everything
  cache.invalidateCache();
  assert.equal(cache.getCached("stats"), null);
});

test("fetchWithCache caches hits, deduplicates inflight requests, and handles HTTP errors", async () => {
  const cache = loadTsModule("lib/dataCache.ts");
  cache.invalidateCache();

  let callCount = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    callCount++;
    if (String(url).includes("/api/fail")) {
      return { ok: false, status: 500, json: async () => ({ error: "boom" }) };
    }
    await new Promise((r) => setTimeout(r, 15));
    return { ok: true, status: 200, json: async () => ({ ok: true, n: callCount }) };
  };

  try {
    // Concurrent calls share one inflight request
    const [a, b] = await Promise.all([
      cache.fetchWithCache("test:dedup", "/api/stats"),
      cache.fetchWithCache("test:dedup", "/api/stats"),
    ]);
    assert.equal(callCount, 1);
    assert.deepEqual(a, b);

    // Subsequent call within TTL hits cache without fetching
    const c = await cache.fetchWithCache("test:dedup", "/api/stats");
    assert.equal(callCount, 1);
    assert.deepEqual(c, a);

    // Force refresh bypasses cache
    const d = await cache.fetchWithCache("test:dedup", "/api/stats", { force: true });
    assert.equal(callCount, 2);
    assert.equal(d.n, 2);

    // Non-OK response returns null safely
    const failed = await cache.fetchWithCache("test:fail", "/api/fail");
    assert.equal(failed, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("prefetchRouteData uses consistent pagination limit=20 for /projects", async () => {
  const cache = loadTsModule("lib/dataCache.ts");
  cache.invalidateCache();

  const fetchedUrls = [];
  const origFetch = globalThis.fetch;
  const origWindow = globalThis.window;
  globalThis.window = {};
  globalThis.fetch = async (url) => {
    fetchedUrls.push(String(url));
    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    cache.prefetchRouteData("/projects");
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(
      fetchedUrls.some((u) => u.endsWith("/api/projects?limit=20&offset=0")),
      `Expected /api/projects?limit=20&offset=0, got: ${fetchedUrls.join(", ")}`
    );
    assert.ok(fetchedUrls.some((u) => u.endsWith("/api/funding-sources")));
  } finally {
    globalThis.fetch = origFetch;
    globalThis.window = origWindow;
  }
});

test("ClientInstantSearchEngine indexes Thai/EN docs, ranks exact codes first, and filters by type", async () => {
  const cache = loadTsModule("lib/dataCache.ts");
  cache.invalidateCache();
  cache.clientSearchEngine.invalidate();

  const sampleBundle = {
    version: 1,
    build_ms: 1.2,
    total: 4,
    featured: [
      {
        type: "department",
        id: 1,
        title: "ภาควิชาวิทยาการคอมพิวเตอร์ (CS)",
        subtitle: "บุคลากร 30 ท่าน",
        badge: "ภาควิชา",
        meta: "CS",
        year: null,
        href: "/records?department=CS",
        code: "",
        b: 10,
      },
    ],
    items: [
      {
        type: "publication",
        id: 10,
        title: "Deep Learning for Applied Science Imaging",
        subtitle: "IEEE Access • พ.ศ. 2569",
        badge: "Q1",
        meta: "CS",
        year: 2569,
        href: "/records?q=Deep%20Learning",
        code: "10.1109/ACCESS.2026.001",
        b: 10,
      },
      {
        type: "project",
        id: 20,
        title: "Exploring bioactive compounds from Garcinia plants",
        subtitle: "รหัส KMUTNB-Post-67-11 • ปีงบ 2567",
        badge: "419,000 บ.",
        meta: "AFET",
        year: 2567,
        href: "/projects?q=KMUTNB-Post-67-11",
        code: "KMUTNB-Post-67-11",
        b: 4,
      },
      {
        type: "researcher",
        id: 30,
        title: "รศ.ดร. สุทิน แก่นนาคำ",
        subtitle: "ภาควิชาอุตสาหกรรมเกษตร อาหาร และสิ่งแวดล้อม (AFET)",
        badge: "นักวิจัย",
        meta: "AFET",
        year: null,
        href: "/researchers?q=%E0%B8%AA%E0%B8%B8%E0%B8%97%E0%B8%B4%E0%B8%99",
        code: "",
        b: 5,
      },
      {
        type: "department",
        id: 1,
        title: "ภาควิชาวิทยาการคอมพิวเตอร์ (CS)",
        subtitle: "บุคลากร 30 ท่าน",
        badge: "ภาควิชา",
        meta: "CS",
        year: null,
        href: "/records?department=CS",
        code: "",
        b: 10,
      },
    ],
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => sampleBundle,
  });

  try {
    await cache.clientSearchEngine.warmUp(true);
    assert.equal(cache.clientSearchEngine.isReady(), true);
    assert.equal(cache.clientSearchEngine.getTotalIndexed(), 4);

    // Empty query returns featured docs
    const emptyRes = cache.clientSearchEngine.search("", "ALL", 5);
    assert.equal(emptyRes.results.length, 1);
    assert.equal(emptyRes.results[0].type, "department");

    // Exact contract code ranks project #1
    const codeRes = cache.clientSearchEngine.search("KMUTNB-Post-67-11", "ALL", 5);
    assert.equal(codeRes.results[0].id, 20);
    assert.equal(codeRes.results[0].type, "project");

    // Thai substring (trigram) finds researcher
    const thaiRes = cache.clientSearchEngine.search("แก่นนาคำ", "ALL", 5);
    assert.equal(thaiRes.results[0].id, 30);

    // Type filter restricts results strictly
    const pubOnly = cache.clientSearchEngine.search("KMUTNB-Post-67-11", "publication", 5);
    assert.equal(pubOnly.results.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ============================================================================
// 3. FRONTEND INTEGRITY & REGRESSION GUARD TESTS
// ============================================================================

test("All static public image assets referenced by Navbar, Footer, and Home exist", () => {
  const requiredAssets = ["sci-kmutnb-logo.png", "kmutnb-campus-banner.jpg"];
  for (const file of requiredAssets) {
    const full = path.join(FRONTEND_DIR, "public", file);
    assert.ok(fs.existsSync(full), `Missing public asset: ${file}`);
  }
});

test("Navbar wires InstantSearchModal and Ctrl+K shortcut", () => {
  const navbarSrc = fs.readFileSync(path.join(FRONTEND_DIR, "app/components/Navbar.tsx"), "utf8");
  assert.match(navbarSrc, /import InstantSearchModal from "\.\/InstantSearchModal"/);
  assert.match(navbarSrc, /<InstantSearchModal\s+open=\{searchOpen\}/);
  assert.match(navbarSrc, /e\.key\.toLowerCase\(\)\s*===\s*"k"/);
});

test("Home page limits recent publications fetch and uses dynamic KPI years", () => {
  const homeSrc = fs.readFileSync(path.join(FRONTEND_DIR, "app/page.tsx"), "utf8");
  assert.match(homeSrc, /\/api\/publications\?limit=5/);
  assert.match(homeSrc, /kpiData\?\.available_years/);
  assert.match(homeSrc, /\/projects\?source=EXTERNAL&program=EXT_GOV/);
  assert.match(homeSrc, /\/projects\?source=EXTERNAL&program=EXT_PRIVATE/);
});

test("Records, Projects, and Researchers pages listen to kmutnb:url-sync for same-page search", () => {
  for (const pagePath of ["app/records/page.tsx", "app/projects/page.tsx", "app/researchers/page.tsx"]) {
    const src = fs.readFileSync(path.join(FRONTEND_DIR, pagePath), "utf8");
    assert.match(src, /kmutnb:url-sync/, `${pagePath} must listen to kmutnb:url-sync`);
  }
});

test("Records export includes database_source and collab filters", () => {
  const recSrc = fs.readFileSync(path.join(FRONTEND_DIR, "app/records/page.tsx"), "utf8");
  const exportSection = recSrc.slice(recSrc.indexOf("const handleExport"), recSrc.indexOf("const handleOpenCreate"));
  assert.match(exportSection, /database_source/);
  assert.match(exportSection, /collab/);
});
