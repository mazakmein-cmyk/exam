-- ============================================================
-- QUESTION TOPICS — THE SCHEDULER
--
-- WHAT THIS ADDS
-- The clock that makes tagging happen without anybody clicking anything. Once a
-- minute pg_cron runs topic_tagger_tick(), which queues any untagged question
-- that is not queued yet and, if something is due, asks the topic-tagger edge
-- function to do a run (pg_net posts to it; the function answers at once and
-- works in the background).
--
-- WHY IT IS A SEPARATE FILE
-- It needs two extensions. If either cannot be created on a project, this paste
-- fails — and it must not be able to take the schema (20261129000000) down with
-- it. Until this file is pasted everything else already works: questions queue
-- on the first run, and the admin console's "Run now" tags them by hand.
--
-- WHAT A TICK COSTS
-- When nothing is due: one anti-join over the untagged-questions index and one
-- index probe of the queue, then it stops — no HTTP call, no row written. When
-- something is due: one INSERT into pg_net's request queue. The run itself
-- happens in the edge function, not in the database.
--
-- pg_cron keeps a row per job run forever, and this job runs 1,440 times a day,
-- so a second job trims cron.job_run_details to three days.
--
-- Requires (apply first): 20261129000000_question_topics.sql.
-- Idempotent: safe to re-run. Re-pasting replaces both jobs, it never doubles them.
-- ============================================================

DO $$
BEGIN
  IF to_regclass('public.topic_tagger_state') IS NULL
     OR to_regprocedure('public.topic_tagger_reconcile(integer)') IS NULL THEN
    RAISE EXCEPTION 'apply 20261129000000_question_topics.sql first — the scheduler drives what that file installs';
  END IF;
END $$;


-- ▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼
-- THE ONE SETTING IN THIS FILE: where the scheduler posts.
--
-- It must be the topic-tagger function of THIS database's own project — the
-- project named in .env (VITE_SUPABASE_URL). Careful: supabase/config.toml
-- names a DIFFERENT project; do not copy the ref from there.
--
-- A wrong address does not raise anywhere. It shows up in the admin console,
-- Topics > Overview, as "scheduler reaches the function" failing with the
-- status the wrong address answered (404 for a project without the function,
-- or a connection error for a ref that does not exist).
-- ▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲
UPDATE public.topic_tagger_state
   SET function_url = 'https://dwqlxyvrlrwzjwmjiost.supabase.co/functions/v1/topic-tagger',
       updated_at = now()
 WHERE id;


-- ============================================================
-- 1. The extensions
-- ============================================================
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;


-- ============================================================
-- 2. topic_tagger_tick — what the scheduler runs every minute
--
--   idle      nothing is due                      (the common case; nothing sent)
--   disabled  the admin switched tagging off
--   running   a run still holds the lease
--   paused    the worker paused itself; the reason is in the state row
--   no_url    function_url is not set
--   error     the tick itself failed; the message is returned and also written
--             to the run log, where the admin console shows it
--
-- Everything after the reconcile is inside one block that cannot raise: a cron
-- job that raises every minute fills cron.job_run_details with noise and tells
-- nobody anything. A failed tick is recorded as a run instead — at most one row
-- per half hour, so a broken link does not flood the log either.
-- ============================================================
CREATE OR REPLACE FUNCTION public.topic_tagger_tick()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state   public.topic_tagger_state%ROWTYPE;
  v_request bigint;
  v_error   text;
BEGIN
  PERFORM public.topic_tagger_reconcile(500);

  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM public.question_topic_queue k WHERE k.next_attempt_at <= now()
    ) THEN
      RETURN jsonb_build_object('fired', false, 'reason', 'idle');
    END IF;

    SELECT * INTO v_state FROM public.topic_tagger_state s WHERE s.id;
    IF NOT FOUND OR NOT v_state.enabled THEN
      RETURN jsonb_build_object('fired', false, 'reason', 'disabled');
    END IF;
    IF v_state.running_until IS NOT NULL AND v_state.running_until > now() THEN
      RETURN jsonb_build_object('fired', false, 'reason', 'running');
    END IF;
    IF v_state.paused_until IS NOT NULL AND v_state.paused_until > now() THEN
      RETURN jsonb_build_object('fired', false, 'reason', 'paused');
    END IF;
    IF coalesce(btrim(v_state.function_url), '') = '' THEN
      RETURN jsonb_build_object('fired', false, 'reason', 'no_url');
    END IF;

    SELECT net.http_post(
             url := v_state.function_url,
             headers := jsonb_build_object(
               'Content-Type', 'application/json',
               'x-tagger-secret', v_state.secret),
             body := jsonb_build_object('action', 'tick'),
             timeout_milliseconds := 10000)
      INTO v_request;

    UPDATE public.topic_tagger_state s
       SET last_request_id = v_request,
           last_tick_at = now(),
           updated_at = now()
     WHERE s.id;

    DELETE FROM public.topic_tagger_runs r
     WHERE r.started_at < now() - interval '14 days';

    RETURN jsonb_build_object('fired', true, 'request_id', v_request);
  EXCEPTION WHEN OTHERS THEN
    v_error := left(SQLERRM, 500);
  END;

  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM public.topic_tagger_runs r
      WHERE r.trigger = 'scheduler'
        AND r.started_at > now() - interval '30 minutes'
    ) THEN
      INSERT INTO public.topic_tagger_runs (trigger, finished_at, error)
      VALUES ('scheduler', now(), 'the scheduler tick failed: ' || v_error);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object('fired', false, 'reason', 'error', 'error', v_error);
END;
$$;

COMMENT ON FUNCTION public.topic_tagger_tick() IS
  'Run every minute by pg_cron: queue untagged questions, and if any are due ask the topic-tagger edge function for a run. Never raises; returns why it did or did not fire.';

-- pg_cron runs the job as the role that scheduled it (postgres, the owner), so
-- no browser role needs this — and an open tick would let anyone make the
-- database call the function at will.
REVOKE ALL ON FUNCTION public.topic_tagger_tick() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.topic_tagger_tick() TO service_role;


-- ============================================================
-- 3. The two jobs
--
-- Unscheduled by name first, and only when present: cron.unschedule raises on a
-- name it does not know, and older pg_cron versions add a second job instead of
-- replacing one with the same name.
-- ============================================================
DO $jobs$
BEGIN
  PERFORM cron.unschedule(j.jobname)
  FROM cron.job j
  WHERE j.jobname IN ('topic-tagger-tick', 'topic-tagger-housekeeping');

  PERFORM cron.schedule(
    'topic-tagger-tick',
    '* * * * *',
    'SELECT public.topic_tagger_tick()');

  PERFORM cron.schedule(
    'topic-tagger-housekeeping',
    '17 3 * * *',
    'DELETE FROM cron.job_run_details WHERE end_time < now() - interval ''3 days''');
END $jobs$;


NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 4. Prove the paste worked — by RUNNING the tick
--
-- The tick is called for real, inside a block that is always rolled back (it
-- ends by raising a private error its own handler swallows). So the paste shows
-- what the first tick WILL do — and fails here, with the reason, if the tick
-- cannot run — without queueing anything or calling the function early. One
-- minute later pg_cron does it for real.
--
-- The trial tick stops BEFORE its HTTP call whenever nothing is due, a run
-- holds the lease, or the worker has paused itself — the likely state right
-- after "Run now". So pg_net is also called here directly, with the tick's own
-- argument names: a missing extension, a changed signature or a missing
-- privilege fails the paste instead of surfacing as a quiet line in the run log
-- half an hour later. It is undone with the rest; pg_net only ever sends what
-- was committed.
-- ============================================================
DO $check$
DECLARE
  v_jobs int;
  v_tick jsonb;
  v_url  text;
BEGIN
  SELECT count(*) INTO v_jobs
  FROM cron.job j
  WHERE (j.jobname = 'topic-tagger-tick'
         AND j.schedule = '* * * * *'
         AND j.command = 'SELECT public.topic_tagger_tick()')
     OR (j.jobname = 'topic-tagger-housekeeping' AND j.schedule = '17 3 * * *');
  IF v_jobs <> 2 THEN
    RAISE EXCEPTION 'expected the two topic-tagger jobs in cron.job, found %', v_jobs;
  END IF;
  IF (SELECT count(*) FROM cron.job j
      WHERE j.jobname IN ('topic-tagger-tick', 'topic-tagger-housekeeping')) <> 2 THEN
    RAISE EXCEPTION 'a topic-tagger job is scheduled twice — re-pasting must replace, not add';
  END IF;

  IF has_function_privilege('anon', 'public.topic_tagger_tick()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.topic_tagger_tick()', 'EXECUTE') THEN
    RAISE EXCEPTION 'topic_tagger_tick is callable from a browser';
  END IF;

  SELECT s.function_url INTO v_url FROM public.topic_tagger_state s WHERE s.id;
  IF v_url IS NULL OR v_url NOT LIKE 'https://%/functions/v1/topic-tagger' THEN
    RAISE EXCEPTION 'topic_tagger_state.function_url is not a topic-tagger function address: %', v_url;
  END IF;

  BEGIN
    v_tick := public.topic_tagger_tick();
    PERFORM net.http_post(
              url := v_url,
              headers := jsonb_build_object('Content-Type', 'application/json'),
              body := '{}'::jsonb,
              timeout_milliseconds := 1000);
    RAISE EXCEPTION USING ERRCODE = 'QT002', MESSAGE = 'topic-tagger cron self-check: undoing the trial tick';
  EXCEPTION WHEN SQLSTATE 'QT002' THEN
    NULL;
  END;

  IF v_tick IS NULL OR v_tick ->> 'reason' = 'error' THEN
    RAISE EXCEPTION 'topic_tagger_tick cannot run: %', coalesce(v_tick ->> 'error', 'it returned nothing');
  END IF;

  RAISE NOTICE 'topic tagger scheduler installed: ticking every minute at %; a trial tick said % and, with a trial pg_net call, was rolled back', v_url, v_tick;
END $check$;
