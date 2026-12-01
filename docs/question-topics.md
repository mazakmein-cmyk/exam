# Question topics

Every question gets a topic from a four-level syllabus —
**Exam → Subject → Chapter → Topic** (JEE Main → Physics → Laws of Motion →
Friction). A background worker asks Gemini to file each question; creators you
grant can see and change the topic on the Edit Exam page; the admin console
owns the syllabus.

**Nothing happens until the setup steps below are done**: no chip, no tab
content, no Gemini call, no error.

The feature has three parts that go live separately: the SQL (pasted by hand),
the `topic-tagger` function (deployed by hand or by GitHub), and the website.
The admin **Topics** tab, **Allow Topic Tags** under Users and the creator chip
are part of the website: they exist only in a build that includes this code.
Until that build is on the live site (commit and push to `main`), do steps 4, 5
and 7 from a local `npm run dev` — it talks to the same database.

This is the foundation for topic-wise practice tests. Students see nothing yet
(`parsed_questions_student` is untouched), and live exams are not tagged.

---

## Setup — in this order

Everything targets the project in `.env` (`dwqlxyvrlrwzjwmjiost`).
`supabase/config.toml` names a different project; do not copy the ref from it.

| # | Step | Where |
|---|---|---|
| 1 | Paste `20261128000000_profiles_last_active.sql` if it is still pending | SQL editor |
| 2 | Paste `20261129000000_question_topics.sql` | SQL editor |
| 3 | Deploy the `topic-tagger` function | terminal or GitHub |
| 4 | Load the starter syllabus | Admin → Topics → Starter syllabus |
| 5 | Press **Run now** and watch a few questions get tagged | Admin → Topics |
| 6 | Paste `20261129010000_topic_tagger_cron.sql` | SQL editor |
| 7 | Grant **Topic tags** to the creators who should see it | Admin → Users |

**Admin → Topics → Overview** shows a checklist of exactly these links
(SQL pasted, function deployed, Gemini keys configured, starter syllabus loaded,
scheduler installed, scheduler reaches the function, tagging enabled). When
something does not work, read that list before anything else. "Starter syllabus
loaded" counts the starter FILES whose entries are really in the database: an
exam entry the tagger made by itself for a category's first paper does not
count, however many topics the AI has put under it since.

### Step 2 — the schema

One paste. It refuses with a clear message if step 1 is missing. It ends with a
self-check that calls what it installed and prints a `NOTICE`; a red error means
nothing was applied — fix and paste again (the file is safe to re-run).

Fixes to the schema are made in this same file, so **pasting it again is how
they go live**. It is safe: nothing is dropped, no tag or queue row is lost, and
the worker's secret is kept. The 2026-11-30 version is the one that keeps every
question under its paper's own exam (see "A question's exam is its paper's
category"); a database pasted before that needs the file pasted again.

It adds: the syllabus tables, two columns on `parsed_questions` (`topic_id`,
`topic_source`), the work queue, the per-creator grant
`profiles.can_view_question_topics`, and the functions the worker, the creator
page and the admin console call.

### Step 3 — the function

Either route works.

**By hand** (what was used for `ai-pdf-import`). Run it in a terminal opened at
the repository root — the folder that contains `supabase/` — because the
function also bundles two files from outside its own folder
(`supabase/functions/ai-pdf-import/gemini.ts` and `src/lib/questionPreview.js`):

```
npx supabase@latest functions deploy topic-tagger --remote=dwqlxyvrlrwzjwmjiost --no-verify-jwt --use-api
```

- `npx supabase@latest` downloads the Supabase CLI for this one command; nothing
  is installed. It needs a login once per machine: `npx supabase@latest login`,
  run in your own terminal (it opens the browser).
- `--remote=<ref>` names the project. Always pass it: without it the CLI
  deploys to whichever project the folder is linked to, and
  `supabase/config.toml` names a different project than `.env`. (CLI v3 renamed
  `--project-ref` to `--remote`; the old flag still works with a warning until
  v4.)
- `--no-verify-jwt` matters: the scheduler has no user token, so the function
  checks every caller itself (a secret for the scheduler, an admin sign-in for
  the console). `supabase/config.toml` says the same thing; the flag makes it
  explicit.
- `--use-api` has Supabase bundle the function on its side, so Docker is not
  involved. Ten files go up: the eight in the function's folder and the two
  imported from outside it.
- The CLI asks you to confirm before it changes a live project — say yes. A run
  with nobody to answer (the GitHub workflow, an AI agent) must add `--yes`, or
  it stops with "Confirmation required" and changes nothing.
- It uploads the files as they are on disk, committed or not. After changing
  the function, bump `FUNCTION_VERSION` in `index.ts` and run the same command.

**By GitHub**: `.github/workflows/deploy-topic-tagger.yml` deploys on every push
to `main` that touches the function and then proves the live version matches
the code. It needs the repository secret `SUPABASE_ACCESS_TOKEN` — the existing
`ai-pdf-import` workflow has only ever run once and failed for lack of it.

Check it landed (no key needed). In PowerShell use `curl.exe` — plain `curl`
is a different command there:

```
curl.exe -s -D - -o NUL https://dwqlxyvrlrwzjwmjiost.supabase.co/functions/v1/topic-tagger
```

Look for the line `x-topic-tagger-version:` — it must show the
`FUNCTION_VERSION` in `supabase/functions/topic-tagger/index.ts`. The status
line says `200` and the body is `{"ok":true,"version":"…"}`: a request with no
body is the deploy check, and the build version is all it gives away. A `404`
means the function is not on this project. (A request that tries to *do*
something without the scheduler's secret or an admin sign-in gets a `401`.)

No new secret is needed: the function uses the Gemini keys `ai-pdf-import`
already has (`GEMINI_API_KEY`, `GEMINI_API_KEY_FALLBACK`, `…FALLBACK2`,
`…FALLBACK3`).

### Step 4 — the starter syllabus

Open Admin → **Topics**. For every exam in use that holds nothing from its
starter file, the file is loaded by itself, one exam at a time. "In use" means
it is one of the exam categories, or it already has an entry because it has
papers or you added it by hand. On a new database that is every category's
file, and takes about half a minute; the "Starter syllabus loaded" line of the
checklist shows the progress and goes green when it is done. It ships 21 exams
(every category except "Others"): 141 subjects, 2,356 chapters, 10,460 topics,
in `src/data/syllabusSeed/*.json`.

"In the database" means the file's entries are there, not that an exam of that
name exists: the tagger makes an empty entry for the first paper of every
category, and that used to pass for loaded. The same check runs every time the
Topics tab opens, so a file written later for an exam that already has papers
is loaded on the next visit, and a new category's file is in before its first
paper. A load approves the entries the AI had already made under the list's
own names and files the list's chapters under them (differently worded ones
stay in **New from AI**). While any load runs — this one, or one you pressed —
**New from AI**, **Syllabus** and **Needs attention** wait and read their lists
when it is over, so no list is acted on stale.

What is never done by itself:

- **An exam you pruned keeps its gaps.** While one entry of the list is left
  under the exam, nothing is put back, and its row simply reads as loaded.
  **Load again** and **Load all** are the buttons that put back what is
  missing from a file — also after a file has been edited.
- **An exam nobody uses is not created**: no category by that name and no
  entry. Delete an unused exam and, unless it is still a category, it stays
  deleted; its row says no category has that name.
- **An exam you renamed or merged into another** is not loaded into the exam
  its name now leads to: that would pour one exam's syllabus into another's.
  Its row says where the exam went as soon as that is known: at once for an
  exam that is a category; for a name no category uses, when you press
  **Load** or **Load all** — the load looks first. **Load all** leaves such a
  file alone; its own **Load** is the deliberate way. Every load you press
  first reads where things stand afresh — a row may be from before a rename
  or a merge. If the file would no longer go where its row said, the load
  stops, the row is corrected, and a second press goes ahead. The exam list
  is also read again before each exam of a load, so a rename or a merge made
  while a **Load all** is running is caught too: that file is skipped, and
  you are told.
- **A load that just failed** — started by itself or pressed — is not tried
  again by itself until the next visit; its row says why, and **Load** tries
  again.
- **A list you delete while the Topics tab is open** is not put back under
  your hands: each file is judged once per visit, when the tab opens. (If the
  exam categories could not be read just then, the file's row under Starter
  syllabus says so; **Refresh** checks again, and judges only the files the
  first check could not.) A file whose **Load** you pressed counts as dealt
  with, even if that load stopped or failed.

An exam in use that holds NONE of its list always gets the whole list back at
the next visit — papers of that exam need it. The one way to keep such an exam
without its list is to leave at least one entry of the list in it. (Removing
the category stops the reload only for an exam a starter load created; an exam
the tagger made for its papers, or one you added by hand, is in use either
way.)

One limit: "holds something from a starter file" is judged by where the
entries came from, not by comparing names with the file. After renaming one
loaded exam to another exam's name, or merging a loaded exam into one that has
a file of its own, that other file reads as loaded; press its **Load** if you
want its list as well.

**Let it finish before steps 5 and 6.** Without it tagging still works — Gemini
builds the syllabus as it goes — but every entry it invents lands in your
review queue, and names are less tidy. Loading the starter afterwards does not
undo that: an entry Gemini made under the same name is simply approved, but one
it worded differently ("Quant" next to "Quantitative Aptitude") stays where it
is with its questions on it, and has to be merged by hand under **New from AI**.

The list shows only exams that have a starter file. A category you add later
has none until a file is written for it (`src/data/syllabusSeed/<exam>.json`,
with `"exam"` spelled exactly like the category; reuse the chapter and topic
names of a sibling exam's file, then run
`node scripts/validate-syllabus-seed.cjs src/data/syllabusSeed --cross` and
`node src/__tests__/syllabus-seed-loads.test.mjs`). A new file shows in the
list — and is loaded by itself — only in a website build that includes it:
commit and deploy, or reload the page of a local `npm run dev`, then open the
Topics tab. Until then that exam's questions are tagged
the same way — Gemini builds its syllabus as questions arrive — or you can
build it by hand under **Syllabus**.

### Step 5 — try it before automating it

**Run now** starts one run. It queues up to 500 untagged questions (newest
first), makes at most 12 Gemini requests (`TOPIC_TAGGER_MAX_CALLS`) — typically
up to about a hundred questions — and ends within about a minute and a half.
It runs even when the tagger has paused itself, but not after you press
**Pause**. The Overview follows the run by itself (it re-reads every ten
seconds while a run is in progress) and shows the result when the run ends.
Only one run works at a time: **Run now** looks first, and if the scheduler has
already started one it says so instead of "started". Use this to see real
results before the scheduler takes over.

### Step 6 — the scheduler

One paste, after the function is deployed. It turns on `pg_cron` and `pg_net`
and schedules a tick every minute. A tick is one small indexed check and only
calls the function when a question is due. (While the first backlog is being
queued each tick also sweeps the untagged questions and queues 500 of them;
once everything is queued that sweep runs at most every ten minutes.)

The paste ends by running one tick and one `pg_net` call and rolling both back,
so it fails there and then — with the reason — if either cannot be called on
this database. That a request is really sent and answered shows a minute later,
as "Scheduler reaches the function" on the checklist. From then on tagging runs
by itself: tagging is switched on by default, so pasting this before step 4
starts Gemini on an empty syllabus.

The only setting in the file is the function's address, pre-filled for the
`.env` project. A wrong address raises nothing; it shows on the checklist as
"Scheduler reaches the function" failing.

Existing questions are tagged by the same queue, newest first.

---

## What creators see

Only creators with **Topic tags** see anything. On the Edit Exam page each
question row carries a chip:

| Chip | Meaning |
|---|---|
| `Chapter › Topic` | Tagged. Hover for the subject. A small mark means it was set by hand. |
| `Tagging…` | Queued. Usually a minute or two after upload. |
| `No topic yet` | Not tagged yet, and either the worker has failed on it three or more times, or this page has waited twenty minutes without news (a backlog, or the daily cap). The server keeps trying either way; reload the page for the current state. |
| `Unclassified › Not a Real Question` | The text is placeholder or random characters ("test", "asdf"), not a question — see below. |
| (nothing) | The question has no text and no image yet. |

Clicking a chip opens a picker over that exam's own syllabus — existing entries
only. A hand-picked topic is never overwritten by the worker; "Let MockSetu
decide again" hands it back.

### Questions that are not questions

A draft often holds rows like "asdsa" with options a / b / c / d. Asked to place
one, a model invents — "Simplifying Algebraic Fractions", and a new subject to
go with it. So the worker may answer "not a real question" instead, and such a
row is filed under one fixed entry per exam, **Unclassified › Unclassified ›
Not a Real Question**. Nothing is invented for it.

- It is for text that is, as a whole, random characters or keyboard mashing, a
  placeholder, or that has no exercise in it. It is never for a short,
  incomplete, misspelt or non-English question, one that refers to its picture
  or passage, or one whose odd letters ARE the exercise (coding-decoding,
  jumbled letters). When in doubt the worker classifies. A short question whose
  picture did not reach Gemini is never judged this way on its text alone.
- Fixing the question's text sends it back to be tagged like any other.
- The three entries are made the first time an exam needs them and arrive in
  **New from AI** like any entry the worker makes: approve them once. Rejecting
  them only sends the same rows round again.
- The bucket is never offered to the worker as a choice, so a real question
  cannot land in it by accident; the verdict is the only way in. When more than
  half of a batch of six or more gets the verdict, a second model is asked
  before it is believed.
- A student-facing topic list must leave the "Unclassified" subject out.

On a **published** exam the question grid is inert, like every other edit on
that page: the chip shows but cannot be clicked until the exam is unpublished.

Bilingual papers: a question and its translations are one unit. It is
classified once, from the primary-language row, and all rows share the topic.

Tagging itself runs for every creator's questions, granted or not.

---

## A question's exam is its paper's category

Which exam a question is filed under is decided by one thing: the **category of
the paper it is in**. A question in a paper whose category is CAT is a CAT
question, and its topic always comes from the CAT syllabus. Gemini chooses the
topic; it never chooses the exam.

- **The creator changes the paper's category** (say CAT → XAT). In that same
  save, every tagged question of the paper moves:
  - where the new exam has the same Subject › Chapter › Topic (matched by name,
    ignoring case, plurals, punctuation and known alternative spellings — so
    "Triangles" matches "triangle", but "Trig" does not match "Trigonometry"),
    the question takes it at once — no Gemini call, and a hand-picked topic
    stays hand-picked;
  - otherwise the old topic is removed at once: the question reads as pending
    (the chip shows `Tagging…`) and is tagged again against the new exam's
    syllabus, usually within a couple of minutes.

  It is not left showing the old exam's topic — not while tagging is paused,
  not while the daily cap is used up, not when the question is empty or keeps
  failing. The one exception is a question being saved (by the creator or the
  tagger) at the very instant of the category change: it keeps its old topic
  until the tagger next picks it up or the ten-minute sweep repairs it — and
  that sweep only runs while the scheduler is installed. Changing the category
  back works the same way; a removed topic is not remembered.
- **Duplicate exam** copies each question with its topic. The copy keeps a
  topic only when it belongs to the copy's own exam; a topic of another exam
  becomes that exam's same-named topic where there is one, and is otherwise
  dropped and tagged again.
- **The tagger never sees another exam's syllabus.** It is shown the paper's own
  exam's tree only, and a question's present topic is mentioned to it only when
  that topic belongs to the paper's exam.
- If anything still leaves a question under the wrong exam (a save that was
  interrupted, a question being saved at the very moment of the change), the
  ten-minute sweep repairs it the same way, without waiting for Gemini.

The one deliberate exception is the admin **merging or renaming whole exams**
under Admin → Topics → Syllabus: merging "CAT" into "XAT" makes the category
CAT a spelling of XAT, and CAT papers are filed under XAT from then on.

This behaviour lives in `20261129000000_question_topics.sql`. A database that
had the file pasted before 2026-11-30 needs it **pasted again** — see step 2.

---

## The admin Topics tab

- **Overview** — the checklist, counts (tagged, pending, needs attention,
  awaiting review, Gemini calls today), the last ten runs, **Run now**,
  **Pause / Resume**.
- **New from AI** — everything Gemini created, waiting for you: **Approve**,
  **Rename**, **Merge into…**, or **Reject** (its questions go back to be tagged
  again). These entries are already in use while they wait.
- **Syllabus** — the tree per exam: add, rename, move, merge, delete. An entry
  in use cannot be deleted, only merged. Merging two exams (say "JEE Mains" into
  "JEE Main") is how a mis-spelt category is folded in.
- **Needs attention** — questions the worker cannot classify (failed five times,
  or empty). Set the topic by hand, or retry.
- **Starter syllabus** — step 4.

### Why two spellings cannot coexist

Every name is reduced to a key: lower-case, punctuation and filler words
dropped, plurals folded, word order ignored. "Law of motion", "Laws of Motion"
and "Motion, Laws of" are one key, and the database refuses two siblings with
the same key. A renamed or merged entry leaves its old spelling behind as an
alias, so the old name keeps resolving to the survivor. Gemini picks existing
entries by number and only types a name when proposing something new.

What the key cannot catch is the same idea in different words ("Newton's Laws"
vs "Laws of Motion"). Before adding an entry next to existing ones the worker
asks Gemini a second time whether it is really new, and the rest is what the
review queue is for.

### Seeing the questions (the eye buttons)

Every list in the tab that stands for questions has an eye: a **New from AI**
entry (labelled with how many questions it holds), an entry in the
**Syllabus** tree, and a **Needs attention** row. It opens a side sheet with the
questions whole — passage, images, text, options and the answer key, drawn by
the creator's own question preview — newest first, each bilingual pair once.

In **New from AI** the sheet is also the quickest way through the queue: decide
with its buttons or with single keys (**A** approve, **R** rename, **M** merge,
**X** reject, **J** / **K** next and previous) and the next entry takes the
screen. **Start review** opens it at the top of the list.

The sheet reads one admin function, `admin_topic_questions`, which lives in its
own file: paste `supabase/migrations/20261129020000_topic_question_preview.sql`
once, any time after step 2. Until then the sheet names that file and still
shows the 240-character sample; nothing else in the tab needs it.

---

## When something goes wrong

| What happens | What the system does |
|---|---|
| A key is over quota or suspended | That key rests (remembered in the database), the next key is used. Not held against the question. |
| Every key is resting | Tagging pauses until the first key is back. The queue waits. |
| The daily call budget is used | Tagging pauses until 08:05 UTC (13:35 IST), when Google's day turns over. **Run now** cannot override it. |
| A model is missing on a key, or stalls | Next key, then next model. Models are discovered from the keys themselves, not hard-coded. |
| Gemini refuses a request field | The request is retried in a simpler shape, and the shape that worked is remembered. |
| A reply skips or garbles some questions | Good answers are saved, the rest are asked once more, then retried later on their own. |
| One question keeps failing | Retried after 5 min, 30 min, 2 h, 6 h, then daily — forever. After five failures it is listed under Needs attention. |
| A question is placeholder or random text | Filed under Unclassified › Not a Real Question instead of getting an invented topic. Editing it sends it back to be tagged. |
| A short question's only picture cannot be sent (a relative or browser-only address) | It is never called "not a real question" on its text alone: it fails like any other unreadable picture and ends up under Needs attention. |
| A question is edited while being classified | The stale answer is dropped and the question is classified again. |
| The function dies mid-run | Its claims expire after five minutes and the next tick picks them up. The run is listed as "Did not finish", and the Gemini requests it had made are not counted against the day. To make this rare, a run is given only what is left of its worker's 150 seconds, and a worker too old for a useful run leaves the work to the next tick. |
| A PDF import is running | The tagger stays off the models imports use. |

Nothing the tagger does can make a creator's save fail: the triggers it adds do
not run on ordinary writes, never raise, and the worker never waits for a row a
creator is saving.

### Tuning (Edge Function secrets, read on every run — no redeploy)

| Secret | Default | |
|---|---|---|
| `TOPIC_TAGGER_MODEL_CHAIN` | discovered | Comma list of models, first preferred. Overrides discovery. |
| `TOPIC_TAGGER_BATCH` | 20 | Text questions per request |
| `TOPIC_TAGGER_IMAGE_BATCH` | 6 | Image-only questions per request |
| `TOPIC_TAGGER_MAX_CALLS` | 12 | Gemini requests per run |
| `TOPIC_TAGGER_DAILY_CALLS` | 1500 | Gemini requests per day, all keys together |
| `TOPIC_TAGGER_PARALLEL` | 3 | Requests in flight at once |
| `TOPIC_TAGGER_CLAIM` | 60 | Questions taken per round |
| `TOPIC_TAGGER_CALL_TIMEOUT_MS` | 40000 | Deadline of one request |
| `TOPIC_TAGGER_RUN_BUDGET_MS` | 95000 | Longest one run may take. The platform's 150 s is per worker, so a run that starts on a worker already a minute old gets less |
| `TOPIC_TAGGER_YIELD_TO_IMPORTS` | on | `off` to share models with a running PDF import |
| `TOPIC_TAGGER_CONFIRM_NEW` | on | `off` to skip the second look before creating an entry |

### Troubleshooting

1. **Read the checklist** on Admin → Topics. Each failing line says what to do.
2. **"Function deployed" fails** — run the `curl` above. No header means the
   deploy did not land on this project.
3. **"Scheduler reaches the function" fails** — the address in the scheduler
   file is wrong, or the function was deployed without `--no-verify-jwt`
   (status 401).
4. **Nothing is tagged but everything is green** — look at the last runs: a
   pause reason ("all Gemini keys resting", "daily call budget used") is
   recorded there.
5. **A creator sees no chip** — they need the grant and must then reload the
   Edit Exam page (it remembers "not granted" until reloaded), the exam must be
   theirs, the website must be on a build that has this feature, and after a
   fresh paste the API can serve the old schema for a minute.
6. **A run says "Did not finish"** — the platform stopped the function partway
   (when it gives a reason, the function log has a "worker stopping" line with
   it). Nothing needs doing: the questions are picked up again within five
   minutes.
7. **A question shows a topic of another exam than its paper's category** (for
   example a CAT paper's question under VITEEE) — first check the paper's
   category, and whether an admin merged or renamed that exam in the Syllabus
   view. Otherwise the database still has a schema file from before
   2026-11-30: paste `20261129000000_question_topics.sql` again (step 2; safe to
   re-run). Questions already under the wrong exam are then repaired by the next
   ten-minute sweep (it runs inside the scheduler's tick, so step 6 must be in
   place): moved to the same-named topic of their own exam, or sent back to be
   tagged.

---

## Cost

Free tier, cold paths only. Nothing was added to exam-taking.

- Database: one indexed check per minute and a sweep of the untagged questions
  at most every ten minutes — except while a backlog is first being queued,
  when every minute does one sweep and queues 500 questions (about one minute
  per 500 questions, once).
- Authoring: no extra work on an ordinary save.
- Gemini: about one request per 20 questions per stage (most questions need
  one or two stages), capped per run and per day. The keys are shared with PDF
  import; imports go first.
- Tags appear a minute or two after upload. A large backlog drains over hours,
  bounded by the daily cap.

---

## Tests

```
node src/__tests__/question-topics-db.test.mjs      # runs both migrations in an in-process Postgres
node src/__tests__/question-topics-sql.test.mjs     # the migrations read as text
node src/__tests__/question-topics-own-exam.test.mjs # a question never changes exam (category change, duplicate, backstop)
node src/__tests__/topic-tagger-e2e.test.mjs        # real SQL + real function code + a fake Gemini
node src/__tests__/topic-tagger-run.test.mjs        # (also -content, -models, -function)
node src/__tests__/syllabus-seed-loads.test.mjs     # every seed file loads without a collision
node src/__tests__/question-topics-client.test.mjs  # (also question-topic-chip, admin-topics-*)
```

The database tests need PGlite, which is not in `package.json`:

```
npm i --no-save @electric-sql/pglite
```

Without it they print one `SKIP` line and pass — so a green run on a fresh
clone does not mean the SQL was executed.

### What has not been proven

- **Only the main path has met the real Gemini.** The function was deployed on
  2026-11-29 and its front door was checked on the live project: the version
  check answers, ten kinds of unauthenticated request are refused, and it
  reaches its database functions. Real runs followed the same day (entries
  Gemini proposed appeared under New from AI), so queue → Gemini → tag works
  end to end. The rarer paths — a key that rests, a refused request shape, a
  picture Gemini cannot fetch, the daily cap — have only ever run against the
  fake Gemini in the tests. They are written to degrade rather than fail; the
  last runs and the function log are where to look if one does not.
- **How the platform reuses a worker.** The 150 s limit is per worker, and a
  worker serves several requests. A run is given only what is left of its
  worker's life, and is skipped when that is too little — but how old a worker
  Supabase still hands a request to has not been observed.
- **Concurrency.** The in-process Postgres is a single connection and reports
  itself as version 19 (production is 17.6). Lock ordering and the "never wait on
  a creator's row" rule are reasoned and pinned as text, not raced.
- **`pg_cron` / `pg_net`** are stand-ins in the tests. On the real project the
  scheduler file's own self-check proves, at the moment it is pasted, that both
  are installed and that the tick and `net.http_post` can be called with these
  arguments (both calls are rolled back, so nothing is sent). That the scheduler
  really fires and the request really arrives is proven only a minute later, by
  the checklist line "Scheduler reaches the function".
- **The five-tab admin header** at phone and ~1,024 px widths was sized by
  arithmetic, not looked at.
