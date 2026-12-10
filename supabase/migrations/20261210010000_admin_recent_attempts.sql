-- ============================================================
-- THE ADMIN OVERVIEW: LATEST ATTEMPTS
--
-- WHAT THIS ADDS
-- admin_get_recent_attempts(p_limit) returns the most recent sittings across
-- every exam, newest first: who sat it, which exam, when they started, whether
-- they finished, and the time spent so far. The Overview shows the first six
-- next to "Latest sign-ups"; "View all" shows the whole list it returned.
--
-- ONE DEFINITION
-- Rows come from admin_exam_sittings() (20261205000000), so "attempted" and
-- "completed" here mean exactly what they mean in the Exams tab:
--   attempted  answered at least one question, or submitted (opening a paper
--              and closing the tab is not an attempt)
--   completed  the sitting's last section was submitted
-- The exam's own creator sitting their own paper is not counted.
--
-- COST
-- Admin-only, once per console load / refresh. It reads the same tables as
-- admin_get_exam_completion_stats. Nothing on a student or creator path calls it.
--
-- Requires (apply first): 20261205000000_admin_exam_completion_stats.sql.
-- Idempotent: safe to re-run.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'admin_exam_sittings'
  ) THEN
    RAISE EXCEPTION
      'apply 20261205000000_admin_exam_completion_stats.sql first — admin_exam_sittings is the shared definition of a sitting';
  END IF;
END $$;


DROP FUNCTION IF EXISTS public.admin_get_recent_attempts(int);

CREATE OR REPLACE FUNCTION public.admin_get_recent_attempts(p_limit int DEFAULT 200)
RETURNS TABLE (
  user_id uuid,
  email text,
  username text,
  full_name text,
  exam_id uuid,
  exam_name text,
  started_at timestamptz,
  finished boolean,
  seconds bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.jwt() ->> 'email' IS NULL
     OR auth.jwt() ->> 'email' NOT IN ('admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    s.user_id,
    u.email::text,
    p.username::text,
    p.full_name::text,
    s.exam_id,
    e.name::text,
    s.started_at,
    s.finished,
    s.started_seconds
  FROM public.admin_exam_sittings(NULL) s
  JOIN public.exams e ON e.id = s.exam_id
  JOIN auth.users u ON u.id = s.user_id
  LEFT JOIN public.profiles p ON p.id = s.user_id
  WHERE s.sat
  ORDER BY s.started_at DESC
  LIMIT least(greatest(coalesce(p_limit, 200), 1), 500);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_recent_attempts(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_recent_attempts(int) TO authenticated;


NOTIFY pgrst, 'reload schema';


-- ============================================================
-- Self-check
-- ============================================================
DO $$
BEGIN
  IF position('Admin privileges required' IN pg_get_functiondef('public.admin_get_recent_attempts(int)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'admin_get_recent_attempts has no admin gate';
  END IF;
  IF has_function_privilege('anon', 'public.admin_get_recent_attempts(int)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can still execute admin_get_recent_attempts';
  END IF;
  RAISE NOTICE 'Overview: Latest attempts live';
END $$;
