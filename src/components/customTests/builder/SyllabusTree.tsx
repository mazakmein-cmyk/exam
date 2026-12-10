/**
 * SyllabusTree — the subjects, chapters and topics a student ticks
 * (docs/custom-tests-ux.md 3.5, 4.2, 8). The heart of the builder.
 *
 *   ☑ Everything in SSC MTS               630   whole row ticks
 *   ▣ Reasoning Ability and      48 of 137 Q     the whole line ticks, as on every row
 *     Problem Solving
 *     Hide chapters ⌃                             its own button, under the name; sticky while open
 *       ▣ Verbal Reasoning        48 of 74 Q
 *         Hide topics ⌃
 *          ☑ Analogy                       14   leaf: whole row ticks
 *       ☐ Non-verbal Reasoning          31 Q
 *         Show 3 topics ⌄
 *
 * One rule for every row: tapping the row ticks it. A row with something
 * inside carries a second, separate button under its name that says what it
 * does ("Show 2 chapters" / "Hide chapters"), so no row needs explaining.
 *
 * One tree component at every width, in plain DOM: a closed subtree is not
 * rendered at all, and only one subject is open at a time, which keeps the
 * row count far under what needs virtualising. Rows never reorder (tree.ts
 * keeps the server's order) and names wrap rather than truncate.
 *
 * It is a real ARIA tree: treeitems with aria-level / aria-expanded /
 * aria-checked (true, false, mixed), one tab stop that roves, and the keys of
 * UX 8 — ↑/↓ move, → opens or enters, ← closes or goes up, Space ticks, Enter
 * opens a parent and ticks a leaf, Home/End, and type-ahead. Each name carries
 * its count ("Coding-Decoding, 16 questions").
 *
 * A ticked node that a filter has emptied is no longer in the tree the server
 * sends; it is kept at the foot, greyed, "0 with these filters", so the
 * student can see it and untick it (UX 4.2).
 *
 * A parent whose count is larger than the rows a student can see under it
 * (questions under a topic the admin has not approved yet: the row's
 * `hiddenN`) never pretends the visible rows add up: opened, it says so in one
 * muted line under its children, "4 more here have no topic yet. Tick the
 * whole chapter to include them." (tree.ts decides the tick states).
 *
 * Every count is Inter with tabular digits, ticked or not: one face, two weights.
 * Hover tints only on devices that hover, so a tap never leaves one behind.
 *
 * Presentational over the tree index: ticking, opening and counting are
 * tree.ts's; the step wires the callbacks.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChoiceMark } from "@/components/customTests/kit";
import type { CtNodeInfo } from "@/lib/customTests/draft";
import { emptiedPicks, onlyInCategory, rowState, rowTicked } from "@/lib/customTests/tree";
import type { CtRow, CtSearchHit, CtTickState, CtTreeIndex } from "@/lib/customTests/tree";
import { NBSP, fmtInt, plural } from "@/lib/customTests/format";

const ALL = "__everything";
const EMPTIED = "__emptied:";
const TYPEAHEAD_RESET_MS = 600;

export type SyllabusTreeProps = {
    index: CtTreeIndex;
    nodes: string[];
    nodeInfo: Record<string, CtNodeInfo>;
    categories: string[];
    /** Display name of a category key, for the "CGL only" tag. */
    categoryName: (key: string) => string;
    /** "Everything in SSC MTS". */
    everythingLabel: string;
    onToggle: (mkey: string) => void;
    onEverything: () => void;
    /** Untick a node the filters have emptied (it has no row to toggle). */
    onUntickEmptied: (mkey: string) => void;
    /** Where an open subject sticks: the height of whatever is pinned above the tree. */
    stickyTop?: number;
    className?: string;
};

type Item = { key: string; level: number; parent: string | null; kind: "all" | "parent" | "leaf" | "emptied"; name: string };

const checkedAttr = (state: CtTickState): boolean | "mixed" => (state === "on" ? true : state === "mixed" ? "mixed" : false);

/** "16 questions", or "48 of 137 questions" for a part-ticked row. */
function countLabel(state: CtTickState, ticked: number, n: number): string {
    return state === "mixed" ? `${fmtInt(ticked)} of ${plural(n, "question", "questions")}` : plural(n, "question", "questions");
}

/**
 * The count pill: tabular, right-aligned, wide enough that "48 of 137 Q" never
 * shifts the name. It carries its unit ("29 Q", UX 12 rule 5: a bare 29 is a question).
 */
const Count = ({ state, ticked, n, muted }: { state: CtTickState; ticked: number; n: number; muted?: boolean }) => (
    <span
        aria-hidden="true"
        className={cn(
            "min-w-[3.25rem] shrink-0 whitespace-nowrap pr-1 text-right text-[13px] tabular-nums transition-colors duration-150",
            muted ? "text-muted-foreground/70" : state === "off" ? "text-muted-foreground" : "font-semibold text-[#5B2FE3]",
        )}
    >
        {state === "mixed" ? `${fmtInt(ticked)} of ${fmtInt(n)}${NBSP}Q` : `${fmtInt(n)}${NBSP}Q`}
    </span>
);

const SyllabusTree = ({
    index,
    nodes,
    nodeInfo,
    categories,
    categoryName,
    everythingLabel,
    onToggle,
    onEverything,
    onUntickEmptied,
    stickyTop = 0,
    className,
}: SyllabusTreeProps) => {
    const [openSubject, setOpenSubject] = useState<string | null>(null);
    const [openChapters, setOpenChapters] = useState<Set<string>>(() => new Set());
    const [active, setActive] = useState<string>(ALL);
    const refs = useRef(new Map<string, HTMLLIElement>());
    const focusNext = useRef<string | null>(null);
    const typeahead = useRef({ text: "", at: 0 });

    const emptied = useMemo(() => emptiedPicks(index, nodes, nodeInfo), [index, nodes, nodeInfo]);

    // The rows on screen, in reading order: what ↑/↓, Home/End and type-ahead walk.
    const items = useMemo(() => {
        const out: Item[] = [{ key: ALL, level: 1, parent: null, kind: "all", name: everythingLabel }];
        const push = (mkey: string, level: number, parent: string | null) => {
            const row = index.rows.get(mkey) as CtRow;
            const isParent = row.children.length > 0;
            out.push({ key: mkey, level, parent, kind: isParent ? "parent" : "leaf", name: row.name });
            const open = level === 1 ? openSubject === mkey : openChapters.has(mkey);
            if (isParent && open) for (const child of row.children) push(child, level + 1, mkey);
        };
        for (const s of index.subjects) push(s, 1, null);
        for (const pick of emptied) out.push({ key: `${EMPTIED}${pick.mkey}`, level: 1, parent: null, kind: "emptied", name: pick.name });
        return out;
    }, [index, openSubject, openChapters, emptied, everythingLabel]);

    // A row that left (its subject closed, a filter emptied it) hands the tab stop back to the top.
    const activeKey = items.some((i) => i.key === active) ? active : ALL;

    useEffect(() => {
        const key = focusNext.current;
        if (!key) return;
        focusNext.current = null;
        refs.current.get(key)?.focus();
    });

    const moveTo = useCallback((key: string) => {
        setActive(key);
        focusNext.current = key;
    }, []);

    const isOpen = (item: Item) => (item.level === 1 ? openSubject === item.key : openChapters.has(item.key));

    const setOpen = (item: Item, open: boolean) => {
        if (item.level === 1) {
            // One subject open at a time; its chapters start closed.
            setOpenSubject(open ? item.key : null);
            setOpenChapters(new Set());
        } else {
            setOpenChapters((prev) => {
                const next = new Set(prev);
                if (open) next.add(item.key);
                else next.delete(item.key);
                return next;
            });
        }
    };

    const tick = (item: Item) => {
        if (item.kind === "all") onEverything();
        else if (item.kind === "emptied") onUntickEmptied(item.key.slice(EMPTIED.length));
        else onToggle(item.key);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
        const at = items.findIndex((i) => i.key === activeKey);
        const item = items[at];
        if (!item) return;
        switch (e.key) {
            case "ArrowDown":
                if (at < items.length - 1) moveTo(items[at + 1].key);
                break;
            case "ArrowUp":
                if (at > 0) moveTo(items[at - 1].key);
                break;
            case "Home":
                moveTo(items[0].key);
                break;
            case "End":
                moveTo(items[items.length - 1].key);
                break;
            case "ArrowRight":
                if (item.kind !== "parent") break;
                if (!isOpen(item)) setOpen(item, true);
                else {
                    const first = index.rows.get(item.key)?.children[0];
                    if (first) moveTo(first);
                }
                break;
            case "ArrowLeft":
                if (item.kind === "parent" && isOpen(item)) setOpen(item, false);
                else if (item.parent) moveTo(item.parent);
                break;
            case " ":
            case "Spacebar":
                tick(item);
                break;
            case "Enter":
                if (item.kind === "parent") setOpen(item, !isOpen(item));
                else tick(item);
                break;
            default: {
                if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
                const now = Date.now();
                const t = typeahead.current;
                t.text = now - t.at > TYPEAHEAD_RESET_MS ? e.key.toLowerCase() : t.text + e.key.toLowerCase();
                t.at = now;
                // Search forward from the next row (or this one while the word grows), wrapping round.
                const start = t.text.length > 1 ? at : at + 1;
                const order = [...items.slice(start), ...items.slice(0, start)];
                const hit = order.find((i) => i.name.toLowerCase().startsWith(t.text));
                if (hit) moveTo(hit.key);
                break;
            }
        }
        e.preventDefault();
    };

    const setRef = (key: string) => (el: HTMLLIElement | null) => {
        if (el) refs.current.set(key, el);
        else refs.current.delete(key);
    };

    const focusProps = (key: string) => ({
        ref: setRef(key),
        "data-key": key,
        tabIndex: key === activeKey ? 0 : -1,
        onFocus: (e: FocusEvent<HTMLLIElement>) => {
            if (e.target === e.currentTarget) setActive(key);
        },
    });

    // The ring is drawn on the row itself, not on the whole subtree the treeitem holds.
    const ITEM = "outline-none [&:focus-visible>div:first-child]:ring-2 [&:focus-visible>div:first-child]:ring-inset [&:focus-visible>div:first-child]:ring-ring";

    const renderRow = (mkey: string, level: number): ReactNode => {
        const row = index.rows.get(mkey) as CtRow;
        const state = rowState(index, mkey, nodes, nodeInfo);
        const ticked = state === "mixed" ? rowTicked(index, mkey, nodes, nodeInfo) : row.n;
        const isParent = row.children.length > 0;
        const open = isParent && (level === 1 ? openSubject === mkey : openChapters.has(mkey));
        const only = onlyInCategory(row, categories);
        const name = `${row.name}, ${countLabel(state, ticked, row.n)}${only ? `, ${categoryName(only)} only` : ""}`;
        const indent = (level - 1) * 16;
        // Questions under this row that no visible child holds (tree.ts's per-row
        // number; read defensively, a tree from before it simply has none).
        const hidden = isParent ? Math.max(0, Number(row.hiddenN) || 0) : 0;
        const item: Item = { key: mkey, level, parent: row.parent, kind: isParent ? "parent" : "leaf", name: row.name };

        // A parent's opener says what it does, in the words the sections editor
        // uses ("Show 2 chapters" / "Hide chapters", UX 12 rules 2 and 4). It is a
        // button of its own under the name: the line above it ticks, like every row.
        const kids = level === 1 ? "chapters" : "topics";
        const label = (
            <span className={cn("min-w-0 flex-1", isParent ? "pb-0.5 pt-2.5" : "py-2.5")}>
                <span className={cn("block text-[15px] leading-snug text-foreground", level === 1 ? "font-semibold" : "font-medium")}>{row.name}</span>
                {only && <span className="mt-0.5 block text-xs text-muted-foreground">{`${categoryName(only)} only`}</span>}
            </span>
        );

        return (
            <li
                key={mkey}
                role="treeitem"
                aria-level={level}
                aria-expanded={isParent ? open : undefined}
                aria-checked={checkedAttr(state)}
                aria-label={name}
                className={ITEM}
                {...focusProps(mkey)}
            >
                {isParent ? (
                    <div
                        className={cn(
                            "bg-card transition-colors",
                            open && level === 1 && "sticky z-10 border-b border-border/60 shadow-[0_6px_12px_-10px_rgba(15,23,42,0.25)]",
                        )}
                        style={open && level === 1 ? { top: stickyTop } : undefined}
                    >
                        <div
                            data-part="tick"
                            onClick={() => onToggle(mkey)}
                            className="flex min-h-11 cursor-pointer items-center gap-3 pr-2 transition-colors [@media(hover:hover)]:hover:bg-muted/40"
                            style={{ paddingLeft: indent + 14 }}
                        >
                            <ChoiceMark kind="check" checked={checkedAttr(state)} />
                            {label}
                            <Count state={state} ticked={ticked} n={row.n} />
                        </div>
                        {/* Under the name, level with it: the box's 20 px and the 12 px gap. */}
                        <div className="-mt-1 flex pb-1.5 pr-2" style={{ paddingLeft: indent + 14 + 32 - 8 }}>
                            <span
                                data-part="open"
                                onClick={(e: MouseEvent) => {
                                    e.stopPropagation();
                                    setOpen(item, !open);
                                }}
                                className="inline-flex h-8 cursor-pointer items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-[#5B2FE3] transition-colors [@media(hover:hover)]:hover:bg-[#6C3EF4]/10"
                            >
                                {open ? `Hide ${kids}` : `Show ${plural(row.children.length, level === 1 ? "chapter" : "topic", kids)}`}
                                <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} />
                            </span>
                        </div>
                    </div>
                ) : (
                    <div
                        data-part="tick"
                        onClick={() => onToggle(mkey)}
                        className="flex min-h-12 cursor-pointer items-center gap-3 pr-2 transition-colors [@media(hover:hover)]:hover:bg-muted/40"
                        style={{ paddingLeft: indent + 14 }}
                    >
                        <ChoiceMark kind="check" checked={checkedAttr(state)} />
                        {label}
                        <Count state={state} ticked={ticked} n={row.n} />
                    </div>
                )}
                {open && (
                    <ul role="group" className="duration-150 animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none">
                        {row.children.map((child) => renderRow(child, level + 1))}
                    </ul>
                )}
                {open && hidden > 0 && (
                    <p className="border-t border-border/60 py-2.5 pr-4 text-[13px] leading-snug text-muted-foreground [text-wrap:pretty]" style={{ paddingLeft: indent + 62 }}>
                        {plural(hidden, "more here has", "more here have")} no topic yet. Tick the whole {level === 1 ? "subject" : "chapter"} to include{" "}
                        {hidden === 1 ? "it" : "them"}.
                    </p>
                )}
            </li>
        );
    };

    const everythingOn = nodes.length === 0;

    return (
        <ul role="tree" aria-label="Subjects, chapters and topics" onKeyDown={onKeyDown} className={cn("divide-y divide-border/60", className)}>
            <li
                role="treeitem"
                aria-level={1}
                aria-checked={everythingOn}
                aria-label={`${everythingLabel}, ${plural(index.total, "question", "questions")}`}
                className={ITEM}
                {...focusProps(ALL)}
            >
                <div data-part="tick" onClick={onEverything} className="flex min-h-14 cursor-pointer items-center gap-3 pl-3.5 pr-2 transition-colors [@media(hover:hover)]:hover:bg-muted/40">
                    <ChoiceMark kind="check" checked={everythingOn} />
                    <span className="min-w-0 flex-1 py-2.5 text-[15px] font-semibold leading-snug text-foreground">{everythingLabel}</span>
                    <Count state={everythingOn ? "on" : "off"} ticked={index.total} n={index.total} />
                </div>
            </li>
            {index.subjects.map((s) => renderRow(s, 1))}
            {emptied.map((pick) => {
                const key = `${EMPTIED}${pick.mkey}`;
                const path = nodeInfo[Object.keys(nodeInfo).find((id) => nodeInfo[id].mkey === pick.mkey) ?? ""]?.pathNames ?? [];
                return (
                    <li
                        key={key}
                        role="treeitem"
                        aria-level={1}
                        aria-checked={true}
                        aria-label={`${pick.name}, 0 with these filters`}
                        className={ITEM}
                        {...focusProps(key)}
                    >
                        <div data-part="tick" onClick={() => onUntickEmptied(pick.mkey)} className="flex min-h-14 cursor-pointer items-center gap-3 pl-3.5 pr-2 opacity-60">
                            <ChoiceMark kind="check" checked={true} muted />
                            <span className="min-w-0 flex-1 py-2.5">
                                <span className="block text-[15px] font-medium leading-snug text-foreground">{pick.name}</span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                    {path.length > 0 && `${path.join(" › ")} · `}0 with these filters
                                </span>
                            </span>
                            <Count state="off" ticked={0} n={0} muted />
                        </div>
                    </li>
                );
            })}
        </ul>
    );
};

export default SyllabusTree;

// ── Search results (UX 3.5): a flat list of tick rows, the path under each ──

export type TopicSearchResultsProps = {
    query: string;
    result: { count: number; hits: CtSearchHit[] };
    index: CtTreeIndex;
    nodes: string[];
    nodeInfo: Record<string, CtNodeInfo>;
    onToggle: (mkey: string) => void;
    className?: string;
};

export const TopicSearchResults = ({ query, result, index, nodes, nodeInfo, onToggle, className }: TopicSearchResultsProps) => {
    const [active, setActive] = useState(0);
    const refs = useRef<(HTMLButtonElement | null)[]>([]);
    const shown = result.hits;
    const at = Math.min(active, Math.max(0, shown.length - 1));

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        let next = at;
        if (e.key === "ArrowDown") next = Math.min(shown.length - 1, at + 1);
        else if (e.key === "ArrowUp") next = Math.max(0, at - 1);
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = shown.length - 1;
        else return;
        e.preventDefault();
        setActive(next);
        refs.current[next]?.focus();
    };

    return (
        <div className={cn("space-y-2", className)}>
            <p aria-live="polite" className="text-sm font-medium text-muted-foreground">
                {shown.length === 0 ? `No topic called “${query.trim()}”. Try a shorter word.` : plural(result.count, "match", "matches")}
            </p>
            {shown.length > 0 && (
                <div role="group" aria-label={`Topics matching ${query.trim()}`} onKeyDown={onKeyDown} className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-card">
                    {shown.map((hit, i) => {
                        const state = rowState(index, hit.mkey, nodes, nodeInfo);
                        const ticked = state === "mixed" ? rowTicked(index, hit.mkey, nodes, nodeInfo) : hit.n;
                        return (
                            <button
                                key={hit.mkey}
                                ref={(el) => (refs.current[i] = el)}
                                type="button"
                                role="checkbox"
                                aria-checked={checkedAttr(state)}
                                aria-label={`${hit.name}, ${countLabel(state, ticked, hit.n)}${hit.path.length ? `, in ${hit.path.join(", ")}` : ""}`}
                                tabIndex={i === at ? 0 : -1}
                                onFocus={() => setActive(i)}
                                onClick={() => onToggle(hit.mkey)}
                                className="flex min-h-14 w-full items-center gap-3 px-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted/40"
                            >
                                <ChoiceMark kind="check" checked={checkedAttr(state)} />
                                <span className="min-w-0 flex-1 py-2.5">
                                    <span className="block text-[15px] font-medium leading-snug text-foreground">{hit.name}</span>
                                    {hit.path.length > 0 && <span className="mt-0.5 block text-xs text-muted-foreground">{hit.path.join(" › ")}</span>}
                                </span>
                                <Count state={state} ticked={ticked} n={hit.n} />
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
