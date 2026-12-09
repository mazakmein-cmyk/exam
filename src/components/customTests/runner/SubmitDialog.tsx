/**
 * SubmitDialog — "Submit your test?" (UX 3.14):
 *
 *   Answered                        21
 *   Not answered                     3
 *   Go to them
 *   Marked for review                1
 *   Go to it
 *   You have 3:47 left.                         omitted with no timer
 *   You can't change answers after this.
 *                         (Keep going) [Submit test]
 *
 * With a timer for each section the test can be handed in whole before the
 * last section (the palette's "Submit whole test"; owner's ruling, 2026-12-09).
 * The dialog then asks about the whole test and says what that costs, first:
 *
 *   Submit the whole test?
 *   ⚠ You haven't opened Reasoning or GA yet. Their 5 questions will count
 *     as skipped.
 *   Answered 1 · Not answered 7 · Marked for review 0
 *   You have 1:47 left in this section.
 *   You can't change answers after this.
 *                   (Keep going) [Submit whole test]
 *
 * "Go to …" closes the dialog on the first such question. The dialog stays
 * open while the submit is on its way, and when the phone is offline it says
 * so and keeps the answers: nothing leaves the screen until the server has
 * graded the sitting.
 */
import { Loader2 } from "lucide-react";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/customTests/kit";
import { fmtInt } from "@/lib/customTests/format";
import type { CtPosition, CtSubmitSummary, CtUnopened } from "@/lib/customTests/runnerState";
import type { SendStatus } from "./runnerEngine";
import { RUNNER_COPY, goToLabel, timeLeftLine, unopenedLine } from "./runnerText";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { cn } from "@/lib/utils";

export type SubmitDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    summary: CtSubmitSummary;
    /** Seconds left on the clock, null with no timer. */
    remaining: number | null;
    /**
     * A timer for each section, and this is not the last one: the whole test is
     * being handed in early. The words say "whole", the time is this section's.
     */
    whole?: boolean;
    /** The sections that would stay unopened, when `whole`. */
    unopened?: CtUnopened | null;
    status: SendStatus;
    onSubmit: () => void;
    onGoTo: (pos: CtPosition) => void;
    /** Where focus goes when the dialog closes; call preventDefault to place it yourself. */
    onCloseAutoFocus?: (event: Event) => void;
};

/**
 * One count: the label on the left, the number flush right in one column (so
 * 21, 3 and 1 line up), and "Go to them" as a link under its own line — it
 * used to take the right edge and push its row's number 102 px left of the others.
 * The link's 44 px target overlaps the row's padding, so the row stays compact.
 */
const Row = ({ label, count, jump }: { label: string; count: number; jump?: { label: string; onClick: () => void } | null }) => (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 py-3">
        <dt className="text-sm text-foreground">{label}</dt>
        <dd className="text-right text-base font-bold tabular-nums text-foreground">{fmtInt(count)}</dd>
        {jump && (
            <dd className="col-span-2 -mb-3 -mt-1.5">
                <button
                    type="button"
                    onClick={jump.onClick}
                    className="-ml-2 inline-flex h-11 items-center rounded-lg px-2 text-sm font-semibold text-[#5B2FE3] underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {jump.label}
                </button>
            </dd>
        )}
    </div>
);

const SubmitDialog = ({ open, onOpenChange, summary, remaining, whole = false, unopened = null, status, onSubmit, onGoTo, onCloseAutoFocus }: SubmitDialogProps) => {
    const sending = status === "sending";
    const cost = whole && unopened ? unopenedLine(unopened) : null;
    const counts = `Answered ${summary.answered}, not answered ${summary.notAnswered}, marked for review ${summary.marked}.`;
    const jump = (pos: CtPosition | null, count: number) =>
        pos && count > 0 ? { label: goToLabel(count), onClick: () => onGoTo(pos) } : null;

    return (
        <AlertDialog open={open} onOpenChange={(next) => (sending ? undefined : onOpenChange(next))}>
            <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md gap-4 rounded-2xl sm:w-full" onCloseAutoFocus={onCloseAutoFocus}>
                <AlertDialogHeader>
                    <AlertDialogTitle>{whole ? RUNNER_COPY.submitWholeTitle : RUNNER_COPY.submitTitle}</AlertDialogTitle>
                    {/* What the dialog is read out with: the cost first, then the counts. */}
                    <AlertDialogDescription className="sr-only">{cost ? `${cost} ${counts}` : counts}</AlertDialogDescription>
                </AlertDialogHeader>

                {cost && (
                    // Said once to a screen reader, by the description above.
                    <div aria-hidden="true">
                        <Notice tone="amber" text={cost} />
                    </div>
                )}

                <dl className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
                    <Row label="Answered" count={summary.answered} />
                    <Row label="Not answered" count={summary.notAnswered} jump={jump(summary.firstNotAnswered, summary.notAnswered)} />
                    <Row label="Marked for review" count={summary.marked} jump={jump(summary.firstMarked, summary.marked)} />
                </dl>

                <div className="space-y-1 text-sm text-muted-foreground">
                    {remaining !== null && <p className="tabular-nums">{timeLeftLine(remaining, whole)}</p>}
                    <p>{RUNNER_COPY.noChange}</p>
                </div>

                {status === "offline" && <Notice tone="amber" text={RUNNER_COPY.submitOffline} />}
                {status === "error" && <Notice tone="error" text={RUNNER_COPY.unexpected} />}

                <AlertDialogFooter className="gap-2 sm:gap-0">
                    <AlertDialogCancel disabled={sending} className={cn("h-11 rounded-xl", OUTLINE_HOVER)}>
                        {RUNNER_COPY.keepGoing}
                    </AlertDialogCancel>
                    {/* aria-disabled while sending, not disabled: focus stays in the dialog, on this button. */}
                    <Button
                        type="button"
                        onClick={sending ? undefined : onSubmit}
                        aria-disabled={sending || undefined}
                        aria-busy={sending || undefined}
                        className="h-11 rounded-xl bg-[#6C3EF4] font-semibold text-white hover:bg-[#5B2FE3] aria-disabled:cursor-wait aria-disabled:bg-[#6C3EF4]/70 aria-disabled:hover:bg-[#6C3EF4]/70"
                    >
                        {sending && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                        {whole ? RUNNER_COPY.submitWholeTest : RUNNER_COPY.submitTest}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

export default SubmitDialog;
