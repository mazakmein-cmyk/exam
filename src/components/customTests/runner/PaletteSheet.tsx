/**
 * PaletteSheet — the question palette (UX 3.12): a bottom sheet (at most 80%
 * of the screen) below 1024 px, a fixed 320 px column on the right from 1024,
 * as in the mock simulator.
 *
 *   Question palette                         Maths
 *   ■ Answered 12  ■ Marked 2  ■ Skipped 3  □ Not visited 3
 *   [1][2][3][4][5][6]                        44 × 44, 6 a row
 *   [7]…
 *   [        Submit test        ]             or "Finish section"
 *            Submit whole test                under "Finish section" only
 *
 * Only the current section's questions, in the house status colours (marked
 * before answered before visited, as the simulator decides). A marked tile
 * that also has an answer carries a green dot, and the legend's Answered and
 * Marked count every answered and every marked question — the numbers the
 * submit dialog gives, so the two never disagree about a student's answers.
 * A practice question that has been checked carries a Check or X badge over
 * its colour (lucide icons, never typed glyphs; tints with the alpha inside
 * the colour, which is the only form Tailwind draws for an arbitrary hsl()).
 * From 640 px the sheet is a phone-width column centred at the foot of the
 * screen: at 768 a full-width grid set six tiles 138 px apart and pushed the
 * legend's counts 300 px from their labels.
 * With a timer for each section, before the last one, the foot holds two ways
 * out: "Finish section" (the usual step, the outlined button) and under it a
 * quieter "Submit whole test" (owner's ruling, 2026-12-09), which opens the
 * submit dialog with the sections it would leave unopened named in it.
 * Each tile is named for a screen reader ("Question 7, answered, marked for
 * review"); the one on screen is ringed, never scaled, so the grid never shifts.
 *
 * The sheet is built from the dialog primitive with the house overlay rather
 * than ui/sheet's SheetContent, whose own 16 px close button would sit beside
 * this 44 px one: nothing is hidden by a selector on another file's classes.
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetDescription, SheetOverlay, SheetPortal, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { CtTileTone } from "@/lib/customTests/runnerState";

export type PaletteTile = {
    id: string;
    number: number;
    /** Its place in the section, for onJump. */
    index: number;
    tone: CtTileTone;
    answered: boolean;
    marked: boolean;
    label: string;
    current: boolean;
    /** Practice: null unchecked, else the verdict. */
    verdict: boolean | null;
};

export type PaletteContentProps = {
    tiles: PaletteTile[];
    /** The section's name, when the test has several. */
    sectionName: string | null;
    footLabel: string;
    onFoot: () => void;
    /** A second, quieter way out under the foot's button: "Submit whole test" under "Finish section". */
    second?: { label: string; onClick: () => void } | null;
    onJump: (index: number) => void;
};

const TONE: Record<CtTileTone, string> = {
    answered: "border-transparent bg-status-answered text-status-answered-fg",
    marked: "border-transparent bg-status-review text-status-review-fg",
    visited: "border-transparent bg-status-visited text-status-visited-fg",
    "not-visited": "border-border bg-status-unattempted text-status-unattempted-fg",
};

/**
 * What each count counts. Answered and Marked overlap (an answered question
 * marked for review is both, amber with a green dot), as they do in the
 * submit dialog; Skipped (opened and left without an answer — "Visited" in the
 * simulator, a word that left "is an answered one visited too?") and Not
 * visited are the rest. "Skipped" is the practice button's and the result's word.
 */
const LEGEND: { tone: CtTileTone; label: string; counts: (t: PaletteTile) => boolean }[] = [
    { tone: "answered", label: "Answered", counts: (t) => t.answered },
    { tone: "marked", label: "Marked", counts: (t) => t.marked },
    { tone: "visited", label: "Skipped", counts: (t) => t.tone === "visited" },
    { tone: "not-visited", label: "Not visited", counts: (t) => t.tone === "not-visited" },
];

const Legend = ({ tiles }: { tiles: PaletteTile[] }) => (
    <ul aria-label="Legend" className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {LEGEND.map(({ tone, label, counts }) => (
            <li key={tone} className="flex items-center gap-2">
                <span aria-hidden="true" className={cn("h-4 w-4 shrink-0 rounded border", TONE[tone])} />
                <span className="text-foreground">{label}</span>
                <span className="ml-auto font-semibold tabular-nums text-muted-foreground">{tiles.filter(counts).length}</span>
            </li>
        ))}
    </ul>
);

const Grid = ({ tiles, onJump }: { tiles: PaletteTile[]; onJump: (index: number) => void }) => (
    <ol aria-label="Questions" className="grid grid-cols-[repeat(6,2.75rem)] justify-between gap-y-2">
        {tiles.map((tile) => (
            <li key={tile.id}>
                <button
                    type="button"
                    aria-label={tile.label}
                    aria-current={tile.current ? "step" : undefined}
                    onClick={() => onJump(tile.index)}
                    className={cn(
                        "relative flex h-11 w-11 items-center justify-center rounded-lg border text-sm font-semibold tabular-nums transition-colors motion-reduce:transition-none",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        TONE[tile.tone],
                        tile.current && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
                    )}
                >
                    {tile.number}
                    {tile.marked && tile.answered && (
                        // Answered as well as marked: it counts, and the legend's Answered says so.
                        <span aria-hidden="true" className="absolute bottom-1 right-1 h-2 w-2 rounded-full bg-status-answered ring-1 ring-white" />
                    )}
                    {tile.verdict !== null && (
                        <span
                            aria-hidden="true"
                            className={cn(
                                "absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-card shadow ring-1",
                                tile.verdict ? "text-[hsl(152_69%_28%)] ring-[hsl(152_69%_31%/0.4)]" : "text-[hsl(0_72%_42%)] ring-[hsl(0_84%_60%/0.4)]",
                            )}
                        >
                            {tile.verdict ? <Check strokeWidth={3.5} className="h-2.5 w-2.5" /> : <X strokeWidth={3.5} className="h-2.5 w-2.5" />}
                        </span>
                    )}
                </button>
            </li>
        ))}
    </ol>
);

const Foot = ({ label, onClick, second }: { label: string; onClick: () => void; second?: PaletteContentProps["second"] }) => (
    <div className="shrink-0 space-y-1 border-t border-border bg-foreground/[0.03] p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pb-3">
        <Button
            type="button"
            variant="outline"
            onClick={onClick}
            className="h-11 w-full justify-center rounded-xl border-primary/40 font-semibold text-primary shadow-sm hover:bg-primary/10 hover:text-primary"
        >
            {label}
        </Button>
        {second && (
            // Words alone, no box: the outlined button above stays the one this foot is for.
            // The hover only where a pointer really hovers: a phone keeps :hover after a tap.
            <button
                type="button"
                onClick={second.onClick}
                className="flex h-11 w-full items-center justify-center rounded-xl text-sm font-semibold text-muted-foreground underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline"
            >
                {second.label}
            </button>
        )}
    </div>
);

const SectionChip = ({ name }: { name: string | null }) =>
    // The name arrives already shortened at a word (shortName); a CSS truncate would cut it mid-word.
    name ? <span className="whitespace-nowrap rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">{name}</span> : null;

/** Below 1024 px: the palette in a bottom sheet with its own 44 px Close. */
export const PaletteSheet = ({
    open,
    onOpenChange,
    onCloseAutoFocus,
    ...content
}: PaletteContentProps & {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Where focus goes when the sheet closes (it opens from code, so Radix has no trigger to return it to). */
    onCloseAutoFocus?: (event: Event) => void;
}) => (
    <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetPortal>
            <SheetOverlay />
            {/* ui/sheet's bottom side, without its built-in close. */}
            <DialogPrimitive.Content
                onCloseAutoFocus={onCloseAutoFocus}
                className={cn(
                    "fixed inset-x-0 bottom-0 z-50 flex max-h-[80vh] flex-col rounded-t-2xl border-t bg-background shadow-lg transition ease-in-out",
                    // ≥ 640 px a phone-width column, centred by auto margins (no translate to fight the slide-in).
                    "sm:mx-auto sm:max-w-[28rem] sm:border-x",
                    "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
                    "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
                )}
            >
                <div className="flex shrink-0 items-center gap-2 border-b border-border/60 py-1 pl-4 pr-1">
                    <SheetTitle className="text-base">Question palette</SheetTitle>
                    <SectionChip name={content.sectionName} />
                    <SheetClose asChild>
                        <button
                            type="button"
                            aria-label="Close"
                            className="ml-auto flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <X aria-hidden="true" className="h-5 w-5" />
                        </button>
                    </SheetClose>
                </div>
                <SheetDescription className="sr-only">Tap a question to go to it.</SheetDescription>
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
                    <Legend tiles={content.tiles} />
                    <Grid tiles={content.tiles} onJump={content.onJump} />
                </div>
                <Foot label={content.footLabel} onClick={content.onFoot} second={content.second} />
            </DialogPrimitive.Content>
        </SheetPortal>
    </Sheet>
);

/** From 1024 px: the palette as the frame's right column, always on screen. */
export const PaletteColumn = (content: PaletteContentProps) => (
    <aside aria-label="Question palette" className="flex w-80 shrink-0 flex-col border-l border-border bg-card">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Question palette</h2>
                <SectionChip name={content.sectionName} />
            </div>
            <Legend tiles={content.tiles} />
            <Grid tiles={content.tiles} onJump={content.onJump} />
        </div>
        <Foot label={content.footLabel} onClick={content.onFoot} second={content.second} />
    </aside>
);
