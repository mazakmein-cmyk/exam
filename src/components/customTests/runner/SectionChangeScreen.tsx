/**
 * SectionChangeScreen — between two sections under sectional timing (UX 3.14),
 * after Finish section or when a section's clock ran out. It never moves on by
 * itself: the student reads it and goes.
 *
 *   Numerical and Mathematical Ability     or "Time's up for …"
 *   is done and locked.                    the whole name, wrapped balanced
 *   ✓ 18 answered · ⚑ 2 marked · – 2 not answered    icon + word each
 *   ┌──────────────────────────────────┐
 *   │ NEXT: SECTION 2 OF 4 · 20 QUESTIONS │
 *   │ Reasoning Ability and Problem    │
 *   │ Solving                          │
 *   │ Its timer has started: 19:51 left│   live, from the server's deadline
 *   └──────────────────────────────────┘
 *   [   Go to Reasoning  →            ]   the short name, cut at a word
 *
 * The tally says every count with its word: a bare "– 2" read as minus two
 * marks on a paper with negative marking. The next section is named in full on
 * a line of its own, under "Next: section 2 of 4" — a bare "2" before the name
 * read oddly. A count and its unit never part ("20 questions").
 *
 * The next section's clock started on the server the moment this one ended,
 * so the screen says so rather than pretending to wait. While the sitting is
 * being read again after a clock ran out, the clock shows a placeholder and
 * Go waits for it.
 *
 * Laid out as its sibling TimeUpScreen is: the same column, the same top
 * offset, the same icon tile, left-aligned.
 */
import { useEffect, useRef } from "react";
import { ArrowRight, Check, Flag, Lock, Minus, TimerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtClock, fmtInt, pluralWord } from "@/lib/customTests/format";
import { shortName } from "@/lib/customTests/names";
import { cn } from "@/lib/utils";
import { FULL_SCREEN_COLUMN, FULL_SCREEN_ICON, NBSP, sectionTallyParts } from "./runnerText";

export type SectionChangeScreenProps = {
    reason: "finished" | "clock";
    finishedName: string;
    counts: { answered: number; marked: number; notAnswered: number };
    /** The section the clock is in now; null while that is not known yet. `of` is how many sections the test has. */
    next: { number: number; of: number; name: string; count: number } | null;
    /** Seconds on the next section's clock. */
    remaining: number | null;
    syncing: boolean;
    onGo: () => void;
    /** The section the clock moved into is the last and has no questions left: submit instead. */
    onSubmitInstead: (() => void) | null;
};

const TALLY_ICON = {
    answered: { Icon: Check, look: "text-[hsl(152_69%_31%)]" },
    marked: { Icon: Flag, look: "text-[hsl(38_92%_35%)]" },
    "not-answered": { Icon: Minus, look: "text-muted-foreground" },
} as const;

const SectionChangeScreen = ({ reason, finishedName, counts, next, remaining, syncing, onGo, onSubmitInstead }: SectionChangeScreenProps) => {
    const headingRef = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        headingRef.current?.focus({ preventScroll: true });
    }, []);

    const name = finishedName.replace(/\s+/g, " ").trim();
    const Icon = reason === "clock" ? TimerOff : Lock;

    return (
        <div className="min-h-0 flex-1 overflow-y-auto">
            <div className={FULL_SCREEN_COLUMN}>
                <div className={FULL_SCREEN_ICON}>
                    <Icon aria-hidden="true" className="h-5 w-5" />
                </div>
                <div className="space-y-3">
                    <h2 ref={headingRef} tabIndex={-1} className="text-balance break-words font-display text-xl font-bold leading-snug text-foreground outline-none">
                        {reason === "clock" ? `Time's up for ${name}.` : `${name} is done and locked.`}
                    </h2>
                    {/* A list, each count with its icon and word; the icons part them for the
                        eye, so no "·" is left dangling at the end of a wrapped line. */}
                    <ul aria-label="This section" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium">
                        {sectionTallyParts(counts).map((part) => {
                            const { Icon: Mark, look } = TALLY_ICON[part.kind];
                            return (
                                <li key={part.kind} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                    <Mark aria-hidden="true" strokeWidth={2.5} className={cn("h-4 w-4 shrink-0", look)} />
                                    <span className="tabular-nums text-foreground/80">{part.text}</span>
                                </li>
                            );
                        })}
                    </ul>
                </div>

                {next && (
                    <div className="space-y-1.5 rounded-xl border border-border/60 bg-card p-4 shadow-sm">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground tabular-nums">
                            {`Next: section ${next.number} of${NBSP}${next.of} · ${fmtInt(next.count)}${NBSP}${pluralWord(next.count, "question", "questions")}`}
                        </p>
                        <p className="text-balance break-words font-display text-base font-semibold leading-snug text-foreground">{next.name}</p>
                        <p className="flex items-center gap-1.5 pt-0.5 text-sm text-muted-foreground">
                            {/* "timer", the builder's word for it (UX 12 rule 2), and "left" after the
                                number so it says what it counts (rule 5). */}
                            Its timer has started:{" "}
                            {syncing || remaining === null ? (
                                // ui/skeleton's look, as a span: this sits inside a <p>.
                                <span aria-hidden="true" className="inline-block h-4 w-12 animate-pulse rounded-md bg-muted align-middle" />
                            ) : (
                                <span className="whitespace-nowrap">
                                    <span className="font-bold tabular-nums text-foreground">{fmtClock(remaining)}</span> left
                                </span>
                            )}
                        </p>
                    </div>
                )}

                {onSubmitInstead ? (
                    <Button type="button" onClick={onSubmitInstead} className="h-12 rounded-xl bg-[#6C3EF4] font-semibold text-white shadow-lg shadow-[#6C3EF4]/30 hover:bg-[#5B2FE3]">
                        Submit test
                    </Button>
                ) : (
                    <Button
                        type="button"
                        onClick={onGo}
                        disabled={syncing || !next}
                        className="h-12 rounded-xl bg-[#6C3EF4] font-semibold text-white shadow-lg shadow-[#6C3EF4]/30 hover:bg-[#5B2FE3] disabled:opacity-100 disabled:bg-[#6C3EF4]/60"
                    >
                        {/* The house arrow (lucide ArrowRight, as the hub's Build a test and the builder's bar draw it), not a typed "→". */}
                        {next ? `Go to ${shortName(next.name)}` : "Go"}
                        {next && <ArrowRight aria-hidden="true" data-arrow="" className="h-4 w-4" />}
                    </Button>
                )}
            </div>
        </div>
    );
};

export default SectionChangeScreen;
