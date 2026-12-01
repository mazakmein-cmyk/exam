/**
 * New from AI — syllabus entries the tagger created (review_status
 * 'pending'). They are live already: questions use them. Per entry: approve,
 * rename (also approves), merge into an existing entry of the same level and
 * exam, or reject (its questions go back to the AI and the entry is deleted).
 *
 * Two ways through it:
 *
 *   The list     grouped by exam, in syllabus order so near-duplicates sit
 *                next to each other; every decision one click away; a
 *                selection for approving many at once.
 *   The sheet    the eye, the entry's name, or "Start review": the entry's
 *                questions shown whole, the same four decisions on single
 *                keys (A R M X, J/K to step), and after each decision the
 *                next entry — a queue is worked through without the mouse.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, CornerDownLeft, Eye, FileX2, GitMerge, Inbox, ListChecks, Loader2, PartyPopper, Pencil, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    approveSyllabusNodes,
    describeTopicsError,
    fetchPendingNodes,
    fetchSyllabusTree,
    mergeSyllabusNodes,
    rejectSyllabusNode,
    renameSyllabusNode,
    type PendingNode,
} from "@/lib/adminTopics";
import { buildTreeMaps, mergeOptions, NodeChoiceDialog, type NodeOption } from "./NodePicker";
import { forgetTopicQuestions, prefetchTopicQuestions, PreviewSheet, TopicQuestionList, useSheetCursor, useSheetKeys, useStaleClickGuard } from "./QuestionsPreview";
import { junkBucketPart } from "./junkBucket";
import {
    Chip,
    ConfirmDialog,
    EmptyState,
    formatCount,
    IconAction,
    InlineError,
    Kbd,
    LEVEL_LABEL,
    LevelBadge,
    ListSkeleton,
    Panel,
    PanelHeader,
    plural,
    SearchInput,
    SegmentedControl,
    SelectBox,
    tidySample,
    timeAgo,
} from "./ui";

/**
 * A row of the queue. `order` is its path's names as the list was READ: what
 * the queue is sorted and searched by. A rename changes the names shown
 * (`path`), never these — the queue must not reshuffle, or lose rows from a
 * search, under an admin who is half-way through it. The next read re-sorts.
 */
type QueueRow = PendingNode & { order: string[] };
const asQueueRow = (row: PendingNode): QueueRow => ({ ...row, order: row.path.map(p => p.name) });

/** Exam, then subject, chapter, topic — a chapter sorts just before its own topics. */
const bySyllabus = (a: QueueRow, b: QueueRow) => {
    const n = Math.min(a.order.length, b.order.length);
    for (let i = 0; i < n; i++) {
        const c = a.order[i].localeCompare(b.order[i], undefined, { numeric: true, sensitivity: "base" });
        if (c) return c;
    }
    return a.order.length - b.order.length || a.id.localeCompare(b.id);
};

/** The names between the exam and the entry: "Reasoning › Arrangements". */
const trailOf = (row: PendingNode) => row.path.slice(1, -1).map(p => p.name).join(" › ");

const SAMPLE_CUT = 240;
/** One read of the queue. Working through it never reads the next batch: "Check for more" does. */
const BATCH = 200;

type Renaming = { id: string; name: string; where: "row" | "sheet" };


export default function ReviewQueue({ onChanged }: { onChanged: () => void }) {
    const [rows, setRows] = useState<QueueRow[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    /** Entries with a write in flight ("*" = the bulk approve). A set: the sheet lets the admin move on before a write lands. */
    const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
    /** Entries whose reject or merge is in flight: whatever waits under them goes (or moves) with them when it lands. */
    const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
    const [renaming, setRenaming] = useState<Renaming | null>(null);
    const [rejectTarget, setRejectTarget] = useState<PendingNode | null>(null);
    const [mergeTarget, setMergeTarget] = useState<PendingNode | null>(null);
    const [mergeOpts, setMergeOpts] = useState<NodeOption[] | null>(null);
    const [query, setQuery] = useState("");
    /** The exam filter. Kept, even once that exam has nothing left — it never changes under the admin. */
    const [examSel, setExamSel] = useState<{ id: string; name: string } | null>(null);
    const [selected, setSelected] = useState<Set<string>>(() => new Set());
    const [sheet, setSheet] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
    const isBusy = (id: string) => busy.has(id) || busy.has("*");
    /** Under an entry that is leaving: about to drop out of the list, so nothing to decide or to step onto. */
    const goesWithParent = (row: PendingNode) => row.path.some(p => p.id !== row.id && leaving.has(p.id));
    const rowBusy = (row: PendingNode) => isBusy(row.id) || goesWithParent(row);

    const load = async () => {
        try {
            setRows((await fetchPendingNodes(BATCH)).map(asQueueRow));
            setError(null);
        } catch (e) {
            setError(describeTopicsError(e));
            setRows([]);
        }
    };

    useEffect(() => { load(); }, []);

    const drop = (ids: string[]) => {
        setRows(prev => (prev ?? []).filter(r => !ids.includes(r.id)));
        onChanged();
    };
    /** Reject deletes the whole subtree: its pending descendants are rows too. */
    const dropSubtree = (id: string) => {
        setRows(prev => (prev ?? []).filter(r => !r.path.some(p => p.id === id)));
        forgetTopicQuestions();
        onChanged();
    };
    /** The server did something the list cannot replay (merge moved children, an entry was gone): re-read it. */
    const reloadAll = async () => {
        forgetTopicQuestions();
        await load();
        onChanged();
    };
    const [checking, setChecking] = useState(false);
    /** The batch is worked through: read the queue again. An open sheet starts at the top of what arrived. */
    const checkForMore = async () => {
        setChecking(true);
        try {
            await reloadAll();
            setSheet(s => (s.open ? { open: true, id: "\u0000" } : s));
        } finally {
            setChecking(false);
        }
    };
    const checkForMoreButton = (small: boolean) => (
        <Button
            variant="outline"
            size={small ? "sm" : "default"}
            className={cn("gap-1.5", small && "h-8 bg-background hover:bg-muted hover:text-foreground")}
            onClick={checkForMore}
            disabled={checking}
        >
            {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Check for more
        </Button>
    );

    const act = async (id: string, fn: () => Promise<void>) => {
        setBusy(prev => new Set(prev).add(id));
        try {
            await fn();
        } catch (e) {
            toast.error(describeTopicsError(e));
        } finally {
            setBusy(prev => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
        }
    };
    /** A write that takes the entry's subtree with it (reject, merge). */
    const actOnSubtree = (id: string, fn: () => Promise<void>) => {
        setLeaving(prev => new Set(prev).add(id));
        return act(id, fn).finally(() => setLeaving(prev => {
            const next = new Set(prev);
            next.delete(id);
            return next;
        }));
    };

    const approve = (row: PendingNode) => act(row.id, async () => {
        const n = await approveSyllabusNodes([row.id]);
        if (n < 1) {
            toast.error(`“${row.name}” is no longer waiting for review — the list has been refreshed`);
            await reloadAll();
            return;
        }
        toast.success(`“${row.name}” approved`);
        drop([row.id]);
    });

    const approveMany = (ids: string[]) => act("*", async () => {
        const n = await approveSyllabusNodes(ids);
        setSelected(new Set());
        if (n < 1) {
            toast.error("Nothing was approved — those entries were already reviewed. The list has been refreshed");
            await reloadAll();
            return;
        }
        toast.success(`${plural(n, "entry", "entries")} approved`);
        if (n < ids.length) await reloadAll(); else drop(ids);
    });

    /** Renamed, and so approved: it leaves the list, and the entries still waiting under it are filed under its new name. */
    const dropRenamed = (id: string, name: string) => {
        setRows(prev => (prev ?? [])
            .filter(r => r.id !== id)
            .map(r => (r.path.some(p => p.id === id) ? { ...r, path: r.path.map(p => (p.id === id ? { ...p, name } : p)) } : r)));
        onChanged();
    };

    const saveRename = (row: PendingNode) => {
        const typed = renaming?.name.trim() ?? "";
        if (!typed) return;
        act(row.id, async () => {
            // The server tidies a name (spaces collapsed): show the one it stored.
            const name = (await renameSyllabusNode(row.id, typed))?.name || typed;
            toast.success(`Renamed to “${name}” and approved`);
            // Only this entry's field: the admin may have moved on and be typing another name by now.
            setRenaming(cur => (cur?.id === row.id ? null : cur));
            // A parent's preview names its topics: the old name must not linger there.
            forgetTopicQuestions();
            dropRenamed(row.id, name);
        });
    };

    const reject = (row: PendingNode) => actOnSubtree(row.id, async () => {
        const { requeued } = await rejectSyllabusNode(row.id);
        toast.success(`“${row.name}” rejected — ${formatCount(requeued)} ${requeued === 1 ? "question goes" : "questions go"} back to the AI`);
        dropSubtree(row.id);
        // Its pending parents counted its questions; re-read them so their counts and
        // their own reject confirm say what is left.
        void load();
    });

    /** The row whose merge dialog is open — a slow tree for another row is dropped. */
    const mergeFor = useRef<string | null>(null);
    const openMerge = async (row: PendingNode) => {
        mergeFor.current = row.id;
        setMergeTarget(row);
        setMergeOpts(null);
        try {
            const maps = buildTreeMaps(await fetchSyllabusTree(row.root_id));
            if (mergeFor.current !== row.id) return;
            setMergeOpts(mergeOptions(maps, row));
        } catch (e) {
            if (mergeFor.current !== row.id) return;
            toast.error(describeTopicsError(e));
            setMergeTarget(null);
        }
    };
    const closeMerge = () => {
        mergeFor.current = null;
        setMergeTarget(null);
    };

    const merge = (row: PendingNode, intoId: string) => actOnSubtree(row.id, async () => {
        const into = mergeOpts?.find(o => o.id === intoId);
        const r = await mergeSyllabusNodes(row.id, intoId);
        toast.success(`Merged into “${into?.label ?? "the entry"}” — ${plural(r?.moved_questions ?? 0, "question")} moved`);
        closeMerge();
        // Its children were folded into the target or moved under it.
        await reloadAll();
    });

    // ── What is shown ───────────────────────────────────────────────────
    const all = useMemo(() => rows ?? [], [rows]);
    const exams = useMemo(() => {
        const byRoot = new Map<string, { id: string; name: string; count: number }>();
        for (const r of all) {
            const e = byRoot.get(r.root_id) ?? { id: r.root_id, name: r.path[0]?.name ?? "—", count: 0 };
            e.count += 1;
            byRoot.set(r.root_id, e);
        }
        return [...byRoot.values()].sort((a, b) => a.name.localeCompare(b.name));
    }, [all]);
    const examId = examSel?.id ?? "all";
    // The chosen exam stays on offer after its last entry is decided, so the filter never moves by itself.
    const examOptions = examSel && !exams.some(e => e.id === examSel.id) ? [...exams, { ...examSel, count: 0 }] : exams;

    const visible = useMemo(() => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        return all
            .filter(r => examId === "all" || r.root_id === examId)
            .filter(r => {
                if (words.length === 0) return true;
                const hay = `${r.order.join(" ")} ${r.path.map(p => p.name).join(" ")} ${r.sample ?? ""}`.toLowerCase();
                return words.every(w => hay.includes(w));
            })
            .sort(bySyllabus);
    }, [all, examId, query]);

    const groups = useMemo(() => {
        const out: { id: string; name: string; rows: PendingNode[] }[] = [];
        for (const r of visible) {
            const last = out[out.length - 1];
            if (last && last.id === r.root_id) last.rows.push(r);
            else out.push({ id: r.root_id, name: r.path[0]?.name ?? "—", rows: [r] });
        }
        return out;
    }, [visible]);

    // A selection never outlives its rows, and a new filter starts a new one.
    useEffect(() => {
        setSelected(prev => {
            const live = new Set(all.map(r => r.id));
            const next = new Set([...prev].filter(id => live.has(id)));
            return next.size === prev.size ? prev : next;
        });
    }, [all]);
    useEffect(() => { setSelected(new Set()); }, [examId, query]);

    const toggle = (ids: string[], on: boolean) => setSelected(prev => {
        const next = new Set(prev);
        for (const id of ids) {
            if (on) next.add(id); else next.delete(id);
        }
        return next;
    });
    const selectedRows = visible.filter(r => selected.has(r.id));
    const allChecked = visible.length > 0 && selectedRows.length === visible.length;
    /** The not-a-question bucket's entries (three per exam) — safe to approve, pointless to reject. */
    const bucketRows = visible.filter(r => junkBucketPart(r.path));

    // ── The sheet ───────────────────────────────────────────────────────
    const visibleIds = useMemo(() => visible.map(r => r.id), [visible]);
    const activeIndex = useSheetCursor(visibleIds, sheet.open, sheet.id);
    const active = activeIndex >= 0 ? visible[activeIndex] : null;

    // The entry on screen left the list (decided here, or with its parent): follow the cursor.
    useEffect(() => {
        if (sheet.open && (active?.id ?? null) !== sheet.id) setSheet(s => ({ ...s, id: active?.id ?? null }));
    }, [active, sheet.open, sheet.id]);

    // Warm the next entry's questions while this one is read.
    useEffect(() => {
        if (sheet.open && activeIndex >= 0 && visible[activeIndex + 1]) prefetchTopicQuestions({ node: visible[activeIndex + 1].id });
    }, [sheet.open, activeIndex, visible]);

    const openSheet = (row: PendingNode) => {
        setRenaming(null);
        setSheet({ open: true, id: row.id });
    };
    const closeSheet = () => {
        setSheet(s => ({ ...s, open: false }));
        if (renaming?.where === "sheet") setRenaming(null);
    };
    /**
     * Where J/K land from the entry on screen (-1: nowhere). Not on an entry
     * going with its parent: when the parent's write lands it vanishes, and the
     * sheet would jump to some other entry unannounced — under the next A or X.
     */
    const landing = (delta: number) => {
        let i = activeIndex + delta;
        while (visible[i] && goesWithParent(visible[i])) i += delta;
        return visible[i] ? i : -1;
    };
    const step = (delta: number) => {
        const i = landing(delta);
        if (i < 0) return;
        if (renaming?.where === "sheet") setRenaming(null);
        setSheet(s => ({ ...s, id: visible[i].id }));
    };

    // Single-key decisions while the sheet is up — not while a rename, a merge
    // picker or the reject confirm is open on top of it. Stepping is always
    // allowed (move on while a write lands); deciding waits for the entry's own.
    useSheetKeys(sheet.open, (key) => {
        if (!active || renaming || mergeTarget || rejectTarget) return false;
        if (key === "j" || key === "ArrowRight") { step(1); return true; }
        if (key === "k" || key === "ArrowLeft") { step(-1); return true; }
        if (rowBusy(active)) return false;
        switch (key) {
            case "a": approve(active); return true;
            case "r": setRenaming({ id: active.id, name: active.name, where: "sheet" }); return true;
            case "m": openMerge(active); return true;
            case "x": case "Delete": setRejectTarget(active); return true;
            default: return false;
        }
    });

    const sheetRenaming = renaming?.where === "sheet" && active && renaming.id === active.id ? renaming : null;
    const activeBusy = !!active && rowBusy(active);

    // What the sheet's footer offers changes under a pointer that has not moved:
    // the rename bar takes the place of Rename, and once a decision lands the next
    // entry's buttons are where the last one's were. The second click of a
    // double-click that began on what WAS there must not act on what is there
    // now — not cancel or save a rename just opened, not approve the entry that
    // took the place of the one decided — nor move the caret.
    const ignoreStaleClick = useStaleClickGuard(`${sheetRenaming ? "rename" : "decide"}:${active?.id ?? ""}`);
    // The list changes under the pointer too: a decision lands and the next row's
    // Approve is where the last one's was, or the sheet or a dialog over it closes
    // (a confirm's Reject sits right above some row's buttons).
    const overList = sheet.open || !!rejectTarget || !!mergeTarget;
    const ignoreStaleListClick = useStaleClickGuard(`${overList}\n${visibleIds.join("\n")}`);
    const hiddenElsewhere = all.length - visible.length;

    // ── Render ──────────────────────────────────────────────────────────
    const renameForm = (row: PendingNode, where: Renaming["where"]) => (
        <form
            id={`rename-${where}`}
            className={cn("flex gap-2", where === "row" ? "flex-col sm:flex-row" : "items-center")}
            onSubmit={(e) => { e.preventDefault(); saveRename(row); }}
        >
            <Input
                autoFocus
                value={renaming?.name ?? ""}
                maxLength={120}
                onChange={(e) => setRenaming({ id: row.id, name: e.target.value, where })}
                onKeyDown={(e) => {
                    if (e.key === "Escape" && where === "row") setRenaming(null);
                    // Enter held on the Rename button keeps arriving here once the field is open: that is not "save".
                    if (e.key === "Enter" && e.repeat) e.preventDefault();
                }}
                onFocus={(e) => e.currentTarget.select()}
                aria-label={`New name for ${row.name}`}
                className={cn("bg-background", where === "sheet" ? "h-11 text-lg font-semibold" : "h-9")}
            />
            {where === "row" && (
                <div className="flex gap-2">
                    <Button type="submit" size="sm" className="h-9" disabled={isBusy(row.id) || !renaming?.name.trim()}>Save</Button>
                    <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setRenaming(null)}>Cancel</Button>
                </div>
            )}
        </form>
    );

    const renderRow = (row: PendingNode) => {
        const blocked = rowBusy(row);
        // On its way out (its own reject or merge, or its parent's): dimmed, nothing to open or decide.
        const fading = leaving.has(row.id) || goesWithParent(row);
        const editing = renaming?.where === "row" && renaming.id === row.id;
        const isSelected = selected.has(row.id);
        const trail = trailOf(row);
        const sample = tidySample(row.sample, SAMPLE_CUT);
        const bucket = junkBucketPart(row.path);
        return (
            <li
                key={row.id}
                aria-busy={fading || undefined}
                className={cn("flex gap-3 px-4 py-4 transition sm:px-5", isSelected ? "bg-primary/[0.04]" : "hover:bg-muted/30", fading && "opacity-50")}
            >
                <SelectBox checked={isSelected} onChange={(on) => toggle([row.id], on)} label={`Select ${row.name}`} className="mt-1" />
                <div className="flex min-w-0 flex-1 flex-col gap-3 lg:flex-row lg:items-start lg:gap-6">
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <button
                                type="button"
                                onClick={() => openSheet(row)}
                                disabled={fading}
                                className="rounded-sm text-left text-[15px] font-semibold leading-snug text-foreground decoration-muted-foreground/40 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none [overflow-wrap:anywhere]"
                            >
                                {row.name}
                            </button>
                            <LevelBadge level={row.level} />
                            {bucket && <Chip icon={FileX2}>Not-a-question bucket</Chip>}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                            {trail && <>{trail}<span className="mx-1.5 text-border">•</span></>}
                            <span className="whitespace-nowrap" title={new Date(row.created_at).toLocaleString("en-IN")}>added {timeAgo(row.created_at)}</span>
                        </p>
                        {bucket && (
                            <p className="mt-1.5 text-xs text-foreground/75">
                                Where the tagger files text that is not a real question. Approve it, then fix or delete those questions in their exams.
                            </p>
                        )}
                        {sample && (
                            <p className="mt-2.5 line-clamp-2 border-l-2 border-amber-300/80 pl-3 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere] dark:border-amber-500/40">
                                {sample}
                            </p>
                        )}
                        {editing && <div className="mt-3">{renameForm(row, "row")}</div>}
                    </div>
                    {!editing && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                onClick={() => openSheet(row)}
                                disabled={fading}
                                aria-label={`Preview the ${plural(row.questions, "question")} under ${row.name}`}
                            >
                                <Eye />
                                <span className="tabular-nums">{formatCount(row.questions)}</span>
                                <span className="hidden sm:inline">{row.questions === 1 ? "question" : "questions"}</span>
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1.5 rounded-lg border-emerald-600/25 bg-background px-3 text-emerald-700 hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
                                onClick={() => approve(row)}
                                disabled={blocked}
                            >
                                {busy.has(row.id) ? <Loader2 className="animate-spin" /> : <Check />}
                                Approve
                            </Button>
                            <IconAction label="Rename" icon={Pencil} onClick={() => setRenaming({ id: row.id, name: row.name, where: "row" })} disabled={blocked} />
                            <IconAction label="Merge into…" icon={GitMerge} onClick={() => openMerge(row)} disabled={blocked} />
                            <IconAction label="Reject" icon={Trash2} danger onClick={() => setRejectTarget(row)} disabled={blocked} />
                        </div>
                    )}
                </div>
            </li>
        );
    };

    return (
        <Panel className="overflow-hidden">
            <PanelHeader
                icon={Sparkles}
                tone="amber"
                title="New from AI"
                count={all.length}
                description={<>Entries the tagger added because nothing in the syllabus fitted. They are already in use — approve, rename, merge or reject each one. Loads the oldest {BATCH} at a time.</>}
                actions={visible.length > 0 && (
                    <Button size="sm" className="h-9 gap-1.5" onClick={() => openSheet(visible[0])}>
                        <ListChecks /> Start review
                    </Button>
                )}
            />

            {all.length > 0 && (
                <div className="border-b border-border/60 bg-muted/20 px-4 py-3 sm:px-5">
                    <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
                        <SearchInput value={query} onChange={setQuery} placeholder="Search new entries and their questions" />
                        {examOptions.length > 1 && (
                            <div className="-mx-4 min-w-0 overflow-x-auto px-4 sm:mx-0 sm:px-0 xl:max-w-[60%]">
                                <SegmentedControl<string>
                                    value={examId}
                                    onChange={(id) => setExamSel(id === "all" ? null : { id, name: examOptions.find(e => e.id === id)?.name ?? "" })}
                                    label="Filter by exam"
                                    options={[{ value: "all", label: "All exams", count: all.length }, ...examOptions.map(e => ({ value: e.id, label: e.name, count: e.count }))]}
                                />
                            </div>
                        )}
                    </div>
                </div>
            )}

            {error && <div className="p-4"><InlineError>{error}</InlineError></div>}
            {rows === null ? <ListSkeleton rows={4} /> : all.length === 0 && !error ? (
                <EmptyState icon={Inbox} tone="emerald" title="Nothing to review" description="When the AI adds a subject, chapter or topic, it shows up here." action={checkForMoreButton(true)} />
            ) : visible.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                    <p className="text-sm text-muted-foreground">
                        {query.trim()
                            ? <>Nothing new matches “{query.trim()}”{examSel ? <> in {examSel.name}</> : null}.</>
                            : <>Nothing left to review in {examSel?.name ?? "this view"}.</>}
                    </p>
                    <Button size="sm" variant="outline" className="h-8 bg-background hover:bg-muted hover:text-foreground" onClick={() => { setQuery(""); setExamSel(null); }}>
                        Show everything
                    </Button>
                </div>
            ) : (
                <div {...ignoreStaleListClick}>
                    {bucketRows.length > 0 && (
                        <div className="flex flex-col gap-2 border-b border-border/60 bg-muted/30 px-4 py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
                            <FileX2 className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
                            <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
                                <span className="font-medium text-foreground">{plural(bucketRows.length, "entry", "entries")}</span>{" "}
                                {bucketRows.length === 1 ? "is" : "are"} the bucket the tagger files non-questions into (text like “asdsa”) —
                                one subject, chapter and topic per exam. Approving is safe; a reject only sends those questions back to be filed here again.
                            </p>
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-8 shrink-0 gap-1.5 self-start bg-background hover:bg-muted hover:text-foreground sm:self-center"
                                onClick={() => approveMany(bucketRows.map(r => r.id))}
                                disabled={busy.size > 0}
                            >
                                <Check /> Approve the bucket
                            </Button>
                        </div>
                    )}
                    {groups.map(g => {
                        const ids = g.rows.map(r => r.id);
                        const picked = ids.filter(id => selected.has(id)).length;
                        return (
                            <section key={g.id} aria-label={g.name}>
                                <div className="flex items-center gap-3 border-b border-border/60 bg-muted/40 px-4 py-2 sm:px-5">
                                    <SelectBox
                                        checked={picked === 0 ? false : picked === ids.length ? true : "indeterminate"}
                                        onChange={(on) => toggle(ids, on)}
                                        label={`Select every new entry in ${g.name}`}
                                    />
                                    <h3 className="min-w-0 truncate text-xs font-semibold uppercase tracking-wide text-foreground/80">{g.name}</h3>
                                    <span className="text-xs tabular-nums text-muted-foreground">{formatCount(g.rows.length)} new</span>
                                </div>
                                <ul className="divide-y divide-border/60 border-b border-border/60 last:border-b-0">
                                    {g.rows.map(renderRow)}
                                </ul>
                            </section>
                        );
                    })}
                </div>
            )}

            {/* Selection: approve many at once. Reject stays one at a time, behind its confirm. */}
            {selectedRows.length > 0 && !sheet.open && (
                <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
                    <div
                        role="region"
                        aria-label="Selected entries"
                        className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-border/70 bg-background/95 p-1.5 pl-2 shadow-xl backdrop-blur animate-in fade-in-0 slide-in-from-bottom-3"
                    >
                        <SelectBox
                            checked={allChecked ? true : "indeterminate"}
                            onChange={(on) => setSelected(on ? new Set(visible.map(r => r.id)) : new Set())}
                            label="Select every entry shown"
                            className="ml-1.5"
                        />
                        <span className="px-2 text-sm font-medium tabular-nums text-foreground">{formatCount(selectedRows.length)} selected</span>
                        <Button
                            size="sm"
                            className="h-9 gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-white hover:bg-emerald-700"
                            onClick={() => approveMany(selectedRows.map(r => r.id))}
                            disabled={busy.size > 0}
                        >
                            {busy.has("*") ? <Loader2 className="animate-spin" /> : <Check />}
                            Approve {formatCount(selectedRows.length)}
                        </Button>
                        <Button size="sm" variant="ghost" className="h-9 rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => setSelected(new Set())}>
                            Clear
                        </Button>
                    </div>
                </div>
            )}

            <PreviewSheet
                open={sheet.open}
                onOpenChange={(open) => { if (!open) closeSheet(); }}
                onEscapeKeyDown={(e) => {
                    // Esc leaves the rename, not the sheet.
                    if (sheetRenaming) { e.preventDefault(); setRenaming(null); }
                }}
                title={active ? active.name : "New from AI"}
                contentKey={active?.id}
                eyebrow={active ? (
                    <>
                        <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                        <span className="uppercase tracking-wide">New {LEVEL_LABEL[active.level]?.toLowerCase() ?? "entry"}</span>
                    </>
                ) : undefined}
                description={active ? active.path.slice(0, -1).map(p => p.name).join(" › ") : undefined}
                position={active ? {
                    index: activeIndex,
                    total: visible.length,
                    onPrev: landing(-1) >= 0 ? () => step(-1) : undefined,
                    onNext: landing(1) >= 0 ? () => step(1) : undefined,
                } : undefined}
                titleSlot={sheetRenaming && active ? renameForm(active, "sheet") : undefined}
                meta={active ? (
                    <>
                        {junkBucketPart(active.path) && <Chip icon={FileX2}>Not-a-question bucket — approve it</Chip>}
                        <span className="font-medium text-foreground/80">{plural(active.questions, "question")} tagged</span>
                        <span className="text-border">•</span>
                        <span title={new Date(active.created_at).toLocaleString("en-IN")}>added {timeAgo(active.created_at)}</span>
                    </>
                ) : undefined}
                // The two bars are keyed apart on purpose. Un-keyed, React keeps the DOM
                // nodes: the Rename button being pressed BECOMES "Save and approve"
                // (type=submit) before its click has finished, and the browser then
                // submits the form with that same click — the old name saved and
                // approved the moment Rename is pressed.
                footer={!active ? undefined : sheetRenaming ? (
                    <div key="rename" {...ignoreStaleClick} className="flex items-center justify-between gap-2">
                        <p className="hidden text-xs text-muted-foreground sm:block">The old name is kept as a spelling of the new one. Saving also approves.</p>
                        <div className="ml-auto flex gap-2">
                            <Button type="button" variant="ghost" className="h-10" onClick={() => setRenaming(null)}>Cancel</Button>
                            <Button type="submit" form="rename-sheet" className="h-10 gap-2" disabled={activeBusy || !sheetRenaming.name.trim()}>
                                {activeBusy ? <Loader2 className="animate-spin" /> : <CornerDownLeft />}
                                Save and approve
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div key="decide" {...ignoreStaleClick} className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="ghost"
                            className="h-10 gap-2 px-3 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10"
                            onClick={() => setRejectTarget(active)}
                            disabled={activeBusy}
                            aria-keyshortcuts="X"
                        >
                            <Trash2 />
                            <span className="sr-only sm:not-sr-only">Reject</span>
                            <Kbd className="border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10">X</Kbd>
                        </Button>
                        <div className="ml-auto flex items-center gap-2">
                            <Button type="button" variant="outline" className="h-10 gap-2 bg-background px-3 hover:bg-muted hover:text-foreground" onClick={() => openMerge(active)} disabled={activeBusy} aria-keyshortcuts="M">
                                <GitMerge />
                                <span className="sr-only sm:not-sr-only">Merge into…</span>
                                <Kbd>M</Kbd>
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                className="h-10 gap-2 bg-background px-3 hover:bg-muted hover:text-foreground"
                                onClick={() => setRenaming({ id: active.id, name: active.name, where: "sheet" })}
                                disabled={activeBusy}
                                aria-keyshortcuts="R"
                            >
                                <Pencil />
                                <span className="sr-only sm:not-sr-only">Rename</span>
                                <Kbd>R</Kbd>
                            </Button>
                            <Button
                                type="button"
                                className="h-10 gap-2 bg-emerald-600 px-4 text-white hover:bg-emerald-700"
                                onClick={() => approve(active)}
                                disabled={activeBusy}
                                aria-keyshortcuts="A"
                            >
                                {busy.has(active.id) ? <Loader2 className="animate-spin" /> : <Check />}
                                Approve
                                <Kbd className="border-white/30 bg-white/15 text-white">A</Kbd>
                            </Button>
                        </div>
                    </div>
                )}
            >
                {active ? (
                    <TopicQuestionList
                        key={active.id}
                        target={{ node: active.id }}
                        exam={active.path[0]?.name}
                        expected={active.questions}
                        fallbackSample={active.sample}
                        showTopic={active.level < 4}
                    />
                ) : (
                    <EmptyState
                        icon={PartyPopper}
                        tone="emerald"
                        title={hiddenElsewhere > 0 ? "Nothing left in this view" : "All caught up"}
                        description={hiddenElsewhere > 0
                            ? `${plural(hiddenElsewhere, "entry", "entries")} still waiting outside this filter.`
                            : "Every entry in this batch has been reviewed."}
                        action={
                            <div className="flex gap-2">
                                {hiddenElsewhere === 0 && checkForMoreButton(false)}
                                {hiddenElsewhere > 0 && (
                                    <Button
                                        variant="outline"
                                        onClick={() => {
                                            // Any id that is not a row: the cursor lands on the first entry once the filter clears.
                                            setSheet({ open: true, id: "\u0000" });
                                            setQuery("");
                                            setExamSel(null);
                                        }}
                                    >
                                        Show everything
                                    </Button>
                                )}
                                <Button onClick={closeSheet}>Done</Button>
                            </div>
                        }
                    />
                )}
            </PreviewSheet>

            <ConfirmDialog
                open={!!rejectTarget}
                onOpenChange={(open) => { if (!open) setRejectTarget(null); }}
                title={`Reject “${rejectTarget?.name ?? ""}”?`}
                description={
                    <>
                        <p>
                            The {LEVEL_LABEL[rejectTarget?.level ?? 4]?.toLowerCase()} and everything under it is deleted, and
                            its {formatCount(rejectTarget?.questions ?? 0)} {rejectTarget?.questions === 1 ? "question goes" : "questions go"} back
                            to the AI to be tagged again.
                        </p>
                        {rejectTarget && junkBucketPart(rejectTarget.path) ? (
                            <p className="font-medium text-foreground">
                                This is the bucket for text that is not a real question: those questions will be filed straight back
                                here. Approve it instead, and fix or delete the questions in their exams.
                            </p>
                        ) : (
                            <p>If the name is only worded badly, Rename or Merge instead.</p>
                        )}
                    </>
                }
                confirmLabel="Reject"
                onConfirm={() => { const row = rejectTarget; if (row) reject(row); }}
            />

            <NodeChoiceDialog
                open={!!mergeTarget}
                onOpenChange={(open) => { if (!open) closeMerge(); }}
                title={`Merge “${mergeTarget?.name ?? ""}” into…`}
                description={`Pick the ${LEVEL_LABEL[mergeTarget?.level ?? 4]?.toLowerCase()} of the same exam it duplicates. Its questions and anything under it move there, and its name is kept as a spelling of the other.`}
                options={mergeOpts ?? []}
                loading={!!mergeTarget && mergeOpts === null}
                confirmLabel="Merge"
                busy={!!mergeTarget && busy.has(mergeTarget.id)}
                consequence={(o) => <>“{mergeTarget?.name}” disappears; its {plural(mergeTarget?.questions ?? 0, "question")} {mergeTarget?.questions === 1 ? "becomes" : "become"} “{o.label}”.</>}
                onConfirm={(id) => { const row = mergeTarget; if (row) merge(row, id); }}
            />
        </Panel>
    );
}
