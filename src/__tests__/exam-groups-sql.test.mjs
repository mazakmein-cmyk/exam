/**
 * EXAM GROUPS — THE MIGRATION, READ AS TEXT
 *
 * Run with: node src/__tests__/exam-groups-sql.test.mjs
 *
 * exam-groups-db.test.mjs EXECUTES 20261202000000_exam_groups.sql in PGlite and
 * is the real proof of behaviour. This file covers what execution there cannot
 * see, and runs on a machine without PGlite:
 *
 *   - PGlite is PostgreSQL 19; the floor this project writes for is 15. Syntax
 *     newer than 15 runs there without a word, so it is refused here by name.
 *   - The file is pasted by hand into the Supabase SQL editor, in one go: no
 *     transaction statements, no psql meta-commands, balanced dollar quotes,
 *     and every CREATE safe to run a second time.
 *   - The house rules: SECURITY DEFINER pins search_path; every admin RPC opens
 *     with the console's two-address gate (and refuses a missing e-mail claim);
 *     the grants block locks down every function the file defines; NOTIFY pgrst.
 *   - The contracts the client holds by NAME, which only text can compare: the
 *     RPC argument names adminExamGroups.ts sends, the jsonb keys it reads back,
 *     and the columns examCategoryData.ts embeds.
 */

import { existsSync, readFileSync, readdirSync } from "fs";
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

const FILE = "supabase/migrations/20261202000000_exam_groups.sql";
const CATEGORIES_FILE = "supabase/migrations/20260727000000_exam_categories.sql";
const MIGRATIONS_DIR = resolve(ROOT, "supabase/migrations");

console.log("\nEXAM GROUPS — THE MIGRATION AS TEXT\n");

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

/** One function's definition: its header (CREATE … up to AS $$) and its body. */
function fnDef(name) {
  const start = CODE.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert(start >= 0, `${name} is not defined`);
  const open = CODE.indexOf("AS $$", start);
  const end = CODE.indexOf("$$;", open + 5);
  assert(open > start && end > open, `${name}: could not find its $$ body`);
  return { start, header: CODE.slice(start, open), body: CODE.slice(open + 5, end) };
}

/** The argument list of a CREATE OR REPLACE FUNCTION, whitespace collapsed. */
function argsOf(name) {
  const m = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(([^)]*)\\)`).exec(CODE);
  assert(m, `${name} is not defined`);
  return flat(m[1]);
}

/** "a uuid, b text DEFAULT NULL" -> ["uuid", "text"] */
const typesOf = (args) =>
  args === ""
    ? []
    : args.split(",").map((a) => a.trim().replace(/\s+DEFAULT\s+.*$/i, "").split(/\s+/).slice(1).join(" "));

const definedIn = (sql) =>
  [...new Set([...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]))].sort();

/** A TEXT[] literal assigned to `name` inside a DO block, as a list. */
function arrayLiteral(block, name) {
  const m = new RegExp(`${name}\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];`, "i").exec(block);
  assert(m, `no ${name} list`);
  return [...m[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]);
}

// Written out from the build contract, not read from the migration.
const ADMIN = [
  "admin_add_exam_group", "admin_rename_exam_group", "admin_delete_exam_group", "admin_reorder_exam_groups",
  "admin_set_exam_category_group", "admin_add_exam_group_rule", "admin_delete_exam_group_rule",
  "admin_refile_exam_categories", "admin_add_exam_category",
];
/** Older than this file (20260727000000) but locked down by its grants block. */
const CARRIED_ADMIN = ["admin_delete_exam_category"];
/** The trigger's and the admin RPCs' own helpers: no browser role needs them. */
const INTERNAL = ["exam_group_ensure", "exam_group_for_category", "exam_categories_assign_group", "exam_groups_set_slug", "exam_groups_admin_gate"];
/**
 * Left with Supabase's default EXECUTE on purpose: pure string helpers and the
 * read-only matcher, over a table every visitor may SELECT anyway. Each must be
 * IMMUTABLE or STABLE, which Postgres enforces as "cannot write".
 */
const READ_ONLY = ["exam_group_norm", "exam_group_key", "exam_group_slug", "exam_group_match"];
const DEFINED = definedIn(CODE);
const GRANTS = CODE.slice(CODE.indexOf("DO $grants$"), CODE.indexOf("$grants$;", CODE.indexOf("DO $grants$") + 11));
const CHECK = CODE.slice(CODE.indexOf("DO $check$"), CODE.indexOf("$check$;", CODE.indexOf("DO $check$") + 10));
const SEED = CODE.slice(CODE.indexOf("DO $seed$"), CODE.indexOf("$seed$;", CODE.indexOf("DO $seed$") + 9));
const GATE_IDIOM =
  "IF auth.jwt() ->> 'email' IS NULL OR auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN " +
  "RAISE EXCEPTION 'Access Denied: Admin privileges required.'; END IF;";

// ═════════════════════════════════════════════════════════════════════════════
console.log("[1] One paste into the SQL editor");

test("the file exists, has no byte-order mark, and reads the same with CRLF or LF line endings", () => {
  assert(RAW.charCodeAt(0) !== 0xfeff, "starts with a byte-order mark — the editor shows it as a stray character before the first statement");
  assert(!SQL.includes("\r"), "a carriage return survives CRLF normalisation — an editor mixed line endings inside a line");
  assert(SQL.trim().length > 1000, "the file is (nearly) empty");
});

test("no transaction statements and no psql meta-commands (the editor runs the file as one script)", () => {
  assert(!/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im.test(CODE), "a top-level transaction statement");
  assert(!/^\s*\\/m.test(CODE), "a psql backslash command");
});

test("every dollar quote is closed, and stripping comments cut no string literal in half", () => {
  const tags = {};
  for (const m of CODE.matchAll(/\$([a-z_]*)\$/g)) tags[m[1]] = (tags[m[1]] || 0) + 1;
  const odd = Object.entries(tags).filter(([, n]) => n % 2).map(([t]) => `$${t}$`);
  assert(odd.length === 0, `unbalanced ${odd.join(", ")}`);
  for (const tag of ["", "seed", "grants", "check"]) assert(tags[tag] >= 2, `the $${tag}$ block is missing`);
  assert((CODE.match(/'/g) ?? []).length % 2 === 0, "an odd number of quotes after stripping comments — a string literal contained \"--\"");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] Postgres 15 — what PGlite (19) would accept without a word");

const NEWER = [
  [/\bCREATE\s+OR\s+REPLACE\s+TRIGGER\b/i, "CREATE OR REPLACE TRIGGER (14+; the house idiom is DROP TRIGGER IF EXISTS + CREATE TRIGGER)"],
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
  [/\bMERGE\s+INTO\b[\s\S]{0,2000}?\bRETURNING\b/i, "MERGE ... RETURNING (17)"],
  [/\bmerge_action\s*\(/i, "merge_action() (17)"],
  [/\bJSON_TABLE\b/i, "JSON_TABLE (17)"],
  [/\bSET\s+EXPRESSION\b/i, "ALTER COLUMN ... SET EXPRESSION (17)"],
  [/\brandom\s*\(\s*[^)\s]/i, "random(min, max) (17)"],
  [/\buuid_extract_\w+\s*\(/i, "uuid_extract_* (17)"],
  [/\bto_(bin|oct)\s*\(/i, "to_bin/to_oct (17)"],
  [/\buuidv[47]\s*\(/i, "uuidv4/uuidv7 (18)"],
  [/\bcasefold\s*\(/i, "casefold() (18)"],
  [/\bcrc32c?\s*\(/i, "crc32 (18)"],
  [/\bRETURNING\s+(OLD|NEW)\./i, "RETURNING OLD/NEW (18)"],
  [/\bGENERATED ALWAYS AS\s*\((?:[^()]|\([^()]*\))*\)(?!\s*STORED)/i, "a generated column that is not STORED (VIRTUAL is 18)"],
  [/\bNOT\s+NULL\s+NOT\s+VALID\b/i, "NOT NULL NOT VALID (18)"],
  [/\bWITHOUT\s+OVERLAPS\b/i, "WITHOUT OVERLAPS (18)"],
  [/\bjsonb_strip_nulls\s*\([^)]*,/i, "jsonb_strip_nulls(x, strip_in_arrays) (18)"],
];

test(`no syntax or built-in newer than PostgreSQL 15 (${NEWER.length} patterns)`, () => {
  const found = [];
  for (const [re, what] of NEWER) {
    const m = re.exec(CODE);
    if (m) found.push(`${what} — "${m[0].slice(0, 60)}"`);
  }
  assert(found.length === 0, found.join("\n       "));
  console.log(`     (checked: ${NEWER.map(([, what]) => what.replace(/ \(.*$/, "")).join("; ")})`);
});

test("no extension, no new schema, no role: the paste needs nothing a fresh project lacks", () => {
  assert(!/CREATE EXTENSION/i.test(CODE), "an extension");
  assert(!/CREATE SCHEMA/i.test(CODE), "a schema");
  assert(!/CREATE ROLE|ALTER ROLE/i.test(CODE), "a role");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] Safe to paste twice");

test("every CREATE is IF NOT EXISTS or OR REPLACE; every trigger and policy is dropped before it is created", () => {
  const bare = [...CODE.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX|FUNCTION|VIEW|EXTENSION) (?!IF NOT EXISTS)/g)];
  assert(bare.length === 0, bare.map((m) => m[0]).join(", "));
  const triggers = [...CODE.matchAll(/CREATE TRIGGER ([a-z_]+)\s+[\s\S]*?\bON (public\.[a-z_]+)/g)];
  assert(triggers.length === 2, `expected the slug trigger and the filing trigger, found ${triggers.length}`);
  for (const m of triggers) {
    const drop = CODE.indexOf(`DROP TRIGGER IF EXISTS ${m[1]} ON ${m[2]};`);
    assert(drop !== -1 && drop < m.index, `trigger ${m[1]} is not dropped before it is created`);
  }
  const policies = [...CODE.matchAll(/CREATE POLICY "([^"]+)" ON (public\.[a-z_]+)/g)];
  assert(policies.length === 2, `expected two SELECT policies, found ${policies.length}`);
  for (const m of policies) {
    const drop = CODE.indexOf(`DROP POLICY IF EXISTS "${m[1]}" ON ${m[2]};`);
    assert(drop !== -1 && drop < m.index, `policy "${m[1]}" is not dropped before it is created`);
  }
  assert(CODE.includes("ALTER TABLE public.exam_categories\n  ADD COLUMN IF NOT EXISTS group_id uuid"), "the new column is not ADD COLUMN IF NOT EXISTS");
});

test("the seed adds only what is missing, and the backfill touches only unfiled categories", () => {
  assert(
    /IF NOT EXISTS \(\s*SELECT 1 FROM public\.exam_groups\s*WHERE public\.exam_group_key\(name\) = public\.exam_group_key\(v_group\.name\)\s*\) THEN/.test(SEED),
    "a starting group must be inserted only when no group with its spelling exists"
  );
  assert(/ON CONFLICT \(keyword\) DO NOTHING;/.test(SEED), "a keyword already in the table must keep the group the admin gave it");
  assert(
    /UPDATE public\.exam_categories\s+SET group_id = public\.exam_group_for_category\(name\)\s+WHERE group_id IS NULL;/.test(SEED),
    "the backfill must only file categories that have no group — re-pasting must not undo hand-filing"
  );
  // What a re-paste must never do to the admin's edits: delete, or overwrite.
  assert(!/\bDELETE\b/.test(SEED), "the seed deletes something");
  const updates = [...SEED.matchAll(/\bUPDATE\s+public\.([a-z_]+)[^;]*;/g)].map((m) => flat(m[0]));
  assert(
    updates.length === 1 && updates[0] === "UPDATE public.exam_categories SET group_id = public.exam_group_for_category(name) WHERE group_id IS NULL;",
    `the only UPDATE in the seed is the guarded backfill: ${updates.join(" | ")}`
  );
  assert(!/ON CONFLICT[^;]*DO UPDATE/.test(SEED), "a seed insert overwrites on conflict");
});

test("the starting groups and rules are planted only on the first paste: exam_groups still empty, asked before Others exists", () => {
  // "No ordinary group and no rule" was also true of a console in which the
  // admin had deleted every group and rule of their own — and the next paste
  // brought all fourteen groups and every rule back.
  const ask = SEED.indexOf("SELECT NOT EXISTS (SELECT 1 FROM public.exam_groups) INTO v_first_paste;");
  const others = SEED.indexOf("PERFORM public.exam_group_ensure('Others', true);");
  const plant = SEED.indexOf("IF v_first_paste THEN");
  assert(ask !== -1, "the first paste is not recognised by an empty exam_groups table");
  assert(ask < others && others < plant, "the question must be asked before Others is ensured (afterwards the table is never empty)");
  assert(!/v_first_paste\s*:=/.test(SEED) && (SEED.match(/INTO v_first_paste/g) ?? []).length === 1, "v_first_paste is set once, by that question");
});

test("every admin_* function is dropped by its exact signature before it is created; both admin_add_exam_category forms go", () => {
  const wrong = [];
  for (const name of ADMIN) {
    const create = CODE.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    const drop = CODE.indexOf(`DROP FUNCTION IF EXISTS public.${name}(${typesOf(argsOf(name)).join(", ")});`);
    if (drop === -1 || drop > create) wrong.push(`${name}(${typesOf(argsOf(name)).join(", ")})`);
  }
  assert(wrong.length === 0, `not dropped first: ${wrong.join(", ")}`);
  const create = CODE.indexOf("CREATE OR REPLACE FUNCTION public.admin_add_exam_category(");
  const dropOld = CODE.indexOf("DROP FUNCTION IF EXISTS public.admin_add_exam_category(text);");
  assert(dropOld !== -1 && dropOld < create, "the one-argument form must be dropped, or PostgREST sees two candidates for a call naming only category_name");
  // ...and that is the signature production has: 20260727000000 created it.
  const original = read(CATEGORIES_FILE);
  assert(/create or replace function admin_add_exam_category\(category_name text\)/i.test(original), "20260727000000 no longer defines admin_add_exam_category(category_name text) — the DROP may name the wrong signature");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] What the app relies on is defined, under the names it uses");

test(`the ${ADMIN.length + INTERNAL.length + READ_ONLY.length} functions of the contract, and nothing else`, () => {
  const expected = [...ADMIN, ...INTERNAL, ...READ_ONLY].sort();
  const missing = expected.filter((n) => !DEFINED.includes(n));
  const extra = DEFINED.filter((n) => !expected.includes(n));
  assert(missing.length === 0, `not defined: ${missing.join(", ")}`);
  assert(extra.length === 0, `defined but not in the contract (decide which group it belongs to, then add it here): ${extra.join(", ")}`);
});

test("signatures and return types: the argument names are the API (PostgREST matches on them)", () => {
  const SIG = {
    admin_add_exam_group: ["group_name text", "public.exam_groups"],
    admin_rename_exam_group: ["target_group_id uuid, new_name text", "public.exam_groups"],
    admin_delete_exam_group: ["target_group_id uuid", "jsonb"],
    admin_reorder_exam_groups: ["group_ids uuid[]", "void"],
    admin_set_exam_category_group: ["target_category_id uuid, target_group_id uuid", "void"],
    admin_add_exam_group_rule: ["rule_keyword text, group_name text", "jsonb"],
    admin_delete_exam_group_rule: ["rule_id uuid", "void"],
    admin_refile_exam_categories: ["only_unfiled boolean DEFAULT true", "integer"],
    admin_add_exam_category: ["category_name text, group_name text DEFAULT NULL", "public.exam_categories"],
    exam_group_norm: ["input text", "text"],
    exam_group_key: ["input text", "text"],
    exam_group_slug: ["input text", "text"],
    exam_group_ensure: ["group_name text, system boolean DEFAULT false", "uuid"],
    exam_group_match: ["category_name text", "TABLE (rule_id uuid, keyword text, group_id uuid)"],
    exam_group_for_category: ["category_name text", "uuid"],
    exam_groups_set_slug: ["", "trigger"],
    exam_categories_assign_group: ["", "trigger"],
    exam_groups_admin_gate: ["", "void"],
  };
  const wrong = [];
  for (const [name, [args, returns]] of Object.entries(SIG)) {
    if (argsOf(name) !== args) wrong.push(`${name}(${argsOf(name)}) — contract: (${args})`);
    const got = flat(/RETURNS ([\s\S]*?)\s+LANGUAGE/.exec(fnDef(name).header)?.[1] ?? "(none)");
    if (got !== returns) wrong.push(`${name} RETURNS ${got} — contract: ${returns}`);
  }
  assert(wrong.length === 0, wrong.join("\n       "));
});

test("every RPC adminExamGroups.ts calls exists, and every argument name it sends is one the function takes", () => {
  const client = read("src/lib/adminExamGroups.ts");
  const carried = read(CATEGORIES_FILE);
  const calls = [...client.matchAll(/"(admin_[a-z_]+)"/g)].map((m) => m[1]);
  assert(calls.length >= 10, `expected the console's ten RPCs, found ${calls.length}`);
  const wrong = [];
  for (const name of new Set(calls)) {
    let params;
    if (ADMIN.includes(name)) {
      params = argsOf(name).split(",").map((a) => a.trim().split(/\s+/)[0]).filter(Boolean);
    } else {
      const m = new RegExp(`function ${name}\\(([^)]*)\\)`, "i").exec(carried);
      if (!m) {
        wrong.push(`${name}: called by the console, defined by neither this file nor 20260727000000`);
        continue;
      }
      params = m[1].split(",").map((a) => a.trim().split(/\s+/)[0]).filter(Boolean);
    }
    // Every object literal between the RPC's name and the end of its call.
    const at = client.indexOf(`"${name}"`);
    const end = client.indexOf(");", at);
    assert(end > at, `${name}: could not find the end of the call`);
    const segment = client.slice(at, end);
    const sent = [...segment.matchAll(/\b([a-z][a-z_]*)\s*:/g)].map((m) => m[1]);
    for (const key of sent) if (!params.includes(key)) wrong.push(`${name}: sends "${key}", the function takes (${params.join(", ")})`);
  }
  assert(wrong.length === 0, wrong.join("\n       "));
});

test("the jsonb keys the console reads back are the keys the functions build", () => {
  const client = read("src/lib/adminExamGroups.ts");
  const keys = (body) => [...body.matchAll(/'([a-z_]+)',\s/g)].map((m) => m[1]).sort();
  const del = keys(/jsonb_build_object\(([\s\S]*?)\);/.exec(fnDef("admin_delete_exam_group").body)[1]);
  assert(JSON.stringify(del) === JSON.stringify(["moved_category_ids", "name", "rule_keywords"]), `admin_delete_exam_group builds ${del.join(", ")}`);
  for (const k of del) assert(client.includes(`raw?.${k}`), `the console's Undo does not read "${k}"`);
  const rule = keys(/jsonb_build_object\(([\s\S]*?)\);/.exec(fnDef("admin_add_exam_group_rule").body)[1]);
  assert(JSON.stringify(rule) === JSON.stringify(["moved_category_ids", "rule"]), `admin_add_exam_group_rule builds ${rule.join(", ")}`);
  for (const k of rule) assert(client.includes(`raw?.${k}`), `the console does not read "${k}"`);
});

test("the tables: the columns the public read and the console select exist, under row level security", () => {
  const groupsTable = /CREATE TABLE IF NOT EXISTS public\.exam_groups \(([\s\S]*?)\n\);/.exec(CODE)?.[1] ?? "";
  const rulesTable = /CREATE TABLE IF NOT EXISTS public\.exam_group_rules \(([\s\S]*?)\n\);/.exec(CODE)?.[1] ?? "";
  const cols = (body) => body.split("\n").map((l) => l.trim().split(/\s+/)[0]).filter((c) => /^[a-z_]+$/.test(c) && c !== "constraint");
  const groupCols = cols(groupsTable);
  const ruleCols = cols(rulesTable);
  for (const c of ["id", "name", "slug", "sort_order", "is_system", "created_at"]) assert(groupCols.includes(c), `exam_groups.${c}`);
  for (const c of ["id", "keyword", "group_id", "created_at"]) assert(ruleCols.includes(c), `exam_group_rules.${c}`);

  // The public read: one embedded select through the group_id foreign key.
  const data = read("src/lib/examCategoryData.ts");
  const embed = /EMBED_COLUMNS = "id,name,group_id,exam_groups\(([a-z_,]+)\)"/.exec(data);
  assert(embed, "examCategoryData.ts no longer embeds exam_groups(...) through group_id — update this test with it");
  for (const c of embed[1].split(",")) assert(groupCols.includes(c), `the embed asks for exam_groups.${c}, which the table does not have`);
  // The console's three selects.
  const admin = read("src/lib/adminExamGroups.ts");
  assert(admin.includes('.from("exam_groups").select("id,name,slug,sort_order,is_system")'), "the console's group select changed — check its columns here");
  assert(admin.includes('.from("exam_group_rules").select("id,keyword,group_id").order("created_at"'), "the console's rule select changed — check its columns here");

  for (const t of ["exam_groups", "exam_group_rules"]) {
    assert(CODE.includes(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`), `row level security on ${t}`);
    assert(new RegExp(`CREATE POLICY "[^"]+" ON public\\.${t}\\s+FOR SELECT USING \\(true\\);`).test(CODE), `${t}: a public SELECT policy`);
    assert(!new RegExp(`CREATE POLICY "[^"]+" ON public\\.${t}\\s+FOR (INSERT|UPDATE|DELETE|ALL)`).test(CODE), `${t}: no write policy — writes go through the admin RPCs`);
  }
});

test("the keys: one FK from categories to groups (ON DELETE SET NULL), rules die with their group, one group per spelling", () => {
  const fks = [...CODE.matchAll(/REFERENCES public\.exam_groups\(id\)([^,;\n]*)/g)];
  assert(fks.length === 2, `expected exactly two references to exam_groups (the category column and the rule column), found ${fks.length}`);
  assert(
    /ALTER TABLE public\.exam_categories\s+ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public\.exam_groups\(id\) ON DELETE SET NULL;/.test(CODE),
    "exam_categories.group_id must reference exam_groups ON DELETE SET NULL — and be the ONLY path between the two tables, or PostgREST's embed is ambiguous (PGRST201)"
  );
  assert(/group_id uuid NOT NULL REFERENCES public\.exam_groups\(id\) ON DELETE CASCADE,/.test(CODE), "a rule goes with its group");
  assert(CODE.includes("CONSTRAINT exam_group_rules_keyword_key UNIQUE (keyword)"), "one rule per keyword (the seed's ON CONFLICT needs it)");
  assert(CODE.includes("CONSTRAINT exam_group_rules_keyword_norm CHECK (keyword <> '' AND keyword = public.exam_group_norm(keyword))"), "keywords are stored in norm form");
  assert(/CREATE UNIQUE INDEX IF NOT EXISTS exam_groups_key_idx\s+ON public\.exam_groups \(public\.exam_group_key\(name\)\);/.test(CODE), "one group per spelling");
  assert(/CREATE UNIQUE INDEX IF NOT EXISTS exam_groups_slug_idx\s+ON public\.exam_groups \(slug\);/.test(CODE), "one group per URL slug");
  for (const fn of ["exam_group_norm", "exam_group_key", "exam_group_slug"]) {
    assert(/\bIMMUTABLE\b/.test(fnDef(fn).header), `${fn} feeds an index or a CHECK — it must be IMMUTABLE`);
  }
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] Who may call what");

test("every SECURITY DEFINER function pins SET search_path = public", () => {
  const loose = DEFINED.filter((n) => /SECURITY DEFINER/.test(fnDef(n).header) && !/SET search_path = public\b/.test(fnDef(n).header));
  assert(loose.length === 0, `SECURITY DEFINER without search_path: ${loose.join(", ")}`);
  for (const name of [...ADMIN, "exam_group_ensure", "exam_group_for_category", "exam_group_match", "exam_categories_assign_group", "exam_groups_admin_gate"]) {
    assert(/SECURITY DEFINER/.test(fnDef(name).header), `${name} writes or reads as the owner on behalf of a browser — it must be SECURITY DEFINER`);
  }
});

test("every admin RPC opens with the gate — nothing runs before it", () => {
  const late = [];
  for (const name of ADMIN) {
    const body = fnDef(name).body;
    const begin = body.search(/^BEGIN$/m);
    assert(begin !== -1, `${name}: no top-level BEGIN`);
    const first = flat(body.slice(begin + 5));
    const opens = name === "admin_add_exam_category" ? first.startsWith(GATE_IDIOM) : first.startsWith("PERFORM public.exam_groups_admin_gate();");
    if (!opens) late.push(`${name}: "${first.slice(0, 70)}…"`);
  }
  assert(late.length === 0, `the first statement is not the gate:\n       ${late.join("\n       ")}`);
});

test("the gate admits the console's two addresses and refuses a missing e-mail claim (NULL NOT IN (...) is not false)", () => {
  assert(flat(fnDef("exam_groups_admin_gate").body).includes(GATE_IDIOM), "exam_groups_admin_gate is not the two-address idiom with its IS NULL guard");
  assert(flat(fnDef("admin_add_exam_category").body).includes(GATE_IDIOM), "admin_add_exam_category's inline gate is not the two-address idiom with its IS NULL guard");
  assert(/\bSTABLE\b/.test(fnDef("exam_groups_admin_gate").header), "the gate only reads the JWT");

  // The reference: the newest admin_get_all_users, the rest of the console's gate.
  const definitions = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((file) => {
      const sql = read(`supabase/migrations/${file}`);
      const m = /create\s+or\s+replace\s+function\s+(public\.)?admin_get_all_users\s*\(/i.exec(sql);
      return m ? [sql.slice(m.index, sql.indexOf("$$;", m.index))] : [];
    });
  const gateOf = (body) =>
    (/auth\.jwt\(\)\s*->>\s*'email'\s+not\s+in\s*\(([^)]*)\)/i.exec(body)?.[1] ?? "")
      .split(",").map((s) => s.trim().toLowerCase()).sort().join(",");
  const consoleGate = gateOf(definitions.at(-1) ?? "");
  assert(consoleGate !== "", "could not read the console's reference gate (admin_get_all_users)");
  assert(gateOf(fnDef("exam_groups_admin_gate").body) === consoleGate, `this file admits (${gateOf(fnDef("exam_groups_admin_gate").body)}), the console (${consoleGate}) — one admin would see "Access Denied" on the groups panel`);
});

test("the grants block names every function the file defines, in the right group", () => {
  const internal = arrayLiteral(GRANTS, "v_internal");
  const admin = arrayLiteral(GRANTS, "v_admin");
  assert(new Set([...internal, ...admin]).size === internal.length + admin.length, "a function is listed twice");
  assert(JSON.stringify([...internal].sort()) === JSON.stringify([...INTERNAL].sort()), `internal list: ${internal.join(", ")}`);
  assert(JSON.stringify([...admin].sort()) === JSON.stringify([...ADMIN, ...CARRIED_ADMIN].sort()), `admin list: ${admin.join(", ")}`);
  // Every function is either locked down or deliberately left readable.
  const unaccounted = DEFINED.filter((n) => !internal.includes(n) && !admin.includes(n) && !READ_ONLY.includes(n));
  assert(unaccounted.length === 0, `defined but never locked down (Supabase grants it to anon by default): ${unaccounted.join(", ")}`);
  for (const name of READ_ONLY) {
    assert(/\b(IMMUTABLE|STABLE)\b/.test(fnDef(name).header), `${name} keeps anon's EXECUTE, so it must be IMMUTABLE or STABLE (unable to write)`);
    assert(!/\b(INSERT|UPDATE|DELETE)\b/.test(fnDef(name).body), `${name} keeps anon's EXECUTE and writes`);
  }
  for (const name of CARRIED_ADMIN) {
    const definedEarlier = readdirSync(MIGRATIONS_DIR).some(
      (f) => f < "20261202000000" && new RegExp(`create\\s+or\\s+replace\\s+function\\s+(public\\.)?${name}\\s*\\(`, "i").test(read(`supabase/migrations/${f}`))
    );
    assert(definedEarlier, `${name} is in the admin list but no earlier migration defines it`);
  }
});

test("the block is driven off pg_proc, names only roles that exist, and splits browser roles by group", () => {
  assert(/FROM pg_proc p\s+JOIN pg_namespace n ON n\.oid = p\.pronamespace\s+WHERE n\.nspname = 'public'\s+AND p\.proname = ANY\(v_internal \|\| v_admin\)/.test(GRANTS),
    "driving the loop off pg_proc is what skips a function that is not installed; a bare REVOKE on a missing function aborts the paste");
  assert(/pg_get_function_identity_arguments\(p\.oid\)/.test(GRANTS), "signatures come from the database, exact for overloads");
  assert(/rolname = 'anon'\)\s+INTO v_has_anon/.test(GRANTS) && /rolname = 'authenticated'\)\s+INTO v_has_auth/.test(GRANTS), "a REVOKE naming a missing role aborts the paste — check first");
  // Two shapes do the same thing, and exam-groups-db.test.mjs checks the
  // privileges that result: one REVOKE naming all three roles (the house idiom
  // revokes-name-the-roles.test.mjs asks for), or three guarded statements.
  const f = flat(GRANTS);
  const oneRevoke = /REVOKE (?:ALL|EXECUTE) ON FUNCTION public\.%I\(%s\) FROM PUBLIC, anon, authenticated'/.test(f);
  const threeRevokes =
    f.includes("EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC', r.proname, r.args);") &&
    /IF v_has_anon THEN EXECUTE format\('REVOKE EXECUTE ON FUNCTION public\.%I\(%s\) FROM anon'/.test(f) &&
    /IF r\.internal THEN EXECUTE format\('REVOKE EXECUTE ON FUNCTION public\.%I\(%s\) FROM authenticated'/.test(f);
  assert(oneRevoke || threeRevokes, "every listed function must lose PUBLIC and anon (Supabase grants anon directly), and the internal ones authenticated too");
  assert(/(IF NOT r\.internal THEN|ELSE) EXECUTE format\('GRANT EXECUTE ON FUNCTION public\.%I\(%s\) TO authenticated'/.test(f),
    "the admin RPCs — and only they — are granted to signed-in users");
});

test("table grants: the new tables are SELECT-only for browsers; exam_categories loses browser writes", () => {
  for (const t of ["exam_groups", "exam_group_rules"]) {
    assert(CODE.includes(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated;`), `${t}: the revoke names anon and authenticated`);
    assert(CODE.includes(`GRANT SELECT ON TABLE public.${t} TO anon, authenticated;`), `${t}: browsers may read`);
    assert(CODE.includes(`GRANT ALL ON TABLE public.${t} TO service_role;`), `${t}: the service role keeps everything`);
  }
  assert(CODE.includes("REVOKE INSERT, UPDATE, DELETE ON TABLE public.exam_categories FROM anon, authenticated;"), "exam_categories: browser writes revoked");
  assert(CODE.includes("GRANT SELECT ON TABLE public.exam_categories TO anon, authenticated;"), "exam_categories: still readable by everyone");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] Filing, matching, and the protected Others");

test("the trigger fills group_id only when the insert left it NULL, before every insert", () => {
  assert(
    flat(CODE).includes("CREATE TRIGGER exam_categories_assign_group BEFORE INSERT ON public.exam_categories FOR EACH ROW EXECUTE FUNCTION public.exam_categories_assign_group();"),
    "a BEFORE INSERT row trigger on exam_categories — every insert path (console, Undo, a pasted INSERT) gets a group"
  );
  assert(
    /IF NEW\.group_id IS NULL THEN\s+NEW\.group_id := coalesce\(public\.exam_group_for_category\(NEW\.name\), public\.exam_group_ensure\('Others', true\)\);\s+END IF;/.test(
      fnDef("exam_categories_assign_group").body
    ),
    "a group the caller chose is kept; only a NULL is filled — by the rules, else Others, put back first if it was deleted by hand"
  );
  assert(flat(CODE).includes("CREATE TRIGGER exam_groups_set_slug BEFORE INSERT OR UPDATE OF name ON public.exam_groups FOR EACH ROW EXECUTE FUNCTION public.exam_groups_set_slug();"),
    "the slug follows the name, renames included");
});

test("matching: whole words, longest keyword first, equal lengths by bytes — the order the JavaScript twin reproduces", () => {
  assert(flat(fnDef("exam_group_norm").body) === "SELECT btrim(regexp_replace(lower(input), '[^[:alnum:]]+', ' ', 'g'))", "norm: lower-case, runs of non-alphanumerics to one space, trimmed");
  assert(flat(fnDef("exam_group_key").body) === "SELECT replace(public.exam_group_norm(input), ' ', '')", "key: norm without spaces");
  assert(flat(fnDef("exam_group_slug").body) === "SELECT replace(public.exam_group_norm(input), ' ', '-')", "slug: norm with hyphens");
  const match = flat(fnDef("exam_group_match").body);
  assert(match.includes("WHERE position((' ' || r.keyword || ' ') IN (' ' || public.exam_group_norm(category_name) || ' ')) > 0"), "a keyword matches as whole words only");
  assert(match.includes('ORDER BY length(r.keyword) DESC, r.keyword COLLATE "C" ASC, r.id ASC LIMIT 1'), "longest first, then byte order (no locale), then id");
  assert(/\bSTABLE\b/.test(fnDef("exam_group_match").header) && /\bSTABLE\b/.test(fnDef("exam_group_for_category").header), "the matcher only reads");
  assert(/IF v_group IS NULL THEN\s+SELECT id INTO v_group FROM public\.exam_groups WHERE is_system ORDER BY created_at, id LIMIT 1;/.test(fnDef("exam_group_for_category").body), "no rule -> the system group");
});

test("Others is found one way everywhere: the flagged row, oldest first, the id breaking a tie", () => {
  // Two definitions — by flag in the trigger's fallback, by name in the RPCs —
  // make two catch-alls the moment the system group is renamed by hand: the
  // trigger files into one, refile and a deleted group's categories use the other.
  const FIND = "SELECT id INTO v_% FROM public.exam_groups WHERE is_system ORDER BY created_at, id LIMIT 1;";
  const where = {
    exam_group_ensure: flat(fnDef("exam_group_ensure").body),
    exam_group_for_category: flat(fnDef("exam_group_for_category").body),
    "the self-check": flat(CHECK),
  };
  const wrong = Object.entries(where)
    .filter(([, body]) => !["id", "group", "others"].some((v) => body.includes(FIND.replace("%", v))))
    .map(([name]) => name);
  assert(wrong.length === 0, `not found by the one query: ${wrong.join(", ")}`);
  const stray = [...CODE.matchAll(/WHERE (NOT )?is_system\b[^;]*;/g)]
    .map((m) => flat(m[0]))
    .filter((s) => /^WHERE is_system/.test(s) && s !== "WHERE is_system ORDER BY created_at, id LIMIT 1;");
  assert(stray.length === 0, `the system group read some other way: ${stray.join(" | ")}`);
  for (const name of ["admin_delete_exam_group", "admin_add_exam_group_rule", "admin_refile_exam_categories"]) {
    assert(flat(fnDef(name).body).includes("v_others := public.exam_group_ensure('Others', true);"), `${name} finds Others through exam_group_ensure`);
  }
});

test("exam_group_ensure: the system group first, a same-spelled group promoted not doubled, and a lost race takes the winner's row", () => {
  const body = flat(fnDef("exam_group_ensure").body);
  const system = body.indexOf("IF system THEN SELECT id INTO v_id FROM public.exam_groups WHERE is_system ORDER BY created_at, id LIMIT 1; IF v_id IS NOT NULL THEN RETURN v_id; END IF; END IF;");
  const byName = body.indexOf("WHERE public.exam_group_key(name) = public.exam_group_key(v_name);");
  assert(system !== -1 && byName > system, "with system = true the flagged row is looked for before any name");
  assert(
    body.includes("ON CONFLICT DO NOTHING RETURNING id INTO v_id; IF v_id IS NULL THEN SELECT id INTO v_id FROM public.exam_groups WHERE public.exam_group_key(name) = public.exam_group_key(v_name); END IF;"),
    "two callers making one group at once: the loser re-reads the winner's row instead of failing on the unique index"
  );
  assert(body.includes("UPDATE public.exam_groups SET is_system = true, sort_order = 100000 WHERE id = v_id AND NOT is_system;"),
    "a group spelled like the system group, found when there is none, becomes it");
  assert(/IF v_others = v_row\.id THEN\s+RAISE EXCEPTION 'The "%" group cannot be deleted\.'/.test(fnDef("admin_delete_exam_group").body),
    "delete refuses the group ensure() has just promoted in place of a hand-deleted Others");
});

test("Others cannot be renamed, deleted or reordered, and is created at 100000 so it sorts last", () => {
  assert(/IF v_row\.is_system THEN\s+RAISE EXCEPTION 'The "%" group cannot be renamed\.'/.test(fnDef("admin_rename_exam_group").body), "rename refuses the system group");
  assert(/IF v_row\.is_system THEN\s+RAISE EXCEPTION 'The "%" group cannot be deleted\.'/.test(fnDef("admin_delete_exam_group").body), "delete refuses the system group");
  assert(/WHERE g\.id = x\.id AND NOT g\.is_system;/.test(fnDef("admin_reorder_exam_groups").body), "reorder skips the system group");
  assert(/IF system THEN\s+v_order := 100000;/.test(fnDef("exam_group_ensure").body), "the system group sits at 100000");
  assert(SEED.indexOf("PERFORM public.exam_group_ensure('Others', true);") !== -1 && SEED.indexOf("PERFORM public.exam_group_ensure('Others', true);") < SEED.indexOf("FOR v_group IN"),
    "Others is ensured before anything else is seeded, so there is always somewhere to file");
});

test("a deleted group's categories move to Others before the row goes; a new rule moves only what sits in Others or is unfiled", () => {
  const del = fnDef("admin_delete_exam_group").body;
  const move = del.indexOf("UPDATE public.exam_categories c SET group_id = v_others WHERE c.group_id = v_row.id;");
  const drop = del.indexOf("DELETE FROM public.exam_groups g WHERE g.id = v_row.id;");
  assert(move !== -1 && drop > move, "move first: ON DELETE SET NULL would otherwise leave them unfiled");
  assert(/array_agg\(r\.keyword ORDER BY r\.created_at\)/.test(del), "the Undo payload lists the rules in the order they were made");
  const rule = flat(fnDef("admin_add_exam_group_rule").body);
  assert(rule.includes("WHERE (c.group_id IS NULL OR c.group_id = v_others) AND v_group <> v_others AND public.exam_group_for_category(c.name) = v_group"),
    "a category the admin placed on purpose is not second-guessed by a later rule");
  assert(rule.includes("ON CONFLICT (keyword) DO UPDATE SET group_id = EXCLUDED.group_id"), "adding an existing keyword repoints it");
  assert(flat(fnDef("admin_refile_exam_categories").body).includes("WHERE (NOT only_unfiled OR c.group_id IS NULL OR c.group_id = v_others)"), "refile's default scope is the unfiled");
});

test("admin_add_exam_category carries its old behaviour forward: tidy, refuse blank, idempotent by name", () => {
  const body = fnDef("admin_add_exam_category").body;
  assert(body.includes("clean_name text := btrim(regexp_replace(coalesce(category_name, ''), '\\s+', ' ', 'g'));"), "the name is trimmed and its inner whitespace collapsed");
  assert(/IF clean_name = '' THEN\s+RAISE EXCEPTION 'Category name cannot be empty\.';/.test(body), "blank refused");
  assert(/ON CONFLICT \(name\) DO NOTHING\s+RETURNING \* INTO new_row;/.test(body), "an existing name is not an error");
  assert(/IF new_row\.id IS NULL THEN\s+SELECT \* INTO new_row FROM public\.exam_categories WHERE name = clean_name;/.test(body), "…and comes back as the existing row");
  assert(/IF btrim\(coalesce\(group_name, ''\)\) <> '' THEN\s+v_group := public\.exam_group_ensure\(group_name\);/.test(body), "no group name -> the trigger files it");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[7] The seed");

const seedGroups = [...SEED.slice(SEED.indexOf("FOR v_group IN"), SEED.indexOf(") AS g(name, sort_order)")).matchAll(/\('([^']+)',\s*(\d+)\)/g)]
  .map((m) => [m[1], Number(m[2])]);
const seedRules = [...SEED.slice(SEED.indexOf("FOR v_rule IN"), SEED.indexOf(") AS r(keyword, group_name)")).matchAll(/\('([^']+)',\s*'([^']+)'\)/g)]
  .map((m) => [m[1], m[2]]);

test("fourteen starting groups, in display order 10, 20, … 140", () => {
  const names = seedGroups.map(([n]) => n);
  assert(
    JSON.stringify(names) ===
      JSON.stringify(["Engineering", "Medical", "Management", "Banking & Insurance", "SSC", "Railways", "Civil Services", "State PSC", "Defence", "Law", "Teaching", "University Entrance", "Commerce & Finance", "Agriculture"]),
    `starting groups: ${names.join(", ")}`
  );
  assert(seedGroups.every(([, order], i) => order === (i + 1) * 10), `sort orders: ${seedGroups.map(([, o]) => o).join(", ")}`);
  assert(!names.some((n) => n.toLowerCase() === "others"), "Others is the system group, not a starting group");
});

test(`the starting rules (${seedRules.length}): every keyword in norm form and listed once, every group a starting group`, () => {
  assert(seedRules.length > 100, `only ${seedRules.length} rules`);
  const notNorm = seedRules.filter(([k]) => !/^[a-z0-9]+( [a-z0-9]+)*$/.test(k)).map(([k]) => k);
  assert(notNorm.length === 0, `not in norm form (lower-case words, single spaces): ${notNorm.join(", ")}`);
  const seen = new Map();
  const twice = [];
  for (const [k, g] of seedRules) {
    if (seen.has(k)) twice.push(`'${k}' → ${seen.get(k)} and → ${g} (the second is silently dropped by ON CONFLICT)`);
    else seen.set(k, g);
  }
  assert(twice.length === 0, `listed twice:\n       ${twice.join("\n       ")}`);
  const groups = new Set(seedGroups.map(([n]) => n));
  const orphans = [...new Set(seedRules.map(([, g]) => g))].filter((g) => !groups.has(g));
  assert(orphans.length === 0, `rules point at groups the seed does not create (they would be created at the end of the order): ${orphans.join(", ")}`);
  const ruleless = [...groups].filter((g) => !seedRules.some(([, rg]) => rg === g));
  assert(ruleless.length === 0, `a starting group no rule fills: ${ruleless.join(", ")}`);
  assert(seen.get("cat") === "Management" && seen.get("mat") === "Management", "the header's whole-word examples ('cat', 'mat') are seeded");
});

test("no starting keyword is a stage or paper word every exam family shares", () => {
  // The longest keyword wins, so a shared word outranks the short acronym that
  // actually names the exam: 'prelims' (7) took "SBI PO Prelims", "IBPS Clerk
  // Prelims" and "BPSC Prelims" to Civil Services.
  const STAGE = ["prelims", "prelim", "mains", "main", "tier", "phase", "stage", "paper", "mock", "exam", "test", "final", "pre", "cbt", "interview"];
  const found = seedRules.filter(([k]) => k.split(" ").every((w) => STAGE.includes(w))).map(([k, g]) => `'${k}' → ${g}`);
  assert(found.length === 0, `a keyword made only of stage words: ${found.join(", ")}`);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[8] The paste proves itself; the app names the file");

test("the closing self-check probes Others, the trigger, the matcher and its fallback, and the backfill, then reports", () => {
  // Which names it probes is the owner's choice (exam-groups-db.test.mjs runs
  // the block against a broken matcher and a broken fallback); that it EXECUTES
  // the matcher, rather than only checking the function exists, is the rule.
  for (const [needle, what] of [
    [/SELECT id INTO v_others FROM public\.exam_groups WHERE is_system ORDER BY created_at, id LIMIT 1;\s+IF v_others IS NULL THEN\s+RAISE EXCEPTION/, "Others exists"],
    [/t\.tgname = 'exam_categories_assign_group' AND NOT t\.tgisinternal/, "the filing trigger exists"],
    [/IF EXISTS \(SELECT 1 FROM public\.exam_categories WHERE group_id IS NULL\) THEN\s+RAISE EXCEPTION/, "nothing is left unfiled"],
    [
      /conrelid = 'public\.exam_categories'::regclass\s+AND confrelid = 'public\.exam_groups'::regclass\s+\) <> 1 THEN\s+RAISE EXCEPTION/,
      "exactly one foreign key from categories to groups (the embed the public read follows)",
    ],
    [/RAISE NOTICE 'exam groups: % groups, % rules, every category filed'/, "the closing notice"],
  ]) {
    assert(needle.test(CHECK), `the self-check does not check: ${what}`);
  }
  const calls = (CHECK.match(/public\.exam_group_for_category\(/g) ?? []).length;
  assert(calls >= 2, `the self-check must execute the matcher on a matching name and on an unmatched one (${calls} call(s))`);
  assert(/IS DISTINCT FROM v_others/.test(CHECK), "the unmatched name must be compared with Others");
});

test("NOTIFY pgrst is the last statement — the new table, column and FK reach the API without waiting for a cache refresh", () => {
  assert(CODE.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';"), "the file must end with NOTIFY pgrst, 'reload schema';");
});

test("the app names this file, and its group-name limit is the database's", () => {
  const lib = read("src/lib/examGroups.ts");
  assert(lib.includes('export const EXAM_GROUPS_MIGRATION = "20261202000000_exam_groups.sql";'), "examGroups.ts must name this migration in its 'needs migration' captions");
  const max = Number(/export const MAX_GROUP_NAME_LENGTH = (\d+);/.exec(lib)?.[1]);
  assert(CODE.includes(`CONSTRAINT exam_groups_name_length CHECK (char_length(name) <= ${max})`), `the table allows a different length than MAX_GROUP_NAME_LENGTH (${max})`);
  for (const fn of ["exam_group_ensure", "admin_rename_exam_group", "admin_add_exam_category", "admin_add_exam_group_rule"]) {
    assert(new RegExp(`char_length\\([a-z_]+\\) > ${max} THEN`).test(fnDef(fn).body), `${fn} does not refuse names over ${max} characters with its own message`);
  }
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
