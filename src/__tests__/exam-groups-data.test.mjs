/**
 * EXAM CATEGORY DATA — THE ONE PUBLIC READ, AND THE HOOK ON TOP OF IT
 *
 * Run with: node src/__tests__/exam-groups-data.test.mjs
 *
 * src/lib/examCategoryData.ts is the single read the creator picker, the
 * library and the home page share: exam_categories with its group embedded,
 * falling back to the flat list on a database without 20261202000000, cached
 * for two minutes. It is bundled here with esbuild — the real module and the
 * real examGroups.ts; only "@/integrations/supabase/client" is replaced, in
 * memory, by a scripted fake that records every request — and driven directly:
 *
 *   [1] the embedded read: categories carry their group, groups come back in
 *       admin order with Others last — always there, a stand-in when no
 *       category is filed under it — and a missing embed means "no group"
 *   [2] the fallback: any failure of the embedded read -> the flat list,
 *       groupsKnown = false (the page then behaves exactly as before groups);
 *       a missing migration is the answer for the page load (the embed is
 *       not asked again), a failure on the way is the caller's answer only
 *   [3] the cache: one request per two minutes however many callers; a failed
 *       read is never cached; invalidate forces the next call to fetch; a
 *       failure that was overtaken by a newer read does not wipe the newer one;
 *       peekExamCategoryData hands out a landed answer synchronously
 *   [4] src/hooks/use-exam-categories.ts rendered with the real React 18 in
 *       jsdom: the bundled list until the read lands, then names in curated
 *       order, groups, and groupOf for any spelling of a category; a memo
 *       that has landed already is there on the first render
 *
 * Skips with exit 0 when esbuild is missing; [4] alone is skipped (one line)
 * when jsdom is.
 */

import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));

let build;
try {
  ({ build } = require("esbuild"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild)\n`);
  process.exit(0);
}

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

function eq(actual, expected, message) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message || "Mismatch"}\n       got:  ${a}\n       want: ${b}`);
}

// ─── The fake Supabase client ───────────────────────────────────────────────
// Each select() takes the next scripted answer: a { data, error } value, or a
// function returning one (or a promise of one, to hold a request in flight).
const backend = {
  calls: [],
  script: [],
  reset() {
    this.calls = [];
    this.script = [];
  },
  answer(...answers) {
    this.script.push(...answers);
  },
  from(table) {
    return {
      select: (columns) => {
        backend.calls.push({ table, columns });
        const next = backend.script.shift();
        if (next === undefined) return Promise.resolve({ data: null, error: { message: `unscripted request: ${table} ${columns}` } });
        return Promise.resolve(typeof next === "function" ? next() : next);
      },
    };
  },
};
globalThis.__examCategoryBackend = backend;

const SUPABASE_STUB = "export const supabase = { from: (table) => globalThis.__examCategoryBackend.from(table) };";

/** Bundle an entry with the real sources (only the Supabase client stubbed) and import it. */
async function load(entry) {
  const result = await build({
    stdin: { contents: entry, resolveDir: ROOT, loader: "tsx" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    alias: { "@": resolve(ROOT, "src") },
    define: { "process.env.NODE_ENV": '"development"' },
    logLevel: "error",
    plugins: [
      {
        name: "supabase-client-stub",
        setup(b) {
          b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, (args) => ({ path: args.path, namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: SUPABASE_STUB, loader: "js" }));
        },
      },
    ],
  });
  const code = result.outputFiles[0].text;
  assert(!/supabase\.co|createClient\(/.test(code), "the real Supabase client was bundled — the stub did not take");
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

const EMBED = "id,name,group_id,exam_groups(id,name,slug,sort_order,is_system)";
const FLAT = "id,name";
const G = {
  eng: { id: "g-eng", name: "Engineering", slug: "engineering", sort_order: 10, is_system: false },
  bank: { id: "g-bank", name: "Banking & Insurance", slug: "banking-insurance", sort_order: 40, is_system: false },
  law: { id: "g-law", name: "Law", slug: "law", sort_order: 100, is_system: false },
  oth: { id: "g-oth", name: "Others", slug: "others", sort_order: 100000, is_system: true },
};
const row = (id, name, group) => ({ id, name, group_id: group?.id ?? null, exam_groups: group ?? null });
const ROWS = [
  row("c-oth", "Others", G.oth),
  row("c-jee", "JEE Main", G.eng),
  row("c-sbi", "SBI SO", G.bank),
  row("c-gate", "GATE", { ...G.eng }), // the same group again, a separate object: listed once
  row("c-legacy", "Legacy Exam", null), // unfiled
];
const ok = (data) => ({ data, error: null });
const fail = (error) => ({ data: null, error });
/** What examGroups.othersStandIn() returns, written out. */
const OTHERS_STAND_IN = { id: "__others__", name: "Others", slug: "others", sort_order: 100000, is_system: true };

// Date.now is the module's clock; the tests move it.
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;

console.log("\nEXAM CATEGORY DATA — THE PUBLIC READ AND ITS HOOK\n");

const M = await load('export * from "@/lib/examCategoryData";');
const fresh = () => {
  M.invalidateExamCategoryData();
  backend.reset();
};

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] The embedded read");

await test("one request; categories carry their group; groups come back once each, in admin order, Others last", async () => {
  fresh();
  backend.answer(ok(ROWS));
  const data = await M.loadExamCategoryData();
  eq(backend.calls, [{ table: "exam_categories", columns: EMBED }], "exactly one request, with the group embedded");
  eq(data.groupsKnown, true);
  eq(data.categories, [
    { id: "c-oth", name: "Others", group_id: "g-oth" },
    { id: "c-jee", name: "JEE Main", group_id: "g-eng" },
    { id: "c-sbi", name: "SBI SO", group_id: "g-bank" },
    { id: "c-gate", name: "GATE", group_id: "g-eng" },
    { id: "c-legacy", name: "Legacy Exam", group_id: null },
  ]);
  eq(data.groups, [G.eng, G.bank, G.oth], "groups that file at least one category, in sort order, Others last");
});

await test("a null embed means no group, whatever group_id says; malformed rows and embeds are survived", async () => {
  fresh();
  backend.answer(ok([
    row("c-jee", "JEE Main", G.eng),
    { id: "c-dangling", name: "Dangling", group_id: "g-gone", exam_groups: null }, //   the group row is not readable
    { id: 42, name: "Numeric Id", group_id: "g-eng", exam_groups: G.eng }, //            ids become strings
    { id: "c-nameless", name: null, group_id: null, exam_groups: null }, //              skipped
    null, //                                                                              skipped
    { id: "c-half", name: "Half Embed", group_id: "g-half", exam_groups: { id: "g-half" } }, // no name: not a group
    { id: "c-odd", name: "Odd Embed", group_id: "g-odd", exam_groups: { id: "g-odd", name: "Odd", slug: 7, sort_order: "x", is_system: "yes" } },
  ]));
  const data = await M.loadExamCategoryData();
  eq(data.categories, [
    { id: "c-jee", name: "JEE Main", group_id: "g-eng" },
    { id: "c-dangling", name: "Dangling", group_id: null },
    { id: "42", name: "Numeric Id", group_id: "g-eng" },
    { id: "c-half", name: "Half Embed", group_id: null },
    { id: "c-odd", name: "Odd Embed", group_id: "g-odd" },
  ]);
  eq(data.groups, [{ id: "g-odd", name: "Odd", slug: "", sort_order: 0, is_system: false }, G.eng, OTHERS_STAND_IN],
    "an odd embed is coerced (slug '', sort_order 0, is_system only when literally true); no Others came back, so the stand-in closes the list");
  eq(data.groupsKnown, true);
});

await test("no category filed under Others: the list still ends with Others — a stand-in with the real slug, never a guessed id", async () => {
  // The admin moved the last category out of Others (or deleted the category
  // called "Others"). Unknown categories still read as Others on every page.
  fresh();
  backend.answer(ok([row("c-jee", "JEE Main", G.eng), row("c-sbi", "SBI SO", G.bank), row("c-legacy", "Legacy Exam", null)]));
  const data = await M.loadExamCategoryData();
  eq(data.groups, [G.eng, G.bank, OTHERS_STAND_IN]);
  eq(data.categories.at(-1), { id: "c-legacy", name: "Legacy Exam", group_id: null }, "an unfiled category keeps group_id null");
  fresh();
  backend.answer(ok(ROWS));
  eq((await M.loadExamCategoryData()).groups.filter((g) => g.name === "Others"), [G.oth], "the real row, when it came back, and no stand-in beside it");
});

await test("an empty table is a known, empty answer — not a reason to fall back", async () => {
  fresh();
  backend.answer(ok([]));
  eq(await M.loadExamCategoryData(), { categories: [], groups: [], groupsKnown: true });
  eq(backend.calls.length, 1);
});

await test("categories with no group at all: no groups, not a lone Others — nothing is filed, so no page offers a group filter", async () => {
  fresh();
  backend.answer(ok([row("c-a", "Alpha", null), row("c-b", "Beta", null)]));
  eq((await M.loadExamCategoryData()).groups, []);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] The fallback: a database without the migration");

const FLAT_ROWS = [{ id: "c1", name: "JEE Main" }, { id: 7, name: "Custom" }, { id: "x", name: 5 }, null];
const FLAT_RESULT = {
  categories: [{ id: "c1", name: "JEE Main", group_id: null }, { id: "7", name: "Custom", group_id: null }],
  groups: [],
  groupsKnown: false,
};

for (const [why, grouped] of [
  ["the column is missing (42703)", fail({ code: "42703", message: "column exam_categories.group_id does not exist" })],
  ["PostgREST's cache has not seen the FK yet (PGRST200)", fail({ code: "PGRST200", message: "Could not find a relationship between 'exam_categories' and 'exam_groups' in the schema cache" })],
  ["the answer is not a list", ok(null)],
]) {
  await test(`${why}: the flat list, groupsKnown = false`, async () => {
    fresh();
    backend.answer(grouped, ok(FLAT_ROWS));
    eq(await M.loadExamCategoryData(), FLAT_RESULT);
    eq(backend.calls, [{ table: "exam_categories", columns: EMBED }, { table: "exam_categories", columns: FLAT }], "the embedded read, then the flat one");
  });
}

await test("the fallback answer is cached like any other: the page does not retry the embed on every mount", async () => {
  fresh();
  backend.answer(fail({ code: "42703", message: "no column" }), ok(FLAT_ROWS));
  const first = M.loadExamCategoryData();
  await first;
  assert(M.loadExamCategoryData() === first, "a second caller re-fetched");
  eq(backend.calls.length, 2);
});

for (const [why, blip] of [
  ["a network drop", fail({ message: "TypeError: Failed to fetch", details: "", hint: "", code: "" })],
  ["a statement timeout (57014)", fail({ code: "57014", message: "canceling statement due to statement timeout" })],
  ["an answer that is not a list", ok(null)],
]) {
  await test(`${why} on a migrated database: the flat list for this caller, kept for no one — the next call asks for the groups again`, async () => {
    fresh();
    backend.answer(blip, ok(FLAT_ROWS));
    eq(await M.loadExamCategoryData(), FLAT_RESULT, "the caller still gets a list");
    eq(M.peekExamCategoryData(), null, "a forced fallback is handed out as the cached answer");
    backend.answer(ok(ROWS));
    const next = await M.loadExamCategoryData();
    eq(next.groupsKnown, true, "one blip switched the groups off for the memo's two minutes");
    eq(backend.calls.map((c) => c.columns), [EMBED, FLAT, EMBED], "the embed is asked again at once, not skipped");
  });
}

await test("a missing migration is the answer for the page load: past the window only the flat list is read again, until invalidate", async () => {
  fresh();
  backend.answer(fail({ code: "PGRST200", message: "Could not find a relationship between 'exam_categories' and 'exam_groups' in the schema cache" }), ok(FLAT_ROWS));
  eq(await M.loadExamCategoryData(), FLAT_RESULT);
  clock += 2 * 60_000;
  backend.answer(ok(FLAT_ROWS));
  eq(await M.loadExamCategoryData(), FLAT_RESULT);
  eq(backend.calls.map((c) => c.columns), [EMBED, FLAT, FLAT], "the embed was asked again inside one page load: two reads per window");
  M.invalidateExamCategoryData(); // the console wrote something — after a paste, perhaps
  backend.answer(ok(ROWS));
  eq((await M.loadExamCategoryData()).groupsKnown, true, "invalidate asks for the groups again");
  eq(backend.calls.at(-1).columns, EMBED);
});

await test("both reads fail: it throws the flat read's error — and caches nothing, so the next call tries again", async () => {
  fresh();
  const flatError = { code: "42P01", message: 'relation "public.exam_categories" does not exist' };
  backend.answer(fail({ message: "embed failed" }), fail(flatError));
  let caught;
  try {
    await M.loadExamCategoryData();
  } catch (e) {
    caught = e;
  }
  assert(caught === flatError, `expected the flat read's own error object, got ${JSON.stringify(caught)}`);
  backend.answer(ok(ROWS));
  const next = await M.loadExamCategoryData();
  eq([backend.calls.length, next.groupsKnown], [3, true], "the failure was cached — the page would stay empty for two minutes");
});

await test("a request that rejects outright is not cached either", async () => {
  fresh();
  const boom = new Error("socket hang up");
  backend.answer(() => Promise.reject(boom));
  let caught;
  try {
    await M.loadExamCategoryData();
  } catch (e) {
    caught = e;
  }
  assert(caught === boom, `expected the transport's error, got ${caught}`);
  backend.answer(ok(ROWS));
  eq((await M.loadExamCategoryData()).groupsKnown, true);
  eq(backend.calls.length, 2);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] The two-minute cache");

await test("callers within two minutes share one promise and one request; at two minutes the next call fetches", async () => {
  fresh();
  backend.answer(ok(ROWS));
  const first = M.loadExamCategoryData();
  assert(M.loadExamCategoryData() === first, "a second caller got a different promise");
  await first;
  clock += 2 * 60_000 - 1;
  assert(M.loadExamCategoryData() === first, "the cache expired early");
  eq(backend.calls.length, 1);
  clock += 1;
  backend.answer(ok(ROWS));
  const later = M.loadExamCategoryData();
  assert(later !== first, "the cache outlived two minutes");
  await later;
  eq(backend.calls.length, 2);
});

await test("callers that arrive while the read is in flight wait for that same read", async () => {
  fresh();
  let land;
  backend.answer(() => new Promise((r) => (land = r)));
  const a = M.loadExamCategoryData();
  const b = M.loadExamCategoryData();
  assert(a === b, "two requests for one page load");
  eq(backend.calls.length, 1);
  land(ok(ROWS));
  eq((await b).categories.length, ROWS.length);
});

await test("invalidateExamCategoryData: the next call fetches, and sees the change", async () => {
  fresh();
  backend.answer(ok(ROWS));
  const before = await M.loadExamCategoryData();
  M.invalidateExamCategoryData();
  backend.answer(ok([...ROWS, row("c-new", "CLAT", G.law)]));
  const after = await M.loadExamCategoryData();
  eq([backend.calls.length, before.categories.length, after.categories.length], [2, ROWS.length, ROWS.length + 1]);
  eq(after.groups.map((g) => g.id), ["g-eng", "g-bank", "g-law", "g-oth"]);
});

await test("a read that fails after a newer one replaced it does not throw the newer one away", async () => {
  fresh();
  let failOld;
  backend.answer(() => new Promise((r) => (failOld = r))); // the old read's embed, held
  const old = M.loadExamCategoryData();
  M.invalidateExamCategoryData(); //                          the console wrote something
  backend.answer(ok(ROWS)); //                                the new read
  const newer = M.loadExamCategoryData();
  assert(newer !== old, "invalidate did not start a new read");
  await newer;
  backend.answer(fail({ message: "flat down" })); //          the old read's flat fallback
  failOld(fail({ message: "embed down" }));
  await old.catch(() => {});
  assert(M.loadExamCategoryData() === newer, "the old read's failure cleared the newer cache entry");
  eq(backend.calls.length, 3, "old embed, new embed, old flat — and nothing after");
});

await test("peekExamCategoryData: nothing before the read lands, then that very answer without a request; nothing once expired, invalidated or failed", async () => {
  fresh();
  let land;
  backend.answer(() => new Promise((r) => (land = r)));
  const pending = M.loadExamCategoryData();
  eq(M.peekExamCategoryData(), null, "an answer before the read landed");
  land(ok(ROWS));
  const data = await pending;
  assert(M.peekExamCategoryData() === data, "not the landed answer itself");
  eq(backend.calls.length, 1, "peeking made a request");
  clock += 2 * 60_000;
  eq(M.peekExamCategoryData(), null, "an answer past its two minutes");

  fresh();
  backend.answer(ok(ROWS));
  await M.loadExamCategoryData();
  M.invalidateExamCategoryData();
  eq(M.peekExamCategoryData(), null, "an answer the console invalidated");

  fresh();
  backend.answer(fail({ message: "down" }), fail({ message: "down" }));
  await M.loadExamCategoryData().catch(() => {});
  eq(M.peekExamCategoryData(), null, "an answer from a read that failed");
});

await test("fetchExamCategoryData is the uncached read: every call is a request", async () => {
  fresh();
  backend.answer(ok(ROWS), ok(ROWS));
  await M.fetchExamCategoryData();
  await M.fetchExamCategoryData();
  eq(backend.calls.length, 2);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] useExamCategories, rendered (real React 18, jsdom)");

let JSDOM = null;
try {
  ({ JSDOM } = require("jsdom"));
} catch (e) {
  console.log(`  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping the hook (it needs jsdom; everything above ran)`);
}

if (JSDOM) {
  // DOM globals before React DOM is evaluated — the harness admin-topics-panel.test.mjs uses.
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
  const { window } = dom;
  for (const key of Object.getOwnPropertyNames(window)) {
    if (key in globalThis) continue;
    try {
      globalThis[key] = window[key];
    } catch {}
  }
  const forced = { window, document: window.document, navigator: window.navigator };
  for (const k of ["Event", "CustomEvent", "EventTarget", "Node", "Element", "HTMLElement", "Text", "Document", "DocumentFragment", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    if (window[k] !== undefined) forced[k] = window[k];
  }
  for (const [k, v] of Object.entries(forced)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });

  const H = await load(`
    import * as React from "react";
    import { flushSync } from "react-dom";
    import { createRoot } from "react-dom/client";
    import { useExamCategories, orderExamCategories } from "@/hooks/use-exam-categories";
    import { invalidateExamCategoryData, loadExamCategoryData } from "@/lib/examCategoryData";
    import { EXAM_CATEGORIES } from "@/lib/constants";
    export { React, flushSync, createRoot, useExamCategories, orderExamCategories, invalidateExamCategoryData, loadExamCategoryData, EXAM_CATEGORIES };
  `);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(condition, what, timeout = 3000) {
    const until = realNow() + timeout;
    while (realNow() < until) {
      if (condition()) return;
      await sleep(5);
    }
    throw new Error(`timed out waiting for: ${what}`);
  }
  const mounted = [];
  /** Mount `count` components that each call the hook; every render's result is kept. */
  function renderHook(count = 1) {
    const renders = [];
    function Probe({ slot }) {
      renders.push({ slot, ...H.useExamCategories() });
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = H.createRoot(container);
    H.flushSync(() =>
      root.render(H.React.createElement(H.React.Fragment, null, ...Array.from({ length: count }, (_, i) => H.React.createElement(Probe, { slot: i, key: i }))))
    );
    mounted.push(() => {
      root.unmount();
      container.remove();
    });
    const latest = (slot = 0) => [...renders].reverse().find((r) => r.slot === slot);
    return { renders, latest, settled: () => waitFor(() => latest() && !latest().loading, "the hook to finish loading") };
  }
  const hookFresh = () => {
    H.invalidateExamCategoryData();
    backend.reset();
  };
  const HOOK_ROWS = [
    row("c-jee", "JEE Main", G.eng),
    row("c-zeta", "zeta custom", G.law),
    row("c-oth", "Others", G.oth),
    row("c-gate", "GATE", G.eng),
    row("c-sbi", "SBI SO", G.bank),
    row("c-alpha", "Alpha Custom", null),
  ];

  await test("before the read lands: loading, the bundled list, no groups", async () => {
    hookFresh();
    let land;
    backend.answer(() => new Promise((r) => (land = r)));
    const r = renderHook();
    const first = r.renders[0];
    eq([first.loading, first.groupsKnown, first.groups.length, first.categoryRows.length], [true, false, 0, 0]);
    eq(first.categories, H.EXAM_CATEGORIES, "pickers are never empty, even before the read");
    eq(first.groupOf("JEE Main"), null, "no group is guessed before the groups are known");
    land(ok(HOOK_ROWS));
    await r.settled();
  });

  await test("with groups: curated names first, custom ones A–Z, Others last; groupOf takes any spelling", async () => {
    hookFresh();
    backend.answer(ok(HOOK_ROWS));
    const r = renderHook();
    await r.settled();
    const v = r.latest();
    eq(v.categories, ["JEE Main", "GATE", "SBI SO", "Alpha Custom", "zeta custom", "Others"]);
    eq([v.groupsKnown, v.groups.map((g) => g.name)], [true, ["Engineering", "Banking & Insurance", "Law", "Others"]]);
    eq(v.categoryRows.length, HOOK_ROWS.length);
    eq(v.groupIndex.size, HOOK_ROWS.length);
    const of = (c) => v.groupOf(c)?.name ?? null;
    eq([of("  gate "), of("jee-main"), of("ZETA CUSTOM"), of("SBI SO")], ["Engineering", "Engineering", "Law", "Banking & Insurance"]);
    eq([of("Alpha Custom"), of("Never Seen"), of(null), of("")], ["Others", "Others", "Others", "Others"], "unfiled and unknown categories are Others");
  });

  await test("no category filed under Others: groupOf still answers Others for an unknown or unfiled category, as the library does", async () => {
    // homeExamContext promises a home tab and the shelf it links to agree; the
    // library files an unknown category under Others, so the hook must too.
    hookFresh();
    backend.answer(ok([row("c-jee", "JEE Main", G.eng), row("c-alpha", "Alpha Custom", null)]));
    const r = renderHook();
    await r.settled();
    const v = r.latest();
    eq(v.groups.map((g) => g.id), ["g-eng", "__others__"]);
    const of = (c) => v.groupOf(c)?.id ?? null;
    eq([of("JEE Main"), of("Never Seen"), of("Alpha Custom"), of(null)], ["g-eng", "__others__", "__others__", "__others__"]);
  });

  await test("without the migration: the flat names, no groups, and groupOf answers null rather than guessing", async () => {
    hookFresh();
    backend.answer(fail({ code: "42703", message: "no column" }), ok([{ id: "c1", name: "JEE Main" }, { id: "c2", name: "Custom One" }]));
    const r = renderHook();
    await r.settled();
    const v = r.latest();
    eq([v.categories, v.groupsKnown, v.groups.length], [["JEE Main", "Custom One"], false, 0]);
    eq([v.groupOf("JEE Main"), v.groupOf("Custom One")], [null, null]);
  });

  await test("nothing readable, or an empty table: the bundled list, never an empty picker", async () => {
    hookFresh();
    backend.answer(fail({ message: "down" }), fail({ message: "down" }));
    const broken = renderHook();
    await broken.settled();
    eq([broken.latest().categories, broken.latest().categoryRows.length, broken.latest().groupsKnown], [H.EXAM_CATEGORIES, 0, false]);
    hookFresh();
    backend.answer(ok([]));
    const empty = renderHook();
    await empty.settled();
    eq(empty.latest().categories, H.EXAM_CATEGORIES);
  });

  await test("a memo another page already filled: the first render has the groups — no loading frame, no bundled list, no request", async () => {
    hookFresh();
    backend.answer(ok(HOOK_ROWS));
    await H.loadExamCategoryData(); // the home page, earlier in the visit
    const r = renderHook();
    const first = r.renders[0];
    eq([first.loading, first.groupsKnown, first.groups.map((g) => g.name)], [false, true, ["Engineering", "Banking & Insurance", "Law", "Others"]]);
    eq(first.groupOf("jee-main")?.name, "Engineering", "groupOf works from the first render");
    await sleep(30);
    eq(backend.calls.length, 1, "the mount read again");
    eq(r.renders.length, 1, "the mount rendered again for an answer it already had");
  });

  await test("two pickers on one page share one request", async () => {
    hookFresh();
    backend.answer(ok(HOOK_ROWS));
    const r = renderHook(2);
    await waitFor(() => r.latest(0) && !r.latest(0).loading && r.latest(1) && !r.latest(1).loading, "both pickers to load");
    eq(backend.calls.length, 1);
    eq(r.latest(0).categories, r.latest(1).categories);
  });

  await test("orderExamCategories: curated order, then A–Z, 'Others' last in any case, duplicates and blanks gone", async () => {
    eq(H.orderExamCategories(["others", "Zed", "GATE", "", "JEE Main", "Alpha", "GATE"]), ["JEE Main", "GATE", "Alpha", "Zed", "others"]);
  });

  for (const unmount of mounted) unmount();
}

// ─── Results ────────────────────────────────────────────────────────────────
Date.now = realNow;
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
