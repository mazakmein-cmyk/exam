/**
 * CREATE CUSTOM TEST WITH AI — THE CONVERSATION'S RULES, THE HAND-OFF, askDraft
 *
 * Run with: node src/__tests__/ct-ask-rules.test.mjs
 *
 * The pure library of the window, with no screen and no network: readings are
 * built by hand (the reader is another builder's), and whole conversations are
 * walked through ask/talk.ts, ask/spec.ts and ask/handoff.ts; askDraft
 * (quick.ts) is driven with real trees from the PGlite world and its draft is
 * sent to the real custom_test_create.
 *
 *   [1] spec.ts      emptySpec; replace / add / remove topics (a removal inside a
 *                    picked parent splits it); all and except; split picks its
 *                    rows; the count kinds, delta (+5 / −5 / floor 1 / on "all");
 *                    "a typed number or time is never replaced by a default";
 *                    a time follows the number unless typed; the clearing
 *                    rules; years; a new exam starts its topics again; the
 *                    clamps (Only N / the limits / which one wins); one undo step
 *   [2] the six examples of plan section 2, start to finish
 *   [3] rule 1: every default, and the order of the questions
 *   [4] second misses; "Which exam?" never takes a default
 *   [5] the five-answer limit and its three exceptions; sizes trimmed to what
 *       the topics hold; "fits 30 min"; the unit question's answers
 *   [6] Only N, add_all, the limit lines, and which one wins
 *   [7] filters: a filter that leaves nothing, years partly matched, the
 *       filtered counts asked for before the summary
 *   [8] not_found, choose ("Which one?"), unclear, left-over words
 *   [9] the early endings: distress shows nothing else, stress and the
 *       short test (one_subject), personal, off topic, cannot-do, exam missing,
 *       exam not settled (the kept message is read again)
 *  [10] replies to the open question (contract 7.4); undo; per-subject and
 *       per-topic numbers
 *  [11] plan 18: the failure lines, the once-only limit lines, Log in, the
 *       test limit; the phone's tally keys and noteKeys
 *  [12] handoff.ts: the hand-off spec (rows, except, filters, n, every time
 *       kind, mode, split only when the sections hold it, lines); storage:
 *       the spec, the 15-minute guest note, the privacy flag
 *  [13] askDraft on real trees from the PGlite world: rows, a row the tree
 *       lacks, except, filters, every time kind, split into sections, quick
 *       "ask" / "ask-ai", the null cases, toScope / toCreateInput, and the real
 *       custom_test_create taking it
 *  [14] the checks bite: each mutant below is run in a child process and must
 *       make this suite fail (skipped inside a child, or when CT_MUTATE is set
 *       by hand)
 *  [15] (review) a hostile second pass, conversations in odd orders: undo after
 *       a default / a tap / "koi bhi"; the short test answered by "haan" / "sab"
 *       / "koi bhi"; "Which one?" answered by typing; an older question's
 *       answer tapped later; everything less every subject; Skip with a part
 *       waiting; the number asked coming back with more topics (and never after
 *       a new one); "They are mixed" with the final count; per-topic numbers
 *       before the topics; counts of one exam never read for another; undo
 *       across an exam (examFor); a topic tap with no exam; the test limit
 *       mid-chat; "haan" after the exams of exam_missing; add_all's count under
 *       the filters; a reply that fits nothing; distress alone; "Which exam?"
 *       against every other reply; five answers when extras pile up; the unit
 *       answer over the limit; add_all at the admin's limits; the stress path
 *       with no exam; another exam named mid-way; no worded line says "I".
 *       In [13]: a tree that changed, a split a section no longer holds, except
 *       with rows gone, time kinds at the limits, a name under two subjects,
 *       and one whole conversation stored, read back, drafted and created.
 *       The (review) mutants in [14] put each defect back.
 *  [17] (integration) the polish list, the reading side, with the real reader
 *       (read.ts, tidy.ts): a bare request ("ek test banao") as the first
 *       message gets the topics question alone, and keeps its two lines as a
 *       miss, beside the card or after Gemini's "unclear"; "2023 shift 2 wala
 *       paper" shows the same from the phone and through Gemini's reply
 *       (contract 13.61); "Could not understand '12th'". Its mutants in [14]
 *       carry `fails`: the named test that must fail (a child prints
 *       "FAILED: name" for each failed test).
 *  [18] (review 2b) a hostile second pass, the reading side in the
 *       conversation: a message that reads to nothing is a bare request only
 *       when every word is a filler ("?", "nahi", "sawal no 4" keep their two
 *       lines); every cannot-do code alone and in pairs, with each other part,
 *       read by the phone, by Gemini's reply and through the merge, shows the
 *       same line by line ("other" adds its line only); R2 through Gemini's
 *       reply (the merged ending settles the exam named, with Undo; distress
 *       does not). Its mutants in [14] carry `fails`.
 *  [19] (integration 2) all the left-over phrases of one message in ONE
 *       "Could not understand …" line (contract 13.74): one phrase as before,
 *       two and three joined with "and", four or more end "and other words",
 *       each phrase once; after the cannot-do lines; none through Gemini's
 *       reading. Two mutants in [14] with `fails`.
 *  [20] (final review) the message kept while "Which exam?" is open: the
 *       exam typed by name reads it, "ok" / "haan" never replace it, a part
 *       of it is read after it, an exam settled underneath keeps it too, a
 *       message AI reading read stays on the phone; one Undo after the exam's
 *       tap or name goes back to "Which exam?" with it still kept; "again"
 *       with no saved test (F-1). T-3 (the same number again) is in [5], T-5
 *       (the failure tail) in [11]. Their mutants in [14] carry `fails`.
 *       (loose ends, L-1) the short test tapped while messages are kept lets
 *       go of them (with an exam settled it goes on at once; with none,
 *       "Which exam?"); Undo after that tap brings them back. (loose ends,
 *       L-4) the same message twice in a row is kept once, with the stricter
 *       flags of the two; a copy with another message between is kept.
 *
 * CT_MUTATE: a JSON list of {"file": "ask/talk.ts", "find": "...", "replace":
 * "..."} rewrites applied in memory to the bundled source; each "find" must be
 * there. The modules are bundled in memory by esbuild (nothing written).
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const HERE = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(HERE), "../..");
const require = createRequire(resolve(ROOT, "package.json"));
const CHILD = process.env.CT_ASK_CHILD === "1";
const QUIET = CHILD;

const { build } = require("esbuild");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    if (!QUIET) console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    if (!QUIET) console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    // (integration) A child names the tests that failed, so a mutant in [14] can require a named one.
    else console.log(`FAILED: ${name}`);
    failed++;
  }
}
const section = (t) => !QUIET && console.log(`\n${t}`);

// ─── Load the real modules ──────────────────────────────────────────────────
const entry = `
export * from "@/lib/customTests/ask/spec";
export * from "@/lib/customTests/ask/talk";
export * from "@/lib/customTests/ask/handoff";
export * as COPY from "@/lib/customTests/ask/copy";
export * from "@/lib/customTests/ask/types";
export { offerLabel } from "@/lib/customTests/ask/copy";
export { askDraft } from "@/lib/customTests/quick";
export { buildTreeIndex, rowState } from "@/lib/customTests/tree";
export { toScope, toCreateInput } from "@/lib/customTests/draft";
export { deriveBuilder, createPlan, suggestedMinutes } from "@/lib/customTests/setup";
export { readMessage, readReply, mergeReadings } from "@/lib/customTests/ask/read";
export { tidy } from "@/lib/customTests/ask/tidy";
export { buildOutline } from "@/lib/customTests/ask/outline";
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
        const fs = require("node:fs");
        for (const m of mutations) {
          const text = fs.readFileSync(resolve(ROOT, "src/lib/customTests", m.file), "utf8").replace(/\r\n/g, "\n");
          if (!text.includes(m.find)) throw new Error(`CT_MUTATE: "${m.find}" is not in ${m.file}`);
        }
        b.onLoad({ filter: /src[\\/]lib[\\/]customTests[\\/].*\.ts$/ }, async (args) => {
          let text = fs.readFileSync(args.path, "utf8").replace(/\r\n/g, "\n");
          for (const m of mutations) {
            if (!args.path.replace(/\\/g, "/").endsWith(`/customTests/${m.file}`)) continue;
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
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const supabase = {};", loader: "js" }));
      },
    },
  ],
});
const M = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const C = M.COPY;

// ─── A tree that looks like SSC MTS, and one like JEE Main ──────────────────
const N = (id, parent, level, name, key, n, category) => ({ id, parent, level, name, key, category, n });
const MTS = "ssc-mts";
const JEE = "jee-main";
const MTS_TREE = {
  ok: true,
  total: 672,
  untagged: 18,
  nodes: [
    N("m", null, 2, "Numerical and Mathematical Ability", "numerical and mathematical ability", 180, MTS),
    N("m-ar", "m", 3, "Arithmetic", "arithmetic", 120, MTS),
    N("m-pct", "m-ar", 4, "Percentage", "percentage", 5, MTS),
    N("m-pl", "m-ar", 4, "Profit and Loss", "profit and loss", 4, MTS),
    N("m-tw", "m-ar", 4, "Time and Work", "time and work", 111, MTS),
    N("m-men", "m", 3, "Mensuration", "mensuration", 60, MTS),
    N("r", null, 2, "Reasoning Ability and Problem Solving", "reasoning ability and problem solving", 137, MTS),
    N("r-vr", "r", 3, "Verbal Reasoning", "verbal reasoning", 37, MTS),
    N("r-ns", "r-vr", 4, "Number Series", "number series", 12, MTS),
    N("r-an", "r-vr", 4, "Analogy", "analogy", 25, MTS),
    N("r-nv", "r", 3, "Non Verbal Reasoning", "non verbal reasoning", 100, MTS),
    N("g", null, 2, "General Awareness", "general awareness", 168, MTS),
    N("e", null, 2, "English Language and Comprehension", "english language and comprehension", 169, MTS),
  ],
  facets: {
    paper_types: [{ v: "pyq", n: 672 }],
    years: [{ v: 2023, n: 300 }, { v: 2024, n: 372 }],
    answer_types: [{ v: "single", n: 600 }, { v: "numeric", n: 72 }],
    papers: [],
    history: { unseen: 600, wrong: 0 },
  },
};
const JEE_TREE = {
  ok: true,
  total: 750,
  untagged: 0,
  nodes: [
    N("p", null, 2, "Physics", "physics", 300, JEE),
    N("p-mech", "p", 3, "Mechanics", "mechanics", 300, JEE),
    N("c", null, 2, "Chemistry", "chemistry", 200, JEE),
    N("x", null, 2, "Mathematics", "mathematics", 250, JEE),
  ],
  facets: { paper_types: [{ v: "pyq", n: 750 }], years: [{ v: 2024, n: 750 }], answer_types: [{ v: "single", n: 700 }, { v: "numeric", n: 50 }], papers: [], history: { unseen: 750, wrong: 3 } },
};
const MTS_EXAM = { category: MTS, name: "SSC MTS", language: "en" };
const JEE_EXAM = { category: JEE, name: "JEE Main", language: "en" };
const MTS_INDEX = M.buildTreeIndex(MTS_TREE);
const JEE_INDEX = M.buildTreeIndex(JEE_TREE);
const LIMITS = { max_questions: 100, max_minutes: 300 };
const ctxMts = (over = {}) => ({ exams: [MTS_EXAM, JEE_EXAM], index: MTS_INDEX, facets: MTS_TREE.facets, limits: LIMITS, pace: 81, ...over });
const ctxJee = (over = {}) => ({ exams: [MTS_EXAM, JEE_EXAM], index: JEE_INDEX, facets: JEE_TREE.facets, limits: LIMITS, pace: 144, ...over });

const rowOf = (index, name) => {
  for (const r of index.rows.values()) if (r.name === name) return { mkey: r.mkey, name: r.name };
  throw new Error(`no row ${name}`);
};
const MT = (name) => rowOf(MTS_INDEX, name);
const MATHS = "Numerical and Mathematical Ability";
const REASONING = "Reasoning Ability and Problem Solving";
const GA = "General Awareness";
const ENGLISH = "English Language and Comprehension";

/** A reading, as either reader hands it over. */
const R = (over = {}) => ({
  by: "phone",
  intent: "build",
  ending: null,
  change: {},
  unsupported: [],
  not_found: [],
  choose: null,
  leftover: [],
  bare_number: null,
  small_time: null,
  reply: null,
  ...over,
});
const topics = (names, change = "replace", index = MTS_INDEX) => ({ topics: { change, all: false, rows: names.map((n) => rowOf(index, n)), except: [] } });
const Q = (n, by = "student") => ({ questions: { kind: "number", n, by } });
const MIN = (value) => ({ time: { kind: "total_minutes", value, by: "student" } });

const start = (ctx = ctxMts(), preset = MTS_EXAM) => M.startTalk(ctx, preset);
const CHANGE_KEYS = ["exam", "topics", "split", "per_pick", "questions", "time", "mode", "history", "paper_type", "years", "answer_type"];
/** One message. Change keys may be given at the top level: they go into `change`. */
function say(st, over, ctx = ctxMts(), ai = { kind: "phone" }, text = "typed") {
  const reading = { change: { ...(over.change ?? {}) } };
  for (const [k, v] of Object.entries(over)) {
    if (CHANGE_KEYS.includes(k)) reading.change[k] = v;
    else if (k !== "change") reading[k] = v;
  }
  return M.talk(st, { kind: "reading", reading: R(reading), text, ai }, ctx);
}
const tap = (st, offers, ctx = ctxMts()) => M.talk(st, { kind: "tap", offers: Array.isArray(offers) ? offers : [offers] }, ctx);
const labels = (view) => (view.question?.offers ?? []).map((o) => M.offerLabel(o));
const extraLabels = (view) => view.extras.map((o) => M.offerLabel(o));
const sugg = (n, pace = 81) => M.suggestedMinutes(n, pace, 300);
/** A walk: chain steps, returning the last { state, view }. */
function walk(first, ...steps) {
  let cur = first;
  for (const s of steps) cur = s(cur.state);
  return cur;
}

// ─── [1] spec.ts ────────────────────────────────────────────────────────────
section("[1] spec.ts");

await test("emptySpec knows nothing; an empty change changes nothing", () => {
  const s = M.emptySpec();
  assert.deepEqual(s, { exam: null, topics: null, split: [], per_pick: null, questions: null, time: null, mode: null, history: null, paper_type: null, years: [], answer_type: null });
  assert.equal(M.applyChange(s, {}), s);
  assert.equal(M.isEmptyChange({ questions: undefined }), true);
});

await test("topics: replace, add (covered rows go), remove, all and except", () => {
  let s = M.applyChange(M.emptySpec(), topics(["Percentage", "Profit and Loss"]));
  assert.deepEqual(s.topics.rows.map((r) => r.name), ["Percentage", "Profit and Loss"]);
  s = M.applyChange(s, topics([MATHS], "add"));
  assert.deepEqual(s.topics.rows.map((r) => r.name), [MATHS], "a subject added takes the topics inside it");
  s = M.applyChange(s, topics(["Analogy"], "add"));
  assert.deepEqual(s.topics.rows.map((r) => r.name), [MATHS, "Analogy"]);
  s = M.applyChange(s, topics([MATHS], "remove"));
  assert.deepEqual(s.topics.rows.map((r) => r.name), ["Analogy"]);
  s = M.applyChange(s, topics(["Percentage"], "replace"));
  assert.deepEqual(s.topics.rows.map((r) => r.name), ["Percentage"], "replace replaces");
  const all = M.applyChange(s, { topics: { change: "replace", all: true, rows: [], except: [MT(ENGLISH)] } });
  assert.deepEqual(all.topics, { all: true, rows: [], except: [MT(ENGLISH)] });
  const less = M.applyChange(all, topics([GA], "remove"));
  assert.deepEqual(less.topics.except.map((r) => r.name), [ENGLISH, GA], "removing from everything adds to except");
  const back = M.applyChange(less, topics([ENGLISH], "add"));
  assert.deepEqual(back.topics.except.map((r) => r.name), [GA], "adding takes it off except");
  const addAll = M.applyChange(s, { topics: { change: "add", all: true, rows: [], except: [] } });
  assert.deepEqual(addAll.topics, { all: true, rows: [], except: [] });
});

await test("a removal inside a picked parent splits the parent (needs the tree); the last row removed clears topics", () => {
  const s = M.applyChange(M.emptySpec(), topics([MATHS]));
  const split = M.applyChange(s, topics(["Percentage"], "remove"), { index: MTS_INDEX });
  assert.deepEqual(split.topics.rows.map((r) => r.name), ["Profit and Loss", "Time and Work", "Mensuration"]);
  const gone = M.applyChange(M.applyChange(M.emptySpec(), topics(["Analogy"])), topics(["Analogy"], "remove"));
  assert.equal(gone.topics, null);
  const noop = M.applyChange(s, { topics: { change: "replace", all: false, rows: [], except: [] } });
  assert.deepEqual(noop.topics, s.topics, "a replace naming nothing changes nothing (topics are never cleared)");
});

await test("counts: number, all (a setting), delta +5 / −5 / floor 1 / on all / with nothing known", () => {
  let s = M.applyChange(M.emptySpec(), Q(20));
  s = M.applyChange(s, { questions: { kind: "delta", n: 5 } });
  assert.deepEqual(s.questions, { kind: "number", n: 25, by: "student" });
  s = M.applyChange(s, { questions: { kind: "delta", n: -5 } });
  assert.equal(s.questions.n, 20);
  assert.equal(M.applyChange(s, { questions: { kind: "delta", n: -50 } }).questions.n, 1, "never under 1");
  assert.equal(M.applyChange(M.emptySpec(), { questions: { kind: "delta", n: 5 } }).questions, null, "5 more of nothing changes nothing");
  const all = M.applyChange(M.emptySpec(), { questions: { kind: "all", by: "student" } });
  assert.equal(M.countOf(all, 37, 100), 37, "all = what the topics hold");
  assert.equal(M.countOf(all, 500, 100), 100, "up to the limit");
  const more = M.applyChange(all, { questions: { kind: "delta", n: 5 } }, { count: { held: 37, limits: LIMITS, pace: 81 } });
  assert.deepEqual(more.questions, { kind: "number", n: 42, by: "student" });
});

await test("a typed number or time is never replaced by a default; a default is", () => {
  const typed = M.applyChange(M.applyChange(M.emptySpec(), Q(30)), MIN(40));
  const after = M.applyChange(typed, { questions: { kind: "number", n: 25, by: "default" }, time: { kind: "suggested", by: "default" } });
  assert.deepEqual(after.questions, { kind: "number", n: 30, by: "student" });
  assert.deepEqual(after.time, { kind: "total_minutes", value: 40, by: "student" });
  const dflt = M.applyChange(M.emptySpec(), { questions: { kind: "number", n: 25, by: "default" } });
  assert.equal(M.applyChange(dflt, Q(12)).questions.n, 12, "a typed number replaces a default");
});

await test("a time follows the number unless typed; a per-question time is worked out again", () => {
  const base = M.applyChange(M.emptySpec(), Q(20));
  assert.equal(M.minutesOf(base, 20, 81, 300), sugg(20), "no time yet: suggested");
  const s = M.applyChange(base, { time: { kind: "suggested", by: "student" } });
  assert.equal(M.minutesOf(s, 20, 81, 300), 27);
  assert.equal(M.minutesOf(s, 40, 81, 300), 54, "suggested follows the number");
  const per = M.applyChange(base, { time: { kind: "seconds_per_question", value: 90, by: "student" } });
  assert.equal(M.minutesOf(per, 20, 81, 300), 30);
  assert.equal(M.minutesOf(per, 21, 81, 300), 32, "21 × 90 s = 31.5 → 32, rounded up as suggestedMinutes rounds");
  const typed = M.applyChange(base, MIN(15));
  assert.equal(M.minutesOf(typed, 99, 81, 300), 15, "a typed total stays");
  assert.equal(M.minutesOf(M.applyChange(base, { time: { kind: "none", by: "student" } }), 20, 81, 300), null);
});

await test("the clearing rules: null clears per_pick, mode, history, paper_type, answer_type; [] clears split and years; a new exam starts topics again", () => {
  let s = M.applyChange(M.emptySpec(), { exam: MTS_EXAM, ...topics(["Analogy"]), per_pick: 5, mode: "practice", history: "unseen", paper_type: "pyq", answer_type: "mcq", years: [2023], split: [{ row: MT("Analogy"), questions: 5 }] });
  s = M.applyChange(s, { per_pick: null, mode: null, history: null, paper_type: null, answer_type: null, split: [], years: [] });
  assert.equal(s.per_pick, null); assert.equal(s.mode, null); assert.equal(s.history, null);
  assert.equal(s.paper_type, null); assert.equal(s.answer_type, null);
  assert.deepEqual(s.split, []); assert.deepEqual(s.years, []);
  assert.ok(s.topics, "topics are kept");
  const jee = M.applyChange(s, { exam: JEE_EXAM });
  assert.equal(jee.topics, null, "a new exam's rows are another tree's");
  assert.equal(jee.exam.category, JEE);
  assert.deepEqual(M.applyChange(M.emptySpec(), { years: [1989, 2023, 2023, 2101, 2020, 2021, 2022, 2024, 2025] }).years, [2023, 2020, 2021, 2022, 2024], "1990..2100, no repeats, at most 5");
});

await test("split names its rows: they are picked", () => {
  const s = M.applyChange(M.emptySpec(), { split: [{ row: MT(MATHS), questions: 10 }, { row: MT(REASONING), questions: 10 }] });
  assert.deepEqual(s.topics.rows.map((r) => r.name), [MATHS, REASONING]);
});

await test("clamps: Only N; the limit; when both would fire only Only N; a default recomputed; minutes", () => {
  const ctx = (held) => ({ held, limits: LIMITS, pace: 81 });
  let r = M.clampSpec(M.applyChange(M.emptySpec(), Q(20)), ctx(9));
  assert.deepEqual(r.notes, [{ kind: "only", n: 9, asked: 20 }]);
  assert.equal(r.spec.questions.n, 9);
  r = M.clampSpec(M.applyChange(M.emptySpec(), Q(150)), ctx(500));
  assert.deepEqual(r.notes, [{ kind: "over_questions", max: 100, asked: 150 }]);
  assert.equal(r.spec.questions.n, 100);
  r = M.clampSpec(M.applyChange(M.emptySpec(), Q(150)), ctx(9));
  assert.deepEqual(r.notes.map((n) => n.kind), ["only"], "both would fire: only Only N");
  r = M.clampSpec(M.applyChange(M.emptySpec(), Q(150)), ctx(100));
  assert.deepEqual(r.notes.map((n) => n.kind), ["only"], "held equals the limit: Only N");
  r = M.clampSpec(M.applyChange(M.emptySpec(), { questions: { kind: "number", n: 25, by: "default" } }), ctx(12));
  assert.deepEqual(r.notes, [], "a default is set lower without a line");
  assert.equal(r.spec.questions.n, 12);
  r = M.clampSpec(M.applyChange(M.emptySpec(), MIN(400)), ctx(50));
  assert.deepEqual(r.notes, [{ kind: "over_minutes", max: 300, asked: 400 }]);
  assert.equal(r.spec.time.value, 300);
  r = M.clampSpec(M.applyChange(M.applyChange(M.emptySpec(), Q(100)), { time: { kind: "seconds_per_question", value: 600, by: "student" } }), ctx(500));
  assert.deepEqual(r.notes.map((n) => n.kind), ["over_minutes"], "100 × 10 min is over 300");
  r = M.clampSpec(M.applyChange(M.emptySpec(), { questions: { kind: "all", by: "student" } }), ctx(500));
  assert.deepEqual(r.notes, [{ kind: "over_questions", max: 100, asked: 500 }]);
  assert.deepEqual(M.clampSpec(M.applyChange(M.emptySpec(), { questions: { kind: "all", by: "student" } }), ctx(500), false).notes, [], "all is a setting: said only when touched");
});

await test("one step of undo", () => {
  let step = { spec: M.emptySpec(), before: null };
  step = M.stepSpec(step, Q(20));
  step = M.stepSpec(step, Q(30));
  step = M.undoStep(step);
  assert.equal(step.spec.questions.n, 20);
  step = M.undoStep(step);
  assert.equal(step.spec.questions.n, 20, "one step only");
});

// ─── [2] the six examples ───────────────────────────────────────────────────
section("[2] the six examples of plan section 2");

await test("1. 'percentage aur profit loss ke 20 sawal, 15 min': Only 9, Add all of Maths, the summary, then See your test", () => {
  let { state, view } = say(start().state, { change: { ...topics(["Percentage", "Profit and Loss"]), ...Q(20), ...MIN(15) } });
  assert.deepEqual(view.lines, ["Only 9 questions in these two topics — set to 9."]);
  assert.equal(view.question, null, "nothing to ask");
  assert.deepEqual(extraLabels(view), ["Add all of Numerical and Mathematical Ability (180 questions)"]);
  assert.equal(view.summary, "SSC MTS · Percentage, Profit and Loss · 9 questions · 15 min");
  ({ state, view } = tap(state, view.extras[0]));
  assert.equal(view.summary, "SSC MTS · Numerical and Mathematical Ability · 20 questions · 15 min", "the number back to 20, the typed 15 min kept");
  ({ state, view } = M.talk(state, { kind: "see" }, ctxMts()));
  assert.deepEqual(view.handoff, {
    v: 1, categories: [MTS], language: "en", rows: [MT(MATHS)], except: [],
    filters: { paper_types: [], years: [], papers: [], answer_types: [], history: "any" },
    n: 20, time: { kind: "own", minutes: 15 }, mode: "exam", split: [],
    lines: ["Made from what you typed. Check it, then start.", "Exam mode — change it below"], ai: false,
  });
  assert.equal(state.tally["phone:handoff"], 1);
});

await test("2. 'quant ka test bana do': How big? with four sizes and Skip; one tap, then the summary", () => {
  let { state, view } = say(start().state, { change: topics([MATHS]) });
  assert.equal(view.question.text, "How big?");
  assert.deepEqual(labels(view), ["10 questions · 14 min", "25 questions · 34 min", "50 questions · 68 min", "25 questions · no timer"]);
  assert.equal(view.skip, true);
  ({ state, view } = tap(state, view.question.offers[1]));
  assert.equal(view.question, null);
  assert.equal(view.summary, "SSC MTS · Numerical and Mathematical Ability · 25 questions · 34 min");
});

await test("3. 'NEET biology 50 questions': no NEET, the library's exams; a tap reads the message again", () => {
  let { state, view } = say(start().state, { ending: "exam_missing:neet" }, ctxMts(), { kind: "phone" }, "NEET biology 50 questions");
  assert.deepEqual(view.lines, ["MockSetu has no NEET questions yet. You can practise:"]);
  assert.equal(view.question.id, "exam");
  assert.equal(view.question.text, null, "the line already asks");
  assert.deepEqual(labels(view), ["SSC MTS", "JEE Main"]);
  assert.equal(state.tally["phone:exam_missing:neet"], 1);
  ({ state, view } = tap(state, view.question.offers[1], ctxJee()));
  assert.equal(view.reread, "NEET biology 50 questions");
  assert.deepEqual(view.examTap, JEE_EXAM);
});

await test("4. 'hard questions on number series': the difficulty line, then How big? with only what Number Series can fill", () => {
  const { state, view } = say(start().state, { change: topics(["Number Series"]), unsupported: ["difficulty"] });
  assert.deepEqual(view.lines, ["Difficulty cannot be chosen yet."]);
  assert.deepEqual(labels(view), ["10 questions · 14 min", "All 12 questions · 17 min", "All 12 questions · no timer"]);
  assert.equal(state.tally["phone:unsupported:difficulty"], 1);
});

await test("5. 'explain question 4 of yesterday's test': the explanations line and Practice mode, nothing else", () => {
  let { state, view } = say(start().state, { ending: "unsupported:explanations", unsupported: ["explanations"] });
  assert.deepEqual(view.lines, ["This cannot solve doubts or explain answers. In Practice mode you see the right answer after each question."]);
  assert.deepEqual(extraLabels(view), ["Use Practice mode"]);
  assert.equal(view.question, null);
  assert.equal(view.summary, null);
  ({ state } = tap(state, view.extras[0]));
  assert.equal(state.spec.mode, "practice");
});

await test("6. 'physics ke 20 sawal' with no exam: Tap your exam first; the tap reads it for JEE Main; How long? 48 min", () => {
  let { state, view } = M.startTalk(ctxMts({ index: null, facets: null }), null);
  assert.equal(view.question.text, "Which exam?");
  ({ state, view } = say(state, { ending: "exam_unsettled" }, ctxMts({ index: null }), { kind: "phone" }, "physics ke 20 sawal"));
  assert.deepEqual(view.lines, ["Tap your exam first. What you typed is kept."]);
  assert.deepEqual(labels(view), ["SSC MTS", "JEE Main"]);
  ({ state, view } = tap(state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee()));
  assert.equal(view.reread, "physics ke 20 sawal");
  ({ state, view } = say(state, { change: { ...topics(["Physics"], "replace", JEE_INDEX), ...Q(20) } }, ctxJee()));
  assert.equal(view.question.text, "How long?");
  assert.deepEqual(labels(view), ["48 min · like the real exam", "No timer"]);
  assert.equal(state.spec.exam.name, "JEE Main");
});

// ─── [3] rule 1: defaults and order ─────────────────────────────────────────
section("[3] rule 1: every default; the order of the questions");

const missTwice = (st, ctx = ctxMts()) => walk({ state: st }, (s) => say(s, { leftover: ["hmm"] }, ctx), (s) => say(s, { leftover: ["hmm"] }, ctx));

await test("topics: a second miss takes Everything and says so", () => {
  let { state, view } = say(start().state, Q(20));
  assert.equal(view.question.id, "topics");
  ({ state, view } = missTwice(state));
  assert.deepEqual(state.spec.topics, { all: true, rows: [], except: [] });
  assert.ok(view.lines.includes("Not answered, so the usual choice was used."));
});

await test("size: 25 (fewer if the topics hold fewer) and the suggested time; count keeps a typed time; time takes suggested", () => {
  let { state, view } = missTwice(say(start().state, topics(["Number Series"])).state);
  assert.deepEqual(state.spec.questions, { kind: "number", n: 12, by: "default" }, "25, fewer: Number Series holds 12");
  assert.equal(state.spec.time.kind, "suggested");
  assert.equal(view.summary, `SSC MTS · Number Series · 12 questions · ${sugg(12)} min`);

  ({ state, view } = say(start().state, { ...topics([MATHS]), ...MIN(30) }));
  assert.equal(view.question.id, "count");
  ({ state, view } = missTwice(state));
  assert.deepEqual(state.spec.questions, { kind: "number", n: 25, by: "default" });
  assert.deepEqual(state.spec.time, { kind: "total_minutes", value: 30, by: "student" }, "a typed time is never replaced by a default");

  ({ state, view } = say(start().state, { ...topics([MATHS]), ...Q(40) }));
  assert.equal(view.question.id, "time");
  ({ state, view } = missTwice(state));
  assert.deepEqual(state.spec.questions, { kind: "number", n: 40, by: "student" }, "a typed number is never replaced by a default");
  assert.equal(state.spec.time.kind, "suggested");
  assert.equal(view.summary, `SSC MTS · Numerical and Mathematical Ability · 40 questions · ${sugg(40)} min`);
});

await test("unit: questions; hours_or_minutes: hours; which_one: every row offered, together", () => {
  let { state, view } = say(say(start().state, topics([MATHS])).state, { bare_number: 30 });
  assert.equal(view.question.id, "unit");
  ({ state, view } = missTwice(state));
  assert.deepEqual(state.spec.questions, { kind: "number", n: 30, by: "student" });

  ({ state, view } = say(say(start().state, { ...topics([MATHS]), ...Q(20) }).state, { small_time: 2 }));
  assert.equal(view.question.id, "hours_or_minutes");
  assert.equal(view.question.text, "Do you mean 2 hours or 2 min?");
  assert.deepEqual(labels(view), ["2 hours", "2 min"]);
  ({ state } = missTwice(state));
  assert.deepEqual(state.spec.time, { kind: "total_minutes", value: 120, by: "student" });

  ({ state, view } = say(start().state, { choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } }));
  assert.equal(view.question.id, "which_one");
  ({ state } = missTwice(state));
  assert.deepEqual(state.spec.topics.rows.map((r) => r.name), ["Number Series", "Analogy"]);
});

await test("the order: exam → topics → unit → size/count/time", () => {
  let { state, view } = M.startTalk(ctxMts({ index: null }), null);
  assert.equal(view.question.id, "exam");
  ({ state, view } = tap(state, { kind: "exam", category: MTS, name: "SSC MTS" }));
  assert.equal(view.question, null);
  assert.deepEqual(view.opening, MTS_EXAM, "line 1 and the examples for that exam");
  ({ state, view } = say(state, { bare_number: 30 }));
  assert.equal(view.question.id, "topics", "topics before the unit of a bare number");
  ({ state, view } = tap(state, view.question.offers[0]));
  assert.equal(view.question.id, "unit");
  ({ state, view } = tap(state, view.question.offers[0]));
  assert.equal(view.question.id, "time", "30 questions given: only the time is asked");
  ({ state, view } = tap(state, view.question.offers[0]));
  assert.equal(view.summary, `SSC MTS · Numerical and Mathematical Ability · 30 questions · ${sugg(30)} min`);
});

await test("never ask for something already given: number and time typed → no question", () => {
  const { view } = say(start().state, { ...topics([MATHS]), ...Q(20), ...MIN(20) });
  assert.equal(view.question, null);
  assert.ok(view.summary);
});

// ─── [4] misses ─────────────────────────────────────────────────────────────
section("[4] second misses; the exam never takes a default");

await test("a first miss asks the same question again (no default); the second takes it", () => {
  let { state, view } = say(start().state, topics([MATHS]));
  assert.equal(view.question.id, "size");
  ({ state, view } = say(state, { leftover: ["hmm"] }));
  assert.equal(view.question.id, "size", "asked again");
  assert.ok(!view.lines.includes(C.summaryDefaultTaken));
  assert.equal(state.spec.questions, null);
  ({ state, view } = say(state, { leftover: ["hmm"] }));
  assert.equal(view.question, null);
  assert.ok(view.lines.includes(C.summaryDefaultTaken));
});

await test("a message that answers part of a question is not a miss (size → time)", () => {
  let { state, view } = say(start().state, topics([MATHS]));
  ({ state, view } = say(state, Q(50)));
  assert.equal(view.question.id, "time");
  ({ state, view } = say(state, { leftover: ["x"] }));
  assert.equal(view.question.id, "time", "first miss of time");
  assert.equal(state.spec.time, null);
});

await test("'Which exam?' takes no default: three messages, still the exam, nothing filled", () => {
  let { state, view } = M.startTalk(ctxMts({ index: null }), null);
  for (let i = 0; i < 3; i++) {
    ({ state, view } = say(state, { reply: "any" }, ctxMts({ index: null })));
    assert.equal(view.ending, "exam_unsettled");
    assert.equal(view.question.id, "exam");
  }
  assert.equal(state.spec.exam, null);
  ({ state, view } = say(state, topics([MATHS]), ctxMts({ index: null })));
  assert.equal(view.ending, "exam_unsettled", "no exam named and none tapped: the reading ends, whatever it holds");
  assert.equal(state.spec.topics, null);
});

// ─── [5] five answers, sizes, fits, unit ────────────────────────────────────
section("[5] the five-answer limit; sizes trimmed; fits 30 min; the unit question");

await test("at most five answers in view, except exam, topics and one_subject", () => {
  const many = Array.from({ length: 7 }, (_, i) => N(`s${i}`, null, 2, `Subject ${i}`, `subject ${i}`, 10 + i, MTS));
  const tree = { ok: true, total: 200, untagged: 0, nodes: many, facets: MTS_TREE.facets };
  const exams = Array.from({ length: 7 }, (_, i) => ({ category: `c${i}`, name: `Exam ${i}`, language: "en" }));
  const ctx = ctxMts({ index: M.buildTreeIndex(tree), exams });
  let { state, view } = M.startTalk(ctx, null);
  assert.equal(view.question.offers.length, 7, "every exam");
  ({ state, view } = tap(state, { kind: "exam", category: "c0", name: "Exam 0" }, ctx));
  ({ state, view } = say(state, Q(20), ctx));
  assert.equal(view.question.id, "topics");
  assert.equal(view.question.offers.length, 8, "every subject and Everything");
  ({ state, view } = say(start(ctxMts()).state, { stress: true, ending: "stress" }));
  ({ state, view } = tap(state, view.extras[0], ctx));
  assert.equal(view.question.id, "one_subject");
  assert.equal(view.question.offers.length, 7, "every subject, one to tap");
  // Capped questions with extras: sizes (4) + Use Practice mode + Only questions not seen before → five.
  ({ view } = say(start().state, { change: topics([MATHS]), unsupported: ["explanations", "new_questions"] }));
  assert.equal(view.question.id, "size");
  assert.equal(view.question.offers.length + view.extras.length, 5);
});

await test("sizes trimmed: 12 held, 5 held, more than the limit", () => {
  const { view: v12 } = say(start().state, topics(["Number Series"]));
  assert.deepEqual(labels(v12), ["10 questions · 14 min", "All 12 questions · 17 min", "All 12 questions · no timer"]);
  const { view: v5 } = say(start().state, topics(["Percentage"]));
  assert.deepEqual(labels(v5), ["All 5 questions · 7 min", "All 5 questions · no timer"]);
  const { view: v30 } = say(start(ctxMts({ limits: { max_questions: 30, max_minutes: 300 } })).state, topics([MATHS]), ctxMts({ limits: { max_questions: 30, max_minutes: 300 } }));
  assert.deepEqual(labels(v30), ["10 questions · 14 min", "25 questions · 34 min", "30 questions · 41 min", "25 questions · no timer"], "the limit, not 'All'");
  const { view: none } = say(start().state, { ...topics(["Number Series"]), time: { kind: "none", by: "student" } });
  assert.equal(none.question.text, "How many?");
  assert.deepEqual(labels(none), ["10 questions · no timer", "All 12 questions · no timer"]);
});

await test("fits 30 min: the most that fits at the exam's pace first; never more than the topics hold or the limit", () => {
  const { view } = say(start().state, { ...topics([MATHS]), ...MIN(30) });
  assert.equal(view.question.text, "How many?");
  assert.deepEqual(labels(view), ["22 questions · fits 30 min", "10 questions · fits 30 min"], "30 × 60 ÷ 81 = 22");
  const { view: small } = say(start().state, { ...topics(["Number Series"]), ...MIN(30) });
  assert.deepEqual(labels(small), ["All 12 questions · 30 min", "10 questions · fits 30 min"]);
  const lim = ctxMts({ limits: { max_questions: 15, max_minutes: 300 } });
  const { view: capped } = say(start(lim).state, { ...topics([MATHS]), ...MIN(30) }, lim);
  assert.equal(labels(capped)[0], "15 questions · fits 30 min");
  // Tapping it sets the number and keeps the time.
  const { state } = tap(say(start().state, { ...topics([MATHS]), ...MIN(30) }).state, view.question.offers[0]);
  assert.deepEqual(state.spec.questions, { kind: "number", n: 22, by: "student" });
  assert.deepEqual(state.spec.time, { kind: "total_minutes", value: 30, by: "student" });
});

await test("the unit question: '30 questions' / '30 min'; All 5; only minutes when the test already has every question", () => {
  const { view } = say(say(start().state, topics([MATHS])).state, { bare_number: 30 });
  assert.equal(view.question.text, "Do you mean 30 questions or 30 min?");
  assert.deepEqual(labels(view), ["30 questions", "30 min"]);
  const { view: five } = say(say(start().state, topics(["Percentage"])).state, { bare_number: 30 });
  assert.deepEqual(labels(five), ["All 5 questions", "30 min"]);
  const { state: all5 } = say(start().state, { ...topics(["Percentage"]), questions: { kind: "all", by: "student" } });
  const { state, view: only } = say(all5, { bare_number: 30 });
  assert.deepEqual(labels(only), ["30 min"]);
  assert.equal(only.question.note, "Percentage has only 5 questions.");
  const { state: after } = say(state, { leftover: ["x"] });
  const { state: done } = say(after, { leftover: ["x"] });
  assert.deepEqual(done.spec.time, { kind: "total_minutes", value: 30, by: "student" }, "the default is the one answer offered");
  const { view: two } = say(say(start().state, { ...topics(["Percentage", "Profit and Loss"]), questions: { kind: "all", by: "student" } }).state, { bare_number: 30 });
  assert.equal(two.question.note, "These topics have only 9 questions.");
});

await test("a bare number with the unit question open swaps the number held (not a miss)", () => {
  let { state, view } = say(say(start().state, topics([MATHS])).state, { bare_number: 30 });
  ({ state, view } = say(state, { bare_number: 40 }));
  assert.equal(view.question.text, "Do you mean 40 questions or 40 min?");
  assert.equal(state.misses, 0);
});

await test("(final) T-3: the same number typed again at 'Do you mean 30 questions or 30 min?' is a miss: the second takes questions and says so", () => {
  let { state, view } = say(say(start().state, topics([MATHS])).state, { bare_number: 30 });
  ({ state, view } = say(state, { bare_number: 30 }));
  assert.equal(view.question.id, "unit");
  assert.equal(state.misses, 1, "the same number changes nothing: a miss");
  ({ state, view } = say(state, { bare_number: 30 }));
  assert.ok(view.lines.includes(C.summaryDefaultTaken), JSON.stringify(view.lines));
  assert.notEqual(view.question?.id, "unit", "not asked a third time");
  assert.deepEqual(state.spec.questions, { kind: "number", n: 30, by: "student" });
  assert.equal(state.unit, null);
});

// ─── [6] Only N, add_all, limits ────────────────────────────────────────────
section("[6] Only N, add_all, the limit lines, which one wins");

await test("20 asked, 16 found: the line alone; 20 asked, 9 found: the line and the answer; fewer than 5: the answer", () => {
  const tree = { ...MTS_TREE, nodes: MTS_TREE.nodes.map((n) => (n.id === "m-pct" ? { ...n, n: 16 } : n.id === "m-ar" ? { ...n, n: 131 } : n.id === "m" ? { ...n, n: 191 } : n)) };
  const ctx = ctxMts({ index: M.buildTreeIndex(tree) });
  const { view } = say(start(ctx).state, { ...topics(["Percentage"], "replace", ctx.index), ...Q(20), ...MIN(20) }, ctx);
  assert.deepEqual(view.lines, ["Only 16 questions in Percentage — set to 16."]);
  assert.deepEqual(view.extras, []);
  const { view: four } = say(start().state, { ...topics(["Profit and Loss"]), ...Q(6), ...MIN(20) });
  assert.deepEqual(four.lines, ["Only 4 questions in Profit and Loss — set to 4."]);
  assert.deepEqual(extraLabels(four), ["Add all of Numerical and Mathematical Ability (180 questions)"], "fewer than 5 exist");
});

await test("never Add all when the picks are whole subjects; the over-limit line; Only N wins", () => {
  const small = { ...MTS_TREE, nodes: MTS_TREE.nodes.map((n) => (n.id === "g" ? { ...n, n: 8 } : n)) };
  const ctx = ctxMts({ index: M.buildTreeIndex(small) });
  const { view } = say(start(ctx).state, { ...topics([GA], "replace", ctx.index), ...Q(20), ...MIN(20) }, ctx);
  assert.deepEqual(view.lines, ["Only 8 questions in General Awareness — set to 8."]);
  assert.deepEqual(view.extras, [], "a whole subject");
  const { view: over } = say(start().state, { ...topics([MATHS, REASONING]), ...Q(150), ...MIN(20) });
  assert.deepEqual(over.lines, ["100 is the most in one test — set to 100."]);
  const { view: both } = say(start().state, { ...topics(["Number Series"]), ...Q(150), ...MIN(400) });
  assert.deepEqual(both.lines, ["Only 12 questions in Number Series — set to 12."], "Only N alone, not the limit lines");
  const { state, view: mins } = say(start().state, { ...topics([MATHS]), ...Q(20), ...MIN(400) });
  assert.deepEqual(mins.lines, ["300 min is the most — set to 300 min."]);
  assert.equal(state.spec.time.value, 300);
});

await test("add_all: the subject added, the number back to what was asked within the limits; a suggested time follows", () => {
  let { state, view } = say(start().state, { ...topics(["Percentage"]), ...Q(150), time: { kind: "suggested", by: "student" } });
  assert.deepEqual(view.lines, ["Only 5 questions in Percentage — set to 5."]);
  ({ state, view } = tap(state, view.extras[0]));
  assert.deepEqual(view.lines, ["100 is the most in one test — set to 100."], "a limit cuts it: rule 6's line then");
  assert.equal(view.summary, `SSC MTS · Numerical and Mathematical Ability · 100 questions · ${sugg(100)} min`);
});

// ─── [7] filters ────────────────────────────────────────────────────────────
section("[7] filters");

const filteredTree = (nodes, total) => ({ ...MTS_TREE, total, nodes });

await test("a filter that leaves nothing is dropped with one line, and nothing is fetched", () => {
  const { state, view } = say(start().state, { ...topics([MATHS]), ...Q(20), ...MIN(20), history: "wrong" });
  assert.deepEqual(view.lines, ["You haven't got any questions wrong yet."]);
  assert.equal(state.spec.history, null);
  assert.equal(view.need, null);
  assert.ok(view.summary);
  const noMock = say(start().state, { ...topics([MATHS]), ...Q(20), ...MIN(20), paper_type: "mock" });
  assert.deepEqual(noMock.view.lines, ["No papers of that kind in these topics yet."]);
  assert.equal(noMock.state.spec.paper_type, null);
});

await test("years partly matched: those with papers kept, the rest named; the filtered counts before the summary", () => {
  let { state, view } = say(start().state, { ...topics(["Number Series"]), ...Q(10), ...MIN(20), years: [2021, 2023] });
  assert.deepEqual(view.lines, ["No 2021 papers yet."]);
  assert.deepEqual(state.spec.years, [2023]);
  assert.ok(view.need, "the counts under the filter are asked for");
  assert.deepEqual(view.need.filters, { paper_types: [], years: [2023], papers: [], answer_types: [], history: "any" });
  assert.equal(view.summary, null, "no summary before the counts");
  assert.equal(view.question, null);
  const idx = M.buildTreeIndex(filteredTree(MTS_TREE.nodes.map((n) => (n.id === "r-ns" ? { ...n, n: 6 } : n)), 300));
  ({ state, view } = M.talk(state, { kind: "filtered", key: view.need.key, index: idx }, ctxMts()));
  assert.deepEqual(view.lines, ["Only 6 questions in Number Series — set to 6."], "counted under the filter");
  assert.equal(view.summary, `SSC MTS · Number Series · 6 questions · 20 min`);
});

await test("the filtered counts leave nothing in these topics: the filter is dropped with its line", () => {
  let { state, view } = say(start().state, { ...topics(["Number Series"]), ...Q(10), ...MIN(20), history: "unseen" });
  const empty = M.buildTreeIndex(filteredTree(MTS_TREE.nodes.filter((n) => !["r-ns"].includes(n.id)), 500));
  ({ state, view } = M.talk(state, { kind: "filtered", key: view.need.key, index: empty }, ctxMts()));
  assert.deepEqual(view.lines, ["You have seen every question in these topics. Nothing is new yet."]);
  assert.equal(state.spec.history, null);
  assert.equal(view.summary, "SSC MTS · Number Series · 10 questions · 20 min");
  let two = say(start().state, { ...topics(["Number Series"]), ...Q(10), ...MIN(20), history: "unseen", answer_type: "numeric" });
  two = M.talk(two.state, { kind: "filtered", key: two.view.need.key, index: empty }, ctxMts());
  assert.deepEqual(two.view.lines, ["Nothing in these topics fits those filters, so they are dropped."]);
});

// ─── [8] not found, choose, unclear ─────────────────────────────────────────
section("[8] not_found, choose, unclear, left-over words");

await test("not_found: 'Could not find …' and, with no other topic, What do you want to practise?", () => {
  const { view } = say(start().state, { by: "ai", not_found: ["thermodynamics"], change: Q(10) }, ctxMts(), { kind: "read" });
  assert.deepEqual(view.lines, ["Could not find 'thermodynamics' in SSC MTS."]);
  assert.equal(view.question.text, "What do you want to practise?");
});

await test("left-over words on the phone: 'Could not understand …', the reading carries on", () => {
  const { state, view } = say(start().state, { change: topics([MATHS]), leftover: ["important"] });
  assert.deepEqual(view.lines, ["Could not understand 'important'."]);
  assert.equal(view.question.id, "size");
  assert.equal(state.tally["phone:not_understood"], 1);
  const ai = say(start().state, { by: "ai", change: topics([MATHS]), leftover: ["important"] }, ctxMts(), { kind: "read" });
  assert.deepEqual(ai.view.lines, [], "Gemini read it: no phone line");
  assert.equal(ai.state.ai, true);
});

await test("choose: Which one? with the rows and their counts, several ticked", () => {
  let { state, view } = say(start().state, { by: "ai", choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] }, change: { ...Q(10), ...MIN(10) } }, ctxMts(), { kind: "read" });
  assert.equal(view.question.text, "Which one?");
  assert.equal(view.question.many, true);
  assert.deepEqual(labels(view), ["Number Series (12 questions)", "Analogy (25 questions)"]);
  ({ state, view } = tap(state, view.question.offers));
  assert.deepEqual(state.spec.topics.rows.map((r) => r.name), ["Number Series", "Analogy"]);
  assert.equal(view.summary, "SSC MTS · Number Series, Analogy · 10 questions · 10 min");
});

await test("unclear: the words-not-understood line, the format example, then the next question", () => {
  const { view } = say(start().state, { by: "ai", intent: "unclear" }, ctxMts(), { kind: "read" });
  assert.deepEqual(view.lines, ["Could not understand that.", "Type like this: Arithmetic, 15 questions, 21 min."]);
  assert.equal(view.question.id, "topics");
});

// ─── [9] endings ────────────────────────────────────────────────────────────
section("[9] the early endings");

await test("distress shows the helpline line and nothing else — also with no exam settled", () => {
  for (const [st, ctx] of [[start().state, ctxMts()], [M.startTalk(ctxMts({ index: null }), null).state, ctxMts({ index: null })]]) {
    const { state, view } = say(st, { ending: "distress", change: topics([MATHS]) }, ctx);
    assert.deepEqual(view.lines, ["That sounds really hard. You can talk to someone right now, free, at any hour: Tele-MANAS, call 14416."]);
    assert.equal(view.question, null, "no question, not even the exams");
    assert.deepEqual(view.extras, []);
    assert.deepEqual(view.links, []);
    assert.equal(view.summary, null);
    assert.equal(view.skip, false);
    assert.equal(state.tally["phone:distress"], 1);
    assert.equal(state.spec.topics, null, "nothing is read from it");
  }
  const ai = say(start().state, { by: "ai", intent: "distress" }, ctxMts(), { kind: "read" });
  assert.equal(ai.view.ending, "distress");
  assert.equal(ai.state.tally["phone:distress"], undefined, "the function counts what Gemini read");
});

await test("stress: the gentle line and 'Make a short test on one subject'; one subject, then 10 questions at the suggested time", () => {
  let { state, view } = say(start().state, { ending: "stress" });
  assert.deepEqual(view.lines, ["Exams are heavy. One small step helps."]);
  assert.deepEqual(extraLabels(view), ["Make a short test on one subject"]);
  ({ state, view } = tap(state, view.extras[0]));
  assert.equal(view.question.id, "one_subject");
  assert.equal(view.question.text, "What do you want to practise?");
  assert.equal(view.question.many, false);
  assert.ok(!view.question.offers.some((o) => o.kind === "everything"), "subjects only");
  ({ state, view } = tap(state, view.question.offers[1]));
  assert.equal(view.question, null, "asking nothing more");
  assert.equal(view.summary, `SSC MTS · Reasoning Ability and Problem Solving · 10 questions · ${sugg(10)} min`);
  // Fewer if the subject holds fewer; no exam settled: the exam first.
  const tiny = { ...MTS_TREE, nodes: MTS_TREE.nodes.map((n) => (n.id === "g" ? { ...n, n: 4 } : n)) };
  const ctx = ctxMts({ index: M.buildTreeIndex(tiny) });
  let s2 = M.startTalk(ctxMts({ index: null }), null);
  s2 = say(s2.state, { ending: "stress" }, ctxMts({ index: null }));
  s2 = tap(s2.state, s2.view.extras[0], ctxMts({ index: null }));
  assert.equal(s2.view.question.id, "exam");
  s2 = tap(s2.state, { kind: "exam", category: MTS, name: "SSC MTS" }, ctx);
  assert.equal(s2.view.question.id, "one_subject");
  s2 = tap(s2.state, s2.view.question.offers.find((o) => o.row.name === GA), ctx);
  assert.equal(s2.view.summary, `SSC MTS · General Awareness · 4 questions · ${sugg(4)} min`);
});

await test("the short test's subject typed instead of tapped: still 10 questions, nothing more asked", () => {
  let { state, view } = say(start().state, { ending: "stress" });
  ({ state, view } = tap(state, view.extras[0]));
  ({ state, view } = say(state, topics([GA])));
  assert.equal(view.question, null);
  assert.equal(view.summary, `SSC MTS · General Awareness · 10 questions · ${sugg(10)} min`);
  assert.ok(!view.lines.includes(C.summaryDefaultTaken), "answered, not missed");
});

await test("a message naming another exam starts that exam's topics and waiting parts again", () => {
  let { state } = say(start().state, { ...topics([MATHS]), choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } });
  assert.ok(state.choose);
  const { state: jee, view } = say(state, { exam: JEE_EXAM, ...Q(20) }, ctxJee());
  assert.equal(jee.spec.exam.category, JEE);
  assert.equal(jee.spec.topics, null);
  assert.equal(jee.choose, null, "the old exam's 'Which one?' is gone");
  assert.equal(view.question.id, "topics");
  assert.ok(view.question.offers.some((o) => o.kind === "subject" && o.row.name === "Physics"));
});

await test("personal and off topic: the example from the student's exam; with no exam, the first sentence and the exams", () => {
  const { state, view } = say(start().state, { ending: "personal" });
  assert.deepEqual(view.lines, ["Do not type phone numbers, e-mail or other personal details here. Type like this: Arithmetic, 15 questions, 21 min."]);
  assert.equal(view.question, null);
  assert.equal(state.tally["phone:personal"], 1);
  const none = say(M.startTalk(ctxMts({ index: null }), null).state, { ending: "off_topic" }, ctxMts({ index: null }));
  assert.deepEqual(none.view.lines, ["This only makes tests."]);
  assert.deepEqual(labels(none.view), ["SSC MTS", "JEE Main"]);
  assert.equal(none.state.tally["phone:off_topic"], 1);
});

await test("cannot-do with several codes: every code's line, in ASK_UNSUPPORTED order, with its answer or link", () => {
  const { state, view } = say(start().state, { ending: "unsupported:full_paper", unsupported: ["repeat_last", "full_paper", "marks", "negative_marking"] });
  assert.deepEqual(view.lines, ["Marks and negative marking cannot be set yet.", "Full papers are in the mock library.", "Your earlier tests are in My tests."]);
  assert.deepEqual(view.links, ["library", "my_tests"]);
  assert.equal(state.tally["phone:unsupported:full_paper"], 1);
  assert.equal(state.tally["phone:unsupported:repeat_last"], 1);
  assert.equal(state.tally["phone:unsupported:marks"], 1);
  const carried = say(start().state, { change: topics([MATHS]), unsupported: ["new_questions", "other"] }, ctxMts(), { kind: "read" });
  assert.deepEqual(carried.view.lines, [C.cannotDo.new_questions, C.cannotDo.other]);
  assert.deepEqual(extraLabels(carried.view), ["Only questions not seen before"]);
  assert.equal(carried.view.question.id, "size", "the reading carries on");
});

await test("exam_missing:other (only Gemini caught it): no name; the exam tap reads the message again", () => {
  const { state, view } = say(start().state, { by: "ai", ending: "exam_missing:other" }, ctxMts(), { kind: "read" }, "kept text");
  assert.deepEqual(view.lines, ["MockSetu has no questions for that exam yet. You can practise:"]);
  assert.equal(tap(state, view.question.offers[0]).view.reread, "kept text");
});

// ─── [10] replies, undo, per-subject numbers ────────────────────────────────
section("[10] replies to the open question; undo; per-subject numbers");

await test("yes = the first answer; any = the default; all = the most allowed; a unit word = that answer", () => {
  const sized = say(start().state, topics([MATHS])).state;
  assert.deepEqual(say(sized, { reply: "yes" }).state.spec.questions, { kind: "number", n: 10, by: "student" });
  const any = say(sized, { reply: "any" });
  assert.deepEqual(any.state.spec.questions, { kind: "number", n: 25, by: "default" });
  assert.ok(!any.view.lines.includes(C.summaryDefaultTaken), "answered, not missed");
  assert.deepEqual(say(sized, { reply: "all" }).state.spec.questions, { kind: "all", by: "student" });
  const topicsOpen = say(start().state, Q(20)).state;
  assert.deepEqual(say(topicsOpen, { reply: "all" }).state.spec.topics, { all: true, rows: [], except: [] });
  assert.deepEqual(say(topicsOpen, { reply: "any" }).state.spec.topics, { all: true, rows: [], except: [] });
  const unitOpen = say(sized, { bare_number: 30 }).state;
  assert.deepEqual(say(unitOpen, { reply: "minutes" }).state.spec.time, { kind: "total_minutes", value: 30, by: "student" });
  assert.deepEqual(say(unitOpen, { reply: "questions" }).state.spec.questions, { kind: "number", n: 30, by: "student" });
  const hoursOpen = say(say(start().state, { ...topics([MATHS]), ...Q(20) }).state, { small_time: 2 }).state;
  assert.deepEqual(say(hoursOpen, { reply: "minutes" }).state.spec.time, { kind: "total_minutes", value: 2, by: "student" });
  assert.deepEqual(say(hoursOpen, { reply: "hours" }).state.spec.time, { kind: "total_minutes", value: 120, by: "student" });
  const missed = say(unitOpen, { reply: "hours" });
  assert.equal(missed.view.question.id, "unit", "a reply that does not fit is a miss");
  assert.equal(missed.state.misses, 1);
});

await test("undo: one step back, and only one", () => {
  let { state, view } = say(start().state, { ...topics([MATHS]), ...Q(20), ...MIN(20) });
  ({ state, view } = say(state, Q(40)));
  assert.equal(view.undo, true);
  ({ state, view } = M.talk(state, { kind: "undo" }, ctxMts()));
  assert.equal(state.spec.questions.n, 20);
  assert.equal(view.undo, false);
  ({ state, view } = M.talk(state, { kind: "undo" }, ctxMts()));
  assert.equal(state.spec.questions.n, 20, "one step only");
  assert.deepEqual([view.lines, view.question, view.summary], [[], null, null], "a second Undo adds nothing to the thread");
});

await test("per-subject numbers: the count is their sum; the builder's sections hold them, or 'They are mixed'", () => {
  const split = [{ row: MT(MATHS), questions: 10 }, { row: MT(REASONING), questions: 10 }];
  let { state, view } = say(start().state, { split });
  assert.deepEqual(state.spec.questions, { kind: "number", n: 20, by: "student" });
  assert.equal(view.question.id, "time", "the number is known");
  assert.deepEqual(view.lines, []);
  ({ state, view } = tap(state, view.question.offers[0]));
  const h = M.talk(state, { kind: "see" }, ctxMts()).view.handoff;
  assert.deepEqual(h.split.map((p) => [p.row.name, p.questions]), [[MATHS, 10], [REASONING, 10]]);
  const mixed = say(start().state, { split: [{ row: MT("Percentage"), questions: 3 }, { row: MT(REASONING), questions: 10 }] });
  assert.deepEqual(mixed.view.lines, ["They are mixed: 13 questions. To set a number for each, open More options on Your test."]);
  const perPick = say(start().state, { ...topics(["Arithmetic"]), per_pick: 5 });
  assert.deepEqual(perPick.state.spec.questions, { kind: "number", n: 14, by: "student" }, "5 + 4 + 5: each topic gives at most what it holds");
  assert.deepEqual(perPick.view.lines, ["They are mixed: 14 questions. To set a number for each, open More options on Your test."]);
});

await test("Skip: once the topics are known; hands off with the missing parts as the defaults; See waits for nothing missing", () => {
  const none = M.talk(start().state, { kind: "skip" }, ctxMts());
  assert.equal(none.view.handoff, null, "no topics: nothing to hand off");
  let { state, view } = say(start().state, topics(["Number Series"]));
  assert.equal(view.skip, true);
  assert.equal(M.talk(state, { kind: "see" }, ctxMts()).view.handoff, null, "See only when nothing is missing");
  ({ state, view } = M.talk(state, { kind: "skip" }, ctxMts()));
  assert.equal(view.handoff.n, 12, "25, fewer: Number Series holds 12");
  assert.deepEqual(view.handoff.time, { kind: "suggested" });
  assert.equal(state.done, true);
  assert.equal(M.talk(state, { kind: "reading", reading: R({ change: Q(5) }), text: "x" }, ctxMts()).view.canSend, false, "handed off: nothing more to send");
  const typed = M.talk(say(start().state, { ...topics([MATHS]), ...MIN(30) }).state, { kind: "skip" }, ctxMts()).view.handoff;
  assert.deepEqual([typed.n, typed.time], [25, { kind: "own", minutes: 30 }], "the typed time kept");
});

await test("an answer type the exam lacks is dropped with its line", () => {
  const facets = { ...MTS_TREE.facets, answer_types: [{ v: "single", n: 672 }] };
  const { state, view } = say(start(ctxMts({ facets })).state, { ...topics([MATHS]), ...Q(20), ...MIN(20), answer_type: "numeric" }, ctxMts({ facets }));
  assert.deepEqual(view.lines, ["No questions of that kind in these topics yet."]);
  assert.equal(state.spec.answer_type, null);
  const ok = say(start().state, { ...topics([MATHS]), ...Q(20), ...MIN(20), answer_type: "numeric" });
  assert.ok(ok.view.need, "the exam has numeric questions: their counts are fetched");
  assert.deepEqual(ok.view.need.filters.answer_types, ["numeric"]);
});

// ─── [11] failures and tallies ──────────────────────────────────────────────
section("[11] plan 18: failure lines; the phone's tally keys");

await test("busy, failed, bad request: the line and what was understood, or the format line", () => {
  const ex = "Arithmetic, 15 questions, 21 min";
  assert.deepEqual(say(start().state, { change: topics([MATHS]) }, ctxMts(), { kind: "failed", code: "ai_busy" }).view.lines, ["Google's AI is busy right now. Here is what MockSetu understood. Check it before you start."]);
  // (final) T-5: on a phone the window covers the whole screen and holds no Build a test: the line says to close it first.
  assert.deepEqual(say(start().state, { leftover: ["zzz"] }, ctxMts(), { kind: "failed", code: "ai_failed" }).view.lines.slice(0, 1), [`The AI could not read this. Type like this: ${ex}. Or close this window and tap Build a test.`]);
  assert.equal(say(start().state, { leftover: ["zzz"] }, ctxMts(), { kind: "failed", code: "bad_request" }).view.lines[0], `The AI could not read this. Type like this: ${ex}. Or close this window and tap Build a test.`);
  assert.equal(C.failureTail(false, null), "Or close this window and tap Build a test.", "the form with no example");
  assert.equal(C.failFailed(false, null), "The AI could not read this. Or close this window and tap Build a test.");
});

await test("the daily and site limits are said once; held back counts; Log in; the test limit stops sending; off says nothing", () => {
  let { state, view } = say(start().state, { change: topics([MATHS]), leftover: ["x"] }, ctxMts(), { kind: "held_back", reason: "daily_limit", sent: 20 });
  assert.equal(view.lines[0], "You have sent 20 messages to the AI today, the most for one day. You get 20 more tomorrow. Here is what MockSetu understood. Check it before you start.");
  assert.equal(state.tally["phone:held_back"], 1);
  ({ state, view } = say(state, { change: Q(10), leftover: ["y"] }, ctxMts(), { kind: "failed", code: "daily_limit", sent: 20 }));
  assert.ok(!view.lines.some((l) => l.startsWith("You have sent")), "once");
  ({ state, view } = say(state, { leftover: ["y"] }, ctxMts(), { kind: "held_back", reason: "site_limit" }));
  assert.ok(view.lines[0].startsWith("The AI cannot read more messages today."));
  ({ state, view } = say(state, { leftover: ["y"] }, ctxMts(), { kind: "failed", code: "site_limit" }));
  assert.ok(!view.lines.some((l) => l.startsWith("The AI cannot read")), "once");
  const out = say(start().state, { change: topics([MATHS]) }, ctxMts(), { kind: "failed", code: "signed_out" });
  assert.equal(out.view.lines[0], "Log in again to use the AI. Here is what MockSetu understood. Check it before you start.");
  assert.deepEqual(out.view.links, ["login"]);
  const lim = say(start().state, { change: topics([MATHS]) }, ctxMts(), { kind: "failed", code: "test_limit" });
  assert.deepEqual(lim.view.lines, ["You have reached today's limit for custom tests. Try again tomorrow."]);
  assert.equal(lim.view.canSend, false);
  assert.equal(say(lim.state, { change: Q(5) }).view.canSend, false, "nothing to send after");
  const off = say(start().state, { change: topics([MATHS]) }, ctxMts(), { kind: "failed", code: "off" });
  assert.deepEqual(off.view.lines, []);
  const status = say(start().state, { change: topics([MATHS]), leftover: ["x"] }, ctxMts(), { kind: "held_back", reason: "status_failed" });
  assert.deepEqual(status.view.lines, ["Could not understand 'x'."]);
  assert.equal(status.state.tally["phone:held_back"], 1);
});

await test("(fix 8, Q-1) the admin's messages per student per day set to 0: the day's limit says the site's sentence, never 'You have sent 0 messages'; 1 and 20 as before", () => {
  const ex = "Arithmetic, 15 questions, 21 min";
  for (const u of [true, false]) {
    for (const e of [null, ex]) {
      const line = C.failDailyLimit(0, u, e);
      assert.equal(line, C.failSiteLimit(u, e), `understood ${u}, example ${e}`);
      assert.ok(line.startsWith("The AI cannot read more messages today."), line);
      assert.ok(!line.includes("0 messages") && !line.includes("0 more"), line);
    }
  }
  assert.ok(C.failDailyLimit(1, false, null).startsWith("You have sent 1 message to the AI today, the most for one day. You get 1 more tomorrow."));
  assert.ok(C.failDailyLimit(20, false, null).startsWith("You have sent 20 messages to the AI today, the most for one day. You get 20 more tomorrow."));
  // In the conversation: held back by a limit of 0, the site's sentence, once; a second held-back message says nothing.
  let { state, view } = say(start().state, { change: topics([MATHS]), leftover: ["x"] }, ctxMts(), { kind: "held_back", reason: "daily_limit", sent: 0 });
  assert.equal(view.lines[0], "The AI cannot read more messages today. Here is what MockSetu understood. Check it before you start.");
  ({ state, view } = say(state, { change: Q(10), leftover: ["y"] }, ctxMts(), { kind: "held_back", reason: "daily_limit", sent: 0 }));
  assert.ok(!view.lines.some((l) => l.startsWith("The AI cannot read") || l.startsWith("You have sent")), `once: ${JSON.stringify(view.lines)}`);
});

await test("tally: phone_only for a message fully read with no call; noteKeys in the fixed order, at most 12", () => {
  let { state } = say(start().state, { change: topics([MATHS]) });
  assert.equal(state.tally["phone:phone_only"], 1);
  ({ state } = say(state, { change: Q(10) }, ctxMts(), { kind: "read" }));
  assert.equal(state.tally["phone:phone_only"], 1, "Gemini read it: not the phone's");
  for (let i = 0; i < 20; i++) ({ state } = say(state, { ending: "off_topic" }));
  const keys = M.noteKeys(state);
  assert.equal(keys.length, 12);
  assert.deepEqual(keys.slice(0, 2), ["phone:phone_only", "phone:off_topic"]);
  assert.ok(keys.every((k) => M.ASK_TALLY_PHONE_KEYS.includes(k)));
  assert.deepEqual(M.noteKeys({ tally: {} }), []);
});

// ─── [12] handoff.ts ────────────────────────────────────────────────────────
section("[12] handoff.ts: the spec and the notes on the phone");

const base = (over = {}) => ({ ...M.emptySpec(), exam: MTS_EXAM, ...over });
const hand = (spec, over = {}) => M.makeHandoffSpec({ spec, index: MTS_INDEX, limits: LIMITS, pace: 81, ai: false, ...over });

await test("rows, except, filters, n, every time kind, mode, lines", () => {
  const h = hand(base({ topics: { all: true, rows: [], except: [MT(ENGLISH)] }, questions: { kind: "number", n: 30, by: "student" }, time: { kind: "seconds_per_question", value: 90, by: "student" }, mode: "practice", answer_type: "mcq", paper_type: "pyq", years: [2023], history: "unseen" }));
  assert.deepEqual(h.rows, []);
  assert.deepEqual(h.except, [MT(ENGLISH)]);
  assert.deepEqual(h.filters, { paper_types: ["pyq"], years: [2023], papers: [], answer_types: ["single", "multi"], history: "unseen" });
  assert.deepEqual(h.time, { kind: "own", minutes: 45 });
  assert.equal(h.mode, "practice");
  assert.deepEqual(h.lines, ["Made from what you typed. Check it, then start."], "mode said: no Exam mode line");
  const t = (time, n = 20) => hand(base({ topics: { all: false, rows: [MT(MATHS)], except: [] }, questions: { kind: "number", n, by: "student" }, time })).time;
  assert.deepEqual(t({ kind: "total_minutes", value: 15, by: "student" }), { kind: "own", minutes: 15 });
  assert.deepEqual(t({ kind: "total_minutes", value: 999, by: "student" }), { kind: "own", minutes: 300 });
  assert.deepEqual(t({ kind: "seconds_per_question", value: 600, by: "student" }, 100), { kind: "own", minutes: 300 }, "clamped to max_minutes");
  assert.deepEqual(t({ kind: "seconds_per_question", value: 1, by: "student" }, 20), { kind: "own", minutes: 1 }, "at least 1");
  assert.deepEqual(t({ kind: "suggested", value: null, by: "student" }), { kind: "suggested" });
  assert.deepEqual(t({ kind: "suggested", value: null, by: "default" }), { kind: "suggested" });
  assert.deepEqual(t(null), { kind: "suggested" });
  assert.deepEqual(t({ kind: "none", value: null, by: "student" }), { kind: "none" });
});

await test("n: a default 25 (fewer), all, clamped to what is held and the limit; nothing in it → null", () => {
  assert.equal(hand(base({ topics: { all: false, rows: [MT("Number Series")], except: [] } })).n, 12);
  assert.equal(hand(base({ topics: { all: false, rows: [MT(MATHS)], except: [] } })).n, 25);
  assert.equal(hand(base({ topics: { all: true, rows: [], except: [] }, questions: { kind: "all", by: "student" } })).n, 100);
  assert.equal(hand(base({ topics: null })), null);
  assert.equal(hand(base({ topics: { all: false, rows: [{ mkey: "gone", name: "Gone" }], except: [] } })), null);
  const every = M.emptySpec();
  assert.equal(hand({ ...every, topics: { all: true, rows: [], except: [] } }), null, "no exam");
  const filteredEmpty = M.buildTreeIndex({ ...MTS_TREE, nodes: MTS_TREE.nodes.filter((n) => n.id !== "r-ns") });
  assert.equal(hand(base({ topics: { all: false, rows: [MT("Number Series")], except: [] }, history: "unseen" }), { filtered: filteredEmpty }), null, "a test with nothing in it is never handed off");
});

await test("split only when the sections hold it exactly", () => {
  const two = [{ row: MT(MATHS), questions: 10 }, { row: MT(REASONING), questions: 15 }];
  const spec = base({ topics: { all: false, rows: [MT(MATHS), MT(REASONING)], except: [] }, split: two, questions: { kind: "number", n: 25, by: "student" } });
  assert.equal(hand(spec).split.length, 2);
  assert.deepEqual(hand({ ...spec, questions: { kind: "number", n: 30, by: "student" } }).split, [], "the sum must be n");
  assert.deepEqual(hand({ ...spec, topics: { all: false, rows: [MT(MATHS), MT(REASONING), MT(GA)], except: [] } }).split, [], "a section with no number");
  const over = [{ row: MT(MATHS), questions: 10 }, { row: MT(REASONING), questions: 140 }];
  assert.equal(M.splitHolds(over, spec.topics, MTS_INDEX), null, "more than a section holds");
  const chapters = [{ row: MT("Arithmetic"), questions: 5 }, { row: MT("Mensuration"), questions: 5 }];
  assert.equal(M.splitHolds(chapters, { all: false, rows: [MT("Arithmetic"), MT("Mensuration")], except: [] }, MTS_INDEX).length, 2, "by chapter");
  const topicsSplit = [{ row: MT("Percentage"), questions: 2 }, { row: MT("Profit and Loss"), questions: 2 }];
  assert.equal(M.splitHolds(topicsSplit, { all: false, rows: [MT("Percentage"), MT("Profit and Loss")], except: [] }, MTS_INDEX), null, "by topic is not the builder's sections");
});

class Store {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const Broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };

await test("the hand-off spec in storage: write, read, remove; bad JSON, v ≠ 1, a wrong shape read as none", () => {
  const s = new Store();
  const h = hand(base({ topics: { all: false, rows: [MT(MATHS)], except: [] } }));
  assert.equal(M.writeHandoff(s, h), true);
  assert.deepEqual(M.readHandoff(s), h);
  assert.ok(s.getItem("ct-ask-spec-v1"));
  M.removeHandoff(s);
  assert.equal(M.readHandoff(s), null);
  for (const bad of ["{", "null", "[]", JSON.stringify({ ...h, v: 2 }), JSON.stringify({ ...h, categories: [] }), JSON.stringify({ ...h, n: 0 }), JSON.stringify({ ...h, time: { kind: "own" } }), JSON.stringify({ ...h, mode: "x" }), JSON.stringify({ ...h, filters: { ...h.filters, history: "never" } }), JSON.stringify({ ...h, rows: [{ mkey: "" }] }), JSON.stringify({ ...h, ai: "yes" })]) {
    s.setItem("ct-ask-spec-v1", bad);
    assert.equal(M.readHandoff(s), null, bad.slice(0, 60));
  }
  s.setItem("ct-ask-spec-v1", JSON.stringify({ ...h, filters: { ...h.filters, papers: ["p1"] } }));
  assert.deepEqual(M.readHandoff(s).filters.papers, [], "papers always []");
  assert.equal(M.writeHandoff(Broken, h), false);
  assert.equal(M.readHandoff(Broken), null);
  assert.equal(M.readHandoff(null), null);
});

await test("the guest's note: read and removed together, good for 15 minutes; the privacy flag", () => {
  const s = new Store();
  const t0 = 1_800_000_000_000;
  M.writeOpenNote(s, t0);
  assert.equal(s.getItem("ct-ask-open"), String(t0));
  assert.equal(M.takeOpenNote(s, t0 + 15 * 60 * 1000), true, "15 minutes exactly");
  assert.equal(s.getItem("ct-ask-open"), null, "removed");
  assert.equal(M.takeOpenNote(s, t0), false, "gone after one read");
  M.writeOpenNote(s, t0);
  assert.equal(M.takeOpenNote(s, t0 + 15 * 60 * 1000 + 1), false, "older than 15 minutes");
  assert.equal(s.getItem("ct-ask-open"), null, "removed anyway");
  M.writeOpenNote(s, t0 + 5000);
  assert.equal(M.takeOpenNote(s, t0), false, "from the future");
  s.setItem("ct-ask-open", "soon");
  assert.equal(M.takeOpenNote(s, t0), false);
  assert.equal(M.takeOpenNote(Broken, t0), false);
  assert.equal(M.privacySeen(s), false);
  M.markPrivacySeen(s);
  assert.equal(s.getItem("ct-ask-privacy-v1"), "1");
  assert.equal(M.privacySeen(s), true);
  assert.equal(M.privacySeen(Broken), false);
});

await test("copy: the ruled lines stand; no line says 'I' or 'real exam papers'", () => {
  assert.deepEqual([...C.ASK_RULED_LINES], ["Create custom test with AI", "This is not a chat bot.", "The AI does not write questions."]);
  const strings = Object.values(C).filter((v) => typeof v === "string");
  for (const s of strings) {
    assert.ok(!/\bI\b/.test(s), `"I" in ${s}`);
    assert.ok(!/real exam papers/i.test(s), s);
  }
  assert.equal(C.whereMany(2, 3), "these two chapters");
  assert.equal(C.handoffTopicsGoneNamed(["Percentage"]), "Some topics in this test no longer exist: Percentage.");
});

// ─── [15] (review) conversations in odd orders ──────────────────────────────
// A hostile second pass: paths the first builder did not walk. Each test names
// the defect it pins; the (review) mutants in [14] prove the checks bite.
section("[15] (review) conversations in odd orders");

await test("(review) undo after a second-miss default takes back the default only; after a tap and after 'koi bhi' too; a plain miss is no step", () => {
  let r = walk(start(), (s) => say(s, topics(["Analogy"])), (s) => say(s, { leftover: ["hmm"] }), (s) => say(s, { leftover: ["hmm"] }));
  assert.equal(r.state.spec.questions.n, 25);
  assert.ok(r.view.lines.includes(C.summaryDefaultTaken));
  r = M.talk(r.state, { kind: "undo" }, ctxMts());
  assert.deepEqual(r.state.spec.topics.rows.map((x) => x.name), ["Analogy"], "the topics stay: only the default goes");
  assert.equal(r.state.spec.questions, null);
  assert.equal(r.view.question.id, "size");
  const again = M.talk(r.state, { kind: "undo" }, ctxMts());
  assert.deepEqual([again.view.lines, again.view.question, again.view.summary], [[], null, null], "one step only");

  let t = say(start().state, topics(["Analogy"]));
  t = tap(t.state, t.view.question.offers[0]);
  assert.equal(t.state.spec.questions.n, 10);
  t = M.talk(t.state, { kind: "undo" }, ctxMts());
  assert.equal(t.state.spec.questions, null);
  assert.equal(t.view.question.id, "size");

  let k = walk(start(), (s) => say(s, topics(["Analogy"])), (s) => say(s, { reply: "any" }));
  assert.equal(k.state.spec.questions.n, 25);
  assert.ok(!k.view.lines.includes(C.summaryDefaultTaken), "'koi bhi' answers: no 'not answered' line");
  k = M.talk(k.state, { kind: "undo" }, ctxMts());
  assert.equal(k.state.spec.questions, null);
  assert.deepEqual(k.state.spec.topics.rows.map((x) => x.name), ["Analogy"]);

  const miss = M.talk(walk(start(), (s) => say(s, topics(["Analogy"])), (s) => say(s, { leftover: ["hmm"] })).state, { kind: "undo" }, ctxMts());
  assert.equal(miss.state.spec.topics, null, "after one miss, Undo takes back the last change made: the topics");
});

await test("(review) the short test's subject answered by 'haan', 'sab' or 'koi bhi': 10 questions and nothing more asked; 'haan' replaces earlier picks", () => {
  const toOne = () => walk(start(), (s) => say(s, { ending: "stress" }), (s) => tap(s, { kind: "short_test" }));
  for (const [reply, names, all] of [["yes", [MATHS], false], ["all", [], true], ["any", [], true]]) {
    const r = say(toOne().state, { reply });
    assert.equal(r.view.question, null, reply);
    assert.equal(r.state.spec.questions.n, 10, reply);
    assert.equal(r.state.spec.topics.all, all, reply);
    assert.deepEqual(r.state.spec.topics.rows.map((x) => x.name), names, reply);
    assert.equal(r.view.summary, `SSC MTS · ${all ? "Everything" : MATHS} · 10 questions · ${sugg(10)} min`, reply);
  }
  const mid = walk(start(), (s) => say(s, { ...topics(["Analogy"]), ...Q(30) }), (s) => say(s, { ending: "stress" }), (s) => tap(s, { kind: "short_test" }), (s) => say(s, { reply: "yes" }));
  assert.deepEqual(mid.state.spec.topics.rows.map((x) => x.name), [MATHS], "one subject: the earlier pick is replaced");
  assert.equal(mid.state.spec.questions.n, 10);
});

await test("(review) 'Which one?' answered by typing one of its rows: added to the picks, not asked again; a row it did not offer leaves it open", () => {
  const ask = () => walk(start(), (s) => say(s, { ...topics(["Percentage"]), ...Q(5), ...MIN(5) }), (s) => say(s, { choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } }));
  let r = ask();
  assert.equal(r.view.question.id, "which_one");
  r = say(r.state, topics(["Number Series"]));
  assert.equal(r.view.question, null);
  assert.deepEqual(r.state.spec.topics.rows.map((x) => x.name), ["Percentage", "Number Series"]);
  assert.equal(r.view.summary, "SSC MTS · Percentage, Number Series · 5 questions · 5 min");
  assert.equal(say(ask().state, topics(["Mensuration"])).view.question.id, "which_one");
  // A new "Which one?" after a miss is a new question: its first miss asks it again, its second takes every row.
  let n = say(ask().state, { leftover: ["hmm"] });
  n = say(n.state, { choose: { phrase: "arithmetic", rows: [MT("Profit and Loss"), MT("Time and Work")] } });
  n = say(n.state, { leftover: ["hmm"] });
  assert.equal(n.view.question.id, "which_one", "asked again, not defaulted on its first miss");
  assert.ok(!n.view.lines.includes(C.summaryDefaultTaken));
  n = say(n.state, { leftover: ["hmm"] });
  assert.deepEqual(n.state.spec.topics.rows.map((x) => x.name), ["Percentage", "Profit and Loss", "Time and Work"]);
});

await test("(review) an answer of an older question tapped later never drops what the open question waits for", () => {
  let r = walk(start(), (s) => say(s, topics(["Time and Work"])), (s) => say(s, { bare_number: 30 }));
  assert.equal(r.view.question.id, "unit");
  r = tap(r.state, { kind: "subject", row: MT(GA), n: 168 });
  assert.equal(r.view.question.id, "unit", "the bare 30 still waits for its unit");
  assert.equal(r.view.question.text, "Do you mean 30 questions or 30 min?");
  r = tap(r.state, r.view.question.offers[0]);
  assert.equal(r.state.spec.questions.n, 30);

  let w = say(start().state, { choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } });
  const oldRow = w.view.question.offers[0];
  w = tap(w.state, w.view.question.offers[1]);
  w = say(w.state, { choose: { phrase: "arithmetic", rows: [MT("Percentage"), MT("Profit and Loss")] } });
  assert.equal(w.view.question.id, "which_one");
  w = tap(w.state, oldRow);
  assert.equal(w.view.question.id, "which_one", "an old row does not close the new question");
  assert.deepEqual(labels(w.view), ["Percentage (5 questions)", "Profit and Loss (4 questions)"]);
});

await test("(review) everything less every subject is nothing: the topics are asked again, no card, nothing handed off", () => {
  const subjects = [MATHS, REASONING, GA, ENGLISH].map(MT);
  let r = say(start().state, { topics: { change: "replace", all: true, rows: [], except: [] }, ...Q(10), ...MIN(10) });
  assert.ok(r.view.summary);
  r = say(r.state, { topics: { change: "remove", all: false, rows: subjects, except: [] } });
  assert.equal(r.view.summary, null);
  assert.equal(r.view.question.id, "topics");
  assert.equal(M.talk(r.state, { kind: "see" }, ctxMts()).view.handoff, null);
  const ai = say(start().state, { topics: { change: "replace", all: true, rows: [], except: subjects }, ...Q(10), ...MIN(10) });
  assert.equal(ai.view.summary, null);
  assert.equal(ai.view.question.id, "topics");
});

await test("(review) Skip with a part still waiting takes that part's own default, never 25 over a typed number", () => {
  let r = walk(start(), (s) => say(s, topics(["Time and Work"])), (s) => say(s, { bare_number: 30 }));
  let h = M.talk(r.state, { kind: "skip" }, ctxMts()).view.handoff;
  assert.deepEqual([h.n, h.time], [30, { kind: "suggested" }]);
  r = walk(start(), (s) => say(s, { ...topics(["Time and Work"]), ...Q(20) }), (s) => say(s, { small_time: 2 }));
  assert.equal(r.view.question.id, "hours_or_minutes");
  h = M.talk(r.state, { kind: "skip" }, ctxMts()).view.handoff;
  assert.deepEqual([h.n, h.time], [20, { kind: "own", minutes: 120 }]);
  r = walk(start(), (s) => say(s, topics(["Percentage"])), (s) => say(s, { choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } }));
  h = M.talk(r.state, { kind: "skip" }, ctxMts()).view.handoff;
  assert.deepEqual(h.rows.map((x) => x.name), ["Percentage", "Number Series", "Analogy"]);
  assert.equal(h.n, 25, "the three hold 42: 25");
});

await test("(review) the number asked comes back with more topics, never after the student typed a new one", () => {
  let r = say(start().state, { ...topics(["Percentage", "Profit and Loss"]), ...Q(20), ...MIN(15) });
  const addAll = r.view.extras[0];
  let typed = say(r.state, Q(6));
  typed = tap(typed.state, addAll);
  assert.equal(typed.state.spec.questions.n, 6, "the 6 typed after Only 9 stands");
  r = say(r.state, topics(["Analogy"], "add"));
  assert.equal(r.state.spec.questions.n, 20, "20 again: the three topics hold 34");
  assert.deepEqual(r.view.lines, []);
  r = say(r.state, topics(["Analogy"], "remove"));
  assert.deepEqual(r.view.lines, ["Only 9 questions in these two topics — set to 9."]);
});

await test("(review) per-subject numbers that will not reach Your test as they are get 'They are mixed' with the final count, once", () => {
  const split = [{ row: MT(MATHS), questions: 10 }, { row: MT(REASONING), questions: 10 }];
  let r = say(start().state, { split, ...Q(30), ...MIN(30) });
  assert.deepEqual(r.view.lines, [C.splitMixed(30)], "30 typed beside 10 + 10");
  assert.deepEqual(M.talk(r.state, { kind: "see" }, ctxMts()).view.handoff.split, []);
  r = say(start().state, { split, ...MIN(30) });
  assert.deepEqual(r.view.lines, [], "the sections hold 10 + 10");
  assert.equal(M.talk(r.state, { kind: "see" }, ctxMts()).view.handoff.split.length, 2);
  r = say(r.state, { questions: { kind: "delta", n: 5 } });
  assert.deepEqual(r.view.lines, [C.splitMixed(25)], "25 is no longer 10 + 10");
  const h = M.talk(r.state, { kind: "see" }, ctxMts()).view.handoff;
  assert.deepEqual([h.n, h.split], [25, []]);
  assert.deepEqual(say(r.state, MIN(40)).view.lines, [], "said once");
});

await test("(review) per-topic numbers given before the topics become the count when the topics come; with a total typed, the total stands", () => {
  let r = say(start().state, { per_pick: 5, ...MIN(20) });
  assert.equal(r.view.question.id, "topics");
  r = tap(r.state, { kind: "subject", row: MT(REASONING), n: 137 });
  assert.equal(r.state.spec.questions.n, 15, "5 from each of Number Series, Analogy and Non Verbal Reasoning");
  assert.deepEqual(r.view.lines, [C.splitMixed(15)]);
  assert.equal(r.view.question, null);
  const t = say(start().state, { ...topics([REASONING]), per_pick: 5, ...Q(30), ...MIN(20) });
  assert.equal(t.state.spec.questions.n, 30);
  assert.deepEqual(t.view.lines, [C.splitMixed(30)]);
  // The topics from a second miss's default (Everything): 5 from each of the nine leaf rows, one of which holds 4.
  const d = missTwice(say(start().state, { per_pick: 5, ...MIN(20) }).state);
  assert.equal(d.state.spec.questions.n, 44);
  assert.deepEqual(d.view.lines.slice(-2), [C.summaryDefaultTaken, C.splitMixed(44)]);
  assert.equal(d.view.question, null, "not How many?: the count is known");
  // Per-topic numbers over the limit: the limit's line, then the mixed line with the final count.
  const big = say(start().state, { per_pick: 50, ...MIN(20) });
  const b2 = tap(big.state, { kind: "everything", n: 672 });
  assert.deepEqual(b2.view.lines, [C.overQuestions(100), C.splitMixed(100)]);
});

await test("(review) counts fetched for one exam are never read against another; undo across an exam change moves the hub back (examFor)", () => {
  let r = say(start().state, { ...topics(["Analogy"]), ...Q(10), ...MIN(10), years: [2024] });
  const lateKey = r.view.need.key;
  r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
  r = M.talk(r.state, { kind: "filtered", key: lateKey, index: MTS_INDEX }, ctxJee());
  assert.equal(r.view.question, null, "a late answer for SSC MTS shows nothing under JEE Main");
  r = say(r.state, { topics: { change: "replace", all: false, rows: [rowOf(JEE_INDEX, "Physics")], except: [] } }, ctxJee());
  assert.ok(r.view.need, "JEE Main's own counts are asked for");
  assert.notEqual(r.view.need.key, lateKey);

  let u = say(start().state, { ...topics(["Analogy"]), ...Q(10), ...MIN(10) });
  u = tap(u.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
  const exams = [MTS_EXAM, JEE_EXAM];
  assert.deepEqual(M.examFor(u.state, { kind: "undo" }, exams), MTS_EXAM, "the caller fetches SSC MTS for this undo");
  u = M.talk(u.state, { kind: "undo" }, ctxMts());
  assert.deepEqual(u.view.examTap, MTS_EXAM, "the hub follows the undo");
  assert.equal(u.view.summary, "SSC MTS · Analogy · 10 questions · 10 min");
  assert.deepEqual(M.examFor(u.state, { kind: "tap", offers: [{ kind: "exam", category: JEE, name: "JEE Main" }] }, exams), JEE_EXAM);
  assert.deepEqual(M.examFor(u.state, { kind: "reading", reading: R({ change: { exam: JEE_EXAM } }), text: "" }, exams), JEE_EXAM);
  // (review 2, R2) A stress, off-topic or cannot-do ending settles the exam it names; distress and personal details settle none.
  assert.deepEqual(M.examFor(u.state, { kind: "reading", reading: R({ ending: "stress", change: { exam: JEE_EXAM } }), text: "" }, exams), JEE_EXAM, "a stress ending settles the exam it names");
  assert.deepEqual(M.examFor(u.state, { kind: "reading", reading: R({ ending: "distress", change: { exam: JEE_EXAM } }), text: "" }, exams), MTS_EXAM, "distress sets no exam");
  assert.deepEqual(M.examFor(u.state, { kind: "see" }, exams), MTS_EXAM);
});

await test("(review) with no exam settled an older topic tap sets nothing; the exam tapped next starts clean", () => {
  const noIdx = ctxMts({ index: null, facets: null });
  let r = M.startTalk(noIdx, null);
  r = tap(r.state, { kind: "exam", category: MTS, name: "SSC MTS" });
  r = M.talk(r.state, { kind: "undo" }, noIdx);
  assert.equal(r.state.spec.exam, null);
  r = tap(r.state, { kind: "subject", row: MT(MATHS), n: 180 });
  assert.equal(r.state.spec.topics, null);
  assert.equal(r.view.question.id, "exam");
  r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
  assert.equal(r.state.spec.topics, null, "no SSC MTS rows under JEE Main");
  assert.deepEqual(r.view.opening, JEE_EXAM);
});

await test("(review) after the test limit mid-chat no tap, Skip or See hands a test off", () => {
  let r = say(start().state, { ...topics(["Analogy"]), ...Q(10) });
  const offer = r.view.question.offers[0];
  r = say(r.state, MIN(10), ctxMts(), { kind: "failed", code: "test_limit" });
  assert.equal(r.view.canSend, false);
  for (const input of [{ kind: "tap", offers: [offer] }, { kind: "skip" }, { kind: "see" }]) {
    const v = M.talk(r.state, input, ctxMts()).view;
    assert.deepEqual([v.handoff, v.summary, v.canSend], [null, null, false], input.kind);
  }
});

// (fix 8 S-1) Once the day's test limit is met in a chat the thread is closed: the step that meets it offers no
// "Undo that", and every later step changes nothing and offers nothing (a button that leads to dead buttons is a bug).
/** Analogy and 10 questions settled ("How long?" open, an Undo point held), then a message whose call was refused. */
function limitMet(code) {
  const r = say(start().state, { ...topics(["Analogy"]), ...Q(10) });
  assert.ok(r.state.undo, "the state holds an Undo point");
  assert.ok(r.view.question?.offers?.length, "answers on the screen");
  const ai = code === "daily_limit" ? { kind: "failed", code, sent: 20 } : { kind: "failed", code };
  return { before: r, lim: say(r.state, MIN(10), ctxMts(), ai) };
}
/** The view of a step that offers nothing at all. */
const CLOSED_VIEW = {
  lines: [],
  question: null,
  extras: [],
  links: [],
  skip: false,
  summary: null,
  undo: false,
  need: null,
  reread: null,
  rereads: [],
  examTap: null,
  opening: null,
  handoff: null,
  canSend: false,
  ending: null,
};
/** The state but for what talkStep resets on every step (the step's own size notes). */
const keptPart = (st) => {
  const { sizeNotes: _n, ...rest } = st;
  void _n;
  return rest;
};

await test("(fix 8 S-1) a: the test limit met while an Undo point is held: the test-limit line, no 'Undo that', no question, nothing to send", () => {
  const { lim } = limitMet("test_limit");
  assert.deepEqual(lim.view.lines, [C.failTestLimit]);
  assert.equal(lim.view.undo, false, "no 'Undo that' under the test-limit line");
  assert.equal(lim.view.question, null);
  assert.equal(lim.view.canSend, false);
  assert.equal(lim.state.spec.time, null, "what the message said is not applied");
});

await test("(fix 8 S-1) b: after the test limit an undo, a tap, Skip, See, a late filter count or a reading changes nothing and offers nothing", () => {
  const { before, lim } = limitMet("test_limit");
  const offer = before.view.question.offers[0];
  const inputs = [
    { kind: "undo" },
    { kind: "tap", offers: [offer] },
    { kind: "tap", offers: [{ kind: "exam", category: JEE, name: "JEE Main" }] },
    { kind: "skip" },
    { kind: "see" },
    { kind: "filtered", key: M.filterKey(lim.state.spec), index: MTS_INDEX },
    { kind: "reading", reading: R({ change: { ...MIN(10) } }), text: "10 min", ai: { kind: "phone" } },
  ];
  for (const input of inputs) {
    const out = M.talk(lim.state, input, ctxMts());
    assert.deepEqual(keptPart(out.state), keptPart(lim.state), `${input.kind}: the state is as it was`);
    assert.deepEqual(out.view, CLOSED_VIEW, `${input.kind}: the view offers nothing`);
  }
  // One after the other, too: an undo, then the tap of what it would have brought back.
  let r = M.talk(lim.state, { kind: "undo" }, ctxMts());
  r = M.talk(r.state, { kind: "tap", offers: [offer] }, ctxMts());
  assert.deepEqual(keptPart(r.state), keptPart(lim.state));
  assert.deepEqual(r.view, CLOSED_VIEW);
});

await test("(fix 8 S-1) c: the control, the day's message limit in its place: 'Undo that' is offered and takes the step back as before", () => {
  const { before, lim } = limitMet("daily_limit");
  assert.ok(lim.view.lines[0].startsWith("You have sent 20 messages"));
  assert.equal(lim.view.undo, true, "Undo offered");
  assert.equal(lim.view.canSend, true);
  assert.equal(lim.state.spec.time?.value, 10, "the message is read on the phone and applied");
  const back = M.talk(lim.state, { kind: "undo" }, ctxMts());
  assert.deepEqual(back.state.spec, before.state.spec, "Undo takes the time back");
  assert.equal(back.state.undo, null);
  assert.equal(back.view.canSend, true);
  assert.equal(back.view.question?.id, before.view.question.id, "the question is asked again");
  const tapped = M.talk(back.state, { kind: "tap", offers: [before.view.question.offers[0]] }, ctxMts());
  assert.notDeepEqual(tapped.state.spec, back.state.spec, "a tap works");
  assert.ok(M.talk(lim.state, { kind: "see" }, ctxMts()).view.handoff, "See hands the test off");
});

await test("(review) after 'MockSetu has no NEET questions yet' the exams are the open question: a 'haan' then taps no older answer", () => {
  let r = walk(start(), (s) => say(s, topics(["Analogy"])), (s) => say(s, { ending: "exam_missing:neet" }, ctxMts(), { kind: "phone" }, "NEET biology"));
  assert.equal(r.state.open, "exam");
  r = say(r.state, { reply: "yes" }, ctxMts(), { kind: "phone" }, "haan");
  assert.equal(r.state.spec.questions, null, "the size answers shown before are not taken");
  // (final review, T-1) The message stays kept: "Which exam?" stays open until an exam is tapped or named.
  assert.equal(r.view.lines[0], C.endingExamUnsettled);
  assert.equal(r.view.question.id, "exam");
  assert.deepEqual(r.state.kept.map((k) => k.text), ["NEET biology"]);
});

await test("(review) 'Add all of …' says the subject's count under the filters", () => {
  let r = say(start().state, { ...topics(["Percentage", "Profit and Loss"]), ...Q(20), ...MIN(15), years: [2024] });
  const half = M.buildTreeIndex({ ...MTS_TREE, total: 336, nodes: MTS_TREE.nodes.map((x) => ({ ...x, n: Math.max(1, Math.floor(x.n / 2)) })) });
  r = M.talk(r.state, { kind: "filtered", key: r.view.need.key, index: half }, ctxMts());
  assert.deepEqual(r.view.lines, ["Only 4 questions in these two topics — set to 4."]);
  assert.deepEqual(extraLabels(r.view), ["Add all of Numerical and Mathematical Ability (90 questions)"]);
  // A late answer for filters no longer set never replaces the counts in use.
  const staleKey = M.filterKey({ ...r.state.spec, years: [2023] });
  r = M.talk(r.state, { kind: "filtered", key: staleKey, index: MTS_INDEX }, ctxMts());
  r = say(r.state, topics(["Analogy"], "add"));
  assert.equal(r.view.need, null, "the counts under 2024 are still held");
  assert.deepEqual(r.view.lines, ["Only 16 questions in these 3 topics — set to 16."]);
});

await test("(review) a fixed reply that fits no answer of the open question: the not-understood line, the format again, the question again", () => {
  const r = walk(start(), (s) => say(s, { choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } }), (s) => say(s, { reply: "minutes" }));
  assert.deepEqual(r.view.lines, ["Could not understand that.", C.typeLike(M.askExamples(MTS_INDEX, 81, LIMITS).english)]);
  assert.equal(r.view.question.id, "which_one");
});

await test("(review) distress shows the helpline line alone — no question, answers, links, Skip, card or Undo — with an exam or without", () => {
  const noIdx = ctxMts({ index: null, facets: null });
  const withExam = walk(start(), (s) => say(s, topics(["Analogy"])), (s) => say(s, { ending: "distress" }));
  const noExam = walk(M.startTalk(noIdx, null), (s) => say(s, { ending: "distress" }, noIdx));
  const aiRead = walk(start(), (s) => say(s, topics(["Analogy"])), (s) => say(s, { by: "ai", intent: "distress" }, ctxMts(), { kind: "read" }));
  for (const r of [withExam, noExam, aiRead]) {
    const v = r.view;
    assert.deepEqual(v.lines, [C.endingDistress]);
    assert.deepEqual([v.question, v.extras, v.links, v.skip, v.summary, v.undo, v.handoff], [null, [], [], false, null, false, null]);
  }
});

await test("(review) 'Which exam?' is settled by an exam alone: every other reply keeps it open and sets nothing", () => {
  const readings = [
    { reply: "yes" }, { reply: "any" }, { reply: "all" }, { reply: "questions" }, { reply: "minutes" }, { reply: "hours" },
    { bare_number: 30 }, { small_time: 2 }, { ...topics(["Analogy"]), ...Q(20) }, { choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } },
    { unsupported: ["difficulty"] }, { leftover: ["kuch"] }, { intent: "unclear" }, { mode: "practice" }, { questions: { kind: "delta", n: 5 } },
  ];
  const noIdx = ctxMts({ index: null, facets: null });
  let r = M.startTalk(noIdx, null);
  for (const [i, over] of readings.entries()) {
    r = say(r.state, over, noIdx, { kind: "phone" }, `message ${i}`);
    assert.equal(r.view.ending, "exam_unsettled", JSON.stringify(over));
    assert.equal(r.view.question.id, "exam");
    assert.deepEqual(r.state.spec, M.emptySpec(), JSON.stringify(over));
  }
  r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
  // (final review, T-1) No message replaces the one kept: each is read in the order typed — at most five, the
  // first and the newest four.
  const n = readings.length;
  assert.equal(r.view.reread, "message 0", "the first message is never replaced");
  assert.deepEqual(r.view.rereads.map((k) => k.text), ["message 0", `message ${n - 4}`, `message ${n - 3}`, `message ${n - 2}`, `message ${n - 1}`]);
});

await test("(review) at most five answers in view when add_all and cannot-do answers pile up under a question", () => {
  const r = say(start().state, { ...topics(["Percentage", "Number Series"]), ...Q(40), unsupported: ["explanations", "new_questions"] });
  assert.equal(r.view.question.id, "time");
  assert.equal(r.view.question.offers.length + r.view.extras.length, 5);
});

await test("(review) a bare number past what the topics hold and the limit: the unit answer is the most allowed, with no limit line after", () => {
  let r = walk(start(), (s) => say(s, topics([MATHS])), (s) => say(s, { bare_number: 200 }));
  assert.deepEqual(labels(r.view), ["100 questions", "200 min"]);
  r = tap(r.state, r.view.question.offers[0]);
  assert.equal(r.state.spec.questions.n, 100);
  assert.deepEqual(r.view.lines, []);
});

await test("(review) add_all at the admin's limits: Only N first, then the limit's line when the number comes back", () => {
  const ctx = ctxMts({ limits: { max_questions: 15, max_minutes: 300 } });
  let r = say(start(ctx).state, { ...topics(["Percentage", "Profit and Loss"]), ...Q(20), ...MIN(15) }, ctx);
  assert.deepEqual(r.view.lines, ["Only 9 questions in these two topics — set to 9."]);
  r = tap(r.state, r.view.extras[0], ctx);
  assert.deepEqual(r.view.lines, ["15 is the most in one test — set to 15."]);
  assert.equal(M.talk(r.state, { kind: "see" }, ctx).view.handoff.n, 15);
});

await test("(review) the stress path with no exam settled: the exam, then one subject, then the card for 10 at the suggested time", () => {
  const noIdx = ctxMts({ index: null, facets: null });
  let r = say(M.startTalk(noIdx, null).state, { ending: "stress" }, noIdx);
  assert.equal(r.view.question, null, "no exams under the stress line");
  r = tap(r.state, r.view.extras[0], noIdx);
  assert.equal(r.view.question.id, "exam");
  r = tap(r.state, r.view.question.offers[0]);
  assert.equal(r.view.question.id, "one_subject");
  assert.equal(r.view.opening, null);
  r = tap(r.state, r.view.question.offers[2]);
  assert.equal(r.view.question, null);
  assert.equal(r.view.summary, `SSC MTS · ${GA} · 10 questions · ${sugg(10)} min`);
  const h = M.talk(r.state, { kind: "see" }, ctxMts()).view.handoff;
  assert.deepEqual([h.n, h.time, h.rows.map((x) => x.name)], [10, { kind: "suggested" }, [GA]]);
});

await test("(review) another exam named after topics, a filter and 'Which one?': the old exam's rows, waiting parts and counts go", () => {
  let r = say(start().state, { ...topics(["Analogy"]), ...Q(10), years: [2024] });
  r = M.talk(r.state, { kind: "filtered", key: r.view.need.key, index: MTS_INDEX }, ctxMts());
  r = say(r.state, { choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } });
  assert.equal(r.view.question.id, "which_one");
  r = say(r.state, { exam: JEE_EXAM, topics: { change: "replace", all: false, rows: [rowOf(JEE_INDEX, "Physics")], except: [] } }, ctxJee());
  assert.deepEqual(r.state.spec.topics.rows.map((x) => x.name), ["Physics"]);
  assert.equal(r.state.choose, null);
  assert.equal(JSON.parse(r.view.need.key)[0], JEE, "JEE Main's own filtered counts are asked for");
});

await test("(review) no line any walk above can show says 'I' or 'real exam papers' (the worded functions too)", () => {
  const ex = "Percentage, 15 questions, 20 min";
  const worded = [
    C.openingLead("SSC MTS"), C.askUnit(30), C.askHoursOrMinutes(2), C.unitReason("Percentage", 5), C.unitReasonMany(9),
    C.answerSize(22, false, "given", 30), C.answerTime(34), C.answerAddAll(MATHS, 180), C.summaryExcept([GA]),
    C.typeLike(ex), C.endingOffTopic(ex), C.endingPersonal(null), C.endingExamMissing("NEET"), C.endingExamMissing(null),
    C.splitMixed(20), C.onlyFound(9, C.whereMany(2, 4)), C.overQuestions(100), C.overMinutes(300), C.notFound("x", "SSC MTS"),
    C.notUnderstood("x"), C.notUnderstood(null), C.filterNoYears([2021]), C.failBusy(true, ex), C.failFailed(false, ex),
    C.failDailyLimit(20, false, null), C.failSiteLimit(true, ex), C.failSignedOut(false, ex), C.handoffTopicsGoneNamed(["A"]),
    ...Object.values(C.cannotDo),
  ];
  for (const s of worded) {
    assert.ok(!/\bI\b/.test(s), `"I" in ${s}`);
    assert.ok(!/real exam papers/i.test(s), s);
  }
});

// ─── [16] (review 2) R2: an ending keeps the exam the message names ─────────
section("[16] (review 2) R2: a cannot-do, off-topic or stress ending settles the exam the message names");
{
  const EXAMS2 = [MTS_EXAM, JEE_EXAM];
  const noIdx = ctxMts({ index: null, facets: null });
  const reading = (over) => ({ kind: "reading", reading: R(over), text: "typed" });

  await test("(review 2) cannot-do naming JEE Main with no exam settled (golden w3-cannot-do-11): settled, never asked for again, nothing else applied", () => {
    let r = M.startTalk(noIdx, null);
    assert.equal(r.view.question.id, "exam");
    const input = reading({ ending: "unsupported:full_paper", unsupported: ["full_paper"], change: { exam: JEE_EXAM, ...topics(["Physics"], "replace", JEE_INDEX) } });
    assert.deepEqual(M.examFor(r.state, input, EXAMS2), JEE_EXAM, "the caller fetches JEE Main's tree for this step");
    r = M.talk(r.state, input, ctxJee());
    assert.equal(r.view.ending, "unsupported:full_paper");
    assert.deepEqual(r.view.lines, [C.cannotDo.full_paper]);
    assert.deepEqual(r.view.links, ["library"]);
    assert.equal(r.view.question, null, "'Which exam?' is not asked again");
    assert.equal(r.state.spec.exam.category, JEE);
    assert.equal(r.state.spec.topics, null, "nothing else of the message is applied");
    assert.equal(r.state.open, null, "the exam question is no longer open");
    assert.equal(r.view.examTap ?? null, null, "a typed exam does not move the hub's exam");
    assert.equal(r.view.undo, true, "the settled exam can be undone");
    // The next message reads on against JEE Main.
    const next = say(r.state, topics(["Physics"], "replace", JEE_INDEX), ctxJee());
    assert.notEqual(next.view.question?.id, "exam");
    assert.equal(next.state.spec.exam.category, JEE);
    const back = M.talk(r.state, { kind: "undo" }, noIdx);
    assert.equal(back.state.spec.exam, null, "Undo takes the exam back");
  });

  await test("(review 2) stress naming an exam with none settled: settled; the short test goes straight to the subjects", () => {
    let r = M.startTalk(noIdx, null);
    const input = reading({ ending: "stress", intent: "stress", change: { exam: MTS_EXAM } });
    assert.deepEqual(M.examFor(r.state, input, EXAMS2), MTS_EXAM);
    r = M.talk(r.state, input, ctxMts());
    assert.deepEqual(r.view.lines, [C.endingStress]);
    assert.equal(r.view.question, null);
    assert.equal(r.state.spec.exam.category, MTS);
    r = tap(r.state, r.view.extras[0]);
    assert.equal(r.view.question.id, "one_subject", "not 'Which exam?'");
  });

  await test("(review 2) off topic naming an exam with none settled: the whole line with that exam's example, no exams shown", () => {
    const r = M.talk(M.startTalk(noIdx, null).state, reading({ ending: "off_topic", intent: "off_topic", change: { exam: MTS_EXAM } }), ctxMts());
    assert.deepEqual(r.view.lines, [C.endingOffTopic(M.askExamples(MTS_INDEX, 81, LIMITS).english)]);
    assert.equal(r.view.question, null);
    assert.equal(r.state.spec.exam.category, MTS);
  });

  await test("(review 2) a cannot-do naming another exam than the settled one: that exam, the old exam's picks gone", () => {
    let r = say(start().state, { ...topics([MATHS]), ...Q(20), choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] } });
    assert.ok(r.state.choose);
    const input = reading({ ending: "unsupported:full_paper", unsupported: ["full_paper"], change: { exam: JEE_EXAM } });
    assert.deepEqual(M.examFor(r.state, input, EXAMS2), JEE_EXAM);
    r = M.talk(r.state, input, ctxJee());
    assert.equal(r.state.spec.exam.category, JEE);
    assert.equal(r.state.spec.topics, null);
    assert.equal(r.state.choose, null, "the old exam's 'Which one?' is gone");
    assert.equal(r.view.question, null);
    assert.equal(r.view.undo, true);
  });

  await test("(review 2) distress and personal details settle nothing, even naming an exam", () => {
    for (const ending of ["distress", "personal"]) {
      const input = reading({ ending, change: { exam: JEE_EXAM } });
      const st = M.startTalk(noIdx, null).state;
      assert.equal(M.examFor(st, input, EXAMS2), null, ending);
      const r = M.talk(st, input, noIdx);
      assert.equal(r.state.spec.exam, null, ending);
      assert.equal(r.view.question?.id ?? null, ending === "personal" ? "exam" : null, ending);
    }
    const settled = M.talk(start().state, reading({ ending: "distress", change: { exam: JEE_EXAM } }), ctxMts());
    assert.equal(settled.state.spec.exam.category, MTS, "distress never switches the exam");
  });
}

// ─── [17] (integration) the integrator's polish list, the reading side ─────
// Item 3: a bare request is not "not understood"; item 7 (contract 13.61): one test decides a cannot-do
// ending, whoever read the message; item 8: words quoted back are the student's own. Messages are read
// by the real reader (read.ts, tidy.ts) and walked through talk.ts as turn.ts walks them.
section("[17] (integration) a bare request; one cannot-do test for both readers; words quoted as typed");
{
  const EXAMS2 = [MTS_EXAM, JEE_EXAM];
  const BARE = ["ek test banao", "test bana do", "make a test", "mujhe test chahiye"];
  /** The phone's reading of `text` against the state's spec and open question, as turn.ts reads it. */
  const phoneRead = (st, text, index = MTS_INDEX) => M.readMessage({ tidied: M.tidy(text), exams: EXAMS2, spec: st.spec, asked: st.open, index });
  const typed = (st, text, ctx = ctxMts()) => M.talk(st, { kind: "reading", reading: phoneRead(st, text, ctx.index), text, ai: { kind: "phone" } }, ctx);
  const subjects = [MATHS, REASONING, GA, ENGLISH];
  const NOT_UNDERSTOOD = C.notUnderstood(null);
  const TYPE_LIKE = C.typeLike(M.askExamples(MTS_INDEX, 81, LIMITS).english);

  await test("(integration) item 3: the four bare requests are read with every word a filler (nothing set, nothing left over)", () => {
    for (const text of BARE) {
      const r = phoneRead(start().state, text);
      assert.deepEqual([r.ending, r.change, r.leftover, r.reply, r.bare_number], [null, {}, [], null, null], text);
    }
  });

  await test("(integration) item 3: a bare request as the first message gets the topics question alone — no 'Could not understand that.', no 'Type like this', nothing counted as not understood", () => {
    for (const text of BARE) {
      const r = typed(start().state, text);
      assert.deepEqual(r.view.lines, [], text);
      assert.equal(r.view.question?.id, "topics", text);
      assert.equal(r.view.question.text, C.askTopics, text);
      assert.deepEqual(r.view.question.offers.filter((o) => o.kind === "subject").map((o) => o.row.name), subjects, `${text}: every subject`);
      assert.ok(r.view.question.offers.some((o) => o.kind === "everything"), `${text}: Everything`);
      assert.equal(r.state.tally["phone:not_understood"], undefined, text);
      assert.equal(r.state.misses, 0, text);
    }
  });

  await test("(integration) item 3: the same message while 'What do you want to practise?' is open is a miss: the two lines stay; a second miss takes Everything", () => {
    let r = typed(start().state, "ek test banao");
    assert.equal(r.state.open, "topics");
    assert.deepEqual(r.state.spec.topics, null, "only the exam is known");
    r = typed(r.state, "ek test banao");
    assert.deepEqual(r.view.lines, [NOT_UNDERSTOOD, TYPE_LIKE]);
    assert.equal(r.view.question.id, "topics", "asked again");
    assert.equal(r.state.misses, 1);
    r = typed(r.state, "make a test");
    assert.deepEqual(r.state.spec.topics, { all: true, rows: [], except: [] }, "the default: Everything");
    assert.ok(r.view.lines.includes(C.summaryDefaultTaken), "said so");
  });

  await test("(integration) item 3: the same message while 'How long?' is open is a miss: the two lines stay; a second takes the default", () => {
    let r = say(start().state, { ...topics([MATHS]), ...Q(20) });
    assert.equal(r.view.question.id, "time");
    r = typed(r.state, "test bana do");
    assert.deepEqual(r.view.lines, [NOT_UNDERSTOOD, TYPE_LIKE]);
    assert.equal(r.view.question.id, "time");
    assert.equal(r.state.misses, 1);
    r = typed(r.state, "test bana do");
    assert.equal(r.view.question, null);
    assert.ok(r.view.lines.includes(C.summaryDefaultTaken));
    assert.equal(r.state.spec.time.kind, "suggested");
  });

  await test("(integration) item 3: the same message once the summary is showing keeps the two lines", () => {
    let r = say(start().state, { ...topics([MATHS]), ...Q(20), ...MIN(30) });
    assert.ok(r.view.summary, "the card is showing");
    r = typed(r.state, "mujhe test chahiye");
    assert.deepEqual(r.view.lines, [NOT_UNDERSTOOD, TYPE_LIKE]);
  });

  await test("(integration) item 3: with Gemini's own 'unclear' as the first message the two lines stay", () => {
    const r = say(start().state, { by: "ai", intent: "unclear" }, ctxMts(), { kind: "read" }, "ek test banao");
    assert.deepEqual(r.view.lines, [NOT_UNDERSTOOD, TYPE_LIKE]);
    assert.equal(r.view.question.id, "topics");
  });

  await test("(integration) item 3: a first message with a word left over keeps its 'Could not understand' line, as before", () => {
    const r = typed(start().state, "ek important test banao");
    assert.deepEqual(r.view.lines, [C.notUnderstood("important")]);
    assert.equal(r.view.question.id, "topics");
    assert.equal(r.state.tally["phone:not_understood"], 1);
  });

  await test("(integration) item 3: after 'Which exam?' is answered by a tap, the kept bare request gets the topics question alone", () => {
    const noIdx = ctxMts({ index: null, facets: null });
    let r = M.startTalk(noIdx, null);
    r = M.talk(r.state, { kind: "reading", reading: phoneRead(r.state, "ek test banao", null), text: "ek test banao", ai: { kind: "phone" } }, noIdx);
    assert.equal(r.view.ending, "exam_unsettled");
    r = tap(r.state, { kind: "exam", category: MTS, name: "SSC MTS" });
    assert.equal(r.view.reread, "ek test banao");
    r = M.talk(r.state, { kind: "reading", reading: M.readMessage({ tidied: M.tidy("ek test banao"), exams: EXAMS2, spec: r.state.spec, asked: r.state.open, index: MTS_INDEX, reread: true }), text: "ek test banao", ai: { kind: "phone" } }, ctxMts());
    assert.deepEqual(r.view.lines, []);
    assert.equal(r.view.question.id, "topics");
  });

  // Item 7 — "2023 shift 2 wala paper": the full-paper line and its link from either reader, nothing else.
  const SENT = M.buildOutline(MTS_INDEX, MTS);
  const FULL_PAPER = { intent: "build", unsupported: ["full_paper"], years: [2023] };
  const shown = (r) => ({ lines: r.view.lines, links: r.view.links, question: r.view.question, extras: r.view.extras, summary: r.view.summary, ending: r.view.ending });

  await test("(integration) item 7: '2023 shift 2 wala paper' gives the same lines, link and question read by the phone alone and through Gemini's reply", () => {
    const text = "2023 shift 2 wala paper";
    const st = start().state;
    const phone = typed(st, text);
    assert.equal(phone.view.ending, "unsupported:full_paper");
    assert.deepEqual(phone.view.lines, [C.cannotDo.full_paper]);
    assert.deepEqual(phone.view.links, ["library"]);
    // Gemini's reading of the same words (full_paper and the year 2023, nothing else), as talk.ts gets it.
    const ai = M.readReply({ parse: FULL_PAPER, sent: SENT, tidied: M.tidy(text), spec: st.spec, exams: EXAMS2 });
    assert.equal(ai.ending, "unsupported:full_paper", "years alone do not keep Gemini's reading going");
    const viaAi = M.talk(st, { kind: "reading", reading: ai, text, ai: { kind: "read" } }, ctxMts());
    assert.deepEqual(shown(viaAi), shown(phone));
    assert.equal(viaAi.state.spec.years.length, 0, "the year is not applied");
  });

  await test("(integration) item 7: the same with a word the phone leaves over, so Gemini is asked and the two readings merge", () => {
    const st = start().state;
    const text = "2023 shift 2 wala paper important";
    const p = phoneRead(st, text);
    assert.deepEqual([p.ending, p.leftover, p.change.years], [null, ["important"], [2023]], "the phone ends nothing: a word is left over");
    const ai = M.readReply({ parse: FULL_PAPER, sent: SENT, tidied: M.tidy(text), spec: st.spec, exams: EXAMS2 });
    const merged = M.mergeReadings(p, ai);
    assert.equal(merged.ending, "unsupported:full_paper", "the phone's years do not keep the merged reading going either");
    const viaAi = M.talk(st, { kind: "reading", reading: merged, text, ai: { kind: "read" } }, ctxMts());
    assert.deepEqual(shown(viaAi), shown(typed(st, "2023 shift 2 wala paper")));
    // With a count the reading carries on, from either reader: the line beside the next question.
    const withCount = "2023 shift 2 wala paper ke 20 sawal important";
    const p2 = phoneRead(st, withCount);
    const m2 = M.mergeReadings(p2, M.readReply({ parse: { ...FULL_PAPER, questions: 20 }, sent: SENT, tidied: M.tidy(withCount), spec: st.spec, exams: EXAMS2 }));
    assert.equal(m2.ending, null);
    const carried = M.talk(st, { kind: "reading", reading: m2, text: withCount, ai: { kind: "read" } }, ctxMts());
    assert.deepEqual(carried.view.lines.slice(0, 1), [C.cannotDo.full_paper]);
    assert.equal(carried.view.ending, null, "the line beside the reading, no ending");
    assert.equal(carried.state.spec.questions?.n, 20, "the count applied");
  });

  // Item 8 — the phrase in "Could not understand '…'" reads as typed.
  await test("(integration) item 8: 'Could not understand' quotes '12th' and '90%' as typed, and a two-word phrase with its one space", () => {
    assert.deepEqual(typed(start().state, "12th ke sawal").view.lines.slice(0, 1), [C.notUnderstood("12th")]);
    assert.equal(C.notUnderstood("12th"), "Could not understand '12th'.");
    assert.deepEqual(typed(start().state, "90% wale questions").view.lines.slice(0, 1), [C.notUnderstood("90%")]);
    assert.deepEqual(typed(start().state, "class 12th ke sawal").view.lines.slice(0, 1), [C.notUnderstood("class 12th")]);
  });
}

// ─── [18] (review 2b) a hostile second pass over the reading side, in the conversation ─
// Item 3 too wide: messages that read to nothing but are not requests keep "Could not understand that.".
// Item 7 and R5 line by line: every cannot-do code alone, in pairs, with each other part, read by the phone
// and through Gemini's reply (and through the merge, with a word left over): the same lines, links, question,
// extras, card and ending. R2 through the merge: the exam the message names is settled, with Undo.
section("[18] (review 2b) a bare request is only fillers; one cannot-do test, line by line; R2 through Gemini's reply");
{
  const EXAMS2 = [MTS_EXAM, JEE_EXAM];
  const noIdx = ctxMts({ index: null, facets: null });
  const phoneRead = (st, text, index = MTS_INDEX) => M.readMessage({ tidied: M.tidy(text), exams: EXAMS2, spec: st.spec, asked: st.open, index });
  const typed = (st, text, ctx = ctxMts()) => M.talk(st, { kind: "reading", reading: phoneRead(st, text, ctx.index), text, ai: { kind: "phone" } }, ctx);
  const NOT_UNDERSTOOD = C.notUnderstood(null);
  const TYPE_LIKE = C.typeLike(M.askExamples(MTS_INDEX, 81, LIMITS).english);
  const SENT = M.buildOutline(MTS_INDEX, MTS);
  const SENT_J = M.buildOutline(JEE_INDEX, JEE);
  const lineOf = (name, sent = SENT) => ({ line: sent.rows.findIndex((r) => r.name === name) + 1, name });
  const shown = (r) => ({ lines: r.view.lines, links: r.view.links, question: r.view.question, extras: r.view.extras, summary: r.view.summary, ending: r.view.ending });

  await test("(review 2b) item 3: a first message that reads to nothing but is not a request keeps 'Could not understand that.' and 'Type like this'", () => {
    for (const text of ["?", "...", "nahi", "kam se kam", "sawal no 4", "Q4"]) {
      const p = phoneRead(start().state, text);
      assert.deepEqual([p.ending, p.change, p.leftover], [null, {}, []], `${text}: the phone reads nothing and leaves nothing over`);
      const r = typed(start().state, text);
      assert.deepEqual(r.view.lines, [NOT_UNDERSTOOD, TYPE_LIKE], text);
      assert.equal(r.view.question?.id, "topics", text);
    }
  });

  await test("(review 2b) item 3: fillers with 'haan' / 'ok' (fillers while nothing is open) are still a bare request", () => {
    for (const text of ["haan ek test banao", "ok"]) {
      const r = typed(start().state, text);
      assert.deepEqual(r.view.lines, [], text);
      assert.equal(r.view.question?.id, "topics", text);
    }
  });

  // Item 7 / R5: the same words read by either reader show the same thing.
  const CODES = { difficulty: "mushkil", negative_marking: "negative marking", marks: "marks", explanations: "explain", new_questions: "generate", full_paper: "full paper", other_language: "hindi me", repeat_last: "dobara" };
  const PARTS = {
    nothing: ["", {}],
    "a year": ["2023", { years: [2023] }],
    "a mode": ["practice mode", { mode: "practice" }],
    "a topic": ["percentage", { topics: { change: "replace", lines: [lineOf("Percentage")] } }],
    "a count": ["20 sawal", { questions: 20 }],
    "a time": ["30 min", { time: { kind: "total_minutes", value: 30 } }],
  };
  const codes = Object.keys(CODES);
  const combos = [...codes.map((c) => [c]), ...codes.flatMap((a, i) => codes.slice(i + 1).map((b) => [a, b]))];
  await test(`(review 2b) item 7: ${combos.length} code sets × ${Object.keys(PARTS).length} parts — the phone alone and Gemini's reply of the same words show the same, line by line`, () => {
    const diffs = [];
    for (const set of combos) {
      for (const [label, [partText, partForm]] of Object.entries(PARTS)) {
        const text = [...set.map((c) => CODES[c]), partText].filter(Boolean).join(" ");
        const st = start().state;
        const p = phoneRead(st, text);
        if (p.leftover.length || JSON.stringify(p.unsupported) !== JSON.stringify(set)) {
          diffs.push(`${text}: the phone did not read just ${set} (${JSON.stringify(p.unsupported)} / ${JSON.stringify(p.leftover)})`);
          continue;
        }
        const viaPhone = M.talk(st, { kind: "reading", reading: p, text, ai: { kind: "phone" } }, ctxMts());
        const ai = M.readReply({ parse: { intent: "build", unsupported: set, ...partForm }, sent: SENT, tidied: M.tidy(text), spec: st.spec, exams: EXAMS2 });
        const viaAi = M.talk(st, { kind: "reading", reading: ai, text, ai: { kind: "read" } }, ctxMts());
        if (JSON.stringify(shown(viaAi)) !== JSON.stringify(shown(viaPhone))) diffs.push(`${text} [${label}] Gemini ${JSON.stringify(shown(viaAi))} phone ${JSON.stringify(shown(viaPhone))}`);
        // Through the merge, with a word the phone leaves over (Gemini reads the same codes and part).
        const tw = `${text} important`;
        const pw = phoneRead(st, tw);
        const aw = M.readReply({ parse: { intent: "build", unsupported: set, ...partForm }, sent: SENT, tidied: M.tidy(tw), spec: st.spec, exams: EXAMS2 });
        const viaMerge = M.talk(st, { kind: "reading", reading: M.mergeReadings(pw, aw), text: tw, ai: { kind: "read" } }, ctxMts());
        if (JSON.stringify(shown(viaMerge)) !== JSON.stringify(shown(viaPhone))) diffs.push(`${tw} [${label}, merged] ${JSON.stringify(shown(viaMerge))} phone ${JSON.stringify(shown(viaPhone))}`);
        // Gemini naming only one of the phone's two codes: the merge shows both lines, as the phone alone does.
        if (set.length === 2) {
          const one = M.readReply({ parse: { intent: "build", unsupported: [set[1]], ...partForm }, sent: SENT, tidied: M.tidy(tw), spec: st.spec, exams: EXAMS2 });
          const viaOne = M.talk(st, { kind: "reading", reading: M.mergeReadings(pw, one), text: tw, ai: { kind: "read" } }, ctxMts());
          if (JSON.stringify(shown(viaOne)) !== JSON.stringify(shown(viaPhone))) diffs.push(`${tw} [${label}, Gemini names ${set[1]} only] ${JSON.stringify(shown(viaOne))} phone ${JSON.stringify(shown(viaPhone))}`);
        }
      }
    }
    assert.deepEqual(diffs, []);
  });

  await test("(review 2b) R5: 'other' beside each code and part — Gemini's reply ends exactly where the phone alone ends, with the 'other' line added", () => {
    const diffs = [];
    for (const c of codes) {
      for (const [label, [partText, partForm]] of Object.entries(PARTS)) {
        const text = [CODES[c], partText].filter(Boolean).join(" ");
        const st = start().state;
        const viaPhone = typed(st, text);
        const ai = M.readReply({ parse: { intent: "build", unsupported: [c, "other"], ...partForm }, sent: SENT, tidied: M.tidy(text), spec: st.spec, exams: EXAMS2 });
        const viaAi = M.talk(st, { kind: "reading", reading: ai, text, ai: { kind: "read" } }, ctxMts());
        const want = shown(viaPhone);
        if (viaAi.view.ending !== want.ending) diffs.push(`${text} [${label}] ending ${viaAi.view.ending} vs ${want.ending}`);
        const others = viaAi.view.lines.filter((l) => !want.lines.includes(l));
        if (JSON.stringify(others) !== JSON.stringify([C.cannotDo.other])) diffs.push(`${text} [${label}] extra lines ${JSON.stringify(others)}`);
      }
    }
    assert.deepEqual(diffs, []);
    // "other" alone with nothing else: no ending, its line, the next question.
    const st = start().state;
    const alone = M.talk(st, { kind: "reading", reading: M.readReply({ parse: { intent: "build", unsupported: ["other"] }, sent: SENT, tidied: M.tidy("kuch aisa"), spec: st.spec, exams: EXAMS2 }), text: "kuch aisa", ai: { kind: "read" } }, ctxMts());
    assert.deepEqual([alone.view.ending, alone.view.lines, alone.view.question?.id], [null, [C.cannotDo.other], "topics"]);
  });

  await test("(review 2b) R2 through Gemini's reply: 'jee main shift 1 ka pattern important' with no exam settled — the merged cannot-do settles JEE Main, as the phone alone does", () => {
    const st0 = M.startTalk(noIdx, null).state;
    const text = "jee main shift 1 ka pattern important";
    // turn.ts: the phone names JEE Main, reads again against its tree, leaves "important" over, asks Gemini.
    const first = phoneRead(st0, text, null);
    assert.equal(first.change.exam?.category, JEE);
    const spec = M.applyChange(st0.spec, { exam: JEE_EXAM });
    const again = M.readMessage({ tidied: M.tidy(text), exams: EXAMS2, spec, asked: st0.open, index: JEE_INDEX });
    const phone = again.change?.exam ? again : { ...again, change: { ...again.change, exam: JEE_EXAM } };
    assert.deepEqual([phone.ending, phone.leftover], [null, ["important"]]);
    const ai = M.readReply({ parse: { intent: "build", exam: "JEE Main", unsupported: ["full_paper"] }, sent: SENT_J, tidied: M.tidy(text), spec, exams: EXAMS2 });
    const merged = M.mergeReadings(phone, ai);
    const input = { kind: "reading", reading: merged, text, ai: { kind: "read" } };
    assert.deepEqual(M.examFor(st0, input, EXAMS2), JEE_EXAM, "the caller fetches JEE Main's tree for this step");
    const r = M.talk(st0, input, ctxJee());
    const alone = M.talk(st0, { kind: "reading", reading: M.readMessage({ tidied: M.tidy("jee main shift 1 ka pattern"), exams: EXAMS2, spec: st0.spec, asked: "exam", index: null }), text: "jee main shift 1 ka pattern", ai: { kind: "phone" } }, ctxJee());
    assert.deepEqual(shown(r), shown(alone));
    assert.equal(r.view.question, null, "'Which exam?' is never asked after it");
    assert.equal(r.state.spec.exam?.category, JEE);
    assert.equal(r.view.undo, true);
    assert.equal(M.talk(r.state, { kind: "undo" }, noIdx).state.spec.exam, null, "Undo takes the exam back");
  });

  await test("(review 2b) R2 through Gemini's reply: stress and off topic settle the exam named and close the old exam's open question; distress settles nothing", () => {
    for (const intent of ["stress", "off_topic", "distress"]) {
      // SSC MTS settled, "How long?" open; the message names JEE Main and leaves words over.
      let r = say(start().state, { ...topics([MATHS]), ...Q(20) });
      assert.equal(r.state.open, "time");
      const text = "jee main kal hai bahut ghabrahat";
      const again = M.readMessage({ tidied: M.tidy(text), exams: EXAMS2, spec: M.applyChange(r.state.spec, { exam: JEE_EXAM }), asked: r.state.open, index: JEE_INDEX });
      const phone = again.change?.exam ? again : { ...again, change: { ...again.change, exam: JEE_EXAM } };
      assert.ok(phone.leftover.length > 0, intent);
      const merged = M.mergeReadings(phone, M.readReply({ parse: { intent }, sent: SENT_J, tidied: M.tidy(text), spec: r.state.spec, exams: EXAMS2 }));
      const input = { kind: "reading", reading: merged, text, ai: { kind: "read" } };
      const ctx = intent === "distress" ? ctxMts() : ctxJee();
      assert.deepEqual(M.examFor(r.state, input, EXAMS2)?.category, intent === "distress" ? MTS : JEE, intent);
      r = M.talk(r.state, input, ctx);
      assert.equal(r.view.ending, intent, intent);
      assert.equal(r.state.spec.exam.category, intent === "distress" ? MTS : JEE, intent);
      if (intent !== "distress") {
        assert.equal(r.state.open, null, `${intent}: the old exam's question is closed`);
        assert.equal(r.view.undo, true, intent);
      }
    }
  });
}

// ─── [19] (integration 2) one line for all the left-over phrases of a message ─
// A long sentence read on the phone alone left several phrases over, and each got its own "Could not
// understand '…'." line: a wall of lines above the question. They are one line now (contract 13.74): up to
// three phrases quoted as typed, then "and other words"; one phrase reads as before.
section("[19] (integration 2) all the left-over phrases of a message in one line");
{
  const EXAMS2 = [MTS_EXAM, JEE_EXAM];
  const phoneRead = (st, text, index = MTS_INDEX) => M.readMessage({ tidied: M.tidy(text), exams: EXAMS2, spec: st.spec, asked: st.open, index });
  const typed = (st, text, ctx = ctxMts()) => M.talk(st, { kind: "reading", reading: phoneRead(st, text, ctx.index), text, ai: { kind: "phone" } }, ctx);
  const about = (r) => r.view.lines.filter((l) => l.startsWith("Could not understand"));

  await test("(integration 2) the line's words: one phrase as before, two and three joined with 'and', four or more end 'and other words', each phrase once", () => {
    assert.equal(C.notUnderstoodAll([]), "Could not understand that.");
    assert.equal(C.notUnderstoodAll(["important"]), "Could not understand 'important'.");
    assert.equal(C.notUnderstoodAll(["important"]), C.notUnderstood("important"));
    assert.equal(C.notUnderstoodAll(["important", "cutoff"]), "Could not understand 'important' and 'cutoff'.");
    assert.equal(C.notUnderstoodAll(["12th", "90%", "cutoff"]), "Could not understand '12th', '90%' and 'cutoff'.");
    assert.equal(C.notUnderstoodAll(["12th", "90%", "cutoff", "jaldi"]), "Could not understand '12th', '90%', 'cutoff' and other words.");
    assert.equal(C.notUnderstoodAll(["a", "b", "c", "d", "e", "f", "g"]), "Could not understand 'a', 'b', 'c' and other words.");
    assert.equal(C.notUnderstoodAll(["jaldi", "jaldi"]), "Could not understand 'jaldi'.");
    assert.equal(C.notUnderstoodAll(["jaldi", "important", "jaldi"]), "Could not understand 'jaldi' and 'important'.");
    assert.equal(C.notUnderstoodAll(["kuch mast sa", "jisme dimag lage"]), "Could not understand 'kuch mast sa' and 'jisme dimag lage'.");
    assert.equal(C.NOT_UNDERSTOOD_QUOTED, 3);
  });

  await test("(integration 2) one line for all the left-over phrases: two phrases, the count beside them still read", () => {
    const st = start().state;
    const text = "12th wale 20 sawal 90% cutoff";
    const p = phoneRead(st, text);
    assert.deepEqual(p.leftover, ["12th", "90% cutoff"], "the phone leaves two phrases over");
    const r = typed(st, text);
    assert.deepEqual(r.view.lines, ["Could not understand '12th' and '90% cutoff'."]);
    assert.equal(r.state.spec.questions?.n, 20, "the count is applied all the same");
    assert.equal(r.view.question?.id, "topics");
    assert.equal(r.state.tally["phone:not_understood"], 1, "counted once for the message, as before");
  });

  await test("(integration 2) one line for all the left-over phrases: a long sentence with four or more is one line ending 'and other words', and no 'Type like this'", () => {
    const st = start().state;
    const text = "mujhe kal exam hai jaldi se important sawal do percentage ke";
    const p = phoneRead(st, text);
    assert.ok(p.leftover.length >= 4, `left over: ${JSON.stringify(p.leftover)}`);
    const r = typed(st, text);
    assert.equal(about(r).length, 1, JSON.stringify(r.view.lines));
    assert.deepEqual(r.view.lines, [`Could not understand '${p.leftover[0]}', '${p.leftover[1]}', '${p.leftover[2]}' and other words.`]);
    assert.equal(r.view.question?.id, "topics", "the next question follows");
  });

  await test("(integration 2) one line for all the left-over phrases: after the cannot-do lines, once", () => {
    const st = start().state;
    const text = "percentage 20 questions please make it tough and tricky for tier 1 revision before friday";
    const p = phoneRead(st, text);
    assert.ok(p.leftover.length >= 2 && p.unsupported.length >= 1, JSON.stringify([p.leftover, p.unsupported]));
    const r = typed(st, text);
    assert.deepEqual(about(r), [C.notUnderstoodAll(p.leftover)]);
    const at = r.view.lines.indexOf(about(r)[0]);
    for (const code of p.unsupported) assert.ok(r.view.lines.indexOf(C.cannotDo[code]) >= 0 && r.view.lines.indexOf(C.cannotDo[code]) < at, `${code}: its line stands before`);
    assert.equal(r.state.spec.questions?.n, 5, "20 asked; this tree's Percentage holds 5 (Only 5)");
    assert.deepEqual(r.state.spec.topics?.rows.map((x) => x.name), ["Percentage"]);
  });

  await test("(integration 2) a reading that came through Gemini shows no left-over line at all, as before", () => {
    const st = start().state;
    const p = phoneRead(st, "12th wale 20 sawal 90% cutoff");
    const r = M.talk(st, { kind: "reading", reading: p, text: "12th wale 20 sawal 90% cutoff", ai: { kind: "read" } }, ctxMts());
    assert.deepEqual(about(r), []);
  });
}

section("[20] (final review) the message kept while 'Which exam?' is open; Undo across its exam; the same number again; 'Open My tests'");
{
  const PHONE = { kind: "phone" };
  const noIdx = ctxMts({ index: null, facets: null });
  const REQUEST = "physics ke 20 sawal 40 min";
  const keptTexts = (st) => (typeof st.kept === "string" ? [st.kept] : (st.kept ?? []).map((k) => k.text));
  const rereadTexts = (v) => (v.rereads ?? []).map((k) => k.text);
  /** The kept message read again after its exam was tapped or named, as turn.ts sends it (reread: true). */
  const reread = (st, over, ctx, text, ai = PHONE) => M.talk(st, { kind: "reading", reading: R(over), text, ai, reread: true }, ctx);
  const PHYSICS_20_40 = { change: { ...topics(["Physics"], "replace", JEE_INDEX), ...Q(20), ...MIN(40) } };
  const keptRequest = () => {
    const r = say(M.startTalk(noIdx, null).state, { ending: "exam_unsettled" }, noIdx, PHONE, REQUEST);
    assert.deepEqual(r.view.lines, [C.endingExamUnsettled]);
    return r;
  };

  await test("(final) T-1: a request kept while no exam is settled, then the exam TYPED by name: the request is read against that exam, nothing lost", () => {
    let r = keptRequest();
    r = say(r.state, { exam: JEE_EXAM }, ctxJee(), PHONE, "jee main");
    assert.equal(r.view.reread, REQUEST, "the kept request is handed back to be read again");
    assert.deepEqual(rereadTexts(r.view), [REQUEST]);
    assert.deepEqual(r.state.spec.exam, JEE_EXAM);
    assert.equal(r.view.question, null, "nothing is asked before the request is read");
    assert.equal(r.state.kept, null);
    assert.equal(r.view.examTap, null, "a typed exam stays the window's own (decision 50)");
    r = reread(r.state, PHYSICS_20_40, ctxJee(), REQUEST);
    assert.equal(r.view.summary, "JEE Main · Physics · 20 questions · 40 min");
  });

  await test("(final) T-1: a request kept, then 'ok' or 'haan': the request stays kept and the line stays true; the tap reads the request", () => {
    for (const filler of ["ok", "haan"]) {
      let r = keptRequest();
      r = say(r.state, { ending: "exam_unsettled" }, noIdx, PHONE, filler);
      assert.deepEqual(r.view.lines, [C.endingExamUnsettled], filler);
      assert.equal(r.view.question.id, "exam", filler);
      assert.deepEqual(keptTexts(r.state), [REQUEST], `${filler}: nothing added, nothing replaced`);
      r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
      assert.equal(r.view.reread, REQUEST, filler);
      assert.deepEqual(rereadTexts(r.view), [REQUEST], filler);
    }
  });

  await test("(final) T-1: a request kept, then a part of it ('15 min'): both are read after the tap, in the order typed", () => {
    let r = keptRequest();
    r = say(r.state, { ending: "exam_unsettled" }, noIdx, PHONE, "15 min");
    assert.deepEqual(keptTexts(r.state), [REQUEST, "15 min"]);
    r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
    assert.deepEqual(rereadTexts(r.view), [REQUEST, "15 min"]);
    assert.equal(r.view.reread, REQUEST);
  });

  await test("(final) T-1: the exam named with more in the same message ('jee main 15 min'): the kept request is read first, then that message", () => {
    let r = keptRequest();
    r = say(r.state, { exam: JEE_EXAM, ...MIN(15) }, ctxJee(), PHONE, "jee main 15 min");
    assert.deepEqual(rereadTexts(r.view), [REQUEST, "jee main 15 min"]);
    assert.equal(r.state.spec.time, null, "nothing of it applied before the request is read");
  });

  // (fix 8, P-2) The cap of five is about what is KEPT; the message that names the exam is never kept: it is read
  // after the kept ones, so a run is the kept list as it is (at most five), then that message.
  /** These kept in the order typed (no exam settled), then `named` typed: the view's rereads and the state. */
  const keptThenNamed = (texts, named, over) => {
    let r = M.startTalk(noIdx, null);
    for (const t of texts) r = say(r.state, { ending: "exam_unsettled" }, noIdx, PHONE, t);
    return { kept: keptTexts(r.state), r: say(r.state, over, ctxJee(), PHONE, named) };
  };
  const M5 = [REQUEST, "m1", "m2", "m3", "m4"];

  await test("(fix 8, P-2) five kept, then the exam named with more ('jee main 15 min'): all five are read again in the order typed, then that message", () => {
    const { kept, r } = keptThenNamed(M5, "jee main 15 min", { exam: JEE_EXAM, ...MIN(15) });
    assert.deepEqual(kept, M5, "five kept");
    assert.deepEqual(rereadTexts(r.view), [...M5, "jee main 15 min"], "the second is never pushed out");
    assert.equal(r.view.reread, REQUEST);
    assert.deepEqual(r.view.rereads.at(-1), { text: "jee main 15 min", aiRead: false, underPhone: false }, "that message is a new entry: nothing to leave out");
    assert.equal(r.state.spec.time, null, "nothing of it applied before the kept ones are read");
    assert.equal(r.state.kept, null);
    // Six typed: the cap of what is kept still keeps the first and the newest four; all five, then that message.
    const six = keptThenNamed([...M5, "m5"], "jee main 15 min", { exam: JEE_EXAM, ...MIN(15) });
    assert.deepEqual(rereadTexts(six.r.view), [REQUEST, "m2", "m3", "m4", "m5", "jee main 15 min"], "six typed: the five kept, then that message");
  });

  await test("(fix 8, P-2) unchanged: four kept + the exam named with more; five kept + the exam alone; six typed — the cap keeps the first and the newest four", () => {
    let { r } = keptThenNamed(M5.slice(0, 4), "jee main 15 min", { exam: JEE_EXAM, ...MIN(15) });
    assert.deepEqual(rereadTexts(r.view), [...M5.slice(0, 4), "jee main 15 min"]);
    ({ r } = keptThenNamed(M5, "jee main", { exam: JEE_EXAM }));
    assert.deepEqual(rereadTexts(r.view), M5, "the exam alone is not read again");
    const six = keptThenNamed([...M5, "m5"], "jee main", { exam: JEE_EXAM });
    assert.deepEqual(six.kept, [REQUEST, "m2", "m3", "m4", "m5"], "six typed: the first and the newest four are kept");
    assert.deepEqual(rereadTexts(six.r.view), [REQUEST, "m2", "m3", "m4", "m5"]);
  });

  await test("(final) T-1: with an exam settled, a message for an exam the library lacks stays kept through 'ok'; typing the exam's name reads it", () => {
    let r = say(start().state, { ending: "exam_missing:neet" }, ctxMts(), PHONE, "NEET biology 50 questions");
    r = say(r.state, {}, ctxMts(), PHONE, "ok");
    assert.equal(r.view.ending, "exam_unsettled");
    assert.deepEqual(r.view.lines, [C.endingExamUnsettled]);
    assert.equal(r.view.question.id, "exam");
    assert.deepEqual(keptTexts(r.state), ["NEET biology 50 questions"]);
    r = say(r.state, { exam: MTS_EXAM }, ctxMts(), PHONE, "ssc mts");
    assert.equal(r.view.reread, "NEET biology 50 questions");
    assert.deepEqual(r.state.spec.exam, MTS_EXAM);
  });

  await test("(final) T-1: a request read later on the phone alone stays so: AI reading read it, or it was typed while the line said nothing is sent", () => {
    const ai = say(start().state, { by: "ai", ending: "exam_missing:other" }, ctxMts(), { kind: "read" }, "kept text");
    assert.deepEqual(ai.state.kept, [{ text: "kept text", aiRead: true, underPhone: false }]);
    const line = M.talk(M.startTalk(noIdx, null).state, { kind: "reading", reading: R({ ending: "exam_unsettled" }), text: REQUEST, ai: PHONE, underPhone: true }, noIdx);
    assert.deepEqual(line.state.kept, [{ text: REQUEST, aiRead: false, underPhone: true }]);
    assert.deepEqual(keptRequest().state.kept, [{ text: REQUEST, aiRead: false, underPhone: false }]);
  });

  await test("(final) T-2: Undo after the exam tap of a kept request: 'Which exam?' again, the request still kept; another exam then reads it", () => {
    let r = keptRequest();
    r = tap(r.state, { kind: "exam", category: MTS, name: "SSC MTS" }, ctxMts());
    assert.equal(r.view.reread, REQUEST);
    r = reread(r.state, { change: { ...Q(20), ...MIN(40) }, leftover: ["physics"] }, ctxMts(), REQUEST);
    assert.equal(r.view.undo, true);
    r = M.talk(r.state, { kind: "undo" }, noIdx);
    assert.equal(r.view.question?.id, "exam", "back to Which exam?");
    assert.deepEqual(labels(r.view), ["SSC MTS", "JEE Main"]);
    assert.equal(r.state.spec.exam, null);
    assert.deepEqual(keptTexts(r.state), [REQUEST], "the request is still kept");
    assert.equal(r.view.undo, false);
    r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
    assert.equal(r.view.reread, REQUEST, "the other exam reads it");
    assert.deepEqual(r.view.examTap, JEE_EXAM);
  });

  await test("(final) T-2: Undo after the exam was TYPED for a kept request: 'Which exam?' again, the request still kept", () => {
    let r = keptRequest();
    r = say(r.state, { exam: JEE_EXAM }, ctxJee(), PHONE, "jee main");
    r = reread(r.state, PHYSICS_20_40, ctxJee(), REQUEST);
    r = M.talk(r.state, { kind: "undo" }, noIdx);
    assert.equal(r.view.question?.id, "exam");
    assert.equal(r.state.spec.exam, null);
    assert.deepEqual(keptTexts(r.state), [REQUEST]);
  });

  await test("(final review 2) Undo back across the exam's tap while newer messages are kept ('What you typed is kept.'): they stay kept after the request, and the next tap reads all of them", () => {
    let r = keptRequest();
    r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
    r = reread(r.state, PHYSICS_20_40, ctxJee(), REQUEST);
    r = say(r.state, { ending: "exam_missing:neet" }, ctxJee(), PHONE, "NEET biology 50 questions");
    r = say(r.state, {}, ctxJee(), PHONE, "chemistry 10 sawal");
    assert.deepEqual(r.view.lines, [C.endingExamUnsettled]);
    assert.equal(r.view.undo, true, "Undo is offered under 'What you typed is kept.'");
    r = M.talk(r.state, { kind: "undo" }, noIdx);
    assert.equal(r.view.question?.id, "exam");
    assert.equal(r.state.spec.exam, null);
    assert.deepEqual(keptTexts(r.state), [REQUEST, "NEET biology 50 questions", "chemistry 10 sawal"], "no message the window said it kept is lost to the Undo");
    r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
    assert.deepEqual(rereadTexts(r.view), [REQUEST, "NEET biology 50 questions", "chemistry 10 sawal"]);
  });

  await test("(final) T-2: a request AI reading already read stays phone-only after Undo: the next tap reads it on the phone again", () => {
    let r = say(start().state, { by: "ai", ending: "exam_missing:other" }, ctxMts(), { kind: "read" }, "kept text");
    r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
    const KEPT = { text: "kept text", aiRead: true, underPhone: false };
    assert.deepEqual(r.view.rereads, [KEPT]);
    r = reread(r.state, { change: Q(30) }, ctxJee(), "kept text");
    r = M.talk(r.state, { kind: "undo" }, ctxMts());
    assert.equal(r.view.question?.id, "exam", "an exam settled, a message kept: Which exam? again");
    assert.deepEqual(r.view.examTap, MTS_EXAM, "the hub's exam follows the undo (decision 50)");
    r = tap(r.state, { kind: "exam", category: MTS, name: "SSC MTS" }, ctxMts());
    assert.deepEqual(r.view.rereads, [KEPT]);
  });

  // (loose ends, L-1) The short test is the student's newest and complete choice: its tap lets go of the kept messages.
  const UPSC = "upsc prelims 50 questions";
  const keptOverMts = () => {
    let r = say(start().state, { ending: "exam_missing:upsc" }, ctxMts(), PHONE, UPSC);
    r = say(r.state, { ending: "stress" }, ctxMts(), PHONE, "bahut tension hai exam ka");
    assert.deepEqual(r.view.lines, [C.endingStress]);
    assert.deepEqual(r.view.extras, [{ kind: "short_test" }]);
    assert.deepEqual(keptTexts(r.state), [UPSC], "a stress line by itself leaves the kept message as it was");
    return r;
  };

  await test("(final, L-1) SSC MTS settled, a message kept ('upsc prelims 50 questions'), the stress line, the short test tapped: the short test goes on for SSC MTS at once — its own question, nothing kept, no 'Which exam?'", () => {
    const r = tap(keptOverMts().state, { kind: "short_test" }, ctxMts());
    assert.equal(r.view.question?.id, "one_subject", `the short test's own question: ${JSON.stringify(r.view.question)}`);
    assert.equal(r.view.question.text, C.askOneSubject);
    assert.equal(r.state.kept, null, "the tap lets go of the kept messages");
    assert.deepEqual(rereadTexts(r.view), [], "nothing is read again");
    assert.deepEqual(r.state.spec.exam, MTS_EXAM);
    const picked = tap(r.state, r.view.question.offers[0], ctxMts());
    assert.equal(picked.state.spec.questions?.n, 10, `the short test's 10 questions, never the kept 50: ${JSON.stringify(picked.state.spec.questions)}`);
    assert.ok(picked.view.summary, "the card");
  });

  await test("(final, L-1) no exam settled, a request kept, the stress line, the short test tapped: 'Which exam?' as always, nothing kept; the exam tapped gets the short test and reads nothing kept", () => {
    let r = keptRequest();
    r = say(r.state, { ending: "stress" }, noIdx, PHONE, "bahut tension hai exam ka");
    assert.deepEqual(keptTexts(r.state), [REQUEST]);
    r = tap(r.state, { kind: "short_test" }, noIdx);
    assert.equal(r.view.question?.id, "exam", "Which exam?");
    assert.equal(r.state.kept, null, "the tap lets go of the kept request");
    r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
    assert.deepEqual(rereadTexts(r.view), [], "nothing kept is read");
    assert.equal(r.view.reread, null);
    assert.equal(r.view.question?.id, "one_subject", `the short test for JEE Main: ${JSON.stringify(r.view.question)}`);
    const picked = tap(r.state, r.view.question.offers[0], ctxJee());
    assert.equal(picked.state.spec.questions?.n, 10, JSON.stringify(picked.state.spec.questions));
  });

  await test("(final, L-1) Undo after the short-test tap brings back the state before it, the kept message included: 'Which exam?', and the exam tap then reads it", () => {
    const tapped = tap(keptOverMts().state, { kind: "short_test" }, ctxMts());
    assert.equal(tapped.view.undo, true);
    let r = M.talk(tapped.state, { kind: "undo" }, ctxMts());
    assert.deepEqual(keptTexts(r.state), [UPSC], "the kept message is back");
    assert.equal(r.state.shortTest, false);
    assert.equal(r.view.question?.id, "exam", "Which exam? again, as before the tap");
    r = tap(r.state, { kind: "exam", category: MTS, name: "SSC MTS" }, ctxMts());
    assert.deepEqual(rereadTexts(r.view), [UPSC]);
  });

  // (loose ends, L-4) The same message sent twice in a row is kept once: one request, read (and sent) once.
  /** A message kept while "Which exam?" is open, under the AI line (underPhone false) or the phone line. */
  const keepMsg = (st, text, { ai = PHONE, underPhone = false } = {}) =>
    M.talk(st, { kind: "reading", reading: R({ ending: "exam_unsettled" }), text, ai, underPhone }, noIdx);

  await test("(final, L-4) the same message twice in a row is kept once (spaces and capitals as the filler check reads them); the reply to the repeat is unchanged; the tap reads it once", () => {
    for (const again of [REQUEST, "  Physics KE 20   sawal 40 MIN "]) {
      let r = keptRequest();
      r = keepMsg(r.state, again);
      assert.deepEqual(r.view.lines, [C.endingExamUnsettled], `the repeat's reply: ${again}`);
      assert.equal(r.view.question?.id, "exam", again);
      assert.deepEqual(keptTexts(r.state), [REQUEST], `kept once: ${again}`);
      r = tap(r.state, { kind: "exam", category: JEE, name: "JEE Main" }, ctxJee());
      assert.deepEqual(rereadTexts(r.view), [REQUEST], `read once: ${again}`);
    }
  });

  await test("(final, L-4) only the immediate repeat: with another message between the two copies, all three are kept, in the order typed", () => {
    let r = keptRequest();
    r = keepMsg(r.state, "15 min");
    r = keepMsg(r.state, REQUEST);
    assert.deepEqual(keptTexts(r.state), [REQUEST, "15 min", REQUEST]);
    r = keepMsg(r.state, "15 min");
    assert.deepEqual(keptTexts(r.state), [REQUEST, "15 min", REQUEST, "15 min"]);
  });

  await test("(final, L-4) the copy that stays takes the stricter flags of the two: typed again under the phone line, it stays on the phone; read by AI reading once, never sent again", () => {
    const first = (opts) => keepMsg(M.startTalk(noIdx, null).state, REQUEST, opts);
    const cases = [
      // [the first copy, the repeat, the one entry kept]
      [{}, { underPhone: true }, { aiRead: false, underPhone: true }],
      [{ underPhone: true }, {}, { aiRead: false, underPhone: true }],
      [{}, { ai: { kind: "read" } }, { aiRead: true, underPhone: false }],
      [{ ai: { kind: "read" } }, {}, { aiRead: true, underPhone: false }],
      [{ ai: { kind: "read" } }, { underPhone: true }, { aiRead: true, underPhone: true }],
      [{}, {}, { aiRead: false, underPhone: false }],
    ];
    for (const [a, b, kept] of cases) {
      const r = keepMsg(first(a).state, REQUEST, b);
      assert.deepEqual(r.state.kept, [{ text: REQUEST, ...kept }], JSON.stringify([a, b]));
    }
  });

  // (loose ends 2, M-6) "Undo that" adds the messages kept since its point by the same rule: never a second copy.
  /** SSC MTS settled: a message for an exam the library lacks, kept (the phone's exam_missing ending). */
  const upscMsg = (st, { ai = PHONE, underPhone = false, text = UPSC } = {}) =>
    M.talk(st, { kind: "reading", reading: R({ by: ai.kind === "read" ? "ai" : "phone", ending: "exam_missing:upsc" }), text, ai, underPhone }, ctxMts());
  /** UPSC kept (first copy), the stress line, the short test tapped: the Undo point holds the first copy. */
  const shortTestOverUpsc = (first = {}) => {
    let r = upscMsg(start().state, first);
    r = say(r.state, { ending: "stress" }, ctxMts(), PHONE, "bahut tension hai exam ka");
    r = tap(r.state, { kind: "short_test" }, ctxMts());
    assert.equal(r.state.kept, null, "the short test let go of it");
    return r;
  };

  await test("(loose ends 2, M-6) way 1: a message kept, the short test tapped (its Undo point holds the message), the same message typed again, 'Undo that': the text is kept ONCE, with the stricter flags of the two copies", () => {
    const cases = [
      // [the first copy, the copy typed after the short test, the one entry kept]
      [{}, {}, { aiRead: false, underPhone: false }],
      [{}, { underPhone: true }, { aiRead: false, underPhone: true }],
      [{ underPhone: true }, {}, { aiRead: false, underPhone: true }],
      [{ ai: { kind: "read" } }, {}, { aiRead: true, underPhone: false }],
      [{}, { ai: { kind: "read" } }, { aiRead: true, underPhone: false }],
    ];
    for (const [a, b, kept] of cases) {
      let r = upscMsg(shortTestOverUpsc(a).state, b);
      assert.deepEqual(keptTexts(r.state), [UPSC], "kept anew after the short test");
      r = M.talk(r.state, { kind: "undo" }, ctxMts());
      assert.deepEqual(r.state.kept, [{ text: UPSC, ...kept }], `once after the Undo: ${JSON.stringify([a, b])}`);
      r = tap(r.state, { kind: "exam", category: MTS, name: "SSC MTS" }, ctxMts());
      assert.deepEqual(r.view.rereads, [{ text: UPSC, ...kept }], `read once: ${JSON.stringify([a, b])}`);
    }
  });

  await test("(loose ends 2, M-6) way 2: a request kept, 'explanations chahiye', 'Use Practice mode' tapped (its Undo point holds the request), the request typed again (L-4 puts a new copy in its place), 'Undo that': the text is kept ONCE, with the stricter flags", () => {
    for (const [b, kept] of [
      [{}, { aiRead: false, underPhone: false }],
      [{ underPhone: true }, { aiRead: false, underPhone: true }],
    ]) {
      let r = keptRequest();
      r = say(r.state, { ending: "unsupported:explanations", unsupported: ["explanations"] }, noIdx, PHONE, "explanations chahiye");
      assert.deepEqual(r.view.extras, [{ kind: "practice_mode" }]);
      r = tap(r.state, { kind: "practice_mode" }, noIdx);
      assert.equal(r.view.undo, true);
      r = keepMsg(r.state, REQUEST, b);
      assert.deepEqual(r.state.kept, [{ text: REQUEST, ...kept }], "L-4: one entry, a new object");
      r = M.talk(r.state, { kind: "undo" }, noIdx);
      assert.deepEqual(r.state.kept, [{ text: REQUEST, ...kept }], `once after the Undo: ${JSON.stringify(b)}`);
      assert.equal(r.state.spec.mode, null, "the tap is undone");
    }
  });

  await test("(loose ends 2, M-6) Undo with another message between the two copies: both copies stay, in the order typed (the messages kept since after the one that comes back)", () => {
    let r = upscMsg(shortTestOverUpsc().state, { text: "NEET biology 50 questions" });
    r = upscMsg(r.state);
    assert.deepEqual(keptTexts(r.state), ["NEET biology 50 questions", UPSC]);
    r = M.talk(r.state, { kind: "undo" }, ctxMts());
    assert.deepEqual(keptTexts(r.state), [UPSC, "NEET biology 50 questions", UPSC]);
    // No exam: a filler kept first after the short-test tap adds nothing to the list the Undo brings back.
    r = keptRequest();
    r = say(r.state, { ending: "stress" }, noIdx, PHONE, "bahut tension hai exam ka");
    r = tap(r.state, { kind: "short_test" }, noIdx);
    r = keepMsg(r.state, "ok");
    assert.deepEqual(keptTexts(r.state), ["ok"], "the first message kept in an empty list is kept as it is");
    r = M.talk(r.state, { kind: "undo" }, noIdx);
    assert.deepEqual(keptTexts(r.state), [REQUEST], "a filler adds nothing to the list the Undo brings back");
  });

  await test("(final) T-6: 'again' / 'same test': with no saved test the line says so and there is no link; unknown: today's line, no link; saved or never told: today's line and the link", () => {
    for (const [myTests, line, links] of [
      [false, C.repeatLastNone, []],
      [null, C.cannotDo.repeat_last, []],
      [true, C.cannotDo.repeat_last, ["my_tests"]],
      [undefined, C.cannotDo.repeat_last, ["my_tests"]],
    ]) {
      const ctx = myTests === undefined ? ctxMts() : ctxMts({ myTests });
      const ended = say(start(ctx).state, { ending: "unsupported:repeat_last", unsupported: ["repeat_last"] }, ctx);
      assert.deepEqual(ended.view.lines, [line], String(myTests));
      assert.deepEqual(ended.view.links, links, String(myTests));
      assert.equal(ended.state.tally["phone:unsupported:repeat_last"], 1, `${myTests}: the tally key stays`);
      const carried = say(start(ctx).state, { ...topics([MATHS]), unsupported: ["repeat_last"] }, ctx);
      assert.ok(carried.view.lines.includes(line), `${myTests}: ${JSON.stringify(carried.view.lines)}`);
      assert.deepEqual(carried.view.links, links, `${myTests}: carried`);
    }
    assert.equal(C.repeatLastNone, "You have no earlier tests saved yet.");
  });
}

section("[21] (loose ends 2) no 'Could not understand that.' under a cannot-do or not-found line; a tapped answer is newer than the kept messages");
{
  const AI = { kind: "read" };
  const PHONE_READ = { kind: "phone" };
  const EXAMPLE = M.askExamples(MTS_INDEX, 81, LIMITS).english;
  const NOT_UNDERSTOOD = [C.notUnderstood(null), C.typeLike(EXAMPLE)];
  /** A reading AI reading merged, as read.ts hands it over (by "ai", no left-over words). */
  const aiSay = (st, over, ctx = ctxMts()) => say(st, { by: "ai", ...over }, ctx, AI);
  /** SSC MTS settled, Maths picked: "How big?" is open. */
  const sizeOpen = (ctx = ctxMts()) => {
    const r = say(start(ctx).state, topics([MATHS]), ctx);
    assert.equal(r.view.question?.id, "size");
    return r;
  };

  // (M-4) [the reading, the context, its lines exactly, its links, its answers]
  const M4 = [
    ["unclear + repeat_last, no saved test", { intent: "unclear", unsupported: ["repeat_last"] }, ctxMts({ myTests: false }), [C.repeatLastNone], [], []],
    ["unclear + repeat_last, saved tests", { intent: "unclear", unsupported: ["repeat_last"] }, ctxMts({ myTests: true }), [C.cannotDo.repeat_last], ["my_tests"], []],
    ["unclear + explanations", { intent: "unclear", unsupported: ["explanations"] }, ctxMts(), [C.cannotDo.explanations], [], [{ kind: "practice_mode" }]],
    ["unclear + not found", { intent: "unclear", not_found: ["xyz"] }, ctxMts(), [C.notFound("xyz", "SSC MTS")], [], []],
  ];
  for (const [label, over, ctx, lines, links, extras] of M4) {
    await test(`(loose ends 2, M-4) ${label}: the reply holds the line of THIS reading and neither 'Could not understand that.' nor 'Type like this'`, () => {
      const r = aiSay(start(ctx).state, over, ctx);
      assert.deepEqual([r.view.lines, r.view.links, r.view.extras], [lines, links, extras]);
      assert.equal(r.view.question?.id, "topics", "the next question as today");
    });
    await test(`(loose ends 2, M-4) ${label}, with 'How big?' open: the question is asked again, the lines as above; the second such message takes the usual choice`, () => {
      let r = aiSay(sizeOpen(ctx).state, over, ctx);
      assert.deepEqual([r.view.lines, r.view.question?.id], [lines, "size"], "asked again");
      assert.equal(r.state.misses, 1, "a miss, as today");
      r = aiSay(r.state, over, ctx);
      assert.deepEqual(r.view.lines, [...lines, C.summaryDefaultTaken], "the usual choice, said");
      assert.equal(r.state.spec.questions?.by, "default");
    });
  }

  await test("(loose ends 2, M-4) as today: unclear alone gives the two lines; unclear beside '20 sawal' with no code gives the two lines and the 20 is set", () => {
    let r = aiSay(start().state, { intent: "unclear" });
    assert.deepEqual(r.view.lines, NOT_UNDERSTOOD);
    r = aiSay(start().state, { intent: "unclear", ...Q(20) });
    assert.deepEqual(r.view.lines, NOT_UNDERSTOOD);
    assert.equal(r.state.spec.questions?.n, 20);
    r = aiSay(sizeOpen().state, { intent: "unclear" });
    assert.deepEqual([r.view.lines, r.view.question?.id], [NOT_UNDERSTOOD, "size"]);
    r = aiSay(r.state, { intent: "unclear" });
    assert.deepEqual(r.view.lines, [...NOT_UNDERSTOOD, C.summaryDefaultTaken]);
  });

  await test("(loose ends 2, M-4) as today: a reading that did nothing gives the two lines; the bare request the next question alone; the phone alone quotes its left-over words beside a cannot-do line", () => {
    assert.deepEqual(aiSay(start().state, {}).view.lines, NOT_UNDERSTOOD);
    const bare = M.talk(start().state, { kind: "reading", reading: R({}), text: "ek test banao", ai: PHONE_READ }, ctxMts());
    assert.deepEqual(bare.view.lines, []);
    assert.equal(bare.view.question?.id, "topics");
    const phone = say(start().state, { unsupported: ["repeat_last"], leftover: ["jaisa"] }, ctxMts({ myTests: false }));
    assert.deepEqual(phone.view.lines, [C.repeatLastNone, C.notUnderstoodAll(["jaisa"])]);
  });

  // ── (M-3) An answer tapped while messages are kept is newer than those messages ──
  const noIdx = ctxMts({ index: null, facets: null });
  const EXAMS = [MTS_EXAM, JEE_EXAM];
  /** The phone's own reading, as turn.ts reads a message (a kept message read again: reread, no question asked). */
  const phoneRead = (st, text, ctx, reread = false) =>
    M.readMessage({ tidied: M.tidy(text), exams: EXAMS, spec: st.spec, asked: reread ? null : st.open, index: ctx.index, reread });
  /** One message read on the phone and sent to talk. */
  const send = (st, text, ctx = noIdx) => M.talk(st, { kind: "reading", reading: phoneRead(st, text, ctx), text, ai: PHONE_READ }, ctx);
  /** A message kept while "Which exam?" is open (exam_unsettled). */
  const keep = (st, text) => M.talk(st, { kind: "reading", reading: R({ ending: "exam_unsettled" }), text, ai: PHONE_READ }, noIdx);
  /** "explanations chahiye" while "Which exam?" is open: its line and "Use Practice mode"; nothing kept changes. */
  const explanations = (st) => {
    const r = say(st, { ending: "unsupported:explanations", unsupported: ["explanations"] }, noIdx, PHONE_READ, "explanations chahiye");
    assert.deepEqual(r.view.extras, [{ kind: "practice_mode" }]);
    return r;
  };
  const tapPractice = (st) => tap(st, { kind: "practice_mode" }, noIdx);
  /**
   * The exam tapped, then each kept message read again as turn.ts reads it, with what the tap handed back on it
   * (`leave`). `readings`: a reading by text (hand-written), else the phone reads it. Every step's view is kept.
   */
  function tapExam(st, exam = JEE_EXAM, readings = null, ctx = exam === JEE_EXAM ? ctxJee() : ctxMts()) {
    let r = tap(st, { kind: "exam", category: exam.category, name: exam.name }, ctx);
    const rereads = r.view.rereads;
    const views = [];
    for (const k of rereads) {
      const reading = readings ? R(readings[k.text]) : phoneRead(r.state, k.text, ctx, true);
      r = M.talk(r.state, { kind: "reading", reading, text: k.text, ai: PHONE_READ, reread: true, leave: k.leave }, ctx);
      views.push(r.view);
    }
    return { ...r, rereads, views };
  }
  const leaves = (rereads) => rereads.map((k) => [k.text, k.leave ?? []]);
  const SEEN_STEPS = [
    ["English", "physics 20 sawal exam mode", "explanations chahiye"],
    // The Hindi-script twin: "फिजिक्स" is read as Physics and "सवाल" as questions. The reader has no Hindi-script
    // word for the mode ("एग्जाम मोड" is left over), so the mode is the romanised "exam mode" the reader reads.
    ["Hindi script", "फिजिक्स 20 सवाल exam mode", "समझाओ"],
  ];

  for (const [label, first, second] of SEEN_STEPS) {
    await test(`(loose ends 2, M-3) the SEEN steps (${label}): no exam, '${first}' kept, '${second}', 'Use Practice mode' tapped, JEE Main tapped — the test is in Practice mode; Physics and 20 questions are applied`, () => {
      const kept = phoneRead(M.startTalk(noIdx, null).state, first, noIdx);
      assert.equal(kept.ending, "exam_unsettled", "kept");
      const read = phoneRead(M.startTalk(ctxJee(), JEE_EXAM).state, first, ctxJee(), true);
      assert.deepEqual([read.change.mode, read.change.topics?.rows.map((x) => x.name), read.change.questions?.n], ["exam", ["Physics"], 20], "what the reader reads");
      let r = send(M.startTalk(noIdx, null).state, first);
      assert.deepEqual(r.view.lines, [C.endingExamUnsettled]);
      r = send(r.state, second);
      assert.deepEqual([r.view.lines, r.view.extras], [[C.cannotDo.explanations], [{ kind: "practice_mode" }]], "the cannot-do line and its answer");
      r = tapPractice(r.state);
      assert.equal(r.state.spec.mode, "practice");
      const t = tapExam(r.state);
      assert.deepEqual(leaves(t.rereads), [[first, ["mode"]]], "the tap is newer than the kept message: its mode is left alone");
      assert.equal(t.state.spec.mode, "practice", "the student's newest word wins");
      assert.deepEqual([t.state.spec.topics?.rows.map((x) => x.name), t.state.spec.questions?.n], [["Physics"], 20], "everything else it says is applied");
    });
  }

  /** Hand-written readings of kept messages: each says "exam mode" (`mode`), beside something of its own. */
  const KEPT_READINGS = (mode) => {
    const m = mode ? { mode: "exam" } : {};
    return {
      m0: { change: { ...topics(["Physics"], "replace", JEE_INDEX), ...m } },
      m1: { change: { ...Q(20), ...m } },
      m2: { change: { ...MIN(40), ...m } },
      m3: { change: { ...m }, not_found: ["xyz"] },
      m4: { change: { ...m }, unsupported: ["difficulty"] },
      "15 min": { change: MIN(15) },
      "exam mode": { change: { mode: "exam" } },
    };
  };
  /** No exam; these kept, "explanations chahiye", "Use Practice mode", then `after` kept. */
  const keptThenTap = (before, after = []) => {
    let r = M.startTalk(noIdx, null);
    for (const t of before) r = keep(r.state, t);
    r = tapPractice(explanations(r.state).state);
    for (const t of after) r = keep(r.state, t);
    return r;
  };

  for (const n of [1, 2, 5]) {
    await test(`(loose ends 2, M-3) point 1, ${n} kept: the practice tap is newer than each of them — their mode is left out; everything else they say (topics, numbers, time, not-found and cannot-do lines, counts) is exactly as if they had not said it`, () => {
      const texts = ["m0", "m1", "m2", "m3", "m4"].slice(0, n);
      const said = tapExam(keptThenTap(texts).state, JEE_EXAM, KEPT_READINGS(true));
      const quiet = tapExam(keptThenTap(texts).state, JEE_EXAM, KEPT_READINGS(false));
      assert.deepEqual(leaves(said.rereads), texts.map((t) => [t, ["mode"]]));
      assert.equal(said.state.spec.mode, "practice");
      assert.deepEqual(said.views, quiet.views, "the replies");
      assert.deepEqual([said.state.spec, said.state.tally], [quiet.state.spec, quiet.state.tally], "the test and the counts");
    });
  }

  await test("(loose ends 2, M-3) point 2: a message kept AFTER the tap is newer than it — its word wins; so is a message that names the exam and says more", () => {
    let t = tapExam(keptThenTap(["m0"], ["exam mode"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["m0", ["mode"]], ["exam mode", []]]);
    assert.equal(t.state.spec.mode, "exam");
    let r = say(keptThenTap(["m0"]).state, { exam: JEE_EXAM, mode: "exam" }, ctxJee(), PHONE_READ, "jee main exam mode");
    assert.deepEqual(leaves(r.view.rereads), [["m0", ["mode"]], ["jee main exam mode", []]]);
    for (const k of r.view.rereads) {
      const reading = k.text === "m0" ? R(KEPT_READINGS(true).m0) : R({ change: { exam: JEE_EXAM, mode: "exam" } });
      r = M.talk(r.state, { kind: "reading", reading, text: k.text, ai: PHONE_READ, reread: true, leave: k.leave }, ctxJee());
    }
    assert.equal(r.state.spec.mode, "exam", "the exam named with more, after the tap: its word wins");
    t = tapExam(keptThenTap(["m0", "m1"], ["m2"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["m0", ["mode"]], ["m1", ["mode"]], ["m2", []]]);
    assert.equal(t.state.spec.mode, "exam");
  });

  await test("(loose ends 2, M-3) point 3: the same message again (L-4) — typed after the tap, the one entry is newer than the tap; both copies before it, older", () => {
    let t = tapExam(keptThenTap(["m0"], ["m0"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["m0", []]], "the repeat after the tap");
    assert.equal(t.state.spec.mode, "exam");
    t = tapExam(keptThenTap(["m0", "m0"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["m0", ["mode"]]], "both copies before the tap");
    assert.equal(t.state.spec.mode, "practice");
  });

  await test("(loose ends 2, M-3) point 4: 'Undo that' straight after the tap brings back the state before it — no mode, and the kept message free to set it", () => {
    const tapped = keptThenTap(["m0"]);
    assert.equal(tapped.view.undo, true);
    const r = M.talk(tapped.state, { kind: "undo" }, noIdx);
    assert.equal(r.state.spec.mode, null);
    const t = tapExam(r.state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["m0", []]]);
    assert.equal(t.state.spec.mode, "exam");
  });

  await test("(loose ends 2, M-3) point 5: 'Undo that' after the exam's tap keeps the tap's answer, newer than the kept messages: the exam tapped again gives the same test", () => {
    const first = tapExam(keptThenTap(["m0", "m1"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.equal(first.state.spec.mode, "practice");
    const back = M.talk(first.state, { kind: "undo" }, noIdx);
    assert.equal(back.view.question?.id, "exam");
    assert.deepEqual([back.state.spec.mode, (back.state.kept ?? []).map((k) => k.text)], ["practice", ["m0", "m1"]]);
    const again = tapExam(back.state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(again.rereads), leaves(first.rereads));
    assert.deepEqual(again.state.spec, first.state.spec, "the same test as the first time");
  });

  await test("(loose ends 2, M-3) point 6: the short test's tap lets go of the kept messages and leaves no mark behind; a message kept after it is read with nothing left out", () => {
    let r = keptThenTap(["m0"]);
    r = say(r.state, { ending: "stress" }, noIdx, PHONE_READ, "bahut tension hai exam ka");
    r = tap(r.state, { kind: "short_test" }, noIdx);
    assert.equal(r.state.kept, null);
    assert.equal(r.state.tappedOver ?? null, null, "no mark left in the state");
    r = keep(r.state, "exam mode");
    const t = tapExam(r.state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["exam mode", []]]);
    assert.equal(t.state.spec.mode, "exam");
    // Started again: a new conversation holds no mark.
    assert.equal(M.startTalk(noIdx, null).state.tappedOver ?? null, null);
  });

  await test("(loose ends 2, M-3) point 7: a kept message whose only content was the mode was understood — read again with the mode left out, it is never 'Could not understand that.'", () => {
    const t = tapExam(keptThenTap(["exam mode"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["exam mode", ["mode"]]]);
    assert.equal(t.state.spec.mode, "practice");
    assert.deepEqual(t.views[0].lines, [], "no 'Could not understand that.', no 'Type like this'");
    assert.deepEqual(t.state.tally, { "phone:unsupported:explanations": 1, "phone:phone_only": 1 }, "counted as a message read on the phone, never as not understood");
  });

  await test("(loose ends 2, M-3) point 8: the cap of five never loses the tap — the older messages still in the list stay older; a newer message is newer", () => {
    let t = tapExam(keptThenTap(["m0", "m1", "m2", "m3", "m4"], ["15 min"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["m0", ["mode"]], ["m2", ["mode"]], ["m3", ["mode"]], ["m4", ["mode"]], ["15 min", []]], "the first and the newest four");
    assert.equal(t.state.spec.mode, "practice");
    t = tapExam(keptThenTap(["m0"], ["m1", "m2", "m3", "m4", "exam mode"]).state, JEE_EXAM, KEPT_READINGS(true));
    assert.deepEqual(leaves(t.rereads), [["m0", ["mode"]], ["m2", []], ["m3", []], ["m4", []], ["exam mode", []]]);
    assert.equal(t.state.spec.mode, "exam");
  });

  await test("(loose ends 2, M-3) the seen-before filter the same way: 'Only questions not seen before' tapped while a message asking for wrong answers is kept — the tap wins; a message kept after it wins over the tap", () => {
    const H = { hw: { change: { ...topics(["Physics"], "replace", JEE_INDEX), history: "wrong" } }, h2: { change: { history: "wrong" } } };
    const notSeenOver = (before, after = []) => {
      let r = M.startTalk(noIdx, null);
      for (const x of before) r = keep(r.state, x);
      r = say(r.state, { ending: "unsupported:new_questions", unsupported: ["new_questions"] }, noIdx, PHONE_READ, "naye sawal likho");
      assert.deepEqual(r.view.extras, [{ kind: "not_seen" }]);
      r = tap(r.state, { kind: "not_seen" }, noIdx);
      assert.equal(r.state.spec.history, "unseen");
      for (const x of after) r = keep(r.state, x);
      return r;
    };
    let t = tapExam(notSeenOver(["hw"]).state, JEE_EXAM, H);
    assert.deepEqual(leaves(t.rereads), [["hw", ["history"]]]);
    assert.equal(t.state.spec.history, "unseen");
    assert.deepEqual(t.state.spec.topics?.rows.map((x) => x.name), ["Physics"]);
    t = tapExam(notSeenOver(["hw"], ["h2"]).state, JEE_EXAM, H);
    assert.deepEqual(leaves(t.rereads), [["hw", ["history"]], ["h2", []]]);
    assert.equal(t.state.spec.history, "wrong");
    // Both taps: each setting is left out of the messages it is newer than, and only that one.
    let r = M.startTalk(noIdx, null);
    r = keep(r.state, "both");
    r = tapPractice(explanations(r.state).state);
    r = say(r.state, { ending: "unsupported:new_questions", unsupported: ["new_questions"] }, noIdx, PHONE_READ, "naye sawal likho");
    r = tap(r.state, { kind: "not_seen" }, noIdx);
    t = tapExam(r.state, JEE_EXAM, { both: { change: { ...topics(["Physics"], "replace", JEE_INDEX), mode: "exam", history: "wrong", ...Q(20) } } });
    assert.deepEqual(leaves(t.rereads), [["both", ["mode", "history"]]]);
    assert.deepEqual([t.state.spec.mode, t.state.spec.history, t.state.spec.questions?.n], ["practice", "unseen", 20]);
  });

  await test("(loose ends 2, M-3 review) with an exam settled: SSC MTS, a message for an exam the library lacks kept, 'explanations chahiye', 'Use Practice mode', SSC MTS tapped — its mode is left out, the rest applied; a message kept after the tap wins; 'Undo that' after the exam's tap, the exam again: the same test", () => {
    const UPSC_MODE = "upsc prelims maths 20 questions exam mode";
    const readings = { [UPSC_MODE]: { change: { ...topics([MATHS]), ...Q(20), mode: "exam" } }, "exam mode": { change: { mode: "exam" } } };
    const keptOf = (st) => (st.kept ?? []).map((k) => k.text);
    const over = (after = []) => {
      let r = say(start().state, { ending: "exam_missing:upsc" }, ctxMts(), PHONE_READ, UPSC_MODE);
      assert.deepEqual([r.view.question?.id, keptOf(r.state)], ["exam", [UPSC_MODE]], "kept over the settled exam");
      r = say(r.state, { ending: "unsupported:explanations", unsupported: ["explanations"] }, ctxMts(), PHONE_READ, "explanations chahiye");
      assert.deepEqual([r.view.extras, r.view.question?.id], [[{ kind: "practice_mode" }], "exam"]);
      r = tap(r.state, { kind: "practice_mode" }, ctxMts());
      assert.deepEqual([r.state.spec.mode, keptOf(r.state)], ["practice", [UPSC_MODE]]);
      for (const x of after) r = say(r.state, { ending: "exam_unsettled" }, ctxMts(), PHONE_READ, x);
      return r;
    };
    const first = tapExam(over().state, MTS_EXAM, readings);
    assert.deepEqual(leaves(first.rereads), [[UPSC_MODE, ["mode"]]]);
    assert.deepEqual([first.state.spec.mode, first.state.spec.topics?.rows.map((x) => x.name), first.state.spec.questions?.n], ["practice", [MATHS], 20]);
    const back = M.talk(first.state, { kind: "undo" }, ctxMts());
    assert.deepEqual([back.view.question?.id, keptOf(back.state)], ["exam", [UPSC_MODE]]);
    const again = tapExam(back.state, MTS_EXAM, readings);
    assert.deepEqual(leaves(again.rereads), leaves(first.rereads));
    assert.deepEqual(again.state.spec, first.state.spec, "the same test as the first time");
    const later = tapExam(over(["exam mode"]).state, MTS_EXAM, readings);
    assert.deepEqual(leaves(later.rereads), [[UPSC_MODE, ["mode"]], ["exam mode", []]]);
    assert.equal(later.state.spec.mode, "exam", "kept after the tap: its word wins");
  });
}

// (loose ends 3, N-1) Behind the distress reply of a run, no question is open: turn.ts asks talk for the state with
// nothing open. The function alone: the open question, its answers and its misses go; every other part stays.
await test("(loose ends 3, N-1) askNothing: open, offers and misses cleared; choose, unit, hours, wanted, shortTest, spec, kept and the Undo point untouched; the state given is not changed; the same object back when nothing is open", () => {
  // A real state with a question open ("How big?" after Percentage), its answers and one miss.
  let r = say(start().state, topics(["Percentage"]));
  r = say(r.state, {}, ctxMts(), { kind: "phone" }, "asdf");
  assert.deepEqual([r.state.open, r.state.misses, r.state.offers.length > 0, !!r.state.undo], ["size", 1, true, true], JSON.stringify(r.state));
  const given = {
    ...r.state,
    choose: { phrase: "series", rows: [MT("Number Series"), MT("Analogy")] },
    unit: 20,
    hours: 2,
    wanted: 30,
    shortTest: true,
    kept: [{ text: "physics", aiRead: false, underPhone: false }],
  };
  const before = JSON.stringify(given);
  const out = M.askNothing(given);
  assert.deepEqual([out.open, out.offers, out.misses], [null, [], 0]);
  for (const k of Object.keys(given)) {
    if (k === "open" || k === "offers" || k === "misses") continue;
    assert.equal(out[k], given[k], `${k} untouched`);
  }
  assert.deepEqual(Object.keys(out).sort(), Object.keys(given).sort(), "no part added or dropped");
  assert.equal(JSON.stringify(given), before, "the state given is not changed (pure)");
  assert.notEqual(out, given, "a new state when something was open");
  // Nothing open already: the same object back.
  assert.equal(M.askNothing(out), out);
  const quiet = start().state;
  assert.deepEqual([quiet.open, quiet.offers, quiet.misses], [null, [], 0]);
  assert.equal(M.askNothing(quiet), quiet);
  // Each part alone is enough to make a new state: a miss left over, or answers left over.
  assert.deepEqual([M.askNothing({ ...quiet, misses: 1 }).misses, M.askNothing({ ...quiet, offers: r.state.offers }).offers], [0, []]);
});

// ─── [13] askDraft on real trees from the PGlite world ──────────────────────
const WORLD = !CHILD || process.env.CT_ASK_WORLD === "1";
let world = null;
if (WORLD) {
  section("[13] askDraft on real trees from the PGlite world");
  const { createWorld } = await import("./helpers/customTestsWorld.mjs");
  world = await createWorld();
  assert.ok(world, "PGlite must be installed for this suite (npm i --no-save @electric-sql/pglite)");
}

if (world) {
  const bank = await world.call("studentA", "custom_test_bank", {});
  const mtsKey = world.ids.categories.mts;
  const tree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
  const index = M.buildTreeIndex(tree);
  const W = (name) => rowOf(index, name);
  const spec = (over = {}) => ({
    v: 1, categories: [mtsKey], language: "en", rows: [], except: [],
    filters: { paper_types: [], years: [], papers: [], answer_types: [], history: "any" },
    n: 10, time: { kind: "suggested" }, mode: "exam", split: [], lines: ["Made from what you typed. Check it, then start.", "Exam mode — change it below"], ai: false, ...over,
  });
  const TOKEN = "6f1c2b9e-1d4a-4c1e-9b7a-2f3e4d5c6b7a";
  const draftOf = (s, t = tree) => M.askDraft(s, { bank, tree: t, token: TOKEN });
  const ctxOf = () => ({ index, bank, ready: true });
  const createOf = (d) => M.toCreateInput(d, M.createPlan(d, M.deriveBuilder(d, ctxOf())));
  const MW = "Numerical and Mathematical Ability";
  const RW = "Reasoning Ability and Problem Solving";

  await test("rows added as addRow adds them: a subject and a chapter inside it is the subject; the lines first", () => {
    const r = draftOf(spec({ rows: [W(MW), W("Arithmetic")], n: 12 }));
    assert.deepEqual(r.draft.nodes, index.rows.get(W(MW).mkey).ids);
    assert.equal(M.rowState(index, W(MW).mkey, r.draft.nodes, r.draft.nodeInfo), "on");
    assert.equal(r.draft.n, 12);
    assert.equal(r.draft.nTouched, true);
    assert.equal(r.draft.quick, "ask");
    assert.equal(r.draft.clientToken, TOKEN);
    assert.deepEqual(r.messages, ["Made from what you typed. Check it, then start.", "Exam mode — change it below"]);
  });

  await test("a row the tree lacks is dropped and named; all rows gone → null; whole exam → no ticks", () => {
    const r = draftOf(spec({ rows: [W("Percentage"), { mkey: "gone/row", name: "Old Topic" }] }));
    assert.deepEqual(r.messages.slice(-1), ["Some topics in this test no longer exist: Old Topic."]);
    assert.equal(r.draft.nodes.length, 1);
    assert.equal(draftOf(spec({ rows: [{ mkey: "gone/row", name: "Old Topic" }] })), null);
    assert.deepEqual(draftOf(spec()).draft.nodes, [], "rows and except empty = the whole exam");
  });

  await test("except: every subject less those rows; every subject left out → null", () => {
    const r = draftOf(spec({ except: [W("Percentage")] }));
    assert.equal(M.rowState(index, W("Percentage").mkey, r.draft.nodes, r.draft.nodeInfo), "off");
    assert.equal(M.rowState(index, W(RW).mkey, r.draft.nodes, r.draft.nodeInfo), "on");
    assert.equal(M.rowState(index, W(MW).mkey, r.draft.nodes, r.draft.nodeInfo), "mixed");
    const allOut = index.subjects.map((m) => ({ mkey: m, name: index.rows.get(m).name }));
    assert.equal(draftOf(spec({ except: allOut })), null);
  });

  await test("filters (papers forced []), every time kind, the mode, quick ask-ai", () => {
    const f = { paper_types: ["pyq"], years: [2024], papers: ["x"], answer_types: ["numeric"], history: "unseen" };
    const r = draftOf(spec({ rows: [W(MW)], filters: f, n: 20, time: { kind: "own", minutes: 33 }, mode: "practice", ai: true }));
    assert.deepEqual(r.draft.filters, { ...f, papers: [] });
    assert.deepEqual(r.draft.time, { kind: "own", minutes: 33, forN: 20 });
    assert.equal(r.draft.mode, "practice");
    assert.equal(r.draft.quick, "ask-ai");
    const pace = M.suggestedMinutes(20, bank.groups.flatMap((g) => g.categories).find((c) => c.key === mtsKey).seconds_per_question, 300);
    assert.deepEqual(draftOf(spec({ n: 20, time: { kind: "suggested" } })).draft.time, { kind: "suggested", minutes: pace, forN: null });
    assert.deepEqual(draftOf(spec({ n: 20, time: { kind: "none" } })).draft.time, { kind: "none", minutes: pace, forN: null });
  });

  await test("split into the builder's sections, each set to its part", () => {
    const r = draftOf(spec({ rows: [W(MW), W(RW)], n: 12, split: [{ row: W(RW), questions: 5 }, { row: W(MW), questions: 7 }] }));
    assert.ok(r.draft.sections, "sections made");
    assert.equal(r.draft.sections.split, "subject");
    assert.deepEqual(r.draft.sections.list.map((s) => [s.name.length > 0, s.count]), [[true, 7], [true, 5]]);
    assert.equal(r.draft.n, 12);
    const input = createOf(r.draft);
    assert.deepEqual(input.sections.map((s) => s.count), [7, 5]);
  });

  await test("null: the bank lacks the category or the language; a spec of the wrong v", () => {
    assert.equal(draftOf(spec({ categories: ["no-such-exam"] })), null);
    assert.equal(draftOf(spec({ language: "xx" })), null);
    assert.equal(M.askDraft({ ...spec(), v: 2 }, { bank, tree, token: "t" }), null);
    assert.equal(M.askDraft(spec(), { bank: null, tree, token: "t" }), null);
  });

  await test("the draft goes through toScope and toCreateInput, and the real custom_test_create builds it", async () => {
    const r = draftOf(spec({ rows: [W(MW)], n: 5, time: { kind: "own", minutes: 9 }, ai: true }));
    const scope = M.toScope(r.draft);
    assert.deepEqual(scope.nodes, r.draft.nodes);
    const input = createOf(r.draft);
    assert.equal(input.quick, "ask-ai");
    assert.deepEqual(input.timing, { kind: "total", seconds: 540 });
    const made = await world.call("studentA", "custom_test_create", { p_test: input });
    assert.ok(made && made.id && made.ok !== false, JSON.stringify(made).slice(0, 200));
    const [row] = await world.sql("select recipe->>'quick' as quick, question_count from public.custom_tests where id = $1", [made.id]);
    assert.equal(row.quick, "ask-ai");
    assert.equal(row.question_count, 5);
  });

  // ── (review) askDraft against trees that moved, and a whole conversation end to end ──
  const pace = bank.groups.flatMap((g) => g.categories).find((c) => c.key === mtsKey).seconds_per_question;

  await test("(review) a tree that changed since the conversation: a row gone is named; split parts a section no longer holds make no sections", () => {
    const pct = new Set(index.rows.get(W("Percentage").mkey).ids);
    const changed = { ...tree, nodes: tree.nodes.filter((n) => !pct.has(n.id)) };
    const r = draftOf(spec({ rows: [W("Percentage"), W("Analogy")] }), changed);
    assert.deepEqual(r.messages.slice(-1), ["Some topics in this test no longer exist: Percentage."]);
    assert.equal(M.rowState(index, W("Analogy").mkey, r.draft.nodes, r.draft.nodeInfo), "on");
    const over = draftOf(spec({ rows: [W(MW), W(RW)], n: 50, split: [{ row: W(MW), questions: 40 }, { row: W(RW), questions: 10 }] }));
    assert.equal(index.rows.get(W(MW).mkey).n < 40, true, "the world's Maths holds fewer than 40");
    assert.ok(!over.draft.sections, "no sections a part cannot fill");
    assert.equal(over.draft.n, 50);
  });

  await test("(review) except: a row gone is skipped with no line, nested rows once; every time kind at the limits", () => {
    const r = draftOf(spec({ except: [W("Arithmetic"), W("Percentage"), { mkey: "gone/row", name: "Gone" }] }));
    assert.equal(M.rowState(index, W("Arithmetic").mkey, r.draft.nodes, r.draft.nodeInfo), "off");
    assert.equal(M.rowState(index, W("Algebra").mkey, r.draft.nodes, r.draft.nodeInfo), "on");
    assert.equal(M.rowState(index, W(RW).mkey, r.draft.nodes, r.draft.nodeInfo), "on");
    assert.deepEqual(r.messages, spec().lines, "nothing is lost for a gone except row: no line");
    assert.deepEqual(draftOf(spec({ n: 10, time: { kind: "own", minutes: 99999 } })).draft.time, { kind: "own", minutes: 300, forN: 10 });
    assert.deepEqual(draftOf(spec({ n: 10, time: { kind: "own", minutes: 0 } })).draft.time, { kind: "own", minutes: 1, forN: 10 });
    assert.deepEqual(draftOf(spec({ n: 5000, time: { kind: "none" } })).draft.time, { kind: "none", minutes: 300, forN: null });
    assert.deepEqual(draftOf(spec({ n: 1, time: { kind: "suggested" } })).draft.time, { kind: "suggested", minutes: M.suggestedMinutes(1, pace, 300), forN: null });
  });

  await test("(review) a name under two subjects: the row picked is that subject's alone", () => {
    const algebra = index.rows.get(W("Algebra").mkey);
    const twin = { id: "00000000-0000-4000-8000-00000000beef", parent: algebra.ids[0], level: 4, name: "Series", key: "series", category: mtsKey, n: 3 };
    const t2 = { ...tree, nodes: [...tree.nodes, twin] };
    const i2 = M.buildTreeIndex(t2);
    const series = [...i2.rows.values()].filter((r) => r.name === "Series");
    assert.equal(series.length, 2, "two Series rows");
    const reasoningSeries = series.find((r) => !r.ids.includes(twin.id));
    const r = M.askDraft(spec({ rows: [{ mkey: reasoningSeries.mkey, name: "Series" }] }), { bank, tree: t2, token: TOKEN });
    assert.deepEqual(r.draft.nodes, reasoningSeries.ids);
    assert.equal(M.rowState(i2, series.find((x) => x.ids.includes(twin.id)).mkey, r.draft.nodes, r.draft.nodeInfo), "off");
  });

  await test("(review) a whole conversation on the world's tree: everything except Reasoning, 12 questions, 9 min → stored → askDraft → custom_test_create", async () => {
    const exam = { category: mtsKey, name: "SSC MTS", language: "en" };
    const ctx = { exams: [exam], index, facets: tree.facets, limits: { max_questions: bank.limits.max_questions, max_minutes: bank.limits.max_minutes }, pace };
    let r = M.startTalk(ctx);
    assert.deepEqual(r.view.opening, exam, "the only exam is settled");
    r = M.talk(r.state, { kind: "reading", reading: R({ change: { topics: { change: "replace", all: true, rows: [], except: [W(RW)] }, ...Q(12), ...MIN(9) } }), text: "t" }, ctx);
    assert.equal(r.view.summary, "SSC MTS · Everything except Reasoning Ability and Problem Solving · 12 questions · 9 min");
    r = M.talk(r.state, { kind: "see" }, ctx);
    const store = new Map();
    const fake = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    assert.equal(M.writeHandoff(fake, r.view.handoff), true);
    const back = M.readHandoff(fake);
    assert.deepEqual(back, r.view.handoff);
    const d = M.askDraft(back, { bank, tree, token: TOKEN.replace(/a$/, "b") });
    assert.equal(M.rowState(index, W(RW).mkey, d.draft.nodes, d.draft.nodeInfo), "off");
    const input = createOf(d.draft);
    assert.deepEqual(input.timing, { kind: "total", seconds: 540 });
    const made = await world.call("studentA", "custom_test_create", { p_test: input });
    assert.ok(made && made.id, JSON.stringify(made).slice(0, 200));
    const [row] = await world.sql("select recipe->>'quick' as quick, question_count from public.custom_tests where id = $1", [made.id]);
    assert.deepEqual([row.quick, row.question_count], ["ask", 12]);
  });

  await world.close();
}

// ─── [14] the checks bite ───────────────────────────────────────────────────
const MUTANTS = [
  { name: "a default replaces a typed value", file: "ask/spec.ts", find: 'if (change.by === "default" && current?.by === "student") return current;', replace: "" },
  { name: "the limit line in place of Only N", file: "ask/spec.ts", find: 'final === ctx.held ? { kind: "only"', replace: 'false ? { kind: "only"' },
  { name: "delta ignores the known number", file: "ask/spec.ts", find: "Math.max(1, Math.round(base + n))", replace: "Math.max(1, Math.round(n))" },
  { name: "a third miss before the default", file: "ask/talk.ts", find: "state.misses >= 2", replace: "state.misses >= 3" },
  { name: "no five-answer limit", file: "ask/talk.ts", find: "const room = Math.max(0, ASK_ANSWERS_MAX - question.offers.length);", replace: "const room = 99;" },
  { name: "sizes not trimmed", file: "ask/talk.ts", find: "if (n < cap) out.push", replace: "if (n <= 1000) out.push" },
  { name: "fits rounds up", file: "ask/talk.ts", find: "Math.floor((t.value * 60)", replace: "Math.ceil((t.value * 60)" },
  { name: "Add all on any Only N", file: "ask/talk.ts", find: "only.n * 2 < only.asked", replace: "only.n < only.asked" },
  { name: "distress shows the exams", file: "ask/talk.ts", find: "view.lines.push(C.endingDistress);", replace: "view.lines.push(C.endingDistress); examAgain();" },
  { name: "the daily limit said every time", file: "ask/talk.ts", find: "if (!state.said.daily_limit) view.lines.push", replace: "if (true) view.lines.push" },
  { name: "the limit line beside Only N", file: "ask/talk.ts", find: 'if (only && only.kind === "only") return [', replace: "if (false) return [" },
  { name: "an unsettled exam reads on", file: "ask/talk.ts", find: 'if ((!state.spec.exam || state.kept) && !reading.change?.exam) return "exam_unsettled";', replace: "" },
  { name: "years not partly kept", file: "ask/talk.ts", find: "const missing = next.years.filter((y) => !have.includes(y));", replace: "const missing = [];" },
  { name: "the guest note lives longer", file: "ask/handoff.ts", find: "age <= ASK_OPEN_NOTE_MAX_MS", replace: "age <= ASK_OPEN_NOTE_MAX_MS + 1000" },
  { name: "any v reads", file: "ask/handoff.ts", find: "s.v !== 1", replace: "s.v === 0" },
  { name: "split over what a section holds", file: "ask/handoff.ts", find: "part.questions > g.n", replace: "part.questions > 100000" },
  { name: "addRow untoggles a row already on", file: "ask/handoff.ts", find: 'if (rowState(index, r.mkey, nodes, nodeInfo) === "on") continue;', replace: "" , world: true },
  { name: "every subject left out reads as everything", file: "ask/handoff.ts", find: "empty: nodes.length === 0 };", replace: "empty: false };", world: true },
  { name: "askDraft drops the gone line", file: "quick.ts", find: "if (picked.missing.length) messages.push(handoffTopicsGoneNamed(picked.missing));", replace: "", world: true },
  // (review) each defect the second pass fixed, put back
  { name: "(review) undo decided before the default", edits: [
    { file: "ask/talk.ts", find: "const out = settle(state, before, ctx, view, { message: true, wasOpen, swapped });", replace: "const early = changedSince(undoPoint, state);\n    const out = settle(state, before, ctx, view, { message: true, wasOpen, swapped });" },
    { file: "ask/talk.ts", find: "if (!opts.reread && changedSince(undoPoint, state)) state.undo = undoPoint;", replace: "if (!opts.reread && early) state.undo = undoPoint;" },
  ] },
  { name: "(review) 'haan' to the short test asks How big?", file: "ask/talk.ts", find: 'if (open === "one_subject" && state.spec.topics) shortTestCount(state, ctx);', replace: "" },
  { name: "(review) 'haan' to the short test adds to old picks", file: "ask/talk.ts", find: 'open !== "topics" && open !== "one_subject" ? "add"', replace: 'open !== "topics" ? "add"' },
  { name: "(review) a typed Which-one row replaces the picks", file: "ask/talk.ts", find: 'change.topics = { ...change.topics, change: "add" };', replace: "" },
  { name: "(review) an old answer clears the open question's wait", file: "ask/talk.ts", find: "if (open && answersOpen) clearPending(state, open);", replace: "if (open) clearPending(state, open);" },
  { name: "(review) everything less everything is a test", file: "ask/talk.ts", find: "ctx.index && pickNodes(state.spec.topics, ctx.index).empty)", replace: "ctx.index && false)" },
  { name: "(review) a stale add_all puts back an old number", file: "ask/talk.ts", find: "if (countChanged) state.wanted = null;", replace: "if (false) state.wanted = null;" },
  { name: "(review) new topics keep the clamped number", file: "ask/talk.ts", find: "else if (topicsChanged && state.wanted != null", replace: "else if (false && state.wanted != null" },
  { name: "(review) Skip puts 25 over a waiting number", file: "ask/talk.ts", find: "takeDefaultQuiet(work, id, ctx);", replace: "" },
  { name: "(review) a topic tap with no exam", file: "ask/talk.ts", find: 'if (!state.spec.exam && first.kind !== "short_test"', replace: 'if (false && first.kind !== "short_test"' },
  { name: "(review) Undo beside the helpline", file: "ask/talk.ts", find: "view.undo = false;", replace: "" },
  { name: "(review) a hand-off after the test limit", file: "ask/talk.ts", find: 'if (state.testLimit && (input.kind === "tap"', replace: 'if (false && (input.kind === "tap"' },
  { name: "(review) filtered counts without their exam", file: "ask/talk.ts", find: "JSON.stringify([spec.exam?.category ?? null, filtersOf(spec)])", replace: "JSON.stringify([null, filtersOf(spec)])" },
  { name: "(review) add_all counted without the filters", file: "ask/talk.ts", find: "const n = rowN(counts ?? idx, s);", replace: "const n = rowN(idx, s);" },
  { name: "(review) a split dropped without its line", file: "ask/talk.ts", find: "if (state.spec.split.length && !fits && state.splitOk) state.mixed = true;", replace: "" },
  { name: "(review) per-topic numbers before the topics forgotten", file: "ask/talk.ts", find: "if (perPickToCount(state, ctx)) state.mixed = true;", replace: "" },
  { name: "(review) undo across an exam leaves the hub behind", file: "ask/talk.ts", find: "if (state.spec.exam && state.spec.exam.category !== examNow) v.examTap = state.spec.exam;", replace: "" },
  { name: "(review) a reply that fits nothing says nothing", file: "ask/talk.ts", find: "settled == null &&", replace: "!reading.reply &&" },
  { name: "(review) the unit answer over the limit", file: "ask/talk.ts", find: "value: Math.min(held, max), all: held <= max", replace: "value: held, all: held <= max" },
  { name: "(review) the exams after exam_missing are not the open question", file: "ask/talk.ts", find: 'state.open = "exam";\n        state.offers = examOffers(ctx);\n        if (byPhone && id !== "other")', replace: 'if (!state.spec.exam) { state.open = "exam";\n        state.offers = examOffers(ctx); }\n        if (byPhone && id !== "other")' },
  { name: "(review) a new Which one? inherits the old one's miss", file: "ask/talk.ts", find: "                swapped = true;\n                state.misses = 0;", replace: "" },
  { name: "(review) per-topic numbers lost when a default gives the topics", file: "ask/talk.ts", find: "if (perPickToCount(state, ctx)) {\n                        const after", replace: "if (false) {\n                        const after" },
  { name: "(review) a late filtered answer replaces the counts in use", edits: [
    { file: "ask/talk.ts", find: "if (input.key !== filterKey(state.spec)) return { state, view: { ...view, undo: !!state.undo } };\n            state.filtered = { key: input.key, index: input.index };", replace: "state.filtered = { key: input.key, index: input.index };\n            if (input.key !== filterKey(state.spec)) return { state, view: { ...view, undo: !!state.undo } };" },
  ] },
  { name: "(review) askDraft sections a part cannot fill", file: "quick.ts", find: "const fits =\n            holds &&", replace: "const fits =\n            true &&", world: true },
  // (review 2) R2, each piece put back
  { name: "(review 2) a cannot-do ending drops the exam it names", file: "ask/talk.ts", find: 'const settles = ending === "off_topic" || ending === "stress" || ending.startsWith("unsupported:");', replace: 'const settles = ending === "off_topic" || ending === "stress";' },
  { name: "(review 2) distress settles the exam it names", file: "ask/talk.ts", find: 'const settles = ending === "off_topic"', replace: 'const settles = ending === "distress" || ending === "off_topic"' },
  { name: "(review 2) the caller is not told which tree an ending's exam needs", file: "ask/talk.ts", find: "        const kept = endingExam(input.reading, ending);\n        if (kept) return kept;", replace: "" },
  { name: "(review 2) the question open before an ending's exam stays open", file: "ask/talk.ts", find: "        state.open = null;\n        state.offers = [];\n        // (final review) \"Which exam?\" answered", replace: "        // (final review) \"Which exam?\" answered" },
  { name: "(review 2) no Undo for the exam an ending settled", file: "ask/talk.ts", find: "if (!keep.reread) state.undo = changedSince(undoPoint, state) || keep.prior ? undoPoint : state.undo;", replace: "" },
  { name: "(review 2) an ending's exam keeps the old exam's waiting parts", file: "ask/talk.ts", find: "        if (examBefore && examBefore !== named.category) resetForExam(state);\n        state.open = null;\n        state.offers = [];\n        // (final review)", replace: "        state.open = null;\n        state.offers = [];\n        // (final review)" },
  // (integration) the polish list's reading side, each put back; `fails` names the test that must fail
  { name: "(integration) item 3: a bare request is quiet with a question open", file: "ask/talk.ts", find: "        wasOpen == null &&\n", replace: "", fails: "(integration) item 3: the same message while 'What do you want to practise?' is open" },
  { name: "(integration) item 3: a bare request is 'not understood' again", file: "ask/talk.ts", find: "if ((reading.intent === \"unclear\" || didNothing) && !bareRequest && !saidWhy) {", replace: "if ((reading.intent === \"unclear\" || didNothing) && !saidWhy) {", fails: "(integration) item 3: a bare request as the first message" },
  { name: "(integration) item 7: readReply's old test (any part but the exam keeps it going)", file: "ask/read.ts", find: "const substantive = holdsTopicCountOrTime(change, choose, out.not_found);", replace: "const substantive = Object.keys(change).filter((k) => k !== \"exam\").length > 0 || out.not_found.length > 0 || !!choose;", fails: "(integration) item 7: '2023 shift 2 wala paper' gives the same" },
  { name: "(integration) item 7: the merge's old test (any part the phone read keeps it going)", file: "ask/read.ts", find: "const phoneHolds = holdsTopicCountOrTime(phone.change, phone.choose);", replace: "const phoneHolds = Object.keys(phone.change).some((k) => k !== \"exam\") || !!phone.choose;", fails: "(integration) item 7: the same with a word the phone leaves over" },
  { name: "(integration) item 8: glued tokens joined with a space again", file: "ask/read.ts", find: "if (glued(i)) cur[cur.length - 1] += tok(i).s;\n                else cur.push(tok(i).s);", replace: "cur.push(tok(i).s);", fails: "(integration) item 8:" },
  // (review 2b) the hostile second pass's fixes, each put back
  { name: "(integration 2) a line per left-over phrase again", file: "ask/talk.ts", find: "if (leftover.length) view.lines.push(C.notUnderstoodAll(leftover));", replace: "for (const word of leftover) view.lines.push(C.notUnderstood(word));", fails: "(integration 2) one line for all the left-over phrases: two phrases" },
  { name: "(integration 2) every left-over phrase quoted, however many", file: "ask/copy.ts", find: "export const NOT_UNDERSTOOD_QUOTED = 3;", replace: "export const NOT_UNDERSTOOD_QUOTED = 99;", fails: "(integration 2) one line for all the left-over phrases: a long sentence" },
  { name: "(review 2b) item 3: a message that reads to nothing is a bare request though not every word is a filler", file: "ask/talk.ts", find: "onlyFillers(tidy(text ?? \"\"));", replace: "true;", fails: "(review 2b) item 3: a first message that reads to nothing but is not a request" },
  { name: "(review 2b) R2: the merge drops the exam a cannot-do or stress ending settles", file: "ask/read.ts", find: "const exam = settles ? (phone.change.exam ?? ai.change?.exam) : undefined;", replace: "const exam = undefined;", fails: "(review 2b) R2 through Gemini's reply: 'jee main shift 1 ka pattern important'" },
  // (final review) each defect of the final review put back; `fails` names the test that must fail
  { name: "(final) T-1: the exam typed after a kept request forgets the request", file: "ask/talk.ts", find: "        handBack(view, more ? [...prior, entry] : prior, state.tappedOver);", replace: "        void more;", fails: "(final) T-1: a request kept while no exam is settled, then the exam TYPED by name" },
  { name: "(fix 8, P-2) the message that names the exam goes through the cap of what is kept again", file: "ask/talk.ts", find: "        handBack(view, more ? [...prior, entry] : prior, state.tappedOver);", replace: "        handBack(view, more ? keptWith(prior, entry) : prior, state.tappedOver);", fails: "(fix 8, P-2) five kept, then the exam named with more" },
  { name: "(final) T-1: 'ok' after a kept request takes its place", file: "ask/talk.ts", find: "    if (prior && saysNothing(entry.text)) return prior;\n    // (loose ends, L-4)", replace: "    return [entry];\n    // (loose ends, L-4)", fails: "(final) T-1: a request kept, then 'ok' or 'haan'" },
  { name: "(final) T-1: a part typed after a kept request is not kept with it", file: "ask/talk.ts", find: "    if (prior && saysNothing(entry.text)) return prior;\n    // (loose ends, L-4)", replace: "    return prior ?? [entry];\n    // (loose ends, L-4)", fails: "(final) T-1: a request kept, then a part of it ('15 min')" },
  { name: "(final) T-1: with an exam settled, a message after the exams reads on and the kept one is lost", file: "ask/talk.ts", find: "if ((!state.spec.exam || state.kept) && !reading.change?.exam)", replace: "if (!state.spec.exam && !reading.change?.exam)", fails: "(final) T-1: with an exam settled" },
  { name: "(final) T-1: the message that names the exam is not read after the kept ones", file: "ask/talk.ts", find: "const more = saysMoreThanExam(reading);", replace: "const more = false;", fails: "(final) T-1: the exam named with more in the same message" },
  { name: "(final) T-1: a message AI reading read is kept as one that may go to it again", file: "ask/talk.ts", find: "const entry: AskKept = { text, aiRead: ai.kind === \"read\", underPhone: opts.underPhone };", replace: "const entry: AskKept = { text, aiRead: false, underPhone: opts.underPhone };", fails: "(final) T-1: a request read later on the phone alone stays so" },
  { name: "(final) T-2: the kept message read again takes an Undo point of its own", file: "ask/talk.ts", find: "if (!opts.reread && changedSince(undoPoint, state)) state.undo = undoPoint;", replace: "if (changedSince(undoPoint, state)) state.undo = undoPoint;", fails: "(final) T-2: Undo after the exam tap of a kept request" },
  { name: "(final) T-2: an Undo point does not hold what is kept", file: "ask/talk.ts", find: "        kept: state.kept,\n        tappedOver: state.tappedOver,\n    };", replace: "        kept: null,\n        tappedOver: state.tappedOver,\n    };", fails: "(final) T-2: Undo after the exam tap of a kept request" },
  { name: "(final) T-2: the exam typed for a kept request takes no Undo point", file: "ask/talk.ts", find: "        if (!opts.reread) state.undo = undoPoint;\n        const more", replace: "        const more", fails: "(final) T-2: Undo after the exam was TYPED" },
  { name: "(final) T-2: 'Which exam?' not asked again over a settled exam while a message is kept", file: "ask/talk.ts", find: "if (!s.exam || state.kept) return [\"exam\"];", replace: "if (!s.exam) return [\"exam\"];", fails: "(final) T-2: a request AI reading already read stays phone-only after Undo" },
  { name: "(final review 2) Undo across the exam's tap drops the messages kept since", file: "ask/talk.ts", find: "for (const k of keptNow ?? []) if (!state.kept?.includes(k)) state.kept = keepAlso(state.kept, k);", replace: "if (state.kept == null) state.kept = keptNow;", fails: "(final review 2) Undo back across the exam's tap" },
  { name: "(final) T-3: the same number again swaps nothing and is never a miss", file: "ask/talk.ts", find: "swapped = reading.bare_number !== state.unit;", replace: "swapped = true;", fails: "(final) T-3: the same number typed again" },
  { name: "(final) T-5: the failure tail tells a phone to tap a button it cannot see", file: "ask/copy.ts", find: "Or close this window and tap Build a test.", replace: "Or tap Build a test.", fails: "busy, failed, bad request" },
  { name: "(final) T-6: 'again' with no saved test gets today's line", file: "ask/talk.ts", find: "const none = code === \"repeat_last\" && ctx.myTests === false;", replace: "const none = false;", fails: "(final) T-6: 'again' / 'same test'" },
  { name: "(final) T-4: a message typed under 'Nothing is sent to Google' is kept as one that may go", file: "ask/talk.ts", find: "underPhone: !!input.underPhone,", replace: "underPhone: false,", fails: "(final) T-1: a request read later on the phone alone stays so" },
  { name: "(final) T-6: 'Open My tests' offered though the hub shows none", file: "ask/talk.ts", find: "code === \"repeat_last\" && (ctx.myTests === false || ctx.myTests === null) ? undefined : ", replace: "", fails: "(final) T-6: 'again' / 'same test'" },
  { name: "(loose ends, L-1) the short test tapped while a message is kept keeps it (the kept 50 questions turn up in the short test)", file: "ask/talk.ts", find: "        state.kept = null;\n        state.shortTest = true;", replace: "        state.shortTest = true;", fails: "(final, L-1) SSC MTS settled, a message kept" },
  { name: "(loose ends, L-1) the short test tapped with no exam: the kept request is read after the exam tap", file: "ask/talk.ts", find: "        state.kept = null;\n        state.shortTest = true;", replace: "        state.shortTest = true;", fails: "(final, L-1) no exam settled, a request kept, the stress line" },
  { name: "(loose ends, L-4) the same message twice in a row is kept twice", file: "ask/talk.ts", find: "    if (prior && lastKept && sameText(lastKept.text, entry.text)) {", replace: "    if (false) {", fails: "(final, L-4) the same message twice in a row is kept once" },
  { name: "(loose ends, L-4) the copy that stays keeps the first copy's flags", file: "ask/talk.ts", find: "        return [...prior.slice(0, -1), { ...lastKept, aiRead: lastKept.aiRead || entry.aiRead, underPhone: lastKept.underPhone || entry.underPhone }];", replace: "        return prior;", fails: "(final, L-4) the copy that stays takes the stricter flags" },
  { name: "(loose ends 2, M-6) Undo adds the messages kept since with keptWith again (a second copy of the same message)", file: "ask/talk.ts", find: "for (const k of keptNow ?? []) if (!state.kept?.includes(k)) state.kept = keepAlso(state.kept, k);", replace: "for (const k of keptNow ?? []) if (!state.kept?.includes(k)) state.kept = keptWith(state.kept, k);", fails: "(loose ends 2, M-6) way 1: a message kept, the short test tapped" },
  { name: "(loose ends 2, M-4) 'Could not understand that.' and 'Type like this' under a cannot-do or not-found line again", file: "ask/talk.ts", find: "if ((reading.intent === \"unclear\" || didNothing) && !bareRequest && !saidWhy) {", replace: "if ((reading.intent === \"unclear\" || didNothing) && !bareRequest) {", fails: "(loose ends 2, M-4) unclear + explanations: the reply holds" },
  { name: "(loose ends 2, M-3) the kept message's word on a tapped setting is applied again", file: "ask/talk.ts", find: "    apply(state, leaveOut(change, opts.leave), ctx);", replace: "    apply(state, change, ctx);", fails: "(loose ends 2, M-3) the SEEN steps (English)" },
  { name: "(loose ends 2, M-3) the mark is left after 'Undo that' (the Undo point does not hold it)", file: "ask/talk.ts", find: "        tappedOver: state.tappedOver,\n    };", replace: "    };", fails: "(loose ends 2, M-3) point 4" },
  { name: "(loose ends 2, M-3) the mark is put on a message kept after the tap", file: "ask/talk.ts", find: "const leave = TAPPED_SETTINGS.filter((s) => over?.[s]?.includes(k));", replace: "const leave = TAPPED_SETTINGS.filter((s) => !!over?.[s]);", fails: "(loose ends 2, M-3) point 2" },
  { name: "(loose ends 2, M-3) the setting left out before 'understood' is judged (point 7's 'Could not understand that.')", file: "ask/talk.ts", find: "    const change = cleanChange(reading.change ?? {}, ctx);", replace: "    const change = leaveOut(cleanChange(reading.change ?? {}, ctx), opts.leave);", fails: "(loose ends 2, M-3) point 7" },
  { name: "(loose ends 3, N-1) askNothing leaves the misses of the question it closes", file: "ask/talk.ts", find: "    return { ...state, open: null, offers: [], misses: 0 };", replace: "    return { ...state, open: null, offers: [] };", fails: "(loose ends 3, N-1) askNothing" },
  { name: "(fix 8, Q-1) the day's limit of 0 says 'You have sent 0 messages' again", file: "ask/copy.ts", find: "    if (sent <= 0) return failSiteLimit(understood, example);", replace: "    if (sent < 0) return failSiteLimit(understood, example);", fails: "(fix 8, Q-1) the admin's messages per student per day set to 0" },
  { name: "(fix 8 S-1) every view after the test limit offers 'Undo that' again (emptyView)", file: "ask/talk.ts", find: "        undo: !!state.undo && !state.testLimit,", replace: "        undo: !!state.undo,", fails: "(fix 8 S-1) b:" },
  { name: "(fix 8 S-1) the step that meets the test limit offers 'Undo that' again", file: "ask/talk.ts", find: "    if (state.testLimit) return { ...view, canSend: false, undo: false };", replace: "    if (state.testLimit) return { ...view, canSend: false, undo: !!state.undo };", fails: "(fix 8 S-1) a:" },
  { name: "(fix 8 S-1) an undo after the test limit is taken again", file: "ask/talk.ts", find: " || input.kind === \"undo\" || input.kind === \"filtered\"))", replace: " || input.kind === \"filtered\"))", fails: "(fix 8 S-1) b:" },
  { name: "(fix 8 S-1) a late filter count after the test limit asks again", file: "ask/talk.ts", find: "input.kind === \"undo\" || input.kind === \"filtered\"))", replace: "input.kind === \"undo\"))", fails: "(fix 8 S-1) b:" },
  { name: "(review 2b) item 7: the merge drops the phone's own cannot-do codes", file: "ask/read.ts", find: "            unsupported = unsupportedOrder([...phone.unsupported, ...ai.unsupported]);\n            const first", replace: "            unsupported = ai.unsupported;\n            const first", fails: "(review 2b) item 7:" },
];

if (!CHILD && !process.env.CT_MUTATE) {
  section("[14] the checks bite: each mutant must fail this suite");
  for (const m of MUTANTS) {
    await test(`mutant fails: ${m.name}`, () => {
      const r = spawnSync(process.execPath, [HERE], {
        env: { ...process.env, CT_ASK_CHILD: "1", CT_ASK_WORLD: m.world ? "1" : "0", CT_MUTATE: JSON.stringify(m.edits ?? [{ file: m.file, find: m.find, replace: m.replace }]) },
        encoding: "utf8",
        timeout: 300000,
      });
      const last = (r.stdout || "").trim().split("\n").pop() || "";
      assert.equal(r.status, 1, `the suite passed with the mutant (${last}) ${r.stderr?.slice(0, 300) ?? ""}`);
      assert.match(last, /passed, [1-9]\d* failed$/, `it failed for another reason: ${last} ${r.stderr?.slice(0, 300) ?? ""}`);
      if (m.fails) assert.ok((r.stdout || "").includes(`FAILED: ${m.fails}`), `the named test did not fail: ${m.fails}`);
    });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
