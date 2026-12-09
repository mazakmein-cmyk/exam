/**
 * runnerEngine.ts — one sitting of a custom test, kept alive between renders:
 * the state, the requests, the timers (docs/custom-tests-ux.md 3.12–3.14,
 * 4.13).
 *
 * The rules are runnerState.ts's (answers, statuses, the save queue, the
 * clock offset, the practice phases); this class only decides WHEN to call
 * them and the server, and what to do with each reply:
 *
 *   saving     every change is kept on the phone at once (saveRunner) and goes
 *              to custom_test_save 3 s after the last change, on a question
 *              change, when the page is hidden and when the browser comes
 *              back online; a failed save is tried again (5, 10, 20, 30 s)
 *              and only an acknowledged entry leaves the queue.
 *   the clock  the server's deadline plus an offset, checked once a second;
 *              at zero the whole test is submitted (and tried again by itself
 *              until it goes through), or with sectional timing the section's
 *              last answers are sent (the server takes them for 15 s), the
 *              sitting is read again and the section screen shows. The offset
 *              is read against the middle of each request's round trip, so a
 *              slow line does not add its delay to the clock.
 *   practice   custom_test_check with an 8 s limit; no reply is the amber
 *              band, and the answer stays queued and answered. A check that
 *              may have reached the server is remembered: its late reply is
 *              taken with the answer it carried, and when the student changed
 *              the answer in between, the sitting is read back so the screen
 *              shows the answer the server graded, never another one.
 *   leaving    a refusal that says the sitting is graded goes to the result;
 *              "not found", "paused" and "not a student" end in a message.
 *
 * A plain class rather than hook state so a reply that lands after a re-render
 * (or after the student has moved on) always reads the CURRENT sitting, never
 * a closure's copy of an old one. React reads it through subscribe/getSnapshot.
 */
import { ctCheck, ctNextSection, ctSave, ctStart, ctSubmit, isCtApiError, isRefused } from "@/lib/customTests/api";
import type { CtStorage } from "@/lib/customTests/draft";
import { shortName } from "@/lib/customTests/names";
import {
    accumulateTime,
    ackBatch,
    activeDeadline,
    applyClock,
    beginCheck,
    checkDone,
    checkFailed,
    clearAnswer,
    clearRunner,
    enterSection,
    failBatch,
    fullPatch,
    goTo,
    initRunner,
    loadRunner,
    pendingCount,
    questionAt,
    practiceTally,
    remainingSeconds,
    saveRunner,
    sectionAccess,
    setAnswer,
    step,
    takeBatch,
    toggleMark,
} from "@/lib/customTests/runnerState";
import type { CtPatch, CtPosition, CtRunnerState } from "@/lib/customTests/runnerState";
import type { CtChecked, CtClock, CtJson, CtRefusal, CtRefused, CtStartPayload } from "@/lib/customTests/types";
import { RUNNER_COPY, minutesLeftLine, verdictLine } from "./runnerText";

export const SAVE_DEBOUNCE_MS = 3000;
export const CHECK_TIMEOUT_MS = 8000;
const SAVED_FLASH_MS = 2000;
const RETRY_MS = [5000, 10000, 20000, 30000];
/** The server's clock can trail ours by a request's latency; ask again after this. */
const NOT_YET_MS = 1500;

export type RunnerExit =
    | { to: "result"; attemptId: string; expired: boolean }
    | { to: "message"; reason: Extract<CtRefusal, "not_found" | "not_enabled" | "not_student" | "too_few"> };

export type RunnerPhase =
    | { kind: "running" }
    /** The section screen: after Finish section, or when a section's clock ran out. */
    | { kind: "section"; finished: number; reason: "finished" | "clock"; syncing: boolean }
    /** The whole test's clock ran out: full screen until the submit goes through. */
    | { kind: "time-up"; status: "sending" | "offline" | "error" };

export type SendStatus = "idle" | "sending" | "offline" | "error";

export type RunnerView = {
    state: CtRunnerState;
    phase: RunnerPhase;
    /** "Offline · answers kept on this phone". */
    offline: boolean;
    /** "Saved ✓", for 2 s after a save that followed an offline spell. */
    savedFlash: boolean;
    submitStatus: SendStatus;
    finishStatus: SendStatus;
    /** Practice: questions whose paper left the bank mid-test (the check said `gone`). */
    gone: Record<string, true>;
    /**
     * Practice: a check the server refused (bad_request: an answer it cannot
     * take, a section that has just closed), with the answer it carried. Sent
     * again it would only be refused again, so that answer gets no Try again.
     */
    refusedChecks: Record<string, CtJson>;
    /** What the screen reader is told: 5 minutes, 1 minute, a section change. */
    announcement: { id: number; text: string } | null;
};

type SaveOutcome = "saved" | "idle" | "busy" | "failed" | "closed";
type Timer = ReturnType<typeof setTimeout>;

const isNetwork = (e: unknown) => isCtApiError(e) && e.kind === "network";
const browserOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

class CheckTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: Timer | undefined;
    const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new CheckTimeout("timeout")), ms);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/**
 * The client time a reply's server_now describes: halfway between sending the
 * request and hearing back. The offset taken at arrival alone would carry the
 * reply's whole trip back, and the clock would run that much slow.
 */
const midpoint = (sentAt: number) => Math.round((sentAt + Date.now()) / 2);

/** Practice: was this question's check refused for exactly this answer? A changed answer may be checked again. */
export function checkRefused(view: Pick<RunnerView, "refusedChecks">, id: string, answer: CtJson | undefined): boolean {
    return Object.prototype.hasOwnProperty.call(view.refusedChecks, id) && sameAnswer(view.refusedChecks[id], answer);
}

/** One answer the same as another (a multiple-choice pick in any order). */
function sameAnswer(a: CtJson | undefined, b: CtJson | undefined): boolean {
    const norm = (v: CtJson | undefined) => JSON.stringify(Array.isArray(v) ? v.map(String).sort() : v ?? null);
    return norm(a) === norm(b);
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
    const next = { ...record };
    delete next[key];
    return next;
}

/** The first question that may be answered now: where a sitting opens when its saved place is gone. */
function firstReachable(s: CtRunnerState): CtPosition | null {
    for (let section = 0; section < s.sections.length; section++) {
        if (sectionAccess(s, section) === "open" && s.sections[section].questions.length > 0) return { section, index: 0 };
    }
    return null;
}

/**
 * The verdict, beside the answer the server graded: the one the reply names
 * when it names one (a repeat check, from another tab say, is graded on the
 * FIRST answer), else the one this request carried — a reply that came late,
 * after the student changed the answer, belongs to the answer it carried.
 */
function graded(s: CtRunnerState, id: string, result: CtChecked, answer: CtJson): CtRunnerState {
    const done = checkDone(s, id, result);
    const shown = result.answer !== undefined ? result.answer : answer;
    return { ...done, answers: { ...done.answers, [id]: { ...done.answers[id], a: shown } } };
}

/** A 10 ms buzz on a practice verdict (Android), never under reduced motion (UX 8). */
function buzz() {
    try {
        if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
        if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        navigator.vibrate(10);
    } catch {
        // A refused vibration is no loss.
    }
}

export type RunnerEngineOptions = {
    testId: string;
    storage: CtStorage | null;
    onExit: (exit: RunnerExit) => void;
    /**
     * The client time the payload's server_now describes (the middle of the
     * start request, or when create + start's reply landed). Default: now —
     * which is wrong by however long the payload waited to be shown.
     */
    receivedAt?: number;
};

export class RunnerEngine {
    private s: CtRunnerState;
    private view: RunnerView;
    private readonly testId: string;
    private readonly attemptId: string;
    private readonly storage: CtStorage | null;
    private onExit: (exit: RunnerExit) => void;
    private readonly listeners = new Set<() => void>();

    private exited = false;
    /** The screen has gone (the student left): no more retries, no more navigation. */
    private detached = false;
    private inFlight: Promise<void> | null = null;
    private debounce: Timer | null = null;
    private retry: Timer | null = null;
    private retryStep = 0;
    private flash: Timer | null = null;
    private ticker: ReturnType<typeof setInterval> | null = null;
    private offlineSpell: boolean;
    private zeroFired = false;
    private readonly announced = new Set<string>();
    private announceId = 0;
    /** The last tick's seconds left, and which clock ("test", "section 2") they were counted on. */
    private lastTick: { deadline: string; left: number } | null = null;
    /** A Finish section whose reply never came: ask where the clock is before sending it again. */
    private finishUnsure = false;
    /** Time's up and the submit did not go: the next try, by itself. */
    private timeUpRetry: Timer | null = null;
    private timeUpStep = 0;
    /** Practice checks that may have reached the server unheard: question → the answers they carried. */
    private readonly unsureChecks = new Map<string, CtJson[]>();
    private readingBack = false;

    constructor(payload: CtStartPayload, options: RunnerEngineOptions) {
        this.testId = options.testId;
        this.attemptId = payload.attempt.id;
        this.storage = options.storage;
        this.onExit = options.onExit;
        const now = Date.now();
        const state = initRunner(payload, loadRunner(this.storage, this.attemptId), options.receivedAt ?? now);
        this.s = { ...state, enteredAt: now };
        // The saved place, or the first section, may have no questions left (its
        // papers were removed): open on the first question there is.
        if (!questionAt(this.s)) {
            const at = firstReachable(this.s);
            if (at) this.s = { ...this.s, current: at };
        }
        this.offlineSpell = browserOffline();
        this.view = {
            state: this.s,
            phase: { kind: "running" },
            offline: this.offlineSpell,
            savedFlash: false,
            submitStatus: "idle",
            finishStatus: "idle",
            gone: {},
            refusedChecks: {},
            announcement: null,
        };
    }

    // ── React's side ─────────────────────────────────────────────────────────

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    getSnapshot = () => this.view;

    setOnExit(onExit: (exit: RunnerExit) => void) {
        this.onExit = onExit;
    }

    /** The page is up: listen to the browser, start the clock, send what the phone kept. Returns the teardown. */
    attach = () => {
        // Attached again after a teardown (a remount of the same screen): alive again.
        this.detached = false;
        const onVisibility = () => (document.visibilityState === "hidden" ? this.hidden() : this.shown());
        const onOnline = () => this.online();
        const onOffline = () => this.wentOffline();
        const onPageHide = () => this.hidden();
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        window.addEventListener("pagehide", onPageHide);
        this.ticker = setInterval(() => this.tick(), 1000);

        // Answers this phone had not got acknowledged are re-sent on top (UX 4.13 Resume).
        if (pendingCount(this.s) > 0) void this.sendBatch();
        void this.skipEmptySections();
        this.tick();

        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("online", onOnline);
            window.removeEventListener("offline", onOffline);
            window.removeEventListener("pagehide", onPageHide);
            this.detached = true;
            this.stopTimers();
            // Leaving the page mid-sitting: one last try, the phone keeps the rest.
            if (!this.exited && pendingCount(this.s) > 0) void this.sendBatch();
        };
    };

    /** The browser's Back asks first while a timed sitting is open. */
    shouldBlockLeave = () => !this.exited && this.s.timing !== "none";

    // ── The student's actions ────────────────────────────────────────────────

    answer = (value: CtJson) => {
        const q = questionAt(this.s);
        if (!q) return;
        this.commit(setAnswer(this.s, q.id, value));
        this.scheduleSave();
    };

    clear = () => {
        const q = questionAt(this.s);
        if (!q) return;
        this.commit(clearAnswer(this.s, q.id));
        this.scheduleSave();
    };

    toggleMark = () => {
        const q = questionAt(this.s);
        if (!q) return;
        this.commit(toggleMark(this.s, q.id));
        this.scheduleSave();
    };

    go = (pos: CtPosition) => {
        const next = goTo(this.s, pos, Date.now());
        if (next === this.s) return;
        this.commit(next);
        this.saveNow();
    };

    /** False at the end of what may be reached: the screen then offers Submit or Finish section. */
    next = (): boolean => {
        const pos = step(this.s, "next");
        if (!pos) return false;
        this.go(pos);
        return true;
    };

    prev = () => {
        const pos = step(this.s, "prev");
        if (pos) this.go(pos);
    };

    /** Practice: check the current answer (also "Try again" after a failed check). */
    check = async () => {
        const q = questionAt(this.s);
        if (!q) return;
        const begun = beginCheck(this.s, q.id, Date.now());
        if (!begun) return;
        this.commit(begun.state);
        if (browserOffline()) {
            this.wentOffline();
            this.commit(checkFailed(this.s, q.id));
            this.announce(RUNNER_COPY.checkFailed);
            return;
        }
        const { questionId, answer, seconds } = begun.request;
        const request = ctCheck(this.attemptId, questionId, answer, seconds);
        try {
            const res = await withTimeout(request, CHECK_TIMEOUT_MS);
            if (this.exited) return;
            if (isRefused(res)) {
                this.commit(checkFailed(this.s, q.id));
                if (res.reason === "gone") {
                    this.set({ gone: { ...this.view.gone, [q.id]: true } });
                    this.announce(RUNNER_COPY.gone);
                    return;
                }
                this.refused(res);
                if (this.exited) return;
                // Not a lost connection: the same answer would be refused again.
                this.set({ refusedChecks: { ...this.view.refusedChecks, [q.id]: answer } });
                this.announce(RUNNER_COPY.unexpected);
                return;
            }
            this.backOnline();
            await this.checked(q.id, res, answer);
        } catch (e) {
            if (this.exited) return;
            // No reply is not "not graded": the server may have locked this
            // answer, and will repeat that verdict for any later one (contract 3.3).
            this.unsureChecks.set(q.id, [...(this.unsureChecks.get(q.id) ?? []), answer]);
            this.commit(checkFailed(this.s, q.id));
            this.announce(RUNNER_COPY.checkFailed);
            // The header's chip is for being offline — the browser says so, or saves
            // keep failing (sendBatch) — not for one check that got no reply: the band
            // already says "Couldn't check". A check that fails because the line has
            // dropped since is caught here too.
            if (isNetwork(e) && browserOffline()) this.wentOffline();
            if (e instanceof CheckTimeout) {
                // A late reply still says how the server graded the answer it carried.
                request.then(
                    (late) => {
                        if (!this.exited && !isRefused(late)) void this.checked(q.id, late, answer, false);
                    },
                    () => {},
                );
            }
        }
    };

    /**
     * A verdict came back for a check that carried `sent`. It is the verdict
     * for `sent` unless an earlier check of this question, with another
     * answer, may have reached the server first: then the sitting is read back
     * and the screen shows the answer the server holds, with its verdict.
     */
    private async checked(id: string, result: CtChecked, sent: CtJson, current = true) {
        if (this.exited) return;
        if (this.s.answers[id]?.x) {
            // Already settled (a late reply and a Try again both answered): tidy up only.
            if (this.s.checks[id]) this.commit({ ...this.s, checks: withoutKey(this.s.checks, id) });
            return;
        }
        const earlier = this.unsureChecks.get(id) ?? [];
        this.unsureChecks.delete(id);
        if (earlier.some((a) => !sameAnswer(a, sent))) {
            const outcome = await this.readBack();
            if (outcome === "closed" || this.exited) return;
            if (!this.s.answers[id]?.x) {
                // Not read back: no verdict beside an answer it may not belong to.
                this.unsureChecks.set(id, [...earlier, sent]);
                this.commit(checkFailed(this.s, id));
                if (current) this.announce(RUNNER_COPY.checkFailed);
                return;
            }
        } else {
            this.commit(graded(this.s, id, result, sent));
        }
        if (current || questionAt(this.s)?.id === id) {
            this.announceVerdict(id);
            buzz();
        }
    }

    private announceVerdict(id: string) {
        const position = this.s.sections.flatMap((s) => s.questions).find((q) => q.id === id);
        if (position) this.announce(verdictLine(position, this.s.answers[id], practiceTally(this.s)));
    }

    /**
     * Read the sitting back (custom_test_start) and take the server's answers —
     * a check it graded without our hearing is there, locked, with its own
     * answer — keeping what this phone has not had acknowledged.
     */
    private async readBack(): Promise<"ok" | "unknown" | "closed"> {
        if (this.readingBack) return "unknown";
        this.readingBack = true;
        try {
            const before = this.s.sectionIndex;
            if (this.view.phase.kind === "running") this.commit(accumulateTime(this.s, Date.now()));
            const where = await this.whereIsTheClock(before);
            if (where === "closed") return "closed";
            if (where === "moved" && this.view.phase.kind === "running") void this.sectionMoved(before, "clock");
            if (where === "unknown") return "unknown";
            // Whatever was in doubt is known now: checked on the server (and so
            // shown checked), or not. A check still on its way says so itself.
            this.unsureChecks.clear();
            return "ok";
        } finally {
            this.readingBack = false;
        }
    }

    openSubmit = () => {
        if (this.view.submitStatus !== "sending") this.set({ submitStatus: "idle" });
    };

    /** Submit test, from the dialog. */
    submit = async () => {
        if (this.view.submitStatus === "sending") return;
        this.set({ submitStatus: "sending" });
        const outcome = await this.submitNow();
        if (outcome !== "done") this.set({ submitStatus: outcome });
    };

    openFinish = () => {
        if (this.view.finishStatus !== "sending") this.set({ finishStatus: "idle" });
    };

    /** Finish section, confirmed: lock this section and start the next one's clock now. */
    finishSection = async () => {
        if (this.view.finishStatus === "sending" || this.s.timing !== "sections") return;
        this.set({ finishStatus: "sending" });
        const finished = this.s.sectionIndex;
        await this.settle();
        this.commit(accumulateTime(this.s, Date.now()));

        if (this.finishUnsure) {
            const where = await this.whereIsTheClock(finished);
            if (where === "closed") return;
            if (where === "moved") return this.sectionMoved(finished, "finished");
            if (where === "unknown") return this.set({ finishStatus: "offline" });
            this.finishUnsure = false;
        }
        if (browserOffline()) {
            this.wentOffline();
            return this.set({ finishStatus: "offline" });
        }

        const batch = takeBatch(this.s);
        if (batch) this.commit(batch.state);
        try {
            const sentAt = Date.now();
            const res = await ctNextSection(this.attemptId, batch?.patch ?? {}, finished);
            if (this.exited) return;
            if (isRefused(res)) {
                if (batch) this.commit(failBatch(this.s));
                this.refused(res);
                if (!this.exited) this.set({ finishStatus: "error" });
                return;
            }
            const { state, movedOn } = applyClock(batch ? ackBatch(this.s) : this.s, res, midpoint(sentAt));
            this.commit(state);
            this.backOnline();
            if (movedOn) return this.sectionMoved(finished, "finished");
            this.set({ finishStatus: "error" });
        } catch (e) {
            if (this.exited) return;
            if (batch) this.commit(failBatch(this.s));
            // The request may have reached the server. Never send it again blind:
            // an empty patch sent twice would skip a whole section.
            this.finishUnsure = true;
            const where = await this.whereIsTheClock(finished);
            if (where === "closed") return;
            if (where === "moved") return this.sectionMoved(finished, "finished");
            if (where === "here") this.finishUnsure = false;
            if (isNetwork(e)) this.wentOffline();
            this.set({ finishStatus: isNetwork(e) || where === "unknown" ? "offline" : "error" });
        }
    };

    /** "Go to Reasoning →" on the section screen. */
    enterNextSection = () => {
        const phase = this.view.phase;
        if (phase.kind !== "section" || phase.syncing) return;
        const now = Date.now();
        // The time spent reading the section screen belongs to no question.
        this.commit(enterSection({ ...this.s, enteredAt: now }, now));
        this.zeroFired = false;
        this.set({ phase: { kind: "running" } });
        this.tick();
    };

    /** Time's up, offline: Try again (also what the timer and "online" call). */
    retryTimeUp = async () => {
        const phase = this.view.phase;
        if (phase.kind !== "time-up" || phase.status === "sending") return;
        this.set({ phase: { kind: "time-up", status: "sending" } });
        await this.handIn();
    };

    // ── Saving ───────────────────────────────────────────────────────────────

    private scheduleSave() {
        if (this.exited || this.detached) return;
        if (this.debounce) clearTimeout(this.debounce);
        this.debounce = setTimeout(() => {
            this.debounce = null;
            void this.sendBatch();
        }, SAVE_DEBOUNCE_MS);
    }

    private saveNow() {
        if (this.debounce) {
            clearTimeout(this.debounce);
            this.debounce = null;
        }
        void this.sendBatch();
    }

    /** One batch to custom_test_save. Only an acknowledged entry leaves the queue. */
    private async sendBatch(): Promise<SaveOutcome> {
        if (this.exited) return "closed";
        const batch = takeBatch(this.s);
        if (!batch) return this.s.inFlight ? "busy" : "idle";
        this.commit(batch.state);
        let done!: () => void;
        this.inFlight = new Promise<void>((resolve) => (done = resolve));
        try {
            const sentAt = Date.now();
            const res = await ctSave(this.attemptId, batch.patch);
            if (this.exited) return "closed";
            if (isRefused(res)) {
                this.commit(failBatch(this.s));
                this.refused(res);
                return "closed";
            }
            const before = this.s.sectionIndex;
            const { state, movedOn } = applyClock(ackBatch(this.s), res, midpoint(sentAt));
            this.commit(state);
            this.backOnline();
            if (this.detached) return "saved";
            // The server's clock moved on while the student was away (or asleep).
            if (movedOn && this.view.phase.kind === "running") void this.sectionClockEnded(before, false);
            // Changes made while this batch was on its way: at once when the page
            // is out of sight (a phone may freeze it before a 3 s timer fires),
            // else after the usual pause.
            // (A microtask, so this batch's `finally` has let go of inFlight first.)
            if (pendingCount(this.s) > 0) {
                if (typeof document !== "undefined" && document.visibilityState === "hidden") queueMicrotask(() => this.saveNow());
                else if (!this.debounce) this.scheduleSave();
            }
            // A check that may have been graded unheard, left behind with Next ›:
            // the line works again, so learn which answer the server holds.
            if (this.unsureChecks.size > 0 && !this.readingBack && !this.someCheckOut()) void this.settleUnsureChecks();
            return "saved";
        } catch {
            if (this.exited) return "closed";
            this.commit(failBatch(this.s));
            this.wentOffline();
            this.scheduleRetry();
            return "failed";
        } finally {
            this.inFlight = null;
            done();
        }
    }

    private someCheckOut() {
        return Object.values(this.s.checks).some((c) => c === "checking");
    }

    private async settleUnsureChecks() {
        const id = questionAt(this.s)?.id;
        const wasChecked = !!(id && this.s.answers[id]?.x);
        const outcome = await this.readBack();
        if (outcome === "ok" && id && !wasChecked && questionAt(this.s)?.id === id && this.s.answers[id]?.x) this.announceVerdict(id);
    }

    /** No debounce waiting and no batch on its way. */
    private async settle() {
        if (this.debounce) {
            clearTimeout(this.debounce);
            this.debounce = null;
        }
        if (this.inFlight) await this.inFlight;
    }

    /** Send everything queued; true when the server has all of it. */
    private async drain(): Promise<boolean> {
        for (let round = 0; round < 4; round++) {
            await this.settle();
            if (pendingCount(this.s) === 0) return true;
            const outcome = await this.sendBatch();
            if (outcome === "failed" || outcome === "closed") return false;
        }
        return pendingCount(this.s) === 0;
    }

    private scheduleRetry() {
        if (this.exited || this.detached || this.retry || browserOffline()) return;
        const delay = RETRY_MS[Math.min(this.retryStep, RETRY_MS.length - 1)];
        this.retryStep++;
        this.retry = setTimeout(() => {
            this.retry = null;
            void this.sendBatch();
        }, delay);
    }

    // ── Connection ───────────────────────────────────────────────────────────

    private wentOffline() {
        this.offlineSpell = true;
        if (!this.view.offline || this.view.savedFlash) this.set({ offline: true, savedFlash: false });
    }

    /** A request went through: the chip goes, and after an offline spell "Saved ✓" shows for 2 s. */
    private backOnline() {
        this.retryStep = 0;
        if (this.retry) {
            clearTimeout(this.retry);
            this.retry = null;
        }
        if (!this.offlineSpell) return;
        this.offlineSpell = false;
        if (this.flash) clearTimeout(this.flash);
        this.flash = setTimeout(() => this.set({ savedFlash: false }), SAVED_FLASH_MS);
        this.set({ offline: false, savedFlash: true });
    }

    private online() {
        if (this.exited) return;
        const phase = this.view.phase;
        if (phase.kind === "time-up" && phase.status === "offline") {
            void this.retryTimeUp();
            return;
        }
        // A section ended while offline and its successor could not be worked out: ask now.
        if (phase.kind === "section" && this.s.sectionIndex <= phase.finished) void this.sectionClockEnded(phase.finished, true);
        // Standing in a section that came back empty, whose skip could not be sent.
        if (phase.kind === "running" && !questionAt(this.s)) void this.skipEmptySections();
        if (pendingCount(this.s) > 0) {
            this.saveNow();
            return;
        }
        this.offlineSpell = false;
        this.set({ offline: false });
    }

    private hidden() {
        if (this.exited) return;
        if (this.view.phase.kind === "running") this.commit(accumulateTime(this.s, Date.now()));
        this.saveNow();
    }

    private shown() {
        if (this.exited) return;
        // Time with the page out of sight is not time on the question.
        this.commit({ ...this.s, enteredAt: Date.now() });
        this.tick();
    }

    // ── The clock ────────────────────────────────────────────────────────────

    private tick() {
        if (this.exited || this.view.phase.kind !== "running") return;
        const deadline = activeDeadline(this.s);
        const left = remainingSeconds(this.s, Date.now());
        if (left === null || !deadline) return;
        // Said when the clock CROSSES 5:00 and 1:00 (UX 8), once per clock (the
        // test's, or one section's): a sitting resumed at 3:20 is not told
        // "5 minutes left.". Keyed by which clock it is, not by its deadline:
        // a reply that moves the time left (the server's clock read again, or
        // a sitting fast-forwarded) is still the same clock crossing the mark.
        const end = this.s.timing === "sections" ? `section ${this.s.sectionIndex}` : "test";
        const before = this.lastTick?.deadline === end ? this.lastTick.left : null;
        this.lastTick = { deadline: end, left };
        if (left > 0) {
            if (before !== null && before > 60 && left <= 60) this.announceOnce(`${end}:60`, minutesLeftLine(60), `${end}:300`);
            else if (before !== null && before > 300 && left <= 300) this.announceOnce(`${end}:300`, minutesLeftLine(300));
            return;
        }
        if (this.zeroFired) return;
        this.zeroFired = true;
        if (this.s.timing === "sections" && this.s.sectionIndex < this.s.sections.length - 1) {
            void this.sectionClockEnded(this.s.sectionIndex, true);
        } else {
            void this.timeUp();
        }
    }

    private announceOnce(key: string, text: string, alsoKey?: string) {
        if (this.announced.has(key)) return;
        this.announced.add(key);
        if (alsoKey) this.announced.add(alsoKey);
        this.announce(text);
    }

    private announce(text: string) {
        this.set({ announcement: { id: ++this.announceId, text } });
    }

    /** The whole test's clock is at zero: submit what there is. */
    private async timeUp() {
        this.set({ phase: { kind: "time-up", status: "sending" } });
        await this.handIn();
    }

    /**
     * Time's up: submit, and keep trying by itself until it goes through. The
     * screen promises "We'll finish as soon as you're back online", and a
     * dropped line often never makes the browser say "offline" or "online".
     */
    private async handIn() {
        if (this.timeUpRetry) {
            clearTimeout(this.timeUpRetry);
            this.timeUpRetry = null;
        }
        const outcome = await this.submitNow();
        if (outcome === "done" || this.exited) return;
        this.set({ phase: { kind: "time-up", status: outcome } });
        if (this.detached) return;
        const delay = RETRY_MS[Math.min(this.timeUpStep, RETRY_MS.length - 1)];
        this.timeUpStep++;
        this.timeUpRetry = setTimeout(() => {
            this.timeUpRetry = null;
            void this.retryTimeUp();
        }, delay);
    }

    /**
     * A section's clock ended: the server has already moved on. The section's
     * last answers go at once (accepted for 15 s), then the sitting is read
     * again and the section screen shows.
     */
    private async sectionClockEnded(finished: number, sendFirst: boolean) {
        if (this.exited || this.detached) return;
        this.set({ phase: { kind: "section", finished, reason: "clock", syncing: true } });
        this.announce(`Time's up for ${shortName(this.s.sections[finished]?.name ?? "")}.`);
        if (sendFirst) {
            this.commit(accumulateTime(this.s, Date.now()));
            await this.drain();
        }
        const where = await this.whereIsTheClock(finished);
        if (where === "closed") return;
        if (where === "unknown") this.moveOnLocally(finished);
        if (where === "here") {
            // Our clock ran a moment ahead of the server's: the section is not over yet.
            setTimeout(() => {
                if (this.exited || this.view.phase.kind !== "section") return;
                this.zeroFired = false;
                this.set({ phase: { kind: "running" } });
                this.tick();
            }, NOT_YET_MS);
            return;
        }
        await this.skipEmptySections();
        const phase = this.view.phase;
        if (phase.kind === "section") this.set({ phase: { ...phase, syncing: false } });
    }

    /**
     * Read the sitting again (custom_test_start with this attempt) and take the
     * server's clock and answers, keeping what this phone has not had
     * acknowledged. "moved" when the server is past `finished`.
     */
    private async whereIsTheClock(finished: number): Promise<"moved" | "here" | "unknown" | "closed"> {
        try {
            await this.settle();
            const sentAt = Date.now();
            const res = await ctStart(this.testId, this.attemptId);
            if (this.exited) return "closed";
            if (isRefused(res)) {
                this.refused(res);
                return this.exited ? "closed" : "unknown";
            }
            if (res.expired) {
                this.exit({ to: "result", attemptId: this.attemptId, expired: true });
                return "closed";
            }
            const kept = { pending: fullPatch(this.s), current: this.s.current };
            const fresh = initRunner(res, kept, midpoint(sentAt));
            // A check on its way, or one that failed, stays what it was unless the server has settled it.
            const checks = Object.fromEntries(Object.entries(this.s.checks).filter(([id]) => !fresh.answers[id]?.x));
            this.commit({ ...fresh, checks, enteredAt: Date.now() });
            this.backOnline();
            return this.s.sectionIndex > finished ? "moved" : "here";
        } catch (e) {
            if (this.exited) return "closed";
            if (isNetwork(e)) this.wentOffline();
            return this.s.sectionIndex > finished ? "moved" : "unknown";
        }
    }

    /**
     * No reply from the server at a section's end. It ended that section at
     * its deadline and started the next one then (contract 3.4); take that
     * from the deadline it gave us until a reply says otherwise.
     */
    private moveOnLocally(finished: number) {
        const s = this.s;
        if (s.sectionIndex !== finished) return;
        const ended = Date.parse(s.sectionDeadlineAt ?? "");
        const seconds = s.sections[finished + 1]?.seconds;
        if (!Number.isFinite(ended) || !seconds) return;
        const now = Date.now();
        const clock: CtClock = {
            server_now: new Date(now + s.offsetMs).toISOString(),
            deadline_at: s.deadlineAt,
            section_index: finished + 1,
            section_deadline_at: new Date(ended + seconds * 1000).toISOString(),
        };
        this.commit(applyClock(s, clock, now).state);
    }

    private async sectionMoved(finished: number, reason: "finished" | "clock") {
        this.set({ finishStatus: "idle", phase: { kind: "section", finished, reason, syncing: true } });
        const name = shortName(this.s.sections[finished]?.name ?? "");
        this.announce(reason === "clock" ? `Time's up for ${name}.` : `${name} is done and locked.`);
        await this.skipEmptySections();
        const phase = this.view.phase;
        if (phase.kind === "section") this.set({ phase: { ...phase, syncing: false } });
    }

    /**
     * Sectional timing: a section that came back with no questions (its papers
     * left the bank) is skipped, so its clock never runs. The last one cannot
     * be skipped; the section screen offers Submit instead.
     */
    private async skipEmptySections() {
        await this.skipEmpty();
        // Running in a section that had nothing in it: into the one the clock is in now.
        if (this.exited || this.view.phase.kind !== "running" || questionAt(this.s)) return;
        const at = firstReachable(this.s);
        if (at) this.commit({ ...accumulateTime(this.s, Date.now()), current: at, enteredAt: Date.now() });
    }

    private async skipEmpty() {
        for (let guard = 0; guard < 8; guard++) {
            const s = this.s;
            if (this.exited || this.detached || s.timing !== "sections") return;
            const section = s.sections[s.sectionIndex];
            if (!section || section.questions.length > 0 || s.sectionIndex >= s.sections.length - 1) return;
            const at = s.sectionIndex;
            try {
                const sentAt = Date.now();
                const res = await ctNextSection(this.attemptId, {}, at);
                if (this.exited) return;
                if (isRefused(res)) {
                    this.refused(res);
                    return;
                }
                this.commit(applyClock(this.s, res, midpoint(sentAt)).state);
            } catch {
                // Not sent again: an empty patch twice would skip two sections.
                const where = await this.whereIsTheClock(at);
                if (where !== "moved" && where !== "here") return;
            }
        }
    }

    // ── Submitting ───────────────────────────────────────────────────────────

    /** The whole queue goes with the submit. "done" once the page has left for the result. */
    private async submitNow(): Promise<"done" | "offline" | "error"> {
        if (this.exited) return "done";
        if (this.debounce) {
            clearTimeout(this.debounce);
            this.debounce = null;
        }
        this.commit(accumulateTime(this.s, Date.now()));
        if (browserOffline()) {
            this.wentOffline();
            return "offline";
        }
        const patch: CtPatch = fullPatch(this.s);
        try {
            const res = await ctSubmit(this.attemptId, patch);
            if (this.exited) return "done";
            if (isRefused(res)) {
                this.refused(res);
                return this.exited ? "done" : "error";
            }
            this.exit({ to: "result", attemptId: res.attempt_id ?? this.attemptId, expired: false });
            return "done";
        } catch (e) {
            if (this.exited) return "done";
            if (isNetwork(e)) {
                this.wentOffline();
                return "offline";
            }
            return "error";
        }
    }

    // ── Endings ──────────────────────────────────────────────────────────────

    private refused(r: CtRefused) {
        if (r.reason === "time_up" || r.reason === "submitted") {
            this.exit({ to: "result", attemptId: r.attempt_id ?? this.attemptId, expired: r.reason === "time_up" });
        } else if (r.reason === "not_found" || r.reason === "not_enabled" || r.reason === "not_student") {
            this.exit({ to: "message", reason: r.reason });
        }
        // Anything else would be refused again just the same: nothing to retry.
    }

    private exit(to: RunnerExit) {
        // A reply that lands after the student has left changes nothing on screen.
        if (this.exited || this.detached) return;
        this.exited = true;
        this.stopTimers();
        // A graded or vanished sitting leaves nothing on the phone. A paused
        // feature keeps it: the answers go up when it is back.
        if (to.to === "result" || to.reason === "not_found") clearRunner(this.storage, this.attemptId);
        this.onExit(to);
    }

    private stopTimers() {
        for (const t of [this.debounce, this.retry, this.flash, this.timeUpRetry]) if (t) clearTimeout(t);
        this.debounce = this.retry = this.flash = this.timeUpRetry = null;
        if (this.ticker) clearInterval(this.ticker);
        this.ticker = null;
    }

    // ── Plumbing ─────────────────────────────────────────────────────────────

    private commit(next: CtRunnerState) {
        if (next === this.s) return;
        this.s = next;
        if (!this.exited) saveRunner(this.storage, next);
        this.set({ state: next });
    }

    private set(patch: Partial<RunnerView>) {
        this.view = { ...this.view, ...patch };
        for (const listener of [...this.listeners]) listener();
    }
}
