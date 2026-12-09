/**
 * CUSTOM TESTS — THE WORK A CALL DOES FOLLOWS WHAT IT RETURNS, NOT THE BANK
 *
 * Run with: node src/__tests__/custom-tests-sql-shape.test.mjs
 *           CT_SQL=<path> node ...   (run it against another copy of the migration)
 *
 * custom-tests-sql-speed.test.mjs times the SQL on a bank of 50,000 questions,
 * which takes minutes and is run by hand. This file pins the two things that
 * timing found, in a second, on a bank of 300, by counting the work instead of
 * the milliseconds:
 *
 *   [1] a build reads the text of the questions it picks, not of its whole pool.
 *       "The same question" is a fingerprint of the text and options, and
 *       working it out for every question of three categories cost more than
 *       the rest of the build together. Now the draw picks without reading any
 *       text and fingerprints only its picks; only when two picks (or a pick
 *       and a question already taken) turn out to be one question does it
 *       fingerprint the whole slice and deduplicate first, as before.
 *   [2] a build or a page of questions reads the student's past answers only
 *       when the scope filters on them. The tree reads them once (its history
 *       counts need them).
 *
 * Both are counted by wrapping custom_test__fingerprints and
 * custom_test__history (same signature, same answer) so that each call notes
 * how many ids it was asked for. And because the cheap way must not change
 * the draw, the rules are checked again on its slow path: a bank where half
 * the questions are twins (the same text in another case and spacing), a pin
 * whose twin is in the pool, and the spread over topics.
 *
 * PGlite is optional (not in package.json). Without it this prints one SKIP
 * line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { randomUUID } from "crypto";
import { readFileSync } from "fs";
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
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e?.message ?? e}`);
    failed++;
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}
const okay = (r, message) => assert(r && r.ok === true, `${message || "expected ok"}: got ${JSON.stringify(r).slice(0, 300)}`);

console.log("\nCUSTOM TESTS — THE WORK A CALL DOES\n");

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
  `)
);
if (process.env.CT_SQL) {
  await h.asOwner(() => db.exec(readFileSync(process.env.CT_SQL, "utf-8")));
  console.log(`  migration: ${process.env.CT_SQL}\n`);
} else {
  await h.applyMigration(MIGRATION);
}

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
  const claims = JSON.stringify({ sub: who.id, email: who.email, role: "authenticated", user_metadata: { user_type: who.type } });
  await db.exec("RESET ROLE");
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec("SET ROLE authenticated");
  try {
    return (await db.query(`select public.${name}(${list.join(", ")}) as result`, params)).rows[0].result;
  } finally {
    await db.exec("RESET ROLE");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}

// ─── the bank: one category, six topics of 50, every other question a twin ───
const S = { id: await h.createUser({ email: "sana@example.in" }), email: "sana@example.in", type: "student" };
const ADMIN = { id: h.adminId, email: h.adminEmail, type: null };
await call(ADMIN, "admin_custom_test_settings_set", { p_settings: { max_tests_per_day: 200, max_saved: 500, max_questions: 300 } });
const creator = await h.createUser({ email: "maker@example.in" });
const G = await ownValue("insert into public.exam_groups (name, sort_order) values ('Shape Group', 1) returning id");
await own("insert into public.exam_categories (name, group_id) values ('Shape Exam', $1)", [G]);
const root = await ownValue("insert into public.syllabus_nodes (parent_id, name, origin, review_status) values (null, 'Shape Exam', 'admin', 'approved') returning id");
const subject = await ownValue("insert into public.syllabus_nodes (parent_id, name, origin, review_status) values ($1, 'Subject', 'admin', 'approved') returning id", [root]);
const chapter = await ownValue("insert into public.syllabus_nodes (parent_id, name, origin, review_status) values ($1, 'Chapter', 'admin', 'approved') returning id", [subject]);
const TOPICS = [];
for (let t = 1; t <= 6; t++) {
  TOPICS.push(await ownValue("insert into public.syllabus_nodes (parent_id, name, origin, review_status) values ($1, $2, 'admin', 'approved') returning id", [chapter, `Topic ${t}`]));
}
// Two papers of the same category: the plain one, and the "twins" paper whose
// every question is a plain question again in another case and spacing.
const paper = async (name) => {
  const id = await ownValue(
    `insert into public.exams (user_id, name, exam_category, paper_type, paper_year, is_published, primary_language, supported_languages, published_languages)
     values ($1, $2, 'Shape Exam', 'pyq', 2024, true, 'en', '{en}', '{en}') returning id`,
    [creator, name]
  );
  return ownValue("insert into public.sections (exam_id, name, time_minutes, sort_order, language) values ($1, 'Main', 30, 0, 'en') returning id", [id]);
};
const plainSection = await paper("Plain paper");
const twinSection = await paper("Twin paper");
const TOPIC_OF = new Map(); // question id -> topic id
const CONTENT_OF = new Map(); // question id -> the plain question it is (itself, or its twin)
const insertQ = async (section, n, text, topic) =>
  ownValue(
    `insert into public.parsed_questions (section_id, q_no, final_order, text, options, answer_type, correct_answer, topic_id)
     values ($1, $2, $2, $3, '["Alpha","Bravo","Charlie","Delta"]'::jsonb, 'single', '"1"'::jsonb, $4) returning id`,
    [section, n, text, topic]
  );
const PLAIN = [];
for (let i = 0; i < 300; i++) {
  const topic = TOPICS[i % 6];
  const id = await insertQ(plainSection, i + 1, `<p>Plain question number ${i + 1} about topic ${i % 6}</p>`, topic);
  TOPIC_OF.set(id, topic);
  CONTENT_OF.set(id, id);
  PLAIN.push(id);
}
const TWINS = [];
for (let i = 0; i < 300; i += 2) {
  // The same text, upper case and spread out: one question for the draw.
  const id = await insertQ(twinSection, i + 1, `<P>PLAIN  question\tnumber ${i + 1}\n about TOPIC ${i % 6}</P>`, TOPICS[i % 6]);
  TOPIC_OF.set(id, TOPICS[i % 6]);
  CONTENT_OF.set(id, PLAIN[i]);
  TWINS.push(id);
}

// The student's past: ten plain questions answered in a mock sitting.
const attempt = await ownValue("insert into public.attempts (user_id, section_id, submitted_at) values ($1, $2, now()) returning id", [S.id, plainSection]);
const SEEN = PLAIN.slice(0, 10);
for (const q of SEEN) {
  await own("insert into public.responses (attempt_id, question_id, selected_answer, is_correct) values ($1, $2, '\"1\"', false)", [attempt, q]);
}

// ─── the counters ────────────────────────────────────────────────────────────
// Same signature and same rows as the real ones (read back from the database,
// so whichever copy of the migration is loaded is what is wrapped).
const wrap = async (name, note) => {
  const def = await ownValue(`select pg_get_functiondef('public.${name}'::regproc)`);
  const body = def.slice(def.indexOf("AS $function$") + 13, def.lastIndexOf("$function$")).trim().replace(/;\s*$/, "");
  await h.asOwner(() =>
    h.exec(`
      ${def
        .replace(/LANGUAGE sql/, "LANGUAGE plpgsql")
        .replace(/AS \$function\$[\s\S]*\$function\$/, `AS $function$ BEGIN ${note}; RETURN QUERY ${body}; END $function$`)};
    `)
  );
};
await wrap("custom_test__fingerprints",
  "PERFORM set_config('ct.fp_ids', (coalesce(nullif(current_setting('ct.fp_ids', true), ''), '0')::integer + coalesce(cardinality(p_ids), 0))::text, false)");
await wrap("custom_test__history",
  "PERFORM set_config('ct.history_calls', (coalesce(nullif(current_setting('ct.history_calls', true), ''), '0')::integer + 1)::text, false)");
const counters = async () => ({
  fp: Number((await ownValue("select coalesce(nullif(current_setting('ct.fp_ids', true), ''), '0')")) || 0),
  history: Number((await ownValue("select coalesce(nullif(current_setting('ct.history_calls', true), ''), '0')")) || 0),
});
const resetCounters = () => own("select set_config('ct.fp_ids', '0', false), set_config('ct.history_calls', '0', false)");

const KEY = "shapeexam";
const scope = (over = {}) => ({ categories: [KEY], language: "en", nodes: null, paper_types: null, years: null, papers: null, answer_types: null, history: "any", ...over });
const input = (over = {}) => ({
  name: "Shape",
  name_auto: false,
  scope: scope(),
  mode: "exam",
  timing: { kind: "none" },
  sections: [{ name: "All", nodes: null, count: 10, seconds: null }],
  pinned: [],
  removed: [],
  prefer_not: [],
  client_token: randomUUID(),
  allow_short: true,
  start: false,
  ...over,
});
const idsOf = async (testId) =>
  (await own("select s.o, x::uuid as id from public.custom_tests ct, jsonb_array_elements(ct.sections) with ordinality s(sec, o), jsonb_array_elements_text(s.sec -> 'question_ids') x where ct.id = $1", [testId]));
const POOL = PLAIN.length + TWINS.length;

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] a build reads the text of what it picks\n");
// ═════════════════════════════════════════════════════════════════════════════

await test(`a 10-question build from a pool of ${POOL}: at most a handful of fingerprints, not one per question of the pool`, async () => {
  // A third of the pool are twins, so ten picks now and then hold one
  // question twice; then the slow path is right to read everything. Over 20
  // builds, most must not.
  let cheap = 0;
  for (let i = 0; i < 20; i++) {
    await resetCounters();
    okay(await call(S, "custom_test_create", { p_test: input() }), "build");
    const { fp } = await counters();
    if (fp <= 10) cheap++;
  }
  assert(cheap >= 15, `only ${cheap} of 20 ten-question builds stayed away from the pool's text (each read ${POOL})`);
});

await test("the slow path still keeps twins apart: a build of every question takes each content once", async () => {
  const made = await call(S, "custom_test_create", { p_test: input({ sections: [{ name: "All", nodes: null, count: 300, seconds: null }] }) });
  okay(made);
  const ids = (await idsOf(made.id)).map((r) => r.id);
  const contents = ids.map((id) => CONTENT_OF.get(id));
  assert(ids.length === 300, `drew ${ids.length}, want 300 (300 distinct contents in a pool of ${POOL})`);
  assert(new Set(contents).size === 300, "two questions with the same content in one test");
});

await test("a pin's twin is never drawn beside it, in its section or another", async () => {
  for (let i = 0; i < 15; i++) {
    const pin = PLAIN[2 * i]; // every even plain question has a twin
    const twin = TWINS[i];
    const made = await call(S, "custom_test_create", {
      p_test: input({
        pinned: [pin],
        sections: [
          { name: "One", nodes: null, count: 30, seconds: null },
          { name: "Two", nodes: [TOPIC_OF.get(twin)], count: 40, seconds: null },
        ],
      }),
    });
    okay(made);
    const ids = (await idsOf(made.id)).map((r) => r.id);
    assert(ids.includes(pin), "the pin was not honoured");
    assert(!ids.includes(twin), "the pin's twin was drawn too");
    assert(new Set(ids.map((id) => CONTENT_OF.get(id))).size === ids.length, "two questions with one content");
  }
});

await test("the spread over topics holds on both paths: 12 from six topics is two each, 9 is one or two each", async () => {
  for (const [count, lo, hi] of [[12, 2, 2], [9, 1, 2], [60, 10, 10]]) {
    for (let i = 0; i < 10; i++) {
      const made = await call(S, "custom_test_create", { p_test: input({ sections: [{ name: "All", nodes: null, count, seconds: null }] }) });
      okay(made);
      const per = new Map(TOPICS.map((t) => [t, 0]));
      for (const { id } of await idsOf(made.id)) per.set(TOPIC_OF.get(id), per.get(TOPIC_OF.get(id)) + 1);
      const n = [...per.values()];
      assert(n.every((x) => x >= lo && x <= hi), `a build of ${count}: per topic ${n.join(", ")}, want ${lo}..${hi} each`);
    }
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] the student's past answers are read only when they are used\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("a build and a page of questions with history 'any' never read the past", async () => {
  await resetCounters();
  okay(await call(S, "custom_test_create", { p_test: input() }));
  okay(await call(S, "custom_test_questions", { p_scope: scope(), p_page: 1, p_page_size: 20 }));
  const { history } = await counters();
  assert(history === 0, `the past was read ${history} time(s)`);
});

await test("history 'wrong' reads it, and builds and lists only those; the tree reads it once and counts it", async () => {
  await resetCounters();
  const made = await call(S, "custom_test_create", { p_test: input({ scope: scope({ history: "wrong" }), sections: [{ name: "All", nodes: null, count: 50, seconds: null }] }) });
  okay(made);
  const ids = (await idsOf(made.id)).map((r) => r.id);
  // The ten answered wrong (their twins were never answered).
  assert(ids.length === 10 && ids.every((id) => SEEN.includes(id)), `the build took ${ids.length}: ${ids.length === 10 ? "not the ten wrong ones" : ""}`);
  const page = await call(S, "custom_test_questions", { p_scope: scope({ history: "wrong" }), p_page: 1, p_page_size: 30 });
  okay(page);
  assert(page.total === 10, `the page counts ${page.total}, want 10`);
  assert((await counters()).history >= 2, "a history filter was applied without reading the history");

  await resetCounters();
  const tree = await call(S, "custom_test_tree", { p_scope: scope() });
  okay(tree);
  assert(tree.facets.history.wrong === 10 && tree.facets.history.unseen === POOL - 10,
    `tree history ${JSON.stringify(tree.facets.history)}, want wrong 10, unseen ${POOL - 10}`);
  const { history } = await counters();
  assert(history === 1, `the tree read the past ${history} times, want once`);
});

await test("a browser cannot ask for the past to be read: with_seen in a scope is dropped like any unknown key", async () => {
  await resetCounters();
  okay(await call(S, "custom_test_questions", { p_scope: { ...scope(), with_seen: true }, p_page: 1, p_page_size: 5 }));
  assert((await counters()).history === 0, "with_seen from a browser reached the bank");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] a call about a few questions reads those questions, not the table\n");
// ═════════════════════════════════════════════════════════════════════════════

// Another category of 20,000 questions, so that reading the whole table (or
// the whole bank) is a number nobody can miss. The planner cannot see how few
// rows the bank function returns: the answer key and the cards joined it to
// parsed_questions by a hash over the whole table, and a list of a few hundred
// ids walked every published section of every paper.
await own("insert into public.exam_categories (name, group_id) values ('Filler Exam', $1)", [G]);
const fillerExam = await ownValue(
  `insert into public.exams (user_id, name, exam_category, paper_type, paper_year, is_published, primary_language, supported_languages, published_languages)
   values ($1, 'Filler paper', 'Filler Exam', 'mock', null, true, 'en', '{en}', '{en}') returning id`,
  [creator]
);
await h.asOwner(() =>
  h.exec(`
    insert into public.sections (exam_id, name, time_minutes, sort_order, language)
    select '${fillerExam}', 'Filler ' || i, 30, i, 'en' from generate_series(1, 200) i;
    insert into public.parsed_questions (section_id, q_no, final_order, text, options, answer_type, correct_answer)
    select s.id, n, n, 'Filler ' || s.sort_order || '.' || n, '["A","B","C","D"]'::jsonb, 'single', '"1"'::jsonb
    from public.sections s cross join generate_series(1, 100) n where s.exam_id = '${fillerExam}';
    analyze;
  `)
);
const TABLE = Number(await ownValue("select count(*) from public.parsed_questions"));
/** Rows of parsed_questions a call read: sequential and through any index. */
async function reads(fn) {
  const now = async () => {
    await own("select pg_stat_force_next_flush()");
    return Number(await ownValue("select coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0) from pg_stat_user_tables where relname = 'parsed_questions'"));
  };
  const before = await now();
  const out = await fn();
  return { n: (await now()) - before, out };
}
const LIMIT = Math.floor(TABLE / 5);

await test(`a practice check, a start, a submit, a result and a question page of a 300-question test each read far fewer than the ${TABLE} questions`, async () => {
  const made = await call(S, "custom_test_create", {
    p_test: input({ mode: "practice", start: true, sections: [{ name: "All", nodes: null, count: 300, seconds: null }] }),
  });
  okay(made);
  const sitting = made.attempt.attempt.id;
  const asked = made.attempt.sections.flatMap((s) => s.questions.map((q) => q.id));
  assert(asked.length === 300, `the sitting holds ${asked.length}`);
  const seen = [];
  const note = async (label, fn) => {
    const { n, out } = await reads(fn);
    okay(out, label);
    seen.push(`${label} ${n}`);
    return n;
  };
  const worst = Math.max(
    await note("check", () => call(S, "custom_test_check", { p_attempt_id: sitting, p_question_id: asked[0], p_answer: "1" })),
    await note("start", () => call(S, "custom_test_start", { p_test_id: made.id })),
    await note("submit", () => call(S, "custom_test_submit", { p_attempt_id: sitting, p_patch: { [asked[1]]: { a: "0" } } })),
    await note("result", () => call(S, "custom_test_result", { p_attempt_id: sitting })),
    await note("page", () => call(S, "custom_test_questions", { p_scope: scope(), p_page: 1, p_page_size: 20 })),
    await note("ids", () => call(S, "custom_test_questions", { p_scope: scope(), p_ids: asked.slice(0, 100) }))
  );
  assert(worst < LIMIT, `rows of parsed_questions read: ${seen.join(", ")} (a fifth of the table is ${LIMIT})`);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] the saved list asks the bank once, not once per test\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("the list counts `missing` for its 30 most recent tests with one look at the bank", async () => {
  const def = await ownValue("select pg_get_functiondef('public.custom_test__bank'::regproc)");
  await h.asOwner(() =>
    h.exec(def.replace(/\bBEGIN\b/, "BEGIN PERFORM set_config('ct.bank_calls', (coalesce(nullif(current_setting('ct.bank_calls', true), ''), '0')::integer + 1)::text, false);"))
  );
  const saved = Number(await ownValue("select count(*) from public.custom_tests where user_id = $1", [S.id]));
  assert(saved > 30, `only ${saved} saved tests`);
  await own("select set_config('ct.bank_calls', '0', false)");
  const list = await call(S, "custom_test_list");
  okay(list);
  const calls = Number(await ownValue("select current_setting('ct.bank_calls', true)"));
  assert(calls <= 2, `the bank was asked ${calls} times for one list of ${saved}`);
  // And the numbers are still right: every test is whole, so nothing is missing,
  // and past the 30th the list does not say.
  assert(list.tests.slice(0, 30).every((t) => t.missing === 0), "a whole test reported missing questions");
  assert(list.tests.slice(30).every((t) => t.missing === null), "missing given past the 30th test");
  await own("update public.exams set is_published = false where id = (select exam_id from public.sections where id = $1)", [twinSection]);
  const after = await call(S, "custom_test_list");
  const expected = async (t) =>
    Number(await ownValue(
      `select count(*) from public.custom_tests ct, jsonb_array_elements(ct.sections) s, jsonb_array_elements_text(s -> 'question_ids') x
       where ct.id = $1 and x::uuid = any($2::uuid[])`, [t.id, pgArray(TWINS)]));
  for (const t of after.tests.slice(0, 30)) {
    const want = await expected(t);
    assert(t.missing === want, `test ${t.name}: missing ${t.missing}, want ${want} (its questions from the unpublished paper)`);
  }
  await own("update public.exams set is_published = true where id = (select exam_id from public.sections where id = $1)", [twinSection]);
});

console.log("\n────────────────────────────────────────────────────────────");
console.log(`  ${passed} passed, ${failed} failed`);
console.log("────────────────────────────────────────────────────────────\n");
await h.close();
process.exit(failed > 0 ? 1 : 0);
