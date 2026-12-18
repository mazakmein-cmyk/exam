# Upload the answer key (screenshot or JSON) — setup and how it works

"Upload key" in the creator's **Answer key** dialog replaces a paper's answers
in one go, from the answer key printed at the end of the paper. It changes
answers, and a question's type or options only where the key's answer cannot
fit the question as it is (see "the key can change the type" below): a
question that is numeric or text after the save loses its options. It never
changes a question's text, a filled option of a question that keeps its
options, or a section. Nothing is saved until the
creator has seen a summary and pressed **Save N answers**.

There are two ways in, and both end in the same summary:

**Screenshot or photo.** The creator drops, picks or pastes (Ctrl+V) a picture
of the key, such as the "ANSWER KEYS" grid of a JEE paper. The browser shrinks
it if needed and sends it to the edge function `answer-key-extract`, which asks
Gemini to copy the key out of the picture: every printed question number with
its answer exactly as printed. Gemini never solves anything and never decides
what a value means for the paper. This way is shown only to creators who have
the **AI grant** (`profiles.can_use_ai_import`, the same switch as "Import with
AI"), and the function checks that grant again on every request.

**JSON from ChatGPT.** Everyone can use this one. The creator gives ChatGPT (or
any AI chat) the prompt on `/answer-key-json-guide` together with the key, and
pastes the reply, or picks a `.json` file, into the dialog. The browser reads
it on the spot; no function and no Gemini call are involved. The guide page
lists the steps and the JSON format.

## How the answers are matched to the questions

The screenshot reply and the JSON both become one list of `{ question number,
answer as printed }`, grouped under section headings when the key has them. The
browser then matches that list against the paper (`src/lib/answerKeyImport/`,
`keyMatch.js`). The rules that matter:

- **The question's own type reads the value first, and the key can change the
  type.** A JEE key prints "1. (4)" for a choice question and "22. (2035)" for
  a numeric one, in the same way. On a choice question "4" is **option 4**
  (stored as the index 3); on a numeric question "2035" is the **number** 2035.
  Gemini's "option / number / text" label rides along as a hint only.
- **When the value cannot be read in the question's type, the key wins and the
  question's type changes with the answer** (the plan row carries `retype`).
  Until the imports learned to convert them (`src/lib/typeInQuestions.js`),
  both imports ("Paste from ChatGPT", "Import with AI") stored every numeric
  question as a *placeholder MCQ*: `answer_type` "single", the two sentinel
  options from `src/lib/extractionPrompt.js` ("[Manual entry needed —
  unsupported type in v1]", "[See PDF Q21 for the actual answer]"), no answer.
  Papers imported before that change, and the kinds the import still leaves
  alone, keep the sentinels, so this rule stays. (A row the import did convert
  meets the same key as "already the same", with no type change.)
  A key value on such a row is never an option number: a plain number makes it
  a **numeric** question, anything else (a fraction included) a **text**
  question, and the sentinel options are removed (`options` and
  `option_image_urls` set to null — the exam screen shows a row's options
  whenever it has any). Likewise "2035" on a
  four-option question → numeric, options removed; "1,3" on a single-choice
  question → multi; an option number (1 to 9) or letter on a numeric or text
  question that has real options (not the import's two sentinel strings) →
  single/multi (so "4" on a numeric question that kept its options picks
  option 4). The review shows every such row with a note
  ("becomes a numeric question; its 2 placeholder options are removed") and a
  line under "Will change" counting them; the page saves them through
  `saveAnswerKeyAnswerWithType` (ExamDetail), which patches `correct_answer`
  and `answer_type` (plus `options` and `option_image_urls` set to null
  when the options go), writes the language twins first and this row last (a
  failed twin write leaves this row as it was, so the next upload plans it
  again), keeps an open question editor holding the row in step (blanks its
  options when they go, loads the saved row's options when a typed question
  became single or multi), closes the quick "Correct Answer" control if it is
  open on that row, and calls
  `markInstructionsUnreviewed(exam.id)`: the paper's shape changed, so the
  instructions notice may read "Worth a check." until they are next written or
  the creator dismisses it. A row with a `retype` (a change of type, or
  leftover options going) is never "already the same".
- **Leftover options go too.** The question editor keeps a row's options when
  its type is switched by hand, and the exam screen draws a row's options
  whenever `options` has a length (ExamSimulator's hasOptions; blank slots
  included, so a new question's four empty boxes draw as four empty choices
  and no number box), so a numeric or text question that still has option
  slots is a choice question to students. An option number or letter the
  row's filled options hold picks that option (the bullet above). Any other
  number from the key on such a numeric row ("34", or "5" on four leftover
  options: a digit past them is the answer, as on a choice question), or any
  other answer on such a text row, keeps the type and removes the options
  ("its 4 options are removed; a numeric question has no options", "its 4
  empty options are removed; a numeric question has no options", "its 4
  options are removed; a text question has no options"; a `retype` whose
  `from` equals `to`). The import's two sentinel strings never count as
  options: on a numeric row that still holds them, "2" is the number 2, not
  the second sentinel ticked ("its 2 placeholder options are removed; a
  numeric question has no options"), and on a text row any answer is typed.
  On a numeric or text row with filled options, a letter past them, a list
  naming one past them, or a number naming an empty option stays a conflict. A word, a
  letter or a list on a numeric row with no filled options stays a conflict
  too; a word on a numeric row is one, options or not. The line under
  "Will change" therefore reads "N of these also change the question's type
  or options to match the key; their notes say how."
- **Fractions.** The exam screen's number box is an `<input type="number">`
  and takes no slash, so where the key CHANGES the type (an import's
  placeholder, a choice question with no options yet) a fraction ("3/4") makes
  a **text** question, never a numeric one; students then score only by
  typing "3/4" as the key shows it (both graders compare normalised strings:
  "0.75" is wrong, and the guide says so). A fraction on real options is no
  option and stays under "Need a look". On a numeric question a fraction is a
  conflict as well (`key says "3/4", but a numeric question cannot take a
  fraction`): the key never turns a numeric question into a text one, and it
  never writes a key no student can give; the guide tells the creator to set
  such a question to Text, then upload again.
- What the key cannot settle is **not saved** and listed under "Need a look"
  with the reason in plain words: a verdict word (Bonus, Dropped) on any
  question, a word on a choice question with real options or on a numeric
  question, a letter past the last option ("F" on four options) or a fraction
  on real options, a letter on a numeric question with no options, two option
  numbers for a numeric question with no options, an option the key names
  that is empty, a choice question with no options yet (anything but a
  number), a question with no type. A numeric question never becomes a text
  question (a misread digit must not change its type). The box's footer reads
  "Only the answers under Will change are saved." A row with a note (the small amber
  dot) is not in that box: it is under "Will change" and IS saved. The
  guide's "Need a look" table explains each line, and its suite checks every
  reason `valueFor` can give, over a grid of question shapes and key values,
  against that table.
- Matching is by question number when the paper numbers straight through
  (1 to 75). When the numbering restarts in each section, the key's section
  headings pick the section; a key with no headings is then refused with a
  message that asks for a key that shows them.
- "Replace" means every answer the key names replaces the stored one. What
  replace **leaves alone**: a question the key does not mention ("Not in the
  key: Q40, Q41"), a question the key gives no answer for (a "-" or a blank),
  a question excluded from scoring, and every "Need a look" row. None of those
  is ever cleared. A key entry with no matching question ("In the key but not
  in this paper") is listed and ignored.
- An answer that already matches is counted as "already the same" and not
  written again. Saving goes one question at a time. A row without a type
  change goes through the same path as clicking an answer in the dialog
  (`saveAnswerKeyAnswer`); a row with one goes through
  `saveAnswerKeyAnswerWithType`. Both reach a multi-language paper's other
  languages, exactly as clicking does today.

## Setup for the owner

**No migration.** The function reads `profiles.can_use_ai_import`, which
`20260912000000_ai_pdf_import.sql` added for "Import with AI" and which is
already live, and it uses the four `GEMINI_API_KEY*` secrets that are already
set for the importer, the topic tagger and the exam-group suggestions. Nothing
to paste, no new secret required.

1. **Deploy the function** to the project in `.env` (`dwqlxyvrlrwzjwmjiost`):
   ```sh
   npx supabase@latest functions deploy answer-key-extract --remote=dwqlxyvrlrwzjwmjiost --use-api --yes
   ```
   Never a bare `supabase functions deploy`: `supabase/config.toml` names a
   different project, and a deploy there looks like a success that changes
   nothing on the live site. `--use-api` bundles on Supabase's side (no Docker),
   `--yes` answers the CLI's "change a hosted project?" question. The gateway
   check stays on (`verify_jwt = true` in `config.toml`); do not add
   `--no-verify-jwt`.
2. **Check that the deploy landed.** Every response carries the build in a
   header. The gateway wants a JWT, so pass the anon key
   (`VITE_SUPABASE_PUBLISHABLE_KEY` in `.env`); without it the gateway answers,
   and its 401 has no version header:
   ```sh
   curl -s -D - -o /dev/null -H "Authorization: Bearer <anon key>" https://dwqlxyvrlrwzjwmjiost.supabase.co/functions/v1/answer-key-extract | grep -i x-answer-key-extract-version
   ```
   Expect `x-answer-key-extract-version: 2026-12-17.extract-2` (the
   `FUNCTION_VERSION` line in `supabase/functions/answer-key-extract/index.ts`).
   A GET like this one costs no database call and no Gemini call.
3. **Optional: pick the models.** By default the function tries, in order,
   `gemini-3.5-flash, gemini-3.5-flash-lite, gemini-3.8-flash,
   gemini-3-flash-preview, gemini-2.5-flash-lite`, each on every key before the
   next model. To change that, set a comma list (at most six):
   ```sh
   npx supabase@latest secrets set ANSWER_KEY_EXTRACT_MODEL=gemini-3.5-flash,gemini-2.5-flash-lite --remote=dwqlxyvrlrwzjwmjiost
   ```
   Secrets are read per request: no redeploy. Anything that is not a model id
   is ignored; an empty or invalid value falls back to the default chain.
4. **Give a creator the AI grant** in the admin console's user list: the same
   "AI import" switch (`admin_set_ai_import_access`) that opens "Import with
   AI". Without it the creator sees only the JSON way and a
   tip that ChatGPT can read a screenshot too.

## The request and the reply

`POST /functions/v1/answer-key-extract` with the creator's own session token
(`supabase.functions.invoke` sends it), body:

```json
{
  "image": "<base64, no data: prefix>",
  "mime": "image/png",
  "exam": {
    "title": "JEE Main 2025 (22 Jan Shift 1)",
    "sections": [ { "name": "Physics", "count": 25, "first": 1, "last": 25 } ]
  }
}
```

- `mime` is `image/png`, `image/jpeg` or `image/webp`. The picture must decode
  to between 100 bytes and 4 MiB, and its first bytes must be one of those three
  formats; when they are a different one of the three than `mime` says, the
  bytes win. Whitespace inside the base64 and a `data:...;base64,` prefix are
  dropped. The whole body may be at most 6 MiB.
- `exam` is optional: the paper's sections in order, with how many questions
  each holds and their first and last number. It goes into the per-request
  text so that a heading naming the same subject (PHYSICS, Phy, भौतिकी) comes
  back in the paper's own section name; a generic heading (Part A, Section I)
  is copied as printed. At most 50 sections; control characters in a name
  become spaces, and a name over 80 characters is cut.
- `exam.title` is optional: the paper's name, which the dialog sends as it is
  shown on the paper's page. Gemini uses it only to pick or check a version of
  a key that prints several (see below). Control characters in it become
  spaces, then it is tidied and cut at 120 characters; a title that is not a
  string, or is blank, is ignored, never a reason to refuse.

### What Gemini reads

Three parts, built by `extract.ts` on top of the topic tagger's `buildBody`
(`shapeRequest` puts them in place, at both rungs):

1. **The rules**, `SYSTEM_RULES`, sent as the request's `systemInstruction`.
   Every rule lives there (the rung-0 schema repeats the field rules as
   one-line descriptions, and the paper text says what the name and sections
   are for): how an answer is paired with the
   number printed beside it (numbered cells, Q.No | Answer column pairs, number
   strips over answer strips, subject columns, solutions pages, marked papers,
   response sheets), how a value is written, numbers, groups, versions, when
   `found` is false, what goes in `notes`, the reply's shape and four short
   examples. The text is pinned sentence by sentence in the function's suite,
   and as a whole by its length and SHA-256 hash: any edit to it is a prompt
   change (final-prompt.md's text, then an eval run), and the failing pin
   prints the new hash.
2. **The picture**, first in `contents[0].parts`.
3. **The paper**, a short text after the picture (`buildPrompt`): its name,
   JSON-quoted on its own line (or "not given"), its sections one per line (as
   many as fit under 3000 characters, then "and N more"), what they are for
   (choosing a version, naming groups) and not for (never renumbering, adding
   or dropping an entry), and the task line. The paper's own words are data:
   `<` and `>` in them become brackets and they are always quoted, so a name
   cannot close a tag or start a line of its own.

The rules worth knowing when a key comes back odd:

- **Versions.** A picture with keys for several versions (sets, series,
  booklet or paper codes, shifts, dates, Paper 1 / Paper 2) is transcribed only
  for the version the paper's name names, and the note says which. When the
  name names none of them, or there is no name, nothing is transcribed:
  `found` is false and the note names the versions shown ("Sets A, B, C and D
  are shown. Upload your set only."). Gemini never takes the first set by
  default. Subject columns, Hindi and English columns of one numbering, a grid
  that continues its numbering across columns, and Provisional | Final columns
  are not versions.
- **Keys that give only IDs.** Question IDs and option IDs (long numbers under
  headings like Question ID or Correct Option ID, as on an official JEE Main
  response key) are never question numbers or answers. Such a key is
  `found: false`, with a note asking for a key with question numbers, such as
  a coaching institute's key for that shift.
- **Response sheets and marked papers.** The answer is the option marked as
  correct (a green tick, a "Correct Answer" line, a circle or highlight), never
  the candidate's Chosen Option, a red cross or a filled bubble. A sheet that
  shows no correct option is `found: false` ("This sheet shows no correct
  answers. Upload the answer key.").
- **Verdicts.** Bonus, MTA, "Marks to all" or "All options correct" come back
  as exactly `Bonus`; Drop, Dropped, Deleted, Cancelled or Withdrawn (or an X
  or `*` a legend explains) as exactly `Dropped`, with the printed wording in
  the note. The browser never saves a verdict as an answer: it lists the
  question under "Need a look". The engine refuses the printed forms too, in
  case one comes through unchanged (Bonus, Bonus mark, Bonus to all, MTA, Marks
  to all, Full marks to all, All options correct, Drop, Dropped question,
  Question deleted, Question cancelled, Question withdrawn and the other
  spellings listed in `VERDICT_WORDS` in `src/lib/answerKeyImport/keyMatch.js`),
  with or without brackets, a star, a dot or capitals; any other wording, even
  a near one such as "Bonus given" or "Grace marks to all", is saved as a text
  answer on a text or placeholder question.
- **Uncertain cells** come back as `?` (never a guessed digit), empty ones as
  `-`; a question number is kept as printed, never renumbered to fit the
  paper, and only numbers printed in the picture come back.

A success is `200`:

```json
{
  "ok": true,
  "version": "2026-12-17.extract-2",
  "model": "gemini-3.5-flash",
  "key": {
    "found": true,
    "groups": [
      { "label": "Physics", "entries": [ { "n": 1, "value": "4", "kind": "option" }, { "n": 22, "value": "2035", "kind": "number" } ] }
    ],
    "notes": ""
  }
}
```

`label` is the heading as printed (never a banner, a coaching name or a version
name such as "Series C"), or `null` when the key has none (a block
with no heading beside headed ones, or after the numbering restarts, is
"Part 1", "Part 2" …). `value` is the answer as printed without its
brackets or prefixes ("Ans. (c)" is "c"). `kind` is Gemini's guess
(`option`, `number` or `text`) and only a hint for the browser. `notes` is one
line about anything the list cannot show (the version used, Final over
Provisional, a correction, rows cut off at the edge, verdict wording) or empty;
the review shows it as "Note from the AI". At most 100 groups and 2000 entries
come back; values and labels are cut at 80 characters.

`found: false` never reaches the browser as a 200: the function answers
`502 empty_reply`, and the message is the reply's own note when it has one
("This key lists question IDs, not question numbers. Upload a key with question
numbers, like a coaching key."), with any run of base64 replaced by `[data]`
like every Gemini text the creator reads, which the dialog shows as it is.

A `GET`, a `HEAD` or a `POST` with no body answers `200 { ok, version }`: the
deploy check.

## Error codes and what the creator sees

Every failure is `{ "error": { "code", "message" } }`. The dialog shows the red
line below in the card that failed; the creator can always fall back to the
JSON way.

| Status | Code | When | What the creator sees |
|---|---|---|---|
| 400 | `bad_request` | Not a POST, not JSON, a wrong mime, bad base64, a picture under 100 bytes or over 4 MiB, not a PNG/JPEG/WebP, a body over 6 MiB or one that broke off mid-upload, bad `exam` | "Could not read the picture. Try again in a moment." (the browser re-encodes pictures first, so this means a bug, not a creator mistake) |
| 401 | `sign_in_required` | No token, or a token that is not a signed-in user (the anon key alone lands here) | "Your session has expired. Sign in again." |
| 403 | `not_enabled` | The creator has no AI grant | "AI reading is not switched on for your account. Use the JSON way instead." |
| 503 | `not_configured` | The grant column is missing (the 2026-09-12 migration), the function lacks its Supabase env, or no `GEMINI_API_KEY*` is set; also a database error while reading the grant | The function's message, as it is, e.g. "The screenshot reader is not set up on this site yet (no GEMINI_API_KEY secret). Use the JSON way, or tell the MockSetu admin." A database error reads "Could not check whether AI reading is switched on for your account. Try again in a moment." (the raw error goes to the log only) |
| 502 | `gemini_failed` | Every model refused on every key (quota, busy, not offered, timed out) | The function's message, e.g. "Gemini is over its quota on all 4 platform keys. Wait a minute and retry, or ask the MockSetu admin to add another key." |
| 502 | `blocked` | Gemini declined the content (a safety filter) | The function's message, e.g. "Gemini declined the request (SAFETY). Try a tighter screenshot that shows only the answer key, or use the JSON way." |
| 502 | `empty_reply` | No answer key in the picture (`found: false`: a question page, a sheet with no correct option marked, a key of only question/option IDs, several versions the paper's name does not settle), or no model gave a reply that could be read | Gemini's note when the reply had one, as it is (any run of base64 replaced by `[data]`), e.g. "This key lists question IDs, not question numbers. Upload a key with question numbers, like a coaching key."; otherwise "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers." |
| 404 | (none) | The function is not deployed | "The screenshot reader is not set up on this site yet. Use the JSON way, or tell the MockSetu admin (function answer-key-extract)." |
| 500 | `internal` | An unexpected error | "Could not read the picture. Try again in a moment." |

## How a request runs, and its budget

1. The body is read up to 6 MiB and checked before anything else: a bad
   request costs no database call and no Gemini call.
2. The caller: `auth.getUser(token)` on a client that carries the caller's own
   token, then `profiles.can_use_ai_import` read with the service role. This is
   ai-pdf-import's check, unchanged. The gateway's JWT check alone would let
   the anon key through.
3. Gemini: one `generateContent` call per model, with the rules as
   `systemInstruction`, the picture as `inline_data` first and the paper's
   text after it, JSON mode and a response schema (rung 0). Every
   model walks every configured key before the next model is tried. A model
   that refuses the request itself (a 400 that is not about the key) or answers
   something that is not the JSON is asked **once more at rung 2**, without the
   schema (the rules carry the format there). After a reply that is not the
   JSON, or a 400 about the schema, the thinking level stays the same; after a
   400 that names the thinking config the config is left out too
   (gemini-2.5-pro will not take thinking off). Then the walk moves on. A
   model gets at most 40 s, the whole walk at most 70 s, and no call starts
   with under 8 s left: well inside the platform's 150 s limit.
4. One log line per request, prefixed `[answer-key-extract]`: the status and
   code, the picture's size and type, how many entries came back, the model,
   the key slot, the time, and each refusal on the way. It never holds the
   picture, the reply's text or a key (a `found: false` note is the one piece
   of a reply it names); error text and that note are cut at 120
   characters and any run of base64 is replaced by `[data]` (Google's 400 for a
   bad picture can quote the bytes). Lines prefixed `[ai-pdf-import]` come from
   the shared transport (a key being rested, a key walked past).

## Troubleshooting

- **The screenshot card is missing.** The creator has no AI grant, or the page
  was open before the grant was given (reload). The JSON card is always there.
- **"The screenshot reader is not set up on this site yet".** The function is
  not deployed on the `.env` project: run step 1, then the curl in step 2.
- **The curl prints nothing.** No anon key in the header (the gateway answered),
  or the function was deployed to `config.toml`'s project instead. Redeploy with
  `--remote=dwqlxyvrlrwzjwmjiost`.
- **"Gemini is over its quota" / "busy".** Shared with the importer and the
  tagger: the same free keys. Wait, or add a key from another Google account
  (`GEMINI_API_KEY_FALLBACK*`). The log line names each model's refusal.
- **"No answer key was found in this picture", or a line saying what the
  picture is ("This key lists question IDs …", "Sets A, B, C and D are shown.
  Upload your set only.").** The second kind is Gemini's own note on a
  `found: false` reply (the log line ends `; notes: …`): do what it says. The
  fixed line means the picture shows no key, is
  too blurred, or the reply was cut off (the log line says `finish MAX_TOKENS`).
  A tighter crop of just the key grid, or splitting a very long key into two
  pictures uploaded one after the other, helps; the second upload replaces only
  the answers it names.
- **"This paper restarts the numbering in each section, but the key has no
  section headings".** Include the headings in the picture, or use the JSON way
  with `sections`.
- **Many rows under "Will change" say "becomes a numeric question; its 2
  placeholder options are removed".** Expected on a paper that came through
  an import: its numeric questions were stored as placeholder MCQs, and the
  key is now typing them. Saving turns them into numeric questions.
- **Many "Need a look" rows like "key says "F", but this question has 4
  options" or "key says "b", but this is a numeric question with no options",
  or many "Will change" notes "becomes a numeric question; its 4 options are
  removed" / "becomes a single-choice question" on questions that are not
  like that.** The key's numbering does not line up with the paper (another
  set or shift, or a different paper). Do not save: a saved type change
  removes real options, and uploading the right key afterwards does not bring
  them back. Check which set the picture shows: with several sets Gemini
  transcribes only the one the paper's name names and says so in the note (and
  reads nothing when the name names none), so a paper named for one set with a
  picture of another lines up wrongly.

## Tests

```sh
node src/__tests__/answer-key-extract-function.test.mjs
```

It runs `extract.ts` as it is (the rules sentence by sentence, the per-request
text, the schema, `shapeRequest`, the reply reader, the request checks),
bundles the function, and executes the real `index.ts` front door with a
stubbed Deno, a stubbed supabase-js and a scripted Gemini behind the real
transport. It cannot run Deno or reach Gemini; the curl in step 2 and one real
screenshot after the deploy are the live checks. The engine, the dialog and the
guide page have their own suites (`answer-key-import-engine`,
`answer-key-upload-dialog`, `answer-key-upload-flow`, `answer-key-json-guide`).
