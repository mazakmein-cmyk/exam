/**
 * CUSTOM TESTS — HOW FAST THE SQL IS ON A BANK OF PRODUCTION SIZE
 *
 * Run with:  CT_SPEED=1 node src/__tests__/custom-tests-sql-speed.test.mjs
 * (without CT_SPEED=1 it prints SKIP and exits 0, so the normal run stays fast)
 *
 * The other custom-tests SQL files run on a bank of a few dozen questions,
 * where everything is instant and nothing can be seen. This one builds, in
 * PGlite, a bank the size the plan is written for:
 *
 *   4 exam groups, 20 categories (one with no syllabus root at all), 300
 *   papers (a fifth of them in English and Hindi, a few unpublished), about
 *   50,000 bank questions plus their Hindi twins, a syllabus of ~340 nodes per
 *   category (some pending), and ONE student with 100 saved tests, their
 *   graded sittings, and 5,000 past mock answers.
 *
 * Then it times, warm, as that student, every call a screen makes: the bank,
 * the tree (one category, three, each filter, with history), the question
 * list (page 1, page 100, 100 ids), the build (25 questions; 100 in six
 * sections with pins and removals), start, save, next_section, check, submit,
 * result, list and get. It prints a table.
 *
 * PGlite is one WebAssembly thread and several times slower than the
 * database the app runs on, so the absolute numbers mean little. What this
 * file guards is SHAPE: each call has a bound, set generously (several times
 * what it measured when written), and the bound is broken only by a call
 * that has started to scan the whole bank when it names one category, or to
 * call a function per row of the bank, or to grow with the student's history
 * faster than it should. A broken bound fails the run.
 *
 * What it found when first run (2026-12-05) is pinned, in a second and by
 * counting work rather than time, in custom-tests-sql-shape.test.mjs: a build
 * fingerprinted its whole pool, the answer key and the cards read the whole
 * questions table for one id, a list of a few hundred ids walked the whole
 * bank, the saved list planned the bank once per test, and every build read
 * the student's history whether it was used or not.
 *
 *   CT_SPEED_SQL=<path>   time another copy of the migration (before/after)
 *   CT_SPEED_SCALE=<n>    questions per section (default 40 -> ~48k English)
 *
 * PGlite is optional (it is not in package.json); without it this file prints
 * one SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { randomUUID } from "crypto";
import { readFileSync } from "fs";
import { createHarness, readMigration } from "./helpers/pgliteHarness.mjs";

if (process.env.CT_SPEED !== "1") {
  console.log("SKIP — custom-tests-sql-speed builds a 50,000-question bank; run it with CT_SPEED=1");
  process.exit(0);
}

const MIGRATION = "20261204000000_custom_tests.sql";
const PREDECESSORS = [
  "20260727000000_exam_categories.sql",
  "20261129000000_question_topics.sql",
  "20261202000000_exam_groups.sql",
  "20260918000000_app_settings_paper_year_max.sql",
];
const PER_SECTION = Number(process.env.CT_SPEED_SCALE || 40);

console.log("\nCUSTOM TESTS — THE SQL AT PRODUCTION SIZE\n");
const h = await createHarness({ migrations: PREDECESSORS });
const db = h.db;
const own = (sql, params) => h.asOwner(() => h.query(sql, params));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));
const ownExec = (sql) => h.asOwner(() => h.exec(sql));

function lift(file, name) {
  const sql = readMigration(file);
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (start < 0) throw new Error(`${file} no longer defines ${name}`);
  const open = sql.indexOf("AS $$", start);
  const end = sql.indexOf("$$;", open + 5);
  return sql.slice(start, end + 3);
}

// attempts and responses as production has them, with production's indexes
// (20251017120819, 20260330000000, 20260829000000): history reads them.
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
    CREATE INDEX idx_attempts_user_submitted ON public.attempts (user_id, submitted_at DESC) WHERE submitted_at IS NOT NULL;
    CREATE INDEX idx_attempts_user_id ON public.attempts (user_id);
    CREATE TABLE public.responses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      attempt_id uuid NOT NULL REFERENCES public.attempts(id) ON DELETE CASCADE,
      question_id uuid NOT NULL REFERENCES public.parsed_questions(id) ON DELETE CASCADE,
      selected_answer jsonb,
      is_correct boolean,
      time_spent_seconds integer,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (attempt_id, question_id)
    );
    CREATE INDEX idx_responses_attempt_id ON public.responses (attempt_id);
    ${lift("20260839000000_unicode_numeric_answer_match.sql", "mock_answer_norm")}
    ${lift("20260828000000_exam_analytics_summary.sql", "grade_mock_answer")}
    ${lift("20260843000000_marks_scored_in_db.sql", "mock_has_answer")}
  `)
);

const sqlPath = process.env.CT_SPEED_SQL;
const migrationSql = sqlPath ? readFileSync(sqlPath, "utf-8").replace(/\r\n/g, "\n") : readMigration(MIGRATION);
await h.asOwner(() => db.exec(migrationSql));
console.log(`  migration: ${sqlPath || MIGRATION}`);

// ─── calling as a student ────────────────────────────────────────────────────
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
  const claims =
    who === "anon"
      ? JSON.stringify({ role: "anon" })
      : JSON.stringify({ sub: who.id, email: who.email, role: "authenticated", user_metadata: { user_type: who.type } });
  await db.exec("RESET ROLE");
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec(who === "anon" ? "SET ROLE anon" : "SET ROLE authenticated");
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

// ─── the seed ────────────────────────────────────────────────────────────────
const seedStarted = Date.now();
const creatorId = await h.createUser({ email: "creator@example.in" });
const studentId = await h.createUser({ email: "student@example.in" });
const S = { id: studentId, email: "student@example.in", type: "student" };

await ownExec(`
  insert into public.exam_groups (name, sort_order) values ('Group A', 1), ('Group B', 2), ('Group C', 3), ('Group D', 4);
  insert into public.exam_categories (name, group_id)
  select 'Category ' || lpad(i::text, 2, '0'),
         (select g.id from public.exam_groups g where g.name = 'Group ' || chr(64 + 1 + (i - 1) / 5))
  from generate_series(1, 20) i;
`);
// The syllabus: a root per category except category 20 (a category nobody has
// tagged), 8 subjects x 6 chapters x 6 topics, about one node in twenty pending.
await ownExec(`
  insert into public.syllabus_nodes (parent_id, name, origin, review_status)
  select null, 'Category ' || lpad(i::text, 2, '0'), 'seed', 'approved' from generate_series(1, 19) i;
  insert into public.syllabus_nodes (parent_id, name, origin, review_status)
  select r.id, 'Subject ' || s, 'seed', 'approved'
  from public.syllabus_nodes r cross join generate_series(1, 8) s where r.level = 1;
  insert into public.syllabus_nodes (parent_id, name, origin, review_status)
  select p.id, 'Chapter ' || c, 'seed', case when (hashtext(p.id::text || c) % 20) = 0 then 'pending' else 'approved' end
  from public.syllabus_nodes p cross join generate_series(1, 6) c where p.level = 2;
  insert into public.syllabus_nodes (parent_id, name, origin, review_status)
  select p.id, 'Topic ' || t, 'seed', case when (hashtext(p.id::text || t) % 20) = 0 then 'pending' else 'approved' end
  from public.syllabus_nodes p cross join generate_series(1, 6) t where p.level = 3;
`);
// 15 papers per category, 4 English sections each; every fifth paper also in
// Hindi; one paper in fifteen unpublished.
await ownExec(
  `
  insert into public.exams (user_id, name, exam_category, paper_type, paper_year, is_published,
                            primary_language, supported_languages, published_languages, total_time_minutes)
  select '${creatorId}'::uuid, 'Category ' || lpad(c::text, 2, '0') || ' paper ' || lpad(p::text, 2, '0'),
         -- two spellings of one category: the key is what matters
         case when p % 4 = 0 then 'category ' || lpad(c::text, 2, '0') else 'Category ' || lpad(c::text, 2, '0') end,
         case when p % 3 = 0 then 'mock' else 'pyq' end,
         case when p % 3 = 0 then null else 2010 + (p % 15) end,
         p % 15 <> 7,
         'en',
         case when p % 5 = 0 then '{en,hi}'::text[] else '{en}'::text[] end,
         case when p % 5 = 0 then '{en,hi}'::text[] else '{en}'::text[] end,
         case when p % 2 = 0 then 60 end
  from generate_series(1, 20) c cross join generate_series(1, 15) p;
  insert into public.sections (exam_id, name, time_minutes, sort_order, language)
  select e.id, 'Section ' || s, 15, s, l
  from public.exams e cross join generate_series(1, 4) s cross join unnest(e.published_languages) l;
  `
);
// Each category's topics as one array, for spreading questions over them.
await ownExec(`
  create temporary table seed_topics as
  select r.name as cat, array_agg(t.id order by t.id) as ids
  from public.syllabus_nodes r join public.syllabus_nodes t on t.root_id = r.id and t.level = 4
  where r.level = 1
  group by r.name;
`);
await own(
  `
  insert into public.parsed_questions
    (section_id, q_no, final_order, text, options, answer_type, correct_answer, topic_id, is_excluded)
  select s.id, q, q,
         '<p>Q' || s.language || ' ' || left(md5(s.id::text || q), 12) || ' ' ||
           repeat('Which of the following statements about the passage above is correct? ', 3) || '</p>',
         case when q % 17 = 0 then '[]'::jsonb
              else jsonb_build_array('Option A ' || q, 'Option B ' || q, 'Option C ' || q, 'Option D ' || q) end,
         case when q % 17 = 0 then 'numeric' when q % 11 = 0 then 'multi' else 'single' end,
         case when q % 17 = 0 then '"42"'::jsonb when q % 11 = 0 then '["0","2"]'::jsonb else '"1"'::jsonb end,
         case when q % 10 = 0 then null
              else st.ids[1 + abs(hashtext(s.id::text || q)) % cardinality(st.ids)] end,
         q % 50 = 0
  from public.sections s
  join public.exams e on e.id = s.exam_id
  left join seed_topics st on st.cat = initcap(e.exam_category)
  cross join generate_series(1, $1::int) q
  `,
  [PER_SECTION]
);
await ownExec("analyze");

// The student: 5,000 past mock answers over 50 sittings, a fifth of them wrong.
await ownExec(
  `
  insert into public.attempts (user_id, section_id, submitted_at)
  select '${studentId}'::uuid, s.id, now() - make_interval(days => i)
  from (select id, row_number() over (order by id) as rn from public.sections where language = 'en') s
  join generate_series(1, 50) i on s.rn = i * 7;
  insert into public.responses (attempt_id, question_id, selected_answer, is_correct)
  select a.id, q.id, '"1"', (abs(hashtext(q.id::text)) % 5) <> 0
  from public.attempts a
  cross join lateral (
    select pq.id from public.parsed_questions pq
    join public.sections s on s.exam_id = (select exam_id from public.sections where id = a.section_id) and s.language = 'en'
    where pq.section_id = s.id
    order by pq.id limit 100
  ) q
  where a.user_id = '${studentId}'::uuid;
  `
);
await call({ id: h.adminId, email: h.adminEmail, type: null }, "admin_custom_test_settings_set", {
  p_settings: { max_tests_per_day: 200, max_saved: 500, max_questions: 300 },
});

const counts = await own(`
  select (select count(*) from public.parsed_questions)::int as questions,
         (select count(*) from public.exams)::int as papers,
         (select count(*) from public.syllabus_nodes)::int as nodes,
         (select count(*) from public.responses)::int as past_answers
`);
const bankSize = await ownValue("select count(*)::int from public.custom_test__bank(NULL, NULL, NULL)");

// Categories 01..05 are Group A; the student builds there.
const CAT = (i) => "category" + String(i).padStart(2, "0");
const scope = (over = {}) => ({
  categories: [CAT(1)],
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
  name: "Speed test",
  name_auto: true,
  scope: scope(),
  mode: "exam",
  timing: { kind: "none" },
  sections: [{ name: "All", nodes: null, count: 25, seconds: null }],
  pinned: [],
  removed: [],
  prefer_not: [],
  client_token: randomUUID(),
  allow_short: true,
  start: false,
  ...over,
});

// 100 saved tests, 60 of them sat and graded with 20 answers each.
for (let i = 0; i < 100; i++) {
  const made = await call(S, "custom_test_create", { p_test: input({ scope: scope({ categories: [CAT(1 + (i % 5))] }), start: i < 60, mode: i % 2 ? "practice" : "exam" }) });
  if (!made.ok) throw new Error("seed create failed: " + JSON.stringify(made));
  if (i < 60) {
    const att = made.attempt;
    const ids = att.sections.flatMap((s) => s.questions.map((q) => q.id)).slice(0, 20);
    const patch = Object.fromEntries(ids.map((id, k) => [id, { a: String(k % 4), t: 30, v: true }]));
    await call(S, "custom_test_submit", { p_attempt_id: att.attempt.id, p_patch: patch });
  }
}
await ownExec("analyze");
console.log(
  `  seed: ${counts[0].questions} questions (${bankSize} in the bank, every language), ${counts[0].papers} papers, ` +
    `${counts[0].nodes} syllabus nodes, ${counts[0].past_answers} past answers, 100 saved tests — ${((Date.now() - seedStarted) / 1000).toFixed(0)} s\n`
);

// ─── the timings ─────────────────────────────────────────────────────────────
const rows = [];
let failed = 0;
async function time(label, bound, fn, { runs = 3, warm = true } = {}) {
  if (warm) await fn();
  const ms = [];
  let last;
  // Medians of 5: PGlite's timings wander by a factor of two run to run.
  runs = Math.max(runs, runs === 1 ? 1 : 5);
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    last = await fn();
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  const median = ms[Math.floor(ms.length / 2)];
  const ok = median <= bound;
  if (!ok) failed++;
  rows.push({ label, median, bound, ok });
  console.log(`  ${ok ? "  " : "❌"} ${label.padEnd(58)} ${median.toFixed(0).padStart(7)} ms   (bound ${bound} ms)`);
  return last;
}
const must = (r, what) => {
  if (!r || r.ok !== true) throw new Error(`${what}: ${JSON.stringify(r).slice(0, 300)}`);
  return r;
};

await time("bank, as a visitor", 8000, () => call("anon", "custom_test_bank"));
await time("bank, as the student", 8000, () => call(S, "custom_test_bank"));

const tree1 = await time("tree: one category", 4000, () => call(S, "custom_test_tree", { p_scope: scope() }));
must(tree1, "tree");
await time("tree: three categories", 8000, () => call(S, "custom_test_tree", { p_scope: scope({ categories: [CAT(1), CAT(2), CAT(3)] }) }));
await time("tree: one category, paper type pyq", 4000, () => call(S, "custom_test_tree", { p_scope: scope({ paper_types: ["pyq"] }) }));
await time("tree: one category, years 2015-2018", 4000, () =>
  call(S, "custom_test_tree", { p_scope: scope({ years: [2015, 2016, 2017, 2018] }) })
);
const somePapers = tree1.facets.papers.slice(0, 3).map((p) => p.id);
await time("tree: one category, three papers", 4000, () => call(S, "custom_test_tree", { p_scope: scope({ papers: somePapers }) }));
await time("tree: one category, numeric only", 4000, () => call(S, "custom_test_tree", { p_scope: scope({ answer_types: ["numeric"] }) }));
await time("tree: one category, history unseen", 4000, () => call(S, "custom_test_tree", { p_scope: scope({ history: "unseen" }) }));
await time("tree: one category, history wrong", 4000, () => call(S, "custom_test_tree", { p_scope: scope({ history: "wrong" }) }));

const subjects = tree1.nodes.filter((n) => n.level === 2).map((n) => n.id);
const topics = tree1.nodes.filter((n) => n.level === 4).map((n) => n.id);
await time("questions: page 1", 4000, () => call(S, "custom_test_questions", { p_scope: scope(), p_page: 1, p_page_size: 20 }));
await time("questions: page 100", 4000, () => call(S, "custom_test_questions", { p_scope: scope(), p_page: 100, p_page_size: 20 }));
await time("questions: page 1, three subjects ticked", 4000, () =>
  call(S, "custom_test_questions", { p_scope: scope({ nodes: subjects.slice(0, 3) }), p_page: 1, p_page_size: 20 })
);
const page = await call(S, "custom_test_questions", { p_scope: scope(), p_page: 1, p_page_size: 30 });
const hundred = (await own(
  `select b.id from public.custom_test__bank('en', array['${CAT(1)}'], NULL) b order by b.id limit 100`
)).map((r) => r.id);
await time("questions: 100 ids", 3000, () => call(S, "custom_test_questions", { p_scope: scope(), p_ids: hundred }));

const created25 = await time("create: 25 questions, one section", 6000, () => call(S, "custom_test_create", { p_test: input() }), { warm: true });
must(created25, "create 25");
// Two sections over everything, then four narrowed to one subject each.
const sixSections = [0, 1, 2, 3, 4, 5].map((i) => ({
  name: `Part ${i + 1}`,
  nodes: i < 2 ? null : [subjects[i - 2]],
  count: i < 4 ? 17 : 16,
  seconds: 600,
}));
const big = () =>
  input({
    scope: scope({ categories: [CAT(1), CAT(2), CAT(3)] }),
    sections: sixSections,
    timing: { kind: "sections" },
    pinned: page.questions.slice(0, 10).map((q) => q.id),
    removed: hundred.slice(50, 100),
    prefer_not: hundred.slice(0, 50),
  });
const created100 = await time("create: 100 questions, 6 sections, 10 pins, 50 removed", 12000, () => call(S, "custom_test_create", { p_test: big() }));
must(created100, "create 100");
if (created100.question_count !== 100) throw new Error(`the big build drew ${created100.question_count}`);

// Taking: a fresh 100-question practice test, untimed.
const takeTest = must(
  await call(S, "custom_test_create", {
    p_test: input({ scope: scope({ categories: [CAT(1), CAT(2), CAT(3)] }), mode: "practice", sections: [{ name: "All", nodes: null, count: 100, seconds: null }] }),
  }),
  "take test"
);
const started = await time("start: a 100-question test (resume)", 3000, () => call(S, "custom_test_start", { p_test_id: takeTest.id }));
must(started, "start");
const attemptId = started.attempt.id;
const qids = started.sections.flatMap((s) => s.questions.map((q) => q.id));
let n = 0;
await time("save: 10 answers", 1500, () => {
  n++;
  const patch = Object.fromEntries(qids.slice(0, 10).map((id) => [id, { a: String(n % 4), t: n, v: true }]));
  return call(S, "custom_test_save", { p_attempt_id: attemptId, p_patch: patch });
});
let c = 10;
await time("check: one practice answer", 1500, () => call(S, "custom_test_check", { p_attempt_id: attemptId, p_question_id: qids[c++], p_answer: "1" }), { warm: false });
await time("start: resume with 60 answers saved", 3000, async () => {
  const patch = Object.fromEntries(qids.slice(0, 60).map((id) => [id, { a: "2", t: 5 }]));
  await call(S, "custom_test_save", { p_attempt_id: attemptId, p_patch: patch });
  return call(S, "custom_test_start", { p_test_id: takeTest.id });
});
// Submit is once per sitting: time five sittings of five copies.
const copies = [];
for (let i = 0; i < 5; i++) {
  const t = must(
    await call(S, "custom_test_create", {
      p_test: input({ scope: scope({ categories: [CAT(1), CAT(2), CAT(3)] }), start: true, sections: [{ name: "All", nodes: null, count: 100, seconds: null }] }),
    }),
    "submit copy"
  );
  const ids = t.attempt.sections.flatMap((s) => s.questions.map((q) => q.id));
  await call(S, "custom_test_save", { p_attempt_id: t.attempt.attempt.id, p_patch: Object.fromEntries(ids.slice(0, 80).map((id, k) => [id, { a: String(k % 4), t: 20 }])) });
  copies.push(t.attempt.attempt.id);
}
let k = 0;
await time("submit: 100 questions, 80 answered", 4000, () => call(S, "custom_test_submit", { p_attempt_id: copies[k++] }), { warm: false });
const result = await time("result: 100 questions", 4000, () => call(S, "custom_test_result", { p_attempt_id: copies[0] }));
must(result, "result");
// The admin's ceiling: a 300-question test. A list of a few hundred ids once
// made the bank walk every published section; these four would read the bank.
const t300 = must(
  await call(S, "custom_test_create", {
    p_test: input({ scope: scope({ categories: [CAT(1), CAT(2), CAT(3)] }), mode: "practice", start: true, sections: [{ name: "All", nodes: null, count: 300, seconds: null }] }),
  }),
  "300"
);
const a300 = t300.attempt.attempt.id;
const q300 = t300.attempt.sections.flatMap((s) => s.questions.map((q) => q.id));
await time("start: a 300-question test (resume)", 3000, () => call(S, "custom_test_start", { p_test_id: t300.id }));
let c3 = 0;
await time("check: one answer in a 300-question test", 1500, () => call(S, "custom_test_check", { p_attempt_id: a300, p_question_id: q300[c3++], p_answer: "1" }), { warm: false });
await time("submit: 300 questions", 4000, () => call(S, "custom_test_submit", { p_attempt_id: a300 }), { warm: false, runs: 1 });
await time("result: 300 questions", 4000, () => call(S, "custom_test_result", { p_attempt_id: a300 }));
await time("list: 100+ saved tests", 6000, () => call(S, "custom_test_list"));
await time("get: a 100-question test", 3000, () => call(S, "custom_test_get", { p_test_id: takeTest.id }));
const sect = must(
  await call(S, "custom_test_create", { p_test: big() }),
  "sectional"
);
const sectStart = must(await call(S, "custom_test_start", { p_test_id: sect.id }), "sectional start");
await time("next_section: one step", 1500, () => call(S, "custom_test_next_section", { p_attempt_id: sectStart.attempt.id, p_patch: {} }), {
  warm: false,
  runs: 3,
});

console.log("\n────────────────────────────────────────────────────────────");
console.log(`  ${rows.length - failed} within bounds, ${failed} over`);
console.log("────────────────────────────────────────────────────────────\n");
await h.close();
process.exit(failed > 0 ? 1 : 0);
