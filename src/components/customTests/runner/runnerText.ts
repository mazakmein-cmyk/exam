/**
 * runnerText.ts — the runner's words and the few small readings of a question
 * the screen prints (docs/custom-tests-ux.md 3.12–3.14, section 7 "Runner").
 *
 * Pure: no React. The runner's rules (statuses, the queue, the clock, the
 * practice phases) live in src/lib/customTests/runnerState.ts; this file only
 * turns their answers into copy-deck sentences.
 */
import { resolveAnswerIndexes, describeAnswerKey } from "@/lib/answerKey.js";
import { normalizeOptionLabels } from "@/lib/optionLabels.js";
import { fmtClock, fmtInt, pluralWord } from "@/lib/customTests/format";
import { shortName } from "@/lib/customTests/names";
import type { CtUnopened } from "@/lib/customTests/runnerState";
import type { CtAnswerFamily, CtJson, CtQuestion } from "@/lib/customTests/types";

/** "Single choice" — the second half of "Q 13 of 25 · Single choice". */
export const FAMILY_LABEL: Record<CtAnswerFamily, string> = {
    single: "Single choice",
    multi: "Multiple choice",
    numeric: "Numeric",
    text: "Short answer",
};

export const RUNNER_COPY = {
    saveNext: "Save & Next",
    submitTest: "Submit test",
    /**
     * With a timer for each section, before the last one: the palette's second button, under Finish section
     * (owner's ruling, 2026-12-09). "whole" tells the two apart; the dialog it opens keeps the word.
     */
    submitWholeTest: "Submit whole test",
    submitTitle: "Submit your test?",
    submitWholeTitle: "Submit the whole test?",
    finishSection: "Finish section",
    /** Closes the Submit and the Finish section dialogs alike: one act, one name (UX 12 rule 2). */
    keepGoing: "Keep going",
    /** The thumb bar's button that opens the question palette (UX 12 rule 4: never the grid icon alone). */
    questions: "Questions",
    /** Practice, until the first check of the sitting: picking does not commit, Check answer does (UX 12 rule 8). */
    practiceHint: "Tap an answer, then Check answer to see if you're right.",
    /** The practice band's way on, in the primary's own words (UX 12 rules 2 and 5: never a bare "Next"). */
    nextQuestion: "Next question ›",
    offline: "Offline · answers kept on this phone",
    /** Drawn with a Check icon after it (decision 3: marks are icons, never typed glyphs). */
    saved: "Saved",
    tryAgain: "Try again",
    checkFailed: "Couldn't check — no connection. Your answer is saved.",
    submitOffline: "You're offline. Your answers are safe here — tap Submit again when you're back online.",
    finishOffline: "You're offline. Your answers are safe here — tap Finish section again when you're back online.",
    unexpected: "Something went wrong. Your choices are kept.",
    timeUp: "Time's up.",
    timeUpSending: "Submitting your answers…",
    timeUpOffline: "Answers saved before you lost connection will count. We'll finish as soon as you're back online.",
    noChange: "You can't change answers after this.",
    gone: "This question's paper was removed by its creator, so it can't be checked. It won't count.",
} as const;

/** Under five minutes the clock turns amber, under one minute red (UX 3.12). */
export type TimerTone = "calm" | "amber" | "red";

export function timerTone(seconds: number | null): TimerTone {
    if (seconds === null) return "calm";
    if (seconds < 60) return "red";
    if (seconds < 300) return "amber";
    return "calm";
}

/**
 * "You have 3:47 left." With a timer for each section and more sections to
 * come, the time is this section's alone, and the line says so (the header's
 * words): "You have 3:47 left in this section."
 */
export function timeLeftLine(seconds: number, inSection = false): string {
    return `You have ${fmtClock(seconds)} left${inSection ? " in this section" : ""}.`;
}

/** "Go to it" for one question, "Go to them" for several. */
export function goToLabel(count: number): string {
    return count === 1 ? "Go to it" : "Go to them";
}

/** One part of the key as the practice band names it: "(B) KRXVH". */
export type KeyPart = { letter: string; option: unknown };

/**
 * The right answer for "✗ Not this time — the answer is (B) KRXVH.":
 * lettered options for a choice question (resolved against the options as
 * stored, whatever shape the key has), the value itself for a typed one.
 */
export function keyParts(question: Pick<CtQuestion, "family" | "options">, correct: CtJson): { parts: KeyPart[]; typed: string | null } {
    if (question.family === "numeric" || question.family === "text") {
        return { parts: [], typed: describeAnswerKey(correct, []) };
    }
    const raw = Array.isArray(question.options) ? question.options : [];
    const shown = normalizeOptionLabels(raw);
    const display = Array.isArray(shown) ? shown : raw;
    const indexes = [...resolveAnswerIndexes(correct, raw)].sort((a, b) => a - b);
    if (indexes.length === 0) return { parts: [], typed: describeAnswerKey(correct, raw) };
    return { parts: indexes.map((i) => ({ letter: String.fromCharCode(65 + i), option: display[i] })), typed: null };
}

/**
 * "Coding-Decoding · SSC MTS Paper 1 2024 · Q 31" — the topic and the paper a
 * practice question came from. Parts the bank does not know are left out.
 */
export function sourceLine(question: Pick<CtQuestion, "topic" | "source">): string {
    const topic = question.topic?.topic ?? question.topic?.chapter ?? question.topic?.subject ?? null;
    const source = question.source;
    let paper = source?.name?.trim() ?? "";
    if (paper && source?.year && !paper.includes(String(source.year))) paper = `${paper} ${source.year}`;
    // "Q 31" holds together: at 360 px the band once wrapped it as "Q" / "8".
    const number = source?.number ? `Q\u00a0${source.number}` : null;
    return [topic, paper || null, number].filter(Boolean).join(" · ");
}

const plainText = (value: unknown) =>
    String(value ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();

/**
 * The practice band's verdict as one plain sentence, for the screen reader
 * (the band itself is drawn with glyphs, colour and maths):
 * "Correct. 4 of 6 right so far." / "Not this time — the answer is (B) KRXVH."
 */
export function verdictLine(
    question: Pick<CtQuestion, "family" | "options">,
    answer: { x?: boolean; k?: boolean | null; c?: CtJson } | undefined,
    tally: { right: number; checked: number },
): string {
    if (!answer?.x) return "";
    if (answer.k === true) return `Correct. ${tally.right} of ${tally.checked} right so far.`;
    const key = keyParts(question, answer.c ?? null);
    const named =
        key.typed ??
        key.parts
            .map((part, i) => {
                const text = plainText(part.option);
                const joint = i === 0 ? "" : i === key.parts.length - 1 ? " and " : ", ";
                return `${joint}(${part.letter})${text ? ` ${text}` : ""}`;
            })
            .join("");
    return `Not this time — the answer is ${named}.`;
}

/** A count and its unit, held together on one line: "6 questions" never leaves "questions" alone. */
export const NBSP = "\u00a0";

/**
 * The section-change screen's tally, one part per count, each said with its
 * word: "18 answered · 2 marked · 2 not answered". (The deck's "– 2" was read
 * as minus two marks on a paper with negative marking.) The screen draws an
 * icon before each part; the words carry the meaning on their own.
 */
export function sectionTallyParts(counts: { answered: number; marked: number; notAnswered: number }): { kind: "answered" | "marked" | "not-answered"; text: string }[] {
    return [
        { kind: "answered", text: `${counts.answered}${NBSP}answered` },
        { kind: "marked", text: `${counts.marked}${NBSP}marked` },
        { kind: "not-answered", text: `${counts.notAnswered}${NBSP}not answered` },
    ];
}

/** "18 answered · 2 marked · 2 not answered" — the tally as one line of text. */
export function sectionTally(counts: { answered: number; marked: number; notAnswered: number }): string {
    return sectionTallyParts(counts)
        .map((p) => p.text)
        .join(" · ");
}

/**
 * A long name shortened for a tight line, never in the middle of a word:
 * "SSC MTS + CGL · Reasoning, Maths, English…" — cut at the last space at or
 * before `max`, with the separators and commas it leaves behind trimmed off.
 * One word longer than `max` on its own is kept whole (CSS wraps it).
 */
export function cutAtWord(text: string, max: number): string {
    const clean = String(text ?? "").replace(/\s+/g, " ").trim();
    if (clean.length <= max) return clean;
    const space = clean.lastIndexOf(" ", max);
    if (space <= 0) {
        const first = clean.indexOf(" ");
        return first < 0 ? clean : `${clean.slice(0, first)}…`;
    }
    return `${clean.slice(0, space).replace(/[\s·,;:+\-–—/(]+$/u, "")}…`;
}

/**
 * What handing in the whole test from an earlier section costs, in the submit
 * dialog: "You haven't opened Reasoning or GA yet. Their 5 questions will count
 * as skipped." The names are the ones on the section tabs (shortName), so she
 * finds them on the row above; three or more are counted, not listed. null
 * when no section with questions is left unopened.
 */
export function unopenedLine(unopened: CtUnopened): string | null {
    const names = unopened.names.map(shortName);
    if (names.length === 0 || unopened.questions <= 0) return null;
    const which = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} or ${names[1]}` : `the ${names.length} sections after this one`;
    const whose = names.length === 1 ? "Its" : "Their";
    const count = `${fmtInt(unopened.questions)}${NBSP}${pluralWord(unopened.questions, "question", "questions")}`;
    return `You haven't opened ${which} yet. ${whose} ${count} will count as skipped.`;
}

/** What the screen reader hears when the clock crosses a mark. */
export function minutesLeftLine(threshold: 300 | 60): string {
    return threshold === 300 ? "5 minutes left." : "1 minute left.";
}

// ── Layout shared by the two full-screen states (SectionChangeScreen, TimeUpScreen) ──

/** The column both full-screen states share (this one and TimeUpScreen). */
export const FULL_SCREEN_COLUMN =
    "mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-10 sm:py-16 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200 motion-reduce:duration-100";

/** The icon tile at the head of both full-screen states. */
export const FULL_SCREEN_ICON = "flex h-12 w-12 items-center justify-center rounded-2xl border border-[#6C3EF4]/20 bg-[#6C3EF4]/10 text-[#6C3EF4]";
