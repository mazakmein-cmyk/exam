// supabase/functions/custom-test-ask/index.ts
//
// "Create custom test with AI" (code name "ask"): the front door. One
// student's message, read by Gemini into the form of docs/custom-tests-ask.md
// section 5, checked, and handed back to the phone. Gemini never sees the
// student's name, e-mail or id, never touches the database and never sees a
// question.
//
// This is the only file that touches Deno or supabase-js. ask.ts is plain code
// (the request check, the prompt, the schema, the reply checks, the tally);
// call.ts is the key walk. Nothing is imported from outside this folder.
//
// ─── THE DOORS, IN ORDER (contract 4.1) ──────────────────────────────────────
//   0  OPTIONS                       200, CORS headers
//   1  GET / HEAD                    200 {} — the deploy check
//   -  the body: over 36 KB, not a JSON object, or not a POST   400 bad_request
//   2  {check: true}                 the admin's Check (contract 4.4)
//   3  no signed-in user in the token's claims                   401 signed_out
//   4  the request's shape, or personal details in the message   400 bad_request
//   5  no Gemini key, or the Supabase env missing                502 ai_failed (not counted)
//   6  ct_ask_begin with the caller's token: 28000 → 401 signed_out; a
//      refusal → its code (and ct_ask__finish(null, ['refused:<reason>'], …));
//      any other error → 502 ai_failed (not counted)
//   7  the key walk (call.ts), then the checks (ask.ts readReply)
//                                    200 {ok: true, parse, left, stop}, or
//                                    502 ai_busy / ai_failed with left and stop
//   8  ct_ask__finish with the service role, after the reply
//      (EdgeRuntime.waitUntil when there is one, else awaited first)
//
// Every reply is JSON, {ok: false, code} for anything but a reading or the
// Check, and carries the version header:
//
//   curl -s -D - -o /dev/null -H "Authorization: Bearer <anon key>" \
//     https://<project>.supabase.co/functions/v1/custom-test-ask | grep -i x-custom-test-ask-version
//
// ─── LOGS ────────────────────────────────────────────────────────────────────
// One line per request, prefixed [custom-test-ask]: codes, sizes, key slots,
// the model id that answered, milliseconds and token counts. Never the
// message, the outline, the reply's text, a key, Google's message or
// e.message — the test captures every console line and checks.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import {
    ASK_BEGIN_REFUSALS,
    ASK_BODY_MAX_BYTES,
    ASK_BUDGET_MS,
    ASK_FUNCTION_VERSION,
    ASK_KEY_SECRETS,
    ASK_KEY_SLOTS,
    ASK_MODEL_SECRET,
    ASK_REPLY_STATUS,
    ASK_STOPS,
    ASK_VERSION_HEADER,
    buildBody,
    ASK_MESSAGE_MAX,
    checkProbe,
    checkRequest,
    codePoints,
    modelVersionOf,
    outcomeKey,
    personalIn,
    pickModel,
    readReply,
    tallyKeys,
    tokensOf,
} from "./ask.ts";
import type { AskBeginRefusal, AskFunctionKey, AskKeySlot, AskReplyCode, AskStop } from "./ask.ts";
import { checkKeys, currentForm, walk } from "./call.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

const HEADERS: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
    "Access-Control-Expose-Headers": ASK_VERSION_HEADER,
    [ASK_VERSION_HEADER]: ASK_FUNCTION_VERSION,
    "Content-Type": "application/json",
};

function send(status: number, body: Json): Response {
    return new Response(JSON.stringify(body), { status, headers: { ...HEADERS } });
}

type Counted = { left: number; stop: AskStop | null };

/** {ok: false, code} with the code's status; left and stop only when ct_ask_begin had passed. */
function fail(code: AskReplyCode, counted?: Counted): Response {
    const body: Json = { ok: false, code };
    if (counted) {
        body.left = counted.left;
        body.stop = counted.stop;
    }
    return send(ASK_REPLY_STATUS[code], body);
}

const log = (line: string) => console.log(`[custom-test-ask] ${line}`);
const byteLength = (s: string): number => new TextEncoder().encode(s).byteLength;

/** A database error's code (28000, 42501, PGRST202 …), safe to log. */
function codeOf(error: Json): string {
    const code = error?.code;
    return typeof code === "string" && /^[A-Za-z0-9_]{1,12}$/.test(code) ? code : "unknown";
}

/** The body as text, read no further than `limit` bytes. null = longer than the limit. */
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
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(all);
    } catch {
        return "";
    }
}

/** The raw token of an "Authorization: Bearer <token>" header. */
function bearerOf(req: Request): string | null {
    const m = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "");
    return m ? m[1] : null;
}

/**
 * A signed-in user: the token's own claims say role "authenticated" and carry
 * a sub. The gateway has checked the signature; no database work here.
 */
function signedIn(token: string | null): boolean {
    if (!token) return false;
    const parts = token.split(".");
    if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return false;
    try {
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const bin = atob(padded);
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        const claims = JSON.parse(new TextDecoder().decode(bytes));
        return claims?.role === "authenticated" && typeof claims?.sub === "string" && claims.sub.length > 0;
    } catch {
        return false;
    }
}

function env(name: string): string {
    return (Deno.env.get(name) ?? "").trim();
}

function keysFromEnv(): Partial<Record<AskKeySlot, string>> {
    const keys: Partial<Record<AskKeySlot, string>> = {};
    for (const slot of ASK_KEY_SLOTS) {
        const key = env(ASK_KEY_SECRETS[slot]);
        if (key) keys[slot] = key;
    }
    return keys;
}

function supabaseEnv(): { url: string; anon: string; service: string } {
    return {
        url: env("SUPABASE_URL"),
        anon: env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY"),
        service: env("SUPABASE_SERVICE_ROLE_KEY"),
    };
}

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };

function userClient(url: string, anon: string, token: string) {
    return createClient(url, anon, { ...NO_SESSION, global: { headers: { Authorization: `Bearer ${token}` } } });
}

type FinishArgs = {
    p_day: string | null;
    p_keys: AskFunctionKey[];
    p_model: string | null;
    p_ms: number | null;
    p_tokens_in: number | null;
    p_tokens_out: number | null;
};

/** ct_ask__finish with the service role. Never throws; logs only a code. */
async function finish(url: string, service: string, args: FinishArgs): Promise<void> {
    try {
        const admin = createClient(url, service, NO_SESSION);
        const { error } = await admin.rpc("ct_ask__finish", args);
        if (error) log(`finish failed ${codeOf(error)}`);
    } catch {
        log("finish failed thrown");
    }
}

/** After the reply when the platform allows (EdgeRuntime.waitUntil); else the caller awaits it first. */
function afterReply(work: Promise<void>): Promise<void> | null {
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (runtime && typeof runtime.waitUntil === "function") {
        try {
            runtime.waitUntil(work);
            return null;
        } catch {
            return work;
        }
    }
    return work;
}

// ─── Check (contract 4.4) ────────────────────────────────────────────────────

async function check(req: Request, arrived: number): Promise<Response> {
    const { url, anon } = supabaseEnv();
    if (!url || !anon) {
        log("check 502 ai_failed no_env");
        return fail("ai_failed");
    }
    const token = bearerOf(req);
    if (!token) {
        log("check 403 off no_token");
        return fail("off");
    }
    const { data, error } = await userClient(url, anon, token).rpc("admin_ct_ask_stats");
    if (error || data?.ok !== true) {
        log(`check 403 off ${error ? codeOf(error) : "refused"}`);
        return fail("off");
    }
    const { model, ignored } = pickModel(Deno.env.get(ASK_MODEL_SECRET));
    const probe = checkProbe(new Date(arrived).toISOString().slice(0, 10));
    const keys = await checkKeys({
        keys: keysFromEnv(),
        model,
        body: (form) => buildBody(probe, form),
        deadline: arrived + ASK_BUDGET_MS,
        modelVersion: modelVersionOf,
    });
    const form = currentForm();
    log(
        `check 200 form=${form} model_ignored=${ignored} ` +
            keys.map((k) => `${k.slot}:${k.present ? (k.status ?? "none") : "absent"}`).join(",") +
            ` ms=${Date.now() - arrived}`
    );
    return send(200, { version: ASK_FUNCTION_VERSION, model, model_ignored: ignored, form, keys });
}

// ─── A student's message ─────────────────────────────────────────────────────

async function handle(req: Request, arrived: number): Promise<Response> {
    if (req.method !== "POST") {
        log("400 bad_request method");
        return fail("bad_request");
    }
    const raw = await readCapped(req, ASK_BODY_MAX_BYTES);
    if (raw === null) {
        log("400 bad_request too_big");
        return fail("bad_request");
    }
    let body: Json = null;
    try {
        body = JSON.parse(raw);
    } catch {
        body = null;
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
        log(`400 bad_request not_json bytes=${byteLength(raw)}`);
        return fail("bad_request");
    }

    // Door 2: the admin's Check.
    if (body.check === true) return await check(req, arrived);

    // Door 3: a signed-in user, from the token's own claims.
    const token = bearerOf(req);
    if (!token || !signedIn(token)) {
        log("401 signed_out claims");
        return fail("signed_out");
    }

    // Door 4: the request's shape and sizes; no personal details.
    const ask = checkRequest(body);
    if (!ask) {
        // Only a message within the size rule is looked at: the e-mail pattern
        // takes quadratic time, and a 36 KB "message" would burn seconds of CPU.
        const message = body.message;
        const personal = typeof message === "string" && codePoints(message) <= ASK_MESSAGE_MAX && personalIn(message);
        log(`400 bad_request ${personal ? "personal" : "shape"} bytes=${byteLength(raw)}`);
        return fail("bad_request");
    }

    // Door 5: keys and env, before anything is counted.
    const keys = keysFromEnv();
    const { url, anon, service } = supabaseEnv();
    if (!url || !anon || !service) {
        log("502 ai_failed no_env");
        return fail("ai_failed");
    }
    if (!Object.keys(keys).length) {
        log("502 ai_failed no_key");
        return fail("ai_failed");
    }

    // Door 6: ct_ask_begin with the caller's own token.
    let begun: { data: Json; error: Json };
    try {
        begun = await userClient(url, anon, token).rpc("ct_ask_begin");
    } catch {
        log("502 ai_failed begin_thrown");
        return fail("ai_failed");
    }
    if (begun.error) {
        const code = codeOf(begun.error);
        if (code === "28000") {
            log("401 signed_out 28000");
            return fail("signed_out");
        }
        log(`502 ai_failed begin_error ${code}`);
        return fail("ai_failed");
    }
    const data = begun.data;
    if (data?.ok === false && (ASK_BEGIN_REFUSALS as readonly string[]).includes(data?.reason)) {
        const reason = data.reason as AskBeginRefusal;
        const code: AskReplyCode = reason === "off" || reason === "not_tester" ? "off" : reason;
        log(`${ASK_REPLY_STATUS[code]} ${code} refused:${reason}`);
        const pending = afterReply(
            finish(url, service, {
                p_day: null,
                p_keys: [`refused:${reason}` as AskFunctionKey],
                p_model: null,
                p_ms: null,
                p_tokens_in: null,
                p_tokens_out: null,
            })
        );
        if (pending) await pending;
        return fail(code);
    }
    const day = data?.day;
    const left = data?.left;
    const stop = data?.stop ?? null;
    const goodBegin =
        data?.ok === true &&
        typeof day === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        typeof left === "number" &&
        Number.isInteger(left) &&
        left >= 0 &&
        (stop === null || (ASK_STOPS as readonly string[]).includes(stop));
    if (!goodBegin) {
        log("502 ai_failed begin_shape");
        return fail("ai_failed");
    }
    const counted: Counted = { left, stop };

    // Door 7: the key walk and the checks. From here the message is counted:
    // every failure carries left and stop, and ct_ask__finish is told.
    let response: Response;
    let finishArgs: FinishArgs;
    try {
        const { model } = pickModel(Deno.env.get(ASK_MODEL_SECRET));
        const result = await walk({ keys, model, body: (form) => buildBody(ask, form), deadline: arrived + ASK_BUDGET_MS });
        // A key the budget left no time to ask was not tried: it is not tallied as refused.
        const slots = result.tries.filter((t) => t.sent).map((t) => ({ slot: t.slot, good: t.status === 200 }));
        const tried = result.tries.map((t) => `${t.slot}:${t.status ?? t.cls}`).join(",");
        const ms = Date.now() - arrived;
        const answer = result.answer;
        const tokens = answer ? tokensOf(answer.json) : { in: null, out: null };
        const sizes = `bytes=${byteLength(raw)} lines=${ask.outline.length}`;
        const read = answer ? readReply(answer.json, ask) : null;
        if (answer && read?.ok) {
            const answered = modelVersionOf(answer.json) ?? model;
            const outcome = outcomeKey(read.parse.intent);
            log(
                `200 ${outcome} tried=${tried} model=${answered} form=${answer.form} ms=${ms} ` +
                    `in=${tokens.in ?? "-"} out=${tokens.out ?? "-"} repair=${read.repairs} drop=${read.drops} ${sizes}`
            );
            response = send(200, { ok: true, parse: read.parse, left, stop });
            finishArgs = {
                p_day: day,
                p_keys: tallyKeys({
                    outcome,
                    slots,
                    ownUnusable: result.ownUnusable,
                    parse: read.parse,
                    repairs: read.repairs,
                    drops: read.drops,
                }),
                p_model: answered,
                p_ms: ms,
                p_tokens_in: tokens.in,
                p_tokens_out: tokens.out,
            };
        } else {
            const cls = read && !read.ok ? read.fail : (result.cls ?? "other");
            const code: AskReplyCode = !answer && result.busy ? "ai_busy" : "ai_failed";
            log(`502 ${code} fail:${cls} tried=${tried} ms=${ms} in=${tokens.in ?? "-"} out=${tokens.out ?? "-"} ${sizes}`);
            response = fail(code, counted);
            finishArgs = {
                p_day: day,
                p_keys: tallyKeys({ outcome: `fail:${cls}` as AskFunctionKey, slots, ownUnusable: result.ownUnusable }),
                p_model: null,
                p_ms: ms,
                p_tokens_in: tokens.in,
                p_tokens_out: tokens.out,
            };
        }
    } catch (e) {
        log(`502 ai_failed fail:other thrown ${e instanceof Error ? e.name.replace(/[^A-Za-z]/g, "").slice(0, 30) : "value"}`);
        response = fail("ai_failed", counted);
        finishArgs = {
            p_day: day,
            p_keys: ["fail:other"],
            p_model: null,
            p_ms: Date.now() - arrived,
            p_tokens_in: null,
            p_tokens_out: null,
        };
    }

    // Door 8: after the reply.
    const pending = afterReply(finish(url, service, finishArgs));
    if (pending) await pending;
    return response;
}

Deno.serve(async (req: Request) => {
    const arrived = Date.now();
    if (req.method === "OPTIONS") return send(200, {});
    if (req.method === "GET" || req.method === "HEAD") return send(200, {});
    try {
        return await handle(req, arrived);
    } catch (e) {
        log(`502 ai_failed thrown ${e instanceof Error ? e.name.replace(/[^A-Za-z]/g, "").slice(0, 30) : "value"}`);
        return fail("ai_failed");
    }
});
