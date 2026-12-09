/**
 * TopicBars — right, wrong and skipped per topic or per section (UX 3.15):
 *
 *   Coding-Decoding                 ✓ 3   ✗ 3   – 0   ▓▓▓▓▓▓░░░░░░
 *   Paper Folding, Cutting and      ✓ 1   ✗ 2   – 1   ▓▓▓░░░░░░░░░
 *   Punched-Hole Patterns
 *
 * A grid, so the columns line up from row to row: the name takes the free
 * width (and wraps, whole words, as long as it needs), the three counts have
 * fixed cells that are always drawn — a 0 too, quieter — and the bar comes
 * last. Below 640 px a row is two lines: the name on its own, then the counts
 * and a bar as wide as the rest; a long name is never squeezed to a word a line.
 *
 * Each bar is split green / red / grey in proportion, and the counts sit beside
 * it with an icon each, so colour is never the only thing that says it (UX 8);
 * a screen reader hears the row as one sentence instead.
 *
 * `limit` shows the first few and a "Show all 7 topics" button under them.
 * The caller decides the order (topics most wrong first, sections as taken).
 */
import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronRight, Minus, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { fmtInt } from "@/lib/customTests/format";
import { cn } from "@/lib/utils";
import type { CtBarRow } from "./resultModel";
import { showAllLabel } from "./resultModel";

export type TopicBarsProps = {
    title: string;
    /** One short line under the title: what the list is (UX 12 rule 8). */
    line?: string | null;
    rows: CtBarRow[];
    /** How many to show before "Show all"; all of them when absent. */
    limit?: number;
    className?: string;
};

export const GREEN_TEXT = "text-[hsl(152_69%_28%)]";
export const RED_TEXT = "text-[hsl(0_72%_42%)]";

/** The row's columns: name | ✓ | ✗ | – | bar, and on a phone counts + bar under the name. */
const ROW_GRID =
    "grid grid-cols-[2.75rem_2.75rem_2.75rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_2.75rem_2.75rem_2.75rem_7rem] xl:grid-cols-[minmax(0,1fr)_2.75rem_2.75rem_2.75rem_6rem]";

const Count = ({ n, icon: Icon, tone }: { n: number; icon: LucideIcon; tone: string }) => (
    <span aria-hidden="true" className={cn("inline-flex items-center gap-1 text-[13px] font-semibold tabular-nums", n > 0 ? tone : "text-muted-foreground/70")}>
        <Icon strokeWidth={3} className="h-3.5 w-3.5 shrink-0" />
        {fmtInt(n)}
    </span>
);

const Bar = ({ row }: { row: CtBarRow }) => {
    const total = Math.max(row.total, row.correct + row.wrong + row.skipped, 1);
    const part = (n: number) => `${(n / total) * 100}%`;
    return (
        <span aria-hidden="true" className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <span className="h-full bg-[hsl(152_69%_31%)]" style={{ width: part(row.correct) }} />
            <span className="h-full bg-[hsl(0_84%_60%)]" style={{ width: part(row.wrong) }} />
            <span className="h-full bg-[hsl(230_15%_78%)]" style={{ width: part(row.skipped) }} />
        </span>
    );
};

const TopicBars = ({ title, line, rows, limit, className }: TopicBarsProps) => {
    const [all, setAll] = useState(false);
    const headingId = useId();
    const listId = useId();
    const firstMore = useRef<HTMLLIElement>(null);
    // "Show all" goes away once pressed: focus moves to the first row it
    // showed, rather than falling to the page's top.
    const opened = useRef(false);
    useEffect(() => {
        if (!all || !opened.current) return;
        opened.current = false;
        firstMore.current?.focus();
    }, [all]);
    if (rows.length === 0) return null;

    const capped = limit !== undefined && !all && rows.length > limit;
    const shown = capped ? rows.slice(0, limit) : rows;

    return (
        <section aria-labelledby={headingId} className={cn("space-y-3", className)}>
            <div className="space-y-0.5">
                <h2 id={headingId} className="font-display text-lg font-bold text-foreground">
                    {title}
                </h2>
                {line && <p className="text-sm text-muted-foreground">{line}</p>}
            </div>
            <ul id={listId} className="divide-y divide-border/60 rounded-xl border border-border/60 bg-card">
                {shown.map((row, i) => (
                    <li
                        key={row.key}
                        ref={limit !== undefined && i === limit ? firstMore : undefined}
                        tabIndex={limit !== undefined && i === limit ? -1 : undefined}
                        className={cn(
                            ROW_GRID,
                            "min-h-12 px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        )}
                    >
                        <span className="sr-only">
                            {row.name}: {fmtInt(row.correct)} correct, {fmtInt(row.wrong)} wrong, {fmtInt(row.skipped)} skipped
                        </span>
                        <span
                            aria-hidden="true"
                            className="col-span-4 min-w-0 break-words text-sm font-medium leading-snug text-foreground [text-wrap:pretty] sm:col-span-1"
                        >
                            {row.name}
                        </span>
                        <Count n={row.correct} icon={Check} tone={GREEN_TEXT} />
                        <Count n={row.wrong} icon={X} tone={RED_TEXT} />
                        <Count n={row.skipped} icon={Minus} tone="text-muted-foreground" />
                        <Bar row={row} />
                    </li>
                ))}
            </ul>
            {capped && (
                <button
                    type="button"
                    aria-controls={listId}
                    aria-expanded={false}
                    onClick={() => {
                        opened.current = true;
                        setAll(true);
                    }}
                    className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[#5B2FE3] transition-colors hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {showAllLabel(rows.length)}
                    <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </button>
            )}
        </section>
    );
};

export default TopicBars;
