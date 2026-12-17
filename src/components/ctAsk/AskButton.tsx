/**
 * AskButton — "Create custom test with AI" in the hub's start block, with its
 * one grey line under it (docs/custom-tests-ask.md 9.1; plan 9.1).
 *
 *   [ Build a test → ]                       (HubStartBlock's own)
 *   [ ✦ Create custom test with AI ]
 *   Type what you want. The AI finds questions from papers already on MockSetu.
 *
 * It only draws: the hub decides whether it is there at all (ask/settings.ts
 * askButton) and what a tap does (a student opens the window over the hub, a
 * guest goes to log in first).
 *
 * The look: the same width and height as Build a test, and never the filled
 * purple style — the hub keeps one filled purple button per screen, whether
 * that is Build a test or Resume. A light purple tint with a thin border reads
 * as a second way in beside either. At the daily test limit it is drawn off
 * exactly as Build a test is (grey, not a half-faded purple), and names the
 * hub's amber line as the reason.
 *
 * Every word comes from ask/copy.ts.
 */
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buttonHint, buttonLabel } from "@/lib/customTests/ask/copy";
import { cn } from "@/lib/utils";

export type AskButtonProps = {
    /** The tap. Not called while the button is off. */
    onOpen: () => void;
    /** Drawn off at the daily test limit, under the hub's amber line. */
    off?: boolean;
    /** The id of the amber line that says why it is off. */
    offReasonId?: string;
    className?: string;
};

/** The hint's id, for aria-describedby. One button per page, so one id. */
export const ASK_BUTTON_HINT_ID = "ct-ask-button-hint";

/**
 * Build a test's size (HubStartBlock BUTTON): the two stack as equals, 48 px on one line. Its label is longer:
 * with larger system text it wraps to a second line (the Button base is whitespace-nowrap) instead of pushing
 * the hub wider than the screen, so the height is a minimum, not fixed.
 */
const BUTTON =
    "h-auto min-h-12 w-full whitespace-normal rounded-xl py-2 text-center text-base font-semibold [text-wrap:balance] transition-all duration-200 motion-reduce:transition-none";
/** A second way in: a light tint and a thin border, never the filled purple. */
const ON = cn(BUTTON, "border border-[#6C3EF4]/30 bg-[#6C3EF4]/[0.06] text-[#5B2FE3] shadow-none hover:bg-[#6C3EF4]/10");
/** Off, and looking off, as Build a test is drawn off. */
const OFF = cn(BUTTON, "border border-border bg-muted text-muted-foreground shadow-none disabled:opacity-100");

const AskButton = ({ onOpen, off = false, offReasonId, className }: AskButtonProps) => {
    const describedBy = off && offReasonId ? `${offReasonId} ${ASK_BUTTON_HINT_ID}` : ASK_BUTTON_HINT_ID;
    return (
        <div data-ask-button="" className={cn("space-y-1.5", className)}>
            <Button type="button" disabled={off} aria-describedby={describedBy} onClick={off ? undefined : onOpen} className={off ? OFF : ON}>
                <Sparkles aria-hidden="true" className="h-4 w-4" />
                {buttonLabel}
            </Button>
            <p id={ASK_BUTTON_HINT_ID} className="text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
                {buttonHint}
            </p>
        </div>
    );
};

export default AskButton;
