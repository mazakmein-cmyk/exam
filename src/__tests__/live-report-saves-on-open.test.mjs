/**
 * A LIVE REPORT THAT WAS NEVER SAVED NOW OPENS (20261206130000_live_report_can_save.sql)
 *
 * Run with: node src/__tests__/live-report-saves-on-open.test.mjs
 *
 * Replays the whole migration chain in PGlite (helpers/fullChainDb.mjs) and
 * pins, with the real get_live_exam_report running as each caller:
 *
 *   [1] before the fix, opening an ended session whose report was never saved
 *       fails on every visit ("INSERT is not allowed in a non-volatile
 *       function"); a report the session's end did save opens fine
 *   [2] the fix changes the function's read-only marking and nothing else
 *       (same body, owner, SECURITY DEFINER, search_path, grants), and
 *       applies twice
 *   [3] after it, the creator's open builds the report and saves it, and the
 *       next open reads the saved copy instead of building again
 *   [4] who may open it is unchanged: another creator, a student and a
 *       signed-out visitor are refused, and nothing is saved for them
 *   [5] a report the session's end already saved is read back, never rebuilt
 *   [6] pasting the security file again afterwards keeps the fix
 *   [7] the security check in docs/security-hardening.md stays all PASS
 *   [8] the file refuses to make the function writable if it has lost its
 *       creator-only check, and changes nothing
 *
 * PGlite is optional (not in package.json). Without it this file prints one
 * SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { buildFullChain } from "./helpers/fullChainDb.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FIX = "20261206130000_live_report_can_save.sql";
const HARDENING = "20261206000000_security_hardening.sql";
const SIG = "public.get_live_exam_report(uuid)";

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

console.log("\n📊 The live report that was never saved, on the whole migration chain\n");

const h = await buildFullChain({ stopBefore: FIX });
const q = async (sql, params = []) => (await h.db.query(sql, params)).rows;
const open = (who, examId) =>
  h.as(who, () => h.tryq("SELECT public.get_live_exam_report($1) AS r", [examId]));
const saved = async (examId) =>
  (
    await q(
      `SELECT count(*)::int AS n, max(computed_at)::text AS computed_at, max(payload ->> 'exam_name') AS exam_name
         FROM public.live_exam_reports WHERE live_exam_id = $1`,
      [examId]
    )
  )[0];
const CATALOG_SQL = `
  SELECT p.provolatile, p.prosrc, p.prosecdef, p.proconfig, p.proowner::int AS owner,
         p.proacl::text AS acl, p.proargtypes::text AS args, p.prorettype::regtype::text AS returns,
         p.proparallel, p.proisstrict, p.procost::text AS cost, p.proleakproof,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_x,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_x
    FROM pg_proc p WHERE p.oid = to_regprocedure($1)`;

await test("[0] every migration before the fix applies", () => {
  assert(h.failed.length === 0, "\n       " + h.failed.join("\n       "));
});

// A creator with three ended sessions: two whose report was never saved, one
// whose end did save it. Another creator, a student, and signed-out visitors.
const creator = await h.mkUser("report-creator@example.in", { meta: { user_type: "creator" } });
const otherCreator = await h.mkUser("report-other@example.in", { meta: { user_type: "creator" } });
const student = await h.mkUser("report-student@example.in");
const ended = async (name) =>
  (
    await q(
      `INSERT INTO public.live_exams (user_id, name, status, ended_at)
       VALUES ($1, $2, 'ended', now()) RETURNING id`,
      [creator.uid, name]
    )
  )[0].id;
const neverSavedA = await ended("Never saved A");
const neverSavedB = await ended("Never saved B");
const savedAtEnd = await ended("Saved at End");
await q(
  `INSERT INTO public.live_exam_reports (live_exam_id, payload)
   VALUES ($1, public.build_live_exam_report($1))`,
  [savedAtEnd]
);

// ── [1] the bug ──────────────────────────────────────────────────────────────
console.log("[1] Before the fix");
const before = (await q(CATALOG_SQL, [SIG]))[0];

await test("[1] opening a session whose report was never saved fails, on every visit", async () => {
  for (let visit = 1; visit <= 2; visit++) {
    const r = await open(creator, neverSavedA);
    assert(
      !r.ok && r.code === "0A000" && /not allowed in a non-volatile function/.test(r.msg),
      `visit ${visit}: ${show(r)}`
    );
  }
  const s = await saved(neverSavedA);
  assert(s.n === 0, "a failed open left a report behind: " + show(s));
});

await test("[1] a report the session's end saved opens fine (the bug needs a missing save)", async () => {
  const r = await open(creator, savedAtEnd);
  assert(r.ok && r.rows[0].r?.exam_name === "Saved at End", show(r));
});

// ── [2] the fix itself ───────────────────────────────────────────────────────
console.log("\n[2] The fix");
await test("[2] it applies, applies again, and its self-check runs to the end", async () => {
  const notices = await h.applyFile(FIX);
  const again = await h.applyFile(FIX);
  const done = (n) => n.some((m) => m.startsWith("Live report fixed"));
  assert(done(notices) && done(again), show({ notices, again }));
});

await test("[2] only the read-only marking changed: same body, owner, definer, search_path, grants", async () => {
  const after = (await q(CATALOG_SQL, [SIG]))[0];
  assert(before && after, "get_live_exam_report not found");
  assert(before.provolatile === "s" && after.provolatile === "v", show([before.provolatile, after.provolatile]));
  const rest = (row) => show({ ...row, provolatile: undefined });
  assert(rest(after) === rest(before), "changed beyond the marking:\n       " + rest(before) + "\n       " + rest(after));
  assert(after.prosecdef === true && after.auth_x === true, show(after));
});

// ── [3] the backup works ─────────────────────────────────────────────────────
console.log("\n[3] After the fix");
await test("[3] the creator's open builds the report, saves it, and returns it", async () => {
  const r = await open(creator, neverSavedA);
  assert(r.ok, show(r));
  const report = r.rows[0].r;
  assert(report?.exam_name === "Never saved A" && "questions" in report && "names" in report, show(report));
  const s = await saved(neverSavedA);
  assert(s.n === 1 && s.exam_name === "Never saved A", show(s));
});

await test("[3] the next open reads the saved copy instead of building again", async () => {
  await q(
    `UPDATE public.live_exam_reports SET payload = jsonb_set(payload, '{exam_name}', '"Saved copy"')
      WHERE live_exam_id = $1`,
    [neverSavedA]
  );
  const s0 = await saved(neverSavedA);
  const r = await open(creator, neverSavedA);
  assert(r.ok && r.rows[0].r?.exam_name === "Saved copy", show(r));
  const s1 = await saved(neverSavedA);
  assert(s1.n === 1 && s1.computed_at === s0.computed_at, show({ s0, s1 }));
});

// ── [4] who may open it ──────────────────────────────────────────────────────
console.log("\n[4] Who may open it");
for (const [label, who] of [
  ["another creator", otherCreator],
  ["a student", student],
  ["a signed-out visitor", "anon"],
]) {
  await test(`[4] ${label} is refused, and nothing is saved`, async () => {
    const r = await open(who, neverSavedB);
    assert(!r.ok && (/REPORT_NOT_CREATOR/.test(r.msg) || r.code === "42501"), show(r));
    const s = await saved(neverSavedB);
    assert(s.n === 0, show(s));
  });
}

await test("[4] the session's own creator still opens it", async () => {
  const r = await open(creator, neverSavedB);
  assert(r.ok && r.rows[0].r?.exam_name === "Never saved B", show(r));
});

// ── [5] a saved report ───────────────────────────────────────────────────────
console.log("\n[5] A report the session's end saved");
await test("[5] it is read back as before, never rebuilt", async () => {
  const s0 = await saved(savedAtEnd);
  const r = await open(creator, savedAtEnd);
  assert(r.ok && r.rows[0].r?.exam_name === "Saved at End", show(r));
  const s1 = await saved(savedAtEnd);
  assert(s1.n === 1 && s1.computed_at === s0.computed_at, show({ s0, s1 }));
});

// ── [6] paste order ──────────────────────────────────────────────────────────
console.log("\n[6] The security file pasted again");
await test("[6] pasting the security file again afterwards keeps the fix", async () => {
  const notices = await h.applyFile(HARDENING);
  assert(notices.some((m) => /retired admin address removed/.test(m)), show(notices));
  const [p] = await q(CATALOG_SQL, [SIG]);
  assert(p.provolatile === "v", show(p.provolatile));
});

// ── [7] the security check ───────────────────────────────────────────────────
console.log("\n[7] The security check");
await test("[7] the read-only check in docs/security-hardening.md stays all PASS", async () => {
  const doc = readFileSync(resolve(ROOT, "docs/security-hardening.md"), "utf8").replace(/\r\n/g, "\n");
  const step2 = doc.slice(doc.indexOf("## Step 2"));
  const sql = /```sql\n([\s\S]*?)```/.exec(step2)?.[1];
  assert(sql, "Step 2 query not found");
  const rows = await q(sql);
  const bad = rows.filter((r) => r.result !== "PASS");
  assert(rows.length >= 11 && bad.length === 0, show(bad.length ? bad : rows.length));
});

// ── [8] the file's own guard ─────────────────────────────────────────────────
console.log("\n[8] The file's guard");
await test("[8] it will not make a function writable that has lost its creator-only check", async () => {
  const [{ def }] = await q("SELECT pg_get_functiondef(to_regprocedure($1)) AS def", [SIG]);
  const gateless = def.split("RAISE EXCEPTION 'REPORT_NOT_CREATOR'").join("RAISE EXCEPTION 'SOMETHING_ELSE'");
  assert(gateless !== def, "fixture: the creator-only check is not in the body");
  try {
    await h.db.exec(gateless);
    await h.db.exec(`ALTER FUNCTION ${SIG} STABLE`);
    let msg = "";
    try {
      await h.applyFile(FIX);
    } catch (e) {
      msg = e.message;
    }
    await h.db.exec("ROLLBACK").catch(() => {});
    assert(/lost its creator-only check/.test(msg), "the file went ahead: " + show(msg));
    const [p] = await q(CATALOG_SQL, [SIG]);
    assert(p.provolatile === "s", "the marking changed anyway: " + show(p.provolatile));
  } finally {
    await h.db.exec(def);
    await h.db.exec(`ALTER FUNCTION ${SIG} VOLATILE`);
  }
});

await h.close();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
