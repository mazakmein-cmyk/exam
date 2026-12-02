/**
 * exam-groups-home.test.mjs — the student home page learns exam groups.
 *
 * Run with: node src/__tests__/exam-groups-home.test.mjs
 *
 * Once 20261202000000_exam_groups.sql is pasted, a row of group tabs
 * (Engineering, SSC, Banking & Insurance …) sits over the home page's exam
 * chips. Pinned here, against the real sources:
 *
 *   MEMORY    readPreferredGroup / rememberPreferredGroup round-trip under
 *             their own key, and shrug off a storage that throws or is absent.
 *   RANKING   rankHomeCategoriesInGroup: live categories first by volume, the
 *             flagship fill-in only from the group, SSC MTS pinned only where
 *             it is filed. homeGroupTabs: which groups earn a tab.
 *   CONTEXT   resolveHomeContext: URL first, storage fills the gaps, nothing
 *             snaps onto a group without a tab, contradictions resolve one way;
 *             a link naming several groups opens on the first one with a tab,
 *             and an empty ?group= still overrules the remembered group.
 *   LINKS     StudentHero's tabs: a tab sets ?group= and drops an exam outside
 *             the group (keeps one inside), the active tab and "All" carry no
 *             ?group=, campaign params ride along; no row before the migration.
 *   PAGE      the real HomeLanding: tabs and chips move the URL and the sticky
 *             preferences together, a chip that came from storage can be
 *             deselected, and the button, the papers shelf, the cycle tile and
 *             the CBT demo's link follow the group; the row waits for the
 *             library, the system group "Others" is never a name in a sentence
 *             (in either language), and the category list is read once,
 *             through the memo the library shares.
 *
 * Harness: admin-topics-panel.test.mjs's (jsdom globals before React DOM, an
 * esbuild bundle of the real sources with the Supabase client, the page chrome
 * and UpdatesCluster stubbed in memory, a polling waitFor). CycleCluster and
 * CbtPreview are the real components behind a switch that only the step
 * driving them turns on (SWITCHED, below). The category list goes through the
 * REAL examCategoryData.ts against an in-memory exam_categories table that can
 * play "migration not pasted". Skips with exit 0 when esbuild or jsdom cannot
 * be loaded.
 */

import { rmSync } from "fs";
import { createRequire } from "module";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));

let build;
let JSDOM;
try {
  ({ build } = require("esbuild"));
  ({ JSDOM } = require("jsdom"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild + jsdom)`);
  process.exit(0);
}

// ─── DOM globals (before React DOM is evaluated) ────────────────────────────
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const { window } = dom;
for (const key of Object.getOwnPropertyNames(window)) {
  if (key in globalThis) continue;
  try {
    globalThis[key] = window[key];
  } catch {}
}
const FORCE = [
  "Event", "CustomEvent", "EventTarget", "UIEvent", "FocusEvent", "KeyboardEvent",
  "MouseEvent", "PointerEvent", "InputEvent", "CompositionEvent", "ClipboardEvent",
  "DragEvent", "WheelEvent", "AnimationEvent", "TransitionEvent", "MutationObserver",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Blob", "File",
  "FileReader", "FormData", "Node", "Element", "HTMLElement", "Text", "Document",
  "DocumentFragment", "Range", "Selection",
];
const forced = { window, document: window.document, navigator: window.navigator, localStorage: window.localStorage };
for (const k of FORCE) if (window[k] !== undefined) forced[k] = window[k];
for (const [k, v] of Object.entries(forced)) {
  Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
}
// jsdom has neither. Reduced motion short-circuits the hero's parallax and the
// Reveal fade-ins; an observer that never fires keeps the mobile relay CTA parked.
const matchMedia = (query) => ({
  matches: true, media: query, onchange: null,
  addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
});
window.matchMedia = matchMedia;
globalThis.matchMedia = matchMedia;
class InertIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}
window.IntersectionObserver = InertIntersectionObserver;
globalThis.IntersectionObserver = InertIntersectionObserver;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

// ─── Fixtures ───────────────────────────────────────────────────────────────
// Groups as the migration seeds them (a subset), deliberately out of order:
// the data layer orders them, the page must keep that order.
const GROUP_ROWS = [
  { id: "g-oth", name: "Others", slug: "others", sort_order: 0, is_system: true },
  { id: "g-ssc", name: "SSC", slug: "ssc", sort_order: 50, is_system: false },
  { id: "g-eng", name: "Engineering", slug: "engineering", sort_order: 10, is_system: false },
  { id: "g-bank", name: "Banking & Insurance", slug: "banking-insurance", sort_order: 40, is_system: false },
  { id: "g-med", name: "Medical", slug: "medical", sort_order: 20, is_system: false },
  { id: "g-law", name: "Law", slug: "law", sort_order: 100, is_system: false },
  { id: "g-cs", name: "Civil Services", slug: "civil-services", sort_order: 70, is_system: false },
  { id: "g-mgmt", name: "Management", slug: "management", sort_order: 30, is_system: false },
];
const C = (id, name, group_id) => ({ id, name, group_id });
const CATEGORY_ROWS = [
  C("c1", "JEE Main", "g-eng"), C("c2", "GATE", "g-eng"), C("c3", "BITSAT", "g-eng"),
  C("c4", "NEET", "g-med"),
  C("c5", "CAT", "g-mgmt"),
  C("c6", "SBI PO", "g-bank"), C("c7", "IBPS Clerk", "g-bank"),
  C("c8", "SSC MTS", "g-ssc"), C("c9", "SSC CGL", "g-ssc"),
  C("c10", "UPSC", "g-cs"),
  C("c11", "CLAT", "g-law"),
  C("c12", "Others", null),
];
const E = (id, name, exam_category, paper_type = "mock", paper_year = null) => ({
  id, name, description: null, created_at: "2026-11-01T00:00:00Z", is_published: true,
  exam_category, paper_type, paper_year, user_id: "creator-1",
});
// Newest first — the fetch order every consumer relies on.
const EXAMS = [
  E("e-sbi-pyq", "SBI PO Prelims 2024", "SBI PO", "pyq", 2024),
  E("e-sbi-1", "SBI PO Mock 1", "SBI PO"),
  E("e-bitsat-1", "BITSAT Mock 1", "BITSAT"),
  E("e-bitsat-2", "BITSAT Mock 2", "BITSAT"),
  E("e-gate-pyq", "GATE CS 2023", "GATE", "pyq", 2023),
  E("e-cgl-1", "SSC CGL Mock 1", "SSC CGL"),
  E("e-cgl-2", "SSC CGL Mock 2", "SSC CGL"),
  E("e-cgl-3", "SSC CGL Mock 3", "SSC CGL"),
  E("e-mts-1", "SSC MTS Mock 1", "SSC MTS"),
  E("e-untagged", "Untitled practice set", null),
];

// ─── The fake database: exam_categories with and without the migration ──────
const db = {
  mode: "grouped",
  reads: [],
  /** A step's own category list (the admin filed something differently); null is CATEGORY_ROWS. */
  categoryRows: null,
  /** A pending promise holds the library's own fetch open until it settles; null answers at once. */
  examsGate: null,
  reset() {
    this.mode = "grouped";
    this.reads = [];
    this.categoryRows = null;
    this.examsGate = null;
  },
  from(table) {
    const query = { table, columns: null };
    const builder = {
      select: (columns) => { query.columns = columns; return builder; },
      eq: () => builder,
      order: () => builder,
      then: (resolve, reject) => {
        this.reads.push(query);
        return Promise.resolve(this.answer(query)).then(resolve, reject);
      },
    };
    return builder;
  },
  answer({ table, columns }) {
    if (table === "exams") {
      const rows = { data: EXAMS, error: null };
      return this.examsGate ? this.examsGate.then(() => rows) : rows;
    }
    if (table !== "exam_categories") return { data: null, error: { message: `unexpected table ${table}` } };
    const categoryRows = this.categoryRows ?? CATEGORY_ROWS;
    if (columns.includes("exam_groups(")) {
      // Before the migration PostgREST knows no such relationship.
      if (this.mode === "flat") {
        return { data: null, error: { code: "PGRST200", message: "Could not find a relationship between 'exam_categories' and 'exam_groups' in the schema cache" } };
      }
      const byId = new Map(GROUP_ROWS.map((g) => [g.id, g]));
      return { data: categoryRows.map((c) => ({ ...c, exam_groups: c.group_id ? byId.get(c.group_id) : null })), error: null };
    }
    return { data: categoryRows.map(({ id, name }) => ({ id, name })), error: null };
  },
};
globalThis.__homeDb = db;

// ─── Bundle ─────────────────────────────────────────────────────────────────
const NULL_COMPONENT = "export default function Stub() { return null; }";
/**
 * CycleCluster and CbtPreview DO follow the group (the group's shelf card, the
 * demo's browse link), so neither is stubbed outright: each is the real
 * component behind a switch that renders nothing unless the mount asked for it
 * (mountPage's realClusters). The other page steps read the hero and the
 * papers shelf; keeping two more live clusters out of them (one of them ticks
 * every second) leaves those steps exactly what they were. The ".tsx" spelling
 * is no key in STUBS, so the import inside resolves to the real file.
 */
const SWITCHED = (realPath) => `
  import { createElement } from "react";
  import Real from "${realPath}";
  export default function Switched(props) {
    return globalThis.__homeRealClusters ? createElement(Real, props) : null;
  }`;
const STUBS = {
  "@/integrations/supabase/client": `
    export const supabase = {
      from: (table) => globalThis.__homeDb.from(table),
      rpc: () => Promise.resolve({ data: null, error: { message: "no rpc in this suite" } }),
    };`,
  // Page chrome, and the one cluster the group never reaches (it takes the exam alone).
  "@/components/Navbar": NULL_COMPONENT,
  "@/components/Footer": NULL_COMPONENT,
  "@/components/SEO": NULL_COMPONENT,
  "@/components/home/UpdatesCluster": NULL_COMPONENT,
  "@/components/home/CycleCluster": SWITCHED("@/components/home/CycleCluster.tsx"),
  "@/components/home/CbtPreview": SWITCHED("@/components/home/CbtPreview.tsx"),
};
// Its own file per run, outside the repo: concurrent runs cannot collide.
const OUT = join(tmpdir(), `exam-groups-home-test-${process.pid}-${Date.now()}.mjs`);
process.on("exit", () => { try { rmSync(OUT, { force: true }); } catch {} });
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { MemoryRouter, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
      import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
      import StudentHero from "@/components/home/StudentHero";
      import HomeLanding from "@/pages/HomeLanding";
      import * as home from "@/lib/homeExamContext";
      import * as groups from "@/lib/examGroups";
      import { invalidateExamCategoryData } from "@/lib/examCategoryData";
      import { PUBLISHED_EXAMS_QUERY_KEY } from "@/lib/publishedExams";
      import { HOME_COPY_EN } from "@/i18n/homeCopy.en";
      import { HOME_COPY_HI } from "@/i18n/homeCopy.hi";
      export {
        React, createRoot, MemoryRouter, useLocation, useNavigationType, useSearchParams, QueryClient, QueryClientProvider,
        StudentHero, HomeLanding, home, groups, invalidateExamCategoryData, PUBLISHED_EXAMS_QUERY_KEY,
        HOME_COPY_EN, HOME_COPY_HI,
      };`,
    resolveDir: ROOT,
    loader: "tsx",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  outfile: OUT,
  alias: { "@": resolve(ROOT, "src") },
  define: { "process.env.NODE_ENV": '"development"' },
  logLevel: "error",
  plugins: [
    {
      name: "in-memory-stubs",
      setup(b) {
        b.onResolve({ filter: /^@\// }, (args) => (STUBS[args.path] ? { path: args.path, namespace: "stub" } : undefined));
        // From the repo root, so a switch's own imports (react, the real cluster) resolve.
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: STUBS[args.path], loader: "tsx", resolveDir: ROOT }));
        b.onResolve({ filter: /[.]css$/ }, (args) => ({ path: args.path, namespace: "no-css" }));
        b.onLoad({ filter: /.*/, namespace: "no-css" }, () => ({ contents: "", loader: "js" }));
      },
    },
  ],
});
const {
  React, createRoot, MemoryRouter, useLocation, useNavigationType, useSearchParams, QueryClient, QueryClientProvider,
  StudentHero, HomeLanding, home, groups, invalidateExamCategoryData, PUBLISHED_EXAMS_QUERY_KEY,
  HOME_COPY_EN, HOME_COPY_HI,
} = await import(pathToFileURL(OUT).href);
const h = React.createElement;

// The group index exactly as useExamCategories builds it.
const GROUPS = groups.orderGroups(GROUP_ROWS);
const GROUP_INDEX = groups.buildCategoryGroupIndex(CATEGORY_ROWS, GROUPS);
const groupOf = (category) => groups.groupOfCategory(category, GROUP_INDEX, GROUPS);
const byName = (name) => GROUPS.find((g) => g.name === name);
const TABS = home.homeGroupTabs(EXAMS, GROUPS, groupOf);

// ─── Runner + helpers ───────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mounted = [];
async function step(name, fn) {
  db.reset();
  try { window.localStorage.clear(); } catch {}
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 20 s")), 20000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  } finally {
    clearTimeout(timer);
    while (mounted.length) {
      const m = mounted.pop();
      try { m.root.unmount(); } catch {}
      m.container.remove();
      m.client?.clear();
    }
    await sleep(20);
    document.body.innerHTML = "";
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m || "mismatch"}: expected ${y}, got ${x}`);
};
async function waitFor(pred, label, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v;
    try { v = pred(); } catch {}
    if (v) return v;
    await sleep(10);
  }
  throw new Error(`timed out waiting for: ${label}`);
}
const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const hrefOf = (a) => a?.getAttribute("href") ?? "";
const urlOf = (href) => new URL(href, "http://localhost");
const paramsOf = (href) => urlOf(href).searchParams;
const query = (search) => new URLSearchParams(search);

/** The hero, its tab row and its chips — found the way a reader finds them. */
const hero = () => document.querySelector('section[aria-label="Find your exam"]');
const tabRow = (label = "Exam groups") => document.querySelector(`[role="group"][aria-label="${label}"]`);
const tabs = (label) => [...(tabRow(label)?.querySelectorAll("a") ?? [])];
const tab = (name, label) => tabs(label).find((a) => text(a) === name);
const tabNames = (label) => tabs(label).map(text);
const currentTabs = (label) => tabs(label).filter((a) => a.getAttribute("aria-current") === "true").map(text);
const chips = (ctaTitle = HOME_COPY_EN.hero.ctaTitle) =>
  [...(hero()?.querySelectorAll("a") ?? [])].filter((a) => !tabRow()?.contains(a) && !tabRow("परीक्षा समूह")?.contains(a) && !text(a).includes(ctaTitle));
const chip = (name) => chips().find((a) => text(a) === name);
const chipNames = () => chips().map(text);
const activeChips = () => chips().filter((a) => a.getAttribute("aria-current") === "true").map(text);
/** [hero button, mobile relay button] — the same action twice, in DOM order. */
const ctas = (ctaTitle = HOME_COPY_EN.hero.ctaTitle) => [...document.querySelectorAll("a")].filter((a) => text(a).includes(ctaTitle));
const papers = () => document.querySelector('section[aria-label="Previous year papers"]');
const stored = () => ({
  exam: window.localStorage.getItem("mocksetu:preferred-exam"),
  group: window.localStorage.getItem("mocksetu:preferred-group"),
});

let lastLocation = null;
let lastNavigationType = null;
const LocationProbe = () => {
  lastLocation = useLocation();
  lastNavigationType = useNavigationType();
  return null;
};
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

/**
 * The real page, at `url`, over the fixture library and category list.
 * `exams` swaps the cached library; `libraryCached: false` leaves it out of
 * the cache, so the page fetches it (through db, which db.examsGate can hold
 * open); `freshCategories: false` keeps the category memo the previous mount
 * filled, as the next page of the same visit would find it; `realClusters`
 * switches on the real CycleCluster and CbtPreview (see SWITCHED).
 */
function mountPage({ url = "/", lang = "en", mode = "grouped", exams = EXAMS, libraryCached = true, freshCategories = true, realClusters = false } = {}) {
  db.mode = mode;
  // Every mount states it, so no step inherits the switch from another.
  globalThis.__homeRealClusters = realClusters;
  if (freshCategories) invalidateExamCategoryData();
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false } } });
  // The library is already in the cache (as after a visit to /marketplace): no fetch, no loading state.
  if (libraryCached) client.setQueryData(PUBLISHED_EXAMS_QUERY_KEY, exams);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const copy = lang === "hi" ? HOME_COPY_HI : HOME_COPY_EN;
  root.render(
    h(MemoryRouter, { initialEntries: [url], future: ROUTER_FUTURE },
      h(QueryClientProvider, { client }, h(HomeLanding, { lang, copy }), h(LocationProbe)))
  );
  mounted.push({ container, root, client });
}

/**
 * StudentHero alone, wired the way HomeLanding wires it — same helpers, same
 * arguments — so its tab links can be read for any context without the page.
 */
function HeroHarness({ selectedCategory = null, selectedGroupName = null, groupsKnown = true, groupTabs = TABS, picks, copy }) {
  const [params] = useSearchParams();
  const selectedGroup = selectedGroupName ? byName(selectedGroupName) : null;
  const context = { path: "/", params, selectedCategory, selectedGroup };
  return h(StudentHero, {
    exams: EXAMS,
    loading: false,
    categories: home.rankHomeCategoriesInGroup(EXAMS, selectedGroup, groupOf),
    selectedCategory,
    categoryHref: (category) => home.homeChipHref({ ...context, groupTabsShown: groupsKnown && groupTabs.length >= home.MIN_GROUP_TABS }, category),
    onSelectCategory: () => {},
    groupTabs,
    groupsKnown,
    selectedGroup,
    groupHref: (group) => home.homeGroupTabHref({ ...context, groupOf }, group),
    onSelectGroup: (group) => picks?.push(group),
    primaryExam: null,
    copy,
  });
}
function mountHero(url, props) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(h(MemoryRouter, { initialEntries: [url], future: ROUTER_FUTURE }, h(HeroHarness, props), h(LocationProbe)));
  mounted.push({ container, root });
}

/** A Storage-shaped object over a Map, and one that throws like Safari's private mode used to. */
function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}
const THROWING_STORAGE = {
  getItem() { throw new Error("SecurityError"); },
  setItem() { throw new Error("QuotaExceededError"); },
  removeItem() { throw new Error("SecurityError"); },
};
function withStorage(storage, fn) {
  const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    Object.defineProperty(globalThis, "localStorage", real);
  }
}

console.log("\nexam-groups-home.test.mjs");

// ─── MEMORY ─────────────────────────────────────────────────────────────────
console.log("\n1. memory");

await step("readPreferredGroup / rememberPreferredGroup round-trip under mocksetu:preferred-group", async () => {
  const storage = memoryStorage();
  withStorage(storage, () => {
    eq(home.readPreferredGroup(), null, "nothing remembered yet");
    home.rememberPreferredGroup("engineering");
    eq(home.readPreferredGroup(), "engineering", "read back");
    eq([...storage.map.keys()], ["mocksetu:preferred-group"], "its own key, nothing else written");
    home.rememberPreferredExam("SSC MTS");
    eq(home.readPreferredGroup(), "engineering", "the exam preference is a separate key");
    eq(home.readPreferredExam(), "SSC MTS", "and the group did not overwrite it");
    home.rememberPreferredGroup(null);
    eq(home.readPreferredGroup(), null, "null forgets");
    assert(!storage.map.has("mocksetu:preferred-group"), "forgetting removes the key rather than storing an empty value");
    eq(home.readPreferredExam(), "SSC MTS", "forgetting the group leaves the exam alone");
  });
});

await step("a storage that throws reads as no preference; one that is absent (SSR) too — neither throws", async () => {
  withStorage(THROWING_STORAGE, () => {
    eq(home.readPreferredGroup(), null, "read under a throwing storage");
    home.rememberPreferredGroup("ssc");
    home.rememberPreferredGroup(null);
  });
  withStorage(undefined, () => {
    eq(home.readPreferredGroup(), null, "read with no storage at all");
    home.rememberPreferredGroup("ssc");
  });
});

await step("the router-state mark: only { homeContext: true } counts", async () => {
  assert(home.isHomeContextNavigation(home.HOME_CONTEXT_STATE), "the mark itself");
  for (const other of [null, undefined, "homeContext", { homeContext: "yes" }, { from: "/marketplace" }]) {
    assert(!home.isHomeContextNavigation(other), `not a mark: ${JSON.stringify(other)}`);
  }
});

// ─── RANKING ────────────────────────────────────────────────────────────────
console.log("\n2. ranking");

await step("fixture slugs are what the SQL slug rule makes of the names", async () => {
  for (const g of GROUP_ROWS) eq(groups.slugifyGroup(g.name), g.slug, `slug of ${g.name}`);
});

await step("rankHomeCategoriesInGroup with no group is rankHomeCategories, unchanged", async () => {
  eq(home.rankHomeCategoriesInGroup(EXAMS, null, groupOf), home.rankHomeCategories(EXAMS), "All");
  eq(
    home.rankHomeCategories(EXAMS),
    ["SSC MTS", "SSC CGL", "SBI PO", "BITSAT", "GATE", "JEE Main", "NEET", "CAT", "UPSC"],
    "the existing ranking (SSC MTS pinned, flagships behind the live categories)"
  );
});

await step("inside a group: live categories first by volume, then only the group's own flagships", async () => {
  eq(home.rankHomeCategoriesInGroup(EXAMS, byName("Engineering"), groupOf), ["BITSAT", "GATE", "JEE Main"], "Engineering");
  eq(home.rankHomeCategoriesInGroup(EXAMS, byName("Banking & Insurance"), groupOf), ["SBI PO"], "Banking: no flagship of its own");
  eq(home.rankHomeCategoriesInGroup(EXAMS, byName("Medical"), groupOf), ["NEET"], "Medical: the flagship alone");
  eq(home.rankHomeCategoriesInGroup(EXAMS, byName("Law"), groupOf), [], "Law: nothing to offer");
});

await step("SSC MTS keeps its pin only where it is filed", async () => {
  eq(home.rankHomeCategoriesInGroup(EXAMS, byName("SSC"), groupOf), ["SSC MTS", "SSC CGL"], "first under SSC though CGL has three papers to its one");
  const engineering = home.rankHomeCategoriesInGroup(EXAMS, byName("Engineering"), groupOf);
  assert(!engineering.includes("SSC MTS"), "absent from Engineering");
  eq(engineering[0], "BITSAT", "Engineering opens on its own busiest category");
});

await step("homeGroupTabs: a group earns a tab through a paper or a flagship, in admin order", async () => {
  eq(TABS.map((g) => g.name), ["Engineering", "Medical", "Management", "Banking & Insurance", "SSC", "Civil Services"], "the tabs");
  // Law has a category but no paper and no flagship. Others is only reachable
  // through the paper with NO category — which has no chip to offer.
  const withUnknown = [...EXAMS, E("e-quiz", "Weekend Quiz", "Random Quiz")];
  eq(home.homeGroupTabs(withUnknown, GROUPS, groupOf).at(-1)?.name, "Others", "a category the admin list does not know earns Others its tab, last");
  eq(home.homeGroupTabs([], GROUPS, groupOf).map((g) => g.name), ["Engineering", "Medical", "Management", "SSC", "Civil Services"], "an empty library: the flagships alone");
  eq(home.homeGroupTabs(EXAMS, [], groupOf), [], "no groups (no migration): no tabs");
});

// ─── CONTEXT ────────────────────────────────────────────────────────────────
console.log("\n3. context");

const CATEGORIES = home.rankHomeCategories(EXAMS);
const resolve_ = (search, storedPrefs = {}, groupTabs = TABS) => {
  const r = home.resolveHomeContext({
    params: query(search),
    stored: { exam: storedPrefs.exam ?? null, group: storedPrefs.group ?? null },
    categories: CATEGORIES,
    groupTabs,
    groupOf,
  });
  return [r.selectedCategory, r.selectedGroup?.name ?? null];
};

await step("the exam: URL first, then storage, snapped onto a real chip", async () => {
  eq(resolve_("exam=ssc-mts"), ["SSC MTS", null], "from the URL");
  eq(resolve_("", { exam: "SSC MTS" }), ["SSC MTS", null], "from storage");
  eq(resolve_("exam=jee-main", { exam: "SSC MTS" }), ["JEE Main", null], "the URL beats storage");
  eq(resolve_("exam=no-such-exam"), [null, null], "an unknown slug is no context");
});

await step("the group: URL first, then storage, snapped onto a tab — and only while two or more tabs show", async () => {
  eq(resolve_("group=engineering"), [null, "Engineering"], "from the URL");
  eq(resolve_("group=Banking%20%26%20Insurance"), [null, "Banking & Insurance"], "any spelling of the name snaps");
  eq(resolve_("", { group: "ssc" }), [null, "SSC"], "from storage");
  eq(resolve_("group=medical", { group: "ssc" }), [null, "Medical"], "the URL beats storage");
  eq(resolve_("group=law"), [null, null], "a group with no tab on show is no context");
  eq(resolve_("group=ssc", {}, [byName("SSC")]), [null, null], "a single tab is no row, so no context");
  eq(resolve_("group=ssc", {}, []), [null, null], "no tabs (no migration) — no context");
});

await step("a link naming several groups opens on the first that has a tab; an empty ?group= still overrules storage", async () => {
  // The library writes both forms for a two-group filter.
  eq(resolve_("group=law,ssc"), [null, "SSC"], "comma form: Law has no tab, so SSC");
  eq(resolve_("group=xyz&group=medical"), [null, "Medical"], "repeated form: xyz names nothing, so Medical");
  eq(resolve_("group=ssc,engineering"), [null, "SSC"], "the link's order decides, not the admin's (Engineering sorts first)");
  eq(resolve_("group=law,ssc", { group: "engineering" }), [null, "SSC"], "and it beats a remembered group, as one slug does");
  // Stated but empty is still stated: the URL overrules what was remembered.
  eq(resolve_("group=", { group: "ssc" }), [null, null], "?group= with nothing after it: the remembered SSC stays out");
  eq(resolve_("group=,", { group: "ssc" }), [null, null], "?group=, names nothing either");
  eq(resolve_("group=", { exam: "GATE", group: "engineering" }), ["GATE", null], "it overrules the group only: the remembered exam still applies");
  eq(resolve_("exam=", { exam: "SSC MTS" }), [null, null], "the rule an empty ?exam= has always followed");
});

await step("a remembered group that names no tab — renamed, deleted, or with nothing to offer — is no context", async () => {
  eq(resolve_("", { group: "law" }), [null, null], "Law has a category but nothing to offer, so no tab");
  eq(resolve_("", { group: "engineering-and-tech" }), [null, null], "a slug left behind by a rename");
  eq(resolve_("", { exam: "GATE", group: "law" }), ["GATE", null], "the remembered exam still applies on its own");
});

await step("an exam inside the group keeps both", async () => {
  eq(resolve_("group=ssc&exam=ssc-mts"), ["SSC MTS", "SSC"], "both from the URL");
  eq(resolve_("group=ssc", { exam: "SSC MTS" }), ["SSC MTS", "SSC"], "group from the URL, exam from storage");
});

await step("an exam outside the group: what the URL states wins, and between equals the exam wins", async () => {
  eq(resolve_("group=engineering", { exam: "SSC MTS" }), [null, "Engineering"], "a shared ?group= beats a remembered exam");
  eq(resolve_("exam=ssc-mts", { group: "engineering" }), ["SSC MTS", null], "a shared ?exam= beats a remembered group");
  eq(resolve_("exam=ssc-mts&group=engineering"), ["SSC MTS", null], "both in the URL: the exam");
  eq(resolve_("", { exam: "SSC MTS", group: "engineering" }), ["SSC MTS", null], "both remembered: the exam");
});

// ─── LINKS (pure) ───────────────────────────────────────────────────────────
console.log("\n4. links");

/** The chip link exactly as HomeLanding built it before groups existed. */
function legacyChipHref(path, search, selectedCategory, category) {
  const next = category === selectedCategory ? null : category;
  const params = new URLSearchParams(search);
  if (next) params.set("exam", home.slugifyCategory(next));
  else params.delete("exam");
  const q = params.toString();
  return q ? `${path}?${q}` : path;
}

await step("with no tabs on show a chip link is byte-for-byte the one the page built before groups", async () => {
  const cases = [
    ["/", "", null, "SSC MTS"],
    ["/", "utm_source=newsletter", null, "JEE Main"],
    ["/", "exam=ssc-mts&utm_source=x", "SSC MTS", "SSC MTS"],
    ["/hindi", "exam=ssc-mts", "SSC MTS", "NEET"],
    ["/", "group=engineering&utm_campaign=y", null, "GATE"],
  ];
  for (const [path, search, selected, category] of cases) {
    const now = home.homeChipHref(
      { path, params: query(search), selectedCategory: selected, selectedGroup: null, groupTabsShown: false },
      category
    );
    eq(now, legacyChipHref(path, search, selected, category), `chip ${category} at ${path}?${search}`);
  }
});

await step("with tabs on show a chip writes the group it sits under, and drops a ?group= naming no tab", async () => {
  const ssc = byName("SSC");
  const fromStorage = home.homeChipHref({ path: "/", params: query("utm_source=x"), selectedCategory: null, selectedGroup: ssc, groupTabsShown: true }, "SSC CGL");
  eq(Object.fromEntries(paramsOf(fromStorage)), { utm_source: "x", exam: "ssc-cgl", group: "ssc" }, "a group that came from storage is written in");
  const deselect = home.homeChipHref({ path: "/", params: query("group=ssc&exam=ssc-mts"), selectedCategory: "SSC MTS", selectedGroup: ssc, groupTabsShown: true }, "SSC MTS");
  eq(deselect, "/?group=ssc", "the active chip deselects, the group stays");
  const stale = home.homeChipHref({ path: "/", params: query("group=law&utm_source=x"), selectedCategory: null, selectedGroup: null, groupTabsShown: true }, "GATE");
  eq(Object.fromEntries(paramsOf(stale)), { utm_source: "x", exam: "gate" }, "a ?group= with no tab is not carried");
});

await step("a tab under All keeps an ?exam= the page could not read; under a group it goes", async () => {
  const context = { path: "/", params: query("exam=sbi-so&utm_source=x"), selectedCategory: null, selectedGroup: null, groupOf };
  eq(home.homeGroupTabHref(context, null), "/?exam=sbi-so&utm_source=x", "All contradicts no exam");
  eq(Object.fromEntries(paramsOf(home.homeGroupTabHref(context, byName("SSC")))), { utm_source: "x", group: "ssc" }, "a group cannot vouch for it");
});

await step("homeBrowseHref: the library filtered to the exam, else the group, else everything", async () => {
  eq(home.homeBrowseHref("SBI PO", byName("Banking & Insurance")), "/marketplace?category=SBI%20PO", "the exam wins");
  eq(home.homeBrowseHref(null, byName("Banking & Insurance")), "/marketplace?group=banking-insurance", "the group");
  eq(home.homeBrowseHref(null, null), "/marketplace", "everything");
});

await step("the system group “Others” is never a name in a sentence: the button says “other exams”", async () => {
  const others = byName("Others");
  eq(home.homeBrowseLabel(HOME_COPY_EN.hero, null, others), "Browse other exams", "English");
  eq(home.homeBrowseLabel(HOME_COPY_HI.hero, null, others), "अन्य परीक्षाएँ देखें", "Hindi");
  eq(home.homeBrowseLabel(HOME_COPY_EN.hero, null, groups.othersStandIn()), "Browse other exams", "the stand-in the read appends when nothing is filed there");
  eq(home.homeBrowseLabel(HOME_COPY_EN.hero, null, byName("Engineering")), "Browse Engineering exams", "every other group by its name");
  eq(home.homeBrowseLabel(HOME_COPY_EN.hero, "GATE", byName("Engineering")), "Browse GATE papers", "a chosen exam outranks its group");
  eq(home.homeBrowseHref(null, others), "/marketplace?group=others", "and it opens the library's own Others filter");
});

await step("both languages carry the new hero strings", async () => {
  eq([HOME_COPY_EN.hero.groupsAll, HOME_COPY_EN.hero.groupsAria, HOME_COPY_EN.hero.browseGroup("Engineering")], ["All", "Exam groups", "Browse Engineering exams"], "English");
  eq([HOME_COPY_HI.hero.groupsAll, HOME_COPY_HI.hero.groupsAria, HOME_COPY_HI.hero.browseGroup("Engineering")], ["सभी", "परीक्षा समूह", "Engineering की परीक्षाएँ देखें"], "Hindi");
});

// ─── LINKS (rendered StudentHero) ───────────────────────────────────────────
console.log("\n5. StudentHero tabs");

await step("All first, then the tabs in admin order; All is current while no group is chosen", async () => {
  mountHero("/", {});
  await waitFor(() => tabRow(), "the tab row");
  eq(tabNames(), ["All", "Engineering", "Medical", "Management", "Banking & Insurance", "SSC", "Civil Services"], "tab order");
  eq(currentTabs(), ["All"], "aria-current");
  assert(tabRow().classList.contains("overflow-x-auto") && tabRow().classList.contains("no-scrollbar"), "the row scrolls sideways with no scrollbar");
  assert(tabRow().firstElementChild.className.includes("w-max"), "one row: the inner strip is as wide as its tabs, never wrapped at phone width");
  for (const a of tabs()) assert(a.className.includes("h-8") && a.className.includes("whitespace-nowrap"), `tab “${text(a)}” is a short, unbroken pill`);
});

await step("a tab sets ?group= and drops an exam outside it, keeps one inside; campaign params ride along", async () => {
  mountHero("/?exam=ssc-mts&utm_source=newsletter", { selectedCategory: "SSC MTS" });
  await waitFor(() => tabRow(), "the tab row");
  const engineering = paramsOf(hrefOf(tab("Engineering")));
  eq(engineering.get("group"), "engineering", "Engineering sets its slug");
  eq(engineering.get("exam"), null, "SSC MTS is not an Engineering exam: dropped");
  eq(engineering.get("utm_source"), "newsletter", "utm rides along");
  const ssc = paramsOf(hrefOf(tab("SSC")));
  eq([ssc.get("group"), ssc.get("exam"), ssc.get("utm_source")], ["ssc", "ssc-mts", "newsletter"], "SSC keeps SSC MTS");
  const all = paramsOf(hrefOf(tab("All")));
  eq([all.get("group"), all.get("exam"), all.get("utm_source")], [null, "ssc-mts", "newsletter"], "All: no ?group=, the exam stays");
  assert(hrefOf(tab("Engineering")).startsWith("/?"), "the tabs stay on the home page");
});

await step("the active tab's link carries no ?group= (a second tap is All); All carries none either", async () => {
  mountHero("/?group=ssc&exam=ssc-mts&utm_source=newsletter", { selectedCategory: "SSC MTS", selectedGroupName: "SSC" });
  await waitFor(() => tabRow(), "the tab row");
  eq(currentTabs(), ["SSC"], "SSC is the current tab, and the only one");
  const again = paramsOf(hrefOf(tab("SSC")));
  eq([again.get("group"), again.get("exam"), again.get("utm_source")], [null, "ssc-mts", "newsletter"], "tapping SSC again");
  eq(paramsOf(hrefOf(tab("All"))).get("group"), null, "All");
  const bank = paramsOf(hrefOf(tab("Banking & Insurance")));
  eq([bank.get("group"), bank.get("exam")], ["banking-insurance", null], "another group still switches, dropping SSC MTS");
  eq(chipNames(), ["SSC MTS", "SSC CGL"], "the chips are SSC's");
  eq(paramsOf(hrefOf(chip("SSC CGL"))).get("group"), "ssc", "a chip keeps the tab it sits under");
});

await step("a tab tap navigates in place (replace, marked), and hands the group to onSelectGroup", async () => {
  const picks = [];
  mountHero("/?exam=ssc-mts&utm_source=newsletter", { selectedCategory: "SSC MTS", picks });
  await waitFor(() => tabRow(), "the tab row");
  tab("Engineering").click();
  await waitFor(() => query(lastLocation?.search).get("group") === "engineering", "the URL to carry ?group=engineering");
  eq(query(lastLocation.search).get("exam"), null, "?exam= dropped");
  eq(query(lastLocation.search).get("utm_source"), "newsletter", "utm kept");
  assert(home.isHomeContextNavigation(lastLocation.state), "the navigation carries the home-context mark");
  eq(lastNavigationType, "REPLACE", "the tab replaces the history entry: Back leaves the page instead of replaying taps");
  eq(picks.map((g) => g?.name ?? "All"), ["Engineering"], "onSelectGroup got the group");
  // The harness holds SSC MTS as the chosen exam, so pick another chip.
  chip("SBI PO").click();
  await waitFor(() => query(lastLocation?.search).get("exam") === "sbi-po", "a chip tap");
  assert(home.isHomeContextNavigation(lastLocation.state), "chip taps carry the mark too");
  eq(lastNavigationType, "REPLACE", "and replace the entry too");
});

await step("no row before the migration (groupsKnown false), nor with a single group — the chips are untouched", async () => {
  mountHero("/?utm_source=newsletter", { groupsKnown: false });
  await waitFor(() => chips().length > 0, "the chips");
  assert(!tabRow(), "no tab row before the migration");
  assert(!chips().some((a) => text(a) === "All"), "no All anywhere");
  eq(chipNames().slice(0, 4), ["SSC MTS", "SSC CGL", "SBI PO", "BITSAT"], "the chips are the full ranking");
  assert(!chips().some((a) => paramsOf(hrefOf(a)).has("group")), "no chip writes ?group=");
  for (const m of mounted.splice(0)) { m.root.unmount(); m.container.remove(); }

  mountHero("/", { groupTabs: [byName("SSC")] });
  await waitFor(() => chips().length > 0, "the chips");
  assert(!tabRow(), "one group is no choice: no row");
});

await step("the system group's tab is the translated word; every other tab is the admin's name as written", async () => {
  mountHero("/", { groupTabs: [...TABS, byName("Others")] });
  await waitFor(() => tabRow(), "the tab row");
  eq(tabNames().at(-1), "Others", "English, last");
  eq(paramsOf(hrefOf(tab("Others"))).get("group"), "others", "its link carries the real slug");
  for (const m of mounted.splice(0)) { m.root.unmount(); m.container.remove(); }

  // The stand-in (nothing filed under Others, so the read carried no row for it) reads the same.
  mountHero("/", { groupTabs: [...TABS, groups.othersStandIn()], copy: HOME_COPY_HI.hero });
  await waitFor(() => tabRow("परीक्षा समूह"), "the Hindi tab row");
  eq(
    tabNames("परीक्षा समूह"),
    ["सभी", "Engineering", "Medical", "Management", "Banking & Insurance", "SSC", "Civil Services", "अन्य"],
    "Hindi: सभी and अन्य translated, the admin's names as written"
  );
});

// ─── PAGE (the real HomeLanding) ────────────────────────────────────────────
console.log("\n6. the home page");

await step("migration not pasted: no tabs, and the chips and the button are what they were", async () => {
  mountPage({ url: "/?utm_source=newsletter", mode: "flat" });
  await waitFor(() => db.reads.filter((r) => r.table === "exam_categories").length >= 2, "the grouped read to fail and the flat one to run");
  await waitFor(() => chips().length > 0, "the chips");
  await sleep(60);
  assert(!tabRow(), "no tab row");
  eq(chipNames().slice(0, 4), ["SSC MTS", "SSC CGL", "SBI PO", "BITSAT"], "the chips");
  eq(hrefOf(chip("SSC MTS")), "/?utm_source=newsletter&exam=ssc-mts", "a chip link, as before");
  eq(hrefOf(ctas()[0]), "/exam/e-sbi-1/intro?from=home", "the button starts the newest mock");
  assert(![...document.querySelectorAll("a")].some((a) => paramsOf(hrefOf(a)).has("group")), "nothing on the page links with ?group=");
});

await step("migration pasted: the tabs arrive in admin order, and only groups with something to offer", async () => {
  mountPage({ url: "/" });
  await waitFor(() => tabRow(), "the tab row");
  eq(tabNames(), ["All", "Engineering", "Medical", "Management", "Banking & Insurance", "SSC", "Civil Services"], "tabs");
  eq(currentTabs(), ["All"], "All is current");
});

await step("tapping a tab: URL and memory move together; chips, button and shelf follow the group", async () => {
  // Remembered too, so the tab has to forget it, not merely leave it out of the URL.
  window.localStorage.setItem("mocksetu:preferred-exam", "SSC MTS");
  mountPage({ url: "/?exam=ssc-mts&utm_source=newsletter" });
  await waitFor(() => tabRow(), "the tab row");
  eq(activeChips(), ["SSC MTS"], "SSC MTS is the chosen exam");
  tab("Engineering").click();
  await waitFor(() => tab("Engineering")?.getAttribute("aria-current") === "true", "Engineering current");
  const params = query(lastLocation.search);
  eq([params.get("group"), params.get("exam"), params.get("utm_source")], ["engineering", null, "newsletter"], "the URL");
  eq(stored(), { exam: null, group: "engineering" }, "the sticky preferences follow the URL");
  eq(chipNames(), ["BITSAT", "GATE", "JEE Main"], "Engineering's chips");
  eq(activeChips(), [], "no exam chosen");
  eq(hrefOf(ctas()[0]), "/exam/e-bitsat-1/intro?from=home", "the button starts the group's newest mock");
  assert(text(ctas()[0]).includes("BITSAT Mock 1"), "and names it");
  assert(text(papers()).includes("Previous year papers — Engineering"), `the shelf is Engineering's: ${text(papers()).slice(0, 80)}`);
  const viewAll = [...papers().querySelectorAll("a")].find((a) => text(a).startsWith("View all"));
  eq(hrefOf(viewAll), "/marketplace?group=engineering&type=pyq", "the shelf's library link");
  eq(text(viewAll), "View all Engineering papers in the library", "and its words");
  assert(!text(papers()).includes("SBI PO"), "no paper from outside the group");
});

await step("tapping the active tab again is All: the group leaves the URL and the memory", async () => {
  window.localStorage.setItem("mocksetu:preferred-group", "engineering");
  mountPage({ url: "/?group=engineering" });
  await waitFor(() => tab("Engineering")?.getAttribute("aria-current") === "true", "Engineering current");
  tab("Engineering").click();
  await waitFor(() => tab("All")?.getAttribute("aria-current") === "true", "All current");
  eq(query(lastLocation.search).get("group"), null, "no ?group=");
  eq(stored().group, null, "the sticky group is forgotten");
  eq(chipNames().slice(0, 4), ["SSC MTS", "SSC CGL", "SBI PO", "BITSAT"], "every exam's chips again");
});

await step("a remembered group and exam reopen the page, and the remembered chip can be deselected", async () => {
  window.localStorage.setItem("mocksetu:preferred-group", "ssc");
  window.localStorage.setItem("mocksetu:preferred-exam", "SSC MTS");
  mountPage({ url: "/" });
  await waitFor(() => tab("SSC")?.getAttribute("aria-current") === "true", "SSC current, from storage");
  eq(activeChips(), ["SSC MTS"], "SSC MTS chosen, from storage");
  eq(hrefOf(ctas()[0]), "/exam/e-mts-1/intro?from=home", "the button starts SSC MTS");
  // The bug this design closes: the URL loses ?exam=, and storage must not put it back.
  chip("SSC MTS").click();
  await waitFor(() => activeChips().length === 0, "SSC MTS deselected");
  eq(lastLocation.search, "?group=ssc", "the URL keeps the group that came from storage, and only that");
  eq(stored(), { exam: null, group: "ssc" }, "memory: the exam forgotten, the group kept");
  eq(currentTabs(), ["SSC"], "still on SSC");
  eq(hrefOf(ctas()[0]), "/exam/e-cgl-1/intro?from=home", "the button now starts the group's newest mock");
});

await step("a chip under a shared ?group= remembers the group with the exam", async () => {
  mountPage({ url: "/?group=engineering" });
  await waitFor(() => tab("Engineering")?.getAttribute("aria-current") === "true", "Engineering current");
  eq(stored(), { exam: null, group: null }, "opening a link remembers nothing");
  chip("GATE").click();
  await waitFor(() => activeChips().includes("GATE"), "GATE chosen");
  eq([query(lastLocation.search).get("exam"), query(lastLocation.search).get("group")], ["gate", "engineering"], "the URL");
  eq(stored(), { exam: "GATE", group: "engineering" }, "the next visit opens on this page");
});

await step("after a tap the URL holds even when storage refuses the write", async () => {
  window.localStorage.setItem("mocksetu:preferred-group", "ssc");
  window.localStorage.setItem("mocksetu:preferred-exam", "SSC MTS");
  mountPage({ url: "/" });
  // The exam resolves from the library alone; the group needs the category
  // list too. Tap only once both are on the page, as a visitor sees them.
  await waitFor(() => tab("SSC")?.getAttribute("aria-current") === "true", "SSC current, from storage");
  await waitFor(() => activeChips().includes("SSC MTS"), "SSC MTS chosen, from storage");
  const proto = window.Storage.prototype;
  const realRemove = proto.removeItem;
  proto.removeItem = function () { throw new Error("SecurityError"); };
  try {
    chip("SSC MTS").click();
    await waitFor(() => lastLocation.search === "?group=ssc", "the deselect to reach the URL");
  } finally {
    proto.removeItem = realRemove;
  }
  eq(stored().exam, "SSC MTS", "the write did not land (the premise)");
  await waitFor(() => activeChips().length === 0, "the page to follow the URL, not the stale preference");
  eq(currentTabs(), ["SSC"], "still on SSC");
});

await step("contradictions on the page: a shared link beats what was remembered", async () => {
  window.localStorage.setItem("mocksetu:preferred-exam", "SSC MTS");
  mountPage({ url: "/?group=engineering" });
  await waitFor(() => tab("Engineering")?.getAttribute("aria-current") === "true", "Engineering current");
  eq(activeChips(), [], "the remembered SSC MTS does not ride into Engineering");
  for (const m of mounted.splice(0)) { m.root.unmount(); m.container.remove(); m.client.clear(); }

  window.localStorage.clear();
  window.localStorage.setItem("mocksetu:preferred-group", "engineering");
  mountPage({ url: "/?exam=ssc-mts" });
  await waitFor(() => tabRow(), "the tab row");
  await waitFor(() => activeChips().includes("SSC MTS"), "SSC MTS chosen");
  eq(currentTabs(), ["All"], "the remembered Engineering gives way");
});

await step("a group with only a flagship: the button browses the group in the library, and says so", async () => {
  mountPage({ url: "/?group=medical" });
  await waitFor(() => tab("Medical")?.getAttribute("aria-current") === "true", "Medical current");
  eq(chipNames(), ["NEET"], "the flagship is its chip");
  const [heroCta, relayCta] = ctas();
  eq(hrefOf(heroCta), "/marketplace?group=medical", "the hero button");
  assert(text(heroCta).includes("Browse Medical exams"), `its label: ${text(heroCta)}`);
  eq(hrefOf(relayCta), hrefOf(heroCta), "the mobile relay goes where the hero button goes");
  assert(text(relayCta).includes("Browse Medical exams"), `the relay's label: ${text(relayCta)}`);
  assert(!papers(), "no papers, no shelf");
});

await step("the Hindi page: सभी, Hindi labels, and links that stay on /hindi", async () => {
  mountPage({ url: "/hindi?group=medical", lang: "hi" });
  await waitFor(() => tabRow("परीक्षा समूह"), "the Hindi tab row");
  eq(tabNames("परीक्षा समूह")[0], "सभी", "the All tab");
  eq(hrefOf(tab("सभी", "परीक्षा समूह")), "/hindi", "All leads to /hindi");
  eq(urlOf(hrefOf(tab("SSC", "परीक्षा समूह"))).pathname, "/hindi", "a group tab stays on /hindi");
  assert(text(ctas(HOME_COPY_HI.hero.ctaTitle)[0]).includes("Medical की परीक्षाएँ देखें"), "the Hindi browse label");
});

await step("the tab row waits for the library: none while the papers load, then every tab at once", async () => {
  let release = () => {};
  db.examsGate = new Promise((r) => { release = r; });
  try {
    mountPage({ url: "/?group=engineering", libraryCached: false });
    await waitFor(() => db.reads.some((r) => r.table === "exam_categories"), "the category read");
    await waitFor(() => chips().length > 0, "the chips");
    await sleep(80);
    assert(!tabRow(), "no row yet, though the groups are known: which of them earn a tab depends on the papers");
    assert(hero().querySelector("button[disabled]"), "the button is still waiting for the papers too");
    release();
    await waitFor(() => tabRow(), "the row, once the papers arrive");
    eq(tabNames(), ["All", "Engineering", "Medical", "Management", "Banking & Insurance", "SSC", "Civil Services"], "the whole row in one go");
    eq(currentTabs(), ["Engineering"], "and the shared ?group= is on its tab in the same render");
  } finally {
    release();
  }
});

await step("a remembered group with no tab any more: the page opens on All, and the next tap forgets it", async () => {
  window.localStorage.setItem("mocksetu:preferred-group", "law");
  mountPage({ url: "/" });
  await waitFor(() => tabRow(), "the tab row");
  eq(currentTabs(), ["All"], "All — never a filter the visitor can neither see nor undo");
  eq(chipNames().slice(0, 4), ["SSC MTS", "SSC CGL", "SBI PO", "BITSAT"], "every exam's chips");
  chip("SBI PO").click();
  await waitFor(() => activeChips().includes("SBI PO"), "SBI PO chosen");
  eq(lastLocation.search, "?exam=sbi-po", "the URL never names the stale group");
  eq(stored(), { exam: "SBI PO", group: null }, "and the tap forgets it");
});

await step("under a group the button starts its newest MOCK, even below a newer previous-year paper", async () => {
  mountPage({ url: "/?group=banking-insurance" });
  await waitFor(() => tab("Banking & Insurance")?.getAttribute("aria-current") === "true", "Banking & Insurance current");
  eq(hrefOf(ctas()[0]), "/exam/e-sbi-1/intro?from=home", "SBI PO Mock 1, not the 2024 paper listed above it");
  assert(text(papers()).includes("Previous year papers — Banking & Insurance"), `the shelf keeps the previous-year paper: ${text(papers()).slice(0, 80)}`);
  const viewAll = [...papers().querySelectorAll("a")].find((a) => text(a).startsWith("View all"));
  eq(hrefOf(viewAll), "/marketplace?group=banking-insurance&type=pyq", "the shelf's library link");
});

/** The fixture library plus a paper whose category the admin list does not know: it files under "Others". */
const WITH_UNKNOWN = [...EXAMS, E("e-quiz", "Weekend Quiz", "Random Quiz")];
/** Nothing to start under "Others": UPSC left unfiled (so it reads as Others), the uncategorised paper gone. */
const UPSC_UNFILED = CATEGORY_ROWS.map((c) => (c.name === "UPSC" ? { ...c, group_id: null } : c));
const NO_UNCATEGORISED = EXAMS.filter((e) => e.exam_category !== null);
/** What a sentence makes of the system group's name when it takes it as one. */
const OTHERS_AS_A_NAME = /Others (papers|exams)|— Others/;

await step("the system group “Others”: its tab, shelf and button say “other exams”, never “Others exams”", async () => {
  mountPage({ url: "/?group=others", exams: WITH_UNKNOWN });
  await waitFor(() => tab("Others")?.getAttribute("aria-current") === "true", "Others current");
  eq(tabNames().at(-1), "Others", "the tab, last");
  eq(chipNames(), ["Random Quiz"], "the category the admin list does not know");
  // A paper with no category is filed under Others too (the library's own
  // ?group=others lists it), so as the newer mock it is what the button starts.
  eq(hrefOf(ctas()[0]), "/exam/e-untagged/intro?from=home", "the button");
  const shelf = papers();
  assert(text(shelf).includes("Latest mock tests — other exams"), `the shelf's title: ${text(shelf).slice(0, 80)}`);
  assert(text(shelf).includes(HOME_COPY_EN.papers.subtitleFallbackOthers), "its subtitle");
  const viewAll = [...shelf.querySelectorAll("a")].find((a) => text(a).startsWith("View all"));
  eq(text(viewAll), "View all papers for other exams in the library", "its library link's words");
  eq(hrefOf(viewAll), "/marketplace?group=others", "and where it goes");
  assert(!OTHERS_AS_A_NAME.test(`${text(hero())} ${text(shelf)}`), "no sentence takes “Others” as a name");
  for (const m of mounted.splice(0)) { m.root.unmount(); m.container.remove(); m.client.clear(); }

  // Nothing to start: both buttons browse the group, in the same words.
  db.categoryRows = UPSC_UNFILED;
  mountPage({ url: "/?group=others", exams: NO_UNCATEGORISED });
  await waitFor(() => tab("Others")?.getAttribute("aria-current") === "true", "Others current");
  eq(chipNames(), ["UPSC"], "the unfiled flagship is its chip");
  const [heroCta, relayCta] = ctas();
  eq([hrefOf(heroCta), hrefOf(relayCta)], ["/marketplace?group=others", "/marketplace?group=others"], "both buttons browse Others");
  assert(text(heroCta).includes("Browse other exams") && text(relayCta).includes("Browse other exams"), `their label: ${text(heroCta)}`);
});

await step("the system group “Others” on the Hindi page: अन्य on the tab, “अन्य परीक्षाएँ” wherever a sentence names it", async () => {
  mountPage({ url: "/hindi?group=others", lang: "hi", exams: WITH_UNKNOWN });
  await waitFor(() => tab("अन्य", "परीक्षा समूह")?.getAttribute("aria-current") === "true", "अन्य current");
  const shelf = papers();
  assert(text(shelf).includes("नवीनतम मॉक टेस्ट — अन्य परीक्षाएँ"), `the shelf's title: ${text(shelf).slice(0, 80)}`);
  assert(text(shelf).includes(HOME_COPY_HI.papers.subtitleFallbackOthers), "its subtitle");
  const viewAll = [...shelf.querySelectorAll("a")].find((a) => text(a) === HOME_COPY_HI.papers.viewAllOthers);
  eq(hrefOf(viewAll), "/marketplace?group=others", "the library link, in Hindi words");
  assert(!`${text(hero())} ${text(shelf)}`.includes("Others"), "the English word appears nowhere");
  for (const m of mounted.splice(0)) { m.root.unmount(); m.container.remove(); m.client.clear(); }

  db.categoryRows = UPSC_UNFILED;
  mountPage({ url: "/hindi?group=others", lang: "hi", exams: NO_UNCATEGORISED });
  await waitFor(() => tab("अन्य", "परीक्षा समूह")?.getAttribute("aria-current") === "true", "अन्य current");
  const [heroCta, relayCta] = ctas(HOME_COPY_HI.hero.ctaTitle);
  assert(text(heroCta).includes("अन्य परीक्षाएँ देखें") && text(relayCta).includes("अन्य परीक्षाएँ देखें"), `the Hindi browse label: ${text(heroCta)}`);
});

/** The cycle tile (CycleCluster's section), found by its label. */
const cycle = (copy = HOME_COPY_EN) => document.querySelector(`section[aria-label="${copy.cycle.eyebrow}"]`);
/** The tile's shelf card (its link into the library, title and note), or null when the tile is the season card. */
const shelfCard = (copy = HOME_COPY_EN) => {
  const link = [...(cycle(copy)?.querySelectorAll("a") ?? [])].find((a) => hrefOf(a).startsWith("/marketplace"));
  const card = link?.parentElement;
  return card ? { href: hrefOf(link), title: text(card.querySelector("h3")), note: text(card.querySelector("p")) } : null;
};
/** The CBT demo's "take the full mock" link. */
const fullMockLink = (copy = HOME_COPY_EN) =>
  [...(document.getElementById("cbt-preview")?.querySelectorAll("a") ?? [])].find((a) => text(a).includes(copy.cbt.cta));

await step("below the hero: the cycle tile is the group's shelf (bar SSC and Others), and the demo goes where the button goes", async () => {
  const remount = (options) => {
    for (const m of mounted.splice(0)) { m.root.unmount(); m.container.remove(); m.client.clear(); }
    mountPage({ ...options, realClusters: true });
  };

  // A group tab and no exam: the group's shelf, in words that fit a whole group.
  remount({ url: "/?group=engineering" });
  await waitFor(() => tab("Engineering")?.getAttribute("aria-current") === "true", "Engineering current");
  eq(
    shelfCard(),
    {
      href: "/marketplace?group=engineering",
      title: "Every Engineering paper, one shelf.",
      note: "Mocks and previous year papers for every Engineering exam, in one place.",
    },
    "Engineering's shelf: the library's own ?group= filter, and the group's note, not the one-exam note"
  );
  eq(hrefOf(fullMockLink()), "/exam/e-bitsat-1/intro?from=home", "a paper to start: the demo starts the group's newest mock");
  eq(hrefOf(fullMockLink()), hrefOf(ctas()[0]), "the paper the hero's button starts");

  // An exam chosen: its shelf keeps the exam's note, which is true there.
  remount({ url: "/?group=medical&exam=neet" });
  await waitFor(() => tab("Medical")?.getAttribute("aria-current") === "true" && activeChips().includes("NEET"), "Medical current, NEET chosen");
  eq(
    shelfCard(),
    { href: "/marketplace?category=NEET", title: "Every NEET paper, one shelf.", note: HOME_COPY_EN.cycle.shelfNote },
    "NEET's shelf"
  );
  // Nothing to start, so the demo's link browses, and exactly where the button does.
  eq(hrefOf(fullMockLink()), home.homeBrowseHref("NEET", byName("Medical")), "no NEET paper: homeBrowseHref(exam, group)");
  eq(hrefOf(fullMockLink()), hrefOf(ctas()[0]), "the hero button's address");

  remount({ url: "/?group=medical" });
  await waitFor(() => tab("Medical")?.getAttribute("aria-current") === "true", "Medical current");
  eq(shelfCard()?.href, "/marketplace?group=medical", "Medical's shelf");
  eq(hrefOf(fullMockLink()), home.homeBrowseHref(null, byName("Medical")), "no Medical paper: homeBrowseHref(null, group)");
  eq(hrefOf(fullMockLink()), hrefOf(ctas()[0]), "the hero button's address");

  // SSC (the season the card counts down to) and the catch-all keep the season card.
  for (const [url, exams, name] of [["/?group=ssc", EXAMS, "SSC"], ["/?group=others", WITH_UNKNOWN, "Others"]]) {
    remount({ url, exams });
    await waitFor(() => tab(name)?.getAttribute("aria-current") === "true", `${name} current`);
    eq(shelfCard(), null, `${name}: no shelf`);
    assert([...cycle().querySelectorAll("a")].some((a) => hrefOf(a) === "/ssc-mts"), `${name}: the season card, with its link to the cycle page`);
    assert(text(cycle()).includes(HOME_COPY_EN.cycle.mtsBadge), `${name}: and its badge`);
    assert(!text(cycle()).includes("Others"), `${name}: no sentence on the tile takes “Others” as a name: ${text(cycle()).slice(0, 120)}`);
    eq(hrefOf(fullMockLink()), hrefOf(ctas()[0]), `${name}: the demo starts what the hero's button starts`);
  }

  // The Hindi page: the group's own note, not "ठीक उसी परीक्षा के लिए" (for exactly that one exam).
  remount({ url: "/hindi?group=engineering", lang: "hi" });
  await waitFor(() => tab("Engineering", "परीक्षा समूह")?.getAttribute("aria-current") === "true", "Engineering current, in Hindi");
  eq(
    shelfCard(HOME_COPY_HI),
    {
      href: "/marketplace?group=engineering",
      title: "हर Engineering पेपर, एक ही शेल्फ पर।",
      note: "हर Engineering परीक्षा के मॉक और पिछले वर्षों के पेपर, एक ही जगह।",
    },
    "Engineering's shelf on /hindi"
  );
});

await step("one shared read: the page asks for the category list once, through the memo the library shares", async () => {
  mountPage({ url: "/?group=ssc" });
  await waitFor(() => tab("SSC")?.getAttribute("aria-current") === "true", "SSC current");
  await sleep(60);
  eq(db.reads.map((r) => r.table), ["exam_categories"], "one read; the papers came from the library's cache");
  assert(db.reads[0].columns.includes("exam_groups("), "the grouped read, groups embedded rather than asked for separately");
  for (const m of mounted.splice(0)) { m.root.unmount(); m.container.remove(); m.client.clear(); }

  // The next page of the same visit (the library, or this page again) pays nothing.
  mountPage({ url: "/?group=ssc", freshCategories: false });
  await waitFor(() => tab("SSC")?.getAttribute("aria-current") === "true", "SSC current again");
  await sleep(60);
  eq(db.reads.length, 1, "no second read inside the memo's window");
});

// ─── Results ────────────────────────────────────────────────────────────────
console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
try { rmSync(OUT, { force: true }); } catch {}
window.close();
process.exit(failed > 0 ? 1 : 0);
