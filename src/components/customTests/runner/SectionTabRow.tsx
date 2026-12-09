/**
 * SectionTabRow — the runner's sections, in the mock simulator's tab strip
 * (src/components/exam/SectionTabs.tsx): a numbered badge, the name, and
 * "answered/total" on each tab, a purple rail under the active one, a row
 * that scrolls sideways rather than wrapping, with the overflowing side faded.
 *
 *   (1 Maths 12/20) (2 Reasoning 🔒) (3 GA 0/20) →
 *
 * Timing per section: a finished tab carries a lock and is disabled, a later
 * one is dimmed and disabled — the student sees the whole paper and where they
 * are in it, and can only be in the one section the clock is running for.
 * The active tab is pulled into view whenever it changes.
 *
 * For a screen reader it is what it does: a "Sections" navigation of plain
 * buttons in tab order, the current one marked aria-current. Not a tabs
 * pattern: there is no tab panel to name and no arrow-key roving, and a
 * half-built one is announced as more than it is.
 */
import { useEffect, useRef, useState } from "react";
import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { shortName } from "@/lib/customTests/names";

export type SectionTab = {
    /** The section's index in the sitting. */
    index: number;
    name: string;
    answered: number;
    total: number;
    access: "open" | "done" | "later";
};

export type SectionTabRowProps = {
    tabs: SectionTab[];
    active: number;
    onSelect: (index: number) => void;
};

const SectionTabRow = ({ tabs, active, onSelect }: SectionTabRowProps) => {
    const scrollerRef = useRef<HTMLElement | null>(null);
    const activeRef = useRef<HTMLButtonElement | null>(null);
    const [overflow, setOverflow] = useState({ left: false, right: false });

    useEffect(() => {
        const el = scrollerRef.current;
        if (!el) return;
        const sync = () => {
            const slack = el.scrollWidth - el.clientWidth;
            setOverflow({ left: el.scrollLeft > 4, right: el.scrollLeft < slack - 4 });
        };
        sync();
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : null;
        observer?.observe(el);
        el.addEventListener("scroll", sync, { passive: true });
        return () => {
            observer?.disconnect();
            el.removeEventListener("scroll", sync);
        };
    }, [tabs.length]);

    useEffect(() => {
        const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        activeRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest", inline: "center" });
    }, [active]);

    if (tabs.length < 2) return null;

    return (
        <div className="relative border-t border-border/60 bg-card">
            <nav ref={scrollerRef} aria-label="Sections" className="no-scrollbar mx-auto flex max-w-7xl items-stretch gap-0.5 overflow-x-auto px-2">
                {tabs.map((tab) => {
                    const isActive = tab.index === active;
                    const done = tab.access === "done";
                    const later = tab.access === "later";
                    const complete = tab.total > 0 && tab.answered === tab.total;
                    const state = done ? ", finished and locked" : later ? ", not open yet" : "";
                    return (
                        <button
                            key={tab.index}
                            ref={isActive ? activeRef : undefined}
                            type="button"
                            aria-current={isActive ? "true" : undefined}
                            aria-label={`${tab.name}, ${tab.answered} of ${tab.total} answered${state}`}
                            disabled={done || later}
                            onClick={() => onSelect(tab.index)}
                            className={cn(
                                "group relative flex h-11 shrink-0 items-center gap-2 rounded-t-lg px-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none",
                                isActive ? "bg-primary/[0.06]" : "hover:bg-muted/60",
                                later && "opacity-50",
                                (done || later) && "cursor-not-allowed hover:bg-transparent",
                            )}
                        >
                            <span
                                className={cn(
                                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold tabular-nums",
                                    isActive
                                        ? "bg-primary text-primary-foreground shadow-sm shadow-primary/30"
                                        : complete
                                          ? "bg-emerald-500/15 text-emerald-600"
                                          : "bg-muted text-muted-foreground",
                                )}
                            >
                                {complete && !isActive ? <Check className="h-3 w-3" /> : tab.index + 1}
                            </span>
                            {/* shortName cuts at a word with "…"; no CSS truncate, which would cut mid-word. */}
                            <span className={cn("whitespace-nowrap text-[13px]", isActive ? "font-semibold text-foreground" : "font-medium text-muted-foreground")}>
                                {shortName(tab.name)}
                            </span>
                            {done ? (
                                <Lock aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                                <span
                                    className={cn(
                                        "shrink-0 rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums",
                                        complete ? "bg-emerald-500/15 text-emerald-600" : isActive ? "bg-primary/10 text-primary" : "bg-foreground/[0.06] text-muted-foreground",
                                    )}
                                >
                                    {tab.answered}/{tab.total}
                                </span>
                            )}
                            <span
                                aria-hidden="true"
                                className={cn("absolute inset-x-1.5 bottom-0 h-[2px] rounded-full", isActive ? "bg-primary" : "bg-transparent")}
                            />
                        </button>
                    );
                })}
            </nav>
            <div
                aria-hidden="true"
                className={cn(
                    "pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-card to-transparent transition-opacity motion-reduce:transition-none",
                    overflow.left ? "opacity-100" : "opacity-0",
                )}
            />
            <div
                aria-hidden="true"
                className={cn(
                    "pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-card to-transparent transition-opacity motion-reduce:transition-none",
                    overflow.right ? "opacity-100" : "opacity-0",
                )}
            />
        </div>
    );
};

export default SectionTabRow;
