-- ============================================================
-- EXAM GROUPS: ONE LAYER ABOVE EXAM CATEGORIES
--
-- WHAT THIS ADDS
-- Exam categories ("JEE Main", "SBI SO", "SSC MTS") are the top of the exam
-- hierarchy today. This migration puts one layer above them: an EXAM GROUP
-- ("Engineering", "Banking & Insurance", "SSC"). A category belongs to exactly
-- one group. Exams keep their plain-text exam_category; an exam's group is
-- always derived through its category, never stored on the exam.
--
--   exam_groups        the groups. "Others" is a system group that cannot be
--                      renamed or deleted; it catches anything unmatched.
--   exam_categories    gains group_id (nullable FK). NULL reads as "Others".
--   exam_group_rules   keyword -> group. A category whose name contains the
--                      keyword as a whole word (or word phrase) is filed under
--                      that group. Longest keyword wins.
--
-- AUTO-FILING
-- A BEFORE INSERT trigger on exam_categories fills group_id from the rules
-- when the caller did not supply one, so every insert path (the admin panel,
-- Undo, a hand-pasted INSERT) lands in a group. No rule -> "Others" (put back
-- first if someone deleted it by hand in the SQL editor). The admin
-- panel also asks Gemini for a suggestion when no rule matches; that is a
-- client-side step, and when the admin accepts it the panel records a rule so
-- the trigger learns the mapping for next time.
--
-- "OTHERS" is the row flagged is_system, whatever it is called now, and every
-- piece that needs it finds it the same way (exam_group_ensure('Others',
-- true)): the trigger's fallback, refile, a deleted group's categories, a new
-- rule's "only the unfiled". Finding it by flag in one place and by name in
-- another would make two catch-alls the moment it was renamed by hand.
--
-- Every existing category is filed by the same function at the end of this
-- file, and only the ones with no group yet are touched, so re-running the
-- file never undoes an admin's hand-filing.
--
-- MATCHING, exactly (src/lib/examGroups.ts mirrors this in JavaScript):
--   norm(x)  = lower(x), every run of non-alphanumerics -> one space, trimmed
--   a rule's keyword is stored in norm form; it matches a category when
--   ' ' || keyword || ' ' is a substring of ' ' || norm(category) || ' '.
--   So "jee" matches "JEE Main" and "JEE-Advanced"; "cat" matches "CAT" but
--   not "Education"; "mht cet" matches "MHT-CET 2026". Longest keyword wins;
--   equal lengths tie-break on the keyword's bytes ("mts" < "ssc").
--
-- WHO MAY CALL WHAT
--   everyone        SELECT on exam_groups, exam_group_rules, exam_categories
--   admin_*         the two admin accounts (checked inside, like every other
--                   admin RPC); revoked from anon
--   exam_group_ensure, exam_group_for_category
--                   the writers behind the trigger and the admin RPCs; revoked
--                   from anon and authenticated (SECURITY DEFINER callers keep
--                   them). The read-only helpers (norm, key, slug, match) keep
--                   the default EXECUTE: they only compute over public rows.
--
-- Idempotent: safe to re-run. Ends with a PostgREST schema reload so the new
-- table and the new FK are visible without waiting for the cache.
-- ============================================================


-- ============================================================
-- 1. Normalisation helpers
-- ============================================================
CREATE OR REPLACE FUNCTION public.exam_group_norm(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT btrim(regexp_replace(lower(input), '[^[:alnum:]]+', ' ', 'g'))
$$;

CREATE OR REPLACE FUNCTION public.exam_group_key(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT replace(public.exam_group_norm(input), ' ', '')
$$;

CREATE OR REPLACE FUNCTION public.exam_group_slug(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT replace(public.exam_group_norm(input), ' ', '-')
$$;


-- ============================================================
-- 2. exam_groups
-- ============================================================
CREATE TABLE IF NOT EXISTS public.exam_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exam_groups_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT exam_groups_name_length CHECK (char_length(name) <= 50)
);

-- One group per spelling: "SSC", "ssc" and "S.S.C." are one group.
CREATE UNIQUE INDEX IF NOT EXISTS exam_groups_key_idx
  ON public.exam_groups (public.exam_group_key(name));
CREATE UNIQUE INDEX IF NOT EXISTS exam_groups_slug_idx
  ON public.exam_groups (slug);

-- The slug always follows the name, renames included.
CREATE OR REPLACE FUNCTION public.exam_groups_set_slug()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.name := btrim(regexp_replace(NEW.name, '\s+', ' ', 'g'));
  NEW.slug := public.exam_group_slug(NEW.name);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS exam_groups_set_slug ON public.exam_groups;
CREATE TRIGGER exam_groups_set_slug
  BEFORE INSERT OR UPDATE OF name ON public.exam_groups
  FOR EACH ROW EXECUTE FUNCTION public.exam_groups_set_slug();

ALTER TABLE public.exam_groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Exam groups are viewable by everyone." ON public.exam_groups;
CREATE POLICY "Exam groups are viewable by everyone." ON public.exam_groups
  FOR SELECT USING (true);

-- Writes go through the admin RPCs below (SECURITY DEFINER, run as the owner).
REVOKE ALL ON TABLE public.exam_groups FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.exam_groups TO anon, authenticated;
GRANT ALL ON TABLE public.exam_groups TO service_role;


-- ============================================================
-- 3. exam_categories.group_id
-- ============================================================
ALTER TABLE public.exam_categories
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.exam_groups(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS exam_categories_group_id_idx ON public.exam_categories (group_id);

-- The category table was created without revokes; its RLS already refuses
-- browser writes, this makes the grants say the same thing.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.exam_categories FROM anon, authenticated;
GRANT SELECT ON TABLE public.exam_categories TO anon, authenticated;
GRANT ALL ON TABLE public.exam_categories TO service_role;


-- ============================================================
-- 4. exam_group_rules
-- ============================================================
CREATE TABLE IF NOT EXISTS public.exam_group_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword text NOT NULL,
  group_id uuid NOT NULL REFERENCES public.exam_groups(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exam_group_rules_keyword_key UNIQUE (keyword),
  CONSTRAINT exam_group_rules_keyword_norm CHECK (keyword <> '' AND keyword = public.exam_group_norm(keyword))
);
CREATE INDEX IF NOT EXISTS exam_group_rules_group_id_idx ON public.exam_group_rules (group_id);

ALTER TABLE public.exam_group_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Exam group rules are viewable by everyone." ON public.exam_group_rules;
CREATE POLICY "Exam group rules are viewable by everyone." ON public.exam_group_rules
  FOR SELECT USING (true);

REVOKE ALL ON TABLE public.exam_group_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.exam_group_rules TO anon, authenticated;
GRANT ALL ON TABLE public.exam_group_rules TO service_role;


-- ============================================================
-- 5. Internal helpers: ensure a group, match a rule, file a category
-- ============================================================

-- The group called `group_name`, created if it does not exist yet. A new
-- ordinary group goes after every ordinary group there is; the system group
-- ("Others") sits at 100000 so it is always last.
--
-- With system = true it is THE system group: the row flagged is_system, found
-- exactly as exam_group_for_category finds it, whatever it is called now. Only
-- when there is none is one made — and a group already spelled like it (one
-- the console made while "Others" was deleted by hand) is promoted, not
-- doubled; left non-system it would fail every later paste's self-check.
CREATE OR REPLACE FUNCTION public.exam_group_ensure(group_name text, system boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text := btrim(regexp_replace(coalesce(group_name, ''), '\s+', ' ', 'g'));
  v_id uuid;
  v_order integer;
BEGIN
  IF v_name = '' OR public.exam_group_key(v_name) = '' THEN
    RAISE EXCEPTION 'Group name cannot be empty.';
  END IF;
  IF char_length(v_name) > 50 THEN
    RAISE EXCEPTION 'Keep the group name under 50 characters.';
  END IF;

  IF system THEN
    SELECT id INTO v_id FROM public.exam_groups WHERE is_system ORDER BY created_at, id LIMIT 1;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;
  END IF;

  SELECT id INTO v_id
  FROM public.exam_groups
  WHERE public.exam_group_key(name) = public.exam_group_key(v_name);

  IF v_id IS NULL THEN
    IF system THEN
      v_order := 100000;
    ELSE
      SELECT coalesce(max(sort_order), 0) + 10 INTO v_order
      FROM public.exam_groups
      WHERE NOT is_system;
    END IF;

    -- Two callers making the same group at once (two admins, or two inserts
    -- that both found no "Others"): the one that loses takes the winner's row
    -- instead of failing on the unique index.
    INSERT INTO public.exam_groups (name, slug, sort_order, is_system)
    VALUES (v_name, public.exam_group_slug(v_name), v_order, system)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT id INTO v_id
      FROM public.exam_groups
      WHERE public.exam_group_key(name) = public.exam_group_key(v_name);
    END IF;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Could not save the group "%". Try again.', v_name;
    END IF;
  END IF;

  IF system THEN
    UPDATE public.exam_groups SET is_system = true, sort_order = 100000 WHERE id = v_id AND NOT is_system;
  END IF;
  RETURN v_id;
END;
$$;

-- The rule that files `category_name`, or no row. Longest keyword first, so
-- "jee advanced" beats "jee"; equal lengths tie-break on the keyword's bytes
-- (COLLATE "C": no locale, no ignored spaces), which the JavaScript twin can
-- reproduce exactly — every seeded rule shares one created_at, so that would
-- have left the winner to chance.
CREATE OR REPLACE FUNCTION public.exam_group_match(category_name text)
RETURNS TABLE (rule_id uuid, keyword text, group_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.id, r.keyword, r.group_id
  FROM public.exam_group_rules r
  WHERE position((' ' || r.keyword || ' ') IN (' ' || public.exam_group_norm(category_name) || ' ')) > 0
  ORDER BY length(r.keyword) DESC, r.keyword COLLATE "C" ASC, r.id ASC
  LIMIT 1
$$;

-- Where a category goes: the matching rule's group, else "Others" — the
-- system group, by the same query exam_group_ensure(…, true) uses. NULL only
-- when there is no system group at all. Read-only (STABLE): it sits in the
-- WHERE and SET of the backfill and of refile.
CREATE OR REPLACE FUNCTION public.exam_group_for_category(category_name text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group uuid;
BEGIN
  SELECT m.group_id INTO v_group FROM public.exam_group_match(category_name) m;
  IF v_group IS NULL THEN
    SELECT id INTO v_group FROM public.exam_groups WHERE is_system ORDER BY created_at, id LIMIT 1;
  END IF;
  RETURN v_group;
END;
$$;

-- The one piece that runs on every insert path. The ensure() is reached only
-- when there is no "Others" at all (deleted by hand): it is put back, rather
-- than the category landing unfiled.
CREATE OR REPLACE FUNCTION public.exam_categories_assign_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.group_id IS NULL THEN
    NEW.group_id := coalesce(public.exam_group_for_category(NEW.name), public.exam_group_ensure('Others', true));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS exam_categories_assign_group ON public.exam_categories;
CREATE TRIGGER exam_categories_assign_group
  BEFORE INSERT ON public.exam_categories
  FOR EACH ROW EXECUTE FUNCTION public.exam_categories_assign_group();


-- ============================================================
-- 6. Seed: the groups, the rules, then file every category
-- ============================================================
DO $seed$
DECLARE
  v_group record;
  v_rule record;
  v_group_id uuid;
  v_first_paste boolean;
BEGIN
  -- The starting groups and rules are planted ONCE, on the first paste: the
  -- only time exam_groups is empty, "Others" included. After that the admin
  -- owns the list — a re-paste must not bring back a group they deleted,
  -- re-create one they renamed, or restore a rule they removed. Asked before
  -- "Others" is ensured, and of the whole table: the console cannot delete
  -- "Others", so an admin who deleted every group and rule of their own still
  -- has it, and still gets nothing back.
  SELECT NOT EXISTS (SELECT 1 FROM public.exam_groups) INTO v_first_paste;

  -- "Others" first, so there is always somewhere for the unmatched to go.
  PERFORM public.exam_group_ensure('Others', true);

  IF v_first_paste THEN
  -- The starting groups in display order.
  FOR v_group IN
    SELECT * FROM (VALUES
      ('Engineering', 10),
      ('Medical', 20),
      ('Management', 30),
      ('Banking & Insurance', 40),
      ('SSC', 50),
      ('Railways', 60),
      ('Civil Services', 70),
      ('State PSC', 80),
      ('Defence', 90),
      ('Law', 100),
      ('Teaching', 110),
      ('University Entrance', 120),
      ('Commerce & Finance', 130),
      ('Agriculture', 140)
    ) AS g(name, sort_order)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.exam_groups
      WHERE public.exam_group_key(name) = public.exam_group_key(v_group.name)
    ) THEN
      INSERT INTO public.exam_groups (name, slug, sort_order)
      VALUES (v_group.name, public.exam_group_slug(v_group.name), v_group.sort_order);
    END IF;
  END LOOP;

  -- The starting rules. A keyword already in the table keeps whatever group
  -- the admin gave it. Keywords are whole words or word phrases (see the
  -- header), so "cat" cannot fire on "Education" and "mat" cannot fire on
  -- "Mathematics". No stage words ("prelims", "mains", "tier"): every exam
  -- family has them, and as the longest keyword wins, "prelims" (7) would
  -- beat "sbi" (3) and file "SBI PO Prelims" under Civil Services.
  FOR v_rule IN
    SELECT * FROM (VALUES
      -- Engineering
      ('jee', 'Engineering'), ('gate', 'Engineering'), ('bitsat', 'Engineering'),
      ('viteee', 'Engineering'), ('srmjeee', 'Engineering'), ('comedk', 'Engineering'),
      ('mht cet', 'Engineering'), ('mhtcet', 'Engineering'), ('wbjee', 'Engineering'),
      ('kcet', 'Engineering'), ('eamcet', 'Engineering'), ('eapcet', 'Engineering'),
      ('ap eamcet', 'Engineering'), ('ts eamcet', 'Engineering'), ('ojee', 'Engineering'),
      ('cusat', 'Engineering'), ('kiitee', 'Engineering'), ('amueee', 'Engineering'),
      ('jeecup', 'Engineering'), ('lpunest', 'Engineering'), ('uptu', 'Engineering'),
      ('aktu', 'Engineering'), ('upcet', 'Engineering'), ('goaps', 'Engineering'),
      ('engineering', 'Engineering'), ('b tech', 'Engineering'), ('btech', 'Engineering'),
      ('ese', 'Engineering'), ('ies', 'Engineering'), ('barc', 'Engineering'),
      ('isro', 'Engineering'), ('drdo', 'Engineering'),
      -- Medical
      ('neet', 'Medical'), ('aiims', 'Medical'), ('jipmer', 'Medical'), ('fmge', 'Medical'),
      ('ini cet', 'Medical'), ('gpat', 'Medical'), ('nursing', 'Medical'),
      ('pharmacy', 'Medical'), ('medical', 'Medical'), ('mbbs', 'Medical'),
      ('bds', 'Medical'), ('ayush', 'Medical'),
      -- Management
      ('cat', 'Management'), ('xat', 'Management'), ('cmat', 'Management'),
      ('mat', 'Management'), ('snap', 'Management'), ('nmat', 'Management'),
      ('iift', 'Management'), ('gmat', 'Management'), ('atma', 'Management'),
      ('mba', 'Management'), ('ibsat', 'Management'), ('tissnet', 'Management'),
      ('micat', 'Management'), ('management', 'Management'),
      -- Banking & Insurance
      ('sbi', 'Banking & Insurance'), ('ibps', 'Banking & Insurance'),
      ('rbi', 'Banking & Insurance'), ('nabard', 'Banking & Insurance'),
      ('lic', 'Banking & Insurance'), ('niacl', 'Banking & Insurance'),
      ('uiic', 'Banking & Insurance'), ('oicl', 'Banking & Insurance'),
      ('gic', 'Banking & Insurance'), ('nicl', 'Banking & Insurance'),
      ('sidbi', 'Banking & Insurance'), ('bank', 'Banking & Insurance'),
      ('banking', 'Banking & Insurance'), ('insurance', 'Banking & Insurance'),
      ('ecgc', 'Banking & Insurance'), ('irdai', 'Banking & Insurance'),
      -- SSC
      ('ssc', 'SSC'), ('cgl', 'SSC'), ('chsl', 'SSC'), ('mts', 'SSC'), ('cpo', 'SSC'),
      ('stenographer', 'SSC'), ('gd constable', 'SSC'),
      -- Railways
      ('rrb', 'Railways'), ('railway', 'Railways'), ('railways', 'Railways'),
      ('ntpc', 'Railways'), ('alp', 'Railways'), ('rpf', 'Railways'), ('group d', 'Railways'),
      ('rrc', 'Railways'),
      -- Civil Services
      ('upsc', 'Civil Services'), ('ias', 'Civil Services'), ('ips', 'Civil Services'),
      ('ifs', 'Civil Services'), ('civil services', 'Civil Services'),
      ('civil service', 'Civil Services'),
      -- State PSC
      ('psc', 'State PSC'), ('pcs', 'State PSC'), ('bpsc', 'State PSC'), ('uppsc', 'State PSC'),
      ('uppcs', 'State PSC'), ('mppsc', 'State PSC'), ('rpsc', 'State PSC'), ('ras', 'State PSC'),
      ('hpsc', 'State PSC'), ('hcs', 'State PSC'), ('tnpsc', 'State PSC'), ('kpsc', 'State PSC'),
      ('appsc', 'State PSC'), ('tspsc', 'State PSC'), ('wbpsc', 'State PSC'), ('opsc', 'State PSC'),
      ('gpsc', 'State PSC'), ('mpsc', 'State PSC'), ('ukpsc', 'State PSC'), ('jkpsc', 'State PSC'),
      ('hppsc', 'State PSC'), ('cgpsc', 'State PSC'), ('jpsc', 'State PSC'), ('upsssc', 'State PSC'),
      ('apsc', 'State PSC'), ('ppsc', 'State PSC'), ('bssc', 'State PSC'), ('ssc gd', 'SSC'),
      -- Defence
      ('nda', 'Defence'), ('cds', 'Defence'), ('afcat', 'Defence'), ('capf', 'Defence'),
      ('agniveer', 'Defence'), ('indian army', 'Defence'), ('indian navy', 'Defence'),
      ('air force', 'Defence'), ('airforce', 'Defence'), ('ssb', 'Defence'),
      ('territorial army', 'Defence'), ('coast guard', 'Defence'), ('bsf', 'Defence'),
      ('crpf', 'Defence'), ('cisf', 'Defence'), ('itbp', 'Defence'), ('defence', 'Defence'),
      ('army', 'Defence'), ('navy', 'Defence'),
      -- Law
      ('clat', 'Law'), ('ailet', 'Law'), ('lsat', 'Law'), ('law', 'Law'), ('llb', 'Law'),
      ('judiciary', 'Law'), ('judicial', 'Law'), ('slat', 'Law'), ('mh cet law', 'Law'),
      -- Teaching
      ('ctet', 'Teaching'), ('tet', 'Teaching'), ('uptet', 'Teaching'), ('htet', 'Teaching'),
      ('reet', 'Teaching'), ('super tet', 'Teaching'), ('supertet', 'Teaching'),
      ('kvs', 'Teaching'), ('nvs', 'Teaching'), ('dsssb', 'Teaching'), ('ugc net', 'Teaching'),
      ('csir net', 'Teaching'), ('net jrf', 'Teaching'), ('nta net', 'Teaching'),
      ('b ed', 'Teaching'), ('teaching', 'Teaching'), ('teacher', 'Teaching'),
      ('tgt', 'Teaching'), ('pgt', 'Teaching'), ('prt', 'Teaching'), ('emrs', 'Teaching'),
      -- University Entrance
      ('cuet', 'University Entrance'), ('cucet', 'University Entrance'),
      ('ipu cet', 'University Entrance'), ('nest', 'University Entrance'),
      ('iiser', 'University Entrance'), ('isi', 'University Entrance'),
      ('university', 'University Entrance'), ('du jat', 'University Entrance'),
      ('nchmct', 'University Entrance'), ('nchm', 'University Entrance'),
      ('nift', 'University Entrance'), ('nid', 'University Entrance'),
      ('uceed', 'University Entrance'), ('ceed', 'University Entrance'),
      -- Commerce & Finance
      ('ca foundation', 'Commerce & Finance'), ('ca inter', 'Commerce & Finance'),
      ('ca intermediate', 'Commerce & Finance'), ('ca final', 'Commerce & Finance'),
      ('icai', 'Commerce & Finance'), ('cma', 'Commerce & Finance'),
      ('cs executive', 'Commerce & Finance'), ('cs foundation', 'Commerce & Finance'),
      ('cseet', 'Commerce & Finance'), ('icsi', 'Commerce & Finance'),
      ('acca', 'Commerce & Finance'), ('cfa', 'Commerce & Finance'),
      ('commerce', 'Commerce & Finance'), ('accounts', 'Commerce & Finance'),
      -- Agriculture
      ('icar', 'Agriculture'), ('agriculture', 'Agriculture'), ('agri', 'Agriculture')
    ) AS r(keyword, group_name)
  LOOP
    SELECT id INTO v_group_id
    FROM public.exam_groups
    WHERE public.exam_group_key(name) = public.exam_group_key(v_rule.group_name);
    IF v_group_id IS NULL THEN
      v_group_id := public.exam_group_ensure(v_rule.group_name);
    END IF;
    INSERT INTO public.exam_group_rules (keyword, group_id)
    VALUES (public.exam_group_norm(v_rule.keyword), v_group_id)
    ON CONFLICT (keyword) DO NOTHING;
  END LOOP;
  END IF;

  -- File every category that has no group yet, on every paste. Hand-filed
  -- ones are untouched.
  UPDATE public.exam_categories
  SET group_id = public.exam_group_for_category(name)
  WHERE group_id IS NULL;
END
$seed$;


-- ============================================================
-- 7. Admin RPCs
-- ============================================================

-- The same two addresses every admin RPC admits.
CREATE OR REPLACE FUNCTION public.exam_groups_admin_gate()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.jwt() ->> 'email' IS NULL
     OR auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;
END;
$$;

-- 7a. Create a group. Idempotent: an existing spelling returns the existing row.
DROP FUNCTION IF EXISTS public.admin_add_exam_group(text);
CREATE OR REPLACE FUNCTION public.admin_add_exam_group(group_name text)
RETURNS public.exam_groups
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.exam_groups;
  v_id uuid;
BEGIN
  PERFORM public.exam_groups_admin_gate();
  -- Into a variable FIRST. exam_group_ensure is volatile, so inside the WHERE
  -- it would run once per scanned row, and the row it inserts is invisible to
  -- the scan already under way — a brand-new group came back as all NULLs.
  v_id := public.exam_group_ensure(group_name);
  SELECT * INTO v_row FROM public.exam_groups WHERE id = v_id;
  RETURN v_row;
END;
$$;

-- 7b. Rename a group. "Others" keeps its name; no two groups may share a spelling.
DROP FUNCTION IF EXISTS public.admin_rename_exam_group(uuid, text);
CREATE OR REPLACE FUNCTION public.admin_rename_exam_group(target_group_id uuid, new_name text)
RETURNS public.exam_groups
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text := btrim(regexp_replace(coalesce(new_name, ''), '\s+', ' ', 'g'));
  v_row public.exam_groups;
  v_clash text;
BEGIN
  PERFORM public.exam_groups_admin_gate();
  SELECT * INTO v_row FROM public.exam_groups g WHERE g.id = target_group_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'That group no longer exists.';
  END IF;
  IF v_row.is_system THEN
    RAISE EXCEPTION 'The "%" group cannot be renamed.', v_row.name;
  END IF;
  IF v_name = '' OR public.exam_group_key(v_name) = '' THEN
    RAISE EXCEPTION 'Group name cannot be empty.';
  END IF;
  IF char_length(v_name) > 50 THEN
    RAISE EXCEPTION 'Keep the group name under 50 characters.';
  END IF;
  SELECT g.name INTO v_clash
  FROM public.exam_groups g
  WHERE g.id <> target_group_id AND public.exam_group_key(g.name) = public.exam_group_key(v_name);
  IF v_clash IS NOT NULL THEN
    RAISE EXCEPTION 'A group called "%" already exists.', v_clash;
  END IF;

  UPDATE public.exam_groups g SET name = v_name WHERE g.id = target_group_id RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

-- 7c. Delete a group. Its categories move to "Others" and its rules go with
-- it. Returns what moved so the panel's Undo can put it all back:
--   { "name": ..., "moved_category_ids": [...], "rule_keywords": [...] }
DROP FUNCTION IF EXISTS public.admin_delete_exam_group(uuid);
CREATE OR REPLACE FUNCTION public.admin_delete_exam_group(target_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.exam_groups;
  v_others uuid;
  v_moved uuid[];
  v_keywords text[];
BEGIN
  PERFORM public.exam_groups_admin_gate();
  SELECT * INTO v_row FROM public.exam_groups g WHERE g.id = target_group_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'That group no longer exists.';
  END IF;
  IF v_row.is_system THEN
    RAISE EXCEPTION 'The "%" group cannot be deleted.', v_row.name;
  END IF;

  v_others := public.exam_group_ensure('Others', true);
  -- With "Others" deleted by hand, a group the console named "Others" is the
  -- one ensure() has just promoted in its place: undeletable from now on.
  IF v_others = v_row.id THEN
    RAISE EXCEPTION 'The "%" group cannot be deleted.', v_row.name;
  END IF;

  SELECT coalesce(array_agg(c.id), '{}') INTO v_moved
  FROM public.exam_categories c WHERE c.group_id = v_row.id;
  SELECT coalesce(array_agg(r.keyword ORDER BY r.created_at), '{}') INTO v_keywords
  FROM public.exam_group_rules r WHERE r.group_id = v_row.id;

  UPDATE public.exam_categories c SET group_id = v_others WHERE c.group_id = v_row.id;
  DELETE FROM public.exam_groups g WHERE g.id = v_row.id;

  RETURN jsonb_build_object(
    'name', v_row.name,
    'moved_category_ids', to_jsonb(v_moved),
    'rule_keywords', to_jsonb(v_keywords)
  );
END;
$$;

-- 7d. Reorder: the array's order becomes the display order. "Others" is not
-- reordered; it is always last.
DROP FUNCTION IF EXISTS public.admin_reorder_exam_groups(uuid[]);
CREATE OR REPLACE FUNCTION public.admin_reorder_exam_groups(group_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.exam_groups_admin_gate();
  UPDATE public.exam_groups g
  SET sort_order = x.ord * 10
  FROM unnest(coalesce(group_ids, '{}')) WITH ORDINALITY AS x(id, ord)
  WHERE g.id = x.id AND NOT g.is_system;
END;
$$;

-- 7e. Move a category into a group.
DROP FUNCTION IF EXISTS public.admin_set_exam_category_group(uuid, uuid);
CREATE OR REPLACE FUNCTION public.admin_set_exam_category_group(target_category_id uuid, target_group_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.exam_groups_admin_gate();
  IF target_group_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.exam_groups g WHERE g.id = target_group_id) THEN
    RAISE EXCEPTION 'That group no longer exists.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.exam_categories c WHERE c.id = target_category_id) THEN
    RAISE EXCEPTION 'That category no longer exists.';
  END IF;
  UPDATE public.exam_categories c SET group_id = target_group_id WHERE c.id = target_category_id;
END;
$$;

-- 7f. Add (or repoint) a rule, creating the group if needed. Categories that
-- are still in "Others" (or unfiled) and now match move at once, and their
-- ids come back so the panel can say so:
--   { "rule": {...}, "moved_category_ids": [...] }
DROP FUNCTION IF EXISTS public.admin_add_exam_group_rule(text, text);
CREATE OR REPLACE FUNCTION public.admin_add_exam_group_rule(rule_keyword text, group_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_keyword text := public.exam_group_norm(coalesce(rule_keyword, ''));
  v_group uuid;
  v_others uuid;
  v_rule public.exam_group_rules;
  v_moved uuid[];
BEGIN
  PERFORM public.exam_groups_admin_gate();
  IF v_keyword = '' THEN
    RAISE EXCEPTION 'Keyword cannot be empty.';
  END IF;
  IF char_length(v_keyword) > 50 THEN
    RAISE EXCEPTION 'Keep the keyword under 50 characters.';
  END IF;
  v_group := public.exam_group_ensure(group_name);
  v_others := public.exam_group_ensure('Others', true);

  INSERT INTO public.exam_group_rules (keyword, group_id)
  VALUES (v_keyword, v_group)
  ON CONFLICT (keyword) DO UPDATE SET group_id = EXCLUDED.group_id
  RETURNING * INTO v_rule;

  -- Only the unfiled move: a category the admin placed somewhere on purpose
  -- is not second-guessed by a rule added later.
  WITH moved AS (
    UPDATE public.exam_categories c
    SET group_id = v_group
    WHERE (c.group_id IS NULL OR c.group_id = v_others)
      AND v_group <> v_others
      AND public.exam_group_for_category(c.name) = v_group
    RETURNING c.id
  )
  SELECT coalesce(array_agg(id), '{}') INTO v_moved FROM moved;

  RETURN jsonb_build_object(
    'rule', to_jsonb(v_rule),
    'moved_category_ids', to_jsonb(v_moved)
  );
END;
$$;

-- 7g. Delete a rule. Categories keep the group they are in.
DROP FUNCTION IF EXISTS public.admin_delete_exam_group_rule(uuid);
CREATE OR REPLACE FUNCTION public.admin_delete_exam_group_rule(rule_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.exam_groups_admin_gate();
  DELETE FROM public.exam_group_rules r WHERE r.id = rule_id;
END;
$$;

-- 7h. Run the rules again. By default only over categories in "Others" (or
-- unfiled); with only_unfiled = false over every category, which discards
-- hand-filing. Returns how many moved.
DROP FUNCTION IF EXISTS public.admin_refile_exam_categories(boolean);
CREATE OR REPLACE FUNCTION public.admin_refile_exam_categories(only_unfiled boolean DEFAULT true)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_others uuid;
  v_count integer;
BEGIN
  PERFORM public.exam_groups_admin_gate();
  v_others := public.exam_group_ensure('Others', true);
  WITH moved AS (
    UPDATE public.exam_categories c
    SET group_id = public.exam_group_for_category(c.name)
    WHERE (NOT only_unfiled OR c.group_id IS NULL OR c.group_id = v_others)
      AND public.exam_group_for_category(c.name) IS DISTINCT FROM c.group_id
    RETURNING c.id
  )
  SELECT count(*) INTO v_count FROM moved;
  RETURN v_count;
END;
$$;

-- 7i. admin_add_exam_category gains an optional group. Body carried forward
-- from 20260727000000; the one-argument form is dropped so PostgREST has a
-- single candidate, and callers that pass only category_name still resolve
-- (group_name defaults to NULL, which hands filing to the trigger).
DROP FUNCTION IF EXISTS public.admin_add_exam_category(text);
DROP FUNCTION IF EXISTS public.admin_add_exam_category(text, text);
CREATE OR REPLACE FUNCTION public.admin_add_exam_category(category_name text, group_name text DEFAULT NULL)
RETURNS public.exam_categories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_row public.exam_categories;
  clean_name text := btrim(regexp_replace(coalesce(category_name, ''), '\s+', ' ', 'g'));
  v_group uuid := NULL;
BEGIN
  IF auth.jwt() ->> 'email' IS NULL
     OR auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  IF clean_name = '' THEN
    RAISE EXCEPTION 'Category name cannot be empty.';
  END IF;
  IF char_length(clean_name) > 50 THEN
    RAISE EXCEPTION 'Keep the category name under 50 characters.';
  END IF;

  -- An existing spelling comes back untouched — its group included — and
  -- without creating the group that was asked for, which would otherwise be
  -- left behind empty.
  SELECT * INTO new_row FROM public.exam_categories WHERE name = clean_name;
  IF new_row.id IS NOT NULL THEN
    RETURN new_row;
  END IF;

  IF btrim(coalesce(group_name, '')) <> '' THEN
    v_group := public.exam_group_ensure(group_name);
  END IF;

  INSERT INTO public.exam_categories (name, group_id)
  VALUES (clean_name, v_group)
  ON CONFLICT (name) DO NOTHING
  RETURNING * INTO new_row;

  -- Lost a race with a concurrent insert of the same name: fetch that row.
  IF new_row.id IS NULL THEN
    SELECT * INTO new_row FROM public.exam_categories WHERE name = clean_name;
  END IF;

  RETURN new_row;
END;
$$;


-- ============================================================
-- 8. Grants
-- ============================================================
DO $grants$
DECLARE
  r RECORD;
  v_has_anon BOOLEAN;
  v_has_auth BOOLEAN;
  -- Called only by the trigger and by SECURITY DEFINER functions (which keep
  -- EXECUTE as the owner): no browser role needs them.
  v_internal TEXT[] := ARRAY[
    'exam_group_ensure', 'exam_group_for_category', 'exam_categories_assign_group',
    'exam_groups_set_slug', 'exam_groups_admin_gate'
  ];
  -- The admin RPCs: a signed-in admin's JWT, never the anon key.
  v_admin TEXT[] := ARRAY[
    'admin_add_exam_group', 'admin_rename_exam_group', 'admin_delete_exam_group',
    'admin_reorder_exam_groups', 'admin_set_exam_category_group',
    'admin_add_exam_group_rule', 'admin_delete_exam_group_rule',
    'admin_refile_exam_categories', 'admin_add_exam_category', 'admin_delete_exam_category'
  ];
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')          INTO v_has_anon;
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO v_has_auth;
  FOR r IN
    SELECT p.proname,
           pg_get_function_identity_arguments(p.oid) AS args,
           p.proname = ANY(v_internal) AS internal
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(v_internal || v_admin)
  LOOP
    -- One REVOKE naming every role that actually holds the grant (the house
    -- rule since 20260850000000: PUBLIC alone never held it), then EXECUTE
    -- handed back to authenticated for the RPCs the console calls. A database
    -- without the Supabase roles is not a Supabase project; its grants are
    -- left alone rather than aborting the paste on a missing role.
    IF v_has_anon AND v_has_auth THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', r.proname, r.args);
      IF NOT r.internal THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated', r.proname, r.args);
      END IF;
    ELSE
      RAISE NOTICE 'exam groups: roles anon/authenticated not found, grants on % left as they are', r.proname;
    END IF;
  END LOOP;
END
$grants$;


-- ============================================================
-- 9. Self-check: the pieces the app relies on are really there
-- ============================================================
DO $check$
DECLARE
  v_others uuid;
  v_probe uuid;
BEGIN
  SELECT id INTO v_others FROM public.exam_groups WHERE is_system ORDER BY created_at, id LIMIT 1;
  IF v_others IS NULL THEN
    RAISE EXCEPTION 'exam_groups: the system group "Others" is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'exam_categories'
      AND t.tgname = 'exam_categories_assign_group' AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'exam_categories: the auto-filing trigger is missing';
  END IF;

  -- The public read embeds each category's group through this foreign key,
  -- and PostgREST needs exactly one path to follow. None (a group_id column
  -- older than this file, which ADD COLUMN IF NOT EXISTS then skips, FK and
  -- all) or two (an ambiguous embed, PGRST201) would leave every page on the
  -- flat list without a word.
  IF (
    SELECT count(*) FROM pg_constraint
    WHERE contype = 'f'
      AND conrelid = 'public.exam_categories'::regclass
      AND confrelid = 'public.exam_groups'::regclass
  ) <> 1 THEN
    RAISE EXCEPTION 'exam_categories: needs exactly one foreign key to exam_groups (group_id) — the app''s embedded read follows it';
  END IF;

  -- The matcher is probed with its OWN temporary rule, never with seed data:
  -- the admin may rename "Engineering" or repoint "jee" at will, and a
  -- re-paste must still pass. The probe is rolled back by the private
  -- SQLSTATE below, so nothing of it survives.
  BEGIN
    v_probe := public.exam_group_ensure('Exam Group Probe');
    INSERT INTO public.exam_group_rules (keyword, group_id) VALUES ('zzexamgroupprobe', v_probe);
    IF public.exam_group_for_category('ZzExamGroupProbe Paper 2026') IS DISTINCT FROM v_probe THEN
      RAISE EXCEPTION 'exam_group_for_category: the probe rule did not file its category';
    END IF;
    IF public.exam_group_for_category('zzexamgroupnomatch') IS DISTINCT FROM v_others THEN
      RAISE EXCEPTION 'exam_group_for_category: an unmatched name did not fall back to Others';
    END IF;
    RAISE SQLSTATE 'EG001';
  EXCEPTION
    WHEN SQLSTATE 'EG001' THEN NULL;  -- the probe is gone; the checks passed
  END;

  IF EXISTS (SELECT 1 FROM public.exam_categories WHERE group_id IS NULL) THEN
    RAISE EXCEPTION 'exam_categories: some categories are still unfiled after the backfill';
  END IF;

  RAISE NOTICE 'exam groups: % groups, % rules, every category filed',
    (SELECT count(*) FROM public.exam_groups),
    (SELECT count(*) FROM public.exam_group_rules);
END
$check$;

-- PostgREST caches the schema; without this the new table, the new column and
-- the new FK (which the app's embedded select depends on) stay invisible until
-- the cache happens to refresh.
NOTIFY pgrst, 'reload schema';
