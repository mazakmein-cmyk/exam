// supabase/functions/custom-test-ask/call.ts
//
// The key walk and the HTTP call to Gemini (plan 15, contract 4.5). No Deno
// here either: the keys come in as an argument, so the Node tests drive this
// file through a scripted global fetch.
//
// The walk:
//   - CT_ASK_API_KEY (slot "own"), when present, is used in place of the
//     shared keys. Only a key that cannot be used at all — 400 "API key not
//     valid", 401/403, 404 for the model — moves the walk on to the shared
//     keys (tally own_key_unusable). A 429, a 5xx, a network error or a slow
//     reply on it ends the walk.
//   - The four shared keys start at a different key each time (the start
//     rotates) and resting keys go last.
//   - A key that refuses fast (429, 400 "API key not valid", 401/403, 404,
//     5xx, a network error) hands the request to the next key, but only while
//     at least ASK_NEXT_KEY_MIN_MS of the ASK_BUDGET_MS budget remain. A slow
//     key (the budget ran out) ends the walk: no time is left.
//   - Resting: 429 → Google's retry time held between 1 and 15 minutes, 2
//     minutes when it names none, until Google's next midnight (Pacific) for
//     a per-day quota; 400/401/403 → 30 minutes; 404 → 10 minutes. Kept in
//     this running copy of the function only.
//   - The request form: responseFormat first. A 400 "invalid argument" (that
//     is not about the key) tries the other form once on the same key; the
//     form that answers is remembered.
//
// Nothing here logs. What the caller logs is codes, slots and times; never a
// key, never Google's message.

import {
    ASK_KEY_SLOTS,
    ASK_NEXT_KEY_MIN_MS,
    ASK_REST_429_DEFAULT_MS,
    ASK_REST_429_MAX_MS,
    ASK_REST_429_MIN_MS,
    ASK_REST_MISSING_MS,
    ASK_REST_REFUSED_MS,
} from "./ask.ts";
import type { AskFailClass, AskKeySlot, AskRequestForm } from "./ask.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const SHARED_SLOTS = ASK_KEY_SLOTS.filter((s) => s !== "own") as Exclude<AskKeySlot, "own">[];

/** The classes after which the next key is tried. */
const MOVE_ON = new Set<AskFailClass>(["google_refused", "google_error", "key_refused", "needs_verifying", "model_missing"]);
/** The classes that make the window's own key unusable (the walk goes on to the shared keys). */
const UNUSABLE = new Set<AskFailClass>(["key_refused", "needs_verifying", "model_missing"]);
/** "Busy": every key tried answered 429 or 5xx (or could not be reached). */
const BUSY = new Set<AskFailClass>(["google_refused", "google_error"]);

// ── Memory of this running copy ──────────────────────────────────────────────

type Rest = { until: number; cls: AskFailClass };
const resting = new Map<AskKeySlot, Rest>();
let rotation = 0;
let rememberedForm: AskRequestForm = "responseFormat";

/** The request form in use: the one tried first. */
export function currentForm(): AskRequestForm {
    return rememberedForm;
}

const otherForm = (form: AskRequestForm): AskRequestForm => (form === "responseFormat" ? "responseJsonSchema" : "responseFormat");

function restOf(slot: AskKeySlot, now: number): Rest | null {
    const rest = resting.get(slot);
    return rest && rest.until > now ? rest : null;
}

// ── Reading a response within the time left ──────────────────────────────────

const TIMED_OUT = Symbol("timed out");

/**
 * Read a body, but not past `ms` (copied from topic-tagger/models.ts
 * readJsonWithin). On time out the request is aborted: the body is already
 * locked by the reader, so cancelling the stream alone would leave the
 * connection open.
 */
async function readWithin<T>(res: Response, ms: number, read: (r: Response) => Promise<T>, abort: () => void): Promise<T | typeof TIMED_OUT> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), Math.max(1, ms));
    });
    try {
        const out = await Promise.race([read(res), timedOut]);
        if (out === TIMED_OUT) {
            abort();
            res.body?.cancel().catch(() => {});
        }
        return out;
    } finally {
        clearTimeout(timer);
    }
}

/** What a refusal says about the key, read from Google's error body. Used to classify; never logged or returned. */
type GoogleError = {
    apiKeyInvalid: boolean;
    invalidArgument: boolean;
    verification: boolean;
    perDay: boolean;
    retryMs: number | null;
};

/** "32s", "32.5s" or "1m" → milliseconds. */
function parseDelay(raw: unknown): number | null {
    if (typeof raw !== "string") return null;
    const m = /^(\d+(?:\.\d+)?)\s*(s|m)?$/i.exec(raw.trim());
    if (!m) return null;
    const n = Number(m[1]) * ((m[2] ?? "s").toLowerCase() === "m" ? 60_000 : 1000);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

async function readGoogleError(res: Response, ms: number, abort: () => void): Promise<GoogleError> {
    const out: GoogleError = { apiKeyInvalid: false, invalidArgument: false, verification: false, perDay: false, retryMs: null };
    const header = res.headers.get("retry-after");
    if (header && /^\d+$/.test(header.trim())) out.retryMs = Number(header.trim()) * 1000;
    const text = await readWithin(res, ms, (r) => r.text().catch(() => ""), abort);
    if (typeof text !== "string" || !text) return out;
    out.verification = /FREE_TIER_VERIFICATION_REQUIRED/.test(text);
    try {
        const parsed = JSON.parse(text);
        const err = (Array.isArray(parsed) ? parsed[0]?.error : parsed?.error) ?? {};
        const message = typeof err?.message === "string" ? err.message : "";
        const details: Json[] = Array.isArray(err?.details) ? err.details : [];
        const reasons = details.map((d: Json) => d?.reason).filter((r: unknown) => typeof r === "string");
        const status = typeof err?.status === "string" ? err.status : "";
        out.apiKeyInvalid = reasons.includes("API_KEY_INVALID") || /api key not valid/i.test(message);
        out.invalidArgument = !out.apiKeyInvalid && (status === "INVALID_ARGUMENT" || /invalid argument/i.test(message));
        out.retryMs = parseDelay(details.find((d: Json) => d?.retryDelay)?.retryDelay) ?? out.retryMs;
        // Every quota the 429 names, not only the first: a per-minute and a
        // per-day quota can be listed together, and the day's one decides.
        const violations: Json[] = details.flatMap((d: Json) => (Array.isArray(d?.violations) ? d.violations : []));
        const perDayQuota = violations.some((v: Json) => /per_?day|daily|perday/i.test(`${v?.quotaId ?? ""} ${v?.quotaMetric ?? ""}`));
        out.perDay = perDayQuota || /per\s*day|daily/i.test(message);
    } catch {
        out.apiKeyInvalid = /api key not valid/i.test(text);
    }
    return out;
}

function classify(status: number, err: GoogleError): AskFailClass {
    if (status === 400) return err.apiKeyInvalid ? "key_refused" : "other";
    if (status === 401) return "key_refused";
    if (status === 403) return err.verification ? "needs_verifying" : "key_refused";
    if (status === 404) return "model_missing";
    if (status === 429) return "google_refused";
    if (status >= 500 && status <= 599) return "google_error";
    return "other";
}

/** The start of Google's next day: midnight in America/Los_Angeles. */
export function nextPacificMidnight(nowMs: number): number {
    const DAY = 86_400_000;
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/Los_Angeles",
            hourCycle: "h23",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        }).formatToParts(new Date(nowMs));
        const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
        const [h, m, s] = [get("hour"), get("minute"), get("second")];
        if (![h, m, s].every(Number.isFinite)) throw new Error("no parts");
        const into = ((h % 24) * 3600 + m * 60 + s) * 1000 + (((nowMs % 1000) + 1000) % 1000);
        return nowMs + DAY - into;
    } catch {
        const into = (((nowMs - 8 * 3_600_000) % DAY) + DAY) % DAY;
        return nowMs + DAY - into;
    }
}

/** How long a refusal rests the key, or null when it rests nothing. */
export function restMs(cls: AskFailClass, err: GoogleError | null, now: number): number | null {
    if (cls === "google_refused") {
        if (err?.perDay) return Math.max(ASK_REST_429_MIN_MS, nextPacificMidnight(now) - now);
        const asked = err?.retryMs ?? ASK_REST_429_DEFAULT_MS;
        return Math.max(ASK_REST_429_MIN_MS, Math.min(ASK_REST_429_MAX_MS, asked));
    }
    if (cls === "key_refused" || cls === "needs_verifying") return ASK_REST_REFUSED_MS;
    if (cls === "model_missing") return ASK_REST_MISSING_MS;
    return null;
}

// ── One request on one key ───────────────────────────────────────────────────

/** `sent` = the request went out (false only when no time was left to send it). */
type Once = { status: number | null; cls: AskFailClass | null; json: Json; err: GoogleError | null; sent: boolean };

/**
 * One POST to generateContent, bounded by what is left of the budget. cls
 * null = 200 with a JSON object. A 200 that is late or not JSON is a failure
 * of its own (too_slow, bad_reply) but still an answer from the key.
 */
async function callOnce(key: string, model: string, body: Json, deadline: number): Promise<Once> {
    const left = deadline - Date.now();
    if (left <= 0) return { status: null, cls: "too_slow", json: null, err: null, sent: false };
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    const timer = setTimeout(abort, left);
    let res: Response;
    try {
        res = await fetch(`${GEMINI_BASE}/models/${model}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify(body),
            signal: ctl.signal,
        });
    } catch {
        clearTimeout(timer);
        return { status: null, cls: ctl.signal.aborted ? "too_slow" : "google_error", json: null, err: null, sent: true };
    }
    clearTimeout(timer);
    const rest = Math.max(1, deadline - Date.now());
    if (res.status === 200) {
        const json = await readWithin(res, rest, (r) => r.json().catch(() => null), abort);
        if (json === TIMED_OUT) return { status: 200, cls: "too_slow", json: null, err: null, sent: true };
        if (typeof json !== "object" || json === null || Array.isArray(json)) return { status: 200, cls: "bad_reply", json: null, err: null, sent: true };
        return { status: 200, cls: null, json, err: null, sent: true };
    }
    const err = await readGoogleError(res, rest, abort);
    return { status: res.status, cls: classify(res.status, err), json: null, err, sent: true };
}

export type KeyResult = {
    slot: AskKeySlot;
    /** Google's HTTP status of the last request on this key; null when none came (network, timeout). */
    status: number | null;
    /** null = a good answer (200 and a JSON object). */
    cls: AskFailClass | null;
    json: Json;
    /** The form of the last request on this key. */
    form: AskRequestForm;
    err: GoogleError | null;
    ms: number;
    /** A request went out on this key. False when the budget was gone before it could be sent: not counted as the key's answer. */
    sent: boolean;
};

/**
 * One key: the request in `form`; after a 400 "invalid argument" (not about
 * the key), the other form once on the same key, while the time allows. The
 * form that gets a 200 is remembered for the next request.
 */
export async function callKey(input: {
    slot: AskKeySlot;
    key: string;
    model: string;
    body: (form: AskRequestForm) => Json;
    deadline: number;
    form: AskRequestForm;
    allowSwitch: boolean;
}): Promise<KeyResult & { switched: boolean }> {
    const started = Date.now();
    let form = input.form;
    let once = await callOnce(input.key, input.model, input.body(form), input.deadline);
    const sent = once.sent;
    let switched = false;
    if (
        input.allowSwitch &&
        once.status === 400 &&
        once.err?.invalidArgument &&
        input.deadline - Date.now() >= ASK_NEXT_KEY_MIN_MS
    ) {
        switched = true;
        form = otherForm(form);
        once = await callOnce(input.key, input.model, input.body(form), input.deadline);
    }
    if (once.status === 200 && once.cls !== "too_slow") rememberedForm = form;
    return { slot: input.slot, status: once.status, cls: once.cls, json: once.json, form, err: once.err, ms: Date.now() - started, switched, sent };
}

// ── The walk ─────────────────────────────────────────────────────────────────

export type WalkResult = {
    tries: KeyResult[];
    /** The window's own key could not be used, so the shared keys were walked. */
    ownUnusable: boolean;
    /** The good answer (200, a JSON object), when there was one: the last try. */
    answer: KeyResult | null;
    /** The class of the last try; null when it answered well. */
    cls: AskFailClass | null;
    /** Every key tried answered 429 or 5xx (or was unreachable): ai_busy, not ai_failed. */
    busy: boolean;
};

export async function walk(input: {
    keys: Partial<Record<AskKeySlot, string>>;
    model: string;
    body: (form: AskRequestForm) => Json;
    deadline: number;
}): Promise<WalkResult> {
    const tries: KeyResult[] = [];
    let ownUnusable = false;
    let form = rememberedForm;
    let switchTried = false;

    const attempt = async (slot: AskKeySlot): Promise<KeyResult> => {
        const r = await callKey({
            slot,
            key: input.keys[slot] as string,
            model: input.model,
            body: input.body,
            deadline: input.deadline,
            form,
            allowSwitch: !switchTried,
        });
        if (r.switched) switchTried = true;
        form = r.form;
        tries.push(r);
        const now = Date.now();
        if (r.status === 200) resting.delete(slot);
        else if (r.cls) {
            const ms = restMs(r.cls, r.err, now);
            if (ms !== null) resting.set(slot, { until: now + ms, cls: r.cls });
        }
        return r;
    };

    const shared = SHARED_SLOTS.filter((s) => !!input.keys[s]);
    let done = false;
    if (input.keys.own) {
        const rest = restOf("own", Date.now());
        if (rest && UNUSABLE.has(rest.cls) && shared.length) {
            ownUnusable = true;
        } else {
            const r = await attempt("own");
            if (r.status !== 200 && r.cls && UNUSABLE.has(r.cls) && shared.length) ownUnusable = true;
            else done = true;
        }
    }

    if (!done && shared.length) {
        const start = rotation++ % shared.length;
        const rotated = [...shared.slice(start), ...shared.slice(0, start)];
        const now = Date.now();
        const order = [...rotated.filter((s) => !restOf(s, now)), ...rotated.filter((s) => !!restOf(s, now))];
        for (const slot of order) {
            if (tries.length > 0 && input.deadline - Date.now() < ASK_NEXT_KEY_MIN_MS) break;
            const r = await attempt(slot);
            if (r.status === 200 || !r.cls || !MOVE_ON.has(r.cls)) break;
        }
    }

    const last = tries[tries.length - 1] ?? null;
    return {
        tries,
        ownUnusable,
        answer: last && last.cls === null ? last : null,
        cls: last ? last.cls : "other",
        busy: tries.length > 0 && tries.every((t) => t.cls !== null && BUSY.has(t.cls)),
    };
}

// ── Check (contract 4.4) ─────────────────────────────────────────────────────

export type CheckKeyResult = {
    slot: AskKeySlot;
    present: boolean;
    answered: boolean;
    status: number | null;
    model_version: string | null;
};

/** One tiny real request on each key present, side by side. Rests nothing. */
export async function checkKeys(input: {
    keys: Partial<Record<AskKeySlot, string>>;
    model: string;
    body: (form: AskRequestForm) => Json;
    deadline: number;
    modelVersion: (reply: Json) => string | null;
}): Promise<CheckKeyResult[]> {
    const form = rememberedForm;
    return await Promise.all(
        ASK_KEY_SLOTS.map(async (slot): Promise<CheckKeyResult> => {
            const key = input.keys[slot];
            if (!key) return { slot, present: false, answered: false, status: null, model_version: null };
            const r = await callKey({ slot, key, model: input.model, body: input.body, deadline: input.deadline, form, allowSwitch: true });
            const answered = r.status === 200 && r.cls === null;
            return { slot, present: true, answered, status: r.status, model_version: answered ? input.modelVersion(r.json) : null };
        })
    );
}
