/**
 * ask/talk.ts — the conversation of "Create custom test with AI" as a state
 * machine (contract 7.2, 7.4 and section 8; plan 11, rules 1–14; plan 18).
 *
 * The window drives it without knowing any rule:
 *
 *     let { state, view } = startTalk(ctx, hubExam);
 *     ({ state, view } = talk(state, { kind: "reading", reading, text, ai }, ctx));
 *     ({ state, view } = talk(state, { kind: "tap", offers: [offer] }, ctx));
 *     ({ state, view } = talk(state, { kind: "filtered", key, index }, ctx));   // view.need asked for it
 *     ({ state, view } = talk(state, { kind: "undo" | "skip" | "see" }, ctx));
 *
 * `view` is exactly what to show for that step: the lines (copy.ts), the one
 * open question with its answers, extra answers, links, Skip, the summary
 * line with "See your test →", whether "Undo that" works. And what the caller
 * must do: `need` (fetch the tree under these filters and send it back as a
 * "filtered" input), `reread` (read this kept text again against the exam
 * just tapped, `reread: true`), `examTap` (pass the exam to the hub's own
 * onCategory), `handoff` (write it and go to "Your test").
 *
 * `ctx` always describes the exam the spec will have AFTER the input: for an
 * exam tap, the tapped exam's tree (fetched before the tap is sent here).
 *
 * The phone's tally keys (contract 6.4) are counted in `state.tally` as the
 * conversation goes; noteKeys() gives the at most 12 entries ct_ask_note sends.
 *
 * Pure: no React, no network, no storage, no clock.
 */
import type { CtFacets, CtLimits } from "../types";
import type { CtDraftFilters } from "../draft";
import type { CtTreeIndex } from "../tree";
import { DEFAULT_PACE, QUICK_N, suggestedMinutes } from "../setup";
import type {
    AskChange,
    AskChoose,
    AskEnding,
    AskExamRef,
    AskFixedReply,
    AskHandoffSpec,
    AskLink,
    AskOffer,
    AskPhoneKey,
    AskQuestionId,
    AskReading,
    AskReplyCode,
    AskRowRef,
    AskSpec,
    AskUnsupported,
} from "./types";
import {
    ASK_ANSWERS_MAX,
    ASK_ANSWER_FAMILIES,
    ASK_DEFAULT_SETTINGS,
    ASK_KNOWN_EXAM_NAMES,
    ASK_NOTE_KEYS_MAX,
    ASK_SIZES,
    ASK_TALLY_PHONE_KEYS,
    ASK_UNSUPPORTED,
} from "./types";
import {
    applyChange,
    clampSpec,
    countOf,
    defaultCount,
    emptySpec,
    isEmptyChange,
    isWithin,
    minutesOf,
    perQuestionMinutes,
    sameSpec,
} from "./spec";
import type { AskClampNote } from "./spec";
import { filtersOf, hasFilters, heldBy, makeHandoffSpec, pickNodes, splitHolds } from "./handoff";
import * as C from "./copy";
import { onlyFillers } from "./read";
import { tidy } from "./tidy";

// ── Shapes ───────────────────────────────────────────────────────────────────

/** What the conversation counts against: the settled exam's tree and the admin's numbers. */
export type AskTalkContext = {
    /** The library's exams, in the bank's order. */
    exams: AskExamRef[];
    /** The settled exam's tree index (buildTreeIndex), with no filters. Null while no exam is settled or its tree is not here yet. */
    index: CtTreeIndex | null;
    /** That tree's facets (counts for the whole exam): a filter is first checked against these. Null = not known. */
    facets: CtFacets | null;
    limits: Pick<CtLimits, "max_questions" | "max_minutes">;
    /** The settled exam's seconds a question (setup.ts paceFor); null = the builder's default. */
    pace: number | null;
    /**
     * (final review, F-1) What the hub shows under "My custom tests": true = at least one saved test, false = its
     * list is loaded and empty, null = it cannot say (loading, or the read failed). Undefined = never told.
     */
    myTests?: boolean | null;
};

/**
 * A message kept while "Which exam?" is open (exam_unsettled, exam_missing): read again, in the order typed,
 * once an exam is tapped or named. Either flag keeps that reading on the phone alone. `aiRead`: AI reading
 * read it already (plan 11.7, contract 13.47: never sent twice; counted as a phone reading). `underPhone`: it
 * was typed while the line under the box said nothing is sent to Google (never sent; a limit is counted).
 */
export type AskKept = { text: string; aiRead: boolean; underPhone: boolean };

/**
 * (loose ends 2, M-3) A setting one tapped answer sets by itself: "Use Practice mode" the mode, "Only questions
 * not seen before" the seen-before filter (spec.history). Tapped while messages are kept, it is newer than each.
 */
export type AskTappedSetting = "mode" | "history";
const TAPPED_SETTINGS: AskTappedSetting[] = ["mode", "history"];
/** For each tapped setting, the kept messages (by identity, the entries untouched) the tap is newer than. */
export type AskTappedOver = Partial<Record<AskTappedSetting, AskKept[]>>;

/** A kept message handed back to be read again. `leave`: settings tapped after it was typed, not applied from its reading. */
export type AskReread = AskKept & { leave?: AskTappedSetting[] };

/** At most this many messages are kept: the first, and the newest after it. */
const ASK_KEPT_MAX = 5;

/** What happened to the AI side of one message (the caller knows; talk words it, plan 18). */
export type AskAiOutcome =
    /** Read on the phone alone, no call needed or possible for a reason that is not a limit (contract 7.3). */
    | { kind: "phone" }
    /** Gemini read it; the reading is already merged. */
    | { kind: "read" }
    /** It would have gone to Gemini, but a limit, the switch, or a failed status call stopped it. `sent`: the admin's per-student number. */
    | { kind: "held_back"; reason: "daily_limit" | "site_limit" | "off" | "status_failed"; sent?: number }
    /** The call was made and did not give a reading (or was refused). */
    | { kind: "failed"; code: AskReplyCode; sent?: number };

export type AskTalkInput =
    /**
     * One message, read (and merged). `text` is kept when the exam must be tapped first, and handed back as `reread`.
     * `reread`: a kept message read again after its exam was tapped or named — one step with that tap: it takes no
     * Undo point of its own and misses nothing. `underPhone`: typed while the line under the box said nothing is
     * sent to Google (kept, it stays so: AskKept.underPhone). `leave` (a reread only: AskReread.leave): settings an
     * answer tapped after it was typed set — the reading's word on them is not applied (loose ends 2, M-3).
     */
    | { kind: "reading"; reading: AskReading; text: string; ai?: AskAiOutcome; reread?: boolean; underPhone?: boolean; leave?: AskTappedSetting[] }
    /** One answer tapped, or several ticked together (topics, which one). */
    | { kind: "tap"; offers: AskOffer[] }
    /** The counts under the spec's filters, which `view.need` asked for. */
    | { kind: "filtered"; key: string; index: CtTreeIndex }
    | { kind: "undo" }
    | { kind: "skip" }
    | { kind: "see" };

export type AskQuestionView = {
    id: AskQuestionId;
    /** Null when the line above already asks ("… You can practise:"). */
    text: string | null;
    offers: AskOffer[];
    /** A line under the answers ("Percentage has only 5 questions."). */
    note: string | null;
    /** Several may be ticked (topics, which one). */
    many: boolean;
};

export type AskTalkView = {
    lines: string[];
    question: AskQuestionView | null;
    /** Answers that are never a question of their own: add_all, practice_mode, not_seen, short_test. */
    extras: AskOffer[];
    links: AskLink[];
    /** "Skip — finish on Your test". */
    skip: boolean;
    /** The summary line; with it the card and "See your test →". */
    summary: string | null;
    /** "Undo that" works. */
    undo: boolean;
    /** Fetch the tree under these filters, then send { kind: "filtered", key, index }. */
    need: { key: string; filters: CtDraftFilters } | null;
    /** Read this kept text again against the exam just tapped or named (reread: true): the first of `rereads`. */
    reread: string | null;
    /** Every kept message, in the order typed: read each again, one after the other (reread: true, with its `leave`). */
    rereads: AskReread[];
    /** The exam the student tapped: the hub's onCategory follows it. */
    examTap: AskExamRef | null;
    /** Show the opening (line 1 and the examples) for this exam. */
    opening: AskExamRef | null;
    /** Write it (handoff.ts writeHandoff) and go to "Your test". */
    handoff: AskHandoffSpec | null;
    /** False once the daily test limit was met mid-chat: nothing to send. */
    canSend: boolean;
    /** The early ending this message got, if any. */
    ending: AskEnding | null;
};

type Snapshot = Pick<
    AskTalkState,
    "spec" | "open" | "offers" | "misses" | "closed" | "choose" | "unit" | "hours" | "wanted" | "shortTest" | "mixed" | "splitOk" | "kept" | "tappedOver"
>;

export type AskTalkState = {
    spec: AskSpec;
    /** The one open question. */
    open: AskQuestionId | null;
    /** Its answers as last shown: a fixed reply ("haan", "koi bhi", "sab") is settled against these. */
    offers: AskOffer[];
    /** Messages that did not answer it. The second takes the default. */
    misses: number;
    /** Questions asked and since answered or defaulted: never asked again (the exam excepted). */
    closed: AskQuestionId[];
    /** "Which one?" waiting. */
    choose: AskChoose | null;
    /** A bare number waiting for its unit. */
    unit: number | null;
    /** "time 2" waiting for hours or minutes. */
    hours: number | null;
    /** The number asked before an "Only N" set it lower (add_all puts it back). */
    wanted: number | null;
    /** The stress path: one subject, then the summary. */
    shortTest: boolean;
    /** "They are mixed" is due once the count is final: per-topic numbers became the count. */
    mixed: boolean;
    /** The per-subject numbers reached "Your test" as they are when last settled (a new split counts as so until shown otherwise). */
    splitOk: boolean;
    /** The messages kept until an exam is tapped or named (null: none). "Which exam?" is open while any is. */
    kept: AskKept[] | null;
    /**
     * (loose ends 2, M-3) While messages are kept: the ones each answer tapped since is newer than (null: none).
     * The Undo point holds it with `kept`; it goes when nothing is kept.
     */
    tappedOver: AskTappedOver | null;
    /** The tree under the spec's filters, by filter key. */
    filtered: { key: string; index: CtTreeIndex } | null;
    /** The filter key whose counts were asked for. */
    waiting: string | null;
    /** Gemini read at least one message. */
    ai: boolean;
    /** The once-only limit lines already said. */
    said: { daily_limit: boolean; site_limit: boolean };
    testLimit: boolean;
    tally: Partial<Record<AskPhoneKey, number>>;
    undo: Snapshot | null;
    /** Handed off. */
    done: boolean;
    /**
     * (loose ends 2, M-7) The notes about the size of the test THIS step said (settle's clamp lines and "They are
     * mixed"), by what each is about: the questions (topics, split, per-topic number, count), the count alone (fix 8,
     * P-3: the over-the-limit line of the questions) or the time. Never
     * in the view: turn.ts reads it to judge, in the one reply of a run, whether a note is still true at its end.
     */
    sizeNotes: AskSizeNotes;
};

/**
 * (loose ends 2, M-7) Lines of one step that are notes about the size of the test. (fix 8, P-3) `count`: the
 * over-the-limit line of the questions ("N is the most in one test — set to N."), about the count alone.
 */
export type AskSizeNotes = { questions: string[]; time: string[]; count: string[] };

const CAPPED_OUT: AskQuestionId[] = ["exam", "topics", "one_subject"];
const MANY: AskQuestionId[] = ["topics", "which_one"];

// ── Start ────────────────────────────────────────────────────────────────────

function freshState(): AskTalkState {
    return {
        spec: emptySpec(),
        open: null,
        offers: [],
        misses: 0,
        closed: [],
        choose: null,
        unit: null,
        hours: null,
        wanted: null,
        shortTest: false,
        mixed: false,
        splitOk: false,
        kept: null,
        tappedOver: null,
        filtered: null,
        waiting: null,
        ai: false,
        said: { daily_limit: false, site_limit: false },
        testLimit: false,
        tally: {},
        undo: null,
        done: false,
        sizeNotes: { questions: [], time: [], count: [] },
    };
}

function emptyView(state: AskTalkState): AskTalkView {
    return {
        lines: [],
        question: null,
        extras: [],
        links: [],
        skip: false,
        summary: null,
        undo: !!state.undo && !state.testLimit,
        need: null,
        reread: null,
        rereads: [],
        examTap: null,
        opening: null,
        handoff: null,
        canSend: !state.testLimit,
        ending: null,
    };
}

/**
 * The window opens. `preset`: the exam named before (the hub's stored choice,
 * `ct-hub-cat`), else the only exam of the library, else none: "Which exam?"
 * stays open until an exam is tapped or named (plan 9.2).
 */
export function startTalk(ctx: AskTalkContext, preset: AskExamRef | null = null): { state: AskTalkState; view: AskTalkView } {
    const state = freshState();
    const exam = preset ?? (ctx.exams.length === 1 ? ctx.exams[0] : null);
    if (exam) {
        state.spec = { ...state.spec, exam: { ...exam } };
        return { state, view: { ...emptyView(state), opening: exam } };
    }
    state.open = "exam";
    state.offers = examOffers(ctx);
    return { state, view: { ...emptyView(state), question: examQuestion(ctx, C.askExam) } };
}

// ── Small helpers ────────────────────────────────────────────────────────────

const tallyAdd = (state: AskTalkState, key: AskPhoneKey) => {
    state.tally = { ...state.tally, [key]: (state.tally[key] ?? 0) + 1 };
};

/** The ct_ask_note keys: each counted key as often as it was counted, in the fixed order, at most 12 entries. */
export function noteKeys(state: Pick<AskTalkState, "tally">): AskPhoneKey[] {
    const out: AskPhoneKey[] = [];
    for (const key of ASK_TALLY_PHONE_KEYS) {
        for (let i = 0; i < (state.tally[key] ?? 0) && out.length < ASK_NOTE_KEYS_MAX; i++) out.push(key);
    }
    return out;
}

function examOffers(ctx: AskTalkContext): AskOffer[] {
    return ctx.exams.map((e) => ({ kind: "exam", category: e.category, name: e.name }));
}

function examQuestion(ctx: AskTalkContext, text: string | null): AskQuestionView {
    return { id: "exam", text, offers: examOffers(ctx), note: null, many: false };
}

/**
 * The key of the spec's filters: the filtered counts are good while it stays
 * the same. It names the exam too, so counts fetched for one exam are never
 * read against another (a late fetch after an exam tap, an undo across one).
 */
export function filterKey(spec: AskSpec): string {
    return JSON.stringify([spec.exam?.category ?? null, filtersOf(spec)]);
}

/**
 * The exam `ctx` must describe for this input (talk's ctx rule): the exam
 * tapped, the exam a message names (also under a cannot-do, off-topic or
 * stress ending, which settles it: endingExam), the exam an undo goes back to,
 * else the settled one. Null: no exam (no tree needed).
 */
export function examFor(state: AskTalkState, input: AskTalkInput, exams: AskExamRef[]): AskExamRef | null {
    if (input.kind === "tap" && input.offers?.[0]?.kind === "exam") {
        const first = input.offers[0];
        return exams.find((e) => e.category === first.category) ?? state.spec.exam;
    }
    if (input.kind === "reading" && input.reading?.change?.exam?.category) {
        const ending = endingOf(input.reading, state);
        if (!ending) return input.reading.change.exam;
        const kept = endingExam(input.reading, ending);
        if (kept) return kept;
    }
    if (input.kind === "undo" && state.undo) return state.undo.spec.exam;
    return state.spec.exam;
}

/** The tree counts are read from: the filtered one while it matches the filters, else the plain one. */
function countIndex(state: AskTalkState, ctx: AskTalkContext): CtTreeIndex | null {
    if (!ctx.index) return null;
    if (hasFilters(state.spec) && state.filtered && state.filtered.key === filterKey(state.spec)) return state.filtered.index;
    return ctx.index;
}

/** Questions the topics hold (null: no topics or no tree). */
function heldOf(state: AskTalkState, ctx: AskTalkContext, spec: AskSpec = state.spec): number | null {
    if (!ctx.index || !spec.topics) return null;
    const idx = countIndex({ ...state, spec }, ctx) ?? ctx.index;
    return heldBy(pickNodes(spec.topics, ctx.index), idx);
}

function rowN(idx: CtTreeIndex | null, mkey: string): number {
    return idx?.rows.get(mkey)?.n ?? 0;
}

/** Example made from the student's own exam: its biggest chapter, numbers it can fill (plan 9.2). */
export function askExamples(
    index: CtTreeIndex | null,
    pace: number | null,
    limits: Pick<CtLimits, "max_minutes">,
): { english: string; hindi: string; noTimer: string } | null {
    if (!index || index.order.length === 0) return null;
    let chapter: { name: string; n: number } | null = null;
    let subject: { name: string; n: number } | null = null;
    for (const mkey of index.order) {
        const row = index.rows.get(mkey);
        if (!row) continue;
        if (row.level === 3 && (!chapter || row.n > chapter.n)) chapter = { name: row.name, n: row.n };
        if (row.level === 2 && (!subject || row.n > subject.n)) subject = { name: row.name, n: row.n };
    }
    const c = chapter ?? subject;
    if (!c || !subject) return null;
    const n = Math.max(1, Math.min(15, c.n));
    const minutes = suggestedMinutes(n, pace, limits.max_minutes);
    return {
        english: C.exampleEnglish(c.name, n, minutes),
        hindi: C.exampleHindi(c.name, n, minutes),
        noTimer: C.exampleNoTimer(subject.name, Math.max(1, Math.min(25, subject.n))),
    };
}

function exampleOf(ctx: AskTalkContext): string | null {
    return askExamples(ctx.index, ctx.pace, ctx.limits)?.english ?? null;
}

/** Keep only rows of this exam's tree (a stale or foreign row is never picked). */
function rowsIn(rows: AskRowRef[] | undefined, ctx: AskTalkContext): AskRowRef[] {
    if (!ctx.index) return [];
    return (rows ?? []).filter((r) => r && ctx.index.rows.has(r.mkey)).map((r) => ({ mkey: r.mkey, name: ctx.index.rows.get(r.mkey)?.name ?? r.name }));
}

/** The reading's change with its rows held to this exam's tree. */
function cleanChange(change: AskChange, ctx: AskTalkContext): AskChange {
    const out: AskChange = { ...change };
    if (change.topics) {
        const rows = rowsIn(change.topics.rows, ctx);
        const except = rowsIn(change.topics.except, ctx);
        if (!change.topics.all && rows.length === 0 && change.topics.change !== "remove") delete out.topics;
        else out.topics = { ...change.topics, rows, except };
    }
    if (change.split) {
        const split = change.split.filter((p) => p && p.row && ctx.index?.rows.has(p.row.mkey));
        out.split = split.map((p) => ({ row: { mkey: p.row.mkey, name: ctx.index?.rows.get(p.row.mkey)?.name ?? p.row.name }, questions: p.questions }));
    }
    return out;
}

function topicsLabel(spec: AskSpec): string {
    const t = spec.topics;
    if (!t) return "";
    if (t.all) return t.except.length ? C.summaryExcept(t.except.map((r) => r.name)) : C.summaryEverything;
    return t.rows.map((r) => r.name).join(", ");
}

function whereOf(spec: AskSpec, ctx: AskTalkContext): string {
    const t = spec.topics;
    if (!t) return C.ASK_WHERE_PICKED;
    if (t.all) return t.except.length ? C.ASK_WHERE_PICKED : spec.exam?.name ?? C.ASK_WHERE_PICKED;
    if (t.rows.length === 1) return t.rows[0].name;
    const levels = new Set(t.rows.map((r) => ctx.index?.rows.get(r.mkey)?.level));
    if (levels.size === 1) {
        const [level] = levels;
        if (level === 2 || level === 3 || level === 4) return C.whereMany(t.rows.length, level);
    }
    return C.ASK_WHERE_PICKED;
}

/** Subjects the picks touch without holding them whole: what "Add all of …" can offer (never when the picks are whole subjects). */
function addAllOffers(spec: AskSpec, ctx: AskTalkContext, counts: CtTreeIndex | null): AskOffer[] {
    const t = spec.topics;
    if (!t || t.all || !ctx.index) return [];
    const idx = ctx.index;
    const whole = new Set(t.rows.filter((r) => idx.rows.get(r.mkey)?.level === 2).map((r) => r.mkey));
    const out: AskOffer[] = [];
    for (const s of idx.subjects) {
        if (whole.has(s)) continue;
        if (!t.rows.some((r) => isWithin(r.mkey, s))) continue;
        const row = idx.rows.get(s);
        // Its count under the filters when they are set (counts shown are the database's, plan 11.4).
        const n = rowN(counts ?? idx, s);
        if (row && n > 0) out.push({ kind: "add_all", row: { mkey: s, name: row.name }, n });
    }
    return out;
}

/** "Topics" of per-topic numbers ("har topic se 5"): every leaf row under the picks. */
function perPickCount(state: AskTalkState, perPick: number, ctx: AskTalkContext): number | null {
    const spec = state.spec;
    const idx = ctx.index;
    if (!idx || !spec.topics) return null;
    const picked = pickNodes(spec.topics, idx);
    const tops = spec.topics.all ? idx.subjects : spec.topics.rows.map((r) => r.mkey);
    const leaves: string[] = [];
    const walk = (mkey: string) => {
        const row = idx.rows.get(mkey);
        if (!row) return;
        if (row.children.length === 0) leaves.push(mkey);
        else row.children.forEach(walk);
    };
    tops.forEach(walk);
    const exceptKeys = spec.topics.all ? spec.topics.except.map((r) => r.mkey) : [];
    const counted = leaves.filter((l) => !exceptKeys.some((e) => isWithin(l, e)));
    if (picked.empty || counted.length === 0) return null;
    return counted.reduce((t, l) => t + Math.min(perPick, rowN(countIndex(state, ctx), l)), 0);
}

// ── What is due, in order ────────────────────────────────────────────────────

/** The questions still due, in the order they are asked (contract 8). */
export function dueQuestions(state: AskTalkState): AskQuestionId[] {
    const s = state.spec;
    // (final review) A kept message waits for its exam: "Which exam?" stays open until one is tapped or named.
    if (!s.exam || state.kept) return ["exam"];
    const due: AskQuestionId[] = [];
    if (state.shortTest) due.push("one_subject");
    else if (state.choose) due.push("which_one");
    else if (!s.topics) due.push("topics");
    if (state.unit != null) due.push("unit");
    if (state.hours != null) due.push("hours_or_minutes");
    const count = s.questions != null;
    const time = s.time != null;
    if (!count && !time) due.push("size");
    else if (!count) due.push("count");
    else if (!time) due.push("time");
    return due;
}

// ── The answers of each question ─────────────────────────────────────────────

function sizeOffer(n: number, all: boolean, time: "suggested" | "none" | "given", minutes: number | null): AskOffer {
    return { kind: "size", n, all, time, minutes };
}

/**
 * The answers of a question and the line under them. Sizes the topics cannot
 * fill are left out, with "All N questions" in their place (contract 8).
 */
function offersFor(id: AskQuestionId, state: AskTalkState, ctx: AskTalkContext): { offers: AskOffer[]; note: string | null } {
    const idx = countIndex(state, ctx);
    const s = state.spec;
    const max = ctx.limits.max_questions;
    const maxMin = ctx.limits.max_minutes;
    const held = heldOf(state, ctx);
    const sugg = (n: number) => suggestedMinutes(n, ctx.pace, maxMin);
    switch (id) {
        case "exam":
            return { offers: examOffers(ctx), note: null };
        case "topics":
        case "one_subject": {
            if (!idx || !ctx.index) return { offers: [], note: null };
            const subjects: AskOffer[] = ctx.index.subjects
                .map((m) => ({ kind: "subject" as const, row: { mkey: m, name: ctx.index.rows.get(m)?.name ?? "" }, n: rowN(idx, m) }))
                .filter((o) => o.n > 0);
            if (id === "one_subject") return { offers: subjects, note: null };
            return { offers: [...subjects, { kind: "everything", n: idx.total }], note: null };
        }
        case "which_one":
            return { offers: (state.choose?.rows ?? []).map((r) => ({ kind: "row" as const, row: r, n: rowN(idx, r.mkey) })), note: null };
        case "unit": {
            const v = state.unit ?? 0;
            const offers: AskOffer[] = [];
            let note: string | null = null;
            const now = countOf(s, held, max);
            if (held == null || v < held) offers.push({ kind: "unit", unit: "questions", value: v, all: false });
            else if (now != null && now >= held) note = s.topics && !s.topics.all && s.topics.rows.length === 1 ? C.unitReason(s.topics.rows[0].name, held) : C.unitReasonMany(held);
            else offers.push({ kind: "unit", unit: "questions", value: Math.min(held, max), all: held <= max });
            offers.push({ kind: "unit", unit: "minutes", value: v, all: false });
            return { offers, note };
        }
        case "hours_or_minutes": {
            const v = state.hours ?? 0;
            return {
                offers: [
                    { kind: "hours_or_minutes", unit: "hours", value: v },
                    { kind: "hours_or_minutes", unit: "minutes", value: v },
                ],
                note: null,
            };
        }
        case "size":
        case "count": {
            const cap = held == null ? max : Math.min(held, max);
            const allFlag = held != null && held <= max;
            if (cap < 1) return { offers: [], note: null };
            const t = s.time;
            if (id === "count" && t && t.kind !== "none" && t.kind !== "suggested" && t.by === "student") {
                if (t.kind === "total_minutes") {
                    // The most that fits that time at the exam's pace, never more than the topics hold or the limit.
                    const fit = Math.max(1, Math.floor((t.value * 60) / (ctx.pace ?? DEFAULT_PACE)));
                    const offers: AskOffer[] = [];
                    if (fit >= cap) offers.push(sizeOffer(cap, allFlag, "given", t.value));
                    else offers.push(sizeOffer(fit, false, "given", t.value));
                    const first = Math.min(fit, cap);
                    for (const n of ASK_SIZES) if (n < first) offers.push(sizeOffer(n, false, "given", t.value));
                    return { offers, note: null };
                }
                // A per-question time: each size with its own clock.
                const offers = trimmedSizes(cap, allFlag).map((n) => sizeOffer(n.n, n.all, "suggested", perQuestionMinutes(n.n, t.value, maxMin)));
                return { offers, note: null };
            }
            if (id === "count") {
                // No timer given (or a suggested one kept): the sizes, each with the test's clock.
                const none = t?.kind === "none";
                return {
                    offers: trimmedSizes(cap, allFlag).map((n) => sizeOffer(n.n, n.all, none ? "none" : "suggested", none ? null : sugg(n.n))),
                    note: null,
                };
            }
            const sizes = trimmedSizes(cap, allFlag).map((n) => sizeOffer(n.n, n.all, "suggested", sugg(n.n)));
            const noTimer = DEFAULT_SIZE_NO_TIMER < cap ? sizeOffer(DEFAULT_SIZE_NO_TIMER, false, "none", null) : sizeOffer(cap, allFlag, "none", null);
            return { offers: [...sizes, noTimer], note: null };
        }
        case "time": {
            const n = countOf(s, held, max) ?? defaultCount(held, max);
            return { offers: [{ kind: "time", minutes: sugg(Math.max(1, n)) }, { kind: "time", minutes: null }], note: null };
        }
    }
    return { offers: [], note: null };
}

const DEFAULT_SIZE_NO_TIMER = 25;

/** 10 / 25 / 50 below what can be had; when any is left out, everything that can be had in its place. */
function trimmedSizes(cap: number, allFlag: boolean): { n: number; all: boolean }[] {
    const out: { n: number; all: boolean }[] = [];
    let cut = false;
    for (const n of ASK_SIZES) {
        if (n < cap) out.push({ n, all: false });
        else cut = true;
    }
    if (cut) out.push({ n: cap, all: allFlag });
    return out;
}

// ── Taps: one answer does exactly what it says ──────────────────────────────

/** The change a tapped answer makes (the same for a fixed reply settled against it). */
function offerChange(offer: AskOffer, state: AskTalkState, ctx: AskTalkContext, open: AskQuestionId | null): AskChange | null {
    switch (offer.kind) {
        case "subject":
        case "row":
            // "What do you want to practise?" and the short test's one subject replace; any other tap adds.
            return {
                topics: {
                    change: state.spec.topics && open !== "topics" && open !== "one_subject" ? "add" : "replace",
                    all: false,
                    rows: [offer.row],
                    except: [],
                },
            };
        case "everything":
            return { topics: { change: "replace", all: true, rows: [], except: [] } };
        case "unit":
            return offer.unit === "questions"
                ? { questions: offer.all ? { kind: "all", by: "student" } : { kind: "number", n: offer.value, by: "student" } }
                : { time: { kind: "total_minutes", value: offer.value, by: "student" } };
        case "hours_or_minutes":
            return { time: { kind: "total_minutes", value: offer.unit === "hours" ? offer.value * 60 : offer.value, by: "student" } };
        case "size": {
            const questions: AskChange["questions"] = offer.all ? { kind: "all", by: "student" } : { kind: "number", n: offer.n, by: "student" };
            // "How many?" keeps the time given; "How big?" sets both.
            if (open === "count" || offer.time === "given") return { questions };
            return { questions, time: offer.time === "none" ? { kind: "none", by: "student" } : { kind: "suggested", by: "student" } };
        }
        case "time":
            return { time: offer.minutes == null ? { kind: "none", by: "student" } : { kind: "suggested", by: "student" } };
        case "practice_mode":
            return { mode: "practice" };
        case "not_seen":
            return { history: "unseen" };
        default:
            return null;
    }
}

/** The default of a question (rule 1), as a change. Exam has none. */
function defaultChange(id: AskQuestionId, state: AskTalkState, ctx: AskTalkContext): AskChange | null {
    const held = heldOf(state, ctx);
    const max = ctx.limits.max_questions;
    switch (id) {
        case "topics":
        case "one_subject":
            return { topics: { change: "replace", all: true, rows: [], except: [] } };
        case "which_one":
            return { topics: { change: state.spec.topics ? "add" : "replace", all: false, rows: state.choose?.rows ?? [], except: [] } };
        case "unit": {
            // Questions — unless the topics cannot give more (then only minutes was offered).
            const { offers } = offersFor("unit", state, ctx);
            return offerChange(offers[0], state, ctx, "unit");
        }
        case "hours_or_minutes":
            return { time: { kind: "total_minutes", value: (state.hours ?? 0) * 60, by: "student" } };
        case "size":
        case "count":
        case "time": {
            const change: AskChange = {};
            if (!state.spec.questions && id !== "time") change.questions = { kind: "number", n: Math.max(1, defaultCount(held, max)), by: "default" };
            if (!state.spec.time && id !== "count") change.time = { kind: "suggested", by: "default" };
            return change;
        }
        default:
            return null;
    }
}

/** Clear what a question was waiting on, once it is answered or defaulted. */
function clearPending(state: AskTalkState, id: AskQuestionId) {
    if (id === "which_one") state.choose = null;
    if (id === "unit") state.unit = null;
    if (id === "hours_or_minutes") state.hours = null;
    if (id === "one_subject") state.shortTest = false;
}

function snapshot(state: AskTalkState): Snapshot {
    return {
        spec: state.spec,
        open: state.open,
        offers: state.offers,
        misses: state.misses,
        closed: state.closed,
        choose: state.choose,
        unit: state.unit,
        hours: state.hours,
        wanted: state.wanted,
        shortTest: state.shortTest,
        mixed: state.mixed,
        splitOk: state.splitOk,
        kept: state.kept,
        tappedOver: state.tappedOver,
    };
}

/** The input changed what is known, or a part still waiting: a step "Undo that" can take back (a plain miss is not one). */
function changedSince(point: Snapshot, state: AskTalkState): boolean {
    const now = snapshot(state);
    return (
        !sameSpec(point.spec, now.spec) ||
        JSON.stringify([point.choose, point.unit, point.hours, point.shortTest]) !== JSON.stringify([now.choose, now.unit, now.hours, now.shortTest])
    );
}

/** The per-subject numbers reach "Your test" as they are: their sum is the count and the builder's sections hold them. */
function splitFits(spec: AskSpec, ctx: AskTalkContext, held: number | null): boolean {
    if (!spec.split.length || !ctx.index) return false;
    const sum = spec.split.reduce((t, p) => t + p.questions, 0);
    return countOf(spec, held, ctx.limits.max_questions) === sum && splitHolds(spec.split, spec.topics, ctx.index) != null;
}

// ── Lines ────────────────────────────────────────────────────────────────────

function clampLines(notes: AskClampNote[], spec: AskSpec, ctx: AskTalkContext): string[] {
    const only = notes.find((n) => n.kind === "only");
    // "Only N" and a limit line would both fire: only "Only N" is shown (plan 11.5).
    if (only && only.kind === "only") return [C.onlyFound(only.n, whereOf(spec, ctx))];
    return notes.flatMap((n) => (n.kind === "over_questions" ? [C.overQuestions(n.max)] : n.kind === "over_minutes" ? [C.overMinutes(n.max)] : []));
}

/**
 * (loose ends 2, M-7) Say notes about the size of the test: each goes into the view and into state.sizeNotes —
 * under "time" when it is the over-the-limit line of the minutes, (fix 8, P-3) under "count" when it is the
 * over-the-limit line of the questions, else under "questions".
 */
function sayNotes(state: AskTalkState, view: AskTalkView, lines: string[], notes: AskClampNote[] = []) {
    const time = new Set(notes.flatMap((n) => (n.kind === "over_minutes" ? [C.overMinutes(n.max)] : [])));
    const count = new Set(notes.flatMap((n) => (n.kind === "over_questions" ? [C.overQuestions(n.max)] : [])));
    for (const line of lines) {
        view.lines.push(line);
        const about = time.has(line) ? state.sizeNotes.time : count.has(line) ? state.sizeNotes.count : state.sizeNotes.questions;
        if (!about.includes(line)) about.push(line);
    }
}

function cannotDoLines(codes: AskUnsupported[], view: AskTalkView, ctx: AskTalkContext) {
    const ordered = ASK_UNSUPPORTED.filter((c) => codes.includes(c));
    for (const code of ordered) {
        // (final review, F-1) "Your earlier tests are in My tests." only where the hub can show them: with no saved
        // test the line says so and there is no link; while the hub cannot say, today's line with no link.
        const none = code === "repeat_last" && ctx.myTests === false;
        const line = none ? C.repeatLastNone : C.cannotDo[code];
        if (!view.lines.includes(line)) view.lines.push(line);
        const extra = code === "repeat_last" && (ctx.myTests === false || ctx.myTests === null) ? undefined : C.cannotDoOffer[code];
        if (extra === "practice_mode" && !view.extras.some((o) => o.kind === "practice_mode")) view.extras.push({ kind: "practice_mode" });
        if (extra === "not_seen" && !view.extras.some((o) => o.kind === "not_seen")) view.extras.push({ kind: "not_seen" });
        if (extra === "library" && !view.links.includes("library")) view.links.push("library");
        if (extra === "my_tests" && !view.links.includes("my_tests")) view.links.push("my_tests");
    }
}

/** Plan 18: the line for an AI call that did not give a reading, or a limit that held a message back. */
function failureLines(state: AskTalkState, ai: AskAiOutcome, understood: boolean, example: string | null, view: AskTalkView) {
    if (ai.kind === "held_back") {
        if (ai.reason === "daily_limit" && !state.said.daily_limit) {
            state.said = { ...state.said, daily_limit: true };
            view.lines.push(C.failDailyLimit(ai.sent ?? ASK_DEFAULT_SETTINGS.per_student, understood, example));
        } else if (ai.reason === "site_limit" && !state.said.site_limit) {
            state.said = { ...state.said, site_limit: true };
            view.lines.push(C.failSiteLimit(understood, example));
        }
        return;
    }
    if (ai.kind !== "failed") return;
    switch (ai.code) {
        case "ai_busy":
            view.lines.push(C.failBusy(understood, example));
            break;
        case "ai_failed":
        case "bad_request":
            view.lines.push(C.failFailed(understood, example));
            break;
        case "daily_limit":
            if (!state.said.daily_limit) view.lines.push(C.failDailyLimit(ai.sent ?? ASK_DEFAULT_SETTINGS.per_student, understood, example));
            state.said = { ...state.said, daily_limit: true };
            break;
        case "site_limit":
            if (!state.said.site_limit) view.lines.push(C.failSiteLimit(understood, example));
            state.said = { ...state.said, site_limit: true };
            break;
        case "signed_out":
            view.lines.push(C.failSignedOut(understood, example));
            if (!view.links.includes("login")) view.links.push("login");
            break;
        case "test_limit":
            state.testLimit = true;
            view.lines.push(C.failTestLimit);
            break;
        case "off":
            break;
    }
}

// ── Filters (plan 11.4) ─────────────────────────────────────────────────────

/** Check a filter against the exam's totals already held: one that leaves nothing is dropped with one line. */
function checkFacets(spec: AskSpec, facets: CtFacets | null, lines: string[]): AskSpec {
    if (!facets) return spec;
    let next = spec;
    if (next.history === "wrong" && !(facets.history?.wrong > 0)) {
        lines.push(C.filterNoWrong);
        next = { ...next, history: null };
    }
    if (next.history === "unseen" && !(facets.history?.unseen > 0)) {
        lines.push(C.filterNoUnseen);
        next = { ...next, history: null };
    }
    if (next.paper_type && !(facets.paper_types ?? []).some((f) => f.v === next.paper_type && f.n > 0)) {
        lines.push(C.filterNoPaperType);
        next = { ...next, paper_type: null };
    }
    if (next.answer_type) {
        const families = ASK_ANSWER_FAMILIES[next.answer_type];
        const n = (facets.answer_types ?? []).filter((f) => families.includes(f.v)).reduce((t, f) => t + f.n, 0);
        if (n <= 0) {
            lines.push(C.filterNoAnswerType);
            next = { ...next, answer_type: null };
        }
    }
    if (next.years.length) {
        const have = next.years.filter((y) => (facets.years ?? []).some((f) => f.v === y && f.n > 0));
        const missing = next.years.filter((y) => !have.includes(y));
        if (missing.length) {
            lines.push(C.filterNoYears(missing));
            next = { ...next, years: have };
        }
    }
    return next;
}

/** The filtered counts leave nothing in the picked topics: drop the filters, with one line. */
function dropEmptyFilters(spec: AskSpec, lines: string[]): AskSpec {
    const active = [spec.history, spec.paper_type, spec.answer_type, spec.years.length ? spec.years : null].filter((x) => x != null);
    if (active.length === 1) {
        if (spec.history === "wrong") lines.push(C.filterNoWrongHere);
        else if (spec.history === "unseen") lines.push(C.filterNoUnseen);
        else if (spec.paper_type) lines.push(C.filterNoPaperType);
        else if (spec.answer_type) lines.push(C.filterNoAnswerType);
        else lines.push(C.filterNoYears(spec.years));
    } else lines.push(C.filterNothingHere);
    return { ...spec, history: null, paper_type: null, answer_type: null, years: [] };
}

// ── The step ────────────────────────────────────────────────────────────────

type StepNotes = { touchedCount: boolean; filtersChanged: boolean; onlyFired: boolean };

/** Apply a change to the state's spec, with the tree and what the topics hold. */
function apply(state: AskTalkState, change: AskChange, ctx: AskTalkContext): void {
    if (isEmptyChange(change)) return;
    state.spec = applyChange(state.spec, change, {
        index: ctx.index,
        count: { held: heldOf(state, ctx), limits: ctx.limits, pace: ctx.pace },
    });
}

/**
 * After any change: filters, clamps, then what to ask or show. `answeredBy`:
 * the input was a message (misses count) or a tap.
 */
function settle(
    state: AskTalkState,
    before: AskSpec,
    ctx: AskTalkContext,
    view: AskTalkView,
    opts: { message: boolean; wasOpen: AskQuestionId | null; swapped?: boolean },
): AskTalkView {
    // Topics that hold nothing at all (every subject left out) are no topics: they are asked again.
    if (state.spec.topics && ctx.index && pickNodes(state.spec.topics, ctx.index).empty) state.spec = { ...state.spec, topics: null };

    const topicsChanged = JSON.stringify(before.topics) !== JSON.stringify(state.spec.topics);
    const countChanged = JSON.stringify(before.questions) !== JSON.stringify(state.spec.questions);
    // The number asked before an "Only N" set it lower: a new number of the student's replaces it; new
    // topics with no new number put it back (and "Only N" is said again if they still hold fewer).
    if (countChanged) state.wanted = null;
    else if (topicsChanged && state.wanted != null && state.spec.topics && state.spec.questions?.kind === "number") {
        state.spec = { ...state.spec, questions: { kind: "number", n: state.wanted, by: "student" } };
        state.wanted = null;
    }
    // Per-topic numbers ("har topic se 5") given before the topics: the count once the topics are known.
    if (perPickToCount(state, ctx)) state.mixed = true;
    if (state.spec.split.length && JSON.stringify(before.split) !== JSON.stringify(state.spec.split)) state.splitOk = true;

    const notes: StepNotes = {
        touchedCount:
            JSON.stringify([before.questions, before.topics, before.time]) !== JSON.stringify([state.spec.questions, state.spec.topics, state.spec.time]),
        filtersChanged: filterKey(before) !== filterKey(state.spec),
        onlyFired: false,
    };

    // Filters: the totals already held first; then the counts under them, before any summary.
    if (notes.filtersChanged) state.spec = checkFacets(state.spec, ctx.facets, view.lines);
    if (hasFilters(state.spec)) {
        const key = filterKey(state.spec);
        if (!state.filtered || state.filtered.key !== key) {
            state.waiting = key;
            view.need = { key, filters: filtersOf(state.spec) };
            view.undo = !!state.undo;
            return view;
        }
        const held = heldOf(state, ctx);
        if (held === 0) {
            state.spec = dropEmptyFilters(state.spec, view.lines);
            state.filtered = null;
        }
    }
    state.waiting = null;

    // Clamps, said.
    const held = heldOf(state, ctx);
    const clamped = clampSpec(state.spec, { held, limits: ctx.limits, pace: ctx.pace }, notes.touchedCount);
    state.spec = clamped.spec;
    const clampSaid = clampLines(clamped.notes, state.spec, ctx);
    sayNotes(state, view, clampSaid, clamped.notes);
    const only = clamped.notes.find((n) => n.kind === "only");
    if (only && only.kind === "only") {
        notes.onlyFired = true;
        state.wanted = only.asked;
        // "Add all of …" when fewer than 5 exist, or fewer than half the number asked.
        if (only.n < 5 || only.n * 2 < only.asked) {
            for (const o of addAllOffers(state.spec, ctx, countIndex(state, ctx))) if (!view.extras.some((e) => e.kind === "add_all" && e.row.mkey === (o as { row: AskRowRef }).row.mkey)) view.extras.push(o);
        }
    }

    // "They are mixed": per-topic numbers, or per-subject numbers that will not reach "Your test" as
    // they are (the sections cannot hold them, or the count is no longer their sum). Said with the final count.
    const final = countOf(state.spec, held, ctx.limits.max_questions);
    const fits = splitFits(state.spec, ctx, held);
    if (state.spec.split.length && !fits && state.splitOk) state.mixed = true;
    state.splitOk = fits;
    if (state.mixed && final != null && final >= 1) {
        const line = C.splitMixed(final);
        if (!view.lines.includes(line)) sayNotes(state, view, [line]);
    }
    state.mixed = false;

    // The open question: answered, missed once (asked again), or missed twice (its default, said).
    let due = dueQuestions(state);
    const was = opts.wasOpen;
    if (was && was !== "exam") {
        if (due.includes(was) && !opts.swapped) {
            if (opts.message) {
                state.misses += 1;
                if (state.misses >= 2) {
                    takeDefault(state, was, ctx, view);
                    // The topics a default just gave: per-topic numbers given before them count now.
                    if (perPickToCount(state, ctx)) {
                        const after = clampSpec(state.spec, { held: heldOf(state, ctx), limits: ctx.limits, pace: ctx.pace });
                        state.spec = after.spec;
                        sayNotes(state, view, clampLines(after.notes, state.spec, ctx), after.notes);
                        const n = countOf(state.spec, heldOf(state, ctx), ctx.limits.max_questions);
                        if (n != null && n >= 1) sayNotes(state, view, [C.splitMixed(n)]);
                    }
                    due = dueQuestions(state);
                }
            }
        } else if (!due.includes(was)) {
            if (!state.closed.includes(was)) state.closed = [...state.closed, was];
        }
    }

    const next = due[0] ?? null;
    if (next !== state.open) state.misses = 0;
    state.open = next;

    if (next) {
        const { offers, note } = offersFor(next, state, ctx);
        state.offers = offers;
        const text =
            next === "exam"
                ? C.askExam
                : next === "topics"
                  ? C.askTopics
                  : next === "one_subject"
                    ? C.askOneSubject
                    : next === "which_one"
                      ? C.askWhichOne
                      : next === "unit"
                        ? C.askUnit(state.unit ?? 0)
                        : next === "hours_or_minutes"
                          ? C.askHoursOrMinutes(state.hours ?? 0)
                          : next === "size"
                            ? C.askSize
                            : next === "count"
                              ? C.askCount
                              : C.askTime;
        view.question = { id: next, text, offers, note, many: MANY.includes(next) };
        view.skip = !!state.spec.exam && !!state.spec.topics && next !== "exam";
    } else {
        state.offers = [];
        view.summary = summaryOf(state, ctx);
    }

    view.extras = capExtras(view.question, view.extras);
    view.undo = !!state.undo;
    return view;
}

/**
 * At most five answers in view (exam, topics, one subject excepted): extras give way first. (loose ends, L-2)
 * Exported for the one reply turn.ts puts together from several kept messages read again.
 */
export function capExtras(question: AskQuestionView | null, extras: AskOffer[]): AskOffer[] {
    if (question && !CAPPED_OUT.includes(question.id)) {
        const room = Math.max(0, ASK_ANSWERS_MAX - question.offers.length);
        return extras.slice(0, room);
    }
    if (!question) return extras.slice(0, ASK_ANSWERS_MAX);
    return extras;
}

/** Per-topic numbers set while no count is known and the topics are: they become the count (held to the limits). True when they did. */
function perPickToCount(state: AskTalkState, ctx: AskTalkContext): boolean {
    if (state.spec.per_pick == null || !state.spec.topics || state.spec.questions) return false;
    const n = perPickCount(state, state.spec.per_pick, ctx);
    if (n == null || n < 1) return false;
    apply(state, { questions: { kind: "number", n, by: "student" } }, ctx);
    return true;
}

function takeDefault(state: AskTalkState, id: AskQuestionId, ctx: AskTalkContext, view: AskTalkView) {
    const change = defaultChange(id, state, ctx);
    if (change) apply(state, change, ctx);
    if (id === "one_subject") shortTestCount(state, ctx);
    clearPending(state, id);
    if (!state.closed.includes(id)) state.closed = [...state.closed, id];
    state.misses = 0;
    // Re-clamp silently: a default is already within what the topics hold.
    state.spec = clampSpec(state.spec, { held: heldOf(state, ctx), limits: ctx.limits, pace: ctx.pace }, false).spec;
    if (!view.lines.includes(C.summaryDefaultTaken)) view.lines.push(C.summaryDefaultTaken);
}

/** The short test: 10 questions (fewer if the subject holds fewer) at the suggested time (plan 11.12). */
function shortTestCount(state: AskTalkState, ctx: AskTalkContext) {
    const held = heldOf(state, ctx);
    const n = Math.max(1, Math.min(QUICK_N, held ?? QUICK_N, ctx.limits.max_questions));
    state.spec = { ...state.spec, questions: { kind: "number", n, by: "student" } };
    if (state.spec.time?.by !== "student") state.spec = { ...state.spec, time: { kind: "suggested", value: null, by: "default" } };
    state.shortTest = false;
}

function summaryOf(state: AskTalkState, ctx: AskTalkContext): string | null {
    const s = state.spec;
    if (!s.exam || !s.topics) return null;
    const held = heldOf(state, ctx);
    // A test with nothing in it never gets a card (plan 11.4).
    if (held != null && held < 1) return null;
    const n = countOf(s, held, ctx.limits.max_questions);
    if (n == null || n < 1) return null;
    return C.summaryLine({ exam: s.exam.name, topics: topicsLabel(s), questions: n, minutes: minutesOf(s, n, ctx.pace, ctx.limits.max_minutes) });
}

// ── Inputs ──────────────────────────────────────────────────────────────────

/** One step of the conversation. Never throws; never touches the network. */
export function talk(prev: AskTalkState, input: AskTalkInput, ctx: AskTalkContext): { state: AskTalkState; view: AskTalkView } {
    const out = talkStep(prev, input, ctx);
    // (loose ends 2, M-3) What a tap is newer than lives only while messages are kept: nothing of it is left behind
    // (the short test lets go of them, a tap or a name hands them back with it, a new conversation starts with none).
    if (!out.state.kept && out.state.tappedOver) out.state.tappedOver = null;
    return out;
}

/**
 * (loose ends 3, N-1) The state with no question open: no open question, none of its answers, no miss of it. A
 * student answers only what is in view (the rule onEnding keeps at an exam ending): turn.ts asks for this when the
 * one reply of a run of kept messages is the distress reply alone, so a question another kept message opened, never
 * shown, is not answered by the "haan" or the number that follows, nor missed by a message nobody can read. What
 * waits (choose, unit, hours, wanted, the short test) stays: it makes its question due again, asked in view by the
 * next reply that asks anything. Pure: the same object back when nothing is open.
 */
export function askNothing(state: AskTalkState): AskTalkState {
    if (state.open == null && !state.offers.length && !state.misses) return state;
    return { ...state, open: null, offers: [], misses: 0 };
}

function talkStep(prev: AskTalkState, input: AskTalkInput, ctx: AskTalkContext): { state: AskTalkState; view: AskTalkView } {
    // (loose ends 2, M-7) The size notes are this step's own.
    const state: AskTalkState = { ...prev, sizeNotes: { questions: [], time: [], count: [] } };
    const view = emptyView(state);
    if (state.done && input.kind !== "undo") return { state, view: { ...view, canSend: false } };
    // The daily test limit met mid-chat: nothing to send, and no test to hand off (plan 18). (fix 8 S-1) The thread is
    // closed: no step takes anything back or asks anything again (an Undo, a late filter count), and no view offers
    // "Undo that" (emptyView, onReading's test-limit branch): it could only lead to buttons that do nothing.
    if (state.testLimit && (input.kind === "tap" || input.kind === "skip" || input.kind === "see" || input.kind === "undo" || input.kind === "filtered")) {
        return { state, view: { ...view, canSend: false } };
    }
    switch (input.kind) {
        case "reading":
            return {
                state,
                view: onReading(state, input.reading, input.text, input.ai ?? { kind: "phone" }, ctx, view, {
                    reread: !!input.reread,
                    underPhone: !!input.underPhone,
                    leave: input.reread && Array.isArray(input.leave) ? input.leave.filter((s) => TAPPED_SETTINGS.includes(s)) : [],
                }),
            };
        case "tap":
            return { state, view: onTap(state, input.offers ?? [], ctx, view) };
        case "filtered": {
            if (!input.index) return { state, view };
            // A late answer for filters (or an exam) no longer set is dropped: it never replaces the counts in use.
            if (input.key !== filterKey(state.spec)) return { state, view: { ...view, undo: !!state.undo } };
            state.filtered = { key: input.key, index: input.index };
            const before = state.spec;
            return { state, view: settle(state, before, ctx, view, { message: false, wasOpen: null }) };
        }
        case "undo": {
            if (!state.undo) return { state, view };
            const back = state.undo;
            const examNow = state.spec.exam?.category ?? null;
            const keptNow = state.kept;
            Object.assign(state, back);
            // (final review) Back before the exam's tap or name: its kept messages come back with "Which exam?".
            // Back to a point older than what is kept now: that stays kept (never lost to an Undo of another step),
            // after the messages that come back with it (final review 2: "What you typed is kept." stays true).
            // (loose ends 2, M-6) Added by keepAlso's rule, so an Undo never gets round L-4: a filler adds nothing
            // to a list, and the same message straight after is one entry with the stricter flags of the two.
            for (const k of keptNow ?? []) if (!state.kept?.includes(k)) state.kept = keepAlso(state.kept, k);
            state.undo = null;
            state.done = false;
            const v = settle(state, state.spec, ctx, emptyView(state), { message: false, wasOpen: null });
            // Back across an exam change: the hub's exam follows it, as for a tap (ctx: examFor).
            if (state.spec.exam && state.spec.exam.category !== examNow) v.examTap = state.spec.exam;
            return { state, view: v };
        }
        case "skip":
        case "see":
            return { state, view: onHandoff(state, input.kind, ctx, view) };
    }
    return { state, view };
}

function onHandoff(state: AskTalkState, kind: "skip" | "see", ctx: AskTalkContext, view: AskTalkView): AskTalkView {
    // (final review) A kept message waits for its exam: nothing is handed off before it is read.
    if (!ctx.index || !state.spec.exam || !state.spec.topics || state.waiting || state.kept) return { ...view, undo: !!state.undo };
    const due = dueQuestions(state);
    if (kind === "see" && due.length) return { ...view, undo: !!state.undo };
    let spec = state.spec;
    if (kind === "skip") {
        // A part still waiting takes its own default first, so a number the student typed is never
        // lost to the 25: "Which one?" every row offered, a bare number as questions, "time 2" as hours.
        const work: AskTalkState = { ...state };
        for (const id of due) if (id === "which_one" || id === "unit" || id === "hours_or_minutes") takeDefaultQuiet(work, id, ctx);
        spec = work.spec;
        // What is missing, filled as the defaults: 25 questions (fewer), the suggested time.
        const held = heldOf(work, ctx);
        if (!spec.questions) spec = { ...spec, questions: { kind: "number", n: Math.max(1, defaultCount(held, ctx.limits.max_questions)), by: "default" } };
        if (!spec.time) spec = { ...spec, time: { kind: "suggested", value: null, by: "default" } };
    }
    const handoff = makeHandoffSpec({
        spec,
        index: ctx.index,
        filtered: countIndex(state, ctx),
        limits: ctx.limits,
        pace: ctx.pace,
        ai: state.ai,
    });
    // A test with nothing in it is never handed off.
    if (!handoff) return { ...view, undo: !!state.undo };
    state.spec = spec;
    state.done = true;
    tallyAdd(state, "phone:handoff");
    return { ...view, handoff, canSend: false, undo: !!state.undo };
}

function endingOf(reading: AskReading, state: AskTalkState): AskEnding | null {
    if (reading.ending) return reading.ending;
    if (reading.intent === "distress" || reading.intent === "stress" || reading.intent === "off_topic") return reading.intent;
    // "Which exam?" is open: nothing but an exam settles it (contract 7.4) — also when it is open over a settled
    // exam because a message is kept (final review): the message waits for the exam to be tapped or named.
    if ((!state.spec.exam || state.kept) && !reading.change?.exam) return "exam_unsettled";
    return null;
}

/** A message that adds nothing to a kept one: only fillers or "yes" ("ok", "haan"), or no word at all. */
function saysNothing(text: string): boolean {
    const t = tidy(text ?? "");
    return onlyFillers(t) || t.tokens.every((x) => x.kind === "punct");
}

/** The kept messages with this one after them (at most ASK_KEPT_MAX: the first, then the newest). */
function keptWith(prior: AskKept[] | null, entry: AskKept): AskKept[] {
    const list = [...(prior ?? []), entry];
    return list.length > ASK_KEPT_MAX ? [list[0], ...list.slice(list.length - (ASK_KEPT_MAX - 1))] : list;
}

/** A message that names an exam and says something more ("jee main 15 min"): read again after the kept ones. */
function saysMoreThanExam(reading: AskReading): boolean {
    const rest: AskChange = { ...(reading.change ?? {}) };
    delete rest.exam;
    return (
        !isEmptyChange(rest) ||
        !!reading.choose ||
        reading.bare_number != null ||
        reading.small_time != null ||
        (reading.leftover ?? []).length > 0 ||
        (reading.unsupported ?? []).length > 0 ||
        (reading.not_found ?? []).length > 0
    );
}

/**
 * Hand the kept messages back to be read again against the exam just tapped or named. (loose ends 2, M-3) Each
 * carries the settings an answer tapped after it was typed set (`over`): its reading's word on them is left out.
 */
function handBack(view: AskTalkView, list: AskKept[], over: AskTappedOver | null) {
    view.rereads = list.map((k) => {
        const leave = TAPPED_SETTINGS.filter((s) => over?.[s]?.includes(k));
        return leave.length ? { ...k, leave } : { ...k };
    });
    view.reread = list[0]?.text ?? null;
}

/** (loose ends 2, M-3) The change without the settings a newer tap set (judged "understood" before this, as read). */
function leaveOut(change: AskChange, leave: AskTappedSetting[]): AskChange {
    if (!leave.length) return change;
    const out: AskChange = { ...change };
    for (const s of leave) delete out[s];
    return out;
}

/**
 * (review 2, R2) The library exam an ending settles: the one the message names,
 * under a cannot-do, off-topic or stress ending, so the exam the student named
 * is never asked for again. Never under distress (it settles nothing and shows
 * nothing but its line) or personal details (that message never enters the
 * thread); the two exam endings keep the message instead.
 */
function endingExam(reading: AskReading, ending: AskEnding): AskExamRef | null {
    const settles = ending === "off_topic" || ending === "stress" || ending.startsWith("unsupported:");
    return settles && reading.change?.exam?.category ? reading.change.exam : null;
}

function onEnding(
    state: AskTalkState,
    ending: AskEnding,
    reading: AskReading,
    phoneOnly: boolean,
    ctx: AskTalkContext,
    view: AskTalkView,
    keep: { prior: AskKept[] | null; entry: AskKept; undoPoint: Snapshot; reread: boolean },
): AskTalkView {
    view.ending = ending;
    // What was kept stays kept (an exam ending below adds this message to it), unless an exam is settled here.
    state.kept = keep.prior;
    // (review 2, R2) The exam the message names is settled; nothing else of the message is applied. The
    // question that was open belonged to no exam or to the old one: it is closed (nothing is asked here).
    const named = endingExam(reading, ending);
    if (named && (named.category !== state.spec.exam?.category || keep.prior)) {
        const undoPoint = keep.undoPoint;
        const examBefore = state.spec.exam?.category ?? null;
        apply(state, { exam: named }, ctx);
        if (examBefore && examBefore !== named.category) resetForExam(state);
        state.open = null;
        state.offers = [];
        // (final review) "Which exam?" answered: the kept messages are read against it next, one step with this.
        if (keep.prior) {
            state.kept = null;
            handBack(view, keep.prior, state.tappedOver);
        }
        if (!keep.reread) state.undo = changedSince(undoPoint, state) || keep.prior ? undoPoint : state.undo;
    }
    view.undo = !!state.undo;
    const byPhone = phoneOnly && reading.by === "phone";
    const example = state.spec.exam ? exampleOf(ctx) : null;
    const examAgain = () => {
        if (!state.spec.exam || state.kept) {
            state.open = "exam";
            state.offers = examOffers(ctx);
            view.question = examQuestion(ctx, null);
        }
    };
    if (ending === "distress") {
        // One kind line with a helpline; nothing about tests, no question (plan 11.12): not even "Undo that".
        view.lines.push(C.endingDistress);
        view.undo = false;
        if (byPhone) tallyAdd(state, "phone:distress");
        return view;
    }
    if (ending === "personal") {
        view.lines.push(C.endingPersonal(example));
        if (byPhone) tallyAdd(state, "phone:personal");
        examAgain();
        return view;
    }
    if (ending === "stress") {
        view.lines.push(C.endingStress);
        view.extras.push({ kind: "short_test" });
        if (byPhone) tallyAdd(state, "phone:stress");
        return view;
    }
    if (ending === "off_topic") {
        view.lines.push(C.endingOffTopic(example));
        if (byPhone) tallyAdd(state, "phone:off_topic");
        examAgain();
        return view;
    }
    if (ending.startsWith("unsupported:")) {
        const first = ending.slice("unsupported:".length) as AskUnsupported;
        const codes = [first, ...(reading.unsupported ?? [])];
        cannotDoLines(codes, view, ctx);
        if (byPhone) for (const c of ASK_UNSUPPORTED.filter((x) => codes.includes(x))) if (c !== "other") tallyAdd(state, `phone:unsupported:${c}` as AskPhoneKey);
        examAgain();
        if (view.question) view.question = { ...view.question, text: C.askExam };
        return view;
    }
    if (ending.startsWith("exam_missing:")) {
        const id = ending.slice("exam_missing:".length);
        const name = id === "other" ? null : C_EXAM_NAMES[id] ?? null;
        view.lines.push(C.endingExamMissing(name));
        view.question = examQuestion(ctx, null);
        state.kept = keepAlso(keep.prior, keep.entry);
        // The exams are the question in view now (also with an exam settled): a "haan" that follows
        // never answers the question shown before them.
        state.open = "exam";
        state.offers = examOffers(ctx);
        if (byPhone && id !== "other") tallyAdd(state, `phone:exam_missing:${id}` as AskPhoneKey);
        return view;
    }
    // exam_unsettled
    view.lines.push(C.endingExamUnsettled);
    view.question = examQuestion(ctx, null);
    state.kept = keepAlso(keep.prior, keep.entry);
    state.open = "exam";
    state.offers = examOffers(ctx);
    return view;
}

/**
 * (final review) A message of an exam ending is kept with what was kept before, never in its place: "ok" or
 * "haan" after a kept request adds nothing to it; "15 min" is read after it.
 */
function keepAlso(prior: AskKept[] | null, entry: AskKept): AskKept[] {
    if (prior && saysNothing(entry.text)) return prior;
    // (loose ends, L-4) The same message sent again straight after (read as the filler check reads it) is one
    // request: kept once, so it is read, counted and sent once. The copy that stays takes the stricter flags of
    // the two (the line shown at Send is final for that message). A copy with another message between is kept.
    const lastKept = prior?.[prior.length - 1];
    if (prior && lastKept && sameText(lastKept.text, entry.text)) {
        return [...prior.slice(0, -1), { ...lastKept, aiRead: lastKept.aiRead || entry.aiRead, underPhone: lastKept.underPhone || entry.underPhone }];
    }
    return keptWith(prior, entry);
}

/** (loose ends, L-4) Two messages that read the same: equal once tidied (lower case, spaces collapsed, as saysNothing reads). */
function sameText(a: string, b: string): boolean {
    return tidy(a ?? "").text === tidy(b ?? "").text;
}

const C_EXAM_NAMES = ASK_KNOWN_EXAM_NAMES as Record<string, string>;

/** "yes" / "any" / "all" / a unit word, settled against the open question's own answers (contract 7.4). */
function settleReply(reply: AskFixedReply, state: AskTalkState, ctx: AskTalkContext): AskChange | "default" | null {
    const open = state.open;
    if (!open || open === "exam") return null;
    const offers = state.offers ?? [];
    switch (reply) {
        case "yes":
            return offers.length ? offerChange(offers[0], state, ctx, open) : null;
        case "any":
            return "default";
        case "all":
            if (open === "topics" || open === "one_subject") return { topics: { change: "replace", all: true, rows: [], except: [] } };
            if (open === "which_one") return defaultChange("which_one", state, ctx);
            if (open === "size" || open === "count") return { questions: { kind: "all", by: "student" } };
            return null;
        case "questions":
        case "minutes":
        case "hours": {
            if (open !== "unit" && open !== "hours_or_minutes") return null;
            const hit = offers.find((o) => (o.kind === "unit" || o.kind === "hours_or_minutes") && o.unit === reply);
            return hit ? offerChange(hit, state, ctx, open) : null;
        }
    }
    return null;
}

function onReading(
    state: AskTalkState,
    reading: AskReading,
    text: string,
    ai: AskAiOutcome,
    ctx: AskTalkContext,
    view: AskTalkView,
    opts: { reread: boolean; underPhone: boolean; leave: AskTappedSetting[] },
): AskTalkView {
    if (state.testLimit) return { ...view, canSend: false };
    const phoneOnly = ai.kind !== "read";
    if (ai.kind === "read") state.ai = true;
    // The Undo point holds what is kept (final review): one Undo after the exam is tapped or named brings it back.
    const undoPoint = snapshot(state);
    const ending = endingOf(reading, state);
    const prior = state.kept;
    state.kept = null;
    /** This message, as it would be kept. */
    const entry: AskKept = { text, aiRead: ai.kind === "read", underPhone: opts.underPhone };

    if (ending) {
        if (ai.kind === "held_back") tallyAdd(state, "phone:held_back");
        return onEnding(state, ending, reading, phoneOnly, ctx, view, { prior, entry, undoPoint, reread: opts.reread });
    }

    // (final review) "Which exam?" answered by typing an exam while messages are kept: the exam is settled and the
    // kept messages are read against it first, then this one if it says more than the exam ("jee main 15 min").
    if (prior && reading.change?.exam) {
        const named = reading.change.exam;
        const examBefore = state.spec.exam?.category ?? null;
        apply(state, { exam: named }, ctx);
        if (examBefore && examBefore !== named.category) resetForExam(state);
        state.open = null;
        state.offers = [];
        if (!opts.reread) state.undo = undoPoint;
        const more = saysMoreThanExam(reading);
        // (fix 8, P-2) Never through the cap of what is kept (decision 82): this message is not kept, it is read
        // after the kept ones (at most five), so a run is at most six and no kept message is pushed out by it.
        handBack(view, more ? [...prior, entry] : prior, state.tappedOver);
        // Counted as any message; one read again is counted when it is read.
        if (!more && ai.kind === "phone") tallyAdd(state, "phone:phone_only");
        if (!more && ai.kind === "held_back") tallyAdd(state, "phone:held_back");
        view.undo = !!state.undo;
        return view;
    }

    const before = state.spec;
    // A kept message read again answers nothing that was asked after it was typed: no miss, no default.
    const wasOpen = opts.reread ? null : state.open;
    const example = exampleOf(ctx);
    const change = cleanChange(reading.change ?? {}, ctx);
    // A fixed reply, settled against the open question's own answers (null: it does not fit, a miss).
    const settled = reading.reply ? settleReply(reading.reply, state, ctx) : null;
    const understood =
        !isEmptyChange(change) || !!reading.choose || reading.bare_number != null || reading.small_time != null || settled != null;

    // Plan 18 first: what happened to the AI call.
    failureLines(state, ai, understood, example, view);
    if (state.testLimit) return { ...view, canSend: false, undo: false };

    // A fixed reply to the open question.
    let swapped = false;
    if (settled === "default" && state.open) takeDefaultQuiet(state, state.open, ctx);
    else if (settled && settled !== "default") {
        const open = state.open;
        apply(state, settled, ctx);
        if (open) clearPending(state, open);
        // "haan" / "sab" to the short test's subject: the short test all the same (plan 11.12).
        if (open === "one_subject" && state.spec.topics) shortTestCount(state, ctx);
    }

    // "Which one?" answered by typing one of its rows: the same as tapping it (added to what is picked).
    if (wasOpen === "which_one" && state.choose && change.topics && !change.topics.all && change.topics.change !== "remove") {
        const offered = new Set(state.choose.rows.map((r) => r.mkey));
        const rows = change.topics.rows;
        if (rows.some((r) => offered.has(r.mkey))) {
            if (state.spec.topics && change.topics.change === "replace" && rows.every((r) => offered.has(r.mkey))) {
                change.topics = { ...change.topics, change: "add" };
            }
            state.choose = null;
        }
    }

    // The change itself; per-subject and per-topic numbers become the count. (loose ends 2, M-3) Less what an
    // answer tapped after this kept message was typed set: the student's newest word wins.
    const examBefore = state.spec.exam?.category ?? null;
    apply(state, leaveOut(change, opts.leave), ctx);
    if (examBefore && state.spec.exam && state.spec.exam.category !== examBefore) resetForExam(state);
    if (wasOpen === "one_subject" && change.topics && state.spec.topics) {
        // The subject typed instead of tapped: the short test all the same, unless a number was typed too.
        if (change.questions) state.shortTest = false;
        else shortTestCount(state, ctx);
    }
    if (change.questions || change.time) state.unit = null;
    if (change.time) state.hours = null;
    // (Whether the split reaches "Your test" as it is, and the "They are mixed" line, are settled
    // with the final count: settle.)
    if (change.split && change.split.length && !change.questions) {
        const sum = state.spec.split.reduce((t, p) => t + p.questions, 0);
        if (sum > 0) apply(state, { questions: { kind: "number", n: sum, by: "student" } }, ctx);
    }
    if (change.per_pick != null) {
        // The builder has no per-topic numbers: the line is due either way (with a typed total, the total stands).
        state.mixed = true;
        const n = change.questions ? null : perPickCount(state, change.per_pick, ctx);
        if (n != null && n > 0) apply(state, { questions: { kind: "number", n, by: "student" } }, ctx);
    }

    // Waiting parts: which one, a bare number's unit, hours or minutes.
    if (reading.choose) {
        const rows = rowsIn(reading.choose.rows, ctx);
        if (rows.length >= 2) {
            const next = { phrase: reading.choose.phrase, rows: rows.slice(0, 4) };
            // A new "Which one?" in place of the open one is a new question, not a miss of the old.
            if (state.open === "which_one" && JSON.stringify(next.rows) !== JSON.stringify(state.choose?.rows ?? null)) {
                swapped = true;
                state.misses = 0;
            }
            state.choose = next;
        }
        else if (rows.length === 1) apply(state, { topics: { change: state.spec.topics ? "add" : "replace", all: false, rows, except: [] } }, ctx);
    }
    if (reading.bare_number != null && reading.bare_number > 0) {
        // With "unit" open a new bare number swaps the number held (not a miss). (final review) The same number
        // again changes nothing: a miss, so the second takes the default (rule 1: never asked forever).
        if (state.open === "unit") swapped = reading.bare_number !== state.unit;
        state.unit = reading.bare_number;
    }
    if (reading.small_time != null && reading.small_time > 0) state.hours = reading.small_time;

    // What could not be set, found or understood.
    cannotDoLines(reading.unsupported ?? [], view, ctx);
    for (const phrase of reading.not_found ?? []) view.lines.push(C.notFound(phrase, state.spec.exam?.name ?? ""));
    const leftover = phoneOnly ? (reading.leftover ?? []) : [];
    // (integration) One line for all of them: a long sentence is not answered with a line per word.
    if (leftover.length) view.lines.push(C.notUnderstoodAll(leftover));
    const didNothing =
        isEmptyChange(change) &&
        !reading.choose &&
        reading.bare_number == null &&
        reading.small_time == null &&
        // A fixed reply that fits no answer of the open question adds nothing (plan 11.14).
        settled == null &&
        !(reading.unsupported ?? []).length &&
        !(reading.not_found ?? []).length &&
        leftover.length === 0;
    // (integration) A bare request ("ek test banao", "make a test": every word a filler) sent while nothing but
    // the exam is known and no question is open was understood — a test is wanted, nothing said about it yet:
    // the next question alone follows, with no "not understood" line. Only when the phone read it, Gemini did
    // not say "unclear" and no word was left over; a miss of an open question keeps the two lines.
    const bareRequest =
        didNothing &&
        reading.by === "phone" &&
        reading.intent !== "unclear" &&
        !(reading.leftover ?? []).length &&
        wasOpen == null &&
        onlyExamKnown(before) &&
        // (review 2b) And every word of it is a filler: "?", "nahi", "kam se kam", "sawal no 4" read to nothing
        // too, but they are not requests — they keep "Could not understand that."
        onlyFillers(tidy(text ?? ""));
    // (loose ends 2, M-4) The reply already says what of THIS message cannot be done or was not found: it was
    // understood, so "Could not understand that." and "Type like this" are not added, whatever the intent (a
    // merged reading is "unclear" when Gemini said so or its reply carried nothing, and keeps the phone's codes).
    const saidWhy = (reading.unsupported ?? []).length > 0 || (reading.not_found ?? []).length > 0;
    if ((reading.intent === "unclear" || didNothing) && !bareRequest && !saidWhy) {
        if (!leftover.length) view.lines.push(C.notUnderstood(null));
        const again = C.typeLike(example);
        if (again) view.lines.push(again);
    }

    // The phone's own counts.
    if (phoneOnly) {
        for (const c of ASK_UNSUPPORTED.filter((x) => (reading.unsupported ?? []).includes(x))) if (c !== "other") tallyAdd(state, `phone:unsupported:${c}` as AskPhoneKey);
        if ((reading.leftover ?? []).length) tallyAdd(state, "phone:not_understood");
        else if (ai.kind === "phone") tallyAdd(state, "phone:phone_only");
    }
    if (ai.kind === "held_back") tallyAdd(state, "phone:held_back");

    const out = settle(state, before, ctx, view, { message: true, wasOpen, swapped });
    // Decided after settle: a second miss takes its default there, and "Undo that" takes back that
    // default, never the change before it (one step). A kept message read again is one step with the exam's
    // tap or name (final review): the Undo point taken there stands.
    if (!opts.reread && changedSince(undoPoint, state)) state.undo = undoPoint;
    out.undo = !!state.undo;
    return out;
}

/** (integration) The spec holds nothing but (at most) the exam. */
function onlyExamKnown(spec: AskSpec): boolean {
    return (
        spec.topics == null &&
        !spec.split.length &&
        spec.per_pick == null &&
        spec.questions == null &&
        spec.time == null &&
        spec.mode == null &&
        spec.history == null &&
        spec.paper_type == null &&
        !spec.years.length &&
        spec.answer_type == null
    );
}

/** Another exam: what belonged to the old exam's tree and questions goes (spec.ts already cleared its topics). */
function resetForExam(state: AskTalkState) {
    state.choose = null;
    state.filtered = null;
    state.waiting = null;
    state.closed = [];
    state.misses = 0;
    state.unit = null;
    state.hours = null;
    state.wanted = null;
}

/** A default taken because the student said "any" (no "not answered" line: they answered). */
function takeDefaultQuiet(state: AskTalkState, id: AskQuestionId, ctx: AskTalkContext) {
    const change = defaultChange(id, state, ctx);
    if (change) apply(state, change, ctx);
    if (id === "one_subject") shortTestCount(state, ctx);
    clearPending(state, id);
}

function onTap(state: AskTalkState, offers: AskOffer[], ctx: AskTalkContext, view: AskTalkView): AskTalkView {
    if (!offers.length) return { ...view, undo: !!state.undo };
    const before = state.spec;
    const wasOpen = state.open;
    const undoPoint = snapshot(state);
    const first = offers[0];

    if (first.kind === "exam") {
        const exam = ctx.exams.find((e) => e.category === first.category);
        if (!exam) return { ...view, undo: !!state.undo };
        const other = !state.spec.exam || state.spec.exam.category !== exam.category;
        apply(state, { exam }, ctx);
        if (other) resetForExam(state);
        view.examTap = exam;
        if (!sameSpec(before, state.spec)) state.undo = undoPoint;
        if (state.kept != null) {
            // The kept messages are read again against this exam: the caller reads each and sends the readings
            // (reread: true). (final review) The tap and those readings are one step: "Undo that" goes back to
            // "Which exam?" with the messages still kept, also when the exam tapped was the one settled.
            handBack(view, state.kept, state.tappedOver);
            state.kept = null;
            state.open = null;
            state.offers = [];
            state.undo = undoPoint;
            view.undo = true;
            return view;
        }
        if (!state.shortTest && !state.spec.topics) {
            view.opening = exam;
            state.open = null;
            state.offers = [];
            view.undo = !!state.undo;
            return view;
        }
        return settle(state, before, ctx, view, { message: false, wasOpen: null });
    }

    // With no exam settled (an undo took it back), an older answer about topics or sizes belongs to
    // no exam's tree: nothing is set, and "Which exam?" stays.
    if (!state.spec.exam && first.kind !== "short_test" && first.kind !== "practice_mode" && first.kind !== "not_seen") {
        return settle(state, before, ctx, view, { message: false, wasOpen: null });
    }

    if (first.kind === "short_test") {
        // (loose ends, L-1) The short test is the student's newest and complete choice: it lets go of the kept
        // messages, so none of them is read into it later ("50 questions" never turns up in a short, calm test).
        // With an exam settled it goes on at once; with none, "Which exam?" as always. The Undo point holds them.
        state.kept = null;
        state.shortTest = true;
        state.undo = undoPoint;
        return settle(state, before, ctx, view, { message: false, wasOpen: null });
    }

    if (first.kind === "add_all") {
        // The subject added, the number put back to what was asked (within the limits); a typed total time stays.
        apply(state, { topics: { change: "add", all: false, rows: [first.row], except: [] } }, ctx);
        if (state.wanted != null) apply(state, { questions: { kind: "number", n: state.wanted, by: "student" } }, ctx);
        state.wanted = null;
        state.undo = undoPoint;
        return settle(state, before, ctx, view, { message: false, wasOpen });
    }

    // (loose ends 2, M-3) "Use Practice mode" / "Only questions not seen before" tapped while messages are kept: the
    // tap is newer than each of them, so what they say about that setting is left out when they are read again.
    if (state.kept) {
        for (const o of offers) {
            const setting: AskTappedSetting | null = o.kind === "practice_mode" ? "mode" : o.kind === "not_seen" ? "history" : null;
            if (setting) state.tappedOver = { ...(state.tappedOver ?? {}), [setting]: [...state.kept] };
        }
    }

    const open = state.open;
    const topicTap = first.kind === "subject" || first.kind === "row" || first.kind === "everything";
    // Several ticked: topics (or rows) together; Everything wins.
    if (offers.some((o) => o.kind === "everything")) {
        apply(state, { topics: { change: "replace", all: true, rows: [], except: [] } }, ctx);
        // Everything holds whatever "Which one?" offered.
        state.choose = null;
    } else if (offers.every((o) => o.kind === "subject" || o.kind === "row")) {
        const rows = rowsIn(offers.map((o) => (o as { row: AskRowRef }).row), ctx);
        const replace = !state.spec.topics || open === "topics" || open === "one_subject";
        apply(state, { topics: { change: replace ? "replace" : "add", all: false, rows, except: [] } }, ctx);
    } else {
        for (const o of offers) {
            const change = offerChange(o, state, ctx, open);
            if (change) apply(state, change, ctx);
        }
    }
    // Each answer clears only what its own question was waiting on: an answer of an older question
    // tapped later never drops the part the open question waits for.
    const shown = new Set(state.offers.map((o) => JSON.stringify(o)));
    const answersOpen = !!open && offers.every((o) => shown.has(JSON.stringify(o)));
    if (open === "one_subject" && answersOpen && topicTap && state.spec.topics) shortTestCount(state, ctx);
    if (open && answersOpen) clearPending(state, open);
    else if (first.kind === "row" && state.choose && offers.some((o) => o.kind === "row" && state.choose?.rows.some((r) => r.mkey === o.row.mkey))) state.choose = null;

    if (!sameSpec(before, state.spec) || JSON.stringify(undoPoint) !== JSON.stringify(snapshot(state))) state.undo = undoPoint;
    return settle(state, before, ctx, view, { message: false, wasOpen });
}
