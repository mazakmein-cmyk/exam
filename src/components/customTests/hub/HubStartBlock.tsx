/**
 * HubStartBlock — the hub's starting points (UX 3.1), the same on every
 * visit: what this is, what the bank holds, Build a test, and Start fast.
 *
 *   BUILD YOUR OWN
 *   Practise exactly what you need
 *   Pick topics from real exam papers, choose how many and how long.
 *   ┌ 630 questions from 7 SSC MTS papers ┐
 *   [ Build a test → ]
 *   ① ② ③                       (first visit only)
 *   START FAST …                 (StartFast)
 *   No ranks, no marks — just right and wrong.
 *
 * It only draws: the page decides the links, the role and the daily limit.
 * From 1024 px the block splits 5/12 (pill to steps) and 7/12 (Start fast).
 *
 * One filled purple button per screen: Build a test is it, unless the hub has
 * a sitting to resume, whose Resume is then the one thing the student most
 * likely came for — Build a test steps down to an outline (`emphasis`).
 * At the daily limit the button is drawn off (grey, not a half-faded purple
 * that reads as "loading") under the same amber notice Set up shows.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
// By file, not the kit's index (which drags in the maths renderer): see CustomTests.tsx.
import Notice from "@/components/customTests/kit/Notice";
import { cn } from "@/lib/utils";

export type HubStartBlockProps = {
    /** "630 questions from 7 SSC MTS papers"; null hides the card (an empty bank). */
    fact: string | null;
    /** The primary: Build a test for a student, Log in to build a test for a guest. */
    primary: { label: string; href: string };
    /** "filled" when Build a test is the screen's one purple button, "outline" when Resume is. */
    emphasis?: "filled" | "outline";
    /** The daily limit line; when set the primary is off under it. */
    blockedLine: string | null;
    /** The notice's way on ("Go to my tests"), when there are tests to go to. */
    onBlockedAction?: (() => void) | null;
    /** ①②③ — a first visit only. */
    firstVisit: boolean;
    /** The Start fast section. */
    startFast: ReactNode;
    className?: string;
};

const BUTTON = "h-12 w-full rounded-xl text-base font-semibold transition-all duration-200 motion-reduce:transition-none";
const FILLED = cn(BUTTON, "bg-[#6C3EF4] text-white shadow-lg shadow-[#6C3EF4]/25 hover:bg-[#5B2FE3] hover:shadow-[#6C3EF4]/35");
const OUTLINE = cn(BUTTON, "border-2 border-[#6C3EF4] bg-card text-[#5B2FE3] hover:bg-[#6C3EF4]/[0.06]");
/** Off, and looking off: no purple at half strength. */
const OFF = cn(BUTTON, "border border-border bg-muted text-muted-foreground shadow-none disabled:opacity-100");

const STEPS = ["Choose what to practise", "See the questions", "Set it up and start"];

const HubStartBlock = ({ fact, primary, emphasis = "filled", blockedLine, onBlockedAction, firstVisit, startFast, className }: HubStartBlockProps) => {
    const blockedId = "ct-hub-blocked";
    return (
        <section aria-labelledby="ct-hub-heading" className={cn("grid gap-8 lg:grid-cols-12 lg:gap-10", className)}>
            <div className="space-y-4 lg:col-span-5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6C3EF4]/20 bg-[#6C3EF4]/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-[#A855F7]">
                    BUILD YOUR OWN
                </span>
                <div className="space-y-1.5">
                    <h2 id="ct-hub-heading" className="font-display text-[22px] font-bold leading-7 tracking-tight text-foreground [text-wrap:balance]">
                        Practise exactly what you need
                    </h2>
                    <p className="text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
                        Pick topics from real exam papers, choose how many and how long.
                    </p>
                </div>

                {fact && (
                    <p className="rounded-xl border border-border/60 bg-muted/60 px-4 py-3 text-[15px] font-medium leading-snug text-foreground tabular-nums [text-wrap:balance]">
                        {fact}
                    </p>
                )}

                {blockedLine && (
                    <div id={blockedId}>
                        <Notice tone="amber" text={blockedLine} actions={onBlockedAction ? [{ label: "Go to my tests", onClick: onBlockedAction }] : []} />
                    </div>
                )}

                {blockedLine ? (
                    <Button type="button" disabled aria-describedby={blockedId} className={OFF}>
                        {primary.label}
                        <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </Button>
                ) : (
                    <Button asChild className={emphasis === "filled" ? FILLED : OUTLINE}>
                        <Link to={primary.href}>
                            {primary.label}
                            <ArrowRight aria-hidden="true" className="h-4 w-4" />
                        </Link>
                    </Button>
                )}

                {firstVisit && (
                    <ol className="grid gap-2 md:grid-cols-3 lg:grid-cols-1">
                        {STEPS.map((text, i) => (
                            <li
                                key={text}
                                className="flex items-center gap-3 text-sm text-foreground md:rounded-xl md:border md:border-border/60 md:bg-card md:px-3 md:py-3 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0"
                            >
                                <span
                                    aria-hidden="true"
                                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#6C3EF4]/30 bg-[#6C3EF4]/10 text-xs font-bold tabular-nums text-[#5B2FE3]"
                                >
                                    {i + 1}
                                </span>
                                {text}
                            </li>
                        ))}
                    </ol>
                )}
            </div>

            <div className="space-y-4 lg:col-span-7">
                {startFast}
                <p className="text-sm text-muted-foreground [text-wrap:pretty]">No ranks, no marks — just right and wrong.</p>
            </div>
        </section>
    );
};

export default HubStartBlock;
