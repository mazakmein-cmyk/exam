/**
 * RunnerBar — the thumb bar at the foot of the exam frame (UX 3.12, 3.13):
 *
 *   (⌫ Clear) (▦ Questions)    [ Save & Next ]          exam mode, from 640 px
 *   (⌫ Clear) (▦ Questions)    [ Check answer ]         practice mode
 *     ⌫       ▦
 *   Clear  Questions  [ Next question › ]               below 640 px: the word under its icon
 *
 * Outside the scrolling question, as in the simulator, so it can never cover
 * the last option, with the phone's safe area under it. It holds the buttons
 * and nothing else: notices live in the question column.
 *
 * One primary in one place at one size: practice mode only changes its words
 * (Skip › / Check answer / Checking… / Try again / Next question ›), never
 * its width. One filled purple button per screen, and only for what the
 * student came to do: "Skip ›" on a fresh practice question is not that, so it
 * is drawn quiet (a purple tint) in the same place and size, and fills the
 * moment an answer is picked. Clear and Questions are a matching pair of
 * outline buttons, so a disabled Clear still reads as a button. Neither is an
 * icon alone (UX 12 rule 4): the grid is not the mock simulator's palette
 * button (that is a hamburger in its header), so no student could know it.
 *
 * From 1024 px the palette is a column of its own and its button goes.
 */
import { Eraser, LayoutGrid, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { OUTLINE_HOVER } from "@/components/customTests/kit/targets";
import { RUNNER_COPY } from "./runnerText";

export type RunnerBarProps = {
    primaryLabel: string;
    onPrimary: () => void;
    primaryDisabled?: boolean;
    /** "Checking…": a spinner inside the button, the only place one is allowed. */
    primaryBusy?: boolean;
    /** "quiet" for Skip ›: a tint, not a fill (one filled purple button per screen, for the main job). */
    primaryTone?: "filled" | "quiet";
    onClear: () => void;
    clearDisabled: boolean;
    /** Null from 1024 px, where the palette is always on screen. */
    onPalette: (() => void) | null;
};

/**
 * Below 640 px each word sits UNDER its icon, in a 56 × 48 button: with the
 * words beside the icons the primary had about 100 px at 360 and 60 px at 320,
 * and "Next question ›" / "Save & Next" cut off mid-word. Stacked, the primary
 * keeps about 160 px at 320. From 640 px the word sits beside its icon.
 */
const SIDE =
    "h-12 w-14 shrink-0 flex-col gap-1 rounded-xl px-0 text-[11px] font-semibold leading-none sm:h-11 sm:w-auto sm:flex-row sm:gap-2 sm:px-3 sm:text-sm";

const PRIMARY = {
    filled: "bg-[#6C3EF4] text-white shadow-lg shadow-[#6C3EF4]/30 hover:bg-[#5B2FE3] disabled:bg-[#6C3EF4]/70 aria-disabled:bg-[#6C3EF4]/70 aria-disabled:hover:bg-[#6C3EF4]/70",
    quiet: "border border-[#6C3EF4]/25 bg-[#6C3EF4]/10 text-[#5B2FE3] shadow-none hover:bg-[#6C3EF4]/15",
} as const;

const RunnerBar = ({ primaryLabel, onPrimary, primaryDisabled = false, primaryBusy = false, primaryTone = "filled", onClear, clearDisabled, onPalette }: RunnerBarProps) => (
    <div className="shrink-0 border-t border-border bg-card px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-2">
            <Button
                type="button"
                variant="outline"
                onClick={onClear}
                disabled={clearDisabled}
                className={cn(SIDE, OUTLINE_HOVER)}
            >
                <Eraser aria-hidden="true" />
                <span>Clear</span>
            </Button>
            {onPalette && (
                <Button type="button" variant="outline" onClick={onPalette} aria-haspopup="dialog" className={cn(SIDE, OUTLINE_HOVER)}>
                    <LayoutGrid aria-hidden="true" />
                    <span>{RUNNER_COPY.questions}</span>
                </Button>
            )}
            {/* Busy is aria-disabled, not disabled: a disabled button throws the
                keyboard's focus to the page, and "Next question ›" lands where
                "Check answer" was pressed. */}
            <Button
                type="button"
                onClick={primaryBusy ? undefined : onPrimary}
                disabled={primaryDisabled}
                aria-disabled={primaryBusy || undefined}
                aria-busy={primaryBusy || undefined}
                data-tone={primaryTone}
                className={cn(
                    "ml-auto h-12 min-w-0 flex-1 rounded-xl px-4 text-[15px] font-semibold transition-colors disabled:opacity-100 aria-disabled:cursor-wait sm:max-w-[16rem] lg:max-w-[18rem]",
                    PRIMARY[primaryTone],
                )}
            >
                {primaryBusy && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                <span className="whitespace-nowrap">{primaryLabel}</span>
            </Button>
        </div>
    </div>
);

export default RunnerBar;
