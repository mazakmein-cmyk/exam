-- ============================================================
-- 20261206000000_security_hardening.sql
--
-- Closes the database holes found by the 2026-12-06 security audit.
--
-- Nothing here changes what any screen does. Every write the app makes
-- today still goes through; only writes the app never makes (and an
-- attacker would) stop. Each part says which app paths it was checked
-- against.
--
-- 1. VIEWS ARE READ-ONLY FOR BROWSERS
--    Supabase grants anon/authenticated ALL privileges on every new view,
--    and a view without security_invoker writes to its table AS THE VIEW'S
--    OWNER, which skips row level security. Through public_profiles a
--    visitor with no account could rename, re-avatar or DELETE any user's
--    profile. The other views (live_questions_student,
--    parsed_questions_student, live_participants_public) join several
--    tables, so Postgres already refuses writes through them; their write
--    grants go too, so that a later single-table rewrite of one of them
--    cannot quietly reopen the hole. The app only ever SELECTs from views
--    (checked: no insert/update/upsert/delete on any view name in src/ or
--    supabase/functions/), so only the write privileges go. Revoking only
--    covers views that exist at paste time, so profiles also gets a
--    trigger of its own (part 3b) that no view can route around.
--
-- 2. LIVE REPORT HELPERS ARE INTERNAL
--    live_report_with_names, build_live_exam_report, compute_live_moments
--    and live_refresh_fastest_names have no gate of their own; the gated
--    functions call them (get_live_exam_report, end_live_session_system,
--    compute_live_question_analytics_core, live_privacy_mode_changed).
--    Called directly, they gave anyone the full report of any live exam,
--    with participants' real names. Every caller is SECURITY DEFINER, so
--    it keeps its access when the browser roles lose theirs.
--
-- 3. ADMIN-ONLY PROFILE FLAGS
--    The profiles UPDATE policy limits WHICH ROW a user may change, not
--    which columns. A user could switch on is_verified (blue tick),
--    is_admin_gold (the official gold tick), can_set_paper_type (Previous
--    Year papers), can_use_ai_import (AI PDF import) or
--    can_view_question_topics on their own row, or create the row with
--    them already on. From a browser these columns now keep their old
--    value (a new profile starts with them off, as the defaults already
--    say). The admin console grants them through SECURITY DEFINER
--    functions (admin_toggle_verified, admin_set_*_access), which the guard
--    does not see. Onboarding and the profile dialog write none of them.
--    3b: a browser can also change only its OWN profile row, enforced on
--    the table, so a writable view (for instance one re-created by
--    re-pasting 20260818000000) cannot reach anyone else's.
--
-- 4. A NEW ATTEMPT STARTS UNSCORED
--    attempts_lock_columns stops a browser EDITING its result, but a
--    browser could still INSERT an attempt that was already "submitted" at
--    100%, which then counted in ranks, creator analytics and admin stats.
--    From a browser, a new attempt now always starts unscored and
--    unsubmitted; grading stays where it is (submit_exam_attempt). The two
--    inserts the app makes (examService.ts and the ExamSimulator.tsx
--    fallback) and start_exam_clock set none of these columns, so they
--    see no difference.
--
-- 5. QUESTIONS ANSWERED / VISITED: LOCK RESTORED
--    20260838000000 locked them; 20260843000000 later rewrote
--    attempts_lock_columns without them, so a student could rewrite the
--    numbers behind a creator's accuracy and speed tiles. No browser path
--    writes them. They are locked again by a trigger of their own, which
--    leaves whichever version of attempts_lock_columns is installed as it
--    is.
--
-- 6. FIXED search_path ON EIGHT ADMIN FUNCTIONS
--    These SECURITY DEFINER functions had no search_path of their own
--    (Supabase linter: function_search_path_mutable). It is set to the same
--    schemas they resolve against today, so they behave exactly as before.
--
-- 7. A GATE FOR THE fallback-verify EDGE FUNCTION
--    That function e-mails a MockSetu verification link to any address it
--    is given, called with the public anon key; its only limit lived in
--    one server's memory. fallback_verify_gate (service role only) holds
--    real limits in a small table of its own, built the way
--    check_account_exists builds its own: a site-wide cap first, then per
--    address and per IP, and a call over a cap writes nothing. It also
--    says whether the address belongs to an account still waiting for
--    verification, the only case the e-mail is for. Until this file is
--    pasted the function keeps its old behaviour; once it is, any other
--    gate failure stops the send.
--
-- 8. ADMIN FUNCTIONS AND LIVE-EXAM HOST CONTROLS: SIGNED-IN CALLERS ONLY
--    A visitor with no account carries no e-mail and no user id, and in
--    SQL a comparison with "nothing" is neither true nor false, so an IF
--    built on one never fires. The admin functions refuse callers with
--    `auth.jwt() ->> 'email' NOT IN (...admins)`, and four live-exam host
--    controls with `v_exam.user_id <> auth.uid()`: both refuse every
--    signed-in user who is not the admin or the host, and let a signed-out
--    visitor straight through. With only the public key one could switch
--    on blue ticks, grant AI import and Previous Year papers, unpublish
--    any exam, read admin stats and anyone's attempts, and unlock, extend,
--    end or undo the questions of someone else's live exam. The bodies are
--    left alone; signed-out visitors lose EXECUTE, and signed-in users keep
--    exactly the access they had. Their only callers (AdminDashboard.tsx,
--    paperTypeSettings.ts, liveExamService.ts, LiveTimeControls.tsx) run
--    signed in, so no screen changes.
--
-- 9. THE RETIRED ADMIN ADDRESS LOSES EVERY ADMIN POWER
--    The owner retired abarnwal3008@mocksetu.in on 2026-12-06: its mailbox
--    no longer exists. Every admin function still let it in (36 across
--    this repo's migrations), so anyone holding that account's password
--    (or able to re-create the address) could run the whole admin
--    console. Each function that names it is rewritten with only the
--    address changed, leaving admin@mocksetu.in as the one admin address.
--    All but two already let admin@mocksetu.in in and behave exactly as
--    before for it. Two named only the retired address and now let
--    admin@mocksetu.in in instead:
--    get_admin_stats (the console's Overview tiles, which answered
--    admin@mocksetu.in with "Failed to fetch stats") and
--    admin_unpublish_exam (nothing calls it).
--
-- Safe to paste more than once. Paste it again after pasting ANY other
-- migration file, old or new: 20261130000000 re-creates three of the part 6
-- functions without a search_path, one of them (admin_get_all_exams) with
-- Supabase's default EXECUTE for signed-out visitors, and all three with
-- the retired address back in (20261202000000 brings it back in two more);
-- a file that drops and re-creates a view (20260818000000 does) brings back
-- the default write grants on it. The read-only check in
-- docs/security-hardening.md shows when it is due.
--
-- COST: nothing on the hot path. Small row triggers: two per profile save,
-- one per attempt created (exam start), and one per attempt update. The
-- gate in part 7 runs only when someone asks for the alternate
-- verification e-mail (the third resend). Part 8 changes privileges only;
-- part 9 changes one address in the text of some admin functions.
-- ============================================================


-- ============================================================
-- 1. Views: read-only for browser roles
-- ============================================================
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.oid::regclass AS rel
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace
      AND c.relkind IN ('v', 'm')
  LOOP
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON %s FROM PUBLIC, anon, authenticated',
      r.rel
    );
  END LOOP;
END $$;


-- ============================================================
-- 2. Live report helpers: callable only by the functions that gate them
-- ============================================================
DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.live_report_with_names(uuid, jsonb, boolean)',
    'public.build_live_exam_report(uuid)',
    'public.compute_live_moments(uuid, integer)',
    'public.live_refresh_fastest_names(uuid)'
  ] LOOP
    IF to_regprocedure(v_fn) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_fn);
    END IF;
  END LOOP;
END $$;


-- ============================================================
-- 3. Admin-only profile flags
--
-- Same browser-role test as attempts_lock_columns: inside a SECURITY
-- DEFINER function current_user is the function's owner, so admin grants
-- and sync_admin_gold are untouched. Written through jsonb so a flag column
-- that does not exist yet is skipped instead of breaking every profile save.
--
-- Fires before profiles_sync_admin_gold (triggers run in name order: "g"
-- before "s"), so the official admin account still gets its gold tick.
-- ============================================================
CREATE OR REPLACE FUNCTION public.profiles_guard_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_flags CONSTANT TEXT[] := ARRAY[
    'is_verified',
    'is_admin_gold',
    'can_set_paper_type',
    'can_use_ai_import',
    'can_view_question_topics'
  ];
  v_keep JSONB;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- A new profile starts with every flag off. Keys naming a column the
    -- table does not have are ignored by jsonb_populate_record.
    SELECT jsonb_object_agg(f, false) INTO v_keep
    FROM unnest(v_flags) AS f;
  ELSE
    -- An edit keeps whatever the flags were.
    SELECT jsonb_object_agg(e.key, e.value) INTO v_keep
    FROM jsonb_each(to_jsonb(OLD)) AS e
    WHERE e.key = ANY (v_flags);
  END IF;

  IF v_keep IS NOT NULL THEN
    NEW := jsonb_populate_record(NEW, v_keep);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_guard_privileged_columns ON public.profiles;
CREATE TRIGGER profiles_guard_privileged_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_guard_privileged_columns();


-- ============================================================
-- 3b. A browser changes only its own profile row
--
-- RLS already says so for the table. This says it again ON the table,
-- where no view can route around it: a view without security_invoker
-- writes as its owner and skips RLS, and re-pasting 20260818000000 (DROP
-- VIEW + CREATE VIEW) brings back the write grants Supabase hands every
-- new view. With this trigger such a view still cannot touch anyone
-- else's row.
--
-- The app's own writes are the user's own row: onboarding inserts it,
-- the profile dialog updates it. SECURITY DEFINER functions (the admin
-- grants, touch_last_active) run as their owner and pass straight
-- through. Name order puts it first ("b" before "g" before "s").
-- ============================================================
CREATE OR REPLACE FUNCTION public.profiles_browser_own_row_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP <> 'INSERT' THEN
      IF OLD.id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'PROFILE_NOT_YOURS: only its owner can change a profile'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    IF TG_OP <> 'DELETE' THEN
      IF NEW.id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'PROFILE_NOT_YOURS: only its owner can change a profile'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_browser_own_row_only ON public.profiles;
CREATE TRIGGER profiles_browser_own_row_only
  BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_browser_own_row_only();


-- ============================================================
-- 4. A new attempt from a browser starts unscored
--
-- The values are the column defaults. Left alone: who, which section,
-- language, started_at / created_at (the ExamSimulator fallback staggers
-- created_at), time_spent_seconds (examService sends it), and
-- clock_deadline_at (start_exam_clock runs as the student and sets it).
-- ============================================================
CREATE OR REPLACE FUNCTION public.attempts_unscored_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- Keys naming a column the table does not have are ignored.
  NEW := jsonb_populate_record(NEW, jsonb_build_object(
    'submitted_at',          NULL,
    'score',                 0,
    'total_questions',       0,
    'accuracy_percentage',   0,
    'avg_time_per_question', 0,
    'marks_score',           NULL,
    'marks_max',             NULL,
    'questions_visited',     NULL,
    'questions_answered',    NULL
  ));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attempts_unscored_on_insert ON public.attempts;
CREATE TRIGGER attempts_unscored_on_insert
  BEFORE INSERT ON public.attempts
  FOR EACH ROW EXECUTE FUNCTION public.attempts_unscored_on_insert();


-- ============================================================
-- 5. questions_visited / questions_answered: written by the server only
-- ============================================================
CREATE OR REPLACE FUNCTION public.attempts_lock_question_counts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NEW.questions_visited     IS DISTINCT FROM OLD.questions_visited
     OR NEW.questions_answered    IS DISTINCT FROM OLD.questions_answered
  THEN
    RAISE EXCEPTION 'ATTEMPTS_COLUMN_LOCKED: attempt results are written by the server only';
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  DROP TRIGGER IF EXISTS attempts_lock_question_counts ON public.attempts;
  -- Only where the columns exist (20260838000000); without them there is
  -- nothing to lock, and the trigger would fail every attempt update.
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'attempts'
        AND column_name IN ('questions_visited', 'questions_answered')) = 2 THEN
    CREATE TRIGGER attempts_lock_question_counts
      BEFORE UPDATE ON public.attempts
      FOR EACH ROW EXECUTE FUNCTION public.attempts_lock_question_counts();
  END IF;
END $$;


-- ============================================================
-- 6. A fixed search_path on eight SECURITY DEFINER admin functions
--
-- public, extensions is what they resolve against today (the database
-- default minus "$user", which names no schema here). Their bodies name
-- tables schema-qualified, so the result is the same.
-- ============================================================
DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.admin_delete_exam_category(uuid)',
    'public.admin_get_all_exams()',
    'public.admin_get_analytics()',
    'public.admin_get_exam_preview(uuid)',
    'public.admin_toggle_verified(uuid)',
    'public.admin_unpublish_exam(uuid)',
    'public.admin_update_exam_status(uuid, boolean)',
    'public.get_admin_stats()'
  ] LOOP
    IF to_regprocedure(v_fn) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions', v_fn);
    END IF;
  END LOOP;
END $$;


-- ============================================================
-- 7. fallback-verify's gate: a real rate limit, and only unverified accounts
--
-- Returns 'ok' (send it), 'throttled' (over a limit) or 'no_account' (no
-- account is waiting for verification at this address: the function
-- answers exactly as if it had sent).
--
-- Built like check_account_exists, with a table of its own:
--   * a site-wide cap, counted first, bounds how many rows and e-mails one
--     window can produce however many IPs a script rotates through;
--   * then per address, then per IP (the edge function passes only
--     cf-connecting-ip, which Cloudflare sets and a caller cannot);
--   * a call that goes over any cap leaves nothing behind: the increments
--     happen inside a block that the over-cap raise undoes;
--   * an occasional sweep of expired rows, run AFTER the counters. Every
--     call takes the "global" row first and holds it until it ends, so the
--     sweep has the table to itself, and SKIP LOCKED makes sure it never
--     waits. Swept BEFORE the counters (as check_account_exists does), it
--     could hold an expired row that another call needed while waiting for
--     the "global" row that call held: a deadlock, and a student told the
--     send failed. A table of its own keeps check_account_exists's sweep
--     out of the same trap; neither counts nor sweeps the other's rows.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.fallback_verify_throttle (
  key          TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts     INTEGER NOT NULL DEFAULT 1
);
-- Row level security with no policies and no browser privileges: only the
-- gate (SECURITY DEFINER, running as the table's owner) reads or writes it.
ALTER TABLE public.fallback_verify_throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.fallback_verify_throttle FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS fallback_verify_throttle_window_idx
  ON public.fallback_verify_throttle (window_start);

CREATE OR REPLACE FUNCTION public.fallback_verify_gate(p_email text, p_ip text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  window_len CONSTANT interval := interval '15 minutes';
  global_max CONSTANT integer  := 60;  -- requests per window, whole site (normal use: a few a day)
  email_max  CONSTANT integer  := 3;   -- requests per address per window
  ip_max     CONSTANT integer  := 10;  -- requests per client IP per window
  v_email TEXT := lower(btrim(coalesce(p_email, '')));
  v_ip    TEXT := substr(nullif(btrim(coalesce(p_ip, '')), ''), 1, 45);
  v_keys  TEXT[];
  v_caps  INTEGER[];
  v_count INTEGER;
  i       INTEGER;
BEGIN
  -- Not an address: answered like any address with no account waiting.
  IF char_length(v_email) < 3 OR char_length(v_email) > 255 OR position('@' IN v_email) = 0 THEN
    RETURN 'no_account';
  END IF;

  -- "global" first, in every call: the order every call locks rows in.
  v_keys := ARRAY['global', 'em:' || v_email];
  v_caps := ARRAY[global_max, email_max];
  IF v_ip IS NOT NULL THEN
    v_keys := v_keys || ('ip:' || v_ip);
    v_caps := v_caps || ip_max;
  END IF;

  BEGIN
    FOR i IN 1 .. array_length(v_keys, 1) LOOP
      INSERT INTO public.fallback_verify_throttle AS t (key, window_start, attempts)
      VALUES (v_keys[i], now(), 1)
      ON CONFLICT (key) DO UPDATE
        SET attempts     = CASE WHEN t.window_start < now() - window_len THEN 1 ELSE t.attempts + 1 END,
            window_start = CASE WHEN t.window_start < now() - window_len THEN now() ELSE t.window_start END
      RETURNING t.attempts INTO v_count;
      IF v_count > v_caps[i] THEN
        RAISE EXCEPTION 'fallback_verify_throttled' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'fallback_verify_throttled' THEN
      RETURN 'throttled';
    END IF;
    RAISE;
  END;

  -- Now, holding "global": drop expired rows nobody else holds.
  IF random() < 0.05 THEN
    DELETE FROM public.fallback_verify_throttle
    WHERE key IN (
      SELECT s.key FROM public.fallback_verify_throttle AS s
      WHERE s.window_start < now() - window_len
      FOR UPDATE SKIP LOCKED
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM auth.users u
    WHERE lower(u.email) = v_email
      AND u.deleted_at IS NULL
      AND u.email_confirmed_at IS NULL
  ) THEN
    RETURN 'ok';
  END IF;
  RETURN 'no_account';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fallback_verify_gate(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fallback_verify_gate(text, text) TO service_role;


-- ============================================================
-- 8. Admin functions and live-exam host controls: signed-in callers only
--
-- Picked from the database, not from a typed list, so a signature that
-- differs from this repo's, or an admin function added later, is still
-- covered: every SECURITY DEFINER function in public with "admin" in its
-- name that checks the caller's JWT e-mail, plus the four live host
-- controls by name. Each one's EXECUTE is taken from all three roles that
-- can hold it (Supabase grants anon and authenticated directly, so naming
-- PUBLIC alone removes nothing), then handed back to authenticated and
-- service_role if they had it: only the signed-out visitor loses access.
-- ============================================================
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_x,
           has_function_privilege('service_role', p.oid, 'EXECUTE')  AS svc_x
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prokind = 'f'
      AND p.prosecdef
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
      AND (
        (p.proname ILIKE '%admin%'
         AND p.prosrc ~* $re$auth\.jwt\(\)\s*->>\s*'email'|auth\.email\(\)$re$)
        OR p.proname IN ('unlock_next_live_question', 'add_live_question_time',
                         'end_live_question_time', 'undo_last_live_unlock')
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.fn);
    IF r.auth_x THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.fn);
    END IF;
    IF r.svc_x THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.fn);
    END IF;
  END LOOP;
END $$;


-- ============================================================
-- 9. The retired admin address loses every admin power
--
-- Picked from the database, like part 8, so whichever version of each
-- function is installed is the one rewritten, and a paste after this one
-- finds nothing left to do. In each function that names the retired
-- address:
--     ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in')  ->  ('admin@mocksetu.in')
--     (and the same pair the other way round)
--     any other mention                                  ->  admin@mocksetu.in
-- pg_get_functiondef hands back the function's own CREATE OR REPLACE
-- statement, so its owner, grants, SECURITY DEFINER and settings all stay
-- as they are; only the address text differs.
-- ============================================================
DO $$
DECLARE
  r     record;
  v_def TEXT;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prokind IN ('f', 'p')
      AND p.prosrc ILIKE '%abarnwal3008@mocksetu.in%'
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_def := regexp_replace(v_def,
      $re$'abarnwal3008@mocksetu\.in'\s*,\s*'admin@mocksetu\.in'$re$, $to$'admin@mocksetu.in'$to$, 'gi');
    v_def := regexp_replace(v_def,
      $re$'admin@mocksetu\.in'\s*,\s*'abarnwal3008@mocksetu\.in'$re$, $to$'admin@mocksetu.in'$to$, 'gi');
    v_def := regexp_replace(v_def, $re$abarnwal3008@mocksetu\.in$re$, 'admin@mocksetu.in', 'gi');
    EXECUTE v_def;
  END LOOP;
END $$;


NOTIFY pgrst, 'reload schema';


-- ============================================================
-- Self-check: each hole is shut, and what the app needs is still open
-- ============================================================
DO $$
DECLARE
  r      record;
  v_fn   TEXT;
  v_role TEXT;
  v_priv TEXT;
  v_list TEXT;
BEGIN
  -- 1. No browser role writes through a view...
  FOR r IN
    SELECT c.oid::regclass AS rel
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace
      AND c.relkind IN ('v', 'm')
  LOOP
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      FOREACH v_priv IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
        IF has_table_privilege(v_role, r.rel, v_priv) THEN
          RAISE EXCEPTION '% can still % through the view %', v_role, v_priv, r.rel;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  -- ...and visitors can still read the bylines on the library page.
  IF to_regclass('public.public_profiles') IS NOT NULL
     AND NOT has_table_privilege('anon', 'public.public_profiles', 'SELECT') THEN
    RAISE EXCEPTION 'anon lost SELECT on public_profiles: creator names would vanish from the library';
  END IF;

  -- 2. The helpers are internal; the gated report is still callable.
  FOREACH v_fn IN ARRAY ARRAY[
    'public.live_report_with_names(uuid, jsonb, boolean)',
    'public.build_live_exam_report(uuid)',
    'public.compute_live_moments(uuid, integer)',
    'public.live_refresh_fastest_names(uuid)'
  ] LOOP
    IF to_regprocedure(v_fn) IS NOT NULL
       AND (has_function_privilege('anon', v_fn, 'EXECUTE')
            OR has_function_privilege('authenticated', v_fn, 'EXECUTE')) THEN
      RAISE EXCEPTION 'a browser role can still execute % (no gate of its own)', v_fn;
    END IF;
  END LOOP;
  IF to_regprocedure('public.get_live_exam_report(uuid)') IS NOT NULL
     AND NOT has_function_privilege('authenticated', 'public.get_live_exam_report(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'creators lost get_live_exam_report';
  END IF;

  -- 3. The profile flag guard is on, and runs before the gold-tick sync.
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND tgname = 'profiles_guard_privileged_columns'
      AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'profiles_guard_privileged_columns is missing or disabled';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND NOT tgisinternal
      AND tgname <> 'profiles_guard_privileged_columns'
      AND tgname < 'profiles_guard_privileged_columns'
      AND position('sync_admin_gold' IN pg_get_triggerdef(oid)) > 0
  ) THEN
    RAISE EXCEPTION 'the gold-tick sync would run before the flag guard and lose the admin''s gold tick';
  END IF;

  -- 3b. A browser can change only its own profile row, through any view.
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND tgname = 'profiles_browser_own_row_only'
      AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'profiles_browser_own_row_only is missing or disabled';
  END IF;

  -- 4. New attempts from a browser start unscored.
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.attempts'::regclass
      AND tgname = 'attempts_unscored_on_insert'
      AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'attempts_unscored_on_insert is missing or disabled';
  END IF;

  -- 5. The answered / visited counts are locked wherever they exist.
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'attempts'
        AND column_name IN ('questions_visited', 'questions_answered')) = 2
     AND NOT EXISTS (
       SELECT 1 FROM pg_trigger
       WHERE tgrelid = 'public.attempts'::regclass
         AND tgname = 'attempts_lock_question_counts'
         AND tgenabled <> 'D'
     ) THEN
    RAISE EXCEPTION 'attempts_lock_question_counts is missing: a student could rewrite a creator''s accuracy tiles';
  END IF;

  -- 6. Every admin function in part 6 has its search_path.
  FOREACH v_fn IN ARRAY ARRAY[
    'public.admin_delete_exam_category(uuid)',
    'public.admin_get_all_exams()',
    'public.admin_get_analytics()',
    'public.admin_get_exam_preview(uuid)',
    'public.admin_toggle_verified(uuid)',
    'public.admin_unpublish_exam(uuid)',
    'public.admin_update_exam_status(uuid, boolean)',
    'public.get_admin_stats()'
  ] LOOP
    IF to_regprocedure(v_fn) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_proc p
      WHERE p.oid = to_regprocedure(v_fn)
        AND EXISTS (SELECT 1 FROM unnest(p.proconfig) AS c WHERE c LIKE 'search_path=%')
    ) THEN
      RAISE EXCEPTION '% has no search_path of its own', v_fn;
    END IF;
  END LOOP;

  -- 7. Only the edge function (service role) may ask the gate.
  IF has_function_privilege('anon', 'public.fallback_verify_gate(text, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fallback_verify_gate(text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'a browser role can call fallback_verify_gate: it would tell anyone which e-mails have unverified accounts';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.fallback_verify_gate(text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role cannot call fallback_verify_gate: fallback-verify would fall back to its old, unlimited behaviour';
  END IF;
  -- ...and its counters are out of every browser's reach.
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(v_role, 'public.fallback_verify_throttle', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') THEN
      RAISE EXCEPTION '% can reach fallback_verify_throttle: it could read which addresses asked, or reset the limits', v_role;
    END IF;
  END LOOP;

  -- 8. A visitor with no account runs no admin function and no live host
  --    control; signed-in admins and hosts still can.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname) INTO v_list
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.prokind = 'f'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
    AND (
      (p.proname ILIKE '%admin%'
       AND p.prosrc ~* $re$auth\.jwt\(\)\s*->>\s*'email'|auth\.email\(\)$re$)
      OR p.proname IN ('unlock_next_live_question', 'add_live_question_time',
                       'end_live_question_time', 'undo_last_live_unlock')
    );
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'a visitor with no account can still run %', v_list;
  END IF;
  FOREACH v_fn IN ARRAY ARRAY[
    'public.admin_toggle_verified(uuid)',
    'public.get_admin_stats()',
    'public.unlock_next_live_question(uuid)'
  ] LOOP
    IF to_regprocedure(v_fn) IS NOT NULL
       AND NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'signed-in callers lost %: the admin console or the live host screen would break', v_fn;
    END IF;
  END LOOP;

  -- 9. No function lets the retired admin address in, and the Overview
  --    tiles answer the admin who remains.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname) INTO v_list
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.prosrc ILIKE '%abarnwal3008@mocksetu.in%';
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'the retired admin address still gets into %', v_list;
  END IF;
  IF to_regprocedure('public.get_admin_stats()') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = to_regprocedure('public.get_admin_stats()')
      AND prosrc LIKE '%''admin@mocksetu.in''%'
  ) THEN
    RAISE EXCEPTION 'get_admin_stats does not let admin@mocksetu.in in: the Overview tiles would fail for every admin';
  END IF;

  RAISE NOTICE 'Security hardening live: views read-only, live helpers internal, profile flags and attempt results server-only, admin and live host functions signed-in only, retired admin address removed';
END $$;
