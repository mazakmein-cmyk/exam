/**
 * Starter syllabus — the JSON files in src/data/syllabusSeed/, loaded into the
 * database one exam per admin_syllabus_seed call (authenticated RPCs time out
 * at ~8 s, so never all at once). An exam in use that holds nothing from its
 * file gets it loaded by itself whenever the panel opens; the buttons here
 * load one on request, which creates only what is missing and approves
 * whatever the AI had already added under the same names.
 *
 * What is loaded, and every load, is the panel's (useStarterSyllabus): this
 * part only shows it. "Loaded" means the file's entries are in the database —
 * an exam entry with the file's name is not enough, the tagger makes one for
 * the first paper of every category. Only exams with a file are listed — the
 * note says so, and where every other exam's syllabus comes from.
 */
import { useEffect } from "react";
import { BookOpen, CircleCheck, CircleDashed, CornerDownRight, Info, Loader2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, formatCount, InlineError, ListSkeleton, Panel, PanelHeader, plural } from "./ui";
import type { Starter, StarterRow } from "./useStarterSyllabus";

/** One line on where the file stands; the tick beside it says the same. */
function standing(row: StarterRow) {
    const { root } = row;
    if (row.status === "loaded") {
        return <span className="text-emerald-700 dark:text-emerald-400">in the database ({plural(root?.topics ?? 0, "topic")})</span>;
    }
    if (row.status === "elsewhere") {
        return <span className="text-amber-700 dark:text-amber-400">filed under “{root?.name}”</span>;
    }
    if (row.reason === "deleted") return "not loaded — what a load put under this exam was deleted";
    if (!root) return "not in the database yet";
    if (root.topics > 0) {
        return `not loaded yet — the ${plural(root.topics, "topic")} under this exam ${root.topics === 1 ? "is" : "are"} not from this file`;
    }
    // A subject or a chapter with no topic under it yet is not nothing.
    return root.subjects || root.chapters
        ? "not loaded yet — what is under this exam is not from this file"
        : "not loaded yet — this exam's entry is empty";
}

/** Why a file the panel did not load by itself was left alone, and what its button would do. */
function leftAlone(row: StarterRow) {
    if (row.status === "elsewhere") {
        return <>This exam was renamed or merged, so its file is not loaded by itself. Load puts its list into “{row.root?.name}”.</>;
    }
    if (row.status !== "missing" || row.auto) return null;
    if (row.reason === "deleted") return "No exam category has this name, so it is not put back by itself. Load puts it back.";
    if (row.reason === "unknown") {
        return row.root
            ? "The exam categories could not be read, so it was not put back by itself. Load puts it back."
            : "The exam categories could not be read, so it was not loaded by itself. Load adds the exam and its list.";
    }
    return "No exam category has this name, so it is not loaded by itself. Load adds the exam and its list, after checking that the name is not a renamed or merged exam.";
}

export default function StarterSyllabus({ starter }: { starter: Starter }) {
    const { rows, error, busy, progress, results, recheck, load, loadAll } = starter;

    // The exam list may have changed since the panel opened (a delete or a merge under Syllabus).
    useEffect(() => {
        if (rows) recheck();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const list = rows ?? [];
    const loaded = list.filter(r => r.status === "loaded").length;
    return (
        <Panel className="overflow-hidden">
            <PanelHeader
                icon={BookOpen}
                tone="blue"
                title="Starter syllabus"
                description="A ready-made Subject → Chapter → Topic list per exam, so the AI picks from a standard syllabus instead of inventing one. An exam in use that has none of its list gets it loaded by itself when Topics opens. Safe to load again."
                actions={list.length > 1 && (
                    <Button size="sm" className="h-9 gap-1.5" onClick={loadAll} disabled={busy !== null}>
                        {busy === "*" ? <Loader2 className="animate-spin" /> : <Upload />}
                        Load all
                    </Button>
                )}
            />
            {list.length > 0 && (
                <div className="space-y-3 border-b border-border/60 px-4 py-3.5 sm:px-5">
                    {progress ? (
                        <div className="space-y-1.5" role="status">
                            <p className="text-xs text-muted-foreground">
                                {busy === "auto" ? "Not in the database yet, loading now: " : "Loading "}
                                {progress.done + 1} of {progress.total} — {progress.exam}…
                            </p>
                            <div className="h-2 overflow-hidden rounded-full bg-blue-100 dark:bg-blue-500/15">
                                <div className="h-full rounded-full bg-blue-500 transition-[width] duration-500" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center gap-3">
                            <p className="shrink-0 text-xs text-muted-foreground">
                                <span className="font-semibold tabular-nums text-foreground">{formatCount(loaded)}</span> of {plural(list.length, "exam")} loaded
                            </p>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${list.length ? (loaded / list.length) * 100 : 0}%` }} />
                            </div>
                        </div>
                    )}
                    <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                        <Info className="mt-px h-3.5 w-3.5 shrink-0" />
                        <span>
                            Only exams with a starter file are listed. For any other exam the AI builds the syllabus as questions arrive
                            (review it under New from AI), or add entries by hand under Syllabus.
                        </span>
                    </p>
                </div>
            )}
            {error && <div className="p-4"><InlineError>{error}</InlineError></div>}
            {rows === null ? <ListSkeleton rows={4} /> : list.length === 0 ? (error ? null :
                <EmptyState icon={BookOpen} title="No starter syllabus files" description="None are bundled with this build (src/data/syllabusSeed/*.json)." />
            ) : (
                <ul className="divide-y divide-border/60">
                    {list.map(row => {
                        const { seed, status } = row;
                        const result = results[seed.exam];
                        const note = leftAlone(row);
                        return (
                            <li key={seed.exam} className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:px-5">
                                <div className="flex min-w-0 flex-1 items-start gap-3">
                                    {status === "loaded" ? (
                                        <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="In the database" />
                                    ) : status === "elsewhere" ? (
                                        <CornerDownRight className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-label="Filed under another exam" />
                                    ) : (
                                        <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/60" aria-label="Not loaded" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium text-foreground">{seed.exam}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {plural(seed.counts.subjects, "subject")} · {plural(seed.counts.chapters, "chapter")} · {plural(seed.counts.topics, "topic")}
                                            {" · "}
                                            {standing(row)}
                                        </p>
                                        {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
                                        {typeof result === "string" && <p className="mt-1 text-xs text-rose-600 [overflow-wrap:anywhere]">{result}</p>}
                                        {result && typeof result === "object" && (
                                            <p className="mt-1 inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                                                <CircleCheck className="h-3.5 w-3.5" /> {formatCount(result.created)} created, {formatCount(result.existing)} already there
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <Button
                                    size="sm"
                                    variant={status === "loaded" ? "ghost" : "outline"}
                                    className={cn(
                                        "h-8 gap-1.5 self-start rounded-lg px-3 sm:self-center",
                                        status === "loaded" ? "text-muted-foreground hover:bg-muted hover:text-foreground" : "bg-background hover:bg-muted hover:text-foreground"
                                    )}
                                    onClick={() => load(seed)}
                                    disabled={busy !== null}
                                >
                                    {busy === seed.exam || (busy !== null && progress?.exam === seed.exam) ? <Loader2 className="animate-spin" /> : <Upload />}
                                    {status === "loaded" ? "Load again" : "Load"}
                                </Button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </Panel>
    );
}
