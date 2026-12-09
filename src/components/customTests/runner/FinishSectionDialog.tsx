/**
 * FinishSectionDialog — sectional timing, before the student leaves a section
 * for good (UX 3.14):
 *
 *   Finish Numerical and Mathematical Ability?
 *   You answered 18 of 20. You can't come back to this section.
 *                                   (Keep going) [Finish section]
 *
 * It stays open while the request is on its way; offline, it says so and the
 * answers stay on the phone until the student taps again.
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
import type { SendStatus } from "./runnerEngine";
import { RUNNER_COPY } from "./runnerText";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { cn } from "@/lib/utils";

export type FinishSectionDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    sectionName: string;
    answered: number;
    total: number;
    status: SendStatus;
    onFinish: () => void;
    /** Where focus goes when the dialog closes; call preventDefault to place it yourself. */
    onCloseAutoFocus?: (event: Event) => void;
};

const FinishSectionDialog = ({ open, onOpenChange, sectionName, answered, total, status, onFinish, onCloseAutoFocus }: FinishSectionDialogProps) => {
    const sending = status === "sending";
    return (
        <AlertDialog open={open} onOpenChange={(next) => (sending ? undefined : onOpenChange(next))}>
            <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md gap-4 rounded-2xl sm:w-full" onCloseAutoFocus={onCloseAutoFocus}>
                <AlertDialogHeader>
                    {/* The whole name, wrapped balanced: a heading never shows a name cut short. */}
                    <AlertDialogTitle className="text-balance break-words leading-snug">Finish {sectionName}?</AlertDialogTitle>
                    <AlertDialogDescription className="text-foreground/80">
                        <span className="tabular-nums">
                            You answered {answered} of{"\u00a0"}{total}.
                        </span>{" "}
                        You can't come back to this section.
                    </AlertDialogDescription>
                </AlertDialogHeader>

                {status === "offline" && <Notice tone="amber" text={RUNNER_COPY.finishOffline} />}
                {status === "error" && <Notice tone="error" text={RUNNER_COPY.unexpected} />}

                <AlertDialogFooter className="gap-2 sm:gap-0">
                    <AlertDialogCancel disabled={sending} className={cn("h-11 rounded-xl", OUTLINE_HOVER)}>
                        {RUNNER_COPY.keepGoing}
                    </AlertDialogCancel>
                    {/* aria-disabled while sending, not disabled: focus stays in the dialog, on this button. */}
                    <Button
                        type="button"
                        onClick={sending ? undefined : onFinish}
                        aria-disabled={sending || undefined}
                        aria-busy={sending || undefined}
                        className="h-11 rounded-xl bg-[#6C3EF4] font-semibold text-white hover:bg-[#5B2FE3] aria-disabled:cursor-wait aria-disabled:bg-[#6C3EF4]/70 aria-disabled:hover:bg-[#6C3EF4]/70"
                    >
                        {sending && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                        {RUNNER_COPY.finishSection}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

export default FinishSectionDialog;
