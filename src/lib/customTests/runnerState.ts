/**
 * runnerState.ts — the runner's state for both modes (docs/custom-tests-ux.md
 * 3.12–3.14, 4.13), as plain functions over one object so node tests can sit
 * a whole test without a browser.
 *
 * It mirrors the mock simulator wherever the student would notice a
 * difference (src/pages/ExamSimulator.tsx, src/lib/examNavigation.js):
 *   - answers are stored in the simulator's shapes — an option-index string
 *     for single choice, an array of them for multiple choice, a string for
 *     numeric and text;
 *   - "answered" is examNavigation's hasAnswer, the same test the simulator's
 *     Clear button, section tabs and submit dialog use;
 *   - the palette colour: marked first, then answered, then visited;
 *   - a question is marked visited when the student LEAVES it, and its time
 *     is the floor of whole seconds on it, added each time they leave.
 *
 * Saving follows src/services/examProgress.ts: changes queue up per question
 * and only an acknowledged entry leaves the queue, so a dropped save is
 * simply sent again. The server's clock is the only clock (contract 3.4): the
 * runner keeps an offset to it and never a deadline of its own.
 *
 * Pure: no React, no Supabase.
 */
import type {
    CtAnswer,
    CtAnswers,
    CtChecked,
    CtClock,
    CtJson,
    CtMode,
    CtQuestion,
    CtStartPayload,
    CtTimingKind,
} from "./types";
import type { CtStorage } from "./draft";
import { hasAnswer } from "@/lib/examNavigation.js";

/** The server takes at most this many entries in one patch (contract 3.3). */
export const PATCH_MAX = 300;
export const RUNNER_STORAGE_PREFIX = "ct-att-";

/** What a save sends for one question: the four keys a browser may write. */
export type CtPatchEntry = { a: CtJson | null; t: number; m: boolean; v: boolean };
export type CtPatch = Record<string, CtPatchEntry>;

export type CtRunnerSection = { name: string; seconds: number | null; questions: CtQuestion[] };

export type CtPosition = { section: number; index: number };

export type CtRunnerState = {
    attemptId: string;
    mode: CtMode;
    timing: CtTimingKind;
    sections: CtRunnerSection[];
    answers: CtAnswers;
    /** Changes not yet acknowledged, by question, each with the change number that made it. */
    pending: Record<string, number>;
    /** The last change number handed out. */
    rev: number;
    /** The batch on its way: question → the change number it carried. */
    inFlight: Record<string, number> | null;
    current: CtPosition;
    /** The section the server's clock is in (sectional timing). */
    sectionIndex: number;
    /** server time − client time, in ms. */
    offsetMs: number;
    deadlineAt: string | null;
    sectionDeadlineAt: string | null;
    /** Client ms the current question was shown at. */
    enteredAt: number;
    /** Practice checks in progress or failed. */
    checks: Record<string, "checking" | "failed">;
};

// ── Starting and resuming ────────────────────────────────────────────────────

/** What the phone keeps of a sitting under ct-att-<attemptId>. */
export type CtSavedRunner = { pending: CtPatch; current: CtPosition };

function offsetFrom(serverNow: string | null | undefined, clientNow: number): number {
    const server = Date.parse(serverNow ?? "");
    return Number.isFinite(server) ? server - clientNow : 0;
}

function validPosition(sections: CtRunnerSection[], pos: CtPosition | null | undefined): boolean {
    return !!pos && !!sections[pos.section] && pos.index >= 0 && pos.index < sections[pos.section].questions.length;
}

/**
 * The runner from `custom_test_start`, with anything the phone had not got
 * acknowledged sent again on top (UX 4.13 Resume). A question checked on the
 * server keeps the server's answer: a check cannot be undone from the phone.
 */
export function initRunner(payload: CtStartPayload, saved: CtSavedRunner | null, clientNow: number): CtRunnerState {
    const attempt = payload.attempt;
    const sections: CtRunnerSection[] = (payload.sections ?? []).map((s) => ({
        name: s.name,
        seconds: s.seconds,
        questions: s.questions ?? [],
    }));
    const known = new Set(sections.flatMap((s) => s.questions.map((q) => q.id)));
    const answers: CtAnswers = { ...(payload.answers ?? {}) };
    const pending: Record<string, number> = {};
    let rev = 0;
    for (const [id, entry] of Object.entries(saved?.pending ?? {})) {
        if (!known.has(id) || answers[id]?.x) continue;
        answers[id] = { ...answers[id], a: entry.a, t: Math.max(entry.t ?? 0, answers[id]?.t ?? 0), m: entry.m, v: entry.v };
        pending[id] = ++rev;
    }
    const sectionIndex = attempt.section_index ?? 0;
    const sectional = attempt.timing === "sections";
    let current: CtPosition = { section: sectional ? sectionIndex : 0, index: 0 };
    if (validPosition(sections, saved?.current) && (!sectional || saved.current.section === sectionIndex)) current = saved.current;
    if (!sections[current.section]) current = { section: 0, index: 0 };

    return {
        attemptId: attempt.id,
        mode: attempt.mode,
        timing: attempt.timing,
        sections,
        answers,
        pending,
        rev,
        inFlight: null,
        current,
        sectionIndex,
        offsetMs: offsetFrom(attempt.server_now, clientNow),
        deadlineAt: attempt.deadline_at,
        sectionDeadlineAt: attempt.section_deadline_at,
        enteredAt: clientNow,
        checks: {},
    };
}

/**
 * A reply that carries the clock (start, save, next section): the offset is
 * taken again, and with sectional timing the server may have moved on while
 * the student was away — `movedOn` says the section screen is due.
 */
export function applyClock(state: CtRunnerState, clock: CtClock, clientNow: number): { state: CtRunnerState; movedOn: boolean } {
    const sectionIndex = clock.section_index ?? state.sectionIndex;
    return {
        state: {
            ...state,
            offsetMs: offsetFrom(clock.server_now, clientNow),
            deadlineAt: clock.deadline_at ?? state.deadlineAt,
            sectionDeadlineAt: clock.section_deadline_at,
            sectionIndex,
        },
        movedOn: state.timing === "sections" && sectionIndex > state.sectionIndex,
    };
}

/** The deadline the timer counts to: the test's, the section's, or none. */
export function activeDeadline(state: CtRunnerState): string | null {
    if (state.timing === "total") return state.deadlineAt;
    if (state.timing === "sections") return state.sectionDeadlineAt;
    return null;
}

/** Whole seconds left on the server's clock; null without a timer. */
export function remainingSeconds(state: CtRunnerState, clientNow: number, deadline: string | null = activeDeadline(state)): number | null {
    if (!deadline) return null;
    const end = Date.parse(deadline);
    if (!Number.isFinite(end)) return null;
    return Math.max(0, Math.ceil((end - (clientNow + state.offsetMs)) / 1000));
}

// ── Where the student may go ─────────────────────────────────────────────────

/** With sectional timing a finished section is locked and a later one waits. */
export function sectionAccess(state: CtRunnerState, section: number): "open" | "done" | "later" {
    if (state.timing !== "sections") return "open";
    if (section < state.sectionIndex) return "done";
    if (section > state.sectionIndex) return "later";
    return "open";
}

export function questionAt(state: CtRunnerState, pos: CtPosition = state.current): CtQuestion | null {
    return state.sections[pos.section]?.questions[pos.index] ?? null;
}

/** "Q 13 of 25": the question's number across the whole test. */
export function questionNumber(state: CtRunnerState, pos: CtPosition = state.current): number {
    let n = 0;
    for (let s = 0; s < pos.section; s++) n += state.sections[s]?.questions.length ?? 0;
    return n + pos.index + 1;
}

export function totalQuestions(state: CtRunnerState): number {
    return state.sections.reduce((t, s) => t + s.questions.length, 0);
}

function findQuestion(state: CtRunnerState, id: string): CtPosition | null {
    for (let s = 0; s < state.sections.length; s++) {
        const i = state.sections[s].questions.findIndex((q) => q.id === id);
        if (i >= 0) return { section: s, index: i };
    }
    return null;
}

/** May this answer still change? Not after a check, during one, or in a locked section. */
export function canAnswer(state: CtRunnerState, id: string): boolean {
    const pos = findQuestion(state, id);
    if (!pos || sectionAccess(state, pos.section) !== "open") return false;
    return !state.answers[id]?.x && state.checks[id] !== "checking";
}

// ── Changes and the save queue ───────────────────────────────────────────────

function enqueue(state: CtRunnerState, id: string): CtRunnerState {
    if (state.answers[id]?.x) return state;
    const rev = state.rev + 1;
    return { ...state, rev, pending: { ...state.pending, [id]: rev } };
}

function patchAnswer(state: CtRunnerState, id: string, patch: Partial<CtAnswer>): CtRunnerState {
    return enqueue({ ...state, answers: { ...state.answers, [id]: { ...state.answers[id], ...patch } } }, id);
}

/**
 * A failed check was about the answer that was sent. Once the answer changes
 * or is cleared that failure says nothing, and leaving it would show "Couldn't
 * check" beside an answer nobody tried to check (or beside nothing at all).
 */
function dropFailedCheck(state: CtRunnerState, id: string): CtRunnerState {
    if (state.checks[id] !== "failed") return state;
    const checks = { ...state.checks };
    delete checks[id];
    return { ...state, checks };
}

/** An option picked or a value typed, in the simulator's stored shape. */
export function setAnswer(state: CtRunnerState, id: string, value: CtJson): CtRunnerState {
    if (!canAnswer(state, id)) return state;
    return patchAnswer(dropFailedCheck(state, id), id, { a: value, v: true });
}

/** Clear response. Null rather than absent, so the clearing itself is sent. */
export function clearAnswer(state: CtRunnerState, id: string): CtRunnerState {
    if (!canAnswer(state, id) || !hasAnswer(state.answers[id]?.a)) return state;
    return patchAnswer(dropFailedCheck(state, id), id, { a: null, v: true });
}

export function canClear(state: CtRunnerState, id: string): boolean {
    return canAnswer(state, id) && hasAnswer(state.answers[id]?.a);
}

export function toggleMark(state: CtRunnerState, id: string): CtRunnerState {
    const pos = findQuestion(state, id);
    if (!pos || sectionAccess(state, pos.section) !== "open") return state;
    return patchAnswer(state, id, { m: !state.answers[id]?.m });
}

/**
 * Add the whole seconds spent on the current question, the way the
 * simulator's updateQuestionTime does: the start is reset even when less than
 * a second has passed, so repeated calls never count a second twice.
 */
export function accumulateTime(state: CtRunnerState, clientNow: number): CtRunnerState {
    const q = questionAt(state);
    const spent = Math.floor((clientNow - state.enteredAt) / 1000);
    const reset = { ...state, enteredAt: clientNow };
    if (!q || spent <= 0 || state.answers[q.id]?.x) return reset;
    return patchAnswer(reset, q.id, { t: (state.answers[q.id]?.t ?? 0) + spent });
}

/** Leave the current question for another: its time is added and it counts as visited. */
export function goTo(state: CtRunnerState, pos: CtPosition, clientNow: number): CtRunnerState {
    if (!validPosition(state.sections, pos) || sectionAccess(state, pos.section) !== "open") return state;
    if (pos.section === state.current.section && pos.index === state.current.index) return state;
    let next = accumulateTime(state, clientNow);
    const left = questionAt(next);
    if (left && !next.answers[left.id]?.v && !next.answers[left.id]?.x) next = patchAnswer(next, left.id, { v: true });
    return { ...next, current: pos, enteredAt: clientNow };
}

/** The next or previous question, crossing open sections only; null at either end. */
export function step(state: CtRunnerState, direction: "next" | "prev"): CtPosition | null {
    const flat: CtPosition[] = [];
    state.sections.forEach((s, si) => {
        if (sectionAccess(state, si) !== "open") return;
        s.questions.forEach((_, qi) => flat.push({ section: si, index: qi }));
    });
    const at = flat.findIndex((p) => p.section === state.current.section && p.index === state.current.index);
    if (at < 0) return null;
    return flat[direction === "next" ? at + 1 : at - 1] ?? null;
}

/**
 * The next batch to save: every queued question (oldest change first, at most
 * 300) with its full {a, t, m, v}. Null when nothing is queued or a batch is
 * already on its way.
 */
export function takeBatch(state: CtRunnerState): { state: CtRunnerState; patch: CtPatch } | null {
    if (state.inFlight) return null;
    const ids = Object.keys(state.pending)
        .sort((x, y) => state.pending[x] - state.pending[y])
        .slice(0, PATCH_MAX);
    if (ids.length === 0) return null;
    const patch: CtPatch = {};
    const inFlight: Record<string, number> = {};
    for (const id of ids) {
        const a = state.answers[id] ?? {};
        patch[id] = { a: a.a ?? null, t: a.t ?? 0, m: !!a.m, v: !!a.v };
        inFlight[id] = state.pending[id];
    }
    return { state: { ...state, inFlight }, patch };
}

/** The server took the batch: only the entries that have not changed since leave the queue. */
export function ackBatch(state: CtRunnerState): CtRunnerState {
    if (!state.inFlight) return state;
    const pending = { ...state.pending };
    for (const [id, rev] of Object.entries(state.inFlight)) if (pending[id] === rev) delete pending[id];
    return { ...state, pending, inFlight: null };
}

/** The save failed: everything stays queued for the next try. */
export function failBatch(state: CtRunnerState): CtRunnerState {
    return state.inFlight ? { ...state, inFlight: null } : state;
}

/** Everything queued, as one patch (submit, next section): the whole queue, in flight or not. */
export function fullPatch(state: CtRunnerState): CtPatch {
    const patch: CtPatch = {};
    for (const id of Object.keys(state.pending)) {
        const a = state.answers[id] ?? {};
        patch[id] = { a: a.a ?? null, t: a.t ?? 0, m: !!a.m, v: !!a.v };
    }
    return patch;
}

export function pendingCount(state: CtRunnerState): number {
    return Object.keys(state.pending).length;
}

// ── The palette and the counts ───────────────────────────────────────────────

export type CtTileTone = "marked" | "answered" | "visited" | "not-visited";

export type CtQuestionStatus = {
    tone: CtTileTone;
    answered: boolean;
    marked: boolean;
    visited: boolean;
    /** Practice: checked, and the verdict (✓ / ✗ over the tile's colour). */
    checked: boolean;
    verdict: boolean | null;
};

export function questionStatus(state: CtRunnerState, id: string): CtQuestionStatus {
    const a = state.answers[id] ?? {};
    const answered = hasAnswer(a.a);
    const marked = !!a.m;
    const visited = !!a.v || answered;
    const tone: CtTileTone = marked ? "marked" : answered ? "answered" : visited ? "visited" : "not-visited";
    return { tone, answered, marked, visited, checked: !!a.x, verdict: a.x ? a.k ?? null : null };
}

/** "Question 7, answered, marked for review" / "Question 2, skipped" — the tile's accessible name. */
export function tileLabel(number: number, status: CtQuestionStatus): string {
    const bits = [`Question ${number}`];
    // A seen, unanswered tile is "skipped": the legend's word, so the screen reader and the screen agree (UX 12 rule 2).
    bits.push(status.answered ? "answered" : status.visited ? "skipped" : "not visited");
    if (status.marked) bits.push("marked for review");
    if (status.checked) bits.push(status.verdict ? "right" : "wrong");
    return bits.join(", ");
}

export type CtSectionCounts = { answered: number; marked: number; notAnswered: number; total: number };

/** "Maths 12/20" on its tab; the Finish section dialog's counts. */
export function sectionCounts(state: CtRunnerState, section: number): CtSectionCounts {
    const questions = state.sections[section]?.questions ?? [];
    let answered = 0;
    let marked = 0;
    for (const q of questions) {
        const s = questionStatus(state, q.id);
        if (s.answered) answered++;
        if (s.marked) marked++;
    }
    return { answered, marked, notAnswered: questions.length - answered, total: questions.length };
}

export type CtSubmitSummary = CtSectionCounts & { firstNotAnswered: CtPosition | null; firstMarked: CtPosition | null };

/** The submit dialog: the counts and where "Go to them" / "Go to it" lead (open sections only). */
export function submitSummary(state: CtRunnerState): CtSubmitSummary {
    const out: CtSubmitSummary = { answered: 0, marked: 0, notAnswered: 0, total: 0, firstNotAnswered: null, firstMarked: null };
    state.sections.forEach((section, si) => {
        section.questions.forEach((q, qi) => {
            const s = questionStatus(state, q.id);
            out.total++;
            if (s.answered) out.answered++;
            else {
                out.notAnswered++;
                if (!out.firstNotAnswered && sectionAccess(state, si) === "open") out.firstNotAnswered = { section: si, index: qi };
            }
            if (s.marked) {
                out.marked++;
                if (!out.firstMarked && sectionAccess(state, si) === "open") out.firstMarked = { section: si, index: qi };
            }
        });
    });
    return out;
}

/** The sections a whole-test submit would leave unopened, and how many questions they hold. */
export type CtUnopened = { names: string[]; questions: number };

/**
 * With a timer for each section the student may still hand in the whole test
 * from an earlier section (owner's ruling, 2026-12-09). The sections after the
 * one the timer is in were never open to her, and the server grades their
 * questions as skipped: these are their names, in order, and that count.
 * A section with no questions left (its papers were removed) is not one of
 * them. Empty with one timer or none (every section is open there), and in
 * the last section.
 */
export function unopenedSections(state: CtRunnerState): CtUnopened {
    const out: CtUnopened = { names: [], questions: 0 };
    if (state.timing !== "sections") return out;
    state.sections.forEach((section, index) => {
        if (index <= state.sectionIndex || section.questions.length === 0) return;
        out.names.push(section.name);
        out.questions += section.questions.length;
    });
    return out;
}

// ── Practice mode ────────────────────────────────────────────────────────────

/** One primary in one place: Skip › → Check answer → Checking… → Next question ›. */
export type CtPracticePhase = "skip" | "check" | "checking" | "failed" | "next";

export function practicePhase(state: CtRunnerState, id: string): CtPracticePhase {
    if (state.answers[id]?.x) return "next";
    if (state.checks[id] === "checking") return "checking";
    if (state.checks[id] === "failed") return "failed";
    return hasAnswer(state.answers[id]?.a) ? "check" : "skip";
}

export function practicePrimaryLabel(phase: CtPracticePhase): string {
    switch (phase) {
        case "skip":
            return "Skip ›";
        case "checking":
            return "Checking…";
        case "next":
            return "Next question ›";
        default:
            return "Check answer";
    }
}

/**
 * Send the current answer to be checked: options lock now. Returns the
 * arguments for custom_test_check (the seconds are this question's total).
 */
export function beginCheck(
    state: CtRunnerState,
    id: string,
    clientNow: number,
): { state: CtRunnerState; request: { questionId: string; answer: CtJson; seconds: number } } | null {
    if (state.mode !== "practice" || state.answers[id]?.x || state.checks[id] === "checking") return null;
    if (!hasAnswer(state.answers[id]?.a)) return null;
    const pos = findQuestion(state, id);
    if (!pos || sectionAccess(state, pos.section) !== "open") return null;
    const timed = questionAt(state)?.id === id ? accumulateTime(state, clientNow) : state;
    const next = { ...timed, checks: { ...timed.checks, [id]: "checking" as const } };
    return { state: next, request: { questionId: id, answer: next.answers[id].a, seconds: next.answers[id].t ?? 0 } };
}

/**
 * The verdict arrived: the answer is locked with it and leaves the save queue
 * (the check stored it). When the reply names the answer it graded — a repeat
 * check keeps the first answer and verdict — that answer replaces the one on
 * the phone, so a verdict is never shown beside an answer the server did not
 * grade.
 */
export function checkDone(state: CtRunnerState, id: string, result: CtChecked): CtRunnerState {
    const checks = { ...state.checks };
    delete checks[id];
    const pending = { ...state.pending };
    delete pending[id];
    const graded = result.answer !== undefined ? { a: result.answer } : {};
    return {
        ...state,
        checks,
        pending,
        answers: { ...state.answers, [id]: { ...state.answers[id], ...graded, k: result.correct, x: true, c: result.correct_answer } },
    };
}

/** No reply in 8 s, or offline: the answer stays saved and answered, unchecked. */
export function checkFailed(state: CtRunnerState, id: string): CtRunnerState {
    return { ...state, checks: { ...state.checks, [id]: "failed" } };
}

/** "4 of 6 right so far." */
export function practiceTally(state: CtRunnerState): { right: number; checked: number } {
    let right = 0;
    let checked = 0;
    for (const a of Object.values(state.answers)) {
        if (!a?.x) continue;
        checked++;
        if (a.k === true) right++;
    }
    return { right, checked };
}

// ── Sections ─────────────────────────────────────────────────────────────────

/** Into the section the server's clock is now in, at its first question. */
export function enterSection(state: CtRunnerState, clientNow: number): CtRunnerState {
    const timed = accumulateTime(state, clientNow);
    return { ...timed, current: { section: timed.sectionIndex, index: 0 }, enteredAt: clientNow };
}

// ── On the phone ─────────────────────────────────────────────────────────────

export function runnerStorageKey(attemptId: string): string {
    return `${RUNNER_STORAGE_PREFIX}${attemptId}`;
}

/** Keep what the server has not acknowledged, and where the student was. */
export function saveRunner(storage: CtStorage | null, state: CtRunnerState): void {
    if (!storage) return;
    try {
        const saved: CtSavedRunner = { pending: fullPatch(state), current: state.current };
        storage.setItem(runnerStorageKey(state.attemptId), JSON.stringify(saved));
    } catch {
        // Storage full or blocked: the sitting carries on from memory and the server.
    }
}

export function loadRunner(storage: CtStorage | null, attemptId: string): CtSavedRunner | null {
    if (!storage) return null;
    try {
        const raw = storage.getItem(runnerStorageKey(attemptId));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || typeof parsed.pending !== "object") return null;
        return { pending: parsed.pending ?? {}, current: parsed.current ?? { section: 0, index: 0 } };
    } catch {
        return null;
    }
}

/** After submit: nothing of the sitting stays on the phone. */
export function clearRunner(storage: CtStorage | null, attemptId: string): void {
    if (!storage) return;
    try {
        storage.removeItem(runnerStorageKey(attemptId));
    } catch {
        // Nothing to clear if storage cannot be reached.
    }
}
