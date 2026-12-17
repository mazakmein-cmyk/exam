/**
 * api.ts — every call the browser makes to the custom-test functions of
 * supabase/migrations/20261204000000_custom_tests.sql, one function each, with
 * the argument names exactly as the SQL declares them (PostgREST matches by
 * name). Nothing else in the client calls these functions;
 * src/__tests__/custom-tests-contract.test.mjs holds every name and argument
 * here to the SQL. One function, ct_had_before, comes from a later file
 * (20261209000000_custom_tests_had_before.sql); the app works without it.
 * So do ct_ask_status and ct_ask_note (20261210000000_custom_tests_ask.sql).
 *
 * Two kinds of "no":
 *   - an expected refusal (`{ok: false, reason}`: not enabled, daily limit,
 *     too few …) is a value, returned as data for the screen to word;
 *   - anything else throws a CtApiError whose `kind` says what went wrong:
 *       missing — the migration is not pasted (or PostgREST has not reloaded
 *                 its schema cache yet): the feature is simply not there;
 *       auth    — not signed in, or the session has expired;
 *       network — the request never got an answer;
 *       unknown — anything else.
 */
import { supabase } from "@/integrations/supabase/client";
import type {
    CtAcceptResult,
    CtAdminStats,
    CtBank,
    CtCheckResult,
    CtCreateInput,
    CtCreateResult,
    CtHadBefore,
    CtJson,
    CtList,
    CtMode,
    CtQuestionPage,
    CtRefused,
    CtResult,
    CtSaveResult,
    CtScope,
    CtSettings,
    CtShareResult,
    CtShared,
    CtStartResult,
    CtSubmitResult,
    CtTestDetail,
    CtTestPatch,
    CtTestSummary,
    CtTree,
} from "./types";
import { CUSTOM_TESTS_MIGRATION } from "./types";
import type { CtPatch } from "./runnerState";
import type { AskNoteResult, AskPhoneKey, AskStatus } from "./ask/types";

export type CtApiErrorKind = "missing" | "auth" | "network" | "unknown";

export class CtApiError extends Error {
    kind: CtApiErrorKind;
    code: string | null;
    /** The database function that failed. */
    fn: string;

    constructor(kind: CtApiErrorKind, fn: string, message: string, code: string | null = null) {
        super(message);
        this.name = "CtApiError";
        this.kind = kind;
        this.fn = fn;
        this.code = code;
    }
}

export function isCtApiError(e: unknown): e is CtApiError {
    return e instanceof CtApiError;
}

/** Is this result an expected refusal? */
export function isRefused(value: unknown): value is CtRefused {
    return !!value && typeof value === "object" && (value as { ok?: unknown }).ok === false;
}

type PgError = { code?: string; message?: string; details?: string; hint?: string; status?: number };

/**
 * A uuid the way Postgres reads one: 32 hex digits, a hyphen allowed after any
 * group of four, braces around it allowed. Anything else fails PostgREST's
 * cast with 22P02 before the function runs.
 */
export function isUuidLike(value: unknown): boolean {
    if (typeof value !== "string") return false;
    const bare = value.trim().replace(/^\{|\}$/g, "");
    return /^[0-9a-f]{4}(-?[0-9a-f]{4}){7}$/i.test(bare);
}

/** The refusal a malformed id gets: to the student it is a test or attempt that does not exist. */
const NOT_FOUND: CtRefused = { ok: false, reason: "not_found" };

/**
 * Sort a failure into a kind. "Missing" is recognised the way dbFeatures.ts
 * and paperTypeSettings.ts recognise an unpasted migration: PostgREST cannot
 * find the function (PGRST202) or a table (PGRST205), Postgres has no such
 * function (42883) or relation (42P01), or the words for those.
 */
export function classifyError(error: PgError | null | undefined, thrown = false): CtApiErrorKind {
    if (thrown) return "network";
    // supabase-js answers a request that never got a response (offline, DNS,
    // an abort) with status 0, whatever words the browser put in the message.
    if (error?.status === 0) return "network";
    const code = String(error?.code ?? "");
    const text = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`;
    if (["PGRST202", "PGRST205", "42883", "42P01"].includes(code)) return "missing";
    if (/schema cache|does not exist|could not find the function/i.test(text)) return "missing";
    // 28000 is what every custom_test_* function raises for a signed-out caller.
    if (code === "28000" || code === "PGRST301" || code === "PGRST302" || error?.status === 401) return "auth";
    // The admin functions raise "Access Denied" for anyone not on the admin list.
    if (/jwt|not signed in|not authenticated|invalid_authorization|access denied/i.test(text)) return "auth";
    if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(text)) return "network";
    return "unknown";
}

/**
 * One rpc. `ids` names the arguments that are uuids (or lists of them): a
 * malformed one — a hand-edited URL, a link cut short — never reaches the
 * server, and if the server's cast refuses one anyway (22P02) it comes back as
 * the refusal `not_found`, not as a thrown "unknown".
 */
async function call<T>(fn: string, args: Record<string, unknown> | undefined, ids: string[] = []): Promise<T> {
    const malformed = ids.some((name) => {
        const v = args?.[name];
        if (v == null) return false;
        return Array.isArray(v) ? !v.every(isUuidLike) : !isUuidLike(v);
    });
    if (malformed) return { ...NOT_FOUND } as T;
    let result: { data: unknown; error: PgError | null; status?: number };
    try {
        // The generated Database type does not know these functions yet.
        result = await (supabase.rpc as any)(fn, args);
    } catch (e) {
        throw new CtApiError("network", fn, (e as Error)?.message ?? String(e));
    }
    const { data, error, status } = result;
    if (error) {
        if (ids.length > 0 && error.code === "22P02") return { ...NOT_FOUND } as T;
        // The HTTP status rides on the response, not on the error: a 401 (an
        // expired session, a guest calling a student function) is 'auth'
        // whatever the body says, and 0 is a request that never got an answer.
        const kind = classifyError(typeof status === "number" && error.status == null ? { ...error, status } : error);
        const message = kind === "missing" ? `Apply ${CUSTOM_TESTS_MIGRATION} first` : error.message ?? "Request failed";
        throw new CtApiError(kind, fn, message, error.code ?? null);
    }
    if (data == null || typeof data !== "object") {
        throw new CtApiError("unknown", fn, `${fn} returned no result`);
    }
    noteServerClock((data as { server_now?: unknown }).server_now);
    return data as T;
}

// ── The server's clock ───────────────────────────────────────────────────────

/** Server time minus phone time, in ms, from the latest reply that carried `server_now`. */
let serverOffsetMs = 0;

function noteServerClock(serverNow: unknown) {
    if (typeof serverNow !== "string") return;
    const at = Date.parse(serverNow);
    if (Number.isFinite(at)) serverOffsetMs = at - Date.now();
}

/**
 * "Now" on the server's clock, as best this phone knows it. A countdown
 * outside the runner (the test page's and the hub's Resume) is a deadline
 * minus this, never minus the phone's own clock, which may be minutes out.
 */
export function ctServerNow(): number {
    return Date.now() + serverOffsetMs;
}

// ── Sittings begun and graded ────────────────────────────────────────────────

/**
 * A sitting began or was graded, or (Practice) one of its answers was
 * checked. The runner calls start, check and submit itself (a cache must
 * never sit between an answer and the server), so nothing else would tell the
 * cached list, test page, result and history counts that they are now out of
 * date; use-custom-tests.ts listens here and refreshes them.
 */
export type CtSittingEvent = { kind: "started" | "checked" | "submitted"; attemptId: string; testId: string | null };

const sittingListeners = new Set<(event: CtSittingEvent) => void>();

export function onCtSitting(listener: (event: CtSittingEvent) => void): () => void {
    sittingListeners.add(listener);
    return () => {
        sittingListeners.delete(listener);
    };
}

function announceSitting(event: CtSittingEvent) {
    for (const listener of [...sittingListeners]) {
        try {
            listener(event);
        } catch {
            // A listener's trouble is not the sitting's.
        }
    }
}

// ── Reading the bank (contract 3.1) ──────────────────────────────────────────

/** Groups and categories with questions, limits, today's quota and the caller's role. Anon too. */
export function ctBank(): Promise<CtBank | CtRefused> {
    return call("custom_test_bank", undefined);
}

/** The syllabus tree and facet counts for a scope, ticked nodes ignored. */
export function ctTree(scope: CtScope): Promise<CtTree | CtRefused> {
    return call("custom_test_tree", { p_scope: scope });
}

/**
 * The scope's questions a page at a time (stable order), or with `ids` exactly
 * those questions (≤ 100, in that order; the ones no longer in the bank come
 * back in `gone`).
 */
export function ctQuestions(
    scope: CtScope,
    opts: { page?: number; pageSize?: number; ids?: string[] | null } = {},
): Promise<CtQuestionPage | CtRefused> {
    return call("custom_test_questions", {
        p_scope: scope,
        p_page: opts.page ?? 1,
        p_page_size: opts.pageSize ?? 20,
        p_ids: opts.ids ?? null,
    });
}

/** When ct_had_before was last found missing (its file not pasted yet); 0 = never. */
let hadBeforeMissingAt = 0;
const HAD_BEFORE_ASK_AGAIN_MS = 5 * 60_000;

/**
 * Of these questions — the ones the student always includes or leaves out —
 * which they have answered before, and which they last got wrong: what a
 * history filter needs to count them rightly (tree.ts refInScope). At most
 * 1,000 ids.
 *
 * Null is "cannot say": the function comes from a later file than the rest,
 * and where that file is not pasted yet this is never an error for the
 * student — the builder counts as it did before the function existed, and the
 * question is not put again for five minutes.
 */
export async function ctHadBefore(ids: string[]): Promise<CtHadBefore | CtRefused | null> {
    if (hadBeforeMissingAt && Date.now() - hadBeforeMissingAt < HAD_BEFORE_ASK_AGAIN_MS) return null;
    try {
        const reply = await call<CtHadBefore | CtRefused>("ct_had_before", { p_ids: ids }, ["p_ids"]);
        hadBeforeMissingAt = 0;
        return reply;
    } catch (e) {
        if (isCtApiError(e) && e.kind === "missing") {
            hadBeforeMissingAt = Date.now();
            return null;
        }
        throw e;
    }
}

// ── Create custom test with AI (docs/custom-tests-ask.md 6.3) ───────────────
//
// Both functions come from a later file (20261210000000_custom_tests_ask.sql).
// Where it is not pasted yet, "no such function" is "cannot say" (null) and is
// not asked again for five minutes, as for ct_had_before: never an error on
// screen. Any other failure throws a CtApiError, as every wrapper does.

/** When each ct_ask_* function was last found missing; 0 = never. */
const askMissingAt = { ct_ask_status: 0, ct_ask_note: 0 };

async function askOrCannotSay<T>(fn: keyof typeof askMissingAt, run: () => Promise<T>): Promise<T | null> {
    if (askMissingAt[fn] && Date.now() - askMissingAt[fn] < HAD_BEFORE_ASK_AGAIN_MS) return null;
    try {
        const reply = await run();
        askMissingAt[fn] = 0;
        return reply;
    } catch (e) {
        if (isCtApiError(e) && e.kind === "missing") {
            askMissingAt[fn] = Date.now();
            return null;
        }
        throw e;
    }
}

/**
 * The window for this student today: `on_for_me`, how many messages are
 * `left` and why none are (`stop`). Writes nothing. Null = cannot say (the
 * file not pasted): the window reads on the phone alone.
 */
export function ctAskStatus(): Promise<AskStatus | CtRefused | null> {
    return askOrCannotSay("ct_ask_status", () => call<AskStatus | CtRefused>("ct_ask_status", undefined));
}

/**
 * Count what the phone read by itself (the fixed keys of ASK_TALLY_PHONE_KEYS;
 * the server counts the first ASK_NOTE_KEYS_MAX). An empty list is never sent
 * (contract 13, decision 7): it would use one of the day's notes for nothing,
 * so it is null without a request. Null too when the file is not pasted.
 */
export function ctAskNote(keys: AskPhoneKey[]): Promise<AskNoteResult | CtRefused | null> {
    if (!keys.length) return Promise.resolve(null);
    return askOrCannotSay("ct_ask_note", () => call<AskNoteResult | CtRefused>("ct_ask_note", { p_keys: keys }));
}

// ── Building (3.2) ───────────────────────────────────────────────────────────

/** Create (and with `start`, start) a test. Idempotent on `client_token`. */
export function ctCreate(test: CtCreateInput): Promise<CtCreateResult> {
    return call("custom_test_create", { p_test: test });
}

export type CtMistakesWhich = "wrong" | "wrong_or_skipped" | "all";

/** A one-section test of an attempt's mistakes that are still in the bank. */
export function ctCreateFromAttempt(input: {
    attemptId: string;
    which: CtMistakesWhich;
    name: string;
    mode: CtMode;
    clientToken: string;
    start: boolean;
}): Promise<CtCreateResult> {
    return call("custom_test_create_from_attempt", {
        p_attempt_id: input.attemptId,
        p_which: input.which,
        p_name: input.name,
        p_mode: input.mode,
        p_client_token: input.clientToken,
        p_start: input.start,
    }, ["p_attempt_id"]);
}

/** The caller's tests, most recent activity first. Files expired attempts first. */
export function ctList(): Promise<CtList | CtRefused> {
    return call("custom_test_list", undefined);
}

/** One of the caller's tests: recipe, availability, contents, every attempt. */
export function ctGet(testId: string): Promise<CtTestDetail | CtRefused> {
    return call("custom_test_get", { p_test_id: testId }, ["p_test_id"]);
}

export type CtUpdateResult = { ok: true; test: CtTestSummary } | CtRefused;

/** Rename, change mode or time. Never the questions. */
export function ctUpdate(testId: string, patch: CtTestPatch): Promise<CtUpdateResult> {
    return call("custom_test_update", { p_test_id: testId, p_patch: patch }, ["p_test_id"]);
}

export type CtDeleteResult = { ok: true; deleted: number } | CtRefused;

export function ctDelete(testId: string): Promise<CtDeleteResult> {
    return call("custom_test_delete", { p_test_id: testId }, ["p_test_id"]);
}

/** Up to 10 at once (the saved-limit dialog). */
export function ctDeleteMany(testIds: string[]): Promise<CtDeleteResult> {
    return call("custom_test_delete_many", { p_test_ids: testIds }, ["p_test_ids"]);
}

// ── Taking (3.3) ─────────────────────────────────────────────────────────────

/** Resume or begin (attempt null), or load that attempt as it stands. */
export async function ctStart(testId: string, attemptId: string | null): Promise<CtStartResult> {
    const result = await call<CtStartResult>("custom_test_start", { p_test_id: testId, p_attempt_id: attemptId }, ["p_test_id", "p_attempt_id"]);
    if (!isRefused(result) && result.attempt) {
        // Expired: the clock ran out while the student was away and the server has just graded it.
        announceSitting({ kind: result.expired ? "submitted" : "started", attemptId: result.attempt.id, testId: result.attempt.test_id ?? testId });
    } else if (isRefused(result) && result.reason === "submitted" && attemptId) {
        announceSitting({ kind: "submitted", attemptId: result.attempt_id ?? attemptId, testId });
    }
    return result;
}

/** Merge {question_id: {a, t, m, v}} into the attempt; returns the clock. */
export function ctSave(attemptId: string, patch: CtPatch): Promise<CtSaveResult> {
    return call("custom_test_save", { p_attempt_id: attemptId, p_patch: patch }, ["p_attempt_id"]);
}

/**
 * Sectional timing: save, lock this section, start the next one's clock.
 * `fromIndex` is the section the screen is leaving. The server moves only when
 * its clock is still in that section, so a call repeated after a lost reply
 * (even with an empty patch) never skips a second section.
 */
export function ctNextSection(attemptId: string, patch: CtPatch, fromIndex: number): Promise<CtSaveResult> {
    return call("custom_test_next_section", { p_attempt_id: attemptId, p_patch: patch, p_from_index: fromIndex }, ["p_attempt_id"]);
}

/** Practice mode: grade one answer and lock it. Safe to retry. */
export async function ctCheck(attemptId: string, questionId: string, answer: CtJson, seconds: number): Promise<CtCheckResult> {
    const result = await call<CtCheckResult>("custom_test_check", {
        p_attempt_id: attemptId,
        p_question_id: questionId,
        p_answer: answer,
        p_seconds: Math.max(0, Math.round(seconds || 0)),
    }, ["p_attempt_id", "p_question_id"]);
    // A checked answer is history at once ("Not seen before", "Got wrong before"), submitted or not.
    if (!isRefused(result)) announceSitting({ kind: "checked", attemptId, testId: null });
    return result;
}

/** Merge the last patch if the clock allows, then grade. Repeats return the same result. */
export async function ctSubmit(attemptId: string, patch: CtPatch): Promise<CtSubmitResult> {
    const result = await call<CtSubmitResult>("custom_test_submit", { p_attempt_id: attemptId, p_patch: patch }, ["p_attempt_id"]);
    if (!isRefused(result) || result.reason === "submitted") {
        // Graded now, or already graded (the clock, another tab): either way the list and the test page moved.
        announceSitting({ kind: "submitted", attemptId: result.attempt_id ?? attemptId, testId: null });
    }
    return result;
}

/** The caller's own submitted attempt, with every question and its key. */
export function ctResult(attemptId: string): Promise<CtResult | CtRefused> {
    return call("custom_test_result", { p_attempt_id: attemptId }, ["p_attempt_id"]);
}

// ── Sharing (3.5) ────────────────────────────────────────────────────────────

export function ctShare(testId: string, enable: boolean): Promise<CtShareResult> {
    return call("custom_test_share", { p_test_id: testId, p_enable: enable }, ["p_test_id"]);
}

/** What a share link shows. Anon too. Never a question. */
export function ctShared(code: string): Promise<CtShared | CtRefused> {
    return call("custom_test_shared", { p_code: code });
}

/** The caller's own copy of a shared test (the same copy on a second accept). */
export function ctAccept(code: string): Promise<CtAcceptResult> {
    return call("custom_test_accept", { p_code: code });
}

// ── Admin (3.6) ──────────────────────────────────────────────────────────────

/** Merge into the settings row; returns the merged settings. Gated to admins by the function. */
export function adminCtSettingsSet(settings: CtSettings): Promise<CtSettings | CtRefused> {
    return call("admin_custom_test_settings_set", { p_settings: settings });
}

export function adminCtStats(): Promise<CtAdminStats | CtRefused> {
    return call("admin_custom_test_stats", undefined);
}
