-- ============================================================
-- THE ADMIN OVERVIEW: TIME SPENT CURVES
--
-- WHAT THIS ADDS
-- admin_get_attempt_time_trend(p_tz) returns one entry per day that had an
-- attempt, across every exam and all time:
--   day        the day the attempt started, in p_tz (the admin's time zone)
--   attempts   attempts started that day
--   completed  of those, how many were finished
--   seconds    time spent in those attempts, finished or not
-- The Overview draws "Total time spent" (seconds per day / month) and
-- "Avg. time per attempt" (seconds / attempts) from it.
--
-- ONE DEFINITION
-- Rows come from admin_exam_sittings() (20261205000000), so an attempt and its
-- time mean what they mean everywhere else in the console: answered at least
-- one question or submitted; time = started_seconds (every section of the
-- sitting, submitted or not). Summed over all days this equals the Exam
-- library card's "Total time spent". The creator's own sittings are excluded.
--
-- WHY JSON
-- PostgREST caps a table response at 1,000 rows; one JSON array has no cap.
--
-- COST
-- Admin-only, once per console load / refresh. Nothing on a student or
-- creator path calls it.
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


CREATE OR REPLACE FUNCTION public.admin_get_attempt_time_trend(p_tz text DEFAULT 'Asia/Kolkata')
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz text := 'Asia/Kolkata';
  result json;
BEGIN
  IF auth.jwt() ->> 'email' IS NULL
     OR auth.jwt() ->> 'email' NOT IN ('admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  -- An unknown zone name falls back to India time instead of failing the card.
  IF p_tz IS NOT NULL AND EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = p_tz) THEN
    v_tz := p_tz;
  END IF;

  SELECT coalesce(json_agg(json_build_object(
           'day', d.day,
           'attempts', d.attempts,
           'completed', d.completed,
           'seconds', d.seconds
         ) ORDER BY d.day), '[]'::json)
  INTO result
  FROM (
    SELECT
      (s.started_at AT TIME ZONE v_tz)::date AS day,
      count(*)::int                             AS attempts,
      count(*) FILTER (WHERE s.finished)::int   AS completed,
      coalesce(sum(s.started_seconds), 0)::bigint AS seconds
    FROM public.admin_exam_sittings(NULL) s
    WHERE s.sat
    GROUP BY 1
  ) d;

  RETURN result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_attempt_time_trend(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_attempt_time_trend(text) TO authenticated;


NOTIFY pgrst, 'reload schema';


-- ============================================================
-- Self-check
-- ============================================================
DO $$
BEGIN
  IF position('Admin privileges required' IN pg_get_functiondef('public.admin_get_attempt_time_trend(text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'admin_get_attempt_time_trend has no admin gate';
  END IF;
  IF has_function_privilege('anon', 'public.admin_get_attempt_time_trend(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can still execute admin_get_attempt_time_trend';
  END IF;
  RAISE NOTICE 'Overview: time spent curves live';
END $$;
