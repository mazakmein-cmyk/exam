/**
 * Needs attention — questions the tagger failed on five times or more, and
 * questions with nothing to classify ("empty"). The tagger keeps retrying on
 * its own (24 h backoff); from here the admin can see the question whole (the
 * eye), set the topic by hand (the shared SyllabusTopicPicker over that
 * exam's tree), retry one, or retry all. The sheet steps through the list:
 * after Set topic or Retry the next stuck question takes the screen.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, Eye, FileX2, ImageIcon, LifeBuoy, Loader2, RefreshCw, RotateCcw, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SyllabusTopicPicker } from "@/components/topics/SyllabusTopicPicker";
import { buildTopicIndex } from "@/lib/questionTopicTree.js";
import type { TopicIndex } from "@/lib/questionTopics";
import {
    adminSetQuestionTopic,
    describeTopicsError,
    fetchNeedsAttention,
    fetchSyllabusTree,
    retryTopicQuestions,
    type NeedsAttentionRow,
} from "@/lib/adminTopics";
import { PreviewSheet, TopicQuestionList, useSheetCursor, useSheetKeys, useStaleClickGuard } from "./QuestionsPreview";
import { EmptyState, formatCount, InlineError, Kbd, ListSkeleton, Panel, PanelHeader, plural, SegmentedControl, tidySample, timeUntil } from "./ui";

const SNIPPET_CUT = 200;
/** One read of the list. Dealing with it row by row never reads the next batch: "Check for more" does. */
const BATCH = 100;
const isEmptyRow = (row: NeedsAttentionRow) => (row.last_error ?? "").startsWith("empty:");

function SetTopicButton({ row, loadIndex, onDone, size = "sm" }: {
    row: NeedsAttentionRow;
    loadIndex: (rootId: string) => Promise<TopicIndex>;
    /** The questions the write tagged: this one and its bilingual twins. */
    onDone: (questionIds: string[]) => void;
    size?: "sm" | "lg";
}) {
    const [open, setOpen] = useState(false);
    const [index, setIndex] = useState<TopicIndex | null>(null);
    const [saving, setSaving] = useState(false);
    const contentRef = useRef<HTMLDivElement>(null);
    const cls = size === "lg" ? "h-10 gap-2 px-4" : "h-8 gap-1.5 rounded-lg px-3";

    // The popover places focus as it opens. While the syllabus loads there is
    // nothing to focus but the popover itself, and the picker arriving later
    // would leave it there (typing searched nothing), so hand it the search box.
    useEffect(() => {
        if (open && index) contentRef.current?.querySelector<HTMLInputElement>("input[cmdk-input]")?.focus();
    }, [open, index]);

    const openPicker = async (next: boolean) => {
        setOpen(next);
        if (!next || index || !row.root_id) return;
        try {
            setIndex(await loadIndex(row.root_id));
        } catch (e) {
            toast.error(describeTopicsError(e));
            setOpen(false);
        }
    };

    const choose = async (topicId: string) => {
        setOpen(false);
        setSaving(true);
        try {
            const result = await adminSetQuestionTopic(row.question_id, topicId);
            toast.success("Topic set");
            const ids = Array.isArray(result?.question_ids) ? result.question_ids.map(String) : [];
            onDone(ids.includes(row.question_id) ? ids : [row.question_id, ...ids]);
        } catch (e) {
            toast.error(describeTopicsError(e));
        } finally {
            setSaving(false);
        }
    };

    if (!row.root_id) {
        return (
            <Button size="sm" variant="outline" className={`${cls} bg-background`} disabled title="This exam has no syllabus yet — add or load one first.">
                <Tags /> Set topic
            </Button>
        );
    }
    return (
        <Popover open={open} onOpenChange={openPicker} modal={true}>
            <PopoverTrigger asChild>
                <Button size="sm" variant={size === "lg" ? "default" : "outline"} className={size === "lg" ? cls : `${cls} bg-background hover:bg-muted hover:text-foreground`} disabled={saving}>
                    {saving ? <Loader2 className="animate-spin" /> : <Tags />} Set topic
                </Button>
            </PopoverTrigger>
            <PopoverContent ref={contentRef} align={size === "lg" ? "end" : "start"} sideOffset={6} className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
                {index ? (
                    <SyllabusTopicPicker index={index} value={null} onSelect={choose} emptyText="This exam's syllabus has no topics yet." />
                ) : (
                    <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading the syllabus…
                    </div>
                )}
            </PopoverContent>
        </Popover>
    );
}

/** Why it is here, in words. Errors are shown whole — they are what a fix starts from. */
const Reason = ({ row }: { row: NeedsAttentionRow }) => isEmptyRow(row) ? (
    <span className="inline-flex items-start gap-1.5 text-amber-700 dark:text-amber-400" title={row.last_error ?? undefined}>
        <FileX2 className="mt-px h-3.5 w-3.5 shrink-0" /> No text or image to classify — fill it in, or set a topic by hand
    </span>
) : (
    <span className="inline-flex items-start gap-1.5 text-rose-600 [overflow-wrap:anywhere]">
        <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" /> {row.last_error || "No error recorded"}
    </span>
);

type Kind = "all" | "failed" | "empty";

export default function NeedsAttention({ onChanged }: { onChanged: () => void }) {
    const [rows, setRows] = useState<NeedsAttentionRow[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [kind, setKind] = useState<Kind>("all");
    const [sheet, setSheet] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
    const indexes = useRef(new Map<string, Promise<TopicIndex>>());

    const load = async () => {
        try {
            setRows(await fetchNeedsAttention(BATCH));
            setError(null);
        } catch (e) {
            setError(describeTopicsError(e));
            setRows([]);
        }
    };

    useEffect(() => { load(); }, []);

    const loadIndex = (rootId: string) => {
        let p = indexes.current.get(rootId);
        if (!p) {
            p = fetchSyllabusTree(rootId).then(tree => buildTopicIndex(tree.nodes.filter(n => n.level >= 2)) as TopicIndex);
            p.catch(() => indexes.current.delete(rootId));
            indexes.current.set(rootId, p);
        }
        return p;
    };

    const drop = (ids: string[]) => {
        setRows(prev => (prev ?? []).filter(r => !ids.includes(r.question_id)));
        onChanged();
    };

    const [checking, setChecking] = useState(false);
    /** The batch is dealt with: read the list again. An open sheet starts at the top of what arrived. */
    const checkForMore = async () => {
        setChecking(true);
        try {
            await load();
            onChanged();
            setSheet(s => (s.open ? { open: true, id: "\u0000" } : s));
        } finally {
            setChecking(false);
        }
    };
    const checkForMoreButton = (small: boolean) => (
        <Button
            variant="outline"
            size={small ? "sm" : "default"}
            className={small ? "h-8 gap-1.5 bg-background hover:bg-muted hover:text-foreground" : "gap-1.5"}
            onClick={checkForMore}
            disabled={checking}
        >
            {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Check for more
        </Button>
    );

    const retry = async (row: NeedsAttentionRow | null) => {
        setBusy(row ? row.question_id : "*");
        try {
            const n = await retryTopicQuestions(row ? [row.question_id] : null);
            if (row && n < 1) {
                // Nothing to reset: its queue row is gone (tagged meanwhile, e.g. with its twin).
                toast.success("No longer stuck — the list has been refreshed");
                await load();
                onChanged();
                return;
            }
            toast.success(row ? "Queued to try again now" : `${formatCount(n)} ${n === 1 ? "question" : "questions"} queued to try again now`);
            if (row) drop([row.question_id]); else { await load(); onChanged(); }
        } catch (e) {
            toast.error(describeTopicsError(e));
        } finally {
            setBusy(null);
        }
    };

    const all = useMemo(() => rows ?? [], [rows]);
    const emptyCount = all.filter(isEmptyRow).length;
    const failedCount = all.length - emptyCount;
    // The reason filter stays as chosen even once its last row is dealt with; the list says so.
    const visible = useMemo(
        () => all.filter(r => kind === "all" || (kind === "empty") === isEmptyRow(r)),
        [all, kind],
    );
    const hiddenElsewhere = all.length - visible.length;

    // ── The sheet (same stepping rule as the review queue) ──────────────
    // By identity: Set topic also removes the question's twins, which may sit above it.
    const visibleIds = useMemo(() => visible.map(r => r.question_id), [visible]);
    const activeIndex = useSheetCursor(visibleIds, sheet.open, sheet.id);
    const active = activeIndex >= 0 ? visible[activeIndex] : null;

    useEffect(() => {
        if (sheet.open && (active?.question_id ?? null) !== sheet.id) setSheet(s => ({ ...s, id: active?.question_id ?? null }));
    }, [active, sheet.open, sheet.id]);

    // A Retry that comes back fast puts the next question's Retry under the pointer
    // (the sheet moves on, the list closes up), and closing the sheet uncovers the
    // list: not for the double-click's second click.
    const ignoreStaleClick = useStaleClickGuard(active?.question_id ?? "");
    const ignoreStaleListClick = useStaleClickGuard(`${sheet.open}\n${visibleIds.join("\n")}`);

    const openSheet = (row: NeedsAttentionRow) => setSheet({ open: true, id: row.question_id });
    const step = (delta: number) => {
        const next = visible[activeIndex + delta];
        if (next) setSheet(s => ({ ...s, id: next.question_id }));
    };
    const showAll = () => {
        // Any id that is not a row: the cursor lands on the first row once the filter clears.
        if (sheet.open) setSheet({ open: true, id: "\u0000" });
        setKind("all");
    };
    useSheetKeys(sheet.open, (key) => {
        if (!active) return false;
        if (key === "j" || key === "ArrowRight") { step(1); return true; }
        if (key === "k" || key === "ArrowLeft") { step(-1); return true; }
        if (key === "r" && !busy) { retry(active); return true; }
        return false;
    });

    const where = (row: NeedsAttentionRow) => [row.exam_category, row.section_name].filter(Boolean).join(" · ");

    return (
        <Panel className="overflow-hidden">
            <PanelHeader
                icon={LifeBuoy}
                tone="rose"
                title="Needs attention"
                count={all.length}
                description={<>Questions the AI could not tag after five tries, and questions with no text or image. They keep retrying daily on their own. Loads {BATCH} at a time.</>}
                actions={all.length > 0 && (
                    <Button size="sm" variant="outline" className="h-9 gap-1.5 bg-background hover:bg-muted hover:text-foreground" onClick={() => retry(null)} disabled={busy !== null}>
                        {busy === "*" ? <Loader2 className="animate-spin" /> : <RotateCcw />}
                        Retry all
                    </Button>
                )}
            />
            {((failedCount > 0 && emptyCount > 0) || kind !== "all") && (
                <div className="border-b border-border/60 bg-muted/20 px-4 py-3 sm:px-5">
                    <SegmentedControl<Kind>
                        value={kind}
                        onChange={setKind}
                        label="Filter by reason"
                        options={[
                            { value: "all", label: "All", count: all.length },
                            { value: "failed", label: "Failed", count: failedCount, tone: "rose" },
                            { value: "empty", label: "Nothing to classify", count: emptyCount, tone: "amber" },
                        ]}
                    />
                </div>
            )}
            {error && <div className="p-4"><InlineError>{error}</InlineError></div>}
            {rows === null ? <ListSkeleton rows={4} /> : all.length === 0 && !error ? (
                <EmptyState icon={CircleCheck} tone="emerald" title="Nothing stuck" description="Every question is tagged or on its way." action={checkForMoreButton(true)} />
            ) : visible.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                    <p className="text-sm text-muted-foreground">Nothing left for this reason — {plural(hiddenElsewhere, "question")} still {hiddenElsewhere === 1 ? "needs" : "need"} attention.</p>
                    <Button size="sm" variant="outline" className="h-8 bg-background hover:bg-muted hover:text-foreground" onClick={showAll}>Show all</Button>
                </div>
            ) : (
                <ul {...ignoreStaleListClick} className="divide-y divide-border/60">
                    {visible.map(row => (
                        <li key={row.question_id} className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-muted/30 sm:px-5 lg:flex-row lg:items-start lg:gap-6">
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <button
                                        type="button"
                                        onClick={() => openSheet(row)}
                                        className="rounded-sm text-left text-[15px] font-semibold leading-snug text-foreground decoration-muted-foreground/40 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [overflow-wrap:anywhere]"
                                    >
                                        {row.exam_name}
                                    </button>
                                    {row.q_no != null && (
                                        <span className="rounded-md bg-foreground/[0.07] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">Q{row.q_no}</span>
                                    )}
                                </div>
                                {where(row) && <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{where(row)}</p>}
                                <p className="mt-2.5 line-clamp-2 border-l-2 border-rose-300/80 pl-3 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere] dark:border-rose-500/40">
                                    {row.has_image && <ImageIcon className="mr-1 inline h-3.5 w-3.5 align-text-bottom" aria-label="Has an image" />}
                                    {tidySample(row.snippet, SNIPPET_CUT) || <em>No text</em>}
                                </p>
                                <p className="mt-2.5 flex flex-wrap items-start gap-x-3 gap-y-1 text-xs">
                                    <Reason row={row} />
                                    <span className="text-muted-foreground">{plural(row.attempts, "try", "tries")}</span>
                                    {row.next_attempt_at && <span className="text-muted-foreground">next try {timeUntil(row.next_attempt_at)}</span>}
                                </p>
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                    onClick={() => openSheet(row)}
                                    aria-label={`See question ${row.q_no ?? ""} of ${row.exam_name} whole`}
                                >
                                    <Eye /> <span className="hidden sm:inline">Preview</span>
                                </Button>
                                <SetTopicButton row={row} loadIndex={loadIndex} onDone={drop} />
                                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-lg bg-background px-3 hover:bg-muted hover:text-foreground" onClick={() => retry(row)} disabled={busy !== null}>
                                    {busy === row.question_id ? <Loader2 className="animate-spin" /> : <RotateCcw />} Retry
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            <PreviewSheet
                open={sheet.open}
                onOpenChange={(open) => { if (!open) setSheet(s => ({ ...s, open: false })); }}
                title={active ? `${active.exam_name}${active.q_no != null ? ` · Q${active.q_no}` : ""}` : "Needs attention"}
                contentKey={active?.question_id}
                eyebrow={active ? (
                    <>
                        <LifeBuoy className="h-3.5 w-3.5 text-rose-500" />
                        <span className="uppercase tracking-wide">Needs attention</span>
                    </>
                ) : undefined}
                description={active && where(active) ? where(active) : undefined}
                position={active ? {
                    index: activeIndex,
                    total: visible.length,
                    onPrev: activeIndex > 0 ? () => step(-1) : undefined,
                    onNext: activeIndex < visible.length - 1 ? () => step(1) : undefined,
                } : undefined}
                meta={active ? (
                    <>
                        <Reason row={active} />
                        <span className="text-border">•</span>
                        <span>{plural(active.attempts, "try", "tries")}</span>
                    </>
                ) : undefined}
                footer={active ? (
                    <div {...ignoreStaleClick} className="flex items-center justify-end gap-2">
                        <Button
                            variant="outline"
                            className="h-10 gap-2 bg-background px-3 hover:bg-muted hover:text-foreground"
                            onClick={() => retry(active)}
                            disabled={busy !== null}
                            aria-keyshortcuts="R"
                        >
                            {busy === active.question_id ? <Loader2 className="animate-spin" /> : <RotateCcw />}
                            Retry
                            <Kbd>R</Kbd>
                        </Button>
                        <SetTopicButton key={active.question_id} row={active} loadIndex={loadIndex} onDone={drop} size="lg" />
                    </div>
                ) : undefined}
            >
                {active ? (
                    <TopicQuestionList key={active.question_id} target={{ questionIds: [active.question_id] }} expected={1} fallbackSample={active.snippet} />
                ) : (
                    <EmptyState
                        icon={CircleCheck}
                        tone="emerald"
                        title={hiddenElsewhere > 0 ? "Nothing left for this reason" : "Nothing left here"}
                        description={hiddenElsewhere > 0
                            ? `${plural(hiddenElsewhere, "question")} still ${hiddenElsewhere === 1 ? "needs" : "need"} attention outside this filter.`
                            : "Every question in this list has been dealt with."}
                        action={
                            <div className="flex gap-2">
                                {hiddenElsewhere === 0 && checkForMoreButton(false)}
                                {hiddenElsewhere > 0 && <Button variant="outline" onClick={showAll}>Show all</Button>}
                                <Button onClick={() => setSheet(s => ({ ...s, open: false }))}>Done</Button>
                            </div>
                        }
                    />
                )}
            </PreviewSheet>
        </Panel>
    );
}
