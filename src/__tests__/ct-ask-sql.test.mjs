/**
 * CREATE CUSTOM TEST WITH AI ("ask") — THE SQL FILE, AGAINST THE REAL DATABASE
 *
 * Run with: node src/__tests__/ct-ask-sql.test.mjs
 *
 * supabase/migrations/20261210000000_custom_tests_ask.sql adds the "ask" part
 * of the custom_tests settings row, four tables (ct_ask_usage, ct_ask_tally,
 * ct_ask_state, ct_ask_testers) and seven functions (docs/custom-tests-ask.md
 * section 6). This suite applies the file itself, from its text, to a seeded
 * custom-tests world (helpers/customTestsWorld.mjs) and drives every function
 * as the role that would call it.
 *
 * WHAT IT PINS
 *   [0] parity with src/lib/customTests/ask/types.ts: the three tally key
 *       lists (function 70, derived 7, phone 35), the limit ranges and
 *       defaults, the modes, the refusal codes, the sizes (12 keys, 10 notes,
 *       32 keys, 7 days, speed bounds); the names (never custom_test…); every
 *       REVOKE naming anon and authenticated; the counters raised in ONE
 *       statement each (no read-then-write race); every day from
 *       custom_test__day(); the header's paste order
 *   [1] the file: the "ask" part added only when absent, its self-check, safe
 *       to paste twice, refusing to paste before 20261204000000 with a
 *       sentence naming it, either order with the had_before file, the first
 *       file pasted again afterwards
 *   [2] who may call: anon none of the seven, ct_ask__finish service_role
 *       only, the catalog's grants, RLS and policies, own usage rows only
 *   [3] ct_ask_status: the three modes and the tester list, a creator and
 *       custom tests off, left / stop with limits of 0 and both reached,
 *       hand-edited settings read as defaults, writes nothing
 *   [4] ct_ask_begin: the order of its checks, both counters or neither, a
 *       refusal writes nothing at all, limits of 0, exactly N pass, the site
 *       counter across students, the Indian day and a new day, week-old rows
 *       deleted on a passing call only
 *   [5] ct_ask_note: 12 keys a call, 10 calls a day, phone keys only,
 *       repeats, its three refusals, a call with no valid key still counts
 *   [6] ct_ask__finish: never raises calls, drops the derived keys, p_day
 *       null = today, unknown keys dropped, 32 keys at most, a row made the
 *       first time a key is counted, tokens, the speed buckets at their
 *       bounds, the state row, every function key counted
 *   [7] gone accounts: 28000 from status, begin and note; an account with
 *       usage rows deleted takes its rows and breaks nothing
 *   [8] admin: refused like admin_custom_test_settings_set; the setter's
 *       ranges, only the "ask" part changed (and the old setter keeping it);
 *       testers by e-mail; admin_ct_ask_stats VOLATILE, its sweep, exactly
 *       the keys of AskAdminStats and the right numbers
 *   [R] (review, a hostile second pass) the tally rows written in key order
 *       by ct_ask__finish and ct_ask_note (a trigger logs the order; grouping
 *       alone hands rows over in hash order, so two calls at once could
 *       deadlock); a browser console cannot add itself as a tester, write a
 *       tally key, insert, delete or truncate counters, or move the ask part;
 *       forged and half tokens (no sub, a sub of nobody, no claims) → 28000;
 *       a token claiming the service role, the admin and anon cannot run
 *       ct_ask__finish; ct_ask_note from a script (5,000 entries, odd
 *       spellings, NULLs, other lists' keys, 120 a student a day at most); a
 *       tester turned creator; the admin setter writing only its three keys;
 *       a re-paste shutting grants opened by hand
 *   [9] the whole migration chain: this file applies after every file before
 *       it, and the hardening file pasted again after it undoes nothing
 *
 * CT_MUTATE (for proving the checks bite): a JSON list of
 * {"find": "...", "replace": "..."} rewrites applied to the SQL file's text
 * before it is applied (every occurrence; each "find" must be there). The
 * full-chain part [9] reads the file from disk and is not mutated. Mutations
 * run while this suite was written, each turning it red:
 *   "WHERE u.calls < v_per_student"     → "WHERE u.calls <= v_per_student"
 *   "RAISE EXCEPTION 'ct_ask_begin: the site limit is reached' USING ERRCODE = 'CTA01';"
 *                                        → "RETURN public.custom_test__no('site_limit');"
 *   "x.i <= 12"   → "x.i <= 13"           "u.notes < 10" → "u.notes < 11"
 *   "x.i <= 32"   → "x.i <= 33"           "WHEN p_ms < 2500" → "WHEN p_ms <= 2500"
 *   "AND NOT (x.k = ANY (v_derived_keys))" → ""
 *   "u.day < v_day - 7" → "u.day < v_day - 8"
 *   "'phone:held_back', " → ""           "RETURN public.custom_test__no('test_limit');" → "NULL;"
 *   "PERFORM public.exam_groups_admin_gate();" → ""
 *   "('per_student', 0, 100)" → "('per_student', 0, 101)"
 *   "AND NOT (value ? 'ask')" → ""
 *   "GROUP BY x.k\n  ORDER BY x.k\n" → "GROUP BY x.k\n"   (review: the lock order)
 *   "GROUP BY r.k\n  ORDER BY r.k\n" → "GROUP BY r.k\n"   (review: the lock order)
 *
 * PGlite and esbuild are optional (not in package.json). Without either this
 * prints one SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { createRequire } from "module";
import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { createHarness, readMigration } from "./helpers/pgliteHarness.mjs";
import { createWorld, CUSTOM_TESTS_FOLLOW_UPS, CUSTOM_TESTS_MIGRATION, CUSTOM_TESTS_PREDECESSORS } from "./helpers/customTestsWorld.mjs";
import { buildFullChain } from "./helpers/fullChainDb.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));

const ASK_FILE = "20261210000000_custom_tests_ask.sql";
const HAD_FILE = "20261209000000_custom_tests_had_before.sql";
const HARDENING = "20261206000000_security_hardening.sql";
const SEVEN = [
  "ct_ask_status",
  "ct_ask_begin",
  "ct_ask_note",
  "ct_ask__finish",
  "admin_ct_ask_settings_set",
  "admin_ct_ask_stats",
  "admin_ct_ask_tester_set",
];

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
const show = (v) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? Number(x) : x));
/** Key order is not meaning: jsonb stores an object's keys in its own order. List order is. */
const canon = (v) => {
  if (typeof v === "bigint") return Number(v);
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
};
const eq = (a, b, m) => {
  if (show(canon(a)) !== show(canon(b))) throw new Error(`${m || "mismatch"}: expected ${show(b)}, got ${show(a)}`);
};
const sortedKeys = (o) => Object.keys(o ?? {}).sort();

// ─── The file, as text (mutated when CT_MUTATE says so) ─────────────────────
let ASK_SQL = readMigration(ASK_FILE);
const MUTATIONS = process.env.CT_MUTATE ? JSON.parse(process.env.CT_MUTATE) : [];
for (const m of MUTATIONS) {
  if (!ASK_SQL.includes(m.find)) {
    console.log(`CT_MUTATE: "${m.find}" is not in ${ASK_FILE}`);
    process.exit(2);
  }
  ASK_SQL = ASK_SQL.split(m.find).join(m.replace);
}
if (MUTATIONS.length) console.log(`\n  (CT_MUTATE: ${MUTATIONS.length} rewrite(s) applied to ${ASK_FILE})`);

// ─── types.ts, bundled ──────────────────────────────────────────────────────
let build;
try {
  ({ build } = require("esbuild"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild)\n`);
  process.exit(0);
}
const TYPES_PATH = resolve(ROOT, "src/lib/customTests/ask/types.ts");
const TYPES_SRC = readFileSync(TYPES_PATH, "utf8").replace(/\r\n/g, "\n");
const bundled = await build({
  stdin: { contents: `export * from "@/lib/customTests/ask/types";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  alias: { "@": resolve(ROOT, "src") },
  logLevel: "error",
});
const T = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);

/**
 * The keys of an object type in types.ts, nested object types and arrays of
 * them included: { key: null (a leaf) | {…} | [{…}] }. Enough TypeScript for
 * the plain object literals the SQL shapes are written in.
 */
function typeShape(name) {
  const m = new RegExp(`export type ${name} = \\{`).exec(TYPES_SRC);
  if (!m) throw new Error(`types.ts has no object type ${name}`);
  const src = TYPES_SRC.slice(m.index + m[0].length - 1).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  let i = 0;
  const ws = () => {
    while (/\s/.test(src[i])) i++;
  };
  function object() {
    assert(src[i] === "{", `expected { at ${src.slice(i, i + 20)}`);
    i++;
    const out = {};
    for (;;) {
      ws();
      if (src[i] === "}") {
        i++;
        return out;
      }
      const id = /^[A-Za-z_]\w*/.exec(src.slice(i))[0];
      i += id.length;
      ws();
      if (src[i] === "?") i++;
      ws();
      assert(src[i] === ":", `expected : after ${id}`);
      i++;
      ws();
      let value = null;
      if (src[i] === "{") {
        value = object();
        ws();
        if (src.slice(i, i + 2) === "[]") {
          i += 2;
          value = [value];
        }
      }
      // the rest of the type, to the ; or } at this depth
      let depth = 0;
      while (i < src.length) {
        const c = src[i];
        if ("{([<".includes(c)) depth++;
        else if ("})]>".includes(c)) {
          if (depth === 0) break;
          depth--;
        } else if ((c === ";" || c === ",") && depth === 0) {
          i++;
          break;
        }
        i++;
      }
      out[id] = value;
    }
  }
  return object();
}
/** Throws unless `value` has exactly the keys of `shape`, all the way down. */
function sameKeys(value, shape, path = "") {
  if (shape === null) return;
  if (Array.isArray(shape)) {
    assert(Array.isArray(value), `${path} is not a list: ${show(value)}`);
    value.forEach((v, k) => sameKeys(v, shape[0], `${path}[${k}]`));
    return;
  }
  assert(value && typeof value === "object" && !Array.isArray(value), `${path || "the value"} is not an object: ${show(value)}`);
  eq(sortedKeys(value), sortedKeys(shape), `the keys of ${path || "the value"}`);
  for (const k of Object.keys(shape)) sameKeys(value[k], shape[k], path ? `${path}.${k}` : k);
}

// ─── The world ──────────────────────────────────────────────────────────────
const world = await createWorld({ settings: { max_tests_per_day: 200, max_saved: 500 } });
if (!world) {
  console.log(`\n  ⏭  SKIP — this suite needs PGlite (npm i --no-save @electric-sql/pglite)\n`);
  process.exit(0);
}
const h = world.harness;

/** Apply the (possibly mutated) file to a harness as the SQL editor would; resolves to its NOTICEs. */
async function applyAsk(harness = h) {
  const notices = [];
  await harness.asOwner(() =>
    harness.db.exec(ASK_SQL, {
      onNotice: (n) => {
        if (n?.message) notices.push(n.message);
      },
    })
  );
  return notices;
}

console.log("\nCREATE CUSTOM TEST WITH AI — THE SQL FILE\n");

const firstNotices = await applyAsk();

const A = "studentA";
const B = "studentB";
const call = (user, name, args) => world.call(user, name, args);
const tryCall = (user, name, args) => world.rpc(user, name, args);
const own = (text, params) => world.sql(text, params);
const ownValue = async (text, params) => {
  const rows = await own(text, params);
  return rows[0] === undefined ? undefined : Object.values(rows[0])[0];
};
const setAsk = (patch) => call("admin", "admin_ct_ask_settings_set", { p_settings: patch });
const status = (user) => call(user, "ct_ask_status");
const begin = (user) => call(user, "ct_ask_begin");
const note = (user, keys) => call(user, "ct_ask_note", { p_keys: keys });
const finish = (args) =>
  h.asService(() =>
    h.rpc("ct_ask__finish", { p_day: null, p_keys: [], p_model: null, p_ms: null, p_tokens_in: null, p_tokens_out: null, ...args })
  );
const uid = (user) => world.users[user].id;
const TODAY = await ownValue("select public.custom_test__day()::text");
const dayAgo = (n) => ownValue("select (public.custom_test__day() - $1::int)::text", [n]);
const tally = async (day = TODAY) =>
  Object.fromEntries((await own("select key, n from public.ct_ask_tally where day = $1::date order by key", [day])).map((r) => [r.key, Number(r.n)]));
const usage = async (user, day = TODAY) => {
  const rows = await own("select calls, notes from public.ct_ask_usage where user_id = $1 and day = $2::date", [uid(user), day]);
  return rows[0] ? { calls: rows[0].calls, notes: rows[0].notes } : null;
};
const askPart = () => ownValue("select value -> 'ask' from public.app_settings where key = 'custom_tests'");
const settingsRow = () => ownValue("select value from public.app_settings where key = 'custom_tests'");
/** Everything this file writes, and the two things it reads that a refusal must not touch. */
const snapshot = async () =>
  show(
    (
      await own(`select
        (select coalesce(jsonb_agg(to_jsonb(u) order by u.user_id, u.day), '[]') from public.ct_ask_usage u) as usage,
        (select coalesce(jsonb_agg(to_jsonb(t) order by t.day, t.key), '[]') from public.ct_ask_tally t) as tally,
        (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.ct_ask_state s) as state,
        (select coalesce(jsonb_agg(to_jsonb(x) order by x.user_id), '[]') from public.ct_ask_testers x) as testers,
        (select value from public.app_settings where key = 'custom_tests') as settings,
        (select coalesce(jsonb_agg(to_jsonb(q) order by q.user_id, q.day), '[]') from public.custom_test_quota q) as quota`)
    )[0]
  );
async function errorOf(promise) {
  try {
    await promise;
  } catch (e) {
    return { code: e.code ?? null, message: e.error?.message ?? e.message ?? String(e) };
  }
  return null;
}
/** A clean slate: no usage, tallies, state, testers or quota; the ask part as given. */
async function reset(ask = {}) {
  await own("delete from public.ct_ask_usage");
  await own("delete from public.ct_ask_tally");
  await own("delete from public.ct_ask_state");
  await own("delete from public.ct_ask_testers");
  await own("delete from public.custom_test_quota");
  await setAsk({ mode: "on", per_student: 20, per_day: 500, ...ask });
}
let extraUsers = 0;
/** One more account, known to world.call by `key`. */
async function account(key, { type = "student", email } = {}) {
  extraUsers++;
  const mail = email ?? `${key.toLowerCase()}${extraUsers}@example.in`;
  const id = await h.createUser({ email: mail });
  await own("update auth.users set raw_user_meta_data = $2::jsonb where id = $1", [id, JSON.stringify({ user_type: type, full_name: key })]);
  world.users[key] = { id, email: mail, type, name: key };
  return key;
}
/** custom_test__day() fixed at `day` for fn, then put back exactly as it was. */
async function onDay(day, fn) {
  const def = await ownValue("select pg_get_functiondef('public.custom_test__day()'::regprocedure)");
  await own(
    `CREATE OR REPLACE FUNCTION public.custom_test__day() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT '${day}'::date $$`
  );
  try {
    return await fn();
  } finally {
    await h.asOwner(() => h.db.exec(def));
  }
}
const sqlList = (name) => {
  const m = new RegExp(`${name} CONSTANT text\\[\\] := ARRAY\\[([\\s\\S]*?)\\];`).exec(ASK_SQL);
  assert(m, `the SQL file has no ${name} list`);
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
};
const fnBody = (name) => {
  const start = ASK_SQL.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert(start >= 0, `the SQL file does not define ${name}`);
  const open = ASK_SQL.indexOf("AS $$", start);
  return ASK_SQL.slice(start, ASK_SQL.indexOf("\n$$;", open) + 4);
};

// ═════════════════════════════════════════════════════════════════════════════
console.log("[0] parity with types.ts, and what the text must say\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("the function's keys (70), the derived keys (7) and the phone's keys (35) are types.ts's lists, in its order", async () => {
  eq(sqlList("v_function_keys"), [...T.ASK_TALLY_FUNCTION_KEYS], "ASK_TALLY_FUNCTION_KEYS");
  eq(sqlList("v_derived_keys"), [...T.ASK_TALLY_DERIVED_KEYS], "ASK_TALLY_DERIVED_KEYS");
  eq(sqlList("v_phone_keys"), [...T.ASK_TALLY_PHONE_KEYS], "ASK_TALLY_PHONE_KEYS");
  eq([T.ASK_TALLY_FUNCTION_KEYS.length, T.ASK_TALLY_DERIVED_KEYS.length, T.ASK_TALLY_PHONE_KEYS.length], [70, 7, 35], "the contract's counts");
  assert(T.ASK_TALLY_DERIVED_KEYS.every((k) => T.ASK_TALLY_FUNCTION_KEYS.includes(k)), "derived keys are function keys");
  assert(T.ASK_TALLY_PHONE_KEYS.every((k) => k.startsWith("phone:")) && !T.ASK_TALLY_FUNCTION_KEYS.some((k) => k.startsWith("phone:")), "the two lists never share a key");
});

await test("the limit ranges, the defaults and the modes are types.ts's, in every place the file reads them", async () => {
  const [sLo, sHi] = T.ASK_LIMIT_RANGES.per_student;
  const [dLo, dHi] = T.ASK_LIMIT_RANGES.per_day;
  const reads = (key) => [...ASK_SQL.matchAll(new RegExp(`custom_test__int_in\\((?:a|v_out) -> '${key}', (\\d+), (\\d+), (\\d+)\\)`, "g"))].map((m) => m.slice(1).map(Number));
  eq(reads("per_student").length, 4, "per_student read in status, begin, the setter's answer, stats");
  eq(reads("per_day").length, 4, "per_day read in the same four");
  for (const r of reads("per_student")) eq(r, [sLo, sHi, T.ASK_DEFAULT_SETTINGS.per_student], "per_student range and default");
  for (const r of reads("per_day")) eq(r, [dLo, dHi, T.ASK_DEFAULT_SETTINGS.per_day], "per_day range and default");
  const setter = fnBody("admin_ct_ask_settings_set");
  assert(setter.includes(`('per_student', ${sLo}, ${sHi}), ('per_day', ${dLo}, ${dHi})`), "the setter accepts exactly the ranges");
  const modes = [...ASK_SQL.matchAll(/IN \(('[^)]*')\)/g)].map((m) => m[1]).filter((s) => s.includes("testers"));
  assert(modes.length >= 6, `the mode read in every function (${modes.length})`);
  for (const m of modes) eq(m, T.ASK_SWITCHES.map((x) => `'${x}'`).join(", "), "ASK_SWITCHES");
  const added = /'\{"ask": (\{[^}]*\})\}'::jsonb/.exec(ASK_SQL);
  assert(added, "the settings part the file adds");
  eq(JSON.parse(added[1]), T.ASK_DEFAULT_SETTINGS, "ASK_DEFAULT_SETTINGS, mode off");
});

await test("the refusal codes and the sizes are types.ts's", async () => {
  const codes = (name) => [...new Set([...fnBody(name).matchAll(/custom_test__no\('([a-z_]+)'\)/g)].map((m) => m[1]))].sort();
  eq(codes("ct_ask_begin"), [...T.ASK_BEGIN_REFUSALS].sort(), "ASK_BEGIN_REFUSALS");
  eq(codes("ct_ask_note"), [...T.ASK_NOTE_REFUSALS].sort(), "ASK_NOTE_REFUSALS");
  assert(fnBody("ct_ask_note").includes(`x.i <= ${T.ASK_NOTE_KEYS_MAX} `), "ASK_NOTE_KEYS_MAX");
  assert(fnBody("ct_ask_note").includes(`u.notes < ${T.ASK_NOTE_CALLS_MAX};`), "ASK_NOTE_CALLS_MAX");
  assert(fnBody("ct_ask__finish").includes(`x.i <= ${T.ASK_FINISH_KEYS_MAX} `), "ASK_FINISH_KEYS_MAX");
  for (const name of ["ct_ask_begin", "admin_ct_ask_stats"]) {
    assert(fnBody(name).includes(`u.day < v_day - ${T.ASK_USAGE_KEEP_DAYS};`), `${name}: ASK_USAGE_KEEP_DAYS`);
  }
  const bounds = [...fnBody("ct_ask__finish").matchAll(/WHEN p_ms < (\d+) THEN/g)].map((m) => Number(m[1]));
  eq(bounds, [...T.ASK_SPEED_BOUNDS_MS], "ASK_SPEED_BOUNDS_MS");
  assert(T.ASK_STOPS.every((s) => fnBody("ct_ask_status").includes(`'${s}'`)), "ASK_STOPS");
});

await test("the names: the seven functions and nothing called custom_test…", async () => {
  const made = [...ASK_SQL.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map((m) => m[1]);
  eq([...made].sort(), [...SEVEN].sort(), "the functions the file makes");
  assert(!/FUNCTION public\.custom_test/i.test(ASK_SQL.replace(/to_regprocedure\('public\.custom_test__\w+\([^)]*\)'\)/g, "")), "no function named custom_test…");
  const tables = [...ASK_SQL.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map((m) => m[1]);
  eq(tables, ["ct_ask_usage", "ct_ask_tally", "ct_ask_state", "ct_ask_testers"], "the four tables");
});

await test("every REVOKE EXECUTE names anon and authenticated (revokes-name-the-roles), and each function has its grant", async () => {
  const revokes = ASK_SQL.match(/REVOKE EXECUTE ON FUNCTION[\s\S]*?;/g) ?? [];
  eq(revokes.length, 7, "one per function");
  for (const r of revokes) {
    const tail = r.replace(/\s+/g, " ").split("FROM").pop();
    assert(/\bPUBLIC\b/.test(tail) && /\banon\b/.test(tail) && /\bauthenticated\b/.test(tail), `names the roles: ${r.slice(0, 90)}`);
  }
  for (const f of SEVEN) {
    const to = f === "ct_ask__finish" ? "service_role" : "authenticated";
    assert(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${f}\\([^)]*\\) TO ${to};`).test(ASK_SQL), `${f} granted to ${to}`);
  }
  assert(!/TO anon\b|TO PUBLIC\b|, anon;/.test(ASK_SQL.replace(/FROM PUBLIC, anon, authenticated/g, "")), "nothing is granted to anon or PUBLIC");
});

await test("the counters are raised in ONE statement each, then the row count is read (two calls at once cannot both pass)", async () => {
  const b = fnBody("ct_ask_begin").replace(/\s+/g, " ");
  assert(/INSERT INTO public\.ct_ask_usage AS u \(user_id, day, calls\) SELECT v_uid, v_day, 1 WHERE v_per_student > 0 ON CONFLICT \(user_id, day\) DO UPDATE SET calls = u\.calls \+ 1 WHERE u\.calls < v_per_student RETURNING u\.calls INTO v_calls; GET DIAGNOSTICS v_n = ROW_COUNT;/.test(b), "the student's counter");
  assert(/INSERT INTO public\.ct_ask_tally AS t \(day, key, n\) SELECT v_day, 'calls', 1 WHERE v_per_day > 0 ON CONFLICT \(day, key\) DO UPDATE SET n = t\.n \+ 1 WHERE t\.n < v_per_day RETURNING t\.n INTO v_site; GET DIAGNOSTICS v_n = ROW_COUNT;/.test(b), "the site's counter");
  assert(!/FROM public\.ct_ask_usage u WHERE u\.user_id/.test(b) && !/FROM public\.ct_ask_tally t WHERE/.test(b), "begin never reads a counter before raising it");
  const n = fnBody("ct_ask_note").replace(/\s+/g, " ");
  assert(/ON CONFLICT \(user_id, day\) DO UPDATE SET notes = u\.notes \+ 1 WHERE u\.notes < 10; GET DIAGNOSTICS v_n = ROW_COUNT;/.test(n), "the note counter");
  assert(/EXCEPTION WHEN SQLSTATE 'CTA01' THEN RETURN public\.custom_test__no\('site_limit'\);/.test(b), "a site refusal rolls the student's step back");
});

await test("every day comes from custom_test__day(), and ct_ask_status writes nothing", async () => {
  assert(!/current_date|now\(\)\s*::\s*date|localtime/i.test(ASK_SQL), "no other notion of today");
  for (const f of ["ct_ask_status", "ct_ask_begin", "ct_ask_note", "ct_ask__finish", "admin_ct_ask_stats"]) {
    assert(fnBody(f).includes("public.custom_test__day()"), `${f} reads the day from custom_test__day()`);
  }
  const s = fnBody("ct_ask_status");
  assert(/\bSTABLE\b/.test(s) && !/\b(INSERT|UPDATE|DELETE)\b/.test(s.replace(/^--.*$/gm, "")), "status: STABLE, no write");
});

await test("the header names the paste order and says it is safe to paste twice; nothing the hardening file hunts is in it", async () => {
  const header = ASK_SQL.slice(0, ASK_SQL.indexOf("DO $need$"));
  for (const s of ["20261204000000_custom_tests.sql", "20261209000000_custom_tests_had_before.sql", "20261206000000_security_hardening.sql", "Safe to paste twice"]) {
    assert(header.includes(s), `the header says ${s}`);
  }
  assert(header.indexOf("20261204000000") < header.indexOf("THIS FILE") && header.indexOf("THIS FILE") < header.indexOf("20261206000000_security_hardening.sql AGAIN"), "in that order");
  assert(!/abarnwal3008/.test(ASK_SQL) && !/auth\.jwt\(\)\s*->>\s*'email'|auth\.email\(\)/.test(ASK_SQL), "no admin address and no e-mail check of its own (the admin gate does it)");
  assert(/NOTIFY pgrst, 'reload schema';\s*$/.test(ASK_SQL), "ends with the schema reload");
});

await test("AskSettings, AskStatus and AskAdminStats parse from types.ts (the shapes the later checks compare to)", async () => {
  eq(sortedKeys(typeShape("AskSettings")), ["mode", "per_day", "per_student"]);
  eq(sortedKeys(typeShape("AskStatus")), ["left", "mode", "ok", "on_for_me", "stop"]);
  const stats = typeShape("AskAdminStats");
  eq(sortedKeys(stats), ["day", "days", "heaviest", "last7", "ok", "settings", "state", "students", "testers", "tests", "today"]);
  eq(sortedKeys(stats.days[0]), ["calls", "day", "site_limit_reached"]);
  eq(sortedKeys(stats.tests.today), ["ask", "ask_ai"]);
  eq(sortedKeys(stats.state), ["last_fail_at", "last_fail_class", "last_ok_at", "last_ok_model"]);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[1] the file: pasted, pasted again, pasted in the wrong order\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("it applies after the first file and had_before, and its self-check says so", async () => {
  assert(firstNotices.includes("custom tests, ask: 7 functions, 4 tables, settings part in place"), show(firstNotices));
});

await test("the ask part it adds is {mode: off, per_student: 20, per_day: 500}, beside the row's own keys", async () => {
  eq(await askPart(), T.ASK_DEFAULT_SETTINGS);
  const row = await settingsRow();
  eq([row.max_tests_per_day, row.max_saved, row.enabled, row.sharing], [200, 500, true, true], "the first file's keys are untouched");
  eq(await status(A), { ok: true, mode: "off", on_for_me: false, left: 0, stop: null }, "off until the admin switches it on");
});

await test("pasted again: the admin's choices, the counts and the testers are kept, and its self-check passes again", async () => {
  await reset({ mode: "testers", per_student: 7, per_day: 70 });
  await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[A].email, p_on: true });
  await begin(A);
  await note(A, ["phone:handoff"]);
  await finish({ p_keys: ["ok"], p_model: "gemini-test", p_ms: 900 });
  const before = await snapshot();
  const notices = await applyAsk();
  assert(notices.includes("custom tests, ask: 7 functions, 4 tables, settings part in place"), show(notices));
  eq(await snapshot(), before, "nothing the admin or the students did is undone");
  eq(await askPart(), { mode: "testers", per_student: 7, per_day: 70 });
});

await test("the first file pasted again afterwards: its self-check passes, the ask part stays, every lock holds", async () => {
  const before = await snapshot();
  const notices = await h.applyMigration(CUSTOM_TESTS_MIGRATION);
  assert(notices.some((n) => /^custom tests: \d+ functions, 3 tables, settings row in place$/.test(n)), show(notices));
  eq(await snapshot(), before, "the ask part, counts and testers kept");
  eq((await errorOf(call("guest", "ct_ask_status")))?.code, "42501", "anon still locked out");
  eq((await status(A)).on_for_me, true, "and a tester still gets the window");
});

await test("had_before pasted again after this file, and this one again after that: both still answer", async () => {
  await h.applyMigration(HAD_FILE);
  eq((await call(A, "ct_had_before", { p_ids: [] })).ok, true, "had_before");
  await applyAsk();
  eq((await status(A)).on_for_me, true, "ask");
  eq((await errorOf(call("guest", "ct_had_before", { p_ids: [] })))?.code, "42501");
});

await test("the other order: this file before had_before, on a database that has only the first file", async () => {
  const w2 = await createWorld({ firstFileOnly: true });
  try {
    const n2 = await applyAsk(w2.harness);
    assert(n2.includes("custom tests, ask: 7 functions, 4 tables, settings part in place"), show(n2));
    const ask = (await w2.sql("select value -> 'ask' as a from public.app_settings where key = 'custom_tests'"))[0].a;
    eq(ask, T.ASK_DEFAULT_SETTINGS, "a fresh paste adds the defaults");
    for (const f of CUSTOM_TESTS_FOLLOW_UPS.filter((x) => x !== ASK_FILE)) await w2.harness.applyMigration(f);
    eq((await w2.call("studentA", "ct_had_before", { p_ids: [] })).ok, true, "had_before after it");
    eq(await w2.call("studentA", "ct_ask_status"), { ok: true, mode: "off", on_for_me: false, left: 0, stop: null });
    await applyAsk(w2.harness);
    eq((await errorOf(w2.call("guest", "ct_ask_begin")))?.code, "42501", "and again: anon still out");
  } finally {
    await w2.close();
  }
});

await test("without the first file it refuses to paste, and says which file to paste first", async () => {
  const bare = await createHarness({ migrations: CUSTOM_TESTS_PREDECESSORS, exitIfMissing: false });
  assert(bare, "a second database");
  let message = "";
  try {
    await applyAsk(bare);
  } catch (e) {
    message = e?.message ?? String(e);
  }
  try {
    eq(message, "custom tests, ask: paste 20261204000000_custom_tests.sql first", "the refusal");
    eq(await bare.value("select to_regclass('public.ct_ask_usage')::text"), null, "and nothing was made");
  } finally {
    await bare.close?.();
  }
});

await test("a row that already has an ask part keeps it, whatever is in it (added only when absent)", async () => {
  await own(`update public.app_settings set value = jsonb_set(value, '{ask}', '"something odd"') where key = 'custom_tests'`);
  await applyAsk();
  eq(await askPart(), "something odd", "not replaced");
  eq((await status(A)).mode, "off", "and it reads as off");
  await own(`update public.app_settings set value = value - 'ask' where key = 'custom_tests'`);
  await applyAsk();
  eq(await askPart(), T.ASK_DEFAULT_SETTINGS, "absent: added");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] who may call\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("signed out: none of the seven (no EXECUTE, not a gate inside that a NULL could slip)", async () => {
  const args = {
    ct_ask_status: {},
    ct_ask_begin: {},
    ct_ask_note: { p_keys: ["phone:handoff"] },
    ct_ask__finish: { p_day: null, p_keys: ["ok"], p_model: null, p_ms: null, p_tokens_in: null, p_tokens_out: null },
    admin_ct_ask_settings_set: { p_settings: { mode: "on" } },
    admin_ct_ask_stats: {},
    admin_ct_ask_tester_set: { p_email: "asha@example.in", p_on: true },
  };
  for (const f of SEVEN) eq((await errorOf(call("guest", f, args[f])))?.code, "42501", `anon → ${f}`);
});

await test("the catalog: one of each, SECURITY DEFINER, search_path public, jsonb, the right volatility and grants", async () => {
  const rows = await own(
    `select p.proname as name, count(*) over (partition by p.proname) as n, p.prosecdef as definer,
            p.provolatile as vol, format_type(p.prorettype, null) as ret,
            coalesce(p.proconfig, array[]::text[]) as config,
            has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') as authed,
            has_function_privilege('service_role', p.oid, 'EXECUTE') as service
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = any($1::text[]) order by p.proname`,
    ["{" + SEVEN.join(",") + "}"]
  );
  eq(rows.map((r) => r.name), [...SEVEN].sort(), "all seven, once");
  for (const r of rows) {
    eq(
      [Number(r.n), r.definer, r.vol, r.ret, r.config, r.anon, r.authed],
      [1, true, r.name === "ct_ask_status" ? "s" : "v", "jsonb", ["search_path=public"], false, r.name !== "ct_ask__finish"],
      r.name
    );
  }
  eq(rows.find((r) => r.name === "ct_ask__finish").service, true, "service_role runs ct_ask__finish");
  eq(
    (await own("select pg_get_function_identity_arguments('public.ct_ask__finish'::regproc) as a"))[0].a,
    "p_day date, p_keys text[], p_model text, p_ms integer, p_tokens_in integer, p_tokens_out integer",
    "ct_ask__finish's arguments, as the edge function names them"
  );
});

await test("a student cannot run ct_ask__finish; the edge function's service role can", async () => {
  eq((await errorOf(call(A, "ct_ask__finish", { p_day: null, p_keys: ["ok"], p_model: null, p_ms: null, p_tokens_in: null, p_tokens_out: null })))?.code, "42501");
  eq(await finish({ p_keys: [] }), { ok: true });
});

await test("tables: RLS on, one SELECT policy (own usage rows), no browser writes, nothing for anon", async () => {
  const rows = await own(
    `select c.relname as t, c.relrowsecurity as rls,
            (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = 'SELECT') as sel,
            (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.cmd <> 'SELECT') as other,
            has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as anon,
            has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') as writes,
            has_table_privilege('authenticated', c.oid, 'SELECT') as reads,
            has_table_privilege('service_role', c.oid, 'SELECT, INSERT, UPDATE, DELETE') as service
       from pg_class c where c.relnamespace = 'public'::regnamespace
        and c.relname in ('ct_ask_usage', 'ct_ask_tally', 'ct_ask_state', 'ct_ask_testers') order by c.relname`
  );
  for (const r of rows) {
    const usageTable = r.t === "ct_ask_usage";
    eq([r.rls, Number(r.sel), Number(r.other), r.anon, r.writes, r.reads, r.service], [true, usageTable ? 1 : 0, 0, false, false, usageTable, true], r.t);
  }
  eq(rows.length, 4);
});

await test("a student reads her own usage rows and nobody else's; the tally, state and testers are out of reach", async () => {
  await reset();
  await begin(A);
  await begin(B);
  const mine = await h.asUser(uid(A), world.users[A].email, () => h.query("select user_id from public.ct_ask_usage"));
  eq(mine.map((r) => r.user_id), [uid(A)], "only hers");
  for (const t of ["ct_ask_tally", "ct_ask_state", "ct_ask_testers"]) {
    const e = await errorOf(h.asUser(uid(A), world.users[A].email, () => h.query(`select * from public.${t}`)));
    eq(e?.code, "42501", t);
  }
  const w = await errorOf(h.asUser(uid(A), world.users[A].email, () => h.query("update public.ct_ask_usage set calls = 0")));
  eq(w?.code, "42501", "and cannot reset her own counter");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] ct_ask_status\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("mode off: on_for_me false for everyone; on: true for students; testers: only the list", async () => {
  await reset({ mode: "off" });
  eq(await status(A), { ok: true, mode: "off", on_for_me: false, left: 0, stop: null });
  await setAsk({ mode: "on" });
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 20, stop: null });
  await setAsk({ mode: "testers" });
  await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[A].email, p_on: true });
  eq(await status(A), { ok: true, mode: "testers", on_for_me: true, left: 20, stop: null }, "on the list");
  eq(await status(B), { ok: true, mode: "testers", on_for_me: false, left: 0, stop: null }, "not on it");
});

await test("a creator, and a student with custom tests switched off: ok, on_for_me false, left 0, stop null", async () => {
  await reset({ mode: "on" });
  eq(await status("creator"), { ok: true, mode: "on", on_for_me: false, left: 0, stop: null }, "creator");
  eq(await status("admin"), { ok: true, mode: "on", on_for_me: false, left: 0, stop: null }, "the admin is no student either");
  await world.setSettings({ enabled: false });
  try {
    eq(await status(A), { ok: true, mode: "on", on_for_me: false, left: 0, stop: null }, "switched off");
  } finally {
    await world.setSettings({ enabled: true });
  }
});

await test("left = the smaller of what she and the site have left; stop names the limit, the site's first", async () => {
  await reset({ mode: "on", per_student: 3, per_day: 10 });
  await begin(A);
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 2, stop: null });
  await begin(A);
  await begin(A);
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 0, stop: "daily_limit" }, "her 3 used");
  await setAsk({ per_day: 3 });
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 0, stop: "site_limit" }, "both reached: site_limit");
  eq(await status(B), { ok: true, mode: "on", on_for_me: true, left: 0, stop: "site_limit" }, "the site's day is used for everyone");
  await setAsk({ per_day: 4 });
  eq(await status(B), { ok: true, mode: "on", on_for_me: true, left: 1, stop: null }, "one left on the site");
});

await test("limits of 0: per_student 0 → daily_limit; per_day 0 → site_limit; both 0 → site_limit", async () => {
  await reset({ mode: "on", per_student: 0, per_day: 500 });
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 0, stop: "daily_limit" });
  await setAsk({ per_student: 20, per_day: 0 });
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 0, stop: "site_limit" });
  await setAsk({ per_student: 0 });
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 0, stop: "site_limit" });
});

await test("hand-edited settings read as their defaults (mode off; per_student 20 in 0..100; per_day 500 in 0..5000)", async () => {
  await reset({ mode: "on" });
  const put = (ask) => own(`update public.app_settings set value = jsonb_set(value, '{ask}', $1::jsonb) where key = 'custom_tests'`, [JSON.stringify(ask)]);
  const cases = [
    [{ mode: "ON", per_student: 5, per_day: 5 }, { mode: "off", on_for_me: false, left: 0 }],
    [{ mode: ["on"] }, { mode: "off", on_for_me: false, left: 0 }],
    [{ mode: "on", per_student: 101, per_day: 5001 }, { mode: "on", on_for_me: true, left: 20 }],
    [{ mode: "on", per_student: -1, per_day: 7 }, { mode: "on", on_for_me: true, left: 7 }],
    [{ mode: "on", per_student: 2.5, per_day: "9" }, { mode: "on", on_for_me: true, left: 20 }],
    [{ mode: "on", per_student: 3.0, per_day: null }, { mode: "on", on_for_me: true, left: 3 }],
    [{ mode: "on", per_student: 100, per_day: 5000 }, { mode: "on", on_for_me: true, left: 100 }],
    ["on", { mode: "off", on_for_me: false, left: 0 }],
  ];
  try {
    for (const [ask, want] of cases) {
      await put(ask);
      const s = await status(A);
      eq({ mode: s.mode, on_for_me: s.on_for_me, left: s.left }, want, show(ask));
    }
    await own(`update public.app_settings set value = value - 'ask' where key = 'custom_tests'`);
    eq(await status(A), { ok: true, mode: "off", on_for_me: false, left: 0, stop: null }, "no ask part at all");
    eq(await begin(A), { ok: false, reason: "off" }, "and begin agrees");
    await put({ mode: "on", per_student: 101 });
    eq(await setAsk({}), { mode: "on", per_student: 20, per_day: 500 }, "the setter answers with the defaults filled");
  } finally {
    await put(T.ASK_DEFAULT_SETTINGS);
  }
});

await test("it writes nothing, whatever it answers", async () => {
  await reset({ mode: "on", per_student: 2, per_day: 3 });
  await begin(A);
  await own("insert into public.ct_ask_usage (user_id, day, calls) values ($1, public.custom_test__day() - 9, 4)", [uid(B)]);
  const before = await snapshot();
  for (const u of [A, B, "creator", "admin"]) await status(u);
  await setAsk({ mode: "testers" });
  const mid = await snapshot();
  for (const u of [A, B, "creator"]) await status(u);
  eq(await snapshot(), mid, "no row written, the week-old row not swept");
  assert(before !== mid, "(the setter did change the row)");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] ct_ask_begin\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("a pass: {ok, day, left, stop} after this message, both counters raised by one, on the Indian day", async () => {
  await reset({ mode: "on", per_student: 20, per_day: 500 });
  const ist = await ownValue("select (now() at time zone 'Asia/Kolkata')::date::text");
  eq(TODAY, ist, "custom_test__day() is India's date");
  eq(await begin(A), { ok: true, day: ist, left: 19, stop: null });
  eq(await usage(A), { calls: 1, notes: 0 });
  eq((await tally()).calls, 1, "the site's counter is the tally row (day, 'calls')");
  eq(await begin(B), { ok: true, day: ist, left: 19, stop: null });
  eq((await tally()).calls, 2);
});

await test("exactly per_student pass (3: left 2, 1, 0 and daily_limit), then daily_limit and nothing written", async () => {
  await reset({ mode: "on", per_student: 3, per_day: 500 });
  eq(await begin(A), { ok: true, day: TODAY, left: 2, stop: null });
  eq(await begin(A), { ok: true, day: TODAY, left: 1, stop: null });
  eq(await begin(A), { ok: true, day: TODAY, left: 0, stop: "daily_limit" });
  const before = await snapshot();
  eq(await begin(A), { ok: false, reason: "daily_limit" });
  eq(await begin(A), { ok: false, reason: "daily_limit" });
  eq(await snapshot(), before, "a refused call writes nothing");
  eq([(await usage(A)).calls, (await tally()).calls], [3, 3]);
  eq((await begin(B)).ok, true, "her limit is hers alone");
});

await test("the site's per_day counts every student's messages: exactly per_day pass, then site_limit for all", async () => {
  await reset({ mode: "on", per_student: 20, per_day: 4 });
  for (let i = 0; i < 3; i++) await begin(A);
  eq(await begin(B), { ok: true, day: TODAY, left: 0, stop: "site_limit" }, "the 4th message of the day");
  eq(await begin(B), { ok: false, reason: "site_limit" });
  eq(await begin(A), { ok: false, reason: "site_limit" });
  eq((await tally()).calls, 4, "never past per_day");
});

await test("both counters or neither: the site refusing leaves her counter (and the absence of her row) as it was", async () => {
  await reset({ mode: "on", per_student: 5, per_day: 3 });
  await begin(A);
  await begin(A);
  await begin(B);
  eq([(await usage(A)).calls, (await usage(B)).calls, (await tally()).calls], [2, 1, 3]);
  const C = await account("Chandni");
  const before = await snapshot();
  eq(await begin(A), { ok: false, reason: "site_limit" }, "her row exists");
  eq(await begin(C), { ok: false, reason: "site_limit" }, "no row yet");
  eq(await snapshot(), before, "nothing written: her 2 stay 2, and no row for the other");
  eq(await usage(C), null);
  eq(await status(A), { ok: true, mode: "on", on_for_me: true, left: 0, stop: "site_limit" });
  await setAsk({ per_day: 4 });
  eq(await begin(A), { ok: true, day: TODAY, left: 0, stop: "site_limit" }, "raised again: she passes, as her 3rd");
  eq((await usage(A)).calls, 3, "counted once, not twice");
});

await test("limits of 0 let nothing through and write nothing", async () => {
  await reset({ mode: "on", per_student: 0, per_day: 500 });
  let before = await snapshot();
  eq(await begin(A), { ok: false, reason: "daily_limit" });
  eq(await snapshot(), before, "per_student 0");
  await setAsk({ per_student: 20, per_day: 0 });
  before = await snapshot();
  eq(await begin(A), { ok: false, reason: "site_limit" });
  eq(await snapshot(), before, "per_day 0");
  await setAsk({ per_student: 0, per_day: 0 });
  eq(await begin(A), { ok: false, reason: "daily_limit" }, "both 0: hers is checked first");
});

await test("the refusals off, not_tester and test_limit, each writing nothing", async () => {
  await reset({ mode: "off" });
  const C = world.users.Chandni ? "Chandni" : await account("Chandni");
  let before = await snapshot();
  eq(await begin(A), { ok: false, reason: "off" }, "mode off");
  eq(await begin("creator"), { ok: false, reason: "off" }, "a creator");
  eq(await snapshot(), before);
  await setAsk({ mode: "on" });
  before = await snapshot();
  eq(await begin("creator"), { ok: false, reason: "off" }, "a creator, mode on");
  eq(await begin("admin"), { ok: false, reason: "off" }, "the admin, mode on");
  await world.setSettings({ enabled: false });
  try {
    eq(await begin(A), { ok: false, reason: "off" }, "custom tests switched off");
  } finally {
    await world.setSettings({ enabled: true });
  }
  await setAsk({ mode: "testers" });
  before = await snapshot();
  eq(await begin(C), { ok: false, reason: "not_tester" });
  eq(await snapshot(), before);
  await world.setSettings({ max_tests_per_day: 2 });
  try {
    await setAsk({ mode: "on" });
    await own("insert into public.custom_test_quota (user_id, day, created) values ($1, public.custom_test__day(), 2)", [uid(A)]);
    await own("insert into public.custom_test_quota (user_id, day, created) values ($1, public.custom_test__day() - 1, 2)", [uid(B)]);
    before = await snapshot();
    eq(await begin(A), { ok: false, reason: "test_limit" }, "2 tests today, the limit 2");
    eq(await snapshot(), before);
    eq((await begin(B)).ok, true, "yesterday's tests are not today's");
    await own("update public.custom_test_quota set created = 1 where user_id = $1", [uid(A)]);
    eq((await begin(A)).ok, true, "1 of 2: she may");
  } finally {
    await world.setSettings({ max_tests_per_day: 200 });
  }
});

await test("the order of the checks: gate, mode, tester list, tests today, hers, the site's", async () => {
  await reset({ mode: "testers", per_student: 1, per_day: 1 });
  // A creator in testers mode is refused by the gate (off), not by the list.
  eq(await begin("creator"), { ok: false, reason: "off" }, "1 before 2");
  await world.setSettings({ max_tests_per_day: 1 });
  try {
    for (const u of [A, B]) await own("insert into public.custom_test_quota (user_id, day, created) values ($1, public.custom_test__day(), 1)", [uid(u)]);
    await own("insert into public.ct_ask_usage (user_id, day, calls) values ($1, public.custom_test__day(), 1), ($2, public.custom_test__day(), 1)", [uid(A), uid(B)]);
    await own("insert into public.ct_ask_tally (day, key, n) values (public.custom_test__day(), 'calls', 1)");
    await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[A].email, p_on: true });
    // Every limit is reached for both; B is not on the list.
    eq(await begin(B), { ok: false, reason: "not_tester" }, "2 before 3, 4, 5");
    eq(await begin(A), { ok: false, reason: "test_limit" }, "3 before 4, 5");
    await own("delete from public.custom_test_quota where user_id = $1", [uid(A)]);
    eq(await begin(A), { ok: false, reason: "daily_limit" }, "4 before 5");
    await setAsk({ per_student: 2 });
    eq(await begin(A), { ok: false, reason: "site_limit" }, "5 last");
    await setAsk({ mode: "off" });
    eq(await begin(A), { ok: false, reason: "off" }, "mode off before everything after it");
  } finally {
    await world.setSettings({ max_tests_per_day: 200 });
  }
});

await test("a passing call deletes everyone's usage rows older than 7 days (day < today − 7); a refused one deletes nothing", async () => {
  await reset({ mode: "on", per_student: 5, per_day: 500 });
  const ins = (u, n) => own("insert into public.ct_ask_usage (user_id, day, calls, notes) values ($1, public.custom_test__day() - $2::int, 3, 1)", [uid(u), n]);
  await ins(A, 9);
  await ins(B, 8);
  await ins(B, 7);
  await ins(A, 1);
  await setAsk({ mode: "off" });
  const before = await snapshot();
  await begin(A);
  eq(await snapshot(), before, "refused: the old rows stay");
  await setAsk({ mode: "on" });
  eq((await begin(A)).ok, true);
  const days = (await own("select user_id, (public.custom_test__day() - day) as ago from public.ct_ask_usage order by user_id, day")).map((r) => [r.user_id === uid(A) ? "A" : "B", Number(r.ago)]);
  eq(days.sort(), [["A", 0], ["A", 1], ["B", 7]].sort(), "8 and 9 days ago gone, 7 days ago kept (B's too)");
});

await test("a new Indian day starts both counters again (custom_test__day() moved to tomorrow)", async () => {
  await reset({ mode: "on", per_student: 1, per_day: 1 });
  await begin(A);
  eq(await begin(A), { ok: false, reason: "daily_limit" });
  eq(await begin(B), { ok: false, reason: "site_limit" });
  const tomorrow = await ownValue("select (public.custom_test__day() + 1)::text");
  await onDay(tomorrow, async () => {
    eq(await begin(B), { ok: true, day: tomorrow, left: 0, stop: "site_limit" }, "tomorrow: a fresh site and a fresh B");
    eq(await usage(B, tomorrow), { calls: 1, notes: 0 });
    eq((await tally(tomorrow)).calls, 1);
  });
  eq(await ownValue("select public.custom_test__day()::text"), TODAY, "the day is put back");
  eq(await begin(A), { ok: false, reason: "daily_limit" }, "today is still used up");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] ct_ask_note\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("each phone key adds one (a repeat adds again); anything else is dropped; calls is never touched", async () => {
  await reset({ mode: "on" });
  eq(await note(A, ["phone:handoff", "phone:handoff", "phone:handoff", "phone:personal"]), { ok: true, counted: 4 });
  eq(await tally(), { "phone:handoff": 3, "phone:personal": 1 });
  eq(await note(A, ["ok", "calls", "phone:nope", "PHONE:HANDOFF", "phone:handoff ", "", "refused:off", "phone:exam_missing:other", "phone:unsupported:other", "phone:handoff"]), { ok: true, counted: 1 });
  eq(await tally(), { "phone:handoff": 4, "phone:personal": 1 }, "only the phone's own keys");
  eq(await usage(A), { calls: 0, notes: 2 }, "two notes, no AI message");
});

await test("at most 12 entries a call are read (the 13th and on are not)", async () => {
  await reset({ mode: "on" });
  const keys = [...Array(12).fill("phone:phone_only"), "phone:held_back", "phone:held_back"];
  eq(await note(A, keys), { ok: true, counted: 12 });
  eq(await tally(), { "phone:phone_only": 12 }, "the 13th and 14th dropped");
  eq(await note(A, ["phone:nope", ...Array(11).fill("phone:stress"), "phone:distress"]), { ok: true, counted: 11 }, "a dropped entry still uses one of the 12");
});

await test("every key of ASK_TALLY_PHONE_KEYS is accepted; no function key is", async () => {
  await reset({ mode: "on" });
  const all = [...T.ASK_TALLY_PHONE_KEYS];
  let counted = 0;
  for (let i = 0; i < all.length; i += 12) counted += (await note(A, all.slice(i, i + 12))).counted;
  eq(counted, 35);
  eq(sortedKeys(await tally()), [...all].sort());
  assert(Object.values(await tally()).every((n) => n === 1), "one each");
  eq((await note(B, T.ASK_TALLY_FUNCTION_KEYS.slice(0, 12))).counted, 0);
});

await test("10 calls a day: the 11th is note_limit and writes nothing; a call with no valid key still counts", async () => {
  await reset({ mode: "on" });
  for (let i = 0; i < 9; i++) eq(await note(A, ["phone:handoff"]), { ok: true, counted: 1 }, `call ${i + 1}`);
  eq(await note(A, []), { ok: true, counted: 0 }, "the 10th, with nothing in it");
  eq((await usage(A)).notes, 10);
  const before = await snapshot();
  eq(await note(A, ["phone:handoff"]), { ok: false, reason: "note_limit" });
  eq(await note(A, null), { ok: false, reason: "note_limit" });
  eq(await snapshot(), before);
  eq((await tally())["phone:handoff"], 9);
  eq(await note(B, ["phone:handoff"]), { ok: true, counted: 1 }, "hers alone");
  const tomorrow = await ownValue("select (public.custom_test__day() + 1)::text");
  await onDay(tomorrow, async () => eq(await note(A, ["phone:handoff"]), { ok: true, counted: 1 }, "a new day, ten more"));
});

await test("its refusals: off (mode off, a creator, custom tests off), not_tester; none writes", async () => {
  await reset({ mode: "off" });
  const before = await snapshot();
  eq(await note(A, ["phone:handoff"]), { ok: false, reason: "off" });
  await setAsk({ mode: "on" });
  const mid = await snapshot();
  eq(await note("creator", ["phone:handoff"]), { ok: false, reason: "off" });
  await world.setSettings({ enabled: false });
  try {
    eq(await note(A, ["phone:handoff"]), { ok: false, reason: "off" });
  } finally {
    await world.setSettings({ enabled: true });
  }
  await setAsk({ mode: "testers" });
  const late = await snapshot();
  eq(await note(A, ["phone:handoff"]), { ok: false, reason: "not_tester" });
  eq(await snapshot(), late);
  assert(before !== mid && mid !== late, "(only the settings moved)");
  await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[A].email, p_on: true });
  eq(await note(A, ["phone:handoff"]), { ok: true, counted: 1 }, "on the list");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] ct_ask__finish\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("never raises calls; drops the derived keys sent in p_keys; names no student", async () => {
  await reset({ mode: "on" });
  await begin(A);
  const usageBefore = show(await own("select * from public.ct_ask_usage order by user_id, day"));
  eq(await finish({ p_keys: [...T.ASK_TALLY_DERIVED_KEYS, "ok"] }), { ok: true });
  eq(await tally(), { calls: 1, ok: 1 }, "calls stays at begin's 1; tokens and speed only from the arguments");
  eq(show(await own("select * from public.ct_ask_usage order by user_id, day")), usageBefore, "no student's row touched");
});

await test("every other function key adds one; unknown keys, phone keys and odd spellings are dropped", async () => {
  await reset({ mode: "on" });
  const keep = T.ASK_TALLY_FUNCTION_KEYS.filter((k) => !T.ASK_TALLY_DERIVED_KEYS.includes(k));
  eq(keep.length, 63);
  for (let i = 0; i < keep.length; i += 32) await finish({ p_keys: keep.slice(i, i + 32) });
  const t = await tally();
  eq(sortedKeys(t), [...keep].sort());
  assert(Object.values(t).every((n) => n === 1), "one each");
  await finish({ p_keys: ["phone:handoff", "OK", "fail:", "fail:nope", "slot:own", "exam_missing:Free Text", "unsupported:", null, "ok "] });
  eq(await tally(), t, "nothing added");
});

await test("a repeat adds again; at most 32 entries are read", async () => {
  await reset({ mode: "on" });
  await finish({ p_keys: [...Array(32).fill("repair"), "drop", "drop"] });
  eq(await tally(), { repair: 32 }, "33rd and 34th not read");
  await finish({ p_keys: ["calls", ...Array(31).fill("drop"), "repair"] });
  eq(await tally(), { repair: 32, drop: 31 }, "a dropped derived key still uses one of the 32");
});

await test("p_day null → today (custom_test__day()); a given day is used as given; the row is made the first time", async () => {
  await reset({ mode: "on" });
  const yesterday = await dayAgo(1);
  eq(await tally(yesterday), {});
  await finish({ p_day: yesterday, p_keys: ["refused:site_limit"] });
  eq(await tally(yesterday), { "refused:site_limit": 1 }, "made on first count");
  await finish({ p_day: yesterday, p_keys: ["refused:site_limit"] });
  eq(await tally(yesterday), { "refused:site_limit": 2 }, "then raised");
  await finish({ p_keys: ["refused:off"] });
  eq(await tally(), { "refused:off": 1 }, "null → today");
  const tomorrow = await ownValue("select (public.custom_test__day() + 1)::text");
  await onDay(tomorrow, () => finish({ p_keys: ["refused:off"] }));
  eq(await tally(tomorrow), { "refused:off": 1 }, "today is whatever custom_test__day() says");
});

await test("tokens_in / tokens_out add the arguments (when given); one speed bucket from p_ms, half-open at 1000, 2500, 6000", async () => {
  await reset({ mode: "on" });
  await finish({ p_tokens_in: 1200, p_tokens_out: 80 });
  await finish({ p_tokens_in: 300, p_tokens_out: null });
  await finish({ p_tokens_in: 0, p_tokens_out: -5 });
  eq(await tally(), { tokens_in: 1500, tokens_out: 80 }, "summed; null, 0 and a negative add nothing");
  await reset({ mode: "on" });
  const cases = [
    [0, "speed:under_1s"],
    [999, "speed:under_1s"],
    [1000, "speed:1_to_2_5s"],
    [2499, "speed:1_to_2_5s"],
    [2500, "speed:2_5_to_6s"],
    [5999, "speed:2_5_to_6s"],
    [6000, "speed:over_6s"],
    [120000, "speed:over_6s"],
  ];
  for (const [ms, key] of cases) {
    const before = await tally();
    await finish({ p_ms: ms });
    const after = await tally();
    const moved = Object.keys(after).filter((k) => after[k] !== before[k]);
    eq(moved, [key], `${ms} ms`);
  }
  const before = await tally();
  await finish({ p_ms: null });
  eq(await tally(), before, "no p_ms, no bucket");
});

await test("the state row: a model means a good reply, a fail:<class> key a failure of that class (the last one named)", async () => {
  await reset({ mode: "on" });
  const state = async () => (await own("select last_ok_at is not null as ok_at, last_ok_model, last_fail_at is not null as fail_at, last_fail_class from public.ct_ask_state"))[0] ?? null;
  await finish({ p_keys: ["ok"] });
  eq(await state(), null, "no model, no failure: no state row");
  await finish({ p_keys: ["ok"], p_model: "gemini-3.5-flash-lite" });
  eq(await state(), { ok_at: true, last_ok_model: "gemini-3.5-flash-lite", fail_at: false, last_fail_class: null });
  await finish({ p_keys: ["fail:google_refused", "slot:primary:refused", "fail:too_slow"] });
  eq(await state(), { ok_at: true, last_ok_model: "gemini-3.5-flash-lite", fail_at: true, last_fail_class: "too_slow" }, "the good reply kept");
  await finish({ p_keys: ["fail:nonsense", "fail:"] });
  eq((await state()).last_fail_class, "too_slow", "an unknown class is no class");
  for (const c of T.ASK_FAIL_CLASSES) {
    await finish({ p_keys: [`fail:${c}`] });
    eq((await state()).last_fail_class, c);
  }
  eq(Number(await ownValue("select count(*) from public.ct_ask_state")), 1, "one row");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[7] gone accounts\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("a token whose account was deleted: 28000 from status, begin and note, and nothing written", async () => {
  await reset({ mode: "on" });
  const G = await account("Ghost");
  await own("delete from auth.users where id = $1", [uid(G)]);
  const before = await snapshot();
  eq((await errorOf(status(G)))?.code, "28000", "status");
  eq((await errorOf(begin(G)))?.code, "28000", "begin");
  eq((await errorOf(note(G, ["phone:handoff"])))?.code, "28000", "note");
  eq(await snapshot(), before);
});

await test("an account with usage rows, a tester row and counted messages deleted: its rows go, nothing else breaks", async () => {
  await reset({ mode: "testers" });
  const G = await account("Gita");
  await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[G].email, p_on: true });
  await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[A].email, p_on: true });
  await begin(G);
  await begin(G);
  await note(G, ["phone:handoff"]);
  await own("insert into public.ct_ask_usage (user_id, day, calls) values ($1, public.custom_test__day() - 1, 4)", [uid(G)]);
  await begin(A);
  const tallyBefore = await tally();
  await own("delete from auth.users where id = $1", [uid(G)]);
  eq(Number(await ownValue("select count(*) from public.ct_ask_usage where user_id = $1", [uid(G)])), 0, "usage rows gone");
  eq(Number(await ownValue("select count(*) from public.ct_ask_testers where user_id = $1", [uid(G)])), 0, "off the list");
  eq(await tally(), tallyBefore, "the site's counts name no one and stay");
  eq((await begin(A)).ok, true, "another tester carries on");
  const stats = await call("admin", "admin_ct_ask_stats");
  eq(stats.testers, [{ email: world.users[A].email }]);
  eq(stats.heaviest, [{ email: world.users[A].email, calls: 2 }]);
  eq(stats.students.today, 1);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[8] admin\n");
// ═════════════════════════════════════════════════════════════════════════════

await test("a student, a creator: refused exactly as admin_custom_test_settings_set refuses them", async () => {
  for (const who of [A, "creator"]) {
    const model = await errorOf(call(who, "admin_custom_test_settings_set", { p_settings: { enabled: true } }));
    assert(model && /Admin privileges required/.test(model.message), `the model refusal: ${show(model)}`);
    const before = await snapshot();
    for (const [f, args] of [
      ["admin_ct_ask_settings_set", { p_settings: { mode: "on" } }],
      ["admin_ct_ask_stats", {}],
      ["admin_ct_ask_tester_set", { p_email: world.users[A].email, p_on: true }],
    ]) {
      eq(await errorOf(call(who, f, args)), { code: model.code, message: model.message }, `${f} as ${who}`);
    }
    eq(await snapshot(), before, "and nothing changed (not even the stats sweep)");
  }
});

await test("admin_ct_ask_settings_set changes only the ask part; admin_custom_test_settings_set keeps it", async () => {
  await reset({ mode: "off", per_student: 20, per_day: 500 });
  const before = await settingsRow();
  eq(await setAsk({ mode: "testers", per_student: 5 }), { mode: "testers", per_student: 5, per_day: 500 });
  const after = await settingsRow();
  const { ask: _a, ...restBefore } = before;
  const { ask: askAfter, ...restAfter } = after;
  eq(restAfter, restBefore, "every other key as it was");
  eq(askAfter, { mode: "testers", per_student: 5, per_day: 500 });
  eq(await setAsk({ per_day: 0, enabled: false, max_questions: 5, mode_extra: "x" }), { mode: "testers", per_student: 5, per_day: 0 }, "unknown keys ignored");
  eq((await settingsRow()).enabled, before.enabled, "its own 'enabled' is not the custom tests switch");
  eq(sortedKeys(await askPart()), ["mode", "per_day", "per_student"], "nothing unknown stored");
  const ct = await world.setSettings({ max_questions: 50, sharing: false });
  eq(ct.max_questions, 50);
  eq(await askPart(), { mode: "testers", per_student: 5, per_day: 0 }, "the other setter keeps the ask part");
  await world.setSettings({ max_questions: 100, sharing: true });
  eq(await askPart(), { mode: "testers", per_student: 5, per_day: 0 });
  sameKeys(await setAsk({}), typeShape("AskSettings"), "AskSettings");
});

await test("its ranges: mode one of three; per_student 0..100 and per_day 0..5000, whole numbers; a refusal changes nothing", async () => {
  await reset({ mode: "on", per_student: 20, per_day: 500 });
  for (const [patch, ok] of [
    [{ per_student: 0 }, true],
    [{ per_student: 100 }, true],
    [{ per_day: 0 }, true],
    [{ per_day: 5000 }, true],
    [{ mode: "off" }, true],
    [{ mode: "testers" }, true],
    [{ mode: "on" }, true],
  ]) {
    const r = await setAsk(patch);
    eq(ok, true);
    for (const k of Object.keys(patch)) eq(r[k], patch[k], show(patch));
  }
  const bad = [
    [{ mode: "maybe" }, 'mode must be "off", "testers" or "on".'],
    [{ mode: "ON" }, 'mode must be "off", "testers" or "on".'],
    [{ mode: 1 }, 'mode must be "off", "testers" or "on".'],
    [{ mode: null }, 'mode must be "off", "testers" or "on".'],
    [{ per_student: 101 }, "per_student must be a whole number from 0 to 100."],
    [{ per_student: -1 }, "per_student must be a whole number from 0 to 100."],
    [{ per_student: 2.5 }, "per_student must be a whole number from 0 to 100."],
    [{ per_student: "20" }, "per_student must be a whole number from 0 to 100."],
    [{ per_student: null }, "per_student must be a whole number from 0 to 100."],
    [{ per_student: true }, "per_student must be a whole number from 0 to 100."],
    [{ per_day: 5001 }, "per_day must be a whole number from 0 to 5000."],
    [{ per_day: -1 }, "per_day must be a whole number from 0 to 5000."],
    [{ per_day: 1.5 }, "per_day must be a whole number from 0 to 5000."],
    [{ mode: "off", per_student: 101 }, "per_student must be a whole number from 0 to 100."],
  ];
  const before = await snapshot();
  for (const [patch, message] of bad) eq((await errorOf(setAsk(patch)))?.message, message, show(patch));
  for (const p of [[], "on", null, 5]) eq((await errorOf(setAsk(p)))?.message, "Send the settings as a JSON object.", show(p));
  eq(await snapshot(), before, "no refusal changed anything (the mode of the mixed one included)");
});

await test("testers by e-mail, case-blind: added, listed, removed; not_found; not_student only when adding", async () => {
  await reset({ mode: "testers" });
  const set = (email, on) => call("admin", "admin_ct_ask_tester_set", { p_email: email, p_on: on });
  const a = world.users[A].email;
  const b = world.users[B].email;
  eq(await set(a.toUpperCase(), true), { ok: true, testers: [{ email: a }] });
  eq(await set(`  ${b.replace("b", "B")}  `, true), { ok: true, testers: [{ email: a }, { email: b }] }, "spaces and capitals");
  eq(await set(a, true), { ok: true, testers: [{ email: a }, { email: b }] }, "twice is once");
  eq((await status(A)).on_for_me, true);
  eq(await set("nobody@example.in", true), { ok: false, reason: "not_found" });
  eq(await set("nobody@example.in", false), { ok: false, reason: "not_found" });
  eq(await set("", true), { ok: false, reason: "not_found" });
  eq(await set(null, true), { ok: false, reason: "not_found" });
  const before = await snapshot();
  eq(await set(world.users.creator.email, true), { ok: false, reason: "not_student" }, "a creator");
  eq(await set(world.users.admin.email, true), { ok: false, reason: "not_student" }, "the admin's own account");
  eq(await snapshot(), before, "refusals write nothing");
  eq(await set(world.users.creator.email, false), { ok: true, testers: [{ email: a }, { email: b }] }, "removing is never refused for the account type");
  eq(await set(a.toUpperCase(), false), { ok: true, testers: [{ email: b }] });
  eq((await status(A)).on_for_me, false, "off the list: no window");
  eq(await begin(A), { ok: false, reason: "not_tester" });
  eq((await errorOf(set(a, null)))?.message, "p_on must be true or false.");
});

await test("admin_ct_ask_stats: VOLATILE, sweeps usage rows older than 7 days, has exactly the keys of AskAdminStats", async () => {
  await reset({ mode: "on" });
  eq(await ownValue("select provolatile::text from pg_proc where oid = 'public.admin_ct_ask_stats()'::regprocedure"), "v");
  await own("insert into public.ct_ask_usage (user_id, day, calls) values ($1, public.custom_test__day() - 8, 2), ($1, public.custom_test__day() - 7, 2)", [uid(A)]);
  await setAsk({ mode: "off" });
  const stats = await call("admin", "admin_ct_ask_stats");
  eq((await own("select (public.custom_test__day() - day) as ago from public.ct_ask_usage")).map((r) => Number(r.ago)), [7], "8 days ago swept even with the switch off");
  sameKeys(stats, typeShape("AskAdminStats"), "AskAdminStats");
  eq(stats.days.length, 7);
  eq(stats.ok, true);
});

await test("admin_ct_ask_stats: the numbers (today, last 7 days, days newest first, students, heaviest five, tests, state, testers)", async () => {
  await reset({ mode: "on", per_student: 20, per_day: 9 });
  const extra = [];
  for (const name of ["Uma", "Vik", "Wen", "Xia", "Yash"]) extra.push(await account(name));
  // Today's messages: A 1, B 2, Uma 3, Vik 4, Wen 5, Xia 6 (nobody may pass 9 on the site...
  await setAsk({ per_day: 500 });
  const plan = [[A, 1], [B, 2], [extra[0], 3], [extra[1], 4], [extra[2], 5], [extra[3], 6]];
  for (const [u, n] of plan) for (let i = 0; i < n; i++) await begin(u);
  await note(extra[4], ["phone:handoff"]); // Yash: a note only (a student, no message)
  await finish({ p_keys: ["ok", "ok", "unclear"], p_model: "m1" });
  // Earlier days, straight into the tables.
  const d1 = await dayAgo(1);
  const d6 = await dayAgo(6);
  const d7 = await dayAgo(7);
  await own("insert into public.ct_ask_tally (day, key, n) values ($1::date, 'calls', 30), ($1::date, 'refused:site_limit', 2), ($1::date, 'ok', 25), ($2::date, 'calls', 4), ($2::date, 'ok', 4), ($3::date, 'calls', 50), ($3::date, 'ok', 50)", [d1, d6, d7]);
  await own("insert into public.ct_ask_usage (user_id, day, calls) values ($1, $2::date, 3), ($3, $4::date, 1)", [uid(A), d6, uid("creator"), d7]);
  await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[B].email, p_on: true });
  await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[A].email, p_on: true });
  // Tests begun from the window: a minute into today (IST), a minute before it, a minute into
  // the 7-day window, a minute before it; and one not from the window.
  const made = [];
  for (const quick of ["ask", "ask-ai", "ask-ai", "ask", "ask", "quick10"]) {
    const t = await call(A, "custom_test_create", { p_test: world.createInput({ count: 5, quick }) });
    assert(t.ok, show(t).slice(0, 200));
    made.push(t.id);
  }
  eq((await own("select recipe ->> 'quick' as q from public.custom_tests where id = $1", [made[1]]))[0].q, "ask-ai", "create keeps recipe.quick");
  const istMidnight = await ownValue("select (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')::text");
  await own("update public.custom_tests set created_at = $2::timestamptz + interval '1 minute' where id = $1", [made[0], istMidnight]);
  await own("update public.custom_tests set created_at = $2::timestamptz - interval '1 minute' where id = $1", [made[2], istMidnight]);
  await own("update public.custom_tests set created_at = $2::timestamptz - interval '6 days' + interval '1 minute' where id = $1", [made[3], istMidnight]);
  await own("update public.custom_tests set created_at = $2::timestamptz - interval '6 days 1 minute' where id = $1", [made[4], istMidnight]);

  const s = await call("admin", "admin_ct_ask_stats");
  sameKeys(s, typeShape("AskAdminStats"), "AskAdminStats");
  eq(s.settings, { mode: "on", per_student: 20, per_day: 500 });
  eq(s.day, TODAY);
  eq(s.today, { calls: 21, ok: 2, unclear: 1, "phone:handoff": 1, }, "today's tally");
  eq(s.last7, { calls: 21 + 30 + 4, ok: 2 + 25 + 4, unclear: 1, "phone:handoff": 1, "refused:site_limit": 2 }, "the 7 days ending today (7 days ago left out)");
  eq(s.days.map((d) => d.day), [TODAY, d1, await dayAgo(2), await dayAgo(3), await dayAgo(4), await dayAgo(5), d6], "newest first");
  eq(s.days.map((d) => d.calls), [21, 30, 0, 0, 0, 0, 4]);
  eq(s.days.map((d) => d.site_limit_reached), [false, true, false, false, false, false, false], "yesterday refused for it");
  eq(s.students, { today: 7, last7: 7 }, "six with messages and one with a note today; A again 6 days ago; the creator 7 days ago is out");
  eq(s.heaviest, [[extra[3], 6], [extra[2], 5], [extra[1], 4], [extra[0], 3], [B, 2]].map(([u, calls]) => ({ email: world.users[u].email, calls })), "five, most first");
  eq(s.tests, { today: { ask: 1, ask_ai: 1 }, last7: { ask: 2, ask_ai: 2 } }, "by recipe.quick and the Indian day");
  eq([s.state.last_ok_model, typeof s.state.last_ok_at, s.state.last_fail_at, s.state.last_fail_class], ["m1", "string", null, null]);
  eq(s.testers, [{ email: world.users[A].email }, { email: world.users[B].email }], "by e-mail");
  await setAsk({ per_day: 21 });
  eq((await call("admin", "admin_ct_ask_stats")).days[0].site_limit_reached, true, "today: no message left under today's limit");
});

await test("admin_ct_ask_stats on an empty week: zeros and empty lists, never null", async () => {
  await reset({ mode: "off" });
  const s = await call("admin", "admin_ct_ask_stats");
  eq([s.today, s.last7, s.heaviest, s.testers, s.students], [{}, {}, [], [], { today: 0, last7: 0 }]);
  eq(s.days.every((d) => d.calls === 0 && d.site_limit_reached === false), true);
  eq(s.state, { last_ok_at: null, last_ok_model: null, last_fail_at: null, last_fail_class: null });
  await setAsk({ mode: "on" });
  await note(A, ["phone:handoff"]);
  const n = await call("admin", "admin_ct_ask_stats");
  eq([n.heaviest, n.students], [[], { today: 1, last7: 1 }], "a student with a note and no message: counted as a student, not as a heavy user");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[R] (review) a hostile second pass: abuse from a browser console, forged tokens, lock order\n");
// ═════════════════════════════════════════════════════════════════════════════

/**
 * One statement as the role `role` with exactly these JWT claims (null = no
 * claims at all), on the world's one connection: what PostgREST does for a
 * token the world's named users cannot express. Put back as the owner after.
 */
async function rawAs(role, claims, text, params = []) {
  const db = h.db;
  await db.exec("RESET ROLE");
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims ? JSON.stringify(claims) : ""]);
  await db.exec(`SET ROLE ${role}`);
  try {
    return (await db.query(text, params)).rows;
  } finally {
    await db.exec("RESET ROLE");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}
const claimsOf = (user, extra = {}) => ({
  sub: uid(user),
  email: world.users[user].email,
  role: "authenticated",
  aud: "authenticated",
  user_metadata: { user_type: world.users[user].type, full_name: user },
  ...extra,
});

await test("(review) tally rows are written in key order, in ct_ask__finish and ct_ask_note, so two calls at once take their row locks in one order and cannot deadlock", async () => {
  await reset({ mode: "on" });
  // Every row the INSERT hands to ct_ask_tally, in the order it hands them.
  await own("create table public._ct_ask_review_log (i serial primary key, key text not null)");
  await own(`create function public._ct_ask_review_log_fn() returns trigger language plpgsql as $f$
             begin insert into public._ct_ask_review_log (key) values (new.key); return new; end $f$`);
  await own("create trigger _ct_ask_review_order before insert on public.ct_ask_tally for each row execute function public._ct_ask_review_log_fn()");
  const logged = async () => (await own("select key from public._ct_ask_review_log order by i")).map((r) => r.key);
  const sortedByDb = async (keys) =>
    (await own("select k from unnest($1::text[]) k order by k", ["{" + keys.map((k) => `"${k}"`).join(",") + "}"])).map((r) => r.k);
  try {
    const fnKeys = T.ASK_TALLY_FUNCTION_KEYS.filter((k) => !T.ASK_TALLY_DERIVED_KEYS.includes(k));
    // 32 distinct keys, sent backwards, once new rows and once over existing ones.
    const sent = [...fnKeys].slice(0, 32).reverse();
    for (const round of ["new rows", "existing rows"]) {
      await own("delete from public._ct_ask_review_log");
      await finish({ p_keys: sent, p_model: null, p_ms: 3000, p_tokens_in: 7, p_tokens_out: 9 });
      const got = await logged();
      eq(got.length, 32 + 3, `finish (${round}): one row per key`);
      eq(got, await sortedByDb(got), `finish (${round}) writes its rows in key order`);
    }
    const phone = [...T.ASK_TALLY_PHONE_KEYS].slice(0, 12).reverse();
    for (const round of ["new rows", "existing rows"]) {
      await own("delete from public._ct_ask_review_log");
      eq((await note(A, phone)).counted, 12, `note (${round})`);
      const got = await logged();
      eq(got.length, 12, `note (${round}): one row per key`);
      eq(got, await sortedByDb(got), `note (${round}) writes its rows in key order`);
    }
  } finally {
    await own("drop trigger if exists _ct_ask_review_order on public.ct_ask_tally");
    await own("drop function if exists public._ct_ask_review_log_fn()");
    await own("drop table if exists public._ct_ask_review_log");
  }
});

await test("(review) a browser console cannot add itself as a tester, write a tally key, reset or insert usage rows, or turn the ask part up", async () => {
  await reset({ mode: "testers", per_student: 2, per_day: 500 });
  const before = await snapshot();
  const asA = (text, params) => errorOf(rawAs("authenticated", claimsOf(A), text, params));
  eq((await asA("insert into public.ct_ask_testers (user_id) values ($1)", [uid(A)]))?.code, "42501", "add herself to the tester list");
  eq((await asA("insert into public.ct_ask_tally (day, key, n) values (public.custom_test__day(), 'my own words', 1)"))?.code, "42501", "a key of her own");
  eq((await asA("insert into public.ct_ask_tally (day, key, n) values ('2026-01-01', 'calls', -100000)"))?.code, "42501", "push the site's counter down");
  eq((await asA("insert into public.ct_ask_usage (user_id, day, calls) values ($1, '2000-01-01', 0)", [uid(A)]))?.code, "42501", "insert a usage row");
  eq((await asA("delete from public.ct_ask_usage"))?.code, "42501", "delete her usage rows (a fresh 20)");
  eq((await asA("update public.ct_ask_state set last_fail_class = 'x'"))?.code, "42501", "the state row");
  eq((await asA("truncate public.ct_ask_tally"))?.code, "42501", "truncate the tally");
  // app_settings belongs to an older file; whatever it answers, the ask part must not move.
  await errorOf(
    rawAs("authenticated", claimsOf(A), `update public.app_settings set value = jsonb_set(value, '{ask}', '{"mode":"on","per_student":100,"per_day":5000}') where key = 'custom_tests'`)
  );
  eq(await snapshot(), before, "nothing moved");
  eq(await begin(A), { ok: false, reason: "not_tester" }, "still not a tester");
});

await test("(review) forged and half tokens: no sub, a sub that is not an account, a student who never signed in → 28000; nothing written", async () => {
  await reset({ mode: "on" });
  const before = await snapshot();
  const half = { role: "authenticated", aud: "authenticated", user_metadata: { user_type: "student" } };
  const nobody = { ...half, sub: "00000000-0000-4000-8000-000000000001", email: "nobody@example.in" };
  for (const claims of [half, nobody, null]) {
    for (const [f, args] of [["ct_ask_status", ""], ["ct_ask_begin", ""], ["ct_ask_note", "array['phone:handoff']"]]) {
      const e = await errorOf(rawAs("authenticated", claims, `select public.${f}(${args})`));
      eq(e?.code, "28000", `${f} with ${claims ? (claims.sub ? "a sub of nobody" : "no sub") : "no claims at all"}`);
    }
  }
  eq(await snapshot(), before, "nothing written");
});

await test("(review) ct_ask__finish stays the edge function's: a student whose token claims the service role, the admin, and anon are refused", async () => {
  await reset({ mode: "on" });
  const before = await snapshot();
  const q = "select public.ct_ask__finish(null, array['ok'], 'm', 10, 1, 1)";
  eq((await errorOf(rawAs("authenticated", claimsOf(A, { role: "service_role" }), q)))?.code, "42501", "the claim is not the role");
  eq((await errorOf(call("admin", "ct_ask__finish", { p_day: null, p_keys: ["ok"], p_model: null, p_ms: null, p_tokens_in: null, p_tokens_out: null })))?.code, "42501", "the admin");
  eq((await errorOf(rawAs("anon", { role: "anon" }, q)))?.code, "42501", "anon");
  eq(await snapshot(), before, "nothing counted");
});

await test("(review) ct_ask_note from a script: 5,000 entries read as 12; odd spellings, NULLs and keys of other lists dropped; at most 120 counts a student a day", async () => {
  await reset({ mode: "on" });
  eq(await note(A, Array(5000).fill("phone:handoff")), { ok: true, counted: 12 }, "5,000 entries");
  eq(await note(A, [null, "PHONE:HANDOFF", " phone:handoff", "phone:handoff ", "phone:exam_missing:other", "phone:", "calls", "ok", "refused:off", "phone:held_back"]), { ok: true, counted: 1 }, "only the exact phone key");
  eq(await note(A, null), { ok: true, counted: 0 }, "a null list counts as a call and adds nothing");
  for (let i = 0; i < 12; i++) await note(A, Array(12).fill("phone:handoff"));
  eq(await tally(), { "phone:handoff": 12 + 7 * 12, "phone:held_back": 1 }, "ten calls a day in all: 12 + 0 + 0 then seven of 12");
  eq(await usage(A), { calls: 0, notes: 10 }, "no message counted, ten notes");
  eq(await note(A, ["phone:handoff"]), { ok: false, reason: "note_limit" });
  // A whole day of one student, as the plan bounds it (17.1): at most 10 × 12 = 120.
  await reset({ mode: "on" });
  for (let i = 0; i < 15; i++) await note(B, Array(12).fill("phone:off_topic"));
  eq(await tally(), { "phone:off_topic": T.ASK_NOTE_CALLS_MAX * T.ASK_NOTE_KEYS_MAX }, "120");
  eq((await tally())["phone:off_topic"], 120);
});

await test("(review) a tester who became a creator gets nothing from status, begin or note, and writes nothing", async () => {
  await reset({ mode: "testers" });
  const K = await account("Kabir");
  eq((await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[K].email, p_on: true })).ok, true, "added as a student");
  eq((await status(K)).on_for_me, true);
  await own("update auth.users set raw_user_meta_data = jsonb_set(raw_user_meta_data, '{user_type}', '\"creator\"') where id = $1", [uid(K)]);
  world.users[K].type = "creator";
  const before = await snapshot();
  eq(await status(K), { ok: true, mode: "testers", on_for_me: false, left: 0, stop: null }, "status");
  eq(await begin(K), { ok: false, reason: "off" }, "begin");
  eq(await note(K, ["phone:handoff"]), { ok: false, reason: "off" }, "note");
  eq(await snapshot(), before);
  eq(await call("admin", "admin_ct_ask_tester_set", { p_email: world.users[K].email, p_on: true }), { ok: false, reason: "not_student" }, "and cannot be added again");
});

await test("(review) admin_ct_ask_settings_set writes only mode, per_student and per_day: other keys sent to it never reach the row", async () => {
  await reset({ mode: "off" });
  const rowBefore = await settingsRow();
  const out = await setAsk({ mode: "testers", per_student: 5, per_day: 50, enabled: false, sharing: false, max_tests_per_day: 1, ask: { mode: "on" }, secret: "x" });
  eq(out, { mode: "testers", per_student: 5, per_day: 50 }, "the answer");
  eq(await askPart(), { mode: "testers", per_student: 5, per_day: 50 }, "the part holds exactly the three keys");
  const row = await settingsRow();
  for (const k of Object.keys(rowBefore).filter((x) => x !== "ask")) eq(row[k], rowBefore[k], `the row's ${k}`);
  eq(sortedKeys(row), sortedKeys(rowBefore), "no key added to the row");
});

await test("(review) a re-paste shuts grants someone opened by hand (anon on status, a student on finish, writes on the tally)", async () => {
  await own("grant execute on function public.ct_ask_status() to anon");
  await own("grant execute on function public.ct_ask__finish(date, text[], text, integer, integer, integer) to authenticated, public");
  await own("grant insert, update on public.ct_ask_tally to authenticated");
  await own("grant select on public.ct_ask_testers to anon");
  eq(await ownValue("select has_function_privilege('anon', 'public.ct_ask_status()', 'EXECUTE')"), true, "opened");
  const notices = await applyAsk();
  assert(notices.includes("custom tests, ask: 7 functions, 4 tables, settings part in place"), show(notices));
  eq(
    (await own(`select has_function_privilege('anon', 'public.ct_ask_status()', 'EXECUTE') as a,
                       has_function_privilege('authenticated', 'public.ct_ask__finish(date, text[], text, integer, integer, integer)', 'EXECUTE') as b,
                       has_table_privilege('authenticated', 'public.ct_ask_tally', 'INSERT, UPDATE') as c,
                       has_table_privilege('anon', 'public.ct_ask_testers', 'SELECT') as d,
                       has_function_privilege('service_role', 'public.ct_ask__finish(date, text[], text, integer, integer, integer)', 'EXECUTE') as e`))[0],
    { a: false, b: false, c: false, d: false, e: true },
    "shut again; the edge function keeps its grant"
  );
});

await world.close();

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[9] the whole migration chain, and the hardening file pasted again after this one\n");
// ═════════════════════════════════════════════════════════════════════════════

const chain = await buildFullChain({ exitIfMissing: false });
await test("every migration file in name order: this one applies on top of all the others", async () => {
  assert(chain, "the chain was built");
  const mine = chain.failed.filter((f) => f.startsWith(ASK_FILE));
  eq(mine, [], "this file failed in the chain");
  const done = await chain.tryq("select to_regprocedure('public.ct_ask_begin()') is not null as ok");
  eq(done.rows?.[0]?.ok, true, "and it is in");
});

const grantsInChain = async () =>
  (
    await chain.tryq(
      `select p.proname as name,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as authed,
              has_function_privilege('service_role', p.oid, 'EXECUTE') as service
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1::text[]) order by p.proname`,
      ["{" + SEVEN.join(",") + "}"]
    )
  ).rows;

await test("the hardening file pasted again after it: the grants are as they were, and a student still gets through", async () => {
  const before = await grantsInChain();
  eq(before.length, 7);
  for (const r of before) eq([r.anon, r.authed], [false, r.name !== "ct_ask__finish"], r.name);
  eq(before.find((r) => r.name === "ct_ask__finish").service, true);
  const notices = await chain.applyFile(HARDENING);
  assert(notices.some((n) => /^Security hardening live/.test(n)), show(notices));
  eq(await grantsInChain(), before, "untouched by the hardening file");
  await chain.applyFile(ASK_FILE);
  await chain.applyFile(HARDENING);
  eq(await grantsInChain(), before, "and again, in that order");
  await chain.tryq(`update public.app_settings set value = jsonb_set(value, '{ask,mode}', '"on"') where key = 'custom_tests'`);
  const s = await chain.mkUser("chain-student@example.in");
  const r = await chain.as(s, () => chain.tryq("select public.ct_ask_begin() as r"));
  eq(r.ok && r.rows[0].r.ok, true, `a student's message counted: ${show(r)}`);
  const anon = await chain.as("anon", () => chain.tryq("select public.ct_ask_status()"));
  eq(anon.code, "42501", "anon still refused");
  const svc = await chain.as("service", () => chain.tryq("select public.ct_ask__finish(null, array['ok'], null, 500, 10, 5) as r"));
  eq(svc.ok && svc.rows[0].r, { ok: true }, `the edge function's call: ${show(svc)}`);
});
await chain?.close();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) for (const f of failures) console.log(`  - ${f.name}: ${f.error}`);
process.exit(failed ? 1 : 0);
