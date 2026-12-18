/**
 * keyDoc.js — a printed answer key, read into one shape the matcher can use.
 *
 * Two roads lead here and they must end at the same place. A creator either
 * uploads a SCREENSHOT of the key (Gemini transcribes it, see the
 * answer-key-extract function) or pastes JSON that ChatGPT wrote with our
 * prompt. Both become a KeyDoc: groups (one per printed section heading, or one
 * unlabelled group) of entries `{ n, raw, values, kind, hint }`.
 *
 * WHY the value is parsed by its SHAPE here and not trusted as "the answer":
 * a JEE key prints "(4)" for option 4 of a choice question and "(2035)" for a
 * numeric answer, in the same grid, with the same brackets. A bare "4" could be
 * either. So this file only says what the printed text LOOKS like ("option",
 * "number", "text", "blank"); keyMatch.js decides what it MEANS from the
 * question's own type. Gemini's opinion of the kind is kept, as `hint`, and
 * never overrides the shape.
 *
 * Nothing here knows about the paper. Plain JS with JSDoc so the app imports it
 * as TypeScript (allowJs) and the .mjs tests import this very file.
 */
import { jsonrepair } from "jsonrepair";

/** @typedef {'option'|'number'|'text'|'blank'} KeyKind */
/** @typedef {{ n: number, raw: string, values: string[], kind: KeyKind, hint: 'option'|'number'|'text'|null }} KeyEntry */
/** @typedef {{ label: string|null, entries: KeyEntry[] }} KeyGroup */
/** @typedef {{ groups: KeyGroup[], source: 'json'|'image', notes: string[] }} KeyDoc */

/** Caps — a key bigger than any real paper is a mistake, not a paper. */
export const MAX_KEY_ENTRIES = 2000;
export const MAX_KEY_GROUPS = 100;
export const MAX_RAW_LENGTH = 80;
export const MAX_QUESTION_NUMBER = 9999;

export const JSON_MESSAGES = {
  invalid_json: "This is not valid JSON. Copy the whole reply, from the first { to the last }.",
  unknown_shape:
    'Could not find the answers. The JSON needs "answers": { "1": 4, … } or "sections": [ { "name": …, "answers": { … } } ].',
  empty: "The JSON has no answers in it.",
};

const START_MARK = "<<<ANSWER_KEY_START>>>";
const END_MARK = "<<<ANSWER_KEY_END>>>";

/** Printed "no answer" marks. Compared lower-cased. */
const BLANK_WORDS = new Set(["", "-", "–", "—", "*", "?", "na", "n/a", "nil", "null"]);
/**
 * Words a key prints instead of an answer. Kept as text; the matcher flags the
 * verdicts among them (keyMatch's VERDICT_WORDS). Listed here so the matcher
 * sees them cleaned: "(Drop)", "MTA." and "Marks  to all" arrive as "Drop",
 * "MTA" and "Marks to all", never as the raw text.
 */
const TEXT_WORDS = new Set([
  "bonus", "dropped", "deleted", "cancelled", "canceled", "all", "none",
  "drop", "mta", "marks to all", "marks to all candidates", "withdrawn", "question dropped", "bonus marks", "deleted question",
]);
/** Hindi papers label options क ख ग घ ङ. */
const HINDI_LETTERS = { "क": "A", "ख": "B", "ग": "C", "घ": "D", "ङ": "E" };
/**
 * Roman option labels i-v, read as the letters A-E (the same road as क ख ग घ ङ):
 * a label, never a number, so "ii" on a numeric question or an import's
 * placeholder is read exactly as "b" would be there, never as the number 2.
 */
const ROMAN_LETTERS = { i: "A", ii: "B", iii: "C", iv: "D", v: "E" };

const DECIMAL_RE = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;
const FRACTION_RE = /^[+-]?\d+\s*\/\s*\d+$/;
/** Separators between several marked options: "A,C" "b / d" "1 & 3" "A and C" "1; 3". */
const OPTION_SPLIT_RE = /\s*(?:,|;|\/|&|\+|\band\b|\s)\s*/i;

/** Devanagari digits ०-९ → 0-9 (NFKC already folds full-width ones). */
function asciiDigits(s) {
  return s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

/**
 * Strips ONE pair of brackets that wraps the whole string: "(4)" → "4",
 * "[b]" → "b", but "(1), (3)" stays (its first bracket closes early).
 */
function stripOuterPair(s) {
  if (s.length < 2) return s;
  const pairs = [["(", ")"], ["[", "]"]];
  for (const [open, close] of pairs) {
    if (s[0] !== open || s[s.length - 1] !== close) continue;
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === open) depth++;
      else if (s[i] === close) depth--;
      if (depth === 0 && i < s.length - 1) return s;
    }
    return s.slice(1, -1).trim();
  }
  return s;
}

/** Trim, outer brackets off, a trailing "." off, spaces collapsed. */
function cleanValue(raw) {
  let s = asciiDigits(String(raw ?? "").normalize("NFKC"))
    // A printed or typeset minus: "−3" (U+2212, which NFKC keeps) and a dash
    // straight before a digit ("–0.5") are the minus sign of a numeric answer.
    .replace(/−/g, "-")
    .replace(/[–—](?=[\d.])/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  for (let round = 0; round < 3; round++) {
    const before = s;
    if (s.length > 1 && s.endsWith(".")) s = s.slice(0, -1).trim();
    s = stripOuterPair(s);
    if (s === before) break;
  }
  // "Option 3", "Ans: B", "Opt. 2" — a label in front of the answer.
  s = s.replace(/^(?:option|opt\.?|ans(?:wer)?\.?\s*:?)\s+(?=\S)/i, "");
  s = s.replace(/^ans(?:wer)?\s*:\s*/i, "");
  return stripOuterPair(s).trim();
}

/**
 * One option-looking token → its labels, or null when it is not one.
 * "3" → ["3"], "(3)" → ["3"], "b" → ["B"], "BD" → ["B","D"], "ग" → ["C"],
 * "(ii)" → ["B"]. A whole token i-v in any case is a roman label, so a lone
 * "i" is option 1, not the ninth letter.
 */
function optionToken(token) {
  let t = stripOuterPair(token.trim());
  if (t.length > 1 && t.endsWith(".")) t = t.slice(0, -1);
  if (/^[1-9]$/.test(t)) return [t];
  const roman = t.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(ROMAN_LETTERS, roman)) return [ROMAN_LETTERS[roman]];
  if (/^[a-j]+$/i.test(t)) {
    const letters = t.toUpperCase().split("");
    // Several adjacent letters must read as a key prints them: ascending,
    // no repeats ("BD", "ACD"). This keeps words like "bad" out.
    for (let i = 1; i < letters.length; i++) {
      if (letters[i] <= letters[i - 1]) return null;
    }
    return letters;
  }
  if (/^[कखगघङ]$/.test(t)) return [HINDI_LETTERS[t]];
  return null;
}

/**
 * What a printed answer LOOKS like. Pure; never looks at the question.
 *
 * - blank marks ("", "-", "NA", "?") → `{ values: [], kind: 'blank' }`
 * - a single digit 1-9 → kind 'option' (could still be a numeric answer; the
 *   matcher settles it from the question's type)
 * - any other plain number or a fraction → kind 'number', kept as printed
 * - option letters or several option numbers → kind 'option', one value each
 * - anything else (Bonus, a word, "10, 12") → kind 'text', the trimmed raw
 *
 * @param {unknown} raw
 * @returns {{ values: string[], kind: KeyKind }}
 */
export function parseAnswerValue(raw) {
  const trimmed = String(raw ?? "").trim();
  const s = cleanValue(trimmed);
  const lower = s.toLowerCase();

  if (BLANK_WORDS.has(lower) || BLANK_WORDS.has(trimmed.toLowerCase())) return { values: [], kind: "blank" };
  if (TEXT_WORDS.has(lower)) return { values: [s], kind: "text" };

  if (DECIMAL_RE.test(s)) {
    return /^[1-9]$/.test(s) ? { values: [s], kind: "option" } : { values: [s], kind: "number" };
  }
  if (FRACTION_RE.test(s)) return { values: [s.replace(/\s+/g, "")], kind: "number" };

  const tokens = s.split(OPTION_SPLIT_RE).filter((t) => t !== "");
  if (tokens.length > 0) {
    const values = [];
    let allOptions = true;
    for (const token of tokens) {
      const labels = optionToken(token);
      if (!labels) {
        allOptions = false;
        break;
      }
      values.push(...labels);
    }
    if (allOptions && values.length > 0) return { values, kind: "option" };
  }

  return { values: [trimmed], kind: "text" };
}

/**
 * One key entry. `hint` is what Gemini said the kind was (null on the JSON
 * road); `kind` always comes from the shape.
 *
 * @param {number} n
 * @param {unknown} raw
 * @param {'option'|'number'|'text'|null} [hint]
 * @returns {KeyEntry}
 */
export function makeEntry(n, raw, hint = null) {
  const text = String(raw ?? "").trim();
  const { values, kind } = parseAnswerValue(text);
  const okHint = hint === "option" || hint === "number" || hint === "text" ? hint : null;
  return { n, raw: text, values, kind, hint: okHint };
}

/**
 * Sorted unique numbers as runs: [1,2,3,7,10,11,12] → "1–3, 7, 10–12".
 * A run of two prints both ("40, 41"). `prefix` goes before every number
 * ("Q" → "Q40, Q41", "Q1–Q3").
 *
 * @param {number[]} numbers
 * @param {string} [prefix]
 * @returns {string}
 */
export function compactRanges(numbers, prefix = "") {
  const list = [...new Set((Array.isArray(numbers) ? numbers : []).filter((x) => Number.isFinite(x)))].sort(
    (a, b) => a - b,
  );
  const parts = [];
  let i = 0;
  while (i < list.length) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    const a = list[i];
    const b = list[j];
    if (j === i) parts.push(`${prefix}${a}`);
    else if (j === i + 1) parts.push(`${prefix}${a}`, `${prefix}${b}`);
    else parts.push(`${prefix}${a}–${prefix}${b}`);
    i = j + 1;
  }
  return parts.join(", ");
}

/**
 * A section name reduced for comparison: NFKC, lower case, letters and
 * digits only. "PART A — Physics" → "partaphysics".
 *
 * @param {unknown} s
 * @returns {string}
 */
export function nameKey(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

/** A label as stored: tidy, ≤ 80 chars, null when empty. */
function tidyLabel(label) {
  if (typeof label !== "string") return null;
  const s = label.replace(/\s+/g, " ").trim().slice(0, 80);
  return s === "" ? null : s;
}

/** A question number from JSON or Gemini: 7, "7", "Q7", "7." → 7; else null. */
export function readQuestionNumber(x) {
  let n = null;
  if (typeof x === "number") n = x;
  else if (typeof x === "string") {
    const m = /^\s*(?:q(?:uestion)?\s*(?:no\.?)?\s*\.?\s*)?(\d{1,5})\s*\.?\s*$/i.exec(asciiDigits(x.normalize("NFKC")));
    if (m) n = Number(m[1]);
  }
  if (n === null || !Number.isInteger(n) || n < 1 || n > MAX_QUESTION_NUMBER) return null;
  return n;
}

/**
 * Raw groups → a finished KeyDoc: question numbers checked, long values cut,
 * duplicates resolved (last one wins), caps applied. Every change is a note.
 *
 * @param {{ label: string|null, items: { n: unknown, raw: string|null, hint?: any }[] }[]} rawGroups
 *   `raw === null` marks an answer that was not a number or text (skipped).
 * @param {'json'|'image'} source
 * @param {string[]} notes
 * @returns {KeyDoc}
 */
function finishDoc(rawGroups, source, notes) {
  const out = [];
  let badNumbers = 0;
  let badValues = 0;
  const cut = [];
  let total = 0;
  let overEntries = false;

  if (rawGroups.length > MAX_KEY_GROUPS) {
    notes.push(`The key has more than ${MAX_KEY_GROUPS} sections; only the first ${MAX_KEY_GROUPS} were used.`);
  }

  for (const group of rawGroups.slice(0, MAX_KEY_GROUPS)) {
    /** @type {Map<number, KeyEntry>} */
    const byN = new Map();
    const dups = [];
    for (const item of group.items) {
      const n = readQuestionNumber(item.n);
      if (n === null) {
        badNumbers++;
        continue;
      }
      if (item.raw === null) {
        badValues++;
        continue;
      }
      if (!byN.has(n) && total >= MAX_KEY_ENTRIES) {
        overEntries = true;
        continue;
      }
      let raw = String(item.raw).trim();
      if (raw.length > MAX_RAW_LENGTH) {
        raw = raw.slice(0, MAX_RAW_LENGTH);
        cut.push(n);
      }
      if (byN.has(n)) dups.push(n);
      else total++;
      // Map keeps the FIRST position for a repeated key: order stays as printed.
      byN.set(n, makeEntry(n, raw, item.hint ?? null));
    }
    if (dups.length > 0) {
      const where = group.label ? ` under "${group.label}"` : "";
      const list = compactRanges(dups, "Q");
      notes.push(
        dups.length === 1 || new Set(dups).size === 1
          ? `${list} appears twice in the key${where}; the last one was used`
          : `${list} appear twice in the key${where}; the last one was used each time`,
      );
    }
    out.push({ label: tidyLabel(group.label), entries: [...byN.values()] });
  }

  if (overEntries) {
    notes.push(`The key has more than ${MAX_KEY_ENTRIES} answers; only the first ${MAX_KEY_ENTRIES} were used.`);
  }
  if (badNumbers > 0) {
    notes.push(
      badNumbers === 1
        ? "1 answer had no usable question number and was skipped."
        : `${badNumbers} answers had no usable question number and were skipped.`,
    );
  }
  if (badValues > 0) {
    notes.push(
      badValues === 1
        ? "1 answer was not a number or text and was skipped."
        : `${badValues} answers were not a number or text and were skipped.`,
    );
  }
  if (cut.length > 0) {
    notes.push(`Some answers were longer than ${MAX_RAW_LENGTH} characters and were cut: ${compactRanges(cut, "Q")}`);
  }
  // A lone "i" is the roman one only in a key that prints ii, iii or iv
  // somewhere; elsewhere it stays the ninth letter (a conflict on any row
  // with fewer options), so "I" for Incorrect never saves option 1 (True).
  // "Ans:ii" and the full-width "Ans：ii" count too (":" anchors, NFKC folds).
  const romanKey = out.some((g) =>
    g.entries.some((e) => e.kind === "option" && /(^|[\s,;/&(\[:])(ii|iii|iv)([\s,;/&.)\]]|$)/i.test(e.raw.normalize("NFKC"))),
  );
  if (!romanKey) {
    for (const g of out) for (const e of g.entries) {
      if (e.kind === "option" && e.values.length === 1 && e.values[0] === "A" && /^[(\[]?i[)\].]?$/i.test(e.raw)) e.values = ["I"];
    }
  }
  return { groups: out, source, notes };
}

/** Total entries in a KeyDoc. */
export function countEntries(doc) {
  if (!doc || !Array.isArray(doc.groups)) return 0;
  return doc.groups.reduce((sum, g) => sum + (Array.isArray(g.entries) ? g.entries.length : 0), 0);
}

// ── JSON road ────────────────────────────────────────────────────────────

/**
 * The pieces of a pasted reply that might be the JSON. `strict` are tried
 * with JSON.parse; `repair` with jsonrepair, best guess first.
 */
function jsonCandidates(text) {
  let region = text;
  const start = region.indexOf(START_MARK);
  if (start >= 0) {
    region = region.slice(start + START_MARK.length);
    const end = region.indexOf(END_MARK);
    if (end >= 0) region = region.slice(0, end);
  }
  const fence = /```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)```/.exec(region);
  if (fence && /[[{]/.test(fence[1])) region = fence[1];

  const spans = [];
  const span = (opens, closes) => {
    const starts = opens.map((c) => region.indexOf(c)).filter((i) => i >= 0);
    if (starts.length === 0) return;
    const from = Math.min(...starts);
    const to = Math.max(...closes.map((c) => region.lastIndexOf(c)));
    // No closing bracket after the start: a cut-off reply. Hand the tail to
    // the repairer, which can close what was left open.
    spans.push(to > from ? region.slice(from, to + 1) : region.slice(from));
  };
  span(["{", "["], ["}", "]"]);
  span(["{"], ["}"]);
  span(["["], ["]"]);

  const scan = scanBrackets(region);
  const tidy = (list) => [...new Set(list.map((x) => x.trim()).filter((x) => x !== ""))];
  // Prose with brackets of its own ("{x} was odd") spoils the first-to-last
  // cut, so every closed top-level {…} block is tried as well. A reply cut
  // off after an earlier "}" is repaired from its open block FIRST, or every
  // section past that "}" would be lost.
  return {
    strict: tidy([...spans, ...scan.blocks]),
    repair: tidy(scan.openTail ? [scan.openTail, ...spans] : [...spans, ...scan.blocks]),
  };
}

/**
 * One left-to-right pass over the brackets (strings respected): the closed
 * top-level `{…}` blocks (at most 40), and `openTail`: when the text ends
 * inside a block that starts like JSON (`{"`, `[{`, `[[`, `["`), that
 * block to the end — a cut-off reply. A stray "{" in prose is not one.
 */
function scanBrackets(s) {
  const blocks = [];
  const stack = [];
  let inString = false;
  let blockStart = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (stack.length === 0 && c !== "{" && c !== "[") continue; // prose
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{" || c === "[") {
      if (stack.length === 0) blockStart = i;
      stack.push(c === "{" ? "}" : "]");
    } else if (c === "}" || c === "]") {
      if (stack[stack.length - 1] !== c) continue; // a stray closer: ignore it
      stack.pop();
      if (stack.length === 0 && s[blockStart] === "{" && blocks.length < 40) blocks.push(s.slice(blockStart, i + 1));
    }
  }
  const open = stack.length > 0 ? s.slice(blockStart) : "";
  return { blocks, openTail: /^[{[]\s*["{[]/.test(open) ? open : "" };
}

/** One candidate → the parsed object/array, or undefined. Strict JSON, or jsonrepair's reading. */
function parseCandidate(text, repair) {
  try {
    const v = JSON.parse(repair ? jsonrepair(text) : text);
    return v !== null && typeof v === "object" ? v : undefined;
  } catch {
    return undefined;
  }
}

const NUMBER_KEYS = ["q", "q_no", "qno", "n", "no", "number", "question", "question_no", "questionNo"];
const ANSWER_KEYS = ["answer", "ans", "a", "correct", "correct_answer", "value"];
const META_KEYS = new Set(["schema", "notes", "note", "title", "name", "label", "exam", "version", "source"]);

/** A JSON answer value → the printed text, "" for blank, null when unusable. */
function valueToRaw(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    const parts = [];
    for (const x of v) {
      if (x === null || x === undefined) continue;
      if (typeof x === "number" && Number.isFinite(x)) parts.push(String(x));
      else if (typeof x === "string") {
        if (x.trim() !== "") parts.push(x.trim());
      } else return null;
    }
    return parts.join(",");
  }
  return null;
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** True for `{ "1": 4, "2": "b" }` — every non-meta key is a question number. */
function isNumberMap(v) {
  if (!isPlainObject(v)) return false;
  const keys = Object.keys(v).filter((k) => !META_KEYS.has(k));
  return keys.length > 0 && keys.every((k) => readQuestionNumber(k) !== null);
}

/**
 * `<map>` or `<list>` → raw items, or null when it is neither.
 * @returns {{ n: unknown, raw: string|null }[] | null}
 */
function readAnswers(answers, notes) {
  if (Array.isArray(answers)) {
    const items = [];
    let unnumbered = 0;
    const isPair = (item) => Array.isArray(item) && item.length >= 2;
    // Bare answers are numbered by place only in a list of nothing but bare
    // answers. Among [n, value] pairs or { q, answer } objects, a lone item
    // is a cut-off pair ("[3" repaired to [3]): its number is not an answer.
    const numbered = answers.some((item) => isPair(item) || isPlainObject(item));
    answers.forEach((item, i) => {
      if (isPair(item)) {
        items.push({ n: item[0], raw: valueToRaw(item[1]) });
      } else if (isPlainObject(item)) {
        const nKey = NUMBER_KEYS.find((k) => k in item);
        const aKey = ANSWER_KEYS.find((k) => k in item);
        items.push({ n: nKey ? item[nKey] : undefined, raw: aKey ? valueToRaw(item[aKey]) : "" });
      } else if (numbered) {
        items.push({ n: undefined, raw: null });
      } else {
        // A bare list of answers: number them in order.
        unnumbered++;
        items.push({ n: i + 1, raw: valueToRaw(item) });
      }
    });
    if (unnumbered > 0) {
      notes.push("Some answers had no question numbers, so they were numbered 1, 2, 3… in order.");
    }
    return items;
  }
  if (isPlainObject(answers)) {
    return Object.keys(answers)
      .filter((k) => !META_KEYS.has(k))
      .map((k) => ({ n: k, raw: valueToRaw(answers[k]) }));
  }
  return null;
}

/** A `sections` item → a raw group, or null. */
function readSection(item, notes) {
  if (!isPlainObject(item)) return null;
  const label = [item.name, item.label, item.section, item.title].find((x) => typeof x === "string") ?? null;
  const answers = "answers" in item ? item.answers : "entries" in item ? item.entries : item.key;
  if (answers === null || answers === undefined) return { label, items: [] };
  const items = readAnswers(answers, notes);
  return items ? { label, items } : null;
}

/**
 * `{ "Physics": { "1": 4 }, "Chemistry": { "answers": { … } } }` → groups
 * labelled by key, or null unless EVERY non-meta value is a section.
 */
function readNamedSections(obj, notes) {
  const keys = Object.keys(obj).filter((k) => !META_KEYS.has(k));
  if (keys.length === 0) return null;
  const groups = [];
  for (const k of keys) {
    const v = obj[k];
    if (isNumberMap(v)) {
      groups.push({ label: k, items: readAnswers(v, notes) });
    } else if (isPlainObject(v) && ("answers" in v || "entries" in v)) {
      const g = readSection({ name: k, ...v }, notes);
      if (!g) return null;
      groups.push(g);
    } else {
      return null;
    }
  }
  return groups;
}

/** The parsed JSON → raw groups, or null for a shape we do not know. */
function readShape(value, notes, depth = 0) {
  if (Array.isArray(value)) {
    // A bare list of sections: [ { "name": "Physics", "answers": {…} }, … ]
    if (value.length > 0 && value.every((x) => isPlainObject(x) && ("answers" in x || "entries" in x))) {
      const groups = value.map((x) => readSection(x, notes)).filter(Boolean);
      return groups.length > 0 ? groups : null;
    }
    const items = readAnswers(value, notes);
    return items ? [{ label: null, items }] : null;
  }
  if (!isPlainObject(value)) return null;

  const sections = Array.isArray(value.sections) ? value.sections : Array.isArray(value.groups) ? value.groups : null;
  if (sections) {
    return sections.map((x) => readSection(x, notes)).filter(Boolean);
  }
  const named = isPlainObject(value.sections) ? value.sections : isPlainObject(value.groups) ? value.groups : null;
  if (named) {
    const groups = readNamedSections(named, notes);
    return groups ?? null;
  }
  if ("answers" in value) {
    const items = readAnswers(value.answers, notes);
    return items ? [{ label: null, items }] : null;
  }
  if (isNumberMap(value)) {
    const items = readAnswers(value, notes);
    return items ? [{ label: null, items }] : null;
  }
  // One wrapper level: { "answer_key": { … } }. Before the by-name read, so
  // the wrapper's key never becomes a section called "answer_key".
  if (depth === 0) {
    for (const k of ["answer_key", "answerKey", "key", "data"]) {
      if (k in value && value[k] !== null && typeof value[k] === "object") {
        return readShape(value[k], notes, 1);
      }
    }
  }
  // { "Physics": { "1": 4 }, "Chemistry": { "1": 2 } } — sections by name.
  return readNamedSections(value, notes);
}

/**
 * Pasted text (or a .json file's text) → a KeyDoc.
 *
 * The text may be a whole chat reply: the JSON is cut out from between our
 * markers, else from a code fence, else from the first bracket to the last.
 *
 * @param {unknown} text
 * @returns {{ ok: true, doc: KeyDoc } | { ok: false, code: 'invalid_json'|'unknown_shape'|'empty', message: string }}
 */
export function parseAnswerKeyJson(text) {
  const fail = (code) => ({ ok: /** @type {false} */ (false), code, message: JSON_MESSAGES[code] });
  const src = typeof text === "string" ? text.replace(/^﻿/, "") : "";
  if (src.trim() === "") return fail("empty");

  // Strict JSON first; only when no candidate gives answers is jsonrepair
  // asked. Within a pass the candidate with the most answers wins (a stray
  // "[1]" in the prose must not beat the real key); a tie keeps the earlier.
  const candidates = jsonCandidates(src);
  let sawJson = false;
  let sawShape = false;
  for (const repair of [false, true]) {
    let best = null;
    for (const candidate of repair ? candidates.repair : candidates.strict) {
      const value = parseCandidate(candidate, repair);
      if (value === undefined) continue;
      sawJson = true;
      const notes = [];
      const rawGroups = readShape(value, notes);
      if (!rawGroups) continue;
      sawShape = true;
      const doc = finishDoc(rawGroups, "json", notes);
      const count = countEntries(doc);
      if (count > 0 && (!best || count > best.count)) best = { doc, count };
      // The repairer can turn prose into answers ("Hope this helps" as a
      // list item), so on that pass the first candidate that reads wins.
      if (repair && best) break;
    }
    if (best) return { ok: true, doc: best.doc };
  }
  if (!sawJson) return fail("invalid_json");
  return fail(sawShape ? "empty" : "unknown_shape");
}

// ── Image road ───────────────────────────────────────────────────────────

/**
 * The answer-key-extract function's reply → a KeyDoc. Gemini's kind is kept
 * as `hint`; the kind itself is re-read from the value. `found: false` gives a
 * doc with no groups (the dialog says nothing was found).
 *
 * Accepts the whole reply `{ ok, version, model, key }` or just `key`.
 *
 * @param {any} reply
 * @returns {KeyDoc}
 */
export function keyDocFromExtract(reply) {
  const key = reply && isPlainObject(reply.key) ? reply.key : reply;
  const notes = [];
  if (!isPlainObject(key) || key.found === false || !Array.isArray(key.groups)) {
    return { groups: [], source: "image", notes };
  }
  if (typeof key.notes === "string" && key.notes.trim() !== "") {
    notes.push(`Note from the AI: ${key.notes.trim()}`);
  }
  const rawGroups = key.groups.filter(isPlainObject).map((g) => ({
    label: typeof g.label === "string" ? g.label : null,
    items: (Array.isArray(g.entries) ? g.entries : []).filter(isPlainObject).map((e) => ({
      n: e.n,
      raw: typeof e.value === "string" ? e.value : typeof e.value === "number" ? String(e.value) : null,
      hint: e.kind,
    })),
  }));
  return finishDoc(rawGroups, "image", notes);
}
