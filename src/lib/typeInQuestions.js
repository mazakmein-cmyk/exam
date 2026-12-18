/**
 * typeInQuestions.js — an import's placeholder rows become the questions the
 * paper printed.
 *
 * WHY THIS EXISTS
 * The extraction prompt (src/lib/extractionPrompt.js) can only describe
 * choice questions. Every other kind — a number to type, a blank to fill,
 * true/false — it tells the AI to emit as a PLACEHOLDER: a "single" question
 * whose two options are sentinel strings, with no answer. What the AI read is
 * not lost, though. It rides in the same reply:
 *
 *   _extraction_summary.needs_manual_review
 *     { section, q_no: <printed>,
 *       reason: "placeholder — numeric/TITA unsupported in v1 (key: 7.00)" }
 *                               ↑ the KIND                      ↑ the KEY
 *   _extraction_summary.answer_key.transcript
 *     { "<section>": "1:3 2:1 21:7.00 …" }                      ← the KEY again
 *
 * Until 2026-12-17 the import stored the placeholder as it came, and a JEE
 * paper landed with fifteen "Single Correct" questions offering the options
 * "[Manual entry needed …]" and "[See PDF Q21 …]". This module reads the two
 * notes above and stores a Numeric / Text / True-False question with the
 * key's answer instead. Nothing here asks the AI for anything new: the prompt
 * and both edge functions are untouched, so no redeploy is involved.
 *
 * THE ONE RULE: A WRONG ANSWER IS WORSE THAN NO ANSWER
 * A candidate is marked against whatever is stored. So an answer is stored
 * only when the key prints one exact value for exactly this question:
 *
 *   • the kind comes from the question's own review note; a row with no
 *     note, or a note that says "match" or "options malformed", stays the
 *     placeholder it was (those need real options, typed by a person);
 *   • the key comes from that same note, or else from the transcript — and
 *     the transcript is believed only where the section's ordinary questions
 *     prove it is numbered the way the questions are (see transcriptFor);
 *   • a range ("4.0 to 4.2"), alternatives ("2 or 3"), a verdict ("Bonus")
 *     or two sources that disagree change the question's TYPE and leave the
 *     answer empty, with a line telling the creator what the key printed.
 *
 * Plain JS with JSDoc on purpose: the parser imports it as TypeScript
 * (allowJs) and the .mjs tests import this very file.
 *
 * The answer rules agree with the "Upload key" matcher
 * (lib/answerKeyImport/keyMatch.js): a plain number makes a numeric question,
 * a fraction makes a text one (the exam's number box takes no slash), and a
 * typed question stores NO options — the exam screen draws options whenever a
 * row has any. A test holds the two files to that.
 */

// ── The placeholder itself ──────────────────────────────────────────────

// Whatever sits between "needed" and "unsupported" is the dash: an em dash
// with or without spaces, a hyphen, or the mojibake a mis-decoded paste left.
const SENTINEL_PRIMARY_RE = /^\[manual entry needed\s*[^\sa-z0-9]*\s*unsupported type in v1\]$/;
const SENTINEL_HINT_RE = /^\[see pdf q\s*\d+ for the actual answer\]$/;

function sentinelText(option) {
  return String(option ?? "")
    .replace(/<[^>]*>/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&(mdash|ndash|#8212|#8211|#x2014|#x2013);/g, "-")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True when the options are the import's two sentinel strings and nothing
 * else. One real option beside them and this is false: real options are
 * never thrown away.
 *
 * @param {unknown} options
 * @returns {boolean}
 */
export function isImportPlaceholder(options) {
  if (!Array.isArray(options) || options.length < 2) return false;
  let primary = false;
  let hint = false;
  for (const option of options) {
    const text = sentinelText(option);
    if (SENTINEL_PRIMARY_RE.test(text)) primary = true;
    else if (SENTINEL_HINT_RE.test(text)) hint = true;
    else return false;
  }
  return primary && hint;
}

/**
 * The options a translation row stores, given the type of the primary row it
 * is paired with. A secondary import takes its type and answer from the
 * primary; if the primary is a typed question and this language's JSON still
 * carries the two sentinels, storing them would put two radio buttons on a
 * question that is answered by typing.
 *
 * Returns the SAME array in every other case.
 *
 * @template T
 * @param {unknown} primaryType
 * @param {T} options
 * @returns {T | []}
 */
export function optionsForTwin(primaryType, options) {
  if ((primaryType === "numeric" || primaryType === "text") && isImportPlaceholder(options)) return [];
  return options;
}

// ── The review note: which kind of question, and what the key printed ────

/** @typedef {'numeric'|'sequence'|'truefalse'|'fill'|'descriptive'|'match'|'malformed'|'unknown'} NoteKind */

/**
 * Reads one needs_manual_review reason. Null when it is not about a
 * placeholder at all ("answer key — …", "math notation — …").
 *
 * The kind is read from the words BEFORE the key, so "(key: True)" on a
 * fill-in never makes it a true/false question. "match" and "malformed" are
 * tested first: a note that mentions either is never converted.
 *
 * @param {unknown} reason
 * @returns {{ kind: NoteKind, key: string | null } | null}
 */
export function readPlaceholderNote(reason) {
  if (typeof reason !== "string" || !/placeholder/i.test(reason)) return null;

  let key = null;
  let head = reason;
  const open = /\(\s*key\b\s*[:=]?/i.exec(reason);
  if (open) {
    const from = open.index + open[0].length;
    let depth = 1;
    let end = reason.length;
    for (let i = from; i < reason.length; i++) {
      if (reason[i] === "(") depth += 1;
      else if (reason[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    key = reason.slice(from, end).trim();
    head = reason.slice(0, open.index);
  }

  const text = head.toLowerCase();
  /** @type {NoteKind} */
  let kind = "unknown";
  if (/\bmatch/.test(text)) kind = "match";
  else if (/malformed|garbled/.test(text)) kind = "malformed";
  else if (/\bnumeric(al)?\b|\btita\b|\binteger\b|\bnat\b/.test(text)) kind = "numeric";
  else if (/\bsequence/.test(text)) kind = "sequence";
  else if (/\btrue\s*(?:\/|-|or)?\s*false\b/.test(text)) kind = "truefalse";
  else if (/\bfill|\bblank/.test(text)) kind = "fill";
  else if (/descriptive|subjective|essay/.test(text)) kind = "descriptive";

  return { kind, key: key === "" ? null : key };
}

// ── The printed key value ───────────────────────────────────────────────

/** One the exam screen's number box accepts. Same shape as keyMatch.js. */
const PLAIN_NUMBER_RE = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;
const FRACTION_RE = /^[+-]?\d+\s*\/\s*\d+$/;
/** What a key prints where it has nothing to say. */
const BLANK_KEYS = new Set(["", "-", "--", "*", "?", "na", "n/a", "nil", "null"]);
/** The examiner's ruling on the question, never its answer. */
const VERDICT_RE =
  /\b(?:bonus|drop|dropped|deleted|cancell?ed|withdrawn|grace|mta)\b|marks?\s+to\s+all|all\s+correct|बोनस|रद्द|निरस्त/i;
/**
 * Signs that the key printed more than one exact value: a range, a list,
 * alternatives, a tolerance — or notation no candidate can type.
 */
const UNCLEAR_RE =
  /\s(?:or|to|and)\s|\s(?:या|अथवा|से)\s|[,;|&~≈±<>≤≥\\$^_{}]|\/|\d\s*[-–—]\s*\d|\b(?:approx|about|all|none)\b/i;
const MAX_TYPED_ANSWER = 80;

function stripOuterPair(s) {
  if (s.length < 2) return s;
  for (const [open, close] of [["(", ")"], ["[", "]"]]) {
    if (s[0] !== open || s[s.length - 1] !== close) continue;
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === open) depth += 1;
      else if (s[i] === close) depth -= 1;
      if (depth === 0 && i < s.length - 1) return s;
    }
    return s.slice(1, -1).trim();
  }
  return s;
}

/** Brackets and a trailing full stop off, Devanagari digits and a typeset minus made plain. */
function cleanKey(raw) {
  let s = String(raw ?? "")
    .normalize("NFKC")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/−/g, "-")
    .replace(/^[–—](?=[\d.])/, "-")
    .replace(/\s+/g, " ")
    .trim();
  for (let round = 0; round < 3; round++) {
    const before = s;
    if (s.length > 1 && s.endsWith(".")) s = s.slice(0, -1).trim();
    s = stripOuterPair(s);
    if (s === before) break;
  }
  return s;
}

/**
 * A word answer as a candidate would type it: the key's own brackets, stray
 * spacing and a closing full stop off, and nothing else touched. cleanKey is
 * for telling WHAT a value is; storing its output would turn "m²" into "m2"
 * and "२१ अप्रैल" into "21 अप्रैल", which no longer match what is typed.
 */
function asPrinted(raw) {
  let s = String(raw ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  for (let round = 0; round < 3; round++) {
    const before = s;
    // "Ashoka." loses its full stop; "U.S.A." is spelled with it.
    if (s.length > 1 && s.indexOf(".") === s.length - 1) s = s.slice(0, -1).trim();
    s = stripOuterPair(s);
    if (s === before) break;
  }
  return s;
}

/**
 * What a printed key value is, before anyone asks which question it is for.
 *
 *   none      nothing printed ("", "?", "-", "NA")
 *   verdict   Bonus / Dropped / Marks to all
 *   number    one plain number, as printed ("7.00", "-3", ".5")
 *   fraction  "3/4", spaces out
 *   word      one exact value that is not a number ("Ashoka", "DBCA"),
 *             kept as printed
 *   unclear   a range, a list, alternatives, or notation nobody can type
 *
 * `shown` is the value as the key printed it, for quoting back to the creator.
 *
 * @param {unknown} raw
 * @returns {{ state: 'none'|'verdict'|'number'|'fraction'|'word'|'unclear', value: string, shown: string }}
 */
export function readKey(raw) {
  const shown = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TYPED_ANSWER);
  const value = cleanKey(raw);
  if (BLANK_KEYS.has(value.toLowerCase())) return { state: "none", value: "", shown };
  if (VERDICT_RE.test(value)) return { state: "verdict", value, shown };
  if (PLAIN_NUMBER_RE.test(value)) return { state: "number", value, shown };
  if (FRACTION_RE.test(value)) return { state: "fraction", value: value.replace(/\s+/g, ""), shown };
  if (value.length > MAX_TYPED_ANSWER || UNCLEAR_RE.test(value)) return { state: "unclear", value, shown };
  return { state: "word", value: asPrinted(raw), shown };
}

// ── True / False ────────────────────────────────────────────────────────

/** Compared without case, and with one spelling per Hindi letter. */
const fold = (s) => s.normalize("NFKC").toLowerCase();
const TRUE_WORDS = new Set(["true", "t", "correct", "right", "yes", "सत्य", "सही"].map(fold));
const FALSE_WORDS = new Set(["false", "f", "incorrect", "wrong", "no", "असत्य", "गलत", "ग़लत"].map(fold));
/** The two options, in the language the paper is being imported in. */
const TRUE_FALSE_OPTIONS = { en: ["True", "False"], hi: ["सत्य", "असत्य"] };

/** @param {string} language */
export function trueFalseOptions(language) {
  return [...(TRUE_FALSE_OPTIONS[language] ?? TRUE_FALSE_OPTIONS.en)];
}

// ── The transcript ──────────────────────────────────────────────────────

/**
 * Section names compared the way a person reads them: case, spacing and
 * punctuation aside. Marks are kept — in Hindi the vowel signs are marks, and
 * without them "गणित" and "गुणित" would be one name.
 */
function nameKey(name) {
  return String(name ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

/**
 * "1:3 2:1 21:7.00" → Map { 1 → "3", 2 → "1", 21 → "7.00" }.
 *
 * A piece that does not start "<number>:" is the rest of the value before it
 * (the prompt forbids a space inside a token; a model that writes
 * "21:4.0 to 4.2" anyway must not be read as "21 is 4.0"). A number printed
 * twice is in `twice` and has no value: nobody can say which one is right.
 *
 * @param {unknown} line
 * @returns {{ tokens: Map<number, string>, twice: Set<number> }}
 */
export function readTranscriptLine(line) {
  const tokens = new Map();
  const twice = new Set();
  if (typeof line !== "string") return { tokens, twice };
  let last = null;
  for (const piece of line.split(/\s+/)) {
    if (piece === "") continue;
    const m = /^(\d{1,5})\s*[:=](.*)$/.exec(piece);
    if (!m) {
      if (last !== null && tokens.has(last)) tokens.set(last, `${tokens.get(last)} ${piece}`);
      continue;
    }
    const n = Number(m[1]);
    if (tokens.has(n) || twice.has(n)) {
      tokens.delete(n);
      twice.add(n);
      last = null;
      continue;
    }
    tokens.set(n, m[2]);
    last = n;
  }
  return { tokens, twice };
}

/** The option index a key label names: "(3)" → 2, "b" → 1, "ग" → 2. Null when it is no label. */
function labelIndex(token) {
  const t = cleanKey(token);
  if (/^[1-9]$/.test(t)) return Number(t) - 1;
  if (/^[a-j]$/i.test(t)) return t.toLowerCase().charCodeAt(0) - 97;
  const hindi = "कखगघङ".indexOf(t);
  return t.length === 1 && hindi >= 0 ? hindi : null;
}

/** How many ordinary questions must agree with the transcript before it is believed. */
const MIN_AGREEING = 3;

/**
 * The transcript's tokens for one section — or null when there is no proof
 * that token 21 means THIS section's question 21.
 *
 * The prompt keys tokens on the number printed in the paper, but a key page
 * is often numbered differently from the paper (one runs 1-90, the other
 * restarts per subject), and a model that keys its tokens on the key page's
 * numbers instead would hand question 21 the answer to another question.
 * The section's ordinary questions settle it: each already carries the
 * answer the model joined for it, so if its token names that same option,
 * the numbering is the paper's. Four in five must agree, of at least three.
 * A section with too few ordinary questions to tell (a "Section B" that is
 * all numeric) is believed only when its tokens are exactly its questions:
 * the same numbers, none missing, none extra.
 *
 * @param {any[]} questions  the section's accepted questions
 * @param {unknown} line     the section's transcript string
 */
function transcriptFor(questions, line) {
  const { tokens } = readTranscriptLine(line);
  if (tokens.size === 0) return null;

  const seen = new Map();
  for (const q of questions) {
    if (Number.isInteger(q.sourceQNo)) seen.set(q.sourceQNo, (seen.get(q.sourceQNo) ?? 0) + 1);
  }
  const unique = (q) => Number.isInteger(q.sourceQNo) && seen.get(q.sourceQNo) === 1;

  let agree = 0;
  let disagree = 0;
  for (const q of questions) {
    if (q.answer_type !== "single" || typeof q.correct_answer !== "string") continue;
    if (!unique(q) || isImportPlaceholder(q.options) || !tokens.has(q.sourceQNo)) continue;
    const idx = labelIndex(tokens.get(q.sourceQNo));
    if (idx === null) continue;
    if (String(idx) === q.correct_answer) agree += 1;
    else disagree += 1;
  }

  let aligned;
  if (agree + disagree >= MIN_AGREEING) {
    aligned = agree >= 4 * disagree;
  } else {
    aligned =
      disagree === 0 &&
      questions.length > 0 &&
      questions.every(unique) &&
      tokens.size === questions.length &&
      questions.every((q) => tokens.has(q.sourceQNo));
  }
  if (!aligned) return null;
  return { get: (q) => (unique(q) && tokens.has(q.sourceQNo) ? tokens.get(q.sourceQNo) : null) };
}

// ── One placeholder → one decision ──────────────────────────────────────

/** @typedef {{ type: 'numeric'|'text'|'single', options: string[], answer: string|null, why: string|null }} Decision */

const NAMES = { numeric: "a Numeric question", text: "a Text question", single: "a True/False question" };

function quote(s) {
  return `"${s}"`;
}

/**
 * Two printed values that say the same thing: "7" and "7.00", "(34)" and
 * "34". Two verdicts agree whatever their wording ("Bonus", "Marks to all"),
 * and so do two loose values: the transcript shortens "4.0 to 4.2" to
 * "4.0-4.2" by rule, and neither is stored anyway.
 */
function sameKey(a, b) {
  if (a.state !== b.state) return false;
  if (a.state === "number") return Number(a.value) === Number(b.value);
  if (a.state === "verdict" || a.state === "unclear" || a.state === "none") return true;
  return fold(a.value).replace(/\s+/g, "") === fold(b.value).replace(/\s+/g, "");
}

/**
 * What one placeholder becomes. Null means: leave it exactly as it is.
 *
 * @param {NoteKind} kind
 * @param {ReturnType<typeof readKey>} fromNote        the key in the question's own note
 * @param {ReturnType<typeof readKey> | null} fromGrid the key in the transcript; null when unproven
 * @param {string} language
 * @returns {Decision | null}
 */
export function decide(kind, fromNote, fromGrid, language) {
  if (kind === "match" || kind === "malformed") return null;

  // The note is the model's statement about this very question; the grid is
  // its working copy. Where both speak and disagree, neither is stored.
  let key = fromNote;
  let clash = null;
  if (fromNote.state === "none") {
    if (fromGrid) key = fromGrid;
  } else if (fromGrid && fromGrid.state !== "none" && !sameKey(fromNote, fromGrid)) {
    clash = `the key reads ${quote(fromNote.shown)} in one place and ${quote(fromGrid.shown)} in another`;
  }

  if (kind === "unknown") {
    // No note says what this question is. Only a number that cannot be an
    // option label proves it is one to type: "34", "7.00", "2035". A bare
    // 1-9 may be option 3 of a question whose options failed to import.
    if (clash || key.state !== "number" || /^[1-9]$/.test(key.value)) return null;
    return { type: "numeric", options: [], answer: key.value, why: null };
  }

  if (kind === "truefalse") {
    const options = trueFalseOptions(language);
    const word = fold(key.value);
    let answer = null;
    if (!clash && key.state === "word") {
      if (TRUE_WORDS.has(word)) answer = "0";
      else if (FALSE_WORDS.has(word)) answer = "1";
    }
    return { type: "single", options, answer, why: answer !== null ? null : whyEmpty(key, clash, "single", kind) };
  }

  /** @type {'numeric'|'text'} */
  let type = kind === "numeric" ? "numeric" : "text";
  let answer = null;
  if (!clash) {
    if (key.state === "number") {
      type = "numeric";
      answer = key.value;
    } else if (key.state === "fraction" && kind !== "sequence") {
      // The exam's number box takes no slash, so a fraction is typed as text.
      type = "text";
      answer = key.value;
    } else if (key.state === "word") {
      if (kind === "sequence") {
        if (/^[A-Za-z0-9]+$/.test(key.value)) answer = key.value;
      } else if (kind !== "numeric") {
        answer = key.value;
      }
    }
  }
  return { type, options: [], answer, why: answer !== null ? null : whyEmpty(key, clash, type, kind) };
}

/** The line a creator reads for a converted question that has no answer yet. */
function whyEmpty(key, clash, type, kind) {
  const act = type === "single" ? "tick the answer in the editor" : "type the answer in the editor";
  const head = `now ${NAMES[type]}`;
  if (clash) return `${head} — ${clash}; ${act}`;
  if (key.state === "none") {
    if (kind === "descriptive") {
      return `${head} — a written answer is marked right only when it matches exactly; type the expected answer in the editor, or remove the question`;
    }
    return `${head} — the import found no answer for it; ${act}`;
  }
  if (key.state === "verdict") return `${head} — the key says ${quote(key.shown)}; decide in the editor`;
  if (type === "single") return `${head} — the key prints ${quote(key.shown)}, which does not say True or False; ${act}`;
  return `${head} — the key prints ${quote(key.shown)}, which is not one exact answer the app can mark; ${act}`;
}

// ── The whole paper ─────────────────────────────────────────────────────

const MAX_LISTED = 40;

/**
 * Converts every placeholder the reply says enough about, in place.
 *
 * `sections[i].questions` are the parser's accepted questions for one
 * matched section: each has `q_no` (its position in the exam), `sourceQNo`
 * (the number the paper printed), `answer_type`, `options`, `correct_answer`.
 * Those three are the only fields ever written, and only on a question whose
 * options are the two sentinels.
 *
 * A secondary-language import gets the type and the options, never an
 * answer: the primary language owns the answer.
 *
 * @param {{
 *   sections: Array<{ name: string, questions: any[] }>,
 *   summary: any,
 *   language: string,
 *   isPrimary: boolean,
 *   jsonSectionCount: number,
 * }} input
 * @returns {{
 *   summary: any,
 *   converted: number,
 *   answered: number,
 *   sections: Array<{ name: string, changed: any[], warnings: string[] }>,
 * }}
 */
export function convertTypeInPlaceholders({ sections, summary, language, isPrimary, jsonSectionCount }) {
  const out = { summary, converted: 0, answered: 0, sections: [] };
  const notes = Array.isArray(summary?.needs_manual_review) ? summary.needs_manual_review : [];
  const grid = summary?.answer_key?.transcript;
  const gridNames = grid && typeof grid === "object" && !Array.isArray(grid) ? Object.keys(grid) : [];
  const onlyOneSection = jsonSectionCount === 1;

  /** Entries of `notes` to drop (answer stored) or rewrite (type changed, answer still owed). */
  const settled = new Map();

  for (const section of sections) {
    const questions = (Array.isArray(section?.questions) ? section.questions : []).filter((q) => q && typeof q === "object");
    const report = { name: section?.name ?? "", changed: [], warnings: [] };
    out.sections.push(report);
    if (!questions.some((q) => isImportPlaceholder(q.options))) continue;

    const wanted = nameKey(section.name);
    const mine = (name) => onlyOneSection || nameKey(name) === wanted;

    let line = null;
    const gridHits = gridNames.filter((name) => (onlyOneSection && gridNames.length === 1) || nameKey(name) === wanted);
    if (gridHits.length === 1) line = grid[gridHits[0]];
    const transcript = transcriptFor(questions, line);

    const held = new Map();
    for (const q of questions) {
      if (isImportPlaceholder(q.options) && Number.isInteger(q.sourceQNo)) {
        held.set(q.sourceQNo, (held.get(q.sourceQNo) ?? 0) + 1);
      }
    }

    const filled = [];
    for (const q of questions) {
      if (!isImportPlaceholder(q.options)) continue;
      // Two placeholders printed with the same number in one section: a note
      // for "Q3" could mean either, so neither is touched.
      if (!Number.isInteger(q.sourceQNo) || held.get(q.sourceQNo) !== 1) continue;

      const own = [];
      for (const entry of notes) {
        if (!entry || typeof entry !== "object" || !mine(entry.section)) continue;
        const n = Number(/\d+/.exec(String(entry.q_no ?? ""))?.[0] ?? NaN);
        if (n !== q.sourceQNo) continue;
        const read = readPlaceholderNote(entry.reason);
        if (read) own.push({ entry, read });
      }
      // Several notes for one question must tell one story.
      const first = own[0]?.read ?? { kind: "unknown", key: null };
      const fromNote = readKey(first.key);
      if (own.some(({ read }) => read.kind !== first.kind || !sameKey(readKey(read.key), fromNote))) continue;

      const token = transcript ? transcript.get(q) : null;
      const decision = decide(first.kind, fromNote, token === null ? null : readKey(token), language);
      if (!decision) continue;

      const answer = isPrimary ? decision.answer : null;
      q.answer_type = decision.type;
      q.options = decision.options;
      q.correct_answer = answer;

      const where = q.sourceQNo !== q.q_no ? `Q${q.q_no} (PDF Q${q.sourceQNo})` : `Q${q.q_no}`;
      report.changed.push({ question: q, type: decision.type, answer, why: decision.why });
      out.converted += 1;
      if (answer !== null) {
        out.answered += 1;
        filled.push(`${where}: ${decision.type === "single" ? decision.options[Number(answer)] : answer}`);
        for (const { entry } of own) settled.set(entry, null);
      } else if (isPrimary) {
        report.warnings.push(`${where} is ${decision.why}.`);
        for (const { entry } of own) settled.set(entry, decision.why);
      } else {
        // The primary language owns the answer and says what is still owed.
        for (const { entry } of own) settled.set(entry, null);
      }
    }

    if (filled.length > 0) {
      const listed = filled.slice(0, MAX_LISTED).join(" · ");
      const more = filled.length > MAX_LISTED ? ` · and ${filled.length - MAX_LISTED} more` : "";
      report.warnings.unshift(
        `${filled.length} type-in question${filled.length === 1 ? "" : "s"} imported with the answer from the key — ${listed}${more}.`,
      );
    } else if (!isPrimary && report.changed.length > 0) {
      report.warnings.unshift(
        `${report.changed.length} type-in question${report.changed.length === 1 ? "" : "s"} imported without placeholder options; the type and the answer come from the primary language.`,
      );
    }
  }

  if (settled.size > 0) {
    out.summary = {
      ...summary,
      needs_manual_review: notes
        .filter((entry) => settled.get(entry) !== null)
        .map((entry) => (settled.has(entry) ? { ...entry, reason: settled.get(entry) } : entry)),
    };
  }
  return out;
}
