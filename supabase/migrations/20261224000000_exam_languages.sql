-- Exam languages an admin adds by name.
--
-- WHAT THIS IS FOR. The site ships sixteen exam languages in its bundle
-- (English, Hindi, Assamese, Bengali, Gujarati, Kannada, Konkani, Malayalam,
-- Marathi, Nepali, Odia, Punjabi, Sanskrit, Tamil, Telugu, Urdu). Those need
-- NOTHING from this file — they work on a database that never sees it. This
-- file is only the admin console's "Add" button: Settings → Exam languages,
-- type "Maithili", press Add, and every creator can pick it and every student
-- can sit a paper in it.
--
-- WHERE IT IS KEPT. One row of app_settings, key 'exam_languages', value
--   { "languages": [ { "code": "mai", "label": "Maithili",
--                      "nativeLabel": "मैथिली", "typing": "hi", "dir": "ltr" } ] }
-- app_settings is already world-readable (20260918000000) and has no write
-- policy, so the only way in is the function below.
--
-- NO SEED ROW. An absent row means "nothing added", which is what every
-- database is until an admin adds something.
--
-- WHAT A REMOVED LANGUAGE IS. Kept, with "off": true. An exam already written
-- in it must keep its name and its typing help; it simply stops being offered
-- for new exams. That is the client's doing — this function stores the flag.
--
-- WHY THE FUNCTION REBUILDS EVERY ENTRY instead of storing what it was sent:
-- the row is readable by anyone, signed in or not. Only the six keys below
-- ever reach it, each checked, so it can never be used to publish anything
-- else.
--
-- Requires 20260918000000_app_settings_paper_year_max.sql (the table).
-- Idempotent: safe to re-run.

-- ============================================================
-- admin_set_exam_languages — replace the added list
--
-- An explicit setter, like admin_set_paper_year_max: the console sends the
-- whole list it wants, so there is no "add one" to double-fire.
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_set_exam_languages(p_languages jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- The languages the bundle ships. An added entry may not shadow one: the
  -- client ignores such an entry anyway, and refusing it here keeps the row
  -- honest about what it changes.
  v_built_in constant text[] := ARRAY[
    'en','hi','as','bn','gu','kn','kok','ml','mr','ne','or','pa','sa','ta','te','ur'
  ];
  v_item   jsonb;
  v_code   text;
  v_label  text;
  v_native text;
  v_typing text;
  v_dir    text;
  v_off    boolean;
  v_seen   text[] := '{}';
  v_clean  jsonb := '[]'::jsonb;
  v_value  jsonb;
BEGIN
  -- IS NULL first: a signed-out caller has no e-mail claim, and NULL NOT IN
  -- (...) is NULL, which an IF treats as false and would wave them through.
  IF auth.jwt() ->> 'email' IS NULL
     OR auth.jwt() ->> 'email' NOT IN ('admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  IF p_languages IS NULL OR jsonb_typeof(p_languages) <> 'array' THEN
    RAISE EXCEPTION 'A list of languages is required.';
  END IF;

  IF jsonb_array_length(p_languages) > 60 THEN
    RAISE EXCEPTION 'At most 60 languages can be added.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_languages) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each language must be an object.';
    END IF;

    v_code   := lower(btrim(coalesce(v_item ->> 'code', '')));
    v_label  := btrim(regexp_replace(coalesce(v_item ->> 'label', ''), '\s+', ' ', 'g'));
    v_native := btrim(regexp_replace(coalesce(v_item ->> 'nativeLabel', ''), '\s+', ' ', 'g'));
    v_typing := nullif(btrim(coalesce(v_item ->> 'typing', '')), '');
    -- A direction that was not sent is stored as null, not guessed: the client
    -- then takes it from the typing engine ("typed like Urdu" is written like
    -- Urdu), and this file does not have to know which engines run which way.
    v_dir    := nullif(btrim(coalesce(v_item ->> 'dir', '')), '');
    v_off    := coalesce(v_item -> 'off', 'false'::jsonb) = 'true'::jsonb;

    -- The same shape custom tests already accept for a language code
    -- (20261204000000), narrowed to lower case.
    IF v_code !~ '^[a-z][a-z0-9-]{1,15}$' THEN
      RAISE EXCEPTION 'Language code "%" is not valid.', left(v_code, 40);
    END IF;
    IF v_code = ANY (v_built_in) THEN
      RAISE EXCEPTION 'The language "%" is already built in.', v_code;
    END IF;
    IF v_code = ANY (v_seen) THEN
      RAISE EXCEPTION 'The language "%" is listed twice.', v_code;
    END IF;
    IF v_label = '' THEN
      RAISE EXCEPTION 'A language needs a name.';
    END IF;
    IF char_length(v_label) > 40 OR char_length(v_native) > 40 THEN
      RAISE EXCEPTION 'Keep a language name to 40 characters or fewer.';
    END IF;
    -- Which engines exist is the client's list (src/lib/examLanguages.js); an
    -- engine it does not know reads as "no typing help". Here only the shape.
    IF v_typing IS NOT NULL AND v_typing !~ '^[a-z]{2,3}$' THEN
      RAISE EXCEPTION 'Typing help "%" is not valid.', left(v_typing, 40);
    END IF;
    IF v_dir IS NOT NULL AND v_dir NOT IN ('ltr', 'rtl') THEN
      RAISE EXCEPTION 'Direction must be ltr or rtl.';
    END IF;

    v_seen := v_seen || v_code;
    v_clean := v_clean || jsonb_build_array(
      jsonb_build_object(
        'code', v_code,
        'label', v_label,
        'nativeLabel', v_native,
        'typing', v_typing,
        'dir', v_dir
      ) || CASE WHEN v_off THEN '{"off": true}'::jsonb ELSE '{}'::jsonb END
    );
  END LOOP;

  v_value := jsonb_build_object('languages', v_clean);

  INSERT INTO public.app_settings (key, value, updated_at, updated_by)
  VALUES ('exam_languages', v_value, now(), auth.uid())
  ON CONFLICT (key) DO UPDATE
    SET value = excluded.value,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  RETURN v_value;
END;
$$;

COMMENT ON FUNCTION public.admin_set_exam_languages(jsonb) IS
  'Replace the exam languages an admin has added (app_settings key exam_languages). Admin only. Built-in languages are not stored and cannot be shadowed; a removed language is kept with off = true so exams written in it keep their name.';

-- Signed-in only, and the body then demands the admin address: a signed-out
-- caller is stopped twice. Every role is named and the one grant handed back,
-- the form 20260850000000 set for every later file (FROM PUBLIC alone removes
-- nothing on Supabase; revokes-name-the-roles.test.mjs holds new files to it).
REVOKE EXECUTE ON FUNCTION public.admin_set_exam_languages(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_exam_languages(jsonb) TO authenticated;


-- PostgREST caches the schema; without this the new function is invisible
-- (PGRST202) until the cache refreshes on its own.
NOTIFY pgrst, 'reload schema';


-- Verify the paste itself: raise immediately if anything did not land.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'app_settings'
  ) THEN
    RAISE EXCEPTION 'public.app_settings is missing — paste 20260918000000_app_settings_paper_year_max.sql first';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'admin_set_exam_languages'
  ) THEN
    RAISE EXCEPTION 'admin_set_exam_languages missing after migration';
  END IF;
  IF has_function_privilege('anon', 'public.admin_set_exam_languages(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'admin_set_exam_languages can be called signed out';
  END IF;
  RAISE NOTICE 'Exam languages live: admins can add a language by name; the sixteen built-in languages never needed this file';
END $$;
