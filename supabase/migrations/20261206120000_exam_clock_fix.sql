-- ============================================================
-- 20261206120000_exam_clock_fix.sql
--
-- THE EXAM CLOCK RUNS AGAIN
--
-- WHAT WAS BROKEN
-- 20260841000000 capped the clock at the paper's own length and looked the
-- paper up with MAX() over sections.exam_id. exam_id is a uuid and Postgres
-- has no max() for uuid, so start_exam_clock failed on every call with
-- "function max(uuid) does not exist". ExamSimulator quietly fell back to its
-- old plain insert: exams still started, but with no deadline on the server.
-- A refresh then gave a fresh full clock and blank answers, and the return
-- window had nothing to seal.
--
-- THE FIX
-- The same lookup over the uuid's text form, cast back: it picks the same
-- exam max() would (a uuid sorts like its text). Everything else is
-- 20260841000000 verbatim: SECURITY INVOKER, resume-before-create, strictest
-- deadline wins, the paper's cap with its absent-schema guards, the
-- created_at stagger. The column and index from 20260836000000 are asserted
-- again, so this file works whichever clock version a database has.
-- Signed-out callers get no EXECUTE (they were refused at the first line
-- anyway: no user id).
--
-- WHAT STUDENTS GET ONCE IT IS PASTED (owner's rules, 2026-12-06)
--   * A refresh, or coming back within 15 minutes on the same device,
--     continues the same test: the same question, the saved answers and the
--     time left. The clock keeps running while they are away.
--   * Away longer than 15 minutes, the half-done test is submitted with its
--     saved answers (a normal attempt), and the new start is a fresh one.
--   * A test whose time ran out is submitted on the student's next visit.
-- The 15 minutes live in ExamSimulator.tsx (a same-device heartbeat); this
-- file only makes the clock run.
--
-- COST: zero. The same single call per exam start the app already makes.
-- Paste order: any time. It touches nothing 20261206000000_security_hardening
-- .sql protects; the read-only check in docs/security-hardening.md stays all
-- PASS. Idempotent: safe to re-run.
-- ============================================================

ALTER TABLE public.attempts
  ADD COLUMN IF NOT EXISTS clock_deadline_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_attempts_live_clock
  ON public.attempts (user_id, section_id)
  WHERE submitted_at IS NULL AND clock_deadline_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.start_exam_clock(
  p_section_ids UUID[],
  p_clock_seconds INTEGER,
  p_language TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_now           TIMESTAMPTZ := now();
  v_deadline      TIMESTAMPTZ;
  v_resumed       BOOLEAN := false;
  v_attempts      JSONB;
  v_seconds       INTEGER;
  v_exam_id       UUID;
  v_sum_minutes   INTEGER := 0;
  v_total_minutes INTEGER := 0;
  v_group_minutes INTEGER := 0;
  v_cap_seconds   INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_section_ids IS NULL OR cardinality(p_section_ids) = 0 THEN
    RAISE EXCEPTION 'No sections to open';
  END IF;
  IF cardinality(p_section_ids) > 50 THEN
    RAISE EXCEPTION 'Too many sections';
  END IF;

  -- Floor and cap: a clock of zero would make every sitting instantly
  -- resumable-then-expired, and nothing on this platform runs longer than a day.
  v_seconds := LEAST(GREATEST(COALESCE(p_clock_seconds, 0), 10), 24 * 60 * 60);

  -- ── The paper's own ceiling ─────────────────────────────────────────────
  SELECT COALESCE(SUM(s.time_minutes), 0), MAX(s.exam_id::text)::uuid
  INTO v_sum_minutes, v_exam_id
  FROM public.sections s
  WHERE s.id = ANY(p_section_ids);

  -- Hand-pasted migrations mean either of these can be absent; a missing
  -- column or table contributes zero instead of failing the start.
  BEGIN
    EXECUTE 'SELECT COALESCE(total_time_minutes, 0) FROM public.exams WHERE id = $1'
    INTO v_total_minutes USING v_exam_id;
  EXCEPTION WHEN undefined_column THEN
    v_total_minutes := 0;
  END;
  BEGIN
    EXECUTE 'SELECT COALESCE(SUM(time_minutes), 0) FROM public.section_timing_groups WHERE exam_id = $1'
    INTO v_group_minutes USING v_exam_id;
  EXCEPTION WHEN undefined_table THEN
    v_group_minutes := 0;
  END;

  v_cap_seconds := 60 * (COALESCE(v_sum_minutes, 0) + COALESCE(v_total_minutes, 0) + COALESCE(v_group_minutes, 0));
  -- A paper with no timing data anywhere yields cap 0 — then the 24h ceiling
  -- above is the only bound, exactly as before this migration.
  IF v_cap_seconds >= 60 THEN
    v_seconds := LEAST(v_seconds, v_cap_seconds);
  END IF;

  -- An unexpired, unsubmitted sitting on any of these sections resumes.
  -- MIN(): if several deadlines somehow coexist, the strictest one wins —
  -- resuming must never be the longer clock.
  SELECT MIN(a.clock_deadline_at) INTO v_deadline
  FROM public.attempts a
  WHERE a.user_id = v_uid
    AND a.section_id = ANY(p_section_ids)
    AND a.submitted_at IS NULL
    AND a.clock_deadline_at IS NOT NULL
    AND a.clock_deadline_at > v_now;

  IF v_deadline IS NOT NULL THEN
    v_resumed := true;
  ELSE
    v_deadline := v_now + make_interval(secs => v_seconds);
  END IF;

  -- Create whatever the live sitting is missing: everything on a fresh start,
  -- nothing on a plain resume. created_at is handed out one millisecond apart
  -- in request order because ExamReview stitches a sitting back together by
  -- walking created_at — identical stamps would split one start in two.
  INSERT INTO public.attempts
    (user_id, section_id, started_at, language, created_at, clock_deadline_at)
  SELECT
    v_uid, s.sid, v_now, p_language,
    v_now + (s.ord - 1) * interval '1 millisecond',
    v_deadline
  FROM unnest(p_section_ids) WITH ORDINALITY AS s(sid, ord)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.attempts a
    WHERE a.user_id = v_uid
      AND a.section_id = s.sid
      AND a.submitted_at IS NULL
      AND a.clock_deadline_at IS NOT NULL
      AND a.clock_deadline_at > v_now
  );

  -- The sitting as it now stands, newest row per section.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'section_id', t.section_id,
           'language', t.language
         ) ORDER BY t.created_at), '[]'::jsonb)
  INTO v_attempts
  FROM (
    SELECT DISTINCT ON (a.section_id) a.id, a.section_id, a.language, a.created_at
    FROM public.attempts a
    WHERE a.user_id = v_uid
      AND a.section_id = ANY(p_section_ids)
      AND a.submitted_at IS NULL
      AND a.clock_deadline_at IS NOT NULL
      AND a.clock_deadline_at > v_now
    ORDER BY a.section_id, a.created_at DESC
  ) t;

  RETURN jsonb_build_object(
    'resumed', v_resumed,
    'remaining_seconds', GREATEST(0, EXTRACT(EPOCH FROM (v_deadline - v_now)))::integer,
    'attempts', v_attempts
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.start_exam_clock(UUID[], INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_exam_clock(UUID[], INTEGER, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- Self-check
-- ============================================================
DO $$
DECLARE
  v_fn  CONSTANT TEXT := 'public.start_exam_clock(uuid[], integer, text)';
  v_def TEXT;
BEGIN
  v_def := pg_get_functiondef(v_fn::regprocedure);
  IF position('MAX(s.exam_id)' IN v_def) > 0 THEN
    RAISE EXCEPTION 'start_exam_clock still asks for max() of a uuid: every exam start would fail';
  END IF;
  IF position('v_seconds := LEAST(v_seconds, v_cap_seconds)' IN v_def) = 0 THEN
    RAISE EXCEPTION 'the paper-derived clock cap was lost';
  END IF;
  IF position('WHEN undefined_column' IN v_def) = 0
     OR position('WHEN undefined_table' IN v_def) = 0 THEN
    RAISE EXCEPTION 'the cap lost its absent-schema guards: un-migrated databases would fail every start';
  END IF;
  IF position('MIN(a.clock_deadline_at)' IN v_def) = 0
     OR position('clock_deadline_at > v_now' IN v_def) = 0 THEN
    RAISE EXCEPTION 'the resume rules from 20260836000000 were lost';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = v_fn::regprocedure) THEN
    RAISE EXCEPTION 'start_exam_clock must stay SECURITY INVOKER';
  END IF;
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'start_exam_clock must be callable by signed-in users only';
  END IF;
  -- The expression that used to fail, run once on the real table.
  PERFORM MAX(s.exam_id::text)::uuid FROM public.sections s;

  RAISE NOTICE 'Exam clock fixed: exams start on the server clock again and resume after a refresh';
END $$;
