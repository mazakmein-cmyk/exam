/**
 * A QUESTION'S EXAM IS ITS PAPER'S CATEGORY — AT EVERY MOMENT, NOT EVENTUALLY
 *
 * Run with: node src/__tests__/question-topics-own-exam.test.mjs
 *
 * THE OWNER'S RULE
 *   "if creator has added the question to some exam let say cat it will stay in
 *    cat — topic has to be chosen automatically, exam will never change"
 *
 * THE INVARIANT THIS FILE HOLDS THE SQL TO
 * For every row of parsed_questions: topic_id IS NULL, or the topic's root is
 *
 *     syllabus_find_child(NULL, syllabus_exam_root_name(<its paper's category>))
 *
 * A question may be UNTAGGED for a while (the creator's chip says "pending");
 * it must never sit under another exam's syllabus, and the tagger must never be
 * handed another exam's topic.
 *
 * Every test checks the invariant IMMEDIATELY after the action — no worker run
 * in between, because the worker may be paused for a day — and again after a
 * reconcile + claim cycle.
 *
 * WHAT IT PINS (supabase/migrations/20261129000000_question_topics.sql)
 *   D1  exams_topic_requeue remaps or clears at the moment of the category save
 *   D2  topic_tagger_claim never inherits, keeps or shows a foreign topic
 *   D3  the reconcile backstop heals a wrong-root row whatever its queue state
 *   D4  the insert guard (the "Duplicate exam" flow) keeps only this exam's topic
 *   P1  the creator's save never fails, and no lock on a question row waits
 *
 * Same harness as question-topics-db.test.mjs (PGlite, Supabase roles, real
 * RLS). PGlite is optional: without it this file prints one SKIP line and
 * exits 0:   npm i --no-save @electric-sql/pglite
 */

import { createHarness, readMigration, QUESTION_TOPICS_MIGRATION } from "./helpers/pgliteHarness.mjs";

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
  throw new Error(`${message || "expected an error"} — but it succeeded with ${JSON.stringify(value)}`);
}

const sorted = (list) => [...list].sort();
const NOBODY = "00000000-0000-0000-0000-000000000000";

console.log("\nQUESTION TOPICS — A QUESTION NEVER CHANGES EXAM\n");

const h = await createHarness(); // exits 0 with the SKIP line when PGlite is missing

// ─── shorthands ──────────────────────────────────────────────────────────────
const svc = (name, args) => h.asService(() => h.rpc(name, args));
const adm = (name, args) => h.asAdmin(() => h.rpc(name, args));
const own = (sql, params) => h.asOwner(() => h.query(sql, params));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));
const count = (table, where = "true", params = []) => ownValue(`select count(*)::int from ${table} where ${where}`, params);
const find = (parent, name) => ownValue("select public.syllabus_find_child($1::uuid, $2)", [parent, name]);
const uuid = () => ownValue("select gen_random_uuid()");
const question = (id) => h.asOwner(() => h.one("select topic_id, topic_source from public.parsed_questions where id = $1", [id]));
const queueRow = (id) =>
  h.asOwner(() =>
    h.one(
      `select reason, priority, attempts, last_error, claim_run,
              extract(epoch from next_attempt_at - now())::float8 as due_in
       from public.question_topic_queue where question_id = $1`,
      [id]
    )
  );
const tag = (id, topic, source = "ai") =>
  own("update public.parsed_questions set topic_id = $2, topic_source = $3 where id = $1", [id, topic, source]);

const creator = { email: "creator@example.com" };
const other = { email: "other@example.com" };
creator.id = await h.createUser({ email: creator.email, grant: true });
other.id = await h.createUser({ email: other.email, grant: true });
const asCreator = (fn) => h.asUser(creator.id, creator.email, fn);
const asOther = (fn) => h.asUser(other.id, other.email, fn);
const setCategory = (examId, category) =>
  asCreator(() => h.query("update public.exams set exam_category = $2 where id = $1 returning exam_category", [examId, category]));

async function reset() {
  await h.asOwner(() =>
    h.exec(`
      TRUNCATE public.exams CASCADE;
      DELETE FROM public.syllabus_aliases;
      DELETE FROM public.syllabus_nodes;
      TRUNCATE public.topic_tagger_runs;
      UPDATE public.topic_tagger_state
         SET enabled = true, running_until = NULL, paused_until = NULL, pause_reason = NULL, reconciled_at = NULL;
    `)
  );
}

const CAT = [
  { name: "Quantitative Aptitude", chapters: [{ name: "Geometry", topics: ["Triangles", "Circles"] }, { name: "Arithmetic", topics: ["Percentages"] }] },
  { name: "Verbal Ability", chapters: [{ name: "Reading Comprehension", topics: ["Main Idea"] }] },
];
// The same Subject > Chapter > Topic names as CAT, spelled its own way: the remap path.
const XAT = [{ name: "quantitative aptitude", chapters: [{ name: "Geometry", topics: ["triangle", "Circles"] }] }];
// Nothing in common with CAT: the clear path.
const VIT = [
  { name: "Mathematics", chapters: [{ name: "Ellipse", topics: ["Eccentricity of Ellipse"] }] },
  { name: "Physics", chapters: [{ name: "Optics", topics: ["Lenses"] }] },
];

async function topicOf(root, subject, chapter, topic) {
  return find(await find(await find(root, subject), chapter), topic);
}

/** Seed the three exams; resolve the ids the tests point at. */
async function seed() {
  await adm("admin_syllabus_seed", { p_exam: "CAT", p_tree: CAT });
  await adm("admin_syllabus_seed", { p_exam: "XAT", p_tree: XAT });
  await adm("admin_syllabus_seed", { p_exam: "VITEEE", p_tree: VIT });
  const cat = await find(null, "CAT");
  const xat = await find(null, "XAT");
  const vit = await find(null, "VITEEE");
  return {
    cat,
    xat,
    vit,
    catTriangles: await topicOf(cat, "Quantitative Aptitude", "Geometry", "Triangles"),
    catCircles: await topicOf(cat, "Quantitative Aptitude", "Geometry", "Circles"),
    catPercent: await topicOf(cat, "Quantitative Aptitude", "Arithmetic", "Percentages"),
    xatTriangles: await topicOf(xat, "Quantitative Aptitude", "Geometry", "Triangles"),
    xatCircles: await topicOf(xat, "Quantitative Aptitude", "Geometry", "Circles"),
    vitEllipse: await topicOf(vit, "Mathematics", "Ellipse", "Eccentricity of Ellipse"),
    vitLenses: await topicOf(vit, "Physics", "Optics", "Lenses"),
  };
}

/** Every row that breaks the invariant, readable. */
async function foreignRows() {
  return own(`
    select q.id, e.exam_category as category, public.syllabus_node_path(q.topic_id) as path, q.topic_source
    from public.parsed_questions q
    join public.sections s on s.id = q.section_id
    join public.exams e on e.id = s.exam_id
    join public.syllabus_nodes n on n.id = q.topic_id
    where n.root_id is distinct from public.syllabus_find_child(null, public.syllabus_exam_root_name(e.exam_category))`);
}
async function holds(when) {
  const bad = await foreignRows();
  assert(
    bad.length === 0,
    `${when}: ${bad.length} question(s) sit under another exam's syllabus — ${bad
      .map((r) => `category ${JSON.stringify(r.category)} → ${JSON.stringify(r.path)} [${r.topic_source}]`)
      .join("; ")}`
  );
}

/** A full reconcile (backstop included) and a claim of everything, as one worker tick would. */
async function cycle() {
  await own("update public.topic_tagger_state set reconciled_at = null");
  await svc("topic_tagger_reconcile", { p_limit: 500 });
  await own("update public.question_topic_queue set next_attempt_at = now() - interval '1 second'");
  return svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 500, p_lease_seconds: 300 });
}

const insertAsCreator = (section, rows) =>
  asCreator(() =>
    h.query(
      `insert into public.parsed_questions (section_id, q_no, text, answer_type, topic_id, topic_source)
       select $1, r.q_no, r.text, 'single', r.topic_id, r.topic_source
       from jsonb_to_recordset($2::jsonb) as r(q_no int, text text, topic_id uuid, topic_source text)
       returning q_no, topic_id, topic_source`,
      [section, JSON.stringify(rows)]
    )
  );

// ═════════════════════════════════════════════════════════════════════════════
console.log("[D1] The moment the category is saved");

await test("A → B where B has the same Subject > Chapter > Topic: remapped at once, source kept, nothing queued, no call", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const ai = await h.addQuestion(exam.sections.en, { qNo: 1 });
  const manual = await h.addQuestion(exam.sections.en, { qNo: 2 });
  await tag(ai, S.catTriangles, "ai");
  await tag(manual, S.catCircles, "manual");

  const [saved] = await setCategory(exam.examId, "XAT");
  eq(saved.exam_category, "XAT", "the creator's save lands");
  // The UPDATE was made by a SECURITY DEFINER trigger inside a browser's save:
  // the guard's update branch (which puts old values back for browser roles)
  // must have let it through.
  eq(await question(ai), { topic_id: S.xatTriangles, topic_source: "ai" }, "remapped in the same statement as the save");
  eq(await question(manual), { topic_id: S.xatCircles, topic_source: "manual" }, "a remap keeps who chose the topic");
  eq(await count("public.question_topic_queue"), 0, "a remapped question needs no queue row and no Gemini call");
  await holds("immediately after the save");

  const claim = await cycle();
  eq(claim.units.length, 0, "nothing for the worker to classify");
  eq(await question(ai), { topic_id: S.xatTriangles, topic_source: "ai" }, "and the worker leaves it alone");
  await holds("after a reconcile + claim");
});

await test("A → B where B has no such path: cleared at once and queued; the next claim hands it out with no present tag, under B", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const q = await h.addQuestion(exam.sections.en, { text: "<p>Find the area of a 3-4-5 triangle.</p>" });
  await tag(q, S.catTriangles, "ai");

  await setCategory(exam.examId, "VITEEE");
  eq(await question(q), { topic_id: null, topic_source: null }, "the CAT topic is gone the moment the paper is VITEEE: the chip reads pending");
  const row = await queueRow(q);
  assert(row && row.reason === "exam_changed" && row.priority === 0 && row.attempts === 0 && row.due_in > 50 && row.due_in <= 61,
    `queued like any untagged question, a minute out: ${JSON.stringify(row)}`);
  await holds("immediately after the save");

  const claim = await cycle();
  const unit = claim.units.find((u) => u.unit === q);
  assert(unit, "the cleared question is classified");
  eq([unit.reason, unit.root_id, unit.root_name, unit.current_topic_id, unit.current_path], ["exam_changed", S.vit, "VITEEE", null, null],
    "classified against VITEEE, and never shown the CAT path");
  await holds("after a reconcile + claim");
});

await test("A → NULL, A → '' and A → a brand-new category with no root yet: cleared at once, and the claim creates the right root", async () => {
  await reset();
  const S = await seed();
  for (const [category, rootName] of [[null, "Others"], ["", "Others"], ["Brand New Exam", "Brand New Exam"]]) {
    const exam = await h.createExam(creator.id, { category: "CAT", name: `to ${JSON.stringify(category)}` });
    const q = await h.addQuestion(exam.sections.en, {});
    await tag(q, S.catPercent, "manual");
    await setCategory(exam.examId, category);
    eq(await question(q), { topic_id: null, topic_source: null }, `${JSON.stringify(category)}: nothing maps into a root that does not exist`);
    eq((await queueRow(q))?.reason, "exam_changed", `${JSON.stringify(category)}: queued to be tagged again`);
    await holds(`immediately after CAT → ${JSON.stringify(category)}`);
    const claim = await cycle();
    const unit = claim.units.find((u) => u.unit === q);
    assert(unit, `${JSON.stringify(category)}: handed out`);
    eq([unit.root_name, unit.current_path], [rootName, null], `${JSON.stringify(category)}: under its own root, no present tag`);
    await holds(`after a cycle for ${JSON.stringify(category)}`);
    await own("delete from public.question_topic_queue");
  }
});

await test("change and change back: a remapped topic comes home by name; a cleared one does not reappear", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const q = await h.addQuestion(exam.sections.en, {});
  await tag(q, S.catTriangles, "ai");

  await setCategory(exam.examId, "XAT");
  eq((await question(q)).topic_id, S.xatTriangles);
  await holds("CAT → XAT");
  await setCategory(exam.examId, "CAT");
  eq(await question(q), { topic_id: S.catTriangles, topic_source: "ai" }, "back under CAT, the very same topic");
  await holds("XAT → CAT");

  await setCategory(exam.examId, "VITEEE");
  eq((await question(q)).topic_id, null);
  await holds("CAT → VITEEE");
  await setCategory(exam.examId, "CAT");
  eq((await question(q)).topic_id, null, "nothing remembered the old topic: it is classified again under CAT");
  eq((await queueRow(q))?.reason, "exam_changed");
  await holds("VITEEE → CAT");
  const claim = await cycle();
  eq(claim.units.find((u) => u.unit === q)?.root_id, S.cat);
  await holds("after a cycle");
});

await test("the category trigger's short lock timeout ends with its queue write: the rest of the save's transaction keeps its own", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const q = await h.addQuestion(exam.sections.en, {});
  await tag(q, S.catTriangles, "ai");
  const before = await ownValue("select current_setting('lock_timeout')");
  // One implicit transaction: a SET LOCAL left behind would still be in force
  // for the statement after the save.
  await h.asOwner(() =>
    h.exec(`UPDATE public.exams SET exam_category = 'VITEEE' WHERE id = '${exam.examId}';
            CREATE TEMP TABLE zz_lock_timeout AS SELECT current_setting('lock_timeout') AS v;`)
  );
  try {
    eq(await ownValue("select v from zz_lock_timeout"), before, "lock_timeout is back to what the transaction had");
  } finally {
    await h.asOwner(() => h.exec("DROP TABLE IF EXISTS zz_lock_timeout"));
  }
  eq((await question(q)).topic_id, null, "and the trigger did its work");
});

await test("a manual tag across a change: cleared like any other when the new exam has no such topic, then tagged under the new exam", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const q = await h.addQuestion(exam.sections.en, {});
  await tag(q, S.catCircles, "manual");
  await setCategory(exam.examId, "VITEEE");
  eq(await question(q), { topic_id: null, topic_source: null }, "a person chose a CAT topic; it cannot stay on a VITEEE paper");
  await holds("immediately");
  const claim = await cycle();
  const unit = claim.units.find((u) => u.unit === q);
  const res = await svc("topic_tagger_apply", { p_run: NOBODY, p_results: [{ unit: unit.unit, question_ids: unit.question_ids, root_id: unit.root_id, topic_id: S.vitEllipse }] });
  eq(res.results[0].status, "tagged");
  eq(await question(q), { topic_id: S.vitEllipse, topic_source: "ai" });
  await holds("after the worker's answer");
});

await test("the creator's save never fails: a trigger that breaks rolls back whole, says so, and the backstop heals the paper", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const q = await h.addQuestion(exam.sections.en, {});
  await tag(q, S.catTriangles, "ai");
  // A queue table left behind by an older paste, whose reason CHECK predates
  // 'exam_changed': the trigger's queue write fails on it.
  await h.asOwner(() =>
    h.exec(`ALTER TABLE public.question_topic_queue DROP CONSTRAINT question_topic_queue_reason_check;
            ALTER TABLE public.question_topic_queue ADD CONSTRAINT question_topic_queue_reason_check
              CHECK (reason IN ('new', 'backfill', 'edited', 'retag'));`)
  );
  try {
    const [saved] = await setCategory(exam.examId, "VITEEE");
    eq(saved.exam_category, "VITEEE", "the category save lands");
  } finally {
    await h.asOwner(() =>
      h.exec(`ALTER TABLE public.question_topic_queue DROP CONSTRAINT question_topic_queue_reason_check;
              ALTER TABLE public.question_topic_queue ADD CONSTRAINT question_topic_queue_reason_check
                CHECK (reason IN ('new', 'backfill', 'edited', 'exam_changed', 'retag'));`)
    );
  }
  eq(await ownValue("select exam_category from public.exams where id = $1", [exam.examId]), "VITEEE");
  eq(await count("public.topic_tagger_runs", "trigger = 'requeue' and error like 'a category change was not re-queued:%'"), 1, "the admin console is told");
  eq((await question(q)).topic_id, S.catTriangles, "the failed trigger left nothing half-done");
  eq(await count("public.question_topic_queue"), 0);

  // The reconcile's backstop — no claim, no Gemini.
  await own("update public.topic_tagger_state set reconciled_at = null");
  await svc("topic_tagger_reconcile", { p_limit: 500 });
  eq((await question(q)).topic_id, null, "the backstop took the CAT topic off the VITEEE paper");
  eq((await queueRow(q))?.reason, "exam_changed");
  await holds("after the backstop");
});

await test("an empty tagged question and one the classifier keeps refusing do not keep the old exam's topic", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const empty = await h.addQuestion(exam.sections.en, { qNo: 1, text: "" });
  const refused = await h.addQuestion(exam.sections.en, { qNo: 2, text: "<p>Something Gemini will not answer</p>" });
  await tag(empty, S.catTriangles, "ai");
  await tag(refused, S.catCircles, "ai");
  // The refused one has already failed five times and waits a day.
  await own(
    `insert into public.question_topic_queue (question_id, reason, attempts, next_attempt_at, last_error)
     values ($1, 'edited', 5, now() + interval '1 day', 'no usable answer after a retry')`,
    [refused]
  );

  await setCategory(exam.examId, "VITEEE");
  eq([(await question(empty)).topic_id, (await question(refused)).topic_id], [null, null], "both lose the CAT topic at the save");
  await holds("immediately");

  for (let day = 1; day <= 3; day++) {
    const claim = await cycle();
    const unit = claim.units.find((u) => u.unit === refused);
    if (unit) {
      await svc("topic_tagger_apply", { p_run: NOBODY, p_results: [{ unit: unit.unit, question_ids: unit.question_ids, error: "blocked: SAFETY", kind: "question" }] });
    }
    await holds(`after simulated day ${day}`);
  }
  assert(/^empty:/.test((await queueRow(empty))?.last_error ?? ""), "the empty one is parked as empty — untagged, not under CAT");
  assert((await queueRow(refused))?.attempts >= 1, "the refused one keeps failing — untagged, not under CAT");
});

await test("a stuck exam_changed row the save could not reach (a busy row) is cleared by the claim even when it is empty", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "VITEEE" });
  const q = await h.addQuestion(exam.sections.en, { text: "" });
  // The state D1 leaves behind for a row a creator was saving at that instant:
  // the old exam's topic, an 'exam_changed' queue row.
  await tag(q, S.catTriangles, "ai");
  await own("insert into public.question_topic_queue (question_id, reason) values ($1, 'exam_changed')", [q]);
  const claim = await svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 60 });
  eq(claim.skipped_empty, 1, "parked as empty");
  eq(await question(q), { topic_id: null, topic_source: null }, "but no longer under CAT");
  await holds("after the claim");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[D4] A browser's insert that carries a topic (\"Duplicate exam\")");

await test("kept when it is this exam's, remapped when the same names exist here, cleared otherwise — and the insert never fails", async () => {
  await reset();
  const S = await seed();
  const copy = await h.createExam(creator.id, { category: "CAT", name: "Copy" });
  const rows = await insertAsCreator(copy.sections.en, [
    { q_no: 1, text: "<p>own exam</p>", topic_id: S.catTriangles, topic_source: "ai" },
    { q_no: 2, text: "<p>same names under XAT</p>", topic_id: S.xatTriangles, topic_source: "ai" },
    { q_no: 3, text: "<p>same names, by hand</p>", topic_id: S.xatCircles, topic_source: "manual" },
    { q_no: 4, text: "<p>another exam entirely</p>", topic_id: S.vitEllipse, topic_source: "ai" },
    { q_no: 5, text: "<p>another exam, by hand</p>", topic_id: S.vitLenses, topic_source: "manual" },
    { q_no: 6, text: "<p>a topic that does not exist</p>", topic_id: await uuid(), topic_source: "ai" },
    { q_no: 7, text: "<p>a chapter, not a topic</p>", topic_id: await find(await find(S.cat, "Quantitative Aptitude"), "Geometry"), topic_source: "ai" },
  ]);
  eq(
    rows.sort((a, b) => a.q_no - b.q_no).map((r) => [r.topic_id, r.topic_source]),
    [
      [S.catTriangles, "ai"],
      [S.catTriangles, "ai"],
      [S.catCircles, "manual"],
      [null, null],
      [null, null],
      [null, null],
      [null, null],
    ]
  );
  await holds("immediately after the copy");
  eq(await count("public.question_topic_queue"), 0, "an insert queues nothing by itself");
  await cycle();
  await holds("after a cycle");
});

await test("a copy whose category has no root yet (blank category, 'Others') carries nothing", async () => {
  await reset();
  const S = await seed();
  const copy = await h.createExam(creator.id, { category: null, name: "Copy, no category" });
  const [row] = await insertAsCreator(copy.sections.en, [{ q_no: 1, text: "<p>x</p>", topic_id: S.catTriangles, topic_source: "ai" }]);
  eq([row.topic_id, row.topic_source], [null, null]);
  await holds("immediately");
});

await test("the guard's helper answers only for the caller's own paper; anon cannot call it", async () => {
  await reset();
  const S = await seed();
  const mine = await h.createExam(creator.id, { category: "CAT" });
  const theirs = await h.createExam(other.id, { category: "CAT" });
  const ask = (as, section, topic) => as(() => h.rpc("question_topic_for_section", { p_topic: topic, p_section: section }));
  eq(await ask(asCreator, mine.sections.en, S.xatTriangles), S.catTriangles, "the owner learns the same-named topic of their own paper");
  eq(await ask(asCreator, theirs.sections.en, S.xatTriangles), null, "never another creator's paper: its category is not the caller's to probe");
  eq(await ask(asOther, mine.sections.en, S.catTriangles), null, "nor the other way round");
  eq(await ask(asCreator, mine.sections.en, null), null);
  eq(await ask(asCreator, NOBODY, S.catTriangles), null, "a section that does not exist");
  eq(await ask(h.asService, mine.sections.en, S.xatTriangles), S.catTriangles, "a caller with no user (service role, SQL editor) is answered");
  await rejects(() => ask(h.asAnon, mine.sections.en, S.catTriangles), /permission denied for function/, "anon cannot insert questions, so it has no use for it");
  // And the guard, for a creator inserting into a paper that is not theirs:
  // row level security refuses the row, exactly as before.
  await rejects(
    () => insertAsCreator(theirs.sections.en, [{ q_no: 1, text: "<p>x</p>", topic_id: S.catTriangles, topic_source: "ai" }]),
    /row-level security/,
    "someone else's paper"
  );
});

await test("an insert never fails because of the guard: a helper the browser cannot reach ends as 'no topic'", async () => {
  await reset();
  const S = await seed();
  const copy = await h.createExam(creator.id, { category: "CAT" });
  await h.asOwner(() => h.exec("REVOKE EXECUTE ON FUNCTION public.question_topic_for_section(uuid, uuid) FROM authenticated"));
  try {
    const [row] = await insertAsCreator(copy.sections.en, [{ q_no: 1, text: "<p>x</p>", topic_id: S.catTriangles, topic_source: "ai" }]);
    eq([row.topic_id, row.topic_source], [null, null], "the copy lands untagged; the worker tags it later");
  } finally {
    await h.asOwner(() => h.exec("GRANT EXECUTE ON FUNCTION public.question_topic_for_section(uuid, uuid) TO authenticated"));
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[D2] The claim never spreads, keeps or shows another exam's topic");

await test("inherit never copies a foreign topic to a twin; a same-named one is remapped first and then shared", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT", languages: ["en", "hi"] });
  // A pair whose English row carries a VITEEE topic (nothing like it in CAT) ...
  const g1 = await uuid();
  const en1 = await h.addQuestion(exam.sections.en, { qNo: 1, groupId: g1, text: "<p>An ellipse question</p>" });
  const hi1 = await h.addQuestion(exam.sections.hi, { qNo: 1, groupId: g1, text: "<p>दीर्घवृत्त</p>" });
  await tag(en1, S.vitEllipse, "ai");
  // ... and a pair whose English row carries XAT's Triangles (CAT has it too).
  const g2 = await uuid();
  const en2 = await h.addQuestion(exam.sections.en, { qNo: 2, groupId: g2 });
  const hi2 = await h.addQuestion(exam.sections.hi, { qNo: 2, groupId: g2, text: "<p>त्रिभुज</p>" });
  await tag(en2, S.xatTriangles, "manual");
  await own("insert into public.question_topic_queue (question_id, reason) values ($1, 'new'), ($2, 'new')", [hi1, hi2]);

  const claim = await svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 60 });
  eq(await question(hi1), { topic_id: null, topic_source: null }, "the twin did not inherit VITEEE");
  eq(await question(en1), { topic_id: null, topic_source: null }, "and the VITEEE topic itself is gone");
  const unit = claim.units.find((u) => sorted(u.question_ids).join() === sorted([en1, hi1]).join());
  assert(unit, "the pair goes on to be classified as untagged");
  eq([unit.root_id, unit.current_topic_id, unit.current_path], [S.cat, null, null]);
  eq(await question(en2), { topic_id: S.catTriangles, topic_source: "manual" }, "remapped by name, still a person's choice");
  eq(await question(hi2), { topic_id: S.catTriangles, topic_source: "manual" }, "then shared with the twin");
  assert(claim.remapped >= 1 && claim.inherited >= 1, `counted: ${JSON.stringify({ remapped: claim.remapped, inherited: claim.inherited })}`);
  await holds("right after the claim");
});

await test("the claim clears a foreign topic whatever the queue reason — 'edited' and 'new' too — and never shows it", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const edited = await h.addQuestion(exam.sections.en, { qNo: 1, text: "<p>Edited</p>" });
  const fresh = await h.addQuestion(exam.sections.en, { qNo: 2, text: "<p>New</p>" });
  const mapped = await h.addQuestion(exam.sections.en, { qNo: 3, text: "<p>Edited, same names</p>" });
  await tag(edited, S.vitLenses, "ai");
  await tag(fresh, S.vitEllipse, "ai");
  await tag(mapped, S.xatCircles, "ai");
  await own(
    "insert into public.question_topic_queue (question_id, reason) values ($1, 'edited'), ($2, 'new'), ($3, 'edited')",
    [edited, fresh, mapped]
  );

  const claim = await svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 60 });
  const byUnit = Object.fromEntries(claim.units.map((u) => [u.unit, u]));
  eq(await question(edited), { topic_id: null, topic_source: null }, "'edited'");
  eq([byUnit[edited]?.reason, byUnit[edited]?.current_topic_id, byUnit[edited]?.current_path], ["edited", null, null], "classified, not shown the VITEEE path");
  eq(await question(fresh), { topic_id: null, topic_source: null }, "'new': a stale 'new' row on a foreign-tagged question is not simply dropped");
  assert(byUnit[fresh], "and it is classified");
  eq(await question(mapped), { topic_id: S.catCircles, topic_source: "ai" }, "a same-named topic is remapped first ...");
  eq([byUnit[mapped]?.reason, byUnit[mapped]?.current_topic_id, byUnit[mapped]?.current_path],
    ["edited", S.catCircles, "Quantitative Aptitude > Geometry > Circles"], "... and the edit is still classified, shown CAT's own path");
  await holds("right after the claim");
});

await test("a twin pair is all or nothing: when one member's topic has no counterpart, the foreign topics are cleared, not split", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT", languages: ["en", "hi"] });
  const g = await uuid();
  const en = await h.addQuestion(exam.sections.en, { groupId: g });
  const hi = await h.addQuestion(exam.sections.hi, { groupId: g });
  await tag(en, S.xatTriangles, "ai"); // maps
  await tag(hi, S.vitEllipse, "ai"); // does not
  await own("insert into public.question_topic_queue (question_id, reason) values ($1, 'exam_changed')", [en]);
  const claim = await svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 60 });
  eq([(await question(en)).topic_id, (await question(hi)).topic_id], [null, null], "neither kept a foreign topic");
  eq(claim.units.length, 1, "classified again as one unit");
  await holds("right after the claim");
});

/**
 * A category save that commits while a claim is already running. The claim's
 * units query is one cursor with one snapshot, so it still reads the old
 * category and the old donor; a commit that lands between the cursor opening
 * and this unit's turn looks, to the claim, exactly like a change made from
 * inside the claim after the cursor opened. A throwaway trigger makes that
 * change while the claim leases the FIRST unit (`first`, a classifiable
 * question of another paper queued ahead of everything).
 */
async function claimWhileCategoryChanges(first, examId, category) {
  await h.asOwner(() =>
    h.exec(`
      CREATE OR REPLACE FUNCTION public.zz_category_race() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN
        UPDATE public.exams SET exam_category = ${category === null ? "NULL" : `'${category}'`} WHERE id = '${examId}';
        RETURN NULL;
      END $f$;
      DROP TRIGGER IF EXISTS zz_category_race ON public.question_topic_queue;
      CREATE TRIGGER zz_category_race AFTER UPDATE ON public.question_topic_queue FOR EACH ROW
        WHEN (NEW.question_id = '${first}' AND NEW.claim_run IS NOT NULL)
        EXECUTE FUNCTION public.zz_category_race();`)
  );
  try {
    return await svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 60, p_lease_seconds: 300 });
  } finally {
    await h.asOwner(() =>
      h.exec("DROP TRIGGER IF EXISTS zz_category_race ON public.question_topic_queue; DROP FUNCTION IF EXISTS public.zz_category_race();")
    );
  }
}

/** A CAT paper whose twins are EN (tagged CAT Triangles, no queue row) and HI (untagged, due 'new'), behind a first unit. */
async function staleTwins(S) {
  const firstPaper = await h.createExam(creator.id, { category: "CAT", name: "claimed first" });
  const first = await h.addQuestion(firstPaper.sections.en, { text: "<p>The first unit of the claim</p>" });
  const exam = await h.createExam(creator.id, { category: "CAT", name: "changes mid-claim", languages: ["en", "hi"] });
  const g = await uuid();
  const en = await h.addQuestion(exam.sections.en, { groupId: g, text: "<p>Area of a triangle</p>" });
  const hi = await h.addQuestion(exam.sections.hi, { groupId: g, text: "<p>त्रिभुज का क्षेत्रफल</p>" });
  await tag(en, S.catTriangles, "ai");
  await own(
    `insert into public.question_topic_queue (question_id, reason, priority, next_attempt_at)
     values ($1, 'new', -2, now() - interval '1 second'), ($2, 'new', -1, now() - interval '1 second')`,
    [first, hi]
  );
  return { first, exam, en, hi };
}

await test("a category save that commits mid-claim is not undone: the claim reads the paper's category and donor as they are now (XAT, same names)", async () => {
  await reset();
  const S = await seed();
  const { first, exam, en, hi } = await staleTwins(S);
  const claim = await claimWhileCategoryChanges(first, exam.examId, "XAT");
  eq(await ownValue("select exam_category from public.exams where id = $1", [exam.examId]), "XAT");
  eq(await question(en), { topic_id: S.xatTriangles, topic_source: "ai" }, "the save's move to XAT stands — the claim did not remap it back to CAT");
  eq(await question(hi), { topic_id: S.xatTriangles, topic_source: "ai" }, "and the twin inherits the XAT topic, not the cursor's CAT donor");
  eq([claim.remapped, claim.inherited], [0, 1], "nothing was 'remapped' back");
  await holds("right after the claim");
  await cycle();
  await holds("after a cycle");
});

await test("a category save that commits mid-claim is not undone: the old exam's donor is not written into the twins (VITEEE, nothing in common)", async () => {
  await reset();
  const S = await seed();
  const { first, exam, en, hi } = await staleTwins(S);
  const claim = await claimWhileCategoryChanges(first, exam.examId, "VITEEE");
  eq([(await question(en)).topic_id, (await question(hi)).topic_id], [null, null], "the save cleared EN, and the claim did not put CAT back on either row");
  eq(claim.inherited, 0, "nothing inherited from the cursor's stale donor");
  const unit = claim.units.find((u) => sorted(u.question_ids).join() === sorted([en, hi]).join());
  assert(unit, "the pair goes on to be classified");
  eq([unit.exam_category, unit.root_id, unit.current_topic_id, unit.current_path], ["VITEEE", S.vit, null, null],
    "against the paper's present exam, with no present tag");
  assert(await queueRow(en), "and still has its queue rows");
  await holds("right after the claim");
  await cycle();
  await holds("after a cycle");
});

await test("a solo 'edited' question whose paper changes mid-claim is classified under the new exam and shown that exam's path", async () => {
  await reset();
  const S = await seed();
  const firstPaper = await h.createExam(creator.id, { category: "CAT", name: "claimed first" });
  const first = await h.addQuestion(firstPaper.sections.en, { text: "<p>The first unit of the claim</p>" });
  const exam = await h.createExam(creator.id, { category: "CAT", name: "solo, changes mid-claim" });
  const q = await h.addQuestion(exam.sections.en, { text: "<p>Area of a triangle, edited</p>" });
  await tag(q, S.catTriangles, "ai");
  await own(
    `insert into public.question_topic_queue (question_id, reason, priority, next_attempt_at)
     values ($1, 'new', -2, now() - interval '1 second'), ($2, 'edited', -1, now() - interval '1 second')`,
    [first, q]
  );
  const claim = await claimWhileCategoryChanges(first, exam.examId, "XAT");
  eq(await question(q), { topic_id: S.xatTriangles, topic_source: "ai" }, "not moved back to CAT");
  eq(claim.remapped, 0);
  const unit = claim.units.find((u) => u.unit === q);
  assert(unit, "the edit is classified");
  eq([unit.exam_category, unit.root_id, unit.root_name, unit.current_topic_id], ["XAT", S.xat, "XAT", S.xatTriangles],
    "under XAT, shown XAT's own topic — never the CAT tree or path");
  await holds("right after the claim");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[D3] The reconcile backstop heals without the worker");

await test("a wrong-root row with a parked queue row, one with none, one in flight, one that maps — all healed by the reconcile alone", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const parked = await h.addQuestion(exam.sections.en, { qNo: 1 });
  const bare = await h.addQuestion(exam.sections.en, { qNo: 2 });
  const leased = await h.addQuestion(exam.sections.en, { qNo: 3 });
  const maps = await h.addQuestion(exam.sections.en, { qNo: 4 });
  const fine = await h.addQuestion(exam.sections.en, { qNo: 5 });
  await tag(parked, S.vitEllipse, "ai");
  await tag(bare, S.vitLenses, "manual");
  await tag(leased, S.vitLenses, "ai");
  await tag(maps, S.xatTriangles, "ai");
  await tag(fine, S.catPercent, "ai");
  await own(
    `insert into public.question_topic_queue (question_id, reason, attempts, next_attempt_at, last_error, claim_run) values
       ($1, 'edited', 6, now() + interval '1 day', 'no usable answer after a retry', NULL),
       ($2, 'edited', 0, now() + interval '5 minutes', NULL, $3)`,
    [parked, leased, NOBODY]
  );
  await own("update public.topic_tagger_state set reconciled_at = null");
  eq(await svc("topic_tagger_reconcile", { p_limit: 500 }), 0, "the backstop is not counted as new work");

  eq(await question(parked), { topic_id: null, topic_source: null });
  const p = await queueRow(parked);
  assert(p.attempts === 0 && p.due_in <= 0.5 && p.claim_run === null, `a parked row becomes due now with a clean slate: ${JSON.stringify(p)}`);
  eq(await question(bare), { topic_id: null, topic_source: null });
  eq((await queueRow(bare))?.reason, "exam_changed", "a row with no queue row gets one");
  eq(await question(leased), { topic_id: null, topic_source: null });
  const l = await queueRow(leased);
  assert(l.claim_run === NOBODY && l.due_in > 200, `a leased row is left to the run that holds it: ${JSON.stringify(l)}`);
  eq(await question(maps), { topic_id: S.catTriangles, topic_source: "ai" }, "a same-named topic is remapped");
  eq(await queueRow(maps), undefined, "and needs no queue row");
  eq(await question(fine), { topic_id: S.catPercent, topic_source: "ai" }, "a right-root tag is not touched");
  await holds("after the reconcile, before any claim");
});

await test("the backstop runs only on the full sweep", async () => {
  await reset();
  const S = await seed();
  const exam = await h.createExam(creator.id, { category: "CAT" });
  const q = await h.addQuestion(exam.sections.en, {});
  await tag(q, S.vitEllipse, "ai");
  await own("update public.topic_tagger_state set reconciled_at = now()");
  await svc("topic_tagger_reconcile", { p_limit: 500 });
  eq((await question(q)).topic_id, S.vitEllipse, "between sweeps the expensive join does not run");
  await own("update public.topic_tagger_state set reconciled_at = now() - interval '11 minutes'");
  await svc("topic_tagger_reconcile", { p_limit: 500 });
  eq((await question(q)).topic_id, null, "the full sweep heals it");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[P1] Nothing waits on a creator's question row");

await test("every lock on parsed_questions is NOWAIT or SKIP LOCKED; the category trigger and the backstop SKIP LOCKED", async () => {
  const code = readMigration(QUESTION_TOPICS_MIGRATION).replace(/--[^\n]*/g, "");
  const locks = [...code.matchAll(/FROM public\.parsed_questions[^;]*?FOR (?:NO KEY )?UPDATE([^;]*);/g)];
  assert(locks.length >= 6, `expected the apply, claim, merge, reject, category-trigger and backstop locks, found ${locks.length}`);
  for (const m of locks) {
    assert(/^\s+(OF \w+\s+)?(NOWAIT|SKIP LOCKED)\b/.test(m[1]), `a lock on parsed_questions waits: ${m[0].replace(/\s+/g, " ").slice(0, 160)}`);
  }
  const body = (name) => {
    const start = code.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    return code.slice(start, code.indexOf("CREATE OR REPLACE FUNCTION", start + 1));
  };
  // NO KEY: these locks change no key column, and a plain FOR UPDATE would also
  // collide with the KEY SHARE lock a student's answer insert takes on the row.
  for (const name of ["exams_topic_requeue", "topic_tagger_reconcile"]) {
    assert(body(name).includes("FOR NO KEY UPDATE OF q SKIP LOCKED"), `${name} must take question rows with FOR NO KEY UPDATE ... SKIP LOCKED`);
  }
  const claim = body("topic_tagger_claim");
  assert(claim.includes("FOR NO KEY UPDATE NOWAIT"), "the claim's question lock is NO KEY too");
  // The claim decides on the paper's category only after it holds the unit's
  // rows, and reads it fresh — never the units cursor's snapshot.
  const lockAt = claim.indexOf("FOR NO KEY UPDATE NOWAIT");
  const categoryAt = claim.search(/SELECT e\.exam_category INTO v_category\s+FROM public\.exams e WHERE e\.id = u\.exam_id/);
  assert(categoryAt > lockAt, "the claim re-reads the paper's category after taking the unit's rows");
  assert(!/syllabus_exam_root_name\(u\.exam_category\)/.test(claim), "the claim never resolves the root from the cursor's category");
  assert(!/u\.donor_topic|u\.donor_source/.test(claim.slice(lockAt)), "nor trusts the cursor's donor once it is past the lock");
  assert(/v_foreign := v_locked AND EXISTS/.test(claim), "a foreign topic is only acted on under the lock");
  assert(/WHERE tp\.id = v_current AND tp\.level = 4 AND tp\.root_id = v_root/.test(claim), "the present path is only ever a topic of this exam");
  // D1's only wait while it holds question rows is the busy rows' queue write:
  // bounded below deadlock_timeout so the creator's statement is never the victim.
  const d1 = body("exams_topic_requeue");
  assert(/set_config\('lock_timeout', '200ms', true\)/.test(d1) && /EXCEPTION WHEN lock_not_available THEN/.test(d1),
    "the busy rows' queue write gives up after 200ms instead of waiting");
  const guard = body("parsed_questions_topic_guard");
  assert(!/SECURITY DEFINER/.test(guard.slice(0, guard.search(/\bAS \$/))), "the guard stays SECURITY INVOKER: its role gate reads current_user");
  const helper = body("question_topic_for_section");
  assert(/SECURITY DEFINER/.test(helper) && /\bSTABLE\b/.test(helper) && /SET search_path = public/.test(helper), "the guard's helper is a STABLE SECURITY DEFINER with a pinned search_path");
  assert(/auth\.uid\(\)/.test(helper), "and it checks who is asking");
});

// ─── Results ─────────────────────────────────────────────────────────────────
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
await h.close();
process.exit(failed > 0 ? 1 : 0);
