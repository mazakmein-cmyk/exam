/**
 * QUESTION TOPICS — THE EYE BUTTON'S SQL, EXECUTED
 *
 * Run with: node src/__tests__/topic-question-preview-db.test.mjs
 *
 * Boots PGlite through the same harness as question-topics-db.test.mjs, runs
 *
 *     supabase/migrations/20261129000000_question_topics.sql
 *     supabase/migrations/20261129020000_topic_question_preview.sql
 *
 * twice each, and then USES admin_topic_questions the way the Topics tab does:
 *
 *   [1] the file applies twice and its own self-check runs
 *   [2] an entry's questions: its subtree, newest first, twins folded into the
 *       English one, counts that match the review queue's
 *   [3] exactly these questions (the needs-attention list), tagged or not
 *   [4] the limit, and a call that names nothing
 *   [5] who may call it: the admin yes; a creator, anon — no
 *
 * PGlite is optional. Without it this prints one SKIP line and exits 0:
 *     npm i --no-save @electric-sql/pglite
 */

import { createHarness, QUESTION_TOPICS_MIGRATION } from "./helpers/pgliteHarness.mjs";

const PREVIEW_MIGRATION = "20261129020000_topic_question_preview.sql";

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

// jsonb stores object keys in its own order (shorter keys first), so objects
// are compared with their keys sorted; arrays keep their order.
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

console.log("\nQUESTION TOPICS — THE EYE BUTTON'S SQL, EXECUTED\n");

const h = await createHarness({ migrations: [QUESTION_TOPICS_MIGRATION, PREVIEW_MIGRATION], times: 2 });

const adm = (name, args) => h.asAdmin(() => h.rpc(name, args));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();

// ─── fixtures ───────────────────────────────────────────────────────────────
// SSC MTS › Reasoning › Arrangements › { Seating Arrangement, Blood Relations }
await adm("admin_syllabus_seed", {
  p_exam: "SSC MTS",
  p_tree: [{ name: "Reasoning", chapters: [{ name: "Arrangements", topics: ["Seating Arrangement", "Blood Relations"] }] }],
});
const root = await ownValue("select id from public.syllabus_nodes where parent_id is null and name = 'SSC MTS'");
const chapter = await ownValue("select id from public.syllabus_nodes where root_id = $1 and level = 3", [root]);
const seating = await ownValue("select id from public.syllabus_nodes where root_id = $1 and name = 'Seating Arrangement'", [root]);
const blood = await ownValue("select id from public.syllabus_nodes where root_id = $1 and name = 'Blood Relations'", [root]);

const creatorId = await h.createUser({ email: "creator@example.com" });
const exam = await h.createExam(creatorId, { name: "Mock 3", category: "SSC MTS", languages: ["en", "hi"], section: "Reasoning" });
const group = await ownValue("select gen_random_uuid()::text");

// A bilingual pair (newest), an older single question, and one under the sibling topic.
const pairHi = await h.addQuestion(exam.sections.hi, { qNo: 4, text: "<p>हिंदी: आठ लोग एक वर्गाकार मेज़ के चारों ओर बैठे हैं</p>", groupId: group, createdAt: ago(1) });
const pairEn = await h.addQuestion(exam.sections.en, {
  qNo: 4,
  text: "<p>Eight people sit around a square table.</p>",
  groupId: group,
  options: ["A", "B", "C", "D"],
  imageUrls: ["https://x/table.png"],
  createdAt: ago(2),
});
const single = await h.addQuestion(exam.sections.en, { qNo: 9, text: "<p>Who sits third to the right of K?</p>", createdAt: ago(30) });
const other = await h.addQuestion(exam.sections.en, { qNo: 12, text: "<p>How is P related to Q?</p>", createdAt: ago(10) });
const untagged = await h.addQuestion(exam.sections.en, { qNo: 15, text: "<p>Not tagged yet</p>", createdAt: ago(5) });

// Tag the way the console does: through the admin function, which tags twins together.
await adm("admin_set_question_topic", { p_question_id: pairEn, p_topic_id: seating });
await adm("admin_set_question_topic", { p_question_id: single, p_topic_id: seating });
await adm("admin_set_question_topic", { p_question_id: other, p_topic_id: blood });
await h.asOwner(() => h.query("update public.parsed_questions set correct_answer = '\"B\"'::jsonb where id = $1", [pairEn]));

// ─── [1] ────────────────────────────────────────────────────────────────────
console.log("[1] The file applies twice and proves itself");

await test("the self-check ran on both pastes and says what it verified", () => {
  const seen = h.notices.filter((n) => n.startsWith("topic question preview installed"));
  eq(seen.length, 2, "one closing notice per paste");
});

await test("signed-in users keep EXECUTE; anon does not", async () => {
  const sig = "public.admin_topic_questions(uuid, uuid[], integer)";
  eq(await ownValue("select has_function_privilege('authenticated', $1, 'EXECUTE')", [sig]), true, "authenticated");
  eq(await ownValue("select has_function_privilege('anon', $1, 'EXECUTE')", [sig]), false, "anon");
});

// ─── [2] ────────────────────────────────────────────────────────────────────
console.log("\n[2] An entry's questions");

await test("a topic: its questions, newest first, the pair folded into its English twin", async () => {
  const r = await adm("admin_topic_questions", { p_node: seating });
  eq(r.total, 3, "total counts every row, twins included — the review queue's figure");
  eq(r.pairs, 2, "pairs folds the twins together");
  eq(r.questions.map((q) => q.id), [pairEn, single], "newest pair first, then the older single");
  const q = r.questions[0];
  eq(q.language, "en", "the English twin represents the pair");
  eq(q.versions, 2, "and says there are two versions");
  eq(r.questions[1].versions, 1, "a single question has one version");
});

await test("a question comes back whole, with where it lives", async () => {
  const [q] = (await adm("admin_topic_questions", { p_node: seating, p_limit: 1 })).questions;
  eq(q.text, "<p>Eight people sit around a square table.</p>", "raw text, for the shared renderer");
  eq(q.options, ["A", "B", "C", "D"], "options");
  eq(q.correct_answer, "B", "the answer key");
  eq(q.image_urls, ["https://x/table.png"], "image columns");
  eq(q.answer_type, "single", "answer type");
  eq([q.topic_id, q.topic_name, q.topic_source], [seating, "Seating Arrangement", "manual"], "its topic");
  eq([q.exam_id, q.exam_name, q.exam_category, q.is_published, q.section_name, q.q_no], [exam.examId, "Mock 3", "SSC MTS", false, "Reasoning", 4], "where it lives");
  assert(typeof q.created_at === "string" && q.created_at.length > 0, "created_at");
});

await test("a chapter spans the topics under it", async () => {
  const r = await adm("admin_topic_questions", { p_node: chapter });
  eq(r.total, 4, "both topics' questions");
  eq(r.questions.map((q) => q.id), [pairEn, other, single], "newest first across topics");
  eq(r.questions.map((q) => q.topic_name), ["Seating Arrangement", "Blood Relations", "Seating Arrangement"], "each says which topic holds it");
});

await test("an empty entry, or one that does not exist, is an empty answer, not an error", async () => {
  await adm("admin_syllabus_add", { p_parent: chapter, p_name: "Puzzles" });
  const puzzles = await ownValue("select id from public.syllabus_nodes where root_id = $1 and name = 'Puzzles'", [root]);
  eq(await adm("admin_topic_questions", { p_node: puzzles }), { total: 0, pairs: 0, questions: [] }, "empty topic");
  const nobody = await ownValue("select gen_random_uuid()");
  eq(await adm("admin_topic_questions", { p_node: nobody }), { total: 0, pairs: 0, questions: [] }, "no such entry");
});

// ─── [3] ────────────────────────────────────────────────────────────────────
console.log("\n[3] Exactly these questions");

await test("question ids win over the entry, and need not be tagged", async () => {
  const r = await adm("admin_topic_questions", { p_node: seating, p_question_ids: [untagged] });
  eq(r.questions.map((q) => q.id), [untagged], "the listed question only");
  eq([r.questions[0].topic_id, r.questions[0].topic_name], [null, null], "no topic yet");
});

await test("a Hindi twin asked for alone is shown alone", async () => {
  const r = await adm("admin_topic_questions", { p_question_ids: [pairHi] });
  eq([r.total, r.pairs, r.questions.length], [1, 1, 1], "one row");
  eq([r.questions[0].language, r.questions[0].versions], ["hi", 1], "the Hindi row itself");
});

// ─── [4] ────────────────────────────────────────────────────────────────────
console.log("\n[4] The limit, and a call that names nothing");

await test("p_limit trims the list but not the counts; it is clamped to 1…50", async () => {
  const one = await adm("admin_topic_questions", { p_node: chapter, p_limit: 1 });
  eq([one.total, one.pairs, one.questions.length], [4, 3, 1], "limit 1");
  const zero = await adm("admin_topic_questions", { p_node: chapter, p_limit: 0 });
  eq(zero.questions.length, 1, "0 is read as 1");
  const fn = await ownValue("select pg_get_functiondef('public.admin_topic_questions(uuid, uuid[], integer)'::regprocedure)");
  assert(/LEAST\(coalesce\(p_limit, 12\), 50\)/.test(fn), "ceiling of 50, default 12");
});

await test("neither an entry nor questions → a readable refusal", async () => {
  await rejects(() => adm("admin_topic_questions", {}), /^NOTHING_TO_SHOW: /, "coded sentence for the panel");
});

// ─── [5] ────────────────────────────────────────────────────────────────────
console.log("\n[5] Who may call it");

await test("a signed-in creator is turned away by the function", async () => {
  await rejects(
    () => h.asUser(creatorId, "creator@example.com", () => h.rpc("admin_topic_questions", { p_node: seating })),
    /^Access Denied: Admin privileges required\./,
    "the house gate"
  );
});

await test("anon cannot reach it at all", async () => {
  await rejects(() => h.asAnon(() => h.rpc("admin_topic_questions", { p_node: seating })), /permission denied/i, "no EXECUTE for anon");
});

// ─── Results ────────────────────────────────────────────────────────────────
console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
await h.close();
process.exit(failed ? 1 : 0);
