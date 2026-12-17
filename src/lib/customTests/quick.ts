/**
 * quick.ts — the shortcuts that fill the builder and open it on Set up
 * (docs/custom-tests-ux.md 4.11): Quick 10, one subject, "New questions, same
 * recipe", and the rule that picks the hub's "Your mistakes" card.
 *
 * A shortcut is only ever a filled-in draft (UX principle 4): the same screens
 * show it, every line one tap from its control. Pure.
 */
import type { CtBank, CtList, CtQuestion, CtTestDetail, CtTestSummary, CtLastResult, CtTree, CtToday } from "./types";
import type { CtDraft, CtQuestionRef } from "./draft";
import { EMPTY_FILTERS, PREFER_NOT_MAX, newDraft, questionRef } from "./draft";
import {
    buildTreeIndex,
    collapseAllSubjects,
    defaultLanguage,
    minimalCover,
    nodeInfoFor,
    toggleRow,
} from "./tree";
import { limitsOf, paceFor, suggestedMinutes } from "./setup";
import { restoreSections } from "./sections";
import { mistakesCardLine } from "./names";
import { plural } from "./format";
import { findCategory } from "./tree";
import { buildSections } from "./setup";
import type { AskDraftInput, AskDraftResult, AskHandoffSpec } from "./ask/types";
import { ASK_QUICK, ASK_QUICK_AI } from "./ask/types";
import { pickNodes, splitHolds } from "./ask/handoff";
import { handoffTopicsGoneNamed } from "./ask/copy";

/** Quick 10 turns history to "Not seen before" once there are this many unseen questions. */
const QUICK_UNSEEN_MIN = 10;
/** askDraft: at most this many of the spec's lines, each at most this long (the window writes one or two short ones). */
const ASK_HANDOFF_LINES_MAX = 4;
const ASK_HANDOFF_LINE_MAX = 300;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type CtQuickInput = {
    bank: CtBank | null | undefined;
    /** The tree for the hub category in its language, no filters (the hub already holds it). */
    tree: CtTree | null | undefined;
    /** The hub's category key. */
    category: string;
    token: string;
};

export type CtQuickResult = { draft: CtDraft; messages: string[] };

/** `?quick=quick10` / `?quick=subject:<key>`. Null when the shortcut cannot be honoured. */
export function quickDraft(kind: string, input: CtQuickInput): CtQuickResult | null {
    const language = defaultLanguage(input.bank, [input.category]);
    if (!language) return null;
    const base = newDraft(input.token, { categories: [input.category], language });

    if (kind === "quick10") {
        const unseen = input.tree?.facets?.history?.unseen ?? 0;
        return {
            draft: {
                ...base,
                filters: { ...EMPTY_FILTERS, history: unseen >= QUICK_UNSEEN_MIN ? "unseen" : "any" },
                n: 10,
                mode: "practice",
                time: { kind: "none", minutes: 10, forN: null },
                quick: "quick10",
            },
            messages: [],
        };
    }

    if (kind.startsWith("subject:")) {
        const key = kind.slice("subject:".length);
        const index = buildTreeIndex(input.tree);
        const row = index.rows.get(key);
        if (!row || row.level !== 2) return null;
        const picked = toggleRow(index, key, []);
        return {
            draft: { ...base, nodes: picked.nodes, nodeInfo: picked.nodeInfo, mode: "exam", quick: kind },
            messages: [],
        };
    }
    return null;
}

/**
 * "New questions, same recipe": the saved recipe, the questions it drew last
 * time to avoid, and no pins (a recipe never keeps them). `tree` is the tree
 * for the recipe's own scope; ticks it no longer has are dropped and named.
 * Sections come back as they were (sections.ts restoreSections): the app's
 * division when they are what the app would propose for these picks, else
 * the student's own with the same names, contents, counts and clocks.
 * `removedCards` are the cards of the recipe's left-out ids and of the
 * questions to avoid (custom_test_questions with ids); null when they could
 * not be looked up. `earlier`: the questions of the tests this one was itself
 * built again from (its line, newest first), so a third "New questions" does
 * not hand back the first test's questions while some were never had.
 */
export function recipeDraft(
    test: CtTestDetail,
    tree: CtTree | null | undefined,
    bank: CtBank | null | undefined,
    token: string,
    removedCards: CtQuestion[] | null = null,
    earlier: string[] = [],
): CtQuickResult {
    const recipe = test.recipe;
    const scope = recipe.scope;
    const index = buildTreeIndex(tree);
    const messages: string[] = [];

    const asked = scope.nodes ?? [];
    const missing = asked.filter((id) => !index.nodes.has(id));
    // A section of the student's own may hold a topic below a pick, so a
    // section can lose everything while every pick still exists.
    const sectionLost = recipe.sections.some((s) => (s.nodes ?? []).some((id) => !index.nodes.has(id)));
    if (missing.length || sectionLost) {
        const names = recipe.sections
            .filter((s) => s.nodes && s.nodes.length > 0 && s.nodes.every((id) => !index.nodes.has(id)))
            .map((s) => s.name);
        messages.push(
            names.length
                ? `Some topics in this test no longer exist: ${names.join(", ")}.`
                : "Some topics in this test no longer exist.",
        );
    }
    const keptIds = asked.filter((id) => index.nodes.has(id));
    const nodes = collapseAllSubjects(index, minimalCover(keptIds, index));
    const nodeInfo = Object.fromEntries(nodes.map((id) => [id, nodeInfoFor(id, index)]).filter(([, v]) => v));

    // The recipe keeps the ids it left out; their cards (looked up by the
    // caller) say where each one sits, so each comes off only the count it
    // belongs to. One the bank no longer has is dropped: there is nothing of
    // it to leave out. Without the cards each is kept for the server and
    // counted nowhere.
    const cardOf = new Map((removedCards ?? []).map((q) => [q.id, q]));
    const removed: CtQuestionRef[] = [];
    for (const id of recipe.removed ?? []) {
        const card = cardOf.get(id);
        if (card) removed.push(questionRef(card));
        else if (!removedCards) removed.push({ id, node_id: null, type: null, year: null, exam_id: null, answer_type: null, unknown: true });
    }

    const preferNot = [...new Set([...(test.section_question_ids ?? []).flat(), ...earlier])].slice(0, PREFER_NOT_MAX);
    const total = recipe.sections.reduce((t, s) => t + (s.count || 0), 0) || test.question_count;
    const limits = limitsOf(bank);
    const pace = paceFor(bank, scope.categories);
    const suggested = suggestedMinutes(total, pace.seconds, limits.max_minutes);

    let time: CtDraft["time"];
    if (recipe.timing.kind === "none") time = { kind: "none", minutes: suggested, forN: null };
    else if (recipe.timing.kind === "total") {
        const minutes = Math.max(1, Math.round(recipe.timing.seconds / 60));
        time = minutes === suggested ? { kind: "suggested", minutes, forN: null } : { kind: "own", minutes, forN: total };
    } else time = { kind: "suggested", minutes: suggested, forN: null };

    const base: CtDraft = {
        ...newDraft(token, { categories: scope.categories, language: scope.language }),
        nodes,
        nodeInfo,
        filters: {
            paper_types: scope.paper_types ?? [],
            years: scope.years ?? [],
            papers: scope.papers ?? [],
            answer_types: scope.answer_types ?? [],
            history: scope.history ?? "any",
        },
        removed,
        n: total,
        nTouched: true,
        time,
        mode: recipe.mode,
        preferNot,
        // Where the questions it had sit, so Set up can say how many can be new.
        // One the bank no longer has cannot come back: it is not counted.
        preferRefs: removedCards ? preferNot.flatMap((id) => (cardOf.has(id) ? [questionRef(cardOf.get(id)!)] : [])) : null,
        fromTest: test.id,
    };

    // A split test: the app's division when the saved sections are exactly
    // what the app proposes for these picks, else the student's own, as they
    // were (UX 11.6). Fewer than two left (a topic gone, or a test saved by the
    // first version with one section of its own): a test without sections.
    const timing = recipe.timing.kind === "sections" ? "sections" : "total";
    const split = recipe.sections.some((s) => (s.nodes ?? []).length > 0);
    const sections = split ? restoreSections(base, { index, bank, ready: true }, recipe.sections, timing) : null;
    if (!sections) {
        if (timing !== "sections") return { draft: base, messages };
        // Its clocks become one clock: the time it had in all.
        const seconds = recipe.sections.reduce((t, s) => t + (s.seconds ?? 0), 0);
        const minutes = seconds > 0 ? Math.min(limits.max_minutes, Math.max(1, Math.round(seconds / 60))) : suggested;
        const own: CtDraft["time"] = minutes === suggested ? { kind: "suggested", minutes, forN: null } : { kind: "own", minutes, forN: total };
        return { draft: { ...base, time: own }, messages };
    }
    const draft: CtDraft = { ...base, sections, n: sections.list.reduce((t, s) => t + s.count, 0) };
    return { draft, messages };
}

// ── "Create custom test with AI": the hand-off (contract 9.3) ───────────────

/**
 * The draft "Your test" opens with after the window's "See your test →".
 * `input.tree` is the tree for the spec's categories and language with no
 * filters and no nodes (a filter cannot make a chosen row look gone). Rows are
 * added as the provider's addRow adds them (ask/handoff.ts pickNodes); rows
 * the tree no longer has are dropped and named. Null when the bank has no
 * such category or language, or no row is left of a spec that was not the
 * whole exam (the builder then shows "Your typed request did not come through").
 */
export function askDraft(spec: AskHandoffSpec, input: AskDraftInput): AskDraftResult | null {
    if (!spec || spec.v !== 1 || !Array.isArray(spec.categories) || spec.categories.length === 0) return null;
    // An exam named twice (a spec written by hand) is one exam.
    const categories = [...new Set(spec.categories)];
    for (const key of categories) {
        const cat = findCategory(input.bank, key);
        if (!cat || !cat.languages.some((l) => l.code === spec.language)) return null;
    }
    const index = buildTreeIndex(input.tree);
    const picked = pickNodes({ rows: spec.rows ?? [], except: spec.except ?? [] }, index);
    if (picked.empty) return null;

    const limits = limitsOf(input.bank);
    const pace = paceFor(input.bank, categories);
    const n = Math.max(1, Math.round(spec.n));
    const suggested = suggestedMinutes(n, pace.seconds, limits.max_minutes);
    let time: CtDraft["time"];
    // The window writes a number already clamped. One past the limit (written by
    // hand, or the admin lowered the limit meanwhile) shows as the limit on Your
    // test: an own time is for that number, or a stray "Use N min" would show.
    if (spec.time.kind === "own") time = { kind: "own", minutes: Math.min(limits.max_minutes, Math.max(1, Math.round(spec.time.minutes))), forN: Math.min(n, limits.max_questions) };
    else if (spec.time.kind === "none") time = { kind: "none", minutes: suggested, forN: null };
    else time = { kind: "suggested", minutes: suggested, forN: null };

    let draft: CtDraft = {
        ...newDraft(input.token, { categories, language: spec.language }),
        nodes: picked.nodes,
        nodeInfo: picked.nodeInfo,
        filters: { ...EMPTY_FILTERS, ...spec.filters, papers: [] },
        n,
        nTouched: true,
        time,
        mode: spec.mode === "practice" ? "practice" : "exam",
        quick: spec.ai ? ASK_QUICK_AI : ASK_QUICK,
    };

    // Per-subject numbers: the app's own sections, each set to its part (only when they hold it exactly).
    if (spec.split && spec.split.length >= 2) {
        const total = spec.split.reduce((t, p) => t + p.questions, 0);
        const sections = buildSections({ ...draft, n: total }, { index, bank: input.bank, ready: true }, total);
        const byKey = new Map(spec.split.map((p) => [p.row.mkey, p.questions]));
        // The tree may have changed since the window checked it: each part must still fit its section.
        const holds = splitHolds(spec.split, { all: (spec.rows ?? []).length === 0, rows: spec.rows ?? [], except: spec.except ?? [] }, index) != null;
        const fits =
            holds &&
            total <= limits.max_questions &&
            sections &&
            !sections.own &&
            (sections.split === "subject" || sections.split === "chapter") &&
            sections.list.length === byKey.size &&
            sections.list.every((s) => byKey.has(s.key));
        if (fits) {
            const list = sections.list.map((s) => {
                const count = byKey.get(s.key) as number;
                return { ...s, count, minutes: suggestedMinutes(count, pace.seconds, limits.max_minutes) };
            });
            draft = { ...draft, n: total, sections: { ...sections, list }, time: time.kind === "own" ? { ...time, forN: total } : time };
        }
    }

    // The window writes one or two lines; a spec written by hand cannot fill
    // Your test with notices.
    const messages = [...new Set((spec.lines ?? []).filter((l) => typeof l === "string" && l.trim() !== "" && l.length <= ASK_HANDOFF_LINE_MAX))].slice(0, ASK_HANDOFF_LINES_MAX);
    if (picked.missing.length) messages.push(handoffTopicsGoneNamed(picked.missing));
    return { draft, messages };
}

// ── The hub's "Your mistakes" card ───────────────────────────────────────────

export type CtMistakesCard = { test: CtTestSummary; attempt: CtLastResult; line: string };

/**
 * The most recent submitted result of the last seven days with at least one
 * wrong answer, read from the list alone — unless a mistakes test was already
 * built from it. No custom result, no card.
 */
export function pickMistakesCard(list: CtList | null | undefined, now: number = Date.now()): CtMistakesCard | null {
    const tests = list?.tests ?? [];
    const used = new Set(tests.map((t) => t.from_attempt).filter(Boolean));
    let best: CtMistakesCard | null = null;
    for (const test of tests) {
        const last = test.last;
        if (!last || last.wrong < 1 || used.has(last.attempt_id)) continue;
        const at = Date.parse(last.submitted_at);
        if (!Number.isFinite(at) || now - at > WEEK_MS) continue;
        if (!best || at > Date.parse(best.attempt.submitted_at)) {
            best = { test, attempt: last, line: mistakesCardLine(last.wrong, test.name, last.submitted_at) };
        }
    }
    return best;
}

/**
 * The daily limit reached: Build, Start fast and "same recipe" are disabled
 * under this line; "Same questions again" stays.
 */
export function dailyLimitLine(today: CtToday | null | undefined, maxPerDay: number): string | null {
    if (!today || today.left > 0) return null;
    // The admin may set the limit to 1: "You've built 1 test today".
    return `You've built ${plural(maxPerDay, "test", "tests")} today, the daily limit. You can still take any saved test again. New tests open again at midnight.`;
}
