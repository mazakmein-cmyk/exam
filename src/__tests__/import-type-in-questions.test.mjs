/**
 * IMPORT — QUESTIONS ANSWERED BY TYPING ARRIVE AS WHAT THE PAPER PRINTED
 *
 * Run with: node src/__tests__/import-type-in-questions.test.mjs
 *
 * The report (2026-12-17): a JEE Main paper was imported, and Q21 — "Then
 * 4m + 2n is equal to ____", key (34) — landed as a "Single Correct" question
 * with the options "[Manual entry needed — unsupported type in v1]" and
 * "[See PDF Q21 for the actual answer]" and no answer. Fifteen of them per
 * paper, each to be rebuilt by hand.
 *
 * The extraction prompt can only describe choice questions, so it emits that
 * placeholder by design — but the same reply says what the question is and
 * what the key printed (the review note and the key transcript). The import
 * now reads those and stores a Numeric / Text / True-False question.
 *
 * What must stay true:
 *
 *  1. ONE RULE ABOVE THE REST: a wrong stored answer is worse than none. An
 *     answer is stored only for one exact value that is provably this
 *     question's. Ranges, alternatives, "Bonus", two sources that disagree,
 *     and a transcript nobody can prove is numbered like the paper all change
 *     the TYPE and leave the answer empty, with a line that quotes the key.
 *  2. A placeholder the reply says nothing useful about — no note, "match",
 *     "options malformed" — is stored exactly as before.
 *  3. A typed question stores NO options. The exam screen draws options
 *     whenever a row has any, so two leftover strings would put radio buttons
 *     on a question that is answered by typing — in every language.
 *  4. Nothing about a paper WITHOUT placeholders changes.
 *  5. No prompt change and no redeploy: the wording this reads is the wording
 *     the prompt already asks for, and a test holds the two together.
 *
 * parseExamJson is TypeScript, so it is bundled on the fly (esbuild arrives
 * with vite). Without esbuild the bundled sections report a skip.
 */

import { existsSync, readFileSync, rmSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import {
  convertTypeInPlaceholders,
  decide,
  isImportPlaceholder,
  optionsForTwin,
  readKey,
  readPlaceholderNote,
  readTranscriptLine,
  trueFalseOptions,
} from "../lib/typeInQuestions.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e.message}`);
    failed++;
    failures.push(name);
  }
}
function ok(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg ? msg + ": " : ""}expected ${b}, got ${a}`);
}

const PRIMARY = "[Manual entry needed — unsupported type in v1]";
const hint = (n) => `[See PDF Q${n} for the actual answer]`;
const sentinels = (n) => [PRIMARY, hint(n)];

// ─── 1. Recognising the placeholder ─────────────────────────────────────────
console.log("\n1. The placeholder is recognised, and real options are never thrown away");

test("the two sentinel strings, as the prompt prints them", () => {
  ok(isImportPlaceholder(sentinels(21)));
  ok(isImportPlaceholder([hint(7), PRIMARY]), "order does not matter");
});

test("any dash, an entity, a mojibake dash, a rich-text wrapper", () => {
  ok(isImportPlaceholder(["[Manual entry needed - unsupported type in v1]", hint(3)]), "hyphen");
  ok(isImportPlaceholder(["[Manual entry needed &mdash; unsupported type in v1]", hint(3)]), "entity");
  ok(isImportPlaceholder(["[Manual entry needed â€” unsupported type in v1]", hint(3)]), "mojibake");
  ok(isImportPlaceholder([`<p>${PRIMARY}</p>`, `<p>${hint(3)}</p>`]), "wrapped");
  ok(isImportPlaceholder(["[MANUAL ENTRY NEEDED — UNSUPPORTED TYPE IN V1]", "[see pdf q 3 for the actual answer]"]), "case");
});

test("one real option beside the sentinels and it is not a placeholder", () => {
  ok(!isImportPlaceholder([...sentinels(4), "42"]));
  ok(!isImportPlaceholder([PRIMARY, "42"]));
  ok(!isImportPlaceholder([PRIMARY, PRIMARY]), "the hint is missing");
  ok(!isImportPlaceholder([hint(1), hint(1)]), "the first sentinel is missing");
  ok(!isImportPlaceholder([PRIMARY]));
  ok(!isImportPlaceholder([]));
  ok(!isImportPlaceholder(null));
  ok(!isImportPlaceholder("x"));
  ok(!isImportPlaceholder(["12", "15", "18", "21"]));
});

// ─── 2. The review note ─────────────────────────────────────────────────────
console.log("\n2. The review note gives the kind and the key");

const PROMPT = read("src/lib/extractionPrompt.js");
const PROMPT_REASONS = [
  ["placeholder — numeric/TITA unsupported in v1", "numeric", null],
  ["placeholder — sequence-input unsupported in v1", "sequence", null],
  ["placeholder — true/false unsupported in v1", "truefalse", null],
  ["placeholder — fill-in unsupported in v1", "fill", null],
  ["placeholder — descriptive unsupported in v1", "descriptive", null],
  ["placeholder — match unsupported in v1", "match", null],
  ["placeholder — options malformed in PDF", "malformed", null],
  ["placeholder — numeric/TITA unsupported in v1 (key: 7.00)", "numeric", "7.00"],
  ["placeholder — numeric/TITA unsupported in v1 (key: 4.0 to 4.2)", "numeric", "4.0 to 4.2"],
  ["placeholder — sequence-input unsupported in v1 (key: 4123)", "sequence", "4123"],
  ["placeholder — true/false unsupported in v1 (key: True)", "truefalse", "True"],
  ["placeholder — fill-in unsupported in v1 (key: Ashoka)", "fill", "Ashoka"],
  ["placeholder — match unsupported in v1 (key: A-PS, B-Q, C-PR)", "match", "A-PS, B-Q, C-PR"],
];

for (const [reason, kind, key] of PROMPT_REASONS) {
  test(`${reason} → ${kind}${key ? `, key ${key}` : ""}`, () => {
    ok(PROMPT.includes(`"${reason}"`), "the extraction prompt no longer prints this reason — the reader and the prompt have drifted");
    eq(readPlaceholderNote(reason), { kind, key });
  });
}

test("a hyphen, no dash, other casing, a key in brackets of its own", () => {
  eq(readPlaceholderNote("Placeholder - Numeric/TITA unsupported in v1 (Key: (34))"), { kind: "numeric", key: "(34)" });
  eq(readPlaceholderNote("placeholder: integer type (key = 2035)"), { kind: "numeric", key: "2035" });
  eq(readPlaceholderNote("placeholder — numerical answer unsupported in v1 (key 16) verify"), { kind: "numeric", key: "16" });
  eq(readPlaceholderNote("placeholder — fill in the blank unsupported (key: New Delhi)"), { kind: "fill", key: "New Delhi" });
  eq(readPlaceholderNote("placeholder — true-false unsupported in v1"), { kind: "truefalse", key: null });
  eq(readPlaceholderNote("placeholder — numeric/TITA unsupported in v1 (key: )"), { kind: "numeric", key: null });
});

test("the kind is read from the words before the key", () => {
  eq(readPlaceholderNote("placeholder — fill-in unsupported in v1 (key: True)").kind, "fill");
  eq(readPlaceholderNote("placeholder — fill-in unsupported in v1 (key: numeric)").kind, "fill");
});

test("a note that mentions match or malformed is never a typed kind", () => {
  eq(readPlaceholderNote("placeholder — match the numeric columns, unsupported in v1").kind, "match");
  eq(readPlaceholderNote("placeholder — numeric options malformed in PDF").kind, "malformed");
});

test("a note with no kind in it is 'unknown', and 'Quantitative' is not TITA", () => {
  eq(readPlaceholderNote("placeholder — unsupported type in v1 (key: 34)"), { kind: "unknown", key: "34" });
  eq(readPlaceholderNote("placeholder — Quantitative Aptitude question, unsupported in v1").kind, "unknown");
});

test("a note that is not about a placeholder says nothing", () => {
  eq(readPlaceholderNote("answer key — no entry for printed Q17"), null);
  eq(readPlaceholderNote("math notation — numeric subscripts unclear"), null);
  eq(readPlaceholderNote(undefined), null);
  eq(readPlaceholderNote(42), null);
});

// ─── 3. The key value ───────────────────────────────────────────────────────
console.log("\n3. What a printed key value is");

const KEYS = [
  ["34", "number", "34"],
  ["(34)", "number", "34"],
  ["[2035]", "number", "2035"],
  ["7.00", "number", "7.00"],
  ["-3", "number", "-3"],
  ["−3", "number", "-3"],
  ["–0.5", "number", "-0.5"],
  ["+5", "number", "+5"],
  [".5", "number", ".5"],
  ["16.", "number", "16"],
  ["२१", "number", "21"],
  [7, "number", "7"],
  ["3/4", "fraction", "3/4"],
  ["3 / 4", "fraction", "3/4"],
  ["Ashoka", "word", "Ashoka"],
  ["New Delhi", "word", "New Delhi"],
  ["DBCA", "word", "DBCA"],
  ["34 cm", "word", "34 cm"],
  ["45%", "word", "45%"],
  ["True", "word", "True"],
  ["4.0 to 4.2", "unclear", null],
  ["4.0-4.2", "unclear", null],
  ["4.0–4.2", "unclear", null],
  ["2 or 3", "unclear", null],
  ["10, 12", "unclear", null],
  ["4, 1, 2, 3", "unclear", null],
  ["A-PS, B-Q, C-PR", "unclear", null],
  ["Ashoka/Asoka", "unclear", null],
  ["1,000", "unclear", null],
  ["x^2", "unclear", null],
  ["\\frac{1}{2}", "unclear", null],
  ["$5$", "unclear", null],
  ["7 ± 0.1", "unclear", null],
  ["≥ 5", "unclear", null],
  ["all", "unclear", null],
  ["None", "unclear", null],
  ["x".repeat(81), "unclear", null],
  ["Bonus", "verdict", null],
  ["Dropped", "verdict", null],
  ["Marks to all", "verdict", null],
  ["cancelled", "verdict", null],
  ["बोनस", "verdict", null],
  ["", "none", ""],
  ["?", "none", ""],
  ["-", "none", ""],
  ["NA", "none", ""],
  ["*", "none", ""],
  [null, "none", ""],
  [undefined, "none", ""],
];
for (const [raw, state, value] of KEYS) {
  const label = typeof raw === "string" && raw.length > 30 ? `${raw.length} characters` : JSON.stringify(raw);
  test(`${label} → ${state}${value ? ` ${JSON.stringify(value)}` : ""}`, () => {
    const got = readKey(raw);
    eq(got.state, state);
    if (value !== null) eq(got.value, value);
  });
}

test("a word answer is stored as printed: only the key's brackets and closing full stop go", () => {
  eq(readKey("(Ashoka.)").value, "Ashoka");
  eq(readKey("  New   Delhi ").value, "New Delhi");
  eq(readKey("U.S.A.").value, "U.S.A.", "an abbreviation is spelled with its full stops");
  eq(readKey("m²").value, "m²", "a superscript is not flattened to m2");
  eq(readKey("२१ अप्रैल").value, "२१ अप्रैल", "digits inside a word answer stay in their script");
  eq(readKey("[DBCA]").value, "DBCA");
  // A number is the opposite: one spelling, the one the number box takes.
  eq(readKey("२१").value, "21");
});

test("the value shown to a creator is what the key printed, brackets and all", () => {
  eq(readKey("  (4.0   to 4.2) ").shown, "(4.0 to 4.2)");
  ok(readKey("y".repeat(200)).shown.length <= 80, "a runaway value is cut before it is quoted");
});

// ─── 4. The transcript line ─────────────────────────────────────────────────
console.log("\n4. The key transcript");

const tokensOf = (line) => Object.fromEntries(readTranscriptLine(line).tokens);

test("one token per question, the value after the FIRST colon", () => {
  eq(tokensOf("1:3 2:1 3:(b) 9:AC 21:7.00 30:Bonus 41:?"), {
    1: "3", 2: "1", 3: "(b)", 9: "AC", 21: "7.00", 30: "Bonus", 41: "?",
  });
  eq(tokensOf("21:1:2"), { 21: "1:2" });
  eq(tokensOf("21=34"), { 21: "34" });
});

test("a space inside a token is the rest of that value, never a new answer", () => {
  // The prompt forbids it; a model that writes it anyway must not have
  // "21 is 4.0" read out of "21:4.0 to 4.2".
  eq(tokensOf("20:3 21:4.0 to 4.2 22:5"), { 20: "3", 21: "4.0 to 4.2", 22: "5" });
  eq(tokensOf("21: 34 22: 5"), { 21: " 34", 22: " 5" });
  eq(readKey(tokensOf("21: 34")[21]).value, "34");
});

test("a number printed twice has no value at all", () => {
  const { tokens, twice } = readTranscriptLine("1:3 2:1 1:4 3:2 1:9");
  eq(Object.fromEntries(tokens), { 2: "1", 3: "2" });
  eq([...twice], [1]);
});

test("the tail of a repeated token is not glued onto anything", () => {
  eq(tokensOf("5:2 1:3 1:4 to 6"), { 5: "2" });
});

test("nothing readable is an empty map", () => {
  eq(tokensOf(""), {});
  eq(tokensOf(null), {});
  eq(tokensOf({ a: 1 }), {});
  eq(tokensOf("Q21:34"), {});
});

// ─── 5. One placeholder → one decision ──────────────────────────────────────
console.log("\n5. What one placeholder becomes");

const NONE = readKey(null);
const d = (kind, note, grid = null, language = "en") =>
  decide(kind, readKey(note), grid === null ? null : readKey(grid), language);
const shape = (x) => (x ? [x.type, x.options, x.answer] : null);

test("numeric + a plain number → a Numeric question with that answer, as printed", () => {
  eq(shape(d("numeric", "34")), ["numeric", [], "34"]);
  eq(shape(d("numeric", "(7.00)")), ["numeric", [], "7.00"]);
  eq(shape(d("numeric", "5")), ["numeric", [], "5"]);
  eq(shape(d("numeric", "-0.5")), ["numeric", [], "-0.5"]);
  eq(d("numeric", "34").why, null);
});

test("numeric + a fraction → a Text question (the number box takes no slash)", () => {
  eq(shape(d("numeric", "3/4")), ["text", [], "3/4"]);
});

test("numeric + anything that is not one exact number → Numeric, no answer, the key quoted", () => {
  for (const key of ["4.0 to 4.2", "2 or 3", "34 cm", "five", "1,000"]) {
    const got = d("numeric", key);
    eq(shape(got), ["numeric", [], null], key);
    ok(got.why.includes(`"${key}"`), `the line does not quote ${key}: ${got.why}`);
    ok(got.why.startsWith("now a Numeric question — "), got.why);
    ok(got.why.endsWith("type the answer in the editor"), got.why);
  }
});

test("numeric + no key → Numeric, no answer", () => {
  const got = d("numeric", null);
  eq(shape(got), ["numeric", [], null]);
  eq(got.why, "now a Numeric question — the import found no answer for it; type the answer in the editor");
});

test("Bonus is the examiner's ruling, never the answer", () => {
  for (const kind of ["numeric", "fill", "sequence", "descriptive", "truefalse"]) {
    const got = d(kind, "Bonus");
    eq(got.answer, null, kind);
    ok(got.why.includes('the key says "Bonus"; decide in the editor'), got.why);
  }
});

test("fill-in → Text with the key's word; a number → Numeric", () => {
  eq(shape(d("fill", "Ashoka")), ["text", [], "Ashoka"]);
  eq(shape(d("fill", "New Delhi")), ["text", [], "New Delhi"]);
  eq(shape(d("fill", "12")), ["numeric", [], "12"]);
  eq(shape(d("fill", "3/4")), ["text", [], "3/4"]);
  eq(shape(d("fill", "Ashoka/Asoka")), ["text", [], null]);
  eq(shape(d("fill", null)), ["text", [], null]);
});

test("sequence → a number when it is one, a single run of letters, else no answer", () => {
  eq(shape(d("sequence", "4123")), ["numeric", [], "4123"]);
  eq(shape(d("sequence", "DBCA")), ["text", [], "DBCA"]);
  eq(shape(d("sequence", "4, 1, 2, 3")), ["text", [], null]);
  eq(shape(d("sequence", "D B C A")), ["text", [], null]);
  eq(shape(d("sequence", "1/2")), ["text", [], null]);
});

test("descriptive → Text, and the line says what the app can and cannot mark", () => {
  const got = d("descriptive", null);
  eq(shape(got), ["text", [], null]);
  ok(got.why.includes("marked right only when it matches exactly"), got.why);
  ok(got.why.includes("or remove the question"), got.why);
});

test("true/false → a choice question with two real options", () => {
  eq(shape(d("truefalse", "True")), ["single", ["True", "False"], "0"]);
  eq(shape(d("truefalse", "false")), ["single", ["True", "False"], "1"]);
  eq(shape(d("truefalse", "T")), ["single", ["True", "False"], "0"]);
  eq(shape(d("truefalse", "F.")), ["single", ["True", "False"], "1"]);
  eq(shape(d("truefalse", "सत्य")), ["single", ["True", "False"], "0"]);
  eq(shape(d("truefalse", "असत्य")), ["single", ["True", "False"], "1"]);
  eq(shape(d("truefalse", "ग़लत")), ["single", ["True", "False"], "1"]);
  eq(shape(d("truefalse", "ग़लत")), ["single", ["True", "False"], "1"], "decomposed nukta");
});

test("true/false in Hindi gets Hindi options; an unknown language gets English", () => {
  eq(shape(d("truefalse", "True", null, "hi")), ["single", ["सत्य", "असत्य"], "0"]);
  eq(trueFalseOptions("ta"), ["True", "False"]);
  const a = trueFalseOptions("en");
  a.push("x");
  eq(trueFalseOptions("en"), ["True", "False"], "the caller got the module's own array");
});

test("true/false with a key that says neither → options, no tick, the key quoted", () => {
  for (const key of ["1", "(a)", "Maybe", "True or False"]) {
    const got = d("truefalse", key);
    eq(shape(got), ["single", ["True", "False"], null], key);
    ok(got.why.startsWith("now a True/False question — "), got.why);
    ok(got.why.endsWith("tick the answer in the editor"), got.why);
  }
  eq(d("truefalse", null).why, "now a True/False question — the import found no answer for it; tick the answer in the editor");
});

test("match and malformed options are left exactly as they are", () => {
  eq(d("match", "A-PS, B-Q, C-PR"), null);
  eq(d("match", "34"), null);
  eq(d("malformed", "3"), null);
  eq(d("malformed", null), null);
});

test("no kind: only a number that cannot be an option label proves a type-in question", () => {
  eq(shape(d("unknown", "34")), ["numeric", [], "34"]);
  eq(shape(d("unknown", "7.00")), ["numeric", [], "7.00"]);
  eq(shape(d("unknown", "0")), ["numeric", [], "0"]);
  eq(shape(d("unknown", "-2")), ["numeric", [], "-2"]);
  for (const key of ["1", "3", "(4)", "9", "b", "Ashoka", "3/4", "4.0 to 4.2", "Bonus", null]) {
    eq(d("unknown", key), null, `unknown kind, key ${key}`);
  }
});

test("the transcript is used when the note carries no key", () => {
  eq(shape(d("numeric", null, "34")), ["numeric", [], "34"]);
  eq(shape(d("unknown", null, "2035")), ["numeric", [], "2035"]);
  eq(shape(d("fill", null, "Ashoka")), ["text", [], "Ashoka"]);
  eq(shape(d("numeric", null, "?")), ["numeric", [], null]);
});

test("the note and the transcript agreeing in other words is agreement", () => {
  eq(shape(d("numeric", "7.00", "7")), ["numeric", [], "7.00"]);
  eq(shape(d("numeric", "(34)", "34")), ["numeric", [], "34"]);
  eq(shape(d("fill", "Ashoka", "ashoka")), ["text", [], "Ashoka"]);
  eq(shape(d("numeric", "34", "?")), ["numeric", [], "34"], "an unreadable grid entry is silence");
  // The transcript shortens a range to one token by rule.
  const range = d("numeric", "4.0 to 4.2", "4.0-4.2");
  ok(!range.why.includes("in another"), range.why);
  const bonus = d("numeric", "Marks to all", "Bonus");
  ok(!bonus.why.includes("in another"), bonus.why);
});

test("the note and the transcript disagreeing stores neither", () => {
  const got = d("numeric", "34", "43");
  eq(shape(got), ["numeric", [], null]);
  eq(got.why, 'now a Numeric question — the key reads "34" in one place and "43" in another; type the answer in the editor');
  eq(d("numeric", "34", "Bonus").answer, null);
  eq(d("fill", "Ashoka", "Akbar").answer, null);
  eq(d("truefalse", "True", "False").answer, null);
  eq(d("unknown", "34", "43"), null, "with no kind either, the row is left alone");
});

// ─── 6. The whole paper ─────────────────────────────────────────────────────
console.log("\n6. A paper, section by section");

const mcq = (n, answer) => ({
  q_no: n, sourceQNo: n, text: `Q${n}`, answer_type: "single", options: ["12", "15", "18", "21"], correct_answer: answer,
});
const ph = (n, extra = {}) => ({
  q_no: n, sourceQNo: n, text: `Q${n}`, answer_type: "single", options: sentinels(n), correct_answer: null, ...extra,
});
const note = (section, q_no, reason) => ({ section, q_no, reason });
const NUMERIC = "placeholder — numeric/TITA unsupported in v1";
/** Twenty ordinary questions whose answers are label − 1 of the transcript below. */
const TWENTY = Array.from({ length: 20 }, (_, i) => mcq(i + 1, String(i % 4)));
const TWENTY_TOKENS = TWENTY.map((q) => `${q.q_no}:${Number(q.correct_answer) + 1}`).join(" ");
const clone = (x) => JSON.parse(JSON.stringify(x));

function run({ questions, notes = [], transcript, name = "Mathematics", isPrimary = true, language = "en", jsonSectionCount = 1, more = [] }) {
  const qs = clone(questions);
  const summary = {
    total_in_pdf: qs.length,
    needs_manual_review: clone(notes),
    answer_key: transcript === undefined ? undefined : { found: true, applied: true, transcript },
  };
  const frozen = JSON.stringify(summary);
  const out = convertTypeInPlaceholders({
    sections: [{ name, questions: qs }, ...more],
    summary,
    language,
    isPrimary,
    jsonSectionCount,
  });
  eq(JSON.stringify(summary), frozen, "the caller's summary object was changed");
  return { qs, out, summary };
}
const picked = (q) => [q.answer_type, q.options, q.correct_answer];

test("the reported paper: Q21-Q25 become Numeric questions with the key's answers", () => {
  const keys = { 21: "34", 22: "2035", 23: "16", 24: "34", 25: "216" };
  const { qs, out } = run({
    questions: [...TWENTY, ...Object.keys(keys).map((n) => ph(Number(n)))],
    notes: Object.entries(keys).map(([n, k]) => note("Mathematics", Number(n), `${NUMERIC} (key: ${k})`)),
    transcript: { Mathematics: `${TWENTY_TOKENS} 21:(34) 22:(2035) 23:(16) 24:(34) 25:(216)` },
  });
  for (const [n, k] of Object.entries(keys)) eq(picked(qs[Number(n) - 1]), ["numeric", [], k], `Q${n}`);
  eq([out.converted, out.answered], [5, 5]);
  eq(out.summary.needs_manual_review, [], "a question that needs nothing is still listed for review");
  eq(out.sections[0].warnings, [
    "5 type-in questions imported with the answer from the key — Q21: 34 · Q22: 2035 · Q23: 16 · Q24: 34 · Q25: 216.",
  ]);
  eq(out.sections[0].changed.map((c) => c.question === qs[c.question.q_no - 1]), [true, true, true, true, true]);
});

test("the ordinary questions are not touched at all", () => {
  const before = clone(TWENTY);
  const { qs } = run({
    questions: [...TWENTY, ph(21)],
    notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`)],
  });
  eq(qs.slice(0, 20), before);
});

test("only type, options and answer change on a converted question", () => {
  const { qs } = run({
    questions: [ph(21, { text: "<p>Then 4m + 2n is</p>", marks_config: { correct: 4 }, imageRegion: { page: 3 }, timeSeconds: 90 })],
    notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`)],
  });
  eq(qs[0], {
    q_no: 21, sourceQNo: 21, text: "<p>Then 4m + 2n is</p>", answer_type: "numeric", options: [], correct_answer: "34",
    marks_config: { correct: 4 }, imageRegion: { page: 3 }, timeSeconds: 90,
  });
});

test("a placeholder the model ticked by mistake loses the tick when it converts", () => {
  const { qs } = run({
    questions: [ph(21, { correct_answer: "0" }), ph(22, { correct_answer: "1" })],
    notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`), note("Mathematics", 22, NUMERIC)],
  });
  eq(picked(qs[0]), ["numeric", [], "34"]);
  eq(picked(qs[1]), ["numeric", [], null]);
});

test("no key in the note: the transcript answers, because the section's MCQs prove its numbering", () => {
  const { qs, out } = run({
    questions: [...TWENTY, ph(21), ph(22)],
    notes: [note("Mathematics", 21, NUMERIC), note("Mathematics", 22, NUMERIC)],
    transcript: { Mathematics: `${TWENTY_TOKENS} 21:34 22:?` },
  });
  eq(picked(qs[20]), ["numeric", [], "34"]);
  eq(picked(qs[21]), ["numeric", [], null]);
  eq(out.summary.needs_manual_review, [
    note("Mathematics", 22, "now a Numeric question — the import found no answer for it; type the answer in the editor"),
  ]);
  eq(out.sections[0].warnings, [
    "1 type-in question imported with the answer from the key — Q21: 34.",
    "Q22 is now a Numeric question — the import found no answer for it; type the answer in the editor.",
  ]);
});

test("a transcript numbered unlike the paper is not believed: type changes, answer stays empty", () => {
  // Every token shifted by one question — what a key page numbered from a
  // different starting point looks like when a model keys on IT.
  const shifted = TWENTY.map((q) => `${q.q_no + 1}:${Number(q.correct_answer) + 1}`).join(" ");
  const { qs, out } = run({
    questions: [...TWENTY, ph(21)],
    notes: [note("Mathematics", 21, NUMERIC)],
    transcript: { Mathematics: `1:2 ${shifted}` },
  });
  eq(picked(qs[20]), ["numeric", [], null]);
  eq(out.answered, 0);
});

test("four in five ordinary questions must agree, and at least three", () => {
  const tokens = (wrong) =>
    TWENTY.map((q, i) => `${q.q_no}:${((Number(q.correct_answer) + (i < wrong ? 1 : 0)) % 4) + 1}`).join(" ");
  const answerWith = (wrong) =>
    run({
      questions: [...TWENTY, ph(21)],
      notes: [note("Mathematics", 21, NUMERIC)],
      transcript: { Mathematics: `${tokens(wrong)} 21:34` },
    }).qs[20].correct_answer;
  eq(answerWith(0), "34");
  eq(answerWith(4), "34", "16 agree, 4 disagree is four in five");
  eq(answerWith(5), null, "15 agree, 5 disagree is not");

  const few = (n, extra = "") =>
    run({
      questions: [...TWENTY.slice(0, n), ph(21)],
      notes: [note("Mathematics", 21, NUMERIC)],
      transcript: { Mathematics: `${TWENTY.slice(0, n).map((q) => `${q.q_no}:${Number(q.correct_answer) + 1}`).join(" ")} 21:34${extra}` },
    }).qs[n].correct_answer;
  eq(few(3), "34", "three agreeing questions are enough");
  eq(few(3, " 22:5"), "34", "and with three, a token the section has no question for changes nothing");
  eq(few(2), "34", "two, and the tokens are exactly the section's questions");
  eq(few(2, " 22:5"), null, "two, and the transcript has a token the section has no question for");
});

test("a section that is all type-in questions is believed only when its tokens are exactly its questions", () => {
  const five = [21, 22, 23, 24, 25].map((n) => ph(n));
  const notes = five.map((q) => note("Physics Section B", q.sourceQNo, NUMERIC));
  const exact = run({ name: "Physics Section B", questions: five, notes, transcript: { "Physics Section B": "21:34 22:2035 23:16 24:34 25:216" } });
  eq(exact.qs.map((q) => q.correct_answer), ["34", "2035", "16", "34", "216"]);

  // The key page numbers this block 1-5; the paper prints 21-25.
  const other = run({ name: "Physics Section B", questions: five, notes, transcript: { "Physics Section B": "1:34 2:2035 3:16 4:34 5:216" } });
  eq(other.qs.map((q) => q.correct_answer), [null, null, null, null, null]);
  eq(other.qs.map((q) => q.answer_type), ["numeric", "numeric", "numeric", "numeric", "numeric"]);

  const short = run({ name: "Physics Section B", questions: five, notes, transcript: { "Physics Section B": "21:34 22:2035 23:16 24:34" } });
  eq(short.qs.map((q) => q.correct_answer), [null, null, null, null, null], "one token missing");
  const long = run({ name: "Physics Section B", questions: five, notes, transcript: { "Physics Section B": "21:34 22:2035 23:16 24:34 25:216 26:1" } });
  eq(long.qs.map((q) => q.correct_answer), [null, null, null, null, null], "one token too many");
  // Five tokens for five questions, but one of them is for a question this section does not have.
  const mixed = run({ name: "Physics Section B", questions: five, notes, transcript: { "Physics Section B": "21:34 22:2035 23:16 24:34 5:216" } });
  eq(mixed.qs.map((q) => q.correct_answer), [null, null, null, null, null], "the right count, the wrong numbers");
});

test("too few ordinary questions to tell, and one of them disagrees: not believed", () => {
  const { qs } = run({
    questions: [mcq(1, "0"), mcq(2, "0"), ph(21)],
    notes: [note("Mathematics", 21, NUMERIC)],
    transcript: { Mathematics: "1:1 2:3 21:34" },
  });
  eq(picked(qs[2]), ["numeric", [], null]);
});

test("the proof reads a key printed in letters or in Hindi letters just as well", () => {
  for (const labels of [["(a)", "(b)", "(c)", "(d)"], ["A", "B", "C", "D"], ["क", "ख", "ग", "घ"]]) {
    const { qs } = run({
      questions: [...TWENTY, ph(21)],
      notes: [note("Mathematics", 21, NUMERIC)],
      transcript: { Mathematics: `${TWENTY.map((q) => `${q.q_no}:${labels[Number(q.correct_answer)]}`).join(" ")} 21:34 22:1` },
    });
    eq(picked(qs[20]), ["numeric", [], "34"], labels.join(" "));
  }
});

test("a placeholder is never counted as proof, even one the model ticked", () => {
  // Two ordinary questions agree. The ticked placeholder's token "1" would
  // read as "option 1, and it is ticked 0: agreed" and make three.
  const { qs } = run({
    questions: [mcq(1, "0"), mcq(2, "1"), ph(20, { correct_answer: "0" }), ph(21)],
    notes: [note("Mathematics", 21, NUMERIC)],
    transcript: { Mathematics: "1:1 2:2 20:1 21:34 22:5" },
  });
  eq(picked(qs[3]), ["numeric", [], null]);
});

test("a placeholder that shares its printed number with another question gets nothing from the transcript", () => {
  // A paper whose Section B restarts at 1 inside one section: token 5 is the
  // answer to the ORDINARY question 5, which would read here as "the answer is 2".
  const { qs } = run({
    questions: [...TWENTY, { ...ph(5), q_no: 21 }],
    notes: [note("Mathematics", 5, NUMERIC)],
    transcript: { Mathematics: TWENTY_TOKENS },
  });
  eq(picked(qs[20]), ["numeric", [], null]);
});

test("the note's key needs no transcript at all", () => {
  for (const transcript of [undefined, {}, { Mathematics: "" }, { Chemistry: "21:99" }, "21:99", null, [1]]) {
    const { qs } = run({
      questions: [...TWENTY, ph(21)],
      notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`)],
      transcript,
      jsonSectionCount: 3,
    });
    eq(picked(qs[20]), ["numeric", [], "34"], JSON.stringify(transcript));
  }
});

test("the note and a believed transcript disagreeing: no answer, and the line names both", () => {
  const { qs, out } = run({
    questions: [...TWENTY, ph(21)],
    notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`)],
    transcript: { Mathematics: `${TWENTY_TOKENS} 21:43` },
  });
  eq(picked(qs[20]), ["numeric", [], null]);
  eq(out.summary.needs_manual_review[0].reason,
    'now a Numeric question — the key reads "34" in one place and "43" in another; type the answer in the editor');
});

test("a transcript that is NOT believed cannot veto the note either", () => {
  const { qs } = run({
    questions: [ph(21), mcq(22, "0")],
    notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`)],
    transcript: { Mathematics: "21:43 22:1 23:2" },
  });
  eq(picked(qs[0]), ["numeric", [], "34"]);
});

test("a range, a verdict and a fraction, as the review list will show them", () => {
  const { qs, out } = run({
    questions: [ph(21), ph(22), ph(23)],
    notes: [
      note("Mathematics", 21, `${NUMERIC} (key: 4.0 to 4.2)`),
      note("Mathematics", 22, `${NUMERIC} (key: Bonus)`),
      note("Mathematics", 23, `${NUMERIC} (key: 3/4)`),
    ],
  });
  eq(picked(qs[0]), ["numeric", [], null]);
  eq(picked(qs[1]), ["numeric", [], null]);
  eq(picked(qs[2]), ["text", [], "3/4"]);
  eq(out.summary.needs_manual_review, [
    note("Mathematics", 21, 'now a Numeric question — the key prints "4.0 to 4.2", which is not one exact answer the app can mark; type the answer in the editor'),
    note("Mathematics", 22, 'now a Numeric question — the key says "Bonus"; decide in the editor'),
  ]);
  eq([out.converted, out.answered], [3, 1]);
});

test("every kind in one section", () => {
  const { qs, out } = run({
    name: "General",
    questions: [ph(1), ph(2), ph(3), ph(4), ph(5), ph(6), ph(7)],
    notes: [
      note("General", 1, "placeholder — fill-in unsupported in v1 (key: Ashoka)"),
      note("General", 2, "placeholder — sequence-input unsupported in v1 (key: 4123)"),
      note("General", 3, "placeholder — true/false unsupported in v1 (key: False)"),
      note("General", 4, "placeholder — descriptive unsupported in v1"),
      note("General", 5, "placeholder — match unsupported in v1 (key: A-PS, B-Q, C-PR)"),
      note("General", 6, "placeholder — options malformed in PDF"),
      note("General", 7, "placeholder — sequence-input unsupported in v1 (key: DBCA)"),
    ],
  });
  eq(picked(qs[0]), ["text", [], "Ashoka"]);
  eq(picked(qs[1]), ["numeric", [], "4123"]);
  eq(picked(qs[2]), ["single", ["True", "False"], "1"]);
  eq(picked(qs[3]), ["text", [], null]);
  eq(picked(qs[4]), ["single", sentinels(5), null], "match");
  eq(picked(qs[5]), ["single", sentinels(6), null], "malformed");
  eq(picked(qs[6]), ["text", [], "DBCA"]);
  eq(out.summary.needs_manual_review.map((n) => n.q_no), [4, 5, 6]);
  eq(out.summary.needs_manual_review[1].reason, "placeholder — match unsupported in v1 (key: A-PS, B-Q, C-PR)");
  eq(out.summary.needs_manual_review[2].reason, "placeholder — options malformed in PDF");
  eq(out.sections[0].warnings[0],
    "4 type-in questions imported with the answer from the key — Q1: Ashoka · Q2: 4123 · Q3: False · Q7: DBCA.");
  eq([out.converted, out.answered], [5, 4]);
});

test("a placeholder with no note and no provable key stays exactly as it was", () => {
  const before = [ph(21), ph(22, { correct_answer: "1" })];
  const { qs, out, summary } = run({ questions: [...TWENTY, ...before], notes: [], transcript: { Mathematics: `${TWENTY_TOKENS} 21:3 22:b` } });
  eq(qs.slice(20), before);
  eq([out.converted, out.answered], [0, 0]);
  ok(out.summary === summary, "nothing changed, yet the summary was copied");
});

test("no note, but a believed transcript prints a number no option could have", () => {
  const { qs } = run({ questions: [...TWENTY, ph(21), ph(22)], transcript: { Mathematics: `${TWENTY_TOKENS} 21:2035 22:3` } });
  eq(picked(qs[20]), ["numeric", [], "2035"]);
  eq(picked(qs[21]), ["single", sentinels(22), null], "a bare 3 may be option 3");
});

test("notes that are about something else are neither used nor removed", () => {
  const others = [
    note("Mathematics", 21, "math notation — check the integral"),
    note("Mathematics", 5, "answer key — no entry for printed Q5"),
    note("Mathematics", 21, "figure — graph values unreadable"),
  ];
  const { qs, out } = run({
    questions: [...TWENTY, ph(21)],
    notes: [others[0], note("Mathematics", 21, `${NUMERIC} (key: 34)`), others[1], others[2]],
  });
  eq(picked(qs[20]), ["numeric", [], "34"]);
  eq(out.summary.needs_manual_review, others);
});

test("two notes for one question must tell one story", () => {
  const same = run({
    questions: [ph(21)],
    notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`), note("Mathematics", 21, `${NUMERIC} (key: 34.0)`)],
  });
  eq(picked(same.qs[0]), ["numeric", [], "34"]);
  eq(same.out.summary.needs_manual_review, [], "both copies of the note go");

  for (const second of [`${NUMERIC} (key: 43)`, "placeholder — fill-in unsupported in v1 (key: 34)", NUMERIC]) {
    const two = run({ questions: [ph(21)], notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`), note("Mathematics", 21, second)] });
    eq(picked(two.qs[0]), ["single", sentinels(21), null], second);
    eq(two.out.summary.needs_manual_review.length, 2, second);
  }
});

test("two placeholders printed with one number in a section: neither is touched", () => {
  const { qs, out } = run({
    questions: [ph(1), ph(2), { ...ph(1), q_no: 3 }],
    notes: [note("Mathematics", 1, `${NUMERIC} (key: 34)`), note("Mathematics", 2, `${NUMERIC} (key: 5)`)],
  });
  eq(picked(qs[0]), ["single", sentinels(1), null]);
  eq(picked(qs[2]), ["single", sentinels(1), null]);
  eq(picked(qs[1]), ["numeric", [], "5"]);
  eq(out.summary.needs_manual_review.map((n) => n.q_no), [1]);
});

test("a question the paper printed no number for is left alone", () => {
  const { qs } = run({
    questions: [{ ...ph(21), sourceQNo: undefined }],
    notes: [note("Mathematics", 21, `${NUMERIC} (key: 34)`)],
  });
  eq(qs[0].answer_type, "single");
  eq(qs[0].options, sentinels(21));
});

test("the editor's number and the paper's number are both named when they differ", () => {
  const { out } = run({
    name: "Chemistry",
    questions: [{ ...ph(51), q_no: 21 }, { ...ph(52), q_no: 22 }],
    notes: [note("Chemistry", 51, `${NUMERIC} (key: 7)`), note("Chemistry", 52, NUMERIC)],
  });
  eq(out.sections[0].warnings, [
    "1 type-in question imported with the answer from the key — Q21 (PDF Q51): 7.",
    "Q22 (PDF Q52) is now a Numeric question — the import found no answer for it; type the answer in the editor.",
  ]);
});

test("section names join whatever their case, spacing and punctuation", () => {
  const { qs } = run({
    name: "Physics — Section B",
    jsonSectionCount: 3,
    questions: [ph(21)],
    notes: [note("physics - section  b", 21, `${NUMERIC} (key: 34)`)],
  });
  eq(picked(qs[0]), ["numeric", [], "34"]);
});

test("Hindi section names differ by their vowel signs", () => {
  const { qs, out } = run({
    name: "गणित",
    jsonSectionCount: 2,
    questions: [ph(21), ph(22)],
    notes: [note("गुणित", 21, `${NUMERIC} (key: 34)`), note(" गणित ", 22, `${NUMERIC} (key: 5)`)],
  });
  eq(picked(qs[0]), ["single", sentinels(21), null], "a note for another section was used");
  eq(picked(qs[1]), ["numeric", [], "5"]);
  eq(out.converted, 1);
});

test("with several sections, a note for another section never crosses over", () => {
  const { qs, out } = run({
    name: "Physics",
    jsonSectionCount: 3,
    questions: [ph(21)],
    notes: [note("Chemistry", 21, `${NUMERIC} (key: 34)`), note("", 21, `${NUMERIC} (key: 35)`), { q_no: 21, reason: `${NUMERIC} (key: 36)` }],
    transcript: { Chemistry: "21:34" },
  });
  eq(picked(qs[0]), ["single", sentinels(21), null]);
  eq(out.summary.needs_manual_review.length, 3);
});

test("a one-section paper joins by number alone", () => {
  const { qs } = run({
    name: "Mathematics",
    jsonSectionCount: 1,
    questions: [...TWENTY, ph(21), ph(22)],
    notes: [note("JEE Main Maths", 21, `${NUMERIC} (key: 34)`), note("Maths", 22, NUMERIC)],
    transcript: { "Section A": `${TWENTY_TOKENS} 21:34 22:5` },
  });
  eq(picked(qs[20]), ["numeric", [], "34"]);
  eq(picked(qs[21]), ["numeric", [], "5"]);
});

test("each section is read against its own notes and its own transcript line", () => {
  const physics = [...clone(TWENTY), ph(21)];
  const chemistry = [...clone(TWENTY), ph(21)];
  const summary = {
    needs_manual_review: [note("Physics", 21, NUMERIC), note("Chemistry", 21, `${NUMERIC} (key: 9.5)`)],
    answer_key: { transcript: { Physics: `${TWENTY_TOKENS} 21:34`, Chemistry: `${TWENTY_TOKENS} 21:9.50` } },
  };
  const out = convertTypeInPlaceholders({
    sections: [{ name: "Physics", questions: physics }, { name: "Chemistry", questions: chemistry }],
    summary, language: "en", isPrimary: true, jsonSectionCount: 2,
  });
  eq(picked(physics[20]), ["numeric", [], "34"]);
  eq(picked(chemistry[20]), ["numeric", [], "9.5"]);
  eq(out.sections.map((s) => [s.name, s.changed.length]), [["Physics", 1], ["Chemistry", 1]]);
});

test("two transcript lines that both look like this section: neither is used", () => {
  const { qs } = run({
    name: "Physics",
    jsonSectionCount: 2,
    questions: [...TWENTY, ph(21)],
    notes: [note("Physics", 21, NUMERIC)],
    transcript: { Physics: `${TWENTY_TOKENS} 21:34`, "PHYSICS ": `${TWENTY_TOKENS} 21:35` },
  });
  eq(picked(qs[20]), ["numeric", [], null]);
});

test("more than forty answers are counted, not all listed", () => {
  const many = Array.from({ length: 45 }, (_, i) => ph(i + 1));
  const { out } = run({ questions: many, notes: many.map((q) => note("Mathematics", q.sourceQNo, `${NUMERIC} (key: ${q.sourceQNo * 2})`)) });
  const line = out.sections[0].warnings[0];
  ok(line.startsWith("45 type-in questions imported with the answer from the key — Q1: 2 · "), line);
  ok(line.endsWith("Q40: 80 · and 5 more."), line);
  ok(!line.includes("Q41:"), line);
});

test("a secondary language gets the type and the options, never an answer", () => {
  const { qs, out } = run({
    isPrimary: false,
    language: "hi",
    questions: [ph(21), ph(22), ph(23), ph(24)],
    notes: [
      note("Mathematics", 21, `${NUMERIC} (key: 34)`),
      note("Mathematics", 22, "placeholder — true/false unsupported in v1 (key: True)"),
      note("Mathematics", 23, "placeholder — match unsupported in v1"),
      note("Mathematics", 24, `${NUMERIC} (key: 4.0 to 4.2)`),
    ],
  });
  eq(picked(qs[0]), ["numeric", [], null]);
  eq(picked(qs[1]), ["single", ["सत्य", "असत्य"], null]);
  eq(picked(qs[2]), ["single", sentinels(23), null]);
  eq(picked(qs[3]), ["numeric", [], null]);
  eq([out.converted, out.answered], [3, 0]);
  eq(out.sections[0].warnings, [
    "3 type-in questions imported without placeholder options; the type and the answer come from the primary language.",
  ]);
  eq(out.summary.needs_manual_review.map((n) => n.q_no), [23]);
});

test("garbage in the summary never throws", () => {
  for (const summary of [null, undefined, "x", 7, [], { needs_manual_review: "no" }, { needs_manual_review: [null, 3, "x", {}, { q_no: {} }] }, { answer_key: 5 }, { answer_key: { transcript: null } }]) {
    const qs = [ph(21), mcq(1, "0")];
    const out = convertTypeInPlaceholders({ sections: [{ name: "A", questions: qs }], summary, language: "en", isPrimary: true, jsonSectionCount: 1 });
    eq(picked(qs[0]), ["single", sentinels(21), null], JSON.stringify(summary));
    ok(out.summary === summary, "an untouched summary must be handed back as it came");
  }
  const none = convertTypeInPlaceholders({ sections: [null, {}, { name: "A" }, { name: "B", questions: "x" }], summary: null, language: "en", isPrimary: true, jsonSectionCount: 4 });
  eq(none.converted, 0);
  // A hole in the question list beside a real placeholder.
  const holed = [null, ph(21), "x", mcq(1, "0")];
  const withHole = convertTypeInPlaceholders({
    sections: [{ name: "A", questions: holed }],
    summary: { needs_manual_review: [note("A", 21, `${NUMERIC} (key: 34)`)], answer_key: { transcript: { A: "1:1 21:34" } } },
    language: "en", isPrimary: true, jsonSectionCount: 1,
  });
  eq(picked(holed[1]), ["numeric", [], "34"]);
  eq(withHole.converted, 1);
});

// ─── 7. Twins ───────────────────────────────────────────────────────────────
console.log("\n7. A translation of a typed question stores no placeholder options");

test("numeric or text primary + the two sentinels → no options", () => {
  eq(optionsForTwin("numeric", sentinels(21)), []);
  eq(optionsForTwin("text", sentinels(21)), []);
});

test("every other case hands back the very array it was given", () => {
  const s = sentinels(21);
  const real = ["12", "15", "18", "21"];
  const empty = [];
  ok(optionsForTwin("single", s) === s, "an untouched placeholder keeps its two slots in every language");
  ok(optionsForTwin("multi", s) === s);
  ok(optionsForTwin(undefined, s) === s, "no primary row to pair with");
  ok(optionsForTwin(null, s) === s);
  ok(optionsForTwin("numeric", real) === real, "real options are not this function's to drop");
  ok(optionsForTwin("text", real) === real);
  ok(optionsForTwin("numeric", empty) === empty);
  ok(optionsForTwin("single", real) === real);
});

// ─── 8. Where it is wired ───────────────────────────────────────────────────
console.log("\n8. Wiring");

const PARSER = read("src/services/jsonImportParser.ts");
const MODULE = read("src/lib/typeInQuestions.js");

test("the module imports nothing: it runs in the parser and in node alike", () => {
  ok(!/^\s*import\s/m.test(MODULE), "typeInQuestions.js grew an import");
  ok(!/\brequire\(/.test(MODULE), "typeInQuestions.js grew a require");
});

test("the parser converts once, after renumbering, for matched sections only", () => {
  eq(PARSER.split("convertTypeInPlaceholders(").length - 1, 1, "calls");
  const renumber = PARSER.indexOf("q.q_no = idx + 1;");
  const call = PARSER.indexOf("convertTypeInPlaceholders(");
  ok(renumber > 0 && call > renumber, "the conversion must run after questions get their editor numbers");
  const block = PARSER.slice(call, call + 500);
  ok(block.includes(".filter((s) => s.matchedSectionId)"), "unmatched sections must not be converted");
  ok(block.includes("isPrimary: ctx.isPrimary"), "a secondary import must be told it is one");
  ok(block.includes("jsonSectionCount: json.sections.length"), "the section count is the JSON's, matched or not");
});

test("the report hands the dialogs the summary the conversion returned", () => {
  ok(PARSER.includes("extractionSummary: typeIn.summary,"), "the dialogs would list converted questions as placeholders");
  ok(PARSER.includes("typeIn: { converted: typeIn.converted, answered: typeIn.answered },"));
});

test("the stale 'is a PLACEHOLDER' warning is removed by its exact text", () => {
  eq(PARSER.split("placeholderWarning(").length - 1, 3, "one definition, one push, one removal");
});

test("the prompt and the AI import function are not part of this change", () => {
  // The whole point: what the AI already returns is enough. If the prompt
  // ever starts emitting real numeric questions, this module becomes a
  // fallback for old replies — but that is a prompt change and a redeploy.
  ok(PROMPT.includes('"[Manual entry needed — unsupported type in v1]"'), "the prompt no longer emits the placeholder this reads");
  ok(PROMPT.includes("ALSO log each placeholder in _extraction_summary.needs_manual_review"), "the prompt no longer logs the kind");
  ok(PROMPT.includes('"<exact section name>": "1:3 2:1 3:(b) 9:AC 21:7.00 30:Bonus 41:?"'), "the transcript format changed");
});

test("the live exam's secondary import stores twin options through optionsForTwin", () => {
  const live = read("src/pages/LiveExamDetail.tsx");
  ok(live.includes('import { optionsForTwin } from "@/lib/typeInQuestions.js";'));
  const start = live.indexOf("// Secondary language: pair to primary BY POSITION.");
  ok(start > 0, "the secondary branch moved");
  const branch = live.slice(start, live.indexOf("skippedNoCounterpart > 0", start) > 0 ? live.indexOf("skippedNoCounterpart > 0", start) : start + 4000);
  ok(branch.includes("const options = optionsForTwin(answerType, pics.options);"), "the guard is gone");
  ok(!branch.includes("options: aq.options"), "a secondary write still stores the JSON's options unguarded");
  ok(!branch.includes("options: pics.options"), "a secondary write stores the resolved options without the guard");
});

test("the mock exam's secondary import stores twin options through optionsForTwin", () => {
  const exam = read("src/pages/ExamDetail.tsx");
  ok(exam.includes('from "@/lib/typeInQuestions.js"'), "ExamDetail.tsx does not import the guard");
  ok(exam.includes("const twinOptions = optionsForTwin(primaryQ?.answer_type, pics.options);"), "the guard is gone");
  ok(exam.includes("options: twinOptions,"), "the secondary payload still stores the JSON's options unguarded");
});

test("the AI import's summary counts placeholders from what is stored, and names the filled answers", () => {
  const dialog = read("src/components/AiPdfImportDialog.tsx");
  ok(dialog.includes("/Manual entry needed/.test(JSON.stringify(q.options))"), "placeholders are no longer counted from the stored options");
  ok(dialog.includes("typeInAnswered: report.typeIn?.answered ?? 0,"));
  ok(dialog.includes("type-in answer{summary.typeInAnswered === 1 ? \"\" : \"s\"} filled from the key"));
});

// ─── 9. Agreement with "Upload key" ─────────────────────────────────────────
console.log("\n9. The import and Upload key store the same thing for the same key");

const KEY_MATCH = resolve(ROOT, "src/lib/answerKeyImport/keyMatch.js");
const KEY_DOC = resolve(ROOT, "src/lib/answerKeyImport/keyDoc.js");
if (!existsSync(KEY_MATCH) || !existsSync(KEY_DOC)) {
  console.log("  ⏭  lib/answerKeyImport is not in this checkout — skipping");
} else {
  const { valueFor, isPlaceholder } = await import(pathToFileURL(KEY_MATCH).href);
  const { makeEntry } = await import(pathToFileURL(KEY_DOC).href);
  const placeholder = { answer_type: "single", options: sentinels(21), correct_answer: null };

  test("both recognise the same row as a placeholder", () => {
    ok(isPlaceholder(placeholder) && isImportPlaceholder(placeholder.options));
  });

  test("where the import stores an answer on a numeric placeholder, Upload key would store the same", () => {
    for (const raw of ["34", "(34)", "2035", "7.00", "0", "5", "-3", "−3", ".5", "+5", "16.", "२१", "3/4", "3 / 4"]) {
      const mine = decide("numeric", readKey(raw), null, "en");
      const theirs = valueFor(placeholder, makeEntry(21, raw));
      ok(mine && mine.answer !== null, `the import stores nothing for ${raw}`);
      ok(theirs.ok && theirs.retype, `Upload key does not convert ${raw}`);
      eq([mine.type, mine.answer], [theirs.retype.to, theirs.value], raw);
      eq(theirs.retype.clearOptions, true, raw);
    }
  });

  test("a row the import converted is one Upload key finds already answered the same", () => {
    for (const raw of ["34", "7.00", "3/4"]) {
      const mine = decide("numeric", readKey(raw), null, "en");
      const stored = { answer_type: mine.type, options: mine.options, correct_answer: mine.answer };
      const again = valueFor(stored, makeEntry(21, raw));
      ok(again.ok, `${raw}: ${again.reason}`);
      eq(again.value, mine.answer, raw);
      ok(!again.retype, `${raw}: Upload key would change the row the import just stored`);
    }
  });

  test("neither stores a verdict", () => {
    for (const raw of ["Bonus", "Dropped", "cancelled"]) {
      eq(decide("numeric", readKey(raw), null, "en").answer, null, raw);
      eq(valueFor(placeholder, makeEntry(21, raw)).ok, false, raw);
    }
  });
}

// ─── 10. Through the real parser ────────────────────────────────────────────
console.log("\n10. parseExamJson, bundled");

let build = null;
try {
  ({ build } = await import("esbuild"));
} catch {
  console.log("  ⏭  esbuild unavailable — skipping (parseExamJson needs a bundle step)");
}

if (build) {
  const OUT = resolve(ROOT, ".type-in-test-bundle.mjs");
  await build({
    entryPoints: [resolve(ROOT, "src/services/jsonImportParser.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile: OUT,
    alias: { "@": resolve(ROOT, "src") },
    logLevel: "error",
  });
  const { parseExamJson } = await import(`${pathToFileURL(OUT).href}?t=${Date.now()}`);
  rmSync(OUT, { force: true });

  const ctx = (names, extra = {}) => ({
    language: "en",
    selectedLanguage: "en",
    isPrimary: true,
    supportedLanguages: ["en", "hi"],
    examSectionsForLanguage: names.map((name, i) => ({ id: `sec-${i}`, name, sort_order: i })),
    ...extra,
  });
  const rawMcq = (n, answer) => ({ q_no: n, text: `Question ${n}`, answer_type: "single", options: ["12", "15", "18", "21"], correct_answer: answer });
  const rawPh = (n) => ({ q_no: n, text: `Type-in question ${n}`, answer_type: "single", options: sentinels(n), correct_answer: null });
  const paper = (sections, summary, language = "en") =>
    `<<<EXAM_JSON_START>>>\n${JSON.stringify({ schema_version: "1.0", language, sections, _extraction_summary: summary })}\n<<<EXAM_JSON_END>>>`;
  const twentyRaw = Array.from({ length: 20 }, (_, i) => rawMcq(i + 1, String(i % 4)));
  const STALE = /is a PLACEHOLDER/;

  const jee = () =>
    paper(
      [{ name: "Mathematics", questions: [...twentyRaw, rawPh(21), rawPh(22), rawPh(23), rawPh(24), rawPh(25)] }],
      {
        total_in_pdf: 25,
        skipped: [],
        needs_manual_review: [
          note("Mathematics", 21, `${NUMERIC} (key: 34)`),
          note("Mathematics", 22, `${NUMERIC} (key: 2035)`),
          note("Mathematics", 23, `${NUMERIC} (key: 16)`),
          note("Mathematics", 24, `${NUMERIC} (key: 4.0 to 4.2)`),
          note("Mathematics", 25, "placeholder — match unsupported in v1"),
          note("Mathematics", 3, "answer key — entry illegible in scan (b or d)"),
        ],
        answer_key: { found: true, applied: true, transcript: { Mathematics: `${TWENTY_TOKENS} 21:(34) 22:(2035) 23:(16) 24:4.0-4.2 25:?` } },
      },
    );

  test("the reported paper, end to end", () => {
    const r = parseExamJson(jee(), ctx(["Mathematics"]));
    ok(r.ok, r.fatalReason);
    const qs = r.perSection[0].accepted;
    eq(qs.length, 25);
    eq(picked(qs[20]), ["numeric", [], "34"]);
    eq(picked(qs[21]), ["numeric", [], "2035"]);
    eq(picked(qs[22]), ["numeric", [], "16"]);
    eq(picked(qs[23]), ["numeric", [], null]);
    eq(picked(qs[24]), ["single", sentinels(25), null]);
    eq(qs[20].text, "Type-in question 21");
    eq(r.typeIn, { converted: 4, answered: 3 });
  });

  test("the warnings say what happened, and the stale placeholder warning is gone for converted rows only", () => {
    const r = parseExamJson(jee(), ctx(["Mathematics"]));
    eq(r.perSection[0].warnings, [
      "question #25 is a PLACEHOLDER (unsupported type — fill real options in the editor before publishing).",
      "3 type-in questions imported with the answer from the key — Q21: 34 · Q22: 2035 · Q23: 16.",
      'Q24 is now a Numeric question — the key prints "4.0 to 4.2", which is not one exact answer the app can mark; type the answer in the editor.',
    ]);
  });

  test("the review list the dialogs show: done rows leave, owed rows say what is owed, the rest is untouched", () => {
    const r = parseExamJson(jee(), ctx(["Mathematics"]));
    eq(r.extractionSummary.needs_manual_review, [
      note("Mathematics", 24, 'now a Numeric question — the key prints "4.0 to 4.2", which is not one exact answer the app can mark; type the answer in the editor'),
      note("Mathematics", 25, "placeholder — match unsupported in v1"),
      note("Mathematics", 3, "answer key — entry illegible in scan (b or d)"),
    ]);
    eq(r.extractionSummary.total_in_pdf, 25);
    eq(r.extractionSummary.answer_key.found, true);
  });

  test("the stale warning is found by the question's place in the JSON, not its place among accepted", () => {
    // Question #2 is rejected, so the placeholder is JSON #4 but accepted #3.
    const text = paper(
      [{ name: "A", questions: [rawMcq(1, "0"), { q_no: 2, text: "", answer_type: "single", options: ["a", "b"] }, rawMcq(3, "1"), rawPh(4), rawPh(5)] }],
      { needs_manual_review: [note("A", 4, `${NUMERIC} (key: 34)`), note("A", 5, "placeholder — options malformed in PDF")] },
    );
    const r = parseExamJson(text, ctx(["A"]));
    eq(r.perSection[0].skipped.length, 1);
    eq(r.perSection[0].warnings, [
      "question #5 is a PLACEHOLDER (unsupported type — fill real options in the editor before publishing).",
      "1 type-in question imported with the answer from the key — Q3 (PDF Q4): 34.",
    ]);
  });

  test("a section the exam does not have yet is not converted — and is, once it exists", () => {
    const before = parseExamJson(jee(), ctx([]));
    ok(before.ok);
    eq(before.unmatchedSections, ["Mathematics"]);
    eq(before.typeIn, { converted: 0, answered: 0 });
    eq(before.extractionSummary.needs_manual_review.length, 6);
    const after = parseExamJson(jee(), ctx(["Mathematics"]));
    eq(after.typeIn, { converted: 4, answered: 3 });
  });

  test("a paper with several sections, numbered straight through", () => {
    const chem = Array.from({ length: 20 }, (_, i) => rawMcq(i + 31, String(i % 4)));
    const chemTokens = chem.map((q) => `${q.q_no}:${Number(q.correct_answer) + 1}`).join(" ");
    const text = paper(
      [
        { name: "Physics", questions: [...twentyRaw, rawPh(21)] },
        { name: "Chemistry", questions: [...chem, rawPh(51), rawPh(52)] },
      ],
      {
        needs_manual_review: [note("Physics", 21, NUMERIC), note("Chemistry", 51, NUMERIC), note("Chemistry", 52, `${NUMERIC} (key: 7.00)`)],
        answer_key: { transcript: { Physics: `${TWENTY_TOKENS} 21:9`, Chemistry: `${chemTokens} 51:12 52:7` } },
      },
    );
    const r = parseExamJson(text, ctx(["Physics", "Chemistry"]));
    eq(picked(r.perSection[0].accepted[20]), ["numeric", [], "9"]);
    eq(picked(r.perSection[1].accepted[20]), ["numeric", [], "12"]);
    eq(picked(r.perSection[1].accepted[21]), ["numeric", [], "7.00"]);
    eq(r.perSection[1].accepted[20].q_no, 21);
    eq(r.perSection[1].accepted[20].sourceQNo, 51);
    eq(r.perSection[1].warnings, ["2 type-in questions imported with the answer from the key — Q21 (PDF Q51): 12 · Q22 (PDF Q52): 7.00."]);
    eq(r.extractionSummary.needs_manual_review, []);
  });

  test("a secondary-language import: typed rows carry no options and no answer", () => {
    const text = paper(
      [{ name: "गणित", questions: [...twentyRaw.map((q) => ({ ...q, correct_answer: undefined })), rawPh(21), rawPh(22)] }],
      { needs_manual_review: [note("गणित", 21, `${NUMERIC} (key: 34)`), note("गणित", 22, "placeholder — true/false unsupported in v1 (key: True)")] },
      "hi",
    );
    const r = parseExamJson(text, ctx(["गणित"], { language: "hi", selectedLanguage: "hi", isPrimary: false }));
    ok(r.ok, r.fatalReason);
    eq(picked(r.perSection[0].accepted[20]), ["numeric", [], null]);
    eq(picked(r.perSection[0].accepted[21]), ["single", ["सत्य", "असत्य"], null]);
    eq(r.typeIn, { converted: 2, answered: 0 });
  });

  test("a paper with no placeholders reports nothing new", () => {
    const summary = { needs_manual_review: [note("Mathematics", 3, "answer key — entry illegible in scan (b or d)")], answer_key: { transcript: { Mathematics: TWENTY_TOKENS } } };
    const r = parseExamJson(paper([{ name: "Mathematics", questions: twentyRaw }], summary), ctx(["Mathematics"]));
    eq(r.typeIn, { converted: 0, answered: 0 });
    eq(r.perSection[0].warnings, []);
    eq(r.extractionSummary, summary);
    eq(r.perSection[0].accepted.map(picked), twentyRaw.map((q) => ["single", q.options, q.correct_answer]));
  });

  test("a paper with no summary at all still imports, placeholders as before", () => {
    const text = `<<<EXAM_JSON_START>>>\n${JSON.stringify({ schema_version: "1.0", language: "en", sections: [{ name: "A", questions: [rawMcq(1, "0"), rawPh(2)] }] })}\n<<<EXAM_JSON_END>>>`;
    const r = parseExamJson(text, ctx(["A"]));
    ok(r.ok);
    eq(r.extractionSummary, null);
    eq(picked(r.perSection[0].accepted[1]), ["single", sentinels(2), null]);
    ok(r.perSection[0].warnings.some((w) => STALE.test(w)));
  });

  console.log("\n11. A JSON that names a typed answer outright");

  const native = (q) => parseExamJson(paper([{ name: "A", questions: [rawMcq(1, "0"), { q_no: 2, text: "Type it", ...q }] }], null), ctx(["A"]));

  test('"numeric" with a plain number is imported, not skipped', () => {
    for (const [given, stored] of [["34", "34"], [34, "34"], ["(7.00)", "7.00"], [["16"], "16"], ["-0.5", "-0.5"]]) {
      const r = native({ answer_type: "numeric", correct_answer: given });
      eq(r.perSection[0].skipped, [], JSON.stringify(given));
      eq(picked(r.perSection[0].accepted[1]), ["numeric", [], stored], JSON.stringify(given));
    }
  });

  test('"text" with one exact answer is imported', () => {
    eq(picked(native({ answer_type: "text", correct_answer: "Ashoka" }).perSection[0].accepted[1]), ["text", [], "Ashoka"]);
    eq(picked(native({ answer_type: "text", correct_answer: "3/4" }).perSection[0].accepted[1]), ["text", [], "3/4"]);
    eq(picked(native({ answer_type: "text", correct_answer: 12 }).perSection[0].accepted[1]), ["text", [], "12"]);
  });

  test("no answer, a blank or null: imported unmarked, without a warning", () => {
    for (const q of [{ answer_type: "numeric" }, { answer_type: "numeric", correct_answer: null }, { answer_type: "text", correct_answer: "" }, { answer_type: "numeric", correct_answer: "?" }]) {
      const r = native(q);
      eq(picked(r.perSection[0].accepted[1]), [q.answer_type, [], null], JSON.stringify(q));
      eq(r.perSection[0].warnings, [], JSON.stringify(q));
    }
  });

  test("an answer that is not one exact value: imported unmarked, with a warning", () => {
    for (const q of [
      { answer_type: "numeric", correct_answer: "4.0 to 4.2" },
      { answer_type: "numeric", correct_answer: "3/4" },
      { answer_type: "numeric", correct_answer: "five" },
      { answer_type: "numeric", correct_answer: ["1", "2"] },
      { answer_type: "numeric", correct_answer: { value: 3 } },
      { answer_type: "text", correct_answer: "Bonus" },
      { answer_type: "text", correct_answer: "Ashoka or Asoka" },
    ]) {
      const r = native(q);
      eq(r.perSection[0].skipped, [], JSON.stringify(q));
      eq(picked(r.perSection[0].accepted[1]), [q.answer_type, [], null], JSON.stringify(q));
      eq(r.perSection[0].warnings.length, 1, JSON.stringify(q));
      ok(/question #2: correct_answer is not one (plain number|exact answer) — left unmarked/.test(r.perSection[0].warnings[0]), r.perSection[0].warnings[0]);
    }
  });

  test("options on a typed question are dropped, and said to be", () => {
    const r = native({ answer_type: "numeric", options: ["1", "2", "3", "4"], correct_answer: "2" });
    eq(picked(r.perSection[0].accepted[1]), ["numeric", [], "2"]);
    eq(r.perSection[0].warnings, ["question #2 is a numeric question — its options were dropped (it is answered by typing)."]);
    const quiet = native({ answer_type: "text", options: [], correct_answer: "Ashoka" });
    eq(quiet.perSection[0].warnings, []);
    const blanks = native({ answer_type: "text", options: ["", null, "  "], correct_answer: "Ashoka" });
    eq(blanks.perSection[0].warnings, []);
  });

  test("a type the app does not have is still refused, and the message lists the four it has", () => {
    const r = native({ answer_type: "essay", options: ["a", "b"] });
    eq(r.perSection[0].skipped, [{ index: 1, reasons: ['unsupported answer_type "essay" (only "single", "multi", "numeric" or "text")'] }]);
  });

  test("a choice question still needs its options and its index, exactly as before", () => {
    eq(native({ answer_type: "single" }).perSection[0].skipped[0].reasons, ["missing options"]);
    eq(native({ answer_type: "single", options: ["a"] }).perSection[0].skipped[0].reasons, ["need at least 2 non-empty options (got 1)"]);
    eq(native({ answer_type: "single", options: ["a", "b"], correct_answer: "5" }).perSection[0].skipped[0].reasons, ['correct_answer index "5" out of range (0 - 1)']);
    eq(picked(native({ answer_type: "multi", options: ["a", "b", "c"], correct_answer: [2, "0", 2] }).perSection[0].accepted[1]), ["multi", ["a", "b", "c"], ["2", "0"]]);
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("\nFailed:");
  for (const name of failures) console.log(`  - ${name}`);
  process.exit(1);
}
