-- ============================================================
-- Custom tests: which of these questions has the student had before?
-- ============================================================
-- Paste AFTER 20261204000000_custom_tests.sql (it stands on that file's
-- gate and history; this file refuses to run without them). It changes
-- nothing in that file: it adds one function and nothing else. Safe to
-- paste twice.
--
-- WHY
-- With "Not seen before" or "Got wrong before" on, the builder shows how many
-- questions a test can have ("of 41 available"). The database counts the
-- topics with the filter applied, but the browser also has to know, for each
-- question the student always includes or leaves out, whether the filter
-- already covers it — and it had no way to tell, so the number could be off
-- by a few (owner's decision, 2026-12-09: make it exact).
--
-- WHAT IT COSTS
-- One read of the student's own answers, the same read the tree already makes
-- whenever a history filter is on. The browser asks only when a history
-- filter is on AND the student always includes or leaves out at least one
-- question, and again only when that list changes. A builder with no history
-- filter never calls this.
--
-- THE NAME
-- Not custom_test_…: the self-check at the end of 20261204000000 refuses any
-- function of that name it does not list itself, so pasting that file again
-- would fail once this one existed.

DO $need$
BEGIN
  IF to_regprocedure('public.custom_test__gate()') IS NULL
     OR to_regprocedure('public.custom_test__history(uuid)') IS NULL
     OR to_regprocedure('public.custom_test__no(text)') IS NULL THEN
    RAISE EXCEPTION 'custom tests, had before: paste 20261204000000_custom_tests.sql first';
  END IF;
END
$need$;

-- For the caller, and only for the ids asked about (at most 1,000: a test
-- always includes at most its size, and leaves out at most 500): `seen` are
-- the ones they have answered before, `wrong` the ones whose latest verdict
-- was wrong — the very judgement "Not seen before" and "Got wrong before"
-- make (custom_test__history, read by custom_test__match), so the two can
-- never disagree. An id that is not a question, or not in the bank, is simply
-- in neither list. Nothing about anyone else is read or returned.
CREATE OR REPLACE FUNCTION public.ct_had_before(p_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_seen jsonb;
  v_wrong jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  IF coalesce(cardinality(p_ids), 0) > 1000 THEN
    RETURN public.custom_test__no('bad_request');
  END IF;

  SELECT coalesce(jsonb_agg(h.question_id ORDER BY h.question_id), '[]'::jsonb),
         coalesce(jsonb_agg(h.question_id ORDER BY h.question_id) FILTER (WHERE h.wrong), '[]'::jsonb)
    INTO v_seen, v_wrong
  FROM public.custom_test__history(auth.uid()) h
  WHERE h.question_id = ANY (coalesce(p_ids, '{}'::uuid[]));

  RETURN jsonb_build_object('ok', true, 'seen', v_seen, 'wrong', v_wrong);
END;
$$;


-- ============================================================
-- Grants: signed-in callers only (the function checks the account inside)
-- ============================================================
DO $grants$
BEGIN
  -- One statement naming every role that holds the grant on Supabase (the
  -- house rule since 20260850000000), then EXECUTE handed back where it is
  -- meant to be. A database without the Supabase roles keeps its grants.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION public.ct_had_before(uuid[]) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.ct_had_before(uuid[]) TO authenticated;
  ELSE
    RAISE NOTICE 'custom tests, had before: roles anon/authenticated not found, grants left as they are';
  END IF;
END
$grants$;


-- ============================================================
-- Self-check: it is there, once, locked, and refuses a caller with no account
-- ============================================================
DO $check$
DECLARE
  v_wrong TEXT[] := ARRAY[]::TEXT[];
  v_fn oid := to_regprocedure('public.ct_had_before(uuid[])');
  v_claims TEXT;
BEGIN
  IF v_fn IS NULL THEN
    v_wrong := v_wrong || 'ct_had_before(uuid[]) is missing'::text;
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'ct_had_before') <> 1 THEN
    v_wrong := v_wrong || 'ct_had_before is missing or overloaded'::text;
  END IF;

  IF v_fn IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    IF has_function_privilege('anon', v_fn, 'EXECUTE') THEN
      v_wrong := v_wrong || 'anon can run ct_had_before'::text;
    END IF;
    IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      v_wrong := v_wrong || 'signed-in students cannot run ct_had_before'::text;
    END IF;
  END IF;

  -- Run with a token whose account does not exist: refused as signed out
  -- (28000), before anything is read. The token is local to this paste and
  -- put back straight after.
  IF v_fn IS NOT NULL THEN
    v_claims := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims',
              jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM public.ct_had_before('{}'::uuid[]);
      v_wrong := v_wrong || 'ct_had_before answered a token whose account does not exist'::text;
    EXCEPTION WHEN invalid_authorization_specification THEN
      NULL;
    END;
    PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  END IF;

  IF cardinality(v_wrong) > 0 THEN
    RAISE EXCEPTION 'custom tests, had before: %', array_to_string(v_wrong, '; ');
  END IF;

  RAISE NOTICE 'custom tests, had before: ct_had_before in place';
END
$check$;

-- PostgREST caches the schema; without this the new function answers
-- PGRST202 until the cache happens to refresh.
NOTIFY pgrst, 'reload schema';
