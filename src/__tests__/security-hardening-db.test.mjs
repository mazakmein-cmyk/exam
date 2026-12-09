/**
 * SECURITY HARDENING: EACH HOLE PROVEN OPEN, THEN SHUT, AND THE APP'S OWN WRITES STILL WORK
 *
 * Run with: node src/__tests__/security-hardening-db.test.mjs
 *
 * Executes the whole migration chain in PGlite (helpers/fullChainDb.mjs) and
 * pins, for
 *     supabase/migrations/20261206000000_security_hardening.sql
 *
 *   [1] the chain before it applies cleanly, and every hole it closes is REAL
 *       there: each attack below succeeds before the file is pasted
 *   [2] the file applies twice, and its closing self-check runs to the end
 *   [3] views: no browser role writes through any public view; visitors still
 *       read public_profiles (the creator bylines in the library)
 *   [4] live report helpers: no browser role calls them; the creator's report
 *       still opens, and every function that uses them runs as its owner
 *   [5] profile flags: self-granting saves nothing, a granted flag survives the
 *       user's own edits, the admin console still grants and revokes, the
 *       official account keeps its gold tick, onboarding and the profile dialog
 *       still save
 *   [6] attempts: a forged "already submitted at 100%" insert lands unscored;
 *       the app's two inserts, start_exam_clock and submit_exam_attempt work as
 *       before; answered / visited counts are the server's
 *   [7] the eight admin functions carry a search_path, still answer the admin,
 *       and refuse a student, the retired admin address and a visitor with
 *       no account
 *   [8] the queries a PDF import runs as its caller (first written for
 *       parse-pdf, removed 2026-12-09): the exam's creator gets through,
 *       anyone else gets nothing
 *   [9] fallback_verify_gate: service role only, unverified accounts only,
 *       site-wide, per-address and per-IP limits, a request over a limit (or
 *       input that is not an address) writes nothing, a window that has passed
 *       starts again, expired rows are swept, and it shares no rows with
 *       check_account_exists
 *   [12] signed-out visitors run none of the admin functions or live host
 *       controls whose checks a missing e-mail / user id slipped past; admins
 *       and hosts still run every one, other signed-in users get the same
 *       refusal as before
 *   [13] the retired admin address (part 9): before the file it runs the
 *       admin functions and the Overview stats refuse the admin who stays;
 *       after it no function names it, each one that did differs in that
 *       address only (same owner, SECURITY DEFINER, settings and grants),
 *       the retired address is refused by all of them and the admin who
 *       stays gets past every one's check
 *   [10] after every migration that follows it, the closures still hold
 *   [11] re-pasting older files after it: 20260818 brings back the view's
 *       write grants, yet no one reaches another user's profile; pasting this
 *       file again closes the view, restores 20261130's search_paths, takes
 *       back the EXECUTE that 20261130's fresh admin_get_all_exams hands out
 *       and shuts out the retired address 20261130 lets back in
 *
 * The SQL each step runs is the SQL the app sends: the inserts are copied from
 * OnboardingModal.tsx, ProfileDialog.tsx, examService.ts and ExamSimulator.tsx.
 *
 * PGlite is optional (not in package.json). Without it this file prints one
 * SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { readFileSync } from "fs";
import { resolve } from "path";
import { buildFullChain } from "./helpers/fullChainDb.mjs";
import { MIGRATIONS_DIR } from "./helpers/pgliteHarness.mjs";

const HARDENING = "20261206000000_security_hardening.sql";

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

const show = (v) => JSON.stringify(v);
const read = (file) => readFileSync(resolve(MIGRATIONS_DIR, file), "utf-8").replace(/\r\n/g, "\n");

// The addresses come out of the migrations, not written down under src/.
const GATE = /auth\.jwt\(\) ->> 'email' NOT IN \('([^']+)', '([^']+)'\)/.exec(
  read("20261128000000_profiles_last_active.sql")
);
const OFFICIAL = /lower\(u\.email\) = '([^']+)'/.exec(read("20260818000000_public_profiles_view.sql"));
if (!GATE || !OFFICIAL) throw new Error("admin gate or gold-tick address not found in the migrations");
const OFFICIAL_EMAIL = OFFICIAL[1];
// Part 9 retires the gate's other address; the official one is the admin who stays.
const ADMIN_EMAIL = OFFICIAL_EMAIL;
const RETIRED_EMAIL = [GATE[1], GATE[2]].find((e) => e !== OFFICIAL_EMAIL);
if (![GATE[1], GATE[2]].includes(ADMIN_EMAIL) || !RETIRED_EMAIL) {
  throw new Error("the admin gate no longer pairs the official address with the retired one: " + GATE[0]);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** What part 9 does to a function body: the retired address out, the admin who stays in. */
const retireAddress = (src) =>
  src
    .replace(new RegExp(`'${escapeRe(RETIRED_EMAIL)}'\\s*,\\s*'${escapeRe(ADMIN_EMAIL)}'`, "gi"), `'${ADMIN_EMAIL}'`)
    .replace(new RegExp(`'${escapeRe(ADMIN_EMAIL)}'\\s*,\\s*'${escapeRe(RETIRED_EMAIL)}'`, "gi"), `'${ADMIN_EMAIL}'`)
    .replace(new RegExp(escapeRe(RETIRED_EMAIL), "gi"), ADMIN_EMAIL);
/** Functions in public whose body names `email`. */
const NAMING_SQL = `SELECT p.proname, oidvectortypes(p.proargtypes) AS types, p.prosrc, p.prosecdef, p.proconfig,
         pg_get_userbyid(p.proowner) AS owner,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_x,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_x,
         has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_x
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ILIKE '%' || $1 || '%'
   ORDER BY p.proname, 2`;

const FLAGS = ["is_verified", "is_admin_gold", "can_set_paper_type", "can_use_ai_import", "can_view_question_topics"];
const FLAG_LIST = FLAGS.join(", ");
const ALL_FLAGS_ON = FLAGS.map((f) => `${f} = true`).join(", ");

const HELPERS = [
  ["build_live_exam_report", "public.build_live_exam_report(uuid)", "SELECT public.build_live_exam_report($1) AS r"],
  ["live_report_with_names", "public.live_report_with_names(uuid, jsonb, boolean)", "SELECT public.live_report_with_names($1, '{}'::jsonb, true) AS r"],
  ["compute_live_moments", "public.compute_live_moments(uuid, integer)", "SELECT public.compute_live_moments($1, 0) AS r"],
  ["live_refresh_fastest_names", "public.live_refresh_fastest_names(uuid)", "SELECT public.live_refresh_fastest_names($1) AS r"],
];

const ADMIN_FUNCTIONS = [
  "public.admin_delete_exam_category(uuid)",
  "public.admin_get_all_exams()",
  "public.admin_get_analytics()",
  "public.admin_get_exam_preview(uuid)",
  "public.admin_toggle_verified(uuid)",
  "public.admin_unpublish_exam(uuid)",
  "public.admin_update_exam_status(uuid, boolean)",
  "public.get_admin_stats()",
];

// Part 8: every function a signed-out visitor could run because its check
// compared against an e-mail or user id the visitor does not have.
const SIGNED_IN_ONLY_ADMIN = [
  "public.admin_get_all_exams()",
  "public.admin_get_analytics()",
  "public.admin_get_exam_preview(uuid)",
  "public.admin_get_user_attempts(uuid)",
  "public.admin_set_ai_import_access(uuid, boolean)",
  "public.admin_set_paper_type_access(uuid, boolean)",
  "public.admin_set_paper_year_max(integer)",
  "public.admin_toggle_verified(uuid)",
  "public.admin_unpublish_exam(uuid)",
  "public.admin_update_exam_status(uuid, boolean)",
  "public.get_admin_stats()",
];
const LIVE_HOST_CONTROLS = [
  "public.unlock_next_live_question(uuid)",
  "public.add_live_question_time(uuid, integer)",
  "public.end_live_question_time(uuid)",
  "public.undo_last_live_unlock(uuid)",
];
/** A call of `sig` with arguments of the right types (what they name does not matter to a refusal). */
const callOf = (sig, id) => {
  const [, name, args] = /^public\.(\w+)\((.*)\)$/.exec(sig);
  const values = args
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean)
    .map((t) => (t === "uuid" ? `'${id}'::uuid` : t === "boolean" ? "true" : t === "integer" ? (name === "add_live_question_time" ? "60" : "2030") : "NULL"));
  return `SELECT * FROM public.${name}(${values.join(", ")})`;
};

console.log("\n🔒 Security hardening, on the whole migration chain\n");

const h = await buildFullChain({ stopBefore: HARDENING });
const q = async (sql, params = []) => (await h.db.query(sql, params)).rows;

/**
 * Each signature called once as the signed-in user `who`, inside one
 * transaction that is rolled back (a savepoint per call), so nothing any call
 * does reaches a later test. A signature in `internal` (no EXECUTE for
 * signed-in users) is called the way its SECURITY DEFINER callers call it:
 * as the owner, carrying the user's JWT.
 */
async function sweep(who, sigs, id, internal = []) {
  const out = {};
  await h.db.exec("BEGIN");
  try {
    await h.as(who, async () => {
      for (const sig of sigs) {
        await h.db.exec("SAVEPOINT sweep");
        if (internal.includes(sig)) await h.db.exec("RESET ROLE");
        const r = await h.tryq(callOf(sig, id));
        await h.db.exec(r.ok ? "RELEASE SAVEPOINT sweep" : "ROLLBACK TO SAVEPOINT sweep");
        if (internal.includes(sig)) await h.db.exec("SET ROLE authenticated");
        out[sig] = r;
      }
    });
  } finally {
    await h.db.exec("ROLLBACK");
  }
  return out;
}

// ── [1] the chain before the file, and the holes in it ──────────────────────
console.log("[1] Before the hardening file");

await test("[1] every migration before it applies", () => {
  assert(h.failed.length === 0, "\n       " + h.failed.join("\n       "));
});

const creator = await h.mkUser("creator@example.in", { meta: { user_type: "creator" } });
const student = await h.mkUser("student@example.in");
const victim = await h.mkUser("victim@example.in");
// The admin who stays is also the official account, which onboards in [5].
const admin = await h.mkUser(ADMIN_EMAIL, { profile: false });
const retired = await h.mkUser(RETIRED_EMAIL);

// Every function that names the retired address, as the file finds them.
const namedBefore = await q(NAMING_SQL, [RETIRED_EMAIL]);
const RETIRED_SIGS = namedBefore.map((f) => `public.${f.proname}(${f.types})`);
// Gates other functions call for them (exam_groups_admin_gate): no browser runs them directly.
const INTERNAL_SIGS = namedBefore.filter((f) => !f.auth_x).map((f) => `public.${f.proname}(${f.types})`);
const NOBODY = "00000000-0000-4000-8000-00000000dead";

await test("[1] functions that let the retired admin address in exist (the fixture part 9 needs)", () => {
  assert(RETIRED_SIGS.length >= 30, show(RETIRED_SIGS));
  assert(INTERNAL_SIGS.every((s) => /_gate\(\)$/.test(s)), "only internal gates may skip the browser's EXECUTE: " + show(INTERNAL_SIGS));
  for (const sig of ["public.get_admin_stats()", "public.admin_unpublish_exam(uuid)", "public.admin_toggle_verified(uuid)"]) {
    assert(RETIRED_SIGS.includes(sig), `${sig} missing from ${show(RETIRED_SIGS)}`);
  }
});

await test("[1] the retired admin address still runs the admin functions: the Overview stats and every user", async () => {
  const stats = await h.as(retired, () => h.tryq("SELECT public.get_admin_stats() AS s"));
  assert(stats.ok && stats.rows[0].s, show(stats));
  const users = await h.as(retired, () => h.tryq("SELECT * FROM public.admin_get_all_users()"));
  assert(users.ok && users.rows.length > 0, show(users).slice(0, 300));
});

await test("[1] ...while the Overview stats refuse the admin who stays (they let in only the retired address)", async () => {
  const stats = await h.as(admin, () => h.tryq("SELECT public.get_admin_stats() AS s"));
  assert(!stats.ok && /Access Denied/i.test(stats.msg), show(stats));
});

const [exam] = await q(
  "INSERT INTO public.exams (user_id, name, is_published) VALUES ($1, 'Hardening exam', true) RETURNING id",
  [creator.uid]
);
const [section] = await q(
  "INSERT INTO public.sections (exam_id, name, time_minutes, sort_order) VALUES ($1, 'S1', 10, 1) RETURNING id",
  [exam.id]
);
const [q1] = await q(
  `INSERT INTO public.parsed_questions (section_id, q_no, text, answer_type, correct_answer)
   VALUES ($1, 1, 'Q1', 'single', '"A"') RETURNING id`,
  [section.id]
);
const [q2] = await q(
  `INSERT INTO public.parsed_questions (section_id, q_no, text, answer_type, correct_answer)
   VALUES ($1, 2, 'Q2', 'single', '"B"') RETURNING id`,
  [section.id]
);
const [live] = await q("INSERT INTO public.live_exams (user_id, name) VALUES ($1, 'Live') RETURNING id", [creator.uid]);
// The report End would have stored, so the creator's view reads it back.
await q(
  "INSERT INTO public.live_exam_reports (live_exam_id, payload) VALUES ($1, public.build_live_exam_report($1))",
  [live.id]
);
// A second live exam, running, with three questions: the host controls' stage.
const [stage] = await q(
  "INSERT INTO public.live_exams (user_id, name) VALUES ($1, 'Stage') RETURNING id, primary_language",
  [creator.uid]
);
const [stageSection] = await q(
  "INSERT INTO public.live_sections (live_exam_id, name, language) VALUES ($1, 'S1', $2) RETURNING id",
  [stage.id, stage.primary_language]
);
for (const n of [1, 2, 3]) {
  await q("INSERT INTO public.live_questions (live_section_id, q_no, text) VALUES ($1, $2, $3)", [
    stageSection.id,
    n,
    `Live Q${n}`,
  ]);
}
await q("UPDATE public.live_exams SET status = 'live' WHERE id = $1", [stage.id]);
const stageState = async () =>
  (
    await q(
      `SELECT current_question_index AS idx, current_question_extra_seconds AS extra
         FROM public.live_exams WHERE id = $1`,
      [stage.id]
    )
  )[0];
const resetStage = async () => {
  await q(
    `UPDATE public.live_exams
        SET current_question_index = -1, current_question_unlocked_at = NULL, current_question_extra_seconds = 0
      WHERE id = $1`,
    [stage.id]
  );
  await q("DELETE FROM public.live_unlock_log WHERE live_exam_id = $1", [stage.id]);
};

await test("[1] a visitor with no account can rename any user's profile through public_profiles", async () => {
  const r = await h.as("anon", () =>
    h.tryq("UPDATE public.public_profiles SET username = 'pwned_before' WHERE id = $1 RETURNING id", [victim.uid])
  );
  assert(r.ok && r.rows.length === 1, show(r));
  await q("UPDATE public.profiles SET username = 'victim' WHERE id = $1", [victim.uid]);
});

await test("[1] a visitor can call build_live_exam_report on anyone's live exam", async () => {
  const r = await h.as("anon", () => h.tryq(HELPERS[0][2], [live.id]));
  assert(r.ok && r.rows[0].r, show(r));
});

await test("[1] a visitor with no account can give anyone a blue tick (the admin e-mail check lets a missing e-mail through)", async () => {
  const r = await h.as("anon", () => h.tryq("SELECT public.admin_toggle_verified($1) AS r", [victim.uid]));
  assert(r.ok, show(r));
  const [p] = await q("SELECT is_verified FROM public.profiles WHERE id = $1", [victim.uid]);
  assert(p.is_verified === true, "fixture: the tick should be on " + show(p));
  await q("UPDATE public.profiles SET is_verified = false WHERE id = $1", [victim.uid]);
});

await test("[1] a visitor with no account can unlock the next question of someone else's live exam", async () => {
  const r = await h.as("anon", () => h.tryq(callOf(LIVE_HOST_CONTROLS[0], stage.id)));
  assert(r.ok, show(r));
  assert((await stageState()).idx === 0, "fixture: question 1 should be open " + show(await stageState()));
  await resetStage();
});

await test("[1] a creator can switch on every admin-only flag on their own profile", async () => {
  const r = await h.as(creator, () =>
    h.tryq(`UPDATE public.profiles SET ${ALL_FLAGS_ON} WHERE id = auth.uid() RETURNING ${FLAG_LIST}`)
  );
  assert(r.ok && FLAGS.every((f) => r.rows[0][f] === true), show(r));
  await q(`UPDATE public.profiles SET ${FLAGS.map((f) => `${f} = false`).join(", ")} WHERE id = $1`, [creator.uid]);
});

await test("[1] a student can insert an attempt already submitted at 100%", async () => {
  const r = await h.as(student, () =>
    h.tryq(
      `INSERT INTO public.attempts (user_id, section_id, score, total_questions, accuracy_percentage, submitted_at)
       VALUES (auth.uid(), $1, 2, 2, 100, now()) RETURNING id, score, submitted_at`,
      [section.id]
    )
  );
  assert(r.ok && r.rows[0].score === 2 && r.rows[0].submitted_at, show(r));
  await q("DELETE FROM public.attempts WHERE id = $1", [r.rows[0].id]);
});

// start_exam_clock is recorded, not judged, here: [6] holds it to the same
// outcome after the file. (On PostgreSQL 17 its MAX(exam_id) has no uuid
// version, so it fails before inserting anything, with or without this file.)
const clockCall = "SELECT public.start_exam_clock(ARRAY[$1]::uuid[], 600, 'en') AS res";
const outcome = (r) => (r.ok ? "ok" : `error ${r.code}: ${r.msg}`);
let clockBefore;
await test("[1] start_exam_clock's outcome is recorded", async () => {
  clockBefore = await h.as(student, () => h.tryq(clockCall, [section.id]));
  if (clockBefore.ok) {
    const ids = (clockBefore.rows[0].res?.attempts ?? []).map((a) => a.id);
    if (ids.length) await q("DELETE FROM public.attempts WHERE id = ANY($1::uuid[])", [ids]);
  }
});

await test("[1] a student can rewrite questions_answered on their own attempt", async () => {
  const [a] = await q("INSERT INTO public.attempts (user_id, section_id) VALUES ($1, $2) RETURNING id", [
    student.uid,
    section.id,
  ]);
  const r = await h.as(student, () =>
    h.tryq("UPDATE public.attempts SET questions_answered = 99 WHERE id = $1 RETURNING questions_answered", [a.id])
  );
  assert(r.ok && r.rows[0].questions_answered === 99, show(r));
  await q("DELETE FROM public.attempts WHERE id = $1", [a.id]);
});

// ── [2] the file itself ─────────────────────────────────────────────────────
console.log("\n[2] The hardening file");

let firstRun = [];
let secondRun = [];
await test("[2] it applies, and applies again", async () => {
  firstRun = await h.applyFile(HARDENING);
  secondRun = await h.applyFile(HARDENING);
});

await test("[2] its closing self-check runs to the end both times", () => {
  const done = (notices) => notices.some((m) => m.startsWith("Security hardening live"));
  assert(done(firstRun) && done(secondRun), show({ firstRun, secondRun }));
});

// ── [3] views ───────────────────────────────────────────────────────────────
console.log("\n[3] Views");

const views = await q(
  `SELECT c.relname AS name,
          (SELECT a.attname FROM pg_attribute a
            WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
            ORDER BY a.attnum LIMIT 1) AS first_col,
          coalesce(v.is_updatable = 'YES' OR v.is_insertable_into = 'YES', false) AS auto_updatable
     FROM pg_class c
     LEFT JOIN information_schema.views v ON v.table_schema = 'public' AND v.table_name = c.relname
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v', 'm')
    ORDER BY 1`
);

await test("[3] the chain has the four views this file was written for", () => {
  const names = views.map((v) => v.name);
  for (const v of ["public_profiles", "live_questions_student", "parsed_questions_student", "live_participants_public"]) {
    assert(names.includes(v), `${v} missing from ${show(names)}`);
  }
});

for (const [label, who] of [
  ["a visitor (anon)", "anon"],
  ["a signed-in student", student],
]) {
  await test(`[3] ${label} can insert, update or delete through no view`, async () => {
    for (const v of views) {
      // One plain column each: a computed column (public_profiles' COALESCE)
      // is refused by the rewriter before privileges are even looked at.
      for (const sql of [
        `INSERT INTO public.${v.name} (${v.first_col}) SELECT ${v.first_col} FROM public.${v.name} WHERE false`,
        `UPDATE public.${v.name} SET ${v.first_col} = ${v.first_col} WHERE false`,
        `DELETE FROM public.${v.name} WHERE false`,
      ]) {
        const r = await h.as(who, () => h.tryq(sql));
        assert(!r.ok, `${sql} went through`);
        // An auto-updatable view must be refused for lack of privilege, which
        // is this file's doing; any other view cannot be written at all.
        if (v.auto_updatable) assert(r.code === "42501", `${sql}: ${r.code} ${r.msg}`);
      }
    }
  });
}

await test("[3] the rename that worked before is refused and changes nothing", async () => {
  const r = await h.as("anon", () =>
    h.tryq("UPDATE public.public_profiles SET username = 'pwned_after' WHERE id = $1 RETURNING id", [victim.uid])
  );
  assert(!r.ok && r.code === "42501", show(r));
  const [p] = await q("SELECT username FROM public.profiles WHERE id = $1", [victim.uid]);
  assert(p.username === "victim", show(p));
});

await test("[3] visitors still read creator bylines from public_profiles", async () => {
  const r = await h.as("anon", () =>
    h.tryq("SELECT username, is_verified, is_admin_gold FROM public.public_profiles WHERE id = $1", [creator.uid])
  );
  assert(r.ok && r.rows.length === 1 && r.rows[0].username === "creator", show(r));
});

await test("[3] signed-in students still read the other views", async () => {
  for (const v of ["parsed_questions_student", "live_questions_student", "live_participants_public"]) {
    const r = await h.as(student, () => h.tryq(`SELECT count(*) AS n FROM public.${v}`));
    assert(r.ok, `${v}: ${show(r)}`);
  }
});

// ── [4] live report helpers ─────────────────────────────────────────────────
console.log("\n[4] Live report helpers");

for (const [label, who] of [
  ["a visitor", "anon"],
  ["a student", student],
  ["even the exam's own creator", creator],
]) {
  await test(`[4] ${label} cannot call any of the four helpers directly`, async () => {
    for (const [name, , sql] of HELPERS) {
      const r = await h.as(who, () => h.tryq(sql, [live.id]));
      assert(!r.ok && r.code === "42501", `${name}: ${show(r)}`);
    }
  });
}

await test("[4] the creator's report still opens (get_live_exam_report)", async () => {
  const r = await h.as(creator, () => h.tryq("SELECT public.get_live_exam_report($1) AS r", [live.id]));
  assert(r.ok && r.rows[0].r, show(r));
});

await test("[4] and still refuses someone else's report", async () => {
  const r = await h.as(student, () => h.tryq("SELECT public.get_live_exam_report($1) AS r", [live.id]));
  assert(!r.ok && /REPORT_NOT_CREATOR/.test(r.msg), show(r));
});

await test("[4] every function that calls a helper runs as its owner, so none lost access", async () => {
  const rows = await q(
    `SELECT p.proname, p.prosecdef, h.helper
       FROM pg_proc p
       JOIN unnest($1::text[]) AS h(helper) ON position(h.helper || '(' IN p.prosrc) > 0
      WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> h.helper`,
    [HELPERS.map(([name]) => name)]
  );
  assert(rows.length > 0, "no caller found: the search is broken");
  const invokers = rows.filter((r) => !r.prosecdef);
  assert(invokers.length === 0, "runs as the caller, so a browser would now be refused: " + show(invokers));
});

// ── [5] profile flags ───────────────────────────────────────────────────────
console.log("\n[5] Admin-only profile flags");

await test("[5] self-granting every flag saves nothing, and raises nothing", async () => {
  const r = await h.as(creator, () =>
    h.tryq(`UPDATE public.profiles SET ${ALL_FLAGS_ON} WHERE id = auth.uid() RETURNING ${FLAG_LIST}`)
  );
  assert(r.ok, show(r));
  assert(FLAGS.every((f) => r.rows[0][f] === false), show(r.rows[0]));
});

await test("[5] a new account cannot create its profile with the flags already on", async () => {
  const fresh = await h.mkUser("fresh@example.in", { profile: false });
  const r = await h.as(fresh, () =>
    h.tryq(
      `INSERT INTO public.profiles (id, username, ${FLAG_LIST})
       VALUES (auth.uid(), 'fresh', true, true, true, true, true) RETURNING ${FLAG_LIST}`
    )
  );
  assert(r.ok && FLAGS.every((f) => r.rows[0][f] === false), show(r));
});

await test("[5] so the Previous Year gate still holds for that creator", async () => {
  const r = await h.as(creator, () =>
    h.tryq("UPDATE public.exams SET paper_type = 'pyq' WHERE id = $1 RETURNING paper_type", [exam.id])
  );
  assert(!r.ok && /PAPER_TYPE_NOT_GRANTED/.test(r.msg), show(r));
});

await test("[5] and visitors see no tick on that creator's byline", async () => {
  const r = await h.as("anon", () =>
    h.tryq("SELECT is_verified, is_admin_gold FROM public.public_profiles WHERE id = $1", [creator.uid])
  );
  assert(r.ok && r.rows[0].is_verified === false && r.rows[0].is_admin_gold === false, show(r));
});

await test("[5] onboarding still creates a profile (OnboardingModal's insert)", async () => {
  const newbie = await h.mkUser("newbie@example.in", { profile: false });
  const r = await h.as(newbie, () =>
    h.tryq(
      `INSERT INTO public.profiles (id, full_name, username, phone_number)
       VALUES (auth.uid(), 'New Bie', 'newbie', '+91-90000-00000') RETURNING full_name, username, phone_number`
    )
  );
  assert(r.ok && r.rows[0].username === "newbie" && r.rows[0].phone_number === "+91-90000-00000", show(r));
});

await test("[5] the profile dialog still saves name and phone (ProfileDialog's update)", async () => {
  const r = await h.as(student, () =>
    h.tryq(
      `UPDATE public.profiles SET full_name = 'Renamed', phone_number = '+91-91111-11111'
       WHERE id = auth.uid() RETURNING full_name, phone_number`
    )
  );
  assert(r.ok && r.rows[0].full_name === "Renamed" && r.rows[0].phone_number === "+91-91111-11111", show(r));
});

await test("[5] the admin console still grants every flag", async () => {
  for (const fn of ["admin_set_paper_type_access", "admin_set_ai_import_access", "admin_set_question_topics_access"]) {
    const r = await h.as(admin, () => h.tryq(`SELECT public.${fn}($1, true) AS v`, [student.uid]));
    assert(r.ok, `${fn}: ${show(r)}`);
  }
  const t = await h.as(admin, () => h.tryq("SELECT public.admin_toggle_verified($1) AS v", [student.uid]));
  assert(t.ok && t.rows[0].v === true, show(t));
  const [p] = await q(`SELECT ${FLAG_LIST} FROM public.profiles WHERE id = $1`, [student.uid]);
  assert(
    p.is_verified && p.can_set_paper_type && p.can_use_ai_import && p.can_view_question_topics,
    show(p)
  );
});

await test("[5] a granted flag survives the user's own profile edits", async () => {
  const r = await h.as(student, () =>
    h.tryq(
      `UPDATE public.profiles SET full_name = 'Renamed again', can_use_ai_import = false, is_verified = false
       WHERE id = auth.uid() RETURNING full_name, ${FLAG_LIST}`
    )
  );
  assert(r.ok && r.rows[0].full_name === "Renamed again", show(r));
  const p = r.rows[0];
  assert(
    p.is_verified && p.can_set_paper_type && p.can_use_ai_import && p.can_view_question_topics,
    "an edit from the browser changed a flag: " + show(p)
  );
});

await test("[5] the admin console still revokes", async () => {
  const r = await h.as(admin, () => h.tryq("SELECT public.admin_set_ai_import_access($1, false) AS v", [student.uid]));
  assert(r.ok, show(r));
  const [p] = await q("SELECT can_use_ai_import FROM public.profiles WHERE id = $1", [student.uid]);
  assert(p.can_use_ai_import === false, show(p));
});

await test("[5] the official account still gets its gold tick when it onboards, and keeps it", async () => {
  const official = admin; // created without a profile: this is its onboarding
  const r = await h.as(official, () =>
    h.tryq(
      "INSERT INTO public.profiles (id, full_name, username) VALUES (auth.uid(), 'Official', 'official') RETURNING is_admin_gold"
    )
  );
  assert(r.ok && r.rows[0].is_admin_gold === true, show(r));
  const e = await h.as(official, () =>
    h.tryq("UPDATE public.profiles SET full_name = 'Official team' WHERE id = auth.uid() RETURNING is_admin_gold")
  );
  assert(e.ok && e.rows[0].is_admin_gold === true, show(e));
});

// ── [6] attempts ────────────────────────────────────────────────────────────
console.log("\n[6] Attempts");

await test("[6] a forged 'already submitted at 100%' insert lands unscored and unsubmitted", async () => {
  const r = await h.as(student, () =>
    h.tryq(
      `INSERT INTO public.attempts
         (user_id, section_id, score, total_questions, accuracy_percentage, avg_time_per_question,
          submitted_at, marks_score, marks_max, questions_visited, questions_answered, time_spent_seconds)
       VALUES (auth.uid(), $1, 2, 2, 100, 5, now(), 8, 8, 2, 2, 30)
       RETURNING *`,
      [section.id]
    )
  );
  assert(r.ok, show(r));
  const a = r.rows[0];
  assert(
    a.score === 0 &&
      a.total_questions === 0 &&
      Number(a.accuracy_percentage) === 0 &&
      Number(a.avg_time_per_question) === 0 &&
      a.submitted_at === null &&
      a.marks_score === null &&
      a.marks_max === null &&
      a.questions_visited === null &&
      a.questions_answered === null,
    show(a)
  );
  assert(a.time_spent_seconds === 30, "time_spent_seconds is the browser's to send: " + show(a));
});

let serviceAttempt;
await test("[6] examService's insert keeps everything it sends", async () => {
  const startedAt = "2026-12-06T10:00:00.000Z";
  const r = await h.as(student, () =>
    h.tryq(
      `INSERT INTO public.attempts (user_id, section_id, started_at, time_spent_seconds)
       VALUES (auth.uid(), $1, $2, 42) RETURNING id, started_at, time_spent_seconds`,
      [section.id, startedAt]
    )
  );
  assert(r.ok, show(r));
  assert(r.rows[0].time_spent_seconds === 42, show(r.rows[0]));
  assert(new Date(r.rows[0].started_at).toISOString() === startedAt, show(r.rows[0]));
  serviceAttempt = r.rows[0].id;
});

await test("[6] submit_exam_attempt still grades it, for the student", async () => {
  const answers = [
    { question_id: q1.id, selected_answer: "A", time_spent_seconds: 10 },
    { question_id: q2.id, selected_answer: "C", time_spent_seconds: 12 },
  ];
  const r = await h.as(student, () =>
    h.tryq("SELECT public.submit_exam_attempt($1, $2::jsonb, 42) AS res", [serviceAttempt, show(answers)])
  );
  assert(r.ok && r.rows[0].res.score === 1, show(r));
  const [a] = await q("SELECT score, total_questions, submitted_at, accuracy_percentage FROM public.attempts WHERE id = $1", [
    serviceAttempt,
  ]);
  assert(a.score === 1 && a.total_questions === 2 && a.submitted_at !== null && Number(a.accuracy_percentage) === 50, show(a));
});

await test("[6] the ExamSimulator fallback insert keeps its language and staggered created_at", async () => {
  const stamp = "2026-12-06T10:00:01.000Z";
  const r = await h.as(student, () =>
    h.tryq(
      `INSERT INTO public.attempts (user_id, section_id, started_at, language, created_at)
       VALUES (auth.uid(), $1, now(), 'hi', $2) RETURNING language, created_at`,
      [section.id, stamp]
    )
  );
  assert(r.ok && r.rows[0].language === "hi", show(r));
  assert(new Date(r.rows[0].created_at).toISOString() === stamp, show(r.rows[0]));
});

await test("[6] start_exam_clock's own insert keeps its deadline (it runs as the student)", async () => {
  // The INSERT start_exam_clock makes, column for column (20260841000000).
  const r = await h.as(student, () =>
    h.tryq(
      `INSERT INTO public.attempts (user_id, section_id, started_at, language, created_at, clock_deadline_at)
       VALUES (auth.uid(), $1, now(), 'en', now(), now() + interval '10 minutes')
       RETURNING clock_deadline_at, submitted_at`,
      [section.id]
    )
  );
  assert(r.ok && r.rows[0].clock_deadline_at !== null && r.rows[0].submitted_at === null, show(r));
  await q("DELETE FROM public.attempts WHERE user_id = $1 AND clock_deadline_at IS NOT NULL", [student.uid]);
});

await test("[6] start_exam_clock itself ends exactly as it did before the file", async () => {
  const after = await h.as(student, () => h.tryq(clockCall, [section.id]));
  assert(outcome(after) === outcome(clockBefore), `before: ${outcome(clockBefore)}\n       after:  ${outcome(after)}`);
  if (after.ok) {
    const res = after.rows[0].res;
    assert(Array.isArray(res?.attempts) && res.attempts.length === 1, show(res));
    const [a] = await q("SELECT clock_deadline_at, submitted_at FROM public.attempts WHERE id = $1", [res.attempts[0].id]);
    assert(a.clock_deadline_at !== null && a.submitted_at === null, show(a));
  } else {
    console.log(`     ⚠  pre-existing, not this file's: start_exam_clock fails (${after.msg})`);
  }
});

await test("[6] the answered / visited counts are refused from the browser", async () => {
  for (const col of ["questions_answered", "questions_visited"]) {
    const r = await h.as(student, () => h.tryq(`UPDATE public.attempts SET ${col} = 99 WHERE id = $1`, [serviceAttempt]));
    assert(!r.ok && /ATTEMPTS_COLUMN_LOCKED/.test(r.msg), `${col}: ${show(r)}`);
  }
});

await test("[6] an attempt update that changes nothing still goes through", async () => {
  const r = await h.as(student, () =>
    h.tryq("UPDATE public.attempts SET language = language WHERE id = $1 RETURNING id", [serviceAttempt])
  );
  assert(r.ok && r.rows.length === 1, show(r));
});

await test("[6] the server still writes the counts", async () => {
  const r = await h.tryq(
    "UPDATE public.attempts SET questions_visited = 2, questions_answered = 2 WHERE id = $1 RETURNING questions_visited",
    [serviceAttempt]
  );
  assert(r.ok && r.rows[0].questions_visited === 2, show(r));
});

// ── [7] search_path on the admin functions ──────────────────────────────────
console.log("\n[7] Admin functions");

await test("[7] all eight carry a search_path of their own", async () => {
  for (const sig of ADMIN_FUNCTIONS) {
    const [p] = await q("SELECT proconfig FROM pg_proc WHERE oid = to_regprocedure($1)", [sig]);
    assert(p, `${sig} not found`);
    assert((p.proconfig ?? []).some((c) => c.startsWith("search_path=")), `${sig}: ${show(p.proconfig)}`);
  }
});

await test("[7] and still answer the admin", async () => {
  const all = await h.as(admin, () => h.tryq("SELECT * FROM public.admin_get_all_exams()"));
  assert(all.ok && all.rows.some((e) => e.id === exam.id), show(all).slice(0, 300));
  const stats = await h.as(admin, () => h.tryq("SELECT public.get_admin_stats() AS s"));
  assert(stats.ok && stats.rows[0].s, show(stats));
  const analytics = await h.as(admin, () => h.tryq("SELECT public.admin_get_analytics() AS a"));
  assert(analytics.ok, show(analytics));
  const preview = await h.as(admin, () => h.tryq("SELECT public.admin_get_exam_preview($1) AS p", [exam.id]));
  assert(preview.ok, show(preview));
});

await test("[7] and still refuse everyone else: a student, the retired admin address, and a visitor with no account", async () => {
  for (const [label, who] of [["student", student], ["the retired address", retired], ["anon", "anon"]]) {
    for (const sig of ADMIN_FUNCTIONS) {
      const r = await h.as(who, () => h.tryq(callOf(sig, exam.id)));
      assert(!r.ok, `${label} ran ${sig}: ${show(r).slice(0, 200)}`);
    }
  }
});

// ── [8] a PDF import's queries, run as the caller ───────────────────────────
// First written for parse-pdf (removed 2026-12-09); the row rules they pin are
// the ones every import into a creator's section depends on.
console.log("\n[8] a PDF import's queries, run as the caller");

const rival = await h.mkUser("rival@example.in", { meta: { user_type: "creator" } });
const pdfPath = `${exam.id}/1733472000000-paper.pdf`;
await q("INSERT INTO storage.buckets (id, name, public) VALUES ('exam-pdfs', 'exam-pdfs', false) ON CONFLICT (id) DO NOTHING");
await q("INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('exam-pdfs', $1, $2)", [pdfPath, creator.uid]);

const markInProgress = (who) =>
  h.as(who, () =>
    h.tryq(
      "UPDATE public.sections SET parsing_status = 'in-progress', parsing_started_at = now() WHERE id = $1 RETURNING id",
      [section.id]
    )
  );
const insertParsed = (who) =>
  h.as(who, () =>
    h.tryq(
      `INSERT INTO public.parsed_questions
         (section_id, q_no, section_label, text, options, answer_type, answer_hint, confidence, requires_review)
       VALUES ($1, 90, NULL, 'Parsed', '["A) 1", "B) 2"]'::jsonb, 'single', NULL, 0.95, false) RETURNING id`,
      [section.id]
    )
  );
const seePdf = (who) =>
  h.as(who, () =>
    h.tryq("SELECT name FROM storage.objects WHERE bucket_id = 'exam-pdfs' AND name = $1", [pdfPath])
  );

await test("[8] the exam's creator: claims the section, reads the PDF, saves the questions", async () => {
  const claim = await markInProgress(creator);
  assert(claim.ok && claim.rows.length === 1, show(claim));
  const pdf = await seePdf(creator);
  assert(pdf.ok && pdf.rows.length === 1, show(pdf));
  const saved = await insertParsed(creator);
  assert(saved.ok && saved.rows.length === 1, show(saved));
  const done = await h.as(creator, () =>
    h.tryq(
      `UPDATE public.sections SET parsing_status = 'completed', parsing_completed_at = now(),
         total_questions = 1, questions_requiring_review = 0 WHERE id = $1 RETURNING id`,
      [section.id]
    )
  );
  assert(done.ok && done.rows.length === 1, show(done));
});

await test("[8] another creator: no section comes back (the function answers 404 and stops)", async () => {
  const claim = await markInProgress(rival);
  assert(claim.ok && claim.rows.length === 0, show(claim));
});

await test("[8] another creator can neither read the PDF nor write questions into the exam", async () => {
  const pdf = await seePdf(rival);
  assert(pdf.ok && pdf.rows.length === 0, show(pdf));
  const saved = await insertParsed(rival);
  assert(!saved.ok && saved.code === "42501", show(saved));
});

// ── [9] fallback-verify's gate ──────────────────────────────────────────────
console.log("\n[9] fallback_verify_gate");

const [waiting] = await q(
  "INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('waiting@example.in', '{}') RETURNING id"
);
const gate = (who, email, ip) =>
  h.as(who, () => h.tryq("SELECT public.fallback_verify_gate($1, $2) AS g", [email, ip]));

await test("[9] no browser role can ask it", async () => {
  for (const who of ["anon", student]) {
    const r = await gate(who, "waiting@example.in", "198.51.100.1");
    assert(!r.ok && r.code === "42501", show(r));
  }
});

await test("[9] an account waiting for verification gets the e-mail, whatever the address's case", async () => {
  const r = await gate("service", "Waiting@Example.in", "198.51.100.2");
  assert(r.ok && r.rows[0].g === "ok", show(r));
  assert(waiting.id, "fixture");
});

await test("[9] a verified account or no account at all: nothing is sent (the reply is the same)", async () => {
  const verified = await gate("service", "student@example.in", "198.51.100.3");
  assert(verified.ok && verified.rows[0].g === "no_account", show(verified));
  const nobody = await gate("service", "nobody@example.in", "198.51.100.3");
  assert(nobody.ok && nobody.rows[0].g === "no_account", show(nobody));
});

await test("[9] the fourth request for one address inside the window is held back", async () => {
  const results = [];
  for (let i = 0; i < 4; i++) results.push((await gate("service", "burst@example.in", `203.0.113.${i + 1}`)).rows?.[0]?.g);
  assert(show(results) === show(["no_account", "no_account", "no_account", "throttled"]), show(results));
});

await test("[9] the eleventh request from one IP inside the window is held back", async () => {
  const results = [];
  for (let i = 0; i < 11; i++) results.push((await gate("service", `spray${i}@example.in`, "192.0.2.77")).rows?.[0]?.g);
  assert(results.slice(0, 10).every((g) => g === "no_account") && results[10] === "throttled", show(results));
});

const throttleRows = () => q("SELECT key, attempts FROM public.fallback_verify_throttle ORDER BY key");

await test("[9] a request over a limit leaves nothing behind: forty more addresses from that IP add no rows", async () => {
  const before = show(await throttleRows());
  for (let i = 11; i < 51; i++) {
    const r = await gate("service", `spray${i}@example.in`, "192.0.2.77");
    assert(r.ok && r.rows[0].g === "throttled", show([i, r]));
  }
  const after = show(await throttleRows());
  assert(after === before, `the table changed:\n     before ${before}\n     after  ${after}`);
});

await test("[9] input that is not an address is answered like one with no account, and writes nothing", async () => {
  const before = show(await throttleRows());
  for (const junk of ["", "no-at-sign", "a@", "x".repeat(300) + "@example.in"]) {
    const r = await gate("service", junk, "198.51.100.9");
    assert(r.ok && r.rows[0].g === "no_account", show([junk.slice(0, 24), r]));
  }
  assert(show(await throttleRows()) === before, "rows were written for input that is not an address");
});

await test("[9] the site-wide cap holds with no IP at all: request 61 in a window is held back, for everyone", async () => {
  const [row] = await q("SELECT attempts FROM public.fallback_verify_throttle WHERE key = 'global'");
  const used = row?.attempts ?? 0;
  assert(used > 0 && used < 60, `fixture: ${used} requests already counted`);
  for (let i = used; i < 60; i++) {
    const r = await gate("service", `wide${i}@example.in`, null);
    assert(r.ok && r.rows[0].g === "no_account", show([i, r]));
  }
  const before = show(await throttleRows());
  const extra = await gate("service", "one.more@example.in", null);
  assert(extra.ok && extra.rows[0].g === "throttled", show(extra));
  const real = await gate("service", "waiting@example.in", "198.51.100.50");
  assert(real.ok && real.rows[0].g === "throttled", "while the cap is full a real address waits too: " + show(real));
  assert(show(await throttleRows()) === before, "a held-back request wrote rows");
});

await test("[9] a window that has passed starts again: the address's count goes back to one", async () => {
  await q("UPDATE public.fallback_verify_throttle SET attempts = 0 WHERE key = 'global'");
  const [held] = await q("SELECT attempts FROM public.fallback_verify_throttle WHERE key = 'em:burst@example.in'");
  assert(held?.attempts === 3, "fixture: burst@ should be at its cap " + show(held));
  const still = await gate("service", "burst@example.in", "203.0.113.200");
  assert(still.ok && still.rows[0].g === "throttled", "inside the window it is still held: " + show(still));
  await q(
    "UPDATE public.fallback_verify_throttle SET window_start = now() - interval '16 minutes' WHERE key = 'em:burst@example.in'"
  );
  const again = await gate("service", "burst@example.in", "203.0.113.201");
  assert(again.ok && again.rows[0].g === "no_account", show(again));
  const [row] = await q(
    "SELECT attempts, window_start > now() - interval '1 minute' AS fresh FROM public.fallback_verify_throttle WHERE key = 'em:burst@example.in'"
  );
  assert(row.attempts === 1 && row.fresh, show(row));
});

await test("[9] expired rows are swept (after the counters), and live ones stay", async () => {
  await q(
    `INSERT INTO public.fallback_verify_throttle (key, window_start, attempts)
     SELECT 'em:old' || g || '@example.in', now() - interval '1 hour', 1 FROM generate_series(1, 30) AS g`
  );
  const oldLeft = async () =>
    (await q("SELECT count(*)::int AS n FROM public.fallback_verify_throttle WHERE key LIKE 'em:old%'"))[0].n;
  let calls = 0;
  // The sweep runs on 1 call in 20; 400 calls all missing it is a 1-in-10^9 event.
  while ((await oldLeft()) > 0 && calls < 400) {
    await q("UPDATE public.fallback_verify_throttle SET attempts = 0 WHERE key = 'global'");
    const r = await gate("service", `sweep${calls}@example.in`, null);
    assert(r.ok && r.rows[0].g === "no_account", show([calls, r]));
    calls++;
  }
  assert((await oldLeft()) === 0, `expired rows were never swept in ${calls} calls`);
  const live = await q(
    "SELECT key FROM public.fallback_verify_throttle WHERE key IN ('global', 'em:burst@example.in', 'ip:192.0.2.77')"
  );
  assert(live.length === 3, "a row still inside its window was swept: " + show(live));
});

await test("[9] it shares no rows with check_account_exists: neither counts nor sweeps the other's", async () => {
  const theirsBefore = show(await q("SELECT key, attempts FROM public.auth_existence_check_throttle ORDER BY key"));
  await q("UPDATE public.fallback_verify_throttle SET attempts = 0 WHERE key = 'global'");
  const g = await gate("service", "shared@example.in", null);
  assert(g.ok && g.rows[0].g === "no_account", show(g));
  assert(
    show(await q("SELECT key, attempts FROM public.auth_existence_check_throttle ORDER BY key")) === theirsBefore,
    "the gate wrote to check_account_exists's table"
  );
  const ours = show(await throttleRows());
  const asked = await h.as("anon", () => h.tryq("SELECT public.check_account_exists($1) AS e", ["student@example.in"]));
  assert(asked.ok && asked.rows[0].e === true, show(asked));
  const theirs = await q("SELECT key FROM public.auth_existence_check_throttle ORDER BY key");
  assert(theirs.some((r) => r.key === "em:student@example.in"), "fixture: check_account_exists counted " + show(theirs));
  assert(show(await throttleRows()) === ours, "check_account_exists wrote to the gate's table");
});

// ── [12] signed-out visitors and the checks a missing identity slipped past ─
console.log("\n[12] Admin functions and live host controls: signed-in callers only");

await test("[12] a visitor with no account runs none of them (permission denied, nothing changes)", async () => {
  const flagsBefore = show(await q(`SELECT ${FLAG_LIST} FROM public.profiles WHERE id = $1`, [victim.uid]));
  const stageBefore = show(await stageState());
  for (const sig of SIGNED_IN_ONLY_ADMIN) {
    const r = await h.as("anon", () => h.tryq(callOf(sig, sig.includes("exam") ? exam.id : victim.uid)));
    assert(!r.ok && r.code === "42501", `${sig}: ${show(r).slice(0, 200)}`);
  }
  for (const sig of LIVE_HOST_CONTROLS) {
    const r = await h.as("anon", () => h.tryq(callOf(sig, stage.id)));
    assert(!r.ok && r.code === "42501", `${sig}: ${show(r).slice(0, 200)}`);
  }
  assert(show(await q(`SELECT ${FLAG_LIST} FROM public.profiles WHERE id = $1`, [victim.uid])) === flagsBefore, "a flag moved");
  assert(show(await stageState()) === stageBefore, "the live exam moved");
});

await test("[12] a signed-in user who is not the host gets the same refusal as before", async () => {
  const expected = {
    unlock_next_live_question: /not the exam creator/,
    add_live_question_time: /ADDTIME_NOT_CREATOR/,
    end_live_question_time: /ENDTIME_NOT_CREATOR/,
    undo_last_live_unlock: /UNDO_NOT_CREATOR/,
  };
  for (const sig of LIVE_HOST_CONTROLS) {
    const name = /public\.(\w+)/.exec(sig)[1];
    const r = await h.as(student, () => h.tryq(callOf(sig, stage.id)));
    assert(!r.ok && r.code === "P0001" && expected[name].test(r.msg), `${sig}: ${show(r)}`);
  }
});

await test("[12] the host still unlocks, adds time, ends the time and undoes, on their own live exam", async () => {
  const run = (i) => h.as(creator, () => h.tryq(callOf(LIVE_HOST_CONTROLS[i], stage.id)));
  const unlock = await run(0);
  assert(unlock.ok && (await stageState()).idx === 0, show(unlock));
  const more = await run(1);
  assert(more.ok && (await stageState()).extra === 60, show(more));
  const end = await run(2);
  assert(end.ok, show(end));
  const undo = await run(3);
  assert(undo.ok && (await stageState()).idx === -1, show(undo));
});

await test("[12] the admin still runs the ones not already exercised above", async () => {
  const attempts = await h.as(admin, () => h.tryq("SELECT * FROM public.admin_get_user_attempts($1)", [student.uid]));
  assert(attempts.ok, show(attempts));
  // The ceiling it already has (or this year), so nothing later sees a change.
  const [cur] = await q("SELECT value FROM public.app_settings WHERE key = 'paper_year_max'");
  const ceiling = Math.max(Number(cur?.value) || 0, new Date().getUTCFullYear());
  const year = await h.as(admin, () => h.tryq("SELECT public.admin_set_paper_year_max($1) AS y", [ceiling]));
  assert(year.ok && year.rows[0].y === ceiling, show(year));
  const status = await h.as(admin, () => h.tryq("SELECT public.admin_update_exam_status($1, true)", [exam.id]));
  assert(status.ok, show(status));
  const unpublish = await h.as(admin, () => h.tryq("SELECT public.admin_unpublish_exam($1)", [exam.id]));
  assert(unpublish.ok, show(unpublish));
  const [e] = await q("SELECT is_published FROM public.exams WHERE id = $1", [exam.id]);
  assert(e.is_published === false, "admin_unpublish_exam did not unpublish: " + show(e));
  await q("UPDATE public.exams SET is_published = true WHERE id = $1", [exam.id]);
});

await test("[12] signed-in users and the service role keep EXECUTE on every one", async () => {
  for (const sig of [...SIGNED_IN_ONLY_ADMIN, ...LIVE_HOST_CONTROLS]) {
    const [row] = await q(
      `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
              has_function_privilege('service_role', $1, 'EXECUTE') AS svc`,
      [sig]
    );
    assert(row.auth && row.svc, `${sig}: ${show(row)}`);
  }
});

// ── [13] the retired admin address ──────────────────────────────────────────
console.log("\n[13] The retired admin address");

await test("[13] no function lets the retired admin address in any more", async () => {
  const left = await q(NAMING_SQL, [RETIRED_EMAIL]);
  assert(left.length === 0, show(left.map((f) => `${f.proname}(${f.types})`)));
});

await test("[13] each function that named it differs in that address only: same owner, SECURITY DEFINER, settings and grants", async () => {
  for (const before of namedBefore) {
    const sig = `public.${before.proname}(${before.types})`;
    const [after] = await q(NAMING_SQL.replace("p.prosrc ILIKE '%' || $1 || '%'", "p.oid = to_regprocedure($1)"), [sig]);
    assert(after, `${sig} is gone`);
    assert(after.prosrc === retireAddress(before.prosrc), `${sig}: the body changed beyond the address`);
    assert(after.prosrc.includes(`'${ADMIN_EMAIL}'`), `${sig} does not let the admin who stays in`);
    assert(after.owner === before.owner && after.prosecdef === before.prosecdef, `${sig}: ${show([before.owner, after.owner, before.prosecdef, after.prosecdef])}`);
    // Part 6 may have added a search_path; nothing that was there goes.
    const was = before.proconfig ?? [];
    const now = after.proconfig ?? [];
    assert(was.every((c) => now.includes(c)) && (ADMIN_FUNCTIONS.includes(sig) || now.length === was.length), `${sig}: ${show({ was, now })}`);
    // Signed-in users and the service role keep exactly what they had; part 8
    // took the visitor's from every SECURITY DEFINER one, and part 9 gave none back.
    const anonExpected = after.prosecdef ? false : before.anon_x;
    assert(
      after.auth_x === before.auth_x && after.svc_x === before.svc_x && after.anon_x === anonExpected,
      `${sig}: ${show({ before: [before.anon_x, before.auth_x, before.svc_x], after: [after.anon_x, after.auth_x, after.svc_x] })}`
    );
  }
});

let retiredRefusals = {};
await test("[13] the retired address is refused by every one of them", async () => {
  retiredRefusals = await sweep(retired, RETIRED_SIGS, NOBODY, INTERNAL_SIGS);
  for (const sig of RETIRED_SIGS) {
    const r = retiredRefusals[sig];
    assert(!r.ok && r.code === "P0001" && /Access Denied/i.test(r.msg), `${sig}: ${show(r)}`);
  }
});

await test("[13] the admin who stays gets past every one's check, the two that let in only the retired address included", async () => {
  const runs = await sweep(admin, RETIRED_SIGS, NOBODY, INTERNAL_SIGS);
  for (const sig of RETIRED_SIGS) {
    const r = runs[sig];
    assert(r.ok || r.msg !== retiredRefusals[sig]?.msg, `${sig}: refused like the retired address: ${show(r)}`);
  }
  assert(runs["public.get_admin_stats()"].ok && runs["public.admin_unpublish_exam(uuid)"].ok, show([runs["public.get_admin_stats()"], runs["public.admin_unpublish_exam(uuid)"]]));
});

// ── [10] the rest of the chain ──────────────────────────────────────────────
console.log("\n[10] Migrations after the hardening file");

await test("[10] every later migration applies on top of it", async () => {
  for (const file of h.later(HARDENING)) await h.applyFile(file);
});

await test("[10] and the closures still hold", async () => {
  const writable = await q(
    `SELECT c.relname, r.role, p.priv
       FROM pg_class c
       CROSS JOIN unnest(ARRAY['anon', 'authenticated']) AS r(role)
       CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE']) AS p(priv)
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v', 'm')
        AND has_table_privilege(r.role, c.oid, p.priv)`
  );
  assert(writable.length === 0, "a view is writable again: " + show(writable));
  for (const sig of [...HELPERS.map(([, s]) => s), "public.fallback_verify_gate(text, text)"]) {
    const [row] = await q(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS auth`,
      [sig]
    );
    assert(!row.anon && !row.auth, `${sig} is callable again: ${show(row)}`);
  }
  for (const sig of [...SIGNED_IN_ONLY_ADMIN, ...LIVE_HOST_CONTROLS]) {
    const [row] = await q(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS auth`,
      [sig]
    );
    assert(!row.anon && row.auth, `${sig}: ${show(row)}`);
  }
  const triggers = (
    await q(
      `SELECT tgname FROM pg_trigger
        WHERE tgrelid IN ('public.profiles'::regclass, 'public.attempts'::regclass) AND NOT tgisinternal`
    )
  ).map((t) => t.tgname);
  for (const t of [
    "profiles_browser_own_row_only",
    "profiles_guard_privileged_columns",
    "attempts_unscored_on_insert",
    "attempts_lock_question_counts",
  ]) {
    assert(triggers.includes(t), `${t} is gone: ${show(triggers)}`);
  }
  const retiredBack = await q(NAMING_SQL, [RETIRED_EMAIL]);
  assert(retiredBack.length === 0, "a later migration lets the retired admin address back in: " + show(retiredBack.map((f) => f.proname)));
});

// ── [11] re-pasting an older file after this one ────────────────────────────
console.log("\n[11] Re-pasting an older migration after this one");

await test("[11] re-pasting 20260818 brings back the default write grants on public_profiles (the header's warning)", async () => {
  await h.applyFile("20260818000000_public_profiles_view.sql");
  const [row] = await q(
    `SELECT has_table_privilege('anon', 'public.public_profiles', 'UPDATE') AS upd,
            has_table_privilege('anon', 'public.public_profiles', 'DELETE') AS del`
  );
  assert(row.upd && row.del, "fixture: the re-paste should restore the grants " + show(row));
});

await test("[11] ...and still nobody can reach another user's profile through it", async () => {
  const before = await q("SELECT username, full_name FROM public.profiles WHERE id = $1", [victim.uid]);
  const tries = [
    ["anon", "UPDATE public.public_profiles SET username = 'pwned_anon' WHERE id = $1"],
    ["anon", "DELETE FROM public.public_profiles WHERE id = $1"],
    [student, "UPDATE public.public_profiles SET username = 'pwned_student' WHERE id = $1"],
    [student, "DELETE FROM public.public_profiles WHERE id = $1"],
  ];
  for (const [who, sql] of tries) {
    const r = await h.as(who, () => h.tryq(sql, [victim.uid]));
    assert(!r.ok && r.code === "42501" && /PROFILE_NOT_YOURS/.test(r.msg), show([sql, r]));
  }
  const everyone = await h.as("anon", () => h.tryq("DELETE FROM public.public_profiles"));
  assert(!everyone.ok && everyone.code === "42501", "a visitor emptied public_profiles: " + show(everyone));
  const after = await q("SELECT username, full_name FROM public.profiles WHERE id = $1", [victim.uid]);
  assert(after.length === 1 && show(after) === show(before), show({ before, after }));
});

await test("[11] a user's own edit still goes through, and touch_last_active still stamps the caller", async () => {
  const own = await h.as(student, () =>
    h.tryq("UPDATE public.public_profiles SET username = 'student_renamed' WHERE id = auth.uid() RETURNING username")
  );
  assert(own.ok && own.rows.length === 1 && own.rows[0].username === "student_renamed", show(own));
  await q("UPDATE public.profiles SET last_active_at = NULL WHERE id = $1", [student.uid]);
  const touch = await h.as(student, () => h.tryq("SELECT public.touch_last_active()"));
  assert(touch.ok, show(touch));
  const [p] = await q("SELECT last_active_at FROM public.profiles WHERE id = $1", [student.uid]);
  assert(p.last_active_at !== null, "touch_last_active no longer stamps the caller: " + show(p));
});

await test("[11] pasting this file again closes the view, puts back the search_paths 20261130 drops and shuts out the retired address it lets back in", async () => {
  await h.applyFile("20261130000000_admin_exams_category.sql");
  const sp = async () =>
    (await q("SELECT proconfig FROM pg_proc WHERE oid = 'public.admin_get_all_exams()'::regprocedure"))[0].proconfig;
  const anonRuns = async () =>
    (await q("SELECT has_function_privilege('anon', 'public.admin_get_all_exams()', 'EXECUTE') AS x"))[0].x;
  const retiredIn = async () => (await q(NAMING_SQL, [RETIRED_EMAIL])).map((f) => f.proname);
  assert(!(await sp())?.some((c) => c.startsWith("search_path=")), "fixture: re-pasting 20261130 should drop it");
  assert(await anonRuns(), "fixture: 20261130 re-creates admin_get_all_exams with the default EXECUTE for visitors");
  assert((await retiredIn()).length === 3, "fixture: 20261130 lets the retired address back into its three functions: " + show(await retiredIn()));
  await h.applyFile(HARDENING);
  const [row] = await q("SELECT has_table_privilege('anon', 'public.public_profiles', 'UPDATE') AS upd");
  assert(!row.upd, "public_profiles is still writable after pasting this file again");
  assert((await sp())?.some((c) => c.startsWith("search_path=")), "search_path not restored: " + show(await sp()));
  assert(!(await anonRuns()), "a visitor can still run admin_get_all_exams after pasting this file again");
  assert((await retiredIn()).length === 0, "the retired address is still let in after pasting this file again: " + show(await retiredIn()));
  const all = await h.as(admin, () => h.tryq("SELECT * FROM public.admin_get_all_exams()"));
  assert(all.ok, "the admin lost admin_get_all_exams: " + show(all).slice(0, 200));
  const shut = await h.as(retired, () => h.tryq("SELECT * FROM public.admin_get_all_exams()"));
  assert(!shut.ok && /Access Denied/i.test(shut.msg), "the retired address runs admin_get_all_exams again: " + show(shut).slice(0, 200));
});

await h.close();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
