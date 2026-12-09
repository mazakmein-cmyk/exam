-- ============================================================
-- THE ADMIN EXAMS TAB: WHO SAT EACH EXAM, WHO FINISHED IT, AND HOW LONG IT TOOK
--
-- WHAT THIS ADDS
-- admin_get_exam_completion_stats() returns, for every exam anyone sat:
--   attempted      distinct students who sat it (see "SAT" below)
--   students       distinct students who finished it at least once
--   completions    finished sittings (a retake is a second one)
--   total_seconds  time spent across those finished sittings
--   started_seconds time spent across every sitting that was sat, finished
--                  or not (see "TIME" below)
-- The console shows "Attempted" = attempted, "Completed" = students and
-- "Avg. time" = total_seconds / students, with that formula in a tooltip.
-- The Overview's Exam library card shows, across all exams,
-- sum(started_seconds) / sum(attempted) as "Avg. time per student" and
-- sum(started_seconds) as "Total time spent".
--
-- admin_get_exam_attempters(exam) lists the students behind "Attempted" --
-- the popup that opens when the number is clicked.
--
-- WHY ONE SHARED HELPER
-- The number and the popup rows under it must agree, and "Completed" can
-- never exceed "Attempted". Both RPCs select from admin_exam_sittings(), so
-- the definitions live in one place (the lesson of 20260851000000, where two
-- hand-mirrored filters drifted apart).
--
-- SITTINGS
-- An attempt row is written per SECTION, and the first exists the moment a
-- student clicks Start. Sittings are found the way 20260851000000 finds them:
-- one per first-section row of each exam-language variant, running until the
-- same student's next sitting on that variant began (lead()). There is no
-- sitting id on attempts.
--
-- FINISHED
-- The sitting's LAST section -- the highest sort_order that has questions, the
-- same sections the simulator submits -- carries a submitted_at. That covers
-- every mode: section-by-section papers submit the last section last,
-- free-movement and timing-group papers submit every section at once, and a
-- clock running out submits too. Submitting section 1 of 4 and leaving is
-- not finishing.
--
-- SAT ("attempted")
-- Answered at least one question anywhere in the sitting (mock_has_answer, the
-- rule 20260845000000 / 20260851000000 use -- opening a paper and closing the
-- tab is not sitting it), OR finished it. A paper handed in blank was still
-- sat, and this keeps Completed <= Attempted.
--
-- WHAT IS NOT COUNTED
-- The exam's own creator, as in 20260845000000: this measures the cohort that
-- sat the paper, and the author testing their own work is not part of it.
--
-- TIME
-- time_spent_seconds of every SUBMITTED row in a finished sitting, summed --
-- one row per section, so the sum is the whole paper. Negative values (a
-- device clock stepping backwards) count as 0.
--
-- started_seconds also counts sittings left unfinished. A section row is only
-- given its time_spent_seconds on submit, so an UNSUBMITTED row's time is the
-- sum of its responses' time_spent_seconds, which the in-exam writer saves
-- per question as the student goes. Each row is counted one way or the
-- other, never both: a submitted row by its own total, an unsubmitted one by
-- its responses.
--
-- WHY JSON FOR THE STATS
-- PostgREST caps a table response at max-rows (1,000); the console already
-- pages two RPCs because of it. One JSON object keyed by exam id has no cap.
-- The attempters list is one exam's students, returned as a table.
--
-- COST
-- Admin-only: the stats run once per console load / refresh, the list once
-- per popup. They read attempts, sections, parsed_questions and responses
-- (indexed on the joined columns). Nothing on a student or creator path
-- calls any of this.
--
-- Requires (apply first): 20260843000000 (mock_has_answer).
-- Until this is pasted the console shows "—" in the three columns, with a
-- tooltip naming this file.
-- Idempotent: safe to re-run.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'mock_has_answer'
  ) THEN
    RAISE EXCEPTION
      'apply 20260843000000_marks_scored_in_db.sql first — mock_has_answer is the shared definition of "answered"';
  END IF;
END $$;


-- ============================================================
-- 1. The one definition: every sitting, sat or not, finished or not
--
-- p_exam_id NULL = every exam. INTERNAL: both callers are SECURITY DEFINER
-- and run as the owner, so this carries no admin gate of its own and must not
-- be callable from a browser.
--
-- Dropped first: CREATE OR REPLACE cannot change a RETURNS TABLE, and an
-- earlier draft of this file returned one column fewer.
-- ============================================================
DROP FUNCTION IF EXISTS public.admin_exam_sittings(uuid);

CREATE OR REPLACE FUNCTION public.admin_exam_sittings(p_exam_id uuid)
RETURNS TABLE (
  user_id uuid,
  exam_id uuid,
  started_at timestamptz,
  sat boolean,
  finished boolean,
  seconds bigint,
  started_seconds bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH variants AS (
    -- Per exam-language variant: the section that opens a sitting, and the
    -- last section with questions, whose submission closes it.
    SELECT
      s.exam_id,
      coalesce(s.language, 'en') AS lang,
      (array_agg(s.id ORDER BY s.sort_order ASC, s.created_at ASC))[1] AS first_id,
      (array_agg(s.id ORDER BY s.sort_order DESC, s.created_at DESC)
         FILTER (WHERE EXISTS (SELECT 1 FROM public.parsed_questions q WHERE q.section_id = s.id)))[1] AS last_id
    FROM public.sections s
    WHERE p_exam_id IS NULL OR s.exam_id = p_exam_id
    GROUP BY s.exam_id, coalesce(s.language, 'en')
  ),
  sittings AS (
    SELECT
      a.user_id,
      v.exam_id,
      v.lang,
      v.last_id,
      a.created_at AS started,
      lead(a.created_at) OVER (
        PARTITION BY a.user_id, v.exam_id, v.lang ORDER BY a.created_at
      ) AS next_started
    FROM public.attempts a
    JOIN variants v ON v.first_id = a.section_id
    JOIN public.exams e ON e.id = v.exam_id
    WHERE a.user_id <> e.user_id
  ),
  judged AS (
    SELECT
      si.user_id,
      si.exam_id,
      si.started,
      EXISTS (
        SELECT 1
        FROM public.attempts l
        WHERE l.user_id = si.user_id
          AND l.section_id = si.last_id
          AND l.submitted_at IS NOT NULL
          AND l.created_at >= si.started
          AND (si.next_started IS NULL OR l.created_at < si.next_started)
      ) AS finished,
      EXISTS (
        -- Answered anything, anywhere in this sitting. mock_has_answer, not
        -- "a response row exists": the in-exam writer saves a row as soon as
        -- a question is VIEWED.
        SELECT 1
        FROM public.attempts sib
        JOIN public.sections ss ON ss.id = sib.section_id
        JOIN public.responses r ON r.attempt_id = sib.id
        WHERE sib.user_id = si.user_id
          AND ss.exam_id = si.exam_id
          AND coalesce(ss.language, 'en') = si.lang
          AND sib.created_at >= si.started
          AND (si.next_started IS NULL OR sib.created_at < si.next_started)
          AND public.mock_has_answer(r.selected_answer)
      ) AS answered,
      (
        SELECT coalesce(sum(greatest(coalesce(x.time_spent_seconds, 0), 0)), 0)::bigint
        FROM public.attempts x
        JOIN public.sections xs ON xs.id = x.section_id
        WHERE x.user_id = si.user_id
          AND xs.exam_id = si.exam_id
          AND coalesce(xs.language, 'en') = si.lang
          AND x.submitted_at IS NOT NULL
          AND x.created_at >= si.started
          AND (si.next_started IS NULL OR x.created_at < si.next_started)
      ) AS seconds,
      (
        -- Every section row of the sitting: a submitted one by its own
        -- total, an unsubmitted one by its per-question times (see "TIME").
        SELECT coalesce(sum(
          CASE
            WHEN x.submitted_at IS NOT NULL THEN greatest(coalesce(x.time_spent_seconds, 0), 0)
            ELSE (
              SELECT coalesce(sum(greatest(coalesce(r.time_spent_seconds, 0), 0)), 0)
              FROM public.responses r
              WHERE r.attempt_id = x.id
            )
          END
        ), 0)::bigint
        FROM public.attempts x
        JOIN public.sections xs ON xs.id = x.section_id
        WHERE x.user_id = si.user_id
          AND xs.exam_id = si.exam_id
          AND coalesce(xs.language, 'en') = si.lang
          AND x.created_at >= si.started
          AND (si.next_started IS NULL OR x.created_at < si.next_started)
      ) AS started_seconds
    FROM sittings si
  )
  SELECT user_id, exam_id, started, answered OR finished, finished, seconds, started_seconds
  FROM judged;
$$;

-- All three roles in one statement, per 20260850000000.
REVOKE EXECUTE ON FUNCTION public.admin_exam_sittings(uuid) FROM PUBLIC, anon, authenticated;


-- ============================================================
-- 2. The three columns, for every exam
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_get_exam_completion_stats()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result json;
BEGIN
  IF auth.jwt() ->> 'email' IS NULL
     OR auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT json_object_agg(
    per_exam.exam_id,
    json_build_object(
      'attempted', per_exam.attempted,
      'students', per_exam.students,
      'completions', per_exam.completions,
      'total_seconds', per_exam.total_seconds,
      'started_seconds', per_exam.started_seconds
    )
  ) INTO result
  FROM (
    SELECT
      s.exam_id,
      count(DISTINCT s.user_id) FILTER (WHERE s.sat)::int      AS attempted,
      count(DISTINCT s.user_id) FILTER (WHERE s.finished)::int AS students,
      count(*) FILTER (WHERE s.finished)::int                  AS completions,
      coalesce(sum(s.seconds) FILTER (WHERE s.finished), 0)::bigint AS total_seconds,
      coalesce(sum(s.started_seconds) FILTER (WHERE s.sat), 0)::bigint AS started_seconds
    FROM public.admin_exam_sittings(NULL) s
    GROUP BY s.exam_id
    HAVING bool_or(s.sat)
  ) per_exam;

  RETURN coalesce(result, '{}'::json);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_exam_completion_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_exam_completion_stats() TO authenticated;


-- ============================================================
-- 3. The students behind "Attempted", for one exam
--
-- One row per student, most recent first: how many times they sat it, how
-- many of those they finished, and when they last sat it.
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_get_exam_attempters(target_exam_id uuid)
RETURNS TABLE (
  user_id uuid,
  email text,
  username text,
  full_name text,
  sittings int,
  completions int,
  last_attempted_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.jwt() ->> 'email' IS NULL
     OR auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    s.user_id,
    u.email::text,
    p.username::text,
    p.full_name::text,
    count(*)::int,
    count(*) FILTER (WHERE s.finished)::int,
    max(s.started_at)
  FROM public.admin_exam_sittings(target_exam_id) s
  JOIN auth.users u ON u.id = s.user_id
  LEFT JOIN public.profiles p ON p.id = s.user_id
  WHERE s.sat
  GROUP BY s.user_id, u.email, p.username, p.full_name
  ORDER BY max(s.started_at) DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_exam_attempters(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_exam_attempters(uuid) TO authenticated;


NOTIFY pgrst, 'reload schema';


-- ============================================================
-- Self-check
-- ============================================================
DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.admin_get_exam_completion_stats()',
    'public.admin_get_exam_attempters(uuid)'
  ] LOOP
    IF position('Admin privileges required' IN pg_get_functiondef(v_fn::regprocedure)) = 0 THEN
      RAISE EXCEPTION '% has no admin gate', v_fn;
    END IF;
    IF position('admin_exam_sittings' IN pg_get_functiondef(v_fn::regprocedure)) = 0 THEN
      RAISE EXCEPTION '% must read admin_exam_sittings, or the number and the popup can drift', v_fn;
    END IF;
    IF has_function_privilege('anon', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can still execute %', v_fn;
    END IF;
  END LOOP;

  -- No gate of its own, so no browser role may call it.
  IF has_function_privilege('authenticated', 'public.admin_exam_sittings(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_exam_sittings(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'a browser role can execute admin_exam_sittings — anyone signed in could read who sat what';
  END IF;

  RAISE NOTICE 'Exams tab: attempted / completed / avg. time columns and the attempters popup live';
END $$;
