/**
 * names.ts — the words the builder writes for the student: short subject
 * names, the test bar's receipt at every moment (docs/custom-tests-ux.md
 * 4.12), auto names (section 7, "Auto names") and the share text.
 *
 * Pure. Every string here is copy-deck wording; change it in the deck first.
 */
import type { CtMode, CtToday } from "./types";
import type { CtSelectionPart } from "./tree";
import { foldText } from "./tree";
import { examLanguage } from "@/lib/examLanguages.js";
import { NBSP, fmtDayMonth, fmtInt, holdPhrase, keepTogether, plural } from "./format";

/**
 * Long official subject names and what the receipt calls them (UX 4.12),
 * matched on how the name STARTS: syllabi spell the same subject several ways
 * ("General Intelligence and Reasoning", "… Reasoning Ability"), and an exact
 * match let the second fall through to the cut ("General Intelligen…").
 */
const SHORT_SUBJECTS: [prefix: string, short: string][] = [
    ["numerical", "Maths"],
    ["reasoning ability", "Reasoning"],
    ["general awareness", "GA"],
    ["english language", "English"],
    ["general intelligence", "Reasoning"],
    ["quantitative aptitude", "Quant"],
];

export const SHORT_NAME_MAX = 18;
export const TEST_NAME_MAX = 80;
/** What the server keeps of a section's name (custom_test__clean_name(…, 40)). */
const SECTION_NAME_MAX = 40; // = setup.ts SECTION_NAME_MAX (setup imports this file)

/** Words a cut must not end on: "Indian History and…" reads as a sentence that stopped. */
const DANGLING = /(?:\s+(?:and|or|of|the|in|on|for|to|with|a|an|&|-|–|—|·|,|\+))+$/i;

/**
 * The longest start of `text` of at most `max` characters (code points, as the
 * database counts) that ends at a word boundary and not on "and", "of", a
 * separator… — never inside a word. A first word longer than `max` is kept
 * whole on screen (a long word is better than half of one); with `hard` (what
 * is stored, where the server's limit is absolute) it is cut at `max`.
 * `ellipsis` adds "…" when anything was cut.
 */
export function cutAtWord(text: string, max: number, ellipsis = false, hard = false): string {
    const clean = String(text ?? "").replace(/\s+/g, " ").trim();
    const chars = Array.from(clean);
    if (chars.length <= max) return clean;
    const window = chars.slice(0, max + 1).join("");
    const space = window.lastIndexOf(" ");
    let head = space > 0 ? window.slice(0, space) : clean.split(" ")[0];
    head = head.replace(DANGLING, "").replace(/[\s·,+:;–—-]+$/, "");
    if (!head) head = clean.split(" ")[0];
    if (hard && Array.from(head).length > max) head = chars.slice(0, max).join("");
    return ellipsis ? `${head}…` : head;
}

/**
 * "Reasoning Ability and Problem Solving" → "Reasoning"; others longer than 18
 * characters are cut at the last whole word that fits, with "…":
 * "Non Verbal Reasoning" → "Non Verbal…". Never mid-word.
 */
export function shortName(name: string): string {
    const clean = String(name ?? "").replace(/\s+/g, " ").trim();
    const folded = foldText(clean);
    const known = SHORT_SUBJECTS.find(([prefix]) => folded === prefix || folded.startsWith(`${prefix} `));
    if (known) return known[1];
    return cutAtWord(clean, SHORT_NAME_MAX, true);
}

/**
 * A section's default name as it will be stored: the subject or chapter name,
 * cut at a word to the server's 40 characters ("General Intelligence and
 * Reasoning Ability" → "General Intelligence and Reasoning"). The server cuts
 * at 40 characters exactly, which made "… Reasoning Abili" in the runner's
 * dialog title.
 */
export function sectionDefaultName(name: string): string {
    return cutAtWord(name, SECTION_NAME_MAX, false, true);
}

/**
 * The exams, as the receipt and names write them: "SSC MTS"; "SSC MTS + CGL"
 * (a word the two share is said once); three or more "SSC MTS + 2 more".
 */
export function categoriesLabel(names: string[]): string {
    const list = names.filter((n) => n && n.trim());
    if (list.length === 0) return "";
    if (list.length === 1) return list[0];
    if (list.length > 2) return `${list[0]} + ${list.length - 1} more`;
    const [first, second] = list;
    const lead = first.split(/\s+/)[0];
    const words = second.split(/\s+/);
    const trimmed = words.length > 1 && words[0].toLowerCase() === lead.toLowerCase() ? words.slice(1).join(" ") : second;
    return `${first} + ${trimmed}`;
}

/** "en" → "English", "ta" → "Tamil" (the site's one language list). An unknown code is shown as it is. */
export function languageLabel(code: string | null | undefined): string {
    if (!code) return "";
    return examLanguage(code)?.label ?? code;
}

/**
 * One phrase per ticked subject for the receipt: the whole subject by its
 * short name; one pick by its own name; several as "Reasoning (3 topics)" —
 * or, when they are all topics of one chapter, by that chapter: "Verbal
 * Reasoning (2 topics)" (a chapter whose every visible topic is ticked but
 * that holds questions under no topic yet stays these topics, not the chapter).
 */
export function receiptParts(parts: CtSelectionPart[]): string[] {
    return parts.map((part) => {
        if (part.full) return shortName(part.name);
        if (part.picks.length === 1) return shortName(part.picks[0].name);
        const noun = part.picks.every((p) => p.level === 3) ? "chapters" : "topics";
        return `${shortName(part.chapter?.name ?? part.name)} (${part.picks.length} ${noun})`;
    });
}

/** "Reasoning (3 topics), Maths" / "…, Maths +3 more". */
function joinParts(parts: string[]): string {
    if (parts.length <= 2) return parts.join(", ");
    return `${parts.slice(0, 2).join(", ")} +${parts.length - 2} more`;
}

// ── The test bar (UX 4.12) ───────────────────────────────────────────────────

export type CtBuilderStep = "exam" | "choose" | "questions" | "setup";

export type CtBarInput = {
    step: CtBuilderStep;
    /** categoriesLabel of the ticked exams. */
    categoryLabel: string;
    /** Bank questions for the ticked exams (the exam step's count). */
    examCount: number;
    /** receiptParts of the ticks; empty = everything. */
    parts: string[];
    /** Can be drawn (UX 4.2). */
    drawable: number;
    filters: number;
    pins: number;
    removed: number;
    /** N. */
    n: number;
    /** Null = no timer. */
    minutes: number | null;
    mode: CtMode;
    /** 0 when the test is not split. */
    sections: number;
    today: CtToday | null;
    maxPerDay: number;
    thin: boolean;
    zero: boolean;
    counting: boolean;
    creating: boolean;
    slow: boolean;
};

export type CtBarAction = "next" | "clear-filters" | "start" | "my-tests" | "retry";

export type CtBar = {
    receipt: string;
    /** Line 2 ("3 new tests left today"); null when there is none. */
    extraLine: string | null;
    /** `thin` is amber; `counting` is the 50 % "counting…" look. */
    tone: "default" | "thin" | "counting";
    primary: { label: string; action: CtBarAction; disabled: boolean; outline: boolean; busy: boolean };
};

const primary = (label: string, action: CtBarAction, extra: Partial<CtBar["primary"]> = {}): CtBar["primary"] => ({
    label,
    action,
    disabled: false,
    outline: false,
    busy: false,
    ...extra,
});

function filtersSuffix(k: number): string {
    return k > 0 ? ` · ${plural(k, "filter", "filters")}` : "";
}

/** The receipt and the primary button for this moment, row by row of the 4.12 table. */
export function testBar(input: CtBarInput): CtBar {
    const bar = (receipt: string, p: CtBar["primary"], extra: Partial<CtBar> = {}): CtBar => ({
        receipt,
        extraLine: null,
        tone: "default",
        primary: p,
        ...extra,
    });

    if (input.creating) {
        return bar("Building your test…", primary("Start test", "start", { disabled: true, busy: true }));
    }
    if (input.slow) {
        return bar("Still loading — your connection seems slow.", primary("Try again", "retry", { outline: true }));
    }

    if (input.step === "exam") {
        if (!input.categoryLabel) {
            return bar("Tick an exam to begin", primary("Choose topics →", "next", { disabled: true }));
        }
        return bar(`${input.categoryLabel} · ${plural(input.examCount, "question", "questions")}`, primary("Choose topics →", "next"));
    }

    if (input.zero) {
        return bar("No questions match these filters", primary("Clear filters", "clear-filters", { outline: true }));
    }

    const counting = (b: CtBar): CtBar =>
        input.counting ? { ...b, receipt: `${b.receipt} · counting…`, tone: "counting" } : b;

    if (input.step === "choose") {
        // The next screen is the test itself, already set up: the receipt above the
        // button says what is carried over, the button only moves on.
        const next = primary("Continue →", "next");
        if (input.thin) {
            const label = input.parts.length ? joinParts(input.parts) : input.categoryLabel;
            return counting(bar(`${label} · only ${plural(input.drawable, "question", "questions")}`, next, { tone: "thin" }));
        }
        // Every number says what it counts (UX 12 rule 5), and the whole exam is
        // called what its row in the tree calls it (rule 2).
        const what = input.parts.length === 0 ? `Everything in ${input.categoryLabel}` : joinParts(input.parts);
        const receipt = `${what} · ${plural(input.drawable, "question", "questions")}`;
        return counting(bar(receipt + filtersSuffix(input.filters), next));
    }

    if (input.step === "questions") {
        const bits = [plural(input.drawable, "question", "questions")];
        if (input.pins) bits.push(`${fmtInt(input.pins)} always included`);
        if (input.removed) bits.push(`${fmtInt(input.removed)} left out`);
        // The list is a side trip from "Your test": every tap on it has already
        // been applied, so the way back is simply "Done".
        return counting(bar(bits.join(" · ") + filtersSuffix(input.filters), primary("Done", "next")));
    }

    // Set up.
    const left = input.today?.left;
    if (left != null && left <= 0) {
        return bar(`You've built ${plural(input.maxPerDay, "test", "tests")} today`, primary("Go to my tests", "my-tests"));
    }
    const time = input.minutes == null ? "No timer" : `${fmtInt(input.minutes)} min`;
    // "25 questions", not "25 of 28": the screen says "of 28 available" beside the number (UX 12 rule 5).
    let receipt = `${plural(input.n, "question", "questions")} · ${time} · ${input.mode === "practice" ? "Practice" : "Exam"} mode`;
    if (input.sections > 0) receipt += ` · ${fmtInt(input.sections)} sections`;
    // A filter the student never set by hand (Quick 10 takes "Not seen before") must still show.
    receipt += filtersSuffix(input.filters);
    const extraLine = left != null && left <= 5 ? `${plural(left, "new test", "new tests")} left today` : null;
    return counting(bar(receipt, primary("Start test", "start"), { extraLine }));
}

// ── Auto names (UX section 7) ────────────────────────────────────────────────

/** At most 80 characters, cut at a word, never ending on a separator. */
export function trimName(name: string, max = TEST_NAME_MAX): string {
    const clean = String(name ?? "").replace(/\s+/g, " ").trim();
    // Characters as the database counts them (code points): an emoji is one,
    // not the two UTF-16 units `.length` counts, and is never cut in half.
    const chars = Array.from(clean);
    if (chars.length <= max) return clean;
    const cut = chars.slice(0, max + 1).join("");
    const space = cut.lastIndexOf(" ");
    const head = space > 0 ? cut.slice(0, space) : chars.slice(0, max).join("");
    return head.replace(/[\s·,+]+$/, "");
}

/**
 * A test's name as a heading or card title shows it: every count kept with its
 * unit ("25 Q", "4 Dec") by a no-break space, so a wrapped name never leaves
 * "Q" alone on a line, and each phrase in `hold` (the test's exam names: "SSC
 * MTS") kept as one word. Display only — the stored name keeps plain spaces.
 */
export function displayName(name: string, hold: readonly string[] = []): string {
    let shown = keepTogether(String(name ?? "").replace(/\s+/g, " ").trim());
    for (const phrase of hold) shown = holdPhrase(shown, phrase);
    // A word keeps the number that follows it ("Paper 1", "Quick 10"): "SSC MTS · Paper / 1 only" read as a broken name.
    shown = shown.replace(/(\p{L}) (\d)/gu, `$1${NBSP}$2`);
    // A "·" ends a line, never starts one: "From Bilal · SSC MTS ·" / "English · 10 Q".
    return shown.split(" · ").join(`${NBSP}· `);
}

/** "Percentage, Ratio" / "Percentage + 2 more": the picks a name carries (a bare "+2" says nothing, UX 12 rule 5). */
function namePicks(parts: CtSelectionPart[]): string {
    const picks = parts.flatMap((part) => (part.full ? [shortName(part.name)] : part.picks.map((p) => shortName(p.name))));
    if (picks.length <= 2) return picks.join(", ");
    return `${picks[0]} + ${picks.length - 1} more`;
}

export type CtAutoNameInput = {
    categoryNames: string[];
    parts: CtSelectionPart[];
    n: number;
    quick: string | null;
    /** For the dated names. */
    now?: number | Date;
};

/**
 * "SSC MTS · Percentage, Ratio · 25 Q", "SSC MTS · Mixed · 25 Q" for
 * everything, "SSC MTS · Quick 10 · 4 Dec" for Quick 10. The server adds
 * " · 2" to a name already used today.
 */
export function autoName(input: CtAutoNameInput): string {
    const cats = categoriesLabel(input.categoryNames);
    if (input.quick === "quick10") return trimName(`${cats} · Quick 10 · ${fmtDayMonth(input.now ?? Date.now())}`);
    const picks = input.parts.length ? namePicks(input.parts) : "Mixed";
    return trimName(`${cats} · ${picks} · ${fmtInt(input.n)} Q`);
}

/** "Mistakes · SSC MTS · Reasoning · 4 Dec" from "SSC MTS · Reasoning · 25 Q". */
export function mistakesName(testName: string, now: number | Date = Date.now()): string {
    const base = String(testName ?? "")
        .replace(/\s*·\s*[\d,]+\s*Q(?=\s*(·|$))/, "")
        .trim();
    return trimName(`Mistakes · ${base} · ${fmtDayMonth(now)}`);
}

/** "5 wrong in SSC MTS · Reasoning · 25 Q (3 Dec)" — the hub's mistakes card. */
export function mistakesCardLine(wrong: number, testName: string, submittedAt: string): string {
    return `${fmtInt(wrong)} wrong in ${testName} (${fmtDayMonth(submittedAt)})`;
}

/**
 * "Picked up where you left off: Reasoning." What was picked, and no number: the bar right under it counts
 * ("Reasoning · 28 questions" on Topics, "25 questions · 25 min" on Your test), and a "25 Q" here — the test's
 * size — read as a second, different count of the same topic.
 */
export function restoredLine(parts: string[], categoryLabel: string): string {
    return `Picked up where you left off: ${parts.length ? joinParts(parts) : categoryLabel}.`;
}

/**
 * "Only 3 of these 25 will be new — your topics hold 28." Said in place of
 * avoidLine when the topics cannot give a whole test of questions the student
 * has not had in this test (lead ruling R4). With sections (`drawable` null)
 * the reason is a section's, not the topics' total: "Only 5 of these 12 will
 * be new." alone.
 */
export function freshLine(fresh: number, n: number, drawable: number | null): string {
    const end = drawable == null ? "." : ` — your topics hold ${fmtInt(drawable)}.`;
    if (fresh <= 0) return n === 1 ? `This question won't be new${end}` : `None of these ${fmtInt(n)} will be new${end}`;
    return `Only ${fmtInt(fresh)} of these ${fmtInt(n)} will be new${end}`;
}

/**
 * "We'll avoid the 25 questions you have had before where we can." Not "last
 * time": `k` holds the questions of every test in the line New questions was
 * built along (CustomTestBuilder's earlierInLine), not only the last one's.
 */
export function avoidLine(k: number): string {
    return `We'll avoid the ${plural(k, "question", "questions")} you have had before where we can.`;
}

/**
 * The text a share carries: "Try this SSC MTS test I made on MockSetu: 25
 * questions, 25 min. {link}". An untimed test leaves the minutes out.
 */
export function shareText(input: { category: string; n: number; minutes: number | null; link: string }): string {
    const size = plural(input.n, "question", "questions");
    const body = input.minutes ? `${size}, ${fmtInt(input.minutes)} min.` : `${size}.`;
    return `Try this ${input.category} test I made on MockSetu: ${body} ${input.link}`;
}
