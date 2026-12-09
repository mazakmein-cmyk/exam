/**
 * QuestionRow — one question in step 2's list (docs/custom-tests-ux.md 3.7).
 *
 * Closed, it is for recognising a question: its number in the server's order,
 * a two-line preview with the maths rendered (three lines from 768 px), the
 * topic and the paper it came from, and two 56 × 44 toggles, Pin and Remove.
 * On a phone the preview takes the row's full width and the two toggles sit
 * side by side at the right of the meta line, so a row is about 100 px and
 * five fit a 360 × 740 screen (stacked at the right they made every row
 * 109 px and squeezed the preview); from 768 px they sit at the top right.
 *
 * The number is the question's place in the All list, in every view: the
 * Pinned and Removed lists show the same number the student pinned it under
 * (or none, for a pin made before this visit, rather than a different one).
 * A pinned row carries the purple rail and the word "Pinned"; a removed row
 * becomes a stub with Undo, in place and as tall as the row it replaces, so
 * nothing below it moves and the order never changes under the thumb: a
 * double tap on Leave out must not land on the next row (R3). The stub's Undo
 * comes up where Leave out was, so it ignores a pointer for its first 400 ms
 * (the kit's tap guard); the keyboard is never held back.
 *
 * Tapping the text opens the row where it stands: the question as the runner
 * will draw it (passage folded away, options listed — a CtQuestion carries no
 * key, so none can show), its full topic path, the paper and its number, and
 * the 50/50 pair "Always include" / "Leave out".
 *
 * Focus: opening moves focus into the opened question so a screen reader
 * starts reading it; closing hands focus back to the row's text button.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { ChevronUp, MinusCircle, Pin, Undo2 } from "lucide-react";
import { QuestionBody, useTapGuard } from "@/components/customTests/kit";
import { renderMathInText } from "@/lib/renderMath";
import { buildQuestionPreview, previewFallbackLabel } from "@/lib/questionPreview.js";
import { cn } from "@/lib/utils";
import type { CtQuestion } from "@/lib/customTests/types";

export type QuestionRowMode = "all" | "pinned" | "removed";

export type QuestionRowProps = {
    q: CtQuestion;
    /** Its place in the All list (the server's order); null when not known (a pin from an earlier visit). */
    number: number | null;
    pinned: boolean;
    removed: boolean;
    open: boolean;
    /** "all": Pin and Remove; "pinned": Unpin; "removed": Put back. */
    mode?: QuestionRowMode;
    /** A pin the picks no longer cover (the Pinned view says so). */
    outside?: boolean;
    /** What the last pin on this row changed: "Test size raised to 26 to fit your pins." */
    note?: string | null;
    onOpenChange: (open: boolean) => void;
    /** Pin, or unpin a pinned row. */
    onPin: () => void;
    /** Remove, or put a removed row back. */
    onRemove: () => void;
};

/** The deepest approved name: what the row calls the question's topic. */
function topicLabel(q: Pick<CtQuestion, "topic">): string | null {
    return q.topic?.topic ?? q.topic?.chapter ?? q.topic?.subject ?? null;
}

const NB = String.fromCharCode(0xa0);

/** "MTS 2024 · Q 31" — the paper and the question's own number in it; "· Q 31" never splits from the paper. */
function sourceLabel(q: Pick<CtQuestion, "source">): string {
    // A paper's own number stays with its name: "SSC MTS Paper 1" never ends a line on "Paper" with "1" below.
    const name = (q.source?.name ?? "").replace(/ (\d[\d-]*)$/, `${NB}$1`);
    return q.source?.number != null ? `${name}${NB}·${NB}Q${NB}${q.source.number}` : name;
}

// On a phone the word sits under the icon, on two short lines ("Always / include"), in a 60 px column.
const ACTION =
    "flex min-h-11 w-[3.75rem] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-center text-[11px] font-semibold leading-[1.15] transition-colors duration-150 motion-reduce:transition-none " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 " +
    "md:w-auto md:min-w-[88px] md:flex-row md:gap-1.5 md:px-3 md:text-xs";

const WIDE_ACTION =
    "inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

const QuestionRow = ({
    q,
    number,
    pinned,
    removed,
    open,
    mode = "all",
    outside = false,
    note = null,
    onOpenChange,
    onPin,
    onRemove,
}: QuestionRowProps) => {
    const textButton = useRef<HTMLButtonElement>(null);
    const region = useRef<HTMLDivElement>(null);
    const wasOpen = useRef(open);
    const item = useRef<HTMLLIElement>(null);
    // The closed row's height, kept by its stub (an opened row's stub is a closed row's height, not a page).
    const rowHeight = useRef(0);
    useLayoutEffect(() => {
        if (!removed && !open && item.current) rowHeight.current = item.current.offsetHeight;
    });
    const undoGuard = useTapGuard(removed);

    useEffect(() => {
        if (open && !wasOpen.current) region.current?.focus({ preventScroll: true });
        // Closed from outside (another row opened, a page change): focus went with the
        // opened view, so the row's own button takes it rather than the page body.
        if (!open && wasOpen.current && (!document.activeElement || document.activeElement === document.body)) {
            textButton.current?.focus({ preventScroll: true });
        }
        wasOpen.current = open;
    }, [open]);

    const topic = topicLabel(q);
    const source = sourceLabel(q);
    const called = number != null ? `question ${number}` : "this question";
    const NUMBER = "w-6 shrink-0 text-right text-sm font-semibold tabular-nums text-muted-foreground";

    // The stub stays where the row was, so the numbering below never shifts.
    if (removed && mode === "all") {
        return (
            <li
                ref={item}
                data-qid={q.id}
                style={rowHeight.current > 32 ? { minHeight: rowHeight.current } : undefined}
                className="flex min-h-8 items-center gap-2.5 bg-muted/40 pl-3 pr-1 text-[13px] text-muted-foreground animate-in fade-in-0 duration-200 motion-reduce:animate-none"
            >
                <span className="w-6 shrink-0 text-right text-xs tabular-nums">{number}</span>
                <span className="min-w-0 flex-1 truncate">{topic ? `Left out · ${topic}` : "Left out"}</span>
                {/* A 44 px target in a 32 px stub: the button overhangs the stub by 6 px each side, invisibly. */}
                <button
                    type="button"
                    data-row-focus
                    {...undoGuard}
                    onClick={onRemove}
                    aria-label={`Undo leaving out ${called}`}
                    className="relative -my-1.5 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-3 text-[13px] font-semibold text-[#5B2FE3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 [@media(hover:hover)]:hover:bg-[#6C3EF4]/10"
                >
                    <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />
                    Undo
                </button>
            </li>
        );
    }

    const preview = buildQuestionPreview(q.text);
    const path = [q.topic?.subject, q.topic?.chapter, q.topic?.topic].filter(Boolean).join(" › ");

    const meta = (
        // On a phone the meta line is at least 44 px tall and leaves room on its right for the two toggles.
        <span className={cn("mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground md:mt-1 md:min-h-0 md:pr-0", mode === "removed" ? "min-h-11 pr-[6rem]" : mode === "all" ? "min-h-11 pr-[8rem]" : "min-h-11 pr-[4.5rem]")}>
            {/* One run of text, the dot held to the words on both sides: a line never starts or ends on a lone "·". */}
            <span>{topic ? `${topic}${NB}·${NB}${source}` : source}</span>
            {mode === "pinned" && outside && (
                <span className="ml-0.5 rounded-full bg-[hsl(38_92%_95%)] px-2 py-0.5 text-[11px] font-semibold text-[hsl(38_92%_30%)]">
                    Outside your topics — still in your test
                </span>
            )}
        </span>
    );

    const pinButton = (
        <button
            type="button"
            aria-pressed={pinned}
            aria-label={`Always include ${called}`}
            onClick={onPin}
            className={cn(
                ACTION,
                pinned ? "bg-[#6C3EF4]/10 text-[#5B2FE3] [@media(hover:hover)]:hover:bg-[#6C3EF4]/15" : "text-muted-foreground [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground",
            )}
        >
            <Pin aria-hidden="true" className={cn("h-4 w-4 transition-[fill] duration-150 motion-reduce:transition-none", pinned && "fill-current")} />
            {pinned ? "Always included" : "Always include"}
        </button>
    );

    const removeButton = (
        <button
            type="button"
            aria-pressed={removed}
            aria-label={`Leave out ${called}`}
            onClick={onRemove}
            className={cn(ACTION, "text-muted-foreground [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground")}
        >
            <MinusCircle aria-hidden="true" className="h-4 w-4" />
            Leave out
        </button>
    );

    // Phone: at the right of the meta line (absolute, over the room the meta leaves). From 768: top right.
    const sideActions =
        mode === "all" ? (
            <div className="absolute bottom-1.5 right-2 flex gap-1 md:static md:shrink-0 md:items-start md:gap-2">
                {pinButton}
                {removeButton}
            </div>
        ) : mode === "pinned" ? (
            // The same toggle as on the All list (UX 12 rule 2): tapping "Always included" again lets it be picked at random.
            <div className="absolute bottom-1.5 right-2 flex md:static md:shrink-0 md:items-start">{pinButton}</div>
        ) : (
            <div className="absolute bottom-1.5 right-2 flex md:static md:shrink-0 md:items-start">
                <button
                    type="button"
                    onClick={onRemove}
                    aria-label={`Put back ${called}`}
                    className={cn(WIDE_ACTION, "border-border bg-card px-3 text-foreground hover:bg-muted")}
                >
                    Put back
                </button>
            </div>
        );

    const noteLine = note && (
        <p role="status" className="px-3 pb-2 pl-[2.875rem] text-xs font-medium text-[hsl(38_92%_30%)]">
            {note}
        </p>
    );

    return (
        <li
            ref={item}
            data-qid={q.id}
            className={cn(
                "relative bg-card before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[#6C3EF4] before:transition-opacity before:duration-150 before:content-[''] motion-reduce:before:transition-none",
                pinned ? "before:opacity-100" : "before:opacity-0",
            )}
        >
            {open ? (
                <div
                    ref={region}
                    role="group"
                    tabIndex={-1}
                    data-row-focus
                    aria-label={number != null ? `Question ${number}` : "Question"}
                    className="flex gap-2.5 p-3 focus:outline-none animate-in fade-in-0 duration-150 motion-reduce:animate-none"
                >
                    <span className={cn(NUMBER, "pt-0.5")}>{number}</span>
                    <div className="min-w-0 flex-1 space-y-3">
                        <QuestionBody question={q} passage="collapsed" showOptions />
                        <div className="space-y-1 text-xs text-muted-foreground">
                            {path && <p>{path}</p>}
                            <p>
                                From {sourceLabel({ source: q.source ? { ...q.source, number: null } : q.source })}
                                {q.source?.number != null && ` · Q ${q.source.number}`}
                            </p>
                        </div>
                        {/* Side by side only where "Always include" fits on one line. */}
                        <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                            <button
                                type="button"
                                aria-pressed={pinned}
                                onClick={onPin}
                                className={cn(
                                    WIDE_ACTION,
                                    pinned
                                        ? "border-[#6C3EF4] bg-[#6C3EF4]/10 text-[#5B2FE3]"
                                        : "border-border bg-card text-foreground hover:bg-muted",
                                )}
                            >
                                <Pin aria-hidden="true" className={cn("h-4 w-4", pinned && "fill-current")} />
                                {pinned ? "Always included" : "Always include"}
                            </button>
                            <button
                                type="button"
                                aria-pressed={removed}
                                onClick={onRemove}
                                className={cn(WIDE_ACTION, "border-border bg-card text-foreground hover:bg-muted")}
                            >
                                <MinusCircle aria-hidden="true" className="h-4 w-4" />
                                Leave out
                            </button>
                        </div>
                        {note && (
                            <p role="status" className="text-xs font-medium text-[hsl(38_92%_30%)]">
                                {note}
                            </p>
                        )}
                        <div className="flex justify-end">
                            <button
                                type="button"
                                aria-expanded="true"
                                onClick={() => {
                                    onOpenChange(false);
                                    // The row re-renders closed; its text button takes focus back.
                                    requestAnimationFrame(() => textButton.current?.focus({ preventScroll: true }));
                                }}
                                className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[#5B2FE3] transition-colors hover:bg-[#6C3EF4]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                Close
                                <ChevronUp aria-hidden="true" className="h-4 w-4" />
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
                <>
                    <div className="relative flex gap-2 py-1.5 pl-3 pr-2 md:py-2">
                        <button
                            ref={textButton}
                            type="button"
                            data-row-focus
                            aria-expanded="false"
                            onClick={() => onOpenChange(true)}
                            className="flex min-h-11 min-w-0 flex-1 gap-2.5 rounded-lg py-0.5 text-left md:py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                        >
                            <span className={cn(NUMBER, "pt-px")}>{number}</span>
                            <span className="min-w-0 flex-1">
                                <span
                                    className={cn(
                                        "line-clamp-2 break-words text-sm leading-snug text-foreground md:line-clamp-3 [&_.katex-display]:m-0 [&_.katex-display]:inline",
                                        preview.isEmpty && "italic text-muted-foreground",
                                    )}
                                    dangerouslySetInnerHTML={{
                                        __html: renderMathInText(preview.isEmpty ? previewFallbackLabel(preview) : preview.text),
                                    }}
                                />
                                {meta}
                            </span>
                        </button>
                        {sideActions}
                    </div>
                    {noteLine}
                </>
            )}
        </li>
    );
};

export default QuestionRow;
