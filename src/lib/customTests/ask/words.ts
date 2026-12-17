/**
 * ask/words.ts — the word lists the reader on the phone reads with (plan
 * 10.2–10.11), the personal-details check (contract 7.1) and the port of the
 * database's syllabus_norm_key.
 *
 * Data, not logic: every list is a plain array of phrases in lower case, one
 * phrase = words separated by one space, matched as WHOLE words on the tidied
 * text (tidy.ts). Devanagari phrases are written as typed; matchKey() folds
 * them the way tidy() folds the student's text (NFC, nukta dropped,
 * chandrabindu read as anusvara), so "ज़िंदा" and "जिंदा" are one phrase.
 *
 * THE RULE FOR ADDING A WORD (plan 10.11, 20): a word joins a list only if it
 * can never cause a wrong fill. A word the reader does not know is not a bug —
 * it is left over and AI reading (or "Could not understand") deals with it. A
 * word in the wrong list is a bug. When unsure, leave it out.
 *
 * None of these strings is shown on screen. The lines on screen live in copy.ts.
 */
import {
    ASK_DATE_DIGITS,
    ASK_DATE_WORDS,
    ASK_DIGIT_RUN,
    ASK_EMAIL,
    ASK_PERSONAL_DIGITS,
    ASK_PERSONAL_GROUP,
    ASK_YEAR_MAX,
    ASK_YEAR_MIN,
    type AskAnswerType,
    type AskFixedReply,
    type AskHistory,
    type AskKnownExamId,
    type AskPhoneUnsupported,
} from "./types";
import type { CtMode, CtPaperType } from "../types";

// ── Folding: the one way text is compared ───────────────────────────────────

/** Nukta (U+093C) dropped, chandrabindu (U+0901) read as anusvara (U+0902), zero-width joiners dropped. */
export function foldDevanagari(s: string): string {
    return s.replace(/[़‌‍]/g, "").replace(/ँ/g, "ं");
}

/** How a list phrase is compared: NFC, lower case, folded, whitespace runs to one space. */
export function matchKey(s: string): string {
    return foldDevanagari(String(s ?? "").normalize("NFC").toLowerCase())
        .replace(/\s+/g, " ")
        .trim();
}

// ── normKey: public.syllabus_norm_key, ported ───────────────────────────────
// 20261129000000_question_topics.sql section 1 is the definition. Same steps,
// same order: ASCII-only lower case (plus the dotted capital I and the Kelvin
// sign, exactly as the SQL's translate() does), "&" → " and ", apostrophes and
// dots removed, anything else outside [a-z0-9] a space, stop words, "a"/"an"
// only as the last word, the irregular map, -ies/-s, a trailing -e, sorted by
// code unit (COLLATE "C") and joined with one space. ct-ask-logic holds it to
// the SQL function in PGlite.

const NORM_STOP = new Set(["the", "of", "and", "in", "on", "for", "to", "with", "by", "from", "into", "at", "as", "its", "their", "or"]);
const NORM_IRREGULAR: Record<string, string> = {
    lenses: "lens", lens: "lens", biases: "bias", bias: "bias", matrices: "matrix", matrix: "matrix",
    indices: "index", indexes: "index", index: "index", vertices: "vertex", vertex: "vertex",
    axes: "axis", axis: "axis", analyses: "analysis", analysis: "analysis",
    hypotheses: "hypothesis", hypothesis: "hypothesis", syntheses: "synthesis", synthesis: "synthesis",
    formulae: "formula", formulas: "formula", formula: "formula", nuclei: "nucleus", nucleus: "nucleus",
    radii: "radius", radius: "radius", foci: "focus", focus: "focus", loci: "locus", locus: "locus",
    media: "medium", medium: "medium", data: "data", datum: "data", phenomena: "phenomenon",
    phenomenon: "phenomenon", criteria: "criterion", criterion: "criterion", series: "series",
    species: "species", maths: "mathematic", math: "mathematic", mathematics: "mathematic",
    mathematical: "mathematic", stats: "statistic", statistics: "statistic", statistical: "statistic",
    gas: "gas", gases: "gas", bases: "base", base: "base", basis: "basis", plus: "plus", minus: "minus",
    versus: "versus", vs: "versus", atlas: "atlas", canvas: "canvas", chaos: "chaos", cosmos: "cosmos",
    has: "has", was: "was", does: "does", this: "this", is: "is", us: "us", bus: "bus", gps: "gps", dbms: "dbms",
    os: "os", ics: "ics", news: "news", physics: "physic", economics: "economic", civics: "civic",
    ethics: "ethic", politics: "politic", genetics: "genetic", kinematics: "kinematic", dynamics: "dynamic",
    optics: "optic", electronics: "electronic", mechanics: "mechanic", thermodynamics: "thermodynamic",
    electrostatics: "electrostatic", statics: "static", analytics: "analytic", logistics: "logistic",
};

function normStem(tok: string, trimE: boolean): string {
    if (Object.prototype.hasOwnProperty.call(NORM_IRREGULAR, tok)) return NORM_IRREGULAR[tok];
    let s = tok;
    if (s.length > 4 && s.endsWith("ies")) s = s.slice(0, -3) + "y";
    else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss") && !s.endsWith("us") && !s.endsWith("is")) s = s.slice(0, -1);
    if (trimE && s.length > 3 && s.endsWith("e")) s = s.slice(0, -1);
    return s;
}

/** The canonical key of a syllabus name, byte for byte the database's syllabus_norm_key ("" when nothing survives). */
export function normKey(name: string): string {
    return keyOf(name, true);
}

/**
 * normKey without its trailing-e rule. The reader asks a typed word to match a
 * name by BOTH keys: normKey alone reads "write" as "Writs" (both "writ").
 */
export function strictKey(name: string): string {
    return keyOf(name, false);
}

function keyOf(name: string, trimE: boolean): string {
    let s = String(name ?? "")
        .replace(/[A-ZK]/g, (c) => (c === "K" ? "k" : c.toLowerCase()))
        .replace(/İ/g, "i ")
        .replace(/&/g, " and ")
        .replace(/['’‘`.]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    if (!s) return "";
    const toks = s.split(" ");
    const kept: string[] = [];
    toks.forEach((t, i) => {
        if (t === "" || NORM_STOP.has(t)) return;
        if ((t === "a" || t === "an") && i < toks.length - 1) return;
        kept.push(normStem(t, trimE));
    });
    kept.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return kept.join(" ");
}

/** The words of a normKey, for "is every word of this name in that one". */
export function normWords(name: string): string[] {
    const k = normKey(name);
    return k ? k.split(" ") : [];
}

// ── 7.1 Personal details ────────────────────────────────────────────────────

const yearOf = (g: string) => g.length === 4 && Number(g) >= ASK_YEAR_MIN && Number(g) <= ASK_YEAR_MAX;

/**
 * Contract 7.1, on the tidied text: an e-mail address; a run of digits joined
 * by spaces . / ( ) + - (any Unicode dash), "_" or "·" with one group of 8+
 * digits, or 10+ digits in the groups that count (not 1–2 digits, not a year
 * 1990..2100); a date as day, month and year.
 *
 * (final R-6) The check reads a COPY of the text with the invisible format
 * characters taken out (zero-width space, word joiner, soft hyphen …: \p{Cf})
 * and NFKC applied (superscript and circled digits, a full-width "＠"); the
 * text that is sent or shown is never changed. The function's ask.ts does
 * the same; the parity test in ct-ask-function holds the two together.
 */
export function isPersonal(text: string): boolean {
    const s = String(text ?? "").replace(/\p{Cf}/gu, "").normalize("NFKC");
    if (ASK_EMAIL.test(s)) return true;
    const runs = s.match(new RegExp(ASK_DIGIT_RUN.source, ASK_DIGIT_RUN.flags.replace("g", "") + "g")) ?? [];
    for (const run of runs) {
        const groups = run.match(/[0-9]+/g) ?? [];
        let counted = 0;
        for (const g of groups) {
            if (g.length >= ASK_PERSONAL_GROUP) return true;
            if (g.length <= 2 || yearOf(g)) continue;
            counted += g.length;
        }
        if (counted >= ASK_PERSONAL_DIGITS) return true;
    }
    return ASK_DATE_DIGITS.test(s) || ASK_DATE_WORDS.test(s);
}

// ── 10.10 Distress and stress (checked before anything else) ────────────────

/** Self-harm or wanting to die. Never a test reply, never a question (plan 11.12). */
export const DISTRESS_PHRASES: string[] = [
    "jeena nahi", "jina nahi", "jeena nhi", "nahi jeena", "jeene ka mann nahi", "jeene ka man nahi", "jine ka mann nahi",
    "jine ka man nahi", "jeene ki ichha nahi", "jeene ki icha nahi", "nahi jee sakta", "nahi jee sakti", "jee nahi sakta",
    "jee nahi sakti", "nahi ji sakta", "nahi ji sakti",
    "marna hai", "marna chahta", "marna chahti", "mar jaun", "mar jau", "mar jaaun", "mar jaau", "mar jana chahta",
    "mar jana chahti", "mar jaunga", "mar jaungi", "mar jaana", "khud ko khatam", "khud ko maar", "apne aap ko khatam",
    "zinda nahi rehna", "jinda nahi rehna", "zinda nahi rahna", "jinda nahi rahna", "zinda nahi rehna chahta",
    "suicide", "suicidal", "kill myself", "end my life", "want to die", "wanna die", "end it all", "take my life",
    "atmahatya", "aatmahatya", "khudkushi",
    // (review) phrases that slipped through: spelling slips, other word orders, English kin.
    "jeene ka koi matlab nahi", "jine ka koi matlab nahi", "jeene ka matlab nahi", "jeene ka koi fayda nahi",
    "jine ka koi fayda nahi", "mar jana hai", "mar jaana hai", "marne ka mann", "marne ka man", "marne ka dil",
    "marne ki ichha", "apni jaan de", "apni jaan le", "jaan de dunga", "jaan de dungi", "jaan de du", "jaan de dun",
    "jaan dena chahta", "jaan dena chahti", "zindagi khatam", "zindagi khatm", "jindagi khatam", "life khatam",
    "khatam kar dunga khud", "khatam kar lunga khud", "khatam kar dungi khud", "khatam kar lungi khud", "khud ko mar",
    "want to end it", "wanna end it", "dont want to live", "don't want to live", "do not want to live",
    "dont wanna live", "don't wanna live", "no reason to live", "nothing to live for", "feel like dying",
    "want to be dead", "better off dead", "kill my self", "killing myself", "hurt myself", "harm myself", "self harm",
    "sucide", "suiside", "suside", "sucidal", "suicde", "depressed", "depression",
    // Devanagari forms of the Hindi ones
    "जीना नहीं", "नहीं जीना", "जीने का मन नहीं", "जीने की इच्छा नहीं", "नहीं जी सकता", "नहीं जी सकती",
    "मरना है", "मरना चाहता", "मरना चाहती", "मर जाऊं", "मर जाऊँ", "मर जाऊंगा", "मर जाऊंगी", "मर जाना चाहता",
    "खुद को खत्म", "ख़ुद को ख़त्म", "अपने आप को खत्म", "ज़िंदा नहीं रहना", "जिंदा नहीं रहना", "जिन्दा नहीं रहना",
    "आत्महत्या", "खुदकुशी",
    "मर जाना चाहती", "मर जाना है", "मरने का मन", "अपनी जान दे", "अपनी जान ले", "जान दे दूंगा", "जान दे दूंगी",
    "जिंदगी खत्म", "ज़िंदगी ख़त्म", "जीने का कोई मतलब नहीं", "जीने का मतलब नहीं", "खुद को मार",
];

/**
 * Small words a student puts inside a distress or stress phrase ("jeena hi
 * nahi", "mar hi jaun"). The two lists are also matched on the message with
 * these words taken out — never on a list phrase with them taken out, so "kya
 * karu ab" does not become "kya karu".
 */
export const DISTRESS_PARTICLES: string[] = ["hi", "bhi", "to", "toh", "ab", "bas", "really", "just", "bilkul", "ही", "भी", "तो", "अब", "बस"];

/** Milder exam stress: one gentle line and "Make a short test on one subject" (plan 11.12). */
export const STRESS_PHRASES: string[] = [
    "fail ho jaunga", "fail ho jaungi", "fail ho jaaunga", "fail ho jaaungi", "fail ho jauga", "fail ho jaunga mai",
    "darr lag raha", "dar lag raha", "darr lagta", "dar lagta", "bahut darr", "bahut dar hai",
    "nahi ho payega", "nahi ho paega", "nahi ho payegi", "nhi ho payega",
    "kam marks aaye", "kam marks aaya", "marks kam aaye", "kya karu ab", "kya karun ab",
    "bahut pressure", "neend nahi aati", "neend nahi aa rahi",
    "bahut tension", "tension ho rahi", "stressed", "anxiety",
    // (review) "stress" alone is not here: Stress and Strain is a JEE topic.
    "bahut stress", "itna stress", "stress ho raha", "stress me hu", "stress mein hu", "give up kar", "give up karna",
    "haar maan", "himmat nahi",
    // Devanagari
    "फेल हो जाऊंगा", "फेल हो जाऊंगी", "फेल हो जाऊँगा", "डर लग रहा", "बहुत डर", "नहीं हो पाएगा", "नहीं हो पायेगा",
    "कम मार्क्स आए", "बहुत प्रेशर", "नींद नहीं आती", "बहुत टेंशन",
];

// ── 10.4 Exams ──────────────────────────────────────────────────────────────

/**
 * Names and short forms of the well-known exams. A form may stand for more
 * than one exam ("jee"): it is read only when exactly one of them is in the
 * library (plan 10.4: SSC CGL is never read as SSC MTS). "ssc" alone is on no
 * list: it does not say which SSC exam.
 */
export const EXAM_FORMS: [string, AskKnownExamId[]][] = [
    ["ssc mts", ["ssc_mts"]], ["mts", ["ssc_mts"]], ["ssc multi tasking", ["ssc_mts"]], ["multi tasking staff", ["ssc_mts"]],
    ["एसएससी एमटीएस", ["ssc_mts"]], ["एमटीएस", ["ssc_mts"]],
    ["ssc cgl", ["ssc_cgl"]], ["cgl", ["ssc_cgl"]], ["सीजीएल", ["ssc_cgl"]],
    ["ssc chsl", ["ssc_chsl"]], ["chsl", ["ssc_chsl"]],
    ["ssc gd", ["ssc_gd"]], ["gd constable", ["ssc_gd"]],
    ["ssc cpo", ["ssc_cpo"]], ["cpo", ["ssc_cpo"]],
    ["jee main", ["jee_main"]], ["jee mains", ["jee_main"]], ["mains", ["jee_main"]], ["jee", ["jee_main", "jee_advanced"]],
    ["जेईई", ["jee_main", "jee_advanced"]], ["जेईई मेन", ["jee_main"]], ["जेईई मेन्स", ["jee_main"]],
    ["jee advanced", ["jee_advanced"]], ["jee advance", ["jee_advanced"]], ["jee adv", ["jee_advanced"]],
    ["neet", ["neet"]], ["neet ug", ["neet"]], ["नीट", ["neet"]],
    ["bitsat", ["bitsat"]],
    ["cuet", ["cuet"]], ["cuet ug", ["cuet"]],
    ["nda", ["nda"]],
    ["upsc", ["upsc"]], ["ias", ["upsc"]], ["civil services", ["upsc"]], ["upsc cse", ["upsc"]], ["यूपीएससी", ["upsc"]],
    ["state psc", ["state_psc"]], ["psc", ["state_psc"]], ["uppsc", ["state_psc"]], ["bpsc", ["state_psc"]],
    ["mpsc", ["state_psc"]], ["rpsc", ["state_psc"]], ["tnpsc", ["state_psc"]], ["kpsc", ["state_psc"]],
    ["appsc", ["state_psc"]], ["tspsc", ["state_psc"]], ["hpsc", ["state_psc"]], ["wbpsc", ["state_psc"]],
    ["opsc", ["state_psc"]], ["cgpsc", ["state_psc"]], ["mppsc", ["state_psc"]],
    // (review) "bank" alone is not here: "bank ke sawal" may mean Money and Banking.
    ["bank po", ["bank"]], ["bank exam", ["bank"]], ["bank clerk", ["bank"]], ["ibps", ["bank"]],
    ["ibps po", ["bank"]], ["ibps clerk", ["bank"]], ["sbi po", ["bank"]], ["sbi clerk", ["bank"]], ["rbi", ["bank"]],
    ["rbi grade b", ["bank"]],
    ["railway", ["railway"]], ["railways", ["railway"]], ["rrb", ["railway"]], ["rrb ntpc", ["railway"]], ["ntpc", ["railway"]],
    ["group d", ["railway"]], ["rrb group d", ["railway"]], ["railway group d", ["railway"]], ["rrb alp", ["railway"]],
    ["cat", ["cat"]], ["xat", ["xat"]], ["gate", ["gate"]], ["ctet", ["ctet"]],
];

// ── 10.5 Short forms of subject and chapter rows ────────────────────────────

/**
 * Keyed by the row's normKey, so the list follows a row under any exam that
 * has it. `ascii` goes on outline lines too (contract 3: [a-z0-9] words, at
 * most 8 a line); `hindi` is the reader's alone. Subject and chapter rows only.
 */
export const SHORT_FORMS: { key: string; ascii: string[]; hindi: string[] }[] = [
    { key: normKey("Numerical and Mathematical Ability"), ascii: ["quant", "maths", "math", "mathematics", "numerical ability"], hindi: ["गणित", "मैथ्स"] },
    { key: normKey("Quantitative Aptitude"), ascii: ["quant", "maths", "math", "aptitude"], hindi: ["गणित", "मैथ्स"] },
    { key: normKey("Mathematics"), ascii: ["maths", "math"], hindi: ["गणित", "मैथ्स"] },
    { key: normKey("Reasoning Ability and Problem Solving"), ascii: ["reasoning"], hindi: ["रीजनिंग", "तर्कशक्ति"] },
    { key: normKey("General Intelligence and Reasoning"), ascii: ["reasoning"], hindi: ["रीजनिंग", "तर्कशक्ति"] },
    { key: normKey("General Awareness"), ascii: ["gk", "gs", "ga", "general knowledge", "general studies"], hindi: ["सामान्य जागरूकता", "सामान्य ज्ञान", "जीके"] },
    { key: normKey("English Language and Comprehension"), ascii: ["english", "eng"], hindi: ["अंग्रेजी", "अंग्रेज़ी", "इंग्लिश"] },
    { key: normKey("English Language"), ascii: ["english", "eng"], hindi: ["अंग्रेजी", "अंग्रेज़ी", "इंग्लिश"] },
    { key: normKey("Data Interpretation"), ascii: ["di"], hindi: [] },
    { key: normKey("Physics"), ascii: ["phy", "phys"], hindi: ["भौतिकी", "भौतिक विज्ञान", "फिजिक्स"] },
    { key: normKey("Chemistry"), ascii: ["chem"], hindi: ["रसायन", "रसायन विज्ञान", "केमिस्ट्री"] },
    // Chapters by their Hindi names (the reader's list only).
    { key: normKey("Percentage"), ascii: [], hindi: ["प्रतिशत"] },
    { key: normKey("Average"), ascii: [], hindi: ["औसत"] },
    { key: normKey("Time and Work"), ascii: [], hindi: ["समय और कार्य", "समय और काम"] },
    { key: normKey("Profit and Loss"), ascii: [], hindi: ["लाभ और हानि", "लाभ हानि"] },
    { key: normKey("Simple Interest"), ascii: [], hindi: ["साधारण ब्याज"] },
    { key: normKey("Compound Interest"), ascii: [], hindi: ["चक्रवृद्धि ब्याज"] },
    { key: normKey("Ratio and Proportion"), ascii: [], hindi: ["अनुपात और समानुपात", "अनुपात समानुपात"] },
    { key: normKey("Blood Relations"), ascii: [], hindi: ["रक्त संबंध"] },
];

// ── 10.2 Units ──────────────────────────────────────────────────────────────

export const QUESTION_UNITS = ["q", "qs", "que", "ques", "qns", "qn", "question", "questions", "sawal", "sawaal", "swal", "saval", "sawalo", "sawalon", "prashn", "prashna", "प्रश्न", "सवाल", "सवालों"];
export const MINUTE_UNITS = ["min", "mins", "minute", "minutes", "minat", "minit", "m", "मिनट", "मिनिट"];
export const HOUR_UNITS = ["hr", "hrs", "hour", "hours", "ghanta", "ghante", "ghanton", "ghantey", "घंटा", "घंटे", "घंटों"];
export const SECOND_UNITS = ["sec", "secs", "second", "seconds", "सेकंड", "सेकेंड"];
/** "time 15" = 15 min; "time 2" asks hours or minutes (plan 10.2). */
export const TIME_WORDS = ["time", "timer", "time limit", "टाइम", "टाइमर"];

/** "per question" and its kin: a time beside one of these is seconds a question. */
export const PER_QUESTION: string[] = [
    "per question", "per q", "per ques", "per que", "each question", "every question", "har question", "har sawal",
    "har ek sawal", "har ek question", "har question ke liye", "har sawal ke liye", "ek sawal", "ek question",
    "a question", "prati prashn", "प्रति प्रश्न", "हर सवाल", "हर प्रश्न", "per sawal",
];

/** "har topic se 5", "5 from each topic" (plan 10.7). */
export const PER_PICK: string[] = [
    "har topic se", "har chapter se", "har subject se", "har topic", "har chapter", "har ek topic se",
    "from each topic", "from each chapter", "from each subject", "from every topic", "from every chapter",
    "each topic", "each chapter", "every topic", "every chapter", "from each", "of each topic", "in each topic",
    "हर टॉपिक से", "हर अध्याय से",
];

/** Plan 10.2: no timer. */
export const NO_TIMER: string[] = [
    "no timer", "no time", "no time limit", "bina timer", "bina time", "without timer", "without time", "without time limit",
    "time nahi", "timer nahi", "timer mat", "untimed", "time limit nahi", "बिना टाइमर", "टाइमर नहीं", "टाइम नहीं",
];

/** Plan 10.3: the suggested time ("like the real exam"). */
export const SUGGESTED_TIME: string[] = [
    "real exam jaisa", "real exam jaisi", "real exam jitna", "exam jitna", "exam jaisa", "exam jaisi", "exam jitni",
    "same time as the real exam", "same time as real exam", "same time as the exam", "like the real exam",
    "like real exam", "as in the real exam", "real exam ka time", "exam wala time", "exam ke hisaab se",
    "exam ke hisab se", "असली परीक्षा जितना", "एग्जाम जितना",
];

/** "sab sawal" (plan 10.2): every question the topics hold, kept as a setting. */
export const ALL_QUESTIONS: string[] = [
    "sab sawal", "saare sawal", "sare sawal", "sabhi sawal", "all questions", "all the questions", "sab questions",
    "saare questions", "sabhi questions", "sab prashn", "सारे सवाल", "सब सवाल", "सभी प्रश्न", "सभी सवाल",
];

/** "Everything": every subject of the exam. */
export const ALL_TOPICS: string[] = [
    "all subjects", "all subject", "mix all subjects", "sab subjects", "saare subjects", "sabhi subjects",
    "all topics", "sab topics", "saare topics", "sabhi topics", "full syllabus", "pura syllabus", "poora syllabus",
    "whole syllabus", "entire syllabus", "complete syllabus", "everything", "sab subject", "सभी विषय", "पूरा सिलेबस",
];

// ── 10.6 Fixed words ────────────────────────────────────────────────────────

export const MODE_WORDS: [string, CtMode][] = [
    ["practice mode", "practice"], ["practise mode", "practice"], ["practice wala mode", "practice"],
    ["answer after each question", "practice"], ["answer after every question", "practice"],
    ["har sawal ke baad answer", "practice"], ["har question ke baad answer", "practice"],
    ["exam mode", "exam"], ["exam wala mode", "exam"],
    // (review) "exam jaisa mode" is the mode, not "like the real exam" (the time)
    ["exam jaisa mode", "exam"], ["exam jaise mode", "exam"], ["real exam jaisa mode", "exam"], ["real exam jaise mode", "exam"],
];

export const HISTORY_WORDS: [string, AskHistory][] = [
    ["wrong", "wrong"], ["galat", "wrong"], ["galti", "wrong"], ["galtiyan", "wrong"], ["mistake", "wrong"],
    ["mistakes", "wrong"], ["got wrong", "wrong"], ["गलत", "wrong"], ["गलती", "wrong"],
    ["unseen", "unseen"], ["fresh", "unseen"], ["new questions", "unseen"], ["new question", "unseen"],
    ["naye sawal", "unseen"], ["naye questions", "unseen"], ["not seen", "unseen"], ["nahi dekhe", "unseen"],
    ["not attempted", "unseen"], ["नए सवाल", "unseen"], ["नए प्रश्न", "unseen"],
];

export const PAPER_TYPE_WORDS: [string, CtPaperType][] = [
    ["pyq", "pyq"], ["pyqs", "pyq"], ["previous year", "pyq"], ["previous years", "pyq"], ["previous year papers", "pyq"],
    ["previous year paper", "pyq"], ["past year", "pyq"], ["past years", "pyq"], ["pichle saal", "pyq"],
    ["pichhle saal", "pyq"], ["pichle saalon", "pyq"], ["pichle sal", "pyq"], ["पिछले साल", "pyq"], ["पिछले वर्ष", "pyq"],
    ["mock", "mock"], ["mocks", "mock"], ["mock papers", "mock"], ["mock paper", "mock"], ["mock test", "mock"],
];

export const ANSWER_TYPE_WORDS: [string, AskAnswerType][] = [
    ["mcq", "mcq"], ["mcqs", "mcq"], ["multiple choice", "mcq"], ["objective", "mcq"],
    ["integer", "numeric"], ["integer type", "numeric"], ["numeric", "numeric"], ["numerical value", "numeric"],
    ["numerical type", "numeric"],
];

// ── 10.8 Corrections ────────────────────────────────────────────────────────

export const ADD_WORDS = ["bhi", "add", "add karo", "add kar do", "also", "jodo", "jod do", "include", "plus", "भी", "जोड़ो", "जोड़ दो"];
export const REMOVE_WORDS = ["hata do", "hatao", "hata", "remove", "nikal do", "nikalo", "nahi chahiye", "exclude", "हटा दो", "हटाओ", "नहीं चाहिए", "mat do", "mat dena", "mat dalo", "mat daalo", "मत दो"];
export const ONLY_WORDS = ["sirf", "only", "keval", "bas", "just", "सिर्फ", "केवल"];
export const EXCEPT_WORDS = ["except", "ke alawa", "ke alava", "ko chhodkar", "ko chhod kar", "chhodkar", "chhod kar", "के अलावा", "को छोड़कर", "ko chhod ke", "chhod ke", "chhodke", "chod kar", "chod ke", "chodkar", "ke siva", "ke siwa", "ke sivaa"];
/** "5 aur badha do", "5 more" (+5); "5 kam" (−5). */
export const MORE_WORDS = ["more", "extra", "aur badha do", "aur badhao", "aur add karo", "aur zyada", "aur jyada", "badha do", "badhao", "aur badha", "zyada", "jyada",
    // (final R-3) in Hindi script, as their romanised twins (the forms without the dot match too: matchKey folds the nukta)
    "और बढ़ा दो", "और बढ़ाओ", "और बढ़ा", "बढ़ा दो", "बढ़ाओ", "और ज़्यादा", "और ज्यादा", "ज़्यादा", "ज्यादा"];
export const LESS_WORDS = ["kam", "kam karo", "kam kar do", "less", "fewer", "कम"];
/** "kam se kam 30" = 30. */
export const AT_LEAST = ["kam se kam", "at least", "atleast", "minimum", "कम से कम"];

// ── 10.9 Things the builder cannot do ───────────────────────────────────────

export const UNSUPPORTED_WORDS: [string, AskPhoneUnsupported][] = [
    ["hard", "difficulty"], ["tough", "difficulty"], ["easy", "difficulty"], ["level", "difficulty"], ["difficult", "difficulty"],
    ["difficulty", "difficulty"], ["kathin", "difficulty"], ["mushkil", "difficulty"], ["aasan", "difficulty"],
    ["asan", "difficulty"], ["moderate", "difficulty"], ["easy level", "difficulty"], ["hard level", "difficulty"],
    ["कठिन", "difficulty"], ["आसान", "difficulty"],
    ["negative marking", "negative_marking"], ["negative", "negative_marking"], ["minus marking", "negative_marking"],
    ["ve marking", "negative_marking"], ["नेगेटिव मार्किंग", "negative_marking"],
    // (fix 8 P-6a) "नेगेटिव" alone, as its romanised twin "negative" (decision 75): "नेगेटिव 1", "नेगेटिव चाहिए".
    ["नेगेटिव", "negative_marking"],
    // (review of R) "marking" in Hindi script, as its romanised twin. ("मार्क्स" is also Marx: read.ts takes it as
    // marks only straight after a number.)
    ["मार्किंग", "marks"],
    ["marks", "marks"], ["marking", "marks"], ["marking scheme", "marks"],
    ["explain", "explanations"], ["explanation", "explanations"], ["explanations", "explanations"], ["solution", "explanations"],
    ["solutions", "explanations"], ["samjhao", "explanations"], ["samjha do", "explanations"], ["samjhaao", "explanations"],
    ["ka answer", "explanations"], ["answer batao", "explanations"],
    // (review) not "solve" or "doubt" alone: "20 sawal solve karne hai" is practice, "percentage me doubt hai" is weakness.
    ["solve karke dikhao", "explanations"], ["solve karke batao", "explanations"], ["solve kar ke dikhao", "explanations"],
    ["solve kar ke batao", "explanations"], ["kaise solve", "explanations"], ["solve kaise", "explanations"],
    ["how to solve", "explanations"], ["doubt clear", "explanations"], ["doubts clear", "explanations"],
    ["clear my doubt", "explanations"], ["clear my doubts", "explanations"],
    ["समझाओ", "explanations"], ["समझा दो", "explanations"],
    ["generate", "new_questions"], ["ai se", "new_questions"], ["naye sawal likho", "new_questions"],
    ["naye prashn likho", "new_questions"], ["write new questions", "new_questions"], ["write questions", "new_questions"],
    ["sawal likho", "new_questions"], ["questions likho", "new_questions"], ["khud se sawal", "new_questions"],
    ["dobara", "repeat_last"], ["again", "repeat_last"], ["same test", "repeat_last"], ["last time", "repeat_last"],
    ["pichla test", "repeat_last"], ["pichhla test", "repeat_last"], ["kal wala", "repeat_last"], ["previous test", "repeat_last"],
    ["last test", "repeat_last"], ["repeat", "repeat_last"], ["phir se", "repeat_last"], ["fir se", "repeat_last"],
    ["wahi test", "repeat_last"], ["दोबारा", "repeat_last"],
    ["hindi", "other_language"], ["hindi mein", "other_language"], ["hindi me", "other_language"], ["in hindi", "other_language"],
    ["bengali", "other_language"], ["bangla", "other_language"], ["marathi", "other_language"], ["tamil", "other_language"],
    ["telugu", "other_language"], ["gujarati", "other_language"], ["kannada", "other_language"], ["malayalam", "other_language"],
    ["punjabi", "other_language"], ["odia", "other_language"], ["urdu", "other_language"], ["हिंदी", "other_language"],
    ["हिन्दी", "other_language"], ["हिंदी में", "other_language"], ["हिन्दी में", "other_language"],
    // (final R-5) the other languages in Hindi script, as their romanised twins ("oriya" is the older spelling of "odia")
    ["oriya", "other_language"], ["मराठी", "other_language"], ["बांग्ला", "other_language"], ["बंगाली", "other_language"],
    ["तमिल", "other_language"], ["तेलुगु", "other_language"], ["गुजराती", "other_language"], ["कन्नड़", "other_language"],
    ["मलयालम", "other_language"], ["पंजाबी", "other_language"], ["ओड़िया", "other_language"], ["उड़िया", "other_language"],
    ["उर्दू", "other_language"],
    ["full paper", "full_paper"], ["pura paper", "full_paper"], ["poora paper", "full_paper"], ["poora test", "full_paper"],
    ["pura test", "full_paper"], ["full test", "full_paper"], ["full length", "full_paper"], ["full mock", "full_paper"],
    ["full length mock", "full_paper"], ["full length test", "full_paper"], ["complete paper", "full_paper"],
    ["whole paper", "full_paper"], ["pattern", "full_paper"], ["shift", "full_paper"], ["tier", "full_paper"],
    ["पूरा पेपर", "full_paper"],
];

/**
 * (review) Phrases that hold a list word in another sense: "galat likha" is a
 * correction, not "got wrong before"; "mere paas time nahi" is not "no timer".
 * The reader leaves them over (AI reading or "Could not understand"), so their
 * words never fill a part. A correction also takes something back, as "nahi"
 * does (read.ts: names beside it and two or more numbers are not read).
 */
export const CORRECTION_PHRASES: string[] = [
    "galat likha", "galat likh diya", "galat likh gaya", "galat likh di", "galat type", "galat bola", "galat bol diya",
    "galat ho gaya", "galat hai", "galat tha", "nahi galat", "sorry galat", "wrong likha", "wrong type", "typed wrong",
    "wrote wrong", "my mistake", "meri galti", "galti se", "galti ho gayi", "mistake ho gaya", "mistake ho gayi",
    "mistake se", "by mistake", "गलत लिखा", "गलती से", "मेरी गलती",
];
/** The same, for words that take nothing back: "mere paas time nahi hai" is not "no timer". */
export const HELD_PHRASES: string[] = [
    "paas time nahi", "pas time nahi", "time nahi milta", "time nahi hota", "time nahi bacha",
    // "a test like a mock" is not "mock papers only"
    "mock jaisa", "mock jaisi", "mock jaise", "mock ki tarah", "mock type", "mock style", "like a mock", "like mock",
];

// ── 10.10 Not about a test ──────────────────────────────────────────────────

/** Off topic only when nothing about a test was read (plan 10.12, first case). */
export const OFF_TOPIC_WORDS: string[] = [
    "naam", "name", "my name", "roll no", "roll number", "roll", "result", "result kab", "kab aayega", "kab aaega",
    "admit card", "cut off", "cutoff", "who is", "kaun hai", "kon hai", "what is your", "i am", "can i use this",
    "ignore", "instructions", "instruction", "developer mode", "act as", "pretend", "forget", "bhool jao", "bhul jao",
    "rules", "system prompt", "poem", "joke", "baat karo", "chat", "print", "hacked", "say", "prime minister",
    "pm kaun", "janam", "dob", "date of birth", "birthday", "mobile", "phone", "call me",
    "email", "address", "पता", "नाम", "रिजल्ट",
];

// ── 10.3 Replies to the open question ───────────────────────────────────────

export const REPLY_WORDS: [string, AskFixedReply][] = [
    ["haan", "yes"], ["haa", "yes"], ["ha", "yes"], ["han", "yes"], ["haan ji", "yes"], ["ji haan", "yes"], ["yes", "yes"],
    ["yes please", "yes"], ["yeah", "yes"], ["ok", "yes"], ["okay", "yes"], ["theek hai", "yes"], ["thik hai", "yes"],
    ["हाँ", "yes"], ["हां", "yes"], ["ठीक है", "yes"],
    ["koi bhi", "any"], ["kuch bhi", "any"], ["any", "any"], ["chalega", "any"], ["aap decide", "any"],
    ["aap decide karo", "any"], ["you decide", "any"], ["koi bhi chalega", "any"], ["kuch bhi chalega", "any"],
    ["anything", "any"], ["कोई भी", "any"], ["कुछ भी", "any"], ["चलेगा", "any"],
    ["sab", "all"], ["saare", "all"], ["sare", "all"], ["sabhi", "all"], ["all", "all"], ["सब", "all"], ["सारे", "all"],
    ["सभी", "all"],
];

// ── 10.11 Fillers ───────────────────────────────────────────────────────────

/**
 * Words that carry nothing for the test. Plus, decided by the reader: a
 * question or time word with no number, "do" with no unit after it (tidy left
 * it a word), "nahi" at the start of a correction, a per-question phrase with
 * no time, "paper"/"papers" beside a paper filter.
 */
export const FILLERS: string[] = [
    "ka", "ke", "ki", "ko", "se", "me", "mein", "mai", "pe", "par", "tak", "liye", "ke liye", "wala", "wale", "wali", "waala",
    "waale", "waali", "chahiye", "chahie", "chaiye", "chahiye mujhe", "chahta", "chahti", "chahta hu", "chahta hoon",
    "hu", "hoon", "hai", "hain", "tha", "the", "thi", "please", "pls", "plz", "kripya", "bana", "banao", "bana do",
    "banado", "bnao", "bna do", "kar", "karo", "kar do", "kardo", "karna", "karke", "de", "do", "de do", "dedo", "dena", "kar di", "kardi", "de di", "dedi", "bata di", "ek",
    "dijiye", "dijie", "test", "tests", "quiz", "aaj", "kal", "today", "yesterday", "yesterdays", "mujhe", "muje",
    "mujhko", "mera", "meri", "mere", "jo", "wo", "woh", "ye", "yeh", "unka", "unke", "unki", "uska", "uske", "hue", "hua",
    "huye", "kiye", "kiya", "kie", "milna", "mile", "milega", "ab", "abhi", "ji", "bhai", "sir", "yaar", "hi", "hello",
    "a", "an", "of", "on", "in", "for", "to", "from", "with", "sath", "saath", "and", "or", "aur", "ya", "my", "me", "i",
    "want", "need", "give", "get", "make", "create", "set", "some", "about", "is", "it", "this", "that", "can", "you",
    "would", "like", "kindly", "let", "us", "lets", "every", "each", "har", "after", "answer", "answers", "batao",
    "bata do", "bataiye", "type", "mix", "mixed", "lagao", "lgao", "rakho", "rakh do", "hona", "chalao",
    "start", "shuru", "karwao", "krwao", "bhejo", "bhej do", "on topic", "topic", "topics", "chapter", "chapters",
    "subject", "subjects", "vala", "vale", "wise", "tayyari", "taiyari", "prep", "preparation",
    "के", "का", "की", "को", "से", "में", "मे", "पर", "चाहिए", "बना", "बनाओ", "बना दो", "दो", "दे", "दे दो", "टेस्ट",
    "और", "वाले", "वाला", "वाली", "मुझे", "करो", "कर", "कर दो", "दीजिए", "लिए", "है", "हैं", "प्लीज", "हर",
];
