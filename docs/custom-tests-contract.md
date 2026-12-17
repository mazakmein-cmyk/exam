# Custom tests — data contract

What the database does for custom tests, and every rule behind it. Read with
`docs/custom-tests-plan.md` (decisions and constraints) and `docs/custom-tests-ux.md` (screens).

- **JSON shapes** live in `src/lib/customTests/types.ts`. That file is the contract for every key
  name. Where anything here or in the UX spec disagrees with it, the file wins.
- **One migration, and two follow-ups.** The feature is
  `supabase/migrations/20261204000000_custom_tests.sql`. A second file,
  `20261209000000_custom_tests_had_before.sql`, adds one read-only function (`ct_had_before`, 3.1)
  and changes nothing in the first; it is pasted after it, and the app works without it. A third,
  `20261210000000_custom_tests_ask.sql`, adds "Create custom test with AI" (section 6); it too is
  pasted after the first and the app works without it. What follows is about the first file
  unless it says otherwise.
  Requires `20260828000000_exam_analytics_summary.sql` (`grade_mock_answer`),
  `20260843000000_marks_scored_in_db.sql` (`mock_has_answer`),
  `20260918000000_app_settings_paper_year_max.sql` (`app_settings`),
  `20261129000000_question_topics.sql` (`syllabus_nodes`, `parsed_questions.topic_id`) and
  `20261202000000_exam_groups.sql` (`exam_groups`, `exam_group_key`).
- **It touches nothing that exists.** No trigger, policy, view, function, column or index is added
  to or changed on `exams`, `sections`, `parsed_questions`, `attempts`, `responses`,
  `syllabus_nodes`, `exam_categories`, `exam_groups`, `profiles`. It reads them. The one row it
  writes outside its own tables is its settings row in `app_settings`.

---

## 1. Tables

The browser may `SELECT` its own rows and write nothing. RLS on; one `SELECT` policy per table
(`user_id = auth.uid()`); `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` revoked from `anon` and
`authenticated`; `anon` has no access at all. Every write goes through a function in section 3.
**No answer key is ever stored in these tables.**

```
custom_tests
  id            uuid pk default gen_random_uuid()
  user_id       uuid not null → auth.users on delete cascade
  name          text not null            -- 1..80 chars after trimming
  name_auto     boolean not null default true
  group_name    text                     -- label, frozen at creation
  categories    text[] not null          -- display names, frozen
  category_keys text[] not null
  language      text not null
  recipe        jsonb not null           -- CtRecipe: what was asked for (never the pins)
  mode          text not null            -- 'exam' | 'practice'
  timing        text not null            -- 'none' | 'total' | 'sections'
  total_seconds int                      -- timing = 'total'
  sections      jsonb not null           -- [{name, seconds|null, question_ids:[uuid…]}]  frozen draw
  question_count int not null
  share_code    text unique              -- null = not shared
  shared_from   uuid → custom_tests on delete set null
  shared_by     text                     -- the sharer's first name, frozen
  from_attempt  uuid                     -- the attempt a "practise my mistakes" test came from (no FK)
  client_token  uuid                     -- unique (user_id, client_token)
  created_at, updated_at timestamptz not null default now()

custom_test_attempts
  id            uuid pk default gen_random_uuid()
  test_id       uuid not null → custom_tests on delete cascade
  user_id       uuid not null → auth.users on delete cascade
  attempt_no    int not null             -- 1, 2, 3 … per test
  mode, timing, total_seconds            -- snapshot of the test when this sitting began
  section_seconds int[]                  -- timing = 'sections'
  seed          int not null             -- 0 on the first sitting, random after: the question order
  started_at    timestamptz not null default now()
  deadline_at   timestamptz              -- timing = 'total'
  section_index int not null default 0
  section_started_at timestamptz not null default now()
  submitted_at  timestamptz
  filed_by      text                     -- 'student' | 'clock'
  answers       jsonb not null default '{}'   -- {question_id: CtAnswer}
  correct, wrong, skipped, total, unavailable, time_spent_seconds  int   -- frozen at submit
  breakdown     jsonb                    -- {sections:[…], topics:[…]} with names frozen as text
  unique index: one open attempt per (test_id, user_id) where submitted_at is null

custom_test_quota
  user_id uuid, day date, created int, primary key (user_id, day)
```

Indexes: `custom_tests (user_id, updated_at desc)`; `custom_test_attempts (test_id, started_at
desc)`; `custom_test_attempts (user_id) where submitted_at is null`.

An `answers` entry (`CtAnswer`): `a` the selected answer in exactly the shape the mock simulator
stores (an option-index string, an array of them for multiple choice, a string for numeric or
text); `t` seconds spent; `m` marked for review; `v` visited; `k` the verdict, written only by the
server (`true`, `false`, `null` = skipped); `x` checked and locked (practice mode). A browser can
send `a`, `t`, `m`, `v` and nothing else: `k`, `x` and anything unknown are dropped from a patch.

**Settings**: `app_settings` key `custom_tests`, value
`{"enabled":true,"sharing":true,"max_questions":100,"max_minutes":300,"max_tests_per_day":20,"max_saved":100}`.
The migration inserts it once (`ON CONFLICT DO NOTHING`). A missing key in the value means the
default. **The row existing is how the client knows the feature is installed**: no row, no entry
point anywhere.

## 2. The bank

### 2.1 Which questions are in it

A `parsed_questions` row is in the bank for language L when all of these hold:

1. its paper is published (`exams.is_published`);
2. its section's `language` is L;
3. `is_excluded` is false;
4. it has content: non-blank `text`, or a non-blank `image_url`, or a non-empty `image_urls`;
5. it has a key: `mock_has_answer(correct_answer)`;
6. it has a gradable **family**: with two or more `options` it is `multi` when
   `lower(answer_type)` is `multi` or `multiple`, else `single`; with no options it is `numeric`
   when `answer_type = 'numeric'`, `text` when it is `text` or `short_answer`; anything else
   (essay, subjective, a keyless shape) is not in the bank;
7. it is not in the junk bucket (its topic is `Not a Real Question` under chapter `Unclassified`,
   compared on `norm_key`; see `supabase/functions/topic-tagger/classify.ts` for the reserved
   names).

Availability is always judged **now**. A question whose paper is unpublished or deleted has left
the bank, for building, taking, grading and review alike.

### 2.2 Category, group, topic path

- **Category key** of a paper: `exam_group_key(exam_category)`; a blank key is `others`. Its
  display name is the `exam_categories.name` with the same key, else the commonest spelling among
  the papers. Its group is that category's group, else the system group Others.
- **Topic path** of a bank question: its `topic_id` node (level 4), that node's chapter and
  subject. A node counts only if it is `approved`. Walking down from the subject, the path stops
  at the first node that is not approved: no approved subject → the question is **untagged**
  (so is `topic_id IS NULL`); approved subject, pending chapter → it sits under the subject only;
  approved chapter, pending topic → under the chapter only.
- **Selecting nodes**: `scope.nodes` holds approved node ids of level 2, 3 or 4. A question
  matches when any node of its path is in the list. Empty or null = no narrowing, the only case
  that includes untagged questions.

### 2.3 Scope (`CtScope`)

`categories` (keys, 1..12, all in one exam group — refused otherwise), `language`, `nodes`,
`paper_types`, `years` (a year list excludes papers with no year), `papers` (exam ids),
`answer_types` (families), `history`.

**History** compares against the caller's own past answers: `responses` of their submitted
`attempts` where `mock_has_answer(selected_answer)` (verdict `is_correct`), and their custom
attempts' `answers` that carry a verdict `k` of true or false. `unseen` = no past answer at all.
`wrong` = the latest verdict is false.

## 3. Functions the browser calls

All return `jsonb`. All are `SECURITY DEFINER`, `SET search_path = public`, with no overloads, and
argument names exactly as written (PostgREST matches by name). Signed-in **students**
(`auth.jwt() -> 'user_metadata' ->> 'user_type' = 'student'`) only, except where marked.

An expected refusal is a value, never an exception: `{"ok": false, "reason": "<CtRefusal>", …}`.
Every function first checks, in this order: signed in (else raise `28000`), a student
(`not_student`), the feature enabled (`not_enabled`). "Signed in" means a token whose
`auth.users` row still exists: a deleted account's still-live token gets `28000`, exactly as a
signed-out caller does (one primary-key lookup per call; the migration's closing self-check runs
the gate with a token that has no account, so a database where the file's owner cannot read
`auth.users` fails the paste rather than every student call later).

### 3.1 Reading the bank

**`custom_test_bank()`** — also `anon` (counts only). → `CtBank`.
Groups and categories that have at least one bank question, in the groups' admin order. Per
category and language: questions, papers, and `seconds_per_question` = the median over its papers
of (paper seconds ÷ that paper's bank questions), where paper seconds is
`exams.total_time_minutes × 60` when set, else the sum of its sections' `time_minutes × 60` in
that language; null when no paper has a time. `today` = `{created, left}` for a signed-in student
(day = `Asia/Kolkata`), null otherwise. `role` = `'guest' | 'student' | 'creator'`. An anon or
creator caller gets the same bank (they cannot build); `enabled:false` returns no groups.

**`custom_test_tree(p_scope jsonb)`** → `CtTree`.
`total` = bank questions for the scope's categories, language, all four facet filters and history,
**ignoring `nodes`**. `nodes` = every approved node (levels 2–4) with `n > 0`, where `n` is the
number of those questions whose path includes the node; a subject's `parent` is null.
`untagged` = `total` − Σ `n` of subjects. Each facet's values are counted with the *other* facet
filters and history applied, its own ignored, `nodes` ignored; `history` = `{unseen, wrong}` with
the facet filters applied and history ignored. `papers` is capped at 200, largest first.
The client never calls this on a tick: only when categories, language or filters change.

**`custom_test_questions(p_scope jsonb, p_page int, p_page_size int, p_ids uuid[])`** → `CtQuestionPage`.
With `p_ids` null: the scope's questions (nodes applied), ordered by paper name, section order,
question position, id — an order that never changes between calls. `p_page_size` 1..30 (default
20). No deeper than row 2,000: beyond it `capped` is true and `questions` is empty. `total` is the
full count.
With `p_ids` (≤ 100): exactly those questions that are in the bank for `scope.language`, in the
order given, whatever the rest of the scope says; ids that are not come back in `gone`.
Never `correct_answer`, never `answer_hint`.

**`ct_had_before(p_ids uuid[])`** → `CtHadBefore`. In the second file
(`20261209000000_custom_tests_had_before.sql`).
Of the ids given, `seen` = the ones the caller has had before and `wrong` = the ones whose latest
verdict is false: the judgement the scope's `history` filter makes (2.3), read from the same
helper (`custom_test__history`), so the two cannot disagree. An id that is not in her history —
never had, not in the bank, not a question at all — is in neither list. `p_ids` null or empty: both
lists empty. More than 1,000 ids: `bad_request`. The same three checks first as every function
here.
The browser calls it only while a history filter is on **and** the draft has questions always
included or left out, with exactly those ids, and again only when that list changes, a sitting is
submitted, or the answer is more than five minutes old (the tree's own cache time). While the tree
and this answer are both being read again the builder counts nothing from one new and one old
(`BuilderProvider`, `hadLoading`). The tree's counts already follow the filter; whether the filter also covers one of
*her* questions is what `of n available` on Your test (the last step) needs to equal what `custom_test_create` can
draw (UX 4.6).
It is not named `custom_test_…` on purpose: the first file's closing self-check refuses any
`custom_test…` function it does not list, and that file must stay safe to paste after this one.
Where the second file is not pasted, PostgREST answers `PGRST202`; the client reads that as
"cannot say", counts as it did before the function existed, and does not ask again for five
minutes.

### 3.2 Building

**`custom_test_create(p_test jsonb)`** → `CtCreateResult`. `p_test` is `CtCreateInput`.

1. Validate and clamp: name (trim, strip control characters, 1..80); 1..8 sections, names 1..40;
   Σ counts 1..`max_questions`; `total` seconds 60..`max_minutes × 60`; with `sections` timing
   every section has seconds ≥ 60 and their sum ≤ `max_minutes × 60`; `pinned` ≤ `max_questions`;
   `removed` ≤ 500; `prefer_not` ≤ 100. Anything else malformed → `bad_request`.
2. **Idempotent**: a test of this user with the same `client_token` already exists → return that
   test's result again (and, with `start`, its open attempt or a new one). No second row, no second
   quota use.
3. Limits: `daily_limit` when today's `custom_test_quota.created` ≥ `max_tests_per_day`;
   `saved_limit` (with up to 5 `candidates`) when the user already keeps `max_saved` tests.
   Candidates: never-taken tests oldest first, then `name_auto` tests by oldest activity; never a
   test with an open attempt or a live share code.
4. The pool = bank ∩ scope (nodes applied) − `removed`. Pins must be in the bank for the language
   and in the scope's categories; a pin outside the picked nodes or filters is still honoured.
   Pins that are not in the bank are ignored.
5. Draw, section by section in order. A section's slice is the pool narrowed to its `nodes`
   (null = the whole pool). Pins inside a section's slice go to that section; pins inside no
   section's slice go to section 1. Then fill to `count` from the slice, never repeating a
   question across the test, never two questions with the same content (whitespace-collapsed,
   lower-cased text; a text-less question only matches itself), taking `prefer_not` questions only
   when nothing else is left, and spreading evenly over topics (round-robin: one from each topic
   before a second from any). Order inside a section is random.
6. A section that could not be filled: with `allow_short` false → refuse `too_few` with
   `available` (the total that could be drawn) and `per_section`, **inserting nothing**. With it
   true → build with what there is and report `short`. Zero questions in total → `too_few` always.
7. Insert the test (`recipe` = scope, sections as asked, timing, mode, removed, quick, from_test;
   never the pins), add 1 to today's quota, delete this user's quota rows older than 7 days.
   With `name_auto`, a name this user already used today gets ` · 2`, ` · 3`, ….
8. With `start` true, start it (3.3) and return the payload as `attempt`.

**`custom_test_create_from_attempt(p_attempt_id uuid, p_which text, p_name text, p_mode text,
p_client_token uuid, p_start boolean)`** → `CtCreateResult`.
The caller's own submitted attempt. `p_which`: `wrong` (default), `wrong_or_skipped`, `all`.
The new test has one section holding those questions that are still in the bank, timing `none`,
mode as given, `from_attempt` set. Counts against the daily and saved limits like any creation.
No such questions → `too_few`. A `p_name` with nothing visible in it (none sent, or only
invisible characters) gives `Mistakes · <source test's name>`, never the source test's own name.

**`custom_test_list()`** → `CtList`. The caller's tests, most recent activity first, each with its
attempt count, `last` (latest submitted attempt), `active` (the open attempt, with how many are
answered) and `missing` (how many of its questions have left the bank — computed for the 30 most
recently active tests, null for the rest). Before answering it files this user's expired attempts
(3.4). It carries `server_now`: the hub's Continue card counts an open sitting down from its
deadline minus the server's time, never the phone's.

**`custom_test_get(p_test_id uuid)`** → `CtTestDetail | CtRefused`. One of the caller's tests with
its recipe, per-section availability, question ids, topic contents and every attempt, and
`server_now` for the test page's Resume countdown.

**`custom_test_update(p_test_id uuid, p_patch jsonb)`** → `{ok, test}`. `name` (sets
`name_auto = false`), `mode`, `timing` (`{kind, seconds}`; `sections` timing needs
`section_seconds` and a test of two or more sections). Never the questions. Attempts already
begun keep their own snapshot.

**`custom_test_delete(p_test_id uuid)`**, **`custom_test_delete_many(p_test_ids uuid[])`** (≤ 10)
→ `{ok, deleted}`. Own rows; attempts go with them.

### 3.3 Taking

**`custom_test_start(p_test_id uuid, p_attempt_id uuid)`** → `CtStartResult`.
With `p_attempt_id` null: resume this test's open attempt if its time has not run out; otherwise
file any expired one and begin a new attempt (`attempt_no` + 1, `seed` 0 for the first sitting and
random after). With `p_attempt_id`: return that attempt as it stands — `expired: true` if its
clock ran out (it has just been filed), refusal `submitted` if the student submitted it.
A test with none of its questions left → `too_few`.
The payload carries the clock (`server_now`, deadlines, `section_index`), each section's
questions **that are still in the bank** in this attempt's order (stored order when `seed = 0`,
else ordered by `md5(seed || id)` within the section), the saved `answers`, and `missing`.
No key in exam mode. In practice mode an answer already checked (`x`) carries `c`, its correct
answer.

**`custom_test_save(p_attempt_id uuid, p_patch jsonb)`** → `CtSaveResult`.
Merges `{question_id: {a, t, m, v}}` into `answers`. Dropped silently: ids not in the test, ids
outside the current section when timing is `sections`, entries already locked by a check, values
over 2,000 characters of JSON, more than 300 entries. (The runner's typed-answer field takes at
most 500 characters, so a real student never reaches the 2,000.) A typed (string) answer is
stored with every kind of space trimmed off its ends — plain, no-break, tab, line break, the
zero-width ones — because the mock graders' `btrim` removes plain spaces only. Refuses `time_up`
once the clock (plus 15 seconds' grace) has run out and `submitted` after submit. Returns the
clock.

**`custom_test_next_section(p_attempt_id uuid, p_patch jsonb, p_from_index integer DEFAULT NULL)`**
→ `CtSaveResult`. Sectional timing only. Saves the patch, locks the current section and starts
the next one's clock now. On the last section → `bad_request` (submit instead).
`p_from_index` is the section the screen is leaving (the runner always sends it). A call that
names a section the clock has already left — a repeat after a lost reply, even with an empty
patch — saves what it may of the patch and moves nothing. Without it, a repeat is recognised only
by its patch (every answer in it belongs to a section already behind).

**`custom_test_check(p_attempt_id uuid, p_question_id uuid, p_answer jsonb, p_seconds int)`**
→ `CtCheckResult`. Practice mode only (`not_practice` otherwise). Grades that one answer with
`grade_mock_answer` (a typed answer trimmed as in `custom_test_save`), stores `a`, `t`, `k` and
`x`, and returns `{correct, correct_answer, answer}`, where `answer` is the answer it graded.
Calling it again for a checked question returns the same verdict (safe to retry) and ignores the
new answer: `answer` is then the FIRST answer, the one that verdict belongs to, and the screen
shows that one. A blank answer → `bad_request`. A question that has left the bank → `gone`.

**`custom_test_submit(p_attempt_id uuid, p_patch jsonb)`** → `CtSubmitResult`.
Merges the last patch if the clock allows, then grades: every question of the test that is in the
bank now is `right`, `wrong` or `skipped` (no answer, or a blank one); a checked answer keeps its
verdict. Questions that have left the bank are counted in `unavailable` and nowhere else.
Stores the counts, `time_spent_seconds` (clocked tests: time on the clock, capped at the limit;
untimed: the smaller of Σ `t` and the wall clock), and the `breakdown` with section and topic
**names** frozen as text. Submitting an attempt that is already filed returns its result again.
With sectional timing it does not ask which section the clock is in: a submit from an earlier
section files the whole sitting, and the questions of the sections never opened are `skipped`.
The runner offers that as "Submit whole test" (UX 3.14; owner's ruling, 2026-12-09).

**`custom_test_result(p_attempt_id uuid)`** → `CtResult | CtRefused`.
The caller's own submitted attempt (an expired open one is filed first): the frozen numbers, the
breakdown, and every question in the order it was asked with the caller's answer, the stored
verdict, the correct answer, the topic and the source paper. A question that has left the bank
comes back as `available: false` with no content and no key. The attempt carries its own clock
snapshot (`total_seconds`, `section_seconds`), so "21:40 of 25:00" is the clock that sitting ran
against even if the test's clocks were changed since.

### 3.4 Clocks

The server's clock is the only clock. `sync(attempt)` runs first in every function of 3.3:

- timing `total`: now ≥ `deadline_at` + 15 s → file the attempt (`filed_by = 'clock'`).
- timing `sections`: while now ≥ `section_started_at + section_seconds[section_index]`: on the
  last section, file it; otherwise move to the next section, whose clock started the moment the
  previous one ended. A student who was away is thereby fast-forwarded to where the clock says.
- timing `none`: nothing.

Filing = the grading of `custom_test_submit` with no further patch. There is no scheduler: an
attempt whose time ran out is filed the next time its owner calls `custom_test_list`,
`custom_test_get`, `custom_test_start`, `custom_test_result` or any taking function (at most 20
per call). A sitting filed by the clock is dated when its time ran out, not when it was filed:
`submitted_at` = `deadline_at` for total timing, the last section's end for sectional timing.

### 3.5 Sharing

**`custom_test_share(p_test_id uuid, p_enable boolean)`** → `{ok, share_code}`. Refuses
`sharing_off` when the setting is off. The code is 10 characters from an alphabet without
look-alikes, derived from `gen_random_uuid()` (no pgcrypto). Disabling clears it; enabling again
makes a new one.

**`custom_test_shared(p_code text)`** — also `anon`. → `CtShared`. What the test is and who shared
it (`shared_by`: the first word of the owner's `profiles.full_name`, else `username`, else
"A friend"). `alive` is false for an unknown or cleared code or when sharing is off. `enabled` is
false when the whole feature is off (then `sharing` is false too), so the landing can tell
"custom tests are paused" from "sharing is paused". `mine` is the caller's existing copy, if any.
**Never a question id or text.** Stopping a share clears its code, so a stopped link and a
mistyped one look the same here: the landing's dead-link words never name the sharer.

**`custom_test_accept(p_code text)`** → `{ok, id}`. A student's own copy: same questions, recipe,
mode and timing; `shared_from`, `shared_by` set; `name_auto` false. The copy's recipe does not
carry the sharer's `from_test` or `from_attempt` (they name the sharer's own test and sitting);
`shared_from` is the copy's lineage. The owner gets their own test back; a second accept returns
the first copy. Not counted in the daily quota; counted against `max_saved` (`saved_limit` with
candidates).

### 3.6 Admin

`admin_custom_test_settings_set(p_settings jsonb)` → the merged settings. Admin gate as in
`20261202000000_exam_groups.sql`. Ranges: `max_questions` 5..300, `max_minutes` 5..600,
`max_tests_per_day` 1..200, `max_saved` 5..500.
`admin_custom_test_stats()` → `CtAdminStats`.

## 4. Grants

- `anon`: `custom_test_bank`, `custom_test_shared`. Nothing else.
- `authenticated`: every `custom_test_*` function above and the two `admin_*` ones (which gate
  themselves).
- Internal helpers (`custom_test__*`, two underscores): revoked from `PUBLIC`, `anon`,
  `authenticated`.
- The grants block is driven off `pg_proc` in the house style, names `PUBLIC`, `anon` and
  `authenticated` in every `REVOKE EXECUTE` (see `src/__tests__/revokes-name-the-roles.test.mjs`),
  and the file ends with `NOTIFY pgrst, 'reload schema'` and a self-check `DO` block that raises
  if a function, grant, policy or the settings row is missing.
- The file is safe to paste twice.
- `ct_had_before` (second file): `authenticated` only; revoked from `PUBLIC` and `anon` by name.
  That file checks itself the same way (the function exists once, `anon` cannot run it,
  `authenticated` can, a token with no account gets `28000`), is safe to paste twice, and the
  first file can be pasted again after it. It refuses to run before the first file.

## 5. What must never happen (the tests pin these)

1. `correct_answer` or `answer_hint` in any response before the attempt is submitted — except
   `custom_test_check` for the one question just answered in a practice-mode attempt.
2. A question of an unpublished or deleted paper, an excluded question, a keyless one or a junk
   one, in any list, test, attempt or review.
3. A student reading, starting, saving, grading or deleting another student's test or attempt.
4. A browser writing `custom_tests`, `custom_test_attempts` or `custom_test_quota` directly, or
   sending its own verdict.
5. An answer accepted after the clock (plus grace), or in a locked section, or changed after a
   check.
6. A custom attempt appearing in `attempts`, `responses` or anything that reads them.
7. A second test or a second quota use from a retried create.
8. A creator account, or a signed-out visitor, building or taking a test.

## 6. The third file: "Create custom test with AI"

`20261210000000_custom_tests_ask.sql` (code name `ask`). Everything about it — shapes, limits,
the tally keys, the edge function, the window — is in `docs/custom-tests-ask.md` (section 6 for
the SQL); `src/lib/customTests/ask/types.ts` holds its keys and wins where the two differ. In
short:

- **Adds** an `ask` part to the `custom_tests` settings row (`{mode, per_student, per_day}`,
  starting `mode: "off"`, added only when absent), and four tables of its own: `ct_ask_usage`,
  `ct_ask_tally`, `ct_ask_state`, `ct_ask_testers`. It changes nothing of the first two files and
  refuses to run before the first.
- **The browser calls two functions**, through `api.ts`:
  **`ct_ask_status()`** → `AskStatus`, and **`ct_ask_note(p_keys text[])`** → `AskNoteResult`.
- **The edge function `custom-test-ask` calls two more**, never the browser: `ct_ask_begin` (no
  arguments; with the caller's token, once per message the AI reads) and `ct_ask__finish`
  (arguments `p_day date, p_keys text[], p_model text, p_ms integer, p_tokens_in integer,
  p_tokens_out integer`; with the service role). `api.ts` has no wrapper for either.
- **Three admin functions**, each behind the admin gate: `admin_ct_ask_settings_set`,
  `admin_ct_ask_stats` and `admin_ct_ask_tester_set`. The browser calls them only from
  `src/lib/customTests/ask/admin.ts`.
- **Grants**: `ct_ask_status`, `ct_ask_begin`, `ct_ask_note` and the three admin functions to
  `authenticated`; `ct_ask__finish` to `service_role` only; every one revoked from `PUBLIC` and
  `anon` by name. Its tables are written only through its functions; a student may read her own
  `ct_ask_usage` rows.
- **Pasted** after the first file (either side of the second), then
  `20261206000000_security_hardening.sql` again, last. Safe to paste twice; it ends with a
  self-check that raises if a function, grant, table, policy or the settings part is missing.
- `src/__tests__/custom-tests-contract.test.mjs` holds the two browser wrappers to the SQL, keeps
  the edge function's two out of `api.ts`, and checks every `rpc` the edge function makes
  against this file's argument names.
