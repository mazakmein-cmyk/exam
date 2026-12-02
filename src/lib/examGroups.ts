/**
 * examGroups.ts — the pure half of exam groups: one layer above exam categories.
 *
 *   Exam group   "Engineering", "Banking & Insurance", "SSC" …  (exam_groups)
 *   Category     "JEE Main", "SBI SO", "SSC MTS" …              (exam_categories)
 *   Exam         carries its category as plain text             (exams.exam_category)
 *
 * A category belongs to exactly one group; an exam's group is derived through
 * its category name and never stored. A category with no group — or one the
 * admin list does not know — reads as "Others", the system group that the
 * migration guarantees exists.
 *
 * Everything here is pure (no Supabase, no React) so the Node tests can drive
 * it directly. The fetches live in examCategoryData.ts (public pages) and
 * adminExamGroups.ts (the console).
 *
 * MATCHING mirrors supabase/migrations/20261202000000_exam_groups.sql exactly:
 *   norm(x)  lower-case, every run of non-alphanumerics -> one space, trimmed
 *   a rule keyword (stored in norm form) matches a category when
 *   " keyword " is a substring of " norm(category) ". Longest keyword wins;
 *   equal lengths tie-break on the keyword's code units ("mts" < "ssc"), the
 *   same order SQL's COLLATE "C" gives, so the two never disagree.
 * Two differences, both outside ASCII: SQL's [[:alnum:]] is locale-dependent
 * where JavaScript's \p{L}\p{M}\p{N} is not (the \p{M} keeps Hindi vowel
 * signs and viramas, so कल and काल stay two words), and only JavaScript folds
 * compatibility forms (NFKC: full-width "ＪＥＥ" reads as "jee"). They agree
 * on every ASCII name, which is every name the seed and the admin have
 * written so far; the database's answer is the one that persists, the
 * JavaScript one only previews it.
 */

export type ExamGroup = {
    id: string;
    name: string;
    slug: string;
    sort_order: number;
    is_system: boolean;
};

export type ExamCategoryRow = {
    id: string;
    name: string;
    /** NULL reads as "Others". Absent on a database without the migration. */
    group_id?: string | null;
};

export type ExamGroupRule = {
    id: string;
    /** Already in norm form (the database enforces it). */
    keyword: string;
    group_id: string;
};

export const OTHERS_GROUP_NAME = "Others";
/** The library's URL filter: /marketplace?group=engineering,ssc */
export const GROUP_PARAM = "group";
export const EXAM_GROUPS_MIGRATION = "20261202000000_exam_groups.sql";
export const MAX_GROUP_NAME_LENGTH = 50;

/** What gets stored: trimmed, inner runs of whitespace collapsed. */
export const tidyName = (name: string): string => name.trim().replace(/\s+/g, " ");

/** SQL exam_group_norm: "MHT-CET  2026" -> "mht cet 2026". */
export const groupNorm = (value: string): string =>
    value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
        .trim();

/** SQL exam_group_key — identity for duplicate checks: "SSC MTS" = "ssc-mts" = "SSCMTS". */
export const groupKey = (value: string): string => groupNorm(value).replace(/ /g, "");

/** SQL exam_group_slug — the URL form: "Banking & Insurance" -> "banking-insurance". */
export const slugifyGroup = (value: string): string => groupNorm(value).replace(/ /g, "-");

/**
 * The same identity rule, under the name the admin panels use for categories
 * (exam_category is free text on exams, so spacing and case must not split one
 * category into two).
 */
export const categoryKey = groupKey;

/** A rule keyword as the database stores it. */
export const normalizeRuleKeyword = groupNorm;

/** The rule that files `categoryName`, or null. See MATCHING above. */
export function matchGroupRule(categoryName: string, rules: ExamGroupRule[]): ExamGroupRule | null {
    const hay = ` ${groupNorm(categoryName)} `;
    if (hay.trim() === "") return null;
    let best: ExamGroupRule | null = null;
    let bestKeyword = "";
    for (const rule of rules) {
        const keyword = normalizeRuleKeyword(rule.keyword ?? "");
        if (!keyword || !hay.includes(` ${keyword} `)) continue;
        const wins =
            !best ||
            keyword.length > bestKeyword.length ||
            (keyword.length === bestKeyword.length && keyword < bestKeyword);
        if (wins) {
            best = rule;
            bestKeyword = keyword;
        }
    }
    return best;
}

export const isOthersGroup = (group: Pick<ExamGroup, "name" | "is_system">): boolean =>
    group.is_system || groupKey(group.name) === groupKey(OTHERS_GROUP_NAME);

/** The id of the stand-in below: never a database row. */
export const OTHERS_STAND_IN_ID = "__others__";

/**
 * "Others" for a list that has no row for it: the public read only carries
 * groups that file a category (examCategoryData.ts), and a half-applied
 * database may have none at all. Its slug is the real one's — the console
 * cannot rename "Others" — so ?group=others resolves either way.
 */
export const othersStandIn = (): ExamGroup => ({
    id: OTHERS_STAND_IN_ID,
    name: OTHERS_GROUP_NAME,
    slug: slugifyGroup(OTHERS_GROUP_NAME),
    sort_order: 100000,
    is_system: true,
});

/**
 * Admin order, "Others" always last. Total: two names that only case or an
 * accent tells apart ("Cafe", "Café" — different groups to the database) fall
 * back to their code units, so the order never depends on the order the rows
 * arrived in.
 */
export function orderGroups<T extends Pick<ExamGroup, "name" | "sort_order" | "is_system">>(groups: T[]): T[] {
    return [...groups].sort((a, b) => {
        const ao = isOthersGroup(a), bo = isOthersGroup(b);
        if (ao !== bo) return ao ? 1 : -1;
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return (
            a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
            (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
        );
    });
}

export const findOthersGroup = (groups: ExamGroup[]): ExamGroup | null =>
    groups.find(isOthersGroup) ?? null;

export const findGroupByName = (name: string, groups: ExamGroup[]): ExamGroup | null => {
    const key = groupKey(name);
    if (!key) return null;
    return groups.find((g) => groupKey(g.name) === key) ?? null;
};

/** Snap a URL slug (any casing/spacing) onto the group it names. */
export const findGroupBySlug = (slug: string, groups: ExamGroup[]): ExamGroup | null => {
    const wanted = slugifyGroup(slug);
    if (!wanted) return null;
    return groups.find((g) => g.slug === wanted || slugifyGroup(g.name) === wanted) ?? null;
};

/**
 * categoryKey(name) -> the category's group. Categories whose group_id is
 * null or unknown map to "Others" when that group is present, else are left
 * out (the caller then treats them as ungrouped).
 *
 * Two spellings of one category ("SSC CGL", "ssc-cgl") share a key. Filed
 * apart, the group earlier in admin order wins — so one that is filed always
 * beats one left in "Others", and the answer never depends on the order the
 * rows arrived in (the public read does not sort them).
 */
export function buildCategoryGroupIndex(
    categories: ExamCategoryRow[],
    groups: ExamGroup[]
): Map<string, ExamGroup> {
    const byId = new Map(groups.map((g) => [g.id, g]));
    const rank = new Map(orderGroups(groups).map((g, i) => [g.id, i]));
    const others = findOthersGroup(groups);
    const index = new Map<string, ExamGroup>();
    for (const category of categories) {
        const key = categoryKey(category.name);
        if (!key) continue;
        const group = (category.group_id && byId.get(category.group_id)) || others;
        if (!group) continue;
        const held = index.get(key);
        if (!held || (rank.get(group.id) ?? Infinity) < (rank.get(held.id) ?? Infinity)) index.set(key, group);
    }
    return index;
}

/**
 * The group an exam's category text belongs to. A category the admin list
 * does not know (a creator typed it years ago, or the admin removed it) is
 * "Others" — the same answer the database gives an unmatched name.
 */
export function groupOfCategory(
    category: string | null | undefined,
    index: Map<string, ExamGroup>,
    groups: ExamGroup[]
): ExamGroup | null {
    const key = categoryKey(category ?? "");
    if (!key) return findOthersGroup(groups);
    return index.get(key) ?? findOthersGroup(groups);
}

/** Does an exam filed under `category` belong to one of the selected group slugs? */
export function examMatchesGroups(
    category: string | null | undefined,
    selectedSlugs: string[],
    index: Map<string, ExamGroup>,
    groups: ExamGroup[]
): boolean {
    if (selectedSlugs.length === 0) return false;
    const group = groupOfCategory(category, index, groups);
    return group !== null && selectedSlugs.includes(group.slug);
}

/**
 * Every group in admin order with the categories filed under it (ungrouped
 * and unknown-group categories under "Others"). Groups with no categories are
 * included — the console shows them; pickers drop them.
 */
export function groupCategories<T extends ExamCategoryRow>(
    categories: T[],
    groups: ExamGroup[]
): { group: ExamGroup; categories: T[] }[] {
    const ordered = orderGroups(groups);
    const others = findOthersGroup(ordered);
    const buckets = new Map<string, T[]>(ordered.map((g) => [g.id, []]));
    const stray: T[] = [];
    for (const category of categories) {
        const bucket = category.group_id ? buckets.get(category.group_id) : undefined;
        if (bucket) bucket.push(category);
        else if (others) buckets.get(others.id)!.push(category);
        else stray.push(category);
    }
    const sortNames = (list: T[]) =>
        list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    const result = ordered.map((group) => ({ group, categories: sortNames(buckets.get(group.id)!) }));
    if (stray.length > 0) {
        // No "Others" row at all (cannot happen after the migration's self-check,
        // but a list from a half-applied database must still render).
        result.push({ group: othersStandIn(), categories: sortNames(stray) });
    }
    return result;
}

/**
 * ?group=a,b and ?group=a&group=b are both accepted, like ?category=.
 * Returns slugs as written; canonicalizeGroupSlugs snaps them onto real groups.
 */
export function parseGroupParam(params: URLSearchParams): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of params.getAll(GROUP_PARAM)) {
        for (const part of raw.split(",")) {
            const slug = slugifyGroup(part);
            if (slug && !seen.has(slug)) {
                seen.add(slug);
                out.push(slug);
            }
        }
    }
    return out;
}

/**
 * Snap URL-supplied group slugs onto the groups' own slugs. Unknown slugs are
 * dropped — but only once the group list is known; before that (still loading,
 * or a database without the migration) the selection is kept as written so a
 * shared link does not lose its filter while the page is still resolving.
 */
export function canonicalizeGroupSlugs(selected: string[], groups: ExamGroup[]): string[] {
    if (groups.length === 0) return selected;
    const out: string[] = [];
    for (const slug of selected) {
        const group = findGroupBySlug(slug, groups);
        if (group && !out.includes(group.slug)) out.push(group.slug);
    }
    return out;
}
