-- ============================================================
-- 20261206130000_live_report_can_save.sql
--
-- A LIVE REPORT THAT WAS NEVER SAVED NOW OPENS
--
-- WHAT WAS BROKEN
-- When a live session ends (the creator presses End, or a session whose host
-- has gone closes itself), the server builds the session's report and saves
-- it in live_exam_reports. That save only logs a warning if it fails. For that
-- case get_live_exam_report (20260807000000) has a backup: no saved report,
-- so build one now and save it. But the function is marked STABLE, a promise
-- to Postgres that it never writes, so that save fails every time with
-- "INSERT is not allowed in a non-volatile function". The creator's report
-- page shows that message instead of the report, on every visit, and the
-- session's share link says "This link is no longer available".
--
-- THE FIX
-- The function is marked VOLATILE, the normal marking for a function that
-- writes. Nothing else changes: the same body, owner, SECURITY DEFINER,
-- search_path and grants. Who may open a report is unchanged: only the
-- session's own creator (the body's REPORT_NOT_CREATOR check). Everyone else
-- is refused before anything is built or saved. A report the end of the
-- session already saved is read back exactly as before, never rebuilt.
-- The API (PostgREST) keeps each function's marking in its schema cache, so
-- it is told to reload at the end.
--
-- The owner checked on 2026-12-06 that no ended session is missing its
-- report: nobody is affected today. This is for the next time a save fails.
--
-- COST: zero. The function runs only when a creator opens a report. It builds
-- one only when none was saved, and then saves it, so it builds at most once.
-- Paste order: any time. Pasting 20260807000000_live_v2_report.sql again
-- would put the old marking back: paste this file again after it. It touches
-- nothing 20261206000000_security_hardening.sql protects; the read-only check
-- in docs/security-hardening.md stays all PASS. Idempotent: safe to re-run.
-- ============================================================

DO $$
DECLARE
  v_fn     CONSTANT TEXT := 'public.get_live_exam_report(uuid)';
  v_before RECORD;
  v_after  RECORD;
BEGIN
  IF to_regprocedure(v_fn) IS NULL THEN
    RAISE EXCEPTION 'get_live_exam_report(uuid) is not in this database: is this the right project?';
  END IF;

  SELECT p.prosrc, p.prosecdef, p.proconfig, p.proowner, p.proacl::text AS acl, p.provolatile
    INTO v_before
    FROM pg_proc p
   WHERE p.oid = to_regprocedure(v_fn);

  -- Only the function this file expects may be allowed to write: one that
  -- still refuses everyone but the session's creator, runs as its owner and
  -- has a fixed search_path. Anything else stops here, unchanged.
  IF position('REPORT_NOT_CREATOR' IN v_before.prosrc) = 0 THEN
    RAISE EXCEPTION 'get_live_exam_report has lost its creator-only check: not changing it';
  END IF;
  IF NOT v_before.prosecdef
     OR NOT ('search_path=public' = ANY (COALESCE(v_before.proconfig, '{}'::text[]))) THEN
    RAISE EXCEPTION 'get_live_exam_report is not the SECURITY DEFINER, search_path=public function this file expects: not changing it';
  END IF;

  ALTER FUNCTION public.get_live_exam_report(uuid) VOLATILE;

  -- Self-check: the marking changed, and nothing else did.
  SELECT p.prosrc, p.prosecdef, p.proconfig, p.proowner, p.proacl::text AS acl, p.provolatile
    INTO v_after
    FROM pg_proc p
   WHERE p.oid = to_regprocedure(v_fn);

  IF v_after.provolatile <> 'v' THEN
    RAISE EXCEPTION 'get_live_exam_report is still marked read-only';
  END IF;
  IF v_after.prosrc IS DISTINCT FROM v_before.prosrc
     OR v_after.prosecdef IS DISTINCT FROM v_before.prosecdef
     OR v_after.proconfig IS DISTINCT FROM v_before.proconfig
     OR v_after.proowner IS DISTINCT FROM v_before.proowner
     OR v_after.acl IS DISTINCT FROM v_before.acl THEN
    RAISE EXCEPTION 'get_live_exam_report changed beyond its marking';
  END IF;
  IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'creators can no longer call get_live_exam_report';
  END IF;

  RAISE NOTICE 'Live report fixed: a report that was never saved now opens for its creator, and is saved';
END $$;

NOTIFY pgrst, 'reload schema';
