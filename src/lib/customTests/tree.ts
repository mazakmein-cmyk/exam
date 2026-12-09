/**
 * tree.ts — the syllabus tree the student ticks, and the arithmetic of what
 * the ticks mean (docs/custom-tests-ux.md 4.2, 4.3; search 3.5).
 *
 * `custom_test_tree` returns one flat list of approved nodes per category. Two
 * categories that both teach "Quantitative Aptitude › Percentage" have two
 * nodes for it, so the rows the student sees are MERGED by (level, the merged
 * parent's key path, norm_key): one row, both ids, the counts summed. Ticking a
 * merged row ticks every id under it.
 *
 * What the draft stores is the MINIMAL COVER of the ticks in raw node ids — a
 * fully ticked chapter is its own id, not its topics — which is exactly
 * `scope.nodes`. The server takes each id with its subtree.
 *
 * Pure: no React, no Supabase.
 */
import type { CtBank, CtBankCategory, CtBankGroup, CtTree, CtTreeNode } from "./types";
import type { CtDraftFilters, CtNodeInfo, CtQuestionRef } from "./draft";

/** Joins norm_keys into a merged key path. norm_keys are words and spaces only. */
export const KEY_SEP = "/";

/** One row of the tree as the student sees it: possibly several categories' nodes. */
export type CtRow = {
    mkey: string;
    level: 2 | 3 | 4;
    key: string;
    /** The first category's spelling. */
    name: string;
    /** The parent row's mkey; null on a subject. */
    parent: string | null;
    /** Every raw node id behind the row. */
    ids: string[];
    /** Category keys it appears in (the "CGL only" tag). */
    categories: string[];
    /** Σ n of its ids. */
    n: number;
    /** Child rows, in the order the server listed them. */
    children: string[];
    /**
     * How many of its questions no child row shows: n − Σ the children's n
     * (0 for a row without children). These are questions under a topic the
     * admin has not approved yet — Verbal Reasoning holds 16, Analogy 7 and
     * Series 7 show, 2 sit under the pending "Coding Decoding". Only a tick on
     * the parent itself takes them, so ticking every visible child leaves the
     * parent part-ticked ("14 of 16"), and an opened parent says so in one
     * muted line.
     */
    hiddenN: number;
};

/**
 * What the student has had before, for the questions asked about: the ones
 * always included and left out, while a history filter is on (BuilderProvider
 * asks ct_had_before). The tree's counts already follow that filter; these
 * say, question by question, whether it covers one of hers too. A question
 * not in `asked` is one the server has not been asked about.
 */
export type CtHad = { asked: Set<string>; seen: Set<string>; wrong: Set<string> };

/**
 * The reply as sets, or null — "cannot say" — for no reply, a refusal, or one
 * without its lists (an older function, a cache serving an older shape): an
 * absent key is never read as "none of them".
 */
export function hadFrom(reply: { asked?: unknown; seen?: unknown; wrong?: unknown } | null | undefined): CtHad | null {
    if (!reply || !Array.isArray(reply.asked) || !Array.isArray(reply.seen) || !Array.isArray(reply.wrong)) return null;
    return { asked: new Set(reply.asked as string[]), seen: new Set(reply.seen as string[]), wrong: new Set(reply.wrong as string[]) };
}

export type CtTreeIndex = {
    total: number;
    untagged: number;
    /** Subject rows in tree order. */
    subjects: string[];
    rows: Map<string, CtRow>;
    /** Every row, depth first. */
    order: string[];
    /** Raw nodes by id. */
    nodes: Map<string, CtTreeNode>;
    /** Raw id → its row. */
    rowOf: Map<string, string>;
    /** Raw id → raw child ids. */
    kids: Map<string, string[]>;
    /** "<level>|<name>" → the raw ids of that name (a question card names its subject and chapter; refPlace). */
    named: Map<string, string[]>;
    /** Had before, when the server was asked (withHad). Absent or null: it cannot say. */
    had?: CtHad | null;
};

/** The same index, knowing what the student has had before (refInScope reads it). */
export function withHad(index: CtTreeIndex, had: CtHad | null | undefined): CtTreeIndex {
    return had ? { ...index, had } : index;
}

export type CtTickState = "on" | "off" | "mixed";

const EMPTY_INDEX: CtTreeIndex = {
    total: 0,
    untagged: 0,
    subjects: [],
    rows: new Map(),
    order: [],
    nodes: new Map(),
    rowOf: new Map(),
    kids: new Map(),
    named: new Map(),
};

const nameKey = (level: number, name: string) => `${level}|${name}`;

/**
 * Merge the server's per-category nodes into rows. Rows keep the order the
 * server listed them in, so nothing reorders under the thumb between fetches
 * (UX principle 6). A node whose parent is missing from the list, or with no
 * questions, is left out: it could not be rendered.
 */
export function buildTreeIndex(tree: CtTree | null | undefined): CtTreeIndex {
    if (!tree || !Array.isArray(tree.nodes)) return EMPTY_INDEX;
    const raw = new Map<string, CtTreeNode>();
    for (const node of tree.nodes) if (node && node.n > 0) raw.set(node.id, node);

    const rows = new Map<string, CtRow>();
    const rowOf = new Map<string, string>();
    const kids = new Map<string, string[]>();
    const named = new Map<string, string[]>();
    const subjects: string[] = [];

    const mkeyOf = (node: CtTreeNode, depth = 0): string | null => {
        const known = rowOf.get(node.id);
        if (known) return known;
        if (depth > 3) return null;
        if (node.level === 2) return node.key;
        const parent = node.parent ? raw.get(node.parent) : undefined;
        if (!parent || parent.level !== node.level - 1) return null;
        const parentKey = mkeyOf(parent, depth + 1);
        return parentKey == null ? null : `${parentKey}${KEY_SEP}${node.key}`;
    };

    // Levels in order, so every parent row exists before its children arrive.
    for (const level of [2, 3, 4] as const) {
        for (const node of tree.nodes) {
            if (!node || node.level !== level || !raw.has(node.id)) continue;
            const mkey = mkeyOf(node);
            if (mkey == null) continue;
            const parentMkey = level === 2 ? null : rowOf.get(node.parent as string) ?? null;
            if (level !== 2 && parentMkey == null) continue;
            rowOf.set(node.id, mkey);
            if (node.parent) kids.set(node.parent, [...(kids.get(node.parent) ?? []), node.id]);
            const nk = nameKey(level, node.name);
            named.set(nk, [...(named.get(nk) ?? []), node.id]);

            let row = rows.get(mkey);
            if (!row) {
                row = { mkey, level, key: node.key, name: node.name, parent: parentMkey, ids: [], categories: [], n: 0, children: [], hiddenN: 0 };
                rows.set(mkey, row);
                if (parentMkey == null) subjects.push(mkey);
                else rows.get(parentMkey)?.children.push(mkey);
            }
            row.ids.push(node.id);
            row.n += node.n;
            if (!row.categories.includes(node.category)) row.categories.push(node.category);
        }
    }

    for (const row of rows.values()) {
        if (row.children.length === 0) continue;
        const shown = row.children.reduce((sum, child) => sum + (rows.get(child)?.n ?? 0), 0);
        row.hiddenN = Math.max(0, row.n - shown);
    }

    const order: string[] = [];
    const walk = (mkey: string) => {
        order.push(mkey);
        for (const child of rows.get(mkey)?.children ?? []) walk(child);
    };
    subjects.forEach(walk);

    return {
        total: Number(tree.total) || 0,
        untagged: Number(tree.untagged) || 0,
        subjects,
        rows,
        order,
        nodes: raw,
        rowOf,
        kids,
        named,
    };
}

// ── Ancestry and cover ───────────────────────────────────────────────────────

/** Ancestor ids of a raw node, subject first; from the tree, else from what the draft remembers. */
export function ancestorsOf(id: string, index: CtTreeIndex, info?: Record<string, CtNodeInfo>): string[] {
    const node = index.nodes.get(id);
    if (node) {
        const chain: string[] = [];
        let parent = node.parent;
        while (parent && chain.length < 3) {
            chain.unshift(parent);
            parent = index.nodes.get(parent)?.parent ?? null;
        }
        return chain;
    }
    return info?.[id]?.ancestors ?? [];
}

function isCovered(id: string, set: Set<string>, index: CtTreeIndex, info?: Record<string, CtNodeInfo>): boolean {
    if (set.has(id)) return true;
    return ancestorsOf(id, index, info).some((a) => set.has(a));
}

/** Is `id` strictly below any of `roots`? */
function isBelow(id: string, roots: Set<string>, index: CtTreeIndex, info?: Record<string, CtNodeInfo>): boolean {
    return ancestorsOf(id, index, info).some((a) => roots.has(a));
}

/** What the draft remembers about a raw node, read off the tree. */
export function nodeInfoFor(id: string, index: CtTreeIndex): CtNodeInfo | null {
    const node = index.nodes.get(id);
    const mkey = index.rowOf.get(id);
    if (!node || !mkey) return null;
    const ancestors = ancestorsOf(id, index);
    return {
        name: node.name,
        level: node.level,
        mkey,
        category: node.category,
        ancestors,
        pathNames: ancestors.map((a) => index.nodes.get(a)?.name ?? ""),
    };
}

/**
 * Questions under a raw node that none of its rendered children holds (topics
 * the admin has not approved yet): its n − Σ its kids' n, 0 for a leaf. While
 * this is above 0, ticking every child is not ticking the node.
 */
export function rawHiddenN(index: CtTreeIndex, id: string): number {
    const children = index.kids.get(id);
    if (!children || children.length === 0) return 0;
    const own = index.nodes.get(id)?.n ?? 0;
    const shown = children.reduce((sum, kid) => sum + (index.nodes.get(kid)?.n ?? 0), 0);
    return Math.max(0, own - shown);
}

/** Drop ids already covered by another id in the list (and duplicates). */
export function minimalCover(nodes: string[], index: CtTreeIndex, info?: Record<string, CtNodeInfo>): string[] {
    const set = new Set(nodes);
    const out: string[] = [];
    for (const id of nodes) {
        if (out.includes(id)) continue;
        if (ancestorsOf(id, index, info).some((a) => set.has(a))) continue;
        out.push(id);
    }
    return out;
}

/** ☐ / ☑ / ▣ for a row. A ticked node a filter emptied still makes its parents ▣. */
export function rowState(
    index: CtTreeIndex,
    mkey: string,
    nodes: string[],
    info?: Record<string, CtNodeInfo>,
): CtTickState {
    const row = index.rows.get(mkey);
    if (!row || nodes.length === 0) return "off";
    const set = new Set(nodes);
    if (row.ids.every((id) => isCovered(id, set, index, info))) return "on";
    const roots = new Set(row.ids);
    if (nodes.some((id) => isBelow(id, roots, index, info))) return "mixed";
    if (row.ids.some((id) => isCovered(id, set, index, info))) return "mixed";
    return "off";
}

/** The ticked questions inside a row: "48 of 137" shows this over `row.n`. */
export function rowTicked(
    index: CtTreeIndex,
    mkey: string,
    nodes: string[],
    info?: Record<string, CtNodeInfo>,
): number {
    const row = index.rows.get(mkey);
    if (!row || nodes.length === 0) return 0;
    const set = new Set(nodes);
    let total = 0;
    for (const id of row.ids) {
        if (isCovered(id, set, index, info)) {
            total += index.nodes.get(id)?.n ?? 0;
            continue;
        }
        const roots = new Set([id]);
        for (const c of minimalCover(nodes, index, info)) {
            if (isBelow(c, roots, index, info)) total += index.nodes.get(c)?.n ?? 0;
        }
    }
    return total;
}

/**
 * The match (UX 4.2), with no network: no ticks → everything the filters
 * allow, untagged included; else Σ n over the cover. Questions are tagged at
 * one place in one category, so the cover's subtrees never share a question
 * and the sum is exact. A ticked node a filter emptied counts 0.
 */
export function matchCount(index: CtTreeIndex, nodes: string[], info?: Record<string, CtNodeInfo>): number {
    if (nodes.length === 0) return index.total;
    return minimalCover(nodes, index, info).reduce((t, id) => t + (index.nodes.get(id)?.n ?? 0), 0);
}

/** When every subject with questions is ticked, the selection is "everything" (630, not 612). */
export function collapseAllSubjects(index: CtTreeIndex, nodes: string[], info?: Record<string, CtNodeInfo>): string[] {
    if (nodes.length === 0 || index.subjects.length === 0) return nodes;
    return index.subjects.every((s) => rowState(index, s, nodes, info) === "on") ? [] : nodes;
}

export type CtSelection = { nodes: string[]; nodeInfo: Record<string, CtNodeInfo> };

function withInfo(nodes: string[], index: CtTreeIndex, info: Record<string, CtNodeInfo>): CtSelection {
    const nodeInfo: Record<string, CtNodeInfo> = {};
    for (const id of nodes) {
        const known = nodeInfoFor(id, index) ?? info[id];
        if (known) nodeInfo[id] = known;
    }
    return { nodes, nodeInfo };
}

/**
 * Tap a row's tick. ☐ or ▣ → ticked (its rendered descendants with it); ☑ →
 * cleared. Unticking a node whose parent is ticked splits the parent into its
 * other children. The result is re-covered: a parent whose rendered children
 * are all ticked becomes its own id when they are all it holds (hiddenN 0),
 * and all subjects ticked becomes nothing.
 */
export function toggleRow(
    index: CtTreeIndex,
    mkey: string,
    nodes: string[],
    info: Record<string, CtNodeInfo> = {},
): CtSelection {
    const row = index.rows.get(mkey);
    if (!row) return { nodes, nodeInfo: info };
    const set = new Set(nodes);
    const rowIds = new Set(row.ids);

    if (rowState(index, mkey, nodes, info) === "on") {
        for (const id of row.ids) {
            if (set.has(id)) {
                set.delete(id);
                continue;
            }
            // Covered by an ancestor: split each ancestor on the way down.
            const chain = [...ancestorsOf(id, index, info), id];
            const top = chain.findIndex((a) => set.has(a));
            if (top < 0) continue;
            for (let i = top; i < chain.length - 1; i++) {
                set.delete(chain[i]);
                for (const kid of index.kids.get(chain[i]) ?? []) if (kid !== chain[i + 1]) set.add(kid);
            }
        }
        for (const id of [...set]) if (isBelow(id, rowIds, index, info)) set.delete(id);
        return withInfo(collapseAllSubjects(index, [...set], info), index, info);
    }

    for (const id of [...set]) if (isBelow(id, rowIds, index, info)) set.delete(id);
    for (const id of row.ids) if (!isCovered(id, set, index, info)) set.add(id);

    // Re-cover upwards: a raw parent whose rendered children are all ticked —
    // and that holds nothing else. A parent with questions under no visible
    // child (rawHiddenN) stays part-ticked: becoming its own id would quietly
    // add questions the student never saw or ticked.
    let changed = true;
    while (changed) {
        changed = false;
        for (const [parent, children] of index.kids) {
            if (set.has(parent) || isCovered(parent, set, index, info)) continue;
            if (children.length > 0 && children.every((c) => set.has(c)) && rawHiddenN(index, parent) === 0) {
                children.forEach((c) => set.delete(c));
                set.add(parent);
                changed = true;
            }
        }
    }
    return withInfo(collapseAllSubjects(index, minimalCover([...set], index, info), info), index, info);
}

// ── In scope ─────────────────────────────────────────────────────────────────

type CtPlaceMemo = { index: CtTreeIndex; info: Record<string, CtNodeInfo> | undefined; ids: string[] };
const placeMemo = new WeakMap<CtQuestionRef, CtPlaceMemo>();

/**
 * The raw node ids a question is placed by. The server tests a question's
 * approved subject, chapter and topic ids against a list of node ids — the
 * picks (custom_test__match) and each section's nodes (custom_test__draw) —
 * so a question is inside a list exactly when one of these ids is in it.
 *
 * Its topic and that topic's ancestors when the tree (or a tick) knows the
 * topic. Otherwise — the topic is not approved yet (node_id null), or a
 * filter has emptied it out of the tree — the subject and chapter its card
 * names, as rows of this tree. A ref kept before it carried names, with a
 * topic the tree does not know, is placed by its topic id alone.
 */
export function refPlace(ref: CtQuestionRef, index: CtTreeIndex, info?: Record<string, CtNodeInfo>): string[] {
    const memo = placeMemo.get(ref);
    if (memo && memo.index === index && memo.info === info) return memo.ids;
    const ids = new Set<string>();
    if (ref.node_id) ids.add(ref.node_id);
    const knownTopic = !!ref.node_id && (index.nodes.has(ref.node_id) || !!info?.[ref.node_id]);
    if (knownTopic) {
        for (const a of ancestorsOf(ref.node_id as string, index, info)) ids.add(a);
    } else if (ref.subject) {
        // Only its own exam's rows: a name two exams share would otherwise place it under the
        // other exam's subject, where the server (which reads its real subject) never puts it.
        const subjects = (index.named.get(nameKey(2, ref.subject)) ?? []).filter(
            (id) => !ref.category || !index.nodes.get(id)?.category || index.nodes.get(id)?.category === ref.category,
        );
        subjects.forEach((id) => ids.add(id));
        if (ref.chapter) {
            for (const id of index.named.get(nameKey(3, ref.chapter)) ?? []) {
                const parent = index.nodes.get(id)?.parent;
                if (parent && subjects.includes(parent)) ids.add(id);
            }
        }
    }
    const out = [...ids];
    placeMemo.set(ref, { index, info, ids: out });
    return out;
}

/**
 * The exam (category key) a pinned or removed question comes from: the one it
 * was kept with, else the exam of the tree rows it sits under when they all
 * belong to one. Null when that cannot be told (no approved subject, or a
 * pending topic under a subject name two ticked exams share).
 */
export function refCategory(ref: CtQuestionRef, index: CtTreeIndex, info?: Record<string, CtNodeInfo>): string | null {
    if (ref.category) return ref.category;
    const cats = new Set<string>();
    for (const id of refPlace(ref, index, info)) {
        const cat = index.nodes.get(id)?.category ?? info?.[id]?.category;
        if (cat) cats.add(cat);
    }
    return cats.size === 1 ? [...cats][0] : null;
}

/**
 * Does a pinned or removed question sit inside the picks (UX 4.2)? Its place
 * (refPlace) in the ticks (or no ticks), and its paper type, year, paper and
 * answer family passing the filters. History is the server's to judge: with
 * "Not seen before" or "Got wrong before" on, its word on this very question
 * is used when it was asked (`index.had`, ct_had_before) — a question she has
 * had is not among the ones "not seen before", so leaving it out takes nothing
 * off that count and always including it adds one on top. Not asked, or it
 * cannot say: the question counts as inside, as before that function existed.
 * A removal that could not be looked up (`unknown`) is counted nowhere.
 */
export function refInScope(
    ref: CtQuestionRef,
    nodes: string[],
    filters: CtDraftFilters,
    index: CtTreeIndex,
    info?: Record<string, CtNodeInfo>,
): boolean {
    if (ref.unknown) return false;
    if (filters.history !== "any" && index.had?.asked.has(ref.id)) {
        const passes = filters.history === "unseen" ? !index.had.seen.has(ref.id) : index.had.wrong.has(ref.id);
        if (!passes) return false;
    }
    if (filters.paper_types.length && !filters.paper_types.includes(ref.type)) return false;
    if (filters.years.length && (ref.year == null || !filters.years.includes(ref.year))) return false;
    if (filters.papers.length && !filters.papers.includes(ref.exam_id)) return false;
    if (filters.answer_types.length && !filters.answer_types.includes(ref.answer_type)) return false;
    // No ticks: everything in the exams ticked — not a question kept from an exam unticked since
    // (R9: a left-out one stays in the draft, and leaves nothing out while its exam is unticked).
    if (nodes.length === 0) return !ref.category || inTreeExams(ref.category, index);
    return refUnder(ref, nodes, index, info);
}

const examsMemo = new WeakMap<CtTreeIndex, Set<string>>();

/** Is this exam one of the tree's? True when the tree names no exam at all (nothing to tell by). */
function inTreeExams(category: string, index: CtTreeIndex): boolean {
    let exams = examsMemo.get(index);
    if (!exams) {
        exams = new Set();
        for (const n of index.nodes.values()) if (n.category) exams.add(n.category);
        examsMemo.set(index, exams);
    }
    return exams.size === 0 || exams.has(category);
}

/** Is the question inside these ids (the picks, a section's slice)? The server's own test (refPlace). */
export function refUnder(ref: CtQuestionRef, ids: string[], index: CtTreeIndex, info?: Record<string, CtNodeInfo>): boolean {
    if (ids.length === 0) return false;
    const set = new Set(ids);
    return refPlace(ref, index, info).some((id) => set.has(id));
}

// ── What is ticked, by subject (receipt, recipe, names, sections) ────────────

export type CtPick = { mkey: string; name: string; level: 2 | 3 | 4; n: number };

export type CtSelectionPart = {
    /** The subject row's mkey. */
    key: string;
    name: string;
    /** The whole subject is ticked. */
    full: boolean;
    /** The cover's rows under it, one per merged row. */
    picks: CtPick[];
    n: number;
    /**
     * When every pick is a topic of one and the same chapter, that chapter
     * ("Verbal Reasoning"), so the receipt can say "Verbal Reasoning (2 topics)"
     * rather than the vaguer subject. Null otherwise.
     */
    chapter: { mkey: string; name: string } | null;
};

/**
 * The ticks grouped by subject, in tree order. Empty when nothing is ticked.
 *
 * A pick a filter has emptied (emptiedPicks) is left out: these parts name
 * what the test is made of (the receipt, the auto name), and that pick adds
 * nothing to it. Only when every pick is emptied (the zero state) are they
 * all kept, so the bar still names what was ticked; a subject that only has
 * emptied picks then comes last, in the order it was ticked.
 */
export function selectionParts(index: CtTreeIndex, nodes: string[], info: Record<string, CtNodeInfo> = {}): CtSelectionPart[] {
    const all = minimalCover(nodes, index, info);
    const live = all.filter((id) => index.nodes.has(id));
    const cover = live.length > 0 ? live : all;
    const parts = new Map<string, CtSelectionPart>();
    const chapterNames = new Map<string, string>();
    for (const id of cover) {
        const known = nodeInfoFor(id, index) ?? info[id];
        if (!known) continue;
        const subjectKey = known.mkey.split(KEY_SEP)[0];
        const subjectName = known.level === 2 ? known.name : known.pathNames[0] ?? known.name;
        let part = parts.get(subjectKey);
        if (!part) {
            part = { key: subjectKey, name: index.rows.get(subjectKey)?.name ?? subjectName, full: false, picks: [], n: 0, chapter: null };
            parts.set(subjectKey, part);
        }
        const n = index.nodes.get(id)?.n ?? 0;
        part.n += n;
        if (known.level === 2) part.full = true;
        const existing = part.picks.find((p) => p.mkey === known.mkey);
        if (existing) existing.n += n;
        else part.picks.push({ mkey: known.mkey, name: index.rows.get(known.mkey)?.name ?? known.name, level: known.level, n });
        if (known.level === 4) chapterNames.set(known.mkey.split(KEY_SEP).slice(0, 2).join(KEY_SEP), known.pathNames[1] ?? "");
    }
    for (const part of parts.values()) {
        if (part.full || part.picks.length === 0 || part.picks.some((p) => p.level !== 4)) continue;
        const chapters = new Set(part.picks.map((p) => p.mkey.split(KEY_SEP).slice(0, 2).join(KEY_SEP)));
        if (chapters.size !== 1) continue;
        const [mkey] = chapters;
        const name = index.rows.get(mkey)?.name ?? chapterNames.get(mkey) ?? "";
        if (name) part.chapter = { mkey, name };
    }
    const rank = (key: string) => {
        const at = index.subjects.indexOf(key);
        return at < 0 ? Number.MAX_SAFE_INTEGER : at;
    };
    return [...parts.values()].sort((a, b) => rank(a.key) - rank(b.key));
}

/** Ticked nodes a filter has emptied: "Mirror Images — none with these filters". */
export function emptiedPicks(index: CtTreeIndex, nodes: string[], info: Record<string, CtNodeInfo> = {}): CtPick[] {
    return minimalCover(nodes, index, info)
        .filter((id) => !index.nodes.has(id) && info[id])
        .map((id) => ({ mkey: info[id].mkey, name: info[id].name, level: info[id].level, n: 0 }));
}

// ── Sections: what the selection can be split into (UX 4.7) ─────────────────

export type CtSectionGroup = { key: string; name: string; nodes: string[]; n: number };

export type CtSplit = { split: "subject" | "chapter" | null; groups: CtSectionGroup[] };

function groupFor(index: CtTreeIndex, mkey: string, nodes: string[], info: Record<string, CtNodeInfo>): CtSectionGroup {
    const row = index.rows.get(mkey) as CtRow;
    const state = nodes.length === 0 ? "on" : rowState(index, mkey, nodes, info);
    if (state === "on") return { key: mkey, name: row.name, nodes: [...row.ids], n: row.n };
    const roots = new Set(row.ids);
    const inside = minimalCover(nodes, index, info).filter((id) => isBelow(id, roots, index, info));
    return { key: mkey, name: row.name, nodes: inside, n: rowTicked(index, mkey, nodes, info) };
}

/**
 * By subject when the picks span two or more subjects (everything = every
 * subject with questions); by chapter when they sit in one subject and touch
 * two or more of its chapters; else nothing to split. Groups are in tree order.
 */
export function sectionSplit(index: CtTreeIndex, nodes: string[], info: Record<string, CtNodeInfo> = {}): CtSplit {
    const touched = (mkey: string) => nodes.length === 0 || rowState(index, mkey, nodes, info) !== "off";
    const subjects = index.subjects.filter(touched);
    if (subjects.length >= 2) {
        return { split: "subject", groups: subjects.map((s) => groupFor(index, s, nodes, info)) };
    }
    if (subjects.length === 1) {
        const chapters = (index.rows.get(subjects[0])?.children ?? []).filter(touched);
        if (chapters.length >= 2) {
            return { split: "chapter", groups: chapters.map((c) => groupFor(index, c, nodes, info)) };
        }
    }
    return { split: null, groups: [] };
}

// ── Search over the loaded tree (UX 3.5) ─────────────────────────────────────

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_LIMIT = 50;

/** Case- and accent-blind: "Pércent" finds "percentage". */
export function foldText(text: string): string {
    return String(text ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

export type CtSearchHit = { mkey: string; name: string; level: 2 | 3 | 4; n: number; path: string[] };

/**
 * Null under two characters (the tree stays); else the matches at any level in
 * tree order, at most 50 listed, with how many there are in all.
 */
export function searchTree(
    index: CtTreeIndex,
    query: string,
    limit = SEARCH_LIMIT,
): { count: number; hits: CtSearchHit[] } | null {
    const q = foldText(query);
    if (q.length < SEARCH_MIN_CHARS) return null;
    const hits: CtSearchHit[] = [];
    let count = 0;
    for (const mkey of index.order) {
        const row = index.rows.get(mkey) as CtRow;
        if (!foldText(row.name).includes(q)) continue;
        count++;
        if (hits.length >= limit) continue;
        const path: string[] = [];
        let parent = row.parent;
        while (parent) {
            const p = index.rows.get(parent);
            if (!p) break;
            path.unshift(p.name);
            parent = p.parent;
        }
        hits.push({ mkey, name: row.name, level: row.level, n: row.n, path });
    }
    return { count, hits };
}

// ── Categories and language (UX 4.3) ─────────────────────────────────────────

export type CtBankCategoryRef = CtBankCategory & { group: CtBankGroup };

/** Every category of the bank with its group, in the admin's order. */
export function bankCategories(bank: CtBank | null | undefined): CtBankCategoryRef[] {
    const out: CtBankCategoryRef[] = [];
    for (const group of bank?.groups ?? []) for (const c of group.categories ?? []) out.push({ ...c, group });
    return out;
}

export function findCategory(bank: CtBank | null | undefined, key: string): CtBankCategoryRef | null {
    return bankCategories(bank).find((c) => c.key === key) ?? null;
}

/** The languages every ticked category has, largest first (by the first category's order). */
export function sharedLanguages(bank: CtBank | null | undefined, keys: string[]): string[] {
    const cats = keys.map((k) => findCategory(bank, k)).filter(Boolean) as CtBankCategoryRef[];
    if (cats.length === 0) return [];
    const [first, ...rest] = cats;
    return first.languages
        .map((l) => l.code)
        .filter((code) => rest.every((c) => c.languages.some((l) => l.code === code)));
}

/** English if the categories share it, else their largest shared language, else null. */
export function defaultLanguage(bank: CtBank | null | undefined, keys: string[], current?: string | null): string | null {
    const shared = sharedLanguages(bank, keys);
    if (current && shared.includes(current)) return current;
    if (shared.includes("en")) return "en";
    return shared[0] ?? null;
}

/** Bank questions for these categories in one language (the exam step's count). */
export function bankCount(bank: CtBank | null | undefined, keys: string[], language: string): number {
    return keys.reduce((t, k) => {
        const lang = findCategory(bank, k)?.languages.find((l) => l.code === language);
        return t + (lang?.questions ?? 0);
    }, 0);
}

/** A row that exists in some of the ticked categories only: the category to name in its tag. */
export function onlyInCategory(row: CtRow, categories: string[]): string | null {
    if (categories.length < 2 || row.categories.length !== 1) return null;
    return row.categories[0];
}
