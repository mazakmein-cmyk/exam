/**
 * homeExamContext.ts — the home page's "which exam are you preparing for?"
 * state, kept honest in the URL and sticky across visits.
 *
 * The chosen exam is a page-level context switch: every cluster below the hero
 * re-filters to it. It lives in `?exam=ssc-mts` (same URL-as-state contract the
 * library's ?category= filter follows, so a chosen context is a shareable
 * link), and is mirrored to localStorage so a returning aspirant's page opens
 * already tuned to their exam — they never re-state a choice they already made.
 *
 * The URL carries a SLUG, not the raw category string: categories are
 * creator-entered ("SSC MTS"), and a URL should not depend on their casing or
 * spacing. matchCategoryBySlug snaps a slug back onto the exact string the
 * exams use — the same canonicalization idea the library applies to ?category=.
 *
 * One level up sits the exam's GROUP (Engineering, SSC, Banking & Insurance …),
 * shown as tabs over the chips. Same contract: `?group=engineering` — the slug
 * the library's own ?group= filter reads — mirrored to localStorage. Groups
 * only exist once 20261202000000_exam_groups.sql is pasted; until then every
 * group helper below is handed an empty list and the page is what it was.
 */

import { type ExamGroup, GROUP_PARAM, categoryKey, findGroupBySlug, isOthersGroup, parseGroupParam } from "@/lib/examGroups";
import type { HeroCopy } from "@/i18n/homeCopy";

export const EXAM_PARAM = "exam";

const STORAGE_KEY = "mocksetu:preferred-exam";

/** "SSC MTS" → "ssc-mts". Stable for any creator-entered category string. */
export const slugifyCategory = (category: string): string =>
    category
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");

/** Snap a URL slug back onto the exact category string the exams carry. */
export const matchCategoryBySlug = (slug: string, categories: string[]): string | null => {
    if (!slug) return null;
    const wanted = slugifyCategory(slug);
    return categories.find((c) => slugifyCategory(c) === wanted) ?? null;
};

export function readPreferredExam(): string | null {
    if (typeof localStorage === "undefined") return null;
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

export function rememberPreferredExam(category: string | null): void {
    if (typeof localStorage === "undefined") return;
    try {
        if (category) localStorage.setItem(STORAGE_KEY, category);
        else localStorage.removeItem(STORAGE_KEY);
    } catch {
        /* privacy mode — stickiness is optional */
    }
}

const GROUP_STORAGE_KEY = "mocksetu:preferred-group";

/**
 * The group tab the visitor last chose, kept as its SLUG — the token the URL
 * carries — so the page reads both the same way. A slug follows its group's
 * name, so a group renamed since the last visit simply resolves to no group
 * and the page opens on "All".
 */
export function readPreferredGroup(): string | null {
    if (typeof localStorage === "undefined") return null;
    try {
        return localStorage.getItem(GROUP_STORAGE_KEY);
    } catch {
        return null;
    }
}

export function rememberPreferredGroup(slug: string | null): void {
    if (typeof localStorage === "undefined") return;
    try {
        if (slug) localStorage.setItem(GROUP_STORAGE_KEY, slug);
        else localStorage.removeItem(GROUP_STORAGE_KEY);
    } catch {
        /* privacy mode — stickiness is optional */
    }
}

/**
 * Router state carried by the exam chips and the group tabs. It marks a page
 * the visitor reached by stating a context ON this page — through a link that
 * wrote the whole context into the URL — so the URL alone drives it and the
 * sticky preferences are not consulted. The tap's own storage write says the
 * same thing, but the page must not hinge on that write having landed (a
 * storage that refuses writes, another browser tab writing in between): a URL
 * that dropped ?exam= on a second tap of the active chip, or ?group= on "All",
 * has to stay dropped. Every other arrival (a fresh visit, the logo, a sign-out
 * sending the visitor home) carries no mark, and the preferences fill the gaps
 * as they always have.
 */
export const HOME_CONTEXT_STATE = { homeContext: true } as const;

export const isHomeContextNavigation = (state: unknown): boolean =>
    typeof state === "object" && state !== null && (state as { homeContext?: unknown }).homeContext === true;

/**
 * The exams the platform courts even before the library carries papers for
 * them. The chip rail must read as "every big exam lives here", not as a
 * mirror of whatever happens to be published this week — a NEET aspirant who
 * sees only SSC chips concludes this site is not for them and leaves.
 * Selecting one of these with no published papers degrades gracefully: the
 * CTA and the shelf card route into the library's own honest empty state.
 */
export const FLAGSHIP_CATEGORIES = [
    "SSC MTS",
    "SSC CGL",
    "JEE Main",
    "NEET",
    "CAT",
    "GATE",
    "UPSC",
];

/**
 * The categories the hero offers as chips, most-relevant first.
 *
 * Live categories (ones with published exams) rank first by volume, with
 * SSC MTS pinned to the front while its 2026 cycle is the site's season.
 * The flagship list fills in behind them, de-duplicated by slug, so the rail
 * always shows the breadth of the platform even on a young library.
 */
export function rankHomeCategories(
    exams: Array<{ exam_category: string | null }>
): string[] {
    const counts = new Map<string, number>();
    exams.forEach((e) => {
        if (!e.exam_category) return;
        counts.set(e.exam_category, (counts.get(e.exam_category) ?? 0) + 1);
    });
    const ranked = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([category]) => category);
    const mtsIndex = ranked.findIndex((c) => slugifyCategory(c) === "ssc-mts");
    if (mtsIndex > 0) {
        const [mts] = ranked.splice(mtsIndex, 1);
        ranked.unshift(mts);
    }
    const seen = new Set(ranked.map(slugifyCategory));
    for (const flagship of FLAGSHIP_CATEGORIES) {
        if (!seen.has(slugifyCategory(flagship))) {
            ranked.push(flagship);
            seen.add(slugifyCategory(flagship));
        }
    }
    return ranked;
}

/** useExamCategories().groupOf — the group an exam's category text is filed under. */
export type GroupOf = (category: string | null | undefined) => ExamGroup | null;

/** One tab is no choice: the group row shows from two groups up. */
export const MIN_GROUP_TABS = 2;

/**
 * The group a chip is filed under on this page: useExamCategories().groupOf,
 * bar one case. A category the library has a paper in goes wherever the
 * library files it — "Others" when the admin list does not know it, as the
 * library's own ?group= filter does — so a tab and the shelf it links to
 * always agree. A flagship with no paper yet that the admin list does not
 * know either has no honest answer: the database's rules would file "NEET"
 * under Medical, but the public read does not carry them, and "Others" would
 * be a guess that shelves the very exams the chips exist to advertise in the
 * catch-all tab (on a library whose admin never added NEET or UPSC, that is
 * the whole "Others" tab). Such a flagship joins no group — it stays under
 * "All" — until the admin adds the category. Every helper below that takes a
 * GroupOf is handed this one, so the tabs, the chips under them and the
 * context they resolve all agree.
 */
export function homeGroupOf(
    exams: Array<{ exam_category: string | null }>,
    groupOf: GroupOf,
    groupIndex: ReadonlyMap<string, ExamGroup>
): GroupOf {
    const live = new Set<string>();
    exams.forEach((exam) => {
        if (exam.exam_category) live.add(exam.exam_category);
    });
    return (category) =>
        !category || live.has(category) || groupIndex.has(categoryKey(category)) ? groupOf(category) : null;
}

/**
 * The chips under a group tab: the rankHomeCategories ranking, kept to the
 * categories filed under `group`. One filter over the finished list, so every
 * rule above still holds inside a group — live categories first by volume,
 * then the flagship fill-in (now only the group's own flagships) — and SSC MTS
 * keeps its pin only where it belongs: first under SSC, absent from
 * Engineering. A null group is "All": the ranking unchanged.
 */
export function rankHomeCategoriesInGroup(
    exams: Array<{ exam_category: string | null }>,
    group: ExamGroup | null,
    groupOf: GroupOf
): string[] {
    const ranked = rankHomeCategories(exams);
    if (!group) return ranked;
    return ranked.filter((category) => groupOf(category)?.id === group.id);
}

/**
 * The group tabs over the chips, in the order given (admin order). A group
 * earns a tab when the library has a paper filed under it, or when it holds a
 * flagship exam — the two sources the chips are drawn from — so no tab ever
 * opens onto an empty row of chips. A paper with no category earns nothing: it
 * has no chip to show under any tab.
 */
export function homeGroupTabs(
    exams: Array<{ exam_category: string | null }>,
    groups: ExamGroup[],
    groupOf: GroupOf
): ExamGroup[] {
    const earned = new Set<string>();
    const earn = (category: string | null) => {
        const group = category ? groupOf(category) : null;
        if (group) earned.add(group.id);
    };
    exams.forEach((exam) => earn(exam.exam_category));
    FLAGSHIP_CATEGORIES.forEach(earn);
    return groups.filter((group) => earned.has(group.id));
}

/**
 * The page's context, from what the URL states and what the sticky
 * preferences remember: URL first (shareable links win), storage for whatever
 * the URL leaves out. Each slug is snapped onto something real — the exam onto
 * a chip category, the group onto a tab on show — and anything that does not
 * snap means NO context. A group with no tab on show (fewer than two, or none
 * before the migration) would be a filter the visitor could neither see nor
 * undo, so it never applies.
 *
 * An exam outside the chosen group would contradict its tab. Only a
 * hand-edited link, or two browser tabs taking turns with the preferences,
 * gets there: what the URL states beats what was remembered, and between
 * equals the exam wins — it is the more specific choice.
 */
export function resolveHomeContext(input: {
    params: URLSearchParams;
    /** The sticky preferences — both null after a chip or tab tap (HOME_CONTEXT_STATE). */
    stored: { exam: string | null; group: string | null };
    /** Every category a chip can name (rankHomeCategories). */
    categories: string[];
    /** The group tabs (homeGroupTabs). */
    groupTabs: ExamGroup[];
    groupOf: GroupOf;
}): { selectedCategory: string | null; selectedGroup: ExamGroup | null } {
    const urlExam = input.params.get(EXAM_PARAM);
    // The library's own forms are all accepted (?group=a,b and ?group=a&group=b
    // as well as one slug): the first slug that names a tab wins, so a link
    // the library wrote for two groups opens the home page on the first.
    // A ?group= that is there but names nothing (`?group=`, `?group=,`) is
    // still the URL speaking, and the URL beats storage: it overrules the
    // remembered group and resolves to none ("" below), just as an empty
    // ?exam= overrules the remembered exam. Only a URL with no ?group= at all
    // leaves the group to storage.
    const urlGroupSlugs = parseGroupParam(input.params);
    const urlGroup = input.params.has(GROUP_PARAM)
        ? (urlGroupSlugs.find((slug) => findGroupBySlug(slug, input.groupTabs) !== null) ?? urlGroupSlugs[0] ?? "")
        : null;
    const examSlug = urlExam ?? (input.stored.exam ? slugifyCategory(input.stored.exam) : null);
    const groupSlug = urlGroup ?? input.stored.group;

    const category = examSlug ? matchCategoryBySlug(examSlug, input.categories) : null;
    const group =
        groupSlug && input.groupTabs.length >= MIN_GROUP_TABS ? findGroupBySlug(groupSlug, input.groupTabs) : null;

    if (!category || !group || input.groupOf(category)?.id === group.id) {
        return { selectedCategory: category, selectedGroup: group };
    }
    const groupWins = urlGroup !== null && urlExam === null;
    return groupWins
        ? { selectedCategory: null, selectedGroup: group }
        : { selectedCategory: category, selectedGroup: null };
}

/** What the chip and tab links know about the page they sit on. */
export type HomeLinkContext = {
    /** The page the links stay on: HOME_PATHS[lang]. */
    path: string;
    /** The current query. Every param a link does not own rides along (utm_*, anything a campaign appended). */
    params: URLSearchParams;
    selectedCategory: string | null;
    selectedGroup: ExamGroup | null;
};

const withQuery = (path: string, params: URLSearchParams): string => {
    const query = params.toString();
    return query ? `${path}?${query}` : path;
};

/**
 * Where an exam chip leads: this page at ?exam=<slug>, or without it when the
 * chip is the active one — a second tap deselects.
 *
 * The group tab the chip sits under is WRITTEN into the link, even when it
 * came from the sticky preference rather than the URL: after the tap the URL
 * alone drives the page (HOME_CONTEXT_STATE), so a context the link leaves out
 * is one the page forgets. While the tabs are on show, a ?group= naming no tab
 * (stale, or overruled by the exam) is dropped rather than carried; with no
 * tabs (no migration yet, or a single group) the param is not this page's to
 * judge, and it rides along like any other — the link is then exactly what it
 * was before groups existed.
 */
export function homeChipHref(
    context: HomeLinkContext & { groupTabsShown: boolean },
    category: string
): string {
    const params = new URLSearchParams(context.params);
    const next = category === context.selectedCategory ? null : category;
    if (next) params.set(EXAM_PARAM, slugifyCategory(next));
    else params.delete(EXAM_PARAM);
    if (context.selectedGroup) params.set(GROUP_PARAM, context.selectedGroup.slug);
    else if (context.groupTabsShown) params.delete(GROUP_PARAM);
    return withQuery(context.path, params);
}

/**
 * What a group tab switches the page to. "All" (target null) and a second
 * tap on the active tab both leave no group. The chosen exam survives only
 * inside the group it is filed under — kept outside it, it would contradict
 * the tab the visitor just chose.
 */
export function nextGroupContext(
    context: Pick<HomeLinkContext, "selectedCategory" | "selectedGroup"> & { groupOf: GroupOf },
    target: ExamGroup | null
): { group: ExamGroup | null; category: string | null } {
    const group = target && target.id !== context.selectedGroup?.id ? target : null;
    const category = context.selectedCategory;
    const keepsExam = category !== null && (group === null || context.groupOf(category)?.id === group.id);
    return { group, category: keepsExam ? category : null };
}

/**
 * Where a group tab leads: this page at ?group=<slug>, or without it for "All"
 * and for a second tap on the active tab. ?exam= follows nextGroupContext —
 * dropped when the exam sits outside the group, written in when it sits inside
 * (sticky or not, for the reason homeChipHref writes the group). Every other
 * param rides along.
 */
export function homeGroupTabHref(
    context: HomeLinkContext & { groupOf: GroupOf },
    target: ExamGroup | null
): string {
    const params = new URLSearchParams(context.params);
    const next = nextGroupContext(context, target);
    if (next.group) params.set(GROUP_PARAM, next.group.slug);
    else params.delete(GROUP_PARAM);
    if (next.category) params.set(EXAM_PARAM, slugifyCategory(next.category));
    // An ?exam= the page could not read (unknown, or the list still loading)
    // contradicts no "All", so it rides along there; under a group nobody can
    // vouch that it belongs, so it goes.
    else if (next.group) params.delete(EXAM_PARAM);
    return withQuery(context.path, params);
}

/**
 * Where the big button goes when there is no paper to start: the library,
 * filtered to what the page is showing — the exam if one is chosen, else its
 * group, else everything. These are the library's own ?category= and ?group=
 * filters, so the visitor lands on the shelf the button's label promised.
 */
export const homeBrowseHref = (category: string | null, group: Pick<ExamGroup, "slug"> | null): string =>
    category
        ? `/marketplace?category=${encodeURIComponent(category)}`
        : group
          ? `/marketplace?${GROUP_PARAM}=${encodeURIComponent(group.slug)}`
          : "/marketplace";

/**
 * The words under the big button when there is no paper to start — what
 * homeBrowseHref opens. One function for the hero's button and the mobile
 * relay, so the two can never disagree. The system group "Others" gets its own
 * phrase: its name is a catch-all, not a noun the sentence can take ("Browse
 * Others exams").
 */
export function homeBrowseLabel(
    copy: Pick<HeroCopy, "browseCategory" | "browseGroup" | "browseOthers" | "browseLibrary">,
    category: string | null,
    group: ExamGroup | null
): string {
    if (category) return copy.browseCategory(category);
    if (group) return isOthersGroup(group) ? copy.browseOthers : copy.browseGroup(group.name);
    return copy.browseLibrary;
}
