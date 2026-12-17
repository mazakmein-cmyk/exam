/**
 * ContinueCard — the open sitting, above everything else on the hub (UX 3.2).
 *
 *   CONTINUE
 *   SSC MTS · Reasoning · 25 Q
 *   14:02 left                               the card's strongest line
 *   12 of 25 answered
 *                               [ Resume → ]
 *
 * A student coming back mid-test needs one fact first: how much time is left.
 * So the countdown is the boldest line on the card, in Inter's tabular digits
 * (they never jitter as they tick), amber in the last five minutes as the
 * runner's clock is; how far they got sits under it, quieter.
 *
 * The time left is the sitting's own deadline minus the server's now (the
 * phone's clock corrected by the list's server_now), so a phone whose clock
 * is minutes out still shows the time the runner will show. The tick
 * re-renders this card only. A test with no timer says how far it got and
 * nothing about time.
 *
 * Resume is the hub's one filled purple button whenever this card is there.
 * `wide`: the card has the row to itself (no Your mistakes beside it), so from
 * 768 px the button sits at the right of the text instead of under it.
 */
import { useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ctServerNow } from "@/lib/customTests/api";
import { fmtClock, fmtInt } from "@/lib/customTests/format";
import { displayName } from "@/lib/customTests/names";
import type { CtTestSummary } from "@/lib/customTests/types";
import { continueDeadline } from "./hubModel";
import { openTry } from "../kit/helpers";

export type ContinueCardProps = {
    test: CtTestSummary;
    onResume: () => void;
    busy: boolean;
    /** Alone on its row: text and button side by side from 768 px. */
    wide?: boolean;
    className?: string;
};

/** The runner's own threshold: the last five minutes turn the clock amber. */
const LOW_SECONDS = 5 * 60;

const secondsLeft = (deadline: string | null) => {
    if (!deadline) return null;
    const at = Date.parse(deadline);
    return Number.isFinite(at) ? Math.max(0, Math.floor((at - ctServerNow()) / 1000)) : null;
};

const ContinueCard = ({ test, onResume, busy, wide = false, className }: ContinueCardProps) => {
    const deadline = continueDeadline(test);
    const [left, setLeft] = useState(() => secondsLeft(deadline));

    useEffect(() => {
        setLeft(secondsLeft(deadline));
        if (!deadline) return;
        const timer = window.setInterval(() => setLeft(secondsLeft(deadline)), 1000);
        return () => window.clearInterval(timer);
    }, [deadline]);

    const active = openTry(test);
    if (!active) return null;
    const progress = `${fmtInt(active.answered)} of ${fmtInt(active.total)} answered`;
    const low = left !== null && left < LOW_SECONDS;

    return (
        <section
            aria-labelledby={`ct-continue-${test.id}`}
            className={cn(
                "flex min-w-0 flex-col gap-3 rounded-xl border border-[#6C3EF4]/30 bg-card p-4 shadow-sm shadow-[#6C3EF4]/10",
                wide && "md:flex-row md:items-end md:justify-between md:gap-6",
                className,
            )}
        >
            <div className="min-w-0 space-y-1.5">
                <p className="text-[11px] font-semibold tracking-wider text-[#5B2FE3]">CONTINUE</p>
                <h2 id={`ct-continue-${test.id}`} className="text-base font-bold leading-snug text-foreground break-words [text-wrap:balance]">
                    {displayName(test.name, test.categories)}
                </h2>
                {left !== null && (
                    <p className={cn("pt-1 text-[22px] font-bold leading-7 tracking-tight tabular-nums", low ? "text-[hsl(38_92%_30%)]" : "text-foreground")}>
                        {fmtClock(left)} <span className="text-[15px] font-semibold tracking-normal">left</span>
                    </p>
                )}
                <p className="text-[13px] tabular-nums text-muted-foreground">{progress}</p>
            </div>
            <div className="mt-auto flex shrink-0 justify-end">
                <Button
                    type="button"
                    onClick={onResume}
                    disabled={busy}
                    aria-busy={busy || undefined}
                    className="h-auto min-h-11 max-w-full flex-wrap gap-[min(0.5rem,8px)] rounded-xl bg-[#6C3EF4] px-[min(1.25rem,20px)] py-2 font-semibold text-white shadow-md shadow-[#6C3EF4]/20 hover:bg-[#5B2FE3]"
                >
                    {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
                    Resume
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Button>
            </div>
        </section>
    );
};

export default ContinueCard;
