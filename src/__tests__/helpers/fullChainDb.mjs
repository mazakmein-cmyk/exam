/**
 * THE WHOLE MIGRATION CHAIN, EXECUTED
 *
 * Not a test file. It is a helper for tests that need the schema as the
 * migrations actually build it, not a hand-written slice of it:
 *   src/__tests__/security-hardening-db.test.mjs
 *
 * WHY NOT pgliteHarness.mjs
 * That harness boots a hand-written base plus a feature's own migrations,
 * which suits a feature that owns its tables. A security fix has to be proven
 * against the REAL policies, triggers and functions that every earlier
 * migration left behind, because the holes live in how those interact. So
 * this helper applies every file in supabase/migrations in name order (the
 * order they are meant to be pasted) on top of a stand-in for what a fresh
 * Supabase project already has: the roles, auth / storage / cron / net, and
 * the default privileges that grant anon and authenticated everything.
 *
 * TWO ADJUSTMENTS, BOTH TO MATCH PRODUCTION
 *   - CREATE EXTENSION lines are dropped. PGlite ships none of those
 *     extensions; the schemas they would create are stubbed below.
 *   - exams.is_published and exams.instruction are added right before
 *     20251219170000. Production gained them outside the migration files
 *     (no file adds them), and 18 later files fail without them.
 *
 * WHAT IT IS NOT
 * PGlite reports itself as a newer PostgreSQL than production (17), so
 * "it ran here" is not "it runs there". The migrations' own closing
 * self-checks re-run at paste time on the real database. It is also a single
 * connection, so it cannot show what two transactions do to each other.
 *
 * OPTIONAL BY DESIGN, like pgliteHarness.mjs: without PGlite installed,
 * buildFullChain() prints one SKIP line and exits 0.
 *     npm i --no-save @electric-sql/pglite
 *
 * HOW A TEST USES IT
 *     const h = await buildFullChain({ stopBefore: "20261206000000_security_hardening.sql" });
 *     const u = await h.mkUser("someone@example.in");
 *     const r = await h.as(u, () => h.tryq("UPDATE public.profiles SET ... RETURNING ..."));
 *     //  r = { ok: true, rows, affected }  or  { ok: false, code, msg }
 *     await h.applyFile("20261206000000_security_hardening.sql");   // resolves to its NOTICEs
 *     await h.close();
 *
 *   h.as(who, fn)   who: "anon" | "service" | "owner" | { uid, email, meta }
 *                   (meta = user_metadata; mkUser returns all three)
 *                   The role is restored afterwards, also when fn throws.
 *   h.failed        files of the chain that did not apply ("file :: error")
 *   h.later(file)   the files after `file`, for re-applying the rest of the chain
 */

import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { MIGRATIONS_DIR, loadPGlite, skipWithoutPGlite } from "./pgliteHarness.mjs";

const DRIFT_BEFORE = "20251219170000_public_exam_access.sql";
const DRIFT_SQL =
  "ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT false;" +
  "ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS instruction text;";

const SCAFFOLD = `
CREATE ROLE anon NOLOGIN NOINHERIT;
CREATE ROLE authenticated NOLOGIN NOINHERIT;
CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
CREATE ROLE supabase_auth_admin NOLOGIN;
CREATE ROLE supabase_storage_admin NOLOGIN;
CREATE ROLE authenticator NOINHERIT;
GRANT anon, authenticated, service_role TO authenticator;

CREATE SCHEMA auth;
CREATE TABLE auth.users (
  instance_id uuid, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), aud varchar, role varchar,
  email varchar, encrypted_password varchar, email_confirmed_at timestamptz, invited_at timestamptz,
  confirmation_token varchar, confirmation_sent_at timestamptz, recovery_token varchar,
  recovery_sent_at timestamptz, email_change_token_new varchar, email_change varchar,
  email_change_sent_at timestamptz, last_sign_in_at timestamptz, raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb, is_super_admin boolean, created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(), phone text, phone_confirmed_at timestamptz, phone_change text,
  phone_change_token varchar, phone_change_sent_at timestamptz, confirmed_at timestamptz,
  email_change_token_current varchar, email_change_confirm_status smallint, banned_until timestamptz,
  reauthentication_token varchar, reauthentication_sent_at timestamptz, is_sso_user boolean DEFAULT false,
  deleted_at timestamptz, is_anonymous boolean DEFAULT false
);
CREATE TABLE auth.identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text, provider_id text, identity_data jsonb, email text, last_sign_in_at timestamptz,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb $fn$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $fn$
  SELECT nullif(auth.jwt() ->> 'sub', '')::uuid $fn$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $fn$ SELECT auth.jwt() ->> 'role' $fn$;
CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $fn$ SELECT auth.jwt() ->> 'email' $fn$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;

CREATE SCHEMA storage;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY, name text NOT NULL UNIQUE, owner uuid, created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(), public boolean DEFAULT false, avif_autodetection boolean DEFAULT false,
  file_size_limit bigint, allowed_mime_types text[], owner_id text, type text
);
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id), name text,
  owner uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  last_accessed_at timestamptz DEFAULT now(), metadata jsonb,
  path_tokens text[] GENERATED ALWAYS AS (string_to_array(name, '/')) STORED,
  version text, owner_id text, user_metadata jsonb, level integer
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE _parts text[]; BEGIN SELECT string_to_array(name, '/') INTO _parts;
RETURN _parts[1:array_length(_parts,1)-1]; END $fn$;
CREATE FUNCTION storage.filename(name text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE _parts text[]; BEGIN SELECT string_to_array(name, '/') INTO _parts;
RETURN _parts[array_length(_parts,1)]; END $fn$;
CREATE FUNCTION storage.extension(name text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE _parts text[]; _filename text; BEGIN SELECT string_to_array(name, '/') INTO _parts;
SELECT _parts[array_length(_parts,1)] INTO _filename; RETURN reverse(split_part(reverse(_filename), '.', 1)); END $fn$;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA storage TO anon, authenticated, service_role;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA cron;
CREATE TABLE cron.job (jobid bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, schedule text NOT NULL,
  command text NOT NULL, nodename text NOT NULL DEFAULT 'localhost', nodeport integer NOT NULL DEFAULT 5432,
  database text NOT NULL DEFAULT current_database(), username text NOT NULL DEFAULT current_user,
  active boolean NOT NULL DEFAULT true, jobname text);
CREATE TABLE cron.job_run_details (jobid bigint, runid bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  job_pid integer, database text, username text, command text, status text, return_message text,
  start_time timestamptz, end_time timestamptz);
CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE plpgsql AS $fn$
DECLARE v_id bigint; BEGIN
  UPDATE cron.job j SET schedule = $2, command = $3 WHERE j.jobname = $1 RETURNING j.jobid INTO v_id;
  IF v_id IS NULL THEN INSERT INTO cron.job (jobname, schedule, command) VALUES ($1, $2, $3) RETURNING jobid INTO v_id; END IF;
  RETURN v_id; END $fn$;
CREATE FUNCTION cron.unschedule(job_name text) RETURNS boolean LANGUAGE plpgsql AS $fn$
BEGIN DELETE FROM cron.job j WHERE j.jobname = $1;
  IF NOT FOUND THEN RAISE EXCEPTION 'could not find valid entry for job ''%''', $1; END IF; RETURN true; END $fn$;
CREATE SCHEMA net;
CREATE TABLE net._http_response (id bigint, status_code integer, content_type text, headers jsonb, content text,
  timed_out boolean, error_msg text, created timestamptz NOT NULL DEFAULT now());
CREATE TABLE net.http_request_queue (id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  method text NOT NULL DEFAULT 'POST', url text NOT NULL, headers jsonb, body jsonb, timeout_milliseconds integer);
CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}'::jsonb, params jsonb DEFAULT '{}'::jsonb,
  headers jsonb DEFAULT '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds integer DEFAULT 5000)
RETURNS bigint LANGUAGE plpgsql AS $fn$ DECLARE v_id bigint; BEGIN
  INSERT INTO net.http_request_queue (url, headers, body, timeout_milliseconds) VALUES ($1, $4, $2, $5) RETURNING id INTO v_id;
  RETURN v_id; END $fn$;

CREATE PUBLICATION supabase_realtime;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
`;

/** Every migration file, in the order it is meant to be pasted. */
export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function runnable(file) {
  return readFileSync(resolve(MIGRATIONS_DIR, file), "utf-8")
    .replace(/\r\n/g, "\n")
    .replace(/^[ \t]*CREATE EXTENSION[^;]*;/gim, "-- (CREATE EXTENSION removed by the test helper)");
}

export async function buildFullChain({ stopBefore, exitIfMissing = true } = {}) {
  const PGlite = await loadPGlite();
  if (!PGlite) {
    if (exitIfMissing) skipWithoutPGlite();
    return null;
  }

  const db = new PGlite();
  await db.waitReady;
  await db.exec(SCAFFOLD);

  const failed = [];
  for (const file of migrationFiles()) {
    if (stopBefore && file >= stopBefore) break;
    if (file === DRIFT_BEFORE) await db.exec(DRIFT_SQL);
    try {
      await db.exec(runnable(file));
    } catch (e) {
      failed.push(`${file} :: ${e.message}`);
      try {
        await db.exec("ROLLBACK");
      } catch {
        /* nothing was open */
      }
    }
  }

  async function setIdentity(who) {
    await db.exec("RESET ROLE");
    if (who === "owner") {
      await db.query("SELECT set_config('request.jwt.claims', '', false)");
    } else if (who === "anon") {
      await db.query(`SELECT set_config('request.jwt.claims', '{"role":"anon"}', false)`);
      await db.exec("SET ROLE anon");
    } else if (who === "service") {
      await db.query(`SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
      await db.exec("SET ROLE service_role");
    } else {
      // user_metadata rides in the JWT exactly as Supabase puts it there: the
      // attempts INSERT policy reads user_type from it.
      const claims = {
        sub: who.uid,
        role: "authenticated",
        email: who.email ?? "",
        user_metadata: who.meta ?? {},
      };
      await db.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
      await db.exec("SET ROLE authenticated");
    }
  }

  async function as(who, fn) {
    await setIdentity(who);
    try {
      return await fn();
    } finally {
      await setIdentity("owner");
    }
  }

  async function tryq(sql, params = []) {
    try {
      const r = await db.query(sql, params);
      return { ok: true, rows: r.rows, affected: r.affectedRows };
    } catch (e) {
      return { ok: false, code: e.code, msg: e.message };
    }
  }

  /** Apply one migration (again); resolves to the NOTICEs it raised. */
  async function applyFile(file) {
    const notices = [];
    await db.exec(runnable(file), {
      onNotice: (n) => {
        if (n?.message) notices.push(n.message);
      },
    });
    return notices;
  }

  /** An account, and (unless profile: false) its profile row, written as the owner. */
  async function mkUser(email, { profile = true, meta = { user_type: "student" } } = {}) {
    const { rows } = await db.query(
      "INSERT INTO auth.users (email, raw_user_meta_data, email_confirmed_at) VALUES ($1, $2, now()) RETURNING id",
      [email, JSON.stringify(meta)]
    );
    const uid = rows[0].id;
    if (profile) {
      await db.query(
        "INSERT INTO public.profiles (id, username, full_name) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING",
        [uid, email.split("@")[0].replace(/[^a-z0-9_]/gi, "_"), "Full " + email]
      );
    }
    return { uid, email, meta };
  }

  const later = (file) => migrationFiles().filter((f) => f > file);

  return { db, failed, as, tryq, applyFile, mkUser, later, close: () => db.close() };
}
