/**
 * BuilderProvider — the builder's draft in context (docs/custom-tests-ux.md 4).
 *
 * It owns the draft (draft.ts's reducer, kept on the phone for the day), runs
 * the bank and tree queries, and hands every step the same derived numbers
 * (setup.ts deriveBuilder), so the receipt, the buttons and the create call
 * never disagree. Step components take no props: they call useBuilder() and
 * use the helpers named after what the student does — tickNode, setFilter,
 * pin, remove, setCount …
 *
 * What it does on its own:
 *   - fetches the tree 300 ms after the exams, language or filters settle —
 *     never on a tick (the key holds no nodes);
 *   - once the tree for the current choices has arrived, re-evaluates "all
 *     subjects ticked" and runs the cross-step rule (UX 4.8), posting what it
 *     changed as messages;
 *   - in the thin state only, asks for the tree once per active filter
 *     without that filter, for the widening offers (UX 4.5);
 *   - saves the draft 300 ms after a change, and clears it once a test is built;
 *   - when another tab moves the stored draft off the token this tab shares
 *     with it (it built a test, or started fresh), takes a new token, so this
 *     tab's Start never returns that tab's test.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { ctTree, isRefused } from "@/lib/customTests/api";
import {
    DRAFT_STORAGE_KEY,
    activeFacets,
    browserStorage,
    clearDraft,
    draftReducer,
    hasChanges,
    isPristine,
    loadDraft,
    makeClientToken,
    newDraft,
    questionRef,
    saveDraft,
    storedDraftToken,
    toCreateInput,
    toScope,
    withoutFacet,
} from "@/lib/customTests/draft";
import type {
    CtDraft,
    CtDraftAction,
    CtDraftFilters,
    CtFacetKey,
    CtLastChange,
    CtQuestionRef,
    CtStorage,
    CtTimeChoice,
} from "@/lib/customTests/draft";
import {
    bankCount,
    buildTreeIndex,
    collapseAllSubjects,
    defaultLanguage,
    findCategory,
    hadFrom,
    refCategory,
    refUnder,
    rowState,
    toggleRow,
    withHad,
} from "@/lib/customTests/tree";
import type { CtTreeIndex } from "@/lib/customTests/tree";
import {
    buildSections,
    clampCount,
    clampMinutes,
    clampSectionCount,
    clampSectionMinutes,
    createPlan,
    deriveBuilder,
    filterLabel,
    pinOutcome,
    reconcileDraft,
    sectionNameInput,
    shownSizes,
    widenings,
    zeroNotice,
} from "@/lib/customTests/setup";
import type { CtDerived, CtShownSizes, CtWidening } from "@/lib/customTests/setup";
import {
    addSectionFrom as addSectionOp,
    moveLine as moveLineOp,
    moveSection as moveSectionOp,
    removeSection as removeSectionOp,
    startSectionsAgain as startSectionsAgainOp,
} from "@/lib/customTests/sections";
import type { CtSectionsOp } from "@/lib/customTests/sections";
import { languageLabel, receiptParts, restoredLine, testBar } from "@/lib/customTests/names";
import type { CtBar, CtBuilderStep } from "@/lib/customTests/names";
import type { CtBank, CtCreateInput, CtMode, CtQuestion, CtScope, CtTree } from "@/lib/customTests/types";
import { ctKeys, useCtBank, useCtHadBefore, useCtTree } from "@/hooks/use-custom-tests";

/** ct_had_before takes at most this many ids (a test always includes at most its size and leaves out at most 500). */
const HAD_BEFORE_MAX = 1000;
const NO_IDS: string[] = [];

/** Filters and exams settle for this long before the tree is asked again (UX 3.6). */
const TREE_DEBOUNCE_MS = 300;
const SAVE_DEBOUNCE_MS = 300;
/** "Still loading — your connection seems slow." (UX 5). */
const SLOW_MS = 8000;

/** A notice on Set up. `change`: the undoable change that raised it — Undo of that change takes it away (R6). */
export type CtBuilderMessage = { id: number; text: string; change?: CtLastChange | null };

/** What a helper says back when it changed or refused something ("Only 48 questions — set to 48."). */
export type CtActionResult = { ok: boolean; message: string | null };

/**
 * What a sections action says back (UX 11.3, 11.4). `message` is the stub's
 * sentence ("Moved Percentage to Section 2", "Section 1 had nothing left and
 * was removed", "Everything is in one test again, so sections are off") or,
 * with ok false, why it was refused ("8 sections is the most.", "Tick at
 * least one thing"; null when there is nothing to say). `undo` is the stub's
 * (Undo) for its six seconds: it puts the sections, and the test size, back
 * exactly as they were — unless the picks changed in between, when it does
 * nothing.
 */
export type CtSectionsActionResult = {
    ok: boolean;
    message: string | null;
    undo: (() => void) | null;
    /** Sections are off now (one section was left): focus goes to the switch. */
    off: boolean;
    /** Per section key, the line under that section's count for four seconds: "Only 12 questions in this section now — set to 12." */
    counts: Record<string, string>;
    /** Where focus goes next: after a Move, the moved line in its new section (`line`, a line id); after Add, Remove or Move section up / down, that section's card. */
    focus: { section: string | null; line: string | null };
};

export type CtBuilderValue = {
    draft: CtDraft;
    dispatch: (action: CtDraftAction) => void;
    /** The draft as the server's scope. */
    scope: CtScope;

    bank: CtBank | null;
    bankLoading: boolean;
    tree: CtTree | null;
    index: CtTreeIndex;
    treeLoading: boolean;
    /** A tree for older choices is on screen while the new one loads. */
    counting: boolean;
    /** The tree for the current choices has arrived. */
    ready: boolean;
    /** Something has been loading for more than 8 s. */
    slow: boolean;
    /** A failure other than a refusal (bank or tree). */
    error: unknown;
    retry: () => void;

    /** Every number the screens show. */
    derived: CtDerived;
    receiptParts: string[];
    bar: CtBar;
    widenings: CtWidening[];
    zeroNotice: { text: string; canUndo: boolean };
    /** "Picked up where you left off: Reasoning." while a restored draft is untouched. */
    restoredLine: string | null;
    dismissRestored: () => void;
    messages: CtBuilderMessage[];
    dismissMessage: (id: number) => void;
    creating: boolean;
    setCreating: (on: boolean) => void;

    // Step 1
    setCategories: (keys: string[]) => CtActionResult;
    /** True when ticking `key` needs the "One exam group per test" dialog first. */
    needsGroupSwitch: (key: string) => boolean;
    switchGroup: (keys: string[]) => void;
    setLanguage: (code: string) => CtActionResult;
    tickNode: (mkey: string) => void;
    /** The Everything row. While unticked it clears every tick; while ticked it says how to narrow. */
    tickEverything: () => CtActionResult;
    setFilter: <K extends CtFacetKey>(facet: K, value: CtDraftFilters[K]) => void;
    clearFilters: () => void;
    /** "(Drop Year 2024)" from a widening. */
    dropFilter: (facet: CtFacetKey) => void;
    /** "(Add chapter)" / "(Add subject)" from a widening. */
    addRow: (mkey: string) => void;

    // Step 2
    pin: (q: CtQuestion | CtQuestionRef) => CtActionResult;
    unpin: (id: string) => void;
    remove: (q: CtQuestion | CtQuestionRef) => void;
    putBack: (id: string) => void;
    putAllBack: () => void;

    // Your test (step 2)
    setCount: (raw: number | string) => CtActionResult;
    setTimeKind: (kind: CtTimeChoice["kind"]) => void;
    setOwnMinutes: (raw: number | string) => CtActionResult;
    /** "(Use 50 min)": back to the suggestion. */
    applySuggestedTime: () => void;
    setMode: (mode: CtMode) => void;
    setSectionsOn: (on: boolean) => void;
    setSectionTiming: (timing: "total" | "sections") => void;
    renameSection: (key: string, raw: string) => void;
    setSectionCount: (key: string, raw: number | string) => CtActionResult;
    setSectionMinutes: (key: string, raw: number | string) => CtActionResult;
    setName: (raw: string) => void;

    // Your test, sections shaped by hand (UX 11): one verb, Move. Everything the
    // student picked is always in exactly one section; none of these makes a
    // request. What to draw is in derived.sections (one card each, with its
    // lines, their "Move to" choices and the Remove targets) and
    // derived.sectionsEditor (the words and switches around the cards).
    /**
     * Move (UX 11.3): the line `lineId` (a CtSectionLine id, at any depth) to
     * the section `to`, or to NEW_SECTION ("new", placed last). "Moved
     * Percentage to Section 2"; a section left with nothing is removed
     * ("Section 1 had nothing left and was removed"); one section left turns
     * sections off.
     */
    moveLine: (lineId: string, to: string) => CtSectionsActionResult;
    /**
     * "Add section" in "New section — what goes in it?" (UX 11.4): the ticked
     * lines become a new section, last. Refused with "Tick at least one thing"
     * for none, "8 sections is the most." at 8.
     */
    addSection: (lineIds: string[]) => CtSectionsActionResult;
    /**
     * "Remove section" (UX 11.4): its lines go to `into` (default: the section
     * above, or below for the first — the card's removeDefault). "Removed
     * Section 2. Its topics are in Section 1 now"; one section left turns
     * sections off.
     */
    removeSection: (key: string, into?: string | null) => CtSectionsActionResult;
    /** "Move section up" (-1) / "Move section down" (+1); refused at the ends. The card keeps focus. */
    moveSection: (key: string, dir: -1 | 1) => CtSectionsActionResult;
    /** "Start again with one section per subject": the app's division, counts shared afresh ("Sections are back to one per subject"). */
    startSectionsAgain: () => CtSectionsActionResult;

    // The whole draft
    undo: () => void;
    startOver: () => void;
    /** A shortcut's or a recipe's draft replaces this one; undoable when this one had changes. */
    replaceDraft: (next: CtDraft, messages?: string[]) => { replacedChanges: boolean };
    /** `p_test` for the Start button: create and start, this draft's token. */
    createInput: () => CtCreateInput;
    /** After a successful create: the draft is cleared and the next build gets a new token. */
    markCreated: () => void;
};

const BuilderContext = createContext<CtBuilderValue | null>(null);

/** The builder's state, for any component under BuilderProvider. */
// The hook belongs with its context and provider; a fast-refresh edit of this
// file reloads the builder, which loses nothing (the draft is on the phone).
// eslint-disable-next-line react-refresh/only-export-components
export function useBuilder(): CtBuilderValue {
    const value = useContext(BuilderContext);
    if (!value) throw new Error("useBuilder must be used inside <BuilderProvider>");
    return value;
}

function useDebounced<T>(value: T, ms: number): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setSettled(value), ms);
        return () => clearTimeout(t);
    }, [value, ms]);
    return settled;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A card or a kept ref as a ref, with the exam it comes from (refCategory):
 * a card listed while one exam is ticked is that exam's question for certain;
 * with two, the tree it was listed under says, while it still can — a filter
 * or a later tree may no longer hold its topic when that exam is unticked.
 */
const toRef = (q: CtQuestion | CtQuestionRef, categories: string[], index: CtTreeIndex, info: CtDraft["nodeInfo"]): CtQuestionRef => {
    if (!("source" in q)) return q as CtQuestionRef;
    const ref = questionRef(q as CtQuestion);
    const category = categories.length === 1 ? categories[0] : refCategory(ref, index, info);
    return category ? { ...ref, category } : ref;
};

/**
 * The cross-step re-check, applied to the draft as it is when React gets to
 * it — not to the draft its effect last saw. A tap that lands between a render
 * and that effect (a mode, a pin, a count) would otherwise be undone by a
 * "replace" computed from the draft before it.
 */
type ProviderAction = CtDraftAction | { type: "recheck"; run: (draft: CtDraft) => CtDraft };

function providerReducer(draft: CtDraft, action: ProviderAction): CtDraft {
    return action.type === "recheck" ? action.run(draft) : draftReducer(draft, action);
}

type Props = {
    children: ReactNode;
    /** The step in the URL: messages that belong to Your test only show there. */
    step?: CtBuilderStep;
    /** Injected for tests; the browser's localStorage by default. */
    storage?: CtStorage | null;
    /** Start from this draft instead of today's saved one. */
    initialDraft?: CtDraft | null;
};

export function BuilderProvider({ children, step = "choose", storage, initialDraft }: Props) {
    const store = useMemo(() => (storage === undefined ? browserStorage() : storage), [storage]);
    const queryClient = useQueryClient();

    const [boot] = useState(() => {
        const saved = initialDraft ? null : loadDraft(store);
        return { draft: initialDraft ?? saved ?? newDraft(makeClientToken()), restored: !!saved && hasChanges(saved) };
    });
    const [draft, dispatch] = useReducer(providerReducer, boot.draft);
    const [restoredShown, setRestoredShown] = useState(boot.restored);
    const [messages, setMessages] = useState<CtBuilderMessage[]>([]);
    const [creating, setCreating] = useState(false);
    const messageId = useRef(0);

    const notify = useCallback((texts: string[], change: CtLastChange | null = null) => {
        if (texts.length === 0) return;
        setMessages((list) => [...list, ...texts.map((text) => ({ id: ++messageId.current, text, change }))]);
    }, []);
    const dismissMessage = useCallback((id: number) => setMessages((list) => list.filter((m) => m.id !== id)), []);

    // ── Queries ──────────────────────────────────────────────────────────────
    const bankQuery = useCtBank();
    const bank = bankQuery.data && !isRefused(bankQuery.data) ? (bankQuery.data as CtBank) : null;

    const scope = useMemo(() => toScope(draft), [draft]);
    // The tree key ignores nodes, so a tick changes nothing here.
    const treeScope = useMemo(() => ({ ...scope, nodes: null }), [scope]);
    const settledScope = useDebounced(treeScope, TREE_DEBOUNCE_MS);
    const settling = !sameJson(settledScope, treeScope);
    const treeQuery = useCtTree(settledScope.categories.length ? settledScope : null);
    const tree = treeQuery.data && !isRefused(treeQuery.data) ? (treeQuery.data as CtTree) : null;

    // ── Had before (UX 4.6): only with a history filter on, and only for the
    // questions she always includes or leaves out. The tree's counts follow the
    // filter; whether it also covers one of hers, only the server knows. No
    // history filter, or none of hers: nothing is asked.
    const hadIds = useMemo(() => {
        if (draft.filters.history === "any") return NO_IDS;
        const ids = new Set<string>();
        for (const ref of [...draft.pins, ...draft.removed]) if (!ref.unknown) ids.add(ref.id);
        return ids.size ? [...ids].sort().slice(0, HAD_BEFORE_MAX) : NO_IDS;
    }, [draft.filters.history, draft.pins, draft.removed]);
    const hadQuery = useCtHadBefore(hadIds);
    const had = useMemo(() => hadFrom(hadQuery.data), [hadQuery.data]);
    // The first answer is waited for: a size set from a count that is about to
    // change would be a size changed twice. So is a second reading of either
    // half. After a sitting the tree and this answer are both read again, and
    // between the two replies the count is one new half and one old: a question
    // short (her size would be cut to it, and stay cut) or a question over. A
    // list that changes later (one more question of hers) keeps the last answer
    // while its own loads; a failed or impossible read (the function not pasted
    // yet) is "cannot say", and the counts are as they were before it.
    const hadLoading =
        hadIds.length > 0 && (hadQuery.isLoading || (hadQuery.isFetching && !hadQuery.isPlaceholderData) || treeQuery.isFetching);

    const index = useMemo(() => withHad(buildTreeIndex(tree), had), [tree, had]);
    const ready = !!tree && !treeQuery.isPlaceholderData && !settling && !hadLoading;
    const counting = draft.categories.length > 0 && !ready && !!tree;

    const ctx = useMemo(() => ({ index, bank, ready }), [index, bank, ready]);
    const derived = useMemo(() => deriveBuilder(draft, ctx), [draft, ctx]);

    // ── Thin: one tree per active filter, without it ─────────────────────────
    const facetsOn = derived.thin ? activeFacets(draft.filters) : [];
    const altQueries = useQueries({
        queries: facetsOn.map((facet) => {
            const altScope = toScope({ ...draft, filters: withoutFacet(draft.filters, facet) });
            return {
                queryKey: ctKeys.tree(altScope),
                queryFn: () => ctTree(altScope),
                staleTime: 5 * 60_000,
                retry: false,
            };
        }),
    });
    // A dependency list must keep its length from render to render (React warns
    // and compares the wrong slots otherwise), so the facets and their replies
    // are folded into two strings: which facets, and when each reply arrived.
    const altFacetsKey = facetsOn.join(",");
    const altStamp = altQueries.map((q) => q.dataUpdatedAt).join(",");
    const altIndex = useMemo(() => {
        const out: Partial<Record<CtFacetKey, CtTreeIndex>> = {};
        facetsOn.forEach((facet, i) => {
            const data = altQueries[i]?.data;
            if (data && !isRefused(data)) out[facet] = withHad(buildTreeIndex(data as CtTree), had);
        });
        return out;
        // facetsOn and altQueries are new arrays every render; the two strings
        // above change exactly when what they hold does.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [altFacetsKey, altStamp, had]);
    const wider = useMemo(
        () => widenings(draft, derived, index, altIndex, tree?.facets ?? null),
        [draft, derived, index, altIndex, tree],
    );

    // ── Step 1 changed: re-check the ticks and Your test once the tree is in ───
    const reconciledFor = useRef<string>("");
    // What the cards and the bar last showed for the current choices (R1): a
    // change of picks keeps that size, not counts stored before questions were
    // left out. Read on every settled render; a change of picks reads the one
    // from before it.
    const shown = useRef<CtShownSizes | null>(null);
    useEffect(() => {
        if (!ready) return;
        // A new word on what she has had before moves the counts as a new tree does.
        const signature = JSON.stringify([scope, treeQuery.dataUpdatedAt, hadIds.length ? hadQuery.dataUpdatedAt : 0]);
        if (reconciledFor.current === signature) {
            shown.current = shownSizes(draft, derived);
            return;
        }
        reconciledFor.current = signature;

        const onSetup = step === "setup";
        const before = shown.current;
        const recheck = (d: CtDraft) => {
            let next = d;
            const collapsed = collapseAllSubjects(index, d.nodes, d.nodeInfo);
            if (collapsed.length !== d.nodes.length) next = { ...next, nodes: collapsed, nodeInfo: {} };
            return reconcileDraft(next, ctx, onSetup, before);
        };
        const result = recheck(draft);
        const changed = !sameJson({ ...result.draft, lastChange: null }, { ...draft, lastChange: null });
        // Changed: the next render (this effect, settled) reads what the new draft shows.
        shown.current = changed ? null : shownSizes(draft, derived);
        if (changed) {
            dispatch({
                type: "recheck",
                // Unchanged since this effect's render: exactly this result.
                run: (current) => (current === draft ? result.draft : recheck(current).draft),
            });
        }
        // Tagged with the change they explain: its Undo takes them away too.
        notify(result.messages, draft.lastChange);
    }, [ready, scope, treeQuery.dataUpdatedAt, hadIds, hadQuery.dataUpdatedAt, draft, derived, index, ctx, step, notify]);

    // ── Kept on the phone ────────────────────────────────────────────────────
    // The draft waiting for its 300 ms write. Leaving the builder (✕ → Leave, a
    // link, closing the tab) inside those 300 ms must not lose the last tick, so
    // it is also written on the way out; markCreated empties it, because the
    // draft a test was just built from must not come back.
    const unsaved = useRef<CtDraft | null>(null);
    const writeUnsaved = useCallback(() => {
        const d = unsaved.current;
        if (!d) return;
        unsaved.current = null;
        if (isPristine(d)) clearDraft(store);
        else saveDraft(store, d);
    }, [store]);
    useEffect(() => {
        unsaved.current = draft;
        const t = setTimeout(writeUnsaved, SAVE_DEBOUNCE_MS);
        return () => clearTimeout(t);
    }, [draft, writeUnsaved]);
    useEffect(() => {
        window.addEventListener("pagehide", writeUnsaved);
        return () => {
            window.removeEventListener("pagehide", writeUnsaved);
            writeUnsaved();
        };
    }, [writeUnsaved]);

    // Two tabs restored the same draft and so share its client token. When
    // the other tab moves the stored draft off that token (it built a test
    // and cleared the draft, or started fresh), this tab takes a new one: a
    // create is idempotent on the token, so sending the old one would quietly
    // return the other tab's test instead of building this one.
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key !== null && e.key !== DRAFT_STORAGE_KEY) return;
            const was = storedDraftToken(e.oldValue);
            if (!was || was === storedDraftToken(e.newValue)) return;
            dispatch({ type: "recheck", run: (d) => (d.clientToken === was ? { ...d, clientToken: makeClientToken() } : d) });
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);

    // ── Slow ─────────────────────────────────────────────────────────────────
    const loading = bankQuery.isLoading || (draft.categories.length > 0 && treeQuery.isLoading);
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        if (!loading) {
            setSlow(false);
            return;
        }
        const t = setTimeout(() => setSlow(true), SLOW_MS);
        return () => clearTimeout(t);
    }, [loading]);

    // refetch is bound once per observer, so these stay the same function; the
    // query result objects around them are new on every render.
    const refetchBank = bankQuery.refetch;
    const refetchTree = treeQuery.refetch;
    const hasCategories = draft.categories.length > 0;
    const retry = useCallback(() => {
        setSlow(false);
        void refetchBank();
        if (hasCategories) void refetchTree();
    }, [refetchBank, refetchTree, hasCategories]);

    // ── What the student does ────────────────────────────────────────────────
    const groupOf = useCallback((key: string) => findCategory(bank, key)?.group, [bank]);

    const needsGroupSwitch = useCallback(
        (key: string) => {
            if (draft.categories.length === 0) return false;
            const current = groupOf(draft.categories[0]);
            const next = groupOf(key);
            return !!current && !!next && (current.id ?? current.slug) !== (next.id ?? next.slug);
        },
        [draft.categories, groupOf],
    );

    const setCategories = useCallback(
        (keys: string[]): CtActionResult => {
            if (keys.length === 0) {
                dispatch({ type: "setCategories", categories: [], language: draft.language });
                return { ok: true, message: null };
            }
            const language = defaultLanguage(bank, keys, draft.language);
            if (!language) {
                const added = keys.find((k) => !draft.categories.includes(k)) ?? keys[keys.length - 1];
                const name = findCategory(bank, added)?.name ?? added;
                return {
                    ok: false,
                    message: `${name} has no ${languageLabel(draft.language)} questions. Pick exams that share a language.`,
                };
            }
            // An always-included question lives and dies with its exam (R9): the
            // server adds none from an exam that is not ticked, so it leaves the
            // test, and the screen says so. A left-out one stays as it is: while
            // its exam is unticked it leaves nothing out, and ticking the exam
            // again keeps it out, as the student chose.
            const gone = draft.categories.filter((c) => !keys.includes(c));
            const drop: string[] = [];
            if (gone.length && language === draft.language) {
                for (const ref of draft.pins) {
                    const cat = refCategory(ref, index, draft.nodeInfo);
                    if (!cat || keys.includes(cat)) continue;
                    drop.push(ref.id);
                }
            }
            const droppedPins = drop.length;
            const names = gone.map((k) => findCategory(bank, k)?.name ?? k).join(", ");
            dispatch({ type: "setCategories", categories: keys, language, drop, label: droppedPins ? names : undefined });
            return { ok: true, message: droppedPins ? `Your Always include choices from ${names} were cleared` : null };
        },
        [bank, index, draft.categories, draft.language, draft.pins, draft.nodeInfo],
    );

    const switchGroup = useCallback(
        (keys: string[]) => {
            const language = defaultLanguage(bank, keys, draft.language) ?? draft.language;
            dispatch({ type: "switchGroup", categories: keys, language });
        },
        [bank, draft.language],
    );

    const setLanguage = useCallback(
        (code: string): CtActionResult => {
            if (code === draft.language) return { ok: true, message: null };
            const hadPicks = draft.pins.length > 0 || draft.removed.length > 0;
            const label = languageLabel(code);
            dispatch({ type: "setLanguage", language: code, label });
            return { ok: true, message: hadPicks ? `Your Always include and Leave out choices were cleared for ${label}` : null };
        },
        [draft.language, draft.pins.length, draft.removed.length],
    );

    const tickNode = useCallback(
        (mkey: string) => {
            const next = toggleRow(index, mkey, draft.nodes, draft.nodeInfo);
            dispatch({ type: "setNodes", nodes: next.nodes, nodeInfo: next.nodeInfo });
        },
        [index, draft.nodes, draft.nodeInfo],
    );

    const tickEverything = useCallback((): CtActionResult => {
        if (draft.nodes.length === 0) return { ok: false, message: "Tick a subject below to narrow it down." };
        dispatch({ type: "clearNodes" });
        return { ok: true, message: "Cleared your picks" };
    }, [draft.nodes.length]);

    const setFilter = useCallback(
        <K extends CtFacetKey>(facet: K, value: CtDraftFilters[K]) => {
            const nextFilters = { ...draft.filters, [facet]: value } as CtDraftFilters;
            const on = Array.isArray(value) ? value.length > 0 : value !== "any";
            const label = filterLabel(facet, on ? nextFilters : draft.filters, tree?.facets ?? null);
            dispatch({ type: "setFilter", facet, value, label: label || "a filter" });
        },
        [draft.filters, tree],
    );

    const clearFilters = useCallback(() => dispatch({ type: "clearFilters" }), []);

    const dropFilter = useCallback(
        (facet: CtFacetKey) => {
            const label = filterLabel(facet, draft.filters, tree?.facets ?? null);
            dispatch({ type: "setFilter", facet, value: withoutFacet(draft.filters, facet)[facet], label });
        },
        [draft.filters, tree],
    );

    const addRow = useCallback(
        (mkey: string) => {
            if (rowState(index, mkey, draft.nodes, draft.nodeInfo) === "on") return;
            const next = toggleRow(index, mkey, draft.nodes, draft.nodeInfo);
            dispatch({ type: "setNodes", nodes: next.nodes, nodeInfo: next.nodeInfo, label: index.rows.get(mkey)?.name });
        },
        [index, draft.nodes, draft.nodeInfo],
    );

    const pin = useCallback(
        (q: CtQuestion | CtQuestionRef): CtActionResult => {
            const ref = toRef(q, draft.categories, index, draft.nodeInfo);
            if (draft.pins.some((p) => p.id === ref.id)) return { ok: true, message: null };
            const outcome = pinOutcome(draft.pins.length, derived.n, derived.limits);
            if (outcome.ok === false) return { ok: false, message: outcome.message };
            if (outcome.raiseTo && draft.sections && derived.sections) {
                // The section the pin lands in grows (pins outside every section go to section 1).
                const target = derived.sections.find((s) => refUnder(ref, s.nodes, index, draft.nodeInfo)) ?? derived.sections[0];
                dispatch({ type: "pin", ref });
                dispatch({ type: "setSectionCount", key: target.key, count: target.count + 1 });
            } else {
                dispatch({ type: "pin", ref, raiseN: outcome.raiseTo });
            }
            return { ok: true, message: outcome.message };
        },
        [draft.pins, draft.sections, draft.nodeInfo, draft.categories, derived, index],
    );

    const unpin = useCallback((id: string) => dispatch({ type: "unpin", id }), []);
    const remove = useCallback(
        (q: CtQuestion | CtQuestionRef) => dispatch({ type: "remove", ref: toRef(q, draft.categories, index, draft.nodeInfo) }),
        [draft.categories, index, draft.nodeInfo],
    );
    const putBack = useCallback((id: string) => dispatch({ type: "putBack", id }), []);
    const putAllBack = useCallback(() => dispatch({ type: "putAllBack" }), []);

    const setCount = useCallback(
        (raw: number | string): CtActionResult => {
            const r = clampCount(raw, { bounds: derived.bounds, drawable: derived.drawable, pins: draft.pins.length, limits: derived.limits }, derived.n);
            dispatch({ type: "setN", n: r.value });
            return { ok: r.message == null, message: r.message };
        },
        [derived, draft.pins.length],
    );

    const setTimeKind = useCallback(
        (kind: CtTimeChoice["kind"]) => {
            // "Set my own" opens at the current suggestion.
            const minutes = kind === "own" && draft.time.kind !== "own" ? derived.suggestedMinutes : draft.time.minutes;
            dispatch({ type: "setTime", time: { kind, minutes, forN: kind === "own" ? derived.n : null } });
        },
        [draft.time, derived.suggestedMinutes, derived.n],
    );

    const setOwnMinutes = useCallback(
        (raw: number | string): CtActionResult => {
            const r = clampMinutes(raw, derived.limits.max_minutes, draft.time.minutes);
            dispatch({ type: "setTime", time: { kind: "own", minutes: r.value, forN: derived.n } });
            return { ok: r.message == null, message: r.message };
        },
        [derived.limits.max_minutes, derived.n, draft.time.minutes],
    );

    const applySuggestedTime = useCallback(
        () => dispatch({ type: "setTime", time: { kind: "suggested", minutes: derived.suggestedMinutes, forN: null } }),
        [derived.suggestedMinutes],
    );

    const setMode = useCallback((mode: CtMode) => dispatch({ type: "setMode", mode }), []);

    const setSectionsOn = useCallback(
        (on: boolean) => {
            // Off keeps the size the cards show (derived.n), not counts stored before questions were left out.
            dispatch({ type: "setSections", sections: on ? buildSections(draft, ctx, derived.n) : null, n: derived.n });
        },
        [draft, ctx, derived.n],
    );

    const setSectionTiming = useCallback((timing: "total" | "sections") => dispatch({ type: "setSectionTiming", timing }), []);

    const renameSection = useCallback(
        (key: string, raw: string) => {
            const view = derived.sections?.find((s) => s.key === key);
            if (!view) return;
            const { name, nameTouched } = sectionNameInput(raw, view.defaultName);
            dispatch({ type: "setSectionName", key, name, nameTouched });
        },
        [derived.sections],
    );

    const setSectionCount = useCallback(
        (key: string, raw: number | string): CtActionResult => {
            const view = derived.sections?.find((s) => s.key === key);
            if (!view) return { ok: false, message: null };
            const others = derived.sections.reduce((t, s) => t + (s.key === key ? 0 : s.count), 0);
            const r = clampSectionCount(raw, view, others, derived.limits, view.count);
            dispatch({ type: "setSectionCount", key, count: r.value });
            return { ok: r.message == null, message: r.message };
        },
        [derived.sections, derived.limits],
    );

    const setSectionMinutes = useCallback(
        (key: string, raw: number | string): CtActionResult => {
            const view = derived.sections?.find((s) => s.key === key);
            if (!view) return { ok: false, message: null };
            const others = derived.sections.reduce((t, s) => t + (s.key === key ? 0 : s.minutes), 0);
            const r = clampSectionMinutes(raw, others, derived.limits.max_minutes, view.minutes);
            dispatch({ type: "setSectionMinutes", key, minutes: r.value });
            return { ok: r.message == null, message: r.message };
        },
        [derived.sections, derived.limits.max_minutes],
    );

    const setName = useCallback((raw: string) => dispatch({ type: "setName", name: raw }), []);

    // ── Sections shaped by hand (UX 11) ──────────────────────────────────────
    // Each action is a pure operation of sections.ts. Its words come from the
    // draft of this render; what it does is applied to the draft as it is when
    // React gets to it (a second tap that lands before the re-render is not
    // lost). Undo puts the sections and N back as the operation found them.
    const runSections = useCallback(
        (compute: (d: CtDraft) => CtSectionsOp): CtSectionsActionResult => {
            const op = compute(draft);
            if (!op.ok) return { ok: false, message: op.message, undo: null, off: false, counts: {}, focus: op.focus };
            dispatch({
                type: "recheck",
                run: (current) => {
                    const next = current === draft ? op : compute(current);
                    return next.ok ? draftReducer(current, { type: "setSections", sections: next.sections, n: next.n }) : current;
                },
            });
            const was = { sections: draft.sections, n: draft.n, nTouched: draft.nTouched };
            const picks = JSON.stringify([draft.categories, draft.language, draft.nodes, draft.filters]);
            const undoIt = () =>
                dispatch({
                    type: "recheck",
                    run: (current) =>
                        JSON.stringify([current.categories, current.language, current.nodes, current.filters]) === picks ? { ...current, ...was } : current,
                });
            return { ok: true, message: op.message, undo: undoIt, off: op.off, counts: op.counts, focus: op.focus };
        },
        [draft],
    );

    const moveLine = useCallback((lineId: string, to: string) => runSections((d) => moveLineOp(d, ctx, lineId, to)), [runSections, ctx]);
    const addSection = useCallback((lineIds: string[]) => runSections((d) => addSectionOp(d, ctx, lineIds)), [runSections, ctx]);
    const removeSection = useCallback((key: string, into?: string | null) => runSections((d) => removeSectionOp(d, ctx, key, into)), [runSections, ctx]);
    const moveSection = useCallback((key: string, dir: -1 | 1) => runSections((d) => moveSectionOp(d, ctx, key, dir)), [runSections, ctx]);
    const startSectionsAgain = useCallback(() => runSections((d) => startSectionsAgainOp(d, ctx)), [runSections, ctx]);

    // The draft as it is now, for an undo held since an earlier render: the
    // "replaced" toast keeps the undo of the render before its replace.
    const currentDraft = useRef(draft);
    currentDraft.current = draft;
    const undo = useCallback(() => {
        // The notices that change raised go with it: they would no longer be true.
        // The reducer undoes the current last change, so the notices are read from the same one.
        const undone = currentDraft.current.lastChange;
        if (undone) setMessages((list) => list.filter((m) => m.change !== undone));
        dispatch({ type: "undo" });
    }, []);
    const startOver = useCallback(() => {
        setRestoredShown(false);
        dispatch({ type: "startOver", token: makeClientToken() });
    }, []);

    const replaceDraft = useCallback(
        (next: CtDraft, extra: string[] = []) => {
            const replacedChanges = hasChanges(draft);
            setRestoredShown(false);
            const change: CtLastChange | null = replacedChanges ? { label: "Started a new test", undo: { ...draft, lastChange: null } } : null;
            dispatch({ type: "replace", draft: change ? { ...next, lastChange: change } : next });
            // Tied to the replace: its Undo takes these lines away with the draft they describe.
            notify(extra, change);
            return { replacedChanges };
        },
        [draft, notify],
    );

    const createInput = useCallback(() => toCreateInput(draft, createPlan(draft, derived)), [draft, derived]);

    const markCreated = useCallback(() => {
        unsaved.current = null;
        clearDraft(store);
        setRestoredShown(false);
        dispatch({ type: "replace", draft: newDraft(makeClientToken(), { categories: draft.categories, language: draft.language }) });
        // The quota moved; the hub and Set up read it from the bank.
        queryClient.invalidateQueries({ queryKey: ctKeys.bank() });
    }, [store, draft.categories, draft.language, queryClient]);

    // ── Words ────────────────────────────────────────────────────────────────
    const parts = useMemo(() => receiptParts(derived.parts), [derived.parts]);
    const today = bank?.today ?? null;
    const bar = useMemo(
        () =>
            testBar({
                step,
                categoryLabel: derived.categoryLabel,
                // Until the tree is in, the bank's own count for these exams.
                examCount: tree && ready ? tree.total : bankCount(bank, draft.categories, draft.language),
                parts,
                drawable: derived.drawable,
                filters: activeFacets(draft.filters).length,
                pins: draft.pins.length,
                removed: draft.removed.length,
                n: derived.n,
                minutes: derived.minutes,
                mode: draft.mode,
                // Only the sections that will be sent (a skipped one is not; one left is a test of one).
                sections: derived.sentSections,
                today,
                maxPerDay: derived.limits.max_tests_per_day,
                thin: derived.thin,
                zero: derived.zero,
                counting,
                creating,
                slow,
            }),
        [step, derived, tree, ready, bank, parts, draft.categories, draft.language, draft.filters, draft.pins.length, draft.removed.length, draft.mode, today, counting, creating, slow],
    );

    const restored = restoredShown && hasChanges(draft) ? restoredLine(parts, derived.categoryLabel) : null;
    const zero = useMemo(() => zeroNotice(draft), [draft]);
    const dismissRestored = useCallback(() => setRestoredShown(false), []);
    const bankLoading = bankQuery.isLoading;
    const treeLoading = treeQuery.isLoading;
    const error = bankQuery.error ?? treeQuery.error ?? null;

    // One object for every useBuilder() consumer, rebuilt only when something
    // in it changed: a provider re-render for any other reason (the parent, a
    // query's fetch status) must not re-render every step component.
    const value = useMemo<CtBuilderValue>(
        () => ({
            draft,
            dispatch,
            scope,
            bank,
            bankLoading,
            tree,
            index,
            treeLoading,
            counting,
            ready,
            slow,
            error,
            retry,
            derived,
            receiptParts: parts,
            bar,
            widenings: wider,
            zeroNotice: zero,
            restoredLine: restored,
            dismissRestored,
            messages,
            dismissMessage,
            creating,
            setCreating,
            setCategories,
            needsGroupSwitch,
            switchGroup,
            setLanguage,
            tickNode,
            tickEverything,
            setFilter,
            clearFilters,
            dropFilter,
            addRow,
            pin,
            unpin,
            remove,
            putBack,
            putAllBack,
            setCount,
            setTimeKind,
            setOwnMinutes,
            applySuggestedTime,
            setMode,
            setSectionsOn,
            setSectionTiming,
            renameSection,
            setSectionCount,
            setSectionMinutes,
            setName,
            moveLine,
            addSection,
            removeSection,
            moveSection,
            startSectionsAgain,
            undo,
            startOver,
            replaceDraft,
            createInput,
            markCreated,
        }),
        [
            draft, scope, bank, bankLoading, tree, index, treeLoading, counting, ready, slow, error, retry, derived, parts, bar,
            wider, zero, restored, dismissRestored, messages, dismissMessage, creating, setCategories, needsGroupSwitch,
            switchGroup, setLanguage, tickNode, tickEverything, setFilter, clearFilters, dropFilter, addRow, pin, unpin, remove,
            putBack, putAllBack, setCount, setTimeKind, setOwnMinutes, applySuggestedTime, setMode, setSectionsOn,
            setSectionTiming, renameSection, setSectionCount, setSectionMinutes, setName, moveLine, addSection,
            removeSection, moveSection, startSectionsAgain, undo,
            startOver, replaceDraft, createInput, markCreated,
        ],
    );

    return <BuilderContext.Provider value={value}>{children}</BuilderContext.Provider>;
}
