/**
 * TimeControl — how long the test runs (UX 3.9, 4.6): the suggested time with
 * the reason for it, a time of the student's own, or no timer.
 *
 * It computes nothing about pace: the screen passes the suggested minutes and
 * the sentence that justifies them ("About 1 min a question, the pace of the
 * real SSC MTS."), both pure functions of the draft.
 *
 * - "Set my own" opens a minute NumberField at the current suggestion.
 * - Once a time is the student's own, a later change of the question count
 *   offers the new suggestion instead of silently overriding them:
 *   "At 50 questions the suggested time is 50 min. (Use 50 min)". Use goes
 *   back to the suggestion, which then follows the count again.
 * - With a clock per section (`sectionTotalMinutes`) the suggested / own pair
 *   becomes the one line "40 min total · each section has its own clock.";
 *   No timer stays. That line emits kind "suggested".
 */
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import ChoiceMark from "./ChoiceMark";
import NumberField from "./NumberField";
import { formatCount } from "./helpers";

/** The draft's time (UX 4.1). `minutes` is the own time, or the suggestion it follows. */
export type CtTimeChoice = { kind: "suggested" | "own" | "none"; minutes: number };

export type TimeControlProps = {
    value: CtTimeChoice;
    onChange: (next: CtTimeChoice) => void;
    /** The test's question count, for the "At N questions…" hint. */
    n: number;
    suggestedMinutes: number;
    /** The reason line under the suggestion. */
    paceText: string;
    maxMinutes: number;
    /** Each section has its own clock: their total. */
    sectionTotalMinutes?: number | null;
    /**
     * "At 50 questions the suggested time is 50 min. (Use 50 min)" as the
     * screen works it out (setup.ts derived.ownHint), null for none. It lives
     * in the draft, so it is still there after the student leaves the step and
     * comes back. Not passed: the control tracks the count itself, from when
     * it mounted.
     */
    hint?: { text: string; action: string; minutes: number } | null;
    disabled?: boolean;
    legend?: string;
    className?: string;
};

const Choice = ({
    name,
    checked,
    onSelect,
    children,
    describedBy,
    className,
}: {
    name: string;
    checked: boolean;
    onSelect: () => void;
    children: ReactNode;
    describedBy?: string;
    className?: string;
}) => (
    <label
        className={cn(
            "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg pr-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
            className,
        )}
    >
        <input type="radio" name={name} checked={checked} onChange={onSelect} aria-describedby={describedBy} className="sr-only" />
        <ChoiceMark kind="radio" checked={checked} />
        <span className="text-sm font-medium text-foreground">{children}</span>
    </label>
);

const TimeControl = ({
    value,
    onChange,
    n,
    suggestedMinutes,
    paceText,
    maxMinutes,
    sectionTotalMinutes = null,
    hint,
    disabled = false,
    legend = "Time",
    className,
}: TimeControlProps) => {
    const name = useId();
    const reasonId = useId();
    // The count at the moment the time became the student's own: the hint is
    // about a count that has moved since, never about the time they just typed.
    const [ownSetAt, setOwnSetAt] = useState(n);
    const sectional = sectionTotalMinutes !== null && sectionTotalMinutes !== undefined;

    const chooseOwn = () => {
        setOwnSetAt(n);
        onChange({ kind: "own", minutes: Math.min(maxMinutes, Math.max(1, suggestedMinutes)) });
    };
    const takeSuggestion = () => onChange({ kind: "suggested", minutes: suggestedMinutes });

    const ownHint =
        hint !== undefined
            ? hint
            : n !== ownSetAt && value.minutes !== suggestedMinutes
              ? {
                    text: `At ${n === 1 ? "1 question" : `${formatCount(n)} questions`} the suggested time is ${formatCount(suggestedMinutes)} min.`,
                    action: `Use ${formatCount(suggestedMinutes)} min`,
                    minutes: suggestedMinutes,
                }
              : null;
    const shownHint = !sectional && value.kind === "own" ? ownHint : null;

    return (
        <fieldset className={cn("min-w-0 space-y-1", className)} disabled={disabled}>
            <legend className="mb-1 font-display text-sm font-semibold text-foreground">{legend}</legend>

            {sectional ? (
                <Choice
                    name={name}
                    checked={value.kind !== "none"}
                    onSelect={() => onChange({ kind: "suggested", minutes: sectionTotalMinutes ?? 0 })}
                >
                    <span className="tabular-nums">{sectionTotalMinutes}</span>&nbsp;min total · each section has its own timer.
                </Choice>
            ) : (
                <div>
                    <Choice name={name} checked={value.kind === "suggested"} onSelect={takeSuggestion} describedBy={reasonId}>
                        <span className="tabular-nums">{suggestedMinutes}</span>&nbsp;min · suggested
                    </Choice>
                    <p id={reasonId} className="-mt-1 pb-1 pl-[30px] text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">
                        {paceText}
                    </p>
                </div>
            )}

            <div className="flex flex-wrap gap-x-6">
                {!sectional && (
                    <Choice name={name} checked={value.kind === "own"} onSelect={chooseOwn}>
                        Set my own
                    </Choice>
                )}
                <Choice name={name} checked={value.kind === "none"} onSelect={() => onChange({ kind: "none", minutes: value.minutes })}>
                    No timer
                </Choice>
            </div>

            {!sectional && value.kind === "own" && (
                <div className="space-y-2 pl-[30px] pt-1">
                    <NumberField
                        value={value.minutes}
                        min={1}
                        max={maxMinutes}
                        unit="min"
                        label="Minutes"
                        overMessage={`${maxMinutes} min is the most.`}
                        disabled={disabled}
                        onChange={(minutes) => {
                            setOwnSetAt(n);
                            onChange({ kind: "own", minutes });
                        }}
                    />
                    {shownHint && (
                        <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                            <span>{shownHint.text}</span>
                            <button
                                type="button"
                                onClick={() => onChange({ kind: "suggested", minutes: shownHint.minutes })}
                                className="h-11 rounded-lg px-2 font-semibold text-[#5B2FE3] [@media(hover:hover)]:hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                {shownHint.action}
                            </button>
                        </p>
                    )}
                </div>
            )}
        </fieldset>
    );
};

export default TimeControl;
