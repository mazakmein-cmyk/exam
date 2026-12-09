/**
 * resultModel.ts — the words and numbers of the result page (docs/custom-tests-ux.md
 * 3.15, 3.16), worked out from custom_test_result's answer.
 *
 * Pure: no React, no Supabase. The page and its pieces only draw what these
 * return, so the sentence under the tiles and the counts on the filter chips
 * can never be worked out two different ways.
 *
 * No marks, no rank, no percentile anywhere: the owner ruled them out. The
 * result is right, wrong and skipped, and everything here is one of those or
 * a sum of them.
 */
import { normalizeAnswerText } from "@/lib/answerNormalize.js";
import { categoriesLabel, shareText } from "@/lib/customTests/names";
import { fmtAboutPerQuestion, fmtClock, fmtInt, plural } from "@/lib/customTests/format";
import type {
    CtBreakdownRow,
    CtResult,
    CtResultSummary,
    CtReviewQuestion,
    CtTestSummary,
    CtTopicRow,
    CtVerdict,
} from "@/lib/customTests/types";

/** One row of a bar list: a section or a topic. */
export type CtBarRow = { key: string; name: string; correct: number; wrong: number; skipped: number; total: number };

export type ReviewFilter = "all" | "wrong" | "skipped" | "right";

export const REVIEW_FILTERS: { key: ReviewFilter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "wrong", label: "Wrong" },
    { key: "skipped", label: "Skipped" },
    // "Correct", as on the tiles above it (UX 12 rule 2: one word for one thing).
    { key: "right", label: "Correct" },
];

export const REVIEW_PAGE_SIZE = 20;
export const TOPICS_SHOWN = 5;

/** Correct ÷ answered, as a whole percent; null when nothing was answered. */
export function accuracyOf(result: Pick<CtResultSummary, "correct" | "wrong">): number | null {
    const answered = result.correct + result.wrong;
    return answered > 0 ? Math.round((result.correct / answered) * 100) : null;
}

/** "77% accuracy on the 22 you answered" / "You didn't answer any questions." */
export function accuracyLine(result: Pick<CtResultSummary, "correct" | "wrong">): string {
    const accuracy = accuracyOf(result);
    if (accuracy === null) return "You didn't answer any questions.";
    return `${accuracy}% accuracy on the ${fmtInt(result.correct + result.wrong)} you answered`;
}

/**
 * The clock the sitting ran against, in seconds, or null when it had none.
 * Both kinds are the sitting's own snapshot (the test's clocks may have been
 * changed since): a whole-test clock is `total_seconds`, section clocks are
 * `section_seconds` added up. The test's are a fallback only.
 */
export function timeLimitOf(attempt: CtResult["attempt"], test: CtTestSummary | null): number | null {
    if (attempt.timing === "total") return attempt.total_seconds ?? test?.total_seconds ?? null;
    if (attempt.timing === "sections") {
        const own = Array.isArray(attempt.section_seconds) ? attempt.section_seconds : null;
        const sum = own
            ? own.reduce((t, s) => t + (Number.isFinite(s) ? s : 0), 0)
            : (test?.sections ?? []).reduce((t, s) => t + (s.seconds ?? 0), 0);
        return sum > 0 ? sum : null;
    }
    return null;
}

/**
 * "Took 21:40 of 25:00 · about 52 s a question" when there was a timer, else
 * "Took 21:40 · about 52 s a question" — never a bare "21:40 of 25:00"
 * (UX 12 rule 5). Seconds a question = time spent ÷
 * questions asked.
 */
export function timeLine(result: CtResultSummary, limit: number | null): string {
    const spent = fmtClock(result.time_spent_seconds);
    // "about 0 s a question" says nothing true (a sitting handed in at once): no pace then.
    const perQuestion = result.total > 0 ? Math.round(Math.max(0, result.time_spent_seconds) / result.total) : 0;
    const pace = perQuestion > 0 ? ` · ${fmtAboutPerQuestion(result.time_spent_seconds, result.total)}` : "";
    return limit ? `Took ${spent} of ${fmtClock(limit)}${pace}` : `Took ${spent}${pace}`;
}

/**
 * The topic list's heading: "Where it went wrong" — unless nothing did, when
 * a list of all-green rows under that heading would claim otherwise.
 */
export function topicsTitle(result: Pick<CtResultSummary, "wrong">): string {
    return result.wrong > 0 ? "Where it went wrong" : "Topic by topic";
}

/**
 * The one line under "Where it went wrong", saying what the list is and its
 * order (UX 12 rule 8); null under "Topic by topic", which says it itself.
 */
export function topicsLine(result: Pick<CtResultSummary, "wrong">): string | null {
    return result.wrong > 0 ? "Each topic in your test, most wrong first." : null;
}

/** "2 questions weren't asked — their paper was removed." — or null. */
export function unavailableLine(unavailable: number): string | null {
    if (!unavailable || unavailable <= 0) return null;
    if (unavailable === 1) return "1 question wasn't asked — its paper was removed.";
    return `${fmtInt(unavailable)} questions weren't asked — their paper was removed.`;
}

/** The deepest approved name a topic row has. */
export function topicName(row: Pick<CtTopicRow, "subject" | "chapter" | "topic">): string {
    return row.topic ?? row.chapter ?? row.subject ?? "No topic yet";
}

/** Topics, most wrong first; then most skipped; otherwise as the server sent them (largest first). */
export function topicBars(topics: CtTopicRow[]): CtBarRow[] {
    return topics
        .map((t, i) => ({
            i,
            row: {
                key: `${t.subject ?? ""}/${t.chapter ?? ""}/${t.topic ?? ""}`,
                name: topicName(t),
                correct: t.correct,
                wrong: t.wrong,
                skipped: t.skipped,
                total: t.total,
            },
        }))
        .sort((a, b) => b.row.wrong - a.row.wrong || b.row.skipped - a.row.skipped || a.i - b.i)
        .map((x) => x.row);
}

/** Sections in the order they were taken. */
export function sectionBars(sections: CtBreakdownRow[]): CtBarRow[] {
    return sections.map((s, i) => ({ key: `section-${i}`, ...s }));
}

/**
 * The questions the review lists. A question whose paper was taken down
 * before the student submitted was never asked: it is in none of the three
 * numbers, so it is not a row either (the sentence under the tiles counts
 * it). One taken down AFTER the submit was asked and graded, and keeps its
 * row and its verdict, without content.
 *
 * Grading writes `k` onto every answer it judged, so an answer with no `k`
 * on an unavailable question is one that was never graded — never asked.
 */
export function reviewRows(questions: CtReviewQuestion[], unavailable: number): CtReviewQuestion[] {
    if (!unavailable) return questions;
    let notAsked = 0;
    return questions.filter((q) => {
        if (q.available || q.verdict !== "skipped" || notAsked >= unavailable) return true;
        const graded = !!q.answer && Object.prototype.hasOwnProperty.call(q.answer, "k");
        if (graded) return true;
        notAsked += 1;
        return false;
    });
}

/**
 * The other half of reviewRows: the questions that were never asked (their
 * paper left before the submit). The list draws each as a one-line stub in
 * its place, so the numbering runs on without a silent gap.
 */
export function notAskedRows(questions: CtReviewQuestion[], unavailable: number): CtReviewQuestion[] {
    if (!unavailable) return [];
    const asked = new Set(reviewRows(questions, unavailable).map((q) => q.id));
    return questions.filter((q) => !asked.has(q.id));
}

/** "Q 3 · Not asked — its paper was removed": a stub's words, after its number. */
export const NOT_ASKED_SHORT = "Not asked — its paper was removed";

/** "Grammar · 3 questions": a section's heading in the review. */
export function sectionHeading(name: string, count: number): string {
    return `${name} · ${plural(count, "question", "questions")}`;
}

const FILTER_VERDICT: Record<Exclude<ReviewFilter, "all">, CtVerdict> = { wrong: "wrong", skipped: "skipped", right: "right" };

export function matchesFilter(q: Pick<CtReviewQuestion, "verdict">, filter: ReviewFilter): boolean {
    return filter === "all" || q.verdict === FILTER_VERDICT[filter];
}

export function filterCounts(rows: Pick<CtReviewQuestion, "verdict">[]): Record<ReviewFilter, number> {
    const counts: Record<ReviewFilter, number> = { all: rows.length, wrong: 0, skipped: 0, right: 0 };
    for (const q of rows) {
        if (q.verdict === "wrong") counts.wrong += 1;
        else if (q.verdict === "right") counts.right += 1;
        else counts.skipped += 1;
    }
    return counts;
}

/**
 * The thumb bar's purple button: the wrong ones when there are any, else the
 * skipped ones, else nothing to practise (the bar then offers a new test).
 */
export type PractiseOffer = { label: string; n: number } | null;

export function practiseOffer(result: Pick<CtResultSummary, "wrong" | "skipped">): PractiseOffer {
    if (result.wrong > 0) return { label: `Practise my ${fmtInt(result.wrong)} wrong`, n: result.wrong };
    if (result.skipped > 0) return { label: `Practise my ${fmtInt(result.skipped)} skipped`, n: result.skipped };
    return null;
}

/**
 * What can still be practised from a result: its wrong and skipped answers
 * whose papers are still there. A question removed since the sitting keeps its
 * row and its verdict (the numbers on the tiles never change), but a mistakes
 * test cannot draw it — and "Practise my 3 wrong" for three questions that are
 * all gone would build nothing. The offer counts only what the server can
 * still hand out.
 */
export function practisable(rows: Pick<CtReviewQuestion, "verdict" | "available">[]): Pick<CtResultSummary, "wrong" | "skipped"> {
    let wrong = 0;
    let skipped = 0;
    for (const q of rows) {
        if (!q.available) continue;
        if (q.verdict === "wrong") wrong += 1;
        else if (q.verdict === "skipped") skipped += 1;
    }
    return { wrong, skipped };
}

/** What a share carries before its link: "Try this SSC MTS test I made on MockSetu: 25 questions, 25 min." */
export function shareMessage(test: Pick<CtTestSummary, "categories" | "question_count" | "total_seconds" | "sections" | "timing">): string {
    const seconds =
        test.timing === "sections" ? test.sections.reduce((t, s) => t + (s.seconds ?? 0), 0) : test.timing === "total" ? test.total_seconds ?? 0 : 0;
    const minutes = seconds > 0 ? Math.round(seconds / 60) : null;
    return shareText({ category: categoriesLabel(test.categories), n: test.question_count, minutes, link: "" }).trim();
}

/**
 * "Q 13" — and the verdict as a word, never a colour alone. Its mark is a
 * lucide icon (ReviewRow's Verdict), never a typed glyph: no font this app
 * loads has ✓ or ✗, and the fallback drew ✗ like a Greek χ.
 */
export const VERDICT_WORDS: Record<CtVerdict, { word: string }> = {
    right: { word: "Correct" },
    wrong: { word: "Wrong" },
    skipped: { word: "Skipped" },
};

/**
 * The time the student spent on a question, with its unit — "58 s", "1 min 3 s",
 * "2 min" — never a bare "0:58" (UX 12 rule 5). Null when none was counted.
 */
export function questionTime(q: Pick<CtReviewQuestion, "answer">): string | null {
    const t = q.answer?.t;
    if (typeof t !== "number" || !Number.isFinite(t) || t < 0) return null;
    const whole = Math.round(t);
    const min = Math.floor(whole / 60);
    const sec = whole % 60;
    if (min === 0) return `${sec} s`;
    return sec === 0 ? `${fmtInt(min)} min` : `${fmtInt(min)} min ${sec} s`;
}

/** "from MTS 2024 · Q 31" — the paper a question came from and its number there. */
export function sourceLine(source: { name: string; number: number | null }): string {
    return source.number != null ? `from ${source.name} · Q ${source.number}` : `from ${source.name}`;
}

/** What the list says once, above its rows, when some questions' papers are gone. */
export const REMOVED_LINE = "This question's paper was removed by its creator. Your answer counted at the time.";

/** The sentence above the list for `n` such rows: the spec's own for one, its plural for more. */
export function removedNotice(n: number): string | null {
    if (n <= 0) return null;
    if (n === 1) return REMOVED_LINE;
    return `${fmtInt(n)} questions' papers were removed by their creator. Your answers counted at the time.`;
}

/** What such a row says in place of its question. */
export const REMOVED_SHORT = "Paper removed";

const scalar = (v: unknown): v is string | number => typeof v === "string" || typeof v === "number";

/**
 * True when the two graders would trim `v` differently: the database's btrim
 * takes only plain spaces off the ends, JavaScript's trim (inside
 * normalizeAnswerText) every kind of space — a no-break space, a tab, a line
 * break. Such an answer cannot be re-graded here.
 */
const trimsDifferently = (v: unknown): boolean => {
    if (Array.isArray(v)) return v.some(trimsDifferently);
    if (typeof v !== "string") return false;
    const s = v.normalize("NFC");
    return s.trim() !== s.replace(/^ +| +$/g, "");
};

/**
 * Would `selected` be right against `correct` today? The same comparison the
 * database grades with (grade_mock_answer over mock_answer_norm, whose client
 * copy is normalizeAnswerText): a key list matches as a set, an {answer} or
 * {value} key by its inner value, anything else by its normalised text. Null
 * when it cannot be told here (nothing answered, no key, a shape the two
 * graders might read differently, or spaces at an end they trim differently),
 * so a row is never second-guessed on a hunch.
 */
export function gradeNow(correct: unknown, selected: unknown): boolean | null {
    if (selected == null || (typeof selected === "string" && !selected.trim()) || (Array.isArray(selected) && selected.length === 0)) return null;
    if (correct == null || correct === "") return null;
    if (trimsDifferently(selected) || trimsDifferently(correct)) return null;
    if (typeof correct === "object" && !Array.isArray(correct)) {
        const key = correct as { answer?: unknown; value?: unknown };
        if (trimsDifferently(key.answer) || trimsDifferently(key.value)) return null;
    }
    if (Array.isArray(correct)) {
        const picked = Array.isArray(selected) ? selected : [selected];
        if (!correct.every(scalar) || !picked.every(scalar)) return null;
        const a = picked.map(normalizeAnswerText).sort();
        const b = correct.map(normalizeAnswerText).sort();
        return a.length === b.length && a.every((x, i) => x === b[i]);
    }
    if (typeof correct === "object") {
        const key = correct as { answer?: unknown; value?: unknown };
        const inner = key.answer != null ? key.answer : key.value;
        if (!scalar(inner) || !scalar(selected)) return null;
        const n = normalizeAnswerText(inner);
        return n !== "" && n === normalizeAnswerText(selected);
    }
    if (!scalar(correct) || !scalar(selected)) return null;
    return normalizeAnswerText(correct) === normalizeAnswerText(selected);
}

/**
 * The verdict is the one stored when the test was graded, and it stands. The
 * key shown beside it is today's. When a creator has corrected the key since,
 * the two disagree — "✓ Right" over a pick marked wrong — and the row must say
 * why rather than contradict itself. The sentence, or null when they agree.
 */
export function keyChangedLine(q: Pick<CtReviewQuestion, "available" | "verdict" | "correct_answer" | "answer">): string | null {
    if (!q.available || q.verdict === "skipped") return null;
    const now = gradeNow(q.correct_answer, q.answer?.a);
    if (now === null || now === (q.verdict === "right")) return null;
    return `This question's answer was corrected after your test. Your answer counted as ${VERDICT_WORDS[q.verdict].word.toLowerCase()} at the time; the answer shown is the corrected one.`;
}

/** "Show all 7 topics". */
export function showAllLabel(n: number): string {
    return `Show all ${plural(n, "topic", "topics")}`;
}
