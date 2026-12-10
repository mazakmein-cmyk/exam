/**
 * setup.ts — everything the builder works out from the draft: what can be
 * drawn, how many questions and how long, the sections, the thin and empty
 * states and what to offer instead, and what happens to Your test when step 1
 * changes (docs/custom-tests-ux.md 4.2, 4.5–4.8, 4.10).
 *
 * `deriveBuilder` is the one place the numbers come from: the receipt, the
 * buttons, the chips and the create call all read the same object, so "See 137
 * questions" and the 137 the server is asked for cannot disagree.
 *
 * Pure: no React, no Supabase.
 */
import type { CtBank, CtFacets, CtLimits, CtRefused, CtSectionRecipe, CtTiming } from "./types";
import { CT_DEFAULT_LIMITS } from "./types";
import type {
    CtCreatePlan,
    CtDraft,
    CtDraftFilters,
    CtDraftSection,
    CtDraftSections,
    CtFacetKey,
    CtQuestionRef,
} from "./draft";
import { activeFacets, withoutFacet } from "./draft";
import type { CtSectionGroup, CtSelectionPart, CtTreeIndex } from "./tree";
import {
    KEY_SEP,
    findCategory,
    matchCount,
    minimalCover,
    nodeInfoFor,
    refInScope,
    refUnder,
    selectionParts,
} from "./tree";
import { autoName, categoriesLabel, cutAtWord, sectionDefaultName, trimName } from "./names";
import { fmtInt, fmtPace, hasVisible, plural } from "./format";
import type { CtSectionKind, CtSectionLine, CtSectionsState } from "./sections";
import {
    SECTION_WORDS,
    appSections,
    divisionIsOwn,
    proposeSections,
    reconcileOwnSections,
    removeDefault,
    sectionAutoName,
    sectionContents,
    withMoveChoices,
} from "./sections";

/** Seconds a question when no paper of the exam is timed. */
export const DEFAULT_PACE = 60;
/** The test size the builder starts from (Quick 10 starts at 10). */
export const DEFAULT_N = 25;
export const QUICK_N = 10;
/** Below this many drawable questions the bank is "thin" (UX 4.5). */
export const THIN_BELOW = 10;
export const MAX_SECTIONS = 8;
export const SECTION_NAME_MAX = 40;
const CHIP_VALUES = [10, 25, 50, 100];

export type CtBuilderContext = {
    index: CtTreeIndex;
    bank: CtBank | null | undefined;
    /** The tree for the draft's current scope has arrived (not a placeholder). */
    ready: boolean;
};

/** The admin's limits; a key the row does not carry is the default. */
export function limitsOf(bank: CtBank | null | undefined): CtLimits {
    const raw = (bank?.limits ?? {}) as Partial<CtLimits>;
    const pick = (k: keyof CtLimits) => {
        const v = Number(raw[k]);
        return Number.isFinite(v) && v > 0 ? Math.floor(v) : CT_DEFAULT_LIMITS[k];
    };
    return {
        max_questions: pick("max_questions"),
        max_minutes: pick("max_minutes"),
        max_tests_per_day: pick("max_tests_per_day"),
        max_saved: pick("max_saved"),
    };
}

// ── Can be drawn (UX 4.2) ────────────────────────────────────────────────────

export type CtDrawable = {
    /** Σ n over the ticks (or everything). */
    match: number;
    removedInScope: number;
    /** Pins outside the picks: still in the test, on top of the match. */
    pinsOut: CtQuestionRef[];
    /** match − removed in scope + pins out of scope; never under the pins. */
    value: number;
};

export function drawableWith(draft: CtDraft, index: CtTreeIndex, filters: CtDraftFilters = draft.filters): CtDrawable {
    const match = matchCount(index, draft.nodes, draft.nodeInfo);
    const removedInScope = draft.removed.filter((r) => refInScope(r, draft.nodes, filters, index, draft.nodeInfo)).length;
    const pinsOut = draft.pins.filter((p) => !refInScope(p, draft.nodes, filters, index, draft.nodeInfo));
    // Never under the questions always included: the server builds at least
    // those. (With a history filter on, refInScope knows which of them the
    // filter covers only once the server has said — tree.ts CtHad; until then,
    // or where it cannot say, one it has had counts as inside the picks.)
    return { match, removedInScope, pinsOut, value: Math.max(0, match - removedInScope + pinsOut.length, draft.pins.length) };
}

// ── How many questions (UX 4.6) ──────────────────────────────────────────────

export type CtBounds = { min: number; max: number };
export type CtChip = { value: number; label: string; all: boolean };

/** min = max(1, pins); max = min(can be drawn, the admin's limit). */
export function nBounds(drawable: number, pins: number, limits: CtLimits): CtBounds {
    return { min: Math.max(1, pins), max: Math.min(drawable, limits.max_questions) };
}

export function clampN(n: number, bounds: CtBounds): number {
    if (bounds.max <= 0) return 0;
    return Math.min(bounds.max, Math.max(bounds.min, Math.round(n)));
}

/** 25 clamped (Quick 10: 10); under 25 available, all of them. */
export function defaultN(bounds: CtBounds, quick: string | null): number {
    return clampN(quick === "quick10" ? QUICK_N : DEFAULT_N, bounds);
}

/** 10, 25, 50, 100 inside the bounds, plus "All {n}" when everything fits in one test. */
export function countChips(bounds: CtBounds, drawable: number, limits: CtLimits): CtChip[] {
    const all = drawable > 0 && drawable <= limits.max_questions && drawable >= bounds.min;
    const chips: CtChip[] = CHIP_VALUES.filter((v) => v >= bounds.min && v <= bounds.max && !(all && v === drawable)).map(
        (v) => ({ value: v, label: fmtInt(v), all: false }),
    );
    if (all) chips.push({ value: drawable, label: `All ${fmtInt(drawable)}`, all: true });
    return chips;
}

export type CtClamped = { value: number; message: string | null };

/** Why the size cannot go lower: "You chose to always include 3, so at least 3." (UX 12: never "pinned"). */
function alwaysFloor(pins: number): string {
    return `You chose to always include ${fmtInt(pins)}, so at least ${fmtInt(pins)}.`;
}

function parseWhole(raw: number | string): number {
    if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw) : NaN;
    const digits = String(raw ?? "").replace(/[^\d]/g, "");
    return digits ? parseInt(digits, 10) : NaN;
}

/**
 * The number field's clamp on blur or Enter, with the reason it says for 4 s
 * (UX 4.6). Something that is not a number puts the last good value back.
 */
export function clampCount(
    raw: number | string,
    ctx: { bounds: CtBounds; drawable: number; pins: number; limits: CtLimits },
    prev: number,
): CtClamped {
    const v = parseWhole(raw);
    if (Number.isNaN(v)) return { value: prev, message: null };
    const { bounds } = ctx;
    if (v > bounds.max) {
        const byLimit = ctx.drawable > ctx.limits.max_questions;
        return {
            value: bounds.max,
            message: byLimit
                ? `${fmtInt(ctx.limits.max_questions)} is the most in one test.`
                : `Only ${plural(ctx.drawable, "question", "questions")} — set to ${fmtInt(bounds.max)}.`,
        };
    }
    if (v < bounds.min) {
        return {
            value: bounds.min,
            message: ctx.pins > 0 ? alwaysFloor(ctx.pins) : null,
        };
    }
    return { value: v, message: null };
}

/** The "Set my own" minutes: 1..max_minutes. */
export function clampMinutes(raw: number | string, maxMinutes: number, prev: number): CtClamped {
    const v = parseWhole(raw);
    if (Number.isNaN(v)) return { value: prev, message: null };
    if (v > maxMinutes) return { value: maxMinutes, message: `${fmtInt(maxMinutes)} min is the most.` };
    if (v < 1) return { value: 1, message: null };
    return { value: v, message: null };
}

/**
 * Pinning one more question (UX 4.6): when the pins already fill the test it
 * grows by one; at the admin's limit the pin is refused.
 */
export function pinOutcome(
    pins: number,
    n: number,
    limits: CtLimits,
): { ok: false; message: string } | { ok: true; raiseTo: number | null; message: string | null } {
    if (pins + 1 > limits.max_questions) {
        return { ok: false, message: `Your test is full at ${plural(limits.max_questions, "question", "questions")}. Tap Always included on another question to make room.` };
    }
    if (pins + 1 > n) return { ok: true, raiseTo: n + 1, message: `Your test is now ${plural(n + 1, "question", "questions")}, to fit every question you always include.` };
    return { ok: true, raiseTo: null, message: null };
}

// ── Time (UX 4.6) ────────────────────────────────────────────────────────────

export type CtPace = { seconds: number | null; category: string | null };

/** The real exam's pace: the slowest among the ticked exams that have one. */
export function paceFor(bank: CtBank | null | undefined, categories: string[]): CtPace {
    let best: CtPace = { seconds: null, category: null };
    for (const key of categories) {
        const cat = findCategory(bank, key);
        const s = Number(cat?.seconds_per_question);
        if (cat && Number.isFinite(s) && s > 0 && (best.seconds == null || s > best.seconds)) {
            best = { seconds: s, category: cat.name };
        }
    }
    return best;
}

/** clamp(ceil(N × pace ÷ 60), 1, max_minutes): 25 Q → 25 min, 4 Q → 4 min. */
export function suggestedMinutes(n: number, paceSeconds: number | null, maxMinutes: number): number {
    const p = paceSeconds ?? DEFAULT_PACE;
    return Math.min(maxMinutes, Math.max(1, Math.ceil((Math.max(0, n) * p) / 60)));
}

/** "About 1 min a question, the pace of the real SSC MTS." — or no claim at all. */
export function timeReason(pace: CtPace): string {
    if (pace.seconds == null || !pace.category) return "About 1 min a question.";
    return `About ${fmtPace(pace.seconds)} a question, the pace of the real ${pace.category}.`;
}

// ── Sections (UX 4.7) ────────────────────────────────────────────────────────

export type CtSectionsOffer = {
    /** The app's division: by subject, by chapter, or by topic (UX 11.1). */
    split: CtSectionKind | null;
    groups: CtSectionGroup[];
    enabled: boolean;
    /** Why the switch is off, when it is: "Pick two or more topics to split into sections." */
    reason: string | null;
    /** The helper line under the switch, always there while it can be used (UX 11.2). */
    label: string | null;
    /**
     * The natural division is more than 8 sections: switching on starts with
     * two sections of the student's own (UX 11.5), and there is no "Start
     * again with one section per …" to offer.
     */
    over: boolean;
};

/**
 * Offered whenever the picks hold two or more topics that have questions
 * (UX 11.5); otherwise the switch is off with the reason.
 */
export function sectionsOffer(draft: CtDraft, index: CtTreeIndex): CtSectionsOffer {
    const { split, groups, over } = proposeSections(draft, index);
    if (!split || groups.length < 2) {
        return { split: null, groups: [], enabled: false, reason: SECTION_WORDS.pickTwo, label: null, over: false };
    }
    return { split, groups, enabled: true, reason: null, label: SECTION_WORDS.helper, over };
}

export type CtSectionSlot = { available: number; pins: number; min: number };

/**
 * Per group: how many it can hold and how many pins it must take. A pin goes
 * to the first section whose topics hold it, else to section 1 — the server's
 * rule (contract 3.2 step 5). Available = its match − its removed + the pins
 * it takes that its match does not already count.
 */
export function sectionSlots(draft: CtDraft, groups: CtSectionGroup[], index: CtTreeIndex): CtSectionSlot[] {
    const slots = groups.map((g) => ({ available: g.n, pins: 0, min: 1 }));
    if (slots.length === 0) return slots;
    for (const r of draft.removed) {
        if (!refInScope(r, draft.nodes, draft.filters, index, draft.nodeInfo)) continue;
        const at = groups.findIndex((g) => refUnder(r, g.nodes, index, draft.nodeInfo));
        if (at >= 0) slots[at].available--;
    }
    for (const p of draft.pins) {
        const under = groups.findIndex((g) => refUnder(p, g.nodes, index, draft.nodeInfo));
        const at = under >= 0 ? under : 0;
        slots[at].pins++;
        const counted = under >= 0 && refInScope(p, draft.nodes, draft.filters, index, draft.nodeInfo);
        if (!counted) slots[at].available++;
    }
    for (const s of slots) {
        // A section holds at least its pins (custom_test__draw: greatest(count, pins)), whatever
        // a history filter did to the pins it counted as already inside (drawableWith).
        s.available = Math.max(0, s.available, s.pins);
        s.min = Math.max(1, s.pins);
    }
    return slots;
}

/**
 * Share N out evenly, each section capped at what it can hold, remainders to
 * the earliest section with room; then lift any section below its minimum
 * (its pins) by taking from the latest sections that can spare one.
 */
export function shareOut(n: number, available: number[], mins: number[] = []): number[] {
    const counts = available.map(() => 0);
    let remaining = Math.max(0, n);
    while (remaining > 0) {
        const open = counts.map((c, i) => i).filter((i) => counts[i] < available[i]);
        if (open.length === 0) break;
        const share = Math.floor(remaining / open.length);
        if (share === 0) {
            for (const i of open) {
                if (remaining === 0) break;
                counts[i]++;
                remaining--;
            }
            break;
        }
        for (const i of open) {
            const give = Math.min(share, available[i] - counts[i]);
            counts[i] += give;
            remaining -= give;
        }
    }
    counts.forEach((c, i) => {
        const min = Math.min(mins[i] ?? 1, available[i]);
        let need = min - counts[i];
        if (need <= 0) return;
        counts[i] = min;
        for (let j = counts.length - 1; j >= 0 && need > 0; j--) {
            if (j === i) continue;
            const spare = counts[j] - Math.min(mins[j] ?? 1, available[j]);
            const take = Math.min(spare, need);
            if (take > 0) {
                counts[j] -= take;
                need -= take;
            }
        }
    });
    return counts;
}

/**
 * The counts a set of sections really has: each one inside its floor (the
 * questions always included that land in it) and what it can hold, 0 when it
 * holds none; and a floor that pushes the test past the admin limit (which the
 * server refuses) is paid for by the biggest sections above their own floor.
 * The cards, the create call and every sections operation start from these.
 */
export function fittedCounts(raw: number[], slots: CtSectionSlot[], limits: CtLimits): number[] {
    const counts = raw.map((c, i) => {
        const slot = slots[i];
        return !slot || slot.available <= 0 ? 0 : Math.min(Math.max(c, slot.min), slot.available);
    });
    let over = counts.reduce((t, c) => t + c, 0) - limits.max_questions;
    while (over > 0) {
        let j = -1;
        counts.forEach((c, i) => {
            if (c > slots[i].min && (j < 0 || c > counts[j])) j = i;
        });
        if (j < 0) break;
        counts[j]--;
        over--;
    }
    return counts;
}

/** "Move its topics to": a section a removed one can hand its lines to. */
export type CtRemoveTarget = {
    key: string;
    /** "Section 1 · Maths" */
    label: string;
    /** The confirmation with this target: "Remove Section 2? Its 3 topics move to Section 1 · Maths." */
    question: string;
};

/** One section card, ready to draw (UX 11.2): nothing in it needs working out on the screen. */
export type CtSectionView = CtDraftSection & {
    /** The section's stable id (= key): the React key and the address of every action. */
    id: string;
    /** 1-based. */
    position: number;
    /** "Section 2" (for sentences and screen readers). */
    label: string;
    /** "SECTION 2", the card's small label as drawn. */
    smallLabel: string;
    /** The student typed this name (it no longer follows what the section holds). */
    renamed: boolean;
    /** What an emptied name goes back to: the name its contents make (the app's sections: their subject, chapter or topic). */
    defaultName: string;
    /** The node ids it holds and sends (a parent id for a parent held whole). */
    nodes: string[];
    /** What it holds, one line per subject, chapter or topic, each with its parts and its "Move to" choices. */
    lines: CtSectionLine[];
    /** "Show all 9" when it holds more than 5 lines (draw the first 4 until tapped); null otherwise. */
    showAll: string | null;
    /** Topics it holds ("Its 3 topics move to …"). */
    topics: number;
    /** Questions it holds, before removals and pins. */
    held: number;
    available: number;
    /** "of 56 available", under the count. */
    availableLine: string;
    /**
     * "Every question here is left out, so this section is skipped." when it has none to give; else null. When
     * that leaves one section with questions, it says the test runs as that one (createPlan sends it so).
     */
    skippedLine: string | null;
    pins: number;
    min: number;
    /** Under its timer: "Set to 29 min: the sections can have 60 min in all." while a timer it was given by hand cannot fit; else null. */
    minutesLine: string | null;
    /** The count's upper bound: its available, and the test under the admin's limit. */
    max: number;
    suggestedMinutes: number;
    /** "Move section up" / "Move section down" apply (the other one is disabled). */
    canMoveUp: boolean;
    canMoveDown: boolean;
    /** "Remove section" applies (always, while sections are on). */
    canRemove: boolean;
    /** Where its lines can go when it is removed, in order; with two sections there is one. */
    removeTargets: CtRemoveTarget[];
    /** The target picked to begin with: the section above, or below for the first. */
    removeDefault: string | null;
};

/**
 * Each section's clock with "Each section" timing: its suggestion follows its
 * count until touched; when the total is over the limit the untouched ones are
 * scaled down in proportion (floor, never under 1 minute).
 */
export function sectionMinutes(
    list: { count: number; minutes: number; minutesTouched: boolean }[],
    paceSeconds: number | null,
    maxMinutes: number,
): { minutes: number[]; suggested: number[] } {
    const suggested = list.map((s) => suggestedMinutes(s.count, paceSeconds, maxMinutes));
    const minutes = list.map((s, i) => (s.minutesTouched ? s.minutes : suggested[i]));
    const total = minutes.reduce((t, m) => t + m, 0);
    if (total > maxMinutes) {
        const fixed = list.reduce((t, s, i) => t + (s.minutesTouched ? minutes[i] : 0), 0);
        const loose = total - fixed;
        const budget = Math.max(0, maxMinutes - fixed);
        if (loose > 0) {
            list.forEach((s, i) => {
                if (!s.minutesTouched) minutes[i] = Math.max(1, Math.floor((minutes[i] * budget) / loose));
            });
        }
        // The clocks set by hand already fill the limit and a section came in
        // after them (Move to a new section, Add): the server refuses a sum over
        // the limit, so the biggest clocks give a minute each until it fits.
        let over = minutes.reduce((t, m) => t + m, 0) - maxMinutes;
        while (over > 0) {
            let j = -1;
            minutes.forEach((m, i) => {
                if (m > 1 && (j < 0 || m > minutes[j])) j = i;
            });
            if (j < 0) break;
            minutes[j]--;
            over--;
        }
    }
    return { minutes, suggested };
}

function sectionsView(
    draft: CtDraft,
    offer: CtSectionsOffer,
    index: CtTreeIndex,
    pace: CtPace,
    limits: CtLimits,
    state: CtSectionsState,
): CtSectionView[] {
    const sections = draft.sections as CtDraftSections;
    const own = !!sections.own;
    const contents = state.list;
    const groups = sections.list.map((s, i) => ({ key: s.key, name: s.name, nodes: contents[i].cover, n: contents[i].n }));
    const slots = sectionSlots(draft, groups, index);
    const fitted = fittedCounts(sections.list.map((s) => s.count), slots, limits);
    const counted = sections.list.map((s, i) => ({ ...s, count: fitted[i] }));
    const { minutes, suggested } = sectionMinutes(counted, pace.seconds, limits.max_minutes);
    const total = counted.reduce((t, s) => t + s.count, 0);
    const last = counted.length - 1;
    const named = counted.map((s, i) => ({ key: s.key, name: s.name, held: contents[i].n }));
    // Cards that will be sent (createPlan): when a skip leaves one, that one is the test.
    const giving = counted.filter((s, i) => contents[i].cover.length > 0 && s.count > 0).length;
    const skipped = giving === 1 ? SECTION_WORDS.skippedOne(draft.time.kind !== "none") : SECTION_WORDS.skipped;
    return counted.map((s, i) => {
        const lines = withMoveChoices(contents[i].lines, named);
        const targets = counted
            .map((t, j) => ({ t, j }))
            .filter((x) => x.j !== i)
            .map(({ t, j }) => ({
                key: t.key,
                label: SECTION_WORDS.choice(j + 1, t.name),
                question: SECTION_WORDS.removeQuestion(i + 1, contents[i].topics, j + 1, t.name),
            }));
        return {
            ...s,
            id: s.key,
            position: i + 1,
            label: SECTION_WORDS.label(i + 1),
            smallLabel: SECTION_WORDS.smallLabel(i + 1),
            renamed: s.nameTouched,
            minutes: minutes[i],
            // The app's sections fall back to their subject, chapter or topic; the
            // student's own to the name their contents make.
            defaultName: own ? sectionAutoName(contents[i].lines, i + 1) : sectionDefaultName(offer.groups.find((g) => g.key === s.key)?.name ?? s.name),
            nodes: contents[i].cover,
            lines,
            showAll: lines.length > 5 ? SECTION_WORDS.showAll(lines.length) : null,
            topics: contents[i].topics,
            held: contents[i].n,
            available: slots[i].available,
            availableLine: SECTION_WORDS.available(slots[i].available),
            skippedLine: slots[i].available <= 0 ? skipped : null,
            pins: slots[i].pins,
            min: slots[i].min,
            minutesLine: s.minutesTouched && minutes[i] < s.minutes ? SECTION_WORDS.minutesSet(minutes[i], limits.max_minutes) : null,
            max: Math.max(0, Math.min(slots[i].available, limits.max_questions - (total - s.count))),
            suggestedMinutes: suggested[i],
            canMoveUp: i > 0,
            canMoveDown: i < last,
            canRemove: counted.length > 1,
            removeTargets: targets,
            removeDefault: removeDefault(counted, s.key),
        };
    });
}

/** The words and switches around the cards (UX 11.2, 11.4, 11.7). */
export type CtSectionsEditor = {
    /** "Each section has its own questions. Tap Move to put a topic in another section." */
    helper: string;
    /** "Timer" with "One for the whole test" / "One for each section". */
    timer: string;
    timerTotal: string;
    timerEach: string;
    /** "Sections run in order. You can't go back to a finished section." — only with a timer for each section. */
    orderLine: string | null;
    /**
     * Under the Timer choice when "One for each section" is chosen and cannot
     * be sent because the sections need more minutes than the admin allows:
     * the test has one timer, and says so.
     */
    timerNote: string | null;
    /** The division is the student's own (not what the app would propose). */
    own: boolean;
    /** "Start again with one section per subject" — only once the student has changed the division. */
    startAgain: string | null;
    /** "Add a section" works (fewer than 8). */
    canAdd: boolean;
    add: string;
    /** "8 sections is the most." while it does not. */
    addLimit: string | null;
    /** The Add surface: "New section — what goes in it?", "Add section", "Tick at least one thing". */
    addTitle: string;
    addButton: string;
    addNeedsTick: string;
    /** "Total: 40 questions · 40 min" (no timer: "Total: 40 questions"). */
    total: string;
    /** The card menu, each named in full. */
    menu: { rename: string; moveUp: string; moveDown: string; remove: string; removeTo: string };
    move: string;
};

function sectionsEditorOf(
    draft: CtDraft,
    offer: CtSectionsOffer,
    state: CtSectionsState,
    index: CtTreeIndex,
    n: number,
    minutes: number | null,
    sent: number,
    eachTimer: boolean,
    limits: CtLimits,
): CtSectionsEditor {
    const sections = draft.sections as CtDraftSections;
    const own = !!sections.own && divisionIsOwn(state, offer, index);
    const canAdd = sections.list.length < MAX_SECTIONS;
    const W = SECTION_WORDS;
    return {
        helper: W.helper,
        timer: W.timer,
        timerTotal: W.timerTotal,
        timerEach: W.timerEach,
        orderLine: eachTimer ? W.orderLine : null,
        // One section left says it on the skipped card (sectionsView); this is the other way it cannot be sent.
        timerNote: sections.timing === "sections" && minutes != null && !eachTimer && sent >= 2 ? W.timerTooMany(limits.max_minutes) : null,
        own,
        startAgain: own && offer.enabled && !offer.over && offer.split ? W.startAgain(offer.split) : null,
        canAdd,
        add: W.add,
        addLimit: canAdd ? null : W.addLimit,
        addTitle: W.addTitle,
        addButton: W.addButton,
        addNeedsTick: W.addNeedsTick,
        total: W.total(n, minutes),
        menu: { rename: W.rename, moveUp: W.moveUp, moveDown: W.moveDown, remove: W.remove, removeTo: W.removeTo },
        move: W.move,
    };
}

/**
 * Sections switched on: the app's division (one per group, N shared out, the
 * group names) — or, when that would be more than 8, two of the student's
 * own (UX 11.5).
 */
export function buildSections(draft: CtDraft, ctx: CtBuilderContext, n: number): CtDraftSections | null {
    return appSections(draft, ctx, sectionsOffer(draft, ctx.index), n);
}

/** A section's name as typed: 1–40 characters; emptied, it goes back to the subject or chapter. */
export function sectionNameInput(raw: string, defaultName: string): { name: string; nameTouched: boolean } {
    // Cut at a word, as the default is: the field stops at 40, an older draft may not have.
    const clean = cutAtWord(String(raw ?? ""), SECTION_NAME_MAX, false, true);
    // A name with nothing visible in it (a pasted zero-width character) is no name: the server would refuse it.
    return hasVisible(clean) ? { name: clean, nameTouched: true } : { name: sectionDefaultName(defaultName), nameTouched: false };
}

/** A section's count: its pins..its available, and the test never over the limit. */
export function clampSectionCount(
    raw: number | string,
    section: CtSectionView,
    othersTotal: number,
    limits: CtLimits,
    prev: number,
): CtClamped {
    const v = parseWhole(raw);
    if (Number.isNaN(v)) return { value: prev, message: null };
    const room = limits.max_questions - othersTotal;
    if (v > section.available && section.available <= room) {
        return { value: section.available, message: `Only ${plural(section.available, "question", "questions")} — set to ${fmtInt(section.available)}.` };
    }
    if (v > room) return { value: Math.max(section.min, room), message: `${fmtInt(limits.max_questions)} is the most in one test.` };
    if (v < section.min) {
        return { value: section.min, message: section.pins > 0 ? alwaysFloor(section.pins) : null };
    }
    return { value: v, message: null };
}

/** A section's own minutes: at least 1, and the sections together within max_minutes. */
export function clampSectionMinutes(raw: number | string, othersMinutes: number, maxMinutes: number, prev: number): CtClamped {
    const v = parseWhole(raw);
    if (Number.isNaN(v)) return { value: prev, message: null };
    const room = Math.max(1, maxMinutes - othersMinutes);
    if (v > room) return { value: room, message: `${fmtInt(maxMinutes)} min is the most.` };
    if (v < 1) return { value: 1, message: null };
    return { value: v, message: null };
}

// ── Everything at once ───────────────────────────────────────────────────────

export type CtOwnTimeHint = { text: string; action: string; minutes: number };

export type CtDerived = {
    limits: CtLimits;
    categoryNames: string[];
    categoryLabel: string;
    parts: CtSelectionPart[];
    match: number;
    removedInScope: number;
    pinsOut: CtQuestionRef[];
    /** Can be drawn: the number in the receipt and buttons, N's upper bound. */
    drawable: number;
    thin: boolean;
    zero: boolean;
    bounds: CtBounds;
    chips: CtChip[];
    /** N: the test size, already clamped. */
    n: number;
    pace: CtPace;
    suggestedMinutes: number;
    timeReason: string;
    /** The clock the test will have, in minutes; null = no timer. */
    minutes: number | null;
    ownHint: CtOwnTimeHint | null;
    offer: CtSectionsOffer;
    /** The sections as they stand, one card each; null when the test is not split. */
    sections: CtSectionView[] | null;
    /** The words and switches around the cards: Timer, Add, Start again, Total. Null when not split. */
    sectionsEditor: CtSectionsEditor | null;
    /**
     * How many sections the test is sent with: the cards with questions to
     * give (a skipped card is not sent), and 0 when fewer than two are left —
     * one left is a test of one section. The bar and "Your test" say this.
     */
    sentSections: number;
    /**
     * A timer for each section is what will be sent: chosen, two or more
     * sections sent, and their minutes within the admin's limit. Otherwise
     * the test has one timer, `minutes` is that timer (the whole-test time
     * choice), and no screen says each section has its own.
     */
    eachTimer: boolean;
    /**
     * "18 questions with no topic can't go into a section, so they're left
     * out." — the untagged (Everything split) and the no-topic questions of a
     * parent the sections divide (amendment 15).
     */
    untaggedNote: string | null;
    /**
     * Built again from a test: how many of `drawable` the student did not
     * have in it (with sections, how many of the test can be new, section by
     * section, each at most its count). Null when that is not known (no
     * cards for its questions, a history filter the client cannot see
     * through, or the tree not read).
     */
    fresh: number | null;
    autoName: string;
    /** The name the test will be created with. */
    name: string;
};

export function deriveBuilder(draft: CtDraft, ctx: CtBuilderContext): CtDerived {
    const { index, bank } = ctx;
    const limits = limitsOf(bank);
    const categoryNames = draft.categories.map((k) => findCategory(bank, k)?.name ?? k);
    const parts = selectionParts(index, draft.nodes, draft.nodeInfo);
    const base = drawableWith(draft, index);
    const pace = paceFor(bank, draft.categories);
    const offer = sectionsOffer(draft, index);

    const state = draft.sections ? sectionContents(draft, index, offer) : null;
    const sections = draft.sections && state ? sectionsView(draft, offer, index, pace, limits, state) : null;
    const drawable = sections ? sections.reduce((t, s) => t + s.available, 0) : base.value;
    const bounds = nBounds(drawable, draft.pins.length, limits);
    const n = sections
        ? sections.reduce((t, s) => t + s.count, 0)
        : draft.nTouched
          ? clampN(draft.n, bounds)
          : defaultN(bounds, draft.quick);

    const suggested = suggestedMinutes(n, pace.seconds, limits.max_minutes);
    // What createPlan sends: the cards with questions to give, two or more.
    const sent = sentCards(sections);
    const eachSum = sent.reduce((t, s) => t + s.minutes, 0);
    const eachTimer =
        sent.length >= 2 && draft.sections?.timing === "sections" && draft.time.kind !== "none" && eachSum <= limits.max_minutes;
    let minutes: number | null;
    if (draft.time.kind === "none") minutes = null;
    else if (eachTimer) minutes = eachSum;
    else if (draft.time.kind === "own") minutes = Math.min(limits.max_minutes, Math.max(1, draft.time.minutes));
    else minutes = suggested;

    const ownHint =
        draft.time.kind === "own" && draft.time.forN != null && draft.time.forN !== n && suggested !== draft.time.minutes
            ? { text: `At ${plural(n, "question", "questions")} the suggested time is ${fmtInt(suggested)} min.`, action: `Use ${fmtInt(suggested)} min`, minutes: suggested }
            : null;

    const leftOut = sections && state ? (draft.nodes.length === 0 ? index.untagged : 0) + state.leftOut : 0;
    const untaggedNote =
        leftOut > 0
            ? leftOut === 1
                ? "1 question with no topic can't go into a section, so it's left out."
                : `${plural(leftOut, "question", "questions")} with no topic can't go into a section, so they're left out.`
            : null;

    const auto = autoName({ categoryNames, parts, n, quick: draft.quick });
    return {
        fresh: ctx.ready ? freshOf(draft, index, sections, drawable) : null,
        limits,
        categoryNames,
        categoryLabel: categoriesLabel(categoryNames),
        parts,
        match: base.match,
        removedInScope: base.removedInScope,
        // Judged against an older tree (or none) every pin looks outside the
        // picks: "2 pinned questions are outside your picks" must wait for the
        // tree of the current choices.
        pinsOut: ctx.ready ? base.pinsOut : [],
        drawable,
        thin: ctx.ready && drawable > 0 && drawable < THIN_BELOW,
        zero: ctx.ready && drawable === 0,
        bounds,
        chips: countChips(bounds, drawable, limits),
        n,
        pace,
        suggestedMinutes: suggested,
        timeReason: timeReason(pace),
        minutes,
        ownHint,
        offer,
        sections,
        sectionsEditor: draft.sections && state ? sectionsEditorOf(draft, offer, state, index, n, minutes, sent.length, eachTimer, limits) : null,
        sentSections: sent.length >= 2 ? sent.length : 0,
        eachTimer,
        untaggedNote,
        autoName: auto,
        name: draft.nameTouched && hasVisible(trimName(draft.name)) ? trimName(draft.name) : auto,
    };
}

/**
 * How many of the test can be questions the student did not have in the
 * test this one is built again from. Without sections: the drawable less the
 * ones it had that are still inside the picks and not left out, at most the
 * test. With sections each section draws only from its own topics, so each
 * is counted on its own — a section whose topics hold only what it had
 * repeats them all, however much room another section has. Null when the
 * client cannot know (lead ruling R4: never promise "different questions").
 */
function freshOf(draft: CtDraft, index: CtTreeIndex, sections: CtSectionView[] | null, drawable: number): number | null {
    if (!draft.fromTest || !draft.preferRefs || draft.filters.history !== "any") return null;
    const out = new Set(draft.removed.map((r) => r.id));
    const pinned = new Set(draft.pins.map((p) => p.id));
    const had = draft.preferRefs.filter((r) => !out.has(r.id));
    const sent = sentCards(sections);
    if (sections && sent.length > 0) {
        // Where each question it had would sit: an always-included one in the first section whose
        // topics hold it, else Section 1 (sectionSlots, the server's rule); any other in its own section.
        const at = (r: CtQuestionRef): CtSectionView | null => {
            if (pinned.has(r.id)) return sections.find((s) => refUnder(r, s.nodes, index, draft.nodeInfo)) ?? sections[0];
            return sections.find((s) => s.nodes.length > 0 && refInScope(r, s.nodes, draft.filters, index, draft.nodeInfo)) ?? null;
        };
        return sent.reduce((t, s) => t + Math.min(s.count, Math.max(0, s.available - had.filter((r) => at(r) === s).length)), 0);
    }
    const inside = (r: CtQuestionRef) => pinned.has(r.id) || refInScope(r, draft.nodes, draft.filters, index, draft.nodeInfo);
    return Math.max(0, drawable - had.filter(inside).length);
}

/** The cards that are sent: questions to give and something to hold. Fewer than two count as none (deriveBuilder). */
function sentCards(sections: CtSectionView[] | null | undefined): CtSectionView[] {
    return (sections ?? []).filter((s) => s.nodes.length > 0 && s.count > 0);
}

/** What custom_test_create is sent for this draft (draft.ts toCreateInput takes it). */
export function createPlan(draft: CtDraft, d: CtDerived): CtCreatePlan {
    // Each section sends the node ids it holds (a parent id for a parent held
    // whole); scope.nodes stays the picks (UX 11.6), but for a skipped
    // section's topics — see the end of this function. Every picked topic is in
    // exactly one section (sections.ts); a section never holds nothing, and
    // one that did would not be sent. Nor is one with no question left to give
    // (every one of them left out: the card says it is skipped) — the server
    // refuses a section of 0.
    const held = sentCards(d.sections);

    // One timer per section only when deriveBuilder says it can be sent (two
    // or more sections, their minutes within the limit); else the one timer
    // the screen shows.
    let timing: CtTiming;
    const perSection = d.eachTimer && d.minutes != null;
    if (d.minutes == null) timing = { kind: "none" };
    else if (perSection) timing = { kind: "sections" };
    else timing = { kind: "total", seconds: Math.min(d.minutes, d.limits.max_minutes) * 60 };

    // One section left (the others skipped) goes as that one section, with
    // its own topics: "the whole of the picks" would bring back the questions
    // its card left out (no-topic ones a split cannot hold).
    const sections: CtSectionRecipe[] = held.length
        ? held.map((s) => ({
              name: sectionNameInput(s.name, s.defaultName).name,
              nodes: s.nodes,
              count: s.count,
              seconds: perSection ? s.minutes * 60 : null,
          }))
        : [{ name: sectionNameInput(d.categoryLabel, "Questions").name, nodes: null, count: d.n, seconds: null }];

    // A skipped section gives the test nothing, so its topics are not saved as
    // part of the test: the saved topics are what the sent sections hold. The
    // draw is the same (each section draws from its own topics either way; a
    // question always included is honoured outside them), and "New questions"
    // then brings back the sections the test had — not the skipped one's
    // topics folded into a neighbour ("Tenses + GA"). With no section skipped
    // the ticks are sent as they are.
    const skipped = held.length > 0 && (d.sections ?? []).some((s) => s.nodes.length > 0 && s.count === 0);
    return skipped ? { name: d.name, timing, sections, nodes: [...new Set(held.flatMap((s) => s.nodes))] } : { name: d.name, timing, sections };
}

// ── Step 1 changed: what Your test keeps (UX 4.8) ───────────────────────────────

export type CtReconciled = { draft: CtDraft; messages: string[] };

/**
 * What the cards showed for a set of sections (R1: the size the student sees
 * is the size that is kept): the total and each card's count, as fitted —
 * not the counts stored before questions were left out. `sections` is the
 * draft's sections object they were read from: they hold only while it is the
 * same one (a change of picks keeps it; anything that reshapes the sections
 * makes a new one).
 */
export type CtShownSizes = { sections: CtDraftSections | null; n: number; counts: Record<string, number> };

/** The sizes on screen for this draft (BuilderProvider keeps the last one shown for reconcileDraft). */
export function shownSizes(draft: CtDraft, d: CtDerived): CtShownSizes {
    return { sections: draft.sections, n: d.n, counts: Object.fromEntries((d.sections ?? []).map((s) => [s.key, s.count])) };
}

/**
 * Run after categories, language, ticks or filters change and the tree for
 * them has arrived. N is re-clamped (and says so on Your test); the suggested
 * time follows N on its own; sections keep what survives by key, take in new
 * keys and drop the rest, or are rebuilt or switched off; pins never drop.
 * `shown`: the sizes the cards showed before the change (R1) — kept when
 * sections go off or are rebuilt, and each kept card starts from its shown
 * count; a card that was skipped (nothing to give) and now has questions
 * joins like a new one, shared into the same total. Without it (or for other
 * sections) the stored counts stand in.
 */
export function reconcileDraft(draft: CtDraft, ctx: CtBuilderContext, onSetup: boolean, shown: CtShownSizes | null = null): CtReconciled {
    if (!ctx.ready) return { draft, messages: [] };
    const messages: string[] = [];
    let next = draft;
    const seen = shown && draft.sections && shown.sections === draft.sections ? shown : null;
    // The size the cards showed; the stored counts when that is not known.
    const shownN = draft.sections ? (seen ? seen.n : draft.sections.list.reduce((t, s) => t + s.count, 0)) : draft.n;

    if (draft.sections?.own) {
        // The student's own sections: trimmed and fed by the picks, never re-divided (UX 11.5).
        const own = reconcileOwnSections(draft, ctx);
        messages.push(...own.messages);
        if (!own.sections) next = { ...next, sections: null, n: shownN, nTouched: true };
        else if (own.sections !== draft.sections) next = { ...next, sections: own.sections, n: own.sections.list.reduce((t, s) => t + s.count, 0) };
    } else if (draft.sections) {
        const offer = sectionsOffer(draft, ctx.index);
        if (!offer.enabled || !offer.split) {
            next = { ...next, sections: null, n: shownN, nTouched: true };
            // Off only when the picks hold one topic with questions (one subject of two chapters still divides).
            messages.push("Sections are off — your picks now hold one topic.");
        } else {
            const kept = draft.sections.list.filter((s) => offer.groups.some((g) => g.key === s.key));
            if (offer.split !== draft.sections.split || kept.length === 0 || offer.over) {
                const rebuilt = buildSections(draft, ctx, shownN) as CtDraftSections;
                next = { ...next, sections: { ...rebuilt, timing: draft.sections.timing } };
                messages.push("Sections were rebuilt for your new picks.");
            } else {
                const slots = sectionSlots(draft, offer.groups, ctx.index);
                const limits = limitsOf(ctx.bank);
                const fit = (i: number, want: number) => (slots[i].available <= 0 ? 0 : Math.min(Math.max(want, slots[i].min), slots[i].available));
                // A kept card starts from the count it showed (R1), not a count stored before
                // questions were left out; one that showed 0 (skipped) and has questions now
                // joins as a new group does.
                const back = (key: string, i: number) => seen?.counts[key] === 0 && slots[i].available > 0;
                // Kept cards that can no longer hold the count they showed (a topic
                // was taken out): each says so below, as the student's own sections do.
                const cut = new Set<string>();
                const list: CtDraftSection[] = offer.groups.map((g, i) => {
                    const old = kept.find((s) => s.key === g.key);
                    if (old && back(old.key, i)) return { ...old, count: 0 };
                    if (!old) return { key: g.key, name: sectionDefaultName(g.name), nameTouched: false, count: 0, minutes: 1, minutesTouched: false };
                    const showed = seen && old.key in seen.counts ? seen.counts[old.key] : null;
                    const count = fit(i, showed ?? old.count);
                    if (showed != null && count < showed) cut.add(old.key);
                    return { ...old, count };
                });
                // A newly picked group joins the test without growing it (R1, 2026-12-06): it
                // takes an even share of the size, one question at a time from the biggest
                // sections — as a section of the student's own takes in a new topic. With
                // nothing to take (every section at its floor) it still gets its floor.
                const size = list.reduce((t, s) => t + s.count, 0);
                const fresh = list.map((s, i) => (kept.some((k) => k.key === s.key) && !back(s.key, i) ? -1 : i)).filter((i) => i >= 0);
                for (const i of fresh) {
                    const share = fit(i, Math.round(size / list.length));
                    let got = 0;
                    while (got < share) {
                        let j = -1;
                        list.forEach((s, k) => {
                            if (fresh.includes(k) || s.count <= Math.max(1, slots[k].min)) return;
                            if (j < 0 || s.count > list[j].count) j = k;
                        });
                        if (j < 0) break;
                        list[j] = { ...list[j], count: list[j].count - 1 };
                        got++;
                    }
                    list[i] = { ...list[i], count: fit(i, got) };
                    if (list[i].count > 0) messages.push(`${list[i].name} was added as Section ${fmtInt(i + 1)}.`);
                }
                // Over the limit after taking in new sections: trim from the last.
                let over = list.reduce((t, s) => t + s.count, 0) - limits.max_questions;
                for (let i = list.length - 1; i >= 0 && over > 0; i--) {
                    const spare = list[i].count - slots[i].min;
                    const take = Math.min(Math.max(0, spare), over);
                    list[i] = { ...list[i], count: list[i].count - take };
                    over -= take;
                }
                // The test shrank with that card: never without a word (R1, UX 12
                // rule 11). Only when the sentence is exactly true — the card holds
                // all it has left (a card that then gave a question to a new section
                // is explained by that section's own line).
                list.forEach((s, i) => {
                    if (cut.has(s.key) && s.count > 0 && s.count === slots[i].available) messages.push(SECTION_WORDS.countSetIn(i + 1, s.count));
                });
                for (const s of draft.sections.list) {
                    if (!kept.includes(s)) messages.push(`Section ${s.name} was removed — it's no longer in your picks.`);
                }
                next = { ...next, sections: { ...draft.sections, list } };
            }
            next = { ...next, n: next.sections.list.reduce((t, s) => t + s.count, 0) };
        }
    }

    if (!next.sections) {
        const d = deriveBuilder(next, ctx);
        if (!next.nTouched) {
            if (next.n !== d.n) next = { ...next, n: d.n };
        } else if (d.n !== next.n) {
            if (onSetup && d.n < next.n && d.n === d.drawable) {
                messages.push(`Only ${plural(d.drawable, "question", "questions")} now — set to ${fmtInt(d.n)}.`);
            }
            next = { ...next, n: d.n };
        }
    }
    return { draft: next, messages };
}

// ── Thin and nothing (UX 4.5) ────────────────────────────────────────────────

const PAPER_TYPE_LABELS = { pyq: "Previous year", mock: "Mock" } as const;
const FAMILY_LABELS = { single: "Single choice", multi: "Multiple choice", numeric: "Numeric", text: "Text" } as const;

/** "Year 2024", "Previous year", "2 papers" — how a filter is named in the recipe and notices. */
export function filterLabel(facet: CtFacetKey, filters: CtDraftFilters, facets?: CtFacets | null): string {
    switch (facet) {
        case "paper_types":
            return filters.paper_types.map((t) => PAPER_TYPE_LABELS[t] ?? t).join(", ");
        case "years": {
            const years = [...filters.years].sort((a, b) => b - a);
            return years.length === 1 ? `Year ${years[0]}` : `Years ${years.join(", ")}`;
        }
        case "papers": {
            if (filters.papers.length === 1) {
                return facets?.papers.find((p) => p.id === filters.papers[0])?.name ?? "1 paper";
            }
            return plural(filters.papers.length, "paper", "papers");
        }
        case "answer_types":
            return filters.answer_types.map((t) => FAMILY_LABELS[t] ?? t).join(", ");
        case "history":
            return filters.history === "unseen" ? "Not seen before" : filters.history === "wrong" ? "Got wrong before" : "";
        default:
            return "";
    }
}

/** "Without the year": the filter as the widening sentence names it. */
function withoutPhrase(facet: CtFacetKey, filters: CtDraftFilters): string {
    const many = (k: number, one: string, more: string) => (k === 1 ? one : more);
    switch (facet) {
        case "paper_types":
            return many(filters.paper_types.length, "that paper type", "those paper types");
        case "years":
            return many(filters.years.length, "the year", "those years");
        case "papers":
            return many(filters.papers.length, "that paper", "those papers");
        case "answer_types":
            return many(filters.answer_types.length, "that question type", "those question types");
        default:
            return "the history filter";
    }
}

export type CtWidening =
    | { kind: "drop-filter"; facet: CtFacetKey; text: string; action: string; yields: number }
    | { kind: "add-parent"; mkey: string; text: string; action: string; yields: number };

/**
 * At most two ways out of a thin bank, each with what it would yield: the
 * filter whose removal gains the most (its count from one extra tree call per
 * active filter, made only now), and the parent of the narrowest tick.
 * `altIndex[facet]` is the tree fetched without that facet.
 */
export function widenings(
    draft: CtDraft,
    d: CtDerived,
    index: CtTreeIndex,
    altIndex: Partial<Record<CtFacetKey, CtTreeIndex>>,
    facets?: CtFacets | null,
): CtWidening[] {
    if (!d.thin) return [];
    const out: CtWidening[] = [];

    let best: { facet: CtFacetKey; yields: number } | null = null;
    for (const facet of activeFacets(draft.filters)) {
        const alt = altIndex[facet];
        if (!alt) continue;
        const yields = drawableWith(draft, alt, withoutFacet(draft.filters, facet)).value;
        if (yields > d.drawable && (!best || yields > best.yields)) best = { facet, yields };
    }
    if (best) {
        const label = filterLabel(best.facet, draft.filters, facets);
        out.push({
            kind: "drop-filter",
            facet: best.facet,
            yields: best.yields,
            text: `Only ${plural(d.drawable, "question", "questions")} with ${label}. Without ${withoutPhrase(best.facet, draft.filters)}: ${fmtInt(best.yields)}.`,
            action: `Drop ${label}`,
        });
    }

    // The narrowest tick: deepest first, then the fewest questions.
    const picks = minimalCover(draft.nodes, index, draft.nodeInfo)
        .map((id) => {
            const info = nodeInfoFor(id, index) ?? draft.nodeInfo[id];
            return info ? { info, n: index.nodes.get(id)?.n ?? 0 } : null;
        })
        .filter(Boolean)
        .filter((p) => p.info.level >= 3)
        .sort((a, b) => b.info.level - a.info.level || a.n - b.n);
    const narrowest = picks[0];
    if (narrowest) {
        const parentKey = narrowest.info.mkey.split(KEY_SEP).slice(0, -1).join(KEY_SEP);
        const parent = index.rows.get(parentKey);
        if (parent && parent.n > d.match) {
            const noun = narrowest.info.level === 4 ? "chapter" : "subject";
            out.push({
                kind: "add-parent",
                mkey: parentKey,
                yields: parent.n,
                text: `Only ${plural(d.drawable, "question", "questions")} on ${narrowest.info.name} so far. Add its ${noun}, ${parent.name} (${fmtInt(parent.n)}), for a fuller test.`,
                action: noun === "chapter" ? "Add chapter" : "Add subject",
            });
        }
    }
    return out.slice(0, 2);
}

/** The nothing-matches notice: names the last change when there is one to undo. */
export function zeroNotice(draft: CtDraft): { text: string; canUndo: boolean } {
    if (draft.lastChange) {
        return { text: `No questions match. Your last change — ${draft.lastChange.label} — left nothing.`, canUndo: true };
    }
    return { text: "No questions match these filters", canUndo: false };
}

// ── Fewer than asked at Start (UX 4.10) ──────────────────────────────────────

export type CtTooFewPlan = {
    available: number;
    short: number;
    /** Re-call at once with allow_short (same token) and only toast. */
    retryShort: boolean;
    toast: string | null;
    /** `confirm` is null when there is nothing to start with: the dialog offers only Go back. */
    dialog: { title: string; lines: string[]; confirm: string | null } | null;
};

/**
 * A `too_few` refusal at Start: a shortfall of at most 2 and at most 10 % of N
 * is taken without asking; anything more asks first. Nothing exists until the
 * student says "Start with 22".
 */
export function tooFewPlan(refused: CtRefused, n: number, asked: { name: string; count: number }[] = []): CtTooFewPlan {
    const available = Math.max(0, refused.available ?? 0);
    const per = refused.per_section ?? [];
    // The sections that came up short of their own count. The whole test can
    // still be full size: a section holds at least its always-included
    // questions, so one can come out bigger than asked while another is short
    // (seen when the server places such a question in another section than the
    // screen did). "We could only find 11 of your 11" is then no sentence at all.
    const shortOnes =
        asked.length > 1 && per.length === asked.length
            ? per.map((s, i) => ({ name: s.name, available: s.available, count: asked[i].count })).filter((s) => s.available < s.count)
            : [];
    const short = Math.max(
        0,
        n - available,
        shortOnes.reduce((t, s) => t + s.count - s.available, 0),
    );
    const full = available >= n;
    const some = shortOnes.length > 1 ? "Some sections have fewer questions than you asked for." : null;
    if (available > 0 && short <= 2 && short <= n * 0.1) {
        // The toast can name the one section; nothing known to say → no toast.
        const where =
            shortOnes.length === 1
                ? `${shortOnes[0].name} only has ${fmtInt(shortOnes[0].available)} of your ${plural(shortOnes[0].count, "question", "questions")}.`
                : some;
        return {
            available,
            short,
            retryShort: true,
            // What is true, not why: the bank may have shrunk for more than one reason.
            toast: full
                ? where && `${where} Your test has ${plural(available, "question", "questions")}.`
                : `We could only find ${fmtInt(available)} of your ${plural(n, "question", "questions")}, so your test has ${fmtInt(available)}.`,
            dialog: null,
        };
    }
    // The dialog lists every section under its title, so the title does not
    // name one (a name with a full stop in it would also be cut there).
    const where = shortOnes.length === 1 ? "One section has fewer questions than you asked for." : some;
    const lines = per
        .filter(() => asked.length > 1)
        .map((s, i) => {
            const count = asked[i]?.count ?? s.available;
            // A section that came out bigger than asked is not "7 of 6".
            return s.available > count ? `${s.name}: ${fmtInt(s.available)}.` : `${s.name}: ${fmtInt(s.available)} of ${fmtInt(count)}.`;
        });
    const startWith = `You can start with ${available === 1 ? "this one" : `these ${fmtInt(available)}`}, or change your test.`;
    return {
        available,
        short,
        retryShort: false,
        toast: null,
        dialog: {
            title:
                available > 0
                    ? full && where
                        ? `${where} ${startWith}`
                        : `We could only find ${fmtInt(available)} of your ${fmtInt(n)}. ${startWith}`
                    : `We couldn't find any of your ${plural(n, "question", "questions")}. Change your topics to build a new test.`,
            lines,
            // Nothing left to draw: the server refuses a test of none, so only Go back.
            confirm: available > 0 ? `Start with ${plural(available, "question", "questions")}` : null,
        },
    };
}
