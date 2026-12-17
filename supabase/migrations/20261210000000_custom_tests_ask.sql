-- ============================================================
-- Custom tests: "Create custom test with AI" (code name "ask")
-- ============================================================
-- PASTE ORDER
--   1. 20261204000000_custom_tests.sql       (this file stands on its gate,
--      its day and its settings row, and refuses to run without them)
--   2. 20261209000000_custom_tests_had_before.sql   (either side of this one:
--      the two files touch nothing of each other's)
--   3. THIS FILE
--   4. 20261206000000_security_hardening.sql AGAIN, last. Nothing in it
--      touches what this file adds: its revokes pick functions a signed-out
--      visitor can run, and this file leaves none.
-- Safe to paste twice: tables and the settings part are added only when
-- absent, functions are replaced, grants are set again.
--
-- WHAT THIS ADDS (docs/custom-tests-ask.md section 6 is the contract;
-- src/lib/customTests/ask/types.ts holds every key, range and shape)
--   app_settings 'custom_tests'  an "ask" part: {mode, per_student, per_day},
--                                added only when the row has none, so a second
--                                paste never resets what the admin chose. It
--                                starts as mode "off".
--   ct_ask_usage    one row per student per Indian day: AI-read messages
--                   (calls) and ct_ask_note calls (notes). Kept about a week.
--   ct_ask_tally    counters under a FIXED list of keys; no text a student
--                   typed can become a key. Names no student. (day, 'calls')
--                   is the site's counter for that day.
--   ct_ask_state    one row: the last good reply and the last failure.
--   ct_ask_testers  the student accounts that see the window in testers mode.
--   ct_ask_status, ct_ask_begin, ct_ask_note       signed-in callers
--   ct_ask__finish                                 the edge function only
--   admin_ct_ask_settings_set, admin_ct_ask_stats, admin_ct_ask_tester_set
--
-- WHAT IT COSTS
-- Nothing on the hub: the switch rides in the settings row the hub already
-- reads. ct_ask_status is asked only in testers mode and when the window
-- opens; ct_ask_begin and ct_ask__finish run once per message Gemini reads.
--
-- THE NAMES
-- Never custom_test…: the self-check at the end of 20261204000000 refuses any
-- function of that name it does not list itself, so pasting that file again
-- would fail once this one existed.
--
-- HOW TO CHECK IT WORKED
-- The paste ends with a self-check that raises if a function, grant, table,
-- policy or the settings part is missing, and otherwise prints
--   custom tests, ask: 7 functions, 4 tables, settings part in place
-- From outside: POST /rest/v1/rpc/ct_ask_status with the public key alone is
-- refused with 42501 (PGRST202 means not pasted).
-- ============================================================

DO $need$
BEGIN
  IF to_regprocedure('public.custom_test__gate()') IS NULL
     OR to_regprocedure('public.custom_test__day()') IS NULL
     OR to_regprocedure('public.custom_test__no(text)') IS NULL
     OR to_regprocedure('public.custom_test__int(jsonb)') IS NULL
     OR to_regprocedure('public.custom_test__int_in(jsonb, integer, integer, integer)') IS NULL
     OR to_regprocedure('public.custom_test__settings()') IS NULL
     OR to_regprocedure('public.exam_groups_admin_gate()') IS NULL
     OR to_regclass('public.custom_test_quota') IS NULL
     OR to_regclass('public.custom_tests') IS NULL
     OR to_regclass('public.app_settings') IS NULL THEN
    RAISE EXCEPTION 'custom tests, ask: paste 20261204000000_custom_tests.sql first';
  END IF;
END
$need$;


-- ============================================================
-- 1. Tables
--
-- RLS on. A student may read their own usage rows; nothing else is readable
-- from a browser and nothing at all is writable: every write goes through the
-- functions below, which run as the owner.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.ct_ask_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day     date NOT NULL,
  calls   integer NOT NULL DEFAULT 0,
  notes   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
-- The week-old sweep and the admin card read by day.
CREATE INDEX IF NOT EXISTS ct_ask_usage_day ON public.ct_ask_usage (day);

CREATE TABLE IF NOT EXISTS public.ct_ask_tally (
  day date NOT NULL,
  key text NOT NULL,
  n   bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (day, key)
);

CREATE TABLE IF NOT EXISTS public.ct_ask_state (
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_ok_at      timestamptz,
  last_ok_model   text,
  last_fail_at    timestamptz,
  last_fail_class text
);

CREATE TABLE IF NOT EXISTS public.ct_ask_testers (
  user_id  uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ct_ask_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ct_ask_tally ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ct_ask_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ct_ask_testers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students read their own ask usage" ON public.ct_ask_usage;
CREATE POLICY "Students read their own ask usage" ON public.ct_ask_usage
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));


-- ============================================================
-- 2. The "ask" part of the settings row
--
-- Only when the row has none: a re-paste must not undo the admin. A value
-- that is missing, of the wrong type or out of range reads as its default
-- (mode "off", per_student 20 in 0..100, per_day 500 in 0..5000).
-- ============================================================
UPDATE public.app_settings
SET value = value || '{"ask": {"mode": "off", "per_student": 20, "per_day": 500}}'::jsonb
WHERE key = 'custom_tests'
  AND jsonb_typeof(value) = 'object'
  AND NOT (value ? 'ask');


-- ============================================================
-- 3. Functions
--
-- Every one reads the "ask" part with the same three rules:
--   mode         "off" | "testers" | "on", anything else "off"
--   per_student  an integral number 0..100, anything else 20
--   per_day      an integral number 0..5000, anything else 500
-- The day is custom_test__day(): it turns at midnight, India time.
-- ============================================================

-- {ok, mode, on_for_me, left, stop}. Writes nothing. For the hub in testers
-- mode and for the window when it opens. A creator, or custom tests switched
-- off, gets on_for_me false with left 0 and stop null (no refusal shape).
CREATE OR REPLACE FUNCTION public.ct_ask_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_uid uuid;
  v_day date;
  v_mode text;
  v_per_student integer;
  v_per_day integer;
  v_on boolean;
  v_calls integer;
  v_site bigint;
  v_left_me integer;
  v_left_site bigint;
BEGIN
  -- Raises 28000 for no user and for an account that is gone.
  v_no := public.custom_test__gate();
  v_uid := auth.uid();
  v_day := public.custom_test__day();

  SELECT CASE WHEN a ->> 'mode' IN ('off', 'testers', 'on') THEN a ->> 'mode' ELSE 'off' END,
         public.custom_test__int_in(a -> 'per_student', 0, 100, 20),
         public.custom_test__int_in(a -> 'per_day', 0, 5000, 500)
    INTO v_mode, v_per_student, v_per_day
  FROM (SELECT (SELECT s.value -> 'ask' FROM public.app_settings s WHERE s.key = 'custom_tests') AS a) cfg;

  v_on := v_no IS NULL
          AND (v_mode = 'on'
               OR (v_mode = 'testers' AND EXISTS (SELECT 1 FROM public.ct_ask_testers t WHERE t.user_id = v_uid)));
  IF NOT v_on THEN
    RETURN jsonb_build_object('ok', true, 'mode', v_mode, 'on_for_me', false, 'left', 0, 'stop', NULL);
  END IF;

  SELECT coalesce(max(u.calls), 0) INTO v_calls
  FROM public.ct_ask_usage u WHERE u.user_id = v_uid AND u.day = v_day;
  SELECT coalesce(max(t.n), 0) INTO v_site
  FROM public.ct_ask_tally t WHERE t.day = v_day AND t.key = 'calls';

  v_left_me := greatest(v_per_student - v_calls, 0);
  v_left_site := greatest(v_per_day - v_site, 0);
  RETURN jsonb_build_object(
    'ok', true,
    'mode', v_mode,
    'on_for_me', true,
    'left', least(v_left_me, v_left_site),
    'stop', CASE WHEN v_left_site = 0 THEN 'site_limit' WHEN v_left_me = 0 THEN 'daily_limit' END);
END;
$$;

-- One AI-read message, counted before Gemini is asked. Run by the edge
-- function with the student's own token (harmless from a browser: a refused
-- call writes nothing, so a script can use up its own messages and no more).
-- In this order:
--   1. the custom-test gate (28000 raised; a creator or custom tests off: off)
--   2. the mode: off → off; testers and not on the list → not_tester
--   3. the student's tests today at the daily test limit → test_limit
--   4. the student's calls, raised by one only while under per_student
--   5. the site's (day, 'calls'), raised by one only while under per_day;
--      refused → site_limit, and step 4 is rolled back with it
-- Steps 4 and 5 are one statement each, so two calls at once cannot both
-- pass the last place, and a limit of 0 lets nothing through. A call that
-- passes also deletes usage rows older than 7 days.
CREATE OR REPLACE FUNCTION public.ct_ask_begin()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_uid uuid;
  v_day date;
  v_mode text;
  v_per_student integer;
  v_per_day integer;
  v_tests integer;
  v_calls integer;
  v_site bigint;
  v_n integer;
  v_left_me integer;
  v_left_site bigint;
BEGIN
  -- 1.
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN public.custom_test__no('off');
  END IF;
  v_uid := auth.uid();
  v_day := public.custom_test__day();

  -- 2.
  SELECT CASE WHEN a ->> 'mode' IN ('off', 'testers', 'on') THEN a ->> 'mode' ELSE 'off' END,
         public.custom_test__int_in(a -> 'per_student', 0, 100, 20),
         public.custom_test__int_in(a -> 'per_day', 0, 5000, 500)
    INTO v_mode, v_per_student, v_per_day
  FROM (SELECT (SELECT s.value -> 'ask' FROM public.app_settings s WHERE s.key = 'custom_tests') AS a) cfg;
  IF v_mode = 'off' THEN
    RETURN public.custom_test__no('off');
  END IF;
  IF v_mode = 'testers' AND NOT EXISTS (SELECT 1 FROM public.ct_ask_testers t WHERE t.user_id = v_uid) THEN
    RETURN public.custom_test__no('not_tester');
  END IF;

  -- 3.
  SELECT coalesce(max(q.created), 0) INTO v_tests
  FROM public.custom_test_quota q WHERE q.user_id = v_uid AND q.day = v_day;
  IF v_tests >= (public.custom_test__settings() ->> 'max_tests_per_day')::integer THEN
    RETURN public.custom_test__no('test_limit');
  END IF;

  -- 4 and 5, both or neither: a site refusal raises inside this block, and
  -- the block's rollback takes the student's step back with it.
  BEGIN
    INSERT INTO public.ct_ask_usage AS u (user_id, day, calls)
    SELECT v_uid, v_day, 1 WHERE v_per_student > 0
    ON CONFLICT (user_id, day) DO UPDATE SET calls = u.calls + 1
      WHERE u.calls < v_per_student
    RETURNING u.calls INTO v_calls;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN
      RETURN public.custom_test__no('daily_limit');
    END IF;

    INSERT INTO public.ct_ask_tally AS t (day, key, n)
    SELECT v_day, 'calls', 1 WHERE v_per_day > 0
    ON CONFLICT (day, key) DO UPDATE SET n = t.n + 1
      WHERE t.n < v_per_day
    RETURNING t.n INTO v_site;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN
      RAISE EXCEPTION 'ct_ask_begin: the site limit is reached' USING ERRCODE = 'CTA01';
    END IF;
  EXCEPTION WHEN SQLSTATE 'CTA01' THEN
    RETURN public.custom_test__no('site_limit');
  END;

  DELETE FROM public.ct_ask_usage u WHERE u.day < v_day - 7;

  v_left_me := greatest(v_per_student - v_calls, 0);
  v_left_site := greatest(v_per_day - v_site, 0);
  RETURN jsonb_build_object(
    'ok', true,
    'day', to_jsonb(v_day),
    'left', least(v_left_me, v_left_site),
    'stop', CASE WHEN v_left_site = 0 THEN 'site_limit' WHEN v_left_me = 0 THEN 'daily_limit' END);
END;
$$;

-- The phone's own counts, sent when the window closes or hands off. At most
-- 10 calls per student per day (notes); of each call, the first 12 entries
-- are read, each one on the phone's fixed list adds 1 to that day's tally (a
-- repeat adds again), anything else is dropped. Refusals: off (the gate
-- refuses, or mode off), not_tester, note_limit; a refusal writes nothing.
CREATE OR REPLACE FUNCTION public.ct_ask_note(p_keys text[])
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- ASK_TALLY_PHONE_KEYS of types.ts (35). ct-ask-sql compares the two.
  v_phone_keys CONSTANT text[] := ARRAY[
    'phone:phone_only', 'phone:not_understood', 'phone:off_topic', 'phone:personal',
    'phone:stress', 'phone:distress',
    'phone:unsupported:difficulty', 'phone:unsupported:negative_marking',
    'phone:unsupported:marks', 'phone:unsupported:explanations',
    'phone:unsupported:new_questions', 'phone:unsupported:full_paper',
    'phone:unsupported:other_language', 'phone:unsupported:repeat_last',
    'phone:exam_missing:neet', 'phone:exam_missing:jee_main', 'phone:exam_missing:jee_advanced',
    'phone:exam_missing:bitsat', 'phone:exam_missing:cuet', 'phone:exam_missing:nda',
    'phone:exam_missing:ssc_mts', 'phone:exam_missing:ssc_cgl', 'phone:exam_missing:ssc_chsl',
    'phone:exam_missing:ssc_gd', 'phone:exam_missing:ssc_cpo', 'phone:exam_missing:upsc',
    'phone:exam_missing:state_psc', 'phone:exam_missing:bank', 'phone:exam_missing:railway',
    'phone:exam_missing:cat', 'phone:exam_missing:xat', 'phone:exam_missing:gate',
    'phone:exam_missing:ctet',
    'phone:held_back', 'phone:handoff'
  ];
  v_no jsonb;
  v_uid uuid;
  v_day date;
  v_mode text;
  v_n integer;
  v_counted integer;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN public.custom_test__no('off');
  END IF;
  v_uid := auth.uid();
  v_day := public.custom_test__day();

  SELECT CASE WHEN a ->> 'mode' IN ('off', 'testers', 'on') THEN a ->> 'mode' ELSE 'off' END
    INTO v_mode
  FROM (SELECT (SELECT s.value -> 'ask' FROM public.app_settings s WHERE s.key = 'custom_tests') AS a) cfg;
  IF v_mode = 'off' THEN
    RETURN public.custom_test__no('off');
  END IF;
  IF v_mode = 'testers' AND NOT EXISTS (SELECT 1 FROM public.ct_ask_testers t WHERE t.user_id = v_uid) THEN
    RETURN public.custom_test__no('not_tester');
  END IF;

  -- One statement: raised only while under 10.
  INSERT INTO public.ct_ask_usage AS u (user_id, day, notes)
  VALUES (v_uid, v_day, 1)
  ON CONFLICT (user_id, day) DO UPDATE SET notes = u.notes + 1
    WHERE u.notes < 10;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN
    RETURN public.custom_test__no('note_limit');
  END IF;

  -- In key order: two students closing their windows at once then lock the
  -- shared rows in one order and cannot deadlock (grouping alone hands rows
  -- over in hash order).
  INSERT INTO public.ct_ask_tally AS t (day, key, n)
  SELECT v_day, x.k, count(*)
  FROM unnest(coalesce(p_keys, ARRAY[]::text[])) WITH ORDINALITY AS x(k, i)
  WHERE x.i <= 12 AND x.k = ANY (v_phone_keys)
  GROUP BY x.k
  ORDER BY x.k
  ON CONFLICT (day, key) DO UPDATE SET n = t.n + excluded.n;

  SELECT count(*)::integer INTO v_counted
  FROM unnest(coalesce(p_keys, ARRAY[]::text[])) WITH ORDINALITY AS x(k, i)
  WHERE x.i <= 12 AND x.k = ANY (v_phone_keys);

  RETURN jsonb_build_object('ok', true, 'counted', v_counted);
END;
$$;

-- After a message, from the edge function (service_role only). Names no
-- student. p_day is the day ct_ask_begin returned; null (after a refusal,
-- when there is none) means today. The first 32 entries of p_keys are read:
-- each one on the function's list adds 1, except the keys this function
-- derives itself (calls, tokens_in, tokens_out, speed:*), which are dropped.
-- `calls` is raised by ct_ask_begin alone. Then the token sums and one speed
-- bucket (ms < 1000, < 2500, < 6000, the rest), and the state row: a model
-- means a good reply, a fail:<class> key a failure of that class.
CREATE OR REPLACE FUNCTION public.ct_ask__finish(
  p_day date,
  p_keys text[],
  p_model text,
  p_ms integer,
  p_tokens_in integer,
  p_tokens_out integer
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- ASK_TALLY_FUNCTION_KEYS of types.ts (70). ct-ask-sql compares the two.
  v_function_keys CONSTANT text[] := ARRAY[
    'calls',
    'ok', 'unclear', 'not_found', 'which_one', 'off_topic', 'stress', 'distress', 'repair', 'drop',
    'fail:google_refused', 'fail:google_error', 'fail:key_refused', 'fail:needs_verifying',
    'fail:model_missing', 'fail:too_slow', 'fail:bad_reply', 'fail:blocked', 'fail:other',
    'slot:own:good', 'slot:own:refused', 'slot:primary:good', 'slot:primary:refused',
    'slot:fallback:good', 'slot:fallback:refused', 'slot:fallback2:good', 'slot:fallback2:refused',
    'slot:fallback3:good', 'slot:fallback3:refused', 'own_key_unusable',
    'refused:off', 'refused:not_tester', 'refused:daily_limit', 'refused:site_limit',
    'refused:test_limit',
    'unsupported:difficulty', 'unsupported:negative_marking', 'unsupported:marks',
    'unsupported:explanations', 'unsupported:new_questions', 'unsupported:full_paper',
    'unsupported:other_language', 'unsupported:repeat_last', 'unsupported:other',
    'exam_missing:neet', 'exam_missing:jee_main', 'exam_missing:jee_advanced',
    'exam_missing:bitsat', 'exam_missing:cuet', 'exam_missing:nda', 'exam_missing:ssc_mts',
    'exam_missing:ssc_cgl', 'exam_missing:ssc_chsl', 'exam_missing:ssc_gd', 'exam_missing:ssc_cpo',
    'exam_missing:upsc', 'exam_missing:state_psc', 'exam_missing:bank', 'exam_missing:railway',
    'exam_missing:cat', 'exam_missing:xat', 'exam_missing:gate', 'exam_missing:ctet',
    'exam_missing:other',
    'tokens_in', 'tokens_out', 'speed:under_1s', 'speed:1_to_2_5s', 'speed:2_5_to_6s',
    'speed:over_6s'
  ];
  -- ASK_TALLY_DERIVED_KEYS of types.ts (7): never taken from p_keys.
  v_derived_keys CONSTANT text[] := ARRAY[
    'calls', 'tokens_in', 'tokens_out', 'speed:under_1s', 'speed:1_to_2_5s', 'speed:2_5_to_6s',
    'speed:over_6s'
  ];
  v_day date;
  v_fail text;
BEGIN
  v_day := coalesce(p_day, public.custom_test__day());

  -- The accepted keys (1 each, a repeat adds again), then the derived ones:
  -- the token sums when given (a count above 0), one speed bucket when p_ms
  -- is given. Grouped, so one row per key and day; in key order, so two
  -- messages finishing at once lock their shared rows (ok, tokens_in, a
  -- slot…) in one order and cannot deadlock.
  INSERT INTO public.ct_ask_tally AS t (day, key, n)
  SELECT v_day, r.k, sum(r.n)
  FROM (
    SELECT x.k, 1::bigint AS n
    FROM unnest(coalesce(p_keys, ARRAY[]::text[])) WITH ORDINALITY AS x(k, i)
    WHERE x.i <= 32 AND x.k = ANY (v_function_keys) AND NOT (x.k = ANY (v_derived_keys))
    UNION ALL
    SELECT 'tokens_in', p_tokens_in::bigint WHERE p_tokens_in > 0
    UNION ALL
    SELECT 'tokens_out', p_tokens_out::bigint WHERE p_tokens_out > 0
    UNION ALL
    SELECT CASE WHEN p_ms < 1000 THEN 'speed:under_1s'
                WHEN p_ms < 2500 THEN 'speed:1_to_2_5s'
                WHEN p_ms < 6000 THEN 'speed:2_5_to_6s'
                ELSE 'speed:over_6s' END, 1::bigint
    WHERE p_ms IS NOT NULL
  ) r
  GROUP BY r.k
  ORDER BY r.k
  ON CONFLICT (day, key) DO UPDATE SET n = t.n + excluded.n;

  -- The last failure class this call named, if any (from the fixed list, so
  -- never free text).
  SELECT substr(x.k, 6) INTO v_fail
  FROM unnest(coalesce(p_keys, ARRAY[]::text[])) WITH ORDINALITY AS x(k, i)
  WHERE x.i <= 32 AND x.k = ANY (v_function_keys) AND x.k LIKE 'fail:%'
  ORDER BY x.i DESC
  LIMIT 1;

  IF p_model IS NOT NULL THEN
    INSERT INTO public.ct_ask_state AS s (id, last_ok_at, last_ok_model)
    VALUES (true, now(), p_model)
    ON CONFLICT (id) DO UPDATE SET last_ok_at = excluded.last_ok_at, last_ok_model = excluded.last_ok_model;
  END IF;
  IF v_fail IS NOT NULL THEN
    INSERT INTO public.ct_ask_state AS s (id, last_fail_at, last_fail_class)
    VALUES (true, now(), v_fail)
    ON CONFLICT (id) DO UPDATE SET last_fail_at = excluded.last_fail_at, last_fail_class = excluded.last_fail_class;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- The admin's switch and limits. Changes only the "ask" part, in one
-- statement (the rest of the row is the custom-test setter's). Keys it does
-- not know are ignored. Returns the part with every default filled in.
CREATE OR REPLACE FUNCTION public.admin_ct_ask_settings_set(p_settings jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_patch jsonb := '{}'::jsonb;
  v_key text;
  v_lo integer;
  v_hi integer;
  v_n integer;
  v_out jsonb;
BEGIN
  PERFORM public.exam_groups_admin_gate();
  IF jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Send the settings as a JSON object.';
  END IF;

  IF p_settings ? 'mode' THEN
    IF jsonb_typeof(p_settings -> 'mode') IS DISTINCT FROM 'string'
       OR NOT (p_settings ->> 'mode' IN ('off', 'testers', 'on')) THEN
      RAISE EXCEPTION 'mode must be "off", "testers" or "on".';
    END IF;
    v_patch := v_patch || jsonb_build_object('mode', p_settings ->> 'mode');
  END IF;

  FOR v_key, v_lo, v_hi IN
    SELECT * FROM (VALUES ('per_student', 0, 100), ('per_day', 0, 5000)) AS r(k, lo, hi)
  LOOP
    IF p_settings ? v_key THEN
      v_n := public.custom_test__int(p_settings -> v_key);
      IF v_n IS NULL OR v_n < v_lo OR v_n > v_hi THEN
        RAISE EXCEPTION '% must be a whole number from % to %.', v_key, v_lo, v_hi;
      END IF;
      v_patch := v_patch || jsonb_build_object(v_key, v_n);
    END IF;
  END LOOP;

  UPDATE public.app_settings s
  SET value = s.value || jsonb_build_object('ask',
                CASE WHEN jsonb_typeof(s.value -> 'ask') = 'object' THEN s.value -> 'ask' ELSE '{}'::jsonb END
                || v_patch),
      updated_at = now(),
      updated_by = auth.uid()
  WHERE s.key = 'custom_tests' AND jsonb_typeof(s.value) = 'object'
  RETURNING s.value -> 'ask' INTO v_out;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The custom_tests settings row is missing: paste 20261204000000_custom_tests.sql again.';
  END IF;

  RETURN jsonb_build_object(
    'mode', CASE WHEN v_out ->> 'mode' IN ('off', 'testers', 'on') THEN v_out ->> 'mode' ELSE 'off' END,
    'per_student', public.custom_test__int_in(v_out -> 'per_student', 0, 100, 20),
    'per_day', public.custom_test__int_in(v_out -> 'per_day', 0, 5000, 500));
END;
$$;

-- AskAdminStats: the admin card. VOLATILE because it also deletes usage rows
-- older than 7 days, so old rows go even while the switch is off. Today and
-- the 7 days ending today (India time); heavy users and testers by e-mail.
CREATE OR REPLACE FUNCTION public.admin_ct_ask_stats()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day date;
  v_mode text;
  v_per_student integer;
  v_per_day integer;
  v_from timestamptz;
  v_to timestamptz;
  v_today_from timestamptz;
BEGIN
  PERFORM public.exam_groups_admin_gate();
  v_day := public.custom_test__day();

  DELETE FROM public.ct_ask_usage u WHERE u.day < v_day - 7;

  SELECT CASE WHEN a ->> 'mode' IN ('off', 'testers', 'on') THEN a ->> 'mode' ELSE 'off' END,
         public.custom_test__int_in(a -> 'per_student', 0, 100, 20),
         public.custom_test__int_in(a -> 'per_day', 0, 5000, 500)
    INTO v_mode, v_per_student, v_per_day
  FROM (SELECT (SELECT s.value -> 'ask' FROM public.app_settings s WHERE s.key = 'custom_tests') AS a) cfg;

  -- The Indian days as instants, for custom_tests.created_at.
  v_from := (v_day - 6)::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_today_from := v_day::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_to := (v_day + 1)::timestamp AT TIME ZONE 'Asia/Kolkata';

  RETURN jsonb_build_object(
    'ok', true,
    'settings', jsonb_build_object('mode', v_mode, 'per_student', v_per_student, 'per_day', v_per_day),
    'day', to_jsonb(v_day),
    'today', (SELECT coalesce(jsonb_object_agg(t.key, t.n), '{}'::jsonb)
              FROM public.ct_ask_tally t WHERE t.day = v_day),
    'last7', (SELECT coalesce(jsonb_object_agg(x.key, x.n), '{}'::jsonb)
              FROM (SELECT t.key, sum(t.n) AS n FROM public.ct_ask_tally t
                    WHERE t.day > v_day - 7 AND t.day <= v_day GROUP BY t.key) x),
    -- site_limit_reached: a message was refused for it that day, or (today,
    -- under today's limit) no message is left.
    'days', (SELECT jsonb_agg(jsonb_build_object(
                      'day', to_jsonb(d.day),
                      'calls', coalesce(c.n, 0),
                      'site_limit_reached', coalesce(r.n, 0) > 0
                                            OR (d.day = v_day AND coalesce(c.n, 0) >= v_per_day))
                    ORDER BY d.day DESC)
             FROM (SELECT v_day - g AS day FROM generate_series(0, 6) g) d
             LEFT JOIN public.ct_ask_tally c ON c.day = d.day AND c.key = 'calls'
             LEFT JOIN public.ct_ask_tally r ON r.day = d.day AND r.key = 'refused:site_limit'),
    'students', jsonb_build_object(
      'today', (SELECT count(DISTINCT u.user_id) FROM public.ct_ask_usage u
                WHERE u.day = v_day AND (u.calls > 0 OR u.notes > 0)),
      'last7', (SELECT count(DISTINCT u.user_id) FROM public.ct_ask_usage u
                WHERE u.day > v_day - 7 AND u.day <= v_day AND (u.calls > 0 OR u.notes > 0))),
    'heaviest', (SELECT coalesce(jsonb_agg(jsonb_build_object('email', h.email, 'calls', h.calls)
                                           ORDER BY h.calls DESC, h.email), '[]'::jsonb)
                 FROM (SELECT coalesce(au.email, '') AS email, u.calls
                       FROM public.ct_ask_usage u JOIN auth.users au ON au.id = u.user_id
                       WHERE u.day = v_day AND u.calls > 0
                       ORDER BY u.calls DESC, coalesce(au.email, '')
                       LIMIT 5) h),
    'tests', (SELECT jsonb_build_object(
                       'today', jsonb_build_object(
                         'ask', count(*) FILTER (WHERE ct.created_at >= v_today_from AND ct.recipe ->> 'quick' = 'ask'),
                         'ask_ai', count(*) FILTER (WHERE ct.created_at >= v_today_from AND ct.recipe ->> 'quick' = 'ask-ai')),
                       'last7', jsonb_build_object(
                         'ask', count(*) FILTER (WHERE ct.recipe ->> 'quick' = 'ask'),
                         'ask_ai', count(*) FILTER (WHERE ct.recipe ->> 'quick' = 'ask-ai')))
              FROM public.custom_tests ct
              WHERE ct.created_at >= v_from AND ct.created_at < v_to
                AND ct.recipe ->> 'quick' IN ('ask', 'ask-ai')),
    'state', (SELECT jsonb_build_object(
                       'last_ok_at', s.last_ok_at, 'last_ok_model', s.last_ok_model,
                       'last_fail_at', s.last_fail_at, 'last_fail_class', s.last_fail_class)
              FROM (SELECT 1) one LEFT JOIN public.ct_ask_state s ON s.id),
    'testers', (SELECT coalesce(jsonb_agg(jsonb_build_object('email', coalesce(au.email, ''))
                                          ORDER BY lower(coalesce(au.email, ''))), '[]'::jsonb)
                FROM public.ct_ask_testers t JOIN auth.users au ON au.id = t.user_id));
END;
$$;

-- Add (p_on true) or remove (false) a tester by e-mail, case-blind. Testers
-- are student accounts: adding any other account is refused (not_student).
-- An address with no account: not_found.
CREATE OR REPLACE FUNCTION public.admin_ct_ask_tester_set(p_email text, p_on boolean)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_type text;
BEGIN
  PERFORM public.exam_groups_admin_gate();
  IF p_on IS NULL THEN
    RAISE EXCEPTION 'p_on must be true or false.';
  END IF;

  SELECT au.id, au.raw_user_meta_data ->> 'user_type' INTO v_uid, v_type
  FROM auth.users au
  WHERE lower(au.email) = lower(btrim(coalesce(p_email, '')))
    AND btrim(coalesce(p_email, '')) <> ''
  ORDER BY (au.email = btrim(p_email)) DESC, au.created_at
  LIMIT 1;
  IF v_uid IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;

  IF p_on THEN
    IF coalesce(v_type, '') <> 'student' THEN
      RETURN public.custom_test__no('not_student');
    END IF;
    INSERT INTO public.ct_ask_testers (user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.ct_ask_testers t WHERE t.user_id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'testers', (SELECT coalesce(jsonb_agg(jsonb_build_object('email', coalesce(au.email, ''))
                                          ORDER BY lower(coalesce(au.email, ''))), '[]'::jsonb)
                FROM public.ct_ask_testers t JOIN auth.users au ON au.id = t.user_id));
END;
$$;


-- ============================================================
-- 4. Grants
--
-- Signed-in callers: status, begin, note (each checks the account inside)
-- and the three admin functions (each checks the admin address inside).
-- The edge function alone (service_role): ct_ask__finish. Nobody signed out.
-- Each REVOKE names every role that holds the grant on Supabase (the house
-- rule since 20260850000000); a database without those roles keeps its
-- grants.
-- ============================================================
DO $grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.ct_ask_usage FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON TABLE public.ct_ask_tally FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON TABLE public.ct_ask_state FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON TABLE public.ct_ask_testers FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.ct_ask_usage TO authenticated;

    REVOKE EXECUTE ON FUNCTION public.ct_ask_status() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.ct_ask_status() TO authenticated;
    REVOKE EXECUTE ON FUNCTION public.ct_ask_begin() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.ct_ask_begin() TO authenticated;
    REVOKE EXECUTE ON FUNCTION public.ct_ask_note(text[]) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.ct_ask_note(text[]) TO authenticated;
    REVOKE EXECUTE ON FUNCTION public.ct_ask__finish(date, text[], text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
    REVOKE EXECUTE ON FUNCTION public.admin_ct_ask_settings_set(jsonb) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.admin_ct_ask_settings_set(jsonb) TO authenticated;
    REVOKE EXECUTE ON FUNCTION public.admin_ct_ask_stats() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.admin_ct_ask_stats() TO authenticated;
    REVOKE EXECUTE ON FUNCTION public.admin_ct_ask_tester_set(text, boolean) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.admin_ct_ask_tester_set(text, boolean) TO authenticated;
  ELSE
    RAISE NOTICE 'custom tests, ask: roles anon/authenticated not found, grants left as they are';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON TABLE public.ct_ask_usage TO service_role;
    GRANT ALL ON TABLE public.ct_ask_tally TO service_role;
    GRANT ALL ON TABLE public.ct_ask_state TO service_role;
    GRANT ALL ON TABLE public.ct_ask_testers TO service_role;
    GRANT EXECUTE ON FUNCTION public.ct_ask__finish(date, text[], text, integer, integer, integer) TO service_role;
  END IF;
END
$grants$;


-- ============================================================
-- 5. Self-check: every function once, every grant, every table and policy,
-- the settings part, and a token with no account refused as signed out
-- ============================================================
DO $check$
DECLARE
  r RECORD;
  v_t TEXT;
  v_wrong TEXT[] := ARRAY[]::TEXT[];
  v_fns TEXT[] := ARRAY[
    'public.ct_ask_status()',
    'public.ct_ask_begin()',
    'public.ct_ask_note(text[])',
    'public.ct_ask__finish(date, text[], text, integer, integer, integer)',
    'public.admin_ct_ask_settings_set(jsonb)',
    'public.admin_ct_ask_stats()',
    'public.admin_ct_ask_tester_set(text, boolean)'
  ];
  v_fn oid;
  v_name TEXT;
  v_roles BOOLEAN;
  v_service BOOLEAN;
  v_claims TEXT;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
    INTO v_roles;
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') INTO v_service;

  FOREACH v_t IN ARRAY v_fns LOOP
    v_fn := to_regprocedure(v_t);
    v_name := split_part(substr(v_t, 8), '(', 1);
    IF v_fn IS NULL THEN
      v_wrong := v_wrong || format('%s is missing', v_t);
      CONTINUE;
    END IF;
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = v_name) <> 1 THEN
      v_wrong := v_wrong || format('%s is overloaded', v_name);
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
      WHERE p.oid = v_fn AND p.prosecdef AND p.prorettype = 'jsonb'::regtype
        AND p.provolatile = CASE WHEN v_name = 'ct_ask_status' THEN 's' ELSE 'v' END
        AND 'search_path=public' = ANY (coalesce(p.proconfig, ARRAY[]::text[]))
    ) THEN
      v_wrong := v_wrong || format('%s is not SECURITY DEFINER jsonb with its volatility and search_path', v_name);
    END IF;
    IF v_roles THEN
      IF has_function_privilege('anon', v_fn, 'EXECUTE') THEN
        v_wrong := v_wrong || format('anon can run %s', v_name);
      END IF;
      IF has_function_privilege('authenticated', v_fn, 'EXECUTE') IS DISTINCT FROM (v_name <> 'ct_ask__finish') THEN
        v_wrong := v_wrong || format('authenticated EXECUTE on %s is wrong', v_name);
      END IF;
    END IF;
  END LOOP;
  IF v_service AND to_regprocedure(v_fns[4]) IS NOT NULL
     AND NOT has_function_privilege('service_role', to_regprocedure(v_fns[4]), 'EXECUTE') THEN
    v_wrong := v_wrong || 'service_role cannot run ct_ask__finish: no message would be counted'::text;
  END IF;

  FOREACH v_t IN ARRAY ARRAY['ct_ask_usage', 'ct_ask_tally', 'ct_ask_state', 'ct_ask_testers'] LOOP
    IF to_regclass('public.' || v_t) IS NULL THEN
      v_wrong := v_wrong || format('table %s is missing', v_t);
      CONTINUE;
    END IF;
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.' || v_t)) THEN
      v_wrong := v_wrong || format('%s has row level security off', v_t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_t AND cmd <> 'SELECT') THEN
      v_wrong := v_wrong || format('%s has a write policy: writes go through the functions', v_t);
    END IF;
    IF (v_t = 'ct_ask_usage') <> EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_t AND cmd = 'SELECT') THEN
      v_wrong := v_wrong || format('%s has the wrong SELECT policy', v_t);
    END IF;
    IF v_roles THEN
      IF has_table_privilege('anon', 'public.' || v_t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') THEN
        v_wrong := v_wrong || format('anon can reach %s', v_t);
      END IF;
      IF has_table_privilege('authenticated', 'public.' || v_t, 'INSERT, UPDATE, DELETE, TRUNCATE') THEN
        v_wrong := v_wrong || format('a browser can write %s directly', v_t);
      END IF;
      IF has_table_privilege('authenticated', 'public.' || v_t, 'SELECT') IS DISTINCT FROM (v_t = 'ct_ask_usage') THEN
        v_wrong := v_wrong || format('authenticated SELECT on %s is wrong', v_t);
      END IF;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.app_settings WHERE key = 'custom_tests' AND value ? 'ask') THEN
    v_wrong := v_wrong || 'the custom_tests settings row has no "ask" part: the window would never show'::text;
  END IF;

  -- Run with a token whose account does not exist: refused as signed out
  -- (28000), before anything is written. The token is local to this paste
  -- and put back straight after.
  v_claims := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims',
            jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated',
                               'user_metadata', jsonb_build_object('user_type', 'student'))::text, true);
  BEGIN
    PERFORM public.ct_ask_begin();
    v_wrong := v_wrong || 'ct_ask_begin answered a token whose account does not exist'::text;
  EXCEPTION WHEN invalid_authorization_specification THEN
    NULL;
  END;
  BEGIN
    PERFORM public.ct_ask_status();
    v_wrong := v_wrong || 'ct_ask_status answered a token whose account does not exist'::text;
  EXCEPTION WHEN invalid_authorization_specification THEN
    NULL;
  END;
  BEGIN
    PERFORM public.ct_ask_note(ARRAY['phone:handoff']);
    v_wrong := v_wrong || 'ct_ask_note answered a token whose account does not exist'::text;
  EXCEPTION WHEN invalid_authorization_specification THEN
    NULL;
  END;
  PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  IF cardinality(v_wrong) > 0 THEN
    RAISE EXCEPTION 'custom tests, ask: %', array_to_string(v_wrong, '; ');
  END IF;

  RAISE NOTICE 'custom tests, ask: % functions, 4 tables, settings part in place', cardinality(v_fns);
END
$check$;

-- PostgREST caches the schema; without this the new functions answer
-- PGRST202 until the cache happens to refresh.
NOTIFY pgrst, 'reload schema';
