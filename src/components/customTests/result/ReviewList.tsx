/**
 * ReviewList — "Every question" (docs/custom-tests-ux.md 3.15, 3.16):
 *
 *   Tap a question to see the right answer.
 *   [ All 25 | Wrong 5 | Skipped 3 | Correct 17 ]    a filter with 0 is not shown
 *   GRAMMAR · 3 QUESTIONS                             a sectional test, under All
 *   Q 1  ✓ Correct                     41 s
 *   Q 2  Not asked — its paper was removed            a stub keeps the numbering whole
 *   …                                                 20 a page
 *   ( ‹ Prev )   Page 1 of 2   ( Next › )
 *
 * custom_test_result hands every question over at once (a test has at most a
 * few hundred, UX 0.8), so filtering and paging are done here, with no
 * request. A new filter starts again at page 1; a new page scrolls the list's
 * top into view and puts focus on its first row, since the Pager does not
 * move focus itself.
 *
 * The filters are one segmented row that always fits: on a phone each
 * segment is the word over its count, from 640 px the two side by side.
 */
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { Pager } from "@/components/customTests/kit";
import Notice from "@/components/customTests/kit/Notice";
import { keepUnits } from "@/components/customTests/test/testModel";
import { fmtInt } from "@/lib/customTests/format";
import { cn } from "@/lib/utils";
import type { CtReviewQuestion } from "@/lib/customTests/types";
import ReviewRow from "./ReviewRow";
import {
    filterCounts,
    matchesFilter,
    NOT_ASKED_SHORT,
    removedNotice,
    REVIEW_FILTERS,
    REVIEW_PAGE_SIZE,
    sectionHeading,
    type ReviewFilter,
} from "./resultModel";

export type ReviewListProps = {
    rows: CtReviewQuestion[];
    /** Questions never asked (their paper left before the submit): stubs in their place under All. */
    notAsked?: CtReviewQuestion[];
    /** The test's sections in order, when it has two or more: headings under All. */
    sections?: { name: string; total: number }[];
    className?: string;
};

type Entry = { q: CtReviewQuestion; asked: boolean };

const TAP_LINE = "Tap a question to see the right answer.";

const ReviewList = ({ rows, notAsked = [], sections = [], className }: ReviewListProps) => {
    const [filter, setFilter] = useState<ReviewFilter>("all");
    const [page, setPage] = useState(1);
    const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
    const headingId = useId();
    const listRef = useRef<HTMLDivElement>(null);
    const paged = useRef(false);

    const counts = filterCounts(rows);
    // A filter whose rows have all gone (it cannot happen today, but a count of
    // zero is never offered) falls back to All rather than an empty list.
    const active: ReviewFilter = counts[filter] > 0 ? filter : "all";
    const entries: Entry[] =
        active === "all"
            ? [...rows.map((q) => ({ q, asked: true })), ...notAsked.map((q) => ({ q, asked: false }))].sort((a, b) => a.q.number - b.q.number)
            : rows.filter((q) => matchesFilter(q, active)).map((q) => ({ q, asked: true }));
    const pages = Math.max(1, Math.ceil(entries.length / REVIEW_PAGE_SIZE));
    const current = Math.min(page, pages);
    const shown = entries.slice((current - 1) * REVIEW_PAGE_SIZE, current * REVIEW_PAGE_SIZE);
    const removed = removedNotice(rows.filter((q) => !q.available).length);

    // Under All, a sectional test's rows come in groups, each under its section's name.
    const grouped = active === "all" && sections.length > 1;
    const groups: { section: number; items: Entry[] }[] = [];
    for (const entry of shown) {
        const section = grouped ? entry.q.section_index : -1;
        const last = groups[groups.length - 1];
        if (last && last.section === section) last.items.push(entry);
        else groups.push({ section, items: [entry] });
    }

    useEffect(() => {
        if (!paged.current) return;
        paged.current = false;
        const list = listRef.current;
        list?.scrollIntoView({ block: "start", behavior: "auto" });
        list?.querySelector<HTMLElement>("[data-review-row]")?.focus({ preventScroll: true });
    }, [current]);

    const choose = (next: ReviewFilter) => {
        setFilter(next);
        setPage(1);
    };

    const toggle = (id: string, next: boolean) =>
        setOpen((prev) => {
            const out = new Set(prev);
            if (next) out.add(id);
            else out.delete(id);
            return out;
        });

    const label = `${REVIEW_FILTERS.find((f) => f.key === active)?.label ?? "All"} questions`;
    const filters = REVIEW_FILTERS.filter((f) => f.key === "all" || counts[f.key] > 0);

    return (
        <section aria-labelledby={headingId} className={cn("space-y-3", className)}>
            <div className="space-y-0.5">
                <h2 id={headingId} className="font-display text-lg font-bold text-foreground">
                    Every question
                </h2>
                {/* The rows open on a tap; a chevron alone did not say what is inside (UX 12 rules 4, 8). */}
                {rows.some((q) => q.available) && <p className="text-sm text-muted-foreground">{TAP_LINE}</p>}
            </div>
            <div role="group" aria-label="Show" className="flex gap-1 rounded-xl bg-muted p-1 sm:w-fit">
                {filters.map((f) => {
                    const on = active === f.key;
                    return (
                        <button
                            key={f.key}
                            type="button"
                            aria-pressed={on}
                            onClick={() => choose(f.key)}
                            className={cn(
                                "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-lg px-1.5 py-1 text-[13px] font-semibold leading-tight transition-colors duration-150 motion-reduce:transition-none sm:flex-none sm:flex-row sm:gap-1.5 sm:px-4 sm:text-sm",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                on ? "bg-card text-[#5B2FE3] shadow-sm" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {f.label}{" "}
                            <span className={cn("tabular-nums", on ? "text-[#5B2FE3]" : "text-foreground")}>{fmtInt(counts[f.key])}</span>
                        </button>
                    );
                })}
            </div>
            {removed && <Notice tone="info" text={removed} />}
            <div ref={listRef} className="scroll-mt-24 space-y-4">
                {groups.map((group, gi) => {
                    const section = group.section >= 0 ? sections[group.section] : null;
                    const list = (
                        <ol
                            aria-label={section ? `${label}: ${section.name}` : label}
                            className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-card"
                        >
                            {group.items.map(({ q, asked }) =>
                                asked ? (
                                    <ReviewRow key={q.id} q={q} open={open.has(q.id)} onOpenChange={(next) => toggle(q.id, next)} />
                                ) : (
                                    <li key={q.id} className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm text-muted-foreground">
                                        <span className="w-12 shrink-0 whitespace-nowrap font-semibold tabular-nums">Q {q.number}</span>
                                        <span className="min-w-0 flex-1 leading-snug">{NOT_ASKED_SHORT}</span>
                                    </li>
                                ),
                            )}
                        </ol>
                    );
                    if (!section) return <Fragment key={`g-${gi}`}>{list}</Fragment>;
                    return (
                        <div key={`g-${gi}`} className="space-y-2">
                            <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground [text-wrap:balance]">
                                {keepUnits(sectionHeading(section.name, section.total))}
                            </h3>
                            {list}
                        </div>
                    );
                })}
            </div>
            <Pager
                page={current}
                pages={pages}
                label="Review pages"
                onPage={(next) => {
                    paged.current = true;
                    setPage(next);
                }}
            />
        </section>
    );
};

export default ReviewList;
