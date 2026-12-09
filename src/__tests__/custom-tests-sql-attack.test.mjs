/**
 * CUSTOM TESTS — THE SQL, ATTACKED
 *
 * Run with: node src/__tests__/custom-tests-sql-attack.test.mjs
 *
 * custom-tests-db.test.mjs proves the migration does what the contract says.
 * This file is the other half: it plays a student who wants the answers
 * without earning them, another student's rows, or a free ride past the
 * limits; then a signed-out visitor; then a creator account. Every attack is a
 * real call in PGlite with the role a browser would have, against the real
 * file (20261204000000_custom_tests.sql) on top of its real predecessors.
 *
 * WHAT IT PINS
 *   [1]  the grants as the database reports them (aclexplode, not the file's
 *        lists): nothing to PUBLIC, anon exactly two, no helper to a browser,
 *        no browser function that takes a user id; the helpers refuse a
 *        direct call; a temp table named like a real one changes nothing
 *   [2]  the key: an exam-mode sitting, walked through every function, every
 *        return value, the two tables read under RLS, and every refusal —
 *        no key, no hint, no verdict before submit; then the submit shows the
 *        sentinel, so the sweep is not looking in the wrong place
 *   [3]  the practice check: not a key oracle for anything but the caller's
 *        own open practice sitting, the section they are in, and the bank;
 *        its reply names the answer it graded
 *   [4]  the bank through every door: draft, unpublished, excluded, keyless,
 *        essay, junk, blank, a language the paper does not publish
 *   [5]  other people's rows: mixed ids, foreign sittings on one's own test,
 *        share codes that are one's own, stopped or never were; a copy holds
 *        none of the sharer's own ids; a deleted account's live token
 *   [6]  input: every jsonb argument given the wrong shape at every level,
 *        100,000-element lists, 1 MB strings, keys that look like SQL, odd
 *        uuids, invisible characters in names — a clean refusal or a dropped
 *        entry, never an error and never a partial write
 *   [7]  dynamic SQL: nothing a caller sends reaches statement text
 *   [8]  the clock and the locks: k, x and c in a patch, a section left
 *        behind, a check after the clock
 *   [9]  the limits: the daily quota across create, mistakes and accept; the
 *        saved cap and its candidates (never the test a mistakes test is
 *        built from); pins past the limit; a hand-broken settings row
 *   [10] the paste over a database that holds the older signatures (two
 *        helpers, and next_section before it took p_from_index)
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

// Async on purpose, and every call site awaits it.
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
    : v && typeof v === "object" && !(v instanceof Date)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;

function eq(actual, expected, message) {
  const a = JSON.stringify(canonical(actual));
  const b = JSON.stringify(canonical(expected));
  if (a !== b) throw new Error(`${message || "Mismatch"}\n       got:  ${a}\n       want: ${b}`);
}

async function rejects(fn, pattern, message) {
  let value;
  try {
    value = await fn();
  } catch (e) {
    if (!pattern.test(String(e?.message ?? e))) throw new Error(`${message || "wrong error"} — got: ${e?.message ?? e}`);
    return e;
  }
  throw new Error(`${message || "expected an error"} — but it succeeded with ${JSON.stringify(value)?.slice(0, 200)}`);
}

const sorted = (list) => [...list].sort();
const refused = (r, reason, message) =>
  assert(r && r.ok === false && r.reason === reason, `${message || "expected a refusal"}: want ${reason}, got ${JSON.stringify(r)?.slice(0, 300)}`);
const okay = (r, message) => assert(r && r.ok === true, `${message || "expected ok"}: got ${JSON.stringify(r)?.slice(0, 300)}`);

console.log("\nCUSTOM TESTS — THE SQL, ATTACKED\n");

const h = await createHarness({ migrations: PREDECESSORS });
const db = h.db;

// ─── what the harness lacks: the graders and the two tables history reads ────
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
      submitted_at timestamptz
    );
    CREATE TABLE public.responses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id uuid NOT NULL REFERENCES public.attempts(id) ON DELETE CASCADE,
      question_id uuid NOT NULL REFERENCES public.parsed_questions(id) ON DELETE CASCADE,
      selected_answer jsonb,
      is_correct boolean
    );
    ${lift("20260839000000_unicode_numeric_answer_match.sql", "mock_answer_norm")}
    ${lift("20260828000000_exam_analytics_summary.sql", "grade_mock_answer")}
    ${lift("20260843000000_marks_scored_in_db.sql", "mock_has_answer")}
    REVOKE EXECUTE ON FUNCTION public.mock_answer_norm(jsonb) FROM PUBLIC, anon, authenticated;
    REVOKE EXECUTE ON FUNCTION public.grade_mock_answer(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
    REVOKE EXECUTE ON FUNCTION public.mock_has_answer(jsonb) FROM PUBLIC, anon, authenticated;
  `)
);

try {
  await h.applyMigration(MIGRATION);
} catch (e) {
  console.log(`  ❌ ${MIGRATION} does not apply: ${String(e?.message ?? e).slice(0, 300)}`);
  await h.close();
  process.exit(1);
}

// ─── shorthands ──────────────────────────────────────────────────────────────
const own = (sql, params) => h.asOwner(() => h.query(sql, params));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));
const count = (table, where = "true", params = []) => ownValue(`select count(*)::int from ${table} where ${where}`, params);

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

function pgArray(values) {
  return "{" + values.map((v) => (v === null ? "NULL" : `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)).join(",") + "}";
}

/** Run fn as `who`: null = the owner, "anon", or { id, email, type }. */
async function as(who, fn) {
  const claims =
    who === null
      ? ""
      : who === "anon"
        ? JSON.stringify({ role: "anon" })
        : JSON.stringify({
            ...(who.id ? { sub: who.id } : {}),
            email: who.email ?? "",
            role: "authenticated",
            user_metadata: who.type ? { user_type: who.type } : {},
          });
  await db.exec("RESET ROLE");
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  if (who === "anon") await db.exec("SET ROLE anon");
  else if (who) await db.exec("SET ROLE authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}

/** Every value a function handed back, and every error it raised. */
const seen = [];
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
  try {
    const result = await as(who, async () => (await db.query(`select public.${name}(${list.join(", ")}) as result`, params)).rows[0].result);
    seen.push({ who, name, args, result });
    return result;
  } catch (e) {
    seen.push({ who, name, args, error: String(e?.message ?? e) });
    throw e;
  }
}

/** The same call, but sending p_* jsonb arguments as raw JSON text (for shapes JSON.stringify cannot make). */
async function callRaw(who, name, rawArgs) {
  const sig = await signatureOf(name);
  const params = [];
  const list = Object.keys(rawArgs).map((k, i) => {
    params.push(rawArgs[k]);
    return `${k} := $${i + 1}::${sig.get(k)}`;
  });
  return as(who, async () => (await db.query(`select public.${name}(${list.join(", ")}) as result`, params)).rows[0].result);
}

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

const snapshot = async () =>
  JSON.stringify({
    tests: await own("select * from public.custom_tests order by id"),
    attempts: await own("select * from public.custom_test_attempts order by id"),
    quota: await own("select * from public.custom_test_quota order by user_id, day"),
  });

const setLimits = (settings) => call(ADMIN, "admin_custom_test_settings_set", { p_settings: settings });

// ─── accounts ────────────────────────────────────────────────────────────────
async function user(email, type, fullName = null) {
  const id = await h.createUser({ email });
  if (fullName) await own("update public.profiles set full_name = $2 where id = $1", [id, fullName]);
  return { id, email, type };
}
const A = await user("asha@example.in", "student", "Asha Rao");
const B = await user("bilal@example.in", "student");
const C = await user("chitra@example.in", "student");
const E = await user("esha@example.in", "student");
const CREATOR = await user("maker@example.in", "creator");
const ADMIN = { id: h.adminId, email: h.adminEmail, type: null };

// ─── the bank ────────────────────────────────────────────────────────────────
// Text-family questions carry a key no single-choice option could: if
// "zq-key" shows up anywhere a key must not, it is a key, not a coincidence.
const KEY = "zq-key";
const HINT = "zq-hint-sentinel";
for (const name of ["SSC MTS", "SSC CGL", "SBI PO"]) {
  await own("insert into public.exam_categories (name) values ($1) on conflict do nothing", [name]);
}
const nodeIn = (parent, name, status = "approved") =>
  ownValue(
    "insert into public.syllabus_nodes (parent_id, name, origin, review_status) values ($1, $2, $3, $4) returning id",
    [parent, name, status === "pending" ? "ai" : "admin", status]
  );
const N = {};
N.mts = await nodeIn(null, "SSC MTS");
N.rea = await nodeIn(N.mts, "Reasoning");
N.verbal = await nodeIn(N.rea, "Verbal Reasoning");
N.analogy = await nodeIn(N.verbal, "Analogy");
N.series = await nodeIn(N.verbal, "Series");
N.words = await nodeIn(N.verbal, "Word Answers");
N.junkSubject = await nodeIn(N.mts, "Unclassified");
N.junkChapter = await nodeIn(N.junkSubject, "Unclassified");
N.junk = await nodeIn(N.junkChapter, "Not a Real Question");
N.sbi = await nodeIn(null, "SBI PO");
N.quant = await nodeIn(N.sbi, "Quantitative Aptitude");
N.arith = await nodeIn(N.quant, "Arithmetic");
N.percent = await nodeIn(N.arith, "Percentage");

const paper = ({ name, category, published = true, langs = ["en"], publishedLangs = langs }) =>
  ownValue(
    `insert into public.exams (user_id, name, exam_category, paper_type, is_published,
                               primary_language, supported_languages, published_languages)
     values ($1, $2, $3, 'pyq', $4, $5, $6::text[], $7::text[]) returning id`,
    [CREATOR.id, name, category, published, langs[0], pgArray(langs), pgArray(publishedLangs)]
  );
const section = (examId, name, { lang = "en", order = 0 } = {}) =>
  ownValue(
    "insert into public.sections (exam_id, name, time_minutes, sort_order, language) values ($1, $2, 30, $3, $4) returning id",
    [examId, name, order, lang]
  );
let qNo = 0;
const Q = {};
async function question(label, sectionId, { text, options = ["Alpha", "Bravo", "Charlie", "Delta"], type = "single", key = "1", topic = null, excluded = false } = {}) {
  qNo++;
  Q[label] = await ownValue(
    `insert into public.parsed_questions
       (section_id, q_no, final_order, text, options, answer_type, correct_answer, answer_hint, topic_id, is_excluded)
     values ($1, $2, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $8, $9) returning id`,
    [sectionId, qNo, text ?? `<p>Question ${label}?</p>`, options === null ? null : JSON.stringify(options), type,
      key === null ? null : JSON.stringify(key), HINT, topic, excluded]
  );
  return Q[label];
}
const textQ = (label, sec, topic) => question(label, sec, { options: null, type: "text", key: `${KEY}-${label}`, topic });

// P1: SSC MTS, English and Hindi, both published.
const P1 = await paper({ name: "MTS 2024", category: "SSC MTS", langs: ["en", "hi"] });
const S1 = await section(P1, "Reasoning");
const S1H = await section(P1, "Reasoning", { lang: "hi" });
for (let i = 1; i <= 6; i++) await question(`a${i}`, S1, { topic: N.analogy });
for (let i = 1; i <= 6; i++) await question(`s${i}`, S1, { topic: N.series });
for (let i = 1; i <= 8; i++) await textQ(`w${i}`, S1, N.words);
await question("hi1", S1H, { topic: N.analogy });
// Never in the bank, each for its own reason.
await question("xExcluded", S1, { topic: N.analogy, excluded: true });
await question("xKeyless", S1, { topic: N.analogy, key: null });
await question("xEssay", S1, { topic: N.analogy, options: null, type: "essay", key: `${KEY}-essay` });
await question("xJunk", S1, { topic: N.junk });
await question("xBlank", S1, { topic: N.analogy, text: "   " });
// A draft paper.
const PD = await paper({ name: "MTS Draft", category: "SSC MTS", published: false });
await textQ("xDraft", await section(PD, "Reasoning"), N.words);
// A published paper whose Hindi translation is still a draft.
const PL = await paper({ name: "MTS 2022", category: "SSC MTS", langs: ["en", "hi"], publishedLangs: ["en"] });
await question("l1", await section(PL, "Reasoning"), { topic: N.analogy });
await question("xHiDraft", await section(PL, "Reasoning", { lang: "hi" }), { topic: N.analogy });
// P2: unpublished halfway through [4].
const P2 = await paper({ name: "MTS 2023", category: "SSC MTS" });
const S2 = await section(P2, "Reasoning");
for (let i = 1; i <= 4; i++) await textQ(`p${i}`, S2, N.words);
// Another group.
const P3 = await paper({ name: "SBI PO 2022", category: "SBI PO" });
for (let i = 1; i <= 3; i++) await question(`b${i}`, await section(P3, `Quant ${i}`, { order: i }), { topic: N.percent });

const HIDDEN = ["xExcluded", "xKeyless", "xEssay", "xJunk", "xBlank", "xDraft", "xHiDraft"];
const label = (id) => Object.keys(Q).find((k) => Q[k] === id) ?? id;
const labels = (list) => list.map(label);

const MTS = "sscmts";
const scope = (over = {}) => ({
  categories: [MTS],
  language: "en",
  nodes: null,
  paper_types: null,
  years: null,
  papers: null,
  answer_types: null,
  history: "any",
  ...over,
});
const input = (over = {}) => ({
  name: "Attack",
  name_auto: true,
  scope: scope(),
  mode: "exam",
  timing: { kind: "none" },
  sections: [{ name: "All", nodes: null, count: 4, seconds: null }],
  pinned: [],
  removed: [],
  prefer_not: [],
  client_token: randomUUID(),
  allow_short: false,
  start: false,
  ...over,
});
const create = (who, over) => call(who, "custom_test_create", { p_test: input(over) });
const idsOf = async (testId) => (await own("select sections from public.custom_tests where id = $1", [testId]))[0].sections.flatMap((s) => s.question_ids);

await setLimits({ max_tests_per_day: 200, max_saved: 500 });

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] Who may call what, as the database reports it");

const ACL = await own(
  `select p.proname as name,
          coalesce(array_to_string(p.proargnames, ','), '') as args,
          p.prosecdef as definer,
          coalesce(array_to_string(p.proconfig, ','), '') as config,
          coalesce((select array_agg(case when a.grantee = 0 then 'PUBLIC' else r.rolname end order by 1)
                    from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                    left join pg_roles r on r.oid = a.grantee
                    where a.privilege_type = 'EXECUTE'), '{}') as grantees
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and (p.proname like 'custom\\_test%' or p.proname like 'admin\\_custom\\_test%')`
);

await test("no custom test function is executable by PUBLIC; anon holds exactly two; no helper is held by a browser role", async () => {
  assert(ACL.length > 60, `found only ${ACL.length} functions`);
  const toPublic = ACL.filter((f) => f.grantees.includes("PUBLIC")).map((f) => f.name);
  assert(toPublic.length === 0, `EXECUTE to PUBLIC: ${toPublic.join(", ")}`);
  eq(sorted(ACL.filter((f) => f.grantees.includes("anon")).map((f) => f.name)), ["custom_test_bank", "custom_test_shared"]);
  const leaky = ACL.filter((f) => f.name.startsWith("custom_test__") && f.grantees.some((g) => g === "anon" || g === "authenticated")).map((f) => f.name);
  assert(leaky.length === 0, `a helper granted to a browser role: ${leaky.join(", ")}`);
});

await test("no function a browser may call takes a user id: the caller is always auth.uid()", async () => {
  const browser = ACL.filter((f) => f.grantees.includes("authenticated") || f.grantees.includes("anon"));
  assert(browser.length === 21, `browser functions: ${browser.length}`);
  const chosen = browser.filter((f) => /(^|,)p_user/.test(f.args)).map((f) => `${f.name}(${f.args})`);
  assert(chosen.length === 0, chosen.join(", "));
  const helpersWithUser = ACL.filter((f) => /(^|,)p_user(,|$)/.test(f.args)).map((f) => f.name);
  assert(helpersWithUser.length >= 8 && helpersWithUser.every((n) => n.startsWith("custom_test__")), `p_user on: ${helpersWithUser.join(", ")}`);
});

await test("every function runs as the definer with search_path = public", async () => {
  const loose = ACL.filter((f) => !f.definer || f.config !== "search_path=public").map((f) => `${f.name} [${f.config}]`);
  assert(loose.length === 0, loose.join(", "));
});

await test("a student, a creator and a visitor calling a helper directly are refused by the database", async () => {
  const direct = [
    `select public.custom_test__keys('en', array['${Q.a1}']::uuid[])`,
    `select public.custom_test__draw('${A.id}', '{}'::jsonb)`,
    `select public.custom_test__file('${randomUUID()}', 'student')`,
    `select * from public.custom_test__history('${A.id}')`,
    `select public.custom_test__lock('${A.id}', '${randomUUID()}')`,
    `select public.custom_test__count_one('${A.id}')`,
    `select * from public.custom_test__bank(null, null, null)`,
    `select public.custom_test__payload('${randomUUID()}', false)`,
  ];
  for (const who of [A, CREATOR, "anon"]) {
    for (const sql of direct) await rejects(() => as(who, () => db.query(sql)), /permission denied for function/, `${who === "anon" ? "anon" : who.type}: ${sql.slice(0, 60)}`);
  }
});

await test("a temp table named like a real one is never read: every relation is schema-qualified", async () => {
  const t = await create(A, { mode: "practice", start: true, scope: scope({ nodes: [N.words] }) });
  okay(t);
  const baseline = {
    bank: await call(A, "custom_test_bank"),
    page: await call(A, "custom_test_questions", { p_scope: scope(), p_page: 1, p_page_size: 30 }),
  };
  const att = t.attempt.attempt.id;
  const q = t.attempt.sections[0].questions[0].id;
  // pg_temp is searched before public for relations not qualified by schema,
  // even with search_path = public, and it belongs to the session, not to a
  // role. Poisoned look-alikes of every table the file reads or writes:
  await h.asOwner(() => h.exec(`
    create temp table exams as select * from public.exams limit 0;
    create temp table sections as select * from public.sections limit 0;
    create temp table parsed_questions as select * from public.parsed_questions limit 0;
    create temp table syllabus_nodes as select * from public.syllabus_nodes limit 0;
    create temp table exam_categories as select * from public.exam_categories limit 0;
    create temp table exam_groups as select * from public.exam_groups limit 0;
    create temp table profiles as select * from public.profiles limit 0;
    create temp table attempts as select * from public.attempts limit 0;
    create temp table responses as select * from public.responses limit 0;
    create temp table app_settings as select * from public.app_settings;
    update pg_temp.app_settings set value = '{"enabled": false}' where key = 'custom_tests';
    create temp table custom_tests as select * from public.custom_tests limit 0;
    create temp table custom_test_attempts as select * from public.custom_test_attempts limit 0;
    create temp table custom_test_quota as select * from public.custom_test_quota limit 0;
    grant all on all tables in schema pg_temp to anon, authenticated;
  `));
  try {
    eq(await call(A, "custom_test_bank"), baseline.bank, "the bank read a temp table");
    eq(await call(A, "custom_test_questions", { p_scope: scope(), p_page: 1, p_page_size: 30 }), baseline.page, "the list read a temp table");
    okay(await call(A, "custom_test_tree", { p_scope: scope({ history: "unseen" }) }));
    const checked = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q, p_answer: "nope" });
    eq([checked.ok, checked.correct, checked.correct_answer], [true, false, `${KEY}-${label(q)}`], "the check read a temp table");
    okay(await call(A, "custom_test_submit", { p_attempt_id: att }));
    okay(await call(A, "custom_test_result", { p_attempt_id: att }));
    okay(await call(A, "custom_test_list"));
    okay(await call(A, "custom_test_get", { p_test_id: t.id }));
    okay(await call(A, "custom_test_update", { p_test_id: t.id, p_patch: { name: "Temp proof" } }));
    okay(await call(A, "custom_test_create_from_attempt", { p_attempt_id: att, p_which: "all", p_client_token: randomUUID(), p_start: true }));
    const sect = await create(A, {
      start: true,
      timing: { kind: "sections" },
      scope: scope({ nodes: [N.words, N.series] }),
      sections: [{ name: "W", nodes: [N.words], count: 2, seconds: 300 }, { name: "S", nodes: [N.series], count: 2, seconds: 300 }],
    });
    okay(sect, "a build with a draw and a start");
    okay(await call(A, "custom_test_save", { p_attempt_id: sect.attempt.attempt.id, p_patch: { [sect.attempt.sections[0].questions[0].id]: { a: "1" } } }));
    okay(await call(A, "custom_test_next_section", { p_attempt_id: sect.attempt.attempt.id, p_patch: {} }));
    const code = (await call(A, "custom_test_share", { p_test_id: sect.id, p_enable: true })).share_code;
    eq((await call("anon", "custom_test_shared", { p_code: code })).shared_by, "Asha", "the link read a temp table");
    okay(await call(B, "custom_test_accept", { p_code: code }));
    okay(await call(A, "custom_test_delete", { p_test_id: sect.id }));
    okay(await call(ADMIN, "admin_custom_test_stats"));
    eq((await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { sharing: true } })).enabled, true, "the setter read a temp table");
    for (const temp of ["custom_tests", "custom_test_attempts", "custom_test_quota", "app_settings"]) {
      eq(await ownValue(`select count(*)::int from pg_temp.${temp} where ${temp === "app_settings" ? "key = 'custom_tests' and value <> '{\"enabled\": false}'::jsonb" : "true"}`), 0, `a write landed in pg_temp.${temp}`);
    }
  } finally {
    await own(`drop table pg_temp.exams, pg_temp.sections, pg_temp.parsed_questions, pg_temp.syllabus_nodes, pg_temp.exam_categories,
               pg_temp.exam_groups, pg_temp.profiles, pg_temp.attempts, pg_temp.responses, pg_temp.app_settings,
               pg_temp.custom_tests, pg_temp.custom_test_attempts, pg_temp.custom_test_quota`);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] The key, before submit, in exam mode");

/** Everything that must not carry a key before submit: the value, its stored answers, its errors. */
function keyLeaks(entries) {
  const leaks = [];
  for (const s of entries) {
    const json = s.error ?? JSON.stringify(s.result ?? null);
    if (json.includes(KEY)) leaks.push(`${s.name}: the key sentinel`);
    if (json.includes(HINT) || json.includes("answer_hint")) leaks.push(`${s.name}: answer_hint`);
    if (json.includes("correct_answer")) leaks.push(`${s.name}: correct_answer`);
    const bags = [s.result?.answers, s.result?.attempt?.answers].filter((b) => b && typeof b === "object");
    for (const bag of bags) {
      for (const [id, entry] of Object.entries(bag)) {
        for (const k of ["c", "k", "x"]) if (entry && k in entry) leaks.push(`${s.name}: ${k} on ${label(id)}`);
      }
    }
  }
  return [...new Set(leaks)];
}

await test("an exam sitting, walked through every function and both tables: no key, no hint, no verdict until it is submitted", async () => {
  const mark = seen.length;
  const flat = await create(A, { start: true, timing: { kind: "total", seconds: 900 }, scope: scope({ nodes: [N.words] }), sections: [{ name: "Words", nodes: null, count: 6, seconds: null }] });
  okay(flat);
  const sect = await create(A, {
    start: true,
    timing: { kind: "sections" },
    scope: scope({ nodes: [N.words] }),
    sections: [{ name: "One", nodes: null, count: 3, seconds: 300 }, { name: "Two", nodes: null, count: 3, seconds: 300 }],
  });
  okay(sect);
  const att = flat.attempt.attempt.id;
  const satt = sect.attempt.attempt.id;
  const qs = flat.attempt.sections[0].questions.map((q) => q.id);
  const [s0, s1] = sect.attempt.sections.map((s) => s.questions.map((q) => q.id));
  // The right answer typed in by the student, so a verdict would be "true" —
  // in capitals, which grade the same, so the sentinel search below cannot
  // mistake the student's own typing for a key coming back.
  const right = (id) => `${KEY}-${label(id)}`.toUpperCase();
  okay(await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [qs[0]]: { a: right(qs[0]), t: 5 }, [qs[1]]: { a: "guess" } } }));
  okay(await call(A, "custom_test_save", { p_attempt_id: satt, p_patch: { [s0[0]]: { a: right(s0[0]) } } }));
  okay(await call(A, "custom_test_next_section", { p_attempt_id: satt, p_patch: { [s0[1]]: { a: right(s0[1]) } } }));
  okay(await call(A, "custom_test_next_section", { p_attempt_id: satt, p_patch: { [s0[1]]: { a: right(s0[1]) } } }), "a repeat");
  okay(await call(A, "custom_test_save", { p_attempt_id: satt, p_patch: { [s1[0]]: { a: right(s1[0]) } } }));
  refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: qs[0], p_answer: right(qs[0]) }), "not_practice");
  refused(await call(A, "custom_test_result", { p_attempt_id: att }), "not_found");
  refused(await call(A, "custom_test_create_from_attempt", { p_attempt_id: att, p_which: "all", p_client_token: randomUUID() }), "not_found");
  okay(await call(A, "custom_test_start", { p_test_id: flat.id }));
  okay(await call(A, "custom_test_start", { p_test_id: flat.id, p_attempt_id: att }));
  okay(await call(A, "custom_test_start", { p_test_id: sect.id, p_attempt_id: satt }));
  okay(await call(A, "custom_test_get", { p_test_id: flat.id }));
  okay(await call(A, "custom_test_list"));
  okay(await call(A, "custom_test_update", { p_test_id: flat.id, p_patch: { name: "Renamed", mode: "practice" } }));
  okay(await call(A, "custom_test_start", { p_test_id: flat.id }), "the test is practice now; the running sitting is not");
  refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: qs[0], p_answer: right(qs[0]) }), "not_practice", "after the test became practice");
  const code = (await call(A, "custom_test_share", { p_test_id: flat.id, p_enable: true })).share_code;
  okay(await call("anon", "custom_test_shared", { p_code: code }));
  const copy = await call(B, "custom_test_accept", { p_code: code });
  okay(copy);
  okay(await call(B, "custom_test_get", { p_test_id: copy.id }));
  okay(await call(A, "custom_test_questions", { p_scope: scope(), p_ids: qs }));
  okay(await call(A, "custom_test_tree", { p_scope: scope({ history: "wrong" }) }));
  // The two tables, read the way a browser can read them.
  const rows = [];
  for (const who of [A, B]) {
    rows.push({ name: "select custom_tests", result: await as(who, async () => (await db.query("select * from public.custom_tests")).rows) });
    rows.push({ name: "select custom_test_attempts", result: await as(who, async () => (await db.query("select * from public.custom_test_attempts where submitted_at is null")).rows) });
  }
  const open = await as(A, async () => (await db.query("select answers, correct, wrong, skipped, total, breakdown from public.custom_test_attempts where id = any($1::uuid[])", [pgArray([att, satt])])).rows);
  eq(open.length, 2);
  for (const r of open) {
    eq([r.correct, r.wrong, r.skipped, r.total, r.breakdown], [null, null, null, null, null], "numbers before submit");
    for (const [id, entry] of Object.entries(r.answers)) eq(sorted(Object.keys(entry)).filter((k) => !["a", "t", "m", "v"].includes(k)), [], `stored ${label(id)}`);
  }
  const leaks = keyLeaks([...seen.slice(mark), ...rows.map((r) => ({ ...r, result: { rows: r.result } }))]);
  assert(leaks.length === 0, leaks.join("; "));
  // The sweep can see a key: after submit the review carries it.
  const s = await call(A, "custom_test_submit", { p_attempt_id: att });
  eq(s.result.correct, 1);
  const review = await call(A, "custom_test_result", { p_attempt_id: att });
  assert(JSON.stringify(review).includes(KEY), "the sentinel is not where the review puts the key — the sweep above proves nothing");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] The practice check is not an oracle");

await test("check answers only for a question of the caller's own open practice sitting", async () => {
  const mine = await create(A, { mode: "practice", start: true, scope: scope({ nodes: [N.words] }), sections: [{ name: "W", nodes: null, count: 3, seconds: null }] });
  const other = await create(A, { mode: "practice", start: true, scope: scope({ nodes: [N.analogy] }), sections: [{ name: "A", nodes: null, count: 3, seconds: null }] });
  const att = mine.attempt.attempt.id;
  const inMine = new Set(await idsOf(mine.id));
  const words = [Q.w1, Q.w2, Q.w3, Q.w4, Q.w5, Q.w6, Q.w7, Q.w8, Q.p1, Q.p2, Q.p3, Q.p4];
  const notMine = [...(await idsOf(other.id)), ...words.filter((id) => !inMine.has(id)), ...HIDDEN.map((l) => Q[l])];
  const mark = seen.length;
  for (const q of notMine) refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q, p_answer: "1" }), "not_found", `${label(q)} is not in this sitting`);
  const q0 = [...inMine][0];
  refused(await call(B, "custom_test_check", { p_attempt_id: att, p_question_id: q0, p_answer: "1" }), "not_found", "another student's sitting");
  refused(await call(CREATOR, "custom_test_check", { p_attempt_id: att, p_question_id: q0, p_answer: "1" }), "not_student");
  // Malformed answers are refused before anything is graded or stored.
  for (const bad of [null, true, [], {}, { a: 1 }, [["1"]], "x".repeat(3000), ["x".repeat(3000)], "   "]) {
    refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q0, p_answer: bad }), "bad_request", JSON.stringify(bad)?.slice(0, 40));
  }
  const leaks = keyLeaks(seen.slice(mark));
  assert(leaks.length === 0, leaks.join("; "));
  eq(await ownValue("select answers from public.custom_test_attempts where id = $1", [att]), {}, "a refused check stored something");
  // A repeat with another answer: the same verdict, the first answer kept.
  const first = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q0, p_answer: "wrong" });
  eq([first.correct, first.correct_answer], [false, `${KEY}-${label(q0)}`]);
  eq(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q0, p_answer: `${KEY}-${label(q0)}` }), first);
  eq((await ownValue("select answers -> $2 from public.custom_test_attempts where id = $1", [att, q0])).a, "wrong");
  // After submit: refused, and the refusal carries no key.
  await call(A, "custom_test_submit", { p_attempt_id: att });
  const after = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: [...inMine][1], p_answer: "x" });
  refused(after, "submitted");
  assert(!JSON.stringify(after).includes(KEY), "a key in the refusal");
});

await test("check in a sectional practice sitting: not a section ahead, not one left behind, not after the clock", async () => {
  const r = await create(A, {
    mode: "practice",
    start: true,
    timing: { kind: "sections" },
    scope: scope({ nodes: [N.words, N.series] }),
    sections: [{ name: "Words", nodes: [N.words], count: 2, seconds: 120 }, { name: "Series", nodes: [N.series], count: 2, seconds: 120 }],
  });
  okay(r);
  const att = r.attempt.attempt.id;
  const [s0, s1] = r.attempt.sections.map((s) => s.questions.map((q) => q.id));
  const mark = seen.length;
  refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: s1[0], p_answer: "1" }), "bad_request", "a section not open yet");
  okay(await call(A, "custom_test_next_section", { p_attempt_id: att, p_patch: {} }));
  refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: s0[0], p_answer: "1" }), "bad_request", "a section the student left");
  eq(keyLeaks(seen.slice(mark)), []);
  okay(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: s1[0], p_answer: "1" }), "the open section");
  await shift(att, 200);
  const late = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: s1[1], p_answer: "1" });
  refused(late, "time_up", "past the last section's clock and grace");
  assert(!JSON.stringify(late).includes("correct_answer"), "a key on a late check");
  eq(await ownValue("select answers -> $2 from public.custom_test_attempts where id = $1", [att, s1[1]]), null, "the late answer was stored");
});

await test("check on a question whose paper was unpublished mid-sitting: gone, with no key", async () => {
  const r = await create(A, { mode: "practice", start: true, scope: scope({ papers: [P2] }), sections: [{ name: "P2", nodes: null, count: 3, seconds: null }] });
  okay(r);
  const att = r.attempt.attempt.id;
  const [q1, q2] = r.attempt.sections[0].questions.map((q) => q.id);
  okay(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q1, p_answer: "x" }));
  await own("update public.exams set is_published = false where id = $1", [P2]);
  try {
    refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q2, p_answer: "x" }), "gone");
    refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q1, p_answer: "x" }), "gone", "even one checked before it left");
    const resumed = await call(A, "custom_test_start", { p_test_id: r.id });
    okay(resumed);
    eq(resumed.answers[q1]?.c, undefined, "the payload handed back a key that left the bank");
    assert(!JSON.stringify(resumed).includes(KEY), "a key in the payload");
  } finally {
    await own("update public.exams set is_published = true where id = $1", [P2]);
  }
});

await test("the check names the answer it graded: a repeat with the right answer gets the first answer back, not its own", async () => {
  // types.ts CtChecked.answer: the screen shows the graded answer beside the
  // verdict. Without it a retry that sends the right answer would show the
  // right answer beside "wrong".
  const r = await create(A, { mode: "practice", start: true, scope: scope({ nodes: [N.words] }), sections: [{ name: "W", nodes: null, count: 2, seconds: null }] });
  const att = r.attempt.attempt.id;
  const [q1, q2] = r.attempt.sections[0].questions.map((q) => q.id);
  const first = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q1, p_answer: "first try" });
  eq([first.correct, first.answer], [false, "first try"], "the first check");
  const repeat = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q1, p_answer: `${KEY}-${label(q1)}` });
  eq([repeat.correct, repeat.answer], [false, "first try"], "the repeat names the answer that was graded");
  eq(repeat, first, "a repeat is the first reply again");
  const list = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: q2, p_answer: ["b", 2] });
  eq(list.answer, ["b", 2], "an answer is handed back in the shape it was sent");
  eq((await ownValue("select answers -> $2 -> 'a' from public.custom_test_attempts where id = $1", [att, q2])), ["b", 2], "and that is what was stored");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] The bank, through every door");

await test("lists, counts, facets and the tree never show a hidden question or the junk bucket", async () => {
  const mark = seen.length;
  const bank = await call("anon", "custom_test_bank");
  const mts = bank.groups.flatMap((g) => g.categories).find((c) => c.key === MTS);
  eq(mts.languages, [{ code: "en", questions: 25, papers: 3 }, { code: "hi", questions: 1, papers: 1 }], "6+6+8 in P1, 1 in PL, 4 in P2; Hindi only where it is published");
  const ids = await call(A, "custom_test_questions", { p_scope: scope(), p_ids: HIDDEN.map((l) => Q[l]) });
  eq([ids.questions, sorted(labels(ids.gone))], [[], sorted(HIDDEN)]);
  const hindi = await call(A, "custom_test_questions", { p_scope: scope({ language: "hi" }), p_ids: [Q.hi1, Q.xHiDraft] });
  eq([labels(hindi.questions.map((q) => q.id)), labels(hindi.gone)], [["hi1"], ["xHiDraft"]]);
  const pages = [];
  for (let p = 1; p <= 2; p++) pages.push(...(await call(A, "custom_test_questions", { p_scope: scope(), p_page: p, p_page_size: 30 })).questions.map((q) => q.id));
  eq(pages.length, 25);
  const tree = await call(A, "custom_test_tree", { p_scope: scope() });
  eq(tree.total, 25);
  for (const k of ["junk", "junkChapter", "junkSubject"]) assert(!tree.nodes.some((n) => n.id === N[k]), `the tree offers ${k}`);
  assert(!tree.facets.papers.some((p) => p.id === PD), "the draft paper is a facet");
  const json = JSON.stringify(seen.slice(mark).map((s) => (s.name === "custom_test_questions" && s.args.p_ids ? { ...s.result, gone: [] } : s.result)));
  for (const l of HIDDEN) assert(!json.includes(Q[l]), `${l} in a list`);
});

await test("a build never takes a hidden question — pinned, preferred against, or from another language or group", async () => {
  const r = await create(A, {
    scope: scope(),
    sections: [{ name: "All", nodes: null, count: 30, seconds: null }],
    pinned: [...HIDDEN.map((l) => Q[l]), Q.hi1, Q.b1],
    prefer_not: HIDDEN.map((l) => Q[l]),
    allow_short: true,
  });
  okay(r);
  const got = labels(await idsOf(r.id));
  eq(got.length, 25, "the whole English bank of the category, nothing else");
  for (const l of [...HIDDEN, "hi1", "b1"]) assert(!got.includes(l), `${l} was drawn`);
});

await test("a paper unpublished after the build: gone from the sitting, the mistakes test, the review and the link", async () => {
  const r = await create(A, { start: true, scope: scope({ nodes: [N.words] }), sections: [{ name: "W", nodes: null, count: 12, seconds: null }] });
  okay(r);
  const att = r.attempt.attempt.id;
  const all = await idsOf(r.id);
  const fromP2 = all.filter((id) => ["p1", "p2", "p3", "p4"].includes(label(id)));
  eq(fromP2.length, 4);
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: Object.fromEntries(all.map((id) => [id, { a: "wrong" }])) });
  const code = (await call(A, "custom_test_share", { p_test_id: r.id, p_enable: true })).share_code;
  await own("update public.exams set is_published = false where id = $1", [P2]);
  try {
    const mark = seen.length;
    const start = await call(A, "custom_test_start", { p_test_id: r.id });
    eq([start.missing, start.sections[0].questions.length], [4, 8]);
    const s = await call(A, "custom_test_submit", { p_attempt_id: att });
    eq([s.result.wrong, s.result.unavailable], [8, 4]);
    const review = await call(A, "custom_test_result", { p_attempt_id: att });
    for (const id of fromP2) {
      const q = review.questions.find((x) => x.id === id);
      eq([q.available, q.question, q.correct_answer, q.answer?.c], [false, null, null, undefined], `${label(id)} in the review`);
    }
    const mistakes = await call(A, "custom_test_create_from_attempt", { p_attempt_id: att, p_which: "all", p_client_token: randomUUID() });
    okay(mistakes);
    eq((await idsOf(mistakes.id)).filter((id) => fromP2.includes(id)), [], "the mistakes test took a question that left the bank");
    const link = await call("anon", "custom_test_shared", { p_code: code });
    const json = JSON.stringify(seen.slice(mark).filter((x) => x.name !== "custom_test_result").map((x) => x.result));
    for (const id of fromP2) assert(!json.includes(id), `${label(id)} came back from a function`);
    for (const id of all) assert(!JSON.stringify(link).includes(id), "a question id on the share landing");
  } finally {
    await own("update public.exams set is_published = true where id = $1", [P2]);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] Other people's rows");

await test("ids of another student's test or sitting, mixed with one's own, reach only one's own", async () => {
  const aTest = await create(A, { start: true });
  const bTest = await create(B, { start: true });
  const aAtt = aTest.attempt.attempt.id;
  const bAtt = bTest.attempt.attempt.id;
  const before = await own("select id, name, updated_at from public.custom_tests where id = $1", [aTest.id]);
  refused(await call(B, "custom_test_start", { p_test_id: bTest.id, p_attempt_id: aAtt }), "not_found", "A's sitting on B's test");
  refused(await call(B, "custom_test_start", { p_test_id: aTest.id, p_attempt_id: bAtt }), "not_found", "B's sitting on A's test");
  refused(await call(B, "custom_test_start", { p_test_id: aTest.id }), "not_found");
  eq(await call(B, "custom_test_delete_many", { p_test_ids: [aTest.id, bTest.id, aTest.id] }), { ok: true, deleted: 1 }, "B's one, not A's");
  eq(await own("select id, name, updated_at from public.custom_tests where id = $1", [aTest.id]), before, "A's test changed");
  eq(await count("public.custom_test_attempts", "id = $1 and submitted_at is null", [aAtt]), 1, "A's sitting survived");
});

await test("share codes: one's own, a stopped one, one that never was, one in odd case or padding", async () => {
  const t = await create(A, { name: "Code test", name_auto: false });
  const code = (await call(A, "custom_test_share", { p_test_id: t.id, p_enable: true })).share_code;
  const tests = () => count("public.custom_tests");
  const n = await tests();
  eq(await call(A, "custom_test_accept", { p_code: code }), { ok: true, id: t.id }, "the owner gets their own test back");
  eq(await tests(), n, "accepting one's own made a copy");
  okay(await call(B, "custom_test_accept", { p_code: `  ${code.toUpperCase()} ` }), "case and padding do not matter");
  for (const never of ["2345678923", "zzzzzzzzzz", "abc", "abcdefghjkl", "abcdefgh1o", "'; select 1;--", "x".repeat(1024 * 1024), ""]) {
    refused(await call(B, "custom_test_accept", { p_code: never }), "not_found", JSON.stringify(never).slice(0, 30));
    eq((await call("anon", "custom_test_shared", { p_code: never })).alive, false);
  }
  await call(A, "custom_test_share", { p_test_id: t.id, p_enable: false });
  refused(await call(C, "custom_test_accept", { p_code: code }), "not_found", "a stopped code");
  refused(await call(B, "custom_test_accept", { p_code: code }), "not_found", "even for the one who took it");
  eq(await tests(), n + 1);
  refused(await call(B, "custom_test_share", { p_test_id: t.id, p_enable: false }), "not_found", "B cannot stop A's link");
});

await test("a friend's copy of a mistakes test carries none of the sharer's own test or sitting ids", async () => {
  const src = await create(A, { start: true });
  const att = src.attempt.attempt.id;
  okay(await call(A, "custom_test_submit", { p_attempt_id: att }));
  const mistakes = await call(A, "custom_test_create_from_attempt", { p_attempt_id: att, p_which: "all", p_client_token: randomUUID() });
  okay(mistakes);
  const asShared = await call(A, "custom_test_get", { p_test_id: mistakes.id });
  eq([asShared.recipe.from_test, asShared.recipe.from_attempt], [src.id, att], "the sharer's own recipe keeps where it came from");
  const code = (await call(A, "custom_test_share", { p_test_id: mistakes.id, p_enable: true })).share_code;
  const copy = await call(B, "custom_test_accept", { p_code: code });
  okay(copy);
  const seenByB = JSON.stringify([
    await call(B, "custom_test_get", { p_test_id: copy.id }),
    await call(B, "custom_test_list"),
    await as(B, async () => (await db.query("select * from public.custom_tests where id = $1", [copy.id])).rows),
  ]);
  assert(!seenByB.includes(att), "B can read A's sitting id");
  assert(!seenByB.includes(src.id), "B can read the id of A's test the mistakes came from");
  const row = (await own("select recipe, shared_from from public.custom_tests where id = $1", [copy.id]))[0];
  eq([row.shared_from, row.recipe.from_test, row.recipe.from_attempt], [mistakes.id, null, null], "the lineage is shared_from alone");
  eq(row.recipe.scope, asShared.recipe.scope, "the rest of the recipe is copied, so 'same recipe' still works for the friend");
});

await test("an account deleted while its token still works: signed out for every build and sitting, never a constraint name", async () => {
  const gone = await user("gone@example.in", "student");
  const t = await create(gone, { start: true });
  okay(t);
  const att = t.attempt.attempt.id;
  const q = t.attempt.sections[0].questions[0].id;
  const code = (await call(A, "custom_test_share", { p_test_id: (await create(A, {})).id, p_enable: true })).share_code;
  await own("delete from auth.users where id = $1", [gone.id]);
  const calls = {
    custom_test_tree: { p_scope: scope() },
    custom_test_questions: { p_scope: scope() },
    custom_test_create: { p_test: input() },
    custom_test_create_from_attempt: { p_attempt_id: att, p_client_token: randomUUID() },
    custom_test_list: {},
    custom_test_get: { p_test_id: t.id },
    custom_test_update: { p_test_id: t.id, p_patch: { name: "x" } },
    custom_test_delete: { p_test_id: t.id },
    custom_test_delete_many: { p_test_ids: [t.id] },
    custom_test_start: { p_test_id: t.id },
    custom_test_save: { p_attempt_id: att, p_patch: { [q]: { a: "1" } } },
    custom_test_next_section: { p_attempt_id: att, p_patch: {} },
    custom_test_check: { p_attempt_id: att, p_question_id: q, p_answer: "1" },
    custom_test_submit: { p_attempt_id: att },
    custom_test_result: { p_attempt_id: att },
    custom_test_share: { p_test_id: t.id, p_enable: true },
    custom_test_accept: { p_code: code },
  };
  const before = await snapshot();
  for (const [name, args] of Object.entries(calls)) {
    const e = await rejects(() => call(gone, name, args), /^Sign in to use custom tests\.$/, `${name} for a deleted account`);
    eq(e.code, "28000", `${name}: the code the client reads as "signed out"`);
  }
  eq(await snapshot(), before, "a deleted account's call wrote something");
});

await test("the sharer's name on a link: no bidi override, no invisible name; else the username, else 'A friend'", async () => {
  const sharer = await user("rtl@example.in", "student", "\u202Enimda Kumar");
  const t = await create(sharer, {});
  const code = (await call(sharer, "custom_test_share", { p_test_id: t.id, p_enable: true })).share_code;
  const shownAs = async () => (await call("anon", "custom_test_shared", { p_code: code })).shared_by;
  eq(await shownAs(), "nimda", "a right-to-left override would show the name reversed to whoever opens the link");
  await own("update public.profiles set full_name = $2, username = $3 where id = $1", [sharer.id, "\u200B\u2060 \uFEFF", "rtl\u202Euser"]);
  eq(await shownAs(), "rtluser", "an invisible full name falls back to the username, cleaned");
  await own("update public.profiles set username = $2 where id = $1", [sharer.id, "\u200B\u3164"]);
  eq(await shownAs(), "A friend");
  const copy = await call(B, "custom_test_accept", { p_code: code });
  eq((await own("select shared_by from public.custom_tests where id = $1", [copy.id]))[0].shared_by, "A friend", "the copy freezes the cleaned name");
});

await test("a creator account and a signed-out visitor: nothing but the two public reads, and no rows", async () => {
  const t = await create(A, { start: true });
  const att = t.attempt.attempt.id;
  const q = t.attempt.sections[0].questions[0].id;
  const calls = {
    custom_test_tree: { p_scope: scope() },
    custom_test_questions: { p_scope: scope(), p_ids: [q] },
    custom_test_create: { p_test: input() },
    custom_test_create_from_attempt: { p_attempt_id: att, p_client_token: randomUUID() },
    custom_test_list: {},
    custom_test_get: { p_test_id: t.id },
    custom_test_update: { p_test_id: t.id, p_patch: { name: "x" } },
    custom_test_delete: { p_test_id: t.id },
    custom_test_delete_many: { p_test_ids: [t.id] },
    custom_test_start: { p_test_id: t.id },
    custom_test_save: { p_attempt_id: att, p_patch: { [q]: { a: "1" } } },
    custom_test_next_section: { p_attempt_id: att, p_patch: {} },
    custom_test_check: { p_attempt_id: att, p_question_id: q, p_answer: "1" },
    custom_test_submit: { p_attempt_id: att },
    custom_test_result: { p_attempt_id: att },
    custom_test_share: { p_test_id: t.id, p_enable: true },
    custom_test_accept: { p_code: "abcdefghjk" },
  };
  const before = await snapshot();
  for (const [name, args] of Object.entries(calls)) {
    refused(await call(CREATOR, name, args), "not_student", `creator → ${name}`);
    refused(await call({ id: A.id, email: A.email, type: "Student" }, name, args), "not_student", `user_type "Student" → ${name}`);
    await rejects(() => call("anon", name, args), /permission denied for function/, `anon → ${name}`);
  }
  await rejects(() => call(CREATOR, "admin_custom_test_settings_set", { p_settings: { enabled: false } }), /^Access Denied/);
  await rejects(() => call(A, "admin_custom_test_stats"), /^Access Denied/);
  await rejects(() => call("anon", "admin_custom_test_settings_set", { p_settings: { enabled: false } }), /permission denied for function/);
  eq(await snapshot(), before, "a refused call changed something");
  for (const table of ["custom_tests", "custom_test_attempts", "custom_test_quota"]) {
    eq(await as(CREATOR, async () => (await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n), 0, `a creator reads ${table}`);
    await rejects(() => as("anon", () => db.query(`select 1 from public.${table}`)), /permission denied/, `anon reads ${table}`);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] Input of every wrong shape");

const MB = "x".repeat(1024 * 1024);
const deep = (n) => {
  let v = "1";
  for (let i = 0; i < n; i++) v = [v];
  return v;
};
const HUNDRED_K = (make) => Array.from({ length: 100000 }, (_, i) => make(i));
const WRONG = [
  null, "x", "", 7, -1, 2.5, 1e300, true, false, [], {}, [null], [{}], deep(300),
  { a: { b: { c: {} } } }, MB, "'; drop table public.custom_tests; --", `{${randomUUID()}}`, "  ",
];
const REASONS = new Set(["bad_request", "not_found", "too_few", "time_up", "submitted", "not_practice", "gone", "saved_limit", "daily_limit", "sharing_off"]);

/** A call that must come back as a value: ok, or a refusal the client knows. Never an error. */
async function survive(who, name, args, what) {
  let r;
  try {
    r = await call(who, name, args);
  } catch (e) {
    throw new Error(`${name} (${what}) raised: ${String(e?.message ?? e).slice(0, 200)}`);
  }
  assert(r && (r.ok === true || (r.ok === false && REASONS.has(r.reason))), `${name} (${what}) returned ${JSON.stringify(r)?.slice(0, 200)}`);
  return r;
}
const set = (obj, path, value) => {
  const copy = structuredClone(obj);
  let at = copy;
  for (const k of path.slice(0, -1)) at = at[k];
  at[path.at(-1)] = value;
  return copy;
};
const describe = (path, v) => `${path.join(".") || "(whole)"} = ${JSON.stringify(v)?.slice(0, 30)}`;

await test("scope: every key, and the scope itself, of every wrong shape — a refusal or an answer, never an error or a write", async () => {
  const before = await snapshot();
  const paths = [[], ["categories"], ["categories", 0], ["language"], ["nodes"], ["paper_types"], ["years"], ["papers"], ["answer_types"], ["history"]];
  for (const path of paths) {
    for (const v of WRONG) {
      const s = path.length === 0 ? v : set(scope({ nodes: [N.words], years: [2024], papers: [P1] }), path, v);
      await survive(E, "custom_test_tree", { p_scope: s }, describe(path, v));
      await survive(E, "custom_test_questions", { p_scope: s }, describe(path, v));
    }
  }
  for (const big of ["categories", "nodes", "papers", "years", "paper_types", "answer_types"]) {
    refused(await survive(E, "custom_test_tree", { p_scope: scope({ [big]: HUNDRED_K((i) => (big === "years" ? 2000 : randomUUID())) }) }, `${big} × 100,000`), "bad_request");
  }
  refused(await survive(E, "custom_test_questions", { p_scope: scope(), p_ids: HUNDRED_K(() => randomUUID()) }, "p_ids × 100,000"), "bad_request");
  refused(await survive(E, "custom_test_tree", { p_scope: scope({ categories: [MB] }) }, "a 1 MB category"), "bad_request");
  refused(await survive(E, "custom_test_tree", { p_scope: scope({ nodes: [`{${N.words}}`] }) }, "a braced node id"), "bad_request");
  okay(await survive(E, "custom_test_tree", { p_scope: scope({ nodes: [N.words.toUpperCase()] }) }, "an upper-case node id"));
  eq(await snapshot(), before, "reading the bank wrote something");
});

await test("create: every key at every level, of every wrong shape — a refusal writes nothing, an answer is a sane test", async () => {
  const paths = [
    [], ["name"], ["name_auto"], ["scope"], ["scope", "categories"], ["scope", "language"], ["scope", "nodes"], ["scope", "history"],
    ["mode"], ["timing"], ["timing", "kind"], ["timing", "seconds"], ["sections"], ["sections", 0], ["sections", 0, "name"],
    ["sections", 0, "nodes"], ["sections", 0, "count"], ["sections", 0, "seconds"], ["pinned"], ["removed"], ["prefer_not"],
    ["client_token"], ["allow_short"], ["start"], ["quick"], ["from_test"],
  ];
  let made = 0;
  for (const path of paths) {
    for (const v of WRONG) {
      const p = path.length === 0 ? v : set(input({ allow_short: true }), path, v);
      const before = await snapshot();
      const r = await survive(E, "custom_test_create", { p_test: p }, describe(path, v));
      if (r.ok === false) {
        eq(await snapshot(), before, `a refused create wrote something (${describe(path, v)})`);
        continue;
      }
      made++;
      const row = (await own("select name, mode, timing, recipe, sections, question_count from public.custom_tests where id = $1", [r.id]))[0];
      assert(row.name.length >= 1 && row.name.length <= 80 && ["exam", "practice"].includes(row.mode) && ["none", "total", "sections"].includes(row.timing), `an odd row from ${describe(path, v)}`);
      assert(row.question_count >= 1 && row.question_count <= 100, `${row.question_count} questions from ${describe(path, v)}`);
      assert(row.recipe.quick === null || (typeof row.recipe.quick === "string" && row.recipe.quick.length <= 60), `recipe.quick ${JSON.stringify(row.recipe.quick)?.slice(0, 40)}`);
      assert(row.recipe.from_test === null || /^[0-9a-f-]{36}$/.test(row.recipe.from_test), `recipe.from_test ${JSON.stringify(row.recipe.from_test)?.slice(0, 40)}`);
    }
  }
  assert(made > 0 && made < paths.length * WRONG.length, `${made} of the odd creates went through`);
  for (const [what, over] of [
    ["sections × 100,000", { sections: HUNDRED_K(() => ({ name: "x", nodes: null, count: 1, seconds: null })) }],
    ["pinned × 100,000", { pinned: HUNDRED_K(() => randomUUID()) }],
    ["removed × 100,000", { removed: HUNDRED_K(() => randomUUID()) }],
    ["section nodes × 100,000", { sections: [{ name: "x", nodes: HUNDRED_K(() => randomUUID()), count: 1, seconds: null }] }],
  ]) {
    refused(await survive(E, "custom_test_create", { p_test: input(over) }, what), "bad_request", what);
  }
});

await test("names: control and invisible characters out, nothing visible is no name, Devanagari joiners kept, 1 MB cut to 80", async () => {
  const nameOf = async (r) => (await own("select name from public.custom_tests where id = $1", [r.id]))[0].name;
  for (const blank of ["\u200B\u200B\u200B", "\u202E\u202D", "\uFEFF", "\u00AD\u2060", "\u3164\u3164", " \u200D ", "\u2028\u2029", "\u0085\u009F"]) {
    refused(await survive(E, "custom_test_create", { p_test: input({ name: blank }) }, JSON.stringify(blank)), "bad_request", `the name ${JSON.stringify(blank)} shows nothing`);
  }
  eq(await nameOf(await survive(E, "custom_test_create", { p_test: input({ name: "Maths\u202E txet", name_auto: false }) }, "bidi")), "Maths txet", "a bidi override would reverse the name on a friend's screen");
  eq(await nameOf(await survive(E, "custom_test_create", { p_test: input({ name: "Ma\u200Bths\u0007\u0085Test", name_auto: false }) }, "zero-width")), "Maths Test");
  eq(await nameOf(await survive(E, "custom_test_create", { p_test: input({ name: "क्\u200Dष परीक्षा", name_auto: false }) }, "Hindi")), "क्\u200Dष परीक्षा", "the joiner Devanagari spells with");
  eq(await nameOf(await survive(E, "custom_test_create", { p_test: input({ name: MB, name_auto: false }) }, "1 MB")), "x".repeat(80));
  const t = await survive(E, "custom_test_create", { p_test: input({ name: "Plain", name_auto: false }) }, "plain");
  refused(await survive(E, "custom_test_update", { p_test_id: t.id, p_patch: { name: "\u200B\u202E" } }, "an invisible rename"), "bad_request");
  eq(await nameOf(t), "Plain");
  const sections = (await own("select sections from public.custom_tests where id = (select id from public.custom_tests where user_id = $1 order by created_at desc limit 1)", [E.id]))[0].sections;
  assert(sections.every((s) => s.name.length >= 1), "a section name went blank");
  refused(await survive(E, "custom_test_create", { p_test: input({ sections: [{ name: "\u200B", nodes: null, count: 2, seconds: null }] }) }, "an invisible section name"), "bad_request");
});

await test("uuids: upper case is the same id, braces are no id", async () => {
  const token = randomUUID();
  const first = await survive(E, "custom_test_create", { p_test: input({ client_token: token.toUpperCase() }) }, "upper token");
  okay(first);
  eq((await survive(E, "custom_test_create", { p_test: input({ client_token: token }) }, "the same token, lower")).id, first.id, "a retry in another case made a second test");
  refused(await survive(E, "custom_test_create", { p_test: input({ client_token: `{${randomUUID()}}` }) }, "braced token"), "bad_request");
  const pinned = await survive(E, "custom_test_create", { p_test: input({ pinned: [Q.w1.toUpperCase(), `{${Q.w2}}`] }) }, "pins");
  const ids = await idsOf(pinned.id);
  assert(ids.includes(Q.w1) && !ids.includes(Q.w2.toUpperCase()), "an upper-case pin was lost");
});

await test("update, save, next section, submit and check: every wrong shape is dropped or refused, and what is stored stays well-formed", async () => {
  const t = await survive(E, "custom_test_create", { p_test: input({ name: "Patch target", name_auto: false, sections: [{ name: "One", nodes: null, count: 2, seconds: null }, { name: "Two", nodes: null, count: 2, seconds: null }] }) }, "target");
  for (const path of [[], ["name"], ["mode"], ["timing"], ["timing", "kind"], ["timing", "seconds"], ["timing", "section_seconds"]]) {
    for (const v of WRONG) {
      const p = path.length === 0 ? v : set({ name: "Renamed", mode: "practice", timing: { kind: "sections", seconds: 600, section_seconds: [300, 300] } }, path, v);
      const before = await snapshot();
      const r = await survive(E, "custom_test_update", { p_test_id: t.id, p_patch: p }, describe(path, v));
      if (r.ok === false) eq(await snapshot(), before, `a refused update wrote (${describe(path, v)})`);
    }
  }
  refused(await survive(E, "custom_test_update", { p_test_id: t.id, p_patch: { timing: { kind: "sections", section_seconds: HUNDRED_K(() => 60) } } }, "100,000 clocks"), "bad_request");
  await survive(E, "custom_test_update", { p_test_id: t.id, p_patch: { mode: "exam", timing: { kind: "sections", section_seconds: [3000, 3000] } } }, "reset");

  const start = await survive(E, "custom_test_start", { p_test_id: t.id }, "start");
  const att = start.attempt.id;
  const q = start.sections[0].questions[0].id;
  const entries = (v) => [v, { [q]: v }, { [q]: { a: v } }, { [q]: { a: "1", t: v } }, { [q]: { a: "1", m: v, v } }, { [String(v).slice(0, 60)]: { a: "1" } }];
  for (const v of WRONG) {
    for (const p of entries(v)) {
      await survive(E, "custom_test_save", { p_attempt_id: att, p_patch: p }, `save ${JSON.stringify(p)?.slice(0, 40)}`);
      await survive(E, "custom_test_next_section", { p_attempt_id: att, p_patch: p }, `next ${JSON.stringify(p)?.slice(0, 40)}`);
      await own("update public.custom_test_attempts set section_index = 0, section_started_at = now(), late_until = null where id = $1", [att]);
    }
  }
  await survive(E, "custom_test_save", { p_attempt_id: att, p_patch: Object.fromEntries(HUNDRED_K((i) => [`k${i}`, { a: "1" }])) }, "100,000 keys");
  await survive(E, "custom_test_save", { p_attempt_id: att, p_patch: { [q]: { a: HUNDRED_K(() => "1") } } }, "an answer of 100,000 parts");
  for (const v of WRONG) {
    const sitting = await survive(E, "custom_test_start", { p_test_id: t.id }, "a sitting to submit");
    okay(await survive(E, "custom_test_submit", { p_attempt_id: sitting.attempt.id, p_patch: v }, `submit ${JSON.stringify(v)?.slice(0, 30)}`));
  }
  const stored = await own("select answers from public.custom_test_attempts where user_id = $1", [E.id]);
  const bad = [];
  for (const { answers } of stored) {
    for (const [id, e] of Object.entries(answers)) {
      if (!/^[0-9a-f-]{36}$/.test(id)) bad.push(`key ${id.slice(0, 20)}`);
      for (const [k, val] of Object.entries(e)) {
        if (k === "a" && !(val === null || typeof val === "string" || typeof val === "number" || (Array.isArray(val) && val.every((x) => typeof x === "string" || typeof x === "number")))) bad.push(`a ${JSON.stringify(val).slice(0, 20)}`);
        if (k === "a" && JSON.stringify(val).length > 2002) bad.push("a over 2,000");
        if (k === "t" && !(Number.isInteger(val) && val >= 0 && val <= 86400)) bad.push(`t ${val}`);
        if ((k === "m" || k === "v" || k === "x") && typeof val !== "boolean") bad.push(`${k} ${val}`);
        if (k === "k" && !(val === null || typeof val === "boolean")) bad.push(`k ${val}`);
        if (!["a", "t", "m", "v", "k", "x"].includes(k)) bad.push(`field ${k}`);
      }
    }
  }
  assert(bad.length === 0, [...new Set(bad)].join(", "));
  // Practice check with every wrong answer: refused or graded, never an error; refused stores nothing.
  const pr = await survive(E, "custom_test_create", { p_test: input({ mode: "practice", start: true, scope: scope({ nodes: [N.words] }), sections: [{ name: "W", nodes: null, count: 8, seconds: null }] }) }, "practice");
  const patt = pr.attempt.attempt.id;
  const pq = pr.attempt.sections[0].questions.map((x) => x.id);
  let i = 0;
  for (const v of [...WRONG, HUNDRED_K(() => "1"), [MB]]) {
    const qid = pq[i % pq.length];
    const before = await ownValue("select answers -> $2 from public.custom_test_attempts where id = $1", [patt, qid]);
    const r = await survive(E, "custom_test_check", { p_attempt_id: patt, p_question_id: qid, p_answer: v }, `check ${JSON.stringify(v)?.slice(0, 30)}`);
    if (r.ok === false) eq(await ownValue("select answers -> $2 from public.custom_test_attempts where id = $1", [patt, qid]), before, "a refused check stored");
    else i++;
  }
  await survive(E, "custom_test_check", { p_attempt_id: patt, p_question_id: pq[7], p_answer: "1", p_seconds: -2147483648 }, "negative seconds");
  await survive(E, "custom_test_check", { p_attempt_id: patt, p_question_id: pq[6], p_answer: "1", p_seconds: 2147483647 }, "huge seconds");
});

await test("text arguments: 1 MB and SQL-looking values for share codes, mistakes options and the delete list", async () => {
  const t = await survive(E, "custom_test_create", { p_test: input({ start: true }) }, "a sitting");
  await survive(E, "custom_test_submit", { p_attempt_id: t.attempt.attempt.id }, "graded");
  for (const v of [MB, "'; drop table public.custom_tests; --", "", "WRONG", "\u0000".slice(1)]) {
    await survive(E, "custom_test_create_from_attempt", { p_attempt_id: t.attempt.attempt.id, p_which: v, p_client_token: randomUUID() }, "p_which");
    await survive(E, "custom_test_create_from_attempt", { p_attempt_id: t.attempt.attempt.id, p_mode: v, p_client_token: randomUUID() }, "p_mode");
    await survive(E, "custom_test_shared", { p_code: v }, "p_code");
    await survive(E, "custom_test_accept", { p_code: v }, "p_code");
  }
  const named = await survive(E, "custom_test_create_from_attempt", { p_attempt_id: t.attempt.attempt.id, p_which: "all", p_name: MB, p_client_token: randomUUID() }, "a 1 MB name");
  eq((await own("select char_length(name) as n from public.custom_tests where id = $1", [named.id]))[0].n, 80);
  const blank = await survive(E, "custom_test_create_from_attempt", { p_attempt_id: t.attempt.attempt.id, p_which: "all", p_name: "\u200B\u202E", p_client_token: randomUUID() }, "an invisible name");
  const blankName = (await own("select name from public.custom_tests where id = $1", [blank.id]))[0].name;
  assert(!/[\u200B\u202E]/.test(blankName) && blankName.trim().length > 0, `an invisible mistakes name: ${JSON.stringify(blankName)}`);
  refused(await survive(E, "custom_test_delete_many", { p_test_ids: HUNDRED_K(() => randomUUID()) }, "100,000 ids"), "bad_request");
});

await test("no call in this file raised anything but the three errors that are meant to be errors", async () => {
  const meant = /^(Sign in to use custom tests\.|permission denied for function|Access Denied|cannot insert multiple commands)/;
  const raised = seen.filter((s) => s.error && !meant.test(s.error)).map((s) => `${s.name}: ${s.error.slice(0, 120)}`);
  assert(raised.length === 0, [...new Set(raised)].join("\n       "));
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[7] Dynamic SQL");

await test("nothing a caller sends reaches statement text: the bank, called with quotes, semicolons and comments", async () => {
  const exams = await count("public.exams");
  for (const [lang, cats] of [
    ["en' OR '1'='1", null],
    ["en; drop table public.exams; --", null],
    ["en", ["sscmts') OR ('1'='1", "x'; drop table public.exams; --", "sscmts\"; select 1; --", "/* */ sscmts"]],
    ["en$q$ union select 1 $q$", ["$q$", "$1"]],
  ]) {
    const n = await ownValue("select count(*)::int from public.custom_test__bank($1, $2::text[], null)", [lang, cats === null ? null : pgArray(cats)]);
    eq(n, 0, `the bank read ${JSON.stringify([lang, cats])} as SQL`);
  }
  eq(await ownValue("select count(*)::int from public.custom_test__bank('en', array['sscmts'], null)"), 25, "and the honest call still answers");
  for (const s of [
    scope({ language: "en' OR '1'='1" }),
    scope({ categories: ["sscmts'); drop table public.exams; --"] }),
    scope({ categories: ["SSC MTS"], nodes: [`${N.words}'); drop table x; --`] }),
    scope({ history: "any' OR 1=1 --" }),
    scope({ paper_types: ["pyq') OR ('1'='1"] }),
  ]) {
    const r = await survive(E, "custom_test_tree", { p_scope: s }, JSON.stringify(s).slice(0, 60));
    assert(r.ok === false || r.total <= 25, `${JSON.stringify(s).slice(0, 60)} widened the bank`);
  }
  eq(await count("public.exams"), exams);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[8] The clock and the locks");

await test("a patch that sets k, x or c is stripped to a, t, m, v; a key typed into c is not believed", async () => {
  const r = await create(C, { mode: "practice", start: true, scope: scope({ nodes: [N.words] }), sections: [{ name: "W", nodes: null, count: 3, seconds: null }] });
  const att = r.attempt.attempt.id;
  const [q1, q2] = r.attempt.sections[0].questions.map((q) => q.id);
  await call(C, "custom_test_save", { p_attempt_id: att, p_patch: { [q1]: { a: "nope", k: true, x: true, c: "nope" }, [q2]: { c: `${KEY}-${label(q2)}` } } });
  eq(await ownValue("select answers from public.custom_test_attempts where id = $1", [att]), { [q1]: { a: "nope" } });
  const resumed = await call(C, "custom_test_start", { p_test_id: r.id });
  eq([resumed.answers[q1], resumed.answers[q2]], [{ a: "nope" }, undefined], "a browser's c or x came back");
  const checked = await call(C, "custom_test_check", { p_attempt_id: att, p_question_id: q1, p_answer: "nope" });
  eq(checked.correct, false, "a sent verdict was believed by the check");
  const s = await call(C, "custom_test_submit", { p_attempt_id: att, p_patch: { [q2]: { a: "nope", k: true, x: true } } });
  eq([s.result.correct, s.result.wrong], [0, 2]);
});

await test("a submit after the clock and its grace: the late patch is not graded", async () => {
  const r = await create(C, { start: true, timing: { kind: "total", seconds: 60 }, scope: scope({ nodes: [N.words] }), sections: [{ name: "W", nodes: null, count: 2, seconds: null }] });
  const att = r.attempt.attempt.id;
  const [q1, q2] = r.attempt.sections[0].questions.map((q) => q.id);
  await call(C, "custom_test_save", { p_attempt_id: att, p_patch: { [q1]: { a: `${KEY}-${label(q1)}` } } });
  await shift(att, 76);
  const s = await call(C, "custom_test_submit", { p_attempt_id: att, p_patch: { [q2]: { a: `${KEY}-${label(q2)}` } } });
  eq([s.result.correct, s.result.skipped], [1, 1], "the late answer counted");
  eq((await own("select filed_by from public.custom_test_attempts where id = $1", [att]))[0].filed_by, "clock");
  refused(await call(C, "custom_test_save", { p_attempt_id: att, p_patch: { [q2]: { a: "1" } } }), "time_up");
});

await test("a section left behind takes no save, no submit patch and no next_section patch", async () => {
  const r = await create(C, {
    start: true,
    timing: { kind: "sections" },
    scope: scope({ nodes: [N.words, N.series] }),
    sections: [{ name: "W", nodes: [N.words], count: 2, seconds: 600 }, { name: "S", nodes: [N.series], count: 2, seconds: 600 }],
  });
  const att = r.attempt.attempt.id;
  const [s0, s1] = r.attempt.sections.map((s) => s.questions.map((q) => q.id));
  okay(await call(C, "custom_test_next_section", { p_attempt_id: att, p_patch: {} }));
  await call(C, "custom_test_save", { p_attempt_id: att, p_patch: { [s0[0]]: { a: "1" } } });
  // Read as a retry of the call that left section 0: it saves what it still may
  // (nothing there) and moves nowhere.
  eq((await call(C, "custom_test_next_section", { p_attempt_id: att, p_patch: { [s0[1]]: { a: "1" } } })).section_index, 1);
  await call(C, "custom_test_submit", { p_attempt_id: att, p_patch: { [s0[0]]: { a: "1" }, [s1[0]]: { a: "1" } } });
  eq(sorted(Object.keys(await ownValue("select answers from public.custom_test_attempts where id = $1", [att])).filter((id) => id !== s1[0])), [], "an answer reached a locked section");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[9] The limits");

const G = await user("gita@example.in", "student");
const K = await user("kiran@example.in", "student");

await test("the daily quota: create and mistakes count, accept does not, deleting gives nothing back, a retry is free", async () => {
  const shared = await create(A, { name: "For the quota", name_auto: false });
  const code = (await call(A, "custom_test_share", { p_test_id: shared.id, p_enable: true })).share_code;
  await setLimits({ max_tests_per_day: 3 });
  try {
    const one = await create(G, { start: true });
    okay(one);
    await call(G, "custom_test_submit", { p_attempt_id: one.attempt.attempt.id });
    okay(await create(G, {}));
    const token = randomUUID();
    const mistakes = await call(G, "custom_test_create_from_attempt", { p_attempt_id: one.attempt.attempt.id, p_which: "all", p_client_token: token });
    okay(mistakes, "the third build of the day");
    refused(await create(G, {}), "daily_limit");
    refused(await call(G, "custom_test_create_from_attempt", { p_attempt_id: one.attempt.attempt.id, p_which: "all", p_client_token: randomUUID() }), "daily_limit");
    eq(await call(G, "custom_test_create_from_attempt", { p_attempt_id: one.attempt.attempt.id, p_which: "all", p_client_token: token }), mistakes, "a retried mistakes build is not a new one");
    okay(await call(G, "custom_test_accept", { p_code: code }), "a shared test is not a build");
    eq(await call(G, "custom_test_delete_many", { p_test_ids: [mistakes.id, one.id] }), { ok: true, deleted: 2 });
    refused(await create(G, {}), "daily_limit", "deleting does not hand the quota back");
    eq((await call(G, "custom_test_list")).today, { created: 3, left: 0 });
  } finally {
    await setLimits({ max_tests_per_day: 200 });
  }
});

await test("the saved cap: a mistakes test is never offered the test it is built from, so deleting what is offered lets the retry through", async () => {
  // A keeps far more than five tests: its link is made before the cap drops.
  const link = (await call(A, "custom_test_share", { p_test_id: (await create(A, {})).id, p_enable: true })).share_code;
  await setLimits({ max_saved: 5 });
  try {
    const source = await create(K, { start: true, sections: [{ name: "All", nodes: null, count: 4, seconds: null }] });
    await call(K, "custom_test_save", { p_attempt_id: source.attempt.attempt.id, p_patch: Object.fromEntries(source.attempt.sections[0].questions.map((q) => [q.id, { a: "zz" }])) });
    await call(K, "custom_test_submit", { p_attempt_id: source.attempt.attempt.id });
    for (let i = 0; i < 4; i++) okay(await create(K, {}));
    const token = randomUUID();
    const r = await call(K, "custom_test_create_from_attempt", { p_attempt_id: source.attempt.attempt.id, p_which: "wrong", p_client_token: token });
    refused(r, "saved_limit");
    const offered = r.candidates.map((c) => c.id);
    assert(!offered.includes(source.id), "the test the mistakes come from was offered for deletion");
    eq(offered.length, 4);
    eq(await call(K, "custom_test_delete_many", { p_test_ids: offered }), { ok: true, deleted: 4 });
    const retry = await call(K, "custom_test_create_from_attempt", { p_attempt_id: source.attempt.attempt.id, p_which: "wrong", p_client_token: token });
    okay(retry, "the retry after deleting what was offered");
    eq((await idsOf(retry.id)).length, 4);
    // A plain build at the cap still offers the auto-named, taken test: only
    // the mistakes build keeps its own source off the list.
    for (let i = 0; i < 3; i++) okay(await create(K, {}));
    const plain = await create(K, {});
    refused(plain, "saved_limit");
    assert(plain.candidates.some((c) => c.id === source.id), "a plain build lost a candidate it should offer");
    refused(await call(K, "custom_test_accept", { p_code: link }), "saved_limit", "accepting counts against the cap");
  } finally {
    await setLimits({ max_saved: 500 });
  }
});

await test("pins, sections and minutes past the admin's limits are refused and write nothing", async () => {
  await setLimits({ max_questions: 5, max_minutes: 5 });
  try {
    const before = await snapshot();
    const words = [Q.w1, Q.w2, Q.w3, Q.w4, Q.w5, Q.w6];
    refused(await create(K, { pinned: words, sections: [{ name: "All", nodes: null, count: 1, seconds: null }] }), "bad_request", "six pins over a limit of five");
    refused(await create(K, {
      pinned: words.slice(0, 5),
      scope: scope({ nodes: [N.words, N.series] }),
      sections: [{ name: "S", nodes: [N.series], count: 4, seconds: null }, { name: "W", nodes: [N.words], count: 1, seconds: null }],
    }), "bad_request", "pins that grow a section past the limit");
    refused(await create(K, { sections: [{ name: "All", nodes: null, count: 6, seconds: null }] }), "bad_request");
    refused(await create(K, { timing: { kind: "total", seconds: 301 } }), "bad_request");
    refused(await create(K, { timing: { kind: "sections" }, sections: [{ name: "a", nodes: null, count: 2, seconds: 200 }, { name: "b", nodes: null, count: 2, seconds: 200 }] }), "bad_request");
    refused(await create(K, { sections: Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, nodes: null, count: 1, seconds: null })) }), "bad_request");
    eq(await snapshot(), before);
  } finally {
    await setLimits({ max_questions: 100, max_minutes: 300 });
  }
});

await test("a hand-broken settings row of any shape reads as the defaults: no error, no hole", async () => {
  const before = await ownValue("select value from public.app_settings where key = 'custom_tests'");
  const DEFAULTS = { max_questions: 100, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 };
  try {
    for (const value of ["[]", '"off"', "null", "7", "{}", '{"enabled": 1, "sharing": "no", "max_questions": "100", "max_minutes": 1e3, "max_tests_per_day": -1, "max_saved": 5.5}', '{"max_questions": {"$gt": 0}, "max_saved": [500]}']) {
      await own("update public.app_settings set value = $1::jsonb where key = 'custom_tests'", [value]);
      const bank = await survive(K, "custom_test_bank", {}, value);
      eq([bank.enabled, bank.sharing, bank.limits], [true, true, DEFAULTS], value);
      okay(await survive(K, "custom_test_list", {}, value));
      okay(await survive(E, "custom_test_tree", { p_scope: scope() }, value));
    }
    await own("delete from public.app_settings where key = 'custom_tests'");
    eq((await survive("anon", "custom_test_bank", {}, "no row")).limits, DEFAULTS, "no row at all");
  } finally {
    await own("insert into public.app_settings (key, value) values ('custom_tests', $1::jsonb) on conflict (key) do update set value = excluded.value", [JSON.stringify(before)]);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[10] The paste over an older paste");

await test("pasted over a database that holds the older signatures (two helpers, one RPC) and a stray function: no overload survives, the stray is refused", async () => {
  const data = await snapshot();
  // What an earlier paste of this file left behind: the limit helpers with
  // their first signatures.
  await h.asOwner(() =>
    h.exec(`
      CREATE OR REPLACE FUNCTION public.custom_test__candidates(p_user uuid) RETURNS jsonb
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $f$ SELECT '"stale"'::jsonb $f$;
      CREATE OR REPLACE FUNCTION public.custom_test__limit(p_user uuid, p_set jsonb, p_daily boolean) RETURNS jsonb
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $f$ SELECT '"stale"'::jsonb $f$;
      CREATE OR REPLACE FUNCTION public.custom_test_next_section(p_attempt_id uuid, p_patch jsonb) RETURNS jsonb
        LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $f$ SELECT '"stale"'::jsonb $f$;
    `)
  );
  await h.applyMigration(MIGRATION);
  // The RPC that grew an optional argument: one definition, still callable
  // the old way (PostgREST would refuse two that both take these names).
  const nextDefs = await own("select pg_get_function_identity_arguments(p.oid) as args from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'custom_test_next_section'");
  eq(nextDefs.map((d) => d.args), ["p_attempt_id uuid, p_patch jsonb, p_from_index integer"], "custom_test_next_section after the paste");
  for (const name of ["custom_test__candidates", "custom_test__limit", "custom_test_next_section"]) {
    const defs = await own("select pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1", [name]);
    eq(defs.length, 1, `${name}: definitions after the paste`);
    assert(!defs[0].def.includes("stale"), `${name} is still the stale one`);
  }
  eq(await snapshot(), data, "the paste changed a test, a sitting or the quota");
  // A function named like this file's but not locked down by it would keep
  // Supabase's default grant to anon: the paste must refuse to finish.
  await h.asOwner(() => h.exec("CREATE FUNCTION public.custom_test__stray() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$;"));
  try {
    await rejects(() => h.applyMigration(MIGRATION), /custom_test__stray/, "a stray custom_test function");
  } finally {
    await h.asOwner(() => h.exec("DROP FUNCTION public.custom_test__stray();"));
  }
  await h.applyMigration(MIGRATION);
});

// ─── Results ────────────────────────────────────────────────────────────────
await h.close();
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
