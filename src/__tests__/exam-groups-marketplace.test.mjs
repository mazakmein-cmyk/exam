/**
 * exam-groups-marketplace.test.mjs — the exam library's two-level group filter.
 *
 *   [1] options: published counts, an unknown category under "Others",
 *       a selected group or category kept even with nothing published
 *   [2] the predicate: nothing selected, group only, category only, both;
 *       one group lookup per category text in a pass, not one per paper
 *   [3] what a tick does: group row, untick inside a ticked group, collapse
 *       back into the slug (never over papers that have no row), the
 *       trigger label, the search
 *   [4] ExamGroupPicker in jsdom: rows and counts, drill-in, back, search,
 *       keyboard (Right / Backspace / Enter / Escape, level two by keys
 *       alone, Enter on a focused chevron), trigger labels
 *   [5] the REAL library page (src/pages/Marketplace.tsx) over a fake
 *       Supabase: ?group= filters the grid and is written back, old
 *       ?category= links keep working, a database without the migration keeps
 *       the flat dropdown, "Show all exams" clears every param in one go, a
 *       category read that fails or is slow, Back/forward and a navigation
 *       from elsewhere, a search typed while a filter write is pending
 *   [6] the creator's CategoryCombobox: group headings with nothing typed,
 *       the flat list while typing, no headings without the migration
 *
 * Harness: the one from admin-topics-panel.test.mjs (esbuild bundle of the
 * real sources; the Supabase client and the page's chrome stubbed in memory;
 * jsdom globals installed before React DOM loads). Skips with exit 0 when
 * esbuild is missing; runs [1]-[3] alone when only jsdom is.
 * Run: node src/__tests__/exam-groups-marketplace.test.mjs
 */

import { rmSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));

let build;
try {
  ({ build } = require("esbuild"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild)`);
  process.exit(0);
}
let JSDOM = null;
let jsdomMissing = null;
try {
  ({ JSDOM } = require("jsdom"));
} catch (e) {
  jsdomMissing = e?.message?.split("\n")[0] ?? String(e);
}

const PURE_OUT = resolve(ROOT, ".exam-groups-marketplace-test-pure.mjs");
const DOM_OUT = resolve(ROOT, ".exam-groups-marketplace-test-bundle.mjs");
const cleanBundles = () => {
  for (const file of [PURE_OUT, DOM_OUT]) {
    try { rmSync(file, { force: true }); } catch {}
  }
};
process.on("exit", cleanBundles);

// ─── Fixtures: the seed's shape, small ──────────────────────────────────────
const G = (id, name, slug, sort_order, is_system = false) => ({ id, name, slug, sort_order, is_system });
const ENG = G("g-eng", "Engineering", "engineering", 10);
const MED = G("g-med", "Medical", "medical", 20);
const BANK = G("g-bank", "Banking & Insurance", "banking-insurance", 40);
const SSC = G("g-ssc", "SSC", "ssc", 50);
const OTH = G("g-oth", "Others", "others", 1000, true);
/** Admin order, "Others" last: what useExamCategories() hands over. */
const GROUPS = [ENG, MED, BANK, SSC, OTH];

const CATEGORY_ROWS = [
  { id: "c1", name: "JEE Main", group_id: "g-eng" },
  { id: "c2", name: "JEE Advanced", group_id: "g-eng" },
  { id: "c3", name: "GATE", group_id: "g-eng" }, // nothing published
  { id: "c9", name: "NEET", group_id: "g-med" }, // nothing published: Medical has no paper
  { id: "c4", name: "SBI SO", group_id: "g-bank" },
  { id: "c5", name: "SSC MTS", group_id: "g-ssc" },
  { id: "c6", name: "SSC CGL", group_id: "g-ssc" }, // nothing published
  { id: "c7", name: "Others", group_id: "g-oth" },
  { id: "c8", name: "CAT", group_id: null }, // filed nowhere: reads as Others
];

const EXAM = (id, name, exam_category) => ({
  id, name, description: null, created_at: "2026-11-01T00:00:00Z", is_published: true,
  exam_category, user_id: "u1", paper_type: "mock", paper_year: null,
});
const EXAMS = [
  EXAM("e1", "JEE Main Mock 1", "JEE Main"),
  EXAM("e2", "JEE Main Shift 2", "JEE Main"),
  EXAM("e3", "JEE Advanced Paper 1", "JEE Advanced"),
  EXAM("e4", "SBI SO IT Officer", "SBI SO"),
  EXAM("e5", "SSC MTS Set 4", "SSC MTS"),
  EXAM("e6", "Agniveer Practice", "Agniveer"), // a category the admin list does not know
  EXAM("e7", "General Aptitude", null), // no category at all
  EXAM("e8", "CAT VARC Sectional", "CAT"),
];
const ALL_TITLES = EXAMS.map((e) => e.name).sort();
const titlesOf = (...ids) => EXAMS.filter((e) => ids.includes(e.id)).map((e) => e.name).sort();

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mounted = [];
let afterStep = async () => {};
async function step(name, fn) {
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
    await afterStep();
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m || "mismatch"}: expected ${y}, got ${x}`);
};

// ─── [1]-[3] the pure rules ─────────────────────────────────────────────────
await build({
  stdin: {
    contents: `export * from "@/lib/libraryGroupFilter"; export * from "@/lib/examGroups";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: PURE_OUT,
  alias: { "@": resolve(ROOT, "src") },
  logLevel: "error",
});
const P = await import(pathToFileURL(PURE_OUT).href);

const INDEX = P.buildCategoryGroupIndex(CATEGORY_ROWS, GROUPS);
const pickerGroups = (selectedGroups = [], selectedCategories = [], extra = {}) =>
  P.buildPickerGroups({
    examCategories: EXAMS.map((e) => e.exam_category),
    groups: GROUPS,
    index: INDEX,
    selectedGroups,
    selectedCategories,
    ...extra,
  });
const shape = (entries) =>
  entries.map((e) => ({ group: e.group.slug, count: e.count, categories: e.categories.map((c) => `${c.value}:${c.count}`) }));
const entryOf = (entries, slug) => entries.find((e) => e.group.slug === slug);
const matches = (exam, categories, groups) =>
  P.matchesLibraryGroupFilter(exam.exam_category, categories, groups, INDEX, GROUPS);
const passing = (categories, groups) => EXAMS.filter((e) => matches(e, categories, groups)).map((e) => e.id);

console.log("\nexam-groups-marketplace.test.mjs");
console.log("\n[1] the options come from what is published");

await step("counts per group and per category, in admin order; nothing offered with no paper behind it", async () => {
  eq(shape(pickerGroups()), [
    { group: "engineering", count: 3, categories: ["JEE Advanced:1", "JEE Main:2"] },
    { group: "banking-insurance", count: 1, categories: ["SBI SO:1"] },
    { group: "ssc", count: 1, categories: ["SSC MTS:1"] },
    { group: "others", count: 3, categories: ["Agniveer:1", "CAT:1"] },
  ], "Medical, GATE and SSC CGL have no published paper and must not be offered");
});

await step("an unknown category, a category filed nowhere, and an uncategorised paper all count under Others", async () => {
  const others = entryOf(pickerGroups(), "others");
  eq(others.count, 3, "Agniveer (unknown), CAT (group_id null) and the paper with no category");
  eq(others.categories.map((c) => c.value), ["Agniveer", "CAT"], "the uncategorised paper has no text to tick, so no row");
});

await step("the caller's category order is used inside a group (the library passes orderExamCategories)", async () => {
  const reversed = (names) => [...names].sort().reverse();
  eq(entryOf(pickerGroups([], [], { orderCategories: reversed }), "engineering").categories.map((c) => c.value), ["JEE Main", "JEE Advanced"]);
});

await step("a selected group or category stays on offer with nothing published, so it can be switched off", async () => {
  const entries = pickerGroups(["medical"], ["SSC CGL", "Law Entrance"]);
  eq(shape(entries), [
    { group: "engineering", count: 3, categories: ["JEE Advanced:1", "JEE Main:2"] },
    { group: "medical", count: 0, categories: [] },
    { group: "banking-insurance", count: 1, categories: ["SBI SO:1"] },
    { group: "ssc", count: 1, categories: ["SSC CGL:0", "SSC MTS:1"] },
    { group: "others", count: 3, categories: ["Agniveer:1", "CAT:1", "Law Entrance:0"] },
  ], "kept with a zero count; a link cannot invent papers");
});

await step("withOthersGroup: a list with no Others gets one, a list with one is untouched, an empty list stays empty", async () => {
  const withOthers = P.withOthersGroup([ENG, BANK]);
  eq(withOthers.map((g) => g.slug), ["engineering", "banking-insurance", "others"]);
  assert(withOthers[2].is_system, "the stand-in is the system group");
  assert(P.withOthersGroup(GROUPS) === GROUPS, "unchanged when Others is there");
  eq(P.withOthersGroup([]), [], "no groups known means no group filter at all");
  // And with the stand-in in place, an unknown category still has a home.
  const groups = P.withOthersGroup([ENG, BANK]);
  const index = P.buildCategoryGroupIndex(CATEGORY_ROWS, groups);
  eq(P.groupOfCategory("Agniveer", index, groups)?.slug, "others");
  assert(P.matchesLibraryGroupFilter("Agniveer", [], ["others"], index, groups), "and ?group=others finds it");
});

console.log("\n[2] the predicate");

await step("nothing selected passes every paper, uncategorised ones included", async () => {
  eq(passing([], []), EXAMS.map((e) => e.id));
});

await step("group only: every paper filed under it, unknown categories under Others", async () => {
  eq(passing([], ["engineering"]), ["e1", "e2", "e3"]);
  eq(passing([], ["others"]), ["e6", "e7", "e8"]);
  eq(passing([], ["engineering", "ssc"]), ["e1", "e2", "e3", "e5"]);
  eq(passing([], ["medical"]), [], "a group with nothing published matches nothing");
});

await step("category only: the exact category text, as the library has always matched", async () => {
  eq(passing(["SBI SO"], []), ["e4"]);
  eq(passing(["sbi so"], []), [], "canonicalising the casing is the page's job (canonicalizeCategories), not the predicate's");
});

await step("both: a paper passes on either half", async () => {
  eq(passing(["SBI SO"], ["engineering"]), ["e1", "e2", "e3", "e4"]);
  eq(passing(["JEE Main"], ["ssc"]), ["e1", "e2", "e5"]);
});

await step("one pass looks each category text up once: cachedGroupOf answers as groupOfCategory does, and the predicate takes it", async () => {
  // The library re-filters on every keystroke, and a category lookup
  // normalises text (NFKC, a Unicode regex). Count the index reads.
  class CountingMap extends Map {
    gets = 0;
    get(key) { this.gets++; return super.get(key); }
  }
  const index = new CountingMap(INDEX);
  const groupOf = P.cachedGroupOf(index, GROUPS);
  for (let pass = 0; pass < 3; pass++) {
    for (const exam of EXAMS) {
      eq(groupOf(exam.exam_category)?.slug, P.groupOfCategory(exam.exam_category, INDEX, GROUPS)?.slug, exam.name);
    }
  }
  eq(index.gets, 6, "six category texts with something to look up, each read once over three passes of eight papers");
  assert(groupOf(null) === groupOf("") && groupOf(undefined) === groupOf(null), "no category at all is one entry");
  eq(groupOf(null)?.slug, "others");

  const shared = P.cachedGroupOf(INDEX, GROUPS);
  for (const [categories, groups] of [[[], []], [[], ["engineering"]], [[], ["others"]], [["SBI SO"], ["engineering"]], [["JEE Main"], ["ssc"]], [["CAT"], []]]) {
    eq(
      EXAMS.filter((e) => P.matchesLibraryGroupFilter(e.exam_category, categories, groups, INDEX, GROUPS, shared)).map((e) => e.id),
      passing(categories, groups),
      `the predicate with a shared lookup, for ${JSON.stringify({ categories, groups })}`
    );
  }
});

console.log("\n[3] what a tick does");

await step("a group tick adds or removes its slug and always drops its own categories", async () => {
  const eng = entryOf(pickerGroups(), "engineering");
  eq(P.toggleGroupSelection(eng, { groups: [], categories: ["JEE Main", "SBI SO"] }), { groups: ["engineering"], categories: ["SBI SO"] });
  eq(P.toggleGroupSelection(eng, { groups: ["engineering"], categories: ["SBI SO"] }), { groups: [], categories: ["SBI SO"] });
  eq(P.toggleGroupSelection(eng, { groups: ["ssc", "engineering"], categories: ["JEE Main"] }), { groups: ["ssc"], categories: [] }, "a link holding both is cleared of both");
});

await step("a category tick inside a ticked group spells out the rest; ticking it back collapses into the slug", async () => {
  const eng = entryOf(pickerGroups(), "engineering");
  const spelled = P.toggleCategorySelection(eng, "JEE Main", { groups: ["engineering", "ssc"], categories: ["SBI SO"] });
  eq(spelled, { groups: ["ssc"], categories: ["SBI SO", "JEE Advanced"] }, "the slug goes, every OTHER category of it comes in");
  eq(P.toggleCategorySelection(eng, "JEE Main", spelled), { groups: ["ssc", "engineering"], categories: ["SBI SO"] }, "all ticked again = the group");
});

await step("plain category ticks add and remove; a one-category group collapses on its only tick", async () => {
  const others = entryOf(pickerGroups(), "others");
  const one = P.toggleCategorySelection(others, "Agniveer", { groups: [], categories: [] });
  eq(one, { groups: [], categories: ["Agniveer"] });
  eq(P.toggleCategorySelection(others, "Agniveer", one), { groups: [], categories: [] }, "untick");
  // Others also holds "General Aptitude", which has no category and so no
  // row: both rows ticked is two papers, the group is three. No fold.
  eq(P.toggleCategorySelection(others, "CAT", one), { groups: [], categories: ["Agniveer", "CAT"] }, "both of its rows are not the whole of Others");
  const bank = entryOf(pickerGroups(), "banking-insurance");
  eq(P.toggleCategorySelection(bank, "SBI SO", { groups: [], categories: [] }), { groups: ["banking-insurance"], categories: [] });
  eq(P.toggleCategorySelection(bank, "SBI SO", { groups: ["banking-insurance"], categories: [] }), { groups: [], categories: [] }, "unticking the only one empties it");
});

await step("every row ticked folds into the slug only when the rows hold every paper in the group", async () => {
  // The same Others with no uncategorised paper: its two rows ARE the group.
  const tidy = entryOf(P.buildPickerGroups({ examCategories: ["Agniveer", "CAT"], groups: GROUPS, index: INDEX, selectedGroups: [], selectedCategories: [] }), "others");
  eq(tidy.count, 2);
  eq(P.toggleCategorySelection(tidy, "CAT", { groups: [], categories: ["Agniveer"] }), { groups: ["others"], categories: [] });
  // The one that does not fold, as the library filters it: exactly the two ticked.
  const untidy = P.toggleCategorySelection(entryOf(pickerGroups(), "others"), "CAT", { groups: [], categories: ["Agniveer"] });
  eq(passing(untidy.categories, untidy.groups), ["e6", "e8"], "not the paper nobody ticked");
});

await step("group state: all / some / none", async () => {
  const eng = entryOf(pickerGroups(), "engineering");
  eq(P.groupSelectionState(eng, { groups: ["engineering"], categories: [] }), "all");
  eq(P.groupSelectionState(eng, { groups: [], categories: ["JEE Advanced"] }), "some");
  eq(P.groupSelectionState(eng, { groups: ["ssc"], categories: ["SBI SO"] }), "none");
});

await step("trigger label: placeholder, a group's name, a category's name, then a count", async () => {
  const entries = pickerGroups();
  eq(P.pickerTriggerLabel(entries, { groups: [], categories: [] }), { kind: "placeholder" });
  eq(P.pickerTriggerLabel(entries, { groups: ["banking-insurance"], categories: [] }), { kind: "one", text: "Banking & Insurance" });
  eq(P.pickerTriggerLabel(entries, { groups: [], categories: ["SBI SO"] }), { kind: "one", text: "SBI SO" });
  eq(P.pickerTriggerLabel(entries, { groups: ["ssc"], categories: ["JEE Main"] }), { kind: "many", count: 2 });
  eq(P.pickerTriggerLabel(entries, { groups: ["engineering", "ssc"], categories: [] }), { kind: "many", count: 2 });
});

await step("search: group names and category names, with the identity rule (ssc-mts finds SSC MTS)", async () => {
  const entries = pickerGroups();
  const hits = (q) => P.searchPickerGroups(entries, q).map((h) => `${h.entry.group.slug}[${h.categories.map((c) => c.value).join(",")}]`);
  eq(hits(""), ["engineering[]", "banking-insurance[]", "ssc[]", "others[]"], "no search: every group, nothing expanded");
  eq(hits("jee"), ["engineering[JEE Advanced,JEE Main]"]);
  eq(hits("bank"), ["banking-insurance[]"], "a group-name hit shows the row alone");
  eq(hits("ssc-mts"), ["ssc[SSC MTS]"]);
  eq(hits("ssc"), ["ssc[SSC MTS]"], "the group and its category both match: one row, the category under it");
  eq(hits("zzz"), []);
  eq(P.selectedGroupNames(["engineering", "nope"], GROUPS), ["Engineering", "nope"]);
});

// ─── [4]-[6] jsdom ──────────────────────────────────────────────────────────
if (!JSDOM) {
  console.log(`\n  ⏭  ${jsdomMissing} — skipping [4]-[6] (they need jsdom)`);
  finish();
}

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
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
window.ResizeObserver ??= globalThis.ResizeObserver;
window.HTMLElement.prototype.scrollIntoView ??= function () {};
window.HTMLElement.prototype.hasPointerCapture ??= function () { return false; };
window.HTMLElement.prototype.releasePointerCapture ??= function () {};
// React Router announces its v7 flags once per router; that is not this suite's business.
const realWarn = console.warn;
console.warn = (...args) => {
  if (typeof args[0] === "string" && args[0].includes("React Router Future Flag Warning")) return;
  realWarn(...args);
};

// ─── The fake Supabase ──────────────────────────────────────────────────────
const EMBEDDED = CATEGORY_ROWS.map((row) => ({ ...row, exam_groups: GROUPS.find((g) => g.id === row.group_id) ?? null }));
const backend = {
  migrated: true,
  /** The network is gone for the category reads: both of them fail. */
  categoriesDown: false,
  /** A promise the category reads wait on: a slow network, opened by the step. */
  categoriesGate: null,
  /** Migrated, but no category is filed under any group (every group_id NULL). */
  unfiled: false,
  /** The published library, when a step needs other papers than EXAMS. */
  exams: null,
  reads: [],
  /** Tables in the order their replies went out. */
  served: [],
  reset() {
    this.migrated = true;
    this.categoriesDown = false;
    this.categoriesGate = null;
    this.unfiled = false;
    this.exams = null;
    this.reads = [];
    this.served = [];
  },
  serve(query) {
    if (query.table === "exams") return { data: this.exams ?? EXAMS, error: null };
    if (query.table === "exam_categories") {
      // supabase-js resolves a failed fetch with an error; it does not throw.
      if (this.categoriesDown) return { data: null, error: { message: "TypeError: Failed to fetch", details: "", hint: "", code: "" } };
      if (String(query.columns).includes("exam_groups")) {
        // What PostgREST says before the migration: the relation does not exist.
        if (!this.migrated) return { data: null, error: { code: "PGRST200", message: "Could not find a relationship between 'exam_categories' and 'exam_groups' in the schema cache" } };
        if (this.unfiled) return { data: CATEGORY_ROWS.map(({ id, name }) => ({ id, name, group_id: null, exam_groups: null })), error: null };
        return { data: EMBEDDED, error: null };
      }
      return { data: CATEGORY_ROWS.map(({ id, name }) => ({ id, name })), error: null };
    }
    if (query.table === "public_profiles") return { data: [], error: null };
    if (query.table === "profiles") return { data: null, error: null };
    return { data: null, error: { message: `unexpected table ${query.table}` } };
  },
  from(table) {
    const query = { table, columns: null, filters: [] };
    const api = {
      select: (columns) => { query.columns = columns; return api; },
      eq: (column, value) => { query.filters.push(["eq", column, value]); return api; },
      in: (column, values) => { query.filters.push(["in", column, values]); return api; },
      order: () => api,
      maybeSingle: () => api,
      then: (resolve, reject) => {
        backend.reads.push(query);
        const gate = table === "exam_categories" ? backend.categoriesGate : null;
        return Promise.resolve(gate)
          .then(() => {
            const reply = backend.serve(query);
            backend.served.push(table);
            return reply;
          })
          .then(resolve, reject);
      },
    };
    return api;
  },
};
globalThis.__libraryBackend = backend;

// ─── Bundle ─────────────────────────────────────────────────────────────────
const STUBS = {
  "@/integrations/supabase/client": `
    export const supabase = {
      from: (table) => globalThis.__libraryBackend.from(table),
      rpc: (name) => Promise.resolve({ data: null, error: { message: "unexpected rpc " + name } }),
      auth: {
        getSession: () => Promise.resolve({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
    };`,
  // The page's chrome, none of which this suite is about.
  "@/components/Navbar": `export default function Navbar() { return null; }`,
  "@/components/SEO": `export default function SEO() { return null; }`,
  "@/hooks/use-user-role": `export const useUserRole = () => ({ role: null, loading: false });`,
  "@/services/attemptFiling": `export const fileExpiredAttempts = async () => {};`,
  "@/services/liveExamService": `export const fetchMyParticipatedLiveExams = async () => [];`,
  "@/components/OnboardingModal": `export default function OnboardingModal() { return null; }`,
  "@/components/live/JoinLiveExamDialog": `export default function JoinLiveExamDialog() { return null; }`,
};
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { createMemoryRouter, RouterProvider } from "react-router-dom";
      import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
      import { ExamGroupPicker } from "@/components/ExamGroupPicker";
      import { CategoryCombobox } from "@/components/CategoryCombobox";
      import Marketplace from "@/pages/Marketplace";
      import { buildPickerGroups } from "@/lib/libraryGroupFilter";
      import { buildCategoryGroupIndex } from "@/lib/examGroups";
      import { invalidateExamCategoryData } from "@/lib/examCategoryData";
      export {
        React, createRoot, createMemoryRouter, RouterProvider, QueryClient, QueryClientProvider,
        ExamGroupPicker, CategoryCombobox, Marketplace, buildPickerGroups, buildCategoryGroupIndex,
        invalidateExamCategoryData,
      };`,
    resolveDir: ROOT,
    loader: "tsx",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  outfile: DOM_OUT,
  alias: { "@": resolve(ROOT, "src") },
  define: { "process.env.NODE_ENV": '"development"' },
  logLevel: "error",
  plugins: [
    {
      name: "in-memory-stubs",
      setup(b) {
        b.onResolve({ filter: /^@\// }, (args) => (STUBS[args.path] ? { path: args.path, namespace: "stub" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: STUBS[args.path], loader: "tsx" }));
        b.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "no-css" }));
        b.onLoad({ filter: /.*/, namespace: "no-css" }, () => ({ contents: "", loader: "js" }));
      },
    },
  ],
});
const {
  React, createRoot, createMemoryRouter, RouterProvider, QueryClient, QueryClientProvider,
  ExamGroupPicker, CategoryCombobox, Marketplace, buildPickerGroups, buildCategoryGroupIndex,
  invalidateExamCategoryData,
} = await import(pathToFileURL(DOM_OUT).href);
const h = React.createElement;

afterStep = async () => {
  while (mounted.length) {
    const m = mounted.pop();
    try { m.root.unmount(); } catch {}
    try { m.dispose?.(); } catch {}
    m.container.remove();
  }
  await sleep(30);
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
  backend.reset();
  invalidateExamCategoryData();
};

// ─── DOM helpers ────────────────────────────────────────────────────────────
async function waitFor(pred, label, timeout = 4000) {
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
const body = () => text(document.body);
const keydown = (target, init) => target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
function type(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
const rows = () => [...document.querySelectorAll("[cmdk-item]")];
/** A row's name is its first <span>; the count is the next one. */
const rowName = (el) => text(el.querySelector("span"));
const row = (name) => rows().find((el) => rowName(el) === name);
const rowNames = () => rows().map(rowName);
const groupRowNames = () => rows().filter((el) => (el.getAttribute("data-value") ?? "").startsWith("group:")).map(rowName);
const rowCount = (name) => text(row(name)?.querySelectorAll("span")[1]);
const checked = (name) => row(name)?.getAttribute("aria-checked");
const cmdkInput = () => document.querySelector("[cmdk-input]");
const triggerWith = (needle) =>
  [...document.querySelectorAll('button[role="combobox"]')].find((b) => text(b).includes(needle));

// ─── [4] the picker on its own ──────────────────────────────────────────────
console.log("\n[4] ExamGroupPicker");

const ENTRIES = buildPickerGroups({
  examCategories: EXAMS.map((e) => e.exam_category),
  groups: GROUPS,
  index: buildCategoryGroupIndex(CATEGORY_ROWS, GROUPS),
  selectedGroups: [],
  selectedCategories: [],
});
const changes = [];
function PickerHarness({ initial }) {
  const [selection, setSelection] = React.useState(initial);
  return h(ExamGroupPicker, {
    groups: ENTRIES,
    selectedGroups: selection.groups,
    selectedCategories: selection.categories,
    onChange: (next) => {
      changes.push(next);
      setSelection(next);
    },
  });
}
function mountPicker(initial = { groups: [], categories: [] }) {
  changes.length = 0;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(h(PickerHarness, { initial }));
  mounted.push({ container, root });
}
const pickerTrigger = () => document.querySelector('button[role="combobox"]');
async function openPicker() {
  const trigger = await waitFor(pickerTrigger, "the picker trigger");
  trigger.click();
  await waitFor(() => rows().length > 0, "the picker's rows");
}

await step("trigger label: placeholder, one group's name, one category's name, a count", async () => {
  for (const [initial, label] of [
    [{ groups: [], categories: [] }, "Filter by exam group"],
    [{ groups: ["engineering"], categories: [] }, "Engineering"],
    [{ groups: [], categories: ["SBI SO"] }, "SBI SO"],
    [{ groups: ["ssc"], categories: ["JEE Main"] }, "2 selected"],
  ]) {
    mountPicker(initial);
    await waitFor(() => text(pickerTrigger()) === label, `trigger “${label}” for ${JSON.stringify(initial)} (got “${text(pickerTrigger())}”)`);
    await afterStep();
  }
});

await step("level one: a row per group in admin order with counts; the row toggles the whole group and drops its categories", async () => {
  mountPicker({ groups: [], categories: ["JEE Main", "SBI SO"] });
  await openPicker();
  eq(groupRowNames(), ["Engineering", "Banking & Insurance", "SSC", "Others"], "group rows");
  eq(["Engineering", "Banking & Insurance", "SSC", "Others"].map(rowCount), ["3", "1", "1", "3"], "published counts");
  eq([checked("Engineering"), checked("Banking & Insurance"), checked("SSC")], ["mixed", "mixed", "false"], "partly ticked groups say so");

  row("Engineering").click();
  await waitFor(() => changes.length === 1, "onChange");
  eq(changes[0], { groups: ["engineering"], categories: ["SBI SO"] }, "slug in, its own category out, the other group's kept");
  await waitFor(() => checked("Engineering") === "true", "Engineering ticked");
  assert(text(pickerTrigger()).includes("2 selected"), `trigger: ${text(pickerTrigger())}`);
  assert(!row("All Engineering"), "a tick on the row must not drill in");

  row("Engineering").click();
  await waitFor(() => changes.length === 2, "second onChange");
  eq(changes[1], { groups: [], categories: ["SBI SO"] });
  await waitFor(() => text(pickerTrigger()) === "SBI SO", "trigger back to the one category");
});

await step("the chevron drills in without ticking; unticking one category of a ticked group spells out the rest; ticking it back collapses", async () => {
  mountPicker({ groups: ["engineering"], categories: [] });
  await openPicker();
  document.querySelector('button[aria-label="Show categories in Engineering"]').click();
  await waitFor(() => row("All Engineering"), "level two");
  eq(changes.length, 0, "drilling in changes nothing");
  eq(rowNames(), ["All Engineering", "JEE Advanced", "JEE Main"], "the group's own categories, in the order given (alphabetical here)");
  assert(document.querySelector('button[aria-label="Back to exam groups"]'), "a back arrow");
  assert(body().includes("Engineering"), "the group's name in the header");
  eq([checked("All Engineering"), checked("JEE Main"), checked("JEE Advanced")], ["true", "true", "true"], "a ticked group ticks everything in it");
  eq(rowCount("All Engineering"), "3");

  row("JEE Main").click();
  await waitFor(() => changes.length === 1, "onChange");
  eq(changes[0], { groups: [], categories: ["JEE Advanced"] }, "the slug goes, the OTHER category comes in, the clicked one stays out");
  await waitFor(() => checked("JEE Main") === "false", "JEE Main unticked");
  eq([checked("All Engineering"), checked("JEE Advanced")], ["mixed", "true"]);
  assert(text(pickerTrigger()).includes("JEE Advanced"), `trigger: ${text(pickerTrigger())}`);

  row("JEE Main").click();
  await waitFor(() => changes.length === 2, "second onChange");
  eq(changes[1], { groups: ["engineering"], categories: [] }, "every category ticked collapses back into the slug");
  await waitFor(() => checked("All Engineering") === "true", "All ticked again");
  assert(text(pickerTrigger()).includes("Engineering"), `trigger: ${text(pickerTrigger())}`);

  row("All Engineering").click();
  await waitFor(() => changes.length === 3, "third onChange");
  eq(changes[2], { groups: [], categories: [] }, "All is the group row's own toggle");

  document.querySelector('button[aria-label="Back to exam groups"]').click();
  await waitFor(() => row("Engineering") && !row("All Engineering"), "back on the group list");
  assert(document.activeElement === cmdkInput(), "focus lands in the search box, so the keys keep working");
});

await step("search: a category hit shows under its group and ticks right there; a group-name hit shows the row", async () => {
  mountPicker();
  await openPicker();
  type(cmdkInput(), "jee");
  await waitFor(() => row("JEE Advanced"), "category hits");
  eq(rowNames(), ["Engineering", "JEE Advanced", "JEE Main"], "the group row, its matching categories under it, nothing else");
  row("JEE Advanced").click();
  await waitFor(() => changes.length === 1, "onChange");
  eq(changes[0], { groups: [], categories: ["JEE Advanced"] });
  eq(checked("Engineering"), "mixed");

  type(cmdkInput(), "bank");
  await waitFor(() => rowNames().join("|") === "Banking & Insurance", `only the group row (got ${rowNames().join("|")})`);
  type(cmdkInput(), "zzz");
  await waitFor(() => body().includes("No group or category found."), "the empty line");
});

await step("keyboard: Right opens the highlighted group, Backspace in an empty box comes back, Enter ticks, Escape closes", async () => {
  mountPicker();
  await openPicker();
  const input = cmdkInput();
  await waitFor(() => row("Engineering")?.getAttribute("aria-selected") === "true", "the first row highlighted");
  keydown(input, { key: "ArrowRight" });
  await waitFor(() => row("All Engineering"), "Right drilled into Engineering");
  eq(changes.length, 0, "and ticked nothing");
  keydown(cmdkInput(), { key: "Backspace" });
  await waitFor(() => row("Engineering") && !row("All Engineering"), "Backspace came back");
  keydown(cmdkInput(), { key: "ArrowDown" });
  await waitFor(() => row("Banking & Insurance")?.getAttribute("aria-selected") === "true", "Down moved the highlight");
  keydown(cmdkInput(), { key: "Enter" });
  await waitFor(() => changes.length === 1, "Enter ticked");
  eq(changes[0], { groups: ["banking-insurance"], categories: [] });
  keydown(cmdkInput(), { key: "Escape" });
  await waitFor(() => !document.querySelector("[cmdk-root]"), "Escape closed it");
  eq(pickerTrigger().getAttribute("aria-expanded"), "false");
});

await step("keys from a focused chevron are left alone; keys from the list itself (focus after a row click) still drill in", async () => {
  mountPicker();
  await openPicker();
  await waitFor(() => row("Engineering")?.getAttribute("aria-selected") === "true", "the first row highlighted");
  keydown(document.querySelector('button[aria-label="Show categories in SSC"]'), { key: "ArrowRight" });
  await sleep(50);
  assert(!row("All Engineering") && !row("All SSC"), "Right on a button is not a drill-in");
  keydown(document.querySelector("[cmdk-root]"), { key: "ArrowRight" });
  await waitFor(() => row("All Engineering"), "Right from the list drilled into the highlighted group");
  keydown(document.querySelector("[cmdk-root]"), { key: "ArrowLeft" });
  await waitFor(() => row("Engineering") && !row("All Engineering"), "Left from the list came back");
  eq(changes.length, 0, "and nothing was ticked on the way");
});

await step("level two by keys alone: Right in, Down to a category, Enter ticks it, Left comes back", async () => {
  mountPicker();
  await openPicker();
  await waitFor(() => row("Engineering")?.getAttribute("aria-selected") === "true", "the first row highlighted");
  keydown(cmdkInput(), { key: "ArrowRight" });
  await waitFor(() => row("All Engineering")?.getAttribute("aria-selected") === "true", "inside, highlighting All Engineering");
  eq(cmdkInput().getAttribute("placeholder"), "Search in Engineering...", "the search box says where it searches");
  keydown(cmdkInput(), { key: "ArrowDown" });
  await waitFor(() => row("JEE Advanced")?.getAttribute("aria-selected") === "true", "Down reached a category");
  await waitFor(
    () => cmdkInput().getAttribute("aria-activedescendant") === row("JEE Advanced").id,
    "and a screen reader follows: the search box's active descendant is that row"
  );
  keydown(cmdkInput(), { key: "Enter" });
  await waitFor(() => changes.length === 1, "Enter ticked it");
  eq(changes[0], { groups: [], categories: ["JEE Advanced"] });
  keydown(cmdkInput(), { key: "ArrowLeft" });
  await waitFor(() => row("Engineering") && !row("All Engineering"), "Left came back");
  eq(checked("Engineering"), "mixed");
});

await step("Enter or Space on a focused chevron belongs to that button, never a tick of the highlighted row", async () => {
  mountPicker();
  await openPicker();
  await waitFor(() => row("Engineering")?.getAttribute("aria-selected") === "true", "the first row highlighted");
  const chevron = document.querySelector('button[aria-label="Show categories in SSC"]');
  chevron.focus();
  keydown(chevron, { key: "Enter" });
  keydown(chevron, { key: " " });
  await sleep(50);
  eq(changes.length, 0, "cmdk must not turn them into a tick of Engineering");
  // jsdom does not turn Enter on a button into a click; a browser does.
  chevron.click();
  await waitFor(() => row("All SSC"), "the chevron drilled into SSC");
  eq(changes.length, 0, "and still ticked nothing");
});

await step("Others: both of its rows ticked leaves “All Others” partly ticked, since a paper with no category has no row", async () => {
  mountPicker();
  await openPicker();
  document.querySelector('button[aria-label="Show categories in Others"]').click();
  await waitFor(() => row("All Others"), "level two");
  eq(cmdkInput().getAttribute("placeholder"), "Search in Others...", "reads as a place, not as “search others”");
  row("Agniveer").click();
  await waitFor(() => changes.length === 1, "the first tick");
  row("CAT").click();
  await waitFor(() => changes.length === 2, "the second tick");
  eq(changes[1], { groups: [], categories: ["Agniveer", "CAT"] }, "two papers, not the three under Others");
  await waitFor(() => checked("All Others") === "mixed", `All Others partly ticked (got ${checked("All Others")})`);
  eq(rowCount("All Others"), "3", "the row still counts the paper with no category");
});

await step("every opening starts on the group list, and the popover is capped to a phone's width", async () => {
  mountPicker();
  await openPicker();
  document.querySelector('button[aria-label="Show categories in Others"]').click();
  await waitFor(() => row("All Others"), "level two");
  pickerTrigger().click();
  await waitFor(() => !document.querySelector("[cmdk-root]"), "closed");
  await openPicker();
  assert(row("Engineering") && !row("All Others"), "reopened on level one");
  const content = document.querySelector('[role="dialog"]');
  assert(content && /max-w-\[calc\(100vw-2rem\)\]/.test(content.className), `content width cap: ${content?.className}`);
});

// ─── [5] the real library page ──────────────────────────────────────────────
console.log("\n[5] the library page");

/** `entries` is a whole history stack, the page on its last entry; "/" is a stand-in home page. */
function mountPage(url, { entries } = {}) {
  const router = createMemoryRouter(
    [
      { path: "/marketplace", element: h(Marketplace) },
      { path: "/", element: h("p", null, "home page") },
    ],
    { initialEntries: entries ?? [url] }
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(h(QueryClientProvider, { client }, h(RouterProvider, { router })));
  mounted.push({ container, root, dispose: () => { router.dispose(); client.clear(); } });
  return router;
}
const cardTitles = () => [...document.querySelectorAll(".grid h3")].map(text).sort();
/** The URL's query, readable: "+" and %20 as spaces, a bare "?" as nothing. */
const search = (router) => {
  const raw = router.state.location.search;
  return raw === "?" ? "" : decodeURIComponent(raw.replace(/\+/g, " "));
};
const waitTitles = (expected, label) =>
  waitFor(() => JSON.stringify(cardTitles()) === JSON.stringify(expected), `${label} (grid: ${cardTitles().join(" | ") || "empty"})`);
const searchBox = () => document.querySelector('input[placeholder="Search by title or category..."]');
const showAll = () => [...document.querySelectorAll("button")].find((b) => text(b) === "Show all exams").click();
/**
 * A navigation as a browser delivers it: inside the event that causes it.
 * React reads window.event to rank an update, and the render a popstate or a
 * Link's click asks for lands before the next input. A bare router.navigate()
 * runs outside any event, so its render waits for the scheduler, and a click
 * in that gap would act on a page no browser ever shows.
 */
function navigateInside(type, navigation) {
  window.addEventListener(type, () => navigation(), { once: true });
  window.dispatchEvent(new window.Event(type));
}
async function openGroupPicker(label = "Filter by exam group") {
  (await waitFor(() => triggerWith(label), `the group picker saying “${label}”`)).click();
  await waitFor(() => rows().length > 0, "the picker's rows");
}

await step("?group=engineering filters the grid to engineering papers, names itself on the trigger, keeps the link", async () => {
  const router = mountPage("/marketplace?group=engineering");
  await waitTitles(titlesOf("e1", "e2", "e3"), "only the engineering papers");
  assert(triggerWith("Engineering"), "the picker says Engineering");
  eq(search(router), "?group=engineering", "the link is left as it came");
});

await step("ticking a group writes ?group=; drilling down writes ?category=; a fully ticked group collapses back into ?group=", async () => {
  const router = mountPage("/marketplace");
  await waitTitles(ALL_TITLES, "the whole library");
  (await waitFor(() => triggerWith("Filter by exam group"), "the group picker (groups known)")).click();
  await waitFor(() => row("SSC"), "the picker's rows");
  row("SSC").click();
  await waitFor(() => search(router) === "?group=ssc", `?group=ssc (url: ${search(router)})`);
  await waitTitles(titlesOf("e5"), "only SSC");

  document.querySelector('button[aria-label="Show categories in Engineering"]').click();
  await waitFor(() => row("All Engineering"), "level two");
  row("JEE Main").click();
  await waitFor(() => search(router) === "?group=ssc&category=JEE Main", `group and category together (url: ${search(router)})`);
  await waitTitles(titlesOf("e1", "e2", "e5"), "SSC plus JEE Main");

  row("JEE Advanced").click();
  await waitFor(() => search(router) === "?group=ssc&group=engineering", `collapsed into the slug (url: ${search(router)})`);
  await waitTitles(titlesOf("e1", "e2", "e3", "e5"), "SSC plus all of Engineering");
});

await step("old links keep working: ?category=jee-main snaps onto JEE Main; ?group=Banking & Insurance onto its slug; an unknown slug filters nothing", async () => {
  mountPage("/marketplace?category=jee-main");
  await waitTitles(titlesOf("e1", "e2"), "the old category link");
  await waitFor(() => triggerWith("JEE Main"), "the picker shows the category");
  await afterStep();

  mountPage("/marketplace?group=Banking%20%26%20Insurance");
  await waitTitles(titlesOf("e4"), "a hand-written group link");
  await afterStep();

  mountPage("/marketplace?group=nope");
  await waitTitles(ALL_TITLES, "a slug no group carries is dropped, not a hidden filter");
  assert(triggerWith("Filter by exam group"), "and the picker shows nothing selected");
});

await step("a ?category= link in another script snaps onto its own category, never onto the last one in that script", async () => {
  // An a-z/0-9 key reads every Devanagari name as "", so both of these were
  // one key, and the link landed on whichever came last: the Marathi paper.
  backend.exams = [...EXAMS, EXAM("h1", "Hindi Mock 1", "हिंदी परीक्षा"), EXAM("h2", "Marathi Mock 1", "मराठी परीक्षा")];
  const router = mountPage(`/marketplace?category=${encodeURIComponent("हिंदी परीक्षा")}`);
  await waitTitles(["Hindi Mock 1"], "only the Hindi paper");
  await sleep(30);
  eq(cardTitles(), ["Hindi Mock 1"], "the link moved to another category once the exams arrived");
  eq(search(router), "?category=हिंदी परीक्षा", "the link is left as it came");
});

await step("the search box also matches an exam's group name", async () => {
  mountPage("/marketplace");
  await waitTitles(ALL_TITLES, "the whole library");
  await waitFor(() => triggerWith("Filter by exam group"), "groups known");
  type(document.querySelector('input[placeholder="Search by title or category..."]'), "banking");
  await waitTitles(titlesOf("e4"), "“banking” finds the Banking & Insurance paper");
});

await step("“Show all exams” clears groups, categories and type in ONE url, and the empty state names the group", async () => {
  const router = mountPage("/marketplace?group=medical&category=SSC%20CGL&type=pyq");
  await waitFor(() => body().includes("No matching exams"), "the empty state");
  assert(/Nothing published under Medical, SSC CGL, Previous Year Paper yet/.test(body()), `the sentence names the group: ${body().slice(0, 300)}`);
  [...document.querySelectorAll("button")].find((b) => text(b) === "Show all exams").click();
  await waitTitles(ALL_TITLES, "the whole library again");
  await waitFor(() => search(router) === "", `every filter param gone (url: ${search(router)})`);
});

await step("“Show all exams” also clears ?year=, and leaves alone the params that are not the library's", async () => {
  const router = mountPage("/marketplace?utm_source=wa&group=medical&type=pyq&year=2019");
  await waitFor(() => body().includes("No matching exams"), "the empty state");
  assert(/Nothing published under Medical, Previous Year Paper, 2019 yet/.test(body()), `the sentence: ${body().slice(0, 300)}`);
  showAll();
  await waitTitles(ALL_TITLES, "the whole library again");
  await waitFor(() => search(router) === "?utm_source=wa", `only the campaign tag left (url: ${search(router)})`);
});

await step("a selected group with nothing published stays in the picker, ticked, and unticking it brings the library back", async () => {
  const router = mountPage("/marketplace?group=medical");
  await waitFor(() => body().includes("No matching exams"), "the empty state");
  await openGroupPicker("Medical");
  eq([checked("Medical"), rowCount("Medical")], ["true", "0"], "ticked, with an honest zero");
  row("Medical").click();
  await waitTitles(ALL_TITLES, "the whole library");
  await waitFor(() => search(router) === "", `the link let go of it (url: ${search(router)})`);
});

await step("typing a search in the same tick as a filter write keeps both", async () => {
  const router = mountPage("/marketplace");
  await waitTitles(ALL_TITLES, "the whole library");
  await openGroupPicker();
  row("Engineering").click();
  // No await: the click's write has gone to the router, the page has not re-rendered.
  type(searchBox(), "main");
  await waitTitles(titlesOf("e1", "e2"), "Engineering AND the search");
  eq(search(router), "?group=engineering", "the filter is in the link, the search never was");
  eq(searchBox().value, "main");
});

await step("a navigation from elsewhere (a Link on the page, browser Back) is what the next filter write builds on", async () => {
  const router = mountPage(null, { entries: ["/marketplace?utm_source=a", "/marketplace?utm_source=b"] });
  await waitTitles(ALL_TITLES, "the whole library");
  // What a <Link to="/marketplace?utm_source=c"> does: same route, the page stays mounted.
  navigateInside("click", () => router.navigate("/marketplace?utm_source=c"));
  await waitFor(() => search(router) === "?utm_source=c", `the link landed (url: ${search(router)})`);
  await openGroupPicker();
  row("SSC").click();
  await waitFor(() => search(router) === "?utm_source=c&group=ssc", `built on the URL the router is on (url: ${search(router)})`);
  // This page's own writes replace, so one step Back is ?utm_source=b.
  navigateInside("popstate", () => router.navigate(-1));
  await waitFor(() => search(router) === "?utm_source=b", `Back landed (url: ${search(router)})`);
  row("Engineering").click();
  await waitFor(() => search(router).startsWith("?utm_source=b&"), `built on where Back landed, not on the URL before it (url: ${search(router)})`);
});

await step("Back leaves the library in one step, and Forward returns to the filtered library from the URL alone", async () => {
  const router = mountPage(null, { entries: ["/", "/marketplace"] });
  await waitTitles(ALL_TITLES, "the whole library");
  await openGroupPicker();
  row("SSC").click();
  await waitFor(() => search(router) === "?group=ssc", `?group=ssc (url: ${search(router)})`);
  router.navigate(-1);
  await waitFor(() => body().includes("home page"), `Back left the library (at ${router.state.location.pathname})`);
  router.navigate(1);
  await waitTitles(titlesOf("e5"), "Forward: the SSC papers again");
  eq(search(router), "?group=ssc");
});

await step("the category read failing outright (network): the library still shows, unfiltered, with the flat dropdown", async () => {
  backend.categoriesDown = true;
  const router = mountPage("/marketplace?group=engineering");
  await waitTitles(ALL_TITLES, "the whole library, not a loading line that never ends");
  assert(triggerWith("Filter by category"), "the old dropdown");
  assert(!body().includes("Loading exams"), "no loading line left behind");
  eq(search(router), "?group=engineering", "the link is not rewritten");
});

await step("a ?group= link waits for the groups instead of flashing the whole library at the reader", async () => {
  let open;
  backend.categoriesGate = new Promise((resolve) => { open = resolve; });
  mountPage("/marketplace?group=ssc");
  await waitFor(() => backend.served.includes("exams"), "the exams arrived");
  await sleep(60);
  eq(cardTitles(), [], "no card while the group is unknown");
  assert(body().includes("Loading exams"), "the loading line instead");
  open();
  await waitTitles(titlesOf("e5"), "then exactly the SSC papers");
});

await step("opened after another page filled the category memo, the library paints the group picker from its first frame", async () => {
  // The home page (or an earlier visit to this one) has the groups already.
  mountPage("/marketplace");
  await waitFor(() => triggerWith("Filter by exam group"), "the group picker, once the read has landed");
  const first = mounted.pop();
  first.root.unmount();
  first.dispose();
  first.container.remove();
  const readsBefore = backend.served.filter((t) => t === "exam_categories").length;

  // Every element the next page ever puts in the DOM, however briefly.
  const seen = [];
  const observer = new window.MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        const buttons = [node, ...node.querySelectorAll("*")].filter((el) => el.getAttribute?.("role") === "combobox");
        for (const b of buttons) seen.push(text(b));
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  try {
    mountPage("/marketplace?group=ssc");
    await waitTitles(titlesOf("e5"), "the SSC papers");
  } finally {
    observer.disconnect();
  }
  assert(!seen.some((t) => t.includes("Filter by category")), `the flat dropdown painted first: ${JSON.stringify(seen)}`);
  assert(triggerWith("SSC"), "the picker names the group");
  eq(backend.served.filter((t) => t === "exam_categories").length, readsBefore, "no second category read inside the memo's window");
});

await step("the group-name search: “others” finds the unfiled papers, the uncategorised one too; before the migration it finds none", async () => {
  mountPage("/marketplace");
  await waitTitles(ALL_TITLES, "the whole library");
  await waitFor(() => triggerWith("Filter by exam group"), "groups known");
  type(searchBox(), "others");
  await waitTitles(titlesOf("e6", "e7", "e8"), "Agniveer (unknown), the paper with no category, CAT (filed nowhere)");
  await afterStep();

  backend.migrated = false;
  mountPage("/marketplace");
  await waitTitles(ALL_TITLES, "the whole library");
  await waitFor(() => backend.served.filter((t) => t === "exam_categories").length === 2, "the grouped read failed and the flat one answered");
  await sleep(30);
  type(searchBox(), "banking");
  await waitFor(() => body().includes("No matching exams"), "nothing: no paper says banking, and no group is known");
  assert(body().includes("Try a different title or category."), "and the copy does not offer exam groups that do not exist");
});

await step("without the migration, “Show all exams” still clears the category filter", async () => {
  backend.migrated = false;
  const router = mountPage("/marketplace?category=SSC%20CGL");
  await waitFor(() => body().includes("No matching exams"), "the empty state");
  assert(/Nothing published under SSC CGL yet/.test(body()), `the sentence: ${body().slice(0, 300)}`);
  assert(!triggerWith("Filter by exam group"), "no group picker");
  showAll();
  await waitTitles(ALL_TITLES, "the whole library again");
  await waitFor(() => search(router) === "", `every filter param gone (url: ${search(router)})`);
});

await step("a database without the migration: the flat category dropdown, and ?group= filters nothing", async () => {
  backend.migrated = false;
  const router = mountPage("/marketplace?group=engineering");
  await waitTitles(ALL_TITLES, "the library as it was before groups");
  assert(triggerWith("Filter by category"), "the old dropdown");
  assert(!triggerWith("Filter by exam group"), "no group picker");
  eq(search(router), "?group=engineering", "the link is not rewritten either");
});

// ─── [6] the creator's category picker ──────────────────────────────────────
console.log("\n[6] CategoryCombobox");

function mountCombobox(picked) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(h(CategoryCombobox, { value: "", onChange: (v) => picked.push(v) }));
  mounted.push({ container, root });
}
const headings = () => [...document.querySelectorAll("[cmdk-group-heading]")].map(text);
const itemsUnder = (heading) => {
  const group = [...document.querySelectorAll("[cmdk-group]")].find((g) => text(g.querySelector("[cmdk-group-heading]")) === heading);
  return [...(group?.querySelectorAll("[cmdk-item]") ?? [])].map(text);
};

await step("nothing typed: one heading per group in admin order; typing: the flat best-match list", async () => {
  const picked = [];
  mountCombobox(picked);
  await sleep(50); // the category read resolves before the creator gets to it
  (await waitFor(() => triggerWith("Select category"), "the combobox")).click();
  await waitFor(() => headings().length > 0, "group headings");
  eq(headings(), ["Engineering", "Medical", "Banking & Insurance", "SSC", "Others"], "admin order, Others last");
  eq(itemsUnder("Engineering"), ["JEE Main", "JEE Advanced", "GATE"], "the curated order inside a group");
  eq(itemsUnder("Others"), ["CAT", "Others"], "a category filed nowhere sits under Others; the Others category last");

  type(cmdkInput(), "ss");
  await waitFor(() => headings().length === 0, "no headings while typing");
  eq(rows().map(text), ["SSC CGL", "SSC MTS"], "the flat startsWith list");
  rows().find((el) => text(el) === "SSC MTS").click();
  await waitFor(() => picked.length === 1, "onChange");
  eq(picked, ["SSC MTS"]);
});

await step("without the migration: the flat list, exactly as before", async () => {
  backend.migrated = false;
  mountCombobox([]);
  // The grouped read failed and the flat one answered: the hook has settled
  // on groupsKnown = false, so "no headings" below is a real answer.
  await waitFor(
    () => backend.reads.some((q) => q.table === "exam_categories" && q.columns === "id,name"),
    "the flat fallback read"
  );
  (await waitFor(() => triggerWith("Select category"), "the combobox")).click();
  await waitFor(() => rows().length > 0, "items");
  await sleep(50);
  eq(headings(), [], "no headings");
  assert(rows().map(text).includes("JEE Main"), "the categories are all there");
});

await step("groups known but nothing filed under one: no lone “Others” heading over every name, the flat list", async () => {
  backend.unfiled = true;
  mountCombobox([]);
  await waitFor(() => backend.served.includes("exam_categories"), "the grouped read");
  await sleep(30);
  (await waitFor(() => triggerWith("Select category"), "the combobox")).click();
  await waitFor(() => rows().length > 0, "items");
  eq(headings(), [], "no headings");
  assert(rows().map(text).includes("SSC MTS"), "the categories are all there");
});

finish();

function finish() {
  console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
  if (failures.length > 0) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
  }
  console.log("─".repeat(60) + "\n");
  cleanBundles();
  try { globalThis.window?.close?.(); } catch {}
  process.exit(failed > 0 ? 1 : 0);
}
