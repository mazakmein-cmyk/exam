/**
 * adminExamGroups.ts — the admin console's reads and writes for exam groups,
 * categories and the auto-filing rules (20261202000000_exam_groups.sql).
 *
 * Thin on purpose: every function is one RPC or one select, throws a plain
 * Error carrying the database's own message, and invalidates the public
 * category cache after a write so the console sees its own change at once.
 * The panels own all state and all optimism; nothing here keeps any.
 *
 * Argument names are the SQL parameter names — PostgREST matches on them.
 */
import { supabase } from "@/integrations/supabase/client";
import { isColumnMissingError, isRelationMissingError } from "@/lib/dbFeatures";
import { invalidateExamCategoryData } from "@/lib/examCategoryData";
import { type ExamCategoryRow, type ExamGroup, type ExamGroupRule, orderGroups } from "@/lib/examGroups";

export type ExamGroupSettings = {
    categories: ExamCategoryRow[];
    /** Every group, admin order, "Others" last — empty ones included. */
    groups: ExamGroup[];
    /** Ordered by created_at, oldest first — the order the Rules list shows. */
    rules: ExamGroupRule[];
    /** false until the migration is pasted: groups and rules are then []. */
    groupsKnown: boolean;
};

type DbError = { code?: string; message?: string } | null;

const fail = (error: DbError, fallback: string): never => {
    throw new Error(error?.message || fallback);
};

/** The migration is not on this database (column, table or function missing). */
export const isExamGroupsMissingError = (error: DbError): boolean =>
    isColumnMissingError(error) || isRelationMissingError(error) || error?.code === "PGRST202";

export async function loadExamGroupSettings(): Promise<ExamGroupSettings> {
    const db = supabase as any;
    const [cats, groups, rules] = await Promise.all([
        db.from("exam_categories").select("id,name,group_id").order("name", { ascending: true }),
        db.from("exam_groups").select("id,name,slug,sort_order,is_system").order("sort_order", { ascending: true }),
        db.from("exam_group_rules").select("id,keyword,group_id").order("created_at", { ascending: true }),
    ]);

    const migrated = !cats.error && !groups.error && !rules.error;
    if (migrated) {
        return {
            categories: (cats.data ?? []) as ExamCategoryRow[],
            groups: orderGroups((groups.data ?? []) as ExamGroup[]),
            rules: (rules.data ?? []) as ExamGroupRule[],
            groupsKnown: true,
        };
    }

    const first = [cats.error, groups.error, rules.error].find(Boolean) as DbError;
    if (!isExamGroupsMissingError(first)) fail(first, "Failed to load exam groups");

    // Pre-migration: the flat list the console has always shown.
    const flat = await db.from("exam_categories").select("id,name").order("name", { ascending: true });
    if (flat.error) fail(flat.error, "Failed to load categories");
    return {
        categories: ((flat.data ?? []) as { id: string; name: string }[]).map((c) => ({ ...c, group_id: null })),
        groups: [],
        rules: [],
        groupsKnown: false,
    };
}

const rpc = async <T,>(name: string, args: Record<string, unknown>, fallback: string): Promise<T> => {
    const { data, error } = await (supabase.rpc as any)(name, args);
    if (error) fail(error, fallback);
    invalidateExamCategoryData();
    return data as T;
};

// ── Groups ───────────────────────────────────────────────────────────────────

/** Idempotent: an existing spelling comes back as the existing row. */
export const addExamGroup = (name: string) =>
    rpc<ExamGroup>("admin_add_exam_group", { group_name: name }, "Failed to add group");

export const renameExamGroup = (groupId: string, name: string) =>
    rpc<ExamGroup>("admin_rename_exam_group", { target_group_id: groupId, new_name: name }, "Failed to rename group");

export type DeletedExamGroup = { name: string; moved_category_ids: string[]; rule_keywords: string[] };

/** Its categories move to "Others"; its rules go with it. Returns what moved, for Undo. */
export const deleteExamGroup = async (groupId: string): Promise<DeletedExamGroup> => {
    const raw = await rpc<any>("admin_delete_exam_group", { target_group_id: groupId }, "Failed to delete group");
    return {
        name: typeof raw?.name === "string" ? raw.name : "",
        moved_category_ids: Array.isArray(raw?.moved_category_ids) ? raw.moved_category_ids.map(String) : [],
        rule_keywords: Array.isArray(raw?.rule_keywords) ? raw.rule_keywords.map(String) : [],
    };
};

/** The array's order becomes the display order. "Others" is never reordered. */
export const reorderExamGroups = (groupIds: string[]) =>
    rpc<void>("admin_reorder_exam_groups", { group_ids: groupIds }, "Failed to reorder groups");

// ── Categories ───────────────────────────────────────────────────────────────

/**
 * Add a category. With a group name the category is filed there (the group
 * is created if needed); without one the database files it by its rules.
 * The one-argument call also resolves on a database without the migration.
 */
export const addExamCategory = (name: string, groupName?: string | null) =>
    rpc<ExamCategoryRow>(
        "admin_add_exam_category",
        groupName && groupName.trim() ? { category_name: name, group_name: groupName } : { category_name: name },
        "Failed to add category"
    );

export const deleteExamCategory = (categoryId: string) =>
    rpc<void>("admin_delete_exam_category", { category_id: categoryId }, "Failed to remove category");

export const setExamCategoryGroup = (categoryId: string, groupId: string) =>
    rpc<void>(
        "admin_set_exam_category_group",
        { target_category_id: categoryId, target_group_id: groupId },
        "Failed to move category"
    );

/** Re-run the rules over every category still in "Others". Returns how many moved. */
export const refileExamCategories = async (): Promise<number> => {
    const n = await rpc<number>("admin_refile_exam_categories", { only_unfiled: true }, "Failed to re-file categories");
    return Number.isFinite(n) ? Number(n) : 0;
};

// ── Rules ────────────────────────────────────────────────────────────────────

export type AddedExamGroupRule = { rule: ExamGroupRule; moved_category_ids: string[] };

/** Add (or repoint) a rule; categories still in "Others" that now match move at once. */
export const addExamGroupRule = async (keyword: string, groupName: string): Promise<AddedExamGroupRule> => {
    const raw = await rpc<any>("admin_add_exam_group_rule", { rule_keyword: keyword, group_name: groupName }, "Failed to add rule");
    const rule = raw?.rule ?? {};
    return {
        rule: { id: String(rule.id ?? ""), keyword: String(rule.keyword ?? ""), group_id: String(rule.group_id ?? "") },
        moved_category_ids: Array.isArray(raw?.moved_category_ids) ? raw.moved_category_ids.map(String) : [],
    };
};

export const deleteExamGroupRule = (ruleId: string) =>
    rpc<void>("admin_delete_exam_group_rule", { rule_id: ruleId }, "Failed to delete rule");
