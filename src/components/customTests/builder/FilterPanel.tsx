/**
 * FilterPanel — "more ways to filter" (docs/custom-tests-ux.md 3.6, 4.4).
 *
 *   Filters                        (Clear all) (✕)
 *   Where the questions come from
 *   All 630 are from previous-year papers.          one value → a sentence
 *   Year
 *   (2024 · 90)                                     multi-select chips
 *   Picking a year leaves out 6 papers that have no year on them.
 *   Papers                           All papers ⌄   inline, never a 2nd drawer
 *   Question type
 *   Your history   (●Any)(○Not seen before · 412)
 *   [             Done · 137 questions            ]
 *
 * A vaul drawer from the bottom below 768 px, a 400 px sheet from the right
 * above. Every value shows how many questions it yields under the other
 * filters (the tree's facet counts), a value that yields nothing is not
 * offered, and a facet with a single value is said as a sentence rather than
 * offered as a choice that changes nothing. Taps apply at once; the provider
 * refetches the tree 300 ms after they settle. The button only closes, so it
 * says "Done" (it used to say "Show 137 questions", but what it shows is the
 * topics again; "See the 137 questions" on Your test is the one that lists
 * them), and reads the exact count of what is ticked (UX 0.3).
 */
import { useEffect, useId, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { DRAWER_STILL } from "@/components/customTests/kit";
import { cn } from "@/lib/utils";
import { activeFilterCount } from "@/lib/customTests/draft";
import type { CtDraftFilters, CtFacetKey } from "@/lib/customTests/draft";
import { foldText } from "@/lib/customTests/tree";
import { fmtInt, plural } from "@/lib/customTests/format";
import type { CtAnswerFamily, CtFacets, CtHistory, CtPaperType } from "@/lib/customTests/types";

export type FilterPanelProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Null while the first tree is still on its way. */
    facets: CtFacets | null;
    filters: CtDraftFilters;
    /** Can be drawn for the ticks as they stand: the button's number. */
    drawable: number;
    onChange: <K extends CtFacetKey>(facet: K, value: CtDraftFilters[K]) => void;
    onClearAll: () => void;
    /** Takes focus back when the panel closes (it opens without a Radix trigger, so nothing else would). */
    returnFocusRef?: RefObject<HTMLElement>;
};

const PAPER_SEARCH_FROM = 21;
const TYPE_LABELS: Record<CtPaperType, string> = { pyq: "Previous year", mock: "Mock" };
const TYPE_SENTENCES: Record<CtPaperType, (n: string) => string> = {
    pyq: (n) => `All ${n} are from previous-year papers.`,
    mock: (n) => `All ${n} are from creators' mock papers.`,
};
const FAMILY_LABELS: Record<CtAnswerFamily, string> = { single: "Single choice", multi: "Multiple choice", numeric: "Numeric", text: "Text" };

function useMinWidth(px: number): boolean {
    const query = `(min-width: ${px}px)`;
    const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
    const [on, setOn] = useState(read);
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mql = window.matchMedia(query);
        const change = () => setOn(mql.matches);
        change();
        mql.addEventListener?.("change", change);
        return () => mql.removeEventListener?.("change", change);
    }, [query]);
    return on;
}

const toggle = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/**
 * A filter value. Never colour alone (UX 8): a multi-select chip shows a ✓
 * when it is on, a radio chip a filled ● / empty ○ dot, as the wireframe draws
 * them. The count is the label's size, in tabular digits.
 */
const Chip = ({ on, onClick, label, n, role = "toggle" }: { on: boolean; onClick: () => void; label: string; n?: number; role?: "toggle" | "radio" }) => (
    <button
        type="button"
        onClick={onClick}
        {...(role === "radio" ? { role: "radio", "aria-checked": on } : { "aria-pressed": on })}
        className={cn(
            "inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            on ? "border-[#6C3EF4] bg-[#6C3EF4]/[0.08] text-[#5B2FE3]" : "border-border bg-card text-foreground [@media(hover:hover)]:hover:border-[#6C3EF4]/40",
            role === "toggle" && on && "pl-3",
        )}
    >
        {role === "radio" ? (
            <span
                aria-hidden="true"
                data-mark="dot"
                className={cn("h-3 w-3 shrink-0 rounded-full border-2", on ? "border-[#6C3EF4] bg-[#6C3EF4] shadow-[inset_0_0_0_2px_white]" : "border-muted-foreground/50")}
            />
        ) : (
            on && <Check aria-hidden="true" data-mark="check" className="h-4 w-4 shrink-0" strokeWidth={2.5} />
        )}
        {label}
        {n != null && <span className={cn("text-sm tabular-nums", on ? "text-[#5B2FE3]/80" : "text-muted-foreground")}>· {fmtInt(n)}&nbsp;Q</span>}
    </button>
);

const Facet = ({ title, children }: { title: string; children: ReactNode }) => (
    <section className="space-y-2.5 py-4">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {children}
    </section>
);

const Sentence = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground [text-wrap:pretty]">{children}</p>;

const FilterBody = ({ facets, filters, onChange }: Pick<FilterPanelProps, "facets" | "filters" | "onChange">) => {
    const [papersOpen, setPapersOpen] = useState(filters.papers.length > 0);
    const [paperQuery, setPaperQuery] = useState("");
    const searchId = useId();

    if (!facets) {
        return (
            <div role="status" aria-busy="true" className="space-y-4 py-4">
                <span className="sr-only">Loading…</span>
                {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} aria-hidden="true" className="space-y-2.5">
                        <Skeleton className="h-4 w-40" />
                        <Skeleton className="h-11 w-48 rounded-full" />
                    </div>
                ))}
            </div>
        );
    }

    // A value that yields nothing is not offered — unless it is the one already picked.
    const types = facets.paper_types.filter((t) => t.n > 0 || filters.paper_types.includes(t.v));
    const typesTotal = types.reduce((s, t) => s + t.n, 0);

    const years = facets.years
        .filter((y): y is { v: number; n: number } => y.v != null && (y.n > 0 || filters.years.includes(y.v)))
        .sort((a, b) => b.v - a.v);
    const hasNoYear = facets.years.some((y) => y.v == null && y.n > 0);
    const noYearPapers = facets.papers.filter((p) => p.year == null).length;
    // One year and nothing without a year: picking it would change nothing, so it is not offered.
    const showYears = years.length > 1 || (years.length === 1 && (hasNoYear || filters.years.length > 0));

    const papers = facets.papers
        .filter((p) => p.n > 0 || filters.papers.includes(p.id))
        .sort((a, b) => (b.year ?? -1) - (a.year ?? -1) || a.name.localeCompare(b.name));
    const q = foldText(paperQuery);
    const shownPapers = papers.length >= PAPER_SEARCH_FROM && q ? papers.filter((p) => foldText(p.name).includes(q)) : papers;

    const families = facets.answer_types.filter((t) => t.n > 0 || filters.answer_types.includes(t.v));
    const { unseen, wrong } = facets.history;
    const showHistory = unseen > 0 || wrong > 0 || filters.history !== "any";

    const setHistory = (h: CtHistory) => onChange("history", h);

    return (
        <div className="divide-y divide-border/60">
            {types.length > 0 && (
                <Facet title="Where the questions come from">
                    {types.length === 1 && filters.paper_types.length === 0 ? (
                        <Sentence>{TYPE_SENTENCES[types[0].v](fmtInt(typesTotal))}</Sentence>
                    ) : (
                        <div className="flex flex-wrap gap-2">
                            {types.map((t) => (
                                <Chip
                                    key={t.v}
                                    on={filters.paper_types.includes(t.v)}
                                    onClick={() => onChange("paper_types", toggle(filters.paper_types, t.v))}
                                    label={TYPE_LABELS[t.v]}
                                    n={t.n}
                                />
                            ))}
                        </div>
                    )}
                </Facet>
            )}

            {showYears && (
                <Facet title="Year">
                    <div className="flex flex-wrap gap-2">
                        {years.map((y) => (
                            <Chip key={y.v} on={filters.years.includes(y.v)} onClick={() => onChange("years", toggle(filters.years, y.v))} label={String(y.v)} n={y.n} />
                        ))}
                    </div>
                    {noYearPapers > 0 && (
                        <Sentence>
                            {noYearPapers === 1
                                ? "Picking a year leaves out 1 paper that has no year on it."
                                : `Picking a year leaves out ${fmtInt(noYearPapers)} papers that have no year on them.`}
                        </Sentence>
                    )}
                </Facet>
            )}

            {papers.length > 1 && (
                <section className="py-2">
                    <Collapsible open={papersOpen} onOpenChange={setPapersOpen}>
                        <CollapsibleTrigger className="flex h-12 w-full items-center justify-between gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <span className="text-sm font-semibold text-foreground">Papers</span>
                            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                                {filters.papers.length ? plural(filters.papers.length, "paper", "papers") : "All papers"}
                                <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform duration-200 motion-reduce:transition-none", papersOpen && "rotate-180")} />
                            </span>
                        </CollapsibleTrigger>
                        <CollapsibleContent className="space-y-2 pb-2">
                            {papers.length >= PAPER_SEARCH_FROM && (
                                <div className="relative">
                                    <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                    <input
                                        id={searchId}
                                        type="search"
                                        value={paperQuery}
                                        onChange={(e) => setPaperQuery(e.target.value)}
                                        placeholder="Search papers"
                                        aria-label="Search papers"
                                        className="h-11 w-full rounded-xl border border-input bg-card pl-10 pr-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
                                    />
                                </div>
                            )}
                            <div className="divide-y divide-border/60 rounded-xl border border-border/60">
                                {shownPapers.map((p) => {
                                    const on = filters.papers.includes(p.id);
                                    return (
                                        <label key={p.id} className="flex min-h-12 cursor-pointer items-center gap-3 px-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring">
                                            <input type="checkbox" checked={on} onChange={() => onChange("papers", toggle(filters.papers, p.id))} className="h-5 w-5 shrink-0 accent-[#6C3EF4]" />
                                            <span className="min-w-0 flex-1 py-2 text-sm leading-snug text-foreground">{p.name}</span>
                                            <span className="shrink-0 whitespace-nowrap text-[13px] tabular-nums text-muted-foreground">{fmtInt(p.n)}&nbsp;Q</span>
                                        </label>
                                    );
                                })}
                                {shownPapers.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No paper called “{paperQuery.trim()}”.</p>}
                            </div>
                        </CollapsibleContent>
                    </Collapsible>
                </section>
            )}

            {families.length > 0 && (
                <Facet title="Question type">
                    {families.length === 1 && filters.answer_types.length === 0 ? (
                        <Sentence>{`All ${fmtInt(families[0].n)} are ${FAMILY_LABELS[families[0].v].toLowerCase()}.`}</Sentence>
                    ) : (
                        <div className="flex flex-wrap gap-2">
                            {families.map((t) => (
                                <Chip
                                    key={t.v}
                                    on={filters.answer_types.includes(t.v)}
                                    onClick={() => onChange("answer_types", toggle(filters.answer_types, t.v))}
                                    label={FAMILY_LABELS[t.v]}
                                    n={t.n}
                                />
                            ))}
                        </div>
                    )}
                </Facet>
            )}

            {showHistory && (
                <Facet title="Your history">
                    <div role="radiogroup" aria-label="Your history" className="flex flex-wrap gap-2">
                        <Chip role="radio" on={filters.history === "any"} onClick={() => setHistory("any")} label="Any" />
                        {(unseen > 0 || filters.history === "unseen") && (
                            <Chip role="radio" on={filters.history === "unseen"} onClick={() => setHistory("unseen")} label="Not seen before" n={unseen} />
                        )}
                        {(wrong > 0 || filters.history === "wrong") && (
                            <Chip role="radio" on={filters.history === "wrong"} onClick={() => setHistory("wrong")} label="Got wrong before" n={wrong} />
                        )}
                    </div>
                </Facet>
            )}
        </div>
    );
};

const FilterPanel = ({ open, onOpenChange, facets, filters, drawable, onChange, onClearAll, returnFocusRef }: FilterPanelProps) => {
    const wide = useMinWidth(768);
    const returnFocus = (e: Event) => {
        if (!returnFocusRef?.current) return;
        e.preventDefault();
        returnFocusRef.current.focus({ preventScroll: true });
    };
    const on = activeFilterCount(filters);

    const TITLE = "font-display text-lg font-bold text-foreground";
    const header = (title: ReactNode) => (
        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 pb-3 pt-3">
            {title}
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    onClick={onClearAll}
                    disabled={on === 0}
                    className="h-11 rounded-xl px-3 text-sm font-semibold text-[#5B2FE3] transition-colors hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
                >
                    Clear all
                </button>
                <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    aria-label="Close"
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <X aria-hidden="true" className="h-5 w-5" />
                </button>
            </div>
        </div>
    );

    const footer = (
        <div className="border-t border-border/60 bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
            <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-[#6C3EF4] text-base font-semibold tabular-nums text-white shadow-lg shadow-[#6C3EF4]/30 transition-colors hover:bg-[#5B2FE3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
                Done · {plural(drawable, "question", "questions")}
            </button>
        </div>
    );

    const body = (
        <div className="min-h-0 flex-1 overflow-y-auto px-4">
            <FilterBody facets={facets} filters={filters} onChange={onChange} />
        </div>
    );

    if (wide) {
        return (
            <Sheet open={open} onOpenChange={onOpenChange}>
                {/* The sheet's own corner ✕ is replaced by the 44 px Close in the header. */}
                <SheetContent side="right" onCloseAutoFocus={returnFocus} className="flex w-[400px] flex-col gap-0 p-0 sm:max-w-[400px] [&>button:last-child]:hidden">
                    {header(<SheetTitle className={TITLE}>Filters</SheetTitle>)}
                    <SheetDescription className="sr-only">Narrow the questions by where they come from, year, paper, type and your history.</SheetDescription>
                    {body}
                    {footer}
                </SheetContent>
            </Sheet>
        );
    }

    return (
        // autoFocus: without it vaul leaves focus on the page behind the overlay (UX 8).
        <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false} autoFocus>
            <DrawerContent className={cn("flex max-h-[88vh] flex-col bg-card", DRAWER_STILL)} onCloseAutoFocus={returnFocus}>
                {header(<DrawerTitle className={TITLE}>Filters</DrawerTitle>)}
                <DrawerDescription className="sr-only">Narrow the questions by where they come from, year, paper, type and your history.</DrawerDescription>
                {body}
                {footer}
            </DrawerContent>
        </Drawer>
    );
};

export default FilterPanel;
