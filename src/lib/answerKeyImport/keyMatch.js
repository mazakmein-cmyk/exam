/**
 * keyMatch.js — lays an uploaded answer key over the paper's questions and
 * says, row by row, what saving it would do.
 *
 * WHY the question's type reads the key, and the key can change the type: the
 * printed key uses one notation for everything. "(4)" on a choice question is
 * option 4; "(4)" on a numeric question is the number 4. Gemini guesses a kind
 * per answer, but it cannot see our questions, so its guess is a hint at most.
 * Here every answer is first read through the QUESTION'S OWN TYPE: option
 * numbers become the stored option INDEX ("4" → "3"), typed answers are kept
 * as printed. When the value CANNOT be read that way ("2035" on a four-option
 * question; "34" on an import's placeholder, a "single" row whose two options
 * are sentinel strings; two options on a single-choice question; "b" on a
 * numeric question that has options) the key wins: the row is planned with a
 * change of TYPE and answer (`retype`), shown on the review in plain words
 * ("becomes a numeric question; its 2 placeholder options are removed") and
 * saved together. Options left on a numeric or text question (the question
 * editor keeps them when a type is switched by hand, blank slots included)
 * go the same way, since the exam screen draws a row's options whenever it
 * has any slot. A fraction ("3/4") makes a text question, never a numeric
 * one, and on a numeric question it is a conflict: the exam screen's number
 * box cannot take a slash, so such a key could never be given. What the key
 * cannot settle (a word on a choice question, a letter on a numeric question
 * with no options) stays a conflict the creator sees, never a silent write.
 *
 * WHY pairing is a strategy and not a lookup: production papers number their
 * questions two ways — straight through (1-75 across three subjects) or
 * restarting in every section (Physics 1-30, Chemistry 1-30). A key may carry
 * section headings or not. `planAnswerKey` picks the one pairing the paper and
 * the key agree on and refuses to guess when they do not (strategy "none").
 *
 * "Same" is judged the way the grid and the grader read a key
 * (lib/answerKey.js, lib/answerNormalize.js), so a legacy "C" that already
 * marks option 3 is not rewritten, and planning a saved plan again sets
 * nothing.
 *
 * Pure: no React, no Supabase. Plain JS with JSDoc so the app imports it as
 * TypeScript (allowJs) and the .mjs tests import this very file.
 */
import { hasAnswerKey, resolveAnswerIndexes } from "../answerKey.js";
import { normalizeAnswerText } from "../answerNormalize.js";
import { compactRanges, nameKey } from "./keyDoc.js";

/** @typedef {import("./keyDoc.js").KeyEntry} KeyEntry */
/** @typedef {import("./keyDoc.js").KeyDoc} KeyDoc */
/** @typedef {'set'|'same'|'conflict'|'blank'|'missing'|'excluded'} RowStatus */
/** @typedef {'single'|'multi'|'numeric'|'text'} AnswerType */
/**
 * A change of the question's type that saves with the answer. `clearOptions`
 * is true exactly when `to` is numeric or text: the options (and option
 * images) go, or the exam screen would keep showing them. `from` equals `to`
 * when only leftover options go (a numeric question that still had some).
 * @typedef {{ from: string, to: AnswerType, clearOptions: boolean }} Retype
 */
/**
 * @typedef {{ question: any, sectionName: string, entry: KeyEntry|null, status: RowStatus,
 *   value?: string|string[], oldLabel: string|null, newLabel?: string, reason?: string, note?: string, retype?: Retype }} PlanRow
 */
/** @typedef {{ n: number, raw: string, label: string|null }} Unmatched */
/**
 * @typedef {{ rows: PlanRow[], unmatched: Unmatched[], strategy: 'global'|'sections'|'positional'|'none',
 *   counts: { set: number, same: number, conflict: number, blank: number, missing: number, excluded: number, unmatched: number, matched: number, retyped: number },
 *   notes: string[], error: string|null, numbering: 'global'|'restart', sectionCount: number }} Plan
 */

export const RESTART_NO_HEADINGS_ERROR =
  'This paper restarts the numbering in each section, but the key has no section headings. Upload a key that shows the headings (or add "sections" to the JSON).';

// ── Question reading ─────────────────────────────────────────────────────

const VISIBLE_MARKUP_RE = /<(img|hr|table|iframe|video|svg)\b/i;

/** An option's plain text: markup off, the common entities decoded. */
function plainText(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&(lt|gt|amp|quot|#39|apos);/gi, "x")
    .replace(/[\s ​]+/g, " ")
    .trim();
}

/**
 * True when an option would show a candidate something: text, visible
 * markup (a picture or a table) or an attached option image. Mirrors
 * richText.ts's isOptionFilled, which this plain-JS file cannot import.
 */
function optionFilled(option, image) {
  if (typeof image === "string" && image.trim() !== "") return true;
  if (option === null || option === undefined) return false;
  const s = String(option);
  if (s.trim() === "") return false;
  if (VISIBLE_MARKUP_RE.test(s)) return true;
  return plainText(s) !== "";
}

function optionsOf(q) {
  return Array.isArray(q?.options) ? q.options : [];
}

function imagesOf(q) {
  return Array.isArray(q?.option_image_urls) ? q.option_image_urls : [];
}

/** At least one filled option (text or an option image), whatever the type says. */
function hasFilledOptions(q) {
  const images = imagesOf(q);
  return optionsOf(q).some((o, i) => optionFilled(o, images[i]));
}

/**
 * Any option slot at all, blank or not. The exam screen draws a row's
 * options whenever `options` has a length (ExamSimulator's hasOptions), so
 * four blank slots left on a numeric question are four empty choices to a
 * candidate, and no number box.
 */
function hasOptionSlots(q) {
  return optionsOf(q).length > 0;
}

/**
 * A choice question: single or multi with at least one filled option (text or
 * an option image). The same rule as the dialog's isChoiceQuestion.
 *
 * @param {any} q
 * @returns {boolean}
 */
export function isChoice(q) {
  if (!q || (q.answer_type !== "single" && q.answer_type !== "multi")) return false;
  return hasFilledOptions(q);
}

function isTyped(q) {
  return q && (q.answer_type === "numeric" || q.answer_type === "text");
}

// ── Placeholders ─────────────────────────────────────────────────────────

/**
 * The two option strings every import writes for a question it cannot encode
 * as a choice question (numeric, fill-in, match…), from the extraction prompt
 * (src/lib/extractionPrompt.js, PLACEHOLDERS): "[Manual entry needed —
 * unsupported type in v1]" and "[See PDF Q21 for the actual answer]". Such a
 * row is typed "single" with two options, but it is a typed question waiting
 * for its answer: a key value on it is never an option number.
 */
// Whatever sits between "needed" and "unsupported" is the dash: an em dash
// with or without spaces, a hyphen, "--", or the mojibake "â€”" a mis-decoded
// paste leaves. Unrecognised, a key of "2" would tick the second sentinel.
const PLACEHOLDER_PRIMARY_RE = /^\[manual entry needed\s*[^\sa-z0-9]*\s*unsupported type in v1\]$/;
const PLACEHOLDER_HINT_RE = /^\[see pdf q\s*\d+ for the actual answer\]$/;

/** An option as the sentinel would read: markup off, lower case, any dash a hyphen. */
function placeholderText(option) {
  return plainText(option)
    .normalize("NFKC")
    .replace(/&(mdash|ndash|#8212|#8211|#x2014|#x2013);/gi, "-")
    .toLowerCase()
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True for an import's placeholder: a single/multi question whose options
 * hold both sentinel strings — the same test as the JSON import's parser
 * (services/jsonImportParser.ts).
 *
 * @param {any} q
 * @returns {boolean}
 */
export function isPlaceholder(q) {
  if (!q || (q.answer_type !== "single" && q.answer_type !== "multi")) return false;
  return hasPlaceholderOptions(q);
}

/** The two sentinel strings among the row's options, whatever its type says. */
function hasPlaceholderOptions(q) {
  const texts = optionsOf(q).map(placeholderText);
  return texts.some((t) => PLACEHOLDER_PRIMARY_RE.test(t)) && texts.some((t) => PLACEHOLDER_HINT_RE.test(t));
}

/** "2 placeholder options", "4 options", "4 empty options": what a note says is removed. */
function optionsWord(q) {
  const kind = hasPlaceholderOptions(q) ? "placeholder " : hasFilledOptions(q) ? "" : "empty ";
  return `${optionsOf(q).length} ${kind}options`;
}

/**
 * The stored key as the answer grid shows it: option NUMBERS ("1, 3") for a
 * choice question, the typed value for a numeric or text question, null when
 * no key is set. A typed question's value is shown as stored even if stale
 * options linger on the row, so "2" never reads as "option 3".
 *
 * @param {any} q
 * @returns {string|null}
 */
export function storedLabel(q) {
  if (!q || !hasAnswerKey(q.correct_answer)) return null;
  if (!isTyped(q)) {
    const idxs = resolveAnswerIndexes(q.correct_answer, optionsOf(q));
    if (idxs.size > 0) {
      return [...idxs].sort((a, b) => a - b).map((i) => i + 1).join(", ");
    }
  }
  const values = Array.isArray(q.correct_answer) ? q.correct_answer : [q.correct_answer];
  const parts = values
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
    .map((v) => String(v).trim());
  return parts.length > 0 ? parts.join(", ") : null;
}

/** "Ans:", "Answer." in front of a printed value. */
const ANS_LABEL_RE = /^ans(?:wer)?\s*[:.]\s*(?=\S)/i;
/**
 * The labels keyDoc's cleanValue takes off an option mark ("Option b",
 * "Opt. c", "Ans b", "Answer (b)"). Only taken off a value keyDoc read as an
 * option mark: on a word answer ("Option to buy") they are the answer.
 */
const MARK_LABEL_RE = /^(?:option|opt\.?|ans(?:wer)?\.?\s*:?)\s+(?=\S)/i;

/**
 * One printed value without its notation: a trailing ".", an "Ans:" label and
 * ONE pair of brackets that wraps the whole of it ("(b)." → "b", "[2035]" →
 * "2035"). Brackets that are part of the answer stay: "(x+1)(x-1)" and
 * "(a) or (b)" open and close more than once. The "Ans:" label comes off
 * inside the brackets too ("(Ans: True)" → "True"). `mark` (the key gave an
 * option mark) also takes off the labels keyDoc reads past ("Option (b)",
 * "Ans b" → "b"), which on a word answer are part of it.
 */
function unwrapPrinted(raw, mark = false) {
  let s = String(raw ?? "").trim();
  const dropDot = () => {
    if (s.length > 1 && s.endsWith(".")) s = s.slice(0, -1).trim();
  };
  const dropLabel = () => {
    s = s.replace(ANS_LABEL_RE, "");
    if (mark) s = s.replace(MARK_LABEL_RE, "").replace(ANS_LABEL_RE, "");
  };
  dropDot();
  dropLabel();
  for (const [open, close] of [["(", ")"], ["[", "]"]]) {
    if (s.length < 2 || s[0] !== open || s[s.length - 1] !== close) continue;
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === open) depth++;
      else if (s[i] === close) depth--;
      if (depth === 0 && i < s.length - 1) {
        wraps = false;
        break;
      }
    }
    if (wraps) {
      s = s.slice(1, -1).trim();
      dropDot();
      dropLabel();
    }
    break;
  }
  return s;
}

/** Hindi option letters, as keyDoc reads them (क ख ग घ ङ → A to E). */
const HINDI_MARKS = { "क": "A", "ख": "B", "ग": "C", "घ": "D", "ङ": "E" };
/** Roman option labels, as keyDoc reads them (i ii iii iv v → A to E). */
const ROMAN_MARKS = { i: "A", ii: "B", iii: "C", iv: "D", v: "E" };
/** keyDoc's separators between several marks: "A,C" "b / d" "1 & 3" "A and C". */
const MARK_SPLIT_RE = /\s*(?:,|;|\/|&|\+|\band\b|\s)\s*/i;

/** The option labels one printed mark stands for: "b" → ["B"], "BD" → ["B","D"], "ख" → ["B"], "२" → ["2"], "ii" → ["B"]. */
function markLabels(mark) {
  const t = mark.normalize("NFKC").replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  if (/^[1-9]$/.test(t)) return [t];
  if (Object.prototype.hasOwnProperty.call(ROMAN_MARKS, t.toLowerCase())) return [ROMAN_MARKS[t.toLowerCase()]];
  if (/^[a-j]+$/i.test(t)) return t.toUpperCase().split("");
  if (Object.prototype.hasOwnProperty.call(HINDI_MARKS, t)) return [HINDI_MARKS[t]];
  return [];
}

/**
 * The answer as the key printed it, for a message or a typed answer: one
 * value shows the printed text without its notation ("(b)" → "b", "(2035)" →
 * "2035", "Option (b)" → "b"); one of several shows the mark the key printed
 * for it ("b" in "b, d", "ख" in "ख, घ", never the label "B" it was read as),
 * or the whole answer when no one mark is it. Spaces stay as printed: this is
 * the value stored for one text answer ("New  Delhi" stays "New  Delhi", so a
 * stored hand-typed answer is "already the same").
 */
function printedRaw(entry, v) {
  const mark = entry.kind === "option";
  if (entry.values.length === 1) {
    const shown = unwrapPrinted(entry.raw, mark);
    if (shown !== "") return shown;
    return v;
  }
  for (const token of String(entry.raw ?? "").split(MARK_SPLIT_RE)) {
    const t = unwrapPrinted(token, mark);
    if (t !== "" && markLabels(t).includes(v)) return t;
  }
  const whole = unwrapPrinted(entry.raw, mark);
  return whole !== "" ? whole : v;
}

/** printedRaw for a conflict quote: every run of spaces or line breaks one space ("Marks  to all" → "Marks to all"). */
function printed(entry, v) {
  return printedRaw(entry, v).replace(/\s+/g, " ");
}

/**
 * Words a key prints when a question was dropped or given to everyone, in the
 * form the lookups see: verdictKey of keyDoc's cleaned value (lower case, every
 * run of punctuation or spaces one space, so "Bonus*" and "Bonus (MTA)" match).
 */
const VERDICT_WORDS = new Set([
  "bonus", "dropped", "deleted", "cancelled", "canceled",
  "drop", "mta", "marks to all", "marks to all candidates", "withdrawn", "question dropped", "bonus marks", "deleted question",
  "bonus mark", "bonus to all", "bonus for all", "bonus marks to all", "bonus mta", "full marks to all", "marks awarded to all",
  "marks given to all", "all options correct", "all options are correct", "dropped question", "question deleted",
  "question cancelled", "question canceled", "question withdrawn", "cancelled question",
  "m t a", "q dropped", "ques dropped", "bonus marks awarded", "dropped marks to all", "बोनस",
]);
/**
 * The verdict lookup key: NFKC, lower case, every run of non-letters one space
 * ("Bonus*", "(MTA)", "Bonus (marks to all)", "M.T.A." → "m t a"). Combining
 * marks stay part of the word, so "बोनस" keeps its vowel signs; a mark that
 * follows no letter or digit (the emoji selector in "✔️", a keycap) is dropped,
 * so "Bonus ✔️" is still "bonus".
 */
const verdictKey = (v) =>
  String(v ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").replace(/(^|\s)\p{M}+/gu, "$1").trim();

const ORDINAL_ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
const labelTokens = (s) => String(s ?? "").normalize("NFKC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
/** A sub-section marker's rank (2, "ii", "b", "ख"), or null for a word ("Integer"). */
const ordinalRank = (t) =>
  /^\d+$/.test(t) ? Number(t) : ORDINAL_ROMAN[t] ?? (/^\p{L}\p{M}*$/u.test(t) ? t.codePointAt(0) : null);
/**
 * True when `next` can follow `prev` as the next sub-section: the labels
 * differ, and where they first differ a marker rises (A < B, I < II < IX,
 * 9 < 10, क < ख). Two words there ("Single Correct", "Integer Type") say
 * nothing about order, so printed order stands.
 */
function subSectionAfter(prev, next) {
  const a = labelTokens(prev);
  const b = labelTokens(next);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return false;
  if (i === a.length) return true;
  if (i === b.length) return false;
  // Two single letters (H, I; क, ख): alphabet order, which for i < v < x is
  // roman order too. The roman map is for multi-letter tokens (II, IX).
  const LETTER = /^\p{L}\p{M}*$/u;
  if (LETTER.test(a[i]) && LETTER.test(b[i])) return b[i].codePointAt(0) > a[i].codePointAt(0);
  const ra = ordinalRank(a[i]);
  const rb = ordinalRank(b[i]);
  return ra === null || rb === null ? true : rb > ra;
}

/**
 * Group labels that are not a section heading: the prompt asks for ONE
 * section named "All" when the key has no headings. Read as no label, so
 * "All" can never be matched into "… (All India)" by name.
 */
const NO_HEADING_LABELS = new Set(["all", "allsections", "allquestions", "answers", "answerkey", "answerkeys", "key"]);

/** "1 and 3", "1, 2 and 4". */
function andList(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// ── One pairing ──────────────────────────────────────────────────────────

/** One value a candidate could type as a number: "4", "2035", "0", "0.5", "-3", "3/4". */
const NUMBER_RE = /^[+-]?(\d+(\.\d+)?|\.\d+|\d+\/\d+)$/;
/**
 * One the exam screen's number box accepts: NUMBER_RE without the fraction.
 * A question that changes type for "3/4" becomes a text question, where a
 * candidate can type the slash; on a numeric question a fraction is a
 * conflict, never a key no candidate can give.
 */
const PLAIN_NUMBER_RE = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;

/**
 * A value that changes the question's type as it saves. The options go
 * exactly when the new type is a typed answer, since the exam screen shows a
 * row's options whenever it has any.
 *
 * @param {string} from
 * @param {AnswerType} to
 * @param {string|string[]} value
 * @param {string} label
 * @param {string} note  what the review says under the chip
 */
function retyped(from, to, value, label, note) {
  return { ok: true, value, label, note, retype: { from, to, clearOptions: to === "numeric" || to === "text" } };
}

/**
 * The option indexes the key's labels name among this question's options
 * (numbers 1.. and letters A.. both count), or why they cannot: a label past
 * the last option (`outOfRange` is that label) or one whose option is empty.
 */
function pickOptions(q, entry) {
  const options = optionsOf(q);
  const images = imagesOf(q);
  const total = options.length;
  const picked = [];
  for (const v of entry.values) {
    let idx = -1;
    if (/^\d+$/.test(v)) {
      const k = Number(v);
      if (k >= 1 && k <= total) idx = k - 1;
    } else if (/^[A-Z]$/.test(v)) {
      const k = v.charCodeAt(0) - 65;
      if (k < total) idx = k;
    }
    if (idx < 0) return { reason: `key says "${printed(entry, v)}", but this question has ${total} options`, outOfRange: v };
    if (!optionFilled(options[idx], images[idx])) return { reason: `option ${idx + 1} of this question is empty` };
    if (!picked.includes(idx)) picked.push(idx);
  }
  picked.sort((a, b) => a - b);
  return { picked };
}

/**
 * The value to store for one question from one key entry, or why not.
 *
 * Choice: option numbers 1..N (or letters A..) → index strings; single gives
 * `"<index>"`, multi a sorted, de-duplicated index array. Numeric: one number,
 * kept as printed. Text: the printed answer. A blank entry is not a value.
 *
 * When the value cannot be read in the question's type, the key wins and the
 * result carries a `retype` (see the file comment): a number on a choice
 * question or an import's placeholder → numeric; anything else on a
 * placeholder, a fraction included → text; several options on a single-choice
 * question → multi; option labels on a numeric or text question that has
 * real options → single or multi; any other answer on a numeric or text
 * question that still has options (the import's sentinels included) → the
 * same type with the options removed. A verdict
 * word (Bonus, Dropped), a word on a choice question, a letter past the last
 * option and a letter on a numeric question with no options stay conflicts.
 *
 * @param {any} q
 * @param {KeyEntry} entry
 * @returns {{ ok: true, value: string|string[], label: string, note?: string, retype?: Retype } | { ok: false, reason: string, blank?: true }}
 */
export function valueFor(q, entry) {
  if (!entry || entry.kind === "blank" || !Array.isArray(entry.values) || entry.values.length === 0) {
    return { ok: false, reason: "key gives no answer", blank: true };
  }
  const values = entry.values;
  const type = q?.answer_type;
  const one = values.length === 1;
  const word = entry.kind === "text";
  const verdict = word && one && VERDICT_WORDS.has(verdictKey(values[0]));
  const plainNumber = one && !word && PLAIN_NUMBER_RE.test(values[0]);
  // The answer as a candidate would type it: one value without its brackets
  // ("(b)" → "b", "(2035)" → "2035"), several as the key printed them. A line
  // break in one value becomes a space: the answer box is one line, so
  // "Jawaharlal\nNehru" could never be typed; other spacing stays as printed.
  const typed = one
    ? entry.kind === "number"
      ? values[0]
      : printedRaw(entry, values[0]).replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ").replace(/[^\S ]/g, " ")
    : String(entry.raw ?? "").trim();

  if (type === "single" || type === "multi") {
    const placeholder = isPlaceholder(q);
    if (placeholder || !hasFilledOptions(q)) {
      // Nothing to pick from: an import's placeholder for a typed question,
      // or options not entered yet. On a placeholder every value is the
      // answer to type. On a question whose options are still to come only a
      // number that is no option label ("2035", "0.5") is; "2", "b" or a word
      // waits for the options.
      if (verdict) return { ok: false, reason: `key says "${printed(entry, values[0])}"` };
      if (!placeholder && entry.kind !== "number") return { ok: false, reason: "this question has no options yet" };
      const removed = placeholder ? `; its ${optionsWord(q)} are removed` : "";
      if (plainNumber) return retyped(type, "numeric", values[0], values[0], `becomes a numeric question${removed}`);
      return retyped(type, "text", typed, typed, `becomes a text question${removed}`);
    }
    if (word) return { ok: false, reason: `key says "${printed(entry, values[0])}"` };

    const pick = pickOptions(q, entry);
    if (pick.reason) {
      // A number no option has ("2035", "5" on four options, "0", "0.5") is
      // the answer to type; the options are not what this question asks for.
      if (pick.outOfRange !== undefined && plainNumber) {
        return retyped(type, "numeric", values[0], values[0], `becomes a numeric question; its ${optionsWord(q)} are removed`);
      }
      return { ok: false, reason: pick.reason };
    }
    const picked = pick.picked;
    const label = picked.map((i) => i + 1).join(", ");
    if (type === "single") {
      if (picked.length >= 2) {
        return retyped(
          "single",
          "multi",
          picked.map(String),
          label,
          `becomes a multiple-answer question; the key gives options ${andList(picked.map((i) => String(i + 1)))}`,
        );
      }
      return { ok: true, value: String(picked[0]), label };
    }
    return { ok: true, value: picked.map(String), label };
  }

  if ((type === "numeric" || type === "text") && entry.kind === "option" && hasFilledOptions(q) && !hasPlaceholderOptions(q)) {
    // Option labels on a typed question that has real options: the exam
    // screen shows a row's options whenever it has any, so candidates pick
    // from them, and the key's label names one. The import's two sentinel
    // strings are no options (a placeholder switched to numeric by hand
    // keeps them): there "2" is the answer, never the second sentinel.
    const pick = pickOptions(q, entry);
    if (pick.reason) {
      // One digit past the options ("5" on four) is the answer itself, as it
      // is on a choice question and as "10" is here: on to the numeric or
      // text rules below, which remove the leftover options.
      if (!(pick.outOfRange !== undefined && plainNumber)) return { ok: false, reason: pick.reason };
    } else {
      const nums = pick.picked.map((i) => String(i + 1));
      const label = nums.join(", ");
      if (pick.picked.length === 1) {
        return retyped(type, "single", String(pick.picked[0]), label, `becomes a single-choice question; the key gives option ${nums[0]}`);
      }
      return retyped(type, "multi", pick.picked.map(String), label, `becomes a multiple-answer question; the key gives options ${andList(nums)}`);
    }
  }

  if (type === "numeric") {
    if (word) return { ok: false, reason: `key says "${printed(entry, values[0])}", but this is a numeric question` };
    const bad = values.find((v) => !NUMBER_RE.test(v));
    if (bad !== undefined) {
      return { ok: false, reason: `key says "${printed(entry, bad)}", but this is a numeric question with no options` };
    }
    if (values.length >= 2) return { ok: false, reason: "key gives two answers for a numeric question" };
    const value = values[0];
    if (!PLAIN_NUMBER_RE.test(value)) {
      // The exam screen's number box takes no slash: a fraction saved here
      // could never be given. The creator can set the question to Text.
      return { ok: false, reason: `key says "${printed(entry, value)}", but a numeric question cannot take a fraction` };
    }
    if (hasOptionSlots(q)) {
      // Options on a numeric question are leftovers (the question editor
      // keeps them when a type is switched by hand), blank slots included.
      // The exam screen would show them as choices and the number could
      // never be given.
      return retyped("numeric", "numeric", value, value, `its ${optionsWord(q)} are removed; a numeric question has no options`);
    }
    if (entry.kind === "option") {
      return { ok: true, value, label: value, note: "the key printed it like an option number; this is a numeric question" };
    }
    return { ok: true, value, label: value };
  }

  if (type === "text") {
    // "Bonus" / "Dropped" is the examiner's verdict on the question, not its
    // answer: stored, it would make candidates type the word "Bonus".
    if (entry.kind === "text" && values.length === 1 && VERDICT_WORDS.has(verdictKey(values[0]))) {
      return { ok: false, reason: `key says "${printed(entry, values[0])}"` };
    }
    // One value is stored as a candidate types it: without the key's
    // brackets ("(2035)" → "2035", "(b)" → "b"), the very value a placeholder
    // that becomes a text question gets, so the same key planned again finds
    // it "already the same". Several are stored as the key printed them.
    const value =
      one && (entry.kind === "number" || (entry.kind === "option" && /^\d+$/.test(values[0]))) ? values[0] : typed;
    if (value === "") return { ok: false, reason: "key gives no answer", blank: true };
    if (hasOptionSlots(q)) {
      // Leftover options, as on a numeric question above.
      return retyped("text", "text", value, value, `its ${optionsWord(q)} are removed; a text question has no options`);
    }
    return { ok: true, value, label: value };
  }

  return { ok: false, reason: "this question's type is not set" };
}

/** True when `value` is what the question already stores (read like the grader reads it). */
function isSameAnswer(q, value) {
  if (!hasAnswerKey(q.correct_answer)) return false;
  if (Array.isArray(value) || !isTyped(q)) {
    const want = new Set((Array.isArray(value) ? value : [value]).map(Number));
    const have = resolveAnswerIndexes(q.correct_answer, optionsOf(q));
    if (have.size !== want.size) return false;
    for (const i of want) if (!have.has(i)) return false;
    return true;
  }
  let old = q.correct_answer;
  if (Array.isArray(old)) {
    const filled = old.filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
    if (filled.length !== 1) return false;
    old = filled[0];
  }
  return normalizeAnswerText(old) === normalizeAnswerText(value);
}

// ── Pairing ──────────────────────────────────────────────────────────────

/** First words that name a KIND of part, not a subject: never a match on their own. */
const GENERIC_WORDS = new Set(["part", "section", "sec", "paper", "set", "subject", "shift", "the", "group", "unit"]);

function firstWord(s) {
  const m = /[\p{L}\p{M}\p{N}]+/u.exec(String(s ?? "").normalize("NFKC").toLowerCase());
  return m ? m[0] : "";
}

/** The paper's sections in display order, each with its questions sorted by q_no. */
function orderSections(questions, sections) {
  const list = (Array.isArray(sections) ? sections : []).filter((s) => s && s.id !== undefined);
  const byId = new Map(list.map((s) => [s.id, { id: s.id, name: String(s.name ?? ""), questions: [] }]));
  const extra = new Map();
  for (const q of questions) {
    let bucket = byId.get(q.section_id);
    if (!bucket) {
      // A question whose section is not in the list still belongs somewhere.
      if (!extra.has(q.section_id)) extra.set(q.section_id, { id: q.section_id, name: "", questions: [] });
      bucket = extra.get(q.section_id);
    }
    bucket.questions.push(q);
  }
  const out = [...byId.values(), ...extra.values()].filter((s) => s.questions.length > 0 || byId.has(s.id));
  for (const s of out) s.questions.sort((a, b) => (Number(a.q_no) || 0) - (Number(b.q_no) || 0));
  return out.filter((s) => s.questions.length > 0);
}

/** Sections a group label points at, best tier first; [] when none. */
function sectionsForLabel(label, secs) {
  const key = nameKey(label);
  if (key === "") return [];
  const equal = secs.filter((s) => nameKey(s.name) === key);
  if (equal.length > 0) return equal;
  const contains = secs.filter((s) => {
    const sk = nameKey(s.name);
    if (sk === "") return false;
    const shorter = sk.length <= key.length ? sk : key;
    const longer = sk.length <= key.length ? key : sk;
    return shorter.length >= 3 && longer.includes(shorter);
  });
  if (contains.length > 0) return contains;
  const word = firstWord(label);
  if (word.length >= 3 && !GENERIC_WORDS.has(word)) {
    const sameWord = secs.filter((s) => firstWord(s.name) === word);
    if (sameWord.length > 0) return sameWord;
    // "Maths" ↔ "Mathematics": first words sharing four or more letters.
    // Only when exactly one section fits, so it can never pick between two.
    const prefixed = secs.filter((s) => {
      const w = firstWord(s.name);
      if (GENERIC_WORDS.has(w)) return false;
      let k = 0;
      while (k < w.length && k < word.length && w[k] === word[k]) k++;
      return k >= 4;
    });
    if (prefixed.length === 1) return prefixed;
  }
  // "GK" ↔ "General Knowledge": a short label that is a section's initials,
  // or the other way round. Again only a single fit counts.
  const initials = (s) =>
    (String(s ?? "").normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) || [])
      .map((w) => w[0])
      .join("");
  const byInitials = secs.filter((s) => {
    const sk = nameKey(s.name);
    const si = initials(s.name);
    const li = initials(label);
    return (key.length >= 2 && key.length <= 4 && si.length >= 2 && si === key) ||
      (sk.length >= 2 && sk.length <= 4 && li.length >= 2 && li === sk);
  });
  return byInitials.length === 1 ? byInitials : [];
}

/**
 * Pairs `entries` with `questions` inside one unit (a section, or several
 * merged): by q_no when every number is one, else by position when the
 * numbers run 1..count, else by q_no where it can.
 */
function pairWithin(entries, questions, pair, unmatched, label) {
  const byQno = new Map();
  let qnoUnique = true;
  for (const q of questions) {
    if (byQno.has(q.q_no)) qnoUnique = false;
    byQno.set(q.q_no, q);
  }
  const allByQno = qnoUnique && entries.every((e) => byQno.has(e.n));
  // By position only when the key's numbers mostly are NOT this unit's q_nos
  // (Physics printed 1-25 for paper Q26-50). When most of them are, the key
  // and the paper number alike and a few gaps (a deleted question, a cut-off
  // key) must not shift every later answer onto the next question.
  const hits = qnoUnique ? entries.filter((e) => byQno.has(e.n)).length : 0;
  const positional =
    !allByQno && hits * 2 < entries.length && entries.every((e) => e.n >= 1 && e.n <= questions.length);
  for (const e of entries) {
    const q = allByQno ? byQno.get(e.n) : positional ? questions[e.n - 1] : qnoUnique ? byQno.get(e.n) : undefined;
    if (q) pair(q, e);
    else unmatched.push({ n: e.n, raw: e.raw, label });
  }
  return positional;
}

/**
 * The whole plan: which key entry goes with which question, and what saving
 * would do to each. Nothing is written here.
 *
 * @param {any[]} questions  the dialog's questions (one language)
 * @param {{ id: string, name: string }[]} sections  in display order
 * @param {KeyDoc} doc
 * @returns {Plan}
 */
export function planAnswerKey(questions, sections, doc) {
  const qs = (Array.isArray(questions) ? questions : []).filter((q) => q && q.id !== undefined);
  const secs = orderSections(qs, sections);
  const groups = (doc && Array.isArray(doc.groups) ? doc.groups : []).filter((g) => g && Array.isArray(g.entries));
  const notes = doc && Array.isArray(doc.notes) ? doc.notes.filter((x) => typeof x === "string" && x !== "") : [];
  const allQs = secs.flatMap((s) => s.questions);

  const seen = new Set();
  let globalUnique = true;
  for (const q of allQs) {
    if (seen.has(q.q_no)) globalUnique = false;
    seen.add(q.q_no);
  }

  /** @type {Plan} */
  const plan = {
    rows: [],
    unmatched: [],
    strategy: "none",
    counts: { set: 0, same: 0, conflict: 0, blank: 0, missing: 0, excluded: 0, unmatched: 0, matched: 0, retyped: 0 },
    notes,
    error: null,
    numbering: globalUnique ? "global" : "restart",
    sectionCount: secs.length,
  };

  const entryCount = groups.reduce((n, g) => n + g.entries.length, 0);
  if (allQs.length === 0) {
    plan.error = "This paper has no questions yet.";
    return plan;
  }
  if (entryCount === 0) {
    plan.error = "No answers were found in the key.";
    return plan;
  }

  /** question id → { q, entry } — a later pairing replaces an earlier one. */
  const assigned = new Map();
  const twice = [];
  const pair = (q, entry) => {
    if (assigned.has(q.id)) twice.push(q);
    assigned.set(q.id, { q, entry });
  };
  const unmatched = plan.unmatched;
  const hasLabel = (g) =>
    typeof g.label === "string" && nameKey(g.label) !== "" && !NO_HEADING_LABELS.has(nameKey(g.label));
  const labelled = groups.filter(hasLabel);
  const sectionOf = new Map();
  for (const s of secs) for (const q of s.questions) sectionOf.set(q.id, s);

  // Which sections each labelled group names.
  const matches = groups.map((g) => (hasLabel(g) ? sectionsForLabel(g.label, secs) : []));
  const anyNamed = matches.some((m) => m.length > 0);

  if (secs.length >= 2 && (labelled.length >= 2 || anyNamed)) {
    plan.strategy = "sections";

    // Units: groups and the sections they name, joined when they share one.
    const parent = groups.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const ownerOfSection = new Map();
    matches.forEach((m, gi) => {
      for (const s of m) {
        if (ownerOfSection.has(s.id)) parent[find(gi)] = find(ownerOfSection.get(s.id));
        else ownerOfSection.set(s.id, gi);
      }
    });
    // Leftovers are paired by ORDER only when the key and the paper have the
    // same number of parts — "Part I, II, III" against three subjects.
    if (groups.length === secs.length) {
      const freeGroups = groups.map((_, i) => i).filter((i) => matches[i].length === 0);
      const freeSecs = secs.filter((s) => !ownerOfSection.has(s.id));
      // A group with more answers than its section has questions is not that
      // section ("Set A" and "Set B" each covering the whole paper): pairing
      // those by order would mix two sets, one per section.
      const fitsByOrder =
        freeGroups.length === freeSecs.length &&
        freeGroups.every((gi, k) => groups[gi].entries.length <= freeSecs[k].questions.length);
      if (fitsByOrder) {
        freeGroups.forEach((gi, k) => {
          matches[gi] = [freeSecs[k]];
          ownerOfSection.set(freeSecs[k].id, gi);
        });
      }
    }

    const units = new Map();
    groups.forEach((g, gi) => {
      if (matches[gi].length === 0) return;
      const root = find(gi);
      if (!units.has(root)) units.set(root, { groups: [], sections: new Set() });
      const u = units.get(root);
      u.groups.push(g);
      for (const s of matches[gi]) u.sections.add(s.id);
    });

    for (const u of units.values()) {
      const unitSecs = secs.filter((s) => u.sections.has(s.id));
      const unitQs = unitSecs.flatMap((s) => s.questions);
      // A sub-section that restarts its numbering ("Physics Section A" 1-20,
      // then "Physics Section B" 1-5, on one 25-question Physics): read by
      // number, B would overwrite Q1-Q5. When every headed group after the
      // first starts again at 1, the labels rise (A < B, VIII < IX; two words
      // such as "Single Correct" then "Integer Type" keep printed order) and
      // the stretches fill the unit exactly, each group takes the next stretch
      // of its questions in printed order, as wide as its highest printed
      // number, and printed n is the n-th question of that stretch (a gap inside
      // a group then shifts nothing). Else, a correction list ("3, 7")
      // included: by number, as before.
      const widths = u.groups.map((g) => Math.max(0, ...g.entries.map((e) => e.n)));
      const restarts = u.groups.map((g, k) => k === 0 || g.entries.some((e) => e.n === 1));
      if (
        u.groups.length >= 2 &&
        // defensive: a unit never holds an unlabelled group today
        u.groups.every(hasLabel) &&
        restarts.every(Boolean) &&
        // Printed order must read as sub-section order (A < B < C, I < II,
        // VIII < IX, 1 < 2; word sub-headings keep printed order, see
        // subSectionAfter) and the stretches must fill the unit exactly; a
        // reversed, repeated or short list stays on the by-number road, which
        // shows "appear twice" instead of saving answers one stretch off.
        u.groups.every((g, k) => k === 0 || subSectionAfter(u.groups[k - 1].label, g.label)) &&
        widths.reduce((a, b) => a + b, 0) === unitQs.length
      ) {
        let at = 0;
        u.groups.forEach((g, k) => {
          // By position inside the stretch: printed n is the n-th question.
          // widths[k] is the group's highest n, so every n >= 1 falls inside
          // its stretch; only n < 1 is left unmatched.
          for (const e of g.entries) {
            const target = e.n >= 1 ? unitQs[at + e.n - 1] : undefined;
            if (target) pair(target, e);
            else unmatched.push({ n: e.n, raw: e.raw, label: g.label });
          }
          at += widths[k];
          if (k > 0) notes.push(`${g.label} restarts at 1; its answers were placed after ${u.groups[k - 1].label}'s`);
        });
        continue;
      }
      // Several key groups for one unit read as one list; a number given
      // twice pairs twice, so the later answer wins and is noted.
      const entries = u.groups.flatMap((g) => g.entries);
      const label = u.groups.length === 1 ? u.groups[0].label : null;
      pairWithin(entries, unitQs, pair, unmatched, label);
    }

    groups.forEach((g, gi) => {
      if (matches[gi].length > 0) return;
      const name = hasLabel(g) ? g.label : "without a heading";
      // On a paper numbered straight through, a heading we cannot place can
      // still be read by question number — unless that would overwrite an
      // answer another part of the key already gave.
      if (globalUnique && g.entries.length > 0) {
        const byQno = new Map(allQs.map((q) => [q.q_no, q]));
        const fits = g.entries.every((e) => byQno.has(e.n) && !assigned.has(byQno.get(e.n).id));
        if (fits) {
          for (const e of g.entries) pair(byQno.get(e.n), e);
          notes.push(
            hasLabel(g)
              ? `Section "${name}" in the key does not match any section of this paper; its answers were matched by question number`
              : "Answers without a section heading were matched by question number",
          );
          return;
        }
      }
      for (const e of g.entries) unmatched.push({ n: e.n, raw: e.raw, label: hasLabel(g) ? g.label : null });
      if (g.entries.length > 0) {
        notes.push(
          hasLabel(g)
            ? `Section "${name}" in the key does not match any section of this paper`
            : "Some answers in the key have no section heading and could not be placed",
        );
      }
    });
  } else {
    const flat = groups.flatMap((g) => g.entries.map((e) => ({ e, label: hasLabel(g) ? g.label : null })));
    if (globalUnique) {
      plan.strategy = "global";
      const byQno = new Map(allQs.map((q) => [q.q_no, q]));
      for (const { e, label } of flat) {
        const q = byQno.get(e.n);
        if (q) pair(q, e);
        else unmatched.push({ n: e.n, raw: e.raw, label });
      }
    } else {
      const maxN = Math.max(...flat.map(({ e }) => e.n));
      const maxSectionQno = Math.max(...secs.map((s) => Math.max(...s.questions.map((q) => Number(q.q_no) || 0))));
      if (maxN > maxSectionQno) {
        plan.strategy = "positional";
        for (const { e, label } of flat) {
          const q = allQs[e.n - 1];
          if (q) pair(q, e);
          else unmatched.push({ n: e.n, raw: e.raw, label });
        }
        notes.push(`Numbered the questions 1 to ${allQs.length} straight through the sections`);
      } else {
        plan.strategy = "none";
        plan.error = RESTART_NO_HEADINGS_ERROR;
        return plan;
      }
    }
  }

  if (twice.length > 0) {
    const unique = [...new Map(twice.map((q) => [q.id, q])).values()];
    const list = formatQuestionList(
      unique.map((q) => ({ q_no: q.q_no, name: sectionOf.get(q.id)?.name ?? "", sectionId: q.section_id })),
      plan,
    );
    notes.push(
      unique.length === 1
        ? `${list} appears twice in the key; the last one was used`
        : `${list} appear twice in the key; the last one was used each time`,
    );
  }

  // Rows in the paper's order: section by section, q_no ascending.
  for (const q of allQs) {
    const sectionName = sectionOf.get(q.id)?.name ?? "";
    const hit = assigned.get(q.id);
    const oldLabel = storedLabel(q);
    if (!hit) {
      if (q.is_excluded) continue;
      plan.rows.push({ question: q, sectionName, entry: null, status: "missing", oldLabel, reason: "not in the key" });
      continue;
    }
    const entry = hit.entry;
    if (q.is_excluded) {
      plan.rows.push({ question: q, sectionName, entry, status: "excluded", oldLabel, reason: "excluded from scoring" });
      continue;
    }
    const v = valueFor(q, entry);
    if (!v.ok) {
      plan.rows.push({
        question: q,
        sectionName,
        entry,
        status: v.blank ? "blank" : "conflict",
        oldLabel,
        reason: v.reason,
      });
      continue;
    }
    /** @type {PlanRow} */
    const row = {
      question: q,
      sectionName,
      entry,
      // A change of type is never "the same", whatever answer the row holds.
      status: !v.retype && isSameAnswer(q, v.value) ? "same" : "set",
      value: v.value,
      oldLabel,
      newLabel: v.label,
    };
    if (v.note) row.note = v.note;
    if (v.retype) row.retype = v.retype;
    plan.rows.push(row);
  }

  for (const r of plan.rows) plan.counts[r.status] += 1;
  plan.counts.unmatched = unmatched.length;
  const c = plan.counts;
  c.matched = c.set + c.same + c.conflict + c.blank + c.excluded;
  c.retyped = plan.rows.filter((r) => r.retype).length;
  return plan;
}

// ── Words for the creator ────────────────────────────────────────────────

/**
 * Question numbers as a creator reads them: "Q40, Q41", "Q1–Q5". On a paper
 * whose numbering restarts per section the section names go in front, since
 * "Q3" alone would not say which one: "Physics Q1–Q5 · Chemistry Q3".
 *
 * @param {{ q_no: number, name: string, sectionId?: any }[]} items
 */
function formatQuestionList(items, plan) {
  if (plan.numbering === "restart" && plan.sectionCount > 1) {
    const order = [];
    const bySection = new Map();
    for (const it of items) {
      const key = String(it.sectionId ?? it.name);
      if (!bySection.has(key)) {
        bySection.set(key, { name: it.name, nums: [] });
        order.push(key);
      }
      bySection.get(key).nums.push(Number(it.q_no));
    }
    return order
      .map((k) => {
        const { name, nums } = bySection.get(k);
        const list = compactRanges(nums, "Q");
        return name ? `${name} ${list}` : list;
      })
      .join(" · ");
  }
  return compactRanges(
    items.map((it) => Number(it.q_no)),
    "Q",
  );
}

function plural(n, one, many) {
  return n === 1 ? one : many;
}

/**
 * The review's one-sentence summary:
 * "Found 75 answers. 60 will change, 12 already the same, 3 need a look."
 * Parts that are zero are left out.
 *
 * @param {Plan} plan
 * @returns {string}
 */
export function summaryLine(plan) {
  const c = plan.counts;
  const found = c.matched + c.unmatched;
  const head = `Found ${found} ${plural(found, "answer", "answers")}.`;
  const look = c.conflict + c.blank + c.missing;
  const parts = [];
  if (c.set > 0) parts.push(`${c.set} will change`);
  if (c.same > 0) parts.push(`${c.same} already the same`);
  if (look > 0) parts.push(`${look} ${plural(look, "needs", "need")} a look`);
  return parts.length > 0 ? `${head} ${parts.join(", ")}.` : head;
}

/**
 * The line under "Will change" when some of those rows change the question's
 * type, or remove its leftover options, as well: "14 of these also change the
 * question's type or options to match the key; their notes say how." Null
 * when none do.
 *
 * @param {Plan} plan
 * @returns {string|null}
 */
export function retypeLine(plan) {
  const n = plan.counts.retyped;
  if (!n) return null;
  return n === 1
    ? "1 of these also changes the question's type or options to match the key; its note says how."
    : `${n} of these also change the question's type or options to match the key; their notes say how.`;
}

/**
 * The "Need a look" lines, in plain words, in this order: one line per
 * conflict, then grouped lines for blank answers, questions the key does not
 * name, key answers with no question, excluded questions, then the notes.
 *
 * @param {Plan} plan
 * @returns {string[]}
 */
export function problemLines(plan) {
  const lines = [];
  const withSection = plan.sectionCount > 1;
  for (const r of plan.rows) {
    if (r.status !== "conflict") continue;
    const where = withSection && r.sectionName ? ` · ${r.sectionName}` : "";
    lines.push(`Q${r.question.q_no}${where}: ${r.reason}.`);
  }
  const of = (status) =>
    plan.rows
      .filter((r) => r.status === status)
      .map((r) => ({ q_no: r.question.q_no, name: r.sectionName, sectionId: r.question.section_id }));
  const blank = of("blank");
  if (blank.length > 0) lines.push(`Key gives no answer: ${formatQuestionList(blank, plan)}`);
  const missing = of("missing");
  if (missing.length > 0) lines.push(`Not in the key: ${formatQuestionList(missing, plan)}`);

  const byLabel = new Map();
  for (const u of plan.unmatched) {
    const key = u.label ?? "";
    if (!byLabel.has(key)) byLabel.set(key, []);
    byLabel.get(key).push(u.n);
  }
  for (const [label, nums] of byLabel) {
    lines.push(
      label
        ? `In the key under "${label}" but not in this paper: ${compactRanges(nums)}`
        : `In the key but not in this paper: ${compactRanges(nums)}`,
    );
  }

  const excluded = of("excluded");
  if (excluded.length > 0) lines.push(`Excluded from scoring, left as is: ${formatQuestionList(excluded, plan)}`);
  for (const note of plan.notes) lines.push(note);
  return lines;
}
