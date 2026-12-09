/**
 * StepQuestions — step 2, "Here are your 137 questions" (docs/custom-tests-ux.md 3.7).
 *
 * The body of the step only: the builder page draws the frame, the test bar
 * and the purple button around it. Everything comes from useBuilder(); the
 * list itself is custom_test_questions, 20 a page in the server's stable order,
 * so row 21 is the first row of page 2 on every visit.
 *
 * Three views over the same draft:
 *   All      every question the picks match, with Pin / Remove on each row;
 *   Pinned   the pins in the order they were made (fetched by id, so a pin
 *            the picks no longer cover still shows, labelled as such);
 *   Removed  what will not be drawn, with Put back.
 *
 * Paging keeps the last page up while the next one loads, then scrolls to the
 * top of the list and puts focus on its first row. From a keyboard, ↑/↓ move
 * between rows, Enter opens one, P pins and X removes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { ListSkeleton, Notice, Pager, SlowHint, UndoStub } from "@/components/customTests/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useCtQuestionsByIds, useCtQuestionsPage } from "@/hooks/use-custom-tests";
import { isRefused } from "@/lib/customTests/api";
import { NBSP, fmtInt } from "@/lib/customTests/format";
import type { CtQuestion, CtQuestionPage } from "@/lib/customTests/types";
import { cn } from "@/lib/utils";
import { useBuilder } from "./BuilderProvider";
import QuestionRow from "./QuestionRow";

const PAGE_SIZE = 20;
/** How long "Test size raised to 26 to fit your pins." stays on the row (UX 4.6). */
const NOTE_MS = 4000;

type View = "all" | "pinned" | "removed";

/**
 * The line under the heading (UX 12: "We'll pick 25 at random."): says the step
 * needs nothing, and what each of the row's two buttons is for, in their words.
 */
const PICK_TAIL = "To be sure of a question, tap Always include; to skip one, tap Leave out.";
const PICK_LINE = (n: string) => `We'll pick ${n} at random. ${PICK_TAIL}`;

const PAUSED = "Custom tests are paused right now. Your saved tests and results are safe and will be back.";
const UNEXPECTED = "Something went wrong. Your choices are kept.";

function readView(value: string | null): View | null {
    return value === "all" || value === "pinned" || value === "removed" ? value : null;
}

function prefersReducedMotion(): boolean {
    try {
        return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    } catch {
        return false;
    }
}

/** A page of the list, or null while it has not come (or came back as a refusal). */
function pageOf(data: unknown): CtQuestionPage | null {
    return data && !isRefused(data) ? (data as CtQuestionPage) : null;
}

export function StepQuestions() {
    const b = useBuilder();
    const { draft, derived, scope } = b;
    const { toast } = useToast();
    const [params, setParams] = useSearchParams();
    const location = useLocation();

    // The list on show lives in the URL (?view=pinned|removed): the recipe's
    // "(View)" and "Review pins" open it, a reload keeps it, and choosing a list
    // here replaces the entry rather than stacking history. The entry keeps its
    // state (the step it was opened from), so the bar's ‹ still steps back.
    const view: View = readView(params.get("view")) ?? "all";
    const setView = (next: View) =>
        setParams(
            (prev) => {
                const out = new URLSearchParams(prev);
                if (next === "all") out.delete("view");
                else out.set("view", next);
                return out;
            },
            { replace: true, state: location.state },
        );

    const [page, setPage] = useState(1);
    const [pinPage, setPinPage] = useState(1);
    const [removedPage, setRemovedPage] = useState(1);
    const [openId, setOpenId] = useState<string | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [putAllUndo, setPutAllUndo] = useState(0);
    const noteTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
    // A question's number in the All list, remembered as pages are seen, so the
    // Pinned and Removed views call it by the same number (never by its place
    // in their own list, which would give one question two numbers).
    const allNumbers = useRef(new Map<string, number>());
    const listRef = useRef<HTMLOListElement>(null);
    const listTop = useRef<HTMLDivElement>(null);
    const focusFirst = useRef(false);

    useEffect(() => {
        const timers = noteTimers.current;
        return () => Object.values(timers).forEach(clearTimeout);
    }, []);

    // New picks are a new list: back to its first page.
    const scopeKey = JSON.stringify(scope);
    const lastScopeKey = useRef(scopeKey);
    useEffect(() => {
        if (lastScopeKey.current === scopeKey) return;
        lastScopeKey.current = scopeKey;
        setPage(1);
        setOpenId(null);
    }, [scopeKey]);

    // ── The three lists ──────────────────────────────────────────────────────
    const zero = b.ready && derived.zero;
    const listQuery = useCtQuestionsPage(scope, page, PAGE_SIZE, view === "all" && !zero);
    const list = pageOf(listQuery.data);

    const pinIds = useMemo(() => draft.pins.map((p) => p.id), [draft.pins]);
    const removedIds = useMemo(() => draft.removed.map((r) => r.id), [draft.removed]);
    const pinPages = Math.max(1, Math.ceil(pinIds.length / PAGE_SIZE));
    const removedPages = Math.max(1, Math.ceil(removedIds.length / PAGE_SIZE));
    const pinAt = Math.min(pinPage, pinPages);
    const removedAt = Math.min(removedPage, removedPages);
    // A page of ids is at most 20, well inside the function's 100.
    const pinSlice = useMemo(() => pinIds.slice((pinAt - 1) * PAGE_SIZE, pinAt * PAGE_SIZE), [pinIds, pinAt]);
    const removedSlice = useMemo(
        () => removedIds.slice((removedAt - 1) * PAGE_SIZE, removedAt * PAGE_SIZE),
        [removedIds, removedAt],
    );
    const pinQuery = useCtQuestionsByIds(scope, pinSlice, view === "pinned");
    const removedQuery = useCtQuestionsByIds(scope, removedSlice, view === "removed");

    const active = view === "all" ? listQuery : view === "pinned" ? pinQuery : removedQuery;
    const activeData = pageOf(active.data);
    const refusal = active.data && isRefused(active.data) ? active.data.reason : null;

    const pinned = useMemo(() => new Set(pinIds), [pinIds]);
    const removed = useMemo(() => new Set(removedIds), [removedIds]);
    // Until the tree for these picks is in, "outside" cannot be told apart from "not counted yet".
    const outside = useMemo(() => new Set(b.ready ? derived.pinsOut.map((p) => p.id) : []), [b.ready, derived.pinsOut]);

    // ── After a page change: the top of the list, focus on its first row ────
    useEffect(() => {
        if (!focusFirst.current || !activeData || active.isPlaceholderData) return;
        focusFirst.current = false;
        requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>("[data-row-focus]")?.focus({ preventScroll: true }));
    }, [activeData, active.isPlaceholderData]);

    const turnPage = (set: (p: number) => void) => (p: number) => {
        set(p);
        setOpenId(null);
        focusFirst.current = true;
        listTop.current?.scrollIntoView?.({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    };

    const focusRow = (id: string) =>
        requestAnimationFrame(() =>
            listRef.current?.querySelector<HTMLElement>(`[data-qid="${id}"] [data-row-focus]`)?.focus({ preventScroll: true }),
        );

    // An unpin on the Pinned list (or Put back on Removed) takes the row out of
    // the list, and focus with it — to the page body. Keep it where the student
    // was: on the row that moves up into the place, else the one before it, else
    // the list's own button in the segmented row.
    const refocusAt = useRef<number | null>(null);
    const segmentsRef = useRef<HTMLDivElement>(null);
    const leaveList = (id: string) => {
        const ids = view === "pinned" ? pinSlice : view === "removed" ? removedSlice : null;
        if (ids) refocusAt.current = Math.max(0, ids.indexOf(id));
    };
    useEffect(() => {
        const at = refocusAt.current;
        if (at == null) return;
        const frame = requestAnimationFrame(() => {
            const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-qid] [data-row-focus]") ?? []);
            const left = view === "pinned" ? pinSlice.length : view === "removed" ? removedSlice.length : 0;
            // Rows still on their way (a page that moved): wait for them.
            if (rows.length === 0 && left > 0) return;
            const target = rows[Math.min(at, rows.length - 1)] ?? segmentsRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
            if (!target) return;
            refocusAt.current = null;
            target.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(frame);
    });

    const showNote = useCallback((id: string, text: string) => {
        clearTimeout(noteTimers.current[id]);
        setNotes((all) => ({ ...all, [id]: text }));
        noteTimers.current[id] = setTimeout(() => {
            setNotes((all) => {
                const next = { ...all };
                delete next[id];
                return next;
            });
        }, NOTE_MS);
    }, []);

    // ── What a row does ──────────────────────────────────────────────────────
    const togglePin = (q: CtQuestion) => {
        if (pinned.has(q.id)) {
            if (view === "pinned") leaveList(q.id);
            b.unpin(q.id);
            return;
        }
        const result = b.pin(q);
        if (!result.ok) {
            if (result.message) toast({ description: result.message });
            return;
        }
        if (result.message) showNote(q.id, result.message);
    };

    const toggleRemove = (q: CtQuestion) => {
        if (removed.has(q.id)) {
            if (view === "removed") leaveList(q.id);
            b.putBack(q.id);
            if (view !== "removed") focusRow(q.id);
            return;
        }
        b.remove(q);
        if (openId === q.id) setOpenId(null);
        // The row is now a stub; its Undo is where the thumb (or focus) was.
        if (view === "all") focusRow(q.id);
    };

    const rowsById = useMemo(() => {
        const map = new Map<string, CtQuestion>();
        activeData?.questions.forEach((q) => map.set(q.id, q));
        return map;
    }, [activeData]);

    const onListKeyDown = (e: ReactKeyboardEvent<HTMLOListElement>) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const target = e.target as HTMLElement;
        if (target.closest("input, textarea, select, [contenteditable='true']")) return;
        const rowEl = target.closest<HTMLElement>("[data-qid]");
        if (!rowEl || !listRef.current) return;
        const key = e.key.toLowerCase();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            const rows = Array.from(listRef.current.querySelectorAll<HTMLElement>("[data-qid]"));
            const next = rows[rows.indexOf(rowEl) + (e.key === "ArrowDown" ? 1 : -1)];
            const focusable = next?.querySelector<HTMLElement>("[data-row-focus]");
            if (focusable) {
                e.preventDefault();
                focusable.focus();
                focusable.scrollIntoView?.({ block: "nearest" });
            }
            return;
        }
        if (key !== "p" && key !== "x") return;
        const q = rowsById.get(rowEl.dataset.qid ?? "");
        if (!q) return;
        e.preventDefault();
        if (key === "p") togglePin(q);
        else toggleRemove(q);
    };

    // ── Words ────────────────────────────────────────────────────────────────
    const total: number | null = b.ready ? derived.match : list?.total ?? null;
    const capped = !!list?.capped;
    const outsideCount = outside.size;

    const segments: { value: View; label: string }[] = [
        { value: "all", label: total == null ? "All" : `All ${fmtInt(total)}` },
        { value: "pinned", label: `Always included ${fmtInt(pinIds.length)}` },
        { value: "removed", label: `Left out ${fmtInt(removedIds.length)}` },
    ];

    const showLists = view !== "all" || pinIds.length > 0 || removedIds.length > 0;
    const SEGMENTS = "flex w-full items-stretch gap-1 rounded-xl border border-border/50 bg-muted/50 p-1 sm:w-fit";
    const segmentClass = (on: boolean) =>
        cn(
            // "Always included 2" wraps to two lines on a phone rather than being cut; the count stays with its word.
            "min-h-11 flex-1 rounded-lg px-1.5 py-1 text-[13px] font-medium leading-tight tabular-nums [text-wrap:balance] transition-all duration-200 motion-reduce:transition-none min-[360px]:px-2 min-[360px]:text-sm sm:flex-none sm:whitespace-nowrap sm:px-4",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            on ? "border border-border/60 bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
        );

    const chooseView = (next: View) => {
        setView(next);
        setOpenId(null);
    };

    // ── The list area ────────────────────────────────────────────────────────
    const renderRows = () => {
        if (view === "all") {
            if (!list) return null;
            const first = (list.page - 1) * list.page_size;
            list.questions.forEach((q, i) => allNumbers.current.set(q.id, first + i + 1));
            return list.questions.map((q, i) => (
                <QuestionRow
                    key={q.id}
                    q={q}
                    number={first + i + 1}
                    pinned={pinned.has(q.id)}
                    removed={removed.has(q.id)}
                    open={openId === q.id}
                    note={notes[q.id] ?? null}
                    onOpenChange={(open) => setOpenId(open ? q.id : null)}
                    onPin={() => togglePin(q)}
                    onRemove={() => toggleRemove(q)}
                />
            ));
        }
        const ids = view === "pinned" ? pinSlice : removedSlice;
        const gone = new Set(activeData?.gone ?? []);
        return ids.map((id, i) => {
            const q = rowsById.get(id);
            if (q) {
                return (
                    <QuestionRow
                        key={id}
                        q={q}
                        number={allNumbers.current.get(id) ?? null}
                        mode={view}
                        pinned={pinned.has(id)}
                        removed={removed.has(id)}
                        outside={view === "pinned" && outside.has(id)}
                        open={openId === id}
                        note={notes[id] ?? null}
                        onOpenChange={(open) => setOpenId(open ? id : null)}
                        onPin={() => togglePin(q)}
                        onRemove={() => toggleRemove(q)}
                    />
                );
            }
            if (gone.has(id)) {
                // Its paper was taken down after it was pinned or removed: say so, let it go.
                return (
                    <li key={id} data-qid={id} className="flex min-h-14 items-center gap-2.5 py-2 pl-3 pr-2">
                        <span className="w-6 shrink-0 text-right text-sm font-semibold tabular-nums text-muted-foreground">{allNumbers.current.get(id)}</span>
                        <p className="min-w-0 flex-1 text-sm italic text-muted-foreground [text-wrap:pretty]">This question's paper was removed by its creator.</p>
                        <button
                            type="button"
                            data-row-focus
                            onClick={() => {
                                leaveList(id);
                                if (view === "pinned") b.unpin(id);
                                else b.putBack(id);
                            }}
                            className="inline-flex h-11 shrink-0 items-center rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        >
                            Take off this list
                        </button>
                    </li>
                );
            }
            // Pushed onto this page by an unpin while the new page loads.
            return (
                <li key={id} aria-hidden="true" className="flex gap-3 p-3">
                    <Skeleton className="h-4 w-8 shrink-0" />
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-3 w-2/5" />
                    </div>
                </li>
            );
        });
    };

    const viewEmpty =
        (view === "pinned" && pinIds.length === 0) || (view === "removed" && removedIds.length === 0) || (view === "all" && list?.total === 0);

    let body: ReactNode;
    if (view === "all" && zero) {
        body = (
            <Notice
                tone="amber"
                text={b.zeroNotice.text}
                actions={[
                    ...(b.zeroNotice.canUndo ? [{ label: "Undo that", onClick: b.undo }] : []),
                    { label: "Clear filters", onClick: b.clearFilters },
                ]}
            />
        );
    } else if (refusal) {
        body = <Notice tone={refusal === "not_enabled" ? "amber" : "error"} text={refusal === "not_enabled" ? PAUSED : UNEXPECTED} />;
    } else if (active.error && !activeData) {
        body = <Notice tone="error" text={UNEXPECTED} actions={[{ label: "Try again", onClick: () => void active.refetch() }]} />;
    } else if (viewEmpty) {
        body = (
            <p className="rounded-xl border border-dashed border-border/80 px-4 py-8 text-center text-sm text-muted-foreground">
                {view === "pinned" ? "None yet. Tap Always include on a question you must have." : view === "removed" ? "None left out." : b.zeroNotice.text}
            </p>
        );
    } else if (!activeData || (view === "all" && !b.ready)) {
        // The All list waits for the tree too: until it is in, the test size is
        // counted against nothing, so a Pin would "raise the test to 1" and the
        // size would stay there. A reload or a link straight to step 2 meets this.
        body = (
            <div className="space-y-3">
                <ListSkeleton />
                <SlowHint loading={active.isFetching || !b.ready} onRetry={() => (b.ready ? void active.refetch() : b.retry())} />
            </div>
        );
    } else {
        const pages = view === "all" ? list?.pages ?? 1 : view === "pinned" ? pinPages : removedPages;
        const current = view === "all" ? page : view === "pinned" ? pinAt : removedAt;
        const onPage = turnPage(view === "all" ? setPage : view === "pinned" ? setPinPage : setRemovedPage);
        body = (
            <div className="space-y-4">
                <ol
                    ref={listRef}
                    aria-label="Questions"
                    aria-busy={active.isPlaceholderData || undefined}
                    onKeyDown={onListKeyDown}
                    className={cn(
                        "divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-card transition-opacity duration-150 motion-reduce:transition-none",
                        active.isPlaceholderData && "opacity-60",
                    )}
                >
                    {renderRows()}
                </ol>
                <Pager page={current} pages={pages} onPage={onPage} label="Question pages" />
                <SlowHint loading={active.isPlaceholderData && active.isFetching} onRetry={() => void active.refetch()} />
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="space-y-1.5">
                <h1 tabIndex={-1} data-step-heading className="font-display text-[22px] font-bold leading-7 text-foreground [text-wrap:balance] focus:outline-none">
                    {total == null ? (
                        <>
                            Here are your <span aria-hidden="true" className="inline-block h-5 w-10 animate-pulse rounded-md bg-muted align-middle" /> questions
                        </>
                    ) : total === 1 ? (
                        "Here is your 1 question"
                    ) : (
                        <>
                            Here are your <span className="tabular-nums">{fmtInt(total)}</span> questions
                        </>
                    )}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
                    {capped && list ? (
                        `Showing the first 2,000 of ${fmtInt(list.total)}. Your test still picks from all ${fmtInt(list.total)}.`
                    ) : b.ready ? (
                        `${PICK_LINE(fmtInt(derived.n))}`
                    ) : (
                        // The size is not known before the tree: never "We'll pick 0".
                        <>
                            We'll pick <span aria-hidden="true" className="inline-block h-3.5 w-6 animate-pulse rounded-md bg-muted align-middle" /> at random. {PICK_TAIL}
                        </>
                    )}
                </p>
            </div>

            {outsideCount > 0 && view !== "pinned" && (
                <Notice
                    tone="amber"
                    text={
                        outsideCount === 1
                            ? "1 question you chose to always include is outside your topics. It's still in your test."
                            : `${fmtInt(outsideCount)} questions you chose to always include are outside your topics. They're still in your test.`
                    }
                    actions={[{ label: "See them", onClick: () => chooseView("pinned") }]}
                />
            )}

            {/* The three lists only once there is something in the other two (UX 12 rule 1):
                a student who leaves this step alone never meets "Always included 0". Their
                place is kept from the start (an empty band as tall as the row), so the first
                Always include or Leave out never pushes the list down under the finger (R3):
                the same row, drawn but not shown, not read and not reachable, so its height is
                the real row's at every width. */}
            {showLists ? (
            <div
                ref={segmentsRef}
                role="group"
                aria-label="Show"
                className={SEGMENTS}
            >
                {segments.map((s) => (
                    <button
                        key={s.value}
                        type="button"
                        aria-pressed={view === s.value}
                        onClick={() => chooseView(s.value)}
                        className={segmentClass(view === s.value)}
                    >
                        {s.label.replace(/ (?=[\d,]+$)/, NBSP)}
                    </button>
                ))}
            </div>
            ) : (
            <div aria-hidden="true" data-views-space="" className={cn(SEGMENTS, "invisible")}>
                {segments.map((s) => (
                    <span key={s.value} className={cn(segmentClass(s.value === "all"), "text-center")}>
                        {s.label.replace(/ (?=[\d,]+$)/, NBSP)}
                    </span>
                ))}
            </div>
            )}

            <div ref={listTop} className="scroll-mt-4 space-y-3">
                {view === "pinned" && pinIds.length > 0 && <p className="text-sm text-muted-foreground">These are always in your test.</p>}
                {view === "removed" && removedIds.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-muted-foreground">These won't be in your test.</p>
                        <button
                            type="button"
                            onClick={() => {
                                b.putAllBack();
                                setPutAllUndo((k) => k + 1);
                            }}
                            className="inline-flex h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        >
                            Put all back
                        </button>
                    </div>
                )}
                {view === "removed" && putAllUndo > 0 && draft.lastChange?.label === "Put all back" && (
                    <UndoStub key={putAllUndo} label="Put all back" onUndo={b.undo} onExpire={() => setPutAllUndo(0)} />
                )}
                {body}
            </div>
        </div>
    );
}
