/**
 * admin-topics-panel.test.mjs — drives the REAL admin Topics panel
 * (src/components/admin/topics/*, src/lib/adminTopics.ts and
 * src/data/syllabusSeed/index.ts) in jsdom against an in-memory fake of the
 * admin RPCs of 20261129000000_question_topics.sql, and checks every part's
 * main action reaches the right RPC with the right argument names:
 *
 *   · migration missing → one calm card naming the file, nothing else called
 *   · health checklist + Run now (edge function) + Pause (confirm first)
 *   · review queue: approve, rename, merge into (picker), reject (confirm)
 *   · syllabus: tree, delete refused while in use, add subject
 *   · needs attention: retry, retry all, set topic through the shared picker
 *   · starter syllabus: load all, one exam per call, with the seed loader
 *
 * Harness: the one from question-topic-chip.test.mjs (esbuild bundle of the
 * real sources; the Supabase client, sonner and the seed glob stubbed in
 * memory). Skips with exit 0 when esbuild or jsdom cannot be loaded.
 * Run: node src/__tests__/admin-topics-panel.test.mjs
 */

import { readFileSync, rmSync } from "fs";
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

// ─── Fixtures ───────────────────────────────────────────────────────────────
const now = Date.now();
const iso = (ms) => new Date(now + ms).toISOString();
const N = (id, parent_id, level, name, extra = {}) => ({ id, parent_id, level, name, origin: "seed", review_status: "approved", questions: 0, ...extra });
const TREE = {
  nodes: [
    N("r1", null, 1, "JEE Main"),
    N("s-phy", "r1", 2, "Physics"),
    N("c-mech", "s-phy", 3, "Laws of Motion"),
    N("t-fric", "c-mech", 4, "Friction", { questions: 3 }),
    N("t-newton", "c-mech", 4, "Newton's Laws", { origin: "ai", review_status: "pending", questions: 2 }),
    N("s-chem", "r1", 2, "Chemistry"),
    N("c-org", "s-chem", 3, "Organic Chemistry"),
    N("t-alk", "c-org", 4, "Alkanes"),
  ],
  aliases: [{ id: "a1", parent_id: "c-mech", name: "Frictional Force", node_id: "t-fric" }],
};
const PATH = (...ids) => ids.map((id) => { const n = TREE.nodes.find((x) => x.id === id); return { id, level: n.level, name: n.name }; });
const PENDING = [
  { id: "t-newton", level: 4, name: "Newton's Laws", root_id: "r1", path: PATH("r1", "s-phy", "c-mech", "t-newton"), questions: 2, sample: "A block slides on a rough plane", created_at: iso(-3600e3) },
  { id: "t-dup", level: 4, name: "Force of Friction", root_id: "r1", path: [...PATH("r1", "s-phy", "c-mech"), { id: "t-dup", level: 4, name: "Force of Friction" }], questions: 1, sample: null, created_at: iso(-1800e3) },
];
const HEALTH = {
  questions: { total: 10, tagged: 7, ai: 6, manual: 1, untagged: 3 },
  queue: { total: 3, due: 1, needs_attention: 1, empty: 0 },
  review_pending: 2,
  roots: 1,
  state: { enabled: true, running_until: null, paused_until: null, pause_reason: null, function_url: "https://x.supabase.co/functions/v1/topic-tagger", last_tick_at: iso(-30e3), model_chain: null },
  keys: [{ slot: "primary", until: iso(600e3), reason: "429 rate limit" }],
  calls_today: 5,
  runs: [{ id: "run1", trigger: "cron", started_at: iso(-60e3), finished_at: iso(-20e3), claimed: 4, tagged: 3, inherited: 0, failed: 1, released: 0, new_nodes: 1, gemini_calls: 2, models: null, note: null, error: null }],
  cron: { installed: true, schedule: "* * * * *" },
  last_http: { status_code: 202, error: null, at: iso(-30e3) },
};
const ROOTS = [{ id: "r1", name: "JEE Main", origin: "seed", review_status: "approved", subjects: 2, chapters: 2, topics: 3, pending: 1, questions: 5 }];
const ATTENTION = [
  { question_id: "q1", exam_id: "e1", exam_name: "Mock Test 1", exam_category: "JEE Main", root_id: "r1", section_name: "Physics", q_no: 4, snippet: "What opposes motion between two surfaces?", has_image: false, attempts: 5, last_error: "reply did not parse", next_attempt_at: iso(3600e3) },
  { question_id: "q2", exam_id: "e2", exam_name: "Mock Test 2", exam_category: "Others", root_id: null, section_name: "GK", q_no: 1, snippet: "", has_image: true, attempts: 0, last_error: "empty: no text and no image", next_attempt_at: iso(3600e3) },
];
// admin_topic_questions — what the eye buttons show (20261129020000_topic_question_preview.sql).
const Q = (id, extra) => ({
  id, q_no: 1, text: "<p>?</p>", answer_type: "single", options: ["P", "Q", "R", "S"], correct_answer: "A",
  image_url: null, image_urls: [], option_image_urls: null, topic_id: null, topic_name: null, topic_source: "ai",
  versions: 1, exam_id: "e1", exam_name: "Mock Test 1", exam_category: "JEE Main", is_published: false,
  section_name: "Physics", language: "en", created_at: iso(-3600e3), ...extra,
});
const PREVIEW_BY_NODE = {
  "t-newton": { total: 2, pairs: 1, questions: [Q("pq-newton", { q_no: 7, text: "<p>A block slides on a rough incline. Which law explains why it stops?</p>", options: ["First law", "Second law", "Third law", "None"], topic_id: "t-newton", topic_name: "Newton's Laws", versions: 2 })] },
  "t-dup": { total: 1, pairs: 1, questions: [Q("pq-dup", { q_no: 3, text: "<p>The force that resists sliding is called?</p>", options: ["Friction", "Tension", "Weight", "Normal"], topic_id: "t-dup", topic_name: "Force of Friction" })] },
  "t-fric": { total: 3, pairs: 3, questions: [Q("pq-fric", { text: "<p>Which surface has the most friction?</p>", topic_id: "t-fric", topic_name: "Friction" })] },
};
const PREVIEW_BY_QUESTION = {
  q1: Q("q1", { q_no: 4, text: "<p>What opposes motion between two surfaces? Pick one.</p>", options: ["Friction", "Inertia", "Mass", "Speed"], correct_answer: "B" }),
  q2: Q("q2", { q_no: 1, text: "", options: null, correct_answer: null, image_urls: ["https://x/only-image.png"], exam_name: "Mock Test 2", exam_category: "Others", section_name: "GK" }),
};

// ─── The fake backend ───────────────────────────────────────────────────────
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_topic_tagger_health without parameters in the schema cache" } };
const backend = {
  calls: [],
  invokes: [],
  missing: false,
  handlers: {},
  reset() {
    this.calls = [];
    this.invokes = [];
    this.reads = [];
    this.missing = false;
    // What each exam holds, as syllabus_nodes has it: the exam's OWN row (root_id = its own id; `own`
    // is its origin) and the entries under it, `seed` of them made by a starter load and `other` by
    // the AI. By default a load made the exam and its 3 entries, and the AI added 5 of its own.
    this.entries = () => ({ own: "seed", seed: 3, other: 5 });
    this.tables = {
      syllabus_nodes: (q) => {
        // As postgrest-js does: a count is only given when it was asked for, on a HEAD request.
        if (q.options?.count !== "exact" || q.options?.head !== true) return { data: [], count: null, error: null };
        const { own, seed, other } = this.entries(q.filters.root_id);
        const rows = [{ level: 1, origin: own }, ...Array(seed).fill({ level: 2, origin: "seed" }), ...Array(other).fill({ level: 2, origin: "ai" })];
        const kept = rows.filter((r) => (!("origin" in q.filters) || r.origin === q.filters.origin) && (!("level" in q.gt) || r.level > q.gt.level));
        return { data: null, count: kept.length, error: null };
      },
      exam_categories: () => ({ data: [{ name: "JEE Main" }, { name: "Others" }], error: null }),
    };
    this.handlers = {
      admin_topic_tagger_health: () => ({ data: HEALTH, error: null }),
      admin_syllabus_pending: () => ({ data: PENDING, error: null }),
      admin_syllabus_roots: () => ({ data: ROOTS, error: null }),
      admin_syllabus_tree: () => ({ data: TREE, error: null }),
      admin_topic_needs_attention: () => ({ data: ATTENTION, error: null }),
      admin_syllabus_approve: (a) => ({ data: a.p_node_ids.length, error: null }),
      admin_syllabus_rename: (a) => ({ data: { id: a.p_node, name: a.p_name }, error: null }),
      admin_syllabus_merge: () => ({ data: { moved_questions: 1, merged_children: 0, moved_children: 0 }, error: null }),
      admin_syllabus_reject: () => ({ data: { requeued: 2 }, error: null }),
      admin_syllabus_add: (a) => ({ data: { id: "new", parent_id: a.p_parent, level: 2, name: a.p_name }, error: null }),
      admin_topic_retry: (a) => ({ data: a.p_question_ids ? a.p_question_ids.length : 1, error: null }),
      admin_set_question_topic: (a) => ({ data: { question_ids: [a.p_question_id], topic_id: a.p_topic_id, topic_source: "manual" }, error: null }),
      admin_topic_tagger_set_enabled: (a) => ({ data: a.p_enabled, error: null }),
      admin_syllabus_seed: () => ({ data: { created: 4, existing: 0 }, error: null }),
      admin_topic_questions: (a) => {
        if (a.p_question_ids) {
          const questions = a.p_question_ids.map((id) => PREVIEW_BY_QUESTION[id]).filter(Boolean);
          return { data: { total: questions.length, pairs: questions.length, questions }, error: null };
        }
        return { data: PREVIEW_BY_NODE[a.p_node] ?? { total: 0, pairs: 0, questions: [] }, error: null };
      },
    };
  },
  rpc(name, args) {
    this.calls.push({ name, args });
    if (this.missing) return Promise.resolve(MISSING);
    const fn = this.handlers[name];
    return Promise.resolve(fn ? fn(args) : { data: null, error: { message: `unexpected rpc ${name}` } });
  },
  // The two table reads the panel makes (adminTopics.ts): a HEAD count on syllabus_nodes, and the category names.
  from(table) {
    const query = { table, columns: null, options: null, filters: {}, gt: {} };
    const api = {
      select: (columns, options) => { query.columns = columns; query.options = options ?? null; return api; },
      eq: (column, value) => { query.filters[column] = value; return api; },
      gt: (column, value) => { query.gt[column] = value; return api; },
      then: (resolve, reject) => {
        this.reads.push(query);
        const fn = this.tables[table];
        return Promise.resolve(fn ? fn(query) : { data: null, count: null, error: { message: `unexpected table ${table}` } }).then(resolve, reject);
      },
    };
    return api;
  },
  invoke(name, opts) {
    this.invokes.push({ name, body: opts?.body });
    if (opts?.body?.action === "health") {
      return Promise.resolve({ data: { ok: true, version: "2026-11-29.tagger-1", keys: [{ slot: "primary", configured: true }, { slot: "fallback", configured: true }], key_count: 2, model_chain_env: null, knobs: {} }, error: null });
    }
    return Promise.resolve({ data: { ok: true, started: true }, error: null });
  },
};
backend.reset();
globalThis.__adminBackend = backend;
globalThis.__adminToasts = [];
const toasts = globalThis.__adminToasts;
// The bundled starter files. By default the one real file is JEE Main's, and
// ROOTS says a load made its exam's entry — so nothing is missing and a panel
// that opens loads nothing by itself. A step that wants a file that is NOT in
// the database adds it with withStarterFile().
globalThis.__seedLoaders = {
  "./jee-main.json": () => Promise.resolve({ default: { exam: "JEE Main", version: 1, subjects: [{ name: "Physics", chapters: [{ name: "Laws of Motion", topics: ["Friction", "Newton's Laws"] }] }] } }),
  "./broken.json": () => Promise.resolve({ default: { nope: true } }),
};
const SSC_MTS_FILE = { exam: "SSC MTS", version: 1, subjects: [{ name: "General Awareness", chapters: [{ name: "History", topics: ["Mughals"] }] }] };
/** Runs `fn` with one more starter file bundled. The seed module captured the loaders object: change it in place. */
async function withStarterFile(file, fn) {
  const path = `./${file.exam.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
  globalThis.__seedLoaders[path] = () => Promise.resolve({ default: file });
  try {
    await fn();
  } finally {
    delete globalThis.__seedLoaders[path];
  }
}
const callsOf = (name) => backend.calls.filter((c) => c.name === name);

// ─── Bundle ─────────────────────────────────────────────────────────────────
const STUBS = {
  "@/integrations/supabase/client": `
    export const supabase = {
      rpc: (name, args) => globalThis.__adminBackend.rpc(name, args),
      functions: { invoke: (name, opts) => globalThis.__adminBackend.invoke(name, opts) },
      from: (table) => globalThis.__adminBackend.from(table),
    };`,
  sonner: `
    export const toast = {
      success: (m) => globalThis.__adminToasts.push(["success", m]),
      error: (m) => globalThis.__adminToasts.push(["error", m]),
      info: (m) => globalThis.__adminToasts.push(["info", m]),
    };`,
};
const SEED_INDEX = resolve(ROOT, "src/data/syllabusSeed/index.ts");
const OUT = resolve(ROOT, ".admin-topics-panel-test-bundle.mjs");
process.on("exit", () => { try { rmSync(OUT, { force: true }); } catch {} });
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { flushSync } from "react-dom";
      import { createRoot } from "react-dom/client";
      import AdminTopicsPanel from "@/components/admin/topics/AdminTopicsPanel";
      export { React, createRoot, flushSync, AdminTopicsPanel };`,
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
        // The question preview renders math through lib/renderMath, which imports KaTeX's stylesheet.
        b.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "no-css" }));
        b.onLoad({ filter: /.*/, namespace: "no-css" }, () => ({ contents: "", loader: "js" }));
        // The real seed module, with Vite's lazy glob swapped for in-memory loaders.
        b.onLoad({ filter: /syllabusSeed[\\/]index\.ts$/ }, () => {
          const src = readFileSync(SEED_INDEX, "utf8");
          if (!src.includes('import.meta.glob("./*.json")')) throw new Error("seed index no longer uses import.meta.glob(\"./*.json\")");
          return { contents: src.replace('import.meta.glob("./*.json")', "globalThis.__seedLoaders"), loader: "ts" };
        });
      },
    },
  ],
});
const { React, createRoot, flushSync, AdminTopicsPanel } = await import(pathToFileURL(OUT).href);
const h = React.createElement;

// ─── Runner + DOM helpers ───────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mounted = [];
async function step(name, fn) {
  backend.reset();
  toasts.length = 0;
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
const buttons = () => [...document.querySelectorAll("button")];
const button = (needle) => buttons().find((b) => text(b) === needle) ?? buttons().find((b) => text(b).includes(needle));
const waitButton = (needle) => waitFor(() => { const b = button(needle); return b && !b.disabled ? b : null; }, `button “${needle}”`);
const menuItem = (needle) => [...document.querySelectorAll('[role="menuitem"]')].find((el) => text(el).includes(needle));
/** A button inside the list row that mentions `needle` — rows come in syllabus order, not fixture order. */
const rowButton = (needle, label) => {
  const li = [...document.querySelectorAll("li")].find((el) => text(el).includes(needle));
  return li ? [...li.querySelectorAll("button")].find((b) => text(b) === label) : undefined;
};
/** The side sheet the eye buttons open. */
const sheet = () => document.querySelector('[role="dialog"]');
const sheetButton = (label) => [...(sheet()?.querySelectorAll("button") ?? [])].find((b) => text(b).startsWith(label));
const cmdkItem = (needle) => [...document.querySelectorAll("[cmdk-item]")].find((el) => text(el).includes(needle));
const keydown = (target, init) => target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
function type(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
/**
 * A click in the order a browser delivers it. React 18 re-renders after a click
 * in a microtask. A real click reaches that microtask BEFORE the button's own
 * default action (submitting its form) runs; a scripted .click() only after, so
 * it cannot see a button that turned into a submit button under the pointer.
 * Flushing on the way out of the dispatch puts jsdom in the browser's order.
 */
function realClick(el) {
  const flush = () => flushSync(() => {});
  window.addEventListener("click", flush, { once: true });
  try {
    el.click();
  } finally {
    // A click that was never dispatched (no such button, a disabled one) must not leave the flush for a later step.
    window.removeEventListener("click", flush);
  }
}
/** Wait out a double-click's reach, so the only change under the pointer is the one the step makes (a list that just loaded counts too). */
const settle = () => sleep(550);
/** The second press and click of a double-click (detail 2), where the pointer already is. */
function secondClick(el) {
  const down = new window.MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 2 });
  el.dispatchEvent(down);
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 }));
  return down.defaultPrevented;
}
/**
 * The page's repeating timers, held instead of run, so a step can let "ten
 * seconds pass" by hand with beat(). The panel has one: the Overview's run watcher.
 */
function holdIntervals() {
  const real = { set: window.setInterval, clear: window.clearInterval };
  const live = new Map();
  let seq = 0;
  window.setInterval = (fn, ms) => { const id = `held-${++seq}`; live.set(id, { fn, ms }); return id; };
  window.clearInterval = (id) => { if (!live.delete(id)) real.clear.call(window, id); };
  return {
    live,
    beat: () => { for (const t of [...live.values()]) t.fn(); },
    release: () => { window.setInterval = real.set; window.clearInterval = real.clear; },
  };
}
/** Health while a run holds the lease for another `ms` — counted from now, not from when the suite started. */
const runningHealth = (ms = 120e3) => ({
  ...HEALTH,
  state: { ...HEALTH.state, running_until: new Date(Date.now() + ms).toISOString() },
  runs: [{ ...HEALTH.runs[0], id: "run2", trigger: "admin", started_at: new Date(Date.now() - 5e3).toISOString(), finished_at: null, claimed: 0, tagged: 0, failed: 0, new_nodes: 0, gemini_calls: 0 }, ...HEALTH.runs],
});
const healthReads = () => callsOf("admin_topic_tagger_health").length;
const refreshButton = () => document.querySelector('button[aria-label="Refresh health"]');
/** Hides or shows the tab the way a browser does: both properties move together, then the event. */
const tabVisibility = (hidden) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
  document.dispatchEvent(new window.Event("visibilitychange"));
};
/** Back to jsdom's own getters. */
const tabVisibilityRestore = () => {
  delete document.hidden;
  delete document.visibilityState;
};
/** An exam entry a starter load made, with its file in it: what ROOTS[0] is for JEE Main. */
const SSC_ROOT = { id: "r2", name: "SSC MTS", origin: "seed", review_status: "approved", subjects: 1, chapters: 1, topics: 1, pending: 0, questions: 0 };
/** What the tagger leaves for the first paper of a category: the right name, and nothing under it. */
const SSC_EMPTY = { id: "r2", name: "SSC MTS", origin: "system", review_status: "approved", subjects: 0, chapters: 0, topics: 0, pending: 0, questions: 0 };
function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(h(AdminTopicsPanel));
  mounted.push({ container, root });
}
async function openPart(label) {
  mount();
  const seg = await waitFor(() => document.querySelector('[role="group"][aria-label="Topics views"]'), "the parts switcher");
  const b = [...seg.querySelectorAll("button")].find((x) => text(x).startsWith(label));
  assert(b, `no part “${label}”`);
  b.click();
}
async function openMenu(label) {
  const trigger = await waitFor(() => document.querySelector(`button[aria-label="${label}"]`), `menu “${label}”`);
  keydown(trigger, { key: "Enter" });
  await waitFor(() => document.querySelector('[role="menu"]'), "the menu open");
}

console.log("\nadmin-topics-panel.test.mjs");

// ─── Scenarios ──────────────────────────────────────────────────────────────
await step("migration not pasted → one calm card naming the file, and nothing else is asked", async () => {
  backend.missing = true;
  mount();
  await waitFor(() => body().includes("20261129000000_question_topics.sql"), "the card naming the migration");
  assert(body().includes("not set up on this database yet"), "calm wording");
  assert(!document.querySelector('[role="alert"]'), "no red error box");
  eq(backend.calls.map((c) => c.name), ["admin_topic_tagger_health"], "only the probe ran");
  eq(backend.invokes.length, 0, "the edge function was not called");
  assert(button("Check again"), "a way to check again");
});

await step("health: checklist reads real state; Run now calls the function; Pause confirms first", async () => {
  mount();
  await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "function version in the checklist");
  for (const label of ["SQL pasted", "Function deployed", "Gemini keys configured", "Starter syllabus loaded", "Scheduler installed", "Scheduler reaches the function", "Tagging enabled"]) {
    assert(body().includes(label), `checklist line “${label}”`);
  }
  assert(body().includes("2 keys"), "key count");
  assert(body().includes("HTTP 202"), "last http status");
  assert(body().includes("70%"), "tagged percentage");
  assert(/Resting keys: primary until/.test(body()), "resting keys line");
  assert(body().includes("3 tagged") && body().includes("1 failed"), "last run summary");
  eq(backend.invokes[0], { name: "topic-tagger", body: { action: "health" } }, "health invoke");

  (await waitButton("Run now")).click();
  await waitFor(() => backend.invokes.some((i) => i.body.action === "run"), "run invoke");
  await waitFor(() => toasts.some((t) => t[0] === "success" && /started/i.test(t[1])), "a success toast");

  (await waitButton("Pause")).click();
  await waitFor(() => document.querySelector('[role="alertdialog"]'), "a confirm dialog");
  eq(callsOf("admin_topic_tagger_set_enabled").length, 0, "nothing before confirming");
  [...document.querySelectorAll('[role="alertdialog"] button')].find((b) => text(b) === "Pause").click();
  await waitFor(() => callsOf("admin_topic_tagger_set_enabled").length === 1, "set_enabled called");
  eq(callsOf("admin_topic_tagger_set_enabled")[0].args, { p_enabled: false }, "argument name and value");
});

await step("review queue: approve, rename, merge into (same level, same exam), reject after confirming", async () => {
  await openPart("New from AI");
  await waitFor(() => body().includes("A block slides on a rough plane"), "pending rows with their sample");
  eq(callsOf("admin_syllabus_pending")[0].args, { p_limit: 200 }, "pending args");

  // Approve Newton's Laws (rows are in syllabus order: Force of Friction comes first).
  (await waitFor(() => rowButton("Newton's Laws", "Approve"), "Approve on the Newton's Laws row")).click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1, "approve");
  eq(callsOf("admin_syllabus_approve")[0].args, { p_node_ids: ["t-newton"] }, "approve args");
  await waitFor(() => !body().includes("A block slides"), "approved row leaves the queue");

  // Rename the remaining one.
  (await waitButton("Rename")).click();
  const input = await waitFor(() => document.querySelector('input[aria-label^="New name for"]'), "rename input");
  type(input, "Friction Force");
  (await waitButton("Save")).click();
  await waitFor(() => callsOf("admin_syllabus_rename").length === 1, "rename");
  eq(callsOf("admin_syllabus_rename")[0].args, { p_node: "t-dup", p_name: "Friction Force" }, "rename args");
});

await step("review queue: merge picker offers only same-level entries of that exam; reject confirms first", async () => {
  await openPart("New from AI");
  await waitFor(() => buttons().filter((b) => text(b) === "Merge into…").length === 2, "merge buttons");
  rowButton("Force of Friction", "Merge into…").click();
  await waitFor(() => cmdkItem("Alkanes"), "picker options from the exam's tree");
  eq(callsOf("admin_syllabus_tree")[0].args, { p_root: "r1" }, "tree args");
  const labels = [...document.querySelectorAll("[cmdk-item]")].map(text);
  eq(labels.length, 3, `the three topics of the exam (itself excluded): ${labels.join(" | ")}`);
  assert(!labels.some((l) => l.startsWith("Laws of Motion") || l.startsWith("Physics")), "no chapters or subjects among topic options");
  cmdkItem("Friction").click();
  await waitFor(() => body().includes("its 1 question becomes “Friction”"), "consequence line");
  [...document.querySelectorAll('[role="dialog"] button')].find((b) => text(b) === "Merge").click();
  await waitFor(() => callsOf("admin_syllabus_merge").length === 1, "merge");
  eq(callsOf("admin_syllabus_merge")[0].args, { p_from: "t-dup", p_into: "t-fric" }, "merge args");

  (await waitFor(() => !document.querySelector('[role="dialog"]') && rowButton("Newton's Laws", "Reject"), "Reject on the Newton's Laws row")).click();
  const dialog = await waitFor(() => document.querySelector('[role="alertdialog"]'), "reject confirm");
  assert(/2 questions go back to the AI/.test(text(dialog)), `consequence stated: ${text(dialog)}`);
  eq(callsOf("admin_syllabus_reject").length, 0, "nothing before confirming");
  [...dialog.querySelectorAll("button")].find((b) => text(b) === "Reject").click();
  await waitFor(() => callsOf("admin_syllabus_reject").length === 1, "reject");
  eq(callsOf("admin_syllabus_reject")[0].args, { p_node: "t-newton" }, "reject args");
});

await step("syllabus: tree with counts and aliases; delete refused while in use; add subject", async () => {
  await openPart("Syllabus");
  await waitFor(() => body().includes("Physics") && body().includes("Chemistry"), "subjects");
  eq(callsOf("admin_syllabus_tree")[0].args, { p_root: "r1" }, "tree for the first exam");
  document.querySelector('button[aria-label="Expand Physics"]').click();
  await waitFor(() => document.querySelector('button[aria-label="Expand Laws of Motion"]'), "chapter row");
  document.querySelector('button[aria-label="Expand Laws of Motion"]').click();
  await waitFor(() => body().includes("Also: Frictional Force"), "alias line under its node");
  assert(body().includes("New"), "pending entry marked");

  await openMenu("Actions for Friction");
  const del = menuItem("Delete");
  assert(del && del.getAttribute("aria-disabled") === "true", "delete is disabled for a node in use");
  assert(/3 questions use this/.test(text(del)), `the reason is shown: ${text(del)}`);
  keydown(document.querySelector('[role="menu"]'), { key: "Escape" });
  await waitFor(() => !document.querySelector('[role="menu"]'), "menu closed");

  (await waitButton("Add subject")).click();
  const input = await waitFor(() => document.querySelector('[role="dialog"] input[aria-label="Name"]'), "name input");
  type(input, "Mathematics");
  [...document.querySelectorAll('[role="dialog"] button')].find((b) => text(b) === "Add").click();
  await waitFor(() => callsOf("admin_syllabus_add").length === 1, "add");
  eq(callsOf("admin_syllabus_add")[0].args, { p_parent: "r1", p_name: "Mathematics" }, "add args");
});

await step("needs attention: retry one, retry all, set topic through the shared picker", async () => {
  await openPart("Needs attention");
  await waitFor(() => body().includes("What opposes motion"), "rows");
  eq(callsOf("admin_topic_needs_attention")[0].args, { p_limit: 100 }, "list args");
  const setButtons = () => buttons().filter((b) => text(b) === "Set topic");
  assert(setButtons()[1].disabled, "no syllabus for the exam → Set topic disabled");

  setButtons()[0].click();
  await waitFor(() => cmdkItem("Alkanes"), "the shared picker over that exam's tree (first subject open)");
  type(document.querySelector("input[cmdk-input]"), "fric");
  await waitFor(() => cmdkItem("Friction"), "search across subjects");
  cmdkItem("Friction").click();
  await waitFor(() => callsOf("admin_set_question_topic").length === 1, "set topic");
  eq(callsOf("admin_set_question_topic")[0].args, { p_question_id: "q1", p_topic_id: "t-fric" }, "set topic args");
  await waitFor(() => !body().includes("What opposes motion"), "row leaves the list");

  buttons().find((b) => text(b) === "Retry").click();
  await waitFor(() => callsOf("admin_topic_retry").length === 1, "retry one");
  eq(callsOf("admin_topic_retry")[0].args, { p_question_ids: ["q2"] }, "retry args");
});

await step("needs attention: Retry all sends null", async () => {
  await openPart("Needs attention");
  (await waitButton("Retry all")).click();
  await waitFor(() => callsOf("admin_topic_retry").length === 1, "retry all");
  eq(callsOf("admin_topic_retry")[0].args, { p_question_ids: null }, "retry-all args");
});

await step("starter syllabus: lazy seed files listed (bad file skipped); Load all = one call per exam, in order", async () => {
  // Both files are in the database already, so nothing loads by itself: this step is about the buttons.
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, SSC_ROOT], error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("SSC MTS"), "seed rows");
    assert(body().includes("1 subject · 1 chapter · 2 topics"), "counts from the file, one of a thing in the singular");
    assert(body().includes("in the database (1 topic)"), "and so is what the exam holds");
    assert(body().includes("2 of 2 exams loaded"), "both are in the database");
    eq(document.querySelectorAll("li").length, 2, "the malformed file is skipped");
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing was missing, so nothing was loaded on arrival");
    (await waitButton("Load all")).click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 2 && toasts.some((t) => t[0] === "success"), "both exams seeded");
    const seeds = callsOf("admin_syllabus_seed");
    eq(seeds.map((c) => c.args.p_exam), ["JEE Main", "SSC MTS"], "one exam per call, sorted");
    eq(seeds[0].args.p_tree, [{ name: "Physics", chapters: [{ name: "Laws of Motion", topics: ["Friction", "Newton's Laws"] }] }], "p_tree is the subjects array");
    await waitFor(() => body().includes("4 created, 0 already there"), "result per exam");
  });
});

// ─── Regressions ────────────────────────────────────────────────────────────
const segment = (label) => [...document.querySelectorAll('[role="group"][aria-label="Topics views"] button')].find((x) => text(x).startsWith(label));

await step("review queue: rejecting a chapter also drops its pending topic; an approve of a vanished entry says so", async () => {
  const CH = { id: "c-new", level: 3, name: "Kinematics II", root_id: "r1", path: [...PATH("r1", "s-phy"), { id: "c-new", level: 3, name: "Kinematics II" }], questions: 1, sample: null, created_at: iso(-60e3) };
  const TOP = { id: "t-inc", level: 4, name: "Projectile on incline", root_id: "r1", path: [...CH.path, { id: "t-inc", level: 4, name: "Projectile on incline" }], questions: 1, sample: null, created_at: iso(-50e3) };
  let rows = [CH, TOP];
  backend.handlers.admin_syllabus_pending = () => ({ data: rows, error: null });
  backend.handlers.admin_syllabus_reject = () => { rows = []; return { data: { requeued: 1 }, error: null }; };
  await openPart("New from AI");
  await waitFor(() => body().includes("Projectile on incline"), "both rows");
  buttons().find((b) => text(b) === "Reject").click();
  const dialog = await waitFor(() => document.querySelector('[role="alertdialog"]'), "reject confirm");
  [...dialog.querySelectorAll("button")].find((b) => text(b) === "Reject").click();
  await waitFor(() => callsOf("admin_syllabus_reject").length === 1, "reject");
  await waitFor(() => !body().includes("Projectile on incline"), "the deleted child's row to go too");
});

await step("review queue: approve that changed nothing is not reported as a success", async () => {
  backend.handlers.admin_syllabus_approve = () => ({ data: 0, error: null });
  await openPart("New from AI");
  await waitFor(() => body().includes("A block slides on a rough plane"), "pending rows");
  buttons().filter((b) => text(b) === "Approve")[0].click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1, "approve");
  await waitFor(() => callsOf("admin_syllabus_pending").length === 2, "the list to be re-read");
  assert(!toasts.some((t) => t[0] === "success"), `no success toast: ${JSON.stringify(toasts)}`);
});

await step("review queue: a slow tree for a closed merge dialog cannot fill the next one", async () => {
  const TREE2 = { nodes: [N("r2", null, 1, "SSC MTS"), N("s-ga", "r2", 2, "General Awareness"), N("c-hist", "s-ga", 3, "History"), N("t-mug", "c-hist", 4, "Mughals"), N("t-mug2", "c-hist", 4, "Mughal Empire", { origin: "ai", review_status: "pending" })] };
  const P2 = { id: "t-mug2", level: 4, name: "Mughal Empire", root_id: "r2", path: [{ id: "r2", level: 1, name: "SSC MTS" }, { id: "s-ga", level: 2, name: "General Awareness" }, { id: "c-hist", level: 3, name: "History" }, { id: "t-mug2", level: 4, name: "Mughal Empire" }], questions: 1, sample: null, created_at: iso(-60e3) };
  backend.handlers.admin_syllabus_pending = () => ({ data: [PENDING[0], P2], error: null });
  backend.handlers.admin_syllabus_tree = (a) => (a.p_root === "r1"
    ? new Promise((r) => setTimeout(() => r({ data: TREE, error: null }), 250))
    : { data: TREE2, error: null });
  await openPart("New from AI");
  await waitFor(() => buttons().filter((b) => text(b) === "Merge into…").length === 2, "merge buttons");
  buttons().filter((b) => text(b) === "Merge into…")[0].click();
  await waitFor(() => document.querySelector('[role="dialog"]'), "first merge dialog");
  keydown(document.activeElement || document.body, { key: "Escape" });
  await waitFor(() => !document.querySelector('[role="dialog"]'), "dialog closed");
  buttons().filter((b) => text(b) === "Merge into…")[1].click();
  await waitFor(() => cmdkItem("Mughals"), "the SSC options");
  await sleep(350);
  assert(!cmdkItem("Friction"), "the JEE tree arrived late and must not replace the SSC options");
});

await step("syllabus: switching exams quickly shows the exam that is selected, not the slower answer", async () => {
  const TREE2 = { nodes: [N("r2", null, 1, "SSC MTS"), N("s-ga", "r2", 2, "General Awareness")], aliases: [] };
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { id: "r2", name: "SSC MTS", origin: "seed", review_status: "approved", subjects: 1, chapters: 0, topics: 0, pending: 0, questions: 0 }], error: null });
  backend.handlers.admin_syllabus_tree = (a) => (a.p_root === "r1"
    ? new Promise((r) => setTimeout(() => r({ data: TREE, error: null }), 250))
    : { data: TREE2, error: null });
  await openPart("Syllabus");
  const trigger = await waitFor(() => document.querySelector('[role="combobox"]'), "the exam selector");
  await waitFor(() => callsOf("admin_syllabus_tree").length === 1, "the first (slow) tree request");
  keydown(trigger, { key: "Enter" });
  const option = await waitFor(() => [...document.querySelectorAll('[role="option"]')].find((o) => text(o).startsWith("SSC MTS")), "the SSC option");
  option.click();
  await waitFor(() => body().includes("General Awareness"), "the SSC tree");
  await sleep(350);
  assert(!body().includes("Physics"), "the slow JEE answer must not replace the selected exam's tree");
});

await step("syllabus: a filter cut off at the row limit says so", async () => {
  const nodes = [N("r1", null, 1, "JEE Main"), N("s1", "r1", 2, "Physics")];
  for (let c = 1; c <= 30; c++) {
    nodes.push(N(`c${c}`, "s1", 3, `Chapter ${c}`));
    for (let t = 1; t <= 20; t++) nodes.push(N(`t${c}-${t}`, `c${c}`, 4, `Topic an ${c}-${t}`));
  }
  backend.handlers.admin_syllabus_tree = () => ({ data: { nodes, aliases: [] }, error: null });
  await openPart("Syllabus");
  const input = await waitFor(() => document.querySelector('input[aria-label="Filter this exam\'s syllabus"]'), "the filter");
  type(input, "an");
  await waitFor(() => body().includes("Topic an 1-1"), "filtered rows");
  assert(/Showing the first matches/.test(body()), "the cut-off must be said out loud");
});

await step("health: Run now is disabled while tagging is switched off", async () => {
  backend.handlers.admin_topic_tagger_health = () => ({ data: { ...HEALTH, state: { ...HEALTH.state, enabled: false } }, error: null });
  mount();
  const run = await waitFor(() => button("Run now"), "Run now");
  await waitFor(() => body().includes("Tagging enabled"), "the checklist");
  assert(run.disabled, "Run now must not promise a run the function will refuse");
});

// The run watcher. Health used to be read again only 5, 15 and 35 s after Run now, so a
// run that outlasted that (most do) left "A tagging run is in progress" on the page for good.
await step("health: a run in progress is followed to its end, with no refresh", async () => {
  const held = holdIntervals();
  try {
    let over = false;
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => ({ data: over ? HEALTH : running, error: null });
    mount();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
    await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the function's own answer");
    assert(button("Run now").disabled, "no second run while one holds the lease");
    await waitFor(() => held.live.size === 1, "one watcher while the lease stands");
    const [watch] = held.live.values();
    assert(watch.ms >= 5000 && watch.ms <= 30000, `a read every few seconds, never a hot loop: every ${watch.ms} ms`);
    eq(healthReads(), 1, "nothing is read between beats");
    const invokes = backend.invokes.length;

    held.beat();
    await waitFor(() => healthReads() === 2, "health read again on the beat");
    await sleep(50); // the fake answers at once; this lets the answer reach the page
    assert(body().includes("A tagging run is in progress"), "the run is still going, and the page still says so");
    eq(held.live.size, 1, "still one watcher");

    // The run ends, long after the re-reads that follow Run now are over.
    over = true;
    held.beat();
    await waitFor(() => body().includes("Tagging is on"), "the status ends with the run");
    assert(!body().includes("A tagging run is in progress"), "the old status is gone");
    assert(!button("Run now").disabled, "Run now is back");
    await waitFor(() => held.live.size === 0, "and the watching stops with the run");
    eq(backend.invokes.length, invokes, "a beat reads health only: it does not call the edge function");
  } finally {
    held.release();
  }
});

await step("health: a lease that ran out stops counting as a run, even while a read is stuck", async () => {
  const held = holdIntervals();
  try {
    const running = runningHealth(1500);
    const lease = new Date(running.state.running_until).getTime();
    let stuck = false;
    backend.handlers.admin_topic_tagger_health = () => (stuck ? new Promise(() => {}) : { data: running, error: null });
    mount();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
    await waitFor(() => held.live.size === 1, "the watcher");

    stuck = true;
    held.beat();
    eq(healthReads(), 2, "the beat's read, which never answers");
    held.beat();
    await sleep(50);
    eq(healthReads(), 2, "no second read on top of one still in flight");
    assert(!refreshButton().disabled && !refreshButton().querySelector(".animate-spin"), "a read nobody asked for neither greys out Refresh nor spins it");

    await sleep(Math.max(0, lease - Date.now()) + 100);
    held.beat();
    await waitFor(() => !body().includes("A tagging run is in progress"), "past its deadline, the lease is no longer a run");
    assert(!button("Run now").disabled, "Run now is back");
    await waitFor(() => held.live.size === 0, "nothing left to watch");
  } finally {
    held.release();
  }
});

await step("health: nothing is read on a timer while no run is in progress", async () => {
  const held = holdIntervals();
  try {
    mount();
    await waitFor(() => body().includes("Tagging is on"), "the idle status");
    await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
    eq(held.live.size, 0, "no watcher without a lease");
    eq(healthReads(), 1, "health was read once, on arrival");
  } finally {
    held.release();
  }
});

await step("health: Run now, then the lease shows up on a later read — the watcher starts there and follows the run to its end", async () => {
  const held = holdIntervals();
  try {
    let phase = "idle";
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => ({ data: phase === "running" ? running : HEALTH, error: null });
    mount();
    await waitFor(() => body().includes("Tagging is on") && body().includes("version 2026-11-29.tagger-1"), "the page at rest");
    eq(held.live.size, 0, "nothing to watch yet");

    (await waitButton("Run now")).click();
    await waitFor(() => toasts.some((t) => t[0] === "success" && /started/i.test(t[1])), "the run was started");
    // The re-read 5 s after Run now, by hand: the run has taken the lease by then.
    phase = "running";
    refreshButton().click();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run shows");
    await waitFor(() => held.live.size === 1, "and the watcher starts mid-life");

    phase = "over";
    held.beat();
    await waitFor(() => body().includes("Tagging is on"), "followed to its end");
    await waitFor(() => held.live.size === 0, "then nothing is watched");
  } finally {
    held.release();
  }
});

await step("health: a hidden tab reads nothing, and catches up the moment it is shown again", async () => {
  const held = holdIntervals();
  try {
    let over = false;
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => ({ data: over ? HEALTH : running, error: null });
    mount();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
    await waitFor(() => held.live.size === 1, "the watcher");

    tabVisibility(true);
    held.beat();
    await sleep(50);
    eq(healthReads(), 1, "nothing is read for a tab nobody is looking at");

    over = true;
    tabVisibility(false);
    await waitFor(() => body().includes("Tagging is on"), "caught up at once, not at the next beat");
  } finally {
    tabVisibilityRestore();
    held.release();
  }
});

await step("health: leaving the Overview stops the watching", async () => {
  const held = holdIntervals();
  try {
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => ({ data: running, error: null });
    mount();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
    await waitFor(() => held.live.size === 1, "watching");

    segment("Starter syllabus").click();
    await waitFor(() => body().includes("Safe to load again"), "another part");
    await waitFor(() => held.live.size === 0, "the watcher went with the Overview");
    const reads = healthReads();
    tabVisibility(false);
    await sleep(50);
    eq(healthReads(), reads, "and so did its listener");
  } finally {
    tabVisibilityRestore();
    held.release();
  }
});

await step("health: coming back to the Overview reads health again, so a run that ended meanwhile is not left 'Running…'", async () => {
  let over = false;
  const running = runningHealth(400); // the lease runs out while the admin is looking at another part
  backend.handlers.admin_topic_tagger_health = () => ({ data: over ? HEALTH : running, error: null });
  mount();
  await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
  segment("New from AI").click();
  await waitFor(() => callsOf("admin_syllabus_pending").length === 1, "another part");
  const reads = healthReads();
  over = true;
  await sleep(500);
  eq(healthReads(), reads, "nothing reads health while the Overview is away");

  segment("Overview").click();
  await waitFor(() => healthReads() === reads + 1, "one read on the way back");
  await waitFor(() => body().includes("Tagging is on") && body().includes("3 tagged"), "the run as it ended");
  assert(!body().includes("Running…"), "not left running");
  await sleep(50);
  eq(healthReads(), reads + 1, "one read, not a stream of them");
});

await step("health: one failed read while following a run raises no banner; a second in a row does, and a good read clears it", async () => {
  const held = holdIntervals();
  try {
    let fail = false;
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => (fail ? { data: null, error: { message: "TypeError: Failed to fetch" } } : { data: running, error: null });
    mount();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
    await waitFor(() => held.live.size === 1, "the watcher");
    const banner = () => document.querySelector('[role="alert"]');

    fail = true;
    held.beat();
    eq(healthReads(), 2, "a read that fails");
    await sleep(50);
    assert(!banner(), "one failure, seconds before the next read, is not worth an alarm");
    assert(body().includes("A tagging run is in progress"), "the page keeps what it knew");

    held.beat();
    await waitFor(() => banner() && text(banner()).includes("Failed to fetch"), "two in a row are said out loud");

    fail = false;
    held.beat();
    await waitFor(() => !banner(), "and a good read clears it");

    fail = true;
    held.beat();
    await sleep(50);
    assert(!banner(), "the count starts over after a good read: one more failure is again just one");
    eq(held.live.size, 1, "the run is followed throughout");
  } finally {
    held.release();
  }
});

await step("health: a beat does not read on top of a Refresh the admin pressed that is still in flight", async () => {
  const held = holdIntervals();
  try {
    let slow = false;
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => (slow ? new Promise(() => {}) : { data: running, error: null });
    mount();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
    await waitFor(() => held.live.size === 1, "the watcher");

    slow = true;
    refreshButton().click();
    await waitFor(() => refreshButton().disabled, "the admin's own read, which does spin Refresh");
    eq(healthReads(), 2, "that read");
    held.beat();
    await sleep(50);
    eq(healthReads(), 2, "the beat waits for it");
  } finally {
    held.release();
  }
});

await step("health: a read that fails like a missing schema while following a run does not swap the page for the 'not set up' card", async () => {
  const held = holdIntervals();
  try {
    let blip = false;
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => (blip
      ? { data: null, error: { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." } }
      : { data: running, error: null });
    mount();
    await waitFor(() => body().includes("A tagging run is in progress"), "the run in progress");
    await waitFor(() => held.live.size === 1, "the watcher");

    blip = true;
    held.beat();
    await sleep(50);
    assert(!document.querySelector('[role="alert"]'), "one blip, like any one failed read nobody asked for, raises no banner");
    held.beat();
    await waitFor(() => document.querySelector('[role="alert"]'), "the second failure in a row is reported");
    eq(healthReads(), 3, "two failed reads");
    assert(body().includes("A tagging run is in progress"), "the Overview is still there");
    assert(!button("Check again") && !body().includes("Paste supabase/migrations"), "no card telling the owner to paste the migration again");
    assert(/Could not read the tagger's health/.test(text(document.querySelector('[role="alert"]'))), `the banner says what happened: ${text(document.querySelector('[role="alert"]'))}`);
    eq(held.live.size, 1, "and the run is still followed");

    blip = false;
    held.beat();
    await waitFor(() => !document.querySelector('[role="alert"]'), "the next good read clears the banner");
  } finally {
    held.release();
  }
});

await step("health: once the page has loaded, a read that fails like a missing schema never swaps it for the 'not set up' card — Refresh, Run now, or coming back", async () => {
  let blip = false;
  backend.handlers.admin_topic_tagger_health = () => (blip
    ? { data: null, error: { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." } }
    : { data: HEALTH, error: null });
  mount();
  await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
  const card = () => !!button("Check again") || body().includes("Paste supabase/migrations");
  blip = true;

  refreshButton().click();
  await waitFor(() => document.querySelector('[role="alert"]'), "the failed read is reported");
  assert(!card() && body().includes("Tagging is on"), "the Overview is still there");
  assert(/Could not read the tagger's health just now\. The Overview's Refresh button reads it again\./.test(text(document.querySelector('[role="alert"]'))), "and the banner does not tell the owner to paste anything");

  (await waitButton("Run now")).click();
  await waitFor(() => backend.invokes.some((i) => i.body.action === "run"), "Run now: not knowing is not a refusal");
  await sleep(50);
  assert(!card(), "still no card");

  segment("Syllabus").click();
  await waitFor(() => callsOf("admin_syllabus_tree").length >= 1, "another part");
  const reads = healthReads();
  segment("Overview").click();
  await waitFor(() => healthReads() === reads + 1, "the read on the way back");
  await sleep(50);
  assert(!card() && body().includes("Tagging is on"), "and still the Overview");
});

/** Holds the page's one-shot timers of the given lengths, so a step can fire them by hand and see which were cancelled. */
function holdTimeouts(lengths) {
  const real = { set: window.setTimeout, clear: window.clearTimeout };
  const held = [];
  window.setTimeout = (fn, ms, ...rest) => {
    if (!lengths.includes(ms)) return real.set.call(window, fn, ms, ...rest);
    const timer = { id: `held-timeout-${held.length + 1}`, fn, ms, cleared: false };
    held.push(timer);
    return timer.id;
  };
  window.clearTimeout = (id) => {
    const timer = held.find((t) => t.id === id);
    if (timer) timer.cleared = true;
    else real.clear.call(window, id);
  };
  return {
    held,
    fire: (ms) => held.filter((t) => t.ms === ms && !t.cleared).forEach((t) => t.fn()),
    release: () => { window.setTimeout = real.set; window.clearTimeout = real.clear; },
  };
}

await step("health: the re-reads that follow Run now are quiet too — one that fails raises no banner and no card", async () => {
  const timers = holdTimeouts([5000, 15000, 35000]);
  try {
    let fail = false;
    backend.handlers.admin_topic_tagger_health = () => (fail
      ? { data: null, error: { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." } }
      : { data: HEALTH, error: null });
    mount();
    await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
    (await waitButton("Run now")).click();
    await waitFor(() => timers.held.length === 3, "the three re-reads are set");
    eq(timers.held.map((t) => t.ms), [5000, 15000, 35000], "at 5, 15 and 35 s");
    const reads = healthReads();

    fail = true;
    timers.fire(5000);
    await waitFor(() => healthReads() === reads + 1, "the 5 s re-read");
    await sleep(50);
    assert(!document.querySelector('[role="alert"]'), "one failed re-read raises no banner");
    assert(!button("Check again") && body().includes("Tagging is on"), "and the page stays");
  } finally {
    timers.release();
  }
});

await step("health: once the watcher follows the run, the re-reads still queued after Run now are dropped — they would only double its beats", async () => {
  const timers = holdTimeouts([5000, 15000, 35000]);
  try {
    let phase = "idle";
    const running = runningHealth();
    backend.handlers.admin_topic_tagger_health = () => ({ data: phase === "running" ? running : HEALTH, error: null });
    mount();
    await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
    (await waitButton("Run now")).click();
    await waitFor(() => timers.held.length === 3, "the three re-reads are set");
    phase = "running";
    timers.fire(5000);
    await waitFor(() => body().includes("A tagging run is in progress"), "the 5 s re-read finds the run, and the watcher takes over");
    await waitFor(() => timers.held.filter((t) => t.ms !== 5000).every((t) => t.cleared), "the 15 s and 35 s re-reads are cancelled");
  } finally {
    timers.release();
  }
});

// Run now. The function answers "started" before it finds another run holding the lease, so a
// page that had not looked since it loaded said "Tagging run started" for a click that started nothing.
await step("health: Run now looks again first — a run the scheduler started since the page loaded is not 'started' a second time", async () => {
  const held = holdIntervals();
  try {
    let schedulerRan = false;
    const base = runningHealth();
    const running = { ...base, runs: [{ ...base.runs[0], trigger: "cron" }, ...base.runs.slice(1)] };
    backend.handlers.admin_topic_tagger_health = () => ({ data: schedulerRan ? running : HEALTH, error: null });
    mount();
    await waitFor(() => body().includes("Tagging is on") && body().includes("version 2026-11-29.tagger-1"), "the page at rest");
    const run = await waitButton("Run now");

    schedulerRan = true; // a minute later the scheduler starts its own run; the page has not looked since
    run.click();
    await waitFor(() => toasts.some((t) => t[0] === "info" && /already in progress/.test(t[1])), "told what is true");
    assert(toasts.some((t) => /the scheduler started it/.test(t[1])), `and who started it: ${JSON.stringify(toasts)}`);
    assert(!toasts.some((t) => t[0] === "success"), `no 'Tagging run started' for a click that started nothing: ${JSON.stringify(toasts)}`);
    eq(backend.invokes.filter((i) => i.body.action === "run").length, 0, "the function is not asked to start a run it would refuse");
    await waitFor(() => body().includes("A tagging run is in progress"), "the page shows the run");
    assert(button("Run now").disabled, "and Run now waits for it");
    await waitFor(() => held.live.size === 1, "which the watcher now follows");
  } finally {
    held.release();
  }
});

await step("health: Run now refused because another admin's run holds the lease does not blame the scheduler", async () => {
  let started = false;
  const running = runningHealth(); // its open run was started by Run now (trigger "admin"), not by the scheduler
  backend.handlers.admin_topic_tagger_health = () => ({ data: started ? running : HEALTH, error: null });
  mount();
  await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
  const run = await waitButton("Run now");
  started = true;
  run.click();
  await waitFor(() => toasts.some((t) => t[0] === "info" && /already in progress/.test(t[1])), "told a run is in progress");
  assert(!toasts.some((t) => /scheduler/.test(t[1])), `without naming the scheduler: ${JSON.stringify(toasts)}`);
});

await step("health: Run now with nothing in progress starts a run, after one fresh look", async () => {
  mount();
  await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
  eq(healthReads(), 1, "read once on arrival");
  (await waitButton("Run now")).click();
  await waitFor(() => backend.invokes.some((i) => i.body.action === "run"), "the run is started");
  await waitFor(() => toasts.some((t) => t[0] === "success" && /started/i.test(t[1])), "and said so");
  eq(healthReads(), 2, "one fresh look before starting");
  assert(!toasts.some((t) => t[0] === "info"), "nothing was in progress");
});

await step("health: a lease that has already run out on the fresh look is not a run in progress — Run now starts one", async () => {
  let lapsed = false;
  backend.handlers.admin_topic_tagger_health = () => ({
    data: lapsed ? { ...HEALTH, state: { ...HEALTH.state, running_until: new Date(Date.now() - 60e3).toISOString() } } : HEALTH,
    error: null,
  });
  mount();
  await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
  lapsed = true; // a run the platform cut off left its lease behind; it ran out a minute ago
  (await waitButton("Run now")).click();
  await waitFor(() => backend.invokes.some((i) => i.body.action === "run"), "the run is started");
  await waitFor(() => toasts.some((t) => t[0] === "success" && /started/i.test(t[1])), "and said so");
  assert(!toasts.some((t) => t[0] === "info"), "nothing is 'already in progress'");
});

await step("health: Run now still starts a run when the fresh look fails — not knowing is not a refusal", async () => {
  let fail = false;
  backend.handlers.admin_topic_tagger_health = () => (fail ? { data: null, error: { message: "TypeError: Failed to fetch" } } : { data: HEALTH, error: null });
  mount();
  await waitFor(() => body().includes("version 2026-11-29.tagger-1"), "the page at rest");
  fail = true;
  (await waitButton("Run now")).click();
  await waitFor(() => backend.invokes.some((i) => i.body.action === "run"), "the run is started all the same");
  await waitFor(() => toasts.some((t) => t[0] === "success" && /started/i.test(t[1])), "and said so");
  await waitFor(() => document.querySelector('[role="alert"]'), "the failed read is still reported");
});

// The starter syllabus. An exam used to be ticked "loaded" as soon as an exam entry with the
// file's name existed — and the tagger makes exactly such an entry, empty, for the first paper
// of every category. Now a file counts only when it is IN the database, and an exam in use that
// holds none of its file gets it loaded by itself whenever the panel opens.
/**
 * How many starter entries each exam holds: `held()` maps an exam's id to a number. Every exam
 * here was made by a load (its own row has origin 'seed') and holds 5 of the AI's entries as
 * well, so a count that let either of those in would call an exam with 0 starter entries loaded.
 */
const starterEntries = (held) => { backend.entries = (id) => ({ own: "seed", seed: held()[id] ?? 0, other: 5 }); };
const categories = (...names) => { backend.tables.exam_categories = () => ({ data: names.map((name) => ({ name })), error: null }); };
const countsOf = (id) => backend.reads.filter((r) => r.table === "syllabus_nodes" && r.filters.root_id === id);

await step("starter syllabus: the tagger's empty exam entry is not 'loaded' — its file is loaded by itself when Topics opens", async () => {
  let loaded = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, loaded ? { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 1 } : SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => { loaded = true; return { data: { created: 3, existing: 0 }, error: null }; };
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount(); // the Overview: nobody opens the Starter part, nobody presses Load
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the missing file is loaded");
    eq(callsOf("admin_syllabus_seed")[0].args, { p_exam: "SSC MTS", p_tree: SSC_MTS_FILE.subjects }, "that file, whole");
    await waitFor(() => toasts.some((t) => t[0] === "success" && t[1].includes("SSC MTS") && t[1].includes("3 entries added, 0 were already there")), "and the admin is told what it did");
    await waitFor(() => body().includes("2 files in the database"), "the checklist counts files that are really there");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["SSC MTS"], "JEE Main was there already and is left alone");
    eq(callsOf("admin_syllabus_tree").length, 0, "no exam's tree is read for any of this");
    await waitFor(() => healthReads() === 2, "the Overview's numbers are read again after the load");

    segment("Starter syllabus").click();
    await waitFor(() => body().includes("2 of 2 exams loaded"), "the Starter part agrees");
    assert(body().includes("3 created, 0 already there"), "and its row says what the load did");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 1, "looking at it loads nothing again");
  });
});

await step("starter syllabus: an exam the AI filled is not 'loaded' either, however many topics it has", async () => {
  let loaded = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_EMPTY, subjects: 2, chapters: 5, topics: 40, pending: 47, questions: 60 }], error: null });
  backend.handlers.admin_syllabus_seed = () => { loaded = true; return { data: { created: 2, existing: 1 }, error: null }; };
  starterEntries(() => ({ r1: 3, r2: loaded ? 2 : 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "its file is loaded by itself");
    assert(countsOf("r2").length >= 1, "decided by counting what a starter load put there, not by the 40 topics");
    await waitFor(() => body().includes("2 files in the database"), "then it is in");
    await waitFor(() => toasts.some((t) => t[0] === "success" && t[1].includes("2 entries added, 1 was already there")), "the toast says the AI's same-named entry was kept");
  });
});

await step("starter syllabus: an entry the tagger made that DOES hold its file is loaded — nothing is loaded again", async () => {
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 9 }], error: null });
  starterEntries(() => ({ r1: 3, r2: 3 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => body().includes("2 files in the database"), "loaded, though the tagger made the entry");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing to load");
    eq(callsOf("admin_syllabus_tree").length, 0, "and no tree was read to find that out");
  });
});

await step("starter syllabus: a count that comes back empty is a failed check, never 'none' — nothing is loaded on the strength of it", async () => {
  // What the real client hands back for a HEAD request that went wrong without a body: no error, and no count.
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 9 }], error: null });
  backend.tables.syllabus_nodes = () => ({ count: null, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => body().includes("Could not check: Could not count that exam's starter entries"), "the checklist says it could not check");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 0, "and nothing is loaded");
    segment("New from AI").click();
    await waitFor(() => callsOf("admin_syllabus_pending").length === 1, "the other parts are not held back by a check that failed");
  });
});

await step("starter syllabus: a file that will not load is not ticked — its row says why, the checklist says so, and Load tries again", async () => {
  let fail = true;
  let loaded = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, loaded ? { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 1 } : SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => {
    if (fail) return { data: null, error: { message: "canceling statement due to statement timeout" } };
    loaded = true;
    return { data: { created: 3, existing: 0 }, error: null };
  };
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => toasts.some((t) => t[0] === "error" && t[1].includes("SSC MTS")), "the failure is said");
    await waitFor(() => body().includes("1 exam in use is without its starter file"), "the checklist does not tick it");
    assert(body().includes("Setup is not finished"), "and the headline says so");
    eq(callsOf("admin_syllabus_seed").length, 1, "tried once");

    buttons().find((b) => text(b).startsWith("Open Starter syllabus")).click();
    await waitFor(() => body().includes("not loaded yet — this exam's entry is empty"), "the row is honest about the empty entry");
    assert(body().includes("statement timeout"), "and says why the load failed");
    assert(body().includes("1 of 2 exams loaded"), "one of two");
    const row = (exam) => [...document.querySelectorAll("li")].find((li) => text(li).startsWith(exam));
    assert(row("JEE Main").querySelector('[aria-label="In the database"]'), "the file that is there has the tick");
    assert(!row("SSC MTS").querySelector('[aria-label="In the database"]') && row("SSC MTS").querySelector('[aria-label="Not loaded"]'), "the one that is not has none");
    eq(text(rowButton("SSC MTS", "Load")), "Load", "and its button says Load, not Load again");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 1, "not tried again behind the admin's back");

    fail = false;
    rowButton("SSC MTS", "Load").click();
    await waitFor(() => body().includes("2 of 2 exams loaded"), "Load tries again, and now it is in");
    eq(callsOf("admin_syllabus_seed").length, 2, "one more call");
  });
});

await step("starter syllabus: an exam category with no entry yet gets its list before its first paper", async () => {
  const made = [];
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, ...made.map((name) => ({ ...SSC_ROOT, name }))], error: null });
  backend.handlers.admin_syllabus_seed = (a) => { made.push(a.p_exam); return { data: { created: 3, existing: 0 }, error: null }; };
  categories("JEE Main", "ssc mts"); // the admin has just added the category; no paper of it exists yet
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "loaded by itself");
    eq(callsOf("admin_syllabus_seed")[0].args.p_exam, "SSC MTS", "that exam");
    eq(callsOf("admin_syllabus_tree").map((c) => c.args.p_root), ["r1"], "after one look for a retired spelling of the name");
    await waitFor(() => body().includes("2 files in the database"), "and it is in");
  });
});

await step("starter syllabus: a file for an exam nobody uses is neither created nor counted against the setup — its own button loads it", async () => {
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount(); // "SSC MTS" has no exam entry and is no category (it may have been deleted on purpose)
    await waitFor(() => body().includes("1 of 2 files in the database; the other 1 is left alone"), "the checklist says so, and is not red about it");
    assert(!body().includes("Setup is not finished"), "nothing is wrong with the setup");
    segment("Starter syllabus").click();
    await waitFor(() => body().includes("No exam category has this name, so it is not loaded by itself"), "the row says why it was left alone");
    assert(body().includes("1 of 2 exams loaded"), "and it is not counted as loaded");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing was loaded");
    eq(callsOf("admin_syllabus_tree").length, 0, "and nothing was read to decide that");

    rowButton("SSC MTS", "Load").click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "its own button is the deliberate way");
    eq(callsOf("admin_syllabus_seed")[0].args.p_exam, "SSC MTS", "that file");
  });
});

await step("starter syllabus: what a load put under an unused exam and someone deleted is not put back", async () => {
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_ROOT, subjects: 0, chapters: 0, topics: 0 }], error: null });
  starterEntries(() => ({ r1: 3, r2: 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("not loaded — what a load put under this exam was deleted"), "the row says what happened");
    assert(body().includes("it is not put back by itself"), "and that it stays that way");
    assert(body().includes("1 of 2 exams loaded"), "not counted as loaded");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing was put back");
  });
});

await step("starter syllabus: a file whose exam was merged into another is never loaded by itself, nor by Load all — only by its own button", async () => {
  // "SSC MTS" is still a category, but its exam was merged into JEE Main: the name is now a retired spelling of that exam.
  categories("JEE Main", "SSC MTS");
  backend.handlers.admin_syllabus_tree = () => ({ data: { ...TREE, aliases: [...TREE.aliases, { id: "a9", parent_id: null, name: "SSC MTS", node_id: "r1" }] }, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => body().includes("1 of 2 files in the database; the other 1 is left alone"), "the checklist says where it stands, and is not red about it");
    assert(!body().includes("Setup is not finished"), "nothing is wrong with the setup");
    segment("Starter syllabus").click();
    await waitFor(() => body().includes("filed under “JEE Main”"), "the row says where the exam went");
    assert(body().includes("not loaded by itself"), "and that it is left alone");
    assert(body().includes("1 of 2 exams loaded"), "it is not counted as loaded");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 0, "loading it would pour SSC MTS's syllabus into JEE Main's");
    eq(callsOf("admin_syllabus_tree").length, 1, "found by one look, and remembered: opening the Starter part did not look again");

    (await waitButton("Load all")).click();
    await waitFor(() => toasts.some((t) => t[0] === "success"), "Load all");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "Load all leaves it alone too");

    rowButton("SSC MTS", "Load").click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 2, "its own button is the deliberate way");
    eq(callsOf("admin_syllabus_seed")[1].args.p_exam, "SSC MTS", "that file");

    // A later visit, same browser: the trees are not read again. (The two buttons above each looked afresh.)
    const first = mounted.pop();
    first.root.unmount();
    first.container.remove();
    await sleep(30);
    const looks = callsOf("admin_syllabus_tree").length;
    mount(); // it opens on the part last used: Starter syllabus
    await waitFor(() => body().includes("filed under “JEE Main”") && body().includes("1 of 2 exams loaded"), "the second visit");
    await sleep(50);
    eq(callsOf("admin_syllabus_tree").length, looks, "what was found is remembered: opening the panel reads no tree for it");
    eq(callsOf("admin_syllabus_seed").length, 2, "and nothing more is loaded");
  });
});

await step("starter syllabus: an exam merged away between the check and the load is not loaded into the exam it went to", async () => {
  // At the check, SSC MTS has the tagger's empty entry. Before its load starts, the admin merges it into JEE Main.
  let reads = 0;
  backend.handlers.admin_syllabus_roots = () => ({ data: ++reads === 1 ? [...ROOTS, SSC_EMPTY] : ROOTS, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => reads >= 3, "the exam list is read again before the load, and once more after");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 0, "the load would have followed the retired name into JEE Main");
    eq(toasts, [], "and nothing is announced: nobody pressed anything");
  });
});

await step("starter syllabus: an exam emptied during a visit is not refilled under the admin's hands — the next visit puts its list back", async () => {
  let emptied = false;
  categories("JEE Main", "SSC MTS");
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, emptied ? { ...SSC_ROOT, subjects: 0, chapters: 0, topics: 0 } : SSC_ROOT], error: null });
  backend.handlers.admin_syllabus_seed = () => ({ data: { created: 3, existing: 0 }, error: null });
  starterEntries(() => ({ r1: 3, r2: emptied ? 0 : 3 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => body().includes("2 files in the database"), "both lists are in when the tab opens");
    emptied = true; // under Syllabus, the admin deletes SSC MTS's subjects one by one
    refreshButton().click();
    await waitFor(() => body().includes("1 exam in use is without its starter file"), "the checklist says what is true now");
    segment("Starter syllabus").click();
    await waitFor(() => body().includes("not loaded yet — this exam's entry is empty"), "and so does the exam's row");
    await sleep(80);
    eq(callsOf("admin_syllabus_seed").length, 0, "but this visit's checks put nothing back");

    const first = mounted.pop(); // the next time the Topics tab is opened
    first.root.unmount();
    first.container.remove();
    mount();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the list is put back: papers of an exam in use need it");
    eq(callsOf("admin_syllabus_seed")[0].args.p_exam, "SSC MTS", "that exam's");
  });
});

await step("starter syllabus: on a new database every category's file is loaded by itself, one exam per call", async () => {
  const made = [];
  backend.handlers.admin_syllabus_roots = () => ({ data: made.map((name, i) => ({ ...SSC_ROOT, id: `new-${i}`, name })), error: null });
  backend.handlers.admin_syllabus_seed = (a) => { made.push(a.p_exam); return { data: { created: 4, existing: 0 }, error: null }; };
  categories("JEE Main", "SSC MTS");
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => toasts.some((t) => t[0] === "success" && t[1].includes("2 exams") && t[1].includes("JEE Main, SSC MTS")), "both loaded, in one message that names them");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main", "SSC MTS"], "one exam per call, in order");
    eq(callsOf("admin_syllabus_tree").length, 0, "with no exams there is nothing to look inside");
    await waitFor(() => body().includes("2 files in the database"), "the checklist is green");
  });
});

await step("starter syllabus: leaving the Topics tab stops a load between two exams", async () => {
  backend.handlers.admin_syllabus_roots = () => ({ data: [], error: null });
  backend.handlers.admin_syllabus_seed = () => new Promise((r) => setTimeout(() => r({ data: { created: 4, existing: 0 }, error: null }), 150));
  categories("JEE Main", "SSC MTS");
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the first exam is on its way");
    const panel = mounted.pop();
    panel.root.unmount();
    panel.container.remove();
    await sleep(400);
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "the second is left for the next visit");
    assert(!toasts.some((t) => t[0] === "success"), "and nothing is announced to a page that has closed");
  });
});

await step("starter syllabus: while a load runs, the buttons wait — one load at a time", async () => {
  let release;
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => new Promise((r) => { release = () => r({ data: { created: 3, existing: 0 }, error: null }); });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "SSC MTS is being loaded by itself");
    await waitFor(() => body().includes("Not in the database yet, loading now: 1 of 1 — SSC MTS"), "the part says what is happening");
    assert(button("Load all").disabled, "Load all waits");
    assert([...document.querySelectorAll("li button")].every((b) => b.disabled), "and so does every row's button");
    release();
    await waitFor(() => !button("Load all").disabled, "the buttons come back when it is done");
    eq(callsOf("admin_syllabus_seed").length, 1, "one call was made");
  });
});

await step("starter syllabus: an exam a load created, emptied of its list and refilled by the AI, is not 'loaded' — the exam's own row proves nothing", async () => {
  let loaded = false;
  categories("JEE Main", "SSC MTS");
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_ROOT, subjects: 1, chapters: 2, topics: 5 }], error: null });
  backend.handlers.admin_syllabus_seed = () => { loaded = true; return { data: { created: 3, existing: 0 }, error: null }; };
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 })); // r2's own row has origin 'seed'; under it there is only what the AI made
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "a category's exam with none of its list gets it back");
    eq(callsOf("admin_syllabus_seed")[0].args.p_exam, "SSC MTS", "that exam");
    const read = countsOf("r2")[0];
    eq([read.options, read.filters, read.gt], [{ count: "exact", head: true }, { root_id: "r2", origin: "seed" }, { level: 1 }], "the count asks for starter entries UNDER the exam, as a HEAD count");
  });
});

await step("starter syllabus: a merged exam no category vouches for — its Load looks first and stops; Load all leaves it alone", async () => {
  // "SSC MTS" was merged into JEE Main and is no category: at the opening check it reads as an exam nobody uses.
  backend.handlers.admin_syllabus_tree = () => ({ data: { ...TREE, aliases: [...TREE.aliases, { id: "a9", parent_id: null, name: "SSC MTS", node_id: "r1" }] }, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("No exam category has this name"), "the row as the opening check sees it");
    eq(callsOf("admin_syllabus_tree").length, 0, "no tree was read for a name nobody uses");

    rowButton("SSC MTS", "Load").click();
    await waitFor(() => toasts.some((t) => t[0] === "info" && t[1].includes("its name now leads to “JEE Main”")), "the button looks before it writes, and says what it found");
    await waitFor(() => body().includes("filed under “JEE Main”"), "the row says so now");
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing was poured into JEE Main");

    (await waitButton("Load all")).click();
    await waitFor(() => toasts.some((t) => t[0] === "success"), "Load all");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "Load all leaves it alone");

    rowButton("SSC MTS", "Load").click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 2, "a second press, with the row saying where it goes, is the deliberate way");
    eq(callsOf("admin_syllabus_seed")[1].args.p_exam, "SSC MTS", "that file");
  });
});

await step("starter syllabus: Load all looks for a retired name before it loads a file that has no exam of its own", async () => {
  backend.handlers.admin_syllabus_tree = () => ({ data: { ...TREE, aliases: [...TREE.aliases, { id: "a9", parent_id: null, name: "SSC MTS", node_id: "r1" }] }, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("No exam category has this name"), "SSC MTS reads as an exam nobody uses");
    (await waitButton("Load all")).click();
    await waitFor(() => toasts.some((t) => t[0] === "success"), "Load all");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "SSC MTS's list is not poured into JEE Main");
    await waitFor(() => body().includes("filed under “JEE Main”"), "and its row says where the exam went");
  });
});

await step("starter syllabus: when the exam categories cannot be read, no exam is created and the row says that is why", async () => {
  backend.tables.exam_categories = () => ({ data: null, error: { message: "permission denied" } });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("The exam categories could not be read, so it was not loaded by itself"), "the row does not claim there is no such category");
    await sleep(50);
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing is created for a name nobody could vouch for");
  });
});

const SSC_RETIRED_INTO_JEE = { ...TREE, aliases: [...TREE.aliases, { id: "a9", parent_id: null, name: "SSC MTS", node_id: "r1" }] };

await step("starter syllabus: a Load pressed on a row from before a merge does not write into the exam the name now leads to", async () => {
  // Both exams are loaded when the page reads them. Then SSC MTS is merged into JEE Main (another admin, another tab).
  let merged = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: merged ? ROOTS : [...ROOTS, SSC_ROOT], error: null });
  backend.handlers.admin_syllabus_tree = () => ({ data: merged ? SSC_RETIRED_INTO_JEE : TREE, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("2 of 2 exams loaded"), "both loaded, as the page read them");
    merged = true;

    rowButton("SSC MTS", "Load again").click(); // the row still says "in the database"
    await waitFor(() => toasts.some((t) => t[0] === "info" && t[1].includes("its name now leads to “JEE Main”")), "the button looks afresh, and stops");
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing was written into JEE Main");
    await waitFor(() => body().includes("filed under “JEE Main”"), "the row says what is true now");

    (await waitButton("Load all")).click();
    await waitFor(() => toasts.some((t) => t[0] === "success"), "Load all");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "Load all leaves it alone as well");
  });
});

await step("starter syllabus: Load all pressed on rows from before a merge looks afresh too", async () => {
  let merged = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: merged ? ROOTS : [...ROOTS, SSC_ROOT], error: null });
  backend.handlers.admin_syllabus_tree = () => ({ data: merged ? SSC_RETIRED_INTO_JEE : TREE, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("2 of 2 exams loaded"), "both loaded, as the page read them");
    merged = true;
    (await waitButton("Load all")).click();
    await waitFor(() => toasts.some((t) => t[0] === "success"), "Load all");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "SSC MTS's list is not poured into JEE Main");
  });
});

await step("starter syllabus: what is remembered about a merged exam never aims a load — a pressed Load reads the trees again", async () => {
  // Remembered in this browser: SSC MTS is filed under JEE Main. Since then it was added again and deleted: the name leads nowhere.
  let gone = false;
  categories("JEE Main", "SSC MTS");
  backend.handlers.admin_syllabus_tree = () => ({ data: gone ? TREE : SSC_RETIRED_INTO_JEE, error: null });
  backend.handlers.admin_syllabus_seed = () => ({ data: { created: 3, existing: 0 }, error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("filed under “JEE Main”"), "the row as it was found");
    gone = true;

    rowButton("SSC MTS", "Load").click(); // the row says: Load puts its list into JEE Main
    await waitFor(() => toasts.some((t) => t[0] === "info" && t[1].includes("The exams changed since SSC MTS's row was read")), "the button finds the row is out of date, and stops");
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing is loaded on the strength of what was remembered");
    await waitFor(() => !body().includes("filed under “JEE Main”"), "and the row is corrected");
  });
});

await step("starter syllabus: a check that fails like a missing schema does not tell the owner to apply the migration; Refresh on the Overview checks again", async () => {
  let blip = false;
  backend.handlers.admin_syllabus_roots = () => (blip
    ? { data: null, error: { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." } }
    : { data: ROOTS, error: null });
  mount();
  await waitFor(() => body().includes("1 file in the database"), "the checklist, green");
  blip = true;
  refreshButton().click();
  await waitFor(() => body().includes("Could not check: The starter syllabus could not be checked just now."), "the line says the check failed");
  assert(!body().includes("Apply 20261129000000_question_topics.sql"), `not that the SQL is missing, right under "SQL pasted": ${body().slice(0, 400)}`);
  blip = false;
  refreshButton().click();
  await waitFor(() => body().includes("1 file in the database"), "Refresh checks the starter syllabus again");
});

await step("starter syllabus: when the opening check fails, the next check that succeeds loads what it would have", async () => {
  let fail = true;
  let loaded = false;
  backend.handlers.admin_syllabus_roots = () => (fail
    ? { data: null, error: { message: "TypeError: Failed to fetch" } }
    : { data: [...ROOTS, loaded ? { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 1 } : SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => { loaded = true; return { data: { created: 3, existing: 0 }, error: null }; };
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => body().includes("Could not check: TypeError: Failed to fetch"), "the opening check failed");
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing could be judged");
    fail = false;
    refreshButton().click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the check that succeeds does what the opening one would have");
    await waitFor(() => body().includes("2 files in the database"), "and the list is in");
    loaded = false; // later in the visit, the admin deletes that list again
    refreshButton().click();
    await waitFor(() => body().includes("1 exam in use is without its starter file"), "the next check sees it gone");
    await sleep(80);
    eq(callsOf("admin_syllabus_seed").length, 1, "and puts nothing back: a file is judged once per visit");
  });
});

await step("starter syllabus: with the exam categories unreadable the checklist is not ticked, and an emptied exam's row does not claim it has no category", async () => {
  backend.tables.exam_categories = () => ({ data: null, error: { message: "permission denied" } });
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_ROOT, subjects: 0, chapters: 0, topics: 0 }], error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => body().includes("The exam categories could not be read, so 1 file could not be judged"), "the line says what it could not tell");
    const line = [...document.querySelectorAll("li")].find((li) => text(li).includes("Starter syllabus loaded"));
    assert(line.querySelector('[aria-label="Unknown"]') && !line.querySelector('[aria-label="OK"]'), "and carries no tick");
    segment("Starter syllabus").click();
    await waitFor(() => body().includes("The exam categories could not be read, so it was not put back by itself"), "the row says why it was left alone");
    assert(!body().includes("No exam category has this name"), "not that there is no such category");
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing is loaded for a name nobody could vouch for");
  });
});

await step("starter syllabus: a visit that begins while the last visit's load call is still running waits for it — no second call, no early verdict", async () => {
  let release;
  let loaded = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, loaded ? { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 1 } : SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => new Promise((r) => { release = () => { loaded = true; r({ data: { created: 3, existing: 0 }, error: null }); }; });
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "SSC MTS is being loaded by itself");
    await waitFor(() => body().includes("Loading SSC MTS (1 of 1)…"), "the checklist line says what is being loaded");
    assert(!body().includes("Setup is not finished") && !body().includes("without its starter file"), "and does not call a load in progress a broken setup");
    const first = mounted.pop(); // the admin clicks another tab of the console, and comes straight back
    first.root.unmount();
    first.container.remove();
    const before = callsOf("admin_syllabus_roots").length;
    mount();
    await waitFor(() => healthReads() === 2, "the new visit has opened");
    await sleep(150);
    eq(callsOf("admin_syllabus_seed").length, 1, "no second load on top of the one still running");
    eq(callsOf("admin_syllabus_roots").length, before, "and nothing is judged while it runs");
    refreshButton().click(); // nor does pressing Refresh start one
    await sleep(150);
    eq(callsOf("admin_syllabus_seed").length, 1, "Refresh waits for the running call too");
    eq(callsOf("admin_syllabus_roots").length, before, "before it judges anything");
    release();
    await waitFor(() => body().includes("2 files in the database"), "then the visit reads where things stand");
    eq(callsOf("admin_syllabus_seed").length, 1, "and finds nothing left to load");
  });
});

await step("starter syllabus: Load all reads the exam list again before every file — a merge made while it runs does not send the next file into another exam", async () => {
  let merged = false;
  const waiting = [];
  backend.handlers.admin_syllabus_roots = () => ({ data: merged ? ROOTS : [...ROOTS, SSC_ROOT], error: null });
  backend.handlers.admin_syllabus_tree = () => ({ data: merged ? SSC_RETIRED_INTO_JEE : TREE, error: null });
  backend.handlers.admin_syllabus_seed = () => new Promise((r) => waiting.push(() => r({ data: { created: 0, existing: 4 }, error: null })));
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("2 of 2 exams loaded"), "both loaded, as the page read them");
    (await waitButton("Load all")).click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the first file, JEE Main, is being loaded");
    merged = true; // while that call runs, SSC MTS is merged into JEE Main
    waiting.shift()();
    await waitFor(() => toasts.some((t) => t[0] === "info" && t[1].includes("Nothing was loaded for SSC MTS")), "the next file is checked again, skipped, and the admin is told");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "SSC MTS's list was not sent into JEE Main");
    assert(toasts.some((t) => t[0] === "success" && t[1] === "JEE Main loaded"), `what was loaded is said plainly: ${JSON.stringify(toasts)}`);
    await waitFor(() => body().includes("filed under “JEE Main”"), "and the row says where SSC MTS went");
  });
});

await step("starter syllabus: a panel that has closed sends nothing more, even when its last read answers afterwards", async () => {
  const made = [];
  let reads = 0;
  let answer;
  const roots = () => ({ data: made.map((name, i) => ({ ...SSC_ROOT, id: `new-${i}`, name })), error: null });
  // Reads: 1 the opening check, 2 before JEE Main's call, 3 before SSC MTS's call — that one is slow.
  backend.handlers.admin_syllabus_roots = () => (++reads === 3 ? new Promise((r) => { answer = () => r(roots()); }) : roots());
  backend.handlers.admin_syllabus_seed = (a) => { made.push(a.p_exam); return { data: { created: 4, existing: 0 }, error: null }; };
  categories("JEE Main", "SSC MTS");
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => !!answer, "JEE Main is loaded, and the read before SSC MTS's call is on its way");
    const panel = mounted.pop(); // the admin leaves the Topics tab right then
    panel.root.unmount();
    panel.container.remove();
    answer();
    await sleep(150);
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["JEE Main"], "the closed panel does not send SSC MTS's call");
  });
});

await step("starter syllabus: a load that meets a schema-cache blip says so on its row, and does not tell the owner to apply the migration", async () => {
  backend.handlers.admin_syllabus_seed = () => ({ data: null, error: { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." } });
  await openPart("Starter syllabus");
  (await waitFor(() => rowButton("JEE Main", "Load again"), "the row")).click();
  await waitFor(() => toasts.some((t) => t[0] === "error" && t[1].includes("JEE Main did not load")), "the failure is said");
  await waitFor(() => body().includes("Could not load just now. Press Load to try again."), "the row says what happened");
  assert(!body().includes("Apply 20261129000000_question_topics.sql"), "not that the SQL is missing, on a row that reads 'in the database'");
});

await step("starter syllabus: when only the exam categories fail at the opening check, the check that reads them loads what could not be judged — and only that", async () => {
  let categoriesFail = true;
  let loaded = false;
  let emptied = false;
  backend.tables.exam_categories = () => (categoriesFail
    ? { data: null, error: { message: "permission denied" } }
    : { data: [{ name: "JEE Main" }, { name: "SSC MTS" }], error: null });
  backend.handlers.admin_syllabus_roots = () => ({
    data: [emptied ? { ...ROOTS[0], subjects: 0, chapters: 0, topics: 0 } : ROOTS[0], ...(loaded ? [SSC_ROOT] : [])],
    error: null,
  });
  backend.handlers.admin_syllabus_seed = () => { loaded = true; return { data: { created: 3, existing: 0 }, error: null }; };
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount(); // SSC MTS is a category with no exam entry yet — but nobody can say so while the categories are unreadable
    await waitFor(() => body().includes("so 1 file could not be judged — press Refresh to check again"), "the line asks for a Refresh");
    eq(callsOf("admin_syllabus_seed").length, 0, "nothing is loaded for a name nobody could vouch for");
    emptied = true; // meanwhile, under Syllabus, the admin deletes JEE Main's subjects — an exam the opening check had seen loaded
    categoriesFail = false;
    refreshButton().click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the check that reads the categories loads the category's file");
    await waitFor(() => body().includes("1 exam in use is without its starter file"), "and shows JEE Main as it is now");
    refreshButton().click();
    await sleep(80);
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["SSC MTS"], "only the file the opening check could not judge: JEE Main's list is not put back under the admin's hands");
  });
});

await step("starter syllabus: a Load the admin pressed that failed is not tried again by itself either", async () => {
  // SSC MTS is a category with no exam entry, and at the opening check the categories cannot be read: nothing is decided about it yet.
  let categoriesFail = true;
  backend.tables.exam_categories = () => (categoriesFail
    ? { data: null, error: { message: "permission denied" } }
    : { data: [{ name: "JEE Main" }, { name: "SSC MTS" }], error: null });
  backend.handlers.admin_syllabus_seed = () => ({ data: null, error: { message: "canceling statement due to statement timeout" } });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    (await waitFor(() => rowButton("SSC MTS", "Load"), "its row")).click();
    await waitFor(() => toasts.some((t) => t[0] === "error" && t[1].includes("SSC MTS did not load")), "the pressed load fails, and says so");
    assert(body().includes("statement timeout"), "with the reason on its row");
    categoriesFail = false; // now the categories can be read: SSC MTS is an exam in use without its list
    segment("Overview").click();
    (await waitFor(() => refreshButton(), "the Overview")).click();
    await waitFor(() => body().includes("1 exam in use is without its starter file"), "the checklist says so");
    await sleep(80);
    eq(callsOf("admin_syllabus_seed").length, 1, "but the load that just failed is not tried again behind the admin's back");
  });
});

await step("starter syllabus: an exam that holds a subject but no topic is not called empty", async () => {
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_EMPTY, subjects: 1 }], error: null });
  backend.handlers.admin_syllabus_seed = () => ({ data: null, error: { message: "canceling statement due to statement timeout" } });
  starterEntries(() => ({ r1: 3, r2: 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("not loaded yet — what is under this exam is not from this file"), "the row says what is there is not the file's");
    assert(!body().includes("this exam's entry is empty"), "and does not call the exam empty");
  });
});

await step("starter syllabus: when the rows cannot be read again after a skipped file, the admin is not told they are up to date", async () => {
  let merged = false;
  let after = 0;
  const waiting = [];
  backend.handlers.admin_syllabus_roots = () => {
    if (!merged) return { data: [...ROOTS, SSC_ROOT], error: null };
    // After the merge: the read before SSC MTS's call answers, the one that closes the load does not.
    return ++after === 1 ? { data: ROOTS, error: null } : { data: null, error: { message: "TypeError: Failed to fetch" } };
  };
  backend.handlers.admin_syllabus_seed = () => new Promise((r) => waiting.push(() => r({ data: { created: 0, existing: 4 }, error: null })));
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("2 of 2 exams loaded"), "both loaded, as the page read them");
    (await waitButton("Load all")).click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the first file, JEE Main, is being loaded");
    merged = true;
    waiting.shift()();
    const told = await waitFor(() => toasts.find((t) => t[0] === "info" && t[1].includes("Nothing was loaded for SSC MTS")), "the skipped file is announced");
    assert(told[1].includes("could not be read again") && !told[1].includes("up to date"), `and its row is not called up to date: ${told[1]}`);
    await waitFor(() => body().includes("Failed to fetch"), "the Starter part shows why the rows could not be read");
  });
});

await step("starter syllabus: a load that skipped nothing reads no exam's tree — a file nobody uses is not looked up after it", async () => {
  let loaded = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, loaded ? { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 1 } : SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => { loaded = true; return { data: { created: 3, existing: 0 }, error: null }; };
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 }));
  await withStarterFile(SSC_MTS_FILE, () => withStarterFile({ ...SSC_MTS_FILE, exam: "CUET" }, async () => {
    mount(); // CUET has a file, but no exam entry and no category
    await waitFor(() => body().includes("2 of 3 files in the database; the other 1 is left alone"), "SSC MTS is loaded by itself; CUET is left alone");
    eq(callsOf("admin_syllabus_seed").map((c) => c.args.p_exam), ["SSC MTS"], "one load");
    eq(callsOf("admin_syllabus_tree").length, 0, "and no exam's tree was read, before the load or after it");
  }));
});

await step("starter syllabus: the other parts wait for the opening check itself — it may be about to load something", async () => {
  const held = [];
  backend.handlers.admin_syllabus_roots = () => new Promise((r) => held.push(() => r({ data: ROOTS, error: null })));
  await openPart("New from AI");
  await waitFor(() => body().includes("Checking the starter syllabus first…"), "the part says what it is waiting for");
  await waitFor(() => held.length > 0, "the check is on its way");
  await sleep(50);
  eq(callsOf("admin_syllabus_pending").length, 0, "the queue is not read before the check has said whether a load follows");
  while (held.length) held.shift()();
  await waitFor(() => callsOf("admin_syllabus_pending").length === 1, "nothing to load: now it is read");
  await waitFor(() => body().includes("A block slides on a rough plane"), "and shown");
});

await step("starter syllabus: a load that failed is not tried again by itself on the same visit, whatever is re-checked", async () => {
  // The categories stay unreadable, so every check on this visit is still looking for what to load by itself.
  backend.tables.exam_categories = () => ({ data: null, error: { message: "permission denied" } });
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => ({ data: null, error: { message: "canceling statement due to statement timeout" } });
  starterEntries(() => ({ r1: 3, r2: 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    mount();
    await waitFor(() => toasts.some((t) => t[0] === "error" && t[1].includes("SSC MTS")), "the tagger's empty exam is tried, and the load fails");
    eq(callsOf("admin_syllabus_seed").length, 1, "tried once");
    refreshButton().click();
    await sleep(120);
    refreshButton().click();
    await sleep(120);
    eq(callsOf("admin_syllabus_seed").length, 1, "and not again, however often the page checks");
  });
});

await step("starter syllabus: a check made while a load is running rules nothing out — the next check loads what it found", async () => {
  // The categories stay unreadable, so every check on this visit is still looking for what to load by itself.
  backend.tables.exam_categories = () => ({ data: null, error: { message: "permission denied" } });
  let tagged = false; // the tagger files SSC MTS's first paper, and makes its empty exam entry
  let loaded = false;
  let reads = 0;
  let slow = 0;
  let answer;
  let release;
  const roots = () => ({ data: tagged ? [...ROOTS, loaded ? { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 1 } : SSC_EMPTY] : ROOTS, error: null });
  backend.handlers.admin_syllabus_roots = () => (++reads === slow ? new Promise((r) => { answer = () => r(roots()); }) : roots());
  backend.handlers.admin_syllabus_seed = (a) => {
    if (a.p_exam === "JEE Main") return new Promise((r) => { release = () => r({ data: { created: 0, existing: 4 }, error: null }); });
    loaded = true;
    return { data: { created: 3, existing: 0 }, error: null };
  };
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    (await waitFor(() => rowButton("JEE Main", "Load again"), "JEE Main's row")).click();
    await waitFor(() => !!release, "JEE Main is being loaded again");
    tagged = true;
    segment("Overview").click();
    (await waitFor(() => refreshButton(), "the Overview")).click(); // this check waits for the call that is running
    await sleep(30);
    slow = reads + 1; // the load's own closing read comes first, and is slow
    release();
    await waitFor(() => reads === slow + 1, "Refresh's check reads the exams while the load is still closing");
    await sleep(60);
    eq(callsOf("admin_syllabus_seed").length, 1, "it starts nothing on top of the load that is running");
    answer();
    await waitFor(() => toasts.some((t) => t[0] === "success" && t[1] === "JEE Main loaded"), "the pressed load ends");
    refreshButton().click();
    await waitFor(() => callsOf("admin_syllabus_seed").some((c) => c.args.p_exam === "SSC MTS"), "and the next check loads what the tagger's new exam is missing");
  });
});

await step("starter syllabus: Load all keeps its progress while another part is open, and cannot be started twice", async () => {
  // The progress and the lock used to live in the Starter part: leaving it mid-load lost both, and Load all could be pressed again.
  const waiting = [];
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, SSC_ROOT], error: null });
  backend.handlers.admin_syllabus_seed = () => new Promise((r) => waiting.push(() => r({ data: { created: 0, existing: 4 }, error: null })));
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    (await waitButton("Load all")).click();
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the first exam is being loaded");
    await waitFor(() => body().includes("Loading 1 of 2 — JEE Main"), "the progress line");

    segment("Syllabus").click();
    await waitFor(() => body().includes("Loading the starter syllabus for JEE Main first (1 of 2)"), "another part, which waits: the load is changing what it would list");
    await sleep(50);
    eq(callsOf("admin_syllabus_tree").length, 0, "it reads nothing while the load runs");
    waiting.shift()(); // the first exam lands while the admin is looking elsewhere
    await waitFor(() => callsOf("admin_syllabus_seed").length === 2, "the load carries on to the second exam");

    segment("Starter syllabus").click();
    await waitFor(() => body().includes("Loading 2 of 2 — SSC MTS"), "back on the part, the progress is where the load is");
    assert(button("Load all").disabled, "and Load all cannot be pressed a second time");
    assert(body().includes("0 created, 4 already there"), "the first exam's result is still on its row");
    waiting.shift()();
    await waitFor(() => toasts.some((t) => t[0] === "success" && /All 2 starter syllabi loaded/.test(t[1])), "it finishes, once");
    eq(callsOf("admin_syllabus_seed").length, 2, "two exams, two calls");
  });
});

await step("starter syllabus: the other parts wait for a load that starts by itself, and read their lists only after it", async () => {
  let release;
  let loaded = false;
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, loaded ? { ...SSC_EMPTY, subjects: 1, chapters: 1, topics: 1 } : SSC_EMPTY], error: null });
  backend.handlers.admin_syllabus_seed = () => new Promise((r) => { release = () => { loaded = true; r({ data: { created: 3, existing: 0 }, error: null }); }; });
  starterEntries(() => ({ r1: 3, r2: loaded ? 3 : 0 }));
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("New from AI"); // the load approves the AI's same-named entries: a queue read before it would be stale
    await waitFor(() => callsOf("admin_syllabus_seed").length === 1, "the load has started");
    await waitFor(() => body().includes("Loading the starter syllabus for SSC MTS first"), "the part says what it is waiting for");
    eq(callsOf("admin_syllabus_pending").length, 0, "the queue is not read while the load can still change it");
    release();
    await waitFor(() => callsOf("admin_syllabus_pending").length === 1, "then it is read");
    const names = backend.calls.map((c) => c.name);
    assert(names.indexOf("admin_syllabus_seed") < names.indexOf("admin_syllabus_pending"), "after the load, not before");
    await waitFor(() => body().includes("A block slides on a rough plane"), "and shown");
  });
});

await step("health: a deployed function that refuses (401) is not told to 'Deploy it'", async () => {
  const realInvoke = backend.invoke;
  backend.invoke = function (name, opts) {
    this.invokes.push({ name, body: opts?.body });
    return Promise.resolve({ data: null, error: { message: "Edge Function returned a non-2xx status code", context: { status: 401, headers: { get: (k) => (k === "x-topic-tagger-version" ? "2026-11-29.tagger-1" : null) }, json: async () => ({ error: { code: "unauthorized", message: "Not authorized." } }) } } });
  };
  try {
    mount();
    await waitFor(() => body().includes("Not authorized."), "the refusal");
    assert(!body().includes("Deploy it"), "the function IS deployed — the fix is not to deploy it");
    assert(/sign in again/i.test(body()), `a fix that fits a 401: ${body()}`);
    assert(body().includes("2026-11-29.tagger-1"), "the version it answered with");
  } finally {
    backend.invoke = realInvoke;
  }
});

await step("needs attention: Set topic drops the twin's row too; a Retry that reset nothing says so", async () => {
  const TWIN = { ...ATTENTION[0], question_id: "q1-hi", snippet: "Hindi twin of q1" };
  backend.handlers.admin_topic_needs_attention = () => ({ data: [ATTENTION[0], TWIN, ATTENTION[1]], error: null });
  backend.handlers.admin_set_question_topic = (a) => ({ data: { question_ids: [a.p_question_id, "q1-hi"], topic_id: a.p_topic_id, topic_source: "manual" }, error: null });
  backend.handlers.admin_topic_retry = () => ({ data: 0, error: null });
  await openPart("Needs attention");
  await waitFor(() => body().includes("Hindi twin of q1"), "rows");
  buttons().filter((b) => text(b) === "Set topic")[0].click();
  await waitFor(() => cmdkItem("Alkanes"), "the picker");
  type(document.querySelector("input[cmdk-input]"), "fric");
  (await waitFor(() => cmdkItem("Friction"), "a match")).click();
  await waitFor(() => !body().includes("What opposes motion"), "the row leaves");
  await waitFor(() => !body().includes("Hindi twin of q1"), "and so does its twin");
  buttons().find((b) => text(b) === "Retry").click();
  await waitFor(() => callsOf("admin_topic_retry").length === 1, "retry");
  await sleep(50);
  assert(!toasts.some((t) => t[0] === "success" && /Queued/.test(t[1])), `no false 'Queued': ${JSON.stringify(toasts)}`);
});

await step("the Needs attention badge counts what the list shows (empty rows too)", async () => {
  backend.handlers.admin_topic_tagger_health = () => ({ data: { ...HEALTH, queue: { ...HEALTH.queue, needs_attention: 0, empty: 4 } }, error: null });
  mount();
  const seg = await waitFor(() => segment("Needs attention"), "the parts switcher");
  eq(text(seg), "Needs attention4");
});

await step("starter syllabus: files that could not be fetched are reported, not called 'none bundled'", async () => {
  // The seed module captured this object when it loaded: change it in place.
  globalThis.__seedLoaders["./gate.json"] = () => Promise.reject(new Error("Failed to fetch dynamically imported module"));
  try {
    await openPart("Starter syllabus");
    await waitFor(() => /could not be fetched/.test(body()), "the fetch failure");
    assert(!body().includes("None are bundled"), "the empty-state text would be false");
  } finally {
    delete globalThis.__seedLoaders["./gate.json"];
  }
});

await step("migration card: a just-pasted file the API has not seen yet is mentioned", async () => {
  backend.missing = true;
  mount();
  await waitFor(() => body().includes("20261129000000_question_topics.sql"), "the card");
  assert(/old schema/i.test(body()), "the stale schema cache case is named");
});

// ─── The eye buttons and the review sheet ──────────────────────────────────
await step("review sheet: the eye shows the entry's questions whole, answer key included", async () => {
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye on Newton's Laws")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Which law explains why it stops?"), "the question text, rendered");
  eq(callsOf("admin_topic_questions")[0].args, { p_node: "t-newton", p_question_ids: null, p_limit: 12 }, "preview args");
  const t = text(sheet());
  assert(t.includes("JEE Main › Physics › Laws of Motion"), `where the entry lives: ${t.slice(0, 160)}`);
  assert(t.includes("Answer key: A"), `the key, in words: ${t}`);
  assert(t.includes("2 languages"), "a bilingual pair is shown once and says so");
  assert(t.includes("2 of 2"), "where it sits in the list");
});

await step("review sheet: A approves and the next entry takes the screen; the last decision ends on 'All caught up'", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("The force that resists sliding"), "the first entry in syllabus order");
  await waitFor(() => callsOf("admin_topic_questions").some((c) => c.args.p_node === "t-newton"), "the next entry's questions fetched ahead");
  keydown(document.body, { key: "a" });
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1, "approve by key");
  eq(callsOf("admin_syllabus_approve")[0].args, { p_node_ids: ["t-dup"] }, "the entry on screen");
  await waitFor(() => text(sheet()).includes("Which law explains") && text(sheet()).includes("1 of 1"), "the next entry took the screen");
  sheetButton("Approve").click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 2, "approve by button");
  eq(callsOf("admin_syllabus_approve")[1].args, { p_node_ids: ["t-newton"] }, "then the next one");
  await waitFor(() => text(sheet()).includes("All caught up"), "the end of the queue");
});

await step("review sheet: R renames in place (Esc leaves the rename, not the sheet); X asks before rejecting", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the sheet");
  keydown(document.body, { key: "r" });
  const input = await waitFor(() => sheet()?.querySelector('input[aria-label^="New name for"]'), "the rename field in the sheet");
  keydown(input, { key: "Escape" });
  await waitFor(() => !sheet()?.querySelector('input[aria-label^="New name for"]'), "the rename closed");
  assert(sheet(), "Esc must not close the sheet while renaming");
  keydown(document.body, { key: "r" });
  type(await waitFor(() => sheet()?.querySelector('input[aria-label^="New name for"]'), "the rename field again"), "Frictional Force");
  sheetButton("Save and approve").click();
  await waitFor(() => callsOf("admin_syllabus_rename").length === 1, "rename");
  eq(callsOf("admin_syllabus_rename")[0].args, { p_node: "t-dup", p_name: "Frictional Force" }, "rename args");
  await waitFor(() => text(sheet()).includes("Which law explains"), "on to the next entry");
  keydown(document.body, { key: "x" });
  const dialog = await waitFor(() => document.querySelector('[role="alertdialog"]'), "the reject confirm, over the sheet");
  assert(/2 questions go back to the AI/.test(text(dialog)), `consequence stated: ${text(dialog)}`);
  eq(callsOf("admin_syllabus_reject").length, 0, "nothing before confirming");
  [...dialog.querySelectorAll("button")].find((b) => text(b) === "Reject").click();
  await waitFor(() => callsOf("admin_syllabus_reject").length === 1, "reject");
  eq(callsOf("admin_syllabus_reject")[0].args, { p_node: "t-newton" }, "reject args");
});

await step("review sheet: before its migration is pasted, the preview names that file and still shows the sample", async () => {
  backend.handlers.admin_topic_questions = () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_topic_questions(p_limit, p_node, p_question_ids) in the schema cache" } });
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye")).click();
  await waitFor(() => sheet() && text(sheet()).includes("20261129020000_topic_question_preview.sql"), "the file to paste");
  const t = text(sheet());
  assert(!t.includes("20261129000000_question_topics.sql"), "not the schema file, which is applied");
  assert(t.includes("A block slides on a rough plane"), "the sample the queue already had");
  assert(!sheet().querySelector('[role="alert"]'), "a setup step, not a red error");
  assert(sheetButton("Approve"), "deciding still works without the preview");
});

await step("review queue: select an exam's entries and approve them in one call", async () => {
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[role="checkbox"][aria-label="Select every new entry in JEE Main"]'), "the exam's select-all")).click();
  const bar = await waitFor(() => document.querySelector('[role="region"][aria-label="Selected entries"]'), "the selection bar");
  assert(text(bar).includes("2 selected"), text(bar));
  [...bar.querySelectorAll("button")].find((b) => text(b) === "Approve 2").click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1, "one approve call");
  eq([...callsOf("admin_syllabus_approve")[0].args.p_node_ids].sort(), ["t-dup", "t-newton"], "both entries");
  await waitFor(() => body().includes("Nothing to review"), "the queue is empty");
});

await step("needs attention: the eye shows the stuck question itself; Retry in the sheet moves to the next", async () => {
  await openPart("Needs attention");
  (await waitFor(() => document.querySelector('button[aria-label^="See question 4 of Mock Test 1"]'), "the eye")).click();
  await waitFor(() => sheet() && callsOf("admin_topic_questions").length === 1, "the preview");
  eq(callsOf("admin_topic_questions")[0].args, { p_node: null, p_question_ids: ["q1"], p_limit: 12 }, "exactly that question");
  await waitFor(() => text(sheet()).includes("Pick one."), "the whole question, not the snippet");
  assert(text(sheet()).includes("reply did not parse"), "why it is stuck");
  sheetButton("Retry").click();
  await waitFor(() => callsOf("admin_topic_retry").length === 1, "retry");
  eq(callsOf("admin_topic_retry")[0].args, { p_question_ids: ["q1"] }, "retry args");
  await waitFor(() => text(sheet()).includes("Mock Test 2"), "the next stuck question");
});

await step("syllabus: the eye on an entry with questions shows them; none where nothing is tagged", async () => {
  await openPart("Syllabus");
  (await waitFor(() => document.querySelector('button[aria-label="Expand Physics"]'), "subjects")).click();
  (await waitFor(() => document.querySelector('button[aria-label="Expand Laws of Motion"]'), "the chapter")).click();
  (await waitFor(() => document.querySelector('button[aria-label="See the 3 questions tagged under Friction"]'), "the eye on Friction")).click();
  await waitFor(() => sheet() && callsOf("admin_topic_questions").length === 1, "the preview");
  eq(callsOf("admin_topic_questions")[0].args, { p_node: "t-fric", p_question_ids: null, p_limit: 12 }, "the entry's questions");
  await waitFor(() => text(sheet()).includes("Which surface has the most friction?"), "rendered");
  assert(!document.querySelector('button[aria-label^="See the 0 "]'), "no eye where nothing is tagged");
});

await step("health: a run the platform cut off says so; a reply pg_net no longer keeps is not 'no call yet'", async () => {
  backend.handlers.admin_topic_tagger_health = () => ({
    data: {
      ...HEALTH,
      runs: [{ ...HEALTH.runs[0], id: "run-cut", finished_at: null, started_at: iso(-10 * 60e3) }],
      last_http: { status_code: null, error: null, at: iso(-7 * 3600e3) },
    },
    error: null,
  });
  mount();
  await waitFor(() => body().includes("Did not finish — the function was stopped partway through"), "the cut-off run");
  assert(!body().includes("Running…"), "not 'Running…' for ever");
  assert(body().includes("its reply is no longer kept"), "the scheduler line explains the missing reply");
  assert(!body().includes("No call recorded yet"), "a call WAS recorded");
});

await step("overview: a figure opens the part that deals with it", async () => {
  mount();
  (await waitFor(() => buttons().find((b) => text(b).startsWith("Awaiting review")), "the Awaiting review figure")).click();
  await waitFor(() => callsOf("admin_syllabus_pending").length === 1, "the review queue opened");
  eq(segment("New from AI").getAttribute("aria-pressed"), "true", "and the switcher says so");
});

await step("starter syllabus: says why an exam without a file is not listed", async () => {
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, SSC_ROOT], error: null });
  await withStarterFile(SSC_MTS_FILE, async () => {
    await openPart("Starter syllabus");
    await waitFor(() => body().includes("SSC MTS"), "seed rows");
    assert(body().includes("Only exams with a starter file are listed"), "the note");
    assert(body().includes("2 of 2 exams loaded"), "how many are in the database");
  });
});

// ─── Review findings, pinned ────────────────────────────────────────────────
await step("sheet keys: a held key (auto-repeat) decides nothing; keys typed in the Set topic popover reach no shortcut", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("The force that resists sliding"), "the sheet");
  keydown(document.body, { key: "a", repeat: true });
  await sleep(80);
  eq(callsOf("admin_syllabus_approve").length, 0, "an auto-repeated A must not approve");
  keydown(document.body, { key: "Escape" });
  await waitFor(() => !sheet(), "sheet closed");

  await openPart("Needs attention");
  (await waitFor(() => document.querySelector('button[aria-label^="See question 4 of Mock Test 1"]'), "the eye")).click();
  await waitFor(() => sheet() && sheetButton("Set topic"), "the sheet with Set topic");
  sheetButton("Set topic").click();
  const popover = await waitFor(() => document.querySelector("[data-radix-popper-content-wrapper]"), "the picker popover");
  for (const key of ["r", "j", "k"]) keydown(popover.querySelector("[cmdk-root], [role='dialog'], div") ?? popover, { key });
  await sleep(80);
  eq(callsOf("admin_topic_retry").length, 0, "R typed into the picker must not retry");
  assert(text(sheet()).includes("Pick one."), "J/K typed into the picker must not step away");
});

await step("needs attention: Set topic that also tags a twin ABOVE it moves to the very next question, skipping none", async () => {
  const row = (id, name, extra = {}) => ({ ...ATTENTION[0], question_id: id, exam_name: name, snippet: `${name} text`, ...extra });
  backend.handlers.admin_topic_needs_attention = () => ({ data: [row("q1-hi", "Twin Above"), row("x", "Before"), row("q1", "Active"), row("y", "Next One"), row("z", "After That")], error: null });
  backend.handlers.admin_set_question_topic = (a) => ({ data: { question_ids: [a.p_question_id, "q1-hi"], topic_id: a.p_topic_id, topic_source: "manual" }, error: null });
  await openPart("Needs attention");
  await waitFor(() => body().includes("Active text"), "rows");
  rowButton("Active text", "Preview").click();
  await waitFor(() => sheet() && text(sheet()).includes("Active"), "the sheet on the active row");
  sheetButton("Set topic").click();
  await waitFor(() => cmdkItem("Alkanes"), "the picker");
  type(document.querySelector("input[cmdk-input]"), "fric");
  (await waitFor(() => cmdkItem("Friction"), "a match")).click();
  await waitFor(() => callsOf("admin_set_question_topic").length === 1, "set topic");
  await waitFor(() => text(sheet()).includes("Next One"), "the row right after it");
  assert(!text(sheet()).includes("After That"), "the row after that must not be shown instead");
});

await step("review queue: a chosen exam filter stays chosen after its last entry is decided", async () => {
  const P2 = { id: "t-mug2", level: 4, name: "Mughal Empire", root_id: "r2", path: [{ id: "r2", level: 1, name: "SSC MTS" }, { id: "s-ga", level: 2, name: "General Awareness" }, { id: "c-hist", level: 3, name: "History" }, { id: "t-mug2", level: 4, name: "Mughal Empire" }], questions: 1, sample: "Who built the Buland Darwaza?", created_at: iso(-60e3) };
  backend.handlers.admin_syllabus_pending = () => ({ data: [PENDING[0], P2], error: null });
  await openPart("New from AI");
  const filter = await waitFor(() => document.querySelector('[role="group"][aria-label="Filter by exam"]'), "the exam filter");
  [...filter.querySelectorAll("button")].find((b) => text(b).startsWith("SSC MTS")).click();
  await waitFor(() => !body().includes("A block slides") && body().includes("Buland Darwaza"), "only SSC MTS");
  rowButton("Mughal Empire", "Approve").click();
  await waitFor(() => body().includes("Nothing left to review in SSC MTS"), "the filtered view says it is empty");
  assert(!body().includes("A block slides"), "the filter did not silently switch to all exams");
  (await waitButton("Show everything")).click();
  await waitFor(() => body().includes("A block slides"), "back to everything on request");
});

await step("review sheet: moving on while a decision is in flight keeps the next entry's own busy state", async () => {
  const pending = new Map();
  backend.handlers.admin_syllabus_approve = (a) => new Promise((resolve) => pending.set(a.p_node_ids[0], () => resolve({ data: 1, error: null })));
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the first entry");
  keydown(document.body, { key: "a" });
  await waitFor(() => pending.has("t-dup"), "first approve in flight");
  keydown(document.body, { key: "j" });
  await waitFor(() => text(sheet()).includes("Which law explains"), "stepped to the next entry");
  keydown(document.body, { key: "a" });
  await waitFor(() => pending.has("t-newton"), "second approve in flight");
  pending.get("t-dup")();
  await sleep(60);
  assert(sheetButton("Approve")?.disabled, "the second entry's Approve stays disabled while its own call runs");
  keydown(document.body, { key: "a" });
  await sleep(40);
  eq(callsOf("admin_syllabus_approve").length, 2, "no duplicate approve for the entry still in flight");
  pending.get("t-newton")();
  await waitFor(() => text(sheet()).includes("All caught up"), "both landed");
});

await step("review sheet: closing it hands focus back to the button that opened it", async () => {
  await openPart("New from AI");
  const eye = await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye");
  eye.focus();
  eye.click();
  await waitFor(() => sheet(), "the sheet");
  keydown(document.activeElement || document.body, { key: "Escape" });
  await waitFor(() => !sheet(), "the sheet closed");
  await waitFor(() => document.activeElement === eye, "focus back on the eye, not on <body>");
});

await step("review sheet: pressing the Rename button opens the field and saves nothing (the click that opens it is not the click that saves)", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the sheet");
  // The button, not the R key: only a click has a default action that can submit a form.
  const rename = sheetButton("Rename");
  realClick(rename);
  const input = await waitFor(() => sheet()?.querySelector('input[aria-label^="New name for"]'), "the rename field in the sheet");
  await sleep(60);
  eq(callsOf("admin_syllabus_rename").length, 0, "opening the field must not save the old name");
  assert(!rename.isConnected, "the pressed button is replaced — reused, it would become the submit button mid-click");
  eq(input.value, "Force of Friction", "the field starts from the current name");
  assert(text(sheet()).includes("1 of 2"), "still on the same entry");
  type(input, "Frictional Force");
  sheetButton("Save and approve").click();
  await waitFor(() => callsOf("admin_syllabus_rename").length === 1, "one rename, on Save");
  eq(callsOf("admin_syllabus_rename")[0].args, { p_node: "t-dup", p_name: "Frictional Force" }, "the typed name");
});

await step("review queue: renaming a new chapter shows the name the server kept, on the new topics under it too", async () => {
  const CH = { id: "c-new", level: 3, name: "Rotation Basics", root_id: "r1", path: [...PATH("r1", "s-phy"), { id: "c-new", level: 3, name: "Rotation Basics" }], questions: 1, sample: null, created_at: iso(-120e3) };
  const TP = { id: "t-new", level: 4, name: "Torque", root_id: "r1", path: [...CH.path, { id: "t-new", level: 4, name: "Torque" }], questions: 1, sample: "A wrench turns a bolt", created_at: iso(-60e3) };
  backend.handlers.admin_syllabus_pending = () => ({ data: [CH, TP], error: null });
  // What the server stored is what must be shown — here it differs from what was typed by more than spaces.
  backend.handlers.admin_syllabus_rename = (a) => ({ data: { id: a.p_node, name: "Rotational Motion (Rigid Body)" }, error: null });
  await openPart("New from AI");
  (await waitFor(() => rowButton("Rotation Basics", "Rename"), "Rename on the chapter")).click();
  type(await waitFor(() => document.querySelector('input[aria-label="New name for Rotation Basics"]'), "the rename field"), "Rotational   Motion");
  rowButton("Rotation Basics", "Save").click();
  await waitFor(() => callsOf("admin_syllabus_rename").length === 1, "rename");
  await waitFor(() => body().includes("Physics › Rotational Motion (Rigid Body)"), "the topic under it is filed under the name the server kept");
  assert(!body().includes("Rotation Basics"), `the old name is gone from the list: ${body()}`);
  assert(toasts.some((t) => t[0] === "success" && t[1].includes("“Rotational Motion (Rigid Body)”")), `the toast names what was stored: ${JSON.stringify(toasts)}`);
  eq(callsOf("admin_syllabus_pending").length, 1, "no re-read needed for a rename");
});

await step("review sheet: the second click of a double-click on Rename neither cancels nor saves", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the sheet");
  // The sheet itself is "new under the pointer" for its first half second: wait that out, so the
  // only thing the guard can be reacting to below is the rename bar taking the Rename button's place.
  await settle();
  realClick(sheetButton("Rename"));
  await waitFor(() => sheetButton("Save and approve"), "the bar that took the Rename button's place");
  assert(secondClick(sheetButton("Save and approve")), "the second press must not take the caret out of the name");
  secondClick(sheetButton("Cancel"));
  await sleep(60);
  eq(callsOf("admin_syllabus_rename").length, 0, "the second click must not save the old name");
  assert(sheet()?.querySelector('input[aria-label^="New name for"]'), "nor cancel: the field is still open");
  sheetButton("Cancel").click();
  await waitFor(() => !sheet()?.querySelector('input[aria-label^="New name for"]'), "one click on Cancel still cancels");
  eq(callsOf("admin_syllabus_rename").length, 0, "and saves nothing");
  // Only the tail of a double-click that began BEFORE the bar appeared is ignored. Half a second on, a
  // quick second click is the admin's own (clicking again because nothing seemed to happen).
  realClick(sheetButton("Rename"));
  await waitFor(() => sheetButton("Cancel"), "the rename bar again");
  await sleep(560);
  secondClick(sheetButton("Cancel"));
  await waitFor(() => !sheet()?.querySelector('input[aria-label^="New name for"]'), "a later quick click on Cancel cancels");
});

await step("review sheet: the second click of a double-click on a decision does not decide the entry that took its place", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the first entry");
  await settle(); // as above: only the next entry taking the screen may be what is "new"
  sheetButton("Approve").click();
  await waitFor(() => text(sheet()).includes("Which law explains"), "the next entry took the screen, its Approve where the last one's was");
  secondClick(sheetButton("Approve"));
  await sleep(60);
  eq(callsOf("admin_syllabus_approve").length, 1, "the entry that took its place must not be approved by the same double-click");
  sheetButton("Approve").click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 2, "a click of its own approves it");
});

await step("rename field: Enter still held from pressing Rename does not save; a fresh Enter is left to the form", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the sheet");
  realClick(sheetButton("Rename"));
  const inSheet = await waitFor(() => sheet()?.querySelector('input[aria-label^="New name for"]'), "the rename field in the sheet");
  // dispatchEvent answers false when the default (here: Enter submitting the form) was prevented.
  eq(keydown(inSheet, { key: "Enter", repeat: true }), false, "sheet: an auto-repeated Enter");
  eq(keydown(inSheet, { key: "Enter" }), true, "sheet: a fresh Enter");
  keydown(inSheet, { key: "Escape" });
  await waitFor(() => !sheet()?.querySelector('input[aria-label^="New name for"]'), "rename closed");
  keydown(document.body, { key: "Escape" });
  await waitFor(() => !sheet(), "sheet closed");
  rowButton("Newton's Laws", "Rename").click();
  const inRow = await waitFor(() => document.querySelector(`input[aria-label="New name for Newton's Laws"]`), "the rename field in the row");
  eq(keydown(inRow, { key: "Enter", repeat: true }), false, "row: an auto-repeated Enter");
  eq(keydown(inRow, { key: "Enter" }), true, "row: a fresh Enter");
  eq(callsOf("admin_syllabus_rename").length, 0, "nothing was saved");
});

await step("review queue: renaming a chapter mid-review neither reshuffles the queue nor drops its topics from a search", async () => {
  const P = (id, level, name, parents) => ({ id, level, name, root_id: "r1", path: [...parents, { id, level, name }], questions: 1, sample: null, created_at: iso(-60e3) });
  const MEN = P("c-men", 3, "Mensuration", PATH("r1", "s-phy"));
  const CYL = P("t-cyl", 4, "Cylinders", MEN.path);
  const NUM = P("c-num", 3, "Number System", PATH("r1", "s-phy"));
  const PRI = P("t-pri", 4, "Primes", NUM.path);
  backend.handlers.admin_syllabus_pending = () => ({ data: [MEN, CYL, NUM, PRI], error: null });
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("1 of 4") && text(sheet()).includes("Mensuration"), "the first entry");
  keydown(document.body, { key: "r" });
  type(await waitFor(() => sheet()?.querySelector('input[aria-label="New name for Mensuration"]'), "the rename field"), "Volume and Surface Area");
  sheetButton("Save and approve").click();
  await waitFor(() => callsOf("admin_syllabus_rename").length === 1, "rename");
  await waitFor(() => text(sheet()).includes("Cylinders") && text(sheet()).includes("Volume and Surface Area"), "its topic is next, filed under the new name");
  // Sorted by the new name, "Volume…" would send it behind the two entries not yet seen: "3 of 3", Next greyed out.
  assert(text(sheet()).includes("1 of 3"), `still at the front of what is left: ${text(sheet()).slice(0, 90)}`);
  keydown(document.body, { key: "Escape" });
  await waitFor(() => !sheet(), "sheet closed");
  const search = document.querySelector('input[aria-label="Search new entries and their questions"]');
  type(search, "mensuration");
  await waitFor(() => !body().includes("Primes"), "the search applied");
  assert(body().includes("Cylinders"), "a search by the name its chapter was read with still finds the topic");
  type(search, "surface area");
  await waitFor(() => body().includes("Cylinders") && !body().includes("Primes"), "and so does a search by the chapter's new name");
});

await step("review sheet: the second click of the double-click that opened it does not close it again", async () => {
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye")).click();
  await waitFor(() => sheet(), "the sheet");
  const pressOutside = () => document.body.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  await sleep(30); // Radix starts listening for presses outside one tick after the sheet mounts
  pressOutside();
  await sleep(60);
  assert(sheet(), "the press that follows the one that opened it must not close it");
  await sleep(520);
  pressOutside();
  await waitFor(() => !sheet(), "a press outside, later, closes it as before");
});

await step("sheet keys: R held down opens the rename field and types nothing over the name; a fresh press is typing", async () => {
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the sheet");
  keydown(document.body, { key: "r" });
  const input = await waitFor(() => sheet()?.querySelector('input[aria-label^="New name for"]'), "the rename field");
  // dispatchEvent answers false when the default (here: typing the letter) was prevented.
  eq(keydown(input, { key: "r", repeat: true }), false, "the auto-repeat of the keypress that opened the field");
  eq(keydown(input, { key: "r" }), true, "a fresh press of R is typing");
  eq(keydown(input, { key: "r", repeat: true }), true, "and so are its repeats");
  // Shift+R (the hint shows a capital R), Shift let go first: the repeats arrive as "r".
  keydown(input, { key: "Escape" });
  await waitFor(() => !sheet()?.querySelector('input[aria-label^="New name for"]'), "rename closed");
  keydown(document.body, { key: "R", shiftKey: true });
  const again = await waitFor(() => sheet()?.querySelector('input[aria-label^="New name for"]'), "the rename field again");
  eq(keydown(again, { key: "r", repeat: true }), false, "the repeats of Shift+R, after Shift is let go");
});

await step("review sheet: a rename that lands late does not close the field of the entry the admin moved on to", async () => {
  let land;
  backend.handlers.admin_syllabus_rename = (a) => new Promise((resolve) => { land = () => resolve({ data: { id: a.p_node, name: a.p_name }, error: null }); });
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Force of Friction"), "the first entry");
  keydown(document.body, { key: "r" });
  type(await waitFor(() => sheet()?.querySelector('input[aria-label="New name for Force of Friction"]'), "its rename field"), "Frictional Force");
  sheetButton("Save and approve").click();
  await waitFor(() => land, "the rename in flight");
  sheet().querySelector('button[aria-label="Next"]').click();
  await waitFor(() => text(sheet()).includes("Which law explains"), "moved on to the next entry");
  keydown(document.body, { key: "r" });
  const field = () => sheet()?.querySelector(`input[aria-label="New name for Newton's Laws"]`);
  type(await waitFor(field, "the next entry's rename field"), "Laws of Newton");
  land();
  await waitFor(() => toasts.some((t) => t[0] === "success" && t[1].includes("Frictional Force")), "the first rename landed");
  await sleep(60);
  // Closed, the letters still being typed would be A / R / M / X on this entry.
  assert(field(), "the field being typed in stays open");
  eq(field().value, "Laws of Newton", "with what was typed");
});

// A paper's NAME is free text; its CATEGORY is the exam whose syllabus its questions are filed under.
const categoryChip = () => [...(sheet()?.querySelectorAll("article header span[title]") ?? [])].find((c) => /^(Category:|No category)/.test(text(c)));

await step("review sheet: a question card names its paper's category, so a paper's name is not taken for its exam", async () => {
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye")).click();
  await waitFor(() => sheet() && text(sheet()).includes("Which law explains"), "the question");
  eq(text(categoryChip()), "Category: JEE Main", "the paper's category, labelled");
  assert(!/, not /.test(categoryChip().getAttribute("title")), `filed under this entry's exam — nothing to flag: ${categoryChip().getAttribute("title")}`);
});

await step("review sheet: a question whose paper is filed under ANOTHER exam is marked, and says the tagger will move it", async () => {
  // A paper named after one exam ("Cat"), tagged while its category was JEE Main, since moved to CAT.
  backend.handlers.admin_topic_questions = () => ({
    data: { total: 1, pairs: 1, questions: [Q("pq-cat", { exam_name: "Cat", exam_category: "CAT", section_name: "Section 03: Quantitative Aptitude", topic_id: "t-newton", topic_name: "Newton's Laws" })] },
    error: null,
  });
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye")).click();
  await waitFor(() => categoryChip(), "the card");
  eq(text(categoryChip()), "Category: CAT", "the paper's own category");
  const title = categoryChip().getAttribute("title");
  assert(/category is CAT, not JEE Main/.test(title), `says which exam the paper belongs to: ${title}`);
  assert(/tagger moves it there/.test(title), `and what happens next: ${title}`);
});

await step("review sheet: a category that is only spelled differently from the exam's name is not marked", async () => {
  backend.handlers.admin_topic_questions = () => ({
    data: { total: 1, pairs: 1, questions: [Q("pq-spelling", { exam_category: "jee mains", topic_id: "t-newton", topic_name: "Newton's Laws" })] },
    error: null,
  });
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye")).click();
  await waitFor(() => categoryChip(), "the card");
  eq(text(categoryChip()), "Category: jee mains", "shown as the paper has it");
  assert(!/, not /.test(categoryChip().getAttribute("title")), `the same exam in another spelling — nothing to flag: ${categoryChip().getAttribute("title")}`);
});

await step("review sheet: a paper with no category is filed under Others — marked when shown under any other exam", async () => {
  backend.handlers.admin_topic_questions = () => ({
    data: { total: 1, pairs: 1, questions: [Q("pq-none", { exam_name: "Untitled", exam_category: null, topic_id: "t-newton", topic_name: "Newton's Laws" })] },
    error: null,
  });
  await openPart("New from AI");
  (await waitFor(() => document.querySelector('button[aria-label^="Preview the 2 questions under Newton"]'), "the eye")).click();
  await waitFor(() => categoryChip(), "the card");
  eq(text(categoryChip()), "No category", "said plainly");
  assert(/not set \(Others\), not JEE Main/.test(categoryChip().getAttribute("title")), categoryChip().getAttribute("title"));
});

await step("review queue: a reject re-reads the list, so pending parents count only what is left", async () => {
  await openPart("New from AI");
  (await waitFor(() => rowButton("Newton's Laws", "Reject"), "Reject on Newton's Laws")).click();
  const dialog = await waitFor(() => document.querySelector('[role="alertdialog"]'), "reject confirm");
  [...dialog.querySelectorAll("button")].find((b) => text(b) === "Reject").click();
  await waitFor(() => callsOf("admin_syllabus_reject").length === 1, "reject");
  await waitFor(() => callsOf("admin_syllabus_pending").length === 2, "the list re-read after the reject");
});

await step("syllabus: turning on Only new and then approving the last new entry does not strand the view", async () => {
  let pendingLeft = true;
  backend.handlers.admin_syllabus_roots = () => ({ data: [{ ...ROOTS[0], pending: pendingLeft ? 1 : 0 }], error: null });
  backend.handlers.admin_syllabus_tree = () => ({ data: pendingLeft ? TREE : { ...TREE, nodes: TREE.nodes.map((n) => ({ ...n, review_status: "approved" })) }, error: null });
  backend.handlers.admin_syllabus_approve = (a) => { pendingLeft = false; return { data: a.p_node_ids.length, error: null }; };
  await openPart("Syllabus");
  (await waitFor(() => buttons().find((b) => text(b) === "Only new"), "the Only new toggle")).click();
  await waitFor(() => body().includes("Newton's Laws") && !body().includes("Chemistry"), "only the new entry and its parents");
  await openMenu("Actions for Newton's Laws");
  menuItem("Approve").click();
  await waitFor(() => body().includes("Nothing new from AI in JEE Main"), "nothing new left");
  assert(buttons().find((b) => text(b) === "Only new"), "the toggle is still there to turn off");
  (await waitButton("Show the whole syllabus")).click();
  await waitFor(() => body().includes("Chemistry"), "the whole tree is back");
});

// ─── The not-a-question bucket ──────────────────────────────────────────────
const JEE = { id: "r1", level: 1, name: "JEE Main" };
const BUCKET_ROW = (id, level, name, parentPath) => ({ id, level, name, root_id: "r1", path: [...parentPath, { id, level, name }], questions: 2, sample: "asdsa", created_at: iso(-60e3) });
const B_SUB = BUCKET_ROW("b-sub", 2, "Unclassified", [JEE]);
const B_CH = BUCKET_ROW("b-ch", 3, "Unclassified", B_SUB.path);
const B_TOP = BUCKET_ROW("b-top", 4, "Not a Real Question", B_CH.path);

await step("review queue: the not-a-question bucket is named, warned about on reject, and approved in one click", async () => {
  backend.handlers.admin_syllabus_pending = () => ({ data: [PENDING[0], B_SUB, B_CH, B_TOP], error: null });
  await openPart("New from AI");
  await waitFor(() => body().includes("Not-a-question bucket"), "the bucket entries marked");
  assert(!text([...document.querySelectorAll("li")].find((li) => text(li).includes("Newton's Laws"))).includes("Not-a-question"), "an ordinary entry is not marked");
  rowButton("Not a Real Question", "Reject").click();
  const dialog = await waitFor(() => document.querySelector('[role="alertdialog"]'), "reject confirm");
  assert(/filed straight back/.test(text(dialog)), `the loop is spelled out: ${text(dialog)}`);
  [...dialog.querySelectorAll("button")].find((b) => text(b) === "Cancel").click();
  await waitFor(() => !document.querySelector('[role="alertdialog"]'), "confirm closed");
  eq(callsOf("admin_syllabus_reject").length, 0, "nothing rejected");
  (await waitButton("Approve the bucket")).click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1, "one approve");
  eq([...callsOf("admin_syllabus_approve")[0].args.p_node_ids].sort(), ["b-ch", "b-sub", "b-top"], "exactly the bucket's three entries");
  await waitFor(() => !body().includes("Not-a-question bucket") && body().includes("Newton's Laws"), "only the real entry is left");
});

await step("syllabus: the bucket's subject is marked as the home of non-questions", async () => {
  backend.handlers.admin_syllabus_tree = () => ({
    data: { ...TREE, nodes: [...TREE.nodes, N("b-sub", "r1", 2, "Unclassified"), N("b-ch", "b-sub", 3, "Unclassified"), N("b-top", "b-ch", 4, "Not a Real Question", { questions: 2 })] },
    error: null,
  });
  await openPart("Syllabus");
  await waitFor(() => body().includes("Unclassified"), "the bucket subject");
  const row = await waitFor(() => document.querySelector('button[aria-label="Expand Unclassified"]')?.closest("div"), "its row");
  assert(text(row).includes("Non-questions"), `marked: ${text(row)}`);
  const physics = document.querySelector('button[aria-label="Expand Physics"]').closest("div");
  assert(!text(physics).includes("Non-questions"), "an ordinary subject is not");
});

// ─── Pickers that load first: typing goes to the search box ────────────────
const slowTree = () => new Promise((r) => setTimeout(() => r({ data: TREE, error: null }), 200));
const focused = () => { const a = document.activeElement; return a && a !== document.body ? `${a.tagName.toLowerCase()} “${text(a)}”` : "nothing"; };
const waitFocus = (el, label) => waitFor(() => document.activeElement === el, label).catch((e) => { throw new Error(`${e.message} — focus is on ${focused()}`); });

await step("review sheet: M opens the merge picker with focus in its search box while the syllabus loads; letters typed meanwhile filter it", async () => {
  backend.handlers.admin_syllabus_tree = slowTree;
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheet() && text(sheet()).includes("The force that resists sliding"), "the sheet on Force of Friction");
  keydown(document.body, { key: "m" });
  const dialog = await waitFor(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => text(d).includes("Merge “Force of Friction” into")), "the merge dialog");
  assert(text(dialog).includes("Loading the syllabus"), "opened before the syllabus arrived");
  const search = dialog.querySelector("input[cmdk-input]");
  assert(search, "the search box is there while the syllabus loads");
  await waitFocus(search, "focus in the search box");
  type(search, "fric");
  await waitFor(() => cmdkItem("Friction"), "the options, once loaded");
  eq(dialog.querySelectorAll("[cmdk-item]").length, 1, "what was typed while loading filters them");
  await waitFocus(search, "focus still in the search box after they arrive");
});

await step("needs attention: Set topic hands focus to the picker's search box once the syllabus has loaded", async () => {
  backend.handlers.admin_syllabus_tree = slowTree;
  await openPart("Needs attention");
  await waitFor(() => body().includes("What opposes motion"), "rows");
  buttons().find((b) => text(b) === "Set topic").click();
  const popover = await waitFor(() => document.querySelector("[data-radix-popper-content-wrapper]"), "the picker popover");
  assert(text(popover).includes("Loading the syllabus"), "opened before the syllabus arrived");
  const search = await waitFor(() => popover.querySelector("input[cmdk-input]"), "the picker, once loaded");
  await waitFocus(search, "focus in the search box");
  type(search, "fric");
  await waitFor(() => cmdkItem("Friction") && !cmdkItem("Alkanes"), "typing searches");
});

// ─── Writes that land after the admin has moved on ─────────────────────────
const KIN = { id: "c-kin", level: 3, name: "Kinematics", root_id: "r1", path: [...PATH("r1", "s-phy"), { id: "c-kin", level: 3, name: "Kinematics" }], questions: 3, sample: null, created_at: iso(-90e3) };
const underKin = (id, name) => ({ id, level: 4, name, root_id: "r1", path: [...KIN.path, { id, level: 4, name }], questions: 1, sample: null, created_at: iso(-80e3) });
const sheetTitle = () => text(sheet()?.querySelector("h2"));

await step("review sheet: J while a chapter's reject is in flight skips the topics going with it, so nothing jumps when it lands", async () => {
  const pending = [KIN, underKin("t-proj", "Projectile Motion"), underKin("t-rel", "Relative Velocity"), PENDING[0]];
  const gone = new Set();
  backend.handlers.admin_syllabus_pending = () => ({ data: pending.filter((r) => !r.path.some((p) => gone.has(p.id))), error: null });
  backend.handlers.admin_syllabus_reject = (a) => new Promise((r) => setTimeout(() => { gone.add(a.p_node); r({ data: { requeued: 3 }, error: null }); }, 300));
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  await waitFor(() => sheetTitle() === "Kinematics", "the sheet on the chapter");
  keydown(document.body, { key: "x" });
  const confirm = await waitFor(() => document.querySelector('[role="alertdialog"]'), "reject confirm");
  [...confirm.querySelectorAll("button")].find((b) => text(b) === "Reject").click();
  await waitFor(() => callsOf("admin_syllabus_reject").length === 1 && !document.querySelector('[role="alertdialog"]'), "the reject on its way");
  assert(rowButton("Projectile Motion", "Approve")?.disabled, "a topic going with its chapter cannot be approved meanwhile");
  keydown(document.body, { key: "j" });
  await waitFor(() => sheetTitle() !== "Kinematics", "J moved on");
  eq(sheetTitle(), "Newton's Laws", "J lands past the chapter's own topics");
  await waitFor(() => !body().includes("Projectile Motion"), "the reject landed, its topics with it");
  await sleep(50);
  eq(sheetTitle(), "Newton's Laws", "the entry being read stays on screen");
  keydown(document.body, { key: "a" });
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1, "A");
  eq(callsOf("admin_syllabus_approve")[0].args, { p_node_ids: ["t-newton"] }, "A approves the entry being read");
});

await step("review queue: the second click of a double-click on a row's Approve does not approve the row that moved up under it", async () => {
  await openPart("New from AI");
  const approveFirst = await waitFor(() => rowButton("Force of Friction", "Approve"), "Approve on the first row");
  await settle();
  approveFirst.click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1 && !rowButton("Force of Friction", "Approve"), "approved; the row left and the next moved up");
  const dropped = secondClick(rowButton("Newton's Laws", "Approve"));
  await sleep(60);
  eq(callsOf("admin_syllabus_approve").length, 1, "the row that moved up under the pointer must not be approved by the same double-click");
  assert(dropped, "its mousedown is dropped too");
  await sleep(500);
  secondClick(rowButton("Newton's Laws", "Approve"));
  await waitFor(() => callsOf("admin_syllabus_approve").length === 2, "a quick repeat click well after the list closed up still approves");
});

await step("needs attention: the second click of a double-click on the sheet's Retry does not retry the question that took its place", async () => {
  await openPart("Needs attention");
  (await waitFor(() => document.querySelector('button[aria-label^="See question 4 of Mock Test 1"]'), "the eye")).click();
  await waitFor(() => sheet() && sheetButton("Retry"), "the sheet on Q4");
  await settle();
  sheetButton("Retry").click();
  await waitFor(() => callsOf("admin_topic_retry").length === 1 && sheetTitle().startsWith("Mock Test 2"), "retried; the next question took the screen");
  const dropped = secondClick(sheetButton("Retry"));
  await sleep(60);
  eq(callsOf("admin_topic_retry").length, 1, "the question that took its place must not be retried by the same double-click");
  assert(dropped, "its mousedown is dropped too");
  await sleep(500);
  secondClick(sheetButton("Retry"));
  await waitFor(() => callsOf("admin_topic_retry").length === 2, "a quick repeat click later still retries");
});

await step("needs attention: the second click of a double-click on a row's Retry does not retry the row that moved up under it", async () => {
  await openPart("Needs attention");
  const retryFirst = await waitFor(() => rowButton("Mock Test 1", "Retry"), "Retry on the first row");
  await settle();
  retryFirst.click();
  await waitFor(() => callsOf("admin_topic_retry").length === 1 && !body().includes("What opposes motion"), "retried; the row left and the next moved up");
  const dropped = secondClick(rowButton("Mock Test 2", "Retry"));
  await sleep(60);
  eq(callsOf("admin_topic_retry").length, 1, "the row that moved up under the pointer must not be retried by the same double-click");
  assert(dropped, "its mousedown is dropped too");
});

await step("review queue: the second click of a double-click on a confirm's Reject does not land on the row it sat over", async () => {
  backend.handlers.admin_syllabus_reject = () => new Promise((r) => setTimeout(() => r({ data: { requeued: 1 }, error: null }), 300));
  await openPart("New from AI");
  const rejectFirst = await waitFor(() => rowButton("Force of Friction", "Reject"), "Reject on the first row");
  await settle();
  rejectFirst.click();
  const confirm = await waitFor(() => document.querySelector('[role="alertdialog"]'), "reject confirm");
  [...confirm.querySelectorAll("button")].find((b) => text(b) === "Reject").click();
  await waitFor(() => !document.querySelector('[role="alertdialog"]'), "the confirm closed; the reject is on its way");
  const dropped = secondClick(rowButton("Newton's Laws", "Approve"));
  await sleep(60);
  eq(callsOf("admin_syllabus_approve").length, 0, "the row under the confirm must not be approved by its double-click");
  assert(dropped, "its mousedown is dropped too");
});

await step("needs attention: the second click of a double-click that closes the sheet does not land on the list under it", async () => {
  await openPart("Needs attention");
  const eye = await waitFor(() => document.querySelector('button[aria-label^="See question 4 of Mock Test 1"]'), "the eye");
  await settle();
  eye.click();
  await waitFor(() => sheet() && sheetButton("Retry"), "the sheet");
  sheet().querySelector('button[aria-label="Close"]').click();
  await waitFor(() => !sheet(), "the sheet closed");
  const dropped = secondClick(rowButton("Mock Test 1", "Retry"));
  await sleep(60);
  eq(callsOf("admin_topic_retry").length, 0, "the row under the sheet's Close must not be retried by its double-click");
  assert(dropped, "its mousedown is dropped too");
});

// ─── Merging one exam into another ─────────────────────────────────────────
await step("syllabus: merging an exam into another says every paper of its category moves, and wants the target's name typed", async () => {
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { id: "r2", name: "SSC MTS", origin: "seed", review_status: "approved", subjects: 1, chapters: 1, topics: 1, pending: 0, questions: 4 }], error: null });
  backend.handlers.admin_syllabus_tree = () => ({ data: { ...TREE, aliases: [...TREE.aliases, { id: "a2", parent_id: null, name: "JEE Mains", node_id: "r1" }] }, error: null });
  await openPart("Syllabus");
  await waitFor(() => body().includes("Physics"), "the tree");

  // A topic merge stays one click: no name to type.
  document.querySelector('button[aria-label="Expand Physics"]').click();
  (await waitFor(() => document.querySelector('button[aria-label="Expand Laws of Motion"]'), "chapter row")).click();
  await openMenu("Actions for Friction");
  menuItem("Merge into").click();
  let dialog = await waitFor(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => text(d).includes("Merge “Friction” into")), "the topic merge");
  (await waitFor(() => cmdkItem("Newton's Laws"), "its options")).click();
  await waitFor(() => body().includes("questions become “Newton's Laws”"), "its consequence");
  assert(!text(dialog).includes("to confirm"), "nothing to type for a topic");
  assert(![...dialog.querySelectorAll("button")].find((b) => text(b) === "Merge").disabled, "Merge ready at once");
  [...dialog.querySelectorAll("button")].find((b) => text(b) === "Cancel").click();
  await waitFor(() => !document.querySelector('[role="dialog"]'), "closed");

  await openMenu("Actions for JEE Main");
  menuItem("Merge into another exam").click();
  dialog = await waitFor(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => text(d).includes("Merge “JEE Main” into")), "the exam merge");
  assert(text(dialog).includes("every paper whose category is “JEE Main” or “JEE Mains” is filed under it"), `the description says what moves: ${text(dialog)}`);
  (await waitFor(() => cmdkItem("SSC MTS"), "the other exams")).click();
  await waitFor(() => text(dialog).includes("Every paper whose category is “JEE Main” or “JEE Mains” will be filed under “SSC MTS” from now on"), "the consequence, named");
  const mergeButton = () => [...dialog.querySelectorAll("button")].find((b) => text(b) === "Merge");
  assert(mergeButton().disabled, "nothing to press before the name is typed");
  const label = [...dialog.querySelectorAll("label")].find((l) => text(l) === "Type SSC MTS to confirm");
  assert(label, "it asks for the target's name");
  const box = document.getElementById(label.htmlFor);
  await waitFocus(box, "focus in the box once an exam is picked");
  type(box, "SSC");
  assert(mergeButton().disabled, "a part of the name is not enough");
  type(box, "  ssc   mts ");
  await waitFor(() => !mergeButton().disabled, "the name, in any case and spacing, unlocks it");
  eq(callsOf("admin_syllabus_merge").length, 0, "nothing merged before it is pressed");
  keydown(box, { key: "Enter" });
  await waitFor(() => callsOf("admin_syllabus_merge").length === 1, "Enter in the box merges");
  eq(callsOf("admin_syllabus_merge")[0].args, { p_from: "r1", p_into: "r2" }, "merge args");
  await waitFor(() => toasts.some(([kind, m]) => kind === "success" && m.includes("its papers are filed under “SSC MTS” from now on")), "the toast says it too");
});

// ─── Lists read in batches ─────────────────────────────────────────────────
// New from AI reads 200 entries, Needs attention 100. Working through a batch
// never reads the next one, so the end of a batch is not the end of the queue:
// both say how much one read holds, and their empty screens offer to read again.
const MORE_PENDING = { id: "t-kin", level: 4, name: "Kinetic Friction", root_id: "r1", path: [...PATH("r1", "s-phy", "c-mech"), { id: "t-kin", level: 4, name: "Kinetic Friction" }], questions: 1, sample: "A crate slides to a stop", created_at: iso(-900e3) };
const MORE_ATTENTION = { ...ATTENTION[0], question_id: "q9", exam_id: "e9", exam_name: "Mock Test 9", q_no: 2, snippet: "Which force keeps a satellite in orbit?" };

await step("review queue: names its batch of 200 all along; once worked through, Check for more reads the next batch", async () => {
  let queue = PENDING;
  backend.handlers.admin_syllabus_pending = () => ({ data: queue, error: null });
  await openPart("New from AI");
  await waitFor(() => body().includes("Newton's Laws"), "the batch");
  eq(callsOf("admin_syllabus_pending")[0].args, { p_limit: 200 }, "one read is 200");
  assert(body().includes("Loads the oldest 200 at a time."), "named while the list is shorter than a batch too");
  (await waitFor(() => document.querySelector('button[role="checkbox"][aria-label="Select every new entry in JEE Main"]'), "the exam's select-all")).click();
  (await waitButton("Approve 2")).click();
  await waitFor(() => body().includes("Nothing to review"), "the batch is worked through");
  assert(body().includes("Loads the oldest 200 at a time."), "still named once the list is empty");
  const reads = callsOf("admin_syllabus_pending").length;
  queue = [MORE_PENDING];
  (await waitButton("Check for more")).click();
  await waitFor(() => body().includes("Kinetic Friction"), "the next batch");
  eq(callsOf("admin_syllabus_pending").length, reads + 1, "one more read");
  rowButton("Kinetic Friction", "Approve").click();
  await waitFor(() => body().includes("Nothing to review"), "worked through again");
  queue = [];
  (await waitButton("Check for more")).click();
  await waitFor(() => callsOf("admin_syllabus_pending").length === reads + 2, "read again");
  await waitButton("Check for more");
  assert(body().includes("Nothing to review"), "nothing more: the same empty list, ready to check again");
});

await step("review sheet: 'All caught up' offers Check for more, and the sheet goes on with what arrived", async () => {
  let queue = PENDING;
  backend.handlers.admin_syllabus_pending = () => ({ data: queue, error: null });
  await openPart("New from AI");
  (await waitButton("Start review")).click();
  const approve = () => waitFor(() => { const b = sheetButton("Approve"); return b && !b.disabled ? b : null; }, "the sheet's Approve");
  (await approve()).click();
  await waitFor(() => callsOf("admin_syllabus_approve").length === 1 && text(sheet()).includes("1 of 1"), "the second entry");
  (await approve()).click();
  await waitFor(() => text(sheet()).includes("All caught up"), "the batch is done");
  assert(text(sheet()).includes("Every entry in this batch has been reviewed."), `claims no more than the batch: ${text(sheet())}`);
  queue = [MORE_PENDING];
  sheetButton("Check for more").click();
  await waitFor(() => !text(sheet()).includes("All caught up") && text(sheet()).includes("Kinetic Friction"), "the next batch's first entry on screen");
  await approve();
});

await step("needs attention: names its batch of 100; once dealt with, Check for more reads the next batch — from the list and from the sheet", async () => {
  let stuck = [ATTENTION[0]];
  backend.handlers.admin_topic_needs_attention = () => ({ data: stuck, error: null });
  await openPart("Needs attention");
  await waitFor(() => body().includes("Mock Test 1"), "the batch");
  eq(callsOf("admin_topic_needs_attention")[0].args, { p_limit: 100 }, "one read is 100");
  assert(body().includes("Loads 100 at a time."), "the batch is named");
  rowButton("Mock Test 1", "Retry").click();
  await waitFor(() => body().includes("Nothing stuck"), "the batch is dealt with");
  stuck = [MORE_ATTENTION];
  (await waitButton("Check for more")).click();
  await waitFor(() => body().includes("Mock Test 9"), "the next batch");

  (await waitFor(() => document.querySelector('button[aria-label^="See question 2 of Mock Test 9"]'), "the eye")).click();
  await waitFor(() => sheet() && sheetButton("Retry"), "the sheet");
  stuck = [ATTENTION[0]];
  sheetButton("Retry").click();
  await waitFor(() => text(sheet()).includes("Nothing left here"), "the sheet's last screen");
  sheetButton("Check for more").click();
  await waitFor(() => sheetTitle().startsWith("Mock Test 1"), "the sheet goes on with what arrived");
});

await step("syllabus: after Add subject the toggle still says Expand all, and one click opens everything", async () => {
  backend.handlers.admin_syllabus_add = (a) => ({ data: { id: "s-bio", parent_id: a.p_parent, level: 2, name: a.p_name }, error: null });
  const openRows = () => document.querySelectorAll('button[aria-expanded="true"][aria-label^="Collapse"]').length;
  await openPart("Syllabus");
  await waitButton("Expand all");
  (await waitButton("Add subject")).click();
  type(await waitFor(() => document.querySelector('[role="dialog"] input[aria-label="Name"]'), "name input"), "Biology");
  [...document.querySelectorAll('[role="dialog"] button')].find((b) => text(b) === "Add").click();
  await waitFor(() => toasts.some(([kind, m]) => kind === "success" && m.includes("added")), "added");
  await sleep(200);
  eq(openRows(), 0, "nothing is open");
  assert(button("Expand all") && !button("Collapse all"), "the exam itself (Add subject's parent) is not an open row");
  button("Expand all").click();
  await waitFor(() => openRows() > 0 && button("Collapse all"), "one click opens everything");
  button("Collapse all").click();
  await waitFor(() => openRows() === 0 && button("Expand all"), "and one closes it again");
});

// ─── One is singular ───────────────────────────────────────────────────────
await step("review queue wording: merging an entry with one question says 'its 1 question becomes' and '1 question moved'", async () => {
  await openPart("New from AI");
  (await waitFor(() => rowButton("Force of Friction", "Merge into…"), "the row")).click();
  (await waitFor(() => cmdkItem("Friction"), "the picker")).click();
  await waitFor(() => body().includes("“Force of Friction” disappears; its 1 question becomes “Friction”."), "the merge line");
  [...document.querySelectorAll('[role="dialog"] button')].find((b) => text(b) === "Merge").click();
  await waitFor(() => toasts.some(([kind, m]) => kind === "success" && m === "Merged into “Friction” — 1 question moved"), `the toast: ${JSON.stringify(toasts)}`);
});

await step("syllabus wording: an exam with one topic and one question; a chapter with one entry under it", async () => {
  backend.handlers.admin_syllabus_roots = () => ({ data: [...ROOTS, { ...SSC_ROOT, questions: 1 }], error: null });
  await openPart("Syllabus");
  await waitFor(() => body().includes("Physics"), "the tree");
  await openMenu("Actions for JEE Main");
  menuItem("Merge into another exam").click();
  const dialog = await waitFor(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => text(d).includes("Merge “JEE Main” into")), "the exam merge");
  const other = await waitFor(() => cmdkItem("SSC MTS"), "the other exam");
  assert(text(other).includes("1 topic · 1 question") && !/topics|questions/.test(text(other)), `the other exam's hint: ${text(other)}`);
  [...dialog.querySelectorAll("button")].find((b) => text(b) === "Cancel").click();
  await waitFor(() => !document.querySelector('[role="dialog"]'), "closed");

  (await waitFor(() => document.querySelector('button[aria-label="Expand Chemistry"]'), "Chemistry")).click();
  await openMenu("Actions for Organic Chemistry");
  menuItem("Delete").click();
  const confirm = await waitFor(() => document.querySelector('[role="alertdialog"]'), "the delete confirm");
  assert(text(confirm).includes("The chapter and the 1 entry under it will be removed."), `the delete line: ${text(confirm)}`);
});

await step("overview and starter wording: a run that made one new entry; one starter file, one exam", async () => {
  mount();
  await waitFor(() => body().includes("3 tagged · 1 failed · 1 new entry"), "the last run's line");
  assert(!body().includes("1 new entries"), `never "1 new entries": ${body().slice(0, 400)}`);
  await waitFor(() => body().includes("1 file in the database"), "the checklist's starter line");
  segment("Starter syllabus").click();
  await waitFor(() => body().includes("1 of 1 exam loaded"), "the Starter part's count");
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
