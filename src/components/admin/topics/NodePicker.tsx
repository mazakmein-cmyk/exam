/**
 * NodePicker — choose one syllabus entry out of a list that the caller has
 * already narrowed to what is VALID (merge: same level, same exam; move: the
 * level above, same exam). Searchable, never mounts more than MAX_SHOWN rows
 * (a level can hold ~2,000 topics). Plus the tree helpers both the review
 * queue and the syllabus manager use to build those lists from
 * admin_syllabus_tree.
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SyllabusAlias, SyllabusTree, SyllabusTreeNode } from "@/lib/adminTopics";

/* ════════════════════════════════════════════════════════════════════════
 * Tree helpers
 * ════════════════════════════════════════════════════════════════════════ */

export type TreeMaps = {
    byId: Map<string, SyllabusTreeNode>;
    children: Map<string, SyllabusTreeNode[]>;
    aliases: Map<string, SyllabusAlias[]>;
    /** Questions tagged with the node or anything under it. */
    used: Map<string, number>;
    root: SyllabusTreeNode | null;
};

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });

export function buildTreeMaps(tree: SyllabusTree | null): TreeMaps {
    const byId = new Map<string, SyllabusTreeNode>();
    const children = new Map<string, SyllabusTreeNode[]>();
    const aliases = new Map<string, SyllabusAlias[]>();
    const used = new Map<string, number>();
    let root: SyllabusTreeNode | null = null;
    for (const n of tree?.nodes ?? []) byId.set(n.id, n);
    for (const n of byId.values()) {
        if (n.level === 1 || !n.parent_id) {
            if (!root) root = n;
            continue;
        }
        const list = children.get(n.parent_id) ?? [];
        list.push(n);
        children.set(n.parent_id, list);
    }
    for (const list of children.values()) list.sort(byName);
    for (const a of tree?.aliases ?? []) {
        const list = aliases.get(a.node_id) ?? [];
        list.push(a);
        aliases.set(a.node_id, list);
    }
    // Deepest first, so each parent adds already-summed children.
    const nodes = [...byId.values()].sort((a, b) => b.level - a.level);
    for (const n of nodes) {
        const own = Number(n.questions) || 0;
        const below = (children.get(n.id) ?? []).reduce((sum, c) => sum + (used.get(c.id) ?? 0), 0);
        used.set(n.id, own + below);
    }
    return { byId, children, aliases, used, root };
}

/** "Physics › Laws of Motion" — the names below the exam down to (and including) the node. */
export function nodeTrail(maps: TreeMaps, id: string): string {
    const names: string[] = [];
    let at = maps.byId.get(id);
    while (at && at.level > 1) {
        names.unshift(at.name);
        at = at.parent_id ? maps.byId.get(at.parent_id) : undefined;
    }
    return names.join(" › ");
}

/** How many entries sit under the node (not counting it). */
export function descendantCount(maps: TreeMaps, id: string): number {
    let count = 0;
    const stack = [...(maps.children.get(id) ?? [])];
    while (stack.length) {
        const n = stack.pop()!;
        count += 1;
        stack.push(...(maps.children.get(n.id) ?? []));
    }
    return count;
}

export type NodeOption = { id: string; label: string; hint?: string };

/** Entries a node may be merged INTO: same level, same exam, not itself. */
export function mergeOptions(maps: TreeMaps, node: { id: string; level: number }): NodeOption[] {
    const out: NodeOption[] = [];
    for (const n of maps.byId.values()) {
        if (n.level !== node.level || n.id === node.id) continue;
        const trail = nodeTrail(maps, n.id);
        const cut = trail.lastIndexOf(" › ");
        out.push({ id: n.id, label: n.name, hint: cut > 0 ? trail.slice(0, cut) : undefined });
    }
    return out.sort((a, b) => byName({ name: a.label }, { name: b.label }) || (a.hint ?? "").localeCompare(b.hint ?? ""));
}

/** Entries a node may MOVE under: exactly one level above, same exam, not its current parent. */
export function moveOptions(maps: TreeMaps, node: SyllabusTreeNode): NodeOption[] {
    const out: NodeOption[] = [];
    for (const n of maps.byId.values()) {
        if (n.level !== node.level - 1 || n.id === node.parent_id || n.level < 2) continue;
        const trail = nodeTrail(maps, n.id);
        const cut = trail.lastIndexOf(" › ");
        out.push({ id: n.id, label: n.name, hint: cut > 0 ? trail.slice(0, cut) : undefined });
    }
    return out.sort((a, b) => byName({ name: a.label }, { name: b.label }) || (a.hint ?? "").localeCompare(b.hint ?? ""));
}

/* ════════════════════════════════════════════════════════════════════════
 * The picker
 * ════════════════════════════════════════════════════════════════════════ */

const MAX_SHOWN = 100;

export function NodePicker({ options, value, onChange, loading = false, placeholder = "Search…", emptyText = "Nothing to choose from." }: {
    options: NodeOption[];
    value: string | null;
    onChange: (id: string) => void;
    /** The options are still on their way. The search box is live anyway: what is typed meanwhile filters them on arrival. */
    loading?: boolean;
    placeholder?: string;
    emptyText?: string;
}) {
    const [query, setQuery] = useState("");
    const shown = useMemo(() => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const hits = words.length === 0
            ? options
            : options.filter(o => {
                const hay = `${o.label} ${o.hint ?? ""}`.toLowerCase();
                return words.every(w => hay.includes(w));
            });
        return { rows: hits.slice(0, MAX_SHOWN), more: Math.max(0, hits.length - MAX_SHOWN) };
    }, [options, query]);

    return (
        <Command shouldFilter={false} label="Choose an entry" className="rounded-xl border border-border/70">
            <CommandInput placeholder={placeholder} value={query} onValueChange={setQuery} />
            <CommandList className="max-h-[min(45vh,18rem)]" aria-busy={loading || undefined}>
                {loading ? (
                    <p className="flex items-center justify-center gap-2 px-3 py-10 text-sm text-muted-foreground" role="status">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading the syllabus…
                    </p>
                ) : shown.rows.length === 0 ? (
                    <p className="px-3 py-6 text-center text-sm text-muted-foreground" role="status">
                        {options.length === 0 ? emptyText : `Nothing matches “${query.trim()}”.`}
                    </p>
                ) : (
                    <div className="p-1">
                        {shown.rows.map(o => (
                            <CommandItem key={o.id} value={o.id} onSelect={() => onChange(o.id)} className="group items-start gap-2">
                                <Check className={cn("mt-0.5 h-4 w-4 shrink-0", o.id === value ? "opacity-100" : "opacity-0")} />
                                <span className="min-w-0 flex-1">
                                    <span className="block break-words font-medium">{o.label}</span>
                                    {o.hint && (
                                        <span className="block break-words text-xs text-muted-foreground group-data-[selected=true]:text-accent-foreground/80">
                                            {o.hint}
                                        </span>
                                    )}
                                </span>
                            </CommandItem>
                        ))}
                        {shown.more > 0 && (
                            <p className="px-2 py-2 text-[11px] text-muted-foreground">
                                {shown.more} more — keep typing to narrow it down.
                            </p>
                        )}
                    </div>
                )}
            </CommandList>
        </Command>
    );
}

/**
 * A dialog around the picker with an explicit confirm button — the merge and
 * move flows. The dialog IS the confirmation: nothing happens until the admin
 * picks a target and presses the button.
 */
export function NodeChoiceDialog({ open, onOpenChange, title, description, options, loading, confirmLabel, busy, onConfirm, consequence, confirmPhrase }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: ReactNode;
    options: NodeOption[];
    loading?: boolean;
    confirmLabel: string;
    busy?: boolean;
    onConfirm: (id: string) => void;
    /** Text under the picker once a target is chosen. */
    consequence?: (option: NodeOption) => ReactNode;
    /**
     * For a choice that is hard to take back (one exam merged into another):
     * what the admin types before the button works, and the button turns red.
     */
    confirmPhrase?: (option: NodeOption) => string;
}) {
    const [chosen, setChosen] = useState<string | null>(null);
    const [typed, setTyped] = useState("");
    const typedId = useId();
    useEffect(() => {
        if (!open) {
            setChosen(null);
            setTyped("");
        }
    }, [open]);
    // What was typed was for the old choice.
    const choose = (id: string) => {
        if (id !== chosen) setTyped("");
        setChosen(id);
    };
    const option = options.find(o => o.id === chosen) ?? null;
    const phrase = option && confirmPhrase ? confirmPhrase(option) : null;
    const fold = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
    const ready = !!option && !busy && (!phrase || fold(typed) === fold(phrase));
    const confirm = () => { if (ready && option) onConfirm(option.id); };
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl sm:w-full">
                <DialogHeader className="text-left">
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription asChild>
                        <div className="[overflow-wrap:anywhere]">{description}</div>
                    </DialogDescription>
                </DialogHeader>
                {/* Mounted from the start, loading or not: the dialog focuses its first
                    field as it opens, and a search box that arrived with the syllabus
                    left focus on Cancel — typing searched nothing, Space cancelled. */}
                <NodePicker options={options} loading={loading} value={chosen} onChange={choose} />
                {option && consequence && <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{consequence(option)}</div>}
                {phrase && (
                    <div className="space-y-1.5">
                        <label htmlFor={typedId} className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                            Type <span className="font-semibold text-foreground">{phrase}</span> to confirm
                        </label>
                        <Input
                            id={typedId}
                            autoFocus
                            value={typed}
                            onChange={(e) => setTyped(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); confirm(); } }}
                            autoComplete="off"
                            spellCheck={false}
                            className="h-9 bg-background"
                        />
                    </div>
                )}
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                    <Button variant={phrase ? "destructive" : "default"} disabled={!ready} onClick={confirm} className="gap-2">
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {confirmLabel}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
