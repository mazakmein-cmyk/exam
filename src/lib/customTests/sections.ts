/**
 * sections.ts — sections shaped by hand (docs/custom-tests-ux.md section 11,
 * as rewritten on 2026-12-05 under section 12: one verb, Move).
 *
 * Step 1 decides WHAT is in the test (`draft.nodes`); sections only divide it.
 * THE INVARIANT: while sections are on, every topic the student picked is in
 * exactly one section — after every operation and after every change of the
 * picks. There is no "in no section" state: Move, Add and Remove only ever
 * move things between sections, a section left with nothing is removed, and
 * one section left means sections are off.
 *
 * THE REGION ARITHMETIC. Every part of the tree is measured in ATOMS: each
 * leaf node of the tree (a topic, or a chapter or subject with no visible
 * child), plus one pseudo-atom `h:<id>` for the questions under a node that
 * none of its visible children holds (tree.ts hiddenN: topics the admin has
 * not approved). The picks are a set of atoms (P) and each section a set of
 * atoms inside P. A set of atoms is written back as a canonical MINIMAL COVER
 * of raw node ids (`coverOf`, top-down in tree order): a node is in the cover
 * when every one of its atoms is in the set — "a parent id for a parent held
 * whole" (UX 11.6).
 *
 * QUESTIONS WITH NO TOPIC (amendment 15). A hidden atom h:X can only be sent
 * as part of X, so it is in a section only while that section holds X whole.
 * Two rules follow, and they are the only places the arithmetic shows:
 *   - a parent whose no-topic questions a section holds "moves whole or not
 *     at all" (UX 11.3): its parts are listed but cannot be moved one by one
 *     (`canMove` false, and the parent says "{n} more here have no topic yet.
 *     So this chapter moves as a whole.");
 *   - the app's division by chapter or by topic splits the parent, so those
 *     questions are left out of a sectioned test, exactly like the untagged
 *     ones ("2 questions with no topic can't go into a section, so they're
 *     left out." — setup.ts untaggedNote counts both). A Move never brings
 *     them back by itself (that would make the Move impossible to reverse);
 *     ticking the parent again in step 1 does.
 *
 * THE MODEL. The app's division (`draft.sections.own` falsy) keeps being
 * derived from the picks by key, exactly as before section 11. The first
 * time the student shapes it every section is given what it holds as `nodes`
 * and the list becomes the student's own; from then on a change of picks
 * trims and feeds it (UX 11.5) instead of re-dividing it.
 *
 * Every operation is a pure function of (draft, context) returning the new
 * sections and the words the editor shows; BuilderProvider dispatches the
 * result and keeps the Undo. No operation makes a request.
 *
 * Pure: no React, no Supabase. (setup.ts imports this file and this file
 * imports setup.ts: functions only, called at run time, never at load.)
 */
import type { CtDraft, CtDraftSection, CtDraftSections } from "./draft";
import type { CtRow, CtSectionGroup, CtTreeIndex } from "./tree";
import { minimalCover, rawHiddenN } from "./tree";
import { cutAtWord, sectionDefaultName, shortName } from "./names";
import { fmtInt, plural } from "./format";
import type { CtBuilderContext, CtSectionsOffer } from "./setup";
import { MAX_SECTIONS, SECTION_NAME_MAX, fittedCounts, limitsOf, paceFor, sectionSlots, sectionsOffer, shareOut, suggestedMinutes } from "./setup";

// ── Words (UX 11.7) ──────────────────────────────────────────────────────────

export type CtSectionKind = "subject" | "chapter" | "topic";

/** Every sentence and label of the sections editor, exactly as the copy deck writes them (UX 11.7). */
export const SECTION_WORDS = {
    helper: "Each section has its own questions. Tap Move to put a topic in another section.",
    /**
     * While the switch is off there is no Move on screen to point at (UX 12 rule 8: said
     * where the student is looking): what sections are, in one line.
     */
    offHelper: "Like the real exam: each section has its own questions.",
    timer: "Timer",
    timerTotal: "One for the whole test",
    timerEach: "One for each section",
    /** Under "One for each section" (UX 11.4). */
    orderLine: "Sections run in order. You can't go back to a finished section.",
    /** The card's small label, as drawn. */
    smallLabel: (n: number) => `SECTION ${fmtInt(n)}`,
    /** The same for a sentence or a screen reader. */
    label: (n: number) => `Section ${fmtInt(n)}`,
    move: "Move",
    moveTitle: (name: string) => `Move ${name} to`,
    choice: (n: number, name: string) => `Section ${fmtInt(n)} · ${name}`,
    newSection: "A new section",
    moved: (name: string, n: number) => `Moved ${name} to Section ${fmtInt(n)}`,
    emptied: (n: number) => `Section ${fmtInt(n)} had nothing left and was removed`,
    available: (n: number) => `of ${fmtInt(n)} available`,
    /** Not in the copy deck: every question of a section is left out (step 2), so it has none to give and is not sent. */
    skipped: "Every question here is left out, so this section is skipped.",
    /** The skipped card when it leaves one section with questions: that one is the test (R2, 2026-12-06). */
    skippedOne: (timer: boolean) =>
        timer
            ? "Every question here is left out, so this section is skipped. Only one section has questions, so your test runs as one, with one timer."
            : "Every question here is left out, so this section is skipped. Only one section has questions, so your test runs as one.",
    /** Under the Timer choice: "One for each section" needs a minute a section, and the admin's limit is shorter. */
    timerTooMany: (maxMinutes: number) => `Too many sections for a timer each (${fmtInt(maxMinutes)} min is the most), so your test has one timer.`,
    showAll: (n: number) => `Show all ${fmtInt(n)}`,
    /** Under an opened line whose topics have no Move: says why (UX 12 rule 11; 11.3 said only "They stay with the chapter."). */
    noTopic: (k: number, level: 2 | 3 | 4) => `${fmtInt(k)} more here have no topic yet, so this ${level === 2 ? "subject" : "chapter"} moves as a whole.`,
    add: "Add a section",
    addLimit: "8 sections is the most.",
    addTitle: "New section — what goes in it?",
    addNeedsTick: "Tick at least one thing",
    addButton: "Add section",
    /** Not in the copy deck: the Undo stub after "Add section" when nothing else changed (rule 10 of UX 12). */
    added: (n: number) => `Added Section ${fmtInt(n)}`,
    rename: "Rename",
    moveUp: "Move section up",
    moveDown: "Move section down",
    remove: "Remove section",
    removeQuestion: (n: number, k: number, m: number, name: string) =>
        k === 1
            ? `Remove Section ${fmtInt(n)}? Its 1 topic moves to Section ${fmtInt(m)} · ${name}.`
            : `Remove Section ${fmtInt(n)}? Its ${fmtInt(k)} topics move to Section ${fmtInt(m)} · ${name}.`,
    removeTo: "Move its topics to",
    /**
     * After Remove. When the first section is removed into the one below, that one
     * takes its number: "… are in Section 1 now" read as if nothing moved, so the
     * section is named ("Its topics are in Reasoning, now Section 1").
     */
    removed: (n: number, m: number, name = "") =>
        m === n && name
            ? `Removed Section ${fmtInt(n)}. Its topics are in ${name}, now Section ${fmtInt(m)}`
            : `Removed Section ${fmtInt(n)}. Its topics are in Section ${fmtInt(m)} now`,
    off: "Everything is in one test again, so sections are off",
    startAgain: (kind: CtSectionKind) => `Start again with one section per ${kind}`,
    backTo: (kind: CtSectionKind) => `Sections are back to one per ${kind}`,
    total: (n: number, minutes: number | null) =>
        minutes == null ? `Total: ${plural(n, "question", "questions")}` : `Total: ${plural(n, "question", "questions")} · ${fmtInt(minutes)} min`,
    countSet: (n: number) => `Only ${plural(n, "question", "questions")} in this section now — set to ${fmtInt(n)}.`,
    /** The same, on Set up's notices when the picks changed (the card's own line is for the editor's actions). */
    /** Under a timer the student set that had to give a minute so the sections fit the admin's limit (setup.ts sectionMinutes). */
    minutesSet: (m: number, max: number) => `Set to ${fmtInt(m)} min: the sections can have ${fmtInt(max)} min in all.`,
    /** Under a new section's count when no section could give it a question (every one at its floor, UX 11.8): the test grew. */
    grew: (n: number) => `Your test is now ${plural(n, "question", "questions")}: no other section had one to spare.`,
    countSetIn: (k: number, n: number) => `Only ${plural(n, "question", "questions")} in Section ${fmtInt(k)} now — set to ${fmtInt(n)}.`,
    addedTo: (name: string, n: number) => `${name} was added to Section ${fmtInt(n)}.`,
    gone: (n: number) => `Section ${fmtInt(n)} was removed — nothing in it is in your picks now.`,
    offPicks: "Sections are off — your picks changed.",
    pickTwo: "Pick two or more topics to split into sections.",
    two: (a: string, b: string) => `${a} + ${b}`,
    more: (a: string, k: number) => `${a} + ${fmtInt(k)} more`,
} as const;

/** "A new section" as a Move target. */
export const NEW_SECTION = "new";

// ── Atoms ────────────────────────────────────────────────────────────────────

/** The prefix of a pseudo-atom: the questions under a node that no visible child holds. */
export const HIDDEN_ATOM = "h:";
const isHidden = (atom: string) => atom.startsWith(HIDDEN_ATOM);

export type CtAtomIndex = {
    /** Raw node id → its atoms. */
    atomsOf: Map<string, string[]>;
    /** Atom → its questions. */
    n: Map<string, number>;
    /** Row mkey → the atoms of every raw node behind it. */
    rowAtoms: Map<string, string[]>;
};

const ATOMS = new WeakMap<CtTreeIndex, CtAtomIndex>();

/** The atoms of a tree, worked out once per tree. */
export function atomIndex(index: CtTreeIndex): CtAtomIndex {
    const known = ATOMS.get(index);
    if (known) return known;
    const atomsOf = new Map<string, string[]>();
    const n = new Map<string, number>();
    const visit = (id: string): string[] => {
        const seen = atomsOf.get(id);
        if (seen) return seen;
        const kids = (index.kids.get(id) ?? []).filter((k) => index.nodes.has(k) && index.rowOf.has(k));
        let out: string[];
        if (kids.length === 0) {
            out = [id];
            n.set(id, index.nodes.get(id)?.n ?? 0);
        } else {
            out = [];
            for (const kid of kids) out.push(...visit(kid));
            const hidden = rawHiddenN(index, id);
            if (hidden > 0) {
                const atom = HIDDEN_ATOM + id;
                out.push(atom);
                n.set(atom, hidden);
            }
        }
        atomsOf.set(id, out);
        return out;
    };
    for (const s of index.subjects) for (const id of index.rows.get(s)?.ids ?? []) visit(id);
    const rowAtoms = new Map<string, string[]>();
    for (const mkey of index.order) {
        const row = index.rows.get(mkey) as CtRow;
        rowAtoms.set(mkey, row.ids.flatMap((id) => atomsOf.get(id) ?? []));
    }
    const out = { atomsOf, n, rowAtoms };
    ATOMS.set(index, out);
    return out;
}

/** The atoms under these raw ids (ids the tree does not have hold nothing). */
export function atomsOfIds(ids: readonly string[] | null | undefined, index: CtTreeIndex): Set<string> {
    const A = atomIndex(index);
    const out = new Set<string>();
    for (const id of ids ?? []) for (const atom of A.atomsOf.get(id) ?? []) out.add(atom);
    return out;
}

/**
 * The picks as atoms: no ticks = every subject (the untagged are in no
 * section: setup.ts untaggedNote); else the cover's atoms. A tick a filter
 * emptied is not in the tree and holds nothing.
 */
export function pickAtoms(draft: Pick<CtDraft, "nodes" | "nodeInfo">, index: CtTreeIndex): Set<string> {
    const A = atomIndex(index);
    if (draft.nodes.length === 0) {
        const all = new Set<string>();
        for (const s of index.subjects) for (const atom of A.rowAtoms.get(s) ?? []) all.add(atom);
        return all;
    }
    return atomsOfIds(minimalCover(draft.nodes, index, draft.nodeInfo), index);
}

/** Questions in a set of atoms. */
export function atomsN(atoms: Iterable<string>, index: CtTreeIndex): number {
    const A = atomIndex(index);
    let total = 0;
    for (const atom of atoms) total += A.n.get(atom) ?? 0;
    return total;
}

/**
 * A set of atoms as the canonical minimal cover of raw ids, top-down in tree
 * order: a node whose every atom is in the set is its own id. The hidden atom
 * of a node not held whole cannot be written and is dropped. `roots` limits
 * the walk (default: every subject).
 */
export function coverOf(atoms: ReadonlySet<string>, index: CtTreeIndex, roots?: readonly string[]): string[] {
    const A = atomIndex(index);
    const out: string[] = [];
    if (atoms.size === 0) return out;
    const visit = (id: string) => {
        const mine = A.atomsOf.get(id);
        if (!mine) return;
        let all = true;
        let any = false;
        for (const atom of mine) {
            if (atoms.has(atom)) any = true;
            else all = false;
        }
        if (!any) return;
        if (all) {
            out.push(id);
            return;
        }
        for (const kid of index.kids.get(id) ?? []) visit(kid);
    };
    const start = roots ?? index.subjects.flatMap((s) => index.rows.get(s)?.ids ?? []);
    start.forEach(visit);
    return out;
}

const intersect = (a: Iterable<string>, b: ReadonlySet<string>): Set<string> => {
    const out = new Set<string>();
    for (const x of a) if (b.has(x)) out.add(x);
    return out;
};

/** A section never keeps a hidden atom it cannot send: h:X stays only while X is held whole. */
function dropUnwritable(atoms: Set<string>, index: CtTreeIndex): void {
    const A = atomIndex(index);
    for (const atom of [...atoms]) {
        if (!isHidden(atom)) continue;
        const mine = A.atomsOf.get(atom.slice(HIDDEN_ATOM.length)) ?? [];
        if (!mine.every((a) => atoms.has(a))) atoms.delete(atom);
    }
}

/** Topics (atoms that are not no-topic pseudo-atoms) in a set. */
const topicCount = (atoms: Iterable<string>) => [...atoms].filter((a) => !isHidden(a)).length;

// ── The app's proposal (UX 11.1, 11.5 last bullet) ───────────────────────────

export type CtProposal = {
    /** How the app would divide the picks; null when they cannot be divided. */
    split: CtSectionKind | null;
    /** One group per section the natural division makes, in tree order. */
    groups: CtSectionGroup[];
    /** Picked topics (leaf atoms) that have questions: two or more are needed. */
    topics: number;
    /** The natural division is more than 8 sections. */
    over: boolean;
};

/**
 * By subject when the picks span two or more subjects (no ticks = every
 * subject), by chapter when they sit in one subject and touch two or more of
 * its chapters, by topic when they sit in one chapter. Each group holds the
 * picks under its row, as a cover.
 */
export function proposeSections(draft: Pick<CtDraft, "nodes" | "nodeInfo">, index: CtTreeIndex): CtProposal {
    const A = atomIndex(index);
    const P = pickAtoms(draft, index);
    let topics = 0;
    for (const atom of P) if (!isHidden(atom) && (A.n.get(atom) ?? 0) > 0) topics++;
    const none: CtProposal = { split: null, groups: [], topics, over: false };
    if (topics < 2) return none;
    const touched = (mkey: string) => (A.rowAtoms.get(mkey) ?? []).some((a) => P.has(a) && !isHidden(a));
    const children = (mkey: string) => (index.rows.get(mkey)?.children ?? []).filter(touched);
    let split: CtSectionKind | null = null;
    let keys: string[] = [];
    const subjects = index.subjects.filter(touched);
    if (subjects.length >= 2) [split, keys] = ["subject", subjects];
    else if (subjects.length === 1) {
        const chapters = children(subjects[0]);
        if (chapters.length >= 2) [split, keys] = ["chapter", chapters];
        else if (chapters.length === 1) {
            const leaves = children(chapters[0]);
            if (leaves.length >= 2) [split, keys] = ["topic", leaves];
        }
    }
    if (!split) return none;
    const groups = keys.map((mkey) => {
        const row = index.rows.get(mkey) as CtRow;
        const atoms = intersect(A.rowAtoms.get(mkey) ?? [], P);
        const nodes = coverOf(atoms, index, row.ids);
        return { key: mkey, name: row.name, nodes, n: atomsN(atomsOfIds(nodes, index), index) };
    });
    return { split, groups, topics, over: groups.length > MAX_SECTIONS };
}

/**
 * More than 8 natural groups: two sections of the student's own, the groups
 * shared between them in order so their question counts are as even as they
 * can be (the earliest cut on a tie).
 */
export function halvesOf(groups: CtSectionGroup[]): [CtSectionGroup[], CtSectionGroup[]] {
    const total = groups.reduce((t, g) => t + g.n, 0);
    let best = 1;
    let bestGap = Infinity;
    let left = 0;
    for (let cut = 1; cut < groups.length; cut++) {
        left += groups[cut - 1].n;
        const gap = Math.abs(total - 2 * left);
        if (gap < bestGap) [best, bestGap] = [cut, gap];
    }
    return [groups.slice(0, best), groups.slice(best)];
}

// ── What a section holds, as lines (UX 11.2) ─────────────────────────────────

/** One place a line can be moved to: a section by key, or NEW_SECTION. */
export type CtMoveChoice = { to: string; label: string };

/**
 * One line of a section card: whatever the section holds at its coarsest — a
 * subject held whole, a chapter held whole, or a single topic. A subject or
 * chapter opens in place to its parts, which are lines in turn.
 */
export type CtSectionLine = {
    /** "<section key>|<row mkey>": the address moveLine and addSectionFrom take. */
    id: string;
    /** The section that holds it. */
    section: string;
    mkey: string;
    level: 2 | 3 | 4;
    /** 0 for a line of the card, 1 for a part of an opened line, 2 for a part of a part. */
    depth: number;
    /** The row's full name ("Numerical and Mathematical Ability"). */
    name: string;
    /** shortName: "Maths". */
    short: string;
    /** Questions it holds under the current filters (its no-topic ones included). */
    n: number;
    /** Of those, the questions with no approved topic that stay with it (amendment 15). */
    hiddenN: number;
    /** "{n} more here have no topic yet, so this chapter moves as a whole." — under its opened parts; null when hiddenN is 0. */
    hiddenNote: string | null;
    /** A subject or chapter: ⌄ opens it to `parts`. */
    canOpen: boolean;
    parts: CtSectionLine[];
    /**
     * It has a Move button (and a tick box in "New section — what goes in
     * it?"). False only for a part of a parent whose no-topic questions this
     * section holds: that parent moves whole or not at all.
     */
    canMove: boolean;
    /** "Move Percentage to". */
    moveTitle: string;
    /** Every other section ("Section 2 · English Language and Comprehension"), then "A new section" while there are fewer than 8. Empty when it cannot move. */
    moveTo: CtMoveChoice[];
};

/** A part of a parent whose no-topic questions this set holds cannot leave on its own. */
function lockedIn(mkey: string, atoms: ReadonlySet<string>, index: CtTreeIndex): boolean {
    let parent = index.rows.get(mkey)?.parent ?? null;
    while (parent) {
        const row = index.rows.get(parent);
        if (!row) return false;
        if (row.ids.some((id) => atoms.has(HIDDEN_ATOM + id))) return true;
        parent = row.parent;
    }
    return false;
}

/**
 * The row's no-topic questions (of any of its exams) are in this set. With two
 * exams ticked one row holds two raw nodes, and a section can hold one exam's
 * chapter whole (its no-topic questions with it) but not the other's: the row
 * is then not whole, yet it must stay one line — its parts cannot move on their
 * own, and its no-topic questions belong to no part.
 */
const holdsHidden = (row: CtRow, atoms: ReadonlySet<string>) => row.ids.some((id) => atoms.has(HIDDEN_ATOM + id));

function lineOf(key: string, mkey: string, held: string[], depth: number, atoms: ReadonlySet<string>, index: CtTreeIndex): CtSectionLine {
    const A = atomIndex(index);
    const row = index.rows.get(mkey) as CtRow;
    const whole = held.length === (A.rowAtoms.get(mkey) ?? []).length || holdsHidden(row, atoms);
    const parts = whole
        ? row.children
              .map((c) => ({ c, mine: (A.rowAtoms.get(c) ?? []).filter((a) => atoms.has(a)) }))
              .filter((x) => x.mine.length > 0)
              .map((x) => lineOf(key, x.c, x.mine, depth + 1, atoms, index))
        : [];
    const hiddenN = row.ids.reduce((t, id) => t + (atoms.has(HIDDEN_ATOM + id) ? A.n.get(HIDDEN_ATOM + id) ?? 0 : 0), 0);
    return {
        id: `${key}|${mkey}`,
        section: key,
        mkey,
        level: row.level,
        depth,
        name: row.name,
        short: shortName(row.name),
        n: atomsN(held, index),
        hiddenN,
        hiddenNote: hiddenN > 0 ? SECTION_WORDS.noTopic(hiddenN, row.level) : null,
        canOpen: parts.length > 0,
        parts,
        canMove: !lockedIn(mkey, atoms, index),
        moveTitle: SECTION_WORDS.moveTitle(row.name),
        moveTo: [],
    };
}

/** What a set of atoms is, as the lines of a section card, in tree order. */
export function linesOf(key: string, atoms: ReadonlySet<string>, index: CtTreeIndex): CtSectionLine[] {
    const A = atomIndex(index);
    const out: CtSectionLine[] = [];
    const visit = (mkey: string) => {
        const row = index.rows.get(mkey);
        if (!row) return;
        const all = A.rowAtoms.get(mkey) ?? [];
        const held = all.filter((a) => atoms.has(a));
        if (held.length === 0) return;
        if (held.length === all.length || row.children.length === 0 || holdsHidden(row, atoms)) out.push(lineOf(key, mkey, held, 0, atoms, index));
        else row.children.forEach(visit);
    };
    index.subjects.forEach(visit);
    return out;
}

/** Every line and every part of it, depth first. */
export function flatLines(lines: CtSectionLine[]): CtSectionLine[] {
    return lines.flatMap((l) => [l, ...flatLines(l.parts)]);
}

/**
 * The name that follows what a section holds (UX 11.2): one thing → its name;
 * two → "Maths + Reasoning"; more → "Percentage + 3 more". At most 40
 * characters, cut at a word.
 */
export function sectionAutoName(parts: { name: string; short: string }[], position: number): string {
    if (parts.length === 0) return SECTION_WORDS.label(position);
    if (parts.length === 1) return sectionDefaultName(parts[0].name);
    const text = parts.length === 2 ? SECTION_WORDS.two(parts[0].short, parts[1].short) : SECTION_WORDS.more(parts[0].short, parts.length - 1);
    return cutAtWord(text, SECTION_NAME_MAX, false, true);
}

/**
 * A section that only gave something away keeps the name of the subject it
 * is named after while two or more of its lines are still under it and it
 * holds more than half of what it had of that subject: "Numerical and Mathematical Ability" stays so when Percentage moves out,
 * instead of turning into "Algebra + 2 more" though the student never touched
 * that card (UX 12 rule 11 over 11.2's "names follow contents"). One line left
 * takes that line's name, and anything taken in renames it as 11.2 says.
 */
function keepsItsName(
    name: string,
    was: string,
    atoms: ReadonlySet<string>,
    lines: CtSectionLine[],
    index: CtTreeIndex,
    picks: ReadonlySet<string>,
): boolean {
    if (lines.length < 2 || !name) return false;
    const before = atomsOfIds(was ? was.split(",") : [], index);
    for (const a of atoms) if (!before.has(a)) return false;
    let row = index.rows.get(lines[0].mkey)?.parent ?? null;
    while (row) {
        const r = index.rows.get(row);
        if (!r) return false;
        // A subject only: real exams name their sections after subjects, and a chapter that lost a topic
        // reads better as what it now holds ("Profit and Loss + Time and Work", the owner's example 2).
        if (r.level === 2 && sectionDefaultName(r.name) === name) {
            const under = new Set(atomIndex(index).rowAtoms.get(row) ?? []);
            if (![...atoms].every((a) => under.has(a))) return false;
            // Only while it still holds most of what is picked of that subject (R7, 2026-12-06):
            // Simplification and Time and Work, 9 of 28, are not "Numerical and Mathematical Ability".
            const picked = atomsN([...under].filter((a) => picks.has(a)), index);
            return atomsN(atoms, index) * 2 > picked;
        }
        row = r.parent;
    }
    return false;
}

// ── What each section holds now (the invariant, kept on every read) ──────────

/** A section with what it holds now (under the current tree and picks). */
export type CtSectionContents = {
    key: string;
    /** The canonical cover: the node ids it sends. */
    cover: string[];
    atoms: Set<string>;
    /** Questions it holds (before removals and pins). */
    n: number;
    /** Topics it holds (the "Its 3 topics" of Remove). */
    topics: number;
    lines: CtSectionLine[];
};

/** A pick no section held, placed by the rule of UX 11.5 ("Time and Work was added to Section 2."). */
export type CtPlaced = { mkey: string; name: string; key: string };

export type CtSectionsState = {
    list: CtSectionContents[];
    /** Picks no section held that were placed just now (own sections only). */
    placed: CtPlaced[];
    /** Picked questions in no section: only ever questions with no approved topic (amendment 15). */
    leftOut: number;
};

const EMPTY_STATE: CtSectionsState = { list: [], placed: [], leftOut: 0 };

/** The row a placement looks at first: a topic's chapter, a chapter itself, none for a subject. */
function chapterOf(mkey: string, index: CtTreeIndex): string | null {
    const row = index.rows.get(mkey);
    if (!row) return null;
    if (row.level === 4) return row.parent;
    return row.level === 3 ? mkey : null;
}

function subjectOf(mkey: string, index: CtTreeIndex): string | null {
    let at: string | null = mkey;
    while (at) {
        const row = index.rows.get(at);
        if (!row) return null;
        if (row.level === 2 || !row.parent) return at;
        at = row.parent;
    }
    return null;
}

/**
 * The student's own sections against the current picks: what each stored
 * cover still holds (a pick claimed twice stays with the first section), and
 * every pick no section holds placed by UX 11.5 — into the section that holds
 * something from its chapter, else from its subject, else the last one; never
 * nowhere. Questions with no topic that the sections already left out stay
 * out (they were in the picks before: `sections.picks`); newly picked ones go
 * with their parent.
 */
function ownSets(draft: CtDraft, index: CtTreeIndex, P: ReadonlySet<string>): { sets: Set<string>[]; placed: CtPlaced[] } {
    const sections = draft.sections as CtDraftSections;
    const A = atomIndex(index);
    const claimed = new Set<string>();
    const sets = sections.list.map((s) => {
        const out = new Set<string>();
        for (const a of atomsOfIds(s.nodes ?? [], index)) {
            if (!P.has(a) || claimed.has(a)) continue;
            out.add(a);
            claimed.add(a);
        }
        return out;
    });
    for (const set of sets) {
        const before = [...set];
        dropUnwritable(set, index);
        for (const a of before) if (!set.has(a)) claimed.delete(a);
    }
    const before = sections.picks ? atomsOfIds(sections.picks, index) : null;
    const orphans = new Set<string>();
    for (const a of P) {
        if (claimed.has(a)) continue;
        if (!isHidden(a) || (before && !before.has(a))) orphans.add(a);
    }
    const placed: CtPlaced[] = [];
    if (orphans.size === 0) return { sets, placed };
    // Units: the orphans' cover, one per row (a row's ids in two exams move together).
    const units = new Map<string, Set<string>>();
    for (const id of coverOf(orphans, index)) {
        const mkey = index.rowOf.get(id);
        if (!mkey) continue;
        const unit = units.get(mkey) ?? new Set<string>();
        for (const a of A.atomsOf.get(id) ?? []) unit.add(a);
        units.set(mkey, unit);
    }
    for (const [mkey, unit] of units) {
        const alive = sets.map((s, i) => (s.size > 0 ? i : -1)).filter((i) => i >= 0);
        if (alive.length === 0) break;
        let target = -1;
        for (const scope of [chapterOf(mkey, index), subjectOf(mkey, index)]) {
            if (!scope || target >= 0) continue;
            const within = A.rowAtoms.get(scope) ?? [];
            target = alive.find((i) => within.some((a) => sets[i].has(a))) ?? -1;
        }
        if (target < 0) target = alive[alive.length - 1];
        for (const a of unit) sets[target].add(a);
        // Named as the card will show it: with two exams ticked a unit can be one
        // exam's part of a row ("Syllogism", not the whole "Logical Reasoning").
        for (const line of linesOf("", unit, index)) placed.push({ mkey: line.mkey, name: line.name, key: sections.list[target].key });
    }
    // A newly picked parent's no-topic questions join the section that now holds the rest of it (deepest first).
    const hidden = [...orphans]
        .filter((a) => isHidden(a) && !sets.some((s) => s.has(a)))
        .sort((a, b) => (index.nodes.get(b.slice(HIDDEN_ATOM.length))?.level ?? 0) - (index.nodes.get(a.slice(HIDDEN_ATOM.length))?.level ?? 0));
    for (const atom of hidden) {
        const rest = (A.atomsOf.get(atom.slice(HIDDEN_ATOM.length)) ?? []).filter((a) => a !== atom);
        const home = sets.find((s) => s.size > 0 && rest.every((a) => s.has(a)));
        if (home) home.add(atom);
    }
    return { sets, placed };
}

/**
 * What each section holds, with the invariant kept: the app's sections hold
 * their group of the proposal (by key, as before section 11); the student's
 * own hold their `nodes`, cut to the picks, with any pick no section held
 * placed (ownSets).
 */
export function sectionContents(draft: CtDraft, index: CtTreeIndex, offer?: CtSectionsOffer): CtSectionsState {
    const sections = draft.sections;
    if (!sections) return EMPTY_STATE;
    const P = pickAtoms(draft, index);
    let sets: Set<string>[];
    let placed: CtPlaced[] = [];
    if (sections.own) ({ sets, placed } = ownSets(draft, index, P));
    else {
        const groups = (offer ?? sectionsOffer(draft, index)).groups;
        const claimed = new Set<string>();
        sets = sections.list.map((s) => {
            const out = new Set<string>();
            for (const a of atomsOfIds(groups.find((g) => g.key === s.key)?.nodes ?? [], index)) {
                if (P.has(a) && !claimed.has(a)) out.add(a);
                claimed.add(a);
            }
            dropUnwritable(out, index);
            return out;
        });
    }
    const held = new Set<string>();
    const list = sets.map((atoms, i) => {
        for (const a of atoms) held.add(a);
        const key = sections.list[i].key;
        return {
            key,
            cover: coverOf(atoms, index),
            atoms,
            n: atomsN(atoms, index),
            topics: topicCount(atoms),
            lines: linesOf(key, atoms, index),
        };
    });
    let leftOut = 0;
    for (const a of P) if (!held.has(a)) leftOut += atomIndex(index).n.get(a) ?? 0;
    return { list, placed, leftOut };
}

/**
 * The division is the student's own: it is not what the app would propose for
 * these picks (the same groups, in the same order). Drives "Start again with
 * one section per …" and what "New questions" restores.
 */
export function divisionIsOwn(state: CtSectionsState, offer: CtSectionsOffer, index: CtTreeIndex): boolean {
    if (!offer.enabled || offer.over || state.list.length !== offer.groups.length) return true;
    const topicsOf = (atoms: Iterable<string>) => [...atoms].filter((a) => !isHidden(a)).sort().join(",");
    return offer.groups.some((g, i) => topicsOf(atomsOfIds(g.nodes, index)) !== topicsOf(state.list[i].atoms));
}

/** "Move {name} to": every other section by number and name, then "A new section" while there is room. */
export function moveChoices(line: CtSectionLine, sections: { key: string; name: string; held: number }[]): CtMoveChoice[] {
    if (!line.canMove) return [];
    const mine = sections.find((s) => s.key === line.section);
    const out: CtMoveChoice[] = sections
        .map((s, i) => ({ to: s.key, label: SECTION_WORDS.choice(i + 1, s.name) }))
        .filter((c) => c.to !== line.section);
    // Everything a section holds, into a new section, would only move the section to the end: not offered (moveLine refuses it).
    const everything = !!mine && line.n === mine.held;
    if (sections.length < MAX_SECTIONS && !everything) out.push({ to: NEW_SECTION, label: SECTION_WORDS.newSection });
    return out;
}

/** Each line (and part) with its "Move to" choices filled in. */
export function withMoveChoices(lines: CtSectionLine[], sections: { key: string; name: string; held: number }[]): CtSectionLine[] {
    return lines.map((l) => ({ ...l, moveTo: moveChoices(l, sections), parts: withMoveChoices(l.parts, sections) }));
}

// ── Operations (UX 11.3, 11.4) ───────────────────────────────────────────────

/** What an operation did. `sections` is the new value of draft.sections (null = sections off). */
export type CtSectionsOp = {
    ok: boolean;
    sections: CtDraftSections | null;
    /** The stub's sentence, or why it was refused. */
    message: string | null;
    /** Sections are off now ("Everything is in one test again, so sections are off"). */
    off: boolean;
    /** With `off`: the test's size as the cards showed it, which the test keeps (R1, 2026-12-06). */
    n?: number;
    /** Per section key, its count's line for four seconds ("Only 12 questions in this section now — set to 12."). */
    counts: Record<string, string>;
    /** Where focus goes next: the moved line in its new section, or the section moved or made. */
    focus: { section: string | null; line: string | null };
};

const NO_FOCUS = { section: null, line: null };

const refused = (draft: CtDraft, message: string | null = null): CtSectionsOp => ({
    ok: false,
    sections: draft.sections,
    message,
    off: false,
    counts: {},
    focus: NO_FOCUS,
});

/**
 * A section while an operation works on it. `inherit`: the count of a
 * section that was removed into this one (its lines all came here), added to
 * this one's so that merging two sections keeps the test's size.
 */
type Work = { s: CtDraftSection; atoms: Set<string>; was: string; fresh: boolean; inherit: number; gave?: boolean };

/** The sections as the student's own, each with what it holds now (nothing lost: names, counts, clocks). */
function workOf(draft: CtDraft, ctx: CtBuilderContext): Work[] {
    const sections = draft.sections as CtDraftSections;
    const state = sectionContents(draft, ctx.index);
    // The counts the cards show (a stored count can be stale: questions left out
    // since, a floor moved): an operation keeps the test the student sees.
    const groups = state.list.map((x) => ({ key: x.key, name: "", nodes: x.cover, n: x.n }));
    const shown = fittedCounts(
        sections.list.map((s) => s.count),
        sectionSlots(draft, groups, ctx.index),
        limitsOf(ctx.bank),
    );
    return sections.list.map((s, i) => ({
        s: { ...s, nodes: state.list[i].cover, count: shown[i] },
        atoms: new Set(state.list[i].atoms),
        was: (sections.own ? s.nodes ?? [] : state.list[i].cover).join(","),
        fresh: false,
        inherit: 0,
    }));
}

function nextKey(list: { s: CtDraftSection }[], seq: number): { key: string; seq: number } {
    let at = Math.max(1, seq);
    while (list.some((w) => w.s.key === `own-${at}`)) at++;
    return { key: `own-${at}`, seq: at + 1 };
}

const parseLine = (id: string): { key: string; mkey: string } => {
    const at = String(id ?? "").indexOf("|");
    return at < 0 ? { key: "", mkey: "" } : { key: id.slice(0, at), mkey: id.slice(at + 1) };
};

/**
 * What a section gives a new section along with some of what it holds: its
 * share of its own count, in proportion to the questions taken (at least 1,
 * and it keeps at least 1). Taken off its count here, so the test keeps its
 * size — the same rule as merging (UX 12 rule 11: the size never changes
 * because something was moved).
 */
function takeShare(w: Work, taken: readonly string[], index: CtTreeIndex): number {
    const all = atomsN(w.atoms, index);
    const part = atomsN(taken, index);
    if (all <= 0 || part <= 0 || w.s.count <= 1) return 0;
    const share = Math.min(w.s.count - 1, Math.max(1, Math.round((w.s.count * part) / all)));
    w.s = { ...w.s, count: w.s.count - share };
    // What the new section cannot hold comes back here first (finish), not to a card the student did not touch.
    w.gave = true;
    return share;
}

/** What a line holds in its section now. */
function lineAtoms(w: Work, mkey: string, index: CtTreeIndex): string[] {
    return (atomIndex(index).rowAtoms.get(mkey) ?? []).filter((a) => w.atoms.has(a));
}

/**
 * Write the working list back as the student's own sections: canonical
 * covers, names that follow their contents until typed, and counts settled —
 * a section keeps its count when it still fits, else it is set to the most it
 * can be and says so; a section that took in a removed one takes its count
 * too (merging keeps the test's size); a new section starts with the share of the
 * count its sources gave it (takeShare; made from sections it emptied, their
 * counts), or — when they had none to give — one question from the biggest
 * section. The test never goes over the admin's limit.
 */
function finish(
    draft: CtDraft,
    ctx: CtBuilderContext,
    work: Work[],
    extra: Partial<CtDraftSections> = {},
    keepSize = true,
): { sections: CtDraftSections; counts: Record<string, string> } {
    const { index } = ctx;
    const base = draft.sections as CtDraftSections;
    for (const w of work) dropUnwritable(w.atoms, index);
    const picked = pickAtoms(draft, index);
    const list: CtDraftSection[] = work.map((w, i) => {
        const cover = coverOf(w.atoms, index);
        const s: CtDraftSection = { ...w.s, nodes: cover };
        if (!s.nameTouched && (w.fresh || cover.join(",") !== w.was)) {
            const lines = linesOf(s.key, w.atoms, index);
            if (!w.fresh && keepsItsName(s.name, w.was, w.atoms, lines, index, picked)) return s;
            s.name = sectionAutoName(lines, i + 1);
        }
        return s;
    });
    const sections: CtDraftSections = { ...base, ...extra, own: true, picks: coverOf(pickAtoms(draft, index), index), list };
    const counts: Record<string, string> = {};
    const temp = { ...draft, sections };
    const groups = list.map((s) => ({ key: s.key, name: s.name, nodes: s.nodes ?? [], n: atomsN(atomsOfIds(s.nodes, index), index) }));
    const slots = sectionSlots(temp, groups, index);
    const limits = limitsOf(ctx.bank);
    const fresh: number[] = [];
    // The test the student sees before this operation: what every section had,
    // with what moved along with its lines (takeShare, a removed section's count).
    const target = work.reduce((t, w) => t + w.s.count + w.inherit, 0);
    /** Questions a sentence explains the loss of ("Only 12 questions in this section now — set to 12."). */
    let said = 0;
    list.forEach((s, i) => {
        const slot = slots[i];
        if (work[i].fresh) {
            fresh.push(i);
            return;
        }
        const want = s.count + work[i].inherit;
        let count = Math.min(want, Math.max(0, slot.available));
        // Only a count the student had that no longer fits is worth a sentence.
        if (s.count > slot.available && slot.available > 0) {
            counts[s.key] = SECTION_WORDS.countSet(slot.available);
            said += want - count;
        }
        if (count < slot.min) count = Math.min(slot.min, slot.available);
        list[i] = { ...s, count };
    });
    /** The section with the most questions that can give one up (above its floor), else -1. */
    const donor = (skip: number, withFresh = false) => {
        let best = -1;
        list.forEach((s, j) => {
            if (j === skip || (!withFresh && fresh.includes(j)) || s.count <= Math.max(1, slots[j].min)) return;
            if (best < 0 || s.count > list[best].count) best = j;
        });
        return best;
    };
    const grew: number[] = [];
    for (const i of fresh) {
        const slot = slots[i];
        let want = work[i].inherit;
        if (want <= 0) {
            // Its sources had nothing to give (a section of 1): one question from the
            // biggest section instead, so a move never changes the test's size — the
            // mean of the others grew it silently (UX 12 rule 11).
            const j = donor(i);
            if (j >= 0) list[j] = { ...list[j], count: list[j].count - 1 };
            else grew.push(i);
            want = 1;
        }
        const room = limits.max_questions - list.reduce((t, s, j) => t + (j === i ? 0 : s.count), 0);
        const count = Math.max(Math.min(slot.min, slot.available), Math.min(slot.available, want, Math.max(0, room)));
        list[i] = { ...list[i], count: Math.max(0, count) };
    }
    const total = () => list.reduce((t, s) => t + s.count, 0);
    if (keepSize) {
        // Moving, adding, removing and reordering never change the test's size
        // without a word (UX 12 rule 11): a floor that grew (a question always
        // included now lands in another section) is paid for by the biggest
        // sections, and what a new section could not hold (its questions left
        // out) goes back to the sections with room, the most room first.
        let extra = total() - target;
        while (extra > 0) {
            const j = donor(-1, true);
            if (j < 0) break;
            list[j] = { ...list[j], count: list[j].count - 1 };
            extra--;
        }
        let short = target - said - total();
        while (short > 0 && total() < limits.max_questions) {
            // Back to the sections the action took from first (R1, 2026-12-06): a count on a
            // card the student did not touch changes only when they have no room for it.
            let j = -1;
            for (const givers of [true, false]) {
                list.forEach((s, k) => {
                    if (givers && !work[k].gave) return;
                    const room = slots[k].available - s.count;
                    if (room > 0 && !counts[s.key] && (j < 0 || room > slots[j].available - list[j].count)) j = k;
                });
                if (j >= 0) break;
            }
            if (j < 0) break;
            list[j] = { ...list[j], count: list[j].count + 1 };
            short--;
        }
    }
    // Nothing could give the new section its question: the test grew, and says so where it did.
    for (const i of grew) if (list[i].count > 0 && total() > target) counts[list[i].key] = SECTION_WORDS.grew(total());
    // A section never sends fewer than 1 and the test never goes over the admin's
    // limit: what a floor pushed over comes off the biggest sections.
    let over = total() - limits.max_questions;
    while (over > 0) {
        const j = donor(-1, true);
        if (j < 0) break;
        list[j] = { ...list[j], count: list[j].count - 1 };
        over--;
    }
    return { sections, counts };
}

/**
 * The end of every operation: a section left with nothing is removed; one
 * section left (or none) means sections are off.
 */
function commit(
    draft: CtDraft,
    ctx: CtBuilderContext,
    work: Work[],
    extra: Partial<CtDraftSections> = {},
): { sections: CtDraftSections | null; counts: Record<string, string>; removed: number[]; kept: Work[]; n: number } {
    const removed: number[] = [];
    const kept: Work[] = [];
    work.forEach((w, i) => (w.atoms.size > 0 ? kept.push(w) : removed.push(i + 1)));
    // The size the cards showed (workOf's fitted counts, with what moved along): sections off keep it.
    // (An emptied section's count already went to its taker's `inherit`, so only the kept ones count.)
    const n = kept.reduce((t, w) => t + w.s.count + w.inherit, 0);
    if (kept.length <= 1) return { sections: null, counts: {}, removed, kept, n };
    const { sections, counts } = finish(draft, ctx, kept, extra);
    return { sections, counts, removed, kept, n };
}

/** The line of a card that now holds this atom (focus after a move). */
function lineHolding(key: string, atom: string, sections: CtDraftSections | null, ctx: CtBuilderContext): string | null {
    const s = sections?.list.find((x) => x.key === key);
    if (!s) return null;
    const atoms = atomsOfIds(s.nodes ?? [], ctx.index);
    const A = atomIndex(ctx.index);
    return linesOf(key, atoms, ctx.index).find((l) => (A.rowAtoms.get(l.mkey) ?? []).includes(atom))?.id ?? null;
}

/**
 * Move (UX 11.3): a line, at any depth, to another section or to a new one
 * placed last. What it leaves behind is redrawn as what it now is; a section
 * left with nothing is removed ("Section 1 had nothing left and was
 * removed"); one section left switches sections off.
 */
export function moveLine(draft: CtDraft, ctx: CtBuilderContext, lineId: string, to: string): CtSectionsOp {
    if (!draft.sections) return refused(draft);
    const { index } = ctx;
    const work = workOf(draft, ctx);
    const { key, mkey } = parseLine(lineId);
    const from = work.findIndex((w) => w.s.key === key);
    if (from < 0) return refused(draft);
    const atoms = lineAtoms(work[from], mkey, index);
    if (atoms.length === 0 || lockedIn(mkey, work[from].atoms, index)) return refused(draft);
    let seq = draft.sections.seq ?? 1;
    let target: number;
    if (to === NEW_SECTION) {
        if (work.length >= MAX_SECTIONS) return refused(draft, SECTION_WORDS.addLimit);
        if (atomsN(atoms, index) === atomsN(work[from].atoms, index)) return refused(draft);
        const made = nextKey(work, seq);
        seq = made.seq;
        work.push({
            s: { key: made.key, name: "", nameTouched: false, count: 0, minutes: 1, minutesTouched: false, nodes: [] },
            atoms: new Set(),
            was: "",
            fresh: true,
            inherit: 0,
        });
        target = work.length - 1;
        work[target].inherit = takeShare(work[from], atoms, index);
    } else {
        target = work.findIndex((w) => w.s.key === to);
        if (target < 0 || target === from) return refused(draft);
    }
    for (const a of atoms) {
        work[from].atoms.delete(a);
        work[target].atoms.add(a);
    }
    const targetKey = work[target].s.key;
    const emptied = work[from].atoms.size === 0;
    if (emptied) work[target].inherit += work[from].s.count;
    const done = commit(draft, ctx, work, { seq });
    if (!done.sections) return { ok: true, sections: null, message: SECTION_WORDS.off, off: true, n: done.n, counts: {}, focus: NO_FOCUS };
    const position = done.sections.list.findIndex((s) => s.key === targetKey) + 1;
    const name = (index.rows.get(mkey) as CtRow).name;
    return {
        ok: true,
        sections: done.sections,
        message: emptied ? SECTION_WORDS.emptied(from + 1) : SECTION_WORDS.moved(name, position),
        off: false,
        counts: done.counts,
        focus: { section: targetKey, line: lineHolding(targetKey, atoms[0], done.sections, ctx) },
    };
}

/**
 * "Add section" in "New section — what goes in it?" (UX 11.4): the ticked
 * lines (at least one) become a new section, last; at most 8.
 */
export function addSectionFrom(draft: CtDraft, ctx: CtBuilderContext, lineIds: readonly string[]): CtSectionsOp {
    if (!draft.sections) return refused(draft);
    if (draft.sections.list.length >= MAX_SECTIONS) return refused(draft, SECTION_WORDS.addLimit);
    const { index } = ctx;
    const work = workOf(draft, ctx);
    const take = new Set<string>();
    for (const id of lineIds ?? []) {
        const { key, mkey } = parseLine(id);
        const w = work.find((x) => x.s.key === key);
        if (!w || lockedIn(mkey, w.atoms, index)) continue;
        for (const a of lineAtoms(w, mkey, index)) take.add(a);
    }
    if (take.size === 0) return refused(draft, SECTION_WORDS.addNeedsTick);
    let inherit = 0;
    for (const w of work) {
        const mine = [...take].filter((a) => w.atoms.has(a));
        if (mine.length === 0) continue;
        if (mine.length === w.atoms.size) {
            inherit += w.s.count;
            w.atoms.clear();
        } else {
            inherit += takeShare(w, mine, index);
            for (const a of mine) w.atoms.delete(a);
        }
    }
    const made = nextKey(work, draft.sections.seq ?? 1);
    work.push({
        s: { key: made.key, name: "", nameTouched: false, count: 0, minutes: 1, minutesTouched: false, nodes: [] },
        atoms: take,
        was: "",
        fresh: true,
        inherit,
    });
    const done = commit(draft, ctx, work, { seq: made.seq });
    if (!done.sections) return { ok: true, sections: null, message: SECTION_WORDS.off, off: true, n: done.n, counts: {}, focus: NO_FOCUS };
    const message = done.removed.length ? done.removed.map((n) => SECTION_WORDS.emptied(n)).join(". ") : SECTION_WORDS.added(done.sections.list.length);
    return { ok: true, sections: done.sections, message, off: false, counts: done.counts, focus: { section: made.key, line: null } };
}

/**
 * The section a removed section's lines go to by default: the one above it,
 * or the one below for the first (UX 11.4).
 */
export function removeDefault(list: { key: string }[], key: string): string | null {
    const at = list.findIndex((s) => s.key === key);
    if (at < 0 || list.length < 2) return null;
    return list[at > 0 ? at - 1 : at + 1].key;
}

/**
 * "Remove section" (UX 11.4): its lines go to `into` (default: the section
 * above, or below for the first) — "Removed Section 2. Its topics are in
 * Section 1 now"; one section left switches sections off.
 */
export function removeSection(draft: CtDraft, ctx: CtBuilderContext, key: string, into?: string | null): CtSectionsOp {
    if (!draft.sections || draft.sections.list.length < 2) return refused(draft);
    const work = workOf(draft, ctx);
    const at = work.findIndex((w) => w.s.key === key);
    const target = work.findIndex((w) => w.s.key === (into ?? removeDefault(draft.sections!.list, key)));
    if (at < 0 || target < 0 || target === at) return refused(draft);
    for (const a of work[at].atoms) work[target].atoms.add(a);
    work[at].atoms.clear();
    work[target].inherit += work[at].s.count;
    const targetKey = work[target].s.key;
    const done = commit(draft, ctx, work);
    if (!done.sections) return { ok: true, sections: null, message: SECTION_WORDS.off, off: true, n: done.n, counts: {}, focus: NO_FOCUS };
    const position = done.sections.list.findIndex((s) => s.key === targetKey) + 1;
    return {
        ok: true,
        sections: done.sections,
        message: SECTION_WORDS.removed(at + 1, position, done.sections.list[position - 1]?.name ?? ""),
        off: false,
        counts: done.counts,
        focus: { section: targetKey, line: null },
    };
}

/** "Move section up" (-1) / "Move section down" (+1); refused at the ends. Under "One for each section" this is the order they are sat in. */
export function moveSection(draft: CtDraft, ctx: CtBuilderContext, key: string, dir: -1 | 1): CtSectionsOp {
    if (!draft.sections) return refused(draft);
    const work = workOf(draft, ctx);
    const at = work.findIndex((w) => w.s.key === key);
    const to = at + dir;
    if (at < 0 || to < 0 || to >= work.length) return refused(draft);
    [work[at], work[to]] = [work[to], work[at]];
    const done = commit(draft, ctx, work);
    if (!done.sections) return refused(draft);
    return { ok: true, sections: done.sections, message: null, off: false, counts: done.counts, focus: { section: key, line: null } };
}

/** "Start again with one section per subject": the app's division, counts shared out afresh ("Sections are back to one per subject"). */
export function startSectionsAgain(draft: CtDraft, ctx: CtBuilderContext): CtSectionsOp {
    if (!draft.sections) return refused(draft);
    const offer = sectionsOffer(draft, ctx.index);
    if (!offer.enabled || offer.over || !offer.split) return refused(draft);
    // The size the cards show (not a stored count that no longer fits), shared out afresh.
    const total = workOf(draft, ctx).reduce((t, w) => t + w.s.count, 0);
    const built = appSections(draft, ctx, offer, total);
    if (!built) return refused(draft);
    return {
        ok: true,
        sections: { ...built, timing: draft.sections.timing },
        message: SECTION_WORDS.backTo(offer.split),
        off: false,
        counts: {},
        focus: NO_FOCUS,
    };
}

// ── Building (sections switched on) ──────────────────────────────────────────

/** The app's division as sections: one per group, N shared out, the group names. Null when it cannot be made. */
export function appSections(draft: CtDraft, ctx: CtBuilderContext, offer: CtSectionsOffer, n: number): CtDraftSections | null {
    if (!offer.enabled || !offer.split) return null;
    if (offer.over) return ownHalves(draft, ctx, offer, n);
    const slots = sectionSlots(draft, offer.groups, ctx.index);
    const counts = shareOut(n, slots.map((s) => s.available), slots.map((s) => s.min));
    const pace = paceFor(ctx.bank, draft.categories);
    const limits = limitsOf(ctx.bank);
    return {
        split: offer.split,
        timing: "total",
        list: offer.groups.map((g, i) => ({
            key: g.key,
            name: sectionDefaultName(g.name),
            nameTouched: false,
            count: counts[i],
            minutes: suggestedMinutes(counts[i], pace.seconds, limits.max_minutes),
            minutesTouched: false,
        })),
    };
}

/** More than 8 natural groups: two sections of the student's own, shared in order as evenly as can be. */
function ownHalves(draft: CtDraft, ctx: CtBuilderContext, offer: CtSectionsOffer, n: number): CtDraftSections {
    const { index } = ctx;
    const halves = halvesOf(offer.groups).map((half) => atomsOfIds(half.flatMap((g) => g.nodes), index));
    const groups = halves.map((atoms, i) => ({ key: `own-${i + 1}`, name: "", nodes: coverOf(atoms, index), n: atomsN(atoms, index), atoms }));
    const slots = sectionSlots(draft, groups, index);
    const counts = shareOut(n, slots.map((s) => s.available), slots.map((s) => s.min));
    const pace = paceFor(ctx.bank, draft.categories);
    const limits = limitsOf(ctx.bank);
    return {
        split: offer.split as CtSectionKind,
        timing: "total",
        own: true,
        picks: coverOf(pickAtoms(draft, index), index),
        seq: 3,
        list: groups.map((g, i) => ({
            key: g.key,
            name: sectionAutoName(linesOf(g.key, g.atoms, index), i + 1),
            nameTouched: false,
            count: counts[i],
            minutes: suggestedMinutes(counts[i], pace.seconds, limits.max_minutes),
            minutesTouched: false,
            nodes: g.nodes,
        })),
    };
}

// ── When the picks change: the student's own sections (UX 11.5) ─────────────

export type CtOwnReconciled = { sections: CtDraftSections | null; messages: string[] };

/**
 * The picks changed under the student's own sections:
 *   1. what is no longer picked leaves its section; a section left with
 *      nothing is removed ("Section 2 was removed — nothing in it is in your
 *      picks now.");
 *   2. a newly picked topic goes into the section that holds something from
 *      its chapter, else from its subject, else the last section ("Time and
 *      Work was added to Section 2.") — never nowhere;
 *   3. counts are fitted to what each section now holds; clocks follow the
 *      counts the student has not set by hand;
 *   4. one section or none left → sections off ("Sections are off — your
 *      picks changed.").
 */
export function reconcileOwnSections(draft: CtDraft, ctx: CtBuilderContext): CtOwnReconciled {
    const sections = draft.sections as CtDraftSections;
    const state = sectionContents(draft, ctx.index);
    const work: Work[] = sections.list.map((s, i) => ({
        s,
        atoms: new Set(state.list[i].atoms),
        was: (s.nodes ?? []).join(","),
        fresh: false,
        inherit: 0,
    }));
    const gone = work.map((w, i) => (w.atoms.size === 0 ? SECTION_WORDS.gone(i + 1) : null)).filter((m): m is string => !!m);
    const kept = work.filter((w) => w.atoms.size > 0);
    if (kept.length <= 1) return { sections: null, messages: [...gone, SECTION_WORDS.offPicks] };
    // The picks changed: the size follows what each section can hold now (UX 11.5 point 3).
    const { sections: next, counts } = finish(draft, ctx, kept, {}, false);
    const settled = { ...next, own: sections.own };
    if (JSON.stringify(settled) === JSON.stringify(sections)) return { sections, messages: [] };
    // A count that no longer fits says so (UX 11.2), here as a notice: the picks changed on another step.
    const cut = settled.list
        .map((x, i) => (counts[x.key] ? SECTION_WORDS.countSetIn(i + 1, x.count) : null))
        .filter((m): m is string => !!m);
    const added = state.placed
        .map((p) => ({ p, at: kept.findIndex((w) => w.s.key === p.key) }))
        .filter((x) => x.at >= 0)
        .map((x) => SECTION_WORDS.addedTo(x.p.name, x.at + 1));
    return { sections: settled, messages: [...gone, ...added, ...cut] };
}

// ── "New questions" (UX 11.6) ────────────────────────────────────────────────

export type CtSavedSection = { name: string; nodes: string[] | null; count: number; seconds: number | null };

/**
 * A saved test's sections back as the draft's: the app's division when they
 * are exactly what the app would propose for the same picks (by contents, in
 * order), else the student's own — same names, contents, counts and clocks,
 * minus anything that no longer exists. Null when fewer than two sections are
 * left to divide (a test with one section is a test without sections).
 */
export function restoreSections(
    draft: CtDraft,
    ctx: CtBuilderContext,
    saved: CtSavedSection[],
    timing: "total" | "sections",
): CtDraftSections | null {
    const { index } = ctx;
    const P = pickAtoms(draft, index);
    const minutesOf = (s: CtSavedSection) => (timing === "sections" && s.seconds ? Math.max(1, Math.round(s.seconds / 60)) : 1);
    const claimed = new Set<string>();
    const left = saved
        .map((s) => {
            const atoms = new Set<string>();
            for (const a of atomsOfIds(s.nodes ?? [], index)) if (P.has(a) && !claimed.has(a)) atoms.add(a);
            for (const a of atoms) claimed.add(a);
            dropUnwritable(atoms, index);
            return { s, atoms };
        })
        .filter((r) => r.atoms.size > 0 && (r.s.nodes ?? []).length > 0);
    if (left.length < 2) return null;
    const offer = sectionsOffer(draft, index);
    const own = divisionIsOwn({ list: left.map((r) => ({ key: "", cover: [], atoms: r.atoms, n: 0, topics: 0, lines: [] })), placed: [], leftOut: 0 }, offer, index);
    if (!own) {
        return {
            split: offer.split as CtSectionKind,
            timing,
            list: offer.groups.map((g, i) => {
                const s = left[i].s;
                return {
                    key: g.key,
                    name: s.name,
                    nameTouched: sectionDefaultName(g.name) !== s.name,
                    count: s.count,
                    minutes: minutesOf(s),
                    minutesTouched: timing === "sections" && !!s.seconds,
                };
            }),
        };
    }
    const list: CtDraftSection[] = left.map((r, i) => {
        const key = `own-${i + 1}`;
        const auto = sectionAutoName(linesOf(key, r.atoms, index), i + 1);
        return {
            key,
            name: r.s.name,
            nameTouched: r.s.name !== auto,
            count: r.s.count,
            minutes: minutesOf(r.s),
            minutesTouched: timing === "sections" && !!r.s.seconds,
            nodes: coverOf(r.atoms, index),
        };
    });
    return {
        split: (offer.split ?? "subject") as CtSectionKind,
        timing,
        own: true,
        picks: coverOf(P, index),
        seq: list.length + 1,
        list,
    };
}
