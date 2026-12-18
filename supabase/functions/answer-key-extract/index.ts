// supabase/functions/answer-key-extract/index.ts
//
// "Upload key → Screenshot or photo" in the creator's Answer Key dialog: the
// browser sends one picture of a printed answer key, Gemini transcribes it,
// and the key comes back as groups of { n, value, kind }. Nothing is written
// here. The browser matches the key against the paper's own questions
// (src/lib/answerKeyImport/keyMatch.js), shows the creator a summary, and
// saves only what the creator confirms.
//
// This file is the front door and the ONLY one in the function that touches
// Deno or supabase-js. The request check, the rules and the prompt, the
// reply's schema, the request's shape and how a reply is read back live in
// extract.ts, which the Node tests run as it is. Everything else is imported
// as it stands, never copied: the Gemini transport is ai-pdf-import's
// gemini.ts, and the request body and reply readers are the topic tagger's
// (buildBody, thinkingConfigFor, readJsonWithin, blockedReason, replyText) —
// the ones with history on these keys.
//
// ─── REQUESTS ────────────────────────────────────────────────────────────────
//   OPTIONS                                the CORS preflight
//   GET / HEAD, or anything with no body   200 { ok, version } — the deploy check
//   POST { image, mime, exam? }            200 { ok, version, model,
//                                                key: { found, groups, notes } }
//   a body over 6 MiB, not a POST, not
//   JSON, or not that shape                400 bad_request (the message says what)
//   no Bearer token, or a token that is
//   not a signed-in user (the anon key)    401 sign_in_required
//   profiles.can_use_ai_import not true    403 not_enabled
//   that column missing, no Supabase env,
//   or no Gemini key                       503 not_configured
//   Gemini refused / failed / timed out
//   on every model                         502 gemini_failed
//   Gemini declined the content            502 blocked
//   no answer key in the picture           502 empty_reply, the message being
//                                          the reply's note when it has one
//                                          ("This key lists question IDs …"),
//                                          else the fixed line
//   a reply nothing usable could be read
//   in, at both rungs of every model       502 empty_reply (the fixed line)
//
// Every failure is { error: { code, message } } with the status above — the
// envelope src/lib/answerKeyImport/client.ts unwraps — and every request
// writes ONE log line prefixed [answer-key-extract]. That line names the
// door, the code, the picture's size and type, the entry count, the model,
// the key slot and the time. It never holds the picture, the reply's text, a
// key, or more than 120 characters of any error message; the one piece of a
// reply it may hold is a found:false note, scrubbed and cut at 120 like an
// error message.
//
// ─── THE REQUEST ─────────────────────────────────────────────────────────────
// topic-tagger's buildBody makes the body (JSON mode, the schema at rung 0,
// the 2.x/3.x settings); extract.ts' shapeRequest then puts SYSTEM_RULES in
// systemInstruction, the picture FIRST and buildPrompt's short text about the
// teacher's paper (its name and sections) after it, the output room, and the
// same thinkingConfig at rung 2 as at rung 0, except after a rung-0 400 that
// names the thinking config: then rung 2 goes without one, as buildBody's does.
//
// ─── SECURITY ────────────────────────────────────────────────────────────────
// config.toml keeps verify_jwt = true: the gateway refuses any request with
// no valid project JWT. The anon key IS a valid JWT, though, so the function
// checks the caller itself, exactly as ai-pdf-import does: auth.getUser(token)
// on a client carrying the caller's own token, then profiles.can_use_ai_import
// read with the service role. The anon key alone never buys a Gemini call. The
// grant is the one "Import with AI" uses; there is no new column and no
// migration.
//
// ─── KEYS AND MODELS ─────────────────────────────────────────────────────────
// The GEMINI_API_KEY* secrets shared with ai-pdf-import and the topic tagger.
// One logical generateContent call per MODEL with allowFallback: a key that
// refuses hands the request to the next configured key, and a model every key
// refuses hands it to the next model — ANSWER_KEY_EXTRACT_MODEL as a comma
// list, else DEFAULT_MODEL_CHAIN (extract.ts) — all inside one deadline
// (TOTAL_TIMEOUT_MS). A model that refuses the request itself (a 400 that is
// not about the key) or answers something that is not JSON is asked ONCE more
// at rung 2, with no responseSchema, before the walk moves on: some models
// refuse a schema beside a picture. The reply names the model that answered.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { configuredSlots, gemini, geminiErrorMessage, shouldTryNextKey } from "../ai-pdf-import/gemini.ts";
import type { GeminiError, GeminiResult } from "../ai-pdf-import/gemini.ts";
import { blockedReason, buildBody, readJsonWithin, replyText, thinkingConfigFor } from "../topic-tagger/models.ts";
import {
  SYSTEM_RULES,
  buildPrompt,
  entryCount,
  extractSchema,
  parseReply,
  pickModels,
  readExtractRequest,
  scrub,
  shapeRequest,
} from "./extract.ts";
import type { ExtractedKey } from "./extract.ts";

/**
 * Which build is live. It rides on EVERY response this function writes — the
 * 400s, 401s and 502s included — so one curl settles whether a deploy landed.
 * verify_jwt is on here, so that curl must carry the anon key
 * (VITE_SUPABASE_PUBLISHABLE_KEY in .env); without it the GATEWAY answers, and
 * the gateway's 401 has no version header:
 *
 *   curl -s -D - -o /dev/null -H "Authorization: Bearer <anon key>" \
 *     https://<project>.supabase.co/functions/v1/answer-key-extract | grep -i x-answer-key-extract-version
 *
 * Keep it on ONE line, in double quotes, with no spaces in the value. Bump it
 * whenever the function changes in a way worth telling apart.
 */
const FUNCTION_VERSION = "2026-12-17.extract-2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Expose-Headers": "x-answer-key-extract-version",
  "x-answer-key-extract-version": FUNCTION_VERSION,
};

/**
 * Above the largest request readExtractRequest accepts: a 4 MiB picture is
 * 5.33 MiB of base64, and the exam hints (50 sections) are a few KB more.
 */
const MAX_BODY_BYTES = 6 * 1024 * 1024;
/** One deadline per model's call, however many keys it walks. */
const CALL_TIMEOUT_MS = 40_000;
/**
 * The budget for the whole walk: every model and both rungs. Well inside the
 * platform's 150 s wall clock, and about as long as a creator will watch a
 * spinner. The reply body of the call that answered gets what is left of it,
 * never under 2 s (gemini() stops its clock when the headers arrive).
 */
const TOTAL_TIMEOUT_MS = 70_000;
/** Below this much time left, the next call is not worth starting. */
const MIN_CALL_MS = 8_000;
/**
 * Room for the reply. buildBody gives a 2.x model 4096 output tokens, and a
 * 200-question key at about 20 tokens an entry is right at that edge; a reply
 * cut off mid-JSON is no reply at all. Every model in the chain allows more.
 */
const MAX_OUTPUT_TOKENS = 16_384;

// deno-lint-ignore no-explicit-any
type Json = any;

function json(body: Json, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
function fail(status: number, code: string, message: string): Response {
  return json({ error: { code, message } }, status);
}

/** The one log line. Error text in it is scrubbed of anything base64-shaped and cut at 120. */
const log = (line: string) => console.log(`[answer-key-extract] ${line}`);
const logError = (line: string) => console.error(`[answer-key-extract] ${line}`);
const brief = (text: string) => scrub(text).slice(0, 120);

function badRequest(message: string): Response {
  log(`400 bad_request: ${message}`);
  return fail(400, "bad_request", message);
}

/**
 * The body as text, read no further than `limit` bytes — req.text() would
 * buffer whatever was sent before its size could be judged. null = longer
 * than the limit; undefined = the body broke off while it was read (a POST
 * that sent something is never mistaken for the empty-body deploy check).
 * (exam-group-suggest's and the tagger's reader, for the same reason; neither
 * exports it, since importing their index.ts would start their servers.)
 */
async function readCapped(req: Request, limit: number): Promise<string | null | undefined> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > limit) return null;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return undefined;
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    // The deploy check: any request with no body. It reveals the build and
    // nothing else, and costs neither a database call nor a Gemini call.
    const raw = req.method === "GET" || req.method === "HEAD" ? "" : await readCapped(req, MAX_BODY_BYTES);
    if (raw === null) return badRequest(`The request is larger than ${MAX_BODY_BYTES / 1024 / 1024} MB.`);
    if (raw === undefined) return badRequest("The request body broke off before it was read in full. Send it again.");
    if (!raw.trim()) return json({ ok: true, version: FUNCTION_VERSION });
    if (req.method !== "POST") return badRequest(`Send the request as a POST, not a ${req.method}.`);

    let body: Json = null;
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }
    const request = readExtractRequest(body);
    if (!request.ok) return badRequest(request.message);
    const picture = `image ${request.bytes} bytes ${request.mime}`;

    // The caller's own JWT. No token is refused before any client exists.
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "");
    if (!bearer) {
      log(`401 sign_in_required: no Bearer token (${picture})`);
      return fail(401, "sign_in_required", "Sign in to read an answer key.");
    }
    const token = bearer[1];

    // Legacy names first (what this project injects today), new-style key
    // names as fallback — the order ai-pdf-import reads them in.
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceKey) {
      logError("503 not_configured: SUPABASE_URL, the anon key or the service key is missing from the function's environment");
      return fail(503, "not_configured", "The screenshot reader is not set up on this site yet (the function is missing its Supabase keys). Use the JSON way, or tell the MockSetu admin.");
    }

    // ai-pdf-import's check, as it stands there: the user from the caller's
    // own token, then the grant read with the service role.
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser(token);
    if (userErr || !user) {
      log(`401 sign_in_required: the token is not a signed-in user (${picture})`);
      return fail(401, "sign_in_required", "Your session has expired. Sign in again.");
    }

    const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profErr } = await service
      .from("profiles")
      .select("can_use_ai_import")
      .eq("id", user.id)
      .maybeSingle();
    if (profErr) {
      // Column missing = migration not applied. Say so instead of a bare 500.
      // Any other database error is for the log: the creator reads this
      // message as it is, and a pooler's "upstream connect error" tells them
      // nothing they can act on.
      const missing = /can_use_ai_import|schema cache/i.test(String(profErr.message ?? ""));
      const msg = missing
        ? "The screenshot reader is not set up on this site yet (migration 20260912000000 not applied). Use the JSON way, or tell the MockSetu admin."
        : "Could not check whether AI reading is switched on for your account. Try again in a moment.";
      logError(`503 not_configured: the grant could not be read: ${brief(String(profErr.message ?? ""))}`);
      return fail(503, "not_configured", msg);
    }
    if (!profile || profile.can_use_ai_import !== true) {
      log(`403 not_enabled: no AI grant on this account (${picture})`);
      return fail(403, "not_enabled", "AI reading is not switched on for this account.");
    }

    const slots = configuredSlots();
    if (!slots.length) {
      logError("503 not_configured: no GEMINI_API_KEY* secret is set");
      return fail(503, "not_configured", "The screenshot reader is not set up on this site yet (no GEMINI_API_KEY secret). Use the JSON way, or tell the MockSetu admin.");
    }
    const firstSlot = slots[0];
    const models = pickModels(Deno.env.get("ANSWER_KEY_EXTRACT_MODEL"));
    const prompt = buildPrompt(request.exam);
    const imageParts = [{ inline_data: { mime_type: request.mime, data: request.image } }];
    const started = Date.now();
    const deadline = started + TOTAL_TIMEOUT_MS;
    const took = () => `${Date.now() - started} ms`;

    // Walk the model chain. Each model gets the whole key chain at rung 0
    // (JSON mode + responseSchema); a model that refuses the request itself,
    // or answers with something that is not the JSON, is asked once more at
    // rung 2 (JSON mode, no schema). A model every key refuses hands over to
    // the next, while time remains. One line is logged at the end, naming
    // every refusal, so a walk reads as one event.
    let model = models[0];
    let found: { key: ExtractedKey; out: GeminiResult; rung: number } | null = null;
    const refusals: string[] = [];
    // A reply was read but held nothing usable. If the walk ends without a
    // key, that is what the creator hears: the picture, not Gemini, is the
    // likelier problem.
    let unreadable = false;
    // The error the caller hears otherwise is the most telling one in the
    // walk (exam-group-suggest's ranking): a quota or permission answer (429,
    // 403) is one someone can act on and ranks first; a model this project is
    // not offered (404) says the least; everything else ranks between. A
    // later error takes the place of the one held only by outranking it.
    const rank = (status: number) => (status === 429 || status === 403 ? 2 : status === 404 ? 0 : 1);
    let reported: { err: GeminiError; tried: number } | null = null;
    const report = (err: GeminiError, tried: number) => {
      if (!reported || rank(err.status) > rank(reported.err.status)) reported = { err, tried };
    };

    walk: for (const candidate of models) {
      // Set when this model refused its thinking config at rung 0 (a 400 not
      // about the key whose message names thinking or a budget): rung 2 then
      // goes without the thinking config too, as buildBody's rung 2 does
      // (gemini-2.5-pro will not take thinkingBudget 0). A schema 400 or an
      // unreadable reply keeps the level (E6: rung 2 drops the schema, not thinking).
      let refused400 = false;
      for (const rung of [0, 2]) {
        const remaining = deadline - Date.now();
        if (remaining < MIN_CALL_MS) {
          refusals.push(`${candidate}${rung ? " rung 2" : ""} not tried (${(remaining / 1000).toFixed(1)} s left)`);
          break walk;
        }
        model = candidate;
        const requestBody = buildBody(model, rung, prompt, extractSchema(), imageParts);
        shapeRequest(requestBody, {
          imagePart: imageParts[0],
          prompt,
          systemRules: SYSTEM_RULES,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          thinking: rung === 2 && refused400 ? undefined : thinkingConfigFor(model),
        });
        let attempt: GeminiResult;
        try {
          attempt = await gemini(
            `/models/${model}:generateContent`,
            { method: "POST", body: requestBody },
            firstSlot,
            true,
            Math.min(CALL_TIMEOUT_MS, remaining)
          );
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          refusals.push(`${model} threw: ${brief(message)}`);
          report({ status: 502, message: scrub(message) || "Gemini could not be reached.", reason: "" }, 0);
          continue walk;
        }
        if (!attempt.ok || !attempt.res) {
          const err = attempt.error ?? { status: attempt.res?.status ?? 502, message: "", reason: "" };
          refusals.push(`${model}${rung ? " rung 2" : ""} answered ${err.status}${err.reason ? ` ${err.reason}` : ""} on ${attempt.tried} key(s)`);
          report({ ...err, message: scrub(err.message) }, attempt.tried);
          // A 400 that is not about the key is about the request: the schema
          // is the part a model may refuse beside a picture.
          if (rung === 0 && err.status === 400 && !shouldTryNextKey(err)) {
            // Only a 400 that names the thinking config drops it at rung 2; a schema 400 keeps the level (E6).
            if (/think|budget/i.test(err.message ?? "")) refused400 = true;
            continue;
          }
          continue walk;
        }

        const reply = await readJsonWithin(attempt.res, Math.max(2_000, deadline - Date.now()));
        if (typeof reply === "symbol" || !reply || typeof reply !== "object") {
          const why = typeof reply === "symbol" ? "did not arrive in time" : "was not JSON";
          refusals.push(`${model}'s reply body ${why} (the ${attempt.slot} key)`);
          report({ status: 502, message: `Gemini's reply ${why}.`, reason: "" }, 0);
          continue walk;
        }
        const declined = blockedReason(reply);
        if (declined) {
          logError(`502 blocked: ${declined}, ${model} on the ${attempt.slot} key, ${picture}, in ${took()}`);
          return fail(502, "blocked", `${declined}. Try a tighter screenshot that shows only the answer key, or use the JSON way.`);
        }
        const text = replyText(reply);
        const key = parseReply(text);
        if (!key) {
          unreadable = true;
          const finish = reply?.candidates?.[0]?.finishReason ?? "none";
          refusals.push(`${model}${rung ? " rung 2" : ""} gave no usable key (finish ${finish}, ${text.length} chars)`);
          continue;
        }
        found = { key, out: attempt, rung };
        break walk;
      }
    }

    const after = refusals.length ? ` after ${refusals.join("; ")}` : "";
    if (!found) {
      if (unreadable) {
        logError(`502 empty_reply: no usable key, ${picture}, in ${took()}${after}`);
        return fail(502, "empty_reply", "No answer key was found in this picture.");
      }
      const { err, tried } = reported ?? { err: { status: 502, message: "", reason: "" } as GeminiError, tried: 0 };
      logError(`502 gemini_failed: ${picture}, in ${took()}${after}` + (err.message ? `: ${brief(err.message)}` : ""));
      return fail(502, "gemini_failed", tried > 0 ? scrub(geminiErrorMessage(err, tried)) : err.message || "Gemini could not be reached.");
    }

    const { key, out, rung } = found;
    const entries = entryCount(key);
    if (!key.found || entries === 0) {
      // found:false is an answer, and its note says what the picture is and
      // what to upload instead (an ID-only key, several sets, a question
      // page). That note is what the creator reads; a reply with none gets
      // the fixed line.
      const why = scrub(key.notes.trim());
      logError(
        `502 empty_reply: ${model} found no answer key, ${picture}, on the ${out.slot} key in ${took()}${after}` +
          (why ? `; notes: ${brief(why)}` : "")
      );
      return fail(502, "empty_reply", why || "No answer key was found in this picture.");
    }
    log(
      `200 ok: ${entries} entries in ${key.groups.length} group(s), ${picture}, ${model}${rung ? " rung 2" : ""} ` +
        `on the ${out.slot} key in ${took()}${after}`
    );
    return json({ ok: true, version: FUNCTION_VERSION, model, key });
  } catch (e) {
    logError(`500 internal: ${brief(e instanceof Error ? e.message : String(e))}`);
    return fail(500, "internal", "Unexpected error.");
  }
});
