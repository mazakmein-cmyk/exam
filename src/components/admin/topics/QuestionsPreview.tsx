/**
 * The Topics tab's eye buttons — questions shown whole (passage, images, text,
 * options, the answer key) instead of a 240-character sample, and the side
 * sheet they open in.
 *
 *   TopicQuestionList   the questions behind an entry, or one stuck question,
 *                       rendered by QuestionPreviewBody: the creator preview's
 *                       own renderer, so the two cannot drift apart
 *   PreviewSheet        the sheet: a header that says where you are (and
 *                       steps through a list), a scrolling body, a footer for
 *                       the decision
 *
 * One read per target (admin_topic_questions), only when an eye is pressed,
 * kept for five minutes so stepping back and forth costs nothing; the panel
 * forgets them after any write that moves questions. Before the function's
 * migration is pasted, the list says which file to paste and still shows the
 * sample the caller already has.
 */
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronDown, ChevronUp, DatabaseZap, FileQuestion, Languages, Loader2, RefreshCw, Tag, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SheetOverlay, SheetPortal } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { QuestionPreviewBody } from "@/components/QuestionPreviewDialog";
import {
    describeTopicsError,
    fetchTopicQuestions,
    isTopicsBackendMissing,
    TOPIC_PREVIEW_MIGRATION,
    type TopicQuestion,
    type TopicQuestions,
    type TopicQuestionsTarget,
} from "@/lib/adminTopics";
import { Chip, EmptyState, formatCount, Kbd, plural } from "./ui";

/* ── The cache ──────────────────────────────────────────────────────────── */

type Entry = { at: number; promise: Promise<TopicQuestions>; data?: TopicQuestions };
const cache = new Map<string, Entry>();
const TTL_MS = 5 * 60_000;

const keyOf = (t: TopicQuestionsTarget) => ("node" in t ? `node:${t.node}` : `q:${t.questionIds.join(",")}`);

function load(target: TopicQuestionsTarget): Promise<TopicQuestions> {
    const key = keyOf(target);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;
    const entry: Entry = { at: Date.now(), promise: fetchTopicQuestions(target) };
    entry.promise.then(
        (data) => { entry.data = data; },
        () => { if (cache.get(key) === entry) cache.delete(key); },
    );
    cache.set(key, entry);
    return entry.promise;
}

const peek = (key: string | null) => {
    const hit = key ? cache.get(key) : undefined;
    return hit?.data && Date.now() - hit.at < TTL_MS ? hit.data : null;
};

/** Warm the next one while the admin reads this one. Errors surface when it is opened. */
export const prefetchTopicQuestions = (target: TopicQuestionsTarget | null) => {
    if (target) load(target).catch(() => {});
};

/** After a write that moves questions between entries (approve does not; merge and reject do). */
export const forgetTopicQuestions = () => cache.clear();

type Loaded =
    | { status: "loading" }
    | { status: "ready"; data: TopicQuestions }
    | { status: "missing" }
    | { status: "error"; message: string };

function useTopicQuestions(target: TopicQuestionsTarget) {
    const key = keyOf(target);
    const [state, setState] = useState<{ key: string } & Loaded>(() => {
        const data = peek(key);
        return data ? { key, status: "ready", data } : { key, status: "loading" };
    });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let live = true;
        const data = peek(key);
        if (data) {
            setState({ key, status: "ready", data });
            return;
        }
        setState({ key, status: "loading" });
        load(target).then(
            (d) => { if (live) setState({ key, status: "ready", data: d }); },
            (e) => {
                if (!live) return;
                setState(isTopicsBackendMissing(e) ? { key, status: "missing" } : { key, status: "error", message: describeTopicsError(e) });
            },
        );
        return () => { live = false; };
        // The key is the target's identity; the object itself is new every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, attempt]);

    // A render between a target change and the effect must not show the last target's questions.
    const current: Loaded = state.key === key ? state : (peek(key) ? { status: "ready", data: peek(key)! } : { status: "loading" });
    const retry = () => {
        cache.delete(key);
        setAttempt(n => n + 1);
    };
    return { ...current, retry };
}

/* ── The list ───────────────────────────────────────────────────────────── */

/**
 * A paper's category as something to compare with a syllabus exam's name. Loose
 * on purpose (case, spacing, punctuation, a plural s; none = "Others"): it only
 * decides whether to draw the eye, the server decides where a question is filed.
 */
const looseExam = (name: string | null | undefined) => (name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/s$/, "") || "other";

function QuestionCard({ q, showTopic, exam }: { q: TopicQuestion; showTopic: boolean; exam?: string }) {
    // The paper's NAME is whatever its creator typed ("Cat"); its CATEGORY is the
    // exam whose syllabus its questions are filed under. Both are shown, labelled:
    // a paper named after one exam and filed under another reads as a mistake of
    // the tagger's otherwise.
    const category = (q.exam_category ?? "").trim();
    const elsewhere = !!exam && looseExam(category) !== looseExam(exam);
    return (
        <article className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-xs">
            <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border/60 bg-muted/30 px-4 py-2.5">
                <span className="rounded-md bg-foreground/[0.07] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
                    Q{q.q_no}
                </span>
                <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={[q.exam_name, q.section_name].filter(Boolean).join(" · ")}>
                    <span className="font-medium text-foreground/90">{q.exam_name}</span>
                    {q.section_name && <> · {q.section_name}</>}
                </p>
                <div className="flex max-w-full flex-wrap items-center gap-1">
                    {showTopic && q.topic_name && <Chip tone="violet" icon={Tag}>{q.topic_name}</Chip>}
                    {q.versions > 1 && (
                        <Chip icon={Languages} title="Its other language versions carry the same topic and are not shown again">
                            {q.versions} languages
                        </Chip>
                    )}
                    {q.topic_source === "manual" && <Chip title="A person set this topic; the AI never changes it">Set by hand</Chip>}
                    <Chip
                        tone={elsewhere ? "amber" : "neutral"}
                        title={elsewhere
                            ? `This paper's category is ${category || "not set (Others)"}, not ${exam}. Questions are filed only under their own paper's category: if the category was changed after this one was tagged, the tagger moves it there on its next run.`
                            : "The paper's category: the exam whose syllabus its questions are filed under. The paper's name plays no part."}
                    >
                        {category ? `Category: ${category}` : "No category"}
                    </Chip>
                    <Chip tone={q.is_published ? "emerald" : "neutral"}>{q.is_published ? "Published" : "Draft"}</Chip>
                </div>
            </header>
            <div className="px-4 py-4">
                <QuestionPreviewBody question={q} label={`Question ${q.q_no}`} />
            </div>
        </article>
    );
}

function CardSkeleton() {
    return (
        <div className="overflow-hidden rounded-xl border border-border/70 bg-card">
            <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
                <Skeleton className="h-4 w-8" />
                <Skeleton className="h-3 w-40" />
                <Skeleton className="ml-auto h-4 w-14" />
            </div>
            <div className="space-y-2.5 px-4 py-4">
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-11/12" />
                <Skeleton className="h-3.5 w-2/3" />
                <div className="grid gap-2 pt-2 sm:grid-cols-2">
                    {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-9 rounded-lg" />)}
                </div>
            </div>
        </div>
    );
}

export function TopicQuestionList({ target, expected, fallbackSample, showTopic = false, exam }: {
    target: TopicQuestionsTarget;
    /** The syllabus exam the previewed entry belongs to — a question from a paper of another category is marked. */
    exam?: string;
    /** What the caller already knows is there — sizes the skeleton. */
    expected?: number;
    /** Shown when the preview function is not installed yet. */
    fallbackSample?: string | null;
    /** Name each question's topic (a subject's or chapter's preview spans several). */
    showTopic?: boolean;
}) {
    const loaded = useTopicQuestions(target);

    if (loaded.status === "loading") {
        return (
            <div className="space-y-3" aria-busy="true">
                <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading the questions…
                </p>
                {Array.from({ length: Math.min(Math.max(expected ?? 1, 1), 2) }).map((_, i) => <CardSkeleton key={i} />)}
            </div>
        );
    }

    if (loaded.status === "missing") {
        return (
            <div className="space-y-3">
                <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-50/70 p-4 text-sm dark:bg-amber-500/10">
                    <DatabaseZap className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                        <p className="font-medium text-foreground">Question preview is not set up on this database yet</p>
                        <p className="text-muted-foreground">
                            Paste <code className="rounded bg-background/80 px-1 py-0.5 text-xs text-foreground">supabase/migrations/{TOPIC_PREVIEW_MIGRATION}</code> into
                            the SQL editor of the project the app uses (the one in .env). Just pasted it? Give the API a minute, then open this again.
                        </p>
                    </div>
                </div>
                {fallbackSample && (
                    <figure className="rounded-xl border border-border/70 bg-card p-4">
                        <figcaption className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">One question, as text</figcaption>
                        <p className="text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">{fallbackSample}</p>
                    </figure>
                )}
            </div>
        );
    }

    if (loaded.status === "error") {
        return (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm">
                <p className="font-medium text-destructive [overflow-wrap:anywhere]">{loaded.message}</p>
                <Button size="sm" variant="outline" className="h-8 gap-1.5 bg-background" onClick={loaded.retry}>
                    <RefreshCw className="h-3.5 w-3.5" /> Try again
                </Button>
            </div>
        );
    }

    const { data } = loaded;
    if (data.questions.length === 0) {
        return (
            <EmptyState
                icon={FileQuestion}
                title="No questions here yet"
                description="Nothing is tagged with this entry or anything under it — they may have moved since the list was read."
            />
        );
    }
    const more = data.pairs - data.questions.length;
    return (
        <div className="space-y-3">
            {data.pairs < data.total && (
                <p className="text-xs text-muted-foreground">Bilingual twins share one topic and are shown once.</p>
            )}
            {data.questions.map(q => <QuestionCard key={q.id} q={q} showTopic={showTopic} exam={exam} />)}
            {more > 0 && (
                <p className="py-1 text-center text-xs text-muted-foreground">
                    The newest {formatCount(data.questions.length)} of {plural(data.pairs, "question")}.
                </p>
            )}
        </div>
    );
}

/* ── The sheet ──────────────────────────────────────────────────────────── */

/** The longest gap between two clicks that still makes a double-click (the Windows and macOS default). */
export const DOUBLE_CLICK_MS = 500;

/**
 * The second click of a double-click lands where the pointer already is: on
 * whatever is there NOW. When the first click's write lands fast, the list has
 * closed up (or the sheet moved on, or a bar was swapped) under a pointer that
 * did not move, and that second click would approve or retry an entry nobody
 * has read. Pass what the container shows as `key` and spread the result on
 * it: a click is dropped only when it is the second (or later) of a quick
 * series AND what it lands on appeared less than DOUBLE_CLICK_MS ago, and its
 * mousedown with it (focus and caret stay put). Single clicks, keys, and the
 * repeat clicks of someone who thinks a button did not respond still act.
 */
export function useStaleClickGuard(key: string) {
    const shown = useRef({ key, since: 0 });
    // Before paint: nothing new can be clicked before it is on screen.
    useLayoutEffect(() => {
        if (shown.current.key !== key) shown.current = { key, since: Date.now() };
    }, [key]);
    const stale = (e: ReactMouseEvent) => e.detail > 1 && Date.now() - shown.current.since < DOUBLE_CLICK_MS;
    return {
        onMouseDown: (e: ReactMouseEvent) => { if (stale(e)) e.preventDefault(); },
        onClickCapture: (e: ReactMouseEvent) => {
            if (stale(e)) {
                e.preventDefault();
                e.stopPropagation();
            }
        },
    };
}

/**
 * Single-key shortcuts while a sheet is up. Left alone: typing (inputs, the
 * picker's search), anything inside a popover, menu or confirm opened over the
 * sheet (a picker that is still loading holds focus on its own box, not on an
 * input), modified keys, keys something else already handled, and auto-repeat
 * (a held A must not approve the next entry, and the next). `handle` gets the
 * key lower-cased (or "ArrowLeft" etc.) and returns true when it used it. Read
 * through a ref, so it always sees this render.
 *
 * A shortcut may open a field and put the caret in it (R: the name, selected).
 * Held a moment too long, that same key would then auto-repeat INTO the field
 * and type over the name — so its repeats are swallowed until it is let go.
 */
export function useSheetKeys(enabled: boolean, handle: (key: string) => boolean) {
    const ref = useRef(handle);
    ref.current = handle;
    useEffect(() => {
        if (!enabled) return;
        /** The key a shortcut just used, for as long as it stays down — lower-cased: Shift may be let go first. */
        let held: string | null = null;
        const listener = (e: KeyboardEvent) => {
            if (!e.repeat) held = null;
            else if (e.key.toLowerCase() === held) e.preventDefault();
            if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
            const el = e.target instanceof Element ? e.target : null;
            if (el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
            if (el?.closest('[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"], [role="alertdialog"]')) return;
            if (ref.current(e.key.length === 1 ? e.key.toLowerCase() : e.key)) {
                e.preventDefault();
                held = e.key.toLowerCase();
            }
        };
        window.addEventListener("keydown", listener);
        return () => window.removeEventListener("keydown", listener);
    }, [enabled]);
}

/**
 * Which row a stepping sheet shows. It was told to show `wantedId`; when that
 * row leaves the list (decided, retried, tagged together with its twin), the
 * first row AFTER it in the order the list last had takes its place — else the
 * nearest one before it. A remembered position would skip a row whenever an
 * earlier row left in the same write. An id that was never in the list (a
 * "start from the top" marker) lands on the first row. -1: nothing to show.
 */
export function useSheetCursor(ids: string[], open: boolean, wantedId: string | null): number {
    const lastOrder = useRef<string[]>([]);
    let index = wantedId ? ids.indexOf(wantedId) : -1;
    if (index < 0 && open && wantedId && ids.length > 0) {
        const before = lastOrder.current;
        const at = before.indexOf(wantedId);
        const present = new Set(ids);
        const pick = at < 0
            ? ids[0]
            : before.slice(at + 1).find(id => present.has(id)) ?? before.slice(0, at).reverse().find(id => present.has(id)) ?? ids[0];
        index = ids.indexOf(pick);
    }
    useEffect(() => { lastOrder.current = ids; });
    return index;
}

const NavButton = ({ label, shortcut, onClick, children }: { label: string; shortcut: string; onClick?: () => void; children: ReactNode }) => (
    <Tooltip>
        <TooltipTrigger asChild>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={onClick}
                disabled={!onClick}
                aria-label={label}
                aria-keyshortcuts={shortcut}
            >
                {children}
            </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="flex items-center gap-2 px-2 py-1 text-xs">
            {label} <Kbd className="inline-flex">{shortcut}</Kbd>
        </TooltipContent>
    </Tooltip>
);

export function PreviewSheet({ open, onOpenChange, onEscapeKeyDown, eyebrow, title, titleSlot, description, meta, position, contentKey, children, footer }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Radix hears Escape first (capture phase); preventDefault here keeps the sheet open. */
    onEscapeKeyDown?: (event: KeyboardEvent) => void;
    /** The small line above the title: what kind of thing this is. */
    eyebrow?: ReactNode;
    /** Always the accessible title; also the visible one unless titleSlot replaces it. */
    title: string;
    titleSlot?: ReactNode;
    /** Where it lives (the breadcrumb). */
    description?: ReactNode;
    meta?: ReactNode;
    /** "3 of 12" with previous / next, when the sheet steps through a list. */
    position?: { index: number; total: number; onPrev?: () => void; onNext?: () => void };
    /** The body scrolls back to the top when this changes. */
    contentKey?: string;
    children: ReactNode;
    footer?: ReactNode;
}) {
    const bodyRef = useRef<HTMLDivElement>(null);
    /** What had focus when the sheet opened: the sheet has no Radix Trigger to hand it back to. */
    const opener = useRef<HTMLElement | null>(null);
    /** When it opened: the second click of a double-click on whatever opened it lands outside it. */
    const openedAt = useRef(0);
    useEffect(() => {
        bodyRef.current?.scrollTo?.({ top: 0 });
    }, [contentKey]);

    return (
        <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
            <SheetPortal>
                <SheetOverlay className="bg-black/40" />
                <DialogPrimitive.Content
                    {...(description ? {} : { "aria-describedby": undefined })}
                    onEscapeKeyDown={onEscapeKeyDown}
                    // Land on the questions, not on the first header button: arrows and
                    // Space scroll what is being read, and no tooltip pops on open.
                    // Focus has not moved yet here, so this is also where the opener is seen.
                    onOpenAutoFocus={(e) => {
                        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                        openedAt.current = Date.now();
                        e.preventDefault();
                        bodyRef.current?.focus({ preventScroll: true });
                    }}
                    // The tail of the double-click that opened it is not a "click outside to close".
                    onPointerDownOutside={(e) => { if (Date.now() - openedAt.current < DOUBLE_CLICK_MS) e.preventDefault(); }}
                    // Radix would focus the (absent) trigger, dropping keyboard users on <body>.
                    onCloseAutoFocus={(e) => {
                        e.preventDefault();
                        if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
                        opener.current = null;
                    }}
                    className="fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col border-l border-border/70 bg-background shadow-2xl outline-none data-[state=closed]:duration-200 data-[state=open]:duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-xl lg:max-w-2xl"
                >
                    <header className="shrink-0 border-b border-border/60 px-4 pb-4 pt-3 sm:px-6">
                        <div className="flex min-h-8 items-center gap-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-muted-foreground">{eyebrow}</div>
                            <div className="flex shrink-0 items-center gap-0.5">
                                {position && position.total > 0 && (
                                    <>
                                        <span className="mr-1.5 text-xs tabular-nums text-muted-foreground">
                                            {formatCount(position.index + 1)} of {formatCount(position.total)}
                                        </span>
                                        <NavButton label="Previous" shortcut="K" onClick={position.onPrev}><ChevronUp /></NavButton>
                                        <NavButton label="Next" shortcut="J" onClick={position.onNext}><ChevronDown /></NavButton>
                                        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
                                    </>
                                )}
                                <DialogPrimitive.Close asChild>
                                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
                                        <X />
                                    </Button>
                                </DialogPrimitive.Close>
                            </div>
                        </div>
                        {description && (
                            <DialogPrimitive.Description className="mt-2 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                                {description}
                            </DialogPrimitive.Description>
                        )}
                        {titleSlot ? (
                            <>
                                <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
                                <div className="mt-1.5">{titleSlot}</div>
                            </>
                        ) : (
                            <DialogPrimitive.Title className="mt-1 text-xl font-semibold leading-snug tracking-tight text-foreground [overflow-wrap:anywhere]">
                                {title}
                            </DialogPrimitive.Title>
                        )}
                        {meta && <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">{meta}</div>}
                    </header>
                    <div ref={bodyRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/25 px-4 py-4 outline-none sm:px-6 sm:py-5">
                        {children}
                    </div>
                    {footer && (
                        <footer className={cn("shrink-0 border-t border-border/60 bg-background px-4 py-3 sm:px-6")}>
                            {footer}
                        </footer>
                    )}
                </DialogPrimitive.Content>
            </SheetPortal>
        </DialogPrimitive.Root>
    );
}
