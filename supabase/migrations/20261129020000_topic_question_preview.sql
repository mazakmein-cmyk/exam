-- ============================================================
-- QUESTION TOPICS — THE QUESTIONS BEHIND AN ENTRY
--
-- WHAT THIS ADDS
-- One read-only admin function, admin_topic_questions. The admin console's
-- Topics tab calls it from its eye buttons to show questions whole — passage,
-- images, text, options and the answer key — where the review queue carries
-- only a 240-character plain-text sample, cut mid-word:
--
--   p_node          a syllabus entry: the questions tagged with it or with
--                   anything under it (a chapter's preview spans its topics)
--   p_question_ids  or exactly these questions, tagged or not (the
--                   needs-attention list). Wins when both are given.
--
-- Newest first, one per bilingual pair (the English twin when there is one;
-- twins are the rows of one exam that share question_group_id, the rule
-- question_topic_assign uses), at most p_limit of them (default 12, ceiling
-- 50). The answer is one jsonb value:
--
--   { "total":     rows matched, twins included (the figure the queue shows),
--     "pairs":     questions once twins are folded together,
--     "questions": [ { id, q_no, text, answer_type, options, correct_answer,
--                      image_url, image_urls, option_image_urls,
--                      topic_id, topic_name, topic_source, versions,
--                      exam_id, exam_name, exam_category, is_published,
--                      section_name, language, created_at }, … ] }
--
-- WHAT A CALL COSTS
-- Nothing until an admin presses an eye. Then one walk of the entry's subtree
-- (idx_syllabus_nodes_parent), one probe per entry into idx_pq_topic, and a
-- sort of what matched. It is on no student's or creator's path.
--
-- WHY IT IS A SEPARATE FILE
-- 20261129000000 is already applied; this adds one function and changes
-- nothing else. Until it is pasted the eye buttons say so, and the review
-- queue still shows its sample.
--
-- Requires (apply first): 20261129000000_question_topics.sql.
-- Idempotent: safe to re-run.
-- ============================================================

DO $$
BEGIN
  IF to_regprocedure('public.syllabus_subtree_ids(uuid)') IS NULL
     OR to_regclass('public.syllabus_nodes') IS NULL THEN
    RAISE EXCEPTION 'apply 20261129000000_question_topics.sql first — this file reads the syllabus it installs';
  END IF;
END $$;


-- ============================================================
-- 1. The function
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_topic_questions(
  p_node uuid DEFAULT NULL,
  p_question_ids uuid[] DEFAULT NULL,
  p_limit int DEFAULT 12
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit  int := GREATEST(1, LEAST(coalesce(p_limit, 12), 50));
  v_topics uuid[];
  v_out    jsonb;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  IF p_question_ids IS NULL THEN
    IF p_node IS NULL THEN
      RAISE EXCEPTION 'NOTHING_TO_SHOW: name an entry or a list of questions.';
    END IF;
    v_topics := public.syllabus_subtree_ids(p_node);
  END IF;

  WITH hits AS (
    SELECT q.id, q.q_no, q.text, q.answer_type, q.options, q.correct_answer,
           q.image_url, q.image_urls, q.option_image_urls,
           q.topic_id, q.topic_source, q.created_at,
           s.exam_id, s.name AS section_name, s.language,
           e.name AS exam_name, e.exam_category, e.is_published,
           -- parsed_questions.question_group_id is TEXT (20260511000000)
           coalesce(q.question_group_id, q.id::text) AS pair_key
    FROM public.parsed_questions q
    JOIN public.sections s ON s.id = q.section_id
    JOIN public.exams e ON e.id = s.exam_id
    WHERE (p_question_ids IS NOT NULL AND q.id = ANY(p_question_ids))
       OR (p_question_ids IS NULL AND q.topic_id = ANY(v_topics))
  ),
  pairs AS (
    -- The window runs before DISTINCT ON, so it still sees every twin.
    SELECT DISTINCT ON (h.exam_id, h.pair_key)
           h.*,
           count(*) OVER (PARTITION BY h.exam_id, h.pair_key) AS versions
    FROM hits h
    ORDER BY h.exam_id, h.pair_key, (h.language = 'en') DESC, h.created_at DESC, h.id
  ),
  shown AS (
    SELECT p.* FROM pairs p ORDER BY p.created_at DESC, p.id LIMIT v_limit
  )
  SELECT jsonb_build_object(
           'total', (SELECT count(*) FROM hits),
           'pairs', (SELECT count(*) FROM pairs),
           'questions', coalesce((
             SELECT jsonb_agg(
                      jsonb_build_object(
                        'id', sh.id,
                        'q_no', sh.q_no,
                        'text', sh.text,
                        'answer_type', sh.answer_type,
                        'options', sh.options,
                        'correct_answer', sh.correct_answer,
                        'image_url', sh.image_url,
                        'image_urls', to_jsonb(coalesce(sh.image_urls, ARRAY[]::text[])),
                        'option_image_urls', sh.option_image_urls,
                        'topic_id', sh.topic_id,
                        'topic_name', t.name,
                        'topic_source', sh.topic_source,
                        'versions', sh.versions,
                        'exam_id', sh.exam_id,
                        'exam_name', sh.exam_name,
                        'exam_category', sh.exam_category,
                        'is_published', sh.is_published,
                        'section_name', sh.section_name,
                        'language', sh.language,
                        'created_at', sh.created_at)
                      ORDER BY sh.created_at DESC, sh.id)
             FROM shown sh
             LEFT JOIN public.syllabus_nodes t ON t.id = sh.topic_id
           ), '[]'::jsonb))
    INTO v_out;

  RETURN v_out;
END;
$$;


-- ============================================================
-- 2. Who may call it
--
-- The rule of 20261129000000 section 13 for everything the admin console
-- calls: closed to PUBLIC and anon (a Supabase project grants EXECUTE on new
-- functions to anon and authenticated directly, so naming PUBLIC alone removes
-- nothing); signed-in users keep EXECUTE and the function turns away everyone
-- but the admins.
-- ============================================================
REVOKE ALL ON FUNCTION public.admin_topic_questions(uuid, uuid[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_topic_questions(uuid, uuid[], integer) TO authenticated, service_role;

-- Without this the new function answers 404 until PostgREST refreshes its
-- cache on its own.
NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 3. Prove the paste worked — by RUNNING it
--
-- Called as an admin (both modes) and as somebody else, inside a block that
-- always rolls back, taking the JWT claims it borrows with it. Then the
-- privileges, in both directions.
-- ============================================================
DO $check$
DECLARE
  v_sig text := 'public.admin_topic_questions(uuid, uuid[], integer)';
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims',
              jsonb_build_object('email', 'admin@mocksetu.in', 'role', 'authenticated')::text, true);
    IF (public.admin_topic_questions(gen_random_uuid(), NULL, 3) ->> 'total')::int <> 0 THEN
      RAISE EXCEPTION 'admin_topic_questions found questions under an entry that does not exist';
    END IF;
    IF jsonb_array_length(public.admin_topic_questions(NULL, ARRAY[gen_random_uuid()], 3) -> 'questions') <> 0 THEN
      RAISE EXCEPTION 'admin_topic_questions returned a question that does not exist';
    END IF;

    PERFORM set_config('request.jwt.claims',
              jsonb_build_object('email', 'someone@example.com', 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM public.admin_topic_questions(gen_random_uuid(), NULL, 1);
      RAISE EXCEPTION 'admin_topic_questions let a non-admin through';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'Access Denied:%' THEN
        RAISE;
      END IF;
    END;

    RAISE EXCEPTION USING ERRCODE = 'QT002', MESSAGE = 'topic question preview self-check: undoing the probe';
  EXCEPTION WHEN SQLSTATE 'QT002' THEN
    NULL;
  END;

  IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
    RAISE EXCEPTION 'admin_topic_questions is still reachable from a browser that has not signed in';
  END IF;
  IF NOT has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
    RAISE EXCEPTION 'admin_topic_questions lost its grant — the eye buttons would be refused';
  END IF;

  RAISE NOTICE 'topic question preview installed: admin_topic_questions runs, turns away non-admins, and is closed to anon';
END $check$;
