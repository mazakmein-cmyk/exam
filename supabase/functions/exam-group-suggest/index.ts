// supabase/functions/exam-group-suggest/index.ts
//
// "Suggested: Law (new group)" — the admin console's Settings tab asks this
// function which exam group a NEW category belongs to, in the one case the
// rules cannot answer: the admin is typing a category name and no "keyword
// maps to group" rule matched it. One Gemini call, one suggestion, nothing
// written. The admin still presses Add, and every failure here becomes "no
// suggestion — filed under Others" in the panel (src/lib/examGroupSuggest.ts),
// never a blocked add.
//
// This file is the front door and the ONLY one in the function that touches
// Deno or supabase-js. The request check, the prompt, the reply's schema and
// how a reply is read back onto the groups the console already has live in
// suggest.ts, which the Node tests run as it is. Everything else is imported
// as it stands, never copied: the Gemini transport is ai-pdf-import's gemini.ts,
// the admin check is topic-tagger's adminGate, and the request shape is the
// tagger's buildBody — the one with history on these keys.
//
// ─── REQUESTS ────────────────────────────────────────────────────────────────
//   OPTIONS                                the CORS preflight
//   GET / HEAD, or anything with no body   200 { ok, version } — the deploy check
//   POST { action: "suggest", category, groups }
//                                          200 { ok, version, model,
//                                                suggestion: { group, is_new, reason } }
//   a body that is not that                400 bad_request
//   no Bearer token, or not an admin       401 unauthorized — says nothing more
//   no Supabase env or no Gemini key       503 not_configured
//   Gemini refused / failed / timed out    502 gemini_failed
//   Gemini declined the content            502 blocked
//   a reply that names no usable group     502 empty_reply — none at all, or a
//                                          new group that is only the category's
//                                          own name (suggest.ts, parseReply)
//
// Every failure is { error: { code, message } } with the status above — the
// envelope the client unwraps — and writes ONE log line prefixed
// [exam-group-suggest], so the function log says which door a request hit.
//
// The body is checked BEFORE the caller: the gateway has already demanded a
// JWT (below), and a malformed request costs neither a database call nor a
// Gemini call. So a well-formed body with the wrong action is a 400 even with
// no token, and a good body with no token is a 401.
//
// ─── SECURITY ────────────────────────────────────────────────────────────────
// config.toml keeps verify_jwt = true for this function: the gateway refuses
// any request without a valid project JWT, so the internet at large never
// reaches this code. That is not enough on its own — the anon key IS a valid
// JWT, and it ships in every browser — so a suggestion also needs the caller's
// own token to pass admin_topic_tagger_gate(), the console's two-address e-mail
// gate, asked through a client that forwards the caller's Authorization header
// (PostgREST verifies the signature, the SQL checks the claim). The anon key
// alone never buys a Gemini call.
//
// The caller chooses the category and the group names, so a caller who got in
// could steer the prompt — which is why getting in means being an admin. The
// model is not the caller's to choose, and the reply is read as one short name
// and one sentence, nothing else.
//
// ─── KEYS AND MODELS ─────────────────────────────────────────────────────────
// The GEMINI_API_KEY* secrets shared with ai-pdf-import and the topic tagger.
// One logical generateContent call per MODEL with allowFallback: a key that
// refuses (quota, a suspended key, a model its project does not offer) hands
// the request to the next configured key. A model every key refuses hands it
// to the next model in the chain — EXAM_GROUP_SUGGEST_MODEL as a comma list,
// else DEFAULT_MODEL_CHAIN (suggest.ts) — all inside one deadline
// (TOTAL_TIMEOUT_MS). The reply names the model that answered.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { configuredSlots, gemini, geminiErrorMessage } from "../ai-pdf-import/gemini.ts";
import type { GeminiError, GeminiResult } from "../ai-pdf-import/gemini.ts";
import { adminGate } from "../topic-tagger/db.ts";
import { blockedReason, buildBody, readJsonWithin, replyText } from "../topic-tagger/models.ts";
import { buildPrompt, parseReply, pickModels, readSuggestRequest, suggestionSchema } from "./suggest.ts";

/**
 * Which build is live. It rides on EVERY response this function writes — the
 * 400s, 401s and 502s included — so one curl settles whether a deploy landed.
 * verify_jwt is on here, so that curl must carry the anon key
 * (VITE_SUPABASE_PUBLISHABLE_KEY in .env); without it the GATEWAY answers, and
 * the gateway's 401 has no version header:
 *
 *   curl -s -D - -o /dev/null -H "Authorization: Bearer <anon key>" \
 *     https://<project>.supabase.co/functions/v1/exam-group-suggest | grep -i x-exam-group-suggest-version
 *
 * Keep it on ONE line, in double quotes, with no spaces in the value. Bump it
 * whenever the function changes in a way worth telling apart.
 */
const FUNCTION_VERSION = "2026-12-02.suggest-1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Expose-Headers": "x-exam-group-suggest-version",
  "x-exam-group-suggest-version": FUNCTION_VERSION,
};

/**
 * Above the largest request readSuggestRequest accepts, in any script. 100
 * names of 50 characters and an 80-character category come to about 5.5 KB in
 * Latin letters, but 15 KB in Devanagari (3 bytes a character), 20 KB in
 * emoji (4) and 31 KB for characters JSON writes as \u escapes (6). The
 * request carries EVERY group, so a cap under that would refuse every
 * suggestion once the stored names added up past it — the same reason the
 * group check counts as the database does (suggest.ts).
 */
const MAX_BODY_BYTES = 32 * 1024;
/** One deadline per model's call, however many keys it walks. */
const CALL_TIMEOUT_MS = 20_000;
/**
 * The budget for the whole chain. A first model that times out leaves no room
 * for another; a first model that is refused at once (404 on every key, the
 * usual case this chain exists for) leaves nearly all of it.
 */
const TOTAL_TIMEOUT_MS = 24_000;
/** Below this much time left, the next model is not worth starting. */
const MIN_CALL_MS = 4_000;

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

const log = (line: string) => console.log(`[exam-group-suggest] ${line}`);
const logError = (line: string) => console.error(`[exam-group-suggest] ${line}`);

function badRequest(message: string): Response {
  log(`400 bad_request: ${message}`);
  return fail(400, "bad_request", message);
}
/** One answer for every caller who is not let in. Why goes to the log, never to the caller. */
function unauthorized(why: string): Response {
  log(`401 unauthorized: ${why}`);
  return fail(401, "unauthorized", "Not authorized.");
}

/**
 * The body as text, read no further than `limit` bytes — req.text() would
 * buffer whatever was sent before its size could be judged. null = longer
 * than the limit. (The topic tagger's reader, for the same reason.)
 */
async function readCapped(req: Request, limit: number): Promise<string | null> {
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
    return "";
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
    if (raw === null) return badRequest(`The request is larger than ${MAX_BODY_BYTES / 1024} KB.`);
    if (!raw.trim()) return json({ ok: true, version: FUNCTION_VERSION });
    if (req.method !== "POST") return badRequest(`Send the request as a POST, not a ${req.method}.`);

    let body: Json = null;
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }
    const request = readSuggestRequest(body);
    if (!request.ok) return badRequest(request.message);

    // An admin's own JWT. No token is refused before any client exists.
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "");
    if (!bearer) return unauthorized("no Bearer token");

    // Legacy names first (what this project injects today), new-style key
    // names as fallback — the order ai-pdf-import and the tagger read them in.
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey) {
      logError("503 not_configured: SUPABASE_URL or the anon key is missing from the function's environment");
      return fail(503, "not_configured", "The function is missing its Supabase keys. Redeploy it from the Supabase dashboard or CLI.");
    }
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${bearer[1]}` } },
    });
    if (!(await adminGate(userClient))) return unauthorized("the admin gate refused the caller");

    // Told to an admin only: which keys exist is nobody else's business.
    const slots = configuredSlots();
    if (!slots.length) {
      logError("503 not_configured: no GEMINI_API_KEY* secret is set");
      return fail(503, "not_configured", "No Gemini key is configured on this project. Add GEMINI_API_KEY under Edge Functions → Secrets.");
    }
    const firstSlot = slots[0];
    const models = pickModels(Deno.env.get("EXAM_GROUP_SUGGEST_MODEL"));
    const prompt = buildPrompt(request.category, request.groups);
    const started = Date.now();
    const deadline = started + TOTAL_TIMEOUT_MS;

    // Walk the model chain. Each model gets the whole key chain; a model every
    // key refuses (or that throws) hands over to the next, while time remains.
    // One line is logged at the end, naming every refusal, so a walk reads as
    // one event rather than one per model. The success line names them too: a
    // suggestion that took a second model, and the time that cost, says why.
    let model = models[0];
    let out: GeminiResult | null = null;
    let res: Response | null = null;
    const refusals: string[] = [];
    // The error the caller hears is the most telling one in the walk. A quota
    // or permission answer (429, 403) is one the admin can act on, and ranks
    // first; a model this project is not offered (404) says the least, since
    // that refusal is what the next model in the chain is for; everything else
    // (busy, silent, unreachable, a call that threw) ranks between them. A
    // later error takes the place of the one held only by outranking it, so a
    // tie keeps the first.
    const rank = (status: number) => (status === 429 || status === 403 ? 2 : status === 404 ? 0 : 1);
    let reported: { err: GeminiError; tried: number } | null = null;
    for (const candidate of models) {
      const remaining = deadline - Date.now();
      if (remaining < MIN_CALL_MS) {
        // In tenths: rounded to whole seconds, 3.6 s left would log as "4 s
        // left", as if a model had been skipped with the floor still in hand.
        refusals.push(`${candidate} not tried (${(remaining / 1000).toFixed(1)} s left)`);
        break;
      }
      model = candidate;
      let attempt: GeminiResult;
      try {
        attempt = await gemini(
          `/models/${model}:generateContent`,
          { method: "POST", body: buildBody(model, 0, prompt, suggestionSchema()) },
          firstSlot,
          true,
          Math.min(CALL_TIMEOUT_MS, remaining)
        );
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        refusals.push(`${model} threw: ${message.slice(0, 120)}`);
        const err = { status: 502, message: message || "Gemini could not be reached.", reason: "" };
        if (!reported || rank(err.status) > rank(reported.err.status)) reported = { err, tried: 0 };
        continue;
      }
      if (attempt.ok && attempt.res) {
        out = attempt;
        res = attempt.res;
        break;
      }
      const err = attempt.error ?? { status: attempt.res?.status ?? 502, message: "", reason: "" };
      refusals.push(`${model} answered ${err.status}${err.reason ? ` ${err.reason}` : ""} on ${attempt.tried} key(s)`);
      if (!reported || rank(err.status) > rank(reported.err.status)) reported = { err, tried: attempt.tried };
    }
    if (!out || !res) {
      const { err, tried } = reported ?? { err: { status: 502, message: "", reason: "" }, tried: 0 };
      logError(`502 gemini_failed: ${refusals.join("; ")}` + (err.message ? `: ${err.message.slice(0, 200)}` : ""));
      return fail(502, "gemini_failed", tried > 0 ? geminiErrorMessage(err, tried) : err.message || "Gemini could not be reached.");
    }

    // gemini() stops its clock when the headers arrive; the body gets what is
    // left of the call's deadline (never under 2 s), so a stalled body cannot
    // hold the request.
    const reply = await readJsonWithin(res, Math.max(2_000, deadline - Date.now()));
    if (typeof reply === "symbol" || !reply || typeof reply !== "object") {
      const why = typeof reply === "symbol" ? "did not arrive in time" : "was not JSON";
      logError(`502 gemini_failed: ${model}'s reply body ${why} (the ${out.slot} key)`);
      return fail(502, "gemini_failed", `Gemini's reply ${why}.`);
    }
    const declined = blockedReason(reply);
    if (declined) {
      logError(`502 blocked: ${declined} for ${JSON.stringify(request.category)}`);
      return fail(502, "blocked", `${declined}.`);
    }
    const text = replyText(reply);
    const suggestion = parseReply(text, request.groups, request.category);
    if (!suggestion) {
      const finish = reply?.candidates?.[0]?.finishReason ?? "none";
      logError(
        `502 empty_reply: ${model} named no usable group for ${JSON.stringify(request.category)} ` +
          `(finish ${finish}): ${JSON.stringify(text.slice(0, 160))}`
      );
      return fail(502, "empty_reply", "Gemini's reply named no usable group.");
    }

    log(
      `${JSON.stringify(request.category)} → ${JSON.stringify(suggestion.group)} ` +
        `(${suggestion.is_new ? "new group" : "existing"}), ${model} on the ${out.slot} key in ${Date.now() - started} ms` +
        (refusals.length ? ` after ${refusals.join("; ")}` : "")
    );
    return json({ ok: true, version: FUNCTION_VERSION, model, suggestion });
  } catch (e) {
    console.error("[exam-group-suggest] 500 internal:", e);
    return fail(500, "internal", e instanceof Error ? e.message : "Unexpected error.");
  }
});
