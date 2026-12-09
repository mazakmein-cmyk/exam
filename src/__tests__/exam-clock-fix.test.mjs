/**
 * THE EXAM CLOCK RUNS AGAIN (20261206120000_exam_clock_fix.sql)
 *
 * Run with: node src/__tests__/exam-clock-fix.test.mjs
 *
 * Replays the whole migration chain in PGlite (helpers/fullChainDb.mjs) and
 * pins, with the real start_exam_clock running as a signed-in student:
 *
 *   [1] before the fix every start fails (max() of a uuid), so the app was
 *       always on its fallback insert: no server deadline, nothing to resume
 *   [2] the fix changes that one expression and nothing else in the function,
 *       keeps it SECURITY INVOKER, signed-in callers only, and applies twice
 *   [3] a start writes the server deadline, and the security file's insert
 *       guard leaves it in place (the attempt itself starts unscored)
 *   [4] a refresh resumes: the same attempt, the time left, no new row
 *   [5] the paper caps the clock: a forged ten-hour request gets the paper's
 *       own minutes
 *   [6] once the deadline has passed, the next start is a fresh attempt
 *   [7] a multi-section start: one row per section, created_at one
 *       millisecond apart in order, one shared deadline
 *   [8] a signed-out visitor and a creator account cannot start one
 *   [9] the query the 15-minute seal runs (attemptFiling.ts) finds the open
 *       sitting, which it never could while no deadline was written
 *  [10] the security check in docs/security-hardening.md stays all PASS
 *
 * PGlite is optional (not in package.json). Without it this file prints one
 * SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { buildFullChain } from "./helpers/fullChainDb.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FIX = "20261206120000_exam_clock_fix.sql";
const SIG = "public.start_exam_clock(uuid[], integer, text)";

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
const show = (v) => JSON.stringify(v);

console.log("\n⏱  The exam clock fix, on the whole migration chain\n");

const h = await buildFullChain({ stopBefore: FIX });
const q = async (sql, params = []) => (await h.db.query(sql, params)).rows;
const start = (who, sections, seconds) =>
  h.as(who, () => h.tryq("SELECT public.start_exam_clock($1::uuid[], $2, 'en') AS r", [sections, seconds]));

await test("[0] every migration before the fix applies", () => {
  assert(h.failed.length === 0, "\n       " + h.failed.join("\n       "));
});

// A published exam with two timed sections, a creator and three students.
const creator = await h.mkUser("clock-creator@example.in", { meta: { user_type: "creator" } });
const riya = await h.mkUser("riya@example.in");
const sam = await h.mkUser("sam@example.in");
const tara = await h.mkUser("tara@example.in");
const [exam] = await q(
  "INSERT INTO public.exams (user_id, name, is_published) VALUES ($1, 'Clock exam', true) RETURNING id",
  [creator.uid]
);
const [s1] = await q(
  "INSERT INTO public.sections (exam_id, name, time_minutes, sort_order) VALUES ($1, 'Maths', 10, 1) RETURNING id",
  [exam.id]
);
const [s2] = await q(
  "INSERT INTO public.sections (exam_id, name, time_minutes, sort_order) VALUES ($1, 'English', 20, 2) RETURNING id",
  [exam.id]
);

// ── [1] the bug ──────────────────────────────────────────────────────────────
console.log("[1] Before the fix");
const before = (await q("SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG]))[0];

await test("[1] start_exam_clock fails on every call: Postgres has no max() for a uuid", async () => {
  const r = await start(riya, [s1.id], 600);
  assert(!r.ok && /max\(uuid\)/.test(r.msg), show(r));
  const [n] = await q("SELECT count(*)::int AS n FROM public.attempts WHERE user_id = $1", [riya.uid]);
  assert(n.n === 0, "a failed start left rows behind: " + show(n));
});

// ── [2] the fix itself ───────────────────────────────────────────────────────
console.log("\n[2] The fix");
let notices = [];
await test("[2] it applies, applies again, and its self-check runs to the end", async () => {
  notices = await h.applyFile(FIX);
  const again = await h.applyFile(FIX);
  const done = (n) => n.some((m) => m.startsWith("Exam clock fixed"));
  assert(done(notices) && done(again), show({ notices, again }));
});

await test("[2] only the one expression changed in the function", async () => {
  const [after] = await q("SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG]);
  assert(before && after, "start_exam_clock not found");
  const expected = before.prosrc.replace("MAX(s.exam_id)", "MAX(s.exam_id::text)::uuid");
  assert(expected !== before.prosrc, "fixture: the broken expression is not in the old body");
  assert(after.prosrc === expected, "the body changed beyond the one expression");
});

await test("[2] it stays SECURITY INVOKER, and only signed-in users may call it", async () => {
  const [p] = await q(
    `SELECT prosecdef,
            has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon_x,
            has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth_x
       FROM pg_proc WHERE oid = to_regprocedure($1)`,
    [SIG]
  );
  assert(p.prosecdef === false && p.anon_x === false && p.auth_x === true, show(p));
});

// ── [3] - [7] the clock, running ─────────────────────────────────────────────
console.log("\n[3] A start");
let first = null;
await test("[3] a student's start writes the server deadline, and the attempt starts unscored", async () => {
  const r = await start(riya, [s1.id], 600);
  assert(r.ok, show(r));
  first = r.rows[0].r;
  assert(first.resumed === false && first.attempts.length === 1, show(first));
  assert(first.remaining_seconds >= 595 && first.remaining_seconds <= 600, show(first));
  const [row] = await q(
    `SELECT section_id, clock_deadline_at, submitted_at, score,
            EXTRACT(EPOCH FROM (clock_deadline_at - started_at))::int AS secs
       FROM public.attempts WHERE id = $1`,
    [first.attempts[0].id]
  );
  assert(row.section_id === s1.id && row.clock_deadline_at && row.secs === 600, show(row));
  assert(row.submitted_at === null && Number(row.score) === 0, "the attempt did not start unscored: " + show(row));
});

console.log("\n[4] A refresh");
await test("[4] starting again resumes the same attempt with the time left, and adds no row", async () => {
  const r = await start(riya, [s1.id], 600);
  assert(r.ok, show(r));
  const again = r.rows[0].r;
  assert(again.resumed === true && again.attempts[0].id === first.attempts[0].id, show(again));
  assert(again.remaining_seconds > 0 && again.remaining_seconds <= first.remaining_seconds, show(again));
  const [n] = await q("SELECT count(*)::int AS n FROM public.attempts WHERE user_id = $1", [riya.uid]);
  assert(n.n === 1, show(n));
});

console.log("\n[5] The paper's cap");
await test("[5] a forged ten-hour request gets the section's own 20 minutes", async () => {
  const r = await start(sam, [s2.id], 36000);
  assert(r.ok, show(r));
  const c = r.rows[0].r;
  assert(c.remaining_seconds >= 1195 && c.remaining_seconds <= 1200, show(c));
});

console.log("\n[6] After the deadline");
await test("[6] once the deadline has passed, the next start is a fresh attempt", async () => {
  await q("UPDATE public.attempts SET clock_deadline_at = now() - interval '1 minute' WHERE id = $1", [
    first.attempts[0].id,
  ]);
  const r = await start(riya, [s1.id], 600);
  assert(r.ok, show(r));
  const fresh = r.rows[0].r;
  assert(fresh.resumed === false && fresh.attempts[0].id !== first.attempts[0].id, show(fresh));
  assert(fresh.remaining_seconds >= 595, show(fresh));
});

console.log("\n[7] A multi-section start");
await test("[7] one row per section, created_at a millisecond apart in order, one deadline", async () => {
  const r = await start(tara, [s1.id, s2.id], 1800);
  assert(r.ok, show(r));
  const m = r.rows[0].r;
  assert(m.attempts.length === 2 && m.attempts[0].section_id === s1.id && m.attempts[1].section_id === s2.id, show(m));
  const rows = await q(
    `SELECT section_id, clock_deadline_at, created_at FROM public.attempts
      WHERE user_id = $1 ORDER BY created_at`,
    [tara.uid]
  );
  assert(rows.length === 2 && rows[0].section_id === s1.id, show(rows));
  assert(new Date(rows[1].created_at) - new Date(rows[0].created_at) === 1, "created_at not staggered: " + show(rows));
  assert(new Date(rows[0].clock_deadline_at).getTime() === new Date(rows[1].clock_deadline_at).getTime(), show(rows));
  assert(m.remaining_seconds >= 1795 && m.remaining_seconds <= 1800, show(m));
});

console.log("\n[8] Who may start one");
await test("[8] a signed-out visitor is refused (permission denied)", async () => {
  const r = await start("anon", [s1.id], 600);
  assert(!r.ok && r.code === "42501", show(r));
});

await test("[8] a creator account cannot start one (the rule the plain insert had)", async () => {
  const r = await start(creator, [s1.id], 600);
  assert(!r.ok, show(r));
  const [n] = await q("SELECT count(*)::int AS n FROM public.attempts WHERE user_id = $1", [creator.uid]);
  assert(n.n === 0, show(n));
});

console.log("\n[9] The 15-minute seal");
await test("[9] the query the seal runs finds the student's open sitting", async () => {
  // attemptFiling.ts sealAndFileSections, as the student, through RLS.
  const r = await h.as(sam, () =>
    h.tryq(
      `SELECT id, section_id, time_spent_seconds FROM public.attempts
        WHERE user_id = $1 AND section_id = ANY($2::uuid[])
          AND submitted_at IS NULL AND clock_deadline_at IS NOT NULL`,
      [sam.uid, [s2.id]]
    )
  );
  assert(r.ok && r.rows.length === 1 && r.rows[0].section_id === s2.id, show(r));
});

console.log("\n[10] The security check");
await test("[10] the read-only check in docs/security-hardening.md stays all PASS", async () => {
  const doc = readFileSync(resolve(ROOT, "docs/security-hardening.md"), "utf8").replace(/\r\n/g, "\n");
  const step2 = doc.slice(doc.indexOf("## Step 2"));
  const sql = /```sql\n([\s\S]*?)```/.exec(step2)?.[1];
  assert(sql, "Step 2 query not found");
  const rows = await q(sql);
  const bad = rows.filter((r) => r.result !== "PASS");
  assert(rows.length >= 11 && bad.length === 0, show(bad.length ? bad : rows.length));
});

await h.close();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
