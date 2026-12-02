/**
 * examCategoryData.ts — the ONE public read of the category list and the
 * groups above it, shared by the creator picker, the exam library and the
 * home page.
 *
 * One request, not three: exam_categories with its group embedded through the
 * group_id foreign key. A group with no categories cannot have exams, so the
 * public pages lose nothing by never seeing it (the admin console reads the
 * full group list separately — adminExamGroups.ts). The exception is "Others":
 * an exam whose category the admin list does not know goes there on every
 * page, so it is always in the list — a stand-in when no category is filed
 * under it and the read did not carry it.
 *
 * The embed names a column and a relation that only exist once
 * 20261202000000_exam_groups.sql has been pasted. On a database without it the
 * request fails whole, so the fallback re-reads the flat list and reports
 * groupsKnown = false — every page then behaves exactly as it did before
 * groups existed. That answer holds for the page load, the way dbFeatures.ts
 * holds a missing column: the embed is not asked again before a reload, so a
 * long visit pays one read per window rather than two.
 *
 * Memoised for two minutes: the home page, the library and the creator's
 * dialog all mount this list, often within one visit, and the admin changes
 * it a few times a month. invalidateExamCategoryData() is for the console,
 * which edits the list and should see its own writes at once. A fallback
 * forced by a failure that says nothing about the schema (a network drop, a
 * timeout, a 5xx) answers the caller that asked and is not kept: one blip
 * must not switch the group filter off on every page for two minutes.
 */
import { supabase } from "@/integrations/supabase/client";
import { isColumnMissingError, isRelationMissingError } from "@/lib/dbFeatures";
import { type ExamCategoryRow, type ExamGroup, findOthersGroup, orderGroups, othersStandIn } from "@/lib/examGroups";

export type ExamCategoryData = {
    categories: ExamCategoryRow[];
    /**
     * Admin order, "Others" last: the groups that file at least one category,
     * and "Others" whether or not one is filed there. Empty when no category
     * has a group (then nothing does, and no page offers a group filter).
     */
    groups: ExamGroup[];
    /** false until the migration is pasted (or when the grouped read failed). */
    groupsKnown: boolean;
};

const EMBED_COLUMNS = "id,name,group_id,exam_groups(id,name,slug,sort_order,is_system)";
const FLAT_COLUMNS = "id,name";
const TTL_MS = 2 * 60_000;

/** `value` is filled once the read lands and is kept: what peekExamCategoryData hands out. */
let memo: { at: number; promise: Promise<ExamCategoryData>; value: ExamCategoryData | null } | null = null;

/**
 * The embed already failed on a missing column, table or relationship in
 * this page load: the migration is not on this database, and asking again
 * before a reload would only double every read.
 */
let embedMissing = false;

/**
 * The embed's failures that mean "no exam groups on this database": a missing
 * column or table, PostgREST finding no relationship between the two tables
 * (PGRST200, what a database without the migration answers), or two of them
 * (PGRST201, which the migration's self-check refuses). Anything else failed
 * on the way and says nothing about the schema.
 */
const isEmbedMissingError = (error: { code?: string; message?: string } | null): boolean =>
    isColumnMissingError(error) || isRelationMissingError(error) || error?.code === "PGRST200" || error?.code === "PGRST201";

const asGroup = (raw: any): ExamGroup | null =>
    raw && typeof raw === "object" && typeof raw.id === "string" && typeof raw.name === "string"
        ? {
            id: raw.id,
            name: raw.name,
            slug: typeof raw.slug === "string" ? raw.slug : "",
            sort_order: Number.isFinite(raw.sort_order) ? raw.sort_order : 0,
            is_system: raw.is_system === true,
        }
        : null;

/** The grouped read: the answer when it worked, else what it failed with. */
async function readGrouped(): Promise<{ data: ExamCategoryData; error?: undefined } | { data?: undefined; error: any }> {
    const grouped = await (supabase as any).from("exam_categories").select(EMBED_COLUMNS);
    if (!grouped.error && Array.isArray(grouped.data)) {
        const groupsById = new Map<string, ExamGroup>();
        const categories: ExamCategoryRow[] = [];
        for (const row of grouped.data) {
            if (!row || typeof row.name !== "string") continue;
            const group = asGroup(row.exam_groups);
            if (group && !groupsById.has(group.id)) groupsById.set(group.id, group);
            categories.push({ id: String(row.id), name: row.name, group_id: group ? group.id : null });
        }
        // Without this, an admin who moves the last category out of "Others"
        // (or deletes the category called "Others") takes it off the list, and
        // groupOf() answers null for an unknown category — the home page then
        // shelves it under no tab while the library files it under Others.
        const ordered = orderGroups([...groupsById.values()]);
        const groups = ordered.length > 0 && !findOthersGroup(ordered) ? [...ordered, othersStandIn()] : ordered;
        return { data: { categories, groups, groupsKnown: true } };
    }
    return { error: grouped.error ?? null };
}

/** The read, and whether its answer may be kept for the memo's window. */
async function readExamCategoryData(): Promise<{ data: ExamCategoryData; keep: boolean }> {
    let keep = true;
    if (!embedMissing) {
        const grouped = await readGrouped();
        if (grouped.data) return { data: grouped.data, keep: true };
        // Any failure of the grouped read, and the flat list is what the app
        // has always read. A missing column, relation or relationship (a
        // PostgREST cache that has not seen the new FK yet included) is the
        // answer for this page load; anything else is this caller's only.
        if (isEmbedMissingError(grouped.error)) embedMissing = true;
        else keep = false;
    }

    const flat = await (supabase as any).from("exam_categories").select(FLAT_COLUMNS);
    if (flat.error) throw flat.error;
    const categories: ExamCategoryRow[] = (flat.data ?? [])
        .filter((row: any) => row && typeof row.name === "string")
        .map((row: any) => ({ id: String(row.id), name: row.name, group_id: null }));
    return { data: { categories, groups: [], groupsKnown: false }, keep };
}

/** Uncached. Prefer loadExamCategoryData. */
export async function fetchExamCategoryData(): Promise<ExamCategoryData> {
    return (await readExamCategoryData()).data;
}

/** Cached for TTL_MS. A failed read is not cached, nor a fallback a failure forced. */
export function loadExamCategoryData(): Promise<ExamCategoryData> {
    const now = Date.now();
    if (memo && now - memo.at < TTL_MS) return memo.promise;
    const promise: Promise<ExamCategoryData> = readExamCategoryData().then(
        ({ data, keep }) => {
            const entry = memo;
            if (entry && entry.promise === promise) {
                if (keep) entry.value = data;
                else memo = null;
            }
            return data;
        },
        (error) => {
            if (memo?.promise === promise) memo = null;
            throw error;
        }
    );
    memo = { at: now, promise, value: null };
    return promise;
}

/**
 * The memo's answer, when it has landed and is still fresh — synchronously,
 * so a page mounted after another one filled it (the library after the home
 * page) paints its first frame with the groups, not a frame of the flat
 * dropdown that then swaps for the group picker. Null otherwise.
 */
export function peekExamCategoryData(): ExamCategoryData | null {
    const entry = memo;
    return entry && entry.value && Date.now() - entry.at < TTL_MS ? entry.value : null;
}

export function invalidateExamCategoryData(): void {
    memo = null;
    embedMissing = false;
}
