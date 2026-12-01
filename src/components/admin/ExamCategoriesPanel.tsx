import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, Check, CircleAlert, Loader2, Plus, Search, Tag, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type ExamCategory = { id: string; name: string };

const MAX_LENGTH = 50;
const OTHERS = "others";

/** What gets stored: trimmed, inner runs of whitespace collapsed. */
const tidy = (name: string) => name.trim().replace(/\s+/g, " ");

/**
 * Identity of a category for duplicate checks: case, spacing and punctuation
 * are ignored, so "SSC MTS", "ssc-mts" and "SSCMTS" are one category.
 */
export const categoryKey = (name: string) =>
    name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** "JEE Mains" vs "JEE Main": not blocked, but worth a second look. */
const looseKey = (name: string) => categoryKey(name).replace(/s$/, "");

/** Alphabetical, with the catch-all "Others" last. */
const sortCategories = (list: ExamCategory[]) =>
    [...list].sort((a, b) => {
        const ao = categoryKey(a.name) === OTHERS, bo = categoryKey(b.name) === OTHERS;
        if (ao !== bo) return ao ? 1 : -1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });

type Verdict =
    | { kind: "empty" }
    | { kind: "too-long" }
    | { kind: "duplicate"; match: ExamCategory }
    | { kind: "similar"; match: ExamCategory }
    | { kind: "new" };

const judge = (draft: string, list: ExamCategory[]): Verdict => {
    const name = tidy(draft);
    if (!name || !categoryKey(name)) return { kind: "empty" };
    if (name.length > MAX_LENGTH) return { kind: "too-long" };
    const key = categoryKey(name);
    const exact = list.find(c => categoryKey(c.name) === key);
    if (exact) return { kind: "duplicate", match: exact };
    const loose = looseKey(name);
    const similar = list.find(c => looseKey(c.name) === loose);
    if (similar) return { kind: "similar", match: similar };
    return { kind: "new" };
};

type Props = {
    categories: ExamCategory[];
    onCategoriesChange: (next: ExamCategory[]) => void;
    loading: boolean;
    /** Admin exam rows; only counted when they carry exam_category. */
    exams: { exam_category?: string | null }[];
    examCategoriesKnown: boolean;
};

const ExamCategoriesPanel = ({ categories, onCategoriesChange, loading, exams, examCategoriesKnown }: Props) => {
    const [draft, setDraft] = useState("");
    const [adding, setAdding] = useState(false);
    const [justAdded, setJustAdded] = useState<string | null>(null);
    const [removing, setRemoving] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const chipRefs = useRef(new Map<string, HTMLLIElement>());

    const sorted = useMemo(() => sortCategories(categories), [categories]);
    const verdict = useMemo(() => judge(draft, categories), [draft, categories]);

    const usage = useMemo(() => {
        if (!examCategoriesKnown) return null;
        const counts = new Map<string, number>();
        for (const exam of exams) {
            const key = categoryKey(exam.exam_category ?? "");
            if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return counts;
    }, [exams, examCategoriesKnown]);

    const query = categoryKey(draft);
    const highlightKey =
        verdict.kind === "duplicate" || verdict.kind === "similar" ? categoryKey(verdict.match.name) : null;
    // The chip a warning points at always stays in view, even when the search
    // alone would hide it ("jeemains" does not contain "jeemain").
    const visible = query
        ? sorted.filter(c => { const k = categoryKey(c.name); return k.includes(query) || k === highlightKey; })
        : sorted;

    // Fade the "just added" ring after a moment.
    useEffect(() => {
        if (!justAdded) return;
        chipRefs.current.get(justAdded)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        const t = window.setTimeout(() => setJustAdded(null), 2400);
        return () => window.clearTimeout(t);
    }, [justAdded]);

    const add = async () => {
        if (adding || (verdict.kind !== "new" && verdict.kind !== "similar")) return;
        const name = tidy(draft);
        setAdding(true);
        try {
            // Re-read first: another tab or admin may have added it since this
            // list loaded, and the database only rejects byte-identical names.
            const { data: fresh, error: readError } = await (supabase as any)
                .from("exam_categories")
                .select("id, name");
            if (readError) throw readError;
            const latest: ExamCategory[] = fresh ?? categories;
            const recheck = judge(name, latest);
            if (recheck.kind === "duplicate") {
                onCategoriesChange(latest);
                toast.error(`"${recheck.match.name}" was already added`);
                return;
            }

            const { data: row, error } = await (supabase.rpc as any)("admin_add_exam_category", { category_name: name });
            if (error) throw error;
            if (!row?.id || latest.some(c => c.id === row.id)) {
                onCategoriesChange(latest);
                toast.error(`"${name}" already exists`);
                return;
            }
            onCategoriesChange([...latest, { id: row.id, name: row.name }]);
            setJustAdded(row.id);
            setDraft("");
            toast.success(`Added "${row.name}"`);
        } catch (error: any) {
            console.error("Error adding category:", error);
            toast.error(error?.message || "Failed to add category");
        } finally {
            setAdding(false);
            inputRef.current?.focus();
        }
    };

    /**
     * Removing only drops the option from the creator picker — exams already
     * filed under it keep their text — so it is instant with an Undo, not a
     * type-the-name dialog.
     */
    const remove = async (cat: ExamCategory) => {
        setRemoving(cat.id);
        try {
            const { error } = await (supabase.rpc as any)("admin_delete_exam_category", { category_id: cat.id });
            if (error) throw error;
            const remaining = categories.filter(c => c.id !== cat.id);
            onCategoriesChange(remaining);
            toast(`Removed "${cat.name}"`, {
                description: "Exams already using it keep their category.",
                action: {
                    label: "Undo",
                    onClick: async () => {
                        const { data: row, error: undoError } = await (supabase.rpc as any)("admin_add_exam_category", { category_name: cat.name });
                        if (undoError || !row?.id) {
                            toast.error(undoError?.message || `Could not restore "${cat.name}"`);
                            return;
                        }
                        onCategoriesChange([...remaining.filter(c => c.id !== row.id), { id: row.id, name: row.name }]);
                        setJustAdded(row.id);
                    },
                },
            });
        } catch (error: any) {
            console.error("Error deleting category:", error);
            toast.error(error?.message || "Failed to remove category");
        } finally {
            setRemoving(null);
        }
    };

    const status = (() => {
        switch (verdict.kind) {
            case "duplicate":
                return { tone: "error", icon: AlertCircle, text: <>Already in the list as <strong className="font-semibold">{verdict.match.name}</strong>.</> };
            case "similar":
                return { tone: "warn", icon: CircleAlert, text: <>Looks like <strong className="font-semibold">{verdict.match.name}</strong>. Add anyway only if it is a different exam.</> };
            case "too-long":
                return { tone: "error", icon: AlertCircle, text: <>Keep it under {MAX_LENGTH} characters.</> };
            case "new":
                return { tone: "ok", icon: Check, text: <>Press Enter to add <strong className="font-semibold">{tidy(draft)}</strong>.</> };
            default:
                return { tone: "muted", icon: null, text: <>Search the list, or type a new exam name and press Enter.</> };
        }
    })();

    const canAdd = verdict.kind === "new" || verdict.kind === "similar";
    const StatusIcon = status.icon;
    const inUseTotal = usage ? sorted.filter(c => (usage.get(categoryKey(c.name)) ?? 0) > 0).length : null;

    return (
        <section className="rounded-2xl border border-border/70 bg-card shadow-xs">
            <header className="flex items-start gap-3 border-b border-border/60 p-4 sm:p-5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Tag className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold text-foreground">Exam categories</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                        What creators pick from when they set up an exam.
                    </p>
                </div>
                {!loading && (
                    <dl className="flex shrink-0 gap-4 text-right">
                        <div>
                            <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Total</dt>
                            <dd className="text-lg font-semibold tabular-nums text-foreground">{categories.length}</dd>
                        </div>
                        {inUseTotal !== null && (
                            <div>
                                <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">In use</dt>
                                <dd className="text-lg font-semibold tabular-nums text-foreground">{inUseTotal}</dd>
                            </div>
                        )}
                    </dl>
                )}
            </header>

            <div className="space-y-4 p-4 sm:p-5">
                <form
                    onSubmit={(e) => { e.preventDefault(); add(); }}
                    className="space-y-1.5"
                >
                    <label htmlFor="category-draft" className="sr-only">Search or add a category</label>
                    <div
                        className={cn(
                            "flex items-center gap-1 rounded-xl border bg-background pl-3 pr-1 transition-shadow focus-within:ring-2 focus-within:ring-offset-0",
                            status.tone === "error" ? "border-red-300 focus-within:ring-red-200"
                                : status.tone === "warn" ? "border-amber-300 focus-within:ring-amber-200"
                                    : "border-input focus-within:ring-primary/25",
                        )}
                    >
                        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <input
                            id="category-draft"
                            ref={inputRef}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Escape") setDraft(""); }}
                            placeholder="Search or add, e.g. NEET UG"
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={MAX_LENGTH + 10}
                            aria-describedby="category-draft-status"
                            aria-invalid={status.tone === "error"}
                            className="h-11 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                        />
                        {draft && (
                            <button
                                type="button"
                                onClick={() => { setDraft(""); inputRef.current?.focus(); }}
                                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                aria-label="Clear"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        )}
                        <Button
                            type="submit"
                            size="sm"
                            disabled={!canAdd || adding}
                            variant={verdict.kind === "similar" ? "outline" : "default"}
                            className="h-9 gap-1.5 rounded-lg"
                        >
                            {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                            {verdict.kind === "similar" ? "Add anyway" : "Add"}
                        </Button>
                    </div>
                    <p
                        id="category-draft-status"
                        aria-live="polite"
                        className={cn(
                            "flex min-h-[20px] items-center gap-1.5 px-1 text-xs",
                            status.tone === "error" ? "text-red-600"
                                : status.tone === "warn" ? "text-amber-700"
                                    : status.tone === "ok" ? "text-emerald-700"
                                        : "text-muted-foreground",
                        )}
                    >
                        {StatusIcon && <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                        <span>{status.text}</span>
                    </p>
                </form>

                <div>
                    <div className="mb-2 flex items-baseline justify-between px-1">
                        <p className="text-xs font-medium text-muted-foreground">
                            {query && !loading ? `${visible.length} of ${categories.length} match` : "All categories"}
                        </p>
                        {usage && <p className="text-[11px] text-muted-foreground">Number = exams using it</p>}
                    </div>

                    {loading ? (
                        <div className="flex flex-wrap gap-2">
                            {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-8 w-24 rounded-lg" />)}
                        </div>
                    ) : categories.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                            No categories yet. Type a name above to add the first one.
                        </p>
                    ) : visible.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                            Nothing called <span className="font-medium text-foreground">{tidy(draft)}</span> yet.
                            {canAdd && <> Press <kbd className="rounded border border-border bg-muted px-1 font-sans text-[11px]">Enter</kbd> to add it.</>}
                        </p>
                    ) : (
                        <ul className="flex max-h-72 flex-wrap content-start gap-2 overflow-y-auto pr-1">
                            {visible.map((cat) => {
                                const key = categoryKey(cat.name);
                                const count = usage?.get(key) ?? 0;
                                const isMatch = highlightKey === key;
                                const isNew = justAdded === cat.id;
                                return (
                                    <li
                                        key={cat.id}
                                        ref={(el) => { if (el) chipRefs.current.set(cat.id, el); else chipRefs.current.delete(cat.id); }}
                                        className={cn(
                                            "group inline-flex items-center gap-1.5 rounded-lg border bg-background py-1 pl-2.5 pr-1 text-sm text-foreground transition-all",
                                            isMatch && verdict.kind === "duplicate" ? "border-red-300 bg-red-50 ring-2 ring-red-200"
                                                : isMatch ? "border-amber-300 bg-amber-50 ring-2 ring-amber-200"
                                                    : isNew ? "border-emerald-300 bg-emerald-50 ring-2 ring-emerald-200"
                                                        : "border-border hover:border-foreground/20",
                                            removing === cat.id && "opacity-50",
                                        )}
                                        title={usage ? `${count} exam${count === 1 ? "" : "s"} use this category` : undefined}
                                    >
                                        <span>{cat.name}</span>
                                        {usage && (
                                            <span
                                                className={cn(
                                                    "rounded-md px-1.5 text-[11px] font-medium tabular-nums",
                                                    count > 0 ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                                                )}
                                            >
                                                {count}
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => remove(cat)}
                                            disabled={removing === cat.id}
                                            className="rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:text-red-600 group-hover:text-muted-foreground"
                                            aria-label={`Remove ${cat.name}`}
                                            title={`Remove ${cat.name}`}
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </div>
        </section>
    );
};

export default ExamCategoriesPanel;
