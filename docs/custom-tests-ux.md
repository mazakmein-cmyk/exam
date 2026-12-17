# Custom tests — UX specification

The screens, the rules behind them and every word on them. Chosen on 2026-12-04 from three
independent concepts judged by a first-time student, a head of design and the engineer who builds
it. Read with `docs/custom-tests-plan.md` (decisions, constraints) and
`docs/custom-tests-contract.md` (what the database does).

## 0. Amendments — these override the text below

1. **JSON shapes**: `src/lib/customTests/types.ts` is the contract. Section 9 below records why
   each change was asked for; where a key or a shape differs, the file wins.
2. **"Same questions again" really is a new order.** Every sitting after the first shuffles the
   questions inside each section (the attempt carries its own seed). The first sitting uses the
   order the test was drawn in.
3. **Filter counts are for the chosen exams, not the ticked topics.** The tree is never fetched
   again on a tick, so "(2024 · 90)" means 90 questions in SSC MTS under the other filters. The
   drawer's button ("Done · 137 questions") and the test bar always use the exact ticked count.
4. **Hub cards show "23 of 25 available" only for the 30 most recently active tests** (`missing`
   is null on older ones); the test page always knows.
5. **The runner calls `custom_test_start(p_test_id, p_attempt_id)`.** With the attempt id from the
   URL it resumes that sitting, or learns it has been graded (`expired`, or the refusal
   `submitted`) and goes to the result.
6. **The daily limit turns over at Indian midnight** (Asia/Kolkata).
7. **The sharer's name** is the first word of their full name, else their username, else
   "A friend".
8. **Review rows page on the client**: `custom_test_result` returns every question at once (a
   test has at most a few hundred), 20 shown per page.
9. **Admin** (not a student screen, so not drawn below): a "Custom tests" card in the admin
   console's Settings tab — a switch for the feature, a switch for sharing, the four limits, and
   one line of usage. See the build plan in `docs/custom-tests-plan.md`.
10. **A check the server refuses** (`bad_request`: an answer it cannot take, a section that has
    just closed) is not "no connection": the band says "Something went wrong. Your choices are
    kept." with (Next ›) only, and the primary is "Next question ›". Try again would be refused
    the same way. A changed answer can be checked as new.
11. **A share link while the whole feature is off** gets the feature-paused page ("Custom tests
    are paused right now…", [Back to the Exam Library]), even when the settings were read before
    the switch: `custom_test_shared` says `enabled: false`. "Sharing is paused right now." is for
    sharing alone being off. A stopped link and a mistyped one look the same to the server (the
    code is cleared), so the dead-link line never names the sharer.
12. **The runner's section row** is a "Sections" navigation of buttons, the current one marked
    `aria-current`, not a tabs pattern (there is no tab panel and no arrow-key roving).
13. **Resume countdowns outside the runner** (test page, hub's Continue) count against the
    server's clock (`server_now` from `custom_test_get` / `custom_test_list`), as the runner does.
14. **A typed answer** is stored and graded with every kind of space trimmed off its ends, and the
    field takes at most 500 characters.
15. **The visual review (2026-12-05)** settled how the screens look, and its words win over the text
    below: right / wrong / skipped are lucide icons (Check, X, Minus) beside a word, never the typed
    ✓ ✗ – (in this deck those characters stand for the icons); numbers are Inter `tabular-nums`, the
    runner's clock too (no mono face is loaded); a name is never cut inside a word — short forms cut
    at a word with "…", headings and dialogs show the whole name, and a count keeps its unit on its
    line ("12 Q", "29 questions", "5 Dec"); one filled purple button per screen; the pinned bars
    hold the receipt and the buttons only, and notices (thin, nothing matches, limits) sit in the
    page body; a parent whose count includes questions with no approved topic says so ("{n} more
    here have no topic yet. Tick the whole {chapter|subject} to include them.") and is fully ticked
    only when ticked itself. The copy changes this brought are in sections 4.12, 5 and 7.
16. **Sections can be shaped by hand** (the owner asked for it on 2026-12-05, after the first
    hand-over). **Section 11 is the specification** and overrides the sections part of 3.9, all of
    4.7, point 3 of 4.8 and the "hand-made sections" line of section 10: a section may mix topics
    from different subjects, a student may group topics as they like, merge subjects into one
    section, and add, delete and reorder sections.
17. **Easy to understand comes first** (the owner, 2026-12-05: "the UI should be decreasing the
    cognitive load … everything should be self-explanatory"). **Section 12** is the list of rules
    every screen keeps and the words they changed; it wins over any earlier text, wireframe or
    copy that conflicts with it. Section 11 was rewritten under it the same day: one verb (Move),
    and everything picked always stays in the test.
18. **The hostile review (2026-12-05, evening)** walked the whole after five engineers changed it
    that afternoon. What it settled is in 11.8 (sections: the test keeps its size through every
    operation, the admin's limits hold, a section with every question left out is skipped, two
    exams' merged rows, a card that only gave something away keeps its name) and in 12's table
    (the same count is "correct" on every screen, "Try 2", "a timer for each section"). The
    wireframes and the copy deck (section 7) were brought to the code as built.
19. **Two steps, not three (2026-12-10).** The owner asked for the whole flow to be made "as simple
    as possible", with the least to think about, and with everything that was possible still
    possible. Only screens changed: nothing sent to or read from the server is different. The
    builder is now **Topics → Your test**.
    - **The question list is a side trip, not a step.** Nobody has to walk through it. It opens
      from Your test ("See the 137 questions"), its one bar button is "Done", and it goes back to
      where it was opened from.
    - **The receipt is a line to read, not a button.** "Details ⌃", the "Your test" drawer and the
      1280 px rail are gone (`RecipeList.tsx` is deleted): they were a second place to edit the
      same choices. Everything they did has one home on the steps (3.8 is the table).
    - **Step 1's button is "Continue →" at every moment.** The count is in the receipt above it,
      and the next screen is the test itself, already set up.
    - **Your test shows what everyone decides** — Topics, How many, Time, Mode. What few change
      (Split into sections, Name) is under **More options**, which opens by itself when the test
      already has sections or a name of the student's own, and then stays open until closed.
    - **Time is one row** of three choices ("25 min suggested" · "Set my own" · "No timer");
      **Mode is two cards side by side** from 340 px.
    - **The hub's start block** is one heading ("Start a new test"), one line, the bank's fact as
      a plain line, the button and the ready-made tests: no badge, no boxed fact, no ①②③. "Build
      a test" skips the exam screen once the student's exam is known.
    Sections 1, 2, 3.1–3.9, 4.9, 4.12, 5, 6, 7 and 12 below were brought to the code the same day.
    Where older text further down still says "Set up" it means Your test (the screen's name in
    the URL and the code is still `setup`), and "Start fast" means the ready-made tests.
20. **A second way in: "Create custom test with AI" (2026-12-11).** The hub's start block gains one
    more button, under Build a test, and a window that opens over the hub. The student types the
    test they want in their own words (English, Hinglish, Hindi); the window turns it into the
    builder's own choices, asks only for what is missing, and "See your test →" opens **Your test**
    already filled. It writes no questions and is not a chat bot, and says both on its first
    screen. **Section 13 is the specification.** Nothing in the builder changed except that it can
    be opened already filled (`?ask=1`, 13.7) and that the "Started a new test" toast's Undo (Quick 10's
    too) now acts only while that replace is still the last change, the toast closing once it is not; the hub's block is unchanged when the button is
    not there. The words and the module shapes are in `docs/custom-tests-ask.md` sections 11 and
    14; the reasons are in `docs/custom-tests-ask-plan.md`.

---

Skeleton: **Wizard** (ranked first by the craft and builder judges, a close second by the first-time-student judge). From
**Coach**: two "Start fast" shortcuts that fill the builder and open it on its last step (Your test), the visible "Everything" row, "Undo that",
Share on the result, the slow-network line, create + start in one call. From **Composer**: idempotent create, pins that survive
scope changes, the honest section clock, stable list order, draft restore, the all-gone state, AA amber. Read with
`docs/custom-tests-plan.md` sections 1–6.

Examples: today's bank (SSC MTS, 7 papers, 630 Q: Maths 138, Reasoning 137, GA 168, English 169, 18 untagged); chapters, topics,
"2024" and other exams are illustrative. 360 px wireframes are 38 characters wide inside the frame.

## 1. The design, and the principles

The builder is two numbered steps: **Topics → Your test** (amendment 19; it was three, Choose → Questions → Set up, until
2026-12-10). Each screen asks one question in its heading with a sensible answer already filled in, and one purple button in
the thumb zone moves on ("Continue →", then "Start test"). Above it the **test bar** is a receipt: one line that always says
what is being built, in the student's words ("Reasoning · 137 questions"). It is read, not tapped: every part of it is changed
on the step where it was chosen. The questions themselves are one tap from Your test ("See the 137 questions"), for the student
who wants to look, always include one or leave one out. Depth (chapters, topics, filters, the question list, sections, section
timers, the name) sits one level below the simple choice it refines. For speed, the hub's **ready-made tests** (Quick 10, or one
subject) fill the same builder and open it on Your test: a first test is three taps away, and the full path is one "Change" or
"See the questions" away. Taking the test is the mock simulator's CBT screen with the palette in the bottom bar; the result
leads with correct, wrong and skipped.

1. **One question per screen, already answered.** A default is always selected; the primary works at once.
2. **The button says what happens; the receipt above it carries the number.** "Continue →" under "Reasoning · 137 questions",
   "Start test" under "25 questions · 25 min · Exam mode". Never a bare "Next" with nothing beside it.
3. **The bar is a receipt, not a control panel.** It shows the test; it holds no setting, and opens nothing.
4. **Shortcuts fill the builder; they never replace it.** A ready-made row is a filled-in draft on Your test: same URL, same
   screens, every line one tap from its control.
5. **Never offer a zero, never lose a choice.** Every option shows its yield; zero is not shown; a thin bank names its cause and
   the nearest wider choice. Pins, ticks and drafts survive Back, reloads, scope changes and dropped connections.
6. **Nothing moves under the thumb.** Rows never reorder; removed rows leave a stub; bar, primary, timer and palette tiles never
   shift; the hub never reshuffles its starting points.
7. **The house, not a new language.** ExamIntro's step frame, the library's tabs and cards, the simulator's runner, shadcn
   primitives. No drag, no nested sheets, no motion library.

## 2. Routes and the journey

| Route | Screen |
|---|---|
| `/custom-tests` | Hub (library header and tab row, Custom selected) |
| `/custom-tests/new?step=exam\|choose\|questions\|setup` | Builder; screen in the URL, draft in localStorage. `exam` and `choose` are step 1 (Topics); `setup` is step 2 (Your test) and `questions` is its side trip, the question list |
| `…/new?step=setup&quick=quick10` / `&quick=subject:<key>` | Builder prefilled by Start fast (`quick` removed with `replace`) |
| `…/new?step=setup&from=<testId>` | Builder prefilled from a saved test's topics and settings ("New questions") |
| `/custom-tests/:testId` | Test page |
| `/custom-tests/:testId/attempt/:attemptId` | Runner |
| `/custom-tests/result/:attemptId` | Result and review |
| `/custom-tests/s/:code` | Share landing (anon allowed) |

All lazy, `noindex`, `/custom-tests` disallowed in `public/robots.txt`. The library tab row gains "Custom Tests" (≥ 400 px) /
"Custom" (< 400 px).

**Journey.** Hub → build (the two steps, or a ready-made test) → CBT runner → result ("Practise my N wrong") → back to the
hub, where Continue and Your mistakes sit *above* the unchanged starting points. Share: test page or result → WhatsApp.

| Path from the library tab to question 1 | Taps | Sequence |
|---|---|---|
| Ready-made, one subject | **3** | Custom tab → "Reasoning Ability and Problem Solving" (25 questions · 25 min) → Start test |
| Ready-made, Quick 10 | **3** | Custom tab → "Quick 10" → Start test |
| Build, one subject | **5** | Custom tab → Build a test → tick Reasoning → Continue → Start test |
| Build, whole syllabus | **4** | as above, no tick |
| Day 2, new questions for a saved test | 3 | Custom tab → "New questions" → Start test |

With several categories the exam is asked once and remembered (+1 tap the first time): the answer on the exam screen (one exam
ticked) or on the hub's chip is kept on the phone (`ct-hub-cat`), and "Build a test" then opens straight on the topics.

## 3. Screens

`[ X ]` primary purple `h-12 rounded-xl` · `( X )` outline button or chip · `☐ ☑ ▣` off/on/mixed · `▓` pinned bar (`bg-card
border-t shadow-lg`, bottom safe-area padding). Gutter 16 px at every width. Builder content max 720 px; hub `max-w-7xl`.

### 3.1 Hub — first visit (`/custom-tests`)

```
┌──────────────────────────────────────┐
│ ‹ Back to Home                       │
│ Exam Library                         │
│┌───────────┬───────────┬───────────┐ │ segmented, flex-1, h-11
││Mock Exams │Live Exams │▌Custom   ▐│ │
│└───────────┴───────────┴───────────┘ │
│                     (Join with code) │ own line < 400 px
│ Start a new test                     │ Jakarta 22/28 bold
│ Pick the topics, how many questions  │ one muted line
│ and how long.                        │
│ 630 questions from 7 SSC MTS papers  │ a plain line, tabular digits
│ [         Build a test  →          ] │
│ ( ✦ Create custom test with AI     ) │ only when it is on (13.2)
│ Type what you want. The AI finds     │ one muted line
│ questions from papers already on     │
│ MockSetu.                            │
│ READY-MADE TESTS · SSC MTS           │
│ ┌──────────────────────────────────┐ │ each row one target,
│ │ Quick 10                       › │ │ min-h 56, divided
│ │ 10 mixed questions · see each    │ │
│ │ answer as you go                 │ │
│ │ Numerical and Mathematical     › │ │
│ │ Ability                          │ │
│ │ 25 questions · 25 min            │ │ the test the row opens
│ │ (Reasoning, GA, English rows …)  │ │
│ └──────────────────────────────────┘ │
│ No ranks, no marks — just right and  │
│ wrong.                               │
```

- **Tab row.** < 400 px: "Mock Exams" | "Live Exams" | "Custom", equal widths, h-11, and "Join with code" on its own
  right-aligned line. ≥ 400 px: "Mock Exams" | "My Live Exams" | "Custom Tests", Join on the same line as today. One
  `LibraryTabs` component in the library and the hub; Mock/Live navigate to the library tab.
- **The start block is the same on every visit**: the heading "Start a new test", the line "Pick the topics, how many
  questions and how long.", the fact, the button, the ready-made tests. No badge above the heading, no box round the fact and
  no numbered ①②③ to read first (amendment 19): the builder is two screens and explains itself.
- **"Create custom test with AI"** is a second button directly under Build a test, with one muted line under it. It is there
  only when the admin has switched it on for this student, and it is never filled purple (13.2). The block's order is
  heading → line → fact → Build a test → Create custom test with AI → ready-made tests; with the button absent the block is
  exactly what is drawn here without it.
- **The fact** is one plain line. One category: "{q} questions from {p} {category} papers". Several: "{q} questions from {p}
  papers in {e} exams" ("12,480 questions from 140 papers in 22 exams"). **Build a test** → `/custom-tests/new` with the hub
  chip's category: step `choose` when the bank has one category or the student's exam is known (the chip was used, or the
  builder's exam screen remembered one exam — both write `ct-hub-cat`), else step `exam`.
- **Start fast** (on screen "READY-MADE TESTS", UX 12). One category: label "READY-MADE TESTS · {category}". Several: "READY-MADE
  TESTS IN" + chip "(SSC MTS ▾)" opening the exam
  picker drawer (single select, grouped by exam group, "Search exams" field when > 12 categories). Default: last used
  (localStorage `ct-hub-cat`), else most questions.
  - "Quick 10" row when the category has ≥ 10 questions → `?step=setup&quick=quick10`.
  - Subject rows: level-2 rows of `custom_test_tree({categories:[cat], language})` with `n ≥ 10`, tree order, first 4; if more,
    a fifth row "Choose from all {n} subjects ›" → `?step=choose`. Each → `?step=setup&quick=subject:<key>` and says the test it
    makes: "{N} questions · {m} min" (25, or all there are, at the exam's pace). Hidden for guests. Same query
    key as the builder's tree, so going on to build costs no extra call.
- **768:** the ready-made rows a 2-column grid. **From 1024:** left 5/12 (heading to button), right 7/12 (the ready-made
  tests).

### 3.2 Hub — returning

```
│ ┌ CONTINUE ────────────────────────┐ │ only with an open attempt
│ │ SSC MTS · Reasoning · 25 Q       │ │
│ │ 12 of 25 answered · 14:02 left   │ │ tabular digits, ticks
│ │                     [ Resume → ] │ │
│ └──────────────────────────────────┘ │
│ ┌ YOUR MISTAKES ───────────────────┐ │ rule in 4.11
│ │ 5 wrong in SSC MTS · Reasoning · │ │
│ │ 25 Q (3 Dec)                     │ │
│ │           ( Practise my 5 wrong )│ │
│ └──────────────────────────────────┘ │
│ (Start block, exactly as 3.1)        │
│ My custom tests · 6                  │
│ ┌──────────────────────────────────┐ │
│ │ SSC MTS · Percentage, Ratio ·    │ │ name, 2 lines max
│ │ 25 Q                         ⋯   │ │ ⋯ Share/Rename/Delete
│ │ Exam mode · 25 min · taken 2 times│ │
│ │ Last try: 17 of 25 correct ·     │ │
│ │ Tue 2 Dec                        │ │
│ │ (Same questions   (New questions)│ │ two equal outline
│ │  again)                          │ │ buttons, min-h 44
│ └──────────────────────────────────┘ │
```

- **Order never changes:** Continue → Your mistakes → Start block → My custom tests. New cards appear only above the Start
  block; Quick 10 and subject rows keep their size and order.
- **Test card.** Tap outside buttons → test page. Buttons: untaken `[Start test]`; open attempt `[Resume]`; taken "Same
  questions again" (`custom_test_start`) + "New questions" (`?step=setup&from=<id>`). A shared copy's name starts "From Rahul
  ·". Some gone: badge "23 of 25 available". All gone: badge "No questions left", buttons "(New questions)" "(Delete)".
- **List.** Most recent activity first; 10 shown, "(Show all {n} tests)" reveals the rest (client-side). At ≥ 90 saved the heading
  reads "My custom tests · 96 of 100".
- **768:** cards 2 columns, Continue and Mistakes side by side. **1280:** 3 columns, Start block as 3.1.

### 3.3 Builder frame

```
│ ✕  (SSC MTS ▾)      Step 1 of 2      │ h-14; ✕ asks (4.9)
│ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬  ▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭ │ progress; body scrolls
├▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓┤
│ Reasoning · 137 questions            │ the receipt: a line to read
│ [ ‹ Back ]  [ Continue  →          ] │ Back with its word, primary flex-1
```

- **Two steps, the same at every width:** 1 "Topics", 2 "Your test". ≥ 400 px the header names the screen that is up: "Step 1
  of 2 · Topics". The exam screen (3.4) is the first screen of step 1 ("Step 1 of 2 · Exam") and the question list (3.7) is a
  side trip from step 2 ("Step 2 of 2 · Questions"), so both keep their step's number and only the name beside it changes. The
  progress is a `nav` of the two steps.
- **The bar** is the receipt and the buttons, nothing else, outside the scrolling body (the body ends where the bar begins).
  The receipt is a paragraph, not a button: nothing opens from it (amendment 19; 3.8 says where "Your test" went). It wraps to
  two balanced lines rather than being cut. Back carries its word ("‹ Back", never a bare chevron). Where there is no Back —
  the first screen, and the question list, whose "Done" is the way back — the primary takes the whole row.
- **Exam chip:** static text with one category; with several it goes to the exam screen.
- **Start over** is a quiet link at the foot of both steps (not on the exam screen or the question list), shown once there is
  something to start over from. It asks first — "Start over? Everything you picked and set for this test will be cleared."
  (Cancel) [Start over] — then the body scrolls to the top, where "Started a new test · (Undo)" sits for 6 s.
- **768:** receipt and buttons on one line. **Every width:** one 720 px column. There is no side rail at 1280 (it was a
  second copy of the bar and of the step).

### 3.4 Step 1 · Which exam? (only when the bank has more than one category)

```
│ Which exam are you preparing for?    │
│ (SSC 1,132 Q)(Banking 2,140 Q)(Ra… → │ groups, h-11, scroll-x
│ ☑ SSC MTS                     630 Q  │ whole row ticks, h-14
│   7 papers                           │ (more rows alike)
│ Tick more than one to mix them.      │
│ Questions in  (●English)(○Hindi)     │ only if > 1 shared language
├▓ SSC MTS · 630 questions            ▓┤
│▓ [ Choose topics  →               ] ▓│ no Back: the first screen
```

Only groups and categories with questions. "Search exams" above the list when a group has > 12 categories. Another group's
category → AlertDialog (4.3). **768/1280:** 2/3-column grid of checkbox cards. When exactly one exam is ticked, "Choose topics
→" also remembers it for the hub (`ct-hub-cat`): the hub's chip shows it and "Build a test" skips this screen next time. The
header's exam chip is the way back here from any later screen.

### 3.5 Step 1 · What do you want to practise? (the tree)

```
│ What do you want to practise?        │
│ Tick what you want, or keep          │ one line, said once
│ Everything.                          │
│ ┌ 🔍 Search topics      ┐ (⚙ Filters)│ one row, h-11, sticky
│ Questions in (●English)(○Hindi)      │ only if exam step skipped
│ ☑ Everything in SSC MTS        630 Q │
│ ☐ Numerical and Mathematical   138 Q │ the whole line ticks
│   Ability                            │
│   (Show 2 chapters ⌄)                │ its own button: opens
│ ☐ Reasoning Ability and        137 Q │
│   Problem Solving                    │
│   (Show 3 chapters ⌄)                │
│ ☐ General Awareness · English …      │ (two more rows alike)
│ Everything includes 18 questions     │ only if untagged > 0
│ that have no topic yet.              │
│ (↺ Start over)                       │ only once something is chosen
├▓ Everything in SSC MTS · 630 questions▓┤
│▓ [ Continue  →                    ] ▓│ + "‹ Back" with several exams
```
Opened, mixed, with a filter on:
```
│ ┌ 🔍 Search topics   ┐ (⚙ Filters · 1)│
│ (Year 2024 ✕)                        │ what is narrowing the counts
│ ▣ Reasoning Ability and  48 of 137 Q │ sticky under search
│   Problem Solving                    │
│   (Hide chapters ⌃)                  │
│   ▣ Verbal Reasoning    48 of 74 Q   │
│     (Hide topics ⌃)                  │
│      ☑ Analogy                  14 Q │ leaf: whole row ticks
│      ☐ Classification           12 Q │
│      ☑ Coding-Decoding          16 Q │
│   ☐ Non-verbal Reasoning        31 Q │
│     (Show 3 topics ⌄)                │
├▓ Reasoning (3 topics) · 48 questions ▓┤ (a third ticked topic is
│▓ · 1 filter                         ▓│  below the fold)
```

- **One rule for every row: tapping the row ticks it.** A row with something inside (subject, chapter) carries a second,
  separate purple button under its name that says what it does — "Show 3 chapters ⌄" / "Hide chapters ⌃", "Show 3 topics ⌄" /
  "Hide topics ⌃" — never a bare chevron (UX 12 rule 4), and never "the box ticks but the name opens" (two meanings for one
  row, which a first-timer had to discover). Every count carries its unit: "138 Q", "48 of 137 Q" (read out "questions").
- One subject open at a time; the open subject row is `position: sticky` under the search row. Indent 16 px a level. Names
  wrap, never truncate. Rows with `n = 0` are not rendered.
- **Search and Filters share one row**: the two ways to narrow what is on screen. The field's hint is "Search topics, e.g.
  Percentage" from 520 px and "Search topics" below it (room for the Filters button).
- **Search** (≥ 2 characters, 150 ms debounce, client-side over the loaded tree, case- and accent-blind, any level, max 50): the
  tree is replaced by "{n} matches" and a flat list of tick rows, each with its path muted under it ("Maths › Arithmetic").
  Clearing the field restores the tree as it was. No match: "No topic called "percnt". Try a shorter word."
- **A filter that is on is a chip under the row** ("Year 2024 ✕", "Not seen before ✕"; a list named "Filters that are on").
  One tap takes that filter off without opening the panel, leaves "Removed Year 2024 · (Undo)" for 6 s, and moves focus to
  the Filters button. The button counts them: "Filters · 2".
- **A ticked topic a filter has emptied** is no longer in the tree the server sends. It is kept at the foot of the tree,
  greyed, "0 with these filters", and can be unticked there; "Removed Mirror Images · (Undo)" then sits under the tree, where
  the row was.
- **One line under the heading**, at every visit: "Tick what you want, or keep Everything." (It was "Leave Everything ticked,
  or tick what you want. Tap a name to see its chapters and topics." — the second sentence explained an opener that now
  explains itself.)
- **The button is "Continue →"** at every moment (amendment 19): the receipt above it carries the count, and the next screen is
  Your test, already set up. **Start over** (3.3) sits at the foot once anything is chosen.
- One tree component and one 720 px column at every width.

### 3.6 Step 1 · Filters (vaul bottom drawer < 768; right Sheet 400 px ≥ 768)

```
│ Filters              (Clear all) (✕) │ visible Close
│ Where the questions come from        │
│ All 630 are from previous-year       │ one value → a sentence
│ papers.                              │
│ Year                                 │
│ (2024 · 90 Q)                        │ multi-select chips h-11
│ Picking a year leaves out 6 papers   │ only if some have no year
│ that have no year on them.           │
│ Papers                  All papers ⌄ │ inline Collapsible, not
│   ☐ SSC MTS 2024 Shift 1 · 90 Q      │ a second drawer
│ Question type                        │
│ All 630 are single choice.           │
│ Your history                         │
│ (●Any)(○Not seen before · 412)       │ radio chips
│ (○Got wrong before · 23)             │
│ [      Done · 137 questions        ] │ closes; live count
```

Every value shows its yield under the other filters; zero values hidden; one-value facets are sentences. Filters apply as tapped
(tree refetch, 300 ms debounce); the button only closes. Papers: year desc then name; "Search papers" when > 20. History row
hidden when both counts are 0. The panel opens from the "Filters" button beside the search field (read out "Filters: year,
paper and more"); with filters on the button reads "Filters · 2" (read out "Filters, 2 on"), each one is a chip under the row
(3.5), and the receipt adds "· 2 filters".

### 3.7 The question list · Here are your questions (a side trip from Your test)

Not a step (amendment 19). It opens from Your test's "See the 137 questions" (3.9), keeps step 2's number in the header
("Step 2 of 2 · Questions"), and has one bar button, **Done**, which goes back to where it was opened from — every tap on the
list has already been applied, so there is nothing to confirm and no Back beside it. A student who never opens it loses
nothing: the test picks at random from all of them.

```
│ Here are your 137 questions          │
│ We'll pick 25 at random. To be sure  │
│ of a question, tap Always include;   │
│ to skip one, tap Leave out.          │
│ (All 137)(Always included 2)         │ shown once something is
│ (Left out 1)                         │ in them; wrap on a phone
│ ┌──────────────────────────────────┐ │
│ │21 If MOUSE is written as  │📌     │ │ 2-line preview, maths
│ │   PRUQC, how is HOUSE…    │Always│ │ rendered; two 60 px
│ │   Coding-Decoding ·       │incl… │ │ actions, icon + two
│ │   MTS 2024 · Q 31         │⊖Leave│ │ short lines of words
│ │                           │ out  │ │
│ │▌22 Select the number that will   │ │ purple rail, filled pin,
│ │▌  come next: 3, 8, 15, 24, ?     │ │ word "Always included"
│ │▌  Series · Paper 3 · Q 12        │ │
│ │ 23 Left out · Analogy     (Undo) │ │ 32 px stub
│ └──────────────────────────────────┘ │
│ (‹ Prev)   Page 2 of 7   (Next ›)    │ label opens page picker
├▓ 136 questions · 2 always included  ▓┤
│▓ · 1 left out                       ▓│
│▓ [ Done                           ] ▓│ back to Your test
```

- **Opened row** (tap the text; one open at a time; grows in place): full text; passage collapsed as "Passage · 64 words
  (Show)"; figures lazy-loaded in a box of their real ratio; options (A)–(D), never the key; path "Reasoning › Logical Reasoning
  › Statement and Conclusion"; "From SSC MTS Paper 6 · Q 44"; a 50/50 pair "(📌 Always include)(⊖ Leave out)" h-11; "(Close ⌃)".
- Rows numbered in the server's stable order (page 2 = 21–40); "Q 44" is the source number. A page change scrolls to the list
  top and focuses the first row. "Page 2 of 7" opens a Popover "Go to page [ 5 ] (Go)".
- **Always included view** (`p_ids`, pin order, 20 a page): "These are always in your test." Each row keeps the same pressed
  toggle "Always included" (no separate "Unpin", UX 12 rule 2); one outside the current picks is labelled "Outside your topics
  — still in your test"; a question that is gone has "(Take off this list)". Empty: "None yet. Tap Always include on a question
  you must have." **Left out view:** "These won't be in your test." Rows "(Put back)"; "(Put all back)" at top. Empty: "None
  left out."
- **Always included outside the picks** (≥ 1): a notice at the top of this list, and an amber strip at the foot of the Topics
  card on Your test (3.9): "2 questions you chose to always include are outside your topics. They're still in your test. (See
  them)" → this list's Always included view (`?view=pinned`), where each such row is labelled "Outside your topics — still in
  your test".
- **Capped**: the line under the heading becomes "Showing the first 2,000 of 12,480. Your test still picks from all 12,480.";
  the pager stops at page 100.
- **768:** 3-line previews, labelled actions on the right. **1280:** the same 720 px column; ↑/↓ move between rows, Enter
  opens, P pins, X removes.

### 3.8 Where the "Your test" drawer went (removed 2026-12-10)

Until amendment 19 the receipt was a button: it (or "Details ⌃" beside it) opened a drawer called "Your test", a 360 px rail
at 1280, that listed the exam, each ticked part, each filter, the always-included and left-out counts and the size, with a
"✕ Remove" on each and "Start over" at its foot. It was a second place to edit what the steps already edit, behind a control a
first-timer did not know to tap, and it gave the name "Your test" to two different things. It is gone (`RecipeList.tsx` is
deleted). **Nothing it did was removed**; each thing has one home, where the student already is:

| What the drawer did | Where it is done now |
|---|---|
| Exam · (Change) | The exam chip in the header, on every screen after the exam screen (3.3) |
| A ticked part · (✕ Remove) | Untick it in the tree, where it was ticked (3.5). "Everything" unticks all of them at once ("Cleared your picks · (Undo)") |
| A ticked topic a filter has emptied · (✕ Remove) | Its greyed row at the foot of the tree, "0 with these filters": untick it there, "Removed {topic} · (Undo)" under the tree (3.5) |
| A filter · (✕ Remove) | Its chip under the search row: one tap, "Removed Year 2024 · (Undo)" (3.5); or the Filters panel, as before (3.6) |
| "2 always included · 1 left out" · (View) | The Topics card on Your test says it under "See the 137 questions", which opens the list; the list's own chips (All · Always included · Left out) switch the view (3.7, 3.9) |
| The "outside your topics" notice · (See them) | The amber strip on the Topics card of Your test, and the top of the question list (3.7, 3.9) |
| Size · "40 questions · 40 min · Exam mode" | The receipt on Your test says exactly this, above Start test (4.12) |
| (Start over) | A quiet link at the foot of both steps; it asks first and has Undo (3.3) |

Each removal still runs the invalidation rule (4.8) and still leaves its 6 s Undo.

### 3.9 Step 2 · Your test is ready

```
│ Your test is ready                   │ a default, not a form
│ Start now, or change anything first. │
│ ┌──────────────────────────────────┐ │ the Topics card
│ │ TOPICS                   (Change)│ │ → the Topics step
│ │ Reasoning Ability and Problem    │ │ + " · Year 2024" when a
│ │ Solving                          │ │   filter is on
│ ├──────────────────────────────────┤ │
│ │ See the 137 questions          › │ │ → the question list (3.7)
│ │ Always include or leave out any  │ │ once used there:
│ │ question.                        │ │ "2 always included · 1 left out"
│ └──────────────────────────────────┘ │
│ How many questions                   │
│  [ − ] [ 25 ] [ + ] of 137 available │ 48 px; what the number is out of
│  (10)(●25)(50)(100)(All 137)         │ chips in bounds only
│ Time                                 │
│ ┌──────────┬────────────┬──────────┐ │ one row: three radios drawn
│ │● 25 min  │ Set my own │ No timer │ │ as a switch
│ │ suggested│            │          │ │
│ └──────────┴────────────┴──────────┘ │
│ About 1 min a question, the pace of  │ the reason, under the row
│ the real SSC MTS.                    │
│ Mode                                 │
│ ┌● Exam mode ────┐┌○ Practice mode ┐ │ radio cards, side by side
│ │Answers at the  ││See the answer  │ │ from 340 px
│ │end, like the   ││right after each│ │
│ └real exam.──────┘└question.───────┘ │
│ ──────────────────────────────────── │
│ More options                 Show ⌄  │ closed until asked for,
│ Split into sections · Name your test │ or already used
│ (↺ Start over)                       │ only once something is chosen
├▓ 25 questions · 25 min · Exam mode  ▓┤
│▓ 3 new tests left today             ▓│ only when left ≤ 5
│▓ [ ‹ Back ]  [ Start test         ] ▓│
```
More options, opened:
```
│ More options                 Hide ⌃  │
│ Split into sections · Name your test │
│ Split into sections          [  ○ ]  │ the whole row is the switch
│ Like the real exam: each section has │ or the disabled reason
│ its own questions.                   │
│ Name  SSC MTS · Reasoning · 25 Q     │ 1–80
│                            (Rename)  │ a word, not a pencil
```

- **The screen is about one phone screen long**, and Start works the moment it opens: every value is already filled in. What
  everyone decides — which topics, how many, how long, which mode — is on the screen; what few change (sections, the name) is
  one tap away under **More options**.
- **The Topics card** says the picks in words ("Everything in SSC MTS", "Reasoning Ability and Problem Solving, Percentage",
  "Numerical and Mathematical Ability (3 topics)") with any filter after them (" · Year 2024"), and "Change" goes to the
  Topics step. Its second row, "See the {n} questions", opens the question list; the line under it says what the list is for
  ("Always include or leave out any question.") until the student has used it, and then what they did there ("2 always
  included · 1 left out"). With an always-included question outside the picks, an amber strip closes the card: "2 questions
  you chose to always include are outside your topics. They're still in your test. (See them)".
- **How many**: the number and what it is out of on one line, "25 of 137 available". The always-included count is not
  repeated here (it is on the Topics card, two lines up); a number typed under it is refused with its reason, "You chose to
  always include 3, so at least 3."
- **Time**: "Set my own" reveals "[ − ] [ 25 ] min [ + ]" under the row (4.6); "No timer" hides minutes. The reason line
  ("About 1 min a question, the pace of the real SSC MTS.") shows only while the suggested time is the choice.
- **More options** is a button that says what is inside ("Split into sections · Name your test"; with sections on, "Split
  into 3 sections · Name your test" — the number of sections that will be sent, the bar's own count) and what a tap does
  ("Show" / "Hide"). It opens by itself when it already holds something of the student's — sections on, or a name of their
  own — and then stays open until they close it: sections that switch themselves off (one section left) must not fold the
  block away together with the sentence that says so and its Undo.
- From a ready-made row the screen is identical; Topics names the choice ("Everything in SSC MTS" for Quick 10). From "New
  questions", one muted line under the picks: "We'll avoid the 25 questions you have had before where we can." When the topics cannot give a
  whole test of questions the student did not have in it, that line says how many can be new instead: "Only 3 of these 25
  will be new — your topics hold 28." (none: "None of these 7 will be new — your topics hold 7."). Not said when it cannot
  be known (a history filter on, or the old test's questions could not be looked up). With sections it counts what each
  section can give and drops the topics' total, which is not the reason there: "Only 5 of these 12 will be new." (2026-12-06,
  R4). "Had" means the questions of this test and of the tests it was itself built again from by "New questions" (up to four
  back, at most 100 questions), so a third "New questions" does not hand back the first test's questions while some were
  never had.
- **Start test** → "Building your test…" with a 16 px spinner, same size, disabled; nothing covers the screen (4.10). **768:**
  How many and Time side by side, Mode under them; the same 720 px column at 1280.

Sections on: **section 11.2 is the editor** (cards that list what each section holds, one verb Move, Add a section, the card's
⋯ menu, "Timer: One for the whole test / One for each section"); it sits under More options, which is then open. This
screen's part of it: How many reads "40 · set by your sections" (read-only, no chips). With "One for each section", the Time
row's "suggested / Set my own" pair is replaced by the one choice "40 min in total", with "Each section has its own timer."
under the row; "No timer" stays selectable, and while it is chosen the Timer radios are hidden (a choice of timer with no
timer would do nothing).

### 3.10 Test page (`/custom-tests/:testId`)

```
│ ‹ My custom tests                    │
│ SSC MTS · Reasoning · 25 Q           │ Rename is in ⋯
│ 25 questions · 25 min · Exam mode    │
│ Answers at the end, like the real    │ what the mode means
│ exam.                                │
│ Reasoning Ability and Problem Solving│
│ Built Tue 2 Dec · English            │
│ ⚠ 2 of 25 questions are no longer    │ amber notice, if missing
│ available — their paper was removed. │
│ You'll get 23.                       │
│ [ Same questions again →           ] │
│   The exact questions you had, in a  │ some gone: "The 23 you
│   new order.                         │ still have, …"
│ ( New questions )                    │
│   Same topics and settings, different│
│   questions.                         │
│ (Share)  (Change mode or time)  (⋯)  │ ⋯ Rename, Stop sharing,
│ Your results                         │   Delete
│  Try 2 · Today                     › │ → result
│  ✓ 17 correct ✗ 5 wrong – 3 skipped  │
│  took 21:40                          │
│ What's in it                         │
│  Coding-Decoding 6 Q · Series 7 Q ·  │
│  +5 more                             │
```

Untaken: primary "Start test". Open attempt: "Resume · 12 of 25 answered · 14:02 left" (25 is what the runner will ask: a
question whose paper was taken down is not counted, here, on the hub's card and on Continue). "Change mode or time" opens a Dialog
("Choose how this test runs the next time you take it.") with 3.9's Mode cards and Time control — and, for a test of two or
more sections, "Timer: One for the whole test / One for each section" — (Cancel) [Save] → `custom_test_update`. All gone: below
the meta only "None of this test's questions are available any more — their papers were removed." [New questions] (Delete);
results stay listed.
**768/1280:** details and actions 5/12, results and contents 7/12.

### 3.11 Share landing (`/custom-tests/s/:code`)

```
│               MockSetu               │
│ Rahul shared a test with you         │
│ ┌──────────────────────────────────┐ │
│ │ SSC MTS · Mixed · 50 Q           │ │
│ │ 50 questions · 50 min · Exam mode│ │ or "a timer for each
│ │ Answers at the end, like the real│ │ section"
│ │ exam.                            │ │
│ │ Maths 13 Q · Reasoning 12 Q ·    │ │ the sharer's sections in
│ │ GA 13 Q · English 12 Q           │ │ their order, else exams
│ │ From real SSC MTS papers         │ │
│ └──────────────────────────────────┘ │
│ Rahul won't see your answers or your │
│ result.                              │
│ [  Add to my tests & start  →     ]  │ guest: "Log in to take it"
│ (Build your own test instead)        │
```

Never a question. Guest → login → back here with the button in view (no auto-accept). The same link twice opens the same copy.
The owner opening their own link: "This is your test." [Open it]. Sharing paused: "Sharing is paused right now." with "Shared
tests can't be opened for now. You can still build your own from real exam papers." **768/1280:** centred 480 px.

### 3.12 Runner — Exam mode

```
│ SSC MTS · Reasoning · 25 Q ⏱ 24:13   │ tabular; amber <5:00,
│                                left  │ red <1:00; "in this
│                                      │ section" with a timer each
│ Offline · answers kept on this phone │ chip, only when offline
│ (Maths 12/20)(Reasoning 🔒)(GA…) →   │ sections only, scroll-x
├──────────────────────────────────────┤
│ Q 13 of 25 · Single choice           │
│     (‹ Prev)(⚑ Mark for review)      │ 44 px each
│ If MOUSE is written as PRUQC, how is │
│ HOUSE written in that code?          │
│ ( ) KRWUH                            │ option rows min-h 52
│ (●) KRXVH  …                         │
├──────────────────────────────────────┤
│ (Clear) (▦ Questions)[ Save & Next ] │ thumb bar, safe area;
│                                      │ a word under each icon
```

- **Section tabs**: scrolling row with the simulator's `SectionTabs` look, "Name answered/total", active tab scrolled into view.
  Timing `none`/`total`: all tappable. Timing `sections`: finished tabs 🔒 and disabled, later tabs dimmed and disabled; the
  timer shows the active section's clock.
- **Palette**: `Sheet side="bottom"` (max-h 80vh) below 1024 px, a fixed 320 px right column from 1024. Title "Question
  palette"; legend with counts (Answered green, Marked amber, Skipped purple, Not visited grey, house `status-*`); 44 × 44
  tiles, 6 columns, current section only; foot "Submit test", or "Finish section" with sectional timing before the last section.
  Under "Finish section" the foot holds a second, quieter button, **"Submit whole test"** (owner's ruling, 2026-12-09: with a
  timer for each section the test can be handed in from any section, not only the last). It is words alone, no box, 44 px
  tall: "Finish section" stays the button the foot is for. It opens the Submit dialog in its whole-test wording (3.14).
  Its Submit closes the sheet, then opens the dialog. On the last question it can reach the bar's primary says what it does:
  "Submit test" (or "Finish section"), never "Save & Next".
- Exam mode never shows the source while taking. **768:** options in 2 columns when all are ≤ 24 characters. **1280:**
  `max-w-7xl`, palette as the right column, as in the mock simulator.

### 3.13 Runner — Practice mode

One primary, one place, one size, three labels: **"Skip ›"** (nothing picked) → **"Check answer"** (an option picked) → **"Next
question ›"** (after the verdict); on the last question "Submit test" / "Finish section". Clear is disabled once a question is
checked. Until the first check, one line under the question: "Tap an answer, then Check answer to see if you're right."

```
│ ( ) KRWUH                            │
│ (✓) KRXVH                    Answer  │ green/10 + ✓ + word
│ (✗) JRXUH               Your answer  │ red border + ✗ + word
│ ┌──────────────────────────────────┐ │ role=status
│ │ ✗ Not this time — the answer is  │ │
│ │ (B) KRXVH.                       │ │
│ │ Coding-Decoding · MTS 2024 · Q 31│ │ topic · source
│ └──────────────────────────────────┘ │
│ (Clear) (▦ Questions)[Next question ›]│
```

Right: "✓ Correct. 4 of 6 right so far." **Checking:** the primary reads "Checking…", disabled; options lock. **No reply in 8 s,
or offline:** in place of the band, an amber band "Couldn't check — no connection. Your answer is saved." (Try again) (Next
question ›).
An unchecked answer stays answered (green tile, no ✓/✗) and is graded at submit. A checked tile shows ✓ or ✗ over its colour.

### 3.14 Runner — section change, submit, time up

- **Finish section** (AlertDialog): "Finish Numerical and Mathematical Ability? You answered 18 of 20. You can't come back to
  this section." (Keep going) [Finish section].
- **Section change** (full screen, after Finish or when a section clock ends; no auto-advance):
```
│ Maths is done and locked.            │ or "Time's up for Maths."
│ ✓ 18 answered · ⚑ 2 marked · – 2     │
│ ┌──────────────────────────────────┐ │
│ │ Next: 2 Reasoning Ability and    │ │
│ │ Problem Solving · 20 questions   │ │
│ │ Its timer has started: 19:51 left│ │ live, server deadline
│ └──────────────────────────────────┘ │
│ [   Go to Reasoning  →            ]  │
```
- **Submit** (AlertDialog): "Submit your test?" · "Answered 21" · "Not answered 3 (Go to them)" · "Marked for review 1 (Go to
  it)" · "You have 3:47 left." (omitted with no timer) · "You can't change answers after this." · (Keep going) [Submit test].
  "Go to …" closes the dialog and jumps to the first such question.
- **Submit whole test** (the same AlertDialog, from the palette's second button before the last section of a test with a
  timer for each section; owner's ruling, 2026-12-09): "Submit the whole test?" · then, first, an amber line saying what it
  costs: "You haven't opened Reasoning or GA yet. Their 5 questions will count as skipped." (one section: "You haven't opened
  GA yet. Its 2 questions will count as skipped."; three or more are counted, not listed: "You haven't opened the 3 sections
  after this one yet. Their 12 questions will count as skipped.") · the three counts, for the whole test · "You have 1:47 left
  in this section." (the time is this section's alone, and says so) · "You can't change answers after this." · (Keep going)
  [Submit whole test].
  - The names are the section tabs' short names, so she finds them on the row above. A section with no questions left (its
    papers were removed) is not named or counted.
  - The line is read out once: it leads the dialog's description, and the amber box is hidden from a screen reader.
  - The server takes the submit from any section; the questions of the sections never opened are graded as skipped. Nothing
    in the database changed for this.
  - If the section's timer ends while the dialog is open, the dialog closes and the section-change screen takes over: the
    dialog would be naming a section the timer has just opened.
  - In the last section, and with one timer or none, nothing is left unopened: there is one "Submit test" and the dialog's
    usual words. "whole" is only there to tell this button from "Finish section" beside it.
- **Time up:** full screen, not dismissable: "Time's up. Submitting your answers…" → result. Offline then: "Time's up. Answers
  saved before you lost connection will count. We'll finish as soon as you're back online." (Try again).

### 3.15 Result (`/custom-tests/result/:attemptId`)

```
│ ‹ My custom tests                    │
│ SSC MTS · Reasoning · 25 Q           │
│ Try 2                                │ the test page's word
│ ┌──────────┬──────────┬──────────┐   │
│ │  ✓ 17    │  ✗ 5     │  – 3     │   │ Jakarta 36 bold
│ │ Correct  │ Wrong    │ Skipped  │   │ green / red / grey
│ └──────────┴──────────┴──────────┘   │
│ 77% accuracy on the 22 you answered  │
│ Took 21:40 of 25:00 · about 52 s a   │
│ question                             │
│ ( Same questions again )             │
│   The exact questions you had, in a  │
│   new order.                         │
│ ( New questions )                    │
│   Same topics and settings, different│
│   questions.                         │
│ ( + Build another test )             │
│ Where it went wrong                  │ "By section" first, if any
│ Each topic in your test, most wrong  │
│ first.                               │
│ Coding-Decoding  ✓3 ✗3     ▓▓▓░░░    │ most wrong first
│ (Show all 7 topics ›)                │ after 5
│ Every question                       │
│ Tap a question to see the right      │
│ answer.                              │
│ (All 25)(Wrong 5)(Skipped 3)         │
│ (Correct 17)                         │
├▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓┤
│ (Share)     [ Practise my 5 wrong  ] │ pinned thumb bar
```

- Accuracy = correct ÷ (correct + wrong), rounded; none answered: "You didn't answer any questions." No timer: "Took 21:40 ·
  about 52 s a question". Seconds a question = time spent ÷ questions asked. "By section" lists the test's own sections — the
  student's names, in the order they were sat.
- **Practise my 5 wrong** opens a bottom drawer "Practise your mistakes": radio "(●) The 5 I got wrong" / "(○) The 8 I got wrong
  or skipped" (hidden when skipped = 0); Mode "(●Practice)(○Exam)" with the chosen mode's line under it; no name field (the
  test is named "Mistakes · SSC MTS · Reasoning · 4 Dec" and renamed from its own page); [Start test]. Wrong 0,
  skipped > 0: the bar reads "Practise my 3 skipped". Both 0: the bar holds (Share) [+ Build another test] and the in-flow Build
  another is dropped. Sharing off: no Share; the primary spans the bar. `unavailable > 0`: under the tiles "2 questions weren't
  asked — their paper was removed."
- **768:** accuracy becomes a fourth tile; actions in one row. **1280:** summary, actions and topics left (5/12, sticky); review
  right (7/12); the bar becomes an in-flow row.

### 3.16 Review (in the result)

```
│ │ Q 13  ✗ Wrong              58 s  │ │ collapsed: 2-line preview
│ │ If MOUSE is written as PRUQC…    │ │ tap: opens in place
│ │  (A) KRWUH   ✗ Your answer       │ │ red/10
│ │  (B) KRXVH   ✓ Answer            │ │ green/10
│ │ Coding-Decoding (MTS 2024 Q 31 ↗)│ │ → /exam/:id/intro
```

20 a page, same pager; zero filter chips hidden. Numeric: "Your answer 12 · Answer 15". Paper gone: no text, only "This
question's paper was removed by its creator. Your answer counted at the time."

## 4. Interaction rules

### 4.1 The draft (one object, one reducer)

`{v:1, categories[], language, nodes:Set, filters:{paper_types, years, papers, answer_types, history},
pins:[{id,node_id,type,year,exam_id,answer_type}], removed:[same], n, nTouched, time:{kind:'suggested'|'own'|'none', minutes},
mode, sections:null|{split:'subject'|'chapter', timing:'total'|'sections', list:[{key, name, nameTouched, count, minutes,
minutesTouched}]}, name, nameTouched, preferNot:[], quick, lastChange, clientToken}`. Counts, suggested time, receipt and name
are pure functions of draft + tree + bank. `clientToken` is a uuid made with the draft and replaced after a successful create.

### 4.2 Tree selection and count arithmetic

- **States** ☐/☑/▣. Ticking a node ticks its rendered descendants; unticking clears them. A parent is ☑ if all rendered children
  are, ▣ if some, ☐ if none. Tapping ▣ ticks all.
- **Stored as the minimal cover** (a fully ticked chapter is its own id) = `scope.nodes`; empty → `null`.
- **Everything row** is ☑ exactly when `nodes` is empty. Tapping it while ☐ clears every tick (stub "Cleared your picks ·
  (Undo)", 6 s). Tapping it while ☑ shows "Tick a subject below to narrow it down." for 3 s.
- **All subjects collapse:** when every level-2 row with `n > 0` under the current filters is ☑, the selection becomes empty.
  Re-evaluated after every tick and every tree refetch, so ticking all four gives 630, not 612.
- **Match** (no network): nodes empty → `tree.total` (untagged included); else Σ `n` over ticked leaves (tags are level 4 only,
  so the sum is exact). A ▣ parent shows "48 of 137".
- **In scope (client):** a pinned/removed question is in scope when its `node_id` is under a ticked node (or nodes are empty)
  and its stored type, year, exam_id and answer_type pass the filters. **History** the client cannot work out, so it asks
  (owner's ruling, 2026-12-09): while "Not seen before" or "Got wrong before" is on *and* she has questions always included
  or left out, one call (`ct_had_before`, contract 3.1) says which of those she has had and which she got wrong, and a
  question of hers the filter does not cover is out of scope like any other. Asked once for that list of questions, again
  when the list changes or a sitting is submitted; never with the filter off, never with none of hers. While the tree and
  that answer are being read — the first time, or both again after a sitting — the bar says "counting…" and no size is
  changed: a count made of one new answer and one old is a question out, and a size cut to it would stay cut. Where the
  answer cannot be had (the second SQL file not pasted, or the call failed) the count is made as it was before the function
  existed: a question of hers the filter does not cover counts as in scope, so the number can read a few low, rarely one
  high. The server is authoritative at create either way.
- **Can be drawn** = match − removed in scope + pins out of scope. It is the number in the receipt and buttons and the upper
  bound of N.
- **Tree fetch key** = `{categories, language, filters}` only, never nodes, pins or removals. 300 ms debounce, TanStack Query,
  `staleTime` 5 min. No per-tick request, ever.
- **A ticked node a filter empties** stays ticked, greyed, "0 with these filters", counts 0, and is named in the recipe: "Mirror
  Images — none with these filters".

### 4.3 Several categories and language

- One tree call for all ticked categories; rows merge by (level, merged parent key, `key`); `n` sums; ticking a merged row adds
  every underlying id. A row in one category only carries a muted tag "CGL only". Receipt: "SSC MTS"; "SSC MTS + CGL"; three or
  more "SSC MTS + 2 more".
- Unticking a category drops its node ids; its pins stay (out of scope, announced as in 3.7).
- Ticking a category in another group: AlertDialog "One exam group per test. Switch to Banking? Your SSC choices will be
  cleared." (Keep SSC) [Switch].
- Language = intersection of the ticked categories' `languages`; the "Questions in" control shows only when it has > 1 value
  (exam step, or under the step-1 heading when that step is skipped). Default English if present. A category sharing no language
  is refused inline: "SSC CGL has no English questions. Pick exams that share a language." Changing language clears pins and
  removals: stub "Your Always include and Leave out choices were cleared for Hindi · (Undo)".
- Pace with several categories: the largest `seconds_per_question` among those that have one.

### 4.4 Filters

As 3.6. Each facet's counts ignore its own selection; `years: [2024]` excludes papers with no year. Any filter change sets
`lastChange = {label:"Year 2024", undo}`.

### 4.5 Thin bank and nothing matches

- **Thin** = can be drawn 1–9 (Your test then offers only the "All 4" chip and suggests 4 min). Amber notice in the body, under
  the heading, on Topics and on Your test, naming the cause, offering at most two widenings with their yields:
  1. For each active filter, a "without it" count: one extra `custom_test_tree` call with that filter removed, made only in the
     thin or zero state, cached, at most one per active filter; Σ `n` over the current ticks. Offer the filter with the largest
     gain: "Only 4 questions with Year 2024. Without the year: 31." (Drop Year 2024).
  2. The parent of the narrowest ticked node: "Only 4 questions on Mirror Images so far. Add its chapter, Non-verbal Reasoning
     (31), for a fuller test." (Add chapter) — or "(Add subject)".
- **Zero** (reachable only through filters): in the list area or under the tree: "No questions match. Your last change — Year
  2024 — left nothing." (Undo that) (Clear filters). Receipt "No questions match these filters"; the primary becomes outline
  "Clear filters"; steps 2 and 3 are unreachable.

### 4.6 Number and time controls

- **N bounds:** min = max(1, pins); max = min(can be drawn, `limits.max_questions`). Default 25 clamped (Quick 10: 10); under 25
  available, all. **Chips:** 10, 25, 50, 100 inside the bounds, plus "All {n}" when can be drawn ≤ max.
- **`NumberField`**: − / + by 1; press-and-hold repeats every 120 ms after 400 ms, stopping on pointerup, pointercancel and
  blur; the number is a text field `inputmode="numeric" pattern="[0-9]*"`; on blur or Enter it clamps and says why for 4 s under
  it: "Only 48 questions — set to 48." / "100 is the most in one test." / "You chose to always include 3, so at least 3."
  Only digits get in. **A dot or a minus sign is dropped but said** (owner's ruling, 2026-12-06): typing 7.5 leaves 75 in the
  box, and "Whole numbers only." shows under it. That line has **no 4 s timer** — the number may not be the one the student
  meant, so it stays until the number in the box changes again (typed over, deleted, Escape, an arrow key, − or +, or the page
  setting another number). Typing on (the 5 of 7.5) keeps it; a clamp's reason shows over it for its 4 s, then the line is back.
  Letters, spaces and commas are still dropped without a word.
- **Always including one more when they already fill N** raises N by 1: "Your test is now 26 questions, to fit every question
  you always include." (4 s). At the max: refused, toast "Your test is full at 100 questions. Tap Always included on another
  question to make room."
- **Pace** `p` = category `seconds_per_question`; null → `p = 60` and no claim about the real exam.
- **Suggested minutes** = clamp(ceil(N × p ÷ 60), 1, `limits.max_minutes`): 25 Q → 25 min, 4 Q → 4 min. Reason: "About {pace} a
  question, the pace of the real {category}." (60 → "1 min", 36 → "36 s", 90 → "1½ min"); with no pace: "About 1 min a
  question."
- **Suggested** follows N. **Set my own** opens a minute `NumberField` at the current suggestion, step 1, 1..`max_minutes`,
  clamp "300 min is the most." Afterwards a change of N shows "At 50 questions the suggested time is 50 min. (Use 50 min)". **No
  timer** = `{kind:'none'}`. So 12 min = "Set my own", type 12.

### 4.7 Sections and sectional timing

**Section 11 is the specification of sections** (offered when, the app's first division, Move, Add, Remove, reorder, start
again, what is sent). What stays from this section:
- Everything + split: untagged leave the test: "18 questions with no topic can't go into a section, so they're left out." Can be
  drawn drops by that many. The same note counts a parent's no-topic questions that a division by chapter or topic leaves out.
- **Available per section** = its match − its left-out questions + the always-included questions it takes that its match does
  not count (one outside every section goes to section 1, the server's rule). Section min = max(1, what is always included in
  it). N is shared evenly when sections are switched on, each capped at its available, remainders to the earliest section
  with room. A floor that would push the test past `max_questions` is paid for by the biggest sections above their own floor
  (the server refuses more).
- **Name** 1–40 characters, cut at a word; emptied → the name its contents make. **Count** min..available; N = Σ counts ≤
  `max_questions` ("100 is the most in one test."). A section with every question left out has 0: its card says "Every
  question here is left out, so this section is skipped." and it is not sent; one section left is sent as a test without
  sections.
- **Timing:** "One for the whole test" → `{kind:'total'}` with 4.6 on N. "One for each section" → each section suggests
  clamp(ceil(count × p ÷ 60), 1, …) and follows its count until touched; if Σ exceeds `max_minutes`, untouched suggestions are
  scaled down proportionally (floor, min 1), and if clocks set by hand still leave it over (a section came in after them) the
  biggest clocks give a minute each until it fits. Total read-only.

### 4.8 Cross-step invalidation

On any change of categories, language, nodes or filters (Back to step 1, a filter's chip, an untick, Undo):
1. Recompute can be drawn; re-clamp N; if clamped, on Your test: "Only 48 questions now — set to 48."
2. Suggested time follows N; own time stays and shows the 4.6 hint.
3. Sections: **the student's own division follows 11.5** (what is no longer picked leaves; new picks are placed and said;
   one section left → off). The app's own division: same split kind → keep sections whose key (norm_key) survives with names,
   clamped counts and touched minutes; add new keys with an even share of the same total (taken one at a time from the biggest
   kept sections, so 25 stays 25; R1, 2026-12-06), said once: "English Language and Comprehension was added as Section 3."; a kept
   section that can no longer hold the count it showed (a topic was taken out) says so, as the student's own sections do:
   "Only 4 questions in Section 1 now — set to 4." (never a silent shrink; only when the count the card showed is known); drop the rest
   with "Section English Language and Comprehension was removed — it's no longer in your picks." Kind changed → rebuild,
   "Sections were rebuilt for your new picks." Fewer than 2 possible (the picks hold one topic) → off, "Sections are off — your
   picks now hold one topic."
4. Name follows if untouched. 5. Pins never drop; the 3.7 notice shows when any is out of scope. The one exception (R9,
   2026-12-06): an always-included question lives and dies with its exam — unticking the exam takes it out of the test, the exam
   step says "Your Always include choices from {exam} were cleared", and its Undo brings it back. A question left out is not
   touched: while its exam is unticked it leaves nothing out (not counted, not sent), and ticking the exam again keeps it
   out, as chosen. Its exam is written on the
   choice when it is made (with two exams ticked, from the tree it was listed under), so a filter that later hides its topic
   cannot lose it; and a question whose topic the tree no longer holds is placed by its subject in its own exam only — the
   server reads its real subject, so a subject of the same name in the other exam never holds it.

### 4.9 Draft persistence and guards

- localStorage `ct-draft-v1` = `{day: local YYYY-MM-DD, draft}`, written 300 ms after a change; every access in try/catch;
  without storage the builder works in memory. An earlier day's draft is discarded on read.
- A restored draft with any tick, filter, pin or removal shows above the heading: "Picked up where you left off: Reasoning.
  (Start over)". It names what was picked and carries no number: the bar under it does the counting ("Reasoning · 28
  questions" on Topics, "25 questions · 25 min" on Your test). Start over there clears it at once, with a 6 s (Undo) — the
  same word as the link at the foot of the step.
- `?step=questions|setup` with no valid categories → `replace` to the first step. `?quick=`/`?from=` replace the draft; if the
  old one had changes: toast "Started a new test. Your earlier choices were replaced. (Undo)" 6 s.
- ✕ with changes: AlertDialog "Leave without building? Your choices are kept on this phone for today." (Stay) [Leave]; else
  straight to the hub. A successful create clears the draft.
- **Back never walks forward.** Each screen remembers the one it was opened from. The bar's "‹ Back" and the question list's
  "Done" step back through the phone's own history when the entry behind is that screen, instead of pushing it again — so the
  phone's back button after "Done" does not reopen the list. Opened cold (a reload, a pasted link), "Done" goes to Your test.
- **Start over** (the link at the foot of both steps, 3.3) asks before it clears; ✕ does not clear anything.

### 4.10 Start (create + start in one call)

- `custom_test_create({…, client_token, allow_short:false, start:true})`; the button is disabled while pending; a network retry
  reuses the token.
- `ok` → runner, with the returned attempt seeded into the query cache.
- `too_few {available, per_section}`: shortfall ≤ 2 and ≤ 10 % of N → re-call at once with `allow_short:true` (same token),
  toast "We could only find 23 of your 25 questions, so your test has 23." Otherwise AlertDialog "We could only find 22 of
  your 25." with "You can start with these 22, or change your test." (one left: "this one") plus, with sections, one line each
  "Reasoning: 18 of 20." (Change my test) [Start with 22 questions]. Nothing exists until Start. None left: "We couldn't find
  any of your 25 questions." with "Change your topics to build a new test." and only (Change my test). The app does not know
  why fewer were found (a paper taken down, a question excluded, a topic moved), so no cause is named.
- A section can come up short while the whole test does not (the server holds an always-included question in another section
  than the screen did, so that one is bigger than asked). The shortfall is then counted per section, and the words name the
  section, never "11 of your 11": toast "Verbal Reasoning only has 4 of your 5 questions. Your test has 11 questions." (several
  short: "Some sections have fewer questions than you asked for. Your test has 11 questions."); the dialog's title is "One
  section has fewer questions than you asked for." / "Some sections have fewer questions than you asked for." with the same
  second sentence and lines, and a section that came out bigger reads "Puzzles: 7." (not "7 of 6").
- `daily_limit`, `saved_limit`, `not_enabled`, network error: section 5.

### 4.11 Start fast, mistakes, "New questions"

`quickDraft(kind, bank, tree, test?)` → draft, pure:
- **quick10:** hub category, nodes empty, no filters (history `unseen` when `facets.history.unseen ≥ 10`), N 10, Practice, no
  timer, no sections, name "{category} · Quick 10 · {d Mon}".
- **subject:<key>:** that level-2 node, N 25 clamped, Exam, suggested time, name "{category} · {short subject} · {N} Q".
- **from:<testId>:** `custom_test_get` → `recipe` (scope, section names/nodes/counts/seconds, timing, mode, removed; no pins);
  `preferNot` = the test's question ids, then those of the tests it was itself built again from (`recipe.from_test`, one
  `custom_test_get` each, up to four back; a test gone or refused ends the line), ≤ 100 in all. Node ids missing from today's tree are dropped with "Some topics in this test
  no longer exist: Mirror Images." Sections come back as saved (11.6): the app's division when they are exactly what it would
  propose, else the student's own; fewer than two left → no sections, their clocks one clock.
- **Your mistakes card:** the most recent submitted attempt in the last 7 days with `wrong ≥ 1`, read from `custom_test_list`
  only, unless a test with that `from_attempt` exists. Opens the 3.15 drawer. No history query and no card without a custom
  result.
- **Daily limit 0** (`today.left = 0`): Build a test, the ready-made rows and "New questions" are disabled under the
  line "You've built 20 tests today, the daily limit. You can still take any saved test again." "Same questions again" stays.

### 4.12 The test bar at each moment

| Moment | Receipt (line 1) | Primary |
|---|---|---|
| Exam screen, none ticked | "Tick an exam to begin" | "Choose topics →" disabled |
| Exam screen, ticked | "SSC MTS · 630 questions" | "Choose topics →" |
| Topics, nothing ticked | "Everything in SSC MTS · 630 questions" | "Continue →" |
| One subject | "Reasoning · 137 questions" | "Continue →" |
| Mixed | "Reasoning (3 topics), Maths · 186 questions" — the chapter's name when the topics share one chapter ("Verbal Reasoning (3 topics), Maths"), the subject's when they span chapters | "Continue →" |
| Long recipe | first 2 parts + "+3 more · 412" | "Continue →" |
| Filters on | adds "· 2 filters" (on Topics, the question list and Your test alike) | same |
| Counting | last line at 50 % opacity + "counting…" | enabled |
| Thin | amber "Mirror Images · only 4 questions" (the notice in the body names the filter or the wider choice) | "Continue →" |
| Zero | "No questions match these filters" | outline "Clear filters" |
| The question list | "136 questions · 2 always included · 1 left out" | "Done" (no Back beside it) |
| Your test | "25 questions · 25 min · Exam mode" (+ "· 2 sections") | "Start test" |
| Your test, left ≤ 5 | line 2 "3 new tests left today" | "Start test" |
| Your test, left 0 | "You've built 20 tests today" | "Go to my tests" |
| Creating | "Building your test…" | spinner, disabled |
| Loading > 8 s | "Still loading — your connection seems slow." | outline "Try again" |

The receipt is a line to read at every moment: nothing opens from it (amendment 19). The Topics step's button does not carry
the count ("See 137 questions →" until 2026-12-10): the receipt right above it does, and one label that never changes is one
thing less to read on every tick. Short names in the receipt only: Numerical and Mathematical
Ability → Maths; Reasoning Ability and Problem Solving → Reasoning;
General Awareness → GA; English Language and Comprehension → English; General Intelligence and Reasoning → Reasoning;
Quantitative Aptitude → Quant, each matched by its start ("General Intelligence and Reasoning Ability" → Reasoning); others
cut at the last whole word within 18 characters, with "…" ("Non Verbal…"), never inside a word. The receipt wraps to two
balanced lines rather than being cut. A section's default name is its subject or chapter cut at a word to 40 characters.

### 4.13 Saving, practice checking, resume

- **Answers** in memory and localStorage `ct-att-<attemptId>` (try/catch). The pending patch goes by `custom_test_save` 3 s
  after the last change, on question change, on `visibilitychange` hidden and on `online`; only acked entries leave the queue.
- **Clock:** offset = `server_now` − client now (at start and every save); remaining = deadline − (now + offset). Never a
  client-only deadline.
- **Offline:** chip "Offline · answers kept on this phone"; reconnect → flush → "Saved ✓" 2 s. Submit offline: section 5.
- **Practice check:** `custom_test_check`; options lock at send; "Checking…"; 8 s timeout → failure band. Try again re-sends
  (the server repeats its verdict). "Next ›" leaves it unchecked, graded at submit. Checked = `x`, cannot be cleared. A
  checked question counts as seen, so a check marks the builder's tree and question list out of date (nothing is read while
  the runner is up; one tree read when the builder next opens), and "Not seen yet" counts are right without a reload.
- **Resume:** the runner always calls `custom_test_start`, which returns the open attempt with the fast-forwarded section and
  deadlines; pending local patches are re-sent on top. `expired` → result with the banner "Your time ran out while you were
  away. Here's your result."
- **Time up** at 0 → submit (3.14). Section clock at 0 → the server has moved on; show the section screen.

## 5. States

These words are part of the copy deck (section 7).

| State | Where | Exact words | Action |
|---|---|---|---|
| First visit | Hub; step 1 | The hub and step 1 read the same on every visit (3.1, 3.5): nothing to learn first, nothing that disappears later | Build a test, the ready-made rows |
| Loading | Hub · tree · list/review · runner | Skeletons the size of content: heading + its line + the fact + button + 5 rows + 2 cards · search and Filters on one row, 4 subject rows with count pills, the bar a shimmer until the first count is in · 5 rows of 3 lines, pager kept · question block + 4 option bars. No spinners except inside Start / Check. | — |
| Slow (> 8 s) | Under any skeleton | "Still loading — your connection seems slow." | (Try again) |
| Thin bank | In the body, under the heading, on Topics and Your test | 4.5 copy | (Drop Year 2024) / (Add chapter) |
| Nothing matches | List area / under tree | "No questions match. Your last change — Year 2024 — left nothing." | (Undo that) (Clear filters) |
| Capped | The question list | "Showing the first 2,000 of 12,480. Your test still picks from all 12,480." | — |
| Always included outside the picks | The Topics card on Your test; the top of the question list | "2 questions you chose to always include are outside your topics. They're still in your test." | (See them) |
| Fewer than asked at Start | Toast / dialog | 4.10 copy | [Start with 22 questions] (Change my test) |
| Paper removed since built | Test page; hub badge | "2 of 25 questions are no longer available — their paper was removed. You'll get 23." / "23 of 25 available" | — |
| Paper removed | Result; review row | "2 questions weren't asked — their paper was removed." / "This question's paper was removed by its creator. Your answer counted at the time." | — |
| All papers removed | Test page; hub card | "None of this test's questions are available any more — their papers were removed." / badge "No questions left" | [New questions] (Delete) |
| Time up | Runner | "Time's up. Submitting your answers…" / per section: "Time's up for Maths." + section screen | → result / [Go to Reasoning →] |
| Graded while away | Result banner | "Your time ran out while you were away. Here's your result." | — |
| Offline during a save | Runner chip (its own row under the header below 640 px) | "Offline · answers kept on this phone" → "Saved" + check icon | — |
| Offline at submit | Submit dialog | "You're offline. Your answers are safe here — tap Submit again when you're back online." | [Submit test] |
| Offline at time up | Time-up screen | "Time's up. Answers saved before you lost connection will count. We'll finish as soon as you're back online." | (Try again) |
| Check failed | Practice band | "Couldn't check — no connection. Your answer is saved." | band (Next ›); the primary reads "Try again" |
| Create failed (network) | Under the bar | "Couldn't reach the server. Your choices are kept." | (Try again), same token |
| Daily limit near | Bar line 2 | "3 new tests left today" | — |
| Daily limit reached | Your test before Start and hub; an AlertDialog after Start when `today` is absent (choices kept) | "You've built 20 tests today, the daily limit. You can still take any saved test again. New tests open again at midnight." | [Go to my tests] (Close) |
| Saved limit | AlertDialog at Start / accept | "You have 100 saved tests, the most you can keep. To make room, delete the ticked tests: the ones you have used least. Their results are deleted too." + up to 5 pre-ticked candidates, e.g. "SSC MTS · Quick 10 · 2 Oct — never taken" | [Delete 5 tests and continue] (Cancel) |
| Feature off | Any `/custom-tests*` route; a dialog if it happens at create (choices kept) | "Custom tests are paused right now. Your saved tests and results are safe and will be back." | [Back to the Exam Library] / dialog (Close) |
| Migration not pasted | — | No tab, no entry point; every `/custom-tests*` route `replace`s to the library, silently. | — |
| Guest | Hub; landing | Primary "Log in to build a test"; subject rows hidden; Quick 10 → login. Landing button "Log in to take it". | login returns to the same URL |
| Creator account | Hub, builder, landing | "Custom tests are for student accounts. Your creator account can't take tests." | none |
| Share link dead | Landing | heading "This link doesn't work any more." and the reason under it: "Rahul may have stopped sharing it, or it was copied wrong." (no name known: "The person who shared it may have stopped sharing it, or it was copied wrong.") | [Build your own test] |
| Sharing off | Test page, result; landing | Share hidden; "Sharing is paused right now." with "Shared tests can't be opened for now. You can still build your own from real exam papers." | [Build your own test] |
| Draft restored | Builder | "Picked up where you left off: Reasoning." | (Start over) |
| AI button, daily limit | Hub | the button is grey and disabled under the amber line; its muted line stays | — |
| AI window did not load | The window | "This did not load. Check your internet, close this and open it again." under the title, in place of the conversation | Close, then open it again |
| AI hand-off did not come through | Builder | "Your typed request did not come through. Build your test here." (amber, stays while the page is open) | the builder as usual |
| Unexpected error | Anywhere | "Something went wrong. Your choices are kept." | (Try again) |

## 6. Component inventory

S = shared across screens. No component nests a drawer or sheet in another; every drawer has a visible Close.

| Component | Props | Behaviour |
|---|---|---|
| `useCustomTestsGate` S | — | Reads `app_settings.custom_tests` once (dbFeatures pattern) → `absent \| off \| on`, sharing, limits |
| `LibraryTabs` S | `active` | Library tab row incl. Custom; < 400 px labels and Join line |
| `HubStartBlock` | `fact, primary, emphasis, blockedLine, startFast, ask?` | "Start a new test", its line, the fact as a plain line, the Build button, `AskButton` when `ask` is given (`{ off, onOpen }`), the ready-made rows; the same on every visit, fixed order |
| `AskButton` | `onOpen, off?, offReasonId?, className?` | "Create custom test with AI" and its muted line; tinted, never filled; grey and disabled when `off`, described by the amber line (13.2) |
| `AskWindow` | `open, onClose, bank, limits, category, onCategory, onLogin` | The frame: Radix dialog (whole screen < 768, 440 px panel from 768), title, Close, "Loading…"; loads `AskHost` and `AskBody` lazily; follows the on-screen keyboard (13.3, 13.12) |
| `AskHost`, `AskBody` | `AskWindowProps + onReady` / `handle, keyboard, visibleHeight?, onClose, closeTo` | The host keeps the conversation while the hub is on screen and draws nothing; the body draws it: `AskThread` (the log), `AskOpening`, `AskAnswers`, `AskSummary`, `AskBox` (13.4–13.9) |
| `ExamPickerList` S | `bank, selected, mode:'single'\|'multi', onChange` | Groups + categories with counts; hub drawer (single), exam step (multi) |
| `TestCard` S | `test, onAction` | Card with state buttons and missing / all-gone badges |
| `BuilderFrame`, `TestBar` | `step, examChip, top, footer, receipt, children` / `bar, showBack, onBack, onPrimary, errorLine` | ExamIntro-style frame of two steps, one 720 px column at every width, focus to heading on step change; pinned bar: the receipt as a paragraph (said once to a screen reader 600 ms after it settles), "‹ Back" and the primary. Opens nothing (`RecipeList`, the "Your test" drawer and rail, was deleted 2026-12-10: 3.8) |
| `SyllabusTree` | `tree, nodes, onToggle, query` | ARIA tree, tri-state, Everything row, the whole row ticks, a worded opener under a parent's name, sticky open subject, emptied picks at the foot, search list |
| `FilterPanel` | `facets, filters, onChange` | Drawer < 768 / Sheet ≥ 768; counts; one-value sentences |
| `Notice` S, `UndoStub` S | `tone, text, actions` / `label, onUndo, ttl=6000` | Inline notice (amber `hsl(38 92% 30%)` on `hsl(38 92% 95%)`); 32 px in-place stub, timer paused while focused |
| `QuestionRow` | `q, index, pinned, removed, open, onPin, onRemove` | Preview, opened view, "Always include" / "Leave out", stub, "Outside your topics" label |
| `QuestionBody` S | `html, images, options, passageCollapsed` | Simulator's exported `renderQuestionHtml`, `splitPassageContent`; list, runner, review |
| `Pager` S | `page, pages, max=100, onPage` | `nav`: Prev / "Page x of y" picker / Next |
| `NumberField` S | `value, min, max, unit, messages, onChange` | ±1, hold-repeat, numeric typing, clamp with reason; N, minutes, section counts |
| `TimeControl` S | `n, pace, value, max, onChange` | One row of three radios drawn as a switch — "{m} min" over "suggested" / "Set my own" / "No timer" (with a timer for each section: "{m} min" over "in total" / "No timer") — the reason line under it, "Use N min". With `ModeCards` S (`value, onChange, twoUp`: two radio cards, side by side from 340 px on Your test), also in the test-page dialog |
| `SectionsBlock` (SectionsEditor.tsx), `SectionMove`, `SectionAdd`, `SectionRemove` | the builder context | Section 11.2–11.4: the switch, the Timer radios, cards listing what each holds with Move on every line, the card's ⋯ menu, Add a section, Start again, the Undo stubs; Move is a bottom drawer < 768 and a popover from 768 |
| `StartButton` | `draft, onDone` | create+start, token, too_few rule, refusals |
| `RunnerHeader`, `SectionTabRow` S | `title, clock, offline, sections` / `sections, active, locked` | Tabular-digit clock with "left", offline chip; a "Sections" navigation of buttons, simulator look, locks |
| `RunnerBar` | `mode, phase, onClear, onPalette, onPrimary` | Thumb bar; practice label phases |
| `PaletteSheet` | `questions, statuses, footAction, onJump` | Bottom sheet < 1024, column ≥ 1024 |
| `VerdictOptions` S | `options, selected, correct, locked` | Colour + glyph + word; runner practice and review |
| `PracticeBand` | `phase:'checking'\|'right'\|'wrong'\|'failed', …` | `role=status`; Try again / Next |
| `SubmitDialog`, `FinishSectionDialog`, `SectionChangeScreen`, `TimeUpScreen` | counts, deadlines | 3.14 |
| `ResultTiles` S, `TopicBars` | `correct, wrong, skipped, compact` / `breakdown, limit=5` | Three tiles (compact in test-page history); topic bars most wrong first |
| `MistakesDrawer` | `attempt` | create_from_attempt + start (hub card and result) |
| `ShareButton` S, `SlowHint` S | `testId, name, summary` / `loading, onRetry` | `navigator.share`, else Popover (WhatsApp) (Copy link); slow line after 8 s |

## 7. Copy deck

Placeholders in braces; numbers `en-IN`. Section 5's "Exact words" column is part of this deck. Rewritten on 2026-12-05
(evening) from the code as built under section 12; where a word here and section 12's table disagree, the table won.

- **Library, hub:** "Custom Tests" · "Custom" · "Mock Exams" · "Live Exams" · "My Live Exams" · "Join with code" · "Start a
  new test" · "Pick the topics, how many questions and how long." · "{q} questions
  from {p} {category} papers" · "{q} questions from {p} papers in {e} exams" · "Build a test →" · "READY-MADE TESTS ·
  {category}" · "READY-MADE TESTS IN" · "Quick 10" ·
  "10 mixed questions · see each answer as you go" · a subject row: "{subject}" with "{N} questions · {m} min" (the test it
  opens: 25, or all there are, at the exam's pace) · "Choose from all {n} subjects" · "No ranks, no marks — just right and
  wrong." · "CONTINUE" · "{a} of {t} answered · {mm:ss} left" · "Resume →" · "YOUR MISTAKES" · "{w} wrong in {test name}
  ({d Mon})" · "Practise my {w} wrong" · "My custom tests · {n}" · "My custom tests · {n} of 100" · a card's meta "Exam mode ·
  {m} min · taken {n} times" / "Practice mode · No timer · Not taken" · "Last try: {c} of {c+w+s} correct · {Day d Mon}" ·
  "From {name} ·" · "Start test" · "Resume" · "Same questions again" · "New questions" (also on a card whose questions are all
  gone) · "Share" · "Rename" · "Delete" · "Show all {n} tests" · "{a} of {t} available" · "No questions left" · "Log in to build
  a test" · "Which exam?" · "Search exams".
- **Create custom test with AI:** the hub's words are "Create custom test with AI" and "Type what you want. The AI finds
  questions from papers already on MockSetu."; every word of the window is quoted in 13 from
  `src/lib/customTests/ask/copy.ts`, and the whole list is `docs/custom-tests-ask.md` section 11. Your test, after the
  hand-off, opens with "Made from what you typed. Check it, then start." and, when the mode was not said, "Exam mode — change
  it below" (13.7).
- **Builder frame, bar:** "Step {n} of 2" with the screen's name from 400 px: "· Exam" / "· Topics" / "· Questions" / "· Your
  test" (the two steps are read out "Topics" and "Your test") · "Back" (a word beside the arrow) · "Close" (aria) · "Choose
  topics →" · "Continue →" · "Done" · "Start test" · "Building your test…" · "Clear filters" · "Go to my
  tests" · "Try again" · "counting…" · "Tick an exam to begin" · "{category} · {n} questions" · "Everything in {category} · {n}
  questions" · "{parts} · {n} questions" · "{parts} · only {n} questions" (thin) · "+{k} more · {n}" · "· {k} filters" · "{n}
  questions · {p} always included · {r} left
  out" · "{N} questions · {m} min · {Exam|Practice} mode" · "· {k} sections" · "{k} new tests left today" · "You've built {max}
  tests today" · "Leave without building? Your choices are kept
  on this phone for today." · "Stay" · "Leave" · "Started a new test. Your earlier choices were replaced." · "Undo" · "Start
  over" (the link at the foot of both steps, and the dialog's button) · "Start over?" with "Everything you picked and set for
  this test will be cleared." · "Cancel" · "Started a new test" (the stub, with Undo) · "Picked up where you left off: {what}."
  with "Start over".
- **Step 1:** "Which exam are you preparing for?" · "Tick more than one to mix them." · "{k} papers" / "1 paper" · "{n} Q" (read
  out "{n} questions") · "Questions in" · "English" · "Hindi" · "One exam group per test. Switch to {group}? Your {old} choices
  will be cleared." · "Keep {old}" · "Switch" · "{category} has no {language} questions. Pick exams that share a language." ·
  "Your Always include and Leave out choices were cleared for {language}" · "What do you want to practise?" · "Tick what you
  want, or keep Everything." · "Search topics, e.g. Percentage" (below 520 px "Search topics") · the button "Filters" (read out
  "Filters: year, paper and more") / "Filters · {k}" (read out "Filters, {k} on") · a chip per filter that is on, e.g. "Year
  2024" (read out "Remove filter: Year 2024"; the list is named "Filters that are on") · "Removed {filter}" with "Undo" ·
  "Everything in {category}" ·
  "Everything includes {u} questions that have no topic yet." · "Show {k} chapters ⌄" / "Hide chapters ⌃" · "Show {k} topics
  ⌄" / "Hide topics ⌃" · "{n} Q" · "{x} of {n} Q" · "{category} only" · "{n} matches" · "No topic called "{q}". Try a shorter
  word." · "Tick a subject below to narrow it down." · "Cleared your picks" · "0 with these filters" (a ticked topic a filter
  has emptied, at the foot of the tree; unticked there: "Removed {topic}" with "Undo") · "{n} more here have no
  topic yet. Tick the whole {chapter|subject} to include them." · "Some topics in this test no longer exist: {names}."
- **Filters:** "Filters" · "Clear all" · "Where the questions come from" · "Previous year" · "Mock" · "All {n} are from
  previous-year papers." · "All {n} are from creators' mock papers." · "Year" · "{year} · {n} Q" · "Picking a year leaves out
  {k} papers that have no year on them." · "Papers" · "All papers" · "{k} papers" · "Search papers" · "{paper} · {n} Q" ·
  "Question type" · "Single choice" · "Multiple choice" · "Numeric" · "All {n} are {type}." · "Your history" · "Any" · "Not seen
  before" · "Got wrong before" · "Done · {n} questions" (the panel's button: it closes the panel; the number is what the filters leave).
- **Thin, zero, capped:** "Only {n} questions with {filter}. Without {the filter}: {m}." · "Drop {filter}" · "Only {n} questions
  on {topic} so far. Add its {chapter|subject}, {name} ({m}), for a fuller test." · "Add chapter" · "Add subject" · "No
  questions match. Your last change — {label} — left nothing." · "Undo that" · "No questions match these filters" · "Showing the
  first 2,000 of {n}. Your test still picks from all {n}." · "{name} — none with these filters".
- **The question list** (from Your test; its bar button is "Done"): "Here are your {n} questions" · "We'll pick {N} at random. To be sure of a question, tap Always include; to skip
  one, tap Leave out." · the lists, shown once something is in them: "All {n}" · "Always included {p}" · "Left out {r}" · on a
  row "Always include" / "Always included" (a pressed toggle, aria "Always include question {k}") · "Leave out" (aria "Leave out
  question {k}") · "Left out · {topic}" with "Undo" (aria "Undo leaving out question {k}") · "Passage · {w} words" · "Show" ·
  "Hide" · "From {paper} · Q {k}" · "Close" · "Prev" · "Next" · "Page {x} of {y}" · "Go to page" · "Go" · "These are always in
  your test." · "Outside your topics — still in your test" · "None yet. Tap Always include on a question you must have." ·
  "These won't be in your test." · "Take off this list" (a question that is gone) · "Put back" · "Put all back" · "None left
  out." · "{p} questions you chose to always include are outside your topics. They're still in your test." · "See them" ·
  "Your test is now {N} questions, to fit every question you always include." · "Your test is full at {max} questions. Tap
  Always included on another question to make room."
- **The "Your test" drawer** is gone (3.8); its words "Exam", "Filters", "Size", "View" and "✕ Remove" went with it.
- **Step 2, Your test:** "Your test is ready" · "Start now, or change anything first." · the card "Topics" with the picks in
  words ("Everything in {category}", "{part}, {part}", "{part} ({k} topics|chapters)", then " · {filter}" for each filter that
  is on) and "Change" · "See the {n} questions" with the line under it "Always include or leave out any question." or, once
  the list was used, "{p} always included · {r} left out" (only the parts that are not zero) · "{p} questions you chose to
  always include are outside your topics. They're still in your test." with "See them" ·
  "We'll avoid the {k} questions you have had before where we can." (or "Only {f} of these {N} will be new —
  your topics hold {d}." / "None of these {N} will be new — your topics hold {d}.") · "How many questions" · "All {n}" · "of {n}
  available" · "{N} · set by your sections" · "Only {n} questions — set to {n}." · "Only {n}
  questions now — set to {n}." · "100 is the most in one test." · "You chose to always include {p}, so at least {p}." · "Whole
  numbers only." (every number box, 4.6) · "Time"
  · one row: "{m} min" over "suggested" · "Set my own" · "No timer" · under it "About {pace} a question, the pace of the real
  {category}." / "About 1 min a question." · "min" · "{max} min is the most." · "At {N} questions the suggested time is {m}
  min." · "Use {m} min" ·
  "Mode" · "Exam mode" · "Answers at the end, like the real exam." · "Practice mode" · "See the answer right after each
  question." · "More options" with "Split into sections · Name your test" (sections on: "Split into {k} sections · Name your
  test") and "Show" / "Hide" · "Name" · "Rename" (a word beside the name, aria "Rename test, {name}") · "Up to 80 characters.
  Leave it empty for {auto name}." · "{u} questions with no topic can't go
  into a section, so they're left out." · with a timer for each section the Time row is "{m} min" over "in total" · "No timer",
  and under it "Each section has its own timer." · the sections editor's words are in
  11.7 · "Section {name} was removed — it's no longer in your picks." · "Sections were rebuilt for your new picks." · "Sections
  are off — your picks now hold one topic." · at Start, short: "We could only find {a} of your {N}." with "You can start with
  these {a}, or change your test." · "{section}: {a} of {c}." · "Change my test" · "Start with {a} questions" · nothing left:
  "We couldn't find any of your {N} questions." with "Change your topics to build a new test." · a toast: "We could only find
  {a} of your {N} questions, so your test has {a}." · a section short while the test is not: "{section} only has {a} of your
  {c} questions. Your test has {N} questions." · "One section has fewer questions than you asked for." · "Some sections have
  fewer questions than you asked for." · "{section}: {a}."
- **Auto names:** "{categories} · {≤ 2 short picks, else "{first} + {k} more"} · {N} Q" · "{category} · Mixed · {N} Q"
  (everything) · "{category} · Quick 10 · {d Mon}" · "Mistakes · {test name without "· {N} Q"} · {d Mon}" · server suffix " · 2",
  " · 3" for a same-day duplicate · max 80, cut at a word.
- **Test page:** "My custom tests" · "{N} questions · {m} min · {Exam|Practice} mode" with the line under it "Answers at the
  end, like the real exam." / "See the answer right after each question." · "Built {Day d Mon} · {language}" · "Same questions
  again →" with "The exact questions you had, in a new order." (some gone: "The {N} you still have, in a new order.") · "New
  questions" with "Same topics and settings, questions you haven't had first." · "Resume →" with "{a} of {t} answered · {mm:ss} left" on
  the line under it · "Change mode or time" · "Choose how this test runs the next time you take it." · "Timer" · "One for the
  whole test" · "One for each section" · "Cancel" · "Save" · ⋯ "Rename" · "Stop sharing" · "Delete" · "Delete this test? Its
  results go too." · "Your results" · "Try {k} · {Today|Day d Mon}" over "{c} correct · {w} wrong · {s} skipped · took {mm:ss}"
  · "Try {k} · In progress · {when}" · "What's in it" · "{topic} {n} Q" · "{section} {n} Q · {section} {n} Q" · "+{k} more" ·
  not found: "We couldn't find that test" and "It may have been deleted, or the link is from another account.".
- **Admin card:** first switch "Students can build tests"; a "Paused" pill only while it is off.
- **Share:** "Try this {category} test I made on MockSetu: {N} questions, {m} min. {link}" · "WhatsApp" · "Copy link" · "Link
  copied" · "{name} shared a test with you" · "{N} questions · {m} min | No timer | a timer for each section · {mode}" ·
  the mode's line as on the test page · "{section} {n} Q · …" (the sharer's sections, in their order) · "From real {category}
  papers" · "{name} won't see your answers or your result." (no name: "The person who shared it won't see your answers or your
  result.") · "Add to my tests & start →" · "Log in to take it" · "Build your own test instead" · "This is your test." · "Open
  it" · "Build your own test" · "Sharing is paused right now." with "Shared tests can't be opened for now. You can still build
  your own from real exam papers."
- **Runner:** "Q {k} of {N}" · "Single choice" · "Multiple choice" · "Numeric" · "Prev" · "Mark for review" · "Marked for
  review" · "Clear" (a word under the eraser) · "Questions" (a word under the grid icon; it opens the palette) · "Save & Next"
  · "Skip ›" · "Check answer" · "Checking…" · "Next question ›" · on the last question it can reach the primary reads "Submit
  test", or "Finish section" with a timer for each section · "Tap an answer, then Check answer to see if you're right." (under
  the question until the first check) · "Correct. {r} of {k} right so far." · "Not this time — the answer is ({L}) {text}." ·
  "Answer" · "Your answer" · the clock "{mm:ss} left", with "in this section" under it when each section has its own timer ·
  "Question palette" · "Answered" · "Marked" · "Skipped" · "Not visited" · "Submit test" · "Finish section" · "Finish
  {section}? You answered {a} of {c}. You can't come back to this section." · "Keep going" · "{section} is done and locked." ·
  "Time's up for {section}." · the section tally "{a} answered · {m} marked · {n} not answered" (an icon before each) · "Next:
  section {k} of {n} · {c} questions" with the section's full name on the line under it · "Its timer has started: {mm:ss}
  left" · "Go to {short section} →" · "Submit your test?" · "Not answered" · "Marked for review" · "Go to them" · "Go to it" ·
  "You have {mm:ss} left." · "You can't change answers after this." · "Keep going" · with a timer for each section, before
  the last one: "Submit whole test" (under "Finish section" in the palette, and the dialog's button) · "Submit the whole
  test?" · "You haven't opened {short section} yet. Its {c} questions will count as skipped." · "You haven't opened {short
  section} or {short section} yet. Their {c} questions will count as skipped." · "You haven't opened the {k} sections after
  this one yet. Their {c} questions will count as skipped." · "You have {mm:ss} left in this section." · "Leave this test? … and the timer keeps
  running." · "Saved" (with a check icon) · after a failed check the primary reads "Try again". A tile is read out "Question
  {k}, skipped" when it was seen and left. The verdict icons sit beside their words, never typed before them.
- **Result, review:** "Try {k}" · "Correct" · "Wrong" · "Skipped" · "{a}% accuracy on the {n} you answered" · "You didn't
  answer any questions." · "Took {t} of {T} · about {s} s a question" · "Took {t} · about {s} s a question" · "Same questions
  again" with "The exact questions you had, in a new order." (some gone since: "The {N} you still have, in a new order."; all
  gone: not offered; "gone since" counts only questions this sitting asked that are gone now, so a paper that was down
  during the sitting and is back adds nothing, and the count is what Start builds) · "New questions" with "Same topics and settings, questions you haven't had first." · "+ Build another test" · "By section" (the test's own sections, in its order) · "Where it went wrong" with
  "Each topic in your test, most wrong first." · "Topic by topic" (instead, when nothing was wrong) · "Show all {n} topics" ·
  "Every question" with "Tap a question to see the right answer." · section headings in the list "{section} · {n} questions" ·
  "Paper removed" · "Not asked — its paper was removed" · "{n} questions' papers were removed by their creator. Your answers
  counted at the time." (said once, above the list) · chips "All {n}" · "Wrong {n}" · "Skipped {n}" · "Correct {n}" · a row
  "Q {k}" · "Wrong" · "Correct" · "Skipped" · its time "58 s" / "1 min 3 s" / "2 min" · "Your answer counted as correct at the
  time" · "Your answer {x} · Answer {y}" · "from {paper} · Q {k}" · a bar's screen-reader sentence "{name}: {c} correct, {w}
  wrong, {s} skipped" · "Practise my {n} wrong" · "Practise my {n} skipped" · the drawer: "Practise your mistakes" · "Which
  questions" · "The {n} I got wrong" · "The {n} I skipped" · "The {n} I got wrong or skipped" · "Practice" / "Exam" with "See
  the answer right after each question." / "Answers at the end, like the real exam." · "Start test" (no name field: the test
  takes "Mistakes · … · {d Mon}" and is renamed from its page). **Gates:** "To make room, delete the ticked tests: the ones you
  have used least. Their results are deleted too." · "Delete {k} tests and continue" ("Delete 1 test and continue") · "{name}
  — never taken" · "{name} — taken {n} times, last {d Mon}".

## 8. Motion and accessibility

**Motion** (CSS only):
- Step change: content slides 24 px and fades, 200 ms ease-out (forward from the right, Back from the left); the bar stays, its
  text crossfades 150 ms.
- Counts: 150 ms crossfade, tabular digits, fixed-width pills; thin turns amber without a flash. Tick: 120 ms check draw.
  Expand: height 180 ms. Pin: icon fill + rail 150 ms. Remove: row shrinks to its stub 180 ms (rows below move once, on the
  student's own tap). Practice band: rises 8 px with fade, 160 ms.
- Never moves: the bar, the primary's place and size (also while building or checking), timer, palette tiles, options after an
  answer, row order, the hub's starting points.
- `prefers-reduced-motion`: instant swaps, opacity fades ≤ 100 ms. Haptic: 10 ms `navigator.vibrate` on a practice verdict only
  (Android), off under reduced motion. The builder's bottom drawers (Move, Add a section, Filters) and their dimmed backdrop
  appear and go at once under it (`DRAWER_STILL` in kit/targets.ts; vaul's own 500 ms fade ignored the setting).
- **A tap never lands on what appeared under the finger** (2026-12-06, R3). A drawer's choices, the Remove section button and a
  stub's Undo (the kit's `UndoStub`, so every stub) ignore a tap whose finger came down within 400 ms of them appearing
  (`useTapGuard` in the kit, judged by the time the finger came down, not when the click arrived); the keyboard and a screen
  reader are never held up. "Appearing" is when it is drawn — the guard starts when the element is put in the page and again
  at the first frame after, not when the tap that opened it was handled — and while the drawer or dialog around it is still
  sliding in, a tap waits for the slide to end (vaul's 500 ms; never more than 1 s). First choice
  stays "don't move things under the finger": a stub keeps the height of the row it replaced, and the All · Always included ·
  Left out row on the question list keeps its space (empty) before the first choice, so the list does not jump down by its height.

**Accessibility:**
- Tree: `role="tree"`, `treeitem` with `aria-level`, `aria-expanded`, `aria-checked` true/false/mixed, roving tabindex; ↑/↓
  move, → opens or enters, ← closes or goes up, Space ticks, Enter opens a parent / ticks a leaf, Home/End, type-ahead. Names
  carry the count: "Coding-Decoding, 16 questions, ticked". Search results: a `listbox` of checkboxes with a live count. Plain
  DOM up to ~1,500 rendered rows (collapsed subtrees not rendered, one subject open, search capped at 50); no virtualisation in
  v1.
- Receipt `aria-live="polite"`, 600 ms after the last change. Step change focuses the heading; progress is a `nav` with
  `aria-current="step"`. Targets ≥ 44 × 44 (tree checkbox, steppers 48). Focus: 2 px `--ring`, 2 px offset. Contrast: lightest
  text `--muted-foreground` on white; amber `hsl(38 92% 30%)` on `hsl(38 92% 95%)`; verdicts colour + glyph (✓ ✗ –) + word.
- Pin/Remove: toggle buttons with `aria-pressed`, named with the number ("Pin question 22"). Undo stubs focusable.
- Runner: timer not a live region, announced at 5 min, 1 min, section change; practice verdict `role="status"`; palette tiles
  named "Question 7, answered, marked for review"; the simulator's keys kept.
- Drawers, sheets and dialogs trap focus, return it, close on Esc, have a visible Close. Pagination is a `nav` with labelled
  Prev/Next and the current page marked. A dialog opened from a ⋯ menu (Rename, Share, Delete on the hub's cards and the test
  page) gives focus back to that ⋯, not to the menu item that is gone. A question that deletes or removes opens with focus on
  Cancel. A drawer opens with focus inside it. A button that is busy (Share while its link is made) says so with
  `aria-disabled` and keeps focus; `disabled` would drop it to the page.
- Leaving a name field: Enter and Escape put focus back on the name's button (Escape keeps the old name); Tab or a tap
  elsewhere leaves focus where it went.
- The sections editor has one polite live region, on the page from the start (`data-sections-said`): each Move, Add,
  Remove, switch-off and Start again says its stub's sentence there, and Undo empties it. A stub's own words are plain text —
  a live region created together with its words is often not read.
- Large system text (200 %): labels wrap rather than cut ("Start test", the exam chip); a long unbroken name breaks inside the
  screen (cards, the Remove question) instead of widening the page. Steppers on a touch screen step on a still tap (lifted
  within 10 px) or after a 400 ms hold, so a scroll that starts on one changes nothing. Digits typed in Devanagari, Bengali,
  Arabic-Indic and the other Indian scripts are read as numbers.

## 9. Contract changes to plan section 6

All additive, all inside the unshipped `20261204000000_custom_tests.sql`.

1. **`custom_tests` table:** add `client_token uuid null`, `UNIQUE (user_id, client_token)`; add `name_auto boolean not null
   default true`. `scope jsonb` stores the **recipe** `{scope, sections:[{name,nodes,count,seconds}], timing, mode, removed,
   quick, from_test, from_attempt}` (no pins), so "New questions" can rebuild it.
2. **`custom_test_bank()`:** also **anon** (counts only; `today` null). Each category gains `seconds_per_question int|null` =
   median over its published papers of (duration in seconds ÷ bank question count), null when none is timed. Top level gains
   `today:{created,left}|null` (pace claim, pre-Start limit warning, guest hub).
3. **`custom_test_tree(p_scope)`:** facet values carry counts — `paper_types:[{v,n}]`, `years:[{v,n}]` (`v` null = no year),
   `answer_types:[{v,n}]`, `papers:[{id,name,year,n}]` — plus `facets.history:{unseen,wrong}`, with the scope's other filters
   and `history` ignored. Why: no dead ends (5.2.2).
4. **`custom_test_questions`:** stable `ORDER BY` paper name, section order, question position, id; each row gains `node_id
   uuid|null` (its level-4 node; not key material) and `source.number int`. `p_ids` ≤ 100, returned in `p_ids` order regardless
   of scope; an id no longer in the bank returns `{id, available:false}` only (pages never repeat; pins placed after a scope
   change).
5. **`custom_test_create(p_test)`:** gains `client_token uuid` (a repeat returns the first result; recorded only on success),
   `allow_short bool` (default true; false refuses `{ok:false, reason:'too_few', available, per_section:[{name,available}]}`
   before inserting), `start bool` (also starts; returns the start payload as `attempt`), `prefer_not uuid[]` ≤ 100 (avoided
   unless needed to reach the count), `name_auto bool` (the server appends " · 2", " · 3" to a same-day duplicate name). Pins
   outside every section's `nodes` go to section 1. `saved_limit` carries `candidates:[{id,name,attempts,last_at}]` ≤ 5:
   never-taken tests oldest first, then `name_auto` tests by oldest activity, excluding tests with an open attempt or a live
   share code.
6. **`custom_test_create_from_attempt`:** add `p_client_token uuid`, `p_start bool`; `p_which` defaults to `'wrong'`; timing
   `none`; stores `from_attempt` in the recipe.
7. **New `custom_test_delete_many(p_test_ids uuid[])`** (≤ 10, own rows) → `{ok, deleted}`, for the saved-limit dialog.
8. **`custom_test_list()`:** each test gains `active:{attempt_id, answered, total, deadline_at, section_index,
   section_deadline_at}|null`, `last:{attempt_id, correct, wrong, skipped, total, unavailable, submitted_at}|null`, `missing
   int`, `name_auto`, `shared_by`, `share_code`, `from_attempt`; top level gains `count` and `today`.
9. **`custom_test_get`:** gains `recipe`, `missing`, `available_by_section:[int]`, each section's `question_ids`.
10. **`custom_test_start`:** gains `server_now`, `deadline_at`, `section_index`, `section_deadline_at`, `expired bool`; each
    question carries `topic:{subject,chapter,topic}` and `source:{exam_id,name,year,number}`.
11. **`custom_test_next_section`:** returns the `section_deadline_at` it has just started.
12. **`custom_test_check`:** a repeat for an already-checked question returns the same `{ok, correct, correct_answer}`; refuses
    `time_up`.
13. **`custom_test_update`:** a `name` patch sets `name_auto = false`.
14. **`custom_test_shared(p_code)`:** returns exactly `{ok, alive, is_owner, name, group_name, categories, language,
    question_count, mode, timing, total_seconds, sections:[{name,count}], shared_by}` (`shared_by` = first name; a dead code
    gives `alive:false` and `shared_by` when the row still exists). Never a question id or text.
15. **`custom_test_accept`:** not counted in `custom_test_quota`; counted against `max_saved`; refuses `saved_limit` with
    `candidates`.

## 10. Later (not in version 1)

- Presets beyond Quick 10 and one subject: "Full paper, like the real exam" (needs a reliable section pattern per category),
  "Drill a chapter", "By year or paper", a weak-spot card (needs per-topic history; kept off the hub).
- History-based "Fix my mistakes" across mock attempts; per-row "You got this wrong on 1 Dec".
- Touched-field preset switching ("Started from Quick 10 ▾"); tappable forward steps.
- The 768 split-pane tree; a desktop master–detail list; tree virtualisation (only past ~1,500 rendered rows).
- Drag of any kind (sections are reordered with Move up / Move down — see section 11); bead bars; rolling digits;
  shared-element transitions. A topic in two sections at once.
- Typo-tolerant search ("Did you mean Percentage?"). Explanations, difficulty, adaptive draws; switching language mid-test;
  per-question timers; several exam groups in one test; a Hindi UI; drafts synced across devices; offline first loads.
- Ranks, percentiles, marks and negative marking are not deferred: the owner ruled them out.

## 11. Sections shaped by hand

Added on 2026-12-05, and **rewritten the same day** after the owner said of the first version:
"the UI should be decreasing the cognitive load, make sure everything is easy to do and
understand, everything should be self-explanatory". The first version gave each section a
"Change topics" picker with part-ticked rows, tags saying where a row was, and an "unassigned"
state for topics in no section. That was four ideas to learn. This version has one.

Until now a test could be split one way only: a section per subject (or per chapter inside one
subject), in the app's order. The owner asked for the rest:

| The student wants | Example |
|---|---|
| Topics from different subjects in one section | Section A: Percentage + Coding-Decoding |
| Topics grouped their own way | Section 1: Percentage, Ratio · Section 2: Profit and Loss, Time and Work |
| Two subjects merged into one section | Section 1: Maths + Reasoning · Section 2: English |
| To add, delete and reorder sections | a third section; English first |

### 11.1 The idea: every section shows what is in it, and every line can be moved

- **Step 1 decides what is in the test. Sections only divide it.** Everything the student picked
  is always in exactly one section. Nothing can be left out by accident here, so there is no
  "unassigned" state to understand and no warning to clear. To drop a topic from the test, the
  student goes back to step 1 — the What line on this screen already has "Change".
- **One verb: Move.** Each section lists what it holds, one line per subject, chapter or topic.
  Each line has a **Move** button. Move asks one question — "Move to?" — with the other sections
  by name and "A new section". That single action does all four things the owner asked for:
  mixing subjects (move a topic into a section that holds another subject), grouping (move topics
  together), merging (move a whole subject into another section) and adding (move to a new
  section).
- **The app still proposes the first division** when "Split into sections" is switched on: by
  subject when the picks span two or more subjects, by chapter when they sit in one subject, by
  topic when they sit in one chapter. The student starts from something sensible and changes only
  what they want.
- **A section with nothing left in it disappears by itself** (with Undo). Sections are never empty.
- No modes, no drag, no ticking, nothing hidden behind a gesture, no drawer opened from inside
  another. At most 8 sections (the server's limit).

### 11.2 The editor on Your test (under More options, 3.9)

Phone:

```
│ Split into sections          [ ●  ]  │
│ Each section has its own questions.  │ one helper line (off: "Like the
│ Tap Move to put a topic in another   │ real exam: each section has its
│ section.                             │ own questions.")
│ Timer  (●One for the whole test)     │ two radio lines, plain words
│        (○One for each section)       │
│ ┌──────────────────────────────────┐ │
│ │ SECTION 1                     (⋯)│ │ small label; ⋯ ("More for Section 1") = Rename · Move section up ·
│ │ Maths + Reasoning                │ │ Move section down · Remove section
│ │                                  │ │ the name: Jakarta, wraps at words
│ │ Numerical and Mathematical       │ │ what is in it: one line each
│ │ Ability                  (Move)  │ │
│ │ 28 questions  (Show 2 chapters ⌄)│ │ a count with its unit; the
│ │ Reasoning Ability and            │ │ opener says what it does
│ │ Problem Solving          (Move)  │ │
│ │ 28 questions  (Show 2 chapters ⌄)│ │
│ │                                  │ │
│ │ Questions  [−] 20 [+]            │ │
│ │ of 56 available                  │ │ says what the number is
│ │ Time       [−] 20 [+] min        │ │ only with "One for each section"
│ └──────────────────────────────────┘ │
│ ┌ SECTION 2 · English Language … ──┐ │
│ ( +  Add a section )                 │ outline, full width; at 8: disabled with
│ Total: 40 questions · 40 min         │ "8 sections is the most."
│ (Start again with one section per    │ quiet link, only after the student has
│  subject)                            │ changed the division; leaves an Undo stub
```

- **A line** is whatever the section holds at its coarsest: a whole subject is one line, a whole
  chapter is one line, a single topic is one line. A subject or chapter line has a ⌄ that opens it
  in place to its chapters or topics, each with its own Move — so one topic can be taken out of a
  subject without leaving the screen. What stays behind is redrawn as what it now is.
- More than 5 lines in a section: the first 4 and "Show all 9".
- **The name** follows what the section holds until the student renames it: one thing → its name;
  two → "Maths + Reasoning" (short names); more → "Percentage + 3 more". At most 40 characters, cut
  at a word. Rename is in the menu and by tapping the name.
- **Questions**: `min .. available`. The line under it always says "of {n} available". When what a
  section holds changes, its count is kept if it still fits, otherwise set to the most it can be,
  with one line for four seconds: "Only 12 questions in this section now — set to 12."
- **How many questions** above the editor stays read-only: "40 · set by your sections".
- **768 px and up**: the same cards in two columns; nothing is hidden in a table.

### 11.3 Move

Tapping **Move** on a line opens one small surface: a bottom Drawer below 768 px (big rows, easy
to hit), a Popover beside the button from 768.

```
│ Move Percentage to                   │
│  Section 2 · English Language and …  │ every other section, by number and name
│  Section 3 · General Awareness       │
│  ＋ A new section                    │ only while there are fewer than 8
```

- One tap moves it and closes the surface. The line appears in the section it went to, with its
  stub right under it for six seconds: "Moved Percentage to Section 2 · Undo" (R10, 2026-12-06:
  the stub goes where focus goes — the moved line — so the student sees the sentence and its Undo
  where they are looking, and a screen reader hears it once).
- Moving the last line out of a section removes that section; the stub, under the moved line in
  the same way, then reads "Section 1 had nothing left and was removed · Undo".
- Below 768 px the drawer has a visible Close beside its title, is never taller than 85 % of the
  screen and its list of sections scrolls inside it, so every choice can be reached with 8
  sections and large text. Turning the phone across 768 px with the drawer open closes it and puts
  focus on that line's Move.
- A parent with questions that have no approved topic (amendment 15) moves whole or not at all:
  its opened part says "{n} more here have no topic yet, so this {chapter|subject} moves as a whole."
- Keyboard: Move is a button; the surface is a list of buttons; Escape closes it and returns focus
  to the Move button it came from. After a move, focus goes to the moved line in its new section.

### 11.4 Add, remove, reorder, start again

- **Add a section** opens one surface titled "New section — what goes in it?": every line of the
  test under the section it is in now, each with a tick box (a subject or chapter opens to its
  parts as in 11.2). The button reads "Add section" and is disabled, with "Tick at least one
  thing", until something is ticked. The new section goes last, with the stub "Added Section {n}
  · Undo". This is the only place a tick box appears, and it is a plain on/off.
- **Remove section** (menu). Its lines have to go somewhere, so the confirmation says where:
  "Remove Section 2? Its 3 topics move to Section 1 · Maths." With more than two sections the
  student chooses which ("Move its topics to" and a list of the others). Buttons: (Cancel)
  [Remove section]. Afterwards: "Removed Section 2. Its topics are in Section 1 now · Undo" (when the
  section that took them now has the removed one's number: "Removed Section 1. Its topics are in
  Reasoning, now Section 1").
- **When one section would be left** — by Remove or by Move — sections switch off and the screen
  says "Everything is in one test again, so sections are off · Undo". A test with one section is
  a test without sections.
- **Move section up / down** (menu; the one that cannot apply is disabled). The card keeps focus.
  With a timer for each section this is the order the student sits them in; the line "Sections run
  in order. You can't go back to a finished section." stays.
- **Start again with one section per subject** (… per chapter / … per topic): the app's division,
  counts shared out afresh; stub "Sections are back to one per subject · Undo".

### 11.5 When the picks change (replaces 4.8 point 3)

Going back to step 1, removing a part in the "Your test" summary, or a filter that empties a topic:

- **If the student never changed the division**: as before — keep the sections that survive with
  their names, counts and clocks, add new ones, drop the gone ones and say so; if the kind of
  division changes (subject → chapter …) rebuild and say "Sections were rebuilt for your new
  picks."; if nothing can be divided any more, switch sections off and say so.
- **If the student shaped them**:
  1. What is no longer picked leaves its section. A section with nothing left is removed:
     "Section 2 was removed — nothing in it is in your picks now."
  2. A newly picked topic goes into the section that already holds something from its chapter,
     else from its subject, else into the last section — and the screen says where: "Time and Work
     was added to Section 2." It is never left out.
  3. Counts are fitted to what each section now holds; clocks follow counts the student has not
     set by hand.
  4. One section or none left → sections off: "Sections are off — your picks changed."
- **Offered** when the picks hold two or more topics that have questions; otherwise the switch is
  disabled with "Pick two or more topics to split into sections." When the app's natural division
  would be more than 8 sections, it starts with two, the groups shared between them in order so
  their question counts are as even as they can be.

### 11.6 What is sent, saved and asked again

- Nothing changes in the database. `custom_test_create` already takes, per section, a name, a list
  of syllabus node ids, a count and seconds, and draws each section from its own nodes without
  repeating a question (checked on the real SQL before this was built). A hand-made section sends
  the node ids it holds (a parent id for a parent held whole); `scope.nodes` stays the picks.
- The one exception (owner's ruling, 2026-12-06): **a skipped section's topics are not saved with the test.** When a
  section is skipped (every question in it left out), `scope.nodes` is sent as what the sent sections hold, not as the
  ticks. Nothing changes on the screen: the skipped card stays and says why. The draw is the same (each section draws
  from its own topics either way; a question always included is honoured outside the ticked topics). What it changes is
  "New questions": the sections the test had come back as they were. Before, the skipped section's topics came back as a
  pick no saved section held, and the recheck folded them into a neighbour ("Tenses + GA"). The Leave out choices are
  saved all the same, so ticking that subject again in the new test brings it back still skipped.
- Pins keep the server's rule: a pinned question goes to the first section whose topics hold it,
  otherwise to section 1. "of n available" and the minimum follow the same rule.
- "New questions" on a saved test (the fresh draw) restores hand-made sections from what was
  saved: same names, contents, counts and clocks, minus anything that no longer exists. It looks up
  the cards of the questions the test left out and of the ones it had (one call), so each left-out
  question comes off the count it sits in (one the bank no longer has is dropped; one that cannot be
  looked up is kept for the server and counted nowhere) and Set up can say how many can be new.
- A question with no approved topic yet sits where its card says: under its subject (and chapter),
  exactly as the server places it (`subject_id` / `chapter_id` = ANY(nodes)). Left out, it comes off
  that subject's count; always included, it goes to that subject's section.
- One section left with questions (the others skipped) is sent as that one section with its own
  topics and one timer — never as "everything picked", which would bring back what its card left out.
- A timer for each section is sent only when two or more sections are sent and their minutes fit the
  admin's limit; otherwise the test has one timer and the editor says so.
- The draft keeps the sections across reloads like everything else (section 4.9).

### 11.7 Words (added to the copy deck)

"Each section has its own questions. Tap Move to put a topic in another section." · "Timer" · "One
for the whole test" · "One for each section" · "SECTION {n}" · "Move" · "Move {name} to" ·
"Section {n} · {name}" · "A new section" · "Moved {name} to Section {n}" · "Section {n} had
nothing left and was removed" · "of {n} available" · "Show all {n}" · "{k} more here have no topic
yet, so this {chapter|subject} moves as a whole." · "Add a section" · "8 sections is the most." · "New
section — what goes in it?" · "Tick at least one thing" · "Add section" · "Rename" · "Move section
up" · "Move section down" · "Remove section" · "Remove Section {n}? Its {k} topics move to Section
{m} · {name}." · "Move its topics to" · "Removed Section {n}. Its topics are in Section {m} now" ·
"Everything is in one test again, so sections are off" · "Start again with one section per
{subject|chapter|topic}" · "Sections are back to one per {subject|chapter|topic}" · "Total: {N}
questions · {m} min" · "Only {n} questions in this section now — set to {n}." · "{name} was added
to Section {n}." · "Section {n} was removed — nothing in it is in your picks now." · "Sections are
off — your picks changed." · "Pick two or more topics to split into sections." · "{a} + {b}" ·
"{a} + {k} more"

Added by the build (11.8 says why): "Like the real exam: each section has its own questions." (switch
off) · "Show {k} topics" / "Show {k} chapters" / "Hide topics" / "Hide chapters" · "{n} questions"
under a line · "More for Section {n}" (the ⋯, read out) · "Section {n}, {name}. Rename" (the name,
read out) · "Questions in Section {n}, {name}" / "Minutes for Section {n}, {name}" (the fields, read
out) · "Tap a section to move it there." / "Tick what moves into the new section. It goes last."
(the two surfaces, read out) · "Added Section {n}" · "Removed Section {n}. Its topics are in {name},
now Section {m}" · "Every question here is left out, so this section is skipped." · "of {n}
available" sits under the stepper. Added on 2026-12-06 (counted, sent and said): "Every question here is left out, so this
section is skipped. Only one section has questions, so your test runs as one[, with one timer]." · "Too many sections for a
timer each ({max} min is the most), so your test has one timer." · "Set to {m} min: the sections can have {max} min in all."
(under a timer set by hand that had to give) · "Your test is now {N} questions: no other section had one to spare." · "Only {n}
questions in Section {k} now — set to {n}." (Your test's notice when the picks changed: the student's own sections, and since
2026-12-06 the app's own too) · "{name} was added as Section {n}." (a
subject ticked later under the app's sections) · "Your Always include choices from {exam} were cleared" (with Undo, on the exam
step).

### 11.8 What the build settled differently (2026-12-05), and why

Each in one line; the code and its tests are the truth.

- **The helper line** reads "Like the real exam: each section has its own questions." while the switch is off — there is no
  Move on screen to point at yet (rule 8); the Move line shows once it is on.
- **The opener** is a button with words, "Show 3 topics" / "Show 2 chapters" / "Hide topics", and each line shows its count
  as "28 questions" under its name — no bare ⌄ and no bare "28" (rules 4 and 5).
- **A card holding exactly one thing named after it** does not print that name a second time on its line (it read as a
  stutter); a screen reader still hears it.
- **The Timer radios are hidden while the test has No timer**: a choice of timer with no timer would do nothing.
- **A card that only gave something away keeps its subject's name** while two or more of its lines are still under that
  subject and it holds more than half of what is picked of that subject (R7, 2026-12-06: Non-verbal and Logical, 63 of
  Reasoning's 137, are named for what they are) (a chapter that lost a topic is renamed as 11.2 says: "Profit and Loss + Time and Work", the owner's example 2): Maths stays "Numerical and Mathematical Ability" when Percentage moves out, instead of turning
  into "Algebra + 2 more" though the student never touched that card (rule 11). One line left takes that line's name; anything
  taken in renames it as 11.2 says.
- **The test keeps its size through every Move, Add, Remove and Move section** (rule 11): a new section takes its share of the
  count of the section its lines came from (a section it empties gives all of its count); a source with 1 question has nothing
  to give, so the biggest section gives one; what a new section cannot hold (its questions left out) goes back to the sections
  with room; a floor that moves (a question always included now lands in another section) is paid for by the biggest
  sections. Only a count the student had that no longer fits changes the size, and it says so ("Only 12 questions in this
  section now — set to 12."). When every section has 1 question, a new one adds 1 (there is nothing to take), and its card says
  so: "Your test is now 3 questions: no other section had one to spare." What a new section cannot hold goes back first to the
  sections it was taken from, so a count typed on a card the student did not touch stays. Sections off (the switch, Remove,
  a Move that leaves one) keep the total the cards showed, not the counts stored before questions were left out. A subject
  ticked later under the app's sections is shared into the same total (25 stays 25), not added on top. The same holds when
  the picks change (R1, 2026-12-06): each card starts from the count it showed, and the size is the total shown (a picks
  change that switches sections off keeps it too); a skipped card whose questions come back shares in like a new section and
  says so ("{name} was added as Section {n}.").
- **The admin's limits always hold** (the server refuses otherwise): the questions never pass `max_questions`, the section
  clocks never sum past `max_minutes` (the biggest give a minute each), and a section never sends 0.
- **A section with every question left out** says "Every question here is left out, so this section is skipped." and is not
  sent. With one section left it is sent as that one section with its own topics and one timer, and the skipped card says
  so; the bar, "Your test", Total and the Time line count only the sections sent, and only their minutes. Its topics are
  not saved with the test either (11.6), so "New questions" brings back the sections the test had.
- **A timer for each section that cannot fit the admin's limit** (a minute a section at least) is not promised: the test has
  one timer and the editor says "Too many sections for a timer each (… min is the most), so your test has one timer."
- **Undo takes back exactly what it names** (R6): an edit to the sections while a stub shows (a name, a count, a timer, the
  timer choice) takes the stub away, and a notice a change raised goes when Undo takes that change back.
- **A name with no visible character is no name** (R8): the default is used and sent. Joiners inside real Devanagari stay.
- **With two exams ticked** one row holds a chapter of each. When a section holds one exam's chapter whole with its no-topic
  questions, that row is one line that moves whole (its topics have no Move, and the note says why: "3 more here have no topic yet, so this chapter moves
  as a whole." — 11.3's "They stay with the chapter." did not say why a topic had no Move) — otherwise those
  questions belonged to no line and the card's lines added up short.
- **A newly picked part is named as the card will show it** ("Syllogism was added to Section 2.", not the merged row's
  "Logical Reasoning").
- **Found by real fingers, a keyboard and a screen reader (2026-12-06, H1–H21)**: a double tap on Move, Remove section or Undo
  no longer acts twice on what appeared under the finger (section 8, the tap guard); a stub stays where the moved line went
  (11.3); the Move drawer has a Close and scrolls; turning the phone closes it; the editor speaks through one live region;
  Tab out of a name keeps focus where it went. Browser Back with a drawer open leaves the step, as it does without one (R11).
- **A stub's Undo goes when the picks change under it**: Undo would bring back sections for picks that are gone, so it is
  refused, and a button that does nothing must not stay on screen.
- **Still the owner's call (amendment 15, strict):** the topics of a chapter that holds questions with no approved topic cannot
  be moved one by one — the server cannot be sent "the chapter minus one topic, plus its no-topic questions". In the seed this
  stops Analogy moving alone (Verbal Reasoning holds 2 pending Coding Decoding questions). The other way would drop those
  questions from the test, which breaks "nothing picked is left out".

## 12. Easy to understand: the rules every screen keeps

The owner's bar, in their words (2026-12-05): "the UI should be decreasing the cognitive load,
make sure everything is easy to do and understand, everything should be self-explanatory". These
rules apply to every custom-test screen and win over anything above that conflicts with them.

1. **Fewer ideas beat more power.** If a screen needs a new idea to be understood (a mode, a
   state, a special mark), look first for the design that does not need it.
2. **One verb for one action, everywhere.** The same thing is called the same thing on every
   screen and is done the same way.
3. **Students' words, not ours.** Never: recipe, pin, scope, bank, sitting, draw, facet, node,
   unassigned, attempt. Say what it is: "your test", "always include", "leave out", "what you
   picked", "the questions", "try", "topics".
4. **Nothing hidden.** No action that exists only behind a gesture, a long-press or an unlabelled
   icon. An icon that acts has a word beside it, or is one of the few a student already knows
   (close, back, search, share, more). A menu holds secondary things only, each named in full.
5. **Every button says what will happen; every number says what it counts.** "Start test", "See
   the 28 questions", "of 56 available", "12:58 left" — never a bare "OK" or "56". A button that
   only moves on ("Continue →") sits right under the receipt that says what is carried over.
6. **The default is already right.** A student who changes nothing gets a good test. Anything
   beyond the default sits one clearly labelled step away and can be ignored.
7. **One thing asked at a time**, with at most about five choices in view; longer lists are
   grouped, shortened with "Show all", or searched.
8. **Show, don't explain.** Prefer a live number, an example or the result itself to a sentence
   about it. When words are needed: one short line, where the student is looking, said once.
9. **Nothing to remember.** What the student chose stays in view in plain words (the bar), and is
   never asked for twice.
10. **Every action can be undone, and says so.** Nothing is lost by exploring.
11. **Nothing surprising.** The screen never changes something the student did not touch without
    saying what changed and why, in the place where it changed.
12. **One place for each thing** (2026-12-10). A choice is changed where it was made. No second
    screen, drawer or panel edits the same choice, and no step exists only to be walked through.
13. **What everyone decides is on the screen; what few change is one labelled tap away**
    (2026-12-10). The label says what is inside ("More options — Split into sections · Name your
    test"), and it opens by itself once the student has used it.

Decisions these rules have already made about words (the copy deck follows them):

| Was | Is | Why |
|---|---|---|
| "New questions, same recipe" | "New questions" with the line "Same topics and settings, questions you haven't had first." | "recipe" is our word; "different questions" was false for a small topic (R4) |
| "Same questions again" | "Same questions again" with the line "The exact questions you had, in a new order." ("The {N} you still have, in a new order." once a paper is taken down) | kept; the line says what it does |
| "Pin" / "Pinned" | "Always include" / "Always included" | says what it does |
| "Remove" / "Removed" (a question) | "Leave out" / "Left out" | "remove" sounds like deleting it for everyone |
| the tabs "All 28 · Pinned 2 · Removed 1" | "All 28 · Always included 2 · Left out 1" | the same words as the buttons |
| "Section timing: One clock / Each section" | "Timer: One for the whole test / One for each section" | says whose timer |
| "of 56" beside a stepper | "of 56 available" | a bare number is a question |
| "We'll draw 25 at random." | "We'll pick 25 at random." | "draw" is our word |
| "We could draw 22 of your 25. 3 questions left the bank …" | "We could only find 22 of your 25. You can start with these 22, or change your test." | "draw", "the bank"; no cause we do not know |
| "2 pinned questions are outside your picks. They're still in your test." | "2 questions you chose to always include are outside your topics. They're still in your test." | follows "Always include" |
| the summary of the test opened by a bare chevron on the bar, then by "Details" | no summary to open: the receipt is a line to read, and each part is changed where it was chosen (3.8) | one place for each thing (rule 12) |
| "START FAST · SSC MTS" | "READY-MADE TESTS · SSC MTS" | says what the rows are |
| "Palette" (an icon alone below 640 px) | "Questions" (a word under the grid icon) | nothing hidden |
| "Mark" / "Marked" | "Mark for review" / "Marked for review" | the submit dialog's words |
| "Visited" (palette legend) | "Skipped" | the result's word for the same tile |
| "clock" in the runner and the dialogs ("Its clock is running", "the clock keeps running") | "timer" ("Its timer has started: 19:51 left") | one word for it everywhere |
| "a clock per section" (share landing) | "a timer for each section" | Your test's "One for each section" |
| "Last: ✓17 ✗5 –3" (hub card), "17 right" (test page) | "Last try: 17 of 25 correct", "17 correct" | the result's tiles say "Correct" |
| "Try #2" (result) | "Try 2" | the test page's word |
| "Right 17" (review chip) / "✓ Right" | "Correct 17" / "✓ Correct" | the tiles' word |
| "2 more here have no topic yet. They stay with the chapter." | "2 more here have no topic yet, so this chapter moves as a whole." | says why its topics have no Move |
| "Sections are off — your picks now cover one subject." | "Sections are off — your picks now hold one topic." | it was not true: one subject of two chapters still divides |
| "Reasoning Ability and Problem Solving · 28 questions" on one line in "Your test" | "Reasoning Ability and Problem Solving", with "28 questions" on its own muted line under it (also "Everything in SSC MTS") | as on the section cards (rule 5); a long subject wrapped as "… Problem / Solving · 28 questions". (That drawer is gone since 2026-12-10; the rule stands for the section cards.) |
| three steps "Choose · Questions · Set up" | two steps "Topics · Your test"; the question list opens from Your test and closes with "Done" | a step nobody has to do is not a step (rule 12) |
| "See 137 questions →", then "Set up 25 questions →" | "Continue →" under the receipt "Reasoning · 137 questions" | one label that never changes; the number is said once, right above it |
| "Leave Everything ticked, or tick what you want. Tap a name to see its chapters and topics." | "Tick what you want, or keep Everything." | the opener under each name says what it does, so the sentence about it went |
| a parent row whose box ticks and whose name opens | the whole row ticks; "Show 3 chapters" is its own button | one row, one meaning |
| "⚙ Filter by year, paper and more ›" on its own row | the button "Filters" beside the search field, and a chip for each filter that is on | what is narrowing the counts is in sight, and one tap takes it off |
| "We've set everything up for you. Change anything you like." | "Start now, or change anything first." | says the two things the student can do |
| "What" (the block on Your test) | "Topics" | the name of the step that "Change" goes back to |
| "25 min · suggested", "Set my own" and "No timer" as three stacked radios | the same three in one row | three short choices read as one question |
| "Split into sections" and "Name" as two more blocks on Your test | the same two under "More options" | most students change neither (rule 13) |
| "BUILD YOUR OWN" + "Practise exactly what you need" + a boxed fact + ①②③ | "Start a new test" + one line + the fact as a line | one block answers "how do I start?" |
| "Start fresh" (on the restored-draft notice) beside "Start over" | "Start over" in both places | one verb for one action (rule 2) |
| "Show 137 questions" (the Filters panel's button) | "Done · 137 questions" | it closes the panel and shows topics, not questions; "See the 137 questions" on Your test is the one that shows them |
| "of 27 available · 1 always included" beside the number | "of 27 available" | the Topics card right above already says "1 always included · 1 left out" |
| "Picked up where you left off: Reasoning, 25 Q." | "Picked up where you left off: Reasoning." | "25 Q" was the size of the test, right above a bar that says "Reasoning · 28 questions": two counts of one topic to the eye (rule 5) |

## 13. Create custom test with AI: the second button and the window

Added 2026-12-11 (amendment 20), written from the code as built. The reasons are in `docs/custom-tests-ask-plan.md` (9.1 the button,
9.2 the window); the shapes, the codes and every word are in `docs/custom-tests-ask.md` (sections 8, 9, 11, 14); the words below are
quoted from `src/lib/customTests/ask/copy.ts`. The admin's card for it (Settings tab, after the Custom tests card) is not a student
screen and is not drawn here, as amendment 9.

### 13.1 The idea, in a student's words

"I type the test I want, the way I would say it to a friend: *percentage ke 20 sawal 15 min*. It sets up the test. If something is
missing it asks me, one thing at a time, with answers to tap. Then I press 'See your test' and I am on Your test, with everything
filled in. I can change anything there before I start."

Two things are said on the first screen and never change: **"This is not a chat bot."** and **"The AI does not write questions."**
The window finds questions in the papers already on MockSetu, through the same builder as everything else; it never makes one. It
understands English, Hinglish and Hindi written in English letters. Typing always works; every question also has answers to tap.

### 13.2 The button

Where: in the hub's start block, directly **under Build a test** and above the ready-made tests (3.1).

```
│ [         Build a test  →          ] │ filled purple (or outline, 3.2)
│ ( ✦ Create custom test with AI     ) │ tinted, thin border, min-h-12
│ Type what you want. The AI finds     │ muted, 14 px, wraps
│ questions from papers already on     │
│ MockSetu.                            │
```

- **The words.** "Create custom test with AI" on the button; under it "Type what you want. The AI finds questions from papers already
  on MockSetu." The line is the button's description for a screen reader.
- **The look.** The same width and height as Build a test (`min-h-12`, 48 px on one line, full width, `rounded-xl`, 16 px semibold),
  with a small sparkle icon (decorative) before the words. A light purple tint, a thin purple border, purple words. **With larger
  system text the label wraps, centred and balanced, onto a second or third line** (the height is a minimum, not fixed), and so do
  the labels of Build a test and of a guest's "Log in to build a test" above it, so the hub is never wider than the screen. The
  same holds for a returning student's cards: with big text on a small phone, the "Practise my N wrong" button on the Your
  mistakes card breaks onto two or three lines, so the page never scrolls sideways, and the purple Resume button stays inside its
  Continue card. At 360 px with 200 % text Resume is one line. Right after you tap it, while it loads, its arrow moves under the
  word. On the narrowest phones (320 px) with 200 % text, the arrow sits under the word all the time. At normal size both look
  exactly the same as before (contract decision 107). It is **never the filled purple
  button**: the hub keeps one filled purple button per screen (amendment 15), whether that is Build a test or Resume, so the second
  way in reads as a second way in, beside either.
- **Who sees it** (the admin's switch, "Who sees it"):
  - *On*: every student, and guests.
  - *Testers only*: a signed-in student on the admin's list. The button appears a moment after the rest of the block, when the
    question "is this student on the list?" has been answered. A student who is not on the list, a guest, and a student whose
    answer failed never see it.
  - *Off*, the feature's SQL not pasted, or the settings not read yet: nobody. No gap is left in the block.
  - A creator never sees it. While the hub is still finding out who is signed in, nothing is drawn: the button never flashes in
    and out.
- **Drawn off.** At the daily test limit it is grey, not purple at half strength, and cannot be pressed, exactly as Build a test is,
  and the hub's amber line ("You've built 20 tests today, the daily limit …", 5) is named as its reason. Its muted line stays.
- **A tap** opens the window over the hub (13.3). A second tap while it is open does nothing. **A guest's tap** goes to log in; after
  logging in the student lands on the hub and the window opens by itself, as if they had just tapped, if that was under 15 minutes
  ago. It never opens by itself later than that.
- **An admin switch turned Off** while a page is open leaves the button on that page until the settings are read again; the next
  read removes it, and the AI is not used meanwhile (the server refuses).

### 13.3 The window

- **A window over the hub, not a screen.** A phone: the whole screen, appearing at once, without a slide. From 768 px: a panel 440
  px wide, up to 720 px tall, in the middle, over the dimmed hub. It is a dialog in both sizes, never a bottom sheet: a sheet can be
  dragged away, which fights with the box and the keyboard. Reduced motion: it appears and goes at once.
- **Header.** The title "Create custom test with AI" on the left, Close (✕, a 44 px target) on the right. Nothing else.
- **While it loads.** The frame is part of the hub, so it appears at once. Under the header it says "Loading…" until the rest has
  arrived; the first time this can wait up to 1.5 seconds for the answer to "may the AI read this student's messages?", so that
  the line under the box (13.9) is never first drawn in one wording and then the other.
- **If the rest does not arrive** (a weak network, or the site was updated while the hub was open): "This did not load. Check your
  internet, close this and open it again." under the title, in place of the conversation. The hub is not affected. The next time it is opened it tries again; a
  conversation that was in progress is kept when only the drawing failed.
- **Where it sits in the history.** Opening pushes `/custom-tests?ask=1`, so the phone's Back closes it. Close, Escape and Back all
  end on the hub (13.11).

### 13.4 The first screen

Focus goes to the title, **not** to the box: the on-screen keyboard would cover the opening before it was read.

**An exam is known** (the library has one exam, or the student's exam is already remembered by the hub, 2):

```
│ Create custom test with AI         ✕ │
├──────────────────────────────────────┤
│ Type the test you want for SSC MTS,  │
│ like this:                           │ medium weight
│ ┌ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐  │ dashed purple frame, semibold
│   Topic, how many questions, how     │
│   many minutes                       │
│ └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘  │
│ The AI does not write questions. It  │ muted
│ finds them in the papers already on  │
│ MockSetu.                            │
│ This is not a chat bot. It cannot    │
│ solve doubts or explain answers.     │
│ You can check and change your test   │
│ before you start it.                 │
│ ┌──────────────────────────────────┐ │ three examples, one tap each,
│ │ Percentage, 15 questions, 20 min │ │ min-h 44
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ Percentage ke 15 sawal, 20 minute│ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ Reasoning, 25 questions, no timer│ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│ ┌────────────────────────┐ ┌───────┐ │ the box, then Send
│ │ Topic, questions, min… │ │ Send  │ │
│ └────────────────────────┘ └───────┘ │
│ Google's AI may read this. Do not    │ 13.9
│ type name, phone, e-mail.            │
```

- The **examples are made from the student's own exam**: a real chapter and numbers the exam can fill, never asking for more questions
  than it holds; the third is a subject with no timer. **A tap on an example sends it as typed**, exactly like typing it. They
  appear when the exam's topics have loaded, not before; if the topics cannot be loaded the thread says "The topics of SSC MTS did
  not load. Send or tap again." and the opening stands without examples.
- The three muted sentences are said **once per conversation**, never again for a second exam or after Undo.
- **The examples stand only on the opening of the exam the conversation is about now.** If another exam is named or tapped later,
  the earlier opening keeps its words but its three examples are not drawn (they were made for that exam, and a tap on one would
  be read against the new exam); no new opening is added. "Undo that" back to the first exam brings its examples back,
  ready to tap.

**No exam is settled** (several exams, none remembered): the three sentences come first, alone, then the question.

```
│ The AI does not write questions. It  │
│ finds them in the papers already on  │
│ MockSetu.                            │
│ This is not a chat bot. It cannot …  │
│ You can check and change your test … │
│ Which exam?                          │ semibold
│ ┌──────────────────────────────────┐ │ one tap each; the whole list,
│ │ SSC MTS                          │ │ it scrolls
│ │ JEE Main                         │ │
```

- "Which exam?" has no default: it stays open until an exam is tapped or named. A student who types instead is not asked twice;
  see 13.8 ("Tap your exam first. What you typed is kept.").
- Tapping an exam is the hub's own exam choice, so the hub behind the window (its exam chip, its ready-made tests, Build a test)
  follows it, and so does the next visit. After the tap the opening for that exam appears (its first line, the format, the three
  examples, which can be tapped at once) **without** the three sentences again, and every message typed earlier is read again for
  that exam (13.6).

### 13.5 A message and its reply

```
│        ┌───────────────────────────┐ │
│        │ percentage ke 20 sawal    │ │ what the student sent: right,
│        └───────────────────────────┘ │ light purple
│ Reading what you typed…              │ while it is read
```

- **While a message is read.** "Reading what you typed…" at the end of the thread; after 3 seconds "Still reading. This can take a few
  seconds." The answers and extra answers of the earlier reply are not drawn while reading, so nothing stale can be tapped.
  The box takes no second message until the first is answered (Enter held down, or two quick taps, sends one).
- **A reply** is, in this order: its **lines** (short, one idea each: what was set, a limit that changed a number, a word it could
  not place); the **extra answers** its lines offer (13.6); **the test so far** in one muted line, "SSC MTS · Percentage · 20
  questions · no timer" (the parts that are known, in the summary's order; shown under the last reply only, after a message or a tap,
  never beside the summary card or an ending); then **the one question** it needs answered, in semibold, with its answers under
  the thread (13.6). At most one question is open.
- **The order of questions**, when several are due: "Which exam?" → "What do you want to practise?" or "Which one?" → "Do you mean
  30 questions or 30 min?" or "Do you mean 2 hours or 2 min?" → "How big?", "How many?" or "How long?". Nothing already given is
  asked again.
- **A number typed as the answer.** With "How big?" open, "20" makes 20 questions; with "How long?" open, 20 minutes. Not when the
  same message names the other kind: with "How long?" open, "20 ganit ke sawal" asks "Do you mean 20 questions or 20 min?" instead
  of setting 20 minutes, and with "How big?" open, "20 kuch mast minute" asks the same (contract decision 104). A word like
  "second" is not taken as time here: "20, second attempt hai" with "How big?" open is 20 questions. A negative mark is never the
  answer: "galat par minus 1", "माइनस 1" or "-1" gets "Marks and negative marking cannot be set yet." and the question is asked
  again (decision 103). An answer typed beside such words still counts: with "How many?" open, "20 negative marking ke saath" makes 20
  questions and also says that marks cannot be set (decision 106). A number above 5 is never taken for the mark, unless "%",
  "percent" or "per cent" follows it: with "How many?" open, "negative marking 25" makes 25 questions, while "negative marking 25%"
  only says that marks cannot be set and asks again ("negative marking 25 per cent" sets nothing either, and also says it could
  not understand "per cent") (decision 106). A number with a word for questions or time before it stays that count or time beside
  a negative mark ("sawal 20 -1" is 20 questions), but not a mark per question: "har prashn 1 negative marking" and "sawal 0.25
  negative marking" only say that marks cannot be set (decision 103).
- **"Wrong" in a marking scheme is not the filter.** "galat" or "wrong" said about marks does not switch on "only questions you got
  wrong": "20 sawal 30 min negative marking for wrong answers", "galat par minus 1", "galat karne par minus 1", "+4 for right, -1 for
  wrong", "sahi +4 galat -1" and "negative marking for a wrong answer" set no filter (contract decision 105). "galat sawal do",
  "jo galat kiye the wo 20 sawal" and "galat -2 sawal" still ask for the questions the student got wrong, and so does "galat -20"
  (a minus sign before a number above 5 is not a mark). So do "galat 20 negative marking" and "my wrong answers 20 -1": a number
  above 5 between the wrong word and the marks is never the mark, so the wrong word there means the questions the student got
  wrong.
- **Lines the student may see in a reply** (copy deck, `docs/custom-tests-ask.md` 11): "Only 16 questions in these two chapters —
  set to 16." · "100 is the most in one test — set to 100." · "300 min is the most — set to 300 min." · "Could not find
  'thermodynamics' in SSC MTS." · "Could not understand 'thermodynamics'." (all the words of one message in one line: "Could not
  understand '12th' and '90% cutoff'."; four or more: the first three, then "and other words.") · "You haven't got any questions
  wrong yet." · "No 2021 papers yet." · "Nothing in these topics fits those filters, so they are dropped." · "They are mixed: 20
  questions. To set a number for each, open More options on Your test." · "Not answered, so the usual choice was used." (after
  the same question was missed twice) · "Part of what you typed cannot be set here."
- **Messages typed before an exam is chosen** (13.4). While "Which exam?" is open, what the student types is **kept**: up to five
  messages, the first and the newest four. "ok", "haan" and the like add nothing to what is kept, and the same message sent again
  straight after is kept once. Each answer says "Tap your exam first. What you typed is kept." (13.8). Once an exam is tapped or
  typed, every kept message is read again for that exam, in the order typed, and the answer is **one** reply: the lines the readings
  said (each once, in order), the links, "Use Practice mode", "Only questions not seen before" and "Make a short test on one subject"
  where a line offered them, and the question, answers and card of the last reading. A line that a number or the time was cut
  ("Only 5 questions in Percentage — set to 5.", "100 is the most in one test — set to 100.", "300 min is the most — set to 300 min.",
  "They are mixed: …") that a later message made untrue is left out: "percentage 20 sawal", then "maths", gives Maths with 20
  questions and no "Only 5" line. "100 is the most in one test — set to 100." stays as long as the number of questions is still
  the one it set, whatever the later messages did to the topics: "maths 500 sawal", then "reasoning", gives 100 questions and
  that line; "maths 500 sawal", then "20 sawal", gives 20 questions and no such line (contract decision 101). If one of the messages turns out to be about distress, the one reply is the helpline line alone,
  exactly as for that message on its own; what the other messages set is still kept. No question is left waiting behind that
  helpline reply: a student who then types "haan" gets "Could not understand that." and the question that is due, shown this
  time, and one who types "20" is asked "Do you mean 20 questions or 20 min?" (contract decision 97). One kept message is answered
  as it always was.
  If the exam's topics cannot be loaded part way, what was understood so far is shown as one reply, then
  "The topics of … did not load." A window closed during this shows nothing of it (13.11). "Undo that" after the exam tap goes back
  to "Which exam?" with the messages still kept, and any typed since stay kept after them (still once each). Tapping an exam again
  then reads them again, but a message that already went to Google once is not sent again: the phone reads it alone this time, also
  when another exam is tapped (contract decision 98). A student who typed "physics 20 sawal kuch mast sa", tapped JEE Main, tapped
  "Undo that" and tapped JEE Main again uses one of the day's messages, not two. What the AI said such a message was comes back
  with it: if the first tap gave the helpline answer, so does the next one, always; the stress line and the off-topic line come
  back too, unless the phone itself already ends that message another way. None of it sends the message to Google again
  (contract decision 99). A stress, off-topic,
  distress or personal-details message on its own is answered as usual and leaves the kept messages as they were. **"Make a short
  test on one subject"** lets go of them: it is the student's newest and complete choice, so what was typed before is never read
  into it ("Undo that" brings the messages back).
- **A tapped answer is newer than what was typed before it.** If the student taps "Use Practice mode" or "Only questions not seen
  before" while messages wait for the exam, those messages, read after the exam is tapped, do not change that setting back;
  everything else they say still counts. A message typed after the tap does change it, and "Undo that" on the tap gives the messages
  their say again.
- **A message typed under "Read on your phone. Nothing is sent to Google." (13.9) is never sent to Google**, not even when it is read
  again later (a kept message, a new day), whatever the line says by then.
- **A line under the answers.** "Do you mean 30 questions or 30 min?" offers only the minutes when the test already has
  every question its topics hold, and says why under the answers: "Percentage has only 5 questions." ("These topics have only 5
  questions." for several).
- **A request with nothing in it** ("make a test") is not called a mistake: the next question comes alone, without "Could not
  understand that."
- **A reply that already says why** is not called a mistake either: when a line says what of the message cannot be done or was not
  found ("You have no earlier tests saved yet.", "Could not find 'xyz' in SSC MTS."), "Could not understand that." and "Type like
  this: …" are not added under it. A message with no such line that cannot be read still gets both.
- **Personal details.** A message that holds a phone number, an e-mail or the like is never sent anywhere and never shown back in
  the thread: the reply is "Do not type phone numbers, e-mail or other personal details here. Type like this: Percentage, 15
  questions, 20 min."

### 13.6 Answers: what can be tapped, and what a tap does

Every answer says what it does ("10 questions", not "10"). At most five answers are in view, except the exam list, the topics list
and the subject list, which show everything and scroll. All of them are 44 px high at least and wrap inside a 360 px screen.

| Kind | Look | A tap |
|---|---|---|
| **One answer to pick** ("Which exam?", "How big?", "How long?" …) | full-width outlined buttons, purple border at 30%: "SSC MTS" · "25 questions · 34 min" · "25 questions · no timer" · "22 questions · fits 30 min" · "All 12 questions · 16 min" · "34 min · like the real exam" · "No timer" · "30 questions" · "All 5 questions" · "30 min" · "2 hours" · "2 min" | answers it at once; the tap appears as the student's own message ("25 questions · 34 min") and the next reply follows |
| **Several to tick** ("What do you want to practise?", "Which one?") | a list of tick boxes with the name and its count, "Percentage (9 questions)"; "Everything (180 questions)" is a plain button, one tap | nothing happens on a tick. Once anything is ticked, one button appears: "Practise this one" (one ticked) or "Practise these 3". It sticks to the bottom edge of the conversation while the list scrolls, and sits under the last answer once the end of the list is in view, so it never covers an answer. It sends what is ticked |
| **Extra answers** (they belong to a line of the reply, not to the question) | the same outlined buttons, **right under the reply's lines**, above the test so far: "Add all of Numerical and Mathematical Ability (180 questions)" under the "Only N" line · "Use Practice mode" under "This cannot solve doubts or explain answers. In Practice mode you see the right answer after each question." · "Only questions not seen before" under "It cannot make new questions. Your test uses questions from papers already on MockSetu." · "Make a short test on one subject" under the stress line | does that thing, as a tap does. Only the **newest** reply's extra answers can be tapped |
| **Skip** | a text link under the answers: "Skip — finish on Your test", once the topics are known | hands over to Your test with what is still missing set as the builder sets it (25 questions, or fewer if the topics hold fewer; the suggested time) |
| **Links** | text links under the answers: "Open the mock library" (for a full paper) · "Open My tests" (for "Your earlier tests are in My tests.", only when the hub shows saved tests under "My custom tests") · "Log in" (the server refused the student's session while this phone still holds one) | the library opens in place of the window, and Back does not bring the window back · the window closes and the hub scrolls to "My custom tests", which stands below the fixed top bar, focus on its heading · the phone's session is ended first, then the student goes to the login page and, after logging in, back to the hub, where the window opens by itself once (13.2, 13.8) |
| **"Undo that"** | a text link, beside the others, while the last step can be undone | takes the last message's or tap's change back, as the student's own "Undo that" in the thread |

A tick list starts with nothing ticked every time its question changes. After a tap on an answer, an extra answer or a link, the
answers it came from are gone, so focus stays inside the window, on the conversation (13.12).

**"Again".** A student who asks for "the same test as last time" gets a line that is true for them. With at least one saved test:
"Your earlier tests are in My tests." and the link "Open My tests". With none (the hub's "My custom tests" list is loaded and
empty, so the hub draws no such block): "You have no earlier tests saved yet." and no link. While the hub cannot say (its list is
still loading, or could not be read): "Your earlier tests are in My tests." and no link. What the hub shows when the next message
is read decides; it never changes a line already in the thread.

### 13.7 When nothing is missing: the summary card and the hand-off

```
│ ┌──────────────────────────────────┐ │
│ │ SSC MTS · Percentage · 5         │ │ the test, in one line
│ │ questions · 7 min                │ │
│ │ [       See your test →        ] │ │ filled purple, h-12
│ └──────────────────────────────────┘ │ a purple-tinted card
│ Undo that                            │
```

- The card says the whole test in one line ("SSC MTS · Percentage · 5 questions · 7 min", or "· no timer"), and has one button,
  **"See your test →"**. A test with nothing in it is never handed over.
- **The tap** writes what was understood where the builder reads it (`sessionStorage`, on this phone only) and **replaces** the
  window's place in the history with `/custom-tests/new?step=setup&ask=1`. The student lands on **Your test**, which opens with
  "Made from what you typed. Check it, then start." and, when the mode was not said, "Exam mode — change it below"; the topics,
  the number, the time and the mode are on their usual controls, and every one can be changed there (rule 12). The phone's Back
  from Your test goes to the hub, not to an empty window.
- If the phone already held a draft, the builder's "Started a new test. Your earlier choices were replaced." toast (6 seconds) offers Undo, as
  for Quick 10; Undo brings the old draft back and takes the hand-off's lines away with it. Undo only works while that replace is
  the last change.
- If the hand-off cannot be read ("Your typed request did not come through. Build your test here."), the student is on the builder
  as it would have been, with that line in amber. If the topics could not be read, "Try again" is there and a reload finds the
  hand-off again. A topic removed from the library since the student typed is left out, and Your test names it: "Some topics in
  this test no longer exist: Old Topic."
- A filter in the request ("sirf pyq", "wrong wala", a year) is part of the hand-off. "Only questions not seen before" and Practice
  mode are on Your test too.
- The card is a summary, not a control: the exam, topics, number and time only. After "Use Practice mode" or "Only questions not
  seen before" the card (and the test-so-far line) does not name them; Your test does (13.13).
- **A screen reader hears the card.** The card stands outside the conversation's live region, so the newest reply also says the
  card's line, hidden from sight, in the same words, while the card is on screen (a complete message, the last answer tapped, an
  extra answer tapped beside the card). Never in an older reply, after Undo, or while a message is being read. "See your test →" is
  not repeated there: it stays reachable as the card's button. The same is done for a question's note ("Percentage has only 5
  questions."), after the question.

### 13.8 Endings and failures: every line

An **ending** stops the message where it is, with one line, with the exams to tap again when none is settled. A **failure** keeps what
the phone understood and says how to carry on. No line says "I", "please" or ends with an exclamation mark.

| When | The words | Under it |
|---|---|---|
| Distress | "That sounds really hard. You can talk to someone right now, free, at any hour: Tele-MANAS, call 14416." with **14416** a link that calls (`tel:14416`) | nothing else, ever: no question, no card, no other line |
| Stress | "Exams are heavy. One small step helps." | the extra answer "Make a short test on one subject"; its tap asks "What do you want to practise?" with the subjects, one tap each (with no exam settled, "Which exam?" first), then the card for a 10-question test at the suggested time. Messages kept while "Which exam?" was open are let go by this tap (13.5) |
| Off topic | "This only makes tests. Type like this: Percentage, 15 questions, 20 min." (no exam settled: "This only makes tests." alone, as the example needs the exam) | the exams, when none is settled |
| Personal details | "Do not type phone numbers, e-mail or other personal details here. Type like this: Percentage, 15 questions, 20 min." (no exam settled: the first sentence alone) | as above |
| An exam the library lacks | "MockSetu has no NEET questions yet. You can practise:" (no name: "MockSetu has no questions for that exam yet. You can practise:") | the library's exams, one tap each |
| No exam settled, none named (also over a settled exam while a message is kept) | "Tap your exam first. What you typed is kept." | the exams, one tap each; the message is kept with the earlier ones (up to five, 13.5) and read for the exam tapped or typed |
| The builder cannot do it | "Difficulty cannot be chosen yet." · "Marks and negative marking cannot be set yet." · "This cannot solve doubts or explain answers. In Practice mode you see the right answer after each question." · "It cannot make new questions. Your test uses questions from papers already on MockSetu." · "Full papers are in the mock library." · "Questions are in English only for now." · "Your earlier tests are in My tests." (or, for a student with no saved test, "You have no earlier tests saved yet.", 13.6) · "Part of what you typed cannot be set here." | the answer or link that fits (13.6). When the message also holds a topic, a number or a time, reading goes on with the rest; when it holds none of these (years, a filter or a mode alone do not count), the message ends there, with the exams when none is settled. "Part of what you typed cannot be set here." alone never ends a message |
| Google's AI is busy | "Google's AI is busy right now." | then, when something was understood, "Here is what MockSetu understood. Check it before you start." else "Type like this: Percentage, 15 questions, 20 min. Or close this window and tap Build a test." (with no example: "Or close this window and tap Build a test."). Every failure line ends this way: on a phone the window covers the whole screen, and Build a test is behind it |
| The AI could not read it | "The AI could not read this." | as above |
| The student's messages for the day are used | "You have sent 20 messages to the AI today, the most for one day. You get 20 more tomorrow." (the admin's number). When the admin has set that number to 0, the student has sent nothing, so the line is "The AI cannot read more messages today." instead (contract decision 108); if the admin changes the settings during the day, that sentence can then be said twice in one conversation, once for each limit (known and accepted) | as above; said once, then the phone reads alone |
| The site's messages for the day are used | "The AI cannot read more messages today." | as above; said once |
| The server refused the session (a 401) while the page still holds one | "Log in again to use the AI." | as above, with "Log in": that link ends the session this phone holds, then opens the login page (13.6). If ending it fails or takes over 3 seconds the student still reaches the login page. A sign-out the page itself sees is not this row: it closes the window (13.11) |
| The day's test limit is met in the middle | "You have reached today's limit for custom tests. Try again tomorrow." | the box is switched off: it takes no typing, a screen reader is told it is unavailable, it keeps focus, and nothing more can be sent. Nothing else is offered after it: no "Undo that", no question, no answer buttons (not even "Make a short test on one subject" from an earlier message), no Skip. "Open My tests" or "Open the mock library", if an earlier message brought them, stay and work. It stays so until the page is loaded again (contract decision 109) |
| The exam's topics did not load | "The topics of SSC MTS did not load. Send or tap again." | the student's message is kept; the next send or tap tries again |

When the AI cannot be used for a student (the limit, the switch off, a failed check), **nothing breaks**: the phone reads the message
alone and the line under the box says so (13.9). If something unexpected goes wrong inside a step, the thread gets the same
"did not load" line instead of silence (it names topics even when the cause is another), and the next press works.

### 13.9 The box and the line under it

- **The box.** One line high, 300 characters, growing as the student types up to about five lines (`max-h-32`, 128 px) and then scrolling inside itself.
  While the on-screen keyboard is open the cap is lower (`max-h-20`, 80 px), so the reply being answered stays in view above the box.
  Empty, it says "Topic, questions, minutes" in 14 px; typed text is 16 px (a smaller size makes iPhones zoom the page). Its
  accessible name is "Type here: topic, questions, minutes". **Send** (44 px) is dimmed until there is something to send.
- **Keys.** Enter sends. Shift+Enter is a new line. An Enter pressed while a typing helper is composing a word never sends: either
  the browser says it is composing (`isComposing`), or the key's code is 229, because Safari ends the composition before the Enter
  that picks the word. The text stays in the box. An Android keyboard that sends Enter as code 229 adds a line instead of sending;
  Send sends.
- **What is typed is kept** while the window is closed and opened again. A message that was being read when the window closed
  comes back into the box, once.
- **Under the box, always, one line that is true for this student now:**
  - "Google's AI may read this. Do not type name, phone, e-mail." A tap opens the full text — "Do not type your name, phone number
    or e-mail. Google's AI (Gemini) may read what you type. Google may use it to make its products better, and people at Google
    may read it. MockSetu does not save what you type." — which is **already open the first time** this line is shown on this
    phone, then a tap away (the line is a button, 44 px, `aria-expanded`, which says what is shown). **While the on-screen keyboard is
    open the full text is not drawn**, so the question stays in view on a small phone; the short line stays and is still the button,
    and the text is back when the keyboard closes if it was open (a tap on the line with the keyboard open marks the text open; it
    shows once the keyboard closes).
  - "Read on your phone. Nothing is sent to Google." when the AI will not be used for this student for now: their messages for the
    day are used, the site's are, the switch went off, the check failed, the session ended, or the exam's topics are too many to
    send (the outline does not fit, contract section 3). While the answer is still out the line says the first
    wording, because a message sent at that moment may be read by Google. **The line shown when Send is pressed is final for that
    message:** typed under "Read on your phone. Nothing is sent to Google.", it is never sent, also if it is read again later (13.5).
- The thread and the box are hidden from the page's analytics recording (`data-clarity-mask`): they hold what the student typed.

### 13.10 After the hand-off: Your test

See 13.7. What the builder shows is the builder's own (3.9): the window never sets anything the builder cannot show. The builder
reads a request it cannot use (for example an exam since removed) as "Your typed request did not come through. Build your test
here.", never as a half-filled test.

### 13.11 Closing, opening again, leaving

- **Close, Escape and the phone's Back** all end on the hub. From 768 px a click on the dimmed hub outside the panel closes it
  too, the same way as Close (the dialog's own rule; nothing is lost, see the next point). Close goes back one entry when the hub pushed the window; a second
  press before the first has landed replaces the address with the hub instead, so two quick presses cannot leave the hub.
- **Focus goes back** to the "Create custom test with AI" button that was tapped (or pressed), after Close, Escape or the phone's
  Back; when the window was opened from the address (a reload, a link, Back or Forward) and nothing had focus, to the hub's button.
  "Open My tests" lands on the "My custom tests" heading instead, even when a button opened the window. If the opener has left the
  page, focus goes to the hub's button; if that button is off (the day's limit), focus is left where the browser puts it.
- **Opening it again** shows the same conversation, the card and the typed text, for as long as the hub stays on screen. Leaving
  the hub ends the conversation. A different account signing in starts a new one. **So does a sign-out the page sees**: the window
  closes with it, the address goes to the plain hub, and nothing of the conversation is kept; signing in again starts an empty one.
- A message being read when the window closes is cancelled as a whole (also a run of kept messages being read again, 13.5): the
  conversation goes back to what it was before that message, and its words come back into the box.
- **On close**, when the phone itself answered some messages, the window tells the server how many (counts only, never the
  words), once.
- **A reload** with the window open opens it again with an empty conversation; a link with `?ask=1` opens it only for a student
  who may use it, else lands on the plain hub.

### 13.12 The keyboard, focus and the screen reader

- **The on-screen keyboard.** On a phone the window's height follows the visible part of the screen, so the box stays above the
  keyboard. When the visible height is under three quarters of the screen the keyboard is "open": the summary card shrinks to its
  one line (no button) so the box and the line under it stay in view; "See your test →" comes back when the keyboard closes. From
  768 px there is no such rule. The window takes the visible height at once, with no slide (contract decision 79). The full
  privacy text is not drawn and the box takes its lower cap while the keyboard is open (13.9), so on a small phone (320 × 380, or
  320 × 300) the question stays readable above the box and nothing is cut off.
- **Pinch zoom is not the keyboard.** A student who pinch-zooms the page to read the 14 px text makes the visible area smaller
  too. While the page is zoomed (over 1.01 times) the window does not follow the visible area at all: the panel stays the whole
  screen, nothing counts as the keyboard, and "See your test →" stays.
- **Scrolling.** After every change the newest item scrolls into view **from its top**: the opening's first line, a reply's lines and
  its question. Scrolling to the very bottom would show a 360 px screen the last answers alone, with the question that asks them
  above the fold. Smooth, except under reduced motion. The same happens when the on-screen keyboard opens, changes height or
  closes: the reply the student is about to answer stays in view above the box instead of going under the keyboard.
- **A hardware keyboard.** Tab goes through what is on the screen in page order: the examples or the answers, the box, Send, the
  line under the box, then Close. Enter sends, Shift+Enter makes a new line, Escape closes.
- **Focus.** On open: the title (not the box). The dialog keeps focus inside, closes on Escape and returns focus to the button that
  opened it (13.11: the dialog has no trigger of its own, so the window puts it back itself); "Open My tests" instead lands on the
  hub's "My custom tests" heading. After a tap the answers it came from are gone: focus goes to the conversation as a whole, not
  to the newest reply and not to the page behind. When the day's test limit is met mid-chat, the box is switched off (`readOnly`
  and `aria-disabled`, never `disabled`), so it keeps focus and focus does not fall out of the window.
- **Screen reader.** The window is a dialog named "Create custom test with AI". The conversation is one polite live region named
  "Conversation" (`role="log"`), so each reply, "Reading what you typed…" and each trouble line is read as it arrives. "Loading…"
  is a status; "This did not load…" an alert. Every button is named by its words; Close is "Close"; the helpline link is named
  "14416". The box is named "Type here: topic, questions, minutes". A button that cannot be used yet (Send with nothing typed,
  an example while the box cannot take a message) says so with `aria-disabled` and keeps focus. The summary card's line and a
  question's note are said inside the newest reply, hidden from sight (13.7), because the card and the note stand outside the live
  region.
- **Large text (200 %).** Long names wrap inside the screen (nothing widens it), every target is at least 44 px, the helpline number
  inside its line is the one smaller target. On the hub the three buttons (Build a test or "Log in to build a test", and the AI
  button) wrap too, and so do a returning student's "Practise my N wrong" and Resume, so the hub is never wider than the screen
  (13.2). The promise is for phones, 320 and 360 px; the one exception there is 320 px with 200 % text, where the site's own top
  bar makes the page 344 px wide (13.13). At 768 px with 200 % text the library's tab row above the hub makes the page wider; that
  row is older than this feature.

### 13.13 Known and accepted

- The phone alone does not read a known name with an unknown word beside it ("jaldi se percentage ke sawal do" answers "Could not
  understand 'jaldi' and 'percentage'." and asks what to practise); the AI reads it. A wrong number is worse than being asked. The
  phone's own word list is short on purpose: "पिछली बार वाला टेस्ट" or "pichli baar" is not read as "again" by the phone; the AI
  reads them.
- An extra answer stands after **all** the lines of its reply, not under its own line when another line follows it.
- A thread that cannot start twice in a row with the same text does not bring the second copy back into the box.
- Another account signing in while the window is open: a tap made in that instant goes to the restarted conversation.
- **Settled (it was open before):** "Open My tests" for a student with no saved test. The window now says "You have no earlier tests
  saved yet." with no link for such a student (13.6); with the hub's list still unknown it gives the old line and no link.
- **Settled (it was open before):** a click outside the panel from 768 px closes the window, the same way as Close (13.11). Nothing
  is lost: the thread and the unsent text come back on the next open.
- **Settled (it was open before):** after "Use Practice mode" or "Only questions not seen before" the test-so-far line and the summary
  card name the exam, topics, questions and minutes only, not the mode or the filter; "Your test" shows them (13.7).
- **Settled:** after a tap, focus goes to the conversation as a whole, not to the newest reply (13.12). A phone held sideways that is
  768 px wide or more gets the panel, not the whole screen (13.3). A refused request to the function still counts in the admin
  card's figures.
- **Settled (it was open before):** when several kept messages are answered by the helpline line alone (13.5), no question waits
  behind it unseen: the student's next "haan" sets nothing and gets the question shown, and a bare "20" is asked about ("Do you
  mean 20 questions or 20 min?"), so no summary card appears by surprise. After a single distress message the question the
  student had already seen stays open, as before (contract decision 97).

Known and accepted, each for its reason:

- Going Back onto the window's history entry after more than five minutes away may show the window for a moment and close it, if
  the admin has switched the feature Off or the day's test limit was reached meanwhile. The window closes itself as soon as the
  fresh status arrives, and nothing can be sent in that moment. A reload is not affected (contract decision 41).
- "maths 10 और reasoning 5 और सवाल" reads like its romanised twin "maths 10 aur reasoning 5 aur sawal", not as a split: nothing is
  filled wrongly, and that reading was already so.
- "percentage 5 सवाल और" and "5 सवाल और दो" read like "percentage 5 sawal aur" and "5 sawal aur do": "5 more". With no number of
  questions known yet, the reply says "Could not understand 'सवाल'." (or 'और') and asks "How big?" again; nothing is set wrongly.
  After "percentage ke 20 sawal 15 min" the same words make 25 (contract decision 80).
- A list of number ranges joined by dashes, with no comma between them and ten digits or more in all ("q 101–150 201–250",
  "1500–2500–3500", "100–200–300–400 marks ke sawal"), is refused as personal details, because it cannot be told from a phone
  number split by a dash ("91234–95678"). "q 101–150, 201–250" with a comma, "q 1–50 51–100" and "rank 1500–2500" go through.
  Refusing costs one retyping; a phone number sent to Google cannot be called back (contract decision 32).
- **Marks and negative marking** (marks cannot be set; contract decisions 102, 103, 105, 106). In each case below the student sees
  what was set on the one page before the test starts and can change it there.
  - "ank 20 percentage ke sawal" or "अंक 20 प्रतिशत के सवाल" is read as marks, so the 20 is not the number of questions and the
    window asks "How big?". "ank 100 ka mock" only says that marks cannot be set. "20 अंकों की श्रृंखला", "ank 1857" and "ank 10
    10" are read as marks.
  - "sahi par 4 galat par minus 1": the 4 is taken as a free number, so the window may ask "Do you mean 4 questions or 4 min?".
    "20 -1" with nothing else is read as a marking scheme: nothing is set and the question is asked again. "maths minus 2
    chapters" is read as negative marking.
  - "galat par 1 katega" (a cut word with no marks word) is not read as negative marking: "galat" there asks for the questions
    the student got wrong.
  - An answer beside another thing that cannot be done ("20 hard" with "How many?" open) gets that line, and the question is
    asked again. "5 negative marking" with "How many?" open: the 5 is taken as the mark (1 to 5 always are), and the question is
    asked again.
  - When a message ends with the line that marks cannot be set, only the exam it names is kept: a year, a paper type or "galat
    sawal" typed in the same message is not set ("2024 ka paper -1", "galat sawal do, galat par minus 1", "naye sawal, galat par
    minus 1"), unless the message also gives a topic, a number of questions or a time.
  - "sawal −20" typed with the long minus sign while "How long?" is open asks "Do you mean 20 questions or 20 min?"; "2024 -25"
    and "2023 -24 ka paper", with a space before the dash, take the 25 or 24 as a number, not as a session. "(-1)", "-1 -2",
    "physics-1" and "paper-1" are not read as negative marking: the number in them is read as a plain number.
  - Some ways of saying "wrong" in a marking scheme still switch on "only questions you got wrong": a full English sentence with
    a verb between the words ("each wrong answer carries negative marking", "1 mark is deducted for each wrong answer", "wrong
    answers will get -1"), "galat ho to minus 1" or "agar galat to minus 1" beside a number of questions, a scheme with no sign
    and no marks word ("sahi 4 galat 1"), "galti" or "mistakes" ("har galti par minus 1"), and "har galat par 10 number katenge"
    ("number" is not a marks word, and the 10 is a free number).
  - The other way round, a few switch it off although they can be read either way: a "no" after the scheme ("galat negative
    marking ke bina", "galat -1 ke bina", "galat negative marking nahi") sets no filter and says it could not understand "bina"
    or "nahi"; a number straight before "galat" ("20 galat negative marking") sets no filter and the 20 is read as any number.
    A sign stuck to the word ("wrong:-1", "galat=-1", "galat(-1)") keeps the filter, and the 1 is read as a plain number.
  - "sawal 1 negative marking" makes 1 question and "sawal 4 negative marking" 4 questions, beside the marks line.
  - "25% negative marking" (the percentage before the words) quotes "25%" as not understood beside the marks line. "25 प्रतिशत
    नेगेटिव मार्किंग" takes "प्रतिशत" for the topic Percentage and the 25 for a free number. After the words, only "%",
    "percent" and "per cent" make a percentage: "negative marking 25 percentage" picks the topic Percentage and a free 25,
    "negative marking 25 pratishat" a free 25. "1/4th negative marking" while "How many?" is open takes the 1 as the number of
    questions.
  - With AI reading on, a number the phone takes as the answer to "How big?" may also come back from the AI as minutes; the test
    then has both, for example 20 questions and 20 min. This is older than the last round.
- "percentage 20 -1 negative marking" takes the 20 into the marking scheme (it cannot be told from "4 -1"); "2 number wale" is a bare
  number ("number" is too ambiguous to take as marks). A phone number joined by the minus sign U+2212 or a bullet is not caught as
  personal; nor an ISO date, spaces inside a date or around the "@".
- A bare number kept and followed by a message that sets a time is let go, and "How many?" is asked: a number is never guessed.
- When loading the filtered counts fails while several kept messages are read again, each later reading that needs them adds its
  own "did not load" line, and the question in view can be one an earlier reading asked; the next message or tap settles it. A
  typed exam that also ends in a line ("jee main full paper") keeps its own reply before the run's one reply, and an earlier
  reading's "Add all of …" answer is not carried into it.
- If the AI button that opened the window is off by the time the window closes, focus is left where the browser puts it. With the
  keyboard open, a tap on the short privacy line only marks the text open; it shows when the keyboard closes.
- When the server cannot be reached to end the session (a network error or a 5xx), the browser's own sign-out keeps the session, so
  after the window's "Log in" the login page may send the student back to the hub; the next tap tries again.
- A student at 320 px with 200 % text gets a page 344 px wide because of the site's own top bar, not because of the hub's buttons.
- A real browser reload may not send the closing note, so a message's phone counts can be lost; counts made while signed out are
  not sent.
- After "Undo that" and a second exam tap, the messages typed before the exam are read on the phone alone (each goes to Google
  once, 13.5). Words only the AI understood the first time come back as "Could not understand …", so a topic only the AI
  recognised is not set again. Typing the message again once the exam is chosen sends it, as a new message. The helpline
  answer, the stress line and the off-topic line are the exception: they come back as they were (13.5). The phone's own counts of
  such a message are counted again at each tap.
- With AI reading on, words left over beside a line that says what cannot be done or was not found are not mentioned (13.5): the
  phone quotes left-over words only when it reads a message alone.
- With the AI not reading (the student's or the site's messages for the day used, or AI reading stopped), "same test as last
  time" gets the right line ("You have no earlier tests saved yet.", or "Your earlier tests are in My tests." with its link) and
  then also "Could not understand 'as'.": the phone names every word it did not use. "same test again", "same test like last
  time" and "dobara" end cleanly; with AI reading on the extra line does not appear (contract decision 95).
- After the day's test limit line (13.8) the window stays closed to new messages until the page is loaded again, also the next
  day if the page was left open overnight. If the AI read an earlier message of the same group of kept messages as distress, the
  student sees the helpline answer alone, the box off and no limit line (contract decision 109).
- "Type like this: …" can stand twice in one reply when two kept messages are read together and both lines carry the example
  (not understood, the AI busy, the AI could not read it, off topic, log in again). Both lines are true; this is older than the
  last round.
