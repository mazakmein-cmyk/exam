/**
 * ask/turn.ts — the window of "Create custom test with AI" as plain code: one
 * conversation "session" the window creates once and keeps while the hub is on
 * screen (docs/custom-tests-ask.md section 14; plan 9.2, 12, 18).
 *
 * The window only waits and draws. Every step it takes goes through here:
 *
 *     const session = createAskSession({ bank, limits, category, io, onExam, onHandoff, onLogin });
 *     const snap = useSyncExternalStore(session.subscribe, session.getSnapshot);
 *     session.open();  session.send(text);  session.tap([offer]);  session.undo();
 *     session.skip();  session.see();  session.close();  session.setHubExam(category);
 *
 * One message (contract 7.3, 14):
 *   tidy → readMessage (against the settled exam's tree; a message that names
 *   another exam, or names one while none is settled, is read AGAIN against
 *   that exam's tree) → an early ending stops there, no call → when 7.3 allows
 *   (no ending, an exam, words left over, an outline, a request under 36 KB,
 *   and askMayCall: signed in, ct_ask_status() on_for_me with messages left,
 *   nothing learnt since) buildRequest → the AI call → readReply against the
 *   outline SENT with this message → mergeReadings → talk.ts. A call that
 *   gives no reading leaves the phone's own reading, with the reason (talk
 *   words it). What is sent is the tidied text; a message with personal
 *   details is never sent and is never kept in the thread.
 *
 * Everything from outside comes through `io` (AskTurnIo): the status and note
 * calls, the AI call with an AbortSignal, the tree of an exam, the account,
 * the clock, timers and the storage the hand-off spec is written to. The
 * session part of this file touches no global (no window, storage, Date.now or
 * setTimeout); askLiveIo() at the end wires the real ones.
 *
 * Never throws: every failed I/O ends as state (a trouble item, the phone's
 * own reading, the line under the box), and close() leaves no timer running.
 */
import type { CtBank, CtLimits, CtRefused, CtScope, CtTree } from "../types";
import type { CtDraftFilters } from "../draft";
import { bankCategories, buildTreeIndex, defaultLanguage } from "../tree";
import type { CtTreeIndex } from "../tree";
import { paceFor } from "../setup";
import { localDay } from "../format";
import { ctAskNote, ctAskStatus } from "../api";
import { tidy } from "./tidy";
import type { AskTidied } from "./tidy";
import { isPersonal } from "./words";
import { mergeReadings, readMessage, readReply } from "./read";
import { buildOutline, buildRequest } from "./outline";
import { applyChange, countOf, minutesOf } from "./spec";
import { askExamples, askNothing, capExtras, examFor, filterKey, noteKeys, startTalk, talk } from "./talk";
import type { AskAiOutcome, AskTalkContext, AskTalkInput, AskTalkState, AskTalkView, AskTappedSetting } from "./talk";
import { filtersOf, hasFilters, heldBy, pickNodes, writeHandoff } from "./handoff";
import { soFarLine, summaryEverything, summaryExcept } from "./copy";
import type { AskStorage } from "./handoff";
import { askCall, askMayCall, askStopToday, isAskStatus } from "./service";
import type { AskHeld, AskMayCall } from "./service";
import { ASK_REPLY_STATUS, ASK_STILL_READING_MS, ASK_STOPS } from "./types";
import type {
    AskExamRef,
    AskLink,
    AskOffer,
    AskOutlineSent,
    AskPhoneKey,
    AskReading,
    AskReply,
    AskReplyCode,
    AskRequest,
    AskSpec,
    AskStatus,
    AskStop,
} from "./types";

// ── What comes from outside ──────────────────────────────────────────────────

/** What io.tree may answer: a tree, a refusal, null ("cannot say"). Anything else counts as a failure. */
export type AskTurnTree = CtTree | CtRefused | null | undefined;

export type AskTurnIo = {
    /** ct_ask_status(): api.ts ctAskStatus. Null, a refusal, a wrong shape or a throw = the status failed. */
    status: () => Promise<AskStatus | CtRefused | null>;
    /** ct_ask_note(keys): api.ts ctAskNote. Its answer is not read; a failure is silent. */
    note: (keys: AskPhoneKey[]) => Promise<unknown>;
    /** One message to AI reading: service.ts askCall(request, { signal }). */
    call: (request: AskRequest, signal: AbortSignal) => Promise<AskReply>;
    /** What the replies said for today: service.ts askStopToday(now). The session respects it, never rebuilds it. */
    learnt: (now: number) => AskHeld | null;
    /** The tree of one exam under these filters (custom_test_tree, through the query client). */
    tree: (scope: CtScope) => Promise<AskTurnTree>;
    /** The signed-in account's id, null when signed out. */
    account: () => string | null;
    now: () => number;
    setTimer: (fn: () => void, ms: number) => unknown;
    clearTimer: (handle: unknown) => void;
    /** Where the hand-off spec is written (sessionStorage); null = none (the hand-off still goes). */
    storage: AskStorage | null;
};

export type AskSessionConfig = {
    /** The library as the hub holds it: the exams, in the bank's order, their languages and paces. */
    bank: CtBank | null | undefined;
    limits: Pick<CtLimits, "max_questions" | "max_minutes">;
    /** The hub's exam (category key) when one is settled, else null. */
    category: string | null;
    /** The admin's per-student number (askSettings(gate).per_student), for the daily-limit line. */
    perStudent?: number | null;
    /**
     * (final review, F-1) Whether the hub shows saved tests under "My custom tests", at the start: true = some,
     * false = its list is loaded and empty, null = it cannot say. Later values come through setMyTests.
     */
    myTests?: boolean | null;
    io: AskTurnIo;
    /** The window's exam tap (and an undo across an exam): the hub's own onCategory. */
    onExam: (category: string) => void;
    /** The spec is written: navigate to "Your test" (replace). */
    onHandoff: () => void;
    /** The "Log in" link: the hub's ct-ask-open note and loginTo. */
    onLogin: () => void;
};

// ── What the window draws ────────────────────────────────────────────────────

export type AskExamples = NonNullable<ReturnType<typeof askExamples>>;

export type AskThreadItem =
    /**
     * The opening for an exam (lines 1–4 of plan 9.2 and the three examples; examples null until its tree is here).
     * `intro`: lines 2–4 (does not write questions, not a chat bot, check before you start) are drawn with it;
     * false once the thread has said them (contract 13.54: never a second time).
     */
    | { id: number; kind: "opening"; exam: AskExamRef; examples: AskExamples | null; intro: boolean }
    /** Lines 2–4 of the opening on their own, first in a thread that starts with "Which exam?" (contract 13.54). */
    | { id: number; kind: "intro" }
    /** What the student typed (never a message with personal details). */
    | { id: number; kind: "student"; text: string }
    /** What the student tapped. */
    | { id: number; kind: "tap"; offers: AskOffer[] }
    /** "Undo that". */
    | { id: number; kind: "undo" }
    /** The window's reply: its lines, the open question with its answers, extras, links, the summary. */
    | { id: number; kind: "reply"; view: AskTalkView }
    /** The topics of this exam could not be loaded: what was asked was not done, and can be asked again. */
    | { id: number; kind: "trouble"; exam: AskExamRef | null };

/** A thread item before it has its id. */
type AskThreadNew = AskThreadItem extends infer T ? (T extends AskThreadItem ? Omit<T, "id"> : never) : never;

/**
 * Whether a message typed now may go to AI reading ("ai") or is read on the phone alone ("phone"). It was the
 * wording of the line under the box (plan 9.2); that line is one link to the privacy page now (contract,
 * decision 110) and the state stays: a message typed under "phone" is never sent.
 */
export type AskUnder = "ai" | "phone";

export type AskSessionSnapshot = {
    open: boolean;
    thread: AskThreadItem[];
    /** The latest step's view (its question, extras, Skip, the summary, Undo, canSend). Null before the first open. */
    view: AskTalkView | null;
    /** The exam the conversation is about. */
    exam: AskExamRef | null;
    /** A message or a tap is being worked on: "Reading what you typed…". */
    busy: boolean;
    /** Busy for ASK_STILL_READING_MS already: "Still reading. This can take a few seconds." */
    slow: boolean;
    under: AskUnder;
    /** AI readings left today, as last heard (status, then each reply); null = not known. */
    left: number | null;
    /** The box may send now. */
    canSend: boolean;
    /** A message the window closed on before it was read: put it back in the box. */
    unsent: string | null;
    /**
     * The test so far in one line (plan 9.2: "after each message the reply carries the test so far"):
     * the exam, then the topics, the number and the time that are known, in the summary's order.
     * Null while nothing but the exam is known. The time shows only once it is said (typed, tapped or a
     * default taken), never the suggested time of a "How long?" still open.
     */
    soFar: string | null;
};

export type AskSession = {
    subscribe: (listener: () => void) => () => void;
    getSnapshot: () => AskSessionSnapshot;
    open: () => Promise<void>;
    close: () => void;
    send: (text: string) => Promise<void>;
    tap: (offers: AskOffer[]) => Promise<void>;
    undo: () => Promise<void>;
    skip: () => Promise<void>;
    see: () => Promise<void>;
    /** The hub's exam changed (or null). Starts the thread again only while the student has sent nothing. */
    setHubExam: (category: string | null) => void;
    /** (final review, F-1) What the hub's "My custom tests" shows now (AskSessionConfig.myTests): for the next step only; nothing is redrawn. */
    setMyTests: (value: boolean | null | undefined) => void;
    /** The "Log in" link: the note (as on close), then onLogin. */
    login: () => void;
    /** The bank or the limits the hub holds changed. */
    setLibrary: (bank: CtBank | null | undefined, limits: Pick<CtLimits, "max_questions" | "max_minutes">) => void;
};

// ── Small pure helpers ───────────────────────────────────────────────────────

/** The library's exams in the bank's order, each in its default language. */
export function askExamsOf(bank: CtBank | null | undefined): AskExamRef[] {
    const out: AskExamRef[] = [];
    for (const c of bankCategories(bank)) {
        const language = defaultLanguage(bank, [c.key]);
        if (language && !out.some((e) => e.category === c.key)) out.push({ category: c.key, name: c.name, language });
    }
    return out;
}

/** The scope of one exam's tree under these filters (no nodes: ticking costs no request). */
export function askScopeOf(exam: AskExamRef, filters: CtDraftFilters | null = null): CtScope {
    const orNull = <T>(list: T[] | null | undefined): T[] | null => (list && list.length ? [...list] : null);
    return {
        categories: [exam.category],
        language: exam.language,
        nodes: null,
        paper_types: orNull(filters?.paper_types),
        years: orNull(filters?.years),
        papers: null,
        answer_types: orNull(filters?.answer_types),
        history: filters?.history ?? "any",
    };
}

const isTree = (t: unknown): t is CtTree =>
    !!t && typeof t === "object" && (t as CtTree).ok === true && Array.isArray((t as CtTree).nodes);

/** Why a message stays on the phone, as the "ai" outcome talk words and counts (contract 7.3). */
export function heldOutcome(why: Exclude<AskMayCall, { ok: true }>["why"], perStudent: number | null): AskAiOutcome {
    switch (why) {
        case "signed_out":
            // Never counted as held back: a signed-out student could not have used it.
            return { kind: "phone" };
        case "no_status":
            return { kind: "held_back", reason: "status_failed" };
        case "daily_limit":
            return perStudent != null ? { kind: "held_back", reason: "daily_limit", sent: perStudent } : { kind: "held_back", reason: "daily_limit" };
        case "site_limit":
            return { kind: "held_back", reason: "site_limit" };
        // "off", and "test_limit" (AskAiOutcome has no value for it): the nearest is "off" — a limit kept
        // the message on the phone (counted), and no line of its own (the builder says the test limit).
        default:
            return { kind: "held_back", reason: "off" };
    }
}

/** (fix 8, P-7) The endings AI reading gives with nothing else (readReply returns them bare), the most careful first. */
const REMEMBERED_ENDINGS: readonly string[] = ["distress", "stress", "off_topic"];

/**
 * (fix 8, P-9) The refusals the edge function makes before anything goes to Google (its doors 1 to 6, ct_ask_begin's
 * refusal): a re-read's call that came back with one of them was never sent, so its one call is still owed.
 */
const REFUSED_BEFORE_GOOGLE: readonly string[] = ["daily_limit", "site_limit", "off", "test_limit", "signed_out"];

/**
 * (fix 8, P-7) A kept message read again with no call of its own, whose one call (an earlier re-read) came back as
 * one of those endings (`said`): it ends the same way, as the phone's own reading (counted as the phone's). Distress
 * always, whatever the phone reads this time; stress and off topic as mergeReadings has it: a phone ending stands.
 */
function endingFromMemory(phone: AskReading, said: AskReading): AskReading {
    if (said.ending === "distress") return { ...said, by: "phone" };
    if (phone.ending) return phone;
    return { ...mergeReadings(phone, said), by: "phone" };
}

const isStop = (v: unknown): v is AskStop | null => v === null || (typeof v === "string" && (ASK_STOPS as readonly string[]).includes(v));
const isLeft = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** A reply of the shape askCall promises; anything else is ai_failed. */
function checkReply(r: unknown): AskReply {
    if (r && typeof r === "object") {
        const x = r as Record<string, unknown>;
        if (x.ok === true && x.parse && typeof x.parse === "object" && isLeft(x.left) && isStop(x.stop)) return r as AskReply;
        if (x.ok === false && typeof x.code === "string" && Object.prototype.hasOwnProperty.call(ASK_REPLY_STATUS, x.code)) {
            const out: AskReply = { ok: false, code: x.code as AskReplyCode };
            if (isLeft(x.left)) out.left = x.left;
            if (isStop(x.stop)) out.stop = x.stop;
            return out;
        }
    }
    return { ok: false, code: "ai_failed" };
}

/** Something to show for this view (an exam tap with a kept message, or a dropped late answer, has nothing). */
function hasContent(v: AskTalkView): boolean {
    return !!(v.lines.length || v.question || v.extras.length || v.links.length || v.summary);
}

type TreeEntry = { index: CtTreeIndex; facets: AskTalkContext["facets"]; outline?: AskOutlineSent | null };

/**
 * (loose ends, L-2) Two or more kept messages read again after one exam tap or name: what their readings say,
 * held back until the run ends and then shown as ONE reply. `lines`, `links` and the cannot-do answers
 * (Practice mode, not seen before) of every reading, in the order said; `finished`: the view of the
 * last reading that finished (a reading that waits on the filtered counts finishes with the step after the fetch);
 * `latest`: the newest view of all, for Undo and the box. `reading`: which kept message is being read (0, 1, …).
 */
type HeldRun = {
    mine: number;
    reading: number;
    lines: HeldLine[];
    links: AskLink[];
    extras: AskOffer[];
    finished: AskTalkView | null;
    latest: AskTalkView | null;
    /** (loose ends 2, M-8) The view talk made for a reading that ended in distress: the run's one reply is it, alone. */
    distress: AskTalkView | null;
    /** (loose ends 2, M-8) That reply is in the thread: nothing more of this run is shown. */
    distressSaid: boolean;
};

/**
 * (loose ends 2, M-7) One held line: the reading that said it and, for a note about the size of the test (talk's
 * sizeNotes), what it is about and the spec right after the step that said it. (fix 8, P-3) "count": the
 * over-the-limit line of the questions, about the count alone.
 */
type HeldLine = { line: string; reading: number; about: "questions" | "count" | "time" | null; spec: AskSpec | null };

/** A run with nothing held yet. */
const HELD_EMPTY = () => ({ lines: [] as HeldLine[], links: [] as AskLink[], extras: [] as AskOffer[], finished: null, latest: null, distress: null });

/** (loose ends 2, M-7) The parts of the spec a note about the number of questions speaks of. */
const questionsPart = (s: AskSpec) => JSON.stringify([s.topics, s.split, s.per_pick, s.questions]);

/**
 * (fix 8, P-3) What the over-the-limit line of the questions speaks of: the count. "All" is a count the topics
 * give (one held to the limit by Maths may be 5 for Percentage), so for "all" it is the whole questions part.
 */
const countPart = (s: AskSpec) => (s.questions?.kind === "all" ? questionsPart(s) : JSON.stringify(s.questions));

/**
 * The answers that stand with their line in the one reply, whichever reading said them: the cannot-do answers, and
 * (loose ends 2, M-8) the stress line's "Make a short test on one subject" — an answer stays with its line.
 */
const LINE_ANSWERS: AskOffer["kind"][] = ["practice_mode", "not_seen", "short_test"];

// ── The session ──────────────────────────────────────────────────────────────

export function createAskSession(config: AskSessionConfig): AskSession {
    const io = config.io;
    let bank = config.bank;
    let limits = config.limits;
    let exams = askExamsOf(bank);
    const perStudent = config.perStudent ?? null;
    let myTests: boolean | null | undefined = config.myTests;

    // The conversation.
    let talkState: AskTalkState | null = null;
    let view: AskTalkView | null = null;
    let thread: AskThreadItem[] = [];
    let nextId = 1;
    /** Moves on every new thread: a late answer for an older thread is dropped. */
    let threadId = 0;
    /** The student sent a message in this thread. */
    let sentAny = false;
    /** The phone's counts already handed to ct_ask_note (never sent twice). */
    let noted: Partial<Record<AskPhoneKey, number>> = {};
    /**
     * (fix 8, P-1) The kept messages a re-read has sent to AI reading in this thread (tidied text, as L-4 compares):
     * each is sent at most once (decisions 47, 82). Kept here, not in talk's state, so "Undo that" never takes it
     * back; a new thread empties it, and a turn taken back on close puts back the copy it began with (decision 46).
     */
    let sentRereads = new Set<string>();
    /**
     * (fix 8, P-7) What that one call said a text is, when it came back as distress, stress or off topic (the bare
     * reading readReply gave; nothing else is kept): a later re-read of the text that makes no call ends the same way.
     * The more careful is kept (distress, then stress, then off topic). Put back and emptied with `sentRereads`.
     */
    let rereadEndings = new Map<string, AskReading>();
    let unsent: string | null = null;

    // The window and the turn in progress.
    let isOpen = false;
    let started = false;
    let hubCategory = config.category;
    /** Moves on close and on a new thread: whatever a turn awaits after that changes nothing. */
    let epoch = 0;
    let busy = false;
    let slow = false;
    let slowTimer: unknown = null;
    let controller: AbortController | null = null;
    /**
     * The turn in progress, and the conversation as it stood before it. A turn is
     * all or nothing: closing on it puts that back (a message's change, its replies,
     * its counts — so the text refilled in the box is never applied twice, and a
     * kept message stays kept, with whether AI reading read it: talk's state holds
     * that) and the typed text goes back to the box. (fix 8, P-1) `sent`: the kept messages a re-read had sent
     * when the turn began — the calls of a turn taken back do not count as sent.
     */
    let pending: {
        start: number;
        text: string | null;
        state: AskTalkState | null;
        view: AskTalkView | null;
        sent: Set<string>;
        /** (fix 8, P-7) The endings remembered with `sent`, as they stood when the turn began. */
        endings: Map<string, AskReading>;
    } | null = null;
    /** (loose ends, L-2) The kept messages being read again now, two or more: their one reply, held back. */
    let heldRun: HeldRun | null = null;

    // The account and what the database said.
    let account: string | null = null;
    /** The account the thread belongs to (the last one signed in). */
    let owner: string | null = null;
    let signedOut = false;
    let known: AskStatus | null = null;
    let statusAnswered = false;
    let statusDay: string | null = null;
    let statusRun: Promise<void> | null = null;
    let statusTicket = 0;

    // Trees of the session's exams (the query client caches them too).
    const trees = new Map<string, Promise<TreeEntry | null>>();
    const ready = new Map<string, TreeEntry>();

    const listeners = new Set<() => void>();
    /** Built once every helper below exists (the end of this function), then on every change. */
    let snap: AskSessionSnapshot | null = null;

    const now = (): number => {
        try {
            const t = io.now();
            return Number.isFinite(t) ? t : 0;
        } catch {
            return 0;
        }
    };
    const today = () => localDay(now());
    const safe = (fn: () => void) => {
        try {
            fn();
        } catch {
            /* a callback's own failure is not the conversation's */
        }
    };
    const learnt = (): AskHeld | null => {
        try {
            return io.learnt(now()) ?? null;
        } catch {
            return null;
        }
    };
    const readAccount = (): string | null => {
        try {
            const a = io.account();
            return typeof a === "string" && a ? a : null;
        } catch {
            return null;
        }
    };
    const signedIn = () => !!account && !signedOut;

    // ── The snapshot ──

    function under(): AskUnder {
        if (!signedIn()) return "phone";
        // A stop learnt today holds whatever the status says (askMayCall reads it first), pending or not.
        if (learnt()) return "phone";
        // "May read" while any status call is out, a later open's too (contract 13.51): a message sent then
        // waits for that answer and may go to Gemini, so the line must never say "Nothing is sent to Google"
        // on the strength of an older answer.
        if (!statusAnswered) return "ai";
        const may = askMayCall({ signedIn: true, status: known, learnt: learnt() });
        if (!may.ok) return "phone";
        const exam = talkState?.spec.exam;
        const entry = exam ? ready.get(exam.category) : null;
        if (entry && outlineOf(entry, exam!.category) === null) return "phone"; // too large to send (contract 3)
        return "ai";
    }

    function leftNow(): number | null {
        const held = learnt();
        if (held === "daily_limit" || held === "site_limit") return 0;
        if (!known) return null;
        return known.on_for_me ? known.left : 0;
    }

    function soFarOf(): string | null {
        const s = talkState?.spec;
        if (!s?.exam) return null;
        try {
            let topics: string | null = null;
            if (s.topics) {
                if (!s.topics.all) topics = s.topics.rows.map((r) => r.name).join(", ") || null;
                else topics = s.topics.except.length ? summaryExcept(s.topics.except.map((r) => r.name)) : summaryEverything;
            }
            const entry = ready.get(s.exam.category) ?? null;
            let held: number | null = null;
            if (entry && s.topics) {
                const f = talkState?.filtered;
                const counts = hasFilters(s) && f && f.key === filterKey(s) ? f.index : entry.index;
                held = heldBy(pickNodes(s.topics, entry.index), counts);
            }
            const n = countOf(s, held, limits.max_questions);
            const questions = n != null && n >= 1 ? n : null;
            let minutes: number | null | undefined;
            if (!s.time) minutes = undefined;
            else if (questions != null) minutes = minutesOf(s, questions, paceFor(bank, [s.exam.category]).seconds, limits.max_minutes);
            else if (s.time.kind === "none") minutes = null;
            else if (s.time.kind === "total_minutes") minutes = Math.min(limits.max_minutes, Math.max(1, s.time.value));
            if (!topics && questions == null && minutes === undefined) return null;
            return soFarLine({ exam: s.exam.name, topics, questions, minutes });
        } catch {
            return null;
        }
    }

    function build(): AskSessionSnapshot {
        return {
            open: isOpen,
            thread,
            view,
            exam: talkState?.spec.exam ?? null,
            busy,
            slow,
            under: under(),
            left: leftNow(),
            canSend: isOpen && started && !busy && (view ? view.canSend : true),
            unsent,
            soFar: soFarOf(),
        };
    }

    function emit() {
        snap = build();
        for (const l of [...listeners]) safe(l);
    }

    // ── Trees ──

    function examRef(category: string | null): AskExamRef | null {
        if (!category) return null;
        return exams.find((e) => e.category === category) ?? null;
    }

    function treeOf(exam: AskExamRef): Promise<TreeEntry | null> {
        const have = trees.get(exam.category);
        if (have) return have;
        const run = (async (): Promise<TreeEntry | null> => {
            let t: AskTurnTree;
            try {
                t = await io.tree(askScopeOf(exam));
            } catch {
                t = null;
            }
            if (!isTree(t)) return null;
            let index: CtTreeIndex;
            try {
                index = buildTreeIndex(t);
            } catch {
                // A tree of the right outline but unreadable inside: a failure like any other (never a
                // rejected promise: the opening's fetch has no handler for one).
                return null;
            }
            const entry: TreeEntry = { index, facets: t.facets ?? null };
            ready.set(exam.category, entry);
            return entry;
        })();
        trees.set(exam.category, run);
        // A failure is not kept: the next step asks again.
        void run.then((e) => {
            if (!e && trees.get(exam.category) === run) trees.delete(exam.category);
        });
        return run;
    }

    function outlineOf(entry: TreeEntry, category: string): AskOutlineSent | null {
        if (entry.outline === undefined) {
            try {
                entry.outline = buildOutline(entry.index, category);
            } catch {
                entry.outline = null;
            }
        }
        return entry.outline;
    }

    function ctxFor(exam: AskExamRef | null, entry: TreeEntry | null): AskTalkContext {
        return {
            exams,
            index: entry?.index ?? null,
            facets: entry?.facets ?? null,
            limits: { max_questions: limits.max_questions, max_minutes: limits.max_minutes },
            pace: exam ? paceFor(bank, [exam.category]).seconds : null,
            myTests,
        };
    }

    function examplesFor(exam: AskExamRef, entry: TreeEntry | null): AskExamples | null {
        if (!entry) return null;
        try {
            return askExamples(entry.index, paceFor(bank, [exam.category]).seconds, limits) ?? null;
        } catch {
            return null;
        }
    }

    // ── The thread ──

    function push(item: AskThreadNew): number {
        const id = nextId++;
        thread = [...thread, { ...item, id } as AskThreadItem];
        return id;
    }

    function trouble(exam: AskExamRef | null) {
        // (loose ends, L-2) A run of kept messages cut short: what they said so far is shown first, never lost.
        if (heldRun && heldRun.mine === epoch) showHeld(heldRun);
        push({ kind: "trouble", exam });
    }

    /**
     * (loose ends, L-2) One reading of a run of kept messages: its lines, links and cannot-do answers kept back.
     * (loose ends 2, M-7) Each line with its reading and, for a size note, the spec right after this step.
     */
    function hold(run: HeldRun, v: AskTalkView, state: AskTalkState) {
        // (loose ends 2, M-8) A reading that ended in distress: its own reply stands alone (plan 11.12, nothing about
        // tests); the other readings are still read and what they set stays set, but nothing of theirs is shown.
        if (v.ending === "distress") {
            if (!run.distress && !run.distressSaid) run.distress = v;
            run.latest = v;
            return;
        }
        const notes = state.sizeNotes ?? { questions: [], time: [], count: [] };
        for (const line of v.lines) {
            const about = notes.time.includes(line) ? "time" : notes.count.includes(line) ? "count" : notes.questions.includes(line) ? "questions" : null;
            run.lines.push({ line, reading: run.reading, about, spec: about ? state.spec : null });
        }
        for (const link of v.links) if (!run.links.includes(link)) run.links.push(link);
        for (const o of v.extras) if (LINE_ANSWERS.includes(o.kind) && !run.extras.some((e) => e.kind === o.kind)) run.extras.push(o);
        run.latest = v;
        if (!v.need) run.finished = v;
    }

    /**
     * (loose ends, L-2) The held run as ONE reply: every line held, in the order said; the question, the answers,
     * Skip and the summary of the last reading that finished; Undo and the box as the newest step left them.
     * Pushed once (the window draws every emit, and the thread is a live region: nothing may come and go).
     */
    function showHeld(run: HeldRun) {
        const base = run.finished ?? run.latest;
        const latest = run.latest;
        if (run.distress) {
            // (loose ends 2, M-8) Exactly what a distress message gets outside a run: that view, alone, and live.
            // (The box follows the newest step: a test limit met by a later reading still closes it.)
            const d = latest && !latest.canSend ? { ...run.distress, canSend: false } : run.distress;
            view = d;
            push({ kind: "reply", view: d });
            run.distress = null;
            run.distressSaid = true;
            // (loose ends 3, N-1) Nothing open behind it: a question the other kept messages opened was never
            // shown. What they set stays set; a part still waiting asks its question again, in view.
            if (talkState) talkState = askNothing(talkState);
        } else if (run.distressSaid) {
            // Said already (a run cut short, then read on): nothing about tests follows it in this run.
            if (view && latest) view = { ...view, canSend: view.canSend && latest.canSend };
            // (loose ends 3, N-1) Nor is a question the rest of the run opened (a step since: `latest`) left open behind it.
            if (talkState && latest) talkState = askNothing(talkState);
        } else if (base && latest) {
            const extras = [...run.extras];
            for (const o of base.extras) if (!extras.some((e) => JSON.stringify(e) === JSON.stringify(o))) extras.push(o);
            const v: AskTalkView = {
                ...base,
                lines: heldLines(run, talkState?.spec ?? null),
                links: [...run.links],
                extras: capExtras(base.question, extras),
                need: null,
                undo: latest.undo,
                canSend: latest.canSend,
            };
            // (fix 8 S-1) The day's test limit met in this run: the reply offers no answer an earlier reading gave
            // (talk takes no tap after the limit, so it would be a button that does nothing).
            if (talkState?.testLimit) v.extras = [];
            view = hasContent(v) || !view ? v : { ...view, undo: v.undo, canSend: v.canSend };
            if (hasContent(v)) push({ kind: "reply", view: v });
        }
        run.lines = [];
        run.links = [];
        run.extras = [];
        run.finished = null;
        run.latest = null;
    }

    /**
     * (loose ends, L-2) The held lines in the order said, each once. (loose ends 2, M-7) A note about the size of
     * the test said by an EARLIER reading is shown only if it is still true now (`end`: the spec as the reply is
     * shown): one about the questions while the topics, split, per-topic number and count are what they were
     * right after it was said; one about the time while the time is. (fix 8, P-3) The over-the-limit line of the
     * questions while the count is (whatever happened to the topics, the split or the per-topic number; a count that
     * changed changes the questions part too, so the line falls through to it and is not shown). The last reading's
     * own lines always stand, and every line that is not such a note (a cannot-do, a not-found, "Could not
     * understand", a filter, a failure).
     */
    function heldLines(run: HeldRun, end: AskSpec | null): string[] {
        const out: string[] = [];
        for (const h of run.lines) {
            if (out.includes(h.line)) continue;
            const stands =
                h.about == null ||
                h.reading === run.reading ||
                (h.about === "count" && !!end && !!h.spec && countPart(h.spec) === countPart(end)) ||
                !end ||
                !h.spec ||
                (h.about === "time" ? JSON.stringify(h.spec.time) === JSON.stringify(end.time) : questionsPart(h.spec) === questionsPart(end));
            if (stands) out.push(h.line);
        }
        return out;
    }

    /** A new thread for this exam (or "Which exam?"). */
    function restart(preset: AskExamRef | null) {
        threadId++;
        epoch++;
        abortTurn();
        heldRun = null;
        thread = [];
        sentAny = false;
        noted = {};
        sentRereads = new Set();
        rereadEndings = new Map();
        unsent = null;
        started = true;
        const entry = preset ? ready.get(preset.category) ?? null : null;
        let out: { state: AskTalkState; view: AskTalkView } | null = null;
        try {
            out = startTalk(ctxFor(preset, entry), preset);
        } catch {
            try {
                out = startTalk(ctxFor(null, null), null);
            } catch {
                out = null;
            }
        }
        if (!out) {
            // A bug, never silent (contract 13.55): the trouble line, and the next message or tap starts again.
            // The window still says what it is first (contract 13.54: never a window without the sentences).
            talkState = null;
            view = null;
            push({ kind: "intro" });
            trouble(preset);
            return;
        }
        talkState = out.state;
        view = out.view;
        if (out.view.opening) {
            const exam = out.view.opening;
            const id = push({ kind: "opening", exam, examples: examplesFor(exam, entry), intro: true });
            if (!entry) {
                const mine = threadId;
                void treeOf(exam).then((e) => {
                    if (mine !== threadId) return;
                    if (e) thread = thread.map((x) => (x.id === id && x.kind === "opening" ? { ...x, examples: examplesFor(exam, e) } : x));
                    // A turn waiting on this same fetch says it itself: one failure, one line.
                    else if (!busy) trouble(exam);
                    emit();
                });
            }
        } else if (hasContent(out.view)) {
            // No exam settled: the window still says what it is before "Which exam?" (contract 13.54).
            push({ kind: "intro" });
            push({ kind: "reply", view: out.view });
        }
    }

    /** The thread could not start (a bug: restart said so): a message starts it again before it is read. */
    function startAgain() {
        if (talkState || !started) return;
        restart(examRef(hubCategory));
        emit();
    }

    /** Lines 2–4 of the opening are already in the thread (an intro, or an opening that drew them). */
    const introSaid = () => thread.some((x) => x.kind === "intro" || (x.kind === "opening" && x.intro));

    /**
     * This step settled an exam where none was (after "Which exam?", also once an undo took the exam back):
     * the opening is due unless talk drew one. An exam changed from one to another adds none (talk's rule).
     */
    const awaitingOpening = (examBefore: AskExamRef | null) => !examBefore && !!talkState?.spec.exam;

    // ── The status (contract 6.3) ──

    function askStatus(): Promise<void> {
        const ticket = ++statusTicket;
        const day = today();
        if (!account) {
            known = null;
            statusAnswered = true;
            statusDay = day;
            statusRun = null;
            return Promise.resolve();
        }
        statusAnswered = false;
        /** A "signed out" reply learnt before this ask: a status answered after it shows the sign-in works again. */
        const outBefore = signedOut;
        const run = (async () => {
            let r: unknown;
            try {
                r = await io.status();
            } catch {
                r = null;
            }
            if (ticket !== statusTicket) return;
            known = isAskStatus(r) ? { ...r } : null;
            if (known && outBefore) signedOut = false;
            statusAnswered = true;
            statusDay = day;
            emit();
        })();
        statusRun = run;
        return run;
    }

    /** The status for this message: the one asked on open, or asked again when the day has changed. */
    async function freshStatus(): Promise<void> {
        if (!account) return;
        if (statusAnswered && statusDay === today()) return;
        if (!statusAnswered && statusRun) return statusRun;
        return askStatus();
    }

    /** `left` and `stop` of a reply: what the session knows from now on. */
    function heard(left: number | undefined, stop: AskStop | null | undefined) {
        if (!known) return;
        known = { ...known, left: left ?? known.left, stop: stop === undefined ? known.stop : stop };
    }

    // ── The note (contract 6.4: once on close, once at hand-off) ──

    function sendNote() {
        const tally = talkState?.tally ?? {};
        const diff: Partial<Record<AskPhoneKey, number>> = {};
        for (const [k, v] of Object.entries(tally) as [AskPhoneKey, number][]) {
            const left = (v ?? 0) - (noted[k] ?? 0);
            if (left > 0) diff[k] = left;
        }
        const keys = noteKeys({ tally: diff });
        if (!keys.length) return;
        // Signed out: ct_ask_note would refuse. The counts stay in this session and go with its next close if the
        // sign-in works again by then; a sign-out the page sees ends the session, and they are lost with it
        // (contract, decisions 52 and 90).
        if (!signedIn()) return;
        // Marked as sent before the call: a failure is never retried, and nothing is sent twice.
        for (const k of keys) noted = { ...noted, [k]: (noted[k] ?? 0) + 1 };
        try {
            const p = io.note(keys);
            if (p && typeof (p as Promise<unknown>).catch === "function") (p as Promise<unknown>).catch(() => undefined);
        } catch {
            /* silent */
        }
    }

    // ── The turn ──

    function abortTurn() {
        if (controller) {
            try {
                controller.abort();
            } catch {
                /* already */
            }
        }
        controller = null;
        if (slowTimer != null) {
            const h = slowTimer;
            slowTimer = null;
            try {
                io.clearTimer(h);
            } catch {
                /* gone */
            }
        }
        busy = false;
        slow = false;
    }

    /** The account now: another account starts the thread again; signing out only stops the calls. */
    function checkAccount(askAgain: boolean) {
        const a = readAccount();
        if (a !== account) {
            account = a;
            signedOut = false;
            known = null;
            statusAnswered = false;
            statusDay = null;
            if (a && owner !== null && a !== owner) {
                owner = a;
                restart(examRef(hubCategory));
            }
            if (a) owner = a;
            if (askAgain && isOpen) void askStatus();
        } else if (askAgain && isOpen && statusAnswered && statusDay !== today()) {
            // A new day since the last answer: asked again (contract 7.3; the same day as service.ts).
            void askStatus();
        }
    }

    /** Run one turn: busy, the slow line after ASK_STILL_READING_MS, never two at once. */
    async function turn(item: AskThreadNew | null, text: string | null, work: (mine: number) => Promise<void>): Promise<void> {
        if (!isOpen || !started || busy) return;
        busy = true;
        slow = false;
        const mine = epoch;
        pending = { endings: new Map(rereadEndings), start: nextId, text, state: talkState, view, sent: new Set(sentRereads) };
        if (item) push(item);
        try {
            slowTimer = io.setTimer(() => {
                if (mine !== epoch || !busy) return;
                slow = true;
                emit();
            }, ASK_STILL_READING_MS);
        } catch {
            slowTimer = null;
        }
        emit();
        try {
            await work(mine);
        } catch {
            // Every failure of plan 18 is state already; a throw that gets here is a bug. Nothing escapes,
            // and it is never silent: while this turn is the current one, the trouble line (contract 13.55).
            if (mine === epoch) trouble(talkState?.spec.exam ?? null);
        } finally {
            if (mine === epoch) {
                pending = null;
                controller = null;
                if (slowTimer != null) {
                    const h = slowTimer;
                    slowTimer = null;
                    try {
                        io.clearTimer(h);
                    } catch {
                        /* gone */
                    }
                }
                busy = false;
                slow = false;
                emit();
            }
        }
    }

    const stale = (mine: number) => mine !== epoch;

    /** One talk step with the context of the exam it leaves (fetched first), then what the view asks for. */
    async function step(input: AskTalkInput, mine: number, depth: number): Promise<void> {
        if (!talkState) return;
        const target = examFor(talkState, input, exams);
        let entry: TreeEntry | null = null;
        if (target) {
            entry = await treeOf(target);
            if (stale(mine)) return;
            if (!entry) {
                trouble(target);
                return;
            }
        }
        const examBefore = talkState.spec.exam;
        // A throw here is a bug, not a failure of plan 18: turn() catches it and says so (contract 13.55).
        const out = talk(talkState, input, ctxFor(target, entry));
        talkState = out.state;
        const v = out.view;
        // (loose ends, L-2) A reading of a run of kept messages: held back, shown as one reply when the run ends.
        const run = heldRun && heldRun.mine === mine ? heldRun : null;
        if (run && !v.opening && !v.handoff) {
            hold(run, v, out.state);
            emit();
            await follow(v, mine, depth);
            return;
        }
        if (run) showHeld(run);
        // A step with nothing to show (a late answer dropped, an exam tap whose kept message is read next)
        // keeps the view on screen, with what it says about Undo and the box.
        view = hasContent(v) || v.opening || v.handoff || !view ? v : { ...view, undo: v.undo, canSend: v.canSend };
        if (v.opening) push({ kind: "opening", exam: v.opening, examples: examplesFor(v.opening, ready.get(v.opening.category) ?? null), intro: !introSaid() });
        else {
            // A thread that began with "Which exam?": once an exam is tapped or named, line 1, the format and
            // the examples appear for it, without lines 2–4 a second time (contract 13.54).
            const settled = talkState.spec.exam;
            if (settled && awaitingOpening(examBefore)) {
                push({ kind: "opening", exam: settled, examples: examplesFor(settled, ready.get(settled.category) ?? null), intro: false });
            }
            if (hasContent(v)) push({ kind: "reply", view: v });
        }
        emit();
        await follow(v, mine, depth);
    }

    async function follow(v: AskTalkView, mine: number, depth: number): Promise<void> {
        if (v.examTap) {
            const category = v.examTap.category;
            safe(() => config.onExam(category));
        }
        if (v.handoff) {
            try {
                writeHandoff(io.storage, v.handoff);
            } catch {
                /* the builder shows its own notice */
            }
            sendNote();
            safe(() => config.onHandoff());
            return;
        }
        if (depth > 4) return;
        if (v.need) {
            await fetchFiltered(v.need, mine, depth);
            return;
        }
        // The kept messages, read again against the exam just tapped or named, one after the other in the order
        // typed (final review): each as its own message, on the phone alone if AI reading read it already or it
        // was typed under "Nothing is sent to Google". (fix 8, P-1) Or a re-read sent it already in this thread (also
        // before an Undo, whichever exam): judged once, here, as the memory stood when this run began — two copies
        // of one text in this run each still get their own call. The handed-back copies are marked, never the
        // kept entries themselves (the Undo and M-3 tell those apart by identity).
        const rereads = (v.rereads ?? []).map((k) => (!k.aiRead && sentRereads.has(tidy(k.text).text) ? { ...k, aiRead: true } : k));
        // (loose ends, L-2) Two or more: their readings give ONE reply, shown when the run ends (one is as it was).
        const run: HeldRun | null = rereads.length > 1 ? { mine, reading: -1, ...HELD_EMPTY(), distressSaid: false } : null;
        if (run) heldRun = run;
        try {
            for (const kept of rereads) {
                if (stale(mine) || !talkState) return;
                if (run) run.reading++;
                // (loose ends 2, M-3) With the settings an answer tapped after it was typed set (kept.leave).
                await message(kept.text, true, mine, depth + 1, kept.aiRead, kept.underPhone, kept.leave ?? []);
            }
        } finally {
            if (run && heldRun === run) {
                heldRun = null;
                // Closed or started again meanwhile: the turn is taken back whole, nothing is shown.
                if (!stale(mine)) {
                    showHeld(run);
                    emit();
                }
            }
        }
    }

    /** The counts under the spec's filters (view.need), passed back with the key unchanged. */
    async function fetchFiltered(need: NonNullable<AskTalkView["need"]>, mine: number, depth: number): Promise<void> {
        const exam = talkState?.spec.exam ?? null;
        if (!exam) return;
        let t: AskTurnTree;
        try {
            t = await io.tree(askScopeOf(exam, need.filters));
        } catch {
            t = null;
        }
        if (stale(mine)) return;
        if (!isTree(t)) {
            trouble(exam);
            return;
        }
        await step({ kind: "filtered", key: need.key, index: buildTreeIndex(t) }, mine, depth + 1);
    }

    const readSafe = (input: Parameters<typeof readMessage>[0]): AskReading | null => {
        try {
            return readMessage(input);
        } catch {
            return null;
        }
    };

    /** The phone's reading, read again against the exam it names (rule 2); null = a tree is missing (trouble said). */
    async function readOnPhone(
        tidied: AskTidied,
        reread: boolean,
        mine: number,
    ): Promise<{ reading: AskReading; spec: AskSpec; entry: TreeEntry | null } | null> {
        const state = talkState as AskTalkState;
        const settled = state.spec.exam;
        let entry: TreeEntry | null = null;
        if (settled) {
            entry = await treeOf(settled);
            if (stale(mine)) return null;
            if (!entry) {
                trouble(settled);
                return null;
            }
        }
        // A kept message read again answers no question asked after it was typed: "Which exam?" was the one open.
        const asked = reread ? null : state.open;
        let spec = state.spec;
        // The phone's own reading: a throw is a bug and goes to turn(), which says so (contract 13.55).
        const first = readMessage({ tidied, exams, spec, asked, index: entry?.index ?? null, reread });
        const named = first.ending ? null : first.change?.exam ?? null;
        if (named && named.category !== settled?.category) {
            const other = await treeOf(named);
            if (stale(mine)) return null;
            if (!other) {
                trouble(named);
                return null;
            }
            spec = applyChange(spec, { exam: named });
            const again = readMessage({ tidied, exams, spec, asked, index: other.index, reread });
            const reading = again.ending || again.change?.exam ? again : { ...again, change: { ...again.change, exam: named } };
            return { reading, spec, entry: other };
        }
        return { reading: first, spec, entry };
    }

    /** (fix 8, P-7) What a re-read's one call said the text is, kept when it is one of the endings remembered. */
    function rememberEnding(text: string, said: AskReading) {
        const rank = REMEMBERED_ENDINGS.indexOf(said.ending ?? "");
        if (rank < 0) return;
        const had = rereadEndings.get(text);
        // Two copies in one run, two replies: the more careful stays (a later reply never lowers it).
        if (had && REMEMBERED_ENDINGS.indexOf(had.ending ?? "") <= rank) return;
        rereadEndings.set(text, said);
    }

    /**
     * One message, start to end (contract 14). It is not applied when a tree is missing or the window closed.
     * `phoneOnly`: a kept message AI reading has already read (its `exam: "other"` kept it): read again
     * against the tapped exam on the phone alone, so one message never goes to Gemini twice (plan 11.7).
     * `underPhone` (final review): typed while the line under the box said "Nothing is sent to Google." — never
     * sent, whatever the status says by now; a limit that holds it is still said and counted as before.
     * `leave` (loose ends 2, M-3): a kept message read again — settings an answer tapped after it was typed set;
     * talk leaves its reading's word on them out (whoever read it: the phone, or the phone and Gemini merged).
     */
    async function message(
        raw: string,
        reread: boolean,
        mine: number,
        depth: number,
        phoneOnly = false,
        underPhone = false,
        leave: AskTappedSetting[] = [],
    ): Promise<void> {
        if (!talkState) return;
        // (final review) Sent while a message is kept ("Which exam?" open): talk keeps this one too, or reads it after
        // the kept ones once it names the exam — its one call, if any, is made then (plan 11.7: never twice).
        const holding = !reread && talkState.kept != null;
        const tidied = tidy(raw);
        const phone = await readOnPhone(tidied, reread, mine);
        if (!phone || stale(mine)) return;
        let reading = phone.reading;
        let ai: AskAiOutcome = { kind: "phone" };
        /** (fix 8, P-7) This message made its call here (whatever came back). */
        let called = false;
        const exam = phone.spec.exam;
        const asked = reread ? null : talkState.open;

        // Contract 7.3, the reading half: no ending, an exam, words left over, an outline, a body that fits.
        const sent = !reading.ending && exam && phone.entry && reading.leftover.length > 0 ? outlineOf(phone.entry, exam.category) : null;
        let request: AskRequest | null = null;
        if (sent && exam) {
            try {
                request = buildRequest({ today: today(), exam, exams, sent, spec: phone.spec, asked, message: tidied.text });
            } catch {
                request = null;
            }
        }
        if (request && sent && exam && !phoneOnly && !holding) {
            // The account half: askMayCall on the status (asked again on a new day) and what the replies taught.
            await freshStatus();
            if (stale(mine)) return;
            const may = askMayCall({ signedIn: signedIn(), status: known, learnt: learnt() });
            if (may.ok === false) ai = heldOutcome((may as Extract<AskMayCall, { ok: false }>).why, perStudent);
            else if (underPhone) {
                // (final review) The status says yes now, but the student typed this under "Nothing is sent to
                // Google": it stays on the phone. The line has changed with this status; the next message may go.
            } else {
                controller = new AbortController();
                let reply: AskReply;
                // (fix 8, P-1) A kept message read again makes its one call here: whatever comes back, it is sent.
                // (fix 8, P-9) Except a refusal made before Google (below): then this call's own entry is taken out.
                const added = reread && !sentRereads.has(tidied.text);
                if (reread) sentRereads.add(tidied.text);
                called = true;
                try {
                    reply = checkReply(await io.call(request, controller.signal));
                } catch {
                    reply = { ok: false, code: "ai_failed" };
                }
                // Closed while it was out: its late reply changes nothing.
                if (stale(mine)) return;
                if (reply.ok === true) {
                    heard(reply.left, reply.stop);
                    let merged: AskReading | null = null;
                    /** Read again after an exam tap, AI reading named no exam of the library ("other"): set aside. */
                    let setAside = false;
                    try {
                        const aiReading = readReply({ parse: reply.parse, sent, tidied, spec: phone.spec, exams });
                        // (fix 8, P-7) Distress, stress or off topic: remembered with the text, for a later re-read.
                        if (reread) rememberEnding(tidied.text, aiReading);
                        // Read again after an exam tap (contract 14: endings 5 and 6 cannot fire, a missing exam's
                        // name is set aside): the exam just tapped stands, whatever exam AI reading names.
                        setAside = reread && typeof aiReading.ending === "string" && aiReading.ending.startsWith("exam_missing:");
                        merged = setAside ? null : mergeReadings(reading, aiReading);
                        // AI reading named another exam: the phone reads the message again against that exam's tree.
                        const other = merged?.change?.exam;
                        if (merged && !merged.ending && other && other.category !== exam.category) {
                            const entry = reread ? null : await treeOf(other);
                            if (stale(mine)) return;
                            const again = entry
                                ? readSafe({ tidied, exams, spec: applyChange(phone.spec, { exam: other }), asked, index: entry.index, reread })
                                : null;
                            if (again && !again.ending) {
                                merged = mergeReadings({ ...again, change: { ...again.change, exam: other } }, aiReading);
                            } else {
                                // That exam's tree is not here, or the exam was just tapped: the reply is kept for
                                // the exam it was read against.
                                const { exam: _drop, ...rest } = aiReading.change;
                                void _drop;
                                merged = mergeReadings(reading, { ...aiReading, change: rest });
                            }
                        }
                    } catch {
                        merged = null;
                    }
                    // Set aside: the phone's own reading of it against the tapped exam, worded as the phone's.
                    if (setAside) ai = { kind: "phone" };
                    else if (merged) {
                        reading = merged;
                        ai = { kind: "read" };
                    } else ai = { kind: "failed", code: "ai_failed" };
                } else {
                    heard(reply.left, reply.stop);
                    if ((reply.code === "daily_limit" || reply.code === "site_limit") && known) known = { ...known, left: 0, stop: reply.code };
                    if (reply.code === "signed_out") signedOut = true;
                    // (fix 8, P-9) Never reached Google: not sent — a later re-read may still make the message's one
                    // call. Only the entry this call made: one an earlier copy's call of this run made stays (P-7 too).
                    if (added && REFUSED_BEFORE_GOOGLE.includes(reply.code)) sentRereads.delete(tidied.text);
                    ai = perStudent != null ? { kind: "failed", code: reply.code, sent: perStudent } : { kind: "failed", code: reply.code };
                }
            }
        }
        // (fix 8, P-7) A re-read that made no call here and that nothing held back (read on the phone): when the one
        // call of its text came back as distress, stress or off topic, it ends the same way, from memory.
        const said = reread && !called && ai.kind === "phone" ? rereadEndings.get(tidied.text) : undefined;
        if (said) reading = endingFromMemory(reading, said);
        await step({ kind: "reading", reading, text: raw, ai, reread, underPhone, ...(leave.length ? { leave } : {}) }, mine, depth);
    }

    // ── Actions ──

    async function open(): Promise<void> {
        if (isOpen) return;
        isOpen = true;
        checkAccount(false);
        if (!started) {
            if (account) owner = account;
            restart(examRef(hubCategory));
        }
        // Asked again on every open (contract 9.2, plan 9.2).
        const run = askStatus();
        emit();
        await run;
    }

    function close() {
        if (!isOpen) return;
        isOpen = false;
        epoch++;
        if (pending) {
            // The turn is taken back whole: whatever it already applied, added or counted.
            const { start, text, state, view: before, sent } = pending;
            thread = thread.filter((x) => x.id < start);
            talkState = state;
            view = before;
            sentRereads = sent;
            rereadEndings = pending.endings;
            if (text != null) unsent = text;
            pending = null;
        }
        abortTurn();
        sendNote();
        emit();
    }

    async function send(text: string): Promise<void> {
        const raw = String(text ?? "");
        if (!raw.trim() || !isOpen || !started || busy) return;
        if (view && !view.canSend) return;
        // (final review) The line under the box as the student saw it when they pressed Send: a message typed
        // under "Read on your phone. Nothing is sent to Google." is never sent, whatever the status says by now.
        const shown: AskUnder = snap ? snap.under : under();
        checkAccount(true);
        startAgain();
        if (!talkState) {
            // Still cannot start (restart said so once): the message goes back into the box, never lost.
            unsent = raw;
            emit();
            return;
        }
        unsent = null;
        sentAny = true;
        // A message with personal details is never kept in the thread (and never sent).
        let personal = true;
        try {
            personal = isPersonal(tidy(raw).text);
        } catch {
            personal = true;
        }
        await turn(personal ? null : { kind: "student", text: raw }, personal ? null : raw, (mine) => message(raw, false, mine, 0, false, shown === "phone"));
    }

    async function tap(offers: AskOffer[]): Promise<void> {
        const list = Array.isArray(offers) ? offers.filter(Boolean) : [];
        if (!list.length || !isOpen || !started || busy) return;
        checkAccount(true);
        await turn({ kind: "tap", offers: list }, null, (mine) => step({ kind: "tap", offers: list }, mine, 0));
    }

    async function undo(): Promise<void> {
        // (fix 8 S-1) After the day's test limit talk takes no Undo: no turn starts, so no "Undo that" is added to the
        // thread and nothing is emitted or taken back.
        if (!isOpen || !started || busy || !talkState?.undo || talkState.testLimit) return;
        await turn({ kind: "undo" }, null, (mine) => step({ kind: "undo" }, mine, 0));
    }

    async function handOff(kind: "skip" | "see"): Promise<void> {
        if (!isOpen || !started || busy) return;
        await turn(null, null, async (mine) => {
            // The filtered counts this test waits on never came (their fetch failed): talk hands
            // nothing off until they are here, so the button fetches them first. The summary they
            // give is shown; the next tap hands off.
            if (talkState?.waiting != null && talkState.spec.exam) {
                await fetchFiltered({ key: filterKey(talkState.spec), filters: filtersOf(talkState.spec) }, mine, 0);
                return;
            }
            await step({ kind }, mine, 0);
        });
    }

    function setHubExam(category: string | null) {
        hubCategory = category ?? null;
        if (!started || busy || sentAny) return;
        const current = talkState?.spec.exam?.category ?? null;
        // Compared as the exam it starts with (an unknown key is none; none in a library of one is that one),
        // so a hub that passes the same choice again never starts the thread again.
        const preset = examRef(category ?? null);
        const startsWith = preset ?? (exams.length === 1 ? exams[0] : null);
        if ((startsWith?.category ?? null) === current) return;
        restart(preset);
        emit();
    }

    function setMyTests(value: boolean | null | undefined) {
        // Stored for the next step only: nothing in the thread changes and nothing is redrawn.
        myTests = value === true || value === false || value === null ? value : undefined;
    }

    function login() {
        close();
        // close() sends the note only while open: a login from a closed window still sends what is counted.
        sendNote();
        safe(() => config.onLogin());
    }

    function setLibrary(nextBank: CtBank | null | undefined, nextLimits: Pick<CtLimits, "max_questions" | "max_minutes">) {
        // The same library again (a re-render passing new objects of the same values): nothing changes,
        // and the snapshot stays the same object, so an effect that calls this cannot loop.
        const sameLimits = !nextLimits || (nextLimits.max_questions === limits.max_questions && nextLimits.max_minutes === limits.max_minutes);
        if (nextBank === bank && sameLimits) return;
        bank = nextBank;
        if (nextLimits) limits = nextLimits;
        exams = askExamsOf(bank);
        emit();
    }

    snap = build();
    return {
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        getSnapshot: () => snap,
        open,
        close,
        send,
        tap,
        undo,
        skip: () => handOff("skip"),
        see: () => handOff("see"),
        setHubExam,
        setMyTests,
        login,
        setLibrary,
    };
}

// ── The real ones (the window's wiring; the only place this file touches globals) ──

/**
 * The io of the live app: api.ts ctAskStatus / ctAskNote, service.ts askCall
 * and askStopToday, the browser's clock and timers, sessionStorage. `tree`:
 * the window's fetcher through the query client (ctKeys.tree, five minutes);
 * `account`: the signed-in user's id.
 */
export function askLiveIo(opts: {
    tree: (scope: CtScope) => Promise<AskTurnTree>;
    account: () => string | null;
    storage?: AskStorage | null;
}): AskTurnIo {
    let storage: AskStorage | null = null;
    if (opts.storage !== undefined) storage = opts.storage;
    else {
        try {
            storage = typeof window !== "undefined" ? window.sessionStorage : null;
        } catch {
            storage = null; // blocked storage: the hand-off still goes, the builder shows its notice
        }
    }
    return {
        status: () => ctAskStatus(),
        note: (keys) => ctAskNote(keys),
        call: (request, signal) => askCall(request, { signal }),
        learnt: (at) => askStopToday(at),
        tree: opts.tree,
        account: opts.account,
        now: () => Date.now(),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        storage,
    };
}
