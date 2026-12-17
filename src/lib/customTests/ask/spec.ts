/**
 * ask/spec.ts — what one conversation of "Create custom test with AI" knows
 * so far (AskSpec), and the arithmetic of a change to it (contract section 2).
 *
 *   emptySpec()            nothing known
 *   applyChange()          one AskChange: replace / add / remove topics, all and
 *                          except, split, per_pick, the count kinds (with delta,
 *                          and "all" kept as a setting), a time, the clearing rules
 *   clampSpec()            the admin's limits and what the topics hold, with what
 *                          was done returned as notes (talk.ts words them)
 *   countOf() / minutesOf() the number and the clock the spec means right now
 *   stepSpec() / undoStep() one step of undo
 *
 * Rules pinned here (plan 10.8, 11.1, 11.5, 11.6):
 *   - a number or a time the student typed or tapped (by "student") is never
 *     replaced by a default (by "default");
 *   - a time of kind "suggested", or one a default wrote, follows the number;
 *     a per-question time is worked out again for each number; a typed total stays;
 *   - "exam", "topics", "questions" and "time" are never cleared by a change;
 *     null clears per_pick, mode, history, paper_type, answer_type; [] clears
 *     split and years;
 *   - a delta is summed here and stored as a typed number (at least 1).
 *
 * Pure: no React, no network, no storage.
 */
import type { CtLimits } from "../types";
import type { CtTreeIndex } from "../tree";
import { DEFAULT_N, suggestedMinutes } from "../setup";
import type {
    AskChange,
    AskCount,
    AskRowRef,
    AskSpec,
    AskTime,
    AskTopics,
    AskTopicsChange,
} from "./types";
import { ASK_YEAR_MAX, ASK_YEAR_MIN, ASK_YEARS_MAX } from "./types";

/** Nothing known yet. */
export function emptySpec(): AskSpec {
    return {
        exam: null,
        topics: null,
        split: [],
        per_pick: null,
        questions: null,
        time: null,
        mode: null,
        history: null,
        paper_type: null,
        years: [],
        answer_type: null,
    };
}

/** A change that changes nothing (every key absent). */
export function isEmptyChange(change: AskChange | null | undefined): boolean {
    if (!change) return true;
    return Object.keys(change).every((k) => (change as Record<string, unknown>)[k] === undefined);
}

// ── Rows ─────────────────────────────────────────────────────────────────────

const KEY_SEP = "/";

/** Is row `a` the same as, or below, row `b`? (merged keys are paths: "subject/chapter/topic"). */
export function isWithin(a: string, b: string): boolean {
    return a === b || a.startsWith(b + KEY_SEP);
}

function uniqueRows(rows: AskRowRef[]): AskRowRef[] {
    const seen = new Set<string>();
    const out: AskRowRef[] = [];
    for (const r of rows ?? []) {
        if (!r || typeof r.mkey !== "string" || !r.mkey || seen.has(r.mkey)) continue;
        seen.add(r.mkey);
        out.push({ mkey: r.mkey, name: String(r.name ?? "") });
    }
    return out;
}

/** Drop rows that sit inside another row of the list (a parent picked takes its children). */
export function coverRows(rows: AskRowRef[]): AskRowRef[] {
    const list = uniqueRows(rows);
    return list.filter((r) => !list.some((o) => o.mkey !== r.mkey && isWithin(r.mkey, o.mkey)));
}

/**
 * Take `removed` out of `rows`. A removed row that sits inside a picked row
 * splits that row into its other children (needs the tree); without the tree
 * only rows equal to or inside a removed row go.
 */
function removeRows(rows: AskRowRef[], removed: AskRowRef[], index: CtTreeIndex | null): AskRowRef[] {
    let out = coverRows(rows);
    for (const gone of uniqueRows(removed)) {
        const next: AskRowRef[] = [];
        for (const r of out) {
            if (isWithin(r.mkey, gone.mkey)) continue; // the row itself, or a row inside it
            if (isWithin(gone.mkey, r.mkey) && index) {
                next.push(...splitAround(r.mkey, gone.mkey, index));
                continue;
            }
            next.push(r);
        }
        out = coverRows(next);
    }
    return out;
}

/** The children of `parent`, recursively split, that do not hold `gone`. */
function splitAround(parent: string, gone: string, index: CtTreeIndex): AskRowRef[] {
    const row = index.rows.get(parent);
    if (!row) return [];
    const out: AskRowRef[] = [];
    for (const child of row.children) {
        if (isWithin(child, gone)) continue;
        if (isWithin(gone, child)) {
            out.push(...splitAround(child, gone, index));
            continue;
        }
        const c = index.rows.get(child);
        if (c) out.push({ mkey: c.mkey, name: c.name });
    }
    return out;
}

function applyTopics(current: AskTopics | null, change: AskTopicsChange, index: CtTreeIndex | null): AskTopics | null {
    const rows = uniqueRows(change.rows ?? []);
    const except = uniqueRows(change.except ?? []);
    if (change.change === "replace") {
        if (change.all) return { all: true, rows: [], except: coverRows(except) };
        if (rows.length === 0) return current; // nothing named: no change
        return { all: false, rows: coverRows(rows), except: [] };
    }
    if (change.change === "add") {
        if (change.all) return { all: true, rows: [], except: [] };
        if (rows.length === 0) return current;
        if (!current) return { all: false, rows: coverRows(rows), except: [] };
        if (current.all) {
            // Everything less some rows: adding a row takes it (and anything inside it) off the except list.
            const keep = current.except.filter((e) => !rows.some((r) => isWithin(e.mkey, r.mkey)));
            // Adding a row inside an excepted row: split the excepted row around it.
            let left = keep;
            for (const r of rows) {
                const holder = left.find((e) => isWithin(r.mkey, e.mkey) && e.mkey !== r.mkey);
                if (holder && index) {
                    left = coverRows([...left.filter((e) => e.mkey !== holder.mkey), ...splitAround(holder.mkey, r.mkey, index)]);
                }
            }
            return { all: true, rows: [], except: left };
        }
        return { all: false, rows: coverRows([...current.rows, ...rows]), except: [] };
    }
    // remove
    if (!current || rows.length === 0) return current;
    if (current.all) return { all: true, rows: [], except: coverRows([...current.except, ...rows]) };
    const left = removeRows(current.rows, rows, index);
    return left.length ? { all: false, rows: left, except: [] } : null;
}

// ── Counts and times ─────────────────────────────────────────────────────────

/** What the topics hold, the admin's limits and the exam's pace: what a count and a clock are read against. */
export type AskSpecContext = {
    /** Questions the topics hold (under the filters, when their counts are known). Null = not known. */
    held: number | null;
    limits: Pick<CtLimits, "max_questions" | "max_minutes">;
    /** The exam's seconds a question (paceFor); null = the builder's default pace. */
    pace: number | null;
};

/** The number the spec means right now, or null when no count is known. "all" = everything the topics hold, up to the limit. */
export function countOf(spec: AskSpec, held: number | null, maxQuestions: number): number | null {
    const q = spec.questions;
    if (!q) return null;
    if (q.kind === "all") return held == null ? null : Math.max(0, Math.min(held, maxQuestions));
    return q.n;
}

/** The default count: 25, fewer when the topics hold fewer (and never over the limit). */
export function defaultCount(held: number | null, maxQuestions: number): number {
    const cap = held == null ? maxQuestions : Math.min(held, maxQuestions);
    return Math.max(0, Math.min(DEFAULT_N, cap));
}

/**
 * The test's clock for `n` questions: minutes, or null for no timer. A
 * suggested time (or one a default wrote) follows the number; a per-question
 * time is n × seconds, rounded up like suggestedMinutes, at least 1, within the
 * limit; a typed total is kept as typed (clampSpec holds it to the limit).
 */
export function minutesOf(spec: AskSpec, n: number, pace: number | null, maxMinutes: number): number | null {
    const t = spec.time;
    if (!t || t.kind === "suggested" || (t.by === "default" && t.kind !== "none")) return suggestedMinutes(n, pace, maxMinutes);
    if (t.kind === "none") return null;
    if (t.kind === "seconds_per_question") return perQuestionMinutes(n, t.value, maxMinutes);
    return Math.min(maxMinutes, Math.max(1, t.value));
}

/** n × seconds as whole minutes, rounded up (as suggestedMinutes rounds), at least 1, at most the limit. */
export function perQuestionMinutes(n: number, seconds: number, maxMinutes: number): number {
    return Math.min(maxMinutes, Math.max(1, Math.ceil((Math.max(0, n) * seconds) / 60)));
}

function applyCount(current: AskCount | null, change: AskChange["questions"], ctx: AskSpecContext | null): AskCount | null {
    if (!change) return current;
    if (change.kind === "delta") {
        const n = Number(change.n);
        if (!Number.isFinite(n) || n === 0) return current;
        let base: number | null = null;
        if (current?.kind === "number") base = current.n;
        else if (current?.kind === "all" && ctx) base = countOf({ ...emptySpec(), questions: current }, ctx.held, ctx.limits.max_questions);
        if (base == null) return current; // "5 more" with nothing known: no change
        return { kind: "number", n: Math.max(1, Math.round(base + n)), by: "student" };
    }
    // A default never replaces what the student gave.
    if (change.by === "default" && current?.by === "student") return current;
    if (change.kind === "all") return { kind: "all", by: change.by };
    const n = Math.round(Number(change.n));
    if (!Number.isFinite(n) || n < 1) return current;
    return { kind: "number", n, by: change.by };
}

function applyTime(current: AskTime | null, change: AskChange["time"]): AskTime | null {
    if (!change) return current;
    if (change.by === "default" && current?.by === "student") return current;
    if (change.kind === "none" || change.kind === "suggested") return { kind: change.kind, value: null, by: change.by };
    const value = Math.round(Number((change as { value: number }).value));
    if (!Number.isFinite(value) || value < 1) return current;
    return { kind: change.kind, value, by: change.by };
}

function cleanYears(years: number[]): number[] {
    const out: number[] = [];
    for (const y of years ?? []) {
        if (Number.isInteger(y) && y >= ASK_YEAR_MIN && y <= ASK_YEAR_MAX && !out.includes(y)) out.push(y);
        if (out.length >= ASK_YEARS_MAX) break;
    }
    return out;
}

/**
 * Apply one change. Absent keys change nothing. `ctx.index` (the settled
 * exam's tree) lets a removal split a picked parent; `ctx.held` and the limits
 * let a delta on "all" start from what "all" means now.
 */
export function applyChange(
    spec: AskSpec,
    change: AskChange,
    ctx: { index?: CtTreeIndex | null; count?: AskSpecContext | null } = {},
): AskSpec {
    if (isEmptyChange(change)) return spec;
    const index = ctx.index ?? null;
    let next: AskSpec = { ...spec };

    if (change.exam && change.exam.category) {
        const other = !spec.exam || spec.exam.category !== change.exam.category;
        next.exam = { ...change.exam };
        // Rows belong to one exam's tree: a new exam starts its topics again.
        if (other && spec.exam) next = { ...next, topics: null, split: [], per_pick: null };
    }
    if (change.topics) next.topics = applyTopics(next.topics, change.topics, index);
    if (change.split !== undefined) {
        next.split = (change.split ?? [])
            .filter((p) => p && p.row && typeof p.row.mkey === "string" && Number.isInteger(p.questions) && p.questions >= 1)
            .map((p) => ({ row: { mkey: p.row.mkey, name: String(p.row.name ?? "") }, questions: p.questions }));
    }
    if (change.per_pick !== undefined) {
        next.per_pick = change.per_pick == null || !(Number.isInteger(change.per_pick) && change.per_pick >= 1) ? null : change.per_pick;
    }
    if (change.questions) next.questions = applyCount(next.questions, change.questions, ctx.count ?? null);
    if (change.time) next.time = applyTime(next.time, change.time);
    if (change.mode !== undefined) next.mode = change.mode ?? null;
    if (change.history !== undefined) next.history = change.history ?? null;
    if (change.paper_type !== undefined) next.paper_type = change.paper_type ?? null;
    if (change.answer_type !== undefined) next.answer_type = change.answer_type ?? null;
    if (change.years !== undefined) next.years = cleanYears(change.years ?? []);

    // Per-subject numbers name their rows: they are picked too.
    if (change.split && next.split.length && !(next.topics?.all)) {
        const missing = next.split.map((p) => p.row).filter((r) => !next.topics?.rows.some((t) => isWithin(r.mkey, t.mkey)));
        if (missing.length) next.topics = { all: false, rows: coverRows([...(next.topics?.rows ?? []), ...missing]), except: [] };
    }
    return next;
}

// ── Clamps (said on screen, plan 11.5–11.6) ──────────────────────────────────

/**
 * What a clamp did. "only": fewer questions than asked — set to what the
 * topics hold (`asked` is the number before). "over_questions" /
 * "over_minutes": the admin's limit — set to it. When the topics hold fewer
 * than both the number and the limit, only "only" is said (plan 11.5).
 */
export type AskClampNote =
    | { kind: "only"; n: number; asked: number }
    | { kind: "over_questions"; max: number; asked: number }
    | { kind: "over_minutes"; max: number; asked: number };

/**
 * Hold the count to what the topics hold and to `max_questions`, and a typed
 * total time to `max_minutes`. A typed number becomes the clamped number (still
 * typed); a default number is worked out again (25, fewer). `touched` says this
 * input changed the count, the topics or the time: "all" and a per-question
 * time are settings, so their notes are said only then.
 */
export function clampSpec(spec: AskSpec, ctx: AskSpecContext, touched = true): { spec: AskSpec; notes: AskClampNote[] } {
    const notes: AskClampNote[] = [];
    let next = spec;
    const max = ctx.limits.max_questions;
    const q = spec.questions;
    if (q?.kind === "number" && ctx.held != null) {
        if (q.by === "default") {
            const n = defaultCount(ctx.held, max);
            if (n !== q.n && n >= 1) next = { ...next, questions: { kind: "number", n, by: "default" } };
        } else {
            const final = Math.max(0, Math.min(q.n, ctx.held, max));
            if (final < q.n && final >= 1) {
                notes.push(final === ctx.held ? { kind: "only", n: final, asked: q.n } : { kind: "over_questions", max, asked: q.n });
                next = { ...next, questions: { kind: "number", n: final, by: q.by } };
            }
        }
    } else if (q?.kind === "number" && q.n > max) {
        notes.push({ kind: "over_questions", max, asked: q.n });
        next = { ...next, questions: { kind: "number", n: max, by: q.by } };
    } else if (q?.kind === "all" && touched && ctx.held != null && ctx.held > max) {
        notes.push({ kind: "over_questions", max, asked: ctx.held });
    }

    const t = next.time;
    const maxMin = ctx.limits.max_minutes;
    if (t?.kind === "total_minutes" && t.by === "student" && t.value > maxMin) {
        notes.push({ kind: "over_minutes", max: maxMin, asked: t.value });
        next = { ...next, time: { kind: "total_minutes", value: maxMin, by: "student" } };
    } else if (t?.kind === "seconds_per_question" && touched) {
        const n = countOf(next, ctx.held, max);
        if (n != null) {
            const raw = Math.max(1, Math.ceil((n * t.value) / 60));
            if (raw > maxMin) notes.push({ kind: "over_minutes", max: maxMin, asked: raw });
        }
    }
    return { spec: next, notes };
}

// ── One step of undo ─────────────────────────────────────────────────────────

/** The spec and the one before the last change applied. */
export type AskSpecStep = { spec: AskSpec; before: AskSpec | null };

/** Apply a change, remembering the spec it was applied to (only when it changed something). */
export function stepSpec(step: AskSpecStep, change: AskChange, ctx: Parameters<typeof applyChange>[2] = {}): AskSpecStep {
    const next = applyChange(step.spec, change, ctx);
    if (sameSpec(next, step.spec)) return step;
    return { spec: next, before: step.spec };
}

/** "Undo that": the spec before the last change; one step only. */
export function undoStep(step: AskSpecStep): AskSpecStep {
    return step.before ? { spec: step.before, before: null } : step;
}

export function sameSpec(a: AskSpec, b: AskSpec): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}
