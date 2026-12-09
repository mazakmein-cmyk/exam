-- ============================================================
-- CUSTOM TESTS: A TEST THE STUDENT BUILDS FROM THE QUESTION BANK
--
-- WHAT THIS ADDS
-- The third exam type (docs/custom-tests-plan.md). A student picks an exam
-- group, categories inside it, and subjects, chapters or topics; the database
-- draws questions from every published paper, and the student sits a test
-- nobody else has seen, in exam mode (answers at the end) or practice mode
-- (the answer straight after each question). The result is right / wrong /
-- skipped with a topic-wise breakdown. No marks, no rank.
--
--   custom_tests          a saved test: the recipe that was asked for, and the
--                         question ids that were drawn, section by section
--   custom_test_attempts  one sitting: its clock, its answers, and the numbers
--                         frozen when it was graded
--   custom_test_quota     how many tests each student built per Indian day
--   app_settings row      'custom_tests': the admin's switch and limits. The
--                         row existing is how the app knows this file is in.
--
-- Every browser call is a custom_test_* function below (plus two admin_*
-- ones). A browser may read its own rows of the three tables and write none
-- of them. docs/custom-tests-contract.md states the rule behind each function;
-- src/lib/customTests/types.ts is every JSON shape they take and return.
--
-- THE BANK
-- One function, custom_test__bank, decides which questions a student may get,
-- and every list, count, draw, start, grade and review goes through it, so no
-- caller can forget a rule: a published paper, a published language, not
-- excluded, some content, a key, a kind that can be graded (single, multi,
-- numeric, text), and not the topic tagger's "Not a Real Question" bucket.
-- Availability is always judged now: a paper unpublished after a test was
-- built drops out of that test, its results keep their numbers.
--
-- THE ANSWER KEY
-- correct_answer leaves the database only through custom_test_check (practice
-- mode, the one question just answered), custom_test_start (practice mode, a
-- question already checked) and custom_test_result (a graded attempt).
-- answer_hint, the second key channel (20260832000000), is never read. No
-- function returns a parsed_questions row: a question goes out as a fixed
-- list of student-safe columns. No key is ever stored in these tables.
--
-- CLOCKS
-- The server's clock is the only clock. There is no scheduler: an attempt
-- whose time ran out is graded the next time its owner calls anything that
-- touches it, with 15 seconds' grace for a save already in flight.
--
-- WHAT IT TOUCHES
-- Nothing that exists. No trigger, policy, view, column, index or function is
-- added to or changed on exams, sections, parsed_questions, attempts,
-- responses, syllabus_nodes, exam_categories, exam_groups or profiles: they
-- are only read. The one row written outside its own tables is the settings
-- row, inserted once. A custom attempt never reaches attempts or responses,
-- so ranks, creator analytics and the admin counts cannot see it.
--
-- REQUIRES (apply first; the opening block stops the paste without them)
--   20260828000000_exam_analytics_summary.sql       grade_mock_answer
--   20260843000000_marks_scored_in_db.sql           mock_has_answer
--   20260918000000_app_settings_paper_year_max.sql  app_settings
--   20261129000000_question_topics.sql              syllabus_nodes, parsed_questions.topic_id
--   20261202000000_exam_groups.sql                  exam_groups, exam_group_key, the admin gate
--
-- HOW TO CHECK IT WORKED
-- The paste ends with a self-check that raises if a table, policy, function,
-- grant or the settings row is missing, and otherwise prints
--   custom tests: N functions, 3 tables, settings row in place
-- Then, in the SQL editor:
--   SELECT value FROM public.app_settings WHERE key = 'custom_tests';
--   SELECT jsonb_pretty(public.custom_test_bank());   -- role "guest" and the bank's groups
-- In the app, the library shows its "Custom" tab once the settings row exists.
--
-- Idempotent: safe to paste twice. Ends with a PostgREST schema reload.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'grade_mock_answer') THEN
    RAISE EXCEPTION 'apply 20260828000000_exam_analytics_summary.sql first: grade_mock_answer grades every answer';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'mock_has_answer') THEN
    RAISE EXCEPTION 'apply 20260843000000_marks_scored_in_db.sql first: mock_has_answer is the shared meaning of "answered"';
  END IF;
  IF to_regclass('public.app_settings') IS NULL THEN
    RAISE EXCEPTION 'apply 20260918000000_app_settings_paper_year_max.sql first: the switch and limits live in app_settings';
  END IF;
  IF to_regclass('public.syllabus_nodes') IS NULL OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'parsed_questions' AND column_name = 'topic_id'
  ) THEN
    RAISE EXCEPTION 'apply 20261129000000_question_topics.sql first: topics come from syllabus_nodes';
  END IF;
  IF to_regclass('public.exam_groups') IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'exam_groups_admin_gate'
  ) THEN
    RAISE EXCEPTION 'apply 20261202000000_exam_groups.sql first: a test lives inside one exam group';
  END IF;
END $$;


-- ============================================================
-- 1. Tables
--
-- RLS on, one SELECT policy each (the caller's own rows), and no write grant
-- for anon or authenticated: every write goes through the functions below,
-- which run as the owner. anon has no access at all.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.custom_tests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name           text NOT NULL,
  name_auto      boolean NOT NULL DEFAULT true,
  group_name     text,
  categories     text[] NOT NULL,
  category_keys  text[] NOT NULL,
  language       text NOT NULL,
  -- What was asked for (CtRecipe): scope, sections as asked, timing, mode,
  -- removed. Never the pins.
  recipe         jsonb NOT NULL,
  mode           text NOT NULL,
  timing         text NOT NULL,
  total_seconds  integer,
  -- The frozen draw: [{name, seconds, question_ids: [uuid, ...]}]
  sections       jsonb NOT NULL,
  question_count integer NOT NULL,
  share_code     text UNIQUE,
  shared_from    uuid REFERENCES public.custom_tests(id) ON DELETE SET NULL,
  shared_by      text,
  -- The attempt a "practise my mistakes" test came from. No foreign key: the
  -- copy outlives the attempt.
  from_attempt   uuid,
  client_token   uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_tests_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT custom_tests_mode_valid CHECK (mode IN ('exam', 'practice')),
  CONSTRAINT custom_tests_timing_valid CHECK (timing IN ('none', 'total', 'sections')),
  CONSTRAINT custom_tests_question_count_valid CHECK (question_count >= 0),
  CONSTRAINT custom_tests_client_token_key UNIQUE (user_id, client_token)
);

CREATE INDEX IF NOT EXISTS custom_tests_user_activity
  ON public.custom_tests (user_id, updated_at DESC);
-- Deleting a shared test nulls its copies' shared_from; without this every
-- delete would scan the table.
CREATE INDEX IF NOT EXISTS custom_tests_shared_from
  ON public.custom_tests (shared_from) WHERE shared_from IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.custom_test_attempts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id            uuid NOT NULL REFERENCES public.custom_tests(id) ON DELETE CASCADE,
  user_id            uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_no         integer NOT NULL,
  -- A snapshot of the test when this sitting began: changing the test later
  -- does not move a clock that is already running.
  mode               text NOT NULL,
  timing             text NOT NULL,
  total_seconds      integer,
  section_seconds    integer[],
  -- 0 on the first sitting (the drawn order), random after (a new order).
  seed               integer NOT NULL DEFAULT 0,
  started_at         timestamptz NOT NULL DEFAULT now(),
  deadline_at        timestamptz,
  section_index      integer NOT NULL DEFAULT 0,
  section_started_at timestamptz NOT NULL DEFAULT now(),
  -- After the clock closed a section: until when a save still in flight for
  -- that section is accepted. NULL when the student left it themselves.
  late_until         timestamptz,
  submitted_at       timestamptz,
  filed_by           text,
  -- {question_id: {a, t, m, v, k, x}}. The browser sends a, t, m, v; only the
  -- server writes k (the verdict) and x (checked and locked).
  answers            jsonb NOT NULL DEFAULT '{}'::jsonb,
  correct            integer,
  wrong              integer,
  skipped            integer,
  total              integer,
  unavailable        integer,
  time_spent_seconds integer,
  -- {sections: [...], topics: [...], gone: [ids]} with names frozen as text.
  breakdown          jsonb,
  CONSTRAINT custom_test_attempts_mode_valid CHECK (mode IN ('exam', 'practice')),
  CONSTRAINT custom_test_attempts_timing_valid CHECK (timing IN ('none', 'total', 'sections')),
  CONSTRAINT custom_test_attempts_filed_by_valid CHECK (filed_by IS NULL OR filed_by IN ('student', 'clock')),
  CONSTRAINT custom_test_attempts_number_key UNIQUE (test_id, attempt_no)
);

-- One open sitting per test.
CREATE UNIQUE INDEX IF NOT EXISTS custom_test_attempts_one_open
  ON public.custom_test_attempts (test_id, user_id) WHERE submitted_at IS NULL;
CREATE INDEX IF NOT EXISTS custom_test_attempts_test_started
  ON public.custom_test_attempts (test_id, started_at DESC);
-- The expired-attempt sweep in custom_test_list.
CREATE INDEX IF NOT EXISTS custom_test_attempts_user_open
  ON public.custom_test_attempts (user_id) WHERE submitted_at IS NULL;
-- The history filter ("questions I got wrong") and account deletion.
CREATE INDEX IF NOT EXISTS custom_test_attempts_user_started
  ON public.custom_test_attempts (user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.custom_test_quota (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day     date NOT NULL,
  created integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

ALTER TABLE public.custom_tests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Students read their own custom tests" ON public.custom_tests;
CREATE POLICY "Students read their own custom tests" ON public.custom_tests
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.custom_tests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.custom_tests TO authenticated;
GRANT ALL ON TABLE public.custom_tests TO service_role;

ALTER TABLE public.custom_test_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Students read their own custom test attempts" ON public.custom_test_attempts;
CREATE POLICY "Students read their own custom test attempts" ON public.custom_test_attempts
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.custom_test_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.custom_test_attempts TO authenticated;
GRANT ALL ON TABLE public.custom_test_attempts TO service_role;

ALTER TABLE public.custom_test_quota ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Students read their own custom test quota" ON public.custom_test_quota;
CREATE POLICY "Students read their own custom test quota" ON public.custom_test_quota
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.custom_test_quota FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.custom_test_quota TO authenticated;
GRANT ALL ON TABLE public.custom_test_quota TO service_role;


-- ============================================================
-- 2. The settings row
--
-- Inserted once and never overwritten: a re-paste must not undo the admin.
-- A key missing from the value means its default (custom_test__settings).
-- ============================================================
INSERT INTO public.app_settings (key, value)
VALUES ('custom_tests', '{"enabled": true, "sharing": true, "max_questions": 100, "max_minutes": 300, "max_tests_per_day": 20, "max_saved": 100}'::jsonb)
ON CONFLICT (key) DO NOTHING;


-- ============================================================
-- 3. Small helpers: settings, refusals, the gate, and strict input parsing
--
-- Everything a browser sends arrives as jsonb. These turn it into typed
-- values or NULL, and never raise: a bad value becomes a refusal or a dropped
-- entry, never an error message.
-- ============================================================

-- An integral JSON number in int range, else NULL.
CREATE OR REPLACE FUNCTION public.custom_test__int(p jsonb)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n numeric;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'number' THEN
    RETURN NULL;
  END IF;
  v_n := (p #>> '{}')::numeric;
  IF v_n <> trunc(v_n) OR v_n < -2000000000 OR v_n > 2000000000 THEN
    RETURN NULL;
  END IF;
  RETURN v_n::integer;
END;
$$;

CREATE OR REPLACE FUNCTION public.custom_test__int_in(p jsonb, p_lo integer, p_hi integer, p_default integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN public.custom_test__int(p) BETWEEN p_lo AND p_hi THEN public.custom_test__int(p) ELSE p_default END
$$;

-- A JSON boolean; absent or null reads as the default; any other type is NULL.
CREATE OR REPLACE FUNCTION public.custom_test__flag(p jsonb, p_default boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
           WHEN p IS NULL OR jsonb_typeof(p) = 'null' THEN p_default
           WHEN jsonb_typeof(p) = 'boolean' THEN (p #>> '{}')::boolean
         END
$$;

-- A canonical uuid, else NULL. Checked before the cast, so a bad string never
-- reaches the uuid parser.
CREATE OR REPLACE FUNCTION public.custom_test__uuid(p text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN p::uuid;
  END IF;
  RETURN NULL;
END;
$$;

-- A JSON list of uuids, deduplicated in the order given. Absent or null is
-- the empty list. NULL (a refusal) for a list that is not an array or is
-- longer than p_max, and, when strict, for any entry that is not a uuid.
-- Not strict, bad entries are dropped.
CREATE OR REPLACE FUNCTION public.custom_test__uuids(p_list jsonb, p_max integer, p_strict boolean)
RETURNS uuid[]
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_out uuid[];
  v_bad integer;
BEGIN
  IF p_list IS NULL OR jsonb_typeof(p_list) = 'null' THEN
    RETURN '{}'::uuid[];
  END IF;
  IF jsonb_typeof(p_list) <> 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_list) > p_max THEN
    RETURN NULL;
  END IF;
  SELECT count(*) INTO v_bad
  FROM jsonb_array_elements(p_list) AS e(v)
  WHERE public.custom_test__uuid(CASE WHEN jsonb_typeof(e.v) = 'string' THEN e.v #>> '{}' END) IS NULL;
  IF p_strict AND v_bad > 0 THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(array_agg(d.id ORDER BY d.o), '{}'::uuid[]) INTO v_out
  FROM (
    SELECT x.id, min(x.o) AS o
    FROM (
      SELECT public.custom_test__uuid(CASE WHEN jsonb_typeof(e.v) = 'string' THEN e.v #>> '{}' END) AS id, e.o
      FROM jsonb_array_elements(p_list) WITH ORDINALITY AS e(v, o)
    ) x
    WHERE x.id IS NOT NULL
    GROUP BY x.id
  ) d;
  RETURN v_out;
END;
$$;

-- A JSON list of words from a fixed vocabulary, deduplicated in order. Absent
-- or null is the empty list; anything else outside the vocabulary is NULL.
CREATE OR REPLACE FUNCTION public.custom_test__words(p_list jsonb, p_allowed text[])
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_list IS NULL OR jsonb_typeof(p_list) = 'null' THEN
    RETURN '{}'::text[];
  END IF;
  IF jsonb_typeof(p_list) <> 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_list) > 20 THEN
    RETURN NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_list) AS e(v)
    WHERE jsonb_typeof(e.v) <> 'string' OR NOT ((e.v #>> '{}') = ANY (p_allowed))
  ) THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT coalesce(array_agg(x.w ORDER BY x.o), '{}'::text[])
    FROM (
      SELECT e.v #>> '{}' AS w, min(e.o) AS o
      FROM jsonb_array_elements(p_list) WITH ORDINALITY AS e(v, o)
      GROUP BY 1
    ) x
  );
END;
$$;

-- A JSON list of whole numbers in [p_lo, p_hi], in order, at most p_max of
-- them. Absent or null is the empty list; anything else wrong is NULL.
CREATE OR REPLACE FUNCTION public.custom_test__ints(p_list jsonb, p_lo integer, p_hi integer, p_max integer)
RETURNS integer[]
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_list IS NULL OR jsonb_typeof(p_list) = 'null' THEN
    RETURN '{}'::integer[];
  END IF;
  IF jsonb_typeof(p_list) <> 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_list) > p_max THEN
    RETURN NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_list) AS e(v)
    WHERE public.custom_test__int(e.v) IS NULL OR public.custom_test__int(e.v) NOT BETWEEN p_lo AND p_hi
  ) THEN
    RETURN NULL;
  END IF;
  RETURN ARRAY(
    SELECT public.custom_test__int(e.v)
    FROM jsonb_array_elements(p_list) WITH ORDINALITY AS e(v, o)
    ORDER BY e.o
  );
END;
$$;

-- A display name: control characters out, whitespace collapsed, trimmed, cut
-- to p_max characters. NULL when nothing visible is left.
--
-- Invisible format characters go too: zero-width spaces, soft hyphens,
-- byte-order marks, and the bidi controls that would make a shared test's
-- name read backwards on a friend's screen. A name of nothing but those
-- (or of Hangul fillers and joiners) looks blank, so it is no name. The
-- zero-width joiners stay inside a name, because Devanagari spells with them.
-- Every class is written out by code point: [[:cntrl:]] and \s follow the
-- database's locale, and production's is not the test database's.
CREATE OR REPLACE FUNCTION public.custom_test__clean_name(p text, p_max integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN regexp_replace(c.v, '[\s\u200C\u200D\u115F\u1160\u3164\uFFA0\u2800]', '', 'g') <> '' THEN c.v END
  FROM (
    SELECT btrim(left(btrim(regexp_replace(
             regexp_replace(
               regexp_replace(left(coalesce(p, ''), 2000), '[[:cntrl:]\u0001-\u001F\u007F-\u009F\u2028\u2029]', ' ', 'g'),
               '[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]', '', 'g'),
             '[\s\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+', ' ', 'g')), p_max)) AS v
  ) c
$$;

-- The admin's settings with every gap filled by its default. A key that is
-- missing, of the wrong type or out of range (a hand edit in the table
-- editor) reads as its default, so no caller ever sees a hole.
CREATE OR REPLACE FUNCTION public.custom_test__settings()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'enabled', CASE WHEN jsonb_typeof(cfg.v -> 'enabled') = 'boolean' THEN (cfg.v ->> 'enabled')::boolean ELSE true END,
    'sharing', CASE WHEN jsonb_typeof(cfg.v -> 'sharing') = 'boolean' THEN (cfg.v ->> 'sharing')::boolean ELSE true END,
    'max_questions', public.custom_test__int_in(cfg.v -> 'max_questions', 5, 300, 100),
    'max_minutes', public.custom_test__int_in(cfg.v -> 'max_minutes', 5, 600, 300),
    'max_tests_per_day', public.custom_test__int_in(cfg.v -> 'max_tests_per_day', 1, 200, 20),
    'max_saved', public.custom_test__int_in(cfg.v -> 'max_saved', 5, 500, 100)
  )
  FROM (
    SELECT coalesce((SELECT s.value FROM public.app_settings s WHERE s.key = 'custom_tests'), '{}'::jsonb) AS v
  ) cfg
$$;

-- CtLimits: the four numbers, without the switches.
CREATE OR REPLACE FUNCTION public.custom_test__limits(p_set jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'max_questions', p_set -> 'max_questions',
    'max_minutes', p_set -> 'max_minutes',
    'max_tests_per_day', p_set -> 'max_tests_per_day',
    'max_saved', p_set -> 'max_saved')
$$;

-- An expected "no" (CtRefused). A value, never an exception.
CREATE OR REPLACE FUNCTION public.custom_test__no(p_reason text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object('ok', false, 'reason', p_reason)
$$;

-- The three checks every student function opens with, in this order: signed
-- in (else an error, 28000), a student account (creators cannot take tests,
-- as with mock exams), the feature switched on. NULL means go ahead.
--
-- Signed in means an account that still exists. A token outlives the account
-- it was issued for (until it expires), and every write would then fail on
-- the user_id foreign key and hand the constraint's name to the browser.
CREATE OR REPLACE FUNCTION public.custom_test__gate()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = auth.uid()) THEN
    RAISE EXCEPTION 'Sign in to use custom tests.' USING ERRCODE = '28000';
  END IF;
  IF coalesce(auth.jwt() -> 'user_metadata' ->> 'user_type', '') <> 'student' THEN
    RETURN public.custom_test__no('not_student');
  END IF;
  IF NOT (public.custom_test__settings() ->> 'enabled')::boolean THEN
    RETURN public.custom_test__no('not_enabled');
  END IF;
  RETURN NULL;
END;
$$;

-- The day the daily limit counts in: it turns over at Indian midnight.
CREATE OR REPLACE FUNCTION public.custom_test__day()
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date
$$;

-- CtToday: tests built today and how many are left.
CREATE OR REPLACE FUNCTION public.custom_test__today(p_user uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'created', coalesce(q.created, 0),
    'left', greatest((public.custom_test__settings() ->> 'max_tests_per_day')::integer - coalesce(q.created, 0), 0))
  FROM (SELECT 1) one
  LEFT JOIN public.custom_test_quota q ON q.user_id = p_user AND q.day = public.custom_test__day()
$$;

-- An answer value `a` as the mock simulator stores it: an option index
-- string, a list of them, a number or a string; null clears it. Anything
-- else, or anything over 2,000 characters, is refused.
CREATE OR REPLACE FUNCTION public.custom_test__answer_ok(p jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE jsonb_typeof(p)
           WHEN 'null' THEN true
           WHEN 'string' THEN length(p::text) <= 2000
           WHEN 'number' THEN length(p::text) <= 2000
           WHEN 'array' THEN length(p::text) <= 2000
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p) AS e(v) WHERE jsonb_typeof(e.v) NOT IN ('string', 'number'))
           ELSE false
         END
$$;

-- A typed answer with its ends trimmed of every kind of space. The mock
-- graders (mock_answer_norm) btrim plain spaces only, so a no-break space, a
-- tab or a line break pasted at either end would grade a right answer wrong.
-- Custom tests store and grade the trimmed text; option answers (index
-- strings, lists) have no spaces and pass through unchanged. Every class is
-- written out by code point, as in custom_test__clean_name.
CREATE OR REPLACE FUNCTION public.custom_test__trim_answer(p jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN jsonb_typeof(p) = 'string'
              THEN to_jsonb(regexp_replace(p #>> '{}',
                     '^[\s\u0009-\u000D\u0085\u00A0\u1680\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[\s\u0009-\u000D\u0085\u00A0\u1680\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
                     '', 'g'))
              ELSE p END
$$;

-- One answer entry from a browser, reduced to what a browser may send:
-- a, t, m, v. k, x, c and anything unknown are dropped; so is a bad field. An
-- entry whose answer is malformed is dropped whole (NULL). A typed answer is
-- stored with its ends trimmed (custom_test__trim_answer).
CREATE OR REPLACE FUNCTION public.custom_test__entry(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_out jsonb := '{}'::jsonb;
  v_t numeric;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  IF p ? 'a' THEN
    IF NOT public.custom_test__answer_ok(p -> 'a') THEN
      RETURN NULL;
    END IF;
    v_out := v_out || jsonb_build_object('a', public.custom_test__trim_answer(p -> 'a'));
  END IF;
  IF jsonb_typeof(p -> 't') = 'number' THEN
    v_t := (p ->> 't')::numeric;
    IF v_t >= 0 THEN
      v_out := v_out || jsonb_build_object('t', least(floor(v_t), 86400)::integer);
    END IF;
  END IF;
  IF jsonb_typeof(p -> 'm') = 'boolean' THEN
    v_out := v_out || jsonb_build_object('m', p -> 'm');
  END IF;
  IF jsonb_typeof(p -> 'v') = 'boolean' THEN
    v_out := v_out || jsonb_build_object('v', p -> 'v');
  END IF;
  IF v_out = '{}'::jsonb THEN
    RETURN NULL;
  END IF;
  RETURN v_out;
END;
$$;

-- A patch {question_id: entry} merged into the stored answers. Dropped
-- silently: ids outside p_allowed (not in the test, or in a locked section),
-- entries already checked (x), malformed entries, and everything past the
-- first 300. Keys are stored in canonical uuid form.
CREATE OR REPLACE FUNCTION public.custom_test__merge(p_answers jsonb, p_patch jsonb, p_allowed uuid[])
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(p_answers, '{}'::jsonb) || coalesce((
    SELECT jsonb_object_agg(x.qid::text, coalesce(p_answers -> x.qid::text, '{}'::jsonb) || x.clean)
    FROM (
      SELECT public.custom_test__uuid(e.key) AS qid, public.custom_test__entry(e.value) AS clean
      FROM (
        SELECT j.key, j.value
        FROM jsonb_each(CASE WHEN jsonb_typeof(p_patch) = 'object' THEN p_patch ELSE '{}'::jsonb END) AS j
        LIMIT 300
      ) e
    ) x
    WHERE x.qid IS NOT NULL
      AND x.qid = ANY (coalesce(p_allowed, '{}'::uuid[]))
      AND x.clean IS NOT NULL
      AND coalesce(p_answers -> x.qid::text ->> 'x', 'false') <> 'true'
  ), '{}'::jsonb)
$$;

-- Every question id of a test, section by section.
CREATE OR REPLACE FUNCTION public.custom_test__question_ids(p_sections jsonb)
RETURNS uuid[]
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(array_agg(x.qid::uuid ORDER BY s.o, x.o), '{}'::uuid[])
  FROM jsonb_array_elements(p_sections) WITH ORDINALITY AS s(sec, o)
  CROSS JOIN LATERAL jsonb_array_elements_text(s.sec -> 'question_ids') WITH ORDINALITY AS x(qid, o)
$$;

-- One section's question ids (p_index from 0), in stored order.
CREATE OR REPLACE FUNCTION public.custom_test__section_ids(p_sections jsonb, p_index integer)
RETURNS uuid[]
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_sections -> p_index -> 'question_ids') AS x)
$$;

-- A sitting's order inside a section: as drawn for seed 0, else a shuffle
-- that is the same every time this sitting is loaded.
CREATE OR REPLACE FUNCTION public.custom_test__order(p_ids uuid[], p_seed integer)
RETURNS uuid[]
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
           WHEN coalesce(p_seed, 0) = 0 THEN coalesce(p_ids, '{}'::uuid[])
           ELSE ARRAY(SELECT x FROM unnest(p_ids) AS x ORDER BY md5(p_seed::text || x::text), x)
         END
$$;

-- CtClock of a sitting.
CREATE OR REPLACE FUNCTION public.custom_test__clock(p_attempt public.custom_test_attempts)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'server_now', now(),
    'deadline_at', p_attempt.deadline_at,
    'section_index', p_attempt.section_index,
    'section_deadline_at', CASE
      WHEN p_attempt.timing = 'sections' AND p_attempt.section_index < coalesce(cardinality(p_attempt.section_seconds), 0)
        THEN p_attempt.section_started_at + make_interval(secs => p_attempt.section_seconds[p_attempt.section_index + 1])
    END)
$$;

-- CtAttemptState: the clock plus what the sitting is.
CREATE OR REPLACE FUNCTION public.custom_test__state(p_attempt public.custom_test_attempts)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.custom_test__clock(p_attempt) || jsonb_build_object(
    'id', p_attempt.id,
    'test_id', p_attempt.test_id,
    'attempt_no', p_attempt.attempt_no,
    'mode', p_attempt.mode,
    'timing', p_attempt.timing,
    'total_seconds', p_attempt.total_seconds,
    'section_seconds', to_jsonb(p_attempt.section_seconds),
    'started_at', p_attempt.started_at,
    'submitted_at', p_attempt.submitted_at)
$$;

-- CtResultSummary of a graded sitting.
CREATE OR REPLACE FUNCTION public.custom_test__outcome(p_attempt public.custom_test_attempts)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'correct', coalesce(p_attempt.correct, 0),
    'wrong', coalesce(p_attempt.wrong, 0),
    'skipped', coalesce(p_attempt.skipped, 0),
    'total', coalesce(p_attempt.total, 0),
    'unavailable', coalesce(p_attempt.unavailable, 0),
    'time_spent_seconds', coalesce(p_attempt.time_spent_seconds, 0))
$$;

-- The refusal for a sitting that is already graded: the clock filed it
-- (time_up), or the student did (submitted).
CREATE OR REPLACE FUNCTION public.custom_test__closed(p_attempt public.custom_test_attempts)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.custom_test__no(CASE WHEN p_attempt.filed_by = 'clock' THEN 'time_up' ELSE 'submitted' END)
         || jsonb_build_object('attempt_id', p_attempt.id)
$$;


-- ============================================================
-- 4. The bank
-- ============================================================

-- THE BANK PREDICATE, in one place. A question is in the bank when its paper
-- is published, its section's language is one the paper publishes (and, when
-- asked, p_language), it is not excluded, it has text or an image, it has a
-- key, it can be graded as single / multi / numeric / text, and it is not in
-- the tagger's "Not a Real Question" bucket.
--
-- Its topic path counts only where it is approved, walking down from the
-- subject: no approved subject means untagged; an approved subject over a
-- pending chapter puts it under the subject only, and so on.
--
-- Dynamic SQL, so it is planned afresh with the real arguments each call: a
-- list of ids becomes a primary-key lookup, and a scope walks published exams
-- -> sections (exam_id, language) -> questions (section_id). A cached generic
-- plan would have to serve both with one shape. The text is a constant; the
-- arguments only ever travel as parameters.
--
-- A list of ids also names the sections they sit in. Without that, a list
-- of a few hundred (a 300-question test, the saved list's `missing`) made
-- the planner walk every published section and test each question against
-- the list: the whole bank read to find a test's questions.
CREATE OR REPLACE FUNCTION public.custom_test__bank(p_language text, p_categories text[], p_ids uuid[])
RETURNS TABLE (
  id uuid,
  exam_id uuid,
  exam_name text,
  category text,
  paper_type text,
  paper_year integer,
  section_id uuid,
  section_order integer,
  language text,
  q_no integer,
  q_position integer,
  family text,
  subject_id uuid,
  chapter_id uuid,
  node_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY EXECUTE $q$
    SELECT q.id,
           e.id,
           e.name,
           cat.key,
           coalesce(e.paper_type, 'mock'),
           e.paper_year,
           s.id,
           s.sort_order,
           s.language,
           q.q_no,
           coalesce(q.final_order, q.q_no),
           kind.family,
           CASE WHEN sj.review_status = 'approved' THEN sj.id END,
           CASE WHEN sj.review_status = 'approved' AND ch.review_status = 'approved' THEN ch.id END,
           CASE WHEN sj.review_status = 'approved' AND ch.review_status = 'approved'
                     AND tp.review_status = 'approved' THEN tp.id END
    FROM public.exams e
    CROSS JOIN LATERAL (
      SELECT coalesce(nullif(public.exam_group_key(e.exam_category), ''), 'others') AS key
    ) cat
    JOIN public.sections s ON s.exam_id = e.id
    JOIN public.parsed_questions q ON q.section_id = s.id
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN (CASE WHEN jsonb_typeof(q.options) = 'array' THEN jsonb_array_length(q.options) ELSE 0 END) >= 2
                 THEN CASE WHEN lower(btrim(coalesce(q.answer_type, ''))) IN ('multi', 'multiple')
                           THEN 'multi' ELSE 'single' END
               WHEN lower(btrim(coalesce(q.answer_type, ''))) = 'numeric' THEN 'numeric'
               WHEN lower(btrim(coalesce(q.answer_type, ''))) IN ('text', 'short_answer') THEN 'text'
             END AS family
    ) kind
    LEFT JOIN public.syllabus_nodes tp ON tp.id = q.topic_id AND tp.level = 4
    LEFT JOIN public.syllabus_nodes ch ON ch.id = tp.parent_id
    LEFT JOIN public.syllabus_nodes sj ON sj.id = ch.parent_id
    WHERE e.is_published = true
      AND s.language = ANY (coalesce(nullif(e.published_languages, '{}'::text[]), ARRAY['en']::text[]))
      AND ($1 IS NULL OR s.language = $1)
      AND ($2 IS NULL OR cat.key = ANY ($2))
      AND ($3 IS NULL OR q.id = ANY ($3))
      AND ($3 IS NULL OR s.id = ANY (ARRAY(SELECT q3.section_id FROM public.parsed_questions q3 WHERE q3.id = ANY ($3))))
      AND q.is_excluded = false
      AND (btrim(coalesce(q.text, '')) <> ''
           OR btrim(coalesce(q.image_url, '')) <> ''
           OR coalesce(cardinality(q.image_urls), 0) > 0)
      AND public.mock_has_answer(q.correct_answer)
      AND kind.family IS NOT NULL
      AND NOT coalesce(tp.norm_key = public.syllabus_norm_key('Not a Real Question')
                       AND ch.norm_key = public.syllabus_norm_key('Unclassified'), false)
  $q$ USING p_language, p_categories, p_ids;
END;
$$;

-- Category keys -> display name and exam group. The name is the
-- exam_categories spelling with that key, else the commonest spelling among
-- published papers. The group is that category's group, else the system
-- group (Others); with no system group at all, a stand-in with a NULL id.
CREATE OR REPLACE FUNCTION public.custom_test__categories(p_keys text[])
RETURNS TABLE (key text, name text, group_id uuid, group_name text, group_slug text, group_order integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH wanted AS (
    SELECT DISTINCT k AS key FROM unnest(p_keys) AS k WHERE k IS NOT NULL
  ),
  listed AS (
    SELECT DISTINCT ON (x.key) x.key, c.name, c.group_id
    FROM public.exam_categories c
    CROSS JOIN LATERAL (SELECT coalesce(nullif(public.exam_group_key(c.name), ''), 'others') AS key) x
    WHERE x.key IN (SELECT w.key FROM wanted w)
    ORDER BY x.key, c.created_at, c.id
  ),
  spelt AS (
    SELECT DISTINCT ON (x.key) x.key, e.exam_category AS name
    FROM public.exams e
    CROSS JOIN LATERAL (SELECT coalesce(nullif(public.exam_group_key(e.exam_category), ''), 'others') AS key) x
    WHERE e.is_published = true
      AND btrim(coalesce(e.exam_category, '')) <> ''
      AND x.key IN (SELECT w.key FROM wanted w)
    GROUP BY x.key, e.exam_category
    ORDER BY x.key, count(*) DESC, e.exam_category
  ),
  sys_group AS (
    SELECT g.id, g.name, g.slug, g.sort_order
    FROM public.exam_groups g
    WHERE g.is_system
    ORDER BY g.created_at, g.id
    LIMIT 1
  )
  SELECT w.key,
         coalesce(l.name, sp.name, CASE WHEN w.key = 'others' THEN 'Others' ELSE w.key END),
         CASE WHEN g.id IS NOT NULL THEN g.id ELSE o.id END,
         CASE WHEN g.id IS NOT NULL THEN g.name ELSE coalesce(o.name, 'Others') END,
         CASE WHEN g.id IS NOT NULL THEN g.slug ELSE coalesce(o.slug, 'others') END,
         CASE WHEN g.id IS NOT NULL THEN g.sort_order ELSE coalesce(o.sort_order, 100000) END
  FROM wanted w
  LEFT JOIN listed l ON l.key = w.key
  LEFT JOIN spelt sp ON sp.key = w.key
  LEFT JOIN public.exam_groups g ON g.id = l.group_id
  LEFT JOIN sys_group o ON true
$$;

-- What a student has answered before: one row per question, `wrong` when the
-- latest verdict was false. From the responses of their submitted mock
-- attempts that hold an answer, and from their custom attempts' verdicts.
-- Read only; custom attempts are never written into attempts or responses.
CREATE OR REPLACE FUNCTION public.custom_test__history(p_user uuid)
RETURNS TABLE (question_id uuid, wrong boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT ON (h.qid) h.qid, h.verdict IS FALSE
  FROM (
    SELECT r.question_id AS qid, r.is_correct AS verdict, a.submitted_at AS at
    FROM public.attempts a
    JOIN public.responses r ON r.attempt_id = a.id
    WHERE a.user_id = p_user
      AND a.submitted_at IS NOT NULL
      AND public.mock_has_answer(r.selected_answer)
    UNION ALL
    SELECT public.custom_test__uuid(e.key), (e.value ->> 'k')::boolean, coalesce(c.submitted_at, c.started_at)
    FROM public.custom_test_attempts c
    CROSS JOIN LATERAL jsonb_each(c.answers) AS e
    WHERE c.user_id = p_user
      AND jsonb_typeof(e.value -> 'k') = 'boolean'
  ) h
  WHERE h.qid IS NOT NULL
  ORDER BY h.qid, h.at DESC
$$;

-- A scope (already validated by custom_test__scope) applied to the bank: one
-- row per question of its categories and language, with a flag per filter so
-- that a caller can apply all of them, or all but one (the tree's facet
-- counts ignore their own filter). The ticked nodes are a flag too.
--
-- The student's history is read only when it is used: the scope filters on
-- it, or the caller asks for `seen` and `wrong` with the key with_seen (the
-- tree, for its history counts; custom_test__scope never passes that key on
-- from a browser). Otherwise `seen` and `wrong` are false, and every build
-- and question page is spared reading every past answer.
CREATE OR REPLACE FUNCTION public.custom_test__match(p_user uuid, p_scope jsonb)
RETURNS TABLE (
  id uuid,
  exam_id uuid,
  exam_name text,
  paper_type text,
  paper_year integer,
  family text,
  category text,
  section_id uuid,
  section_order integer,
  q_position integer,
  subject_id uuid,
  chapter_id uuid,
  node_id uuid,
  f_type boolean,
  f_year boolean,
  f_paper boolean,
  f_family boolean,
  f_history boolean,
  f_nodes boolean,
  seen boolean,
  wrong boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH b AS (
    SELECT *
    FROM public.custom_test__bank(
      p_scope ->> 'language',
      ARRAY(SELECT jsonb_array_elements_text(p_scope -> 'categories')),
      NULL)
  ),
  h AS (
    SELECT * FROM public.custom_test__history(p_user)
    WHERE coalesce(p_scope ->> 'history', 'any') <> 'any'
       OR p_scope -> 'with_seen' = 'true'::jsonb
  )
  SELECT b.id, b.exam_id, b.exam_name, b.paper_type, b.paper_year, b.family, b.category,
         b.section_id, b.section_order, b.q_position, b.subject_id, b.chapter_id, b.node_id,
         jsonb_typeof(p_scope -> 'paper_types') IS DISTINCT FROM 'array'
           OR b.paper_type IN (SELECT jsonb_array_elements_text(p_scope -> 'paper_types')),
         jsonb_typeof(p_scope -> 'years') IS DISTINCT FROM 'array'
           OR coalesce(b.paper_year IN (SELECT y::integer FROM jsonb_array_elements_text(p_scope -> 'years') AS y), false),
         jsonb_typeof(p_scope -> 'papers') IS DISTINCT FROM 'array'
           OR b.exam_id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_scope -> 'papers') AS x),
         jsonb_typeof(p_scope -> 'answer_types') IS DISTINCT FROM 'array'
           OR b.family IN (SELECT jsonb_array_elements_text(p_scope -> 'answer_types')),
         coalesce(p_scope ->> 'history', 'any') = 'any'
           OR (p_scope ->> 'history' = 'unseen' AND h.question_id IS NULL)
           OR (p_scope ->> 'history' = 'wrong' AND coalesce(h.wrong, false)),
         jsonb_typeof(p_scope -> 'nodes') IS DISTINCT FROM 'array'
           OR coalesce(b.subject_id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_scope -> 'nodes') AS x), false)
           OR coalesce(b.chapter_id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_scope -> 'nodes') AS x), false)
           OR coalesce(b.node_id IN (SELECT x::uuid FROM jsonb_array_elements_text(p_scope -> 'nodes') AS x), false),
         h.question_id IS NOT NULL,
         coalesce(h.wrong, false)
  FROM b
  LEFT JOIN h ON h.question_id = b.id
$$;

-- CtQuestion for each id that is in the bank for p_language, and nothing
-- for one that is not. Named columns only: never correct_answer, never
-- answer_hint, never a whole row.
--
-- The ids are named to parsed_questions as well as to the bank (here and in
-- custom_test__keys): the planner cannot see how few rows the bank function
-- returns, guesses a thousand, and would otherwise read the whole questions
-- table to join one id, on every practice check, start, page and result.
CREATE OR REPLACE FUNCTION public.custom_test__cards(p_language text, p_ids uuid[])
RETURNS TABLE (id uuid, card jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id,
         jsonb_build_object(
           'id', b.id,
           'text', q.text,
           'options', q.options,
           'answer_type', q.answer_type,
           'family', b.family,
           'image_url', q.image_url,
           'image_urls', to_jsonb(q.image_urls),
           'option_image_urls', q.option_image_urls,
           'node_id', b.node_id,
           'topic', CASE WHEN b.subject_id IS NULL THEN NULL
                         ELSE jsonb_build_object('subject', sj.name, 'chapter', ch.name, 'topic', tp.name) END,
           'source', jsonb_build_object(
             'exam_id', b.exam_id,
             'name', b.exam_name,
             'type', b.paper_type,
             'year', b.paper_year,
             'number', b.q_no))
  FROM public.custom_test__bank(p_language, NULL, coalesce(p_ids, '{}'::uuid[])) b
  JOIN public.parsed_questions q ON q.id = b.id
  LEFT JOIN public.syllabus_nodes sj ON sj.id = b.subject_id
  LEFT JOIN public.syllabus_nodes ch ON ch.id = b.chapter_id
  LEFT JOIN public.syllabus_nodes tp ON tp.id = b.node_id
  WHERE q.id = ANY (coalesce(p_ids, '{}'::uuid[]))
$$;

-- The answer key of each id that is in the bank for p_language. Internal:
-- only the grader, the practice check, a checked answer in practice mode and
-- the review of a graded attempt call it.
CREATE OR REPLACE FUNCTION public.custom_test__keys(p_language text, p_ids uuid[])
RETURNS TABLE (id uuid, answer_key jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id, q.correct_answer
  FROM public.custom_test__bank(p_language, NULL, coalesce(p_ids, '{}'::uuid[])) b
  JOIN public.parsed_questions q ON q.id = b.id
  WHERE q.id = ANY (coalesce(p_ids, '{}'::uuid[]))
$$;

-- "The same question" for the draw: the same text, options and images with
-- whitespace and case ignored. A question with no text only matches itself,
-- so two figure questions that share a caption never block each other.
CREATE OR REPLACE FUNCTION public.custom_test__fingerprints(p_ids uuid[])
RETURNS TABLE (id uuid, fp text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT q.id,
         CASE
           WHEN btrim(coalesce(q.text, '')) = '' THEN q.id::text
           ELSE md5(lower(regexp_replace(q.text, '\s+', '', 'g'))
                    || '|' || lower(regexp_replace(coalesce(q.options::text, ''), '\s+', '', 'g'))
                    || '|' || coalesce(q.image_url, '')
                    || '|' || coalesce(array_to_string(q.image_urls, '|'), ''))
         END
  FROM unnest(coalesce(p_ids, '{}'::uuid[])) AS x(id)
  JOIN public.parsed_questions q ON q.id = x.id
$$;

-- CtScope from a browser, checked and normalised, or NULL (bad_request).
-- 1..12 category keys in one exam group, a language code, and filters whose
-- empty list means "no filter". Unknown node or paper ids are kept: they
-- simply match nothing.
CREATE OR REPLACE FUNCTION public.custom_test__scope(p_scope jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bad boolean;
  v_cats text[];
  v_groups integer;
  v_lang text;
  v_nodes uuid[];
  v_papers uuid[];
  v_types text[];
  v_years integer[];
  v_families text[];
  v_history text;
BEGIN
  IF jsonb_typeof(p_scope) IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_scope -> 'categories') IS DISTINCT FROM 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_scope -> 'categories') NOT BETWEEN 1 AND 12 THEN
    RETURN NULL;
  END IF;
  SELECT bool_or(jsonb_typeof(e.v) <> 'string'
                 OR length(e.v #>> '{}') > 120
                 OR coalesce(public.exam_group_key(e.v #>> '{}'), '') = '')
    INTO v_bad
  FROM jsonb_array_elements(p_scope -> 'categories') AS e(v);
  IF v_bad THEN
    RETURN NULL;
  END IF;
  SELECT array_agg(x.key ORDER BY x.o) INTO v_cats
  FROM (
    SELECT public.exam_group_key(e.v #>> '{}') AS key, min(e.o) AS o
    FROM jsonb_array_elements(p_scope -> 'categories') WITH ORDINALITY AS e(v, o)
    GROUP BY 1
  ) x;
  -- One exam group per test.
  SELECT count(DISTINCT coalesce(c.group_id::text, '')) INTO v_groups
  FROM public.custom_test__categories(v_cats) c;
  IF v_groups <> 1 THEN
    RETURN NULL;
  END IF;

  v_lang := CASE WHEN jsonb_typeof(p_scope -> 'language') = 'string' THEN btrim(p_scope ->> 'language') END;
  IF v_lang IS NULL OR v_lang !~ '^[A-Za-z][A-Za-z0-9_-]{0,15}$' THEN
    RETURN NULL;
  END IF;

  v_nodes := public.custom_test__uuids(p_scope -> 'nodes', 1000, true);
  v_papers := public.custom_test__uuids(p_scope -> 'papers', 200, true);
  v_types := public.custom_test__words(p_scope -> 'paper_types', ARRAY['mock', 'pyq']);
  v_years := public.custom_test__ints(p_scope -> 'years', 1900, 2100, 200);
  v_families := public.custom_test__words(p_scope -> 'answer_types', ARRAY['single', 'multi', 'numeric', 'text']);
  IF v_nodes IS NULL OR v_papers IS NULL OR v_types IS NULL OR v_years IS NULL OR v_families IS NULL THEN
    RETURN NULL;
  END IF;

  v_history := CASE
    WHEN p_scope -> 'history' IS NULL OR jsonb_typeof(p_scope -> 'history') = 'null' THEN 'any'
    WHEN jsonb_typeof(p_scope -> 'history') = 'string' THEN p_scope ->> 'history'
  END;
  IF v_history IS NULL OR v_history NOT IN ('any', 'unseen', 'wrong') THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'categories', to_jsonb(v_cats),
    'language', v_lang,
    'nodes', CASE WHEN cardinality(v_nodes) > 0 THEN to_jsonb(v_nodes) END,
    'paper_types', CASE WHEN cardinality(v_types) > 0 THEN to_jsonb(v_types) END,
    'years', CASE WHEN cardinality(v_years) > 0 THEN to_jsonb(v_years) END,
    'papers', CASE WHEN cardinality(v_papers) > 0 THEN to_jsonb(v_papers) END,
    'answer_types', CASE WHEN cardinality(v_families) > 0 THEN to_jsonb(v_families) END,
    'history', v_history);
END;
$$;


-- ============================================================
-- 5. Reading the bank
-- ============================================================

-- CtBank: the groups and categories that have at least one question, in the
-- admin's group order, with each category's size per language and the real
-- exam's pace. Anon may call it (the guest hub shows the counts); so may a
-- creator. Neither can build.
CREATE OR REPLACE FUNCTION public.custom_test_bank()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_set jsonb := public.custom_test__settings();
  v_role text;
  v_groups jsonb := '[]'::jsonb;
BEGIN
  v_role := CASE
    WHEN v_uid IS NULL THEN 'guest'
    WHEN coalesce(auth.jwt() -> 'user_metadata' ->> 'user_type', '') = 'student' THEN 'student'
    ELSE 'creator'
  END;

  IF (v_set ->> 'enabled')::boolean THEN
    WITH b AS MATERIALIZED (
      SELECT bk.category, bk.language, bk.exam_id FROM public.custom_test__bank(NULL, NULL, NULL) bk
    ),
    per_lang AS (
      SELECT b.category, b.language, count(*) AS questions, count(DISTINCT b.exam_id) AS papers
      FROM b GROUP BY b.category, b.language
    ),
    top_lang AS (
      SELECT DISTINCT ON (pl.category) pl.category, pl.language, pl.questions, pl.papers
      FROM per_lang pl
      ORDER BY pl.category, pl.questions DESC, pl.language
    ),
    -- The pace: the median over a category's papers (in its largest
    -- language) of the paper's time divided by its bank questions. The
    -- paper's time is its whole-paper clock when section switching uses one,
    -- else the sum of its sections' clocks.
    per_paper AS (
      SELECT b.category, b.exam_id, ld.language, count(*) AS n
      FROM b JOIN top_lang ld ON ld.category = b.category AND ld.language = b.language
      GROUP BY b.category, b.exam_id, ld.language
    ),
    pace AS (
      SELECT pp.category,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY tm.secs::float8 / pp.n))::integer AS spq
      FROM per_paper pp
      JOIN public.exams e ON e.id = pp.exam_id
      CROSS JOIN LATERAL (
        SELECT CASE
                 WHEN coalesce(e.allow_section_switching, true) AND coalesce(e.total_time_minutes, 0) > 0
                   THEN e.total_time_minutes * 60
                 ELSE (SELECT sum(s.time_minutes) * 60 FROM public.sections s
                       WHERE s.exam_id = e.id AND s.language = pp.language)
               END AS secs
      ) tm
      WHERE tm.secs > 0
      GROUP BY pp.category
    ),
    cats AS (
      SELECT * FROM public.custom_test__categories(ARRAY(SELECT DISTINCT pl.category FROM per_lang pl))
    ),
    grouped AS (
      SELECT c.group_id, c.group_name, c.group_slug, c.group_order,
             jsonb_agg(jsonb_build_object(
               'key', c.key,
               'name', c.name,
               'questions', ld.questions,
               'papers', ld.papers,
               'languages', (
                 SELECT jsonb_agg(jsonb_build_object('code', pl.language, 'questions', pl.questions, 'papers', pl.papers)
                                  ORDER BY pl.questions DESC, pl.language)
                 FROM per_lang pl WHERE pl.category = c.key),
               'seconds_per_question', pc.spq
             ) ORDER BY ld.questions DESC, c.name) AS categories
      FROM cats c
      JOIN top_lang ld ON ld.category = c.key
      LEFT JOIN pace pc ON pc.category = c.key
      GROUP BY c.group_id, c.group_name, c.group_slug, c.group_order
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', g.group_id,
             'name', g.group_name,
             'slug', g.group_slug,
             'sort_order', g.group_order,
             'categories', g.categories
           ) ORDER BY g.group_order, g.group_name), '[]'::jsonb)
      INTO v_groups
    FROM grouped g;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'enabled', (v_set ->> 'enabled')::boolean,
    'sharing', (v_set ->> 'sharing')::boolean,
    'role', v_role,
    'limits', public.custom_test__limits(v_set),
    'today', CASE WHEN v_role = 'student' THEN public.custom_test__today(v_uid) END,
    'groups', v_groups);
END;
$$;

-- CtTree: the topic tree and the filter counts for a scope. `total` and the
-- node counts apply every filter and ignore the ticked nodes; each facet's
-- counts ignore its own filter too, so no option ever reads zero for the
-- wrong reason. Called when the categories, language or filters change,
-- never per tick.
CREATE OR REPLACE FUNCTION public.custom_test_tree(p_scope jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_scope jsonb;
  v_out jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_scope := public.custom_test__scope(p_scope);
  IF v_scope IS NULL THEN
    RETURN public.custom_test__no('bad_request');
  END IF;

  WITH m AS MATERIALIZED (
    SELECT * FROM public.custom_test__match(auth.uid(), v_scope || jsonb_build_object('with_seen', true))
  ),
  base AS (
    SELECT * FROM m WHERE m.f_type AND m.f_year AND m.f_paper AND m.f_family AND m.f_history
  ),
  hits AS (
    SELECT x.node AS node, min(base.category) AS category, count(*) AS n
    FROM base
    CROSS JOIN LATERAL (VALUES (base.subject_id), (base.chapter_id), (base.node_id)) AS x(node)
    WHERE x.node IS NOT NULL
    GROUP BY x.node
  )
  SELECT jsonb_build_object(
    'ok', true,
    'total', (SELECT count(*) FROM base),
    'untagged', (SELECT count(*) FROM base WHERE base.subject_id IS NULL),
    'nodes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', sn.id,
               'parent', CASE WHEN sn.level = 2 THEN NULL ELSE sn.parent_id END,
               'level', sn.level,
               'name', sn.name,
               'key', sn.norm_key,
               'category', hits.category,
               'n', hits.n
             ) ORDER BY sn.level, sn.name, sn.id)
      FROM hits JOIN public.syllabus_nodes sn ON sn.id = hits.node), '[]'::jsonb),
    'facets', jsonb_build_object(
      'paper_types', coalesce((
        SELECT jsonb_agg(jsonb_build_object('v', f.v, 'n', f.n) ORDER BY f.v)
        FROM (SELECT m.paper_type AS v, count(*) AS n FROM m
              WHERE m.f_year AND m.f_paper AND m.f_family AND m.f_history
              GROUP BY m.paper_type) f), '[]'::jsonb),
      'years', coalesce((
        SELECT jsonb_agg(jsonb_build_object('v', f.v, 'n', f.n) ORDER BY f.v DESC NULLS LAST)
        FROM (SELECT m.paper_year AS v, count(*) AS n FROM m
              WHERE m.f_type AND m.f_paper AND m.f_family AND m.f_history
              GROUP BY m.paper_year) f), '[]'::jsonb),
      'answer_types', coalesce((
        SELECT jsonb_agg(jsonb_build_object('v', f.v, 'n', f.n)
                         ORDER BY array_position(ARRAY['single', 'multi', 'numeric', 'text'], f.v))
        FROM (SELECT m.family AS v, count(*) AS n FROM m
              WHERE m.f_type AND m.f_year AND m.f_paper AND m.f_history
              GROUP BY m.family) f), '[]'::jsonb),
      'papers', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'year', f.year, 'type', f.type, 'n', f.n)
                         ORDER BY f.n DESC, f.name, f.id)
        FROM (SELECT m.exam_id AS id, m.exam_name AS name, m.paper_year AS year, m.paper_type AS type, count(*) AS n
              FROM m
              WHERE m.f_type AND m.f_year AND m.f_family AND m.f_history
              GROUP BY m.exam_id, m.exam_name, m.paper_year, m.paper_type
              ORDER BY count(*) DESC, m.exam_name, m.exam_id
              LIMIT 200) f), '[]'::jsonb),
      'history', jsonb_build_object(
        'unseen', (SELECT count(*) FROM m WHERE m.f_type AND m.f_year AND m.f_paper AND m.f_family AND NOT m.seen),
        'wrong', (SELECT count(*) FROM m WHERE m.f_type AND m.f_year AND m.f_paper AND m.f_family AND m.wrong)))
  ) INTO v_out;
  RETURN v_out;
END;
$$;

-- CtQuestionPage. Without p_ids: the scope's questions (ticked nodes applied)
-- in an order that never changes between calls, a page at a time, no deeper
-- than row 2,000. With p_ids (at most 100): exactly those that are in the
-- bank for the scope's language, in the order given, whatever the rest of
-- the scope says; the others come back in `gone`.
CREATE OR REPLACE FUNCTION public.custom_test_questions(
  p_scope jsonb,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 20,
  p_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_scope jsonb;
  v_lang text;
  v_ids uuid[];
  v_size integer;
  v_page integer;
  v_offset integer;
  v_total integer;
  v_questions jsonb;
  v_gone jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;

  IF p_ids IS NOT NULL THEN
    v_lang := CASE WHEN jsonb_typeof(p_scope -> 'language') = 'string' THEN btrim(p_scope ->> 'language') END;
    IF v_lang IS NULL OR v_lang !~ '^[A-Za-z][A-Za-z0-9_-]{0,15}$' OR coalesce(cardinality(p_ids), 0) > 100 THEN
      RETURN public.custom_test__no('bad_request');
    END IF;
    SELECT coalesce(array_agg(d.id ORDER BY d.o), '{}'::uuid[]) INTO v_ids
    FROM (
      SELECT x.id, min(x.o) AS o
      FROM unnest(p_ids) WITH ORDINALITY AS x(id, o)
      WHERE x.id IS NOT NULL
      GROUP BY x.id
    ) d;
    SELECT coalesce(jsonb_agg(c.card ORDER BY u.o) FILTER (WHERE c.id IS NOT NULL), '[]'::jsonb),
           coalesce(jsonb_agg(u.id ORDER BY u.o) FILTER (WHERE c.id IS NULL), '[]'::jsonb)
      INTO v_questions, v_gone
    FROM unnest(v_ids) WITH ORDINALITY AS u(id, o)
    LEFT JOIN public.custom_test__cards(v_lang, v_ids) c ON c.id = u.id;
    RETURN jsonb_build_object(
      'ok', true,
      'total', jsonb_array_length(v_questions),
      'page', 1,
      'page_size', cardinality(v_ids),
      'pages', 1,
      'capped', false,
      'questions', v_questions,
      'gone', v_gone);
  END IF;

  v_scope := public.custom_test__scope(p_scope);
  IF v_scope IS NULL THEN
    RETURN public.custom_test__no('bad_request');
  END IF;
  v_size := least(greatest(coalesce(p_page_size, 20), 1), 30);
  v_page := least(greatest(coalesce(p_page, 1), 1), 100000);
  v_offset := (v_page - 1) * v_size;

  WITH m AS (
    SELECT * FROM public.custom_test__match(auth.uid(), v_scope) mm
    WHERE mm.f_type AND mm.f_year AND mm.f_paper AND mm.f_family AND mm.f_history AND mm.f_nodes
  ),
  ranked AS (
    SELECT m.id, row_number() OVER (
             ORDER BY m.exam_name, m.exam_id, m.section_order, m.section_id, m.q_position, m.id) AS rn
    FROM m
  )
  SELECT (SELECT count(*) FROM m),
         coalesce((SELECT array_agg(r.id ORDER BY r.rn) FROM ranked r
                   WHERE r.rn > v_offset AND r.rn <= least(v_offset + v_size, 2000)), '{}'::uuid[])
    INTO v_total, v_ids;

  SELECT coalesce(jsonb_agg(c.card ORDER BY u.o), '[]'::jsonb) INTO v_questions
  FROM unnest(v_ids) WITH ORDINALITY AS u(id, o)
  JOIN public.custom_test__cards(v_scope ->> 'language', v_ids) c ON c.id = u.id;

  RETURN jsonb_build_object(
    'ok', true,
    'total', v_total,
    'page', v_page,
    'page_size', v_size,
    'pages', ceil(least(v_total, 2000)::numeric / v_size)::integer,
    'capped', v_total > 2000,
    'questions', v_questions,
    'gone', '[]'::jsonb);
END;
$$;


-- ============================================================
-- 6. Clocks and grading
-- ============================================================

-- Grade a sitting and freeze it. Every question of the test that is in the
-- bank now is right, wrong or skipped (no answer, or a blank one); a checked
-- answer keeps its verdict; a question that has left the bank counts in
-- `unavailable` and nowhere else. Section and topic names are frozen as text
-- so a later rename does not rewrite an old result.
CREATE OR REPLACE FUNCTION public.custom_test__file(p_attempt_id uuid, p_by text)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_all uuid[];
  v_correct integer;
  v_wrong integer;
  v_skipped integer;
  v_total integer;
  v_unavailable integer;
  v_ticked numeric;
  v_gone jsonb;
  v_answers jsonb;
  v_sections jsonb;
  v_topics jsonb;
  v_at timestamptz;
  v_elapsed numeric;
  v_time numeric;
BEGIN
  SELECT * INTO v_att FROM public.custom_test_attempts WHERE id = p_attempt_id FOR UPDATE;
  IF NOT FOUND OR v_att.submitted_at IS NOT NULL THEN
    RETURN;
  END IF;
  -- When the sitting ended. The clock files it whenever its owner next looks,
  -- which can be days later; it is dated when its time ran out, or the
  -- history's "latest verdict", the list's order and "last week's mistakes"
  -- would all read the day it was noticed instead.
  v_at := now();
  IF p_by = 'clock' THEN
    v_at := least(v_at, coalesce(CASE
      WHEN v_att.timing = 'total' THEN v_att.deadline_at
      WHEN v_att.timing = 'sections' AND v_att.section_index < coalesce(cardinality(v_att.section_seconds), 0)
        THEN v_att.section_started_at + make_interval(secs => v_att.section_seconds[v_att.section_index + 1])
    END, v_at));
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = v_att.test_id;
  v_all := public.custom_test__question_ids(v_test.sections);

  WITH secs AS (
    SELECT (s.o - 1)::integer AS sidx, s.sec ->> 'name' AS sname, s.sec -> 'question_ids' AS ids
    FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)
  ),
  qs AS (
    SELECT secs.sidx, x.qid::uuid AS id
    FROM secs CROSS JOIN LATERAL jsonb_array_elements_text(secs.ids) AS x(qid)
  ),
  av AS (
    SELECT bk.id, bk.subject_id, bk.chapter_id, bk.node_id
    FROM public.custom_test__bank(v_test.language, NULL, v_all) bk
  ),
  ky AS (
    SELECT k.id, k.answer_key FROM public.custom_test__keys(v_test.language, v_all) k
  ),
  g AS (
    SELECT qs.sidx, qs.id, av.id IS NOT NULL AS ok, av.subject_id, av.chapter_id, av.node_id,
           v_att.answers -> qs.id::text AS entry,
           CASE
             WHEN av.id IS NULL THEN NULL
             WHEN v_att.answers -> qs.id::text ->> 'x' = 'true'
                  AND jsonb_typeof(v_att.answers -> qs.id::text -> 'k') = 'boolean'
               THEN (v_att.answers -> qs.id::text ->> 'k')::boolean
             WHEN public.mock_has_answer(v_att.answers -> qs.id::text -> 'a')
               THEN coalesce(public.grade_mock_answer(ky.answer_key, v_att.answers -> qs.id::text -> 'a'), false)
           END AS k
    FROM qs
    LEFT JOIN av ON av.id = qs.id
    LEFT JOIN ky ON ky.id = qs.id
  )
  SELECT
    count(*) FILTER (WHERE g.ok AND g.k IS TRUE),
    count(*) FILTER (WHERE g.ok AND g.k IS FALSE),
    count(*) FILTER (WHERE g.ok AND g.k IS NULL),
    count(*) FILTER (WHERE g.ok),
    count(*) FILTER (WHERE NOT g.ok),
    coalesce(sum(CASE WHEN jsonb_typeof(g.entry -> 't') = 'number' THEN (g.entry ->> 't')::numeric END), 0),
    coalesce(jsonb_agg(g.id) FILTER (WHERE NOT g.ok), '[]'::jsonb),
    v_att.answers || coalesce(
      jsonb_object_agg(g.id::text, g.entry || jsonb_build_object('k', g.k)) FILTER (WHERE g.ok AND g.entry IS NOT NULL),
      '{}'::jsonb),
    (SELECT coalesce(jsonb_agg(jsonb_build_object(
              'name', secs.sname,
              'correct', coalesce(z.correct, 0),
              'wrong', coalesce(z.wrong, 0),
              'skipped', coalesce(z.skipped, 0),
              'total', coalesce(z.total, 0)) ORDER BY secs.sidx), '[]'::jsonb)
     FROM secs
     LEFT JOIN (
       SELECT g2.sidx,
              count(*) FILTER (WHERE g2.k IS TRUE) AS correct,
              count(*) FILTER (WHERE g2.k IS FALSE) AS wrong,
              count(*) FILTER (WHERE g2.k IS NULL) AS skipped,
              count(*) AS total
       FROM g g2 WHERE g2.ok GROUP BY g2.sidx
     ) z ON z.sidx = secs.sidx),
    (SELECT coalesce(jsonb_agg(jsonb_build_object(
              'subject', z.subject, 'chapter', z.chapter, 'topic', z.topic,
              'correct', z.correct, 'wrong', z.wrong, 'skipped', z.skipped, 'total', z.total)
            ORDER BY z.total DESC, z.subject NULLS LAST, z.chapter NULLS LAST, z.topic NULLS LAST), '[]'::jsonb)
     FROM (
       SELECT sj.name AS subject, ch.name AS chapter, tp.name AS topic,
              count(*) FILTER (WHERE g3.k IS TRUE) AS correct,
              count(*) FILTER (WHERE g3.k IS FALSE) AS wrong,
              count(*) FILTER (WHERE g3.k IS NULL) AS skipped,
              count(*) AS total
       FROM g g3
       LEFT JOIN public.syllabus_nodes sj ON sj.id = g3.subject_id
       LEFT JOIN public.syllabus_nodes ch ON ch.id = g3.chapter_id
       LEFT JOIN public.syllabus_nodes tp ON tp.id = g3.node_id
       WHERE g3.ok
       GROUP BY sj.name, ch.name, tp.name
     ) z)
    INTO v_correct, v_wrong, v_skipped, v_total, v_unavailable, v_ticked, v_gone, v_answers, v_sections, v_topics
  FROM g;

  -- Time on the clock, capped at the limit; untimed, the smaller of the
  -- seconds counted on the questions and the wall clock.
  v_elapsed := greatest(extract(epoch FROM v_at - v_att.started_at), 0);
  v_time := CASE
    WHEN v_att.timing = 'total' THEN least(v_elapsed, coalesce(v_att.total_seconds, v_elapsed))
    WHEN v_att.timing = 'sections' THEN
      least(v_elapsed, coalesce((SELECT sum(x) FROM unnest(v_att.section_seconds) AS x), v_elapsed))
    ELSE least(v_ticked, v_elapsed)
  END;

  UPDATE public.custom_test_attempts
     SET submitted_at = v_at,
         filed_by = p_by,
         answers = v_answers,
         correct = v_correct,
         wrong = v_wrong,
         skipped = v_skipped,
         total = v_total,
         unavailable = v_unavailable,
         time_spent_seconds = round(v_time)::integer,
         breakdown = jsonb_build_object('sections', v_sections, 'topics', v_topics, 'gone', v_gone),
         late_until = NULL
   WHERE id = v_att.id;
  UPDATE public.custom_tests SET updated_at = greatest(updated_at, v_at) WHERE id = v_test.id;
END;
$$;

-- Bring a sitting up to the server's clock, and return it. Total timing:
-- past the deadline plus 15 seconds, it is graded. Sectional timing: every
-- section whose clock has run out is closed and the next one started at the
-- moment it ended, so a student who was away is fast-forwarded to where the
-- clock says; the last section is graded 15 seconds after it ends. The
-- caller holds the test's row lock (custom_test__lock), so two calls cannot
-- move one sitting at once.
CREATE OR REPLACE FUNCTION public.custom_test__sync(p_attempt_id uuid)
RETURNS public.custom_test_attempts
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_att public.custom_test_attempts;
  v_n integer;
  v_idx integer;
  v_start timestamptz;
  v_end timestamptz;
  v_late timestamptz;
  v_moved boolean := false;
  v_file boolean := false;
BEGIN
  SELECT * INTO v_att FROM public.custom_test_attempts WHERE id = p_attempt_id FOR UPDATE;
  IF NOT FOUND OR v_att.submitted_at IS NOT NULL THEN
    RETURN v_att;
  END IF;

  IF v_att.timing = 'total' THEN
    v_file := v_att.deadline_at IS NOT NULL AND now() >= v_att.deadline_at + interval '15 seconds';
  ELSIF v_att.timing = 'sections' THEN
    v_n := coalesce(cardinality(v_att.section_seconds), 0);
    v_idx := v_att.section_index;
    v_start := v_att.section_started_at;
    v_late := v_att.late_until;
    WHILE v_idx < v_n LOOP
      v_end := v_start + make_interval(secs => v_att.section_seconds[v_idx + 1]);
      IF v_idx = v_n - 1 THEN
        v_file := now() >= v_end + interval '15 seconds';
        EXIT;
      END IF;
      EXIT WHEN now() < v_end;
      v_idx := v_idx + 1;
      v_start := v_end;
      v_late := v_end + interval '15 seconds';
      v_moved := true;
    END LOOP;
    IF v_moved THEN
      UPDATE public.custom_test_attempts
         SET section_index = v_idx, section_started_at = v_start, late_until = v_late
       WHERE id = v_att.id;
    END IF;
  END IF;

  IF v_file THEN
    PERFORM public.custom_test__file(v_att.id, 'clock');
  END IF;
  SELECT * INTO v_att FROM public.custom_test_attempts WHERE id = p_attempt_id;
  RETURN v_att;
END;
$$;

-- The caller's own sitting, locked in the one order every function uses: the
-- test's row, then the sitting's. Returns the test id, or NULL when there is
-- no such sitting of this user (another student's id included).
CREATE OR REPLACE FUNCTION public.custom_test__lock(p_user uuid, p_attempt_id uuid)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_test uuid;
BEGIN
  IF p_user IS NULL OR p_attempt_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT ca.test_id INTO v_test
  FROM public.custom_test_attempts ca
  WHERE ca.id = p_attempt_id AND ca.user_id = p_user;
  IF v_test IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.custom_tests ct WHERE ct.id = v_test FOR NO KEY UPDATE;
  PERFORM 1 FROM public.custom_test_attempts ca WHERE ca.id = p_attempt_id FOR UPDATE;
  RETURN v_test;
END;
$$;

-- The questions a save may still touch: all of them, or with sectional
-- timing the current section's, plus the section the clock has just closed
-- while its 15 seconds' grace lasts.
CREATE OR REPLACE FUNCTION public.custom_test__allowed(p_attempt public.custom_test_attempts, p_sections jsonb)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
           WHEN p_attempt.timing <> 'sections' THEN public.custom_test__question_ids(p_sections)
           ELSE public.custom_test__section_ids(p_sections, p_attempt.section_index)
                || CASE WHEN p_attempt.section_index > 0 AND p_attempt.late_until > now()
                        THEN public.custom_test__section_ids(p_sections, p_attempt.section_index - 1)
                        ELSE '{}'::uuid[] END
         END
$$;

-- Grade this user's sittings whose clock has run out (at most 20 a call),
-- and move sectional ones on. There is no scheduler; this runs when the owner
-- next looks.
CREATE OR REPLACE FUNCTION public.custom_test__file_expired(p_user uuid, p_test_id uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row record;
  v_n integer := 0;
BEGIN
  FOR v_row IN
    SELECT ca.id, ca.test_id
    FROM public.custom_test_attempts ca
    WHERE ca.user_id = p_user
      AND ca.submitted_at IS NULL
      AND (p_test_id IS NULL OR ca.test_id = p_test_id)
      AND ((ca.timing = 'total' AND now() >= ca.deadline_at + interval '15 seconds')
           OR (ca.timing = 'sections'
               AND ca.section_index < coalesce(cardinality(ca.section_seconds), 0)
               AND now() >= ca.section_started_at + make_interval(secs => ca.section_seconds[ca.section_index + 1])))
    ORDER BY ca.started_at
    LIMIT 20
  LOOP
    PERFORM 1 FROM public.custom_tests ct WHERE ct.id = v_row.test_id FOR NO KEY UPDATE;
    PERFORM public.custom_test__sync(v_row.id);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

-- CtStartPayload of a sitting: its clock, each section's questions that are
-- still in the bank in this sitting's order, and the saved answers of those
-- questions. No key, except `c` on an answer already checked in practice
-- mode. A question that has left the bank leaves the answers too: its id is
-- not handed back, and a tally counted over the answers ("4 of 6 right so
-- far") matches the questions on screen.
CREATE OR REPLACE FUNCTION public.custom_test__payload(p_attempt_id uuid, p_expired boolean)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_all uuid[];
  v_asked uuid[];
  v_sections jsonb;
  v_available integer;
  v_answers jsonb;
BEGIN
  SELECT * INTO v_att FROM public.custom_test_attempts WHERE id = p_attempt_id;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = v_att.test_id;
  v_all := public.custom_test__question_ids(v_test.sections);

  WITH cards AS MATERIALIZED (
    SELECT c.id, c.card FROM public.custom_test__cards(v_test.language, v_all) c
  ),
  secs AS (
    SELECT (s.o - 1)::integer AS sidx,
           s.sec ->> 'name' AS sname,
           public.custom_test__order(
             ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(s.sec -> 'question_ids') AS x),
             v_att.seed) AS ids
    FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'name', secs.sname,
           'seconds', CASE WHEN v_att.timing = 'sections' THEN v_att.section_seconds[secs.sidx + 1] END,
           'questions', coalesce((
             SELECT jsonb_agg(cards.card ORDER BY u.pos)
             FROM unnest(secs.ids) WITH ORDINALITY AS u(id, pos)
             JOIN cards ON cards.id = u.id), '[]'::jsonb)
         ) ORDER BY secs.sidx), '[]'::jsonb),
         (SELECT coalesce(array_agg(cards.id), '{}'::uuid[]) FROM cards)
    INTO v_sections, v_asked
  FROM secs;
  v_available := cardinality(v_asked);

  SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO v_answers
  FROM jsonb_each(v_att.answers) AS e
  WHERE public.custom_test__uuid(e.key) = ANY (v_asked);
  IF v_att.mode = 'practice' THEN
    SELECT v_answers || coalesce(
             jsonb_object_agg(k.id::text, (v_answers -> k.id::text) || jsonb_build_object('c', k.answer_key)),
             '{}'::jsonb)
      INTO v_answers
    FROM public.custom_test__keys(
           v_test.language,
           ARRAY(SELECT public.custom_test__uuid(e.key) FROM jsonb_each(v_answers) AS e
                 WHERE e.value ->> 'x' = 'true')) k;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'expired', p_expired,
    'attempt', public.custom_test__state(v_att),
    'test', jsonb_build_object('id', v_test.id, 'name', v_test.name, 'question_count', v_test.question_count),
    'sections', v_sections,
    'answers', v_answers,
    'missing', v_test.question_count - v_available);
END;
$$;

-- Start or resume a sitting of the caller's test (custom_test_start, and
-- create / create_from_attempt with start). See custom_test_start.
CREATE OR REPLACE FUNCTION public.custom_test__start(p_test_id uuid, p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_test public.custom_tests;
  v_att public.custom_test_attempts;
  v_open uuid;
  v_available integer;
  v_no integer;
  v_secs integer[];
  v_id uuid;
BEGIN
  SELECT * INTO v_test FROM public.custom_tests WHERE id = p_test_id AND user_id = v_uid FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN public.custom_test__no('not_found');
  END IF;

  IF p_attempt_id IS NOT NULL THEN
    SELECT * INTO v_att FROM public.custom_test_attempts
    WHERE id = p_attempt_id AND test_id = v_test.id AND user_id = v_uid;
    IF NOT FOUND THEN
      RETURN public.custom_test__no('not_found');
    END IF;
    v_att := public.custom_test__sync(v_att.id);
    IF v_att.submitted_at IS NOT NULL THEN
      IF v_att.filed_by = 'clock' THEN
        RETURN public.custom_test__payload(v_att.id, true);
      END IF;
      RETURN public.custom_test__no('submitted') || jsonb_build_object('attempt_id', v_att.id);
    END IF;
    RETURN public.custom_test__payload(v_att.id, false);
  END IF;

  SELECT id INTO v_open FROM public.custom_test_attempts
  WHERE test_id = v_test.id AND user_id = v_uid AND submitted_at IS NULL;
  IF v_open IS NOT NULL THEN
    v_att := public.custom_test__sync(v_open);
    IF v_att.submitted_at IS NULL THEN
      RETURN public.custom_test__payload(v_att.id, false);
    END IF;
  END IF;

  SELECT count(*) INTO v_available
  FROM public.custom_test__bank(v_test.language, NULL, public.custom_test__question_ids(v_test.sections));
  IF v_available = 0 THEN
    RETURN public.custom_test__no('too_few') || jsonb_build_object('available', 0);
  END IF;

  SELECT coalesce(max(attempt_no), 0) + 1 INTO v_no FROM public.custom_test_attempts WHERE test_id = v_test.id;
  IF v_test.timing = 'sections' THEN
    SELECT array_agg(coalesce((s.sec ->> 'seconds')::integer, 60) ORDER BY s.o) INTO v_secs
    FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o);
  END IF;

  INSERT INTO public.custom_test_attempts
    (test_id, user_id, attempt_no, mode, timing, total_seconds, section_seconds, seed, deadline_at)
  VALUES (
    v_test.id, v_uid, v_no, v_test.mode, v_test.timing,
    CASE WHEN v_test.timing = 'total' THEN v_test.total_seconds END,
    v_secs,
    CASE WHEN v_no = 1 THEN 0 ELSE 1 + floor(random() * 2147483646)::integer END,
    CASE WHEN v_test.timing = 'total' THEN now() + make_interval(secs => v_test.total_seconds) END)
  RETURNING id INTO v_id;
  UPDATE public.custom_tests SET updated_at = now() WHERE id = v_test.id;
  RETURN public.custom_test__payload(v_id, false);
END;
$$;


-- ============================================================
-- 7. Building a test
-- ============================================================

-- CtTestSummary of one test. `missing` (questions that have left the bank)
-- costs a bank lookup, so the list computes it for its 30 most recent tests
-- only.
CREATE OR REPLACE FUNCTION public.custom_test__summary(p_test public.custom_tests, p_missing boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', p_test.id,
    'name', p_test.name,
    'name_auto', p_test.name_auto,
    'mode', p_test.mode,
    'timing', p_test.timing,
    'total_seconds', p_test.total_seconds,
    'question_count', p_test.question_count,
    'sections', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'name', s.sec ->> 'name',
               'count', jsonb_array_length(s.sec -> 'question_ids'),
               'seconds', s.sec -> 'seconds') ORDER BY s.o)
      FROM jsonb_array_elements(p_test.sections) WITH ORDINALITY AS s(sec, o)), '[]'::jsonb),
    'categories', to_jsonb(p_test.categories),
    'group_name', p_test.group_name,
    'language', p_test.language,
    'created_at', p_test.created_at,
    'updated_at', p_test.updated_at,
    'share_code', p_test.share_code,
    'shared_by', p_test.shared_by,
    'from_attempt', p_test.from_attempt,
    'attempts', (SELECT count(*) FROM public.custom_test_attempts ca WHERE ca.test_id = p_test.id),
    'missing', CASE WHEN p_missing THEN p_test.question_count - (
                 SELECT count(*) FROM public.custom_test__bank(
                   p_test.language, NULL, public.custom_test__question_ids(p_test.sections))) END,
    'last', (
      SELECT jsonb_build_object(
               'attempt_id', ca.id, 'correct', ca.correct, 'wrong', ca.wrong, 'skipped', ca.skipped,
               'total', ca.total, 'unavailable', ca.unavailable, 'submitted_at', ca.submitted_at)
      FROM public.custom_test_attempts ca
      WHERE ca.test_id = p_test.id AND ca.submitted_at IS NOT NULL
      ORDER BY ca.submitted_at DESC, ca.attempt_no DESC
      LIMIT 1),
    'active', (
      SELECT jsonb_build_object(
               'attempt_id', ca.id,
               'answered', (SELECT count(*) FROM jsonb_each(ca.answers) AS e
                            WHERE public.mock_has_answer(e.value -> 'a')),
               'total', p_test.question_count,
               'deadline_at', ca.deadline_at,
               'section_index', ca.section_index,
               'section_deadline_at', public.custom_test__clock(ca) -> 'section_deadline_at')
      FROM public.custom_test_attempts ca
      WHERE ca.test_id = p_test.id AND ca.submitted_at IS NULL
      LIMIT 1))
$$;

-- Up to five saved tests to offer for deletion when the saved limit is hit:
-- never-taken tests oldest first, then auto-named ones by oldest activity.
-- Never one with an open sitting or a live share link, and never p_keep: the
-- test a "practise my mistakes" build reads its questions from. Deleting that
-- one would take the graded sitting with it, and the retry would find nothing.
--
-- The first paste of this file had no p_keep. Its one-argument version would
-- stay beside this one as an overload (and the self-check would refuse the
-- paste), so it goes first.
DROP FUNCTION IF EXISTS public.custom_test__candidates(uuid);
CREATE OR REPLACE FUNCTION public.custom_test__candidates(p_user uuid, p_keep uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'name', c.name, 'attempts', c.attempts, 'last_at', c.last_at)
         ORDER BY c.grp, c.sort_at, c.id), '[]'::jsonb)
  FROM (
    SELECT ct.id, ct.name, x.attempts, x.last_at,
           CASE WHEN x.attempts = 0 THEN 0 ELSE 1 END AS grp,
           CASE WHEN x.attempts = 0 THEN ct.created_at ELSE ct.updated_at END AS sort_at
    FROM public.custom_tests ct
    CROSS JOIN LATERAL (
      SELECT count(*) AS attempts,
             max(coalesce(ca.submitted_at, ca.started_at)) AS last_at,
             coalesce(bool_or(ca.submitted_at IS NULL), false) AS open
      FROM public.custom_test_attempts ca WHERE ca.test_id = ct.id
    ) x
    WHERE ct.user_id = p_user
      AND ct.id IS DISTINCT FROM p_keep
      AND ct.share_code IS NULL
      AND NOT x.open
      AND (x.attempts = 0 OR ct.name_auto)
    ORDER BY grp, sort_at, ct.id
    LIMIT 5
  ) c
$$;

-- The daily and saved limits, as a refusal, or NULL when there is room.
-- p_daily false skips the daily one (accepting a shared test is free).
-- p_keep is a test the refusal must not offer for deletion (see
-- custom_test__candidates); NULL when there is none. Its first, three-argument
-- version is dropped for the same reason as the candidates'.
DROP FUNCTION IF EXISTS public.custom_test__limit(uuid, jsonb, boolean);
CREATE OR REPLACE FUNCTION public.custom_test__limit(p_user uuid, p_set jsonb, p_daily boolean, p_keep uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n integer;
BEGIN
  IF p_daily THEN
    SELECT coalesce(max(q.created), 0) INTO v_n
    FROM public.custom_test_quota q
    WHERE q.user_id = p_user AND q.day = public.custom_test__day();
    IF v_n >= (p_set ->> 'max_tests_per_day')::integer THEN
      RETURN public.custom_test__no('daily_limit')
             || jsonb_build_object('limit', (p_set ->> 'max_tests_per_day')::integer);
    END IF;
  END IF;
  SELECT count(*) INTO v_n FROM public.custom_tests ct WHERE ct.user_id = p_user;
  IF v_n >= (p_set ->> 'max_saved')::integer THEN
    RETURN public.custom_test__no('saved_limit')
           || jsonb_build_object('limit', (p_set ->> 'max_saved')::integer,
                                 'candidates', public.custom_test__candidates(p_user, p_keep));
  END IF;
  RETURN NULL;
END;
$$;

-- One more use of today's quota, and the user's rows older than a week gone.
CREATE OR REPLACE FUNCTION public.custom_test__count_one(p_user uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.custom_test_quota AS q (user_id, day, created)
  VALUES (p_user, public.custom_test__day(), 1)
  ON CONFLICT (user_id, day) DO UPDATE SET created = q.created + 1;
  DELETE FROM public.custom_test_quota q
  WHERE q.user_id = p_user AND q.day < public.custom_test__day() - 7;
END;
$$;

-- An auto name this user already gave a test today gets " · 2", " · 3", ...
CREATE OR REPLACE FUNCTION public.custom_test__unique_name(p_user uuid, p_name text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_try text := p_name;
  v_suffix text;
  v_i integer := 1;
BEGIN
  WHILE v_i < 1000 AND EXISTS (
    SELECT 1 FROM public.custom_tests ct
    WHERE ct.user_id = p_user
      AND ct.name = v_try
      AND (ct.created_at AT TIME ZONE 'Asia/Kolkata')::date = public.custom_test__day()
  ) LOOP
    v_i := v_i + 1;
    v_suffix := ' ' || chr(183) || ' ' || v_i;
    v_try := btrim(left(p_name, 80 - char_length(v_suffix))) || v_suffix;
  END LOOP;
  RETURN v_try;
END;
$$;

-- CtCreateInput, checked and normalised against the limits, or NULL
-- (bad_request). Names are cleaned and cut; numbers out of range are refused;
-- bad ids in pinned / removed / prefer_not are dropped, too many is refused.
CREATE OR REPLACE FUNCTION public.custom_test__create_input(p_test jsonb, p_set jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_max_q integer := (p_set ->> 'max_questions')::integer;
  v_max_s integer := (p_set ->> 'max_minutes')::integer * 60;
  v_token uuid;
  v_name text;
  v_auto boolean;
  v_scope jsonb;
  v_mode text;
  v_kind text;
  v_total integer;
  v_sections jsonb := '[]'::jsonb;
  v_sec jsonb;
  v_sname text;
  v_snodes uuid[];
  v_count integer;
  v_seconds integer;
  v_sum integer := 0;
  v_ssum integer := 0;
  v_pinned uuid[];
  v_removed uuid[];
  v_prefer uuid[];
  v_allow boolean;
  v_start boolean;
  v_quick text;
  v_from uuid;
BEGIN
  IF jsonb_typeof(p_test) IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;

  IF jsonb_typeof(p_test -> 'client_token') IS DISTINCT FROM 'string' THEN
    RETURN NULL;
  END IF;
  v_token := public.custom_test__uuid(p_test ->> 'client_token');
  IF v_token IS NULL THEN
    RETURN NULL;
  END IF;

  IF jsonb_typeof(p_test -> 'name') IS DISTINCT FROM 'string' THEN
    RETURN NULL;
  END IF;
  v_name := public.custom_test__clean_name(p_test ->> 'name', 80);
  v_auto := public.custom_test__flag(p_test -> 'name_auto', true);
  IF v_name IS NULL OR v_auto IS NULL THEN
    RETURN NULL;
  END IF;

  v_scope := public.custom_test__scope(p_test -> 'scope');
  IF v_scope IS NULL THEN
    RETURN NULL;
  END IF;

  v_mode := CASE WHEN jsonb_typeof(p_test -> 'mode') = 'string' THEN p_test ->> 'mode' END;
  IF v_mode IS NULL OR v_mode NOT IN ('exam', 'practice') THEN
    RETURN NULL;
  END IF;

  IF jsonb_typeof(p_test -> 'timing') IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  v_kind := CASE WHEN jsonb_typeof(p_test -> 'timing' -> 'kind') = 'string' THEN p_test -> 'timing' ->> 'kind' END;
  IF v_kind IS NULL OR v_kind NOT IN ('none', 'total', 'sections') THEN
    RETURN NULL;
  END IF;
  IF v_kind = 'total' THEN
    v_total := public.custom_test__int(p_test -> 'timing' -> 'seconds');
    IF v_total IS NULL OR v_total < 60 OR v_total > v_max_s THEN
      RETURN NULL;
    END IF;
  END IF;

  IF jsonb_typeof(p_test -> 'sections') IS DISTINCT FROM 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_test -> 'sections') NOT BETWEEN 1 AND 8 THEN
    RETURN NULL;
  END IF;
  FOR v_sec IN SELECT e.value FROM jsonb_array_elements(p_test -> 'sections') AS e LOOP
    IF jsonb_typeof(v_sec) IS DISTINCT FROM 'object' OR jsonb_typeof(v_sec -> 'name') IS DISTINCT FROM 'string' THEN
      RETURN NULL;
    END IF;
    v_sname := public.custom_test__clean_name(v_sec ->> 'name', 40);
    v_snodes := public.custom_test__uuids(v_sec -> 'nodes', 1000, true);
    v_count := public.custom_test__int(v_sec -> 'count');
    IF v_sname IS NULL OR v_snodes IS NULL OR v_count IS NULL OR v_count < 1 OR v_count > v_max_q THEN
      RETURN NULL;
    END IF;
    v_seconds := NULL;
    IF v_kind = 'sections' THEN
      v_seconds := public.custom_test__int(v_sec -> 'seconds');
      IF v_seconds IS NULL OR v_seconds < 60 OR v_seconds > v_max_s THEN
        RETURN NULL;
      END IF;
      v_ssum := v_ssum + v_seconds;
    END IF;
    v_sum := v_sum + v_count;
    v_sections := v_sections || jsonb_build_array(jsonb_build_object(
      'name', v_sname,
      'nodes', CASE WHEN cardinality(v_snodes) > 0 THEN to_jsonb(v_snodes) END,
      'count', v_count,
      'seconds', v_seconds));
  END LOOP;
  IF v_sum > v_max_q THEN
    RETURN NULL;
  END IF;
  -- One clock per section needs sections to time, and their sum is the test.
  IF v_kind = 'sections' AND (v_ssum > v_max_s OR jsonb_array_length(v_sections) < 2) THEN
    RETURN NULL;
  END IF;

  v_pinned := public.custom_test__uuids(p_test -> 'pinned', v_max_q, false);
  v_removed := public.custom_test__uuids(p_test -> 'removed', 500, false);
  v_prefer := public.custom_test__uuids(p_test -> 'prefer_not', 100, false);
  v_allow := public.custom_test__flag(p_test -> 'allow_short', true);
  v_start := public.custom_test__flag(p_test -> 'start', false);
  IF v_pinned IS NULL OR v_removed IS NULL OR v_prefer IS NULL OR v_allow IS NULL OR v_start IS NULL THEN
    RETURN NULL;
  END IF;
  v_quick := CASE WHEN jsonb_typeof(p_test -> 'quick') = 'string'
                  THEN public.custom_test__clean_name(p_test ->> 'quick', 60) END;
  v_from := CASE WHEN jsonb_typeof(p_test -> 'from_test') = 'string'
                 THEN public.custom_test__uuid(p_test ->> 'from_test') END;

  RETURN jsonb_build_object(
    'client_token', v_token,
    'name', v_name,
    'name_auto', v_auto,
    'scope', v_scope,
    'mode', v_mode,
    'timing', CASE WHEN v_kind = 'total' THEN jsonb_build_object('kind', 'total', 'seconds', v_total)
                   ELSE jsonb_build_object('kind', v_kind) END,
    'sections', v_sections,
    'pinned', to_jsonb(v_pinned),
    'removed', to_jsonb(v_removed),
    'prefer_not', to_jsonb(v_prefer),
    'allow_short', v_allow,
    'start', v_start,
    'quick', v_quick,
    'from_test', v_from);
END;
$$;

-- The draw. The pool is the scope's questions (ticked topics applied) minus
-- the removed. Pins that are in the bank for the language and the scope's
-- categories are honoured even outside the ticked topics or filters; each
-- goes to the first section whose topics hold it, else to section 1. Then,
-- section by section, the rest is filled from that section's slice of the
-- pool: never a question twice, never two with the same content, a question
-- the student would rather avoid only when nothing else is left, and one from
-- each topic before a second from any. The order inside a section is random.
-- Returns [{name, seconds, wanted, question_ids}] in the order asked.
CREATE OR REPLACE FUNCTION public.custom_test__draw(p_user uuid, p_in jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lang text := p_in -> 'scope' ->> 'language';
  v_cats text[] := ARRAY(SELECT jsonb_array_elements_text(p_in -> 'scope' -> 'categories'));
  v_removed uuid[] := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_in -> 'removed') AS x);
  v_prefer uuid[] := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_in -> 'prefer_not') AS x);
  v_pinned uuid[] := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_in -> 'pinned') AS x);
  v_nsec integer := jsonb_array_length(p_in -> 'sections');
  v_pool_id uuid[];
  v_pool_s uuid[];
  v_pool_c uuid[];
  v_pool_t uuid[];
  v_pool_fp text[];
  v_pin_id uuid[];
  v_pin_s uuid[];
  v_pin_c uuid[];
  v_pin_t uuid[];
  v_pin_fp text[];
  v_pin_sec integer[] := '{}'::integer[];
  v_taken uuid[];
  v_taken_fp text[];
  v_sec jsonb;
  v_nodes uuid[];
  v_i integer;
  v_p integer;
  v_target integer;
  v_mine uuid[];
  v_mine_topics text[];
  v_fill uuid[];
  v_fill_fp text[];
  v_want integer;
  v_need integer;
  v_ids uuid[];
  v_out jsonb := '[]'::jsonb;
BEGIN
  SELECT coalesce(array_agg(m.id ORDER BY m.id), '{}'::uuid[]),
         coalesce(array_agg(m.subject_id ORDER BY m.id), '{}'::uuid[]),
         coalesce(array_agg(m.chapter_id ORDER BY m.id), '{}'::uuid[]),
         coalesce(array_agg(m.node_id ORDER BY m.id), '{}'::uuid[])
    INTO v_pool_id, v_pool_s, v_pool_c, v_pool_t
  FROM public.custom_test__match(p_user, p_in -> 'scope') m
  WHERE m.f_type AND m.f_year AND m.f_paper AND m.f_family AND m.f_history AND m.f_nodes
    AND NOT EXISTS (SELECT 1 FROM unnest(v_removed) AS r(id) WHERE r.id = m.id);
  -- The pool's fingerprints (v_pool_fp) are read from every question's text,
  -- which costs more than the rest of the build together on a bank of
  -- thousands. They are worked out only if a section needs them (below).

  SELECT coalesce(array_agg(b.id ORDER BY x.o), '{}'::uuid[]),
         coalesce(array_agg(b.subject_id ORDER BY x.o), '{}'::uuid[]),
         coalesce(array_agg(b.chapter_id ORDER BY x.o), '{}'::uuid[]),
         coalesce(array_agg(b.node_id ORDER BY x.o), '{}'::uuid[]),
         coalesce(array_agg(f.fp ORDER BY x.o), '{}'::text[])
    INTO v_pin_id, v_pin_s, v_pin_c, v_pin_t, v_pin_fp
  FROM unnest(v_pinned) WITH ORDINALITY AS x(id, o)
  JOIN public.custom_test__bank(v_lang, v_cats, v_pinned) b ON b.id = x.id
  JOIN public.custom_test__fingerprints(v_pinned) f ON f.id = x.id;

  FOR v_p IN 1 .. coalesce(cardinality(v_pin_id), 0) LOOP
    v_target := 1;
    FOR v_i IN 1 .. v_nsec LOOP
      v_nodes := CASE WHEN jsonb_typeof(p_in -> 'sections' -> (v_i - 1) -> 'nodes') = 'array'
                      THEN ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_in -> 'sections' -> (v_i - 1) -> 'nodes') AS x)
                 END;
      IF v_nodes IS NULL
         OR coalesce(v_pin_s[v_p] = ANY (v_nodes), false)
         OR coalesce(v_pin_c[v_p] = ANY (v_nodes), false)
         OR coalesce(v_pin_t[v_p] = ANY (v_nodes), false) THEN
        v_target := v_i;
        EXIT;
      END IF;
    END LOOP;
    v_pin_sec := v_pin_sec || v_target;
  END LOOP;

  v_taken := v_pin_id;
  v_taken_fp := v_pin_fp;

  FOR v_i IN 1 .. v_nsec LOOP
    v_sec := p_in -> 'sections' -> (v_i - 1);
    v_nodes := CASE WHEN jsonb_typeof(v_sec -> 'nodes') = 'array'
                    THEN ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(v_sec -> 'nodes') AS x)
               END;
    SELECT coalesce(array_agg(v_pin_id[x.p] ORDER BY x.p), '{}'::uuid[]),
           coalesce(array_agg(coalesce(v_pin_t[x.p]::text, v_pin_c[x.p]::text, v_pin_s[x.p]::text, '') ORDER BY x.p), '{}'::text[])
      INTO v_mine, v_mine_topics
    FROM generate_subscripts(v_pin_sec, 1) AS x(p)
    WHERE v_pin_sec[x.p] = v_i;
    -- A section holds at least its own pins.
    v_want := greatest((v_sec ->> 'count')::integer, cardinality(v_mine));
    v_need := greatest(v_want - cardinality(v_mine), 0);

    -- What is drawn is decided by an ORDER BY ... LIMIT: questions to avoid
    -- last, then by lap (a topic's first question before anyone's second),
    -- then at random. The order the ids come out in does not matter; the
    -- section is shuffled next.
    --
    -- First the cheap way: that order over the slice without reading any
    -- text, and fingerprints for the questions it picks only. When none of
    -- them has the content of another pick or of a question already taken,
    -- this is the draw: every question ahead of a pick in its topic is a
    -- pick too, so no duplicate could have moved a lap. The same content
    -- twice is rare (a question copied into a second paper), and then the
    -- whole slice is fingerprinted and deduplicated before the laps are
    -- counted, as below.
    SELECT coalesce(array_agg(d.id), '{}'::uuid[]) INTO v_fill
    FROM (
      SELECT c.id
      FROM (
        SELECT u.id,
               coalesce(u.t::text, u.c::text, u.s::text, '') AS topic,
               u.id = ANY (v_prefer) AS avoid,
               random() AS shuffle
        FROM unnest(v_pool_id, v_pool_s, v_pool_c, v_pool_t) AS u(id, s, c, t)
        WHERE (v_nodes IS NULL
               OR coalesce(u.s = ANY (v_nodes), false)
               OR coalesce(u.c = ANY (v_nodes), false)
               OR coalesce(u.t = ANY (v_nodes), false))
          AND NOT EXISTS (SELECT 1 FROM unnest(v_taken) AS tk(id) WHERE tk.id = u.id)
      ) c
      LEFT JOIN (
        SELECT mt.topic, count(*) AS n FROM unnest(v_mine_topics) AS mt(topic) GROUP BY mt.topic
      ) pt ON pt.topic = c.topic
      ORDER BY c.avoid,
               row_number() OVER (PARTITION BY c.avoid, c.topic ORDER BY c.shuffle) + coalesce(pt.n, 0),
               c.shuffle
      LIMIT v_need
    ) d;
    SELECT coalesce(array_agg(f.fp), '{}'::text[]) INTO v_fill_fp
    FROM public.custom_test__fingerprints(v_fill) f;

    IF (SELECT count(DISTINCT x) FROM unnest(v_fill_fp) AS x) < cardinality(v_fill)
       OR v_fill_fp && v_taken_fp THEN
      IF v_pool_fp IS NULL THEN
        SELECT coalesce(array_agg(f.fp ORDER BY u.o), '{}'::text[]) INTO v_pool_fp
        FROM unnest(v_pool_id) WITH ORDINALITY AS u(id, o)
        JOIN public.custom_test__fingerprints(v_pool_id) f ON f.id = u.id;
      END IF;
      SELECT coalesce(array_agg(f.id ORDER BY f.id), '{}'::uuid[]),
             coalesce(array_agg(f.fp ORDER BY f.id), '{}'::text[])
        INTO v_fill, v_fill_fp
      FROM (
        SELECT r.id, r.fp
        FROM (
          SELECT d.id, d.fp, d.avoid, d.shuffle,
                 row_number() OVER (PARTITION BY d.avoid, d.topic ORDER BY d.shuffle) + coalesce(pt.n, 0) AS lap
          FROM (
            SELECT DISTINCT ON (u.fp) u.id, u.fp,
                   coalesce(u.t::text, u.c::text, u.s::text, '') AS topic,
                   u.id = ANY (v_prefer) AS avoid,
                   random() AS shuffle
            FROM unnest(v_pool_id, v_pool_s, v_pool_c, v_pool_t, v_pool_fp) AS u(id, s, c, t, fp)
            WHERE (v_nodes IS NULL
                   OR coalesce(u.s = ANY (v_nodes), false)
                   OR coalesce(u.c = ANY (v_nodes), false)
                   OR coalesce(u.t = ANY (v_nodes), false))
              AND NOT EXISTS (SELECT 1 FROM unnest(v_taken) AS tk(id) WHERE tk.id = u.id)
              AND NOT EXISTS (SELECT 1 FROM unnest(v_taken_fp) AS tf(fp) WHERE tf.fp = u.fp)
            ORDER BY u.fp, (u.id = ANY (v_prefer)), random()
          ) d
          LEFT JOIN (
            SELECT mt.topic, count(*) AS n FROM unnest(v_mine_topics) AS mt(topic) GROUP BY mt.topic
          ) pt ON pt.topic = d.topic
        ) r
        ORDER BY r.avoid, r.lap, r.shuffle
        LIMIT v_need
      ) f;
    END IF;

    SELECT coalesce(array_agg(x ORDER BY random()), '{}'::uuid[]) INTO v_ids
    FROM unnest(v_mine || v_fill) AS x;
    v_taken := v_taken || v_fill;
    v_taken_fp := v_taken_fp || v_fill_fp;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'name', v_sec ->> 'name',
      'seconds', v_sec -> 'seconds',
      'wanted', (v_sec ->> 'count')::integer,
      'question_ids', to_jsonb(v_ids)));
  END LOOP;
  RETURN v_out;
END;
$$;

-- CtCreated for a saved test (a new one, or the one a retried token already
-- made), and with p_start its sitting as `attempt`. `short` compares each
-- section with what its recipe asked for.
CREATE OR REPLACE FUNCTION public.custom_test__created(p_test_id uuid, p_start boolean)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_test public.custom_tests;
  v_out jsonb;
  v_attempt jsonb;
BEGIN
  SELECT * INTO v_test FROM public.custom_tests WHERE id = p_test_id;
  v_out := jsonb_build_object(
    'ok', true,
    'id', v_test.id,
    'question_count', v_test.question_count,
    'sections', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', s.sec ->> 'name', 'count', jsonb_array_length(s.sec -> 'question_ids'))
                       ORDER BY s.o)
      FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)), '[]'::jsonb),
    'short', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'name', s.sec ->> 'name',
               'wanted', (r.sec ->> 'count')::integer,
               'got', jsonb_array_length(s.sec -> 'question_ids')) ORDER BY s.o)
      FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)
      JOIN jsonb_array_elements(v_test.recipe -> 'sections') WITH ORDINALITY AS r(sec, o) ON r.o = s.o
      WHERE jsonb_array_length(s.sec -> 'question_ids') < (r.sec ->> 'count')::integer), '[]'::jsonb));
  IF p_start THEN
    v_attempt := public.custom_test__start(v_test.id, NULL);
    IF (v_attempt ->> 'ok')::boolean THEN
      v_out := v_out || jsonb_build_object('attempt', v_attempt);
    END IF;
  END IF;
  RETURN v_out;
END;
$$;

-- Build a test (CtCreateInput -> CtCreateResult). A retry with the same
-- client_token returns the first result: no second test, no second use of
-- the quota. Too few questions with allow_short false is refused before
-- anything is written.
CREATE OR REPLACE FUNCTION public.custom_test_create(p_test jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_no jsonb;
  v_set jsonb;
  v_in jsonb;
  v_id uuid;
  v_draw jsonb;
  v_got integer;
  v_short boolean;
  v_cats text[];
  v_names text[];
  v_group text;
  v_name text;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_set := public.custom_test__settings();
  v_in := public.custom_test__create_input(p_test, v_set);
  IF v_in IS NULL THEN
    RETURN public.custom_test__no('bad_request');
  END IF;

  -- One build at a time per student: a retried request waits for the first
  -- and then finds its token; two tabs cannot both take the last daily slot.
  PERFORM pg_advisory_xact_lock(hashtextextended('custom_tests:' || v_uid::text, 0));

  SELECT ct.id INTO v_id FROM public.custom_tests ct
  WHERE ct.user_id = v_uid AND ct.client_token = (v_in ->> 'client_token')::uuid;
  IF v_id IS NOT NULL THEN
    RETURN public.custom_test__created(v_id, (v_in ->> 'start')::boolean);
  END IF;

  v_no := public.custom_test__limit(v_uid, v_set, true, NULL);
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;

  v_draw := public.custom_test__draw(v_uid, v_in);
  SELECT coalesce(sum(jsonb_array_length(s.sec -> 'question_ids')), 0),
         coalesce(bool_or(jsonb_array_length(s.sec -> 'question_ids') < (s.sec ->> 'wanted')::integer), false)
    INTO v_got, v_short
  FROM jsonb_array_elements(v_draw) AS s(sec);
  IF v_got = 0 OR (v_short AND NOT (v_in ->> 'allow_short')::boolean) THEN
    RETURN public.custom_test__no('too_few') || jsonb_build_object(
      'available', v_got,
      'per_section', (
        SELECT jsonb_agg(jsonb_build_object('name', s.sec ->> 'name', 'available', jsonb_array_length(s.sec -> 'question_ids'))
                         ORDER BY s.o)
        FROM jsonb_array_elements(v_draw) WITH ORDINALITY AS s(sec, o)));
  END IF;
  -- Pins can make a section bigger than asked; never past the limit.
  IF v_got > (v_set ->> 'max_questions')::integer THEN
    RETURN public.custom_test__no('bad_request');
  END IF;

  v_cats := ARRAY(SELECT jsonb_array_elements_text(v_in -> 'scope' -> 'categories'));
  SELECT array_agg(c.name ORDER BY x.o), min(c.group_name) INTO v_names, v_group
  FROM unnest(v_cats) WITH ORDINALITY AS x(key, o)
  JOIN public.custom_test__categories(v_cats) c ON c.key = x.key;

  v_name := v_in ->> 'name';
  IF (v_in ->> 'name_auto')::boolean THEN
    v_name := public.custom_test__unique_name(v_uid, v_name);
  END IF;

  INSERT INTO public.custom_tests
    (user_id, name, name_auto, group_name, categories, category_keys, language, recipe, mode, timing,
     total_seconds, sections, question_count, client_token)
  VALUES (
    v_uid, v_name, (v_in ->> 'name_auto')::boolean, v_group, v_names, v_cats, v_in -> 'scope' ->> 'language',
    jsonb_build_object(
      'scope', v_in -> 'scope',
      'sections', v_in -> 'sections',
      'timing', v_in -> 'timing',
      'mode', v_in -> 'mode',
      'removed', v_in -> 'removed',
      'quick', v_in -> 'quick',
      'from_test', v_in -> 'from_test',
      'from_attempt', NULL),
    v_in ->> 'mode',
    v_in -> 'timing' ->> 'kind',
    CASE WHEN v_in -> 'timing' ->> 'kind' = 'total' THEN (v_in -> 'timing' ->> 'seconds')::integer END,
    (SELECT jsonb_agg(jsonb_build_object('name', s.sec ->> 'name', 'seconds', s.sec -> 'seconds', 'question_ids', s.sec -> 'question_ids')
                      ORDER BY s.o)
     FROM jsonb_array_elements(v_draw) WITH ORDINALITY AS s(sec, o)),
    v_got,
    (v_in ->> 'client_token')::uuid)
  RETURNING id INTO v_id;
  PERFORM public.custom_test__count_one(v_uid);

  RETURN public.custom_test__created(v_id, (v_in ->> 'start')::boolean);
END;
$$;

-- "Practise my mistakes": a new one-section, untimed test of the questions
-- of the caller's graded sitting that were wrong (p_which 'wrong'), wrong or
-- skipped, or all of them, in the order they were asked, that are still in
-- the bank. Counts against the daily and saved limits like any build.
CREATE OR REPLACE FUNCTION public.custom_test_create_from_attempt(
  p_attempt_id uuid,
  p_which text DEFAULT 'wrong',
  p_name text DEFAULT NULL,
  p_mode text DEFAULT 'practice',
  p_client_token uuid DEFAULT NULL,
  p_start boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_no jsonb;
  v_set jsonb;
  v_which text := coalesce(p_which, 'wrong');
  v_mode text := coalesce(p_mode, 'practice');
  v_test_id uuid;
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_ids uuid[];
  v_name text;
  v_id uuid;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  IF v_which NOT IN ('wrong', 'wrong_or_skipped', 'all') OR v_mode NOT IN ('exam', 'practice')
     OR p_client_token IS NULL THEN
    RETURN public.custom_test__no('bad_request');
  END IF;
  v_set := public.custom_test__settings();

  PERFORM pg_advisory_xact_lock(hashtextextended('custom_tests:' || v_uid::text, 0));

  SELECT ct.id INTO v_id FROM public.custom_tests ct WHERE ct.user_id = v_uid AND ct.client_token = p_client_token;
  IF v_id IS NOT NULL THEN
    RETURN public.custom_test__created(v_id, coalesce(p_start, false));
  END IF;

  v_test_id := public.custom_test__lock(v_uid, p_attempt_id);
  IF v_test_id IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  v_att := public.custom_test__sync(p_attempt_id);
  IF v_att.submitted_at IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = v_test_id;

  WITH qs AS (
    SELECT (s.o - 1)::integer AS sidx, u.id, u.pos
    FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)
    CROSS JOIN LATERAL unnest(public.custom_test__order(
      ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(s.sec -> 'question_ids') AS x), v_att.seed))
      WITH ORDINALITY AS u(id, pos)
  )
  SELECT array_agg(qs.id ORDER BY qs.sidx, qs.pos) INTO v_ids
  FROM qs
  JOIN public.custom_test__bank(v_test.language, NULL, public.custom_test__question_ids(v_test.sections)) bk
    ON bk.id = qs.id
  WHERE v_which = 'all'
     OR v_att.answers -> qs.id::text ->> 'k' = 'false'
     OR (v_which = 'wrong_or_skipped'
         AND v_att.answers -> qs.id::text ->> 'k' IS NULL
         AND NOT (qs.id::text IN (SELECT jsonb_array_elements_text(coalesce(v_att.breakdown -> 'gone', '[]'::jsonb)))));
  IF coalesce(cardinality(v_ids), 0) = 0 THEN
    RETURN public.custom_test__no('too_few') || jsonb_build_object('available', 0);
  END IF;
  v_ids := v_ids[1:(v_set ->> 'max_questions')::integer];

  -- Never offer the source test for deletion: its graded sitting is what this
  -- build reads, and it would go with the test.
  v_no := public.custom_test__limit(v_uid, v_set, true, v_test.id);
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;

  -- No usable name (none sent, or only invisible characters): a mistakes
  -- name, never the source test's own name, which would read as a copy of it.
  v_name := public.custom_test__unique_name(v_uid, coalesce(
    public.custom_test__clean_name(p_name, 80),
    public.custom_test__clean_name('Mistakes ' || chr(183) || ' ' || v_test.name, 80)));
  INSERT INTO public.custom_tests
    (user_id, name, name_auto, group_name, categories, category_keys, language, recipe, mode, timing,
     total_seconds, sections, question_count, from_attempt, client_token)
  VALUES (
    v_uid, v_name, true, v_test.group_name, v_test.categories, v_test.category_keys, v_test.language,
    jsonb_build_object(
      'scope', v_test.recipe -> 'scope',
      'sections', jsonb_build_array(jsonb_build_object(
        'name', public.custom_test__clean_name(v_name, 40), 'nodes', NULL, 'count', cardinality(v_ids), 'seconds', NULL)),
      'timing', jsonb_build_object('kind', 'none'),
      'mode', v_mode,
      'removed', '[]'::jsonb,
      'quick', NULL,
      'from_test', v_test.id,
      'from_attempt', v_att.id),
    v_mode, 'none', NULL,
    jsonb_build_array(jsonb_build_object(
      'name', public.custom_test__clean_name(v_name, 40), 'seconds', NULL, 'question_ids', to_jsonb(v_ids))),
    cardinality(v_ids), v_att.id, p_client_token)
  RETURNING id INTO v_id;
  PERFORM public.custom_test__count_one(v_uid);

  RETURN public.custom_test__created(v_id, coalesce(p_start, false));
END;
$$;


-- ============================================================
-- 8. Saved tests
-- ============================================================

-- CtList: the caller's tests, most recent activity first. Grades any of
-- their sittings whose clock ran out first, so the list never shows a stale
-- "Resume".
CREATE OR REPLACE FUNCTION public.custom_test_list()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_no jsonb;
  v_set jsonb;
  v_tests jsonb;
  v_count integer;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  PERFORM public.custom_test__file_expired(v_uid, NULL);
  v_set := public.custom_test__settings();

  -- `missing` for the 30 most recent tests is counted here, with one look at
  -- the bank for all their questions together: asking custom_test__summary
  -- for it would plan the bank's query once per test.
  WITH x AS MATERIALIZED (
    SELECT ct AS saved, ct.id, ct.language, ct.sections, ct.question_count,
           row_number() OVER (ORDER BY ct.updated_at DESC, ct.id) AS rn
    FROM public.custom_tests ct
    WHERE ct.user_id = v_uid
  ),
  asked AS MATERIALIZED (
    SELECT x.id AS test_id, x.language, q.id AS qid
    FROM x CROSS JOIN LATERAL unnest(public.custom_test__question_ids(x.sections)) AS q(id)
    WHERE x.rn <= 30
  ),
  still AS (
    SELECT a.test_id, count(*) AS n
    FROM asked a
    JOIN public.custom_test__bank(NULL, NULL, ARRAY(SELECT a2.qid FROM asked a2)) b
      ON b.id = a.qid AND b.language = a.language
    GROUP BY a.test_id
  )
  SELECT coalesce(jsonb_agg(
           public.custom_test__summary(x.saved, false)
           || CASE WHEN x.rn <= 30 THEN jsonb_build_object('missing', x.question_count - coalesce(still.n, 0)) ELSE '{}'::jsonb END
           ORDER BY x.rn), '[]'::jsonb),
         count(*)
    INTO v_tests, v_count
  FROM x
  LEFT JOIN still ON still.test_id = x.id;

  RETURN jsonb_build_object(
    'ok', true,
    'tests', v_tests,
    'count', v_count,
    'today', public.custom_test__today(v_uid),
    'limits', public.custom_test__limits(v_set),
    'sharing', (v_set ->> 'sharing')::boolean,
    'server_now', now());
END;
$$;

-- CtTestDetail: one of the caller's tests, its availability per section, its
-- question ids, its contents by topic and every sitting.
CREATE OR REPLACE FUNCTION public.custom_test_get(p_test_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_no jsonb;
  v_test public.custom_tests;
  v_all uuid[];
  v_by_section jsonb;
  v_ids jsonb;
  v_contents jsonb;
  v_attempts jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = p_test_id AND user_id = v_uid FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  PERFORM public.custom_test__file_expired(v_uid, v_test.id);
  SELECT * INTO v_test FROM public.custom_tests WHERE id = p_test_id;
  v_all := public.custom_test__question_ids(v_test.sections);

  WITH av AS MATERIALIZED (
    SELECT bk.id, bk.subject_id, bk.chapter_id, bk.node_id
    FROM public.custom_test__bank(v_test.language, NULL, v_all) bk
  )
  SELECT
    (SELECT coalesce(jsonb_agg((
              SELECT count(*) FROM jsonb_array_elements_text(s.sec -> 'question_ids') AS x
              WHERE x::uuid IN (SELECT av.id FROM av)) ORDER BY s.o), '[]'::jsonb)
     FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)),
    (SELECT coalesce(jsonb_agg(s.sec -> 'question_ids' ORDER BY s.o), '[]'::jsonb)
     FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('name', z.name, 'n', z.n) ORDER BY z.n DESC, z.name), '[]'::jsonb)
     FROM (
       SELECT coalesce(tp.name, ch.name, sj.name) AS name, count(*) AS n
       FROM av
       LEFT JOIN public.syllabus_nodes sj ON sj.id = av.subject_id
       LEFT JOIN public.syllabus_nodes ch ON ch.id = av.chapter_id
       LEFT JOIN public.syllabus_nodes tp ON tp.id = av.node_id
       WHERE av.subject_id IS NOT NULL
       GROUP BY 1
     ) z)
    INTO v_by_section, v_ids, v_contents;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', ca.id, 'attempt_no', ca.attempt_no, 'mode', ca.mode,
           'started_at', ca.started_at, 'submitted_at', ca.submitted_at,
           'correct', ca.correct, 'wrong', ca.wrong, 'skipped', ca.skipped, 'total', ca.total,
           'time_spent_seconds', ca.time_spent_seconds) ORDER BY ca.started_at DESC, ca.attempt_no DESC), '[]'::jsonb)
    INTO v_attempts
  FROM public.custom_test_attempts ca
  WHERE ca.test_id = v_test.id;

  RETURN public.custom_test__summary(v_test, true) || jsonb_build_object(
    'ok', true,
    'recipe', v_test.recipe,
    'available_by_section', v_by_section,
    'section_question_ids', v_ids,
    'contents', v_contents,
    'attempt_list', v_attempts,
    'sharing', (public.custom_test__settings() ->> 'sharing')::boolean,
    -- The server's clock: a Resume countdown is a deadline minus this, never
    -- minus the phone's own clock.
    'server_now', now());
END;
$$;

-- Rename, or change mode or timing (CtTestPatch). Never the questions.
-- Sittings already begun keep their own snapshot. A rename sets name_auto
-- false; the recipe follows mode and timing, so "same recipe" builds what
-- the test now is.
CREATE OR REPLACE FUNCTION public.custom_test_update(p_test_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_no jsonb;
  v_test public.custom_tests;
  v_set jsonb;
  v_max_s integer;
  v_name text;
  v_mode text;
  v_kind text;
  v_total integer;
  v_secs integer[];
  v_n integer;
  v_sections jsonb;
  v_recipe jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = p_test_id AND user_id = v_uid FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  IF jsonb_typeof(p_patch) IS DISTINCT FROM 'object' THEN
    RETURN public.custom_test__no('bad_request');
  END IF;
  v_set := public.custom_test__settings();
  v_max_s := (v_set ->> 'max_minutes')::integer * 60;

  IF p_patch ? 'name' THEN
    v_name := CASE WHEN jsonb_typeof(p_patch -> 'name') = 'string'
                   THEN public.custom_test__clean_name(p_patch ->> 'name', 80) END;
    IF v_name IS NULL THEN
      RETURN public.custom_test__no('bad_request');
    END IF;
  END IF;

  IF p_patch ? 'mode' THEN
    v_mode := CASE WHEN jsonb_typeof(p_patch -> 'mode') = 'string' THEN p_patch ->> 'mode' END;
    IF v_mode IS NULL OR v_mode NOT IN ('exam', 'practice') THEN
      RETURN public.custom_test__no('bad_request');
    END IF;
  END IF;

  IF p_patch ? 'timing' THEN
    IF jsonb_typeof(p_patch -> 'timing') IS DISTINCT FROM 'object' THEN
      RETURN public.custom_test__no('bad_request');
    END IF;
    v_kind := CASE WHEN jsonb_typeof(p_patch -> 'timing' -> 'kind') = 'string' THEN p_patch -> 'timing' ->> 'kind' END;
    IF v_kind IS NULL OR v_kind NOT IN ('none', 'total', 'sections') THEN
      RETURN public.custom_test__no('bad_request');
    END IF;
    IF v_kind = 'total' THEN
      v_total := public.custom_test__int(p_patch -> 'timing' -> 'seconds');
      IF v_total IS NULL OR v_total < 60 OR v_total > v_max_s THEN
        RETURN public.custom_test__no('bad_request');
      END IF;
    ELSIF v_kind = 'sections' THEN
      v_n := jsonb_array_length(v_test.sections);
      v_secs := public.custom_test__ints(p_patch -> 'timing' -> 'section_seconds', 60, v_max_s, 8);
      IF v_n < 2 OR v_secs IS NULL OR cardinality(v_secs) <> v_n
         OR (SELECT sum(x) FROM unnest(v_secs) AS x) > v_max_s THEN
        RETURN public.custom_test__no('bad_request');
      END IF;
    END IF;
  END IF;

  v_sections := v_test.sections;
  v_recipe := v_test.recipe;
  IF v_kind IS NOT NULL THEN
    SELECT jsonb_agg(s.sec || jsonb_build_object('seconds', CASE WHEN v_kind = 'sections' THEN v_secs[s.o] END)
                     ORDER BY s.o)
      INTO v_sections
    FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o);
    v_recipe := v_recipe || jsonb_build_object(
      'timing', CASE WHEN v_kind = 'total' THEN jsonb_build_object('kind', 'total', 'seconds', v_total)
                     ELSE jsonb_build_object('kind', v_kind) END,
      'sections', coalesce((
        SELECT jsonb_agg(r.sec || jsonb_build_object('seconds', CASE WHEN v_kind = 'sections' THEN v_secs[r.o] END)
                         ORDER BY r.o)
        FROM jsonb_array_elements(v_recipe -> 'sections') WITH ORDINALITY AS r(sec, o)), '[]'::jsonb));
  END IF;
  IF v_mode IS NOT NULL THEN
    v_recipe := v_recipe || jsonb_build_object('mode', v_mode);
  END IF;

  UPDATE public.custom_tests
     SET name = coalesce(v_name, name),
         name_auto = CASE WHEN v_name IS NOT NULL THEN false ELSE name_auto END,
         mode = coalesce(v_mode, mode),
         timing = coalesce(v_kind, timing),
         total_seconds = CASE WHEN v_kind IS NULL THEN total_seconds WHEN v_kind = 'total' THEN v_total END,
         sections = v_sections,
         recipe = v_recipe,
         updated_at = now()
   WHERE id = v_test.id
  RETURNING * INTO v_test;

  RETURN jsonb_build_object('ok', true, 'test', public.custom_test__summary(v_test, true));
END;
$$;

-- Delete one of the caller's tests; its sittings go with it. Another
-- student's id deletes nothing.
CREATE OR REPLACE FUNCTION public.custom_test_delete(p_test_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_n integer;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  DELETE FROM public.custom_tests ct WHERE ct.id = p_test_id AND ct.user_id = auth.uid();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'deleted', v_n);
END;
$$;

-- Delete up to ten of the caller's tests at once (the saved-limit dialog).
CREATE OR REPLACE FUNCTION public.custom_test_delete_many(p_test_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_n integer;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  IF p_test_ids IS NULL OR coalesce(cardinality(p_test_ids), 0) > 10 THEN
    RETURN public.custom_test__no('bad_request');
  END IF;
  DELETE FROM public.custom_tests ct WHERE ct.id = ANY (p_test_ids) AND ct.user_id = auth.uid();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'deleted', v_n);
END;
$$;


-- ============================================================
-- 9. Taking a test
-- ============================================================

-- With p_attempt_id NULL: resume this test's open sitting if its time has
-- not run out, else grade the expired one and begin a new sitting (seed 0
-- the first time, a new order after). With p_attempt_id: that sitting as it
-- stands; `expired` when its clock ran out (it has been graded), the refusal
-- `submitted` when the student submitted it. A test with none of its
-- questions left is refused `too_few`.
CREATE OR REPLACE FUNCTION public.custom_test_start(p_test_id uuid, p_attempt_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  RETURN public.custom_test__start(p_test_id, p_attempt_id);
END;
$$;

-- Merge answers ({question_id: {a, t, m, v}}) into an open sitting and
-- return the clock. Past the clock plus grace: time_up. After submit:
-- submitted.
CREATE OR REPLACE FUNCTION public.custom_test_save(p_attempt_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_test_id uuid;
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_answers jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_test_id := public.custom_test__lock(auth.uid(), p_attempt_id);
  IF v_test_id IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  v_att := public.custom_test__sync(p_attempt_id);
  IF v_att.submitted_at IS NOT NULL THEN
    RETURN public.custom_test__closed(v_att);
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = v_test_id;
  v_answers := public.custom_test__merge(v_att.answers, p_patch, public.custom_test__allowed(v_att, v_test.sections));
  IF v_answers IS DISTINCT FROM v_att.answers THEN
    UPDATE public.custom_test_attempts SET answers = v_answers WHERE id = v_att.id;
  END IF;
  RETURN jsonb_build_object('ok', true) || public.custom_test__clock(v_att);
END;
$$;

-- Sectional timing: save the patch, lock the current section and start the
-- next one's clock now. On the last section: bad_request (submit instead).
-- When the clock has already moved past the section the student meant to
-- leave (during this call, or because this is a repeat of a call that moved
-- it), nothing moves again: the patch is saved where it still may be and the
-- clock comes back.
--
-- p_from_index is the section the screen is leaving. A reply lost on the way
-- back makes the screen send the same call again; without the index, a
-- repeat with an empty patch looks exactly like a new step and would skip a
-- whole section. With it, a call for a section already left moves nothing.
-- It is optional and last, so a caller that does not send it is served as
-- before (a repeat is then recognised only by its patch).
--
-- The first paste of this file had the two-argument version. Left beside
-- this one it would be an overload, and PostgREST cannot choose between two
-- functions that both take p_attempt_id and p_patch, so it goes first.
DROP FUNCTION IF EXISTS public.custom_test_next_section(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.custom_test_next_section(p_attempt_id uuid, p_patch jsonb, p_from_index integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_test_id uuid;
  v_before integer;
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_answers jsonb;
  v_repeat boolean;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_test_id := public.custom_test__lock(auth.uid(), p_attempt_id);
  IF v_test_id IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  SELECT section_index INTO v_before FROM public.custom_test_attempts WHERE id = p_attempt_id;
  v_att := public.custom_test__sync(p_attempt_id);
  IF v_att.submitted_at IS NOT NULL THEN
    RETURN public.custom_test__closed(v_att);
  END IF;
  IF v_att.timing <> 'sections' THEN
    RETURN public.custom_test__no('bad_request');
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = v_test_id;

  IF p_from_index IS NOT NULL THEN
    -- The screen says which section it is leaving: any other is a repeat.
    v_repeat := p_from_index <> v_att.section_index;
  ELSE
    -- No index: a repeat is a patch whose every answer belongs to a section
    -- already behind.
    SELECT count(*) > 0 AND bool_and(k.idx < v_att.section_index)
      INTO v_repeat
    FROM (
      SELECT (s.o - 1)::integer AS idx
      FROM jsonb_each(CASE WHEN jsonb_typeof(p_patch) = 'object' THEN p_patch ELSE '{}'::jsonb END) AS e
      JOIN jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)
        ON (s.sec -> 'question_ids') ? coalesce(public.custom_test__uuid(e.key)::text, '')
    ) k;
  END IF;

  IF v_att.section_index <> v_before OR coalesce(v_repeat, false) THEN
    v_answers := public.custom_test__merge(v_att.answers, p_patch, public.custom_test__allowed(v_att, v_test.sections));
    IF v_answers IS DISTINCT FROM v_att.answers THEN
      UPDATE public.custom_test_attempts SET answers = v_answers WHERE id = v_att.id;
    END IF;
    RETURN jsonb_build_object('ok', true) || public.custom_test__clock(v_att);
  END IF;

  IF v_att.section_index + 1 >= coalesce(cardinality(v_att.section_seconds), 0) THEN
    RETURN public.custom_test__no('bad_request');
  END IF;

  v_answers := public.custom_test__merge(
    v_att.answers, p_patch, public.custom_test__section_ids(v_test.sections, v_att.section_index));
  UPDATE public.custom_test_attempts
     SET answers = v_answers,
         section_index = v_att.section_index + 1,
         section_started_at = now(),
         late_until = NULL
   WHERE id = v_att.id
  RETURNING * INTO v_att;
  RETURN jsonb_build_object('ok', true) || public.custom_test__clock(v_att);
END;
$$;

-- Practice mode: grade one answer now, lock it, and return the verdict with
-- the correct answer and the answer it graded. A repeat for a checked
-- question returns the same verdict and ignores the new answer, so `answer`
-- is the first one: the screen shows that beside the verdict, never an
-- answer nobody graded. Blank: bad_request. A question whose paper has gone:
-- gone.
CREATE OR REPLACE FUNCTION public.custom_test_check(
  p_attempt_id uuid,
  p_question_id uuid,
  p_answer jsonb,
  p_seconds integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_test_id uuid;
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_entry jsonb;
  v_key jsonb;
  v_found boolean;
  v_right boolean;
  v_answer jsonb := public.custom_test__trim_answer(p_answer);
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_test_id := public.custom_test__lock(auth.uid(), p_attempt_id);
  IF v_test_id IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  v_att := public.custom_test__sync(p_attempt_id);
  IF v_att.submitted_at IS NOT NULL THEN
    RETURN public.custom_test__closed(v_att);
  END IF;
  IF v_att.mode <> 'practice' THEN
    RETURN public.custom_test__no('not_practice');
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = v_test_id;
  IF p_question_id IS NULL OR NOT (p_question_id = ANY (public.custom_test__question_ids(v_test.sections))) THEN
    RETURN public.custom_test__no('not_found');
  END IF;

  SELECT k.answer_key, true INTO v_key, v_found
  FROM public.custom_test__keys(v_test.language, ARRAY[p_question_id]) k;

  v_entry := v_att.answers -> p_question_id::text;
  IF v_entry ->> 'x' = 'true' AND jsonb_typeof(v_entry -> 'k') = 'boolean' THEN
    IF NOT coalesce(v_found, false) THEN
      RETURN public.custom_test__no('gone');
    END IF;
    RETURN jsonb_build_object('ok', true, 'correct', (v_entry ->> 'k')::boolean, 'correct_answer', v_key,
                              'answer', v_entry -> 'a');
  END IF;

  IF NOT (p_question_id = ANY (public.custom_test__allowed(v_att, v_test.sections)))
     OR p_answer IS NULL
     OR NOT public.custom_test__answer_ok(p_answer)
     OR NOT public.mock_has_answer(v_answer) THEN
    RETURN public.custom_test__no('bad_request');
  END IF;
  IF NOT coalesce(v_found, false) THEN
    RETURN public.custom_test__no('gone');
  END IF;

  v_right := coalesce(public.grade_mock_answer(v_key, v_answer), false);
  v_entry := coalesce(v_entry, '{}'::jsonb)
             || jsonb_build_object('a', v_answer, 'k', v_right, 'x', true)
             || CASE WHEN p_seconds >= 0 THEN jsonb_build_object('t', least(p_seconds, 86400)) ELSE '{}'::jsonb END;
  UPDATE public.custom_test_attempts
     SET answers = answers || jsonb_build_object(p_question_id::text, v_entry)
   WHERE id = v_att.id;
  RETURN jsonb_build_object('ok', true, 'correct', v_right, 'correct_answer', v_key, 'answer', v_answer);
END;
$$;

-- Merge the last patch if the clock allows, then grade (custom_test__file).
-- Submitting a sitting that is already graded returns its result again.
CREATE OR REPLACE FUNCTION public.custom_test_submit(p_attempt_id uuid, p_patch jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_test_id uuid;
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_answers jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_test_id := public.custom_test__lock(auth.uid(), p_attempt_id);
  IF v_test_id IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  v_att := public.custom_test__sync(p_attempt_id);
  IF v_att.submitted_at IS NULL THEN
    SELECT * INTO v_test FROM public.custom_tests WHERE id = v_test_id;
    v_answers := public.custom_test__merge(v_att.answers, p_patch, public.custom_test__allowed(v_att, v_test.sections));
    IF v_answers IS DISTINCT FROM v_att.answers THEN
      UPDATE public.custom_test_attempts SET answers = v_answers WHERE id = v_att.id;
    END IF;
    PERFORM public.custom_test__file(v_att.id, 'student');
    SELECT * INTO v_att FROM public.custom_test_attempts WHERE id = v_att.id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'attempt_id', v_att.id, 'result', public.custom_test__outcome(v_att));
END;
$$;

-- CtResult: the caller's graded sitting (an expired open one is graded
-- first) with every question in the order it was asked, the answer given,
-- the stored verdict, the correct answer, the topic and the source paper. A
-- question that has left the bank comes back available: false, with no
-- content and no key. An open sitting is not_found: it has no result yet.
CREATE OR REPLACE FUNCTION public.custom_test_result(p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_test_id uuid;
  v_att public.custom_test_attempts;
  v_test public.custom_tests;
  v_all uuid[];
  v_questions jsonb;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_test_id := public.custom_test__lock(auth.uid(), p_attempt_id);
  IF v_test_id IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  v_att := public.custom_test__sync(p_attempt_id);
  IF v_att.submitted_at IS NULL THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = v_test_id;
  v_all := public.custom_test__question_ids(v_test.sections);

  WITH qs AS (
    SELECT (s.o - 1)::integer AS sidx, u.id,
           row_number() OVER (ORDER BY s.o, u.pos) AS num
    FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)
    CROSS JOIN LATERAL unnest(public.custom_test__order(
      ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(s.sec -> 'question_ids') AS x), v_att.seed))
      WITH ORDINALITY AS u(id, pos)
  ),
  cards AS MATERIALIZED (
    SELECT c.id, c.card FROM public.custom_test__cards(v_test.language, v_all) c
  ),
  ky AS MATERIALIZED (
    SELECT k.id, k.answer_key FROM public.custom_test__keys(v_test.language, v_all) k
  ),
  gone AS (
    SELECT x::uuid AS id FROM jsonb_array_elements_text(coalesce(v_att.breakdown -> 'gone', '[]'::jsonb)) AS x
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', qs.id,
           'section_index', qs.sidx,
           'number', qs.num,
           'available', z.ok,
           'question', CASE WHEN z.ok THEN cards.card END,
           'correct_answer', CASE WHEN z.ok THEN ky.answer_key END,
           'answer', CASE
                       WHEN z.entry IS NULL THEN NULL
                       WHEN z.ok THEN z.entry || jsonb_build_object('c', ky.answer_key)
                       ELSE z.entry
                     END,
           'verdict', CASE
                        WHEN gn.id IS NOT NULL THEN 'skipped'
                        WHEN z.entry -> 'k' = 'true'::jsonb THEN 'right'
                        WHEN z.entry -> 'k' = 'false'::jsonb THEN 'wrong'
                        ELSE 'skipped'
                      END
         ) ORDER BY qs.num), '[]'::jsonb)
    INTO v_questions
  FROM qs
  LEFT JOIN cards ON cards.id = qs.id
  LEFT JOIN ky ON ky.id = qs.id
  LEFT JOIN gone gn ON gn.id = qs.id
  CROSS JOIN LATERAL (
    SELECT cards.id IS NOT NULL AND gn.id IS NULL AS ok, v_att.answers -> qs.id::text AS entry
  ) z;

  RETURN jsonb_build_object(
    'ok', true,
    'attempt', jsonb_build_object(
      'id', v_att.id,
      'test_id', v_att.test_id,
      'attempt_no', v_att.attempt_no,
      'mode', v_att.mode,
      'timing', v_att.timing,
      'total_seconds', v_att.total_seconds,
      -- This sitting's own section clocks (the test's may have changed since).
      'section_seconds', to_jsonb(v_att.section_seconds),
      'started_at', v_att.started_at,
      'submitted_at', v_att.submitted_at,
      'filed_by', v_att.filed_by),
    'test', public.custom_test__summary(v_test, false),
    'result', public.custom_test__outcome(v_att),
    'sections', CASE WHEN jsonb_array_length(v_test.sections) > 1
                     THEN coalesce(v_att.breakdown -> 'sections', '[]'::jsonb) ELSE '[]'::jsonb END,
    'topics', coalesce(v_att.breakdown -> 'topics', '[]'::jsonb),
    'questions', v_questions,
    'sharing', (public.custom_test__settings() ->> 'sharing')::boolean);
END;
$$;


-- ============================================================
-- 10. Sharing
-- ============================================================

-- A share code: 10 characters from an alphabet without look-alikes (no 0, 1,
-- i, l, o), drawn from gen_random_uuid() through md5 (no pgcrypto needed).
CREATE OR REPLACE FUNCTION public.custom_test__new_code()
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT string_agg(substr('23456789abcdefghjkmnpqrstuvwxyz', (get_byte(r.bytes, i.n) % 31) + 1, 1), '' ORDER BY i.n)
  FROM (SELECT decode(md5(gen_random_uuid()::text || gen_random_uuid()::text), 'hex') AS bytes) r
  CROSS JOIN generate_series(0, 9) AS i(n)
$$;

-- The sharer as a link shows them: the first word of their full name, else
-- their username, else "A friend". Both go through the name cleaner: a
-- profile can hold a bidi override or a name of zero-width spaces, and this
-- one is shown to whoever holds the link.
CREATE OR REPLACE FUNCTION public.custom_test__first_name(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT left(coalesce(
           public.custom_test__clean_name(split_part(public.custom_test__clean_name(pr.full_name, 200), ' ', 1), 40),
           public.custom_test__clean_name(pr.username, 40),
           'A friend'), 40)
  FROM (SELECT 1) one
  LEFT JOIN public.profiles pr ON pr.id = p_user
$$;

-- Turn a test's share link on (a new code, or the one it has) or off (the
-- code is cleared, so the old link dies; copies already taken stay).
-- Switching on is refused while the admin has sharing off; switching off
-- always works.
CREATE OR REPLACE FUNCTION public.custom_test_share(p_test_id uuid, p_enable boolean)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_no jsonb;
  v_test public.custom_tests;
  v_code text;
  v_try integer := 0;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  IF p_enable IS NULL THEN
    RETURN public.custom_test__no('bad_request');
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE id = p_test_id AND user_id = auth.uid() FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  IF NOT p_enable THEN
    UPDATE public.custom_tests SET share_code = NULL WHERE id = v_test.id;
    RETURN jsonb_build_object('ok', true, 'share_code', NULL);
  END IF;
  IF NOT (public.custom_test__settings() ->> 'sharing')::boolean THEN
    RETURN public.custom_test__no('sharing_off');
  END IF;
  IF v_test.share_code IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'share_code', v_test.share_code);
  END IF;
  WHILE v_try < 5 LOOP
    v_try := v_try + 1;
    v_code := public.custom_test__new_code();
    BEGIN
      UPDATE public.custom_tests SET share_code = v_code WHERE id = v_test.id;
      RETURN jsonb_build_object('ok', true, 'share_code', v_code);
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END LOOP;
  RETURN public.custom_test__no('bad_request');
END;
$$;

-- CtShared: what a share link is, for anyone holding it, signed in or not.
-- Never a question id or text. Dead (unknown or stopped code, or sharing
-- switched off): alive false, with the sharer's name when the row is there.
CREATE OR REPLACE FUNCTION public.custom_test_shared(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_set jsonb := public.custom_test__settings();
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_live boolean;
  v_test public.custom_tests;
  v_mine uuid;
  v_dead jsonb;
BEGIN
  v_live := (v_set ->> 'enabled')::boolean AND (v_set ->> 'sharing')::boolean;
  -- `enabled` tells "the whole feature is paused" from "sharing is paused":
  -- the landing words them differently.
  v_dead := jsonb_build_object(
    'ok', true, 'alive', false, 'enabled', (v_set ->> 'enabled')::boolean, 'sharing', v_live, 'is_owner', false, 'mine', NULL,
    'name', NULL, 'group_name', NULL, 'categories', '[]'::jsonb, 'language', NULL,
    'question_count', 0, 'mode', NULL, 'timing', NULL, 'total_seconds', NULL,
    'sections', '[]'::jsonb, 'shared_by', NULL);
  IF v_code !~ '^[2-9a-hjkmnp-z]{10}$' THEN
    RETURN v_dead;
  END IF;
  SELECT * INTO v_test FROM public.custom_tests WHERE share_code = v_code;
  IF NOT FOUND THEN
    RETURN v_dead;
  END IF;
  IF NOT v_live THEN
    RETURN v_dead || jsonb_build_object('shared_by', public.custom_test__first_name(v_test.user_id));
  END IF;
  IF v_uid IS NOT NULL AND v_uid <> v_test.user_id THEN
    SELECT ct.id INTO v_mine FROM public.custom_tests ct
    WHERE ct.user_id = v_uid AND ct.shared_from = v_test.id
    ORDER BY ct.created_at, ct.id
    LIMIT 1;
  END IF;
  RETURN jsonb_build_object(
    'ok', true,
    'alive', true,
    'enabled', true,
    'sharing', true,
    'is_owner', v_uid IS NOT DISTINCT FROM v_test.user_id,
    'mine', v_mine,
    'name', v_test.name,
    'group_name', v_test.group_name,
    'categories', to_jsonb(v_test.categories),
    'language', v_test.language,
    'question_count', v_test.question_count,
    'mode', v_test.mode,
    'timing', v_test.timing,
    'total_seconds', v_test.total_seconds,
    'sections', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', s.sec ->> 'name', 'count', jsonb_array_length(s.sec -> 'question_ids'))
                       ORDER BY s.o)
      FROM jsonb_array_elements(v_test.sections) WITH ORDINALITY AS s(sec, o)), '[]'::jsonb),
    'shared_by', public.custom_test__first_name(v_test.user_id));
END;
$$;

-- Take a shared test: the student's own copy (same questions, recipe, mode
-- and timing). The owner gets their own test back; a second accept returns
-- the first copy. Free against the daily limit, counted against the saved
-- one. The recipe's from_test and from_attempt name the sharer's own test
-- and sitting (a "practise my mistakes" test names the sitting it came
-- from); they mean nothing to the friend and are none of their business, so
-- the copy does not carry them. shared_from is the copy's lineage.
CREATE OR REPLACE FUNCTION public.custom_test_accept(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_no jsonb;
  v_set jsonb;
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_src public.custom_tests;
  v_id uuid;
BEGIN
  v_no := public.custom_test__gate();
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  v_set := public.custom_test__settings();
  IF NOT (v_set ->> 'sharing')::boolean THEN
    RETURN public.custom_test__no('sharing_off');
  END IF;
  IF v_code !~ '^[2-9a-hjkmnp-z]{10}$' THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  SELECT * INTO v_src FROM public.custom_tests WHERE share_code = v_code;
  IF NOT FOUND THEN
    RETURN public.custom_test__no('not_found');
  END IF;
  IF v_src.user_id = v_uid THEN
    RETURN jsonb_build_object('ok', true, 'id', v_src.id);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('custom_tests:' || v_uid::text, 0));
  SELECT ct.id INTO v_id FROM public.custom_tests ct
  WHERE ct.user_id = v_uid AND ct.shared_from = v_src.id
  ORDER BY ct.created_at, ct.id
  LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'id', v_id);
  END IF;
  v_no := public.custom_test__limit(v_uid, v_set, false, NULL);
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;

  INSERT INTO public.custom_tests
    (user_id, name, name_auto, group_name, categories, category_keys, language, recipe, mode, timing,
     total_seconds, sections, question_count, shared_from, shared_by)
  VALUES (
    v_uid, v_src.name, false, v_src.group_name, v_src.categories, v_src.category_keys, v_src.language,
    v_src.recipe || jsonb_build_object('from_test', NULL, 'from_attempt', NULL),
    v_src.mode, v_src.timing, v_src.total_seconds, v_src.sections, v_src.question_count,
    v_src.id, public.custom_test__first_name(v_src.user_id))
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;


-- ============================================================
-- 11. Admin
-- ============================================================

-- Merge the admin's changes into the settings row and return the settings
-- with every default filled in. Same two-address gate as the rest of the
-- console (exam_groups_admin_gate). Keys it does not know are ignored.
CREATE OR REPLACE FUNCTION public.admin_custom_test_settings_set(p_settings jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_value jsonb;
  v_key text;
  v_lo integer;
  v_hi integer;
  v_n integer;
BEGIN
  PERFORM public.exam_groups_admin_gate();
  IF jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Send the settings as a JSON object.';
  END IF;
  SELECT coalesce((SELECT s.value FROM public.app_settings s WHERE s.key = 'custom_tests'), '{}'::jsonb) INTO v_value;
  IF jsonb_typeof(v_value) IS DISTINCT FROM 'object' THEN
    v_value := '{}'::jsonb;
  END IF;

  FOREACH v_key IN ARRAY ARRAY['enabled', 'sharing'] LOOP
    IF p_settings ? v_key THEN
      IF jsonb_typeof(p_settings -> v_key) IS DISTINCT FROM 'boolean' THEN
        RAISE EXCEPTION '% must be true or false.', v_key;
      END IF;
      v_value := v_value || jsonb_build_object(v_key, p_settings -> v_key);
    END IF;
  END LOOP;

  FOR v_key, v_lo, v_hi IN
    SELECT * FROM (VALUES ('max_questions', 5, 300), ('max_minutes', 5, 600),
                          ('max_tests_per_day', 1, 200), ('max_saved', 5, 500)) AS r(k, lo, hi)
  LOOP
    IF p_settings ? v_key THEN
      v_n := public.custom_test__int(p_settings -> v_key);
      IF v_n IS NULL OR v_n < v_lo OR v_n > v_hi THEN
        RAISE EXCEPTION '% must be a whole number from % to %.', v_key, v_lo, v_hi;
      END IF;
      v_value := v_value || jsonb_build_object(v_key, v_n);
    END IF;
  END LOOP;

  INSERT INTO public.app_settings (key, value, updated_at, updated_by)
  VALUES ('custom_tests', v_value, now(), auth.uid())
  ON CONFLICT (key) DO UPDATE
    SET value = excluded.value,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  RETURN public.custom_test__settings();
END;
$$;

-- CtAdminStats: one line of usage for the console's card.
CREATE OR REPLACE FUNCTION public.admin_custom_test_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.exam_groups_admin_gate();
  RETURN jsonb_build_object(
    'ok', true,
    'tests', (SELECT count(*) FROM public.custom_tests),
    'attempts', (SELECT count(*) FROM public.custom_test_attempts),
    'submitted', (SELECT count(*) FROM public.custom_test_attempts WHERE submitted_at IS NOT NULL),
    'students', (SELECT count(DISTINCT user_id) FROM public.custom_tests),
    'shared', (SELECT count(*) FROM public.custom_tests WHERE share_code IS NOT NULL),
    'last7', jsonb_build_object(
      'tests', (SELECT count(*) FROM public.custom_tests WHERE created_at >= now() - interval '7 days'),
      'attempts', (SELECT count(*) FROM public.custom_test_attempts WHERE started_at >= now() - interval '7 days'),
      'students', (SELECT count(DISTINCT x.uid) FROM (
                     SELECT ct.user_id AS uid FROM public.custom_tests ct WHERE ct.created_at >= now() - interval '7 days'
                     UNION
                     SELECT ca.user_id FROM public.custom_test_attempts ca WHERE ca.started_at >= now() - interval '7 days'
                   ) x)));
END;
$$;


-- ============================================================
-- 12. Grants
-- ============================================================
DO $grants$
DECLARE
  r RECORD;
  v_has_anon BOOLEAN;
  v_has_auth BOOLEAN;
  -- Called only by the functions below, which run as the owner and keep
  -- EXECUTE: no browser role needs them.
  v_internal TEXT[] := ARRAY[
    'custom_test__int', 'custom_test__int_in', 'custom_test__flag', 'custom_test__uuid',
    'custom_test__uuids', 'custom_test__words', 'custom_test__ints', 'custom_test__clean_name',
    'custom_test__settings', 'custom_test__limits', 'custom_test__no', 'custom_test__gate',
    'custom_test__day', 'custom_test__today', 'custom_test__answer_ok', 'custom_test__trim_answer', 'custom_test__entry',
    'custom_test__merge', 'custom_test__question_ids', 'custom_test__section_ids', 'custom_test__order',
    'custom_test__clock', 'custom_test__state', 'custom_test__outcome', 'custom_test__closed',
    'custom_test__bank', 'custom_test__categories', 'custom_test__history', 'custom_test__match',
    'custom_test__cards', 'custom_test__keys', 'custom_test__fingerprints', 'custom_test__scope',
    'custom_test__file', 'custom_test__sync', 'custom_test__lock', 'custom_test__allowed',
    'custom_test__file_expired', 'custom_test__payload', 'custom_test__start', 'custom_test__summary',
    'custom_test__candidates', 'custom_test__limit', 'custom_test__count_one', 'custom_test__unique_name',
    'custom_test__create_input', 'custom_test__draw', 'custom_test__created', 'custom_test__new_code',
    'custom_test__first_name'
  ];
  -- Signed-in callers: the student RPCs (each checks the account type
  -- inside) and the two admin RPCs (each checks the admin address inside).
  v_authed TEXT[] := ARRAY[
    'custom_test_tree', 'custom_test_questions', 'custom_test_create', 'custom_test_create_from_attempt',
    'custom_test_list', 'custom_test_get', 'custom_test_update', 'custom_test_delete',
    'custom_test_delete_many', 'custom_test_start', 'custom_test_save', 'custom_test_next_section',
    'custom_test_check', 'custom_test_submit', 'custom_test_result', 'custom_test_share',
    'custom_test_accept', 'admin_custom_test_settings_set', 'admin_custom_test_stats'
  ];
  -- Also anon: the bank's counts for the guest hub, and what a share link is.
  v_public TEXT[] := ARRAY['custom_test_bank', 'custom_test_shared'];
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          INTO v_has_anon;
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO v_has_auth;
  FOR r IN
    SELECT p.proname,
           pg_get_function_identity_arguments(p.oid) AS args,
           p.proname = ANY(v_internal) AS internal,
           p.proname = ANY(v_public) AS anon_too
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(v_internal || v_authed || v_public)
  LOOP
    -- One REVOKE naming every role that holds the grant on Supabase (the
    -- house rule since 20260850000000), then EXECUTE handed back where it is
    -- meant to be. A database without the Supabase roles keeps its grants.
    IF v_has_anon AND v_has_auth THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', r.proname, r.args);
      IF NOT r.internal THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated', r.proname, r.args);
      END IF;
      IF r.anon_too THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO anon', r.proname, r.args);
      END IF;
    ELSE
      RAISE NOTICE 'custom tests: roles anon/authenticated not found, grants on % left as they are', r.proname;
    END IF;
  END LOOP;
END
$grants$;


-- ============================================================
-- 13. Self-check: the pieces the app relies on are really there
-- ============================================================
DO $check$
DECLARE
  r RECORD;
  v_t TEXT;
  v_wrong TEXT[] := ARRAY[]::TEXT[];
  v_internal TEXT[] := ARRAY[
    'custom_test__int', 'custom_test__int_in', 'custom_test__flag', 'custom_test__uuid',
    'custom_test__uuids', 'custom_test__words', 'custom_test__ints', 'custom_test__clean_name',
    'custom_test__settings', 'custom_test__limits', 'custom_test__no', 'custom_test__gate',
    'custom_test__day', 'custom_test__today', 'custom_test__answer_ok', 'custom_test__trim_answer', 'custom_test__entry',
    'custom_test__merge', 'custom_test__question_ids', 'custom_test__section_ids', 'custom_test__order',
    'custom_test__clock', 'custom_test__state', 'custom_test__outcome', 'custom_test__closed',
    'custom_test__bank', 'custom_test__categories', 'custom_test__history', 'custom_test__match',
    'custom_test__cards', 'custom_test__keys', 'custom_test__fingerprints', 'custom_test__scope',
    'custom_test__file', 'custom_test__sync', 'custom_test__lock', 'custom_test__allowed',
    'custom_test__file_expired', 'custom_test__payload', 'custom_test__start', 'custom_test__summary',
    'custom_test__candidates', 'custom_test__limit', 'custom_test__count_one', 'custom_test__unique_name',
    'custom_test__create_input', 'custom_test__draw', 'custom_test__created', 'custom_test__new_code',
    'custom_test__first_name'
  ];
  v_authed TEXT[] := ARRAY[
    'custom_test_tree', 'custom_test_questions', 'custom_test_create', 'custom_test_create_from_attempt',
    'custom_test_list', 'custom_test_get', 'custom_test_update', 'custom_test_delete',
    'custom_test_delete_many', 'custom_test_start', 'custom_test_save', 'custom_test_next_section',
    'custom_test_check', 'custom_test_submit', 'custom_test_result', 'custom_test_share',
    'custom_test_accept', 'admin_custom_test_settings_set', 'admin_custom_test_stats'
  ];
  v_public TEXT[] := ARRAY['custom_test_bank', 'custom_test_shared'];
  v_roles BOOLEAN;
  v_claims TEXT;
BEGIN
  FOREACH v_t IN ARRAY v_internal || v_authed || v_public LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = v_t) <> 1 THEN
      v_wrong := v_wrong || format('%s is missing or overloaded', v_t);
    END IF;
  END LOOP;
  -- A function named like these but on none of the lists was never revoked,
  -- so it keeps Supabase's default EXECUTE for anon: an older paste's helper,
  -- or one added to the file and not to the lists.
  FOR r IN
    SELECT DISTINCT p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname LIKE 'custom\_test%' OR p.proname LIKE 'admin\_custom\_test%')
      AND NOT (p.proname = ANY (v_internal || v_authed || v_public))
  LOOP
    v_wrong := v_wrong || format('%s is not locked down by this file: list it or drop it', r.proname);
  END LOOP;

  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
    INTO v_roles;
  IF v_roles THEN
    FOR r IN
      SELECT p.oid AS fnoid, p.proname
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = ANY(v_internal || v_authed || v_public)
    LOOP
      IF has_function_privilege('anon', r.fnoid, 'EXECUTE') IS DISTINCT FROM (r.proname = ANY(v_public)) THEN
        v_wrong := v_wrong || format('anon EXECUTE on %s is wrong', r.proname);
      END IF;
      IF has_function_privilege('authenticated', r.fnoid, 'EXECUTE') IS DISTINCT FROM NOT (r.proname = ANY(v_internal)) THEN
        v_wrong := v_wrong || format('authenticated EXECUTE on %s is wrong', r.proname);
      END IF;
    END LOOP;
  END IF;

  FOREACH v_t IN ARRAY ARRAY['custom_tests', 'custom_test_attempts', 'custom_test_quota'] LOOP
    IF to_regclass('public.' || v_t) IS NULL THEN
      v_wrong := v_wrong || format('table %s is missing', v_t);
      CONTINUE;
    END IF;
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.' || v_t)) THEN
      v_wrong := v_wrong || format('%s has row level security off', v_t);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_t AND cmd = 'SELECT') THEN
      v_wrong := v_wrong || format('%s has no SELECT policy', v_t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_t AND cmd <> 'SELECT') THEN
      v_wrong := v_wrong || format('%s has a write policy: writes go through the functions', v_t);
    END IF;
    IF v_roles THEN
      IF has_table_privilege('anon', 'public.' || v_t, 'SELECT')
         OR has_table_privilege('anon', 'public.' || v_t, 'INSERT') THEN
        v_wrong := v_wrong || format('anon can reach %s', v_t);
      END IF;
      IF has_table_privilege('authenticated', 'public.' || v_t, 'INSERT')
         OR has_table_privilege('authenticated', 'public.' || v_t, 'UPDATE')
         OR has_table_privilege('authenticated', 'public.' || v_t, 'DELETE')
         OR has_table_privilege('authenticated', 'public.' || v_t, 'TRUNCATE') THEN
        v_wrong := v_wrong || format('a browser can write %s directly', v_t);
      END IF;
      IF NOT has_table_privilege('authenticated', 'public.' || v_t, 'SELECT') THEN
        v_wrong := v_wrong || format('students cannot read their own %s', v_t);
      END IF;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.app_settings WHERE key = 'custom_tests') THEN
    v_wrong := v_wrong || 'the custom_tests settings row is missing: the app would show no entry point'::text;
  END IF;

  -- The input guards every function leans on, executed.
  IF public.custom_test__uuid('not-a-uuid') IS NOT NULL
     OR public.custom_test__uuids('["x"]'::jsonb, 10, true) IS NOT NULL
     OR public.custom_test__entry('{"a": "1", "k": true, "x": true}'::jsonb) <> '{"a": "1"}'::jsonb
     OR public.custom_test__clean_name(chr(8203) || chr(8238) || chr(12644), 80) IS NOT NULL
     OR public.custom_test__clean_name('A' || chr(8238) || chr(9) || 'b', 80) IS DISTINCT FROM 'A b'
     OR public.custom_test__new_code() !~ '^[2-9a-hjkmnp-z]{10}$'
     OR (public.custom_test__settings() ->> 'max_questions') IS NULL THEN
    v_wrong := v_wrong || 'an input guard does not behave'::text;
  END IF;

  -- The gate, run with a token whose account does not exist: refused as
  -- signed out (28000). Every student call reads auth.users here, so a
  -- database where this file's owner cannot read it fails the paste now,
  -- loudly, instead of every student's first call later. The token is local
  -- to this paste and put back straight after.
  v_claims := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims',
            jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.custom_test__gate();
    v_wrong := v_wrong || 'the gate let in a token whose account does not exist'::text;
  EXCEPTION WHEN invalid_authorization_specification THEN
    NULL;
  END;
  PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  IF cardinality(v_wrong) > 0 THEN
    RAISE EXCEPTION 'custom tests: %', array_to_string(v_wrong, '; ');
  END IF;

  RAISE NOTICE 'custom tests: % functions, 3 tables, settings row in place',
    cardinality(v_internal || v_authed || v_public);
END
$check$;

-- PostgREST caches the schema; without this the new functions answer
-- PGRST202 until the cache happens to refresh.
NOTIFY pgrst, 'reload schema';
