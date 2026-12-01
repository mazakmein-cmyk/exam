/**
 * Syllabus — one exam's tree at a time (admin_syllabus_tree is one call per
 * exam: authenticated RPCs time out at ~8 s). Subject → Chapter → Topic,
 * collapsible, with question counts, a filter, pending entries marked and
 * retired spellings (aliases) in a muted line. Per entry: add child, rename,
 * approve, move, merge into, delete (refused with the reason while in use) —
 * and, where questions are tagged, an eye that shows them whole.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
    Check,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    Eye,
    FileX2,
    FolderTree,
    GitMerge,
    Loader2,
    MoreHorizontal,
    Move,
    Pencil,
    Plus,
    Sparkles,
    Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    addSyllabusNode,
    approveSyllabusNodes,
    deleteSyllabusNode,
    describeTopicsError,
    fetchSyllabusRoots,
    fetchSyllabusTree,
    mergeSyllabusNodes,
    moveSyllabusNode,
    renameSyllabusNode,
    type SyllabusRoot,
    type SyllabusTree,
    type SyllabusTreeNode,
} from "@/lib/adminTopics";
import { buildTreeMaps, descendantCount, mergeOptions, moveOptions, NodeChoiceDialog, nodeTrail, type NodeOption } from "./NodePicker";
import { forgetTopicQuestions, PreviewSheet, TopicQuestionList } from "./QuestionsPreview";
import { junkBucketPart } from "./junkBucket";
import { Chip, ConfirmDialog, EmptyState, formatCount, InlineError, LEVEL_LABEL, LevelBadge, ListSkeleton, Panel, PendingBadge, plural, SearchInput } from "./ui";

const ROOT_KEY = "mocksetu.admin.topicsRoot";
const readRoot = () => { try { return window.localStorage.getItem(ROOT_KEY); } catch { return null; } };
const writeRoot = (id: string) => { try { window.localStorage.setItem(ROOT_KEY, id); } catch { /* private mode */ } };

type Action =
    | { kind: "add"; parent: SyllabusTreeNode | null }
    | { kind: "rename"; node: SyllabusTreeNode }
    | { kind: "move"; node: SyllabusTreeNode }
    | { kind: "merge"; node: SyllabusTreeNode }
    | { kind: "delete"; node: SyllabusTreeNode };

const CHILD_LABEL: Record<number, string> = { 1: "subject", 2: "chapter", 3: "topic" };
const MAX_FILTER_ROWS = 400;

const Stat = ({ value, label, tone, onClick, pressed }: { value: number; label: string; tone?: "amber"; onClick?: () => void; pressed?: boolean }) => {
    const body = (
        <>
            <span className={cn("text-base font-semibold tabular-nums leading-none", tone === "amber" ? "text-amber-700 dark:text-amber-400" : "text-foreground")}>{formatCount(value)}</span>
            <span className="text-xs text-muted-foreground">{label}</span>
        </>
    );
    return onClick ? (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={pressed}
            className={cn(
                "inline-flex items-baseline gap-1.5 rounded-lg px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                pressed ? "bg-amber-100/80 dark:bg-amber-500/15" : "hover:bg-amber-50 dark:hover:bg-amber-500/10"
            )}
        >
            {body}
        </button>
    ) : (
        <span className="inline-flex items-baseline gap-1.5 px-2 py-1">{body}</span>
    );
};

export default function SyllabusManager({ onChanged }: { onChanged: () => void }) {
    const [roots, setRoots] = useState<SyllabusRoot[] | null>(null);
    const [rootId, setRootId] = useState<string | null>(null);
    const [tree, setTree] = useState<SyllabusTree | null>(null);
    const [treeLoading, setTreeLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
    const [filter, setFilter] = useState("");
    const [onlyNew, setOnlyNew] = useState(false);
    const [action, setAction] = useState<Action | null>(null);
    const [name, setName] = useState("");
    const [busy, setBusy] = useState(false);
    const [preview, setPreview] = useState<SyllabusTreeNode | null>(null);

    const loadRoots = async (prefer?: string | null) => {
        try {
            const list = await fetchSyllabusRoots();
            setRoots(list);
            const want = prefer ?? rootId ?? readRoot();
            const next = list.find(r => r.id === want)?.id ?? list[0]?.id ?? null;
            setRootId(next);
            return next;
        } catch (e) {
            setError(describeTopicsError(e));
            setRoots([]);
            return null;
        }
    };

    /** Only the latest tree request may land: a slow answer for another exam would put its tree under this exam's name. */
    const treeSeq = useRef(0);
    const loadTree = async (id: string | null) => {
        const seq = ++treeSeq.current;
        if (!id) { setTree(null); setTreeLoading(false); return; }
        setTreeLoading(true);
        try {
            const next = await fetchSyllabusTree(id);
            if (seq !== treeSeq.current) return;
            setTree(next);
            setError(null);
        } catch (e) {
            if (seq !== treeSeq.current) return;
            setError(describeTopicsError(e));
            setTree(null);
        } finally {
            if (seq === treeSeq.current) setTreeLoading(false);
        }
    };

    useEffect(() => { loadRoots(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (rootId) writeRoot(rootId);
        setExpanded(new Set());
        setOnlyNew(false);
        loadTree(rootId);
    }, [rootId]);

    const maps = useMemo(() => buildTreeMaps(tree), [tree]);
    const root = maps.root;

    /** After a write: fresh counts everywhere. */
    const reload = async (prefer?: string | null) => {
        forgetTopicQuestions();
        const id = await loadRoots(prefer);
        if (id === rootId) await loadTree(id);
        onChanged();
    };

    // Filtering: matches (name or alias, and/or new from AI) plus their ancestors, all open.
    const filtered = useMemo(() => {
        const q = filter.trim().toLowerCase();
        const byText = q.length >= 2;
        if (!byText && !onlyNew) return null;
        const visible = new Set<string>();
        let matches = 0;
        let truncated = false;
        for (const n of maps.byId.values()) {
            if (n.level === 1) continue;
            if (onlyNew && n.review_status !== "pending") continue;
            if (byText && !(n.name.toLowerCase().includes(q) || (maps.aliases.get(n.id) ?? []).some(a => a.name.toLowerCase().includes(q)))) continue;
            matches += 1;
            let at: SyllabusTreeNode | undefined = n;
            while (at && at.level > 1) {
                visible.add(at.id);
                at = at.parent_id ? maps.byId.get(at.parent_id) : undefined;
            }
            if (visible.size > MAX_FILTER_ROWS) { truncated = true; break; }
        }
        return { visible, matches, truncated };
    }, [filter, onlyNew, maps]);

    const toggle = (id: string) => setExpanded(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    const openable = useMemo(() => [...maps.children.keys()].filter(id => maps.byId.get(id)?.level !== 1), [maps]);
    // What is open on screen, not what `expanded` holds: it also keeps ids no row
    // opens by — the exam itself (Add subject opens the parent) or an entry since
    // deleted or merged away — and a label read from those offers to collapse
    // a tree that is closed.
    const anyOpen = openable.some(id => expanded.has(id));

    const open = (a: Action) => {
        setAction(a);
        setName(a.kind === "rename" ? a.node.name : "");
    };
    const close = () => setAction(null);

    const run = async (fn: () => Promise<void>) => {
        setBusy(true);
        try {
            await fn();
        } catch (e) {
            toast.error(describeTopicsError(e));
        } finally {
            setBusy(false);
        }
    };

    const submitName = () => {
        const value = name.trim();
        if (!value || !action) return;
        if (action.kind === "add") {
            const parent = action.parent;
            run(async () => {
                const node = await addSyllabusNode(parent?.id ?? null, value);
                toast.success(`“${value}” added`);
                close();
                if (parent) setExpanded(prev => new Set(prev).add(parent.id));
                await reload(parent ? rootId : node?.id ?? null);
            });
        } else if (action.kind === "rename") {
            const node = action.node;
            run(async () => {
                await renameSyllabusNode(node.id, value);
                toast.success(`Renamed to “${value}”`);
                close();
                await reload();
            });
        }
    };

    const approve = (node: SyllabusTreeNode) => run(async () => {
        await approveSyllabusNodes([node.id]);
        toast.success(`“${node.name}” approved`);
        await reload();
    });

    const doMove = (node: SyllabusTreeNode, parentId: string) => run(async () => {
        await moveSyllabusNode(node.id, parentId);
        toast.success(`“${node.name}” moved under “${maps.byId.get(parentId)?.name ?? "the new parent"}”`);
        close();
        setExpanded(prev => new Set(prev).add(parentId));
        await reload();
    });

    const doMerge = (node: SyllabusTreeNode, intoId: string, intoName: string) => run(async () => {
        const r = await mergeSyllabusNodes(node.id, intoId);
        toast.success(node.level === 1
            ? `“${node.name}” merged into “${intoName}” — its papers are filed under “${intoName}” from now on`
            : `Merged into “${intoName}” — ${plural(r?.moved_questions ?? 0, "question")} moved`);
        close();
        await reload(node.level === 1 ? intoId : rootId);
    });

    const doDelete = (node: SyllabusTreeNode) => run(async () => {
        await deleteSyllabusNode(node.id);
        toast.success(`“${node.name}” deleted`);
        await reload(node.level === 1 ? null : rootId);
    });

    const mergeChoices: NodeOption[] = useMemo(() => {
        if (action?.kind !== "merge") return [];
        if (action.node.level === 1) {
            return (roots ?? []).filter(r => r.id !== action.node.id).map(r => ({ id: r.id, label: r.name, hint: `${plural(r.topics, "topic")} · ${plural(r.questions, "question")}` }));
        }
        return mergeOptions(maps, action.node);
    }, [action, roots, maps]);
    /** The questions under the entry being merged: they go wherever it goes. */
    const mergeUsed = action?.kind === "merge" ? maps.used.get(action.node.id) ?? 0 : 0;
    // The categories an exam merge sends to the other exam: its own name, and the spellings that move with it.
    const examSpellings = (() => {
        if (action?.kind !== "merge" || action.node.level !== 1) return "";
        const names = [action.node.name, ...(maps.aliases.get(action.node.id) ?? []).map(a => a.name)].map(n => `“${n}”`);
        return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0];
    })();

    const moveChoices: NodeOption[] = useMemo(
        () => (action?.kind === "move" ? moveOptions(maps, action.node) : []),
        [action, maps],
    );

    const nodeMenu = (node: SyllabusTreeNode, triggerClassName?: string) => {
        const used = maps.used.get(node.id) ?? 0;
        const canMove = node.level >= 3;
        return (
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className={cn("h-7 w-7 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground", triggerClassName)} aria-label={`Actions for ${node.name}`}>
                        <MoreHorizontal className="h-4 w-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{LEVEL_LABEL[node.level]}</DropdownMenuLabel>
                    {node.level < 4 && (
                        <DropdownMenuItem onClick={() => open({ kind: "add", parent: node })}>
                            <Plus className="mr-2 h-4 w-4" /> Add {CHILD_LABEL[node.level]}
                        </DropdownMenuItem>
                    )}
                    {node.review_status === "pending" && (
                        <DropdownMenuItem onClick={() => approve(node)}>
                            <Check className="mr-2 h-4 w-4" /> Approve
                        </DropdownMenuItem>
                    )}
                    {used > 0 && node.level > 1 && (
                        <DropdownMenuItem onClick={() => setPreview(node)}>
                            <Eye className="mr-2 h-4 w-4" /> See its questions
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => open({ kind: "rename", node })}>
                        <Pencil className="mr-2 h-4 w-4" /> Rename
                    </DropdownMenuItem>
                    {canMove && (
                        <DropdownMenuItem onClick={() => open({ kind: "move", node })}>
                            <Move className="mr-2 h-4 w-4" /> Move…
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => open({ kind: "merge", node })}>
                        <GitMerge className="mr-2 h-4 w-4" /> {node.level === 1 ? "Merge into another exam…" : "Merge into…"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        disabled={used > 0}
                        onClick={() => open({ kind: "delete", node })}
                        className="items-start text-red-600 focus:text-red-700"
                    >
                        <Trash2 className="mr-2 mt-0.5 h-4 w-4 shrink-0" />
                        <span className="min-w-0">
                            Delete
                            {used > 0 && (
                                <span className="block text-xs text-muted-foreground">
                                    {formatCount(used)} {used === 1 ? "question uses" : "questions use"} this — merge it instead.
                                </span>
                            )}
                        </span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        );
    };

    /** Exam first, the node last — what junkBucketPart reads. */
    const pathOf = (node: SyllabusTreeNode) => {
        const out: { level: number; name: string }[] = [];
        for (let at: SyllabusTreeNode | undefined = node; at; at = at.parent_id ? maps.byId.get(at.parent_id) : undefined) {
            out.unshift({ level: at.level, name: at.name });
        }
        return out;
    };

    const renderNode = (node: SyllabusTreeNode): JSX.Element | null => {
        if (filtered && !filtered.visible.has(node.id)) return null;
        const kids = maps.children.get(node.id) ?? [];
        const isOpen = filtered ? true : expanded.has(node.id);
        const aliases = maps.aliases.get(node.id) ?? [];
        const used = maps.used.get(node.id) ?? 0;
        const isSubject = node.level === 2;
        const bucket = junkBucketPart(pathOf(node));
        return (
            <li key={node.id} className={cn(isSubject && "py-0.5")}>
                <div className={cn("group flex items-center gap-1.5 rounded-lg pl-1 pr-1.5 transition-colors hover:bg-muted/60", isSubject ? "py-2" : "py-1.5")}>
                    {kids.length > 0 ? (
                        <button
                            type="button"
                            onClick={() => toggle(node.id)}
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.name}`}
                            className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <ChevronRight className={cn("h-4 w-4 transition-transform duration-150", isOpen && "rotate-90")} />
                        </button>
                    ) : (
                        <span className="flex w-5 shrink-0 justify-center" aria-hidden="true">
                            <span className="h-1 w-1 rounded-full bg-muted-foreground/40" />
                        </span>
                    )}
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className={cn(
                                "[overflow-wrap:anywhere]",
                                isSubject ? "text-[15px] font-semibold text-foreground" : node.level === 3 ? "text-sm font-medium text-foreground" : "text-sm text-foreground/90",
                                bucket && "text-muted-foreground",
                            )}>
                                {node.name}
                            </span>
                            {node.review_status === "pending" && <PendingBadge />}
                            {bucket && (
                                <Chip icon={FileX2} title="Where the tagger files text that is not a real question. Fix or delete those questions in their exams.">
                                    Non-questions
                                </Chip>
                            )}
                            {node.level < 4 && kids.length > 0 && (
                                <span className="text-[11px] text-muted-foreground">{kids.length} {kids.length === 1 ? CHILD_LABEL[node.level] : `${CHILD_LABEL[node.level]}s`}</span>
                            )}
                        </div>
                        {aliases.length > 0 && (
                            <p className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">Also: {aliases.map(a => a.name).join(", ")}</p>
                        )}
                    </div>
                    {used > 0 ? (
                        <button
                            type="button"
                            onClick={() => setPreview(node)}
                            title={`See the ${plural(used, "question")} tagged here`}
                            aria-label={`See the ${plural(used, "question")} tagged under ${node.name}`}
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 text-xs font-medium tabular-nums text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <Eye className="h-3.5 w-3.5" />
                            {formatCount(used)}
                        </button>
                    ) : (
                        <span className="inline-flex h-7 min-w-[2.75rem] shrink-0 items-center justify-center text-xs tabular-nums text-muted-foreground/50" title="No questions tagged here">0</span>
                    )}
                    {nodeMenu(node)}
                </div>
                {isOpen && kids.length > 0 && (
                    <ul className="ml-[0.875rem] border-l border-border/70 pl-2">{kids.map(k => renderNode(k))}</ul>
                )}
            </li>
        );
    };

    const selectedRoot = roots?.find(r => r.id === rootId) ?? null;
    const subjects = root ? maps.children.get(root.id) ?? [] : [];
    const nameAction = action && (action.kind === "add" || action.kind === "rename") ? action : null;
    const previewTrail = preview ? [root?.name, ...nodeTrail(maps, preview.parent_id ?? "").split(" › ")].filter(Boolean).join(" › ") : "";

    return (
        <Panel className="overflow-hidden">
            <div className="space-y-3 border-b border-border/60 p-4 sm:p-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Select value={rootId ?? ""} onValueChange={setRootId} disabled={!roots || roots.length === 0}>
                        <SelectTrigger className="h-10 bg-background font-medium sm:w-80" aria-label="Exam">
                            <SelectValue placeholder={roots === null ? "Loading exams…" : "No exams yet"} />
                        </SelectTrigger>
                        <SelectContent>
                            {(roots ?? []).map(r => (
                                <SelectItem key={r.id} value={r.id}>
                                    {r.name}
                                    <span className="ml-2 text-xs text-muted-foreground">
                                        {plural(r.topics, "topic")}{r.pending ? ` · ${formatCount(r.pending)} new` : ""}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                        {root && (
                            <Button size="sm" variant="outline" className="h-9 gap-1.5 bg-background hover:bg-muted hover:text-foreground" onClick={() => open({ kind: "add", parent: root })}>
                                <Plus /> Add subject
                            </Button>
                        )}
                        <Button size="sm" variant="outline" className="h-9 gap-1.5 bg-background hover:bg-muted hover:text-foreground" onClick={() => open({ kind: "add", parent: null })}>
                            <Plus /> Add exam
                        </Button>
                        {root && nodeMenu(root, "h-9 w-9")}
                    </div>
                </div>
                {selectedRoot && (
                    <div className="-mx-2 flex flex-wrap items-center gap-y-1 divide-x divide-border/70">
                        <Stat value={selectedRoot.subjects} label="subjects" />
                        <Stat value={selectedRoot.chapters} label="chapters" />
                        <Stat value={selectedRoot.topics} label="topics" />
                        <Stat value={selectedRoot.questions} label="questions tagged" />
                        {selectedRoot.pending > 0 && (
                            <span className="pl-1">
                                <Stat value={selectedRoot.pending} label="new from AI" tone="amber" onClick={() => setOnlyNew(v => !v)} pressed={onlyNew} />
                            </span>
                        )}
                    </div>
                )}
                {root && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <SearchInput value={filter} onChange={setFilter} placeholder="Filter this exam's syllabus" />
                        <div className="flex items-center gap-2">
                            {/* Still shown while on, so deciding the last new entry cannot strand the view. */}
                            {((selectedRoot?.pending ?? 0) > 0 || onlyNew) && (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    aria-pressed={onlyNew}
                                    onClick={() => setOnlyNew(v => !v)}
                                    className={cn(
                                        "h-10 gap-1.5 bg-background hover:bg-muted hover:text-foreground",
                                        onlyNew && "border-amber-500/40 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:text-amber-900 dark:bg-amber-500/10 dark:text-amber-300"
                                    )}
                                >
                                    <Sparkles /> Only new
                                </Button>
                            )}
                            <Button
                                size="sm"
                                variant="ghost"
                                className="h-10 gap-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                onClick={() => setExpanded(anyOpen ? new Set() : new Set(openable))}
                                disabled={!!filtered || subjects.length === 0}
                            >
                                {anyOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
                                {anyOpen ? "Collapse all" : "Expand all"}
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {error && <div className="p-4"><InlineError>{error}</InlineError></div>}

            {roots === null || treeLoading ? <ListSkeleton rows={5} /> : roots.length === 0 ? (
                <EmptyState icon={FolderTree} title="No syllabus yet" description="Load the starter syllabus, or add an exam by hand." />
            ) : !root ? null : subjects.length === 0 ? (
                <EmptyState icon={FolderTree} title={`${root.name} has no subjects yet`} description="Add one, load its starter syllabus, or let the tagger propose them." />
            ) : filtered && filtered.matches === 0 ? (
                <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                    <p className="text-sm text-muted-foreground">
                        {filter.trim().length >= 2 ? <>Nothing in {root.name} matches “{filter.trim()}”{onlyNew ? " among the new entries" : ""}.</> : <>Nothing new from AI in {root.name}.</>}
                    </p>
                    <Button size="sm" variant="outline" className="h-8 bg-background hover:bg-muted hover:text-foreground" onClick={() => { setOnlyNew(false); setFilter(""); }}>
                        Show the whole syllabus
                    </Button>
                </div>
            ) : (
                <>
                    <ul className="space-y-px p-2 sm:p-3">{subjects.map(s => renderNode(s))}</ul>
                    {filtered?.truncated && (
                        <p className="px-4 pb-3 text-[11px] text-muted-foreground">Showing the first matches — type more to narrow it down.</p>
                    )}
                </>
            )}

            <PreviewSheet
                open={!!preview}
                onOpenChange={(o) => { if (!o) setPreview(null); }}
                title={preview?.name ?? ""}
                contentKey={preview?.id}
                eyebrow={preview ? (
                    <>
                        <LevelBadge level={preview.level} />
                        {preview.review_status === "pending" && <PendingBadge />}
                        <span>Questions tagged here</span>
                    </>
                ) : undefined}
                description={previewTrail || undefined}
                meta={preview ? <span className="font-medium text-foreground/80">{plural(maps.used.get(preview.id) ?? 0, "question")}</span> : undefined}
                footer={preview ? (
                    <div className="flex items-center justify-end gap-2">
                        {preview.review_status === "pending" && (
                            <Button
                                variant="outline"
                                className="h-10 gap-2 border-emerald-600/25 bg-background text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                                disabled={busy}
                                onClick={() => { const node = preview; setPreview(null); approve(node); }}
                            >
                                <Check /> Approve
                            </Button>
                        )}
                        <Button className="h-10" onClick={() => setPreview(null)}>Done</Button>
                    </div>
                ) : undefined}
            >
                {preview && (
                    <TopicQuestionList
                        key={preview.id}
                        target={{ node: preview.id }}
                        exam={maps.root?.name}
                        expected={maps.used.get(preview.id) ?? 0}
                        showTopic={preview.level < 4}
                    />
                )}
            </PreviewSheet>

            <Dialog open={!!nameAction} onOpenChange={(o) => { if (!o) close(); }}>
                <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl sm:w-full">
                    <DialogHeader className="text-left">
                        <DialogTitle>
                            {nameAction?.kind === "rename"
                                ? `Rename ${LEVEL_LABEL[nameAction.node.level].toLowerCase()}`
                                : nameAction?.kind === "add" && nameAction.parent
                                    ? `Add ${CHILD_LABEL[nameAction.parent.level]} to ${nameAction.parent.name}`
                                    : "Add exam"}
                        </DialogTitle>
                        <DialogDescription>
                            {nameAction?.kind === "rename"
                                ? "The old name is kept as a spelling of this one, so the tagger keeps finding it."
                                : nameAction?.kind === "add" && !nameAction.parent
                                    ? "Named exactly like the exam category creators pick (for example “JEE Main”)."
                                    : "Standard syllabus wording, in English."}
                        </DialogDescription>
                    </DialogHeader>
                    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submitName(); }}>
                        <Input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-label="Name" className="h-10 bg-background" />
                        <div className="flex justify-end gap-2">
                            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
                            <Button type="submit" disabled={busy || !name.trim()} className="gap-2">
                                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                                {nameAction?.kind === "rename" ? "Rename" : "Add"}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            <NodeChoiceDialog
                open={action?.kind === "move"}
                onOpenChange={(o) => { if (!o) close(); }}
                title={action?.kind === "move" ? `Move “${action.node.name}” under…` : ""}
                description={action?.kind === "move" ? `Now under ${nodeTrail(maps, action.node.parent_id ?? "") || "—"}. Its questions keep their tag.` : ""}
                options={moveChoices}
                confirmLabel="Move"
                busy={busy}
                onConfirm={(id) => { if (action?.kind === "move") doMove(action.node, id); }}
            />

            <NodeChoiceDialog
                open={action?.kind === "merge"}
                onOpenChange={(o) => { if (!o) close(); }}
                title={action?.kind === "merge" ? `Merge “${action.node.name}” into…` : ""}
                description={action?.kind === "merge"
                    ? action.node.level === 1
                        ? <>Only for one exam that was created twice, under two spellings. Every subject, chapter and topic of “{action.node.name}” moves into the exam you pick (matching names are folded together), and its name becomes a spelling of that exam: every paper whose category is {examSpellings} is filed under it from then on.</>
                        : `Same-level ${LEVEL_LABEL[action.node.level].toLowerCase()}s of this exam. Questions and entries underneath move there; matching names are folded together.`
                    : ""}
                options={mergeChoices}
                confirmLabel="Merge"
                busy={busy}
                consequence={(o) => action?.kind !== "merge" ? null : action.node.level === 1 ? (
                    <>
                        <span className="font-medium text-foreground">Every paper whose category is {examSpellings} will be filed under “{o.label}” from now on</span>
                        {" "}and tagged against its syllabus. “{action.node.name}” leaves the list of exams; its {plural(mergeUsed, "question")} {mergeUsed === 1 ? "moves" : "move"} with it.
                    </>
                ) : <>“{action.node.name}” disappears; its {plural(mergeUsed, "question")} {mergeUsed === 1 ? "becomes" : "become"} “{o.label}”.</>}
                // Hard to take back: from now on that exam's papers are tagged against another syllabus.
                confirmPhrase={action?.kind === "merge" && action.node.level === 1 ? (o) => o.label : undefined}
                onConfirm={(id) => {
                    if (action?.kind !== "merge") return;
                    const label = mergeChoices.find(o => o.id === id)?.label ?? "";
                    doMerge(action.node, id, label);
                }}
            />

            <ConfirmDialog
                open={action?.kind === "delete"}
                onOpenChange={(o) => { if (!o) close(); }}
                title={action?.kind === "delete" ? `Delete “${action.node.name}”?` : ""}
                description={action?.kind === "delete" ? (
                    <p>
                        The {LEVEL_LABEL[action.node.level].toLowerCase()}
                        {descendantCount(maps, action.node.id) > 0 && <> and the {plural(descendantCount(maps, action.node.id), "entry", "entries")} under it</>} will
                        be removed. No question uses {descendantCount(maps, action.node.id) > 0 ? "them" : "it"}.
                    </p>
                ) : ""}
                confirmLabel="Delete"
                onConfirm={() => { if (action?.kind === "delete") { const node = action.node; close(); doDelete(node); } }}
            />
        </Panel>
    );
}
