/**
 * ExamPickerList — which exam (category) the questions come from, grouped by
 * exam group (UX 3.4, and the hub's "START FAST IN" drawer, 3.1).
 *
 *   (SSC 1,132) (Banking 2,140) (Railways …) →      group chips, scroll sideways
 *   ☑ SSC MTS                              630      the chosen group's exams
 *     7 papers
 *
 * `single` (the hub drawer) is a radio list; `multi` (the builder's exam step)
 * ticks. A test is one exam group: in multi mode a tick in a group other than
 * the ticked ones goes to `onGroupConflict` (the screen asks "Switch to
 * Banking?"), or, without that callback, replaces the selection.
 *
 * Only what the bank holds is listed (custom_test_bank drops empty groups and
 * categories), counts in the category's largest language. A "Search exams"
 * field appears over a group of more than 12.
 */
import { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CtBankCategory, CtBankGroup } from "@/lib/customTests/types";
import ChoiceMark from "./ChoiceMark";
import { formatCount } from "./helpers";

export type ExamPickerListProps = {
    groups: CtBankGroup[];
    mode: "single" | "multi";
    /** Category keys. */
    selected: string[];
    onChange: (keys: string[]) => void;
    onGroupConflict?: (pick: { key: string; group: CtBankGroup }) => void;
    /**
     * The group to open on (its id, or "slug:<slug>" for the stand-in Others).
     * Without it: the group of the first ticked exam, else the group that
     * holds the most questions — the likeliest one, not whichever the admin
     * listed first.
     */
    initialGroup?: string | null;
    /**
     * "cards" (the builder's exam step, UX 3.4): from 768 px the rows become
     * checkbox cards in a 2-column grid (3 from 1024), so a wide screen is not a
     * phone list stretched across it. Below 768 it is the list either way.
     */
    layout?: "list" | "cards";
    className?: string;
};

const SEARCH_FROM = 13;

const fold = (s: string) =>
    s
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .trim();

const groupKey = (g: CtBankGroup) => g.id ?? `slug:${g.slug}`;

const groupTotal = (g: CtBankGroup) => g.categories.reduce((sum, c) => sum + (Number(c.questions) || 0), 0);

/** The largest group; on a tie the earlier one, so the admin's order still decides. */
function largestGroup(groups: CtBankGroup[]): CtBankGroup | undefined {
    let best: CtBankGroup | undefined;
    for (const g of groups) if (!best || groupTotal(g) > groupTotal(best)) best = g;
    return best;
}

const ExamPickerList = ({ groups, mode, selected, onChange, onGroupConflict, initialGroup, layout = "list", className }: ExamPickerListProps) => {
    const cards = layout === "cards";
    const name = useId();
    const groupOf = useMemo(() => {
        const map = new Map<string, CtBankGroup>();
        for (const g of groups) for (const c of g.categories) map.set(c.key, g);
        return map;
    }, [groups]);

    const [activeKey, setActiveKey] = useState<string | null>(() => {
        const asked = initialGroup ? groups.find((g) => groupKey(g) === initialGroup) : undefined;
        const start = asked ?? selected.map((k) => groupOf.get(k)).find(Boolean) ?? largestGroup(groups);
        return start ? groupKey(start) : null;
    });
    const [query, setQuery] = useState("");
    const active = groups.find((g) => groupKey(g) === activeKey) ?? largestGroup(groups);

    if (!active) return null;

    const searchable = active.categories.length >= SEARCH_FROM;
    const q = searchable ? fold(query) : "";
    const rows = q ? active.categories.filter((c) => fold(c.name).includes(q)) : active.categories;
    const tickedGroups = new Set(selected.map((k) => groupOf.get(k)).filter(Boolean).map((g) => groupKey(g as CtBankGroup)));

    const pick = (category: CtBankCategory) => {
        if (mode === "single") return onChange([category.key]);
        if (selected.includes(category.key)) return onChange(selected.filter((k) => k !== category.key));
        const others = selected.filter((k) => groupOf.get(k) && groupKey(groupOf.get(k) as CtBankGroup) !== groupKey(active));
        if (others.length > 0) {
            if (onGroupConflict) return onGroupConflict({ key: category.key, group: active });
            return onChange([category.key]);
        }
        onChange([...selected, category.key]);
    };

    return (
        <div className={cn("space-y-3", className)}>
            {groups.length > 1 && (
                <div role="group" className="no-scrollbar flex gap-2 overflow-x-auto py-1" aria-label="Exam groups">
                    {groups.map((g) => {
                        const on = groupKey(g) === groupKey(active);
                        const total = groupTotal(g);
                        return (
                            <button
                                key={groupKey(g)}
                                type="button"
                                aria-pressed={on}
                                onClick={() => {
                                    setActiveKey(groupKey(g));
                                    setQuery("");
                                }}
                                className={cn(
                                    "relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors",
                                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                    on ? "border-[#6C3EF4] bg-[#6C3EF4] text-white" : "border-border bg-card text-foreground [@media(hover:hover)]:hover:border-[#6C3EF4]/40",
                                )}
                            >
                                {g.name}
                                <span className={cn("text-xs font-medium tabular-nums", on ? "text-white/80" : "text-muted-foreground")}>
                                    {formatCount(total)}
                                    <span aria-hidden="true">&nbsp;Q</span>
                                    <span className="sr-only"> questions</span>
                                </span>
                                {!on && tickedGroups.has(groupKey(g)) && (
                                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#6C3EF4]">
                                        <span className="sr-only">(has picks)</span>
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {searchable && (
                <div className="relative">
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search exams"
                        aria-label="Search exams"
                        className="h-11 w-full rounded-xl border border-input bg-card pl-10 pr-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
                    />
                </div>
            )}

            <div
                role={mode === "single" ? "radiogroup" : "group"}
                aria-label={active.name}
                className={cn(
                    "divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-card",
                    cards && "md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:overflow-visible md:rounded-none md:border-0 md:bg-transparent lg:grid-cols-3",
                )}
            >
                {rows.map((c) => {
                    const checked = selected.includes(c.key);
                    return (
                        <label
                            key={c.key}
                            className={cn(
                                "flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors",
                                cards && cn("md:min-h-[72px] md:rounded-xl md:border", checked ? "md:border-[#6C3EF4]" : "md:border-border/60 md:bg-card"),
                                "has-[:focus-visible]:bg-[#6C3EF4]/[0.04] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring",
                                checked ? "bg-[#6C3EF4]/[0.04]" : "[@media(hover:hover)]:hover:bg-muted/50",
                            )}
                        >
                            <input
                                type={mode === "single" ? "radio" : "checkbox"}
                                name={name}
                                value={c.key}
                                checked={checked}
                                onChange={() => pick(c)}
                                className="sr-only"
                            />
                            <ChoiceMark kind={mode === "single" ? "radio" : "check"} checked={checked} />
                            <span className="min-w-0 flex-1">
                                <span className="block break-words text-[15px] font-medium leading-snug text-foreground">{c.name}</span>
                                <span className="block text-xs text-muted-foreground">{c.papers === 1 ? "1 paper" : `${formatCount(c.papers)} papers`}</span>
                            </span>
                            <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                                {/* "120 Q", never a bare 120 (UX 12 rule 5); read out in full. */}
                                {formatCount(c.questions)}
                                <span aria-hidden="true">&nbsp;Q</span>
                                <span className="sr-only"> questions</span>
                            </span>
                        </label>
                    );
                })}
                {rows.length === 0 && (
                    <p role="status" className="px-4 py-4 text-sm text-muted-foreground">
                        No exam called "{query.trim()}". Try a shorter word.
                    </p>
                )}
            </div>
        </div>
    );
};

export default ExamPickerList;
