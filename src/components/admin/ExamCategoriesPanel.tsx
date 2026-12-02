/**
 * ExamCategoriesPanel — the admin Settings card for exam categories: what
 * creators pick from when they set up an exam.
 *
 * Once 20261202000000_exam_groups.sql is pasted (groupsKnown), the chips sit
 * in sections, one per exam group, each chip with a "Move to" menu; and the
 * add row says where a new name will be filed before it is added:
 *
 *   1. a rule matches                "Will be filed under Engineering"
 *   2. no rule: Gemini is asked,     "Checking which group fits…", then
 *      600 ms after typing stops     "Suggested: Law (new group)"
 *   3. no answer                     "No rule matched — filed under Others"
 *   4. no rule, and the name starts  "No rule matched — no suggestion while
 *      at a word of an existing chip  this reads as part of an existing
 *      and ends partway through one   name; pick a group if it is new."
 *      (a search, so Gemini is not asked; it files under Others unless picked)
 *
 * A picker beside that line overrides it. When the group came from Gemini or
 * from the admin rather than from a rule, Add also records a rule (the whole
 * name → that group), so the database files the next such name by itself.
 *
 * Before the migration it is the flat chip cloud it always was. Writes go
 * through src/lib/adminExamGroups.ts; the lists live in the console
 * (src/pages/AdminDashboard.tsx), shared with the Exam groups panel.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertCircle, Check, CircleAlert, FolderInput, Loader2, Plus, Search, Sparkles, Tag, X, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
    EXAM_GROUPS_MIGRATION,
    MAX_GROUP_NAME_LENGTH,
    OTHERS_GROUP_NAME,
    type ExamCategoryRow,
    type ExamGroup,
    categoryKey,
    findGroupByName,
    findOthersGroup,
    groupCategories,
    groupKey,
    groupNorm,
    isOthersGroup,
    matchGroupRule,
    normalizeRuleKeyword,
    orderGroups,
    tidyName,
} from "@/lib/examGroups";
import { addExamCategory, addExamGroup, addExamGroupRule, deleteExamCategory, setExamCategoryGroup } from "@/lib/adminExamGroups";
import { ExamGroupSuggestError, suggestExamGroup } from "@/lib/examGroupSuggest";
import {
    type ExamGroupsPanelProps,
    type GroupChoice,
    GroupChooser,
    looseNameKey,
    repointCategories,
    resolveGroupChoice,
    upsertRule,
    useSynced,
} from "@/components/admin/ExamGroupsPanel";

/**
 * Identity of a category for duplicate checks is categoryKey: case, spacing
 * and punctuation are ignored, so "SSC MTS", "ssc-mts" and "SSCMTS" are one
 * category. One rule for the whole app, in src/lib/examGroups.ts, imported
 * from there by everything that needs it (no second path through this file).
 */
type ExamCategory = ExamCategoryRow;

const MAX_LENGTH = 50;
const OTHERS = categoryKey(OTHERS_GROUP_NAME);
/** How long the name must sit still before Gemini is asked. */
const SUGGEST_DEBOUNCE_MS = 600;
/** Shorter than this says too little to file — and every pause would cost a call. */
const SUGGEST_MIN_CHARS = 3;

/** Alphabetical, with the catch-all "Others" last. */
const sortCategories = <T extends ExamCategory>(list: T[]) =>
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
    const name = tidyName(draft);
    if (!name || !categoryKey(name)) return { kind: "empty" };
    if (name.length > MAX_LENGTH) return { kind: "too-long" };
    const key = categoryKey(name);
    const exact = list.find(c => categoryKey(c.name) === key);
    if (exact) return { kind: "duplicate", match: exact };
    const loose = looseNameKey(name);
    const similar = list.find(c => looseNameKey(c.name) === loose);
    if (similar) return { kind: "similar", match: similar };
    return { kind: "new" };
};

/**
 * Add's re-read, laid over the list as it is NOW. The read went out before
 * the add's own writes, and meanwhile the admin may have moved or removed a
 * chip (here, or in the Exam groups panel). So every row this list still
 * holds keeps its own, newer state; the read only brings what another tab
 * changed — names added there, and names removed there.
 */
const overlayFresh = (now: ExamCategory[], before: ExamCategory[], fresh: ExamCategory[]): ExamCategory[] => {
    const was = new Set(before.map(c => c.id));
    const there = new Set(fresh.map(c => c.id));
    const kept = now.filter(c => there.has(c.id) || !was.has(c.id));
    const have = new Set(kept.map(c => c.id));
    return [...kept, ...fresh.filter(c => !have.has(c.id) && !was.has(c.id))];
};

/** Gemini's answer for one name (keyed by its normal form), kept for the visit. */
type Suggestion =
    | { key: string; state: "checking" }
    | { key: string; state: "done"; group: string; reason: string }
    | { key: string; state: "failed" };

/** Where the add row files the draft if the admin changes nothing. */
type Prediction =
    | { source: "rule"; group: string; keyword: string }
    | { source: "checking" }
    | { source: "suggested"; group: string; isNew: boolean; reason: string }
    // Never sent: the draft reads as a search (draftMatchesChip). Others, as
    // for "fallback", but told apart from it: no answer failed, none was asked
    // for, and a whole new name that only begins a chip's word needs a pick.
    | { source: "search" }
    | { source: "fallback" };

type Props = ExamGroupsPanelProps;

const ExamCategoriesPanel = ({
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
}: Props) => {
    const [cats, setCats] = useSynced(categories, onCategoriesChange);
    const [grps, setGrps] = useSynced(groups, onGroupsChange);
    const [rls, setRls] = useSynced(rules, onRulesChange);
    const [draft, setDraft] = useState("");
    const [adding, setAdding] = useState(false);
    const [justAdded, setJustAdded] = useState<string | null>(null);
    // Every chip whose remove is still out: one landing must not end another's busy state.
    const [removing, setRemoving] = useState<ReadonlySet<string>>(() => new Set());
    const [moving, setMoving] = useState<ReadonlySet<string>>(() => new Set());
    const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
    // The admin's own pick in the group picker, for the name it was made for:
    // a different name starts again from its own prediction. A pick of a
    // group that exists is held by its id, so a rename in the Exam groups
    // panel is followed and a delete there drops the pick — the old name is
    // never offered back as a new group.
    const [choice, setChoice] = useState<{ key: string; value: GroupChoice; groupId: string | null } | null>(null);
    const [refocusMove, setRefocusMove] = useState<string | null>(null);
    const formRef = useRef<HTMLFormElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const chipRefs = useRef(new Map<string, HTMLLIElement>());
    const moveRefs = useRef(new Map<string, HTMLButtonElement>());
    const suggestSeq = useRef(0);
    const suggestCache = useRef(new Map<string, Suggestion>());
    // The function is not deployed: stop asking for the rest of this visit.
    const suggestOff = useRef(false);
    const draftKeyRef = useRef("");

    const sorted = useMemo(() => sortCategories(categories), [categories]);
    const verdict = useMemo(() => judge(draft, categories), [draft, categories]);
    const orderedGroups = useMemo(() => orderGroups(groups), [groups]);
    const othersName = useMemo(() => findOthersGroup(groups)?.name ?? OTHERS_GROUP_NAME, [groups]);

    const usage = useMemo(() => {
        if (!examCategoriesKnown) return null;
        const counts = new Map<string, number>();
        for (const exam of exams) {
            const key = categoryKey(exam.exam_category ?? "");
            if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return counts;
    }, [exams, examCategoriesKnown]);

    const name = tidyName(draft);
    const draftKey = groupNorm(name);
    draftKeyRef.current = draftKey;
    const canAdd = verdict.kind === "new" || verdict.kind === "similar";
    const predicting = groupsKnown && canAdd;

    // 1. The rules, exactly as the database will apply them.
    const ruleHit = useMemo(() => {
        if (!predicting) return null;
        const rule = matchGroupRule(name, rules);
        const group = rule ? groups.find(g => g.id === rule.group_id) : undefined;
        return rule && group ? { rule, group } : null;
    }, [predicting, name, rules, groups]);

    // The draft field is also the search box, and the search matches anywhere
    // in a name. A draft that starts at a word of an existing chip and stops
    // partway through a word ("har" on the way to "Haryana Police", "poli" or
    // "police cons" to "Delhi Police Constable", "bits" while looking at
    // "BITSAT") is a search, not a new name, and asking Gemini for every such
    // keystroke would spend the daily quota the PDF importer and the topic
    // tagger share. A draft that is whole words of a chip ("Delhi Police" or
    // "Police" with "Delhi Police Constable" filed) is a complete name and
    // still asked about: that is a broader category being added, and its
    // lesson is what re-files the narrower one. A new name that only begins a
    // chip's word ("BITS" itself) reads the same as that search, so the row
    // says no suggestion was asked for and leaves the group to the picker.
    const draftMatchesChip = useMemo(() => {
        const q = groupNorm(name);
        if (!q) return false;
        return categories.some(c => {
            const k = groupNorm(c.name);
            if (k === q) return false;
            // The first place the draft occurs can sit inside a word with a
            // later one at a word's start, so every place is tried.
            for (let i = k.indexOf(q); i !== -1; i = k.indexOf(q, i + 1)) {
                const end = i + q.length;
                if ((i === 0 || k[i - 1] === " ") && end < k.length && k[end] !== " ") return true;
            }
            return false;
        });
    }, [name, categories]);

    // 2. No rule: ask Gemini, once the name has sat still for a moment. A
    //    reply for a name the admin has since changed is dropped (the counter
    //    covers a newer request, the key a draft that moved on without one).
    const askKey =
        predicting && !ruleHit && !draftMatchesChip && categoryKey(name).length >= SUGGEST_MIN_CHARS ? draftKey : "";
    useEffect(() => {
        const seq = ++suggestSeq.current;
        if (!askKey) return;
        const cached = suggestCache.current.get(askKey);
        if (cached) {
            setSuggestion(cached);
            return;
        }
        if (suggestOff.current) {
            setSuggestion({ key: askKey, state: "failed" });
            return;
        }
        setSuggestion({ key: askKey, state: "checking" });
        const category = name;
        const timer = window.setTimeout(() => {
            const stillWanted = () => seq === suggestSeq.current && draftKeyRef.current === askKey;
            // Settled while this name waited: the answer for it landed (it was
            // asked a moment ago, left, and typed again), or a request still out
            // found the function missing. Either way there is nothing to ask.
            const settled: Suggestion | null =
                suggestCache.current.get(askKey) ?? (suggestOff.current ? { key: askKey, state: "failed" } : null);
            if (settled) {
                if (stillWanted()) setSuggestion(settled);
                return;
            }
            suggestExamGroup(category, orderGroups(grps.current).map(g => g.name)).then(
                (reply) => {
                    // Counted in characters, as the database's char_length counts
                    // them: .length would count an emoji twice and throw away a
                    // group name the database holds.
                    const usable = Array.from(reply.group).length <= MAX_GROUP_NAME_LENGTH && !!groupKey(reply.group);
                    const next: Suggestion = usable
                        ? { key: askKey, state: "done", group: reply.group, reason: reply.reason }
                        : { key: askKey, state: "failed" };
                    if (next.state === "done") suggestCache.current.set(askKey, next);
                    if (stillWanted()) setSuggestion(next);
                },
                (error) => {
                    if (error instanceof ExamGroupSuggestError && error.code === "not_deployed") suggestOff.current = true;
                    else console.warn("No group suggestion:", error);
                    if (stillWanted()) setSuggestion({ key: askKey, state: "failed" });
                },
            );
        }, SUGGEST_DEBOUNCE_MS);
        return () => window.clearTimeout(timer);
    }, [askKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const prediction: Prediction | null = (() => {
        if (!predicting) return null;
        if (ruleHit) return { source: "rule", group: ruleHit.group.name, keyword: ruleHit.rule.keyword };
        if (!askKey) return draftMatchesChip ? { source: "search" } : { source: "fallback" };
        const mine = suggestion && suggestion.key === askKey ? suggestion : null;
        if (mine?.state === "done") {
            // Judged against today's list: a group added since is no longer new.
            const known = findGroupByName(mine.group, groups);
            return { source: "suggested", group: known?.name ?? mine.group, isNew: !known, reason: mine.reason };
        }
        if (mine?.state === "failed" || suggestOff.current) return { source: "fallback" };
        return { source: "checking" };
    })();
    const predictedGroup = prediction && (prediction.source === "rule" || prediction.source === "suggested") ? prediction.group : othersName;

    const ownChoice: GroupChoice | null = (() => {
        if (!choice || choice.key !== draftKey) return null;
        if (!choice.groupId) return choice.value;
        const picked = groups.find(g => g.id === choice.groupId);
        return picked ? { mode: "list", name: picked.name } : null;
    })();
    const chooserValue: GroupChoice = ownChoice ?? { mode: "list", name: predictedGroup };
    const target = resolveGroupChoice(chooserValue, groups);
    const overridden = !!ownChoice && (!!target.error || groupKey(target.name) !== groupKey(predictedGroup));

    // Add teaches the database only what it could not have worked out: a group
    // from Gemini or from the admin. Never "Others" (a rule that files into the
    // catch-all teaches nothing), and never over an existing rule for exactly
    // this keyword — that is an older decision, changed in the Rules list, not
    // as a side effect of filing one category.
    const learnKeyword = normalizeRuleKeyword(name);
    const targetGroup = target.name ? findGroupByName(target.name, groups) : null;
    const intoOthers = targetGroup ? isOthersGroup(targetGroup) : groupKey(target.name) === OTHERS;
    const learns = (overridden || prediction?.source === "suggested")
        && !!target.name && !target.error && !intoOthers
        && !rules.some(r => r.keyword === learnKeyword);

    const query = categoryKey(draft);
    const highlightKey =
        verdict.kind === "duplicate" || verdict.kind === "similar" ? categoryKey(verdict.match.name) : null;
    // The chip a warning points at always stays in view, even when the search
    // alone would hide it ("jeemains" does not contain "jeemain").
    const visible = query
        ? sorted.filter(c => { const k = categoryKey(c.name); return k.includes(query) || k === highlightKey; })
        : sorted;
    // One section per group, admin order; a group with nothing to show here is left out.
    const sections = groupsKnown
        ? groupCategories(visible, groups)
            .filter(s => s.categories.length > 0)
            .map(s => ({ group: s.group, categories: sortCategories(s.categories) }))
        : null;

    // Fade the "just added" ring after a moment.
    useEffect(() => {
        if (!justAdded) return;
        chipRefs.current.get(justAdded)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        const t = window.setTimeout(() => setJustAdded(null), 2400);
        return () => window.clearTimeout(t);
    }, [justAdded]);

    // A moved chip is a new element in another section, so the focus its menu
    // hands back has nowhere to land: put it on the chip's Move button again,
    // so a keyboard can carry on — unless the admin has gone on to something
    // else meanwhile.
    useEffect(() => {
        if (!refocusMove) return;
        const active = document.activeElement;
        if (!active || active === document.body) moveRefs.current.get(refocusMove)?.focus();
        setRefocusMove(null);
    }, [refocusMove]);

    const add = async () => {
        if (adding || !canAdd) return;
        if (groupsKnown && (!target.name || target.error)) return;
        const categoryName = tidyName(draft);
        // Decided now, from what the row shows: a reply landing mid-add changes nothing.
        const plan = groupsKnown ? { group: target.name, learns, keyword: learnKeyword } : null;
        setAdding(true);
        try {
            // Re-read first: another tab or admin may have added it since this
            // list loaded, and the database only rejects byte-identical names.
            const before = cats.current;
            const { data: fresh, error: readError } = await (supabase as any)
                .from("exam_categories")
                .select(groupsKnown ? "id, name, group_id" : "id, name");
            if (readError) throw readError;
            const latest: ExamCategory[] = fresh ?? before;
            const recheck = judge(categoryName, latest);
            if (recheck.kind === "duplicate") {
                setCats(overlayFresh(cats.current, before, latest));
                toast.error(`"${recheck.match.name}" was already added`);
                return;
            }

            // A group that is not in the list yet (Gemini's, or one typed under
            // "New group…") first, so the list has its row.
            if (plan && !findGroupByName(plan.group, grps.current)) {
                const group = await addExamGroup(plan.group);
                if (group?.id && !grps.current.some(g => g.id === group.id)) setGrps(orderGroups([...grps.current, group]));
            }

            const row = await addExamCategory(categoryName, plan?.group);
            if (!row?.id || latest.some(c => c.id === row.id)) {
                setCats(overlayFresh(cats.current, before, latest));
                toast.error(`"${categoryName}" already exists`);
                return;
            }
            const added: ExamCategory = plan ? { id: row.id, name: row.name, group_id: row.group_id ?? null } : { id: row.id, name: row.name };
            setCats([...overlayFresh(cats.current, before, latest).filter(c => c.id !== row.id), added]);
            setJustAdded(row.id);
            // Only the name just added leaves the field: one typed while this
            // add was out stays, and so does a pick made for it.
            setDraft(d => (tidyName(d) === categoryName ? "" : d));
            setChoice(c => (c && c.key === groupNorm(categoryName) ? null : c));

            let learned = false;
            let alsoMoved = 0;
            let lessonError: any = null;
            if (plan?.learns) {
                try {
                    const { rule, moved_category_ids } = await addExamGroupRule(plan.keyword, plan.group);
                    if (rule.id) setRls(upsertRule(rls.current, rule));
                    if (moved_category_ids.length) setCats(repointCategories(cats.current, moved_category_ids, rule.group_id));
                    // The rule files what was waiting in Others at once: chips the
                    // admin never touched change section, so the toast says so.
                    alsoMoved = moved_category_ids.filter(id => id !== row.id).length;
                    learned = true;
                } catch (error: any) {
                    // The category is in; only the lesson is lost.
                    console.error("Error saving the filing rule:", error);
                    lessonError = error;
                }
            }
            const filedUnder = plan ? grps.current.find(g => g.id === row.group_id)?.name ?? plan.group : null;
            const moreMoved = alsoMoved
                ? `, and ${alsoMoved === 1 ? "1 category" : `${alsoMoved.toLocaleString("en-IN")} categories`} from Others moved there now`
                : "";
            toast.success(
                `Added "${row.name}"`,
                filedUnder
                    ? { description: learned ? `Filed under ${filedUnder}. Later names with “${plan!.keyword}” go there too${moreMoved}.` : `Filed under ${filedUnder}.` }
                    : undefined,
            );
            if (lessonError) toast.error(`The rule for “${plan!.keyword}” was not saved`, { description: lessonError?.message });
        } catch (error: any) {
            console.error("Error adding category:", error);
            toast.error(error?.message || "Failed to add category");
        } finally {
            setAdding(false);
            // Back to the field for the next name — unless the admin went on to
            // something else while this one was out (a Move menu, the other panel).
            const active = document.activeElement;
            if (!active || active === document.body || formRef.current?.contains(active)) inputRef.current?.focus();
        }
    };

    /**
     * Removing only drops the option from the creator picker — exams already
     * filed under it keep their text — so it is instant with an Undo, not a
     * type-the-name dialog.
     */
    const remove = async (cat: ExamCategory) => {
        setRemoving(prev => new Set(prev).add(cat.id));
        try {
            await deleteExamCategory(cat.id);
            setCats(cats.current.filter(c => c.id !== cat.id));
            const fromGroupId = groupsKnown ? cat.group_id ?? null : null;
            toast(`Removed "${cat.name}"`, {
                description: "Exams already using it keep their category.",
                action: {
                    label: "Undo",
                    onClick: async () => {
                        try {
                            // Back into the group it sat in while that group still exists;
                            // otherwise the rules file it again, as for any new name.
                            const group = fromGroupId ? grps.current.find(g => g.id === fromGroupId) : undefined;
                            const row = await addExamCategory(cat.name, group?.name);
                            if (!row?.id) throw new Error(`Could not restore "${cat.name}"`);
                            const restored: ExamCategory = groupsKnown
                                ? { id: row.id, name: row.name, group_id: row.group_id ?? null }
                                : { id: row.id, name: row.name };
                            setCats([...cats.current.filter(c => c.id !== row.id), restored]);
                            setJustAdded(row.id);
                        } catch (error: any) {
                            toast.error(error?.message || `Could not restore "${cat.name}"`);
                        }
                    },
                },
            });
        } catch (error: any) {
            console.error("Error deleting category:", error);
            toast.error(error?.message || "Failed to remove category");
        } finally {
            setRemoving(prev => {
                const next = new Set(prev);
                next.delete(cat.id);
                return next;
            });
        }
    };

    /** Optimistic: the chip jumps at once and jumps back if the database says no. */
    const move = async (cat: ExamCategory, group: ExamGroup, fromGroupId: string | null) => {
        if (fromGroupId === group.id) return;
        const before = cat.group_id ?? null;
        setMoving(prev => new Set(prev).add(cat.id));
        setCats(cats.current.map(c => (c.id === cat.id ? { ...c, group_id: group.id } : c)));
        setJustAdded(cat.id);
        try {
            await setExamCategoryGroup(cat.id, group.id);
            toast.success(`Moved "${cat.name}" to ${group.name}`);
        } catch (error: any) {
            console.error("Error moving category:", error);
            // Back where it was, unless something has moved it again since.
            setCats(cats.current.map(c => (c.id === cat.id && c.group_id === group.id ? { ...c, group_id: before } : c)));
            toast.error(error?.message || "Failed to move category");
        } finally {
            setMoving(prev => {
                const next = new Set(prev);
                next.delete(cat.id);
                return next;
            });
            setRefocusMove(cat.id);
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
                return { tone: "ok", icon: Check, text: <>Press Enter to add <strong className="font-semibold">{tidyName(draft)}</strong>.</> };
            default:
                return { tone: "muted", icon: null, text: <>Search the list, or type a new exam name and press Enter.</> };
        }
    })();

    // Where the new name goes: the second status line, beside its picker.
    const groupLine: { tone: "muted" | "error"; icon: LucideIcon; iconClass?: string; spin?: boolean; title?: string; text: ReactNode } | null = (() => {
        if (!prediction) return null;
        const strong = (value: string) => <strong className="font-semibold text-foreground">{value}</strong>;
        if (target.error) return { tone: "error", icon: AlertCircle, text: target.error };
        if (overridden) {
            return { tone: "muted", icon: FolderInput, iconClass: "text-foreground", text: <>Will be filed under {strong(target.name)}{target.isNew ? " (new group)" : ""} — your pick.</> };
        }
        switch (prediction.source) {
            case "rule":
                return {
                    tone: "muted",
                    icon: FolderInput,
                    iconClass: "text-emerald-600",
                    text: <>Will be filed under {strong(prediction.group)} <span className="text-muted-foreground/80">· rule “{prediction.keyword}”</span></>,
                };
            case "checking":
                return { tone: "muted", icon: Loader2, spin: true, text: <>Checking which group fits…</> };
            case "suggested":
                return {
                    tone: "muted",
                    icon: Sparkles,
                    iconClass: "text-violet-600 dark:text-violet-300",
                    title: prediction.reason || undefined,
                    text: <>Suggested: {strong(prediction.group)}{prediction.isNew ? " (new group)" : ""}</>,
                };
            case "search":
                // Not the "filed under" line, which reads as Gemini having had no
                // answer: none was asked for here, and a whole new name that only
                // begins a chip's word ("BITS" beside "BITSAT") has no other prompt
                // to pick its group.
                return {
                    tone: "muted",
                    icon: Search,
                    text: <>No rule matched — no suggestion while this reads as part of an existing name; pick a group if it is new.</>,
                };
            default:
                return { tone: "muted", icon: FolderInput, text: <>No rule matched — filed under {strong(othersName)}</> };
        }
    })();

    const StatusIcon = status.icon;
    const GroupIcon = groupLine?.icon ?? null;
    const addBlocked = !canAdd || adding || (groupsKnown && (!target.name || !!target.error));
    const inUseTotal = usage ? sorted.filter(c => (usage.get(categoryKey(c.name)) ?? 0) > 0).length : null;

    const renderChip = (cat: ExamCategory, groupId: string | null) => {
        const key = categoryKey(cat.name);
        const count = usage?.get(key) ?? 0;
        const isMatch = highlightKey === key;
        const isNew = justAdded === cat.id;
        const isMoving = moving.has(cat.id);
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
                    removing.has(cat.id) && "opacity-50",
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
                {groupsKnown && orderedGroups.length > 0 && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                ref={(el) => { if (el) moveRefs.current.set(cat.id, el); else moveRefs.current.delete(cat.id); }}
                                type="button"
                                disabled={isMoving}
                                className="rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground focus-visible:text-foreground group-hover:text-muted-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground"
                                aria-label={`Move ${cat.name}`}
                                title="Move to another group"
                            >
                                {isMoving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderInput className="h-3.5 w-3.5" />}
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="max-h-[70vh] w-56 overflow-y-auto">
                            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Move to</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {orderedGroups.map(g => (
                                <DropdownMenuCheckboxItem
                                    key={g.id}
                                    checked={g.id === groupId}
                                    onSelect={() => { void move(cat, g, groupId); }}
                                >
                                    {g.name}
                                </DropdownMenuCheckboxItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                <button
                    type="button"
                    onClick={() => remove(cat)}
                    disabled={removing.has(cat.id)}
                    className="rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:text-red-600 group-hover:text-muted-foreground"
                    aria-label={`Remove ${cat.name}`}
                    title={`Remove ${cat.name}`}
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </li>
        );
    };

    // min-w-0: the console's Settings grid grows its column to the widest
    // card's min-content, where a truncated group name in a section heading
    // still counts at full width; without it one long name pushes the whole
    // tab past a phone's edge.
    return (
        <section className="min-w-0 rounded-2xl border border-border/70 bg-card shadow-xs">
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
                    ref={formRef}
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
                            aria-describedby={groupLine ? "category-draft-status category-draft-group" : "category-draft-status"}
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
                            disabled={addBlocked}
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
                        <span className="min-w-0 [overflow-wrap:anywhere]">{status.text}</span>
                    </p>
                    {groupLine && GroupIcon && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-1">
                            <p
                                id="category-draft-group"
                                aria-live="polite"
                                title={groupLine.title}
                                className={cn(
                                    "flex min-w-0 flex-1 basis-48 items-center gap-1.5 text-xs",
                                    groupLine.tone === "error" ? "text-red-600" : "text-muted-foreground",
                                )}
                            >
                                <GroupIcon className={cn("h-3.5 w-3.5 shrink-0", groupLine.spin && "animate-spin", groupLine.iconClass)} aria-hidden />
                                <span className="min-w-0 [overflow-wrap:anywhere]">{groupLine.text}</span>
                            </p>
                            <GroupChooser
                                groups={orderedGroups}
                                choice={chooserValue}
                                onChoiceChange={(next) => setChoice({
                                    key: draftKey,
                                    value: next,
                                    groupId: next.mode === "list" ? findGroupByName(next.name, groups)?.id ?? null : null,
                                })}
                                extraName={prediction?.source === "suggested" && prediction.isNew ? prediction.group : null}
                                label="Group for the new category"
                                invalid={!!target.error}
                                disabled={adding}
                                onCancelNew={() => { setChoice(null); inputRef.current?.focus(); }}
                            />
                        </div>
                    )}
                </form>

                <div>
                    <div className="mb-2 flex items-baseline justify-between px-1">
                        <p className="text-xs font-medium text-muted-foreground">
                            {query && !loading ? `${visible.length} of ${categories.length} match` : "All categories"}
                        </p>
                        {usage && <p className="text-[11px] text-muted-foreground">Chip number = exams using it</p>}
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
                        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground [overflow-wrap:anywhere]">
                            Nothing called <span className="font-medium text-foreground">{tidyName(draft)}</span> yet.
                            {canAdd && <> Press <kbd className="rounded border border-border bg-muted px-1 font-sans text-[11px]">Enter</kbd> to add it.</>}
                        </p>
                    ) : sections ? (
                        // No height cap on the sectioned view: a scroll box cut chips
                        // mid-row and hid the Law and Others sections — the ones the
                        // groups panel's nudge points at. A tall Settings page is fine.
                        <div className="space-y-3 pr-1">
                            {sections.map(({ group, categories: list }) => (
                                <div key={group.id} role="group" aria-label={group.name}>
                                    <h3 className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        <span className="truncate">{group.name}</span>
                                        <span className="rounded-full bg-foreground/[0.07] px-1.5 text-[10px] tabular-nums">{list.length}</span>
                                    </h3>
                                    <ul className="flex flex-wrap content-start gap-2">
                                        {list.map(cat => renderChip(cat, group.id))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <ul className="flex max-h-72 flex-wrap content-start gap-2 overflow-y-auto pr-1">
                            {visible.map(cat => renderChip(cat, null))}
                        </ul>
                    )}

                    {!loading && groupsKnown === false && (
                        <p className="mt-3 px-1 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                            Exam groups need <code className="rounded bg-muted px-1 py-0.5 text-[10px] text-foreground">{EXAM_GROUPS_MIGRATION}</code>.
                        </p>
                    )}
                </div>
            </div>
        </section>
    );
};

export default ExamCategoriesPanel;
