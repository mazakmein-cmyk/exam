-- ============================================================
-- 20261209010000_question_images_creators_only.sql
--
-- QUESTION IMAGES: ONLY CREATORS UPLOAD
--
-- WHAT WAS OPEN
-- The public `question-images` bucket (students load question pictures from
-- it) let ANY signed-in account upload ANY file of ANY size into its own
-- folder. A free student account could host a video or a pirated book there
-- behind a public link, or fill the free plan's 1 GB so real creators could
-- not add images. The files are served from supabase.co, not mocksetu.in, so
-- they never touched anyone's session; this is about abuse and space.
--
-- THE FIX (owner's decision, 2026-12-09)
--   1. No file-type or size limit on the bucket: the owner wants creators
--      free to upload every format and size (the project-wide upload limit
--      in the Storage settings still applies).
--   2. Uploading and replacing a file needs an account that is not a
--      student: the SAME rule that already decides who may create an exam
--      (20251230100000_enforce_user_roles.sql). Anyone who can build an
--      exam can still add its images; a student account cannot.
-- Viewing is unchanged: students still see every question picture through
-- the public link. Deleting your own file is unchanged.
--
-- COST: zero. Two policy checks on an upload, none on the hot path.
-- Paste order: any time. It touches nothing
-- 20261206000000_security_hardening.sql protects; the read-only check in
-- docs/security-hardening.md stays all PASS. Idempotent: safe to re-run.
-- ============================================================

UPDATE storage.buckets
   SET allowed_mime_types = NULL,
       file_size_limit    = NULL
 WHERE id = 'question-images';

DROP POLICY IF EXISTS "Users can upload question images" ON storage.objects;
CREATE POLICY "Users can upload question images" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'question-images'
    AND auth.uid()::text = (storage.foldername(name))[1]
    AND (auth.jwt() -> 'user_metadata' ->> 'user_type') IS DISTINCT FROM 'student'
  );

DROP POLICY IF EXISTS "Users can update their question images" ON storage.objects;
CREATE POLICY "Users can update their question images" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'question-images'
    AND auth.uid()::text = (storage.foldername(name))[1]
    AND (auth.jwt() -> 'user_metadata' ->> 'user_type') IS DISTINCT FROM 'student'
  )
  WITH CHECK (
    bucket_id = 'question-images'
    AND auth.uid()::text = (storage.foldername(name))[1]
    AND (auth.jwt() -> 'user_metadata' ->> 'user_type') IS DISTINCT FROM 'student'
  );

-- ============================================================
-- Self-check
-- ============================================================
DO $$
DECLARE
  v_bucket RECORD;
  v_other  TEXT;
BEGIN
  SELECT public, file_size_limit, allowed_mime_types INTO v_bucket
    FROM storage.buckets WHERE id = 'question-images';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the question-images bucket is not in this database: is this the right project?';
  END IF;
  IF v_bucket.file_size_limit IS NOT NULL
     OR v_bucket.allowed_mime_types IS NOT NULL THEN
    RAISE EXCEPTION 'the question-images limits did not take';
  END IF;
  IF NOT v_bucket.public THEN
    RAISE EXCEPTION 'question-images is not public: students could not see question pictures';
  END IF;

  -- Policies are OR-ed: any other rule that lets someone write to storage
  -- would undo this one. Name them, and stop.
  SELECT string_agg(format('%s (%s)', policyname, cmd), ', ')
    INTO v_other
    FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects'
     AND cmd IN ('INSERT', 'UPDATE', 'ALL')
     AND policyname NOT IN ('Users can upload question images', 'Users can update their question images')
     AND (coalesce(with_check, '') || ' ' || coalesce(qual, '')) ILIKE ANY (ARRAY['%question-images%', '%question_images%']);
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'other storage rules still let people write to question-images: %', v_other;
  END IF;
  SELECT string_agg(format('%s (%s)', policyname, cmd), ', ')
    INTO v_other
    FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects'
     AND cmd IN ('INSERT', 'UPDATE', 'ALL')
     AND (coalesce(with_check, '') || ' ' || coalesce(qual, '')) NOT ILIKE '%bucket_id%';
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'storage rules that do not name a bucket let people write anywhere: %', v_other;
  END IF;

  RAISE NOTICE 'Question images locked down: creators only, any file type and size';
END $$;
