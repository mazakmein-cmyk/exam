/**
 * CUSTOM TESTS — THE MIGRATION, READ AS TEXT
 *
 * Run with: node src/__tests__/custom-tests-sql.test.mjs
 *
 * custom-tests-db.test.mjs EXECUTES 20261204000000_custom_tests.sql in PGlite and
 * is the real proof of behaviour. This file covers what execution there cannot
 * see, and runs on a machine without PGlite:
 *
 *   - It touches nothing that exists. No ALTER, DROP or CREATE of a trigger,
 *     policy, index or column on a table it does not own; no existing function
 *     redefined; no write outside its own tables but the settings row; no row
 *     lock on anything but its own rows.
 *   - Who may call what: every function SECURITY DEFINER with a pinned
 *     search_path, every REVOKE naming PUBLIC, anon and authenticated (see
 *     revokes-name-the-roles.test.mjs), anon granted exactly the bank and the
 *     share landing, the internal helpers granted to no browser role.
 *   - The answer key: no SETOF parsed_questions, no q.*, and correct_answer /
 *     answer_hint only where they are allowed to be.
 *   - PGlite is PostgreSQL 19, production 17, the floor this project writes for
 *     15: newer syntax is refused here by name. The file is pasted by hand in
 *     one go: no transaction statements, balanced dollar quotes, every CREATE
 *     safe to run twice, NOTIFY pgrst last.
 *   - The contract's names: every function of docs/custom-tests-contract.md
 *     section 3 with exactly its argument names (PostgREST matches on them).
 */

import { existsSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e.message}`);
    failed++;
    failures.push({ name, error: e.message });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

const FILE = "supabase/migrations/20261204000000_custom_tests.sql";

console.log("\nCUSTOM TESTS — THE MIGRATION AS TEXT\n");

if (!existsSync(resolve(ROOT, FILE))) {
  console.log(`  ❌ ${FILE} does not exist — nothing else here can run`);
  process.exit(1);
}

// Files on this checkout are CRLF or LF per file; every pattern below is LF.
const RAW = readFileSync(resolve(ROOT, FILE), "utf8");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const SQL = RAW.replace(/\r\n/g, "\n");
// Comments stripped (whole-line and trailing), so prose describing a rule can
// neither satisfy nor trip it. A test below proves no string literal holds "--".
const CODE = SQL.replace(/--[^\n]*/g, "");
const flat = (s) => s.replace(/\s+/g, " ").trim();

/** Every function the file defines: name, header (up to AS $$) and body. */
const FUNCTIONS = [];
for (const m of CODE.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_0-9]+)\s*\(/g)) {
  const open = CODE.indexOf("AS $$", m.index);
  const end = CODE.indexOf("\n$$;", open + 5);
  assert(open > m.index && end > open, `${m[1]}: could not find its $$ body`);
  FUNCTIONS.push({ name: m[1], start: m.index, header: CODE.slice(m.index, open), body: CODE.slice(open + 5, end) });
}
const fn = (name) => {
  const f = FUNCTIONS.find((x) => x.name === name);
  assert(f, `${name} is not defined`);
  return f;
};
const DEFINED = FUNCTIONS.map((f) => f.name);
const OWN_TABLES = ["custom_tests", "custom_test_attempts", "custom_test_quota"];

/** A TEXT[] literal assigned to `name` inside a block, as a list. */
function arrayLiteral(block, name) {
  const m = new RegExp(`${name}\\s+TEXT\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];`).exec(block);
  assert(m, `no ${name} list`);
  return [...m[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]);
}
const GRANTS = CODE.slice(CODE.indexOf("DO $grants$"), CODE.indexOf("$grants$;", CODE.indexOf("DO $grants$") + 11));
const CHECK = CODE.slice(CODE.indexOf("DO $check$"), CODE.indexOf("$check$;", CODE.indexOf("DO $check$") + 10));

// Written out from docs/custom-tests-contract.md section 3, not read from the
// migration. Optional trailing arguments carry DEFAULTs so a call that leaves
// them out still resolves.
const CONTRACT = {
  custom_test_bank: "",
  custom_test_tree: "p_scope jsonb",
  custom_test_questions: "p_scope jsonb, p_page integer DEFAULT 1, p_page_size integer DEFAULT 20, p_ids uuid[] DEFAULT NULL",
  custom_test_create: "p_test jsonb",
  custom_test_create_from_attempt:
    "p_attempt_id uuid, p_which text DEFAULT 'wrong', p_name text DEFAULT NULL, p_mode text DEFAULT 'practice', p_client_token uuid DEFAULT NULL, p_start boolean DEFAULT false",
  custom_test_list: "",
  custom_test_get: "p_test_id uuid",
  custom_test_update: "p_test_id uuid, p_patch jsonb",
  custom_test_delete: "p_test_id uuid",
  custom_test_delete_many: "p_test_ids uuid[]",
  custom_test_start: "p_test_id uuid, p_attempt_id uuid DEFAULT NULL",
  custom_test_save: "p_attempt_id uuid, p_patch jsonb",
  // p_from_index: added in review (the section the screen is leaving, so a
  // retried call cannot skip a section); the contract doc is to follow.
  custom_test_next_section: "p_attempt_id uuid, p_patch jsonb, p_from_index integer DEFAULT NULL",
  custom_test_check: "p_attempt_id uuid, p_question_id uuid, p_answer jsonb, p_seconds integer DEFAULT NULL",
  custom_test_submit: "p_attempt_id uuid, p_patch jsonb DEFAULT NULL",
  custom_test_result: "p_attempt_id uuid",
  custom_test_share: "p_test_id uuid, p_enable boolean",
  custom_test_shared: "p_code text",
  custom_test_accept: "p_code text",
  admin_custom_test_settings_set: "p_settings jsonb",
  admin_custom_test_stats: "",
};
const ANON = ["custom_test_bank", "custom_test_shared"];
const PUBLIC_RPCS = Object.keys(CONTRACT);
const INTERNAL = DEFINED.filter((n) => n.startsWith("custom_test__"));

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] One paste into the SQL editor");

test("the file has no byte-order mark and reads the same with CRLF or LF line endings", () => {
  assert(RAW.charCodeAt(0) !== 0xfeff, "starts with a byte-order mark");
  assert(!SQL.includes("\r"), "a carriage return survives CRLF normalisation");
});

test("plain ASCII outside the comments, and no invisible character anywhere: a pasted file shows what it does", () => {
  // The name cleaner's classes name each code point as a regex escape
  // (\u200B), never as the character itself: an invisible character in the
  // SQL editor cannot be seen, reviewed or reliably copied, and a U+2028
  // pasted into some editors breaks the line in two.
  const hidden = [...SQL].map((ch, i) => [ch, i]).filter(([ch]) => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(ch) && ch !== "\n" && ch !== "\t");
  assert(hidden.length === 0, `invisible characters: ${hidden.slice(0, 5).map(([ch, i]) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")} at line ${SQL.slice(0, i).split("\n").length}`).join(", ")}`);
  const wide = [...CODE].filter((ch) => ch.codePointAt(0) > 0x7e);
  assert(wide.length === 0, `non-ASCII in the SQL itself: ${[...new Set(wide)].join(" ")}`);
  assert(/'\[\\s\\u200C\\u200D/.test(fn("custom_test__clean_name").body), "the name cleaner's classes are written as \\u escapes");
});

test("no transaction statements and no psql meta-commands", () => {
  assert(!/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im.test(CODE), "a top-level transaction statement");
  assert(!/^\s*\\/m.test(CODE), "a psql backslash command");
});

test("every dollar quote is closed, and stripping comments cut no string literal in half", () => {
  const tags = {};
  for (const m of CODE.matchAll(/\$([a-z_]*)\$/g)) tags[m[1]] = (tags[m[1]] || 0) + 1;
  const odd = Object.entries(tags).filter(([, n]) => n % 2).map(([t]) => `$${t}$`);
  assert(odd.length === 0, `unbalanced ${odd.join(", ")}`);
  for (const tag of ["", "grants", "check", "q"]) assert(tags[tag] >= 2, `the $${tag}$ block is missing`);
  assert((CODE.match(/'/g) ?? []).length % 2 === 0, "an odd number of quotes after stripping comments — a string literal contained \"--\"");
});

test("every CREATE is IF NOT EXISTS or OR REPLACE; every policy is dropped before it is created; the settings row never overwrites", () => {
  const bare = [...CODE.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX|FUNCTION|VIEW|EXTENSION|TYPE|SEQUENCE) (?!IF NOT EXISTS)/g)];
  assert(bare.length === 0, bare.map((m) => m[0]).join(", "));
  const policies = [...CODE.matchAll(/CREATE POLICY "([^"]+)" ON (public\.[a-z_]+)/g)];
  assert(policies.length === 3, `expected one SELECT policy per table, found ${policies.length}`);
  for (const m of policies) {
    const drop = CODE.indexOf(`DROP POLICY IF EXISTS "${m[1]}" ON ${m[2]};`);
    assert(drop !== -1 && drop < m.index, `policy "${m[1]}" is not dropped before it is created`);
  }
  const insert = /INSERT INTO public\.app_settings \(key, value\)\s+VALUES \('custom_tests', '([^']+)'::jsonb\)\s+ON CONFLICT \(key\) DO NOTHING;/.exec(CODE);
  assert(insert, "the settings row is inserted once, ON CONFLICT DO NOTHING, so a re-paste never undoes the admin");
  const value = JSON.parse(insert[1]);
  assert(
    JSON.stringify(value) === JSON.stringify({ enabled: true, sharing: true, max_questions: 100, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 }),
    `the settings row is not the contract's: ${insert[1]}`
  );
});

test("NOTIFY pgrst is the last statement, after the self-check", () => {
  assert(CODE.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';"), "the file must end with NOTIFY pgrst, 'reload schema';");
  assert(CODE.indexOf("DO $check$") < CODE.lastIndexOf("NOTIFY pgrst"), "the self-check runs before the reload");
});

test("the header says what the file is, what it requires, that it changes nothing that exists, and how to check it", () => {
  const header = SQL.slice(0, SQL.indexOf("DO $$"));
  for (const file of [
    "20260828000000_exam_analytics_summary.sql",
    "20260843000000_marks_scored_in_db.sql",
    "20260918000000_app_settings_paper_year_max.sql",
    "20261129000000_question_topics.sql",
    "20261202000000_exam_groups.sql",
  ]) {
    assert(header.includes(file), `the header does not name ${file}`);
    assert(existsSync(resolve(ROOT, "supabase/migrations", file)), `${file} is named but not in the repository`);
  }
  for (const heading of ["WHAT THIS ADDS", "WHAT IT TOUCHES", "REQUIRES", "HOW TO CHECK IT WORKED"]) {
    assert(header.includes(heading), `the header has no "${heading}"`);
  }
  for (const piece of ["grade_mock_answer", "mock_has_answer", "app_settings", "syllabus_nodes", "exam_groups_admin_gate"]) {
    assert(CODE.slice(0, CODE.indexOf("CREATE TABLE")).includes(piece), `the opening block does not stop a paste without ${piece}`);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] Postgres 15 — what PGlite (19) would accept without a word");

const NEWER = [
  [/\bCREATE\s+OR\s+REPLACE\s+TRIGGER\b/i, "CREATE OR REPLACE TRIGGER (14+)"],
  [/\bany_value\s*\(/i, "any_value() (16)"],
  [/\bjson_(array|object|arrayagg|objectagg|scalar|serialize|table|query|exists|value)\s*\(/i, "SQL/JSON constructors and queries (16/17)"],
  [/\bIS\s+(NOT\s+)?JSON\b/i, "IS JSON (16)"],
  [/\bpg_input_(is_valid|error_info)\s*\(/i, "pg_input_is_valid() (16)"],
  [/\barray_(sample|shuffle|reverse|sort)\s*\(/i, "array_sample/shuffle (16), array_reverse/sort (18)"],
  [/\bdate_(add|subtract)\s*\(/i, "date_add/date_subtract (16)"],
  [/\bSYSTEM_USER\b/i, "SYSTEM_USER (16)"],
  [/\bWITH\s+INHERIT\b/i, "GRANT ... WITH INHERIT (16)"],
  [/\b\d+_\d+\b/, "underscores in numeric literals (16)"],
  [/\b0[xob][0-9a-f]+\b/i, "non-decimal integer literals (16)"],
  [/\bMERGE\s+INTO\b/i, "MERGE (15, and its RETURNING is 17)"],
  [/\bmerge_action\s*\(/i, "merge_action() (17)"],
  [/\bJSON_TABLE\b/i, "JSON_TABLE (17)"],
  [/\brandom\s*\(\s*[^)\s]/i, "random(min, max) (17)"],
  [/\buuid_extract_\w+\s*\(/i, "uuid_extract_* (17)"],
  [/\bto_(bin|oct)\s*\(/i, "to_bin/to_oct (17)"],
  [/\buuidv[47]\s*\(/i, "uuidv4/uuidv7 (18)"],
  [/\bcasefold\s*\(/i, "casefold() (18)"],
  [/\bcrc32c?\s*\(/i, "crc32 (18)"],
  [/\bRETURNING\s+(OLD|NEW)\./i, "RETURNING OLD/NEW (18)"],
  [/\bNULLS\s+NOT\s+DISTINCT\b/i, "UNIQUE NULLS NOT DISTINCT (15 is fine, but the contract's (user_id, client_token) wants NULLs distinct)"],
  [/\bjsonb_strip_nulls\s*\([^)]*,/i, "jsonb_strip_nulls(x, strip_in_arrays) (18)"],
];

test(`no syntax or built-in newer than PostgreSQL 15 (${NEWER.length} patterns)`, () => {
  const found = [];
  for (const [re, what] of NEWER) {
    const m = re.exec(CODE);
    if (m) found.push(`${what} — "${m[0].slice(0, 60)}"`);
  }
  assert(found.length === 0, found.join("\n       "));
});

test("no extension, no pgcrypto, no new schema, no role, no type", () => {
  assert(!/CREATE EXTENSION/i.test(CODE), "an extension");
  assert(!/\b(gen_random_bytes|crypt|digest|hmac|gen_salt)\s*\(/i.test(CODE), "a pgcrypto function: share codes come from gen_random_uuid()");
  assert(/gen_random_uuid\(\)/.test(fn("custom_test__new_code").body), "the share code is derived from gen_random_uuid()");
  assert(!/CREATE SCHEMA|CREATE ROLE|ALTER ROLE|CREATE TYPE/i.test(CODE), "a schema, role or type");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] It touches nothing that exists");

test("every ALTER, trigger, policy, index and column is on one of its own three tables", () => {
  const wrong = [];
  const on = (re, what) => {
    for (const m of CODE.matchAll(re)) if (!OWN_TABLES.includes(m[1])) wrong.push(`${what} on ${m[1]}`);
  };
  on(/ALTER TABLE (?:IF EXISTS )?public\.([a-z_]+)/g, "ALTER TABLE");
  on(/CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?[a-z_]+\s+ON public\.([a-z_]+)/g, "an index");
  on(/(?:CREATE|DROP) POLICY [^;]*? ON public\.([a-z_]+)/g, "a policy");
  on(/(?:CREATE|DROP) TRIGGER [^;]*? ON public\.([a-z_]+)/g, "a trigger");
  on(/(?:REVOKE|GRANT) [A-Z, ]+ ON TABLE public\.([a-z_]+)/g, "a table grant");
  assert(!/\bADD COLUMN\b/i.test(CODE) || [...CODE.matchAll(/ALTER TABLE public\.([a-z_]+)\s+ADD COLUMN/g)].every((m) => OWN_TABLES.includes(m[1])), "a column added to another table");
  assert(!/CREATE TRIGGER/i.test(CODE), "a trigger at all: nothing here may run on another table's writes");
  assert(!/\bDROP (TABLE|VIEW|INDEX|TRIGGER|COLUMN)\b/i.test(CODE), "a DROP of anything but its own policies and its own older function signatures");
  // The one DROP FUNCTION allowed: an OLDER signature of one of its own
  // functions, dropped right before the new one is created, so a re-paste
  // over the first paste leaves no overload. Never a live signature. A
  // browser-facing one may only have grown optional arguments at the end, so
  // every caller of the older signature is still served by the new one.
  const drops = [...CODE.matchAll(/\bDROP FUNCTION\b([^;]*);/gi)];
  for (const d of drops) {
    const m = /^ IF EXISTS public\.(custom_test_[a-z_]+)\(([^)]*)\)$/.exec(d[1]);
    assert(m, `a DROP FUNCTION that is not IF EXISTS of an own function: ${flat(d[0])}`);
    const after = CODE.slice(d.index);
    const create = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${m[1]}\\(([^)]*)\\)`).exec(after);
    assert(create && after.slice(0, create.index).trim() === d[0].trim(), `${m[1]}: the DROP is not right before its CREATE`);
    const args = create[1].split(",").map((a) => a.trim());
    const types = args.map((a) => a.split(/\s+/)[1]).join(", ");
    assert(flat(m[2]) !== types, `${m[1]}(${m[2]}) drops the signature the file creates`);
    if (!m[1].startsWith("custom_test__")) {
      const old = m[2].split(",").map((t) => t.trim());
      const extends_ = old.every((t, i) => args[i] && args[i].split(/\s+/)[1] === t);
      const optional = args.slice(old.length).every((a) => /\bDEFAULT\b/.test(a));
      assert(extends_ && optional && args.length > old.length, `${m[1]}: an RPC's new signature must be the old one plus optional trailing arguments`);
    }
  }
  assert(!/CREATE (OR REPLACE )?VIEW/i.test(CODE), "a view");
  assert(wrong.length === 0, wrong.join(", "));
});

test("it defines only its own functions — never redefines one that exists", () => {
  const foreign = DEFINED.filter((n) => !/^(custom_test_|admin_custom_test_)/.test(n));
  assert(foreign.length === 0, `redefines: ${foreign.join(", ")}`);
  assert(new Set(DEFINED).size === DEFINED.length, "a function is defined twice (an overload PostgREST cannot choose between)");
  assert(!/ALTER FUNCTION/i.test(CODE), "ALTER FUNCTION");
});

test("it writes only its own tables, plus the settings row (on paste and from the admin setter)", () => {
  const wrong = [];
  for (const m of CODE.matchAll(/\b(INSERT INTO|UPDATE|DELETE FROM)\s+public\.([a-z_]+)/g)) {
    if (OWN_TABLES.includes(m[2])) continue;
    if (m[2] === "app_settings") continue;
    wrong.push(`${m[1]} ${m[2]}`);
  }
  assert(wrong.length === 0, `writes: ${wrong.join(", ")}`);
  const settingsWriters = FUNCTIONS.filter((f) => /\b(INSERT INTO|UPDATE)\s+public\.app_settings/.test(f.body)).map((f) => f.name);
  assert(JSON.stringify(settingsWriters) === JSON.stringify(["admin_custom_test_settings_set"]), `app_settings written by: ${settingsWriters.join(", ")}`);
  assert(!/\b(INSERT INTO|UPDATE|DELETE FROM)\s+public\.(attempts|responses)\b/.test(CODE), "a custom sitting written into attempts or responses");
});

test("row locks only on its own rows: never FOR UPDATE / FOR SHARE on exams, sections, parsed_questions or anything else", () => {
  const wrong = [];
  for (const m of CODE.matchAll(/FROM public\.([a-z_]+)[^;]*?\bFOR (NO KEY UPDATE|UPDATE|SHARE|KEY SHARE)\b/g)) {
    // The locking clause belongs to the nearest FROM before it.
    const stmt = m[0];
    const last = [...stmt.matchAll(/FROM public\.([a-z_]+)/g)].at(-1)[1];
    if (!OWN_TABLES.includes(last)) wrong.push(`${m[2]} on ${last}`);
    if (/JOIN public\.(?!custom_test)/.test(stmt.slice(stmt.lastIndexOf("FROM public.")))) wrong.push(`${m[2]} over a join to another table`);
  }
  assert(wrong.length === 0, wrong.join(", "));
  assert([...CODE.matchAll(/\bFOR (NO KEY UPDATE|UPDATE)\b/g)].length >= 5, "the locks this file relies on are not where expected");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] Who may call what");

test("every function is SECURITY DEFINER with SET search_path = public", () => {
  const loose = FUNCTIONS.filter((f) => !/\bSECURITY DEFINER\b/.test(f.header) || !/\bSET search_path = public\b/.test(f.header)).map((f) => f.name);
  assert(loose.length === 0, loose.join(", "));
});

test("every REVOKE EXECUTE names PUBLIC, anon and authenticated", () => {
  // The same regex revokes-name-the-roles.test.mjs runs, over the raw text.
  const revokes = SQL.match(/REVOKE EXECUTE ON FUNCTION[\s\S]*?;/g) ?? [];
  assert(revokes.length > 0, "no REVOKE EXECUTE at all");
  for (const r of revokes) {
    const tail = r.replace(/\s+/g, " ").split("FROM").pop() ?? "";
    assert(/PUBLIC/.test(tail) && /anon/.test(tail) && /authenticated/.test(tail), `a revoke that names too few roles: ${flat(r).slice(0, 100)}`);
  }
});

test("the grants block: driven off pg_proc, roles checked first, one revoke for all three, then the grants back", () => {
  assert(/FROM pg_proc p\s+JOIN pg_namespace n ON n\.oid = p\.pronamespace\s+WHERE n\.nspname = 'public'\s+AND p\.proname = ANY\(v_internal \|\| v_authed \|\| v_public\)/.test(GRANTS), "not driven off pg_proc");
  assert(/pg_get_function_identity_arguments\(p\.oid\)/.test(GRANTS), "signatures come from the database");
  assert(/rolname = 'anon'\)\s+INTO v_has_anon/.test(GRANTS) && /rolname = 'authenticated'\)\s+INTO v_has_auth/.test(GRANTS), "a REVOKE naming a missing role aborts the paste");
  const f = flat(GRANTS);
  assert(f.includes("EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', r.proname, r.args);"), "the revoke");
  assert(f.includes("IF NOT r.internal THEN EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated', r.proname, r.args);"), "authenticated back for the RPCs only");
  assert(f.includes("IF r.anon_too THEN EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO anon', r.proname, r.args);"), "anon back for the two public ones only");
  assert((GRANTS.match(/GRANT EXECUTE/g) ?? []).length === 2, "exactly two GRANT statements");
});

test("anon is granted exactly custom_test_bank and custom_test_shared; internal helpers are granted to nobody", () => {
  const internal = arrayLiteral(GRANTS, "v_internal");
  const authed = arrayLiteral(GRANTS, "v_authed");
  const pub = arrayLiteral(GRANTS, "v_public");
  assert(JSON.stringify(pub) === JSON.stringify(ANON), `anon list: ${pub.join(", ")}`);
  assert(JSON.stringify([...internal].sort()) === JSON.stringify([...INTERNAL].sort()), `internal list vs the custom_test__ functions defined:\n       list: ${internal.sort().join(", ")}\n       defined: ${INTERNAL.sort().join(", ")}`);
  assert(internal.every((n) => n.startsWith("custom_test__")), "an RPC in the internal list");
  assert(JSON.stringify([...authed, ...pub].sort()) === JSON.stringify([...PUBLIC_RPCS].sort()), `RPC lists vs the contract: ${[...authed, ...pub].sort().join(", ")}`);
  const all = [...internal, ...authed, ...pub];
  assert(new Set(all).size === all.length, "a function in two lists");
  const unaccounted = DEFINED.filter((n) => !all.includes(n));
  assert(unaccounted.length === 0, `defined but never locked down (Supabase grants it to anon by default): ${unaccounted.join(", ")}`);
});

test("the self-check uses the same three lists, and checks grants, policies, table privileges and the settings row", () => {
  for (const list of ["v_internal", "v_authed", "v_public"]) {
    assert(JSON.stringify(arrayLiteral(CHECK, list)) === JSON.stringify(arrayLiteral(GRANTS, list)), `${list} differs between the grants block and the self-check`);
  }
  for (const [needle, what] of [
    [/has_function_privilege\('anon', r\.fnoid, 'EXECUTE'\)/, "anon's EXECUTE, by oid"],
    [/has_function_privilege\('authenticated', r\.fnoid, 'EXECUTE'\)/, "authenticated's EXECUTE, by oid"],
    [/relrowsecurity/, "row level security"],
    [/cmd = 'SELECT'/, "the SELECT policy"],
    [/cmd <> 'SELECT'/, "no write policy"],
    [/has_table_privilege\('authenticated', 'public\.' \|\| v_t, 'INSERT'\)/, "no browser write"],
    [/WHERE key = 'custom_tests'/, "the settings row"],
    [/RAISE EXCEPTION 'custom tests: %'/, "a raise when anything is wrong"],
    [/RAISE NOTICE 'custom tests: % functions, 3 tables, settings row in place'/, "the closing notice"],
    [/jsonb_build_object\('sub', gen_random_uuid\(\), 'role', 'authenticated'\)::text, true\);\s+BEGIN\s+PERFORM public\.custom_test__gate\(\);\s+v_wrong := v_wrong \|\| [^;]+;\s+EXCEPTION WHEN invalid_authorization_specification THEN/, "the gate, run with a token whose account does not exist"],
    [/PERFORM set_config\('request\.jwt\.claims', coalesce\(v_claims, ''\), true\);/, "the token put back after the gate's run"],
  ]) {
    assert(needle.test(CHECK), `the self-check does not check ${what}`);
  }
  assert(!/has_function_privilege\([^)]*v_sig/.test(CHECK) && !/has_function_privilege\('[a-z]+', '/.test(CHECK), "privileges are checked by oid, never by a rendered signature");
});

test("the tables: RLS on, browser writes revoked, anon revoked, service_role kept", () => {
  for (const t of OWN_TABLES) {
    assert(CODE.includes(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`), `RLS on ${t}`);
    assert(CODE.includes(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated;`), `${t}: the revoke names anon and authenticated`);
    assert(CODE.includes(`GRANT SELECT ON TABLE public.${t} TO authenticated;`), `${t}: students read their own rows`);
    assert(!new RegExp(`GRANT [A-Z, ]*(INSERT|UPDATE|DELETE|ALL)[A-Z, ]* ON TABLE public\\.${t} TO (anon|authenticated)`).test(CODE), `${t}: a write grant to a browser role`);
    assert(new RegExp(`CREATE POLICY "[^"]+" ON public\\.${t}\\s+FOR SELECT TO authenticated USING \\(user_id = \\(SELECT auth\\.uid\\(\\)\\)\\);`).test(CODE), `${t}: one SELECT policy on the caller's own rows`);
  }
});

test("every student RPC opens with the gate, and the gate checks signed in, then student, then switched on", () => {
  const gate = flat(fn("custom_test__gate").body);
  // Signed in = a token AND an account that still exists: a token outlives a
  // deleted account, and its writes would fail on the user_id foreign key.
  const signedIn = gate.indexOf("IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = auth.uid()) THEN RAISE EXCEPTION 'Sign in to use custom tests.' USING ERRCODE = '28000';");
  const student = gate.indexOf("IF coalesce(auth.jwt() -> 'user_metadata' ->> 'user_type', '') <> 'student' THEN RETURN public.custom_test__no('not_student');");
  const enabled = gate.indexOf("IF NOT (public.custom_test__settings() ->> 'enabled')::boolean THEN RETURN public.custom_test__no('not_enabled');");
  assert(signedIn !== -1 && student > signedIn && enabled > student, "the gate's three checks, in the contract's order");
  const late = [];
  for (const name of PUBLIC_RPCS.filter((n) => !ANON.includes(n) && !n.startsWith("admin_"))) {
    const body = fn(name).body;
    const begin = body.search(/^BEGIN$/m);
    assert(begin !== -1, `${name}: no top-level BEGIN`);
    if (!flat(body.slice(begin + 5)).startsWith("v_no := public.custom_test__gate(); IF v_no IS NOT NULL THEN RETURN v_no; END IF;")) late.push(name);
  }
  assert(late.length === 0, `the first statement is not the gate: ${late.join(", ")}`);
  for (const name of ["admin_custom_test_settings_set", "admin_custom_test_stats"]) {
    const body = fn(name).body;
    assert(flat(body.slice(body.search(/^BEGIN$/m) + 5)).startsWith("PERFORM public.exam_groups_admin_gate();"), `${name} does not open with the console's admin gate`);
  }
});

test("the two anon functions only read: STABLE, and no INSERT, UPDATE or DELETE", () => {
  for (const name of ANON) {
    assert(/\bSTABLE\b/.test(fn(name).header), `${name} must be STABLE`);
    assert(!/\b(INSERT|UPDATE|DELETE)\b/.test(fn(name).body), `${name} writes`);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] The answer key and the bank");

test("no SETOF parsed_questions, no parsed_questions row type, no q.* — a question goes out as named columns", () => {
  assert(!/SETOF\s+(public\.)?parsed_questions\b/i.test(CODE), "SETOF parsed_questions");
  assert(!/RETURNS\s+(public\.)?parsed_questions\b/i.test(CODE), "RETURNS parsed_questions");
  assert(!/parsed_questions%ROWTYPE/i.test(CODE), "a parsed_questions row variable");
  assert(!/\bq\.\*/.test(CODE), "q.*");
  assert(!/\bSELECT\s+\*\s+FROM\s+public\.parsed_questions\b/i.test(CODE), "SELECT * FROM parsed_questions");
  assert(!/parsed_questions_student/.test(CODE), "the student view is the mock runner's; nothing here reads or changes it");
});

const KEY_READERS = ["custom_test__bank", "custom_test__keys"];
const KEY_SENDERS = ["custom_test_check", "custom_test_result"];
test(`correct_answer appears only in ${[...KEY_READERS, ...KEY_SENDERS].join(", ")}; answer_hint in no code at all`, () => {
  const where = FUNCTIONS.filter((f) => /correct_answer/.test(f.header + f.body)).map((f) => f.name).sort();
  assert(JSON.stringify(where) === JSON.stringify([...KEY_READERS, ...KEY_SENDERS].sort()), `correct_answer in: ${where.join(", ")}`);
  const outside = FUNCTIONS.reduce((s, f) => s.replace(f.header + "AS $$" + f.body, ""), CODE);
  assert(!/correct_answer/.test(outside), "correct_answer outside a function");
  assert(!/answer_hint/.test(CODE), "answer_hint is a second key channel (20260832000000) and must never be read");
  // The two readers: the bank only tests that a key exists; keys reads it for
  // the grader and the two places that may show it.
  assert(/public\.mock_has_answer\(q\.correct_answer\)/.test(fn("custom_test__bank").body), "the bank tests for a key with mock_has_answer");
  assert(/SELECT b\.id, q\.correct_answer\s+FROM public\.custom_test__bank\(/.test(fn("custom_test__keys").body), "keys reads only what the bank admits");
  const keyCallers = FUNCTIONS.filter((f) => /custom_test__keys\(/.test(f.body)).map((f) => f.name).sort();
  assert(
    JSON.stringify(keyCallers) === JSON.stringify(["custom_test__file", "custom_test__payload", "custom_test_check", "custom_test_result"].sort()),
    `the key is read by: ${keyCallers.join(", ")}`
  );
  assert(/IF v_att\.mode = 'practice' THEN/.test(fn("custom_test__payload").body), "the payload adds a key only in practice mode");
  assert(/WHERE e\.value ->> 'x' = 'true'/.test(fn("custom_test__payload").body), "…and only on a checked answer");
  assert(/IF v_att\.submitted_at IS NULL THEN\s+RETURN public\.custom_test__no\('not_found'\);/.test(fn("custom_test_result").body), "the review is only for a graded sitting");
});

test("the bank predicate lives in one function, and every reader of parsed_questions goes through it", () => {
  const readers = FUNCTIONS.filter((f) => /public\.parsed_questions\b/.test(f.body)).map((f) => f.name).sort();
  assert(
    JSON.stringify(readers) === JSON.stringify(["custom_test__bank", "custom_test__cards", "custom_test__fingerprints", "custom_test__keys"]),
    `parsed_questions is read by: ${readers.join(", ")}`
  );
  for (const name of ["custom_test__cards", "custom_test__keys"]) {
    assert(/FROM public\.custom_test__bank\(p_language, NULL, coalesce\(p_ids, '\{\}'::uuid\[\]\)\) b\s+JOIN public\.parsed_questions q ON q\.id = b\.id/.test(fn(name).body), `${name} must start from the bank`);
  }
  const bank = flat(fn("custom_test__bank").body);
  for (const [rule, text] of [
    ["published", "WHERE e.is_published = true"],
    ["a published language", "s.language = ANY (coalesce(nullif(e.published_languages, '{}'::text[]), ARRAY['en']::text[]))"],
    ["the language asked", "AND ($1 IS NULL OR s.language = $1)"],
    ["not excluded", "AND q.is_excluded = false"],
    ["some content", "AND (btrim(coalesce(q.text, '')) <> '' OR btrim(coalesce(q.image_url, '')) <> '' OR coalesce(cardinality(q.image_urls), 0) > 0)"],
    ["a key", "AND public.mock_has_answer(q.correct_answer)"],
    ["a gradable kind", "AND kind.family IS NOT NULL"],
    ["not the junk bucket", "AND NOT coalesce(tp.norm_key = public.syllabus_norm_key('Not a Real Question') AND ch.norm_key = public.syllabus_norm_key('Unclassified'), false)"],
    ["walks exams -> sections -> questions", "FROM public.exams e CROSS JOIN LATERAL ( SELECT coalesce(nullif(public.exam_group_key(e.exam_category), ''), 'others') AS key ) cat JOIN public.sections s ON s.exam_id = e.id JOIN public.parsed_questions q ON q.section_id = s.id"],
    ["planned with the real arguments", "RETURN QUERY EXECUTE $q$"],
    ["arguments as parameters only", "$q$ USING p_language, p_categories, p_ids;"],
  ]) {
    assert(bank.includes(text), `the bank predicate is missing "${rule}"`);
  }
  // The reserved names of the topic tagger's bucket, read from the tagger itself.
  const classify = read("supabase/functions/topic-tagger/classify.ts");
  assert(/RESERVED_CHAPTER = "Unclassified"/.test(classify) && /RESERVED_TOPIC = "Not a Real Question"/.test(classify), "the tagger's reserved names changed — update the bank's junk rule");
  assert(!/\|\|\s*p_(language|categories|ids)/.test(fn("custom_test__bank").body), "an argument concatenated into the dynamic SQL");
});

test("dynamic SQL lives in the bank alone: one constant statement, its arguments passed as parameters", () => {
  // Any other EXECUTE would be a second place where a caller's text might
  // become statement text; the grants block's EXECUTEs format catalog names
  // only and are pinned on their own above.
  const dynamic = FUNCTIONS.filter((f) => /\bEXECUTE\b/.test(f.body)).map((f) => f.name);
  assert(JSON.stringify(dynamic) === JSON.stringify(["custom_test__bank"]), `EXECUTE in: ${dynamic.join(", ")}`);
  const body = fn("custom_test__bank").body;
  assert((body.match(/\bEXECUTE\b/g) ?? []).length === 1, "more than one EXECUTE in the bank");
  const m = /RETURN QUERY EXECUTE \$q\$([\s\S]*?)\$q\$ USING p_language, p_categories, p_ids;/.exec(body);
  assert(m, "the bank's statement is not a dollar-quoted constant followed by USING");
  assert(!/p_(language|categories|ids)/.test(m[1]), "an argument named inside the statement text: only $1, $2, $3 may stand for them");
  assert(!/\b(format|quote_ident|quote_literal|quote_nullable|concat)\s*\(/i.test(body), "the bank builds text");
});

test("every relation a function names is schema-qualified, so a temp table of the same name is never read", () => {
  // pg_temp is searched before public for relations, even under
  // search_path = public. custom-tests-sql-attack.test.mjs proves it on the
  // paths it walks; this covers every function, walked or not.
  const RELATIONS = [
    "exams", "sections", "parsed_questions", "syllabus_nodes", "exam_categories", "exam_groups", "profiles",
    "attempts", "responses", "app_settings", "users", ...OWN_TABLES,
  ];
  const bare = [];
  for (const f of FUNCTIONS) {
    for (const m of f.body.matchAll(/\b(FROM|JOIN|INTO|UPDATE|TABLE)\s+([A-Za-z_][A-Za-z_0-9]*)(\.)?/g)) {
      if (!m[3] && RELATIONS.includes(m[2])) bare.push(`${f.name}: ${m[1]} ${m[2]}`);
    }
    for (const m of f.body.matchAll(/\b(v_[a-z_]+|p_[a-z_]+)\s+([a-z_]+)(\.)?([a-z_]+)?;/g)) {
      if (!m[3] && RELATIONS.includes(m[2])) bare.push(`${f.name}: a variable of row type ${m[2]}`);
    }
  }
  assert(bare.length === 0, bare.join(", "));
});

test("the browser can send a, t, m, v and nothing else; k and x are written only by the server", () => {
  const entry = fn("custom_test__entry").body;
  const keys = [...entry.matchAll(/jsonb_build_object\('([a-z])'/g)].map((m) => m[1]).sort();
  assert(JSON.stringify(keys) === JSON.stringify(["a", "m", "t", "v"]), `custom_test__entry builds: ${keys.join(", ")}`);
  const writers = FUNCTIONS.filter((f) => /'k', |'x', true/.test(f.body)).map((f) => f.name).sort();
  assert(JSON.stringify(writers) === JSON.stringify(["custom_test__file", "custom_test_check"]), `k / x written by: ${writers.join(", ")}`);
  assert(/LIMIT 300/.test(fn("custom_test__merge").body), "more than 300 entries are dropped");
  assert(/->> 'x', 'false'\) <> 'true'/.test(fn("custom_test__merge").body), "a checked answer is locked");
  assert(/length\(p::text\) <= 2000/.test(fn("custom_test__answer_ok").body), "values over 2,000 characters are dropped");
});

test("a retried create cannot make two: the token is looked up under a per-student lock before anything is written", () => {
  for (const name of ["custom_test_create", "custom_test_create_from_attempt"]) {
    const body = fn(name).body;
    const lock = body.indexOf("PERFORM pg_advisory_xact_lock(hashtextextended('custom_tests:' || v_uid::text, 0));");
    const lookup = body.indexOf("client_token =");
    const insert = body.indexOf("INSERT INTO public.custom_tests");
    assert(lock !== -1 && lookup > lock && insert > lookup, `${name}: lock, then token lookup, then insert`);
  }
  assert(/CONSTRAINT custom_tests_client_token_key UNIQUE \(user_id, client_token\)/.test(CODE), "one test per (user, token)");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] The contract's names");

test(`the ${PUBLIC_RPCS.length} RPCs of the contract, with exactly its argument names, each returning jsonb`, () => {
  const wrong = [];
  for (const [name, args] of Object.entries(CONTRACT)) {
    const m = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(([^)]*)\\)\\s+RETURNS (\\S+)`).exec(CODE);
    if (!m) {
      wrong.push(`${name}: not defined`);
      continue;
    }
    if (flat(m[1]) !== args) wrong.push(`${name}(${flat(m[1])}) — contract: (${args})`);
    if (m[2] !== "jsonb") wrong.push(`${name} RETURNS ${m[2]}`);
  }
  assert(wrong.length === 0, wrong.join("\n       "));
});

test("the tables carry the contract's columns", () => {
  const columns = (table) => {
    const body = new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(CODE)?.[1] ?? "";
    return body.split("\n").map((l) => l.trim().split(/\s+/)[0]).filter((c) => /^[a-z_]+$/.test(c) && !["constraint", "primary"].includes(c));
  };
  const want = {
    custom_tests: ["id", "user_id", "name", "name_auto", "group_name", "categories", "category_keys", "language", "recipe", "mode", "timing", "total_seconds", "sections", "question_count", "share_code", "shared_from", "shared_by", "from_attempt", "client_token", "created_at", "updated_at"],
    custom_test_attempts: ["id", "test_id", "user_id", "attempt_no", "mode", "timing", "total_seconds", "section_seconds", "seed", "started_at", "deadline_at", "section_index", "section_started_at", "submitted_at", "filed_by", "answers", "correct", "wrong", "skipped", "total", "unavailable", "time_spent_seconds", "breakdown"],
    custom_test_quota: ["user_id", "day", "created"],
  };
  for (const [table, cols] of Object.entries(want)) {
    const have = columns(table);
    const missing = cols.filter((c) => !have.includes(c));
    assert(missing.length === 0, `${table} lacks ${missing.join(", ")}`);
  }
  assert(/CREATE UNIQUE INDEX IF NOT EXISTS custom_test_attempts_one_open\s+ON public\.custom_test_attempts \(test_id, user_id\) WHERE submitted_at IS NULL;/.test(CODE), "one open sitting per test");
  assert(/ON public\.custom_tests \(user_id, updated_at DESC\)/.test(CODE), "custom_tests (user_id, updated_at desc)");
  assert(/ON public\.custom_test_attempts \(test_id, started_at DESC\)/.test(CODE), "custom_test_attempts (test_id, started_at desc)");
  assert(/ON public\.custom_test_attempts \(user_id\) WHERE submitted_at IS NULL/.test(CODE), "custom_test_attempts (user_id) where open");
});

test("the client names this file and this settings key", () => {
  const types = read("src/lib/customTests/types.ts");
  assert(types.includes('export const CUSTOM_TESTS_MIGRATION = "20261204000000_custom_tests.sql";'), "types.ts must name this migration");
  assert(types.includes('export const CUSTOM_TESTS_SETTINGS_KEY = "custom_tests";'), "types.ts must name the settings key");
  const refusals = [...(/export type CtRefusal =([\s\S]*?);/.exec(types)?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
  const used = [...new Set([...CODE.matchAll(/custom_test__no\('([a-z_]+)'\)/g)].map((m) => m[1]).concat(["time_up", "submitted"]))].sort();
  const unknown = used.filter((r) => !refusals.includes(r));
  assert(unknown.length === 0, `refusals the client does not know: ${unknown.join(", ")}`);
});

// ─── Results ────────────────────────────────────────────────────────────────
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
