/**
 * TestBar — the builder's pinned thumb bar (docs/custom-tests-ux.md 3.3, 4.12).
 *
 *   ▓ Reasoning · 137 questions         Details ⌃ ▓   receipt row, 44 px → "Your test"
 *   ▓ 3 new tests left today                      ▓   only when there is one
 *   ▓ [ ‹ ]  [ See 137 questions  →            ]  ▓   Back 48 × 48, primary flex-1
 *
 * What it says comes ready-made from useBuilder().bar (names.ts testBar), so
 * the receipt and the button can never disagree with the step's own numbers.
 * The bar holds the receipt and the buttons, nothing else (notices live in the
 * body, where the student is looking). The primary keeps its width while busy;
 * where there is no Back (the first screen) it takes the whole row rather than
 * sitting beside an empty hole. The receipt wraps to two balanced lines rather
 * than being cut (at 360 px "… Practice mode · 1 filter" lost its end to an
 * ellipsis), its counts held to their units; a second line ("3 new tests left today") belongs to the receipt
 * it qualifies, under it, never in the buttons' column. From 768 px the ⌃ sits
 * right after the receipt's text, not adrift in the middle of the bar.
 *
 * A label that ends in "→" draws lucide's ArrowRight instead of the typed
 * glyph: the house arrow (the hub's Build a test uses the same icon).
 *
 * The receipt is not itself a live region: a tick changes it at once, and a
 * reader would hear every intermediate number. ReceiptAnnouncer says it once,
 * 600 ms after the last change (UX 8); the frame mounts exactly one.
 *
 * At 1280 px the bar gives way to the rail, which reuses BarButtons.
 */
import { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronUp, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { holdPhrase, keepTogether } from "@/lib/customTests/format";
import type { CtBar } from "@/lib/customTests/names";

/** Amber text on the card, the kit Notice's AA pair (UX 8). */
const THIN_TEXT = "text-[hsl(38_92%_30%)]";
const ANNOUNCE_AFTER_MS = 600;

export type BarButtonsProps = {
    primary: CtBar["primary"];
    showBack: boolean;
    onBack: () => void;
    onPrimary: () => void;
    className?: string;
};

/** "See 28 questions →" → the words, and whether the house arrow follows them. */
function splitArrow(label: string): { text: string; arrow: boolean } {
    const m = /^(.*?)\s*(?:→|⟶|->)\s*$/.exec(label);
    return m ? { text: m[1], arrow: true } : { text: label, arrow: false };
}

/** Back and the purple primary, as one row. Shared by the bar and the 1280 rail. */
export const BarButtons = ({ primary, showBack, onBack, onPrimary, className }: BarButtonsProps) => {
    const { text, arrow } = splitArrow(primary.label);
    return (
    <div className={cn("flex items-center gap-3", className)}>
        {/* No Back on the first screen: the primary takes the whole row, no empty hole beside it. */}
        {showBack && (
            <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-input bg-background text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
                <ChevronLeft aria-hidden="true" className="h-5 w-5" />
            </button>
        )}
        <button
            type="button"
            onClick={onPrimary}
            data-testid="bar-primary"
            disabled={primary.disabled || primary.busy}
            aria-busy={primary.busy || undefined}
            className={cn(
                "flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-5 py-1.5 text-base font-semibold leading-tight transition-[background-color,box-shadow,opacity] duration-150",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                primary.outline
                    ? "border-2 border-[#6C3EF4] bg-card text-[#5B2FE3] hover:bg-[#6C3EF4]/[0.06]"
                    : "bg-[#6C3EF4] text-white shadow-lg shadow-[#6C3EF4]/30 hover:bg-[#5B2FE3]",
                (primary.disabled || primary.busy) && "cursor-not-allowed",
                primary.disabled && !primary.busy && "opacity-50 shadow-none",
            )}
        >
            {primary.busy ? (
                <>
                    <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
                    <span className="min-w-0 text-center [text-wrap:balance]">Building your test…</span>
                </>
            ) : (
                <span key={primary.label} className="flex min-w-0 items-center gap-2 duration-150 animate-in fade-in motion-reduce:animate-none">
                    <span className="min-w-0 text-center [text-wrap:balance]">{text}</span>
                    {arrow && <ArrowRight aria-hidden="true" data-arrow="" className="h-4 w-4 shrink-0" />}
                </span>
            )}
        </button>
    </div>
    );
};

/** The receipt, said once the student stops changing it. */
export const ReceiptAnnouncer = ({ text }: { text: string }) => {
    const [said, setSaid] = useState(text);
    useEffect(() => {
        const t = setTimeout(() => setSaid(text), ANNOUNCE_AFTER_MS);
        return () => clearTimeout(t);
    }, [text]);
    return (
        <span className="sr-only" aria-live="polite" aria-atomic="true" data-testid="receipt-live">
            {said}
        </span>
    );
};

export type TestBarProps = {
    bar: CtBar;
    showBack: boolean;
    onBack: () => void;
    onPrimary: () => void;
    onOpenRecipe: () => void;
    recipeOpen?: boolean;
    /** The failed create's line, under the buttons, with its own Try again. */
    errorLine?: string | null;
    onRetryError?: () => void;
    className?: string;
};

const TestBar = ({ bar, showBack, onBack, onPrimary, onOpenRecipe, recipeOpen = false, errorLine, onRetryError, className }: TestBarProps) => (
    <div
        className={cn(
            "shrink-0 border-t border-border/60 bg-card px-4 pt-2 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.18)]",
            "pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
            className,
        )}
    >
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-2 md:flex-row md:items-center md:gap-4">
            <div className="flex min-w-0 md:flex-1">
                <button
                    type="button"
                    onClick={onOpenRecipe}
                    aria-haspopup="dialog"
                    aria-expanded={recipeOpen}
                    aria-label={`Your test: ${bar.receipt}${bar.extraLine ? `. ${bar.extraLine}` : ""}. Details`}
                    className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:w-auto md:max-w-full [@media(hover:hover)]:hover:bg-muted/60"
                >
                    <span className="flex min-w-0 flex-1 flex-col md:flex-none">
                        <span
                            data-testid="receipt"
                            data-tone={bar.tone}
                            className={cn(
                                "break-words text-sm font-medium leading-5 tabular-nums transition-[color,opacity] duration-150 [text-wrap:balance]",
                                bar.tone === "thin" ? THIN_TEXT : "text-foreground",
                                bar.tone === "counting" && "opacity-50",
                            )}
                        >
                            {/* "always included" is one phrase: never "1 always / included" across the wrap. */}
                            {holdPhrase(keepTogether(bar.receipt), "always included")}
                        </span>
                        {bar.extraLine && (
                            <span data-testid="receipt-extra" className="break-words text-xs font-medium tabular-nums text-muted-foreground [text-wrap:balance]">
                                {keepTogether(bar.extraLine)}
                            </span>
                        )}
                    </span>
                    {/* A word on the opener, not a bare chevron (UX 12 rule 4, "Details"). */}
                    <span className="inline-flex shrink-0 items-center gap-0.5 self-center text-[13px] font-semibold text-[#5B2FE3]">
                        Details
                        <ChevronUp aria-hidden="true" className="h-4 w-4" />
                    </span>
                </button>
            </div>
            <BarButtons primary={bar.primary} showBack={showBack} onBack={onBack} onPrimary={onPrimary} className="w-full md:w-auto md:min-w-[360px]" />
        </div>
        {errorLine && (
            <div role="alert" className="mx-auto mt-2 flex w-full max-w-[720px] items-center justify-between gap-3">
                <p className="min-w-0 text-xs font-medium text-[hsl(0_72%_38%)]">{errorLine}</p>
                {onRetryError && (
                    <button
                        type="button"
                        onClick={onRetryError}
                        className="h-11 shrink-0 rounded-xl border border-input px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        Try again
                    </button>
                )}
            </div>
        )}
    </div>
);

export default TestBar;
