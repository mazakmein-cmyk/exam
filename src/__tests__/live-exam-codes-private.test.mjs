/**
 * LIVE EXAM JOIN CODES ARE A REAL SECRET (20261209020000_live_exam_codes_private.sql)
 *
 * Run with: node src/__tests__/live-exam-codes-private.test.mjs
 *
 * Replays the whole migration chain in PGlite (helpers/fullChainDb.mjs) and pins:
 *
 *   [1] before the fix, a signed-out visitor and any student list every
 *       session's code, and read other sessions' questions and standings
 *   [2] the fix applies twice
 *   [3] nobody outside a session can list it, its sections, its played
 *       questions or its standings any more
 *   [4] the exact code still finds a session (signed in or not); a draft's
 *       code, a wrong code and rubbish find nothing
 *   [5] the join works exactly as before: a student joins a published or live
 *       session, not an ended one, a creator account cannot, and the joined
 *       student then sees the session, its sections, the played questions and
 *       the leaderboard (with privacy masking intact)
 *   [6] the session's creator still sees everything (control room, present
 *       screen)
 *   [7] the file refuses to finish while another rule still shows live exams
 *       to everyone
 *   [8] the security check in docs/security-hardening.md stays all PASS
 *
 * PGlite is optional (not in package.json). Without it this file prints one
 * SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { buildFullChain } from "./helpers/fullChainDb.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FIX = "20261209020000_live_exam_codes_private.sql";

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

console.log("\n🔑 Live exam join codes, on the whole migration chain\n");

const h = await buildFullChain({ stopBefore: FIX });
const q = async (sql, params = []) => (await h.db.query(sql, params)).rows;
const read = (who, sql, params = []) => h.as(who, () => h.tryq(sql, params));

await test("[0] every migration before the fix applies", () => {
  assert(h.failed.length === 0, "\n       " + h.failed.join("\n       "));
});

const teacher = await h.mkUser("codes-teacher@example.in", { meta: { user_type: "creator" } });
const otherCreator = await h.mkUser("codes-other@example.in", { meta: { user_type: "creator" } });
const riya = await h.mkUser("codes-riya@example.in");
const sam = await h.mkUser("codes-sam@example.in");
const raj = await h.mkUser("codes-raj@example.in");

async function session(name, status, cursor = -1) {
  const [e] = await q(
    `INSERT INTO public.live_exams (user_id, name, status, current_question_index, leaderboard_visibility)
     VALUES ($1, $2, $3, $4, 'full') RETURNING id, share_code`,
    [teacher.uid, name, status, cursor]
  );
  const [s] = await q("INSERT INTO public.live_sections (live_exam_id, name) VALUES ($1, 'Maths') RETURNING id", [e.id]);
  for (let i = 1; i <= 3; i++) {
    await q(
      "INSERT INTO public.live_questions (live_section_id, q_no, text, global_index) VALUES ($1, $2, $3, $2)",
      [s.id, i, `${name} Q${i}`]
    );
  }
  return { ...e, section: s.id };
}
const live = await session("Class 10B private quiz", "live", 1);
const published = await session("Tomorrow's quiz", "published");
const ended = await session("Last week's quiz", "ended");
const draft = await session("Draft quiz", "draft");
// Sam was in the live session before the fix, so the standings have a row.
await q("INSERT INTO public.live_participants (live_exam_id, user_id, display_name) VALUES ($1, $2, 'Sam')", [live.id, sam.uid]);
await q("INSERT INTO public.live_participants (live_exam_id, user_id, display_name) VALUES ($1, $2, 'Sam')", [ended.id, sam.uid]);

const listCodes = (who) => read(who, "SELECT name, share_code FROM public.live_exams ORDER BY name");
const playedQuestions = (who, examSection) =>
  read(who, "SELECT text FROM public.live_questions_student WHERE live_section_id = $1", [examSection]);
const standings = (who, examId) =>
  read(who, "SELECT display_name FROM public.live_participants_public WHERE live_exam_id = $1", [examId]);

// ── [1] the hole ─────────────────────────────────────────────────────────────
console.log("[1] Before the fix");
await test("[1] a signed-out visitor lists every session with its code", async () => {
  const r = await listCodes("anon");
  assert(r.ok && r.rows.some((x) => x.share_code === live.share_code), show(r));
});
await test("[1] a student outside the session reads its played questions and standings", async () => {
  const qs = await playedQuestions(raj, live.section);
  const lb = await standings(raj, live.id);
  assert(qs.ok && qs.rows.length === 2 && lb.ok && lb.rows.length === 1, show({ qs, lb }));
});

// ── [2] the fix ──────────────────────────────────────────────────────────────
console.log("\n[2] The fix");
await test("[2] it applies, applies again, and its self-check runs to the end", async () => {
  const a = await h.applyFile(FIX);
  const b = await h.applyFile(FIX);
  const done = (x) => x.some((m) => m.startsWith("Live exam codes private"));
  assert(done(a) && done(b), show({ a, b }));
});

// ── [3] outsiders ────────────────────────────────────────────────────────────
console.log("\n[3] Outside the session");
for (const [label, who] of [["a signed-out visitor", "anon"], ["a student outside every session", raj], ["another creator", otherCreator]]) {
  await test(`[3] ${label} lists no session and no code`, async () => {
    const r = await listCodes(who);
    assert(!r.ok || r.rows.length === 0, show(r));
  });
}
await test("[3] an outsider reads no sections, played questions or standings", async () => {
  const sec = await read(raj, "SELECT id FROM public.live_sections");
  const qs = await playedQuestions(raj, live.section);
  const lb = await standings(raj, live.id);
  assert(sec.ok && sec.rows.length === 0, "sections: " + show(sec));
  assert(qs.ok && qs.rows.length === 0, "questions: " + show(qs));
  assert(lb.ok && lb.rows.length === 0, "standings: " + show(lb));
});

// ── [4] the code ─────────────────────────────────────────────────────────────
console.log("\n[4] Finding a session by its code");
const byCode = (who, code) =>
  read(who, "SELECT id, name, status FROM public.get_live_exam_by_share_code($1)", [code]);
await test("[4] the exact code finds the session, signed in or not, in any letter case", async () => {
  for (const who of ["anon", raj]) {
    const r = await byCode(who, ` ${live.share_code.toLowerCase()} `);
    assert(r.ok && r.rows.length === 1 && r.rows[0].id === live.id, show(r));
  }
});
await test("[4] an ended session is still found (people who were in it reopen the link)", async () => {
  const r = await byCode(raj, ended.share_code);
  assert(r.ok && r.rows.length === 1 && r.rows[0].status === "ended", show(r));
});
await test("[4] a draft's code, a wrong code and rubbish find nothing", async () => {
  for (const code of [draft.share_code, "ZZZZZZZZ", "", "' OR 1=1 --"]) {
    const r = await byCode(raj, code);
    assert(r.ok && r.rows.length === 0, `${code}: ${show(r)}`);
  }
});

// ── [5] joining ──────────────────────────────────────────────────────────────
console.log("\n[5] Joining");
const join = (who, examId, name) =>
  read(
    who,
    "INSERT INTO public.live_participants (live_exam_id, user_id, display_name) VALUES ($1, $2, $3) RETURNING id",
    [examId, who.uid, name]
  );
await test("[5] a student joins a live session and a published one with the id the code gave", async () => {
  const a = await join(riya, live.id, "Riya");
  const b = await join(riya, published.id, "Riya");
  assert(a.ok && b.ok, show({ a, b }));
});
await test("[5] nobody new joins an ended session (the page shows its 'session over' message)", async () => {
  const r = await join(raj, ended.id, "Raj");
  assert(!r.ok && r.code === "42501", show(r));
});
await test("[5] a creator account cannot join someone's session", async () => {
  const r = await join(otherCreator, live.id, "Other");
  assert(!r.ok && r.code === "42501", show(r));
});
await test("[5] once in, the student sees the session, its sections, the played questions and the leaderboard", async () => {
  const e = await read(riya, "SELECT id, share_code FROM public.live_exams WHERE id = $1", [live.id]);
  const sec = await read(riya, "SELECT id FROM public.live_sections WHERE live_exam_id = $1", [live.id]);
  const qs = await playedQuestions(riya, live.section);
  const lb = await standings(riya, live.id);
  assert(e.ok && e.rows.length === 1, "exam: " + show(e));
  assert(sec.ok && sec.rows.length === 1, "sections: " + show(sec));
  assert(qs.ok && qs.rows.length === 2, "the two played questions: " + show(qs));
  assert(lb.ok && lb.rows.length === 2, "Sam and Riya: " + show(lb));
});
await test("[5] ... but still nothing of a session they are not in", async () => {
  const e = await read(riya, "SELECT id FROM public.live_exams WHERE id = $1", [ended.id]);
  const lb = await standings(riya, ended.id);
  assert(e.ok && e.rows.length === 0 && lb.ok && lb.rows.length === 0, show({ e, lb }));
});
await test("[5] privacy mode still hides the others' names from someone in the room", async () => {
  await q("UPDATE public.live_exams SET privacy_mode = true WHERE id = $1", [live.id]);
  const lb = await read(riya, "SELECT user_id, display_name FROM public.live_participants_public WHERE live_exam_id = $1", [live.id]);
  await q("UPDATE public.live_exams SET privacy_mode = false WHERE id = $1", [live.id]);
  const sams = lb.rows.filter((r) => r.user_id !== riya.uid);
  assert(lb.ok && sams.length === 1 && sams[0].user_id === null && sams[0].display_name !== "Sam", show(lb));
});
await test("[5] someone who was in an ended session still reads it", async () => {
  const e = await read(sam, "SELECT id FROM public.live_exams WHERE id = $1", [ended.id]);
  const qs = await playedQuestions(sam, ended.section);
  assert(e.ok && e.rows.length === 1 && qs.ok && qs.rows.length === 3, show({ e, qs }));
});

// ── [6] the creator ──────────────────────────────────────────────────────────
console.log("\n[6] The creator");
await test("[6] the creator lists every session of theirs with its code, drafts included", async () => {
  const r = await listCodes(teacher);
  assert(r.ok && r.rows.length === 4 && r.rows.every((x) => x.share_code), show(r));
});
await test("[6] the present screen (the creator) reads played questions and standings", async () => {
  const qs = await playedQuestions(teacher, live.section);
  const lb = await standings(teacher, live.id);
  assert(qs.ok && qs.rows.length === 2 && lb.ok && lb.rows.length === 2, show({ qs, lb }));
});

// ── [7] the guard ────────────────────────────────────────────────────────────
console.log("\n[7] The file's guard");
await test("[7] it stops, naming the rule, while another rule shows live exams to everyone", async () => {
  await h.db.exec(`CREATE POLICY "stray open read" ON public.live_exams FOR SELECT USING (true)`);
  let msg = "";
  try {
    await h.applyFile(FIX);
  } catch (e) {
    msg = e.message;
  } finally {
    await h.db.exec("ROLLBACK").catch(() => {});
    await h.db.exec(`DROP POLICY IF EXISTS "stray open read" ON public.live_exams`);
  }
  assert(/stray open read/.test(msg), "the file went ahead: " + show(msg));
});

// ── [8] the security check ───────────────────────────────────────────────────
console.log("\n[8] The security check");
await test("[8] the read-only check in docs/security-hardening.md stays all PASS", async () => {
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
