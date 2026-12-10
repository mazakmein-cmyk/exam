/**
 * StepChoose — step 1, "What do you want to practise?" (docs/custom-tests-ux.md
 * 3.5, 3.6, 4.2–4.5).
 *
 *   What do you want to practise?
 *   Tick what you want, or keep Everything.
 *   ┌ 🔍 Search topics ┐ (⚙ Filters · 2)      one row, sticky at the top of the body
 *   (2024 ✕) (Not seen before ✕)             a filter that is on, with its own way off
 *   Questions in (●English)(○Hindi)          only when the exam step was skipped
 *   ☑ Everything in SSC MTS            630   the tree (SyllabusTree)
 *   Everything includes 18 questions that have no topic yet.
 *
 * Search and Filters share one row: they are the two ways to narrow what is on
 * screen. A filter that is on is shown as a chip right under them — what is
 * narrowing the counts is always in sight, and one tap takes it off (with
 * Undo), without opening the panel.
 *
 * Nothing is ticked to begin with and the purple button works at once: no
 * ticks is the whole exam. Searching swaps the tree for a flat list of
 * matches but keeps the tree mounted underneath, so clearing the field brings
 * it back exactly as it was (open subject, scroll and all).
 *
 * The thin and zero notices sit here, in the body above the tree (the top of
 * what the student is editing), and bring themselves into view when they
 * appear; the bar holds only the receipt and the buttons.
 *
 * The search field is the house's: no browser clear ✕ or spell-check squiggle,
 * our own 44 px clear button, and a placeholder that fits a 320 px phone.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Notice, SlowHint, TreeSkeleton, UndoStub } from "@/components/customTests/kit";
import { ThinNotice, ZeroNotice } from "@/components/customTests/builder/BodyNotices";
import { useBuilder } from "@/components/customTests/builder/BuilderProvider";
import SyllabusTree, { TopicSearchResults } from "@/components/customTests/builder/SyllabusTree";
import FilterPanel from "@/components/customTests/builder/FilterPanel";
import { LanguageControl } from "@/components/customTests/builder/StepExam";
import { activeFacets } from "@/lib/customTests/draft";
import type { CtFacetKey } from "@/lib/customTests/draft";
import { filterLabel } from "@/lib/customTests/setup";
import { bankCategories, findCategory, nodeInfoFor, searchTree, sharedLanguages } from "@/lib/customTests/tree";
import { languageLabel } from "@/lib/customTests/names";
import { plural } from "@/lib/customTests/format";

/** The step's one line under its heading: the default already works, and what a tick does. */
const CHOOSE_LINE = "Tick what you want, or keep Everything.";
const SEARCH_DEBOUNCE_MS = 150;
const HINT_MS = 3000;
/** The sticky search strip: 44 px field + 8 px above and below. Open subjects stick under it. */
const SEARCH_STRIP = 60;

/** `foot`: shown under the tree (where the row it is about was), not above it. */
type Stub = { text: string; label: string; foot?: boolean };

/** "Search topics, e.g. Percentage" needs room beside the Filters button: below 520 px the short form. */
function useWideEnoughForHint(): boolean {
    const query = "(min-width: 520px)";
    const read = () => typeof window === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia(query).matches;
    const [on, setOn] = useState(read);
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mql = window.matchMedia(query);
        const change = () => setOn(mql.matches);
        change();
        mql.addEventListener?.("change", change);
        return () => mql.removeEventListener?.("change", change);
    }, []);
    return on;
}

const StepChoose = () => {
    const b = useBuilder();
    const { draft, derived, index, tree, bank } = b;

    const [query, setQuery] = useState("");
    const [settled, setSettled] = useState("");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const filtersButton = useRef<HTMLButtonElement>(null);
    const [stub, setStub] = useState<Stub | null>(null);
    const [hint, setHint] = useState<string | null>(null);
    const searchField = useRef<HTMLInputElement>(null);
    const fullHint = useWideEnoughForHint();

    useEffect(() => {
        const t = setTimeout(() => setSettled(query), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(t);
    }, [query]);

    useEffect(() => {
        if (!hint) return;
        const t = setTimeout(() => setHint(null), HINT_MS);
        return () => clearTimeout(t);
    }, [hint]);

    const search = useMemo(() => searchTree(index, settled), [index, settled]);
    // Each kind of filter that is on, as its chip names it ("Year 2024", "Not seen before").
    const onFacets = activeFacets(draft.filters).map((facet) => ({ facet, label: filterLabel(facet, draft.filters, tree?.facets ?? null) }));
    // One count everywhere: the chips here, "Filters · 2" on the button, "· 2 filters" on the bar.
    const filtersOn = onFacets.length;
    const multiExam = bankCategories(bank).length > 1;
    const languages = sharedLanguages(bank, draft.categories);
    const liveStub = stub && draft.lastChange?.label === stub.label ? stub : null;
    const undoStub = liveStub && (
        <UndoStub
            key={liveStub.text}
            label={liveStub.text}
            onUndo={() => {
                b.undo();
                setStub(null);
            }}
            onExpire={() => setStub(null)}
        />
    );

    const everything = () => {
        const r = b.tickEverything();
        if (r.ok) {
            setHint(null);
            setStub({ text: "Cleared your picks", label: "Cleared your picks" });
        } else setHint(r.message);
    };

    // A topic a filter has emptied has no row to tick again once it is taken out
    // (the filter hides it), so its way back is an Undo, in the place the row was.
    const untickEmptied = (mkey: string) => {
        const infoOf = (id: string) => nodeInfoFor(id, index) ?? draft.nodeInfo[id];
        const gone = draft.nodes.filter((id) => infoOf(id)?.mkey === mkey);
        const keep = draft.nodes.filter((id) => !gone.includes(id));
        const name = gone.length > 0 ? infoOf(gone[0])?.name ?? "" : "";
        b.dispatch({ type: "setNodes", nodes: keep, nodeInfo: draft.nodeInfo, label: name || undefined });
        setHint(null);
        setStub(name ? { text: `Removed ${name}`, label: name, foot: true } : null);
    };

    const changeLanguage = (code: string) => {
        const r = b.setLanguage(code);
        const label = languageLabel(code);
        setStub(r.message ? { text: r.message, label } : null);
    };

    const takeOffFilter = (facet: CtFacetKey, label: string) => {
        b.dropFilter(facet);
        setHint(null);
        setStub({ text: `Removed ${label}`, label });
        // The chip that held focus is gone: the Filters button is the nearest thing still there.
        filtersButton.current?.focus({ preventScroll: true });
    };

    return (
        <div className="space-y-4">
            <div className="space-y-1.5">
                <h1 data-step-heading tabIndex={-1} className="font-display text-[22px] font-bold leading-7 text-foreground [text-wrap:balance] focus:outline-none">
                    What do you want to practise?
                </h1>
                {/* One short line (UX 12 rule 8): the default already works. Rows need no instructions — a tap ticks. */}
                <p className="text-sm text-muted-foreground [text-wrap:pretty]">{CHOOSE_LINE}</p>
            </div>

            {!tree ? (
                <>
                    <TreeSkeleton />
                    <SlowHint loading={!tree} onRetry={b.retry} />
                    {b.error != null && (
                        <Notice tone="error" text="Something went wrong. Your choices are kept." actions={[{ label: "Try again", onClick: b.retry }]} />
                    )}
                </>
            ) : (
                <>
                    {/* Solid to its bottom edge, and a hair over it, so rows scrolling under it never show through. */}
                    <div className="sticky top-0 z-20 -mx-4 flex gap-2 bg-card px-4 py-2 shadow-[0_1px_0_0_hsl(var(--card))]" style={{ height: SEARCH_STRIP }}>
                        <div className="relative min-w-0 flex-1">
                            <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <input
                                ref={searchField}
                                type="search"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={fullHint ? "Search topics, e.g. Percentage" : "Search topics"}
                                aria-label="Search topics"
                                autoComplete="off"
                                spellCheck={false}
                                autoCorrect="off"
                                autoCapitalize="none"
                                className="h-11 w-full rounded-xl border border-input bg-card pl-10 pr-12 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm [&::-webkit-search-cancel-button]:appearance-none"
                            />
                            {query && (
                                <button
                                    type="button"
                                    aria-label="Clear search"
                                    onClick={() => {
                                        setQuery("");
                                        setSettled("");
                                        searchField.current?.focus();
                                    }}
                                    className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <X aria-hidden="true" className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        <button
                            ref={filtersButton}
                            type="button"
                            onClick={() => setFiltersOpen(true)}
                            aria-haspopup="dialog"
                            aria-expanded={filtersOpen}
                            aria-label={filtersOn > 0 ? `Filters, ${filtersOn} on` : "Filters: year, paper and more"}
                            className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                filtersOn > 0
                                    ? "border-[#6C3EF4] bg-[#6C3EF4]/[0.08] text-[#5B2FE3]"
                                    : "border-border bg-card text-foreground [@media(hover:hover)]:hover:border-[#6C3EF4]/40"
                            }`}
                        >
                            <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
                            <span className="tabular-nums">{filtersOn > 0 ? `Filters · ${filtersOn}` : "Filters"}</span>
                        </button>
                    </div>

                    {onFacets.length > 0 && (
                        <ul aria-label="Filters that are on" className="-mt-2 flex flex-wrap gap-2">
                            {onFacets.map(({ facet, label }) => (
                                <li key={facet}>
                                    <button
                                        type="button"
                                        onClick={() => takeOffFilter(facet, label)}
                                        aria-label={`Remove filter: ${label}`}
                                        className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-[#6C3EF4]/30 bg-[#6C3EF4]/[0.06] py-1 pl-3.5 pr-2.5 text-left text-sm font-medium text-[#5B2FE3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-[#6C3EF4]/[0.12]"
                                    >
                                        <span className="min-w-0 break-words tabular-nums">{label}</span>
                                        <X aria-hidden="true" className="h-4 w-4 shrink-0" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    {!multiExam && languages.length > 1 && <LanguageControl languages={languages} value={draft.language} onChange={changeLanguage} />}

                    {!liveStub?.foot && undoStub}
                    {hint && (
                        <p role="status" className="text-sm font-medium text-muted-foreground">
                            {hint}
                        </p>
                    )}

                    <ThinNotice />
                    <ZeroNotice />

                    {search && (
                        <TopicSearchResults query={settled} result={search} index={index} nodes={draft.nodes} nodeInfo={draft.nodeInfo} onToggle={b.tickNode} />
                    )}
                    {/* overflow-clip keeps the rounded corners whole (rows paint square backgrounds)
                        without becoming a scroll container, so the open subject still sticks. */}
                    <div hidden={!!search} className="overflow-clip rounded-xl border border-border/60 bg-card">
                        <SyllabusTree
                            index={index}
                            nodes={draft.nodes}
                            nodeInfo={draft.nodeInfo}
                            categories={draft.categories}
                            categoryName={(key) => findCategory(bank, key)?.name ?? key}
                            everythingLabel={`Everything in ${derived.categoryLabel}`}
                            onToggle={b.tickNode}
                            onEverything={everything}
                            onUntickEmptied={untickEmptied}
                            stickyTop={SEARCH_STRIP}
                        />
                    </div>
                    {/* An emptied topic sat at the foot of the tree: its Undo takes that place. */}
                    {liveStub?.foot && !search && undoStub}

                    {index.untagged > 0 && !search && (
                        <p className="text-sm text-muted-foreground [text-wrap:pretty]">
                            Everything includes {plural(index.untagged, "question", "questions")} that{" "}
                            {index.untagged === 1 ? "has" : "have"} no topic yet.
                        </p>
                    )}
                </>
            )}

            <FilterPanel
                open={filtersOpen}
                onOpenChange={setFiltersOpen}
                facets={tree?.facets ?? null}
                filters={draft.filters}
                drawable={derived.drawable}
                onChange={b.setFilter}
                onClearAll={b.clearFilters}
                returnFocusRef={filtersButton}
            />
        </div>
    );
};

export default StepChoose;
