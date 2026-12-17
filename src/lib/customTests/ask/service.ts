/**
 * ask/service.ts — the one network call of "Create custom test with AI": a
 * student's message to the edge function `custom-test-ask`, and what the
 * phone remembers from the replies ("stop calling for today").
 *
 * Contract (docs/custom-tests-ask.md):
 *   4.3  every reply is JSON: 200 {ok: true, parse, left, stop}, or
 *        {ok: false, code} with the status of ASK_REPLY_STATUS (`left` and
 *        `stop` only on a counted failure). Any 401 is "signed out" without
 *        reading its body (the gateway's own 401 has none); any reply without
 *        this shape is `ai_failed`.
 *   7.3  a message goes to AI reading only while ct_ask_status() said
 *        on_for_me with `left` > 0 and no reply since said `stop` or a refusal
 *        (`off`, `test_limit`, `daily_limit`, `site_limit`), for a signed-in
 *        student (askMayCall).
 *   14   askCall(request, {signal}) never throws; it gives up after
 *        ASK_PHONE_WAIT_MS (plan 12.5: the function's budget plus four
 *        seconds) and never sends a message twice by itself.
 *
 * supabase.functions.invoke folds any non-2xx into `error` and keeps the
 * Response on error.context; the body is read from there, as
 * examGroupSuggest.ts does.
 *
 * "Stop calling for today" lives in memory, for this page load and this
 * account: after a stop or one of those refusals no further call leaves this
 * page today (the window reads on the phone instead). A reload asks
 * ct_ask_status() again, which reports the daily and site limits and `off`
 * itself, so nothing needs to outlive the page — and a limit the admin has
 * since raised is not held against the student for the rest of the day.
 */
import { supabase } from "@/integrations/supabase/client";
import type { CtRefused } from "../types";
import { localDay } from "../format";
import type { AskReply, AskReplyCode, AskReplyFail, AskReplyOk, AskRequest, AskStatus, AskStop } from "./types";
import { ASK_COUNTED_CODES, ASK_FUNCTION, ASK_INTENTS, ASK_PHONE_WAIT_MS, ASK_REPLY_STATUS, ASK_STOPS, ASK_SWITCHES } from "./types";

/** What, once learnt, keeps every further message on the phone today. */
export const ASK_HELD = ["off", "test_limit", "daily_limit", "site_limit"] as const;
export type AskHeld = (typeof ASK_HELD)[number];

const FAILED: AskReplyFail = { ok: false, code: "ai_failed" };
const failed = (): AskReplyFail => ({ ...FAILED });

// ── What the replies said: "stop calling for today" ─────────────────────────

let stopMemory: { day: string; reason: AskHeld } | null = null;

/** Why no message may go to AI reading today, as learnt from a reply on this page; null = nothing learnt. */
export function askStopToday(now: number = Date.now()): AskHeld | null {
    if (!stopMemory) return null;
    if (stopMemory.day !== localDay(now)) {
        stopMemory = null;
        return null;
    }
    return stopMemory.reason;
}

/** Test seam, and what a change of account does: forget what the replies said. */
export function forgetAskStop() {
    stopMemory = null;
}

/**
 * `sentAt` is when the request left, not when its reply landed: a limit
 * reached just before midnight is that day's, and must not hold the next one.
 */
function noteStop(reason: AskHeld, sentAt: number) {
    const day = localDay(sentAt);
    // The first stop of a day stands (no call goes out after it to learn another),
    // and a slow reply from an older day never replaces a newer day's stop.
    if (stopMemory && stopMemory.day >= day) return;
    stopMemory = { day, reason };
}

/** The memory belongs to one account: another sign-in, or a sign-out, forgets it. */
let watching = false;
let account: string | null | undefined;
/** Moves on every change of account: a reply to a request sent before it is not remembered. */
let accountEpoch = 0;

function watchAccount() {
    if (watching) return;
    watching = true;
    try {
        supabase.auth?.onAuthStateChange?.((_event, session) => {
            const id = session?.user?.id ?? null;
            if (account !== undefined && id !== account) {
                stopMemory = null;
                accountEpoch++;
            }
            account = id;
        });
    } catch {
        // No auth to watch (a stubbed client): nothing can change hands either.
    }
}

function remember(reply: AskReply, sentAt: number, epoch: number): AskReply {
    if (epoch !== accountEpoch) return reply; // sent for an account that has since gone
    if (reply.ok === false && (ASK_HELD as readonly string[]).includes(reply.code)) noteStop(reply.code as AskHeld, sentAt);
    else if (reply.stop) noteStop(reply.stop, sentAt);
    return reply;
}

// ── The shape of a reply (contract 4.3) ─────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isLeft = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isStop = (v: unknown): v is AskStop | null => v === null || (typeof v === "string" && (ASK_STOPS as readonly string[]).includes(v));

/** A 200 reading: {ok: true, parse, left, stop}. `parse` is checked line by line later, by read.ts readReply. */
function readOk(data: unknown): AskReplyOk | null {
    if (!isObject(data) || data.ok !== true) return null;
    const parse = data.parse;
    if (!isObject(parse) || typeof parse.intent !== "string" || !(ASK_INTENTS as readonly string[]).includes(parse.intent)) return null;
    if (!isLeft(data.left) || !isStop(data.stop)) return null;
    return { ok: true, parse: parse as AskReplyOk["parse"], left: data.left, stop: data.stop };
}

/** A non-2xx: {ok: false, code} with the code's own status; `left`/`stop` kept on a counted failure only. */
function readFail(status: number, data: unknown): AskReplyFail | null {
    if (!isObject(data) || data.ok !== false || typeof data.code !== "string") return null;
    if (!Object.prototype.hasOwnProperty.call(ASK_REPLY_STATUS, data.code)) return null;
    const code = data.code as AskReplyCode;
    if (ASK_REPLY_STATUS[code] !== status) return null;
    const reply: AskReplyFail = { ok: false, code };
    if ((ASK_COUNTED_CODES as readonly string[]).includes(code)) {
        if ("left" in data) {
            if (!isLeft(data.left)) return null;
            reply.left = data.left;
        }
        if ("stop" in data) {
            if (!isStop(data.stop)) return null;
            reply.stop = data.stop;
        }
    }
    return reply;
}

type InvokeError = { context?: { status?: unknown; json?: () => Promise<unknown> } } | null | undefined;

async function send(request: AskRequest, signal: AbortSignal): Promise<AskReply> {
    let result: { data: unknown; error: InvokeError };
    try {
        result = (await supabase.functions.invoke(ASK_FUNCTION, { body: request, signal })) as typeof result;
    } catch {
        return failed();
    }
    const { data, error } = result ?? { data: null, error: null };
    if (!error) return readOk(data) ?? failed();
    const ctx = error.context;
    const status = ctx && typeof ctx.status === "number" ? ctx.status : 0;
    // Any 401, the gateway's (no body) or the function's: signed out. The body is not read.
    if (status === 401) return { ok: false, code: "signed_out" };
    // No response at all (offline, DNS, an abort): the request never got an answer.
    if (!status || typeof ctx?.json !== "function") return failed();
    let body: unknown;
    try {
        body = await ctx.json();
    } catch {
        return failed(); // not JSON
    }
    return readFail(status, body) ?? failed();
}

/**
 * Send one message to AI reading. Never throws. One request per call, never
 * repeated: a reply it cannot read, a network error, the caller's abort and
 * ASK_PHONE_WAIT_MS passing are all `ai_failed`. After a stop or a refusal
 * that holds for the day (ASK_HELD), every later call answers that refusal at
 * once and sends nothing.
 */
export async function askCall(request: AskRequest, opts: { signal?: AbortSignal | null } | null = {}): Promise<AskReply> {
    watchAccount();
    const held = askStopToday();
    if (held) return { ok: false, code: held };
    const caller = opts?.signal ?? undefined;
    if (caller?.aborted) return failed();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const giveUp = new Promise<AskReply>((resolve) => {
        const stop = () => {
            controller.abort();
            resolve(failed());
        };
        timer = setTimeout(stop, ASK_PHONE_WAIT_MS);
        onAbort = stop;
        caller?.addEventListener("abort", onAbort, { once: true });
    });
    try {
        // A reply that comes in after the phone gave up is still remembered if it says stop.
        const sentAt = Date.now();
        const epoch = accountEpoch;
        const sent = send(request, controller.signal).then((reply) => remember(reply, sentAt, epoch));
        return await Promise.race([sent, giveUp]);
    } catch {
        return failed();
    } finally {
        clearTimeout(timer);
        if (onAbort) caller?.removeEventListener("abort", onAbort);
    }
}

// ── May this message go to AI reading? (contract 7.3) ───────────────────────

/** A ct_ask_status() answer with the shape of contract 6.3. */
export function isAskStatus(value: unknown): value is AskStatus {
    if (!isObject(value) || value.ok !== true) return false;
    if (typeof value.mode !== "string" || !(ASK_SWITCHES as readonly string[]).includes(value.mode)) return false;
    return typeof value.on_for_me === "boolean" && isLeft(value.left) && isStop(value.stop);
}

/**
 * Why a message is read on the phone alone, as far as the account and the
 * limits go: `signed_out`; `no_status` (ct_ask_status() failed, could not say,
 * or answered without its shape); or one of ASK_HELD. Every reason but
 * `signed_out` is a `phone:held_back` (contract 7.3).
 */
export type AskMayCall = { ok: true } | { ok: false; why: "signed_out" | "no_status" | AskHeld };

/**
 * The account half of contract 7.3 (the reading half — no early ending, the
 * exam settled, words left over, an outline — is the caller's):
 * signed in; ct_ask_status() answered on_for_me with `left` > 0 and no stop;
 * and nothing learnt since (`learnt`: askStopToday()) says stop.
 */
export function askMayCall(input: { signedIn: boolean; status: AskStatus | CtRefused | null | undefined; learnt: AskHeld | null }): AskMayCall {
    if (!input.signedIn) return { ok: false, why: "signed_out" };
    if (input.learnt) return { ok: false, why: input.learnt };
    const status = input.status;
    if (!isAskStatus(status)) return { ok: false, why: "no_status" };
    if (!status.on_for_me) return { ok: false, why: "off" };
    if (status.stop) return { ok: false, why: status.stop };
    if (status.left <= 0) return { ok: false, why: "no_status" };
    return { ok: true };
}
