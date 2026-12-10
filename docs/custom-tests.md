# Custom tests

The third exam type. A mock exam is a creator's paper taken as it stands; a
live exam is a creator running a paper for a room. A **custom test** is built
by the student: they pick what to practise from the question bank — every
published paper — choose how many questions and how long, and sit a test
nobody else has seen. The result is right, wrong and skipped, with a
topic-wise breakdown. **No marks, no negative marking, no rank.**

**Nothing shows until the SQL is pasted**: no Custom tab in the library, no
page, no error. Every `/custom-tests` address quietly goes back to the library.

The feature has two parts that go live separately: the SQL (pasted by hand)
and the website (commit and push to `main`). The website is harmless without
the SQL, so it can ship first.

Three design documents sit behind this one: `docs/custom-tests-plan.md` (what
was decided and why), `docs/custom-tests-ux.md` (every screen, rule and word)
and `docs/custom-tests-contract.md` (what each database function does). Every
JSON shape is in `src/lib/customTests/types.ts`.

---

## What the student sees

Students only, signed in. A creator account gets "Custom tests are for student
accounts. Your creator account can't take tests." A signed-out visitor sees the
hub with the bank's numbers and "Log in to build a test".

| Address | What |
|---|---|
| `/custom-tests` | The hub: Build a test, ready-made tests (Quick 10, or one subject), My custom tests, Continue, Your mistakes |
| `/custom-tests/new?step=exam\|choose\|questions\|setup` | The builder, two steps: **Topics → Your test** (`exam` and `choose` are step 1, `setup` is step 2, and `questions` is the question list, a side trip from step 2) |
| `/custom-tests/:testId` | One saved test: start or resume, past results, share |
| `/custom-tests/:testId/attempt/:attemptId` | Taking it, in the mock simulator's look |
| `/custom-tests/result/:attemptId` | The result and the question-by-question review |
| `/custom-tests/s/:code` | Where a share link lands |

The library (`/marketplace`) gains a third tab, **Custom**, next to Mock Exams
and Live Exams, while the feature is on. Every address is `noindex` and
`/custom-tests` is disallowed in `public/robots.txt`.

- **Choose**: one exam group per test, one or more of its exam categories,
  then subjects, chapters or topics (or **Everything**), and filters: previous
  year or mock, year, paper, question type, and "not seen before" / "got wrong
  before".
- **Questions**: every match, 20 a page. The test is picked at random from
  them; the student can mark a question **Always include** or **Leave out**.
- **Set up** ("Your test is ready"): how many, the time (suggested from the real
  exam's pace, their own, or no timer), **Exam mode** (answers at the end) or
  **Practice mode** (the answer straight after each question), and optional
  sections.
- **Sections** (switch "Split into sections"): the app proposes one section per
  subject (per chapter inside one subject, per topic inside one chapter). Each
  card lists what it holds; every line — a subject, a chapter or a topic — has
  one button, **Move**, to another section or to a new one. With that and the
  card's ⋯ menu the student can put topics of different subjects in one section,
  group topics their own way, merge subjects, add a section ("Add a section",
  ticking what goes in it), remove one (its topics go to the section they
  choose), rename and reorder them (up to 8), and start again with the app's
  division. Everything picked is always in exactly one section; a section left
  with nothing goes, and one section left means no sections. Every change has
  Undo (shown right under the moved line, where focus goes) and keeps the
  test's size. Each section has its own question count and,
  with "Timer: One for each section", its own timer, sat in the student's order;
  the result's "By section" uses their names in that order. "New questions" on a
  saved test brings the same sections back. A chapter that holds questions with
  no approved topic yet moves whole (its topics cannot move alone).
- Tests are kept with every past result: **Same questions again** (the exact
  questions, in a new order — or the ones still there, once a paper is taken
  down), **New questions** (same topics and settings, questions the student has
  not had first — in this test or the tests it was built again from, up to four
  back; Set up says how many can be new when the topics are small),
  rename, delete.
- **Share**: a link gives a friend their own copy of the same test, its sections
  and their order included. The sharer never sees the friend's answers or
  result. Stopping the share kills the link; copies stay.

---

## Switching it on

Everything targets the project in `.env` — `VITE_SUPABASE_PROJECT_ID`,
**`dwqlxyvrlrwzjwmjiost`**. `supabase/config.toml` names a different project;
do not paste into the one it names.

One paste: `supabase/migrations/20261204000000_custom_tests.sql`, into that
project's SQL editor. It needs these five migrations first, in this order (its
opening block stops with "apply … first" naming the one that is missing):

| # | Migration | What custom tests take from it |
|---|---|---|
| 1 | `20260828000000_exam_analytics_summary.sql` | `grade_mock_answer`, which grades every answer |
| 2 | `20260843000000_marks_scored_in_db.sql` | `mock_has_answer`, the shared meaning of "answered" |
| 3 | `20260918000000_app_settings_paper_year_max.sql` | `app_settings`, where the switch and limits live |
| 4 | `20261129000000_question_topics.sql` | the syllabus (`syllabus_nodes`) and each question's topic |
| 5 | `20261202000000_exam_groups.sql` | exam groups, and the admin check the two admin functions use |

What it adds: three tables (`custom_tests`, `custom_test_attempts`,
`custom_test_quota`), the `custom_test_*` functions the website calls, two
admin functions, and one row in `app_settings` with the key `custom_tests`.
**That row existing is how the website knows the feature is installed.**

What it touches: nothing that exists. No trigger, policy, view, column, index
or function is added to or changed on exams, sections, questions, attempts,
responses, the syllabus, categories, groups or profiles; it only reads them. A
custom test never writes `attempts` or `responses`, so ranks, creator analytics
and the admin's "N Attempted" counts cannot see one.

It is **safe to paste twice**: tables and the settings row are created only if
missing (a second paste keeps the admin's settings), functions are replaced.
It ends with a self-check that raises — and applies nothing — if a table,
policy, function, grant or the settings row is missing, and otherwise prints a
`NOTICE`:

```
custom tests: 71 functions, 3 tables, settings row in place
```

and with a PostgREST schema reload, so the functions answer at once.

### The second file: an exact count with "Your history" on

`supabase/migrations/20261209000000_custom_tests_had_before.sql`, pasted into
the same project **after** the file above (before it, it stops with "paste
20261204000000_custom_tests.sql first" and changes nothing).

What it is for. On Your test (its last step) the builder says "of n available". With "Not seen
before" or "Got wrong before" on **and** questions the student always includes
or leaves out, the website could not tell which of those questions the filter
already covers, so the number could be a few low (rarely one high) against what
the database then draws from. This file adds one read-only function,
`ct_had_before`, that says which of her questions she has had and which she got
wrong. With it the number on screen is the database's.

What it adds: that one function, for signed-in students only. What it changes:
nothing — no table, no setting, none of the first file's functions. It is safe
to paste twice, the first file can be pasted again after it, and it ends with
its own self-check and a schema reload. A good paste prints the line below
(the SQL editor may show only "Success. No rows returned", which also means it
took); anything wrong stops it with an error and changes nothing:

```
custom tests, had before: ct_had_before in place
```

The website works without it. It asks once, hears "no such function", counts
as it did before, and does not ask again for five minutes; the student sees
nothing either way. So the website can go live before or after this paste.

After it, paste `20261206000000_security_hardening.sql` again: that file goes
last, and again after any later paste (`docs/security-hardening.md`). Tried in
the test database with every migration applied in order: it pastes cleanly
after this file and leaves the new function as it was (students yes, signed-out
visitors no).

### Checking it took, from outside

With the project's anon key (`VITE_SUPABASE_PUBLISHABLE_KEY` in `.env`) for
`<ANON_KEY>` and its URL (`VITE_SUPABASE_URL`,
`https://dwqlxyvrlrwzjwmjiost.supabase.co`) for `<SUPABASE_URL>`. In PowerShell use
`curl.exe` — plain `curl` is a different command there.

The bank, as a signed-out visitor sees it:

```
curl.exe -s -X POST "<SUPABASE_URL>/rest/v1/rpc/custom_test_bank" -H "apikey: <ANON_KEY>" -H "Authorization: Bearer <ANON_KEY>" -H "Content-Type: application/json" -d "{}"
```

`200` with `{"ok": true, "enabled": true, "role": "guest", "today": null,
"limits": {…}, "groups": [{"name": "SSC", "categories": [{"name": "SSC MTS",
"questions": …}]}], …}` means it is in. `404` with `"code":"PGRST202"` means the
function does not exist on this project: the file is not pasted (or was pasted
into the other project).

The settings row:

```
curl.exe -s "<SUPABASE_URL>/rest/v1/app_settings?key=eq.custom_tests&select=value" -H "apikey: <ANON_KEY>" -H "Authorization: Bearer <ANON_KEY>"
```

`[{"value": {"enabled": true, "sharing": true, "max_questions": 100, …}}]` is
right. `[]` means the row is not there, and the website shows no entry point.

In the SQL editor the same two checks are
`SELECT value FROM public.app_settings WHERE key = 'custom_tests';` and
`SELECT jsonb_pretty(public.custom_test_bank());`.

---

## The admin card

Admin → **Settings** → **Custom tests**
(`src/components/admin/CustomTestsSettings.tsx`, through
`src/lib/customTests/admin.ts`).

- **Custom tests** (on / off). Off: students see "Custom tests are paused right
  now" on every custom-test page and the library has no Custom tab. Saved tests
  and results are kept, and are all back when it is switched on. A timed sitting
  that was open keeps its clock: time is not paused.
- **Sharing links** (on / off). Off hides Share and stops links from opening;
  they work again when it is back on. Copies already made are the friends' own.
- **The four limits**, with the ranges the database accepts:

  | Limit | Default | Range |
  |---|---|---|
  | Questions per test | 100 | 5–300 |
  | Minutes per test | 300 | 5–600 |
  | New tests per student per day | 20 | 1–200 |
  | Saved tests per student | 100 | 5–500 |

- **Save** is enabled once something differs from what is stored, and sends
  only what changed. A value out of range comes back as the database's own
  sentence ("max_questions must be a whole number from 5 to 300.") and nothing
  is saved.
- **One line of usage**: saved tests, sittings, students with a saved test,
  tests with a live share link — then, for the last 7 days, tests built,
  sittings begun and students who did either.

Only the two admin addresses the exam-groups migration names can save
(`exam_groups_admin_gate`); anyone else gets "Access Denied". Until the
migration is pasted the card shows only "Custom tests need
`20261204000000_custom_tests.sql`" and that students see nothing until it is. If the migration is in but its settings
row was deleted by hand, the card says the row is missing (students then see
no Custom tab) and shows the defaults: one **Save** puts the row back. Do not
paste the migration again for that.

A changed setting reaches the admin's own tab at once. Students' screens
follow on their next request — every custom-test function checks the switch
itself, so a student mid-way gets "paused" at once — and the library's Custom
tab on their next page load.

---

## What is in the bank

A question is offered when **all** of these hold (one function,
`custom_test__bank`, decides it for every list, count, draw, start, grade and
review):

- its paper is **published**;
- its section is in the test's **language** — a test is in one language, so a
  Hindi row never appears in an English test (the twin of a bilingual paper is
  a separate row);
- it is not **excluded**;
- it has **content** (text or an image);
- it has an **answer key**;
- it can be **graded**: single choice, multiple choice, numeric or short text.
  Essay and subjective questions are not in the bank;
- it is not in the topic tagger's junk bucket, **Unclassified › Not a Real
  Question**.

So when a creator asks why a question is missing: the paper is a draft, the
question is excluded, it has no key, it is an essay, the tagger called it not a
real question, or the student is looking in the other language.

**Untagged questions appear only under "Everything".** Picking a subject,
chapter or topic narrows the bank by topic, and a question with no topic yet
(or whose subject is still awaiting review) belongs to none — so it is in a
test only when nothing is ticked. A question under a topic still awaiting
review counts toward its chapter only. Topics the admin has not approved are
never offered as choices.

**When a creator unpublishes or deletes a paper**, its questions leave the bank
at once: availability is always judged now. Saved tests lose those questions
("2 of 25 questions are no longer available — their paper was removed. You'll
get 23."); a test with none left says so and offers to build one like it.
Results already taken keep their numbers, and the review marks the question
"This question's paper was removed by its creator. Your answer counted at the
time." A paper removed while a student was still taking the test was never
asked: its questions are in none of the three numbers, and the result says
"2 questions weren't asked — their paper was removed." Publishing the paper
again brings its questions back; a deleted and re-uploaded paper has new
questions, which old tests do not contain.

**When a creator corrects an answer key**, results already taken keep the
verdict they were graded with. The review shows today's key beside it and, where
the two now disagree, says "This question's answer was corrected after your
test. Your answer counted as right at the time; the answer shown is the
corrected one." (or "as wrong", the other way round).

## The limits

- **Questions per test** caps the total of a test's sections.
- **Minutes per test** caps the whole clock, or the sum of the section clocks.
- **New tests per student per day** counts tests built (from the builder,
  "New questions" and "Practise my mistakes"). Taking a saved
  test again does not count, nor does adding a shared test. **The day turns
  over at Indian midnight** (Asia/Kolkata).
- **Saved tests per student**: at the limit, building a test, practising
  mistakes or accepting a shared test asks the student to delete some first,
  and offers up to five candidates: tests never taken (oldest first), then
  taken tests that still carry their automatic name (least recently used
  first) — never a test the student renamed and has taken, never one with an
  open sitting or a live link, and never the test whose mistakes are being
  practised. Lowering the limit deletes nothing.

---

## Cost

Free tier, and nothing is added to the mock or live paths: no trigger on an
existing table, no change to an existing function, no realtime, no cron.

- Building a test is a handful of small requests. The topic tree is fetched
  when the exam or a filter changes — never on a tick — and cached for five
  minutes; the question list is 20 rows a page.
- With "Not seen before" or "Got wrong before" on **and** questions always
  included or left out, one more small request says which of those questions
  she has had (the second file). It is asked once for that list of questions,
  again when the list changes or a test is submitted, and never otherwise: not
  when the question list loads, not on a tick, not with the filter off.
- Taking one is a single load, a small save a few seconds after the last
  change, and one submit. Practice mode adds one request per question checked.
- A test is a few KB, and so is a sitting.
- The heaviest read is the hub's list, which checks whether the questions of
  the 30 most recent tests are still in the bank.

Every call works out the bank afresh from the question tables. That is fine
for today's bank (630 questions in 7 published papers); it must be measured
again before the bank nears 100,000 questions.

## What has been measured

Nothing has been timed on the real project yet. Every number below comes
from the test machine.

**Where.** PGlite: the real Postgres engine compiled to WebAssembly, running in
one Node process on one thread, with no parallel workers and a small cache.
It runs the real migration, but it is several times slower than a hosted
Postgres for the same query. Read the milliseconds as "which call is heavy,
and how much a change helped", not as what a student will wait.

**The seed** (`src/__tests__/custom-tests-sql-speed.test.mjs`, run by hand with
`CT_SPEED=1`, about 3 minutes): 57,600 questions (54,400 of them in the bank
across languages), 20 exam categories in 4 groups, 300 papers, 6,555 syllabus
nodes, 5,000 past mock answers for the student, and 100 saved tests (60 of
them taken). That is about 90 times today's bank of 630.

**The numbers.** Median of 5 warm runs (submit is one run per sitting), in
milliseconds, before and after the review's speed fixes:

| Call | Before | After |
|---|---|---|
| Bank (every group and category, counted), as a visitor | 1,866 | 1,718 |
| Bank, as the student | 1,700 | 1,855 |
| Tree: one category · three categories | 299 · 523 | 106 · 439 |
| Tree with a year filter · three papers · "not seen" · "got wrong" | 224 · 257 · 277 · 233 | 104 · 106 · 225 · 210 |
| Question list: page 1 · page 100 · three subjects · 100 ids | 133 · 117 · 225 · 46 | 53 · 54 · 50 · 14 |
| Create: 25 questions, one category | 480 | 62 |
| Create: 100 questions, 3 categories, 6 sections, 10 pins, 50 removed | 898 | 505 |
| 100-question sitting: start · save 10 · check · resume with 60 answers · submit · result | 23 · 9 · 70 · 169 · 205 · 127 | 39 · 8 · 10 · 66 · 43 · 28 |
| 300-question sitting: start · check · submit · result | 87 · 64 · 179 · 319 | 38 · 5 · 48 · 48 |
| List of 100+ tests · one test · next section | 421 · 27 · 5 | 205 · 56 · 9 |

Differences of a few tens of ms in either direction (bank as the student, get,
next section, start) are noise between runs. Rows of the 57,600-row question
table read to look up one question's key (what a practice check does): 57,603
before, 5 after; the bank's view of 300 given questions: 44,802 before, 6,022
after.

`src/__tests__/custom-tests-sql-shape.test.mjs` guards the fixes in every run
(a few seconds): it counts the work each call does (rows read, questions
fingerprinted, calls into the bank and the history), not milliseconds.

**What this tells you about 100,000 questions on the real database.**

- Taking a test (start, save, check, submit, result) no longer reads the whole
  question table: it reads the test's own questions. Its cost follows the size
  of the test, not of the bank. This is safe at 100,000.
- Building (tree, list, create) reads the chosen exam categories' questions,
  through indexes. It grows with how big those categories are, not with the
  whole bank. At these sizes it was well under a second here, and should be
  faster on the real server.
- **The bank count (`custom_test_bank`, the hub's and builder's first read)
  reads every bank question on every call, by design: it counts them all.**
  It took about 1.7 s here at 54,400 questions and grows in a straight line.
  On the real server it is likely 150–300 ms at that size, and roughly double
  at 100,000. The website caches it for 5 minutes per student. Making it
  cheaper needs a stored count that a writer keeps fresh (a table of its own and
  a refresh): that is an owner decision, because it adds work and storage on
  the free tier.
- The draw's cost grows with nodes per section (up to 1,000) × sections (up
  to 8) × the questions in scope. It is trivial at today's 630 questions; a
  deliberately hostile create at 100,000 could run into the database's
  statement timeout. That would fail the one request; it would not harm others.
- None of this was measured with many students at once. Measure the bank call
  and a create on the real project (`EXPLAIN ANALYZE` in the SQL editor) before
  the bank passes about 50,000 questions.

---

## Files

| File | What |
|---|---|
| `supabase/migrations/20261204000000_custom_tests.sql` | Tables, functions, grants, the settings row, the self-check |
| `supabase/migrations/20261209000000_custom_tests_had_before.sql` | The second, optional file: `ct_had_before`, for an exact "of n available" with a history filter on |
| `src/lib/customTests/types.ts` | Every JSON shape the functions take and return — the contract |
| `src/lib/customTests/api.ts` | The only place the website calls the functions |
| `src/lib/customTests/gate.ts` | Installed / off / on, from the settings row |
| `src/lib/customTests/admin.ts` | The admin card's reads and writes |
| `src/hooks/use-custom-tests.ts` | The queries the screens use |
| `src/components/customTests/` | The screens' pieces: `kit/`, `hub/`, `builder/`, `test/`, `runner/`, `result/` |
| `src/pages/CustomTest*.tsx` | The pages |
| `docs/custom-tests-plan.md`, `-ux.md`, `-contract.md` | Decisions, screens and words, the database's rules |

## Tests

```
node src/__tests__/custom-tests-db.test.mjs        # runs the migration in an in-process Postgres
node src/__tests__/custom-tests-sql.test.mjs       # the migration, read as text
node src/__tests__/custom-tests-sql-had.test.mjs   # the second file: what she has had, who may ask, paste order
node src/__tests__/custom-tests-contract.test.mjs  # every call in api.ts exists in the SQL
node src/__tests__/custom-tests-logic.test.mjs     # the builder's and runner's rules
node src/__tests__/custom-tests-kit.test.mjs       # the shared UI pieces
node src/__tests__/custom-tests-world.test.mjs     # the harness the screen tests stand on
node src/__tests__/custom-tests-admin.test.mjs     # the admin card against the real SQL
```

and one per screen, each mounting the real page against the real SQL:
`custom-tests-hub`, `custom-tests-builder-choose`, `custom-tests-builder-setup`,
`custom-tests-testpage`, `custom-tests-result`, … — plus
`custom-tests-journey`, one continuous day through all six pages under their
real routes (a ready-made test, practise the mistakes, the full builder, share, a
friend takes the copy, sections shaped by hand from the tree to "By section"),
ending with what the database holds. All of them:

```
for f in src/__tests__/custom-tests-*.test.mjs; do node "$f"; done
```

The database and screen tests need PGlite, which is not in `package.json`:

```
npm i --no-save @electric-sql/pglite
```

Without it they print one `SKIP` line and pass — so a green run on a fresh
clone does not mean the SQL was executed. The screen tests also use jsdom (a
dev dependency) and esbuild (installed with Vite).

---

## What version 1 leaves out

- Presets beyond Quick 10 and one subject: "Full paper, like the real exam",
  "Drill a chapter", "By year or paper", a weak-spot card.
- "Fix my mistakes" across mock attempts; "You got this wrong on 1 Dec" on a
  question.
- Switching presets by touched field; tappable forward steps.
- The 768 px split-pane tree, a desktop master–detail list, tree virtualisation.
- Dragging of any kind (sections are shaped with Move, Add, Remove and the
  ⋯ menu; they were added to version 1 on 2026-12-05). Moving one topic out of
  a chapter that still holds questions with no approved topic (the owner's call,
  UX amendment 15). More than 8 sections.
- Typo-tolerant search. Explanations, difficulty, adaptive draws; switching
  language mid-test; per-question timers; several exam groups in one test; a
  Hindi interface; drafts synced across devices; offline first loads.
- Ranks, percentiles, marks and negative marking are not deferred: the owner
  ruled them out.
