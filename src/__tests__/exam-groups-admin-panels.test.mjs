/**
 * exam-groups-admin-panels.test.mjs — drives the REAL admin Settings panels
 * for exam groups (src/components/admin/ExamCategoriesPanel.tsx and
 * src/components/admin/ExamGroupsPanel.tsx, through the real
 * src/lib/adminExamGroups.ts, src/lib/examGroupSuggest.ts and
 * src/lib/examGroups.ts) in jsdom, against an in-memory fake of the RPCs of
 * 20261202000000_exam_groups.sql and of the exam-group-suggest function:
 *
 *   · categories: one section per group, Move to, the add row's prediction
 *     (rule → Gemini after 600 ms → Others; a draft that reads as a search
 *     is never sent, and says so), the override picker, the rule Add
 *     records, stale replies dropped, remove + Undo, and the flat panel on
 *     a database without the migration
 *   · groups: the calm pre-migration card, rows with counts, add, inline
 *     rename, reorder, delete + Undo (the whole RPC chain), rules (add,
 *     repoint, delete), Re-run rules, and the review nudge
 *   · both panels on one shared state, as the console mounts them
 *
 * Harness: the one from admin-topics-panel.test.mjs (esbuild bundle of the
 * real sources; the Supabase client and sonner stubbed in memory; a host
 * component holds the three lists the way src/pages/AdminDashboard.tsx does).
 * Skips with exit 0 when esbuild or jsdom cannot be loaded.
 * Run: node src/__tests__/exam-groups-admin-panels.test.mjs
 */

import { rmSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve } from "path";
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
// Node 24 ships its own Event & co.; jsdom's dispatchEvent rejects them, so jsdom's must win.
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

// React's own warnings and uncaught errors are collected and checked at the end;
// the errors the panels log on purpose (they become toasts) are not noise worth printing.
const logged = { warnings: [], uncaught: [] };
console.error = (...args) => {
  const first = String(args[0]?.message ?? args[0] ?? "");
  if (first.startsWith("Warning:")) logged.warnings.push(first.slice(0, 300));
  if (/uncaught/i.test(first)) logged.uncaught.push(first.slice(0, 300));
};
console.warn = () => {};

// ─── Fixtures ───────────────────────────────────────────────────────────────
const norm = (v) => String(v ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const keyOf = (v) => norm(v).replace(/ /g, "");
const slugOf = (v) => norm(v).replace(/ /g, "-");
const tidy = (v) => String(v ?? "").trim().replace(/\s+/g, " ");

const G = (id, name, sort_order, is_system = false) => ({ id, name, slug: slugOf(name), sort_order, is_system });
const GROUPS = () => [G("g-eng", "Engineering", 10), G("g-bank", "Banking & Insurance", 40), G("g-oth", "Others", 100000, true)];
const CATEGORIES = () => [
  { id: "c-jee", name: "JEE Main", group_id: "g-eng" },
  { id: "c-bitsat", name: "BITSAT", group_id: "g-eng" },
  { id: "c-sbi", name: "SBI PO", group_id: "g-bank" },
  { id: "c-oth", name: "Others", group_id: "g-oth" },
  // NULL reads as Others: the review nudge's one entry.
  { id: "c-hp", name: "Haryana Police", group_id: null },
];
const RULES = () => [
  { id: "r-jee", keyword: "jee", group_id: "g-eng" },
  { id: "r-comedk", keyword: "comedk", group_id: "g-eng" },
  { id: "r-sbi", keyword: "sbi", group_id: "g-bank" },
];
// Engineering 2 (one spelled differently), Banking 1, Others 2 (a category the list no longer knows, and none).
const EXAMS = [
  { exam_category: "JEE Main" },
  { exam_category: "jee-main" },
  { exam_category: "SBI PO" },
  { exam_category: "Retired Category" },
  { exam_category: null },
];

// ─── The fake backend: the migration's RPCs over three in-memory tables ─────
const OPS = {
  admin_add_exam_group: (b, a) => ({ ...b.ensure(a.group_name) }),
  admin_rename_exam_group: (b, a) => {
    const g = b.db.groups.find((x) => x.id === a.target_group_id);
    if (!g) throw new Error("That group no longer exists.");
    g.name = tidy(a.new_name);
    g.slug = slugOf(g.name);
    return { ...g };
  },
  admin_delete_exam_group: (b, a) => {
    const g = b.db.groups.find((x) => x.id === a.target_group_id);
    if (!g) throw new Error("That group no longer exists.");
    const others = b.othersId();
    const moved = b.db.categories.filter((c) => c.group_id === g.id).map((c) => c.id);
    const keywords = b.db.rules.filter((r) => r.group_id === g.id).map((r) => r.keyword);
    for (const c of b.db.categories) if (c.group_id === g.id) c.group_id = others;
    b.db.rules = b.db.rules.filter((r) => r.group_id !== g.id);
    b.db.groups = b.db.groups.filter((x) => x.id !== g.id);
    return { name: g.name, moved_category_ids: moved, rule_keywords: keywords };
  },
  admin_reorder_exam_groups: (b, a) => {
    a.group_ids.forEach((id, i) => {
      const g = b.db.groups.find((x) => x.id === id);
      if (g && !g.is_system) g.sort_order = (i + 1) * 10;
    });
    return null;
  },
  admin_set_exam_category_group: (b, a) => {
    if (!b.db.groups.some((g) => g.id === a.target_group_id)) throw new Error("That group no longer exists.");
    const c = b.db.categories.find((x) => x.id === a.target_category_id);
    if (!c) throw new Error("That category no longer exists.");
    c.group_id = a.target_group_id;
    return null;
  },
  admin_add_exam_group_rule: (b, a) => {
    const keyword = norm(a.rule_keyword);
    const g = b.ensure(a.group_name);
    let rule = b.db.rules.find((r) => r.keyword === keyword);
    if (rule) rule.group_id = g.id;
    else {
      rule = { id: `r-new-${++b.seq}`, keyword, group_id: g.id };
      b.db.rules.push(rule);
    }
    const moved = [];
    if (!g.is_system) {
      for (const c of b.db.categories) {
        if (b.inOthers(c) && b.match(c.name)?.group_id === g.id) {
          c.group_id = g.id;
          moved.push(c.id);
        }
      }
    }
    return { rule: { ...rule }, moved_category_ids: moved };
  },
  admin_delete_exam_group_rule: (b, a) => {
    b.db.rules = b.db.rules.filter((r) => r.id !== a.rule_id);
    return null;
  },
  admin_refile_exam_categories: (b) => {
    let n = 0;
    for (const c of b.db.categories) {
      if (!b.inOthers(c)) continue;
      const to = b.match(c.name)?.group_id ?? b.othersId();
      if (to !== c.group_id) {
        c.group_id = to;
        n++;
      }
    }
    return n;
  },
  admin_add_exam_category: (b, a) => {
    const name = tidy(a.category_name);
    const existing = b.db.categories.find((c) => c.name === name);
    if (existing) return { ...existing };
    if (!b.migrated) {
      const row = { id: `c-new-${++b.seq}`, name };
      b.db.categories.push(row);
      return { ...row };
    }
    const group_id = a.group_name ? b.ensure(a.group_name).id : b.match(name)?.group_id ?? b.othersId();
    const row = { id: `c-new-${++b.seq}`, name, group_id };
    b.db.categories.push(row);
    return { ...row };
  },
  admin_delete_exam_category: (b, a) => {
    b.db.categories = b.db.categories.filter((c) => c.id !== a.category_id);
    return null;
  },
};

const SUGGEST_POLICE = () => ({ data: { suggestion: { group: "Police", is_new: true, reason: "A state police recruitment exam." } }, error: null });
/** What supabase.functions.invoke gives back when the function was never deployed: a bare gateway 404. */
const NOT_DEPLOYED = () => ({
  data: null,
  error: { message: "Edge Function returned a non-2xx status code", context: { status: 404, json: async () => { throw new Error("not json"); } } },
});

const backend = {
  reset() {
    this.calls = [];
    this.invokes = [];
    this.reads = [];
    this.fail = {};
    // Per-call refusals: (args) => message | null, for a chain that fails halfway.
    this.failIf = {};
    // Per-RPC latency in ms (or (args) => ms). The write lands AFTER the wait, as on a
    // slow server — so a read sent meanwhile sees the database without it.
    this.delay = {};
    // Per-step replacements for one RPC's reply (cleared here, so no step leaks into the next).
    this.override = {};
    this.seq = 0;
    this.migrated = true;
    this.db = { groups: GROUPS(), categories: CATEGORIES(), rules: RULES() };
    this.suggest = SUGGEST_POLICE;
  },
  othersId() {
    return this.db.groups.find((g) => g.is_system)?.id ?? null;
  },
  ensure(name) {
    const clean = tidy(name);
    const hit = this.db.groups.find((g) => keyOf(g.name) === keyOf(clean));
    if (hit) return hit;
    const order = Math.max(0, ...this.db.groups.filter((g) => !g.is_system).map((g) => g.sort_order)) + 10;
    const row = { id: `g-new-${++this.seq}`, name: clean, slug: slugOf(clean), sort_order: order, is_system: false };
    this.db.groups.push(row);
    return row;
  },
  match(name) {
    const hay = ` ${norm(name)} `;
    let best = null;
    for (const r of this.db.rules) if (hay.includes(` ${r.keyword} `) && (!best || r.keyword.length > best.keyword.length)) best = r;
    return best;
  },
  inOthers(c) {
    return !c.group_id || c.group_id === this.othersId();
  },
  rpc(name, args) {
    this.calls.push({ name, args });
    const run = () => {
      const refusal = this.fail[name] ?? this.failIf[name]?.(args);
      if (refusal) return { data: null, error: { message: refusal } };
      if (this.override[name]) return { data: this.override[name](args), error: null };
      const op = OPS[name];
      if (!op) return { data: null, error: { message: `unexpected rpc ${name}` } };
      try {
        return { data: op(this, args), error: null };
      } catch (e) {
        return { data: null, error: { message: e.message } };
      }
    };
    const wait = typeof this.delay[name] === "function" ? this.delay[name](args) : this.delay[name];
    return wait ? new Promise((done) => setTimeout(() => done(run()), wait)) : Promise.resolve(run());
  },
  table(q) {
    const cols = String(q.columns ?? "*").split(",").map((s) => s.trim()).filter(Boolean);
    if (!this.migrated && (q.table !== "exam_categories" || cols.includes("group_id"))) {
      return { data: null, error: q.table === "exam_categories" ? { code: "42703", message: "column exam_categories.group_id does not exist" } : { code: "42P01", message: `relation "public.${q.table}" does not exist` } };
    }
    const rows = { exam_categories: this.db.categories, exam_groups: this.db.groups, exam_group_rules: this.db.rules }[q.table];
    if (!rows) return { data: null, error: { message: `unexpected table ${q.table}` } };
    const pick = (row) => (cols.includes("*") ? { ...row } : Object.fromEntries(cols.map((c) => [c, row[c] ?? null])));
    return { data: rows.map(pick), error: null };
  },
  from(table) {
    const q = { table, columns: null };
    const api = {
      select: (columns) => { q.columns = columns; return api; },
      order: () => api,
      then: (resolve, reject) => {
        this.reads.push({ table: q.table, columns: q.columns });
        return Promise.resolve(this.table(q)).then(resolve, reject);
      },
    };
    return api;
  },
  invoke(name, opts) {
    this.invokes.push({ name, body: opts?.body });
    return Promise.resolve(this.suggest(opts?.body));
  },
};
backend.reset();
globalThis.__groupsBackend = backend;
globalThis.__groupsToasts = [];
const toasts = globalThis.__groupsToasts;
const callsOf = (name) => backend.calls.filter((c) => c.name === name);
const rpcNames = () => backend.calls.map((c) => c.name);

// ─── Bundle ─────────────────────────────────────────────────────────────────
const STUBS = {
  "@/integrations/supabase/client": `
    export const supabase = {
      rpc: (name, args) => globalThis.__groupsBackend.rpc(name, args),
      functions: { invoke: (name, opts) => globalThis.__groupsBackend.invoke(name, opts) },
      from: (table) => globalThis.__groupsBackend.from(table),
    };`,
  // sonner's toast is callable (the Undo toasts) and has kinds; every call is kept with its options.
  sonner: `
    const keep = (kind) => (message, opts) => { globalThis.__groupsToasts.push({ kind, message, opts }); return globalThis.__groupsToasts.length; };
    export const toast = Object.assign(keep("message"), {
      success: keep("success"), error: keep("error"), info: keep("info"), warning: keep("warning"), message: keep("message"), dismiss: () => {},
    });`,
};
const OUT = resolve(ROOT, ".exam-groups-admin-panels-test-bundle.mjs");
process.on("exit", () => { try { rmSync(OUT, { force: true }); } catch {} });
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { flushSync } from "react-dom";
      import { createRoot } from "react-dom/client";
      import ExamCategoriesPanel from "@/components/admin/ExamCategoriesPanel";
      import ExamGroupsPanel from "@/components/admin/ExamGroupsPanel";
      export { React, createRoot, flushSync, ExamCategoriesPanel, ExamGroupsPanel };`,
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
        b.onResolve({ filter: /^(@\/|sonner$)/ }, (args) => (STUBS[args.path] ? { path: args.path, namespace: "stub" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: STUBS[args.path], loader: "tsx" }));
        b.onResolve({ filter: /[.]css$/ }, (args) => ({ path: args.path, namespace: "no-css" }));
        b.onLoad({ filter: /.*/, namespace: "no-css" }, () => ({ contents: "", loader: "js" }));
      },
    },
  ],
});
const { React, createRoot, flushSync, ExamCategoriesPanel, ExamGroupsPanel } = await import(pathToFileURL(OUT).href);
const h = React.createElement;

// ─── The host: holds the three lists the way the console does ───────────────
const host = { state: null };
function Host({ panels, groupsKnown, loading, exams, examCategoriesKnown, initial }) {
  const [categories, setCategories] = React.useState(initial.categories);
  const [groups, setGroups] = React.useState(initial.groups);
  const [rules, setRules] = React.useState(initial.rules);
  host.state = { categories, groups, rules };
  const props = {
    categories, onCategoriesChange: setCategories,
    groups, onGroupsChange: setGroups,
    rules, onRulesChange: setRules,
    loading, exams, examCategoriesKnown, groupsKnown,
  };
  return h("div", null, panels.map((name) => h("div", { key: name, "data-panel": name }, h(name === "categories" ? ExamCategoriesPanel : ExamGroupsPanel, props))));
}

// ─── Runner + DOM helpers ───────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mounted = [];
async function step(name, fn) {
  backend.reset();
  toasts.length = 0;
  host.state = null;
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
    }
    await sleep(30);
    document.body.innerHTML = "";
    document.body.removeAttribute("style");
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
const body = () => text(document.body);
const keydown = (target, init) => target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
function type(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
/** A click in the browser's order: React's post-click re-render before the button's default action (see admin-topics-panel.test.mjs). */
function realClick(el) {
  const flush = () => flushSync(() => {});
  window.addEventListener("click", flush, { once: true });
  try {
    el.click();
  } finally {
    window.removeEventListener("click", flush);
  }
}

function mount({ panels = ["categories"], groupsKnown = true, loading = false, exams = EXAMS, examCategoriesKnown = true, initial } = {}) {
  if (!groupsKnown) backend.migrated = false;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const start = initial ?? (groupsKnown
    ? { categories: CATEGORIES(), groups: GROUPS(), rules: RULES() }
    : { categories: CATEGORIES().map(({ id, name }) => ({ id, name })), groups: [], rules: [] });
  root.render(h(Host, { panels, groupsKnown, loading, exams, examCategoriesKnown, initial: start }));
  mounted.push({ container, root });
}

// Categories panel
const catsPanel = () => document.querySelector('[data-panel="categories"]');
const sections = () => [...catsPanel().querySelectorAll('[role="group"]')];
const sectionNames = () => sections().map((el) => el.getAttribute("aria-label"));
const section = (name) => sections().find((el) => el.getAttribute("aria-label") === name);
const chipNames = (root) => [...(root?.querySelectorAll("li") ?? [])].map((li) => text(li.querySelector("span")));
const draftInput = () => document.getElementById("category-draft");
const groupLine = () => text(document.getElementById("category-draft-group"));
const addButton = () => catsPanel().querySelector('form button[type="submit"]');
async function addDraft() {
  const button = await waitFor(() => { const b = addButton(); return b && !b.disabled ? b : null; }, "the Add button enabled");
  realClick(button);
}
/**
 * The element whose aria-label is exactly `label`. Compared by hand: jsdom's
 * selector engine finds nothing for a quoted attribute value holding "&"
 * ("Banking & Insurance"), where a browser would.
 */
const labelled = (label, root = document) => [...root.querySelectorAll("[aria-label]")].find((el) => el.getAttribute("aria-label") === label) ?? null;
async function openMoveMenu(categoryName) {
  const trigger = await waitFor(() => labelled(`Move ${categoryName}`, catsPanel()), `Move ${categoryName}`);
  keydown(trigger, { key: "Enter" });
  return waitFor(() => document.querySelector('[role="menu"]'), "the Move to menu");
}

// Groups panel
const groupsPanel = () => document.querySelector('[data-panel="groups"]');
const groupRows = () => [...(groupsPanel()?.querySelectorAll('ul[aria-label="Groups in library order"] > li') ?? [])];
const rowName = (li) => text(li.querySelector("p span"));
const rowNames = () => groupRows().map(rowName);
const row = (name) => groupRows().find((li) => rowName(li) === name);
const groupDraft = () => document.getElementById("group-draft");
const groupAddButton = () => groupDraft().closest("form").querySelector('button[type="submit"]');
/** "keyword → group" per row: the three cells' texts (the row is a flex row with no spaces between them). */
const ruleRows = () => [...(groupsPanel()?.querySelectorAll('ul[aria-label="Rules"] > li') ?? [])]
  .map((li) => (li.children.length >= 3 ? [...li.children].slice(0, 3).map(text).join(" ") : text(li)));
async function openRules() {
  const trigger = await waitFor(() => [...groupsPanel().querySelectorAll("button")].find((b) => text(b).startsWith("Rules")), "the Rules toggle");
  trigger.click();
  return waitFor(() => labelled("Rule keyword"), "the rules section open");
}

/** Open a Select by its trigger's label and pick the option whose text is exactly `optionText`. */
async function pickOption(triggerLabel, optionText) {
  const trigger = await waitFor(() => labelled(triggerLabel), `the “${triggerLabel}” picker`);
  keydown(trigger, { key: "Enter" });
  const option = await waitFor(() => [...document.querySelectorAll('[role="option"]')].find((o) => text(o) === optionText), `the option “${optionText}”`);
  option.click();
  await waitFor(() => !document.querySelector('[role="listbox"]'), "the picker closed");
}
const toastOf = (kind, needle) => toasts.find((t) => t.kind === kind && String(t.message).includes(needle));
const stateCategory = (id) => host.state.categories.find((c) => c.id === id);
/** What holds the focus, for a failure message: its id, else its label, else its tag. */
const focusName = () => document.activeElement?.id || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName;

console.log("\nexam-groups-admin-panels.test.mjs");

// ─── Categories panel ───────────────────────────────────────────────────────
await step("categories: one section per group in admin order, chips under their group, empty groups left out, nothing called", async () => {
  mount({ initial: { categories: CATEGORIES(), groups: [...GROUPS(), G("g-med", "Medical", 20)], rules: RULES() } });
  await waitFor(() => sections().length > 0, "the sections");
  eq(sectionNames(), ["Engineering", "Banking & Insurance", "Others"], "sections in admin order; empty Medical left out");
  eq(chipNames(section("Engineering")), ["BITSAT", "JEE Main"], "Engineering's chips");
  eq(chipNames(section("Banking & Insurance")), ["SBI PO"], "Banking's chips");
  eq(chipNames(section("Others")), ["Haryana Police", "Others"], "a NULL group reads as Others; the Others category last");
  assert(text(section("Engineering").querySelector("h3")).endsWith("2"), `section header carries its count: ${text(section("Engineering").querySelector("h3"))}`);
  const jee = [...section("Engineering").querySelectorAll("li")].find((li) => text(li).startsWith("JEE Main"));
  assert(text(jee).includes("2"), "usage count still on the chip (two spellings of JEE Main)");
  assert(!body().includes("Exam groups need"), "no migration caption once groups are known");
  eq(backend.calls.length + backend.invokes.length + backend.reads.length, 0, "mounting calls nothing");
});

await step("categories: Move to lists every group with the current one checked; a pick calls admin_set_exam_category_group and the chip changes section", async () => {
  mount();
  const menu = await openMoveMenu("BITSAT");
  const items = [...menu.querySelectorAll('[role="menuitemcheckbox"]')];
  eq(items.map(text), ["Engineering", "Banking & Insurance", "Others"], "every group, admin order");
  eq(items.map((i) => i.getAttribute("aria-checked")), ["true", "false", "false"], "the current group is checked");
  items[1].click();
  await waitFor(() => callsOf("admin_set_exam_category_group").length === 1, "the move RPC");
  eq(callsOf("admin_set_exam_category_group")[0].args, { target_category_id: "c-bitsat", target_group_id: "g-bank" }, "argument names and values");
  await waitFor(() => chipNames(section("Banking & Insurance")).includes("BITSAT"), "BITSAT under Banking");
  assert(!chipNames(section("Engineering")).includes("BITSAT"), "and gone from Engineering");
  eq(stateCategory("c-bitsat").group_id, "g-bank", "the console's state follows");
  await waitFor(() => toastOf("success", 'Moved "BITSAT" to Banking & Insurance'), "a success toast");
});

await step("categories: a refused move jumps back and says why", async () => {
  backend.fail.admin_set_exam_category_group = "That group no longer exists.";
  mount();
  const menu = await openMoveMenu("JEE Main");
  [...menu.querySelectorAll('[role="menuitemcheckbox"]')].find((i) => text(i) === "Others").click();
  await waitFor(() => toastOf("error", "That group no longer exists."), "the database's own message");
  await waitFor(() => chipNames(section("Engineering")).includes("JEE Main"), "JEE Main back under Engineering");
  eq(stateCategory("c-jee").group_id, "g-eng", "state reverted");
});

await step("categories: a move made from the keyboard leaves the focus on the chip's Move button in its new section", async () => {
  mount();
  const menu = await openMoveMenu("BITSAT");
  const item = [...menu.querySelectorAll('[role="menuitemcheckbox"]')].find((i) => text(i) === "Banking & Insurance");
  item.focus();
  keydown(item, { key: "Enter" });
  await waitFor(() => chipNames(section("Banking & Insurance")).includes("BITSAT"), "BITSAT under Banking");
  await waitFor(() => toastOf("success", 'Moved "BITSAT"'), "the move landed");
  await waitFor(
    () => document.activeElement === labelled("Move BITSAT", section("Banking & Insurance")),
    `the focus on BITSAT's Move button, not lost with the old chip (on: ${document.activeElement?.tagName})`,
  );
});

await step("add row, a rule matches: “Will be filed under Engineering”, no Gemini call, Add files it there and writes no rule", async () => {
  mount();
  type(await waitFor(draftInput, "the add field"), "COMEDK UGET");
  await waitFor(() => groupLine().includes("Will be filed under Engineering"), "the rule's prediction");
  assert(groupLine().includes("rule “comedk”"), `the rule is named: ${groupLine()}`);
  await sleep(700);
  eq(backend.invokes.length, 0, "a rule answered: Gemini is not asked");
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the add RPC");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "COMEDK UGET", group_name: "Engineering" }, "filed under the rule's group");
  eq(backend.reads[0], { table: "exam_categories", columns: "id, name, group_id" }, "the duplicate guard re-reads the list, with groups");
  eq(callsOf("admin_add_exam_group_rule").length, 0, "a rule already said so: nothing to learn");
  eq(callsOf("admin_add_exam_group").length, 0, "no group created");
  await waitFor(() => chipNames(section("Engineering")).includes("COMEDK UGET"), "the new chip under Engineering");
  const ok = await waitFor(() => toastOf("success", 'Added "COMEDK UGET"'), "the success toast");
  eq(ok.opts?.description, "Filed under Engineering.", "the toast says where it went");
});

await step("add row, no rule: waits 600 ms after typing stops, asks Gemini once, shows the suggestion; Add creates the group, files the category, records the rule", async () => {
  mount();
  const input = await waitFor(draftInput, "the add field");
  type(input, "Delhi");
  await sleep(150);
  type(input, "Delhi Police");
  await waitFor(() => groupLine().includes("Checking which group fits…"), "the waiting line");
  await sleep(400);
  eq(backend.invokes.length, 0, "nothing asked before the name sits still for 600 ms");
  await waitFor(() => backend.invokes.length === 1, "one suggestion request");
  eq(backend.invokes[0], { name: "exam-group-suggest", body: { action: "suggest", category: "Delhi Police", groups: ["Engineering", "Banking & Insurance", "Others"] } }, "the request names the draft and every group");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "the suggestion");
  eq(text(labelled("Group for the new category")), "Police (new)", "the picker defaults to the suggestion");

  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "the rule write");
  eq(rpcNames(), ["admin_add_exam_group", "admin_add_exam_category", "admin_add_exam_group_rule"], "group, category, rule — in that order");
  eq(callsOf("admin_add_exam_group")[0].args, { group_name: "Police" }, "the new group");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "Delhi Police", group_name: "Police" }, "the category, filed under it");
  eq(callsOf("admin_add_exam_group_rule")[0].args, { rule_keyword: "delhi police", group_name: "Police" }, "the lesson: the whole name, normalised");
  await waitFor(() => chipNames(section("Police")).includes("Delhi Police"), "a Police section with the new chip");
  eq(sectionNames(), ["Engineering", "Banking & Insurance", "Police", "Others"], "the new group sits before Others");
  const police = host.state.groups.find((g) => g.name === "Police");
  assert(police && !police.is_system, "the console's groups gained Police");
  eq(stateCategory(host.state.categories.find((c) => c.name === "Delhi Police").id).group_id, police.id, "the category points at it");
  assert(host.state.rules.some((r) => r.keyword === "delhi police" && r.group_id === police.id), "the console's rules gained the lesson");
  const ok = await waitFor(() => toastOf("success", 'Added "Delhi Police"'), "the success toast");
  assert(String(ok.opts?.description).includes("Later names with “delhi police” go there too."), `the toast says what was learned: ${ok.opts?.description}`);
  await sleep(700);
  eq(backend.invokes.length, 1, "the cleared draft asks nothing more");
});

await step("add row: Gemini unavailable → “No rule matched — filed under Others”; Add files there with no rule; an undeployed function is not asked again", async () => {
  backend.suggest = NOT_DEPLOYED;
  mount();
  type(await waitFor(draftInput, "the add field"), "Vocational Course");
  await waitFor(() => groupLine().includes("No rule matched — filed under Others"), "the fallback line");
  eq(text(labelled("Group for the new category")), "Others", "the picker shows Others");
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the add RPC");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "Vocational Course", group_name: "Others" }, "filed under Others");
  eq(callsOf("admin_add_exam_group_rule").length, 0, "nothing learned from no answer");
  eq(callsOf("admin_add_exam_group").length, 0, "no group created");

  type(draftInput(), "Kerala Police");
  await waitFor(() => groupLine().includes("No rule matched — filed under Others"), "straight to the fallback");
  assert(!groupLine().includes("Checking"), "no waiting line once the function is known to be missing");
  await sleep(800);
  eq(backend.invokes.length, 1, "the missing function is asked once per visit");
});

await step("add row: a draft that starts at a word of a chip and stops inside one is a search — never sent to Gemini, and the row says so; a whole word of a chip is a name and is asked about", async () => {
  // Beside the fixture's Haryana Police: a three-word chip and a Devanagari one.
  const more = [
    { id: "c-dpc", name: "Delhi Police Constable", group_id: "g-oth" },
    { id: "c-dp-hi", name: "दिल्ली पुलिस", group_id: "g-oth" },
  ];
  backend.db.categories.push(...more.map((c) => ({ ...c })));
  mount({ initial: { categories: [...CATEGORIES(), ...more.map((c) => ({ ...c }))], groups: GROUPS(), rules: RULES() } });
  const input = await waitFor(draftInput, "the add field");
  // The start of a chip, a later word of one, a second word cut short, and Devanagari.
  for (const draft of ["har", "poli", "police cons", "पुलि"]) {
    type(input, draft);
    // The status line and the group line render together: once one shows this draft, so does the other.
    await waitFor(() => body().includes(`Press Enter to add ${draft}.`), `the row reads “${draft}”`);
    assert(
      groupLine().includes("No rule matched — no suggestion while this reads as part of an existing name"),
      `“${draft}” reads as a search, not a name to ask about: ${groupLine()}`,
    );
    await sleep(700);
    eq(backend.invokes.length, 0, `“${draft}”: nothing sent`);
  }
  type(input, "Haryana");
  await waitFor(() => backend.invokes.length === 1, "the request for a whole word");
  eq(backend.invokes[0].body.category, "Haryana", "the word, as typed");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "its suggestion");
  await sleep(100);
  eq(backend.invokes.length, 1, "asked exactly once");
});

await step("add row: a whole new name that only begins a chip's word (“BITS” beside “BITSAT”) says no suggestion was asked for, not “filed under Others”; the picker still files it and the pick is learned", async () => {
  mount();
  type(await waitFor(draftInput, "the add field"), "BITS");
  await waitFor(
    () => groupLine() === "No rule matched — no suggestion while this reads as part of an existing name; pick a group if it is new.",
    `the search line: ${groupLine()}`,
  );
  assert(!groupLine().includes("filed under"), "told apart from the line for an answer that never came");
  eq(text(labelled("Group for the new category")), "Others", "the picker defaults to Others");
  await sleep(700);
  eq(backend.invokes.length, 0, "Gemini is not asked");
  await pickOption("Group for the new category", "Engineering");
  await waitFor(() => groupLine().includes("Will be filed under Engineering — your pick."), `the pick: ${groupLine()}`);
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "the rule write");
  eq(rpcNames(), ["admin_add_exam_category", "admin_add_exam_group_rule"], "no group to create: Engineering exists");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "BITS", group_name: "Engineering" }, "filed under the pick");
  eq(callsOf("admin_add_exam_group_rule")[0].args, { rule_keyword: "bits", group_name: "Engineering" }, "and learned, so the next “BITS …” files itself");
  const ok = await waitFor(() => toastOf("success", 'Added "BITS"'), "the success toast");
  eq(ok.opts?.description, "Filed under Engineering. Later names with “bits” go there too.", "the toast says what was learned");
  await waitFor(() => chipNames(section("Engineering")).includes("BITS"), "the new chip under Engineering");
  eq(backend.invokes.length, 0, "and Gemini was never asked");
});

await step("add row: a reply for a name the admin has since changed is dropped", async () => {
  backend.suggest = (b) => new Promise((done) => {
    const reply = (group, ms) => setTimeout(() => done({ data: { suggestion: { group, is_new: true, reason: "" } }, error: null }), ms);
    if (b.category === "Delhi Police") reply("Police", 500);
    else reply("Kerala Services", 30);
  });
  mount();
  const input = await waitFor(draftInput, "the add field");
  type(input, "Delhi Police");
  await waitFor(() => backend.invokes.length === 1, "the first request");
  type(input, "Kerala Police");
  const t0 = Date.now();
  while (!groupLine().includes("Suggested: Kerala Services")) {
    assert(!groupLine().includes("Suggested: Police"), "the slow reply for “Delhi Police” must not land on “Kerala Police”");
    assert(Date.now() - t0 < 3000, "timed out waiting for the Kerala suggestion");
    await sleep(5);
  }
  eq(backend.invokes.map((i) => i.body.category), ["Delhi Police", "Kerala Police"], "one request per settled name");
  assert(groupLine().includes("Suggested: Kerala Services (new group)"), groupLine());
});

await step("add row: the admin's pick beats the suggestion and is learned; “New group…” takes a typed name and blocks Add until it has one", async () => {
  mount();
  const input = await waitFor(draftInput, "the add field");
  type(input, "Delhi Police");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "the suggestion");
  await pickOption("Group for the new category", "Engineering");
  await waitFor(() => groupLine().includes("Will be filed under Engineering — your pick."), `the override line: ${groupLine()}`);
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "the rule write");
  eq(rpcNames(), ["admin_add_exam_category", "admin_add_exam_group_rule"], "no group to create: Engineering exists");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "Delhi Police", group_name: "Engineering" }, "the pick wins");
  eq(callsOf("admin_add_exam_group_rule")[0].args, { rule_keyword: "delhi police", group_name: "Engineering" }, "and is learned");

  backend.calls.length = 0;
  type(draftInput(), "Mumbai Police");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "the next suggestion");
  await pickOption("Group for the new category", "New group…");
  const name = await waitFor(() => labelled("New group name"), "the new group's name field");
  await waitFor(() => groupLine().includes("Type the new group's name."), "asks for the name");
  assert(addButton().disabled, "Add waits for a name");
  type(name, "Law & Order");
  await waitFor(() => groupLine().includes("Will be filed under Law & Order (new group) — your pick."), `the typed group: ${groupLine()}`);
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "the rule write");
  eq(rpcNames(), ["admin_add_exam_group", "admin_add_exam_category", "admin_add_exam_group_rule"], "group first");
  eq(callsOf("admin_add_exam_group")[0].args, { group_name: "Law & Order" }, "the typed group");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "Mumbai Police", group_name: "Law & Order" }, "filed under it");
  eq(callsOf("admin_add_exam_group_rule")[0].args, { rule_keyword: "mumbai police", group_name: "Law & Order" }, "and learned");
});

await step("add row: picking Others by hand files there and teaches nothing; a failed rule write is a toast, not a failed add", async () => {
  mount();
  type(await waitFor(draftInput, "the add field"), "Delhi Police");
  await waitFor(() => groupLine().includes("Suggested: Police"), "the suggestion");
  await pickOption("Group for the new category", "Others");
  await waitFor(() => groupLine().includes("Will be filed under Others — your pick."), groupLine());
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the add");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "Delhi Police", group_name: "Others" }, "filed under Others");
  await sleep(50);
  eq(callsOf("admin_add_exam_group_rule").length, 0, "a rule into the catch-all teaches nothing");

  backend.fail.admin_add_exam_group_rule = "Keyword cannot be empty.";
  type(draftInput(), "Mumbai Police");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "the suggestion");
  await addDraft();
  await waitFor(() => toastOf("error", "The rule for “mumbai police” was not saved"), "the rule's failure is said");
  assert(toastOf("success", 'Added "Mumbai Police"'), "the add itself succeeded");
  await waitFor(() => chipNames(section("Police")).includes("Mumbai Police"), "the chip is in");
});

await step("add row: Enter before the suggestion is back files where the row says (Others), learns nothing, and a reply still out changes nothing", async () => {
  backend.suggest = () => new Promise((done) => setTimeout(() => done(SUGGEST_POLICE()), 300));
  mount();
  // Inside the 600 ms: nothing has been asked yet.
  type(await waitFor(draftInput, "the add field"), "Delhi Police");
  await waitFor(() => groupLine().includes("Checking which group fits…"), "the waiting line");
  eq(text(labelled("Group for the new category")), "Others", "the picker shows where it would go now");
  await addDraft();
  await waitFor(() => toastOf("success", 'Added "Delhi Police"'), "added");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "Delhi Police", group_name: "Others" }, "filed where the row said");
  await sleep(800);
  eq(backend.invokes.length, 0, "the cleared row cancels the wait: Gemini is never asked");
  eq(callsOf("admin_add_exam_group_rule").length + callsOf("admin_add_exam_group").length, 0, "nothing learned, no group");

  // With the request already out: its reply lands on an empty row.
  type(draftInput(), "Mumbai Police");
  await waitFor(() => backend.invokes.length === 1, "the request is out");
  await addDraft();
  await waitFor(() => toastOf("success", 'Added "Mumbai Police"'), "added");
  await sleep(500);
  eq(callsOf("admin_add_exam_category")[1].args, { category_name: "Mumbai Police", group_name: "Others" }, "filed where the row said");
  eq(callsOf("admin_add_exam_group_rule").length + callsOf("admin_add_exam_group").length, 0, "the late reply teaches nothing");
  assert(!document.getElementById("category-draft-group"), "and puts no group line back on the empty row");
});

await step("add row: a name typed while the last add is still out is kept when that add lands", async () => {
  backend.delay.admin_add_exam_category = 250;
  mount();
  type(await waitFor(draftInput, "the add field"), "COMEDK UGET");
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the add is out");
  type(draftInput(), "Delhi Police");
  await waitFor(() => toastOf("success", 'Added "COMEDK UGET"'), "the add landed");
  await sleep(30);
  eq(draftInput().value, "Delhi Police", "the next name is not wiped");
  eq(host.state.categories.find((c) => c.name === "COMEDK UGET")?.group_id, "g-eng", "and the first one is in, under Engineering");
  // The field is also the search: the kept name hides every other chip until it is cleared.
  assert(body().includes("Nothing called Delhi Police yet."), "the kept name still searches");
  keydown(draftInput(), { key: "Escape" });
  await waitFor(() => chipNames(section("Engineering")).includes("COMEDK UGET"), "the new chip under Engineering once the search is cleared");
});

await step("add row: a chip removed or moved while an add is out stays removed and moved; the add's re-read still brings another tab's changes", async () => {
  // Another tab, before this add: NEET UG added, Haryana Police removed.
  backend.db.categories.push({ id: "c-neet", name: "NEET UG", group_id: "g-oth" });
  backend.db.categories = backend.db.categories.filter((c) => c.id !== "c-hp");
  backend.delay.admin_add_exam_category = 300;
  mount();
  type(await waitFor(draftInput, "the add field"), "COMEDK UGET");
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the add is out (its re-read done)");
  // The field is also the search: clear it to see every chip again.
  keydown(draftInput(), { key: "Escape" });

  (await waitFor(() => labelled("Remove SBI PO", catsPanel()), "every chip back in view")).click();
  await waitFor(() => !stateCategory("c-sbi"), "SBI PO removed");
  const menu = await openMoveMenu("BITSAT");
  [...menu.querySelectorAll('[role="menuitemcheckbox"]')].find((i) => text(i) === "Banking & Insurance").click();
  await waitFor(() => toastOf("success", 'Moved "BITSAT"'), "BITSAT moved");

  await waitFor(() => toastOf("success", 'Added "COMEDK UGET"'), "the add landed");
  await sleep(30);
  assert(!stateCategory("c-sbi"), "the removed chip does not come back with the add's older read");
  assert(!chipNames(catsPanel()).includes("SBI PO"), "not on screen either");
  eq(stateCategory("c-bitsat").group_id, "g-bank", "the moved chip does not jump back");
  assert(chipNames(section("Banking & Insurance")).includes("BITSAT"), "BITSAT stays under Banking");
  assert(chipNames(section("Engineering")).includes("COMEDK UGET"), "the new chip is in");
  assert(chipNames(section("Others")).includes("NEET UG"), "the other tab's add shows");
  assert(!stateCategory("c-hp"), "and its removal too");
});

await step("add row: a missing function found by a request still out stops the next name's request too", async () => {
  backend.suggest = () => new Promise((done) => setTimeout(() => done(NOT_DEPLOYED()), 300));
  mount();
  const input = await waitFor(draftInput, "the add field");
  type(input, "Delhi Police");
  await waitFor(() => backend.invokes.length === 1, "the first request");
  // Its own 600 ms start now; the first reply (not deployed) lands at 300.
  type(input, "Kerala Police");
  await waitFor(() => groupLine().includes("No rule matched — filed under Others"), "the fallback");
  await sleep(800);
  eq(backend.invokes.length, 1, "the function, known to be missing, is not asked again");
});

await step("add row: a reply that lands while the same name waits again is used, not asked for twice", async () => {
  backend.suggest = () => new Promise((done) => setTimeout(() => done(SUGGEST_POLICE()), 400));
  mount();
  const input = await waitFor(draftInput, "the add field");
  type(input, "Delhi Police");
  await waitFor(() => backend.invokes.length === 1, "the request");
  type(input, "");
  await sleep(20);
  // Waits 600 ms again; the first reply lands meanwhile.
  type(input, "Delhi Police");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "the suggestion");
  await sleep(300);
  eq(backend.invokes.length, 1, "one name, one request");
});

await step("add row: a group picked here follows its rename in the groups panel, and a delete there drops the pick — never a new group under the old name", async () => {
  mount({ panels: ["categories", "groups"] });
  type(await waitFor(draftInput, "the add field"), "Delhi Police");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "the suggestion");
  await pickOption("Group for the new category", "Engineering");
  await waitFor(() => groupLine().includes("Will be filed under Engineering — your pick."), `the pick: ${groupLine()}`);

  labelled("Rename Engineering").click();
  const input = await waitFor(() => labelled("New name for Engineering"), "the rename field");
  type(input, "Engineering & Tech");
  keydown(input, { key: "Enter" });
  await waitFor(() => rowNames()[0] === "Engineering & Tech", "renamed");
  await waitFor(() => groupLine().includes("Will be filed under Engineering & Tech — your pick."), `the pick follows the rename: ${groupLine()}`);
  eq(text(labelled("Group for the new category")), "Engineering & Tech", "the picker too, not “Engineering (new)”");

  labelled("Delete Engineering & Tech").click();
  await waitFor(() => !rowNames().includes("Engineering & Tech"), "deleted");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), `the pick is dropped, back to the suggestion: ${groupLine()}`);
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the add");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "Delhi Police", group_name: "Police" }, "filed under the suggestion");
  assert(!backend.db.groups.some((g) => keyOf(g.name).startsWith("engineering")), "no Engineering group re-created under either name");
});

await step("add row: a lesson that also files categories waiting in Others says so", async () => {
  const waiting = { id: "c-dpc", name: "Delhi Police Constable", group_id: "g-oth" };
  backend.db.categories.push({ ...waiting });
  mount({ initial: { categories: [...CATEGORIES(), { ...waiting }], groups: GROUPS(), rules: RULES() } });
  type(await waitFor(draftInput, "the add field"), "Delhi Police");
  await waitFor(() => groupLine().includes("Suggested: Police (new group)"), "the suggestion");
  await addDraft();
  const ok = await waitFor(() => toastOf("success", 'Added "Delhi Police"'), "added");
  eq(ok.opts?.description, "Filed under Police. Later names with “delhi police” go there too, and 1 category from Others moved there now.", "the toast names the side effect");
  const police = host.state.groups.find((g) => g.name === "Police");
  await waitFor(() => stateCategory("c-dpc").group_id === police?.id, "Delhi Police Constable moved with the lesson");
  await waitFor(() => chipNames(section("Police")).includes("Delhi Police Constable"), "and shows under Police");
});

await step("remove + Undo: the category comes back into the group it was in", async () => {
  mount();
  const remove = await waitFor(() => labelled("Remove BITSAT", catsPanel()), "BITSAT's remove button");
  remove.click();
  await waitFor(() => callsOf("admin_delete_exam_category").length === 1, "the delete RPC");
  eq(callsOf("admin_delete_exam_category")[0].args, { category_id: "c-bitsat" }, "delete args");
  await waitFor(() => !chipNames(section("Engineering")).includes("BITSAT"), "the chip is gone");
  const removed = await waitFor(() => toastOf("message", 'Removed "BITSAT"'), "the Undo toast");
  eq(removed.opts?.action?.label, "Undo", "an Undo action");
  await removed.opts.action.onClick();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the re-add");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "BITSAT", group_name: "Engineering" }, "back into its own group, not re-filed by the rules");
  await waitFor(() => chipNames(section("Engineering")).includes("BITSAT"), "the chip is back under Engineering");
});

await step("remove: two out at once — each chip stays busy until its own delete lands", async () => {
  backend.delay.admin_delete_exam_category = (a) => (a.category_id === "c-bitsat" ? 300 : 30);
  mount();
  (await waitFor(() => labelled("Remove BITSAT", catsPanel()), "BITSAT's remove button")).click();
  labelled("Remove SBI PO", catsPanel()).click();
  await waitFor(() => toastOf("message", 'Removed "SBI PO"'), "the quick one landed");
  await sleep(30);
  assert(labelled("Remove BITSAT", catsPanel())?.disabled, "BITSAT's button stays disabled while its own delete is out");
  await waitFor(() => toastOf("message", 'Removed "BITSAT"'), "the slow one landed");
  eq(callsOf("admin_delete_exam_category").map((c) => c.args.category_id), ["c-bitsat", "c-sbi"], "one delete each, never a second for the slow one");
});

await step("before the migration: the flat chip cloud, a one-line caption, and the add row exactly as it was", async () => {
  mount({ groupsKnown: false });
  await waitFor(() => chipNames(catsPanel()).length === 5, "the chips");
  eq(sections().length, 0, "no sections");
  assert(!catsPanel().querySelector('button[aria-label^="Move "]'), "no Move to");
  assert(body().includes("Exam groups need 20261202000000_exam_groups.sql"), "the caption names the file");
  type(draftInput(), "COMEDK UGET");
  await waitFor(() => body().includes("Press Enter to add COMEDK UGET."), "today's status line");
  assert(!document.getElementById("category-draft-group"), "no group line");
  assert(!labelled("Group for the new category"), "no group picker");
  await sleep(700);
  eq(backend.invokes.length, 0, "Gemini is never asked");
  await addDraft();
  await waitFor(() => callsOf("admin_add_exam_category").length === 1, "the add");
  eq(backend.reads[0], { table: "exam_categories", columns: "id, name" }, "the re-read names no new column");
  eq(callsOf("admin_add_exam_category")[0].args, { category_name: "COMEDK UGET" }, "the one-argument call");
  await waitFor(() => chipNames(catsPanel()).includes("COMEDK UGET"), "the new chip");

  labelled("Remove SBI PO", catsPanel()).click();
  const removed = await waitFor(() => toastOf("message", 'Removed "SBI PO"'), "the Undo toast");
  await removed.opts.action.onClick();
  await waitFor(() => callsOf("admin_add_exam_category").length === 2, "the re-add");
  eq(callsOf("admin_add_exam_category")[1].args, { category_name: "SBI PO" }, "Undo without a group");
});

// ─── Groups panel ───────────────────────────────────────────────────────────
await step("groups, before the migration: one calm card naming the file, nothing else, nothing called", async () => {
  mount({ panels: ["groups"], groupsKnown: false });
  await waitFor(() => body().includes("Exam groups need 20261202000000_exam_groups.sql"), "the card");
  assert(body().includes("the layer above categories"), "one sentence on what the layer is");
  eq(groupsPanel().querySelectorAll("input, button").length, 0, "nothing to press");
  eq(backend.calls.length + backend.reads.length + backend.invokes.length, 0, "nothing called");
});

await step("both panels after a console load that failed (groupsKnown null): no claim that the migration is missing", async () => {
  mount({ panels: ["categories", "groups"], groupsKnown: null, initial: { categories: [], groups: [], rules: [] } });
  await waitFor(() => body().includes("Exam groups could not be loaded"), "the groups card says what happened");
  assert(body().includes("Refresh the console to try again."), "and what to do");
  assert(!body().includes("Exam groups need"), "a load that failed was blamed on a missing migration");
  assert(!body().includes("20261202000000"), "the migration file is named anyway");
  eq(backend.calls.length, 0, "nothing called");
});

await step("groups, while loading: a skeleton, not the migration card", async () => {
  mount({ panels: ["groups"], groupsKnown: false, loading: true });
  await waitFor(() => groupsPanel().querySelector('[aria-busy="true"]'), "the skeleton");
  assert(!body().includes("Exam groups need"), "groupsKnown is unknown while loading");
});

await step("groups: rows in admin order with category and exam counts; Others last with no actions; the nudge counts what sits in Others", async () => {
  mount({ panels: ["groups"] });
  await waitFor(() => groupRows().length === 3, "three rows");
  eq(rowNames(), ["Engineering", "Banking & Insurance", "Others"], "admin order, Others last");
  assert(text(row("Engineering")).includes("2 categories · 2 exams"), text(row("Engineering")));
  assert(text(row("Banking & Insurance")).includes("1 category · 1 exam"), text(row("Banking & Insurance")));
  assert(text(row("Others")).includes("2 categories · 2 exams"), `unknown and empty categories count under Others: ${text(row("Others"))}`);
  eq(row("Others").querySelectorAll("button").length, 0, "Others: no rename, delete or arrows");
  assert(labelled("Move Engineering up").disabled, "the first group cannot go up");
  assert(labelled("Move Banking & Insurance down").disabled, "the last ordinary group cannot pass Others");
  const stats = [...groupsPanel().querySelectorAll("dl > div")].map(text);
  eq(stats, ["Groups3", "Unsorted1"], "the header stats");
  // Not "filed … automatically": a category the admin filed under Others on purpose sits there too.
  assert(body().includes("1 category sits in Others — move any that belong elsewhere."), "the review nudge (the Others category itself does not count)");
  eq(backend.calls.length + backend.reads.length + backend.invokes.length, 0, "mounting calls nothing: the console already holds every list");
});

await step("groups: add — a duplicate is blocked, a new one lands before Others, an idempotent reply for a known id is not added twice", async () => {
  mount({ panels: ["groups"] });
  const input = await waitFor(groupDraft, "the add field");
  type(input, "engineering");
  await waitFor(() => body().includes("Already a group: Engineering."), "the duplicate verdict");
  assert(groupAddButton().disabled, "Add is disabled");

  type(input, "Police");
  await waitFor(() => !groupAddButton().disabled, "Add enabled");
  realClick(groupAddButton());
  await waitFor(() => callsOf("admin_add_exam_group").length === 1, "the add RPC");
  eq(callsOf("admin_add_exam_group")[0].args, { group_name: "Police" }, "add args");
  await waitFor(() => rowNames().includes("Police"), "the new row");
  eq(rowNames(), ["Engineering", "Banking & Insurance", "Police", "Others"], "before Others");
  assert(host.state.groups.some((g) => g.name === "Police"), "the console's state follows");
  assert(toastOf("success", 'Added "Police"'), "a success toast");

  // Another admin's spelling the RPC folds into an existing group: it answers with that group's row.
  backend.override.admin_add_exam_group = () => ({ ...backend.db.groups.find((g) => g.id === "g-bank") });
  type(groupDraft(), "Banks and Insurers");
  await waitFor(() => !groupAddButton().disabled, "Add enabled");
  realClick(groupAddButton());
  await waitFor(() => toastOf("error", '"Banking & Insurance" already exists'), "the guard's toast");
  eq(rowNames().length, 4, "no second Banking row");
});

await step("groups: inline rename — a clash is refused before any call, Enter saves, Escape cancels", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Rename Engineering"), "the pencil")).click();
  const input = await waitFor(() => labelled("New name for Engineering"), "the rename field");
  eq(input.value, "Engineering", "starts from the current name");
  type(input, "banking & insurance");
  await waitFor(() => text(row("Engineering") ?? groupRows()[0]).includes("“Banking & Insurance” already exists."), "the clash is said");
  keydown(input, { key: "Enter" });
  await sleep(50);
  eq(callsOf("admin_rename_exam_group").length, 0, "a clash never reaches the database");

  type(input, "Engineering & Tech");
  keydown(input, { key: "Enter" });
  await waitFor(() => callsOf("admin_rename_exam_group").length === 1, "the rename RPC");
  eq(callsOf("admin_rename_exam_group")[0].args, { target_group_id: "g-eng", new_name: "Engineering & Tech" }, "rename args");
  await waitFor(() => rowNames()[0] === "Engineering & Tech", "the row renamed");
  eq(host.state.groups.find((g) => g.id === "g-eng").slug, "engineering-tech", "the slug the server returned");
  const ok = toastOf("success", 'Renamed to "Engineering & Tech"');
  assert(ok && String(ok.opts?.description).includes("?group=engineering-tech"), "the toast says the library link changed");

  labelled("Rename Banking & Insurance").click();
  const other = await waitFor(() => labelled("New name for Banking & Insurance"), "the second rename field");
  type(other, "Banks");
  keydown(other, { key: "Escape" });
  await waitFor(() => !labelled("New name for Banking & Insurance"), "back to the row");
  eq(callsOf("admin_rename_exam_group").length, 1, "Escape saves nothing");
  assert(rowNames().includes("Banking & Insurance"), "the name is unchanged");
  assert(!labelled("Rename Others"), "Others cannot be renamed");
  assert(!labelled("Delete Others"), "or deleted");
});

await step("groups: reorder — the arrow swaps with the neighbour, sends the whole order, and keeps the keyboard focus on the row", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Move Banking & Insurance up"), "the up arrow")).click();
  await waitFor(() => callsOf("admin_reorder_exam_groups").length === 1, "the reorder RPC");
  eq(callsOf("admin_reorder_exam_groups")[0].args, { group_ids: ["g-bank", "g-eng"] }, "the ordinary groups, new order; Others never sent");
  await waitFor(() => rowNames()[0] === "Banking & Insurance", "the row moved up");
  eq(rowNames(), ["Banking & Insurance", "Engineering", "Others"], "Others stays last");
  eq(host.state.groups.map((g) => [g.id, g.sort_order]), [["g-bank", 10], ["g-eng", 20], ["g-oth", 100000]], "sort_order as the RPC writes it");
  assert(labelled("Move Banking & Insurance up").disabled, "now first");
  await waitFor(() => document.activeElement === labelled("Move Banking & Insurance down"), "focus moved to the arrow that still works");
});

await step("groups: delete + Undo — categories go to Others, rules go with the group; Undo re-creates it, moves them back, restores its rules and its place", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Delete Engineering"), "the delete button")).click();
  await waitFor(() => callsOf("admin_delete_exam_group").length === 1, "the delete RPC");
  eq(callsOf("admin_delete_exam_group")[0].args, { target_group_id: "g-eng" }, "delete args");
  await waitFor(() => !rowNames().includes("Engineering"), "the row is gone");
  eq(stateCategory("c-jee").group_id, "g-oth", "its categories read as Others");
  eq(stateCategory("c-bitsat").group_id, "g-oth", "both of them");
  eq(host.state.rules.map((r) => r.id), ["r-sbi"], "its rules went with it");
  const removed = await waitFor(() => toastOf("message", "Removed Engineering"), "the Undo toast");
  eq(removed.opts?.description, "2 categories moved to Others, 2 rules removed.", "what moved, said");
  eq(removed.opts?.action?.label, "Undo", "an Undo action");

  const before = backend.calls.length;
  removed.opts.action.onClick();
  await waitFor(() => toastOf("success", "Restored Engineering"), "restored");
  const chain = backend.calls.slice(before);
  eq(chain.map((c) => c.name), [
    "admin_add_exam_group",
    "admin_set_exam_category_group", "admin_set_exam_category_group",
    "admin_add_exam_group_rule", "admin_add_exam_group_rule",
    "admin_reorder_exam_groups",
  ], "the Undo chain, in order");
  const fresh = chain[0];
  eq(fresh.args, { group_name: "Engineering" }, "the group again, by name");
  const newId = host.state.groups.find((g) => g.name === "Engineering")?.id;
  assert(newId && newId !== "g-eng", `a new id: ${newId}`);
  eq(chain.slice(1, 3).map((c) => c.args), [
    { target_category_id: "c-jee", target_group_id: newId },
    { target_category_id: "c-bitsat", target_group_id: newId },
  ], "its categories back into it");
  eq(chain.slice(3, 5).map((c) => c.args), [
    { rule_keyword: "jee", group_name: "Engineering" },
    { rule_keyword: "comedk", group_name: "Engineering" },
  ], "its rules back");
  eq(chain[5].args, { group_ids: [newId, "g-bank"] }, "and its old place, first");
  eq(rowNames(), ["Engineering", "Banking & Insurance", "Others"], "the list as it was");
  eq([stateCategory("c-jee").group_id, stateCategory("c-bitsat").group_id], [newId, newId], "state: categories back");
  eq(host.state.rules.filter((r) => r.group_id === newId).map((r) => r.keyword).sort(), ["comedk", "jee"], "state: rules back");
});

await step("groups: Undo of a delete keeps an arrow click made since — the group goes back beside its old neighbour, not the whole old order", async () => {
  const extra = [G("g-med", "Medical", 20), G("g-law", "Law", 50)];
  backend.db.groups.push(...extra.map((g) => ({ ...g })));
  mount({ panels: ["groups"], initial: { categories: CATEGORIES(), groups: [...GROUPS(), ...extra], rules: RULES() } });
  await waitFor(() => groupRows().length === 5, "five rows");
  eq(rowNames(), ["Engineering", "Medical", "Banking & Insurance", "Law", "Others"], "the starting order");
  labelled("Delete Medical").click();
  const removed = await waitFor(() => toastOf("message", "Removed Medical"), "the Undo toast");
  await waitFor(() => !rowNames().includes("Medical"), "Medical is gone");
  labelled("Move Law up").click();
  await waitFor(() => callsOf("admin_reorder_exam_groups").length === 1, "the arrow click is sent");
  eq(rowNames(), ["Engineering", "Law", "Banking & Insurance", "Others"], "Law above Banking now");

  removed.opts.action.onClick();
  await waitFor(() => toastOf("success", "Restored Medical"), "restored");
  const newId = host.state.groups.find((g) => g.name === "Medical")?.id;
  eq(callsOf("admin_reorder_exam_groups")[1]?.args, { group_ids: ["g-eng", newId, "g-law", "g-bank"] }, "Medical back after Engineering; Law keeps its place above Banking");
  eq(rowNames(), ["Engineering", "Medical", "Law", "Banking & Insurance", "Others"], "the list");
  eq(
    backend.db.groups.filter((g) => !g.is_system).sort((a, b) => a.sort_order - b.sort_order).map((g) => g.name),
    ["Engineering", "Medical", "Law", "Banking & Insurance"],
    "and the database",
  );
});

await step("groups: Undo of a delete leaves a keyword pointed at another group since where it is, and restores the rest", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Delete Engineering"), "the delete button")).click();
  const removed = await waitFor(() => toastOf("message", "Removed Engineering"), "the Undo toast");
  await openRules();
  type(labelled("Rule keyword"), "jee");
  await pickOption("Group for the rule", "Banking & Insurance");
  realClick(await waitFor(() => [...groupsPanel().querySelectorAll('form button[type="submit"]')].find((b) => text(b) === "Add rule" && !b.disabled), "Add rule enabled"));
  await waitFor(() => toastOf("success", "Rule added"), "jee → Banking & Insurance, after the delete");

  const before = backend.calls.length;
  removed.opts.action.onClick();
  const ok = await waitFor(() => toastOf("success", "Restored Engineering"), "restored");
  eq(
    backend.calls.slice(before).filter((c) => c.name === "admin_add_exam_group_rule").map((c) => c.args),
    [{ rule_keyword: "comedk", group_name: "Engineering" }],
    "only the keyword nobody has touched since goes back",
  );
  eq(backend.db.rules.find((r) => r.keyword === "jee")?.group_id, "g-bank", "the database: jee still files under Banking & Insurance");
  eq(host.state.rules.find((r) => r.keyword === "jee")?.group_id, "g-bank", "and so does the panel");
  eq(ok.opts?.description, "“jee” now files under another group and stays there.", "the toast says why it was left");
});

await step("groups: Undo into a group re-made by hand since: a keyword already pointing at it is neither sent again nor called “another group”", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Delete Engineering"), "the delete button")).click();
  const removed = await waitFor(() => toastOf("message", "Removed Engineering"), "the Undo toast");
  await openRules();
  type(labelled("Rule keyword"), "jee");
  await pickOption("Group for the rule", "New group…");
  type(await waitFor(() => labelled("New group name", groupsPanel()), "the new group's name field"), "Engineering");
  realClick(await waitFor(() => [...groupsPanel().querySelectorAll('form button[type="submit"]')].find((b) => text(b) === "Add rule" && !b.disabled), "Add rule enabled"));
  await waitFor(() => toastOf("success", "Rule added"), "Engineering re-made with jee");
  const remade = backend.db.groups.find((g) => g.name === "Engineering");

  const before = backend.calls.length;
  removed.opts.action.onClick();
  const ok = await waitFor(() => toastOf("success", "Restored Engineering"), "restored");
  eq(
    backend.calls.slice(before).filter((c) => c.name === "admin_add_exam_group_rule").map((c) => c.args),
    [{ rule_keyword: "comedk", group_name: "Engineering" }],
    "jee already files there: only comedk is sent",
  );
  eq(ok.opts?.description, undefined, "nothing was left elsewhere, so nothing to explain");
  eq(host.state.rules.filter((r) => r.group_id === remade.id).map((r) => r.keyword).sort(), ["comedk", "jee"], "both rules in the group");
});

await step("groups: Undo leaves alone a category the admin filed elsewhere after the delete (both panels on one state)", async () => {
  mount({ panels: ["categories", "groups"] });
  (await waitFor(() => labelled("Delete Engineering"), "the delete button")).click();
  const removed = await waitFor(() => toastOf("message", "Removed Engineering"), "the Undo toast");
  await waitFor(() => chipNames(section("Others")).includes("JEE Main"), "the categories panel re-sections at once");
  eq(sectionNames(), ["Banking & Insurance", "Others"], "no Engineering section");

  const menu = await openMoveMenu("JEE Main");
  [...menu.querySelectorAll('[role="menuitemcheckbox"]')].find((i) => text(i) === "Banking & Insurance").click();
  await waitFor(() => stateCategory("c-jee").group_id === "g-bank", "JEE Main filed under Banking by hand");

  const before = backend.calls.length;
  removed.opts.action.onClick();
  await waitFor(() => toastOf("success", "Restored Engineering"), "restored");
  const moves = backend.calls.slice(before).filter((c) => c.name === "admin_set_exam_category_group");
  eq(moves.map((c) => c.args.target_category_id), ["c-bitsat"], "only the one still in Others goes back");
  eq(stateCategory("c-jee").group_id, "g-bank", "the hand-filed one stays put");
  await waitFor(() => chipNames(section("Engineering")).includes("BITSAT"), "Engineering's section is back with BITSAT");
});

await step("both panels on one state: a move refused in one and a rule landing in the other in the same tick — neither write is lost", async () => {
  // The two replies land in one timer turn, before React renders either. The
  // second write must build on the first, not on the list both panels last
  // rendered with: built on that, it drops the first panel's change.
  let deadline = 0;
  const together = () => Math.max(0, deadline - Date.now());
  backend.fail.admin_set_exam_category_group = "That group no longer exists.";
  backend.delay.admin_set_exam_category_group = together;
  backend.delay.admin_add_exam_group_rule = together;
  mount({ panels: ["categories", "groups"] });
  await openRules();
  type(labelled("Rule keyword"), "Haryana Police");
  await pickOption("Group for the rule", "Engineering");
  await waitFor(() => body().includes("1 category in Others would move"), "the rule's preview");

  deadline = Date.now() + 200;
  const menu = await openMoveMenu("SBI PO");
  [...menu.querySelectorAll('[role="menuitemcheckbox"]')].find((i) => text(i) === "Engineering").click();
  await waitFor(() => stateCategory("c-sbi").group_id === "g-eng", "the optimistic move");
  const addRule = [...groupsPanel().querySelectorAll('form button[type="submit"]')].find((b) => text(b) === "Add rule");
  realClick(addRule);
  await waitFor(() => toastOf("error", "That group no longer exists."), "the move refused");
  await waitFor(() => toastOf("success", "Rule added · 1 category moved"), "the rule landed");
  assert(Date.now() >= deadline, "the two replies did not wait for each other");
  await sleep(30);
  eq(stateCategory("c-sbi").group_id, "g-bank", "the refused move's jump back");
  eq(stateCategory("c-hp").group_id, "g-eng", "the rule's move of Haryana Police");
  await waitFor(() => chipNames(section("Banking & Insurance")).includes("SBI PO"), "SBI PO back under Banking on screen");
  await waitFor(() => chipNames(section("Engineering")).includes("Haryana Police"), "Haryana Police under Engineering on screen");
});

await step("rules: collapsed by default; rows read keyword → group; add a rule for a new group (it files what sits in Others), repoint a keyword, delete with Undo", async () => {
  mount({ panels: ["groups"] });
  await waitFor(() => body().includes("3 rules"), "the count on the toggle");
  eq(ruleRows().length, 0, "collapsed: no rows in the page");
  await openRules();
  eq(ruleRows(), ["comedk → Engineering", "jee → Engineering", "sbi → Banking & Insurance"], "keyword → group, alphabetical");

  type(labelled("Rule keyword"), "Haryana Police");
  await waitFor(() => body().includes("Pick the group it files under."), "asks for the group");
  const addRule = () => [...groupsPanel().querySelectorAll('form button[type="submit"]')].find((b) => /Add rule|Repoint/.test(text(b)));
  assert(addRule().disabled, "no group yet: disabled");
  await pickOption("Group for the rule", "New group…");
  type(await waitFor(() => labelled("New group name", groupsPanel()), "the new group's name field"), "Police");
  await waitFor(() => body().includes("Press Enter to add “haryana police” → Police (new group); 1 category in Others would move."), "the preview counts what would move");
  realClick(addRule());
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "the rule RPC");
  eq(rpcNames(), ["admin_add_exam_group", "admin_add_exam_group_rule"], "the new group first, so the list has its row");
  eq(callsOf("admin_add_exam_group_rule")[0].args, { rule_keyword: "haryana police", group_name: "Police" }, "rule args");
  await waitFor(() => toastOf("success", "Rule added · 1 category moved"), "the toast counts the move");
  const police = host.state.groups.find((g) => g.name === "Police");
  eq(stateCategory("c-hp").group_id, police?.id, "Haryana Police moved into Police");
  await waitFor(() => ruleRows().includes("haryana police → Police"), "the new row");
  await waitFor(() => !body().includes("sits in Others — move any that belong elsewhere"), "the nudge clears");

  type(labelled("Rule keyword"), "SBI");
  await pickOption("Group for the rule", "Engineering");
  await waitFor(() => body().includes("“sbi” files under Banking & Insurance now; this points it at Engineering."), "the repoint warning");
  await waitFor(() => text(addRule()) === "Repoint", "the button says what it does");
  realClick(addRule());
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 2, "the repoint");
  eq(callsOf("admin_add_exam_group_rule")[1].args, { rule_keyword: "sbi", group_name: "Engineering" }, "repoint args");
  await waitFor(() => toastOf("success", "Rule repointed · 0 categories moved"), "the toast says repointed, not added");
  await waitFor(() => ruleRows().includes("sbi → Engineering"), "the row follows");
  eq(host.state.rules.filter((r) => r.keyword === "sbi").map((r) => [r.id, r.group_id]), [["r-sbi", "g-eng"]], "same rule, replaced by id — not a second one");

  labelled("Delete rule comedk").click();
  await waitFor(() => callsOf("admin_delete_exam_group_rule").length === 1, "the delete RPC");
  eq(callsOf("admin_delete_exam_group_rule")[0].args, { rule_id: "r-comedk" }, "delete args");
  await waitFor(() => !ruleRows().some((r) => r.startsWith("comedk")), "the row is gone");
  const removed = await waitFor(() => toastOf("message", "Removed the rule “comedk”"), "the Undo toast");
  await removed.opts.action.onClick();
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 3, "Undo re-adds it");
  eq(callsOf("admin_add_exam_group_rule")[2].args, { rule_keyword: "comedk", group_name: "Engineering" }, "same keyword, same group");
  await waitFor(() => ruleRows().includes("comedk → Engineering"), "the row is back");
});

await step("rules: two deletes out at once — each row stays busy until its own delete lands", async () => {
  backend.delay.admin_delete_exam_group_rule = (a) => (a.rule_id === "r-jee" ? 300 : 30);
  mount({ panels: ["groups"] });
  await openRules();
  labelled("Delete rule jee").click();
  labelled("Delete rule sbi").click();
  await waitFor(() => toastOf("message", "Removed the rule “sbi”"), "the quick one landed");
  await sleep(30);
  assert(labelled("Delete rule jee")?.disabled, "jee's button stays disabled while its own delete is out");
  await waitFor(() => toastOf("message", "Removed the rule “jee”"), "the slow one landed");
  eq(callsOf("admin_delete_exam_group_rule").map((c) => c.args.rule_id), ["r-jee", "r-sbi"], "one delete each");
});

await step("rules: Re-run rules refiles through the RPC, says how many, then reads all three lists again", async () => {
  // A rule the console has not seen (added in another tab) that files Haryana Police.
  backend.db.rules.push({ id: "r-police", keyword: "police", group_id: "g-eng" });
  mount({ panels: ["groups"] });
  await openRules();
  realClick(await waitFor(() => [...groupsPanel().querySelectorAll("button")].find((b) => text(b) === "Re-run rules"), "the Re-run button"));
  await waitFor(() => callsOf("admin_refile_exam_categories").length === 1, "the refile RPC");
  eq(callsOf("admin_refile_exam_categories")[0].args, { only_unfiled: true }, "only what sits in Others");
  await waitFor(() => toastOf("success", "1 category re-filed"), "the count");
  await waitFor(() => backend.reads.length === 3, "the three lists re-read");
  eq(backend.reads.map((r) => r.table).sort(), ["exam_categories", "exam_group_rules", "exam_groups"], "categories, groups and rules");
  await waitFor(() => stateCategory("c-hp")?.group_id === "g-eng", "the console's categories follow the database");
  eq(host.state.rules.length, 4, "and its rules (the other tab's included)");
  await waitFor(() => ruleRows().includes("police → Engineering"), "the new rule is listed");
});

await step("groups: an Undo that fails halfway says so, never “Restored”, still restores the rest, and shows the database once every write has landed", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Delete Engineering"), "the delete button")).click();
  const removed = await waitFor(() => toastOf("message", "Removed Engineering"), "the Undo toast");
  // Another tab removed JEE Main meanwhile, so its move back is refused at once; BITSAT's lands late.
  backend.db.categories = backend.db.categories.filter((c) => c.id !== "c-jee");
  backend.delay.admin_set_exam_category_group = (a) => (a.target_category_id === "c-bitsat" ? 200 : 0);
  removed.opts.action.onClick();
  const said = await waitFor(() => toastOf("error", "Engineering is back, but not all of it"), "the failure is said");
  eq(said.opts?.description, "That category no longer exists.", "in the database's own words");
  await sleep(400);
  assert(!toastOf("success", "Restored"), "no success toast for a half-done Undo");
  const engineering = backend.db.groups.find((g) => g.name === "Engineering");
  assert(engineering, "the group itself was re-created");
  eq(backend.db.categories.find((c) => c.id === "c-bitsat").group_id, engineering.id, "the database: BITSAT went back");
  eq(stateCategory("c-bitsat").group_id, engineering.id, "the panel agrees: its re-read waited for the slow write");
  assert(!stateCategory("c-jee"), "and shows JEE Main gone, as the database has it");
  eq(backend.db.rules.filter((r) => r.group_id === engineering.id).map((r) => r.keyword).sort(), ["comedk", "jee"], "one refused category does not cost the group its rules");
  eq(host.state.rules.filter((r) => r.group_id === engineering.id).map((r) => r.keyword).sort(), ["comedk", "jee"], "the panel's rules too");
  await waitFor(() => rowNames().includes("Engineering"), "the row is back");
});

await step("groups: an Undo whose rule is refused keeps the rest it restored — categories, the other rule, its place — and says so", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Delete Engineering"), "the delete button")).click();
  const removed = await waitFor(() => toastOf("message", "Removed Engineering"), "the Undo toast");
  backend.failIf.admin_add_exam_group_rule = (a) => (a.rule_keyword === "comedk" ? "That keyword was refused." : null);
  removed.opts.action.onClick();
  const said = await waitFor(() => toastOf("error", "Engineering is back, but not all of it"), "the failure is said");
  eq(said.opts?.description, "That keyword was refused.", "in the database's own words");
  assert(!toastOf("success", "Restored"), "no success toast");
  const engineering = backend.db.groups.find((g) => g.name === "Engineering");
  await waitFor(() => [stateCategory("c-jee")?.group_id, stateCategory("c-bitsat")?.group_id].every((id) => id === engineering.id), "both categories back");
  await waitFor(() => rowNames()[0] === "Engineering", "first again: its place came back too");
  eq(host.state.rules.filter((r) => r.group_id === engineering.id).map((r) => r.keyword), ["jee"], "only the rule that landed is shown");
});

await step("groups: after a rename is saved or cancelled the focus is back on the row's Rename button", async () => {
  mount({ panels: ["groups"] });
  (await waitFor(() => labelled("Rename Engineering"), "the pencil")).click();
  const input = await waitFor(() => labelled("New name for Engineering"), "the rename field");
  input.focus();
  keydown(input, { key: "Escape" });
  await waitFor(() => document.activeElement === labelled("Rename Engineering"), "Escape hands the focus back");
  labelled("Rename Engineering").click();
  const again = await waitFor(() => labelled("New name for Engineering"), "the rename field again");
  again.focus();
  type(again, "Engineering & Tech");
  keydown(again, { key: "Enter" });
  await waitFor(() => document.activeElement === labelled("Rename Engineering & Tech"), "a save hands it back too");
});

await step("groups and rules: a name typed while the last add is still out is kept when it lands", async () => {
  backend.delay.admin_add_exam_group = 200;
  mount({ panels: ["groups"] });
  type(await waitFor(groupDraft, "the add field"), "Police");
  realClick(await waitFor(() => (!groupAddButton().disabled ? groupAddButton() : null), "Add enabled"));
  await waitFor(() => callsOf("admin_add_exam_group").length === 1, "the add is out");
  type(groupDraft(), "Judiciary");
  await waitFor(() => rowNames().includes("Police"), "Police added");
  await sleep(30);
  eq(groupDraft().value, "Judiciary", "the next group name is not wiped");

  backend.delay.admin_add_exam_group_rule = 200;
  await openRules();
  type(labelled("Rule keyword"), "clat");
  await pickOption("Group for the rule", "Engineering");
  realClick(await waitFor(() => [...groupsPanel().querySelectorAll('form button[type="submit"]')].find((b) => text(b) === "Add rule" && !b.disabled), "Add rule enabled"));
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "the rule is out");
  type(labelled("Rule keyword"), "ailet");
  await waitFor(() => toastOf("success", "Rule added"), "the rule landed");
  await sleep(30);
  eq(labelled("Rule keyword").value, "ailet", "the next keyword is not wiped");
});

await step("groups and rules: an add that lands while the admin is typing in another field leaves the focus there", async () => {
  backend.delay.admin_add_exam_group = 200;
  backend.delay.admin_add_exam_group_rule = 200;
  mount({ panels: ["groups"] });
  await openRules();
  type(await waitFor(groupDraft, "the add field"), "Police");
  realClick(await waitFor(() => (!groupAddButton().disabled ? groupAddButton() : null), "Add enabled"));
  await waitFor(() => callsOf("admin_add_exam_group").length === 1, "the group add is out");
  const keyword = labelled("Rule keyword");
  keyword.focus();
  await waitFor(() => rowNames().includes("Police"), "Police added");
  await sleep(30);
  assert(document.activeElement === keyword, `the focus stays in the rule keyword field (on: ${focusName()})`);

  type(keyword, "clat");
  await pickOption("Group for the rule", "Engineering");
  // Radix hands the focus back to the picker's trigger a task after the list closes; let it land
  // first, or it lands after the move below (no person clicks that fast).
  await waitFor(() => document.activeElement === labelled("Group for the rule"), `the focus back on the picker (on: ${focusName()})`);
  realClick(await waitFor(() => [...groupsPanel().querySelectorAll('form button[type="submit"]')].find((b) => text(b) === "Add rule" && !b.disabled), "Add rule enabled"));
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "the rule is out");
  groupDraft().focus();
  await waitFor(() => toastOf("success", "Rule added"), "the rule landed");
  await sleep(30);
  assert(document.activeElement === groupDraft(), `the focus stays in the group field (on: ${focusName()})`);

  // Nothing else taken up meanwhile: the next entry goes on in the field it came from.
  document.activeElement.blur();
  type(groupDraft(), "Judiciary");
  realClick(await waitFor(() => (!groupAddButton().disabled ? groupAddButton() : null), "Add enabled"));
  await waitFor(() => rowNames().includes("Judiciary"), "Judiciary added");
  await waitFor(() => document.activeElement === groupDraft(), `the focus back in the group field (on: ${focusName()})`);
});

await step("rules: the preview counts what the server will move — a category whose best rule is a longer one into the same group counts too", async () => {
  const police = G("g-pol", "Police", 50);
  const longer = { id: "r-hp", keyword: "haryana police", group_id: "g-pol" };
  backend.db.groups.push({ ...police });
  backend.db.rules.push({ ...longer });
  mount({ panels: ["groups"], initial: { categories: CATEGORIES(), groups: [...GROUPS(), police], rules: [...RULES(), longer] } });
  await openRules();
  type(labelled("Rule keyword"), "police");
  await pickOption("Group for the rule", "Police");
  await waitFor(
    () => body().includes("Press Enter to add “police” → Police; 1 category in Others would move."),
    `the preview counts Haryana Police: ${text(document.getElementById("rule-draft-status"))}`,
  );
  realClick([...groupsPanel().querySelectorAll('form button[type="submit"]')].find((b) => text(b) === "Add rule"));
  await waitFor(() => toastOf("success", "Rule added · 1 category moved"), "and the server moves exactly that one");
  eq(stateCategory("c-hp").group_id, "g-pol", "Haryana Police filed under Police");
});

await step("rules: the picked group follows its rename, and a deleted group's pick is cleared — never offered back as “(new)”", async () => {
  mount({ panels: ["groups"] });
  await openRules();
  await pickOption("Group for the rule", "Engineering");
  labelled("Rename Engineering").click();
  const input = await waitFor(() => labelled("New name for Engineering"), "the rename field");
  type(input, "Engineering & Tech");
  keydown(input, { key: "Enter" });
  await waitFor(() => rowNames()[0] === "Engineering & Tech", "renamed");
  await waitFor(() => text(labelled("Group for the rule")) === "Engineering & Tech", `the pick follows: ${text(labelled("Group for the rule"))}`);
  type(labelled("Rule keyword"), "clat");
  await waitFor(() => body().includes("Press Enter to add “clat” → Engineering & Tech."), `no new group on offer: ${text(document.getElementById("rule-draft-status"))}`);

  labelled("Delete Engineering & Tech").click();
  await waitFor(() => !rowNames().includes("Engineering & Tech"), "deleted");
  await waitFor(() => text(labelled("Group for the rule")) === "Pick a group", `the pick is cleared: ${text(labelled("Group for the rule"))}`);
  assert(body().includes("Pick the group it files under."), "and the status asks for one");
});

await step("rules: Undo of a rule delete follows its group's rename, and says so when the group is gone — creating no group either way", async () => {
  mount({ panels: ["groups"] });
  await openRules();
  labelled("Delete rule comedk").click();
  const removed = await waitFor(() => toastOf("message", "Removed the rule “comedk”"), "the Undo toast");
  // Renamed before the Undo is pressed.
  labelled("Rename Engineering").click();
  const input = await waitFor(() => labelled("New name for Engineering"), "the rename field");
  type(input, "Engineering & Tech");
  keydown(input, { key: "Enter" });
  await waitFor(() => rowNames()[0] === "Engineering & Tech", "renamed");
  await removed.opts.action.onClick();
  await waitFor(() => callsOf("admin_add_exam_group_rule").length === 1, "Undo re-adds the rule");
  eq(callsOf("admin_add_exam_group_rule")[0].args, { rule_keyword: "comedk", group_name: "Engineering & Tech" }, "under the group's name now");
  eq(backend.db.groups.map((g) => g.name), ["Engineering & Tech", "Banking & Insurance", "Others"], "no group resurrected under the old name");
  await waitFor(() => ruleRows().includes("comedk → Engineering & Tech"), "the row is back");

  // Deleted before the Undo is pressed: nothing to put it back into.
  labelled("Delete rule sbi").click();
  const second = await waitFor(() => toastOf("message", "Removed the rule “sbi”"), "the second Undo toast");
  labelled("Delete Banking & Insurance").click();
  await waitFor(() => !rowNames().includes("Banking & Insurance"), "its group deleted");
  await second.opts.action.onClick();
  await waitFor(() => toastOf("error", "Could not restore the rule “sbi”"), "said");
  eq(callsOf("admin_add_exam_group_rule").length, 1, "nothing called");
  assert(!backend.db.groups.some((g) => g.name === "Banking & Insurance"), "and the group is not re-created");
});

await step("both cards are min-w-0 in every state, so a long name truncates instead of widening the Settings grid past a phone", async () => {
  // jsdom lays nothing out: the 320 px check ran in Chrome (a 50-character group name and a long
  // rule pushed the tab to 674 px without it). This pins the class that keeps it at 320.
  const cardOf = (name) => document.querySelector(`[data-panel="${name}"] > section`);
  mount({ panels: ["categories", "groups"] });
  await waitFor(() => groupRows().length === 3, "both cards");
  for (const name of ["categories", "groups"]) assert(cardOf(name)?.classList.contains("min-w-0"), `${name}: ${cardOf(name)?.className}`);
  mount({ panels: ["groups"], loading: true });
  await waitFor(() => document.querySelector('[aria-busy="true"]'), "the loading card");
  assert(document.querySelector('[aria-busy="true"]').classList.contains("min-w-0"), "the loading card too");
});

await step("groups card before the migration is min-w-0 too", async () => {
  mount({ panels: ["groups"], groupsKnown: false });
  await waitFor(() => body().includes("Exam groups need"), "the migration card");
  assert(document.querySelector('[data-panel="groups"] > section').classList.contains("min-w-0"), "the migration card");
});

await step("no React warnings and no uncaught errors were logged", async () => {
  eq(logged.uncaught, [], "uncaught errors");
  eq(logged.warnings, [], "React warnings");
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
