/**
 * libraryGroupFilter.ts — the exam library's group/category filter as pure
 * functions: which options the picker offers, what each tick does to the
 * selection, and which exams pass.
 *
 * Two levels, one link:
 *   ?group=engineering     every paper whose category is filed under Engineering
 *   ?category=JEE%20Main   exactly the papers carrying that category text
 * Both may sit in one URL, and an exam passes when it matches EITHER. The picker
 * never holds a group together with one of that group's own categories (see
 * toggleCategorySelection), so the union never says two things at once.
 *
 * No React and no Supabase here, so the Node tests drive it directly. The
 * callers are the library page (Marketplace.tsx) and ExamGroupPicker.tsx.
 */
import {
    type ExamGroup,
    examMatchesGroups,
    findGroupBySlug,
    findOthersGroup,
    groupKey,
    groupOfCategory,
    othersStandIn,
} from "@/lib/examGroups";

export type PickerCategory = {
    /** The category text exactly as the exams carry it: what ?category= holds. */
    value: string;
    label: string;
    /** Published exams carrying it. 0 only for a selected category kept so it can be unticked. */
    count: number;
};

export type PickerGroup = {
    group: ExamGroup;
    /** Published exams filed under the group, the uncategorised ones in "Others" included. */
    count: number;
    categories: PickerCategory[];
};

/** What the picker reads and writes: group slugs, and category texts. */
export type GroupPickerSelection = {
    groups: string[];
    categories: string[];
};

/** "all": its slug is selected. "some": one or more of its categories are. */
export type GroupSelectionState = "all" | "some" | "none";

/** An exam's category text -> its group, as groupOfCategory answers. */
export type GroupResolver = (category: string | null | undefined) => ExamGroup | null;

export type PickerTriggerLabel =
    | { kind: "placeholder" }
    | { kind: "one"; text: string }
    | { kind: "many"; count: number };

export type PickerSearchHit = {
    entry: PickerGroup;
    /** The group's categories the query matched, shown under its row. */
    categories: PickerCategory[];
};

const byName = (names: string[]): string[] =>
    [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

/**
 * The public category read only carries groups that file at least one
 * category, so a library whose admin moved every category out of "Others"
 * would have no "Others" to put an unknown category under. That read already
 * closes its list with othersStandIn() (examCategoryData.ts); this is the
 * library's own guarantee of the same rule for any list it is handed, so
 * "unknown category reads as Others" holds and the slug "others" resolves.
 * An empty list stays empty: no groups known means no group filter at all.
 */
export function withOthersGroup(groups: ExamGroup[]): ExamGroup[] {
    if (groups.length === 0 || findOthersGroup(groups)) return groups;
    return [...groups, othersStandIn()];
}

/**
 * groupOfCategory, remembered per category text for one pass over the
 * library. Each lookup normalises the text (NFKC and a Unicode regex), and
 * a category the admin list does not know normalises every group name too on
 * its way to "Others". The library has a few dozen category texts and can
 * have a thousand papers, and it re-filters on every keystroke in the search
 * box, so a pass pays once per distinct text instead of once per paper.
 * Make a fresh one per pass: it assumes index and groups do not change under it.
 */
export function cachedGroupOf(index: Map<string, ExamGroup>, groups: ExamGroup[]): GroupResolver {
    const seen = new Map<string, ExamGroup | null>();
    return (category) => {
        // null, undefined and "" are all "no category": one entry.
        const key = category ?? "";
        let group = seen.get(key);
        if (group === undefined) {
            group = groupOfCategory(category, index, groups);
            seen.set(key, group);
        }
        return group;
    };
}

export type PickerGroupsInput = {
    /** exam_category of every PUBLISHED exam, one entry per exam: repeats are the counts. */
    examCategories: ReadonlyArray<string | null | undefined>;
    /** Admin order, "Others" last, as useExamCategories() hands them over. */
    groups: ExamGroup[];
    /** categoryKey(name) -> group, from the same hook. */
    index: Map<string, ExamGroup>;
    selectedGroups: string[];
    selectedCategories: string[];
    /** Order inside a group. The library passes orderExamCategories. */
    orderCategories?: (names: string[]) => string[];
};

/**
 * The picker's options, built from what is PUBLISHED: a group or category no
 * published exam sits under is a dead option, and the library has never
 * offered those. The exception is anything already selected. A shared link
 * can name a group or category before its first paper is published, and an
 * option you cannot see is an option you cannot switch back off.
 */
export function buildPickerGroups({
    examCategories,
    groups,
    index,
    selectedGroups,
    selectedCategories,
    orderCategories = byName,
}: PickerGroupsInput): PickerGroup[] {
    const groupCounts = new Map<string, number>();
    const categoryCounts = new Map<string, Map<string, number>>();
    const groupOf = cachedGroupOf(index, groups);

    const file = (category: string | null | undefined, weight: number) => {
        const group = groupOf(category);
        if (!group) return;
        groupCounts.set(group.id, (groupCounts.get(group.id) ?? 0) + weight);
        // An exam with no category still counts toward its group ("Others"),
        // but there is no category text to tick, so it gets no row of its own.
        if (typeof category !== "string" || category.trim() === "") return;
        let bucket = categoryCounts.get(group.id);
        if (!bucket) {
            bucket = new Map();
            categoryCounts.set(group.id, bucket);
        }
        bucket.set(category, (bucket.get(category) ?? 0) + weight);
    };
    for (const category of examCategories) file(category, 1);
    // Weight 0: kept on screen, but a link cannot invent papers.
    for (const category of selectedCategories) file(category, 0);

    const wanted = new Set(
        selectedGroups.map((slug) => findGroupBySlug(slug, groups)?.id).filter(Boolean)
    );
    const out: PickerGroup[] = [];
    for (const group of groups) {
        const count = groupCounts.get(group.id) ?? 0;
        const bucket = categoryCounts.get(group.id);
        if (count === 0 && !bucket && !wanted.has(group.id)) continue;
        const names = bucket ? orderCategories([...bucket.keys()]) : [];
        out.push({
            group,
            count,
            categories: names.map((value) => ({ value, label: value, count: bucket?.get(value) ?? 0 })),
        });
    }
    return out;
}

/**
 * The library's category/group filter for one exam: nothing selected passes
 * everything; otherwise the exam's exact category text is ticked (as the
 * category filter has always matched), or its category is filed under a
 * ticked group.
 *
 * `groupOf` is for a caller filtering a whole list in one pass (see
 * cachedGroupOf). It gives the same answer as examMatchesGroups, which is
 * what runs without it.
 */
export function matchesLibraryGroupFilter(
    category: string | null | undefined,
    selectedCategories: string[],
    selectedGroups: string[],
    index: Map<string, ExamGroup>,
    groups: ExamGroup[],
    groupOf?: GroupResolver
): boolean {
    if (selectedCategories.length === 0 && selectedGroups.length === 0) return true;
    if (category && selectedCategories.includes(category)) return true;
    if (!groupOf) return examMatchesGroups(category, selectedGroups, index, groups);
    if (selectedGroups.length === 0) return false;
    const group = groupOf(category);
    return group !== null && selectedGroups.includes(group.slug);
}

export function groupSelectionState(entry: PickerGroup, selection: GroupPickerSelection): GroupSelectionState {
    if (selection.groups.includes(entry.group.slug)) return "all";
    return entry.categories.some((c) => selection.categories.includes(c.value)) ? "some" : "none";
}

/**
 * A tick on the group row (or "All <group>"): the whole group on or off. Either
 * way its categories leave the selection. Turning it on makes them redundant,
 * and turning it off means none of it.
 */
export function toggleGroupSelection(entry: PickerGroup, selection: GroupPickerSelection): GroupPickerSelection {
    const slug = entry.group.slug;
    const own = new Set(entry.categories.map((c) => c.value));
    const categories = selection.categories.filter((c) => !own.has(c));
    const groups = selection.groups.includes(slug)
        ? selection.groups.filter((g) => g !== slug)
        : [...selection.groups, slug];
    return { groups, categories };
}

/**
 * A tick on one category of `entry`.
 *
 * While the whole group is selected every category in it reads as ticked, so
 * the click is an UNtick: the group turns into its other categories, spelled
 * out, with this one left out. Ticking the last unticked category of a group
 * goes the other way and collapses them back into the group, so the link
 * says ?group=engineering rather than listing every category in it.
 *
 * That collapse is only taken when the rows ARE the group. "Others" also
 * holds the papers with no category at all, which have no row to tick:
 * there, every row ticked is fewer papers than ?group=others, and folding
 * into the slug would quietly add the ones nobody ticked.
 */
export function toggleCategorySelection(
    entry: PickerGroup,
    value: string,
    selection: GroupPickerSelection
): GroupPickerSelection {
    const slug = entry.group.slug;
    const own = entry.categories.map((c) => c.value);

    if (selection.groups.includes(slug)) {
        const rest = own.filter((c) => c !== value && !selection.categories.includes(c));
        return {
            groups: selection.groups.filter((g) => g !== slug),
            categories: [...selection.categories.filter((c) => c !== value), ...rest],
        };
    }
    if (selection.categories.includes(value)) {
        return { groups: selection.groups, categories: selection.categories.filter((c) => c !== value) };
    }
    const categories = [...selection.categories, value];
    const rowsAreTheGroup = entry.categories.reduce((sum, c) => sum + c.count, 0) === entry.count;
    if (rowsAreTheGroup && own.length > 0 && own.every((c) => categories.includes(c))) {
        return {
            groups: [...selection.groups, slug],
            categories: categories.filter((c) => !own.includes(c)),
        };
    }
    return { groups: selection.groups, categories };
}

/** One selection reads as its name; two or more collapse to a count, like MultiSelectDropdown. */
export function pickerTriggerLabel(entries: PickerGroup[], selection: GroupPickerSelection): PickerTriggerLabel {
    const total = selection.groups.length + selection.categories.length;
    if (total === 0) return { kind: "placeholder" };
    if (total > 1) return { kind: "many", count: total };
    if (selection.groups.length === 1) {
        const slug = selection.groups[0];
        return { kind: "one", text: entries.find((e) => e.group.slug === slug)?.group.name ?? slug };
    }
    const value = selection.categories[0];
    for (const entry of entries) {
        const hit = entry.categories.find((c) => c.value === value);
        if (hit) return { kind: "one", text: hit.label };
    }
    return { kind: "one", text: value };
}

/**
 * Case-insensitive substring, plus the same identity rule the categories use,
 * so "ssc-mts", "ssc mts" and "sscmts" all find "SSC MTS".
 */
export function matchesPickerSearch(label: string, query: string): boolean {
    const lowered = query.trim().toLowerCase();
    if (!lowered) return true;
    if (label.toLowerCase().includes(lowered)) return true;
    const key = groupKey(query);
    return key !== "" && groupKey(label).includes(key);
}

/**
 * The first level's search: a group whose name matches shows its row; a
 * category that matches shows its group's row with the category listed under
 * it, tickable right there, so typing "jee" is one step from ticking JEE Main.
 */
export function searchPickerGroups(entries: PickerGroup[], query: string): PickerSearchHit[] {
    if (!query.trim()) return entries.map((entry) => ({ entry, categories: [] }));
    const hits: PickerSearchHit[] = [];
    for (const entry of entries) {
        const categories = entry.categories.filter((c) => matchesPickerSearch(c.label, query));
        if (categories.length > 0 || matchesPickerSearch(entry.group.name, query)) {
            hits.push({ entry, categories });
        }
    }
    return hits;
}

/** Display names for selected slugs, for sentences like the library's empty state. */
export function selectedGroupNames(slugs: string[], groups: ExamGroup[]): string[] {
    return slugs.map((slug) => findGroupBySlug(slug, groups)?.name ?? slug);
}
