# Exam-cycle SEO playbook — JEE Main, JEE Advanced, CAT, XAT

How the four exam clusters built on 6 December 2026 are wired, which dated
claims they carry, and what to update at each milestone of each cycle. Written
for whoever maintains the site next; nothing here needs the backend.

## 1. The shape of a cluster

Every exam has exactly one pillar URL and a ring of spokes:

| Piece | Where | Rule |
|---|---|---|
| Pillar page | `src/data/examLandingPages.ts` → `/mock-test/<slug>` | One per exam. Never a second landing URL for the same exam (it would split the ranking). |
| Static twin | `scripts/prerender.mjs` → `renderExamLandingBody` | Same sections, same `h2` order as `src/pages/ExamLandingPage.tsx`; `src/__tests__/exam-groups-landing.test.mjs` fails if they drift. |
| Spokes | `src/data/blog/posts/<slug>.ts` | Tagged with the exam's funnel tag; every spoke links the pillar once. |
| Funnel | `CLUSTER_CTAS` in `src/pages/BlogPost.tsx` | First tag match wins: `SSC MTS`, `JEE Main`, `JEE Advanced`, `CAT`, `XAT`, then `For Creators`. |
| Home link | `PILLAR_ROUTES` in `src/components/home/UpdatesCluster.tsx` + `pillarLinksByExam` in `src/i18n/homeCopy.*.ts` | Shown only in that exam's own context; the SSC MTS line is a separate branch and must not change. |
| Footer | `src/components/Footer.tsx` "Exam Prep" list | One deep link per pillar. |
| Sitemap | `public/sitemap.xml` hand-maintained block (landing pages) + auto block (articles, written by `scripts/generate-blog-index.mjs`) | Bump the landing page's `lastmod` by hand when its data changes. |

### Freshness signals on the pillar

`updatedAt` (ISO date) prints "Updated 6 December 2026 · JEE Main 2027 cycle"
under the hero intro, and `keyDates` renders a dated list straight after the
pattern table. Both are optional per page; the twin mirrors both. Bump
`updatedAt` whenever any dated claim on the page changes — a cycle page that
cannot say when it was last checked reads as stale the moment one date passes.
Keep the word "expected" inside the value of every date that is not official.

### Rules that keep other exams untouched

- Adding a page to an exam group adds one cross-link card on that group's
  other pages (group siblings lead the "More Free Mock Tests" grid). That is
  the only side effect of a new pillar; nothing is removed anywhere.
- Never reorder or delete another exam's entry in `EXAM_LANDING_PAGES`, its
  sitemap block, its footer link, or its CTA.
- A creator article must never carry a funnel tag (`CAT`, `XAT`, `JEE Main`…)
  — the creator test enforces it, because the first CTA match would send a
  paper setter to a student pillar. Use a non-funnel variant such as
  `CAT mock test`.
- An XAT article never carries the bare `CAT` tag (use `CAT vs XAT`), or it
  funnels to the CAT pillar.
- `CycleCluster.tsx` (the SSC MTS countdown card on the home page) is not
  part of any other cluster. Leave it alone.

## 2. Cycle calendars and the dated claims that live in the repo

All dates below were cross-checked across secondary sources (coaching and news
sites) on 6 December 2026; the official PDFs were not fetched. Every page
says "as reported" and names the official portal. Re-check the portal before
each milestone and update the files listed.

### JEE Main 2027 (NTA · jeemain.nta.nic.in)

| Milestone | Date | Files that state it |
|---|---|---|
| Bulletin + S1 registration | 24 Oct – 22 Nov 2026 (closed; late fee to 26 Nov, corrections 27–29 Nov) | landing `jee-main`, `jee-main-2027-registration-and-application-form`, `jee-main-2027-exam-date-and-notification` |
| S1 city intimation slip | 30 Dec 2026 | landing, `jee-main-2027-city-intimation-slip`, admit-card guide |
| S1 admit card | 13 Jan 2027 | landing, `jee-main-admit-card-and-exam-day-guide` |
| S1 exam | 20, 21, 22, 23, 24, 28 Jan 2027, shifts 9–12 / 3–6 | landing, exam-date, six-weeks plan, session-1-vs-2 |
| S1 result | expected Feb 2027 (undated) | landing, `jee-main-2027-result-date-and-scorecard` |
| S2 registration | 5 Jan – 3 Feb 2027 (likely closes before the S1 result) | landing, registration, session-1-vs-2 |
| S2 city slip / admit card / exam | 12 Mar / 25 Mar / 2–7 Apr 2027 | landing, exam-date |
| JEE Advanced 2027 | Sun 23 May 2027, IIT Delhi (jeeadv.ac.in) | landing `jee-advanced`, `jee-advanced-2027-exam-date-eligibility-and-pattern`, legacy `jee-main-vs-jee-advanced` in `src/data/blogPosts.ts` |

Facts that recur and must stay consistent: 75 questions, 300 marks, +4/−1 in
both sections, all five Section B numericals compulsory (the "any 5 of 10"
rule is gone since 2025); JEE Main 2026 cutoffs for Advanced GEN 93.41 /
EWS 82.42 / OBC-NCL 80.92 / SC 63.92 / ST 52.02 (2,50,182 qualified);
Advanced eligibility: top 2,50,000, born on/after 1 Oct 2002 (1 Oct 1997 for
SC/ST/PwD), two attempts in consecutive years.

What to do at each spike: **30 Dec** — confirm the slip is live, bump the city
slip article and landing `updatedAt`. **13 Jan** — same for the admit card.
**After 28 Jan** — write the answer-key/response-sheet piece for 2027 (the
generic `jee-main-answer-key-and-response-sheet` exists; add a dated spoke).
**Result day** — put the real date and the 2027 cutoffs into the result
article, the cutoff article and the landing FAQ. **April** — S2 result,
Advanced registration window (dated by IIT Delhi's brochure), Advanced admit
card. **23 May** — Advanced answer key/result spoke.

### CAT 2026 → 2027 (IIM Indore · iimcat.ac.in)

| Milestone | Date | Files |
|---|---|---|
| Exam | Sun 29 Nov 2026, three slots | landing `cat`, every `cat-2026-*` spoke, `cat-exam-pattern-and-syllabus` |
| Provisional key + response sheets | 3 Dec 2026 | `cat-2026-answer-key-and-response-sheet`, landing |
| Objection window | 8 Dec 12:00 PM – 10 Dec 11:55 PM 2026, reported ₹1,200/question | same |
| Final key | undated (expected before the result) | same |
| Result | "by the first week of January 2027" per the bulletin; coaching guesses 23–30 Dec | `cat-2026-result-date-and-scorecard`, landing, percentile article FAQ |
| IIM shortlists / WAT-PI / offers | Jan / Feb–Mar / Apr–May 2027 | `iim-shortlist-and-wat-pi-after-cat-2026`, landing |
| CAT 2027 | all expected: notification late Jul, registration Aug–mid Sep, exam a late-Nov Sunday | `cat-2027-exam-date-and-preparation-timeline`, landing |

Pattern facts: 68 questions, 204 marks (VARC 24/72, DILR 22/66, QA 22/66),
40 minutes per section in fixed order, +3/−1 MCQ, TITA no negative; ~2.84 lakh
registrations (2.95 lakh in 2025). 99th-percentile raw marks are *estimates*
(85–88 of 204, slot spans 79–95) until the scorecards are out — never print a
cutoff as official before then.

At the result: replace "expected" with the date everywhere above, add the
real score-vs-percentile observations to the percentile article, and start
the CAT 2027 notification watch in July.

### XAT 2027 (XLRI · xatonline.in)

| Milestone | Date | Files |
|---|---|---|
| Registration | closed 6 Dec 2026 (₹2,300 + ₹200 per XLRI programme, as reported) | landing `xat`, `xat-2027-exam-date-admit-card-and-exam-day-guide`, `xat-preparation-strategy` |
| Admit card | 20 Dec 2026 (**tentative** on the official schedule) | same + four-weeks plan |
| Exam | Sun 3 Jan 2027, 2:00–5:00 PM | every `xat-*` spoke, landing |
| Result | expected last week of Jan 2027 (XAT 2026: 16 Jan) | `xat-2027-result-score-vs-percentile-and-xlri-cutoff`, landing |
| XLRI shortlist / GD-PI / offers | late Jan–early Feb / Feb–Mar / ~Apr 2027 | same, colleges article |

Pattern facts: 95 MCQs, 180 min; Part 1 170 min on one clock (VALR 26, DM 21,
QADI 28), Part 2 GK 20 in 10 min; +1 / −0.25; −0.10 per unattempted question
beyond **eight, as reported** (one source says twelve — every page tells the
reader to confirm on screen); GK not in the percentile; **no essay** in the
paper. The simulator does not apply the beyond-eight penalty automatically;
every page says the candidate applies it from the unattempted count.

## 3. Keyword map (what each page is for)

- `/mock-test/jee-main` — "jee main mock test", "jee mains 2027", "jee main 2027 exam date / admit card / session 1".
- `/mock-test/jee-advanced` — "jee advanced mock test", "jee advanced 2027", "jee advanced 2027 exam date / eligibility / syllabus".
- `/mock-test/cat` — "cat mock test", "cat 2027 mock test", "cat 2026 result / answer key / score vs percentile" (spokes carry the dated ones).
- `/mock-test/xat` — "xat mock test", "xat 2027", "xat 2027 admit card / exam date / pattern", "xat decision making".
- Spokes carry one dated query family each (title and `keywords`); the pillar's
  `keywords` string lists the family names so Bing and the AI engines see the
  hub as the hub.

## 4. Content calendar (next spikes)

| When | Write / refresh |
|---|---|
| 20 Dec 2026 | XAT admit card live → refresh the admit-card article and landing `updatedAt`. |
| 23 Dec – 7 Jan | CAT 2026 result → result, score-vs-percentile, IIM shortlist, landing, percentile FAQ. |
| 30 Dec 2026 | JEE Main S1 city slip. |
| 3–4 Jan 2027 | XAT paper analysis + expected cutoff spoke; add the real pattern if it changed. |
| 13 Jan 2027 | JEE Main S1 admit card. |
| 20–28 Jan 2027 | JEE Main S1 paper analysis, answer key spoke (dated). |
| Last week Jan | XAT result → result article, colleges article, landing. |
| Feb 2027 | JEE Main S1 result; S2 registration closes 3 Feb. |
| Apr 2027 | JEE Main S2 + final result + Advanced cutoffs; Advanced registration. |
| 23 May 2027 | JEE Advanced paper; result early June; JoSAA. |
| Jul 2027 | CAT 2027 notification → convert the 2027 article from "expected" to dated; new XAT 2028 cycle opens mid-July. |

## 5. How to refresh safely

1. Edit the data (`examLandingPages.ts`) or the post; bump `updatedAt`.
2. `node scripts/check-post.mjs <slug…>` (no writes) until 0 errors, 0 warnings.
3. `node scripts/generate-blog-index.mjs` once per batch (rewrites
   `blogIndex.ts`, the sitemap's auto block and `feed.xml`).
4. Hand-bump the landing page's `lastmod` in the sitemap's top block.
5. `node src/__tests__/exam-groups-landing.test.mjs`,
   `creator-cluster-tags.test.mjs`, `exam-groups-home.test.mjs`;
   `npm run typecheck`; `npm run build` (runs the prerenderer); then
   `node src/__tests__/prerender-output.test.mjs`.
6. Screenshots: the `ct-preview.local` harness has `seo-*` shots for the four
   pillars and two CTAs — `node ct-preview.local/run.mjs --only "^seo-"
   --widths 360,1280 --base 5387 --out ct-preview.local/out-seo`.

Traps: `src/data/examLandingPages.ts` and `UpdatesCluster.tsx` are CRLF on
disk (a multi-line search-and-replace with LF text silently finds nothing);
the landing test lifts `renderExamLandingBody` out of `prerender.mjs` by
itself, so any helper it uses must be declared inside the function; the
post rules cap `metaTitle` at 68 and `metaDescription` at 120–180 characters
and reject any internal link that is not in `KNOWN_STATIC_PATHS` or an
existing `/blog/<slug>`.
