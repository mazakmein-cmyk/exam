/**
 * NumberField — [ − ] [ 25 ] [ + ] for question counts, minutes and section
 * counts (UX 4.6).
 *
 * - − / + step by 1 on 48 px targets. Held down, a button repeats: the first
 *   step on press, then every 120 ms after 400 ms, until pointerup,
 *   pointercancel or blur (a window listener catches a release off the
 *   button). It stops by itself at a bound.
 *   A finger (touch or pen) is different: a press there may be the start of a
 *   scroll, and the browser only says so later (pointercancel). So a finger
 *   steps when it lifts without having moved, or once it has been held still
 *   for 400 ms (then repeats as above) — a scroll that starts on − or +
 *   changes nothing.
 * - The number is a text field (inputmode numeric, so a phone shows digits but
 *   no spinner arrows that change the value under a scrolling thumb). Typing
 *   is free; on blur or Enter it is clamped, and when the clamp changed what
 *   was typed the reason shows under it for 4 s.
 * - Only digits get in. A dot or a minus sign is dropped like any other
 *   character, but never silently — 7.5 would read 75 — so "Whole numbers
 *   only." shows under the field. That line does not go after 4 s (the owner's
 *   ruling, 2026-12-06): it stays until the number in the field changes again.
 * - At a bound the button stays focusable (aria-disabled, not disabled) so a
 *   held key or a screen-reader user is not dropped onto the page body; a press
 *   there says why instead of doing nothing.
 * - Arrow keys, Page Up/Down and Home/End on the field, as a spinbutton.
 *
 * The parent owns the value; this owns only the typing draft and the message.
 */
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { asciiDigits } from "@/lib/customTests/format";
import { cn } from "@/lib/utils";

export type NumberFieldProps = {
    value: number;
    min: number;
    max: number;
    onChange: (value: number) => void;
    /** The accessible name: "How many questions", "Minutes", "Questions in Maths". */
    label: string;
    /** Shown after the number: "min". */
    unit?: string;
    /** Said when a number above `max` is clamped: "Only 48 questions — set to 48." */
    overMessage?: string;
    /** Said when a number below `min` is clamped: "You pinned 3, so at least 3." */
    underMessage?: string;
    disabled?: boolean;
    /**
     * Keep the clamp message's line in the layout while no message shows
     * (default), so a message never pushes the page under the thumb. A list of
     * steppers (the section rows) passes false: one row grows by a line while
     * its own message shows, instead of every row carrying an empty 20 px line.
     */
    reserveMessage?: boolean;
    id?: string;
    className?: string;
};

const HOLD_DELAY = 400;
const HOLD_EVERY = 120;
/** How far (px) a finger may drift on − or + and still be a press rather than a scroll. */
const MOVE_SLOP = 10;
const MESSAGE_FOR = 4000;
/** Said when a dot or a minus sign was typed and dropped. */
const WHOLE_ONLY = "Whole numbers only.";
/** A dot (also the Arabic one an Urdu keyboard types) or a minus sign: the start of a number this field cannot hold. */
const NOT_WHOLE = /[.\u066B\u2212-]/;

const NumberField = ({
    value,
    min,
    max: rawMax,
    onChange,
    label,
    unit,
    overMessage,
    underMessage,
    disabled = false,
    reserveMessage = true,
    id,
    className,
}: NumberFieldProps) => {
    // A bank that can draw nothing still leaves a field that holds `min`.
    const max = Math.max(min, rawMax);
    const autoId = useId();
    const fieldId = id ?? autoId;
    const messageId = `${fieldId}-why`;
    const [draft, setDraft] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    /**
     * "Whole numbers only." is showing. Unlike a clamp's reason it has no timer:
     * the number in the field may not be the one she meant (7.5 typed, 75 kept),
     * so it stays until that number changes. `wholeFor` is the number it was
     * kept with; null while she is still typing.
     */
    const [whole, setWhole] = useState(false);
    const wholeFor = useRef<number | null>(null);
    const dropWhole = useCallback(() => {
        wholeFor.current = null;
        setWhole(false);
    }, []);

    const valueRef = useRef(value);
    useEffect(() => {
        valueRef.current = value;
        // Any other number in the field — hers or the page's — ends the line about the one she typed.
        if (wholeFor.current !== null && value !== wholeFor.current) dropWhole();
    }, [value, dropWhole]);
    const boundsRef = useRef({ min, max, onChange, over: overMessage, under: underMessage });
    boundsRef.current = {
        min,
        max,
        onChange,
        over: overMessage ?? `${max} is the most.`,
        under: underMessage ?? `${min} is the least.`,
    };

    const messageTimer = useRef<ReturnType<typeof setTimeout>>();
    const say = useCallback((text: string) => {
        setMessage(text);
        clearTimeout(messageTimer.current);
        messageTimer.current = setTimeout(() => setMessage(null), MESSAGE_FOR);
    }, []);

    /** One step from the latest value; false when a bound stopped it. */
    const stepBy = useCallback(
        (dir: 1 | -1): boolean => {
            const b = boundsRef.current;
            const current = valueRef.current;
            const next = Math.min(b.max, Math.max(b.min, current + dir));
            if (next === current) {
                say(dir > 0 ? b.over : b.under);
                return false;
            }
            // Ahead of the parent's render, so a fast repeat never steps from a stale value.
            valueRef.current = next;
            b.onChange(next);
            return true;
        },
        [say],
    );

    const holdDelay = useRef<ReturnType<typeof setTimeout>>();
    const holdRepeat = useRef<ReturnType<typeof setInterval>>();
    /** A finger on − or + that has not stepped yet: where it went down, and whether the hold already stepped. */
    const press = useRef<{ x: number; y: number; stepped: boolean } | null>(null);
    const stopHold = useCallback(() => {
        clearTimeout(holdDelay.current);
        clearInterval(holdRepeat.current);
        holdDelay.current = undefined;
        holdRepeat.current = undefined;
        press.current = null;
        window.removeEventListener("pointerup", stopHold);
        window.removeEventListener("pointercancel", stopHold);
    }, []);

    useEffect(
        () => () => {
            stopHold();
            clearTimeout(messageTimer.current);
        },
        [stopHold],
    );

    const repeat = (dir: 1 | -1) => {
        holdRepeat.current = setInterval(() => {
            if (!stepBy(dir)) stopHold();
        }, HOLD_EVERY);
    };

    const startHold = (dir: 1 | -1) => (e: ReactPointerEvent<HTMLButtonElement>) => {
        if (disabled) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        stopHold();
        if (e.pointerType !== "mouse") {
            // A finger: nothing yet — this may be a scroll. Step on a still lift, or once held still.
            press.current = { x: e.clientX, y: e.clientY, stepped: false };
            // The button's own pointerup (below) runs first and takes the step; these only end the hold.
            window.addEventListener("pointerup", stopHold);
            window.addEventListener("pointercancel", stopHold);
            holdDelay.current = setTimeout(() => {
                if (!press.current) return;
                press.current.stepped = true;
                if (stepBy(dir)) repeat(dir);
                else clearTimeout(holdDelay.current);
            }, HOLD_DELAY);
            return;
        }
        if (!stepBy(dir)) return;
        window.addEventListener("pointerup", stopHold);
        window.addEventListener("pointercancel", stopHold);
        holdDelay.current = setTimeout(() => repeat(dir), HOLD_DELAY);
    };
    /** A finger that moves is scrolling, not pressing. */
    const movePress = (e: ReactPointerEvent<HTMLButtonElement>) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_SLOP) stopHold();
    };
    /** A finger lifted where it went down, before the hold stepped: one step. */
    const endPress = (dir: 1 | -1) => (e: ReactPointerEvent<HTMLButtonElement>) => {
        const p = press.current;
        stopHold();
        if (p && !p.stepped && !disabled && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= MOVE_SLOP) stepBy(dir);
    };

    const commit = (typed: string | null): number | null => {
        if (typed === null) return null;
        // Nothing typed is not a request for zero: keep the number there was.
        if (typed.trim() === "") {
            if (whole) wholeFor.current = valueRef.current;
            return valueRef.current;
        }
        const n = parseInt(typed, 10);
        const next = Math.min(max, Math.max(min, n));
        if (next !== n) say(n > max ? boundsRef.current.over : boundsRef.current.under);
        if (whole) wholeFor.current = next;
        if (next !== valueRef.current) {
            valueRef.current = next;
            onChange(next);
        }
        return next;
    };

    const atMin = value <= min;
    const atMax = value >= max;
    // A clamp's reason shows over the line for its 4 s; a parent's "" is no reason at all.
    const shown = message || (whole ? WHOLE_ONLY : null);

    const stepButton = (dir: 1 | -1) => {
        const blocked = dir > 0 ? atMax : atMin;
        const Icon = dir > 0 ? Plus : Minus;
        return (
            <button
                type="button"
                aria-label={`${dir > 0 ? "Increase" : "Decrease"} ${label}`}
                aria-controls={fieldId}
                aria-disabled={blocked || undefined}
                disabled={disabled}
                onPointerDown={startHold(dir)}
                onPointerMove={movePress}
                onPointerUp={endPress(dir)}
                onPointerCancel={stopHold}
                onBlur={stopHold}
                // Keyboard and assistive-tech activation arrive as a click with no
                // pointer press before it (detail 0); a pointer press already stepped.
                onClick={(e) => {
                    if (e.detail === 0 && !disabled) stepBy(dir);
                }}
                onContextMenu={(e) => e.preventDefault()}
                className={cn(
                    "flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-xl border border-border bg-card text-foreground transition-colors [touch-action:manipulation]",
                    "[@media(hover:hover)]:hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                    "disabled:cursor-not-allowed disabled:opacity-50",
                    blocked && "text-muted-foreground/50 [@media(hover:hover)]:hover:bg-card",
                )}
            >
                <Icon aria-hidden="true" className="h-5 w-5" />
            </button>
        );
    };

    return (
        <div className={cn("flex flex-col", className)}>
            <div className="flex items-center gap-2">
                {stepButton(-1)}
                <input
                    id={fieldId}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    role="spinbutton"
                    aria-label={label}
                    aria-valuenow={value}
                    aria-valuemin={min}
                    aria-valuemax={max}
                    aria-describedby={shown ? messageId : undefined}
                    disabled={disabled}
                    value={draft ?? String(value)}
                    onFocus={(e) => {
                        setDraft(String(value));
                        e.currentTarget.select();
                    }}
                    // Digits from a Hindi keyboard (२५) count as 25; anything else that is not a digit is dropped.
                    onChange={(e) => {
                        const typed = asciiDigits(e.target.value);
                        const next = typed.replace(/[^0-9]/g, "").slice(0, 4);
                        if (NOT_WHOLE.test(typed)) {
                            wholeFor.current = null;
                            setWhole(true);
                        }
                        // Typing on (the 5 of 7.5) keeps the line; taking digits away or typing over them is her correcting it.
                        else if (whole && !next.startsWith(draft ?? String(value))) dropWhole();
                        setDraft(next);
                    }}
                    onBlur={() => {
                        commit(draft);
                        setDraft(null);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            const next = commit(draft);
                            if (next !== null) setDraft(String(next));
                            return;
                        }
                        if (e.key === "Escape") {
                            setDraft(String(valueRef.current));
                            dropWhole();
                            return;
                        }
                        const jump: Record<string, number> = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
                        let target: number | null = null;
                        if (e.key in jump) target = valueRef.current + jump[e.key];
                        if (e.key === "Home") target = min;
                        if (e.key === "End") target = max;
                        if (target === null) return;
                        e.preventDefault();
                        const next = Math.min(max, Math.max(min, target));
                        // What she typed is replaced by a step from the number there was.
                        dropWhole();
                        setDraft(String(next));
                        if (next !== valueRef.current) {
                            valueRef.current = next;
                            onChange(next);
                        }
                    }}
                    className={cn(
                        "h-12 w-[4.5rem] rounded-xl border border-input bg-background px-2 text-center text-lg font-semibold tabular-nums text-foreground",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        "disabled:cursor-not-allowed disabled:opacity-50",
                    )}
                />
                {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
                {stepButton(1)}
            </div>
            {/* Always in the DOM (a live region must exist before it speaks); reserved in the layout unless the parent asked otherwise. */}
            <p
                id={messageId}
                role="status"
                className={cn("text-xs font-medium leading-5 text-[hsl(38_92%_30%)]", reserveMessage || shown ? "mt-1 min-h-5" : "min-h-0")}
            >
                {shown}
            </p>
        </div>
    );
};

export default NumberField;
