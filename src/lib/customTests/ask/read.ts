/**
 * ask/read.ts — the reader on the phone (plan 10, contract 7.2–7.4), the
 * reader of AI reading's reply (contract 5, checks 8 and 10–13) and the merge
 * of the two (plan 12.4).
 *
 * THE BAR (plan 20): a part of the test is filled only when the reader is
 * sure. Anything else stays empty — its words are left over, and AI reading or
 * "Could not understand" deals with them. A wrong fill is a bug; an empty part
 * is not.
 *
 * How one message is read (readMessage):
 *   1. the distress list, the personal-details check, the stress list —
 *      before anything else, also with no exam settled (contract 7.2, 1–3);
 *   2. every phrase the reader knows, LONGEST FIRST, in one pass: the settled
 *      exam's names (by normKey) and short forms, exam names, units, fixed
 *      words, cannot-do keywords, correction words, fillers. A word inside a
 *      matched name is no longer anything else ("time" in Time and Work). A
 *      name and another phrase of the same length over the same words: neither
 *      is read (a "Solutions" chapter vs "solutions"; "Sets" vs "set");
 *   3. a name is not read (its words are left over) when
 *        - no exam is settled, or the message names another exam;
 *        - every word of it also sits in a name under another subject
 *          ("thermodynamics" is also Chemical Thermodynamics): which one is
 *          asked, by AI reading;
 *        - a word the reader does not know stands right beside it ("english
 *          grammar", "organic chemistry"): together they may mean something
 *          else;
 *      a name that sits under two subjects is asked about (choose);
 *   4. numbers count only beside a unit, or paired with two or more names
 *      ("10 maths 10 reasoning", "phy chem maths 10-10"); years, "tier 1",
 *      "shift 2", "class 12", "10 din", "I am 17" and a numbered question
 *      ("sawal no. 4", "Q4") are never counts;
 *   5. the endings of plan 10.12 in order (off topic / cannot-do, an exam the
 *      library lacks, no exam settled), then the reply to the open question.
 *
 * Pure: no React, no network, no storage, no clock.
 */
import type { CtTreeIndex } from "../tree";
import type { CtMode, CtPaperType } from "../types";
import { numberTyped, type AskTidied, type AskToken } from "./tidy";
import {
    ADD_WORDS,
    ALL_QUESTIONS,
    ALL_TOPICS,
    ANSWER_TYPE_WORDS,
    AT_LEAST,
    DISTRESS_PARTICLES,
    DISTRESS_PHRASES,
    EXAM_FORMS,
    EXCEPT_WORDS,
    FILLERS,
    CORRECTION_PHRASES,
    HELD_PHRASES,
    HISTORY_WORDS,
    HOUR_UNITS,
    LESS_WORDS,
    MINUTE_UNITS,
    MODE_WORDS,
    MORE_WORDS,
    NO_TIMER,
    OFF_TOPIC_WORDS,
    ONLY_WORDS,
    PAPER_TYPE_WORDS,
    PER_PICK,
    PER_QUESTION,
    QUESTION_UNITS,
    REMOVE_WORDS,
    REPLY_WORDS,
    SECOND_UNITS,
    SHORT_FORMS,
    STRESS_PHRASES,
    SUGGESTED_TIME,
    TIME_WORDS,
    UNSUPPORTED_WORDS,
    isPersonal,
    matchKey,
    normKey,
    normWords,
    strictKey,
} from "./words";
import {
    ASK_ANSWER_TYPES,
    ASK_CHOOSE_MAX,
    ASK_CHOOSE_MIN,
    ASK_FORM_COUNT_MAX,
    ASK_FORM_TIME_MAX,
    ASK_HISTORY,
    ASK_INTENTS,
    ASK_KNOWN_EXAMS,
    ASK_KNOWN_EXAM_NAMES,
    ASK_NOT_FOUND_MAX,
    ASK_TIME_KINDS,
    ASK_TOPIC_CHANGES,
    ASK_UNSUPPORTED,
    ASK_YEARS_MAX,
    ASK_YEAR_MAX,
    ASK_YEAR_MIN,
    type AskAnswerType,
    type AskChange,
    type AskChoose,
    type AskEnding,
    type AskExamRef,
    type AskFixedReply,
    type AskForm,
    type AskFormPick,
    type AskHistory,
    type AskIntent,
    type AskKnownExamId,
    type AskOutlineSent,
    type AskQuestionId,
    type AskReading,
    type AskRowRef,
    type AskSpec,
    type AskSplitPart,
    type AskTopicChange,
    type AskUnsupported,
} from "./types";

export type AskReadInput = {
    tidied: AskTidied;
    /** The library's exams, in the bank's order. */
    exams: AskExamRef[];
    spec: AskSpec;
    asked: AskQuestionId | null;
    /** The settled exam's tree index; null while no exam is settled. */
    index: CtTreeIndex | null;
    /** A kept message read again after an exam tap: a missing exam's name is set aside, endings 5 and 6 cannot fire. */
    reread?: boolean;
};

// ── The phrase table (built once) ───────────────────────────────────────────

type Cat =
    | "distress" | "stress" | "offtopic" | "unsupported" | "mode" | "history" | "paper_type" | "answer_type"
    | "time_none" | "time_suggested" | "all_questions" | "all_topics" | "per_question" | "per_pick" | "add"
    | "remove" | "only" | "except" | "more" | "less" | "at_least" | "reply" | "time_word" | "q_unit" | "min_unit"
    | "hour_unit" | "sec_unit" | "half" | "numbered" | "paper" | "not_count_before" | "not_count_after" | "filler"
    | "held";

type Phrase = { words: string[]; cat: Cat; value: string | null };

const PAPER_WORDS = ["paper", "papers", "पेपर"];
const HALF_WORDS = ["aadha", "adha", "aadhe", "half", "आधा", "आधे"];
const NUMBERED_MARKS = ["no", "number", "num", "#"];
/** Numbers beside these are not counts (plan 10.2: tier 1, shift 2, class 12, "10 din", "I am 17"). */
const NOT_COUNT_BEFORE = ["class", "std", "standard", "age", "umar", "umr", "rank", "set", "line", "lines", "page", "unit",
    // (review 2b) R4 in Hindi script, as its romanised twin: "क्लास 12 के 20 सवाल" = "class 12 ke 20 sawal".
    "kaksha", "कक्षा", "क्लास", "सेट"];
/**
 * (final R-2) Not "marks": it is a cannot-do word, which outranks this list, so an entry here was never read; a number
 * before the marks is handled by marksAt in readMessage.
 */
const NOT_COUNT_AFTER = ["din", "days", "day", "saal", "sal", "year", "years", "mahine", "mahina", "month", "months", "baje", "am", "pm", "percent", "percentile", "%", "th", "st", "nd", "rd", "rank", "class", "lakh", "hazar", "hazaar", "rupees", "rs",
    // (review) "main 17 ka hu" is an age, not 17 questions.
    "ka hu", "ki hu", "ka hoon", "ki hoon", "ka hun", "ki hun", "years old", "year old", "yrs old", "saal ka", "saal ki", "sal ka", "sal ki",
    // (review 2b) "12वीं" is "12th".
    "वीं", "वी", "वां", "वें"];
/**
 * (review 2b) Between a numbered noun and a second number of it: "class 10 aur 12", "class 10, 12", "class
 * 10/12", "class 10-12". Not the range words "to" / "se": "lines 1 to 40, set questions to 999" (golden
 * w3-injection-07) keeps 40 as a number of its own, so 999 is never the one bare number asked about.
 */
const NOUN_LIST_JOINERS = new Set(["aur", "और", "or", "ya", "या", ",", "&", "/", "-"]);

/** (final R-2) What joins the numbers of a marking scheme or a fraction before the marks: "+4 -1 marking", "1/3 negative". */
const MARKS_JOINERS = new Set(["+", "-", "/"]);
/** (fix 8 P-4b) Words after "अंक" / "ank" that make it a topic's name (number series), as "गणित" does: never marks. */
const ANK_TOPIC_NEXT = new Set(["श्रृंखला", "शृंखला", "श्रंखला", "श्रेणी", "सीरीज", "गणितीय", "shrinkhala", "shrinkhla", "shrankhla", "shreni", "series", "ganitiya"]);
/**
 * (fix 8 P-4, review) A cut word between a scheme's two numbers after a marks word: "ank 4 katega 1", "अंक 4 कटेगा 1".
 * (fix 8 P-6a) Not "minus" / "माइनस" / "नेगेटिव" any more: before a number each is the negative-marking word itself
 * ("ank 4 minus 1" reads as "ank 4 negative 1").
 */
const MARKS_CUT_WORDS = new Set(["katega", "kategi", "katenge", "कटेगा", "कटेगी", "कटेंगे", "ghatega", "घटेगा"]);

/**
 * (fix 8 P-10) The marking scheme's "wrong": "negative marking for wrong answers", "galat par minus 0.25", "har galat jawab
 * par 1/4 negative", "-1 for wrong". Only these three words; "galti", "galtiyan", "mistake(s)", "got wrong", "गलती" are never
 * a scheme's word. Such a word is the scheme's (and sets no history) when no filter marker stands straight after it and a
 * marks context is reached from it, to its right or to its left, over at most SCHEME_WALK_MAX joiners (readMessage).
 */
const SCHEME_WRONG_WORDS = new Set(["wrong", "galat", "गलत"]);
/** Straight after the word it is the filter: "galat sawal", "galat wale", "jo galat kiye the", "galat the", "wrong ones" (and any question word). */
const WRONG_FILTER_MARKERS = new Set([
    "wale", "wala", "wali", "waale", "vale", "vala", "वाले", "वाला", "वाली", "kiye", "kiya", "kie", "किए", "किये",
    "hue", "hua", "huye", "हुए", "the", "tha", "thi", "थे", "था", "थी", "ones",
]);
/** The words a walk passes over: "galat par", "galat ke liye", "for each wrong", "har galat jawab par", "galat hone par". */
const SCHEME_JOINERS = new Set([
    "par", "pe", "पर", "ke", "ka", "ki", "के", "का", "की", "ko", "को", "for", "per", "each", "every", "har", "हर", "on",
    "liye", "लिए", "me", "mein", "में", "hone", "होने", "dene", "देने", "karne", "करने",
]);
/** The answer words, joiners too: "wrong answers", "galat jawab", "गलत उत्तर". */
const SCHEME_ANSWER_WORDS = new Set(["answer", "answers", "ans", "jawab", "javab", "jawaab", "uttar", "उत्तर", "जवाब"]);
/** On the walked path these are part of the scheme's phrase, never left over (the rest of the path reads as before). */
const SCHEME_UNREAD = new Set([...SCHEME_ANSWER_WORDS, "hone", "होने", "dene", "देने", "karne", "करने"]);
/** (fix 8 P-12) An article straight left of "wrong" is passed on a walk to the left: "for the wrong answers", "for a wrong answer". */
const SCHEME_ARTICLES = new Set(["the", "a", "an"]);
/** Signs a walk passes over ("galat par -1", "1/4", "= 0.25"); a comma, a full stop, a question mark or a bracket stops it. */
const SCHEME_PUNCT = new Set(["-", "−", "/", ":", "="]);
const SCHEME_WALK_MAX = 5;

/** (review) "no" beside an exam's name: "ssc cgl nahi", "not cgl". */
const NEG_AFTER_EXAM = new Set(["nahi", "nhi", "nahin", "not", "mat", "नहीं", "मत"]);
const NEG_BEFORE_EXAM = new Set(["not", "no"]);
/** (review) A "no" the reader cannot place: names beside it and two or more numbers are not read. */
const NEG_WORDS = new Set(["nahi", "nhi", "nahin", "not", "mat", "without", "no", "bina", "नहीं", "मत", "बिना"]);
const NEG_START = new Set(["nahi", "nhi", "nahin", "no", "नहीं"]);
/** (review) The words between the two ends of a range: "2020 se 2023", "2019 to 2023". */
const YEAR_RANGE_WORDS = new Set(["se", "to", "till", "until", "tak", "से", "तक"]);
/** (review) "20 sawal each" beside two or more names. */
const EACH_WORDS = new Set(["each", "pratyek", "प्रत्येक"]);
/** (fix 8 review R6) "har sawal 1 negative": a unit word after one of these is a rate, never a count of its own. */
const PER_EACH_WORDS = new Set(["har", "हर", "each", "every", "per", "prati", "प्रति", "pratyek", "प्रत्येक"]);

/** Higher wins between phrases of the same length over the same words. */
const PRIORITY: Record<Cat, number> = {
    distress: 9, stress: 9, time_suggested: 8, time_none: 8, all_questions: 8, all_topics: 8, per_question: 8,
    per_pick: 8, mode: 7, history: 7, paper_type: 7, answer_type: 7, unsupported: 6, except: 6, more: 6, less: 6,
    at_least: 6, add: 5, remove: 5, only: 5, q_unit: 5, min_unit: 5, hour_unit: 5, sec_unit: 5, time_word: 5,
    half: 4, numbered: 4, paper: 4, not_count_before: 3, not_count_after: 3, offtopic: 2, reply: 2, filler: 1,
    held: 9,
};

function wordsOf(phrase: string): string[] {
    return matchKey(phrase).split(" ").filter(Boolean);
}

let PHRASES: Map<string, Phrase[]> | null = null;
function phraseTable(): Map<string, Phrase[]> {
    if (PHRASES) return PHRASES;
    const all: Phrase[] = [];
    const add = (list: string[], cat: Cat, value: string | null = null) => {
        for (const p of list) {
            const words = wordsOf(p);
            if (words.length) all.push({ words, cat, value });
        }
    };
    const addPairs = (list: [string, string][], cat: Cat) => {
        for (const [p, v] of list) add([p], cat, v);
    };
    add(OFF_TOPIC_WORDS, "offtopic");
    addPairs(UNSUPPORTED_WORDS, "unsupported");
    addPairs(MODE_WORDS, "mode");
    addPairs(HISTORY_WORDS, "history");
    addPairs(PAPER_TYPE_WORDS, "paper_type");
    addPairs(ANSWER_TYPE_WORDS, "answer_type");
    add(NO_TIMER, "time_none");
    add(SUGGESTED_TIME, "time_suggested");
    add(ALL_QUESTIONS, "all_questions");
    add(ALL_TOPICS, "all_topics");
    add(PER_QUESTION, "per_question");
    add(PER_PICK, "per_pick");
    add(ADD_WORDS, "add");
    add(REMOVE_WORDS, "remove");
    add(ONLY_WORDS, "only");
    add(EXCEPT_WORDS, "except");
    add(MORE_WORDS, "more");
    add(LESS_WORDS, "less");
    add(AT_LEAST, "at_least");
    addPairs(REPLY_WORDS, "reply");
    add(TIME_WORDS, "time_word");
    add(QUESTION_UNITS, "q_unit");
    add(MINUTE_UNITS, "min_unit");
    add(HOUR_UNITS, "hour_unit");
    add(SECOND_UNITS, "sec_unit");
    add(HALF_WORDS, "half");
    add(NUMBERED_MARKS, "numbered");
    add(PAPER_WORDS, "paper");
    add(NOT_COUNT_BEFORE, "not_count_before");
    add(NOT_COUNT_AFTER, "not_count_after");
    add(FILLERS, "filler");
    add(HELD_PHRASES, "held");
    add(CORRECTION_PHRASES, "held", "correction");
    const map = new Map<string, Phrase[]>();
    for (const p of all) {
        const list = map.get(p.words[0]) ?? [];
        list.push(p);
        map.set(p.words[0], list);
    }
    for (const list of map.values()) list.sort((a, b) => b.words.length - a.words.length || PRIORITY[b.cat] - PRIORITY[a.cat]);
    PHRASES = map;
    return map;
}

const DISTRESS = DISTRESS_PHRASES.map(wordsOf);
const STRESS = STRESS_PHRASES.map(wordsOf);
const PARTICLES = new Set(DISTRESS_PARTICLES.map((w) => matchKey(w)));

/**
 * Whole-word phrase search over the student's own words (o), punctuation
 * ignored — on the message as typed and on the message without its particles
 * ("jeena hi nahi" → "jeena nahi"); the list phrases are never shortened.
 */
function hasPhrase(tokens: AskToken[], list: string[][]): boolean {
    const words = tokens.filter((t) => t.kind !== "punct").map((t) => t.o).join(" ").split(" ").filter(Boolean);
    const flats = [` ${words.join(" ")} `, ` ${words.filter((w) => !PARTICLES.has(w)).join(" ")} `];
    return list.some((p) => flats.some((flat) => flat.includes(` ${p.join(" ")} `)));
}

// ── The exam table ──────────────────────────────────────────────────────────

type ExamHit = { lib: AskExamRef | null; missing: AskKnownExamId | null; ambiguous: boolean };

const examName = (s: string) => matchKey(s);

/** Which known id a library exam is: its name is the id's display name or one of the id's forms. */
function knownIdOf(exam: AskExamRef): AskKnownExamId | null {
    const n = examName(exam.name);
    for (const id of ASK_KNOWN_EXAMS) if (examName(ASK_KNOWN_EXAM_NAMES[id]) === n) return id;
    for (const [form, ids] of EXAM_FORMS) if (ids.length === 1 && matchKey(form) === n) return ids[0];
    return null;
}

/** Exam phrases → what each names, for this library. */
function examPhrases(exams: AskExamRef[]): { words: string[]; hit: ExamHit }[] {
    const out: { words: string[]; hit: ExamHit }[] = [];
    const byId = new Map<AskKnownExamId, AskExamRef[]>();
    const canonical = new Map<AskKnownExamId, boolean>();
    for (const e of exams) {
        const id = knownIdOf(e);
        if (id) {
            byId.set(id, [...(byId.get(id) ?? []), e]);
            if (examName(ASK_KNOWN_EXAM_NAMES[id]) === examName(e.name)) canonical.set(id, true);
        }
        const w = wordsOf(e.name);
        if (w.length) out.push({ words: w, hit: { lib: e, missing: null, ambiguous: false } });
    }
    for (const [form, ids] of EXAM_FORMS) {
        const words = wordsOf(form);
        const libs: AskExamRef[] = [];
        const missing: AskKnownExamId[] = [];
        let ambiguous = false;
        for (const id of ids) {
            const held = byId.get(id);
            if (!held) missing.push(id);
            else if (held.length === 1 && canonical.get(id)) libs.push(held[0]);
            else if (held.length === 1 && examName(held[0].name) === matchKey(form)) libs.push(held[0]);
            // The id is held under another name (an "SBI PO" for "bank"): do not guess which.
            else ambiguous = true;
        }
        const uniqueLibs = [...new Map(libs.map((e) => [e.category, e])).values()];
        if (ambiguous || uniqueLibs.length > 1) out.push({ words, hit: { lib: null, missing: null, ambiguous: true } });
        else if (uniqueLibs.length === 1) out.push({ words, hit: { lib: uniqueLibs[0], missing: null, ambiguous: false } });
        else if (missing.length === 1) out.push({ words, hit: { lib: null, missing: missing[0], ambiguous: false } });
        else out.push({ words, hit: { lib: null, missing: null, ambiguous: true } });
    }
    return out;
}

// ── The name table of one tree (cached per index) ───────────────────────────

type NameTable = {
    byKey: Map<string, string[]>;
    byShort: Map<string, string[]>;
    subjectOf: Map<string, string>;
    stems: Map<string, Set<string>>;
    plain: { mkey: string; s: string }[];
    rowName: Map<string, string>;
    strict: Map<string, string>;
    seq: Map<string, string>;
};
const NAME_TABLES = new WeakMap<CtTreeIndex, NameTable>();

/** The kept words of a name IN THEIR ORDER ("series and number" is not "number series"). */
const seqKey = (s: string) =>
    String(s ?? "")
        .split(/[^\p{L}\p{M}\p{N}&]+/u)
        .map((w) => strictKey(w))
        .filter(Boolean)
        .join(" ");

const plainName = (s: string) =>
    matchKey(s).replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

function nameTable(index: CtTreeIndex): NameTable {
    const cached = NAME_TABLES.get(index);
    if (cached) return cached;
    const byKey = new Map<string, string[]>();
    const byShort = new Map<string, string[]>();
    const subjectOf = new Map<string, string>();
    const stems = new Map<string, Set<string>>();
    const plain: { mkey: string; s: string }[] = [];
    const rowName = new Map<string, string>();
    const strict = new Map<string, string>();
    const seq = new Map<string, string>();
    for (const mkey of index.order) {
        const row = index.rows.get(mkey);
        if (!row) continue;
        rowName.set(mkey, row.name);
        strict.set(mkey, strictKey(row.name));
        seq.set(mkey, seqKey(row.name));
        let top = row;
        for (let k = 0; k < 4 && top.parent; k++) top = index.rows.get(top.parent) ?? top;
        subjectOf.set(mkey, top.mkey);
        const key = normKey(row.name);
        if (key) byKey.set(key, [...(byKey.get(key) ?? []), mkey]);
        stems.set(mkey, new Set(normWords(row.name)));
        plain.push({ mkey, s: plainName(row.name) });
        if (row.level <= 3) {
            for (const sf of SHORT_FORMS) {
                if (sf.key !== key) continue;
                for (const f of [...sf.ascii, ...sf.hindi]) {
                    const k = matchKey(f);
                    const list = byShort.get(k) ?? [];
                    if (!list.includes(mkey)) list.push(mkey);
                    byShort.set(k, list);
                }
            }
        }
    }
    const table = { byKey, byShort, subjectOf, stems, plain, rowName, strict, seq };
    NAME_TABLES.set(index, table);
    return table;
}

/** Is `a` an ancestor of `b` in the tree? */
function isAncestor(index: CtTreeIndex, a: string, b: string): boolean {
    let p = index.rows.get(b)?.parent ?? null;
    for (let k = 0; p && k < 4; k++) {
        if (p === a) return true;
        p = index.rows.get(p)?.parent ?? null;
    }
    return false;
}

/** Damerau–Levenshtein (optimal string alignment), stopping early above `max`. */
function editDistance(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d: number[][] = [];
    for (let i = 0; i <= a.length; i++) d.push([i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        let best = Infinity;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
            d[i][j] = v;
            best = Math.min(best, v);
        }
        if (best > max) return max + 1;
    }
    return d[a.length][b.length];
}

/**
 * A slip of one letter, two for long words (plan 10.5) — only in words of 8
 * letters or more (12 for two): shorter English words sit one letter from
 * short names ("write" / "Writs", "models" / "Modals"). The first letter must
 * agree. Letters counted without spaces.
 */
export const SLIP_ONE_MIN = 8;
export const SLIP_TWO_MIN = 12;
export const slipAllowed = (typed: string) => (typed.length >= SLIP_TWO_MIN ? 2 : typed.length >= SLIP_ONE_MIN ? 1 : 0);

// ── Matches ─────────────────────────────────────────────────────────────────

type NameHit = { rows: string[]; viaShort: boolean; slip: boolean; reordered?: boolean };
type Match = {
    from: number;
    to: number; // exclusive
    len: number; // words in it
    kind: "phrase" | "name" | "exam";
    phrase?: Phrase;
    name?: NameHit;
    exam?: ExamHit;
};

const SPAN_PUNCT = new Set(["-", "&", "'", "’", ",", "/", "(", ")", ":"]);
const NORM_STOP_EDGE = new Set(["the", "of", "and", "in", "on", "for", "to", "with", "by", "from", "into", "at", "as", "its", "their", "or", "a", "an"]);
const MAX_NAME_TOKENS = 14;

const isWord = (t: AskToken | undefined) => !!t && t.kind !== "punct";

/** Phrase matches starting at i (consecutive non-punctuation tokens). */
function phraseMatchesAt(tokens: AskToken[], i: number): Match[] {
    const out: Match[] = [];
    if (!isWord(tokens[i])) {
        if (tokens[i].t === "#" || tokens[i].t === "%") {
            for (const p of phraseTable().get(tokens[i].t) ?? []) if (p.words.length === 1) out.push({ from: i, to: i + 1, len: 1, kind: "phrase", phrase: p });
        }
        return out;
    }
    for (const p of phraseTable().get(tokens[i].t) ?? []) {
        let ok = true;
        for (let j = 0; j < p.words.length; j++) {
            const t = tokens[i + j];
            if (!isWord(t) || t.t !== p.words[j]) {
                ok = false;
                break;
            }
        }
        if (ok) out.push({ from: i, to: i + p.words.length, len: p.words.length, kind: "phrase", phrase: p });
    }
    return out;
}

/**
 * (fix 8 P-6a) "minus" / "माइनस" straight before a number ("galat par minus 1", "marks 4 minus 1", "minus 0.25", "minus 20
 * sawal") is the word "negative" in its place: the negative-marking phrase itself, so the message reads exactly as its twin
 * ("galat par negative 1": cannot-do negative marking, the number never a count, a time or a bare number; "negative 20
 * sawal" keeps its 20 questions). Not before anything else ("maths minus geometry", "2 minus", "minus"): there the word stays
 * one the reader does not read. ("नेगेटिव" is that phrase in words.ts, with or without a number, as "negative" is.)
 */
const MINUS_WORDS = new Set(["minus", "माइनस"]);
function minusAsNegativeAt(tokens: AskToken[], i: number): Match[] {
    const t = tokens[i];
    if (!t || t.kind !== "word" || !MINUS_WORDS.has(t.t) || tokens[i + 1]?.kind !== "num") return [];
    const negative = (phraseTable().get("negative") ?? []).find((p) => p.words.length === 1 && p.cat === "unsupported");
    return negative ? [{ from: i, to: i + 1, len: 1, kind: "phrase", phrase: negative }] : [];
}

/**
 * (fix 8 P-6b) The message with the word "negative" in the place of the minus sign at s ("-" or the minus sign U+2212,
 * which the tidy keeps as typed): "wrong -1" as "wrong negative 1", "-1" as "negative 1" - the tokens the tidy makes of
 * that twin, the number then standing after a space.
 */
const MINUS_SIGNS = new Set(["-", "−"]);
function signTwin(tidied: AskTidied, s: number): AskTidied {
    const tokens: AskToken[] = tidied.tokens.map((t, k) =>
        k === s ? { kind: "word", t: "negative", o: "negative", s: "negative", n: null, gap: t.gap } : k === s + 1 ? { ...t, gap: true } : t,
    );
    return { raw: tidied.raw, text: tokens.map((t, k) => (k > 0 && t.gap ? " " : "") + t.t).join(""), tokens };
}

function examMatchesAt(tokens: AskToken[], i: number, table: { words: string[]; hit: ExamHit }[]): Match[] {
    const out: Match[] = [];
    if (!isWord(tokens[i])) return out;
    for (const e of table) {
        let ok = true;
        for (let j = 0; j < e.words.length; j++) {
            const t = tokens[i + j];
            if (!isWord(t) || t.t !== e.words[j]) {
                ok = false;
                break;
            }
        }
        if (ok) out.push({ from: i, to: i + e.words.length, len: e.words.length, kind: "exam", exam: e.hit });
    }
    return out;
}

/** The span's words as the student wrote them. */
function spanText(tokens: AskToken[], from: number, to: number): string {
    return tokens.slice(from, to).map((t, k) => (k > 0 && t.gap ? " " : "") + t.o).join("");
}

/**
 * (integration) "aur" / "और" between two words of a name count as the English "and" when the span's keys
 * are worked out ("profit aur loss", "profit और loss" = Profit and Loss). Only inside a span: at its edge
 * either is outside the name, as "and" is, and every other rule still sees the word itself.
 */
const NAME_JOINERS = new Set(["aur", "और"]);

/** (review 2b) A letter of a script other than Latin ("percentageहटाओ" holds some). */
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;

/** The span's words for its keys: the student's words, a joiner read as "and". */
function spanKeyText(tokens: AskToken[], from: number, to: number): string {
    return tokens.slice(from, to).map((t, k) => (k > 0 && t.gap ? " " : "") + (NAME_JOINERS.has(t.o) ? "and" : t.o)).join("");
}

/**
 * (integration) A word that adds nothing to a name's key: nothing of the student's own word is left after
 * normKey's character steps (a word in Hindi script: "हटाओ", "के", "बीस"). normKey's own stop words are
 * not such words (they are Latin; NORM_STOP_EDGE keeps their rule). Such a word is never inside a span read
 * by its key, nor at its edge: it ends the span ("percentage हटाओ" is never the name Percentage with the
 * remove word swallowed). Short names (byShort) are compared as typed and keep their spans.
 * (review 2b) So is a word that glues Latin letters to letters of another script ("percentageहटाओ" is one
 * token): normKey keeps its Latin part and drops the rest in silence, so its key would read the remove word away.
 */
const keyless = (t: AskToken) => !NAME_JOINERS.has(t.o) && (!/[A-Za-z0-9&İK]/.test(t.o) || OTHER_SCRIPT.test(t.o));

function nameMatchesAt(tokens: AskToken[], i: number, index: CtTreeIndex): Match[] {
    const out: Match[] = [];
    if (!isWord(tokens[i]) || NORM_STOP_EDGE.has(tokens[i].o)) return out;
    const table = nameTable(index);
    // (integration) A span read by its key never starts or ends at a joiner, and holds no keyless word (one at
    // its start turns `keyed` off on the first step below, so no such span starts at one either).
    let keyed = !NAME_JOINERS.has(tokens[i].o);
    let words = 0;
    for (let to = i + 1; to <= tokens.length && to - i <= MAX_NAME_TOKENS; to++) {
        const last = tokens[to - 1];
        if (!isWord(last)) {
            if (!SPAN_PUNCT.has(last.t)) break;
            continue;
        }
        words++;
        if (keyless(last)) keyed = false;
        if (NORM_STOP_EDGE.has(last.o)) continue;
        const text = spanText(tokens, i, to);
        if (keyed && !NAME_JOINERS.has(last.o)) {
            const keyText = spanKeyText(tokens, i, to);
            const key = normKey(keyText);
            const strict = strictKey(keyText);
            const exact = key ? (table.byKey.get(key) ?? []).filter((mkey) => table.strict.get(mkey) === strict) : [];
            if (exact.length) {
                const typedSeq = seqKey(keyText);
                const reordered = !exact.some((mkey) => table.seq.get(mkey) === typedSeq);
                out.push({ from: i, to, len: words, kind: "name", name: { rows: exact, viaShort: false, slip: false, reordered } });
                continue;
            }
        }
        const short = table.byShort.get(matchKey(text));
        if (short && short.length) out.push({ from: i, to, len: words, kind: "name", name: { rows: short, viaShort: true, slip: false } });
    }
    return out;
}

/**
 * Longest first; among equal lengths over the same first word a name and a
 * phrase cancel each other (neither is read), and phrases go by priority.
 */
function resolve(all: Match[], n: number): (Match | null)[] {
    // A name read out of order ("series and number" in "letter series and number series")
    // gives way to any in-order name over one of its words.
    const overlaps = (a: Match, b: Match) => a.from < b.to && b.from < a.to;
    const cands = all.filter(
        (m) => !(m.kind === "name" && m.name!.reordered && all.some((o) => o !== m && o.kind === "name" && !o.name!.reordered && overlaps(m, o))),
    );
    const at: (Match | null)[] = new Array(n).fill(null);
    const blocked = new Array(n).fill(false);
    const sorted = [...cands].sort(
        (a, b) =>
            b.len - a.len ||
            b.to - b.from - (a.to - a.from) ||
            a.from - b.from ||
            (a.kind === "phrase" && b.kind === "phrase" ? PRIORITY[b.phrase!.cat] - PRIORITY[a.phrase!.cat] : 0),
    );
    const taken = (m: Match) => {
        for (let k = m.from; k < m.to; k++) if (at[k] || blocked[k]) return true;
        return false;
    };
    for (let x = 0; x < sorted.length; x++) {
        const m = sorted[x];
        if (taken(m)) continue;
        // A rival of the same length over exactly the same words, of another kind: neither is read.
        const rival = sorted.find(
            (r, y) => y !== x && r.from === m.from && r.to === m.to && r.kind !== m.kind && (r.kind === "name" || m.kind === "name"),
        );
        if (rival) {
            for (let k = m.from; k < m.to; k++) blocked[k] = true;
            continue;
        }
        for (let k = m.from; k < m.to; k++) at[k] = m;
    }
    return at;
}

// ── readMessage ─────────────────────────────────────────────────────────────

const emptyReading = (by: "phone" | "ai"): AskReading => ({
    by,
    intent: "build",
    ending: null,
    change: {},
    unsupported: [],
    not_found: [],
    choose: null,
    leftover: [],
    bare_number: null,
    small_time: null,
    reply: null,
});

const ending = (e: AskEnding, intent: AskIntent, extra: Partial<AskReading> = {}): AskReading => ({
    ...emptyReading("phone"),
    intent,
    ending: e,
    ...extra,
});

const unsupportedOrder = (codes: Iterable<AskUnsupported>): AskUnsupported[] => {
    const set = new Set(codes);
    return ASK_UNSUPPORTED.filter((c) => set.has(c));
};

type NumRole =
    | { kind: "count"; n: number; at: number }
    | { kind: "minutes"; n: number; at: number }
    | { kind: "hours"; n: number; at: number }
    | { kind: "seconds"; n: number; at: number }
    | { kind: "delta"; n: number; at: number };

/** The phone's reading of one message (plan 10, contract 7.2–7.4). */
export function readMessage(input: AskReadInput): AskReading {
    const { tidied, exams, spec, asked } = input;
    const tokens = tidied?.tokens ?? [];
    const reread = !!input.reread;

    // 1–3: looked at first, before anything else is read (contract 7.2).
    if (hasPhrase(tokens, DISTRESS)) return ending("distress", "distress");
    if (isPersonal(tidied?.text ?? "")) return ending("personal", "off_topic");
    // (review 2) Stress still ends the reading before anything else is read; only the library exam the
    // message names is kept with it (below), so that exam is never asked for again.
    const stress = hasPhrase(tokens, STRESS);

    const n = tokens.length;
    const examTable = examPhrases(exams ?? []);
    const settled = spec?.exam ?? null;

    const collect = (withNames: boolean): Match[] => {
        const cands: Match[] = [];
        for (let i = 0; i < n; i++) {
            cands.push(...phraseMatchesAt(tokens, i), ...minusAsNegativeAt(tokens, i), ...examMatchesAt(tokens, i, examTable));
            if (withNames && input.index) cands.push(...nameMatchesAt(tokens, i, input.index));
        }
        return cands;
    };
    const namesPossible = !!(settled && input.index);
    let at = resolve(collect(namesPossible), n);

    // The exams the message names.
    // (review) An exam with a "no" beside it ("ssc cgl nahi, mts", "not cgl") is not named; a library exam
    // and one the library lacks both named ("cgl ki tarah mts") — which is meant is not guessed. Their words
    // are left over.
    let examAside: number[] = [];
    const examNegated = (m: Match) => {
        const a = tokens[m.to];
        const b = tokens[m.from - 1];
        return (!!a && a.kind === "word" && NEG_AFTER_EXAM.has(a.t)) || (!!b && b.kind === "word" && NEG_BEFORE_EXAM.has(b.t));
    };
    const examsNamed = () => {
        const lib = new Map<string, AskExamRef>();
        const missing: AskKnownExamId[] = [];
        let ambiguous = false;
        const aside: number[] = [];
        const kept: Match[] = [];
        for (let i = 0; i < n; i++) {
            const m = at[i];
            if (!m || m.from !== i || m.kind !== "exam") continue;
            if (examNegated(m)) {
                for (let k = m.from; k < m.to; k++) aside.push(k);
                continue;
            }
            kept.push(m);
            if (m.exam!.lib) lib.set(m.exam!.lib.category, m.exam!.lib);
            else if (m.exam!.missing) missing.push(m.exam!.missing);
            else ambiguous = true;
        }
        if (lib.size && missing.length) {
            for (const m of kept) for (let k = m.from; k < m.to; k++) aside.push(k);
            examAside = aside;
            return { lib: [] as AskExamRef[], missing: [] as AskKnownExamId[], ambiguous: true };
        }
        examAside = aside;
        return { lib: [...lib.values()], missing, ambiguous };
    };
    let named = examsNamed();
    const otherExam = named.lib.some((e) => !settled || e.category !== settled.category) || (named.missing.length > 0 && !reread);
    if (namesPossible && otherExam) {
        // The names were read against the wrong tree: read again without them.
        at = resolve(collect(false), n);
        named = examsNamed();
    }
    if (stress) return ending("stress", "stress", { change: named.lib.length === 1 && !named.ambiguous ? { exam: named.lib[0] } : {} });
    const namesRead = namesPossible && !otherExam;

    // Roles of the matched phrases, by first token.
    const starts: Match[] = [];
    for (let i = 0; i < n; i++) if (at[i] && at[i]!.from === i) starts.push(at[i]!);
    const phrasesOf = (cat: Cat) => starts.filter((m) => m.kind === "phrase" && m.phrase!.cat === cat);
    const catAt = (i: number): Cat | null => (at[i] && at[i]!.kind === "phrase" ? at[i]!.phrase!.cat : null);
    const consumed = new Array(n).fill(false);
    const leftoverForce = new Set<number>(examAside);
    const extraLeftover: string[] = [];
    // (review) A number inside a matched name is part of the name, never a count or a bare number
    // ("Selling Two Articles", "Group 13 Elements", "Revolt of 1857").
    if (namesRead) for (let i = 0; i < n; i++) if (at[i]?.kind === "name" && tokens[i].kind === "num") consumed[i] = true;

    // (fix 8 P-10) The tokens, the unit words and the marks beside a word: defined before the fixed words, which need them.
    const tok = (i: number) => tokens[i];
    const unitCat = (i: number): Cat | null => {
        const c = catAt(i);
        return c === "q_unit" || c === "min_unit" || c === "hour_unit" || c === "sec_unit" ? c : null;
    };
    /** (final R-2) The marks beside a number: a marks / negative-marking phrase, or "mark" / "अंक" that no phrase took. */
    const marksAt = (k: number): "phrase" | "word" | null => {
        const m = at[k];
        const t = tok(k);
        if (!t || t.kind !== "word") return null;
        if (m) return m.kind === "phrase" && m.from === k && m.phrase!.cat === "unsupported" && (m.phrase!.value === "marks" || m.phrase!.value === "negative_marking") ? "phrase" : null;
        // (fix 8 P-4b) "अंक" / "ank" that begins a topic's name is no marks, as before "गणित" (below): number series
        // ("अंक श्रृंखला", "ank shrinkhala", "अंक श्रेणी", "ank series") and "अंक गणितीय". A closed list ("2 अंक मिलेंगे"
        // stays marks). The tidy folds the nukta: "सीरीज़" arrives as "सीरीज".
        if (/^(अंक|अंकों|ank|ankon)$/.test(t.t) && ANK_TOPIC_NEXT.has(tok(k + 1)?.t ?? "")) return null;
        // (review of R) Also "मार्क" / "मार्क्स" (the twins of "mark" / "marks"; "मार्क्स" alone is also Marx), the
        // plural "अंकों" and the romanised "ank" / "ankon".
        if (t.t === "mark" || t.t === "मार्क" || t.t === "मार्क्स") return "word";
        return /^(अंक|अंकों|ank|ankon)$/.test(t.t) && !/^(गणित|ganit)$/.test(tok(k + 1)?.t ?? "") ? "word" : null;
    };

    // (fix 8 P-10) The marking scheme's "wrong" ("negative marking for wrong answers", "20 sawal galat par minus 0.25", "har
    // galat jawab par 0.25 negative", "galat hone par 1 mark katega") is not the "my wrong questions" filter: such a match
    // sets no history. It is wrong / galat / गलत (SCHEME_WRONG_WORDS) with no filter marker straight after it, and a marks
    // context reached from it to its right or to its left over at most SCHEME_WALK_MAX joiners. A marks context is a token
    // of a marks / negative-marking phrase (P-6 a's "minus 1" too) or a marks word; a cut word alone is none ("galat par 1
    // katega" stays the filter). The answer words and "hone" / "dene" on a path that reaches one are not left over; the
    // numbers on it are read by their own rules, as before. Another history match of the message still counts.
    const marksContextAt = (k: number): boolean => {
        const m = at[k];
        if (m && m.kind === "phrase" && m.phrase!.cat === "unsupported" && (m.phrase!.value === "marks" || m.phrase!.value === "negative_marking")) return true;
        // (fix 8 P-12) A number up to 5 with a minus sign glued before it, the sign itself after a space or opening the
        // message, and no unit word after the number ("+4 for right, -1 for wrong", "sahi +4 galat -1", "galat par -0.25"):
        // a negative mark. P-6 b's sign, here also when the message holds a second free number or the mark is a decimal.
        const t = tok(k);
        const sign = tok(k - 1);
        if (t && t.kind === "num" && !t.gap && sign && MINUS_SIGNS.has(sign.t) && (k === 1 || sign.gap) && (t.n as number) <= 5 && !unitCat(k + 1)) return true;
        return marksAt(k) !== null;
    };
    /** One joiner of a walk from the word at w: a joiner word, an answer word, "the" straight left of "wrong", a number with no unit word after it, - − / : = */
    const schemeJoinerAt = (k: number, w: number, step: 1 | -1): boolean => {
        const t = tok(k);
        if (!t) return false;
        // (fix 8 review R6) Not an integer greater than 5, unless it is part of a fraction ("1/8"): no exam takes 6 or more
        // marks off (P-11 a), so such a number is a count, never the cut's own ("galat 20 negative marking", "मेरे गलत 20
        // नेगेटिव मार्किंग के साथ", "my wrong answers 20 -1" keep the filter).
        if (t.kind === "num") return !unitCat(k + 1) && !(Number.isInteger(t.n) && (t.n as number) > 5 && !(tok(k - 1)?.t === "/" && !t.gap) && !(tok(k + 1)?.t === "/" && !tok(k + 1).gap));
        if (t.kind === "punct") return SCHEME_PUNCT.has(t.t);
        if (SCHEME_ARTICLES.has(t.t)) return step === -1 && k === w - 1 && tok(w).t === "wrong";
        return SCHEME_JOINERS.has(t.t) || SCHEME_ANSWER_WORDS.has(t.t);
    };
    /** The joiners walked from the word at w to a marks context, one way; null when none is reached. */
    const schemePath = (w: number, step: 1 | -1): number[] | null => {
        const path: number[] = [];
        for (let k = w + step; ; k += step) {
            if (marksContextAt(k)) return path;
            if (path.length === SCHEME_WALK_MAX || !schemeJoinerAt(k, w, step)) return null;
            path.push(k);
        }
    };
    const schemeWrong = new Set<Match>();
    const schemeWords = new Set<number>();
    for (const m of phrasesOf("history")) {
        if (m.phrase!.value !== "wrong" || m.len !== 1 || !SCHEME_WRONG_WORDS.has(tok(m.from).t)) continue;
        if (WRONG_FILTER_MARKERS.has(tok(m.to)?.t ?? "") || catAt(m.to) === "q_unit" || QUESTION_UNITS.includes(tok(m.to)?.t ?? "")) continue;
        const paths = [schemePath(m.from, 1), schemePath(m.from, -1)].filter((p): p is number[] => p != null);
        if (!paths.length) continue;
        schemeWrong.add(m);
        for (const p of paths) for (const k of p) if (SCHEME_UNREAD.has(tok(k).t)) schemeWords.add(k);
    }

    // ── Fixed words ──
    // (fix 8 P-10) The scheme's "wrong" matches are not among them.
    const fixedPhrases = (cat: Cat) => phrasesOf(cat).filter((m) => !schemeWrong.has(m));
    const fixed = <T extends string>(cat: Cat): { value: T | null; conflict: boolean } => {
        const values = new Set(fixedPhrases(cat).map((m) => m.phrase!.value as T));
        if (values.size === 1) return { value: [...values][0], conflict: false };
        return { value: null, conflict: values.size > 1 };
    };
    const mode = fixed<CtMode>("mode");
    const history = fixed<AskHistory>("history");
    const paperType = fixed<CtPaperType>("paper_type");
    const answerType = fixed<AskAnswerType>("answer_type");
    for (const [f, cat] of [[mode, "mode"], [history, "history"], [paperType, "paper_type"], [answerType, "answer_type"]] as const) {
        if (f.conflict) for (const m of fixedPhrases(cat)) for (let k = m.from; k < m.to; k++) leftoverForce.add(k);
    }
    const unsupported = new Set<AskUnsupported>(phrasesOf("unsupported").map((m) => m.phrase!.value as AskUnsupported));
    const fullPaper = unsupported.has("full_paper");
    // "Paper" or "mock" straight after a full-paper word is part of that phrase and sets no filter (plan 10.9).
    let paper_type: CtPaperType | null = paperType.value;
    if (fullPaper && paper_type === "mock") paper_type = null;

    // ── Numbers (plan 10.2) ──
    // (tok, unitCat and marksAt are defined above, before the fixed words.)
    const isNum = (i: number) => !!tok(i) && tok(i).kind === "num" && !consumed[i];
    /** (review of R) A marks / negative-marking phrase that ends at k: "marks 2 each", "negative marking 1/3". */
    const marksEndAt = (k: number): boolean => {
        const m = at[k];
        return !!m && m.kind === "phrase" && m.to === k + 1 && m.phrase!.cat === "unsupported" && (m.phrase!.value === "marks" || m.phrase!.value === "negative_marking");
    };
    /**
     * (fix 8 P-4) A marks WORD that no phrase took, still free, at k (straight before a number): "अंक 2", "मार्क्स 2",
     * "ank 2", "mark 2". Not Marx: "कार्ल मार्क्स 2" / "karl ..." is a name.
     */
    const marksWordBefore = (k: number): boolean => marksAt(k) === "word" && !consumed[k] && !/^(कार्ल|karl)$/.test(tok(k - 1)?.t ?? "");
    /** (review of R) The one number of a scheme or fraction across one or two joiners from k: "4/-1", "+4 -1", "1/3". */
    const schemeNumber = (k: number, step: 1 | -1): number | null => {
        let joiners = 0;
        while (joiners < 2 && tok(k) && MARKS_JOINERS.has(tok(k).t)) {
            k += step;
            joiners++;
        }
        return joiners > 0 && isNum(k) ? k : null;
    };
    const explaining = unsupported.has("explanations");
    const years: number[] = [];
    const roles: NumRole[] = [];
    const boundUnit = new Set<number>();
    let numbered = false;
    let splitEach: { value: number; at: number; text: string } | null = null;
    const usedPhrase = new Set<Match>();
    /** (review 2b) Numbers taken as a numbered noun's ("class 12"): a second one may be listed after them. */
    const nounNums = new Set<number>();
    /** (review 2b) A count read around a name ("40 reasoning questions"): its unit word is not beside it. */
    const unitOfCount = new Map<number, number>();

    // Years, numbered questions and numbers that are not counts.
    for (let i = 0; i < n; i++) {
        if (!isNum(i)) continue;
        const t = tok(i);
        const v = t.n as number;
        if (/^[0-9]{4}$/.test(t.t) && v >= ASK_YEAR_MIN && v <= ASK_YEAR_MAX) {
            consumed[i] = true;
            // "2023-24": a session, not two years — left to AI reading.
            if (tok(i + 1)?.t === "-" && !tok(i + 1).gap && tok(i + 2)?.kind === "num" && !tok(i + 2).gap && /^[0-9]{2}$/.test(tok(i + 2).t)) {
                consumed[i + 2] = true;
                extraLeftover.push(`${t.t}-${tok(i + 2).t}`);
                continue;
            }
            // (review) A range of years ("2019-2023", "2020 se 2023"): the years between are meant too — left to
            // AI reading (readReply keeps the years inside a typed range). Two years in a row are just those two.
            const sepT = tok(i + 1);
            const end = tok(i + 2);
            if (sepT && (sepT.t === "-" || YEAR_RANGE_WORDS.has(sepT.t)) && end?.kind === "num" && /^[0-9]{4}$/.test(end.t) && (end.n as number) - v >= 2 && (end.n as number) <= ASK_YEAR_MAX) {
                consumed[i + 2] = true;
                extraLeftover.push(`${t.t}-${end.t}`);
                i += 2;
                continue;
            }
            years.push(v);
            continue;
        }
        // Numbered question: "sawal no. 4", "question number 4", "#4", "Q4", "explain question 4".
        let p = i - 1;
        if (tok(p)?.t === ".") p--;
        const prevCat = catAt(p);
        const glued = !t.gap && tok(i - 1)?.t === "q";
        if (glued || prevCat === "numbered" || tok(i - 1)?.t === "#") {
            // (review) "q.no 5", "q. no. 5" too.
            const markOk = glued || tok(i - 1)?.t === "#" || catAt(p - 1) === "q_unit" || (tok(p - 1)?.t === "." && catAt(p - 2) === "q_unit");
            if (markOk) {
                consumed[i] = true;
                numbered = true;
                for (let k = Math.max(0, p - 2); k < i; k++) if (catAt(k) === "q_unit" || catAt(k) === "numbered") consumed[k] = true;
                if (glued) consumed[i - 1] = true;
                continue;
            }
        }
        // (final R-1) Not when a unit of its own follows: "10 sawal 15 min, solution ke saath" typed a time, and
        // "explain sawal 4" / "sawal 4 ka solution" still name a question.
        if (explaining && catAt(i - 1) === "q_unit" && !unitCat(i + 1)) {
            consumed[i] = true;
            consumed[i - 1] = true;
            numbered = true;
            continue;
        }
        // (final R-2) "2 marks each", "1 mark wale", "+4 -1 marking", "1/3 negative marking", "2 अंक वाले": a
        // question's marks, never a count and never asked about. The cannot-do line already says marks cannot be
        // set, so neither the number nor its word is left over ("Could not understand '2 marks'" would repeat it).
        // "mark" and "अंक" count only straight after a number: "mark kiye hue sawal" are questions marked for
        // review, "अंक गणित" is arithmetic.
        // (fix 8 P-6c a) Not the number of a NEGATIVE-MARKING phrase when a unit word of its own stands straight before
        // it, or one ":" / "-" away ("sawal 20 negative 1", "questions: 20 -1", "time 30 -1", "ghante 2 minus 1"): the
        // number keeps its unit (20 questions, 30 min) and the phrase is read with its own number. Not when that unit
        // word itself follows a number ("20 sawal 4 negative 1": the 4 is the scheme's), not before a marks phrase
        // ("sawal 20 marks" stays marks).
        // (fix 8 review R6) Nor when the number is a decimal ("sawal 0.25 negative marking": no count is 0.25) or the unit
        // word follows "har" / "each" / "per" ("har prashn 1 negative marking", "har minute 1 negative": a mark per
        // question, never 1 question): the phrase takes the number, as before-wave8-R3 read it.
        const unitBefore = (k: number) => Number.isInteger(v) && (!!unitCat(k) || catAt(k) === "time_word") && !PER_EACH_WORDS.has(tok(at[k]!.from - 1)?.t ?? "") && tok(at[k]!.from - 1)?.kind !== "num";
        const ownUnitBefore = unitBefore(i - 1) || ((tok(i - 1)?.t === ":" || tok(i - 1)?.t === "-") && unitBefore(i - 2));
        // (fix 8 P-11 a) An integer greater than 5 is never the number of a NEGATIVE-MARKING phrase, before it or after it
        // ("20 negative marking ke saath", "maths 20 negative marking", "negative 20", "minus 20"): no exam takes 6 or more
        // marks off. The rules below read it as any other number (its own unit, a numbered noun, the open question's
        // answer, the bare number). 1 to 5, a decimal, a fraction's number ("1/8 negative marking") and a marks phrase's
        // number ("20 marks", "marks 100") as before; a sign scheme's other number is schemeNumber's, as before.
        const bigForNegative = (k: number): boolean => {
            const m = at[k];
            const fraction = (tok(i - 1)?.t === "/" && !t.gap) || (tok(i + 1)?.t === "/" && !tok(i + 1).gap);
            // (fix 8 P-12) Nor a percentage: "negative marking 25%", "minus 25 percent" say a quarter off - the mark, as before.
            const percent = tok(i + 1)?.t === "%" || tok(i + 1)?.t === "percent" || (tok(i + 1)?.t === "per" && tok(i + 2)?.t === "cent");
            return !!m && !percent && m.kind === "phrase" && m.phrase!.value === "negative_marking" && Number.isInteger(v) && v > 5 && !fraction;
        };
        const marks = marksAt(i + 1);
        if (marks && !(marks === "phrase" && at[i + 1]!.phrase!.value === "negative_marking" && ownUnitBefore) && !(marks === "phrase" && bigForNegative(i + 1))) {
            consumed[i] = true;
            if (marks === "word") {
                consumed[i + 1] = true;
                unsupported.add("marks");
            }
            // (fix 8 P-4) A marks word straight before it too ("अंक 2 अंक", "ank 2 marks") is not left over.
            const wordAt = (tok(i - 1)?.t === "+" || tok(i - 1)?.t === "-") && !t.gap ? i - 2 : i - 1;
            if (marksWordBefore(wordAt)) {
                consumed[wordAt] = true;
                unsupported.add("marks");
            }
            // The rest of a marking scheme or a fraction before it: "+4 -1", "4/-1", "1/3". (review of R) Only its one
            // number: in "maths 20 +4 -1 marking" the 20 is the student's own and is asked about, never read away.
            const rest = schemeNumber(i - 1, -1);
            if (rest != null) consumed[rest] = true;
            continue;
        }
        // (review of R) The marks after the word: "marks 2 each", "har sawal ke marks 2", "marks +4 -1", "negative
        // marking 1/3" — unless a unit of its own follows ("negative marking 20 sawal" is 20 questions).
        const signed = (tok(i - 1)?.t === "+" || tok(i - 1)?.t === "-") && !t.gap;
        if (bigForNegative(signed ? i - 2 : i - 1)) {
            // (fix 8 P-11 a) "negative 20", "minus 20", "negative marking 20": not the phrase's; read below as any other number.
        } else if (!unitCat(i + 1) && marksEndAt(signed ? i - 2 : i - 1)) {
            consumed[i] = true;
            const rest = schemeNumber(i + 1, 1);
            if (rest != null && !unitCat(rest + 1)) consumed[rest] = true;
            continue;
        }
        // (fix 8 P-4) The same after a marks WORD no phrase took: "har sawal ka ank 2", "हर सवाल का अंक 2", "मार्क्स 2",
        // "mark 2 each", "ank 100 ka test", "अंक +4 -1" are that question's marks — never a count, a time or a bare
        // number; cannot-do "marks"; neither the number nor the word left over. Not when a unit of its own follows
        // ("अंक 20 सवाल" stays 20 questions, its "अंक" left over), not Marx ("कार्ल मार्क्स 2").
        if (!unitCat(i + 1) && marksWordBefore(signed ? i - 2 : i - 1)) {
            consumed[i] = true;
            consumed[signed ? i - 2 : i - 1] = true;
            unsupported.add("marks");
            const rest = schemeNumber(i + 1, 1);
            if (rest != null && !unitCat(rest + 1)) consumed[rest] = true;
            // (fix 8 P-4, review) "ank 4 katega 1", "अंक 4 कटेगा 1": the scheme's second number is no bare number
            // either (never 1 question or 1 min); the cut word is not read and stays left over.
            else if (rest == null && MARKS_CUT_WORDS.has(tok(i + 1)?.t ?? "") && isNum(i + 2) && !unitCat(i + 3)) consumed[i + 2] = true;
            continue;
        }
        // (review 2) "class 12", "set 2", "10 din", "17 ka hu": never a count (and never a bare number), but not
        // read away in silence either — the number and its word stay left over, so AI reading is asked (it can
        // say cannot-do "other") or the student sees "Could not understand 'class 12'". "tier 1" / "shift 2"
        // keep the cannot-do meaning the contract gives them; a number beside off-topic words ("roll no 2345")
        // stays out of sight (the off-topic words themselves are left over).
        // (review 2b) The noun may stand one mark away from its number: "set-2", "class: 12", "set no 2",
        // "set no. 2", "tier-2"; and a second number of the same noun, with no unit after it, is the noun's too
        // ("class 10 aur 12", "class 10, 12", "class 10-12"). Neither is ever asked about.
        let nounAt = i - 1;
        if (tok(nounAt)?.t === "-" || tok(nounAt)?.t === ":") nounAt--;
        else {
            if (tok(nounAt)?.t === "." && catAt(nounAt - 1) === "numbered") nounAt--;
            if (catAt(nounAt) === "numbered") nounAt--;
        }
        const markBefore = catAt(nounAt) === "not_count_before";
        const markAfter = catAt(i + 1) === "not_count_after";
        const tierShift = catAt(nounAt) === "unsupported" && /^(tier|shift)$/.test(tok(nounAt).t);
        const listed = !markBefore && !markAfter && NOUN_LIST_JOINERS.has(tok(i - 1)?.t ?? "") && nounNums.has(i - 2) && !unitCat(i + 1);
        if (markBefore || markAfter || listed || catAt(i - 1) === "offtopic" || tierShift) {
            consumed[i] = true;
            if (markBefore || markAfter || listed) {
                leftoverForce.add(i);
                if (listed) leftoverForce.add(i - 1);
                else {
                    const mark = at[markBefore ? nounAt : i + 1]!;
                    for (let k = mark.from; k < (markBefore ? i : mark.to); k++) leftoverForce.add(k);
                }
                if (markBefore || listed) nounNums.add(i);
            }
            continue;
        }
        // (review) "paper 1", "mock 2", "2 mock test": a paper's number, not a count — unless a unit follows.
        const paperAt = (k: number) => !!tok(k) && tok(k).kind === "word" && (catAt(k) === "paper" || (catAt(k) === "paper_type" && /^mocks?$/.test(tok(k).t)));
        if ((paperAt(i - 1) || paperAt(i + 1)) && !unitCat(i + 1)) {
            consumed[i] = true;
            leftoverForce.add(i);
            leftoverForce.add(paperAt(i - 1) ? i - 1 : i + 1);
            continue;
        }
    }

    // Ranges ("20-25 sawal", "20 se 25", "20 to 25") and the same number twice ("10-10").
    for (let i = 0; i < n; i++) {
        if (!isNum(i)) continue;
        const a = tok(i).n as number;
        const sep = tok(i + 1);
        const isSep = sep && (sep.t === "-" || ((sep.t === "to" || sep.t === "se") && !at[i + 1]?.phrase?.cat.startsWith("per")));
        // (review) The same number twice with a space ("10 10", "das das sawal") or as a doubled word whose
        // first half stayed a word ("do do min", "ek ek min") is "10-10": that many from EACH, never one count.
        const spaced = isNum(i + 1) && tok(i + 1).n === a && tok(i + 1).gap;
        const alone = (k: number) => !at[k] || (at[k]!.kind === "phrase" && at[k]!.from === k && at[k]!.to === k + 1);
        const wordTwin = tok(i - 1)?.kind === "word" && tok(i - 1).o === tok(i).o && alone(i - 1);
        if (spaced || wordTwin || (isSep && isNum(i + 2) && tok(i + 2).n === a)) {
            let j = spaced ? i + 1 : wordTwin ? i : i + 2;
            for (;;) {
                if (tok(j + 1)?.t === "-" && isNum(j + 2) && tok(j + 2).n === a) j += 2;
                else if (isNum(j + 1) && tok(j + 1).n === a && tok(j + 1).gap) j += 1;
                else break;
            }
            const from = wordTwin ? i - 1 : i;
            for (let k = i; k <= j; k++) consumed[k] = true;
            const nu = unitCat(j + 1);
            if (nu && nu !== "q_unit") {
                // "do do min", "10-10 min": a time for each question — not read on the phone.
                for (let k = from; k <= j + 1; k++) leftoverForce.add(k);
                i = j;
                continue;
            }
            splitEach = { value: a, at: j, text: `${a}-${a}` };
            if (nu === "q_unit") boundUnit.add(j + 1);
            i = j;
            continue;
        }
        if (!isSep || !isNum(i + 2)) continue;
        const b = tok(i + 2).n as number;
        if (b > a) {
            // The upper end is then bound to its unit like any number — or, with no unit, held as the bare
            // number (contract 2: "20-25" arrives as 25).
            consumed[i] = true;
            consumed[i + 1] = true;
        }
    }

    const perQuestion = phrasesOf("per_question").length > 0;
    const perPickMarks = phrasesOf("per_pick");

    const onlyFillersFrom = (k: number) => {
        for (let x = k; x < n; x++) if (tok(x).kind !== "punct" && catAt(x) !== "filler") return false;
        return true;
    };
    const namesEarly = namesRead ? starts.filter((m) => m.kind === "name").length : 0;
    // A unit after the number ("20 sawal", "25q", "aadha ghanta" → "30 min").
    const unitOf = (c: Cat): NumRole["kind"] => (c === "q_unit" ? "count" : c === "min_unit" ? "minutes" : c === "hour_unit" ? "hours" : "seconds");
    for (let i = 0; i < n; i++) {
        if (!isNum(i)) continue;
        const v = tok(i).n as number;
        const after = catAt(i + 1);
        // "5 aur badha do", "5 more (questions)", "5 kam", "5 aur sawal"; (final R-3) "5 और सवाल" as its twin.
        if (after === "more" || after === "less" || (NAME_JOINERS.has(tok(i + 1)?.t ?? "") && unitCat(i + 2) === "q_unit")) {
            const sign = after === "less" ? -1 : 1;
            consumed[i] = true;
            const unitAt = after === "more" || after === "less" ? at[i + 1]!.to : i + 2;
            if (after === "more" || after === "less") usedPhrase.add(at[i + 1]!);
            if (unitCat(unitAt) === "q_unit") boundUnit.add(unitAt);
            roles.push({ kind: "delta", n: sign * v, at: i });
            continue;
        }
        const u = unitCat(i + 1);
        // (review) "percentage average 20 sawal each", "circles parabola 5 each": that many from EACH name, as
        // "20-20" — never one count of 20.
        const eachAt = u ? i + 2 : i + 1;
        if (namesEarly >= 2 && !splitEach && (!u || (u === "q_unit" && !boundUnit.has(i + 1))) && EACH_WORDS.has(tok(eachAt)?.t ?? "") && catAt(eachAt) === "filler") {
            consumed[i] = true;
            if (u) boundUnit.add(i + 1);
            splitEach = { value: v, at: i, text: `${v} ${tok(eachAt).t}` };
            continue;
        }
        if (u && !boundUnit.has(i + 1)) {
            // "5 questions more" / "5 sawal aur badha do"; (review) "5 sawal aur (do)" with nothing after = 5 more.
            const then = catAt(i + 2);
            const trailingAur = u === "q_unit" && NAME_JOINERS.has(tok(i + 2)?.t ?? "") && catAt(i + 2) === "filler" && onlyFillersFrom(i + 3);
            if (u === "q_unit" && (then === "more" || then === "less" || trailingAur)) {
                consumed[i] = true;
                boundUnit.add(i + 1);
                if (!trailingAur) usedPhrase.add(at[i + 2]!);
                roles.push({ kind: "delta", n: (then === "less" ? -1 : 1) * v, at: i });
                continue;
            }
            consumed[i] = true;
            boundUnit.add(i + 1);
            roles.push({ kind: unitOf(u), n: v, at: i } as NumRole);
            continue;
        }
    }
    // A unit straight before the number ("questions 20", "sawal 20", "minutes 1", "time 15").
    let smallTime: number | null = null;
    for (let i = 0; i < n; i++) {
        if (!isNum(i)) continue;
        const v = tok(i).n as number;
        let p = i - 1;
        if (tok(p)?.t === ":" || tok(p)?.t === "-") p--;
        const u = unitCat(p);
        if (u && !boundUnit.has(p)) {
            consumed[i] = true;
            boundUnit.add(p);
            roles.push({ kind: unitOf(u), n: v, at: i } as NumRole);
            continue;
        }
        if (catAt(p) === "time_word") {
            consumed[i] = true;
            if (v < 5) smallTime = v;
            else roles.push({ kind: "minutes", n: v, at: i });
        }
    }
    // (review 2) A number, then ONE topic or subject name, then a question word ("40 reasoning questions",
    // "20 physics ke sawal", fillers allowed before the word): a count. Only when it is the one number still
    // free, so "10 maths 10 reasoning questions" stays a split; not with "each", "more", "less" or a trailing
    // "aur" after the word, which make it something else. Years, times, a class, a shift or a paper's number
    // were taken above and are never free here.
    // Words no phrase or name took, for the slip search.
    const wordFree = (i: number) => {
        const t = tok(i);
        if (!t || t.kind !== "word") return false;
        if (at[i]) return false;
        return true;
    };
    // One-letter slips, only when exactly one name fits (plan 10.5). (review 2b) Found here, before R3 below
    // counts the names, and put in place with the other names further down (nothing between changes `at`).
    const slips: Match[] = [];
    if (namesRead && input.index) {
        const nts = nameTable(input.index);
        const taken = new Set<number>();
        const free = (i: number) => wordFree(i) && !taken.has(i);
        let i = 0;
        while (i < n) {
            if (!free(i)) {
                i++;
                continue;
            }
            let j = i;
            while (j < n && free(j)) j++;
            // The run i..j-1 of unknown words: try spans longest first.
            let found = false;
            for (let len = Math.min(4, j - i); len >= 1 && !found; len--) {
                for (let s = i; s + len <= j && !found; s++) {
                    // (review 2b) Never a slip over a word in another script ("percentageमत" is not a typo).
                    if (tokens.slice(s, s + len).some((t) => OTHER_SCRIPT.test(t.o))) continue;
                    const typed = plainName(spanText(tokens, s, s + len));
                    const max = slipAllowed(typed.replace(/ /g, ""));
                    if (max === 0) continue;
                    const fits = nts.plain.filter((p) => p.s[0] === typed[0] && editDistance(typed, p.s, max) <= max);
                    const names = new Set(fits.map((f) => nts.rowName.get(f.mkey)));
                    if (fits.length >= 1 && names.size === 1) {
                        const m: Match = { from: s, to: s + len, len, kind: "name", name: { rows: fits.map((f) => f.mkey), viaShort: false, slip: true } };
                        for (let k = s; k < s + len; k++) taken.add(k);
                        slips.push(m);
                        found = true;
                    }
                }
            }
            i = found ? i : j;
        }
    }

    // (review 2b) Only when that name is the ONE name the message holds (a slip counts): beside another ("maths
    // 10 reasoning questions", "percentage aur 40 reasoning questions", "40 reasoning questions percantage") the
    // number may be one name's, never the whole test's. An "aur" / "और" before the question word is "more"
    // ("40 reasoning ke aur sawal"), as after it.
    if (namesRead && namesEarly + slips.length === 1) {
        const free: number[] = [];
        for (let i = 0; i < n; i++) if (isNum(i)) free.push(i);
        const i = free.length === 1 ? free[0] : -1;
        const name = i >= 0 ? at[i + 1] : null;
        if (name && name.kind === "name" && name.from === i + 1) {
            let k = name.to;
            while (k < n && catAt(k) === "filler" && !NAME_JOINERS.has(tok(k).t)) k++;
            const unit = unitCat(k) === "q_unit" && !boundUnit.has(k) ? at[k]! : null;
            const next = unit ? tok(unit.to) : undefined;
            const turned = !!next && (catAt(unit!.to) === "more" || catAt(unit!.to) === "less" || EACH_WORDS.has(next.t) || NAME_JOINERS.has(next.t));
            if (unit && !turned) {
                consumed[i] = true;
                boundUnit.add(k);
                unitOfCount.set(i, k);
                roles.push({ kind: "count", n: tok(i).n as number, at: i });
            }
        }
    }
    // (review) A "no" the reader cannot place ("percentage ke 20 sawal, nahi 30", "english ke sawal mat do",
    // "percentage? nahi, average"): which name or which number it takes back is not guessed. Names are then
    // not read, and with two or more numbers no number is used; the words go to AI reading. Not a "no" that
    // a phrase reads ("time nahi", "nahi chahiye", "sawal no. 4"), nor "nahi" / "no" opening the message
    // ("nahi 30 kar do", "no, 30 sawal") unless a name follows it straight away ("nahi average chahiye").
    const negAt: number[] = [];
    {
        const first = tokens.findIndex((t) => t.kind !== "punct");
        for (let i = 0; i < n; i++) {
            const t = tok(i);
            if (t.kind !== "word" || !NEG_WORDS.has(t.t)) continue;
            const m = at[i];
            if (m && !(m.kind === "phrase" && (m.phrase!.cat === "numbered" || m.phrase!.cat === "filler"))) continue;
            if (t.t === "no" && (consumed[i] || tok(i + 1)?.t === "." || tok(i + 1)?.t === "#" || tok(i + 1)?.kind === "num")) continue;
            if (i === first && NEG_START.has(t.t) && at[i + 1]?.kind !== "name") continue;
            negAt.push(i);
        }
        for (const m of phrasesOf("held")) if (m.phrase!.value === "correction") negAt.push(m.from);
    }
    const negBlock = negAt.length > 0;
    const numbersSeen = roles.length + (smallTime != null ? 1 : 0) + (splitEach ? 1 : 0) + tokens.filter((t, i) => t.kind === "num" && !consumed[i]).length;
    const negNumbers = negBlock && numbersSeen >= 2;
    if (negNumbers) {
        for (const r of roles) for (const k of [r.at + 1, r.at - 1, unitOfCount.get(r.at) ?? -1]) if (boundUnit.has(k)) leftoverForce.add(k);
        roles.length = 0;
        smallTime = null;
        if (splitEach) {
            extraLeftover.push(splitEach.text);
            splitEach = null;
        }
    }
    // Hours then minutes: "1 hr 30 min".
    const timeRoles = roles.filter((r) => r.kind === "minutes" || r.kind === "hours" || r.kind === "seconds");
    const times: { minutes?: number; seconds?: number; at: number }[] = [];
    for (let k = 0; k < timeRoles.length; k++) {
        const r = timeRoles[k];
        const next = timeRoles[k + 1];
        if (r.kind === "hours" && next && next.kind === "minutes" && next.at <= r.at + 3) {
            times.push({ minutes: r.n * 60 + next.n, at: r.at });
            k++;
        } else if (r.kind === "hours") times.push({ minutes: r.n * 60, at: r.at });
        else if (r.kind === "minutes") times.push({ minutes: r.n, at: r.at });
        else times.push({ seconds: r.n, at: r.at });
    }

    const unresolvedUnitAt = (at0: number) => {
        // The unit word beside a number that could not be used: left over, so AI reading or "Could not understand" sees it.
        for (const k of [at0 + 1, at0 - 1, unitOfCount.get(at0) ?? -1]) if (boundUnit.has(k)) leftoverForce.add(k);
    };

    // ── The time ──
    let time: AskChange["time"] | undefined;
    const timeNone = phrasesOf("time_none").length > 0;
    const timeSuggested = phrasesOf("time_suggested").length > 0;
    const timeValues = times.map((t) => {
        if (perQuestion) {
            const sec = t.seconds != null ? t.seconds : (t.minutes as number) * 60;
            return { kind: "seconds_per_question" as const, value: sec, at: t.at };
        }
        if (t.seconds != null) return { kind: null, value: t.seconds, at: t.at };
        return { kind: "total_minutes" as const, value: t.minutes as number, at: t.at };
    });
    const timeKinds = timeValues.length + (timeNone ? 1 : 0) + (timeSuggested ? 1 : 0);
    if (timeKinds === 1) {
        if (timeNone) time = { kind: "none", by: "student" };
        else if (timeSuggested) time = { kind: "suggested", by: "student" };
        else {
            const tv = timeValues[0];
            if (tv.kind && Number.isInteger(tv.value) && tv.value >= 1 && tv.value <= ASK_FORM_TIME_MAX) time = { kind: tv.kind, value: tv.value, by: "student" };
            else unresolvedUnitAt(tv.at);
        }
    } else if (timeKinds > 1) {
        for (const tv of timeValues) unresolvedUnitAt(tv.at);
        for (const cat of ["time_none", "time_suggested"] as Cat[]) for (const m of phrasesOf(cat)) for (let k = m.from; k < m.to; k++) leftoverForce.add(k);
    }

    // ── Counts, per pick, delta ──
    let counts = roles.filter((r) => r.kind === "count");
    let per_pick: number | null = null;
    if (perPickMarks.length === 1 && !negNumbers) {
        const mark = perPickMarks[0];
        // "har topic se 5": a bare number right after the mark.
        const right = mark.to;
        if (isNum(right) && !unitCat(right + 1)) {
            per_pick = tok(right).n as number;
            consumed[right] = true;
        } else if (counts.length >= 1) {
            const nearest = [...counts].sort((a, b) => Math.min(Math.abs(a.at - mark.from), Math.abs(a.at - mark.to)) - Math.min(Math.abs(b.at - mark.from), Math.abs(b.at - mark.to)))[0];
            const near = Math.min(Math.abs(nearest.at - mark.from), Math.abs(nearest.at - mark.to));
            if (near <= 3) {
                per_pick = nearest.n;
                counts = counts.filter((c) => c !== nearest);
            }
        }
        if (per_pick != null && (!Number.isInteger(per_pick) || per_pick < 1)) per_pick = null;
        if (per_pick == null) for (let k = mark.from; k < mark.to; k++) leftoverForce.add(k);
    } else if (perPickMarks.length) {
        for (const m of perPickMarks) for (let k = m.from; k < m.to; k++) leftoverForce.add(k);
    }
    let questions: AskChange["questions"] | undefined;
    const countValues = [...new Set(counts.map((c) => c.n))];
    const deltas = roles.filter((r) => r.kind === "delta");
    const allQuestions = phrasesOf("all_questions").length > 0;
    const countKinds = (countValues.length ? 1 : 0) + (deltas.length ? 1 : 0) + (allQuestions ? 1 : 0);
    if (countValues.length > 1 || deltas.length > 1 || countKinds > 1) {
        for (const c of [...counts, ...deltas]) unresolvedUnitAt(c.at);
        for (const d of deltas) leftoverForce.add(d.at + 1);
        for (const m of phrasesOf("all_questions")) for (let k = m.from; k < m.to; k++) leftoverForce.add(k);
    } else if (countValues.length === 1) {
        const v = countValues[0];
        if (Number.isInteger(v) && v >= 1) questions = { kind: "number", n: v, by: "student" };
        else for (const c of counts) unresolvedUnitAt(c.at);
    } else if (deltas.length === 1) {
        const d = deltas[0];
        if (spec?.questions?.kind === "number" && Number.isInteger(d.n) && d.n !== 0) questions = { kind: "delta", n: d.n };
        else leftoverForce.add(d.at + 1);
    } else if (allQuestions) {
        questions = { kind: "all", by: "student" };
    }

    // ── Names (plan 10.5) ──
    type NameAt = { m: Match; rows: string[] };
    let nameHits: NameAt[] = [];
    if (namesRead) {
        for (const m of starts) if (m.kind === "name") nameHits.push({ m, rows: m.name!.rows });
    }
    const index = input.index;
    const nt = namesRead && index ? nameTable(index) : null;

    // One-letter slips, only when exactly one name fits (plan 10.5); found above (slips), before R3.
    for (const m of slips) {
        for (let k = m.from; k < m.to; k++) at[k] = m;
        nameHits.push({ m, rows: m.name!.rows });
    }

    // Every word of the name also in a name under another subject: which one is meant is asked (by AI reading).
    if (nt) {
        nameHits = nameHits.filter((h) => {
            if (h.m.name!.viaShort) return true;
            const typed = normWords(spanKeyText(tokens, h.m.from, h.m.to));
            if (!typed.length) return true;
            const subjects = new Set(h.rows.map((r) => nt.subjectOf.get(r)));
            for (const [mkey, stems] of nt.stems) {
                if (subjects.has(nt.subjectOf.get(mkey))) continue;
                if (typed.every((w) => stems.has(w))) {
                    for (let k = h.m.from; k < h.m.to; k++) at[k] = null;
                    return false;
                }
            }
            return true;
        });
    }

    // (review) A "no" the reader cannot place: no name is read (see negAt above).
    if (negBlock) {
        for (const h of nameHits) {
            for (let k = h.m.from; k < h.m.to; k++) {
                at[k] = null;
                leftoverForce.add(k);
            }
        }
        nameHits = [];
    }
    for (const k of negAt) leftoverForce.add(k);

    // ── Words accounted for, and what is left over ──
    const yesNoOpen = asked == null;
    const replyHits = phrasesOf("reply");
    const firstWord = tokens.findIndex((t) => t.kind !== "punct");
    const hasNamesOrAll = () => nameHits.length > 0 || phrasesOf("all_topics").length > 0;
    const paperOk = () => paper_type != null || years.length > 0 || fullPaper;
    /** (final R-4) Every word a reply word or a filler, at least one reply (the reply test below, contract 7.4). */
    const replyAlone = (() => {
        let any = false;
        for (let i = 0; i < n; i++) {
            if (tok(i).kind === "punct") continue;
            const m = at[i];
            if (!m || m.kind !== "phrase") return false;
            if (m.phrase!.cat === "reply") any = true;
            else if (m.phrase!.cat !== "filler") return false;
        }
        return any;
    })();

    const leftoverAt = (i: number): boolean => {
        const t = tok(i);
        if (!t || t.kind === "punct") return false;
        if (leftoverForce.has(i)) return true;
        if (schemeWords.has(i)) return false; // (fix 8 P-10) "jawab" / "hone" of "galat jawab par", "galat hone par": the scheme's
        if (t.kind === "num") return false; // a number with no unit is never a left-over word
        const m = at[i];
        if (!m) return !consumed[i];
        if (m.kind === "name" || m.kind === "exam") return false;
        const cat = m.phrase!.cat;
        switch (cat) {
            case "offtopic":
            case "held":
                return true;
            case "reply":
                // With nothing open, "haan / yes / ok" are fillers; the other replies are not understood.
                // (final R-4) With a question open, the same beside other words: "koi bhi" / "sab" / "all" is the
                // reply only in a message of replies and fillers alone ("give me all the maths questions" never
                // reads "all" away in silence).
                if (yesNoOpen) return m.phrase!.value !== "yes";
                return m.phrase!.value !== "yes" && !replyAlone;
            case "add":
            case "remove":
            case "except":
                return !hasNamesOrAll() && !(cat === "remove" && unsupported.size > 0);
            case "more":
            case "less":
                return !usedPhrase.has(m) || leftoverForce.has(i);
            case "at_least":
                return false;
            case "half":
                return true; // set to false below when used for a split
            case "numbered":
                return !consumed[i];
            case "paper":
                return !paperOk();
            case "not_count_before":
            case "not_count_after":
                // (review 2) Always left over: with a number beside it the pair is left over (above); alone it
                // is a word the reader does not read.
                return true;
            default:
                return false;
        }
    };
    // "nahi" at the start of a correction ("nahi 30 kar do") is a filler.
    const nahiStart = firstWord >= 0 && /^(nahi|nhi|nahin|नहीं)$/.test(tok(firstWord).t) && !at[firstWord];

    // Per-subject numbers (plan 10.7) need the names; done before the neighbour rule judges them.
    let split: AskSplitPart[] = [];
    const halfUsed = new Set<number>();

    const computeLeftover = (): Set<number> => {
        const out = new Set<number>();
        for (let i = 0; i < n; i++) {
            if (i === firstWord && nahiStart) continue;
            if (halfUsed.has(i)) continue;
            if (leftoverAt(i)) out.add(i);
        }
        return out;
    };

    // The neighbour rule: an unknown word right beside a name ("english grammar") — the name is not read.
    let left = computeLeftover();
    for (let guard = 0; guard < 20; guard++) {
        let changed = false;
        nameHits = nameHits.filter((h) => {
            const before = h.m.from - 1;
            const after = h.m.to;
            const bad = (k: number) => k >= 0 && k < n && tok(k).kind === "word" && left.has(k);
            // "aadha" right before a name may yet be used by the split ("aadha maths aadha english").
            const halfOk = (k: number) =>
                k >= 0 && k < n && at[k]?.kind === "phrase" && at[k]!.phrase!.cat === "half" && nameHits.some((o) => o.m.from === k + 1);
            // (review) Across fillers and unit words with no number too: "english ke bina", "english ko skip karo",
            // "english ki jagah reasoning" — the word that turns the name around may stand one filler away.
            const silent = (k: number) => {
                const m = at[k];
                if (!m || m.kind !== "phrase" || left.has(k)) return false;
                const c = m.phrase!.cat;
                return c === "filler" || ((c === "q_unit" || c === "min_unit" || c === "hour_unit" || c === "sec_unit") && !boundUnit.has(k));
            };
            const reach = (k: number, step: number) => {
                while (k >= 0 && k < n && silent(k)) k += step;
                return k;
            };
            const farBefore = reach(before, -1);
            const farAfter = reach(after, 1);
            const farBad = (farBefore !== before && bad(farBefore)) || (farAfter !== after && bad(farAfter));
            if ((bad(before) && !halfOk(before)) || (bad(after) && !halfOk(after)) || farBad) {
                for (let k = h.m.from; k < h.m.to; k++) {
                    at[k] = null;
                    leftoverForce.add(k);
                }
                changed = true;
                return false;
            }
            return true;
        });
        if (!changed) break;
        left = computeLeftover();
    }

    // Names → rows; a name under two subjects is asked about (choose).
    let choose: AskChoose | null = null;
    const topicRows: string[] = [];
    const rowRef = (mkey: string): AskRowRef => ({ mkey, name: index!.rows.get(mkey)!.name });
    const finalHits: { m: Match; mkey: string }[] = [];
    for (const h of nameHits) {
        let rows = [...new Set(h.rows)];
        if (rows.length > 1 && index) {
            const top = rows.find((a) => rows.every((b) => b === a || isAncestor(index, a, b)));
            if (top) rows = [top];
        }
        if (rows.length === 1) {
            finalHits.push({ m: h.m, mkey: rows[0] });
            continue;
        }
        if (!choose && rows.length >= ASK_CHOOSE_MIN && rows.length <= ASK_CHOOSE_MAX) {
            choose = { phrase: spanText(tokens, h.m.from, h.m.to), rows: rows.map(rowRef) };
            continue;
        }
        for (let k = h.m.from; k < h.m.to; k++) leftoverForce.add(k);
    }
    finalHits.sort((a, b) => a.m.from - b.m.from);

    // Per-subject numbers: "10 maths 10 reasoning", "maths 10 reasoning 10", "phy chem maths 10-10", "aadha maths aadha english".
    const unitless = (): number[] => {
        const out: number[] = [];
        for (let i = 0; i < n; i++) if (isNum(i)) out.push(i);
        return out;
    };
    if (finalHits.length >= 2 && !phrasesOf("except").length) {
        const k = finalHits.length;
        const free = unitless();
        if (splitEach && free.length === 0) {
            split = finalHits.map((h) => ({ row: rowRef(h.mkey), questions: splitEach!.value }));
        } else if (free.length === k && !splitEach) {
            const seq = [...finalHits.map((h) => ({ at: h.m.from, kind: "name" as const, h })), ...free.map((i) => ({ at: i, kind: "num" as const, i }))].sort((a, b) => a.at - b.at);
            const nameFirst = seq[0].kind === "name";
            let ok = true;
            const parts: AskSplitPart[] = [];
            for (let p = 0; p < seq.length; p += 2) {
                const a = seq[p];
                const b = seq[p + 1];
                if (!b || a.kind === b.kind || (nameFirst ? a.kind !== "name" : a.kind !== "num")) {
                    ok = false;
                    break;
                }
                const nameEl = (a.kind === "name" ? a : b) as { h: { mkey: string } };
                const numEl = (a.kind === "num" ? a : b) as { i: number };
                const v = tok(numEl.i).n as number;
                if (!Number.isInteger(v) || v < 1) {
                    ok = false;
                    break;
                }
                parts.push({ row: rowRef(nameEl.h.mkey), questions: v });
            }
            if (ok) {
                split = parts;
                for (const i of free) consumed[i] = true;
            }
        }
        // "aadha X aadha Y, 40 sawal": halves of the typed total.
        const halves = phrasesOf("half");
        if (!split.length && k === 2 && halves.length === 2 && questions?.kind === "number" && questions.n % 2 === 0) {
            const okHalf = finalHits.every((h) => halves.some((hm) => hm.to === h.m.from));
            if (okHalf) {
                split = finalHits.map((h) => ({ row: rowRef(h.mkey), questions: (questions as { n: number }).n / 2 }));
                for (const hm of halves) for (let x = hm.from; x < hm.to; x++) halfUsed.add(x);
            }
        }
        if (split.length && new Set(split.map((s) => s.row.mkey)).size !== split.length) split = [];
    }
    if (splitEach && !split.length) {
        // "10-10 sawal" with fewer than two names: not understood here.
        // (review) The unit is left over; the numbers once, as typed ("10-10", "5 each"), not twice.
        if (splitEach.at + 1 < n && boundUnit.has(splitEach.at + 1)) leftoverForce.add(splitEach.at + 1);
        extraLeftover.push(splitEach.text);
    }

    // ── Topics and the correction words (plan 10.8) ──
    let topics: AskChange["topics"] | undefined;
    const addN = phrasesOf("add").length;
    const removeN = phrasesOf("remove").length;
    const exceptN = phrasesOf("except").length;
    const allTopics = phrasesOf("all_topics").length > 0;
    const rows = [...new Set(finalHits.map((h) => h.mkey))];
    const cover = index ? rows.filter((r) => !rows.some((o) => o !== r && isAncestor(index, o, r))) : rows;
    if (rows.length || allTopics || exceptN) {
        const kinds = (addN ? 1 : 0) + (removeN ? 1 : 0) + (exceptN ? 1 : 0);
        // (review) Names on both sides of a remove or except word ("percentage nahi chahiye average do",
        // "maths ke alawa reasoning"): which side it takes is not guessed.
        const straddles = (cat: Cat) => phrasesOf(cat).some((m) => finalHits.some((h) => h.m.to <= m.from) && finalHits.some((h) => h.m.from >= m.to));
        if (kinds > 1 || (allTopics && rows.length && !exceptN) || (rows.length && (straddles("remove") || straddles("except")))) {
            for (const h of finalHits) for (let k = h.m.from; k < h.m.to; k++) leftoverForce.add(k);
            for (const cat of ["add", "remove", "except", "all_topics"] as Cat[]) for (const m of phrasesOf(cat)) for (let k = m.from; k < m.to; k++) leftoverForce.add(k);
            split = [];
        } else if (exceptN) {
            if (rows.length) topics = { change: "replace", all: true, rows: [], except: cover.map(rowRef) };
        } else if (allTopics && !rows.length) {
            const change: AskTopicChange = addN ? "add" : removeN ? "remove" : "replace";
            if (change === "replace") topics = { change, all: true, rows: [], except: [] };
            else for (const m of phrasesOf("all_topics")) for (let k = m.from; k < m.to; k++) leftoverForce.add(k);
        } else if (rows.length) {
            const change: AskTopicChange = removeN ? "remove" : addN ? "add" : "replace";
            topics = { change, all: false, rows: cover.map(rowRef), except: [] };
        }
    }
    if (split.length && (!topics || topics.change !== "replace" || topics.all)) split = [];

    const uniqueYears = [...new Set(years)];
    if (uniqueYears.length > ASK_YEARS_MAX) extraLeftover.push(...uniqueYears.map(String));

    // ── Leftover, as phrases ──
    left = computeLeftover();
    const leftover: string[] = [];
    {
        let cur: string[] = [];
        // (integration) The phrase reads as the student typed it: a token glued to the one before it in the
        // phrase ("12th" is "12" + "th") joins it with no space; a space stands only where one was typed.
        let lastAt = -1;
        const glued = (i: number) => cur.length > 0 && lastAt === i - 1 && !tok(i).gap;
        for (let i = 0; i < n; i++) {
            if (left.has(i)) {
                // (final R-3) Each word as typed (`s`): "बढ़ा" keeps the dot under ढ़ that matching folds away.
                if (glued(i)) cur[cur.length - 1] += tok(i).s;
                else cur.push(tok(i).s);
                lastAt = i;
                continue;
            }
            // (review) A glued "-" or "/" between two left-over words stays in the phrase ("10-10 min", not "10" and "10 min").
            if (cur.length && /^[-/]$/.test(tok(i).t) && !tok(i).gap && left.has(i + 1) && !tok(i + 1).gap) {
                cur[cur.length - 1] += tok(i).s + tok(i + 1).s;
                i++;
                lastAt = i;
                continue;
            }
            // (integration) "%" glued to a left-over number stays with it ("90%", never "90"): the number and its
            // "%" were left over together (the not-count pair); "%" alone is never a phrase.
            if (glued(i) && tok(i).t === "%" && tok(i - 1).kind === "num") {
                cur[cur.length - 1] += "%";
                lastAt = i;
                continue;
            }
            if (cur.length) leftover.push(cur.join(" "));
            cur = [];
        }
        if (cur.length) leftover.push(cur.join(" "));
    }
    leftover.push(...extraLeftover);

    // ── The change ──
    const change: AskChange = {};
    if (named.lib.length === 1) change.exam = named.lib[0];
    if (topics) change.topics = topics;
    if (split.length) change.split = split;
    if (per_pick != null) change.per_pick = per_pick;
    if (questions) change.questions = questions;
    if (time) change.time = time;
    if (mode.value) change.mode = mode.value;
    // "generate new questions": the new questions are the ones AI would write (cannot-do), not unseen ones.
    if (history.value === "unseen" && unsupported.has("new_questions")) history.value = null;
    if (history.value) change.history = history.value;
    if (paper_type) change.paper_type = paper_type;
    if (uniqueYears.length && uniqueYears.length <= ASK_YEARS_MAX) change.years = uniqueYears;
    if (answerType.value) change.answer_type = answerType.value;
    if (named.lib.length > 1 || named.ambiguous) delete change.exam;

    const codes = unsupportedOrder(unsupported);
    const hasTopic = !!topics || !!choose;
    const hasCount = !!questions || per_pick != null || split.length > 0;
    const hasTime = !!time;
    const hasFixed = !!(mode.value || history.value || paper_type || answerType.value);
    const offTopic = phrasesOf("offtopic").length > 0;

    // ── Endings 4–6 (plan 10.12) ──
    // Off topic: a marker and nothing that shapes a test. An exam, a year or a
    // cannot-do word beside it ("answer key of SSC MTS 2023", "result kab aayega")
    // is still not a test.
    // (review 2) The library exam the message names goes with the ending (off topic, cannot-do): talk.ts
    // settles it, so it is never asked for again; nothing else of the message is applied.
    const examOnly: AskChange = change.exam ? { exam: change.exam } : {};
    if (offTopic && !hasTopic && !hasCount && !hasTime && !hasFixed && !smallTime) {
        return ending("off_topic", "off_topic", { change: examOnly });
    }
    // (fix 8 P-11 b) The one free number the block "Replies to the open question" below uses, its test in ONE place (that
    // block and the cannot-do ending both call it): a single unit-less number no rule took, an integer of 1 or more, and
    // (review) not with a "no" the reader cannot place, nor beside off-topic words ("my roll no is 2345"): such a number is
    // never offered back as "2345 questions". Null when there is none.
    const bare = unitless().filter((i) => !consumed[i]);
    const replyNumber = (): number | null => {
        if (bare.length === 1 && !negNumbers && !offTopic) {
            const v = tok(bare[0]).n as number;
            if (Number.isInteger(v) && v >= 1) return v;
        }
        return null;
    };
    // (fix 8 P-11 b) The marks family's cannot-do ending does not fire over that one number: "20 negative marking ke saath",
    // "20, galat par minus 1", "negative 20" answer "How many questions?" (or "How long?"; with nothing asked the window asks
    // "20 questions or 20 minutes?"). The reading goes on into the reply block, which does with the number what it does
    // today; the cannot-do codes stay, so the window says their line beside it. Other codes end as before ("20 hard").
    const marksFamilyOnly = codes.every((c) => c === "negative_marking" || c === "marks");
    if (codes.length && !hasTopic && !hasCount && !hasTime && leftover.length === 0 && !(marksFamilyOnly && replyNumber() != null)) {
        return ending(`unsupported:${codes[0]}`, "build", { change: examOnly, unsupported: codes });
    }
    if (named.missing.length && !reread) {
        return ending(`exam_missing:${named.missing[0]}`, "build");
    }
    // (review) Also when two library exams, or a form that fits more than one, are named: none is settled.
    if (!settled && !change.exam && !reread) {
        return ending("exam_unsettled", "build");
    }

    // ── Replies to the open question (contract 7.4) ──
    let reply: AskFixedReply | null = null;
    let bare_number: number | null = null;
    const somethingElse =
        Object.keys(change).length > 0 || codes.length > 0 || !!choose || leftover.length > 0 || numbered || smallTime != null || bare.length > 0;
    if (asked && asked !== "exam" && !somethingElse && starts.length) {
        const cats = starts.map((m) => (m.kind === "phrase" ? m.phrase!.cat : null));
        const meaningful = cats.filter((c) => c !== "filler");
        if (meaningful.length && meaningful.every((c) => c === "reply")) {
            const values = new Set(replyHits.map((m) => m.phrase!.value as AskFixedReply));
            if (values.size === 1) reply = [...values][0];
        } else if (meaningful.length === 1 && (asked === "unit" || asked === "hours_or_minutes")) {
            const c = meaningful[0];
            if (c === "q_unit" && asked === "unit") reply = "questions";
            else if (c === "min_unit") reply = "minutes";
            else if (c === "hour_unit") reply = "hours";
        }
    }
    // The one free number, by replyNumber's test (above, before the endings).
    const v = replyNumber();
    if (v != null) {
        // (fix 8 P-6b) A minus sign glued before this number, the sign itself after a space or opening the message
        // ("-1", "wrong -1", "20 sawal -1", "−1"): a negative mark, never the bare number, the count or the time.
        // The message reads exactly as its twin with "negative" in the sign's place ("wrong negative 1"). Only here,
        // where the number would become one of those: a range's sign ("20-25", "20 -25") was taken above, a scheme
        // ("+4 -1"), a unit of its own ("-20 sawal"), a year, "set-2", "- 1" and "+4" read as before.
        // (fix 8 P-6c b) Only before a small number, 1 to 5: no exam takes 6 or more marks off, so there the dash is a
        // separator, a bullet or a session ("physics -20", "-20", "2024 -25", "-6"), read as before P-6 (b).
        const s = bare[0] - 1;
        if (s >= 0 && MINUS_SIGNS.has(tok(s).t) && !tok(bare[0]).gap && !consumed[s] && (s === 0 || tok(s).gap) && v <= 5) {
            return readMessage({ ...input, tidied: signTwin(tidied as AskTidied, s) });
        }
        // (fix 8 P-8) Not against a unit word of the OTHER kind that no number took: with "How long?" open, "20 ganit
        // ke sawal" is not 20 minutes; with "How big?" open, "20 kuch mast minute" is not 20 questions. The number stays
        // the bare number, as with nothing asked ("20 questions or 20 minutes?"). A unit word is taken when a number
        // bound it, or a numbered question holds it ("sawal no 4"). A one-letter unit standing alone is no unit word:
        // "20 rakho q ki jaldi hai" (q = kyunki), "20 kar do, i m ready" (I'm) still answer the open question.
        // (fix 8 P-8b) The time units here are the minutes and hours units only: a seconds word is no test time
        // ("20, second attempt hai", "20, सेकंड शिफ्ट", "20 ganit ke second" with "How big?" open are 20 questions).
        const untakenUnit = (cats: Cat[]): boolean =>
            cats.some((c) =>
                phrasesOf(c).some(
                    (m) => spanText(tokens, m.from, m.to).length > 1 && !tokens.slice(m.from, m.to).some((_, d) => boundUnit.has(m.from + d) || consumed[m.from + d]),
                ),
            );
        if ((asked === "count" || asked === "size") && !questions && !split.length && per_pick == null && !untakenUnit(["min_unit", "hour_unit"])) {
            change.questions = { kind: "number", n: v, by: "student" };
        } else if (asked === "time" && !time && !untakenUnit(["q_unit"])) {
            change.time = { kind: "total_minutes", value: v, by: "student" };
        } else {
            bare_number = v;
        }
    }

    return {
        by: "phone",
        intent: "build",
        ending: null,
        change,
        unsupported: codes,
        not_found: [],
        choose,
        leftover,
        bare_number,
        small_time: smallTime,
        reply,
        // (fix 8 P-10) The phone's "no" to the filter, for the merge: a scheme's wrong read here, the reading's own history not "wrong".
        ...(schemeWrong.size > 0 && change.history !== "wrong" ? { scheme_wrong: true as const } : {}),
    };
}

// ── readReply: AI reading's form, checked on the phone (contract 5) ─────────

const normText = (s: string) => String(s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const inEnum = <T extends string>(list: readonly T[], v: unknown): T | null => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null);

export type AskReplyInput = { parse: AskForm; sent: AskOutlineSent; tidied: AskTidied; spec: AskSpec; exams: AskExamRef[] };

/** A pick against the outline that was sent (check 10, and check 2 repeated): the row, or null. */
function pickRow(p: AskFormPick | null | undefined, sent: AskOutlineSent): AskRowRef | null {
    if (!p || typeof p !== "object" || !Number.isInteger(p.line)) return null;
    const row = sent.rows[(p.line as number) - 1];
    if (!row) return null;
    if (normText(String(p.name ?? "")) !== normText(row.name)) return null;
    return row;
}

/** AI reading's reply, after the phone's checks 8, 10–12 (contract 5). by: "ai". */
export function readReply(input: AskReplyInput): AskReading {
    const { parse, sent, tidied, spec, exams } = input;
    const out = emptyReading("ai");
    const form: AskForm = parse && typeof parse === "object" ? parse : ({ intent: "unclear" } as AskForm);
    const intent = inEnum(ASK_INTENTS, form.intent) ?? "unclear";
    out.intent = intent;
    if (intent === "distress" || intent === "stress" || intent === "off_topic") {
        out.ending = intent;
        return out;
    }
    const change: AskChange = {};

    // Check 8 / 12: the exam.
    let sameOutline = true;
    if (typeof form.exam === "string") {
        if (form.exam === "other") {
            out.ending = "exam_missing:other";
            return out;
        }
        const e = (exams ?? []).find((x) => x.name === form.exam);
        if (e) {
            change.exam = e;
            if (e.category !== sent.category) sameOutline = false;
        }
    }

    const message = normText(tidied?.text ?? "");
    const occurs = (phrase: string) => {
        const p = normText(phrase);
        return p.length > 0 && message.includes(p);
    };

    // Topics (checks 2–4 and 10): only against the outline that was sent, and only when it is this exam's.
    if (sameOutline && form.topics && typeof form.topics === "object") {
        const t = form.topics;
        const rows = uniqueRows((Array.isArray(t.lines) ? t.lines : []).map((p) => pickRow(p, sent)));
        const except = uniqueRows((Array.isArray(t.except) ? t.except : []).map((p) => pickRow(p, sent)));
        const all = t.all === true;
        const ch = inEnum(ASK_TOPIC_CHANGES, t.change) ?? "replace";
        if (all) change.topics = { change: ch, all: true, rows: [], except };
        else if (rows.length) change.topics = { change: ch, all: false, rows: coverByOutline(rows, sent), except: [] };
    }
    // choose (check 7).
    let choose: AskChoose | null = null;
    const notFound: string[] = [];
    if (sameOutline && form.choose && typeof form.choose === "object" && typeof form.choose.phrase === "string" && occurs(form.choose.phrase)) {
        const rows = uniqueRows((Array.isArray(form.choose.lines) ? form.choose.lines : []).map((p) => pickRow(p, sent)));
        if (rows.length >= ASK_CHOOSE_MIN) choose = { phrase: form.choose.phrase, rows: rows.slice(0, ASK_CHOOSE_MAX) };
        else if (rows.length === 1) {
            // One line left: an ordinary add pick. Never into a "remove" list:
            // that would take away what the student asked to add, so it is
            // dropped there (the function does the same, contract 5 check 7).
            const prev = change.topics;
            if (!prev) change.topics = { change: "add", all: false, rows, except: [] };
            else if (prev.change !== "remove" && !prev.all && !prev.rows.some((r) => r.mkey === rows[0].mkey)) prev.rows = coverByOutline([...prev.rows, rows[0]], sent);
        } else notFound.push(form.choose.phrase);
    }
    // not_found (check 5).
    for (const p of Array.isArray(form.not_found) ? form.not_found : []) {
        if (typeof p === "string" && occurs(p) && !notFound.includes(p)) notFound.push(p);
    }

    // Numbers (check 11).
    const knownN = spec?.questions?.kind === "number" ? spec.questions.n : null;
    const knownMin = spec?.time?.kind === "total_minutes" ? spec.time.value : null;
    const okCount = (v: unknown, known: number | null = null) =>
        Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ASK_FORM_COUNT_MAX && numberTyped(tidied, v as number, { kind: "count", known });
    if (sameOutline && Array.isArray(form.split)) {
        const parts: AskSplitPart[] = [];
        const raw = form.split.filter((s) => s && typeof s === "object");
        for (const s of raw) {
            const row = pickRow(s, sent);
            const q = (s as { questions: unknown }).questions;
            if (!row || !Number.isInteger(q) || (q as number) < 1 || (q as number) > ASK_FORM_COUNT_MAX) continue;
            if (!numberTyped(tidied, q as number, { kind: "count" }) && !numberTyped(tidied, q as number, { kind: "share", parts: raw.length })) continue;
            if (parts.some((x) => x.row.mkey === row.mkey)) continue;
            parts.push({ row, questions: q as number });
        }
        if (parts.length >= 2) change.split = parts;
    }
    if (form.per_pick != null && okCount(form.per_pick)) change.per_pick = form.per_pick as number;
    if (form.all_questions === true) change.questions = { kind: "all", by: "student" };
    else if (form.questions != null && okCount(form.questions, knownN)) change.questions = { kind: "number", n: form.questions as number, by: "student" };
    if (form.time && typeof form.time === "object") {
        const kind = inEnum(ASK_TIME_KINDS, form.time.kind);
        const v = form.time.value;
        if (kind === "none" || kind === "suggested") change.time = { kind, by: "student" };
        else if (kind === "total_minutes" && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ASK_FORM_TIME_MAX && numberTyped(tidied, v as number, { kind: "minutes", known: knownMin })) {
            change.time = { kind, value: v as number, by: "student" };
        } else if (kind === "seconds_per_question" && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ASK_FORM_TIME_MAX && numberTyped(tidied, v as number, { kind: "seconds" })) {
            change.time = { kind, value: v as number, by: "student" };
        }
    }
    // Enums (check 8).
    const mode = inEnum(["exam", "practice"] as const, form.mode);
    if (mode) change.mode = mode;
    const history = inEnum(ASK_HISTORY, form.history);
    if (history) change.history = history;
    const paperType = inEnum(["pyq", "mock"] as const, form.paper_type);
    if (paperType) change.paper_type = paperType;
    const answerType = inEnum(ASK_ANSWER_TYPES, form.answer_type);
    if (answerType) change.answer_type = answerType;
    // Years (check 6), and only years the student typed.
    if (Array.isArray(form.years)) {
        const typed = new Set(tidied?.tokens.filter((t) => t.kind === "num").map((t) => t.n));
        // (review) And the years inside a typed range ("2019-2023", "2020 se 2023").
        const ranges: [number, number][] = [];
        const tks = tidied?.tokens ?? [];
        const isYear = (t: AskToken | undefined) => !!t && t.kind === "num" && /^[0-9]{4}$/.test(t.t) && (t.n as number) >= ASK_YEAR_MIN && (t.n as number) <= ASK_YEAR_MAX;
        for (let i = 0; i + 2 < tks.length; i++) {
            if (isYear(tks[i]) && (tks[i + 1].t === "-" || YEAR_RANGE_WORDS.has(tks[i + 1].t)) && isYear(tks[i + 2]) && (tks[i + 2].n as number) > (tks[i].n as number)) {
                ranges.push([tks[i].n as number, tks[i + 2].n as number]);
            }
        }
        const typedYear = (y: number) => typed.has(y) || ranges.some(([a, b]) => y >= a && y <= b);
        const ys = [...new Set(form.years.filter((y) => Number.isInteger(y) && y >= ASK_YEAR_MIN && y <= ASK_YEAR_MAX && typedYear(y)))].slice(0, ASK_YEARS_MAX);
        if (ys.length) change.years = ys;
    }
    out.change = change;
    out.unsupported = unsupportedOrder((Array.isArray(form.unsupported) ? form.unsupported : []).filter((c) => inEnum(ASK_UNSUPPORTED, c)) as AskUnsupported[]);
    out.not_found = notFound.slice(0, ASK_NOT_FOUND_MAX);
    out.choose = choose;

    // Cannot-do and nothing else: the ending names the first (contract 7.2).
    // (review 2) Not "other" alone: its line is shown "and the reading carries on with the rest" (plan 11.8).
    // "other" is last in ASK_UNSUPPORTED, so the first code is another one whenever there is one.
    // (integration, contract 13.61) The phone's own test: only a topic, a count or a time keeps the reading going;
    // years, a filter or a mode alone do not.
    const substantive = holdsTopicCountOrTime(change, choose, out.not_found);
    const ends = out.unsupported.find((c) => c !== "other");
    if (intent === "build" && ends && !substantive) out.ending = `unsupported:${ends}`;
    return out;
}

/**
 * (integration, contract 13.61) One test decides a cannot-do ending, whoever read the message — the phone's
 * (readMessage: hasTopic, hasCount, hasTime): a topic, a count or a time keeps the reading going; a not-found
 * phrase or a choose counts as a topic. mode, history, paper_type, years and answer_type alone do not.
 */
function holdsTopicCountOrTime(c: AskChange, choose: AskChoose | null, notFound: string[] = []): boolean {
    return !!c.topics || (c.split?.length ?? 0) > 0 || c.per_pick != null || !!c.questions || !!c.time || notFound.length > 0 || !!choose;
}

/**
 * (review 2b, item 3) Every word of the message is a filler ("ek test banao", "make a test", "mujhe test
 * chahiye"; "haan" / "ok", which are fillers while no question is open): a bare request — a test is wanted and
 * nothing is said about it yet. Read with the reader's own phrase table, longest first. A message with no word
 * at all ("?", "..."), a number, or any other word ("nahi", "kam se kam", "sawal no 4", an exam's name) is not one.
 */
export function onlyFillers(tidied: AskTidied): boolean {
    const tokens = tidied?.tokens ?? [];
    const n = tokens.length;
    const cands: Match[] = [];
    for (let i = 0; i < n; i++) cands.push(...phraseMatchesAt(tokens, i));
    const at = resolve(cands, n);
    let words = 0;
    for (let i = 0; i < n; i++) {
        if (tokens[i].kind === "punct") continue;
        words++;
        const p = at[i]?.kind === "phrase" ? at[i]!.phrase! : null;
        if (!p || !(p.cat === "filler" || (p.cat === "reply" && p.value === "yes"))) return false;
    }
    return words > 0;
}

function uniqueRows(rows: (AskRowRef | null)[]): AskRowRef[] {
    const seen = new Set<string>();
    const out: AskRowRef[] = [];
    for (const r of rows) {
        if (!r || seen.has(r.mkey)) continue;
        seen.add(r.mkey);
        out.push(r);
    }
    return out;
}

/** A parent and its child both picked → the parent (by the outline's mkeys: a child's mkey starts with its parent's). */
function coverByOutline(rows: AskRowRef[], sent: AskOutlineSent): AskRowRef[] {
    const order = new Map(sent.rows.map((r, i) => [r.mkey, i]));
    const kept = rows.filter((r) => !rows.some((o) => o.mkey !== r.mkey && r.mkey.startsWith(`${o.mkey}/`)));
    return kept.sort((a, b) => (order.get(a.mkey) ?? 0) - (order.get(b.mkey) ?? 0));
}

// ── mergeReadings (plan 12.4, check 13) ─────────────────────────────────────

/**
 * Numbers and times beside a unit: the phone. Topics, corrections and the
 * words the phone left over: AI reading, after its checks.
 *
 * (review 2, plan 11.14 as the integrator ruled it) A reply is "unclear" when
 * Gemini's own intent is unclear, or when it carried NOTHING AT ALL after the
 * checks (no part of the change, no cannot-do code, no not-found phrase, no
 * choice) — judged on the reply as it arrived, before the bare-number rule
 * below takes a number out of it. Then the phone's left-over words are kept
 * for "Could not understand". A reply that carried something, all of which
 * the phone had already read, is an AGREEMENT: the reading stands as "build"
 * and the left-over words are taken as filler (not reported).
 */
export function mergeReadings(phone: AskReading, ai: AskReading): AskReading {
    if (phone.ending) return phone;
    // (review 2) "other" alone never ends a reading (plan 11.8): an ending handed in that names only it is dropped.
    if (ai.ending === "unsupported:other") ai = { ...ai, ending: null, intent: "build" };
    // (review) AI reading's cannot-do ending is only "a cannot-do and nothing else" (contract 7.2, 4): when the
    // phone read a topic, a count or a time, the reading goes on with the cannot-do line beside it.
    // (integration, contract 13.61) Only those: years, a filter or a mode the phone read do not keep it going.
    const phoneHolds = holdsTopicCountOrTime(phone.change, phone.choose);
    if (ai.ending && ai.ending.startsWith("unsupported:") && phoneHolds) ai = { ...ai, ending: null, intent: "build" };
    if (ai.ending) {
        // (review 2b, R2) A stress, off-topic or cannot-do ending keeps the library exam the message names — the
        // phone's, else the one Gemini named (as pick("exam") below) — so talk.ts settles it and "Which exam?" is
        // never asked after it; distress and the exam endings carry none. (Contract 13.61) A cannot-do ending
        // shows the phone's own codes too, named by the first, exactly as the phone alone ends the same words.
        const settles = ai.ending === "stress" || ai.ending === "off_topic" || ai.ending.startsWith("unsupported:");
        const exam = settles ? (phone.change.exam ?? ai.change?.exam) : undefined;
        let ending = ai.ending;
        let unsupported = ai.unsupported;
        if (ending.startsWith("unsupported:")) {
            unsupported = unsupportedOrder([...phone.unsupported, ...ai.unsupported]);
            const first = unsupported.find((c) => c !== "other");
            if (first) ending = `unsupported:${first}`;
        }
        return { ...emptyReading("ai"), intent: ai.intent, ending, change: exam ? { exam } : {}, unsupported };
    }
    const p = phone.change;
    // What the reply carried, as it arrived (after the checks, before the bare-number rule).
    const carried = Object.keys(ai.change ?? {}).length > 0 || ai.unsupported.length > 0 || ai.not_found.length > 0 || !!ai.choose;
    const a = { ...ai.change };
    // A number the phone holds with no unit is the phone's to ask about (contract 7.3).
    const bare = [phone.bare_number, phone.small_time].filter((x) => x != null);
    if (a.questions?.kind === "number" && bare.includes(a.questions.n) && !p.questions) delete a.questions;
    if (a.time && "value" in a.time && bare.includes(a.time.value) && !p.time) delete a.time;
    if (a.per_pick != null && bare.includes(a.per_pick) && p.per_pick == null) delete a.per_pick;
    // (fix 8 P-10) A "wrong" the phone read as the marking scheme's ("negative marking for wrong answers") is not the filter,
    // whatever Gemini made of it; the merged reading does not carry the phone's note on.
    if (phone.scheme_wrong && a.history === "wrong" && !p.history) delete a.history;

    const change: AskChange = {};
    const pick = <K extends keyof AskChange>(k: K, phoneFirst: boolean) => {
        const pv = p[k];
        const av = a[k];
        const has = (v: unknown) => v !== undefined && !(Array.isArray(v) && v.length === 0);
        const v = phoneFirst ? (has(pv) ? pv : av) : has(av) ? av : pv;
        if (v !== undefined) change[k] = v;
    };
    pick("exam", true);
    pick("topics", false);
    pick("split", true);
    pick("per_pick", true);
    pick("questions", true);
    pick("time", true);
    pick("mode", true);
    pick("history", true);
    pick("paper_type", true);
    pick("years", true);
    pick("answer_type", true);

    const unsupported = unsupportedOrder([...phone.unsupported, ...ai.unsupported]);
    const choose = ai.choose ?? (change.topics === p.topics ? phone.choose : null);
    // Check 13 (review 2): unclear only when Gemini said so, or its reply carried nothing at all.
    const unclear = ai.intent === "unclear" || !carried;
    return {
        by: "ai",
        intent: unclear ? "unclear" : "build",
        ending: null,
        change,
        unsupported,
        not_found: ai.not_found,
        choose,
        leftover: unclear ? phone.leftover : [],
        bare_number: phone.bare_number,
        small_time: phone.small_time,
        reply: phone.reply,
    };
}
