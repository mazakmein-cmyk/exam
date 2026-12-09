/**
 * testModel.ts — the words and numbers of the test page and the share landing
 * (docs/custom-tests-ux.md 3.10, 3.11, section 5 and the "Test page" and
 * "Share" lines of the copy deck), as pure functions of what the database
 * returned.
 *
 * No React, no Supabase: the two pages draw what these return, and a node test
 * can read them directly.
 */
import { categoriesLabel, languageLabel, shortName } from "@/lib/customTests/names";
import { fmtClock, fmtInt, fmtWeekdayDate, plural } from "@/lib/customTests/format";
import type { CtActiveAttempt, CtMode, CtShared, CtTestSummary, CtTimingKind } from "@/lib/customTests/types";

type Timed = Pick<CtTestSummary, "timing" | "total_seconds" | "sections">;

/**
 * A count and its unit held together for display: "12 Q", "29 questions",
 * "15 min", "5 Dec" never break between the number and the word after it.
 * The library's one helper (format.ts keepTogether), under this file's old name.
 * For what is drawn, never for what is saved or sent.
 */
export { keepTogether as keepUnits } from "@/lib/customTests/format";

/** Whole minutes a test runs for (a sectional test: its sections' clocks together); null with no timer. */
export function testMinutes(test: Timed): number | null {
    if (test.timing === "total") return test.total_seconds ? Math.round(test.total_seconds / 60) : null;
    if (test.timing === "sections") {
        const seconds = test.sections.reduce((t, s) => t + (s.seconds ?? 0), 0);
        return seconds > 0 ? Math.round(seconds / 60) : null;
    }
    return null;
}

export function modeLabel(mode: CtMode | null | undefined): string {
    return mode === "practice" ? "Practice mode" : "Exam mode";
}

/**
 * What the mode means, said once under the line that names it (section 12
 * rule 8): a student who has never chosen a mode reads "Exam mode" as a word,
 * not as "answers at the end". The words are ModeCards' own, so the line and
 * the "Change mode or time" dialog say the same thing.
 */
export function modeMeaning(mode: CtMode | null | undefined): string {
    return mode === "practice" ? "See the answer right after each question." : "Answers at the end, like the real exam.";
}

// ── The test page ────────────────────────────────────────────────────────────

/** Questions still in the bank: what the next sitting will ask. */
export function availableCount(test: Pick<CtTestSummary, "question_count" | "missing">): number {
    return Math.max(0, test.question_count - (test.missing ?? 0));
}

/** Every question has left the bank: the page shows the all-gone state. */
export function allGone(test: Pick<CtTestSummary, "question_count" | "missing">): boolean {
    return test.missing !== null && test.question_count > 0 && test.missing >= test.question_count;
}

/**
 * "2 of 25 questions are no longer available — their paper was removed.
 * You'll get 23." Null when nothing is missing, or everything is (that is the
 * all-gone sentence, not this one).
 */
export function missingNotice(test: Pick<CtTestSummary, "question_count" | "missing">): string | null {
    const missing = test.missing ?? 0;
    if (missing <= 0 || allGone(test)) return null;
    const left = availableCount(test);
    const lead =
        missing === 1
            ? `1 of ${fmtInt(test.question_count)} questions is no longer available — its paper was removed.`
            : `${fmtInt(missing)} of ${fmtInt(test.question_count)} questions are no longer available — their paper was removed.`;
    return `${lead} You'll get ${fmtInt(left)}.`;
}

export const ALL_GONE_LINE = "None of this test's questions are available any more — their papers were removed.";

/** "25 questions · 25 min · Exam mode" ("No timer" for an untimed test). */
export function metaLine(test: Timed & Pick<CtTestSummary, "question_count" | "mode">): string {
    const minutes = testMinutes(test);
    return [plural(test.question_count, "question", "questions"), minutes ? `${fmtInt(minutes)} min` : "No timer", modeLabel(test.mode)].join(" · ");
}

/**
 * What the test covers, under the meta line: its sections with their sizes
 * ("Maths 13 Q · Reasoning 12 Q": a count says what it counts, section 12 rule 5), or the one section's name when it says more
 * than the exam's name already does. Null when there is nothing to add.
 */
export function partsLine(sections: { name: string; count: number }[], categories: string[]): string | null {
    if (sections.length >= 2) return sections.map((s) => `${shortName(s.name)} ${fmtInt(s.count)} Q`).join(" · ");
    const only = sections[0]?.name?.trim();
    if (!only || only === categoriesLabel(categories) || categories.includes(only)) return null;
    return only;
}

/** "Built Tue 2 Dec · English". */
export function builtLine(test: Pick<CtTestSummary, "created_at" | "language">): string {
    const day = fmtWeekdayDate(test.created_at);
    const language = languageLabel(test.language);
    return [`Built ${day}`, language].filter(Boolean).join(" · ");
}

/** When the open sitting's clock runs out: its section's clock under sectional timing. Null = no timer. */
export function activeDeadline(timing: CtTimingKind, active: CtActiveAttempt | null): string | null {
    if (!active) return null;
    if (timing === "sections") return active.section_deadline_at;
    if (timing === "total") return active.deadline_at;
    return null;
}

/** Whole seconds from now to a deadline, never below 0; null without one. */
export function secondsUntil(deadline: string | null, now: number = Date.now()): number | null {
    if (!deadline) return null;
    const at = Date.parse(deadline);
    return Number.isFinite(at) ? Math.max(0, Math.floor((at - now) / 1000)) : null;
}

/** "Resume · 12 of 25 answered · 14:02 left" (no time part without a timer). */
export function resumeLabel(active: Pick<CtActiveAttempt, "answered" | "total">, secondsLeft: number | null): string {
    const parts = ["Resume", `${fmtInt(active.answered)} of ${fmtInt(active.total)} answered`];
    if (secondsLeft !== null) parts.push(`${fmtClock(secondsLeft)} left`);
    return parts.join(" · ");
}

/**
 * "12 of 25 answered · 14:02 left" — the line under the Resume button. The
 * button itself only says "Resume": a primary never changes its size, and a
 * clock ticking inside it would change it every second.
 */
export function resumeProgress(active: Pick<CtActiveAttempt, "answered" | "total">, secondsLeft: number | null): string {
    return resumeLabel(active, secondsLeft).replace(/^Resume · /, "");
}

/**
 * The line under "Same questions again" (section 12's table). When some of the
 * questions have gone it says how many are left, as the notice above it does.
 */
export function againLine(available: number, someGone = false): string {
    return someGone ? `The ${fmtInt(available)} you still have, in a new order.` : "The exact questions you had, in a new order.";
}

/**
 * The line under "New questions" (section 12's table; was "A fresh draw from
 * the same topics.", then "…, different questions.", which a small topic made
 * false: R4). Questions you haven't had come first; Set up says how many.
 */
export const RECIPE_LINE = "Same topics and settings, questions you haven't had first.";

/** "Try 2": a sitting as the student counts it (section 12: never "attempt"). */
export function tryLabel(n: number): string {
    return `Try ${fmtInt(n)}`;
}

/** The contents line: the first `shown` topics, and how many more there are. */
export function contentsPreview<T>(contents: T[], shown = 6): { items: T[]; more: number } {
    if (contents.length <= shown) return { items: contents, more: 0 };
    return { items: contents.slice(0, shown), more: contents.length - shown };
}

// ── Change mode or time ──────────────────────────────────────────────────────

export type CtRunTime = { kind: "suggested" | "own" | "none"; minutes: number };

/**
 * The dialog's starting point from the test as saved: an untimed test is
 * "No timer"; a whole-test clock that matches today's suggestion is
 * "suggested", anything else is the student's own.
 *
 * Held within today's most (`maxMinutes`): the admin may have lowered it since
 * the test was built, and a time over it would be refused on Save with
 * nothing to say why. Section clocks over it together are scaled down the way
 * the builder scales them (UX 4.7).
 */
export function initialRunTime(
    test: Timed,
    suggested: number,
    maxMinutes: number = Number.POSITIVE_INFINITY,
): { time: CtRunTime; perSection: boolean; sectionMinutes: number[] } {
    const perSection = test.timing === "sections" && test.sections.length >= 2;
    let sectionMinutes = test.sections.map((s) => Math.max(1, Math.round((s.seconds ?? 0) / 60)) || 1);
    const sectionTotal = sectionMinutes.reduce((t, m) => t + m, 0);
    if (sectionTotal > maxMinutes) sectionMinutes = sectionMinutes.map((m) => Math.max(1, Math.floor((m * maxMinutes) / sectionTotal)));
    if (test.timing === "none") return { time: { kind: "none", minutes: suggested }, perSection: false, sectionMinutes };
    if (test.timing === "total") {
        const minutes = Math.min(maxMinutes, Math.max(1, Math.round((test.total_seconds ?? suggested * 60) / 60)));
        return { time: { kind: minutes === suggested ? "suggested" : "own", minutes }, perSection: false, sectionMinutes };
    }
    return { time: { kind: "suggested", minutes: suggested }, perSection, sectionMinutes };
}

/** The `timing` patch for custom_test_update. */
export function timingPatch(
    time: CtRunTime,
    suggested: number,
    perSection: boolean,
    sectionMinutes: number[],
): { kind: CtTimingKind; seconds?: number; section_seconds?: number[] } {
    if (time.kind === "none") return { kind: "none" };
    if (perSection) return { kind: "sections", section_seconds: sectionMinutes.map((m) => Math.max(1, Math.round(m)) * 60) };
    const minutes = time.kind === "suggested" ? suggested : time.minutes;
    return { kind: "total", seconds: Math.max(1, Math.round(minutes)) * 60 };
}

// ── The share landing ────────────────────────────────────────────────────────

/** "Rahul shared a test with you". */
export function sharedHeading(sharedBy: string | null): string {
    return `${sharedBy || "A friend"} shared a test with you`;
}

/** "50 questions · 50 min · Exam mode" — a test with a timer for each section says so (the minutes are not on the link): the words of "One for each section". */
export function sharedMeta(shared: Pick<CtShared, "question_count" | "timing" | "total_seconds" | "mode">): string {
    let time = "No timer";
    if (shared.timing === "total" && shared.total_seconds) time = `${fmtInt(Math.round(shared.total_seconds / 60))} min`;
    else if (shared.timing === "sections") time = "a timer for each section";
    return [plural(shared.question_count, "question", "questions"), time, modeLabel(shared.mode)].join(" · ");
}

/**
 * The sections with their sizes, else the exams — but not the one exam alone:
 * "From real SSC MTS papers" says that on the next line.
 */
export function sharedParts(shared: Pick<CtShared, "sections" | "categories">): string | null {
    if (shared.sections.length >= 2) return shared.sections.map((s) => `${shortName(s.name)} ${fmtInt(s.count)} Q`).join(" · ");
    if (shared.categories.length <= 1) return null;
    return shared.categories.join(" · ");
}

/** "From real SSC MTS papers". */
export function sharedSource(categories: string[]): string | null {
    const label = categoriesLabel(categories);
    return label ? `From real ${label} papers` : null;
}

/**
 * The one thing a friend wonders before tapping (section 12 rule 1: one idea,
 * not "your own copy" and who sees whose result): "Rahul won't see your
 * answers or your result."
 */
export function ownCopyLine(sharedBy: string | null): string {
    return `${sharedBy || "The person who shared it"} won't see your answers or your result.`;
}

/** The dead link's heading: the first sentence of deadLinkLine. */
export const DEAD_LINK_TITLE = "This link doesn't work any more.";

/** Why, under that heading: the rest of deadLinkLine. */
export function deadLinkReason(sharedBy: string | null): string {
    return sharedBy
        ? `${sharedBy} may have stopped sharing it, or it was copied wrong.`
        : "The person who shared it may have stopped sharing it, or it was copied wrong.";
}

/** The dead-link sentence, with the sharer's name when the link still knows it (UX 5, "Share link dead"). */
export function deadLinkLine(sharedBy: string | null): string {
    return `${DEAD_LINK_TITLE} ${deadLinkReason(sharedBy)}`;
}

export const SHARING_PAUSED = "Sharing is paused right now.";
/** Under SHARING_PAUSED on the landing, for someone who has never seen the site: what it means and what the button does. */
export const SHARING_PAUSED_LINE = "Shared tests can't be opened for now. You can still build your own from real exam papers.";
export const PAUSED_LINE = "Custom tests are paused right now. Your saved tests and results are safe and will be back.";
export const UNEXPECTED = "Something went wrong. Your choices are kept.";
export const NETWORK = "Couldn't reach the server. Your choices are kept.";
export const NOT_FOUND_TITLE = "We couldn't find that test";
export const NOT_FOUND_LINE = "It may have been deleted, or the link is from another account.";
