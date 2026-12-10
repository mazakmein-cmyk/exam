/**
 * CUSTOM TESTS — THE PURE RULES OF THE BUILDER AND THE RUNNER
 *
 * Run with: node src/__tests__/custom-tests-logic.test.mjs
 *
 * Every rule of docs/custom-tests-ux.md section 4 that needs no screen, driven
 * through the real modules in src/lib/customTests (format, tree, draft, setup,
 * names, quick, runnerState, gate), each case with the spec's own numbers:
 * today's bank, SSC MTS — Maths 138, Reasoning 137, GA 168, English 169, 18
 * untagged, 630 in all.
 *
 *   [1] format         en-IN numbers, the clock, pace words, dates
 *   [2] tree           merge across categories, tri-state, minimal cover,
 *                      "all four ticked is 630 not 612", "48 of 137", search
 *   [3] scope          pins and removals in and out of the picks, can be drawn
 *   [4] number, time   bounds, chips, clamp messages, pins raising N,
 *                      suggested minutes, 12 minutes reachable
 *   [5] sections       when offered, the 8 cap, share-out and remainders,
 *                      untagged leaving, per-section minutes scaled down
 *   [6] invalidation   names and counts kept by key, rebuilt, switched off,
 *                      "Only 31 questions now"
 *   [7] thin and zero  widenings with their yields, the zero notice
 *   [8] words          every receipt line of the 4.12 table, auto names, share
 *   [9] shortcuts      Quick 10, one subject, same recipe, the mistakes card
 *  [10] the draft      reducer, create input and token, a fake day change
 *  [11] the runner     statuses, the save queue, the clock offset, sections,
 *                      practice phases, resume from the phone
 *  [12] the gate       absent / off / on and default limits
 *  [13] found in review
 *  [14] sections shaped by hand (UX 11, one verb: Move): the owner's four
 *                      examples by Move / Add / Remove / Move section down to
 *                      the node ids sent, THE INVARIANT (every picked topic in
 *                      exactly one section) after every operation and every
 *                      change of picks, lines and their parts, no-topic
 *                      questions, every sentence of 11.3–11.5, the 8 limit,
 *                      counts and clocks, old drafts, "New questions"
 *  [15] found in the hostile review: two exams' merged rows, the test's size kept by
 *                      every operation, the admin's limits on questions and clocks,
 *                      a section with every question left out
 *
 * CT_MUTATE (for proving the checks bite): a JSON list of
 * {"file": "sections.ts", "find": "...", "replace": "..."} rewrites applied in
 * memory to the bundled source; each "find" must be there.
 *
 * The modules are bundled in memory by esbuild (nothing is written to disk,
 * so parallel runs cannot collide); the Supabase client is stubbed for gate.ts.
 * Skips with exit 0 when esbuild is missing.
 */

import assert from "node:assert/strict";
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

// ─── Load the real modules ──────────────────────────────────────────────────
globalThis.__ctSetting = null;
// __ctSettingError: the read answers with this error; __ctSettingThrow: the request itself throws.
globalThis.__ctSettingError = null;
globalThis.__ctSettingThrow = false;
const SUPABASE_STUB = `export const supabase = {
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => {
    if (globalThis.__ctSettingThrow) throw new TypeError("Failed to fetch");
    if (globalThis.__ctSettingError) return { data: null, error: globalThis.__ctSettingError };
    return { data: globalThis.__ctSetting, error: null };
  } }) }) }),
  rpc: async () => ({ data: null, error: { message: "not stubbed" } }),
};`;

const entry = `
export * from "@/lib/customTests/format";
export * from "@/lib/customTests/tree";
export * from "@/lib/customTests/draft";
export * from "@/lib/customTests/setup";
export * from "@/lib/customTests/sections";
export * from "@/lib/customTests/names";
export * from "@/lib/customTests/quick";
export * from "@/lib/customTests/runnerState";
export * from "@/lib/customTests/gate";
export { __resetAppSettingsCache } from "@/lib/appSettings";
`;
const bundled = await build({
  stdin: { contents: entry, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  alias: { "@": resolve(ROOT, "src") },
  logLevel: "error",
  plugins: [
    {
      name: "mutate",
      setup(b) {
        const mutations = process.env.CT_MUTATE ? JSON.parse(process.env.CT_MUTATE) : [];
        if (!mutations.length) return;
        b.onLoad({ filter: /src[\\/]lib[\\/]customTests[\\/].*\.ts$/ }, async (args) => {
          const fs = await import("node:fs");
          let text = fs.readFileSync(args.path, "utf8");
          for (const m of mutations) {
            if (!args.path.replace(/\\/g, "/").endsWith(`/${m.file}`)) continue;
            if (!text.includes(m.find)) throw new Error(`CT_MUTATE: "${m.find}" is not in ${m.file}`);
            text = text.split(m.find).join(m.replace);
          }
          return { contents: text, loader: "ts" };
        });
      },
    },
    {
      name: "supabase-client-stub",
      setup(b) {
        b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, (args) => ({ path: args.path, namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: SUPABASE_STUB, loader: "js" }));
      },
    },
  ],
});
const code = bundled.outputFiles[0].text;
assert(!/createClient\(/.test(code), "the real Supabase client was bundled — the stub did not take");
const M = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

// ─── Fixtures: today's bank ─────────────────────────────────────────────────
const N = (id, parent, level, name, key, n, category = "ssc-mts") => ({ id, parent, level, name, key, category, n });
const MTS_NODES = [
  N("m-sub", null, 2, "Numerical and Mathematical Ability", "maths", 138),
  N("m-ar", "m-sub", 3, "Arithmetic", "arithmetic", 138),
  N("m-pct", "m-ar", 4, "Percentage", "percentage", 40),
  N("m-ratio", "m-ar", 4, "Ratio", "ratio", 30),
  N("m-profit", "m-ar", 4, "Profit and Loss", "profit loss", 68),
  N("r-sub", null, 2, "Reasoning Ability and Problem Solving", "reasoning", 137),
  N("r-verbal", "r-sub", 3, "Verbal Reasoning", "verbal", 74),
  N("r-analogy", "r-verbal", 4, "Analogy", "analogy", 14),
  N("r-class", "r-verbal", 4, "Classification", "classification", 12),
  N("r-coding", "r-verbal", 4, "Coding-Decoding", "coding decoding", 16),
  N("r-series", "r-verbal", 4, "Series", "series", 18),
  N("r-blood", "r-verbal", 4, "Blood Relations", "blood relation", 14),
  N("r-nonverbal", "r-sub", 3, "Non-verbal Reasoning", "nonverbal", 31),
  N("r-mirror", "r-nonverbal", 4, "Mirror Images", "image mirror", 4),
  N("r-fold", "r-nonverbal", 4, "Paper Folding", "fold paper", 27),
  N("r-logic", "r-sub", 3, "Logical Reasoning", "logical", 32),
  N("r-stmt", "r-logic", 4, "Statement and Conclusion", "conclusion statement", 32),
  N("g-sub", null, 2, "General Awareness", "awareness general", 168),
  N("g-static", "g-sub", 3, "Static GK", "gk static", 168),
  N("g-hist", "g-static", 4, "History", "history", 100),
  N("g-pol", "g-static", 4, "Polity", "polity", 68),
  N("e-sub", null, 2, "English Language and Comprehension", "english", 169),
  N("e-gram", "e-sub", 3, "Grammar", "grammar", 169),
  N("e-err", "e-gram", 4, "Error Spotting", "error spot", 100),
  N("e-fill", "e-gram", 4, "Fill in the Blanks", "blank fill", 69),
];
const FACETS = {
  paper_types: [{ v: "pyq", n: 630 }],
  years: [{ v: 2024, n: 90 }, { v: null, n: 540 }],
  answer_types: [{ v: "single", n: 630 }],
  papers: [{ id: "p-2024", name: "SSC MTS 2024 Shift 1", year: 2024, type: "pyq", n: 90 }],
  history: { unseen: 412, wrong: 23 },
};
const MTS_TREE = { ok: true, total: 630, untagged: 18, nodes: MTS_NODES, facets: FACETS };
const LIMITS = { max_questions: 100, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 };
const cat = (key, name, questions, spq) => ({
  key, name, questions, papers: 7, languages: [{ code: "en", questions, papers: 7 }], seconds_per_question: spq,
});
const BANK = {
  ok: true, enabled: true, sharing: true, role: "student", limits: LIMITS, today: { created: 2, left: 18 },
  groups: [
    { id: "g-ssc", name: "SSC", slug: "ssc", sort_order: 1, categories: [cat("ssc-mts", "SSC MTS", 630, 60), cat("ssc-cgl", "SSC CGL", 31, 36)] },
    { id: "g-bank", name: "Banking", slug: "banking", sort_order: 2, categories: [cat("sbi-po", "SBI PO", 200, null)] },
  ],
};
const BANK_NO_PACE = { ...BANK, groups: [{ ...BANK.groups[0], categories: [cat("ssc-mts", "SSC MTS", 630, null)] }] };

const INDEX = M.buildTreeIndex(MTS_TREE);
const ctx = (over = {}) => ({ index: INDEX, bank: BANK, ready: true, ...over });
const draftOf = (patch = {}) => ({ ...M.newDraft("tok-1", { categories: ["ssc-mts"], language: "en" }), ...patch });
/** Tick rows in order, as the student would. */
function tick(mkeys, start = { nodes: [], nodeInfo: {} }, index = INDEX) {
  return mkeys.reduce((sel, mkey) => M.toggleRow(index, mkey, sel.nodes, sel.nodeInfo), start);
}
const withTicks = (mkeys, patch = {}) => {
  const sel = tick(mkeys);
  return draftOf({ nodes: sel.nodes, nodeInfo: sel.nodeInfo, ...patch });
};
const ref = (id, node_id, extra = {}) => ({ id, node_id, type: "pyq", year: null, exam_id: "p-1", answer_type: "single", ...extra });

const MATHS = "maths", REASONING = "reasoning", GA = "awareness general", ENGLISH = "english";
const VERBAL = "reasoning/verbal", NONVERBAL = "reasoning/nonverbal";

console.log("\nCUSTOM TESTS — THE PURE RULES\n");

// ─── [1] format ─────────────────────────────────────────────────────────────
console.log("[1] format");
await test("numbers are en-IN: 12,480 and 1,00,000", () => {
  assert.equal(M.fmtInt(12480), "12,480");
  assert.equal(M.fmtInt(100000), "1,00,000");
  assert.equal(M.plural(1, "question", "questions"), "1 question");
  assert.equal(M.plural(630, "question", "questions"), "630 questions");
});
await test("the clock is the simulator's m:ss (21:40, 125:00)", () => {
  assert.equal(M.fmtClock(1300), "21:40");
  assert.equal(M.fmtClock(7500), "125:00");
  assert.equal(M.fmtClock(-5), "0:00");
});
await test("pace words: 60 → 1 min, 36 → 36 s, 90 → 1½ min; about 52 s a question", () => {
  assert.equal(M.fmtPace(60), "1 min");
  assert.equal(M.fmtPace(36), "36 s");
  assert.equal(M.fmtPace(90), "1½ min");
  assert.equal(M.fmtAboutPerQuestion(1300, 25), "about 52 s a question");
});
await test("dates as the UX writes them: Tue 2 Dec, 4 Dec, Today", () => {
  assert.equal(M.fmtWeekdayDate(new Date(2025, 11, 2, 10)), "Tue 2 Dec");
  assert.equal(M.fmtDayMonth(new Date(2026, 11, 4, 10)), "4 Dec");
  assert.equal(M.fmtWhen(new Date(2026, 11, 4, 9), new Date(2026, 11, 4, 22)), "Today");
  assert.equal(M.fmtWhen(new Date(2025, 11, 2, 9), new Date(2026, 11, 4, 22)), "Tue 2 Dec");
  assert.equal(M.fmtTaken(0), "Not taken");
  assert.equal(M.fmtTaken(1), "taken once");
  assert.equal(M.fmtTaken(2), "taken 2 times");
});

await test("a count keeps its unit on wrapping: 12 Q, 29 questions, 5 Dec, 25 min get a no-break space", () => {
  const NB = "\u00A0";
  assert.equal(M.keepTogether("SSC MTS · Maths · 12 Q"), `SSC MTS · Maths · 12${NB}Q`);
  assert.equal(M.keepTogether("English Language and Comprehension · 29 questions"), `English Language and Comprehension · 29${NB}questions`);
  assert.equal(M.keepTogether("4 wrong in SSC MTS · Maths · 12 Q (5 Dec)"), `4${NB}wrong in SSC MTS · Maths · 12${NB}Q (5${NB}Dec)`);
  assert.equal(M.keepTogether("Exam · 25 min · taken 2 times"), `Exam · 25${NB}min · taken 2${NB}times`);
  assert.equal(M.keepTogether("1,200 questions"), `1,200${NB}questions`);
  assert.equal(M.keepTogether("Paper 2 Quest"), "Paper 2 Quest", "only a whole unit word");
  assert.equal(M.displayName("SSC MTS ·  Percentage · 25 Q"), `SSC MTS${NB}· Percentage${NB}· 25${NB}Q`, "and a dot never starts a line");
  assert.equal(M.nb("SSC MTS"), `SSC${NB}MTS`);
});

// ─── [2] tree ───────────────────────────────────────────────────────────────
console.log("\n[2] tree");
await test("no ticks: the Everything row, 630 with the 18 untagged", () => {
  assert.equal(INDEX.subjects.length, 4);
  assert.equal(M.matchCount(INDEX, []), 630);
  assert.equal(M.rowState(INDEX, REASONING, []), "off");
});
await test("ticking all four subjects gives 630, not 612", () => {
  const three = tick([MATHS, REASONING, GA]);
  assert.equal(M.matchCount(INDEX, three.nodes, three.nodeInfo), 138 + 137 + 168);
  const four = M.toggleRow(INDEX, ENGLISH, three.nodes, three.nodeInfo);
  assert.deepEqual(four.nodes, []);
  assert.equal(M.matchCount(INDEX, four.nodes, four.nodeInfo), 630);
});
await test("a mixed parent shows 48 of 137 (and 48 of 74 on its chapter)", () => {
  const sel = tick([`${VERBAL}/analogy`, `${VERBAL}/coding decoding`, `${VERBAL}/series`]);
  assert.equal(M.rowState(INDEX, REASONING, sel.nodes, sel.nodeInfo), "mixed");
  assert.equal(M.rowTicked(INDEX, REASONING, sel.nodes, sel.nodeInfo), 48);
  assert.equal(INDEX.rows.get(REASONING).n, 137);
  assert.equal(M.rowState(INDEX, VERBAL, sel.nodes, sel.nodeInfo), "mixed");
  assert.equal(M.rowTicked(INDEX, VERBAL, sel.nodes, sel.nodeInfo), 48);
  assert.equal(M.rowState(INDEX, `${VERBAL}/analogy`, sel.nodes, sel.nodeInfo), "on");
  assert.equal(M.matchCount(INDEX, sel.nodes, sel.nodeInfo), 48);
});
await test("minimal cover: a fully ticked chapter is its own id; ticking its subject replaces it", () => {
  const sel = tick(["analogy", "classification", "coding decoding", "series", "blood relation"].map((k) => `${VERBAL}/${k}`));
  assert.deepEqual(sel.nodes, ["r-verbal"]);
  assert.equal(M.rowState(INDEX, VERBAL, sel.nodes, sel.nodeInfo), "on");
  const up = M.toggleRow(INDEX, REASONING, sel.nodes, sel.nodeInfo);
  assert.deepEqual(up.nodes, ["r-sub"]);
  assert.equal(up.nodeInfo["r-sub"].name, "Reasoning Ability and Problem Solving");
});
await test("unticking a topic of a ticked subject splits it into the rest", () => {
  const sel = tick([REASONING]);
  const down = M.toggleRow(INDEX, `${VERBAL}/analogy`, sel.nodes, sel.nodeInfo);
  assert.deepEqual([...down.nodes].sort(), ["r-blood", "r-class", "r-coding", "r-logic", "r-nonverbal", "r-series"]);
  assert.equal(M.matchCount(INDEX, down.nodes, down.nodeInfo), 137 - 14);
  assert.equal(M.rowState(INDEX, REASONING, down.nodes, down.nodeInfo), "mixed");
});
await test("tapping a ▣ parent ticks all of it; tapping ☑ clears it", () => {
  const sel = tick([`${VERBAL}/analogy`]);
  const all = M.toggleRow(INDEX, REASONING, sel.nodes, sel.nodeInfo);
  assert.deepEqual(all.nodes, ["r-sub"]);
  const none = M.toggleRow(INDEX, REASONING, all.nodes, all.nodeInfo);
  assert.deepEqual(none.nodes, []);
});
await test("merge of two categories: one row, both ids, counts summed, 'CGL only' tag", () => {
  const CGL = [
    N("c-r", null, 2, "Reasoning Ability and Problem Solving", "reasoning", 11, "ssc-cgl"),
    N("c-verbal", "c-r", 3, "Verbal Reasoning", "verbal", 6, "ssc-cgl"),
    N("c-analogy", "c-verbal", 4, "Analogy", "analogy", 6, "ssc-cgl"),
    N("c-logic", "c-r", 3, "Logical Reasoning", "logical", 5, "ssc-cgl"),
    N("c-syl", "c-logic", 4, "Syllogism", "syllogism", 5, "ssc-cgl"),
  ];
  const idx = M.buildTreeIndex({ ...MTS_TREE, total: 661, nodes: [...MTS_NODES, ...CGL] });
  assert.equal(idx.subjects.length, 4, "the same subject in two exams is one row");
  const analogy = idx.rows.get(`${VERBAL}/analogy`);
  assert.deepEqual(analogy.ids, ["r-analogy", "c-analogy"]);
  assert.equal(analogy.n, 20);
  assert.equal(idx.rows.get(REASONING).n, 148);
  const sel = M.toggleRow(idx, `${VERBAL}/analogy`, [], {});
  // CGL's Verbal Reasoning holds only Analogy, so its tick IS that chapter (minimal cover).
  assert.deepEqual(sel.nodes, ["r-analogy", "c-verbal"]);
  assert.equal(M.matchCount(idx, sel.nodes, sel.nodeInfo), 20);
  assert.equal(M.rowState(idx, `${VERBAL}/analogy`, sel.nodes, sel.nodeInfo), "on");
  assert.equal(M.rowState(idx, VERBAL, sel.nodes, sel.nodeInfo), "mixed");
  const syl = idx.rows.get("reasoning/logical/syllogism");
  assert.equal(M.onlyInCategory(syl, ["ssc-mts", "ssc-cgl"]), "ssc-cgl");
  assert.equal(M.onlyInCategory(analogy, ["ssc-mts", "ssc-cgl"]), null);
});
await test("search: 2+ characters, case- and accent-blind, any level, with its path", () => {
  assert.equal(M.searchTree(INDEX, "p"), null);
  const hit = M.searchTree(INDEX, "PÉRCENT");
  assert.equal(hit.count, 1);
  assert.equal(hit.hits[0].name, "Percentage");
  assert.deepEqual(hit.hits[0].path, ["Numerical and Mathematical Ability", "Arithmetic"]);
  const re = M.searchTree(INDEX, "reasoning");
  assert.deepEqual(re.hits.map((h) => h.level), [2, 3, 3, 3]);
  assert.equal(M.searchTree(INDEX, "percnt").count, 0);
  const many = M.buildTreeIndex({ ...MTS_TREE, nodes: Array.from({ length: 60 }, (_, i) => N(`s${i}`, null, 2, `Topic ${i}`, `t${i}`, 1)) });
  const capped = M.searchTree(many, "topic");
  assert.equal(capped.hits.length, 50);
  assert.equal(capped.count, 60);
});

// The seeded world's case (helpers/customTestsWorld.mjs): Verbal Reasoning holds 16 — Analogy 7,
// Series 7, and 2 under "Coding Decoding", a topic the admin has not approved, so no row shows them.
const PENDING_NODES = [
  N("p-sub", null, 2, "Reasoning Ability and Problem Solving", "reasoning", 28),
  N("p-verbal", "p-sub", 3, "Verbal Reasoning", "verbal", 16),
  N("p-analogy", "p-verbal", 4, "Analogy", "analogy", 7),
  N("p-series", "p-verbal", 4, "Series", "series", 7),
  N("p-nonverbal", "p-sub", 3, "Non Verbal Reasoning", "nonverbal", 12),
  N("p-mirror", "p-nonverbal", 4, "Mirror Images", "image mirror", 6),
  N("p-fold", "p-nonverbal", 4, "Paper Folding", "fold paper", 6),
];
const PENDING = M.buildTreeIndex({ ok: true, total: 30, untagged: 2, nodes: PENDING_NODES, facets: FACETS });
await test("hiddenN: a parent's questions that no visible child holds (Verbal Reasoning 16 = 7 + 7 + 2 pending)", () => {
  assert.equal(PENDING.rows.get(VERBAL).hiddenN, 2);
  assert.equal(PENDING.rows.get(NONVERBAL).hiddenN, 0);
  assert.equal(PENDING.rows.get(REASONING).hiddenN, 0, "16 + 12 = 28");
  assert.equal(PENDING.rows.get(`${VERBAL}/analogy`).hiddenN, 0, "a topic has no children");
  for (const row of INDEX.rows.values()) assert.equal(row.hiddenN, 0, `${row.name}: today's fixture adds up`);
  assert.equal(M.rawHiddenN(PENDING, "p-verbal"), 2);
  assert.equal(M.rawHiddenN(PENDING, "p-analogy"), 0);
});
await test("ticking every visible child of a parent with hidden questions leaves it part-ticked: 14 of 16", () => {
  const sel = tick([`${VERBAL}/analogy`, `${VERBAL}/series`], undefined, PENDING);
  assert.deepEqual([...sel.nodes].sort(), ["p-analogy", "p-series"], "the cover is the two topics, not the chapter");
  assert.equal(M.rowState(PENDING, VERBAL, sel.nodes, sel.nodeInfo), "mixed");
  assert.equal(M.rowTicked(PENDING, VERBAL, sel.nodes, sel.nodeInfo), 14);
  assert.equal(PENDING.rows.get(VERBAL).n, 16, "shown as 14 of 16");
  assert.equal(M.rowState(PENDING, REASONING, sel.nodes, sel.nodeInfo), "mixed");
  assert.equal(M.matchCount(PENDING, sel.nodes, sel.nodeInfo), 14);
  const parts = M.receiptParts(M.selectionParts(PENDING, sel.nodes, sel.nodeInfo));
  assert.deepEqual(parts, ["Verbal Reasoning (2 topics)"]);
  const chooseBar = {
    step: "choose", categoryLabel: "SSC MTS", examCount: 120, parts, drawable: 14, filters: 0, pins: 0, removed: 0, n: 14, minutes: 14,
    mode: "exam", sections: 0, today: null, maxPerDay: 20, thin: false, zero: false, counting: false, creating: false, slow: false,
  };
  assert.equal(M.testBar(chooseBar).receipt, "Verbal Reasoning (2 topics) · 14 questions");
  // Ticked itself, the chapter takes all 16; unticking a topic then splits it into what is visible.
  const whole = M.toggleRow(PENDING, VERBAL, sel.nodes, sel.nodeInfo);
  assert.deepEqual(whole.nodes, ["p-verbal"]);
  assert.equal(M.rowState(PENDING, VERBAL, whole.nodes, whole.nodeInfo), "on");
  assert.equal(M.matchCount(PENDING, whole.nodes, whole.nodeInfo), 16);
  const less = M.toggleRow(PENDING, `${VERBAL}/analogy`, whole.nodes, whole.nodeInfo);
  assert.deepEqual(less.nodes, ["p-series"]);
  assert.equal(M.matchCount(PENDING, less.nodes, less.nodeInfo), 7);
  // A chapter that holds nothing else still becomes its own id when its topics are all ticked.
  const nv = tick([`${NONVERBAL}/image mirror`, `${NONVERBAL}/fold paper`], undefined, PENDING);
  assert.deepEqual(nv.nodes, ["p-nonverbal"]);
  // Both chapters' visible topics ticked: the subject is not "everything" (the 2 hidden are not in).
  const all = tick([`${VERBAL}/analogy`, `${VERBAL}/series`, `${NONVERBAL}/image mirror`, `${NONVERBAL}/fold paper`], undefined, PENDING);
  assert.deepEqual([...all.nodes].sort(), ["p-analogy", "p-nonverbal", "p-series"]);
  assert.equal(M.matchCount(PENDING, all.nodes, all.nodeInfo), 26);
  assert.equal(M.rowState(PENDING, REASONING, all.nodes, all.nodeInfo), "mixed");
});

// ─── [3] scope ──────────────────────────────────────────────────────────────
console.log("\n[3] scope");
await test("can be drawn = match − removed in scope + pins out of scope (137 − 1 + 2)", () => {
  const draft = withTicks([REASONING], {
    removed: [ref("q-removed", "r-analogy")],
    pins: [ref("q-pin1", "m-pct"), ref("q-pin2", "g-hist")],
  });
  const d = M.deriveBuilder(draft, ctx());
  assert.equal(d.match, 137);
  assert.equal(d.removedInScope, 1);
  assert.deepEqual(d.pinsOut.map((p) => p.id), ["q-pin1", "q-pin2"]);
  assert.equal(d.drawable, 138);
});
await test("in scope reads node, paper type, year, paper and answer family; a year list leaves out yearless papers", () => {
  const draft = withTicks([REASONING], { filters: { ...M.EMPTY_FILTERS, years: [2024] } });
  assert.equal(M.refInScope(ref("a", "r-analogy", { year: 2024 }), draft.nodes, draft.filters, INDEX, draft.nodeInfo), true);
  assert.equal(M.refInScope(ref("b", "r-analogy", { year: null }), draft.nodes, draft.filters, INDEX, draft.nodeInfo), false);
  assert.equal(M.refInScope(ref("c", "m-pct", { year: 2024 }), draft.nodes, draft.filters, INDEX, draft.nodeInfo), false);
  assert.equal(M.refInScope(ref("d", null, { year: 2024 }), [], draft.filters, INDEX, {}), true, "no ticks: untagged are in");
  assert.equal(M.refInScope(ref("e", null, { year: 2024 }), draft.nodes, draft.filters, INDEX, draft.nodeInfo), false);
  // A left-out id that could not be looked up (2026-12-06): counted nowhere — counting it inside the picks
  // took it off a topic it may not be in ("No questions match" after New questions).
  assert.equal(M.refInScope({ id: "f", unknown: true }, draft.nodes, draft.filters, INDEX, draft.nodeInfo), false);
  assert.equal(M.refInScope({ id: "f", unknown: true }, [], draft.filters, INDEX, {}), false);
});
await test("a question left out from an exam unticked since leaves nothing out, and is not sent (R9: it stays in the draft)", () => {
  // MTS's tree, nothing ticked: everything in SSC MTS. A CGL question kept from before is not in it.
  const cgl = { ...ref("q-cgl", null), subject: "Reasoning Ability and Problem Solving", category: "ssc-cgl" };
  const mts = { ...ref("q-mts", null), subject: "Reasoning Ability and Problem Solving", category: "ssc-mts" };
  assert.equal(M.refInScope(cgl, [], M.EMPTY_FILTERS, INDEX, {}), false, "not in the exams ticked");
  assert.equal(M.refInScope(mts, [], M.EMPTY_FILTERS, INDEX, {}), true, "its own exam is ticked");
  const draft = draftOf({ removed: [cgl, mts] });
  const d = M.deriveBuilder(draft, ctx());
  assert.equal(d.removedInScope, 1, "only the MTS one comes off what can be drawn");
  assert.deepEqual(M.toCreateInput(draft, M.createPlan(draft, d)).removed, ["q-mts"], "the CGL one is kept on the phone, not sent");
});

// ─── [4] number and time ────────────────────────────────────────────────────
console.log("\n[4] number and time");
await test("N bounds and chips: 137 → 10/25/50/100 and no All; 48 → 10/25/All 48; thin 4 → All 4 only", () => {
  const big = M.nBounds(137, 0, LIMITS);
  assert.deepEqual(big, { min: 1, max: 100 });
  assert.deepEqual(M.countChips(big, 137, LIMITS).map((c) => c.label), ["10", "25", "50", "100"]);
  const mid = M.nBounds(48, 0, LIMITS);
  assert.deepEqual(M.countChips(mid, 48, LIMITS).map((c) => c.label), ["10", "25", "All 48"]);
  assert.deepEqual(M.countChips(M.nBounds(4, 0, LIMITS), 4, LIMITS).map((c) => c.label), ["All 4"]);
  assert.deepEqual(M.countChips(M.nBounds(25, 0, LIMITS), 25, LIMITS).map((c) => c.label), ["10", "All 25"]);
  assert.deepEqual(M.nBounds(137, 3, LIMITS), { min: 3, max: 100 });
});
await test("default N: 25 clamped, Quick 10 at 10, under 25 available all of them", () => {
  assert.equal(M.deriveBuilder(withTicks([REASONING]), ctx()).n, 25);
  assert.equal(M.deriveBuilder(withTicks([REASONING], { quick: "quick10" }), ctx()).n, 10);
  assert.equal(M.deriveBuilder(withTicks([`${NONVERBAL}/image mirror`]), ctx()).n, 4);
});
await test("each clamp message: Only 48 — set to 48 / 100 is the most / You chose to always include 3", () => {
  const c48 = { bounds: M.nBounds(48, 0, LIMITS), drawable: 48, pins: 0, limits: LIMITS };
  assert.deepEqual(M.clampCount("60", c48, 25), { value: 48, message: "Only 48 questions — set to 48." });
  const c137 = { bounds: M.nBounds(137, 0, LIMITS), drawable: 137, pins: 0, limits: LIMITS };
  assert.deepEqual(M.clampCount(130, c137, 25), { value: 100, message: "100 is the most in one test." });
  const pinned = { bounds: M.nBounds(137, 3, LIMITS), drawable: 137, pins: 3, limits: LIMITS };
  assert.deepEqual(M.clampCount("1", pinned, 25), { value: 3, message: "You chose to always include 3, so at least 3." });
  assert.deepEqual(M.clampCount("abc", c137, 25), { value: 25, message: null });
  assert.deepEqual(M.clampCount("40", c137, 25), { value: 40, message: null });
});
await test("pinning when pins = N raises N by one; at the limit it is refused", () => {
  assert.deepEqual(M.pinOutcome(2, 25, LIMITS), { ok: true, raiseTo: null, message: null });
  assert.deepEqual(M.pinOutcome(25, 25, LIMITS), { ok: true, raiseTo: 26, message: "Your test is now 26 questions, to fit every question you always include." });
  assert.deepEqual(M.pinOutcome(100, 100, LIMITS), { ok: false, message: "Your test is full at 100 questions. Tap Always included on another question to make room." });
  const draft = M.draftReducer(draftOf({ n: 1, nTouched: true, pins: [ref("p1", "m-pct")] }), { type: "pin", ref: ref("p2", "m-pct"), raiseN: 2 });
  assert.equal(draft.n, 2);
  assert.equal(draft.pins.length, 2);
});
await test("suggested minutes: 25 Q → 25 min, 4 Q → 4 min, with no pace 1 min a question", () => {
  assert.equal(M.suggestedMinutes(25, 60, 300), 25);
  assert.equal(M.suggestedMinutes(4, 60, 300), 4);
  assert.equal(M.suggestedMinutes(25, null, 300), 25);
  assert.equal(M.suggestedMinutes(25, 36, 300), 15);
  assert.equal(M.suggestedMinutes(100, 600, 300), 300);
  const d = M.deriveBuilder(withTicks([REASONING]), ctx());
  assert.equal(d.minutes, 25);
  assert.equal(d.timeReason, "About 1 min a question, the pace of the real SSC MTS.");
  const none = M.deriveBuilder(withTicks([REASONING]), ctx({ bank: BANK_NO_PACE }));
  assert.equal(none.timeReason, "About 1 min a question.");
  assert.equal(M.timeReason({ seconds: 36, category: "SSC CGL" }), "About 36 s a question, the pace of the real SSC CGL.");
  assert.deepEqual(M.paceFor(BANK, ["ssc-mts", "ssc-cgl"]), { seconds: 60, category: "SSC MTS" }, "the slowest pace wins");
});
await test("12 minutes is reachable: Set my own, type 12; the hint after N changes", () => {
  assert.deepEqual(M.clampMinutes("12", 300, 25), { value: 12, message: null });
  assert.deepEqual(M.clampMinutes("400", 300, 25), { value: 300, message: "300 min is the most." });
  const own = withTicks([REASONING], { time: { kind: "own", minutes: 12, forN: 25 } });
  const d = M.deriveBuilder(own, ctx());
  assert.equal(d.minutes, 12);
  assert.equal(d.ownHint, null);
  const grown = M.deriveBuilder({ ...own, n: 50, nTouched: true }, ctx());
  assert.deepEqual(grown.ownHint, { text: "At 50 questions the suggested time is 50 min.", action: "Use 50 min", minutes: 50 });
  assert.equal(M.deriveBuilder({ ...own, time: { kind: "none", minutes: 12 } }, ctx()).minutes, null);
});

// ─── [5] sections ───────────────────────────────────────────────────────────
console.log("\n[5] sections");
// Section 11 changed this case's truth (2026-12-05): a third division, by topic, and the switch is offered whenever
// the picks hold two or more topics; under it, the one helper line of section 11.2 (rewritten the same day).
await test("offered by subject for 2+ subjects, by chapter in one subject, by topic in one chapter, else the reason", () => {
  assert.equal(M.sectionsOffer(withTicks([MATHS, REASONING]), INDEX).split, "subject");
  assert.equal(M.sectionsOffer(withTicks([MATHS, REASONING]), INDEX).label, "Each section has its own questions. Tap Move to put a topic in another section.");
  assert.equal(M.sectionsOffer(draftOf(), INDEX).groups.length, 4, "everything = every subject");
  const byChapter = M.sectionsOffer(withTicks([`${VERBAL}/analogy`, `${NONVERBAL}/image mirror`]), INDEX);
  assert.equal(byChapter.split, "chapter");
  assert.equal(byChapter.label, "Each section has its own questions. Tap Move to put a topic in another section.");
  const byTopic = M.sectionsOffer(withTicks([`${VERBAL}/analogy`, `${VERBAL}/series`]), INDEX);
  assert.equal(byTopic.split, "topic");
  assert.equal(byTopic.label, "Each section has its own questions. Tap Move to put a topic in another section.");
  assert.deepEqual(byTopic.groups.map((g) => [g.name, g.nodes, g.n]), [["Analogy", ["r-analogy"], 14], ["Series", ["r-series"], 18]]);
  const one = M.sectionsOffer(withTicks([`${VERBAL}/analogy`]), INDEX);
  assert.equal(one.enabled, false);
  assert.equal(one.reason, "Pick two or more topics to split into sections.");
});
// Section 11 changed this case's truth: more than 8 natural sections is no longer refused.
await test("more than 8 natural groups: two sections of the student's own, shared in order as evenly as can be", () => {
  const sizes = [10, 10, 10, 10, 10, 10, 10, 40, 20];
  const nine = M.buildTreeIndex({ ...MTS_TREE, total: 130, untagged: 0, nodes: sizes.map((n, i) => N(`s${i}`, null, 2, `Subject ${i}`, `k${i}`, n)) });
  const offer = M.sectionsOffer(draftOf(), nine);
  assert.equal(offer.enabled, true);
  assert.equal(offer.over, true);
  const built = M.buildSections(draftOf({ n: 40 }), ctx({ index: nine }), 40);
  assert.equal(built.own, true, "the student's own from the start");
  // 60 | 70 (cut after six) and 70 | 60 (after seven) are equally even; the earliest cut wins. 80 | 50 is worse.
  assert.deepEqual(built.list.map((s) => [s.key, s.nodes, s.count]), [
    ["own-1", ["s0", "s1", "s2", "s3", "s4", "s5"], 20],
    ["own-2", ["s6", "s7", "s8"], 20],
  ]);
  assert.deepEqual(built.list.map((s) => s.name), ["Subject 0 + 5 more", "Subject 6 + 2 more"]);
  assert.deepEqual(M.halvesOf([{ n: 5 }, { n: 5 }, { n: 30 }, { n: 5 }]).map((h) => h.length), [2, 2], "10 | 35 beats 5 | 40 and 40 | 5: the evenest cut in order");
  const on = M.draftReducer(draftOf(), { type: "setSections", sections: built });
  const d = M.deriveBuilder(on, ctx({ index: nine }));
  assert.equal(d.sectionsEditor.own, true);
  assert.equal(d.sectionsEditor.startAgain, null, "no app division of 8 or fewer to start again with");
});
await test("share-out: even, capped at what each holds, remainders to the earliest with room", () => {
  assert.deepEqual(M.shareOut(25, [138, 137, 168, 169]), [7, 6, 6, 6]);
  assert.deepEqual(M.shareOut(40, [138, 48]), [20, 20]);
  assert.deepEqual(M.shareOut(40, [100, 12]), [28, 12]);
  assert.deepEqual(M.shareOut(10, [3, 3, 3]), [3, 3, 3], "never more than there is");
  assert.deepEqual(M.shareOut(10, [50, 50], [6, 1]), [6, 4], "a section's pins are its minimum");
});
await test("sections on: N shared, names from the tree, Maths + Reasoning 3 topics at N = 40", () => {
  const draft = withTicks([MATHS, `${VERBAL}/analogy`, `${VERBAL}/coding decoding`, `${VERBAL}/series`], { n: 40, nTouched: true });
  const on = M.draftReducer(draft, { type: "setSections", sections: M.buildSections(draft, ctx(), 40) });
  const d = M.deriveBuilder(on, ctx());
  assert.deepEqual(d.sections.map((s) => [s.name, s.count, s.available]), [
    ["Numerical and Mathematical Ability", 20, 138],
    ["Reasoning Ability and Problem Solving", 20, 48],
  ]);
  assert.equal(d.n, 40);
  assert.equal(d.minutes, 40);
  const plan = M.createPlan(on, d);
  assert.deepEqual(plan.timing, { kind: "total", seconds: 2400 });
  assert.deepEqual(plan.sections.map((s) => [s.count, s.seconds, s.nodes.length]), [[20, null, 1], [20, null, 3]]);
});
await test("untagged leave a sectioned test: can be drawn drops by 18, and says so", () => {
  const draft = draftOf({ n: 25 });
  const on = M.draftReducer(draft, { type: "setSections", sections: M.buildSections(draft, ctx(), 25) });
  const d = M.deriveBuilder(on, ctx());
  assert.equal(M.deriveBuilder(draft, ctx()).drawable, 630);
  assert.equal(d.drawable, 612);
  assert.equal(d.untaggedNote, "18 questions with no topic can't go into a section, so they're left out.");
  assert.deepEqual(d.sections.map((s) => s.count), [7, 6, 6, 6]);
  // One untagged question is "it", not "they".
  const one = ctx({ index: M.buildTreeIndex({ ...MTS_TREE, total: 613, untagged: 1 }) });
  const onOne = M.draftReducer(draft, { type: "setSections", sections: M.buildSections(draft, one, 25) });
  assert.equal(M.deriveBuilder(onOne, one).untaggedNote, "1 question with no topic can't go into a section, so it's left out.");
});
await test("each section's clock follows its count; over max_minutes the untouched ones scale down", () => {
  assert.deepEqual(M.sectionMinutes([{ count: 20, minutes: 1, minutesTouched: false }, { count: 20, minutes: 1, minutesTouched: false }], 60, 300).minutes, [20, 20]);
  const scaled = M.sectionMinutes(
    [{ count: 100, minutes: 0, minutesTouched: false }, { count: 100, minutes: 0, minutesTouched: false }, { count: 10, minutes: 100, minutesTouched: true }],
    120,
    300,
  );
  assert.deepEqual(scaled.minutes, [100, 100, 100]);
  assert.equal(scaled.minutes.reduce((a, b) => a + b), 300);
  const tiny = M.sectionMinutes([{ count: 1, minutes: 0, minutesTouched: false }, { count: 1, minutes: 299, minutesTouched: true }], 60, 300);
  assert.deepEqual(tiny.minutes, [1, 299], "never under a minute");
});
await test("section names 1–40 characters, emptied back to the subject; counts within pins..available", () => {
  assert.deepEqual(M.sectionNameInput("   ", "Verbal Reasoning"), { name: "Verbal Reasoning", nameTouched: false });
  assert.equal(M.sectionNameInput("x".repeat(60), "V").name.length, 40, "one word longer than the server keeps is cut at 40");
  // A default name longer than the server's 40 is cut at a word before it is sent (the server cuts mid-word).
  assert.equal(M.sectionDefaultName("General Intelligence and Reasoning Ability"), "General Intelligence and Reasoning");
  assert.equal(M.sectionDefaultName("Quantitative Aptitude and Data Interpretation"), "Quantitative Aptitude and Data");
  assert.deepEqual(M.sectionNameInput("", "General Intelligence and Reasoning Ability"), { name: "General Intelligence and Reasoning", nameTouched: false });
  const view = { available: 48, min: 2, pins: 2, count: 20 };
  assert.deepEqual(M.clampSectionCount("60", view, 20, LIMITS, 20), { value: 48, message: "Only 48 questions — set to 48." });
  assert.deepEqual(M.clampSectionCount("45", view, 80, LIMITS, 20), { value: 20, message: "100 is the most in one test." });
  assert.deepEqual(M.clampSectionCount("1", view, 20, LIMITS, 20), { value: 2, message: "You chose to always include 2, so at least 2." });
});

// ─── [6] invalidation ───────────────────────────────────────────────────────
console.log("\n[6] invalidation");
function sectioned(mkeys, counts, rename) {
  let draft = withTicks(mkeys, { n: counts.reduce((a, b) => a + b), nTouched: true });
  draft = M.draftReducer(draft, { type: "setSections", sections: M.buildSections(draft, ctx(), draft.n) });
  draft.sections.list.forEach((s, i) => (draft = M.draftReducer(draft, { type: "setSectionCount", key: s.key, count: counts[i] })));
  if (rename) draft = M.draftReducer(draft, { type: "setSectionName", key: rename[0], name: rename[1], nameTouched: true });
  return draft;
}
await test("a section that leaves the picks is dropped with its name; the rest keep names and counts by key", () => {
  const before = sectioned([MATHS, REASONING, GA], [10, 8, 7], [MATHS, "Quant drill"]);
  const sel = M.toggleRow(INDEX, GA, before.nodes, before.nodeInfo);
  const { draft, messages } = M.reconcileDraft({ ...before, ...sel }, ctx(), true);
  assert.deepEqual(draft.sections.list.map((s) => [s.key, s.name, s.count]), [[MATHS, "Quant drill", 10], [REASONING, "Reasoning Ability and Problem Solving", 8]]);
  assert.deepEqual(messages, ["Section General Awareness was removed — it's no longer in your picks."]);
  assert.equal(draft.n, 18);
});
await test("a new key joins the same total: an even share, from the biggest sections, and it is said (R1)", () => {
  // Was: the new section took the mean of the others (10 + 8 → 10 + 8 + 9 = 27) with no word.
  const before = sectioned([MATHS, REASONING], [10, 8]);
  const sel = M.toggleRow(INDEX, ENGLISH, before.nodes, before.nodeInfo);
  const { draft, messages } = M.reconcileDraft({ ...before, ...sel }, ctx(), true);
  assert.deepEqual(draft.sections.list.map((s) => [s.key, s.count]), [[MATHS, 6], [REASONING, 6], [ENGLISH, 6]]);
  assert.equal(draft.n, 18, "the size the student saw is kept");
  assert.deepEqual(messages, ["English Language and Comprehension was added as Section 3."]);
});
await test("the kind changed: rebuilt for the new picks; one topic left: off, and said so (not \"one subject\")", () => {
  const before = sectioned([MATHS, REASONING], [10, 8]);
  const chapters = tick([`${VERBAL}/analogy`, `${NONVERBAL}/image mirror`]);
  const rebuilt = M.reconcileDraft({ ...before, ...chapters }, ctx(), true);
  assert.equal(rebuilt.draft.sections.split, "chapter");
  assert.deepEqual(rebuilt.messages, ["Sections were rebuilt for your new picks."]);
  const single = tick([`${VERBAL}/analogy`]);
  const off = M.reconcileDraft({ ...before, ...single }, ctx(), true);
  assert.equal(off.draft.sections, null);
  // Off keeps N at the sections' 18; Analogy alone holds 14, so step 3 also re-clamps.
  assert.deepEqual(off.messages, ["Sections are off — your picks now hold one topic.", "Only 14 questions now — set to 14."]);
  assert.equal(off.draft.n, 14);
  // Section 11 changed this line's truth: Maths alone is one chapter of three topics, now divided by topic.
  const wide = M.reconcileDraft({ ...before, ...tick([MATHS]) }, ctx(), true);
  assert.deepEqual(wide.messages, ["Sections were rebuilt for your new picks."]);
  assert.equal(wide.draft.sections.split, "topic");
  assert.deepEqual(wide.draft.sections.list.map((s) => s.name), ["Percentage", "Ratio", "Profit and Loss"]);
  assert.equal(wide.draft.n, 18, "the total is kept");
});
await test("N re-clamped on step 3: Only 31 questions now — set to 31; untouched N follows the default", () => {
  const touched = withTicks([REASONING], { n: 60, nTouched: true });
  const sel = M.toggleRow(INDEX, NONVERBAL, [], {});
  const r = M.reconcileDraft({ ...touched, ...sel }, ctx(), true);
  assert.equal(r.draft.n, 31);
  assert.deepEqual(r.messages, ["Only 31 questions now — set to 31."]);
  assert.deepEqual(M.reconcileDraft({ ...touched, ...sel }, ctx(), false).messages, [], "only step 3 says it");
  const loose = withTicks([`${NONVERBAL}/image mirror`], { n: 25 });
  assert.equal(M.reconcileDraft(loose, ctx(), true).draft.n, 4);
  assert.equal(M.reconcileDraft(withTicks([REASONING], { n: 4 }), ctx(), true).draft.n, 25, "widening restores 25");
  assert.deepEqual(M.reconcileDraft(touched, ctx({ ready: false }), true).draft, touched, "nothing happens before the tree is in");
});
await test("pins never drop when the picks move away from them", () => {
  const draft = withTicks([REASONING], { pins: [ref("p1", "r-analogy")] });
  const sel = M.toggleRow(INDEX, REASONING, draft.nodes, draft.nodeInfo);
  const moved = M.toggleRow(INDEX, MATHS, sel.nodes, sel.nodeInfo);
  const r = M.reconcileDraft({ ...draft, ...moved }, ctx(), true);
  assert.deepEqual(r.draft.pins.map((p) => p.id), ["p1"]);
  assert.equal(M.deriveBuilder(r.draft, ctx()).pinsOut.length, 1);
});

// ─── [7] thin and zero ──────────────────────────────────────────────────────
console.log("\n[7] thin and zero");
await test("thin (1–9): the filter with the biggest gain, then the narrowest tick's parent, with yields", () => {
  const yearTree = { ...MTS_TREE, total: 90, untagged: 0, nodes: MTS_NODES.map((n) => ({ ...n, n: n.id === "r-mirror" ? 4 : n.n })) };
  const draft = withTicks([`${NONVERBAL}/image mirror`], { filters: { ...M.EMPTY_FILTERS, years: [2024] } });
  const thinIdx = M.buildTreeIndex({ ...MTS_TREE, nodes: MTS_NODES.map((n) => (n.id === "r-mirror" ? { ...n, n: 2 } : n)) });
  const d = M.deriveBuilder(draft, ctx({ index: thinIdx }));
  assert.equal(d.thin, true);
  assert.equal(d.drawable, 2);
  const offers = M.widenings(draft, d, thinIdx, { years: M.buildTreeIndex(yearTree) }, FACETS);
  assert.deepEqual(offers.map((o) => o.text), [
    "Only 2 questions with Year 2024. Without the year: 4.",
    "Only 2 questions on Mirror Images so far. Add its chapter, Non-verbal Reasoning (31), for a fuller test.",
  ]);
  assert.deepEqual(offers.map((o) => o.action), ["Drop Year 2024", "Add chapter"]);
});
await test("zero: the receipt, the notice naming the last change, and Undo that", () => {
  const before = withTicks([REASONING]);
  const after = M.draftReducer(before, { type: "setFilter", facet: "years", value: [2024], label: "Year 2024" });
  const empty = M.buildTreeIndex({ ...MTS_TREE, total: 0, untagged: 0, nodes: [] });
  const d = M.deriveBuilder(after, ctx({ index: empty }));
  assert.equal(d.zero, true);
  assert.equal(M.zeroNotice(after).text, "No questions match. Your last change — Year 2024 — left nothing.");
  assert.deepEqual(M.draftReducer(after, { type: "undo" }).filters.years, []);
  assert.equal(M.deriveBuilder(after, ctx({ index: empty, ready: false })).zero, false, "not while counting");
});
await test("filter labels and the 'Filters · 2 on' count", () => {
  const f = { ...M.EMPTY_FILTERS, years: [2023, 2024], paper_types: ["pyq"], papers: ["p-2024"], history: "wrong" };
  assert.equal(M.filterLabel("years", f), "Years 2024, 2023");
  assert.equal(M.filterLabel("years", { ...f, years: [2024] }), "Year 2024");
  assert.equal(M.filterLabel("paper_types", f), "Previous year");
  assert.equal(M.filterLabel("papers", f, FACETS), "SSC MTS 2024 Shift 1");
  assert.equal(M.filterLabel("history", f), "Got wrong before");
  assert.equal(M.activeFilterCount(f), 4);
});

// ─── [8] words ──────────────────────────────────────────────────────────────
console.log("\n[8] words");
await test("short subject names, cut at a whole word within 18 with …, never mid-word", () => {
  assert.equal(M.shortName("Numerical and Mathematical Ability"), "Maths");
  assert.equal(M.shortName("Reasoning Ability and Problem Solving"), "Reasoning");
  assert.equal(M.shortName("General Awareness"), "GA");
  assert.equal(M.shortName("English Language and Comprehension"), "English");
  assert.equal(M.shortName("General Intelligence and Reasoning"), "Reasoning");
  assert.equal(M.shortName("Quantitative Aptitude"), "Quant");
  // Known names match on how they start: a syllabus that adds a word must not fall through to the cut.
  assert.equal(M.shortName("General Intelligence and Reasoning Ability"), "Reasoning");
  assert.equal(M.shortName("Quantitative Aptitude and Data Interpretation"), "Quant");
  // The cut ends on a whole word, and never on "and" or "of".
  assert.equal(M.shortName("Statement and Conclusion"), "Statement…");
  assert.equal(M.shortName("Non Verbal Reasoning"), "Non Verbal…");
  assert.equal(M.shortName("Indian History and Culture"), "Indian History…");
  assert.equal(M.shortName("Paper Folding"), "Paper Folding");
  assert.equal(M.shortName("Electrochemistrybiology Advanced"), "Electrochemistrybiology…", "a first word longer than 18 is kept whole");
  for (const long of ["Logical Venn Diagram Questions", "Non-verbal Reasoning Ability", "Coding-Decoding and Series"]) {
    const cut = M.shortName(long).replace(/…$/, "");
    assert.ok(long.startsWith(cut) && (long.length === cut.length || long[cut.length] === " "), `"${cut}" ends inside a word of "${long}"`);
  }
  assert.equal(M.categoriesLabel(["SSC MTS"]), "SSC MTS");
  assert.equal(M.categoriesLabel(["SSC MTS", "SSC CGL"]), "SSC MTS + CGL");
  assert.equal(M.categoriesLabel(["SSC MTS", "SSC CGL", "SSC CHSL"]), "SSC MTS + 2 more");
});
const BAR = {
  step: "choose", categoryLabel: "SSC MTS", examCount: 630, parts: [], drawable: 630, filters: 0, pins: 0, removed: 0,
  n: 25, minutes: 25, mode: "exam", sections: 0, today: { created: 2, left: 18 }, maxPerDay: 20,
  thin: false, zero: false, counting: false, creating: false, slow: false,
};
const bar = (over) => M.testBar({ ...BAR, ...over });
await test("every receipt line of the 4.12 table", () => {
  const rows = [
    [{ step: "exam", categoryLabel: "" }, "Tick an exam to begin", "Choose topics →", true],
    [{ step: "exam" }, "SSC MTS · 630 questions", "Choose topics →", false],
    [{}, "Everything in SSC MTS · 630 questions", "Continue →", false],
    [{ parts: ["Reasoning"], drawable: 137 }, "Reasoning · 137 questions", "Continue →", false],
    [{ parts: ["Reasoning (3 topics)", "Maths"], drawable: 186 }, "Reasoning (3 topics), Maths · 186 questions", "Continue →", false],
    [{ parts: ["Reasoning", "Maths", "GA", "English", "Polity"], drawable: 412 }, "Reasoning, Maths +3 more · 412 questions", "Continue →", false],
    [{ parts: ["Reasoning"], drawable: 137, filters: 2 }, "Reasoning · 137 questions · 2 filters", "Continue →", false],
    [{ parts: ["Mirror Images"], drawable: 4, thin: true }, "Mirror Images · only 4 questions", "Continue →", false],
    [{ zero: true, drawable: 0 }, "No questions match these filters", "Clear filters", false],
    [{ step: "questions", drawable: 136, pins: 2, removed: 1 }, "136 questions · 2 always included · 1 left out", "Done", false],
    [{ step: "setup", drawable: 136 }, "25 questions · 25 min · Exam mode", "Start test", false],
    [{ step: "setup", drawable: 136, sections: 2, mode: "practice", minutes: null }, "25 questions · No timer · Practice mode · 2 sections", "Start test", false],
    // Quick 10 takes "Not seen before" by itself: the receipt says so on every step, not only on Choose.
    [{ step: "setup", drawable: 120, n: 10, mode: "practice", minutes: null, filters: 1 }, "10 questions · No timer · Practice mode · 1 filter", "Start test", false],
    [{ step: "questions", drawable: 120, filters: 1 }, "120 questions · 1 filter", "Done", false],
    [{ step: "setup", drawable: 136, today: { created: 20, left: 0 } }, "You've built 20 tests today", "Go to my tests", false],
    [{ creating: true }, "Building your test…", "Start test", true],
    [{ slow: true }, "Still loading — your connection seems slow.", "Try again", false],
  ];
  for (const [over, receipt, label, disabled] of rows) {
    const b = bar(over);
    assert.equal(b.receipt, receipt);
    assert.equal(b.primary.label, label, receipt);
    assert.equal(b.primary.disabled, disabled, receipt);
  }
  assert.equal(bar({ zero: true }).primary.outline, true);
  assert.equal(bar({ zero: true }).primary.action, "clear-filters");
  assert.equal(bar({ slow: true }).primary.outline, true);
  assert.equal(bar({ creating: true }).primary.busy, true);
  assert.equal(bar({ parts: ["Mirror Images"], drawable: 4, thin: true }).tone, "thin");
});
await test("the bar's second line at ≤ 5 left, and the counting look", () => {
  assert.equal(bar({ step: "setup", today: { created: 17, left: 3 } }).extraLine, "3 new tests left today");
  assert.equal(bar({ step: "setup", today: { created: 19, left: 1 } }).extraLine, "1 new test left today");
  assert.equal(bar({ step: "setup", today: { created: 10, left: 10 } }).extraLine, null);
  const c = bar({ parts: ["Reasoning"], drawable: 137, counting: true });
  assert.equal(c.tone, "counting");
  assert.equal(c.receipt, "Reasoning · 137 questions · counting…");
  assert.equal(c.primary.disabled, false, "counting keeps the primary enabled");
});
await test("receipt parts from the ticks: whole subject, one pick, several picks", () => {
  const parts = M.selectionParts(INDEX, tick([MATHS, `${VERBAL}/analogy`, `${VERBAL}/coding decoding`, `${VERBAL}/series`]).nodes);
  // Three topics of one chapter are named by the chapter (decision 9's receipt, "Verbal Reasoning (2 topics)").
  assert.deepEqual(M.receiptParts(parts), ["Maths", "Verbal Reasoning (3 topics)"]);
  const spread = M.selectionParts(INDEX, tick([`${VERBAL}/analogy`, `${NONVERBAL}/fold paper`]).nodes);
  assert.deepEqual(M.receiptParts(spread), ["Reasoning (2 topics)"], "topics of two chapters are named by the subject");
  assert.deepEqual(M.receiptParts(M.selectionParts(INDEX, ["r-mirror"])), ["Mirror Images"]);
  assert.deepEqual(M.receiptParts(M.selectionParts(INDEX, ["r-verbal", "r-logic"])), ["Reasoning (2 chapters)"]);
});
await test("a ticked node a filter emptied stays ticked, counts 0 and is named", () => {
  const sel = tick([`${NONVERBAL}/image mirror`, MATHS]);
  const filtered = M.buildTreeIndex({ ...MTS_TREE, nodes: MTS_NODES.filter((n) => n.id !== "r-mirror") });
  assert.deepEqual(sel.nodes.sort(), ["m-sub", "r-mirror"]);
  assert.equal(M.matchCount(filtered, sel.nodes, sel.nodeInfo), 138);
  assert.deepEqual(M.emptiedPicks(filtered, sel.nodes, sel.nodeInfo).map((p) => p.name), ["Mirror Images"]);
  assert.equal(M.rowState(filtered, REASONING, sel.nodes, sel.nodeInfo), "mixed");
  // The receipt and the auto name say what the test is made of: the emptied pick is not in them.
  assert.deepEqual(M.receiptParts(M.selectionParts(filtered, sel.nodes, sel.nodeInfo)), ["Maths"]);
  // …unless every pick was emptied (the zero state): then they still name what was ticked.
  const only = tick([`${NONVERBAL}/image mirror`]);
  assert.deepEqual(M.receiptParts(M.selectionParts(filtered, only.nodes, only.nodeInfo)), ["Mirror Images"]);
});
await test("auto names: picks, Mixed, Quick 10, Mistakes, cut at a word under 80", () => {
  const now = new Date(2026, 11, 4, 12);
  const picks = M.selectionParts(INDEX, ["m-pct", "m-ratio"]);
  assert.equal(M.autoName({ categoryNames: ["SSC MTS"], parts: picks, n: 25, quick: null }), "SSC MTS · Percentage, Ratio · 25 Q");
  const three = M.selectionParts(INDEX, ["m-pct", "m-ratio", "r-mirror"]);
  assert.equal(M.autoName({ categoryNames: ["SSC MTS"], parts: three, n: 25, quick: null }), "SSC MTS · Percentage + 2 more · 25 Q");
  assert.equal(M.autoName({ categoryNames: ["SSC MTS"], parts: [], n: 50, quick: null }), "SSC MTS · Mixed · 50 Q");
  assert.equal(M.autoName({ categoryNames: ["SSC MTS"], parts: [], n: 10, quick: "quick10", now }), "SSC MTS · Quick 10 · 4 Dec");
  assert.equal(M.autoName({ categoryNames: ["SSC MTS"], parts: M.selectionParts(INDEX, ["r-sub"]), n: 25, quick: null }), "SSC MTS · Reasoning · 25 Q");
  assert.equal(M.mistakesName("SSC MTS · Reasoning · 25 Q", now), "Mistakes · SSC MTS · Reasoning · 4 Dec");
  const long = M.trimName("word ".repeat(30));
  assert.ok(long.length <= 80 && !long.endsWith(" ") && long.endsWith("word"));
  // Characters as the database counts them: 80 emoji are 80, not 160, and none is cut in half.
  const emoji = "😀".repeat(80);
  assert.equal(M.trimName(emoji), emoji, "80 emoji are a whole name");
  const over = M.trimName("😀".repeat(81));
  assert.equal(Array.from(over).length, 80, "81 emoji are cut to 80");
  assert.ok(!/[\uD800-\uDBFF]$/.test(over), "never half an emoji");
  assert.equal(M.trimName(`${"😀".repeat(40)} Maths`), `${"😀".repeat(40)} Maths`, "46 characters stay whole");
});
await test("the share text, and the restored and avoid lines", () => {
  assert.equal(
    M.shareText({ category: "SSC MTS", n: 25, minutes: 25, link: "https://mocksetu.in/custom-tests/s/ABCDEFGHJK" }),
    "Try this SSC MTS test I made on MockSetu: 25 questions, 25 min. https://mocksetu.in/custom-tests/s/ABCDEFGHJK",
  );
  assert.equal(M.shareText({ category: "SSC MTS", n: 10, minutes: null, link: "L" }), "Try this SSC MTS test I made on MockSetu: 10 questions. L");
  // What was picked, and no number: the bar under it does the counting (a "25 Q" here sat beside "28 questions" there).
  assert.equal(M.restoredLine(["Reasoning"], "SSC MTS"), "Picked up where you left off: Reasoning.");
  assert.equal(M.restoredLine(["Reasoning", "Maths", "English", "GA"], "SSC MTS"), "Picked up where you left off: Reasoning, Maths +2 more.");
  assert.equal(M.restoredLine([], "SSC MTS"), "Picked up where you left off: SSC MTS.");
  assert.equal(M.avoidLine(25), "We'll avoid the 25 questions you have had before where we can.");
});

// ─── [9] shortcuts ──────────────────────────────────────────────────────────
console.log("\n[9] shortcuts");
await test("Quick 10: everything, unseen when ≥ 10 unseen, 10 Q, Practice, no timer, no sections", () => {
  const { draft } = M.quickDraft("quick10", { bank: BANK, tree: MTS_TREE, category: "ssc-mts", token: "t" });
  assert.deepEqual(draft.nodes, []);
  assert.equal(draft.filters.history, "unseen");
  assert.equal(draft.mode, "practice");
  assert.equal(draft.time.kind, "none");
  assert.equal(draft.sections, null);
  assert.equal(draft.quick, "quick10");
  const d = M.deriveBuilder(draft, ctx());
  assert.equal(d.n, 10);
  assert.equal(d.minutes, null);
  const few = M.quickDraft("quick10", { bank: BANK, tree: { ...MTS_TREE, facets: { ...FACETS, history: { unseen: 9, wrong: 0 } } }, category: "ssc-mts", token: "t" });
  assert.equal(few.draft.filters.history, "any");
});
await test("one subject: that subject, 25 clamped, Exam, the suggested time, its name", () => {
  const { draft } = M.quickDraft(`subject:${REASONING}`, { bank: BANK, tree: MTS_TREE, category: "ssc-mts", token: "t" });
  assert.deepEqual(draft.nodes, ["r-sub"]);
  assert.equal(draft.mode, "exam");
  assert.equal(draft.quick, `subject:${REASONING}`);
  const d = M.deriveBuilder(draft, ctx());
  assert.deepEqual([d.n, d.minutes, d.name], [25, 25, "SSC MTS · Reasoning · 25 Q"]);
  assert.equal(M.quickDraft("subject:nope", { bank: BANK, tree: MTS_TREE, category: "ssc-mts", token: "t" }), null);
});
await test("same recipe: scope, sections, timing, mode, removed; last time's questions avoided; vanished topics named", () => {
  const test = {
    id: "t-1", question_count: 40, section_question_ids: [["q1", "q2"], ["q3"]],
    recipe: {
      scope: { categories: ["ssc-mts"], language: "en", nodes: ["m-sub", "r-sub", "r-gone"], paper_types: null, years: [2024], papers: null, answer_types: null, history: "any" },
      sections: [
        { name: "Quant", nodes: ["m-sub"], count: 20, seconds: 1200 },
        { name: "Reasoning Ability and Problem Solving", nodes: ["r-sub"], count: 15, seconds: 900 },
        { name: "Puzzles", nodes: ["r-gone"], count: 5, seconds: 300 },
      ],
      timing: { kind: "sections" }, mode: "practice", removed: ["q9"], quick: null, from_test: null, from_attempt: null,
    },
  };
  const { draft, messages } = M.recipeDraft(test, MTS_TREE, BANK, "t");
  assert.deepEqual(messages, ["Some topics in this test no longer exist: Puzzles."]);
  assert.deepEqual(draft.nodes, ["m-sub", "r-sub"]);
  assert.deepEqual(draft.filters.years, [2024]);
  assert.deepEqual(draft.preferNot, ["q1", "q2", "q3"]);
  assert.equal(draft.fromTest, "t-1");
  assert.equal(draft.mode, "practice");
  assert.deepEqual(draft.removed.map((r) => [r.id, r.unknown]), [["q9", true]]);
  assert.deepEqual(draft.sections.list.map((s) => [s.key, s.name, s.nameTouched, s.count, s.minutes, s.minutesTouched]), [
    [MATHS, "Quant", true, 20, 20, true],
    [REASONING, "Reasoning Ability and Problem Solving", false, 15, 15, true],
  ]);
  assert.equal(draft.sections.timing, "sections");
  const input = M.toCreateInput(draft, M.createPlan(draft, M.deriveBuilder(draft, ctx())));
  assert.equal(input.from_test, "t-1");
  assert.deepEqual(input.prefer_not, ["q1", "q2", "q3"]);
  assert.deepEqual(input.timing, { kind: "sections" });
  assert.deepEqual(input.sections.map((s) => s.seconds), [1200, 900]);
});
// Section 11 changed this case's truth: such a test is the student's own division and comes back as it was, three
// sections; the bug it guards (two sections with one key) must still never happen.
await test("same recipe: chapters of two subjects come back as the student's own three sections, never two with one key", () => {
  // Seen in the browser: a saved test whose sections were Verbal, Non-verbal (both Reasoning) and History made the
  // builder draw two sections keyed "reasoning" (React: "two children with the same key").
  const test = {
    id: "t-2", question_count: 20, section_question_ids: null,
    recipe: {
      scope: { categories: ["ssc-mts"], language: "en", nodes: ["r-verbal", "r-nonverbal", "g-hist"], paper_types: null, years: null, papers: null, answer_types: null, history: "any" },
      sections: [
        { name: "Verbal Reasoning", nodes: ["r-verbal"], count: 8, seconds: 480 },
        { name: "Non-verbal Reasoning", nodes: ["r-nonverbal"], count: 6, seconds: 360 },
        { name: "History", nodes: ["g-hist"], count: 6, seconds: 360 },
      ],
      timing: { kind: "sections" }, mode: "exam", removed: [], quick: null, from_test: null, from_attempt: null,
    },
  };
  const { draft } = M.recipeDraft(test, MTS_TREE, BANK, "t");
  const keys = draft.sections.list.map((s) => s.key);
  assert.equal(new Set(keys).size, keys.length, `unique section keys: ${keys.join(", ")}`);
  assert.equal(draft.sections.own, true, "not what the app proposes (one per subject): the student's own");
  assert.deepEqual(draft.sections.list.map((s) => [s.name, s.nameTouched, s.nodes, s.count, s.minutes]), [
    ["Verbal Reasoning", false, ["r-verbal"], 8, 8],
    ["Non-verbal Reasoning", false, ["r-nonverbal"], 6, 6],
    ["History", false, ["g-hist"], 6, 6],
  ]);
  assert.equal(draft.n, 20, "no question lost");
  const d = M.deriveBuilder(draft, ctx());
  assert.equal(new Set(d.sections.map((s) => s.key)).size, d.sections.length, "the builder's view has one card per key");
});
await test("a name as a heading shows it: count with unit, the exam as one word, a word with its number, a dot never starting a line", () => {
  // Seen in the browser: "From Bilal · SSC / MTS", "SSC MTS · Paper / 1 only", a line starting "· English", "12 / Q".
  const NB = String.fromCharCode(160);
  const name = "From Bilal · SSC MTS · Paper 1 only · 10 Q";
  const shown = M.displayName(name, ["SSC MTS"]);
  assert.equal(shown, `From Bilal${NB}· SSC${NB}MTS${NB}· Paper${NB}1 only${NB}· 10${NB}Q`);
  assert.equal(shown.split(NB).join(" "), name, "the same words: only the spaces changed");
  assert.equal(M.displayName("SSC MTS · Quick 10 · 5 Dec"), `SSC MTS${NB}· Quick${NB}10${NB}· 5${NB}Dec`);
});
await test("the mistakes card: newest result of the last 7 days with a wrong, unless already practised", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const day = 86400000;
  const t = (id, attempt, wrong, daysAgo, from = null) => ({
    id, name: `Test ${id}`, from_attempt: from,
    last: { attempt_id: attempt, correct: 10, wrong, skipped: 0, total: 10 + wrong, unavailable: 0, submitted_at: new Date(now - daysAgo * day).toISOString() },
  });
  const list = { ok: true, tests: [t("A", "a1", 5, 2), t("B", "b1", 3, 1), t("C", "c1", 0, 0.5, "b1"), t("D", "d1", 0, 0), t("E", "e1", 9, 8)] };
  const card = M.pickMistakesCard(list, now);
  assert.equal(card.test.id, "A");
  assert.match(card.line, /^5 wrong in Test A \(\d+ Dec\)$/);
  assert.equal(M.pickMistakesCard({ ok: true, tests: [t("D", "d1", 0, 0)] }, now), null);
  assert.equal(M.dailyLimitLine({ created: 20, left: 0 }, 20), "You've built 20 tests today, the daily limit. You can still take any saved test again. New tests open again at midnight.");
  assert.equal(M.dailyLimitLine({ created: 3, left: 17 }, 20), null);
});

// ─── [10] the draft ─────────────────────────────────────────────────────────
console.log("\n[10] the draft");
await test("unticking a category drops its node ids; pins stay; a language change clears pins (undoable)", () => {
  const both = draftOf({
    categories: ["ssc-mts", "ssc-cgl"],
    nodes: ["r-analogy", "c-analogy"],
    nodeInfo: { "r-analogy": { category: "ssc-mts" }, "c-analogy": { category: "ssc-cgl" } },
    pins: [ref("p1", "c-analogy")],
    filters: { ...M.EMPTY_FILTERS, papers: ["p-cgl"] },
  });
  const one = M.draftReducer(both, { type: "setCategories", categories: ["ssc-mts"], language: "en" });
  assert.deepEqual(one.nodes, ["r-analogy"]);
  assert.deepEqual(one.pins.map((p) => p.id), ["p1"]);
  assert.deepEqual(one.filters.papers, []);
  const hindi = M.draftReducer(one, { type: "setLanguage", language: "hi", label: "Hindi" });
  assert.deepEqual([hindi.language, hindi.pins.length, hindi.lastChange.label], ["hi", 0, "Hindi"]);
  const back = M.draftReducer(hindi, { type: "undo" });
  assert.deepEqual([back.language, back.pins.length], ["en", 1]);
});
await test("pin and remove are exclusive; Everything clears the ticks with an undo", () => {
  let d = M.draftReducer(draftOf(), { type: "pin", ref: ref("q1", "m-pct") });
  d = M.draftReducer(d, { type: "remove", ref: ref("q1", "m-pct") });
  assert.deepEqual([d.pins.length, d.removed.length], [0, 1]);
  d = M.draftReducer(d, { type: "pin", ref: ref("q1", "m-pct") });
  assert.deepEqual([d.pins.length, d.removed.length], [1, 0]);
  const ticked = withTicks([REASONING]);
  const cleared = M.draftReducer(ticked, { type: "clearNodes" });
  assert.deepEqual([cleared.nodes.length, cleared.lastChange.label], [0, "Cleared your picks"]);
  assert.deepEqual(M.draftReducer(cleared, { type: "undo" }).nodes, ["r-sub"]);
});
await test("toScope and toCreateInput: nulls for no narrowing, the token, create and start in one call", () => {
  const draft = withTicks([REASONING], { pins: [ref("p1", "m-pct")], removed: [ref("r1", "r-analogy")], clientToken: "tok-9" });
  assert.deepEqual(M.toScope(draftOf()), { categories: ["ssc-mts"], language: "en", nodes: null, paper_types: null, years: null, papers: null, answer_types: null, history: "any" });
  const d = M.deriveBuilder(draft, ctx());
  const input = M.toCreateInput(draft, M.createPlan(draft, d));
  assert.equal(input.client_token, "tok-9");
  assert.equal(input.allow_short, false);
  assert.equal(input.start, true);
  assert.equal(input.name_auto, true);
  assert.equal(input.name, "SSC MTS · Reasoning · 25 Q");
  assert.deepEqual(input.scope.nodes, ["r-sub"]);
  assert.deepEqual(input.pinned, ["p1"]);
  assert.deepEqual(input.removed, ["r1"]);
  assert.deepEqual(input.timing, { kind: "total", seconds: 1500 });
  assert.deepEqual(input.sections, [{ name: "SSC MTS", nodes: null, count: 25, seconds: null }]);
  const named = M.draftReducer(draft, { type: "setName", name: "  My drill " });
  assert.equal(M.toCreateInput(named, M.createPlan(named, M.deriveBuilder(named, ctx()))).name_auto, false);
  assert.equal(M.deriveBuilder(named, ctx()).name, "My drill");
  const renewed = M.draftReducer(draft, { type: "renewToken", token: "tok-10" });
  assert.equal(renewed.clientToken, "tok-10");
  assert.match(M.makeClientToken(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
function fakeStorage() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
const throwing = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
await test("draft persistence: kept for the day under ct-draft-v1, discarded the next day, undo not kept", () => {
  const s = fakeStorage();
  const draft = { ...withTicks([REASONING]), lastChange: { label: "x", undo: draftOf() } };
  M.saveDraft(s, draft, new Date(2026, 11, 4, 23, 58));
  const stored = JSON.parse(s.map.get("ct-draft-v1"));
  assert.equal(stored.day, "2026-12-04");
  assert.equal(stored.draft.lastChange, null);
  const same = M.loadDraft(s, new Date(2026, 11, 4, 23, 59));
  assert.deepEqual(same.nodes, ["r-sub"]);
  assert.equal(M.hasChanges(same), true);
  assert.equal(M.loadDraft(s, new Date(2026, 11, 5, 0, 1)), null);
  assert.equal(s.map.has("ct-draft-v1"), false, "yesterday's draft is removed on read");
  s.setItem("ct-draft-v1", "{not json");
  assert.equal(M.loadDraft(s, new Date(2026, 11, 4)), null);
  assert.doesNotThrow(() => M.saveDraft(throwing, draft));
  assert.equal(M.loadDraft(throwing), null);
  assert.equal(M.loadDraft(null), null);
  M.clearDraft(s);
  assert.equal(M.isPristine(draftOf()), true, "an exam alone is not worth keeping");
  assert.equal(M.isPristine(draftOf({ n: 40, nTouched: true })), false);
  assert.equal(M.isPristine(draftOf({ mode: "practice" })), false);
});

// ─── [11] the runner ────────────────────────────────────────────────────────
console.log("\n[11] the runner");
const Q = (id, family = "single") => ({ id, text: id, options: ["a", "b", "c", "d"], answer_type: family, family, image_url: null, image_urls: null, option_image_urls: null, node_id: null, topic: null, source: { exam_id: "p", name: "P", type: "pyq", year: null, number: 1 } });
const T0 = 1_000_000;
function payload(over = {}) {
  return {
    ok: true, expired: false, missing: 0,
    test: { id: "t1", name: "SSC MTS · Reasoning · 6 Q", question_count: 6 },
    attempt: {
      id: "att-1", test_id: "t1", attempt_no: 1, mode: "exam", timing: "total", total_seconds: 600, section_seconds: null,
      started_at: new Date(T0).toISOString(), submitted_at: null,
      server_now: new Date(T0 + 5000).toISOString(), deadline_at: new Date(T0 + 5000 + 600_000).toISOString(),
      section_index: 0, section_deadline_at: null, ...(over.attempt ?? {}),
    },
    sections: [
      { name: "Maths", seconds: null, questions: [Q("q1"), Q("q2"), Q("q3", "multi")] },
      { name: "Reasoning", seconds: null, questions: [Q("q4"), Q("q5", "numeric"), Q("q6")] },
    ],
    answers: over.answers ?? {},
  };
}
await test("the clock: offset = server_now − client now; remaining = deadline − (now + offset)", () => {
  const s = M.initRunner(payload(), null, T0);
  assert.equal(s.offsetMs, 5000);
  assert.equal(M.remainingSeconds(s, T0), 600);
  assert.equal(M.remainingSeconds(s, T0 + 10_000), 590);
  assert.equal(M.remainingSeconds(s, T0 + 10_000_000), 0);
  const later = M.applyClock(s, { server_now: new Date(T0 + 60_000).toISOString(), deadline_at: s.deadlineAt, section_index: 0, section_deadline_at: null }, T0 + 50_000);
  assert.equal(later.state.offsetMs, 10_000, "the offset is taken again on every reply");
  assert.equal(M.remainingSeconds(M.initRunner(payload({ attempt: { timing: "none", deadline_at: null } }), null, T0), T0), null);
});
await test("statuses mirror the simulator: hasAnswer, marked first, visited on leaving, palette names", () => {
  let s = M.initRunner(payload(), null, T0);
  assert.equal(M.questionStatus(s, "q1").tone, "not-visited");
  s = M.setAnswer(s, "q1", "0");
  assert.equal(M.questionStatus(s, "q1").tone, "answered", "option 0 is a real answer");
  s = M.setAnswer(s, "q3", []);
  assert.equal(M.questionStatus(s, "q3").answered, false, "an empty multi-select is not an answer");
  s = M.setAnswer(s, "q5", "   ");
  assert.equal(M.questionStatus(s, "q5").answered, false, "a blank numeric is not an answer");
  s = M.toggleMark(s, "q1");
  assert.equal(M.questionStatus(s, "q1").tone, "marked");
  s = M.goTo(s, { section: 0, index: 1 }, T0 + 2500);
  assert.equal(s.answers.q1.t, 2, "whole seconds, floored");
  s = M.goTo(s, { section: 0, index: 2 }, T0 + 2900);
  assert.equal(M.questionStatus(s, "q2").tone, "visited");
  assert.equal(s.answers.q2.t, undefined, "under a second adds nothing");
  s = M.clearAnswer(M.setAnswer(s, "q3", ["1", "2"]), "q3");
  assert.deepEqual([s.answers.q3.a, M.questionStatus(s, "q3").tone], [null, "visited"]);
  assert.equal(M.tileLabel(1, M.questionStatus(s, "q1")), "Question 1, answered, marked for review");
  assert.equal(M.tileLabel(4, M.questionStatus(s, "q4")), "Question 4, not visited");
  assert.deepEqual(M.sectionCounts(s, 0), { answered: 1, marked: 1, notAnswered: 2, total: 3 });
  const sum = M.submitSummary(s);
  assert.deepEqual([sum.answered, sum.notAnswered, sum.marked], [1, 5, 1]);
  assert.deepEqual(sum.firstNotAnswered, { section: 0, index: 1 });
  assert.equal(M.questionNumber(s, { section: 1, index: 1 }), 5);
  assert.deepEqual(M.step(s, "next"), { section: 1, index: 0 }, "Next crosses into the next section");
});
await test("the save queue: full {a,t,m,v} entries, one batch at a time, only acknowledged entries leave", () => {
  let s = M.setAnswer(M.initRunner(payload(), null, T0), "q1", "2");
  const first = M.takeBatch(s);
  assert.deepEqual(first.patch, { q1: { a: "2", t: 0, m: false, v: true } });
  s = first.state;
  assert.equal(M.takeBatch(s), null, "nothing else goes while a batch is on its way");
  s = M.setAnswer(s, "q1", "3");
  s = M.setAnswer(s, "q2", "1");
  s = M.ackBatch(s);
  assert.deepEqual(Object.keys(s.pending).sort(), ["q1", "q2"], "q1 changed in flight, so it stays");
  const second = M.takeBatch(s);
  assert.deepEqual(second.patch.q1.a, "3");
  s = M.failBatch(second.state);
  assert.equal(M.pendingCount(s), 2, "a failed save keeps everything");
  s = M.ackBatch(M.takeBatch(s).state);
  assert.equal(M.pendingCount(s), 0);
  s = M.clearAnswer(M.setAnswer(s, "q4", "1"), "q4");
  assert.deepEqual(M.takeBatch(s).patch.q4, { a: null, t: 0, m: false, v: true }, "a cleared answer is sent as null");
  let big = M.initRunner(payload(), null, T0);
  big = { ...big, pending: Object.fromEntries(Array.from({ length: 350 }, (_, i) => [`x${i}`, i + 1])), rev: 350 };
  assert.equal(Object.keys(M.takeBatch(big).patch).length, 300, "at most 300 entries a patch");
});
await test("sectional timing: later sections wait, finished ones lock, the server moving on is noticed", () => {
  const p = payload({ attempt: { timing: "sections", deadline_at: null, section_deadline_at: new Date(T0 + 5000 + 300_000).toISOString(), section_seconds: [300, 300] } });
  let s = M.initRunner(p, null, T0);
  assert.equal(M.remainingSeconds(s, T0), 300);
  assert.deepEqual([M.sectionAccess(s, 0), M.sectionAccess(s, 1)], ["open", "later"]);
  assert.equal(M.step({ ...s, current: { section: 0, index: 2 } }, "next"), null, "Next stops at the section's end");
  assert.deepEqual(M.goTo(s, { section: 1, index: 0 }, T0).current, { section: 0, index: 0 });
  const moved = M.applyClock(s, { server_now: new Date(T0 + 400_000).toISOString(), deadline_at: null, section_index: 1, section_deadline_at: new Date(T0 + 700_000).toISOString() }, T0 + 395_000);
  assert.equal(moved.movedOn, true);
  s = M.enterSection(moved.state, T0 + 395_000);
  assert.deepEqual(s.current, { section: 1, index: 0 });
  assert.equal(M.sectionAccess(s, 0), "done");
  assert.equal(M.setAnswer(s, "q1", "1"), s, "a locked section takes no answer");
  assert.equal(M.toggleMark(s, "q2"), s);
});
await test("handing in the whole test early: the sections after the timer's own are the unopened ones, with their questions counted", () => {
  const sectional = { timing: "sections", deadline_at: null, section_deadline_at: new Date(T0 + 5000 + 300_000).toISOString(), section_seconds: [300, 300] };
  const p = payload({ attempt: sectional });
  const first = M.initRunner(p, null, T0);
  assert.deepEqual(M.unopenedSections(first), { names: ["Reasoning"], questions: 3 }, "from Maths, Reasoning is unopened");
  const last = M.initRunner(payload({ attempt: { ...sectional, section_index: 1 } }), null, T0);
  assert.deepEqual(M.unopenedSections(last), { names: [], questions: 0 }, "in the last section nothing is");
  // One timer, or none: every section is open from the start, wherever she is.
  for (const timing of ["total", "none"]) {
    const open = M.initRunner(payload({ attempt: { timing, deadline_at: timing === "none" ? null : new Date(T0 + 605_000).toISOString() } }), null, T0);
    assert.deepEqual(M.unopenedSections(open), { names: [], questions: 0 }, `${timing}: no section waits`);
  }
  // Four sections, the timer in the first: the names come in order, and a section whose
  // papers were removed (no questions left) is not one she is told about.
  const four = {
    ...p,
    attempt: { ...p.attempt, section_seconds: [300, 300, 300, 300] },
    sections: [...p.sections, { name: "GA", seconds: null, questions: [] }, { name: "English", seconds: null, questions: [Q("q7"), Q("q8")] }],
  };
  assert.deepEqual(M.unopenedSections(M.initRunner(four, null, T0)), { names: ["Reasoning", "English"], questions: 5 });
  // The section the timer is in is never one of them, even with nothing answered in it.
  const second = M.initRunner({ ...four, attempt: { ...four.attempt, section_index: 1 } }, null, T0);
  assert.deepEqual(M.unopenedSections(second), { names: ["English"], questions: 2 });
});
await test("practice phases: Skip › → Check answer → Checking… → Next question ›, locked after the check", () => {
  let s = M.initRunner(payload({ attempt: { mode: "practice", timing: "none", deadline_at: null } }), null, T0);
  assert.equal(M.practicePhase(s, "q1"), "skip");
  assert.equal(M.practicePrimaryLabel("skip"), "Skip ›");
  assert.equal(M.beginCheck(s, "q1", T0), null, "nothing to check yet");
  s = M.setAnswer(s, "q1", "2");
  assert.equal(M.practicePrimaryLabel(M.practicePhase(s, "q1")), "Check answer");
  const begun = M.beginCheck(s, "q1", T0 + 7000);
  assert.deepEqual(begun.request, { questionId: "q1", answer: "2", seconds: 7 });
  s = begun.state;
  assert.equal(M.practicePrimaryLabel(M.practicePhase(s, "q1")), "Checking…");
  assert.equal(M.setAnswer(s, "q1", "1"), s, "options lock at send");
  s = M.checkFailed(s, "q1");
  assert.equal(M.practicePhase(s, "q1"), "failed");
  assert.equal(M.questionStatus(s, "q1").answered, true, "an unchecked answer stays answered");
  s = M.checkDone(M.beginCheck(s, "q1", T0 + 8000).state, "q1", { ok: true, correct: false, correct_answer: "1" });
  assert.equal(M.practicePrimaryLabel(M.practicePhase(s, "q1")), "Next question ›");
  assert.equal(M.canClear(s, "q1"), false, "Clear is disabled once checked");
  assert.equal(M.setAnswer(s, "q1", "1"), s);
  assert.equal(s.pending.q1, undefined, "the check stored it; nothing left to save");
  assert.deepEqual([M.questionStatus(s, "q1").checked, M.questionStatus(s, "q1").verdict], [true, false]);
  s = M.checkDone(M.beginCheck(M.setAnswer(s, "q2", "0"), "q2", T0 + 9000).state, "q2", { ok: true, correct: true, correct_answer: "0" });
  assert.deepEqual(M.practiceTally(s), { right: 1, checked: 2 });
  assert.equal(M.beginCheck(M.initRunner(payload(), null, T0), "q1", T0), null, "no checks in exam mode");
});
await test("resume: kept on the phone under ct-att-<id>, re-sent on top, a checked answer is the server's", () => {
  const store = fakeStorage();
  let s = M.initRunner(payload(), null, T0);
  s = M.goTo(M.setAnswer(M.setAnswer(s, "q1", "1"), "q2", "3"), { section: 0, index: 1 }, T0 + 3000);
  M.saveRunner(store, s);
  assert.ok(store.map.has("ct-att-att-1"));
  const saved = M.loadRunner(store, "att-1");
  assert.deepEqual(saved.current, { section: 0, index: 1 });
  const resumed = M.initRunner(payload({ answers: { q2: { a: "0", x: true, k: true, c: "0" } } }), saved, T0 + 60_000);
  assert.equal(resumed.answers.q1.a, "1");
  assert.equal(resumed.answers.q2.a, "0", "checked on the server: kept");
  assert.deepEqual(Object.keys(resumed.pending), ["q1"]);
  assert.deepEqual(resumed.current, { section: 0, index: 1 });
  M.clearRunner(store, "att-1");
  assert.equal(M.loadRunner(store, "att-1"), null);
  assert.doesNotThrow(() => M.saveRunner(throwing, s));
  assert.equal(M.loadRunner(throwing, "att-1"), null);
});

// ─── [12] the gate ──────────────────────────────────────────────────────────
console.log("\n[12] the gate");
await test("no row = absent; enabled false = off; else on, with default limits for missing keys", async () => {
  assert.equal(M.gateFromSetting(null).state, "absent");
  assert.equal(M.gateFromSetting({ enabled: false }).state, "off");
  const on = M.gateFromSetting({ enabled: true, sharing: false, max_questions: 50 });
  assert.deepEqual(on, { state: "on", sharing: false, limits: { max_questions: 50, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 } });
  assert.deepEqual(M.gateFromSetting({}).limits, LIMITS);
  globalThis.__ctSetting = null;
  M.__resetAppSettingsCache();
  assert.equal((await M.fetchCustomTestsGate()).state, "absent");
  globalThis.__ctSetting = { value: { enabled: true } };
  M.__resetAppSettingsCache();
  assert.equal((await M.fetchCustomTestsGate()).state, "on");
});
await test("too few at Start: a small shortfall is taken quietly, a bigger one asks", () => {
  const small = M.tooFewPlan({ ok: false, reason: "too_few", available: 23 }, 25);
  assert.equal(small.retryShort, true);
  // R5: we do not know why the bank shrank, so no cause is named.
  assert.equal(small.toast, "We could only find 23 of your 25 questions, so your test has 23.");
  const big = M.tooFewPlan(
    { ok: false, reason: "too_few", available: 22, per_section: [{ name: "Maths", available: 4 }, { name: "Reasoning", available: 18 }] },
    25,
    [{ name: "Maths", count: 5 }, { name: "Reasoning", count: 20 }],
  );
  assert.equal(big.retryShort, false);
  assert.equal(big.dialog.title, "We could only find 22 of your 25. You can start with these 22, or change your test.");
  assert.equal(M.tooFewPlan({ ok: false, reason: "too_few", available: 1 }, 25).dialog.title, "We could only find 1 of your 25. You can start with this one, or change your test.");
  assert.deepEqual(big.dialog.lines, ["Maths: 4 of 5.", "Reasoning: 18 of 20."]);
  assert.equal(big.dialog.confirm, "Start with 22 questions");
  for (const p of [small, big]) assert.ok(!/taken down|no longer available/.test(`${p.toast ?? ""} ${p.dialog?.title ?? ""}`), "no guessed cause (R5)");
});
await test("too few at Start when the whole test is not short: the short section is named, never 'N of your N'", () => {
  // Seen on the real SQL (fuzz rare/1139): the server put an always-included question in
  // Puzzles (7, one more than asked) and Verbal Reasoning came up one short. Was: the toast
  // "We could only find 11 of your 11 questions, so your test has 11."
  const one = M.tooFewPlan(
    { ok: false, reason: "too_few", available: 11, per_section: [{ name: "Puzzles", available: 7 }, { name: "Verbal Reasoning", available: 4 }] },
    11,
    [{ name: "Puzzles", count: 6 }, { name: "Verbal Reasoning", count: 5 }],
  );
  assert.deepEqual([one.retryShort, one.short, one.available], [true, 1, 11]);
  assert.equal(one.toast, "Verbal Reasoning only has 4 of your 5 questions. Your test has 11 questions.");
  // Two sections short, a third bigger: no one name to give.
  const two = M.tooFewPlan(
    { ok: false, reason: "too_few", available: 30, per_section: [{ name: "A", available: 12 }, { name: "B", available: 9 }, { name: "C", available: 9 }] },
    30,
    [{ name: "A", count: 10 }, { name: "B", count: 10 }, { name: "C", count: 10 }],
  );
  assert.equal(two.toast, "Some sections have fewer questions than you asked for. Your test has 30 questions.");
  // A bigger gap asks first; the title names no section (the lines do), and no line reads "14 of 10".
  const big = M.tooFewPlan(
    { ok: false, reason: "too_few", available: 20, per_section: [{ name: "Puzzles", available: 14 }, { name: "Verbal Reasoning", available: 6 }] },
    20,
    [{ name: "Puzzles", count: 10 }, { name: "Verbal Reasoning", count: 10 }],
  );
  assert.deepEqual([big.retryShort, big.short], [false, 4]);
  assert.equal(big.dialog.title, "One section has fewer questions than you asked for. You can start with these 20, or change your test.");
  assert.deepEqual(big.dialog.lines, ["Puzzles: 14.", "Verbal Reasoning: 6 of 10."]);
  assert.equal(big.dialog.confirm, "Start with 20 questions");
  for (const p of [one, two, big]) assert.ok(!/\b(\d+) of your \1\b/.test(`${p.toast ?? ""} ${p.dialog?.title ?? ""}`), "no 'N of your N'");
  // Nothing known about where (no sections told): the retry is quiet rather than wrong.
  assert.deepEqual([M.tooFewPlan({ ok: false, reason: "too_few", available: 11 }, 11).retryShort, M.tooFewPlan({ ok: false, reason: "too_few", available: 11 }, 11).toast], [true, null]);
});
await test("too few at Start with nothing left: the dialog still comes, with only Go back (no plan was no screen at all)", () => {
  // Was: available 0 returned neither a retry nor a dialog, so the screen had
  // no plan to show. UX 4.10: "We could draw 0 of your 25", (Go back) only.
  const none = M.tooFewPlan({ ok: false, reason: "too_few", available: 0 }, 25);
  assert.equal(none.retryShort, false);
  assert.equal(none.toast, null);
  assert.ok(none.dialog, "a dialog plan");
  assert.equal(none.dialog.title, "We couldn't find any of your 25 questions. Change your topics to build a new test.");
  assert.equal(none.dialog.confirm, null, "nothing to start with: no Start with 0");
  const sectioned = M.tooFewPlan(
    { ok: false, reason: "too_few", available: 0, per_section: [{ name: "Maths", available: 0 }, { name: "Reasoning", available: 0 }] },
    2,
    [{ name: "Maths", count: 1 }, { name: "Reasoning", count: 1 }],
  );
  assert.deepEqual(sectioned.dialog.lines, ["Maths: 0 of 1.", "Reasoning: 0 of 1."]);
  assert.equal(sectioned.dialog.confirm, null);
  // A one-question test that lost its one question is not "taken quietly".
  assert.equal(M.tooFewPlan({ ok: false, reason: "too_few", available: 0 }, 1).retryShort, false);
  assert.equal(M.tooFewPlan({ ok: false, reason: "too_few", available: 0 }, 1).dialog.title, "We couldn't find any of your 1 question. Change your topics to build a new test.");
  for (const p of [none]) assert.ok(!/taken down|no longer available/.test(`${p.toast ?? ""} ${p.dialog?.title ?? ""}`), "no guessed cause");
});

// ─── [13] found in review ───────────────────────────────────────────────────
console.log("\n[13] found in review");
await test("a failed settings read is not 'absent': it throws, and the gate known before is what the screen keeps", async () => {
  M.__forgetGate();
  globalThis.__ctSettingError = null;
  globalThis.__ctSettingThrow = false;
  globalThis.__ctSetting = { key: "custom_tests", value: { enabled: true, max_questions: 50 } };
  const on = await M.fetchCustomTestsGate();
  assert.equal(on.state, "on");
  assert.equal(on.limits.max_questions, 50);
  // Offline: the request throws.
  globalThis.__ctSettingThrow = true;
  await assert.rejects(() => M.fetchCustomTestsGate(), (e) => e.name === "CtGateReadError", "a thrown request is a failed read");
  globalThis.__ctSettingThrow = false;
  // A 5xx / timeout answer.
  globalThis.__ctSettingError = { code: "", message: "upstream request timeout" };
  await assert.rejects(() => M.fetchCustomTestsGate(), (e) => e.name === "CtGateReadError", "an error answer is a failed read");
  assert.deepEqual(M.lastKnownGate(null), on, "the session's last gate stands in");
  // No table at all IS an answer: the migrations are not there.
  globalThis.__ctSettingError = { code: "PGRST205", message: "Could not find the table 'public.app_settings' in the schema cache" };
  assert.equal((await M.fetchCustomTestsGate()).state, "absent");
  globalThis.__ctSettingError = { code: "42P01", message: 'relation "public.app_settings" does not exist' };
  assert.equal((await M.fetchCustomTestsGate()).state, "absent");
  globalThis.__ctSettingError = null;
  // The row is there with a null value: installed, every default.
  globalThis.__ctSetting = { key: "custom_tests", value: null };
  assert.deepEqual(await M.fetchCustomTestsGate(), { state: "on", sharing: true, limits: LIMITS });
  globalThis.__ctSetting = null;
  M.__forgetGate();
});
await test("the last 'on' is remembered on the phone for the day only, and only an 'on'", async () => {
  const s = fakeStorage();
  const day = new Date(2026, 11, 4, 10).getTime();
  M.__forgetGate();
  assert.equal(M.lastKnownGate(s, day), null, "nothing known yet");
  s.setItem("ct-gate-v1", JSON.stringify({ day: "2026-12-04", gate: { state: "on", sharing: false, limits: { ...LIMITS, max_questions: 60 } } }));
  assert.deepEqual(M.lastKnownGate(s, day), { state: "on", sharing: false, limits: { ...LIMITS, max_questions: 60 } });
  assert.equal(M.lastKnownGate(s, new Date(2026, 11, 5, 9).getTime()), null, "yesterday's 'on' is not today's");
  s.setItem("ct-gate-v1", JSON.stringify({ day: "2026-12-04", gate: { state: "off" } }));
  assert.equal(M.lastKnownGate(s, day), null, "only an 'on' is remembered");
  s.setItem("ct-gate-v1", "{not json");
  assert.equal(M.lastKnownGate(s, day), null);
  assert.equal(M.lastKnownGate(throwing, day), null);
});
await test("limits are read with the server's ranges: out of range, a string or a fraction is the default", () => {
  const g = (v) => M.gateFromSetting(v).limits;
  assert.deepEqual(g({ max_questions: 300, max_minutes: 600, max_tests_per_day: 200, max_saved: 500 }), { max_questions: 300, max_minutes: 600, max_tests_per_day: 200, max_saved: 500 });
  assert.deepEqual(g({ max_questions: 5, max_minutes: 5, max_tests_per_day: 1, max_saved: 5 }), { max_questions: 5, max_minutes: 5, max_tests_per_day: 1, max_saved: 5 });
  // One past each end: the server reads its default, so must the client.
  assert.deepEqual(g({ max_questions: 301, max_minutes: 601, max_tests_per_day: 201, max_saved: 501 }), LIMITS);
  assert.deepEqual(g({ max_questions: 4, max_minutes: 4, max_tests_per_day: 0, max_saved: 4 }), LIMITS);
  assert.deepEqual(g({ max_questions: "50", max_minutes: 50.5 }), LIMITS, "custom_test__int wants an integral JSON number");
  assert.equal(M.gateFromSetting({ enabled: "false" }).state, "on", "a switch that is not a boolean is its default");
  assert.equal(M.gateFromSetting({ sharing: 0 }).sharing, true);
});
await test("practice: a changed or cleared answer drops a failed check; a check reply's answer is the one shown", () => {
  let s = M.initRunner(payload({ attempt: { mode: "practice", timing: "none", deadline_at: null } }), null, T0);
  s = M.checkFailed(M.beginCheck(M.setAnswer(s, "q1", "2"), "q1", T0 + 1000).state, "q1");
  assert.equal(M.practicePhase(s, "q1"), "failed");
  const changed = M.setAnswer(s, "q1", "3");
  assert.equal(M.practicePhase(changed, "q1"), "check", "a new answer is a new check, not the old failure");
  assert.equal(changed.checks.q1, undefined);
  const cleared = M.clearAnswer(s, "q1");
  assert.equal(M.practicePhase(cleared, "q1"), "skip", "nothing picked: Skip ›, never 'failed'");
  assert.equal(cleared.checks.q1, undefined);
  // Retried after a lost reply: the server graded the first answer ("2") and says so.
  let r = M.beginCheck(changed, "q1", T0 + 2000).state;
  r = M.checkDone(r, "q1", { ok: true, correct: false, correct_answer: "1", answer: "2" });
  assert.equal(r.answers.q1.a, "2", "the verdict sits beside the answer the server graded");
  assert.equal(r.answers.q1.k, false);
  // An older reply without `answer` keeps the phone's.
  let o = M.beginCheck(M.setAnswer(changed, "q2", "0"), "q2", T0 + 3000).state;
  o = M.checkDone(o, "q2", { ok: true, correct: true, correct_answer: "0" });
  assert.equal(o.answers.q2.a, "0");
});
await test("words at the bounds: a daily limit of 1 is '1 test'", () => {
  const bar = M.testBar({ step: "setup", categoryLabel: "SSC MTS", examCount: 630, parts: [], drawable: 137, filters: 0, pins: 0, removed: 0, n: 25, minutes: 25, mode: "exam", sections: 0, today: { created: 1, left: 0 }, maxPerDay: 1, thin: false, zero: false, counting: false, creating: false, slow: false });
  assert.equal(bar.receipt, "You've built 1 test today");
  assert.equal(M.dailyLimitLine({ created: 1, left: 0 }, 1), "You've built 1 test today, the daily limit. You can still take any saved test again. New tests open again at midnight.");
  assert.equal(M.dailyLimitLine({ created: 20, left: 0 }, 20), "You've built 20 tests today, the daily limit. You can still take any saved test again. New tests open again at midnight.");
});
await test("words at the bounds: one question left is 'Only 1 question', never '1 questions'", () => {
  assert.deepEqual(
    M.clampCount("5", { bounds: { min: 1, max: 1 }, drawable: 1, pins: 0, limits: LIMITS }, 1),
    { value: 1, message: "Only 1 question — set to 1." },
  );
  assert.deepEqual(M.clampSectionCount("5", { available: 1, min: 1, pins: 0, count: 1 }, 20, LIMITS, 1), { value: 1, message: "Only 1 question — set to 1." });
  // Mirror Images holds 4; three removed leaves one to draw.
  const removed = ["q1", "q2", "q3"].map((id) => ref(id, "r-mirror"));
  const one = withTicks(["reasoning/nonverbal/image mirror"], { n: 25, nTouched: true, removed });
  assert.equal(M.deriveBuilder(one, ctx()).drawable, 1);
  assert.deepEqual(M.reconcileDraft(one, ctx(), true).messages, ["Only 1 question now — set to 1."]);
  const own = { ...one, n: 1, time: { kind: "own", minutes: 10, forN: 25 } };
  assert.equal(M.deriveBuilder(own, ctx()).ownHint?.text, "At 1 question the suggested time is 1 min.");
});
await test("pins outside the picks are not reported before the tree for the current choices is in", () => {
  const draft = { ...withTicks([REASONING]), pins: [{ id: "q-out", node_id: "m-pct", type: "pyq", year: null, exam_id: "p", answer_type: "single" }] };
  assert.equal(M.deriveBuilder(draft, ctx()).pinsOut.length, 1, "ready: a Maths pin is outside a Reasoning pick");
  assert.deepEqual(M.deriveBuilder(draft, ctx({ ready: false })).pinsOut, [], "counting: not yet");
  assert.deepEqual(M.deriveBuilder(draft, ctx({ ready: false, index: M.buildTreeIndex(null) })).pinsOut, [], "no tree at all: not yet");
});

// ─── [14] sections shaped by hand (UX 11) ───────────────────────────────────
// Section 11 was rewritten on 2026-12-05 under section 12: one verb (Move), and everything picked always stays in
// the test. Every case below checks THE INVARIANT after every operation and every change of picks, on what is SENT:
// each picked topic in exactly one section, nothing outside the picks, never an empty section, never one section.
console.log("\n[14] sections shaped by hand");
const PCT = "maths/arithmetic/percentage", RATIO = "maths/arithmetic/ratio", PROFIT = "maths/arithmetic/profit loss";
const ANALOGY = `${VERBAL}/analogy`, CODING = `${VERBAL}/coding decoding`, LOGICAL = "reasoning/logical";
const MIRROR = `${NONVERBAL}/image mirror`, FOLD = `${NONVERBAL}/fold paper`;
const ERRORS = "english/grammar/error spot", HISTORY = "awareness general/gk static/history";
/** A line's address: "<section key>|<row mkey>". */
const L = (key, mkey) => `${key}|${mkey}`;
const switchOn = (d, c = ctx()) => M.draftReducer(d, { type: "setSections", sections: M.buildSections(d, c, d.n) });
const planOf = (d, c = ctx()) => M.createPlan(d, M.deriveBuilder(d, c));
const sent = (d, c = ctx()) => planOf(d, c).sections.map((s) => [s.name, s.nodes, s.count]);
const view = (d, c = ctx()) => M.deriveBuilder(d, c);
function sec(d, key) {
  return d.sections.list.find((s) => s.key === key);
}
const lineNames = (lines) => lines.map((l) => l.name);

/**
 * THE INVARIANT (UX 11.1), on what createPlan sends: every picked topic in exactly one section; nothing sent that is
 * not picked; a section never empty and never alone; each card's lines add up to what it holds; and the only picked
 * questions in no section are ones with no approved topic, which the note counts.
 */
function invariant(d, c = ctx(), label = "") {
  if (!d.sections) return;
  const v = view(d, c);
  const plan = M.createPlan(d, v);
  const P = M.pickAtoms(d, c.index);
  const at = (m) => `${label ? `${label}: ` : ""}${m}`;
  assert(v.sections.length >= 2, at(`sections are on with ${v.sections.length}`));
  assert.equal(plan.sections.length, v.sections.length, at("every section is sent"));
  assert.equal(new Set(v.sections.map((s) => s.key)).size, v.sections.length, at("one key per section"));
  const where = new Map();
  plan.sections.forEach((s, i) => {
    const atoms = M.atomsOfIds(s.nodes, c.index);
    assert(atoms.size > 0, at(`section ${i + 1} holds nothing`));
    for (const a of atoms) {
      assert(P.has(a), at(`section ${i + 1} sends ${a}, which is not picked`));
      assert(!where.has(a), at(`${a} is in section ${where.get(a)} and section ${i + 1}`));
      where.set(a, i + 1);
    }
    assert.equal(v.sections[i].lines.reduce((t, l) => t + l.n, 0), v.sections[i].held, at(`section ${i + 1}: its lines add up to what it holds`));
  });
  let leftOut = 0;
  for (const a of P) {
    if (where.has(a)) continue;
    assert(a.startsWith(M.HIDDEN_ATOM), at(`the picked topic ${a} is in no section`));
    leftOut += M.atomsN([a], c.index);
  }
  const note = leftOut + (d.nodes.length === 0 ? c.index.untagged : 0);
  if (note === 0) assert.equal(v.untaggedNote, null, at("nothing is left out"));
  else assert(v.untaggedNote && v.untaggedNote.startsWith(`${note} question`), at(`the note counts ${note}: ${v.untaggedNote}`));
}
/** Apply a sections operation the way the provider does (setSections), insisting it was not refused; then the invariant. */
const apply = (d, op, c = ctx()) => {
  assert.equal(op.ok, true, `refused: ${op.message}`);
  const next = M.draftReducer(d, { type: "setSections", sections: op.sections });
  invariant(next, c, op.message ?? "");
  return next;
};
/** Step 1 changed (these ticks toggled), then the cross-step rule; the invariant after it. */
const repick = (d, mkeys, c = ctx()) => {
  const sel = tick(mkeys, { nodes: d.nodes, nodeInfo: d.nodeInfo }, c.index);
  const r = M.reconcileDraft({ ...d, ...sel }, c, true);
  invariant(r.draft, c, r.messages.join(" "));
  return r;
};
// Arithmetic with Time and Work, for the owner's second example.
const ARITH = M.buildTreeIndex({
  ok: true, total: 100, untagged: 0, facets: FACETS,
  nodes: [
    N("a-sub", null, 2, "Numerical and Mathematical Ability", "maths", 100),
    N("a-ar", "a-sub", 3, "Arithmetic", "arithmetic", 100),
    N("a-pct", "a-ar", 4, "Percentage", "percentage", 40),
    N("a-ratio", "a-ar", 4, "Ratio", "ratio", 30),
    N("a-profit", "a-ar", 4, "Profit and Loss", "profit loss", 20),
    N("a-time", "a-ar", 4, "Time and Work", "time work", 10),
  ],
});
// Maths beside the pending case: Verbal Reasoning 16 = Analogy 7 + Series 7 + 2 under no approved topic.
const MIXED = M.buildTreeIndex({ ok: true, total: 166, untagged: 0, facets: FACETS, nodes: [...MTS_NODES.slice(0, 5), ...PENDING_NODES] });

await test("owner's example 1 — topics of two subjects in one section: Section A = Percentage + Coding-Decoding (by Add, and by Move)", () => {
  const start = switchOn(withTicks([PCT, RATIO, ANALOGY, CODING], { n: 20, nTouched: true }));
  invariant(start);
  assert.equal(start.sections.own, undefined, "the app's division first");
  assert.deepEqual(start.sections.list.map((s) => [s.key, s.count]), [[MATHS, 10], [REASONING, 10]]);
  assert.deepEqual(view(start).sections.map((s) => lineNames(s.lines)), [["Percentage", "Ratio"], ["Analogy", "Coding-Decoding"]], "neither chapter is held whole: one line a topic");
  // By Add: tick Percentage and Coding-Decoding in "New section — what goes in it?".
  assert.deepEqual(M.addSectionFrom(start, ctx(), []).message, "Tick at least one thing");
  const add = M.addSectionFrom(start, ctx(), [L(MATHS, PCT), L(REASONING, CODING)]);
  assert.deepEqual([add.message, add.focus], ["Added Section 3", { section: "own-1", line: null }]);
  let d = apply(start, add);
  assert.equal(d.sections.own, true, "the student's own now");
  assert.deepEqual(d.sections.list.map((s) => s.name), ["Ratio", "Analogy", "Percentage + Coding-Decoding"], "names follow what each holds");
  d = M.draftReducer(d, { type: "setSectionName", key: "own-1", name: "Section A", nameTouched: true });
  // Each source gave the new section its share of its count with what it gave: the test keeps its 20.
  const want = [["Ratio", ["m-ratio"], 4], ["Analogy", ["r-analogy"], 5], ["Section A", ["m-pct", "r-coding"], 11]];
  assert.deepEqual(sent(d), want);
  assert.deepEqual([...M.toCreateInput(d, planOf(d)).scope.nodes].sort(), ["m-pct", "m-ratio", "r-analogy", "r-coding"], "scope.nodes stays the picks");
  // By Move: Percentage to a new section, then Coding-Decoding into it.
  const m1 = M.moveLine(start, ctx(), L(MATHS, PCT), M.NEW_SECTION);
  assert.deepEqual([m1.message, m1.focus], ["Moved Percentage to Section 3", { section: "own-1", line: L("own-1", PCT) }]);
  let e = apply(start, m1);
  const m2 = M.moveLine(e, ctx(), L(REASONING, CODING), "own-1");
  assert.equal(m2.message, "Moved Coding-Decoding to Section 3");
  e = apply(e, m2);
  e = M.draftReducer(e, { type: "setSectionName", key: "own-1", name: "Section A", nameTouched: true });
  assert.deepEqual(sent(e).map((x) => [x[0], x[1]]), want.map((x) => [x[0], x[1]]), "the same sections either way");
  assert.deepEqual([sent(e).reduce((t, x) => t + x[2], 0), e.n], [20, 20], "and the same size: a move into a section keeps every count, a move to a new one takes its share");
});

await test("owner's example 2 — topics grouped their own way: Percentage, Ratio · Profit and Loss, Time and Work", () => {
  const c = ctx({ index: ARITH });
  const picks = tick(["maths/arithmetic"], undefined, ARITH);
  let d = switchOn(draftOf({ nodes: picks.nodes, nodeInfo: picks.nodeInfo, n: 20, nTouched: true }), c);
  invariant(d, c);
  assert.equal(d.sections.split, "topic", "picks inside one chapter: one section per topic");
  assert.deepEqual(d.sections.list.map((s) => [s.name, s.count]), [["Percentage", 5], ["Ratio", 5], ["Profit and Loss", 5], ["Time and Work", 5]]);
  const [pct, ratio, profit, time] = d.sections.list.map((s) => s.key);
  let r = M.moveLine(d, c, L(ratio, ratio), pct);
  assert.deepEqual([r.message, r.off], ["Section 2 had nothing left and was removed", false]);
  d = apply(d, r, c);
  assert.equal(d.sections.list.length, 3);
  r = M.moveLine(d, c, L(time, time), profit);
  assert.equal(r.message, "Section 3 had nothing left and was removed");
  d = apply(d, r, c);
  assert.deepEqual(sent(d, c), [
    ["Percentage + Ratio", ["a-pct", "a-ratio"], 10],
    ["Profit and Loss + Time and Work", ["a-profit", "a-time"], 10],
  ], "a section that took in a removed one took its count: still 20 questions");
  assert.equal(d.n, 20);
});

await test("owner's example 3 — two subjects merged: Maths + Reasoning · English; then everything in one → sections off", () => {
  let d = switchOn(withTicks([MATHS, REASONING, ENGLISH], { n: 30, nTouched: true }));
  const before = d;
  const r = M.moveLine(d, ctx(), L(REASONING, REASONING), MATHS);
  assert.equal(r.message, "Section 2 had nothing left and was removed");
  assert.deepEqual(r.focus, { section: MATHS, line: L(MATHS, REASONING) });
  d = apply(d, r);
  assert.deepEqual(sent(d), [["Maths + Reasoning", ["m-sub", "r-sub"], 20], ["English Language and Comprehension", ["e-sub"], 10]]);
  assert.equal(view(d).sections[0].available, 275);
  assert.equal(d.n, 30, "merging keeps the test's size");
  // One section would be left: sections switch off, the size kept; Undo (the provider's) restores the draft before.
  const off = M.moveLine(d, ctx(), L(ENGLISH, ENGLISH), MATHS);
  assert.deepEqual([off.ok, off.off, off.sections, off.message], [true, true, null, "Everything is in one test again, so sections are off"]);
  const plain = M.draftReducer(d, { type: "setSections", sections: off.sections });
  assert.deepEqual([plain.sections, plain.n, plain.nTouched], [null, 30, true]);
  assert.deepEqual(planOf(plain).sections.map((s) => [s.nodes, s.count]), [[null, 30]], "a test without sections");
  assert.equal(before.sections.list.length, 3, "the operations never change the draft they are given");
});

await test("owner's example 4 — add, remove and reorder: a third section, English first, then removed again", () => {
  let d = switchOn(withTicks([MATHS, ENGLISH], { n: 30, nTouched: true }));
  const add = M.addSectionFrom(d, ctx(), [L(MATHS, RATIO)]);
  d = apply(d, add);
  assert.deepEqual(d.sections.list.map((s) => [s.name, s.count]), [["Numerical and Mathematical Ability", 12], ["English Language and Comprehension", 15], ["Ratio", 3]], "Maths only gave Ratio away: it keeps its name (UX 12 rule 11); Ratio took its share of Maths's 15, so the test keeps its 30");
  assert.equal(d.n, 30, "adding a section never changes the test's size");
  assert.equal(M.moveSection(d, ctx(), MATHS, -1).ok, false, "Move section up is refused at the top");
  assert.equal(M.moveSection(d, ctx(), add.focus.section, 1).ok, false, "Move section down is refused at the bottom");
  const moved = M.moveSection(d, ctx(), ENGLISH, -1);
  assert.deepEqual(moved.focus, { section: ENGLISH, line: null }, "the moved card keeps focus");
  d = apply(d, moved);
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  const v = view(d);
  assert.deepEqual(v.sections.map((s) => [s.label, s.smallLabel, s.name, s.canMoveUp, s.canMoveDown]), [
    ["Section 1", "SECTION 1", "English Language and Comprehension", false, true],
    ["Section 2", "SECTION 2", "Numerical and Mathematical Ability", true, true],
    ["Section 3", "SECTION 3", "Ratio", true, false],
  ]);
  assert.equal(v.sectionsEditor.orderLine, "Sections run in order. You can't go back to a finished section.");
  assert.equal(v.sectionsEditor.total, "Total: 30 questions · 30 min");
  assert.deepEqual(planOf(d).sections.map((s) => [s.nodes, s.count, s.seconds]), [[["e-sub"], 15, 900], [["m-pct", "m-profit"], 12, 720], [["m-ratio"], 3, 180]], "sat in the order shown");
  // Remove: its lines go to the section above by default, and the confirmation names it.
  const ratio = v.sections[2];
  assert.equal(ratio.removeDefault, MATHS);
  assert.deepEqual(ratio.removeTargets.map((t) => [t.key, t.label, t.question]), [
    [ENGLISH, "Section 1 · English Language and Comprehension", "Remove Section 3? Its 1 topic moves to Section 1 · English Language and Comprehension."],
    [MATHS, "Section 2 · Numerical and Mathematical Ability", "Remove Section 3? Its 1 topic moves to Section 2 · Numerical and Mathematical Ability."],
  ]);
  assert.equal(v.sections[0].removeDefault, MATHS, "the first section's go below");
  assert.equal(v.sections[1].removeDefault, ENGLISH, "any other's go above");
  assert.equal(v.sections[1].removeTargets[0].question, "Remove Section 2? Its 2 topics move to Section 1 · English Language and Comprehension.");
  const rm = M.removeSection(d, ctx(), ratio.key);
  assert.deepEqual([rm.message, rm.focus.section], ["Removed Section 3. Its topics are in Section 2 now", MATHS]);
  d = apply(d, rm);
  assert.deepEqual(sent(d), [["English Language and Comprehension", ["e-sub"], 15], ["Numerical and Mathematical Ability", ["m-sub"], 15]], "the cover folds back to the subject, its name and its count with it: 12 + 3, the test's 30 again");
});

await test("a subject held whole: one topic moved out is redrawn as what is left, and moved back folds back to the subject", () => {
  let d = switchOn(withTicks([MATHS, REASONING], { n: 40, nTouched: true }));
  const reasoning = view(d).sections[1];
  assert.deepEqual(reasoning.lines.map((l) => [l.name, l.level, l.n, l.canOpen]), [["Reasoning Ability and Problem Solving", 2, 137, true]], "a subject held whole is one line");
  assert.deepEqual(lineNames(reasoning.lines[0].parts), ["Verbal Reasoning", "Non-verbal Reasoning", "Logical Reasoning"], "it opens to its chapters");
  assert.deepEqual(lineNames(reasoning.lines[0].parts[0].parts), ["Analogy", "Classification", "Coding-Decoding", "Series", "Blood Relations"], "and a chapter to its topics");
  assert.equal(reasoning.lines[0].parts[0].parts[0].id, L(REASONING, ANALOGY));
  const out = M.moveLine(d, ctx(), L(REASONING, ANALOGY), MATHS);
  assert.deepEqual([out.message, out.focus.line], ["Moved Analogy to Section 1", L(MATHS, ANALOGY)]);
  d = apply(d, out);
  const v = view(d);
  assert.deepEqual(sec(d, REASONING).nodes, ["r-class", "r-coding", "r-series", "r-blood", "r-nonverbal", "r-logic"]);
  assert.deepEqual(lineNames(v.sections[1].lines), ["Classification", "Coding-Decoding", "Series", "Blood Relations", "Non-verbal Reasoning", "Logical Reasoning"], "what stays behind is redrawn as what it now is");
  assert.equal(v.sections[1].showAll, "Show all 6", "more than 5 lines: the first 4 and Show all");
  assert.equal(v.sections[0].showAll, null);
  assert.deepEqual([sec(d, MATHS).name, sec(d, REASONING).name], ["Maths + Analogy", "Reasoning Ability and Problem Solving"], "Maths took something in: renamed; Reasoning only gave Analogy away: it keeps its name");
  assert.equal(v.sectionsEditor.own, true);
  assert.equal(v.sectionsEditor.startAgain, "Start again with one section per subject");
  const back = M.moveLine(d, ctx(), L(MATHS, ANALOGY), REASONING);
  assert.deepEqual([back.message, back.focus.line], ["Moved Analogy to Section 2", L(REASONING, REASONING)], "focus on the line that now holds it: the whole subject");
  d = apply(d, back);
  assert.deepEqual([sec(d, MATHS).nodes, sec(d, REASONING).nodes], [["m-sub"], ["r-sub"]]);
  assert.deepEqual([sec(d, MATHS).name, sec(d, REASONING).name], ["Numerical and Mathematical Ability", "Reasoning Ability and Problem Solving"]);
  assert.deepEqual([view(d).sectionsEditor.own, view(d).sectionsEditor.startAgain], [false, null], "the app's division again: nothing to start again");
});

await test("lines and their Move choices: every other section by number and name, then A new section; a whole card cannot move to a new one", () => {
  const d = switchOn(withTicks([MATHS, ANALOGY, CODING], { n: 20, nTouched: true }));
  const v = view(d);
  const [maths, reasoning] = v.sections;
  assert.deepEqual(maths.lines.map((l) => [l.id, l.depth, l.n, l.canOpen, l.canMove]), [[L(MATHS, MATHS), 0, 138, true, true]]);
  const arith = maths.lines[0].parts[0];
  assert.deepEqual([arith.name, arith.depth, arith.parts.map((p) => [p.name, p.depth, p.n, p.canOpen])], ["Arithmetic", 1, [["Percentage", 2, 40, false], ["Ratio", 2, 30, false], ["Profit and Loss", 2, 68, false]]]);
  assert.equal(maths.lines[0].moveTitle, "Move Numerical and Mathematical Ability to");
  assert.deepEqual(maths.lines[0].moveTo, [{ to: REASONING, label: "Section 2 · Reasoning Ability and Problem Solving" }], "all the card holds: no new section");
  assert.deepEqual(arith.moveTo.map((c) => c.to), [REASONING], "Arithmetic is all of Maths here too");
  assert.deepEqual(arith.parts[0].moveTo, [{ to: REASONING, label: "Section 2 · Reasoning Ability and Problem Solving" }, { to: "new", label: "A new section" }]);
  assert.deepEqual(reasoning.lines.map((l) => [l.name, l.moveTitle, l.moveTo.map((c) => c.label)]), [
    ["Analogy", "Move Analogy to", ["Section 1 · Numerical and Mathematical Ability", "A new section"]],
    ["Coding-Decoding", "Move Coding-Decoding to", ["Section 1 · Numerical and Mathematical Ability", "A new section"]],
  ]);
  assert.deepEqual([reasoning.availableLine, reasoning.topics, reasoning.held], ["of 30 available", 2, 30]);
  assert.equal(M.moveLine(d, ctx(), L(MATHS, MATHS), M.NEW_SECTION).ok, false, "refused as well as not offered");
  assert.equal(M.moveLine(d, ctx(), L(MATHS, ANALOGY), REASONING).ok, false, "a line the section does not hold");
  assert.equal(M.moveLine(d, ctx(), L(REASONING, ANALOGY), REASONING).ok, false, "to where it already is");
  const e = v.sectionsEditor;
  assert.deepEqual([e.helper, e.timer, e.timerTotal, e.timerEach, e.add, e.addTitle, e.addButton, e.addNeedsTick, e.move], [
    "Each section has its own questions. Tap Move to put a topic in another section.", "Timer", "One for the whole test", "One for each section",
    "Add a section", "New section — what goes in it?", "Add section", "Tick at least one thing", "Move",
  ]);
  assert.deepEqual(e.menu, { rename: "Rename", moveUp: "Move section up", moveDown: "Move section down", remove: "Remove section", removeTo: "Move its topics to" });
  assert.deepEqual([e.canAdd, e.addLimit, e.orderLine, e.total], [true, null, null, "Total: 20 questions · 20 min"]);
});

await test("a parent with questions under no approved topic moves whole or not at all (amendment 15)", () => {
  const c = ctx({ index: MIXED });
  const picks = tick([MATHS, REASONING], undefined, MIXED);
  let d = switchOn(draftOf({ nodes: picks.nodes, nodeInfo: picks.nodeInfo, n: 20, nTouched: true }), c);
  invariant(d, c);
  const subject = view(d, c).sections[1].lines[0];
  const verbal = subject.parts[0];
  assert.deepEqual([verbal.name, verbal.n, verbal.hiddenN, verbal.hiddenNote, verbal.canMove], ["Verbal Reasoning", 16, 2, "2 more here have no topic yet, so this chapter moves as a whole.", true]);
  assert.deepEqual(verbal.parts.map((p) => [p.name, p.n, p.canMove, p.moveTo]), [["Analogy", 7, false, []], ["Series", 7, false, []]], "its topics cannot leave it one by one");
  assert.deepEqual([subject.parts[1].hiddenNote, subject.parts[1].parts[0].canMove], [null, true], "Non Verbal Reasoning has none: its topics move");
  assert.equal(M.moveLine(d, c, L(REASONING, ANALOGY), MATHS).ok, false);
  assert.equal(M.addSectionFrom(d, c, [L(REASONING, ANALOGY)]).message, "Tick at least one thing", "nor be ticked into a new section");
  const whole = M.moveLine(d, c, L(REASONING, VERBAL), MATHS);
  assert.equal(whole.message, "Moved Verbal Reasoning to Section 1");
  d = apply(d, whole, c);
  assert.deepEqual(sent(d, c).map((s) => [s[0], s[1]]), [["Maths + Verbal Reasoning", ["m-sub", "p-verbal"]], ["Non Verbal Reasoning", ["p-nonverbal"]]], "the chapter moved whole, its 2 with it");
  assert.equal(view(d, c).sections[0].available, 138 + 16);
  // The app's division by topic inside that chapter cannot hold its 2: they are left out, and the note says so.
  const one = tick([VERBAL], undefined, MIXED);
  const byTopic = switchOn(draftOf({ nodes: one.nodes, nodeInfo: one.nodeInfo, n: 10, nTouched: true }), c);
  invariant(byTopic, c);
  assert.equal(view(byTopic, c).untaggedNote, "2 questions with no topic can't go into a section, so they're left out.");
  assert.equal(view(byTopic, c).drawable, 14);
  // A Move never brings them back by itself: Analogy and Series together again still send the two topics, and
  // either can be moved back out.
  const SERIES = `${VERBAL}/series`;
  let t = apply(byTopic, M.moveSection(byTopic, c, SERIES, -1), c);
  const withMaths = repick(t, [MATHS], c);
  assert.deepEqual(withMaths.messages, ["Numerical and Mathematical Ability was added to Section 2."], "its subject in no section: the last one");
  t = apply(withMaths.draft, M.moveLine(withMaths.draft, c, L(ANALOGY, ANALOGY), SERIES), c);
  assert.deepEqual(sent(t, c).map((s) => [s[0], s[1]]), [["Analogy + Series", ["p-analogy", "p-series"]], ["Numerical and Mathematical Ability", ["m-sub"]]]);
  assert.equal(view(t, c).untaggedNote, "2 questions with no topic can't go into a section, so they're left out.");
  assert.deepEqual(view(t, c).sections[0].lines.map((l) => [l.name, l.canMove]), [["Analogy", true], ["Series", true]]);
});

await test("Add a section: from lines of several sections; a source it empties is removed; the 8-section limit everywhere", () => {
  let d = switchOn(withTicks([MATHS, REASONING, ENGLISH], { n: 30, nTouched: true }));
  const r = M.addSectionFrom(d, ctx(), [L(MATHS, MATHS), L(REASONING, LOGICAL)]);
  assert.deepEqual([r.message, r.focus.section], ["Section 1 had nothing left and was removed", "own-1"]);
  d = apply(d, r);
  assert.deepEqual(sent(d).map((s) => [s[0], s[1], s[2]]), [
    ["Reasoning Ability and Problem Solving", ["r-verbal", "r-nonverbal"], 8],
    ["English Language and Comprehension", ["e-sub"], 10],
    ["Maths + Logical Reasoning", ["m-sub", "r-logic"], 12],
  ], "the new section took the emptied section's count and Logical Reasoning's share of Reasoning's: still 30");
  // Up to 8: Everything, four subjects, four more sections of single topics.
  let e = switchOn(draftOf({ n: 40, nTouched: true }));
  for (const [from, topic] of [[MATHS, PCT], [REASONING, ANALOGY], [GA, HISTORY], [ENGLISH, ERRORS]]) e = apply(e, M.addSectionFrom(e, ctx(), [L(from, topic)]));
  assert.equal(e.sections.list.length, 8);
  const v = view(e);
  assert.deepEqual([v.sectionsEditor.canAdd, v.sectionsEditor.addLimit], [false, "8 sections is the most."]);
  assert.deepEqual(M.addSectionFrom(e, ctx(), [L(MATHS, RATIO)]), { ok: false, sections: e.sections, message: "8 sections is the most.", off: false, counts: {}, focus: { section: null, line: null } });
  assert(v.sections.every((s) => M.flatLines(s.lines).every((l) => !l.moveTo.some((c) => c.to === "new"))), "no line offers A new section at 8");
  assert.deepEqual([M.moveLine(e, ctx(), L(MATHS, RATIO), "new").ok, M.moveLine(e, ctx(), L(MATHS, RATIO), "new").message], [false, "8 sections is the most."]);
  assert.equal(M.moveLine(e, ctx(), L(MATHS, RATIO), "own-1").ok, true, "into an existing section it still works");
  assert.equal(v.untaggedNote, "18 questions with no topic can't go into a section, so they're left out.");
});

await test("Remove section: into the section the student chooses; with two sections, off — the one section left is no sections", () => {
  let d = switchOn(withTicks([MATHS, REASONING, ENGLISH], { n: 30, nTouched: true }));
  assert.equal(M.removeSection(d, ctx(), MATHS, MATHS).ok, false, "not into itself");
  const r = M.removeSection(d, ctx(), MATHS, ENGLISH);
  assert.deepEqual([r.message, r.focus.section], ["Removed Section 1. Its topics are in Section 2 now", ENGLISH]);
  d = apply(d, r);
  assert.deepEqual(sent(d), [["Reasoning Ability and Problem Solving", ["r-sub"], 10], ["Maths + English", ["m-sub", "e-sub"], 20]]);
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  const off = M.removeSection(d, ctx(), REASONING);
  assert.deepEqual([off.off, off.sections, off.message], [true, null, "Everything is in one test again, so sections are off"]);
  const plain = M.draftReducer(d, { type: "setSections", sections: null });
  assert.deepEqual([plain.n, planOf(plain).timing], [30, { kind: "total", seconds: 1800 }], "one clock for the whole test, the size kept");
});

await test("Start again with one section per subject / chapter: the app's division, counts shared afresh", () => {
  let d = switchOn(withTicks([MATHS, REASONING], { n: 30, nTouched: true }));
  assert.equal(M.startSectionsAgain(d, ctx()).ok, true);
  d = apply(d, M.moveLine(d, ctx(), L(REASONING, VERBAL), MATHS));
  const r = M.startSectionsAgain(d, ctx());
  assert.equal(r.message, "Sections are back to one per subject");
  const again = apply(d, r);
  assert.equal(again.sections.own, undefined);
  assert.deepEqual(again.sections.list.map((s) => [s.key, s.name, s.count]), [[MATHS, "Numerical and Mathematical Ability", 15], [REASONING, "Reasoning Ability and Problem Solving", 15]]);
  let ch = switchOn(withTicks([VERBAL, NONVERBAL], { n: 20, nTouched: true }));
  ch = apply(ch, M.moveLine(ch, ctx(), L(NONVERBAL, MIRROR), VERBAL));
  assert.equal(view(ch).sectionsEditor.startAgain, "Start again with one section per chapter");
  assert.equal(M.startSectionsAgain(ch, ctx()).message, "Sections are back to one per chapter");
  const nineCtx = ctx({ index: M.buildTreeIndex({ ...MTS_TREE, nodes: Array.from({ length: 9 }, (_, i) => N(`s${i}`, null, 2, `S${i}`, `k${i}`, 10)) }) });
  const nine = switchOn(draftOf({ n: 20, nTouched: true }), nineCtx);
  assert.equal(M.startSectionsAgain(nine, nineCtx).ok, false, "nothing to go back to over 8");
  assert.equal(view(nine, nineCtx).sectionsEditor.startAgain, null);
});

await test("counts: kept when they fit; else set to the most with the sentence; a new section starts with its share; clocks follow counts", () => {
  let d = switchOn(withTicks([MATHS, REASONING], { n: 40, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 35 });
  let r = M.moveLine(d, ctx(), L(REASONING, VERBAL), MATHS);
  assert.deepEqual(r.counts, {}, "63 left: 35 still fits");
  d = apply(d, r);
  r = M.moveLine(d, ctx(), L(REASONING, LOGICAL), MATHS);
  assert.deepEqual(r.counts, { [REASONING]: "Only 31 questions in this section now — set to 31." });
  d = apply(d, r);
  assert.deepEqual([sec(d, REASONING).count, d.n], [31, 51], "N follows the sections");
  const v = view(d).sections.find((s) => s.key === REASONING);
  assert.deepEqual([v.max, v.availableLine], [31, "of 31 available"]);
  assert.deepEqual(M.clampSectionCount("60", v, 20, LIMITS, 31), { value: 31, message: "Only 31 questions — set to 31." });
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  d = M.draftReducer(d, { type: "setSectionMinutes", key: MATHS, minutes: 30 });
  const add = M.addSectionFrom(d, ctx(), [L(REASONING, FOLD)]);
  assert.deepEqual(add.counts, {}, "Paper Folding took its share of Reasoning's 31 with it: Mirror Images keeps 4, which fits, so nothing to say");
  d = apply(d, add);
  assert.equal(sec(d, add.focus.section).count, 27, "the new section starts with the share it was given");
  assert.deepEqual(view(d).sections.map((s) => [s.count, s.minutes]), [[20, 30], [4, 4], [27, 27]], "a clock set by hand stays; the others follow their counts");
  assert.equal(d.n, 51, "the test keeps its size");
});

await test("a new section takes its share of the count it came from: the test never changes size because something moved (UX 12 rule 11)", () => {
  let d = switchOn(withTicks([MATHS, REASONING, ENGLISH], { n: 30, nTouched: true }));
  const before = d.sections.list.map((s) => s.count);
  // Percentage out of Maths into a new section: Maths gives it Percentage's part of its 10.
  const m = M.moveLine(d, ctx(), L(MATHS, PCT), M.NEW_SECTION);
  d = apply(d, m);
  const counts = d.sections.list.map((s) => s.count);
  assert.equal(counts.reduce((t, c) => t + c, 0), 30, `still 30: ${counts}`);
  assert(sec(d, m.focus.section).count >= 1 && sec(d, MATHS).count >= 1, "both keep at least one");
  assert.equal(sec(d, MATHS).count + sec(d, m.focus.section).count, before[0], "the new section's count came out of Maths's");
  // Into an existing section, counts are kept (UX 11.2): the size is the same too.
  const into = M.moveLine(d, ctx(), L(REASONING, ANALOGY), m.focus.section);
  const e = apply(d, into);
  assert.equal(e.sections.list.reduce((t, s) => t + s.count, 0), 30, "a move between sections keeps the size");
  // A section of 1 has nothing to give: the new one starts at the mean, the one case the size grows.
  let one = switchOn(withTicks([MATHS, REASONING], { n: 2, nTouched: true }));
  const r = M.moveLine(one, ctx(), L(MATHS, PCT), M.NEW_SECTION);
  one = apply(one, r);
  assert.deepEqual([sec(one, MATHS).count, sec(one, r.focus.section).count], [1, 1]);
});

await test("a pin follows its topic: moved into another section, that section must hold it", () => {
  let d = switchOn(withTicks([MATHS, REASONING], { n: 20, nTouched: true, pins: [ref("q-an", "r-analogy")] }));
  assert.deepEqual(view(d).sections.map((s) => s.pins), [0, 1]);
  d = apply(d, M.moveLine(d, ctx(), L(REASONING, ANALOGY), MATHS));
  const v = view(d).sections;
  assert.deepEqual(v.map((s) => [s.pins, s.min]), [[1, 1], [0, 1]]);
  assert.equal(v[0].available, 138 + 14, "the pin is counted once, inside its topic");
});

await test("picks change under the student's own sections: every sentence of 11.5, and nothing is ever left out", () => {
  let d = switchOn(withTicks([PCT, ANALOGY, ERRORS], { n: 30, nTouched: true }));
  d = apply(d, M.moveLine(d, ctx(), L(REASONING, ANALOGY), MATHS));
  assert.deepEqual(sent(d).map((s) => s[1]), [["m-pct", "r-analogy"], ["e-err"]]);
  // A topic whose chapter a section holds goes there.
  let r = repick(d, [RATIO]);
  assert.deepEqual(r.messages, ["Ratio was added to Section 1."]);
  // Its chapter in no section, its subject in one: there.
  r = repick(r.draft, [MIRROR]);
  assert.deepEqual(r.messages, ["Mirror Images was added to Section 1."]);
  // Neither: the last section.
  r = repick(r.draft, [GA]);
  assert.deepEqual(r.messages, ["General Awareness was added to Section 2."]);
  assert.deepEqual(sent(r.draft).map((s) => s[1]), [["m-pct", "m-ratio", "r-analogy", "r-mirror"], ["g-sub", "e-err"]]);
  // Its chapter beats its subject: Paper Folding joins Mirror Images, not the first section holding Reasoning.
  const split = apply(r.draft, M.moveLine(r.draft, ctx(), L(MATHS, MIRROR), M.NEW_SECTION));
  const fold = repick(split, [FOLD]);
  assert.deepEqual(fold.messages, ["Paper Folding was added to Section 3."]);
  // A topic of a chapter that two sections hold: the first of them.
  d = apply(r.draft, M.moveLine(r.draft, ctx(), L(MATHS, RATIO), M.NEW_SECTION));
  r = repick(d, [PROFIT]);
  assert.deepEqual(r.messages, ["Profit and Loss was added to Section 1."]);
  // What is no longer picked leaves; a section left with nothing is removed and says so.
  r = repick(r.draft, [RATIO]);
  assert.deepEqual(r.messages, ["Section 3 was removed — nothing in it is in your picks now."]);
  assert.equal(r.draft.sections.list.length, 2);
  // Unchanged picks: the same object back, nothing said.
  const again = M.reconcileDraft(r.draft, ctx(), true);
  assert.deepEqual([again.draft.sections === r.draft.sections, again.messages], [true, []]);
  // One section left → off.
  const off = repick(r.draft, [GA, ERRORS]);
  assert.deepEqual(off.messages, ["Section 2 was removed — nothing in it is in your picks now.", "Sections are off — your picks changed."]);
  assert.deepEqual([off.draft.sections, off.draft.nTouched], [null, true]);
  // None left (a pick no section can take in, since none holds anything) → off.
  const none = M.reconcileDraft({ ...r.draft, ...tick([`${VERBAL}/classification`]) }, ctx(), true);
  assert.deepEqual(none.messages, [
    "Section 1 was removed — nothing in it is in your picks now.",
    "Section 2 was removed — nothing in it is in your picks now.",
    "Sections are off — your picks changed.",
    "Only 12 questions now — set to 12.",
  ], "and N, kept at the sections total, is re-clamped as ever (Classification holds 12)");
});

await test("picks change: a newly picked parent's no-topic questions join it; ones the sections left out stay out", () => {
  const c = ctx({ index: MIXED });
  const sel = tick([MATHS, ANALOGY, `${VERBAL}/series`], undefined, MIXED);
  let d = switchOn(draftOf({ nodes: sel.nodes, nodeInfo: sel.nodeInfo, n: 20, nTouched: true }), c);
  d = apply(d, M.moveSection(d, c, REASONING, -1), c);
  // Ticking Verbal Reasoning itself adds its 2: both its topics are in one section, so they join them.
  let r = repick(d, [VERBAL], c);
  assert.deepEqual(r.messages, []);
  assert.deepEqual(sec(r.draft, REASONING).nodes, ["p-verbal"]);
  assert.equal(view(r.draft, c).untaggedNote, null);
  // Split between two sections, its 2 cannot go anywhere: left out, and said.
  d = apply(d, M.moveLine(d, c, L(REASONING, ANALOGY), MATHS), c);
  r = repick(d, [VERBAL], c);
  assert.equal(view(r.draft, c).untaggedNote, "2 questions with no topic can't go into a section, so they're left out.");
});

await test("old drafts load: one saved before section 11, and one saved by its first version (an empty section, picks in none)", () => {
  const store = fakeStorage();
  const old = switchOn(withTicks([MATHS, REASONING], { n: 20, nTouched: true }));
  const raw = JSON.parse(JSON.stringify(old));
  raw.sections = { split: "subject", timing: "total", list: raw.sections.list.map(({ key, name, nameTouched, count, minutes, minutesTouched }) => ({ key, name, nameTouched, count, minutes, minutesTouched })) };
  store.setItem("ct-draft-v1", JSON.stringify({ day: M.localDay(Date.now()), draft: raw }));
  const loaded = M.loadDraft(store);
  invariant(loaded);
  assert.deepEqual(view(loaded).sections.map((s) => [s.key, s.nodes, s.count]), [[MATHS, ["m-sub"], 10], [REASONING, ["r-sub"], 10]]);
  assert.deepEqual(M.reconcileDraft(loaded, ctx(), true).messages, []);
  apply(loaded, M.moveLine(loaded, ctx(), L(REASONING, ANALOGY), MATHS));
  // The first version of section 11: own, an empty section (its picker was open), and Non-verbal and Logical in none.
  const first = {
    ...withTicks([MATHS, REASONING], { n: 30, nTouched: true }),
    sections: {
      split: "subject", timing: "total", own: true, seq: 2, picks: ["m-sub", "r-sub"],
      list: [
        { key: MATHS, name: "Numerical and Mathematical Ability", nameTouched: false, count: 10, minutes: 10, minutesTouched: false, nodes: ["m-sub"] },
        { key: "own-1", name: "Section 2", nameTouched: false, count: 0, minutes: 1, minutesTouched: false, nodes: [] },
        { key: REASONING, name: "Verbal Reasoning", nameTouched: false, count: 10, minutes: 10, minutesTouched: false, nodes: ["r-verbal"] },
      ],
    },
  };
  const store2 = fakeStorage();
  store2.setItem("ct-draft-v1", JSON.stringify({ day: M.localDay(Date.now()), draft: first }));
  const back = M.loadDraft(store2);
  const v = view(back);
  assert.deepEqual(v.sections.map((s) => s.nodes), [["m-sub"], [], ["r-sub"]], "on screen at once: nothing picked is in no section");
  // A pick two sections both claim stays with the first.
  const twice = { ...first, sections: { ...first.sections, list: [{ ...first.sections.list[0], nodes: ["m-sub", "r-analogy"] }, { ...first.sections.list[2], nodes: ["r-sub"] }] } };
  invariant(twice);
  assert.deepEqual(view(twice).sections.map((x) => x.nodes), [["m-sub", "r-analogy"], ["r-class", "r-coding", "r-series", "r-blood", "r-nonverbal", "r-logic"]]);
  const r = M.reconcileDraft(back, ctx(), true);
  assert.deepEqual(r.messages, [
    "Section 2 was removed — nothing in it is in your picks now.",
    "Non-verbal Reasoning was added to Section 2.",
    "Logical Reasoning was added to Section 2.",
  ]);
  invariant(r.draft);
  assert.deepEqual(r.draft.sections.list.map((s) => [s.key, s.name, s.nodes]), [[MATHS, "Numerical and Mathematical Ability", ["m-sub"]], [REASONING, "Reasoning Ability and Problem Solving", ["r-sub"]]]);
});

/** A saved test as custom_test_get returns it, for a draft's create plan. */
const savedTestOf = (d, id = "t-own") => {
  const p = planOf(d);
  return {
    id, question_count: p.sections.reduce((t, s) => t + s.count, 0), section_question_ids: [],
    // The scope as it is sent (and so saved): the ticks, or what the sent sections hold when one was skipped.
    recipe: { scope: M.toCreateInput(d, p).scope, sections: p.sections, timing: p.timing, mode: d.mode, removed: [], quick: null, from_test: null, from_attempt: null },
  };
};
await test("New questions, the student's own: names, contents, counts and clocks come back as they were", () => {
  let d = switchOn(withTicks([PCT, RATIO, ANALOGY, CODING], { n: 20, nTouched: true }));
  d = apply(d, M.addSectionFrom(d, ctx(), [L(MATHS, PCT), L(REASONING, CODING)]));
  d = M.draftReducer(d, { type: "setSectionName", key: "own-1", name: "Section A", nameTouched: true });
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  d = M.draftReducer(d, { type: "setSectionMinutes", key: REASONING, minutes: 7 });
  const { draft: back, messages } = M.recipeDraft(savedTestOf(d), MTS_TREE, BANK, "t");
  assert.deepEqual(messages, []);
  invariant(back);
  assert.equal(back.sections.own, true);
  assert.deepEqual(planOf(back).sections, planOf(d).sections, "the same sections are sent again");
  assert.deepEqual(back.sections.list.map((s) => [s.name, s.nameTouched]), [["Ratio", false], ["Analogy", false], ["Section A", true]]);
  assert.equal(view(back).sectionsEditor.own, true);
  // A topic that no longer exists leaves its section; a section left with nothing is not brought back.
  const lost = M.recipeDraft(savedTestOf(d), { ...MTS_TREE, nodes: MTS_NODES.filter((n) => n.id !== "r-analogy") }, BANK, "t");
  assert.deepEqual(lost.messages, ["Some topics in this test no longer exist: Analogy."]);
  assert.deepEqual(lost.draft.sections.list.map((s) => s.name), ["Ratio", "Section A"]);
  invariant(lost.draft);
});

await test("New questions, the app's division: it comes back as the app's; one section left comes back as no sections, one clock", () => {
  let d = switchOn(withTicks([MATHS, ANALOGY, CODING], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionName", key: MATHS, name: "Quant", nameTouched: true });
  const { draft: back } = M.recipeDraft(savedTestOf(d, "t-app"), MTS_TREE, BANK, "t");
  assert.equal(back.sections.own, undefined);
  assert.deepEqual(back.sections.list.map((s) => [s.key, s.name, s.nameTouched, s.count]), [[MATHS, "Quant", true, 10], [REASONING, "Reasoning Ability and Problem Solving", false, 10]]);
  assert.deepEqual(planOf(back).sections, planOf(d).sections);
  // Shaped by hand, then moved back to what the app proposes: it is the app's division again.
  let same = apply(d, M.moveLine(d, ctx(), L(REASONING, ANALOGY), MATHS));
  same = apply(same, M.moveLine(same, ctx(), L(MATHS, ANALOGY), REASONING));
  assert.equal(M.recipeDraft(savedTestOf(same, "t-same"), MTS_TREE, BANK, "t").draft.sections.own, undefined);
  // Two sections, one of them gone from the syllabus: a test without sections, its two clocks one.
  let two = switchOn(withTicks([MATHS, ANALOGY], { n: 20, nTouched: true }));
  two = M.draftReducer(two, { type: "setSectionTiming", timing: "sections" });
  two = M.draftReducer(two, { type: "setSectionMinutes", key: MATHS, minutes: 12 });
  const single = M.recipeDraft(savedTestOf(two, "t-one"), { ...MTS_TREE, nodes: MTS_NODES.filter((n) => n.id !== "r-analogy") }, BANK, "t").draft;
  assert.deepEqual([single.sections, single.time], [null, { kind: "own", minutes: 22, forN: 20 }]);
});

// ─── [15] found in the hostile review (2026-12-05, evening) ────────────────
// Each case is a sequence a fuzzer of every sections operation, step-1 change, pin, leave-out, count, clock and Undo
// found breaking the invariant, the server's own refusals (a section of 0, a sum of clocks or questions over the
// admin's limit) or UX 12 rule 11 (the test's size changing with no word).
console.log("\n[15] found in the hostile review");
const leaveOut = (d, nodeId, k, tag = nodeId) => {
  for (let i = 0; i < k; i++) d = M.draftReducer(d, { type: "remove", ref: ref(`${tag}-${i}`, nodeId) });
  return d;
};
const totalOf = (d, c = ctx()) => view(d, c).sections.reduce((t, s) => t + s.count, 0);
const CGL_REVIEW = [
  N("c-r", null, 2, "Reasoning Ability and Problem Solving", "reasoning", 14, "ssc-cgl"),
  N("c-verbal", "c-r", 3, "Verbal Reasoning", "verbal", 9, "ssc-cgl"),
  N("c-analogy", "c-verbal", 4, "Analogy", "analogy", 6, "ssc-cgl"),
  N("c-logic", "c-r", 3, "Logical Reasoning", "logical", 5, "ssc-cgl"),
  N("c-syl", "c-logic", 4, "Syllogism", "syllogism", 5, "ssc-cgl"),
];
// Two exams ticked: CGL's Verbal Reasoning holds 3 questions under no approved topic (9 = Analogy 6 + 3).
const TWO_EXAMS = M.buildTreeIndex({ ok: true, total: 644, untagged: 18, facets: FACETS, nodes: [...MTS_NODES, ...CGL_REVIEW] });
const twoCtx = () => ctx({ index: TWO_EXAMS });
const twoDraft = (ids, patch = {}) => {
  const sel = ids.reduce((s, mkey) => M.toggleRow(TWO_EXAMS, mkey, s.nodes, s.nodeInfo), { nodes: [], nodeInfo: {} });
  return draftOf({ categories: ["ssc-mts", "ssc-cgl"], nodes: sel.nodes, nodeInfo: sel.nodeInfo, ...patch });
};
/** One exam's raw nodes ticked as well (what a tick in that exam's own tree sends). */
const withRaw = (d, ids) => ({
  ...d,
  nodes: [...d.nodes, ...ids],
  nodeInfo: { ...d.nodeInfo, ...Object.fromEntries(ids.map((id) => [id, M.nodeInfoFor(id, TWO_EXAMS)])) },
});

await test("two exams: a row that holds one exam's chapter whole (its no-topic questions too) is one line, its parts cannot move, and the lines add up", () => {
  // Maths, and in Reasoning: MTS Analogy + Classification and CGL's whole Verbal Reasoning (Analogy 6 + 3 no topic).
  let d = withRaw(twoDraft([MATHS], { n: 20, nTouched: true }), ["r-analogy", "r-class", "c-verbal"]);
  d = switchOn(d, twoCtx());
  invariant(d, twoCtx());
  const r = view(d, twoCtx()).sections[1];
  assert.equal(r.held, 12 + 14 + 6 + 3, "Reasoning holds Analogy 14 + 6, Classification 12 and the 3 with no topic");
  assert.deepEqual(r.lines.map((l) => [l.name, l.n, l.hiddenN]), [["Verbal Reasoning", 35, 3]], "one line, not Analogy + Classification adding up to 32");
  const parts = r.lines[0].parts;
  assert.deepEqual(parts.map((p) => [p.name, p.n, p.canMove, p.moveTo.length]), [["Analogy", 20, false, 0], ["Classification", 12, false, 0]]);
  assert.equal(r.lines[0].hiddenNote, "3 more here have no topic yet, so this chapter moves as a whole.", "the reason there is no Move is on screen");
  assert.equal(M.moveLine(d, twoCtx(), parts[1].id, MATHS).ok, false, "and a part cannot be moved by hand either");
  // The line moves whole, its no-topic questions with it.
  const moved = M.moveLine(d, twoCtx(), r.lines[0].id, M.NEW_SECTION);
  assert.equal(moved.ok, false, "everything a section holds into a new section is not offered");
  const merged = apply(d, M.moveLine(d, twoCtx(), r.lines[0].id, MATHS), twoCtx());
  assert.equal(merged.sections, null, "everything in one: sections off");
});

await test("two exams: a newly picked part of a merged row is named as the card shows it (\"Syllogism\", not \"Logical Reasoning\")", () => {
  let d = twoDraft([MATHS, `${VERBAL}/analogy`], { n: 20, nTouched: true });
  d = switchOn(d, twoCtx());
  d = apply(d, M.moveLine(d, twoCtx(), L(MATHS, PCT), REASONING), twoCtx());
  assert.equal(d.sections.own, true);
  const r = M.reconcileDraft(withRaw(d, ["c-logic"]), twoCtx(), true);
  invariant(r.draft, twoCtx());
  assert.deepEqual(r.messages, ["Syllogism was added to Section 2."]);
  assert(M.flatLines(view(r.draft, twoCtx()).sections[1].lines).some((l) => l.name === "Syllogism"));
});

await test("a new section whose source has 1 question to its name takes one from the biggest section: the test keeps its size", () => {
  let d = switchOn(withTicks([MATHS, REASONING, GA], { n: 30, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 1 });
  const before = totalOf(d);
  const op = M.moveLine(d, ctx(), L(MATHS, PCT), M.NEW_SECTION);
  d = apply(d, op);
  assert.equal(totalOf(d), before, `the test stays at ${before} (the mean of the others grew it with no word)`);
  assert.equal(view(d).sections.at(-1).count, 1);
});

await test("a new section that cannot hold its share (its questions left out) gives the rest back: the test keeps its size", () => {
  let d = switchOn(withTicks([MATHS, VERBAL], { n: 40, nTouched: true }));
  d = leaveOut(d, "r-blood", 12);
  assert.deepEqual(view(d).sections.map((s) => [s.count, s.available]), [[20, 138], [20, 62]]);
  const op = M.moveLine(d, ctx(), L(REASONING, `${VERBAL}/blood relation`), M.NEW_SECTION);
  d = apply(d, op);
  assert.deepEqual(op.counts, {}, "nothing to say: nothing the student set stopped fitting");
  assert.equal(view(d).sections.at(-1).count, 2, "Blood Relations has 2 left to give");
  assert.equal(totalOf(d), 40, "and the 2 it could not hold went back: still 40, not 38");
});

await test("Move section up keeps the size the cards showed, though questions always included outside the sections now land in another one", () => {
  let d = switchOn(withTicks([MATHS, REASONING], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 1 });
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 19 });
  for (const id of ["p-out-1", "p-out-2"]) d = M.draftReducer(d, { type: "pin", ref: ref(id, "e-err") });
  assert.deepEqual(view(d).sections.map((s) => [s.count, s.pins]), [[2, 2], [19, 0]], "both land in section 1 (the server's rule)");
  d = apply(d, M.moveSection(d, ctx(), REASONING, -1));
  assert.equal(totalOf(d), 21, "21 before, 21 after (the stored 1 came back as 20)");
});

await test("a count shown already fitted is not announced again (\"Only 2 questions in this section now\" for a card that said 2)", () => {
  let d = switchOn(withTicks([PCT, RATIO, MIRROR], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 4 });
  d = leaveOut(d, "r-mirror", 2);
  assert.deepEqual(view(d).sections.map((s) => [s.key, s.count, s.available]), [[MATHS, 16, 70], [REASONING, 2, 2]]);
  const op = M.moveLine(d, ctx(), L(MATHS, RATIO), M.NEW_SECTION);
  assert.equal(op.counts[REASONING], undefined, "the Reasoning card did not change");
  apply(d, op);
});

await test("the questions always included outside every section never push the test past the admin's limit", () => {
  const SMALL = { ...BANK, limits: { ...LIMITS, max_questions: 30 } };
  const c = ctx({ bank: SMALL });
  let d = switchOn(withTicks([MATHS, REASONING], { n: 30, nTouched: true }), c);
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 1 });
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 29 });
  for (const id of ["p-out-1", "p-out-2"]) d = M.draftReducer(d, { type: "pin", ref: ref(id, "e-err") });
  const v = view(d, c);
  assert.deepEqual(v.sections.map((s) => s.count), [2, 28], "section 1 lifted to its 2, the biggest pays for it");
  assert.equal(planOf(d, c).sections.reduce((t, s) => t + s.count, 0), 30, "30 sent, not 31 (the server refuses it)");
});

await test("clocks set by hand that fill the limit, then a new section: the sum sent stays within the limit", () => {
  let d = switchOn(withTicks([MATHS, REASONING], { n: 40, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  d = M.draftReducer(d, { type: "setSectionMinutes", key: MATHS, minutes: 150 });
  d = M.draftReducer(d, { type: "setSectionMinutes", key: REASONING, minutes: 150 });
  d = apply(d, M.moveLine(d, ctx(), L(MATHS, PCT), M.NEW_SECTION));
  const plan = planOf(d);
  assert.equal(plan.timing.kind, "sections");
  const sum = plan.sections.reduce((t, s) => t + s.seconds, 0);
  assert(sum <= 300 * 60, `the clocks sent add up to ${sum / 60} min, over the 300 the server takes`);
  assert(plan.sections.every((s) => s.seconds >= 60));
});

await test("a section whose every question is left out says it is skipped and is not sent (the server refuses a section of 0)", () => {
  let d = switchOn(withTicks([PCT, MIRROR, HISTORY], { n: 30, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  d = leaveOut(d, "r-mirror", 4);
  const v = view(d);
  assert.deepEqual(v.sections.map((s) => [s.key, s.count, s.available, s.skippedLine]), [
    [MATHS, 13, 40, null],
    [REASONING, 0, 0, "Every question here is left out, so this section is skipped."],
    [GA, 13, 100, null],
  ]);
  const plan = planOf(d);
  assert.deepEqual(plan.sections.map((s) => [s.name, s.count]), [["Numerical and Mathematical Ability", 13], ["General Awareness", 13]]);
  assert.equal(plan.timing.kind, "sections");
  assert.equal(view(d).sentSections, 2, "the bar counts the two sections sent");
  assert.equal(view(d).minutes, v.sections[0].minutes + v.sections[2].minutes, "and only their minutes");
  // Two sections, one of them skipped: the other goes as ONE section with its own topics (R2,
  // 2026-12-06) — not "the whole picks", which brought back what its card left out — one timer, and
  // the skipped card says so.
  let two = switchOn(withTicks([PCT, MIRROR], { n: 20, nTouched: true }));
  two = M.draftReducer(two, { type: "setSectionTiming", timing: "sections" });
  two = leaveOut(two, "r-mirror", 4);
  const p2 = planOf(two);
  assert.deepEqual(p2.sections.map((s) => [s.nodes, s.count, s.seconds]), [[["m-pct"], 16, null]]);
  assert.equal(p2.timing.kind, "total");
  assert.equal(p2.timing.seconds, view(two).minutes * 60);
  assert.equal(view(two).sentSections, 0, "one section left: the bar says no sections");
  assert.equal(view(two).eachTimer, false);
  assert.equal(view(two).sectionsEditor.orderLine, null, "no \"Sections run in order\" for one timer");
  assert.equal(
    view(two).sections[1].skippedLine,
    "Every question here is left out, so this section is skipped. Only one section has questions, so your test runs as one, with one timer.",
  );
});

await test("two exams: a merged subject moved into another section sends every exam's node of it", () => {
  let d = switchOn(twoDraft([MATHS, REASONING, GA], { n: 30, nTouched: true }), twoCtx());
  invariant(d, twoCtx());
  assert.deepEqual(view(d, twoCtx()).sections.map((s) => s.key), [MATHS, REASONING, GA]);
  d = apply(d, M.moveLine(d, twoCtx(), L(REASONING, REASONING), GA), twoCtx());
  const sentNodes = sent(d, twoCtx()).map((s) => s[1]);
  assert.deepEqual(sentNodes, [["m-sub"], ["r-sub", "c-r", "g-sub"]], "both exams' Reasoning go with the line");
});

// ─── [16] counted, sent and said (2026-12-06, the fix of the counting findings) ─
// Each case fails on the code before that fix: a question with no approved topic counted
// nowhere, a left-out id of "New questions" counted nowhere, a test that grew or shrank with
// no word, words that promised what was not sent.
console.log("\n[16] counted, sent and said");
const MATHS_NAME = "Numerical and Mathematical Ability";
/** A question whose topic is not approved yet: its card names its subject and chapter, node_id is null. */
const pendingRef = (id, subject = MATHS_NAME, chapter = "Arithmetic", extra = {}) => ref(id, null, { subject, chapter, ...extra });

await test("a question with no approved topic counts where its card says it sits (custom_test__match: subject_id = ANY(nodes))", () => {
  const card = { id: "q-p", node_id: null, answer_type: "single", source: { exam_id: "p-1", type: "pyq", year: 2024 }, topic: { subject: MATHS_NAME, chapter: "Arithmetic", topic: null } };
  const r = M.questionRef(card);
  assert.deepEqual([r.node_id, r.subject, r.chapter], [null, MATHS_NAME, "Arithmetic"], "the ref keeps the names its card shows");
  const maths = withTicks([MATHS], { removed: [pendingRef("q-p")] });
  assert.equal(M.drawableWith(maths, INDEX).removedInScope, 1, "left out of the Maths the student picked: one fewer");
  assert.equal(M.drawableWith(maths, INDEX).value, M.drawableWith(withTicks([MATHS]), INDEX).value - 1);
  const reasoning = withTicks([REASONING], { removed: [pendingRef("q-p")], pins: [pendingRef("q-p2")] });
  assert.equal(M.drawableWith(reasoning, INDEX).removedInScope, 0, "not inside Reasoning");
  assert.equal(M.drawableWith(reasoning, INDEX).pinsOut.length, 1, "always included from outside Reasoning");
  // A chapter of the same name under another subject is not it.
  assert.equal(M.refInScope(pendingRef("q-x", "General Awareness", "Arithmetic"), withTicks([MATHS]).nodes, M.EMPTY_FILTERS, INDEX, {}), false);
});

await test("an always-included question with no approved topic sits in the section of its subject, as the server places it", () => {
  let d = switchOn(withTicks([MATHS, GA], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "pin", ref: pendingRef("q-p", "General Awareness", "Static GK") });
  const v = view(d).sections;
  assert.deepEqual(v.map((s) => [s.key, s.pins]), [[MATHS, 0], [GA, 1]], "in the General Awareness section, not section 1");
});

await test("an always-included question whose topic the tree no longer holds goes by its subject in its own exam only (a name two exams share)", () => {
  const R_NAME = "Reasoning Ability and Problem Solving";
  const cglOff = ref("q-cgl", "c-gone", { subject: R_NAME, chapter: "Verbal Reasoning", category: "ssc-cgl" });
  assert.equal(M.refUnder(cglOff, ["c-r"], TWO_EXAMS), true, "CGL's Reasoning holds it");
  assert.equal(M.refUnder(cglOff, ["r-sub"], TWO_EXAMS), false, "MTS's Reasoning, of the same name, does not: the server reads its real subject");
  assert.equal(M.refUnder({ ...cglOff, category: undefined }, ["r-sub"], TWO_EXAMS), true, "with no exam known, the name is all there is");
  // A filter left only MTS rows in the tree: the server finds its subject in no section and puts it in section 1.
  let d = switchOn(withTicks([MATHS, REASONING], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "pin", ref: cglOff });
  assert.deepEqual(view(d).sections.map((s) => [s.key, s.pins]), [[MATHS, 1], [REASONING, 0]], "in section 1, as the server places it, not under MTS's Reasoning");
});

await test("New questions: a left-out id is looked up and counted where it sits; one the bank no longer has is dropped; one not looked up is counted nowhere", () => {
  const d = withTicks([MATHS], { n: 20, nTouched: true });
  const saved = savedTestOf(d, "t-left");
  saved.recipe.removed = ["q-a", "q-gone"];
  saved.section_question_ids = [["q-a", "q-b"]];
  const card = (id, node_id) => ({ id, node_id, answer_type: "single", source: { exam_id: "p-1", type: "pyq", year: 2024 }, topic: { subject: MATHS_NAME, chapter: "Arithmetic", topic: "Percentage" } });
  const looked = M.recipeDraft(saved, MTS_TREE, BANK, "t", [card("q-a", "m-pct"), card("q-b", "m-ratio")]).draft;
  assert.deepEqual(looked.removed.map((r) => [r.id, r.node_id, !!r.unknown]), [["q-a", "m-pct", false]], "q-gone is not in the bank: nothing to leave out");
  assert.equal(M.drawableWith(looked, INDEX).removedInScope, 1, "and it comes off the count");
  assert.deepEqual(looked.preferRefs.map((r) => [r.id, r.node_id]), [["q-a", "m-pct"], ["q-b", "m-ratio"]], "the questions it had, where they sit");
  const blind = M.recipeDraft(saved, MTS_TREE, BANK, "t", null).draft;
  assert.deepEqual(blind.removed.map((r) => [r.id, !!r.unknown]), [["q-a", true], ["q-gone", true]], "kept for the server");
  assert.equal(M.drawableWith(blind, INDEX).removedInScope, 0, "but counted nowhere: where it sits is not known");
  assert.equal(blind.preferRefs, null);
  assert.equal(M.drawableWith({ ...blind, nodes: [], nodeInfo: {} }, INDEX).removedInScope, 0, "not even with everything picked");
});

await test("New questions on a small topic: Set up says how many can be new, and nothing promises different questions (R4)", () => {
  const card = (id) => ({ id, node_id: "r-mirror", answer_type: "single", source: { exam_id: "p-1", type: "pyq", year: 2024 }, topic: { subject: "Reasoning Ability and Problem Solving", chapter: "Non-verbal Reasoning", topic: "Mirror Images" } });
  const d = withTicks([MIRROR], { n: 4, nTouched: true });
  const saved = { ...savedTestOf(d, "t-small"), section_question_ids: [["q1", "q2", "q3"]] };
  const back = M.recipeDraft(saved, MTS_TREE, BANK, "t", ["q1", "q2", "q3"].map(card)).draft;
  assert.equal(view(back).drawable, 4);
  assert.equal(view(back).fresh, 1, "Mirror Images holds 4; the test had 3 of them");
  assert.equal(M.freshLine(1, 4, 4), "Only 1 of these 4 will be new — your topics hold 4.");
  assert.equal(M.freshLine(0, 7, 7), "None of these 7 will be new — your topics hold 7.");
  // One the student leaves out is not drawn: it is neither new nor old.
  const out = M.draftReducer(back, { type: "remove", ref: M.questionRef(card("q1")) });
  assert.equal(view(out).fresh, 1);
  assert.equal(view(out).drawable, 3);
  // Not known: no cards, a history filter the client cannot see through, or a test not built again.
  assert.equal(view(M.recipeDraft(saved, MTS_TREE, BANK, "t", null).draft).fresh, null);
  assert.equal(view({ ...back, filters: { ...back.filters, history: "wrong" } }).fresh, null);
  assert.equal(view(d).fresh, null);
});

await test("New questions with sections: each section draws from its own topics, so a full section repeats; Set up says how many (R4)", () => {
  const where = { "r-mirror": ["Reasoning Ability and Problem Solving", "Non-verbal Reasoning", "Mirror Images"], "m-pct": [MATHS_NAME, "Arithmetic", "Percentage"] };
  const card = (id, node_id) => ({ id, node_id, answer_type: "single", source: { exam_id: "p-1", type: "pyq", year: 2024 }, topic: { subject: where[node_id][0], chapter: where[node_id][1], topic: where[node_id][2] } });
  let d = switchOn(withTicks([MIRROR, PCT], { n: 12, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 4 });
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 8 });
  const had = [...[0, 1, 2, 3].map((i) => card(`q-m${i}`, "r-mirror")), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => card(`q-p${i}`, "m-pct"))];
  const back = { ...d, fromTest: "t-sec", preferNot: had.map((q) => q.id), preferRefs: had.map(M.questionRef) };
  assert.equal(view(back).n, 12);
  // Mirror Images holds 4 and the test had all 4: that section repeats them, whatever room Percentage has.
  assert.equal(view(back).fresh, 8, "4 + 8 asked: 0 new from Mirror Images, 8 from Percentage");
  assert.equal(M.freshLine(8, 12, null), "Only 8 of these 12 will be new.", "a section's reason, not the topics' total of 44");
  assert.equal(M.freshLine(0, 12, null), "None of these 12 will be new.");
  // Without sections the same picks can give 12 new: no line.
  const whole = M.draftReducer(back, { type: "setSections", sections: null, n: 12 });
  assert(view(whole).fresh >= 12, `one draw from both topics: ${view(whole).fresh}`);
});

await test("a name with no visible character is no name: the auto name is used and sent (R8); Hindi with a joiner keeps its name", () => {
  const ZWSP = String.fromCharCode(0x200b), ZWJ = String.fromCharCode(0x200d);
  assert.equal(M.hasVisible(ZWSP + ZWSP + " "), false);
  assert.equal(M.hasVisible(String.fromCharCode(0x3164)), false, "the Hangul filler");
  const hindi = "गणित" + ZWJ + "टेस्ट";
  assert.equal(M.hasVisible(hindi), true);
  const d = withTicks([MATHS], { n: 20, nTouched: true });
  const blank = M.draftReducer(d, { type: "setName", name: ZWSP + ZWSP });
  assert.equal(blank.nameTouched, false);
  assert.equal(view(blank).name, view(d).autoName);
  const named = M.draftReducer(d, { type: "setName", name: hindi });
  assert.equal(view(named).name, hindi, "a joiner inside real text stays");
  // A SECTION's name, the same rule: nothing visible falls back to its default; Hindi with a joiner is kept.
  assert.deepEqual(M.sectionNameInput(ZWSP + ZWJ, "Verbal Reasoning"), { name: "Verbal Reasoning", nameTouched: false }, "a pasted zero-width name is no name");
  assert.deepEqual(M.sectionNameInput(ZWSP + " " + String.fromCharCode(0x3164), "Analogy"), { name: "Analogy", nameTouched: false });
  assert.deepEqual(M.sectionNameInput(hindi, "Maths"), { name: hindi, nameTouched: true }, "Hindi with a joiner keeps its name");
});

await test("always-included questions a history filter hides still need their room: the test and its section hold at least its pins", () => {
  // The tree read with "Not seen before": Analogy has 2 left to draw, but 3 seen ones are always included.
  const shrink = { "r-analogy": 2, "r-verbal": 62, "r-sub": 125 };
  const UNSEEN = M.buildTreeIndex({ ...MTS_TREE, nodes: MTS_NODES.map((n) => (shrink[n.id] != null ? { ...n, n: shrink[n.id] } : n)) });
  const c = ctx({ index: UNSEEN });
  const pin3 = (d) => [0, 1, 2].reduce((x, i) => M.draftReducer(x, { type: "pin", ref: ref(`q-seen-${i}`, "r-analogy") }), d);
  const one = pin3(withTicks([ANALOGY], { n: 3, nTouched: true }));
  assert.equal(M.drawableWith(one, UNSEEN).value, 3, "custom_test__draw takes every pin: 3 can be drawn, not 2");
  assert.equal(view(one, c).n, 3);
  const two = M.draftReducer(pin3(withTicks([ANALOGY, PCT], { n: 10, nTouched: true })), { type: "setSections", sections: null });
  const on = M.draftReducer(two, { type: "setSections", sections: M.buildSections(two, c, 10) });
  const r = view(on, c).sections.find((x) => x.key === REASONING);
  assert.equal(r.pins, 3);
  assert(r.available >= 3, `its card offers room for its 3: ${r.available}`);
  assert(r.count >= 3, `and holds them: ${r.count}`);
});

// The owner's decision of 2026-12-09: with a history filter on, the server says which of the questions always
// included or left out the student has had (ct_had_before), and "of n available" is counted with its word.
/** Analogy as the tree reads it under a history filter: `left` of its 14 pass. */
const historyIndex = (left) => {
  const cut = 14 - left;
  const shrink = { "r-analogy": left, "r-verbal": 74 - cut, "r-sub": 137 - cut };
  return M.buildTreeIndex({ ...MTS_TREE, nodes: MTS_NODES.map((n) => (shrink[n.id] != null ? { ...n, n: shrink[n.id] } : n)) });
};
const marked = (d, { out = [], always = [] }) => {
  let x = d;
  for (const id of out) x = M.draftReducer(x, { type: "remove", ref: ref(id, "r-analogy") });
  for (const id of always) x = M.draftReducer(x, { type: "pin", ref: ref(id, "r-analogy") });
  return x;
};

await test("'Not seen before' with the server's word: a left-out question she has had takes nothing off, one always included that she has had goes on top", () => {
  // She has had 5 of Analogy's 14: the tree, read with the filter, says 9.
  const UNSEEN = historyIndex(9);
  const filters = { ...M.EMPTY_FILTERS, history: "unseen" };
  const d = marked(withTicks([ANALOGY], { filters, n: 5, nTouched: true }), { out: ["q-had-1", "q-had-2", "q-new-1"], always: ["q-had-3", "q-new-2"] });
  // The database: 9 not seen, minus the 1 left out among them (q-new-1), plus the 1 always included from outside them (q-had-3) = 9.
  const before = M.drawableWith(d, UNSEEN);
  assert.equal(before.value, 6, "the server not asked: all five count as inside, 9 − 3 (as it was before the function existed)");
  const had = M.hadFrom({ asked: ["q-had-1", "q-had-2", "q-had-3", "q-new-1", "q-new-2"], seen: ["q-had-1", "q-had-2", "q-had-3"], wrong: [] });
  const KNOWN = M.withHad(UNSEEN, had);
  const now = M.drawableWith(d, KNOWN);
  assert.equal(now.removedInScope, 1, "only the left-out question she has not had comes off");
  assert.deepEqual(now.pinsOut.map((p) => p.id), ["q-had-3"], "the always-included one she has had is on top of the 9");
  assert.equal(now.value, 9, "the database's number");
  const v = view(d, ctx({ index: KNOWN }));
  assert.equal(v.drawable, 9, "what the screen shows as available");
  assert.equal(v.bounds.max, 9, "and the most she can ask for");
  // The tree is untouched by the word: the same rows, the same counts.
  assert.equal(KNOWN.rows, UNSEEN.rows);
  assert.equal(M.matchCount(KNOWN, d.nodes, d.nodeInfo), 9);
});

await test("'Got wrong before' with the server's word: only a question she last got wrong is inside", () => {
  // She last got 4 of Analogy's 14 wrong.
  const WRONG = historyIndex(4);
  const filters = { ...M.EMPTY_FILTERS, history: "wrong" };
  const d = marked(withTicks([ANALOGY], { filters, n: 3, nTouched: true }), { out: ["q-wrong-1", "q-right-1", "q-never-1"], always: ["q-wrong-2", "q-never-2"] });
  // The database: 4 − the 1 left out among them (q-wrong-1) + the 1 always included from outside them (q-never-2) = 4.
  assert.equal(M.drawableWith(d, WRONG).value, 2, "the server not asked: 4 − 3 = 1, held up to her 2 always included");
  const had = M.hadFrom({
    asked: ["q-wrong-1", "q-right-1", "q-never-1", "q-wrong-2", "q-never-2"],
    seen: ["q-wrong-1", "q-right-1", "q-wrong-2"],
    wrong: ["q-wrong-1", "q-wrong-2"],
  });
  const now = M.drawableWith(d, M.withHad(WRONG, had));
  assert.equal(now.removedInScope, 1, "q-wrong-1 alone");
  assert.deepEqual(now.pinsOut.map((p) => p.id), ["q-never-2"], "one she never had is outside 'Got wrong before'");
  assert.equal(now.value, 4);
});

await test("the server's word reaches the section cards too, and is used only for the questions it was asked about, only with a history filter on", () => {
  const UNSEEN = historyIndex(9);
  const filters = { ...M.EMPTY_FILTERS, history: "unseen" };
  const had = M.hadFrom({ asked: ["q-had-1", "q-had-2", "q-had-3", "q-new-1", "q-new-2"], seen: ["q-had-1", "q-had-2", "q-had-3"], wrong: [] });
  const KNOWN = M.withHad(UNSEEN, had);
  const two = marked(withTicks([ANALOGY, PCT], { filters, n: 10, nTouched: true }), { out: ["q-had-1", "q-had-2", "q-new-1"], always: ["q-had-3", "q-new-2"] });
  const cards = (index) => view(M.draftReducer(two, { type: "setSections", sections: M.buildSections(two, ctx({ index }), 10) }), ctx({ index })).sections;
  assert.equal(cards(UNSEEN).find((x) => x.key === REASONING).available, 6, "not asked: 9 − 3");
  assert.equal(cards(KNOWN).find((x) => x.key === REASONING).available, 9, "asked: 9 − 1 + 1, the section's real size");
  assert.equal(cards(KNOWN).find((x) => x.key === MATHS).available, cards(UNSEEN).find((x) => x.key === MATHS).available, "the other section is untouched");

  // Asked about one question only (the others were marked a moment ago and their answer is on its way).
  const part = M.withHad(UNSEEN, M.hadFrom({ asked: ["q-had-1"], seen: ["q-had-1"], wrong: [] }));
  const one = marked(withTicks([ANALOGY], { filters, n: 5, nTouched: true }), { out: ["q-had-1", "q-had-2", "q-new-1"], always: ["q-had-3", "q-new-2"] });
  assert.equal(M.drawableWith(one, part).removedInScope, 2, "q-had-1 is known to be outside; the two not asked about count as inside");
  assert.equal(M.drawableWith(one, part).pinsOut.length, 0);
  // The same under "Got wrong before": a question not asked about is not "never got wrong". It counts as inside, as it did.
  const gotWrong = { ...one, filters: { ...M.EMPTY_FILTERS, history: "wrong" } };
  const partWrong = M.withHad(historyIndex(4), M.hadFrom({ asked: ["q-had-1"], seen: ["q-had-1"], wrong: [] }));
  assert.equal(M.drawableWith(gotWrong, partWrong).removedInScope, 2, "q-had-1 she got right: outside; the two not asked about still count as inside");
  assert.equal(M.drawableWith(gotWrong, partWrong).pinsOut.length, 0, "and no always-included question is called outside before the server has said");

  // No history filter: the tree counts every question, and the word is not consulted.
  const plain = { ...one, filters: M.EMPTY_FILTERS };
  assert.equal(M.drawableWith(plain, M.withHad(INDEX, had)).removedInScope, 3);
  assert.equal(M.drawableWith(plain, M.withHad(INDEX, had)).value, M.drawableWith(plain, INDEX).value);
});

await test("no reply, a refusal, or a reply missing a list is 'cannot say' — never 'none of them'", () => {
  assert.equal(M.hadFrom(null), null);
  assert.equal(M.hadFrom(undefined), null);
  assert.equal(M.hadFrom({ ok: false, reason: "not_enabled" }), null);
  assert.equal(M.hadFrom({ asked: ["a"], seen: ["a"] }), null, "no `wrong` list: an older shape");
  assert.equal(M.hadFrom({ seen: [], wrong: [] }), null, "no `asked` list: nothing says which questions it is about");
  assert.equal(M.withHad(INDEX, null), INDEX, "and the index is then the very same one");
  assert.equal(M.withHad(INDEX, undefined), INDEX);
  const had = M.hadFrom({ asked: ["a", "b"], seen: ["a"], wrong: [] });
  assert.deepEqual([[...had.asked], [...had.seen], [...had.wrong]], [["a", "b"], ["a"], []]);
  assert.equal(M.withHad(INDEX, had).had, had);
});

await test("unticking an exam takes the questions always included from it out of the test, says so, and Undo brings them back (R9)", () => {
  const two = M.newDraft("t", { categories: ["ssc-mts", "ssc-cgl"], language: "en" });
  const mts = ref("q-mts", "r-analogy", { category: "ssc-mts" });
  const cgl = ref("q-cgl", "c-analogy", { category: "ssc-cgl" });
  let d = M.draftReducer(two, { type: "pin", ref: mts });
  d = M.draftReducer(d, { type: "pin", ref: cgl });
  assert.equal(M.refCategory(cgl, TWO_EXAMS, {}), "ssc-cgl");
  assert.equal(M.refCategory(ref("q-raw", "c-syl"), TWO_EXAMS, {}), "ssc-cgl", "from where it sits when the ref does not say");
  const after = M.draftReducer(d, { type: "setCategories", categories: ["ssc-mts"], language: "en", drop: ["q-cgl"], label: "SSC CGL" });
  assert.deepEqual(after.pins.map((p) => p.id), ["q-mts"]);
  assert.equal(after.lastChange?.label, "SSC CGL", "an Undo stub for it");
  const undone = M.draftReducer(after, { type: "undo" });
  assert.deepEqual(undone.pins.map((p) => p.id), ["q-mts", "q-cgl"]);
  assert.deepEqual(undone.categories, ["ssc-mts", "ssc-cgl"]);
});

await test("sections off keeps the size the cards showed, not the counts stored before questions were left out (R1)", () => {
  let d = switchOn(withTicks([PCT, ERRORS], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: ENGLISH, count: 5 });
  d = leaveOut(d, "m-pct", 37);
  const shown = totalOf(d);
  assert.equal(shown, 8, "Maths shows the 3 it has left, English its 5");
  const op = M.removeSection(d, ctx(), MATHS, ENGLISH);
  assert.deepEqual([op.off, op.n], [true, shown]);
  const off = M.draftReducer(d, { type: "setSections", sections: null, n: op.n });
  assert.equal(view(off).n, shown, "How many says 8, as Total did");
  // The switch: the provider passes the size it shows.
  const switched = M.draftReducer(d, { type: "setSections", sections: null, n: view(d).n });
  assert.equal(view(switched).n, shown);
});

/** Step 1 changed with the sizes the cards showed just before (as BuilderProvider passes them). */
const repickShown = (d, mkeys, c = ctx()) => {
  const shown = M.shownSizes(d, view(d, c));
  const sel = tick(mkeys, { nodes: d.nodes, nodeInfo: d.nodeInfo }, c.index);
  const r = M.reconcileDraft({ ...d, ...sel }, c, true, shown);
  invariant(r.draft, c, r.messages.join(" "));
  return r;
};

await test("a change of picks that turns sections off keeps the size the cards showed; 'Only n now' only below it (R1)", () => {
  let d = switchOn(withTicks([PCT, ANALOGY], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 2 });
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 12 });
  d = leaveOut(d, "r-analogy", 9);
  assert.equal(totalOf(d), 7, "Maths 2, Reasoning shows the 5 it has left");
  const r = repickShown(d, [ANALOGY]);
  assert.equal(r.draft.sections, null);
  assert.equal(view(r.draft).n, 7, "How many says 7, as Total did (was 14: the 12 typed before 9 were left out)");
  assert.deepEqual(r.messages, ["Sections are off — your picks now hold one topic."], "no 'Only' line: the test did not shrink");
  // Below the shown size the existing sentence still says it: Mirror Images holds 4.
  let m = switchOn(withTicks([PCT, MIRROR], { n: 10, nTouched: true }));
  const shrunk = repickShown(m, [PCT]);
  assert.equal(view(shrunk.draft).n, 4);
  assert.deepEqual(shrunk.messages, ["Sections are off — your picks now hold one topic.", "Only 4 questions now — set to 4."]);
});

await test("a skipped or cut-down card does not bring back its hidden count when a later pick gives it questions (R1)", () => {
  // Skipped: every Analogy question left out; ticking Coding-Decoding gives Reasoning questions again.
  let d = switchOn(withTicks([PCT, ANALOGY], { n: 14, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 7 });
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 7 });
  d = leaveOut(d, "r-analogy", 14);
  assert.equal(totalOf(d), 7, "Reasoning is skipped: Total 7");
  const r = repickShown(d, [CODING]);
  assert.equal(totalOf(r.draft), 7, "the test stays 7 (was 14: the stored 7 came back)");
  assert(sec(r.draft, REASONING).count > 0, "Reasoning takes its share");
  assert.deepEqual(r.messages, ["Reasoning Ability and Problem Solving was added as Section 2."]);
  // Cut down: 12 typed, 5 shown after 9 were left out; a new topic does not bring the 12 back.
  let c = switchOn(withTicks([PCT, ANALOGY], { n: 19, nTouched: true }));
  c = M.draftReducer(c, { type: "setSectionCount", key: MATHS, count: 7 });
  c = M.draftReducer(c, { type: "setSectionCount", key: REASONING, count: 12 });
  c = leaveOut(c, "r-analogy", 9);
  assert.equal(totalOf(c), 12);
  const grown = repickShown(c, [CODING]);
  assert.deepEqual([sec(grown.draft, MATHS).count, sec(grown.draft, REASONING).count], [7, 5], "each card keeps what it showed");
  assert.deepEqual(grown.messages, []);
  // Sizes read from other sections (a later reshape) are not used: the stored counts stand in.
  const stale = { ...M.shownSizes(c, view(c)), sections: { ...c.sections } };
  const sel = tick([CODING], { nodes: c.nodes, nodeInfo: c.nodeInfo }, ctx().index);
  assert.equal(totalOf(M.reconcileDraft({ ...c, ...sel }, ctx(), true, stale).draft), 19);
});

await test("the student's own sections switched off by a change of picks keep the size the cards showed (R1)", () => {
  let d = switchOn(withTicks([PCT, ANALOGY, CODING], { n: 30, nTouched: true }));
  // Coding-Decoding moved in with Maths: the sections are the student's own now.
  d = apply(d, M.moveLine(d, ctx(), L(REASONING, CODING), MATHS));
  assert.ok(d.sections.own, "own sections");
  const [first, second] = d.sections.list.map((s) => s.key);
  d = M.draftReducer(d, { type: "setSectionCount", key: first, count: 20 });
  d = M.draftReducer(d, { type: "setSectionCount", key: second, count: 12 });
  d = leaveOut(d, "r-analogy", 9);
  assert.equal(totalOf(d), 25, "20, and the 5 Analogy has left of the 12 typed");
  const r = repickShown(d, [ANALOGY]);
  assert.equal(r.draft.sections, null, "one section left: sections are off");
  assert.equal(view(r.draft).n, 25, "How many says 25, as Total did (was 32: the 12 typed before 9 were left out)");
});

await test("the app's sections rebuilt for new picks start from the size the cards showed (R1)", () => {
  let d = switchOn(withTicks([PCT, ANALOGY], { n: 20, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 8 });
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 12 });
  d = leaveOut(d, "r-analogy", 9);
  assert.equal(totalOf(d), 13, "Maths 8, Reasoning shows the 5 it has left");
  // Percentage out, Paper Folding in: one subject of two chapters, so the sections are made again.
  const r = repickShown(d, [PCT, FOLD]);
  assert.ok(r.messages.includes("Sections were rebuilt for your new picks."), r.messages.join(" | "));
  assert.equal(totalOf(r.draft), 13, "the test stays 13 (was 20: the 12 typed before 9 were left out)");
});

await test("with the app's sections, a card that can no longer hold what it showed says so (R1: never a silent shrink)", () => {
  // Was: Maths 11 + Reasoning 7, a Maths topic taken out, Maths 4 and the test 11, with no word.
  let d = switchOn(withTicks([PCT, ANALOGY, MIRROR], { n: 23, nTouched: true }));
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 5 });
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 18 });
  assert.equal(totalOf(d), 23);
  const r = repickShown(d, [ANALOGY]);
  assert.deepEqual([sec(r.draft, MATHS).count, sec(r.draft, REASONING).count], [5, 4], "Mirror Images holds 4");
  assert.deepEqual(r.messages, ["Only 4 questions in Section 2 now — set to 4."]);
  // A card that still holds what it showed says nothing.
  const fine = repickShown(M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 4 }), [ANALOGY]);
  assert.deepEqual(fine.messages, []);
  // Sizes not known from the screen: the stored count is not what the student saw, so nothing is claimed.
  const sel = tick([ANALOGY], { nodes: d.nodes, nodeInfo: d.nodeInfo }, ctx().index);
  assert.deepEqual(M.reconcileDraft({ ...d, ...sel }, ctx(), true).messages, []);
});

await test("a skipped section's topics are not saved with the test, so New questions brings back the sections it had", () => {
  // Owner's ruling, 2026-12-06. Was: the skipped section's topics came back folded into a neighbour ("Tenses + GA").
  // Three subjects, a section each; every Mirror Images question left out, so Reasoning is skipped.
  let d = switchOn(withTicks([PCT, MIRROR, ERRORS], { n: 15, nTouched: true }));
  d = leaveOut(d, "r-mirror", 4);
  const v = view(d);
  assert.deepEqual(v.sections.map((s) => [s.key, s.count > 0]), [[MATHS, true], [REASONING, false], [ENGLISH, true]], "Reasoning has nothing left to ask");
  assert.ok(v.sections[1].skippedLine, "and its card says it is skipped, as before: nothing changes on the screen");
  const plan = planOf(d);
  assert.equal(plan.sections.length, 2, "two sections are sent");
  const input = M.toCreateInput(d, plan);
  const held = [...new Set(plan.sections.flatMap((s) => s.nodes))];
  assert.deepEqual(input.scope.nodes, held, "saved with what the sent sections hold");
  assert.deepEqual([M.toScope(d).nodes.includes("r-mirror"), input.scope.nodes.includes("r-mirror")], [true, false], "Mirror Images is ticked on the screen, and not saved as part of the test");
  assert.equal(input.removed.length, 4, "her Leave out choices are saved all the same");
  // New questions: looked up as the page does, then the builder's recheck (which used to fold the topic into a neighbour).
  const saved = savedTestOf(d, "t-skip");
  saved.recipe.removed = input.removed;
  const cards = input.removed.map((id) => ({ id, node_id: "r-mirror", answer_type: "single", source: { exam_id: "p-1", type: "pyq", year: 2024 }, topic: { subject: "Reasoning Ability and Problem Solving", chapter: "Non-verbal Reasoning", topic: "Mirror Images" } }));
  const back = M.recipeDraft(saved, MTS_TREE, BANK, "t", cards);
  assert.deepEqual(back.messages, []);
  const settled = M.reconcileDraft(back.draft, ctx(), true);
  invariant(settled.draft);
  assert.deepEqual(settled.messages, [], "nothing to say: nothing moved");
  assert.deepEqual(planOf(settled.draft).sections, plan.sections, "the same two sections, with the same names and topics, are sent again");
  assert.deepEqual(view(settled.draft).sections.map((s) => s.name), plan.sections.map((s) => s.name), "and no third card comes back");
  // No section skipped: the ticks are sent exactly as they are.
  const whole = switchOn(withTicks([PCT, MIRROR, ERRORS], { n: 15, nTouched: true }));
  assert.equal(planOf(whole).nodes, undefined);
  assert.deepEqual(M.toCreateInput(whole, planOf(whole)).scope, M.toScope(whole));
  // One section left to send (the others skipped): it is sent alone, and saved with its own topics only.
  let lone = switchOn(withTicks([PCT, MIRROR], { n: 10, nTouched: true }));
  lone = leaveOut(lone, "r-mirror", 4);
  const lonePlan = planOf(lone);
  assert.equal(lonePlan.sections.length, 1);
  assert.deepEqual(M.toCreateInput(lone, lonePlan).scope.nodes, lonePlan.sections[0].nodes);
});

await test("a count the student typed on a card they did not touch is not changed by a Move elsewhere (R1)", () => {
  let d = switchOn(withTicks([PCT, RATIO, ANALOGY, HISTORY], { n: 30, nTouched: true }));
  d = leaveOut(d, "m-pct", 39);
  d = M.draftReducer(d, { type: "setSectionCount", key: REASONING, count: 7 });
  const size = totalOf(d);
  const ga = sec(d, GA).count;
  const op = M.moveLine(d, ctx(), L(MATHS, PCT), M.NEW_SECTION);
  const after = apply(d, op);
  assert.equal(sec(after, REASONING).count, 7, "Reasoning keeps the 7 typed into it");
  assert.equal(sec(after, GA).count, ga, "General Awareness, with the most room, was not touched either: what the new section cannot hold goes back to Maths");
  assert.equal(totalOf(after), size, "and the test its size");
});

await test("the picks change under the student's own sections: a count that cannot stand says so on Set up (UX 11.2)", () => {
  let d = switchOn(withTicks([PCT, ANALOGY, HISTORY], { n: 30, nTouched: true }));
  d = apply(d, M.moveLine(d, ctx(), L(REASONING, ANALOGY), MATHS));
  d = M.draftReducer(d, { type: "setSectionCount", key: MATHS, count: 50 });
  const r = repick(d, [ANALOGY]);
  assert.equal(sec(r.draft, MATHS).count, 40, "Percentage alone holds 40");
  assert(r.messages.includes("Only 40 questions in Section 1 now — set to 40."), `said: ${r.messages.join(" | ")}`);
});

await test("a card keeps its subject's name only while it holds more than half of it (R7)", () => {
  const R_NAME = "Reasoning Ability and Problem Solving";
  let d = switchOn(withTicks([MATHS, REASONING], { n: 40, nTouched: true }));
  const one = apply(d, M.moveLine(d, ctx(), L(REASONING, ANALOGY), MATHS));
  assert.equal(sec(one, REASONING).name, R_NAME, "123 of 137 left: still Reasoning");
  d = apply(d, M.moveLine(d, ctx(), L(REASONING, VERBAL), MATHS));
  assert.notEqual(sec(d, REASONING).name, R_NAME, "Non-verbal and Logical, 63 of 137, are not Reasoning any more");
  assert.equal(sec(d, REASONING).name, "Non-verbal… + Logical Reasoning", "named by what it holds");
});

await test("every section at 1: a new section adds one and its card says the test grew (UX 11.8)", () => {
  let d = switchOn(withTicks([PCT, RATIO, ERRORS], { n: 2, nTouched: true }));
  const r = M.moveLine(d, ctx(), L(MATHS, PCT), M.NEW_SECTION);
  d = apply(d, r);
  assert.equal(totalOf(d), 3);
  assert.equal(r.counts[r.focus.section], "Your test is now 3 questions: no other section had one to spare.");
});

await test("a timer for each section that cannot be sent is not promised: one timer, and the editor says why (R2)", () => {
  const tight = ctx({ bank: { ...BANK, limits: { ...LIMITS, max_minutes: 2 } } });
  let d = switchOn(withTicks([PCT, ANALOGY, HISTORY], { n: 3, nTouched: true }), tight);
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  const v = view(d, tight);
  assert.equal(v.eachTimer, false, "three sections need 3 min; the most is 2");
  assert.equal(v.sectionsEditor.timerNote, "Too many sections for a timer each (2 min is the most), so your test has one timer.");
  assert.equal(v.sectionsEditor.orderLine, null);
  const plan = planOf(d, tight);
  assert.deepEqual([plan.timing.kind, plan.timing.seconds], ["total", 120]);
  assert(plan.sections.every((s) => s.seconds == null), "no section clocks sent");
});

await test("a clock set by hand that had to give a minute says so under it", () => {
  const sixty = ctx({ bank: { ...BANK, limits: { ...LIMITS, max_minutes: 60 } } });
  let d = switchOn(withTicks([PCT, RATIO, ERRORS], { n: 30, nTouched: true }), sixty);
  d = M.draftReducer(d, { type: "setSectionTiming", timing: "sections" });
  d = M.draftReducer(d, { type: "setSectionMinutes", key: MATHS, minutes: 30 });
  d = M.draftReducer(d, { type: "setSectionMinutes", key: ENGLISH, minutes: 30 });
  d = apply(d, M.moveLine(d, sixty, L(MATHS, PCT), M.NEW_SECTION), sixty);
  const v = view(d, sixty);
  assert(v.minutes <= 60, `within the limit: ${v.minutes}`);
  const lines = v.sections.map((s) => s.minutesLine).filter(Boolean);
  assert.equal(lines.length, 1, `one card says it: ${JSON.stringify(v.sections.map((s) => [s.key, s.minutes, s.minutesLine]))}`);
  assert(/^Set to [0-9]+ min: the sections can have 60 min in all[.]$/.test(lines[0]), lines[0]);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
