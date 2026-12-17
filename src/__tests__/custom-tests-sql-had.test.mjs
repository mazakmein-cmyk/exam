/**
 * CUSTOM TESTS — "HAD BEFORE" (ct_had_before), AGAINST THE REAL SQL
 *
 * Run with: node src/__tests__/custom-tests-sql-had.test.mjs
 *
 * supabase/migrations/20261209000000_custom_tests_had_before.sql adds one
 * function to the custom tests: for the ids asked about, which the caller has
 * answered before and which they last got wrong. The builder asks it about the
 * questions a student always includes or leaves out while "Not seen before" or
 * "Got wrong before" is on, so that "of n available" is the database's number
 * (the owner's decision of 2026-12-09; before it the number could be a few
 * off, because only the server knows a student's history).
 *
 * WHAT IT PINS
 *   [1] what it says: right and wrong answers, skipped ones, the latest
 *       verdict, mock sittings too, nobody else's answers
 *   [2] THE ONE THAT MATTERS: over the whole bank it never disagrees with the
 *       two filters — seen is exactly what "Not seen before" hides, wrong is
 *       exactly what "Got wrong before" lists
 *   [3] who may ask, and how much: signed out, a creator, switched off, too
 *       many ids
 *   [4] the two files together: either pasted again after the other, and this
 *       one refusing to paste without the first
 *
 * PGlite is optional (not in package.json). Without it this prints one SKIP
 * line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { randomUUID } from "crypto";
import { createHarness } from "./helpers/pgliteHarness.mjs";
import { createWorld, CUSTOM_TESTS_FOLLOW_UPS, CUSTOM_TESTS_MIGRATION, CUSTOM_TESTS_PREDECESSORS } from "./helpers/customTestsWorld.mjs";

const HAD_FILE = "20261209000000_custom_tests_had_before.sql";

let passed = 0;
let failed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const sorted = (list) => [...list].sort();

const world = await createWorld({ settings: { max_tests_per_day: 200, max_saved: 500 } });
if (!world) {
  console.log(`\n  ⏭  SKIP — this suite needs PGlite (npm i --no-save @electric-sql/pglite)\n`);
  process.exit(0);
}

console.log("\nCUSTOM TESTS — HAD BEFORE\n");

const A = "studentA";
const B = "studentB";
const call = (user, name, args) => world.call(user, name, args);
const had = (user, ids) => call(user, "ct_had_before", { p_ids: ids });
const MTS = world.questions.filter((q) => q.category === "mts" && !q.excluded).map((q) => q.id);

/** A sitting of exactly these questions: `right` answered rightly, `wrong` wrongly, the rest left blank. Submitted. */
async function sit(user, ids, { right = [], wrong = [] } = {}) {
  const made = await call(user, "custom_test_create", { p_test: world.createInput({ count: ids.length, pinned: ids, start: true }) });
  assert(made.ok, `create: ${JSON.stringify(made).slice(0, 200)}`);
  const attemptId = made.attempt.attempt.id;
  const patch = {};
  for (const id of right) patch[id] = { a: world.keyOf(id) };
  for (const id of wrong) patch[id] = { a: world.wrongAnswerFor(id) };
  if (Object.keys(patch).length) await call(user, "custom_test_save", { p_attempt_id: attemptId, p_patch: patch });
  const done = await call(user, "custom_test_submit", { p_attempt_id: attemptId });
  assert(done.ok, `submit: ${JSON.stringify(done).slice(0, 200)}`);
  eq([done.result.correct, done.result.wrong], [right.length, wrong.length], "graded as answered");
  return made;
}

/** Every id a filtered list holds, read a page at a time as the builder does. */
async function listed(user, history) {
  const out = [];
  for (let page = 1; ; page++) {
    const r = await call(user, "custom_test_questions", { p_scope: world.scope({ history }), p_page: page, p_page_size: 30, p_ids: null });
    assert(r.ok, `list ${history} page ${page}`);
    out.push(...r.questions.map((q) => q.id));
    if (page >= r.pages) return out;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] what it says\n");
// ═════════════════════════════════════════════════════════════════════════════

const [r1, r2, w1, w2, s1, s2, never, mockRight, mockWrong, mockBlank] = MTS;

await test("nothing asked, nothing said: an empty list and no list at all", async () => {
  eq(await had(A, []), { ok: true, seen: [], wrong: [] });
  eq(await had(A, null), { ok: true, seen: [], wrong: [] });
});

await test("right → seen; wrong → seen and wrong; left blank or never drawn → neither", async () => {
  await sit(A, [r1, r2, w1, w2, s1, s2], { right: [r1, r2], wrong: [w1, w2] });
  const reply = await had(A, [r1, r2, w1, w2, s1, s2, never]);
  eq(reply.ok, true);
  eq(reply.seen, sorted([r1, r2, w1, w2]), "the four answered");
  eq(reply.wrong, sorted([w1, w2]), "the two answered wrongly");
});

await test("only the ids asked about come back, and an id that is no question is in neither list", async () => {
  const stranger = randomUUID();
  const reply = await had(A, [w1, never, stranger]);
  eq([reply.seen, reply.wrong], [[w1], [w1]]);
});

await test("another student's answers are not hers: Bilal has had none of them", async () => {
  eq(await had(B, [r1, r2, w1, w2, s1, s2]), { ok: true, seen: [], wrong: [] });
});

await test("the latest verdict counts: got wrong, then right in a later test → seen, no longer wrong", async () => {
  await sit(A, [w1], { right: [w1] });
  const reply = await had(A, [w1, w2]);
  eq(reply.seen, sorted([w1, w2]));
  eq(reply.wrong, [w2], "w1 was put right; w2 is still wrong");
});

await test("a mock exam's answers count too: right, wrong, and a cleared answer is not an answer", async () => {
  const section = (await world.sql("select section_id from public.parsed_questions where id = $1", [mockRight]))[0].section_id;
  const attempt = (
    await world.sql("insert into public.attempts (user_id, section_id, submitted_at) values ($1, $2, now()) returning id", [world.ids.users.studentA, section])
  )[0].id;
  await world.sql(
    `insert into public.responses (attempt_id, question_id, selected_answer, is_correct)
     values ($1, $2, '"1"', true), ($1, $3, '"0"', false), ($1, $4, '""', false)`,
    [attempt, mockRight, mockWrong, mockBlank]
  );
  const reply = await had(A, [mockRight, mockWrong, mockBlank]);
  eq(reply.seen, sorted([mockRight, mockWrong]));
  eq(reply.wrong, [mockWrong]);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] it never disagrees with the filters\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("over the whole bank: seen is exactly what 'Not seen before' hides, wrong is exactly what 'Got wrong before' lists", async () => {
  const all = await listed(A, "any");
  assert(all.length > 100, `the whole SSC MTS bank (${all.length})`);
  const unseen = new Set(await listed(A, "unseen"));
  const wrong = await listed(A, "wrong");
  const reply = await had(A, all);
  eq(reply.seen, sorted(all.filter((id) => !unseen.has(id))), "seen = the bank minus 'Not seen before'");
  eq(reply.wrong, sorted(wrong), "wrong = 'Got wrong before'");
  assert(reply.seen.length >= 6 && reply.wrong.length >= 2 && unseen.size > 0, "and the comparison is not of empty lists");
  // The tree's own counts say the same.
  const tree = await call(A, "custom_test_tree", { p_scope: world.scope() });
  eq([tree.facets.history.unseen, tree.facets.history.wrong], [all.length - reply.seen.length, reply.wrong.length], "the tree's history counts");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] who may ask, and how much\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("signed out: no EXECUTE at all (not a gate inside the function that a NULL could slip)", async () => {
  let code = null;
  try {
    await had("guest", [r1]);
  } catch (e) {
    code = e.code;
  }
  eq(code, "42501", "permission denied for anon");
  const grants = await world.sql(
    `select has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') as authed,
            p.prosecdef as definer
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'ct_had_before'`
  );
  eq(grants, [{ anon: false, authed: true, definer: true }], "one function: anon no, signed-in yes");
});

await test("a creator is refused as every student function refuses one; switched off, a student is too", async () => {
  eq(await had("creator", [r1]), { ok: false, reason: "not_student" });
  await world.setSettings({ enabled: false });
  try {
    eq(await had(A, [r1]), { ok: false, reason: "not_enabled" });
  } finally {
    await world.setSettings({ enabled: true });
  }
  eq((await had(A, [r1])).seen, [r1], "on again: answered again");
});

await test("1,000 ids are answered; 1,001 are a bad request, not a slow one", async () => {
  const many = Array.from({ length: 999 }, () => randomUUID());
  const full = await had(A, [w2, ...many]);
  eq([full.ok, full.seen, full.wrong], [true, [w2], [w2]]);
  eq(await had(A, [w2, ...many, randomUUID()]), { ok: false, reason: "bad_request" });
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] the two files together\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("the world pastes this file after the first one (CUSTOM_TESTS_FOLLOW_UPS)", async () => {
  // On the list exactly once, and never the first file itself; later files may follow it.
  eq(CUSTOM_TESTS_FOLLOW_UPS.filter((f) => f === HAD_FILE).length, 1, "this file is on the list once");
  assert(!CUSTOM_TESTS_FOLLOW_UPS.includes(CUSTOM_TESTS_MIGRATION), "the first file is pasted before the list, not on it");
  eq(await world.sql("select to_regprocedure('public.ct_had_before(uuid[])') is not null as there"), [{ there: true }], "and the world has it");
});

await test("the first file pasted again afterwards still passes its own self-check, and this function keeps its lock", async () => {
  // Its self-check refuses any custom_test… function it does not list: the reason this one is not named so.
  await world.harness.applyMigration(CUSTOM_TESTS_MIGRATION);
  await world.harness.applyMigration(HAD_FILE);
  await world.harness.applyMigration(HAD_FILE);
  let code = null;
  try {
    await had("guest", []);
  } catch (e) {
    code = e.code;
  }
  eq(code, "42501", "anon still locked out after every re-paste");
  eq((await had(A, [w2])).wrong, [w2], "and it still answers, with her answers intact");
});

await test("without the first file it refuses to paste, and says which file to paste first", async () => {
  const bare = await createHarness({ migrations: CUSTOM_TESTS_PREDECESSORS, exitIfMissing: false });
  assert(bare, "a second database");
  let message = "";
  try {
    await bare.applyMigration(HAD_FILE);
  } catch (e) {
    message = e?.message ?? String(e);
  } finally {
    await bare.close?.();
  }
  assert(/paste 20261204000000_custom_tests\.sql first/.test(message), `refused with the file's name (got: ${message.slice(0, 160) || "no error"})`);
});

await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) for (const f of failures) console.log(`  - ${f.name}: ${f.error}`);
process.exit(failed ? 1 : 0);
