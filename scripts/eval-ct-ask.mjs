#!/usr/bin/env node
/**
 * How well does Gemini read the golden set of "Create custom test with AI",
 * measured the way a student would meet it (plan, "Gemini's reading — targets"
 * and "How they are measured"; docs/custom-tests-ask.md sections 5, 7, 10).
 *
 * Every golden message (src/__tests__/fixtures/ct-ask-golden.json) travels the
 * app's own path: tidy → the phone's reader → an early ending stops it with no
 * call → when the phone leaves words over, the request the phone would send,
 * passed through the edge function's own checkRequest, sent to Gemini with the
 * function's own instructions, schema, model, thinking level, token limit,
 * time budget and request forms (supabase/functions/custom-test-ask/ask.ts and
 * call.ts) → the function's checks → the phone's checks and merge → talk.ts →
 * compared strictly with the entry's expected reading. The logic lives in
 * src/__tests__/helpers/ctAskEval.mjs (tested offline by
 * src/__tests__/ct-ask-eval.test.mjs); this file only wires the network, the
 * clock and the folders.
 *
 * Run:
 *   node scripts/eval-ct-ask.mjs            the plan only: NO call, nothing written
 *   node scripts/eval-ct-ask.mjs --run      the calls, then the measures
 *   node scripts/eval-ct-ask.mjs --run --all  also every message the phone read
 *            in full: Gemini's OWN reading (after the function's checks and
 *            the phone's readReply, before the merge) in a table of its own,
 *            never mixed into the measures a student meets
 *   Options: --runs N (3)  --per-minute N (4)  --set open|held|all (all)
 *            --slice NAME  --ids g001,g002  --limit N (the first N, once per run)
 *            --key-name NAME (which line of the key file)  --out FILE
 *
 * Under an expected ending only what the app applies is compared: the ending,
 * the intent, the cannot-do codes, the exam the ending settles, and for the
 * two exam endings the kept message read again on the phone after the first
 * library exam is tapped (contract 13.62: the judge's own rule, a floor — the
 * app itself may still make that message's one call then, contract 13.47).
 *
 * The key: read ONLY from supabase/.temp/gemini-keys.local (git-ignored), one
 * NAME=value per line, the names the function reads (CT_ASK_API_KEY,
 * GEMINI_API_KEY, GEMINI_API_KEY_FALLBACK, …; the first present is used).
 * Never from the command line or the environment: PowerShell keeps typed
 * values in its history file. The value is never printed or written; delete
 * the file when you are done. One key only: the run stops by itself at the
 * first refusal (429, 403, 400, 404) and never moves to another key.
 *
 * What it costs: one Gemini call per message that needs one, per run — 52
 * messages of the 295 need a call, so the default three runs make 156 calls;
 * --all sends the 212 messages that can be sent, 636 calls for three runs (the
 * plan line prints both exact numbers), all against that key's FREE daily
 * allowance, paced to a few a minute. Every answer is written at once to
 * supabase/.temp/ct-ask-eval/ (git-ignored), one line per call, so a run that
 * stopped continues with the same command, repeats no call and keeps the pace;
 * a stored answer is read again by the function's checks as they are now, and
 * a line from an older version of this script is asked again.
 *
 * Do NOT run it while a paper is being imported with AI: the PDF importer uses
 * the same keys and the same free allowance.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { main, rootOf } from "../src/__tests__/helpers/ctAskEval.mjs";

const root = rootOf(new URL("../src/__tests__/helpers/ctAskEval.mjs", import.meta.url).href);
/** Node's own fetch, taken before anything swaps the global (callGemini installs it for each call). */
const networkFetch = globalThis.fetch.bind(globalThis);
const code = await main(process.argv.slice(2), {
  root,
  fetch: networkFetch,
  now: () => Date.now(),
  sleep: (ms) => sleep(ms),
  print: (s) => console.log(s),
});
process.exitCode = code;
