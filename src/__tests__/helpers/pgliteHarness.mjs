/**
 * A POSTGRES THAT ACTUALLY RUNS THE MIGRATIONS
 *
 * Not a test file — a helper for the tests that EXECUTE SQL:
 *   src/__tests__/question-topics-db.test.mjs
 *   src/__tests__/topic-tagger-e2e.test.mjs
 *   src/__tests__/syllabus-seed-loads.test.mjs
 *
 * WHY THIS EXISTS
 * Migrations here are pasted by hand, and until now every test read them as
 * text. Text cannot tell you that a plpgsql body raises the first time control
 * reaches a statement — which is how two function bodies shipped broken for
 * eight migrations. PGlite is Postgres compiled to WebAssembly: it runs the
 * real files, with real roles, real row level security and real triggers, in
 * about two seconds and with nothing to install but one npm package.
 *
 * WHAT IT IS NOT
 * PGlite reports itself as PostgreSQL 19; production is 15. It accepts newer
 * syntax without a murmur, so "it ran here" is not "it runs there". The static
 * test (question-topics-sql.test.mjs) carries the version-specific checks, and
 * the migration's own closing self-check runs the same paths again on the real
 * database at paste time.
 *
 * It is also one connection: nothing here can prove what two transactions do to
 * each other.
 *
 * OPTIONAL BY DESIGN
 * PGlite is NOT in package.json. When it is not installed, createHarness()
 * prints one loud SKIP line and exits 0, like every other optional tool in this
 * suite:
 *     npm i --no-save @electric-sql/pglite
 *
 * HOW A TEST USES IT
 *     import { createHarness } from "./helpers/pgliteHarness.mjs";
 *     const h = await createHarness();            // Supabase-like base + both migrations
 *     const uid = await h.createUser({ email: "c@x.in", grant: true });
 *     const exam = await h.createExam(uid, { category: "JEE Main", languages: ["en", "hi"] });
 *     await h.asUser(uid, "c@x.in", () => h.exec("insert into public.parsed_questions ..."));
 *     const claim = await h.asService(() => h.rpc("topic_tagger_claim", { p_run: runId, p_limit: 60 }));
 *     const roots = await h.asAdmin(() => h.rpc("admin_syllabus_roots"));
 *     await h.close();
 *
 *   createHarness(options)
 *     migrations   files to apply, in order      default: the two question-topics files
 *     times        how often each is applied     default 1 (the DB test passes 2: idempotency)
 *     cron         "stub" | "none"               default "stub": stand-in cron/net schemas are
 *                                                created right before the cron migration
 *     exitIfMissing                              default true: SKIP + exit 0 without PGlite
 *
 *   h.query(sql, params) -> rows      h.one(...) -> first row      h.value(...) -> first column
 *   h.exec(sql)                       several statements, no parameters
 *   h.rpc(name, args)                 SELECT public.<name>(<arg> := ...) -> the value it returns.
 *                                     Argument NAMES are sent as written, so a wrong name fails
 *                                     here exactly as it would through PostgREST.
 *   h.rpcRows(name, args)             the same for functions that RETURN TABLE
 *   h.asUser(uid, email, fn)          run fn as a signed-in browser (role authenticated + JWT claims)
 *   h.asAnon(fn) / h.asService(fn) / h.asAdmin(fn)
 *   h.client(as)                      a supabase-js-shaped { rpc(name, args) -> { data, error } }
 *                                     bound to "service" | "admin" | "anon" | { uid, email }
 *   h.applyMigration(file)            apply (or re-apply) one migration; resolves to its NOTICEs
 *   h.runCronJob(name)                execute a stub cron job's command, as pg_cron would
 *   h.createUser / createExam / addQuestion        small fixtures (see below)
 *   h.notices                         every RAISE NOTICE seen while applying migrations
 *
 * Roles do not nest surprisingly: each as*() restores whatever was in effect
 * before it, including when fn throws.
 */

import { existsSync, readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const ROOT = resolve(__dirname, "../../..");
export const MIGRATIONS_DIR = resolve(ROOT, "supabase/migrations");

export const QUESTION_TOPICS_MIGRATION = "20261129000000_question_topics.sql";
export const TOPIC_TAGGER_CRON_MIGRATION = "20261129010000_topic_tagger_cron.sql";
export const QUESTION_TOPICS_MIGRATIONS = [QUESTION_TOPICS_MIGRATION, TOPIC_TAGGER_CRON_MIGRATION];

/** Real predecessor migrations the base schema is finished with (they exist in the repo). */
const PREDECESSORS = ["20260912000000_ai_pdf_import.sql", "20261128000000_profiles_last_active.sql"];

export const PGLITE_SKIP_LINE = "SKIP — install with: npm i --no-save @electric-sql/pglite";

/** Files on this checkout are CRLF or LF per file; SQL does not care, regexes do. */
export function readMigration(file) {
  return readFileSync(resolve(MIGRATIONS_DIR, file), "utf-8").replace(/\r\n/g, "\n");
}

/** PGlite's class, or null when the package is not installed. */
export async function loadPGlite() {
  try {
    const mod = await import("@electric-sql/pglite");
    return mod.PGlite ?? null;
  } catch {
    return null;
  }
}

/** The one loud line, then exit 0: a missing optional tool never fails the suite. */
export function skipWithoutPGlite() {
  console.log(`\n  ⏭  ${PGLITE_SKIP_LINE}\n`);
  process.exit(0);
}

// ─────────────────────────────────────────────────────────────────────────────
// The JavaScript reference for public.syllabus_norm_key
//
// It is the app's own twin, src/lib/syllabusKey.js — the code the admin console
// runs to match a starter file to its exam — so the DB test holds the SQL
// function to exactly that, not to a copy of it. If the canonical key ever
// changes, it changes in three places at once: the SQL function, that module,
// and the seed validator (scripts/validate-syllabus-seed.cjs keeps its own copy).
// ─────────────────────────────────────────────────────────────────────────────
export {
  SYLLABUS_KEY_STOP_WORDS as NORM_KEY_STOP_WORDS,
  SYLLABUS_KEY_IRREGULARS as NORM_KEY_IRREGULARS,
  syllabusKey as normKeyReference,
} from "../../lib/syllabusKey.js";

// ─────────────────────────────────────────────────────────────────────────────
// What a fresh Supabase project already has
//
// The three roles, the auth schema, and — the part that matters most — the
// default privileges. A Supabase project grants EVERYTHING on every new table
// and EXECUTE on every new function in public directly to anon, authenticated
// and service_role. Without reproducing that BEFORE the migrations run, a
// migration that forgets a REVOKE looks perfectly locked down in a test and is
// wide open in production (see 20260850000000).
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_SCAFFOLD = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;

  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text,
    phone text,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now(),
    last_sign_in_at timestamptz
  );
  -- Same reads as Supabase's own: no claims = NULL, not an empty object. The
  -- admin gate's behaviour for a caller without an e-mail claim depends on it.
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
    SELECT coalesce(
             nullif(current_setting('request.jwt.claim', true), ''),
             nullif(current_setting('request.jwt.claims', true), '')
           )::jsonb
  $fn$;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $fn$
    SELECT nullif(auth.jwt() ->> 'sub', '')::uuid
  $fn$;
  CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $fn$
    SELECT auth.jwt() ->> 'role'
  $fn$;

  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
`;

// ─────────────────────────────────────────────────────────────────────────────
// The app's own tables, as far as question topics touch them
//
// Columns follow src/integrations/supabase/types.ts. The creator policies on
// parsed_questions are the real ones (20251015194542 for INSERT / UPDATE /
// DELETE, 20260330000001 for the two SELECT policies and their helper
// functions), because "a creator's save still works" is only a meaningful
// claim when it is made under the policies a creator actually writes through.
// ─────────────────────────────────────────────────────────────────────────────
const APP_BASE_SCHEMA = `
  CREATE TABLE public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    updated_at timestamptz,
    username text UNIQUE,
    full_name text,
    phone_number text,
    avatar_url text,
    website text,
    is_verified boolean DEFAULT false,
    can_set_paper_type boolean NOT NULL DEFAULT false
  );
  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  CREATE POLICY "Users can view their own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
  CREATE POLICY "Users can insert their own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
  CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);

  CREATE TABLE public.exams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name text NOT NULL,
    description text,
    description_translations jsonb,
    exam_category text,
    exam_instruction text,
    exam_instruction_translations jsonb,
    instruction text,
    instruction_translations jsonb,
    is_published boolean NOT NULL DEFAULT false,
    paper_type text NOT NULL DEFAULT 'mock',
    paper_year integer,
    primary_language text NOT NULL DEFAULT 'en',
    published_languages text[] NOT NULL DEFAULT '{}',
    supported_languages text[] NOT NULL DEFAULT '{en}',
    total_time_minutes integer,
    allow_section_switching boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
  CREATE POLICY "Users can view their own exams" ON public.exams FOR SELECT USING (auth.uid() = user_id);
  CREATE POLICY "Anyone can view published exams" ON public.exams FOR SELECT USING (is_published = true);
  CREATE POLICY "Users can create their own exams" ON public.exams FOR INSERT WITH CHECK (auth.uid() = user_id);
  CREATE POLICY "Users can update their own exams" ON public.exams FOR UPDATE USING (auth.uid() = user_id);
  CREATE POLICY "Users can delete their own exams" ON public.exams FOR DELETE USING (auth.uid() = user_id);

  CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN
    NEW.updated_at = now();
    RETURN NEW;
  END $fn$;
  CREATE TRIGGER update_exams_updated_at BEFORE UPDATE ON public.exams
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

  CREATE TABLE public.sections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    name text NOT NULL,
    time_minutes integer NOT NULL,
    sort_order integer NOT NULL DEFAULT 0,
    language text NOT NULL DEFAULT 'en',
    section_group_id uuid,
    is_finalized boolean DEFAULT false,
    parsing_status text DEFAULT 'pending',
    parsing_started_at timestamptz,
    parsing_completed_at timestamptz,
    pdf_url text,
    pdf_name text,
    total_questions integer DEFAULT 0,
    questions_requiring_review integer DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_sections_language ON public.sections (exam_id, language);
  CREATE INDEX idx_sections_group ON public.sections (section_group_id);

  CREATE TABLE public.parsed_questions (
    id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    section_id uuid NOT NULL REFERENCES public.sections(id) ON DELETE CASCADE,
    q_no integer NOT NULL,
    section_label text,
    text text NOT NULL,
    options jsonb,
    answer_type text NOT NULL,
    answer_hint text,
    confidence decimal(3,2),
    requires_review boolean DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    is_excluded boolean DEFAULT false,
    is_finalized boolean DEFAULT false,
    final_order integer,
    correct_answer jsonb,
    image_url text,
    image_urls text[] DEFAULT '{}',
    image_region jsonb,
    option_image_urls jsonb,
    question_group_id text  -- TEXT in production (20260511000000), not uuid
  );
  CREATE INDEX idx_parsed_questions_section_id ON public.parsed_questions (section_id);
  CREATE INDEX idx_pq_question_group_id ON public.parsed_questions (question_group_id);

  -- 20260330000001_optimize_rls_policies.sql
  CREATE FUNCTION public.get_owned_section_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT s.id FROM sections s JOIN exams e ON s.exam_id = e.id WHERE e.user_id = auth.uid();
  $fn$;
  CREATE FUNCTION public.get_published_section_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT s.id FROM sections s JOIN exams e ON s.exam_id = e.id WHERE e.is_published = true;
  $fn$;
  CREATE FUNCTION public.get_owned_exam_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT id FROM exams WHERE user_id = auth.uid();
  $fn$;
  CREATE FUNCTION public.get_published_exam_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT id FROM exams WHERE is_published = true;
  $fn$;

  ALTER TABLE public.sections ENABLE ROW LEVEL SECURITY;
  CREATE POLICY "Users can view sections of their exams" ON public.sections FOR SELECT
    USING (exam_id IN (SELECT public.get_owned_exam_ids()));
  CREATE POLICY "Anyone can view sections of published exams" ON public.sections FOR SELECT
    USING (exam_id IN (SELECT public.get_published_exam_ids()));
  CREATE POLICY "Users can create sections for their exams" ON public.sections FOR INSERT
    WITH CHECK (EXISTS (SELECT 1 FROM public.exams WHERE exams.id = sections.exam_id AND exams.user_id = auth.uid()));
  CREATE POLICY "Users can update sections of their exams" ON public.sections FOR UPDATE
    USING (EXISTS (SELECT 1 FROM public.exams WHERE exams.id = sections.exam_id AND exams.user_id = auth.uid()));
  CREATE POLICY "Users can delete sections of their exams" ON public.sections FOR DELETE
    USING (EXISTS (SELECT 1 FROM public.exams WHERE exams.id = sections.exam_id AND exams.user_id = auth.uid()));

  ALTER TABLE public.parsed_questions ENABLE ROW LEVEL SECURITY;
  CREATE POLICY "Users can view questions from their exams" ON public.parsed_questions FOR SELECT
    USING (section_id IN (SELECT public.get_owned_section_ids()));
  CREATE POLICY "Anyone can view questions of published exams" ON public.parsed_questions FOR SELECT
    USING (section_id IN (SELECT public.get_published_section_ids()));
  -- 20251015194542: the three write policies, verbatim.
  CREATE POLICY "Users can create questions for their exams" ON public.parsed_questions FOR INSERT
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.sections
        JOIN public.exams ON sections.exam_id = exams.id
        WHERE sections.id = parsed_questions.section_id
        AND exams.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can update questions from their exams" ON public.parsed_questions FOR UPDATE
    USING (
      EXISTS (
        SELECT 1 FROM public.sections
        JOIN public.exams ON sections.exam_id = exams.id
        WHERE sections.id = parsed_questions.section_id
        AND exams.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can delete questions from their exams" ON public.parsed_questions FOR DELETE
    USING (
      EXISTS (
        SELECT 1 FROM public.sections
        JOIN public.exams ON sections.exam_id = exams.id
        WHERE sections.id = parsed_questions.section_id
        AND exams.user_id = auth.uid()
      )
    );

  CREATE TABLE public.exam_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE public.exam_categories ENABLE ROW LEVEL SECURITY;
  CREATE POLICY "Exam categories are viewable by everyone." ON public.exam_categories FOR SELECT USING (true);

  -- 20260851000000 defines the real one over attempts/responses, which are not
  -- part of this schema. admin_get_all_users only counts its rows.
  CREATE FUNCTION public.admin_engaged_sittings(p_user_id uuid)
  RETURNS TABLE (attempt_id uuid, exam_id uuid, exam_name text, attempt_language text, attempted_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::timestamptz WHERE false
  $fn$;
  REVOKE EXECUTE ON FUNCTION public.admin_engaged_sittings(uuid) FROM PUBLIC, anon, authenticated;
`;

// ─────────────────────────────────────────────────────────────────────────────
// pg_cron and pg_net, as far as the scheduler migration uses them
//
// PGlite has neither extension. These stand-ins keep the shapes the migration
// and the health function read (cron.job, cron.job_run_details,
// net._http_response) and behave like the originals where it matters:
// cron.unschedule RAISES on a name it does not know — which is exactly what a
// careless "unschedule first" trips over on the first paste — and net.http_post
// only queues, returning an id.
// ─────────────────────────────────────────────────────────────────────────────
const CRON_NET_STUBS = `
  CREATE SCHEMA IF NOT EXISTS cron;
  CREATE TABLE IF NOT EXISTS cron.job (
    jobid bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    schedule text NOT NULL,
    command text NOT NULL,
    nodename text NOT NULL DEFAULT 'localhost',
    nodeport integer NOT NULL DEFAULT 5432,
    database text NOT NULL DEFAULT current_database(),
    username text NOT NULL DEFAULT current_user,
    active boolean NOT NULL DEFAULT true,
    jobname text
  );
  CREATE TABLE IF NOT EXISTS cron.job_run_details (
    jobid bigint,
    runid bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    job_pid integer,
    database text,
    username text,
    command text,
    status text,
    return_message text,
    start_time timestamptz,
    end_time timestamptz
  );
  CREATE OR REPLACE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint
  LANGUAGE plpgsql AS $fn$
  DECLARE
    v_id bigint;
  BEGIN
    UPDATE cron.job j SET schedule = $2, command = $3 WHERE j.jobname = $1 RETURNING j.jobid INTO v_id;
    IF v_id IS NULL THEN
      INSERT INTO cron.job (jobname, schedule, command) VALUES ($1, $2, $3) RETURNING jobid INTO v_id;
    END IF;
    RETURN v_id;
  END $fn$;
  CREATE OR REPLACE FUNCTION cron.unschedule(job_name text) RETURNS boolean
  LANGUAGE plpgsql AS $fn$
  BEGIN
    DELETE FROM cron.job j WHERE j.jobname = $1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'could not find valid entry for job ''%''', $1;
    END IF;
    RETURN true;
  END $fn$;

  CREATE SCHEMA IF NOT EXISTS extensions;
  CREATE SCHEMA IF NOT EXISTS net;
  CREATE TABLE IF NOT EXISTS net._http_response (
    id bigint,
    status_code integer,
    content_type text,
    headers jsonb,
    content text,
    timed_out boolean,
    error_msg text,
    created timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS net.http_request_queue (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    method text NOT NULL DEFAULT 'POST',
    url text NOT NULL,
    headers jsonb,
    body jsonb,
    timeout_milliseconds integer
  );
  CREATE OR REPLACE FUNCTION net.http_post(
    url text,
    body jsonb DEFAULT '{}'::jsonb,
    params jsonb DEFAULT '{}'::jsonb,
    headers jsonb DEFAULT '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds integer DEFAULT 5000
  ) RETURNS bigint
  LANGUAGE plpgsql AS $fn$
  DECLARE
    v_id bigint;
  BEGIN
    INSERT INTO net.http_request_queue (url, headers, body, timeout_milliseconds)
    VALUES ($1, $4, $2, $5)
    RETURNING id INTO v_id;
    RETURN v_id;
  END $fn$;
`;

/**
 * A migration as the harness can run it. Only one thing is ever changed: the
 * CREATE EXTENSION lines of the scheduler file, which name extensions PGlite
 * does not ship (the stubs above stand in for them).
 */
export function runnableSql(file, sql) {
  if (file !== TOPIC_TAGGER_CRON_MIGRATION) return sql;
  return sql.replace(/^[ \t]*CREATE EXTENSION[^;]*;[^\n]*$/gim, "-- (CREATE EXTENSION removed by the test harness)");
}

/** The admin e-mail, read out of the house gate rather than written down under src/. */
function adminEmailFromGate() {
  const sql = readMigration(PREDECESSORS[1]);
  const m = /auth\.jwt\(\) ->> 'email' NOT IN \('([^']+)', '([^']+)'\)/.exec(sql);
  if (!m) throw new Error("the admin gate idiom is not in " + PREDECESSORS[1]);
  return m[2];
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

function pgArrayLiteral(values) {
  return (
    "{" +
    values
      .map((v) => {
        if (v === null || v === undefined) return "NULL";
        return '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
      })
      .join(",") +
    "}"
  );
}

/** A JS value as the text Postgres will cast to the function's declared argument type. */
function serialiseArg(value, type) {
  if (value === null || value === undefined) return null;
  if (type === "jsonb" || type === "json") return JSON.stringify(value);
  if (type.endsWith("[]")) return Array.isArray(value) ? pgArrayLiteral(value) : String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export async function createHarness(options = {}) {
  const {
    migrations = QUESTION_TOPICS_MIGRATIONS,
    times = 1,
    cron = "stub",
    exitIfMissing = true,
  } = options;

  const PGlite = await loadPGlite();
  if (!PGlite) {
    if (exitIfMissing) skipWithoutPGlite();
    return null;
  }

  const db = new PGlite();
  await db.waitReady;

  const notices = [];
  const adminEmail = adminEmailFromGate();
  let current = { role: null, claims: null };
  let cronStubbed = false;
  const signatures = new Map();

  const query = async (sql, params = []) => (await db.query(sql, params)).rows;
  const exec = async (sql) => {
    await db.exec(sql);
  };
  const one = async (sql, params) => (await query(sql, params))[0];
  const value = async (sql, params) => {
    const row = await one(sql, params);
    return row === undefined ? undefined : Object.values(row)[0];
  };

  async function applyRole(state) {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
      state.claims ? JSON.stringify(state.claims) : "",
    ]);
    if (state.role) await db.exec(`SET ROLE ${state.role}`);
  }

  async function withRole(role, claims, fn) {
    const previous = current;
    current = { role, claims };
    await applyRole(current);
    try {
      return await fn();
    } finally {
      current = previous;
      await applyRole(current);
    }
  }

  const asUser = (uid, email, fn) =>
    withRole("authenticated", { sub: uid, email: email ?? "", role: "authenticated" }, fn);
  const asAnon = (fn) => withRole("anon", { role: "anon" }, fn);
  const asService = (fn) => withRole("service_role", { role: "service_role" }, fn);
  /** The SQL editor: the owner role, no JWT at all. */
  const asOwner = (fn) => withRole(null, null, fn);

  async function signatureOf(name) {
    if (!IDENT.test(name)) throw new Error(`not a function name: ${name}`);
    if (signatures.has(name)) return signatures.get(name);
    // Looked up as the owner so that a role without catalog curiosity changes nothing.
    const rows = await asOwner(() =>
      query(
        `SELECT p.pronargs,
                coalesce(p.proargnames, ARRAY[]::text[]) AS names,
                ARRAY(SELECT format_type(t, NULL) FROM unnest(p.proargtypes::oid[]) AS t) AS types
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = $1`,
        [name]
      )
    );
    if (rows.length > 1) throw new Error(`public.${name} is overloaded — the harness cannot pick one`);
    const sig = new Map();
    if (rows.length === 1) {
      const { pronargs, names, types } = rows[0];
      for (let i = 0; i < pronargs; i++) sig.set(names[i], types[i]);
      // Only cache what exists: a function created later must be seen later.
      signatures.set(name, sig);
    }
    return sig;
  }

  async function call(name, args, shape) {
    const sig = await signatureOf(name);
    const keys = Object.keys(args ?? {});
    const params = [];
    const list = keys.map((k, i) => {
      if (!IDENT.test(k)) throw new Error(`not an argument name: ${k}`);
      const type = sig.get(k);
      // An unknown argument name is sent uncast, so Postgres — not the harness —
      // says "function ... does not exist", the way PostgREST would.
      params.push(type ? serialiseArg(args[k], type) : args[k]);
      return type ? `${k} := $${i + 1}::${type}` : `${k} := $${i + 1}`;
    });
    const invocation = `public.${name}(${list.join(", ")})`;
    if (shape === "rows") return query(`SELECT * FROM ${invocation}`, params);
    const rows = await query(`SELECT ${invocation} AS result`, params);
    return rows[0]?.result;
  }

  const rpc = (name, args = {}) => call(name, args, "value");
  const rpcRows = (name, args = {}) => call(name, args, "rows");

  // ── migrations ─────────────────────────────────────────────────────────────
  async function runFile(file) {
    const seen = [];
    const sql = runnableSql(file, readMigration(file));
    await asOwner(() =>
      db.exec(sql, {
        onNotice: (n) => {
          if (n?.message) seen.push(n.message);
        },
      })
    );
    notices.push(...seen);
    signatures.clear();
    return seen;
  }

  async function ensureCronStubs() {
    if (cronStubbed) return;
    await asOwner(() => exec(CRON_NET_STUBS));
    cronStubbed = true;
  }

  async function applyMigration(file) {
    if (file === TOPIC_TAGGER_CRON_MIGRATION && cron === "stub") await ensureCronStubs();
    return runFile(file);
  }

  // ── fixtures ───────────────────────────────────────────────────────────────
  /**
   * An account. profile: false leaves it without a profiles row (onboarding not
   * finished); grant: true sets can_view_question_topics once that column exists.
   */
  async function createUser({ email, grant = false, profile = true } = {}) {
    return asOwner(async () => {
      const id = await value("INSERT INTO auth.users (email) VALUES ($1) RETURNING id", [
        email ?? `user-${Math.random().toString(36).slice(2, 10)}@example.com`,
      ]);
      if (profile) {
        await query("INSERT INTO public.profiles (id, username) VALUES ($1, $2)", [id, "u_" + id.slice(0, 8)]);
        if (grant) {
          await query("UPDATE public.profiles SET can_view_question_topics = true WHERE id = $1", [id]);
        }
      }
      return id;
    });
  }

  /**
   * An exam with one section per language (all sharing a section_group_id).
   * Resolves to { examId, sections: { en: uuid, hi: uuid, ... } }.
   */
  async function createExam(ownerId, { name = "Test Paper", category = null, languages = ["en"], primary, section = "Section A" } = {}) {
    return asOwner(async () => {
      const examId = await value(
        `INSERT INTO public.exams (user_id, name, exam_category, primary_language, supported_languages)
         VALUES ($1, $2, $3, $4, $5::text[]) RETURNING id`,
        [ownerId, name, category, primary ?? languages[0], pgArrayLiteral(languages)]
      );
      const group = await value("SELECT gen_random_uuid()");
      const sections = {};
      for (const lang of languages) {
        sections[lang] = await value(
          `INSERT INTO public.sections (exam_id, name, time_minutes, language, section_group_id)
           VALUES ($1, $2, 30, $3, $4) RETURNING id`,
          [examId, section, lang, group]
        );
      }
      return { examId, sections };
    });
  }

  /** A question row, written as the owner role (no RLS, no guard). Resolves to its id. */
  async function addQuestion(sectionId, { text = "<p>What is 2 + 2?</p>", qNo = 1, groupId = null, options = ["3", "4"], answerType = "single", imageUrl = null, imageUrls = null, createdAt = null } = {}) {
    return asOwner(() =>
      value(
        `INSERT INTO public.parsed_questions
           (section_id, q_no, text, answer_type, options, question_group_id, image_url, image_urls, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, coalesce($8::text[], '{}'), coalesce($9::timestamptz, now()))
         RETURNING id`,
        [
          sectionId,
          qNo,
          text,
          answerType,
          options === null ? null : JSON.stringify(options),
          groupId,
          imageUrl,
          imageUrls === null ? null : pgArrayLiteral(imageUrls),
          createdAt,
        ]
      )
    );
  }

  /** Execute a stub cron job's command the way pg_cron would: as the owner, no JWT. */
  async function runCronJob(jobname) {
    return asOwner(async () => {
      const command = await value("SELECT command FROM cron.job WHERE jobname = $1", [jobname]);
      if (!command) throw new Error(`no cron job named ${jobname}`);
      return (await db.query(command)).rows;
    });
  }

  // ── boot ───────────────────────────────────────────────────────────────────
  await exec(SUPABASE_SCAFFOLD);
  await exec(APP_BASE_SCHEMA);
  for (const file of PREDECESSORS) await runFile(file);

  // One account exists before the migrations run — the admin. The schema
  // migration's closing self-check needs an account to own its throwaway exam;
  // without one it skips its end-to-end half and says so.
  const adminId = await createUser({ email: adminEmail });
  const asAdmin = (fn) => asUser(adminId, adminEmail, fn);

  for (const file of migrations) {
    if (!existsSync(resolve(MIGRATIONS_DIR, file))) throw new Error(`migration not found: ${file}`);
    for (let i = 0; i < times; i++) await applyMigration(file);
  }

  function client(as = "service") {
    const run = (fn) => {
      if (as === "service") return asService(fn);
      if (as === "admin") return asAdmin(fn);
      if (as === "anon") return asAnon(fn);
      if (as === "owner") return asOwner(fn);
      if (as && typeof as === "object" && as.uid) return asUser(as.uid, as.email, fn);
      throw new Error(`unknown client identity: ${JSON.stringify(as)}`);
    };
    return {
      async rpc(name, args = {}) {
        try {
          return { data: await run(() => rpc(name, args)), error: null };
        } catch (e) {
          return {
            data: null,
            error: { message: e?.message ?? String(e), code: e?.code ?? null, details: e?.detail ?? null, hint: e?.hint ?? null },
          };
        }
      },
    };
  }

  return {
    db,
    notices,
    adminId,
    adminEmail,
    query,
    exec,
    one,
    value,
    rpc,
    rpcRows,
    asUser,
    asAnon,
    asService,
    asAdmin,
    asOwner,
    client,
    applyMigration,
    runCronJob,
    createUser,
    createExam,
    addQuestion,
    close: () => db.close(),
  };
}
