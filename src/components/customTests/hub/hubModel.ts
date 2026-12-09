/**
 * hubModel.ts — the hub's pure decisions (UX 3.1, 3.2, 4.11): which exam the
 * Start fast rows are for, what the fact card says, which subjects get a row,
 * which open sitting the Continue card shows. No React, so the page and its
 * test read the same rules.
 */
import type { CtBank, CtBankCategory, CtList, CtScope, CtTestSummary, CtTree } from "@/lib/customTests/types";
import { bankCategories, buildTreeIndex, defaultLanguage } from "@/lib/customTests/tree";
import { fmtInt, plural, pluralWord } from "@/lib/customTests/format";
import { DEFAULT_N, suggestedMinutes } from "@/lib/customTests/setup";

/** localStorage: the exam the hub's chip last chose (UX 3.1). */
export const HUB_CATEGORY_KEY = "ct-hub-cat";
/** A Start fast row needs at least this many questions behind it. */
export const START_FAST_MIN = 10;
/** Subject rows before "All {n} subjects". */
export const SUBJECT_ROWS = 4;
/** "My custom tests" shows this many before "Show all {n}". */
export const CARDS_SHOWN = 10;
/** …and this many in three columns (from 1024 px), so the last row is never one card alone. */
export const CARDS_SHOWN_THREE_UP = 9;

/**
 * A count never leaves its unit alone on the next line ("160 questions",
 * "3 exams", "12 Q"), and an exam's name is one word to the eye ("SSC MTS"
 * never splits into "SSC / MTS"): the library's one pair of helpers, under the
 * hub's names.
 */
export { keepTogether as holdUnits, holdPhrase as holdName } from "@/lib/customTests/format";

export function readHubCategory(): string | null {
    try {
        return window.localStorage.getItem(HUB_CATEGORY_KEY);
    } catch {
        return null;
    }
}

export function writeHubCategory(key: string) {
    try {
        window.localStorage.setItem(HUB_CATEGORY_KEY, key);
    } catch {
        // Private mode or blocked storage: the chip still works for this visit.
    }
}

/** The chosen exam if the bank still has it, else the last one used, else the one with most questions. */
export function pickHubCategory(bank: CtBank | null | undefined, chosen: string | null, stored: string | null): CtBankCategory | null {
    const cats = bankCategories(bank);
    if (cats.length === 0) return null;
    const byKey = (key: string | null) => (key ? cats.find((c) => c.key === key) ?? null : null);
    return byKey(chosen) ?? byKey(stored) ?? cats.reduce((best, c) => (c.questions > best.questions ? c : best), cats[0]);
}

/** "630 questions from 7 SSC MTS papers" / "12,480 questions from 140 papers in 22 exams". */
export function factLine(bank: CtBank | null | undefined): string | null {
    const cats = bankCategories(bank);
    if (cats.length === 0) return null;
    const q = cats.reduce((t, c) => t + c.questions, 0);
    const p = cats.reduce((t, c) => t + c.papers, 0);
    const questions = `${fmtInt(q)} ${pluralWord(q, "question", "questions")}`;
    if (cats.length === 1) return `${questions} from ${fmtInt(p)} ${cats[0].name} ${pluralWord(p, "paper", "papers")}`;
    return `${questions} from ${fmtInt(p)} ${pluralWord(p, "paper", "papers")} in ${fmtInt(cats.length)} exams`;
}

/**
 * The scope the hub asks the tree for: one exam, its default language, no
 * filters. It is the builder's own first scope for that exam, so the builder
 * finds the tree already cached (ctKeys.tree ignores the nodes).
 */
export function hubTreeScope(bank: CtBank | null | undefined, category: string | null): CtScope | null {
    if (!category) return null;
    const language = defaultLanguage(bank, [category]);
    if (!language) return null;
    return {
        categories: [category],
        language,
        nodes: null,
        paper_types: null,
        years: null,
        papers: null,
        answer_types: null,
        history: "any",
    };
}

/** Questions the category has in the hub's language. */
export function categoryQuestions(category: CtBankCategory | null, language: string | null): number {
    if (!category) return 0;
    return category.languages.find((l) => l.code === language)?.questions ?? category.questions;
}

export type HubSubjectRow = { key: string; name: string; n: number };

/**
 * What a ready-made row gives, not what the bank holds (section 12 rule 5:
 * show the result). The builder opens a subject row at 25 questions (fewer
 * when the subject has fewer, never over the admin's most) and the time the
 * exam's pace suggests for that many: "25 questions · 25 min".
 */
export function subjectTestLine(available: number, paceSeconds: number | null, limits: { max_questions: number; max_minutes: number }): string {
    const n = Math.max(1, Math.min(DEFAULT_N, available, limits.max_questions));
    return `${plural(n, "question", "questions")} · ${fmtInt(suggestedMinutes(n, paceSeconds, limits.max_minutes))} min`;
}

/** Quick 10's line: what it holds and what is different about it (Practice mode, no timer). */
export const QUICK_LINE = "10 mixed questions · see each answer as you go";

/** Subjects with at least ten questions, in tree order, first four; and how many subjects there are in all. */
export function subjectRows(tree: CtTree | null | undefined): { rows: HubSubjectRow[]; more: number | null } {
    const index = buildTreeIndex(tree);
    const all = index.subjects.map((mkey) => index.rows.get(mkey)).filter((row) => row && row.n > 0);
    const eligible = all.filter((row) => row && row.n >= START_FAST_MIN);
    const rows = eligible.slice(0, SUBJECT_ROWS).map((row) => ({ key: row!.mkey, name: row!.name, n: row!.n }));
    return { rows, more: eligible.length > SUBJECT_ROWS ? all.length : null };
}

/** The open sitting the Continue card resumes: the most recently active one. */
export function continueTest(list: CtList | null | undefined): CtTestSummary | null {
    const open = (list?.tests ?? []).filter((t) => t.active);
    if (open.length === 0) return null;
    return open.reduce((best, t) => (Date.parse(t.updated_at) > Date.parse(best.updated_at) ? t : best), open[0]);
}

/** When the open sitting's clock runs out: its section's clock under sectional timing. Null = no timer. */
export function continueDeadline(test: CtTestSummary): string | null {
    const active = test.active;
    if (!active) return null;
    if (test.timing === "sections") return active.section_deadline_at;
    if (test.timing === "total") return active.deadline_at;
    return null;
}

/** Whole minutes a saved test runs for (a sectional test: its sections' clocks together); null with no timer. */
export function testMinutes(test: Pick<CtTestSummary, "timing" | "total_seconds" | "sections">): number | null {
    if (test.timing === "total") return test.total_seconds ? Math.round(test.total_seconds / 60) : null;
    if (test.timing === "sections") {
        const seconds = test.sections.reduce((t, s) => t + (s.seconds ?? 0), 0);
        return seconds > 0 ? Math.round(seconds / 60) : null;
    }
    return null;
}

/** "My custom tests · 6", or "· 96 of 100" once the student is within a tenth of the limit. */
export function myTestsHeading(count: number, maxSaved: number): string {
    if (count >= Math.ceil(maxSaved * 0.9)) return `My custom tests · ${fmtInt(count)} of ${fmtInt(maxSaved)}`;
    return `My custom tests · ${fmtInt(count)}`;
}
