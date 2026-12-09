/**
 * StepChoose — step 1, "What do you want to practise?" (docs/custom-tests-ux.md
 * 3.5, 3.6, 4.2–4.5).
 *
 *   What do you want to practise?
 *   Tick a subject, or open it to pick chapters and topics.
 *   ┌ 🔍 Search topics, e.g. Percentage ┐     sticky at the top of the body
 *   (⚙ Filters · none ›)
 *   Questions in (●English)(○Hindi)          only when the exam step was skipped
 *   ☑ Everything in SSC MTS            630   the tree (SyllabusTree)
 *   Everything includes 18 questions that have no topic yet.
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
import { ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { Notice, SlowHint, TreeSkeleton, UndoStub } from "@/components/customTests/kit";
import { ThinNotice, ZeroNotice } from "@/components/customTests/builder/BodyNotices";
import { useBuilder } from "@/components/customTests/builder/BuilderProvider";
import SyllabusTree, { TopicSearchResults } from "@/components/customTests/builder/SyllabusTree";
import FilterPanel from "@/components/customTests/builder/FilterPanel";
import { LanguageControl } from "@/components/customTests/builder/StepExam";
import { activeFacets, activeFilterCount } from "@/lib/customTests/draft";
import { filterLabel } from "@/lib/customTests/setup";
import { bankCategories, findCategory, nodeInfoFor, searchTree, sharedLanguages } from "@/lib/customTests/tree";
import { languageLabel } from "@/lib/customTests/names";
import { plural } from "@/lib/customTests/format";

/** The step's one line under its heading. */
const CHOOSE_LINE = "Leave Everything ticked, or tick what you want. Tap a name to see its chapters and topics.";
const SEARCH_DEBOUNCE_MS = 150;
const HINT_MS = 3000;
/** The sticky search strip: 44 px field + 8 px above and below. Open subjects stick under it. */
const SEARCH_STRIP = 60;

type Stub = { text: string; label: string };

/** "Search topics, e.g. Percentage" is cut at 320 px: below 360 the short form. */
function useWideEnoughForHint(): boolean {
    const query = "(min-width: 360px)";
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
    const filtersOn = activeFilterCount(draft.filters);
    // Says what the filters are before they are opened, and what is on once one is (UX 12 rules 5, 9).
    const onFacets = activeFacets(draft.filters);
    const filtersWord =
        filtersOn === 0
            ? "Filter by year, paper and more"
            : filtersOn === 1 && onFacets.length === 1
              ? `Filters · ${filterLabel(onFacets[0], draft.filters, tree?.facets ?? null)}`
              : `Filters · ${filtersOn} on`;
    const multiExam = bankCategories(bank).length > 1;
    const languages = sharedLanguages(bank, draft.categories);
    const liveStub = stub && draft.lastChange?.label === stub.label ? stub : null;

    const everything = () => {
        const r = b.tickEverything();
        if (r.ok) {
            setHint(null);
            setStub({ text: "Cleared your picks", label: "Cleared your picks" });
        } else setHint(r.message);
    };

    const untickEmptied = (mkey: string) => {
        const keep = draft.nodes.filter((id) => (nodeInfoFor(id, index) ?? draft.nodeInfo[id])?.mkey !== mkey);
        b.dispatch({ type: "setNodes", nodes: keep, nodeInfo: draft.nodeInfo });
    };

    const changeLanguage = (code: string) => {
        const r = b.setLanguage(code);
        const label = languageLabel(code);
        setStub(r.message ? { text: r.message, label } : null);
    };

    return (
        <div className="space-y-4">
            <div className="space-y-1.5">
                <h1 data-step-heading tabIndex={-1} className="font-display text-[22px] font-bold leading-7 text-foreground [text-wrap:balance] focus:outline-none">
                    What do you want to practise?
                </h1>
                {/* One line (UX 12 rule 8): the default already works, and the row's two targets — the box ticks, the name opens. */}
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
                    <div className="sticky top-0 z-20 -mx-4 bg-card px-4 py-2 shadow-[0_1px_0_0_hsl(var(--card))]" style={{ height: SEARCH_STRIP }}>
                        <div className="relative">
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
                    </div>

                    <button
                        ref={filtersButton}
                        type="button"
                        onClick={() => setFiltersOpen(true)}
                        aria-haspopup="dialog"
                        aria-expanded={filtersOpen}
                        className="-mt-2 inline-flex h-11 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:border-[#6C3EF4]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <SlidersHorizontal aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                        <span className="tabular-nums">{filtersWord}</span>
                        <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                    </button>

                    {!multiExam && languages.length > 1 && <LanguageControl languages={languages} value={draft.language} onChange={changeLanguage} />}

                    {liveStub && (
                        <UndoStub
                            key={liveStub.text}
                            label={liveStub.text}
                            onUndo={() => {
                                b.undo();
                                setStub(null);
                            }}
                            onExpire={() => setStub(null)}
                        />
                    )}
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
