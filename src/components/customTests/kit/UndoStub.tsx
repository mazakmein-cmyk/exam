/**
 * UndoStub — what is left in place of a thing just removed: a 32 px line
 * "Removed Year 2024 · Undo" that goes away on its own (UX 3.7, 3.8, 4.2).
 *
 * The clock stops while the stub is hovered or anything in it has focus, and
 * resumes with what was left — a student reaching for Undo, or a screen-reader
 * user who has just tabbed onto it, must never watch it vanish under them.
 * A thin bar drains along the bottom so the time-out is visible, not a
 * surprise; it is the house's .live-undo-drain (compositor-only, and held full
 * under reduced motion).
 *
 * The stub is gone (renders nothing) once Undo is pressed or the time runs out;
 * the owner drops it from its list in onExpire / onUndo.
 *
 * The stub often appears where the finger just was (a double tap on "Put all
 * back", on Remove, on a choice): Undo carries the kit's tap guard (R3), so
 * the second tap of that double tap does not undo what the first one did.
 * The keyboard and a screen reader are never held back.
 */
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useTapGuard } from "./useTapGuard";

export type UndoStubProps = {
    /** "Removed Year 2024", "Cleared your picks", "Removed · Analogy". */
    label: string;
    onUndo: () => void;
    /** Called once when the time runs out without Undo. */
    onExpire?: () => void;
    /** Milliseconds; 6 s in the spec. */
    ttl?: number;
    undoLabel?: string;
    /**
     * Let a long sentence wrap onto a second line instead of being cut with
     * "…" (the sections editor's "Section 1 had nothing left and was removed"
     * at 320 px). The stub then grows; Undo stays a 44 px target on its right.
     */
    wrap?: boolean;
    /**
     * The sentence is a live region of its own (default). A screen that keeps
     * one live region for all its changes (the sections editor) passes false
     * and says the sentence there: a region created already holding its words
     * is often not read.
     */
    announce?: boolean;
    className?: string;
};

const UndoStub = ({ label, onUndo, onExpire, ttl = 6000, undoLabel = "Undo", wrap = false, announce = true, className }: UndoStubProps) => {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const [done, setDone] = useState(false);
    const remaining = useRef(ttl);
    // The latest callback without restarting the clock when a parent passes a new arrow each render.
    const onExpireRef = useRef(onExpire);
    onExpireRef.current = onExpire;

    const paused = hovered || focused;
    // Re-armed for each new sentence: a stub that replaces another is a new thing under the finger.
    const guard = useTapGuard(label);

    useEffect(() => {
        if (done || paused) return;
        const startedAt = Date.now();
        const timer = setTimeout(() => {
            setDone(true);
            onExpireRef.current?.();
        }, Math.max(0, remaining.current));
        return () => {
            clearTimeout(timer);
            // Paused (or unmounted): bank what is left for the next run.
            remaining.current -= Date.now() - startedAt;
        };
    }, [paused, done]);

    if (done) return null;

    return (
        <div
            className={cn(
                // No overflow-hidden here: it clipped Undo's 44 px target to the 32 px stub.
                "relative flex items-center justify-between gap-3 rounded-lg bg-muted/70 pl-3 pr-1 text-[13px] text-muted-foreground",
                wrap ? "min-h-8 py-1.5" : "h-8",
                className,
            )}
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
            }}
            data-paused={paused ? "true" : "false"}
        >
            <span data-stub-text="" role={announce ? "status" : undefined} className={wrap ? "min-w-0 break-words leading-snug [text-wrap:pretty]" : "min-w-0 truncate"}>
                {label}
            </span>
            <button
                type="button"
                {...guard}
                onClick={() => {
                    setDone(true);
                    onUndo();
                }}
                // The button is a 44 px target (it reaches 6 px past the 32 px stub
                // above and below, drawing nothing there); the visible 28 px pill is
                // the span inside it, so the stub keeps its height.
                className="group relative z-10 -my-1.5 flex h-11 min-w-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none"
            >
                <span className="flex h-7 items-center rounded-md px-3 text-[13px] font-semibold text-[#5B2FE3] transition-colors group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-1 [@media(hover:hover)]:group-hover:bg-[#6C3EF4]/10">
                    {undoLabel}
                </span>
            </button>
            {/* The drain bar is clipped to the stub's corners by its own wrapper. */}
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
                <span
                    className="live-undo-drain absolute bottom-0 left-0 h-0.5 bg-[#6C3EF4]/40"
                    style={{ animationDuration: `${ttl}ms`, animationPlayState: paused ? "paused" : "running" }}
                />
            </span>
        </div>
    );
};

export default UndoStub;
