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
   drawer's button ("Show 137 questions") and the test bar always use the exact ticked count.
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

---

Skeleton: **Wizard** (ranked first by the craft and builder judges, a close second by the first-time-student judge). From
**Coach**: two "Start fast" shortcuts that fill the builder and open it on Set up, the visible "Everything" row, "Undo that",
Share on the result, the slow-network line, create + start in one call. From **Composer**: idempotent create, pins that survive
scope changes, the honest section clock, stable list order, draft restore, the all-gone state, AA amber. Read with
`docs/custom-tests-plan.md` sections 1–6.

Examples: today's bank (SSC MTS, 7 papers, 630 Q: Maths 138, Reasoning 137, GA 168, English 169, 18 untagged); chapters, topics,
"2024" and other exams are illustrative. 360 px wireframes are 38 characters wide inside the frame.

## 1. The design, and the principles

The builder is the owner's three movements as three numbered steps: **Choose → Questions → Set up**. Each screen asks one
question in its heading with a sensible answer already filled in, and one purple button in the thumb zone names the next step
and its number ("See 137 questions →", "Set up 25 questions →", "Start test"). Above it the **test bar** is a receipt: it always
says what is being built, in the student's words, and its "Details" opens "Your test" with a Remove on each part. Depth (chapters, topics, filters,
pins, sections, section clocks) sits one level below the simple choice it refines. For speed, the hub's **Start fast** rows
(Quick 10, or one subject) fill the same builder and open it on Set up: a first test is three taps away, and the full path is
one "Change" or "See the questions" away. Taking the test is the mock simulator's CBT screen with the palette in the bottom bar;
the result leads with correct, wrong and skipped.

1. **One question per screen, already answered.** A default is always selected; the primary works at once.
2. **The button names the next step and its number.** Never a bare "Next"; the number is the one the next screen opens with.
3. **The bar is a receipt, not a control panel.** It shows the test and opens the recipe; it holds no setting that lives nowhere
   else.
4. **Shortcuts fill the builder; they never replace it.** A Start fast row is a filled-in draft on step 3: same URL, same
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
| `/custom-tests/new?step=exam\|choose\|questions\|setup` | Builder; step in the URL, draft in localStorage |
| `…/new?step=setup&quick=quick10` / `&quick=subject:<key>` | Builder prefilled by Start fast (`quick` removed with `replace`) |
| `…/new?step=setup&from=<testId>` | Builder prefilled from a saved test's topics and settings ("New questions") |
| `/custom-tests/:testId` | Test page |
| `/custom-tests/:testId/attempt/:attemptId` | Runner |
| `/custom-tests/result/:attemptId` | Result and review |
| `/custom-tests/s/:code` | Share landing (anon allowed) |

All lazy, `noindex`, `/custom-tests` disallowed in `public/robots.txt`. The library tab row gains "Custom Tests" (≥ 400 px) /
"Custom" (< 400 px).

**Journey.** Hub → build (wizard or Start fast) → CBT runner → result ("Practise my N wrong") → back to the hub, where Continue
and Your mistakes sit *above* the unchanged starting points. Share: test page or result → WhatsApp.

| Path from the library tab to question 1 | Taps | Sequence |
|---|---|---|
| Start fast, one subject | **3** | Custom tab → "Reasoning Ability and Problem Solving" (25 questions · 25 min) → Start test |
| Start fast, Quick 10 | **3** | Custom tab → "Quick 10" → Start test |
| Full wizard, one subject | 6 | Custom tab → Build a test → tick Reasoning → See 137 questions → Set up 25 questions → Start test |
| Full wizard, whole syllabus | 5 | as above, no tick |
| Day 2, new questions for a saved test | 3 | Custom tab → "New questions" → Start test |

With several categories, the hub's exam chip is chosen once and remembered (+1 tap the first time).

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
│ BUILD YOUR OWN                       │ pill #6C3EF4/10
│ Practise exactly what you need       │ Jakarta 22/28 bold
│ Pick topics from real exam papers,   │
│ choose how many and how long.        │
│ ┌──────────────────────────────────┐ │
│ │ 630 questions from 7 SSC MTS     │ │ muted card, tabular digits
│ │ papers                           │ │
│ └──────────────────────────────────┘ │
│ [         Build a test  →          ] │
│  ① Choose what to practise           │ first visit only
│  ② See the questions                 │
│  ③ Set it up and start               │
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
- **Fact card.** One category: "{q} questions from {p} {category} papers". Several: "{q} questions from {p} papers in {e} exams"
  ("12,480 questions from 140 papers in 22 exams"). **Build a test** → `/custom-tests/new`, step `exam` if the bank has > 1
  category, else `choose`, with the hub chip's category preselected.
- **Start fast** (on screen "READY-MADE TESTS", UX 12). One category: label "READY-MADE TESTS · {category}". Several: "READY-MADE
  TESTS IN" + chip "(SSC MTS ▾)" opening the exam
  picker drawer (single select, grouped by exam group, "Search exams" field when > 12 categories). Default: last used
  (localStorage `ct-hub-cat`), else most questions.
  - "Quick 10" row when the category has ≥ 10 questions → `?step=setup&quick=quick10`.
  - Subject rows: level-2 rows of `custom_test_tree({categories:[cat], language})` with `n ≥ 10`, tree order, first 4; if more,
    a fifth row "Choose from all {n} subjects ›" → `?step=choose`. Each → `?step=setup&quick=subject:<key>` and says the test it
    makes: "{N} questions · {m} min" (25, or all there are, at the exam's pace). Hidden for guests. Same query
    key as the builder's tree, so going on to build costs no extra call.
- **768:** ①②③ become three small cards in a row; Start fast rows a 2-column grid. **1280:** left 5/12 (pill to steps), right
  7/12 (Start fast card).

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
│ (Start block as 3.1, without ①②③)    │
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
│ ✕  (SSC MTS ▾)      Step 1 of 3      │ h-14; ✕ asks (4.9)
│ ▬▬▬▬▬▬▬▬▬▬▬  ▭▭▭▭▭▭▭▭▭▭▭  ▭▭▭▭▭▭▭▭▭▭▭ │ progress; body scrolls
├▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓┤
│ Reasoning · 137 questions  Details ⌃ │ receipt row 44 px → Your test
│ [ ‹ ]  [ See 137 questions  →      ] │ Back 48×48, primary flex-1
```

Bar 104 px + safe area; the body has equal bottom padding. Exam chip: static text with one category; with several it goes to
step `exam`. Steps: 1 "Choose", 2 "Questions", 3 "Set up"; ≥ 400 px the frame reads "Step 2 of 3 · Questions". ‹ hidden on the
first screen of step 1. **768:** content max 640, receipt and buttons on one line. **1280:** bar hidden; a 360 px sticky right
rail "Your test" shows the recipe (3.8), Back and the primary.

### 3.4 Step 1 · Which exam? (only when the bank has more than one category)

```
│ Which exam are you preparing for?    │
│ (SSC 1,132 Q)(Banking 2,140 Q)(Ra… → │ groups, h-11, scroll-x
│ ☑ SSC MTS                     630 Q  │ whole row ticks, h-14
│   7 papers                           │ (more rows alike)
│ Tick more than one to mix them.      │
│ Questions in  (●English)(○Hindi)     │ only if > 1 shared language
├▓ SSC MTS · 630 questions  Details ⌃▓┤
│▓ [ ‹ ]  [ Choose topics  →       ]  ▓│
```

Only groups and categories with questions. "Search exams" above the list when a group has > 12 categories. Another group's
category → AlertDialog (4.3). **768/1280:** 2/3-column grid of checkbox cards.

### 3.5 Step 1 · What do you want to practise? (the tree)

```
│ What do you want to practise?        │
│ Leave Everything ticked, or tick     │ one line, said once
│ what you want. Tap a name to see its │
│ chapters and topics.                 │
│ ┌ 🔍 Search topics, e.g. Percentage ┐│ h-11
│ (⚙ Filter by year, paper and more ›) │ 44 px row
│ Questions in (●English)(○Hindi)      │ only if exam step skipped
│ ☑ Everything in SSC MTS        630 Q │
│ ☐ Numerical and Mathematical   138 Q │ [48 px box][rest opens]
│   Ability   (Show 2 chapters ⌄)      │ the opener says what it does
│ ☐ Reasoning Ability and        137 Q │
│   Problem Solving (Show 3 chapters ⌄)│
│ ☐ General Awareness · English …      │ (two more rows alike)
│ Everything includes 18 questions     │ only if untagged > 0
│ that have no topic yet.              │
├▓ Everything in SSC MTS · 630… Details▓┤
│▓ [ ‹ ]  [ See 630 questions  →   ]  ▓│
```
Opened, mixed:
```
│ ▣ Reasoning Ability and  48 of 137 Q │ sticky under search
│   Problem Solving  (Hide chapters ⌃) │
│   ▣ Verbal Reasoning    48 of 74 Q   │
│     (Hide topics ⌃)                  │
│      ☑ Analogy                  14 Q │ leaf: whole row ticks
│      ☐ Classification           12 Q │
│      ☑ Coding-Decoding          16 Q │
│   ☐ Non-verbal Reasoning        31 Q │
├▓ Reasoning (3 topics) · 48 … Details▓┤
```

- **Targets.** Parent rows (subject, chapter): a 48 × 48 checkbox zone at the left ticks; the rest of the row (name, count,
  and the purple "Show 3 chapters ⌄" / "Hide chapters ⌃" under the name) opens/closes — never a bare chevron (UX 12 rule 4).
  Every count carries its unit: "138 Q", "48 of 137 Q" (read out "questions"). Leaf rows and the Everything row: whole row
  ticks.
- One subject open at a time; the open subject row is `position: sticky` under the search field. Indent 16 px a level. Names
  wrap, never truncate. Rows with `n = 0` are not rendered.
- **Search** (≥ 2 characters, 150 ms debounce, client-side over the loaded tree, case- and accent-blind, any level, max 50): the
  tree is replaced by "{n} matches" and a flat list of tick rows, each with its path muted under it ("Maths › Arithmetic").
  Clearing the field restores the tree as it was. No match: "No topic called "percnt". Try a shorter word."
- **One line under the heading**, at every visit: "Leave Everything ticked, or tick what you want. Tap a name to see its
  chapters and topics." (The first-visit line "New here? Tick one subject…" is gone: it told a first-timer to tick one subject
  while the default, Everything, already works — UX 12 rules 6 and 8.)
- **768:** wider rows. **1280:** rail on the right. One tree component at every width.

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
│ [       Show 137 questions         ] │ closes; live count
```

Every value shows its yield under the other filters; zero values hidden; one-value facets are sentences. Filters apply as tapped
(tree refetch, 300 ms debounce); the button only closes. Papers: year desc then name; "Search papers" when > 20. History row
hidden when both counts are 0. With nothing on the row reads "⚙ Filter by year, paper and more ›"; with one filter it names it
("⚙ Filters · Year 2024 ›"), with more "⚙ Filters · 2 on ›", and the receipt adds "· 2 filters".

### 3.7 Step 2 · Here are your questions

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
├▓ 136 questions · 2 always incl… Det.▓┤
│▓ [ ‹ ]  [ Set up 25 questions  → ]  ▓│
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
- **Always included outside the picks** (≥ 1): notice at the top of step 2 and in "Your test": "2 questions you chose to always
  include are outside your topics. They're still in your test. (See them)" → that view.
- **Capped**: the line under the heading becomes "Showing the first 2,000 of 12,480. Your test still picks from all 12,480.";
  the pager stops at page 100.
- **768:** 3-line previews, labelled actions on the right. **1280:** list in the 720 column, rail at right; ↑/↓ move between
  rows, Enter opens, P pins, X removes.

### 3.8 "Your test" (tap the receipt or "Details ⌃"; the "Your test" rail at 1280)

```
│ Your test                      (✕)   │
│ Exam      SSC MTS          (Change)  │ → exam/choose step
│ Topics    Reasoning › Analogy,       │
│           Coding-Decoding ·          │
│           48 questions     (✕ Remove)│ 44 px, a word on each
│           Numerical and Mathematical │
│           Ability · 138 questions    │
│                            (✕ Remove)│
│ Filters   Year 2024        (✕ Remove)│
│ 2 always included · 1 left out (View)│ → step 2, that view
│ Size      40 questions · 40 min ·    │ step 3 only
│           Exam mode                  │
│ (Start over)                         │ asks first
```

Each "✕ Remove" takes that part out wherever it was made, leaving a 32 px stub "Removed Year 2024 · (Undo)" for 6 s, and runs
the invalidation rule (4.8). "Start over" asks "Start over? Everything you picked and set for this test will be cleared."
Never stacked: "(View)" and "(Change)" close the drawer before navigating.

### 3.9 Step 3 · Your test is ready

```
│ Your test is ready                   │ a default, not a form
│ We've set everything up for you.     │
│ Change anything you like.            │
│ What   Reasoning Ability and (Change)│ → choose step
│        Problem Solving               │
│ (See the 137 questions ›)            │ → questions step
│ How many questions                   │
│  [ − ]     [ 25 ]     [ + ]          │ 48 px; numeric field
│  (10)(●25)(50)(100)(All 137)         │ chips in bounds only
│  of 137 available                    │ + "· 2 always included"
│ Time                                 │
│  (●) 25 min · suggested              │ radio group
│      About 1 min a question, the     │
│      pace of the real SSC MTS.       │
│  ( ) Set my own   ( ) No timer       │
│ Mode                                 │
│ ┌● Exam mode ────┐┌○ Practice mode ┐ │ radio cards, min-h 88
│ │Answers at the  ││See the answer  │ │
│ │end, like the   ││right after each│ │
│ └real exam.──────┘└question.───────┘ │
│ Split into sections          [  ○ ]  │ the whole row is the switch
│ Like the real exam: each section has │ or the disabled reason
│ its own questions.                   │
│ Name  SSC MTS · Reasoning · 25 Q     │ 1–80
│                            (Rename)  │ a word, not a pencil
├▓ 25 questions · 25 min · Exam… Det.▓┤
│▓ 3 new tests left today             ▓│ only when left ≤ 5
│▓ [ ‹ ]  [ Start test             ]  ▓│
```

- "Set my own" reveals "[ − ] [ 25 ] min [ + ]" (4.6); "No timer" hides minutes.
- From Start fast the screen is identical; What names the choice ("Everything in SSC MTS" for Quick 10). From "New questions",
  one muted line under What: "We'll avoid the 25 questions you have had before where we can." When the topics cannot give a
  whole test of questions the student did not have in it, that line says how many can be new instead: "Only 3 of these 25
  will be new — your topics hold 28." (none: "None of these 7 will be new — your topics hold 7."). Not said when it cannot
  be known (a history filter on, or the old test's questions could not be looked up). With sections it counts what each
  section can give and drops the topics' total, which is not the reason there: "Only 5 of these 12 will be new." (2026-12-06,
  R4). "Had" means the questions of this test and of the tests it was itself built again from by "New questions" (up to four
  back, at most 100 questions), so a third "New questions" does not hand back the first test's questions while some were
  never had.
- **Start test** → "Building your test…" with a 16 px spinner, same size, disabled; nothing covers the screen (4.10). **768:**
  number, time and mode in three columns; sections as a table. **1280:** plus the rail.

Sections on: **section 11.2 is the editor** (cards that list what each section holds, one verb Move, Add a section, the card's
⋯ menu, "Timer: One for the whole test / One for each section"). This screen's part of it: How many reads "40 · set by your
sections" (read-only, no chips). With "One for each section", the Time block's "suggested / Set my own" pair is replaced by
"40 min total · each section has its own timer."; "No timer" stays selectable, and while it is chosen the Timer radios are
hidden (a choice of timer with no timer would do nothing).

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

- **Thin** = can be drawn 1–9 (step 3 then offers only the "All 4" chip and suggests 4 min). Amber notice above the bar on steps
  1 and 3, naming the cause, offering at most two widenings with their yields:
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

On any change of categories, language, nodes or filters (Back to step 1, a recipe ✕, Undo):
1. Recompute can be drawn; re-clamp N; if clamped, on step 3: "Only 48 questions now — set to 48."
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
- A restored draft with any tick, filter, pin or removal shows above the heading: "Picked up where you left off: Reasoning, 25
  Q. (Start fresh)"; Start fresh clears it, with a 6 s (Undo).
- `?step=questions|setup` with no valid categories → `replace` to the first step. `?quick=`/`?from=` replace the draft; if the
  old one had changes: toast "Started a new test. Your earlier choices were replaced. (Undo)" 6 s.
- ✕ with changes: AlertDialog "Leave without building? Your choices are kept on this phone for today." (Stay) [Leave]; else
  straight to the hub. A successful create clears the draft.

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
| Exam step, none ticked | "Tick an exam to begin" | "Choose topics →" disabled |
| Exam step, ticked | "SSC MTS · 630 questions" | "Choose topics →" |
| Choose, nothing ticked | "Everything in SSC MTS · 630 questions" | "See 630 questions →" |
| One subject | "Reasoning · 137 questions" | "See 137 questions →" |
| Mixed | "Reasoning (3 topics), Maths · 186 questions" — the chapter's name when the topics share one chapter ("Verbal Reasoning (3 topics), Maths"), the subject's when they span chapters | "See 186 questions →" |
| Long recipe | first 2 parts + "+3 more · 412" | "See 412 questions →" |
| Filters on | adds "· 2 filters" (on Choose, Questions and Set up alike) | same |
| Counting | last line at 50 % opacity + "counting…" | enabled |
| Thin | amber "Mirror Images · only 4 questions" | "See 4 questions →" |
| Zero | "No questions match these filters" | outline "Clear filters" |
| Questions | "136 questions · 2 always included · 1 left out" | "Set up 25 questions →" |
| Set up | "25 questions · 25 min · Exam mode" (+ "· 2 sections") | "Start test" |
| Set up, left ≤ 5 | line 2 "3 new tests left today" | "Start test" |
| Set up, left 0 | "You've built 20 tests today" | "Go to my tests" |
| Creating | "Building your test…" | spinner, disabled |
| Loading > 8 s | "Still loading — your connection seems slow." | outline "Try again" |

The opener beside the receipt is "Details ⌃" at every moment. Short names in the receipt only: Numerical and Mathematical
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
| First visit | Hub; step 1 | 3.1 copy; step 1 has the same one line at every visit (3.5) | Build a test, the ready-made rows |
| Loading | Hub · tree · list/review · runner | Skeletons the size of content: fact card + button + 5 rows + 2 cards · 4 subject rows with count pills, receipt number a 40 px shimmer · 5 rows of 3 lines, pager kept · question block + 4 option bars. No spinners except inside Start / Check. | — |
| Slow (> 8 s) | Under any skeleton | "Still loading — your connection seems slow." | (Try again) |
| Thin bank | Above the bar, steps 1 and 3 | 4.5 copy | (Drop Year 2024) / (Add chapter) |
| Nothing matches | List area / under tree | "No questions match. Your last change — Year 2024 — left nothing." | (Undo that) (Clear filters) |
| Capped | Step 2 | "Showing the first 2,000 of 12,480. Your test still picks from all 12,480." | — |
| Always included outside the picks | Step 2, Your test | "2 questions you chose to always include are outside your topics. They're still in your test." | (See them) |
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
| Daily limit reached | Step 3 before Start and hub; an AlertDialog after Start when `today` is absent (choices kept) | "You've built 20 tests today, the daily limit. You can still take any saved test again. New tests open again at midnight." | [Go to my tests] (Close) |
| Saved limit | AlertDialog at Start / accept | "You have 100 saved tests, the most you can keep. To make room, delete the ticked tests: the ones you have used least. Their results are deleted too." + up to 5 pre-ticked candidates, e.g. "SSC MTS · Quick 10 · 2 Oct — never taken" | [Delete 5 tests and continue] (Cancel) |
| Feature off | Any `/custom-tests*` route; a dialog if it happens at create (choices kept) | "Custom tests are paused right now. Your saved tests and results are safe and will be back." | [Back to the Exam Library] / dialog (Close) |
| Migration not pasted | — | No tab, no entry point; every `/custom-tests*` route `replace`s to the library, silently. | — |
| Guest | Hub; landing | Primary "Log in to build a test"; subject rows hidden; Quick 10 → login. Landing button "Log in to take it". | login returns to the same URL |
| Creator account | Hub, builder, landing | "Custom tests are for student accounts. Your creator account can't take tests." | none |
| Share link dead | Landing | heading "This link doesn't work any more." and the reason under it: "Rahul may have stopped sharing it, or it was copied wrong." (no name known: "The person who shared it may have stopped sharing it, or it was copied wrong.") | [Build your own test] |
| Sharing off | Test page, result; landing | Share hidden; "Sharing is paused right now." with "Shared tests can't be opened for now. You can still build your own from real exam papers." | [Build your own test] |
| Draft restored | Builder | "Picked up where you left off: Reasoning, 25 Q." | (Start fresh) |
| Unexpected error | Anywhere | "Something went wrong. Your choices are kept." | (Try again) |

## 6. Component inventory

S = shared across screens. No component nests a drawer or sheet in another; every drawer has a visible Close.

| Component | Props | Behaviour |
|---|---|---|
| `useCustomTestsGate` S | — | Reads `app_settings.custom_tests` once (dbFeatures pattern) → `absent \| off \| on`, sharing, limits |
| `LibraryTabs` S | `active` | Library tab row incl. Custom; < 400 px labels and Join line |
| `HubStartBlock` | `bank, category, onCategory, firstVisit` | Fact card, Build button, ①②③, Start fast rows; fixed order |
| `ExamPickerList` S | `bank, selected, mode:'single'\|'multi', onChange` | Groups + categories with counts; hub drawer (single), exam step (multi) |
| `TestCard` S | `test, onAction` | Card with state buttons and missing / all-gone badges |
| `BuilderFrame`, `TestBar` | `step, examChip, bar, children` / `receipt, tone, primary, extraLine, onBack` | ExamIntro-style frame, focus to heading on step change; pinned bar, `aria-live` receipt (600 ms), opens `RecipeList` |
| `RecipeList` S | `draft, tree, onRemovePart, onNavigate` | "Your test": rows with "✕ Remove" and stubs; drawer < 1280, rail ≥ 1280 |
| `SyllabusTree` | `tree, nodes, onToggle, query` | ARIA tree, tri-state, Everything row, sticky open subject, search list |
| `FilterPanel` | `facets, filters, onChange` | Drawer < 768 / Sheet ≥ 768; counts; one-value sentences |
| `Notice` S, `UndoStub` S | `tone, text, actions` / `label, onUndo, ttl=6000` | Inline notice (amber `hsl(38 92% 30%)` on `hsl(38 92% 95%)`); 32 px in-place stub, timer paused while focused |
| `QuestionRow` | `q, index, pinned, removed, open, onPin, onRemove` | Preview, opened view, "Always include" / "Leave out", stub, "Outside your topics" label |
| `QuestionBody` S | `html, images, options, passageCollapsed` | Simulator's exported `renderQuestionHtml`, `splitPassageContent`; list, runner, review |
| `Pager` S | `page, pages, max=100, onPage` | `nav`: Prev / "Page x of y" picker / Next |
| `NumberField` S | `value, min, max, unit, messages, onChange` | ±1, hold-repeat, numeric typing, clamp with reason; N, minutes, section counts |
| `TimeControl` S | `n, pace, value, max, onChange` | Suggested / Set my own / No timer, reason line, "Use N min". With `ModeCards` S (`value, onChange`, two radio cards), also in the test-page dialog |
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

- **Library, hub:** "Custom Tests" · "Custom" · "Mock Exams" · "Live Exams" · "My Live Exams" · "Join with code" · "BUILD YOUR
  OWN" · "Practise exactly what you need" · "Pick topics from real exam papers, choose how many and how long." · "{q} questions
  from {p} {category} papers" · "{q} questions from {p} papers in {e} exams" · "Build a test →" · "① Choose what to practise" ·
  "② See the questions" · "③ Set it up and start" · "READY-MADE TESTS · {category}" · "READY-MADE TESTS IN" · "Quick 10" ·
  "10 mixed questions · see each answer as you go" · a subject row: "{subject}" with "{N} questions · {m} min" (the test it
  opens: 25, or all there are, at the exam's pace) · "Choose from all {n} subjects" · "No ranks, no marks — just right and
  wrong." · "CONTINUE" · "{a} of {t} answered · {mm:ss} left" · "Resume →" · "YOUR MISTAKES" · "{w} wrong in {test name}
  ({d Mon})" · "Practise my {w} wrong" · "My custom tests · {n}" · "My custom tests · {n} of 100" · a card's meta "Exam mode ·
  {m} min · taken {n} times" / "Practice mode · No timer · Not taken" · "Last try: {c} of {c+w+s} correct · {Day d Mon}" ·
  "From {name} ·" · "Start test" · "Resume" · "Same questions again" · "New questions" (also on a card whose questions are all
  gone) · "Share" · "Rename" · "Delete" · "Show all {n} tests" · "{a} of {t} available" · "No questions left" · "Log in to build
  a test" · "Which exam?" · "Search exams".
- **Builder frame, bar:** "Step {n} of 3" · "Choose" · "Questions" · "Set up" · "Back" (aria) · "Close" (aria) · "Choose topics
  →" · "See {n} questions →" · "Set up {n} questions →" · "Start test" · "Building your test…" · "Clear filters" · "Go to my
  tests" · "Try again" · "counting…" · "Tick an exam to begin" · "{category} · {n} questions" · "Everything in {category} · {n}
  questions" · "{parts} · {n} questions" · "+{k} more · {n}" · "· {k} filters" · "{n} questions · {p} always included · {r} left
  out" · "{N} questions · {m} min · {Exam|Practice} mode" · "· {k} sections" · "Details ⌃" (the opener of "Your test", never a
  bare chevron) · "{k} new tests left today" · "You've built {max} tests today" · "Leave without building? Your choices are kept
  on this phone for today." · "Stay" · "Leave" · "Started a new test. Your earlier choices were replaced." · "Undo".
- **Step 1:** "Which exam are you preparing for?" · "Tick more than one to mix them." · "{k} papers" / "1 paper" · "{n} Q" (read
  out "{n} questions") · "Questions in" · "English" · "Hindi" · "One exam group per test. Switch to {group}? Your {old} choices
  will be cleared." · "Keep {old}" · "Switch" · "{category} has no {language} questions. Pick exams that share a language." ·
  "Your Always include and Leave out choices were cleared for {language}" · "What do you want to practise?" · "Leave Everything
  ticked, or tick what you want. Tap a name to see its chapters and topics." · "Search topics, e.g. Percentage" · "Filter by
  year, paper and more" · "Filters · {the one filter, e.g. Year 2024}" · "Filters · {k} on" · "Everything in {category}" ·
  "Everything includes {u} questions that have no topic yet." · "Show {k} chapters ⌄" / "Hide chapters ⌃" · "Show {k} topics
  ⌄" / "Hide topics ⌃" · "{n} Q" · "{x} of {n} Q" · "{category} only" · "{n} matches" · "No topic called "{q}". Try a shorter
  word." · "Tick a subject below to narrow it down." · "Cleared your picks" · "0 with these filters" · "{n} more here have no
  topic yet. Tick the whole {chapter|subject} to include them."
- **Filters:** "Filters" · "Clear all" · "Where the questions come from" · "Previous year" · "Mock" · "All {n} are from
  previous-year papers." · "All {n} are from creators' mock papers." · "Year" · "{year} · {n} Q" · "Picking a year leaves out
  {k} papers that have no year on them." · "Papers" · "All papers" · "{k} papers" · "Search papers" · "{paper} · {n} Q" ·
  "Question type" · "Single choice" · "Multiple choice" · "Numeric" · "All {n} are {type}." · "Your history" · "Any" · "Not seen
  before" · "Got wrong before" · "Show {n} questions".
- **Thin, zero, capped:** "Only {n} questions with {filter}. Without {the filter}: {m}." · "Drop {filter}" · "Only {n} questions
  on {topic} so far. Add its {chapter|subject}, {name} ({m}), for a fuller test." · "Add chapter" · "Add subject" · "No
  questions match. Your last change — {label} — left nothing." · "Undo that" · "No questions match these filters" · "Showing the
  first 2,000 of {n}. Your test still picks from all {n}." · "{name} — none with these filters".
- **Step 2:** "Here are your {n} questions" · "We'll pick {N} at random. To be sure of a question, tap Always include; to skip
  one, tap Leave out." · the lists, shown once something is in them: "All {n}" · "Always included {p}" · "Left out {r}" · on a
  row "Always include" / "Always included" (a pressed toggle, aria "Always include question {k}") · "Leave out" (aria "Leave out
  question {k}") · "Left out · {topic}" with "Undo" (aria "Undo leaving out question {k}") · "Passage · {w} words" · "Show" ·
  "Hide" · "From {paper} · Q {k}" · "Close" · "Prev" · "Next" · "Page {x} of {y}" · "Go to page" · "Go" · "These are always in
  your test." · "Outside your topics — still in your test" · "None yet. Tap Always include on a question you must have." ·
  "These won't be in your test." · "Take off this list" (a question that is gone) · "Put back" · "Put all back" · "None left
  out." · "{p} questions you chose to always include are outside your topics. They're still in your test." · "See them" ·
  "Your test is now {N} questions, to fit every question you always include." · "Your test is full at {max} questions. Tap
  Always included on another question to make room."
- **Your test (the summary):** "Your test" · "Exam" · "Topics" · "Filters" · "Size" · "Change" · "View" · "✕ Remove" (per
  part) · "{part} · {n} questions" · "Everything in {category} · {n} questions" · "{p} always included · {r} left out" (only the
  parts that are not zero) · "{N} questions · {m} min · {Exam|Practice} mode" · "Start over" · "Start over? Everything you
  picked and set for this test will be cleared." · "Removed {label}" · "Some topics in this test no longer exist: {names}."
- **Step 3:** "Your test is ready" · "We've set everything up for you. Change anything you like." · "What" · "See the {n}
  questions ›" · "We'll avoid the {k} questions you have had before where we can." (or "Only {f} of these {N} will be new —
  your topics hold {d}." / "None of these {N} will be new — your topics hold {d}.") · "How many questions" · "All {n}" · "of {n}
  available" · "· {p} always included" · "{N} · set by your sections" · "Only {n} questions — set to {n}." · "Only {n}
  questions now — set to {n}." · "100 is the most in one test." · "You chose to always include {p}, so at least {p}." · "Whole
  numbers only." (every number box, 4.6) · "Time"
  · "{m} min · suggested" · "About {pace} a question, the pace of the real {category}." · "About 1 min a question." · "Set my
  own" · "No timer" · "min" · "{max} min is the most." · "At {N} questions the suggested time is {m} min." · "Use {m} min" ·
  "Mode" · "Exam mode" · "Answers at the end, like the real exam." · "Practice mode" · "See the answer right after each
  question." · "Name" · "Rename" (a word beside the name, aria "Rename test, {name}") · "{u} questions with no topic can't go
  into a section, so they're left out." · "{m} min total · each section has its own timer." · the sections editor's words are in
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
  Left out row on step 2 keeps its space (empty) before the first choice, so the list does not jump down by its height.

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

### 11.2 The editor on Set up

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
questions in Section {k} now — set to {n}." (Set up's notice when the picks changed: the student's own sections, and since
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
5. **Every button says what will happen; every number says what it counts.** "See 28 questions",
   "Start test", "of 56 available", "12:58 left" — never a bare "Next", "OK" or "56".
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
| the summary of the test opened by a bare chevron on the bar | the same summary opened by a control with a word on it ("Details") | nothing hidden |
| "START FAST · SSC MTS" | "READY-MADE TESTS · SSC MTS" | says what the rows are |
| "Palette" (an icon alone below 640 px) | "Questions" (a word under the grid icon) | nothing hidden |
| "Mark" / "Marked" | "Mark for review" / "Marked for review" | the submit dialog's words |
| "Visited" (palette legend) | "Skipped" | the result's word for the same tile |
| "clock" in the runner and the dialogs ("Its clock is running", "the clock keeps running") | "timer" ("Its timer has started: 19:51 left") | one word for it everywhere |
| "a clock per section" (share landing) | "a timer for each section" | Set up's "One for each section" |
| "Last: ✓17 ✗5 –3" (hub card), "17 right" (test page) | "Last try: 17 of 25 correct", "17 correct" | the result's tiles say "Correct" |
| "Try #2" (result) | "Try 2" | the test page's word |
| "Right 17" (review chip) / "✓ Right" | "Correct 17" / "✓ Correct" | the tiles' word |
| "2 more here have no topic yet. They stay with the chapter." | "2 more here have no topic yet, so this chapter moves as a whole." | says why its topics have no Move |
| "Sections are off — your picks now cover one subject." | "Sections are off — your picks now hold one topic." | it was not true: one subject of two chapters still divides |
| "Reasoning Ability and Problem Solving · 28 questions" on one line in "Your test" | "Reasoning Ability and Problem Solving", with "28 questions" on its own muted line under it (also "Everything in SSC MTS") | as on the section cards (rule 5); a long subject wrapped as "… Problem / Solving · 28 questions" |
