/**
 * TimeUpScreen — the test's clock reached zero (UX 3.14). Full screen and not
 * dismissable: there is nothing left to answer, only to hand in.
 *
 *   Time's up.
 *   Submitting your answers…   [▬▬▬     ]  a segment that travels: still going
 *
 *   offline:  Answers saved before you lost connection will count.
 *             We'll finish as soon as you're back online.  (Try again)
 *
 * Laid out as its sibling SectionChangeScreen is (one column, one top offset,
 * one icon tile, left-aligned), so the two read as one family.
 *
 * The progress bar is indeterminate: a third-width segment sliding to and fro.
 * A full bar that pulsed read as finished while the submit was still on its
 * way. Under reduced motion the segment stands still and the words carry it.
 *
 * Coming back online tries again by itself; Try again is for the student who
 * would rather not wait for the browser to notice.
 */
import { useEffect, useRef } from "react";
import { TimerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FULL_SCREEN_COLUMN, FULL_SCREEN_ICON, RUNNER_COPY } from "./runnerText";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { cn } from "@/lib/utils";

export type TimeUpScreenProps = {
    status: "sending" | "offline" | "error";
    onRetry: () => void;
};

const TimeUpScreen = ({ status, onRetry }: TimeUpScreenProps) => {
    const headingRef = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        headingRef.current?.focus({ preventScroll: true });
    }, []);

    const line = status === "sending" ? RUNNER_COPY.timeUpSending : status === "offline" ? RUNNER_COPY.timeUpOffline : RUNNER_COPY.unexpected;

    return (
        <div className="min-h-0 flex-1 overflow-y-auto">
            <div className={FULL_SCREEN_COLUMN}>
                <div className={FULL_SCREEN_ICON}>
                    <TimerOff aria-hidden="true" className="h-5 w-5" />
                </div>
                <div className="space-y-3">
                    <h2 ref={headingRef} tabIndex={-1} className="font-display text-xl font-bold leading-snug text-foreground outline-none">
                        {RUNNER_COPY.timeUp}
                    </h2>
                    <p role="status" aria-live="polite" className="text-pretty text-sm leading-relaxed text-muted-foreground">
                        {line}
                    </p>
                </div>
                {status === "sending" ? (
                    // Progress without a spinner (UX 5). The wrapper slides across the
                    // track (tailwindcss-animate's enter keyframe, from -100% to 0,
                    // there and back for ever); the segment rides at its right end.
                    <div aria-hidden="true" data-part="progress" className="h-1.5 w-full max-w-[12rem] overflow-hidden rounded-full bg-muted">
                        <div className="flex h-full w-full justify-end motion-safe:animate-in motion-safe:slide-in-from-left-full motion-safe:[animation-direction:alternate] motion-safe:[animation-duration:1100ms] motion-safe:[animation-iteration-count:infinite] motion-safe:[animation-timing-function:cubic-bezier(0.45,0,0.55,1)]">
                            <div className="h-full w-1/3 rounded-full bg-[#6C3EF4]" />
                        </div>
                    </div>
                ) : (
                    <Button type="button" variant="outline" onClick={onRetry} className={cn("h-11 self-start rounded-xl px-6", OUTLINE_HOVER)}>
                        Try again
                    </Button>
                )}
            </div>
        </div>
    );
};

export default TimeUpScreen;
