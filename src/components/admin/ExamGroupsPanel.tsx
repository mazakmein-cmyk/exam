/**
 * ExamGroupsPanel — the admin Settings card for exam groups: the layer above
 * exam categories that the library's group filter offers (Engineering,
 * Banking & Insurance, SSC …), and the keyword rules that file a new category
 * into one by themselves.
 *
 *   Groups   add, rename inline, reorder with the arrows, delete with Undo.
 *            "Others" is the system catch-all: always last, never renamed or
 *            deleted.
 *   Rules    "keyword → group" rows, collapsed by default (the migration seeds
 *            about two hundred). Adding one files the categories still in
 *            Others that it matches, at once; Re-run rules does the same for
 *            every rule.
 *
 * State lives in the console (src/pages/AdminDashboard.tsx) and is shared with
 * the Exam categories panel beside this one: every write goes through
 * src/lib/adminExamGroups.ts, then hands the parent the whole next list. On a
 * database without 20261202000000_exam_groups.sql (groupsKnown false) the
 * card is one calm line naming the file, and nothing is called; after a
 * console load that failed (groupsKnown null) it says only that.
 *
 * Also exported, for that panel: the props shape both share, the group picker
 * with its "New group…" option, and the few helpers both write state with or
 * judge a typed name by.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { toast } from "sonner";
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    Check,
    ChevronRight,
    CircleAlert,
    DatabaseZap,
    Inbox,
    Layers,
    Loader2,
    Pencil,
    Plus,
    RefreshCw,
    Search,
    Trash2,
    X,
    type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
    EXAM_GROUPS_MIGRATION,
    MAX_GROUP_NAME_LENGTH,
    OTHERS_GROUP_NAME,
    type ExamCategoryRow,
    type ExamGroup,
    type ExamGroupRule,
    buildCategoryGroupIndex,
    categoryKey,
    findGroupByName,
    findOthersGroup,
    groupCategories,
    groupKey,
    groupNorm,
    groupOfCategory,
    isOthersGroup,
    matchGroupRule,
    normalizeRuleKeyword,
    orderGroups,
    tidyName,
} from "@/lib/examGroups";
import {
    type DeletedExamGroup,
    addExamGroup,
    addExamGroupRule,
    deleteExamGroup,
    deleteExamGroupRule,
    loadExamGroupSettings,
    refileExamCategories,
    renameExamGroup,
    reorderExamGroups,
    setExamCategoryGroup,
} from "@/lib/adminExamGroups";

/* ── Shared with ExamCategoriesPanel ───────────────────────────────────── */

/** The one props shape both Settings panels take: the console wires them the same way. */
export type ExamGroupsPanelProps = {
    categories: ExamCategoryRow[];
    onCategoriesChange: (next: ExamCategoryRow[]) => void;
    groups: ExamGroup[];
    onGroupsChange: (next: ExamGroup[]) => void;
    rules: ExamGroupRule[];
    onRulesChange: (next: ExamGroupRule[]) => void;
    loading: boolean;
    /** Admin exam rows; only counted when they carry exam_category. */
    exams: { exam_category?: string | null }[];
    examCategoriesKnown: boolean;
    /**
     * false until 20261202000000_exam_groups.sql is pasted; groups and rules
     * are then []. null when the console's load failed: nothing is known about
     * the migration, so nothing may say it is missing. Both falsy values give
     * the panels the behaviour they had before groups existed.
     */
    groupsKnown: boolean | null;
};

/**
 * A list the panel both shows and writes. The parent owns it, but a flow that
 * writes twice (add a category, then the rule it taught) must build its second
 * write on the first even before the parent has re-rendered — a fast reply can
 * come back before React does. So a write lands in the ref at once, and a new
 * list from the parent replaces it.
 *
 * One ref per parent setter, not one per panel: both Settings panels write the
 * console's lists through the same setters, and two replies can land in one
 * turn, one in each panel, before React renders either. Built on a copy of
 * the last render each, the second write would drop the first — a refused
 * move's jump back, overwritten by a rule that filed a category in the other
 * panel. Sharing the ref, the second builds on the first. (A parent that
 * hands over a new function every render gets a ref per render, which is the
 * per-panel behaviour again, never worse.)
 */
const syncedRefs = new WeakMap<object, { current: unknown; seen: unknown }>();

export function useSynced<T>(prop: T, onChange: (next: T) => void): [MutableRefObject<T>, (next: T) => void] {
    let shared = syncedRefs.get(onChange) as { current: T; seen: T } | undefined;
    if (!shared) {
        shared = { current: prop, seen: prop };
        syncedRefs.set(onChange, shared);
    } else if (shared.seen !== prop) {
        shared.seen = prop;
        shared.current = prop;
    }
    const value = useRef(shared);
    value.current = shared;
    const change = useRef(onChange);
    change.current = onChange;
    const set = useCallback((next: T) => {
        value.current.current = next;
        change.current(next);
    }, []);
    return [shared, set];
}

/**
 * Replace the rule with the same id or keyword (a repointed keyword keeps its
 * id on the server), else append — newest last, the server's created_at order,
 * which is the matcher's tie-break.
 */
export const upsertRule = (list: ExamGroupRule[], rule: ExamGroupRule): ExamGroupRule[] => {
    const at = list.findIndex(r => r.id === rule.id || r.keyword === rule.keyword);
    if (at < 0) return [...list, rule];
    return list
        .map((r, i) => (i === at ? rule : r))
        .filter((r, i) => i === at || (r.id !== rule.id && r.keyword !== rule.keyword));
};

/**
 * "JEE Mains" next to "JEE Main", "Railway" next to "Railways": not blocked,
 * but worth a second look. One rule for both panels' "Looks like …" warning.
 */
export const looseNameKey = (name: string) => groupKey(name).replace(/s$/, "");

export const repointCategories = <T extends ExamCategoryRow>(list: T[], ids: string[], groupId: string | null): T[] => {
    const moved = new Set(ids);
    return list.map(c => (moved.has(c.id) ? { ...c, group_id: groupId } : c));
};

export type GroupChoice =
    /** An existing group, or a name offered in the list although it is not a group yet. */
    | { mode: "list"; name: string }
    /** "New group…": the admin is typing a name. */
    | { mode: "new"; name: string };

/**
 * What a choice files under: an existing group's own spelling (so "engineering"
 * typed as a new name is just Engineering), or a new name. `error` when
 * "New group…" has no usable name yet; `name` is "" when nothing is chosen.
 */
export function resolveGroupChoice(choice: GroupChoice, groups: ExamGroup[]): { name: string; isNew: boolean; error: string | null } {
    const typed = tidyName(choice.name);
    if (choice.mode === "new") {
        if (!typed || !groupKey(typed)) return { name: "", isNew: false, error: "Type the new group's name." };
        if (typed.length > MAX_GROUP_NAME_LENGTH) return { name: "", isNew: false, error: `Keep the group name under ${MAX_GROUP_NAME_LENGTH} characters.` };
    }
    if (!typed || !groupKey(typed)) return { name: "", isNew: false, error: null };
    const existing = findGroupByName(typed, groups);
    return { name: existing?.name ?? typed, isNew: !existing, error: null };
}

const NEW_GROUP_VALUE = "__new_group__";

/**
 * A compact group picker: every group in admin order, optionally a name that
 * is not a group yet (offered as "<name> (new)" — the AI's suggestion), and
 * "New group…", which opens an inline name field beside it. Controlled: the
 * caller keeps the choice. Inside a form, Enter in the name field submits it,
 * as it does in the row's main field.
 */
export function GroupChooser({
    groups,
    choice,
    onChoiceChange,
    extraName,
    label,
    placeholder = "Pick a group",
    invalid = false,
    disabled = false,
    onCancelNew,
    className,
}: {
    groups: ExamGroup[];
    choice: GroupChoice;
    onChoiceChange: (next: GroupChoice) => void;
    extraName?: string | null;
    label: string;
    placeholder?: string;
    invalid?: boolean;
    disabled?: boolean;
    /** Escape in the name field; the caller decides what "back" means. */
    onCancelNew?: () => void;
    className?: string;
}) {
    const nameRef = useRef<HTMLInputElement>(null);
    const focusName = useRef(false);

    // Every name the list must offer although no such group exists: the
    // suggestion, and the current pick (a Select shows nothing for a value
    // that has no item).
    const extras: string[] = [];
    for (const raw of [extraName, choice.mode === "list" ? choice.name : null]) {
        const name = raw ? tidyName(raw) : "";
        if (!name || !groupKey(name) || findGroupByName(name, groups)) continue;
        if (!extras.some(e => groupKey(e) === groupKey(name))) extras.push(name);
    }
    const listed = choice.mode === "list" ? findGroupByName(choice.name, groups) : null;
    const value = choice.mode === "new"
        ? NEW_GROUP_VALUE
        : listed ? `g:${listed.id}`
            : groupKey(choice.name) ? `n:${groupKey(choice.name)}`
                : "";

    const pick = (next: string) => {
        if (next === NEW_GROUP_VALUE) {
            focusName.current = true;
            onChoiceChange({ mode: "new", name: "" });
            return;
        }
        const group = groups.find(g => `g:${g.id}` === next);
        if (group) {
            onChoiceChange({ mode: "list", name: group.name });
            return;
        }
        const extra = extras.find(e => `n:${groupKey(e)}` === next);
        if (extra) onChoiceChange({ mode: "list", name: extra });
    };

    return (
        <div className={cn("flex min-w-0 flex-wrap items-center gap-1.5", className)}>
            <Select value={value} onValueChange={pick} disabled={disabled}>
                <SelectTrigger
                    aria-label={label}
                    className={cn(
                        "h-8 w-auto min-w-[7.5rem] max-w-[13rem] gap-1.5 rounded-lg px-2.5 text-xs focus:ring-offset-0",
                        invalid && choice.mode !== "new" && "border-red-300",
                    )}
                >
                    <SelectValue placeholder={placeholder} />
                </SelectTrigger>
                <SelectContent
                    className="max-h-72"
                    onCloseAutoFocus={(event) => {
                        // "New group…" was picked: the name field, not the trigger, takes the focus.
                        if (!focusName.current) return;
                        focusName.current = false;
                        event.preventDefault();
                        nameRef.current?.focus();
                    }}
                >
                    {extras.map(name => (
                        <SelectItem key={`n:${groupKey(name)}`} value={`n:${groupKey(name)}`}>{name} (new)</SelectItem>
                    ))}
                    {groups.map(g => (
                        <SelectItem key={g.id} value={`g:${g.id}`}>{g.name}</SelectItem>
                    ))}
                    <SelectSeparator />
                    <SelectItem value={NEW_GROUP_VALUE}>New group…</SelectItem>
                </SelectContent>
            </Select>
            {choice.mode === "new" && (
                <input
                    ref={nameRef}
                    value={choice.name}
                    onChange={(e) => onChoiceChange({ mode: "new", name: e.target.value })}
                    onKeyDown={(e) => {
                        if (e.key !== "Escape") return;
                        e.preventDefault();
                        e.stopPropagation();
                        onCancelNew?.();
                    }}
                    disabled={disabled}
                    placeholder="New group name"
                    aria-label="New group name"
                    aria-invalid={invalid}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={MAX_GROUP_NAME_LENGTH + 10}
                    className={cn(
                        "h-8 w-40 min-w-0 rounded-lg border bg-background px-2.5 text-xs text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus:ring-2",
                        invalid ? "border-red-300 focus:ring-red-200" : "border-input focus:ring-primary/25",
                    )}
                />
            )}
        </div>
    );
}

/* ── This panel ────────────────────────────────────────────────────────── */

/** The database refuses longer keywords (admin_add_exam_group_rule). */
const MAX_KEYWORD_LENGTH = 50;
const OTHERS_CATEGORY_KEY = categoryKey(OTHERS_GROUP_NAME);

type Tone = "error" | "warn" | "ok" | "muted";
const TONE_TEXT: Record<Tone, string> = {
    error: "text-red-600",
    warn: "text-amber-700",
    ok: "text-emerald-700",
    muted: "text-muted-foreground",
};
const TONE_ICON: Record<Tone, LucideIcon | null> = { error: AlertCircle, warn: CircleAlert, ok: Check, muted: null };

/**
 * The card, in every state. min-w-0 because the console lays its Settings
 * cards out in a grid whose column grows to the widest card's min-content,
 * and a truncated name still counts there at full width: one long group name
 * (fifty characters are allowed) or rule would push the whole tab past a
 * phone's edge instead of truncating.
 */
const CARD = "min-w-0 rounded-2xl border border-border/70 bg-card shadow-xs";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

type GroupVerdict =
    | { kind: "empty" }
    | { kind: "too-long" }
    | { kind: "duplicate"; match: ExamGroup }
    | { kind: "similar"; match: ExamGroup }
    | { kind: "new" };

const judgeGroup = (draft: string, list: ExamGroup[]): GroupVerdict => {
    const name = tidyName(draft);
    if (!name || !groupKey(name)) return { kind: "empty" };
    if (name.length > MAX_GROUP_NAME_LENGTH) return { kind: "too-long" };
    const exact = findGroupByName(name, list);
    if (exact) return { kind: "duplicate", match: exact };
    const loose = looseNameKey(name);
    const similar = list.find(g => looseNameKey(g.name) === loose);
    if (similar) return { kind: "similar", match: similar };
    return { kind: "new" };
};

/** Why `name` cannot become `group`'s name, or null. The database says the same things. */
const renameProblem = (name: string, group: ExamGroup, list: ExamGroup[]): string | null => {
    if (!name || !groupKey(name)) return "The name cannot be empty.";
    if (name.length > MAX_GROUP_NAME_LENGTH) return `Keep it under ${MAX_GROUP_NAME_LENGTH} characters.`;
    const clash = list.find(g => g.id !== group.id && groupKey(g.name) === groupKey(name));
    return clash ? `“${clash.name}” already exists.` : null;
};

/** The ordinary groups' ids in admin order: what admin_reorder_exam_groups takes. */
const movableIds = (list: ExamGroup[]) => orderGroups(list).filter(g => !isOthersGroup(g)).map(g => g.id);

/** sort_order as admin_reorder_exam_groups writes it (position × 10), so the next read agrees. */
const withOrder = (list: ExamGroup[], ids: string[]): ExamGroup[] => {
    const order = new Map(ids.map((id, i) => [id, (i + 1) * 10]));
    return orderGroups(list.map(g => (order.has(g.id) ? { ...g, sort_order: order.get(g.id)! } : g)));
};

/** A category reads as "Others" when its group is Others, missing, or one the list does not know. */
const sitsInOthers = (category: ExamCategoryRow, othersId: string | null, known: Map<string, ExamGroup>) =>
    !category.group_id || category.group_id === othersId || !known.has(category.group_id);

/**
 * A step of writes sent together, judged only once every one of them has
 * landed: a re-read after a failure must come after all of them, not race
 * the ones still out. The refusals, in the order the writes went out.
 */
const refusals = (results: PromiseSettledResult<unknown>[]): unknown[] =>
    results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map(r => r.reason);

/**
 * The ordinary groups' order with a restored group back where it sat before
 * its delete: right after the nearest group that sat above it and is still
 * here, else right before the nearest that sat below it. Every other group
 * keeps the place it has now, so an arrow click made since the delete stands.
 */
const placeBack = (order: string[], id: string, before: string[], oldId: string): string[] => {
    const rest = order.filter(x => x !== id);
    const at = before.indexOf(oldId);
    const above = at < 0 ? undefined : before.slice(0, at).reverse().find(x => rest.includes(x));
    const below = at < 0 ? undefined : before.slice(at + 1).find(x => rest.includes(x));
    const index = above ? rest.indexOf(above) + 1 : below ? rest.indexOf(below) : rest.length;
    return [...rest.slice(0, index), id, ...rest.slice(index)];
};

/**
 * Back to a form's field for the next entry once its write lands — unless
 * the admin went on to something else while it was out (a rename, a rule,
 * the other panel): their typing must not jump fields.
 */
const refocusField = (form: HTMLFormElement | null, field: HTMLInputElement | null) => {
    const active = document.activeElement;
    if (!active || active === document.body || form?.contains(active)) field?.focus();
};

const RowAction = ({ icon: Icon, label, onClick, disabled, danger, busy, buttonRef }: {
    icon: LucideIcon;
    label: string;
    onClick: () => void;
    disabled?: boolean;
    danger?: boolean;
    busy?: boolean;
    buttonRef?: (el: HTMLButtonElement | null) => void;
}) => (
    <button
        ref={buttonRef}
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        title={label}
        className={cn(
            "rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30",
            danger && "hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10",
        )}
    >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />}
    </button>
);

const StatusLine = ({ id, tone, children }: { id?: string; tone: Tone; children: ReactNode }) => {
    const Icon = TONE_ICON[tone];
    return (
        <p id={id} aria-live="polite" className={cn("flex min-h-[20px] items-start gap-1.5 px-1 text-xs", TONE_TEXT[tone])}>
            {Icon && <Icon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
        </p>
    );
};

const PanelHeader = ({ stats }: { stats: ReactNode }) => (
    <header className="flex items-start gap-3 border-b border-border/60 p-4 sm:p-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Layers className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-foreground">Exam groups</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
                The layer above categories: what the library's group filter offers.
            </p>
        </div>
        {stats}
    </header>
);

export default function ExamGroupsPanel({
    categories,
    onCategoriesChange,
    groups,
    onGroupsChange,
    rules,
    onRulesChange,
    loading,
    exams,
    examCategoriesKnown,
    groupsKnown,
}: ExamGroupsPanelProps) {
    const [cats, setCats] = useSynced(categories, onCategoriesChange);
    const [grps, setGrps] = useSynced(groups, onGroupsChange);
    const [rls, setRls] = useSynced(rules, onRulesChange);

    const [draft, setDraft] = useState("");
    const [adding, setAdding] = useState(false);
    const [flash, setFlash] = useState<string | null>(null);
    const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
    const [renaming, setRenaming] = useState(false);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [focusArrow, setFocusArrow] = useState<{ id: string; dir: "up" | "down" } | null>(null);
    const [rulesOpen, setRulesOpen] = useState(false);
    const [ruleDraft, setRuleDraft] = useState("");
    const [ruleChoice, setRuleChoice] = useState<GroupChoice>({ mode: "list", name: "" });
    const [ruleAdding, setRuleAdding] = useState(false);
    // Every rule whose delete is still out: one landing must not end another's busy state.
    const [ruleRemoving, setRuleRemoving] = useState<ReadonlySet<string>>(() => new Set());
    const [ruleFilter, setRuleFilter] = useState("");
    const [refiling, setRefiling] = useState(false);
    const [refocusRename, setRefocusRename] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const ruleInputRef = useRef<HTMLInputElement>(null);
    const groupFormRef = useRef<HTMLFormElement>(null);
    const ruleFormRef = useRef<HTMLFormElement>(null);
    const rowRefs = useRef(new Map<string, HTMLLIElement>());
    const arrowRefs = useRef(new Map<string, HTMLButtonElement>());
    const renameRefs = useRef(new Map<string, HTMLButtonElement>());
    // Reorders go out one at a time, in click order: two orders in flight
    // could land the wrong way round and leave the server on the older one.
    const reorderQueue = useRef<Promise<void>>(Promise.resolve());

    const ordered = useMemo(() => orderGroups(groups), [groups]);
    const byId = useMemo(() => new Map(groups.map(g => [g.id, g])), [groups]);
    const others = useMemo(() => findOthersGroup(groups), [groups]);
    const movable = useMemo(() => ordered.filter(g => !isOthersGroup(g)), [ordered]);
    const verdict = useMemo(() => judgeGroup(draft, groups), [draft, groups]);

    const categoryCounts = useMemo(
        () => new Map(groupCategories(categories, groups).map(s => [s.group.id, s.categories.length])),
        [categories, groups],
    );

    // Exams per group through the same lookup the library's filter uses, so an
    // exam whose category the list no longer knows counts under Others here too.
    const examCounts = useMemo(() => {
        if (!examCategoriesKnown) return null;
        const index = buildCategoryGroupIndex(categories, groups);
        const counts = new Map<string, number>();
        for (const exam of exams) {
            const group = groupOfCategory(exam.exam_category, index, groups);
            if (group) counts.set(group.id, (counts.get(group.id) ?? 0) + 1);
        }
        return counts;
    }, [categories, groups, exams, examCategoriesKnown]);

    // The review nudge. The category called "Others" belongs in Others by
    // definition; counting it would leave a nudge no admin can ever clear.
    const unsorted = useMemo(
        () => categories.filter(c => sitsInOthers(c, others?.id ?? null, byId) && categoryKey(c.name) !== OTHERS_CATEGORY_KEY).length,
        [categories, others, byId],
    );

    // Fade the "just changed" ring after a moment.
    useEffect(() => {
        if (!flash) return;
        rowRefs.current.get(flash)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        const t = window.setTimeout(() => setFlash(null), 2400);
        return () => window.clearTimeout(t);
    }, [flash]);

    // A reordered row's DOM node moves, which drops the focus off its arrow:
    // put it back (on the other arrow when this one just became disabled), so
    // a keyboard can keep pressing.
    useEffect(() => {
        if (!focusArrow) return;
        const { id, dir } = focusArrow;
        const preferred = arrowRefs.current.get(`${id}:${dir}`);
        const other = arrowRefs.current.get(`${id}:${dir === "up" ? "down" : "up"}`);
        const target = preferred && !preferred.disabled ? preferred : other && !other.disabled ? other : null;
        if (target && document.activeElement !== target) target.focus();
        setFocusArrow(null);
    }, [focusArrow]);

    // The rename field took the focus with it when it closed: hand it to the
    // row's pencil, unless the admin has gone on to something else meanwhile.
    useEffect(() => {
        if (!refocusRename) return;
        const active = document.activeElement;
        if (!active || active === document.body) renameRefs.current.get(refocusRename)?.focus();
        setRefocusRename(null);
    }, [refocusRename]);

    /** Read everything again and hand it up: after a re-run, or a multi-step write that failed halfway. */
    const reload = async () => {
        try {
            const fresh = await loadExamGroupSettings();
            if (!fresh.groupsKnown) return;
            setCats(fresh.categories);
            setGrps(fresh.groups);
            setRls(fresh.rules);
        } catch (error: any) {
            console.error("Error re-reading exam groups:", error);
            toast.error(error?.message || "Could not read the groups again");
        }
    };

    /**
     * One order through the queue, behind every order sent before it. A
     * refusal is said and the database re-read inside the queue, so an order
     * clicked after it goes out only once the panel shows what the database
     * holds. Resolves true when this order landed.
     */
    const sendOrder = (ids: string[]): Promise<boolean> => {
        const sent = reorderQueue.current.then(async () => {
            try {
                await reorderExamGroups(ids);
                return true;
            } catch (error: any) {
                console.error("Error reordering groups:", error);
                toast.error(error?.message || "Failed to reorder groups");
                // Which of the queued orders landed is unknown now: show the database's.
                await reload();
                return false;
            }
        });
        reorderQueue.current = sent.then(() => undefined);
        return sent;
    };

    /* ── Add a group ── */

    const canAdd = verdict.kind === "new" || verdict.kind === "similar";

    const addGroup = async () => {
        if (adding || !canAdd) return;
        const name = tidyName(draft);
        setAdding(true);
        try {
            const row = await addExamGroup(name);
            if (!row?.id) throw new Error("Failed to add group");
            // The RPC is idempotent: a spelling that keys like an existing
            // group comes back as that group, not as a second one.
            if (grps.current.some(g => g.id === row.id)) {
                toast.error(`"${row.name}" already exists`);
                return;
            }
            setGrps(orderGroups([...grps.current, row]));
            setFlash(row.id);
            // Only the name just added leaves the field, not one typed while it was out.
            setDraft(d => (tidyName(d) === name ? "" : d));
            toast.success(`Added "${row.name}"`, { description: "Move categories into it from Exam categories, or give it a rule." });
        } catch (error: any) {
            console.error("Error adding group:", error);
            toast.error(error?.message || "Failed to add group");
        } finally {
            setAdding(false);
            refocusField(groupFormRef.current, inputRef.current);
        }
    };

    /* ── Rename ── */

    /** Close the rename field; the focus goes back to the row's pencil, so a keyboard can carry on. */
    const closeRename = (id: string) => {
        setEditing(e => (e?.id === id ? null : e));
        setRefocusRename(id);
    };

    const saveRename = async () => {
        if (!editing || renaming) return;
        const group = grps.current.find(g => g.id === editing.id);
        if (!group) {
            setEditing(null);
            return;
        }
        const name = tidyName(editing.name);
        if (renameProblem(name, group, grps.current)) return;
        if (name === group.name) {
            closeRename(group.id);
            return;
        }
        setRenaming(true);
        try {
            const row = await renameExamGroup(group.id, name);
            const next: ExamGroup = row?.id ? { ...group, ...row } : { ...group, name };
            setGrps(grps.current.map(g => (g.id === group.id ? next : g)));
            // The rule form's pick is a name: keep it on this group, under the new one.
            setRuleChoice(c => (c.mode === "list" && groupKey(c.name) === groupKey(group.name) ? { mode: "list", name: next.name } : c));
            closeRename(group.id);
            setFlash(group.id);
            // The slug follows the name, so a library link someone shared
            // with the old one stops filtering: worth saying.
            toast.success(`Renamed to "${next.name}"`, { description: `Its library link is now ?group=${next.slug}.` });
        } catch (error: any) {
            console.error("Error renaming group:", error);
            toast.error(error?.message || "Failed to rename group");
        } finally {
            setRenaming(false);
        }
    };

    /* ── Reorder ── */

    const moveGroup = (group: ExamGroup, delta: -1 | 1) => {
        const ids = movableIds(grps.current);
        const from = ids.indexOf(group.id);
        const to = from + delta;
        if (from < 0 || to < 0 || to >= ids.length) return;
        [ids[from], ids[to]] = [ids[to], ids[from]];
        setGrps(withOrder(grps.current, ids));
        setFocusArrow({ id: group.id, dir: delta < 0 ? "up" : "down" });
        void sendOrder(ids);
    };

    /* ── Delete, with Undo ── */

    const removeGroup = async (group: ExamGroup) => {
        if (isOthersGroup(group) || deleting) return;
        setDeleting(group.id);
        // Where it sat, so Undo puts it back there rather than at the end.
        const orderBefore = movableIds(grps.current);
        try {
            const deleted = await deleteExamGroup(group.id);
            const othersId = findOthersGroup(grps.current)?.id ?? null;
            const moved = new Set(deleted.moved_category_ids);
            setGrps(grps.current.filter(g => g.id !== group.id));
            setRls(rls.current.filter(r => r.group_id !== group.id));
            setCats(cats.current.map(c => (moved.has(c.id) || c.group_id === group.id ? { ...c, group_id: othersId } : c)));
            setEditing(e => (e?.id === group.id ? null : e));
            // A pick of it in the rule form would otherwise come back as a new group of that name.
            setRuleChoice(c => (c.mode === "list" && groupKey(c.name) === groupKey(group.name) ? { mode: "list", name: "" } : c));
            const name = deleted.name || group.name;
            const ruleCount = deleted.rule_keywords.length;
            toast(`Removed ${name}`, {
                description: `${plural(deleted.moved_category_ids.length, "category", "categories")} moved to Others${ruleCount ? `, ${plural(ruleCount, "rule")} removed` : ""}.`,
                action: { label: "Undo", onClick: () => { void undoRemove(name, deleted, orderBefore, group.id); } },
            });
        } catch (error: any) {
            console.error("Error deleting group:", error);
            toast.error(error?.message || "Failed to delete group");
        } finally {
            setDeleting(null);
        }
    };

    /**
     * Undo a delete: the group again (a new id), its categories back into it,
     * its rules back, and its place in the order. Only what nobody has changed
     * since goes back: a category the admin has filed elsewhere stays put, a
     * keyword pointed at another group since keeps that group, and an arrow
     * click made since stands — the group goes back beside its old neighbour.
     * One refusal does not cost the rest (a category removed in another tab
     * must not take the group's rules with it). Any failure is said once every
     * write has landed and the database re-read, so the panel shows what
     * actually happened.
     */
    const undoRemove = async (name: string, deleted: DeletedExamGroup, orderBefore: string[], oldId: string) => {
        let restored: ExamGroup | null = null;
        try {
            const row = await addExamGroup(name);
            if (!row?.id) throw new Error(`Could not restore ${name}`);
            restored = row;
            if (!grps.current.some(g => g.id === row.id)) setGrps(orderGroups([...grps.current, row]));
            const failures: unknown[] = [];

            const known = new Map(grps.current.map(g => [g.id, g]));
            const othersId = findOthersGroup(grps.current)?.id ?? null;
            const back = deleted.moved_category_ids.filter(id => {
                const category = cats.current.find(c => c.id === id);
                return category && sitsInOthers(category, othersId, known);
            });
            const moves = await Promise.allSettled(back.map(id => setExamCategoryGroup(id, row.id)));
            const movedBack = back.filter((_, i) => moves[i].status === "fulfilled");
            if (movedBack.length) setCats(repointCategories(cats.current, movedBack, row.id));
            failures.push(...refusals(moves));

            // A keyword with a rule again since is the admin's newer decision: it stays as it is.
            const ruleNow = (keyword: string) => rls.current.find(r => r.keyword === keyword);
            const kept = deleted.rule_keywords.filter(keyword => {
                const rule = ruleNow(keyword);
                return !!rule && rule.group_id !== row.id;
            });
            const rulesBack = await Promise.allSettled(
                deleted.rule_keywords.filter(keyword => !ruleNow(keyword)).map(keyword => addExamGroupRule(keyword, row.name)),
            );
            for (const result of rulesBack) {
                if (result.status !== "fulfilled") continue;
                const { rule, moved_category_ids } = result.value;
                if (rule.id) setRls(upsertRule(rls.current, rule));
                if (moved_category_ids.length) setCats(repointCategories(cats.current, moved_category_ids, rule.group_id));
            }
            failures.push(...refusals(rulesBack));

            const current = movableIds(grps.current);
            const order = placeBack(current, row.id, orderBefore, oldId);
            let placed = true;
            if (order.join() !== current.join()) {
                setGrps(withOrder(grps.current, order));
                // Behind any arrow click still out; a refusal is said and re-read there.
                placed = await sendOrder(order);
            }

            if (failures.length) throw failures[0];
            if (!placed) return;
            setFlash(row.id);
            toast.success(
                `Restored ${row.name}`,
                kept.length
                    ? { description: `${kept.map(k => `“${k}”`).join(", ")} ${kept.length === 1 ? "now files under another group and stays there" : "now file under other groups and stay there"}.` }
                    : undefined,
            );
        } catch (error: any) {
            console.error("Error restoring group:", error);
            if (restored) toast.error(`${restored.name} is back, but not all of it`, { description: error?.message || "Part of it was refused." });
            else toast.error(error?.message || `Could not restore ${name}`);
            await reload();
        }
    };

    /* ── Rules ── */

    const ruleKeyword = normalizeRuleKeyword(ruleDraft);
    const ruleTarget = resolveGroupChoice(ruleChoice, groups);
    const existingRule = ruleKeyword ? rules.find(r => r.keyword === ruleKeyword) ?? null : null;
    const existingRuleGroup = existingRule ? byId.get(existingRule.group_id) ?? null : null;
    const sameRule = !!existingRule && !!ruleTarget.name && !!existingRuleGroup && groupKey(existingRuleGroup.name) === groupKey(ruleTarget.name);
    const ruleReady = !!ruleKeyword && ruleKeyword.length <= MAX_KEYWORD_LENGTH && !!ruleTarget.name && !ruleTarget.error && !sameRule;

    // What adding this rule would move right away: categories still in Others
    // whose best rule, with this one added, files them into its group — the
    // server's own test, so a longer rule into the same group counts too.
    const ruleWouldMove = useMemo(() => {
        if (!ruleReady) return 0;
        const target = findGroupByName(ruleTarget.name, groups);
        if (target && isOthersGroup(target)) return 0;
        const probe: ExamGroupRule = { id: "__probe__", keyword: ruleKeyword, group_id: target?.id ?? "__new__" };
        const next = upsertRule(rules, probe);
        const othersId = others?.id ?? null;
        return categories.filter(c => sitsInOthers(c, othersId, byId) && matchGroupRule(c.name, next)?.group_id === probe.group_id).length;
    }, [ruleReady, ruleKeyword, ruleTarget.name, rules, groups, categories, others, byId]);

    const ruleStatus: { tone: Tone; text: ReactNode } = (() => {
        if (!ruleKeyword) return { tone: "muted", text: "Type a keyword, pick its group, press Enter." };
        if (ruleKeyword.length > MAX_KEYWORD_LENGTH) return { tone: "error", text: `Keep the keyword under ${MAX_KEYWORD_LENGTH} characters.` };
        if (ruleTarget.error) return { tone: "error", text: ruleTarget.error };
        if (!ruleTarget.name) return { tone: "muted", text: "Pick the group it files under." };
        if (sameRule) return { tone: "error", text: <>“{ruleKeyword}” already files under <strong className="font-semibold">{existingRuleGroup?.name}</strong>.</> };
        if (existingRule) {
            return {
                tone: "warn",
                text: <>“{ruleKeyword}” files under <strong className="font-semibold">{existingRuleGroup?.name ?? "another group"}</strong> now; this points it at <strong className="font-semibold">{ruleTarget.name}</strong>.</>,
            };
        }
        return {
            tone: "ok",
            text: (
                <>
                    Press Enter to add “{ruleKeyword}” → <strong className="font-semibold">{ruleTarget.name}</strong>
                    {ruleTarget.isNew ? " (new group)" : ""}
                    {ruleWouldMove > 0 ? `; ${plural(ruleWouldMove, "category", "categories")} in Others would move` : ""}.
                </>
            ),
        };
    })();

    const addRule = async () => {
        if (ruleAdding || !ruleReady) return;
        const keyword = ruleKeyword;
        const groupName = ruleTarget.name;
        const repointing = !!existingRule;
        setRuleAdding(true);
        try {
            // A new group first, so the list has its row (the rule's reply
            // carries only its id).
            if (!findGroupByName(groupName, grps.current)) {
                const group = await addExamGroup(groupName);
                if (group?.id && !grps.current.some(g => g.id === group.id)) setGrps(orderGroups([...grps.current, group]));
            }
            const { rule, moved_category_ids } = await addExamGroupRule(keyword, groupName);
            if (rule.id) setRls(upsertRule(rls.current, rule));
            if (moved_category_ids.length) setCats(repointCategories(cats.current, moved_category_ids, rule.group_id));
            // Only the keyword just saved leaves the field, not one typed while it was out.
            setRuleDraft(d => (normalizeRuleKeyword(d) === keyword ? "" : d));
            // The group stays picked: rules tend to come in batches for one group.
            setRuleChoice(c => (c.mode === "new" && groupKey(c.name) === groupKey(groupName) ? { mode: "list", name: groupName } : c));
            toast.success(`${repointing ? "Rule repointed" : "Rule added"} · ${plural(moved_category_ids.length, "category", "categories")} moved`);
        } catch (error: any) {
            console.error("Error adding rule:", error);
            toast.error(error?.message || "Failed to add rule");
        } finally {
            setRuleAdding(false);
            refocusField(ruleFormRef.current, ruleInputRef.current);
        }
    };

    /**
     * Undo a rule delete into its group as it is NOW: found by id, so a rename
     * since is followed (by the old name the database would make a second
     * group); by its old name only when the group was deleted and restored
     * since. Gone altogether, there is nothing to put the rule back into.
     */
    const restoreRule = async (removed: ExamGroupRule, groupName: string) => {
        const group = grps.current.find(g => g.id === removed.group_id) ?? findGroupByName(groupName, grps.current);
        if (!group) {
            toast.error(`Could not restore the rule “${removed.keyword}”`, { description: `${groupName} no longer exists.` });
            return;
        }
        try {
            const { rule, moved_category_ids } = await addExamGroupRule(removed.keyword, group.name);
            if (rule.id) setRls(upsertRule(rls.current, rule));
            if (moved_category_ids.length) setCats(repointCategories(cats.current, moved_category_ids, rule.group_id));
        } catch (error: any) {
            console.error("Error restoring rule:", error);
            toast.error(error?.message || `Could not restore the rule “${removed.keyword}”`);
        }
    };

    const removeRule = async (rule: ExamGroupRule) => {
        setRuleRemoving(prev => new Set(prev).add(rule.id));
        try {
            await deleteExamGroupRule(rule.id);
            setRls(rls.current.filter(r => r.id !== rule.id));
            const groupName = grps.current.find(g => g.id === rule.group_id)?.name;
            toast(`Removed the rule “${rule.keyword}”`, {
                description: "Categories keep the group they are in.",
                action: groupName ? { label: "Undo", onClick: () => { void restoreRule(rule, groupName); } } : undefined,
            });
        } catch (error: any) {
            console.error("Error deleting rule:", error);
            toast.error(error?.message || "Failed to delete rule");
        } finally {
            setRuleRemoving(prev => {
                const next = new Set(prev);
                next.delete(rule.id);
                return next;
            });
        }
    };

    const rerun = async () => {
        if (refiling) return;
        setRefiling(true);
        try {
            const moved = await refileExamCategories();
            toast.success(`${plural(moved, "category", "categories")} re-filed`);
            // The RPC only returns a count: read what moved where.
            await reload();
        } catch (error: any) {
            console.error("Error re-running rules:", error);
            toast.error(error?.message || "Failed to re-run the rules");
        } finally {
            setRefiling(false);
        }
    };

    const ruleQuery = groupNorm(ruleFilter);
    const visibleRules = useMemo(() => {
        const sorted = [...rules].sort((a, b) => a.keyword.localeCompare(b.keyword));
        if (!ruleQuery) return sorted;
        return sorted.filter(r => r.keyword.includes(ruleQuery) || groupNorm(byId.get(r.group_id)?.name ?? "").includes(ruleQuery));
    }, [rules, ruleQuery, byId]);

    /* ── Render ── */

    if (loading) {
        return (
            <section className={CARD} aria-busy="true">
                <PanelHeader stats={null} />
                <div className="space-y-3 p-4 sm:p-5">
                    <Skeleton className="h-11 w-full rounded-xl" />
                    {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-11 w-full rounded-lg" />)}
                </div>
            </section>
        );
    }

    if (!groupsKnown) {
        // null: the console's load failed, and its toast said so. A failed
        // read says nothing about the migration, so the card does not name
        // it — an admin told to paste SQL that is already in goes looking for
        // the wrong problem.
        const unread = groupsKnown === null;
        return (
            <section className={CARD}>
                <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                    <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
                        <DatabaseZap className="h-5 w-5" />
                    </span>
                    <p className="font-medium text-foreground [overflow-wrap:anywhere]">
                        {unread ? (
                            "Exam groups could not be loaded"
                        ) : (
                            <>Exam groups need <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">{EXAM_GROUPS_MIGRATION}</code></>
                        )}
                    </p>
                    <p className="mt-1 max-w-md text-sm text-muted-foreground">
                        {unread
                            ? "Refresh the console to try again."
                            : "Groups are the layer above categories (Engineering holds JEE Main and BITSAT, Banking & Insurance holds SBI PO) and what the library's group filter offers."}
                    </p>
                </div>
            </section>
        );
    }

    const status: { tone: Tone; text: ReactNode } = (() => {
        switch (verdict.kind) {
            case "duplicate":
                return { tone: "error", text: <>Already a group: <strong className="font-semibold">{verdict.match.name}</strong>.</> };
            case "similar":
                return { tone: "warn", text: <>Looks like <strong className="font-semibold">{verdict.match.name}</strong>. Add anyway only if it is a different group.</> };
            case "too-long":
                return { tone: "error", text: <>Keep it under {MAX_GROUP_NAME_LENGTH} characters.</> };
            case "new":
                return { tone: "ok", text: <>Press Enter to add <strong className="font-semibold">{tidyName(draft)}</strong>.</> };
            default:
                return { tone: "muted", text: <>Type a group name and press Enter.</> };
        }
    })();
    const highlightId = verdict.kind === "duplicate" || verdict.kind === "similar" ? verdict.match.id : null;

    const renderRow = (group: ExamGroup) => {
        const system = isOthersGroup(group);
        const position = movable.findIndex(g => g.id === group.id);
        const count = categoryCounts.get(group.id) ?? 0;
        const examCount = examCounts?.get(group.id) ?? 0;
        const isEditing = editing?.id === group.id;
        const issue = isEditing ? renameProblem(tidyName(editing.name), group, groups) : null;
        const arrowRef = (dir: "up" | "down") => (el: HTMLButtonElement | null) => {
            if (el) arrowRefs.current.set(`${group.id}:${dir}`, el);
            else arrowRefs.current.delete(`${group.id}:${dir}`);
        };
        const renameRef = (el: HTMLButtonElement | null) => {
            if (el) renameRefs.current.set(group.id, el);
            else renameRefs.current.delete(group.id);
        };
        return (
            <li
                key={group.id}
                ref={(el) => { if (el) rowRefs.current.set(group.id, el); else rowRefs.current.delete(group.id); }}
                className={cn(
                    "flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 transition-colors sm:px-4",
                    highlightId === group.id && verdict.kind === "duplicate" ? "bg-red-50 dark:bg-red-500/10"
                        : highlightId === group.id ? "bg-amber-50 dark:bg-amber-500/10"
                            : flash === group.id ? "bg-emerald-50 dark:bg-emerald-500/10"
                                : "",
                    deleting === group.id && "opacity-50",
                )}
            >
                {isEditing ? (
                    <div className="flex min-w-0 flex-1 basis-52 items-center gap-1">
                        <input
                            autoFocus
                            value={editing.name}
                            onChange={(e) => setEditing({ id: group.id, name: e.target.value })}
                            onFocus={(e) => e.currentTarget.select()}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    saveRename();
                                } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    closeRename(group.id);
                                }
                            }}
                            disabled={renaming}
                            maxLength={MAX_GROUP_NAME_LENGTH + 10}
                            aria-label={`New name for ${group.name}`}
                            aria-invalid={!!issue}
                            autoComplete="off"
                            spellCheck={false}
                            className={cn(
                                "h-8 min-w-0 flex-1 rounded-lg border bg-background px-2.5 text-sm text-foreground outline-none focus:ring-2",
                                issue ? "border-red-300 focus:ring-red-200" : "border-input focus:ring-primary/25",
                            )}
                        />
                        <RowAction icon={Check} label="Save name" onClick={saveRename} disabled={!!issue || renaming} busy={renaming} />
                        <RowAction icon={X} label="Cancel rename" onClick={() => closeRename(group.id)} disabled={renaming} />
                    </div>
                ) : (
                    <div className="min-w-0 flex-1">
                        <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                            <span className="truncate">{group.name}</span>
                            {system && (
                                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-3 tracking-wide text-muted-foreground">
                                    Catch-all
                                </span>
                            )}
                        </p>
                        <p className="text-[11px] tabular-nums text-muted-foreground">
                            {plural(count, "category", "categories")}
                            {examCounts && ` · ${plural(examCount, "exam")}`}
                        </p>
                    </div>
                )}
                {!system && !isEditing && (
                    <div className="flex shrink-0 items-center">
                        <RowAction icon={ArrowUp} label={`Move ${group.name} up`} onClick={() => moveGroup(group, -1)} disabled={position <= 0} buttonRef={arrowRef("up")} />
                        <RowAction icon={ArrowDown} label={`Move ${group.name} down`} onClick={() => moveGroup(group, 1)} disabled={position < 0 || position >= movable.length - 1} buttonRef={arrowRef("down")} />
                        <RowAction icon={Pencil} label={`Rename ${group.name}`} onClick={() => setEditing({ id: group.id, name: group.name })} buttonRef={renameRef} />
                        <RowAction icon={Trash2} label={`Delete ${group.name}`} onClick={() => removeGroup(group)} disabled={!!deleting} busy={deleting === group.id} danger />
                    </div>
                )}
                {issue && <p className="basis-full px-0.5 text-xs text-red-600">{issue}</p>}
            </li>
        );
    };

    return (
        <section className={CARD}>
            <PanelHeader
                stats={
                    <dl className="flex shrink-0 gap-4 text-right">
                        <div>
                            <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Groups</dt>
                            <dd className="text-lg font-semibold tabular-nums text-foreground">{groups.length}</dd>
                        </div>
                        <div title="Categories filed under Others, apart from the Others category itself">
                            <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Unsorted</dt>
                            <dd className={cn("text-lg font-semibold tabular-nums", unsorted > 0 ? "text-amber-700 dark:text-amber-300" : "text-foreground")}>{unsorted}</dd>
                        </div>
                    </dl>
                }
            />

            <div className="space-y-4 p-4 sm:p-5">
                {unsorted > 0 && (
                    <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
                        <Inbox className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span>{plural(unsorted, "category sits", "categories sit")} in Others — move any that belong elsewhere.</span>
                    </p>
                )}

                <form ref={groupFormRef} onSubmit={(e) => { e.preventDefault(); addGroup(); }} className="space-y-1.5">
                    <label htmlFor="group-draft" className="sr-only">Add a group</label>
                    <div
                        className={cn(
                            "flex items-center gap-1 rounded-xl border bg-background pl-3 pr-1 transition-shadow focus-within:ring-2 focus-within:ring-offset-0",
                            status.tone === "error" ? "border-red-300 focus-within:ring-red-200"
                                : status.tone === "warn" ? "border-amber-300 focus-within:ring-amber-200"
                                    : "border-input focus-within:ring-primary/25",
                        )}
                    >
                        <Plus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <input
                            id="group-draft"
                            ref={inputRef}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Escape") setDraft(""); }}
                            placeholder="Add a group, e.g. Police"
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={MAX_GROUP_NAME_LENGTH + 10}
                            aria-describedby="group-draft-status"
                            aria-invalid={status.tone === "error"}
                            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                        />
                        <Button
                            type="submit"
                            size="sm"
                            disabled={!canAdd || adding}
                            variant={verdict.kind === "similar" ? "outline" : "default"}
                            className="h-8 gap-1.5 rounded-lg"
                        >
                            {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                            {verdict.kind === "similar" ? "Add anyway" : "Add"}
                        </Button>
                    </div>
                    <StatusLine id="group-draft-status" tone={status.tone}>{status.text}</StatusLine>
                </form>

                {ordered.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                        No groups yet. Type a name above to add the first one.
                    </p>
                ) : (
                    // No height cap: a scroll box of eight rows sliced the "Others" row —
                    // the one the nudge above points at — on every list of nine or more,
                    // and a Settings page may simply be tall.
                    <ul aria-label="Groups in library order" className="divide-y divide-border/60 rounded-xl border border-border/70">
                        {ordered.map(renderRow)}
                    </ul>
                )}

                <Collapsible open={rulesOpen} onOpenChange={setRulesOpen} className="rounded-xl border border-border/70">
                    <CollapsibleTrigger asChild>
                        <button
                            type="button"
                            className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/50 sm:px-4"
                        >
                            <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", rulesOpen && "rotate-90")} aria-hidden />
                            <span>Rules</span>
                            <span className="text-xs font-normal text-muted-foreground">{plural(rules.length, "rule")}</span>
                        </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="space-y-3 border-t border-border/60 px-3 py-3 sm:px-4">
                        <p className="text-xs leading-relaxed text-muted-foreground">
                            A new category whose name holds a keyword as a whole word is filed under that keyword's group; the longest keyword wins, and no match means Others.
                        </p>

                        <form ref={ruleFormRef} onSubmit={(e) => { e.preventDefault(); addRule(); }} className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    ref={ruleInputRef}
                                    value={ruleDraft}
                                    onChange={(e) => setRuleDraft(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === "Escape") setRuleDraft(""); }}
                                    placeholder="Keyword, e.g. clat"
                                    aria-label="Rule keyword"
                                    aria-describedby="rule-draft-status"
                                    autoComplete="off"
                                    spellCheck={false}
                                    maxLength={MAX_KEYWORD_LENGTH + 10}
                                    className="h-8 min-w-0 flex-1 basis-36 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus:ring-2 focus:ring-primary/25"
                                />
                                <span aria-hidden className="text-muted-foreground">→</span>
                                <GroupChooser
                                    groups={ordered}
                                    choice={ruleChoice}
                                    onChoiceChange={setRuleChoice}
                                    label="Group for the rule"
                                    invalid={!!ruleKeyword && !!ruleTarget.error}
                                    onCancelNew={() => { setRuleChoice({ mode: "list", name: "" }); ruleInputRef.current?.focus(); }}
                                />
                                <Button type="submit" size="sm" disabled={!ruleReady || ruleAdding} className="h-8 gap-1.5 rounded-lg">
                                    {ruleAdding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                                    {existingRule && !sameRule ? "Repoint" : "Add rule"}
                                </Button>
                            </div>
                            <StatusLine id="rule-draft-status" tone={ruleStatus.tone}>{ruleStatus.text}</StatusLine>
                        </form>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative min-w-0 flex-1 basis-36">
                                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                                <input
                                    value={ruleFilter}
                                    onChange={(e) => setRuleFilter(e.target.value)}
                                    placeholder="Filter rules"
                                    aria-label="Filter rules"
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus:ring-2 focus:ring-primary/25"
                                />
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={rerun}
                                disabled={refiling}
                                title="File every category still in Others by the rules again"
                                className="h-8 gap-1.5 rounded-lg text-xs"
                            >
                                <RefreshCw className={cn("h-3.5 w-3.5", refiling && "animate-spin")} />
                                Re-run rules
                            </Button>
                        </div>

                        <ul aria-label="Rules" className="max-h-72 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border/60">
                            {visibleRules.length === 0 ? (
                                <li className="px-3 py-4 text-center text-xs text-muted-foreground">
                                    {rules.length ? "No rule matches the filter." : "No rules yet."}
                                </li>
                            ) : visibleRules.map(rule => (
                                <li key={rule.id} className={cn("flex items-center gap-2 px-3 py-1.5 text-sm", ruleRemoving.has(rule.id) && "opacity-50")}>
                                    <code className="min-w-0 max-w-[55%] truncate rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{rule.keyword}</code>
                                    <span aria-hidden className="text-muted-foreground">→</span>
                                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{byId.get(rule.group_id)?.name ?? "Unknown group"}</span>
                                    <button
                                        type="button"
                                        onClick={() => removeRule(rule)}
                                        disabled={ruleRemoving.has(rule.id)}
                                        aria-label={`Delete rule ${rule.keyword}`}
                                        title="Delete rule"
                                        className="rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:text-red-600 dark:hover:bg-red-500/10"
                                    >
                                        {ruleRemoving.has(rule.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </CollapsibleContent>
                </Collapsible>
            </div>
        </section>
    );
}
