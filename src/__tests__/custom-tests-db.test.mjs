/**
 * CUSTOM TESTS — THE SQL IS EXECUTED HERE, NOT READ
 *
 * Run with: node src/__tests__/custom-tests-db.test.mjs
 *
 * Boots a real Postgres (PGlite, WebAssembly) with Supabase's roles and default
 * privileges (helpers/pgliteHarness.mjs), applies the real predecessors
 *
 *     20260727000000_exam_categories.sql        the category table
 *     20261129000000_question_topics.sql        syllabus_nodes, parsed_questions.topic_id
 *     20261202000000_exam_groups.sql            exam groups, exam_group_key, the admin gate
 *     20260918000000_app_settings_paper_year_max.sql   app_settings
 *
 * plus, lifted verbatim out of their own migrations, the graders the file calls
 * (mock_answer_norm from 20260839000000, grade_mock_answer from 20260828000000,
 * mock_has_answer from 20260843000000), revoked from every browser role exactly
 * as 20260850000000 does — so every grade below is made by the definer, as the
 * owner, the way production will make it. attempts and responses are created
 * here with the columns this file reads, because the harness's base schema has
 * neither. Then it applies supabase/migrations/20261204000000_custom_tests.sql,
 * seeds a small bank, and USES every function as a student, a second student,
 * a creator, a visitor and the admin.
 *
 * WHAT IT PINS
 *   [1]  the paste: applies, reports itself, installs exactly the grants it says
 *   [2]  the bank and the tree: counts, groups, pace, facets, history, languages
 *   [3]  the question list: paging, the stable order, p_ids and gone, the cap
 *   [4]  the draw: pins, removals, no repeat, no duplicate content, topics
 *        balanced, prefer_not, short and too_few, the retried token, the limits
 *        and their candidates, the name suffix
 *   [5]  taking: start / resume / expired, save, sectional fast-forward,
 *        next_section, practice check, submit, result, unpublish, renames
 *   [6]  saved tests: list, get, update, delete, mistakes
 *   [7]  sharing: share, the link, accept, stop
 *   [8]  admin: the settings setter, the gate, the switch, stats
 *   [9]  the eight things that must never happen (contract section 5)
 *   [10] the whole file pasted a second time, with data in it: no error, no change
 *
 * WHAT IT CANNOT PIN
 * PGlite is PostgreSQL 19 and production is 17; custom-tests-sql.test.mjs refuses
 * newer syntax by name. It is one connection, so two tabs racing the same create
 * are not raced here (the advisory lock is what serialises them).
 *
 * PGlite is optional (it is not in package.json). Without it this file prints
 * one SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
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

// Async on purpose, and every call site awaits it: a runner that only calls
// fn() counts every rejected promise as a pass.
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

// jsonb stores object keys in its own order, so objects are compared with their
// keys sorted; arrays keep their order.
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

/** fn must reject with a message matching `pattern`; resolves to the error. */
async function rejects(fn, pattern, message) {
  let value;
  try {
    value = await fn();
  } catch (e) {
    if (!pattern.test(String(e?.message ?? e))) {
      throw new Error(`${message || "wrong error"} — got: ${e?.message ?? e}`);
    }
    return e;
  }
  throw new Error(`${message || "expected an error"} — but it succeeded with ${JSON.stringify(value)}`);
}

const sorted = (list) => [...list].sort();
const refused = (r, reason, message) =>
  assert(r && r.ok === false && r.reason === reason, `${message || "expected a refusal"}: want ${reason}, got ${JSON.stringify(r)}`);
const okay = (r, message) => assert(r && r.ok === true, `${message || "expected ok"}: got ${JSON.stringify(r)}`);

console.log("\nCUSTOM TESTS — THE SQL, EXECUTED\n");

const bootStarted = Date.now();
// Exits 0 with the SKIP line when PGlite is missing.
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
      language text NOT NULL DEFAULT 'en',
      started_at timestamptz NOT NULL DEFAULT now(),
      submitted_at timestamptz,
      score integer,
      total_questions integer,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.responses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id uuid NOT NULL REFERENCES public.attempts(id) ON DELETE CASCADE,
      question_id uuid NOT NULL REFERENCES public.parsed_questions(id) ON DELETE CASCADE,
      selected_answer jsonb,
      is_correct boolean,
      is_marked_for_review boolean DEFAULT false,
      time_spent_seconds integer,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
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

let firstPaste;
try {
  firstPaste = await h.applyMigration(MIGRATION);
} catch (e) {
  // The closing self-check raises on a broken grant, guard or table; nothing
  // below means anything without the file in.
  console.log(`  ❌ ${MIGRATION} does not apply: ${String(e?.message ?? e).slice(0, 300)}`);
  await h.close();
  process.exit(1);
}
console.log(`  (PGlite booted, predecessors and ${MIGRATION} applied: ${Date.now() - bootStarted} ms)`);

// ─── shorthands ──────────────────────────────────────────────────────────────
const own = (sql, params) => h.asOwner(() => h.query(sql, params));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));
const count = (table, where = "true", params = []) => ownValue(`select count(*)::int from ${table} where ${where}`, params);

// The harness signs users in without user_metadata, and the student check
// reads user_metadata.user_type, so this file switches roles itself. The
// signature is read as the owner BEFORE the switch: a lookup inside it would
// reset the role.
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

/** Run fn as `who`: null = the owner, "anon", or { id, email, type } (type = user_metadata.user_type). */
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

/** Every value a function handed back, for the "must never happen" sweeps in [9]. */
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
  const result = await as(who, async () => (await db.query(`select public.${name}(${list.join(", ")}) as result`, params)).rows[0].result);
  seen.push({ name, args, result });
  return result;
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

// ─── accounts ────────────────────────────────────────────────────────────────
async function user(email, type, fullName = null) {
  const id = await h.createUser({ email });
  if (fullName) await own("update public.profiles set full_name = $2 where id = $1", [id, fullName]);
  return { id, email, type };
}
const A = await user("rahul@example.in", "student", "Rahul Kumar");
const B = await user("priya@example.in", "student");
const C = await user("chetan@example.in", "student");
const D = await user("deepa@example.in", "student");
const CREATOR = await user("creator@example.in", "creator");
const ADMIN = { id: h.adminId, email: h.adminEmail, type: null };
const bUsername = await ownValue("select username from public.profiles where id = $1", [B.id]);

// ─── the bank ────────────────────────────────────────────────────────────────
const HINT = "HINT-SENTINEL-7f3a";
for (const name of ["SSC MTS", "SSC CGL", "SSC Steno", "SBI PO"]) {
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
N.coding = await nodeIn(N.verbal, "Coding Decoding", "pending");
N.nonverbal = await nodeIn(N.rea, "Non Verbal");
N.mirror = await nodeIn(N.nonverbal, "Mirror Images");
N.maths = await nodeIn(N.mts, "Maths");
N.arith = await nodeIn(N.maths, "Arithmetic");
N.percent = await nodeIn(N.arith, "Percentage");
N.ga = await nodeIn(N.mts, "General Awareness", "pending");
N.history = await nodeIn(N.ga, "History");
N.medieval = await nodeIn(N.history, "Medieval");
N.junkSubject = await nodeIn(N.mts, "Unclassified");
N.junkChapter = await nodeIn(N.junkSubject, "Unclassified");
N.junk = await nodeIn(N.junkChapter, "Not a Real Question");
N.cgl = await nodeIn(null, "SSC CGL");
N.cglRea = await nodeIn(N.cgl, "Reasoning");
N.cglVerbal = await nodeIn(N.cglRea, "Verbal Reasoning");
N.cglAnalogy = await nodeIn(N.cglVerbal, "Analogy");
N.steno = await nodeIn(null, "SSC Steno");
N.english = await nodeIn(N.steno, "English");
N.grammar = await nodeIn(N.english, "Grammar");
N.tenses = await nodeIn(N.grammar, "Tenses");
N.sbi = await nodeIn(null, "SBI PO");
N.quant = await nodeIn(N.sbi, "Quantitative Aptitude");
N.sbiArith = await nodeIn(N.quant, "Arithmetic");
N.sbiPercent = await nodeIn(N.sbiArith, "Percentage");

const paper = ({ name, category, type = "pyq", year = null, published = true, langs = ["en"], totalMinutes = null }) =>
  ownValue(
    `insert into public.exams (user_id, name, exam_category, paper_type, paper_year, is_published,
                               primary_language, supported_languages, published_languages, total_time_minutes)
     values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $8::text[], $9) returning id`,
    [CREATOR.id, name, category, type, year, published, langs[0], pgArray(langs), totalMinutes]
  );
const section = (examId, name, { lang = "en", minutes = 30, order = 0 } = {}) =>
  ownValue(
    "insert into public.sections (exam_id, name, time_minutes, sort_order, language) values ($1, $2, $3, $4, $5) returning id",
    [examId, name, minutes, order, lang]
  );
let qNo = 0;
const Q = {};
async function question(label, sectionId, { text, options = ["Alpha", "Bravo", "Charlie", "Delta"], type = "single", key = "1", topic = null, excluded = false, image = null, group = null } = {}) {
  qNo++;
  Q[label] = await ownValue(
    `insert into public.parsed_questions
       (section_id, q_no, final_order, text, options, answer_type, correct_answer, answer_hint, topic_id, is_excluded, image_url, question_group_id)
     values ($1, $2, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $8, $9, $10, $11) returning id`,
    [sectionId, qNo, text ?? `<p>Question ${label}?</p>`, options === null ? null : JSON.stringify(options), type,
      key === null ? null : JSON.stringify(key), HINT, topic, excluded, image, group]
  );
  return Q[label];
}

// P1: SSC MTS 2024, English and Hindi, a 63-minute whole-paper clock.
const P1 = await paper({ name: "MTS 2024 Shift 1", category: "SSC MTS", year: 2024, langs: ["en", "hi"], totalMinutes: 63 });
const S1R = await section(P1, "Reasoning", { order: 0 });
const S1M = await section(P1, "Maths", { order: 1 });
const S1H = await section(P1, "Reasoning", { lang: "hi", order: 0 });
for (let i = 1; i <= 4; i++) await question(`r${i}`, S1R, { topic: N.analogy, group: `g${i}` });
for (let i = 5; i <= 8; i++) await question(`r${i}`, S1R, { topic: N.series });
for (let i = 9; i <= 12; i++) await question(`r${i}`, S1R, { topic: N.mirror });
await question("rCoding", S1R, { topic: N.coding });
await question("rUntagged", S1R);
await question("rExcluded", S1R, { topic: N.analogy, excluded: true });
await question("rKeyless", S1R, { topic: N.analogy, key: null });
await question("rEssay", S1R, { topic: N.analogy, options: null, type: "essay", key: "anything" });
await question("rJunk", S1R, { topic: N.junk });
await question("rBlank", S1R, { topic: N.analogy, text: "  " });
for (let i = 1; i <= 4; i++) await question(`m${i}`, S1M, { topic: N.percent });
await question("mNum", S1M, { topic: N.percent, options: [], type: "numeric", key: "42" });
await question("mMulti", S1M, { topic: N.percent, type: "multi", key: ["0", "2"] });
await question("mGA", S1M, { topic: N.medieval });
await question("h1", S1H, { topic: N.analogy, group: "g1" });
await question("h2", S1H, { topic: N.analogy, group: "g2" });
// P2: a creator's mock, no year; d1 is r1 again (same text and options).
const P2 = await paper({ name: "MTS Mock 1", category: "SSC MTS", type: "mock" });
const S2 = await section(P2, "Mixed", { minutes: 9 });
await question("d1", S2, { topic: N.analogy, text: "<p>Question r1?</p>" });
await question("p2a", S2, { topic: N.series });
await question("p2b", S2);
// P3: SSC CGL, the same group.
const P3 = await paper({ name: "CGL 2023", category: "SSC CGL", year: 2023 });
const S3 = await section(P3, "Reasoning", { minutes: 3 });
await question("c1", S3, { topic: N.cglAnalogy });
await question("c2", S3, { topic: N.cglAnalogy });
await question("c3", S3);
// P4: SBI PO, another group.
const P4 = await paper({ name: "SBI PO 2022", category: "SBI PO", year: 2022 });
await question("s1", await section(P4, "Quant"), { topic: N.sbiPercent });
// P5: a draft.
const P5 = await paper({ name: "MTS Draft", category: "SSC MTS", published: false });
await question("u1", await section(P5, "Reasoning"), { topic: N.analogy });
// Steno: e3 sits in a second paper that is unpublished halfway through [5].
const P6 = await paper({ name: "Steno 2024", category: "SSC Steno", year: 2024 });
const S6 = await section(P6, "English");
await question("e1", S6, { topic: N.tenses });
await question("e2", S6, { topic: N.tenses });
const P7 = await paper({ name: "Steno 2023", category: "SSC Steno", year: 2023 });
await question("e3", await section(P7, "English"), { topic: N.tenses });

const NEVER = ["rExcluded", "rKeyless", "rEssay", "rJunk", "rBlank", "u1"];

// A's past mock sitting on P1: r1 right, r2 wrong, r3 cleared ("" is no answer).
const mockAttempt = await ownValue(
  "insert into public.attempts (user_id, section_id, submitted_at) values ($1, $2, now() - interval '1 day') returning id",
  [A.id, S1R]
);
await own(
  `insert into public.responses (attempt_id, question_id, selected_answer, is_correct) values
     ($1, $2, '"1"', true), ($1, $3, '"0"', false), ($1, $4, '""', false)`,
  [mockAttempt, Q.r1, Q.r2, Q.r3]
);
const mockRows = { attempts: await count("public.attempts"), responses: await count("public.responses") };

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
  name: "SSC MTS · Practice",
  name_auto: true,
  scope: scope(),
  mode: "exam",
  timing: { kind: "none" },
  sections: [{ name: "All", nodes: null, count: 5, seconds: null }],
  pinned: [],
  removed: [],
  prefer_not: [],
  client_token: randomUUID(),
  allow_short: false,
  start: false,
  ...over,
});
const idsOf = (created) =>
  own("select sections from public.custom_tests where id = $1", [created.id]).then((rows) =>
    rows[0].sections.flatMap((s) => s.question_ids)
  );
const label = (id) => Object.keys(Q).find((k) => Q[k] === id) ?? id;
const labels = (list) => list.map(label);

// The admin opens the limits wide for the student flows; [4] narrows them.
await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_tests_per_day: 200, max_saved: 500 } });

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[1] The paste");

await test("the paste ends with its closing notice", async () => {
  const mine = firstPaste.filter((n) => /^custom tests: \d+ functions, 3 tables, settings row in place$/.test(n));
  eq(mine.length, 1, `the self-check notice (got: ${firstPaste.join(" | ")})`);
});

await test("the settings row is inserted with the contract's defaults", async () => {
  const row = await ownValue("select value from public.app_settings where key = 'custom_tests'");
  eq(Object.keys(row).sort(), ["enabled", "max_minutes", "max_questions", "max_saved", "max_tests_per_day", "sharing"]);
});

const PRIVS = await own(
  `select p.proname as name,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authed,
          p.prosecdef as definer,
          coalesce(array_to_string(p.proconfig, ','), '') as config
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and (p.proname like 'custom\\_test%' or p.proname like 'admin\\_custom\\_test%')`
);
await test("anon may execute exactly custom_test_bank and custom_test_shared", async () => {
  eq(sorted(PRIVS.filter((p) => p.anon).map((p) => p.name)), ["custom_test_bank", "custom_test_shared"]);
});
await test("signed-in users may execute every custom_test_* RPC and the two admin ones, and no internal helper", async () => {
  const wrong = PRIVS.filter((p) => p.authed === p.name.startsWith("custom_test__")).map((p) => p.name);
  assert(wrong.length === 0, `wrong authenticated grant on: ${wrong.join(", ")}`);
  assert(PRIVS.filter((p) => p.name.startsWith("custom_test__")).length > 30, "the internal helpers were not found");
});
await test("every function is SECURITY DEFINER with search_path = public", async () => {
  const loose = PRIVS.filter((p) => !p.definer || !/(^|,)search_path=public(,|$)/.test(p.config)).map((p) => p.name);
  assert(loose.length === 0, loose.join(", "));
});
await test("the three tables: RLS on, SELECT only for signed-in users, nothing for anon", async () => {
  const rows = await own(
    `select t.name, r.role, p.priv, has_table_privilege(r.role, 'public.' || t.name, p.priv) as has
     from unnest(array['custom_tests', 'custom_test_attempts', 'custom_test_quota']) as t(name),
          unnest(array['anon', 'authenticated']) as r(role),
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p(priv)`
  );
  const extra = rows.filter((g) => g.has !== (g.role === "authenticated" && g.priv === "SELECT")).map((g) => `${g.role} ${g.priv} ${g.name}`);
  assert(extra.length === 0, extra.join(", "));
  eq(await count("pg_class", "relname in ('custom_tests', 'custom_test_attempts', 'custom_test_quota') and relrowsecurity"), 3);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] The bank and the tree");

await test("bank: groups in the admin's order, only categories with questions, sizes per language, the real pace", async () => {
  const bank = await call(A, "custom_test_bank");
  okay(bank);
  eq([bank.enabled, bank.sharing, bank.role], [true, true, "student"]);
  eq(bank.today, { created: 0, left: 200 });
  eq(bank.groups.map((g) => g.name), ["Banking & Insurance", "SSC"], "Banking (40) before SSC (50); empty groups left out");
  const ssc = bank.groups[1];
  eq(ssc.categories.map((c) => [c.key, c.name, c.questions, c.papers]), [
    ["sscmts", "SSC MTS", 24, 2],
    ["ssccgl", "SSC CGL", 3, 1],
    ["sscsteno", "SSC Steno", 3, 2],
  ]);
  eq(ssc.categories[0].languages, [{ code: "en", questions: 24, papers: 2 }, { code: "hi", questions: 2, papers: 1 }]);
  // P1: 63 min over 21 English questions = 180 s; P2: its 9-minute section over 3 = 180 s.
  eq(ssc.categories[0].seconds_per_question, 180, "median of the papers' pace");
  eq(ssc.categories[1].seconds_per_question, 60, "a section clock when the paper has no whole-paper one");
});

await test("bank: a visitor and a creator get the same counts, no daily numbers, and their role", async () => {
  const guest = await call("anon", "custom_test_bank");
  const creator = await call(CREATOR, "custom_test_bank");
  eq([guest.role, guest.today, creator.role, creator.today], ["guest", null, "creator", null]);
  eq(guest.groups, creator.groups);
});

let tree;
await test("tree: total, untagged and node counts for one category (a pending topic stays under its chapter)", async () => {
  tree = await call(A, "custom_test_tree", { p_scope: scope() });
  okay(tree);
  eq([tree.total, tree.untagged], [24, 3]);
  const n = Object.fromEntries(tree.nodes.map((x) => [x.id, x.n]));
  eq(n[N.rea], 15);
  eq(n[N.verbal], 11, "r1-r8, rCoding (pending topic), d1, p2a");
  eq(n[N.analogy], 5);
  eq(n[N.series], 5);
  eq(n[N.mirror], 4);
  eq(n[N.maths], 6);
  eq(n[N.percent], 6);
  for (const k of ["coding", "ga", "history", "medieval", "junkSubject", "junkChapter", "junk"]) {
    assert(!(N[k] in n), `${k} must not be offered (pending, under a pending subject, or the junk bucket)`);
  }
  const subject = tree.nodes.find((x) => x.id === N.rea);
  eq([subject.parent, subject.level, subject.category, subject.name], [null, 2, MTS, "Reasoning"]);
  eq(tree.nodes.find((x) => x.id === N.analogy).parent, N.verbal);
});

await test("tree: two categories of one group merge on norm_key; a category of another group is refused", async () => {
  const both = await call(A, "custom_test_tree", { p_scope: scope({ categories: [MTS, "ssccgl"] }) });
  eq(both.total, 27);
  const reasoning = both.nodes.filter((x) => x.level === 2 && x.name === "Reasoning");
  eq(sorted(reasoning.map((x) => x.category)), ["ssccgl", MTS]);
  eq(reasoning[0].key, reasoning[1].key, "the same name under two categories has one key");
  refused(await call(A, "custom_test_tree", { p_scope: scope({ categories: [MTS, "sbipo"] }) }), "bad_request", "two exam groups");
});

await test("tree facets: each ignores its own filter; a year list leaves out papers without one", async () => {
  eq(tree.facets.paper_types, [{ v: "mock", n: 3 }, { v: "pyq", n: 21 }]);
  eq(tree.facets.years, [{ v: 2024, n: 21 }, { v: null, n: 3 }]);
  eq(tree.facets.answer_types, [{ v: "single", n: 22 }, { v: "multi", n: 1 }, { v: "numeric", n: 1 }]);
  eq(tree.facets.papers.map((p) => [p.id, p.n, p.type, p.year]), [[P1, 21, "pyq", 2024], [P2, 3, "mock", null]]);
  const y = await call(A, "custom_test_tree", { p_scope: scope({ years: [2024] }) });
  eq(y.total, 21);
  eq(y.facets.years, [{ v: 2024, n: 21 }, { v: null, n: 3 }], "the year facet ignores the year filter");
  eq(y.facets.paper_types, [{ v: "pyq", n: 21 }], "the type facet applies the year filter");
  const m = await call(A, "custom_test_tree", { p_scope: scope({ paper_types: ["mock"], answer_types: ["single"] }) });
  eq([m.total, m.facets.paper_types], [3, [{ v: "mock", n: 3 }, { v: "pyq", n: 19 }]]);
});

await test("tree history: unseen and wrong count the student's past answers (a cleared answer is not an answer)", async () => {
  eq(tree.facets.history, { unseen: 22, wrong: 1 });
  const wrong = await call(A, "custom_test_tree", { p_scope: scope({ history: "wrong" }) });
  eq(wrong.total, 1);
  eq((await call(A, "custom_test_tree", { p_scope: scope({ history: "unseen" }) })).total, 22);
  eq((await call(B, "custom_test_tree", { p_scope: scope() })).facets.history, { unseen: 24, wrong: 0 }, "another student's history is theirs");
});

await test("tree: a bilingual paper is one row per language", async () => {
  const hi = await call(A, "custom_test_tree", { p_scope: scope({ language: "hi" }) });
  eq([hi.total, hi.untagged], [2, 0]);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] The question list");

await test("pages: a stable order (paper, section, position), every question exactly once, never a key", async () => {
  const pages = [];
  for (let p = 1; p <= 5; p++) pages.push(await call(A, "custom_test_questions", { p_scope: scope(), p_page: p, p_page_size: 5 }));
  eq(pages.map((p) => [p.total, p.pages, p.page, p.page_size, p.capped]), [1, 2, 3, 4, 5].map((p) => [24, 5, p, 5, false]));
  const all = pages.flatMap((p) => p.questions.map((q) => q.id));
  eq(all.length, 24);
  eq(new Set(all).size, 24);
  const expected = [
    ...["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "r9", "r10", "r11", "r12", "rCoding", "rUntagged"],
    ...["m1", "m2", "m3", "m4", "mNum", "mMulti", "mGA"],
    ...["d1", "p2a", "p2b"],
  ];
  eq(labels(all), expected, "MTS 2024 Shift 1 (Reasoning, then Maths) before MTS Mock 1");
  const again = await call(A, "custom_test_questions", { p_scope: scope(), p_page: 2, p_page_size: 5 });
  eq(again.questions.map((q) => q.id), pages[1].questions.map((q) => q.id), "the same page twice is the same page");
  const json = JSON.stringify(pages);
  assert(!json.includes("correct_answer") && !json.includes("answer_hint") && !json.includes(HINT), "a key channel in the list");
});

await test("a question card: student-safe columns, its approved path, its source", async () => {
  const page = await call(A, "custom_test_questions", { p_scope: scope({ nodes: [N.verbal] }), p_page: 1, p_page_size: 30 });
  eq(page.total, 11);
  const r1 = page.questions.find((q) => q.id === Q.r1);
  eq(Object.keys(r1).sort(), ["answer_type", "family", "id", "image_url", "image_urls", "node_id", "option_image_urls", "options", "source", "text", "topic"]);
  eq(r1.topic, { subject: "Reasoning", chapter: "Verbal Reasoning", topic: "Analogy" });
  eq(r1.source, { exam_id: P1, name: "MTS 2024 Shift 1", type: "pyq", year: 2024, number: 1 });
  const coding = page.questions.find((q) => q.id === Q.rCoding);
  eq([coding.node_id, coding.topic], [null, { subject: "Reasoning", chapter: "Verbal Reasoning", topic: null }], "a pending topic is not shown");
  const ga = await call(A, "custom_test_questions", { p_scope: scope(), p_ids: [Q.mGA] });
  eq([ga.questions[0].topic, ga.questions[0].node_id], [null, null], "under a pending subject the question is untagged");
  eq((await call(A, "custom_test_questions", { p_scope: scope(), p_ids: [Q.mMulti, Q.mNum] })).questions.map((q) => q.family), ["multi", "numeric"]);
});

await test("p_ids: exactly those in the bank, in the order given, whatever the scope says; the rest come back in gone", async () => {
  const r = await call(A, "custom_test_questions", {
    p_scope: scope({ nodes: [N.mirror], years: [1999] }),
    p_ids: [Q.m1, Q.rExcluded, Q.r1, Q.u1, Q.m1, Q.c1, Q.h1],
  });
  eq(labels(r.questions.map((q) => q.id)), ["m1", "r1", "c1"], "c1 is another category but in the bank in English");
  eq(sorted(labels(r.gone)), sorted(["rExcluded", "u1", "h1"]), "h1 is Hindi");
  refused(await call(A, "custom_test_questions", { p_scope: scope(), p_ids: Array.from({ length: 101 }, () => randomUUID()) }), "bad_request");
});

await test("page bounds: size clamped to 1..30, a page past the end is empty, a bad scope is refused", async () => {
  const big = await call(A, "custom_test_questions", { p_scope: scope(), p_page: 1, p_page_size: 500 });
  eq([big.page_size, big.questions.length, big.pages], [30, 24, 1]);
  const past = await call(A, "custom_test_questions", { p_scope: scope(), p_page: 99, p_page_size: 20 });
  eq([past.questions.length, past.total], [0, 24]);
  for (const bad of [null, "x", {}, { categories: [], language: "en" }, scope({ language: "en; drop table x" }), scope({ nodes: ["not-a-uuid"] }), scope({ years: ["2024"] }), scope({ history: "sometimes" }), scope({ paper_types: ["live"] })]) {
    refused(await call(A, "custom_test_questions", { p_scope: bad }), "bad_request", JSON.stringify(bad));
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] The draw");

const create = (who, over) => call(who, "custom_test_create", { p_test: input(over) });

await test("pins are honoured — inside or outside the picked topics — and placed in a section", async () => {
  const r = await create(A, { scope: scope({ nodes: [N.mirror] }), sections: [{ name: "Mirror", nodes: null, count: 3, seconds: null }], pinned: [Q.m1, Q.r1, Q.rExcluded, Q.u1, Q.s1] });
  okay(r);
  const got = labels(await idsOf(r));
  eq(got.length, 3);
  assert(got.includes("m1") && got.includes("r1"), `pins missing: ${got}`);
  assert(got.filter((x) => x.startsWith("r") && Number(x.slice(1)) >= 9).length === 1, `the third is a mirror question: ${got}`);
  assert(!got.some((x) => ["rExcluded", "u1", "s1"].includes(x)), "a pin not in the bank or another group's question was drawn");
});

await test("pins go to the first section whose topics hold them, else to section 1", async () => {
  const r = await create(A, {
    sections: [
      { name: "Maths", nodes: [N.maths], count: 2, seconds: null },
      { name: "Reasoning", nodes: [N.rea], count: 2, seconds: null },
    ],
    pinned: [Q.r9, Q.p2b],
  });
  okay(r);
  const secs = (await own("select sections from public.custom_tests where id = $1", [r.id]))[0].sections;
  assert(secs[1].question_ids.includes(Q.r9), "r9 belongs to Reasoning");
  assert(secs[0].question_ids.includes(Q.p2b), "an untagged pin is in no section's topics: section 1");
  eq(secs.map((s) => s.question_ids.length), [2, 2]);
});

await test("removed questions are never drawn", async () => {
  for (let i = 0; i < 4; i++) {
    const r = await create(A, { scope: scope({ nodes: [N.series] }), sections: [{ name: "S", nodes: null, count: 3, seconds: null }], removed: [Q.r5, Q.r6, "junk"] });
    okay(r);
    eq(sorted(labels(await idsOf(r))), ["p2a", "r7", "r8"]);
  }
});

await test("never a question twice, never two with the same content (r1 and d1 are one question)", async () => {
  refused(await create(A, { scope: scope({ nodes: [N.analogy] }), sections: [{ name: "A", nodes: null, count: 5, seconds: null }] }), "too_few");
  for (let i = 0; i < 4; i++) {
    const r = await create(A, { scope: scope({ nodes: [N.analogy] }), sections: [{ name: "A", nodes: null, count: 4, seconds: null }] });
    const got = labels(await idsOf(r));
    eq(new Set(got).size, 4);
    assert(!(got.includes("r1") && got.includes("d1")), `the same content twice: ${got}`);
  }
  const two = await create(A, {
    scope: scope({ nodes: [N.analogy, N.series] }),
    sections: [{ name: "One", nodes: [N.analogy], count: 4, seconds: null }, { name: "Two", nodes: [N.analogy, N.series], count: 5, seconds: null }],
  });
  const all = await idsOf(two);
  eq(new Set(all).size, all.length, "across sections too");
  assert(!(all.includes(Q.r1) && all.includes(Q.d1)), "the same content in two sections");
  for (let i = 0; i < 4; i++) {
    const pinned = await create(A, {
      scope: scope({ nodes: [N.analogy, N.series] }),
      sections: [{ name: "One", nodes: [N.series], count: 1, seconds: null }, { name: "Two", nodes: [N.analogy], count: 4, seconds: null }],
      pinned: [Q.d1],
      allow_short: true,
    });
    const got = labels(await idsOf(pinned));
    assert(got.includes("d1") && !got.includes("r1"), `a pin's twin was drawn beside it: ${got}`);
  }
});

await test("one from each topic before a second from any", async () => {
  for (let i = 0; i < 4; i++) {
    const r = await create(A, { scope: scope({ nodes: [N.analogy, N.series, N.mirror] }), sections: [{ name: "Mix", nodes: null, count: 3, seconds: null }] });
    const topics = await own("select topic_id from public.parsed_questions where id = any($1::uuid[])", [pgArray(await idsOf(r))]);
    eq(sorted(topics.map((t) => t.topic_id)), sorted([N.analogy, N.series, N.mirror]));
    const six = await create(A, { scope: scope({ nodes: [N.analogy, N.series, N.mirror] }), sections: [{ name: "Mix", nodes: null, count: 6, seconds: null }] });
    const t6 = await own("select topic_id, count(*)::int as n from public.parsed_questions where id = any($1::uuid[]) group by 1", [pgArray(await idsOf(six))]);
    eq(t6.map((t) => t.n), [2, 2, 2]);
  }
});

await test("prefer_not questions are drawn only when nothing else is left", async () => {
  const mirror = [Q.r9, Q.r10, Q.r11, Q.r12];
  for (let i = 0; i < 3; i++) {
    const five = await create(A, { scope: scope({ nodes: [N.series, N.mirror] }), sections: [{ name: "S", nodes: null, count: 5, seconds: null }], prefer_not: mirror });
    eq(sorted(labels(await idsOf(five))), sorted(["r5", "r6", "r7", "r8", "p2a"]));
  }
  const six = await create(A, { scope: scope({ nodes: [N.series, N.mirror] }), sections: [{ name: "S", nodes: null, count: 6, seconds: null }], prefer_not: mirror });
  eq((await idsOf(six)).filter((id) => mirror.includes(id)).length, 1);
});

await test("too few: refused with what could be drawn per section, nothing written; allow_short builds it and says so", async () => {
  const before = { tests: await count("public.custom_tests"), quota: await ownValue("select coalesce(sum(created), 0)::int from public.custom_test_quota") };
  const r = await create(A, {
    scope: scope({ nodes: [N.mirror, N.series] }),
    sections: [{ name: "Mirror", nodes: [N.mirror], count: 6, seconds: null }, { name: "Series", nodes: [N.series], count: 2, seconds: null }],
  });
  refused(r, "too_few");
  eq([r.available, r.per_section], [6, [{ name: "Mirror", available: 4 }, { name: "Series", available: 2 }]]);
  eq({ tests: await count("public.custom_tests"), quota: await ownValue("select coalesce(sum(created), 0)::int from public.custom_test_quota") }, before, "a refusal wrote something");
  const token = randomUUID();
  const short = await create(A, {
    client_token: token,
    allow_short: true,
    scope: scope({ nodes: [N.mirror, N.series] }),
    sections: [{ name: "Mirror", nodes: [N.mirror], count: 6, seconds: null }, { name: "Series", nodes: [N.series], count: 2, seconds: null }],
  });
  okay(short);
  eq([short.question_count, short.sections, short.short], [6, [{ name: "Mirror", count: 4 }, { name: "Series", count: 2 }], [{ name: "Mirror", wanted: 6, got: 4 }]]);
  eq(await create(A, { client_token: token, allow_short: true }), short, "a retry returns the same answer, short included");
  refused(await create(A, { scope: scope({ years: [1999] }), allow_short: true }), "too_few", "zero questions is too few even when short is allowed");
});

await test("a retried create returns the first test: one row, one use of the quota, the same open sitting", async () => {
  const token = randomUUID();
  const quota = () => ownValue("select coalesce(sum(created), 0)::int from public.custom_test_quota where user_id = $1", [A.id]);
  const before = await quota();
  const one = await create(A, { client_token: token, start: true });
  const two = await create(A, { client_token: token, start: true });
  okay(one);
  eq([one.id, one.attempt.attempt.id], [two.id, two.attempt.attempt.id]);
  eq(await count("public.custom_tests", "client_token = $1", [token]), 1);
  eq(await quota(), before + 1);
  eq(one.attempt.attempt.seed, undefined, "the seed stays in the database");
});

await test("validation: malformed input is a clean refusal and writes nothing", async () => {
  const before = await count("public.custom_tests");
  const bad = [
    null, "x", [], {}, input({ client_token: "nope" }), input({ name: "   " }), input({ name: 7 }), input({ mode: "live" }),
    input({ timing: { kind: "total", seconds: 30 } }), input({ timing: { kind: "total", seconds: 99999 } }), input({ timing: { kind: "total", seconds: "600" } }),
    input({ timing: { kind: "sections" } }), input({ sections: [] }), input({ sections: Array.from({ length: 9 }, () => ({ name: "x", nodes: null, count: 1, seconds: null })) }),
    input({ sections: [{ name: "x", nodes: null, count: -3, seconds: null }] }), input({ sections: [{ name: "x", nodes: null, count: 101, seconds: null }] }),
    input({ sections: [{ name: "x", nodes: null, count: 2.5, seconds: null }] }), input({ sections: [{ name: "x", nodes: ["zz"], count: 2, seconds: null }] }),
    input({ timing: { kind: "sections" }, sections: [{ name: "x", nodes: null, count: 2, seconds: 600 }] }),
    input({ timing: { kind: "sections" }, sections: [{ name: "a", nodes: null, count: 2, seconds: 30 }, { name: "b", nodes: null, count: 2, seconds: 600 }] }),
    input({ pinned: Array.from({ length: 101 }, () => randomUUID()) }), input({ removed: "all" }), input({ prefer_not: Array.from({ length: 101 }, () => randomUUID()) }),
    input({ allow_short: "yes" }), input({ scope: scope({ categories: Array.from({ length: 13 }, (_, i) => `c${i}`) }) }),
  ];
  for (const b of bad) refused(await call(A, "custom_test_create", { p_test: b }), "bad_request", JSON.stringify(b)?.slice(0, 120));
  eq(await count("public.custom_tests"), before);
});

await test("names: cleaned and cut to 80; an auto name used today gets · 2, · 3; a typed one does not", async () => {
  const one = await create(A, { name: "Suffix  Test\n\u0007" });
  const two = await create(A, { name: "Suffix Test" });
  const three = await create(A, { name: "Suffix Test" });
  const typed = await create(A, { name: "Suffix Test", name_auto: false });
  const names = await own("select id, name from public.custom_tests where id = any($1::uuid[])", [pgArray([one.id, two.id, three.id, typed.id])]);
  const byId = Object.fromEntries(names.map((n) => [n.id, n.name]));
  eq([byId[one.id], byId[two.id], byId[three.id], byId[typed.id]], ["Suffix Test", "Suffix Test · 2", "Suffix Test · 3", "Suffix Test"]);
  const long = await create(A, { name: "x".repeat(200) });
  eq((await ownValue("select char_length(name) from public.custom_tests where id = $1", [long.id])), 80);
});

await test("daily limit: refused with the limit once today's builds reach it", async () => {
  await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_tests_per_day: 2 } });
  try {
    okay(await create(C, {}));
    okay(await create(C, {}));
    const r = await create(C, {});
    refused(r, "daily_limit");
    eq(r.limit, 2);
    eq((await call(C, "custom_test_bank")).today, { created: 2, left: 0 });
  } finally {
    await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_tests_per_day: 200 } });
  }
});

await test("saved limit: refused with up to five candidates — never one that is open or shared", async () => {
  await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_saved: 5 } });
  try {
    // Kept 0 is auto-named, so only its open sitting keeps it off the list;
    // Kept 1 was never taken, so only its live link does.
    for (let i = 0; i < 3; i++) await create(C, { name: `Kept ${i}`, name_auto: i === 0 });
    const all = (await call(C, "custom_test_list")).tests;
    eq(all.length, 5);
    const open = all.find((t) => t.name === "Kept 0");
    const shared = all.find((t) => t.name === "Kept 1");
    okay(await call(C, "custom_test_start", { p_test_id: open.id }));
    okay(await call(C, "custom_test_share", { p_test_id: shared.id, p_enable: true }));
    const r = await create(C, {});
    refused(r, "saved_limit");
    eq(r.limit, 5);
    const ids = r.candidates.map((c) => c.id);
    assert(!ids.includes(open.id) && !ids.includes(shared.id), "an open or shared test was offered for deletion");
    eq(r.candidates.length, 3);
    eq(Object.keys(r.candidates[0]).sort(), ["attempts", "id", "last_at", "name"]);
    eq(r.candidates.every((c) => c.attempts === 0 && c.last_at === null), true);
  } finally {
    await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_saved: 500 } });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] Taking a test");

await test("start: a payload with the clock, the questions in order, no key; start again resumes", async () => {
  const r = await create(A, { timing: { kind: "total", seconds: 600 }, start: true, sections: [{ name: "All", nodes: null, count: 6, seconds: null }] });
  const p = r.attempt;
  okay(p);
  eq([p.expired, p.missing, p.test.question_count, p.attempt.attempt_no, p.attempt.timing, p.attempt.total_seconds], [false, 0, 6, 1, "total", 600]);
  eq(Object.keys(p.attempt).sort(), ["attempt_no", "deadline_at", "id", "mode", "section_deadline_at", "section_index", "section_seconds", "server_now", "started_at", "submitted_at", "test_id", "timing", "total_seconds"]);
  eq(p.sections[0].questions.map((q) => q.id), await idsOf(r), "the first sitting is in the drawn order");
  const again = await call(A, "custom_test_start", { p_test_id: r.id });
  eq(again.attempt.id, p.attempt.id);
  const json = JSON.stringify(p);
  assert(!json.includes("correct_answer") && !json.includes(HINT), "a key channel in the payload");
});

await test("start: an expired sitting is graded by the clock; with its id it says expired; a new one gets a new order", async () => {
  const r = await create(A, { timing: { kind: "total", seconds: 60 }, start: true, sections: [{ name: "All", nodes: null, count: 8, seconds: null }] });
  const first = r.attempt.attempt.id;
  await call(A, "custom_test_save", { p_attempt_id: first, p_patch: { [r.attempt.sections[0].questions[0].id]: { a: "1" } } });
  await shift(first, 80);
  const back = await call(A, "custom_test_start", { p_test_id: r.id, p_attempt_id: first });
  okay(back);
  eq(back.expired, true);
  const row = (await own("select filed_by, submitted_at is not null as done, total from public.custom_test_attempts where id = $1", [first]))[0];
  eq([row.filed_by, row.done, row.total], ["clock", true, 8]);
  const fresh = await call(A, "custom_test_start", { p_test_id: r.id });
  eq(fresh.attempt.attempt_no, 2);
  assert(fresh.attempt.id !== first, "a new sitting");
  const seed = await ownValue("select seed from public.custom_test_attempts where id = $1", [fresh.attempt.id]);
  assert(seed !== 0, "a second sitting has its own seed");
  eq(sorted(fresh.sections[0].questions.map((q) => q.id)), sorted(await idsOf(r)), "the same questions");
  const reload = await call(A, "custom_test_start", { p_test_id: r.id, p_attempt_id: fresh.attempt.id });
  eq(reload.sections[0].questions.map((q) => q.id), fresh.sections[0].questions.map((q) => q.id), "a sitting's order is the same every load");
});

await test("start: a submitted sitting's id is refused 'submitted'; another test's sitting is not_found", async () => {
  const r = await create(A, { start: true });
  const att = r.attempt.attempt.id;
  okay(await call(A, "custom_test_submit", { p_attempt_id: att, p_patch: {} }));
  const s = await call(A, "custom_test_start", { p_test_id: r.id, p_attempt_id: att });
  refused(s, "submitted");
  eq(s.attempt_id, att);
  const other = await create(A, {});
  refused(await call(A, "custom_test_start", { p_test_id: other.id, p_attempt_id: att }), "not_found");
});

let saveTest;
await test("save: only a, t, m, v of questions in the test; the rest dropped silently", async () => {
  saveTest = await create(A, { start: true, timing: { kind: "total", seconds: 600 } });
  const att = saveTest.attempt.attempt.id;
  const [q1, q2, q3] = saveTest.attempt.sections[0].questions.map((q) => q.id);
  const res = await call(A, "custom_test_save", {
    p_attempt_id: att,
    p_patch: {
      [q1]: { a: "1", t: 12.7, m: true, v: true, k: true, x: true, c: "1", evil: 1 },
      [q2.toUpperCase()]: { a: ["0", "2"], t: -5 },
      [q3]: { a: "x".repeat(2100) },
      [Q.u1]: { a: "1" },
      "not-a-uuid": { a: "1" },
      [randomUUID()]: { a: "1" },
    },
  });
  okay(res);
  eq(Object.keys(res).sort(), ["deadline_at", "ok", "section_deadline_at", "section_index", "server_now"]);
  const answers = await ownValue("select answers from public.custom_test_attempts where id = $1", [att]);
  eq(answers, { [q1]: { a: "1", t: 12, m: true, v: true }, [q2]: { a: ["0", "2"] } });
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [q1]: { a: null }, [q2]: { m: true }, [q3]: { a: { o: 1 } } } });
  eq(await ownValue("select answers from public.custom_test_attempts where id = $1", [att]), { [q1]: { a: null, t: 12, m: true, v: true }, [q2]: { a: ["0", "2"], m: true } }, "a merge, not a replace; null clears");
});

await test("save: more than 300 entries — only the first 300 are read", async () => {
  const att = saveTest.attempt.attempt.id;
  const q4 = saveTest.attempt.sections[0].questions[3].id;
  const filler = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, { a: "1" }]));
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { ...filler(300), [q4]: { a: "3" } } });
  eq((await ownValue("select answers from public.custom_test_attempts where id = $1", [att]))[q4], undefined, "the 301st entry was read");
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { ...filler(299), [q4]: { a: "3" } } });
  eq((await ownValue("select answers from public.custom_test_attempts where id = $1", [att]))[q4], { a: "3" });
});

await test("save: accepted for 15 seconds after the deadline, refused time_up after; submitted after submit", async () => {
  const r = await create(A, { start: true, timing: { kind: "total", seconds: 60 } });
  const att = r.attempt.attempt.id;
  const [q1, q2] = r.attempt.sections[0].questions.map((q) => q.id);
  await shift(att, 65);
  okay(await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [q1]: { a: "1" } } }), "inside the grace");
  await shift(att, 15);
  const late = await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [q2]: { a: "1" } } });
  refused(late, "time_up");
  eq(late.attempt_id, att);
  const row = (await own("select answers, filed_by from public.custom_test_attempts where id = $1", [att]))[0];
  eq([row.answers[q1]?.a, row.answers[q2], row.filed_by], ["1", undefined, "clock"], "the late answer was not stored; the clock filed it");
  const s = await create(A, { start: true });
  await call(A, "custom_test_submit", { p_attempt_id: s.attempt.attempt.id });
  refused(await call(A, "custom_test_save", { p_attempt_id: s.attempt.attempt.id, p_patch: {} }), "submitted");
});

await test("sectional timing: a locked section takes nothing; the clock fast-forwards and backdates; a late save has 15 seconds", async () => {
  const r = await create(A, {
    start: true,
    timing: { kind: "sections" },
    scope: scope({ nodes: [N.series, N.mirror, N.percent] }),
    sections: [
      { name: "Series", nodes: [N.series], count: 2, seconds: 60 },
      { name: "Mirror", nodes: [N.mirror], count: 2, seconds: 60 },
      { name: "Percent", nodes: [N.percent], count: 2, seconds: 60 },
    ],
  });
  const p = r.attempt;
  const att = p.attempt.id;
  const [s0, s1, s2] = p.sections.map((s) => s.questions.map((q) => q.id));
  eq(p.sections.map((s) => s.seconds), [60, 60, 60]);
  eq(p.attempt.section_seconds, [60, 60, 60]);
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [s0[0]]: { a: "1" }, [s1[0]]: { a: "1" } } });
  let answers = await ownValue("select answers from public.custom_test_attempts where id = $1", [att]);
  eq(Object.keys(answers), [s0[0]], "a later section is not open yet");
  await shift(att, 70);
  const moved = await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [s0[1]]: { a: "1" }, [s1[0]]: { a: "1" } } });
  eq(moved.section_index, 1, "the clock moved the sitting on");
  const row = (await own("select section_started_at, started_at from public.custom_test_attempts where id = $1", [att]))[0];
  eq(new Date(row.section_started_at).getTime() - new Date(row.started_at).getTime(), 60000, "the next section began the moment the last one ended");
  answers = await ownValue("select answers from public.custom_test_attempts where id = $1", [att]);
  eq(sorted(Object.keys(answers)), sorted([s0[0], s0[1], s1[0]]), "the closed section still took its late save");
  await shift(att, 10);
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [s0[0]]: { a: "2" }, [s1[1]]: { a: "1" } } });
  answers = await ownValue("select answers from public.custom_test_attempts where id = $1", [att]);
  eq([answers[s0[0]].a, Boolean(answers[s1[1]])], ["1", true], "past its grace the closed section is locked");
  await shift(att, 120);
  const gone = await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [s2[0]]: { a: "1" } } });
  refused(gone, "time_up", "two sections later and 15 seconds past the last, the clock filed it");
});

await test("next_section: locks the section and starts the next now; a repeat does not skip one; the last is refused", async () => {
  const r = await create(A, {
    start: true,
    timing: { kind: "sections" },
    scope: scope({ nodes: [N.series, N.mirror] }),
    sections: [
      { name: "Series", nodes: [N.series], count: 2, seconds: 300 },
      { name: "Mirror", nodes: [N.mirror], count: 2, seconds: 300 },
    ],
  });
  const att = r.attempt.attempt.id;
  const [s0, s1] = r.attempt.sections.map((s) => s.questions.map((q) => q.id));
  const patch = { [s0[0]]: { a: "1" } };
  const one = await call(A, "custom_test_next_section", { p_attempt_id: att, p_patch: patch });
  eq(one.section_index, 1);
  assert(one.section_deadline_at, "the new section's deadline");
  const repeat = await call(A, "custom_test_next_section", { p_attempt_id: att, p_patch: patch });
  eq(repeat.section_index, 1, "a retried call must not skip the section");
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [s0[1]]: { a: "1" }, [s1[0]]: { a: "1" } } });
  const answers = await ownValue("select answers from public.custom_test_attempts where id = $1", [att]);
  eq(sorted(Object.keys(answers)), sorted([s0[0], s1[0]]), "a section left by the student is locked at once");
  refused(await call(A, "custom_test_next_section", { p_attempt_id: att, p_patch: { [s1[1]]: { a: "1" } } }), "bad_request", "the last section");
  const flat = await create(A, { start: true });
  refused(await call(A, "custom_test_next_section", { p_attempt_id: flat.attempt.attempt.id, p_patch: {} }), "bad_request", "not sectional");
});

let practice;
await test("check (practice): the verdict and the key for that question only; a repeat repeats; a checked answer is locked", async () => {
  practice = await create(A, { mode: "practice", start: true, scope: scope({ nodes: [N.percent] }), sections: [{ name: "P", nodes: null, count: 6, seconds: null }] });
  const att = practice.attempt.attempt.id;
  const r = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: Q.m1, p_answer: "1", p_seconds: 20 });
  // `answer` is the answer that was graded (types.ts CtChecked): a repeat
  // hands back the first one, so the screen never shows a verdict beside an
  // answer nobody graded.
  eq(r, { ok: true, correct: true, correct_answer: "1", answer: "1" });
  eq(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: Q.m1, p_answer: "0" }), r, "a retry repeats the verdict and the graded answer");
  const wrong = await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: Q.mNum, p_answer: "41" });
  eq([wrong.correct, wrong.correct_answer], [false, "42"]);
  await call(A, "custom_test_save", { p_attempt_id: att, p_patch: { [Q.m1]: { a: "3" }, [Q.m2]: { a: "1" } } });
  const answers = await ownValue("select answers from public.custom_test_attempts where id = $1", [att]);
  eq(answers[Q.m1], { a: "1", k: true, x: true, t: 20 }, "a checked answer cannot change");
  refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: Q.m3, p_answer: "" }), "bad_request", "blank");
  refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: Q.m3, p_answer: { trick: 1 } }), "bad_request", "an object");
  refused(await call(A, "custom_test_check", { p_attempt_id: att, p_question_id: Q.r1, p_answer: "1" }), "not_found", "not in this test");
  const resumed = await call(A, "custom_test_start", { p_test_id: practice.id });
  eq([resumed.answers[Q.m1].c, resumed.answers[Q.mNum].c, resumed.answers[Q.m2].c], ["1", "42", undefined], "c only on a checked answer");
  const exam = await create(A, { start: true });
  refused(await call(A, "custom_test_check", { p_attempt_id: exam.attempt.attempt.id, p_question_id: exam.attempt.sections[0].questions[0].id, p_answer: "1" }), "not_practice");
});

let graded;
await test("submit: right, wrong, skipped; a checked answer keeps its verdict; time from the questions when untimed", async () => {
  const att = practice.attempt.attempt.id;
  await own("update public.custom_test_attempts set started_at = now() - interval '200 seconds' where id = $1", [att]);
  // The creator corrects m1's key after the student checked it: the verdict
  // the student was shown is the one that counts.
  await own(`update public.parsed_questions set correct_answer = '"0"' where id = $1`, [Q.m1]);
  let s;
  try {
    s = await call(A, "custom_test_submit", {
      p_attempt_id: att,
      p_patch: { [Q.m2]: { a: "0", t: 10 }, [Q.m3]: { a: "", t: 5 }, [Q.mMulti]: { a: ["2", "0"], t: 30 }, [Q.m1]: { a: "0" } },
    });
  } finally {
    await own(`update public.parsed_questions set correct_answer = '"1"' where id = $1`, [Q.m1]);
  }
  okay(s);
  // m1 right (checked), mNum wrong (checked), m2 wrong, mMulti right, m3 blank, m4 none.
  eq(s.result, { correct: 2, wrong: 2, skipped: 2, total: 6, unavailable: 0, time_spent_seconds: 65 });
  eq(await call(A, "custom_test_submit", { p_attempt_id: att, p_patch: { [Q.m4]: { a: "1" } } }), s, "a second submit returns the same result");
  graded = att;
});

await test("result: every question in order with the answer, the verdict and the key; the breakdown", async () => {
  const r = await call(A, "custom_test_result", { p_attempt_id: graded });
  okay(r);
  eq(r.result.correct, 2);
  eq(r.questions.length, 6);
  eq(r.questions.map((q) => q.number), [1, 2, 3, 4, 5, 6]);
  const byId = Object.fromEntries(r.questions.map((q) => [q.id, q]));
  eq([byId[Q.m1].verdict, byId[Q.mNum].verdict, byId[Q.m2].verdict, byId[Q.mMulti].verdict, byId[Q.m3].verdict, byId[Q.m4].verdict], ["right", "wrong", "wrong", "right", "skipped", "skipped"]);
  eq([byId[Q.mNum].correct_answer, byId[Q.mNum].answer.c, byId[Q.m4].answer], ["42", "42", null]);
  eq(r.questions.every((q) => q.available && q.question && q.question.id === q.id), true);
  eq(r.sections, [], "one section: no section breakdown");
  eq(r.topics, [{ subject: "Maths", chapter: "Arithmetic", topic: "Percentage", correct: 2, wrong: 2, skipped: 2, total: 6 }]);
  eq([r.attempt.filed_by, r.attempt.mode, r.test.id], ["student", "practice", practice.id]);
  assert(!JSON.stringify(r).includes(HINT), "answer_hint in a result");
  const open = await create(A, { start: true });
  refused(await call(A, "custom_test_result", { p_attempt_id: open.attempt.attempt.id }), "not_found", "an open sitting has no result yet");
});

await test("a paper unpublished mid-test: its question leaves the sitting, is not graded, counts as unavailable", async () => {
  const steno = scope({ categories: ["sscsteno"] });
  const ex = await create(A, { scope: steno, start: true, sections: [{ name: "Steno", nodes: null, count: 3, seconds: null }] });
  const pr = await create(A, { scope: steno, mode: "practice", start: true, sections: [{ name: "Steno", nodes: null, count: 3, seconds: null }] });
  await call(A, "custom_test_save", { p_attempt_id: ex.attempt.attempt.id, p_patch: { [Q.e1]: { a: "1" }, [Q.e3]: { a: "1" } } });
  await own("update public.exams set is_published = false where id = $1", [P7]);
  try {
    refused(await call(A, "custom_test_check", { p_attempt_id: pr.attempt.attempt.id, p_question_id: Q.e3, p_answer: "1" }), "gone");
    const again = await call(A, "custom_test_start", { p_test_id: ex.id });
    eq([again.missing, again.sections[0].questions.length], [1, 2]);
    const s = await call(A, "custom_test_submit", { p_attempt_id: ex.attempt.attempt.id });
    eq([s.result.correct, s.result.skipped, s.result.total, s.result.unavailable], [1, 1, 2, 1]);
    const res = await call(A, "custom_test_result", { p_attempt_id: ex.attempt.attempt.id });
    const e3 = res.questions.find((q) => q.id === Q.e3);
    eq([e3.available, e3.question, e3.correct_answer, e3.verdict], [false, null, null, "skipped"]);
    // Renamed after grading: the frozen breakdown keeps the old name, the card shows the new one.
    await own("update public.syllabus_nodes set name = 'Verb Tenses' where id = $1", [N.tenses]);
    const later = await call(A, "custom_test_result", { p_attempt_id: ex.attempt.attempt.id });
    eq(later.topics.map((t) => t.topic), ["Tenses"]);
    eq(later.questions.find((q) => q.id === Q.e1).question.topic.topic, "Verb Tenses");
    eq((await call(A, "custom_test_get", { p_test_id: ex.id })).available_by_section, [2]);
    // Republished after grading: it was never asked in this sitting, so its
    // review stays empty rather than showing a question marked "skipped".
    await own("update public.exams set is_published = true where id = $1", [P7]);
    const back = await call(A, "custom_test_result", { p_attempt_id: ex.attempt.attempt.id });
    const e3again = back.questions.find((q) => q.id === Q.e3);
    eq([e3again.available, e3again.question, e3again.correct_answer, back.result.unavailable], [false, null, null, 1]);
  } finally {
    await own("update public.exams set is_published = true where id = $1", [P7]);
    await own("update public.syllabus_nodes set name = 'Tenses' where id = $1", [N.tenses]);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] Saved tests");

await test("list: newest activity first, with attempts, last, active and missing for the 30 most recent", async () => {
  const list = await call(D, "custom_test_list");
  eq([list.ok, list.tests, list.count, list.today, list.sharing], [true, [], 0, { created: 0, left: 200 }, true]);
  okay(await create(D, { name: "First", name_auto: false }));
  const two = await create(D, { name: "Second", name_auto: false, start: true });
  await call(D, "custom_test_save", { p_attempt_id: two.attempt.attempt.id, p_patch: { [two.attempt.sections[0].questions[0].id]: { a: "1" } } });
  const l = await call(D, "custom_test_list");
  eq(l.tests.map((t) => t.name), ["Second", "First"]);
  eq(Object.keys(l.tests[0]).sort(), ["active", "attempts", "categories", "created_at", "from_attempt", "group_name", "id", "language", "last", "missing", "mode", "name", "name_auto", "question_count", "sections", "share_code", "shared_by", "timing", "total_seconds", "updated_at"]);
  eq([l.tests[0].attempts, l.tests[0].active.answered, l.tests[0].active.total, l.tests[0].missing, l.tests[0].last], [1, 1, 5, 0, null]);
  eq([l.tests[1].categories, l.tests[1].group_name, l.tests[1].language], [["SSC MTS"], "SSC", "en"]);
});

await test("list grades a sitting whose clock ran out while the student was away", async () => {
  const r = await create(D, { timing: { kind: "total", seconds: 60 }, start: true });
  await shift(r.attempt.attempt.id, 100);
  const l = await call(D, "custom_test_list");
  const t = l.tests.find((x) => x.id === r.id);
  eq([t.active, t.last?.attempt_id], [null, r.attempt.attempt.id]);
});

await test("get: recipe, availability and ids per section, contents by topic, every sitting", async () => {
  const r = await create(D, {
    scope: scope({ nodes: [N.series, N.mirror] }),
    removed: [Q.r5],
    sections: [{ name: "Series", nodes: [N.series], count: 2, seconds: null }, { name: "Mirror", nodes: [N.mirror], count: 3, seconds: null }],
  });
  const g = await call(D, "custom_test_get", { p_test_id: r.id });
  okay(g);
  eq(g.available_by_section, [2, 3]);
  eq(g.section_question_ids.map((s) => s.length), [2, 3]);
  eq(g.recipe.removed, [Q.r5]);
  eq(g.recipe.scope.nodes, [N.series, N.mirror]);
  eq(g.recipe.sections.map((s) => s.count), [2, 3]);
  assert(!("pinned" in g.recipe), "the recipe never keeps the pins");
  eq(g.contents, [{ name: "Mirror Images", n: 3 }, { name: "Series", n: 2 }]);
  eq([g.attempt_list, g.sharing], [[], true]);
});

await test("update: rename (no longer auto), mode, timing; a running sitting keeps its own snapshot", async () => {
  const r = await create(D, { start: true, sections: [{ name: "A", nodes: null, count: 3, seconds: null }] });
  const u = await call(D, "custom_test_update", { p_test_id: r.id, p_patch: { name: "  Renamed\t", mode: "practice", timing: { kind: "total", seconds: 900 }, k: true } });
  okay(u);
  eq([u.test.name, u.test.name_auto, u.test.mode, u.test.timing, u.test.total_seconds], ["Renamed", false, "practice", "total", 900]);
  const snap = (await own("select mode, timing from public.custom_test_attempts where id = $1", [r.attempt.attempt.id]))[0];
  eq(snap, { mode: "exam", timing: "none" });
  const g = await call(D, "custom_test_get", { p_test_id: r.id });
  eq([g.recipe.mode, g.recipe.timing], ["practice", { kind: "total", seconds: 900 }]);
  refused(await call(D, "custom_test_update", { p_test_id: r.id, p_patch: { timing: { kind: "sections", section_seconds: [600] } } }), "bad_request", "one section cannot have section clocks");
  refused(await call(D, "custom_test_update", { p_test_id: r.id, p_patch: { name: "" } }), "bad_request");
  refused(await call(D, "custom_test_update", { p_test_id: r.id, p_patch: { mode: "live" } }), "bad_request");
  const two = await create(D, { sections: [{ name: "A", nodes: [N.series], count: 2, seconds: null }, { name: "B", nodes: [N.mirror], count: 2, seconds: null }], scope: scope({ nodes: [N.series, N.mirror] }) });
  const s = await call(D, "custom_test_update", { p_test_id: two.id, p_patch: { timing: { kind: "sections", section_seconds: [120, 180] } } });
  eq([s.test.timing, s.test.sections.map((x) => x.seconds)], ["sections", [120, 180]]);
  const started = await call(D, "custom_test_start", { p_test_id: two.id });
  eq(started.attempt.section_seconds, [120, 180]);
});

await test("delete and delete_many: own tests only, sittings go with them, at most ten at once", async () => {
  const r = await create(D, { start: true });
  eq(await call(D, "custom_test_delete", { p_test_id: r.id }), { ok: true, deleted: 1 });
  eq(await count("public.custom_test_attempts", "test_id = $1", [r.id]), 0);
  eq(await call(D, "custom_test_delete", { p_test_id: r.id }), { ok: true, deleted: 0 });
  const a = await create(D, {});
  const b = await create(D, {});
  eq(await call(D, "custom_test_delete_many", { p_test_ids: [a.id, b.id, randomUUID()] }), { ok: true, deleted: 2 });
  refused(await call(D, "custom_test_delete_many", { p_test_ids: Array.from({ length: 11 }, () => randomUUID()) }), "bad_request");
});

await test("practise my mistakes: one untimed section of the wrong (and skipped) questions still in the bank", async () => {
  const wrongOnly = await call(A, "custom_test_create_from_attempt", { p_attempt_id: graded, p_which: "wrong", p_name: "Mistakes", p_mode: "practice", p_client_token: randomUUID(), p_start: true });
  okay(wrongOnly);
  const ids = await idsOf(wrongOnly);
  eq(sorted(labels(ids)), sorted(["mNum", "m2"]));
  eq([wrongOnly.attempt.attempt.mode, wrongOnly.attempt.attempt.timing], ["practice", "none"]);
  const row = (await own("select from_attempt, timing, recipe from public.custom_tests where id = $1", [wrongOnly.id]))[0];
  eq([row.from_attempt, row.timing, row.recipe.from_attempt, row.recipe.from_test], [graded, "none", graded, practice.id]);
  const both = await call(A, "custom_test_create_from_attempt", { p_attempt_id: graded, p_which: "wrong_or_skipped", p_client_token: randomUUID() });
  eq(sorted(labels(await idsOf(both))), sorted(["mNum", "m2", "m3", "m4"]));
  refused(await call(A, "custom_test_create_from_attempt", { p_attempt_id: graded, p_which: "everything", p_client_token: randomUUID() }), "bad_request");
  refused(await call(B, "custom_test_create_from_attempt", { p_attempt_id: graded, p_client_token: randomUUID() }), "not_found");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[7] Sharing");

let shared;
let code;
await test("share: a ten-character code without look-alikes; the link shows the test and the sharer, never a question", async () => {
  shared = await create(A, { name: "Shared one", name_auto: false, sections: [{ name: "Part", nodes: null, count: 4, seconds: null }] });
  const s = await call(A, "custom_test_share", { p_test_id: shared.id, p_enable: true });
  okay(s);
  code = s.share_code;
  assert(/^[2-9a-hjkmnp-z]{10}$/.test(code), `code ${code}`);
  eq((await call(A, "custom_test_share", { p_test_id: shared.id, p_enable: true })).share_code, code, "sharing again keeps the code");
  const link = await call("anon", "custom_test_shared", { p_code: code.toUpperCase() });
  eq([link.alive, link.is_owner, link.mine, link.name, link.shared_by, link.question_count, link.sections], [true, false, null, "Shared one", "Rahul", 4, [{ name: "Part", count: 4 }]]);
  const json = JSON.stringify(link);
  for (const id of await idsOf(shared)) assert(!json.includes(id), "a question id on the share landing");
  eq((await call(A, "custom_test_shared", { p_code: code })).is_owner, true);
  eq((await call("anon", "custom_test_shared", { p_code: "nonsense!!" })).alive, false);
});

await test("accept: a copy of one's own; a second accept returns it; the owner gets their own test", async () => {
  const one = await call(B, "custom_test_accept", { p_code: code });
  okay(one);
  eq(await call(B, "custom_test_accept", { p_code: code }), one);
  eq(await call(A, "custom_test_accept", { p_code: code }), { ok: true, id: shared.id });
  const copy = (await own("select user_id, shared_from, shared_by, name_auto, sections from public.custom_tests where id = $1", [one.id]))[0];
  eq([copy.user_id, copy.shared_from, copy.shared_by, copy.name_auto], [B.id, shared.id, "Rahul", false]);
  eq(copy.sections.flatMap((s) => s.question_ids), await idsOf(shared));
  eq((await call(B, "custom_test_shared", { p_code: code })).mine, one.id);
  refused(await call(CREATOR, "custom_test_accept", { p_code: code }), "not_student");
  const back = await call(A, "custom_test_share", { p_test_id: one.id, p_enable: true });
  refused(back, "not_found", "the copy is B's, not A's");
  const bShare = await call(B, "custom_test_share", { p_test_id: one.id, p_enable: true });
  eq((await call("anon", "custom_test_shared", { p_code: bShare.share_code })).shared_by, bUsername, "no full name: the username");
});

await test("stop sharing: the link dies, copies stay; sharing switched off refuses a new link", async () => {
  eq(await call(A, "custom_test_share", { p_test_id: shared.id, p_enable: false }), { ok: true, share_code: null });
  eq((await call("anon", "custom_test_shared", { p_code: code })).alive, false);
  refused(await call(C, "custom_test_accept", { p_code: code }), "not_found");
  eq(await count("public.custom_tests", "shared_from = $1", [shared.id]), 1);
  await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { sharing: false } });
  try {
    refused(await call(A, "custom_test_share", { p_test_id: shared.id, p_enable: true }), "sharing_off");
    refused(await call(C, "custom_test_accept", { p_code: "abcdefghjk" }), "sharing_off");
    const live = await call(B, "custom_test_list");
    const bCode = live.tests.find((t) => t.share_code)?.share_code;
    const dead = await call("anon", "custom_test_shared", { p_code: bCode });
    eq([dead.alive, dead.sharing, dead.shared_by, dead.name], [false, false, bUsername, null]);
  } finally {
    await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { sharing: true } });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[8] Admin");

await test("the settings setter: admin only, ranges enforced, a merge that returns every value", async () => {
  await rejects(() => call(A, "admin_custom_test_settings_set", { p_settings: { enabled: false } }), /^Access Denied/, "a student");
  await rejects(() => call(CREATOR, "admin_custom_test_stats"), /^Access Denied/, "a creator");
  await rejects(() => call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_questions: 301 } }), /max_questions must be a whole number from 5 to 300/);
  await rejects(() => call(ADMIN, "admin_custom_test_settings_set", { p_settings: { enabled: "no" } }), /enabled must be true or false/);
  const s = await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_minutes: 120, something: 1 } });
  eq(s, { enabled: true, sharing: true, max_questions: 100, max_minutes: 120, max_tests_per_day: 200, max_saved: 500 });
  const row = await ownValue("select value from public.app_settings where key = 'custom_tests'");
  assert(!("something" in row), "an unknown key was stored");
  await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_minutes: 300 } });
});

await test("switched off: every student call says not_enabled, the bank has no groups, results stay", async () => {
  await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { enabled: false } });
  try {
    const bank = await call(A, "custom_test_bank");
    eq([bank.enabled, bank.groups], [false, []]);
    refused(await call(A, "custom_test_list"), "not_enabled");
    refused(await call(A, "custom_test_result", { p_attempt_id: graded }), "not_enabled");
    eq((await call("anon", "custom_test_shared", { p_code: "abcdefghjk" })).sharing, false);
    eq(await count("public.custom_test_attempts", "id = $1 and submitted_at is not null", [graded]), 1);
  } finally {
    await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { enabled: true } });
  }
  okay(await call(A, "custom_test_result", { p_attempt_id: graded }));
});

await test("a hand-broken settings row reads as the defaults, not as an error", async () => {
  const before = await ownValue("select value from public.app_settings where key = 'custom_tests'");
  await own(`update public.app_settings set value = '{"enabled": "yes", "max_questions": 9999, "max_saved": "many"}' where key = 'custom_tests'`);
  try {
    eq((await call(A, "custom_test_bank")).limits, { max_questions: 100, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 });
  } finally {
    await own("update public.app_settings set value = $1::jsonb where key = 'custom_tests'", [JSON.stringify(before)]);
  }
});

await test("stats: the console's one line of usage", async () => {
  const s = await call(ADMIN, "admin_custom_test_stats");
  okay(s);
  eq(Object.keys(s).sort(), ["attempts", "last7", "ok", "shared", "students", "submitted", "tests"]);
  eq(s.tests, await count("public.custom_tests"));
  eq(s.students, 4, "A, B (a copy), C and D");
  eq(Object.keys(s.last7).sort(), ["attempts", "students", "tests"]);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[9] What must never happen");

const STUDENT_CALLS = (t, att, q) => ({
  custom_test_tree: { p_scope: scope() },
  custom_test_questions: { p_scope: scope() },
  custom_test_create: { p_test: input() },
  custom_test_create_from_attempt: { p_attempt_id: att, p_client_token: randomUUID() },
  custom_test_list: {},
  custom_test_get: { p_test_id: t },
  custom_test_update: { p_test_id: t, p_patch: { name: "Mine now" } },
  custom_test_delete: { p_test_id: t },
  custom_test_delete_many: { p_test_ids: [t] },
  custom_test_start: { p_test_id: t },
  custom_test_save: { p_attempt_id: att, p_patch: { [q]: { a: "0" } } },
  custom_test_next_section: { p_attempt_id: att, p_patch: {} },
  custom_test_check: { p_attempt_id: att, p_question_id: q, p_answer: "0" },
  custom_test_submit: { p_attempt_id: att, p_patch: {} },
  custom_test_result: { p_attempt_id: att },
  custom_test_share: { p_test_id: t, p_enable: true },
  custom_test_accept: { p_code: "abcdefghjk" },
});
const snapshot = async () =>
  JSON.stringify({
    tests: await own("select * from public.custom_tests order by id"),
    attempts: await own("select * from public.custom_test_attempts order by id"),
    quota: await own("select * from public.custom_test_quota order by user_id, day"),
  });

await test("1. no correct_answer or answer_hint in anything returned before submit, except the one checked question", async () => {
  const leaks = [];
  for (const s of seen) {
    const json = JSON.stringify(s.result);
    if (json.includes(HINT) || json.includes("answer_hint")) leaks.push(`${s.name}: answer_hint`);
    if (["custom_test_check", "custom_test_result"].includes(s.name)) continue;
    if (json.includes("correct_answer")) leaks.push(`${s.name}: correct_answer`);
    const payloads = [s.result?.attempt?.sections ? s.result.attempt : null, s.result?.sections && s.result?.answers ? s.result : null].filter(Boolean);
    for (const p of payloads) {
      for (const [id, entry] of Object.entries(p.answers ?? {})) {
        if ("c" in entry && !(p.attempt.mode === "practice" && entry.x === true)) leaks.push(`${s.name}: a key on ${label(id)}`);
      }
    }
  }
  assert(leaks.length === 0, [...new Set(leaks)].join("; "));
  assert(seen.some((s) => s.name === "custom_test_check" && s.result?.correct_answer !== undefined), "the sweep saw no check at all");
});

await test("2. a draft, excluded, keyless, essay, junk or blank question never appears anywhere", async () => {
  const found = [];
  for (const s of seen) {
    const json = JSON.stringify(s.result, (k, v) => (k === "gone" ? undefined : v));
    for (const l of NEVER) if (json.includes(Q[l])) found.push(`${l} in ${s.name}`);
  }
  for (const l of NEVER) {
    if ((await count("public.custom_tests", "sections::text like $1", [`%${Q[l]}%`])) > 0) found.push(`${l} in a saved test`);
  }
  assert(found.length === 0, [...new Set(found)].join("; "));
});

await test("3. another student cannot read, start, save, grade, change, share or delete a test or sitting that is not theirs", async () => {
  const t = await create(A, { mode: "practice", start: true });
  const att = t.attempt.attempt.id;
  const q = t.attempt.sections[0].questions[0].id;
  const before = await snapshot();
  const calls = STUDENT_CALLS(t.id, att, q);
  for (const name of ["custom_test_get", "custom_test_update", "custom_test_start", "custom_test_save", "custom_test_next_section", "custom_test_check", "custom_test_submit", "custom_test_result", "custom_test_share", "custom_test_create_from_attempt"]) {
    refused(await call(B, name, calls[name]), "not_found", `B → ${name}`);
  }
  eq((await call(B, "custom_test_delete", calls.custom_test_delete)).deleted, 0);
  eq((await call(B, "custom_test_delete_many", calls.custom_test_delete_many)).deleted, 0);
  assert((await call(B, "custom_test_list")).tests.every((x) => x.id !== t.id), "A's test in B's list");
  assert((await snapshot()) === before, "a refused call changed something");
  const visible = await as(B, async () => (await db.query("select count(*)::int as n from public.custom_tests where user_id = $1", [A.id])).rows[0].n);
  eq(visible, 0, "B can read A's rows through the table");
  const mine = await as(A, async () => (await db.query("select count(*)::int as n from public.custom_test_attempts")).rows[0].n);
  eq(mine, await count("public.custom_test_attempts", "user_id = $1", [A.id]), "a student reads exactly their own sittings");
});

await test("4. a browser cannot write the three tables, and cannot send its own verdict", async () => {
  const t = (await own("select id from public.custom_tests where user_id = $1 limit 1", [A.id]))[0].id;
  const before = await snapshot();
  const writes = [
    `insert into public.custom_tests (user_id, name, categories, category_keys, language, recipe, mode, timing, sections, question_count) values ('${A.id}', 'x', '{}', '{}', 'en', '{}', 'exam', 'none', '[]', 0)`,
    `update public.custom_tests set name = 'x' where id = '${t}'`,
    `delete from public.custom_tests where id = '${t}'`,
    `update public.custom_test_attempts set answers = '{}', correct = 99`,
    `insert into public.custom_test_quota (user_id, day, created) values ('${A.id}', current_date - 1, 0)`,
    `delete from public.custom_test_quota`,
    `truncate public.custom_test_attempts`,
  ];
  for (const who of [A, "anon"]) {
    for (const sql of writes) await rejects(() => as(who, () => db.query(sql)), /permission denied/, `${who === "anon" ? "anon" : "a student"}: ${sql.slice(0, 50)}`);
  }
  await rejects(() => as("anon", () => db.query("select * from public.custom_tests")), /permission denied/, "anon reads custom_tests");
  assert((await snapshot()) === before, "a refused write changed something");
  const r = await create(A, { start: true });
  const q = r.attempt.sections[0].questions[0].id;
  await call(A, "custom_test_save", { p_attempt_id: r.attempt.attempt.id, p_patch: { [q]: { a: "0", k: true, x: true } } });
  const s = await call(A, "custom_test_submit", { p_attempt_id: r.attempt.attempt.id });
  eq(s.result.correct, 0, "a verdict sent by the browser was believed");
});

await test("5. no answer after the clock and grace, none in a locked section, none changed after a check", async () => {
  // Pinned in [5]; restated as one sweep over what was stored.
  const late = seen.filter((s) => s.name === "custom_test_save" && s.result?.reason === "time_up");
  assert(late.length >= 2, "the clock refusals were exercised");
  const checked = await ownValue("select answers -> $2 from public.custom_test_attempts where id = $1", [practice.attempt.attempt.id, Q.m1]);
  eq([checked.a, checked.k, checked.x], ["1", true, true]);
});

await test("6. no custom sitting ever reached attempts or responses", async () => {
  eq({ attempts: await count("public.attempts"), responses: await count("public.responses") }, mockRows);
});

await test("7. a retried create never makes a second test or uses the quota twice — whatever else the retry carries", async () => {
  // PGlite is one connection, so two requests cannot race here; the advisory
  // lock in custom_test_create is what makes a racing retry wait and then find
  // the token. What can be pinned is every retry after the first.
  const token = randomUUID();
  const tests = await count("public.custom_tests", "user_id = $1", [A.id]);
  const quota = () => ownValue("select created from public.custom_test_quota where user_id = $1 and day = (now() at time zone 'Asia/Kolkata')::date", [A.id]);
  const before = await quota();
  const first = await create(A, { client_token: token });
  const retries = [
    await create(A, { client_token: token }),
    await create(A, { client_token: token, name: "Another name", sections: [{ name: "x", nodes: null, count: 1, seconds: null }] }),
    await create(A, { client_token: token, scope: scope({ years: [1999] }) }),
  ];
  for (const r of retries) eq(r.id, first.id);
  eq(await count("public.custom_tests", "user_id = $1", [A.id]), tests + 1);
  eq(await quota(), before + 1);
  const lock = readMigration(MIGRATION).indexOf("pg_advisory_xact_lock(hashtextextended('custom_tests:' || v_uid::text, 0));");
  assert(lock > 0, "the per-student lock that serialises a racing retry");
});

await test("8. a creator and a visitor build and take nothing; a call without a user is an error, not a value", async () => {
  const t = await create(A, { start: true });
  const calls = STUDENT_CALLS(t.id, t.attempt.attempt.id, t.attempt.sections[0].questions[0].id);
  const before = await snapshot();
  for (const [name, args] of Object.entries(calls)) {
    refused(await call(CREATOR, name, args), "not_student", `creator → ${name}`);
    await rejects(() => call("anon", name, args), /permission denied for function/, `anon → ${name}`);
    await rejects(() => call({ id: null, email: "", type: "student" }, name, args), /Sign in to use custom tests/, `no user → ${name}`);
  }
  assert((await snapshot()) === before, "a refused call changed something");
  const err = await rejects(() => call({ id: null, type: "student" }, "custom_test_list"), /Sign in/);
  eq(err.code, "28000");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3b] The cap");

await test("the list stops at row 2,000 and says so; the count does not", async () => {
  await own("insert into public.exam_categories (name) values ('Zz Cap Exam') on conflict do nothing");
  const cap = await paper({ name: "Cap paper", category: "Zz Cap Exam" });
  const sec = await section(cap, "All");
  await own(
    `insert into public.parsed_questions (section_id, q_no, final_order, text, options, answer_type, correct_answer)
     select $1, g, g, 'Cap ' || g, '["a","b"]'::jsonb, 'single', '"0"'::jsonb from generate_series(1, 2005) g`,
    [sec]
  );
  const capScope = scope({ categories: ["zzcapexam"] });
  const last = await call(A, "custom_test_questions", { p_scope: capScope, p_page: 100, p_page_size: 20 });
  eq([last.total, last.pages, last.capped, last.questions.length], [2005, 100, true, 20]);
  const past = await call(A, "custom_test_questions", { p_scope: capScope, p_page: 101, p_page_size: 20 });
  eq([past.total, past.capped, past.questions.length], [2005, true, 0]);
  const odd = await call(A, "custom_test_questions", { p_scope: capScope, p_page: 67, p_page_size: 30 });
  eq(odd.questions.length, 20, "the page that straddles row 2,000 stops at it");
  const bank = await call("anon", "custom_test_bank");
  eq(bank.groups.at(-1).name, "Others", "a category no rule files sits under Others, last");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[10] The second paste");

await test("the whole file pasted again, with data in it: no error, nothing changed", async () => {
  const state = async () =>
    JSON.stringify({
      data: await snapshot(),
      settings: await own("select value from public.app_settings where key = 'custom_tests'"),
      functions: await own(
        `select p.proname, md5(pg_get_functiondef(p.oid)) as def, p.proacl::text as acl
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname like '%custom\\_test%' order by 1`
      ),
      policies: await own("select tablename, policyname, cmd, qual from pg_policies where tablename like 'custom\\_test%' order by 1, 2"),
      tables: await own("select relname, relacl::text from pg_class where relname like 'custom\\_test%' order by 1"),
    });
  const before = await state();
  const notices = await h.applyMigration(MIGRATION);
  assert(notices.some((n) => /^custom tests: \d+ functions/.test(n)), "the second paste did not reach its self-check");
  const after = await state();
  assert(before === after, "the second paste changed data, settings, a function, a grant or a policy");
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
