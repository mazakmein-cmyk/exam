/**
 * ResultTiles — Correct / Wrong / Skipped, the three numbers a custom result
 * leads with (UX 3.15). No marks, no rank: the owner ruled them out.
 *
 * Full: three tiles, mark + number in Inter 36 bold + the word under it,
 * green / red / grey. With `accuracy` a fourth tile joins from 768 px (the
 * screen shows the accuracy line below that width instead).
 *
 * Compact: "✓17 ✗5 –3" on one line for lists (the hub card's "Last:", the test
 * page's history), read out as "17 correct, 5 wrong, 3 skipped".
 *
 * The marks are lucide icons (Check, X, Minus), never the typed ✓ ✗ –: no font
 * the app loads has those glyphs, so the browser borrowed a system symbol font
 * and the ✗ read like a Greek χ. An icon is drawn the same on every phone, and
 * centred on the numeral's optical middle (the line box of a leading-none
 * numeral holds only its digits), not on the baseline, where a 24 px mark
 * beside a 36 px numeral sank like an underscore.
 *
 * The tints carry their alpha inside the colour (hsl(… / 0.07)): Tailwind
 * writes no CSS for an opacity modifier on an arbitrary hsl() (bg-[hsl(…)]/10),
 * which is why the first pictures showed grey, grey, darker grey.
 *
 * Numbers are tabular so a tile never changes width as a count changes.
 */
import { Check, Minus, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCount } from "./helpers";

export type ResultTilesProps = {
    correct: number;
    wrong: number;
    skipped: number;
    compact?: boolean;
    /** Whole percent, or null when nothing was answered. Full tiles only. */
    accuracy?: number | null;
    className?: string;
};

type Tile = { key: "correct" | "wrong" | "skipped"; Icon: LucideIcon; word: string; text: string; box: string };

const TILES: readonly Tile[] = [
    {
        key: "correct",
        Icon: Check,
        word: "Correct",
        text: "text-[hsl(152_69%_28%)]",
        box: "border-[hsl(152_69%_31%/0.25)] bg-[hsl(152_69%_31%/0.07)]",
    },
    {
        key: "wrong",
        Icon: X,
        word: "Wrong",
        text: "text-[hsl(0_72%_45%)]",
        box: "border-[hsl(0_84%_60%/0.25)] bg-[hsl(0_84%_60%/0.06)]",
    },
    // The quietest of the three: no tint, the house card on a hairline.
    { key: "skipped", Icon: Minus, word: "Skipped", text: "text-muted-foreground", box: "border-border bg-card" },
];

const ResultTiles = ({ correct, wrong, skipped, compact = false, accuracy, className }: ResultTilesProps) => {
    const counts = { correct, wrong, skipped };

    if (compact) {
        return (
            <span className={cn("inline-flex items-center gap-2.5 whitespace-nowrap text-[13px] font-semibold tabular-nums", className)}>
                <span className="sr-only">
                    {correct} correct, {wrong} wrong, {skipped} skipped
                </span>
                {TILES.map(({ key, Icon, text }) => (
                    <span key={key} aria-hidden="true" className={cn("inline-flex items-center gap-0.5", text)}>
                        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={3} />
                        {formatCount(counts[key])}
                    </span>
                ))}
            </span>
        );
    }

    const showAccuracy = accuracy !== undefined;
    return (
        <div className={cn("grid grid-cols-3 gap-2 sm:gap-3", showAccuracy && "md:grid-cols-4", className)}>
            {TILES.map(({ key, Icon, word, text, box }) => (
                <div key={key} className={cn("flex min-w-0 flex-col items-center justify-center rounded-xl border px-2 py-4 text-center", box)}>
                    {/* 36 px from 360 px up; a 320 px screen's third cannot hold "✓ 100" at 36. */}
                    <p className={cn("flex items-center gap-1 text-[28px] font-bold leading-none tracking-tight tabular-nums min-[360px]:text-[36px]", text)}>
                        <Icon aria-hidden="true" className="h-5 w-5 shrink-0 min-[360px]:h-6 min-[360px]:w-6" strokeWidth={3} />
                        {formatCount(counts[key])}
                    </p>
                    <p className="mt-2 text-sm font-medium text-foreground">{word}</p>
                </div>
            ))}
            {showAccuracy && (
                <div className="hidden flex-col items-center justify-center rounded-xl border border-[#6C3EF4]/20 bg-[#6C3EF4]/[0.05] px-2 py-4 text-center md:flex">
                    <p className="text-[36px] font-bold leading-none tracking-tight tabular-nums text-[#5B2FE3] xl:text-[32px]">
                        {accuracy === null ? "–" : `${accuracy}%`}
                    </p>
                    <p className="mt-2 text-sm font-medium text-foreground">Accuracy</p>
                </div>
            )}
        </div>
    );
};

export default ResultTiles;
