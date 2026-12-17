/**
 * MistakesCard — "Your mistakes" (UX 3.2, 4.11): the latest result of the
 * week with something wrong in it, read from the list the hub already has.
 * The button opens the result page's own "Practise your mistakes" drawer, so
 * the two entry points build the same test the same way.
 *
 *   YOUR MISTAKES
 *   5 wrong in SSC MTS · Reasoning · 25 Q (3 Dec)
 *                         ( Practise my 5 wrong )
 *
 * The date and the test's "25 Q" never break across a line ("(5 / Dec)"):
 * their spaces are no-break spaces.
 *
 * The drawer is loaded on the first tap, not with the hub: it is assembled
 * from the kit's index, which carries the maths renderer, and the hub never
 * shows a question.
 */
import { Suspense, lazy, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fmtInt } from "@/lib/customTests/format";
import type { CtMistakesCard } from "@/lib/customTests/quick";

const MistakesDrawer = lazy(() => import("@/components/customTests/result/MistakesDrawer").then((m) => ({ default: m.MistakesDrawer })));

export type MistakesCardProps = {
    card: CtMistakesCard;
    /** Alone on its row: text and button side by side from 768 px. */
    wide?: boolean;
    className?: string;
};

const NBSP = "\u00a0";

/** "… · 25 Q (3 Dec)" → the count with its unit, and the date, each held together. */
function holdTogether(line: string): string {
    return line
        .replace(/(\d) Q\b/g, `$1${NBSP}Q`)
        .replace(/ \((\d{1,2}) ([A-Za-z]{3})\)$/, `${NBSP}($1${NBSP}$2)`);
}

const MistakesCard = ({ card, wide = false, className }: MistakesCardProps) => {
    const [open, setOpen] = useState(false);
    // Once opened it stays mounted, so closing can play its exit like any drawer.
    const [wanted, setWanted] = useState(false);
    const headingId = `ct-mistakes-${card.attempt.attempt_id}`;

    return (
        <section
            aria-labelledby={headingId}
            className={cn(
                "flex flex-col gap-3 rounded-xl border border-border/60 bg-card p-4",
                wide && "md:flex-row md:items-end md:justify-between md:gap-6",
                className,
            )}
        >
            <div className="min-w-0 space-y-1.5">
                <h2 id={headingId} className="text-[11px] font-semibold tracking-wider text-[hsl(0_72%_42%)]">
                    YOUR MISTAKES
                </h2>
                <p className="text-[15px] font-medium leading-snug text-foreground tabular-nums [text-wrap:pretty]">{holdTogether(card.line)}</p>
            </div>
            <div className="mt-auto flex shrink-0 justify-end">
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                        setWanted(true);
                        setOpen(true);
                    }}
                    className="h-auto min-h-11 whitespace-normal py-2 text-center [text-wrap:balance] rounded-xl px-4 font-semibold hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted"
                >
                    Practise my {fmtInt(card.attempt.wrong)} wrong
                </Button>
            </div>
            {wanted && (
                <Suspense fallback={null}>
                    <MistakesDrawer
                        open={open}
                        onOpenChange={setOpen}
                        attemptId={card.attempt.attempt_id}
                        testName={card.test.name}
                        wrong={card.attempt.wrong}
                        skipped={card.attempt.skipped}
                        testId={card.test.id}
                    />
                </Suspense>
            )}
        </section>
    );
};

export default MistakesCard;
