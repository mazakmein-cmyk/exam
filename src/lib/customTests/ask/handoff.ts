/**
 * ask/handoff.ts — from a finished conversation to "Your test" (contract 9.3,
 * plan 13), and the window's small notes on the phone.
 *
 *   pickNodes()        the builder's ticks for some topics (rows, or everything
 *                      less some rows), made the way the provider's addRow makes
 *                      them; quick.ts askDraft and talk.ts count with the same
 *   heldBy()           what those ticks hold in a tree (filtered or not)
 *   splitHolds()       per-subject numbers the builder's own sections can hold
 *                      exactly (one section of the app's division by subject or
 *                      chapter for each part)
 *   makeHandoffSpec()  the AskHandoffSpec of a spec
 *   write/read/removeHandoff   sessionStorage['ct-ask-spec-v1'] (a spec that does
 *                      not parse, or whose v is not 1, reads as none)
 *   writeOpenNote / takeOpenNote   a guest's tap: sessionStorage['ct-ask-open'],
 *                      read and removed together, good for 15 minutes
 *   privacySeen / markPrivacySeen  localStorage['ct-ask-privacy-v1']
 *
 * Pure: no React, no network. Storage only through a Storage-like argument;
 * a storage that throws (blocked site data) is "nothing there".
 */
import type { CtAnswerFamily, CtLimits, CtMode, CtPaperType } from "../types";
import type { CtDraftFilters, CtNodeInfo } from "../draft";
import type { CtTreeIndex } from "../tree";
import { matchCount, nodeInfoFor, rowState, toggleRow } from "../tree";
import { proposeSections } from "../sections";
import { MAX_SECTIONS } from "../setup";
import { countOf, defaultCount, perQuestionMinutes } from "./spec";
import type { AskHandoffSpec, AskHandoffTime, AskRowRef, AskSpec, AskSplitPart, AskTopics } from "./types";
import {
    ASK_ANSWER_FAMILIES,
    ASK_OPEN_NOTE_KEY,
    ASK_OPEN_NOTE_MAX_MS,
    ASK_PRIVACY_SEEN_KEY,
    ASK_SPEC_STORAGE_KEY,
} from "./types";
import { handoffExamMode, handoffMade } from "./copy";

/** The slice of Storage these notes need (sessionStorage / localStorage, or a fake in tests). */
export type AskStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// ── The ticks a set of topics means ─────────────────────────────────────────

export type AskPicked = {
    /** The minimal cover, exactly what becomes scope.nodes. Empty = the whole exam (with nothing left out). */
    nodes: string[];
    nodeInfo: Record<string, CtNodeInfo>;
    /** Rows asked for that the tree does not have (names, in order). Except rows the tree lacks are not named: nothing is left out for them. */
    missing: string[];
    /** Something was asked for and nothing of it is left (rows all gone, or every subject left out). */
    empty: boolean;
};

/**
 * The builder's ticks for these topics. Rows are added as the provider's
 * addRow adds them: a row already "on" is skipped, else toggleRow. With
 * `except`: every subject ticked (not collapsed to "everything", or the
 * untick could not split it), then each except row that is "on" unticked.
 */
export function pickNodes(
    topics: Pick<AskTopics, "rows" | "except"> & { all?: boolean } | null,
    index: CtTreeIndex,
): AskPicked {
    const rows = topics?.rows ?? [];
    const except = topics?.except ?? [];
    let nodes: string[] = [];
    let nodeInfo: Record<string, CtNodeInfo> = {};
    const missing: string[] = [];

    if (except.length > 0 && rows.length === 0) {
        for (const s of index.subjects) {
            for (const id of index.rows.get(s)?.ids ?? []) {
                nodes.push(id);
                const info = nodeInfoFor(id, index);
                if (info) nodeInfo[id] = info;
            }
        }
        let cut = 0;
        for (const r of except) {
            if (!index.rows.has(r.mkey)) continue;
            if (rowState(index, r.mkey, nodes, nodeInfo) !== "on") continue;
            const next = toggleRow(index, r.mkey, nodes, nodeInfo);
            nodes = next.nodes;
            nodeInfo = next.nodeInfo;
            cut++;
        }
        if (cut === 0) return { nodes: [], nodeInfo: {}, missing, empty: false };
        // Every subject left out: toggleRow collapses an empty list to "everything".
        return { nodes, nodeInfo, missing, empty: nodes.length === 0 };
    }

    let kept = 0;
    for (const r of rows) {
        if (!index.rows.has(r.mkey)) {
            // A row asked for twice is named once.
            if (!missing.includes(r.name)) missing.push(r.name);
            continue;
        }
        kept++;
        if (rowState(index, r.mkey, nodes, nodeInfo) === "on") continue;
        const next = toggleRow(index, r.mkey, nodes, nodeInfo);
        nodes = next.nodes;
        nodeInfo = next.nodeInfo;
    }
    return { nodes, nodeInfo, missing, empty: rows.length > 0 && kept === 0 };
}

/**
 * Questions these topics hold in `index` (the plain tree, or the tree under
 * the filters: its rows are the same, a row a filter empties counts 0).
 * Everything with nothing left out = the tree's total, untagged included, as
 * the builder counts it. `picked` must come from the plain tree.
 */
export function heldBy(picked: AskPicked, index: CtTreeIndex): number {
    if (picked.empty) return 0;
    return matchCount(index, picked.nodes, picked.nodeInfo);
}

// ── Per-subject numbers the builder's sections can hold ─────────────────────

/**
 * The split, when the builder's own division of these picks is by subject or
 * by chapter, has one section per part (no more, no fewer, at most 8), and
 * each part asks for 1..what its section holds. Null when it cannot hold it.
 * Returns the parts in the sections' order.
 */
export function splitHolds(split: AskSplitPart[], topics: AskTopics | null, index: CtTreeIndex): AskSplitPart[] | null {
    if (!split.length || !topics) return null;
    const picked = pickNodes(topics, index);
    if (picked.empty) return null;
    const proposal = proposeSections({ nodes: picked.nodes, nodeInfo: picked.nodeInfo }, index);
    if (proposal.split !== "subject" && proposal.split !== "chapter") return null;
    if (proposal.over || proposal.groups.length > MAX_SECTIONS || proposal.groups.length !== split.length) return null;
    const out: AskSplitPart[] = [];
    for (const g of proposal.groups) {
        const part = split.find((p) => p.row.mkey === g.key);
        if (!part || !Number.isInteger(part.questions) || part.questions < 1 || part.questions > g.n) return null;
        out.push({ row: { mkey: g.key, name: part.row.name || g.name }, questions: part.questions });
    }
    if (new Set(split.map((p) => p.row.mkey)).size !== split.length) return null;
    return out;
}

// ── The hand-off spec ───────────────────────────────────────────────────────

export type AskHandoffInput = {
    spec: AskSpec;
    /** The settled exam's plain tree (no filters). */
    index: CtTreeIndex;
    /** The tree under the spec's filters, when a filter is set and its counts were fetched. */
    filtered?: CtTreeIndex | null;
    limits: Pick<CtLimits, "max_questions" | "max_minutes">;
    pace: number | null;
    /** Gemini read at least one message of this conversation. */
    ai: boolean;
};

/** The builder's filters for a spec (papers always []). */
export function filtersOf(spec: AskSpec): CtDraftFilters {
    const answer_types: CtAnswerFamily[] = spec.answer_type ? [...ASK_ANSWER_FAMILIES[spec.answer_type]] : [];
    const paper_types: CtPaperType[] = spec.paper_type ? [spec.paper_type] : [];
    return { paper_types, years: [...(spec.years ?? [])], papers: [], answer_types, history: spec.history ?? "any" };
}

/** Any filter set (the counts then come from the filtered tree). */
export function hasFilters(spec: AskSpec): boolean {
    return !!(spec.history || spec.paper_type || spec.answer_type || (spec.years && spec.years.length));
}

/** The lines "Your test" opens with: "Made from what you typed…", and "Exam mode — change it below" when the mode was not said. */
export function handoffLines(mode: CtMode | null): string[] {
    return mode ? [handoffMade] : [handoffMade, handoffExamMode];
}

/**
 * The AskHandoffSpec of a finished spec, or null when there is nothing to
 * hand off (no exam, no topics, or a test with nothing in it — plan 11.4).
 * Missing parts take the defaults ("Skip"): 25 questions (fewer if the topics
 * hold fewer), the suggested time.
 */
export function makeHandoffSpec(input: AskHandoffInput): AskHandoffSpec | null {
    const { spec, index, limits } = input;
    if (!spec.exam || !spec.topics) return null;
    const picked = pickNodes(spec.topics, index);
    if (picked.empty) return null;
    const held = heldBy(picked, input.filtered && hasFilters(spec) ? input.filtered : index);
    if (held < 1) return null;
    const max = limits.max_questions;
    const raw = countOf(spec, held, max) ?? defaultCount(held, max);
    const n = Math.max(1, Math.min(raw, held, max));

    let time: AskHandoffTime;
    const t = spec.time;
    if (!t || t.kind === "suggested" || t.by === "default") time = t?.kind === "none" ? { kind: "none" } : { kind: "suggested" };
    else if (t.kind === "none") time = { kind: "none" };
    else if (t.kind === "seconds_per_question") time = { kind: "own", minutes: perQuestionMinutes(n, t.value, limits.max_minutes) };
    else time = { kind: "own", minutes: Math.min(limits.max_minutes, Math.max(1, t.value)) };

    const sum = spec.split.reduce((s, p) => s + p.questions, 0);
    const split = sum === n ? splitHolds(spec.split, spec.topics, index) ?? [] : [];

    return {
        v: 1,
        categories: [spec.exam.category],
        language: spec.exam.language,
        rows: spec.topics.all ? [] : spec.topics.rows.map((r) => ({ mkey: r.mkey, name: r.name })),
        except: spec.topics.all ? spec.topics.except.map((r) => ({ mkey: r.mkey, name: r.name })) : [],
        filters: filtersOf(spec),
        n,
        time,
        mode: spec.mode ?? "exam",
        split,
        lines: handoffLines(spec.mode),
        ai: !!input.ai,
    };
}

// ── Storage ─────────────────────────────────────────────────────────────────

function safeGet(storage: AskStorage | null | undefined, key: string): string | null {
    try {
        return storage ? storage.getItem(key) : null;
    } catch {
        return null;
    }
}
function safeSet(storage: AskStorage | null | undefined, key: string, value: string): boolean {
    try {
        if (!storage) return false;
        storage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}
function safeRemove(storage: AskStorage | null | undefined, key: string): void {
    try {
        storage?.removeItem(key);
    } catch {
        /* blocked storage: nothing to remove */
    }
}

/**
 * Write the hand-off spec. False when the storage refused (the builder then
 * shows its notice): an older spec still there (a hand-off whose read failed
 * and was never tried again) is removed, or the builder would build that one.
 */
export function writeHandoff(storage: AskStorage | null | undefined, spec: AskHandoffSpec): boolean {
    if (safeSet(storage, ASK_SPEC_STORAGE_KEY, JSON.stringify(spec))) return true;
    safeRemove(storage, ASK_SPEC_STORAGE_KEY);
    return false;
}

/** Remove it: only when the builder's boot has succeeded (contract 9.3). */
export function removeHandoff(storage: AskStorage | null | undefined): void {
    safeRemove(storage, ASK_SPEC_STORAGE_KEY);
}

const isStr = (v: unknown): v is string => typeof v === "string";
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const isRow = (v: unknown): v is AskRowRef => !!v && typeof v === "object" && isStr((v as AskRowRef).mkey) && (v as AskRowRef).mkey.length > 0 && isStr((v as AskRowRef).name);
const HISTORIES = ["any", "unseen", "wrong"];
const PAPER_TYPES = ["pyq", "mock"];
const FAMILIES = ["single", "multi", "numeric", "text"];

/** The hand-off spec, or null: none written, not JSON, `v` not 1, or any part of the wrong shape. */
export function readHandoff(storage: AskStorage | null | undefined): AskHandoffSpec | null {
    const raw = safeGet(storage, ASK_SPEC_STORAGE_KEY);
    if (!raw) return null;
    let s: Record<string, unknown>;
    try {
        s = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!s || typeof s !== "object" || Array.isArray(s) || s.v !== 1) return null;
    if (!Array.isArray(s.categories) || s.categories.length < 1 || !s.categories.every((c) => isStr(c) && c.length > 0)) return null;
    if (!isStr(s.language) || !s.language) return null;
    if (!Array.isArray(s.rows) || !s.rows.every(isRow)) return null;
    if (!Array.isArray(s.except) || !s.except.every(isRow)) return null;
    const f = s.filters as Record<string, unknown>;
    if (!f || typeof f !== "object") return null;
    if (!Array.isArray(f.paper_types) || !f.paper_types.every((x) => PAPER_TYPES.includes(x as string))) return null;
    if (!Array.isArray(f.years) || !f.years.every((y) => isInt(y, 1990, 2100))) return null;
    if (!Array.isArray(f.papers) || !Array.isArray(f.answer_types) || !f.answer_types.every((x) => FAMILIES.includes(x as string))) return null;
    if (!HISTORIES.includes(f.history as string)) return null;
    if (!isInt(s.n, 1, 100000)) return null;
    const t = s.time as Record<string, unknown>;
    if (!t || typeof t !== "object") return null;
    if (t.kind === "own") {
        if (!isInt(t.minutes, 1, 100000)) return null;
    } else if (t.kind !== "suggested" && t.kind !== "none") return null;
    if (s.mode !== "exam" && s.mode !== "practice") return null;
    if (!Array.isArray(s.split) || !s.split.every((p) => p && isRow((p as AskSplitPart).row) && isInt((p as AskSplitPart).questions, 1, 100000))) return null;
    if (!Array.isArray(s.lines) || !s.lines.every(isStr)) return null;
    if (typeof s.ai !== "boolean") return null;
    return {
        v: 1,
        // An exam named twice (a spec written by hand) is one exam.
        categories: [...new Set(s.categories as string[])],
        language: s.language,
        rows: (s.rows as AskRowRef[]).map((r) => ({ mkey: r.mkey, name: r.name })),
        except: (s.except as AskRowRef[]).map((r) => ({ mkey: r.mkey, name: r.name })),
        filters: {
            paper_types: f.paper_types as CtPaperType[],
            years: f.years as number[],
            papers: [],
            answer_types: f.answer_types as CtAnswerFamily[],
            history: f.history as CtDraftFilters["history"],
        },
        n: s.n,
        time: t.kind === "own" ? { kind: "own", minutes: t.minutes as number } : { kind: t.kind as "suggested" | "none" },
        mode: s.mode,
        split: (s.split as AskSplitPart[]).map((p) => ({ row: { mkey: p.row.mkey, name: p.row.name }, questions: p.questions })),
        lines: s.lines as string[],
        ai: s.ai,
    };
}

/** A guest's tap: the time of the tap, so the window can open after log-in. */
export function writeOpenNote(storage: AskStorage | null | undefined, now: number = Date.now()): boolean {
    return safeSet(storage, ASK_OPEN_NOTE_KEY, String(now));
}

/**
 * Any hub visit reads the note and removes it. True only when it was there,
 * is a time, and is at most 15 minutes old (not from the future either).
 */
export function takeOpenNote(storage: AskStorage | null | undefined, now: number = Date.now()): boolean {
    const raw = safeGet(storage, ASK_OPEN_NOTE_KEY);
    safeRemove(storage, ASK_OPEN_NOTE_KEY);
    if (raw == null || !/^\d+$/.test(raw.trim())) return false;
    const at = Number(raw.trim());
    if (!Number.isSafeInteger(at)) return false;
    const age = now - at;
    return age >= 0 && age <= ASK_OPEN_NOTE_MAX_MS;
}

/** The full privacy text has been shown open once on this phone. */
export function privacySeen(storage: AskStorage | null | undefined): boolean {
    return safeGet(storage, ASK_PRIVACY_SEEN_KEY) === "1";
}

export function markPrivacySeen(storage: AskStorage | null | undefined): void {
    safeSet(storage, ASK_PRIVACY_SEEN_KEY, "1");
}
