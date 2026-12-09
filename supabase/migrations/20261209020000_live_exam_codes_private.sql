-- ============================================================
-- 20261209020000_live_exam_codes_private.sql
--
-- LIVE EXAMS: THE JOIN CODE IS A REAL SECRET AGAIN
--
-- !!! PASTE ONLY AFTER THE WEBSITE UPDATE THAT ASKS get_live_exam_by_share_code
-- !!! IS LIVE. The website before it finds an exam by reading live_exams
-- !!! directly; after this file, a student who is not yet in the session can
-- !!! no longer do that, so that website could not open any join link.
-- !!! (The new website works with or without this file.)
--
-- WHAT WAS OPEN
-- "Anyone can view joinable live exams" let every visitor, signed in or not,
-- list every published, live and ended live exam WITH its share_code. The code
-- is the invitation: whoever holds it joins. So anyone could list a coaching
-- centre's private session, join it, see its questions as they are played and
-- sit on its leaderboard. Two views made it worse: live_questions_student and
-- live_participants_public run as their owner, so any signed-in account could
-- read the played questions and the standings of EVERY session, and through
-- them every session's id (enough to join without the code).
--
-- THE FIX (owner's decision, 2026-12-09)
--   1. live_exams: a session is visible to its creator (unchanged) and to the
--      people in it. Nobody can list the others.
--   2. get_live_exam_by_share_code(code): the one way to find a session you
--      are not in yet, by its exact code, the way every student joins (the
--      code box and the /live/<code> link). Drafts stay invisible.
--   3. The join itself is unchanged: a student account joins a published or
--      live session by inserting its own participant row. That rule now asks a
--      helper instead of reading live_exams, which the student cannot see yet.
--   4. live_questions_student and live_participants_public answer only the
--      session's creator and the people in it. Everything else in them is
--      exactly as before.
-- live_sections needs nothing: its rule reads live_exams, so it narrows with it.
--
-- COST: one indexed lookup (live_participants is unique on live_exam_id,
-- user_id) per session read, in the views and the policy. No new polling.
-- Paste order: AFTER the website update (see the top). It touches nothing
-- 20261206000000_security_hardening.sql protects; the read-only check in
-- docs/security-hardening.md stays all PASS. Idempotent: safe to re-run.
-- ============================================================

-- 1. Helpers. SECURITY DEFINER so a policy on live_exams can ask about
--    live_participants without the two tables' policies calling each other.
CREATE OR REPLACE FUNCTION public.live_is_member(p_live_exam_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.live_participants
     WHERE live_exam_id = p_live_exam_id AND user_id = auth.uid()
  );
$$;
REVOKE EXECUTE ON FUNCTION public.live_is_member(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.live_is_member(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.live_exam_joinable(p_live_exam_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.live_exams
     WHERE id = p_live_exam_id AND status IN ('published', 'live')
  );
$$;
REVOKE EXECUTE ON FUNCTION public.live_exam_joinable(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.live_exam_joinable(UUID) TO authenticated;

-- 2. The lookup by code. Signed-out visitors may ask too: the code box sits on
--    pages they can open, and a hit sends them to sign in first.
CREATE OR REPLACE FUNCTION public.get_live_exam_by_share_code(p_code TEXT)
RETURNS SETOF public.live_exams
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
    FROM public.live_exams
   WHERE share_code = upper(btrim(p_code))
     AND status IN ('published', 'live', 'ended')
   LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.get_live_exam_by_share_code(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_live_exam_by_share_code(TEXT) TO anon, authenticated;

-- 3. live_exams: the creator (their own ALL policy, unchanged) and the room.
DROP POLICY IF EXISTS "Anyone can view joinable live exams" ON public.live_exams;
DROP POLICY IF EXISTS "Room members can view their live exam" ON public.live_exams;
CREATE POLICY "Room members can view their live exam"
  ON public.live_exams FOR SELECT TO authenticated
  USING (status IN ('published', 'live', 'ended') AND public.live_is_member(id));

-- 4. The join rule, as before, without reading live_exams.
DROP POLICY IF EXISTS "Authenticated users can join live exams" ON public.live_participants;
CREATE POLICY "Authenticated users can join live exams"
  ON public.live_participants FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (auth.jwt() -> 'user_metadata' ->> 'user_type') = 'student'
    AND public.live_exam_joinable(live_exam_id)
  );

-- 5. The two views, from 20260844000000 and 20260834000000, each with one
--    added condition: the caller created the session or is in it.
CREATE OR REPLACE VIEW public.live_questions_student AS
SELECT
  q.id,
  q.live_section_id,
  q.q_no,
  q.text,
  q.options,
  q.answer_type,
  q.time_seconds,
  q.image_url,
  q.image_urls,
  q.question_group_id,
  q.global_index,
  q.section_label,
  q.created_at,
  q.option_image_urls
FROM (
  SELECT
    lq.*,
    le.status  AS exam_status,
    le.current_question_index AS cursor,
    (ROW_NUMBER() OVER (
       PARTITION BY ls.live_exam_id, ls.language
       ORDER BY lq.global_index, lq.q_no, lq.id
     ) - 1) AS ordinal
  FROM public.live_questions lq
  JOIN public.live_sections ls ON ls.id = lq.live_section_id
  JOIN public.live_exams le ON le.id = ls.live_exam_id
  WHERE le.status IN ('published', 'live', 'ended')
    AND (
      le.user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.live_participants me
                  WHERE me.live_exam_id = le.id AND me.user_id = auth.uid())
    )
) q
WHERE
  -- Once the session is over there is nothing left to protect, and the review
  -- screen needs the whole paper.
  q.exam_status = 'ended'
  -- Otherwise only up to the question being played. A published-but-not-started
  -- exam sits at -1 and returns nothing, which is the point: the link is shared
  -- before the session opens.
  OR q.ordinal <= q.cursor;

REVOKE ALL ON public.live_questions_student FROM anon;
GRANT SELECT ON public.live_questions_student TO authenticated;

CREATE OR REPLACE VIEW public.live_participants_public AS
WITH ranked AS (
  SELECT
    lp.id,
    lp.live_exam_id,
    lp.user_id,
    lp.display_name,
    lp.joined_at,
    lp.is_active,
    lp.total_correct,
    lp.total_answered,
    lp.total_time_ms,
    lp.rank,
    (ROW_NUMBER() OVER (
       PARTITION BY lp.live_exam_id
       ORDER BY lp.joined_at, lp.id
     ) - 1)::INTEGER AS anon_ordinal
  FROM public.live_participants lp
)
SELECT
  r.id,
  r.live_exam_id,
  -- The caller always sees their own id; under privacy mode nobody else's.
  CASE
    WHEN NOT le.privacy_mode THEN r.user_id
    WHEN r.user_id = auth.uid() THEN r.user_id
    ELSE NULL
  END AS user_id,
  CASE
    WHEN le.privacy_mode THEN public.live_anon_name(r.anon_ordinal)
    ELSE r.display_name
  END AS display_name,
  -- Pseudonyms are a function of join order, so join time is the decoder.
  CASE
    WHEN NOT le.privacy_mode THEN r.joined_at
    WHEN r.user_id = auth.uid() THEN r.joined_at
    ELSE NULL
  END AS joined_at,
  r.is_active,
  r.total_correct,
  r.total_answered,
  r.total_time_ms,
  r.rank
FROM ranked r
JOIN public.live_exams le ON le.id = r.live_exam_id
WHERE le.status IN ('live', 'ended')
  AND (
    le.leaderboard_visibility = 'full'
    OR r.user_id = auth.uid()
  )
  AND (
    le.user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.live_participants me
                WHERE me.live_exam_id = le.id AND me.user_id = auth.uid())
  );

REVOKE ALL ON public.live_participants_public FROM anon;
GRANT SELECT ON public.live_participants_public TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- Self-check
-- ============================================================
DO $$
DECLARE
  v_open TEXT;
BEGIN
  -- No other rule may still show live_exams rows to people outside the room.
  SELECT string_agg(policyname, ', ') INTO v_open
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'live_exams'
     AND cmd IN ('SELECT', 'ALL')
     AND policyname NOT IN ('Creator can manage own live exams', 'Room members can view their live exam');
  IF v_open IS NOT NULL THEN
    RAISE EXCEPTION 'other rules still show live exams to everyone: %', v_open;
  END IF;
  IF has_table_privilege('anon', 'public.live_questions_student', 'SELECT')
     OR has_table_privilege('anon', 'public.live_participants_public', 'SELECT') THEN
    RAISE EXCEPTION 'signed-out visitors can read a live view';
  END IF;
  IF position('me.user_id = auth.uid()' IN pg_get_viewdef('public.live_questions_student'::regclass)) = 0
     OR position('me.user_id = auth.uid()' IN pg_get_viewdef('public.live_participants_public'::regclass)) = 0 THEN
    RAISE EXCEPTION 'a live view still answers people outside the room';
  END IF;
  IF position('END AS joined_at' IN pg_get_viewdef('public.live_participants_public'::regclass)) = 0 THEN
    RAISE EXCEPTION 'live_participants_public lost its joined_at mask';
  END IF;
  IF has_function_privilege('anon', 'public.live_is_member(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.live_exam_joinable(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.get_live_exam_by_share_code(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'live helper grants are wrong';
  END IF;
  PERFORM * FROM public.get_live_exam_by_share_code('NOSUCHCD');

  RAISE NOTICE 'Live exam codes private: only the creator and the room see a session; join by exact code';
END $$;
