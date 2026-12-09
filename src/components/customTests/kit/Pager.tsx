/**
 * Pager — Prev / "Page x of y" / Next for the question list and the review
 * (UX 3.7, 3.16). The middle label is a button: it opens a small "Go to page"
 * box, because seven taps on Next to reach page 8 is not paging.
 *
 * `max` caps the last page: the list stops at row 2,000 (page 100 at 20 a
 * page) even when the bank has more, and the label then counts to the cap,
 * never to a page that cannot be opened.
 *
 * A `nav` with its own label, labelled Prev / Next, and the current page
 * spoken on the middle button (UX 8).
 */
import { useId, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { GHOST_HOVER, OUTLINE_HOVER } from "./targets";

export type PagerProps = {
    /** 1-based. */
    page: number;
    pages: number;
    /** The last page that can be opened. */
    max?: number;
    onPage: (page: number) => void;
    /** The nav's name: "Question pages", "Review pages". */
    label?: string;
    disabled?: boolean;
    className?: string;
};

const Pager = ({ page, pages, max = 100, onPage, label = "Pages", disabled = false, className }: PagerProps) => {
    const last = Math.max(1, Math.min(pages, max));
    const current = Math.min(Math.max(1, page), last);
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState("");
    const inputId = useId();

    if (pages <= 1) return null;

    const go = (target: number) => {
        const next = Math.min(Math.max(1, target), last);
        if (next !== current) onPage(next);
    };

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const n = parseInt(draft, 10);
        if (Number.isNaN(n)) return;
        setOpen(false);
        go(n);
    };

    return (
        <nav aria-label={label} className={cn("flex items-center justify-between gap-2", className)}>
            <Button
                type="button"
                variant="outline"
                className={cn("h-11 gap-1 rounded-xl px-2.5", OUTLINE_HOVER)}
                onClick={() => go(current - 1)}
                disabled={disabled || current <= 1}
                aria-label="Previous page"
            >
                <ChevronLeft aria-hidden="true" />
                Prev
            </Button>

            <Popover
                open={open}
                onOpenChange={(next) => {
                    setOpen(next);
                    if (next) setDraft(String(current));
                }}
            >
                <PopoverTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        className={cn("h-11 min-w-0 rounded-xl px-2 font-medium tabular-nums", GHOST_HOVER)}
                        disabled={disabled}
                        aria-label={`Page ${current} of ${last}. Go to page`}
                    >
                        Page {current} of {last}
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto rounded-xl p-3" align="center">
                    <form onSubmit={submit} className="flex items-end gap-2">
                        <div className="flex flex-col gap-1">
                            <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground">
                                Go to page
                            </label>
                            <input
                                id={inputId}
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                autoComplete="off"
                                value={draft}
                                onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                                onFocus={(e) => e.currentTarget.select()}
                                aria-describedby={`${inputId}-of`}
                                className="h-11 w-20 rounded-xl border border-input bg-background px-3 text-center text-base tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                            />
                            <span id={`${inputId}-of`} className="sr-only">
                                of {last}
                            </span>
                        </div>
                        <Button type="submit" className="h-11 rounded-xl bg-[#6C3EF4] px-4 font-semibold text-white hover:bg-[#5B2FE3]">
                            Go
                        </Button>
                    </form>
                </PopoverContent>
            </Popover>

            <Button
                type="button"
                variant="outline"
                className={cn("h-11 gap-1 rounded-xl px-2.5", OUTLINE_HOVER)}
                onClick={() => go(current + 1)}
                disabled={disabled || current >= last}
                aria-label="Next page"
            >
                Next
                <ChevronRight aria-hidden="true" />
            </Button>
        </nav>
    );
};

export default Pager;
