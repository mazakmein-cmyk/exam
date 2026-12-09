/**
 * CUSTOM TESTS — THE SQL, CHECKED AGAINST NUMBERS WORKED OUT BY HAND
 *
 * Run with: node src/__tests__/custom-tests-sql-correct.test.mjs
 *
 * custom-tests-db.test.mjs walks every function once; custom-tests-sql-attack
 * attacks them. This file asks the question neither does: are the numbers
 * RIGHT, on a bank built to be awkward, and do the draw and the clocks behave
 * over many calls rather than one?
 *
 * The bank is declared below as plain data (papers, sections, questions,
 * syllabus) and every count the tree, the facets and the list should show is
 * worked out from that data in JavaScript, independently of the SQL, then
 * compared with what the SQL says. The seed is awkward on purpose:
 *   - a subject that lives in one category only, and one shared by two
 *   - a chapter that is pending (its questions count under the subject), an
 *     approved topic under it
 *   - a topic every question of which a year filter takes away
 *   - a paper in two languages, and a paper that publishes only one of the
 *     two languages it has sections in
 *   - a category with no syllabus root at all (every question untagged)
 *   - a category of another group, and an unpublished paper
 *
 * WHAT IT PINS
 *   [1]  tree, facets and history counts against the hand-worked truth, for
 *        several scopes and every filter
 *   [2]  the draw over hundreds of builds: round-robin over topics (a section
 *        of one huge topic and three small ones; six even topics), sections
 *        exact when the pool allows, order inside a section random on the
 *        first sitting and fixed by the seed afterwards (a reload never
 *        reshuffles)
 *   [3]  clocks: fast-forward over several sections at once, the last
 *        section, a section with nothing left in it, next_section retried
 *        with an empty patch after a lost reply, time_spent_seconds in every
 *        timing, attempt_no, a clock-filed sitting dated when its time ran out
 *   [4]  the day: the quota and the name suffix on both sides of Indian
 *        midnight (18:30 UTC); `missing` for the 30 most recent tests only
 *
 * PGlite is optional (not in package.json). Without it this prints one SKIP
 * line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { randomUUID } from "crypto";
import { createHarness, readMigration } from "./helpers/pgliteHarness.mjs";

const MIGRATION = "20261204000000_custom_tests.sql";
const PREDECESSORS = [
  "20260727000000_exam_categories.sql",
  "20261129000000_question_topics.sql",
  "20261202000000_exam_groups.sql",
  "20260918000000_app_settings_paper_year_max.sql",
];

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
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;
function eq(actual, expected, message) {
  const a = JSON.stringify(canonical(actual));
  const b = JSON.stringify(canonical(expected));
  if (a !== b) throw new Error(`${message || "Mismatch"}\n       got:  ${a}\n       want: ${b}`);
}
const okay = (r, message) => assert(r && r.ok === true, `${message || "expected ok"}: got ${JSON.stringify(r)}`);
const refused = (r, reason, message) =>
  assert(r && r.ok === false && r.reason === reason, `${message || "expected a refusal"}: want ${reason}, got ${JSON.stringify(r)}`);

console.log("\nCUSTOM TESTS — THE SQL, AGAINST HAND-WORKED NUMBERS\n");

const h = await createHarness({ migrations: PREDECESSORS });
const db = h.db;
function lift(file, name) {
  const sql = readMigration(file);
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (start < 0) throw new Error(`${file} no longer defines ${name}`);
  const open = sql.indexOf("AS $$", start);
  const end = sql.indexOf("$$;", open + 5);
  return sql.slice(start, end + 3);
}
await h.asOwner(() =>
  h.exec(`
    CREATE TABLE public.attempts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      section_id uuid NOT NULL REFERENCES public.sections(id) ON DELETE CASCADE,
      language text NOT NULL DEFAULT 'en',
      started_at timestamptz NOT NULL DEFAULT now(),
      submitted_at timestamptz
    );
    CREATE TABLE public.responses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id uuid NOT NULL REFERENCES public.attempts(id) ON DELETE CASCADE,
      question_id uuid NOT NULL REFERENCES public.parsed_questions(id) ON DELETE CASCADE,
      selected_answer jsonb,
      is_correct boolean,
      UNIQUE (attempt_id, question_id)
    );
    ${lift("20260839000000_unicode_numeric_answer_match.sql", "mock_answer_norm")}
    ${lift("20260828000000_exam_analytics_summary.sql", "grade_mock_answer")}
    ${lift("20260843000000_marks_scored_in_db.sql", "mock_has_answer")}
    REVOKE EXECUTE ON FUNCTION public.mock_answer_norm(jsonb) FROM PUBLIC, anon, authenticated;
    REVOKE EXECUTE ON FUNCTION public.grade_mock_answer(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
    REVOKE EXECUTE ON FUNCTION public.mock_has_answer(jsonb) FROM PUBLIC, anon, authenticated;
  `)
);
await h.applyMigration(MIGRATION);

const own = (sql, params) => h.asOwner(() => h.query(sql, params));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));

const signatures = new Map();
async function signatureOf(name) {
  if (signatures.has(name)) return signatures.get(name);
  const rows = await own(
    `select coalesce(p.proargnames, array[]::text[]) as names,
            array(select format_type(t, null) from unnest(p.proargtypes::oid[]) as t) as types
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = $1`,
    [name]
  );
  if (rows.length !== 1) throw new Error(`public.${name}: ${rows.length} definitions`);
  const sig = new Map(rows[0].types.map((t, i) => [rows[0].names[i], t]));
  signatures.set(name, sig);
  return sig;
}
const pgArray = (values) => "{" + values.map((v) => `"${v}"`).join(",") + "}";
async function as(who, fn) {
  const claims = JSON.stringify({ sub: who.id, email: who.email, role: "authenticated", user_metadata: who.type ? { user_type: who.type } : {} });
  await db.exec("RESET ROLE");
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec("SET ROLE authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}
async function call(who, name, args = {}) {
  const sig = await signatureOf(name);
  const params = [];
  const list = Object.keys(args).map((k, i) => {
    const type = sig.get(k);
    if (!type) throw new Error(`${name} takes no argument named ${k}`);
    const v = args[k];
    params.push(v === null || v === undefined ? null : type === "jsonb" ? JSON.stringify(v) : type.endsWith("[]") ? pgArray(v) : String(v));
    return `${k} := $${i + 1}::${type}`;
  });
  return as(who, async () => (await db.query(`select public.${name}(${list.join(", ")}) as result`, params)).rows[0].result);
}
/** Move a sitting `seconds` into the past, as if that much time had gone by. */
const shift = (attemptId, seconds) =>
  own(
    `update public.custom_test_attempts
        set started_at = started_at - make_interval(secs => $2),
            deadline_at = deadline_at - make_interval(secs => $2),
            section_started_at = section_started_at - make_interval(secs => $2),
            late_until = late_until - make_interval(secs => $2)
      where id = $1`,
    [attemptId, seconds]
  );

async function student(email) {
  return { id: await h.createUser({ email }), email, type: "student" };
}
const A = await student("asha@example.in");
const B = await student("bilal@example.in");
const ADMIN = { id: h.adminId, email: h.adminEmail, type: null };
await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_tests_per_day: 200, max_saved: 500, max_questions: 300 } });

// ═════════════════════════════════════════════════════════════════════════════
// The bank, as data
// ═════════════════════════════════════════════════════════════════════════════
const creator = await h.createUser({ email: "maker@example.in" });
const G1 = await ownValue("insert into public.exam_groups (name, sort_order) values ('Group One', 1) returning id");
const G2 = await ownValue("insert into public.exam_groups (name, sort_order) values ('Group Two', 2) returning id");
for (const [name, group] of [["Alpha Exam", G1], ["Beta Exam", G1], ["Gamma Exam", G1], ["Delta Exam", G2]]) {
  await own("insert into public.exam_categories (name, group_id) values ($1, $2)", [name, group]);
}
const KEY = { alpha: "alphaexam", beta: "betaexam", gamma: "gammaexam", delta: "deltaexam" };

// Syllabus: [label, parent label, name, status]. Gamma has no root at all.
const SYLLABUS = [
  ["alpha", null, "Alpha Exam", "approved"],
  ["aRea", "alpha", "Reasoning", "approved"],
  ["aVerbal", "aRea", "Verbal", "approved"],
  ["aBig", "aVerbal", "Big Topic", "approved"],
  ["aS1", "aVerbal", "Small One", "approved"],
  ["aS2", "aVerbal", "Small Two", "approved"],
  ["aS3", "aVerbal", "Small Three", "approved"],
  ["aPendCh", "aRea", "Pending Chapter", "pending"],
  ["aUnderPend", "aPendCh", "Under Pending", "approved"],
  ["aMaths", "alpha", "Maths", "approved"], // a subject in Alpha only
  ["aArith", "aMaths", "Arithmetic", "approved"],
  ["aPercent", "aArith", "Percentage", "approved"],
  ["aOld", "aArith", "Only In 2019", "approved"], // a topic a year filter empties
  ["aEven", "alpha", "Even Subject", "approved"],
  ["aEvenCh", "aEven", "Even Chapter", "approved"],
  ...[1, 2, 3, 4, 5, 6].map((i) => [`aE${i}`, "aEvenCh", `Even ${i}`, "approved"]),
  ["beta", null, "Beta Exam", "approved"],
  ["bRea", "beta", "Reasoning", "approved"], // the same key as Alpha's
  ["bVerbal", "bRea", "Verbal", "approved"],
  ["bBig", "bVerbal", "Big Topic", "approved"],
  ["delta", null, "Delta Exam", "approved"],
  ["dGk", "delta", "General Knowledge", "approved"],
  ["dCh", "dGk", "Polity", "approved"],
  ["dTp", "dCh", "Constitution", "approved"],
];
const NODE = {}; // label -> { id, label, parent, level, status, name }
for (const [label, parent, name, status] of SYLLABUS) {
  const id = await ownValue(
    "insert into public.syllabus_nodes (parent_id, name, origin, review_status) values ($1, $2, $3, $4) returning id",
    [parent ? NODE[parent].id : null, name, status === "pending" ? "ai" : "admin", status]
  );
  NODE[label] = { id, label, parent, status, name, level: parent ? NODE[parent].level + 1 : 1 };
}

// Papers: [label, category name, type, year, published languages, section languages, published]
const PAPERS = [
  ["P1", "Alpha Exam", "pyq", 2024, ["en", "hi"], ["en", "hi"], true], // two languages
  ["P2", "Alpha Exam", "mock", null, ["en"], ["en", "hi"], true], // a Hindi section it does not publish
  ["P3", "alpha exam", "pyq", 2019, ["en"], ["en"], true], // another spelling of the category
  ["P4", "Beta Exam", "pyq", 2024, ["en"], ["en"], true],
  ["P5", "Gamma Exam", "pyq", 2023, ["en"], ["en"], true], // no syllabus at all
  ["P6", "Delta Exam", "pyq", 2022, ["en"], ["en"], true], // another group
  ["P7", "Alpha Exam", "pyq", 2024, ["en"], ["en"], false], // a draft
  ["P8", "Alpha Exam", "mock", 2023, ["en"], ["en"], true], // the even topics
];
const PAPER = {};
for (const [label, cat, type, year, pub, langs, published] of PAPERS) {
  const id = await ownValue(
    `insert into public.exams (user_id, name, exam_category, paper_type, paper_year, is_published,
                               primary_language, supported_languages, published_languages, total_time_minutes)
     values ($1, $2, $3, $4, $5, $6, 'en', $7::text[], $8::text[], null) returning id`,
    [creator, `${label} paper`, cat, type, year, published, pgArray(langs), pgArray(pub)]
  );
  const sections = {};
  for (const lang of langs) {
    sections[lang] = await ownValue(
      "insert into public.sections (exam_id, name, time_minutes, sort_order, language) values ($1, 'Main', 30, 0, $2) returning id",
      [id, lang]
    );
  }
  PAPER[label] = { id, label, cat, type, year, pub, published, sections };
}

// Questions: [paper, language, topic label or null, family, how many]
const QUESTIONS = [
  ["P1", "en", "aBig", "single", 40],
  ["P1", "en", "aS1", "single", 3],
  ["P1", "en", "aS2", "single", 3],
  ["P1", "en", "aS3", "single", 3],
  ["P1", "hi", "aBig", "single", 5],
  ["P2", "en", "aPercent", "numeric", 2],
  ["P2", "en", "aPercent", "multi", 2],
  ["P2", "en", "aUnderPend", "single", 2],
  ["P2", "en", null, "single", 3],
  ["P2", "hi", "aPercent", "single", 4], // not published in Hindi: never in the bank
  ["P3", "en", "aOld", "single", 3],
  ["P3", "en", "aS1", "numeric", 1],
  ["P4", "en", "bBig", "single", 5],
  ["P5", "en", null, "single", 6],
  ["P6", "en", "dTp", "single", 4],
  ["P7", "en", "aBig", "single", 9],
  ...[1, 2, 3, 4, 5, 6].map((i) => ["P8", "en", `aE${i}`, "single", 20]),
];
const ALL = []; // { id, paper, lang, topic, family }
let qNo = 0;
for (const [paper, lang, topic, family, n] of QUESTIONS) {
  for (let i = 0; i < n; i++) {
    qNo++;
    const options = family === "numeric" ? [] : ["Alpha", "Bravo", "Charlie", "Delta"];
    const key = family === "numeric" ? "7" : family === "multi" ? ["0", "2"] : "1";
    const id = await ownValue(
      `insert into public.parsed_questions (section_id, q_no, final_order, text, options, answer_type, correct_answer, topic_id)
       values ($1, $2, $2, $3, $4::jsonb, $5, $6::jsonb, $7) returning id`,
      [PAPER[paper].sections[lang], qNo, `<p>Question ${qNo} (${paper} ${topic ?? "untagged"})</p>`, JSON.stringify(options),
        family, JSON.stringify(key), topic ? NODE[topic].id : null]
    );
    ALL.push({ id, paper, lang, topic, family });
  }
}

// ─── the truth, worked out in JavaScript ─────────────────────────────────────
const catKey = (cat) => cat.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The approved path of a topic label: [subject, chapter, topic] node ids, cut at the first pending node. */
function path(topic) {
  if (!topic) return [];
  const chain = [];
  for (let n = NODE[topic]; n && n.level > 1; n = n.parent ? NODE[n.parent] : null) chain.unshift(n);
  const out = [];
  for (const n of chain) {
    if (n.status !== "approved") break;
    out.push(n.id);
  }
  return out;
}
const inBank = (q, lang) => PAPER[q.paper].published && PAPER[q.paper].pub.includes(q.lang) && q.lang === lang;
/** Every count the tree should show, from the data above. */
function truth(scope, past = {}) {
  const cats = new Set(scope.categories);
  const rows = ALL.filter((q) => inBank(q, scope.language) && cats.has(catKey(PAPER[q.paper].cat)));
  const f = {
    type: (q) => !scope.paper_types || scope.paper_types.includes(PAPER[q.paper].type),
    year: (q) => !scope.years || scope.years.includes(PAPER[q.paper].year),
    paper: (q) => !scope.papers || scope.papers.includes(PAPER[q.paper].id),
    family: (q) => !scope.answer_types || scope.answer_types.includes(q.family),
    history: (q) =>
      !scope.history || scope.history === "any" || (scope.history === "unseen" ? !(q.id in past) : past[q.id] === false),
  };
  const all = (q, skip) => Object.entries(f).every(([k, fn]) => k === skip || fn(q));
  const base = rows.filter((q) => all(q));
  const nodes = {};
  for (const q of base) for (const id of path(q.topic)) nodes[id] = (nodes[id] ?? 0) + 1;
  const facet = (skip, value) => {
    const out = {};
    for (const q of rows.filter((r) => all(r, skip))) {
      const v = value(q);
      out[v] = (out[v] ?? 0) + 1;
    }
    return out;
  };
  const noHistory = rows.filter((q) => all(q, "history"));
  return {
    total: base.length,
    untagged: base.filter((q) => path(q.topic).length === 0).length,
    nodes,
    paper_types: facet("type", (q) => PAPER[q.paper].type),
    years: facet("year", (q) => String(PAPER[q.paper].year)),
    answer_types: facet("family", (q) => q.family),
    papers: facet("paper", (q) => PAPER[q.paper].id),
    history: { unseen: noHistory.filter((q) => !(q.id in past)).length, wrong: noHistory.filter((q) => past[q.id] === false).length },
  };
}
/** The SQL's tree in the same shape as truth(). */
function shapeOf(tree) {
  const asMap = (list, key = "v") => Object.fromEntries(list.map((x) => [String(x[key]), x.n]));
  return {
    total: tree.total,
    untagged: tree.untagged,
    nodes: Object.fromEntries(tree.nodes.map((n) => [n.id, n.n])),
    paper_types: asMap(tree.facets.paper_types),
    years: asMap(tree.facets.years),
    answer_types: asMap(tree.facets.answer_types),
    papers: asMap(tree.facets.papers, "id"),
    history: tree.facets.history,
  };
}
const scope = (over = {}) => ({
  categories: [KEY.alpha],
  language: "en",
  nodes: null,
  paper_types: null,
  years: null,
  papers: null,
  answer_types: null,
  history: "any",
  ...over,
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] the tree against the hand-worked truth\n");
// ═════════════════════════════════════════════════════════════════════════════

const SCOPES = [
  ["Alpha", scope()],
  ["Alpha + Beta + Gamma", scope({ categories: [KEY.alpha, KEY.beta, KEY.gamma] })],
  ["Gamma (no syllabus)", scope({ categories: [KEY.gamma] })],
  ["Alpha in Hindi", scope({ language: "hi" })],
  ["Alpha, year 2024", scope({ years: [2024] })],
  ["Alpha, mocks", scope({ paper_types: ["mock"] })],
  ["Alpha, numeric", scope({ answer_types: ["numeric"] })],
  ["Alpha, one paper", scope({ papers: [PAPER.P3.id] })],
  ["Alpha + Beta, 2024 pyq single", scope({ categories: [KEY.alpha, KEY.beta], years: [2024], paper_types: ["pyq"], answer_types: ["single"] })],
  ["Alpha, ticked nodes are ignored by every count", scope({ nodes: [NODE.aMaths.id] })],
];
for (const [label, s] of SCOPES) {
  await test(`tree: ${label}`, async () => {
    const tree = await call(A, "custom_test_tree", { p_scope: s });
    okay(tree);
    eq(shapeOf(tree), truth(s), label);
    assert(tree.nodes.every((n) => n.n > 0), "a node with no questions is listed");
  });
}

await test("tree: a topic a filter empties is not listed, and its chapter and subject count only what is left", async () => {
  const tree = await call(A, "custom_test_tree", { p_scope: scope({ years: [2024] }) });
  assert(!tree.nodes.some((n) => n.id === NODE.aOld.id), "the 2019-only topic is listed under a 2024 filter");
  const unfiltered = await call(A, "custom_test_tree", { p_scope: scope() });
  assert(unfiltered.nodes.some((n) => n.id === NODE.aOld.id), "the topic is listed without the filter");
});

await test("tree: a pending chapter's questions sit under their subject only; nothing pending is listed", async () => {
  const tree = await call(A, "custom_test_tree", { p_scope: scope() });
  assert(!tree.nodes.some((n) => n.id === NODE.aPendCh.id || n.id === NODE.aUnderPend.id), "a pending chapter or its topic is listed");
  const rea = tree.nodes.find((n) => n.id === NODE.aRea.id);
  eq(rea.n, 40 + 3 + 3 + 3 + 1 + 2, "Reasoning holds Big, the three small ones (one more Small One from 2019) and the two under the pending chapter");
});

await test("tree history: the student's past answers, from mock sittings and custom ones, counted with the filters", async () => {
  // Asha answered P1's first three Big questions in a mock: right, wrong, cleared.
  const big = ALL.filter((q) => q.paper === "P1" && q.lang === "en" && q.topic === "aBig");
  const att = await ownValue("insert into public.attempts (user_id, section_id, submitted_at) values ($1, $2, now()) returning id", [A.id, PAPER.P1.sections.en]);
  await own(
    `insert into public.responses (attempt_id, question_id, selected_answer, is_correct)
     values ($1, $2, '"1"', true), ($1, $3, '"0"', false), ($1, $4, '""', false)`,
    [att, big[0].id, big[1].id, big[2].id]
  );
  const past = { [big[0].id]: true, [big[1].id]: false };
  for (const s of [scope(), scope({ years: [2024] }), scope({ history: "unseen" }), scope({ history: "wrong" })]) {
    const tree = await call(A, "custom_test_tree", { p_scope: s });
    eq(shapeOf(tree), truth(s, past), `history ${s.history}, years ${s.years}`);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] the draw, over many builds\n");
// ═════════════════════════════════════════════════════════════════════════════

const input = (over = {}) => ({
  name: "Draw check",
  name_auto: false,
  scope: scope(),
  mode: "exam",
  timing: { kind: "none" },
  sections: [{ name: "All", nodes: null, count: 10, seconds: null }],
  pinned: [],
  removed: [],
  prefer_not: [],
  client_token: randomUUID(),
  allow_short: false,
  start: false,
  ...over,
});
const drawn = async (created) =>
  (await own("select sections from public.custom_tests where id = $1", [created.id]))[0].sections.map((s) => s.question_ids);
const topicOf = Object.fromEntries(ALL.map((q) => [q.id, q.topic]));
// Every build here is deleted straight after, so the saved cap never bites.
async function build(over) {
  const made = await call(B, "custom_test_create", { p_test: input(over) });
  okay(made, "build");
  const ids = await drawn(made);
  await call(B, "custom_test_delete", { p_test_id: made.id });
  // Hundreds of builds: the daily limit (at most 200) is not what is tested here.
  await own("delete from public.custom_test_quota where user_id = $1", [B.id]);
  return { made, ids };
}

await test("one huge topic and three small ones: one from each before a second from any, every single time", async () => {
  // Verbal holds Big (40 in English) and Small One / Two / Three (3 each, one
  // more Small One from 2019 left out by the year filter).
  const s = scope({ nodes: [NODE.aVerbal.id], years: [2024] });
  for (let i = 0; i < 40; i++) {
    const { ids } = await build({ scope: s, sections: [{ name: "Verbal", nodes: null, count: 12, seconds: null }] });
    const per = {};
    for (const id of ids[0]) per[topicOf[id]] = (per[topicOf[id]] ?? 0) + 1;
    eq(per, { aBig: 3, aS1: 3, aS2: 3, aS3: 3 }, "12 from four topics is three laps");
  }
  for (let i = 0; i < 20; i++) {
    const { ids } = await build({ scope: s, sections: [{ name: "Verbal", nodes: null, count: 20, seconds: null }] });
    const per = {};
    for (const id of ids[0]) per[topicOf[id]] = (per[topicOf[id]] ?? 0) + 1;
    eq(per, { aBig: 11, aS1: 3, aS2: 3, aS3: 3 }, "the small topics run out; the rest come from the big one");
  }
});

await test("six even topics over 300 builds of 10: each topic's share stays within 10% of a sixth, and no topic gets 3 before all have 2", async () => {
  const s = scope({ nodes: [NODE.aEven.id] });
  const totals = {};
  const firsts = new Set();
  for (let i = 0; i < 300; i++) {
    const { ids } = await build({ scope: s, sections: [{ name: "Even", nodes: null, count: 10, seconds: null }] });
    const per = {};
    for (const id of ids[0]) per[topicOf[id]] = (per[topicOf[id]] ?? 0) + 1;
    const counts = Object.values(per);
    assert(Object.keys(per).length === 6 && Math.min(...counts) >= 1 && Math.max(...counts) <= 2, `one build: ${JSON.stringify(per)}`);
    for (const [k, v] of Object.entries(per)) totals[k] = (totals[k] ?? 0) + v;
    firsts.add(ids[0][0]);
  }
  for (const [k, v] of Object.entries(totals)) {
    assert(Math.abs(v - 500) <= 50, `topic ${k} drew ${v} of 3,000 (a sixth is 500)`);
  }
  assert(firsts.size > 50, `the first question of a section was one of only ${firsts.size} over 300 builds: the order is not random`);
});

await test("sections are exact when the pool allows, and too_few says exactly what could be drawn", async () => {
  // Verbal (2024): 49 questions; Maths: 4; the pending chapter's 2 sit in Reasoning.
  const made = await call(B, "custom_test_create", {
    p_test: input({
      scope: scope({ years: null }),
      sections: [
        { name: "Maths", nodes: [NODE.aMaths.id], count: 7, seconds: null },
        { name: "Verbal", nodes: [NODE.aVerbal.id], count: 50, seconds: null },
      ],
    }),
  });
  okay(made);
  eq(made.sections.map((x) => x.count), [7, 50], "Maths has 4 + Only In 2019's 3 = 7; Verbal has 40 + 3 + 4 + 3 = 50");
  const short = await call(B, "custom_test_create", {
    p_test: input({ sections: [{ name: "Maths", nodes: [NODE.aMaths.id], count: 8, seconds: null }] }),
  });
  refused(short, "too_few");
  eq([short.available, short.per_section], [7, [{ name: "Maths", available: 7 }]]);
});

await test("the order inside a section: random on the first sitting, fixed by the seed after, never reshuffled by a reload", async () => {
  const made = await call(B, "custom_test_create", { p_test: input({ scope: scope({ nodes: [NODE.aEven.id] }), sections: [{ name: "Even", nodes: null, count: 30, seconds: null }], start: true }) });
  okay(made);
  const order = (payload) => payload.sections[0].questions.map((q) => q.id);
  const first = order(made.attempt);
  eq(first, (await drawn(made))[0], "the first sitting asks in the drawn order");
  eq(order(await call(B, "custom_test_start", { p_test_id: made.id })), first, "a reload of the first sitting");
  await call(B, "custom_test_submit", { p_attempt_id: made.attempt.attempt.id });
  const second = await call(B, "custom_test_start", { p_test_id: made.id });
  eq(second.attempt.attempt_no, 2, "attempt_no");
  assert(JSON.stringify(order(second)) !== JSON.stringify(first), "the second sitting kept the first sitting's order");
  eq([...order(second)].sort(), [...first].sort(), "the same questions");
  for (let i = 0; i < 3; i++) {
    eq(order(await call(B, "custom_test_start", { p_test_id: made.id })), order(second), "a reload reshuffled the second sitting");
    eq(order(await call(B, "custom_test_start", { p_test_id: made.id, p_attempt_id: second.attempt.id })), order(second), "a reload by id");
  }
  await call(B, "custom_test_submit", { p_attempt_id: second.attempt.id });
  const third = await call(B, "custom_test_start", { p_test_id: made.id });
  eq(third.attempt.attempt_no, 3, "attempt_no");
  assert(JSON.stringify(order(third)) !== JSON.stringify(order(second)), "a third sitting with the second's order");
  // The review numbers the questions in the order that sitting asked them.
  const review = await call(B, "custom_test_result", { p_attempt_id: second.attempt.id });
  eq(review.questions.map((q) => q.id), order(second), "the review's order is the sitting's");
  await call(B, "custom_test_delete", { p_test_id: made.id });
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] clocks\n");
// ═════════════════════════════════════════════════════════════════════════════

const fourSections = () =>
  input({
    scope: scope({ nodes: [NODE.aEven.id] }),
    timing: { kind: "sections" },
    sections: [1, 2, 3, 4].map((i) => ({ name: `Part ${i}`, nodes: [NODE[`aE${i}`].id], count: 3, seconds: 60 })),
    start: true,
  });

await test("sectional: away for 200 s of four 60 s sections, the clock is on the fourth, started at 180 s", async () => {
  const made = await call(A, "custom_test_create", { p_test: fourSections() });
  okay(made);
  const id = made.attempt.attempt.id;
  await shift(id, 200);
  const save = await call(A, "custom_test_save", { p_attempt_id: id, p_patch: {} });
  okay(save);
  eq(save.section_index, 3, "fast-forwarded over three sections at once");
  const row = (await own("select extract(epoch from section_started_at - started_at)::int as at, late_until is not null as late from public.custom_test_attempts where id = $1", [id]))[0];
  eq(row.at, 180, "the fourth section's clock started when the third's ran out");
  // The third section closed 20 s ago: its 15 s grace is over.
  const q3 = made.attempt.sections[2].questions[0].id;
  await call(A, "custom_test_save", { p_attempt_id: id, p_patch: { [q3]: { a: "1" } } });
  const answers = (await own("select answers from public.custom_test_attempts where id = $1", [id]))[0].answers;
  assert(!(q3 in answers), "a save for a section closed 20 s ago was taken");
});

await test("sectional: the last section is graded 15 s after it ends, with the time on the clock", async () => {
  const made = await call(A, "custom_test_create", { p_test: fourSections() });
  const id = made.attempt.attempt.id;
  await shift(id, 245);
  okay(await call(A, "custom_test_save", { p_attempt_id: id, p_patch: {} }), "245 s: the last section is still in its grace");
  await shift(id, 20);
  refused(await call(A, "custom_test_save", { p_attempt_id: id, p_patch: {} }), "time_up", "265 s");
  const row = (await own("select filed_by, time_spent_seconds, attempt_no from public.custom_test_attempts where id = $1", [id]))[0];
  eq([row.filed_by, row.time_spent_seconds, row.attempt_no], ["clock", 240, 1]);
});

await test("total: the clock files it with the limit as the time; untimed: the smaller of the ticks and the wall clock", async () => {
  const timed = await call(A, "custom_test_create", { p_test: input({ timing: { kind: "total", seconds: 120 }, start: true }) });
  await shift(timed.attempt.attempt.id, 3600);
  const list = await call(A, "custom_test_list");
  okay(list);
  const t = (await own("select filed_by, time_spent_seconds from public.custom_test_attempts where id = $1", [timed.attempt.attempt.id]))[0];
  eq([t.filed_by, t.time_spent_seconds], ["clock", 120]);

  const untimed = await call(A, "custom_test_create", { p_test: input({ start: true }) });
  const ids = untimed.attempt.sections[0].questions.map((q) => q.id);
  await call(A, "custom_test_save", { p_attempt_id: untimed.attempt.attempt.id, p_patch: { [ids[0]]: { a: "1", t: 500 }, [ids[1]]: { t: 700 } } });
  await shift(untimed.attempt.attempt.id, 300);
  const done = await call(A, "custom_test_submit", { p_attempt_id: untimed.attempt.attempt.id });
  eq(done.result.time_spent_seconds, 300, "1,200 s of ticks in a sitting 300 s long is 300 s");

  const early = await call(A, "custom_test_create", { p_test: input({ timing: { kind: "total", seconds: 600 }, start: true }) });
  await shift(early.attempt.attempt.id, 100);
  const sub = await call(A, "custom_test_submit", { p_attempt_id: early.attempt.attempt.id });
  eq(sub.result.time_spent_seconds, 100, "submitted early: the time it took");
});

await test("a clock-filed sitting is dated when its time ran out, not when someone next looked", async () => {
  const timed = await call(A, "custom_test_create", { p_test: input({ timing: { kind: "total", seconds: 120 }, start: true }) });
  const id = timed.attempt.attempt.id;
  await shift(id, 86400 * 3);
  // The sitting began three days ago, and so did the test's last activity.
  await own("update public.custom_tests set updated_at = updated_at - interval '3 days' where id = $1", [timed.id]);
  await call(A, "custom_test_list");
  const row = (await own(
    `select extract(epoch from submitted_at - started_at)::int as after, extract(epoch from now() - submitted_at)::int as ago
     from public.custom_test_attempts where id = $1`,
    [id]
  ))[0];
  eq(row.after, 120, "submitted_at = the moment the 120 s ran out");
  const test = (await own("select extract(epoch from now() - updated_at)::int as ago from public.custom_tests where id = $1", [timed.id]))[0];
  assert(test.ago > 86400, `the test jumped to the top of "recent activity" (${test.ago} s ago) for a sitting that ended three days back`);
  // The sectional clock too.
  const sect = await call(A, "custom_test_create", { p_test: fourSections() });
  await shift(sect.attempt.attempt.id, 86400);
  await call(A, "custom_test_start", { p_test_id: sect.id, p_attempt_id: sect.attempt.attempt.id });
  const srow = (await own("select extract(epoch from submitted_at - started_at)::int as after from public.custom_test_attempts where id = $1", [sect.attempt.attempt.id]))[0];
  eq(srow.after, 240, "four 60 s sections end at 240 s");
});

await test("next_section with an empty patch, retried after a lost reply, moves once (the client names the section it leaves)", async () => {
  const made = await call(A, "custom_test_create", { p_test: fourSections() });
  const id = made.attempt.attempt.id;
  const first = await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: {}, p_from_index: 0 });
  okay(first);
  eq(first.section_index, 1);
  const retry = await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: {}, p_from_index: 0 });
  okay(retry, "the retry");
  eq(retry.section_index, 1, "the retry moved again");
  // A retry that carries the patch it first carried still lands the answers
  // the clock allows (none: section 0 is locked) and moves nothing.
  const q1 = made.attempt.sections[1].questions[0].id;
  const second = await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: { [q1]: { a: "2" } }, p_from_index: 1 });
  eq(second.section_index, 2);
  const again = await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: { [q1]: { a: "2" } }, p_from_index: 1 });
  eq(again.section_index, 2, "a repeat with its patch");
  // Without the argument (an older client) the call still moves.
  const old = await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: {} });
  eq(old.section_index, 3);
  refused(await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: {}, p_from_index: 3 }), "bad_request", "the last section");
  const answers = (await own("select answers from public.custom_test_attempts where id = $1", [id]))[0].answers;
  eq(answers[q1]?.a, "2", "section 2's answer was saved when it was left");
});

await test("a section with nothing left in it: the sitting shows it empty and next_section steps over it", async () => {
  // Part 2's questions are all in P8; take one Part 2 topic's paper down? P8
  // holds every even topic, so take its questions out of the bank one by one.
  const made = await call(A, "custom_test_create", { p_test: fourSections() });
  const id = made.attempt.attempt.id;
  const part2 = made.attempt.sections[1].questions.map((q) => q.id);
  await own("update public.parsed_questions set is_excluded = true where id = any($1::uuid[])", [pgArray(part2)]);
  try {
    const payload = await call(A, "custom_test_start", { p_test_id: made.id });
    eq(payload.sections.map((s) => s.questions.length), [3, 0, 3, 3]);
    eq(payload.missing, 3);
    eq((await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: {}, p_from_index: 0 })).section_index, 1);
    eq((await call(A, "custom_test_next_section", { p_attempt_id: id, p_patch: {}, p_from_index: 1 })).section_index, 2);
    const done = await call(A, "custom_test_submit", { p_attempt_id: id });
    eq([done.result.total, done.result.unavailable], [9, 3]);
  } finally {
    await own("update public.parsed_questions set is_excluded = false where id = any($1::uuid[])", [pgArray(part2)]);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] the day and the list\n");
// ═════════════════════════════════════════════════════════════════════════════

const C = await student("chitra@example.in");
const istMidnight = await ownValue("select (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')::text");

await test("the quota counts the Indian day: a row for yesterday (IST) is not today's", async () => {
  await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_tests_per_day: 2 } });
  try {
    await own("insert into public.custom_test_quota (user_id, day, created) values ($1, (now() at time zone 'Asia/Kolkata')::date - 1, 2)", [C.id]);
    const bank = await call(C, "custom_test_bank");
    eq(bank.today, { created: 0, left: 2 }, "yesterday's builds are not today's");
    okay(await call(C, "custom_test_create", { p_test: input() }));
    okay(await call(C, "custom_test_create", { p_test: input() }));
    refused(await call(C, "custom_test_create", { p_test: input() }), "daily_limit");
    eq((await call(C, "custom_test_bank")).today, { created: 2, left: 0 });
  } finally {
    await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_tests_per_day: 200 } });
  }
});

await test("the name suffix counts the Indian day: a test made a minute before IST midnight does not take today's name", async () => {
  const D = await student("dev@example.in");
  const before = await call(D, "custom_test_create", { p_test: input({ name: "Morning set", name_auto: true }) });
  const after = await call(D, "custom_test_create", { p_test: input({ name: "Evening set", name_auto: true }) });
  await own("update public.custom_tests set created_at = $2::timestamptz - interval '1 minute' where id = $1", [before.id, istMidnight]);
  await own("update public.custom_tests set created_at = $2::timestamptz + interval '1 minute' where id = $1", [after.id, istMidnight]);
  const m = await call(D, "custom_test_create", { p_test: input({ name: "Morning set", name_auto: true }) });
  const e = await call(D, "custom_test_create", { p_test: input({ name: "Evening set", name_auto: true }) });
  const names = await own("select id, name from public.custom_tests where id = any($1::uuid[])", [pgArray([m.id, e.id])]);
  const byId = Object.fromEntries(names.map((r) => [r.id, r.name]));
  eq([byId[m.id], byId[e.id]], ["Morning set", "Evening set · 2"]);
});

await test("missing: counted for the 30 most recently active tests, null for the rest", async () => {
  const E = await student("esha@example.in");
  const ids = [];
  for (let i = 0; i < 32; i++) {
    const made = await call(E, "custom_test_create", { p_test: input({ name: `Test ${i}`, scope: scope({ categories: [KEY.beta] }), sections: [{ name: "All", nodes: null, count: 5, seconds: null }] }) });
    okay(made);
    ids.push(made.id);
  }
  // Oldest activity first: test i was last touched i minutes after the first.
  for (let i = 0; i < ids.length; i++) {
    await own("update public.custom_tests set updated_at = now() - make_interval(mins => $2) where id = $1", [ids[i], 100 - i]);
  }
  await own("update public.exams set is_published = false where id = $1", [PAPER.P4.id]);
  try {
    const list = await call(E, "custom_test_list");
    okay(list);
    eq(list.tests.length, 32);
    eq(list.tests.map((t) => t.id), [...ids].reverse(), "most recent activity first");
    eq(list.tests.map((t) => t.missing), [...Array(30).fill(5), null, null]);
  } finally {
    await own("update public.exams set is_published = true where id = $1", [PAPER.P4.id]);
  }
});

// ─── results ─────────────────────────────────────────────────────────────────
await h.close();
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
