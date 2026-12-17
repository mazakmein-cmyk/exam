/**
 * HubStartBlock — the hub's starting points (UX 3.1), the same on every
 * visit: one heading, one line, the button, and the ready-made tests.
 *
 *   Start a new test
 *   Pick the topics, how many questions and how long.
 *   630 questions from 7 SSC MTS papers
 *   [ Build a test → ]
 *   [ Create custom test with AI ]   (only when the page passes `ask`)
 *   Type what you want. The AI finds questions from papers already on MockSetu.
 *   READY-MADE TESTS …           (StartFast)
 *   No ranks, no marks — just right and wrong.
 *
 * One block answers "how do I start?": build one, or take one that is ready.
 * No badge, no boxed fact, no numbered steps to read first — the builder is
 * two screens and explains itself.
 *
 * It only draws: the page decides the links, the role and the daily limit.
 * From 1024 px the block splits 5/12 (heading to button) and 7/12 (ready-made tests).
 *
 * One filled purple button per screen: Build a test is it, unless the hub has
 * a sitting to resume, whose Resume is then the one thing the student most
 * likely came for — Build a test steps down to an outline (`emphasis`).
 * At the daily limit the button is drawn off (grey, not a half-faded purple
 * that reads as "loading") under the same amber notice Set up shows.
 *
 * "Create custom test with AI" (docs/custom-tests-ask.md 9.1) is one more slot,
 * directly under Build a test and above the ready-made tests: the page decides
 * whether it is there (ask/settings.ts askButton) and whether it is drawn off;
 * the block draws it (AskButton), never in the filled purple style. With no
 * `ask` the block is exactly what it was before the slot existed.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
// By file, not the kit's index (which drags in the maths renderer): see CustomTests.tsx.
import Notice from "@/components/customTests/kit/Notice";
import AskButton from "@/components/ctAsk/AskButton";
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
    /** The ready-made tests (StartFast). */
    startFast: ReactNode;
    /**
     * "Create custom test with AI", under Build a test; null or absent draws
     * nothing. `off` draws it off under the daily-limit line, as Build a test is.
     */
    ask?: { off: boolean; onOpen: () => void } | null;
    className?: string;
};

// 48 px on one line; with larger system text the label wraps (the Button base is whitespace-nowrap) instead of
// pushing the hub wider than the screen ("Log in to build a test" did at 320 px with 150 % text).
const BUTTON =
    "h-auto min-h-12 w-full whitespace-normal rounded-xl text-center text-base font-semibold [text-wrap:balance] transition-all duration-200 motion-reduce:transition-none";
const FILLED = cn(BUTTON, "bg-[#6C3EF4] text-white shadow-lg shadow-[#6C3EF4]/25 hover:bg-[#5B2FE3] hover:shadow-[#6C3EF4]/35");
const OUTLINE = cn(BUTTON, "border-2 border-[#6C3EF4] bg-card text-[#5B2FE3] hover:bg-[#6C3EF4]/[0.06]");
/** Off, and looking off: no purple at half strength. */
const OFF = cn(BUTTON, "border border-border bg-muted text-muted-foreground shadow-none disabled:opacity-100");

const HubStartBlock = ({ fact, primary, emphasis = "filled", blockedLine, onBlockedAction, startFast, ask, className }: HubStartBlockProps) => {
    const blockedId = "ct-hub-blocked";
    return (
        <section aria-labelledby="ct-hub-heading" className={cn("grid gap-6 lg:grid-cols-12 lg:gap-10", className)}>
            <div className="space-y-4 lg:col-span-5">
                <div className="space-y-1.5">
                    <h2 id="ct-hub-heading" className="font-display text-[22px] font-bold leading-7 tracking-tight text-foreground [text-wrap:balance]">
                        Start a new test
                    </h2>
                    <p className="text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
                        Pick the topics, how many questions and how long.
                    </p>
                    {/* What the bank holds, as one quiet line: a fact to read, not a box to look at. */}
                    {fact && (
                        <p data-hub-fact="" className="text-sm font-medium leading-relaxed text-foreground tabular-nums [text-wrap:pretty]">
                            {fact}
                        </p>
                    )}
                </div>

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

                {ask && <AskButton onOpen={ask.onOpen} off={ask.off} offReasonId={ask.off && blockedLine ? blockedId : undefined} />}
            </div>

            <div className="space-y-4 lg:col-span-7">
                {startFast}
                <p className="text-sm text-muted-foreground [text-wrap:pretty]">No ranks, no marks — just right and wrong.</p>
            </div>
        </section>
    );
};

export default HubStartBlock;
