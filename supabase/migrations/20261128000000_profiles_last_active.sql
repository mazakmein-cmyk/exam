-- ============================================================
-- DAU / MAU COUNT PEOPLE WHO USED THE APP, NOT PEOPLE WHO TYPED A PASSWORD
--
-- WHAT WAS BROKEN
-- The admin console's only activity signal was auth.users.last_sign_in_at.
-- Supabase moves that ONLY on a real sign-in -- a refreshed token does not
-- touch it. A student who signed in once in October and has opened the app
-- every day since, on the same device, looks inactive since October. The
-- regulars -- the people DAU/MAU exist to count -- were the ones missing.
--
-- WHAT THIS ADDS
-- profiles.last_active_at, stamped by touch_last_active(), which the app calls
-- when a signed-in session starts and when a tab comes back into view.
--
-- COST
-- One single-row UPDATE by primary key, at most once per 10 minutes per user:
-- the client throttles, and the WHERE clause below throttles again so a buggy
-- or hostile client cannot turn it into a write per request. At 500 users that
-- is a rounding error on the free tier. It is not on any exam-taking path.
--
-- WHY THE ADMIN LIST RETURNS greatest(last_active_at, last_sign_in_at)
-- Nobody has a last_active_at until they next open the app after this is
-- pasted. Falling back to the sign-in time keeps the numbers from collapsing
-- to zero on day one; greatest() ignores NULLs, so either side may be missing.
--
-- Requires (apply first): 20260912000000 (profiles.can_use_ai_import, which
-- admin_get_all_users below carries forward).
-- Idempotent: safe to re-run.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'can_use_ai_import'
  ) THEN
    RAISE EXCEPTION 'apply 20260912000000_ai_pdf_import.sql first — admin_get_all_users below returns can_use_ai_import';
  END IF;
END $$;


-- ============================================================
-- 1. The column
-- ============================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_active_at timestamptz;


-- ============================================================
-- 2. The stamp
--
-- SECURITY DEFINER so it needs no UPDATE policy on profiles; it can only ever
-- write the caller's own row, and only this one column, only to now().
-- No profile row (onboarding not finished) = nothing to update, by design:
-- minting one here would skip the username modal.
-- ============================================================
CREATE OR REPLACE FUNCTION public.touch_last_active()
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.profiles
     SET last_active_at = now()
   WHERE id = auth.uid()
     AND (last_active_at IS NULL OR last_active_at < now() - interval '10 minutes');
$$;

REVOKE EXECUTE ON FUNCTION public.touch_last_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_last_active() TO authenticated;


-- ============================================================
-- 3. admin_get_all_users — carry the new column
--
-- Body copied forward from 20260912000000 (the current definition) with one
-- column appended. DROP first: the return type changed.
-- ============================================================
DROP FUNCTION IF EXISTS public.admin_get_all_users();
CREATE OR REPLACE FUNCTION public.admin_get_all_users()
RETURNS TABLE (
  id uuid,
  email text,
  phone text,
  user_type text,
  username text,
  created_at timestamptz,
  is_verified boolean,
  last_sign_in_at timestamptz,
  exams_created int,
  exams_attempted int,
  can_set_paper_type boolean,
  can_use_ai_import boolean,
  last_active_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    u.email::text,
    coalesce(nullif(p.phone_number, ''), u.phone::text) AS phone,
    (u.raw_user_meta_data->>'user_type')::text AS user_type,
    p.username::text,
    u.created_at,
    coalesce(p.is_verified, false) AS is_verified,
    u.last_sign_in_at,
    (select count(*)::int from public.exams e where e.user_id = u.id) AS exams_created,
    -- Engaged sittings only (20260851000000): a raw attempt count included
    -- anyone who opened a paper and closed the tab.
    (select count(*)::int from public.admin_engaged_sittings(u.id)) AS exams_attempted,
    coalesce(p.can_set_paper_type, false) AS can_set_paper_type,
    coalesce(p.can_use_ai_import, false) AS can_use_ai_import,
    -- A sign-in is activity too; greatest() skips whichever side is NULL.
    greatest(p.last_active_at, u.last_sign_in_at) AS last_active_at
  FROM auth.users u
  LEFT JOIN public.profiles p ON u.id = p.id
  ORDER BY u.created_at DESC;
END;
$$;


NOTIFY pgrst, 'reload schema';


-- ============================================================
-- Self-check
-- ============================================================
DO $$
DECLARE
  v_users TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'last_active_at'
  ) THEN
    RAISE EXCEPTION 'profiles.last_active_at missing after migration';
  END IF;

  IF has_function_privilege('anon', 'public.touch_last_active()', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute touch_last_active';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.touch_last_active()', 'EXECUTE') THEN
    RAISE EXCEPTION 'signed-in users cannot execute touch_last_active — nobody would ever be stamped';
  END IF;

  v_users := pg_get_functiondef('public.admin_get_all_users()'::regprocedure);
  IF position('Admin privileges required' IN v_users) = 0 THEN
    RAISE EXCEPTION 'an admin gate was lost in the rewrite';
  END IF;
  IF position('admin_engaged_sittings' IN v_users) = 0 THEN
    RAISE EXCEPTION 'exams_attempted must keep counting admin_engaged_sittings';
  END IF;

  RAISE NOTICE 'last_active_at: stamped at most every 10 minutes, read by the admin console as DAU/MAU';
END $$;
