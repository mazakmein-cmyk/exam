/**
 * QUESTION TOPICS — THE TWO MIGRATIONS, READ AS TEXT
 *
 * Run with: node src/__tests__/question-topics-sql.test.mjs
 *
 * question-topics-db.test.mjs EXECUTES these files in PGlite and is the real
 * proof of behaviour. This file covers what execution there cannot see, and
 * survives on a machine without PGlite:
 *
 *   - PGlite is PostgreSQL 19; production is 15. Syntax newer than 15 runs
 *     there without a word, so it is refused here by name.
 *   - Both files are pasted by hand into the Supabase SQL editor, in one go:
 *     no transaction statements, no psql meta-commands, balanced dollar quotes,
 *     a dependency guard that names the file to paste first.
 *   - The house rules for this project's migrations: SECURITY DEFINER pins
 *     search_path, revokes name anon AND authenticated, NOTIFY pgrst, a closing
 *     self-check that CALLS what it installs and rolls itself back.
 *   - The principle that nothing here may break authoring (P1) and nothing
 *     touches the student path (P2), in the shape of the triggers.
 *
 * Build contract: SPEC sections 2-4 (question topics).
 */

import { readFileSync } from "fs";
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

// Files flip between LF and CRLF by checkout; normalise once on read.
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");

const SCHEMA_FILE = "supabase/migrations/20261129000000_question_topics.sql";
const CRON_FILE = "supabase/migrations/20261129010000_topic_tagger_cron.sql";
const SCHEMA = read(SCHEMA_FILE);
const CRON = read(CRON_FILE);

// Comments stripped (whole-line and trailing), so prose describing a rule can
// neither satisfy nor trip it. No string in these files contains "--".
const code = (sql) => sql.replace(/--[^\n]*/g, "");
const SCHEMA_CODE = code(SCHEMA);
const CRON_CODE = code(CRON);
const flat = (s) => s.replace(/\s+/g, " ");

/** One function's whole definition, up to the next CREATE OR REPLACE FUNCTION. */
function fnBody(sql, name) {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert(start >= 0, `${name} is not defined`);
  const next = sql.indexOf("CREATE OR REPLACE FUNCTION", start + 1);
  return sql.slice(start, next === -1 ? sql.length : next);
}

/** The header of a definition: from CREATE to the opening dollar quote. */
function fnHeader(body) {
  const as = body.search(/\bAS \$[a-z_]*\$/);
  return as === -1 ? body : body.slice(0, as);
}

const definedIn = (sql) =>
  [...new Set([...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]))].sort();

// Written out from the build contract, not read from the migration.
const HELPERS = ["syllabus_norm_key", "syllabus_find_child", "syllabus_clean_name", "syllabus_resolve_child", "syllabus_exam_root_name", "syllabus_node_path"];
const WORKER = [
  "topic_tagger_secret_ok", "topic_tagger_backoff", "topic_tagger_reconcile", "topic_tagger_begin_run",
  "topic_tagger_claim", "topic_tagger_tree", "topic_tagger_apply", "topic_tagger_release",
  "topic_tagger_rest_key", "topic_tagger_clear_key", "topic_tagger_finish_run",
];
const CREATOR = ["get_question_topic_context", "set_question_topic"];
// The insert guard runs AS the inserting browser and asks this one helper
// whether a carried topic belongs to the new paper's exam.
const GUARD = ["question_topic_for_section"];
const ADMIN = [
  "admin_topic_tagger_gate", "admin_set_question_topics_access", "admin_get_all_users", "admin_syllabus_roots",
  "admin_syllabus_tree", "admin_syllabus_pending", "admin_syllabus_add", "admin_syllabus_rename",
  "admin_syllabus_approve", "admin_syllabus_merge", "admin_syllabus_move", "admin_syllabus_delete",
  "admin_syllabus_reject", "admin_syllabus_seed", "admin_topic_tagger_health", "admin_topic_needs_attention",
  "admin_set_question_topic", "admin_topic_retry", "admin_topic_tagger_set_enabled",
];
const SCHEMA_FNS = definedIn(SCHEMA);
const CRON_FNS = definedIn(CRON);

/** A text[] literal assigned to `name` inside a DO block, as a list. */
function arrayLiteral(block, name) {
  const m = new RegExp(`${name}\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];`).exec(block);
  assert(m, `no ${name} list`);
  return [...m[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]);
}
const LOCK = SCHEMA.slice(SCHEMA.indexOf("DO $lock$"), SCHEMA.indexOf("END $lock$;"));
const CHECK = SCHEMA.slice(SCHEMA.indexOf("DO $check$"));

console.log("\nQUESTION TOPICS — THE MIGRATIONS AS TEXT\n");

// ─── single-paste safety ─────────────────────────────────────────────────────
console.log("[1] Each file is one paste into the SQL editor");

test("each file opens with a guard that names the file to paste first", () => {
  const head = SCHEMA_CODE.slice(0, 600);
  assert(/DO \$\$[\s\S]*last_active_at[\s\S]*RAISE EXCEPTION 'apply 20261128000000_profiles_last_active\.sql first/.test(head),
    "the schema file must refuse to run before 20261128000000 (it carries admin_get_all_users forward from there)");
  assert(/to_regclass\('public\.topic_tagger_state'\)[\s\S]{0,200}RAISE EXCEPTION 'apply 20261129000000_question_topics\.sql first/.test(CRON_CODE.slice(0, 800)),
    "the scheduler file must refuse to run before the schema file");
});

test("no transaction statements and no psql meta-commands (the editor runs the file as one script)", () => {
  for (const [file, sql] of [[SCHEMA_FILE, SCHEMA_CODE], [CRON_FILE, CRON_CODE]]) {
    assert(!/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im.test(sql), `${file}: a top-level transaction statement`);
    assert(!/^\s*\\/m.test(sql), `${file}: a psql backslash command`);
    assert(sql.charCodeAt(0) !== 0xfeff, `${file}: starts with a byte-order mark`);
  }
});

test("every dollar quote is closed", () => {
  for (const [file, sql] of [[SCHEMA_FILE, SCHEMA_CODE], [CRON_FILE, CRON_CODE]]) {
    const tags = {};
    for (const m of sql.matchAll(/\$([a-z_]*)\$/g)) tags[m[1]] = (tags[m[1]] || 0) + 1;
    const odd = Object.entries(tags).filter(([, n]) => n % 2).map(([t]) => `$${t}$`);
    assert(odd.length === 0, `${file}: unbalanced ${odd.join(", ")}`);
  }
});

test("idempotent: every CREATE is IF NOT EXISTS / OR REPLACE, every trigger is dropped first, the state row never rotates", () => {
  for (const [file, sql] of [[SCHEMA_FILE, SCHEMA_CODE], [CRON_FILE, CRON_CODE]]) {
    // CREATE POLICY has no IF NOT EXISTS in 15; policies are checked for a DROP below.
    const bare = [...sql.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX|FUNCTION|VIEW|EXTENSION) (?!IF NOT EXISTS)/g)];
    assert(bare.length === 0, `${file}: ${bare.map((m) => m[0]).join(", ")}`);
    for (const m of sql.matchAll(/CREATE TRIGGER ([a-z_]+)/g)) {
      assert(sql.indexOf(`DROP TRIGGER IF EXISTS ${m[1]} `) !== -1 && sql.indexOf(`DROP TRIGGER IF EXISTS ${m[1]} `) < m.index,
        `${file}: trigger ${m[1]} is not dropped before it is created`);
    }
  }
  for (const m of SCHEMA_CODE.matchAll(/CREATE POLICY "?([^"\s]+)"?\s+ON\s+([a-z_.]+)/g)) {
    assert(SCHEMA_CODE.includes(`DROP POLICY IF EXISTS "${m[1]}" ON ${m[2]}`) || SCHEMA_CODE.includes(`DROP POLICY IF EXISTS ${m[1]} ON ${m[2]}`),
      `policy ${m[1]} is not dropped first`);
  }
  assert(/INSERT INTO public\.topic_tagger_state \(id, secret\)\s*VALUES \(true, replace\(gen_random_uuid\(\)::text \|\| gen_random_uuid\(\)::text, '-', ''\)\)\s*ON CONFLICT \(id\) DO NOTHING;/.test(SCHEMA_CODE),
    "the secret is created once — a re-paste must not lock the scheduler out");
});

// ─── Postgres 15 ─────────────────────────────────────────────────────────────
console.log("\n[2] Postgres 15 — what PGlite (19) would accept without a word");

test("no syntax or built-in newer than PostgreSQL 15", () => {
  const NEWER = [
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
    [/\brandom\s*\(\s*[^)\s]/i, "random(min, max) (17)"],
    [/\buuid_extract_\w+\s*\(/i, "uuid_extract_* (17)"],
    [/\bto_(bin|oct)\s*\(/i, "to_bin/to_oct (17)"],
    [/\buuidv[47]\s*\(/i, "uuidv4/uuidv7 (18)"],
    [/\bcasefold\s*\(/i, "casefold() (18)"],
    [/\bcrc32c?\s*\(/i, "crc32 (18)"],
    [/\bRETURNING\s+(OLD|NEW)\./i, "RETURNING OLD/NEW (18)"],
    [/\bGENERATED ALWAYS AS\s*\((?:[^()]|\([^()]*\))*\)(?!\s*STORED)/i, "a generated column that is not STORED (VIRTUAL is 18)"],
    [/\bNOT\s+NULL\s+NOT\s+VALID\b/i, "NOT NULL NOT VALID (18)"],
    [/\bjsonb_strip_nulls\s*\([^)]*,/i, "jsonb_strip_nulls(x, strip_in_arrays) (18)"],
  ];
  const found = [];
  for (const [file, sql] of [[SCHEMA_FILE, SCHEMA_CODE], [CRON_FILE, CRON_CODE]]) {
    for (const [re, what] of NEWER) {
      const m = re.exec(sql);
      if (m) found.push(`${file}: ${what} — "${m[0].slice(0, 60)}"`);
    }
  }
  assert(found.length === 0, found.join("\n       "));
});

test("no extension in the schema file; the scheduler file creates only pg_cron and pg_net", () => {
  assert(!/CREATE EXTENSION/i.test(SCHEMA_CODE), "the schema paste must not depend on an extension");
  const ext = [...CRON_CODE.matchAll(/CREATE EXTENSION IF NOT EXISTS (\w+)/g)].map((m) => m[1]).sort();
  assert(JSON.stringify(ext) === JSON.stringify(["pg_cron", "pg_net"]), `extensions: ${ext.join(", ")}`);
  assert(CRON_CODE.includes("CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;"), "pg_net goes in the extensions schema, as Supabase installs it");
});

// ─── what must exist ─────────────────────────────────────────────────────────
console.log("\n[3] Everything the contract names is defined");

test("every helper, worker, creator and admin function of the contract, and the tick", () => {
  const missing = [...HELPERS, ...WORKER, ...CREATOR, ...ADMIN].filter((n) => !SCHEMA_FNS.includes(n));
  assert(missing.length === 0, `not defined in the schema file: ${missing.join(", ")}`);
  assert(CRON_FNS.length === 1 && CRON_FNS[0] === "topic_tagger_tick", `the scheduler file defines exactly topic_tagger_tick: ${CRON_FNS.join(", ")}`);
});

test("the signatures the edge function and the client call by argument name", () => {
  const SIG = {
    syllabus_norm_key: "p_name text",
    syllabus_find_child: "p_parent uuid, p_name text",
    syllabus_resolve_child: "p_parent uuid, p_name text, p_origin text",
    topic_tagger_secret_ok: "p_secret text",
    topic_tagger_backoff: "p_attempts int",
    topic_tagger_reconcile: "p_limit int DEFAULT 500",
    topic_tagger_begin_run: "p_trigger text, p_budget_seconds int DEFAULT 140",
    topic_tagger_claim: "p_run uuid, p_limit int DEFAULT 60, p_lease_seconds int DEFAULT 300",
    topic_tagger_tree: "p_root uuid",
    topic_tagger_apply: "p_run uuid, p_results jsonb",
    topic_tagger_release: "p_question_ids uuid[]",
    topic_tagger_rest_key: "p_slot text, p_seconds int, p_reason text",
    topic_tagger_clear_key: "p_slot text",
    topic_tagger_finish_run: "p_run uuid, p_stats jsonb, p_state jsonb DEFAULT '{}'",
    get_question_topic_context: "p_exam_id uuid",
    set_question_topic: "p_question_id uuid, p_topic_id uuid",
    admin_set_question_topics_access: "target_user_id uuid, allow boolean",
    admin_syllabus_tree: "p_root uuid",
    admin_syllabus_pending: "p_limit int DEFAULT 200",
    admin_syllabus_add: "p_parent uuid, p_name text",
    admin_syllabus_rename: "p_node uuid, p_name text",
    admin_syllabus_approve: "p_node_ids uuid[]",
    admin_syllabus_merge: "p_from uuid, p_into uuid",
    admin_syllabus_move: "p_node uuid, p_new_parent uuid",
    admin_syllabus_delete: "p_node uuid",
    admin_syllabus_reject: "p_node uuid",
    admin_syllabus_seed: "p_exam text, p_tree jsonb",
    admin_topic_needs_attention: "p_limit int DEFAULT 100",
    admin_set_question_topic: "p_question_id uuid, p_topic_id uuid",
    admin_topic_retry: "p_question_ids uuid[] DEFAULT NULL",
    admin_topic_tagger_set_enabled: "p_enabled boolean",
  };
  const norm = (s) => flat(s).replace(/\binteger\b/g, "int").replace(/::jsonb/g, "").replace(/\s*,\s*/g, ", ").replace(/\(\s+|\s+\)/g, "").trim();
  const wrong = [];
  for (const [name, want] of Object.entries(SIG)) {
    const m = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(([^)]*(?:\\([^)]*\\)[^)]*)*)\\)`).exec(SCHEMA_CODE);
    const got = m ? norm(m[1]) : "(missing)";
    if (got !== norm(want)) wrong.push(`${name}(${got}) — contract: (${want})`);
  }
  assert(wrong.length === 0, wrong.join("\n       "));
});

test("the tables, columns, indexes and the five triggers", () => {
  for (const t of ["syllabus_nodes", "syllabus_aliases", "question_topic_queue", "topic_tagger_state", "topic_tagger_key_rest", "topic_tagger_runs"]) {
    assert(SCHEMA_CODE.includes(`CREATE TABLE IF NOT EXISTS public.${t} (`), `table ${t}`);
    assert(SCHEMA_CODE.includes(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`), `row level security on ${t}`);
    assert(SCHEMA_CODE.includes(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated;`), `${t}: revoke that names anon and authenticated`);
  }
  assert(/norm_key\s+text GENERATED ALWAYS AS \(public\.syllabus_norm_key\(name\)\) STORED/.test(SCHEMA_CODE), "the key is a STORED generated column");
  assert(/CREATE UNIQUE INDEX IF NOT EXISTS \w+\s+ON public\.syllabus_nodes \(norm_key\) WHERE parent_id IS NULL/.test(SCHEMA_CODE), "one exam per key");
  assert(/CREATE UNIQUE INDEX IF NOT EXISTS \w+\s+ON public\.syllabus_nodes \(parent_id, norm_key\) WHERE parent_id IS NOT NULL/.test(SCHEMA_CODE), "one entry per key under a parent");
  assert(/CREATE INDEX IF NOT EXISTS idx_pq_untagged\s+ON public\.parsed_questions \(created_at DESC\) WHERE topic_id IS NULL/.test(SCHEMA_CODE), "idx_pq_untagged");
  assert(/CREATE INDEX IF NOT EXISTS idx_pq_topic\s+ON public\.parsed_questions \(topic_id\) WHERE topic_id IS NOT NULL/.test(SCHEMA_CODE), "idx_pq_topic");
  assert(SCHEMA_CODE.includes("ALTER TABLE public.parsed_questions ADD COLUMN IF NOT EXISTS topic_id uuid;") &&
    SCHEMA_CODE.includes("ALTER TABLE public.parsed_questions ADD COLUMN IF NOT EXISTS topic_source text;"), "two nullable columns");
  assert(/FOREIGN KEY \(topic_id\) REFERENCES public\.syllabus_nodes\(id\);/.test(SCHEMA_CODE),
    "topic_id references the tree with NO ACTION — a node in use cannot vanish (no ON DELETE clause)");
  assert(SCHEMA_CODE.includes("CHECK (topic_source IS NULL OR topic_source IN ('ai', 'manual'))"), "the source check");
  assert(!/CHECK \([^)]*topic_id[^)]*topic_source|CHECK \([^)]*topic_source[^)]*topic_id/.test(SCHEMA_CODE), "no pair CHECK between the two columns (P1)");
  for (const trg of ["syllabus_nodes_shape", "parsed_questions_topic_guard_ins", "parsed_questions_topic_guard_upd", "parsed_questions_topic_requeue", "exams_topic_requeue"]) {
    assert(SCHEMA_CODE.includes(`CREATE TRIGGER ${trg}`), `trigger ${trg}`);
  }
  const ALTER = [
    "ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_question_topics boolean;",
    "UPDATE public.profiles SET can_view_question_topics = false WHERE can_view_question_topics IS NULL;",
    "ALTER TABLE public.profiles ALTER COLUMN can_view_question_topics SET DEFAULT false;",
    "ALTER TABLE public.profiles ALTER COLUMN can_view_question_topics SET NOT NULL;",
  ];
  let at = -1;
  for (const step of ALTER) {
    const i = SCHEMA_CODE.indexOf(step);
    assert(i > at, `the grant column's four idempotent steps, in order: ${step}`);
    at = i;
  }
  assert(!/public_profiles/.test(SCHEMA_CODE), "the grant is not added to public_profiles");
});

// ─── P1 / P2 ─────────────────────────────────────────────────────────────────
console.log("\n[4] Authoring cannot break; students are not touched");

test("every trigger on parsed_questions and exams is WHEN-gated", () => {
  for (const m of SCHEMA_CODE.matchAll(/CREATE TRIGGER (\w+)\s+([\s\S]*?)EXECUTE FUNCTION/g)) {
    if (!/ON public\.(parsed_questions|exams)\b/.test(m[2])) continue;
    assert(/\bWHEN \(/.test(m[2]), `${m[1]} runs on every write — it must be WHEN-gated`);
  }
  assert(flat(SCHEMA_CODE).includes("BEFORE INSERT ON public.parsed_questions FOR EACH ROW WHEN (NEW.topic_id IS NOT NULL OR NEW.topic_source IS NOT NULL)"), "insert guard gate");
  assert(flat(SCHEMA_CODE).includes("BEFORE UPDATE ON public.parsed_questions FOR EACH ROW WHEN (NEW.topic_id IS DISTINCT FROM OLD.topic_id OR NEW.topic_source IS DISTINCT FROM OLD.topic_source)"), "update guard gate");
  assert(flat(SCHEMA_CODE).includes("AFTER UPDATE OF text, image_url, image_urls ON public.parsed_questions FOR EACH ROW WHEN (OLD.text IS DISTINCT FROM NEW.text OR OLD.image_url IS DISTINCT FROM NEW.image_url OR OLD.image_urls IS DISTINCT FROM NEW.image_urls)"), "requeue gate compares values");
  assert(flat(SCHEMA_CODE).includes("AFTER UPDATE OF exam_category ON public.exams FOR EACH ROW WHEN (OLD.exam_category IS DISTINCT FROM NEW.exam_category)"), "exam gate");
});

test("the guard never raises and lets server-side writers through; the bookkeeping triggers swallow their errors", () => {
  const guard = fnBody(SCHEMA_CODE, "parsed_questions_topic_guard");
  assert(!/RAISE/.test(guard), "the guard must never raise on a creator's write");
  assert(!/SECURITY DEFINER/.test(fnHeader(guard)), "the guard looks at current_user, so it is SECURITY INVOKER");
  assert(guard.includes("IF current_user NOT IN ('authenticated', 'anon') THEN"), "server-side writers pass untouched");
  assert(/NEW\.topic_id := OLD\.topic_id;\s*NEW\.topic_source := OLD\.topic_source;/.test(guard), "a browser's update keeps the old topic silently");
  for (const name of ["parsed_questions_topic_requeue", "exams_topic_requeue"]) {
    const body = fnBody(SCHEMA_CODE, name);
    assert(/SECURITY DEFINER/.test(fnHeader(body)), `${name} is SECURITY DEFINER (the queue has no grant)`);
    // The handler records the swallowed error (P4) inside its own swallowing block, so it cannot raise either.
    assert(
      /EXCEPTION WHEN OTHERS THEN\s*v_err := SQLERRM;\s*BEGIN\s*INSERT INTO public\.topic_tagger_runs \(trigger, finished_at, error\)[\s\S]*?EXCEPTION WHEN OTHERS THEN\s*NULL;\s*END;\s*END;\s*RETURN NULL;\s*END;/.test(body),
      `${name}: the whole body is wrapped in EXCEPTION WHEN OTHERS, which records the error inside a block that swallows its own`
    );
    assert(!/RAISE/.test(body), `${name} must not raise`);
  }
});

test("nothing on the student path: no trigger, policy or grant on attempts or responses, the student view untouched", () => {
  for (const t of ["attempts", "exam_attempts", "responses", "user_responses", "live_questions", "parsed_questions_student"]) {
    assert(!new RegExp(`\\bpublic\\.${t}\\b`).test(SCHEMA_CODE + CRON_CODE), `${t} must not appear in the code of either file`);
  }
  assert(!/\b(CREATE|DROP) POLICY\b[^;]*ON public\.parsed_questions\b/.test(SCHEMA_CODE), "no policy change on parsed_questions");
});

// ─── privileges ──────────────────────────────────────────────────────────────
console.log("\n[5] Who may call what");

test("every SECURITY DEFINER function pins SET search_path = public", () => {
  const loose = [];
  for (const [file, sql] of [[SCHEMA_FILE, SCHEMA_CODE], [CRON_FILE, CRON_CODE]]) {
    for (const name of definedIn(sql)) {
      const header = fnHeader(fnBody(sql, name));
      if (/SECURITY DEFINER/.test(header) && !/SET search_path = public\b/.test(header)) loose.push(`${file}: ${name}`);
    }
  }
  assert(loose.length === 0, `SECURITY DEFINER without search_path: ${loose.join(", ")}`);
  for (const name of [...WORKER.filter((n) => n !== "topic_tagger_backoff"), ...CREATOR, ...GUARD, ...ADMIN]) {
    assert(/SECURITY DEFINER/.test(fnHeader(fnBody(SCHEMA_CODE, name))), `${name} must be SECURITY DEFINER — its tables have no policy and no grant`);
  }
  assert(/SECURITY DEFINER/.test(fnHeader(fnBody(CRON_CODE, "topic_tagger_tick"))), "topic_tagger_tick is SECURITY DEFINER");
});

test("the lock block lists every function the file defines exactly once, in the right group", () => {
  const service = arrayLiteral(LOCK, "v_service");
  const authed = arrayLiteral(LOCK, "v_authed");
  const both = [...service, ...authed];
  assert(new Set(both).size === both.length, "a function is listed twice");
  const unlisted = SCHEMA_FNS.filter((n) => !both.includes(n));
  assert(unlisted.length === 0, `defined but never locked down (Supabase grants it to anon by default): ${unlisted.join(", ")}`);
  const ghosts = both.filter((n) => !SCHEMA_FNS.includes(n));
  assert(ghosts.length === 0, `listed but not defined: ${ghosts.join(", ")}`);
  assert(JSON.stringify([...authed].sort()) === JSON.stringify([...CREATOR, ...GUARD, ...ADMIN].sort()), `signed-in users get exactly the creator and admin functions and the guard's helper: ${authed.join(", ")}`);
  for (const n of [...HELPERS, ...WORKER]) assert(service.includes(n), `${n} must be service-role only`);
  assert(LOCK.includes("'REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated'"), "the revoke names anon and authenticated");
  assert(LOCK.includes("'GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role'"), "creator/admin grant");
  assert(LOCK.includes("'GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role'"), "service-role grant");
  assert(JSON.stringify(arrayLiteral(CHECK, "v_service")) === JSON.stringify(service) &&
    JSON.stringify(arrayLiteral(CHECK, "v_authed")) === JSON.stringify(authed),
    "the self-check verifies the same two lists the lock block applies");
});

test("the tick is closed to browsers; no REVOKE in either file leaves anon or authenticated out", () => {
  assert(CRON_CODE.includes("REVOKE ALL ON FUNCTION public.topic_tagger_tick() FROM PUBLIC, anon, authenticated;"), "tick revoke");
  for (const [file, sql] of [[SCHEMA_FILE, SCHEMA], [CRON_FILE, CRON]]) {
    for (const m of sql.match(/REVOKE (EXECUTE|ALL) ON (FUNCTION|TABLE)[\s\S]*?;/g) ?? []) {
      const tail = m.replace(/\s+/g, " ").split("FROM").pop() ?? "";
      assert(/anon/.test(tail) && /authenticated/.test(tail), `${file}: ${m.replace(/\s+/g, " ").slice(0, 90)}`);
    }
  }
});

test("every admin function opens with the house gate, verbatim; the edge gate also refuses a missing e-mail", () => {
  const GATE = "IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN\n    RAISE EXCEPTION 'Access Denied: Admin privileges required.';";
  const ungated = ADMIN.filter((n) => !fnBody(SCHEMA_CODE, n).includes(GATE));
  assert(ungated.length === 0, `no admin gate: ${ungated.join(", ")}`);
  assert(/IF auth\.jwt\(\) ->> 'email' IS NULL THEN\s*RAISE EXCEPTION 'Access Denied/.test(fnBody(SCHEMA_CODE, "admin_topic_tagger_gate")),
    "admin_topic_tagger_gate fronts an unauthenticated edge function: NULL NOT IN (...) must not pass");
  const access = fnBody(SCHEMA_CODE, "admin_set_question_topics_access");
  assert(!/INSERT INTO public\.profiles/.test(access), "the grant setter updates, never creates a profile");
});

test("admin_get_all_users is carried forward with every old column and the grant appended last", () => {
  const i = SCHEMA_CODE.indexOf("CREATE OR REPLACE FUNCTION public.admin_get_all_users(");
  assert(i > 0 && SCHEMA_CODE.slice(i, i + 600).includes("RETURNS TABLE"), "admin-list-row-cap reads RETURNS TABLE within 600 characters");
  assert(SCHEMA_CODE.indexOf("DROP FUNCTION IF EXISTS public.admin_get_all_users();") < i, "dropped first — the return type changed");
  const cols = /RETURNS TABLE \(([\s\S]*?)\)\s*LANGUAGE/.exec(SCHEMA_CODE.slice(i))[1].split(",").map((c) => c.trim().split(/\s+/)[0]);
  const want = ["id", "email", "phone", "user_type", "username", "created_at", "is_verified", "last_sign_in_at", "exams_created",
    "exams_attempted", "can_set_paper_type", "can_use_ai_import", "last_active_at", "can_view_question_topics"];
  assert(JSON.stringify(cols) === JSON.stringify(want), `columns: ${cols.join(", ")}`);
  const body = fnBody(SCHEMA_CODE, "admin_get_all_users");
  for (const needle of ["public.admin_engaged_sittings(u.id)", "greatest(p.last_active_at, u.last_sign_in_at) AS last_active_at",
    "coalesce(p.can_view_question_topics, false) AS can_view_question_topics", "ORDER BY u.created_at DESC"]) {
    assert(body.includes(needle), `carried-forward body lost: ${needle}`);
  }
});

// ─── the canonical key ───────────────────────────────────────────────────────
console.log("\n[6] The canonical key");

test("syllabus_norm_key is IMMUTABLE, portable across locales, and documents the re-key", () => {
  const header = fnHeader(fnBody(SCHEMA_CODE, "syllabus_norm_key"));
  assert(/RETURNS text/.test(header) && /\bIMMUTABLE\b/.test(header), "IMMUTABLE text — it feeds a generated column");
  const body = fnBody(SCHEMA_CODE, "syllabus_norm_key");
  assert(!/\blower\s*\(/.test(body), "lower() follows the server locale; the key must not");
  assert(/COLLATE "C"/.test(body), "the sort is byte order");
  assert(/UPDATE public\.syllabus_nodes SET name = name/.test(SCHEMA), "the comment says how to rewrite stored keys after a change");
  assert(/COMMENT ON FUNCTION public\.syllabus_norm_key\(text\) IS[\s\S]{0,400}SET name = name/.test(SCHEMA), "and so does the function comment");
});

// ─── self-checks ─────────────────────────────────────────────────────────────
console.log("\n[7] The paste proves itself — by calling, then undoing");

test("the schema self-check calls every worker function and the creator/admin paths, then rolls back", () => {
  for (const name of [...WORKER, ...CREATOR, ...ADMIN.filter((n) => n !== "admin_get_all_users")]) {
    assert(new RegExp(`public\\.${name}\\(`).test(code(CHECK)), `the self-check never calls ${name}`);
  }
  assert(/FROM public\.admin_get_all_users\(\)/.test(CHECK), "the self-check reads admin_get_all_users");
  assert(/RAISE EXCEPTION USING ERRCODE = 'QT001'[\s\S]*EXCEPTION WHEN SQLSTATE 'QT001' THEN\s*NULL;/.test(CHECK), "the probe is undone by its own private error");
  assert(/has_function_privilege\('anon'/.test(CHECK) && /has_function_privilege\('service_role'/.test(CHECK), "privileges checked both directions");
  assert(/length\(v_secret\) <> 64/.test(CHECK), "the state row and its 64-character secret");
  assert(/RAISE NOTICE 'question topics installed/.test(CHECK) && CHECK.trimEnd().endsWith("END $check$;"), "ends with its notice");
});

test("NOTIFY pgrst in both files", () => {
  assert(SCHEMA_CODE.includes("NOTIFY pgrst, 'reload schema';") && CRON_CODE.includes("NOTIFY pgrst, 'reload schema';"));
});

// ─── the scheduler ───────────────────────────────────────────────────────────
console.log("\n[8] The scheduler");

test("one marked setting: the .env project's function URL, with the config.toml warning", () => {
  assert(CRON_CODE.includes("SET function_url = 'https://dwqlxyvrlrwzjwmjiost.supabase.co/functions/v1/topic-tagger'"), "pre-filled with the .env project");
  assert(/config\.toml\s*\n--\s*names a DIFFERENT project/.test(CRON) || /config\.toml[\s\S]{0,40}DIFFERENT project/.test(CRON), "the comment warns that config.toml names another project");
});

test("the tick posts with the secret, a timeout, and never raises after the reconcile", () => {
  const tick = fnBody(CRON_CODE, "topic_tagger_tick");
  assert(/PERFORM public\.topic_tagger_reconcile\(500\);\s*BEGIN/.test(tick), "reconcile first, then the guarded block");
  assert(flat(tick).includes("'x-tagger-secret', v_state.secret"), "the secret header");
  assert(tick.includes("body := jsonb_build_object('action', 'tick')"), "the tick body");
  assert(tick.includes("timeout_milliseconds := 10000"), "a bounded request");
  assert(tick.includes("interval '14 days'"), "old runs are trimmed");
  for (const reason of ["idle", "disabled", "running", "paused", "no_url", "error"]) {
    assert(tick.includes(`'reason', '${reason}'`), `the ${reason} answer`);
  }
  assert(/EXCEPTION WHEN OTHERS THEN\s*v_error := left\(SQLERRM, 500\);/.test(tick), "a failed tick returns its error instead of raising");
});

test("both jobs are replaced by name, never doubled; the self-check runs a tick and undoes it", () => {
  const jobs = CRON_CODE.slice(CRON_CODE.indexOf("DO $jobs$"), CRON_CODE.indexOf("END $jobs$;"));
  assert(jobs.indexOf("cron.unschedule(j.jobname)") < jobs.indexOf("cron.schedule("), "unschedule before schedule");
  assert(/WHERE j\.jobname IN \('topic-tagger-tick', 'topic-tagger-housekeeping'\)/.test(jobs), "only when present");
  assert(flat(jobs).includes("'topic-tagger-tick', '* * * * *', 'SELECT public.topic_tagger_tick()'"), "every minute");
  assert(flat(jobs).includes("'topic-tagger-housekeeping', '17 3 * * *', 'DELETE FROM cron.job_run_details WHERE end_time < now() - interval ''3 days'''"), "daily trim");
  const check = CRON_CODE.slice(CRON_CODE.indexOf("DO $check$"));
  assert(
    /v_tick := public\.topic_tagger_tick\(\);\s*PERFORM net\.http_post\([^;]*\);\s*RAISE EXCEPTION USING ERRCODE = 'QT002'/.test(check),
    "the trial tick and a trial pg_net call are made, then both are undone");
  // The trial tick returns BEFORE its own http_post whenever nothing is due, a run
  // holds the lease or the worker has paused itself — the likely state right after
  // "Run now". So the check calls pg_net itself, with the argument names the tick
  // uses: a different call would prove a different signature.
  const trial = /PERFORM net\.http_post\(([^;]*)\);/.exec(check)?.[1] ?? "";
  const tickCall = /SELECT net\.http_post\(([^;]*?)\)\s*INTO v_request;/.exec(fnBody(CRON_CODE, "topic_tagger_tick"))?.[1] ?? "";
  for (const arg of ["url :=", "headers :=", "body :=", "timeout_milliseconds :="]) {
    assert(tickCall.includes(arg), `the tick's own pg_net call names ${arg}`);
    assert(trial.includes(arg), `the trial pg_net call names ${arg} as the tick does`);
  }
  assert(!trial.includes("x-tagger-secret") && !trial.includes("'action'"), "the trial call carries neither the secret nor an action: sent by mistake, it could start nothing");
  assert(/RAISE NOTICE 'topic tagger scheduler installed/.test(check), "ends with its notice");
});

// ─── Results ────────────────────────────────────────────────────────────────
console.log("\n[9] The worker and the admin never WAIT on a creator's question row");

// A deadlock needs each side to wait on the other. A creator's reorder locks a
// whole section in its own order while topic_tagger_apply keeps every row it
// has written until it commits; if the worker waited for a question row,
// Postgres could cancel the CREATOR's save to break the cycle (P1). PGlite is
// one connection and cannot stage that race, so the rule is pinned here.
// SKIP LOCKED never waits either: the category trigger and the reconcile's
// backstop move the rows they can take and leave a busy row to the worker.
test("every row lock taken on parsed_questions is NOWAIT or SKIP LOCKED", () => {
  const locks = [...SCHEMA_CODE.matchAll(/FROM public\.parsed_questions[^;]*?FOR (?:NO KEY )?UPDATE([^;]*);/g)];
  assert(locks.length >= 6, `expected the apply, claim, merge, reject, category-trigger and backstop locks, found ${locks.length}`);
  for (const m of locks) {
    assert(/^\s+(OF \w+\s+)?(NOWAIT|SKIP LOCKED)\b/.test(m[1]), `a lock on parsed_questions waits: ${flat(m[0]).slice(0, 140)}`);
  }
  // NO KEY: neither changes a key column, and FOR UPDATE would also collide
  // with the KEY SHARE lock a student's answer insert holds on the question.
  for (const fn of ["exams_topic_requeue", "topic_tagger_reconcile"]) {
    assert(fnBody(SCHEMA_CODE, fn).includes("FOR NO KEY UPDATE OF q SKIP LOCKED"), `${fn} must take question rows with FOR NO KEY UPDATE ... SKIP LOCKED`);
  }
});

test("a busy question is left for later by the worker, and reported to the admin as 'try again'", () => {
  const apply = code(fnBody(SCHEMA, "topic_tagger_apply"));
  assert(/EXCEPTION WHEN lock_not_available THEN\s+v_busy := true;/.test(apply), "apply does not catch lock_not_available");
  assert(apply.includes("WHEN 'busy' THEN 'failed'"), "a busy unit must come back as 'failed', a status the function already knows");
  const busyBranch = apply.slice(apply.indexOf("ELSIF v_status = 'busy' THEN"), apply.indexOf("v_out := v_out ||"));
  assert(busyBranch.length > 0 && !/UPDATE|DELETE|INSERT/.test(busyBranch),
    "a busy unit must not touch its queue row — that write could wait on the very save that made it busy");

  const claim = code(fnBody(SCHEMA, "topic_tagger_claim"));
  assert(/lock_not_available THEN\s+v_busy := true;\s+END;\s+IF v_busy THEN\s+CONTINUE;/.test(claim),
    "claim must skip a unit whose rows a creator is saving, before inherit/remap write them");
  const claimLock = claim.indexOf("FOR NO KEY UPDATE NOWAIT");
  assert(claimLock > 0, "the claim takes the unit's question rows FOR NO KEY UPDATE NOWAIT");
  assert(claim.indexOf("SET topic_id = v_donor") > 0 && claimLock < claim.indexOf("SET topic_id = v_donor"),
    "the NOWAIT lock must come before the inherit write");
  assert(claimLock < claim.indexOf("SET topic_id = NULL"),
    "and before a foreign topic is cleared");
  // The foreign remap/clear is only ever done under that lock, and the present
  // path shown to the tagger is only ever a topic of the unit's own exam. Both
  // are concurrency rules a one-connection test cannot exercise.
  assert(/v_foreign := v_locked AND EXISTS/.test(claim), "a foreign topic is only acted on when the unit's rows are locked");
  assert(/tp\.root_id = v_root/.test(claim), "the present-path query filters on the unit's own root");

  for (const fn of ["syllabus_merge_nodes", "admin_syllabus_reject"]) {
    const body = code(fnBody(SCHEMA, fn));
    assert(body.includes("SYLLABUS_BUSY:"), `${fn} must refuse with SYLLABUS_BUSY instead of waiting`);
    assert(body.indexOf("FOR UPDATE NOWAIT") < body.indexOf("UPDATE public.parsed_questions"),
      `${fn}: the NOWAIT lock must come before the write`);
  }
});

console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
