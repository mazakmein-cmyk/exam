/**
 * RunnerHeader — the top of the exam frame (UX 3.12): the test's name, the
 * clock, and the connection chip.
 *
 *   SSC MTS · Reasoning · 25 Q         ⏱ 24:13 left
 *                                      in this section     only with a timer per section
 *   ⚠ Offline · answers kept on this phone             < 640 px: a row of its own
 *
 *   SSC MTS · Reasoning · 25 Q   (⚠ Offline · answers kept on this phone) ⏱ 24:13   ≥ 640 px
 *
 * The name always shows. Below 640 px it is cut at a word (never mid-word)
 * and wraps over at most two balanced lines; from 640 px the whole name shows.
 * Screen readers always get the whole name.
 *
 * The chip is for being offline (the browser says so, or saves are failing
 * for want of a line), not for one check that got no reply. Below 640 px it is
 * a one-line strip under the name and clock, as the spec draws it: the
 * question moves down 32 px once when the line drops, and the thumb bar and
 * its targets never move. "Saved ✓" takes the same place for 2 s after.
 *
 * The clock is the simulator's, in the app's own face: Inter with tabular
 * digits, bold, minutes running past 60. The group keeps a fixed minimum width
 * with the icon beside the digits, so "4:59" sits next to its icon and the
 * name does not jiggle as the digits change. Amber under 5:00, red under 1:00;
 * not a live region — the screen announces 5 minutes and 1 minute once each (UX 8).
 */
import { Check, Clock, CloudOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtClock } from "@/lib/customTests/format";
import { RUNNER_COPY, cutAtWord, timerTone } from "./runnerText";

export type RunnerHeaderProps = {
    title: string;
    /** Seconds on the clock; null hides it (no timer). */
    remaining: number | null;
    /** Under sectional timing the clock is this section's. */
    clockFor?: string | null;
    status: "offline" | "saved" | null;
};

const TONE = {
    calm: "text-foreground",
    amber: "text-[hsl(38_92%_30%)]",
    red: "text-[hsl(0_72%_42%)]",
} as const;

/** Below 640 px the name is cut at a word near this many characters (two lines at 320 px beside the clock). */
export const HEADER_NAME_MAX = 40;

const LOOK = {
    offline: "border-[hsl(38_92%_80%)] bg-[hsl(38_92%_95%)] text-[hsl(38_92%_30%)]",
    saved: "border-[hsl(152_69%_31%/0.3)] bg-[hsl(152_69%_96%)] text-[hsl(152_69%_26%)]",
} as const;

const ChipWords = ({ status }: { status: "offline" | "saved" }) =>
    status === "offline" ? (
        <>
            <CloudOff aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>{RUNNER_COPY.offline}</span>
        </>
    ) : (
        <>
            <span>{RUNNER_COPY.saved}</span>
            <Check aria-hidden="true" strokeWidth={3} className="h-3.5 w-3.5 shrink-0" />
        </>
    );

const RunnerHeader = ({ title, remaining, clockFor, status }: RunnerHeaderProps) => {
    const tone = timerTone(remaining);
    const short = cutAtWord(title, HEADER_NAME_MAX);
    return (
        <div className="mx-auto w-full max-w-7xl">
            <div className="flex min-h-14 items-center gap-3 px-4 py-2">
                <h1 className="min-w-0 flex-1 text-balance break-words font-display text-[15px] font-semibold leading-snug text-foreground sm:text-base">
                    <span className="sr-only">{title}</span>
                    <span aria-hidden="true" className="sm:hidden">
                        {short}
                    </span>
                    <span aria-hidden="true" className="hidden sm:inline">
                        {title}
                    </span>
                </h1>
                {/* ≥ 640 px: the chip beside the clock. Always mounted, so its words are announced when they change. */}
                <div role="status" aria-live="polite" className="hidden shrink-0 items-center sm:flex">
                    {status && (
                        <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold", LOOK[status])}>
                            <ChipWords status={status} />
                        </span>
                    )}
                </div>
                {remaining !== null && (
                    // "24:13 left", never a bare 24:13 (UX 12 rule 5); under a timer per
                    // section, "in this section" under it says whose time it is.
                    <div role="timer" className={cn("flex shrink-0 flex-col items-end", TONE[tone])}>
                        <span className="flex min-w-[5.75rem] items-center justify-end gap-1.5">
                            <Clock aria-hidden="true" className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                            <span className="sr-only">{clockFor ? `Time left for ${clockFor}: ` : "Time left: "}</span>
                            <span className="flex items-baseline gap-1">
                                <span className="text-lg font-bold tabular-nums tracking-tight">{fmtClock(remaining)}</span>
                                <span aria-hidden="true" className="text-[13px] font-semibold">
                                    left
                                </span>
                            </span>
                        </span>
                        {clockFor && (
                            <span aria-hidden="true" className="whitespace-nowrap text-[11px] font-medium leading-none text-muted-foreground">
                                in this section
                            </span>
                        )}
                    </div>
                )}
            </div>
            {/* < 640 px: the chip as a strip of its own under the name and the clock. */}
            <div role="status" aria-live="polite" className="sm:hidden">
                {status && (
                    <p className={cn("flex h-8 items-center justify-center gap-1.5 whitespace-nowrap border-t px-4 text-xs font-semibold", LOOK[status])}>
                        <ChipWords status={status} />
                    </p>
                )}
            </div>
        </div>
    );
};

export default RunnerHeader;
