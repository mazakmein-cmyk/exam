# Security hardening (audit of 2026-12-06)

What the audit found, what was fixed, and the steps that only the owner can
do (paste the SQL, deploy two functions, check two lists).

## What was open, and what closes it

| Hole | Who could use it | Closed by |
|---|---|---|
| Anyone, without logging in, could run **11 admin functions**: give blue ticks, grant AI import and Previous Year papers, publish or unpublish any exam, change the paper-year ceiling, and read the admin stats, analytics, every exam (drafts included), any exam's preview and anyone's attempt history. The admin check compares the caller's e-mail with the admin list, and a logged-out visitor has no e-mail, so the check never fired | Any visitor (only the site's public key needed) | SQL, part 8 |
| Anyone, without logging in, could **drive someone else's live exam**: unlock the next question, add or cut time, undo an unlock. Same cause: the host check compares the caller's id, and a logged-out visitor has none | Any visitor (live exams are listed publicly) | SQL, part 8 |
| The **retired admin address** (`abarnwal3008@mocksetu.in`, whose mailbox no longer exists) could still run every admin function and open the admin console | Whoever knows that account's password, or can re-create the address | SQL, part 9 + `adminRoute.ts` |
| Anyone, without logging in, could rename or **delete every user's profile** through the `public_profiles` view | Any visitor | SQL, parts 1 and 3b |
| Anyone could read the full report of any live exam, with students' real names, by calling an internal helper directly | Any visitor | SQL, part 2 |
| A user could give themselves the blue tick, the gold admin tick, Previous Year papers, AI PDF import or question topics | Any signed-in user | SQL, part 3 |
| A student could insert an attempt that was already "submitted" at 100% (counted in ranks and stats) | Any student | SQL, part 4 |
| A student could rewrite the "questions answered/visited" numbers behind a creator's tiles | Any student | SQL, part 5 |
| Eight admin functions could be pointed at a planted function | Needs another hole first | SQL, part 6 |
| `fallback-verify` mailed a MockSetu link to any address, with a redirect to any website | Any visitor | SQL, part 7 + function |
| `parse-pdf` ran with the service key and no login check: anyone could add questions to, or change the status of, any creator's section and spend the Gemini quota; a creator who knew the path of another creator's private PDF could have it parsed into their own section | Any visitor (the site's public key was enough) | function |
| A failed Gemini request could copy the API key into the function logs and into the import job's record, which its creator can read | A creator using AI import (only when a request failed at the network level) | `gemini.ts` |
| A question carrying script ran in the creator's signed-in session when the editor opened it | Anyone whose PDF or question file a creator imports | `sanitizeEditorHtml` |
| `/student-auth?returnTo=/\evil.com` sent people to another site after login | Any visitor (phishing link) | `StudentAuth.tsx` |
| Login tokens in the URL were sent to Google Analytics and Clarity | Analytics vendors | `GoogleAnalytics.tsx`, `MicrosoftClarity.tsx` |
| The page policy did not restrict `<object>` or `<base>` (framing was already blocked) | Only together with another hole | `vercel.json` |
| GitHub workflows had no limit on their GitHub token (they got the repository default) | A compromised action | workflow `permissions:` |

## Step 1: paste the SQL

Paste `supabase/migrations/20261206000000_security_hardening.sql` into the SQL
editor of project **dwqlxyvrlrwzjwmjiost** (the one in `.env`).

It ends with this message if everything took (the SQL editor may show only
"Success. No rows returned", which also means it took):

> Security hardening live: views read-only, live helpers internal, profile flags and attempt results server-only, admin and live host functions signed-in only, retired admin address removed

If anything is wrong it stops with an error and changes nothing.

Order: paste this file **last**. Paste it after any other migration you still
plan to paste, old or new, and paste it again whenever you paste one later.
Some of them undo part of it:
- `20261130000000_admin_exams_category.sql` re-creates three admin functions
  without the part 6 protection. One of them (`admin_get_all_exams`) becomes
  runnable again by logged-out visitors, and all three let the retired admin
  address back in.
- `20261202000000_exam_groups.sql` lets the retired address back into two
  more.
- `20260818000000` drops and re-creates the `public_profiles` view, which
  brings back the view's write permissions. Even then nobody can touch
  another person's profile (part 3b guards the table itself).

In each case the check below shows FAIL until this file is pasted again. It is
safe to paste any number of times.

## Step 2: run the check (read-only)

Every row should say PASS.

```sql
SELECT check_name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result
FROM (
  SELECT 1 AS n, 'Nobody can change data through a view' AS check_name,
         NOT EXISTS (
           SELECT 1
             FROM pg_class c
             JOIN pg_namespace ns ON ns.oid = c.relnamespace
            CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
            CROSS JOIN (VALUES ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) AS p(priv)
            WHERE ns.nspname = 'public' AND c.relkind IN ('v', 'm')
              AND has_table_privilege(r.role_name, c.oid, p.priv)) AS ok
  UNION ALL
  SELECT 2, 'Visitors can still read public profiles',
         has_table_privilege('anon', 'public.public_profiles', 'SELECT')
  UNION ALL
  SELECT 3, 'Live-report helpers are internal only',
         NOT EXISTS (
           SELECT 1
             FROM unnest(ARRAY['public.live_report_with_names(uuid, jsonb, boolean)',
                               'public.build_live_exam_report(uuid)',
                               'public.compute_live_moments(uuid, integer)',
                               'public.live_refresh_fastest_names(uuid)']) AS f(sig)
            CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
            WHERE to_regprocedure(f.sig) IS NOT NULL
              AND has_function_privilege(r.role_name, to_regprocedure(f.sig), 'EXECUTE'))
  UNION ALL
  SELECT 4, 'Email-verification limiter is server-only',
         to_regprocedure('public.fallback_verify_gate(text, text)') IS NOT NULL
         AND NOT has_function_privilege('anon', to_regprocedure('public.fallback_verify_gate(text, text)'), 'EXECUTE')
         AND NOT has_function_privilege('authenticated', to_regprocedure('public.fallback_verify_gate(text, text)'), 'EXECUTE')
         AND to_regclass('public.fallback_verify_throttle') IS NOT NULL
         AND NOT has_table_privilege('anon', to_regclass('public.fallback_verify_throttle'), 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
         AND NOT has_table_privilege('authenticated', to_regclass('public.fallback_verify_throttle'), 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
  UNION ALL
  SELECT 5, 'Users cannot give themselves special permissions',
         EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.profiles'::regclass
                    AND tgname = 'profiles_guard_privileged_columns' AND tgenabled = 'O')
  UNION ALL
  SELECT 6, 'Nobody can change someone else''s profile, through any view',
         EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.profiles'::regclass
                    AND tgname = 'profiles_browser_own_row_only' AND tgenabled = 'O')
  UNION ALL
  SELECT 7, 'Students cannot insert a ready-made score',
         EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.attempts'::regclass
                    AND tgname = 'attempts_unscored_on_insert' AND tgenabled = 'O')
  UNION ALL
  SELECT 8, 'Admin functions cannot be hijacked by a planted function',
         NOT EXISTS (
           SELECT 1
             FROM pg_proc p
             JOIN pg_namespace ns ON ns.oid = p.pronamespace
            WHERE ns.nspname = 'public'
              AND p.proname IN ('admin_delete_exam_category', 'admin_get_all_exams', 'admin_get_analytics',
                                'admin_get_exam_preview', 'admin_toggle_verified', 'admin_unpublish_exam',
                                'admin_update_exam_status', 'get_admin_stats')
              AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) AS cfg(setting)
                               WHERE cfg.setting LIKE 'search_path=%'))
  UNION ALL
  SELECT 9, 'Logged-out visitors cannot run admin functions',
         NOT EXISTS (
           SELECT 1
             FROM pg_proc p
             JOIN pg_namespace ns ON ns.oid = p.pronamespace
            WHERE ns.nspname = 'public' AND p.prokind = 'f' AND p.prosecdef
              AND p.proname ILIKE '%admin%'
              AND p.prosrc ~* 'auth\.jwt\(\)\s*->>\s*''email''|auth\.email\(\)'
              AND has_function_privilege('anon', p.oid, 'EXECUTE'))
  UNION ALL
  SELECT 10, 'Logged-out visitors cannot control a live exam',
         NOT EXISTS (
           SELECT 1
             FROM pg_proc p
             JOIN pg_namespace ns ON ns.oid = p.pronamespace
            WHERE ns.nspname = 'public'
              AND p.proname IN ('unlock_next_live_question', 'add_live_question_time',
                                'end_live_question_time', 'undo_last_live_unlock')
              AND has_function_privilege('anon', p.oid, 'EXECUTE'))
  UNION ALL
  SELECT 11, 'The retired admin address is out, admin@mocksetu.in is the admin',
         NOT EXISTS (
           SELECT 1
             FROM pg_proc p
             JOIN pg_namespace ns ON ns.oid = p.pronamespace
            WHERE ns.nspname = 'public'
              AND p.prosrc ILIKE '%abarnwal3008@mocksetu.in%')
         AND EXISTS (
           SELECT 1
             FROM pg_proc p
             JOIN pg_namespace ns ON ns.oid = p.pronamespace
            WHERE ns.nspname = 'public' AND p.proname = 'get_admin_stats'
              AND p.prosrc LIKE '%''admin@mocksetu.in''%')
) AS checks
ORDER BY n;
```

## Step 3: check who holds a special permission (read-only)

The fix stops new self-grants. It does not remove a permission someone already
gave themselves, because a self-grant looks the same as one you gave. Read
this list and switch off, from the admin console, anyone you did not approve.

```sql
SELECT u.email, p.username, f.flag
  FROM public.profiles AS p
  LEFT JOIN auth.users AS u ON u.id = p.id
 CROSS JOIN LATERAL jsonb_each(to_jsonb(p)) AS f(flag, val)
 WHERE f.flag IN ('is_verified', 'is_admin_gold', 'can_set_paper_type',
                  'can_use_ai_import', 'can_view_question_topics')
   AND f.val = 'true'::jsonb
 ORDER BY f.flag, u.email;
```

And whether a Gemini key was ever copied into an import job (read-only; no
rows is the good answer):

```sql
SELECT id, user_id, created_at
  FROM public.ai_import_jobs
 WHERE orchestration::text ~ 'AIza[0-9A-Za-z_-]{30,}'
    OR coalesce(error, '') ~ 'AIza[0-9A-Za-z_-]{30,}';
```

## Step 4: deploy the functions

From the repo folder:

```
npx supabase@latest functions deploy fallback-verify --remote=dwqlxyvrlrwzjwmjiost --use-api
```

Paste step 1 first. `fallback-verify` keeps its old in-memory limit while
`fallback_verify_gate` does not exist at all, but it refuses to send while
the gate exists and fails, and the first version of this file (2026-12-06,
round 2) wrote its counters into `check_account_exists`'s table, which this
project never got (`20260727120000` was not pasted). With that version in,
every third resend answered "Could not send the email right now". The
current file brings a table of its own. (Both functions were deployed on
2026-12-06.)

`ai-pdf-import` and `topic-tagger` (the `gemini.ts` change) redeploy by
themselves through GitHub Actions on the next push to `main`.

## Step 5: the website

The browser-side fixes (editor sanitising, the login redirect, analytics,
`vercel.json` headers) go live with the next Vercel deploy.

## Step 6: settings only the dashboards hold

- **Supabase → Authentication → "Confirm email" must stay ON.** The admin
  functions trust the e-mail address on the login token; with confirmation
  off, anyone could sign up as `admin@mocksetu.in` and be an admin.
- **Turn on "Secure email change"** (both the old and the new address must
  confirm), so a stolen session cannot move an account to a new address.
- **Protect the admin mailbox** (`admin@mocksetu.in`, now the only address
  that opens the admin console): make sure it is a real inbox you control,
  with 2-step verification on. Whoever can read that inbox can reset the
  password and become the admin. (The app has no two-factor login of its own,
  so turning on MFA in Supabase alone would change nothing.)
- **The retired address's account (optional).** After part 9,
  `abarnwal3008@mocksetu.in` has no admin power anywhere. If it still has an
  account here, that account is now an ordinary one. Nobody can reset its
  password (the mailbox is gone), but anyone who already knows the password
  can still sign in and edit or delete the exams it created. To see whether
  the account exists and what it owns (read-only):

  ```sql
  SELECT u.id, u.created_at, u.last_sign_in_at, u.banned_until,
         (SELECT count(*) FROM public.exams e WHERE e.user_id = u.id) AS exams_created
  FROM auth.users u
  WHERE lower(u.email) = 'abarnwal3008@mocksetu.in';
  ```

  To lock it without deleting anything. This is reversible: set
  `banned_until` back to NULL to undo it. Its exams stay up for students.

  ```sql
  UPDATE auth.users SET banned_until = now() + interval '100 years'
  WHERE lower(email) = 'abarnwal3008@mocksetu.in';
  ```

  **Do not delete** that user in the dashboard. Deleting an account also
  deletes every exam it created, and every student attempt on those exams.
- **Rotate the Gemini API keys**: create new keys in Google AI Studio, put
  them in Supabase → Edge Functions → Secrets (`GEMINI_API_KEY`,
  `GEMINI_API_KEY_FALLBACK`, `GEMINI_API_KEY_FALLBACK2`,
  `GEMINI_API_KEY_FALLBACK3`), then delete the old keys. Before this fix a
  failed request could copy a key into a job record its creator can read.

## What users may notice

- **Alternate verification e-mail** (`fallback-verify`): at most 3 requests
  per address and 10 per network every 15 minutes, and 60 across the whole
  site (normal use is a few a day). While someone is flooding it, a real
  student's third resend may also be told to wait; the first two resends do
  not go through it. A second request for the same address within 30 seconds
  is refused whether or not the first one sent anything. An address that is
  already verified, or has no account, gets the same "sent" reply but no
  e-mail. Text that is not an e-mail address (no `@`, or over 255
  characters) is refused with "A valid email address is required". The link always
  returns to `/verified` on mocksetu.in, examt.vercel.app or localhost:8080.
  On a preview deploy it returns to the Supabase Site URL instead. More origins
  can be added with the `ALLOWED_REDIRECT_ORIGINS` secret (comma-separated).
- **Admin console and live host screen**: nothing changes. Both are only
  used while logged in, and every signed-in user keeps exactly the access
  they had. A logged-out visitor who calls those functions directly now gets
  "permission denied".
- **Admin console, Overview tab**: `admin@mocksetu.in` now sees the Overview
  numbers. Before, the only address they allowed in was the retired one, so
  `admin@mocksetu.in` got "Failed to fetch stats". The retired address can no
  longer open the console or run any admin function.
- **Editors**: markup that students never saw (script, iframe, style tags,
  `on…=` attributes) no longer appears in the editor, and is gone after the
  next save. Formatting, images, tables and formulas are unchanged.
- **Clarity** starts a moment later on the page you land on after signing in
  (it waits until the login tokens leave the URL).
- **Google Analytics** page URLs no longer include the part after `#`.

## Found but not changed (each needs an owner decision)

1. **The server exam clock never runs. Decided and fixed 2026-12-06:** paste
   `supabase/migrations/20261206120000_exam_clock_fix.sql` once, at any point;
   it leaves the check in Step 2 all PASS. `start_exam_clock` used `MAX()` on a
   uuid, which Postgres does not have, so every call failed. The app quietly
   used the older start path: no deadline on the server, so a refresh gave a
   fresh full clock and blank answers. With the fix:
   - A refresh, or coming back within **15 minutes** on the same device,
     continues the same test (same question, saved answers, the time left;
     the clock keeps running while the student is away).
   - Away longer than 15 minutes, the half-done test is submitted with its
     saved answers, and a new one starts.

   The window was 5 minutes; the owner chose 15 (`ExamSimulator.tsx`).
   After pasting, take one practice test, refresh halfway through, and check
   that you land back on the same question with your answers and the time
   left. Read-only check that the fix is in (should say `true`):
   `SELECT position('MAX(s.exam_id)' IN pg_get_functiondef('public.start_exam_clock(uuid[], integer, text)'::regprocedure)) = 0 AS clock_fixed;`
2. **A live report cannot be built on demand. Decided and fixed 2026-12-06:**
   paste `supabase/migrations/20261206130000_live_report_can_save.sql` once,
   at any point; it leaves the check in Step 2 all PASS. When a session ends,
   the server saves its report; if that save fails (it only logs a warning),
   `get_live_exam_report` builds the report when the creator opens it. It was
   marked STABLE (never writes), so that save failed with "INSERT is not
   allowed in a non-volatile function" on every visit, and the share link
   said "This link is no longer available". The fix marks it VOLATILE and
   changes nothing else: same body, grants, owner and settings; only the
   session's own creator can open it, and a report already saved is read
   back, never rebuilt. The owner checked that no ended session was missing
   its report, so nobody was affected. Pasting `20260807000000` again would
   undo it: paste this file again after. Read-only check that the fix is in
   (should say `true`):
   `SELECT provolatile = 'v' AS live_report_fixed FROM pg_proc WHERE oid = 'public.get_live_exam_report(uuid)'::regprocedure;`
3. **Questions answered/visited are no longer recorded.** `20260843000000`
   rewrote `submit_exam_attempt` without them.
4. **`parse-pdf` is open to every creator. Decided 2026-12-09: removed.**
   It ran Gemini without the AI import permission, and no screen used it any
   more (its button sat in a hidden block; the create dialog had its handler
   but never showed it). The code is gone from the repo (function folder,
   config.toml block, the hidden ExamDetail block and its handlers, the
   unused CreateExamDialog handler). The deployed copy is deleted from the
   dashboard: Edge Functions, parse-pdf, Delete. Until that is done it stays
   callable. The rest of this item describes the removed function. Since it now saves as the signed-in
   creator, a run that outlasts the creator's login (rare: the login must
   expire mid-run) cannot save its result, and the section stays "processing"
   until the creator runs it again.
5. **The dev server is visible to the whole Wi-Fi network** (`host: "::"`), and
   Vite 5.4.19 has Windows path bugs that let it serve files from the project
   folder. **Fixed 2026-12-09:** `host: "localhost"` in vite.config.ts and
   Vite 5.4.21 (package.json, package-lock.json). Checked live: the dev server
   answers this laptop and refuses its Wi-Fi address. To try the site on a
   phone on purpose: `npm run dev -- --host`.
6. **`question-images` accepts any file type and size.** Files are served from
   supabase.co, not mocksetu.in, so they cannot touch sessions, but the bucket
   could host junk or fill the free 1 GB.
   **Decided and fixed 2026-12-09:** paste
   `supabase/migrations/20261209010000_question_images_creators_only.sql` once,
   at any point; it leaves the check in Step 2 all PASS. Only accounts that
   may create exams (not students) can upload or replace a file. Any file
   type and size is allowed: the owner wants creators free to upload
   anything (the project-wide upload limit still applies). Viewing and
   deleting your own file are unchanged. The file stops, naming the rule, if
   any other storage rule would still let people write to the bucket.
   Read-only check (should say `true`):
   `SELECT with_check LIKE '%student%' AS images_locked FROM pg_policies WHERE schemaname = 'storage' AND policyname = 'Users can upload question images';`
7. **Dependency updates**: dompurify (advisories do not apply to the options
   this app uses), react-router-dom 6.30.3 (open-redirect fixes; the one
   redirect this app takes from a URL is already guarded), vite (dev server
   only).
8. **Live-exam join codes are readable by anyone** for published, live and
   ended live exams.
   **Decided and fixed 2026-12-09 (database + website):** live exams are now
   visible only to their creator and to the people in the session; the code
   finds one session through `get_live_exam_by_share_code`, and the two
   student views answer only the room. Joining is unchanged. ORDER MATTERS:
   deploy the website first (its lookup works with or without the SQL), THEN
   paste `supabase/migrations/20261209020000_live_exam_codes_private.sql`.
   Pasted before the deploy, the old website cannot open any join link.
   Read-only check (should say `true`):
   `SELECT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'live_exams' AND policyname = 'Anyone can view joinable live exams') AS live_codes_private;`
9. **`check_account_exists` is not in this project.** Its migration
   (`20260727120000`) was never pasted, so the sign-in page never says "no
   account with this e-mail" and always shows its neutral message (it was
   built to fall back to that). If it is ever pasted: it has one global cap
   (2000 per 15 minutes), and someone who burns it makes the check fail for
   everyone until the window resets.
   `fallback-verify` has the same shape on a smaller scale (60), and it
   answers a little more slowly when it really sends, so a patient script can
   tell which addresses have an account waiting for verification. That is no
   more than `check_account_exists` answers on purpose, and the limits above
   bound how often either can be asked.

## Tests

- `src/__tests__/security-hardening-db.test.mjs` replays every migration in
  PGlite, shows each hole open before the file and closed after it, and runs
  the app's own writes (onboarding, profile edit, exam start and submit, admin
  grants, parse-pdf as the caller) to prove they still work. It also shows
  that the retired admin address is refused by every function that used to
  let it in, and that `admin@mocksetu.in` gets past all of them.
- `src/__tests__/security-hardening-static.test.mjs` covers the sanitiser, the
  login redirect, the analytics URL scrub, the headers, the workflows and the
  two functions.
- `src/__tests__/exam-clock-fix.test.mjs` and
  `src/__tests__/live-report-saves-on-open.test.mjs` replay the chain for the
  two decided fixes (items 1 and 2 of "Found but not changed"): each shows the bug before its file
  and the fix after it, that nothing else in the function changed, and that
  the check in Step 2 stays all PASS.
