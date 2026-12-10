# Custom tests — plan

The third exam type. A mock exam is a creator's paper taken as it stands. A live exam is a
creator running a paper for a room. A **custom test** is built by the *student*: they say what
they want to practise, the question bank answers, and they sit a test nobody else has seen.

Three documents:

| Document | What it settles |
|----------|-----------------|
| `docs/custom-tests-plan.md` (this one) | What was asked and decided, what the code allows, who builds what |
| `docs/custom-tests-ux.md` | Every screen, rule, state and word |
| `docs/custom-tests-contract.md` | Tables, functions, and the rule behind each |

and one file that all three defer to for JSON shapes: `src/lib/customTests/types.ts`.

---

## 1. What the owner asked for, and decided

The ask, in the owner's words: a student picks the exam group, then the exam category, then
subject, chapter and topic ("you can add more ways to filter"); every matching question is listed,
paginated; on the next page they choose the time, the number of questions and, if they want,
sections — "any permutation and combination possible under one exam group". The result is how
many they got right and wrong. **No ranking.** The UI/UX has to be best in class.

Four decisions the owner made on 2026-12-04:

| # | Decision | Meaning |
|---|----------|---------|
| 1 | **Auto-pick, can edit** | The list shows every match. The student asks for N and the server draws N at random. In the list they can **remove** a question they don't want or **pin** one they must have. |
| 2 | **Every published paper** | Previous-year papers and creators' own mocks all feed the bank. The result names the paper each question came from and links to it. |
| 3 | **Saved, with a share link** | Tests live under "My custom tests" with every past result; retake, delete. A link lets a friend take the same test. Each person sees only their own result. |
| 4 | **The student chooses a mode** | **Exam mode**: answers at the end. **Practice mode**: the right answer appears straight after each question. |

Defaults the owner was told and did not veto:

- One exam group per test; several categories inside it; same-named subjects show once.
- Login required, students only (creator accounts cannot take tests, same as mock exams).
- Result = correct / wrong / skipped, accuracy, time taken, a topic-wise breakdown. No marks, no
  negative marking, no rank, no percentile.
- Sections are optional. One tap splits by subject; each section's name, question count and own
  time can be edited.
- Timer: one for the whole test, one per section, or none.
- Untagged questions are included only when the student has not narrowed by subject. AI-made
  topics the admin has not approved are not offered as choices. The "Not a Real Question" bucket
  never appears.
- A share link gives the friend **their own copy**. Stopping the share kills the link; copies stay.
- If a creator unpublishes or deletes a paper, its questions drop out of saved tests; past results
  keep their numbers.
- Admin: an on/off switch and limits (100 questions per test, 20 new tests per student per day,
  100 saved tests per student, 300 minutes).

Two decisions the owner made on 2026-12-05, after the first hand-over:

| # | Decision | Meaning |
|---|----------|---------|
| 5 | **Sections shaped by hand** | A section may mix topics from different subjects ("Section A: Percentage + Coding-Decoding"), group topics the student's own way, merge two subjects into one section, and sections can be added, deleted and reordered — on top of the app's one-tap split. UX section 11 is the specification: one verb, **Move**, on every line of a section; everything picked is always in exactly one section; at most 8. |
| 6 | **Easy to understand comes first** | In the owner's words: "the UI should be decreasing the cognitive load, make sure everything is easy to do and understand, everything should be self-explanatory". UX section 12 turns it into eleven rules every screen keeps and a table of words it changed ("Always include" / "Leave out" for pin / remove, "New questions" for "same recipe", "Timer: One for the whole test / One for each section", never "recipe, pin, scope, bank, sitting, draw, attempt" on a screen); it wins over any earlier wireframe or copy. |

So the earlier default "one tap splits by subject; each section's name, question count and own
time can be edited" still holds as the starting point — the student can now reshape it.

## 2. What production looks like today (probed 2026-12-03, counts only)

- **7 published papers, all "SSC MTS", all previous-year, English only. 630 questions.** Six of
  the seven have no `paper_year`. Each paper has the same four sections: Numerical and
  Mathematical Ability, Reasoning Ability and Problem Solving, General Awareness, English Language
  and Comprehension.
- Exam groups are live: 15 groups, 22 categories. **14 groups have no questions.**
- Syllabus: 22 exam roots, 13,004 entries, 22 awaiting review.

So the design has to be right at both ends: today a student has one category and a few hundred
questions (a topic may hold four); the same screens must still work at 22 categories and
100,000+ questions.

## 3. Constraints the code imposes (each one verified against the migrations)

1. **Students never read `parsed_questions`.** They read the view `parsed_questions_student`,
   which has no `correct_answer`, no `answer_hint` (a second key channel) and no `topic_id`.
   Anything that filters by topic or reads across papers is a new `SECURITY DEFINER` function
   that returns student-safe columns of **published** papers only.
2. **Grading stays in the database** (`grade_mock_answer(p_correct jsonb, p_selected jsonb)`,
   `mock_has_answer(jsonb)`). The key leaves the database only for the caller's own *submitted*
   attempt, or — in practice mode — for the one question just answered.
3. **Custom attempts get their own tables.** `attempts.section_id` is `NOT NULL` and every rank,
   creator analytic, the "Total Mock Exams" tile, the admin "N Attempted" count and
   `fileExpiredAttempts` walk `attempts → sections → exams`. A custom attempt stored there would
   pollute all of them and be mis-graded. Nothing in this feature writes `attempts`, `responses`,
   `exams`, `sections` or `parsed_questions`.
4. **No copies of questions.** Students cannot insert them, an owner can read the key of their own
   rows, and every new untagged row is queued for the paid Gemini tagger. A custom test stores
   question *ids*.
5. **The topic tree** (`syllabus_nodes`: level 1 exam, 2 subject, 3 chapter, 4 topic) is
   world-readable, but: questions are tagged at level 4 only; there is one root **per category**,
   so "Quantitative Aptitude › Percentage" exists separately under each (merge on `norm_key`);
   `review_status = 'pending'` entries and the junk bucket (`Unclassified › Unclassified › Not a
   Real Question`) sit in the same table; and the tagger tags draft papers too, so every count
   filters `is_published`.
6. **A bilingual paper is one row per language** (`sections.language`), twins linked by
   `question_group_id` (TEXT). A test is in one language; the pool is that language's rows only.
7. **Passages live inside each question's text** (`<div class="passage-section">…`). A question
   pulled out alone still carries its passage. There is **no solution or explanation column**, no
   difficulty, and no cross-paper duplicate id.
8. **Essay / subjective questions and questions without a key cannot be graded** and are not in
   the bank.
9. `responses.question_id` cascades on delete and creators delete and re-upload papers. A custom
   result stores its own numbers and names, and tolerates a question that is gone.
10. `profiles.can_*` flags have no column lock. The feature is gated by `app_settings` and by
    checks inside the functions, never by a profiles flag.
11. **Migrations are pasted by hand.** The client ships first and must be harmless until the SQL
    exists (see `src/lib/dbFeatures.ts`, `src/lib/paperTypeSettings.ts`).
12. **Free tier.** Nothing is added to the mock or live paths: no trigger on an existing table, no
    change to an existing function, policy or view, no realtime, no cron. Every new request is on a
    cold path, bounded and paged.

## 4. The house look (digest — read the files named for exact classes)

- Tokens in `src/index.css`: `--primary 252 87% 57%`, `--background 230 22% 98%`, `--card` white,
  `--muted 230 20% 96%`, `--muted-foreground 230 20% 48%`, `--border 230 18% 91%`,
  `--success 152 69% 31%`, `--warning 38 92% 50%`, `--destructive 0 84% 60%`, `--radius 0.875rem`,
  plus `status-*` tokens for answered / marked / visited. Pages also hard-code the brand purple
  `#6C3EF4` (and `#A855F7`). Dark tokens exist but nothing switches them on: design for light.
- Type: Inter for body, Plus Jakarta Sans for display, JetBrains Mono for numbers that tick.
- Cards: `rounded-xl border border-border/60 bg-card`, a gentle hover lift, `md:2 / lg:3` grids.
  Buttons: shadcn variants, usually `h-10`/`h-11 rounded-xl`, primary purple with a soft glow.
- The only step-by-step screen is `src/pages/ExamIntro.tsx` (lines ~776–1257): full-height frame,
  "Step x of 2", a segmented progress bar, a scrolling body and a **pinned footer** with Back / Next.
- The library (`src/pages/Marketplace.tsx` ~740–773) has a segmented tab row: "Mock Exams" |
  "My Live Exams", and a "Join with code" button on the same line.
- The simulator (`src/pages/ExamSimulator.tsx`) is the CBT look students know: header with the
  timer, section tabs, a question palette in a `Sheet`, Mark for review, Clear response, Save & Next.
- Primitives in `src/components/ui`: accordion, alert-dialog, badge, button, card, checkbox,
  collapsible, command, dialog, **drawer** (vaul, unused so far), dropdown-menu, input, label,
  pagination, popover, progress, radio-group, scroll-area, select, separator, sheet, skeleton,
  slider, switch, tabs, textarea, toast, toggle, toggle-group, tooltip.
- Phones are the main device (360–412 px wide, mid-range Android, patchy data). The home page
  already uses a fixed thumb-zone bar with safe-area padding.

## 5. The design, in one paragraph

Two numbered steps — **Topics → Your test** (three, Choose → Questions → Set up, until the
2026-12-10 simplification: the question list became a side trip from Your test) — in the ExamIntro
frame, each asking one question with a sensible answer already filled in, and one purple button in
the thumb zone that moves on. Above the button a **test bar** is a receipt, one line that says what
is being built. Depth (chapters, topics, filters, pins, sections, section clocks) sits one level below
the simple choice it refines. For speed, the hub's **Start fast** rows (Quick 10, or one subject)
fill the same builder and open it on Your test, so a first test is three taps away. Taking the test is
the mock simulator's CBT screen; the result leads with correct, wrong and skipped. Everything else
is in `docs/custom-tests-ux.md`.

Routes (all lazy, all `noindex`, `/custom-tests` disallowed in `public/robots.txt`):

| Route | What |
|-------|------|
| `/custom-tests` | The hub: Build a test, Start fast, My custom tests |
| `/custom-tests/new?step=exam\|choose\|questions\|setup` | The builder |
| `/custom-tests/:testId` | One test: start / resume, past results, share |
| `/custom-tests/:testId/attempt/:attemptId` | The runner |
| `/custom-tests/result/:attemptId` | Result and review |
| `/custom-tests/s/:code` | Where a share link lands |

## 6. Cost on the free tier

Nothing is added to a mock or live path. Per student, building a test is a handful of small
requests (the tree is fetched when the exam or a filter changes, never on a tick, and cached five
minutes; the list is 20 rows a page); taking one is a single load, a small save a few seconds
after the last change, and one submit. Practice mode adds one request per question checked. A test
is a few KB; an attempt is a few KB. The heaviest read is the hub's list, which checks whether the
questions of the 30 most recent tests are still in the bank.

## 7. Who builds what

Every file below is new unless marked **(edit)**. Nobody edits `src/pages/ExamSimulator.tsx`,
`ExamReview.tsx`, `ExamIntro.tsx`, `Analytics.tsx` or any existing migration.

### Wave 1 — foundation

| Slice | Files |
|-------|-------|
| **Contract** (done) | `src/lib/customTests/types.ts` |
| **SQL** | `supabase/migrations/20261204000000_custom_tests.sql` · `src/__tests__/custom-tests-db.test.mjs` (PGlite: runs the real file, pins section 5 of the contract) · `src/__tests__/custom-tests-sql.test.mjs` (static: grants, revokes, no touch of existing objects) |
| **Data and logic** | `src/lib/customTests/api.ts` (every RPC call, one function each, refusals and missing-migration handled) · `gate.ts` · `draft.ts` (the draft, its reducer, persistence — UX 4.1, 4.9) · `tree.ts` (merge across categories, tri-state, minimal cover, counts — UX 4.2, 4.3) · `setup.ts` (number, time, sections, invalidation — UX 4.5–4.8) · `names.ts` (short names, auto names, the receipt — UX 4.12) · `quick.ts` (UX 4.11) · `format.ts` · `runnerState.ts` (answers, statuses, the save queue, the clock offset — UX 4.13) · `src/hooks/use-custom-tests.ts` (TanStack Query hooks and `useCustomTestsGate`) · `src/components/customTests/builder/BuilderProvider.tsx` (the draft in context) · `src/__tests__/custom-tests-logic.test.mjs` · `src/__tests__/custom-tests-contract.test.mjs` (every `rpc()` name and argument in `api.ts` exists in the SQL) |
| **Kit** | `src/components/customTests/kit/*`: `Notice`, `UndoStub`, `Pager`, `NumberField`, `SlowHint`, `Skeletons`, `QuestionBody`, `AnswerInput`, `VerdictOptions`, `ResultTiles`, `ModeCards`, `TimeControl`, `ShareButton`, `LibraryTabs`, `TestCard`, `ExamPickerList`, `StudentOnly` (guest / creator / off / absent gates) · `src/__tests__/custom-tests-kit.test.mjs` |

### Wave 2 — screens

| Slice | Files |
|-------|-------|
| **Hub and entry** | `src/pages/CustomTests.tsx` · `src/components/customTests/hub/*` · **(edit)** `src/App.tsx` (the six lazy routes) · **(edit)** `src/pages/Marketplace.tsx` (the tab row becomes `LibraryTabs`; `?tab=live` opens the live tab) · **(edit)** `public/robots.txt` |
| **Builder, part 1** | `src/pages/CustomTestBuilder.tsx` · `builder/BuilderFrame.tsx`, `TestBar.tsx`, `StepExam.tsx`, `StepChoose.tsx`, `SyllabusTree.tsx`, `FilterPanel.tsx` |
| **Builder, part 2** | `builder/StepQuestions.tsx`, `QuestionRow.tsx`, `StepSetup.tsx`, `SectionsEditor.tsx`, `StartButton.tsx`, `SavedLimitDialog.tsx` |
| **Test page and sharing** | `src/pages/CustomTestPage.tsx` · `src/pages/CustomTestShare.tsx` · `src/components/customTests/test/*` |
| **Runner** | `src/pages/CustomTestRunner.tsx` · `src/components/customTests/runner/*` |
| **Result** | `src/pages/CustomTestResult.tsx` · `src/components/customTests/result/*` (`TopicBars`, `ReviewRow`, `MistakesDrawer`) |
| **Admin and docs** | `src/components/admin/CustomTestsSettings.tsx` · **(edit)** `src/pages/AdminDashboard.tsx` (mount the card in the Settings tab, nothing else) · `src/lib/customTests/admin.ts` · `docs/custom-tests.md` (what it is, how to switch it on, how to check it) · **(edit)** `docs/open-issues.md` (the pending-migration row) |

`StepQuestions` and `StepSetup` take no props: they read the draft from `BuilderProvider`. The
builder page imports them by the paths above.

### Wave 3 — hostile review, fixed in place

SQL security (the eight "must never happen" rules of the contract, tried as an attacker) · SQL
correctness (the draw, the clocks, limits, idempotency, a second paste) · the client against the
contract (every shape, every refusal) · the builder against the UX spec · the runner and result
against the UX spec · integration (`npx tsc -b`, `npx eslint`, every `custom-tests-*` test, the
existing tests of every edited file, `npm run build`).

### Wave 4 — looking at it

Screenshots of every screen at 360, 768 and 1280 px from the preview harness against a seeded
database, read by eye, and a polish pass on what they show.

## 8. Checks

- `node src/__tests__/custom-tests-db.test.mjs` — the migration, executed (needs
  `npm i --no-save @electric-sql/pglite`; without it the test prints SKIP).
- `node src/__tests__/custom-tests-sql.test.mjs`, `custom-tests-contract.test.mjs`,
  `custom-tests-logic.test.mjs`, `custom-tests-kit.test.mjs` and one per screen slice.
- `npx tsc -b` and `npx eslint src/lib/customTests src/components/customTests src/pages/CustomTest*.tsx`.
- Two tests were red before this work and are not ours: `regression.test.mjs` and
  `revokes-name-the-roles.test.mjs` (it flags `20261128000000`).
