/**
 * TimeControl — how long the test runs (UX 3.9, 4.6): the suggested time with
 * the reason for it, a time of the student's own, or no timer.
 *
 *   Time
 *   ┌──────────┬────────────┬──────────┐
 *   │  25 min  │ Set my own │ No timer │     one row: three radios drawn as a switch
 *   │ suggested│            │          │
 *   └──────────┴────────────┴──────────┘
 *   About 1 min a question, the pace of the real SSC MTS.      what the choice means
 *
 * One row instead of a list of radios: the three choices are seen at once and
 * only the one that is on explains itself under the row (the reason for the
 * suggestion, or the minutes field for a time of the student's own).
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
 *   becomes the one choice "40 min · in total", with "Each section has its own
 *   timer." under the row; No timer stays. That choice emits kind "suggested".
 */
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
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

/**
 * One choice of the row: a native radio under a segment. The one that is on is
 * a raised white tile with a purple edge and heavier type — shape and weight,
 * never colour alone (UX 8). `sub` is the small second line ("suggested").
 */
const Choice = ({
    name,
    checked,
    onSelect,
    children,
    sub,
    describedBy,
    disabled,
}: {
    name: string;
    checked: boolean;
    onSelect: () => void;
    children: ReactNode;
    sub?: string;
    describedBy?: string;
    disabled?: boolean;
}) => (
    <label
        data-on={checked ? "" : undefined}
        className={cn(
            "flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-lg border px-1.5 py-1 text-center text-sm leading-tight transition-[background-color,border-color,box-shadow,color] duration-150 motion-reduce:transition-none",
            "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-1",
            checked ? "border-[#6C3EF4] bg-background font-semibold text-[#5B2FE3] shadow-sm" : "border-transparent font-medium text-foreground/80",
            disabled ? "cursor-not-allowed" : !checked && "cursor-pointer [@media(hover:hover)]:hover:bg-background/70 [@media(hover:hover)]:hover:text-foreground",
        )}
    >
        <input type="radio" name={name} checked={checked} onChange={onSelect} aria-describedby={describedBy} className="sr-only" />
        <span className="whitespace-nowrap">{children}</span>
        {sub && <span className={cn("text-[11px] font-medium leading-tight", checked ? "text-[#5B2FE3]/80" : "text-muted-foreground")}>{sub}</span>}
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

    // The line under the row belongs to the choice that is on; the radio it explains points at it.
    const reason = sectional ? (value.kind !== "none" ? "Each section has its own timer." : null) : value.kind === "suggested" ? paceText : null;

    return (
        <fieldset className={cn("min-w-0 space-y-2", className)} disabled={disabled}>
            <legend className="mb-2 font-display text-sm font-semibold text-foreground">{legend}</legend>

            <div data-time-choices="" className={cn("flex gap-1 rounded-xl border border-border/50 bg-muted/50 p-1", disabled && "opacity-60")}>
                {sectional ? (
                    <Choice
                        name={name}
                        checked={value.kind !== "none"}
                        onSelect={() => onChange({ kind: "suggested", minutes: sectionTotalMinutes ?? 0 })}
                        sub="in total"
                        describedBy={reason ? reasonId : undefined}
                        disabled={disabled}
                    >
                        <span className="tabular-nums">{sectionTotalMinutes}</span>&nbsp;min
                    </Choice>
                ) : (
                    <>
                        <Choice
                            name={name}
                            checked={value.kind === "suggested"}
                            onSelect={takeSuggestion}
                            sub="suggested"
                            describedBy={reason ? reasonId : undefined}
                            disabled={disabled}
                        >
                            <span className="tabular-nums">{suggestedMinutes}</span>&nbsp;min
                        </Choice>
                        <Choice name={name} checked={value.kind === "own"} onSelect={chooseOwn} disabled={disabled}>
                            Set my own
                        </Choice>
                    </>
                )}
                <Choice name={name} checked={value.kind === "none"} onSelect={() => onChange({ kind: "none", minutes: value.minutes })} disabled={disabled}>
                    No timer
                </Choice>
            </div>

            {reason && (
                <p id={reasonId} className="text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]">
                    {reason}
                </p>
            )}

            {!sectional && value.kind === "own" && (
                <div className="space-y-2">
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
