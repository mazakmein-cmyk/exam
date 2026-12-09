/**
 * ChoiceMark — the drawn radio or tick box beside a choice.
 *
 * Every choice in the kit is a real <input> hidden under its row (so the row is
 * the target, and the browser does the keyboard), and this is what the eye sees
 * instead. The shape carries the meaning the house already uses: round = pick
 * one, square = pick any. With a `letter` it is the option's letter, filled
 * when chosen — never a tick, because a tick beside a student's own pick reads
 * as "correct" while the key is still hidden (see ui/checkbox.tsx, "dot").
 *
 * `checked="mixed"` draws the tree's part-ticked state.
 */
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

export type ChoiceMarkProps = {
    kind: "radio" | "check";
    checked: boolean | "mixed";
    /** Draws the letter inside, 28 px, for answer options. */
    letter?: string;
    /** A choice that cannot be changed right now. */
    muted?: boolean;
    className?: string;
};

const ChoiceMark = ({ kind, checked, letter, muted = false, className }: ChoiceMarkProps) => {
    const on = checked !== false;
    const shape = kind === "radio" ? "rounded-full" : letter ? "rounded-md" : "rounded-[5px]";
    return (
        <span
            aria-hidden="true"
            className={cn(
                "flex shrink-0 items-center justify-center border-2 transition-colors duration-150 motion-reduce:transition-none",
                letter ? "h-7 w-7 text-xs font-bold" : "h-5 w-5",
                shape,
                on ? "border-[#6C3EF4]" : "border-muted-foreground/40",
                on && (letter || kind === "check") ? "bg-[#6C3EF4] text-white" : letter ? "bg-card text-muted-foreground" : "bg-card",
                muted && "opacity-60",
                className,
            )}
        >
            {letter ? (
                letter
            ) : kind === "radio" ? (
                <span className={cn("h-2.5 w-2.5 rounded-full bg-[#6C3EF4] transition-transform duration-150 motion-reduce:transition-none", on ? "scale-100" : "scale-0")} />
            ) : checked === "mixed" ? (
                <Minus className="h-3.5 w-3.5" strokeWidth={3} />
            ) : on ? (
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
            ) : null}
        </span>
    );
};

export default ChoiceMark;
