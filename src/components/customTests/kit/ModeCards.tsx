/**
 * ModeCards — Exam mode or Practice mode, as two radio cards (UX 3.9). Used on
 * Set up and in the test page's "Change mode or time" dialog.
 *
 * Native radios under the cards: one Tab stop for the pair, arrows move the
 * choice, and the whole card is the target.
 *
 * `twoUp` (the builder's "Your test" step) keeps the pair side by side from
 * 340 px, so both modes and what each means are read in one glance and the
 * step stays one screen long. Without it (the narrower dialog) the pair stacks
 * below 400 px, where "Practice mode" no longer fits half the width.
 */
import { useId } from "react";
import { cn } from "@/lib/utils";
import type { CtMode } from "@/lib/customTests/types";
import ChoiceMark from "./ChoiceMark";

export type ModeCardsProps = {
    value: CtMode;
    onChange: (mode: CtMode) => void;
    disabled?: boolean;
    /** The group's visible label. */
    legend?: string;
    /** Side by side from 340 px (a full-width column); default stacks below 400 px. */
    twoUp?: boolean;
    className?: string;
};

const MODES: { value: CtMode; title: string; line: string }[] = [
    { value: "exam", title: "Exam mode", line: "Answers at the end, like the real exam." },
    { value: "practice", title: "Practice mode", line: "See the answer right after each question." },
];

const ModeCards = ({ value, onChange, disabled = false, legend = "Mode", twoUp = false, className }: ModeCardsProps) => {
    const name = useId();
    return (
        <fieldset className={cn("min-w-0 space-y-2", className)} disabled={disabled}>
            <legend className="mb-2 font-display text-sm font-semibold text-foreground">{legend}</legend>
            {/* One column below 400 px: in two, "Exam mode" wrapped to "Exam / mode" at 360 (and in the dialog). */}
            <div className={cn("grid grid-cols-1", twoUp ? "gap-2 min-[340px]:grid-cols-2" : "gap-3 min-[400px]:grid-cols-2")}>
                {MODES.map((mode) => {
                    const checked = value === mode.value;
                    return (
                        <label
                            key={mode.value}
                            className={cn(
                                "relative flex flex-col gap-1.5 rounded-xl border-2 transition-colors duration-150 motion-reduce:transition-none",
                                twoUp ? "p-3" : "p-3.5 min-[400px]:min-h-[88px]",
                                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                                checked ? "border-[#6C3EF4] bg-[#6C3EF4]/[0.05]" : "border-border/70 bg-card",
                                disabled ? "cursor-not-allowed opacity-60" : !checked && "cursor-pointer [@media(hover:hover)]:hover:border-[#6C3EF4]/40",
                            )}
                        >
                            <input
                                type="radio"
                                name={name}
                                value={mode.value}
                                checked={checked}
                                onChange={() => onChange(mode.value)}
                                className="sr-only"
                            />
                            <span className="flex items-center gap-2">
                                <ChoiceMark kind="radio" checked={checked} />
                                <span className="whitespace-nowrap text-sm font-semibold text-foreground">{mode.title}</span>
                            </span>
                            <span className="text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">{mode.line}</span>
                        </label>
                    );
                })}
            </div>
        </fieldset>
    );
};

export default ModeCards;
