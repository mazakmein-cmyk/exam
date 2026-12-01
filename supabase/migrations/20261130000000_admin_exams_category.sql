-- ============================================================
-- THE ADMIN EXAMS TAB: CATEGORY FILTER, AND BOTH ADMIN ACCOUNTS
--
-- WHAT WAS MISSING
-- 1. admin_get_all_exams returned no exam_category, so the console had
--    nothing to filter on. It cannot read the column itself either: RLS shows
--    a signed-in admin only their own exams and published ones, which leaves
--    out every other creator's drafts -- most of the list.
-- 2. The three RPCs behind the Exams tab -- the list, the publish toggle and
--    the preview -- admitted only abarnwal3008@mocksetu.in, while every newer
--    admin RPC (and the console's own sign-in gate) also admits
--    admin@mocksetu.in. That account could open the console and then got
--    "Failed to load exams list".
--
-- WHAT THIS CHANGES
-- Bodies copied forward from 20260102000004 (list, toggle) and 20260102000003
-- (preview). The list gains one column, so it is DROPped first; the other two
-- keep their signatures and are replaced in place. All three now use the same
-- two-address gate as the rest of the admin RPCs.
--
-- The casts to text are no-ops on today's column types; they keep RETURN QUERY
-- from failing with "structure of query does not match" if one ever becomes
-- varchar.
--
-- Until this is pasted the console sees no exam_category key and keeps its
-- category filter disabled, and admin@mocksetu.in still cannot load the tab.
-- Idempotent: safe to re-run.
-- ============================================================


-- ============================================================
-- 1. admin_get_all_exams -- carry exam_category
-- ============================================================
DROP FUNCTION IF EXISTS public.admin_get_all_exams();
CREATE OR REPLACE FUNCTION public.admin_get_all_exams()
RETURNS TABLE (
  id uuid,
  name text,
  created_at timestamptz,
  is_published boolean,
  user_id uuid,
  username text,
  exam_category text
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    e.id,
    e.name::text,
    e.created_at,
    coalesce(e.is_published, false) AS is_published,
    e.user_id,
    p.username::text,
    e.exam_category::text
  FROM public.exams e
  LEFT JOIN public.profiles p ON e.user_id = p.id
  ORDER BY e.created_at DESC;
END;
$$;


-- ============================================================
-- 2. admin_update_exam_status -- the publish toggle
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_update_exam_status(target_exam_id uuid, new_status boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  UPDATE public.exams
  SET is_published = new_status,
      updated_at = now()
  WHERE id = target_exam_id;
END;
$$;


-- ============================================================
-- 3. admin_get_exam_preview -- the eye button
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_get_exam_preview(target_exam_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  result json;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT json_agg(
    json_build_object(
      'id', s.id,
      'name', s.name,
      'questions', (
        SELECT coalesce(json_agg(
          json_build_object(
            'id', q.id,
            'question_number', q.q_no,
            'question_text', q.text,
            'options', q.options,
            'correct_answer', q.correct_answer,
            'image_url', q.image_url,
            'image_urls', q.image_urls
          ) ORDER BY q.q_no
        ), '[]'::json)
        FROM public.parsed_questions q
        WHERE q.section_id = s.id
      )
    ) ORDER BY s.sort_order
  ) INTO result
  FROM public.sections s
  WHERE s.exam_id = target_exam_id;

  RETURN coalesce(result, '[]'::json);
END;
$$;


NOTIFY pgrst, 'reload schema';


-- ============================================================
-- Self-check
-- ============================================================
DO $$
DECLARE
  v_fn TEXT;
  v_def TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.admin_get_all_exams()',
    'public.admin_update_exam_status(uuid, boolean)',
    'public.admin_get_exam_preview(uuid)'
  ] LOOP
    v_def := pg_get_functiondef(v_fn::regprocedure);
    IF position('Admin privileges required' IN v_def) = 0 THEN
      RAISE EXCEPTION '% lost its admin gate in the rewrite', v_fn;
    END IF;
    IF position('admin@mocksetu.in' IN v_def) = 0 OR position('abarnwal3008@mocksetu.in' IN v_def) = 0 THEN
      RAISE EXCEPTION '% does not admit both admin accounts', v_fn;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = 'public.admin_get_all_exams()'::regprocedure
      AND 'exam_category' = ANY (proargnames)
  ) THEN
    RAISE EXCEPTION 'admin_get_all_exams does not return exam_category';
  END IF;

  RAISE NOTICE 'Exams tab: category filter live; list, publish toggle and preview open to both admin accounts';
END $$;
