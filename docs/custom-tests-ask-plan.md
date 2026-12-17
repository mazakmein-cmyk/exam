# Custom tests — "Create custom test with AI" — plan

**Status: built on 2026-12-10/11 (the owner ruled on 2026-12-10, section 3). The build contract,
`docs/custom-tests-ask.md`, is what the code follows, and it wins wherever this plan and it
differ. Nothing is committed, pasted, deployed or switched on until the owner says so.**

Where the build differs from this plan (the plan's own lines are left as written):

- "the message is read against the exam they tap" (section 9.2) and "the same message is then
  read against the exam the student taps" (section 10): the window keeps up to five messages
  typed before the exam, as a list, and reads them all again, in the order typed, once an exam
  is tapped or named; a message that names the exam and says more is read after them (contract
  decisions 82 and 100).
- "like last time" ("Your earlier tests are in My tests.", with a link, section 11): a student
  with no saved test gets "You have no earlier tests saved yet." with no link (contract decision
  86).
- "Or tap Build a test." (the failure tail, section 18): the line is "Or close this window and
  tap Build a test.", because on a phone the window covers the hub (contract decision 91).
- "Seven for testing" (section 19) and the test files of section 20: the build has twelve
  `ct-ask-*` suites, among them `ct-ask-rules`, `ct-ask-turn`, `ct-ask-hub`, `ct-ask-gate`,
  `ct-ask-handoff`, `ct-ask-admin` and `ct-ask-eval` (contract section 1 and decision 28).

Part 1 is for the owner: what you get, what you decided, what to know, the cost
and your steps. Parts 2 and 3 are the design and the build, written for whoever builds it.

How this plan was made: eight investigators read the code, the live database counts, Google's
pages and the research on chat interfaces; a first draft was attacked by six hostile reviewers
and two fact-checkers, rewritten, and checked five more times. The owner then ruled on the open
decisions (section 3). The plan was rewritten to those rulings, its on-screen words were tried
on two simulated first-time readers, six more checkers went through it, four more re-checked
the fixes, two gave it a last pass, and the last fixes were verified once more. Appendix C lists
what changed.

---

# Part 1 — For the owner

## 1. What you asked for, and what you get

You asked for an AI chat bot for custom tests: the student types what test they want in simple
language; if something is missing (the time, for example) the bot asks; then the student can
change anything on one page and, if it is good, take the test. Use the Gemini API.

**What you get.** A second button on the custom-tests page, under "Build a test": **"Create
custom test with AI"**. It opens a chat window. The student types — "percentage aur profit loss
ke 20 sawal, 15 min" — and the app works out the exam, the topics, the number of questions, the
time and the mode. If the exam, the topics or the size (how many, how long) is missing, the
window asks: one short question with answers to tap. The mode starts as Exam unless the student
says Practice. Then it opens the **"Your test"** page that already exists, filled in. There the
student changes the number, the time and the mode directly; "Change" opens the topic list and
comes back; sections and the test's name sit under "More options". Then **Start test**.

**Two things do the reading.**

1. **The app's own code** (it runs on the phone, free and instant). It reads numbers, times,
   exam names, topic names and their common short forms ("quant", "GK", "DI"), and plain
   corrections ("english hata do").
2. **Gemini**, for what the app's own code cannot read: badly misspelt words, Hindi words for
   topics, descriptions instead of names ("train aur platform wale sawal"), long sentences with
   several wishes. Gemini fills in a small form (exam, topics, number, time, mode). That form
   is the "query" you described: Gemini fills it in, and MockSetu's own code fetches the
   questions with it, the same way Build a test does. Gemini never sees a question and never
   touches the database.

**What it is not** — and the window says so in its first lines:

- **Not a chat bot.** It does not solve doubts or explain answers. Every line on the screen is
  written by us; Gemini's own words are never shown.
- **The AI does not write questions.** It only finds the right ones among the questions already
  on MockSetu, exactly as the builder does. As the library grows nothing is rebuilt: the topic
  list is read from the library every time. A new exam needs no change either: its names come
  from the library, and a short name the app's own small word lists do not know yet is read by
  Gemini. Nothing is asked of you when an exam is added.
- It is not a floating bubble on every page. It is one more way into a custom test.

## 2. What a student will see

**On the custom-tests page**

```
[ Build a test → ]                  already there
[ Create custom test with AI ]      new
  Type what you want. The AI finds questions from papers already on MockSetu.
```

**The window opens with this.** The words were tried in three versions on two simulated readers
(AI agents playing a Hindi-medium SSC MTS student and a JEE student who uses ChatGPT every day;
not real students). Both wanted "what do I type" first, "what it cannot do" second, and a line
saying that nothing starts before they have checked it.

```
Create custom test with AI

Type the test you want for SSC MTS, like this:
   Topic, how many questions, how many minutes

The AI does not write questions. It finds them in the papers already on MockSetu.
This is not a chat bot. It cannot solve doubts or explain answers.
You can check and change your test before you start it.

[ Percentage, 15 questions, 20 min ]
[ Percentage ke 15 sawal, 20 minute ]
[ Reasoning, 25 questions, no timer ]

[ Type here: topic, questions, minutes        ] [ Send ]
Google's AI may read this. Do not type name, phone, e-mail.
```

*(Changed on 2026-12-17, your ruling: the last line is now "Read our Privacy Policy before using
this.", a link that opens the privacy page.)*

The three examples are made from topics the student's exam really has, with numbers those
topics can fill, so tapping one always works. (The names and numbers above are only an
illustration.)

**Six requests and what happens.** Counts in these examples are made up; the real ones come from
the database. Examples 1–5 are from a student whose exam is already SSC MTS (picked on the
custom-tests page, or earlier in the window); example 6 shows the first time.

1. *"percentage aur profit loss ke 20 sawal, 15 min"* — nothing to ask.
   "SSC MTS · Percentage, Profit and Loss · 9 questions · 15 min. Only 9 questions in these two
   chapters — set to 9." with one answer to tap: "Add all of Numerical and Mathematical Ability
   (180 questions)". Then **See your test →**.
2. *"quant ka test bana do"* — the app knows "quant". One question: "How big?" with
   [10 questions · 14 min] [25 questions · 34 min] [50 questions · 67 min]
   [25 questions · no timer], and under them "Skip — finish on Your test". One tap, then **See
   your test →**.
3. *"NEET biology 50 questions"* — "MockSetu has no NEET questions yet. You can practise:"
   [SSC MTS] [JEE Main].
4. *"hard questions on number series"* — "Difficulty cannot be chosen yet." Then it carries on
   with Number Series and asks "How big?", offering only the sizes Number Series can fill.
5. *"explain question 4 of yesterday's test"* — "This cannot solve doubts or explain answers. In
   Practice mode you see the right answer after each question." with one answer to tap:
   "Practice mode".
6. *"physics ke 20 sawal"* from a student who has never picked an exam — the window opened with
   "Which exam?" [SSC MTS] [JEE Main] in place of the examples, and the student typed without
   tapping. The reply is "Tap your exam first. What you typed is kept." with the two exams
   again. (The app settles the exam before it reads any topic name.) Once an exam is tapped it
   is remembered, and the message is read for that exam. Then, for JEE Main, because no time
   was given: "How long?" [48 min · like the real exam] [No timer].

With today's library a request for one narrow topic often ends like example 1 ("Only 9
questions"). That changes by itself as papers are added.

## 3. What you decided

Your rulings of 2026-12-10. The first column is your own number where you gave one.

| Yours | About | Your ruling | What it means in the build |
|-------|-------|-------------|----------------------------|
| 1 | Which AI company | Gemini. End of discussion | Gemini only; no other company is compared or kept ready |
| 4 | The small library | It will grow day by day; Gemini gives the JSON (the "query") and MockSetu follows the same flow | Gemini fills in a form; the same "Your test" page and the same question picker as Build a test; nothing to rebuild as the library grows (section 12) |
| 5 | What the window says first | Say explicitly that this is not a chat bot, and that the AI does not create questions, it only finds them; give examples | The opening lines in section 2 |
| 6 | Typing is slower than tapping | Fine: give them a format to type in | The format line, the words inside the box and the examples (section 9.2) |
| 7 | No usage numbers yet | Build it no matter what; it is not removed after four weeks | No keep-or-remove rule anywhere. The admin page shows usage as information only (section 7) |
| 8 | Hinglish | The AI asks a clarifying question | When the exam, the topics or the size is missing, or a phrase can be read two ways, the window asks one short question with answers to tap: a phrase that fits two topics gets "Which one?" with both to tap (section 11). The mode is not asked: it starts as Exam. Gemini reads what was typed; the words of the question are ours; numbers are still checked by our own code |
| 9 | Hand steps | Okay | Section 6 |
| — | The way in | A button, "Create custom test with AI"; a chat window opens | Section 9 |
| — | One build or two | Everything now | One build; there is no first and second release |
| — | Paid or free | The free version only | The Gemini keys already saved in Supabase; no billing account (section 3.1) |

Taken as agreed, because you did not object (say so if any of these is wrong): every line on
the screen is written by us; one tap question at a time, with "Skip — finish on Your test";
counts are kept, never what students type; replies are in English (it understands Hinglish and
Hindi digits); the app's own code reads first and Gemini reads only what it could not; the
window uses your four existing Gemini keys, which PDF import and the topic tagger also use; 20
AI-read messages per student per day and 500 per day for the whole site (you can change both on
the admin page); a "Testers only" setting to try it before it is on for everyone; the line for
a message that sounds like distress (section 11, rule 12).

My reading of one answer. Asked whether the window should first ask "Are you 18 or older?", you
said "no need to do all this things". So there is no age question: every student who can make a
custom test can use the window. If you want the question after all, say so; it is a small
addition.

### 3.1 What "Gemini on free keys" means

- **It costs nothing.** No billing account, no balance, nothing to top up.
- **Google may use and read what students type.** That is Google's rule for free keys (its
  exact words are in section 8.2). So the window says so under the box, every time; no name,
  e-mail or id is sent with a message; a message in which the app spots an e-mail address or a
  phone number is not sent at all; and the privacy page gets one new paragraph and names Google
  among the companies MockSetu uses (section 17.3 — your words to approve). Today that page
  says the companies MockSetu uses may not use students' data for themselves.
- **Free keys promise no capacity.** Google does not publish the free limits for these models.
  They are counted per Google project and per model, and the daily count starts again at
  Google's midnight (1:30 pm India time in winter, 12:30 pm from March to November). When
  Google refuses a message the student reads "Google's AI is busy right now" and gets what the
  app's own code understood; nothing breaks, and the admin page counts the refusals.
- **The keys are shared.** The window uses the same four free keys as PDF import and the topic
  tagger. On a busy day one can use up what another needs: a creator's paper import can be
  refused because of the window, or the window because of an import. Our own limit of 500
  messages a day keeps the window's share small. If it ever bites, the window can be given a
  free key of its own (section 6).
- **Google's rules say not to get round its limits.** Your site already uses four free keys in
  turn for PDF import, and this window does the same. No Google page says whether that counts
  as getting round them. Nothing here needs it decided; it is yours to know.
- **Google changes its models.** `gemini-2.5-flash` was shut down on 2026-12-01 and its calls
  now go to a different model. This window names one model in one place, and the Check button
  on the admin page shows which model really answered.

## 4. Things to know before you say go

1. **Nothing shows to students until your six steps are done** and you turn the switch on
   (section 6). The button stays hidden until then.
2. **The privacy page gets a new paragraph and a new date** (section 17.3). The same edit names
   Google among the companies MockSetu uses, for this window and for PDF import, which that
   page does not mention today.
3. **Students will still try to ask doubts.** Each gets one fixed line that says what the window
   is for.
4. **How fast Gemini answers is not known yet.** An outside benchmark measured several seconds
   from Google's small models on long requests. Ours is long too (the instructions, their
   examples and the topic list), so expect a few seconds. The window says "Reading what you
   typed…" and, after three seconds, "Still reading. This can take a few seconds." The real
   speed shows in your own try-out (section 6, step 5).
5. **Clarity, the screen recorder on the site, will not record what students type in the
   window.** Those parts are hidden from it.
6. **Twenty-five students who each use all 20 of their AI messages in a day** — keen students
   or throwaway accounts — use up the site's 500 for that day. After that everyone gets the
   app's own reading until midnight, India time (our own limits count the India day); nothing
   breaks. You can raise the 500 on the admin page, which also shows on which days it was
   reached.
7. **How well Gemini reads is measured on requests written by us**, not by real students, and
   only if you leave me the small key file of section 6. Otherwise the first numbers are your
   own try-out (step 5) and the counts on the admin page afterwards.

## 5. What it costs

| | |
|---|---|
| Money | Nothing. Free Gemini keys; no billing account |
| Database | Small. Opening the window: one tiny read. Each AI-read message: two tiny calls. Closing the window: one tiny call. Sometimes one or two topic-list reads, the same read Build a test makes. Nothing is added while students sit exams. The custom-tests page makes no extra request (while the setting is "Testers only" it makes one more small call for a signed-in student) |
| Other features | The window shares the four free Gemini keys with PDF import and the topic tagger (section 3.1) |
| Storage | One small row per student per day (deleted after about a week); a few dozen counter rows per day, with no student named on them; one row per tester |
| Build size | 32 new files, 21 existing files edited, roughly 7–8 thousand lines with tests: the same order as one wave of the custom-tests build |
| Your time | Six steps (section 6). Optional: one small key file during the build; one new free Gemini key later, only if you choose to |

## 6. Your steps

**Before the build:** only your word to start. The two queries and the example requests I asked
for earlier are not needed first.

**During the build, optional.** If you want to know how well Gemini reads before anything is
switched on, I need one of your Gemini keys in a small text file on this computer,
`supabase/.temp/gemini-keys.local`. The file is not there today; when the build reaches that
point I give you the exact steps (two minutes). It stays on this computer: it is never
uploaded, and a key never goes into chat. I then run the test requests through Gemini and tell
you how many it reads right. If you skip this, the first numbers come from your own try-out in
step 5.

**After the build,** in this order. After steps 1 and 3 I run a check from outside and tell you
pass or fail (section 22). Step 2 has its own check, which only you can run.

1. Paste `<date>_custom_tests_ask.sql` in the Supabase SQL editor, on the project your `.env`
   names (`dwqlxyvrlrwzjwmjiost`). Its last lines say whether every check passed; if they say
   anything else, send them to me.
2. Paste `20261206000000_security_hardening.sql` again (always last). It must end without an
   error: the editor shows "Success. No rows returned", or the line "Security hardening live:
   …". Then run the short check query from `docs/security-hardening.md`, step 2: all 11 rows
   say PASS.
3. Deploy the function (I can run it on your word):
   `npx supabase@latest functions deploy custom-test-ask --remote=dwqlxyvrlrwzjwmjiost --use-api --yes`
   It uses the Gemini keys already saved in Supabase: no new key and no new secret.
4. Push the site. The switch is still Off, so students see no change; the admin card arrives.
5. Try it yourself. Admin → Settings → Custom tests → "Create custom test with AI": press
   **Check** (it sends one tiny request on each key and shows which keys answer); choose
   **Testers only**; add a student account to the tester list (your admin account is not a
   student account; if you have no student account, sign up for one with another e-mail first).
   Then, as that student, on your phone if you can: walk the six examples in section 2, and type
   three requests the app cannot read on its own — a badly misspelt word ("prcntge"), a Hindi
   word for a topic, a description such as "train aur platform wale sawal" — and see that "Your
   test" is filled in right. (Example 6 needs a browser in which no exam was picked before: a
   private window does it.) The admin card then shows how fast the replies were and anything
   that failed; if something looks wrong, send me a picture of it.
6. Approve the privacy-page changes (section 17.3: one new paragraph, and Google named among
   the companies MockSetu uses), push them, then choose **On**.

Steps 1–3 and step 4 can be done in either order: until step 6 students see nothing new. Keep
everything else in order.

**Only if you choose to: a Gemini key for this window alone.** If the admin page shows Google
refusing messages often, or paper imports start failing on busy days: make one new free key in
Google AI Studio (a new project, no billing; Google may ask you to verify it with a phone) and
save it in Supabase → Edge Functions → Secrets as `CT_ASK_API_KEY`. The window then uses that
key for itself and leaves the four shared keys to PDF import and the tagger. If the new key
does not work at all, the window goes back to the shared keys and the admin card says so. Press
**Check** afterwards. Section 3.1 has the one thing to know about Google's rules and extra free
keys.

**To switch it off:** the admin switch → Off. Google's AI stops reading from the next message.
The button goes when a student next opens or reloads the custom-tests page; a page that is
already open, or was opened in the last five minutes, can keep showing it until then. A window
opened from such a page works with the app's own reading only.

## 7. What the admin page shows you

Counted without storing a sentence. Nothing here is a rule about keeping or removing the
feature: it stays. These numbers are for you to look at.

- **Use:** tests begun from the window, with and without Gemini's help. Query A1 (appendix A)
  shows the same beside tests built by hand and one-tap tests, and how often each kind is
  finished.
- **What students ask for:** messages the app read on its own and messages Gemini read; how
  many were understood, not understood, off topic; asked for an exam the library lacks (by
  exam); asked for a topic the library lacks; asked for something the builder cannot do (by
  kind). The part counted on students' phones is sent when the window closes, so it is close,
  not exact.
- **Health:** the time of the last good Gemini reply; today's failures by kind (Google refused:
  no free allowance left, or busy; a Google error; a key refused; a key that needs verifying;
  the model missing; too slow; a bad reply; blocked by Google; any other error); messages
  stopped by our own limits; the five heaviest users; how fast the replies were.

---

# Part 2 — Design

Read with `docs/custom-tests-plan.md`, `docs/custom-tests-contract.md` and
`src/lib/customTests/types.ts`. In the code this feature is called "ask" (`ct_ask_*`,
`custom-test-ask`, `src/lib/customTests/ask/`); on the screen it is "Create custom test with
AI".

## 8. Facts this stands on (checked 2026-12-10)

### 8.1 Production

- Custom tests are switched ON. The library: **705 questions, two exams** — SSC MTS 630 (7
  papers, 80 s a question), JEE Main 75 (1 paper, 144 s a question). English only. (From the
  public counts function `custom_test_bank()`.)
- The library holds papers of two kinds, previous-year and mock, and a paper with no kind set
  counts as mock (`20261204000000_custom_tests.sql` :830). So no line on the screen may call
  the questions "real exam" questions.
- Custom tests were pushed on 2026-12-10 (`083e5a3`); there is no usage history.
- `recipe.quick` on each test already tells how it began: `quick10`, `subject:<key>`, or null for
  the builder. The server keeps any string up to 60 characters there
  (`20261204000000_custom_tests.sql` :2260, :2612).

### 8.2 Google (pages under `aistudio.google.com/docs`, read 2026-12-10)

- **The owner's ruling (2026-12-10): Gemini, on free keys. Closed — it is not to be reopened in
  the build.** No age question is asked: that is the planner's reading of the owner's answer
  (section 3), and it stands unless the owner says otherwise.
- **Free keys ("Unpaid Services").** "Google uses the content you submit to the Services and any
  generated responses to provide, improve, and develop Google products and services and machine
  learning technologies"; "human reviewers may read, annotate, and process your API input and
  output"; Google disconnects the data "from your Google Account, API key, and Cloud project
  before reviewers see or annotate it"; "Do not submit sensitive, confidential, or personal
  information to the Unpaid Services." A key in a project with no active billing account counts
  as unpaid.
- **Limits** are per Google project and per model, not per key. Google no longer publishes the
  free numbers for the Flash and Flash-Lite text models (AI Studio shows them per project,
  behind a login). The per-day count starts again at midnight Pacific (13:30 IST in winter,
  12:30 IST from March to November). Our own limits count the India day, so the two days do not
  line up. Some free projects must be verified before they answer (403
  `FREE_TIER_VERIFICATION_REQUIRED`).
- **Several free projects.** The Gemini terms take in the Google APIs Terms of Service, which
  say: "You agree to, and will not attempt to circumvent, such limitations documented with each
  API." No Google page read says whether using several free projects in turn — as the PDF
  importer already does, and this window will — counts as that. The owner has been told (3.1).
- `gemini-3.5-flash-lite` is listed "Free of charge" on the free tier. Thinking is on at
  "minimal" by default, the lowest level listed (no "off"); `temperature`, `top_p` and `top_k`
  are ignored; a request whose last turn is a model turn is refused (400). `thinkingLevel`
  belongs to the Gemini 3 family; sent to a 2.x model it is an error.
- **Names that now point elsewhere.** `gemini-2.5-flash` was shut down on 2026-12-01 and its
  calls go to `gemini-3.5-flash-lite`; `gemini-3.5-flash` routes to 3.6 Flash. PDF import, the
  tagger and the group suggester still send those names, so some of their calls may now draw on
  the same free allowance as this window (not measured; the admin card's refusal counts are the
  only signal).
- `gemini-2.5-flash-lite` is open only to "users who have actively used" 2.5 models.
  `gemini-3.6-flash` thinks at "medium" by default, so it is slower.
- **Structured output.** Google's REST samples ask for JSON with
  `generationConfig.responseFormat.text` (`mimeType`, `schema`); its SDK samples use
  `responseMimeType` with `responseJsonSchema`, which the REST reference also lists. Enums,
  integer bounds, arrays, `required`, `anyOf` and nullable types (`"null"` in the type array)
  are documented; nullable is untested on our keys, so the form in 12.2 does not depend on it;
  string length limits are ignored. Section 15 says how the function finds the request form
  that works.
- **A "describe this model" call proves little.** Google's troubleshooting page: read-only calls
  such as `models.list` "only validate that your API key exists", and a 200 from them "doesn't
  guarantee that inference calls … are enabled for your project". So the admin Check sends a
  real, tiny request (section 15).
- **Refusals.** 403 is documented for a blocked or leaked key, a project denied access and a
  project that needs verifying. What a 429 carries (a retry time, the name of the quota), a 400
  "API key not valid" and a 404 for a model missing on one key are not in Google's pages: they
  are what this repo's PDF importer has seen (`ai-pdf-import/gemini.ts`).
- Safety filters are off by default for Gemini 2.5 and later, so a reply blocked for what a
  student typed should be rare. No page read says what Google does to a key whose requests it
  blocks.
- Context caching is "Not available" on the free tier for the Lite models. Nothing here plans
  around it.
- India is on the list of available regions (the extra rule for users in the EEA, Switzerland
  and the UK does not apply).
- No official latency figure for short prompts; an outside benchmark shows several seconds to
  the first word from the small models. Our request is a few thousand tokens (the instructions,
  their examples and the topic list), so several seconds is the honest expectation until it is
  measured (section 20).
- A Supabase function reads a new or changed secret at once: "you don't need to redeploy"
  (Supabase's documentation).

### 8.3 The keys, and who else uses them

- Four secrets hold four keys: `GEMINI_API_KEY`, `GEMINI_API_KEY_FALLBACK`,
  `GEMINI_API_KEY_FALLBACK2`, `GEMINI_API_KEY_FALLBACK3`. They are meant to come from four
  Google projects, which would be four separate free allowances. That has not been checked, and
  keys from one project share one allowance.
- **PDF import** (creators the admin has allowed): bursts of heavy calls while a paper is being
  read. **The topic tagger**: a cron call every minute while it has questions to tag, up to 12
  calls a run and 1,500 a day by its own count, leading with the Lite models. **The group
  suggester**: the admin only, rare.
- Nothing counts Gemini calls across features, and the tagger's "make way" check looks only at
  PDF import. So this window can be refused while the tagger works through a backlog, and its
  own calls can take allowance an import needs. The PDF importer also rests a whole key for
  hours after one daily refusal. Section 15 says how the window lives with that; section 6 has
  the way out (a key of its own).
- A model can be missing on one key and present on another: on 2026-09-23 2.5 Flash answered 404
  on three of the keys and worked on the fourth (`docs/ai-pdf-import.md`). Which keys answer for
  `gemini-3.5-flash-lite` today is not known; the admin Check shows it (section 15).
- `gemini()` in `ai-pdf-import/gemini.ts` never starts another key with under 5 s left, which
  is wrong for a short call a student is waiting on (this window tries the next key while 2.5 s
  remain). It keeps its "this key is resting" memory in the running copy of the function only;
  this window does the same (section 15). Importing that file (or `topic-tagger/models.ts`)
  pulls the whole client into the bundle. So this function carries its own small key walk.
- The local key file that `scripts/check-gemini-keys.mjs` reads,
  `supabase/.temp/gemini-keys.local`, is not on disk today. `supabase/.temp/` and `*.local` are
  git-ignored.

### 8.4 Law (not legal advice)

India's DPDP Act 2023 counts anyone under 18 as a child, and its rules on children's data start,
by our reading, on about 13 May 2027: eighteen months after the commencement notice published
with the Rules on 13 November 2025 (one official release says the 14th). That date is computed,
not printed anywhere, and the gazette itself was not read. The Act is about the whole site, not
this window in particular, and this plan does not settle what the site must do by then. What
the window does because of it: it sends no identity, stores nothing a student types, and names
Google on the privacy page.

### 8.5 The code

- **The one page exists**: "Your test" (`/custom-tests/new?step=setup`): number, time, mode,
  "Change" for topics, "See the N questions", and sections and name under "More options".
- **No path takes a ready-made draft today.** Quick 10 passes a URL flag and the builder builds
  the draft while it boots (`CustomTestBuilder.tsx` :212–:319). `initialDraft` is never passed
  (`BuilderProvider.tsx` :315). Writing `ct-draft-v1` directly shows "Picked up where you left
  off" with no Undo. So the hand-off is a **new boot branch** (section 13). The boot strips its
  URL flag only when it succeeds; after a failed fetch, Try again runs it once more from what
  the URL held on arrival (:233, :313–:319).
- **Traps when building a draft from outside:** without `nTouched: true` the number becomes 25;
  `toggleRow` unticks a row that is already on (the provider's `addRow` checks `rowState`
  first, `BuilderProvider.tsx` :614–:621; it is a React hook, so a pure function repeats the
  check with what `tree.ts` exports); the server accepts unknown topic ids (they match nothing
  → "too few" at Start); an own time whose `forN` differs from the final number shows a stray
  "Use N min" hint (`setup.ts` :745).
- **A draft with nothing to draw is sent from "Your test" to Topics** (`allowed()`,
  `CustomTestBuilder.tsx` :330), and a draft with no exam goes to the exam step when the
  library has several exams (:325–:329). Builder messages show on every step: inside "Your test"
  (`StepSetup.tsx`), and on the other steps as a notice at the top that goes after ten seconds
  (`CustomTestBuilder.tsx` :478). A zero draft is still never handed off: the student asked for
  a test and would land on a topic list.
- **Builder messages come only from the provider.** `replaceDraft` shows its extra lines
  without tying them to the replace (`BuilderProvider.tsx` :784), so Undo on the "replaced"
  toast would leave them on screen (:765–:769). That toast's Undo is also the `undo` of the
  render before the replace (`CustomTestBuilder.tsx` :235–:247), which looks for the old
  draft's last change. Nothing outside the provider can add a line; a page `Notice` is the
  working pattern for that (`CustomTestBuilder.tsx` :450).
- **The hub** (`src/pages/CustomTests.tsx`, the custom-tests page) draws its starting points
  with `HubStartBlock`: the heading, one line, the library fact, **Build a test**, then the
  ready-made tests. Its rule is one filled purple button per screen: Build a test is filled
  unless there is a test to resume, and then it steps down to an outline. A guest's tap goes
  through `/student-auth?returnTo=…` and comes back to the link it was for (`CustomTests.tsx`
  :203). At the daily test limit the button is drawn off under an amber line.
- **The login page** (`StudentAuth.tsx` :136–:152) sends a signed-in student on to its
  `returnTo` link as a new history entry — also when the student presses Back onto it. A
  `returnTo` that opened a window would open it again on every Back.
- **The hub holds one exam's topic list**, unfiltered, for signed-in students only
  (`CustomTests.tsx` :136). A history, previous-year or year filter changes every count. The tree
  reply does carry scope-wide totals for each filter (`facets`, `types.ts` :192).
- **With no stored choice the hub's exam is the one with the most questions**
  (`hubModel.ts` :48) — SSC MTS today, also for a JEE student. The hub reads its stored exam
  (`ct-hub-cat`) once, when it mounts (`CustomTests.tsx` :130); only its own exam choice
  (`onCategory`, :226) changes the exam on screen and the stored one together.
- **The hub already reads one settings row**: `fetchCustomTestsGate()` in `gate.ts` selects the
  `custom_tests` row of `app_settings`, throws when the read fails (so a network slip is never
  taken for "not installed"), and remembers an "on" for the day. The read is cached for five
  minutes (`use-custom-tests.ts` :207), and a page that stays open does not read again by
  itself (`refetchOnWindowFocus` is off, `App.tsx` :62). When a read fails, the page shows the
  last gate this session read (`lastKnownGate()`, `gate.ts` :119) or, failing that, the day's
  remembered "on", rebuilt from its three known parts only. The admin's setter merges its own
  keys into that row and leaves every other key alone (`admin_custom_test_settings_set`,
  `20261204000000_custom_tests.sql` :3670), and the first SQL file never overwrites the row
  (:239). So a new `ask` part inside that row reaches the hub with no new request and survives
  a save of the existing admin card.
- **Windows over a page** in custom tests are a `Drawer` on phones and, on wide screens, a Radix
  `Dialog` (`SectionAdd`, `MistakesDrawer`, the hub's exam picker) or a `Sheet` (`FilterPanel`).
  `CtDialogContent` gives the 44 px close target where it is used. Heavy ones are loaded only
  when opened (`MistakesCard` loads `MistakesDrawer` with `lazy`); the shared loader
  (`LazyDialogHost`) shows nothing while a chunk loads, which suits small chunks only.
- **Gates**: `custom_test__gate()` raises an error (28000) when the caller is not signed in or
  the account is gone, and returns a refusal for a creator (`not_student`) or when custom tests
  are off (`not_enabled`) (:511). `custom_test__day()` is the India day (:533).
  `admin_custom_test_stats()` is declared STABLE (:3727): a function modelled on it cannot
  delete rows unless it is declared VOLATILE. A function in a later SQL file must never be named
  `custom_test*`: `ct_*`, or `admin_ct_*` for the admin's.
- **Tests**: the contract test fails any `rpc('ct_…')` outside `api.ts` and wants a wrapper for
  every `ct_*` function in the follow-up list; the hub test pins the start block's order
  (heading "Start a new test" → the library fact → **Build a test** → ready-made tests) and that
  the old text before the button does not come back; the gate's own tests stub exactly the read
  it makes today and compare the whole gate object; both harnesses answer every
  `functions.invoke` with an error today.
- **Edge functions**: `exam-group-suggest` is the shape to follow (gateway JWT, own gate, one
  JSON call, version header), but it logs the request and the reply text, and returns
  `e.message` to the caller: neither may be copied.
- **The security-hardening file** ends in one notice; its 11-row PASS check is a separate
  read-only query in `docs/security-hardening.md`, step 2.
- **Clarity** is mounted on every non-admin route with no masking anywhere in `src/`.
- **The builder redesign** by another session is committed and pushed (`d71ff76`, 2026-12-10).
  It touched `src/pages/CustomTest*.tsx` (so also `CustomTests.tsx`),
  `src/components/customTests/**`, `src/lib/customTests/names.ts`,
  `src/__tests__/custom-tests-*.test.mjs`, `docs/custom-tests-ux.md` and
  `ct-preview.local/shots.json`; those files are free to edit now. That session confirmed what
  this plan relies on: "Your test" is step 2 of 2; a zero draft goes to Topics; `replaceDraft`
  reports `replacedChanges`; the hub stores the exam under `ct-hub-cat`; the quick and from boot
  branches keep their shape.

### 8.6 Research

- A conversational form scored 57 on the System Usability Scale against 76 for a single page
  (JMIR, 2021). People prefer answers to tap over typing (NN/g).
- "The model proposes, code decides" beats free agent loops for filling slots; chat models handle
  under-specified requests badly, so a fixed "what is still missing" check is more reliable.
- Google's own Gemini app makes full JEE Main and NEET practice papers from one sentence; its help
  page describes no control over topics, count or time. MockSetu's edge is its own library with
  checked answer keys, that control, and exams Google does not list (SSC MTS).
- **The window's words** (2026-12-10): three drafts read by two simulated first-time students
  (AI agents) and ranked by two more AI judges; both judges put the format-first draft highest.
  Both readers put the format before the warnings; the Hindi-medium reader did not know the
  words "chat bot" (what worked for him was "cannot solve doubts"); a line under the button that
  said "not from AI" read as a contradiction of the button; both asked what happens after they
  type; both wanted the short privacy line as an instruction ("Do not type …"). Section 9
  follows this. One line was changed after the trial, for truth: "real exam papers" became
  "papers already on MockSetu" (8.1).

## 9. The journey and the screen

Three things on the screen are the owner's rulings, and the copy deck may not change them: the
words "Create custom test with AI" (on the button and as the window's title), the sentence "This
is not a chat bot.", and a sentence saying that the AI does not write questions. Every other
line below is a draft from the wording trial (8.6); the copy deck in phase 1 settles those, each
within the plain-words rules of `docs/custom-tests-ux.md`, section 12. No line says "I": the
window is not a character.

### 9.1 The button

- **Where.** In the hub's start block (`HubStartBlock`), directly **under** "Build a test" and
  above the ready-made tests. The hub test pins the block's order, so that test changes in the
  same edit: heading → the library fact → Build a test → **Create custom test with AI** →
  ready-made tests.
- **The words.** On the button, exactly: "Create custom test with AI". Under it one grey line:
  "Type what you want. The AI finds questions from papers already on MockSetu."
- **The look.** A second button of the same width and height. It is never the filled purple one
  (the hub keeps one filled purple button per screen). The exact style, beside a filled and
  beside an outlined "Build a test", is settled with the preview pictures in phase 5 (section
  21).
- **Who sees it.** The `ask` part of the `custom_tests` settings row decides (section 14). The
  hub already reads that row (8.5), so the page makes no new request for it:
  - `mode` is `on`: every student, and guests.
  - `mode` is `testers`: only a signed-in student on the tester list. The hub learns that from
    one more small call, `ct_ask_status()`, made only in this mode and only for a signed-in
    student. The button appears when that call answers, a moment after the rest of the block;
    only testers ever see that.
  - `mode` is `off`, the row has no `ask` part (the SQL is not pasted), or no settings read has
    succeeded yet on this visit: nobody. So the site can be pushed before the SQL is pasted, and
    no button that says "AI" is drawn for a window that was never switched on. (When a later
    re-read fails, the page keeps its last good answer, as it does for every setting; whether
    Gemini is used is still decided by `ct_ask_status()` and by the function, each time.)
  - A creator account never sees it. At the daily test limit the button is drawn off under the
    hub's existing amber line, like Build a test.
- **Opening it.** A tap pushes `/custom-tests?ask=1` as a new history entry, so the phone's Back
  closes the window. A tap while the window is already open does nothing.
- **A guest's tap** goes to log in first. The return link is the plain hub
  (`loginTo('/custom-tests')`), never `?ask=1`: the login page sends a signed-in student on to
  its return link every time it is shown (8.5), so a link that opened the window would open it
  again on every Back. Instead the tap leaves a one-time note in `sessionStorage`
  (`ct-ask-open`) with the time of the tap. Any visit to the hub removes the note; if the
  visitor is signed in, may use the window, and the note is under 15 minutes old, the hub opens
  the window as a tap would. So the window never opens by itself long after the tap, or for
  someone who left the login page without signing in.
- **Arriving with `?ask=1` already in the address** (a reload, a link). The hub first waits
  until it knows the settings, the role, whether the day's test limit is reached and, in
  testers mode, the answer of `ct_ask_status()`. If the window may not open (off, not a tester,
  a creator, the daily test limit, a failed read, a guest), it replaces the entry with
  `/custom-tests` and the hub shows as usual. If it may: after a reload the entry still carries
  this page's mark, and the window just opens again with an empty thread; without the mark (a
  link) the hub replaces the entry with `/custom-tests` and pushes `?ask=1` on top. Either way
  Back and Close land on the hub.
- **Closing.** Close, Escape and Back all end on the hub. Close goes back one entry when this
  page pushed it (marked in the history state); otherwise it replaces the address with
  `/custom-tests`. The thread is kept while the hub stays open, so opening the window again
  shows it; leaving the hub clears it.

### 9.2 The window (360 px first)

- **Its form.** A window over the custom-tests page: the whole screen on a phone, a panel about
  440 px wide on a wide screen. One component, a Radix `Dialog` in both cases. It is not a
  `Drawer` on phones, as some custom-test windows are (8.5): a sheet that can be dragged away
  fights with a text box and the on-screen keyboard.
- **Loading.** The frame — the title, Close and "Loading…" — ships with the hub. The body (the
  reader, the thread, the box) is loaded when the window is first opened. So a tap shows the
  window at once, even on a slow phone, and the hub's own bundle barely grows.
- **The keyboard.** On a phone the panel's height follows the visible part of the screen
  (`window.visualViewport`), so the box stays above the on-screen keyboard; "the keyboard is
  open" means the visible height is under three quarters of the screen. Opening the window does
  not put the cursor in the box (focus goes to the title), so the keyboard does not cover the
  opening lines before they are read. No headless picture can prove any of this: the owner's
  try-out on a real phone (section 6, step 5) is the check.
- `?ask=1` is honoured only for someone who may use the window (9.1).
- **Header:** the title "Create custom test with AI", and Close.
- **The opening**, the first thing in the thread (section 2 shows it whole):
  1. "Type the test you want for SSC MTS, like this:" and, set apart, the format: "Topic, how
     many questions, how many minutes".
  2. "The AI does not write questions. It finds them in the papers already on MockSetu."
  3. "This is not a chat bot. It cannot solve doubts or explain answers."
  4. "You can check and change your test before you start it."
  5. Three examples to tap, made from the real library and never asking for more than it holds:
     "{chapter}, {n} questions, {min} min"; "{chapter} ke {n} sawal, {min} minute"; "{subject},
     {n} questions, no timer". Tapping one sends it.
- **When no exam is settled** (several exams in the library, none named and none chosen before),
  the window shows "Which exam?" with the exams to tap in place of line 1 and the examples. It
  stays the open question until an exam is tapped or named: the exam has no default (section
  11, rule 1). A student who types instead is not asked a second question. The message goes
  through the early endings first (section 10, rule 12: distress, off topic or something the
  builder cannot do, an exam the library lacks). If none applies and it names no exam, the reply
  is one line, "Tap your exam first. What you typed is kept.", with the exams to tap again, and
  the message is read against the exam they tap. The tap goes through the hub's own exam choice
  (`onCategory`, 8.5), so the hub behind the window, its topic list and Build a test follow it,
  and so does the next visit. Line 1 and the examples then appear for that exam.
- **The thread:** the student's messages, the window's short lines, answers to tap. It is a
  polite live region (`role="log"`), so a screen reader hears each reply.
- After each message the reply carries the test so far in one line: "SSC MTS · Percentage ·
  5 questions · 7 min".
- **The box** (300 characters), with "Type here: topic, questions, minutes" inside it, and
  **Send**. Enter sends too.
- *(Changed on 2026-12-17 by the owner's ruling, after the feature went live: the line under the
  box is now one link, the same for everyone — "Read our Privacy Policy before using this." — that
  opens the privacy page in a new tab at the paragraph "Create custom test with AI". The window
  no longer shows the two wordings below; what they said is on the privacy page. Contract
  decision 110.)*
- **Under the box, always, one line that is true for this student at this moment.** When Gemini
  may read their messages: "Google's AI may read this. Do not type name, phone, e-mail."
  Tapping it opens the full text, which is also shown open the first time on this phone: "Do
  not type your name, phone number or e-mail. Google's AI (Gemini) may read what you type.
  Google may use it to make its products better, and people at Google may read it. MockSetu
  does not save what you type." When Gemini will not be used for this student for now — their
  messages for the day are used, the site's limit is reached, the switch went off, or the
  status call failed — the phone stops calling the function and the line reads: "Read on your
  phone. Nothing is sent to Google."
- **While reading:** "Reading what you typed…"; after three seconds: "Still reading. This can
  take a few seconds."
- When nothing is missing: a summary card and one button, **"See your test →"**.
- Once the topics are known: "Skip — finish on Your test", a small link under the answers. It
  hands off with whatever is still missing left at the builder's own start: 25 questions (fewer
  if the topics hold fewer) and the suggested time.
- While the keyboard is open the summary card collapses to its one summary line; the line under
  the box stays.
- The thread and the box carry `data-clarity-mask`.
- **The calls the window makes.** On opening, `ct_ask_status()`: may Gemini read this student's
  messages, how many are left today and, when none are, which limit was reached. If that call
  fails the window still works, with the reader on the phone alone, and the line under the box
  says so. On closing or handing off, `ct_ask_note()`: the counts of what the phone answered by
  itself (section 14), sent once. If that call fails nothing is shown and nothing is tried
  again.

### 9.3 After the hand-off

"Your test" opens with "Made from what you typed. Check it, then start." and one line for
anything assumed ("Exam mode — change it below"). From there it is the normal builder. If the
phone already held a draft, the builder's "replaced" toast offers Undo, as it does for Quick 10;
Undo brings the old draft back and takes these lines away with it (section 13, step 3, says
what that needs). The phone's Back goes to the hub, not to an empty window: the hand-off
replaces the window's history entry.

## 10. The reader on the phone (always on)

Pure code in `src/lib/customTests/ask/`. It never guesses: **a part of the test is filled only
when the reader is sure; otherwise it stays empty and the app asks.**

1. **Tidy the text.** Lower case; Devanagari digits to 0–9; number words to digits (English;
   Hinglish ek…sau; Hindi-script forms of the same); hour fractions in both scripts (aadha /
   आधा, sawa / सवा, dedh / डेढ़, paune / पौने, dhai / ढाई, saadhe / साढ़े) to minutes.
2. **Numbers count only beside a unit**, or, with no unit of their own, beside two or more
   subject or chapter names (each one's own number, rule 7). The side comes from the first
   name-and-number pair and holds for the rest: "10 maths 10 reasoning" is number-first, "maths
   10 reasoning 10 gk 5" is name-first; the same number twice ("phy chem maths 10-10") means
   that many from each. If names and numbers do not pair off cleanly, nothing is filled from
   them and the app asks. Questions: q, que, ques, qs, qns, question(s), sawal, sawaal, swal,
   saval, prashn, प्रश्न, सवाल. Time: min, mins, minute(s), m, ghanta, ghante, hr, hrs, hour(s),
   घंटा, मिनट; "per question", "har sawal"; and "time" or "timer" with a number ("time 15" = 15
   min; under 5 the app asks "2 hours" or "2 min"). No timer: "no timer", "bina timer", "without
   time", "time nahi", "untimed". "sab / saare / all" beside a question word ("sab sawal", "all
   questions") = every question the topics hold, up to the limit, in any message. It is kept as a
   setting, not as a number: when topics are added or removed later it is counted again, until
   the student types a number. "do" and "ek" are never numbers unless a unit follows ("bana do",
   "ek test"). Numbers beside other words are not counts: tier 1, shift 2, class 12, "10 din", "I
   am 17", years. The number usually comes before its unit ("20 sawal"); straight after it
   ("questions 20", "sawal 20") it is still a count — unless the message is about one numbered
   question: "no.", "number" or "#" between them ("sawal no. 4"), the letter stuck to the number
   ("Q4"), or a word from rule 9's explanations list in the message ("explain question 4"). Then
   the number points at one question and is not a count.
3. **Replies to the open question.** A bare number fills the part just asked. "haan / yes / ok" =
   the first answer. "koi bhi / kuch bhi / any / chalega / aap decide" = the default. "sab / saare
   / all" = the most allowed. "real exam jaisa / exam jitna" = the suggested time. None of these
   answers "Which exam?": only a tap or an exam's name settles the exam, and such a reply gets
   rule 12's third ending.
4. **Exam.** The library's exam names and short forms ("mts", "jee", "mains"), and a fixed list of
   well-known exams the library may lack (NEET, SSC CGL, CHSL, JEE Advanced, BITSAT, CAT, UPSC,
   bank exams …) so "SSC CGL" is never read as SSC MTS. An exam on that list that the library
   now holds is read as the library's own, so a new exam needs no edit here.
5. **Names.** Subjects, chapters and topics of the settled exam by the same normalised key the
   database uses (`syllabus_norm_key`, ported and parity-tested); a small hand-made list of short
   forms on subject and chapter rows (quant, maths, GK, GS, GA, reasoning, english, DI, phy, chem
   …); a spelling slip of one letter (two for long words) only when exactly one name fits. Names
   are matched first, the longest first, on the tidied text; a word inside a matched name
   ("time" in Time and Work, "number" in Number System) is then no longer a unit, a filler or
   the mark of a numbered question. A name that sits under two subjects ("First Law of
   Thermodynamics" in JEE Physics and Chemistry) is not guessed: the app asks which. While the
   exam is not settled, no name is read: "Which exam?" is the open question (9.2), and the same
   message is read against the exam the student taps.
6. **Fixed words.** Practice / exam mode. "Got wrong before" (galat, wrong, mistakes). "Not seen
   before" (naye, new, fresh — on their own). Previous-year papers ("previous year", "PYQ",
   "pichle saal"), mock papers only, and years. Answer type (MCQ, integer / numeric).
7. **Per-subject numbers.** "10 maths 10 reasoning", "phy chem maths 10-10", "aadha maths aadha
   english", "har topic se 5".
8. **Corrections.** "… hata do / remove / nahi chahiye" removes; "… bhi / add / aur" adds; "sirf /
   only …" replaces. A number with no unit and no open question ("nahi 30 kar do") gets two
   answers to tap: "30 questions" / "30 min". The questions answer never offers more than the
   topics hold: it reads "All 5 questions" instead, and when the test already has them all only
   "30 min" is offered, under one line that says why ("Percentage has only 5 questions."). "5
   aur badha do / 5 more / 5 kam" changes the known number by 5 (code does the sum); a time the
   student did not type follows the new number (30 questions · 40 min), a typed total time
   stays, and a typed per-question time ("1 min har sawal") is worked out again for the new
   number. A range ("20-25") takes the upper end; "kam se kam 30 / at least 30" takes 30.
9. **Things the builder cannot do**, by keyword: difficulty (hard, tough, easy, level), negative
   marking, marks, explanations or solutions (explain, solution, samjhao, "ka answer"), writing
   new questions ("generate", "AI se", "naye sawal likho", "write new questions" — "test banao",
   "sawal banao", "bana do", "make" and "create" are only fillers: they are the everyday way to
   ask for a test), the last test again ("dobara", "again", "same test", "last time", "pichla
   test", "kal wala"), another language (hindi, "hindi mein", bengali, marathi … — never
   "english", which is a subject), a full official paper ("full paper", "pura paper", "poora
   test", "full test", "full length", "full mock", pattern, shift, tier). "Paper" or "mock"
   beside "previous year", "PYQ", a year, a topic or a number is not this: it is the filter in
   rule 6 — unless it comes straight after a full-paper word ("full length mock", "full mock
   100 questions"), where it is part of that phrase and sets no filter.
10. **Not about a test.** Name, roll number, "result kab": the off-topic line, no call.
    **Personal details** get their own fixed line (section 11, rule 9) and no call: an e-mail
    address; a phone-like number (ten or more digits once spaces, hyphens, dots, slashes,
    brackets and "+" are dropped, or eight or more in one unbroken run); a date written as day,
    month and year. Such a message is never sent to Gemini, and the digits or the address are
    never shown back, quoted or offered as an answer. Years ("2023-24", "2022 2023") and
    per-subject numbers ("10 10 10 10") are not personal details: a group that is a year (1990
    to 2100) or a one- or two-digit number does not count towards the ten. The golden set holds
    both kinds, and the exact pattern is settled against it in phase 1. A list of distress
    phrases — it starts with "jeena nahi", "marna hai", "mar jaun", "khud ko khatam", "zinda
    nahi rehna", "suicide", "kill myself", "end my life" and the Devanagari forms of the Hindi
    ones — and a short list of milder exam-stress phrases ("fail ho jaunga", "darr lag raha
    hai", "nahi ho payega"): section 11, rule 12. These lists and the personal-details check
    are looked at first, before anything else is read, and a message that matches one is never
    sent to AI reading. The phone's distress list is the only guard while no exam is settled or
    Gemini is not used, so the golden set's distress slice is also run in both of those states,
    and a phrase that slips through joins the list.
11. **Every word must be accounted for.** If any word is left over that is not a known filler
    ("ka", "ke", "ki", "के", "का", "की", "of", "on", "chahiye", "चाहिए", "please", "bana do",
    "banao", "kar do", "karo", "kardo", "de do", "do" with no unit after it, "wala", "wale",
    "wali", "वाले", "test", "aaj", "kal", "today", "yesterday", "nahi" at the start of a
    correction, a question or time word with no number …), the message is **not** fully read:
    it goes to AI reading when that is available, and otherwise the app says which words it
    did not understand ("Could not understand 'important'.") and carries on with the rest. A
    number with no unit is never a left-over word: rule 8 handles it on the phone, and it is
    no reason to call Gemini. The lists in rules 2–11 are starting lists: the golden set
    (section 20) grows them in phase 1, and a word joins a list only if it never causes a wrong
    fill.
12. **Three cases end the reading early**, checked in this order, so that a fixed line is never
    followed by "Could not understand" or by a Gemini call. First: the message is not about a test
    (rule 10), or it asks for something the builder cannot do and holds no topic, count or time
    ("explain question 4 of yesterday's test"; the 4 is not a count, rule 2). That line and its
    answer are the whole reply. (With no exam settled, names cannot be read yet, so the message
    holds a topic only if words are left over once the keyword, a numbered question and the
    fillers are set aside.) Second: the message names an exam the library lacks. That line and
    the real exams to tap are the whole reply, and the message is read again against the exam
    the student taps, with the missing exam's name set aside (a subject only that exam has,
    "biology", is then a word not understood, rule 11). Third: the exam is not settled (rule 5).
    "Which exam?" is already the open question (9.2), so the reply is one line, "Tap your exam
    first. What you typed is kept.", with the exams to tap again; the same message is then read
    against the exam the student taps.

## 11. The conversation rules (code decides, never the model)

| Part of the test | Where it comes from | If missing |
|------------------|--------------------|------------|
| Exam | Named in the message → the exam the student last chose (the hub's own stored choice, `ct-hub-cat`) → the only exam in the library | Several exams and no stored choice: the window opens with "Which exam?" (9.2), which stays the open question until an exam is tapped or named. The tap goes through the hub's own exam choice, so it is remembered. Always said in the summary line |
| What to practise | Names in the message | Ask "What do you want to practise?" with the subjects (tick several, each with its count) and "Everything" |
| How many, how long | Numbers with units | **One** question. Both missing: "How big?" [10 questions · 14 min] [25 questions · 34 min] [50 questions · 67 min] [25 questions · no timer]. Sizes the topics cannot fill are left out and everything they hold is offered in their place (topics that hold 12: [10 questions · 14 min] [All 12 questions · 16 min] [All 12 questions · no timer]). Only the number missing and no timer: "How many?" [10 questions · no timer] [25 questions · no timer] [50 questions · no timer], with sizes the topics cannot fill left out as in "How big?". Only the number missing and a time given: "How many?" with [22 questions · fits 30 min] first — never more than the topics hold or the most allowed in one test ([All 12 questions · 16 min] in its place). Only the time missing: "How long?" [34 min · like the real exam] [No timer]. Minutes always come from the builder's own `suggestedMinutes`. Under the answers, once the topics are known: "Skip — finish on Your test" (9.2) |
| Mode | "practice", "answer after each question", "exam" | Exam, said on "Your test" |
| Got wrong before / Not seen before | section 10.6 | Not asked |
| Previous-year only, years, answer type | section 10.6 | Not asked |
| Per-subject numbers | section 10.7 | Not asked |

Rules:

1. Never ask for something already given. Never ask the same thing twice: a second miss takes the
   default and says so. The one exception is "Which exam?": the exam has no default, so that
   question stays open until an exam is tapped or named (9.2). The defaults: for what to
   practise, "Everything" (the whole exam); for the unit of a bare number ("30 questions" or
   "30 min"), questions; for "time" with a number under 5 ("2 hours" or "2 min"), hours; for
   which topics, or which subject, a name means ("Which one?"), every reading offered,
   together; for the size, only the part still missing, filled as Skip fills it: 25 questions
   (fewer if the topics hold fewer), and the suggested time. A number or a time the student
   typed is never replaced by a default.
2. One question at a time, at most five answers in view, each answer says what it does ("10
   questions", not "10"), plus typing. "Which exam?", the exams under "You can practise:" (rule
   7) and "What do you want to practise?" are the exception to five: they offer every exam, or
   every subject, the library holds, and a longer list scrolls inside the thread. At most three
   questions to build a test (exam, topics, size). One thing can add one tap and is rare: a
   choice between two readings (which subject a name belongs to; which of two topics a phrase
   means, rule 13; "30 questions" or "30 min"; "2 hours" or "2 min"). When several things are
   missing they are asked in this order: the exam, what to practise, the unit of a bare number,
   the size.
3. Any message can change anything. The reply is applied as a change to what is known: replace,
   add or remove. One step back is always there ("Undo that").
4. Counts shown are the database's. When a filter is set (wrong before, not seen, previous-year,
   years, answer type) the app first checks the totals it already holds; if the filter leaves
   nothing it says so in one line ("You haven't got any questions wrong yet." / "No 2024 papers
   yet.") and drops the filter; when only some of several typed years have papers, it keeps
   those and names the rest in a line of the same kind ("No 2021 papers yet."); otherwise it
   fetches the filtered counts before the summary. **A test with nothing in it is never handed
   off.**
5. Fewer questions than asked: "Only 16 questions in these two chapters — set to 16." When
   fewer than 5 exist, or fewer than half the number asked, one named answer with its count: "Add
   all of Numerical and Mathematical Ability (180 questions)". So 20 asked and 16 found gets the
   line alone; 20 asked and 9 found (example 1 in section 2) gets the line and the answer. That
   answer is never a question of its own: it is shown as one more answer under the question
   that is due, or under the summary card when nothing is due. Tapping it adds the subject and
   sets the number back to what the student asked for, within the limits (when a limit cuts
   it, rule 6's line is shown then); a typed total time stays, and a time the student did not
   type follows the new number. It is not offered when the picks are already whole subjects. When
   this line and rule 6's would both fire, only this one is shown.
6. More than the limits (the admin's `max_questions` and `max_minutes`, 100 and 300 today): the
   builder's own words ("100 is the most in one test.", "300 min is the most.", `setup.ts` :167,
   :184) with what was done added, as its "Only N" line has it: "100 is the most in one test —
   set to 100." / "300 min is the most — set to 300 min."
7. Something named that the library does not have: "Could not find 'thermodynamics' in SSC MTS."
   and, when no other topic was read, "What do you want to practise?" with the subjects. Only
   AI reading can tell this (its `not_found` phrases): the reader on the phone cannot tell an
   unknown name from an unknown word, so when Gemini is not reached the word gets section 10,
   rule 11's "Could not understand 'thermodynamics'." An exam the library lacks: "MockSetu has
   no NEET questions yet. You can practise:" with the real exams. When only AI reading caught
   it (`exam: "other"`: an exam outside the phone's fixed list), there is no name to show. The
   line is then "MockSetu has no questions for that exam yet. You can practise:" with the real
   exams, and the message is read against the exam the student taps on the phone alone, so one
   message is never sent to Gemini twice for this.
8. Things the builder cannot do — one fixed line each, with the nearest thing it can do:
   difficulty ("Difficulty cannot be chosen yet."); negative marking or marks ("Marks and
   negative marking cannot be set yet."); explanations ("This cannot solve doubts or explain
   answers. In Practice mode you see the right answer after each question." answer: "Practice
   mode"); writing new questions ("It cannot make new questions. Your test uses questions from
   papers already on MockSetu." answer: "Not seen before"); another language ("Questions are
   in English only for now."); a full official paper ("Full papers are in the mock library.",
   with a link to it); "like last time" ("Your earlier tests are in My tests.", with a link to
   it, where "Same questions again" and "New questions" already are); per-subject numbers that
   the sections editor cannot hold ("They are mixed: 20 questions. To set a number for each,
   open More options on Your test."); anything else AI reading marks as not possible
   (`unsupported: "other"`): "Part of what you typed cannot be set here.", and the reading
   carries on with the rest.
9. Off topic: "This only makes tests. Type like this: Percentage, 15 questions, 20 min." Personal
   details (section 10, rule 10): "Do not type phone numbers, e-mail or other personal details
   here. Type like this: Percentage, 15 questions, 20 min." The example in both lines is made
   from the student's own exam, as in 9.2. While no exam is settled there is nothing to make it
   from: both lines then end after their first sentence, and the exams to tap are shown again
   under them.
10. The model's own words are never shown.
11. Every line keeps the plain-words rules (`docs/custom-tests-ux.md`, section 12), and uses the
    builder's own names: "Got wrong before", "Not seen before", "Build a test", "Your test".
    No line says "I": the window is not a character.
12. **A message that sounds like distress or self-harm** never gets the off-topic line, the
    "Which exam?" question or any other question. It gets one fixed, kind line with a helpline
    and nothing about tests. Draft: "That sounds really hard. You can talk to someone right now,
    free, at any hour: Tele-MANAS, call 14416." (Taken as agreed, section 3; the copy deck
    holds the final words. Tele-MANAS is the Government of India's mental-health line: 14416 or
    1-800-891-4416, toll-free, 24×7, 20 languages, by the Press Information Bureau's releases as
    searched on 2026-12-10; the ministry's own site would not load.) Milder exam stress ("fail
    ho jaunga"; section 10, rule 10's second list, or AI reading's `stress`) gets one gentle
    line — draft: "Exams are heavy. One small step helps." — and one answer: "Make a short test
    on one subject". That answer asks "What do you want to practise?" with the subjects, one to
    tap (after an exam is tapped, if none is settled), and then shows the summary card for 10
    questions at the suggested time (fewer if the subject holds fewer) with "See your test →",
    asking nothing more.
13. **A phrase that fits more than one topic is asked about, not guessed** (the owner's ruling
    8, section 3). When Gemini returns such a phrase with the topics it could mean (`choose`,
    12.2), the window asks "Which one?" with those topics to tap, each with its count; more than
    one can be ticked. The words of the question are fixed and the answers are rows of the
    outline, so nothing Gemini wrote is shown. The reader on the phone does the same for a name
    that sits under two subjects (section 10, rule 5).
14. **When Gemini cannot tell what was meant** (its `unclear`, or a reply that adds nothing to
    what the phone read), the window still asks, as the same ruling wants: section 10, rule
    11's line for the words not understood, the format example again ("Type like this:
    Percentage, 15 questions, 20 min."), and the question for the next missing part with its
    answers to tap. Gemini reads; the question is always the window's own.

## 12. AI reading (Gemini)

Called only when the reader on the phone left words unread, AI reading is on for this student,
the limits allow, and the message holds no personal details (section 10, rule 10). One request
per message and one model; inside one time budget the request may be tried on more than one key
(section 15).

Gemini returns the filled form below as JSON: the "query" the owner described (section 3). It
is not SQL, Gemini never touches the database, and it never sees a question. The app turns the
form into the same recipe the builder makes, and the same server function as for every custom
test (`custom_test_create`) picks the questions. So nothing here is rebuilt as the library
grows: the outline is read from the library each time.

### 12.1 What is sent

- A fixed system instruction: the job (fill a form from a student's message), the rules below,
  and about eight worked examples that use **their own small outline** (never the live one).
- The user turn as **one JSON object** — never free text the message could break out of:
  `{today, exam, exams, outline, known, asked, message}`.
  - `exams`: the names of the exams in the library.
  - `outline`: one numbered line per subject, chapter and topic of the settled exam that has
    questions, indented, **without counts** (so the model cannot copy a count for a line number):
    `17  Percentage`. Subject and chapter lines carry their short forms: `3  Numerical and
    Mathematical Ability [quant, maths]`. Built on the phone from the tree it already holds
    (`buildTreeIndex(...).order`). At most 600 lines and 16 KB; every line must match a fixed
    pattern. An exam too large for that sends subjects and chapters only: Gemini can then pick a
    chapter but not a topic inside it, and the reader on the phone still matches topic names.
  - `known`: what is already settled ("all questions" as a setting, not a number). `asked`: the
    question just asked, if any.
  - `message`: the tidied text (numbers already turned into digits by the phone), at most 300
    characters. A message with personal details in it (section 10, rule 10) never gets here:
    the phone does not send it, and the function refuses one that arrives anyway
    (`bad_request`).

Not sent: the student's name, e-mail, id, history, or anything else.

The phone keeps the exact list of rows it sent, and reads the reply's line numbers against
**that** list, never against a newer one.

### 12.2 What comes back (schema-forced JSON; a change, not the whole state)

```
intent       "build" | "off_topic" | "stress" | "distress" | "unclear"
exam         one of `exams` | "other" | null
topics       { change: "replace" | "add" | "remove" | null,
               all: true | false,
               lines:  [ { line, name } ]      at most 40
               except: [ { line, name } ] }    used with all
split        [ { line, name, questions } ]     per-subject numbers
per_pick     integer | null                    "5 from each"
questions    integer | null                    1..1000
all_questions true | false
time         { kind: "total_minutes" | "seconds_per_question" | "none" | "suggested" | null,
               value: integer | null }
mode         "exam" | "practice" | null
history      "wrong" | "unseen" | null
paper_type   "pyq" | "mock" | null
years        [ integers ]                      1990..2100, at most 5
answer_type  "mcq" | "numeric" | null
unsupported  [ "difficulty" | "negative_marking" | "marks" | "explanations" | "new_questions"
               | "full_paper" | "other_language" | "repeat_last" | "other" ]
not_found    [ at most 5 phrases copied from the message ]
choose       { phrase, lines: [ { line, name } ] } | null
                                               a phrase that fits 2 to 4 topics equally
```

Wide bounds in the schema, clamps only in code — so "150 sawal" arrives as 150 and the student is
told "set to 100", never silently changed. The reply reader treats a missing field, `null` and
an empty list alike, so the form does not depend on the model honouring nullable types (8.2).

### 12.3 What code checks

The function runs every check that needs only the request it was sent: the picks, `choose`,
`not_found`, `years` and the enums. It counts its repairs and drops. The phone then reads the
reply's line numbers against the rows it sent (12.1) and runs the number check, which needs the
phone's own number reader (`tidy.ts`) and so is not copied into the function. The
personal-details check runs in both places, on the tidied text: on the phone before anything
is sent, and in the function on arrival (`bad_request`). Its patterns exist in two copies,
which the parity test keeps equal (section 15).

- **Every pick is `{line, name}`.** It is kept only if the name matches that line of the outline
  that was sent. Otherwise it is repaired to the one line whose name matches exactly, or dropped.
  Repairs and drops are counted. A parent and its child together are reduced to the wider one.
- Picks are sorted and de-duplicated (their order carries nothing).
- **A number from the model is kept only if the phone's own number reader finds it in the
  message** — as typed, after converting the unit the student typed (hours to minutes, minutes to
  seconds a question), or as the known value changed by a number in the message ("5 aur badha
  do"). A number the student never typed is dropped.
- `not_found` phrases are kept only if they occur in the message. `years` are clamped.
- `choose` is kept only if its phrase occurs in the message and at least two of its lines pass
  the pick check above; the window then asks "Which one?" (section 11, rule 13). With one line
  left it is an ordinary pick; with none, the phrase is treated as not found.
- Unknown enum values become null. `exam` different from the outline's exam: the phone switches
  exam, fetches that topic list and asks once more (counted as a second message; rare, because
  the phone settles the exam first).
- A reply that is cut off (`finishReason`), blocked, not JSON or late is a failure: the student
  gets what the phone understood and answers to tap. **The message still counts** against the
  student's 20 and the site's 500 (giving it back would be a way round the limits).

### 12.4 Who settles what when both readers found something

Numbers and times beside a unit: the phone. Topics, corrections, and anything in the words the
phone left over: the model, after the checks above. The screen shows nothing until both are
merged, so the student never sees a value flip.

### 12.5 Settings

One model: `gemini-3.5-flash-lite`, named in one place in the function. The optional secret
`CT_ASK_MODEL` changes it without deploying anything again. It is accepted only when it names a
`gemini-3…` model, because `thinkingLevel` is an error on older ones (8.2); any other value is
ignored, and the admin Check says so. `thinkingLevel: "minimal"` sent explicitly (never with
`thinkingBudget`), no temperature, `maxOutputTokens` 1024, the conversation always ends on the
user turn. One time budget for the whole function, about 8 s, counted from the moment the
request arrives (set from what phases 6 and 8 measure). The phone waits four seconds longer
than that budget and never sends a message twice by itself; if it gives up first, it shows the
"could not read" line of section 18. Logged per call: codes, sizes, the key's slot (never the
key), the model id that actually answered, milliseconds, token counts. **Never the message or
the reply.**

## 13. Hand-off to "Your test"

1. "See your test →" writes a small **spec** to `sessionStorage` (`ct-ask-spec-v1`): the exam's
   keys and language, the chosen row keys, the filters, the number, the time, the mode, any
   per-subject numbers, the lines to show, and whether the AI helped.
2. It navigates to `/custom-tests/new?step=setup&ask=1` with `replace`.
3. A new boot branch in the builder (beside `?quick` and `?from`, with `booting` starting true)
   reads the spec, fetches the tree, and calls a new pure `askDraft()` next to `quickDraft()`:
   rows added the way the provider's `addRow` does (a row whose `rowState` is already "on" is
   skipped, otherwise `toggleRow`; `tree.ts` exports both), rows the tree no longer has dropped
   with the existing "no longer exist" words, `nTouched: true`, the time in the builder's own
   kinds (a time the student typed is `own`, with `forN` set to the final number — a
   per-question time as its total for that number; one they did not type is `suggested`, so it
   follows the number on "Your test"; no timer is `none`), `quick: "ask"` or `"ask-ai"`. Then
   `replaceDraft(draft, messages)`; when it reports that the phone already held a draft with
   picks, the builder shows the existing "replaced" toast with Undo, as Quick 10 does
   (`CustomTestBuilder.tsx` :278). Only when the boot has succeeded are the spec removed from
   `sessionStorage` and the URL stripped, together, where the other branches strip their flags
   (:313–:319). So Try again after a failed fetch, or a reload during it, finds the spec again.
   Two small edits in `BuilderProvider.tsx` let Undo take the hand-off's lines away together
   with the draft they describe (8.5): `replaceDraft` ties its lines to the replace, and `undo`
   reads the draft's current last change from a ref, because the toast holds the `undo` of the
   render before the replace.
4. No spec (blocked storage, a new tab, a link opened by hand): the boot branch leaves any saved
   draft as it is and lands where the builder itself lands for `?step=setup` without `ask=1`
   (8.5): the exam step when there are several exams and no saved draft; Topics when the saved
   draft leaves nothing to draw; otherwise "Your test" — with the saved draft, or, when the
   library has one exam and there is no saved draft, with a fresh draft of that whole exam (the
   builder ticks the only exam itself, `CustomTestBuilder.tsx` :333–:347). On top is a page
   notice of the kind the builder already has for a missing test (8.5): "Your typed request
   did not come through. Build your test here." A reload after a finished hand-off cannot land
   here: the spec and the address were cleared together in step 3.

`quick` stays on the draft while the student edits it, so the admin figure is labelled "tests
begun from the window", not "made by AI". Two actions clear it, and both also clear the topics
the window chose: a switch to another exam group (`switchGroup`, `draft.ts` :378) and Start over
(:469; its Undo brings `quick` back with the rest of the draft). A test made after either, when
it was not undone, is counted as built by hand.

## 14. Database — `<date>_custom_tests_ask.sql`

- Refuses to run before `20261204000000_custom_tests.sql`. Safe to paste twice. Closing
  self-check and `NOTIFY pgrst, 'reload schema'`. Grants and revokes name `PUBLIC, anon,
  authenticated`. **The hardening file is pasted again after it.**
- **Settings: a new `ask` part inside the existing `custom_tests` row of `app_settings`**:
  `{mode: "off" | "testers" | "on", per_student: 20, per_day: 500}`. The file adds it only when
  the row has none, so a second paste never resets what the admin chose. Its presence means
  "installed"; `mode` starts as **off**. Why inside that row: the hub already reads it, so the
  button costs no new request and the gate's query does not change; the existing admin setter
  merges its own keys and leaves `ask` alone; the first SQL file never overwrites the row (all
  in 8.5). The row is world-readable like every settings row: no secret and no prompt goes in
  it.
- `ct_ask_usage (user_id → auth.users ON DELETE CASCADE, day, calls, notes)` — one row per
  student per day: `calls` counts AI-read messages, `notes` counts `ct_ask_note` calls. A
  student may read their own rows; nothing is writable from the browser.
- `ct_ask_tally (day, key, n)` — counters under a **fixed list of keys**. The function's keys:
  calls, ok, unclear, not_found, which_one, off_topic, stress, distress, repair, drop, each
  failure class (section 15), each key slot's good and refused calls, each refusal by our own
  limits, each unsupported code, `exam_missing:<name from a fixed list of known exams>` or
  `exam_missing:other`, token sums, four speed buckets (under 1 s, 1 to 2.5 s, 2.5 to 6 s, over
  6 s). The phone's keys, all prefixed `phone:` — read on the phone alone, not understood on
  the phone (words left over and Gemini not used), off topic, personal details, stress,
  distress, each cannot-do kind, each missing exam from the same fixed list, held back by a
  limit, handed off. No browser access to the table. No text a student typed can become a key.
  These rows name no student and are kept (a few dozen small rows a day). The row `(day,
  calls)` is the site's counter for that day: `ct_ask_begin` raises it, and `ct_ask__finish`
  adds the other keys but never `calls`.
- `ct_ask_state` — one row: last good reply (time, model id), last failure (time, class).
- `ct_ask_testers (user_id → auth.users ON DELETE CASCADE)`.
- `ct_ask_status()` → `{ok, mode, on_for_me, left, stop}`. STABLE; it writes nothing. For the
  hub while the mode is "testers", and for the window when it opens. `left` is how many AI-read
  messages this student still has today, and 0 once the site's day is used up; `stop` then
  names the limit that was reached (`daily_limit` or `site_limit`), so the window shows the
  right line (section 18). Like `ct_ask_begin` and `ct_ask_note`, it can be run by signed-in
  users only: EXECUTE is revoked from `PUBLIC` and `anon` by name.
- `ct_ask_begin()` → VOLATILE; runs with the student's own token; written for the function, and
  harmless when a browser calls it directly. In this order: `custom_test__gate()` (it raises
  28000 for a caller who is not signed in or whose account is gone, and the function answers
  that with its own 401; for a creator, or with custom tests switched off, it refuses, and that
  becomes `off`); the mode and, in testers mode, the tester list; whether the student can still
  make a test today; then the student's counter (the `calls` of their `ct_ask_usage` row) and
  the site's counter, in that order, each raised only while it is under its limit (one
  statement each, so a limit of 0 lets nothing through and two calls at once cannot both pass)
  and both or neither. **A refused call writes nothing.** A call that passes also deletes usage
  rows older than 7 days. Day = `custom_test__day()` (India time) for both counters. Returns
  `{ok, day, left, stop}` (`left` and `stop` as in `ct_ask_status()`, after this message) or a
  refusal: `off`, `not_tester`, `daily_limit`, `site_limit`, `test_limit`.
- `ct_ask_note(p_keys)` → browser-callable, for the window when it closes or hands off: the
  counts of what the phone answered by itself. It checks the custom-test gate and the mode;
  takes at most 12 keys a call, each from the phone's fixed list (anything else is dropped; a
  key may repeat, and each adds one); and at most 10 calls per student per day (the `notes`
  column), so a script cannot turn it into a stream of writes.
- `ct_ask__finish(p_day, p_keys, p_model, p_ms, p_tokens_in, p_tokens_out)` → `service_role`
  only. It names no student. `p_day` is the day `ct_ask_begin` returned, never anything from
  the request; after a refusal by our own limits there is none, so the edge function passes
  null and `ct_ask__finish` uses `custom_test__day()` itself. It adds to the tallies (making a
  day's row for a key the first time that key is counted) and to the state row.
- `admin_ct_ask_settings_set(p_settings)` changes only the `ask` part of the row, in one
  statement; the two limits are accepted only inside fixed ranges (settled in the contract,
  phase 1). `admin_ct_ask_stats()` is VOLATILE, because it also deletes usage rows older than 7
  days, so old rows go even while the switch is off (`admin_custom_test_stats()`, its model, is
  STABLE and could not). `admin_ct_ask_tester_set(p_email, p_on)`. All three: the admin gate,
  anon revoked by name.
- Browser wrappers in `api.ts`: `ct_ask_status` and `ct_ask_note`. `ct_ask_begin` and
  `ct_ask__finish` are for the function.

Not built, by choice (section 24): a lower limit for new accounts, switching the window off for
one student, a count of messages Google blocked per student.

## 15. Edge function — `custom-test-ask`

- `index.ts` (front door), `ask.ts` (pure: request check, prompt, schema, reply reader),
  `call.ts` (the key walk and the HTTP call). It imports nothing outside its own folder. The
  three small readers it needs (`blockedReason`, `replyText`, `readJsonWithin`, about 40 lines in
  `topic-tagger/models.ts`) are copied in, because importing that file also loads the key chain
  and `gemini()` itself. The bundle-graph test asserts that no file outside the folder is loaded.
- JWT checked at the gateway (the default; `supabase/config.toml` is **not** edited — an edit
  there triggers the PDF importer's deploy workflow).
- **The doors, in this order.**
  1. A GET (the public key is enough) answers the version header only.
  2. A POST whose body is `{check: true}` is the admin's Check. Only the admin gate decides it
     (see **Check** below).
  3. Any other POST must carry a signed-in user's token. The function reads the token's own
     claims (no database work); without a signed-in user it answers its own 401
     (`signed_out`), with the version header.
- **A student's POST:** the body, capped at 24 KB, is checked (shape, sizes, the outline's line
  pattern, no personal details in the message) → `ct_ask_begin()` with the caller's token (a
  28000 from it — the account is gone — is answered with the same 401) → the key walk → the
  function's checks of 12.3 → the reply `{ok: true, parse, left, stop}` (the last two as
  `ct_ask_begin` returned them, so the phone knows when to stop calling and which limit line
  to show) →
  `ct_ask__finish` after the reply is sent (if the platform's `waitUntil` allows; phase 8
  checks).
- **The keys.** No new secret is needed: the function uses the four shared keys (8.3). It
  starts with a different one each time and leaves resting keys for last, so the load is
  spread.
- **A key of its own, optional** (`CT_ASK_API_KEY`, section 6). When that secret exists the
  function uses it in place of the shared keys: a 429, a 5xx or a slow reply on it ends the
  walk, so the window's messages stop drawing on the allowance PDF import and the tagger use.
  Only when the key cannot be used at all (400 "API key not valid", 403, or 404 for the model)
  does the walk go on to the shared keys; the tally records it and the admin card says "The
  window's own key is refused". Why not "that key and no other": a model can be missing on one
  key and present on another (8.3), and a new project can be refused until it is verified (403
  `FREE_TIER_VERIFICATION_REQUIRED`, 8.2). One dead key would then fail every message while
  four working keys sat unused.
- **The walk.** A key that refuses fast — 429, 400 "API key not valid", 403, 404 (the model is
  not on this key), a 5xx or a network error — is left, and the next one is tried while at
  least 2.5 s of the time budget remain. A slow key is not followed by another: no time is
  left.
- **Resting keys.** The function remembers which key refused and tries those last. After a 429:
  for as long as Google's reply says (between 1 and 15 minutes), 2 minutes when it gives no
  time, and until Google's next midnight (8.2) when the reply names a per-day quota. After a
  refused key (400, 403): 30 minutes. After a 404: 10 minutes. What a 429 carries is not in
  Google's pages (8.2), so a reply with none of it is simply "refused, 2 minutes". The memory
  lives in the running copy of the function only: a fresh copy pays one fast refusal for each
  resting key, inside the same time budget.
- **The request form.** The function asks for JSON the way Google's REST samples do
  (`generationConfig.responseFormat.text`). If Google answers that form with 400 "invalid
  argument", it tries the other documented form (`responseMimeType` with `responseJsonSchema`)
  once, and remembers which one worked. Check shows the form in use.
- **What the phone receives.** Every reply is JSON and carries the version header. A reading:
  status 200 and `{ok: true, parse, left, stop}`. Anything else: a status that is not 2xx and
  `{ok: false, code}`, with `left` and `stop` added when `ct_ask_begin` had already passed
  (`ai_busy`, `ai_failed`), because that message was counted. The phone reads the body off the
  error, as `examGroupSuggest.ts` does. The codes and their statuses are fixed: `signed_out`,
  401 (no signed-in user, or the account is gone); `bad_request`, 400; `off` (also sent for
  `not_tester` and for a creator) and `test_limit`, 403; `daily_limit` and `site_limit`, 429;
  `ai_busy` (every key tried answered 429 or 5xx: Google is busy, or the free allowance is
  used) and `ai_failed` (anything else: a refused key, the model missing, too slow, a bad or
  blocked reply), 502. No refusal of a signed-in student is ever a 401: the phone takes any
  401 as "signed out" without reading its body, because the gateway's own 401 has none
  (section 18). Any other reply without this shape is taken as `ai_failed`. Never Google's
  message, a key name or `e.message`.
- **What is counted,** by kind: `google_refused` (429), `google_error` (5xx or network),
  `key_refused` (400 or 403), `needs_verifying` (403 `FREE_TIER_VERIFICATION_REQUIRED`),
  `model_missing` (404), `too_slow`, `bad_reply`, `blocked`, `other`; each key slot's good and
  refused calls; each refusal by our own limits.
- **Check.** `{check: true}` → the function calls `admin_ct_ask_stats()` with the caller's
  token, and if the database refuses, so does the function (403, `off`). Then it sends **one tiny
  real request on each key that is present** — the real request form, a fixed three-line outline,
  a fixed message — and answers `{version, model, model_ignored, form, keys: [{slot, present,
  answered, status, model_version}]}`. `model_ignored` is true when `CT_ASK_MODEL` is set to
  something outside the Gemini 3 family (12.5). A "describe this model" call would prove nothing
  (8.2). Each press uses one request of each key's allowance; the admin card's button rests 30
  seconds after a press. (The time and model of the last good reply, shown beside it on the card,
  come from `admin_ct_ask_stats()`.)
- A parity test bundles the function's copy and the app's copy of the enums, the outline
  pattern, the personal-details patterns and the clamps and compares them.

## 16. Admin

A card under Settings → Custom tests, "Create custom test with AI":

- The switch: **Off / Testers only / On**. Off hides the button from everyone, from the next
  time their page reads its settings (section 22); Testers only shows it to the tester accounts
  alone. Tester e-mails: these are **student** accounts. An admin account is not a student, so
  the owner adds a student account of their own (section 6, step 5).
- Messages per student per day; messages per day for the site. "Counts again from midnight,
  India time."
- **Check** shows: the function's version, and whether it matches the site; the model's name
  and the request form in use; whether a `CT_ASK_MODEL` value was ignored; for each key,
  whether it is there, whether it answered, and which model version answered; the time and
  model of the last good reply.
- Today and the last seven days, as information only (no figure here switches anything off or
  starts any work): messages read on the phone alone and messages Gemini read; students;
  understood / not understood / off topic; asked for an exam the library lacks (by known
  exam); asked for a topic the library lacks; asked for something the builder cannot do (by
  kind); failures by kind (Google refused: no free allowance left, or busy; a Google error; a
  key refused; a key that needs verifying; the model missing; too slow; a bad reply; blocked
  by Google; any other error); messages stopped by our own limits, and whether the site's
  limit was reached; the five heaviest users today; how fast the replies were; tests begun
  from the window, with and without Gemini. Under the phone's counts: "Counted on students'
  phones and sent when the window closes, so close, not exact."
- Three notes that appear only when they apply. Beside "Google refused", when it is not zero:
  "If this happens on most days, a key of its own for this window may help (plan, section 6)."
  Beside "a key that needs verifying": "Google wants this key's project verified in AI
  Studio." When the window's own key cannot be used: "The window's own key is refused. The
  shared keys are in use."
- If the SQL is missing: "Create custom test with AI needs `<date>_custom_tests_ask.sql`", like
  the existing card.

## 17. Limits, abuse, privacy

### 17.1 Abuse

- Signed-in students only: the gateway's JWT check, the function's own look at the token, then
  `ct_ask_begin()` with the caller's own token. The public key alone gets nothing; a creator is
  refused; a signed-out caller or a deleted account gets the 401.
- Per-student and site limits, counted before the call and never given back. One request per
  message.
- Sizes: body 24 KB, message 300 characters, outline 600 lines / 16 KB with a fixed line pattern.
- Only numbers, fixed words and checked line numbers come back; picks are sorted; years are
  clamped; no tools, no web, no memory. A successful prompt injection can at worst produce an odd
  test that the student sees on "Your test" before starting.
- The outline comes from the phone. A tampered outline changes only the tamperer's own result,
  and `custom_test_create` checks everything again at Start.
- Known and accepted: a browser can call `ct_ask_begin()` directly. It can use up its own 20
  messages and nothing more, because a refused call writes nothing. `ct_ask_note()` is bounded
  the same way (10 calls a day, fixed keys): the worst a script can do with it is add 120 a day
  to the phone's counts on the admin card. A message the function itself refuses for a limit
  is still counted on the admin card: `ct_ask__finish` adds one to that day's counter for that
  kind of refusal. That is one row per kind per day, made by the first such refusal and only
  updated after it, and it names no student.
- Known and accepted: 25 accounts that each use all 20 messages — keen students or throwaway
  accounts — use up the site's 500 for the day. Everyone then gets the reader on the phone
  until midnight, India time. The admin card shows the heaviest users and whether the limit
  was reached; the admin can raise it.
- Not known: what Google does to a key, or to an account, whose requests it blocks. No Google
  page read says. Safety filters are off by default on these models (8.2), so a blocked reply
  should be rare. Blocked replies are counted on the admin card; what to do about them is the
  owner's call.
- What a bad day can cost: no money. It can use up the free allowance of the keys the window
  shares with PDF import and the tagger. Our site limit (500 a day) is the brake, and the admin
  can lower it; a key of its own (section 6) takes the window's messages off the shared keys.

### 17.2 Privacy

- Sent to Google: the tidied sentence, the exam names and the topic outline. No account
  details. A message in which the app finds an e-mail address, a phone-like number or a date of
  birth is not sent at all (section 10, rule 10). A name typed inside the sentence does go, and
  so would a phone number typed two digits at a time; the line under the box asks students not
  to type them.
- On free keys Google may use what is sent to improve its products, and its reviewers may read
  it after it is disconnected from the account, the key and the project (8.2). The line under
  the box and the privacy page say so in plain words.
- Kept by MockSetu: counts. For each student, how many messages a day, for about a week; and
  counters that name no student. Never the sentence, not in the database and not in the
  function's logs.
- Clarity: the thread and the box are masked; a test asserts the attribute.
- The line under the box (9.2) is always shown, and is true for this student at this moment.
  *(Since 2026-12-17 it is the link to the privacy page, 9.2.)*

### 17.3 The privacy page (the owner approves the words)

*(Approved by the owner on 2026-12-17; the page carries these words since that day.)*

New effective date; the paragraph is the notice. Draft:

> **Create custom test with AI.** When you type a request in "Create custom test with AI", the
> app first reads it on your device. If it cannot, what you typed, the exam's name and its list
> of topics are sent to Google's Gemini AI service to fill in your test. Your account details
> (name, e-mail, id) are not attached. A message in which the app finds an e-mail address or a
> phone number is not sent at all. Google may use what is sent to improve its products, and
> people at Google may read it after Google has removed the link to our account. So please do
> not type personal details there. MockSetu does not keep what you type; we keep how many
> messages you sent each day, for about a week.

The Service Providers sentence changes too. Today it says that vendors "process data solely on
our behalf under data processing agreements" and "are contractually prohibited from using your
data for their own purposes". That is not true of Google on free keys. So the sentence gains
Google (Gemini) by name — for this window, and for reading the question papers that creators
import, which the page does not mention today — and one exception after those two promises:
"except Google's Gemini service, which may use what is sent to it (see Create custom test with
AI)". The owner approves the paragraph and this sentence together, in step 6 (section 6).

## 18. When things fail

| What | The student sees | The admin sees |
|------|------------------|----------------|
| Gemini slow (over 3 s) | "Still reading. This can take a few seconds." | how fast the replies were |
| Google refuses or errors on every key tried (`ai_busy`) | "Google's AI is busy right now. Here is what MockSetu understood. Check it before you start." with what the phone understood and answers to tap | failures by kind; "last good reply: …" going stale |
| Anything else goes wrong with the AI reading: a refused key, the model missing, too slow, a bad or blocked reply (`ai_failed`); a request the function rejects (`bad_request`); the function not deployed; the phone stops waiting | "The AI could not read this. Here is what MockSetu understood. Check it before you start." | failures by kind (a request that never reached the function is not counted) |
| The student's daily limit (`daily_limit` as a refusal, or `stop` naming it in the function's last reply or in `ct_ask_status()`) | Once, on the first message that would have gone to Gemini: "You have sent 20 messages to the AI today, the most for one day. You get 20 more tomorrow. Here is what MockSetu understood. Check it before you start." (20 is the admin's number.) After that, messages are read on the phone with no further notice, and the line under the box says nothing is sent to Google (9.2) | messages stopped by our own limits |
| Site limit (`site_limit`, learnt in the same three ways) | Once: "The AI cannot read more messages today. Here is what MockSetu understood. Check it before you start." Then as in the row above | messages stopped by our own limits; that the site's limit was reached; the heaviest users |
| Signed out while the window is open (a 401, from the function or the gateway) | "Log in again to use the AI. Here is what MockSetu understood. Check it before you start." with a link to log in. The link works like a guest's tap (9.1): it leaves the `ct-ask-open` note and returns to the plain hub, which then opens a new, empty window | — |
| The switch is Off, or the SQL is not pasted | No button. Right after a switch to Off, a page that is already open keeps its button until it next reads its settings (section 22); a window opened from it reads on the phone only | the card says which |
| Switched off while a window is open (`off`) | The next message is read on the phone; the line under the box changes (9.2) | — |
| `ct_ask_status()` fails when the window opens | The window works with the reader on the phone alone; the line under the box says nothing is sent to Google | — |
| Daily test limit reached | On the hub: its amber line, the button drawn off. In an open window (`test_limit` mid-chat): the same line, and nothing to send | messages stopped by our own limits |
| A filter leaves nothing | One line, the filter dropped | — |
| No spec at the hand-off | Where the builder itself lands without `ask=1` — the exam step, Topics or "Your test" (section 13, step 4) — with the page notice "Your typed request did not come through. Build your test here." | — |
| `ct_ask_note()` fails | Nothing | the phone's counts are a little low |

In every row that ends "Here is what MockSetu understood. Check it before you start.": when the
phone understood nothing, those two sentences are replaced by "Type like this: Percentage, 15
questions, 20 min. Or tap Build a test." (the example made from the student's own exam, as in
9.2).

---

# Part 3 — Build

## 19. Files

Names keep this work's files apart from the builder's own (`src/components/customTests/**`,
`src/__tests__/custom-tests-*`). Another session redesigned the builder and pushed it on
2026-12-10 (`d71ff76`), so its files are free to edit. Several sessions work in this checkout:
each file is read again just before it is edited.

**Planning papers, already on disk (not build output):** this plan, and
`docs/custom-tests-ask-golden-draft.json` — the planning reviewers' 70 starter requests. Its
expected readings use an older shape (`full_mock`, `minutes`, `no_timer`); phase 1 converts them
to the form of 12.2 when it builds the fixture.

**New: 32 files**

- One document: `docs/custom-tests-ask.md` (the contract, the copy deck, the runbook — phase 1).
- Twelve in `src/lib/customTests/ask/`: `types.ts`; `tidy.ts` (section 10, rules 1–2);
  `words.ts` (units, fillers, short forms, known exams, fixed-word lists, the personal-details
  patterns); `read.ts` (the reader); `outline.ts`; `spec.ts` (apply a change, clamp, undo);
  `talk.ts` (what to ask next, the answers); `copy.ts` (every line on the screen);
  `handoff.ts` (the spec); `service.ts` (the call to the function, with an AbortSignal, and
  "stop calling for today" after a limit); `settings.ts` (reads the `ask` part the gate
  carries: the mode, the limits, who sees the button); `admin.ts` (the admin card's calls).
- Seven in `src/components/ctAsk/`: the window's frame (it ships with the hub), its opening
  block, the thread, the answers to tap, the box with the line under it, the summary card, the
  hub button.
- `src/components/admin/CustomTestsAskSettings.tsx`.
- `supabase/migrations/<date>_custom_tests_ask.sql`.
- `supabase/functions/custom-test-ask/index.ts`, `ask.ts`, `call.ts`.
- Seven for testing: `ct-ask-logic`, `ct-ask-screen`, `ct-ask-journey`, `ct-ask-sql` and
  `ct-ask-function` (each a `.test.mjs` file in `src/__tests__/`);
  `src/__tests__/fixtures/ct-ask-golden.json`; `scripts/eval-ct-ask.mjs`.

**Existing files that get an edit: 21**

- `src/lib/customTests/routes.ts` (the hub link with `?ask=1`; the `ask` flag on the builder
  link). `src/App.tsx` is not touched: the window lives on the hub's own route.
- `src/lib/customTests/gate.ts` and `types.ts`: `gateFromSetting` carries the row's `ask` part
  onto the gate, and `CtGate` gains an optional `ask`. The gate's query does not change, and
  `ask` is added only when the row has one, so the gate's existing tests pass unedited. The
  day's remembered "on" is rebuilt without `ask`, and `lastKnownGate()` hands its gate back
  with `ask` taken off, so while no read has succeeded there is no button. A later re-read that
  fails keeps the last good answer, `ask` included, as the hook does for every setting.
- `src/pages/CustomTests.tsx` (opens and closes the window, `?ask=1` on arrival, the guest's
  one-time note, the drawn-off state, the window's exam tap through `onCategory`) ·
  `src/components/customTests/hub/HubStartBlock.tsx` (the second button and its line) ·
  `src/__tests__/custom-tests-hub.test.mjs` (the start block's new order, in the same edit).
- `src/lib/customTests/quick.ts` (+`askDraft()`) · `src/pages/CustomTestBuilder.tsx` (+the boot
  branch and its page notice; honestly 50–70 lines) ·
  `src/components/customTests/builder/BuilderProvider.tsx` (the lines given to `replaceDraft`
  are tied to the replace, and `undo` reads the current last change from a ref, so Undo on the
  "replaced" toast removes them).
- `src/lib/customTests/api.ts` (wrappers for the browser-callable `ct_ask_status` and
  `ct_ask_note`: the contract test's "one door" rule) · `src/pages/AdminDashboard.tsx` (+mount).
- `src/__tests__/helpers/customTestsWorld.mjs` (follow-up list; a fake for `functions.invoke`),
  `custom-tests-sql-had.test.mjs` (its list assertion), `custom-tests-contract.test.mjs` (the new
  file added to that test's **own** follow-up list, which is separate from the helper's, and an
  exemption for the function-only `ct_ask_begin` and `ct_ask__finish`, in both the SQL and the
  doc comparison). `ct-ask-sql` also applies the file to its own world, so it runs before these
  lists are touched.
- `ct-preview.local/shots.json`, `bridge.mjs`, `supabaseStandIn.ts` (the window's pictures; a
  functions route).
- `docs/custom-tests-contract.md` (+a section; function-only signatures written without the
  `name(` form), `docs/custom-tests-ux.md` (the hub's second button and the window),
  `docs/open-issues.md` (the pending-paste row), `src/pages/PrivacyPolicy.tsx`.

**Not touched:** the custom-tests SQL files already written, any exam, mock or live code,
`ai-pdf-import/gemini.ts`, `topic-tagger/`, `supabase/config.toml`, `src/App.tsx`. No GitHub
workflow watches the new function folder: it is deployed by hand (section 6, step 3).

## 20. Tests and targets

- `ct-ask-logic` — tidy, the reader, apply-a-change, what-to-ask-next (with each default of
  section 11, rule 1, and a typed number or time never replaced), the outline, `askDraft`
  against real trees from the PGlite world; each rule with a mutation that must fail; the parity
  of the ported `syllabus_norm_key`; the gate carries `ask` only when the row has one, and
  `lastKnownGate()` never does; the personal-details forms — "98765 43210", "98765.43210",
  "+91 (98765) 43210", an e-mail address, "12/05/2008" are caught, and "2023-24", "2022 2023",
  "2021 2022 2023", "10 10 10 10" are not; the distress slice with no exam settled.
- `ct-ask-screen`, `ct-ask-journey` — jsdom with a scripted function: the six examples in section
  2; "Which one?"; "Which exam?" staying open when the student types instead; the lines for a
  reply's two "other" values (an exam outside the fixed list, something else the builder cannot
  do; section 11, rules 7 and 8); every row of section 18; the button's states (hidden, shown, a
  guest's tap, drawn off, testers only, still shown on a page left open after Off); the
  banned-word scan (no line says "I"); the Clarity mask; the line under the box in each of its
  states; keyboard and screen-reader basics; the distress slice with Gemini off. History: Back
  with the window open; Back after the hand-off; a guest's log-in round trip and Back after it; a
  note older than 15 minutes; arriving at `?ask=1` by a link, allowed and not allowed; a reload
  with the window open; a second tap while the window is open. The hand-off: Undo on the
  "replaced" toast removes the hand-off's lines; a failed tree fetch and then Try again still
  fills "Your test"; no spec lands where the builder itself would (section 13, step 4: several
  exams and no saved draft, one exam and no saved draft, a saved draft with nothing to draw,
  and one with questions), with the notice.
- `ct-ask-sql` — the real SQL in PGlite: limits (including 0), the day turning, anon, a creator,
  an account that was deleted (the 28000), an account with usage rows being deleted, the three
  modes, testers, a refused `ct_ask_begin` writes nothing, the site's counter is the tally's
  `calls` row and `ct_ask__finish` never raises it, `ct_ask__finish` given no day, the bounds
  of `ct_ask_note`, `admin_ct_ask_stats()` runs and deletes old rows, the `ask` part surviving
  a save of the existing admin card, paste twice, paste order.
- `ct-ask-function` — the real function behind a stubbed Deno, fetch and supabase-js: every door
  (GET, `{check: true}` as the admin and as a student, a POST with the public key alone); every
  reply from Google (good, blocked, cut off, not JSON, slow, 400 "API key not valid", 403, 403
  that asks for verification, 404, 429 with a retry time, a bare 429, 5xx); both shapes of the
  reply to the phone, with `left` and `stop` on a failure that was counted; the key walk (a
  refused key is skipped, the starting key rotates, a resting key is tried last, a slow key ends
  the walk; the window's own key is used in place of the shared keys, and the shared keys are
  used when it is refused outright); `ai_busy` against `ai_failed`; the second request form after
  a 400; a message with personal details refused; `CT_ASK_MODEL` outside the Gemini 3 family
  ignored; nothing typed in any log line; fixed codes only; the bundle graph; the parity test;
  the version header; the strict TypeScript check with the Deno shim.
- Pictures at 360 / 768 / 1280 from `ct-preview.local`, plus 360 × 640 with a short visible
  height: the hub with the new button beside a filled and beside an outlined "Build a test",
  and the window in each state. (The real keyboard is checked on a phone, in phase 8.)
- Before calling anything done: `npx tsc -b`, eslint, `npm run build`, and every existing
  custom-tests suite. (`regression.test.mjs` and `revokes-name-the-roles.test.mjs` were red before
  this work.)

**The golden set.** At least 240 real-sounding messages with the expected reading, **at least 15
in each of 15 slices** (complete, partial, number words, per-subject, corrections, bare replies,
filters, not in the library, cannot do, exam unclear, a phrase that fits two topics, off topic
and personal, injection, distress, Devanagari). The reviewers' 70 are the start. **A third is
written by writers who never see the instructions given to Gemini**, and a third is held out:
never used to tune those instructions and never copied into their examples. The owner can add
requests of their own at any time; nothing waits for them.

**The reader on the phone — a bar the build must meet.** Zero wrong fills: it reads a part
right, or leaves it empty and the window asks. How much of the set it reads fully on its own is
reported, not required.

**Gemini's reading — targets.** Measured and tuned towards in phase 6, which runs only if the
owner left the key file (section 6); the results are then reported to the owner before step 6.
Without the file, accuracy is not measured beforehand, and speed and failures come from the
admin card after step 5. The targets decide nothing by themselves: switching on is the owner's
call.

- The whole message right (every part): 85%. Numbers and times: 97%.
- Topics, scored on the **questions the picks stand for**, not on line numbers: 0.9.
- An exam the library lacks caught: 95%. Off topic: 95%. A phrase that fits two topics asked
  about, not guessed: 90%. The listed distress phrases: 100% (the phone catches them before any
  call).
- The same answer on 95% of messages across three runs (the model has no temperature control).
- Speed: half of the replies under 2.5 s and nine in ten under 6 s.

**How they are measured.**

- **Accuracy and same-answer:** `scripts/eval-ct-ask.mjs` on this computer sends the golden set
  to Gemini with the function's own instructions and schema, using a key from
  `supabase/.temp/gemini-keys.local` (the owner's optional step in section 6; the file is not
  on disk today, and the key never leaves it). About 720 calls. It is paced to a few calls a
  minute, stops by itself at the first refusal, and is not run while a paper is being imported.
  Without that file this measurement is skipped, and the first numbers are the owner's try-out.
- **Speed and failures in real use:** the admin card, after the owner's try-out in "Testers
  only" (section 6, step 5). Its speed counts are the function's time for the Gemini call; the
  phone's connection adds to that.
- Measured again on any change to the instructions, the model, the model version that really
  answers (Check shows it), the short-form list or the reader.

## 21. Phases

| Phase | What | Needs |
|-------|------|-------|
| 0 | The owner's word to start | the owner |
| 1 | The contract and the copy deck (`docs/custom-tests-ask.md`, `ask/types.ts`); the golden set, with the 70 starter requests converted to the form of 12.2; the short-form lists | phase 0 |
| 2 | The reader and the rules with `ct-ask-logic`; `askDraft` in `quick.ts` | phase 1 |
| 3 | The window and the hub button, with the `ask` part in `gate.ts` and `types.ts` and the two wrappers in `api.ts`, written against the phase-1 contract; the boot branch and the two `BuilderProvider.tsx` edits; `docs/custom-tests-ux.md` | phase 2 |
| 4 | The SQL with `ct-ask-sql` (own world); the function with `ct-ask-function`; the admin card; the harness edits (the contract test's follow-up list and exemption, `customTestsWorld.mjs`, `custom-tests-sql-had`, the functions route in `ct-preview.local`); the new section of `docs/custom-tests-contract.md`; the pending-paste row in `docs/open-issues.md` | phase 1 |
| 5 | Phases 3 and 4 brought together: every existing custom-tests suite green again, the preview pictures taken; then hostile review (the conversation walked with the held-out requests; integration; abuse; privacy), fixes, the reader's bar | phases 3 and 4 |
| 6 | Optional, only if the owner left the local key file: measurement on Gemini from this computer (accuracy, same-answer, which request form the model accepts, a first measure of speed); the instructions tuned on the open two thirds only | phase 5 |
| 7 | The owner's steps 1–4 (section 6); steps 1 and 3 checked from outside, step 2 by the owner's own check (section 22) | phase 5 |
| 8 | Testers only: the owner's try-out (step 5); speed and failures read off the admin card; whether `waitUntil` works; the keyboard on a real phone; anything found is fixed | phase 7 |
| 9 | The privacy page, then On (step 6) | the owner |

After phase 1, phases 2–3 and phase 4 are written side by side, but neither is finished alone.
The existing `custom-tests-contract` suite turns green again only when both are in: it wants
the wrappers in `api.ts` (phase 3), the SQL file on its follow-up list and the contract
document's new section (phase 4) to agree. The window's preview pictures need phase 4's
functions route. Phase 5 starts by bringing the two together. Size: 32 new files, 21 existing
files edited, roughly 7–8 thousand lines with tests; phases 2–5 are agent work of the same
order as one wave of the custom-tests build. Agents stop while this computer sleeps.

## 22. Checks from outside (the runbook, in short)

- SQL pasted: `GET /rest/v1/app_settings?key=eq.custom_tests&select=value` with the public key
  returns the row, and its value has an `ask` part. `POST /rest/v1/rpc/ct_ask_status` with the
  public key alone is refused with 42501, permission denied (the function exists and anon may
  not run it, section 14); `PGRST202` means not pasted.
- Hardening re-pasted: only the owner can see this, in the SQL editor. The paste ends without
  an error ("Success. No rows returned", or the notice "Security hardening live: …"), and the
  check query of `docs/security-hardening.md`, step 2, then shows 11 rows, all PASS. Those rows
  were all PASS before step 1 too, and the new file revokes its own functions by name, so the
  rows alone do not show that the paste was done: the paste's own success line does.
- Function deployed: `GET /functions/v1/custom-test-ask` with the public key answers **with**
  `x-custom-test-ask-version`, and a `POST` with `{}` answers the function's own 401 with the
  same header. A 404, or a 401 without the header, means not deployed or the wrong project
  (`supabase/config.toml` names a different project than `.env`; always pass `--remote`).
- Keys there and answering: the admin card's Check, which sends one tiny real request on each
  key (section 15).
- To stop it: the switch → Off. AI reading stops on the next message, because the function reads
  the setting every time. The button goes when a page next reads its settings: when the
  custom-tests page is opened again five or more minutes after its last read, or at once on a
  reload. A page left open keeps the button (8.5), and a window opened from it reads on the
  phone only. There is no spending to stop.
- Taking the install out again, only on the owner's word: a short drop script in
  `docs/custom-tests-ask.md` (the function, the four tables, the functions, the `ask` part of
  the settings row).

## 23. Risks

| Risk | What limits it |
|------|----------------|
| A narrow topic holds few questions today | Honest counts; the named "Add all of …" answer; examples made from what exists; it eases by itself as papers are added |
| Free keys promise no capacity | The reader on the phone answers every message anyway; a refused key is skipped inside the time budget; refusals are counted on the admin card; a key of its own is the owner's option (section 6) |
| The window uses up allowance that PDF import or the tagger needed | Our site limit (500 a day) keeps the window's share small; the owner has been told (3.1); the window's own admin card cannot see it; a key of its own ends it |
| Google may use and read what students type | No identity is sent; a message with an e-mail address, a phone-like number or a date of birth is not sent; the line under the box, always; the privacy page; MockSetu stores nothing typed |
| Several free projects used in turn | Google's terms forbid getting round its limits and do not say whether this counts (8.2); the site already does it for PDF import; the owner has been told (3.1) |
| The model is retired or re-pointed | One model id in one place (`CT_ASK_MODEL` changes it, within the Gemini 3 family); the version that answered is recorded and shown by Check; the golden set measured again |
| Gemini slow or down | The reader on the phone and answers to tap; never a dead end; "Still reading…"; failures counted and shown |
| The window's own key does not work | The walk goes on to the shared keys, and the admin card says so |
| Students expect a tutor, more so with "AI" on the button | The opening lines; one fixed line for doubts, with "Practice mode"; no persona; no line says "I" |
| Hinglish numbers read wrongly | Numbers are read by code, beside a unit only; a model number must appear in the message |
| A wrong topic that looks right | `{line, name}` checked against the outline; "Which one?" when a phrase fits two topics; scored on questions; shown on "Your test" before Start |
| 25 accounts use up the site's day | Limits counted before the call and never given back; everyone still gets the phone's reading; the heaviest users and the limit being reached show on the admin card; the admin can raise it |
| Text that Google blocks is sent through the shared keys | Not known what Google does about it (17.1); safety filters are off by default, so it should be rare; blocked replies are counted; a key of its own is the owner's option |
| Back or Close misbehaving with the window open | The window is opened only by a push from the hub itself; a guest's log-in returns to the plain hub; the journey tests walk Back after a log-in round trip and after the hand-off |
| Silent breakage | Failures by kind and "last good reply" on the admin card; a check for every hand step (section 22) |
| Other sessions editing the same files | Own file names; read a file again before editing it; a message to any session that has it open |

## 24. Later, not now

Doubt solving and explanations · "my weak topics" · voice · Hindi replies · several exams in one
test · remembering a student's usual size · suggesting a test from past results · keeping the
sentences the reader could not read, to improve it (today nothing typed is stored) · a lower
limit for new accounts · switching the window off for one student · a count of messages Google
blocked per student · the age question, only if the owner asks for it (section 3).

---

# Appendices

## A. Queries for the owner (Supabase SQL editor; read-only)

Neither is needed before the build starts. Run them whenever you want the numbers.

**A1 — How do students start custom tests, and do they finish them?**

```sql
SELECT CASE
         WHEN t.shared_from IS NOT NULL
           OR t.shared_by IS NOT NULL              THEN 'copied from a shared link'
         WHEN t.from_attempt IS NOT NULL           THEN 'practise my mistakes'
         WHEN t.recipe->>'quick' = 'quick10'       THEN 'Quick 10'
         WHEN t.recipe->>'quick' LIKE 'subject:%'  THEN 'one-tap subject'
         WHEN t.recipe->>'quick' IS NOT NULL       THEN t.recipe->>'quick'
         WHEN t.recipe->>'from_test' IS NOT NULL   THEN 'new questions from an earlier test'
         ELSE 'built by hand (topics picked)'
       END                                         AS started_from,
       count(*)                                    AS tests,
       count(DISTINCT t.user_id)                   AS students,
       count(*) FILTER (WHERE a.sittings > 0)      AS tests_opened,
       count(*) FILTER (WHERE a.by_student > 0)    AS finished_by_the_student,
       count(*) FILTER (WHERE a.by_student = 0
                          AND a.by_clock > 0)      AS closed_only_by_the_clock
FROM public.custom_tests t
LEFT JOIN LATERAL (
  SELECT count(*)                                        AS sittings,
         count(*) FILTER (WHERE x.filed_by = 'student')  AS by_student,
         count(*) FILTER (WHERE x.filed_by = 'clock')    AS by_clock
  FROM public.custom_test_attempts x
  WHERE x.test_id = t.id
) a ON true
WHERE t.created_at >= DATE '2026-12-01'            -- count tests made from this day on
GROUP BY 1
ORDER BY 2 DESC;
```

One row for each way of starting: how many tests, by how many students, how many were opened,
how many the student finished, and how many only the clock closed. It counts the tests that
still exist: a test a student deleted is gone from the table. To count from a later day (the day
the window is switched on, for section 7), change the date in the `WHERE` line. Once the window
is on, the same query shows `ask` (read on the phone alone) and `ask-ai` (Gemini helped).

**A2 — How thin is the library?** How many subjects, chapters and topics hold ten or more
questions.

```sql
WITH b AS (
  SELECT category, subject_id, chapter_id, node_id
  FROM public.custom_test__bank(NULL, NULL, NULL)
),
per AS (
  SELECT category, 'subject' AS level, subject_id AS id, count(*) AS n
    FROM b WHERE subject_id IS NOT NULL GROUP BY category, subject_id
  UNION ALL
  SELECT category, 'chapter', chapter_id, count(*)
    FROM b WHERE chapter_id IS NOT NULL GROUP BY category, chapter_id
  UNION ALL
  SELECT category, 'topic', node_id, count(*)
    FROM b WHERE node_id IS NOT NULL GROUP BY category, node_id
)
SELECT category                                   AS exam,
       level,
       count(*)                                   AS how_many,
       count(*) FILTER (WHERE n >= 10)            AS with_10_or_more_questions,
       count(*) FILTER (WHERE n >= 20)            AS with_20_or_more_questions,
       min(n)                                     AS fewest,
       max(n)                                     AS most,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY n) AS typical
FROM per
GROUP BY category, level
ORDER BY category, array_position(ARRAY['subject', 'chapter', 'topic'], level);
```

## B. The starter golden set

`docs/custom-tests-ask-golden-draft.json`: 70 messages (47 SSC MTS, 23 JEE Main; 35 Roman
Hinglish, 28 English, 7 Devanagari) with the expected reading, and what the **first draft** of
this plan did with each (19 fine, 31 awkward, 18 wrong, 2 dead ends). The 20 that were wrong or
dead ends are the reason for the exam rule (11), per-subject numbers (10.7), corrections (10.8),
bare replies (10.3), the number-beside-a-unit rule (10.2), the filter check (11, rule 4) and the
distress rule (11, rule 12).

## C. How this plan got here

**The review rounds on the first design (before the rulings).** The first draft was attacked by
six hostile reviewers and two fact-checkers and rewritten; five more checks then found 164
slips, all fixed. What those rounds left in this plan:

- **The reply.** An exam field; replace / add / remove; `{line, name}` picks that code can check;
  no counts in the outline; a model number must appear in the message; per-subject numbers;
  answer type; wide bounds with clamps said out loud.
- **The conversation.** One size question, not two; the exam asked when unknown, never assumed
  silently; bare replies and unitless corrections; filters checked before the summary; a zero
  test never handed off; honest lines for clamps and for thin topics; the three early endings
  in a fixed order, with distress looked for first; a kind line for distress.
- **Reading.** A number after its word ("questions 20") is a count and "question 4" is not;
  "paper" and "mock" as a filter or as a full paper; everyday words ("sawal banao", "wale", "kar
  do") as fillers; sizes a thin topic cannot fill are never offered; a typed "no timer" and
  "time 15".
- **Privacy.** Nothing typed in function logs; no typed text as a counter key; the Clarity mask;
  the line under the box always shown; the privacy-page paragraph and date.
- **Operations.** Failures counted by kind and never silent; a testers-only stage; a Check
  button; a check for each hand step; India time for both limits; old rows really deleted;
  `config.toml` left alone; nothing given back after a failed call.
- **Integration.** A spec handed off, not a draft, through a new boot branch; Back goes to the
  hub; own file names; `api.ts` wrappers and the contract-test exemption; a parity test for the
  two copies of the rules; the function imports nothing outside its folder.
- **Sources and queries.** Quotes cut to the words the pages use; what was read only in part is
  said; computed dates are marked so; both appendix queries run on the local test database.

**The owner's rulings (2026-12-10) and what they replaced.**

| Before | Now |
|--------|-----|
| Two releases: the reader on the phone first, AI reading later | One build |
| A measured choice among AI companies | Gemini |
| A paid key with a prepaid balance | The free version only: the free keys already saved in Supabase |
| A one-time "Are you 18 or older?" question | None. This one is the planner's reading of the owner's answer, not a ruling (section 3) |
| A box named "Describe your test" on a page of its own, with no AI label | A button, "Create custom test with AI", that opens a chat window on the custom-tests page |
| Numbers that would decide whether the feature is kept | None. The feature stays; usage counts are information |
| Two queries and about 80 example requests owed by the owner before the build | Nothing owed before the build |

What the rulings asked for directly: the button and its words; the opening lines ("This is not a
chat bot", the AI does not write questions); the format line and the examples; a clarifying
question (ruling 8). What the planner added to fit them, none of it ruled: when that question
is asked — only when the exam, the topics or the size is missing, or a phrase can be read two
ways (section 3, row 8) — and "Which one?" as its form when a phrase fits two topics; the key
walk over the shared free keys, the optional key of its own and the refusal counts; the privacy
paragraph for free keys; a hub button that shows only while the switch allows it; the
testers-only stage; the two daily limits.

**The wording trial (2026-12-10).** Three drafts of the window's opening, read by two simulated
first-time students and ranked by two AI judges (section 8.6). The draft that put the format
first and the warnings second won with both judges. One line changed after the trial, for truth:
the library holds mock papers too, so "real exam papers" became "papers already on MockSetu".

**The check of this rewrite.** Six checkers read the rewritten plan on 2026-12-10,
each for one thing: the owner's rulings, whether the plan agrees with itself, a walk through 24
student messages, the claims about existing code, the Google and legal facts, and a hostile look
at the design. They reported 106 findings, many of them one defect seen from two sides. All were
dealt with. The ones that changed the design:

- The "no age question" reading had been written up as a ruling, and the paid key and the age
  question had crept back in places. Both are out, and the reading is marked as a reading.
- "Real exam papers" was untrue: the library holds mock papers too.
- "Which exam?" could be asked twice, and a typed phone number could be shown back.
- The admin card missed everything the phone answers alone (`ct_ask_note` now sends those
  counts), and Check proved nothing (it now sends a real request on each key).
- Back could open the window again after a log-in round trip.
- A browser could make `ct_ask_begin` write without limit (a refused call now writes nothing).
- A settings row of its own would have broken the gate's existing tests (the `ask` part now
  lives inside the existing row).
- The window's own key was a single point of failure (the walk now goes on to the shared keys).

Four checkers then read the fixed plan again. Of their 109 verdicts on the first round's
findings (a few findings were judged by two checkers), 104 said "gone" and 5 "partly". They also
found 30 new slips, none serious (8 medium, 22 small), all fixed: the hand-off's Undo and Try
again, which limit line to show, a distress message typed before an exam is chosen, the privacy
page's sentence about vendors, how the build phases depend on each other, and when the button
goes after Off.

Two checkers then gave the plan a last pass: one confirmed the second round's fixes, the other
read it as the engineer who will build it and as the owner doing the six hand steps. They found
15 more points, none serious (5 medium, 10 small), all fixed: the shape of the function's reply
when it fails, which checks run in the function and which on the phone, where the site's daily
counter lives, a check for step 2 that could not tell done from not done, two reply values with
no line on the screen, and a few places where a fix had reached one section but not another.
Those 15 fixes were then read once more, against the rest of the plan and against the code, by
two more checkers. They found ten slips in the new wording (none serious: 4 medium, 6 small),
also fixed: where a hand-off with no request lands when the library has one exam, a fixed
status for each of the function's refusals, and a sentence that said a counted refusal never
makes a new row.

Every round was smaller than the one before (106, 30, 15, 10), and from the second round on
none found a serious defect. Phase 1 of the build (the contract and the copy deck) settles the
remaining details in writing before any screen or SQL is made.
