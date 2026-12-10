/**
 * draft.ts — the builder's draft: one object, one reducer, kept on the phone
 * for the day (docs/custom-tests-ux.md 4.1 and 4.9).
 *
 * Everything the student has chosen lives here and nothing else does: counts,
 * the suggested time, the receipt and the auto name are pure functions of this
 * draft plus the tree and the bank (setup.ts, names.ts), so they can never
 * drift from what was ticked.
 *
 * Pure. Randomness (the client token) and storage are passed in, so node tests
 * drive the reducer and a fake day change without a browser.
 */
import type {
    CtAnswerFamily,
    CtCreateInput,
    CtHistory,
    CtMode,
    CtPaperType,
    CtQuestion,
    CtScope,
    CtSectionRecipe,
    CtTiming,
} from "./types";
import { hasVisible, localDay } from "./format";

export const DRAFT_STORAGE_KEY = "ct-draft-v1";

/**
 * What the draft remembers about a ticked syllabus node. Kept with the draft
 * because a ticked node a filter empties drops out of the tree (the tree only
 * lists nodes with questions) and must still be shown, named and counted as 0
 * (UX 4.2), and because unticking a category must find that category's ids.
 */
export type CtNodeInfo = {
    name: string;
    level: 2 | 3 | 4;
    /** Merged key path (tree.ts): the same subject in two categories shares it. */
    mkey: string;
    category: string;
    /** Ancestor ids, subject first. */
    ancestors: string[];
    /** Ancestor names, subject first. */
    pathNames: string[];
};

/**
 * A pinned or removed question, with what the client needs to decide whether
 * it is still inside the picks and which section it lands in (UX 4.2).
 *
 * The server places a question by its approved subject, chapter and topic
 * (custom_test__match, custom_test__draw). Its card carries only the topic's
 * id — null while the topic waits for the admin's approval, as tagger output
 * does — and the approved part of its path by name, so `subject` and
 * `chapter` keep those names (tree.ts refPlace reads them back as rows of the
 * tree). Absent on refs kept before 2026-12-06.
 *
 * `unknown` marks a removal carried in from a saved recipe whose question
 * could not be looked up (the recipe stores ids only): it is not counted
 * anywhere, the server still leaves it out.
 */
export type CtQuestionRef = {
    id: string;
    node_id: string | null;
    type: CtPaperType | null;
    year: number | null;
    exam_id: string | null;
    answer_type: CtAnswerFamily | null;
    subject?: string | null;
    chapter?: string | null;
    /**
     * Its exam (category key), when that was certain as it was kept: one exam
     * ticked. Otherwise tree.ts refCategory reads it off the tree. Unticking
     * that exam takes the question out of the draft (the server would drop it).
     */
    category?: string | null;
    unknown?: boolean;
};

export type CtDraftFilters = {
    paper_types: CtPaperType[];
    years: number[];
    papers: string[];
    answer_types: CtAnswerFamily[];
    history: CtHistory;
};

export type CtFacetKey = "paper_types" | "years" | "papers" | "answer_types" | "history";

export type CtTimeChoice = {
    kind: "suggested" | "own" | "none";
    minutes: number;
    /** The N the student's own minutes were set at; a later N shows the "Use 50 min" hint. */
    forN?: number | null;
};

export type CtDraftSection = {
    /**
     * The section's stable id, unique in the list: the merged key of its
     * subject, chapter or topic row for the app's division; "own-<n>" for a
     * section the student added (sections.ts). A section of the app's keeps
     * its key when the student shapes it, so the editor's cards never remount.
     */
    key: string;
    /**
     * Stored, also while it follows what the section holds: sections.ts
     * rewrites an untyped name only when the section's contents change, so
     * turning the app's sections into the student's own keeps every name.
     */
    name: string;
    nameTouched: boolean;
    count: number;
    minutes: number;
    minutesTouched: boolean;
    /**
     * The student's own sections only: what it holds, as the canonical minimal
     * cover of raw node ids (a parent id for a parent held whole), always
     * inside the picks — exactly the `nodes` its section recipe sends. Absent
     * on the app's sections, whose contents are derived from the picks by key
     * (and on every section of a draft saved before 2026-12-05).
     */
    nodes?: string[];
};

export type CtDraftSections = {
    /** The app's division: per subject, per chapter or per topic (what "Back to one section per …" restores). */
    split: "subject" | "chapter" | "topic";
    timing: "total" | "sections";
    list: CtDraftSection[];
    /**
     * The student has shaped them (UX 11.1): every section carries `nodes`,
     * and a change of picks trims and feeds them instead of re-dividing
     * (UX 11.5). Absent or false = the app's division, as before section 11.
     */
    own?: boolean;
    /**
     * Own sections only: the picks (a cover of raw ids) they were last settled
     * against. Every picked topic is always in a section (sections.ts); this
     * only tells newly picked questions with no topic (they join their parent)
     * from ones the sections already left out (they stay out). A draft saved
     * by the first version of section 11 may carry picks in no section: they
     * are placed like new ones when it loads.
     */
    picks?: string[];
    /** Own sections only: the next number for an "own-<n>" key, so a key is never reused while an Undo could bring it back. */
    seq?: number;
};

export type CtDraft = {
    v: 1;
    categories: string[];
    language: string;
    /** The minimal cover of the ticks: exactly what becomes `scope.nodes`. Empty = everything. */
    nodes: string[];
    nodeInfo: Record<string, CtNodeInfo>;
    filters: CtDraftFilters;
    pins: CtQuestionRef[];
    removed: CtQuestionRef[];
    n: number;
    nTouched: boolean;
    time: CtTimeChoice;
    mode: CtMode;
    sections: CtDraftSections | null;
    name: string;
    nameTouched: boolean;
    preferNot: string[];
    /**
     * Where the questions of `preferNot` sit (their cards, looked up when a
     * test is built again). Null when not known: then Set up cannot say how
     * many of the new test will be new, and says nothing about it.
     */
    preferRefs: CtQuestionRef[] | null;
    quick: string | null;
    fromTest: string | null;
    /** The last undoable change; never persisted. */
    lastChange: CtLastChange | null;
    clientToken: string;
};

export type CtLastChange = { label: string; undo: CtDraft };

export const EMPTY_FILTERS: CtDraftFilters = {
    paper_types: [],
    years: [],
    papers: [],
    answer_types: [],
    history: "any",
};

/** A fresh draft. The token is made by the caller (crypto.randomUUID in the browser). */
export function newDraft(token: string, init: Partial<Pick<CtDraft, "categories" | "language">> = {}): CtDraft {
    return {
        v: 1,
        categories: init.categories ?? [],
        language: init.language ?? "en",
        nodes: [],
        nodeInfo: {},
        filters: { ...EMPTY_FILTERS },
        pins: [],
        removed: [],
        n: 25,
        nTouched: false,
        time: { kind: "suggested", minutes: 25, forN: null },
        mode: "exam",
        sections: null,
        name: "",
        nameTouched: false,
        preferNot: [],
        preferRefs: null,
        quick: null,
        fromTest: null,
        lastChange: null,
        clientToken: token,
    };
}

/** The bits of a question a pin or removal keeps. */
export function questionRef(q: CtQuestion): CtQuestionRef {
    return {
        id: q.id,
        node_id: q.node_id ?? null,
        type: q.source?.type ?? null,
        year: q.source?.year ?? null,
        exam_id: q.source?.exam_id ?? null,
        answer_type: q.family ?? null,
        subject: q.topic?.subject ?? null,
        chapter: q.topic?.subject ? q.topic?.chapter ?? null : null,
    };
}

/** How many filters are on (the "Filters · 2 on" row and "· 2 filters" in the receipt). */
export function activeFilterCount(filters: CtDraftFilters): number {
    let k = 0;
    if (filters.paper_types.length) k++;
    if (filters.years.length) k++;
    if (filters.papers.length) k++;
    if (filters.answer_types.length) k++;
    if (filters.history !== "any") k++;
    return k;
}

export function activeFacets(filters: CtDraftFilters): CtFacetKey[] {
    const on: CtFacetKey[] = [];
    if (filters.paper_types.length) on.push("paper_types");
    if (filters.years.length) on.push("years");
    if (filters.papers.length) on.push("papers");
    if (filters.answer_types.length) on.push("answer_types");
    if (filters.history !== "any") on.push("history");
    return on;
}

/** The filters with one facet back at "all". */
export function withoutFacet(filters: CtDraftFilters, facet: CtFacetKey): CtDraftFilters {
    return { ...filters, [facet]: EMPTY_FILTERS[facet] };
}

/**
 * Has the student made a choice worth keeping? Drives the "Picked up where you
 * left off" line and whether ✕ asks before leaving (UX 4.9).
 */
export function hasChanges(draft: CtDraft): boolean {
    return (
        draft.nodes.length > 0 ||
        activeFilterCount(draft.filters) > 0 ||
        draft.pins.length > 0 ||
        draft.removed.length > 0
    );
}

/**
 * Nothing chosen yet beyond the exam (which the hub hands in again anyway):
 * such a draft is not worth keeping on the phone.
 */
export function isPristine(draft: CtDraft): boolean {
    return (
        !hasChanges(draft) &&
        !draft.quick &&
        !draft.fromTest &&
        !draft.nTouched &&
        !draft.sections &&
        !draft.nameTouched &&
        draft.mode === "exam" &&
        draft.time.kind === "suggested"
    );
}

// ── The reducer ──────────────────────────────────────────────────────────────

export type CtDraftAction =
    /**
     * The exam step's ticks, inside one group. Unticked categories take their
     * node ids with them, and the questions in `drop` (always included or left
     * out, from an exam that was unticked: the server keeps none of them).
     * Undoable, as `label`, when it dropped any.
     */
    | { type: "setCategories"; categories: string[]; language: string; drop?: string[]; label?: string }
    /** Another group: "Your SSC choices will be cleared." */
    | { type: "switchGroup"; categories: string[]; language: string }
    /** Clears pins and removals (they are rows of the other language). Undoable. */
    | { type: "setLanguage"; language: string; label: string }
    /** A tick, from tree.ts toggleRow. */
    | { type: "setNodes"; nodes: string[]; nodeInfo: Record<string, CtNodeInfo>; label?: string }
    /** The Everything row tapped while unticked: "Cleared your picks". Undoable. */
    | { type: "clearNodes" }
    /** Any filter tap. Undoable, labelled for "Your last change — Year 2024 — left nothing". */
    | { type: "setFilter"; facet: CtFacetKey; value: CtDraftFilters[CtFacetKey]; label: string }
    | { type: "clearFilters" }
    /** `raiseN`: the pin did not fit, so the test grows by one (UX 4.6). */
    | { type: "pin"; ref: CtQuestionRef; raiseN?: number | null }
    | { type: "unpin"; id: string }
    | { type: "remove"; ref: CtQuestionRef }
    | { type: "putBack"; id: string }
    | { type: "putAllBack" }
    | { type: "setN"; n: number }
    | { type: "setTime"; time: CtTimeChoice }
    | { type: "setMode"; mode: CtMode }
    /** Sections on (built by setup.ts), shaped (sections.ts) or off (null). Off keeps N at `n`, the total the cards showed. */
    | { type: "setSections"; sections: CtDraftSections | null; n?: number }
    | { type: "setSectionTiming"; timing: "total" | "sections" }
    | { type: "setSectionName"; key: string; name: string; nameTouched: boolean }
    | { type: "setSectionCount"; key: string; count: number }
    | { type: "setSectionMinutes"; key: string; minutes: number }
    | { type: "setName"; name: string }
    /** Undo the last undoable change. */
    | { type: "undo" }
    /** "Start over" (the restored-draft notice and the link under the step): everything goes but the exam and language. Undoable. */
    | { type: "startOver"; token: string }
    /** A whole new draft (Start fast, "same recipe", invalidation, restore). */
    | { type: "replace"; draft: CtDraft }
    /** After a successful create: the next build gets a new token. */
    | { type: "renewToken"; token: string };

/** Snapshot for undo, without its own undo chain (one level is all the UX offers). */
function snapshot(draft: CtDraft): CtDraft {
    return { ...draft, lastChange: null };
}

function undoable(prev: CtDraft, next: CtDraft, label: string): CtDraft {
    return { ...next, lastChange: { label, undo: snapshot(prev) } };
}

function pruneInfo(nodes: string[], info: Record<string, CtNodeInfo>): Record<string, CtNodeInfo> {
    const kept: Record<string, CtNodeInfo> = {};
    for (const id of nodes) if (info[id]) kept[id] = info[id];
    return kept;
}

function mapSection(draft: CtDraft, key: string, patch: Partial<CtDraftSection>): CtDraft {
    if (!draft.sections) return draft;
    const list = draft.sections.list.map((s) => (s.key === key ? { ...s, ...patch } : s));
    return { ...draft, sections: { ...draft.sections, list }, n: list.reduce((t, s) => t + s.count, 0) };
}

export function draftReducer(draft: CtDraft, action: CtDraftAction): CtDraft {
    switch (action.type) {
        case "setCategories": {
            const keep = new Set(action.categories);
            const nodes = draft.nodes.filter((id) => keep.has(draft.nodeInfo[id]?.category));
            const languageChanged = action.language !== draft.language;
            const shrank = draft.categories.some((c) => !keep.has(c));
            const drop = new Set(action.drop ?? []);
            const dropped = !languageChanged && [...draft.pins, ...draft.removed].some((r) => drop.has(r.id));
            const next: CtDraft = {
                ...draft,
                categories: action.categories,
                language: action.language,
                nodes,
                nodeInfo: pruneInfo(nodes, draft.nodeInfo),
                // Papers belong to categories, and the draft does not know whose
                // a paper id is: a paper that left with its exam would filter
                // the rest down to nothing, so the paper filter goes with it.
                filters: { ...draft.filters, papers: languageChanged || shrank ? [] : draft.filters.papers },
                pins: languageChanged ? [] : draft.pins.filter((r) => !drop.has(r.id)),
                removed: languageChanged ? [] : draft.removed.filter((r) => !drop.has(r.id)),
                lastChange: null,
            };
            return dropped && action.label ? undoable(draft, next, action.label) : next;
        }
        case "switchGroup":
            return {
                ...draft,
                categories: action.categories,
                language: action.language,
                nodes: [],
                nodeInfo: {},
                filters: { ...EMPTY_FILTERS },
                pins: [],
                removed: [],
                sections: null,
                preferNot: [],
                preferRefs: null,
                quick: null,
                fromTest: null,
                lastChange: null,
            };
        case "setLanguage":
            if (action.language === draft.language) return draft;
            return undoable(
                draft,
                { ...draft, language: action.language, pins: [], removed: [], filters: { ...draft.filters, papers: [] } },
                action.label,
            );
        case "setNodes": {
            const next = { ...draft, nodes: action.nodes, nodeInfo: pruneInfo(action.nodes, action.nodeInfo) };
            return action.label ? undoable(draft, next, action.label) : { ...next, lastChange: null };
        }
        case "clearNodes":
            if (draft.nodes.length === 0) return draft;
            return undoable(draft, { ...draft, nodes: [], nodeInfo: {} }, "Cleared your picks");
        case "setFilter":
            return undoable(draft, { ...draft, filters: { ...draft.filters, [action.facet]: action.value } }, action.label);
        case "clearFilters":
            if (activeFilterCount(draft.filters) === 0) return draft;
            return undoable(draft, { ...draft, filters: { ...EMPTY_FILTERS } }, "Clear filters");
        case "pin": {
            if (draft.pins.some((p) => p.id === action.ref.id)) return draft;
            const pinned = {
                ...draft,
                pins: [...draft.pins, action.ref],
                removed: draft.removed.filter((r) => r.id !== action.ref.id),
            };
            return action.raiseN ? { ...pinned, n: action.raiseN, nTouched: true } : pinned;
        }
        case "unpin":
            return { ...draft, pins: draft.pins.filter((p) => p.id !== action.id) };
        case "remove":
            if (draft.removed.some((r) => r.id === action.ref.id)) return draft;
            return {
                ...draft,
                removed: [...draft.removed, action.ref],
                pins: draft.pins.filter((p) => p.id !== action.ref.id),
            };
        case "putBack":
            return { ...draft, removed: draft.removed.filter((r) => r.id !== action.id) };
        case "putAllBack":
            if (draft.removed.length === 0) return draft;
            return undoable(draft, { ...draft, removed: [] }, "Put all back");
        case "setN":
            return { ...draft, n: action.n, nTouched: true };
        case "setTime":
            return { ...draft, time: action.time };
        case "setMode":
            return { ...draft, mode: action.mode };
        case "setSections":
            if (!action.sections) {
                // Off keeps the size the cards showed (`n`, from the caller, who can fit the counts); the stored counts are a fallback.
                return draft.sections
                    ? { ...draft, sections: null, n: action.n ?? draft.sections.list.reduce((t, s) => t + s.count, 0), nTouched: true }
                    : draft;
            }
            return {
                ...draft,
                sections: action.sections,
                n: action.sections.list.reduce((t, s) => t + s.count, 0),
            };
        case "setSectionTiming":
            return draft.sections ? { ...draft, sections: { ...draft.sections, timing: action.timing } } : draft;
        case "setSectionName":
            return mapSection(draft, action.key, { name: action.name, nameTouched: action.nameTouched });
        case "setSectionCount":
            return mapSection(draft, action.key, { count: action.count });
        case "setSectionMinutes":
            return mapSection(draft, action.key, { minutes: action.minutes, minutesTouched: true });
        case "setName": {
            // Nothing visible typed (spaces, a pasted zero-width character): the name stays automatic.
            return { ...draft, name: action.name, nameTouched: hasVisible(action.name) };
        }
        case "undo":
            return draft.lastChange ? { ...draft.lastChange.undo, clientToken: draft.clientToken } : draft;
        case "startOver":
            return undoable(
                draft,
                newDraft(action.token, { categories: draft.categories, language: draft.language }),
                "Start over",
            );
        case "replace":
            return action.draft;
        case "renewToken":
            return { ...draft, clientToken: action.token };
        default:
            return draft;
    }
}

// ── What the server is sent ──────────────────────────────────────────────────

const orNull = <T>(list: T[]): T[] | null => (list.length ? list : null);

/** The draft as `CtScope`. Empty lists are null: "no narrowing". */
export function toScope(draft: CtDraft): CtScope {
    return {
        categories: draft.categories,
        language: draft.language,
        nodes: orNull(draft.nodes),
        paper_types: orNull(draft.filters.paper_types),
        years: orNull(draft.filters.years),
        papers: orNull(draft.filters.papers),
        answer_types: orNull(draft.filters.answer_types),
        history: draft.filters.history,
    };
}

/** What setup.ts works out for the create call: the name, the clock and the sections. */
export type CtCreatePlan = {
    name: string;
    timing: CtTiming;
    sections: CtSectionRecipe[];
    /**
     * The topics the test is saved with, when they are not the draft's ticks:
     * a skipped section (nothing left in it to ask) gives the test nothing, so
     * its topics are not saved as part of it. Absent: the ticks as they are.
     */
    nodes?: string[];
};

/** The server keeps at most this many "avoid" ids (contract 3.2). */
export const PREFER_NOT_MAX = 100;

/**
 * `p_test` for custom_test_create: create and start in one call, refusing
 * rather than building short (UX 4.10). The token is the draft's own, so a
 * retry after a dropped connection cannot build twice.
 */
export function toCreateInput(draft: CtDraft, plan: CtCreatePlan): CtCreateInput {
    return {
        name: plan.name,
        name_auto: !draft.nameTouched,
        // The ticks, or what the sent sections hold when one was skipped (setup.ts createPlan).
        scope: plan.nodes ? { ...toScope(draft), nodes: plan.nodes } : toScope(draft),
        mode: draft.mode,
        timing: plan.timing,
        sections: plan.sections,
        pinned: draft.pins.map((p) => p.id),
        // Not one kept from an exam unticked since (R9): it leaves nothing out, and saved in
        // the test it would come back on "New questions" as a card no tick can place.
        removed: draft.removed.filter((r) => !r.category || draft.categories.includes(r.category)).map((r) => r.id),
        prefer_not: draft.preferNot.slice(0, PREFER_NOT_MAX),
        client_token: draft.clientToken,
        allow_short: false,
        start: true,
        quick: draft.quick,
        from_test: draft.fromTest,
    };
}

// ── Keeping it on the phone for the day ──────────────────────────────────────

/** The slice of Storage the draft needs; injected so tests can fake it. */
export type CtStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** window.localStorage when it can be reached, else null (private mode, blocked site data). */
export function browserStorage(): CtStorage | null {
    try {
        if (typeof window === "undefined" || !window.localStorage) return null;
        return window.localStorage;
    } catch {
        return null;
    }
}

function looksLikeDraft(value: any): value is CtDraft {
    return (
        value &&
        value.v === 1 &&
        Array.isArray(value.categories) &&
        typeof value.language === "string" &&
        Array.isArray(value.nodes) &&
        value.filters &&
        Array.isArray(value.pins) &&
        Array.isArray(value.removed) &&
        typeof value.clientToken === "string"
    );
}

/**
 * Today's draft, or null. A draft from an earlier day is discarded on read
 * (UX 4.9): yesterday's half-built test is a surprise, not a help. Every access
 * is guarded; without storage the builder simply works in memory.
 */
export function loadDraft(storage: CtStorage | null, now: number | Date = Date.now()): CtDraft | null {
    if (!storage) return null;
    try {
        const raw = storage.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.day !== localDay(now) || !looksLikeDraft(parsed.draft)) {
            storage.removeItem(DRAFT_STORAGE_KEY);
            return null;
        }
        return {
            ...parsed.draft,
            nodeInfo: parsed.draft.nodeInfo ?? {},
            preferNot: parsed.draft.preferNot ?? [],
            preferRefs: Array.isArray(parsed.draft.preferRefs) ? parsed.draft.preferRefs : null,
            lastChange: null,
        };
    } catch {
        return null;
    }
}

/** Stamp the draft with today and keep it. Undo history is not kept. */
export function saveDraft(storage: CtStorage | null, draft: CtDraft, now: number | Date = Date.now()): void {
    if (!storage) return;
    try {
        storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ day: localDay(now), draft: { ...draft, lastChange: null } }));
    } catch {
        // Quota or blocked storage: the draft carries on in memory.
    }
}

/** The client token of a stored draft's raw text (a `storage` event's old or new value); null for none. */
export function storedDraftToken(raw: string | null | undefined): string | null {
    if (!raw) return null;
    try {
        const token = JSON.parse(raw)?.draft?.clientToken;
        return typeof token === "string" && token ? token : null;
    } catch {
        return null;
    }
}

export function clearDraft(storage: CtStorage | null): void {
    if (!storage) return;
    try {
        storage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
        // Nothing to clear if storage cannot be reached.
    }
}

/** A uuid for the client token; crypto.randomUUID where it exists. */
export function makeClientToken(): string {
    try {
        if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    } catch {
        // Fall through to the manual form.
    }
    const hex = (n: number) =>
        Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    return `${hex(8)}-${hex(4)}-4${hex(3)}-${((Math.random() * 4) | 8).toString(16)}${hex(3)}-${hex(12)}`;
}
