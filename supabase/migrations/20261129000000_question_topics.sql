-- ============================================================
-- QUESTION TOPICS — EVERY QUESTION FILED UNDER EXAM > SUBJECT > CHAPTER > TOPIC
--
-- WHAT THIS ADDS
-- A four-level syllabus tree (Exam > Subject > Chapter > Topic) and, on every
-- row of parsed_questions, the topic that question belongs to. The topic is
-- assigned in the background by the topic-tagger edge function (Gemini), which
-- pg_cron wakes once a minute (20261129010000_topic_tagger_cron.sql). A creator
-- holding the admin grant sees the topic as a chip on each question and may
-- change it from the existing list; the admin console reviews whatever the AI
-- had to invent, and can rename, merge, move or reject it.
--
-- WHY THE DATABASE OWNS THE CONSISTENCY
-- "Laws of Motion", "Law of motion" and "laws of motion." are one chapter. If
-- that were decided in application code, the worker, the admin console and the
-- starter-syllabus loader would each decide it slightly differently and the
-- tree would fill with near-duplicates nobody can see. So one function,
-- syllabus_norm_key(), turns a name into its canonical key; the key is a STORED
-- generated column; a unique index per parent makes a duplicate impossible to
-- insert; and a spelling retired by a rename or a merge is remembered in
-- syllabus_aliases, so the next time Gemini proposes it the existing entry is
-- found instead of a new one being created.
--
-- WHY THERE IS A QUEUE
-- Tagging must never drop a question, and Gemini fails in every way there is:
-- quota, timeouts, models that vanish, replies that are not JSON. Every
-- untagged question therefore has a row in question_topic_queue until it is
-- tagged. A failure moves the row's next_attempt_at forward (5 min, 30 min,
-- 2 h, 6 h, then daily, forever) and records why; nothing is deleted on
-- failure. The same column is the lease: a claim pushes it five minutes out, so
-- a worker that dies simply lets its rows come due again.
--
-- A QUESTION'S EXAM IS ITS PAPER'S CATEGORY
-- The exam a question is filed under is decided by one thing: the category of
-- the paper it is in (the root that category resolves to). The tagger cannot
-- change it, and it is not allowed to lag behind it either. A question is
-- either untagged ("pending") or tagged with a topic of that exam:
--   - when a creator changes the category, the save itself moves each tagged
--     question to the same-named topic of the new exam, or clears it and
--     queues it (exams_topic_requeue);
--   - a copied row ("Duplicate exam") keeps only a topic of its new paper's
--     exam (parsed_questions_topic_guard);
--   - the worker measures a unit against its paper's category as it is when
--     the unit's rows are locked, and does not inherit, keep or show the
--     tagger another exam's topic (topic_tagger_claim); apply refuses one
--     (topic_tagger_apply);
--   - the reconcile's backstop heals anything that slipped past all of that.
-- The one window: a question someone was writing at the instant of the
-- category save keeps its old topic until the next claim of it or the
-- backstop's next full sweep (every ten minutes, while the scheduler runs).
-- Merging or renaming exam ROOTS in the admin console is the one deliberate
-- way to make a category resolve to another root; that is the admin's call.
--
-- WHAT IT MUST NEVER DO
-- Break authoring. Three triggers land on parsed_questions and one on exams.
-- Each is WHEN-gated so it does not even run on an ordinary save, a reorder or
-- an import; none of them can raise on those paths; and the two that do
-- bookkeeping swallow their own errors. A creator's whole-row save that carries
-- a stale topic succeeds and changes nothing, rather than failing.
--
-- Nothing here is on the student path: no trigger, policy, view or query is
-- added to attempts, responses or exam-taking, and the student view
-- (parsed_questions_student) keeps its fixed column list, so topics do not
-- reach students.
--
-- COST
-- Paste time: two nullable columns and two partial indexes on parsed_questions
-- (no table rewrite; a brief exclusive lock). Run time: nothing on a normal
-- question save. A category change costs one pass over that paper's questions,
-- and a copied row that carries a topic a few indexed lookups; nothing else pays
-- anything. The worker's own statements are bounded per call — a claim
-- touches at most its limit of queue rows through indexes, and the reconcile
-- that feeds the queue is one anti-join over the untagged index. All of it runs
-- on the cold path, once a minute at most, and only while there is work.
--
-- Requires (apply first): 20261128000000_profiles_last_active.sql — section 12
-- carries its admin_get_all_users forward with one more column.
-- Idempotent: safe to re-run. Re-pasting never rotates the worker's secret.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'last_active_at'
  ) THEN
    RAISE EXCEPTION 'apply 20261128000000_profiles_last_active.sql first — admin_get_all_users below returns last_active_at';
  END IF;
END $$;


-- ============================================================
-- 1. syllabus_norm_key — the single definition of "the same name"
--
-- The JavaScript twin is normKey() in the starter-syllabus validator; the two
-- must agree byte for byte, and src/__tests__/question-topics-db.test.mjs
-- compares them on a fixed table and on a few hundred generated names.
--
--   1. lower-case                      (ASCII by translate(), see below)
--   2. "&" becomes " and "
--   3. apostrophes and dots vanish     Newton's -> newtons, A.C. -> ac
--   4. anything else outside [a-z0-9] is a space
--   5. stop-words go; "a"/"an" go unless they are the last word ("Vitamin A")
--   6. each word is stemmed            irregular map first, then -ies -> -y or a
--                                      plain plural -s, then a trailing -e
--   7. words are sorted and joined     "Time, Speed and Distance" and
--                                      "Speed, Time & Distance" are one key
--
-- A name whose key is '' (Devanagari, punctuation only) cannot be stored.
--
-- WHY translate() AND NOT lower(). lower() follows the database locale: on
-- glibc it turns a capital dotted I into a plain "i", where JavaScript yields
-- "i" plus a combining dot — so the two would file one name under different
-- keys depending on which machine computed it. Only two characters outside
-- ASCII lower-case into ASCII at all (the dotted capital I and the Kelvin
-- sign); both are spelled out here and everything else is left alone, which
-- makes the key identical on every locale and identical to the JavaScript.
-- The sort is COLLATE "C" for the same reason. Every non-ASCII character is
-- written as chr() so a paste through the wrong encoding cannot corrupt it.
--
-- CHANGING THIS FUNCTION LATER rewrites what "the same name" means, and the
-- stored keys do not follow on their own. After any change run
--     UPDATE public.syllabus_nodes   SET name = name;
--     UPDATE public.syllabus_aliases SET norm_key = public.syllabus_norm_key(name);
-- and expect the unique indexes to object where two entries have just become
-- one: merge those first (admin_syllabus_merge).
-- ============================================================
CREATE OR REPLACE FUNCTION public.syllabus_norm_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  SELECT coalesce(string_agg(st.stem, ' ' ORDER BY st.stem COLLATE "C"), '')
  FROM (
    SELECT
      CASE
        WHEN irr.map ? t.tok THEN irr.map ->> t.tok
        WHEN length(cut.s) > 3 AND right(cut.s, 1) = 'e' THEN left(cut.s, -1)
        ELSE cut.s
      END AS stem
    FROM (
      SELECT string_to_array(
               btrim(regexp_replace(
                 translate(
                   replace(
                     replace(
                       translate(coalesce(p_name, ''),
                                 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' || chr(8490),
                                 'abcdefghijklmnopqrstuvwxyzk'),
                       chr(304), 'i '),
                     '&', ' and '),
                   chr(39) || chr(8217) || chr(8216) || chr(96) || '.', ''),
                 '[^a-z0-9]+', ' ', 'g')),
               ' ') AS toks
    ) src
    CROSS JOIN LATERAL unnest(src.toks) WITH ORDINALITY AS t(tok, pos)
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN length(t.tok) > 4 AND right(t.tok, 3) = 'ies' THEN left(t.tok, -3) || 'y'
               WHEN length(t.tok) > 3 AND right(t.tok, 1) = 's'
                    AND right(t.tok, 2) NOT IN ('ss', 'us', 'is') THEN left(t.tok, -1)
               ELSE t.tok
             END AS s
    ) cut
    CROSS JOIN (
      SELECT '{
        "lenses":"lens","lens":"lens","biases":"bias","bias":"bias","matrices":"matrix",
        "matrix":"matrix","indices":"index","indexes":"index","index":"index","vertices":"vertex",
        "vertex":"vertex","axes":"axis","axis":"axis","analyses":"analysis","analysis":"analysis",
        "hypotheses":"hypothesis","hypothesis":"hypothesis","syntheses":"synthesis",
        "synthesis":"synthesis","formulae":"formula","formulas":"formula","formula":"formula",
        "nuclei":"nucleus","nucleus":"nucleus","radii":"radius","radius":"radius","foci":"focus",
        "focus":"focus","loci":"locus","locus":"locus","media":"medium","medium":"medium",
        "data":"data","datum":"data","phenomena":"phenomenon","phenomenon":"phenomenon",
        "criteria":"criterion","criterion":"criterion","series":"series","species":"species",
        "maths":"mathematic","math":"mathematic","mathematics":"mathematic",
        "mathematical":"mathematic","stats":"statistic","statistics":"statistic",
        "statistical":"statistic","gas":"gas","gases":"gas","bases":"base","base":"base",
        "basis":"basis","plus":"plus","minus":"minus","versus":"versus","vs":"versus",
        "atlas":"atlas","canvas":"canvas","chaos":"chaos","cosmos":"cosmos","has":"has","was":"was",
        "does":"does","this":"this","is":"is","us":"us","bus":"bus","gps":"gps","dbms":"dbms",
        "os":"os","ics":"ics","news":"news","physics":"physic","economics":"economic",
        "civics":"civic","ethics":"ethic","politics":"politic","genetics":"genetic",
        "kinematics":"kinematic","dynamics":"dynamic","optics":"optic","electronics":"electronic",
        "mechanics":"mechanic","thermodynamics":"thermodynamic","electrostatics":"electrostatic",
        "statics":"static","analytics":"analytic","logistics":"logistic"
      }'::jsonb AS map
    ) irr
    WHERE t.tok <> ''
      AND t.tok NOT IN ('the', 'of', 'and', 'in', 'on', 'for', 'to', 'with', 'by', 'from',
                        'into', 'at', 'as', 'its', 'their', 'or')
      AND NOT (t.tok IN ('a', 'an') AND t.pos < cardinality(src.toks))
  ) st
$$;

COMMENT ON FUNCTION public.syllabus_norm_key(text) IS
  'Canonical key of a syllabus name: two names with the same key are the same entry. Mirrors normKey() in the starter-syllabus validator byte for byte. Changing it requires rewriting every stored key: UPDATE public.syllabus_nodes SET name = name; UPDATE public.syllabus_aliases SET norm_key = public.syllabus_norm_key(name); and merging whatever then collides.';


-- ============================================================
-- 2. syllabus_nodes — the tree
--
--   level 1  the exam, matched to exams.exam_category by name
--   level 2  subject        level 3  chapter        level 4  topic
--
-- level and root_id are derived, never trusted: the shape trigger below reads
-- them off the parent on every write. root_id repeats on every row so "all of
-- JEE Main" is one indexed lookup instead of a recursive walk.
--
--   origin         seed (starter syllabus) / ai (Gemini proposed it) /
--                  admin (typed in the console) / system (an exam root created
--                  the first time a question of that category was claimed)
--   review_status  'pending' only for what the AI invented. Pending entries are
--                  live at once — questions already point at them — and wait in
--                  the admin console for approve / rename / merge / reject.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.syllabus_nodes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id     uuid NULL REFERENCES public.syllabus_nodes(id) ON DELETE CASCADE,
  root_id       uuid NOT NULL REFERENCES public.syllabus_nodes(id) ON DELETE CASCADE,
  level         smallint NOT NULL CHECK (level BETWEEN 1 AND 4),
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  norm_key      text GENERATED ALWAYS AS (public.syllabus_norm_key(name)) STORED CHECK (norm_key <> ''),
  origin        text NOT NULL DEFAULT 'admin' CHECK (origin IN ('seed', 'ai', 'admin', 'system')),
  review_status text NOT NULL DEFAULT 'approved' CHECK (review_status IN ('approved', 'pending')),
  created_by    uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((level = 1) = (parent_id IS NULL))
);

COMMENT ON TABLE public.syllabus_nodes IS
  'Syllabus tree: level 1 exam, 2 subject, 3 chapter, 4 topic. norm_key (generated) plus a unique index per parent is what keeps two spellings of one entry from both existing. Readable by everyone, written only through the admin_syllabus_* and topic_tagger_* functions.';

-- One exam root per key, one child per key under each parent.
CREATE UNIQUE INDEX IF NOT EXISTS syllabus_nodes_root_key
  ON public.syllabus_nodes (norm_key) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS syllabus_nodes_child_key
  ON public.syllabus_nodes (parent_id, norm_key) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_syllabus_nodes_root_level
  ON public.syllabus_nodes (root_id, level);
CREATE INDEX IF NOT EXISTS idx_syllabus_nodes_parent
  ON public.syllabus_nodes (parent_id);
CREATE INDEX IF NOT EXISTS idx_syllabus_nodes_pending
  ON public.syllabus_nodes (created_at) WHERE review_status = 'pending';

-- The shape trigger. A node's level and root are whatever its parent says, so
-- no caller can file a chapter under a topic or leave a subtree pointing at the
-- wrong exam. A node whose PARENT changed gets its own root corrected here; its
-- descendants are re-derived, one level at a time, by the merge code that moved
-- it (a single statement over a whole subtree could visit a child before its
-- parent and read the old root).
CREATE OR REPLACE FUNCTION public.syllabus_nodes_shape()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_parent_level smallint;
  v_parent_root  uuid;
BEGIN
  NEW.name := btrim(regexp_replace(NEW.name, '\s+', ' ', 'g'));

  IF NEW.parent_id IS NULL THEN
    NEW.level := 1;
    NEW.root_id := NEW.id;
  ELSE
    SELECT p.level, p.root_id INTO v_parent_level, v_parent_root
    FROM public.syllabus_nodes p
    WHERE p.id = NEW.parent_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: the entry this was to be filed under no longer exists.';
    END IF;
    IF v_parent_level >= 4 THEN
      RAISE EXCEPTION 'SYLLABUS_TOO_DEEP: a topic is the last level — nothing can be filed under it.';
    END IF;
    NEW.level := v_parent_level + 1;
    NEW.root_id := v_parent_root;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS syllabus_nodes_shape ON public.syllabus_nodes;
CREATE TRIGGER syllabus_nodes_shape
  BEFORE INSERT OR UPDATE ON public.syllabus_nodes
  FOR EACH ROW
  EXECUTE FUNCTION public.syllabus_nodes_shape();

-- A syllabus is not a secret: anyone may read it, nobody writes it directly.
ALTER TABLE public.syllabus_nodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Syllabus is readable by everyone" ON public.syllabus_nodes;
CREATE POLICY "Syllabus is readable by everyone"
  ON public.syllabus_nodes
  FOR SELECT
  USING (true);

-- REVOKE ALL rather than INSERT/UPDATE/DELETE: a Supabase project grants every
-- privilege on a new table to these roles, and TRUNCATE is not subject to row
-- level security at all.
REVOKE ALL ON TABLE public.syllabus_nodes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.syllabus_nodes TO anon, authenticated;
GRANT ALL ON TABLE public.syllabus_nodes TO service_role;


-- ============================================================
-- 3. syllabus_aliases — retired spellings
--
-- When an entry is renamed, or folded into another by a merge, its old spelling
-- is kept here pointing at the entry that survived. "Kinematics 1D" merged into
-- "Motion in a Straight Line" stays findable under its old name, so the worker
-- does not re-create what the admin just removed.
--
-- An alias is never kept for a key a live sibling owns: the live entry wins,
-- and a shadowed alias would only be a lie waiting for that entry to be renamed.
-- Read only through the admin functions.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.syllabus_aliases (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id  uuid NULL REFERENCES public.syllabus_nodes(id) ON DELETE CASCADE,
  norm_key   text NOT NULL,
  name       text NOT NULL,
  node_id    uuid NOT NULL REFERENCES public.syllabus_nodes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.syllabus_aliases IS
  'Retired spellings of syllabus entries: (parent_id, norm_key) now means node_id. Written by rename and merge, read by syllabus_find_child.';

CREATE UNIQUE INDEX IF NOT EXISTS syllabus_aliases_root_key
  ON public.syllabus_aliases (norm_key) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS syllabus_aliases_child_key
  ON public.syllabus_aliases (parent_id, norm_key) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_syllabus_aliases_node
  ON public.syllabus_aliases (node_id);

ALTER TABLE public.syllabus_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.syllabus_aliases FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.syllabus_aliases TO service_role;


-- ============================================================
-- 4. Internal helpers
--
-- None of these is callable from a browser (section 13 locks them to the
-- service role). They are SECURITY INVOKER on purpose: reached through one of
-- the SECURITY DEFINER functions below they run as its owner, and reached any
-- other way they have no more power than the caller already had.
-- ============================================================

-- AI output hygiene: Gemini likes to wrap a name in quotes or end it with a
-- full stop. The key ignores both, but the name is what people read.
CREATE OR REPLACE FUNCTION public.syllabus_clean_name(p_name text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  -- space, straight and curly quotes, backtick
  v_wrap constant text := ' ' || chr(34) || chr(39) || chr(96)
                          || chr(8220) || chr(8221) || chr(8216) || chr(8217);
  v_name text := regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g');
BEGIN
  v_name := btrim(v_name, v_wrap);
  v_name := rtrim(v_name, ' .,;:');
  v_name := btrim(v_name, v_wrap);
  v_name := rtrim(v_name, ' .,;:');
  RETURN btrim(left(v_name, 120));
END;
$$;

-- An exam's root is named after its category. No category, or one with nothing
-- a key can be made from, is filed under 'Others'.
CREATE OR REPLACE FUNCTION public.syllabus_exam_root_name(p_category text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  -- Cleaned exactly as syllabus_resolve_child cleans a name (spaces collapsed,
  -- cut to 120 characters), so the root the claim creates is the root every
  -- later lookup finds, however long the category is.
  SELECT CASE
           WHEN public.syllabus_norm_key(c.name) = '' THEN 'Others'
           ELSE c.name
         END
  FROM (SELECT btrim(left(btrim(regexp_replace(coalesce(p_category, ''), '\s+', ' ', 'g')), 120)) AS name) c
$$;

-- The live entry under a parent with exactly this key (roots when the parent is
-- NULL). Two branches so each one matches its own partial unique index.
CREATE OR REPLACE FUNCTION public.syllabus_live_child(p_parent uuid, p_key text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_key IS NULL OR p_key = '' THEN
    RETURN NULL;
  END IF;
  IF p_parent IS NULL THEN
    SELECT n.id INTO v_id FROM public.syllabus_nodes n
    WHERE n.parent_id IS NULL AND n.norm_key = p_key;
  ELSE
    SELECT n.id INTO v_id FROM public.syllabus_nodes n
    WHERE n.parent_id = p_parent AND n.norm_key = p_key;
  END IF;
  RETURN v_id;
END;
$$;

-- What a name means under a parent today: the live entry with that key, else
-- whatever a retired spelling now points at, else nothing.
CREATE OR REPLACE FUNCTION public.syllabus_find_child(p_parent uuid, p_name text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_key text := public.syllabus_norm_key(p_name);
  v_id  uuid;
BEGIN
  IF v_key = '' THEN
    RETURN NULL;
  END IF;

  v_id := public.syllabus_live_child(p_parent, v_key);
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  IF p_parent IS NULL THEN
    SELECT a.node_id INTO v_id FROM public.syllabus_aliases a
    WHERE a.parent_id IS NULL AND a.norm_key = v_key;
  ELSE
    SELECT a.node_id INTO v_id FROM public.syllabus_aliases a
    WHERE a.parent_id = p_parent AND a.norm_key = v_key;
  END IF;
  RETURN v_id;
END;
$$;

-- Find, or create. Whatever the AI creates is 'pending'; everything else is
-- approved on arrival. Two workers proposing the same new name at the same
-- moment both end up holding the one row: the loser's INSERT hits the unique
-- index and it looks again.
CREATE OR REPLACE FUNCTION public.syllabus_resolve_child(p_parent uuid, p_name text, p_origin text)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_name   text := btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 120));
  v_origin text := coalesce(p_origin, 'admin');
  v_id     uuid;
BEGIN
  IF public.syllabus_norm_key(v_name) = '' THEN
    RAISE EXCEPTION 'SYLLABUS_NAME_INVALID: "%" has no English letters or digits to file it under.',
      left(coalesce(p_name, ''), 80);
  END IF;

  v_id := public.syllabus_find_child(p_parent, v_name);
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  BEGIN
    INSERT INTO public.syllabus_nodes (parent_id, name, origin, review_status)
    VALUES (p_parent, v_name, v_origin, CASE WHEN v_origin = 'ai' THEN 'pending' ELSE 'approved' END)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    v_id := public.syllabus_find_child(p_parent, v_name);
  END;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'SYLLABUS_NAME_INVALID: "%" could not be filed.', left(v_name, 80);
  END IF;
  RETURN v_id;
END;
$$;

-- "JEE Main > Physics > Laws of Motion > Friction". Four levels at most, so
-- three joins rather than a recursive walk.
CREATE OR REPLACE FUNCTION public.syllabus_node_path(p_node uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT concat_ws(' > ', n3.name, n2.name, n1.name, n0.name)
  FROM public.syllabus_nodes n0
  LEFT JOIN public.syllabus_nodes n1 ON n1.id = n0.parent_id
  LEFT JOIN public.syllabus_nodes n2 ON n2.id = n1.parent_id
  LEFT JOIN public.syllabus_nodes n3 ON n3.id = n2.parent_id
  WHERE n0.id = p_node
$$;

-- An entry and everything filed under it.
CREATE OR REPLACE FUNCTION public.syllabus_subtree_ids(p_node uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH RECURSIVE sub AS (
    SELECT n.id FROM public.syllabus_nodes n WHERE n.id = p_node
    UNION ALL
    SELECT c.id FROM public.syllabus_nodes c JOIN sub ON c.parent_id = sub.id
  )
  SELECT coalesce(array_agg(sub.id), ARRAY[]::uuid[]) FROM sub
$$;

-- Retire a spelling: (p_parent, key of p_name) now means p_node. Nothing is
-- kept when a live sibling owns that key.
CREATE OR REPLACE FUNCTION public.syllabus_add_alias(p_parent uuid, p_name text, p_node uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_key text := public.syllabus_norm_key(p_name);
BEGIN
  IF v_key = '' OR p_node IS NULL THEN
    RETURN;
  END IF;
  IF public.syllabus_live_child(p_parent, v_key) IS NOT NULL THEN
    RETURN;
  END IF;

  IF p_parent IS NULL THEN
    DELETE FROM public.syllabus_aliases a WHERE a.parent_id IS NULL AND a.norm_key = v_key;
  ELSE
    DELETE FROM public.syllabus_aliases a WHERE a.parent_id = p_parent AND a.norm_key = v_key;
  END IF;

  INSERT INTO public.syllabus_aliases (parent_id, norm_key, name, node_id)
  VALUES (p_parent, v_key, left(btrim(p_name), 120), p_node);
END;
$$;

-- The same Subject > Chapter > Topic, by name, under another exam's root — used
-- when an exam changes category. NULL unless the whole path exists there.
CREATE OR REPLACE FUNCTION public.syllabus_remap_topic(p_topic uuid, p_root uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_from_root uuid;
  v_subject   text;
  v_chapter   text;
  v_topic     text;
  v_id        uuid;
BEGIN
  SELECT tp.root_id, sj.name, ch.name, tp.name
    INTO v_from_root, v_subject, v_chapter, v_topic
  FROM public.syllabus_nodes tp
  JOIN public.syllabus_nodes ch ON ch.id = tp.parent_id
  JOIN public.syllabus_nodes sj ON sj.id = ch.parent_id
  WHERE tp.id = p_topic AND tp.level = 4;
  IF NOT FOUND OR p_root IS NULL THEN
    RETURN NULL;
  END IF;
  IF v_from_root = p_root THEN
    RETURN p_topic;
  END IF;

  v_id := public.syllabus_find_child(p_root, v_subject);
  IF v_id IS NULL THEN RETURN NULL; END IF;
  v_id := public.syllabus_find_child(v_id, v_chapter);
  IF v_id IS NULL THEN RETURN NULL; END IF;
  v_id := public.syllabus_find_child(v_id, v_topic);
  IF v_id IS NULL THEN RETURN NULL; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.syllabus_nodes n
    WHERE n.id = v_id AND n.level = 4 AND n.root_id = p_root
  ) THEN
    RETURN NULL;
  END IF;
  RETURN v_id;
END;
$$;

-- Question text as a person would read it: tags and &nbsp; gone, whitespace
-- collapsed. Used for "is there anything here to classify" and for snippets.
CREATE OR REPLACE FUNCTION public.question_topic_plain_text(p_html text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT btrim(regexp_replace(
           translate(
             regexp_replace(
               regexp_replace(coalesce(p_html, ''), '<[^>]*>', ' ', 'g'),
               '&nbsp;', ' ', 'gi'),
             chr(160) || chr(8203) || chr(65279), '   '),
           '\s+', ' ', 'g'))
$$;

-- "Has content" — the same rule the exam page applies (questionHasContent):
-- readable text, OR an image, OR an inline <img>. A twin placeholder born with
-- text '' has none, and is not worth a Gemini call until someone fills it in.
CREATE OR REPLACE FUNCTION public.question_has_topic_content(p_text text, p_image_url text, p_image_urls text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT public.question_topic_plain_text(p_text) <> ''
      OR coalesce(p_image_url, '') <> ''
      OR coalesce(cardinality(p_image_urls), 0) > 0
      OR position('<img' IN coalesce(p_text, '')) > 0
$$;


-- ============================================================
-- 5. parsed_questions.topic_id / topic_source
--
--   topic_id      a level-4 node. NO ACTION on delete: an entry that questions
--                 use cannot vanish — it has to be merged or rejected, both of
--                 which move the questions first.
--   topic_source  'ai' or 'manual'. A manual tag is never overwritten by the
--                 worker.
--
-- No CHECK ties the two columns together. A rule like "source set if and only
-- if topic set" would turn a client that sends one without the other into a
-- failed save, and nothing here may do that.
-- ============================================================
ALTER TABLE public.parsed_questions ADD COLUMN IF NOT EXISTS topic_id uuid;
ALTER TABLE public.parsed_questions ADD COLUMN IF NOT EXISTS topic_source text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.parsed_questions'::regclass
      AND conname = 'parsed_questions_topic_id_fkey'
  ) THEN
    ALTER TABLE public.parsed_questions
      ADD CONSTRAINT parsed_questions_topic_id_fkey
      FOREIGN KEY (topic_id) REFERENCES public.syllabus_nodes(id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.parsed_questions'::regclass
      AND conname = 'parsed_questions_topic_source_check'
  ) THEN
    ALTER TABLE public.parsed_questions
      ADD CONSTRAINT parsed_questions_topic_source_check
      CHECK (topic_source IS NULL OR topic_source IN ('ai', 'manual'));
  END IF;
END $$;

COMMENT ON COLUMN public.parsed_questions.topic_id IS
  'The syllabus topic (a level-4 syllabus_nodes row under the exam''s root) this question belongs to. Written by the topic-tagger worker and by set_question_topic; a browser cannot change it directly.';
COMMENT ON COLUMN public.parsed_questions.topic_source IS
  'Who chose topic_id: ''ai'' (the worker) or ''manual'' (a person). Manual tags are never overwritten by the worker.';

-- Untagged, newest first — what the queue is fed from. Shrinks to almost
-- nothing once the backlog is tagged.
CREATE INDEX IF NOT EXISTS idx_pq_untagged
  ON public.parsed_questions (created_at DESC) WHERE topic_id IS NULL;
-- "Which questions use this entry" — merges, counts, the in-use check.
CREATE INDEX IF NOT EXISTS idx_pq_topic
  ON public.parsed_questions (topic_id) WHERE topic_id IS NOT NULL;


-- ============================================================
-- 6. The queue, the worker's state, and its run log
-- ============================================================

-- One row per question that still needs the worker. No row and no topic = the
-- reconcile will add one within a minute. A creator never reads this table:
-- "pending" on the exam page is simply topic_id IS NULL on their own row.
--
--   reason          new / backfill   untagged (created in the last 2 days / older)
--                   edited           an AI-tagged question's content changed
--                   exam_changed     its paper moved to another category and its
--                                    topic had no same-named twin there (it was
--                                    cleared), or the row was busy at that moment
--                   retag            a person sent it back to automatic
--   priority        0 fresh work, 1 the backlog
--   attempts        question-level failures only. 5 or more = "needs attention".
--   next_attempt_at when it may next be claimed. Also the lease: a claim pushes
--                   it forward, so an abandoned claim simply comes due again.
--   last_error      why the last attempt failed. 'empty: …' marks a question
--                   with nothing to classify yet.
--   claim_run       the run whose lease this is. Anything that re-queues the
--                   row (an edit, a category change, "back to automatic")
--                   clears it, so an answer made for the old content is not
--                   written and does not consume the new request.
CREATE TABLE IF NOT EXISTS public.question_topic_queue (
  question_id     uuid PRIMARY KEY REFERENCES public.parsed_questions(id) ON DELETE CASCADE,
  reason          text NOT NULL DEFAULT 'new'
                  CHECK (reason IN ('new', 'backfill', 'edited', 'exam_changed', 'retag')),
  priority        smallint NOT NULL DEFAULT 0,
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  seq             bigint GENERATED BY DEFAULT AS IDENTITY,
  enqueued_at     timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  claim_run       uuid
);
ALTER TABLE public.question_topic_queue ADD COLUMN IF NOT EXISTS claim_run uuid;

COMMENT ON TABLE public.question_topic_queue IS
  'Questions waiting for the topic-tagger worker. next_attempt_at is both the retry time and the lease. Written only by the topic_tagger_* functions and the requeue triggers.';

CREATE INDEX IF NOT EXISTS idx_question_topic_queue_due
  ON public.question_topic_queue (priority, next_attempt_at, seq);
-- "Is anything due at all?" (every tick): a seek, not a walk of the whole
-- priority-first index when nothing is due.
CREATE INDEX IF NOT EXISTS idx_question_topic_queue_next
  ON public.question_topic_queue (next_attempt_at);

ALTER TABLE public.question_topic_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.question_topic_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.question_topic_queue TO service_role;

-- The worker's one row of state.
--
--   secret         what pg_cron presents to the edge function (the function has
--                  no user JWT to check when the scheduler calls it). Generated
--                  once below and never rotated by a re-paste.
--   function_url   where the scheduler posts. Set by the cron migration.
--   running_until  single-flight: a run holds this until it finishes or the
--                  time passes, whichever is first.
--   paused_until / pause_reason   the worker pausing ITSELF (daily budget used,
--                  every key resting) and saying why.
--   model_chain / model_notes     what model discovery found, and which models
--                  are dead or slow right now.
--   reconciled_at  when the reconcile last swept EVERY untagged question to the
--                  end; between sweeps it only looks at the last few minutes.
CREATE TABLE IF NOT EXISTS public.topic_tagger_state (
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  secret          text NOT NULL,
  function_url    text,
  enabled         boolean NOT NULL DEFAULT true,
  running_until   timestamptz,
  paused_until    timestamptz,
  pause_reason    text,
  model_chain     jsonb,
  model_notes     jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_tick_at    timestamptz,
  last_request_id bigint,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  reconciled_at   timestamptz
);
ALTER TABLE public.topic_tagger_state ADD COLUMN IF NOT EXISTS reconciled_at timestamptz;

COMMENT ON TABLE public.topic_tagger_state IS
  'Single row: the topic-tagger worker''s switch, lease, pause, model chain and the secret the scheduler presents. Never readable by a browser; the admin console sees a secret-free projection through admin_topic_tagger_health.';

INSERT INTO public.topic_tagger_state (id, secret)
VALUES (true, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.topic_tagger_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.topic_tagger_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.topic_tagger_state TO service_role;

-- A Gemini key that refused us rests until a stated time. Kept here, not in the
-- edge function's memory, because every invocation is a fresh isolate.
CREATE TABLE IF NOT EXISTS public.topic_tagger_key_rest (
  slot       text PRIMARY KEY CHECK (slot IN ('primary', 'fallback', 'fallback2', 'fallback3')),
  until      timestamptz NOT NULL,
  reason     text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.topic_tagger_key_rest ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.topic_tagger_key_rest FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.topic_tagger_key_rest TO service_role;

-- One row per run of the worker: what it claimed, tagged and spent, and what
-- stopped it. The admin console shows the last ten.
CREATE TABLE IF NOT EXISTS public.topic_tagger_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger      text NOT NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  claimed      int NOT NULL DEFAULT 0,
  tagged       int NOT NULL DEFAULT 0,
  inherited    int NOT NULL DEFAULT 0,
  failed       int NOT NULL DEFAULT 0,
  released     int NOT NULL DEFAULT 0,
  new_nodes    int NOT NULL DEFAULT 0,
  gemini_calls int NOT NULL DEFAULT 0,
  models       jsonb,
  note         text,
  error        text
);

CREATE INDEX IF NOT EXISTS idx_topic_tagger_runs_started
  ON public.topic_tagger_runs (started_at DESC);

ALTER TABLE public.topic_tagger_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.topic_tagger_runs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.topic_tagger_runs TO service_role;


-- ============================================================
-- 7. Triggers on parsed_questions and exams
--
-- THE RULE FOR EVERYTHING IN THIS SECTION: a question or exam write that worked
-- yesterday works today. So each trigger has a WHEN clause that keeps it from
-- running at all on an ordinary write, the guards correct instead of refusing,
-- and the bookkeeping triggers catch their own errors.
-- ============================================================

-- What a topic carried into a new row of this section may be: the topic itself
-- when it is a topic of the section's paper's exam, else the topic of the same
-- Subject > Chapter > Topic name under that exam, else nothing. The insert
-- guard below asks this for every row a browser inserts WITH a topic.
--
-- SECURITY DEFINER because the guard runs as the inserting browser, which may
-- neither call the syllabus helpers nor read syllabus_aliases (section 13).
-- So it must not become a way to read somebody else's paper: it answers only
-- for a paper the caller owns, or for a caller with no user at all (the SQL
-- editor, the service role), and NULL for everything else. A creator inserting
-- into another creator's paper is refused by row level security anyway.
CREATE OR REPLACE FUNCTION public.question_topic_for_section(p_topic uuid, p_section uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner    uuid;
  v_category text;
  v_root     uuid;
BEGIN
  IF p_topic IS NULL OR p_section IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT e.user_id, e.exam_category INTO v_owner, v_category
  FROM public.sections s
  JOIN public.exams e ON e.id = s.exam_id
  WHERE s.id = p_section;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM v_owner THEN
    RETURN NULL;
  END IF;

  v_root := public.syllabus_find_child(NULL, public.syllabus_exam_root_name(v_category));
  IF v_root IS NULL THEN
    RETURN NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.syllabus_nodes n
    WHERE n.id = p_topic AND n.level = 4 AND n.root_id = v_root
  ) THEN
    RETURN p_topic;
  END IF;
  RETURN public.syllabus_remap_topic(p_topic, v_root);
END;
$$;

-- The guards. A browser may not set or change a topic by writing the columns —
-- it goes through set_question_topic, which checks ownership, the grant and the
-- exam's own syllabus. But "may not" must not mean "the save fails":
--
--   INSERT  runs only when the row CARRIES a topic. That is the "Duplicate
--           exam" flow, which copies every column of the source row. A topic
--           of the new paper's own exam is kept, so the copy is born tagged and
--           costs no Gemini call. A topic of ANOTHER exam (the copy's category
--           differs from the source's, or was read from a stale page) becomes
--           the same-named topic of this exam where there is one, and is
--           cleared otherwise; anything that is not a topic at all is cleared.
--           A cleared row reads "pending" and the worker tags it later.
--   UPDATE  runs only when a topic column would CHANGE, and puts the old values
--           back. A whole-row save from a tab that still holds last minute's
--           topic succeeds and changes nothing.
--
-- Same role gate as exams_enforce_paper_type_grant (20260840000000): SECURITY
-- DEFINER functions run as their owner, the SQL editor as postgres, the worker
-- as service_role — all pass untouched. Only the roles a browser can hold are
-- corrected. That gate reads current_user, so the guard itself stays SECURITY
-- INVOKER and asks question_topic_for_section for what it may not look up.
CREATE OR REPLACE FUNCTION public.parsed_questions_topic_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.topic_id := OLD.topic_id;
    NEW.topic_source := OLD.topic_source;
    RETURN NEW;
  END IF;

  -- INSERT. Anything unexpected in here must end as "no topic", never as an
  -- error: this runs inside a creator's insert. That includes the helper being
  -- out of reach (a botched grant): the call raises and the handler clears.
  BEGIN
    IF NEW.topic_id IS NOT NULL THEN
      NEW.topic_id := public.question_topic_for_section(NEW.topic_id, NEW.section_id);
    END IF;
    IF NEW.topic_id IS NOT NULL THEN
      IF NEW.topic_source IS DISTINCT FROM 'manual' THEN
        NEW.topic_source := 'ai';
      END IF;
    ELSE
      NEW.topic_id := NULL;
      NEW.topic_source := NULL;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NEW.topic_id := NULL;
    NEW.topic_source := NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS parsed_questions_topic_guard_ins ON public.parsed_questions;
CREATE TRIGGER parsed_questions_topic_guard_ins
  BEFORE INSERT ON public.parsed_questions
  FOR EACH ROW
  WHEN (NEW.topic_id IS NOT NULL OR NEW.topic_source IS NOT NULL)
  EXECUTE FUNCTION public.parsed_questions_topic_guard();

DROP TRIGGER IF EXISTS parsed_questions_topic_guard_upd ON public.parsed_questions;
CREATE TRIGGER parsed_questions_topic_guard_upd
  BEFORE UPDATE ON public.parsed_questions
  FOR EACH ROW
  WHEN (NEW.topic_id IS DISTINCT FROM OLD.topic_id OR NEW.topic_source IS DISTINCT FROM OLD.topic_source)
  EXECUTE FUNCTION public.parsed_questions_topic_guard();

-- Content changed. The WHEN clause compares VALUES, not just the column list:
-- a drag-to-reorder upserts the whole section with text in its SET list and
-- every value unchanged, and must not re-queue a single question.
--
--   untagged        its queue row becomes due soon and starts over — a question
--                   parked as "empty", or one that kept failing, just got new
--                   content. No row yet? The reconcile adds one.
--   tagged by AI    queued as 'edited', three minutes out, so a burst of edits
--                   is one re-tag. The old topic stays until the new one lands.
--   tagged by hand  nothing. A person's choice survives an edit.
CREATE OR REPLACE FUNCTION public.parsed_questions_topic_requeue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_err text;
BEGIN
  BEGIN
    IF NEW.topic_id IS NULL THEN
      UPDATE public.question_topic_queue
         SET next_attempt_at = LEAST(next_attempt_at, now() + interval '90 seconds'),
             attempts = 0,
             last_error = NULL,
             claim_run = NULL,
             updated_at = now()
       WHERE question_id = NEW.id;
    ELSIF NEW.topic_source IS DISTINCT FROM 'manual' THEN
      INSERT INTO public.question_topic_queue
             (question_id, reason, priority, attempts, next_attempt_at, last_error)
      VALUES (NEW.id, 'edited', 0, 0, now() + interval '3 minutes', NULL)
      ON CONFLICT (question_id) DO UPDATE
         SET reason = 'edited',
             priority = 0,
             attempts = 0,
             next_attempt_at = now() + interval '3 minutes',
             last_error = NULL,
             claim_run = NULL,
             updated_at = now();
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Never fail the save (P1), but say so where the admin console looks.
    v_err := SQLERRM;
    BEGIN
      INSERT INTO public.topic_tagger_runs (trigger, finished_at, error)
      VALUES ('requeue', now(), left('a content edit was not re-queued: ' || v_err, 500));
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS parsed_questions_topic_requeue ON public.parsed_questions;
CREATE TRIGGER parsed_questions_topic_requeue
  AFTER UPDATE OF text, image_url, image_urls ON public.parsed_questions
  FOR EACH ROW
  WHEN (OLD.text IS DISTINCT FROM NEW.text
        OR OLD.image_url IS DISTINCT FROM NEW.image_url
        OR OLD.image_urls IS DISTINCT FROM NEW.image_urls)
  EXECUTE FUNCTION public.parsed_questions_topic_requeue();

-- The exam moved to another category. A question's exam IS its paper's
-- category, so from this statement on its old topic belongs to the wrong
-- exam's syllabus — and it must not stay there for as long as the worker
-- happens to be paused, failing, or switched off. So, in the creator's own
-- save, for every TAGGED question of the paper:
--
--   the same Subject > Chapter > Topic exists by name under the new exam
--       → the question moves to it at once, keeping who chose it. No queue
--         row, no Gemini call. A queue row it already had is left as it was.
--   it does not (or the new exam has no syllabus yet)
--       → the topic is cleared, so the question reads "pending", and it is
--         queued 'exam_changed' exactly as an untagged question would be: the
--         claim classifies it against the new exam only.
--
-- Rows are taken without waiting (SKIP LOCKED, P1). A row someone is writing
-- at this very instant — a creator's save, a worker run — keeps its topic and
-- is queued 'exam_changed' as before; the claim and the reconcile's backstop
-- bring it home. The lock is FOR NO KEY UPDATE, the strength the UPDATE below
-- takes anyway: a plain FOR UPDATE would also skip every question a student's
-- answer insert is touching (its foreign key holds KEY SHARE on the row) and
-- make those inserts wait for this save.
--
-- Cost: one pass over this paper's questions and one name lookup per distinct
-- topic, paid only when a category actually changes. An ordinary save never
-- runs this trigger (WHEN clause), and a re-spelling — or a category whose old
-- name is an alias of the new one — lands on the same root and does nothing.
CREATE OR REPLACE FUNCTION public.exams_topic_requeue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_name text;
  v_new_name text;
  v_old_root uuid;
  v_new_root uuid;
  v_locked   uuid[];
  v_old      uuid;
  v_new      uuid;
  v_err      text;
  v_lock_timeout text;
BEGIN
  BEGIN
    v_old_name := public.syllabus_exam_root_name(OLD.exam_category);
    v_new_name := public.syllabus_exam_root_name(NEW.exam_category);
    IF public.syllabus_norm_key(v_old_name) = public.syllabus_norm_key(v_new_name) THEN
      RETURN NULL;
    END IF;

    v_old_root := public.syllabus_find_child(NULL, v_old_name);
    v_new_root := public.syllabus_find_child(NULL, v_new_name);
    IF v_old_root IS NOT NULL AND v_old_root = v_new_root THEN
      RETURN NULL;
    END IF;

    -- The tagged questions nobody is writing right now.
    SELECT coalesce(array_agg(l.id), ARRAY[]::uuid[]) INTO v_locked
    FROM (
      SELECT q.id
      FROM public.parsed_questions q
      JOIN public.sections s ON s.id = q.section_id
      WHERE s.exam_id = NEW.id
        AND q.topic_id IS NOT NULL
      ORDER BY q.id
      FOR NO KEY UPDATE OF q SKIP LOCKED
    ) l;

    -- Remap or clear, one distinct topic at a time. The new root may not exist
    -- yet: then nothing maps and everything is cleared.
    FOR v_old IN
      SELECT DISTINCT q.topic_id FROM public.parsed_questions q WHERE q.id = ANY(v_locked)
    LOOP
      v_new := public.syllabus_remap_topic(v_old, v_new_root);
      IF v_new IS NULL THEN
        WITH cleared AS (
          UPDATE public.parsed_questions
             SET topic_id = NULL,
                 topic_source = NULL
           WHERE id = ANY(v_locked)
             AND topic_id = v_old
          RETURNING id
        )
        INSERT INTO public.question_topic_queue
               (question_id, reason, priority, attempts, next_attempt_at, last_error)
        SELECT c.id, 'exam_changed', 0, 0, now() + interval '1 minute', NULL
        FROM cleared c
        ON CONFLICT (question_id) DO UPDATE
           SET reason = 'exam_changed',
               priority = 0,
               attempts = 0,
               next_attempt_at = now() + interval '1 minute',
               last_error = NULL,
               claim_run = NULL,
               updated_at = now();
      ELSIF v_new <> v_old THEN
        UPDATE public.parsed_questions
           SET topic_id = v_new
         WHERE id = ANY(v_locked)
           AND topic_id = v_old;
      END IF;
    END LOOP;

    -- The rows that were busy keep their topic for now and go to the worker.
    --
    -- This is the one place where the trigger can WAIT while it holds the
    -- rows it locked above: a busy row's queue row may be held by the very
    -- statement that made the row busy — a creator's multi-row question save,
    -- whose own requeue trigger wrote it — and that statement may in turn be
    -- waiting for a row we hold. Postgres would break that cycle by
    -- cancelling whichever side waited first: the creator's save (P1). So
    -- this write gives up after 200ms, well before deadlock_timeout (1s): the
    -- creator's statement then simply waits for this save to commit. Rows not
    -- queued here keep their old topic until the reconcile's backstop. The
    -- block's rollback also restores lock_timeout.
    v_lock_timeout := current_setting('lock_timeout');
    BEGIN
      PERFORM set_config('lock_timeout', '200ms', true);
      INSERT INTO public.question_topic_queue
             (question_id, reason, priority, attempts, next_attempt_at, last_error)
      SELECT q.id, 'exam_changed', 0, 0, now() + interval '1 minute', NULL
      FROM public.parsed_questions q
      JOIN public.sections s ON s.id = q.section_id
      WHERE s.exam_id = NEW.id
        AND q.topic_id IS NOT NULL
        AND NOT (q.id = ANY(v_locked))
      ON CONFLICT (question_id) DO UPDATE
         SET reason = 'exam_changed',
             priority = 0,
             attempts = 0,
             next_attempt_at = now() + interval '1 minute',
             last_error = NULL,
             claim_run = NULL,
             updated_at = now();
      PERFORM set_config('lock_timeout', v_lock_timeout, true);
    EXCEPTION WHEN lock_not_available THEN
      NULL;
    END;
  EXCEPTION WHEN OTHERS THEN
    -- Never fail the save (P1), but say so where the admin console looks.
    -- Everything this block did is undone with it, so no paper is left half
    -- moved; the reconcile's backstop remaps or clears what it missed.
    v_err := SQLERRM;
    BEGIN
      INSERT INTO public.topic_tagger_runs (trigger, finished_at, error)
      VALUES ('requeue', now(), left('a category change was not re-queued: ' || v_err, 500));
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS exams_topic_requeue ON public.exams;
CREATE TRIGGER exams_topic_requeue
  AFTER UPDATE OF exam_category ON public.exams
  FOR EACH ROW
  WHEN (OLD.exam_category IS DISTINCT FROM NEW.exam_category)
  EXECUTE FUNCTION public.exams_topic_requeue();


-- ============================================================
-- 8. Worker functions — service role only
--
-- The topic-tagger edge function talks to the database through these and
-- nothing else. Each is SECURITY DEFINER, so the tables above need no policy
-- and no grant; section 13 takes EXECUTE away from every browser role.
-- ============================================================

-- The scheduler has no user to be: it proves itself with the stored secret.
CREATE OR REPLACE FUNCTION public.topic_tagger_secret_ok(p_secret text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_secret IS NOT NULL
     AND length(p_secret) >= 32
     AND EXISTS (SELECT 1 FROM public.topic_tagger_state s WHERE s.id AND s.secret = p_secret)
$$;

-- How long a question waits after its Nth failure. It never gives up: from the
-- fifth failure on it is retried daily and listed under "needs attention".
CREATE OR REPLACE FUNCTION public.topic_tagger_backoff(p_attempts int)
RETURNS interval
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
           WHEN coalesce(p_attempts, 1) <= 1 THEN interval '5 minutes'
           WHEN p_attempts = 2 THEN interval '30 minutes'
           WHEN p_attempts = 3 THEN interval '2 hours'
           WHEN p_attempts = 4 THEN interval '6 hours'
           ELSE interval '24 hours'
         END
$$;

-- Gemini's free-tier day turns over at midnight Pacific. A fixed eight-hour
-- offset from UTC is close enough and needs no time-zone database; computed in
-- UTC explicitly so the session's TimeZone setting cannot move the boundary.
CREATE OR REPLACE FUNCTION public.topic_tagger_day_start()
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT (date_trunc('day', (now() AT TIME ZONE 'UTC') - interval '8 hours') + interval '8 hours')
         AT TIME ZONE 'UTC'
$$;

-- Every untagged question that has no queue row gets one. This, not an INSERT
-- trigger, is how new questions reach the worker: a trigger would run inside
-- every import and every "Duplicate exam", and a duplicate arrives already
-- tagged. Newest first, so a creator who just added questions is served before
-- the backlog.
--
-- Cost: checking every untagged question is a walk of all of them, and it runs
-- every minute. So the full sweep runs until it comes up short of the limit
-- (it reached the end), then rests ten minutes; in between only questions
-- created in the last fifteen minutes are looked at — a short index range.
--
-- The full sweep, once it reaches the end, also runs the backstop below: any
-- tagged question whose topic is not under its paper's present exam is moved
-- to that exam's same-named topic or cleared, right here, without the worker.
CREATE OR REPLACE FUNCTION public.topic_tagger_reconcile(p_limit int DEFAULT 500)
RETURNS int
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit int := GREATEST(0, LEAST(coalesce(p_limit, 500), 5000));
  v_count int;
  v_full  boolean;
  r       record;
  v_new   uuid;
BEGIN
  SELECT s.reconciled_at IS NULL OR s.reconciled_at < now() - interval '10 minutes'
    INTO v_full
  FROM public.topic_tagger_state s WHERE s.id;
  v_full := coalesce(v_full, true);

  IF v_full THEN
    INSERT INTO public.question_topic_queue (question_id, reason, priority)
    SELECT q.id,
           CASE WHEN q.created_at > now() - interval '2 days' THEN 'new' ELSE 'backfill' END,
           CASE WHEN q.created_at > now() - interval '2 days' THEN 0 ELSE 1 END
    FROM public.parsed_questions q
    WHERE q.topic_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.question_topic_queue k WHERE k.question_id = q.id
      )
    ORDER BY q.created_at DESC, q.id
    LIMIT v_limit
    ON CONFLICT (question_id) DO NOTHING;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    IF v_count < v_limit THEN
      UPDATE public.topic_tagger_state s SET reconciled_at = now() WHERE s.id;

      -- Backstop for whatever left a tagged question under another root than
      -- its paper's present one: a category change the exams trigger missed
      -- (it swallows its errors) or could not lock, a root an admin edit
      -- re-pointed, a row written by a server-side writer. Whatever its queue
      -- state, the question is healed HERE, the same way the exams trigger
      -- does it: moved to the same-named topic of its own exam, or cleared.
      -- A cleared question must then be classified, so it gets a queue row if
      -- it has none, and a parked or backed-off row that no run holds becomes
      -- due now with a clean slate. A leased row is left to the run holding it.
      --
      -- Rows taken without waiting (P1; NO KEY, as in exams_topic_requeue, so
      -- a student's answer insert neither blocks nor is blocked by it), at
      -- most 500 per sweep. Not counted in
      -- the result. Only on the full sweep: the join over every exam is the
      -- expensive part.
      BEGIN
        FOR r IN
          SELECT q.id, q.topic_id, er.root
          FROM public.parsed_questions q
          JOIN public.syllabus_nodes n ON n.id = q.topic_id
          JOIN public.sections s ON s.id = q.section_id
          JOIN (
            SELECT e.id, public.syllabus_find_child(NULL, public.syllabus_exam_root_name(e.exam_category)) AS root
            FROM public.exams e
          ) er ON er.id = s.exam_id
          WHERE n.root_id IS DISTINCT FROM er.root
          LIMIT 500
          FOR NO KEY UPDATE OF q SKIP LOCKED
        LOOP
          v_new := public.syllabus_remap_topic(r.topic_id, r.root);
          IF v_new IS NOT NULL THEN
            UPDATE public.parsed_questions SET topic_id = v_new WHERE id = r.id;
          ELSE
            UPDATE public.parsed_questions SET topic_id = NULL, topic_source = NULL WHERE id = r.id;
            INSERT INTO public.question_topic_queue AS k
                   (question_id, reason, priority, attempts, next_attempt_at, last_error)
            VALUES (r.id, 'exam_changed', 0, 0, now(), NULL)
            ON CONFLICT (question_id) DO UPDATE
               SET attempts = 0,
                   next_attempt_at = now(),
                   last_error = NULL,
                   updated_at = now()
             WHERE k.claim_run IS NULL;
          END IF;
        END LOOP;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END IF;
  ELSE
    INSERT INTO public.question_topic_queue (question_id, reason, priority)
    SELECT q.id, 'new', 0
    FROM public.parsed_questions q
    WHERE q.topic_id IS NULL
      AND q.created_at > now() - interval '15 minutes'
      AND NOT EXISTS (
        SELECT 1 FROM public.question_topic_queue k WHERE k.question_id = q.id
      )
    ORDER BY q.created_at DESC, q.id
    LIMIT v_limit
    ON CONFLICT (question_id) DO NOTHING;
    GET DIAGNOSTICS v_count = ROW_COUNT;
  END IF;

  RETURN v_count;
END;
$$;

-- Start a run, or say exactly why not.
--
--   disabled         the admin switched tagging off
--   paused           the worker paused itself; "until" says when it resumes.
--                    Ignored for p_trigger = 'admin' — "Run now" means now.
--   already_running  single-flight: another run holds the lease
--
-- On success it also hands the function everything it needs to plan the run:
-- the remembered model chain, which keys are resting, how many Gemini calls
-- today has cost, and whether a PDF import is using the same keys right now.
CREATE OR REPLACE FUNCTION public.topic_tagger_begin_run(
  p_trigger text,
  p_budget_seconds int DEFAULT 140
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state  public.topic_tagger_state%ROWTYPE;
  v_budget interval := GREATEST(10, LEAST(coalesce(p_budget_seconds, 140), 900)) * interval '1 second';
  v_run    uuid;
  v_import boolean := false;
  v_calls  int;
  v_rest   jsonb;
BEGIN
  SELECT * INTO v_state FROM public.topic_tagger_state s WHERE s.id;
  IF NOT FOUND THEN
    -- The row is created by the migration; put it back rather than fail every
    -- run if someone deleted it.
    INSERT INTO public.topic_tagger_state (id, secret)
    VALUES (true, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
    ON CONFLICT (id) DO NOTHING;
    SELECT * INTO v_state FROM public.topic_tagger_state s WHERE s.id;
  END IF;

  IF NOT v_state.enabled THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'disabled');
  END IF;

  IF v_state.paused_until IS NOT NULL AND v_state.paused_until > now()
     AND p_trigger IS DISTINCT FROM 'admin' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'paused', 'until', v_state.paused_until);
  END IF;

  UPDATE public.topic_tagger_state s
     SET running_until = now() + v_budget,
         updated_at = now()
   WHERE s.id
     AND (s.running_until IS NULL OR s.running_until < now());
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_running', 'until', v_state.running_until);
  END IF;

  SELECT coalesce(sum(r.gemini_calls), 0)::int INTO v_calls
  FROM public.topic_tagger_runs r
  WHERE r.started_at >= public.topic_tagger_day_start();

  -- ai_import_jobs belongs to another migration; a database without it must
  -- still be able to tag.
  IF to_regclass('public.ai_import_jobs') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT EXISTS (
                 SELECT 1 FROM public.ai_import_jobs j
                 WHERE j.status IN (''queued'', ''running'')
                   AND j.updated_at > now() - interval ''5 minutes'')'
      INTO v_import;
    EXCEPTION WHEN OTHERS THEN
      v_import := false;
    END;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('slot', k.slot, 'until', k.until, 'reason', k.reason)
                            ORDER BY k.slot), '[]'::jsonb)
    INTO v_rest
  FROM public.topic_tagger_key_rest k
  WHERE k.until > now();

  INSERT INTO public.topic_tagger_runs (trigger)
  VALUES (coalesce(nullif(btrim(p_trigger), ''), 'unknown'))
  RETURNING id INTO v_run;

  RETURN jsonb_build_object(
    'ok', true,
    'run_id', v_run,
    'model_chain', v_state.model_chain,
    'model_notes', coalesce(v_state.model_notes, '{}'::jsonb),
    'key_rest', v_rest,
    'calls_today', v_calls,
    'import_active', coalesce(v_import, false)
  );
END;
$$;

-- Claim work. Returns the UNITS to classify and does, on the way, everything
-- that needs no Gemini call.
--
-- A unit is one question, or — in a bilingual exam — one question and its
-- twins (rows of the same exam sharing question_group_id). Twins are one
-- question in two languages: classified once, from the primary-language row,
-- and the answer is written to all of them.
--
--   cleanup   a 'new'/'backfill' row whose question already has a topic of its
--             own exam is simply dropped.
--   foreign   a member topic under another root than the unit's exam (the
--             category changed while the row was busy, a legacy copy, an admin
--             edit) — under ANY queue reason. The same Subject > Chapter >
--             Topic is looked up by name under the exam's root for every
--             member; all found = rewritten, source unchanged, counted in
--             "remapped"; otherwise the foreign topics are cleared and the
--             unit goes on as untagged. No step below ever sees one.
--   inherit   untagged members of a unit where one member is already tagged
--             (under this exam) take that tag and its source. Counted in
--             "inherited".
--   remap     'exam_changed' whose members are all under this exam now is
--             done: its queue rows are dropped.
--   empty     no member has anything to classify: parked for a day with
--             last_error 'empty: …'. Counted in "skipped_empty".
--   lease     everything returned is pushed p_lease_seconds into the future, so
--             a second claim cannot return it and a dead worker's rows come due
--             again on their own.
--
-- A unit's current_topic_id / current_path are sent only for a topic of the
-- unit's own exam: the tagger never reads another exam's syllabus.
--
-- "The unit's exam" is its paper's category as it is when the unit's turn
-- comes, read after the unit's question rows are locked — never the units
-- query's snapshot, which a category save committed since has made stale.
-- The donor is likewise chosen from the locked rows.
--
-- All three counters count question rows. Queue rows are locked with SKIP
-- LOCKED, question rows with NOWAIT, so two claims running at once never wait
-- on, or deadlock with, each other — at worst both classify the same unit,
-- which is waste and not damage.
--
-- A unit that cannot be processed (it never should) is backed off like any
-- other failure with the reason recorded, instead of failing the whole claim
-- and with it every later claim.
CREATE OR REPLACE FUNCTION public.topic_tagger_claim(
  p_run uuid,
  p_limit int DEFAULT 60,
  p_lease_seconds int DEFAULT 300
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit     int := GREATEST(0, LEAST(coalesce(p_limit, 60), 500));
  v_lease     interval := GREATEST(30, LEAST(coalesce(p_lease_seconds, 300), 3600)) * interval '1 second';
  v_due       uuid[];
  u           record;
  rep         record;
  v_rows      uuid[];
  v_rank      int;
  v_attempts  int;
  v_reason    text;
  v_root      uuid;
  v_root_name text;
  v_old       uuid;
  v_new       uuid;
  v_map       jsonb;
  v_mapped    boolean;
  v_subject   uuid;
  v_current   uuid;
  v_path      text;
  v_images    jsonb;
  v_n         int;
  v_units     jsonb := '[]'::jsonb;
  v_inherited int := 0;
  v_remapped  int := 0;
  v_empty     int := 0;
  v_error     text;
  v_busy      boolean;
  v_foreign   boolean;
  v_donor     uuid;
  v_donor_src text;
  v_locked    boolean;
  v_category  text;
BEGIN
  -- 1. Due rows, oldest fresh work first, locked for this transaction.
  SELECT array_agg(d.question_id) INTO v_due
  FROM (
    SELECT k.question_id
    FROM public.question_topic_queue k
    WHERE k.next_attempt_at <= now()
    ORDER BY k.priority, k.next_attempt_at, k.seq
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  ) d;

  IF v_due IS NULL THEN
    RETURN jsonb_build_object('units', '[]'::jsonb, 'inherited', 0, 'remapped', 0, 'skipped_empty', 0);
  END IF;

  -- 3. Cleanup: tagged by some other route since it was queued — with a topic
  --    of its own paper's exam. A row carrying another exam's topic is kept,
  --    so its unit below brings the question home.
  DELETE FROM public.question_topic_queue k
  USING public.parsed_questions q
  JOIN public.syllabus_nodes n ON n.id = q.topic_id
  JOIN public.sections s ON s.id = q.section_id
  JOIN public.exams e ON e.id = s.exam_id
  WHERE k.question_id = ANY(v_due)
    AND q.id = k.question_id
    AND k.reason IN ('new', 'backfill')
    AND n.root_id IS NOT DISTINCT FROM
          public.syllabus_find_child(NULL, public.syllabus_exam_root_name(e.exam_category));

  -- 2. Units. member_ids is ordered so its first element is the representative:
  --    has content, then primary language, then oldest.
  FOR u IN
    WITH dq AS (
      SELECT q.id AS question_id,
             s.exam_id,
             q.question_group_id AS gid,
             array_position(v_due, q.id) AS ord
      FROM public.question_topic_queue k
      JOIN public.parsed_questions q ON q.id = k.question_id
      JOIN public.sections s ON s.id = q.section_id
      WHERE k.question_id = ANY(v_due)
    ),
    keys AS (
      SELECT d.exam_id,
             d.gid,
             CASE WHEN d.gid IS NULL THEN d.question_id END AS solo,
             min(d.ord) AS ord
      FROM dq d
      GROUP BY d.exam_id, d.gid, CASE WHEN d.gid IS NULL THEN d.question_id END
    ),
    members AS (
      SELECT ky.exam_id, ky.gid, ky.solo, ky.ord,
             m.id, m.topic_id, m.topic_source, m.created_at, m.text, m.image_url, m.image_urls,
             ms.language
      FROM keys ky
      JOIN public.parsed_questions m ON m.question_group_id = ky.gid
      JOIN public.sections ms ON ms.id = m.section_id AND ms.exam_id = ky.exam_id
      WHERE ky.gid IS NOT NULL
      UNION ALL
      SELECT ky.exam_id, ky.gid, ky.solo, ky.ord,
             m.id, m.topic_id, m.topic_source, m.created_at, m.text, m.image_url, m.image_urls,
             ms.language
      FROM keys ky
      JOIN public.parsed_questions m ON m.id = ky.solo
      JOIN public.sections ms ON ms.id = m.section_id
      WHERE ky.gid IS NULL
    ),
    flagged AS (
      SELECT mb.exam_id, mb.gid, mb.solo, mb.ord, mb.id, mb.topic_id, mb.created_at,
             coalesce(mb.topic_source, 'ai') AS topic_source,
             public.question_has_topic_content(mb.text, mb.image_url, mb.image_urls) AS has_content,
             (mb.language IS NOT DISTINCT FROM e.primary_language) AS is_primary,
             (mb.topic_source IS NOT DISTINCT FROM 'manual') AS is_manual,
             e.name AS exam_name, e.exam_category
      FROM members mb
      JOIN public.exams e ON e.id = mb.exam_id
    )
    SELECT f.exam_id, f.ord, f.exam_name, f.exam_category,
           array_agg(f.id ORDER BY f.has_content DESC, f.is_primary DESC, f.created_at, f.id) AS member_ids,
           bool_or(f.has_content) AS any_content
    FROM flagged f
    GROUP BY f.exam_id, f.gid, f.solo, f.ord, f.exam_name, f.exam_category
    ORDER BY f.ord
  LOOP
    v_rows := NULL;
    v_error := NULL;

    BEGIN
      -- Every queue row of this unit that we can lock. Rows a concurrent claim
      -- holds are left to it.
      SELECT array_agg(lk.question_id), max(lk.rnk), max(lk.attempts)
        INTO v_rows, v_rank, v_attempts
      FROM (
        SELECT k.question_id, k.attempts,
               CASE k.reason
                 WHEN 'exam_changed' THEN 5
                 WHEN 'retag' THEN 4
                 WHEN 'edited' THEN 3
                 WHEN 'new' THEN 2
                 ELSE 1
               END AS rnk
        FROM public.question_topic_queue k
        WHERE k.question_id = ANY(u.member_ids)
        FOR UPDATE SKIP LOCKED
      ) lk;

      IF v_rows IS NULL THEN
        CONTINUE;
      END IF;

      v_reason := CASE v_rank
                    WHEN 5 THEN 'exam_changed'
                    WHEN 4 THEN 'retag'
                    WHEN 3 THEN 'edited'
                    WHEN 2 THEN 'new'
                    ELSE 'backfill'
                  END;

      -- A unit with a tagged member may have its question rows WRITTEN below
      -- (remap, clear, inherit). Take those rows first, without waiting (P1,
      -- the same reasoning as in topic_tagger_apply): a row a creator is saving
      -- right now is left alone, and the unit — still due — comes back on the
      -- next claim. NO KEY: nothing here changes a key column, so a student's
      -- answer insert (a KEY SHARE lock on the row) does not make it busy.
      --
      -- Everything that decides a write is read AFTER this lock, never from
      -- the units query: that cursor's snapshot is as old as the claim, and a
      -- category save committed since has already moved or cleared these
      -- topics (exams_topic_requeue). Reading the old category or donor would
      -- put the old exam's topic straight back. A save that commits after the
      -- lock finds these rows busy, leaves them their topic and queues them
      -- 'exam_changed', and the next claim brings them home.
      --
      -- No tagged member: nothing below writes a question row, so no lock. A
      -- tag committed after this test is then not acted on (v_locked).
      v_locked := false;
      IF EXISTS (
        SELECT 1 FROM public.parsed_questions m
        WHERE m.id = ANY(u.member_ids) AND m.topic_id IS NOT NULL
      ) THEN
        v_busy := false;
        BEGIN
          PERFORM 1 FROM public.parsed_questions q WHERE q.id = ANY(u.member_ids) ORDER BY q.id FOR NO KEY UPDATE NOWAIT;
        EXCEPTION WHEN lock_not_available THEN
          v_busy := true;
        END;
        IF v_busy THEN
          CONTINUE;
        END IF;
        v_locked := true;
      END IF;

      -- 8. The exam's root — of the paper's category as it is now — created
      --    the first time one of its questions is claimed. Resolved before
      --    anything is written: every step below measures the unit's present
      --    topics against it.
      SELECT e.exam_category INTO v_category
      FROM public.exams e WHERE e.id = u.exam_id;
      v_root := public.syllabus_resolve_child(
                  NULL, public.syllabus_exam_root_name(v_category), 'system');
      SELECT n.name INTO v_root_name FROM public.syllabus_nodes n WHERE n.id = v_root;

      -- A member topic under any other root is FOREIGN: it belongs to another
      -- exam's syllabus. It is never inherited, never kept and never shown to
      -- the tagger, whatever the queue reason.
      v_foreign := v_locked AND EXISTS (
        SELECT 1
        FROM public.parsed_questions m
        JOIN public.syllabus_nodes n ON n.id = m.topic_id
        WHERE m.id = ANY(u.member_ids)
          AND n.root_id IS DISTINCT FROM v_root
      );

      -- 5. Remap. All or nothing: the same Subject > Chapter > Topic is looked
      --    up by name under this exam for EVERY member topic. Found = the
      --    foreign topics are rewritten, source unchanged. Not found for even
      --    one = the foreign topics are cleared instead, so the unit goes on as
      --    untagged (classified against this exam only) and its members never
      --    end up split between two exams' syllabuses.
      v_mapped := true;
      IF v_foreign THEN
        v_map := '{}'::jsonb;
        FOR v_old IN
          SELECT DISTINCT m.topic_id
          FROM public.parsed_questions m
          WHERE m.id = ANY(u.member_ids) AND m.topic_id IS NOT NULL
        LOOP
          v_new := public.syllabus_remap_topic(v_old, v_root);
          IF v_new IS NULL THEN
            v_mapped := false;
            EXIT;
          END IF;
          v_map := v_map || jsonb_build_object(v_old::text, v_new::text);
        END LOOP;

        IF v_mapped THEN
          UPDATE public.parsed_questions m
             SET topic_id = mp.value::uuid
          FROM jsonb_each_text(v_map) AS mp(key, value)
          WHERE m.id = ANY(u.member_ids)
            AND m.topic_id = mp.key::uuid
            AND m.topic_id <> mp.value::uuid;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          v_remapped := v_remapped + v_n;
        ELSE
          UPDATE public.parsed_questions m
             SET topic_id = NULL,
                 topic_source = NULL
          FROM public.syllabus_nodes n
          WHERE m.id = ANY(u.member_ids)
            AND n.id = m.topic_id
            AND n.root_id IS DISTINCT FROM v_root;
        END IF;
      END IF;

      -- The donor, chosen from the locked rows as they are now — the same
      -- order as in the units query: a person's choice, then the primary
      -- language — and only ever a topic of this exam.
      v_donor := NULL;
      v_donor_src := NULL;
      IF v_locked THEN
        SELECT m.topic_id, coalesce(m.topic_source, 'ai')
          INTO v_donor, v_donor_src
        FROM public.parsed_questions m
        JOIN public.syllabus_nodes n ON n.id = m.topic_id AND n.root_id = v_root
        JOIN public.sections ms ON ms.id = m.section_id
        JOIN public.exams e ON e.id = ms.exam_id
        WHERE m.id = ANY(u.member_ids)
        ORDER BY (m.topic_source IS NOT DISTINCT FROM 'manual') DESC,
                 (ms.language IS NOT DISTINCT FROM e.primary_language) DESC,
                 m.created_at, m.id
        LIMIT 1;
        IF NOT FOUND THEN
          v_donor := NULL;
          v_donor_src := NULL;
        END IF;
      END IF;

      -- 4. Inherit.
      IF v_rank <= 2 AND v_donor IS NOT NULL THEN
        UPDATE public.parsed_questions
           SET topic_id = v_donor,
               topic_source = v_donor_src
         WHERE id = ANY(u.member_ids)
           AND topic_id IS NULL;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_inherited := v_inherited + v_n;
        DELETE FROM public.question_topic_queue WHERE question_id = ANY(v_rows);
        CONTINUE;
      END IF;

      -- 'exam_changed' whose members are all filed under this exam now —
      -- remapped just above, or there already: done. An untagged twin takes
      -- the tag, like any inherit.
      IF v_rank = 5 AND v_mapped AND v_donor IS NOT NULL THEN
        UPDATE public.parsed_questions m
           SET topic_id = v_donor,
               topic_source = v_donor_src
         WHERE m.id = ANY(u.member_ids)
           AND m.topic_id IS NULL;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_inherited := v_inherited + v_n;

        DELETE FROM public.question_topic_queue WHERE question_id = ANY(v_rows);
        CONTINUE;
      END IF;

      -- 6. Nothing to classify yet.
      IF NOT u.any_content THEN
        UPDATE public.question_topic_queue
           SET next_attempt_at = now() + interval '24 hours',
               last_error = 'empty: no text and no image',
               updated_at = now()
         WHERE question_id = ANY(v_rows);
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_empty := v_empty + v_n;
        CONTINUE;
      END IF;

      -- 7. Lease. An untagged member that has no queue row yet gets one now,
      --    already leased: otherwise the reconcile would add it as due and the
      --    same unit would be claimed again while this claim is still working,
      --    or retried at once after a failure that was meant to back off.
      INSERT INTO public.question_topic_queue (question_id, reason, priority, next_attempt_at, claim_run)
      SELECT m.id, 'new', 0, now() + v_lease, p_run
      FROM public.parsed_questions m
      WHERE m.id = ANY(u.member_ids)
        AND m.topic_id IS NULL
      ON CONFLICT (question_id) DO NOTHING;

      UPDATE public.question_topic_queue
         SET next_attempt_at = now() + v_lease,
             claim_run = p_run,
             updated_at = now()
       WHERE question_id = ANY(v_rows);

      -- The representative row is what Gemini reads.
      SELECT q.id, q.text, q.options, q.answer_type, q.image_url, q.image_urls, q.topic_id,
             s.name AS section_name, s.language
        INTO rep
      FROM public.parsed_questions q
      JOIN public.sections s ON s.id = q.section_id
      WHERE q.id = u.member_ids[1];

      -- A section named after a subject ("Physics") saves the subject question.
      -- The representative's own section first, then a twin's: a Hindi-primary
      -- paper's English twin section usually carries the English subject name.
      SELECT n.id INTO v_subject
      FROM (
        SELECT ms.name, bool_or(m.id = rep.id) AS is_rep
        FROM public.parsed_questions m
        JOIN public.sections ms ON ms.id = m.section_id
        WHERE m.id = ANY(u.member_ids)
        GROUP BY ms.name
      ) sn
      JOIN public.syllabus_nodes n
        ON n.id = public.syllabus_find_child(v_root, sn.name)
       AND n.level = 2
       AND n.root_id = v_root
      ORDER BY sn.is_rep DESC, sn.name
      LIMIT 1;
      IF NOT FOUND THEN
        v_subject := NULL;
      END IF;

      -- The present tag, for the reasons that have one — and only a topic of
      -- THIS exam. The tagger is never shown another exam's syllabus (the
      -- remap above has already cleared any; this holds even if it had not).
      v_current := coalesce(rep.topic_id, v_donor);
      v_path := NULL;
      IF v_current IS NOT NULL THEN
        SELECT concat_ws(' > ', sj.name, ch.name, tp.name) INTO v_path
        FROM public.syllabus_nodes tp
        JOIN public.syllabus_nodes ch ON ch.id = tp.parent_id
        JOIN public.syllabus_nodes sj ON sj.id = ch.parent_id
        WHERE tp.id = v_current AND tp.level = 4 AND tp.root_id = v_root;
        IF NOT FOUND THEN
          v_current := NULL;
        END IF;
      END IF;

      -- image_url first, then image_urls, each address once, blanks dropped.
      SELECT coalesce(jsonb_agg(im.url ORDER BY im.ord), '[]'::jsonb) INTO v_images
      FROM (
        SELECT x.url, min(x.ord) AS ord
        FROM unnest(array_prepend(rep.image_url, coalesce(rep.image_urls, ARRAY[]::text[])))
             WITH ORDINALITY AS x(url, ord)
        WHERE coalesce(btrim(x.url), '') <> ''
        GROUP BY x.url
      ) im;

      v_units := v_units || jsonb_build_array(jsonb_build_object(
        'unit', rep.id::text,
        'question_ids', to_jsonb(u.member_ids),
        'exam_id', u.exam_id,
        'exam_name', u.exam_name,
        'exam_category', v_category,
        'root_id', v_root,
        'root_name', v_root_name,
        'section_name', rep.section_name,
        'language', rep.language,
        'section_subject_id', v_subject,
        'text', rep.text,
        'options', rep.options,
        'answer_type', rep.answer_type,
        'image_urls', v_images,
        'reason', v_reason,
        'attempts', coalesce(v_attempts, 0),
        'current_topic_id', v_current,
        'current_path', v_path
      ));
    EXCEPTION WHEN OTHERS THEN
      v_error := left(SQLERRM, 400);
    END;

    IF v_error IS NOT NULL THEN
      BEGIN
        UPDATE public.question_topic_queue
           SET attempts = attempts + 1,
               last_error = 'claim: ' || v_error,
               next_attempt_at = now() + public.topic_tagger_backoff(attempts + 1),
               updated_at = now()
         WHERE question_id = ANY(u.member_ids);
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END IF;
  END LOOP;

  -- Progress on the run row as it happens, so a run that dies mid-way still
  -- shows what it had claimed. finish_run writes the final figures over these.
  UPDATE public.topic_tagger_runs r
     SET claimed = r.claimed + jsonb_array_length(v_units),
         inherited = r.inherited + v_inherited
   WHERE r.id = p_run
     AND r.finished_at IS NULL;

  RETURN jsonb_build_object(
    'units', v_units,
    'inherited', v_inherited,
    'remapped', v_remapped,
    'skipped_empty', v_empty
  );
END;
$$;

-- The whole syllabus of one exam, nested, for the prompt. Every status: a
-- pending entry is live, and hiding it would make the AI propose it again.
CREATE OR REPLACE FUNCTION public.topic_tagger_tree(p_root uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tree jsonb;
BEGIN
  SELECT jsonb_build_object(
           'root', jsonb_build_object('id', r.id, 'name', r.name),
           'subjects', coalesce((
             SELECT jsonb_agg(
                      jsonb_build_object(
                        'id', sj.id,
                        'name', sj.name,
                        'chapters', coalesce((
                          SELECT jsonb_agg(
                                   jsonb_build_object(
                                     'id', ch.id,
                                     'name', ch.name,
                                     'topics', coalesce((
                                       SELECT jsonb_agg(jsonb_build_object('id', tp.id, 'name', tp.name)
                                                        ORDER BY tp.name, tp.id)
                                       FROM public.syllabus_nodes tp
                                       WHERE tp.parent_id = ch.id
                                     ), '[]'::jsonb))
                                   ORDER BY ch.name, ch.id)
                          FROM public.syllabus_nodes ch
                          WHERE ch.parent_id = sj.id
                        ), '[]'::jsonb))
                      ORDER BY sj.name, sj.id)
             FROM public.syllabus_nodes sj
             WHERE sj.parent_id = r.id
           ), '[]'::jsonb))
    INTO v_tree
  FROM public.syllabus_nodes r
  WHERE r.id = p_root AND r.level = 1;

  RETURN coalesce(v_tree, jsonb_build_object('root', NULL, 'subjects', '[]'::jsonb));
END;
$$;

-- Write the worker's answers. p_results is an array; each element is one unit:
--
--   { unit, question_ids, root_id, topic_id }                       an existing topic
--   { unit, question_ids, root_id, subject_id | subject_name,
--     chapter_id | chapter_name, topic_name }                       something new
--   { unit, question_ids, error, kind: 'question' | 'infra' }       it failed
--
-- Each unit stands alone in its own block: one bad answer cannot undo the
-- twenty good ones beside it.
--
--   tagged       written (topic_source 'ai'), queue rows deleted
--   kept_manual  every row was tagged by a person and left alone
--   rejected     the exam's root is no longer the one the answer was made for
--                (its category changed mid-flight): back to the queue, due
--                now, reason kept. Also reported when the question was edited,
--                moved or sent back to automatic mid-flight (its lease token
--                was cleared): nothing is written and the newer queue row is
--                left exactly as it is
--   failed       'question' = this question's fault: attempts + 1 and the
--                backoff; 'infra' = ours or Gemini's: due again in 30 seconds,
--                attempts untouched
--
-- A manual tag is overwritten in exactly one case: the unit is in the queue as
-- 'exam_changed', where the old tag belongs to another exam's syllabus.
CREATE OR REPLACE FUNCTION public.topic_tagger_apply(p_run uuid, p_results jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r          record;
  v_item     jsonb;
  v_unit     text;
  v_ids      uuid[];
  v_live     uuid[];
  v_exams    uuid[];
  v_category text;
  v_root     uuid;
  v_topic    uuid;
  v_subject  uuid;
  v_chapter  uuid;
  v_name     text;
  v_force    boolean;
  v_busy     boolean;
  v_status   text;
  v_kind     text;
  v_err      text;
  v_created  int;
  v_n        int;
  v_tagged   int := 0;
  v_rows     int := 0;
  v_nodes    int := 0;
  v_failed   int := 0;
  v_out      jsonb := '[]'::jsonb;
BEGIN
  IF p_results IS NULL OR jsonb_typeof(p_results) <> 'array' THEN
    RETURN jsonb_build_object('tagged', 0, 'rows', 0, 'created_nodes', 0, 'failed', 0, 'results', '[]'::jsonb);
  END IF;

  FOR r IN SELECT el.value AS item FROM jsonb_array_elements(p_results) AS el(value)
  LOOP
    v_item := r.item;
    v_unit := v_item ->> 'unit';
    v_ids := NULL;
    v_status := NULL;
    v_kind := 'question';
    v_err := NULL;
    v_topic := NULL;
    v_created := 0;

    BEGIN
      SELECT array_agg(x.id::uuid) INTO v_ids
      FROM jsonb_array_elements_text(
             CASE WHEN jsonb_typeof(v_item -> 'question_ids') = 'array'
                  THEN v_item -> 'question_ids' ELSE '[]'::jsonb END) AS x(id);

      IF v_ids IS NULL THEN
        v_status := 'failed';
        v_err := 'the result names no questions';

      ELSIF (v_item ->> 'error') IS NOT NULL OR (v_item ->> 'kind') IS NOT NULL THEN
        v_status := 'failed';
        v_err := left(coalesce(v_item ->> 'error', 'unknown error'), 500);
        v_kind := CASE WHEN v_item ->> 'kind' = 'infra' THEN 'infra' ELSE 'question' END;

      ELSE
        -- The exam these rows belong to, as it is NOW.
        SELECT array_agg(DISTINCT s.exam_id), array_agg(q.id)
          INTO v_exams, v_live
        FROM public.parsed_questions q
        JOIN public.sections s ON s.id = q.section_id
        WHERE q.id = ANY(v_ids);

        -- Hold the question rows, the same order a creator's edit takes its
        -- locks in (question, then its queue row through the trigger). Once
        -- held, any edit that got in first has re-queued its row by now.
        --
        -- NOWAIT, never a plain wait (P1). This transaction keeps the rows of
        -- every unit it has already written until it commits, and a creator's
        -- reorder locks a whole section in its own order: if the worker waited
        -- here the two could deadlock, and Postgres might pick the CREATOR's
        -- save as the one to cancel. A row somebody is writing right now is
        -- left for a later round instead — its lease runs out on its own.
        v_busy := false;
        BEGIN
          PERFORM 1 FROM public.parsed_questions q WHERE q.id = ANY(v_ids) ORDER BY q.id FOR UPDATE NOWAIT;
        EXCEPTION WHEN lock_not_available THEN
          v_busy := true;
        END;

        IF v_busy THEN
          v_status := 'busy';
          v_err := 'a save of this question was in flight; it is tried again when its lease ends';
        ELSIF v_live IS NULL THEN
          v_status := 'rejected';
          v_err := 'the questions no longer exist';
        ELSIF EXISTS (
          SELECT 1 FROM public.question_topic_queue k
          WHERE k.question_id = ANY(v_ids) AND k.claim_run IS DISTINCT FROM p_run
        ) THEN
          -- Edited, moved or sent back to automatic while Gemini was reading
          -- it: this answer is for content it no longer has. The newer request
          -- keeps its queue row exactly as it was written.
          v_status := 'superseded';
          v_err := 'the question changed while it was being classified; it is queued again';
        ELSIF cardinality(v_exams) <> 1 THEN
          v_status := 'rejected';
          v_err := 'the questions belong to more than one exam';
        ELSE
          SELECT e.exam_category INTO v_category FROM public.exams e WHERE e.id = v_exams[1];
          v_root := public.syllabus_find_child(NULL, public.syllabus_exam_root_name(v_category));

          IF v_root IS NULL OR v_root::text IS DISTINCT FROM lower(v_item ->> 'root_id') THEN
            v_status := 'rejected';
            v_err := 'the exam''s category changed while this question was being classified';

          ELSIF nullif(v_item ->> 'topic_id', '') IS NOT NULL THEN
            -- An existing topic.
            v_topic := (v_item ->> 'topic_id')::uuid;
            IF NOT EXISTS (
              SELECT 1 FROM public.syllabus_nodes n
              WHERE n.id = v_topic AND n.level = 4 AND n.root_id = v_root
            ) THEN
              v_err := 'the chosen topic is not a topic of this exam''s syllabus';
            END IF;

          ELSE
            -- Something new: ids where the entry exists, names where it does not.
            IF nullif(v_item ->> 'subject_id', '') IS NOT NULL THEN
              v_subject := (v_item ->> 'subject_id')::uuid;
              IF NOT EXISTS (
                SELECT 1 FROM public.syllabus_nodes n
                WHERE n.id = v_subject AND n.level = 2 AND n.parent_id = v_root
              ) THEN
                v_err := 'the chosen subject is not a subject of this exam''s syllabus';
              END IF;
            ELSE
              v_name := public.syllabus_clean_name(v_item ->> 'subject_name');
              IF public.syllabus_find_child(v_root, v_name) IS NULL THEN
                v_created := v_created + 1;
              END IF;
              v_subject := public.syllabus_resolve_child(v_root, v_name, 'ai');
            END IF;

            IF v_err IS NULL THEN
              IF nullif(v_item ->> 'chapter_id', '') IS NOT NULL THEN
                v_chapter := (v_item ->> 'chapter_id')::uuid;
                IF NOT EXISTS (
                  SELECT 1 FROM public.syllabus_nodes n
                  WHERE n.id = v_chapter AND n.level = 3 AND n.parent_id = v_subject
                ) THEN
                  v_err := 'the chosen chapter is not a chapter of that subject';
                END IF;
              ELSE
                v_name := public.syllabus_clean_name(v_item ->> 'chapter_name');
                IF public.syllabus_find_child(v_subject, v_name) IS NULL THEN
                  v_created := v_created + 1;
                END IF;
                v_chapter := public.syllabus_resolve_child(v_subject, v_name, 'ai');
              END IF;
            END IF;

            IF v_err IS NULL THEN
              v_name := public.syllabus_clean_name(v_item ->> 'topic_name');
              IF public.syllabus_find_child(v_chapter, v_name) IS NULL THEN
                v_created := v_created + 1;
              END IF;
              v_topic := public.syllabus_resolve_child(v_chapter, v_name, 'ai');

              -- A retired spelling can lead somewhere unexpected; the result
              -- must still be a topic of this exam.
              IF NOT EXISTS (
                SELECT 1 FROM public.syllabus_nodes n
                WHERE n.id = v_topic AND n.level = 4 AND n.root_id = v_root
              ) THEN
                v_err := 'the proposed entry did not resolve to a topic of this exam''s syllabus';
              END IF;
            END IF;
          END IF;

          IF v_status IS NULL AND v_err IS NOT NULL THEN
            -- Undo whatever this unit created before it turned out invalid.
            RAISE EXCEPTION '%', v_err;
          END IF;

          IF v_status IS NULL THEN
            v_force := EXISTS (
              SELECT 1 FROM public.question_topic_queue k
              WHERE k.question_id = ANY(v_ids) AND k.reason = 'exam_changed'
            );

            UPDATE public.parsed_questions
               SET topic_id = v_topic,
                   topic_source = 'ai'
             WHERE id = ANY(v_ids)
               AND (topic_source IS DISTINCT FROM 'manual' OR v_force);
            GET DIAGNOSTICS v_n = ROW_COUNT;

            DELETE FROM public.question_topic_queue
             WHERE question_id = ANY(v_ids) AND claim_run IS NOT DISTINCT FROM p_run;

            IF v_n = 0 THEN
              v_status := 'kept_manual';
            ELSE
              v_status := 'tagged';
              v_tagged := v_tagged + 1;
              v_rows := v_rows + v_n;
              v_nodes := v_nodes + v_created;
            END IF;
          END IF;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_status := 'failed';
      v_kind := 'question';
      v_err := left(SQLERRM, 500);
    END;

    -- Bookkeeping happens out here, after the unit's own block has either kept
    -- or undone its work, so a failure is always recorded. Only rows still
    -- leased to this run are touched: a row re-queued meanwhile (claim_run
    -- cleared) already says what should happen next.
    IF v_status = 'failed' THEN
      v_failed := v_failed + 1;
      IF v_ids IS NOT NULL THEN
        BEGIN
          IF v_kind = 'infra' THEN
            UPDATE public.question_topic_queue
               SET next_attempt_at = now() + interval '30 seconds',
                   last_error = v_err,
                   claim_run = NULL,
                   updated_at = now()
             WHERE question_id = ANY(v_ids) AND claim_run IS NOT DISTINCT FROM p_run;
          ELSE
            UPDATE public.question_topic_queue
               SET attempts = attempts + 1,
                   last_error = v_err,
                   next_attempt_at = now() + public.topic_tagger_backoff(attempts + 1),
                   claim_run = NULL,
                   updated_at = now()
             WHERE question_id = ANY(v_ids) AND claim_run IS NOT DISTINCT FROM p_run;
          END IF;
        EXCEPTION WHEN OTHERS THEN
          NULL;
        END;
      END IF;
    ELSIF v_status = 'rejected' THEN
      -- Due again at once, under whatever root the exam has now. The reason is
      -- kept: an edit or a "back to automatic" must still be classified, not
      -- turned into a name-only remap. A real category change has its own
      -- 'exam_changed' rows from the exams trigger.
      BEGIN
        UPDATE public.question_topic_queue
           SET next_attempt_at = now(),
               last_error = left('rejected: ' || v_err, 500),
               claim_run = NULL,
               updated_at = now()
         WHERE question_id = ANY(v_ids) AND claim_run IS NOT DISTINCT FROM p_run;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    ELSIF v_status = 'busy' THEN
      -- Nothing is written. The queue row stays leased to this run and comes
      -- due again by itself; touching it here could wait on the very save that
      -- made the question busy.
      v_failed := v_failed + 1;
    END IF;

    v_out := v_out || jsonb_build_array(
      jsonb_build_object('unit', v_unit,
                         'status', CASE v_status
                                     WHEN 'superseded' THEN 'rejected'
                                     WHEN 'busy' THEN 'failed'
                                     ELSE v_status
                                   END)
      || CASE WHEN v_status = 'tagged' THEN jsonb_build_object('topic_id', v_topic) ELSE '{}'::jsonb END
      || CASE WHEN v_err IS NOT NULL THEN jsonb_build_object('error', v_err) ELSE '{}'::jsonb END
    );
  END LOOP;

  UPDATE public.topic_tagger_runs rn
     SET tagged = rn.tagged + v_tagged,
         failed = rn.failed + v_failed,
         new_nodes = rn.new_nodes + v_nodes
   WHERE rn.id = p_run
     AND rn.finished_at IS NULL;

  RETURN jsonb_build_object(
    'tagged', v_tagged,
    'rows', v_rows,
    'created_nodes', v_nodes,
    'failed', v_failed,
    'results', v_out
  );
END;
$$;

-- Give back what was claimed but not attempted (the run is out of time).
CREATE OR REPLACE FUNCTION public.topic_tagger_release(p_question_ids uuid[])
RETURNS int
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count int;
BEGIN
  UPDATE public.question_topic_queue
     SET next_attempt_at = now(),
         updated_at = now()
   WHERE question_id = ANY(coalesce(p_question_ids, ARRAY[]::uuid[]))
     AND next_attempt_at > now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- A key refused us: rest it. Never shortens a rest that is already longer.
CREATE OR REPLACE FUNCTION public.topic_tagger_rest_key(p_slot text, p_seconds int, p_reason text)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_until timestamptz := now() + GREATEST(1, coalesce(p_seconds, 60)) * interval '1 second';
BEGIN
  INSERT INTO public.topic_tagger_key_rest AS k (slot, until, reason, updated_at)
  VALUES (p_slot, v_until, left(p_reason, 500), now())
  ON CONFLICT (slot) DO UPDATE
     SET until = GREATEST(k.until, EXCLUDED.until),
         reason = EXCLUDED.reason,
         updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.topic_tagger_clear_key(p_slot text)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.topic_tagger_key_rest k WHERE k.slot = p_slot
$$;

-- End a run. The lease is released whatever else happens: a stats object the
-- function got wrong must not leave tagging locked until the lease times out.
--
--   p_stats  claimed, tagged, inherited, failed, released, new_nodes,
--            gemini_calls, models, note, error — the keys present are written.
--   p_state  model_chain, model_notes, paused_until, pause_reason — a key that
--            is PRESENT is applied, and an explicit JSON null clears it. A key
--            that is absent leaves the stored value alone.
CREATE OR REPLACE FUNCTION public.topic_tagger_finish_run(
  p_run uuid,
  p_stats jsonb,
  p_state jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stats jsonb := CASE WHEN jsonb_typeof(p_stats) = 'object' THEN p_stats ELSE '{}'::jsonb END;
  v_state jsonb := CASE WHEN jsonb_typeof(p_state) = 'object' THEN p_state ELSE '{}'::jsonb END;
BEGIN
  BEGIN
    UPDATE public.topic_tagger_state s
       SET model_chain = CASE WHEN v_state ? 'model_chain'
                              THEN nullif(v_state -> 'model_chain', 'null'::jsonb)
                              ELSE s.model_chain END,
           model_notes = CASE WHEN v_state ? 'model_notes'
                              THEN coalesce(nullif(v_state -> 'model_notes', 'null'::jsonb), '{}'::jsonb)
                              ELSE s.model_notes END,
           paused_until = CASE WHEN v_state ? 'paused_until'
                               THEN (v_state ->> 'paused_until')::timestamptz
                               ELSE s.paused_until END,
           pause_reason = CASE WHEN v_state ? 'pause_reason'
                               THEN left(v_state ->> 'pause_reason', 500)
                               ELSE s.pause_reason END,
           running_until = NULL,
           updated_at = now()
     WHERE s.id;
  EXCEPTION WHEN OTHERS THEN
    UPDATE public.topic_tagger_state s
       SET running_until = NULL, updated_at = now()
     WHERE s.id;
  END;

  BEGIN
    UPDATE public.topic_tagger_runs r
       SET finished_at = now(),
           claimed = CASE WHEN jsonb_typeof(v_stats -> 'claimed') = 'number'
                          THEN round((v_stats ->> 'claimed')::numeric)::int ELSE r.claimed END,
           tagged = CASE WHEN jsonb_typeof(v_stats -> 'tagged') = 'number'
                         THEN round((v_stats ->> 'tagged')::numeric)::int ELSE r.tagged END,
           inherited = CASE WHEN jsonb_typeof(v_stats -> 'inherited') = 'number'
                            THEN round((v_stats ->> 'inherited')::numeric)::int ELSE r.inherited END,
           failed = CASE WHEN jsonb_typeof(v_stats -> 'failed') = 'number'
                         THEN round((v_stats ->> 'failed')::numeric)::int ELSE r.failed END,
           released = CASE WHEN jsonb_typeof(v_stats -> 'released') = 'number'
                           THEN round((v_stats ->> 'released')::numeric)::int ELSE r.released END,
           new_nodes = CASE WHEN jsonb_typeof(v_stats -> 'new_nodes') = 'number'
                            THEN round((v_stats ->> 'new_nodes')::numeric)::int ELSE r.new_nodes END,
           gemini_calls = CASE WHEN jsonb_typeof(v_stats -> 'gemini_calls') = 'number'
                               THEN round((v_stats ->> 'gemini_calls')::numeric)::int ELSE r.gemini_calls END,
           models = CASE WHEN v_stats ? 'models'
                         THEN nullif(v_stats -> 'models', 'null'::jsonb) ELSE r.models END,
           note = CASE WHEN v_stats ? 'note' THEN left(v_stats ->> 'note', 2000) ELSE r.note END,
           error = CASE WHEN v_stats ? 'error' THEN left(v_stats ->> 'error', 2000) ELSE r.error END
     WHERE r.id = p_run;
  EXCEPTION WHEN OTHERS THEN
    UPDATE public.topic_tagger_runs r
       SET finished_at = now(),
           error = coalesce(r.error, 'finish_run could not read the stats: ' || left(SQLERRM, 300))
     WHERE r.id = p_run;
  END;
END;
$$;


-- ============================================================
-- 9. Creator functions — signed-in users, each checks ownership itself
-- ============================================================

-- The shared write behind set_question_topic and admin_set_question_topic.
-- Internal: it checks the topic against the exam's syllabus but NOT who is
-- asking — its two callers do that.
--
-- A topic applies to the question and its twins. NULL means "back to
-- automatic": the tag is cleared on all of them and they are queued for the
-- worker, due now.
CREATE OR REPLACE FUNCTION public.question_topic_assign(p_question_id uuid, p_topic_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_exam     uuid;
  v_category text;
  v_group    text;   -- parsed_questions.question_group_id is TEXT (20260511000000)
  v_root     uuid;
  v_ids      uuid[];
BEGIN
  SELECT s.exam_id, e.exam_category, q.question_group_id
    INTO v_exam, v_category, v_group
  FROM public.parsed_questions q
  JOIN public.sections s ON s.id = q.section_id
  JOIN public.exams e ON e.id = s.exam_id
  WHERE q.id = p_question_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUESTION_NOT_FOUND: this question no longer exists.';
  END IF;

  IF p_topic_id IS NOT NULL THEN
    v_root := public.syllabus_find_child(NULL, public.syllabus_exam_root_name(v_category));
    IF v_root IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.syllabus_nodes n
      WHERE n.id = p_topic_id AND n.level = 4 AND n.root_id = v_root
    ) THEN
      RAISE EXCEPTION 'TOPIC_NOT_IN_EXAM_SYLLABUS: choose a topic from this exam''s own syllabus.';
    END IF;
  END IF;

  SELECT array_agg(tw.id ORDER BY tw.id) INTO v_ids
  FROM (
    SELECT p_question_id AS id
    UNION
    SELECT m.id
    FROM public.parsed_questions m
    JOIN public.sections ms ON ms.id = m.section_id
    WHERE v_group IS NOT NULL
      AND m.question_group_id = v_group
      AND ms.exam_id = v_exam
  ) tw;

  IF p_topic_id IS NOT NULL THEN
    UPDATE public.parsed_questions
       SET topic_id = p_topic_id,
           topic_source = 'manual'
     WHERE id = ANY(v_ids);
    DELETE FROM public.question_topic_queue WHERE question_id = ANY(v_ids);
    RETURN jsonb_build_object(
      'question_ids', to_jsonb(v_ids), 'topic_id', p_topic_id, 'topic_source', 'manual');
  END IF;

  UPDATE public.parsed_questions
     SET topic_id = NULL,
         topic_source = NULL
   WHERE id = ANY(v_ids);

  INSERT INTO public.question_topic_queue
         (question_id, reason, priority, attempts, next_attempt_at, last_error)
  SELECT qid, 'retag', 0, 0, now(), NULL
  FROM unnest(v_ids) AS qid
  ON CONFLICT (question_id) DO UPDATE
     SET reason = 'retag',
         priority = 0,
         attempts = 0,
         next_attempt_at = now(),
         last_error = NULL,
         claim_run = NULL,
         updated_at = now();

  RETURN jsonb_build_object('question_ids', to_jsonb(v_ids), 'topic_id', NULL, 'topic_source', NULL);
END;
$$;

-- Everything the exam page needs to draw topic chips, in one request.
--
-- "granted" is the whole access check: the caller must OWN the exam and hold
-- profiles.can_view_question_topics. Anyone else gets the same empty shape —
-- no error, and nothing that says whether the exam exists. Never creates
-- anything: an exam whose category has no syllabus yet has root null.
--
--   nodes    levels 2 to 4 under the exam's root
--   pending  this exam's questions with no topic yet
--   stuck    ids of its questions the worker has failed on three times or more
CREATE OR REPLACE FUNCTION public.get_question_topic_context(p_exam_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_category text;
  v_root     uuid;
  v_root_obj jsonb;
  v_nodes    jsonb;
  v_pending  int;
  v_stuck    jsonb;
  v_none     constant jsonb := jsonb_build_object(
               'granted', false, 'root', NULL, 'nodes', '[]'::jsonb, 'pending', 0, 'stuck', '[]'::jsonb);
BEGIN
  IF v_uid IS NULL THEN
    RETURN v_none;
  END IF;

  SELECT e.exam_category INTO v_category
  FROM public.exams e
  WHERE e.id = p_exam_id AND e.user_id = v_uid;
  IF NOT FOUND THEN
    RETURN v_none;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.can_view_question_topics = true
  ) THEN
    RETURN v_none;
  END IF;

  v_root := public.syllabus_find_child(NULL, public.syllabus_exam_root_name(v_category));

  IF v_root IS NOT NULL THEN
    SELECT jsonb_build_object('id', n.id, 'name', n.name) INTO v_root_obj
    FROM public.syllabus_nodes n
    WHERE n.id = v_root;

    SELECT jsonb_agg(jsonb_build_object(
                       'id', n.id, 'parent_id', n.parent_id, 'level', n.level, 'name', n.name)
                     ORDER BY n.level, n.name, n.id)
      INTO v_nodes
    FROM public.syllabus_nodes n
    WHERE n.root_id = v_root AND n.level BETWEEN 2 AND 4;
  END IF;

  SELECT count(*)::int INTO v_pending
  FROM public.parsed_questions q
  JOIN public.sections s ON s.id = q.section_id
  WHERE s.exam_id = p_exam_id AND q.topic_id IS NULL;

  SELECT jsonb_agg(k.question_id ORDER BY k.question_id) INTO v_stuck
  FROM public.question_topic_queue k
  JOIN public.parsed_questions q ON q.id = k.question_id
  JOIN public.sections s ON s.id = q.section_id
  WHERE s.exam_id = p_exam_id AND k.attempts >= 3;

  RETURN jsonb_build_object(
    'granted', true,
    'root', v_root_obj,
    'nodes', coalesce(v_nodes, '[]'::jsonb),
    'pending', coalesce(v_pending, 0),
    'stuck', coalesce(v_stuck, '[]'::jsonb)
  );
END;
$$;

-- A creator changes a topic, from the existing list only. Errors start with a
-- code the client turns into a sentence.
CREATE OR REPLACE FUNCTION public.set_question_topic(p_question_id uuid, p_topic_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_owner uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'QUESTION_TOPIC_FORBIDDEN: sign in to change a question''s topic.';
  END IF;

  SELECT e.user_id INTO v_owner
  FROM public.parsed_questions q
  JOIN public.sections s ON s.id = q.section_id
  JOIN public.exams e ON e.id = s.exam_id
  WHERE q.id = p_question_id;
  IF NOT FOUND OR v_owner IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'QUESTION_TOPIC_FORBIDDEN: only the exam''s owner can change a question''s topic.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.can_view_question_topics = true
  ) THEN
    RAISE EXCEPTION 'QUESTION_TOPICS_NOT_GRANTED: topic tags are not enabled for this account.';
  END IF;

  RETURN public.question_topic_assign(p_question_id, p_topic_id);
END;
$$;


-- ============================================================
-- 10. profiles.can_view_question_topics — the per-creator grant, off by default
--
-- Same four steps and the same shape as can_use_ai_import (20260912000000), so
-- the admin console's existing grant toggle works on it unchanged. It governs
-- only what a creator SEES and may change; tagging itself runs for every
-- question regardless. Not added to public_profiles.
-- ============================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_question_topics boolean;
UPDATE public.profiles SET can_view_question_topics = false WHERE can_view_question_topics IS NULL;
ALTER TABLE public.profiles ALTER COLUMN can_view_question_topics SET DEFAULT false;
ALTER TABLE public.profiles ALTER COLUMN can_view_question_topics SET NOT NULL;

COMMENT ON COLUMN public.profiles.can_view_question_topics IS
  'Admin-granted: may this creator see and change the topic chip on their questions? false for everyone until granted from the admin console. Checked by get_question_topic_context and set_question_topic, not only by the UI.';


-- ============================================================
-- 11. Admin functions
--
-- Every one opens with the house gate, verbatim. That gate lets a caller with
-- NO e-mail claim through (NULL NOT IN (...) is NULL, and IF NULL does not
-- fire) — which is what the anonymous key presents. So for these functions the
-- lock on the door is section 13, which takes EXECUTE away from anon: do not
-- remove it believing the body check is enough.
-- ============================================================

-- The edge function asks this, with the caller's own JWT, before it will act
-- for the admin console.
--
-- That function is deployed with verify_jwt off (the scheduler has no JWT), so
-- anybody on the internet can reach the code that calls this. It therefore does
-- not lean on EXECUTE alone: a caller with NO e-mail claim is refused here as
-- well. That covers the anonymous key if the lock in section 13 is ever lost,
-- and the service key that a supabase-js client silently falls back to when a
-- request arrives without an Authorization header.
CREATE OR REPLACE FUNCTION public.admin_topic_tagger_gate()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.jwt() ->> 'email' IS NULL THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;
  RETURN true;
END;
$$;

-- Grant/revoke, one creator at a time. Twin of admin_set_ai_import_access: an
-- explicit setter (a toggle would let a double-click flip it back), and
-- UPDATE-only (minting a profile row here would skip onboarding).
CREATE OR REPLACE FUNCTION public.admin_set_question_topics_access(
  target_user_id uuid,
  allow boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_status boolean;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  UPDATE public.profiles
  SET can_view_question_topics = coalesce(allow, false)
  WHERE id = target_user_id
  RETURNING can_view_question_topics INTO new_status;

  IF new_status IS NULL THEN
    RAISE EXCEPTION 'This account has no profile yet — it must finish onboarding before topic tags can be granted.';
  END IF;

  RETURN new_status;
END;
$$;

-- One row per exam in the syllabus, with what is under it.
CREATE OR REPLACE FUNCTION public.admin_syllabus_roots()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_out jsonb;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT jsonb_agg(
           jsonb_build_object(
             'id', r.id,
             'name', r.name,
             'origin', r.origin,
             'review_status', r.review_status,
             'subjects', coalesce(c.subjects, 0),
             'chapters', coalesce(c.chapters, 0),
             'topics', coalesce(c.topics, 0),
             'pending', coalesce(c.pending, 0),
             'questions', coalesce(qc.questions, 0))
           ORDER BY r.name, r.id)
    INTO v_out
  FROM public.syllabus_nodes r
  LEFT JOIN (
    SELECT n.root_id,
           count(*) FILTER (WHERE n.level = 2) AS subjects,
           count(*) FILTER (WHERE n.level = 3) AS chapters,
           count(*) FILTER (WHERE n.level = 4) AS topics,
           count(*) FILTER (WHERE n.review_status = 'pending') AS pending
    FROM public.syllabus_nodes n
    GROUP BY n.root_id
  ) c ON c.root_id = r.id
  LEFT JOIN (
    SELECT n.root_id, count(*) AS questions
    FROM public.parsed_questions q
    JOIN public.syllabus_nodes n ON n.id = q.topic_id
    GROUP BY n.root_id
  ) qc ON qc.root_id = r.id
  WHERE r.parent_id IS NULL;

  RETURN coalesce(v_out, '[]'::jsonb);
END;
$$;

-- One exam's whole tree, flat, plus the retired spellings that lead into it.
-- "questions" counts those tagged with exactly that entry, so it is 0 above
-- topic level. Any entry's id may be passed; its exam's tree comes back.
CREATE OR REPLACE FUNCTION public.admin_syllabus_tree(p_root uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_root    uuid;
  v_nodes   jsonb;
  v_aliases jsonb;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT n.root_id INTO v_root FROM public.syllabus_nodes n WHERE n.id = p_root;

  SELECT jsonb_agg(
           jsonb_build_object(
             'id', n.id,
             'parent_id', n.parent_id,
             'level', n.level,
             'name', n.name,
             'origin', n.origin,
             'review_status', n.review_status,
             'questions', coalesce(qc.questions, 0))
           ORDER BY n.level, n.name, n.id)
    INTO v_nodes
  FROM public.syllabus_nodes n
  LEFT JOIN (
    SELECT q.topic_id, count(*) AS questions
    FROM public.parsed_questions q
    WHERE q.topic_id IN (
      SELECT t4.id FROM public.syllabus_nodes t4 WHERE t4.root_id = v_root AND t4.level = 4
    )
    GROUP BY q.topic_id
  ) qc ON qc.topic_id = n.id
  WHERE n.root_id = v_root;

  SELECT jsonb_agg(
           jsonb_build_object('id', a.id, 'parent_id', a.parent_id, 'name', a.name, 'node_id', a.node_id)
           ORDER BY a.name, a.id)
    INTO v_aliases
  FROM public.syllabus_aliases a
  JOIN public.syllabus_nodes n ON n.id = a.node_id
  WHERE n.root_id = v_root;

  RETURN jsonb_build_object(
    'nodes', coalesce(v_nodes, '[]'::jsonb),
    'aliases', coalesce(v_aliases, '[]'::jsonb)
  );
END;
$$;

-- The review queue: what the AI invented, oldest first, each with its path,
-- how many questions already sit under it, and one of them to judge it by.
CREATE OR REPLACE FUNCTION public.admin_syllabus_pending(p_limit int DEFAULT 200)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit int := GREATEST(1, LEAST(coalesce(p_limit, 200), 1000));
  v_out   jsonb;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT jsonb_agg(pn.obj ORDER BY pn.created_at, pn.id)
    INTO v_out
  FROM (
    SELECT n.created_at, n.id,
           jsonb_build_object(
             'id', n.id,
             'level', n.level,
             'name', n.name,
             'root_id', n.root_id,
             'path', (
               SELECT jsonb_agg(jsonb_build_object('id', a.id, 'level', a.level, 'name', a.name)
                                ORDER BY a.level)
               FROM public.syllabus_nodes a
               WHERE a.id IN (n.id, p1.id, p2.id, p3.id)
             ),
             'questions', (
               SELECT count(*) FROM public.parsed_questions q WHERE q.topic_id = ANY(sub.ids)
             ),
             'sample', (
               SELECT nullif(left(public.question_topic_plain_text(sq.text), 240), '')
               FROM (
                 SELECT q.text, q.created_at, q.id
                 FROM public.parsed_questions q
                 WHERE q.topic_id = ANY(sub.ids)
                 ORDER BY q.created_at DESC, q.id
                 LIMIT 5
               ) sq
               ORDER BY (public.question_topic_plain_text(sq.text) <> '') DESC, sq.created_at DESC, sq.id
               LIMIT 1
             ),
             'created_at', n.created_at) AS obj
    FROM (
      SELECT pd.*
      FROM public.syllabus_nodes pd
      WHERE pd.review_status = 'pending'
      ORDER BY pd.created_at, pd.id
      LIMIT v_limit
    ) n
    LEFT JOIN public.syllabus_nodes p1 ON p1.id = n.parent_id
    LEFT JOIN public.syllabus_nodes p2 ON p2.id = p1.parent_id
    LEFT JOIN public.syllabus_nodes p3 ON p3.id = p2.parent_id
    CROSS JOIN LATERAL (SELECT public.syllabus_subtree_ids(n.id) AS ids) sub
  ) pn;

  RETURN coalesce(v_out, '[]'::jsonb);
END;
$$;

-- Add an entry by hand. p_parent NULL adds an exam.
CREATE OR REPLACE FUNCTION public.admin_syllabus_add(p_parent uuid, p_name text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name     text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_key      text;
  v_existing uuid;
  v_id       uuid;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  v_key := public.syllabus_norm_key(v_name);
  IF v_key = '' THEN
    RAISE EXCEPTION 'SYLLABUS_NAME_INVALID: a name needs English letters or digits.';
  END IF;
  IF char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'SYLLABUS_NAME_INVALID: a name can be at most 120 characters.';
  END IF;
  IF p_parent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.syllabus_nodes n WHERE n.id = p_parent) THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: the entry this was to be filed under no longer exists.';
  END IF;

  v_existing := public.syllabus_live_child(p_parent, v_key);
  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'SYLLABUS_DUPLICATE: "%" already exists here.',
      (SELECT n.name FROM public.syllabus_nodes n WHERE n.id = v_existing);
  END IF;

  -- A retired spelling with this key gives way: the admin is bringing the
  -- entry back on purpose.
  IF p_parent IS NULL THEN
    DELETE FROM public.syllabus_aliases a WHERE a.parent_id IS NULL AND a.norm_key = v_key;
  ELSE
    DELETE FROM public.syllabus_aliases a WHERE a.parent_id = p_parent AND a.norm_key = v_key;
  END IF;

  INSERT INTO public.syllabus_nodes (parent_id, name, origin, review_status, created_by)
  VALUES (p_parent, v_name, 'admin', 'approved', auth.uid())
  RETURNING id INTO v_id;

  RETURN (SELECT to_jsonb(n) FROM public.syllabus_nodes n WHERE n.id = v_id);
END;
$$;

-- Rename. The old spelling is kept as an alias, and renaming is a review
-- decision, so the entry is approved.
CREATE OR REPLACE FUNCTION public.admin_syllabus_rename(p_node uuid, p_name text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_node     public.syllabus_nodes%ROWTYPE;
  v_name     text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_key      text;
  v_existing uuid;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT * INTO v_node FROM public.syllabus_nodes n WHERE n.id = p_node FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: this entry no longer exists.';
  END IF;

  v_key := public.syllabus_norm_key(v_name);
  IF v_key = '' THEN
    RAISE EXCEPTION 'SYLLABUS_NAME_INVALID: a name needs English letters or digits.';
  END IF;
  IF char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'SYLLABUS_NAME_INVALID: a name can be at most 120 characters.';
  END IF;

  v_existing := public.syllabus_live_child(v_node.parent_id, v_key);
  IF v_existing IS NOT NULL AND v_existing <> p_node THEN
    RAISE EXCEPTION 'SYLLABUS_DUPLICATE: "%" already exists here — merge the two instead.',
      (SELECT n.name FROM public.syllabus_nodes n WHERE n.id = v_existing);
  END IF;

  -- The new spelling may be someone's retired one; the live entry wins.
  IF v_node.parent_id IS NULL THEN
    DELETE FROM public.syllabus_aliases a WHERE a.parent_id IS NULL AND a.norm_key = v_key;
  ELSE
    DELETE FROM public.syllabus_aliases a WHERE a.parent_id = v_node.parent_id AND a.norm_key = v_key;
  END IF;

  UPDATE public.syllabus_nodes
     SET name = v_name,
         review_status = 'approved'
   WHERE id = p_node;

  IF v_key <> v_node.norm_key THEN
    PERFORM public.syllabus_add_alias(v_node.parent_id, v_node.name, p_node);
  END IF;

  RETURN (SELECT to_jsonb(n) FROM public.syllabus_nodes n WHERE n.id = p_node);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_syllabus_approve(p_node_ids uuid[])
RETURNS int
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count int;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  UPDATE public.syllabus_nodes
     SET review_status = 'approved'
   WHERE id = ANY(coalesce(p_node_ids, ARRAY[]::uuid[]))
     AND review_status = 'pending';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Fold p_from into p_into. Internal and recursive; admin_syllabus_merge is the
-- gated front door and does the level and root checks.
--
--   children   a child of p_from that p_into already has (same key, or a
--              retired spelling of it) is folded into that one, recursively.
--              The rest simply move across, their subtrees with them.
--   questions  tagged p_from now point at p_into.
--   aliases    whatever pointed at p_from points at p_into; spellings retired
--              UNDER p_from move under p_into; and p_from's own name becomes a
--              retired spelling of p_into — under p_into's parent, and, when
--              the two had different parents, under p_from's old parent too,
--              so the entry is not re-created where the admin just removed it.
--
-- Both rows are locked first. A worker about to tag a question with p_from, or
-- to file something new under it, waits, and then fails its foreign key
-- cleanly: that unit is retried against the tree as it now is.
CREATE OR REPLACE FUNCTION public.syllabus_merge_nodes(p_from uuid, p_into uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_from      public.syllabus_nodes%ROWTYPE;
  v_into      public.syllabus_nodes%ROWTYPE;
  child       record;
  v_target    uuid;
  v_sub       jsonb;
  v_questions int := 0;
  v_merged    int := 0;
  v_moved     int := 0;
  v_n         int;
BEGIN
  IF p_from IS NULL OR p_into IS NULL OR p_from = p_into THEN
    RAISE EXCEPTION 'SYLLABUS_MERGE_INVALID: choose two different entries to merge.';
  END IF;

  PERFORM 1 FROM public.syllabus_nodes n WHERE n.id IN (p_from, p_into) ORDER BY n.id FOR UPDATE;

  SELECT * INTO v_from FROM public.syllabus_nodes n WHERE n.id = p_from;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: the entry to merge no longer exists.';
  END IF;
  SELECT * INTO v_into FROM public.syllabus_nodes n WHERE n.id = p_into;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: the entry to merge into no longer exists.';
  END IF;
  IF v_from.level <> v_into.level THEN
    RAISE EXCEPTION 'SYLLABUS_LEVEL_MISMATCH: only entries of the same kind can be merged.';
  END IF;

  FOR child IN
    SELECT n.id, n.name, n.level
    FROM public.syllabus_nodes n
    WHERE n.parent_id = p_from
    ORDER BY n.name, n.id
  LOOP
    v_target := public.syllabus_find_child(p_into, child.name);

    IF v_target IS NOT NULL AND v_target <> child.id AND EXISTS (
      SELECT 1 FROM public.syllabus_nodes x
      WHERE x.id = v_target AND x.level = child.level AND x.root_id = v_into.root_id
    ) THEN
      v_sub := public.syllabus_merge_nodes(child.id, v_target);
      v_merged := v_merged + 1 + (v_sub ->> 'merged_children')::int;
      v_moved := v_moved + (v_sub ->> 'moved_children')::int;
      v_questions := v_questions + (v_sub ->> 'moved_questions')::int;
    ELSE
      -- Nothing like it under the survivor: the child moves across. A retired
      -- spelling with its key gives way to the live entry.
      DELETE FROM public.syllabus_aliases a
       WHERE a.parent_id = p_into
         AND a.norm_key = public.syllabus_norm_key(child.name);

      UPDATE public.syllabus_nodes SET parent_id = p_into WHERE id = child.id;

      -- Its subtree follows, one level at a time: the shape trigger reads each
      -- row's root off its parent, so the parents have to be right first.
      UPDATE public.syllabus_nodes d
         SET root_id = v_into.root_id
       WHERE d.parent_id = child.id
         AND d.root_id <> v_into.root_id;
      UPDATE public.syllabus_nodes d
         SET root_id = v_into.root_id
       WHERE d.parent_id IN (SELECT g.id FROM public.syllabus_nodes g WHERE g.parent_id = child.id)
         AND d.root_id <> v_into.root_id;

      v_moved := v_moved + 1;
    END IF;
  END LOOP;

  -- Take the question rows without waiting (P1). This statement touches many
  -- creators' rows at once; waiting on one of them while holding the others
  -- could deadlock with a creator's own save, and Postgres might cancel THEIR
  -- save rather than this one. Better that the admin presses the button again.
  BEGIN
    PERFORM 1 FROM public.parsed_questions q WHERE q.topic_id = p_from ORDER BY q.id FOR UPDATE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'SYLLABUS_BUSY: a creator is saving one of these questions right now — try again in a moment.';
  END;

  UPDATE public.parsed_questions SET topic_id = p_into WHERE topic_id = p_from;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_questions := v_questions + v_n;

  UPDATE public.syllabus_aliases SET node_id = p_into WHERE node_id = p_from;

  DELETE FROM public.syllabus_aliases a
   WHERE a.parent_id = p_from
     AND (EXISTS (SELECT 1 FROM public.syllabus_nodes n
                  WHERE n.parent_id = p_into AND n.norm_key = a.norm_key)
          OR EXISTS (SELECT 1 FROM public.syllabus_aliases b
                     WHERE b.parent_id = p_into AND b.norm_key = a.norm_key));
  UPDATE public.syllabus_aliases SET parent_id = p_into WHERE parent_id = p_from;

  DELETE FROM public.syllabus_nodes WHERE id = p_from;

  -- Only now, with p_from gone, is its key free to become a retired spelling.
  PERFORM public.syllabus_add_alias(v_into.parent_id, v_from.name, p_into);
  IF v_from.parent_id IS DISTINCT FROM v_into.parent_id
     AND (v_from.parent_id IS NULL
          OR EXISTS (SELECT 1 FROM public.syllabus_nodes n WHERE n.id = v_from.parent_id)) THEN
    PERFORM public.syllabus_add_alias(v_from.parent_id, v_from.name, p_into);
  END IF;

  RETURN jsonb_build_object(
    'moved_questions', v_questions,
    'merged_children', v_merged,
    'moved_children', v_moved
  );
END;
$$;

-- Merge two entries of the same level. Subjects, chapters and topics must
-- belong to the same exam; two EXAMS may be merged with each other — that is
-- how a category that was spelled two ways becomes one syllabus.
CREATE OR REPLACE FUNCTION public.admin_syllabus_merge(p_from uuid, p_into uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from public.syllabus_nodes%ROWTYPE;
  v_into public.syllabus_nodes%ROWTYPE;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  IF p_from IS NULL OR p_into IS NULL OR p_from = p_into THEN
    RAISE EXCEPTION 'SYLLABUS_MERGE_INVALID: choose two different entries to merge.';
  END IF;

  SELECT * INTO v_from FROM public.syllabus_nodes n WHERE n.id = p_from;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: the entry to merge no longer exists.';
  END IF;
  SELECT * INTO v_into FROM public.syllabus_nodes n WHERE n.id = p_into;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: the entry to merge into no longer exists.';
  END IF;

  IF v_from.level <> v_into.level THEN
    RAISE EXCEPTION 'SYLLABUS_LEVEL_MISMATCH: only entries of the same kind can be merged.';
  END IF;
  IF v_from.level > 1 AND v_from.root_id <> v_into.root_id THEN
    RAISE EXCEPTION 'SYLLABUS_ROOT_MISMATCH: both entries must belong to the same exam.';
  END IF;

  RETURN public.syllabus_merge_nodes(p_from, p_into);
END;
$$;

-- Move an entry under another parent of the same exam, one level up. Its own
-- retired spellings go with it.
CREATE OR REPLACE FUNCTION public.admin_syllabus_move(p_node uuid, p_new_parent uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_node     public.syllabus_nodes%ROWTYPE;
  v_parent   public.syllabus_nodes%ROWTYPE;
  v_existing uuid;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT * INTO v_node FROM public.syllabus_nodes n WHERE n.id = p_node FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: this entry no longer exists.';
  END IF;
  SELECT * INTO v_parent FROM public.syllabus_nodes n WHERE n.id = p_new_parent;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: the entry to move it under no longer exists.';
  END IF;

  IF v_node.level = 1 OR v_parent.level <> v_node.level - 1 THEN
    RAISE EXCEPTION 'SYLLABUS_LEVEL_MISMATCH: an entry can only move under one that is exactly one level above it.';
  END IF;
  IF v_parent.root_id <> v_node.root_id THEN
    RAISE EXCEPTION 'SYLLABUS_ROOT_MISMATCH: an entry can only move within its own exam.';
  END IF;
  IF v_node.parent_id = p_new_parent THEN
    RETURN to_jsonb(v_node);
  END IF;

  v_existing := public.syllabus_live_child(p_new_parent, v_node.norm_key);
  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'SYLLABUS_DUPLICATE: "%" already exists there — merge the two instead.',
      (SELECT n.name FROM public.syllabus_nodes n WHERE n.id = v_existing);
  END IF;

  DELETE FROM public.syllabus_aliases a
   WHERE a.parent_id = p_new_parent AND a.norm_key = v_node.norm_key;

  -- The entry's own retired spellings follow it, unless the name is taken at
  -- the destination.
  DELETE FROM public.syllabus_aliases a
   WHERE a.node_id = p_node
     AND a.parent_id = v_node.parent_id
     AND (EXISTS (SELECT 1 FROM public.syllabus_nodes n
                  WHERE n.parent_id = p_new_parent AND n.norm_key = a.norm_key)
          OR EXISTS (SELECT 1 FROM public.syllabus_aliases b
                     WHERE b.parent_id = p_new_parent AND b.norm_key = a.norm_key));
  UPDATE public.syllabus_aliases
     SET parent_id = p_new_parent
   WHERE node_id = p_node AND parent_id = v_node.parent_id;

  UPDATE public.syllabus_nodes SET parent_id = p_new_parent WHERE id = p_node;

  RETURN (SELECT to_jsonb(n) FROM public.syllabus_nodes n WHERE n.id = p_node);
END;
$$;

-- Delete an entry nobody uses, with whatever is under it.
CREATE OR REPLACE FUNCTION public.admin_syllabus_delete(p_node uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids   uuid[];
  v_count bigint;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  PERFORM 1 FROM public.syllabus_nodes n WHERE n.id = p_node FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: this entry no longer exists.';
  END IF;

  v_ids := public.syllabus_subtree_ids(p_node);
  SELECT count(*) INTO v_count FROM public.parsed_questions q WHERE q.topic_id = ANY(v_ids);
  IF v_count > 0 THEN
    RAISE EXCEPTION 'SYLLABUS_IN_USE: % questions use this entry — merge it into another one instead.', v_count;
  END IF;

  DELETE FROM public.syllabus_nodes WHERE id = p_node;
  RETURN jsonb_build_object('deleted', cardinality(v_ids));
END;
$$;

-- Reject an entry the AI invented that is simply wrong: its questions go back
-- to the worker, then it and everything under it is removed.
CREATE OR REPLACE FUNCTION public.admin_syllabus_reject(p_node uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids   uuid[];
  v_count int;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  PERFORM 1 FROM public.syllabus_nodes n WHERE n.id = p_node FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SYLLABUS_NOT_FOUND: this entry no longer exists.';
  END IF;

  v_ids := public.syllabus_subtree_ids(p_node);

  -- Without waiting, for the reason given in syllabus_merge_nodes (P1).
  BEGIN
    PERFORM 1 FROM public.parsed_questions q WHERE q.topic_id = ANY(v_ids) ORDER BY q.id FOR UPDATE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'SYLLABUS_BUSY: a creator is saving one of these questions right now — try again in a moment.';
  END;

  WITH cleared AS (
    UPDATE public.parsed_questions
       SET topic_id = NULL,
           topic_source = NULL
     WHERE topic_id = ANY(v_ids)
    RETURNING id
  )
  INSERT INTO public.question_topic_queue
         (question_id, reason, priority, attempts, next_attempt_at, last_error)
  SELECT c.id, 'retag', 0, 0, now(), NULL
  FROM cleared c
  ON CONFLICT (question_id) DO UPDATE
     SET reason = 'retag',
         priority = 0,
         attempts = 0,
         next_attempt_at = now(),
         last_error = NULL,
         claim_run = NULL,
         updated_at = now();
  GET DIAGNOSTICS v_count = ROW_COUNT;

  DELETE FROM public.syllabus_nodes WHERE id = p_node;
  RETURN jsonb_build_object('requeued', v_count);
END;
$$;

-- Load a starter syllabus. p_tree is the "subjects" array of a seed file:
--   [ { "name": ..., "chapters": [ { "name": ..., "topics": [ "...", ... ] } ] } ]
-- Every entry is found or created (origin 'seed'); one that was waiting for
-- review is approved, since the starter syllabus vouches for it. "created" and
-- "existing" count the entries of p_tree — the exam itself is not counted — so
-- loading a file twice reports created 0 the second time.
CREATE OR REPLACE FUNCTION public.admin_syllabus_seed(p_exam text, p_tree jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sj         record;
  ch         record;
  tp         record;
  v_root     uuid;
  v_subject  uuid;
  v_chapter  uuid;
  v_topic    uuid;
  v_created  int := 0;
  v_existing int := 0;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  IF public.syllabus_norm_key(p_exam) = '' THEN
    RAISE EXCEPTION 'SYLLABUS_NAME_INVALID: the starter syllabus does not name its exam.';
  END IF;
  IF p_tree IS NULL OR jsonb_typeof(p_tree) <> 'array' THEN
    RAISE EXCEPTION 'SYLLABUS_SEED_INVALID: expected the list of subjects.';
  END IF;

  v_root := public.syllabus_resolve_child(NULL, public.syllabus_exam_root_name(p_exam), 'seed');

  FOR sj IN SELECT el.value AS node FROM jsonb_array_elements(p_tree) AS el(value)
  LOOP
    v_subject := public.syllabus_find_child(v_root, sj.node ->> 'name');
    IF v_subject IS NULL THEN
      v_subject := public.syllabus_resolve_child(v_root, sj.node ->> 'name', 'seed');
      v_created := v_created + 1;
    ELSE
      v_existing := v_existing + 1;
      UPDATE public.syllabus_nodes SET review_status = 'approved'
       WHERE id = v_subject AND review_status = 'pending';
    END IF;

    FOR ch IN
      SELECT el.value AS node
      FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(sj.node -> 'chapters') = 'array'
                  THEN sj.node -> 'chapters' ELSE '[]'::jsonb END) AS el(value)
    LOOP
      v_chapter := public.syllabus_find_child(v_subject, ch.node ->> 'name');
      IF v_chapter IS NULL THEN
        v_chapter := public.syllabus_resolve_child(v_subject, ch.node ->> 'name', 'seed');
        v_created := v_created + 1;
      ELSE
        v_existing := v_existing + 1;
        UPDATE public.syllabus_nodes SET review_status = 'approved'
         WHERE id = v_chapter AND review_status = 'pending';
      END IF;

      FOR tp IN
        SELECT el.value AS name
        FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(ch.node -> 'topics') = 'array'
                    THEN ch.node -> 'topics' ELSE '[]'::jsonb END) AS el(value)
      LOOP
        v_topic := public.syllabus_find_child(v_chapter, tp.name);
        IF v_topic IS NULL THEN
          v_topic := public.syllabus_resolve_child(v_chapter, tp.name, 'seed');
          v_created := v_created + 1;
        ELSE
          v_existing := v_existing + 1;
          UPDATE public.syllabus_nodes SET review_status = 'approved'
           WHERE id = v_topic AND review_status = 'pending';
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('created', v_created, 'existing', v_existing);
END;
$$;

-- The health panel: every link of the chain in one object, so the console can
-- name the one that is broken. The secret is never part of it.
--
-- cron and last_http read pg_cron's and pg_net's own tables. Neither exists
-- until the cron migration is pasted, and a database may never have them, so
-- both are looked up by name and read through dynamic SQL inside their own
-- blocks: "cron": { "installed": null } means pg_cron is not there at all.
CREATE OR REPLACE FUNCTION public.admin_topic_tagger_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state     public.topic_tagger_state%ROWTYPE;
  v_questions jsonb;
  v_queue     jsonb;
  v_keys      jsonb;
  v_runs      jsonb;
  v_calls     int;
  v_schedule  text;
  v_cron      jsonb := jsonb_build_object('installed', NULL, 'schedule', NULL);
  v_http      jsonb := NULL;
  v_code      int;
  v_msg       text;
  v_timed_out boolean;
  v_at        timestamptz;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT * INTO v_state FROM public.topic_tagger_state s WHERE s.id;

  SELECT jsonb_build_object(
           'total', count(*),
           'tagged', count(*) FILTER (WHERE q.topic_id IS NOT NULL),
           'ai', count(*) FILTER (WHERE q.topic_id IS NOT NULL AND q.topic_source IS DISTINCT FROM 'manual'),
           'manual', count(*) FILTER (WHERE q.topic_id IS NOT NULL AND q.topic_source = 'manual'),
           'untagged', count(*) FILTER (WHERE q.topic_id IS NULL))
    INTO v_questions
  FROM public.parsed_questions q;

  -- The two never overlap, so the panel can add them up and get the length of
  -- admin_topic_needs_attention: a question parked as empty counts as empty
  -- however often it was tried, as the Needs attention list files it.
  SELECT jsonb_build_object(
           'total', count(*),
           'due', count(*) FILTER (WHERE k.next_attempt_at <= now()),
           'needs_attention', count(*) FILTER (WHERE k.attempts >= 5
                                                 AND coalesce(k.last_error, '') NOT LIKE 'empty:%'),
           'empty', count(*) FILTER (WHERE k.last_error LIKE 'empty:%'))
    INTO v_queue
  FROM public.question_topic_queue k;

  SELECT coalesce(jsonb_agg(jsonb_build_object('slot', k.slot, 'until', k.until, 'reason', k.reason)
                            ORDER BY k.slot), '[]'::jsonb)
    INTO v_keys
  FROM public.topic_tagger_key_rest k
  WHERE k.until > now();

  SELECT coalesce(jsonb_agg(to_jsonb(lr) ORDER BY lr.started_at DESC, lr.id), '[]'::jsonb)
    INTO v_runs
  FROM (
    SELECT rn.* FROM public.topic_tagger_runs rn ORDER BY rn.started_at DESC, rn.id LIMIT 10
  ) lr;

  SELECT coalesce(sum(r.gemini_calls), 0)::int INTO v_calls
  FROM public.topic_tagger_runs r
  WHERE r.started_at >= public.topic_tagger_day_start();

  IF to_regclass('cron.job') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT j.schedule::text FROM cron.job j WHERE j.jobname = $1 LIMIT 1'
        INTO v_schedule
        USING 'topic-tagger-tick';
      v_cron := jsonb_build_object('installed', v_schedule IS NOT NULL, 'schedule', v_schedule);
    EXCEPTION WHEN OTHERS THEN
      v_cron := jsonb_build_object('installed', NULL, 'schedule', NULL);
    END;
  END IF;

  IF v_state.last_request_id IS NOT NULL AND to_regclass('net._http_response') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT h.status_code, h.error_msg, h.timed_out, h.created
               FROM net._http_response h WHERE h.id = $1 LIMIT 1'
        INTO v_code, v_msg, v_timed_out, v_at
        USING v_state.last_request_id;
      -- No row = the request is still in flight, or pg_net has already expired
      -- the response: say when it was sent and leave the outcome unknown.
      v_http := jsonb_build_object(
        'status_code', v_code,
        'error', CASE WHEN v_msg IS NOT NULL THEN v_msg
                      WHEN coalesce(v_timed_out, false) THEN 'timed out' END,
        'at', coalesce(v_at, v_state.last_tick_at));
    EXCEPTION WHEN OTHERS THEN
      v_http := NULL;
    END;
  END IF;

  RETURN jsonb_build_object(
    'questions', v_questions,
    'queue', v_queue,
    'review_pending', (SELECT count(*) FROM public.syllabus_nodes n WHERE n.review_status = 'pending'),
    'roots', (SELECT count(*) FROM public.syllabus_nodes n WHERE n.parent_id IS NULL),
    'state', jsonb_build_object(
      'enabled', coalesce(v_state.enabled, false),
      'running_until', v_state.running_until,
      'paused_until', v_state.paused_until,
      'pause_reason', v_state.pause_reason,
      'function_url', v_state.function_url,
      'last_tick_at', v_state.last_tick_at,
      'model_chain', v_state.model_chain),
    'keys', v_keys,
    'calls_today', v_calls,
    'runs', v_runs,
    'cron', v_cron,
    'last_http', v_http
  );
END;
$$;

-- Questions the worker cannot finish on its own: five failures or more, or
-- nothing to classify. Worst first.
CREATE OR REPLACE FUNCTION public.admin_topic_needs_attention(p_limit int DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit int := GREATEST(1, LEAST(coalesce(p_limit, 100), 1000));
  v_out   jsonb;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  SELECT jsonb_agg(na.obj ORDER BY na.attempts DESC, na.enqueued_at, na.question_id)
    INTO v_out
  FROM (
    SELECT k.attempts, k.enqueued_at, k.question_id,
           jsonb_build_object(
             'question_id', q.id,
             'exam_id', e.id,
             'exam_name', e.name,
             'exam_category', e.exam_category,
             'root_id', public.syllabus_find_child(NULL, public.syllabus_exam_root_name(e.exam_category)),
             'section_name', s.name,
             'q_no', q.q_no,
             'snippet', left(public.question_topic_plain_text(q.text), 200),
             'has_image', (coalesce(q.image_url, '') <> ''
                           OR coalesce(cardinality(q.image_urls), 0) > 0
                           OR position('<img' IN coalesce(q.text, '')) > 0),
             'attempts', k.attempts,
             'last_error', k.last_error,
             'next_attempt_at', k.next_attempt_at) AS obj
    FROM (
      SELECT kk.*
      FROM public.question_topic_queue kk
      WHERE kk.attempts >= 5 OR kk.last_error LIKE 'empty:%'
      ORDER BY kk.attempts DESC, kk.enqueued_at, kk.question_id
      LIMIT v_limit
    ) k
    JOIN public.parsed_questions q ON q.id = k.question_id
    JOIN public.sections s ON s.id = q.section_id
    JOIN public.exams e ON e.id = s.exam_id
  ) na;

  RETURN coalesce(v_out, '[]'::jsonb);
END;
$$;

-- The admin sets a topic on any question (the needs-attention list). Same rule
-- about the exam's own syllabus, twins included, source 'manual'.
CREATE OR REPLACE FUNCTION public.admin_set_question_topic(p_question_id uuid, p_topic_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  RETURN public.question_topic_assign(p_question_id, p_topic_id);
END;
$$;

-- Start over on the given questions — or, with no list, on everything the
-- needs-attention list shows.
CREATE OR REPLACE FUNCTION public.admin_topic_retry(p_question_ids uuid[] DEFAULT NULL)
RETURNS int
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count int;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  IF p_question_ids IS NULL THEN
    UPDATE public.question_topic_queue
       SET attempts = 0, next_attempt_at = now(), last_error = NULL, updated_at = now()
     WHERE attempts >= 5 OR last_error LIKE 'empty:%';
  ELSE
    UPDATE public.question_topic_queue
       SET attempts = 0, next_attempt_at = now(), last_error = NULL, updated_at = now()
     WHERE question_id = ANY(p_question_ids);
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- The admin's own switch. Off = the scheduler stops calling and "Run now"
-- answers "disabled"; nothing queued is lost.
CREATE OR REPLACE FUNCTION public.admin_topic_tagger_set_enabled(p_enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enabled boolean;
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  UPDATE public.topic_tagger_state s
     SET enabled = coalesce(p_enabled, false),
         updated_at = now()
   WHERE s.id
  RETURNING s.enabled INTO v_enabled;

  RETURN coalesce(v_enabled, false);
END;
$$;


-- ============================================================
-- 12. admin_get_all_users — carry the new grant so the console can show it
--
-- Body copied forward from 20261128000000 (the current definition) with one
-- column appended. DROP first: the return type changed. search_path is pinned
-- here as on every other SECURITY DEFINER function in this file; nothing else
-- about the body differs.
-- ============================================================
DROP FUNCTION IF EXISTS public.admin_get_all_users();
CREATE OR REPLACE FUNCTION public.admin_get_all_users()
RETURNS TABLE (
  id uuid,
  email text,
  phone text,
  user_type text,
  username text,
  created_at timestamptz,
  is_verified boolean,
  last_sign_in_at timestamptz,
  exams_created int,
  exams_attempted int,
  can_set_paper_type boolean,
  can_use_ai_import boolean,
  last_active_at timestamptz,
  can_view_question_topics boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.jwt() ->> 'email' NOT IN ('abarnwal3008@mocksetu.in', 'admin@mocksetu.in') THEN
    RAISE EXCEPTION 'Access Denied: Admin privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    u.email::text,
    coalesce(nullif(p.phone_number, ''), u.phone::text) AS phone,
    (u.raw_user_meta_data->>'user_type')::text AS user_type,
    p.username::text,
    u.created_at,
    coalesce(p.is_verified, false) AS is_verified,
    u.last_sign_in_at,
    (select count(*)::int from public.exams e where e.user_id = u.id) AS exams_created,
    -- Engaged sittings only (20260851000000): a raw attempt count included
    -- anyone who opened a paper and closed the tab.
    (select count(*)::int from public.admin_engaged_sittings(u.id)) AS exams_attempted,
    coalesce(p.can_set_paper_type, false) AS can_set_paper_type,
    coalesce(p.can_use_ai_import, false) AS can_use_ai_import,
    -- A sign-in is activity too; greatest() skips whichever side is NULL.
    greatest(p.last_active_at, u.last_sign_in_at) AS last_active_at,
    coalesce(p.can_view_question_topics, false) AS can_view_question_topics
  FROM auth.users u
  LEFT JOIN public.profiles p ON u.id = p.id
  ORDER BY u.created_at DESC;
END;
$$;


-- ============================================================
-- 13. Who may call what
--
-- A Supabase project grants EXECUTE on every new function in public directly to
-- anon and authenticated, so a revoke that names only PUBLIC removes nothing
-- (20260850000000). Every function this file defines is listed in exactly one
-- of the two groups below and treated accordingly:
--
--   v_service  helpers, worker functions and trigger functions. Nothing in a
--              browser calls these. Closed to PUBLIC, anon AND authenticated.
--   v_authed   what the exam page and the admin console call, and
--              question_topic_for_section, which the insert guard calls AS the
--              inserting browser. Closed to PUBLIC and anon (anon cannot insert
--              a question at all); signed-in users keep EXECUTE and each
--              function decides inside what that user may do.
--
-- Signatures come from the catalog, so they cannot drift from what is
-- installed. The self-check at the end tests both directions.
-- ============================================================
DO $lock$
DECLARE
  r         record;
  v_service text[] := ARRAY[
    'syllabus_norm_key', 'syllabus_clean_name', 'syllabus_exam_root_name',
    'syllabus_live_child', 'syllabus_find_child', 'syllabus_resolve_child',
    'syllabus_node_path', 'syllabus_subtree_ids', 'syllabus_add_alias',
    'syllabus_remap_topic', 'syllabus_merge_nodes',
    'question_topic_plain_text', 'question_has_topic_content', 'question_topic_assign',
    'syllabus_nodes_shape', 'parsed_questions_topic_guard',
    'parsed_questions_topic_requeue', 'exams_topic_requeue',
    'topic_tagger_secret_ok', 'topic_tagger_backoff', 'topic_tagger_day_start',
    'topic_tagger_reconcile', 'topic_tagger_begin_run', 'topic_tagger_claim',
    'topic_tagger_tree', 'topic_tagger_apply', 'topic_tagger_release',
    'topic_tagger_rest_key', 'topic_tagger_clear_key', 'topic_tagger_finish_run'
  ];
  v_authed  text[] := ARRAY[
    'get_question_topic_context', 'set_question_topic', 'question_topic_for_section',
    'admin_topic_tagger_gate', 'admin_set_question_topics_access', 'admin_get_all_users',
    'admin_syllabus_roots', 'admin_syllabus_tree', 'admin_syllabus_pending',
    'admin_syllabus_add', 'admin_syllabus_rename', 'admin_syllabus_approve',
    'admin_syllabus_merge', 'admin_syllabus_move', 'admin_syllabus_delete',
    'admin_syllabus_reject', 'admin_syllabus_seed',
    'admin_topic_tagger_health', 'admin_topic_needs_attention',
    'admin_set_question_topic', 'admin_topic_retry', 'admin_topic_tagger_set_enabled'
  ];
BEGIN
  FOR r IN
    SELECT p.proname,
           pg_get_function_identity_arguments(p.oid) AS args,
           p.proname = ANY(v_authed) AS authed
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(v_service || v_authed)
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',
                   r.proname, r.args);
    IF r.authed THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role',
                     r.proname, r.args);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role',
                     r.proname, r.args);
    END IF;
  END LOOP;
END $lock$;


-- PostgREST caches the column list and the RPC list; without this the two new
-- parsed_questions columns answer PGRST204 on write (which is what "Duplicate
-- exam" sends) and the new functions 404 until the cache refreshes on its own.
NOTIFY pgrst, 'reload schema';


-- ============================================================
-- 14. Prove the paste worked — by RUNNING it
--
-- Existence is not enough: plpgsql does not look inside a statement until
-- control reaches it, and this project has shipped function bodies that
-- existed, were locked down correctly, and raised on every call.
--
-- So after the cheap checks (keys, triggers, privileges in both directions)
-- everything else happens inside one block that is ALWAYS rolled back:
--
--   (a) every worker function is called with arguments that match nothing;
--   (b) a throwaway exam with a bilingual question pair and an empty question
--       is pushed through the real path — claim, the tree, apply creating new
--       entries, the edit and category-change triggers (a change clears the
--       old exam's topic in the same statement, or carries a same-named one
--       across), a rejected and a failed answer, the claim's remap, a browser's
--       insert carrying topics through the guard, the guard's helper refusing
--       a stranger, the creator functions and every admin function.
--
-- The block ends by raising a private error that its own handler swallows, so
-- nothing it did survives: no rows, no state change, not even the JWT claims it
-- borrows to walk through the admin gate. Any OTHER error is a real one and
-- fails the paste right here with its own message.
--
-- (b) needs one existing account to own the throwaway exam and has to be able
-- to insert into exams, sections and parsed_questions. Where it cannot, it says
-- so in the closing notice and the paste still succeeds on (a). The browser's
-- insert takes the authenticated role for a moment (SET LOCAL ROLE, undone with
-- everything else); where the editor may not, that one step is skipped.
-- ============================================================
DO $check$
DECLARE
  probe      constant uuid := '00000000-0000-0000-0000-000000000000';
  r          record;
  v_bad      text[] := ARRAY[]::text[];
  v_found    int := 0;
  v_secret   text;
  v_skip     text;
  v_deep     boolean := false;
  v_user     uuid;
  v_exam     uuid;
  v_sec_en   uuid;
  v_sec_hi   uuid;
  v_group    text := gen_random_uuid()::text;
  v_q_en     uuid;
  v_q_hi     uuid;
  v_q_empty  uuid;
  v_cat      text := 'Zz Topic Self Check ' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  v_cat2     text;
  v_j        jsonb;
  v_unit     jsonb;
  v_root     uuid;
  v_root2    uuid;
  v_topic    uuid;
  v_topic2   uuid;
  v_subject  uuid;
  v_chapter  uuid;
  v_node     uuid;
  v_enabled  boolean;
  v_as_browser boolean;
  v_service  text[] := ARRAY[
    'syllabus_norm_key', 'syllabus_clean_name', 'syllabus_exam_root_name',
    'syllabus_live_child', 'syllabus_find_child', 'syllabus_resolve_child',
    'syllabus_node_path', 'syllabus_subtree_ids', 'syllabus_add_alias',
    'syllabus_remap_topic', 'syllabus_merge_nodes',
    'question_topic_plain_text', 'question_has_topic_content', 'question_topic_assign',
    'syllabus_nodes_shape', 'parsed_questions_topic_guard',
    'parsed_questions_topic_requeue', 'exams_topic_requeue',
    'topic_tagger_secret_ok', 'topic_tagger_backoff', 'topic_tagger_day_start',
    'topic_tagger_reconcile', 'topic_tagger_begin_run', 'topic_tagger_claim',
    'topic_tagger_tree', 'topic_tagger_apply', 'topic_tagger_release',
    'topic_tagger_rest_key', 'topic_tagger_clear_key', 'topic_tagger_finish_run'
  ];
  v_authed   text[] := ARRAY[
    'get_question_topic_context', 'set_question_topic', 'question_topic_for_section',
    'admin_topic_tagger_gate', 'admin_set_question_topics_access', 'admin_get_all_users',
    'admin_syllabus_roots', 'admin_syllabus_tree', 'admin_syllabus_pending',
    'admin_syllabus_add', 'admin_syllabus_rename', 'admin_syllabus_approve',
    'admin_syllabus_merge', 'admin_syllabus_move', 'admin_syllabus_delete',
    'admin_syllabus_reject', 'admin_syllabus_seed',
    'admin_topic_tagger_health', 'admin_topic_needs_attention',
    'admin_set_question_topic', 'admin_topic_retry', 'admin_topic_tagger_set_enabled'
  ];
BEGIN
  v_cat2 := v_cat || ' Moved';

  -- ── 1. The canonical key ────────────────────────────────────────────────
  FOR r IN
    SELECT * FROM (VALUES
      ('Laws of Motion',            'Law of motion',           true),
      ('Time, Speed and Distance',  'Speed, Time & Distance',  true),
      ('Newton''s Laws',            'Newtons Law',             true),
      ('A.C. Circuits',             'AC Circuit',              true),
      ('p-Block Elements',          'P Block Element',         true),
      ('Maths',                     'Mathematics',             true),
      ('Matrices and Determinants', 'Determinant & Matrix',    true),
      ('The Solid State',           'Solid State',             true),
      ('Statistics',                'Stats',                   true),
      ('Gases',                     'Gas',                     true),
      ('Vitamin A',                 'Vitamin',                 false),
      ('Physics',                   'Physical',                false),
      ('Kinematics',                'Kinetics',                false),
      ('Bases',                     'Basis',                   false),
      ('Work',                      'Power',                   false)
    ) AS pairs(a, b, same)
  LOOP
    IF (public.syllabus_norm_key(r.a) = public.syllabus_norm_key(r.b)) IS DISTINCT FROM r.same THEN
      v_bad := array_append(v_bad, format('"%s" and "%s" should %s the same entry',
                                          r.a, r.b, CASE WHEN r.same THEN 'be' ELSE 'not be' END));
    END IF;
  END LOOP;

  FOR r IN
    SELECT * FROM (VALUES
      ('Laws of Motion',           'law motion'),
      ('Time, Speed and Distance', 'distanc speed tim'),
      ('p-Block Elements',         'block element p'),
      ('Vitamin A',                'a vitamin'),
      ('The',                      ''),
      (chr(2327) || chr(2340) || chr(2367), ''),
      (chr(304) || 'stanbul ' || chr(8490) || 'elvin', 'i kelvin stanbul')
    ) AS keys(name, expected)
  LOOP
    IF public.syllabus_norm_key(r.name) IS DISTINCT FROM r.expected THEN
      v_bad := array_append(v_bad, format('syllabus_norm_key(%L) = %L, expected %L',
                                          r.name, public.syllabus_norm_key(r.name), r.expected));
    END IF;
  END LOOP;
  IF public.syllabus_norm_key(NULL) <> '' THEN
    v_bad := array_append(v_bad, 'syllabus_norm_key(NULL) must be the empty key'::text);
  END IF;

  IF cardinality(v_bad) > 0 THEN
    RAISE EXCEPTION 'the canonical key is wrong: %', array_to_string(v_bad, '; ');
  END IF;

  -- ── 2. What must exist ──────────────────────────────────────────────────
  FOR r IN
    SELECT * FROM (VALUES
      ('syllabus_nodes',   'syllabus_nodes_shape'),
      ('parsed_questions', 'parsed_questions_topic_guard_ins'),
      ('parsed_questions', 'parsed_questions_topic_guard_upd'),
      ('parsed_questions', 'parsed_questions_topic_requeue'),
      ('exams',            'exams_topic_requeue')
    ) AS wanted(tbl, trg)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger tg
      JOIN pg_class c ON c.oid = tg.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = r.tbl
        AND tg.tgname = r.trg AND NOT tg.tgisinternal
    ) THEN
      RAISE EXCEPTION 'trigger % on % missing after migration', r.trg, r.tbl;
    END IF;
  END LOOP;

  FOR r IN
    SELECT * FROM (VALUES
      ('parsed_questions', 'topic_id'),
      ('parsed_questions', 'topic_source'),
      ('profiles',         'can_view_question_topics')
    ) AS wanted(tbl, col)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = r.tbl AND column_name = r.col
    ) THEN
      RAISE EXCEPTION '%.% missing after migration', r.tbl, r.col;
    END IF;
  END LOOP;

  FOR r IN
    SELECT c.relname, c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('syllabus_nodes', 'syllabus_aliases', 'question_topic_queue',
                        'topic_tagger_state', 'topic_tagger_key_rest', 'topic_tagger_runs')
  LOOP
    v_found := v_found + 1;
    IF NOT r.relrowsecurity THEN
      RAISE EXCEPTION 'row level security is off on %', r.relname;
    END IF;
    IF r.relname <> 'syllabus_nodes' AND (
         has_table_privilege('anon', format('public.%I', r.relname), 'SELECT')
         OR has_table_privilege('authenticated', format('public.%I', r.relname), 'SELECT')) THEN
      RAISE EXCEPTION '% is readable from a browser', r.relname;
    END IF;
    IF has_table_privilege('authenticated', format('public.%I', r.relname), 'INSERT')
       OR has_table_privilege('authenticated', format('public.%I', r.relname), 'UPDATE')
       OR has_table_privilege('authenticated', format('public.%I', r.relname), 'DELETE')
       OR has_table_privilege('anon', format('public.%I', r.relname), 'INSERT') THEN
      RAISE EXCEPTION '% is writable from a browser', r.relname;
    END IF;
  END LOOP;
  IF v_found <> 6 THEN
    RAISE EXCEPTION 'only % of the 6 question-topic tables exist after migration', v_found;
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.syllabus_nodes', 'SELECT') THEN
    RAISE EXCEPTION 'signed-in users cannot read the syllabus — the topic chip would have no names';
  END IF;

  SELECT s.secret INTO v_secret FROM public.topic_tagger_state s WHERE s.id;
  IF v_secret IS NULL OR length(v_secret) <> 64 THEN
    RAISE EXCEPTION 'the worker''s state row is missing or its secret is not 64 characters';
  END IF;

  -- ── 3. Privileges, both directions ──────────────────────────────────────
  v_found := 0;
  FOR r IN
    SELECT p.oid AS fnoid, p.proname, p.proname = ANY(v_authed) AS authed
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(v_service || v_authed)
  LOOP
    v_found := v_found + 1;
    IF has_function_privilege('anon', r.fnoid, 'EXECUTE') THEN
      v_bad := array_append(v_bad, format('anon can execute %s', r.proname));
    END IF;
    IF r.authed THEN
      IF NOT has_function_privilege('authenticated', r.fnoid, 'EXECUTE') THEN
        v_bad := array_append(v_bad, format('signed-in users cannot execute %s', r.proname));
      END IF;
    ELSE
      IF has_function_privilege('authenticated', r.fnoid, 'EXECUTE') THEN
        v_bad := array_append(v_bad, format('signed-in users can execute %s', r.proname));
      END IF;
      IF NOT has_function_privilege('service_role', r.fnoid, 'EXECUTE') THEN
        v_bad := array_append(v_bad, format('the service role cannot execute %s', r.proname));
      END IF;
    END IF;
  END LOOP;
  IF cardinality(v_bad) > 0 THEN
    RAISE EXCEPTION 'function privileges are wrong: %', array_to_string(v_bad, '; ');
  END IF;
  IF v_found <> cardinality(v_service) + cardinality(v_authed) THEN
    RAISE EXCEPTION 'expected % question-topic functions, found % — one is missing or overloaded',
      cardinality(v_service) + cardinality(v_authed), v_found;
  END IF;

  -- ── 4. Run it, then undo all of it ──────────────────────────────────────
  BEGIN
    -- (a) Every worker function, with arguments that match nothing.
    IF public.topic_tagger_secret_ok('not-the-secret-not-the-secret-not-the-secret')
       OR public.topic_tagger_secret_ok(NULL) THEN
      RAISE EXCEPTION 'topic_tagger_secret_ok accepts a wrong secret';
    END IF;
    IF NOT public.topic_tagger_secret_ok(v_secret) THEN
      RAISE EXCEPTION 'topic_tagger_secret_ok rejects the stored secret';
    END IF;
    IF public.topic_tagger_backoff(1) <> interval '5 minutes'
       OR public.topic_tagger_backoff(2) <> interval '30 minutes'
       OR public.topic_tagger_backoff(3) <> interval '2 hours'
       OR public.topic_tagger_backoff(4) <> interval '6 hours'
       OR public.topic_tagger_backoff(5) <> interval '24 hours'
       OR public.topic_tagger_backoff(40) <> interval '24 hours' THEN
      RAISE EXCEPTION 'topic_tagger_backoff does not follow 5 min, 30 min, 2 h, 6 h, 24 h';
    END IF;

    PERFORM public.topic_tagger_reconcile(0);
    v_j := public.topic_tagger_claim(probe, 0, 300);
    IF jsonb_typeof(v_j -> 'units') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'topic_tagger_claim did not return a units array: %', v_j;
    END IF;
    v_j := public.topic_tagger_tree(probe);
    IF jsonb_typeof(v_j -> 'subjects') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'topic_tagger_tree did not return a subjects array: %', v_j;
    END IF;
    v_j := public.topic_tagger_apply(probe, jsonb_build_array(
             jsonb_build_object('unit', 'none', 'question_ids', jsonb_build_array(probe),
                                'root_id', probe, 'topic_id', probe),
             jsonb_build_object('unit', 'none-2', 'question_ids', jsonb_build_array(probe),
                                'error', 'self-check', 'kind', 'infra')));
    IF (v_j ->> 'tagged')::int <> 0 OR jsonb_array_length(v_j -> 'results') <> 2 THEN
      RAISE EXCEPTION 'topic_tagger_apply mishandled results that match nothing: %', v_j;
    END IF;
    PERFORM public.topic_tagger_release(ARRAY[probe]);
    PERFORM public.topic_tagger_rest_key('fallback3', 1, 'self-check');
    PERFORM public.topic_tagger_clear_key('fallback3');
    v_j := public.topic_tagger_begin_run('self-check', 10);
    PERFORM public.topic_tagger_finish_run(
              coalesce((v_j ->> 'run_id')::uuid, probe),
              jsonb_build_object('claimed', 0, 'note', 'self-check'),
              jsonb_build_object('pause_reason', NULL));
    IF EXISTS (SELECT 1 FROM public.topic_tagger_state s WHERE s.id AND s.running_until IS NOT NULL) THEN
      RAISE EXCEPTION 'topic_tagger_finish_run did not release the run lease';
    END IF;

    -- (b) The real path, on a throwaway exam.
    BEGIN
      SELECT au.id INTO v_user FROM auth.users au ORDER BY au.created_at LIMIT 1;
      IF v_user IS NULL THEN
        RAISE EXCEPTION 'no account exists yet to own a throwaway exam';
      END IF;

      INSERT INTO public.exams (user_id, name, exam_category)
      VALUES (v_user, 'Topic self-check (rolled back)', v_cat)
      RETURNING id INTO v_exam;
      INSERT INTO public.sections (exam_id, name, time_minutes, language)
      VALUES (v_exam, 'Self Check Subject', 1, 'en')
      RETURNING id INTO v_sec_en;
      INSERT INTO public.sections (exam_id, name, time_minutes, language)
      VALUES (v_exam, 'Self Check Subject', 1, 'hi')
      RETURNING id INTO v_sec_hi;
      -- The Hindi twin is written first on purpose: the representative must be
      -- chosen by language, not by age.
      INSERT INTO public.parsed_questions (section_id, q_no, text, answer_type, question_group_id)
      VALUES (v_sec_hi, 1, '<p>Hindi twin of the self-check question</p>', 'single', v_group)
      RETURNING id INTO v_q_hi;
      INSERT INTO public.parsed_questions (section_id, q_no, text, answer_type, question_group_id)
      VALUES (v_sec_en, 1, '<p>A block rests on a rough incline. Which force stops it sliding?</p>',
              'single', v_group)
      RETURNING id INTO v_q_en;
      INSERT INTO public.parsed_questions (section_id, q_no, text, answer_type)
      VALUES (v_sec_en, 2, '<p>&nbsp;</p>', 'single')
      RETURNING id INTO v_q_empty;
    EXCEPTION WHEN OTHERS THEN
      v_skip := SQLERRM;
    END;

    IF v_skip IS NULL THEN
      -- Walk through the admin gate and the owner checks as the account that
      -- owns the throwaway exam. Local to this block: undone with it.
      PERFORM set_config('request.jwt.claims',
                jsonb_build_object('sub', v_user, 'email', 'admin@mocksetu.in',
                                   'role', 'authenticated')::text, true);

      -- The pair jumps the queue (priority -1) so that a claim of ONE takes
      -- exactly it and leaves the real queue alone.
      PERFORM public.topic_tagger_reconcile(1);
      INSERT INTO public.question_topic_queue (question_id, reason, priority)
      VALUES (v_q_en, 'new', -1), (v_q_hi, 'new', -1)
      ON CONFLICT (question_id) DO UPDATE SET priority = -1, next_attempt_at = now();

      v_j := public.topic_tagger_claim(probe, 1, 300);
      v_unit := v_j -> 'units' -> 0;
      IF v_unit IS NULL
         OR v_unit ->> 'unit' IS DISTINCT FROM v_q_en::text
         OR jsonb_array_length(v_unit -> 'question_ids') <> 2
         OR v_unit ->> 'reason' IS DISTINCT FROM 'new' THEN
        RAISE EXCEPTION 'topic_tagger_claim did not return the bilingual pair as one unit led by its primary-language row: %', v_j;
      END IF;
      v_root := (v_unit ->> 'root_id')::uuid;

      v_j := public.topic_tagger_claim(probe, 1, 300);
      IF v_j -> 'units' @> jsonb_build_array(jsonb_build_object('unit', v_q_en::text))
         OR v_j -> 'units' @> jsonb_build_array(jsonb_build_object('unit', v_q_hi::text)) THEN
        RAISE EXCEPTION 'a leased unit was claimed a second time';
      END IF;

      v_j := public.topic_tagger_tree(v_root);
      IF v_j -> 'root' ->> 'id' IS DISTINCT FROM v_root::text THEN
        RAISE EXCEPTION 'topic_tagger_tree did not return the exam root: %', v_j;
      END IF;

      v_j := public.topic_tagger_apply(probe, jsonb_build_array(jsonb_build_object(
               'unit', v_unit ->> 'unit',
               'question_ids', v_unit -> 'question_ids',
               'root_id', v_root,
               'subject_name', 'Self Check Subject',
               'chapter_name', '"Self Check Chapter."',
               'topic_name', 'Self Check Topic')));
      IF (v_j ->> 'tagged')::int <> 1 OR (v_j ->> 'rows')::int <> 2
         OR (v_j ->> 'created_nodes')::int <> 3 THEN
        RAISE EXCEPTION 'topic_tagger_apply did not tag the pair through the create path: %', v_j;
      END IF;
      v_topic := (v_j -> 'results' -> 0 ->> 'topic_id')::uuid;
      IF public.syllabus_node_path(v_topic) IS DISTINCT FROM
           v_cat || ' > Self Check Subject > Self Check Chapter > Self Check Topic' THEN
        RAISE EXCEPTION 'the created entries are not where they should be: %', public.syllabus_node_path(v_topic);
      END IF;
      IF EXISTS (SELECT 1 FROM public.question_topic_queue k WHERE k.question_id IN (v_q_en, v_q_hi))
         OR EXISTS (SELECT 1 FROM public.parsed_questions q
                    WHERE q.id IN (v_q_en, v_q_hi)
                      AND (q.topic_id IS DISTINCT FROM v_topic OR q.topic_source IS DISTINCT FROM 'ai')) THEN
        RAISE EXCEPTION 'a tagged unit was left in the queue, or a twin was not tagged';
      END IF;

      -- The creator's side. granted follows the grant column; with it, a manual
      -- tag and "back to automatic" both work.
      UPDATE public.profiles SET can_view_question_topics = true WHERE id = v_user;
      v_j := public.get_question_topic_context(v_exam);
      IF (v_j ->> 'granted')::boolean IS DISTINCT FROM
           EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_user) THEN
        RAISE EXCEPTION 'get_question_topic_context does not follow the grant: %', v_j;
      END IF;
      IF (v_j ->> 'granted')::boolean THEN
        IF jsonb_array_length(v_j -> 'nodes') <> 3 OR v_j -> 'root' ->> 'id' IS DISTINCT FROM v_root::text THEN
          RAISE EXCEPTION 'get_question_topic_context did not return the exam''s syllabus: %', v_j;
        END IF;
        v_j := public.set_question_topic(v_q_hi, v_topic);
        IF jsonb_array_length(v_j -> 'question_ids') <> 2 OR v_j ->> 'topic_source' IS DISTINCT FROM 'manual' THEN
          RAISE EXCEPTION 'set_question_topic did not tag the question and its twin by hand: %', v_j;
        END IF;
      END IF;
      v_j := public.admin_set_question_topic(v_q_en, v_topic);
      v_j := public.admin_set_question_topic(v_q_en, NULL);
      IF (SELECT count(*) FROM public.question_topic_queue k
          WHERE k.question_id IN (v_q_en, v_q_hi) AND k.reason = 'retag') <> 2 THEN
        RAISE EXCEPTION '"back to automatic" did not queue the question and its twin';
      END IF;

      -- The two requeue triggers.
      UPDATE public.parsed_questions SET topic_id = v_topic, topic_source = 'ai'
       WHERE id IN (v_q_en, v_q_hi);
      DELETE FROM public.question_topic_queue WHERE question_id IN (v_q_en, v_q_hi);
      UPDATE public.parsed_questions SET q_no = q_no WHERE id = v_q_en;
      IF EXISTS (SELECT 1 FROM public.question_topic_queue k WHERE k.question_id = v_q_en) THEN
        RAISE EXCEPTION 'a save that changed no content queued the question';
      END IF;
      UPDATE public.parsed_questions SET text = text || ' (edited)' WHERE id = v_q_en;
      IF NOT EXISTS (SELECT 1 FROM public.question_topic_queue k
                     WHERE k.question_id = v_q_en AND k.reason = 'edited') THEN
        RAISE EXCEPTION 'editing an AI-tagged question did not queue it for re-tagging';
      END IF;
      -- A category change, with nothing by that name under the new exam (it
      -- has no syllabus yet): the old exam's topic is gone in the same
      -- statement — no worker run in between — and the pair is queued.
      UPDATE public.exams SET exam_category = v_cat2 WHERE id = v_exam;
      IF EXISTS (SELECT 1 FROM public.parsed_questions q
                 WHERE q.id IN (v_q_en, v_q_hi)
                   AND (q.topic_id IS NOT NULL OR q.topic_source IS NOT NULL)) THEN
        RAISE EXCEPTION 'changing the exam''s category left the old exam''s topic on its questions';
      END IF;
      IF (SELECT count(*) FROM public.question_topic_queue k
          WHERE k.question_id IN (v_q_en, v_q_hi) AND k.reason = 'exam_changed') <> 2 THEN
        RAISE EXCEPTION 'changing the exam''s category did not queue its questions to be tagged again';
      END IF;

      -- So the claim hands the pair out untagged, under the new exam, never
      -- showing the old exam's path. Then a stale answer, and a failed one.
      UPDATE public.question_topic_queue SET priority = -1, next_attempt_at = now()
       WHERE question_id IN (v_q_en, v_q_hi);
      v_j := public.topic_tagger_claim(probe, 1, 300);
      v_unit := v_j -> 'units' -> 0;
      IF v_unit ->> 'reason' IS DISTINCT FROM 'exam_changed'
         OR v_unit ->> 'current_path' IS NOT NULL
         OR v_unit ->> 'current_topic_id' IS NOT NULL
         OR (v_unit ->> 'root_id')::uuid IS NOT DISTINCT FROM v_root THEN
        RAISE EXCEPTION 'a category change did not come back as an untagged exam_changed unit of the new exam: %', v_j;
      END IF;
      v_root2 := (v_unit ->> 'root_id')::uuid;

      v_j := public.topic_tagger_apply(probe, jsonb_build_array(jsonb_build_object(
               'unit', 'stale', 'question_ids', v_unit -> 'question_ids',
               'root_id', v_root, 'topic_id', v_topic)));
      IF v_j -> 'results' -> 0 ->> 'status' IS DISTINCT FROM 'rejected' THEN
        RAISE EXCEPTION 'an answer made for the exam''s old category was not rejected: %', v_j;
      END IF;
      -- The rejection handed the rows back (due now); lease them again.
      PERFORM public.topic_tagger_claim(probe, 1, 300);
      v_j := public.topic_tagger_apply(probe, jsonb_build_array(jsonb_build_object(
               'unit', 'failed', 'question_ids', v_unit -> 'question_ids',
               'error', 'self-check', 'kind', 'question')));
      IF (SELECT max(k.attempts) FROM public.question_topic_queue k
          WHERE k.question_id IN (v_q_en, v_q_hi)) IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'a question-level failure did not count an attempt: %', v_j;
      END IF;

      -- Give the new exam the same path by name (the starter-syllabus loader),
      -- and the next claim remaps without a unit.
      v_j := public.admin_syllabus_seed(v_cat2, jsonb_build_array(jsonb_build_object(
               'name', 'Self Check Subject',
               'chapters', jsonb_build_array(jsonb_build_object(
                 'name', 'Self Check Chapter',
                 'topics', jsonb_build_array('Self Check Topic', 'Self Check Topic Two'))))));
      IF (v_j ->> 'created')::int <> 4 OR (v_j ->> 'existing')::int <> 0 THEN
        RAISE EXCEPTION 'admin_syllabus_seed did not create the four entries it was given: %', v_j;
      END IF;
      v_j := public.admin_syllabus_seed(v_cat2, jsonb_build_array(jsonb_build_object(
               'name', 'self check subjects',
               'chapters', jsonb_build_array(jsonb_build_object(
                 'name', 'Self Check Chapter',
                 'topics', jsonb_build_array('Self Check Topic', 'Self Check Topic Two'))))));
      IF (v_j ->> 'created')::int <> 0 OR (v_j ->> 'existing')::int <> 4 THEN
        RAISE EXCEPTION 'loading the same starter syllabus twice created something: %', v_j;
      END IF;

      -- Now the new exam has the same path by name. Back to the old category,
      -- tagged there by hand, and over again: the save itself carries the
      -- topic across, keeps who chose it, and queues nothing.
      DELETE FROM public.question_topic_queue WHERE question_id IN (v_q_en, v_q_hi);
      UPDATE public.exams SET exam_category = v_cat WHERE id = v_exam;
      UPDATE public.parsed_questions SET topic_id = v_topic, topic_source = 'manual'
       WHERE id IN (v_q_en, v_q_hi);
      UPDATE public.exams SET exam_category = v_cat2 WHERE id = v_exam;
      SELECT q.topic_id INTO v_topic2 FROM public.parsed_questions q WHERE q.id = v_q_en;
      IF NOT EXISTS (SELECT 1 FROM public.syllabus_nodes n
                     WHERE n.id = v_topic2 AND n.root_id = v_root2 AND n.level = 4)
         OR EXISTS (SELECT 1 FROM public.parsed_questions q
                    WHERE q.id IN (v_q_en, v_q_hi)
                      AND (q.topic_id IS DISTINCT FROM v_topic2 OR q.topic_source IS DISTINCT FROM 'manual'))
         OR EXISTS (SELECT 1 FROM public.question_topic_queue k WHERE k.question_id IN (v_q_en, v_q_hi)) THEN
        RAISE EXCEPTION 'a category change did not carry the same-named topic across at once';
      END IF;

      -- A foreign topic the save could not reach (the row was busy) is
      -- remapped by the claim, without a unit.
      UPDATE public.parsed_questions SET topic_id = v_topic, topic_source = 'ai'
       WHERE id IN (v_q_en, v_q_hi);
      INSERT INTO public.question_topic_queue (question_id, reason, priority)
      VALUES (v_q_en, 'exam_changed', -1), (v_q_hi, 'exam_changed', -1);
      v_j := public.topic_tagger_claim(probe, 1, 300);
      IF (v_j ->> 'remapped')::int <> 2 OR jsonb_array_length(v_j -> 'units') <> 0
         OR EXISTS (SELECT 1 FROM public.parsed_questions q
                    WHERE q.id IN (v_q_en, v_q_hi) AND q.topic_id IS DISTINCT FROM v_topic2) THEN
        RAISE EXCEPTION 'exam_changed did not remap the pair by name: %', v_j;
      END IF;

      -- A browser's insert carrying a topic ("Duplicate exam") keeps only this
      -- exam's: its own topic stays, the old exam's same-named one is moved
      -- across, one with no counterpart here is cleared.
      SELECT n.parent_id INTO v_chapter FROM public.syllabus_nodes n WHERE n.id = v_topic;
      INSERT INTO public.syllabus_nodes (parent_id, name, origin, review_status)
      VALUES (v_chapter, 'Self Check Lone Topic', 'admin', 'approved')
      RETURNING id INTO v_node;
      v_as_browser := false;
      BEGIN
        EXECUTE 'SET LOCAL ROLE authenticated';
        v_as_browser := true;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
      IF v_as_browser THEN
        INSERT INTO public.parsed_questions (section_id, q_no, text, answer_type, topic_id, topic_source)
        VALUES (v_sec_en, 3, '<p>Self-check copy one</p>', 'single', v_topic2, 'ai'),
               (v_sec_en, 4, '<p>Self-check copy two</p>', 'single', v_topic, 'manual'),
               (v_sec_en, 5, '<p>Self-check copy three</p>', 'single', v_node, 'ai');
        EXECUTE 'RESET ROLE';
        IF (SELECT count(*) FROM public.parsed_questions q
            WHERE q.section_id = v_sec_en AND q.q_no IN (3, 4, 5)) <> 3
           OR EXISTS (SELECT 1 FROM public.parsed_questions q
                      WHERE q.section_id = v_sec_en AND q.q_no IN (3, 4, 5)
                        AND (q.topic_id, q.topic_source) IS DISTINCT FROM
                            (CASE WHEN q.q_no = 5 THEN NULL ELSE v_topic2 END,
                             CASE q.q_no WHEN 3 THEN 'ai' WHEN 4 THEN 'manual' END)) THEN
          RAISE EXCEPTION 'a browser''s insert kept a topic of another exam, or lost one of its own';
        END IF;
        DELETE FROM public.parsed_questions WHERE section_id = v_sec_en AND q_no IN (3, 4, 5);
      END IF;
      DELETE FROM public.syllabus_nodes WHERE id = v_node;
      -- The guard's helper never answers for somebody else's paper.
      PERFORM set_config('request.jwt.claims',
                jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
      IF public.question_topic_for_section(v_topic2, v_sec_en) IS NOT NULL THEN
        RAISE EXCEPTION 'question_topic_for_section answered for a paper the caller does not own';
      END IF;
      PERFORM set_config('request.jwt.claims',
                jsonb_build_object('sub', v_user, 'email', 'admin@mocksetu.in',
                                   'role', 'authenticated')::text, true);
      IF public.question_topic_for_section(v_topic, v_sec_en) IS DISTINCT FROM v_topic2 THEN
        RAISE EXCEPTION 'question_topic_for_section did not find the same-named topic for the paper''s owner';
      END IF;

      -- Nothing to classify.
      INSERT INTO public.question_topic_queue (question_id, reason, priority)
      VALUES (v_q_empty, 'new', -1)
      ON CONFLICT (question_id) DO UPDATE SET priority = -1, next_attempt_at = now();
      v_j := public.topic_tagger_claim(probe, 1, 300);
      IF (v_j ->> 'skipped_empty')::int <> 1 THEN
        RAISE EXCEPTION 'an empty question was not parked: %', v_j;
      END IF;

      -- The admin console's reads.
      IF NOT public.admin_topic_tagger_gate() THEN
        RAISE EXCEPTION 'admin_topic_tagger_gate refused an admin';
      END IF;
      v_j := public.admin_syllabus_roots();
      IF NOT v_j @> jsonb_build_array(jsonb_build_object('id', v_root2, 'topics', 2, 'questions', 2)) THEN
        RAISE EXCEPTION 'admin_syllabus_roots miscounts the throwaway exam: %', v_j;
      END IF;
      v_j := public.admin_syllabus_tree(v_root2);
      IF jsonb_array_length(v_j -> 'nodes') <> 5 THEN
        RAISE EXCEPTION 'admin_syllabus_tree did not return the root and its four entries: %', v_j;
      END IF;
      -- Both lists are capped and ordered across the WHOLE database, so on a
      -- busy one the throwaway rows may not make the cut. What is certain is
      -- that each has at least one row to build right now.
      v_j := public.admin_syllabus_pending(5);
      IF jsonb_typeof(v_j) IS DISTINCT FROM 'array' OR jsonb_array_length(v_j) < 1
         OR jsonb_typeof(v_j -> 0 -> 'path') IS DISTINCT FROM 'array'
         OR NOT (v_j -> 0 ? 'sample') OR NOT (v_j -> 0 ? 'questions') THEN
        RAISE EXCEPTION 'admin_syllabus_pending does not list what the AI created: %', v_j;
      END IF;
      v_j := public.admin_topic_needs_attention(5);
      IF jsonb_typeof(v_j) IS DISTINCT FROM 'array' OR jsonb_array_length(v_j) < 1
         OR NOT (v_j -> 0 ? 'snippet') OR NOT (v_j -> 0 ? 'root_id') THEN
        RAISE EXCEPTION 'admin_topic_needs_attention does not list the parked question: %', v_j;
      END IF;
      v_j := public.admin_topic_tagger_health();
      IF v_j -> 'state' ? 'secret' OR position(v_secret IN v_j::text) > 0 THEN
        RAISE EXCEPTION 'admin_topic_tagger_health leaks the worker''s secret';
      END IF;
      IF (v_j -> 'questions' ->> 'total') IS NULL OR (v_j -> 'queue' ->> 'empty')::int < 1 THEN
        RAISE EXCEPTION 'admin_topic_tagger_health did not count questions and the queue: %', v_j;
      END IF;
      PERFORM count(*) FROM public.admin_get_all_users();

      -- The tree manager: add, rename, move, merge, approve, delete, reject.
      SELECT n.id INTO v_subject FROM public.syllabus_nodes n WHERE n.parent_id = v_root2;
      SELECT n.id INTO v_chapter FROM public.syllabus_nodes n WHERE n.parent_id = v_subject;
      v_node := (public.admin_syllabus_add(v_subject, 'Self Check Chapter Two') ->> 'id')::uuid;
      BEGIN
        PERFORM public.admin_syllabus_add(v_subject, 'self check chapters two');
        RAISE EXCEPTION 'admin_syllabus_add accepted a second spelling of an existing entry';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE 'SYLLABUS_DUPLICATE:%' THEN
          RAISE;
        END IF;
      END;
      PERFORM public.admin_syllabus_rename(v_node, 'Self Check Chapter Second');
      IF public.syllabus_find_child(v_subject, 'Self Check Chapter Two') IS DISTINCT FROM v_node THEN
        RAISE EXCEPTION 'a renamed entry is no longer found under its old name';
      END IF;
      PERFORM public.admin_syllabus_move(
                (SELECT n.id FROM public.syllabus_nodes n
                 WHERE n.parent_id = v_chapter AND n.name = 'Self Check Topic Two'), v_node);
      v_j := public.admin_syllabus_merge(v_node, v_chapter);
      IF (v_j ->> 'moved_children')::int <> 1 OR EXISTS (SELECT 1 FROM public.syllabus_nodes n WHERE n.id = v_node) THEN
        RAISE EXCEPTION 'admin_syllabus_merge did not fold the chapter and move its topic: %', v_j;
      END IF;
      IF public.syllabus_find_child(v_subject, 'Self Check Chapter Second') IS DISTINCT FROM v_chapter THEN
        RAISE EXCEPTION 'a merged entry''s name does not lead to the survivor';
      END IF;
      PERFORM public.admin_syllabus_approve(
                ARRAY(SELECT n.id FROM public.syllabus_nodes n WHERE n.root_id = v_root));
      BEGIN
        PERFORM public.admin_syllabus_delete(v_chapter);
        RAISE EXCEPTION 'admin_syllabus_delete removed an entry that questions use';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE 'SYLLABUS_IN_USE:%' THEN
          RAISE;
        END IF;
      END;
      v_j := public.admin_syllabus_delete(v_root);
      IF (v_j ->> 'deleted')::int <> 4 THEN
        RAISE EXCEPTION 'admin_syllabus_delete did not remove the unused exam and its entries: %', v_j;
      END IF;
      v_j := public.admin_syllabus_reject(v_topic2);
      IF (v_j ->> 'requeued')::int <> 2 THEN
        RAISE EXCEPTION 'admin_syllabus_reject did not send the entry''s questions back to the worker: %', v_j;
      END IF;

      -- The switches.
      PERFORM public.admin_topic_retry(ARRAY[v_q_empty]);
      PERFORM public.admin_topic_retry();
      SELECT s.enabled INTO v_enabled FROM public.topic_tagger_state s WHERE s.id;
      IF public.admin_topic_tagger_set_enabled(NOT v_enabled) IS DISTINCT FROM (NOT v_enabled) THEN
        RAISE EXCEPTION 'admin_topic_tagger_set_enabled did not return the new setting';
      END IF;
      IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_user) THEN
        IF public.admin_set_question_topics_access(v_user, false) IS DISTINCT FROM false THEN
          RAISE EXCEPTION 'admin_set_question_topics_access did not return the new setting';
        END IF;
        IF (public.get_question_topic_context(v_exam) ->> 'granted')::boolean THEN
          RAISE EXCEPTION 'a creator without the grant was shown topics';
        END IF;
      END IF;

      -- And the gate itself: somebody else's e-mail must not pass, and neither
      -- must a token that carries no e-mail at all.
      PERFORM set_config('request.jwt.claims',
                jsonb_build_object('sub', v_user, 'email', 'someone@example.com',
                                   'role', 'authenticated')::text, true);
      BEGIN
        PERFORM public.admin_topic_tagger_gate();
        RAISE EXCEPTION 'the admin gate let a non-admin through';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE 'Access Denied:%' THEN
          RAISE;
        END IF;
      END;
      PERFORM set_config('request.jwt.claims',
                jsonb_build_object('role', 'service_role')::text, true);
      BEGIN
        PERFORM public.admin_topic_tagger_gate();
        RAISE EXCEPTION 'the admin gate let a token without an e-mail through';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE 'Access Denied:%' THEN
          RAISE;
        END IF;
      END;

      v_deep := true;
    END IF;

    RAISE EXCEPTION USING ERRCODE = 'QT001', MESSAGE = 'question-topics self-check: undoing the probe';
  EXCEPTION WHEN SQLSTATE 'QT001' THEN
    NULL;
  END;

  IF EXISTS (SELECT 1 FROM public.syllabus_nodes n WHERE n.name IN (v_cat, v_cat2))
     OR EXISTS (SELECT 1 FROM public.exams e WHERE e.exam_category IN (v_cat, v_cat2)) THEN
    RAISE EXCEPTION 'the self-check left rows behind';
  END IF;

  IF v_deep THEN
    RAISE NOTICE 'question topics installed: canonical key, triggers and privileges verified; worker, creator and admin paths run end to end on a throwaway exam and rolled back';
  ELSE
    RAISE NOTICE 'question topics installed: canonical key, triggers and privileges verified; worker functions called. The end-to-end probe was SKIPPED (%) — re-paste this file once an account exists to run it', v_skip;
  END IF;
END $check$;
