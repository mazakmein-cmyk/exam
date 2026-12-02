import { useCallback, useEffect, useMemo, useState } from "react";
import { EXAM_CATEGORIES } from "@/lib/constants";
import { type ExamCategoryData, loadExamCategoryData, peekExamCategoryData } from "@/lib/examCategoryData";
import {
    type ExamCategoryRow,
    type ExamGroup,
    buildCategoryGroupIndex,
    groupOfCategory,
} from "@/lib/examGroups";

// Keep the curated categories in their original (constant) order, append any
// admin-added custom categories alphabetically, and always pin "Others" last.
export function orderExamCategories(names: string[]): string[] {
    const curatedOrder = new Map(EXAM_CATEGORIES.map((c, i) => [c.toLowerCase(), i]));
    const unique = Array.from(new Set(names.filter(Boolean)));
    return unique.sort((a, b) => {
        const al = a.toLowerCase();
        const bl = b.toLowerCase();
        if (al === "others") return 1;
        if (bl === "others") return -1;
        const ai = curatedOrder.has(al) ? (curatedOrder.get(al) as number) : Number.POSITIVE_INFINITY;
        const bi = curatedOrder.has(bl) ? (curatedOrder.get(bl) as number) : Number.POSITIVE_INFINITY;
        if (ai !== bi) return ai - bi;
        return a.localeCompare(b);
    });
}

const EMPTY_ROWS: ExamCategoryRow[] = [];
const EMPTY_GROUPS: ExamGroup[] = [];

export type UseExamCategories = {
    /** Category names, curated order, "Others" last. Never empty. */
    categories: string[];
    loading: boolean;
    /** The rows behind `categories`, with their group_id (null = "Others"). */
    categoryRows: ExamCategoryRow[];
    /** Groups in admin order, "Others" last. Empty until known. */
    groups: ExamGroup[];
    /** false until 20261202000000_exam_groups.sql is pasted (or while loading). */
    groupsKnown: boolean;
    /** categoryKey(name) -> group, for the filters. */
    groupIndex: Map<string, ExamGroup>;
    /** The group an exam's category text belongs to ("Others" when unknown). */
    groupOf: (category: string | null | undefined) => ExamGroup | null;
};

/**
 * Single source of truth for the admin-managed exam category list, and the
 * exam groups above it.
 *
 * Reads through examCategoryData.ts (one memoised request shared by every
 * page). Falls back to the bundled EXAM_CATEGORIES constant if the table
 * hasn't been migrated yet or the fetch fails, so pickers/filters are never
 * empty; groups are simply absent in that case (groupsKnown = false).
 *
 * A memo that has already landed is taken on the first render: the library
 * opened from the home page starts on its group picker, instead of painting
 * the flat dropdown for a frame (and swapping it out under a reader who had
 * just opened it) while an already-answered promise goes round the microtask
 * queue.
 */
export function useExamCategories(): UseExamCategories {
    const [data, setData] = useState<ExamCategoryData | null>(peekExamCategoryData);
    const [loading, setLoading] = useState(data === null);

    useEffect(() => {
        let active = true;
        loadExamCategoryData()
            .then((next) => {
                if (active) setData(next);
            })
            .catch(() => {
                // Table not migrated yet or fetch failed — keep the bundled
                // list (or the answer the memo already gave this mount).
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    const categoryRows = data?.categories.length ? data.categories : EMPTY_ROWS;
    const groups = data?.groups ?? EMPTY_GROUPS;
    const groupsKnown = data?.groupsKnown ?? false;

    const categories = useMemo(
        () => (categoryRows.length > 0 ? orderExamCategories(categoryRows.map((r) => r.name)) : EXAM_CATEGORIES),
        [categoryRows]
    );
    const groupIndex = useMemo(() => buildCategoryGroupIndex(categoryRows, groups), [categoryRows, groups]);
    const groupOf = useCallback(
        (category: string | null | undefined) => groupOfCategory(category, groupIndex, groups),
        [groupIndex, groups]
    );

    return { categories, loading, categoryRows, groups, groupsKnown, groupIndex, groupOf };
}
