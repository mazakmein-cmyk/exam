/**
 * ask/admin.ts — what the admin console's "Create custom test with AI" card
 * reads, writes and works out (docs/custom-tests-ask.md 4.4, 6.3, 6.4, 11;
 * plan 16). No React.
 *
 *   loadAskAdmin        admin_ct_ask_stats: the settings, the testers, the tally
 *   saveAskSettings     admin_ct_ask_settings_set { p_settings }: only the "ask" part
 *   setAskTester        admin_ct_ask_tester_set { p_email, p_on }
 *   runAskCheck         the edge function's Check ({ check: true })
 *   the pure helpers    limits checked before any call, the patch that is sent,
 *                       the Check's rows, the figures of Today and Last 7 days
 *
 * This is the ONE file under src/ that may call rpc("admin_ct_…")
 * (custom-tests-contract.test.mjs holds that and checks every call below
 * against the SQL's argument names): each call is a literal
 * .rpc("name", { … }), and the student-side ct_* functions are never called
 * from here (api.ts is their door).
 *
 * "The function is not there" (the SQL file not pasted) is a state of its own
 * (`reason: "missing-migration"`), never an error. Flat result shapes, not
 * unions: the project compiles with strictNullChecks off.
 *
 * Information only: nothing here switches anything off, starts any work or
 * holds a target or a review date.
 *
 * Words: the deck's admin lines come from ./copy; the few lines the deck does
 * not have (the tester refusals, Save, Try again, the labels of the exam and
 * the cannot-do kinds, the Check's failures) are ASK_ADMIN_EXTRA below,
 * worded by the plain-words rules (no "I", no "please", no "!").
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invalidateAppSetting } from "@/lib/appSettings";
import { ctKeys } from "@/hooks/use-custom-tests";
import { classifyError } from "../api";
import { fmtInt } from "../format";
import { CUSTOM_TESTS_SETTINGS_KEY } from "../types";
import * as C from "./copy";
import { readAskSettings } from "./settings";
import type { AskAdminStats, AskCheckKey, AskCheckReply, AskKeySlot, AskSettings, AskSwitch, AskTallyCounts, AskTesterResult } from "./types";
import {
    ASK_FUNCTION,
    ASK_FUNCTION_VERSION,
    ASK_KEY_SECRETS,
    ASK_KEY_SLOTS,
    ASK_KNOWN_EXAMS,
    ASK_KNOWN_EXAM_NAMES,
    ASK_LIMIT_RANGES,
    ASK_MIGRATION,
    ASK_SWITCHES,
    ASK_UNSUPPORTED,
} from "./types";

export { ASK_MIGRATION };

// ── Words the deck does not have ─────────────────────────────────────────────

export const ASK_ADMIN_EXTRA = {
    add: "Add",
    addPlaceholder: "E-mail of a student account",
    removeLabel: (email: string) => `Remove ${email}`,
    noTesters: "No testers yet.",
    testerNotFound: "No account has this e-mail.",
    testerNotStudent: "This is not a student account. Only student accounts can be testers.",
    testerFailed: "The testers could not be changed. Try again.",
    unit: "messages",
    save: "Save",
    saving: "Saving…",
    discard: "Discard",
    saved: "Settings saved",
    saveFailed: "The settings could not be saved. Try again.",
    saveNetwork: "Could not reach the server. Your changes are kept.",
    tryAgain: "Try again",
    loadFailed: `${C.ASK_NAME} could not be loaded`,
    checkRest: "You can check again in a few seconds.",
    // The runbook (contract 12.3) tells the owner to look for "not allowed".
    checkNotAdmin: "Check is not allowed. Sign in as the admin, and make sure the SQL file is pasted.",
    checkSignedOut: "Log in again, then check.",
    checkNotDeployed: "The function is not deployed on this project yet.",
    checkNetwork: "Could not reach the server. Try again.",
    checkFailed: "The check did not come back. Try again.",
    lastGoodNone: "None yet",
    siteVersion: (version: string) => `site: ${version}`,
    statusOf: (status: number) => `status ${status}`,
    anotherExam: "Another exam",
    yes: "Yes",
    no: "No",
    day: (n: number) => `${fmtInt(n)} ${n === 1 ? "day" : "days"}`,
    speedUnder1: "Under 1 second",
    speed1to2: "1 to 2.5 seconds",
    speed2to6: "2.5 to 6 seconds",
    speedOver6: "Over 6 seconds",
    kinds: {
        difficulty: "Difficulty",
        negative_marking: "Negative marking",
        marks: "Marks",
        explanations: "Explanations",
        new_questions: "New questions",
        full_paper: "Full paper",
        other_language: "Another language",
        repeat_last: "Repeat of an earlier test",
        other: "Something else",
    } as Record<string, string>,
} as const;

// ── Calls ────────────────────────────────────────────────────────────────────

type PgError = { code?: string; message?: string; details?: string; hint?: string; status?: number };
type Raw = { data: unknown; error: PgError | null; status?: number };

/** What a failed call comes to: the kind the house sorts it into, and the sentence the database gave. */
type Failure = { kind: "missing" | "denied" | "network" | "error"; message: string };

function failureOf(error: PgError | null | undefined, thrown: boolean, status?: number): Failure {
    const kind = classifyError(typeof status === "number" && error && error.status == null ? { ...error, status } : error, thrown);
    const message = String(error?.message ?? "");
    if (kind === "missing") return { kind: "missing", message };
    // Only the admin gate's own refusal is shown as a sentence; an expired session is a failed read.
    if (kind === "auth" && /access denied/i.test(message)) return { kind: "denied", message };
    if (kind === "network") return { kind: "network", message };
    return { kind: "error", message };
}

async function settle(run: () => PromiseLike<unknown>): Promise<{ data: unknown; failure: Failure | null }> {
    let raw: Raw;
    try {
        raw = (await run()) as Raw;
    } catch (e) {
        return { data: null, failure: failureOf({ message: (e as Error)?.message }, true) };
    }
    if (raw.error) return { data: null, failure: failureOf(raw.error, false, raw.status) };
    return { data: raw.data, failure: null };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// ── Load ─────────────────────────────────────────────────────────────────────

export type AskAdminLoadResult = {
    ok: boolean;
    /** "denied": not the admin (the database's sentence is in `message`); "error": a read that failed. */
    reason?: "missing-migration" | "denied" | "error";
    message?: string;
    stats?: AskAdminStats;
};

export async function loadAskAdmin(): Promise<AskAdminLoadResult> {
    const { data, failure } = await settle(() => (supabase as any).rpc("admin_ct_ask_stats"));
    if (failure) {
        if (failure.kind === "missing") return { ok: false, reason: "missing-migration" };
        if (failure.kind === "denied") return { ok: false, reason: "denied", message: failure.message };
        return { ok: false, reason: "error" };
    }
    if (!isObject(data) || data.ok !== true || !isObject(data.settings)) return { ok: false, reason: "error" };
    return { ok: true, stats: normaliseStats(data) };
}

/** The reply with every gap filled, so the card never meets an undefined. */
function normaliseStats(raw: Record<string, unknown>): AskAdminStats {
    const obj = (v: unknown) => (isObject(v) ? v : {});
    const students = obj(raw.students);
    const tests = obj(raw.tests);
    const t = (v: unknown) => ({ ask: Number(obj(v).ask) || 0, ask_ai: Number(obj(v).ask_ai) || 0 });
    const state = obj(raw.state);
    return {
        ok: true,
        settings: readAskSettings(raw.settings),
        day: typeof raw.day === "string" ? raw.day : "",
        today: obj(raw.today) as AskTallyCounts,
        last7: obj(raw.last7) as AskTallyCounts,
        days: Array.isArray(raw.days)
            ? raw.days.filter(isObject).map((d) => ({ day: String(d.day ?? ""), calls: Number(d.calls) || 0, site_limit_reached: d.site_limit_reached === true }))
            : [],
        students: { today: Number(students.today) || 0, last7: Number(students.last7) || 0 },
        heaviest: Array.isArray(raw.heaviest)
            ? raw.heaviest.filter(isObject).map((h) => ({ email: String(h.email ?? ""), calls: Number(h.calls) || 0 }))
            : [],
        tests: { today: t(obj(tests).today), last7: t(obj(tests).last7) },
        state: {
            last_ok_at: typeof state.last_ok_at === "string" ? state.last_ok_at : null,
            last_ok_model: typeof state.last_ok_model === "string" ? state.last_ok_model : null,
            last_fail_at: typeof state.last_fail_at === "string" ? state.last_fail_at : null,
            last_fail_class: (typeof state.last_fail_class === "string" ? state.last_fail_class : null) as AskAdminStats["state"]["last_fail_class"],
        },
        testers: testersOf(raw.testers),
    };
}

function testersOf(value: unknown): { email: string }[] {
    return Array.isArray(value) ? value.filter(isObject).map((x) => ({ email: String(x.email ?? "") })) : [];
}

// ── The switch and the two limits ────────────────────────────────────────────

export type AskLimitKey = "per_student" | "per_day";
export const ASK_LIMIT_KEYS: AskLimitKey[] = ["per_student", "per_day"];
export const ASK_LIMIT_LABELS: Record<AskLimitKey, string> = { per_student: C.adminPerStudent, per_day: C.adminPerSite };

export const ASK_SWITCH_LABELS: Record<AskSwitch, string> = { off: C.adminSwitchOff, testers: C.adminSwitchTesters, on: C.adminSwitchOn };

/** What the form holds: the switch as it is, the limits as typed. */
export type AskDraft = { mode: AskSwitch; per_student: string; per_day: string };

export const askDraftFrom = (s: AskSettings): AskDraft => ({ mode: s.mode, per_student: String(s.per_student), per_day: String(s.per_day) });

/**
 * A typed limit: a whole number written in digits, inside its range (0 is
 * allowed: it lets nothing through). Null when it is not.
 */
export function parseAskLimit(typed: string, key: AskLimitKey): number | null {
    const text = String(typed ?? "").trim();
    if (!/^[0-9]+$/.test(text)) return null;
    const n = Number(text);
    const [lo, hi] = ASK_LIMIT_RANGES[key];
    return Number.isSafeInteger(n) && n >= lo && n <= hi ? n : null;
}

/** The range line under a field: "0–100 messages." */
export function askLimitRange(key: AskLimitKey): string {
    const [lo, hi] = ASK_LIMIT_RANGES[key];
    return `${lo}–${hi} ${ASK_ADMIN_EXTRA.unit}.`;
}

/** The first limit that is not a whole number inside its range, as a sentence; null when all are fine. Checked before any call. */
export function askLimitProblem(draft: AskDraft): string | null {
    for (const key of ASK_LIMIT_KEYS) {
        if (parseAskLimit(draft[key], key) == null) {
            const [lo, hi] = ASK_LIMIT_RANGES[key];
            return `${ASK_LIMIT_LABELS[key]} must be a whole number from ${lo} to ${hi}.`;
        }
    }
    return null;
}

/** Only what differs from what the database holds: the setter merges, so another admin's change to the other key is never overwritten. */
export function askPatchFrom(draft: AskDraft, saved: AskSettings): Partial<AskSettings> {
    const patch: Partial<AskSettings> = {};
    if (draft.mode !== saved.mode) patch.mode = draft.mode;
    for (const key of ASK_LIMIT_KEYS) {
        const n = parseAskLimit(draft[key], key);
        if (n == null ? draft[key].trim() !== String(saved[key]) : n !== saved[key]) {
            // A typed value that is not a valid limit is checked (askLimitProblem) before this is sent.
            (patch as Record<string, unknown>)[key] = n ?? draft[key].trim();
        }
    }
    return patch;
}

export type AskSaveResult = { ok: boolean; message?: string; settings?: AskSettings };

/**
 * Save the "ask" settings. A bad value never leaves the page; one the
 * database still refuses comes back as its own sentence. On success the
 * memoised settings row is dropped and the gate and bank queries refreshed, so
 * every custom-test screen open in this tab reads the new switch.
 */
export async function saveAskSettings(patch: Partial<AskSettings>, queryClient?: QueryClient | null): Promise<AskSaveResult> {
    const { data, failure } = await settle(() => (supabase as any).rpc("admin_ct_ask_settings_set", { p_settings: patch }));
    if (failure) {
        if (failure.kind === "missing") return { ok: false, message: C.adminNeedsSql(ASK_MIGRATION) };
        if (failure.kind === "network") return { ok: false, message: ASK_ADMIN_EXTRA.saveNetwork };
        return { ok: false, message: failure.message || ASK_ADMIN_EXTRA.saveFailed };
    }
    if (!isObject(data) || data.ok === false) return { ok: false, message: ASK_ADMIN_EXTRA.saveFailed };
    invalidateAppSetting(CUSTOM_TESTS_SETTINGS_KEY);
    if (queryClient) {
        await Promise.all([queryClient.invalidateQueries({ queryKey: ctKeys.gate() }), queryClient.invalidateQueries({ queryKey: ctKeys.bank() })]);
    }
    return { ok: true, settings: readAskSettings(data) };
}

// ── Testers ──────────────────────────────────────────────────────────────────

export type AskTesterChange = { ok: boolean; reason?: "not_found" | "not_student" | "missing-migration" | "error"; message?: string; testers?: { email: string }[] };

/** The words for a refusal of admin_ct_ask_tester_set. */
export function askTesterRefusal(reason: string | undefined): string {
    if (reason === "not_found") return ASK_ADMIN_EXTRA.testerNotFound;
    if (reason === "not_student") return ASK_ADMIN_EXTRA.testerNotStudent;
    return ASK_ADMIN_EXTRA.testerFailed;
}

/** Add (`on` true) or remove a tester by e-mail; the database finds the account without regard to case. */
export async function setAskTester(email: string, on: boolean): Promise<AskTesterChange> {
    const typed = String(email ?? "").trim();
    const { data, failure } = await settle(() => (supabase as any).rpc("admin_ct_ask_tester_set", { p_email: typed, p_on: on }));
    if (failure) {
        if (failure.kind === "missing") return { ok: false, reason: "missing-migration", message: C.adminNeedsSql(ASK_MIGRATION) };
        return { ok: false, reason: "error", message: failure.kind === "denied" ? failure.message : ASK_ADMIN_EXTRA.testerFailed };
    }
    const reply = data as AskTesterResult;
    if (isObject(reply) && reply.ok === true) return { ok: true, testers: testersOf(reply.testers) };
    if (isObject(reply) && reply.ok === false && (reply.reason === "not_found" || reply.reason === "not_student")) {
        return { ok: false, reason: reply.reason, message: askTesterRefusal(reply.reason) };
    }
    return { ok: false, reason: "error", message: ASK_ADMIN_EXTRA.testerFailed };
}

// ── Check ────────────────────────────────────────────────────────────────────

export type AskCheckOutcome = {
    ok: boolean;
    reason?: "not_admin" | "signed_out" | "not_deployed" | "network" | "failed";
    message?: string;
    reply?: AskCheckReply;
};

const CHECK_FAILURES: Record<string, string> = {
    not_admin: ASK_ADMIN_EXTRA.checkNotAdmin,
    signed_out: ASK_ADMIN_EXTRA.checkSignedOut,
    not_deployed: ASK_ADMIN_EXTRA.checkNotDeployed,
    network: ASK_ADMIN_EXTRA.checkNetwork,
    failed: ASK_ADMIN_EXTRA.checkFailed,
};
const checkFailure = (reason: NonNullable<AskCheckOutcome["reason"]>): AskCheckOutcome => ({ ok: false, reason, message: CHECK_FAILURES[reason] });

/**
 * Ask the function to try each key once (contract 4.4). supabase.functions.invoke
 * folds any non-2xx into `error` and keeps the Response on error.context: 403 is
 * a caller who is not the admin, 401 a signed-out one, 404 a function that is
 * not deployed here; no Response at all is the network.
 */
export async function runAskCheck(): Promise<AskCheckOutcome> {
    let result: { data: unknown; error: unknown };
    try {
        result = await supabase.functions.invoke(ASK_FUNCTION, { body: { check: true } });
    } catch {
        return checkFailure("network");
    }
    if (result.error) {
        const status = Number((result.error as { context?: { status?: unknown } })?.context?.status);
        if (!Number.isFinite(status)) return checkFailure("network");
        if (status === 403) return checkFailure("not_admin");
        if (status === 401) return checkFailure("signed_out");
        if (status === 404) return checkFailure("not_deployed");
        return checkFailure("failed");
    }
    const reply = readCheckReply(result.data);
    return reply ? { ok: true, reply } : checkFailure("failed");
}

/** The reply of 4.4, or null when it is not one. */
export function readCheckReply(data: unknown): AskCheckReply | null {
    if (!isObject(data) || typeof data.version !== "string" || !Array.isArray(data.keys)) return null;
    return {
        version: data.version,
        model: typeof data.model === "string" ? data.model : "",
        model_ignored: data.model_ignored === true,
        form: (data.form === "responseJsonSchema" ? "responseJsonSchema" : "responseFormat") as AskCheckReply["form"],
        keys: data.keys.filter(isObject).map((k) => ({
            slot: k.slot as AskKeySlot,
            present: k.present === true,
            answered: k.answered === true,
            status: typeof k.status === "number" ? k.status : null,
            model_version: typeof k.model_version === "string" ? k.model_version : null,
        })),
    };
}

/** Does the deployed function match the version this site was built for? */
export const askVersionMatches = (reply: Pick<AskCheckReply, "version">): boolean => reply.version === ASK_FUNCTION_VERSION;

export type AskKeyRow = { slot: AskKeySlot; secret: string; state: "missing" | "answered" | "silent"; modelVersion: string | null; status: number | null };

/** One row for each of the five slots in their fixed order; a slot the reply leaves out is not set. */
export function askCheckRows(reply: Pick<AskCheckReply, "keys">): AskKeyRow[] {
    return ASK_KEY_SLOTS.map((slot) => {
        const key: AskCheckKey | undefined = reply.keys.find((k) => k.slot === slot);
        const state: AskKeyRow["state"] = !key || !key.present ? "missing" : key.answered ? "answered" : "silent";
        return { slot, secret: ASK_KEY_SECRETS[slot], state, modelVersion: state === "answered" ? key.model_version : null, status: state === "silent" ? key.status : null };
    });
}

/**
 * Google's answers that make the window's own key unusable, so the function
 * walks the shared keys instead (contract 4.5; the function's call.ts: 400 "API
 * key not valid", 401/403, 404). A 429, a 5xx or no answer on the own key ends
 * the walk there: the shared keys are NOT in use, and the note would be untrue.
 */
export const ASK_OWN_KEY_REFUSED_STATUSES: readonly number[] = [400, 401, 403, 404];

/** The window's own key is there but Google refused it, and a shared key is there to take over: the shared keys are in use. */
export const askOwnKeyRefused = (reply: Pick<AskCheckReply, "keys"> | null | undefined): boolean => {
    if (!reply) return false;
    const rows = askCheckRows(reply);
    const own = rows.find((r) => r.slot === "own");
    return (
        !!own &&
        own.state === "silent" &&
        ASK_OWN_KEY_REFUSED_STATUSES.includes(own.status as number) &&
        rows.some((r) => r.slot !== "own" && r.state !== "missing")
    );
};

/**
 * Whether the card shows "The window's own key is refused": a Check made on
 * this visit is the newest word and decides (a key fixed since the morning no
 * longer gets the note beside its own "Answered"); without one, today's tally.
 */
export const askOwnKeyNote = (tallyToday: boolean, reply: Pick<AskCheckReply, "keys"> | null | undefined): boolean =>
    reply ? askOwnKeyRefused(reply) : tallyToday;

/** "10 Dec 2026, 9:41 pm", India time. */
export function fmtAskWhen(iso: string | null | undefined): string {
    const at = iso ? new Date(iso) : null;
    if (!at || Number.isNaN(at.getTime())) return "";
    return at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
}

/** "10 Dec 2026, 9:41 pm · gemini-3.5-flash-lite", or "None yet". */
export function askLastGood(state: Pick<AskAdminStats["state"], "last_ok_at" | "last_ok_model"> | null | undefined): string {
    const when = fmtAskWhen(state?.last_ok_at);
    if (!when) return ASK_ADMIN_EXTRA.lastGoodNone;
    return state?.last_ok_model ? `${when} · ${state.last_ok_model}` : when;
}

// ── Today and the last seven days ────────────────────────────────────────────

const n = (counts: AskTallyCounts, key: string): number => Number((counts as Record<string, unknown>)[key]) || 0;
const sum = (counts: AskTallyCounts, keys: string[]): number => keys.reduce((total, key) => total + n(counts, key), 0);

export const ASK_FAIL_KEYS = [
    ["fail:google_refused", C.adminFailGoogleRefused],
    ["fail:google_error", C.adminFailGoogleError],
    ["fail:key_refused", C.adminFailKeyRefused],
    ["fail:needs_verifying", C.adminFailNeedsVerifying],
    ["fail:model_missing", C.adminFailModelMissing],
    ["fail:too_slow", C.adminFailTooSlow],
    ["fail:bad_reply", C.adminFailBadReply],
    ["fail:blocked", C.adminFailBlocked],
    ["fail:other", C.adminFailOther],
] as const;

export const ASK_SPEED_KEYS = [
    ["speed:under_1s", ASK_ADMIN_EXTRA.speedUnder1],
    ["speed:1_to_2_5s", ASK_ADMIN_EXTRA.speed1to2],
    ["speed:2_5_to_6s", ASK_ADMIN_EXTRA.speed2to6],
    ["speed:over_6s", ASK_ADMIN_EXTRA.speedOver6],
] as const;

/** Messages that went to Gemini and got an answer: one outcome each (contract 6.4). */
const GEMINI_READ = ["ok", "unclear", "off_topic", "stress", "distress"];
/** Messages read on the phone alone: one outcome each, a fixed reading or an ending. */
const PHONE_ALONE = ["phone:phone_only", "phone:not_understood", "phone:personal", "phone:off_topic", "phone:stress", "phone:distress"];
/** Stopped by our own limits: refused by the server, or held back on the phone. */
const STOPPED = ["refused:daily_limit", "refused:site_limit", "refused:test_limit", "phone:held_back"];

export type AskStatRow = {
    id: string;
    /** A group's own line carries its total; a sub line is one of its parts. */
    kind: "row" | "group" | "sub";
    label: string;
    /** [today, last 7 days]: the figures the table shows... */
    values: [number, number];
    /** ...and the words for them (en-IN grouping), or Yes/No and "N days" for the site's limit. */
    text: [string, string];
    /** A line set apart under this row, or null. */
    note: string | null;
};

export type AskStatsView = { rows: AskStatRow[]; heaviest: { email: string; calls: number }[]; ownKeyRefused: boolean };

const capitalFirst = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function row(id: string, label: string, today: number, last7: number, kind: AskStatRow["kind"] = "row", note: string | null = null): AskStatRow {
    return { id, kind, label, values: [today, last7], text: [fmtInt(today), fmtInt(last7)], note };
}

/**
 * The figures of Today and Last 7 days as plan 16 lists them. A group whose
 * parts are many (exams, kinds of failure) shows only the parts that are not
 * zero; the speed and the two kinds of test always show all of theirs. A note
 * appears only when it applies. Nothing here acts on a figure.
 */
export function askStatsView(stats: AskAdminStats): AskStatsView {
    const { today, last7 } = stats;
    const both = (keys: string[]): [number, number] => [sum(today, keys), sum(last7, keys)];
    const rows: AskStatRow[] = [];
    const add = (id: string, label: string, keys: string[], note: string | null = null, kind: AskStatRow["kind"] = "row") => {
        const [a, b] = both(keys);
        rows.push(row(id, label, a, b, kind, note));
    };
    /** Sub lines for each part that is not zero in either period (or every part, with `always`). */
    const subs = (parts: { id: string; label: string; keys: string[] }[], always = false) => {
        for (const p of parts) {
            const [a, b] = both(p.keys);
            if (always || a > 0 || b > 0) rows.push(row(p.id, p.label, a, b, "sub"));
        }
    };

    rows.push(row("students", C.adminStudents, stats.students.today, stats.students.last7));
    add("phone", C.adminReadOnPhone, PHONE_ALONE, C.adminPhoneCounts);
    add("gemini", C.adminReadByGemini, GEMINI_READ);
    add("understood", C.adminUnderstood, ["phone:phone_only", "ok"]);
    add("not_understood", C.adminNotUnderstood, ["phone:not_understood", "unclear"]);
    add("off_topic", C.adminOffTopic, ["phone:off_topic", "off_topic"]);

    const examParts = [
        // A row label starts with a capital ("state PSC" → "State PSC", "bank exam" → "Bank exam").
        ...ASK_KNOWN_EXAMS.map((id) => ({ id: `exam_missing:${id}`, label: capitalFirst(ASK_KNOWN_EXAM_NAMES[id]), keys: [`exam_missing:${id}`, `phone:exam_missing:${id}`] })),
        { id: "exam_missing:other", label: ASK_ADMIN_EXTRA.anotherExam, keys: ["exam_missing:other"] },
    ];
    add("exam_missing", C.adminExamMissing, examParts.flatMap((p) => p.keys), null, "group");
    subs(examParts);

    add("topic_missing", C.adminTopicMissing, ["not_found"]);

    const kindParts = ASK_UNSUPPORTED.map((c) => ({ id: `cannot_do:${c}`, label: ASK_ADMIN_EXTRA.kinds[c] ?? c, keys: [`unsupported:${c}`, `phone:unsupported:${c}`] }));
    add("cannot_do", C.adminCannotDo, kindParts.flatMap((p) => p.keys), null, "group");
    subs(kindParts);

    add("failures", C.adminFailures, ASK_FAIL_KEYS.map(([key]) => key), null, "group");
    for (const [key, label] of ASK_FAIL_KEYS) {
        const [a, b] = both([key]);
        if (a === 0 && b === 0) continue;
        const note = key === "fail:google_refused" ? C.adminNoteGoogleRefused : key === "fail:needs_verifying" ? C.adminNoteNeedsVerifying : null;
        rows.push(row(key, label, a, b, "sub", note));
    }

    add("stopped", C.adminStopped, STOPPED);
    const reachedToday = stats.days.some((d) => d.day === stats.day && d.site_limit_reached);
    const reachedDays = stats.days.filter((d) => d.site_limit_reached).length;
    const site = row("site_limit_reached", C.adminSiteLimitReached, reachedToday ? 1 : 0, reachedDays);
    site.text = [reachedToday ? ASK_ADMIN_EXTRA.yes : ASK_ADMIN_EXTRA.no, ASK_ADMIN_EXTRA.day(reachedDays)];
    rows.push(site);

    add("speed", C.adminSpeed, ASK_SPEED_KEYS.map(([key]) => key), null, "group");
    subs(ASK_SPEED_KEYS.map(([key, label]) => ({ id: key, label, keys: [key] })), true);

    rows.push(row("tests", C.adminTestsBegun, stats.tests.today.ask + stats.tests.today.ask_ai, stats.tests.last7.ask + stats.tests.last7.ask_ai, "group"));
    rows.push(row("tests:ask_ai", C.adminTestsWithGemini, stats.tests.today.ask_ai, stats.tests.last7.ask_ai, "sub"));
    rows.push(row("tests:ask", C.adminTestsWithoutGemini, stats.tests.today.ask, stats.tests.last7.ask, "sub"));

    return { rows, heaviest: stats.heaviest, ownKeyRefused: n(today, "own_key_unusable") > 0 };
}

/** The ranges of the settings, for a test that holds them against the SQL. */
export { ASK_LIMIT_RANGES, ASK_SWITCHES };
