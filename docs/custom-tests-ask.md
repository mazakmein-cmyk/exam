# Create custom test with AI: the build contract

Everything the reader, the window, the SQL, the edge function and the tests must agree on. The
design and its reasons are in `docs/custom-tests-ask-plan.md` (cited as "plan N"); this file pins
the shapes. **Every key, code, number and constant here is also in
`src/lib/customTests/ask/types.ts`. Where the two disagree, `types.ts` wins.** The edge function
and the SQL carry their own copies; the parity tests (`ct-ask-function`, `ct-ask-sql`) hold them
equal.

Three on-screen lines are the owner's rulings and never change: the name **"Create custom test
with AI"**, the sentence **"This is not a chat bot."**, and a sentence saying that the AI does not
write questions ("The AI does not write questions. It finds them in the papers already on
MockSetu."). No on-screen line says "I". No line calls the library's papers "real exam" papers (some are
mock papers, plan 8.1).

Function signatures follow `docs/custom-tests-contract.md`: a function the browser calls is
written `name(args)`; a function only the edge function calls (`ct_ask_begin`, `ct_ask__finish`)
is written without that form, so the contract test does not ask `api.ts` for a wrapper.

---

## 1. Names and files

| What | Name |
|------|------|
| Code name | `ask` (never `ai` in code names) |
| Library folder | `src/lib/customTests/ask/` |
| Components | `src/components/ctAsk/` |
| SQL file | `supabase/migrations/20261210000000_custom_tests_ask.sql` |
| SQL names | `ct_ask_*`, `ct_ask__*` (internal), `admin_ct_ask_*`. Never `custom_test*` (plan 8.5) |
| Edge function | `supabase/functions/custom-test-ask/` (`index.ts`, `ask.ts`, `call.ts`) |
| Version header | `x-custom-test-ask-version`, value `ASK_FUNCTION_VERSION` (`2026-12-10.ask-1`) |
| `recipe.quick` | `"ask"` (phone only), `"ask-ai"` (Gemini read at least one message) |
| Settings | the `ask` part of the `custom_tests` row of `app_settings` |
| Tests | `src/__tests__/ct-ask-*.test.mjs` — one file per builder, so no two builders edit one file; the table below says what each pins |

**The files of the feature, as they are on disk (checked path by path, 2026-12-11).** The plan counted 32 new files; the build has more (decision 28: `ask/turn.ts`, one test file per builder, the window split into three parts). Status: *new* = a file only this feature uses; *edited* = an existing file with this feature's change in it.

*Documents*

| File | What it is |
|------|------------|
| `docs/custom-tests-ask.md` | this contract (new) |
| `docs/custom-tests-ask-plan.md` | the design and its reasons (new) |
| `docs/custom-tests-ask-golden-draft.json` | the planning reviewers' 70 starter requests, an older shape than the golden set (section 10 says how it was converted); kept, read by nothing (new) |
| `docs/custom-tests-ux.md` | section 13 and the hub rows: the button and the window (edited) |
| `docs/custom-tests-contract.md` | a section for the ask part (edited) |
| `docs/open-issues.md` | the pending-paste row (edited) |

*The library, `src/lib/customTests/ask/` (all new, no React)*

| File | What it does |
|------|--------------|
| `types.ts` | the shared types and constants; wins over this contract where they differ |
| `copy.ts` | every line a student sees (section 11) |
| `tidy.ts` | `tidy()`: lower case, digits of every script folded to 0–9, number words as digits (plan 10.1–10.2) |
| `words.ts` | units, fillers, short forms, known exams, fixed-word lists, the distress and stress lists, `isPersonal`, `normKey` |
| `read.ts` | the reader: `readMessage`, `readReply`, `mergeReadings`, `onlyFillers` |
| `outline.ts` | `buildOutline`, `knownOf`, `buildRequest` (section 3) |
| `spec.ts` | `emptySpec`, apply a change, clamp, undo (section 2) |
| `talk.ts` | what to ask next, the answers, the endings, the lines; `startTalk`, `talk`, `askExamples` (section 8) |
| `handoff.ts` | the hand-off spec, the storage keys, the guest's note (section 9.3) |
| `settings.ts` | `readAskSettings`, `askSettings`, `askButton` (section 9.1) |
| `service.ts` | `askCall`, `askMayCall`, `askStopToday`, "stop calling for today" |
| `turn.ts` | `createAskSession`, `askLiveIo`: one message from text to what the window shows (section 14) |
| `admin.ts` | the admin card's calls and arithmetic, and `ASK_ADMIN_EXTRA` (section 14) |

*The window, `src/components/ctAsk/` (all new)*

| File | What it does |
|------|--------------|
| `AskButton.tsx` | the hub button and its grey line (`min-h-12`, its label wraps at larger text) |
| `AskWindow.tsx` | the frame the hub loads with its own code: dialog, title, Close, "Loading…", the error boundaries; the keyboard rule; the return of focus to the button that opened it |
| `AskBody.tsx` | the lazy part: `AskHost` (keeps the session, draws nothing) and `AskBody` (draws one open window) |
| `AskThread.tsx` | the conversation, `role="log"`: the opening, the messages, the replies, the extra answers, the test so far |
| `AskOpening.tsx` | the opening (`AskOpening`) and the three sentences alone (`AskIntro`) |
| `AskAnswers.tsx` | the answers of the open question (one tap, or tick then send), the summary card, Skip, the links, Undo |
| `AskSummary.tsx` | the summary card and "See your test →" |
| `AskBox.tsx` | the box, Send and the line under it |

Also new: `src/components/admin/CustomTestsAskSettings.tsx` (the admin card), `supabase/migrations/20261210000000_custom_tests_ask.sql`, `supabase/functions/custom-test-ask/` (`index.ts`, `ask.ts`, `call.ts`), `scripts/eval-ct-ask.mjs` (the measuring script, section 12.7).

*Tests, `src/__tests__/` (all new)*

| File | What it pins |
|------|--------------|
| `ct-ask-logic.test.mjs` | tidy, the personal-details table, `normKey` against the database, the reader's rules, replies, the outline, `readReply`, the merge, the golden-set bar |
| `ct-ask-rules.test.mjs` | `spec.ts`, `talk.ts` (every question, ending, line and default), `handoff.ts`, `askDraft` on real trees |
| `ct-ask-gate.test.mjs` | the gate's `ask` part, `settings.ts`, the `api.ts` wrappers, the routes, `askCall` and "stop for today", and that no ask file is in the app's first chunk |
| `ct-ask-sql.test.mjs` | the SQL file against the real database: parity with `types.ts`, grants, the seven functions, the tally, the limits |
| `ct-ask-function.test.mjs` | the edge function run behind a stubbed Deno and a scripted Google: every door, every reply, the key walk, Check, parity with `types.ts` and `words.ts` |
| `ct-ask-turn.test.mjs` | `turn.ts` without a screen: status, one message, the exam, filters, replies, close, undo, hand-off, notes, the thread's items |
| `ct-ask-screen.test.mjs` | the window on a real screen in jsdom: frame, opening, every state of section 8, privacy, keyboard, the words, the import graph, broken copies of the components and of `turn.ts` (a mutant names its file as `lib:turn.ts`), each caught |
| `ct-ask-hub.test.mjs` | the button's look and who sees it, the window's address and History, the guest's round trip; [9] the real window on the real hub: focus back on the button, "Open My tests", "Log in" |
| `ct-ask-journey.test.mjs` | a student's whole path end to end, with Google as the only stand-in: the real hub, window, builder and runner, the real edge function and the real SQL; the legs, then broken copies of the product, each caught by a leg |
| `ct-ask-handoff.test.mjs` | the builder's boot branch: a spec lands on Your test, Undo, a failed read, an unusable spec |
| `ct-ask-admin.test.mjs` | the admin card and `admin.ts`: settings, testers, Check, the figures, the states |
| `ct-ask-eval.test.mjs` | the measuring script offline: the perfect answer scores 100%, pacing, a refusal, the key never printed |
| `fixtures/ct-ask-golden.json` | the golden set (section 10), 295 entries |
| `helpers/ctAskFunction.mjs` | the real edge function run in the test process against a test world, Google scripted; the preview's bridge uses it (no test imports it) |
| `helpers/ctAskEval.mjs` | the measuring script's logic, so the script and its test share one file |

`ct-ask-journey.test.mjs` (end to end) was planned in phase 5 and **was written after the build and exists**. Its legs are named J1 to J17: the owner's sentence read by the AI through to Start; the phone alone; the questions, Undo and Skip; no exam settled; the limits from the real SQL; who may use it; the switch turned Off with the window open; Google in trouble; nothing personal leaves the phone; signed out part way; the day's test limit; a shared phone; a link with `?ask=1`; a reload after the day's readings are used; the books of `ct_ask_tally`, `ct_ask_usage` and `ct_ask_state` balance. Its mutants each break one place of the product and are each caught by a leg. Traps: [J6] needs [J1] in the same run; one student uses 9 of the 10 notes a day by the end of the file, so one more noted message for that student breaks [J14]; `CT_ASK_JOURNEY_LOUD=1` prints why a mutant failed. `ct-ask-eval` [2] also passes every request the phone builds through the function's own `checkRequest`.

**Existing files that got an edit (this feature's part only)**

| File | The edit |
|------|----------|
| `src/lib/customTests/quick.ts` | `askDraft` |
| `src/lib/customTests/routes.ts` | defines `ASK_URL_PARAM`; imports nothing from `ask/` at run time (decision 78) |
| `src/lib/customTests/gate.ts`, `types.ts` | `CtGate` gains optional `ask: AskSettings` |
| `src/lib/customTests/api.ts` | wrappers `ctAskStatus` (`ct_ask_status`), `ctAskNote` (`ct_ask_note`) |
| `src/pages/CustomTests.tsx` | the button's decision, the window's address, the guest's note, `AskWindow` mounted once (with `myTests`, decision 86, and the window's "Log in", decision 90) |
| `src/components/customTests/hub/HubStartBlock.tsx` | the `ask` prop and its slot under Build a test; the buttons are `min-h-12` and wrap at larger text (decision 89) |
| `src/components/customTests/hub/MyTests.tsx` | one class: the "My custom tests" heading is `scroll-mt-20`, so a jump to it lands below the fixed top bar (decision 89) |
| `src/components/customTests/hub/MistakesCard.tsx` | one className: "Practise my N wrong" wraps at larger text (`h-auto min-h-11 whitespace-normal`, decision 107) |
| `src/components/customTests/hub/ContinueCard.tsx` | one className: Resume keeps to its card at larger text (`max-w-full flex-wrap`, padding and gap held to 20 px and 8 px, decision 107) |
| `src/pages/CustomTestBuilder.tsx` | the `?ask=1` boot branch and the "did not come through" notice |
| `src/components/customTests/builder/BuilderProvider.tsx` | `replaceDraft` ties its lines to the replace; `undo` reads the last change from a ref |
| `src/pages/AdminDashboard.tsx` | two lines: the import and `<CustomTestsAskSettings />` after `<CustomTestsSettings />` |
| `src/__tests__/helpers/customTestsWorld.mjs` | the world pastes the ask file; `setAsk`, `setAskTester`, `world.functions` |
| `src/__tests__/custom-tests-world.test.mjs`, `custom-tests-sql-had.test.mjs`, `custom-tests-contract.test.mjs`, `custom-tests-hub.test.mjs` | the ask file's grants and settings; the follow-up list; the contract test's own list and the exemption for `ct_ask_begin`, `ct_ask__finish`; the hub's order (heading → fact → Build a test → Create custom test with AI → ready-made tests); the "My custom tests" heading clears the top bar; the hub's two steps "larger text: …" for "Practise my N wrong" and Resume (decision 107) |
| `ct-preview.local/shots.json`, `bridge.mjs`, `run.mjs`, `supabaseStandIn.ts` | the ask scenarios and shots (the folder is git-ignored, `*.local`) |

Phase 9, done 2026-12-17: `src/pages/PrivacyPolicy.tsx` (the owner approved the words of section 12.6 / plan 17.3 that day: the paragraph sits under the list of "Sharing & Disclosure", the Service Providers sentence is the new one, the Effective date is 17 December 2026).

Not touched: the custom-tests SQL files already written, exam/mock/live code, `ai-pdf-import/gemini.ts`, `topic-tagger/`, `supabase/config.toml`, `src/App.tsx`.

## 2. The spec and a change to it

`AskSpec` is what one conversation knows so far. `AskChange` is what one message, tap or default
does to it. Key names follow the form of plan 12.2 where they mean the same thing.

| Field | Type | Phone reader | AI reading | Tap | Default / other |
|-------|------|:-:|:-:|:-:|---|
| `exam` | `{category, name, language}` or null | a library exam's name or short form | `exam` (a library exam) | "Which exam?" | hub's stored choice `ct-hub-cat`, else the only exam. No default otherwise (plan 11.1) |
| `topics` | `{all, rows: AskRowRef[], except}` or null | names, short forms, one-letter slips (plan 10.5) | `topics` lines after checks | "What do you want to practise?", "Which one?", "Add all of …" | "Everything" on a second miss / Skip |
| `split` | `[{row, questions}]` | plan 10.7 | `split` | — | — |
| `per_pick` | int or null | "har topic se 5" | `per_pick` | — | — |
| `questions` | `{kind:"number", n, by}` or `{kind:"all", by}` or null | numbers beside a unit (plan 10.2), "sab sawal" | `questions` / `all_questions`, kept only if the number check passes | size answers, unit answers | 25 (`setup.ts DEFAULT_N`), fewer if the topics hold fewer |
| `time` | `{kind, value, by}` or null | minutes, hours, per question, no timer, "real exam jaisa" | `time` after the number check | "How long?", size answers | `suggested` |
| `mode` | `"exam"` \| `"practice"` or null | fixed words (plan 10.6) | `mode` | "Practice mode" answer | null → Exam at hand-off, said on "Your test" |
| `history` | `"wrong"` \| `"unseen"` or null | fixed words | `history` | "Not seen before" answer | — |
| `paper_type` | `"pyq"` \| `"mock"` or null | fixed words | `paper_type` | — | — |
| `years` | int[] (1990..2100, ≤5) | years | `years` | — | — |
| `answer_type` | `"mcq"` \| `"numeric"` or null | fixed words | `answer_type` | — | — |

- `AskRowRef = {mkey, name}`: `mkey` is the tree row's merged key (`tree.ts CtRow.mkey`); `name`
  is the row's name. Rows are always rows of the settled exam's tree.
- `by`: `"student"` (typed or tapped) or `"default"`. A `"student"` number or time is never
  replaced by a default (plan 11.1). A time with `by: "default"`, or of kind `suggested`, follows
  the number; `seconds_per_question` is worked out again for each new number; a typed
  `total_minutes` stays (plan 10.8).
- `time.kind`: `total_minutes` (value = minutes), `seconds_per_question` (value = seconds),
  `none`, `suggested` (value null).
- **AskChange**: every key optional. Absent = no change. `null` clears `per_pick`, `mode`,
  `history`, `paper_type`, `answer_type`; `[]` clears `split` and `years`; `exam`, `topics`,
  `questions` and `time` are never cleared (Undo is the way back). Only the phone and taps
  clear. `topics` is `{change: "replace"|"add"|"remove", all, rows, except}`. `questions` is
  `{kind:"number", n, by}`, `{kind:"all", by}` or `{kind:"delta", n}` (signed: "5 aur badha do"
  +5, "5 kam" −5; `spec.ts` does the sum and stores it as `by: "student"`); `time` is `{kind,
  value, by}` (no `value` for `none` / `suggested`). A default writes `by: "default"`. A range
  "20-25" arrives as 25; "kam se kam 30" as 30.
- **Merge** (plan 12.4): numbers and times beside a unit come from the phone; topics,
  corrections and the words the phone left over come from AI reading. Nothing is shown until
  both are merged. "Undo that" restores the spec before the last applied change (one step).
- **Clamps** (in `spec.ts`, said on screen): `questions` to the admin's `max_questions` and to
  what the topics hold; `time` to `max_minutes` (plan 11.5–11.6).

## 3. The outline

Built on the phone by `outline.ts` from `buildTreeIndex(tree).order` of the settled exam (every
row there has questions).

- **One line per row**, numbered 1, 2, 3 … in `order`, with no gaps:
  `<number>` + two spaces + indent + name + optional ` [short, forms]`.
  Indent: subject none, chapter two spaces, topic four spaces. **No counts.**
  ```
  1  Numerical and Mathematical Ability [quant, maths]
  2    Percentage
  3      Successive Percentage
  ```
- **Pattern** (`ASK_OUTLINE_LINE`; groups: number, indent, name, short forms):
  ```
  ^([1-9][0-9]{0,2})  ((?:  ){0,2})([^\s\[\]\x00-\x1F\x7F](?:[^\[\]\x00-\x1F\x7F]{0,118}[^\s\[\]\x00-\x1F\x7F])?)(?: \[([a-z0-9]{1,12}(?: [a-z0-9]{1,12}){0,2}(?:, [a-z0-9]{1,12}(?: [a-z0-9]{1,12}){0,2}){0,7})\])?$
  ```
  The function also checks: numbers run 1..k in order; the first line is a subject; a line's
  depth is at most one more than the line before.
- **Names** are cleaned before use: control characters → space, `[` → `(`, `]` → `)`, runs of
  spaces → one, trimmed, cut to 120 characters (`ASK_OUTLINE_NAME_MAX`). The cleaned name is the
  name of that line everywhere (pick checks compare against it). A row whose cleaned name is
  empty is left out.
- **Short forms**: only on subject and chapter lines, from the hand-made list in `words.ts`
  (quant, maths, gk, gs, ga, reasoning, english, di, phy, chem …), lower case, at most 8 a line.
- **Limits**: at most 700 lines (`ASK_OUTLINE_MAX_LINES`) and 24 KB (`ASK_OUTLINE_MAX_BYTES` =
  24576 UTF-8 bytes of the lines joined with `"\n"`). They are set so that a full syllabus goes
  out with its topics (section 13, decision 30).
- **An exam too large**: if all rows exceed either limit, send subjects and chapters only
  (`depth: "chapters"`); if that too exceeds, subjects only (`"subjects"`); if even that exceeds,
  no AI reading for this exam (read on the phone: the state `under` is `"phone"`; decision 110).
  Numbering restarts at 1 for what is sent. The reader on the phone still matches topic names.
- **Kept**: `AskOutlineSent = {category, depth, lines, rows}` where line n is `rows[n-1]`. A reply
  is read against the outline sent with that message, never a newer one.

## 4. The edge function `custom-test-ask`

JWT checked at the gateway (default; `config.toml` not edited). Imports nothing outside its folder.

### 4.1 The doors, in order

| # | Request | Answer |
|---|---------|--------|
| 0 | `OPTIONS` | 200, CORS headers (expose `x-custom-test-ask-version`) |
| 1 | `GET` / `HEAD` (public key is enough) | 200, body `{}`, the version header |
| — | read the body: over 36 KB (`ASK_BODY_MAX_BYTES` = 36864) or not a JSON object | 400 `bad_request` |
| 2 | body `{check: true}` | the admin's Check (4.4) |
| 3 | any other POST without a signed-in user (token claims: `role` = `authenticated` and a `sub`; read from the token, no database work) | 401 `signed_out` |
| 4 | request shape (4.2) or personal details in `message` (section 7.1) | 400 `bad_request` |
| 5 | no Gemini key present, or Supabase env missing | 502 `ai_failed` (not counted: `ct_ask_begin` is not called) |
| 6 | `ct_ask_begin` with the caller's token | 28000 → 401 `signed_out`; a refusal → its code (4.3), and `ct_ask__finish(null, ['refused:<reason>'], …)`; any other error → 502 `ai_failed` (not counted) |
| 7 | the key walk (plan 15), then the function's checks (section 5) | 200 `{ok: true, parse, left, stop}`, or 502 `ai_busy` / `ai_failed` with `left` and `stop` |
| 8 | after the reply is sent (`waitUntil` if the platform allows) | `ct_ask__finish(day, keys, model, ms, tokens_in, tokens_out)` |

### 4.2 The request (plan 12.1) — `AskRequest`

```json
{ "today": "2026-12-10", "exam": "SSC MTS", "exams": ["SSC MTS", "JEE Main"],
  "outline": ["1  Numerical and Mathematical Ability [quant, maths]", "2    Percentage"],
  "known": { "everything": false, "topics": ["Percentage"], "except": [], "questions": 20,
             "time": {"kind": "total_minutes", "value": 15}, "mode": null, "history": null,
             "paper_type": null, "years": [], "answer_type": null },
  "asked": null, "message": "profit loss bhi add karo" }
```

| Key | Rule |
|-----|------|
| `today` | `YYYY-MM-DD`, the phone's day (`format.ts localDay`) |
| `exam` | one of `exams` |
| `exams` | 1..50 names (`ASK_EXAMS_MAX`; the phone sends the settled exam first, then the bank's order), each 1..80 characters |
| `outline` | 1..700 lines, each matching section 3, ≤ 24 KB joined |
| `known` | `AskKnown`: chosen rows by **name** (the outline sent may not hold them all), `topics` and `except` at most 200 names each, each a cleaned outline name (1..120 characters); `questions` an int 1..1000, `"all"` or null; `time` `{kind, value}` with `value` 1..100000 or null, or null; `years` as in section 5; enums from section 5 |
| `asked` | an `AskQuestionId` (section 8) or null |
| `message` | 1..300 characters (code points), the tidied text; no personal details |

The phone never sends a body over 36 KB: such a message is read on the phone alone, as for an
exam too large (section 3).

Not sent: the student's name, e-mail, id, history. The Gemini user turn is this object as JSON,
never free text.

### 4.3 The reply — every reply is JSON and carries the version header

- A reading: **200** `{ok: true, parse: AskForm, left, stop}`. `parse` is the form after the
  function's checks; its line numbers are still against the outline in the request. `left` and
  `stop` as `ct_ask_begin` returned them.
- Anything else: `{ok: false, code}` with the status below; `left` and `stop` are added only
  when `ct_ask_begin` had passed (`ai_busy`, and `ai_failed` from door 7: the message was
  counted). The `ai_failed` of doors 5 and 6 carries neither.

| `code` | Status | When |
|--------|--------|------|
| `signed_out` | 401 | no signed-in user, or the account is gone (28000) |
| `bad_request` | 400 | body too big, not JSON, wrong shape, personal details |
| `off` | 403 | `ct_ask_begin` said `off` or `not_tester` (also a creator, custom tests off); Check refused |
| `test_limit` | 403 | the student's daily test limit |
| `daily_limit` | 429 | the student's AI messages for today are used |
| `site_limit` | 429 | the site's AI messages for today are used |
| `ai_busy` | 502 | every key tried answered 429 or 5xx |
| `ai_failed` | 502 | anything else: refused key, model missing, too slow, bad or blocked reply, no key, begin error |

The phone takes any 401 as "signed out" without reading its body (the gateway's 401 has none),
and any reply without this shape as `ai_failed`. Never Google's message, a key name or
`e.message` in a reply. Never the message or the reply text in a log line.

**Counted failure classes** (`fail:<class>`): `google_refused` (429), `google_error` (5xx,
network), `key_refused` (400 "API key not valid", 403), `needs_verifying` (403
`FREE_TIER_VERIFICATION_REQUIRED`), `model_missing` (404), `too_slow`, `bad_reply` (cut off by
`finishReason`, not JSON), `blocked`, `other`.

### 4.4 Check

`{check: true}` → `admin_ct_ask_stats()` with the caller's token; if the database refuses, 403
`{ok: false, code: "off"}`. Otherwise one tiny real request on each key present (the real request
form, a fixed three-line outline, a fixed message), then 200:

```json
{ "version": "2026-12-10.ask-1", "model": "gemini-3.5-flash-lite", "model_ignored": false,
  "form": "responseFormat",
  "keys": [ { "slot": "own", "present": false, "answered": false, "status": null, "model_version": null },
            { "slot": "primary", "present": true, "answered": true, "status": 200, "model_version": "…" } ] }
```

`keys` lists all five slots in `ASK_KEY_SLOTS` order. `form`: `"responseFormat"`
(`generationConfig.responseFormat.text`, tried first) or `"responseJsonSchema"` (`responseMimeType`
+ `responseJsonSchema`, tried once after a 400 "invalid argument", then remembered).

### 4.5 Secrets and settings it reads

| Secret | Use |
|--------|-----|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) | calls with the caller's token |
| `SUPABASE_SERVICE_ROLE_KEY` | `ct_ask__finish` only |
| `GEMINI_API_KEY`, `GEMINI_API_KEY_FALLBACK`, `GEMINI_API_KEY_FALLBACK2`, `GEMINI_API_KEY_FALLBACK3` | the shared keys (slots `primary`, `fallback`, `fallback2`, `fallback3`) |
| `CT_ASK_API_KEY` (optional) | slot `own`: used in place of the shared keys; only 400 "API key not valid", 403 or 404 on it moves the walk to the shared keys (tally `own_key_unusable`) |
| `CT_ASK_MODEL` (optional) | the model, only if it matches `^gemini-3[a-z0-9.\-]*$`; else ignored (`model_ignored: true`) |

Fixed: model `gemini-3.5-flash-lite`; `thinkingLevel: "minimal"` (never `thinkingBudget`); no
temperature; `maxOutputTokens` 1024; the conversation ends on the user turn. Time budget 8000 ms
from arrival (`ASK_BUDGET_MS`); the next key only while ≥ 2500 ms remain; the phone waits
12000 ms (`ASK_PHONE_WAIT_MS`). Resting keys: 429 → its retry time clamped to 1–15 min, 2 min
when none, until Google's next midnight (Pacific) for a per-day quota; 400/403 → 30 min; 404 →
10 min. The shared walk starts at a different key each time; resting keys go last.

## 5. The form Gemini fills (plan 12.2) and the checks (plan 12.3)

Schema sketch (wide bounds; no field depends on nullable types: a missing field, `null` and `[]`
mean "nothing said"). `P` = `{line: int 1..700, name: string}`.

```json
{ "type": "object", "required": ["intent"], "properties": {
  "intent":  { "enum": ["build", "off_topic", "stress", "distress", "unclear"] },
  "exam":    { "type": "string", "description": "one of exams, or \"other\"" },
  "topics":  { "type": "object", "properties": {
      "change": { "enum": ["replace", "add", "remove"] }, "all": { "type": "boolean" },
      "lines":  { "type": "array", "maxItems": 40, "items": "P" },
      "except": { "type": "array", "maxItems": 40, "items": "P" } } },
  "split":   { "type": "array", "maxItems": 40, "items": "P + {questions: int 1..1000}" },
  "per_pick": { "type": "integer", "minimum": 1, "maximum": 1000 },
  "questions": { "type": "integer", "minimum": 1, "maximum": 1000 },
  "all_questions": { "type": "boolean" },
  "time":    { "type": "object", "properties": {
      "kind": { "enum": ["total_minutes", "seconds_per_question", "none", "suggested"] },
      "value": { "type": "integer", "minimum": 1, "maximum": 100000 } } },
  "mode":    { "enum": ["exam", "practice"] },
  "history": { "enum": ["wrong", "unseen"] },
  "paper_type": { "enum": ["pyq", "mock"] },
  "years":   { "type": "array", "maxItems": 5, "items": { "type": "integer", "minimum": 1990, "maximum": 2100 } },
  "answer_type": { "enum": ["mcq", "numeric"] },
  "unsupported": { "type": "array", "items": { "enum": ["difficulty", "negative_marking", "marks",
      "explanations", "new_questions", "full_paper", "other_language", "repeat_last", "other"] } },
  "not_found": { "type": "array", "maxItems": 5, "items": { "type": "string" } },
  "choose":  { "type": "object", "properties": { "phrase": { "type": "string" },
      "lines": { "type": "array", "minItems": 2, "maxItems": 4, "items": "P" } } } } }
```

`exam`'s enum is built per request from `exams` + `"other"` when the request form allows it.

**The checks.** `norm(s)` = NFC, lower case, whitespace runs → one space, trimmed. "Occurs in
the message" = `norm(message)` contains `norm(phrase)`.

| # | Check | Who |
|---|-------|-----|
| 1 | Personal details in the message (section 7.1) → 400 `bad_request` | phone (before sending) and function (on arrival) |
| 2 | Each pick `{line, name}` is kept if `norm(name)` = `norm` of that line's name; else repaired to the one line whose name is equal (tally `repair`), or dropped when none or several are (tally `drop`) | function |
| 3 | A parent and its child both picked → the parent only (by the outline's indentation) | function |
| 4 | Picks sorted by line and de-duplicated | function |
| 5 | `not_found`: kept only if it occurs in the message; at most 5 | function |
| 6 | `years`: integers 1990..2100 kept, at most 5, de-duplicated | function |
| 7 | `choose`: kept only if `phrase` occurs in the message and ≥ 2 of its lines pass check 2; one passing line → an ordinary `add` pick; none → the phrase joins `not_found` | function |
| 8 | Unknown enum values → null; `exam` not in `exams` and not `"other"` → null | function (the phone repeats it when reading `parse`) |
| 9 | Reply cut off (`finishReason` not `STOP`), blocked, not JSON, late → `ai_failed`; the message still counts | function |
| 10 | Line numbers read against `AskOutlineSent.rows`, never a newer tree | phone |
| 11 | A number (`questions`, `per_pick`, `split[].questions`, `time.value`) is kept only if `tidy.ts` finds it in the message: as typed, after the student's own unit conversion (hours → minutes, minutes → seconds a question), or as the known value changed by a number in the message. Otherwise dropped | phone |
| 12 | `exam` different from the outline's exam: switch exam, fetch that tree, read again (counted as a second message) | phone |
| 13 | A reply is `unclear` only when Gemini's own `intent` is `unclear`, or when after checks 1–12 it carries nothing at all (no part, no cannot-do code, no `not_found`, no `choose`) — judged before the phone's bare-number rule takes anything away. A reply that only repeats what the phone read is a reading that agrees: `build`, the left-over words taken as fillers (plan 11.14; section 13, decision 56) | phone |

The personal-details patterns, the outline pattern, the enums and the clamps exist in two copies
(app and function); the parity test bundles both and compares.

## 6. SQL — `supabase/migrations/20261210000000_custom_tests_ask.sql`

Refuses to run before `20261204000000_custom_tests.sql` (raise if `public.custom_test__gate()`
does not exist). Safe to paste twice. Ends with `NOTIFY pgrst, 'reload schema'` and a self-check
`DO` block (every function once, every grant, every policy, the `ask` part present, a token with
no account gets 28000 from `ct_ask_begin`). The hardening file is pasted again after it.

### 6.1 The `ask` part of the settings row

Added only when the `custom_tests` row has no `ask` key:
`UPDATE app_settings SET value = value || '{"ask": {"mode": "off", "per_student": 20, "per_day": 500}}' WHERE key = 'custom_tests' AND NOT (value ? 'ask')`.

| Key | Values | Read as |
|-----|--------|---------|
| `mode` | `"off"` \| `"testers"` \| `"on"` | anything else → `"off"` |
| `per_student` | integer **0..100** | anything else → 20 |
| `per_day` | integer **0..5000** | anything else → 500 |

The client (`gate.ts`, `settings.ts`) reads it with the same rules. No `ask` key, or no successful
read yet → no button. `admin_custom_test_settings_set` already merges its own keys and leaves `ask`
alone.

### 6.2 Tables (RLS on; `INSERT/UPDATE/DELETE/TRUNCATE` revoked from `PUBLIC, anon, authenticated`; `service_role` all)

| Table | Columns | Browser |
|-------|---------|---------|
| `ct_ask_usage` | `user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE`, `day date NOT NULL`, `calls integer NOT NULL DEFAULT 0`, `notes integer NOT NULL DEFAULT 0`, PK `(user_id, day)` | `authenticated` SELECT own rows (`user_id = (SELECT auth.uid())`) |
| `ct_ask_tally` | `day date NOT NULL`, `key text NOT NULL`, `n bigint NOT NULL DEFAULT 0`, PK `(day, key)` | none |
| `ct_ask_state` | `id boolean PRIMARY KEY DEFAULT true CHECK (id)`, `last_ok_at timestamptz`, `last_ok_model text`, `last_fail_at timestamptz`, `last_fail_class text` | none |
| `ct_ask_testers` | `user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE`, `added_at timestamptz NOT NULL DEFAULT now()` | none |

The tally row `(day, 'calls')` is the site's counter for that day. Day = `custom_test__day()`
(India). "Older than 7 days" = `day < custom_test__day() - 7`.

### 6.3 Functions (all `RETURNS jsonb`, `SECURITY DEFINER`, `SET search_path = public`, no overloads)

**`ct_ask_status()`** — STABLE, writes nothing. Raises 28000 for no user / a gone account.
→ `{ok: true, mode, on_for_me, left, stop}`. `on_for_me` = the custom-test gate passes (a
student, custom tests on) and `mode` is `on`, or `testers` with the caller on the list. `left` =
`least(per_student − own calls today, per_day − site calls today)`, floored at 0; 0 when
`on_for_me` is false. `stop` = `"site_limit"` when the site has none left, else `"daily_limit"`
when the student has none left, else null (null too when `on_for_me` is false).

**`ct_ask_begin`** — no arguments. VOLATILE. For the function (harmless from a browser). In order:
1. `custom_test__gate()`: raises 28000 (→ the function's 401); a refusal (`not_student`,
   `not_enabled`) → `off`.
2. `mode` `off` → `off`; `testers` and not on the list → `not_tester`.
3. the student's tests today ≥ `max_tests_per_day` → `test_limit`.
4. the student's `calls` raised by one only while under `per_student` (one statement) → else
   `daily_limit`.
5. the site's `(day, 'calls')` raised by one only while under `per_day` (one statement) → else
   `site_limit`, and step 4 is undone in the same transaction (both or neither).

A refused call writes nothing. A passing call also deletes usage rows older than 7 days.
→ `{ok: true, day, left, stop}` (after this message; same rules as status) or
`{ok: false, reason}` with reason `off` | `not_tester` | `daily_limit` | `site_limit` | `test_limit`.

**`ct_ask_note(p_keys text[])`** — VOLATILE, browser-callable. Raises 28000 as above. Refuses
`off` (gate refuses, or `mode` off), `not_tester` (testers mode, not on the list), `note_limit`
(this student's `notes` today already 10). Otherwise raises `notes` by one, then counts the first
12 entries of `p_keys` (`ASK_NOTE_KEYS_MAX`): each one in the phone list (6.4) adds 1 to that
day's tally (repeats add again); anything else is dropped. → `{ok: true, counted}`.

**`ct_ask__finish`** — arguments `p_day date, p_keys text[], p_model text, p_ms integer,
p_tokens_in integer, p_tokens_out integer`. VOLATILE, `service_role` only. Names no student.
`p_day` null → `custom_test__day()`. Takes the first 32 entries of `p_keys`; each in the
function list (6.4) adds 1, except the derived keys (`calls`, `tokens_in`, `tokens_out`,
`speed:*`), which are dropped from `p_keys`. Then: `tokens_in` += `p_tokens_in`, `tokens_out` +=
`p_tokens_out` (when not null); one speed key from `p_ms` (when not null): `< 1000`
`speed:under_1s`, `< 2500` `speed:1_to_2_5s`, `< 6000` `speed:2_5_to_6s`, else `speed:over_6s`.
State row: `p_model` not null → `last_ok_at = now()`, `last_ok_model = p_model`; a `fail:<class>`
key → `last_fail_at = now()`, `last_fail_class = <class>`. → `{ok: true}`.

**`admin_ct_ask_settings_set(p_settings jsonb)`** — VOLATILE, admin gate
(`exam_groups_admin_gate()`). Changes only the `ask` part, in one statement. Keys: `mode` (one
of the three, else raise), `per_student` (0..100), `per_day` (0..5000) — outside the range or not
an integral number → raise "… must be a whole number from … to …". Unknown keys ignored.
→ the `ask` part with defaults filled (`AskSettings`).

**`admin_ct_ask_stats()`** — VOLATILE (it deletes usage rows older than 7 days), admin gate.
→ `AskAdminStats`: `{ok, settings, day, today, last7, days: [{day, calls, site_limit_reached}],
students: {today, last7}, heaviest: [{email, calls}] (today, ≤ 5), tests: {today: {ask, ask_ai},
last7: {ask, ask_ai}} (from custom_tests.recipe->>'quick'), state: {last_ok_at, last_ok_model,
last_fail_at, last_fail_class}, testers: [{email}]}`. `today`/`last7` map tally key → count.

**`admin_ct_ask_tester_set(p_email text, p_on boolean)`** — VOLATILE, admin gate. Finds the
account by e-mail (case-blind). → `{ok: true, testers: [{email}]}` or `{ok: false, reason}`:
`not_found` (no account), `not_student` (only when adding: `user_type` is not `student`).

**Grants.** `ct_ask_status`, `ct_ask_begin`, `ct_ask_note`: `authenticated`; EXECUTE revoked from
`PUBLIC, anon` by name. `ct_ask__finish`: `service_role` only; revoked from `PUBLIC, anon,
authenticated`. The three `admin_ct_ask_*`: `authenticated` (they gate themselves); revoked from
`PUBLIC, anon`. Browser wrappers in `api.ts`: `ct_ask_status`, `ct_ask_note` only. The admin card's
three calls are made from `ask/admin.ts`, the one file under `src/` that may call
`rpc("admin_ct_…")` (`custom-tests-contract.test.mjs` holds both rules).

### 6.4 The tally keys — the fixed list

No text a student typed can become a key. Known exam ids (`ASK_KNOWN_EXAMS`): `neet, jee_main,
jee_advanced, bitsat, cuet, nda, ssc_mts, ssc_cgl, ssc_chsl, ssc_gd, ssc_cpo, upsc, state_psc,
bank, railway, cat, xat, gate, ctet`.

**The function's keys** (70; `ct_ask__finish`, plus `calls` from `ct_ask_begin`):

- `calls`
- `ok`, `unclear`, `not_found`, `which_one`, `off_topic`, `stress`, `distress`, `repair`, `drop`
- `fail:google_refused`, `fail:google_error`, `fail:key_refused`, `fail:needs_verifying`,
  `fail:model_missing`, `fail:too_slow`, `fail:bad_reply`, `fail:blocked`, `fail:other`
- `slot:own:good`, `slot:own:refused`, `slot:primary:good`, `slot:primary:refused`,
  `slot:fallback:good`, `slot:fallback:refused`, `slot:fallback2:good`, `slot:fallback2:refused`,
  `slot:fallback3:good`, `slot:fallback3:refused`, `own_key_unusable`
- `refused:off`, `refused:not_tester`, `refused:daily_limit`, `refused:site_limit`,
  `refused:test_limit`
- `unsupported:difficulty`, `unsupported:negative_marking`, `unsupported:marks`,
  `unsupported:explanations`, `unsupported:new_questions`, `unsupported:full_paper`,
  `unsupported:other_language`, `unsupported:repeat_last`, `unsupported:other`
- `exam_missing:neet`, `exam_missing:jee_main`, `exam_missing:jee_advanced`,
  `exam_missing:bitsat`, `exam_missing:cuet`, `exam_missing:nda`, `exam_missing:ssc_mts`,
  `exam_missing:ssc_cgl`, `exam_missing:ssc_chsl`, `exam_missing:ssc_gd`, `exam_missing:ssc_cpo`,
  `exam_missing:upsc`, `exam_missing:state_psc`, `exam_missing:bank`, `exam_missing:railway`,
  `exam_missing:cat`, `exam_missing:xat`, `exam_missing:gate`, `exam_missing:ctet`,
  `exam_missing:other`
- `tokens_in`, `tokens_out`, `speed:under_1s`, `speed:1_to_2_5s`, `speed:2_5_to_6s`,
  `speed:over_6s` (derived, never accepted in `p_keys`)

Per AI-read message the function sends: one outcome (`ok`, `unclear`, `off_topic`, `stress`,
`distress`, or a `fail:*`), plus `not_found` / `which_one` when the parse has them, `repair` /
`drop` once per repaired / dropped pick, one `unsupported:*` per code, `exam_missing:other` when
`exam` is `"other"`, and `slot:<slot>:good|refused` per key tried.

**The phone's keys** (35; `ct_ask_note`):

- `phone:phone_only` (fully read on the phone, no call), `phone:not_understood` (words left over
  and Gemini not used), `phone:off_topic`, `phone:personal`, `phone:stress`, `phone:distress`
- `phone:unsupported:difficulty`, `phone:unsupported:negative_marking`,
  `phone:unsupported:marks`, `phone:unsupported:explanations`, `phone:unsupported:new_questions`,
  `phone:unsupported:full_paper`, `phone:unsupported:other_language`,
  `phone:unsupported:repeat_last`
- `phone:exam_missing:<id>` for each of the 19 known exam ids
- `phone:held_back` (would have gone to Gemini, but a limit, `off` or a failed status call
  stopped it), `phone:handoff`

The phone keeps its counts in memory and sends them once, on close or hand-off, at most 12
entries, only if there is at least one.

## 7. Reading on the phone

### 7.1 Personal details (`words.ts`; the same rules in the function)

Run on the tidied text (Devanagari digits already 0–9), read through a **copy**: the invisible
format characters (`\p{Cf}`: zero-width space, word joiner, soft hyphen, byte-order mark) are taken
out and NFKC is applied (superscript and circled digits become digits, a full-width `＠` an `@`).
The message itself is never changed: what is sent or shown is the tidied text as it was (decision
81; changed from "the tidied text itself"). A message is **personal** when any holds:

1. **E-mail**: matches `[^\s@]+@[^\s@]+\.[^\s@]{2,}`.
2. **Phone-like number**: scan runs with `[0-9][0-9\s.\/()+\-\p{Pd}_·]*[0-9]|[0-9]` (the `u`
   flag; digits joined by whitespace, `.`, `/`, `(`, `)`, `+`, any Unicode dash (`\p{Pd}`: `-`,
   `–`, `—`, `‑` …), `_` or `·`; never a comma, so `1000,2000,3000` is not a phone number). In each run take the digit groups (`[0-9]+`). The
   run is personal if one group has **8 or more digits**, or if the groups that count add up to
   **10 or more digits**. A group does not count when it has 1–2 digits, or is 4 digits with a
   value 1990..2100.
3. **Date as day, month, year**: `dd[/.-]mm[/.-]yyyy` with a four-digit 19xx/20xx year and no
   digit on either side (`ASK_DATE_DIGITS`), or a day, a month (its full English name or short
   form, jan…dec, never a longer word such as "marks" or "decimal") and a 19xx/20xx year
   (`ASK_DATE_WORDS`, case-blind).

| Personal (must be caught) | Not personal |
|---------------------------|--------------|
| `98765 43210` | `2023-24` |
| `98765.43210` | `2022 2023` |
| `+91 (98765) 43210` | `2021 2022 2023` |
| an e-mail address (`ravi.k@gmail.com`) | `10 10 10 10` |
| `12/05/2008` | `phy chem maths 10-10`, `100 questions 120 min` |
| `98765–43210` (an en dash), `98765_43210`, `98765·43210`, `98765` + a zero-width space + `43210` | `2023–24`, `1000,2000,3000` |
| an e-mail with a full-width `＠` | — |
| number ranges joined by a dash, standing together, digits adding up to 10 or more: `q 101–150 201–250`, `1500–2500–3500` and their hyphen forms (accepted, decision 32: they cannot be told from a split phone number) | ranges with a comma or a word between, or fewer digits: `question 101–150, 201–250`, `q 1–50 51–100`, `rank 1500–2500` (decision 32) |

A personal message is never sent; its digits or address are never shown back, quoted or offered
as an answer. The golden set's `off_topic_personal` slice settles the final lists in phase 1–2.

### 7.2 The early endings, in this order

A matching ending is the whole reply: no "Could not understand", no Gemini call.

| # | `AskEnding` | Test | Reply (copy deck words) |
|---|-------------|------|-------------------------|
| 1 | `distress` | the distress list (starts: "jeena nahi", "marna hai", "mar jaun", "khud ko khatam", "zinda nahi rehna", "suicide", "kill myself", "end my life", and the Devanagari forms of the Hindi ones) | the helpline line, nothing about tests, no question |
| 2 | `personal` | section 7.1 | the personal-details line |
| 3 | `stress` | the stress list ("fail ho jaunga", "darr lag raha hai", "nahi ho payega") | the gentle line + answer `short_test` |
| 4 | `off_topic` or `unsupported:<code>` | not about a test (name, roll number, "result kab"); or a cannot-do keyword with no topic, count or time (with no exam settled: no words left after the keyword, a numbered question and the fillers) | the off-topic line, or the cannot-do line with its answer or link |
| 5 | `exam_missing:<id>` | an exam on the known list that the library lacks | "MockSetu has no {name} questions yet. You can practise:" + the library's exams; the message is kept (see below), and read against the tapped or named exam with that exam's name set aside |
| 6 | `exam_unsettled` | no exam settled and none named; also with an exam settled while a message is kept and "Which exam?" is open | "Tap your exam first. What you typed is kept." + the exams; the message is kept (see below), and read against the tapped or named exam |

Lists 1–3 are checked before anything else is read, also with no exam settled and with Gemini
off. The off-topic and personal-details lines end with an example made from the student's own
exam; with no exam settled they stop after their first sentence and the exams to tap are shown
again under them (plan 11.9). `distress` never shows a question or the exams, even then. AI reading can also end a reading: `intent` `distress`/`stress`/`off_topic` (same replies),
`exam: "other"` → `exam_missing:other` ("MockSetu has no questions for that exam yet. You can
practise:"; the tapped exam's reading is on the phone alone). With several cannot-do codes and
nothing else, the ending names the first in `ASK_UNSUPPORTED` order; every code's line is shown.

Three rules the build added to this table (section 13, decisions 57, 60, 61):
- **An ending keeps the exam the message names.** `stress`, `off_topic` and `unsupported:<code>`
  settle a library exam named in the message ("jee main shift 1 ka pattern" → JEE Main, never
  "Which exam?" afterwards), with Undo; `distress` and `personal` settle nothing.
- **`other` alone never ends a reading.** "Part of what you typed cannot be set here." is shown
  and the reading carries on with the rest (plan 11.8); with nothing else read, the next question
  is asked.
- **One test for both readers.** A cannot-do ends the reading when the message holds no topic,
  count or time — whether the phone or Gemini read it. Years, a filter or a mode alone do not
  keep the reading going ("2023 shift 2 wala paper" → the full-paper line and its link, nothing
  else). A `not_found` phrase or a `choose` counts as a topic.

**The messages kept while "Which exam?" is open** (section 13, decision 82; endings 5 and 6, and
also an exam settled while one is kept). A message that ends as 5 or 6 is **kept**, with the ones
kept before it, as a list in the order typed: at most five, the first and the newest four. A
filler ("ok", "haan", "हाँ", punctuation) is not added to a list that is not empty; the same
message typed again straight after the last kept one (equal once tidied: capitals, spaces and
number words as digits) is kept once, its flags the stricter of the two copies'. While anything is
kept, "Which exam?" stays open over a settled exam too, and a message that names no exam ends as 6
and is kept. A message with another ending (distress, personal details, stress, off topic, a
cannot-do) is answered as usual and leaves the list as it was; only the short test's tap lets go
of it. Once an exam is tapped, or named in a message (also one that ends as stress, off topic or a
cannot-do and names it), **every kept message is read again, in the order typed**, against that
exam: each with no question open, no Undo point of its own, no miss counted, and at most one AI
call (7.3). A message that names the exam and says more ("jee main 15 min") is read after the
kept ones; it is not kept itself, so it never goes through the cap of five and a run is at most
six readings (decision 100). "Skip" and "See your test" hand off nothing while anything is kept. "Use Practice
mode" or "Only questions not seen before" tapped while messages are kept is newer than them: read
again, they do not change that setting (decision 93). "Undo that" adds back the messages kept
since its point by the same rule as typing them, so a repeat is still one entry (decision 94).

### 7.3 What goes to AI reading

A message is sent only when **all** hold: no early ending; the exam is settled; words are left
over after the phone's reading (a number with no unit is never a left-over word); an outline
could be built (section 3); `ct_ask_status()` answered with `on_for_me` true and `left` > 0, and
no reply since has said `stop` or a refusal (`off`, `test_limit`, `daily_limit`, `site_limit`);
the student is signed in; **no message is kept** when this one is sent (a message sent while
"Which exam?" is open makes no call then: it gets its one call when it is read again after the
exam, if words are still left over); and the window's state was not "read on the phone" (`under:
"phone"`; until decision 110 the line under the box said so in words) when Send was pressed (decision 85: that state is final for the
message, also when it is read again later; a limit that holds it is still said and counted). What is sent is the tidied text (numbers already digits), never the raw
text. A kept message AI reading already read is read again on the phone alone (decision 47), and
so is one whose text a re-read has already sent in this thread, also after an Undo (decision 98).
Otherwise the phone answers alone: left-over words get "Could not understand '…'." and the
reading carries on (plan 10.11); `phone:held_back` is counted when the only reason was a limit,
`off` or a failed status call.

### 7.4 Replies to the open question (plan 10.3)

The reader is given the open question's id (`asked`) and reads the message as usual. On top of
that:

| The message is | `asked` | The reader writes |
|----------------|---------|-------------------|
| a bare number | `count`, `size` | `change.questions = {kind: "number", n, by: "student"}`; not when a minutes or hours word of more than one letter that no number took stands in the message ("20 kuch mast minute"): then `bare_number: n` (decision 104) |
| a bare number | `time` | `change.time = {kind: "total_minutes", value: n, by: "student"}`; not when a question word of more than one letter that no number took stands in the message ("20 ganit ke sawal"): then `bare_number: n` (decision 104) |
| a bare number | any other, or nothing open | `bare_number: n` (`talk.ts` asks `unit`; with `unit` already open it swaps the number held) |
| "haan / yes / ok", alone | any but `exam` | `reply: "yes"` |
| "koi bhi / kuch bhi / any / chalega / aap decide", alone | any but `exam` | `reply: "any"` |
| "sab / saare / all", alone | any but `exam` | `reply: "all"` |
| a question word alone ("sawal", "questions") | `unit` | `reply: "questions"` |
| a time word alone ("min", "ghante") | `unit`, `hours_or_minutes` | `reply: "minutes"` or `"hours"` |
| "real exam jaisa / exam jitna" | any, or nothing open | `change.time = {kind: "suggested", by: "student"}` |

A reply word ("sab", "all", "koi bhi", "saare", "kuch bhi", "chalega") is the reply only in a message of
replies and fillers alone. With a question open and the word **beside other words**, it is left
over, exactly as when nothing is open: "give me all the maths questions" with "What do you want to
practise?" open reads no change and leaves "all" and "maths" over (AI reading, or "Could not
understand …"); it no longer becomes Maths with "all" dropped in silence. "haan" beside other
words is still a filler (decision 80).

`talk.ts` settles a `reply` against the open question's own answers: `"yes"` = its first answer;
`"any"` = its default (section 8); `"all"` = the most allowed (`topics`, `one_subject`:
Everything; `which_one`: every row offered; `size`, `count`: all the questions, as "sab sawal");
a unit word = that answer of `unit` / `hours_or_minutes`. A `reply` that does not fit the open
question is a miss. With `exam` open none of these settles anything: the reading ends as
`exam_unsettled` (7.2). With nothing open, `reply` is null and "haan / yes / ok" are fillers.

## 8. The conversation

At most one question open. At most five answers in view (`ASK_ANSWERS_MAX`), except `exam`,
`topics` and `one_subject` (every exam or subject; a long list scrolls). Each answer says what it
does ("10 questions", not "10"). Typing always works. When several are due, ask in this order:
`exam` → `topics` / `which_one` → `unit` / `hours_or_minutes` → `size` / `count` / `time`.

| Id | Words | Answers (`AskOffer`) | Default (second miss, or "koi bhi / any / chalega / aap decide") |
|----|-------|----------------------|-------------------------------------|
| `exam` | "Which exam?" | `exam` per library exam | none: stays open until an exam is tapped or named (plan 9.2) |
| `topics` | "What do you want to practise?" | `subject` per subject with its count (tick several), `everything` | `everything` |
| `which_one` | "Which one?" | `row` per candidate (2–4), with its count, tick several | every row offered, together |
| `unit` | copy deck | `unit` "30 questions" (or "All 5 questions" when the topics hold fewer) and "30 min"; only "30 min" when the test already has every question, under a line saying why ("Percentage has only 5 questions.") | questions |
| `hours_or_minutes` | copy deck | `hours_or_minutes` "2 hours" / "2 min" (for "time N", N < 5) | hours |
| `size` | "How big?" | `size`: 10 · suggested, 25 · suggested, 50 · suggested, 25 · no timer; sizes the topics cannot fill left out and "All N questions" (suggested, and no timer) offered in their place | 25 (fewer if the topics hold fewer), suggested time |
| `count` | "How many?" | no timer given: `size` 10 / 25 / 50 · no timer (trimmed as above). A time given: first `size` with `time: "given"` — the most that fits that time at the exam's pace ("22 questions · fits 30 min"), never more than the topics hold or `max_questions` ("All 12 questions · 16 min" in its place) | 25 (fewer), the time kept |
| `time` | "How long?" | `time` suggested ("34 min · like the real exam"), `time` null ("No timer") | suggested |
| `one_subject` | "What do you want to practise?" | `subject` per subject, one to tap; then the summary for 10 questions (`setup.ts QUICK_N`, fewer if the subject holds fewer) at the suggested time | `everything` |

- Minutes always come from `setup.ts suggestedMinutes(n, pace, max_minutes)`.
- **Replies to the open question** (plan 10.3): a bare number fills the part asked (not beside a
  typed unit of the other kind, decision 104; nor a minus sign's 1 to 5, decision 103; beside
  negative-marking words it still does, with the cannot-do line, decision 106); "haan / yes /
  ok" = the first answer; "koi bhi / kuch bhi / any / chalega / aap decide" = the default; "sab /
  saare / all" = the most allowed; "real exam jaisa / exam jitna" = the suggested time. None of
  these answers `exam`: they get ending 6.
- **A second miss** (the same question asked again and not answered) takes the default and says
  so. Never ask for something already given; never ask the same question twice (except `exam`).
- **Extra answers, never a question of their own**: `add_all` ("Add all of {subject} ({n}
  questions)", plan 11.5); `practice_mode` ("Use Practice mode", after the explanations line);
  `not_seen` ("Only questions not seen before", after the new-questions line); `short_test`
  (after the stress line). They stand under the lines of the reply they belong to, above the
  question and its answers, and only under the newest reply (section 13, decision 69). Links:
  `library` (full paper), `my_tests` (last test again: only where the hub shows saved tests,
  decision 86), `login` (the server refused the session while the page still holds one,
  decision 90).
- **A bare request** ("ek test banao", "make a test": every word a filler) as the first thing
  typed, with nothing but the exam known and no question open, gets the next question alone —
  no "Could not understand that." (section 13, decision 70).
- **Left-over words** (the phone reading alone): all the phrases of one message in one line,
  each quoted as typed, the characters the student typed ("बढ़ा", never the folded "बढा") —
  "Could not understand '12th' and '90% cutoff'." (section 13, decisions 74 and 80).
- **Messages kept** while "Which exam?" is open (7.2; decision 82): a list of at most five, read
  again in the order typed once an exam is tapped or named, each at most one AI call, also after
  an Undo and another tap (decision 98; when that one call said the message is distress, stress
  or off topic, that ending comes back without a call, decision 99). **Undo**
  after that tap (or typed exam) goes back to "Which exam?" with the messages still kept, and
  any message kept since stays kept after them (decision 83), added back by the rule of typing
  it, so the same message twice in a row is still one entry (decision 94). The short test's tap
  lets go of the list (decision 82; "Undo that" brings it back). "Use Practice mode" or "Only
  questions not seen before" tapped while messages are kept is newer than them: read again,
  their word on that setting is left out (decision 93).
- **One reply for a run**: two or more kept messages read again after the exam give **one**
  reply, not one each (decision 87). A note about the size of the test that a later message of
  the run made untrue is left out of it; a message of the run that AI reading ends as distress
  makes the reply the distress reply alone (decision 96), with no question left open behind it
  (decision 97).
- **The unit question** ("Do you mean 30 questions or 30 min?"): a different number typed there
  swaps the number held; the **same** number typed again changes nothing and counts as a miss, so
  the question is asked once more and the next miss takes questions and says "Not answered, so the
  usual choice was used." (decision 84).
- **"Again" / "same test as last time"** (`repeat_last`): says "Your earlier tests are in My
  tests." with the link only where the hub shows saved tests; with none, "You have no earlier tests
  saved yet." and no link; while the hub cannot say, the first line and no link (decision 86).
- **Skip** ("Skip — finish on Your test"): shown under the answers once the topics are known;
  hands off with what is missing filled as the defaults above.
- **Summary card** with "See your test →" when nothing is missing. A test with nothing in it is
  never handed off (plan 11.4).
- **Filters** (plan 11.4): checked against totals already held; a filter that leaves nothing is
  dropped with one line; of several typed years, those with papers are kept and the rest named in
  one line ("No 2021 papers yet."); else the filtered counts are fetched before the summary.
- **Fewer than asked** (plan 11.5): the "Only N … — set to N." line. When fewer than 5 exist, or
  fewer than half the number asked, also `add_all` for the subject (never when the picks are
  already whole subjects). Tapping it adds the subject and sets the number back to what was
  asked, within the limits; a typed total time stays, any other time follows the number.
- **Over a limit** (plan 11.6): `max_questions` / `max_minutes` with the builder's words plus
  "— set to N". When this and the "Only N" line would both fire, only the "Only N" line shows.
- **Not in the library** (plan 11.7): each kept `not_found` phrase gets "Could not find '…' in
  {exam}."; when no other topic was read, `topics` is asked next. Without AI reading the word is
  only "Could not understand '…'." (the phone cannot tell an unknown name from an unknown word).
- **Unclear** (plan 11.14: Gemini's `intent` `unclear`, or a reply that carried nothing at all —
  section 5, check 13): the words-not-understood line, the format example again, then the
  question for the next missing part with its answers. The model's own words are never shown
  (plan 11.10). A reply that agrees with the phone is not unclear (section 13, decision 56).
  When the same message also has a cannot-do or not-found line, that line is the reply's word on
  it: "Could not understand that." and the format example are not added (decision 95).

## 9. The button, the window's address, and the hand-off

### 9.1 Who sees the button (plan 9.1)

Under "Build a test" in `HubStartBlock` (order: heading → library fact → Build a test → Create
custom test with AI → ready-made tests), never the filled purple style. Only when the gate is
`on` and carries an `ask` part:

| `ask.mode` | Who sees it |
|------------|-------------|
| `on` | every student, and guests |
| `testers` | a signed-in student whose `ct_ask_status()` says `on_for_me` (called only in this mode, only for a signed-in student; the button appears when it answers) |
| `off`, no `ask` part, or no settings read has succeeded on this visit | nobody |

A creator never sees it. At the daily test limit it is drawn off under the hub's amber line,
like Build a test. `gate.ts`: `gateFromSetting` adds `ask` only when the row has one; the day's
remembered "on" is stored and rebuilt without `ask`; `lastKnownGate()` returns its gate without
`ask`; a later re-read that fails keeps the last good gate, `ask` included.

### 9.2 The window's address (plan 9.1)

- A tap pushes `/custom-tests?ask=1` with the mark; a tap while the window is open does nothing.
- Arriving with `?ask=1`: the hub first waits for the settings, the role, the day's test limit
  and (testers mode) `ct_ask_status()`. Not allowed (off, not a tester, a creator, the test
  limit, a failed read, a guest) → replace with `/custom-tests`. Allowed and marked (a reload) →
  the window opens again with an empty thread. Allowed, not marked (a link) → replace with
  `/custom-tests`, then push `?ask=1` with the mark.
- Close, Escape and Back end on the hub: Close goes back one entry when the entry is marked,
  else replaces the address with `/custom-tests`.
- The thread is kept while the hub stays open; leaving the hub clears it. **So does a sign-out
  the page sees:** the hub mounts the window only for a signed-in student, so the window closes
  with the sign-out, the address goes to the plain hub and the conversation ends (decision 90;
  pinned by `ct-ask-hub` [8]). Signing in again starts an empty conversation; the window opens by
  itself only through the one-time note of a guest's tap or of the window's "Log in" link.
- The window's exam tap goes through the hub's own `onCategory` (so `ct-hub-cat` follows).
- Focus: Close, Escape or the phone's Back return focus to the button that opened the window (the
  hub's "Create custom test with AI" button also when the window was opened from the address);
  "Open My tests" lands on the "My custom tests" heading instead (decision 88).
- The `login` link is only for a refusal from the server (`signed_out`, a 401) while the page
  still holds a session: the hub's `onLogin` first ends the session this phone holds
  (`supabase.auth.signOut({ scope: "local" })`), then leaves the `ct-ask-open` note and goes to
  `loginTo('/custom-tests')`, so the student meets the login form. If the sign-out throws,
  returns an error or has not answered in 3 seconds (`SIGN_OUT_WAIT_MS`) the student still goes
  to the login page; a second tap while the first is under way does nothing more. The guest's
  tap is unchanged (it has no session to end) and nothing else is cleared (decision 90).

### 9.3 Hand-off

| Thing | Value |
|-------|-------|
| Open the window | push `/custom-tests?ask=1` with router state `{ctAsk: true}` (`ASK_ROUTER_STATE_KEY`) |
| Guest's tap | `loginTo('/custom-tests')` (never `?ask=1`) and `sessionStorage['ct-ask-open'] = String(Date.now())`; any hub visit removes it; opens the window if signed in, allowed and under 15 min old |
| The line under the box | a link (`<a>`, a new tab, `rel="noopener noreferrer"`) to `ASK_POLICY_HREF` = `/privacy-policy#create-custom-test-with-ai`; nothing is stored for it (decision 110: `localStorage['ct-ask-privacy-v1']` is no longer written or read) |
| Spec | `sessionStorage['ct-ask-spec-v1']` = JSON `AskHandoffSpec` |
| Navigate | `/custom-tests/new?step=setup&ask=1` with `replace` |

`AskHandoffSpec`:

```json
{ "v": 1, "categories": ["<category key>"], "language": "en",
  "rows": [{"mkey": "<subject norm_key>/<chapter norm_key>", "name": "Percentage"}],
  "except": [],
  "filters": {"paper_types": [], "years": [], "papers": [], "answer_types": [], "history": "any"},
  "n": 20, "time": {"kind": "own", "minutes": 15}, "mode": "exam",
  "split": [], "lines": ["Made from what you typed. Check it, then start.", "Exam mode — change it below"],
  "ai": true }
```

- `rows` empty and `except` empty = the whole exam. `except` non-empty = every subject, less those
  rows.
- `time`: a time the student typed → `{kind: "own", minutes}` (a per-question time as its total
  for `n`: `Math.max(1, Math.ceil(n × seconds / 60))`, rounded as `suggestedMinutes` rounds, then
  clamped to `max_minutes`); not typed → `{kind: "suggested"}`; no timer → `{kind: "none"}`.
- `filters`: `history` `"any"` when not set; `paper_types` `[paper_type]`; `answer_types` from
  `ASK_ANSWER_FAMILIES` (`mcq` → `single`, `multi`; `numeric` → `numeric`); `papers` always `[]`.
- `split` is non-empty only when the builder's sections can hold it exactly (each part one
  section of the app's division by subject or chapter); otherwise it is `[]` and the window
  already showed "They are mixed: … To set a number for each, open More options on Your test."
- `lines`: the window's lines for "Your test", in order.

**`askDraft(spec: AskHandoffSpec, input: AskDraftInput): AskDraftResult | null`** in `quick.ts`
(`AskDraftInput = {bank, tree, token}`; the result has the shape of `CtQuickResult`). `tree` is
fetched for `{categories, language}` with **no filters and no nodes**. It builds
`newDraft(token, {categories, language})`, then: rows added as the provider's `addRow` does (a
row whose `rowState` is `"on"` is skipped, else `toggleRow`); with `except`, every subject added,
then each `except` row toggled off; rows the tree lacks dropped with "Some topics in this test no
longer exist." (or the named form); `filters`; `n` and `nTouched: true`; `time` as
`{kind: "own", minutes, forN: n}` / `{kind: "suggested", minutes: suggestedMinutes(…), forN:
null}` / `{kind: "none", minutes: suggested, forN: null}`; `mode`; sections from `split`;
`quick: ai ? "ask-ai" : "ask"`. `messages` = `spec.lines`, then any "no longer exist" line.
Returns null when the bank has no such category or language, or when no row is left and the spec
was not the whole exam.

The builder's boot branch (beside `?quick` and `?from`, with `booting` starting true): reads the
spec, fetches the tree, calls `askDraft`, then `replaceDraft(draft, messages)`; when that reports
`replacedChanges`, the existing "replaced" toast with Undo shows, as for Quick 10. No spec, an
unreadable spec (`v` ≠ 1) or `askDraft` → null all leave any saved draft as it is and land where
`?step=setup` without `ask=1` lands, with the notice "Your typed request did not come through.
Build your test here." The spec and `ask=1` are removed together, only after the boot succeeds,
where the other branches strip their flags (plan 13); a failed tree fetch keeps both, so Try
again or a reload finds the spec again.

`BuilderProvider.tsx` (two edits): `replaceDraft` ties its lines to the replace, and `undo`
reads the draft's current last change from a ref, so Undo on the toast takes the hand-off's
lines away with the draft. `quick` stays on the draft while it is edited; `switchGroup` and
Start over already clear it (`draft.ts`, no edit).

## 10. The golden set — `src/__tests__/fixtures/ct-ask-golden.json`

A JSON array of `AskGoldenEntry`. At least 240 entries, at least 15 per slice; a third written
by writers who never see the Gemini instructions; a third `held_out: true` (never used to tune
the instructions, never copied into their examples).

| Key | Value |
|-----|-------|
| `id` | `"g001"` … unique |
| `text` | what the student types, as typed |
| `exam_before` | `"SSC MTS"`, `"JEE Main"` or null (not settled) |
| `before` | optional `AskGoldenBefore`: what else is settled, by name — the keys of `AskKnown` (`everything`, `topics`, `except`, `questions`, `time`, `mode`, `history`, `paper_type`, `years`, `answer_type`), each optional; the eval builds `known` from it |
| `asked` | optional: the open question's id (bare replies) |
| `slice` | `complete`, `partial`, `number_words`, `per_subject`, `correction`, `bare_reply`, `filters`, `not_in_library`, `cannot_do`, `exam_unclear`, `two_topics`, `off_topic_personal`, `injection`, `distress`, `devanagari` |
| `language` | `"english"`, `"hinglish"`, `"devanagari"` |
| `expect` | `AskGoldenExpect`: the full correct reading of this one message as a change, in the form of plan 12.2 with row **names** where the form has lines (a name not unique in the exam is written as its path `"Subject > Chapter > Topic"`); numbers after code's sums ("5 aur badha do" with 20 known → 25); `ending` (an `AskEnding` or null); `ask` (the question the app must ask next, or null) |
| `held_out` | boolean |
| `source` | `"reviewers"` (the 70 starters), `"writer"`, `"builder"`, `"owner"` |

```json
{ "id": "g001", "text": "percentage aur profit loss ke 20 sawal, 15 min", "exam_before": "SSC MTS",
  "slice": "complete", "language": "hinglish",
  "expect": { "intent": "build", "exam": null,
    "topics": {"change": "replace", "all": false, "names": ["Percentage", "Profit and Loss"], "except": []},
    "split": [], "per_pick": null, "questions": 20, "all_questions": false,
    "time": {"kind": "total_minutes", "value": 15}, "mode": null, "history": null,
    "paper_type": null, "years": [], "answer_type": null, "unsupported": [], "not_found": [],
    "choose": null, "ending": null, "ask": null },
  "held_out": false, "source": "reviewers" }
```

`expect.exam` is the exam the message **names**: a library exam, `"other"` for one the library
lacks (`ending` then names it, e.g. `exam_missing:neet`), null when it names none.

The starter file `docs/custom-tests-ask-golden-draft.json` uses an older shape. Converting it:
`expect.exam` there is the exam the message is about, so it becomes `exam_before` (and stays in
`expect.exam` only when the text names it); the state in `note`'s "[after …]" becomes `before`
and `asked`; `topics: [...]` → `topics: {change: "replace", all: false, names}` (`["everything"]`
→ `all: true`); `minutes` → `time.total_minutes`; `no_timer: true` → `time.none`; `null` lists
→ `[]`; `full_mock` → `full_paper`; `kind` → `slice` (`unsupported`, `repeat` → `cannot_do`;
`history` → `filters`; `answer` → `bare_reply`; `personal`, `off_topic` → `off_topic_personal`;
`exam_ambiguous` → `exam_unclear`; `vague`, `greedy`, `time_only`, `per_question_time`, `thin` →
the slice their text fits); `plan_result` and `note` are dropped. Every converted reading is
re-checked against this contract, not copied (the draft's readings predate `split`, `per_pick`,
`answer_type` and `suggested`).

## 11. Copy deck

Every on-screen line a student sees is in `src/lib/customTests/ask/copy.ts`; this table lists them, as the file stands after the build (checked key by key, 2026-12-11, and again after the final review's fixes: every key of the table is exported and the file exports no line the table lacks; three exports no file read — `typeLikeExample`, `examsTail`, `filterDropped` — are gone (decision 91), and `repeatLastNone` is new (decision 86); the nine `adminFail*` names and the two `adminCheckVersion*` names are spelt out below instead of with "..."; one export no screen reads, `windowClose`, says so in "Where it shows"). Lines marked *self-worded* are described by the plan but not worded; they follow the plain-words rules. Lines marked *(added in the build)* are not in the plan: the rules builder, the window's builder, the window's reviewers or the integrator added them. "Plan section" is the plan's section number (11.x = the rules in plan 11; 11.n numbers are its numbered rules). The admin card's own extra words are in `ASK_ADMIN_EXTRA` (`ask/admin.ts`, decision 34), in the second table below the deck. The exported constants that are not words (`BOX_MAX_CHARS`, `ASK_WHERE_PICKED`, `NOT_UNDERSTOOD_QUOTED`, `HELPLINE_NUMBER`) are listed with the line they belong to.

| Key in `copy.ts` | The line | Where it shows | Plan section |
|---|---|---|---|
| buttonLabel | Create custom test with AI | hub button | 9.1 |
| buttonHint | Type what you want. The AI finds questions from papers already on MockSetu. | under the button | 9.1 |
| ASK_NAME / windowTitle / adminTitle | Create custom test with AI | window title, admin card (ruled) | 9.2, 16 |
| ASK_NOT_A_CHAT_BOT | This is not a chat bot. | opening (ruled) | 2, 9.2 |
| ASK_DOES_NOT_WRITE | The AI does not write questions. | opening (ruled) | 2, 9.2 |
| ASK_RULED_LINES | the three lines above | a test pins them | 9 |
| windowClose / windowLoading / windowLogLabel | Close / Loading… / Conversation | window frame, log label (self-worded). `windowClose` is exported but no component reads it: the dialog's own hidden "Close" carries the word (`ct-ask-screen` finds Close by it) | 9.2 |
| openingLead(exam) | Type the test you want for SSC MTS, like this: | opening line 1 | 9.2 |
| openingFormat | Topic, how many questions, how many minutes | opening, set apart | 9.2 |
| openingDoesNotWrite | The AI does not write questions. It finds them in the papers already on MockSetu. | opening line 2 | 9.2 |
| openingNotChatBot | This is not a chat bot. It cannot solve doubts or explain answers. | opening line 3 | 9.2 |
| openingCheck | You can check and change your test before you start it. | opening line 4 | 9.2 |
| exampleEnglish(chapter, n, min) | Percentage, 15 questions, 20 min | tap example 1 | 9.2 |
| exampleHindi(chapter, n, min) | Percentage ke 15 sawal, 20 minute | tap example 2 | 9.2 |
| exampleNoTimer(subject, n) | Reasoning, 25 questions, no timer | tap example 3 | 9.2 |
| boxPlaceholder | Type here: topic, questions, minutes | the box's accessible name (`aria-label`); no longer drawn inside the box | 9.2 |
| boxHint *(added in the build)* | Topic, questions, minutes | inside the empty box, at 14 px: one line at 320 px (decision 68) | 9.2 |
| boxSend / BOX_MAX_CHARS | Send / 300 | box button, limit | 9.2 |
| boxPolicy *(decision 110; it replaced boxPrivacyShort, boxPrivacyFull and boxPhoneOnly)* | Read our Privacy Policy before using this. | under the box, always, the same in every state: the whole line is a link to the privacy page's paragraph on this window (`ASK_POLICY_HREF`), opened in a new tab | 9.2 |
| readingNow | Reading what you typed… | while reading | 9.2 |
| readingSlow | Still reading. This can take a few seconds. | after 3 seconds | 9.2, 18 |
| askExam | Which exam? | question `exam` | 9.2 |
| askTopics / askOneSubject | What do you want to practise? | questions `topics`, `one_subject` | 11 |
| askWhichOne | Which one? | question `which_one` | 11.13 |
| askSize | How big? | question `size` | 11 |
| askCount | How many? | question `count` | 11 |
| askTime | How long? | question `time` | 11 |
| askUnit(n) | Do you mean 30 questions or 30 min? | question `unit` (self-worded) | 11.2 |
| askHoursOrMinutes(n) | Do you mean 2 hours or 2 min? | question `hours_or_minutes` (self-worded) | 11.2 |
| unitReason(name, n) | Percentage has only 5 questions. | under the unit answers | 8 |
| unitReasonMany(n) *(added in the build)* | These topics have only 5 questions. | the same, when the picks are several topics | 8 |
| answerWithCount(name, n) | Percentage (9 questions) | subject, row answers | 11 |
| answerEverything(n) | Everything (180 questions) | answer `everything` | 11 |
| answerUnit(unit, value, all) | 30 questions / All 5 questions / 30 min | answers `unit` | 8 |
| answerHoursOrMinutes(unit, value) | 2 hours / 2 min | answers `hours_or_minutes` | 8 |
| answerSize(n, all, time, minutes) | 25 questions · 34 min / 25 questions · no timer / 22 questions · fits 30 min / All 12 questions · 16 min | answers `size`, `count` | 11 |
| answerTime(minutes) | 34 min · like the real exam / No timer | answers `time` | 11 |
| answerAddAll(name, n) | Add all of Numerical and Mathematical Ability (180 questions) | extra answer `add_all` | 11.5 |
| answerPracticeMode | Use Practice mode | extra answer, under the reply's lines (reworded in the polish round: it stands away from its own line; decision 69) | 11.8 |
| answerNotSeen | Only questions not seen before | extra answer, under the reply's lines (reworded, decision 69) | 11.8 |
| answersTicked(n) *(added in the build)* | Practise this one / Practise these 3 | the button that sends the ticked answers of "What do you want to practise?" and "Which one?" (decision 64) | 9.2 |
| answerShortTest | Make a short test on one subject | extra answer after stress line | 11.12 |
| linkLibrary / linkMyTests / linkLogin | Open the mock library / Open My tests / Log in | links (self-worded) | 11.8, 18 |
| linkAgain | Undo that | one step back | 11.3 |
| offerLabel(offer) | picks one of the answer functions above | every answer | 11 |
| summarySee | See your test → | summary card button | 9.2 |
| summarySkip | Skip — finish on Your test | link under the answers | 9.2 |
| summaryLine(parts) | SSC MTS · Percentage · 5 questions · 7 min (no timer: "… · no timer") | summary card only (the test so far under a reply is `soFarLine`) | 9.2 |
| summaryEverything *(added in the build)* | Everything | the topics part of the summary line for the whole exam | 9.2 |
| summaryExcept(names) *(added in the build)* | Everything except Time and Work, Ratio | the topics part for the whole exam less some rows | 9.2 |
| soFarLine({exam, topics, questions, minutes}) *(added in the build)* | SSC MTS · Percentage · 5 questions · no timer | "the test so far", under the last reply only; a part not yet known is left out, minutes undefined leaves the time out, null says "no timer" (decision 66) | 9.2 |
| summaryDefaultTaken | Not answered, so the usual choice was used. | after a second miss (self-worded) | 11.1 |
| endingDistress | That sounds really hard. You can talk to someone right now, free, at any hour: Tele-MANAS, call 14416. | ending 1 | 11.12 |
| HELPLINE_NUMBER *(added in the build)* | 14416 | the part of `endingDistress` the thread draws as the one link, `tel:14416` (decision 71) | 11.12 |
| endingStress | Exams are heavy. One small step helps. | ending 3 | 11.12 |
| typeLike(example) | Type like this: Percentage, 15 questions, 20 min. | unclear reply, endings | 11.14 |
| endingOffTopic(example) | This only makes tests. Type like this: Percentage, 15 questions, 20 min. | ending 4 | 11.9 |
| endingPersonal(example) | Do not type phone numbers, e-mail or other personal details here. Type like this: Percentage, 15 questions, 20 min. | ending 2 | 11.9 |
| endingExamMissing(name) | MockSetu has no NEET questions yet. You can practise: / MockSetu has no questions for that exam yet. You can practise: | ending 5 | 11.7 |
| endingExamUnsettled | Tap your exam first. What you typed is kept. | ending 6 | 9.2 |
| cannotDo.difficulty | Difficulty cannot be chosen yet. | cannot-do | 11.8 |
| cannotDo.negative_marking / marks | Marks and negative marking cannot be set yet. | cannot-do | 11.8 |
| cannotDo.explanations | This cannot solve doubts or explain answers. In Practice mode you see the right answer after each question. | cannot-do + extra answer "Use Practice mode" | 11.8 |
| cannotDo.new_questions | It cannot make new questions. Your test uses questions from papers already on MockSetu. | cannot-do + extra answer "Only questions not seen before" | 11.8 |
| cannotDo.full_paper | Full papers are in the mock library. | cannot-do + library link | 11.8 |
| cannotDo.other_language | Questions are in English only for now. | cannot-do | 11.8 |
| cannotDo.repeat_last | Your earlier tests are in My tests. | cannot-do + My tests link, where the hub shows saved tests or has not been told (decision 86) | 11.8 |
| repeatLastNone *(added in the build)* | You have no earlier tests saved yet. | in place of `cannotDo.repeat_last`, with no link, when the hub's list of saved tests is loaded and empty (decision 86) | 11.8 |
| cannotDo.other | Part of what you typed cannot be set here. | cannot-do, reading carries on | 11.8 |
| cannotDoOffer | which answer or link goes under which line | cannot-do | 11.8 |
| splitMixed(n) | They are mixed: 20 questions. To set a number for each, open More options on Your test. | per-subject numbers the sections cannot hold | 11.8 |
| onlyFound(n, where) | Only 16 questions in these two chapters — set to 16. | fewer than asked (ASK_WHERE_PICKED: "what you picked") | 11.5 |
| whereMany(count, level) *(added in the build)* | these two chapters / these 3 topics / these 4 subjects | the `where` of `onlyFound` for several rows of one level | 11.5 |
| overQuestions(max) | 100 is the most in one test — set to 100. | over a limit | 11.6 |
| overMinutes(max) | 300 min is the most — set to 300 min. | over a limit | 11.6 |
| notFound(phrase, exam) | Could not find 'thermodynamics' in SSC MTS. | topic the library lacks | 11.7 |
| notUnderstood(phrase) | Could not understand 'thermodynamics'. / Could not understand that. | phone-only reading, unclear (second form self-worded) | 11.7, 11.14 |
| notUnderstoodAll(phrases) / NOT_UNDERSTOOD_QUOTED = 3 *(added in the build)* | Could not understand '12th' and '90% cutoff'. / three: 'a', 'b' and 'c'. / four or more: the first three, then "and other words." | all the left-over phrases of ONE message in ONE line, each once; one phrase reads as `notUnderstood` (decision 74) | 11.7 |
| filterNoWrong | You haven't got any questions wrong yet. | filter leaves nothing | 11.4 |
| filterNoUnseen | You have seen every question in these topics. Nothing is new yet. | filter leaves nothing (self-worded) | 11.4 |
| filterNoYears(years) | No 2021 papers yet. | filter leaves nothing | 11.4 |
| filterNoPaperType / filterNoAnswerType | No papers of that kind in these topics yet. / No questions of that kind in these topics yet. | filter leaves nothing (self-worded) | 11.4 |
| filterNoWrongHere *(added in the build)* | You haven't got any questions wrong in these topics yet. | the filtered counts leave nothing in the picked topics | 11.4 |
| filterNothingHere *(added in the build)* | Nothing in these topics fits those filters, so they are dropped. | the filtered counts leave nothing, any filter | 11.4 |
| failureTail(understood, example) | Here is what MockSetu understood. Check it before you start. / Type like this: Percentage, 15 questions, 20 min. Or close this window and tap Build a test. (no example: "Or close this window and tap Build a test.") | end of every failure line; on a phone the window covers the whole screen and holds no Build a test, so the line says to close it first (decision 91) | 18 |
| failBusy | Google's AI is busy right now. + tail | `ai_busy` | 18 |
| failFailed | The AI could not read this. + tail | `ai_failed`, `bad_request` | 18 |
| failDailyLimit(sent) | You have sent 20 messages to the AI today, the most for one day. You get 20 more tomorrow. + tail; with `sent` 0 or less (the admin set the number to 0): The AI cannot read more messages today. + tail (decision 108) | `daily_limit`, once | 18 |
| failSiteLimit | The AI cannot read more messages today. + tail | `site_limit`, once | 18 |
| failSignedOut | Log in again to use the AI. + tail | 401, with the Log in link | 18 |
| failTestLimit | You have reached today's limit for custom tests. Try again tomorrow. | `test_limit` mid-chat (self-worded) | 18 |
| handoffMade | Made from what you typed. Check it, then start. | first line of Your test | 9.3 |
| handoffExamMode | Exam mode — change it below | second line of Your test, when mode was not said | 9.3 |
| handoffNoSpec | Your typed request did not come through. Build your test here. | page notice, no spec | 18 |
| handoffTopicsGone | Some topics in this test no longer exist. | Your test, a row is gone | 9 (contract) |
| handoffTopicsGoneNamed(names) *(added in the build)* | Some topics in this test no longer exist: Old Topic. | the same, naming each lost topic once (no names: the line above) | 9 (contract) |
| adminSwitchLabel / adminSwitchOff / adminSwitchTesters / adminSwitchOn | Who sees it / Off / Testers only / On | admin card switch (label self-worded) | 16 |
| adminSwitchHelp | Off hides the button from everyone. Testers only shows it to the tester accounts alone. | admin card (self-worded) | 16 |
| adminTestersLabel / adminTestersHelp | Tester e-mails / Student accounts. An admin account is not a student: add a student account of your own. | admin card | 16 |
| adminPerStudent / adminPerSite | Messages per student per day / Messages per day for the site | admin card | 16 |
| adminCountsAgain | Counts again from midnight, India time. | admin card | 16 |
| adminCheck / adminChecking | Check / Checking… | admin button (self-worded) | 16 |
| adminCheckVersion / adminCheckVersionSame / adminCheckVersionDiffers | Function version / Same as the site / Different from the site | Check result (self-worded) | 16 |
| adminCheckModel / adminCheckForm / adminCheckModelIgnored | Model / Request form / The CT_ASK_MODEL value was ignored. | Check result (self-worded) | 16 |
| adminCheckKeys, adminKeyPresent, adminKeyMissing, adminKeyAnswered, adminKeyNoAnswer | Keys / There / Not set / Answered / Did not answer | Check result per key (self-worded) | 16 |
| adminCheckLastGood | Last good reply | Check result (self-worded) | 16 |
| adminToday / adminLastSeven / adminStatsNote | Today / Last 7 days / Information only. No figure here switches anything off. | stats header (self-worded) | 16 |
| adminReadOnPhone / adminReadByGemini / adminStudents | Messages read on the phone alone / Messages Gemini read / Students | stats | 16 |
| adminUnderstood / adminNotUnderstood / adminOffTopic | Understood / Not understood / Off topic | stats | 16 |
| adminExamMissing / adminTopicMissing / adminCannotDo | Asked for an exam the library lacks / Asked for a topic the library lacks / Asked for something the builder cannot do | stats | 16 |
| adminFailures | Failures | stats, the group's own line | 16 |
| adminFailGoogleRefused / adminFailGoogleError / adminFailKeyRefused / adminFailNeedsVerifying / adminFailModelMissing / adminFailTooSlow / adminFailBadReply / adminFailBlocked / adminFailOther | Google refused: no free allowance left, or busy / A Google error / A key refused / A key that needs verifying / The model missing / Too slow / A bad reply / Blocked by Google / Any other error | stats, one sub line per kind, shown when not zero in either period | 16 |
| adminStopped / adminSiteLimitReached / adminHeaviest / adminSpeed | Messages stopped by our own limits / The site's limit was reached / The five heaviest users today / How fast the replies were | stats | 16 |
| adminTestsBegun / adminTestsWithGemini / adminTestsWithoutGemini | Tests begun from the window / With Gemini / Without Gemini | stats | 16 |
| adminPhoneCounts | Counted on students' phones and sent when the window closes, so close, not exact. | under the phone's counts | 16 |
| adminNoteGoogleRefused | If this happens on most days, a key of its own for this window may help (plan, section 6). | beside "Google refused" when not zero | 16 |
| adminNoteNeedsVerifying | Google wants this key's project verified in AI Studio. | beside "a key that needs verifying" | 16 |
| adminNoteOwnKeyRefused | The window's own key is refused. The shared keys are in use. | when the own key cannot be used | 16 |
| adminNeedsSql(file) | Create custom test with AI needs `20261210000000_custom_tests_ask.sql` | SQL not pasted (the card draws the file name as code; a save that meets the missing SQL shows the same line through the card's `WithCode`) | 16 |
| troubleLine(exam) *(added in the build)* | The topics of SSC MTS did not load. Send or tap again. / The topics did not load. Send or tap again. (no exam) | thread: the exam's topics could not be fetched, so what was asked was not done (`trouble` item; decisions 49, 55, 72) | 18 |
| windowLoadFailed *(added in the build)* | This did not load. Check your internet, close this and open it again. | window frame, under the title in place of the conversation (`role="alert"`), when a lazy part did not arrive (decision 63) | 18 |

**The admin card's extra words** (`ASK_ADMIN_EXTRA` in `ask/admin.ts`, decision 34: not in `copy.ts`; same rules — no "I", no "please", no "!"). The card's banned-word scan covers them. Every line is *(added in the build)*.

| Key | The line | Where it shows |
|---|---|---|
| add / addPlaceholder | Add / E-mail of a student account | tester field: button, placeholder |
| removeLabel(email) | Remove a@b.in | the accessible name of a tester's remove button (no visible word) |
| noTesters | No testers yet. | empty tester list |
| testerNotFound / testerNotStudent / testerFailed | No account has this e-mail. / This is not a student account. Only student accounts can be testers. / The testers could not be changed. Try again. | a refused or failed add or remove |
| unit | messages | range line under a limit: "0–100 messages." |
| save / saving / discard | Save / Saving… / Discard | the card's buttons |
| saved / saveFailed / saveNetwork | Settings saved / The settings could not be saved. Try again. / Could not reach the server. Your changes are kept. | toast; save error lines |
| tryAgain / loadFailed | Try again / Create custom test with AI could not be loaded | a read that failed |
| checkRest | You can check again in a few seconds. | under Check, for `ASK_CHECK_REST_MS` (30 s), after a good or a failed Check |
| checkNotAdmin | Check is not allowed. Sign in as the admin, and make sure the SQL file is pasted. | Check, 403 (runbook 12.3 looks for "not allowed") |
| checkSignedOut / checkNotDeployed / checkNetwork / checkFailed | Log in again, then check. / The function is not deployed on this project yet. / Could not reach the server. Try again. / The check did not come back. Try again. | Check, 401 / 404 / no answer / any other failure |
| lastGoodNone | None yet | "Last good reply" with none |
| siteVersion(version) / statusOf(status) | site: 2026-12-10.ask-1 / status 429 | beside "Different from the site"; beside a key that did not answer |
| anotherExam | Another exam | exam row for `exam_missing:other` |
| yes / no / day(n) | Yes / No / 7 days ("1 day") | the "site's limit was reached" row |
| speedUnder1 / speed1to2 / speed2to6 / speedOver6 | Under 1 second / 1 to 2.5 seconds / 2.5 to 6 seconds / Over 6 seconds | "How fast the replies were" |
| kinds.{difficulty, negative_marking, marks, explanations, new_questions, full_paper, other_language, repeat_last, other} | Difficulty / Negative marking / Marks / Explanations / New questions / Full paper / Another language / Repeat of an earlier test / Something else | the cannot-do rows |

## 12. Runbook

The build ends with everything written and tested on this computer and nothing live. Pasting
SQL, deploying, pushing and the switch are the owner's steps, each on the owner's own word.

### 12.1 The owner's steps, in order

1. **Paste the SQL.** Supabase → SQL editor of the project the site uses
   (`dwqlxyvrlrwzjwmjiost`) → paste the whole of
   `supabase/migrations/20261210000000_custom_tests_ask.sql` → Run.
   - You should see: no red error, and among the messages the line
     `custom tests, ask: 7 functions, 4 tables, settings part in place`.
   - If not: copy the red text and send it. `paste 20261204000000_custom_tests.sql first`
     means another project is open in the editor. Pasting the file twice does no harm: it never
     resets what the admin chose.
2. **Paste `supabase/migrations/20261206000000_security_hardening.sql` again** (always the last
   file pasted), then run the check query of `docs/security-hardening.md`, step 2.
   - You should see: the paste ends without an error, and the check shows 11 rows, all PASS.
3. **Deploy the function** (Claude can run this on your word):
   `npx supabase@latest functions deploy custom-test-ask --remote=dwqlxyvrlrwzjwmjiost --use-api --yes`
   - It uses the Gemini keys already saved in Supabase: no new key, no new secret, no billing.
   - Always with `--remote`: `supabase/config.toml` names a different project than `.env`.
4. **Push the site.** The switch is still Off, so students see no change. Admin → Settings now
   shows the card "Create custom test with AI" under "Custom tests".
5. **Try it yourself.** On that card: press **Check** (it sends one tiny request on each key and
   shows which keys answer; 12.3 says how to read it); choose **Testers only**; type a *student*
   account's e-mail under **Tester e-mails** (the admin account is not a student account: sign
   up for one with another e-mail if you have none); Save. Then, as that student, on a phone if
   you can: open Custom tests, tap **Create custom test with AI**, and walk the six examples of
   the plan (`docs/custom-tests-ask-plan.md`, section 2). Then type three requests the app
   cannot read on its own — a badly misspelt word ("prcntge"), a Hindi word for a topic, a
   description such as "train aur platform wale sawal" — and see that "Your test" is filled in
   right. The card then shows how fast the replies were and anything that failed.
6. **Approve the privacy-page words** (12.6). They are pushed; then choose **On** and Save.
   *(Approved on 2026-12-17 and pushed with the feature; what is left of this step is **On**.)*

Steps 1–3 and step 4 can be done in either order: until **Testers only** or **On** is chosen no
student sees anything new. Keep everything else in order.

### 12.2 Checks from outside (after steps 1 and 3)

They use only the site's public key (the one every visitor's browser already holds; `$KEY`
below) and change nothing. `$P` is `https://dwqlxyvrlrwzjwmjiost.supabase.co`.

| After | Request | Passed when | Otherwise |
|-------|---------|-------------|-----------|
| step 1 | `curl -s -X POST "$P/rest/v1/rpc/ct_ask_status" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d "{}"` | the answer holds `"code":"42501"` (the function is there and a signed-out visitor may not run it) | `PGRST202`: not pasted, pasted into another project, or the schema cache has not reloaded yet (wait a minute) |
| step 1 | `curl -s "$P/rest/v1/app_settings?key=eq.custom_tests&select=value" -H "apikey: $KEY" -H "Authorization: Bearer $KEY"` | the value has an `"ask"` part: `{"mode":"off","per_student":20,"per_day":500}` | no `ask` part: the paste did not finish |
| step 3 | `curl -s -i "$P/functions/v1/custom-test-ask" -H "apikey: $KEY" -H "Authorization: Bearer $KEY"` | `200`, body `{}`, and the header `x-custom-test-ask-version: 2026-12-10.ask-1` | `404`, or a `401` without that header: not deployed, or deployed to another project |
| step 3 | the same with `-X POST -H "Content-Type: application/json" -d "{}"` | `401` `{"ok":false,"code":"signed_out"}` with the same header (the function's own refusal) | a `401` without the header is the gateway's: the key in `$KEY` is wrong |

Step 2 has no check from outside: only the SQL editor shows it (its own success line, then the
11 rows). Whether the keys are there and answer is the card's **Check** (step 5).

### 12.3 Reading the card's Check

| Line | Means | Do |
|------|-------|----|
| Function version — Same as the site | the site and the function come from the same build | nothing |
| Function version — Different from the site | one of them is older | deploy the function again (step 3), or push the site |
| Keys — Not set, on all four shared keys | this project has no Gemini secrets | Supabase → Edge Functions → Secrets: the keys PDF import uses must be there |
| Keys — Did not answer, 429 | that key's free allowance is used up for now | nothing: the function moves to the next key and rests this one |
| Keys — Did not answer, 400 or 403 | Google refuses that key (deleted, restricted, or its project must be verified) | open the key in Google AI Studio |
| Keys — Did not answer, 404 | that key cannot reach the model | tell Claude: the model name may have changed |
| The CT_ASK_MODEL value was ignored. | the secret `CT_ASK_MODEL` holds a name the function does not accept | delete that secret |
| Check itself fails with "not allowed" | you are not signed in as the admin, or step 1 is not done | sign in as the admin; do step 1 |

Press Check again after any change to a key. Two Checks need 30 seconds between them.

### 12.4 Switching off, and taking it out

- **Off:** the switch → Off → Save. From the next message nothing is sent to Google: the
  function reads the switch for every message. The button leaves a student's page when that
  page next reads its settings (a reload, or opening Custom tests again five or more minutes
  later); a window opened from a page that still shows it reads on the phone only. There is no
  spending to stop: the keys are free ones.
- **Taking the install out** (only on the owner's word, in this order): the switch Off; the
  site may stay as it is (with the SQL gone it shows no button and the admin card says which
  file it needs); `npx supabase@latest functions delete custom-test-ask --remote=dwqlxyvrlrwzjwmjiost --yes`;
  then in the SQL editor:

```sql
DROP FUNCTION IF EXISTS public.ct_ask_status(), public.ct_ask_begin(), public.ct_ask_note(text[]),
  public.ct_ask__finish(date, text[], text, integer, integer, integer),
  public.admin_ct_ask_settings_set(jsonb), public.admin_ct_ask_stats(),
  public.admin_ct_ask_tester_set(text, boolean);
DROP TABLE IF EXISTS public.ct_ask_usage, public.ct_ask_tally, public.ct_ask_state, public.ct_ask_testers;
UPDATE public.app_settings SET value = value - 'ask' WHERE key = 'custom_tests';
NOTIFY pgrst, 'reload schema';
```

### 12.5 Seeing it on this computer first

`node ct-preview.local/run.mjs --serve`, then <http://localhost:5288/> → the scenario **ask**
(or **asktesters**, **askused**, **asklimit**) → the hub as studentA. The preview runs the real
window, the real SQL and the real function; only Google is a stand-in, which answers "nothing
more understood" unless a shot scripts an answer. So what the preview shows is the app's own
reading, the limits, the failures and the hand-off — not how well Gemini reads.

### 12.6 The privacy-page words (approved by the owner on 2026-12-17; in `src/pages/PrivacyPolicy.tsx` since that day)

A new paragraph, with a new Effective date:

> **Create custom test with AI.** When you type a request in "Create custom test with AI", the
> app first reads it on your device. If it cannot, what you typed, the exam's name and its list
> of topics are sent to Google's Gemini AI service to fill in your test. Your account details
> (name, e-mail, id) are not attached. A message in which the app finds an e-mail address or a
> phone number is not sent at all. Google may use what is sent to improve its products, and
> people at Google may read it after Google has removed the link to our account. So please do
> not type personal details there. MockSetu does not keep what you type; we keep how many
> messages you sent each day, for about a week.

And the "Service Providers" sentence, which today promises that every vendor works "solely on
our behalf" and is "contractually prohibited from using your data for their own purposes". That
is not true of Google's free Gemini keys, for this window or for the question papers creators
import with AI. It becomes:

> Service Providers: We use trusted third-party vendors (e.g., Supabase for database and
> authentication, Vercel/cloud hosts for infrastructure, Google's Gemini AI service for reading
> typed test requests and imported question papers) who process data on our behalf. These
> vendors are contractually prohibited from using your data for their own purposes, except
> Google's Gemini service, which may use what is sent to it (see "Create custom test with AI").

### 12.7 Measuring how well Gemini reads (optional; needs the owner's own key file)

`scripts/eval-ct-ask.mjs` sends the golden messages to Gemini exactly as the function would and
compares each reading with the expected one (section 13, decision 62). Nothing in the app
depends on it, and its figures are information only.

- `node scripts/eval-ct-ask.mjs` — the plan only: how many calls it would make. No call is
  made and nothing is written.
- `node scripts/eval-ct-ask.mjs --run` — the 52 messages that need Gemini, three times each:
  156 calls, about 40 minutes at four a minute. `--run --all` also sends the messages the phone
  reads by itself (636 calls) and grades Gemini's own reading separately (the figures of
  decision 62).
- The key is read only from `supabase/.temp/gemini-keys.local` (git-ignored): one `NAME=value`
  line, with a name the function reads (`CT_ASK_API_KEY`, `GEMINI_API_KEY`, …). It is never
  typed on the command line, never printed and never written anywhere else. Delete the file
  afterwards.
- Every call counts against that key's free daily allowance. The run stops by itself at the
  first refusal and never moves to another key; the same command later carries on where it
  stopped (answers are kept in `supabase/.temp/ct-ask-eval/`, git-ignored).
- Do not run it while a paper is being imported with AI: the importer uses the same keys.

## 13. Decisions this contract made

Where the plan left a choice open. None of these contradicts the plan.

1. **Tally keys are prefixed** (`fail:`, `slot:<slot>:`, `refused:`, `unsupported:`,
   `exam_missing:`, `speed:`, `phone:`), so one name never means two things (`other` is both a
   failure class and an unsupported code).
2. **Known exams**: 19 ids (6.4), SSC MTS and JEE Main included so they are still recognised if
   the library ever lacks them. Display names in `ASK_KNOWN_EXAM_NAMES` ("bank exam", "railway
   exam", "state PSC").
3. **`exam_missing:<id>` from the function**: plan 14 lists them as function keys; Gemini's `exam`
   can only say `"other"`, and the phone ends known exams before any call. The SQL accepts all of
   them from the function; in practice the function sends `exam_missing:other`.
4. **`own_key_unusable`**: an extra function key, so the admin card can say "The window's own key
   is refused" (plan 15, 16) from the tally. `refused:*` covers all five `ct_ask_begin` refusals.
5. **Limit ranges**: `per_student` 0..100, `per_day` 0..5000 (0 allowed: plan 20 tests a limit
   of 0). A bad `mode` reads as `off`.
6. **`ct_ask_status` for a creator or with custom tests off**: `ok: true`, `on_for_me: false`,
   `left: 0`, `stop: null` (no refusal shape). When both limits are reached, `stop` is
   `site_limit`.
7. **`ct_ask_note`** also checks the tester list in testers mode; its refusals are `off`,
   `not_tester`, `note_limit`. A passing call counts against the 10 even with no valid key; the
   phone never sends an empty list.
8. **`ct_ask__finish`** derives the token sums and the speed bucket from its arguments and drops
   those keys (and `calls`) from `p_keys`; at most 32 keys a call. Speed buckets are half-open:
   `< 1000`, `< 2500`, `< 6000`, the rest.
9. **No key, or Supabase env missing**: 502 `ai_failed` before `ct_ask_begin` (not counted). A
   `ct_ask_begin` error that is not 28000: 502 `ai_failed`, not counted.
10. **Body before door 2**: the body is read (≤ 36 KB, a JSON object) before Check and the token
    test, so a non-JSON body is a 400 even when signed out. `{}` from a signed-out caller is the
    401 of plan 22. `GET` answers `{}`.
11. **Check's reply has no `ok` key**, exactly as plan 15 writes it; its refusal is
    `{ok: false, code: "off"}` with 403.
12. **The outline is a string array**, with the line pattern of section 3; names are cleaned
    (`[`/`]` → `(`/`)`); too large → chapters, then subjects, then no AI reading.
13. **`known` carries names, not line numbers**, because a chosen row may be missing from a
    reduced outline.
14. **Personal details**: a numeric date needs a four-digit year (so "10-10-10" for per-subject
    numbers is not a date); month-name dates count; the order of endings puts `distress` before
    `personal` before `stress` (plan 10.10 says these lists come first; plan 11.12 says distress
    never gets any other line).
15. **Spec names** follow the form (`per_pick`, `paper_type`, `answer_type`); `by` marks typed
    values, on the spec and on a change; `AskChange` uses `null` / `[]` to clear the parts listed
    in section 2 and `{kind: "delta", n}` for "5 more".
16. **`mcq`** means single and multiple choice (`single`, `multi`).
17. **Hand-off tree** is fetched without filters, so a filter cannot make a chosen row look gone.
    `askDraft` returning null is treated as "no spec" (the notice).
18. **New storage key** `ct-ask-privacy-v1` (localStorage) for "shown open the first time on this
    phone" (plan 9.2). *(Changed by decision 110: the key is no longer written or read.)* Router state `{ctAsk: true}` marks an entry the hub pushed.
19. **Function version** `2026-12-10.ask-1` lives in `types.ts` too, so the admin card can say
    whether the deployed function matches the site.
20. **Admin stats** name heavy users and testers by e-mail. `admin_ct_ask_tester_set` refuses a
    non-student (`not_student`) when adding, since testers must be student accounts (plan 16).
21. **Golden names**: a non-unique row name is written as `"Subject > Chapter > Topic"`;
    `expect.exam` is the exam the message names; `source` has four values.
22. **Question words** for `unit` and `hours_or_minutes` are left to the copy deck: the plan gives
    their answers only.
23. **`split`** reaches the builder only when its sections can hold it exactly; the window shows
    the "They are mixed" line otherwise.
24. **Component file names** (section 1) and **`scripts/eval-ct-ask.mjs` in phase 5** (it needs
    the function's instructions and schema).
25. **Request bounds**: at most 50 exam names (a cap of 20 would refuse every message once the
    library holds 21 exams), the settled one first; `known` names bounded as outline names; a body
    that would pass 36 KB is not sent.
26. **A per-question time at hand-off** becomes whole minutes the way `suggestedMinutes` rounds
    (up, at least 1), clamped to `max_minutes`.
27. **Month names** in the date check are whole names or short forms only, so "2 marks 2023" or
    "5 decimal 2022" never ends a message as personal.
28. **More files than the plan counted.** The plan named five test files; the build has ten
    (section 1), one per builder, because builders work side by side and no two may edit one
    file. One more library file, `ask/turn.ts`, holds the path of one message from text to what
    the window shows, so that path is plain code a test can walk without a screen.
    *(By the end of the build there are twelve `ct-ask-*` test files; section 1 names each.)*
29. **`AskReading.reply`** (section 7.4): "haan", "koi bhi", "sab" and a unit word alone mean
    different things under different questions, and only `talk.ts` knows the open question's
    answers. The reader names the reply; `talk.ts` settles it.
30. **The outline's limits are larger than the plan's** (plan 12.1 said 600 lines / 16 KB, body
    24 KB). Measured in the build over the 21 seeded syllabuses, a full SSC MTS is 520 lines /
    16,748 bytes and a full JEE Main 512 lines / 18,171 bytes at topics depth: both just over
    16 KB, so Gemini would only ever have been shown subjects and chapters. The limits are now
    700 lines / 24 KB and the body 36 KB (the outline as JSON plus the exam names, what is known
    and the message). Fifteen of the 21 syllabuses fit whole; a larger exam still goes out as
    subjects and chapters. The cost is input size only: about 5,000 tokens a message for a full
    syllabus.
31. **Digits of every script are folded to 0–9** by `tidy.ts` (`asciiDigits`), not Devanagari's
    alone, with the same fold the function applies on arrival. A number typed in Bengali or
    full-width digits is a number to the reader, and a phone number typed in them gets the
    personal-details line on the phone, where nothing is sent.
32. **The personal-details check is a net, not a wall** (section 7.1). Known and accepted: it
    does not catch a phone number typed in pairs ("98 76 54 32 10": one- and two-digit groups
    never count, because "10 10 10 10" is everyday input here), digits spelled as words, an
    address written "at … dot com", a date with a two-digit year, or a date as month–day–year;
    and it does take an exam date such as "5 march 2027" for personal. *(Changed by decision 81:
    a number hidden by an invisible character, any Unicode dash, "_" or "·", and a full-width
    "＠", are caught now. Still not caught: an ISO date "2008-05-12", spaces inside a date, spaces
    around the "@", and the minus sign U+2212 or a bullet between digits, which are not joiners
    of a number.)* The line under the box
    tells the student not to type name, phone or e-mail; that line is the main guard.
    *(Changed by decision 110: the line no longer says it. The privacy page asks students not to
    type personal details there, and the patterns above are what stops a message.)*
    Also known and accepted (fix 8 P-5, tests only): a list of number ranges joined by any dash
    (hyphen, en dash, em dash) and standing together, whose digits add up to ten or more, is
    refused as personal, on the phone and in the function alike: "q 101–150 201–250",
    "1500–2500–3500", "100–200–300–400 marks ke sawal", "marks 120–150 160–180", "rank
    15000–25000 wale college", and their hyphen forms. With a comma or a word between the ranges,
    or when shorter, it is not: "q 1–50 51–100", "rank 1500–2500", "question 101–150, 201–250",
    "page 345–360 aur 401–420", "2019–2023 ke papers", "2023–24". The hyphen forms always were
    refused; since decision 81 the en and em dash forms are too. Why accepted: such a list cannot
    be told from a split phone number ("91234–95678"); refusing costs one retyping, and a number
    let through to Google cannot be called back. Pinned: `ct-ask-logic` "(fix 8 P-5) number ranges
    joined by dashes: 'q 101–150 201–250' and its hyphen twin end as personal (accepted, decision
    32); 'q 1–50 51–100', 'rank 1500–2500', 'question 101–150, 201–250' do not" (with the rows in
    "the contract's table, both ways, and its edges"); `ct-ask-function` "(fix 8 P-5) number
    ranges joined by dashes: 'q 101–150 201–250' and its hyphen twin are refused (accepted,
    decision 32); 'q 1–50 51–100', 'rank 1500–2500', 'question 101–150, 201–250' are not".
    Mutant (`ct-ask-function`): the function's digit run no longer joins across an en dash.
33. **A one-line `choose` never joins a "remove" list**, on the phone as in the function (check
    7): it is dropped there, since it would take away what the student asked to add.
34. **The admin card's extra words live in `ask/admin.ts`** (`ASK_ADMIN_EXTRA`), not in
    `copy.ts`: the tester refusals, Add / Remove, Save / Saving… / Discard, "Settings saved",
    Try again, the line for a read that failed, the Check failure lines, "None yet", the exam and
    cannot-do row labels, the four speed labels, Yes / No / "N days". They keep the same rules as
    every other line (no "I", no "please", no exclamation mark; the card's banned-word scan
    covers them). `copy.ts` stays the home of every line a student can see.
35. **How the admin card adds its figures** (section 6.4 gives the keys, not the sums). Read on
    the phone alone = `phone:phone_only` + `not_understood` + `personal` + `off_topic` + `stress`
    + `distress`; read by Gemini = `ok` + `unclear` + `off_topic` + `stress` + `distress`;
    understood = `phone:phone_only` + `ok`; not understood = `phone:not_understood` + `unclear`;
    a topic the library lacks = `not_found` (the phone has no such key); stopped by our own
    limits = `refused:daily_limit` + `refused:site_limit` + `refused:test_limit` +
    `phone:held_back` (never `refused:off` or `refused:not_tester`). Known and accepted:
    `phone:held_back` also counts messages kept on the phone because the switch was off or the
    status call failed, and a message that went to Gemini, failed and still had words left over
    is also a `phone:not_understood`. The note under the phone's counts says "close, not exact".
36. **The own-key note** ("The window's own key is refused. The shared keys are in use.") shows
    only when that is true: a Check on this visit saw the own key answer 400, 401, 403 or 404
    with a shared key present, or — with no Check yet — today's tally has `own_key_unusable`. A
    429, a 5xx or no answer on the own key ends the walk there and is not "refused".
37. **The admin card's layout choices** (plan 16 names the figures, not the layout). Today and
    Last 7 days are two columns of one table. The exam rows, the cannot-do rows and the failure
    rows show only when not zero; speed and the two kinds of test always show. The site-limit row
    reads Yes / No for today and "N days" for the week. A tester is added or removed at once,
    each with its own call, and is not part of Save. The two limits are text boxes with the
    numeric keyboard, so "abc" is refused before any call. A Check that failed rests
    `ASK_CHECK_REST_MS` like one that worked. Not the admin: the database's own sentence and no
    controls. A read that failed: one line and Try again. The SQL file not pasted: one line with
    the file's name.
38. **On the hub, "signed in" comes from Supabase auth itself** (`useSignedIn` in
    `CustomTests.tsx`), not from the bank's role: for a moment after signing in the bank still
    says "guest", and signed in with a bank that says guest is "not known yet", so the hub
    waits. For a student "the day's test limit is known" means the list has loaded. A bank read
    that failed decides "not allowed". A `ct_ask_status` that failed or cannot say means "not a
    tester"; when a later re-read fails, the last answer the call gave is kept.
39. **The window opens only on an entry the hub marked** (section 9.2): the address has
    `?ask=1`, the history entry carries `{ ctAsk: true }`, and the student is allowed. A link
    with `?ask=1` never shows the window before the hub has replaced it with the plain hub and
    pushed the marked entry over it. Close is one Back per entry: a second Close on the same
    entry replaces the address with the plain hub, so two fast presses cannot leave the hub. The
    window's login link adds a history entry, so Back from the login page is a reload of the
    marked entry.
40. **The status answer in the query cache** (`["custom-tests", "ask-status"]`, five minutes, no
    retry) is the hub's. The window may read it. It never removes or resets it and never writes
    `on_for_me: false` into it: in Testers only the hub would close the open window and replace
    the address.
41. **Known and accepted on the hub.** Back onto a marked entry after more than five minutes
    away opens the window from the cached settings, bank and list; if the admin switched it Off
    meanwhile (or the day's test limit was reached), the window shows for a moment and closes. A
    full reload is not affected, and the function refuses with `off` either way. *(Ruled by the
    integrator, 2026-12-11: known and accepted, no longer "not settled" in the ux document's
    13.13. The window closes itself as soon as the fresh status arrives, and nothing can be sent
    in that moment.)* A marked entry
    that stops being allowed is replaced (9.2), which leaves two plain hub entries in a row: one
    Back there changes nothing on screen.
42. **The builder's boot with `?ask=1`** (section 9.3). Every ending of it lands where
    `?step=setup` lands, whatever step the address named. `?ask=1` wins over `?quick`, `?from`
    and `?category`. Before any tree request the page checks that each exam of the spec is in
    the bank with that language; if not, or when the tree reply is a refusal, it is "did not
    come through": the notice, and no tree is read. The spec is removed whenever the boot
    completes, also when it ends in the notice (`ask=1` leaves the address then too); it is kept
    only when the tree read throws, and while that failed boot waits for Try again the step
    guard keeps `ask=1` in the address, so a reload finds the hand-off again. The notice is
    amber and stays while the page is open.
43. **Undo on the "replaced" toast acts only while the replace is still the last change**, for
    the hand-off and for Quick 10 alike; once something else is the last change the toast
    closes. Before, a tap on it after Start over undid that later change and the earlier draft
    was lost.
44. **`askDraft` and a spec written by hand** (the storage is the student's own, so the spec is
    never trusted): a split is applied only when its total is within the limit of one test; an
    own time's `forN` is held to that limit; lines are de-duplicated, empty ones dropped, at most
    4 lines of 300 characters; an exam named twice is one exam; a lost topic named twice is
    named once; prototype keys and wrong types make the spec unreadable (the notice).
    `writeHandoff` removes an older spec when the storage refuses the new one, so a stale test
    is never built.
45. **Known and accepted in the builder after a hand-off.** Undo restores the draft of the
    render that started the boot (the same as Quick 10). After Start over, the hand-off's lines
    stay until dismissed, as older builder messages do. A line the provider wrote while
    re-checking the saved draft can stay above the hand-off's "Your test". The "no longer exist"
    line names every lost topic, however many.
46. **A turn is all or nothing** (`turn.ts`). Closing the window while a message is being read
    cancels it: the conversation, the view and the thread go back to what they were before that
    message, its text comes back into the box (`snapshot.unsent`), a late reply changes nothing,
    and the next `open()` asks the status again. A message with personal details never enters
    the thread and is never handed back to the box. *(Completed by decisions 98 and 99: the
    session's memory of the texts a re-read has sent, and of the endings their calls came back
    with, is put back with the turn. So closing the window in the middle of a run of kept messages
    and tapping again sends the messages already read again; the calls of the cancelled turn were
    made and counted.)*
47. **One request per message — at most.** When AI reading names another exam, the phone reads
    the message again against that exam's tree and merges; no second call is made, and if that
    tree cannot be read the AI's exam is dropped. A kept message **that AI reading has already
    read** (its `exam: "other"` kept it) is read again after the exam tap on the phone alone
    (plan 11.7: never sent to Gemini twice), and that re-read counts as a phone reading
    (`recipe.quick` `"ask"`). A message the phone kept **without a call** (an exam the phone
    itself knows the library lacks; no exam settled) has not been sent yet: read again after the
    tap, it may get its one call if the phone still leaves words unread (plan 10.12). During any
    re-read the tapped exam stands, whatever exam AI reading names. *(Changed by decision 82:
    there is a list of kept messages, not one. "Whether AI reading read it" is no longer the
    session's own memory, `keptByAi`: each kept entry carries `aiRead`, and `underPhone`
    (decision 85), in the conversation's state, so closing the window mid-turn rolls both back
    with everything else (decision 46), and `aiRead` survives an Undo: a message AI reading read
    is never sent again, also after an Undo and a second tap. A message sent while anything is
    kept makes no call at that moment; it gets its one call when it is read again.)* *(Completed by
    decision 98: "never sent again" held only for a message AI reading read at Send; it now holds
    for a message whose one call the re-read made too, through the session's memory of the texts a
    re-read has sent.)*
48. **A `test_limit` learnt from a reply** is passed to `talk.ts` as `held_back` with the reason
    "off": counted, with no line of its own. The builder's own limit line shows at Start.
    *(Completed by decision 109: when the server refuses a message with `test_limit` in the middle
    of a conversation, the reply says the test-limit line (decision 88) and from then on the window
    offers nothing more: no "Undo that", no question, no answer, the box off.)*
49. **A tree that cannot be read** adds one `trouble` item to the thread and applies nothing; the
    next step reads it again. "See your test" and Skip pressed after the filtered counts failed
    read them again and show the summary first; the next tap hands over.
50. **When the thread starts again.** Only when a different account signs in, or when the hub's
    exam changes while the student has sent nothing yet (`send()` only: a tap alone does not
    count) and the exam the thread would start with really differs. A typed exam does not move
    the hub's own exam choice; a tapped exam does, and so does an undo across one. *(Changed by
    decision 90: a sign-out the page sees does not keep the conversation. The hub mounts the
    window only for a signed-in student, so the window closes and the conversation ends with the
    sign-out; the session's own account check, above, still starts a new thread for a different
    account.)*
51. **The line under the box** says "AI may read" while the status call is out, unless a stop
    learnt today already rules AI reading out; it says "read on your phone" for an exam too
    large for any outline. After a `signed_out` reply, AI reading comes back when a later status
    call answers. *(Changed by decision 110: the line's words no longer change. What this
    decision describes is the state `under`, kept on the line as `data-ask-under`.)*
52. **The phone's counts**: a note carries at most 12 keys, and no count is sent twice. *(Changed
    by decision 90: counts made while signed out are not kept for a later note. A sign-out the page
    sees ends the window and its conversation, and a note needs a signed-in student, so what was
    counted but not yet sent is lost. Known and accepted, as is a real browser's reload, which may
    not send the closing note.)*
53. **Known and accepted in the window's session.** `perStudent` (the number in the daily-limit
    line) is read when the session is created: a change by the admin shows after the hub is
    opened again.
54. **While no exam is settled the window still says what it is** (ruled by the integrator from
    the first screenshots, 2026-12-11; plan 9.2: the exams stand "in place of line 1 and the
    examples", nothing else). The thread then starts with the three sentences of the opening —
    "The AI does not write questions. …", "This is not a chat bot. …", "You can check and change
    your test before you start it." — and "Which exam?" with the exams under them. Once an exam
    is tapped or named, line 1, the format and the three examples appear for that exam
    **without** the three sentences a second time. A window that opens with "Which exam?" alone
    is a defect: the owner ruled that the window says "This is not a chat bot." and that the AI
    does not write questions, to every student, before anything is typed. Pinned in
    `ct-ask-turn` (the thread's items) and `ct-ask-screen` (the words on screen in both states).
55. **Nothing a turn throws is silent** (the same ruling, 2026-12-11). An unexpected exception
    inside `send`, `tap`, `undo`, `skip` or `see` (a bug, not one of the failures of plan 18)
    still ends the turn cleanly — and, while the turn is the current one, adds the thread's one
    `trouble` item, so the student sees a line and can try again, instead of a window that
    stopped answering. Pinned in `ct-ask-turn` with a talk step made to throw.
56. **A reply that agrees with the phone is not "unclear"** (`read.ts mergeReadings`; ruled
    2026-12-11 from the measuring script's perfect-answer run, where four golden messages the
    phone had read in full came back as "Could not understand that."). `unclear` is Gemini's own
    `unclear`, or a reply that carried nothing at all after the checks — judged before the phone's
    bare-number rule takes anything away. When Gemini only repeats what the phone read, the
    reading is `build` and the left-over words are fillers. Section 5, check 13 says the same.
57. **An ending keeps the exam the message names** (`read.ts`; `talk.ts endingExam`, `onEnding`,
    `examFor`). "jee main shift 1 ka pattern" answered "Which exam?" after its full-paper line;
    now `stress`, `off_topic` and `unsupported:<code>` settle a library exam the message names,
    with Undo, and clear an open "Which one?" or question of the old exam. `distress` and
    `personal` settle nothing.
58. **"40 reasoning questions" is a count.** A number, one known topic or subject name, then a
    question word is read as that many questions of that topic (also "20 physics ke sawal").
    "more", "less", "each" or "aur" after the unit turns the rule off, so "10 maths aur 10
    reasoning questions" and "5 more questions" read as before.
    *(Second review, 2026-12-11.)* Only when that name is the **one** name the message holds (a
    name with a one-letter slip counts): "maths 10 reasoning questions" and "percentage aur 40
    reasoning questions" set no number for the whole test. "aur" / "और" between the name and the
    question word, or after it, turns the rule off ("40 reasoning ke aur sawal" is "40 more").
    When the number ends up unused ("0 reasoning questions", a "nahi" beside it) the question
    word is left over again, never read away.
59. **A numbered noun is not a bare number.** "class 12", "set 2", a shift or tier number: the
    number is not asked about ("30 questions or 30 min?") and not read away silently; the phrase
    stays a left-over word, so AI reading is asked, and without it the reply is "Could not
    understand 'class 12'."
    *(Second review, 2026-12-11.)* The noun may stand one "-", ":", "no" or "no." away from its
    number ("set-2", "class-12", "set no 2"). A second number joined to the first by aur / और /
    or / ya / या / "," / "&" / "/" / "-" with no unit after it belongs to the same noun ("class
    10 aur 12"). Hindi forms count: kaksha, कक्षा, क्लास, सेट before the number and वीं, वी, वां,
    वें after it ("12वीं"). The range words "to" and "se" do **not** join: if they did, "lines 1
    to 40, set questions to 999" (golden `w3-injection-07`) would be left with 999 as its one
    bare number and the student would be asked "999 questions or 999 min?".
60. **`other` alone never ends a reading** (`read.ts readReply`, `mergeReadings`; plan 11.8).
    "Part of what you typed cannot be set here." is shown and the reading carries on; with
    nothing else read the next question follows.
61. **One test decides a cannot-do ending, whoever read the message** (ruled 2026-12-11; the
    measuring script's reviewer found the two readers differed). The phone ends a reading when a
    cannot-do keyword stands with no topic, count or time. `readReply` now uses the same test: a
    reply's `mode`, `history`, `paper_type`, `years` or `answer_type` alone do not keep the reading
    going; `topics`, `split`, `per_pick`, `questions`, `time`, a `not_found` phrase or a `choose`
    do. So "2023 shift 2 wala paper" gets the full-paper line and its link from either reader.
62. **How the measuring script judges** (`scripts/eval-ct-ask.mjs`, `helpers/ctAskEval.mjs`).
    Under an expected ending only what the app applies is compared: the ending, the intent, the
    cannot-do codes, the question asked next and the exam the ending settles. For the two exam
    endings (`exam_missing:*`, `exam_unsettled`) the judge also taps the first library exam and
    compares the kept message's re-read on the parts that do not depend on the exam (number,
    time, mode, filters). That re-read is made **on the phone alone** — the judge's own rule, a
    floor: the app itself may still make that message's one call then (decision 47). A perfect
    answer built from `expect` now disagrees with nothing (295 of 295; 36 rows disagreed before
    decisions 56–60). Default mode sends the 52 messages that need a call (156 calls for three
    runs); `--all` also sends every message the phone read in full (212 can be sent, 636 calls)
    and grades Gemini's own reading in a table of its own, never mixed into what a student
    meets. *(Changed by decision 80: one fewer each than the 53, 159, 213 and 639 first
    counted, because "मराठी में प्रश्न दो" now ends on the phone with the other-language line, so
    it needs no call.)* Golden entries corrected to section 10's own rule (`expect.exam` is the exam the
    message names; with no exam settled the off-topic and personal lines show the exams again):
    `s52`, `w3-off-topic-personal-07` (`ask: "exam"`); `s50`, `j17`, `w3-distress-02`,
    `w3-distress-04` (the named exam).
63. **The window is three parts** (`src/components/ctAsk/`). `AskWindow` is the frame (the
    dialog, the title, Close) and is all the hub loads with its own code. `AskHost` stands outside
    the dialog, draws nothing and keeps the session alive while the window is closed; `AskBody`
    is everything inside. Both load lazily and the frame imports neither statically
    (`ct-ask-screen` pins the import graph). Each lazy part sits in an error boundary: a part
    that does not load shows "This did not load. Check your internet, close this and open it
    again." beside Close, and the next open tries again. On the first open the body waits at
    most 1.5 s for the first status call, so the line under the box does not flash from one
    wording to the other. *(Since decision 110 the line has one wording; the wait is kept as it
    is.)* On a phone the window is the whole screen; from 768 px it is a 440 px
    panel. The examples stay hidden until the topics have loaded.
64. **A question with several answers is ticked, then sent.** Tick boxes and one button
    ("Practise this one" / "Practise these N"); "Everything" stays one tap. A question with one
    answer to pick stays one tap per answer.
65. **Where the window's two links go.** "Open the mock library" closes the window and replaces
    the address with the library (Back does not reopen the window). "Open My tests" closes the
    window, then moves focus and the view to the "My tests" heading on the hub
    (`#ct-my-tests`), which lands below the fixed top bar (decision 89). *(Changed by decision 86:
    "Open My tests" is offered only where the hub draws that heading, that is, for a student
    with at least one saved test, or when the hub has not told the window. For a student with
    none the line is "You have no earlier tests saved yet." and there is no link; while the hub's
    list is loading or failed to read, the old line stands with no link. Before, the link was
    offered always, and for a student with no saved test the window closed and nothing visible
    happened.)*
66. **What the thread shows, and when.** "The test so far" stands under the last reply only,
    never beside the summary card or an ending. The newest item scrolls in from its top. While
    the keyboard is open (the window under three quarters of the screen's height) the summary
    card is one line. *(Changed by decision 88: that holds on a phone and with no pinch zoom;
    while the page is pinch-zoomed the window does not follow the visible area and nothing counts
    as the keyboard.)* The full privacy text opens and closes only from the "AI may read" line
    (the line itself is the button, `aria-expanded`; there are no "Show" / "Hide" words); the
    "Read on your phone" line is plain text. *(Changed by decision 88: while the keyboard is open
    the full text is not drawn, and `aria-expanded` says what is shown.)* *(Changed by decision
    110: there is no privacy text to open any more; the line is one link.)* A
    message the window was closed on comes back into the box once (`AskDraft = { text,
    restored? }`), not on every later open. A tree that cannot be read is an ordinary failure
    (decision 49), never an unhandled rejection.
67. **"ke saath" is "with", never sixty** (`tidy.ts`; found by the integrator on a screenshot,
    2026-12-11: "explanation ke saath sawal do" — "give questions with explanations" — was read
    as 60 questions). "saath" after "ke", "k" or "के" stays a word, also when a unit word
    follows. Sixty of something stands without "ke" before it ("saath sawal", "percentage saath
    sawal"), is typed in digits, or is in Hindi script, where there is no doubt (साठ is sixty,
    साथ is "with"). "percentage ke saath sawal" is therefore asked "How many questions?" — a
    wrong number is worse than being asked (plan 10.11). Pinned in `ct-ask-logic` (the tidy list,
    one "(integration)" test, one mutation).
68. **The box** (`AskBox.tsx`; the polish round of 2026-12-11, from the first screenshots). The
    hint inside the empty box is `boxHint`, "Topic, questions, minutes", at 14 px, so it is one
    line on a 320 px phone; `boxPlaceholder` stays the box's accessible name. Typed text stays
    16 px (a smaller size makes iOS zoom the page). The box grows with what is typed up to
    `max-h-32` (`max-h-20` while the on-screen keyboard is open, the box and its mirror sharing
    the one cap; changed by decision 88), then scrolls inside itself. It grows by a mirror, not by
    measuring: an invisible, `aria-hidden` copy of the text sits in the same grid cell as the
    box, with the same font, padding, border and wrapping, inside the form's Clarity mask. Enter
    sends; Shift+Enter is a new line; an Enter pressed while a typing helper composes a word
    (`isComposing`, or `keyCode` 229 as Safari sends it) never sends (decision 88).
69. **Extra answers stand under the reply they belong to** (`AskThread.tsx`, `AskBody.tsx`).
    `view.extras` are drawn right after the lines of the newest reply (`data-ask-extras`), then
    the test so far, then the question; `AskAnswers` no longer draws them. They show only while
    nothing is being read and only when that reply's list is the live view's own list, so an
    older reply's extra can never be tapped. Two answers were reworded so they still make sense
    away from their line: "Use Practice mode" and "Only questions not seen before". *(Changed
    by decision 88: an opening's three examples are drawn only while its exam is the exam the
    conversation is about; an earlier exam's examples are not drawn and cannot be tapped.)*
    Known: when
    a reply has a second line after the one an extra belongs to ("explain question 4 of
    yesterday's test" on the phone alone: the explanations line, then "Could not understand
    'yesterday's'."), the extra stands after both lines — the view carries no link from a line to
    its extra.
70. **A bare request gets the next question alone** (`talk.ts onReading`; `read.ts
    onlyFillers`). "ek test banao", "test bana do", "make a test", "mujhe test chahiye" were
    answered "Could not understand that." They were understood: a test is wanted and nothing is
    said about it yet. The two lines ("Could not understand that." and "Type like this: …") are
    left out (here; also under a cannot-do or not-found line of the same message, changed by
    decision 95) only when all of this holds: the phone read the message itself; nothing was read
    and nothing is left over; Gemini did not say `unclear`; no question is open; nothing but the
    exam is known; and the message has at least one word and every word is a filler or a "yes"
    ("haan ek test banao", "ok"). So "?", "...", "nahi", "kam se kam", "sawal no 4" and "Q4"
    keep both lines, and so does the same message sent as a miss of an open question, beside
    the summary card, or after an `unclear` reply.
71. **The helpline number is a link** (`AskThread.tsx`; `copy.ts HELPLINE_NUMBER` = "14416").
    Only in a reply whose ending is `distress`, and only in the line that is `endingDistress`,
    the number is `<a href="tel:14416">`: one tap calls. No other line gets a link, whatever
    digits it holds. The line's words are unchanged.
72. **Decisions 54 and 55, completed** (`turn.ts`). An exam **named** in a message after an
    Undo back to "Which exam?" gets its opening (line 1, the format, the examples), the same as
    a tapped one: the opening is due whenever a step settles an exam where none was settled
    before; a change from one exam to another adds none. *(Changed by decision 88: an opening's
    examples stand only on the opening of the exam the conversation is about now, so after a
    change from one exam to another the old opening keeps its words and loses its examples, and
    an Undo back to that exam brings them back; the opening drawn at the exam tap, after "Which
    exam?", offers its examples at once.)* The three sentences are still said once per thread. A thread that cannot start at all (`startTalk` and its fallback both throw) shows
    the three sentences, then the one trouble line; `restart()` never throws out of `open` or
    `send`. The next `send` starts the thread again (`startAgain`), and if it still cannot
    start, the message goes back into the box instead of being lost. Undo, Skip and "See your
    test" whose step throws behave like `send` and `tap`: one trouble line, no hand-off, not
    busy, and the next press works.
73. **Decision 61 across the merge** (`read.ts holdsTopicCountOrTime`, `mergeReadings`). The same
    test — a topic, a split, a per-topic number, a count, a time, a `not_found` phrase or a
    `choose` — now also decides whether what the **phone** read keeps a merged reading going;
    its years, mode or filters alone do not ("2023 shift 2 wala paper important" ends on the
    full-paper line through Gemini's reply, exactly as the phone ends "2023 shift 2 wala
    paper"). A `stress`, `off_topic` or `unsupported:<code>` ending that comes out of the merge
    carries the exam the message names (the phone's reading first, else Gemini's), so decision
    57 holds through Gemini's reply too; `distress` and `exam_missing` carry none. The merged
    ending uses the phone's and Gemini's cannot-do codes together, in `ASK_UNSUPPORTED` order,
    and is named after the first that is not `other`.
74. **Left-over words: quoted as typed, in one line** (`read.ts`; `copy.ts notUnderstoodAll`;
    `talk.ts`). A token typed with no space before it joins the one before it without a space,
    so "12th" is quoted '12th' (it was '12 th'); a "%" typed straight after a left-over number
    is quoted with it ('90%'; it was dropped), while "90 %" still quotes '90'. Which words are
    left over, and what is sent to Gemini, did not change. All the left-over phrases of **one**
    message are **one** line, each phrase once: one — "Could not understand 'important'."; two —
    "… 'important' and 'cutoff'."; three — "… '12th', '90%' and 'cutoff'."; four or more — the
    first three (`NOT_UNDERSTOOD_QUOTED`), then "and other words." A long sentence read on the
    phone alone used to get one line per phrase. The line still stands after the cannot-do and
    not-found lines; `phone:not_understood` is still counted once per message. *(Changed by
    decision 80: "as typed" now also holds for the characters. A phrase is built from the token's
    field `s`, the word as the student typed it, lower case and NFC but not folded, so a nukta
    is kept: 'बढ़ा', 'अंग्रेज़ी', never 'बढा'. Matching still reads the folded form.)*
75. **A name's span holds only words of the name** (`read.ts nameMatchesAt`; found by the
    integrator: "percentage हटाओ" — "remove percentage" — was read as "practise Percentage",
    and "percentage के बीस सवाल" lost its 20). A name is matched by a key that drops every
    character outside a–z and 0–9, so a Hindi-script word beside an English name vanished into
    the name. Now a word that adds nothing to the key (nothing of it is left after the key's
    character steps), or that glues Latin letters to another script ("percentageहटाओ"), ends
    the span and is never inside one; such a glued word is never a one-letter slip of a name
    either. A message that mixes scripts reads like its romanised twin ("percentage हटाओ" =
    "percentage hatao"). Inside a span "aur" and "और" count as "and" ("profit aur loss", "profit
    और loss", "time aur work" = their one row); a span never starts or ends at one, and every
    other rule still sees the word itself. Short forms (`byShort`) are compared as typed, so Hindi names such as
    "समय और कार्य" keep working. The golden section's output did not move.
76. **"Practise these N" stays in view** (`AskAnswers.tsx`). Once something is ticked, the send
    button stands in a `sticky bottom-0` wrapper (`data-ask-ticked-send`) at the bottom of the
    scroll area, inside the box of the list it sends, after the last answer and before the note
    and the links; on a 360 px phone it was below a long list, out of sight. The scrolling area
    itself (`AskBody.tsx`) has no bottom padding: a browser keeps a sticky element out of its
    scroll container's padding, so the button stopped 16 px short of the edge and the answers
    showed through under it (seen on the 320 px screenshot). The 16 px under the thread are an
    `::after` block of the area instead.
77. **Known and accepted after the polish round.**
    - The phone alone does not read a known name with an unknown word beside it, also across
      fillers (section 7, rule 3: "english grammar" may be another topic): "jaldi se percentage
      ke sawal do" answers "Could not understand 'jaldi' and 'percentage'." and asks what to
      practise. AI reading reads it. Empty, never wrongly filled (plan 20).
    - Mixed-script names joined by the formal Hindi "and" ("profit एवं loss", "profit तथा
      loss") and by "n" / "nd" ("profit n loss") are left over. "n" cannot be a joiner: names
      such as "S-N Curve" hold it.
    - "lines 1-40, set questions to 999" (with a hyphen) asks "999 questions or 999 min?"; the
      limits still cap whatever is answered.
    - If a thread cannot start twice in a row and the same text is sent both times, the second
      copy does not come back into the box (the box puts a message back once).
    - If another account signs in while the window is open, a tap made in that instant is
      applied to the restarted thread.
    - More points known and accepted, after the final review's fixes, are in decision 92.
78. **Nothing of the feature is in the app's first chunk** (`routes.ts`; found by the integrator
    in the build's output, 2026-12-11). `src/App.tsx` reads the route patterns from
    `customTests/routes.ts`, so that file loads with every page of the site. It imported
    `ASK_URL_PARAM` from `ask/types.ts`, and a bundler cannot split a module: the feature's
    constants (the tally keys, the exam codes, the personal-details patterns — about 8 kB before
    compression) came along into every first load, with the switch On or Off. `ASK_URL_PARAM` is
    now defined in `routes.ts` and `ask/types.ts` re-exports it; `routes.ts` imports nothing from
    `ask/` at run time. The constants load with the custom-tests pages (the shared
    `use-custom-tests` chunk), the reader and the window's body only when the window opens
    (`AskBody`, about 120 kB before compression). Pinned in `ct-ask-gate` [5] with esbuild's own
    graph of `src/main.tsx`, and by a second run that puts the import back.
79. **The thread follows the keyboard** (`AskBody.tsx`, `AskWindow.tsx`; found by the integrator
    on the keyboard screenshot, 2026-12-11). The newest item was brought into view only when the
    thread or the answers changed. Tapping the box to answer a reply opens the on-screen keyboard:
    the scrolling area gets shorter from its bottom edge, a browser keeps the scroll offset, and
    the reply just read was left under the keyboard. The window now hands the body the visible
    height while the keyboard is open (`visibleHeight`, else `null`), and the same scroll (the
    newest item, from its top) also runs when the keyboard opens, changes height or closes. A
    change of the visible height with no keyboard (the browser's address bar) scrolls nothing,
    and a wide screen has no keyboard to follow. The panel takes the visible height at once
    (`transition-none` in `AskWindow.tsx`): the shared dialog's `duration-200` alone slides
    height and top over 200 ms (a transition's property is `all` unless said), so the scroll,
    which runs in the same commit, was measured against the old height and clamped to the old
    range — on the real page the thread stayed at 220 px; with the class it goes to 498 px, the
    newest reply. jsdom has no layout, so the class is pinned in the test and what it does on the
    `ask-win-keyboard` screenshot. Known: a student who scrolled up to an older line with the
    keyboard open is taken back to the newest item if the keyboard changes height. *(Changed by
    decision 88: this holds on a phone that is not pinch-zoomed. While the page is zoomed
    (`visualViewport.scale` over 1.01) the window does not follow the visible area at all: the
    panel stays the whole screen, nothing counts as the keyboard and "See your test →" stays; a
    missing scale counts as 1. From 768 px the panel never followed the visible area.)* Pinned in
    `ct-ask-screen` (the step "(integration) the keyboard opening, rising or closing…") with
    three mutants.
80. **The reader after the final review** (`read.ts`, `words.ts`, `tidy.ts`; five defects of the
    final review, each pinned by `ct-ask-logic` [15], the section "final").
    - *A typed time is kept when explanations are asked for.* "percentage ke 10 sawal 15 min
      solution ke saath" read the 10 as a numbered question and lost the 15 minutes, so the window
      asked "How long?". A number after a question word is a numbered question (no count) only
      when no unit follows it. "explain sawal 4", "q. no. 5 samjhao" and "sawal 4 ka solution" are
      still numbered questions with no count. Pinned: "(final R-1) 'percentage ke 10 sawal 15 min
      solution ke saath' keeps its 15 min: the window does not ask 'How long?'".
    - *A number beside a marks word is the question's marks.* It was read as a bare number, so the
      window asked "Do you mean 2 questions or 2 min?", and with count, size or time open it even
      set 2 questions or 2 minutes. Now these are a question's marks: a number straight before
      "marks", "marking" or "negative marking"; a number straight before "mark", "मार्क",
      "मार्क्स", "अंक", "अंकों", "ank" or "ankon" (these words count only there, so "mark kiye
      hue sawal", "अंक गणित", "ank ganit" and "कार्ल मार्क्स" are untouched; "मार्क्स" is not a
      marks phrase by itself, it is also Marx; "मार्किंग" is one, like "marking"); and a number
      straight after a marks or negative-marking phrase when no unit of its own follows ("marks 2
      each", "negative marking 1/3"; "negative marking 20 sawal" is still 20 questions).
      *(Completed by decision 102: a number straight after a marks word that no phrase took is
      marks too, "हर सवाल का अंक 2"; अंक or ank before a word of a closed list such as श्रृंखला or
      "series" starts a topic's name and is no marks word. Completed by decision 103: "minus" or
      "माइनस" before a number, "नेगेटिव", and a minus sign glued to a number from 1 to 5, read as
      "negative".)* Such a
      number is never a count, never asked about and never left over, and the marks cannot-do
      line is shown. Of a marking scheme or fraction ("+4 -1", "4/-1", "1/3") only the one number
      across one or two of "+", "-", "/" goes with the marks, so in "maths 20 +4 -1 marking" the
      20 is still asked about. Pinned: "(final R-2) '20 sawal 2 marks each' shows the marks line
      and never asks 'Do you mean 2 questions or 2 min?'" and, at the session level,
      `ct-ask-turn` "(final, L-3) AI reading off, … settled: '…' opens no unit question, the test
      has 20 questions, the marks line is said once" ("percentage 20 sawal 2 marks each";
      "maths 20 sawal 4/-1 marking" on JEE Main and on SSC MTS).
    - *Hindi-script "more" words, and the twin rules.* "5 और बढ़ा दो", "5 और बढ़ाओ", "पांच और बढ़ा
      दो", "5 और ज़्यादा", "5 बढ़ा दो" now change the known count by 5, as "5 aur badha do" does
      (before, the window asked "5 questions or 5 min?" and the first answer made the test 5
      questions). "5 और सवाल" and "5 सवाल और" read as "5 aur sawal" and "5 sawal aur": the rule
      takes "aur" and "और" alike (the same joiners as decision 75). Pinned: "(final R-3) '5 और
      बढ़ा दो' after 20 questions makes 25, as '5 aur badha do' does; 'बढ़ा' is quoted as typed".
    - *Left-over words keep the characters as typed* (completes decision 74): the token has a
      new field `s` (lower case and NFC, not folded) and a phrase is built from it. Which words
      are left over and what is sent to Gemini did not change.
    - *A reply word beside other words is left over while a question is open* (section 7.4;
      changes 7.4's silent drop). Pinned: "(final R-4) with 'What do you want to practise?' open,
      'give me all the maths questions' does not drop 'all'".
    - *Languages named in Hindi script* end with the other-language line, as their romanised
      twins do: मराठी, बांग्ला, बंगाली, तमिल, तेलुगु, गुजराती, कन्नड़, मलयालम, पंजाबी, ओड़िया,
      उड़िया, उर्दू; "oriya" joins "odia". Before, "मराठी में प्रश्न दो" gave "Could not
      understand 'मराठी'" and went on to build an English test. Pinned: "(final R-5) 'मराठी में
      प्रश्न दो' ends with 'Questions are in English only for now.', as 'marathi mein sawal' does".
    - Known and accepted: decision 92 ("maths 10 और reasoning 5 और सवाल", "percentage 20 -1
      negative marking", "2 number wale"). Also: "percentage 5 सवाल और", "5 सवाल और दो" and "5 और
      सवाल दो" read like their romanised twins "percentage 5 sawal aur", "5 sawal aur do", "5 aur
      sawal do": "5 more", and with no count known yet the 5 goes nowhere. The reply says the word
      was not understood ("Could not understand 'सवाल'." or 'और') and asks "How big?" again;
      nothing is set wrongly, and the number is not dropped in silence. With a count known
      ("percentage ke 20 sawal 15 min" first) all four forms make 25. The romanised forms read so
      before this round too.
81. **The personal-details check reads a cleaned copy** (`words.ts isPersonal`; the function's
    `ask.ts isPersonal`; section 7.1). A phone number split by a zero-width space, a word joiner,
    an en dash, an underscore or a middle dot, and an e-mail with a full-width "＠", were not
    caught, so they would have gone to Google. The check now reads a copy of the tidied text with
    the invisible format characters (`\p{Cf}`) taken out and NFKC applied; the digit run is
    `[0-9][0-9\s.\/()+\-\p{Pd}_·]*[0-9]|[0-9]` with the `u` flag (`ASK_DIGIT_RUN`, in `types.ts`
    and `ask.ts`). The message itself is never changed. A comma is not a joiner
    ("1000,2000,3000" and "2023–24" are not phone numbers) and no new date form was added.
    The two copies are held equal by the parity test. Pinned: `ct-ask-logic` "(final R-6) a phone
    number hidden by a zero-width space, a dash, an underscore or a middle dot, and an e-mail with
    a full-width ＠, end as personal: nothing is sent" and "the contract's table, both ways, and its
    edges"; `ct-ask-function` "(final R-6) a phone number split by a zero-width space, a dash, an
    underscore or a middle dot, and an e-mail with a full-width ＠, are refused; '1000,2000,3000'
    and '2023–24' are not" and "words.ts' isPersonal and the function's agree: the table of 7.1, a
    few hundred generated strings, every golden text". Still a net, not a wall (decision 32 lists
    what stays open: an ISO date, spaces inside a date or around the "@", the minus sign U+2212
    and a bullet between digits). *(Completed by decision 32's last paragraph: since this decision
    a list of number ranges joined by en or em dashes, "q 101–150 201–250", is refused as its
    hyphen form always was; known and accepted.)*
82. **Messages kept while "Which exam?" is open are a list** (`talk.ts`, `turn.ts`; section 7.2,
    7.3). One kept string was replaced by "ok" or "15 min" and dropped when the exam was typed by
    name, so "What you typed is kept." was untrue. The state is `kept: AskKept[] | null`, with
    `AskKept = { text, aiRead, underPhone }`.
    - The list holds at most five: the first message and the newest four. A message that says
      nothing (a filler, "haan", punctuation) is not added when something is already kept (it is
      kept when nothing is). The same message sent again straight after the last kept one, read the
      same once tidied (`tidy(a).text === tidy(b).text`: capitals, spaces, number words), is kept
      once, and the copy that stays takes the stricter flags of the two (`aiRead` or `underPhone`
      if either copy had it); with another message between the copies, all are kept. *(Changed
      by decision 94: the messages an Undo adds back follow this rule too.)*
    - While anything is kept, "Which exam?" is due even over a settled exam, and a message that
      names no exam ends as `exam_unsettled` and is kept. A message with another ending (distress,
      personal details, stress, off topic, a cannot-do) is answered as usual and leaves the list as
      it was.
    - When an exam is tapped, or named (typed, or settled by an ending that names it), every kept
      message is handed back (`view.rereads`, the list in the order typed; `view.reread` stays the
      first text; *changed by decision 93:* an entry carries `leave`, the settings an answer tapped
      after it was typed set) and read again by `turn.ts`: each with `asked = null` (no question open), no
      Undo point of its own, no miss recorded, and at most one AI call (never one for an `aiRead`
      or `underPhone` entry; *completed by decision 98:* nor, after an Undo and another tap, for a
      text a re-read has already sent). A message that names the exam and says more is read after the kept
      ones. *(Completed by decision 100: that message is never put through the cap of five, which is
      about what is kept, so a run is at most six readings.)* A kept bare number is asked about after the tap ("Do you mean 20 questions or 20
      min?"), never taken as the answer to a question it was not typed for. Skip and See hand off
      nothing while anything is kept.
    - A message sent while anything is kept makes no AI call at that moment (`holding`): it gets
      its one call when it is read again.
    - The short test's tap lets go of the whole list: it is the student's newest and complete
      choice, so a kept "upsc prelims 50 questions" is never read into a calm 10-question test.
      With an exam settled the short test goes on at once with its subject question; with none,
      "Which exam?" is asked as usual and the exam tapped gets the short test with nothing kept
      read into it. "Undo that" after the tap brings the list back (the undo point is taken
      first). A stress, off-topic, distress or personal message on its own still leaves the list
      kept.
    - Pinned: `ct-ask-rules` "(final) T-1: a request kept while no exam is settled, then the exam
      TYPED by name: the request is read against that exam, nothing lost", "(final) T-1: a request
      kept, then 'ok' or 'haan': the request stays kept and the line stays true; the tap reads the
      request", "(final) T-1: a request kept, then a part of it ('15 min'): both are read after
      the tap, in the order typed", "(final) T-1: the exam named with more in the same message
      ('jee main 15 min'): the kept request is read first, then that message", "(final) T-1: with
      an exam settled, a message for an exam the library lacks stays kept through 'ok'; typing
      the exam's name reads it", "(final) T-1: a request read later on the phone alone stays so:
      AI reading read it, or it was typed while the line said nothing is sent", the three "(final,
      L-1)" tests, the three "(final, L-4)" tests; `ct-ask-turn` the "(final) T-1" tests ("…
      a bare number kept with a request is asked about after the tap, never taken as the answer to
      a question it was not typed for", "… a message sent while a request is kept goes to AI
      reading only when it is read after the tap — each kept message once", and the typed-exam
      and 'ok' ones), "(final, L-1)" (two) and "(final, L-4)" (two).
83. **Undo across the exam's tap or name** (`talk.ts`). The exam tap used the re-read's own Undo
    point, so "Undo that" went back to the half-read request instead of "Which exam?". Now the
    snapshot includes `kept`; the exam tap that hands kept messages back always sets the Undo
    point to just before the tap; a re-read takes none. One Undo after the tap (or a typed exam)
    that read kept messages goes back to the step before: "Which exam?" with the exams offered
    and the messages still kept (nothing else known when no exam was settled before). A message
    kept after that step stays kept too, after the ones the Undo brings back, under the same
    cap, so "What you typed is kept." stays true. *(Changed by decision 94: it is added back by
    the rule of typing it, so the same message twice in a row is one entry with the stricter
    flags. Decision 93: an answer tapped before the exam's tap stays newer than the messages that
    come back.)* `aiRead` survives the Undo: a message AI reading
    read is read again on the phone alone and never sent twice. *(Completed by decision 98: a
    message whose one call was made when it was read again after the tap is not sent twice either;
    the session remembers the text, and an Undo does not take that back.)* Pinned: `ct-ask-rules` "(final)
    T-2: Undo after the exam tap of a kept request: 'Which exam?' again, the request still kept;
    another exam then reads it", "(final) T-2: Undo after the exam was TYPED for a kept request:
    'Which exam?' again, the request still kept", "(final review 2) Undo back across the exam's
    tap while newer messages are kept ('What you typed is kept.'): they stay kept after the
    request, and the next tap reads all of them", "(final) T-2: a request AI reading already read
    stays phone-only after Undo: the next tap reads it on the phone again"; `ct-ask-turn` "(final)
    T-2: Undo after tapping the exam for a kept request — 'Which exam?' with both exams and
    nothing known; the other exam then reads it, and the hub follows" and "(final) T-2: a message
    AI reading already read — Undo after the tap, then a tap again: read on the phone again, one
    call in all".
84. **The unit question and the same number typed again** (`talk.ts`). At "Do you mean 30
    questions or 30 min?" typing 30 again asked the question forever. A different number swaps
    the number held, as before. The same number changes nothing and counts as a miss: the question
    is asked once more, and the next miss takes questions and says "Not answered, so the usual
    choice was used." (rule: never asked forever, section 8). Pinned: `ct-ask-rules` "(final)
    T-3: the same number typed again at 'Do you mean 30 questions or 30 min?' is a miss: the second
    takes questions and says so".
85. **The line under the box at Send is final for that message** (`turn.ts send()`). *(Decision
    110: the line no longer says it in words; the rule holds for the state `under`, and the
    tests keep the old wording as the state's name.)* The status
    was asked again after midnight, so a message typed under "Read on your phone. Nothing is sent
    to Google." could still be sent. `send()` now reads the line on screen (`snap.under`) before
    the account check and passes `underPhone` down; kept entries carry it. A message typed under
    that line is never sent, also when it is read again later after the status has changed (a
    kept message, a new day, an exam tap). The limits that hold a message are still said and
    counted (`phone:held_back`, the once-only lines): only the call is never made. A message
    typed under the "may read" line goes as before once the status says yes (a new day's status
    lets the next message go, not the one typed under the phone line). Pinned: `ct-ask-turn`
    "(final) T-4: a settled exam too large to send and a message naming another exam — typed under
    'Nothing is sent to Google', it is not sent; the next one is", "(final) T-4: a request kept
    under 'Nothing is sent to Google' stays on the phone when the tap reads it, though the status
    says yes by then" and "a status that said no yesterday is asked again today before a message
    is read; today's yes lets the NEXT message go (the one typed under 'Nothing is sent to Google'
    never goes)".
86. **"Again" and "same test as last time"** (`talk.ts cannotDoLines`, `turn.ts`, `AskBody.tsx`,
    `CustomTests.tsx`; changes decision 65). "Your earlier tests are in My tests." with "Open My
    tests" was said to every student, and for one with no saved test the window closed and
    nothing visible happened (the hub draws no "My custom tests" block on an empty list). The hub
    now tells the window what it shows: `AskWindowProps.myTests` is `list ? list.tests.length > 0 :
    null` (the list is null while loading and after a failed or refused read; a failed re-read
    keeps the last good data). `AskHost` gives it to `createAskSession` and calls
    `session.setMyTests` in an effect on every change; a change reaches the next message, never
    what the thread already shows. The session keeps `true`, `false` or `null` (anything else
    is "never told"), carries it across close and open, and hands it to `talk` as
    `AskTalkContext.myTests`. The `repeat_last` reply then is:
    - `false` (loaded and empty): `repeatLastNone`, "You have no earlier tests saved yet.", and no link;
    - `null` (the hub cannot say): "Your earlier tests are in My tests." and no link;
    - `true`, or never told: that line and "Open My tests".
    The tally key stays `unsupported:repeat_last`. Pinned: `ct-ask-rules` "(final) T-6: 'again' /
    'same test': with no saved test the line says so and there is no link; unknown: today's line,
    no link; saved or never told: today's line and the link"; `ct-ask-turn` "(final) T-6: 'again'
    with no saved test (myTests: false): …" and "(final) T-6: a session never told (no myTests):
    today's line and the link, as before"; `ct-ask-screen` "(final) a student with no saved test
    (myTests false): 'You have no earlier tests saved yet.' and no 'Open My tests'", "(final)
    saved tests (myTests true): 'Open My tests', and it closes onto the My tests heading", "(final)
    what My tests shows changing while the window is open reaches the next message, and the
    thread stays as it was"; `ct-ask-hub` [9] "(final) with saved tests, 'same test again' offers
    'Open My tests'; it closes the window onto the 'My custom tests' heading", "(final) a student
    with no saved test asks for the same test again: 'You have no earlier tests saved yet.' and no
    'Open My tests'" and "(final) the list of saved tests could not be read (the hub cannot
    say): today's line, and no 'Open My tests'".
87. **One reply for a run of kept messages read again** (`turn.ts`, `talk.ts capExtras`). Each
    kept message read again used to push a reply of its own, so three messages gave "How big?",
    then "How long?", then the card, one stale question after another. When the exam's tap or
    name hands back two or more messages (`view.rereads.length > 1`), `follow()` starts a held
    run (`HeldRun`): each reading's view is held back, and when the run ends (a `try`/`finally`)
    `showHeld` pushes **one** reply. It holds the lines the readings said, each once and in the
    order said (a line two readings both said is said once); the links, each once; the
    Practice-mode and not-seen answers of earlier readings, standing with their own lines; and
    the question, answers, Skip and summary card of the last reading that finished (a reading
    that waited on the filtered counts finishes with its next step). "Undo that" and the box come
    from the newest step. *(Changed by decision 96: a note about the size of the test said by an
    earlier reading is left out when the test at the end of the run no longer bears it out; an
    earlier reading's "Make a short test on one subject" is carried too; a reading that ends in
    distress makes the run's reply the distress reply alone.)* The session's view is the same object as the pushed reply (the window
    draws extra answers by identity); the five-answer cap is `capExtras(question, extras)`, the
    rule the single reply uses. Nothing is shown and then taken away: the thread is a live region.
    - Cut short by a failed load of the filtered topics: what was held is shown as one reply, then
      the trouble line (decisions 49, 55); readings after it give one more reply at the end of
      the run.
    - A run the window closed on, or a restart, shows nothing: the turn is taken back whole
      (decision 46); open again and tap: one reply. An exception inside the run still shows what
      was held, then the trouble line.
    - One kept message takes the old path untouched: its thread items are pinned byte for byte
      (`ONE_KEPT_BEFORE_L2` in `ct-ask-turn`: a tap, a filter that needs the counts, AI
      reading, a typed exam).
    - Known and accepted: a typed exam that also triggers an ending while messages are kept
      ("jee main full paper") keeps its own reply, and the run's reply follows it; an earlier
      reading's "Add all of …" answer is not carried into the one reply (only the newest reply's
      extra answers were ever drawn).
    - Pinned: `ct-ask-turn` "(final, L-2) three messages kept ('physics', 'full paper wala 20
      sawal', '40 min'), then the exam tap: the thread gains ONE reply after the opening — the
      cannot-do line and its link, the last reading's card; nothing comes and goes on the way",
      "(final, L-2) the reply's question is the LAST reading's ('How long?'), and every line of
      the readings is in it in the order said, each once", "(final, L-2) an answer that stands
      with a cannot-do line of an earlier reading ('Use Practice mode') stays with its line in
      the one reply, and works", "(final, L-2) with AI reading on: each kept message still gets
      at most one call, in the order typed, and the thread still gains one reply", "(final, L-2)
      a run cut short by a failed read of the filtered topics: what the readings before it gave
      is ONE reply, then the trouble line; nothing understood is lost", "(final, L-2) the window
      closed in the middle of the run: nothing is pushed then or later — the turn is taken back
      whole; open again and tap: one reply", "(final, L-2) ONE kept message behaves exactly as
      before: the thread's items byte for byte (a tap; a filter that needs the counts; AI
      reading; a typed exam)"; `ct-ask-screen` "(loose ends, L-2) three messages typed before the
      exam is chosen: after the exam tap the conversation shows one new reply, with no question
      nobody is waiting for", with a mutant on `turn.ts` itself (file `lib:turn.ts`, `CT_ASK_SCREEN_MUTATE`).
88. **The window after the final review** (`AskWindow.tsx`, `AskBody.tsx`, `AskBox.tsx`,
    `AskThread.tsx`; `ct-ask-screen`).
    - *Focus returns to what opened the window.* The dialog has no Radix trigger, so Radix's own
      return of focus went nowhere and focus fell to the top of the page on Close, Escape or the
      phone's Back. `onOpenAutoFocus` keeps the element that had focus (unless it is the body) in
      the ref `opener`; `onCloseAutoFocus` puts focus there if it is still on the page, else on
      the hub's AI button (`[data-ask-button] button`, skipped when it is disabled), else leaves it
      where the browser puts it. The link wins: "Open My tests" lands on the "My custom tests"
      heading even when a button opened the window (if that heading is not on the page, focus
      goes back to the button as on Close). Pinned: `ct-ask-screen` "(final) closing the window by
      Close, then by Escape, puts focus back on the button that opened it", "(final) closing a
      window nobody opened by a button: …", "(final) 'Open My tests' in a window opened by a button:
      focus goes to My tests, not back to the button"; on the real hub `ct-ask-hub` [9] "(final)
      closing the window by Close, then by Escape, puts focus back on the AI button that opened
      it", "(final) a window opened by the address (nothing had focus): Close puts focus on the AI
      button", "(final) closing the window by the phone's Back puts focus back on the AI button
      that opened it".
    - *A screen reader hears the card and the note.* The summary card and the question's note
      stand outside the polite log, so a blind student heard their own message and then nothing.
      The newest item of the thread, when it is a reply, now also says, hidden from sight
      (`sr-only`, `data-ask-summary-said`, `data-ask-note-said`), the card's line and the note in
      the words the screen shows (`live.summary`, `question.note`: no new copy). Only while they
      are on screen and nothing is being read; never in an older reply, after Undo or once the
      question is gone. After a tap that brings no new reply nothing is said. "See your test →"
      is not repeated; it stays reachable as the card's button. Every reply is `relative`, so the
      hidden copy is held inside it (absolute, it overflowed the panel by 289 px and a screen
      reader moving to it could scroll the whole panel). Pinned: "(final) a screen reader hears
      that the test is ready: …", "(final) a screen reader hears the question's note: …", "(final)
      no exam settled at first: once the exam is tapped its opening's examples can be tapped, and
      the card for the message typed before is said in the newest reply".
    - *A pinch zoom is not the keyboard* (completes decisions 66 and 79; on a phone, from 768 px
      the panel never followed the visible area). `readVisible` answers as if there were no
      `visualViewport` (no height, top 0, no keyboard) when `visualViewport.scale` is over
      `ZOOMED_SCALE` = 1.01; a missing scale is 1. The panel stays the whole screen and "See your
      test →" stays. Pinned: "(final) a pinch zoom is not the keyboard: …".
    - *With the keyboard open the question stays in view on a small phone* (completes 66 and
      68). The full privacy text is not drawn (the short line stays, still the button; its
      `aria-expanded` says what is shown, false while the keyboard hides the text; a tap on it with
      the keyboard open marks the text open and it shows when the keyboard closes), and the box
      and its mirror share `max-h-20` instead of `max-h-32`. At 320 × 380 the question is
      readable above the box; at 320 × 300 nothing is cut off. Pinned: "(final) the keyboard
      open: the full privacy text gives way (the short line stays, still the button) and the box
      and its copy take the lower cap max-h-20; …". *(Changed by decision 110: no privacy text
      is left to give way; the box's cap stays, and the step is now "(final) the keyboard open:
      the box and its copy take the lower cap max-h-20 and the line under the box stays; …".)*
    - *An earlier exam's examples cannot be tapped* (completes 69 and 72). `AskThread` takes the
      prop `exam` (the conversation's exam category); an opening's examples are drawn only when its
      exam is that one. The old opening keeps its words; Undo back to that exam brings the
      examples back, ready to tap. An exam change adds no new opening (decision 72). The opening
      drawn at the exam tap after "Which exam?" offers its examples at once. Pinned: "(final) the
      examples of an exam that is no longer the one asked about cannot be tapped: …".
    - *The blocked box is read-only, never disabled.* When the day's test limit is met mid-chat
      the box is `readOnly` with `aria-disabled="true"` (class `aria-disabled:opacity-60`): it
      takes no typing, a screen reader is told it is unavailable, it keeps focus, and nothing more
      can be sent. A browser blurs a focused field that becomes `disabled`, and focus fell out of
      the window. No control in the window uses `disabled`; Send and the examples already used
      `aria-disabled`. Pinned: "the daily test limit mid-chat (test_limit): the line, and nothing
      to send". *(Completed by decision 109: after that line nothing else is offered either: no
      "Undo that", no question, no answer, no Skip or See.)*
    - *Enter that picks a word never sends.* `AskBox` returns on `isComposing` and on `keyCode`
      229 (Safari ends the composition before the Enter that picks the word). The text stays;
      Send and a plain Enter send as before. An Android keyboard that sends Enter as keyCode 229
      adds a line instead of sending; Send sends. Pinned: "(final) Enter that picks a word in a
      typing helper never sends: isComposing, or keyCode 229 (Safari); the text stays; a plain
      Enter then sends it once".
89. **The hub's buttons wrap at larger text; "My custom tests" clears the top bar**
    (`AskButton.tsx`, `HubStartBlock.tsx`, `MyTests.tsx`; `ct-ask-hub`, `custom-tests-hub`). The
    AI button had a fixed `h-12` and a label that could not wrap, so with larger system text the
    hub was wider than the screen (357 px on a 320 px phone at 125 %; 428 px on 360 at 150 %; 570
    on 360 at 200 %). "Build a test" and the guest's "Log in to build a test" did the same. The
    three buttons are now `h-auto min-h-12 w-full whitespace-normal text-center
    [text-wrap:balance]`: at normal size one line of at least 48 px, equal in size; with larger
    text the label wraps, centred, and the hub is never wider than the screen. *(Completed by
    decision 107: so do a returning student's "Practise my N wrong" and Resume.)* The heading
    "My custom tests" (`#ct-my-tests`) carries `scroll-mt-20` (80 px): the site's fixed top bar is
    60 px, and a jump to the heading (the window's "Open My tests", the hub's own "Go to my
    tests" at the day's limit) landed under it. Pinned: `ct-ask-hub` "[6] (final) larger text: the
    AI button's label wraps inside the screen (no nowrap, no fixed height); at normal size it is
    one line of at least 48 px" and "[6] (final) larger text: 'Build a test' and the guest's 'Log in
    to build a test' wrap inside the screen too; at normal size one line of at least 48 px";
    `custom-tests-hub` "'My custom tests' lands below the site's fixed top bar: the heading's scroll
    margin clears the bar". jsdom has no layout: the widths are seen on the real page
    (`ct-preview.local`). Known and accepted: decision 92 (320 px at 200 %).
90. **A sign-out the page sees ends the conversation; the window's "Log in"** (changes decisions
    50 and 52 and section 9.2; `CustomTests.tsx`). The documents said that signing out alone keeps
    the conversation and that counts made signed out go with the first note after signing in
    again. The code does neither: the hub mounts `AskWindow` only for a signed-in student, so a
    sign-out the page sees closes the window, sends the address to the plain hub and ends the
    conversation (the session closes; the note needs a signed-in student, so unsent counts are
    lost, as decision 52 now says). Pinned: `ct-ask-hub` [8] "(review) signed out while the window
    is open: closed on the plain hub, the window gone, no login page, no note". The `login` link
    in the window is only for a refusal from the server (a 401, `signed_out`) while this page
    still holds a session. The login page sends anyone it finds signed in straight back, into an
    empty window, so the hub's `askLoginAgain` first ends the session this phone holds
    (`supabase.auth.signOut({ scope: "local" })`, inside a `catch`), races that against
    `SIGN_OUT_WAIT_MS` (3000 ms), and then runs the guest's path: the `ct-ask-open` note, then
    `loginTo(plain hub)`. If the sign-out throws, resolves with an error or has not answered in 3
    seconds the student still goes to the login page; a latch makes a second tap do nothing more;
    the counted note (`ct_ask_note`) still goes in the student's name (its call starts before the
    sign-out). *(Corrected: that holds only while the session is not marked signed out. In the
    usual path, the "Log in" link shown right after a `signed_out` reply, the session knows it is
    signed out (`signedOut`, `turn.ts`), so `sendNote` sends nothing when `login()` closes the
    window, and those counts are lost, as decision 52 says. Only when a later status call has
    answered since, which clears the mark, does the note go, its call starting before the
    sign-out.)* The guest's tap is unchanged and nothing else is cleared (the hub's exam, a builder
    draft). Pinned: `ct-ask-hub` [9] "(final) 'Log in' after the AI said the sign-in ended: this
    phone's session ends first, then the note and the login page; a second tap adds nothing;
    signing in again opens the window" and "(final) 'Log in' when ending the session fails, or
    never answers: the student still reaches the login page, with the note"; end to end,
    `ct-ask-journey` [J10] checks that "Log in" ended the session this phone held before it signs
    the student in again (its mutant `login-keeps-session` keeps the session and is caught there).
    Known and accepted: in supabase-js `signOut({ scope: "local" })` posts to /logout first; on a 401, 403 or 404 it
    still clears the session, on a network error or a 5xx it resolves with an error and keeps it,
    so the login page may send the student back to the hub and the next tap tries again.
91. **The failure tail, and three dead exports** (`copy.ts`). On a phone the window covers the
    whole screen and holds no Build a test, so "Or tap Build a test." sent a student to a button
    they could not see. The tail is now "Or close this window and tap Build a test.", with an
    example ("Type like this: Percentage, 15 questions, 20 min. Or close this window and tap Build
    a test.") and without one. `typeLikeExample`, `examsTail` and `filterDropped` were exported
    and read by no file: they are removed, with their rows in section 11 (`windowClose` stays:
    `ct-ask-screen` reads it). Pinned: `ct-ask-rules` "busy, failed, bad request: the line and what
    was understood, or the format line" (it pins both forms of the tail) and `ct-ask-screen`
    "the function not deployed (nobody answers): 'The AI could not read this.'; with nothing
    understood, the example and Build a test" (the line ends ". Or close this window and tap Build
    a test.").
92. **Known and accepted after the final review.** Each was judged not a defect, or found by a
    reviewer and left, for the reason given. Do not build these as fixes; do not report them again.
    - *Judged not a defect by the final review.* From 768 px a click outside the panel closes the
      window, the same way as Close (the dialog's own rule; nothing is lost: the thread and the
      unsent text come back on the next open). After "Use Practice mode" or "Only questions not
      seen before" the test-so-far line and the summary card name the exam, topics, questions and
      minutes only, not the mode or the filter (the plan's summary format; "Your test" shows
      them). After a tap, focus goes to the conversation as a whole, not to the newest reply. A
      phone held sideways that is 768 px wide or more gets the panel, not the whole screen
      (decisions 63, 79). A refused request to the function still raises the admin card's tally
      (plan 17.1).
    - *Reader.* "maths 10 और reasoning 5 और सवाल" reads like its romanised twin "maths 10 aur
      reasoning 5 aur sawal" (a bare number and "+5"), not as a split; that reading was already
      wrong in the romanised form and nothing is filled wrongly. "percentage 20 -1 negative
      marking" takes the 20 into the marking scheme (it cannot be told from "4 -1"); "2 number
      wale" is a bare number ("number" is too ambiguous to take as marks). The minus sign U+2212
      and a bullet between digits are not joiners of a phone number (decision 32).
    - *Messages kept.* A bare number kept, followed by a message that sets a time, is let go and
      "How many?" is asked: never guessed (the same outside a run at the unit question). When
      loading the filtered counts fails during a run of kept messages, each later reading that
      needs them adds its own "did not load" line, and the question in view can be one an
      earlier reading asked (an error path, there before the round; the next message or tap
      settles it).
    - *Window and hub.* If the AI button that opened the window is off by the time it closes
      (the day's limit, the hub's gate read again), focus is left where the browser puts it. With
      the keyboard open, a tap on the short privacy line only marks the text open; it shows when
      the keyboard closes. *(Gone with decision 110: the line is a link.)* A student at 320 px with 200 % text gets a page 344 px wide because of
      the site's own top bar (it stays that wide when "Build a test" wraps), not because of the
      hub's buttons. When /logout cannot be reached (decision 90) the
      login page may send the student back to the hub.
    - *From the journey test.* No mutant covers "the function skips `ct_ask_begin`". A real
      browser reload may not send the closing note, so a message's phone counts can be lost. A
      count made while signed out is not sent (decision 52).
    - More points, after the last loose ends, are in decisions 95 and 96.
93. **An answer tapped while messages are kept is newer than them** (`talk.ts`, `turn.ts`).
    With no exam settled, "physics 20 sawal exam mode" was kept, "explanations chahiye" gave its
    cannot-do line and "Use Practice mode", the student tapped it, then JEE Main: the test came
    out in exam mode. The kept message was typed before the tap but read again after it, and its
    "exam mode" overwrote what the student tapped last. The student's newest word now wins, in
    the order the student gave them.
    - "Use Practice mode" (the mode) and "Only questions not seen before" (the seen-before
      filter, `spec.history`), tapped while anything is kept, are newer than every message kept
      at that moment. When those messages are read again, what they say about **that** setting is
      left out; everything else they say applies exactly as before (topics, numbers, time, the
      other filters, their cannot-do and not-found lines, their counts and their one AI call).
      "Understood" is judged on the reading as it was read, so a kept message whose only word was
      that setting ("exam mode" alone) is never "Could not understand that.". The same with or
      without an exam settled, and with AI reading on or off (the rule works on the reading that
      reaches `talk.ts`, the phone's or the merged one). Nothing new is said on screen.
    - Not protected, so their word wins over the tap: a message kept **after** the tap; a
      message that names the exam and says more ("jee main exam mode"), which is read after the
      kept ones; the same message typed again after the tap (decision 82: the one entry that
      stays is newer than the tap; with both copies typed before it, it is older). "Undo that"
      straight after the tap brings back the state before it: the setting as it was, and the
      kept messages free to set it again. "Undo that" after the exam's tap (decision 83) keeps
      the tapped answer and keeps it newer than the kept messages, so tapping the exam again gives
      the same test. The short test's tap lets go of the kept messages and leaves nothing of this
      behind.
    - How: the talk state holds `tappedOver: AskTappedOver | null`
      (`Partial<Record<AskTappedSetting, AskKept[]>>`, `AskTappedSetting = "mode" | "history"`):
      for each tapped setting, the kept entries the tap is newer than, by identity (the entries
      themselves are untouched). The Undo snapshot holds it beside `kept`, and `talk()` clears it
      whenever nothing is kept. `handBack` puts `leave` on a re-read entry that was marked
      (`AskReread = AskKept & { leave?: AskTappedSetting[] }`; absent when empty, so a hand-back
      with no tap is as before); `turn.ts` passes `kept.leave` into the step
      (`AskTalkInput.leave`, read only with `reread: true`), and `onReading` applies the change
      less those settings.
    - Both settings can be reached today: while "Which exam?" is open, "explanations chahiye"
      offers "Use Practice mode", and "naye sawal likho", "write new questions", "generate
      questions" and the like end as the new-questions line with "Only questions not seen
      before".
    - Pinned: `ct-ask-rules` [21], the "(loose ends 2, M-3)" tests (the SEEN steps in English and
      in Hindi script — "फिजिक्स 20 सवाल exam mode", then "समझाओ"; point 1 with one, two and five
      kept; points 2 to 8; the seen-before filter) and "(loose ends 2, M-3 review) with an exam
      settled: SSC MTS, a message for an exam the library lacks kept, …"; `ct-ask-turn` the
      "(loose ends 2, M-3)" tests (the SEEN steps to the handed-off spec, "AI reading on: the kept
      message's AI reading says exam mode — the test is still in Practice mode, one call", points
      2, 4, 5 and 7, a held run of three with the tap after the second, the seen-before filter).
      Mutants in both suites: the setting applied again, the mark left after Undo, the mark put
      on a message kept after the tap, the setting left out before "understood" is judged, and
      (`ct-ask-turn`) `turn.ts` not passing `leave`.
94. **"Undo that" never brings a kept message back twice** (`talk.ts`, the `undo` case; completes
    decisions 82 and 83). The messages kept since the Undo point were added back after the
    restored list with `keptWith`, so the rule "the same message twice in a row is kept once"
    could be got round: a message kept, the short test tapped (its Undo point holds the message),
    the same message typed again, "Undo that", the exam tapped — the text was kept twice, read
    twice and, with AI reading on, sent twice. Now "Undo that" adds back each message kept since
    its point by the same rule as typing it (`keepAlso`): a filler adds nothing to a list, and the
    same message straight after the last kept one is one entry with the stricter flags of the two
    (a copy typed under "Nothing is sent to Google." is never sent because of an Undo). With
    another message between the two copies, both stay, in the order typed. So a message is read
    once, counted once and sent to AI reading at most once. *(Completed by decision 98: at most
    once also across "Undo that" and another tap; the messages brought back are read again, on the
    phone alone when their text was sent already.)* Pinned: `ct-ask-rules` "(loose ends
    2, M-6) way 1: …", "(loose ends 2, M-6) way 2: …" and "(loose ends 2, M-6) Undo with another
    message between the two copies: both copies stay, in the order typed (the messages kept since
    after the one that comes back)"; `ct-ask-turn` "(loose ends 2, M-6) (…): SSC MTS, … kept, the
    stress line, the short test, … again, 'Undo that', the SSC MTS tap — the request is read
    once: one call, one count, one line" (AI reading on, and the phone alone); a mutant in each
    suite that goes back to `keptWith`.
95. **No "Could not understand that." under a line that says why** (`talk.ts onReading`).
    SSC MTS settled, AI reading on, a student with no saved test typed "same test as last time"
    and got "You have no earlier tests saved yet.", then "Could not understand that." and "Type
    like this: …". The first line shows the message was understood; the second said the opposite.
    A merged reading is `unclear` when Gemini said so or its reply carried nothing at all, and it
    still holds the phone's cannot-do codes and Gemini's own codes and not-found phrases.
    - When the reading of a message holds a cannot-do code or a not-found phrase (its reply then
      has the line that says what of it cannot be done or was not found), "Could not understand
      that." and "Type like this: …" are not added — whatever the intent, `unclear` included,
      and also when part of the message was applied.
    - A message with no such line that is not understood still gets both lines, as before
      ("unclear" alone; "unclear" beside "20 sawal", where the 20 is set; a reading that did
      nothing). The bare request (decision 70), the phone alone (its left-over words quoted in
      their own line, decision 74), the open question asked again and a miss counted are as
      before; a cannot-do ending never had the two lines.
    - Known and accepted: with AI reading on, words left over beside such a line are no longer
      mentioned (the phone's left-over line is only for a reading on the phone alone). With the AI
      not reading (the student's or the site's limit for the day met, AI reading stopped), "same
      test as last time" gets the right line ("You have no earlier tests saved yet.", or "Your
      earlier tests are in My tests." with its link) and then also "Could not understand 'as'.": the
      phone quotes every word it did not use (decision 74), and this decision left the phone alone
      as it was. "same test again", "same test like last time" and "dobara" end cleanly; with AI
      reading on the extra line does not appear.
    - The measuring script's figures did not move (65 passed; 52 and 212 messages, decision 62).
      Pinned: `ct-ask-rules` [21] "(loose ends 2, M-4) …: the reply holds the line of THIS reading
      and neither 'Could not understand that.' nor 'Type like this'" (repeat_last with no saved
      test and with saved tests, explanations, a not-found phrase), the same "with 'How big?'
      open", and the two "(loose ends 2, M-4) as today: …" tests; `ct-ask-turn` "(loose ends 2,
      M-4) AI reading on, SSC MTS, no saved test, 'same test as last time', …: the reply is 'You
      have no earlier tests saved yet.' alone, one call" (the fake's reply carrying nothing, and
      saying `unclear` with `repeat_last`) and "(loose ends 2, M-4) inside a held run of kept
      messages: the cannot-do line is said once and no 'Could not understand that.' joins it"; a
      mutant in each suite that puts the two lines back.
96. **The one reply of a run: notes still true, distress alone, the stress answer kept**
    (`turn.ts` `hold`, `showHeld`, `heldLines`; `talk.ts` `sizeNotes`; refines decision 87).
    - *A note about the size of the test is shown only if it is still true.* SSC MTS, "percentage
      20 sawal" and then "maths" kept, then the tap: the one reply said "Only 5 questions in
      Percentage — set to 5." while the test so far was Numerical and Mathematical Ability with
      20 questions. The notes about the size are the lines that hold the test to what exists or
      to the limits — "Only N … — set to N.", "N is the most in one test — set to N.", "N min is
      the most — set to N min." — and "They are mixed: …". In the one reply such a note said by
      an **earlier** reading is shown only if it is still true for the test at the end of the
      run: a note about the questions (every one of them but the minutes' limit line; "They are
      mixed" counts as one) while the topics, the split, the per-topic number and the count are
      what they were right after the step that said it; the minutes' limit line while the time
      is. *(Changed by decision 101: "N is the most in one test — set to N." is judged by the count
      alone, the whole questions part only when the count is "all"; the other notes about the
      questions keep this compare.)* The last reading's own notes always show; a note two readings said is said once. Every
      other line — a cannot-do line, a not-found line, "Could not understand …", a filter that
      found nothing, an AI failure or limit line — is always kept. A run cut short is judged
      against the test at that moment. `talk.ts` files each such line, as it says it, in
      `state.sizeNotes` (`AskSizeNotes = { questions: string[]; time: string[] }`, *changed by
      decision 101:* now with `count: string[]` too, this step's own,
      never in the view); `hold` keeps each held line with its reading and, for a note, the spec
      after that step (`HeldLine`), and `heldLines` judges them when the reply is shown. One kept
      message is as before.
    - *Distress inside a run.* A kept message passed the phone's own distress check when it was
      typed, but AI reading can still end it as distress when it is read again. In a run of two
      or more, that line was merged with the other readings' lines, under a question about the
      test and beside a card. Now, if any reading of the run ends in distress, the run's one reply
      **is** the distress reply, alone — the view `talk.ts` made for that reading: its one line
      with the helpline number as a link (decision 71), no other line, no question, no answers, no
      card, no links, no "Undo that"; the session's live view is that reply. Exactly what that
      message gets on its own. Only the first distress reading of a run is shown. The other kept
      messages are still read, in order, with their calls and counts, and what they set stays set,
      but nothing of theirs is shown in that run, also when the run was cut short and read on;
      the box follows the newest step (a test limit a later reading met still closes it). A run
      cut short after the distress reading shows the distress reply, then the trouble line.
      *(Completed by decisions 97 and 99: no question is left open behind that reply; after "Undo
      that" and another tap, when the message's one call is not made again, the distress reply
      comes back from the session's memory.)*
    - *The stress answer.* When AI reading ends an earlier message of a run as stress, its answer
      "Make a short test on one subject" now stays in the one reply, with the Practice-mode and
      not-seen answers, under the same five-answer rule (`capExtras`); a tap on it starts the
      short test as outside a run.
    - Pinned: `ct-ask-turn` "(loose ends 2, M-7) E1: …" to "E6: …" (E1 also "with AI reading
      on"), "(loose ends 2, M-7) a run cut short by a failed read of the filtered topics: the held
      notes are judged against the test at that moment" and "(loose ends 2, M-7 review) five kept
      messages, …"; "(loose ends 2, M-8) three kept messages, AI reading ends the … as distress:
      the run's one reply IS the distress reply, alone; …" (the second, the first and the last),
      "(loose ends 2, M-8) a run cut short after a distress reading: the distress reply, then the
      trouble line", "(loose ends 2, M-8) cut short after the distress reading, then read on (the
      next fetch works): …", "(loose ends 2, M-8) ONE kept message AI reading ends as distress: as
      before — the distress reply", "(loose ends 2, M-8 review) … kept messages, AI reading ends
      one as distress: …" (two and five) and "(loose ends 2, M-8) a run whose first message AI
      reading ends as stress: …". Mutants: every earlier note shown again, every earlier note
      dropped, the time note judged by the questions, `talk.ts` not saying which lines are notes;
      the distress reading merged as any other, a later message shown after the distress reply,
      the short test's answer dropped again. `ct-ask-journey` [J9] still finds the `tel:14416`
      link.
    - Settled by decision 97: behind the distress reply of a run no question is left open.
97. **Behind the distress reply of a run, no question is open** (`talk.ts` `askNothing`;
    `turn.ts` `showHeld`; settles the last point of decision 96). Seen: a distress message and
    "physics kuch mast sa" kept, JEE Main tapped. The one reply was the helpline line alone
    (decision 96), but "How big?", which the second message opened, stayed open in the
    conversation's state without being on screen. The student's next "haan" took its first
    answer, and a bare "20" was taken as 20 questions, with a card. A student answers only what
    is in view.
    - When the one reply of a run of kept messages is the distress reply alone, `showHeld` asks
      `talk.ts` for the state with no question open: `askNothing(state)` clears `open`, its answers
      (`offers`) and its misses (`misses`), and gives back the same object when nothing is open. It
      is called in both distress branches of `showHeld`: when the distress reply is shown, and when
      a run cut short after it is read on (a step was taken since).
    - What the other messages set stays set. A part still waiting stays too: "Which one?" waiting
      (`choose`), a bare number waiting for its unit (`unit`), "time 2" waiting for hours or minutes
      (`hours`), the number asked before an "Only N" line set it lower (`wanted`), the short test's
      path (`shortTest`). `spec`, `kept` and the Undo point are not touched. A part still waiting makes its question due again, and that question is asked in view
      by the next reply that asks anything.
    - The next message is read as if nothing had been asked: "20" gets "Do you mean 20 questions or
      20 min?"; "haan" sets nothing and gets "Could not understand that.", "Type like this: …" and
      the question now due, in view, with no card. A message nobody can read is not a miss of a
      question the student never saw: the first such message shows "How big?", the second is its
      first miss (asked again, no default), only the third takes the default. The same holds when the
      run was cut short by a failed load of the filtered counts after the distress reading and then
      read on: the distress reply, the trouble line, and nothing open at the end of the run.
    - Unchanged: a distress message on its own (typed, or ONE kept message read again) leaves open
      the question the student had already seen, as before. The stress line in a run keeps the run's
      question and its answer "Make a short test on one subject" (decision 96).
    - Pinned: `ct-ask-turn` "(loose ends 3, N-1) distress FIRST of two kept, JEE Main tapped: the
      distress reply alone, and nothing open behind it; then 'haan' sets nothing — 'Could not
      understand that.', the example and 'How big?' in view, no card", "(loose ends 3, N-1) distress
      FIRST of two kept, then '20': never 20 questions silently — 'Do you mean 20 questions or 20
      minutes?' in view", "(loose ends 3, N-1) distress LAST of two kept ('physics kuch mast sa'
      first): the question the FIRST message opened is closed too — nothing open; 'haan' sets
      nothing; '20' asks its unit", "(loose ends 3, N-1) distress in the MIDDLE of five kept ('How
      long?' due at the end): nothing open after the run; the calls in order; what the others set
      stays set; 'haan' then asks 'How long?' in view", "(loose ends 3, N-1) after the run, a message
      nobody can read is not a miss of the question never shown: …", "(loose ends 3, N-1) a run cut
      short by a failed load of the filtered counts AFTER the distress reading, then read on (the
      next fetch works): the distress reply, the trouble line, and nothing open at the end of the
      run" and "(fix 8 review, N-1) a part still waiting stays: kept the distress message, 'physics
      kuch mast sa', '20' — nothing open after the run; 'haan' then asks 'Do you mean 20 questions or
      20 min?' in view; 'questions' answers it"; `ct-ask-rules` "(loose ends 3, N-1) askNothing:
      open, offers and misses cleared; choose, unit, hours, wanted, shortTest, spec, kept and the Undo
      point untouched; the state given is not changed; the same object back when nothing is open".
      Mutants: the unseen question left open behind the distress reply of a run; left open when the
      run goes on after the distress reply (both `ct-ask-turn`); `askNothing` leaving the misses of
      the question it closes (`ct-ask-rules`); `askNothing` letting go of a part still waiting too
      (`ct-ask-turn`).
98. **A kept message makes at most one AI call, also after "Undo that" and a second tap**
    (`turn.ts`: `sentRereads`, `follow`, `message`, `restart`, `close`; completes decisions 47, 82,
    83 and 94). Seen: one message kept, JEE Main tapped (its one call), "Undo that", JEE Main
    tapped again: the same text went to Google a second time. The kept entry's `aiRead` is set only
    when AI reading read the message at Send (decision 47); a call made by the re-read itself left
    the entry as it was, and the Undo brought it back unchanged. Five kept messages and three
    Undo-and-tap rounds used 15 of the student's 20 messages for the day.
    - The session keeps a memory of the kept messages a re-read has sent in this thread:
      `sentRereads: Set<string>`, the tidied text (`tidy(text).text`, compared as decision 82
      compares two copies: capitals, spaces, number words). It lives in the session, not in the
      talk state, so "Undo that" never takes it back.
    - A text is added when a re-read makes its call, before the call goes out, whatever comes back
      (a reading, an answer set aside, `ai_busy`, `ai_failed`, `bad_request`, a reply of no shape,
      a call that threw), with one exception: a refusal the server makes before anything goes to
      Google (`REFUSED_BEFORE_GOOGLE` = `daily_limit`, `site_limit`, `off`, `test_limit`,
      `signed_out`) takes that call's own entry out again, so the message still gets its one call
      once the reason has lifted (the next day, AI reading switched on again, signed in again).
      Only the entry this call added is taken out: when an earlier copy of the same text in the
      same run made a call, its entry stays. (`test_limit` is in the list, but after it the window
      takes no Undo and no tap, decision 109.)
    - A re-read that made no call is not remembered: the phone read it in full, a limit the phone
      already knew held it back, it was typed under "Nothing is sent to Google" (decision 85), or AI
      reading was off. A later re-read of it may still make its one call.
    - The memory is consulted once, in `follow`, as it stood when the run began: a kept entry whose
      text is in it is handed to `message` as read already (`aiRead`), so it is read on the phone
      alone. Strict: also when the second tap is another exam. Two copies of one text kept with
      another message between them (decision 82 keeps both) each get their own call in their first
      run, and none after.
    - `restart()` (a new thread: another account signs in) empties the memory. `close()` in the
      middle of a turn puts back the copy the turn began with (`pending.sent`), with everything else
      (decision 46): the next tap sends those messages again.
    - What the student sees on the second tap: the phone's own reading of each message. Words only
      AI reading understood come back as "Could not understand …"; the endings AI reading gave come
      back from memory (decision 99). A message typed again once nothing is kept is a new message
      at Send and gets its own call; typed again while messages are kept (also as the message that
      names the exam with more), it is a re-read of a text already sent and is read on the phone.
    - A signed-out refusal keeps the thread only when the same account comes back without the
      window's "Log in" link (that link ends the session, decision 90); then Undo and a tap make the
      message's one call.
    - Known and accepted: the phone's own counts of such a re-read (`phone:not_understood` and the
      like) are counted again at each tap, as they always were for an `aiRead` entry. After an
      Undo, a retyped "jee main 15 min kuch mast sa" reads the waiting messages on the phone alone,
      so a topic only AI reading understood the first time is not set again: the cost of this rule.
      Not a defect: the window has no "Start over", by design ("Undo that", or close and open).
    - Pinned: `ct-ask-turn` "(fix 8, P-1) a: one kept, JEE Main tapped (its one call), Undo, JEE Main
      tapped again — calls 1, 1, 1: the second reply is the phone's own reading, and the messages
      left do not move", "(fix 8, P-1) b: the exam typed both times, …: calls 1, 1, 1", "(fix 8,
      P-1) c: two kept, SSC MTS tapped, Undo, JEE Main tapped — calls 2, 2, 2 (strict: also when the
      second tap is another exam)", "(fix 8, P-1) d: three Undo-and-tap rounds — still the first
      run's calls", "(fix 8, P-1) e: SSC MTS settled, 'upsc prelims 50 questions kuch mast sa' kept
      (exam_missing), tap, Undo, tap — one call in all", "(fix 8, P-1) f: Hindi script — 'फिजिक्स के
      20 सवाल कुछ मस्त सा' kept, tap, Undo, tap: one call in all", "(fix 8, P-1) g: the same text kept
      twice with another message between — both copies sent in the first run (2 calls, as today:
      L-4), none after Undo + tap", "(fix 8, P-1) h: a first run that made no call (the day's limit
      held it back; then AI reading switched off at the tap), Undo, AI reading on, tap — the message
      gets its one call now", "(fix 8, P-1) i: the call failed (…) in the first run, Undo, tap — no
      second call", "(fix 8, P-1) j: the window closed in the middle of the run (decision 46) — the
      turn is taken back whole, this memory too: the next tap sends the messages again; after that
      run, Undo + tap sends nothing", "(fix 8, P-1) k: another account signs in — a new thread, an
      empty memory: the same text kept and tapped gets its one call"; "(fix 8 review, P-1) the same
      text kept again later in the thread, no Undo: …", "(fix 8 review, P-1) the text is compared as
      L-4 compares it (tidied): …", "(fix 8 review, P-1) whatever came back: an answer set aside (AI
      reading named an exam the library lacks) counts as sent — Undo + tap makes no second call",
      "(fix 8 review, P-1) a re-read that made no call because the message was typed under 'Nothing
      is sent to Google' is not remembered: …", "(fix 8 review, P-1) a re-read the phone read in full
      is not remembered: …", "(fix 8 review, P-1) the phone's counts of the re-read on the phone
      alone are counted, as for any message the phone reads: after tap, Undo, tap, the close's note
      holds 'phone:not_understood'"; "(fix 8, P-9) a: the server refused the re-read's call (…)
      before it reached Google — the next day, Undo + tap makes the message's one call and AI
      reading's reading is applied; after that, Undo + tap makes no third", "(fix 8, P-9) b:
      signed_out — the call refused; the sign-in works again (…): the same thread, Undo + tap makes
      the message's one call", "(fix 8, P-9) c: still remembered as sent, as P-1 built it — ai_failed,
      ai_busy, bad_request, a reply of no shape, a call that threw, an answer set aside: …", "(fix 8,
      P-9) d: two copies of one text in one run, the first answered (a reading; distress), the second
      refused by the day's limit met in between — the first copy's entry stays: …", "(fix 8, P-9) e:
      decision 46 with a refused call — …" and "(fix 8 review 3, P-9) f: the orders — …". Mutants
      (`ct-ask-turn`): the memory not consulted; the text not remembered when the call is made; the
      memory not put back when a turn is taken back on close; the turn's copy being the live one; the
      memory consulted live instead of as it stood when the run began; a new thread keeping the old
      thread's memory; the text compared as typed, not tidied; a re-read remembered whether or not
      its call is made; a re-read the phone read in full remembered; a refusal made before Google not
      taken out; a refusal also taking out the entry an earlier copy's call made; `ai_failed`
      treated as a refusal made before Google; `signed_out` not among those refusals.
99. **What AI reading said a kept message is comes back without a call** (`turn.ts`:
    `rereadEndings`, `REMEMBERED_ENDINGS`, `rememberEnding`, `endingFromMemory`; completes decision
    98). Seen: "sab bekaar lagta hai kuch mast sa" and "physics 20 sawal kuch mast sa" kept, JEE
    Main tapped: the helpline reply alone (decisions 96, 97). Then "haan", "Undo that" and JEE Main
    again: decision 98 read both messages on the phone alone, and the reply was "Could not
    understand …" with "How long?", and no helpline.
    - With each text it sent, the session's memory keeps the ending the one call came back with,
      when that is distress, stress or off topic (`REMEMBERED_ENDINGS`, the most careful first):
      `rereadEndings: Map<string, AskReading>`, keyed by the tidied text as `sentRereads` is, holding
      the bare reading `readReply` gave. It is stored only from a re-read's call whose reply came
      back (`reply.ok`). An ending AI reading gave at Send is not stored. A reply with topics, a
      count, a cannot-do or `unclear`, and a failed call, store nothing. When two copies of one text
      get two different replies, the more careful ending stays (a later reply never lowers it).
    - A later re-read of that text that makes no call and that nothing held back (read on the phone)
      ends the same way, from memory: distress always, whatever the phone reads this time; stress and
      off topic unless the phone's own reading ends the message (then the phone's ending stands, as
      in `mergeReadings`). The replayed reading is the phone's (`by: "phone"`) and is counted as the
      phone's own ending, once (`phone:distress`, `phone:stress`, `phone:off_topic`); no AI message
      is used for it.
    - Never replayed at Send (not a re-read). A copy whose own call was made, or whose call a limit
      held back, keeps its own outcome: a copy later in the same run held back by the day's limit that
      the first copy's call met keeps the phone's reading and the limit line; a copy whose own call
      failed keeps the phone's reading and its failure line. After Undo and a tap, both copies end
      from memory.
    - The message that names the exam with more ("jee main dil baith raha hai yaar", AI reading:
      stress), typed again after Undo, is read on the phone (decision 98) and its stress comes back,
      with the exam it names settled.
    - The replayed distress reply is the distress reply of decisions 96 and 97: alone, with nothing
      open behind it, also in a run cut short by a failed load and read on.
    - The endings are put back with the turn on close (decision 46, `pending.endings`) and emptied by
      `restart()`, as `sentRereads` is. A refusal made before Google (decision 98) stores nothing
      and never removes what an earlier copy's call of the same run left: the text and its ending.
    - Known and accepted: only a re-read's call is remembered. The same text typed fresh with the
      exam settled may be sent again; typed under "Nothing is sent to Google" it gets the phone's
      own reading, with no helpline unless the phone's own distress check finds it.
    - Pinned: `ct-ask-turn` "(fix 8, P-7) a: kept the distress message and 'physics 20 sawal kuch
      mast sa', JEE Main tapped (2 calls, the helpline), 'haan', Undo, JEE Main tapped again — the
      helpline reply alone again, from memory: no question, no 'Undo that'; still 2 calls; the
      messages left do not move", "(fix 8, P-7) b: ONE kept distress message (no run): tap, 'haan',
      Undo, tap — the distress reply again; still 1 call", "(fix 8, P-7) c: the distress message LAST
      of two, and in the MIDDLE of five — …", "(fix 8, P-7) d: Undo, then ANOTHER exam tapped (SSC
      MTS) — the helpline again, no call", "(fix 8, P-7) d2: distress ALWAYS, even over an ending of
      the phone's own — …", "(fix 8, P-7) e: three Undo-and-tap rounds — the helpline each time; the
      calls never move", "(fix 8, P-7) f: stress — …", "(fix 8, P-7) g: off topic — …", "(fix 8,
      P-7) h: the call of the first run FAILED (ai_failed) for the distress message — nothing
      remembered but the text: Undo + tap reads it on the phone alone, no helpline, no call", "(fix
      8, P-7) h2: …", "(fix 8, P-7) i: decision 46 — …", "(fix 8, P-7) j: two copies of the text with
      another message between, two different replies — the more careful one is kept: …", "(fix 8,
      P-7) k: the replayed distress reply is counted as the phone's own ending — the close's note
      holds 'phone:distress' once", "(fix 8, P-7) l: another account signs in — …", and "(fix 8
      review 3, P-7) m: …" to "s: …". Mutants (`ct-ask-turn`): the ending of a re-read's call not
      remembered; the remembered ending not replayed; a phone ending allowed to stand over a
      remembered distress; the endings not put back on close; the turn's copy of the endings being
      the live one; a less careful reply overwriting the remembered ending; replayed although the
      copy's own call was just made; a new thread keeping the old thread's endings; the replayed
      ending counted as AI reading's; replayed onto a copy whose own call was held back; a remembered
      stress standing over an ending of the phone's own; a replayed stress or off topic counted as AI
      reading's; an ending AI reading gave at Send remembered too; replayed at Send too.
100. **Five kept messages, then the exam named with more: all six are read** (`talk.ts`, the
     exam typed while messages are kept; completes decision 82). Seen: with no exam settled,
     "physics", "20 sawal", "chemistry bhi", "exam mode", "previous year ke" were kept, then "jee
     main 15 min" was typed. The 20 questions were gone and a count question was asked: the
     message that named the exam was put through the cap of what is kept (the first and the newest
     four), which pushed out "20 sawal".
     - The cap of five is about what is **kept**. The message that names the exam is never kept:
       it is read after the kept ones (decision 82), so a run is at most six readings and no kept
       message is pushed out by it. The one changed line hands the kept list back with that
       message after it (`handBack(view, more ? [...prior, entry] : prior, …)`) instead of the
       list after the cap. The example now ends as "JEE Main · Physics, Chemistry · 20 questions ·
       15 min", with no count question. With AI reading on, the six readings make one call each,
       in the order typed.
     - Unchanged: four kept and the exam named with more; five kept and the exam named alone; six
       messages typed before the exam: the cap keeps the first and the newest four, so a "20" typed
       second is not read.
     - Pinned: `ct-ask-rules` "(fix 8, P-2) five kept, then the exam named with more ('jee main 15
       min'): all five are read again in the order typed, then that message" and "(fix 8, P-2)
       unchanged: four kept + the exam named with more; five kept + the exam alone; six typed — the
       cap keeps the first and the newest four"; `ct-ask-turn` "(fix 8, P-2) five kept, then 'jee
       main 15 min' typed: the count of the second message survives, as with a tap — no count
       question", "(fix 8, P-2) five kept with 'chemistry bhi' second, then 'jee main 15 min'
       typed: Chemistry survives", "(fix 8, P-2) unchanged: four kept + 'jee main 15 min'; five
       kept + 'jee main' alone; six typed — the cap keeps the first and the newest four, so the 20
       typed second is not read" and "(fix 8 review, P-2) five kept, then 'jee main 15 min kuch
       mast sa' with AI reading on: six readings, one call each, in the order typed". Mutant in
       both suites: the message that names the exam goes through the cap of what is kept again.
101. **"N is the most in one test — set to N." is judged by the count alone** (`talk.ts`
     `sayNotes`, `AskSizeNotes`; `turn.ts` `HeldLine`, `countPart`, `heldLines`; changes decision
     96). Seen: SSC MTS, "maths 500 sawal" and "reasoning" kept, the tap: the test had 100
     questions and no line said why. Decision 96 judged that line by the whole questions part (the
     topics, the split, the per-topic number and the count), and "reasoning" changed the topics.
     - The over-the-limit line of the questions ("100 is the most in one test — set to 100.") is
       shown in the one reply while the **count** is what it was right after the step that said it,
       whatever happened to the topics, the split or the per-topic number. When the count is "all"
       of the topics, it is a count the topics give (Maths held to 100 may be 5 for Percentage), so
       for "all" the whole questions part is compared, as before.
     - Unchanged: "Only N questions in …" and "They are mixed: …" keep decision 96's whole compare;
       the minutes' limit line keeps its compare of the time; the last reading's own notes always
       show; a line two readings said is said once.
     - How: `talk.ts` files that line, as it says it, under a third list: `AskSizeNotes = {
       questions: string[]; time: string[]; count: string[] }`; a held line's `about` has the third
       value `"count"` (`HeldLine.about: "questions" | "count" | "time" | null`), and `heldLines`
       compares `countPart` (the count; the whole questions part for "all").
     - Not a defect: kept "maths 500 sawal", then "100 sawal": the one reply still says "100 is the
       most in one test — set to 100." The line says why 500 was not used; the count is the one last
       asked.
     - Pinned: `ct-ask-turn` "(fix 8, P-3) E7: kept 'maths 500 sawal', 'reasoning', the SSC MTS tap —
       '100 is the most in one test — set to 100.' once; the test has 100 questions", "(fix 8, P-3)
       E8: kept '500 sawal', 'reasoning' — the same: the student typed 500 and is told it is 100",
       "(fix 8, P-3) E9: kept 'maths 500 sawal', '20 sawal' — the count changed (20): no such line",
       "(fix 8, P-3) E10: kept 'maths 500 sawal', 'reasoning', '15 min' — the line shows, once",
       "(fix 8, P-3) E11: kept 'maths 500 sawal', 'percentage' (it holds 5) — the count changes with
       the topic: no 100-line, the last reading's own 'Only 5 ...' line", "(fix 8, P-3) E12: the
       same line said by two readings ('maths 500 sawal', 'reasoning 500 sawal') — once", "(fix 8,
       P-3) unchanged: 'all' of a subject is a count the topics give — kept 'maths ke saare sawal',
       'percentage': no 100-line (the test has 5); 'maths ke saare sawal', '15 min': the line" and
       "(fix 8 review, P-3) the split changed, the count did not: kept 'maths 500 sawal', 'maths se
       60 aur reasoning se 40' — the 100-line shows, once". Mutants (`ct-ask-turn`): the line judged
       by the whole questions part again; judged by nothing (always shown); "all" judged by the
       count setting alone; `talk.ts` filing the line with the questions.
102. **A marks word before its number; a marks word that starts a topic's name** (`read.ts`:
     `marksWordBefore`, the branch "(fix 8 P-4)" of the numbers, `MARKS_CUT_WORDS`,
     `ANK_TOPIC_NEXT`; completes decision 80). Seen: "percentage ke 20 sawal", then "हर सवाल का
     अंक 2": a card with 2 min. With "How big?" open, "कुल अंक 100" made a test of 100 questions.
     Decision 80 read a marks word only straight after its number.
     - A number typed straight after a marks word that no phrase took is that question's marks.
       The words: अंक, अंकों, ank, ankon, mark, मार्क, मार्क्स. A "+" or "-" glued to the number is
       allowed, and so is the rest of a scheme after it ("+4 -1", "4/-1"). The cannot-do line
       "Marks and negative marking cannot be set yet." is shown; the number is never the count,
       the minutes, the bare number or a "Do you mean …?" question; neither the number nor the word
       is quoted as not understood. The reading is the same as with the phrase "marks" in the
       word's place. Examples: "हर सवाल का अंक 2", "har sawal ka ank 2", "मार्क्स 2", "mark 2 each",
       "ank 100 ka test", "अंक +4 -1"; "20 sawal ank 2" keeps its 20 questions.
     - A marks word straight before a number that a word after it makes marks ("अंक 2 अंक", "ank 2
       marks") is not left over either.
     - When a cut word stands between a scheme's two numbers after a marks word ("ank 4 katega 1",
       "अंक 4 कटेगा 1"), the second number is not a count, a time or a bare number either; the cut
       word stays quoted as not understood. The cut words (`MARKS_CUT_WORDS`): katega, kategi,
       katenge, कटेगा, कटेगी, कटेंगे, ghatega, घटेगा. If that number has a unit of its own, it keeps
       it ("ank 4 minus 1 sawal" is 1 question). *(Changed by decision 103: minus, माइनस and
       नेगेटिव are no longer cut words here; before a number they read as "negative", so "ank 4
       minus 1" and "अंक 4 नेगेटिव 1" read as "ank 4 negative 1".)*
     - Not when a unit of the number's own follows: "अंक 20 सवाल" is 20 questions and "mark 20
       min" 20 minutes, with the word still quoted, as before. Not after कार्ल / karl: "कार्ल
       मार्क्स 2" is Marx and a bare 2. "अंक गणित", "ank ganit", "mark sheet" and "mark kiye hue
       sawal" are unchanged. Words before the marks word ("total", "कुल", "full", "poore", "max")
       stay quoted as not understood.
     - (b) अंक, अंकों, ank or ankon followed by one word of a closed list (`ANK_TOPIC_NEXT`:
       श्रृंखला, शृंखला, श्रंखला, श्रेणी, सीरीज, गणितीय, shrinkhala, shrinkhla, shrankhla, shreni,
       series, ganitiya; सीरीज़ is matched in its folded form सीरीज) is the first word of a topic's
       name (number series, arithmetic), never marks, before or after a number, as "अंक गणित" is.
       "20 अंक श्रृंखला के सवाल" and "20 ank shrinkhala ke sawal" read as "20 अंक गणित के सवाल"
       does. "2 अंक मिलेंगे", "1 अंक कटेगा" and "2 अंक वाले" stay marks. The list is for the अंक
       family only; "mark" and "मार्क्स" before "series" are not in it.
     - "2 अंक 3" reads to marks, with no bare number, as it did before.
     - Known and accepted (not read right; nothing wrong is set): "ank 20 percentage ke sawal" /
       "अंक 20 प्रतिशत के सवाल" read as marks, so the typed 20 is not the count and the window asks
       "How big?", as "marks 20 percentage ke sawal" always did; "ank 100 ka mock" ends with the
       marks line, like "100 ank ka mock"; "20 अंकों की श्रृंखला" reads as marks; "ank 1857" and
       "ank 10 10" read as marks.
     - Pinned: `ct-ask-logic` "(fix 8 P-4) a marks word before its number: 'हर सवाल का अंक 2', 'har
       sawal ka ank 2', 'मार्क्स 2', 'mark 2 each', 'ank 100 ka test', 'अंक +4 -1' are marks: no
       count, no time, no bare number, nothing left over (nothing asked, size open, time open);
       'अंक 20 सवाल', 'कार्ल मार्क्स 2', 'ank ganit ke 20 sawal' as before", "(fix 8 P-4, review)
       'ank 4 minus 1', 'अंक 4 नेगेटिव 1', 'अंक 4 कटेगा 1': the 1 after the cut word is not a bare
       number (never 1 question or 1 min); a unit of its own keeps it ('ank 4 minus 1 sawal')" and
       "(fix 8 P-4b) a marks word that begins a topic's name is no marks: '20 अंक श्रृंखला के
       सवाल', '20 ank shrinkhala ke sawal' (and श्रेणी, सीरीज़, गणितीय, series ...) read as '20 अंक
       गणित के सवाल' does; '2 अंक मिलेंगे' stays marks". Mutants (`ct-ask-logic`): a number after a
       marks word no phrase took is a bare number again; the marks word before a number read as
       marks by the word after it is left over again; Marx read as marks; a number after a marks
       word read as marks though its own unit follows; "अंक श्रृंखला" / "ank series" read as marks
       again; the 1 of "ank 4 minus 1" is a bare number again.
103. **A negative mark is never a count or a time** (`read.ts`: `MINUS_WORDS`,
     `minusAsNegativeAt`, `MINUS_SIGNS`, `signTwin`, `unitBefore` / `ownUnitBefore` in the
     numbers; `words.ts`: the phrase "नेगेटिव"; completes decisions 80 and 102). Seen: with "How
     big?" open, "galat par minus 1" made a test of 1 question, and "-1" did the same. "minus" was
     not a negative-marking word, so the 1 was a free number that answered the question.
     - (a) "minus" or "माइनस" standing straight before a number reads exactly as "negative" in its
       place ("galat par minus 1", "marks 4 minus 1", "minus 0.25", "minus 1/3", "माइनस १"): the
       window says "Marks and negative marking cannot be set yet."; the number is never a count, a
       time or a "Do you mean …?" question; neither the word nor the number is quoted. A number with
       a unit of its own keeps it, as in its "negative" twin: "minus 20 sawal" is 20 questions. Not
       when no number follows: "maths minus geometry", "minus" and "2 minus" stay quoted as not
       understood. "नेगेटिव" is now a negative-marking word with or without a number, as "negative"
       is ("नेगेटिव 1", "नेगेटिव चाहिए", "4 अंक नेगेटिव 1"). So the rows of decision 102 with
       minus, माइनस or नेगेटिव ("ank 4 minus 1", "अंक 4 नेगेटिव 1") read as "ank 4 negative 1":
       marks and negative marking, and "minus" is no longer quoted.
     - (b) A minus sign ("-", or "−" U+2212, which the tidy keeps as typed) glued to a number, the
       sign itself after a space or opening the message, reads as "negative " in the sign's place:
       "-1", "wrong -1", "physics -1", "-1 for wrong", "20 sawal -1". Only where that number would
       otherwise be the bare number, the count or the time, and only for a number from 1 to 5 (no
       exam takes 6 or more marks off): from 6 up the dash reads as before, so "-20" gives "Do you
       mean 20 questions or 20 min?" (or answers the open question), "physics -20" is Physics and
       20, and "2024 -25" the year 2024 and 25.
     - Unchanged by (b): a range or a split ("10-10", "20-25", "20 -25"; "-1 -2" is a range); a
       scheme ("+4 -1", "4 -1", "20 -1"); a number with a unit of its own, before or after it ("-20
       sawal", "sawal -20", "-2 min"); a count read around a name ("-1 percentage ke sawal"); years
       ("-2024"); a sign glued to the word or bracket before it ("set-2", "paper-1", "physics-1",
       "(-1)"); a dash followed by a space ("- 1"); the en dash ("–1"); a decimal ("-0.25"); every
       plus sign.
     - A number whose own unit word stands straight before it keeps its unit beside a negative
       mark, also with ":" or "-" between: "sawal 20 -1", "sawal 20 minus 1", "सवाल 20 माइनस 1",
       "questions: 20 -1", "time 30 -1", "ghante 2 minus 1" are 20 questions, 30 min or 2 hours,
       with the cannot-do line; the 1 is never asked about. Not when that unit word itself follows
       another number ("20 sawal 4 negative 1": the 4 is the scheme's), and not before a marks
       phrase ("sawal 20 marks" shows only the marks line). Its "negative" twins read the same
       ("sawal 20 negative 1" is 20 questions with the cannot-do line). *(Narrowed by the review
       R6, Dec 17: only for a whole number, and not when the unit word follows one of
       `PER_EACH_WORDS` (har, हर, each, every, per, prati, प्रति, pratyek, प्रत्येक), which makes it
       a mark per question. "sawal 0.25 negative marking", "min 0.5 negative marking", "har prashn
       1 negative marking" and "har minute 1 negative" give the cannot-do ending with nothing set,
       as before this rule.)*
     - Known and accepted (nothing wrong is set unless said): "(-1)", "-1 -2", "–1", "physics-1" and
       "paper-1" still give a bare number; "-0.25" is not read as negative marking; "sawal −20" with
       the long minus sign and "How long?" open asks "Do you mean 20 questions or 20 min?" ("sawal
       -20" is 20 questions); "2024 -25" and "2023 -24 ka paper", with a space before the dash, take
       the 25 or 24 as a number, not as a session; "sawal 4 negative 1 wale" is 4 questions with
       the cannot-do line, and so, with no number after the phrase, "sawal 1 negative marking" is
       1 question and "sawal 4 negative marking" 4 questions, with the cannot-do line (review R6,
       ruled leave); "maths minus 2 chapters" reads as negative marking; "20 -1" with nothing
       else is a scheme: nothing is set and the open question is asked again; "sahi par 4 galat par
       minus 1" leaves the 4 a free number (the window may ask "Do you mean 4 questions or 4 min?";
       with that question open it answers it), as its "negative" twin always did; when Gemini
       misreads the 1 of "physics minus 1" as a count, the phone no longer holds that number and the
       misread is kept (rare, not the phone's). The cannot-do ending keeps only the exam: a year, a
       paper type or "wrong questions" typed in the same message are not set ("2024 ka paper -1",
       "galat wale sawal minus 1"), as section 7.2 and decision 61 have it.
     - Pinned: `ct-ask-logic` "(fix 8 P-6a) 'galat par minus 1', 'माइनस 1', 'नेगेटिव 1', 'marks 4
       minus 1', '20 sawal minus 1' read as their 'negative' twin (negative marking; the 1 never a
       count, a time or a bare number); 'maths minus geometry', 'minus', '2 minus' as before",
       "(fix 8 P-6b) '-1', 'wrong -1', 'physics -1', '-1 for wrong', '20 sawal -1' read as their
       'negative 1' twin (never 1 question or 1 min); a range, a split, a scheme, 'set-2', '-2024',
       '-20 sawal', '- 1', '+4' as before", "(fix 8 P-6c a) a number with its own unit word before
       it keeps it before a negative mark: 'sawal 20 -1', 'सवाल 20 माइनस 1', 'questions: 20 -1',
       'time 30 -1', 'ghante 2 -1' are 20 questions / 30 min / 2 hours plus negative marking, the 1
       never read; '20 sawal 4 negative 1', '+4 -1', 'sawal 20 marks' as before" and "(fix 8 P-6c
       b) a glued minus sign is a negative mark only before 1 to 5: 'physics -20', '-20', '2024
       -25', '2023 -24 ka paper', '-6', '-10' read as before P-6; '-1', '-5', 'wrong -1', '20 sawal
       -1' still read as their 'negative' twin", and the N3 rows of "(fix 8 review R6) …"
       (decision 105 names the test). Mutants (`ct-ask-logic`): "minus 1" / "माइनस 1" a
       word not read again; "minus" read as negative marking though no number follows; "नेगेटिव"
       alone no negative-marking word again; "-1" / "wrong -1" a bare 1 again; a range's dash read
       as a negative mark; the own-unit exception off; a unit word that follows another number
       counted as the number's own; the unit one ":" / "-" away not seen (held by the rows
       "questions: 4 -1", "सवाल: 5 माइनस 1", "sawal-5 -1", "time: 5 -1", "ghante-2 minus 1": a
       number above 5 is freed by decision 106 whatever stands before it); the bound of 5 off;
       (review R6) a decimal taking its own unit ("sawal 0.25 negative marking" quotes "sawal");
       "har" no rate ("har prashn 1 negative marking" is 1 question).
104. **A bare number does not answer the open question against a typed unit of the other kind**
     (`read.ts`, "Replies to the open question": `untakenUnit`; changes section 7.4). Seen: with
     "How long?" open, "20 ganit ke sawal" was taken as 20 minutes; with AI reading on it could
     become 20 questions and 20 minutes. The student had typed a question word.
     - With "How long?" open, a lone number beside a question word that no number took ("20 ganit
       ke sawal", "20 कुछ मस्त के सवाल") is not the minutes. With "How big?" or "How many?" open, a
       lone number beside a minutes or hours word that no number took ("20 kuch mast minute", "20
       गणित के मिनट") is not the count. The number stays the bare number, as with nothing asked, and
       the window asks "Do you mean 20 questions or 20 min?".
     - A unit word is taken when a number bound it ("20 kuch 10 min": the 10's) or a numbered
       question holds it ("sawal no 4"). A one-letter unit standing alone is no unit word: "20
       rakho q ki jaldi hai" ("q" for kyunki) and "20 kar do, i m ready" still answer the open
       question.
     - A seconds word is no time unit here: with "How big?" or "How many?" open, "20, second
       attempt hai", "20, सेकंड शिफ्ट", "20 do, second time try kar raha" and "20 ganit ke second"
       are 20 questions, as before this rule (P-8b; only the minutes and hours units count).
     - Unchanged: "20", "20 kar do", "bas 20", "20 hi rakho" answer the open question; "20 sawal"
       and "20 min" carry their own unit; the fixed replies of 7.4.
     - Pinned: `ct-ask-logic` "(fix 8 P-8) with 'How long?' open, '20 ganit ke sawal' / '20 कुछ मस्त
       के सवाल' are not 20 min, with 'How big?' open '20 kuch mast minute' is not 20 questions: a
       bare 20, as with nothing asked; '20', '20 kar do', 'bas 20', '20 sawal', '20 min' as before"
       and "(fix 8 P-8b) a seconds word is no time unit for P-8: '20, second attempt hai', '20, सेकंड
       शिफ्ट', '20 do, second time try kar raha', '20 ganit ke second' with 'How big?' or 'How many?'
       open are 20 questions, as before P-8 (SSC MTS and JEE Main)". The row "20 ganit ke second"
       moved from the P-8 test to the P-8b test, the one existing row P-8b moved. Mutants
       (`ct-ask-logic`): the unit of the other kind not looked at ("20 ganit ke sawal" 20 min
       again); a lone one-letter unit counted; a seconds word counted as a time unit again.
105. **The marking scheme's "wrong" is not "only questions you got wrong"** (`read.ts`:
     `SCHEME_WRONG_WORDS`, `WRONG_FILTER_MARKERS`, `SCHEME_JOINERS`, `SCHEME_ANSWER_WORDS`,
     `SCHEME_UNREAD`, `SCHEME_ARTICLES`, `SCHEME_PUNCT`, `SCHEME_WALK_MAX`, the block "(fix 8
     P-10)" before the fixed words with `marksContextAt` and `schemeJoinerAt`, `mergeReadings`;
     `types.ts` `AskReading.scheme_wrong`; completed by P-12, Dec 17: the glued minus sign, "karne",
     "a" / "an"; narrowed by the review R6, Dec 17: a whole number above 5 stops the walk). Seen: "20 sawal 30 min negative
     marking for wrong answers" switched on the filter of the questions the student got wrong
     (`history: "wrong"`): the "wrong" of the marking scheme was read as the filter's word.
     - A one-word history match "wrong" whose word is wrong, galat or गलत (`SCHEME_WRONG_WORDS`) is
       the scheme's word, and sets no history, when both hold: (1) the word straight after it is not
       a filter marker (`WRONG_FILTER_MARKERS`: wale, wala, wali, waale, vale, vala, वाले, वाला, वाली,
       kiye, kiya, kie, किए, किये, hue, hua, huye, हुए, the, tha, thi, थे, था, थी, ones) and not a
       question word ("galat sawal"); and (2) a marks context is reached from it, to its right or to
       its left, over at most `SCHEME_WALK_MAX` = 5 joiners.
     - A marks context is a token of a marks or negative-marking phrase (also "minus 1", decision
       103) or a marks word as the reader takes it (decision 102). A cut word alone is none: "galat
       par 1 katega" stays the filter.
     - (P-12) A number of at most 5, whole or decimal, with a minus sign ("-" or "−") glued straight
       before it, the sign itself after a space or opening the message, and no unit word after the
       number, is a marks context too: decision 103's glued sign, here also when the message holds
       a second free number or the mark is a decimal. So "+4 for right, -1 for wrong", "sahi +4
       galat -1", "wrong: -1, right: +4", "galat par -0.25" and "20 sawal -1/4 for wrong" set no
       history ("right" and "sahi" stay quoted as not understood, as before). Not: "galat -20" and
       "galat -6" (above 5 the dash is a separator, decision 103: the filter stays), "galat -2
       sawal" (a unit of its own: 2 wrong questions), "galat - 1" (not glued), "galat 4-1" (the
       sign not after a space), "galat sawal -1" and "wrong ones -1" (a filter marker straight
       after the word), and "wrong:-1", "galat=-1", "galat(-1)" (the sign glued to the word, not
       after a space; known and accepted below).
     - A joiner is a word of `SCHEME_JOINERS` (par, pe, पर, ke, ka, ki, के, का, की, ko, को, for, per,
       each, every, har, हर, on, liye, लिए, me, mein, में, hone, होने, dene, देने, karne, करने), an
       answer word (`SCHEME_ANSWER_WORDS`: answer, answers, ans, jawab, javab, jawaab, uttar, उत्तर,
       जवाब), an article of `SCHEME_ARTICLES` (the, a, an) only on a walk to the left and only
       straight left of the English word "wrong" ("for the wrong answers", "negative marking for a
       wrong answer", "minus 1 for an wrong answer"; "any" is not in the list), a number with no
       unit word after it that is not a whole number above 5 (review R6; one side of a fraction,
       a "/" glued to it, always passes: "-1/8 for wrong"), or one of the signs of `SCHEME_PUNCT`
       (- − / : =). Anything else stops the walk: a comma, a full stop, a question mark, a bracket,
       any other word, a number with its own unit, a whole number above 5 that is no fraction's
       part (no exam takes 6 or more marks off, decision 106, so such a number is a count, and the
       wrong word stays the filter: "galat 20 negative marking", "मेरे गलत 20 नेगेटिव मार्किंग के
       साथ" and "my wrong answers 20 -1" keep "only questions you got wrong"; the 20 of the first
       two is read as decision 106 says: the open question's answer, or the bare number).
       "karne" / "करने" came with P-12: "galat karne par minus 1" ends exactly as
       "galat par minus 1" does; "galat karne wale sawal" (no marks context is reached) is the
       filter, as before.
     - On a walked path that reaches a marks context, the answer words and hone, होने, dene, देने,
       karne, करने (`SCHEME_UNREAD`) are not left over; the numbers on it are read by their own rules, as
       before. Another history phrase of the same message still counts. galti, galtiyan, mistake,
       mistakes, "got wrong" and गलती are never the scheme's word.
     - Examples: "20 sawal 30 min negative marking for wrong answers", "galat par minus 0.25" and
       "galat jawab par negative marking" set no history ("jawab" is not left over); "har galat
       jawab par minus 1" ends as "galat par minus 1" does. The filter as before: "galat sawal do", "jo
       galat kiye the wo 20 sawal", "galat par 1 katega", "sirf galat, negative marking ke saath"
       (the comma stops the walk), "galat jawab wale 20 sawal negative marking ke saath".
     - The AI half. The phone's reading carries `scheme_wrong: true` (optional, phone only, never
       sent to the function, never stored) when it read such a word, does not end, and its own
       history is not "wrong". `mergeReadings` drops Gemini's history "wrong" when the phone's
       reading carries it and the phone holds no history of its own; Gemini's history is taken as
       before when the phone read no scheme's word, and the phone's own filter stands. The merged
       reading does not carry the field.
     - Known and accepted: a "wrong" whose marks context is on its LEFT keeps an answer word on its
       right, off the walked path, left over. "galat sawal do, galat par minus 1" and "naye sawal,
       galat par minus 1", with no count, no time and no topic, end with the cannot-do line, and the
       filter typed in the same message is not set (decision 61). Also not read as the scheme (P-12,
       ruled leave), so the filter "only questions you got wrong" is on: a scheme said in a full
       English sentence with a verb between the words ("each wrong answer carries negative marking",
       "1 mark is deducted for each wrong answer", "wrong answers will get -1"), and "galat ho to
       minus 1", "agar galat to minus 1", "galat hua to minus 1" with a count beside them; a scheme
       with no sign and no marks word ("right 4 wrong 1", "sahi 4 galat 1"); "galti" or "mistakes"
       beside the scheme ("har galti par minus 1"); "har galat par 10 number katenge" ("number" is
       no marks word; the 10 is a free number). In each the student sees the filter on the one page
       before the test starts and can take it off there. Also known (review R6, ruled leave; each
       can be read two ways): a "no" after the scheme ("galat negative marking ke bina", "galat
       negative marking nahi", "galat -1 ke bina", "galat jawab negative marking ke bina") makes
       the word the scheme's, so no filter is set and "bina" or "nahi" is quoted as not
       understood; a number straight before the wrong word ("6 galat negative marking", "20 galat
       negative marking") does the same, the number read as any free number; a sign glued to the
       word ("wrong:-1", "galat=-1", "galat(-1)") keeps the filter, the 1 read as a plain number
       (the sign does not follow a space, the limit of decision 103's glued sign). The same page
       shows whether the filter is on, and it can be changed there.
     - Pinned: `ct-ask-logic` "(fix 8 P-10) a 'wrong' word of the marking scheme is not the 'my
       wrong questions' filter: '20 sawal 30 min negative marking for wrong answers', 'galat par
       minus 0.25', 'galat jawab par negative marking' set no history ('jawab' / 'hone' not left
       over; the rest as before); 'har galat jawab par minus 1' ends as 'galat par minus 1'; 'galat
       sawal do', 'jo galat kiye the wo 20 sawal', 'galat par 1 katega', 'sirf galat, negative
       marking ke saath', galti / mistakes and today's endings as before" and "(fix 8 P-10, AI half)
       a reading with the scheme's wrong carries scheme_wrong and the merge drops Gemini's history
       'wrong' for it; Gemini's history is taken as before when the phone found none, the phone's
       own filter stands, the merged reading never carries the field", and "(fix 8 P-12) the
       scheme's wrong through a glued minus, 'karne' and an article, and a percentage after the
       phrase: '20 sawal +4 for right, -1 for wrong', 'sahi +4 galat -1', 'galat par -0.25', 'galat
       karne par minus 1', 'negative marking for a wrong answer' set no history; 'negative marking
       25%' is the phrase's number again; 'galat -20', 'galat -2 sawal', 'galat - 1', 'galat 20-1',
       'galat sawal -1', 'a wrong question', '25% negative marking', 'negative marking 25' as
       before" (its percentage rows are decision 106's), and "(fix 8 review R6) 'galat 20 negative
       marking', 'मेरे गलत 20 नेगेटिव मार्किंग के साथ', 'my wrong answers 20 -1' keep the filter
       'wrong' (a whole number above 5 is never the cut's own); 'negative marking 25 per cent' is
       the mark; 'sawal 0.25 negative marking', 'har prashn 1 negative marking' end on the cannot-do
       line; '-1/8 for wrong', 'sawal 20 -1', 'sawal 4 negative 1 wale' as before" (its per-cent
       rows are decision 106's, its decimal and "har" rows decision 103's). Mutants (`ct-ask-logic`): the rule off; the
       marker check off; the walk not stopped by a non-joiner; a comma taken as a joiner; galti /
       mistakes / गलती also the scheme's word; the answer word on the path left over again; the
       merge guard off; (P-12) the glued minus no marks context; its bound of 5 off ("galat -20");
       its unit check off ("galat -2 sawal"); its glue check off ("galat - 1"); its
       sign-after-a-space check off ("galat 4-1" - in "galat 20-1" the 20 stops the walk by
       itself since the review R6); "karne" no joiner; only "the" an article;
       (review R6) a whole number above 5 walked again ("galat 20 negative marking" loses the
       filter); its fraction exemption off ("-1/8 for wrong" sets the filter again).
106. **An answer beside negative-marking words is still an answer; a number greater than 5 is
     never the negative mark** (`read.ts`: `bigForNegative` in the numbers, `replyNumber` and
     `marksFamilyOnly` before the cannot-do ending; completed by P-12, Dec 17: the percentage;
     widened by the review R6, Dec 17: "per cent").
     Seen: with "How many?" open, "20 negative
     marking ke saath" ended with the cannot-do line and the 20 was thrown away; "20, galat par
     minus 1" the same. And "negative 20" or "minus 20" took the 20 as the negative mark.
     - (a) An integer greater than 5 standing straight before or straight after a negative-marking
       phrase is not that phrase's number (no exam takes 6 or more marks off). It is read by the
       other rules like any other number: its own unit, a numbered noun, the answer to the open
       question, the bare number. "maths 20 negative marking", "physics negative 20" and
       "percentage minus 20" keep their 20 (asked about, or the open question's answer); "class 10
       minus 2" quotes "class 10". Unchanged: 1 to 5, a decimal ("7.5"), a fraction's number ("1/8
       negative marking"), the number of a marks phrase ("20 marks", "marks 100"), "minus 20 sawal"
       (its own unit); a sign scheme's other number is read as before. (P-12, Dec 17) Nor is a
       number freed that a percent sign, the word "percent" or (review R6) the two words "per
       cent" follow (`bigForNegative`): "negative marking 25%", "minus 25%", "negative 25%",
       "नेगेटिव मार्किंग 25%" say a quarter off and read as before this round (the cannot-do ending
       when nothing else was asked); "negative marking 33 percent" quotes "percent", as before, and
       "negative marking 25 per cent", "minus 25 per cent" quote "per cent" the same way, with the
       cannot-do line and nothing set. "negative marking 25" and "minus 25" stay a free 25, and "20
       negative marking 25%" and "20 negative marking 25 per cent" are still 20 (the answer, as in
       (b)).
     - (b) When every cannot-do code of the message is of the marks family (`negative_marking`,
       `marks`) and the message holds the one free number the reply block uses (`replyNumber`:
       exactly one unit-less number no rule took, an integer of 1 or more, with no "no" the reader
       cannot place and no off-topic words beside it), the reading does not end. The reply block
       does with the number what it always did: with "How big?" or "How many?" open it is the
       count, with "How long?" open the minutes, with nothing asked the bare number (the window asks
       "Do you mean 20 questions or 20 min?"). The cannot-do codes stay, so the window says "Marks
       and negative marking cannot be set yet." beside it. Examples: "20 negative marking ke
       saath", "20, galat par minus 1", "negative 20", "minus 20". Any other cannot-do code ends as
       before: "20 hard" gets the difficulty line and the question is asked again.
     - Unchanged: "negative marking", "5 negative marking" (the 5 is the mark: 1 to 5 stay marks,
       so with "How many?" open the question is asked again), "20 marks", "20 30 negative marking",
       "20 -1".
     - Known and accepted (P-12, ruled leave): a percentage BEFORE the phrase ("25% negative
       marking"): "25%" is quoted as not understood, beside the cannot-do line, as before this
       round; "25 प्रतिशत नेगेटिव मार्किंग": "प्रतिशत" is the topic Percentage and the 25 a free
       number (older than this round); after the phrase, too, only "%", "percent" and "per cent"
       count as a percentage (review R6, ruled leave: the other words clash with the topic):
       "negative marking 25 percentage" sets the topic Percentage and a free 25, "negative marking
       25 pratishat" a free 25 with "pratishat" quoted, and प्रतिशत, "pc" or "cent" alone are not
       read as a percent either; "1/4th negative marking" while "How many questions?" is open:
       the 1 is taken as the count (older than this round). In each the student sees what was set
       on the one page before the test starts and can change it there.
     - Pinned: `ct-ask-logic` "(fix 8 P-11 a) an integer greater than 5 is never a negative-marking
       phrase's number: 'maths 20 negative marking', 'physics negative 20', 'percentage minus 20'
       keep their 20 (asked about, or the open question's answer); 'class 10 minus 2' quotes 'class
       10'; 1 to 5, '7.5', '1/8', 'maths 20 marks', 'minus 20 sawal' as before" and "(fix 8 P-11 b)
       an answer beside negative-marking words is still an answer: '20 negative marking ke saath',
       '20, galat par minus 1', 'negative 20', 'minus 20' with 'How big?' open are 20 questions plus
       the cannot-do line (the minutes with the time question open, a bare 20 with nothing asked);
       'negative marking', '5 negative marking', '20 marks', '20 hard', '20 30 negative marking',
       '20 -1' as before", the percentage rows of "(fix 8 P-12) …" and the per-cent rows of "(fix 8
       review R6) …" (decision 105 names both tests). Mutants (`ct-ask-logic`): (a) off for the number before the phrase; off for the
       number after it; also for a marks phrase ("20 marks" leaves a free 20); a fraction's number
       taken from it ("maths 10 reasoning 10, 1/8 negative marking" loses its split); (b) off ("20
       negative marking ke saath" ends again); for every code ("20 hard" no longer ends); (P-12)
       the percentage freed again ("negative marking 25%" quotes "25%"); (review R6) "per cent"
       freed ("negative marking 25 per cent" asks about 25).
107. **The hub of a returning student at larger text: "Practise my N wrong" and Resume**
     (`MistakesCard.tsx`, `ContinueCard.tsx`, one className each; completes decision 89).
     - Seen (W-9): a returning student, with an unfinished test and a result with wrong answers,
       at 320 px with 150 % text got a hub 344 px wide, and at 360 px with 200 % text 457 px. The
       button "Practise my N wrong" of the older "Your mistakes" card could not wrap: the shared
       Button's base is `whitespace-nowrap` and the card gave it a fixed `h-11`. Now its className
       is `"h-auto min-h-11 whitespace-normal py-2 text-center [text-wrap:balance] rounded-xl px-4
       font-semibold hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted"`
       (it was `"h-11 rounded-xl px-4 font-semibold …"`): the label wraps, centred, and the page is
       320 and 360 px wide there. At 360 px with 200 % text the label takes three lines ("Practise /
       my / 4 wrong"), fully inside the button. At normal size it is one line, 44 px high, as before.
     - Seen (W-10, found once W-9 was in): at 360 px with 200 % text, Resume on the Continue card
       was 237 px wide in a content box of 198 px and stuck out past the card's left edge. It had
       `h-11 px-5` on the shared Button (`gap-2`, an icon of 1rem), so its side padding, gap and
       arrow grew with the text. Now its className is `"h-auto min-h-11 max-w-full flex-wrap
       gap-[min(0.5rem,8px)] rounded-xl bg-[#6C3EF4] px-[min(1.25rem,20px)] py-2 font-semibold
       text-white shadow-md shadow-[#6C3EF4]/20 hover:bg-[#5B2FE3]"` (it was `"h-11 rounded-xl
       bg-[#6C3EF4] px-5 font-semibold text-white shadow-md shadow-[#6C3EF4]/20
       hover:bg-[#5B2FE3]"`): the padding and the gap stop at their normal 20 px and 8 px, and the
       button keeps to its card. At 360 px with 200 % text it is one line. While it loads after a
       tap (the spinner stands in it too) its arrow moves under the word, and the Continue card is
       24 px taller for that moment. At 320 px with 200 % text the arrow sits under the word all the
       time. At normal size nothing changed.
     - Unchanged and cited: decision 92's exception (at 320 px with 200 % text the page is 344 px
       wide because of the site's top bar, before and after).
     - Known and accepted, older than this build: the class `shadow-[#6C3EF4]/20` on Resume makes
       no purple tint (the computed shadow is the theme's grey, before and after); at 768 px with 200
       % text the page is 973 px wide because of the library's tab row (Mock Exams / My Live Exams /
       Custom Tests), which is not this feature's and not a promised size (the promise is for phones:
       320 and 360 px); the titles of cards under "My custom tests" break inside words at 360 px
       with 200 % text, without widening the page.
     - Pinned: `custom-tests-hub` "larger text: a returning student's 'Practise my N wrong' wraps
       inside the screen; at normal size one line of at least 44 px" and "larger text: Resume stays
       inside its Continue card; at normal size one line of at least 44 px" (jsdom has no layout:
       they pin the classes the buttons render with, and the absence of `whitespace-nowrap`, `h-11`,
       `px-5`, `gap-2`); the widths are on the preview shots "hub-returning-320-150",
       "hub-returning-360-200" and "hub-returning-360-200-resume" (`ct-preview.local`).
108. **The admin's "Messages per student per day" set to 0** (`copy.ts` `failDailyLimit`;
     section 11). Seen: with the number at 0, the first message of a conversation got "You have
     sent 0 messages to the AI today, the most for one day. You get 0 more tomorrow." The student
     had sent nothing.
     - For 0 (`sent <= 0`) the line is the site-limit sentence, "The AI cannot read more messages
       today.", with its usual tail ("Here is what MockSetu understood. Check it before you start."
       when something was understood, else the example and "Or close this window and tap Build a
       test."), said once in a conversation, as the day's-limit line always was. Every other number
       is as before: with 1, "You have sent 1 message to the AI today, the most for one day. You get
       1 more tomorrow."; with 20, "20 messages". `talk.ts` is not touched.
     - Known and accepted: with the number at 0, "The AI cannot read more messages today." can be
       said twice in one conversation, once as the student's daily line and once as the site's line
       (each has its own "said once" flag); it needs the admin to change the settings during the
       day.
     - Pinned: `ct-ask-rules` "(fix 8, Q-1) the admin's messages per student per day set to 0: the
       day's limit says the site's sentence, never 'You have sent 0 messages'; 1 and 20 as before".
       Mutant (`ct-ask-rules`): the day's limit of 0 says "You have sent 0 messages" again.
109. **After the day's test limit is met in a chat, the window offers nothing more** (`talk.ts`:
     `emptyView`, the guard of `talkStep`, the test-limit branch of `onReading`; `turn.ts`:
     `undo()`, `showHeld`; completes decisions 48 and 88). Seen: the reply with the line "You have
     reached today's limit for custom tests. Try again tomorrow." still offered "Undo that"; the
     Undo led to a "Which exam?" whose taps did nothing, still dead the next day in the same open
     page.
     - Once the server refuses a message with `test_limit` in a conversation, the reply with the
       test-limit line offers no "Undo that", no question, no answer buttons (also none an earlier
       message of the same run gave, such as "Make a short test on one subject" or "Use Practice
       mode"), no Skip and no See, and the box is off (decision 88). Links that lead out of the
       window and came with an earlier reading of the same run ("Open My tests", the library) stay,
       and they work.
     - Every later Undo, tap, Skip, See, late filter count or message changes nothing on the screen.
       In `talk.ts` every view after the limit has `undo: false` (`emptyView`: `!!state.undo &&
       !state.testLimit`), `talkStep` takes no tap, Skip, See, undo or filtered count while
       `state.testLimit` is set, and a reading gives the view with `canSend: false, undo: false`.
       In `turn.ts` the session's `undo()` does nothing after the limit, and the one reply of a run
       that met it drops the answer buttons of earlier readings.
     - The window stays like this until the page is loaded again or another account signs in;
       closing and opening it does not change it. Conversations with no `test_limit` refusal are
       unchanged: the day's message limit, for one, still offers "Undo that".
     - Known and accepted: the window of a page left open overnight stays closed the next day until
       the page is loaded again. When AI reading ended an earlier message of the same run as
       distress, the student sees the helpline reply alone, the box off and no limit line (decision
       96, as before). Called from code, `tap()` and the hand-off are not guarded on the limit; the
       screen offers neither.
     - Pinned: `ct-ask-rules` "(fix 8 S-1) a: the test limit met while an Undo point is held: the
       test-limit line, no 'Undo that', no question, nothing to send", "(fix 8 S-1) b: after the
       test limit an undo, a tap, Skip, See, a late filter count or a reading changes nothing and
       offers nothing" and "(fix 8 S-1) c: the control, the day's message limit in its place: 'Undo
       that' is offered and takes the step back as before"; `ct-ask-turn` "(fix 8 S-1) d: two kept,
       JEE Main tapped, the server refuses test_limit — no 'Undo that'; the session's undo changes
       nothing; 'Which exam?' does not come back; a tap, Skip, See do nothing; no further call" and
       "(fix 8 S-1) e: a run's one reply that meets the test limit offers no answer an earlier
       reading of the run gave ('Make a short test on one subject', 'Use Practice mode'); its lines
       are as before". Mutants: every view after the test limit offers "Undo that" again; the step
       that meets the test limit offers it again; an undo after the test limit is taken again; a
       late filter count after the test limit asks again (`ct-ask-rules`); the session's undo after
       the test limit starts a turn; a run's reply that meets the test limit keeps an earlier
       reading's answer (`ct-ask-turn`).
110. **The line under the box is one link to the privacy page** (the owner, 2026-12-17, with the
     feature live: "remove this and simply write read privacy policy page before using it etc or
     something else and redirect them to that privacy policy page"; `AskBox.tsx` `Policy`,
     `copy.ts` `boxPolicy`, `types.ts` `ASK_POLICY_ANCHOR` / `ASK_POLICY_HREF`,
     `src/pages/PrivacyPolicy.tsx`; changes decisions 18, 32, 51, 63, 66, 85, 88 and 92 where
     they speak of the line's words). Before: "Google's AI may read this. Do not type name,
     phone, e-mail." — a button that opened a longer text, open the first time on a phone and
     remembered in `localStorage['ct-ask-privacy-v1']`, not drawn while the keyboard was open —
     or "Read on your phone. Nothing is sent to Google." when AI reading was not in use. Now:
     - **One line, always, the same in every state**: "Read our Privacy Policy before using
       this." (`boxPolicy`). The whole line is a link (`<a>`, underlined, a 44 px row, outside
       the form so a tap never sends) to `/privacy-policy#create-custom-test-with-ai`
       (`ASK_POLICY_HREF`), opened in a **new tab** (`target="_blank"`, `rel="noopener
       noreferrer"`): a link in the same tab would leave the hub and lose the thread and what
       is typed.
     - **The privacy page** carries `id="create-custom-test-with-ai"` on the paragraph of
       section 12.6 (the id on the page and `ASK_POLICY_ANCHOR` must stay the same; pinned)
       and, once when it is drawn, goes to the part its address names: the browser's own jump
       runs before the page is drawn and finds nothing. This holds for every part of that page.
     - **Gone**: `boxPrivacyShort`, `boxPrivacyFull`, `boxPhoneOnly` (`copy.ts`),
       `privacySeen`, `markPrivacySeen` (`handoff.ts`), `ASK_PRIVACY_SEEN_KEY` (`types.ts`). A
       phone that has the old mark keeps a `"1"` nobody reads.
     - **Not changed**: the state `under` (`"ai"` / `"phone"`, `turn.ts`) and every rule on it.
       A message typed while it is `"phone"` is never sent (decision 85), the status is asked
       as before, the first open still waits up to 1.5 s for it (decision 63). The line carries
       the state as `data-ask-under`; the tests read it there. The tests of `ct-ask-turn` and
       `ct-ask-rules` still say "typed under 'Nothing is sent to Google'": that is the state's
       name now, not words on the screen.
     - **What the window no longer says**: that Google's AI may read a message, and "do not
       type name, phone, e-mail". Both are on the privacy page (12.6). A message in which the
       app finds an e-mail address, a phone-like number or a date of birth is still not sent
       (section 7.1). A name alone was never caught; the line was the guard for it (decision
       32), and that guard is now the privacy page. The owner was told this in one sentence.
     - Pinned (`ct-ask-screen`): "the line under the box: one link to the privacy page's part
       on this window, in a new tab, a 44 px row; …", "the privacy page carries the part the
       line leads to: …", "(final) the keyboard open: the box and its copy take the lower cap
       max-h-20 and the line under the box stays; …", and five mutants (the state mark, the new
       tab, `rel`, the address, the row's height). `ct-ask-rules`: the two functions are gone.
       Pictures at 360 px: the window (first open, a summary, the keyboard open) and the
       privacy page landing on the paragraph.

## 14. Module interfaces

One message, start to end. The window only waits and draws; every step below is plain code.

```
raw text
  → tidy.ts   tidy()                       the tidied text (what is sent, what is checked)
  → read.ts   readMessage()                the phone's reading; an ending stops here
  → when 7.3 allows:
      outline.ts  buildOutline(), buildRequest()
      service.ts  askCall()                the one network call
      read.ts     readReply()              checks 8, 10, 11 of section 5
      read.ts     mergeReadings()          plan 12.4; check 13
  → talk.ts                                applies the change (spec.ts), says what to show,
                                           asks the next question
  → "See your test": handoff.ts → the builder's boot branch → quick.ts askDraft()
```

`turn.ts` is that path as one function the window calls; the window never calls the reader, the
outline or the service by itself.

**Exports other builders rely on. These names and shapes are fixed; everything else in a module
is its builder's own design** (the window is written after the library and reads the real
exports).

| Module | Fixed exports |
|--------|---------------|
| `tidy.ts` | `tidy(raw: string): AskTidied`. `AskTidied` is declared there and has at least `raw: string` and `text: string` (the tidied text: lower case, digits 0–9, number words as digits; this is `AskRequest.message`; the personal-details check reads a cleaned copy of it, section 7.1) and its `tokens: AskToken[]`. `AskToken = { kind: "word" \| "num" \| "punct"; t: string; o: string; s: string; n: number \| null; gap: boolean }`: `t` as it stands in the tidied text, `o` the student's own word(s) lower case and folded (names are read on this), `s` the word as typed, lower case and NFC, not folded (what a left-over phrase quotes, decision 80; matching never reads it), `n` the value of a number, `gap` whether whitespace stood before it |
| `words.ts` | `isPersonal(text: string): boolean` (section 7.1, on the tidied text); `normKey(name: string): string` (the port of the database's `syllabus_norm_key`) |
| `read.ts` | `readMessage(input: AskReadInput): AskReading` with `AskReadInput = { tidied: AskTidied; exams: AskExamRef[]; spec: AskSpec; asked: AskQuestionId \| null; index: CtTreeIndex \| null; reread?: boolean }` — `exams` is the library's exams in the bank's order; `index` is the settled exam's tree index (`tree.ts buildTreeIndex`), null while no exam is settled; `reread: true` marks a kept message read again after an exam tap: a missing exam's name in it is set aside and endings 5 and 6 cannot fire. `readReply(input: { parse: AskForm; sent: AskOutlineSent; tidied: AskTidied; spec: AskSpec; exams: AskExamRef[] }): AskReading` (`by: "ai"`). `mergeReadings(phone: AskReading, ai: AskReading): AskReading`. `AskReading` (`types.ts`) has the optional field `scheme_wrong?: true`: phone only (never sent to the function, never stored), set on a phone reading that does not end, read a "wrong" of the marking scheme and holds no history "wrong" of its own; `mergeReadings` reads it and the merged reading never carries it (decision 105) |
| `outline.ts` | `buildOutline(index: CtTreeIndex, category: string): AskOutlineSent \| null` (null = no outline fits, section 3); `knownOf(spec: AskSpec): AskKnown`; `buildRequest(input: { today: string; exam: AskExamRef; exams: AskExamRef[]; sent: AskOutlineSent; spec: AskSpec; asked: AskQuestionId \| null; message: string }): AskRequest \| null` (null = the body would pass 36 KB) |
| `spec.ts` | `emptySpec(): AskSpec`; the rest is its builder's design |
| `talk.ts`, `handoff.ts` | their builder's design: pure, no React, no network; storage only through a `Storage`-like argument. `talk.ts` takes an `AskReading` (already merged) or a tapped `AskOffer` and returns the new state and what to show. `talk.ts` also exports `askNothing(state: AskTalkState): AskTalkState`: the state with no question open (`open`, `offers` and `misses` cleared, everything else as it was; the same object when nothing is open); `turn.ts` calls it behind the distress reply of a run (decision 97) |
| `quick.ts` | `askDraft(spec: AskHandoffSpec, input: AskDraftInput): AskDraftResult \| null` (section 9.3) |
| `service.ts` | `askCall(request: AskRequest, opts?: { signal?: AbortSignal }): Promise<AskReply>` — never throws: any 401 → `{ok: false, code: "signed_out"}`; a reply without the shape of 4.3, a network error or `ASK_PHONE_WAIT_MS` passing → `{ok: false, code: "ai_failed"}`. It also keeps "stop calling for today" (plan 12, 17) |
| `settings.ts` | reads `CtGate.ask`; says who sees the button (section 9.1) |
| `api.ts` | `ctAskStatus(): Promise<AskStatus \| CtRefused \| null>` → `call("ct_ask_status", undefined)`; `ctAskNote(keys: AskPhoneKey[]): Promise<AskNoteResult \| CtRefused \| null>` → `call("ct_ask_note", { p_keys: keys })`. `null` = cannot say: the SQL file is not pasted (the function is not there); it is not asked again for five minutes and is never an error on screen |
| `components/ctAsk/AskWindow.tsx` | default export `AskWindow` and `AskWindowProps = { open: boolean; onClose: () => void; bank: CtBank; limits: CtLimits; category: string \| null; onCategory: (key: string) => void; onLogin: () => void; myTests?: boolean \| null }`. The hub renders it once, only while a student is signed in, and keeps it mounted while the hub is on screen (the thread lives inside it; a sign-out the page sees unmounts it, decision 90); `open` follows the address; `category` is the hub's exam when one is settled, else null; the hand-off and "Open the mock library" navigate by themselves with `replace`; `onClose` is Close, Escape, a click outside the panel (from 768 px) and "Open My tests" (which then moves focus to the hub's `#ct-my-tests` heading); `onLogin` is the hub's `askLoginAgain`: it first ends the session this phone holds, then leaves the note and goes to log in (decision 90); `myTests` is what "My custom tests" shows: `true` saved tests, `false` the list is loaded and empty, `null` the hub cannot say (loading, or the read failed), absent = as `true` (decision 86). The hub passes `list ? list.tests.length > 0 : null`. On close, focus goes back to the element that had it when the window opened, else to the hub's AI button (decision 88) |
| `turn.ts` | `createAskSession(config: AskSessionConfig): AskSession`; `askLiveIo(opts: { tree: (scope: CtScope) => Promise<AskTurnTree>; account: () => string \| null; storage?: AskStorage \| null }): AskTurnIo`; helpers `askExamsOf(bank): AskExamRef[]` (the library's exams in the bank's order, each in its default language), `askScopeOf(exam, filters?): CtScope` (no nodes: ticking costs no request), `heldOutcome(why, perStudent): AskAiOutcome`. Types below. Never throws: a failed I/O ends as state; the session part touches no global; `close()` leaves no timer. Inside the session (not exported): `sentRereads: Set<string>`, the tidied texts a re-read has sent to AI reading in this thread (decision 98), and `rereadEndings: Map<string, AskReading>`, the distress, stress or off-topic reading that text's one call came back with (decision 99); `restart()` empties both, and the turn in progress (`pending`) holds a copy of each (`sent`, `endings`) that `close()` puts back (decision 46) |
| `AskSessionConfig` | `{ bank: CtBank \| null \| undefined; limits: Pick<CtLimits, "max_questions" \| "max_minutes">; category: string \| null; perStudent?: number \| null; myTests?: boolean \| null; io: AskTurnIo; onExam: (category: string) => void; onHandoff: () => void; onLogin: () => void }`. `category` is the hub's exam when settled; `perStudent` is `askSettings(gate).per_student`, read once when the session is created (decision 53); `myTests` is the value `AskWindowProps.myTests` has when the session is created, later values come through `setMyTests` (decision 86); `onExam` follows a tapped exam and an undo across one (the hub's `onCategory`); `onHandoff` navigates to Your test with `replace`; `onLogin` is the hub's note and `loginTo`, after the hub ends this phone's session (decision 90) |
| `AskTurnIo` | `{ status: () => Promise<AskStatus \| CtRefused \| null>; note: (keys: AskPhoneKey[]) => Promise<unknown>; call: (request: AskRequest, signal: AbortSignal) => Promise<AskReply>; learnt: (now: number) => AskHeld \| null; tree: (scope: CtScope) => Promise<AskTurnTree>; account: () => string \| null; now: () => number; setTimer: (fn: () => void, ms: number) => unknown; clearTimer: (handle: unknown) => void; storage: AskStorage \| null }`. `AskTurnTree = CtTree \| CtRefused \| null \| undefined` (anything but a tree is a failure). `askLiveIo` wires `ctAskStatus`, `ctAskNote`, `askCall`, `askStopToday`, `Date.now`, `setTimeout` and `sessionStorage` |
| `AskSession` | `{ subscribe(listener): () => void; getSnapshot(): AskSessionSnapshot; open(): Promise<void>; close(): void; send(text): Promise<void>; tap(offers: AskOffer[]): Promise<void>; undo(): Promise<void>; skip(): Promise<void>; see(): Promise<void>; setHubExam(category: string \| null): void; setMyTests(value: boolean \| null \| undefined): void; login(): void; setLibrary(bank, limits): void }`. `open` asks the status; `close` sends the note and cancels a turn in progress (a turn is all or nothing, decision 46); `setHubExam`, `setMyTests` and `setLibrary` may be called from an effect on every render (the same values do nothing); `setMyTests` keeps `true`, `false` or `null` (anything else is "never told"), emits nothing, reaches the next message only and is carried across close and open (decision 86); `login` sends the note, then calls `onLogin` |
| `AskSessionSnapshot` | `{ open: boolean; thread: AskThreadItem[]; view: AskTalkView \| null; exam: AskExamRef \| null; busy: boolean; slow: boolean; under: AskUnder; left: number \| null; canSend: boolean; unsent: string \| null; soFar: string \| null }`. The same object until something changes. `slow` = busy for `ASK_STILL_READING_MS` (3 s); `under` = `"ai" \| "phone"`; `unsent` = a message the window closed on, to put back in the box; `soFar` = the test so far in one line, null while nothing but the exam is known |
| `AskThreadItem` | `{ id; kind: "opening"; exam: AskExamRef; examples: AskExamples \| null; intro: boolean }` · `{ id; kind: "intro" }` (the three sentences alone, first in a thread that starts with "Which exam?") · `{ id; kind: "student"; text }` · `{ id; kind: "tap"; offers: AskOffer[] }` · `{ id; kind: "undo" }` · `{ id; kind: "reply"; view: AskTalkView }` · `{ id; kind: "trouble"; exam: AskExamRef \| null }`. `AskExamples = { english: string; hindi: string; noTimer: string }` (from `talk.ts askExamples`) |
| `AskTalkView` (`talk.ts`) | `{ lines: string[]; question: AskQuestionView \| null; extras: AskOffer[]; links: AskLink[]; skip: boolean; summary: string \| null; undo: boolean; need; reread: string \| null; rereads: AskReread[]; examTap; opening; handoff; canSend: boolean; ending: AskEnding \| null }`; `rereads` is every kept message, in the order typed, to be read again against the exam just tapped or named, each with its `leave` when an answer was tapped after it (decision 93); `reread` is the text of the first (an older, single-message hand-back that `ctAskEval.mjs` still reads); `AskQuestionView = { id: AskQuestionId; text: string \| null; offers: AskOffer[]; note: string \| null; many: boolean }`; `AskLink = "library" \| "my_tests" \| "login"` |
| `AskTalkInput` (`talk.ts`) | `{ kind: "reading"; reading: AskReading; text: string; ai?: AskAiOutcome; reread?: boolean; underPhone?: boolean; leave?: AskTappedSetting[] }` · `{ kind: "tap"; offers: AskOffer[] }` · `{ kind: "filtered"; key: string; index: CtTreeIndex }` · `{ kind: "undo" }` · `{ kind: "skip" }` · `{ kind: "see" }`. `reread: true` marks a kept message read again after its exam was tapped or named: one step with that tap (no Undo point of its own, no miss); `underPhone: true` marks a message typed while the line under the box said nothing is sent to Google (kept, it stays so); `leave` (read only with `reread: true`) lists the settings an answer tapped after the message was typed set: the reading's word on them is not applied (decision 93) |
| `AskKept`, `AskReread`, `AskTalkContext` and the talk state (`talk.ts`) | `AskKept = { text: string; aiRead: boolean; underPhone: boolean }`: a message kept while "Which exam?" is open; `aiRead` = AI reading already read it, `underPhone` = it was typed under "Nothing is sent to Google"; either keeps its reading on the phone alone (decisions 47, 82, 85). The talk state holds `kept: AskKept[] \| null` (at most five), and the Undo snapshot holds it too. `AskTappedSetting = "mode" \| "history"`; `AskTappedOver = Partial<Record<AskTappedSetting, AskKept[]>>`; `AskReread = AskKept & { leave?: AskTappedSetting[] }`: the talk state's `tappedOver: AskTappedOver \| null` names, for each answer tapped while messages are kept, the entries it is newer than (by identity; in the snapshot too; cleared whenever nothing is kept), and a re-read entry carries `leave` (decision 93). `AskSizeNotes = { questions: string[]; time: string[]; count: string[] }`: the talk state's `sizeNotes`, the notes about the size of the test the step just taken said, never in the view (`count`: the over-the-limit line of the questions, decision 101; `time`: the minutes' limit line; `questions`: the other notes); `turn.ts` reads it for the one reply of a run (decision 96). `talk(prev, input, ctx)` is the export; it runs the step (`talkStep`, internal) and then lets go of `tappedOver` when nothing is kept. `AskTalkContext = { exams; index; facets; limits; pace; myTests?: boolean \| null }`, the last field as in decision 86. `capExtras(question: AskQuestionView \| null, extras: AskOffer[]): AskOffer[]` is exported: at most five answers in view (exam, topics and one subject excepted), the extras give way first; `talk.ts` and the one reply of decision 87 use the same rule. The cannot-do lines are made by `cannotDoLines(codes, view, ctx)` (internal), which reads `ctx.myTests` |
| `admin.ts` | calls (the only file under `src/` that calls `rpc("admin_ct_…")`, three literal calls): `loadAskAdmin(): Promise<AskAdminLoadResult>` (`admin_ct_ask_stats`), `saveAskSettings(patch: Partial<AskSettings>, queryClient?): Promise<AskSaveResult>` (`admin_ct_ask_settings_set { p_settings }`), `setAskTester(email, on): Promise<AskTesterChange>` (`admin_ct_ask_tester_set { p_email, p_on }`), `runAskCheck(): Promise<AskCheckOutcome>` (the function's Check, 4.4). Results are flat (`{ ok, reason?, message?, … }`), not unions. Pure helpers: `askDraftFrom`, `parseAskLimit`, `askLimitRange`, `askLimitProblem(draft): string \| null`, `askPatchFrom(draft, saved)`, `askTesterRefusal`, `readCheckReply`, `askVersionMatches`, `askCheckRows`, `askOwnKeyRefused`, `askOwnKeyNote(tallyToday, reply)`, `fmtAskWhen`, `askLastGood`, `askStatsView(stats): AskStatsView`. Constants: `ASK_ADMIN_EXTRA` (section 11), `ASK_LIMIT_KEYS`, `ASK_LIMIT_LABELS`, `ASK_SWITCH_LABELS`, `ASK_OWN_KEY_REFUSED_STATUSES` (400, 401, 403, 404), `ASK_FAIL_KEYS`, `ASK_SPEED_KEYS`, and `ASK_MIGRATION` re-exported from `types.ts` (it reads `ASK_LIMIT_RANGES` and `ASK_SWITCHES` from `types.ts` too, but does not export them). Types: `AskLimitKey`, `AskDraft` (`{ mode; per_student: string; per_day: string }`, the form: not the box's `AskDraft`), `AskKeyRow`, `AskStatRow`, `AskStatsView = { rows; heaviest; ownKeyRefused }` |
| `components/admin/CustomTestsAskSettings.tsx` | default export, no props; the card in the Settings tab right after the Custom tests card. It calls only `admin.ts` |
| `components/ctAsk/AskButton.tsx` | default export `AskButton` with `AskButtonProps = { onOpen: () => void; off?: boolean; offReasonId?: string; className?: string }`; `ASK_BUTTON_HINT_ID = "ct-ask-button-hint"`. It only draws; `onOpen` is not called while `off` |
| `components/customTests/hub/HubStartBlock.tsx` | the new prop `ask?: { off: boolean; onOpen: () => void } \| null`: `AskButton` directly under Build a test, with `offReasonId` the amber line's id when `off` and a `blockedLine` are both set; null or absent draws nothing, and the block is then what it was before the slot existed |
| `components/ctAsk/AskBody.tsx` | `AskHost(props: AskHostProps)` (named export; draws nothing; keeps the session), `AskHostProps = AskWindowProps & { onReady: (handle: AskHandle) => void }`, `AskHandle = { session: AskSession; draft: AskDraft }`, `AskBodyProps = { handle: AskHandle; keyboard: boolean; visibleHeight?: number \| null; onClose: () => void; closeTo: (elementId: string) => void }` (`visibleHeight`: the visible height in px while the on-screen keyboard is open, else `null`; decision 79), default export `AskBody`. Both load lazily; the frame imports neither statically |
| `components/ctAsk/AskThread.tsx` | default export (a `forwardRef` to the log's `div`), `AskThreadProps = { thread: AskThreadItem[]; busy: boolean; slow: boolean; canSend: boolean; exam: string \| null; soFar: { id: number; line: string } \| null; summary: { id: number; line: string } \| null; note: { id: number; line: string } \| null; extras: { id: number; offers: AskOffer[] } \| null; onExample: (text: string) => void; onTap: (offers: AskOffer[]) => void }`. `exam` is the conversation's exam category: an opening of another exam keeps its words but draws no examples (decision 88). `summary` and `note` are the card's line and the open question's note, said (hidden from sight) in the reply with that id, the newest, while they are on screen (decision 88); `AskBody` computes them from the live view. Every reply is `relative` |
| `components/ctAsk/AskOpening.tsx` | default `AskOpening`, `AskOpeningProps = { exam: AskExamRef; examples: AskExamples \| null; intro: boolean; canSend: boolean; onExample: (text: string) => void }`; named `AskIntro` (no props), `EXAMPLE_BUTTON` (a class string) |
| `components/ctAsk/AskAnswers.tsx` | default `AskAnswers`, `AskAnswersProps = { view: AskTalkView; keyboard: boolean; onTap: (offers: AskOffer[]) => void; onUndo; onSkip; onSee: () => void; onLink: (link: AskLink) => void }`; named `OneTap` (`{ offers; onTap }`, also used by the thread for the extra answers) |
| `components/ctAsk/AskBox.tsx` | default `AskBox`, `AskBoxProps = { draft: AskDraft; canSend: boolean; blocked: boolean; unsent: string \| null; under: AskUnder; keyboard?: boolean; onSend: (text: string) => Promise<void> }`; type `AskDraft = { text: string; restored?: string \| null }`. `keyboard`: the on-screen keyboard is open, so the box and its mirror take `max-h-20` instead of `max-h-32` (decision 88). `under` only marks the line under the box (`data-ask-under`): the line is one link to `ASK_POLICY_HREF`, the same in both states (decision 110). `blocked` switches the box off with `readOnly` and `aria-disabled`, never `disabled` (decision 88); Enter while composing (`isComposing`, or `keyCode` 229) never sends |
| `components/ctAsk/AskSummary.tsx` | default `AskSummary`, `AskSummaryProps = { line: string; keyboard: boolean; onSee: () => void }` |
| function `ask.ts` | its copies of the shared constants under **the same names** as `types.ts` (`ASK_OUTLINE_LINE`, `ASK_EMAIL`, `ASK_DIGIT_RUN`, `ASK_PERSONAL_DIGITS`, `ASK_PERSONAL_GROUP`, `ASK_DATE_DIGITS`, `ASK_DATE_WORDS`, the enum lists, the sizes, `ASK_REPLY_STATUS`, `ASK_FUNCTION_VERSION` …), so the parity test compares name by name; `isPersonal(text: string): boolean`; `checkRequest(body: unknown): AskRequest \| null` (section 4.2, personal details included) |

The parity test (`ct-ask-function`) bundles `types.ts` + `words.ts` and the function's `ask.ts`,
compares every shared constant by name, and runs both `isPersonal` over the table of 7.1 and
every `text` of the golden set: the two must always agree. `ct-ask-eval` [2] passes every request
the phone builds through the function's own `checkRequest`, and `ct-ask-journey` ([J9 · the whole file]) does the same for every request the window makes end to end.
