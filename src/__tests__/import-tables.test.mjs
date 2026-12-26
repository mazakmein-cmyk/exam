/**
 * JSON IMPORT — a table in the reply becomes a real table.
 *
 * Run with: node src/__tests__/import-tables.test.mjs
 *
 * The extraction prompt asks the AI to write a table as rows of text:
 *
 *     Year | 2015 | 2016 | 2017
 *     ---- | ---- | ---- | ----
 *     Sales | 20 | 35 | 41
 *
 * Until 2026-12-24 the import stored those rows as they came, so students saw
 * pipes and dashes. lib/importTables.js now turns them into the table the
 * editor's "Insert Table" button makes. What this file holds in place:
 *
 *   1. THE REAL SHAPES CONVERT. The rows below are the ones real replies
 *      used (spaced and compact dashed lines, in a question and in a passage).
 *   2. NOTHING ELSE IS TOUCHED. A pipe is also maths (|x|), a Hindi full stop
 *      typed as "|", and a divider in a sentence. A text with no table comes
 *      back the same string — one line is never a table.
 *   3. NO WORD IS LOST. Ragged rows, empty cells, a corner cell, money, a
 *      formula with a pipe in it: every cell keeps what the reply wrote.
 *   4. IT IS THE EDITOR'S TABLE. Same tags, same styles as RichTextEditor and
 *      QuestionForm — so the creator can edit it, and add rows, like their own.
 *   5. THE PROMPT AND THE CONVERTER AGREE. Every table the prompt shows the
 *      model is fed to the real parser and must come out a table; and the
 *      prompt lost none of its old table wording.
 *   6. A TABLE DOES NOT BREAK WHAT IS ROUND IT. Tags bring ">" into the
 *      text: "$a<b$" must still typeset. And every cell keeps a line of its
 *      own in the markup, so a "*" in one cell cannot pair with a "*" in the
 *      next. Judged on what the app's own display chain draws (sections
 *      10–13, from two hostile reviews).
 *
 * parseExamJson is TypeScript, so it is bundled on the fly (esbuild arrives
 * with vite).
 */

import { readFileSync, rmSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";

import { EXTRACTION_PROMPT, fillExtractionPromptContext } from "../lib/extractionPrompt.js";
import { TABLE_CELL_STYLE, TABLE_STYLE, convertImportTables } from "../lib/importTables.js";
import { insertPassageImage } from "../lib/importImages.js";
import { extractTables } from "../lib/questionPreview.js";
import { SANITIZE_CONFIG } from "../lib/sanitizeConfig.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(ROOT, ".import-tables-test-bundle.mjs");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");

let build;
try {
  ({ build } = await import("esbuild"));
} catch {
  console.log("\n  ⏭  esbuild unavailable — skipping (parseExamJson needs a bundle step)");
  process.exit(0);
}
await build({
  entryPoints: [resolve(ROOT, "src/services/jsonImportParser.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: OUT,
  alias: { "@": resolve(ROOT, "src") },
  logLevel: "error",
});
const { parseExamJson } = await import(pathToFileURL(OUT).href);

const DOMPurify = createDOMPurify(new JSDOM("").window);
const sanitize = (s) => DOMPurify.sanitize(s, SANITIZE_CONFIG);

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e.message}`);
    failed++;
  }
}
const same = (got, want, msg) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a !== b) throw new Error(`${msg ?? "not equal"}\n       got:  ${a}\n       want: ${b}`);
};
const ok = (cond, msg) => {
  if (!cond) throw new Error(msg ?? "assertion failed");
};

// ── Reading a converted table back, so a test can speak in cells. ──
// One line per cell and per row: the line breaks sit between table tags,
// where a browser draws nothing (see the header of lib/importTables.js).
const T_OPEN = `<table style="${TABLE_STYLE}"><tbody>\n`;
const T_CLOSE = "\n</tbody></table>";
const TD = `<td style="${TABLE_CELL_STYLE}">`;
/** Build the exact markup we expect: rows of cells; `head` bolds row 0. */
const table = (rows, head = true) =>
  T_OPEN +
  rows
    .map(
      (cells, k) =>
        `<tr>${cells.map((c) => `${TD}${c === "" ? "&nbsp;" : head && k === 0 ? `<b>${c}</b>` : c}</td>`).join("\n")}</tr>`,
    )
    .join("\n") +
  T_CLOSE;
/** The cells of every table in a string, tags and bold stripped. */
function gridsOf(html) {
  return [...html.matchAll(/<table\b[\s\S]*?<\/table>/g)].map((t) =>
    [...t[0].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) =>
      [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<\/?b>/g, "").replace("&nbsp;", "")),
    ),
  );
}
const convert = (s) => convertImportTables(s);
const untouched = (s, why) => {
  const r = convert(s);
  ok(r.text === s, `${why ?? "text"} was changed:\n       ${JSON.stringify(r.text)}`);
  same(r.tables, 0, "a table was counted");
};

const SECTION = "Quant";
const ctx = (over = {}) => ({
  language: "en",
  selectedLanguage: "en",
  isPrimary: true,
  supportedLanguages: ["en", "hi"],
  examSectionsForLanguage: [{ id: "s1", name: SECTION, sort_order: 0 }],
  ...over,
});
const doc = (questions, language = "en") =>
  JSON.stringify({ schema_version: "1.0", language, sections: [{ name: SECTION, questions }] });
function parse(questions, over) {
  const report = parseExamJson(doc(questions, over?.language), ctx(over));
  ok(report.ok, `parse failed: ${report.fatalReason}`);
  return { report, sec: report.perSection[0] };
}
const mcq = (q_no, extra = {}) => ({
  q_no,
  text: `Question ${q_no}?`,
  answer_type: "single",
  options: ["A", "B", "C", "D"],
  correct_answer: "1",
  ...extra,
});

// Rows copied from real replies (a CAT paper and an SSC MTS paper).
const SSC =
  "Study the table and answer the question. The table shows the number of employees in three organisations during three years.\n\nYear | 2015 | 2016 | 2017\n---- | ---- | ---- | ----\nL | 1421 | 1230 | 1652\nM | 1459 | 1825 | 1740\nN | 1620 | 1125 | 1235\n\nQuestion: What is the respective ratio between the employees of L in 2015 and N in 2017?";
const CAT =
  "Some statistics of these ratings for the five workers is given below.\n\nWorker | Ullas | Vasu | Waman | Xavier | Yusuf\n-------|-------|------|-------|--------|------\nMean rating | 2.2 | 3.8 | 3.4 | 3.6 | 2.6\nMedian rating | 2 | 4 | 4 | 4 | 3\nModel rating | 2 | 4 | 5 | 5 | 1 and 4\nRange of rating | 3 | 3 | 4 | 4 | 3";

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n1. The tables real replies write become the editor's table");

test("a table under a spaced dashed line, with text before and after", () => {
  const r = convert(SSC);
  same(r.tables, 1);
  same(
    r.text,
    "Study the table and answer the question. The table shows the number of employees in three organisations during three years." +
      table([
        ["Year", "2015", "2016", "2017"],
        ["L", "1421", "1230", "1652"],
        ["M", "1459", "1825", "1740"],
        ["N", "1620", "1125", "1235"],
      ]) +
      "Question: What is the respective ratio between the employees of L in 2015 and N in 2017?",
  );
});

test("a table under a compact dashed line (---|---) that ends the text", () => {
  const r = convert(CAT);
  same(r.tables, 1);
  same(gridsOf(r.text), [
    [
      ["Worker", "Ullas", "Vasu", "Waman", "Xavier", "Yusuf"],
      ["Mean rating", "2.2", "3.8", "3.4", "3.6", "2.6"],
      ["Median rating", "2", "4", "4", "4", "3"],
      ["Model rating", "2", "4", "5", "5", "1 and 4"],
      ["Range of rating", "3", "3", "4", "4", "3"],
    ],
  ]);
  ok(r.text.endsWith(T_CLOSE), "something trails the table");
});

test("no pipe row and no dashed line is left behind as text", () => {
  for (const src of [SSC, CAT]) {
    const { text } = convert(src);
    const outside = text.replace(/<table\b[\s\S]*?<\/table>/g, "");
    ok(!outside.includes("|") && !/-{3}/.test(outside), `table text survived: ${JSON.stringify(outside)}`);
  }
});

test("the blank lines round a table go; every other line break stays", () => {
  const r = convert("Line one.\nLine two.\n\n\nA | B\n--|--\n1 | 2\n\n\nLine three.\n\nLine four.");
  same(r.text, `Line one.\nLine two.${table([["A", "B"], ["1", "2"]])}Line three.\n\nLine four.`);
  ok(!/\n<table|<\/table>\n/.test(r.text), "a newline next to the table shows as an empty line (pre-wrap)");
});

test("the table markup holds line breaks only between its own tags, one cell a line", () => {
  for (const src of [SSC, CAT, "A | B\n--|--\n | 2\n**Total | 5**"]) {
    const t = convert(src).text.match(/<table\b[\s\S]*?<\/table>/)[0];
    // A browser draws no white space between table tags, even under
    // white-space: pre-wrap — anywhere else a "\n" would be an empty line.
    const flat = t.replace(/(<tbody>|<\/td>|<\/tr>)\n(?=<tr>|<td |<\/tbody>)/g, "$1");
    ok(!flat.includes("\n") && !/>\s+</.test(flat), "white space where pre-wrap would draw it");
    // Light markdown is read a line at a time: two cells on one line could
    // pair their stars (see section 10).
    for (const line of t.split("\n")) ok((line.match(/<td /g) ?? []).length <= 1, `two cells share a line: ${line.slice(0, 80)}`);
  }
});

test("two tables in one text are two tables", () => {
  const r = convert("First:\n\nA | B\n--|--\n1 | 2\n\nSecond:\n\nC | D | E\n--|--|--\n3 | 4 | 5");
  same(r.tables, 2);
  same(gridsOf(r.text), [
    [["A", "B"], ["1", "2"]],
    [["C", "D", "E"], ["3", "4", "5"]],
  ]);
  ok(r.text.includes(`${T_CLOSE}Second:${T_OPEN}`), "the text between two tables moved");
});

test("converting twice changes nothing more", () => {
  for (const src of [SSC, CAT, "A | B\n--|--\n1 | 2"]) {
    const once = convert(src).text;
    same(convert(once).text, once);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n2. A text with no table comes back the same string");

test("one line with pipes is never a table", () => {
  untouched("If f(x) = |x| + |y| then find f(2).");
  untouched("Options: (a) 1 | (b) 2 | (c) 3 | (d) 4");
  untouched("Time: 60 min | Marks: 100 | Negative: 0.25");
  untouched("A | B");
});

test("maths with pipes on several lines is left alone", () => {
  untouched("If $2|x|(x^{2}+1) = 5x^{2}$ then\nfind the value of $|x| + |y|$\nwhere $|y| = 3$.");
  untouched("Let h(x) = f(|x|) + |f(x)|.\nThen |h(0)| equals:");
  untouched("| x - 1 | + | x + 2 | = 5\n| x - 3 | + | x + 4 | = 7");
  untouched("| x | + | y | = 4\n| x | + | z | = 6\n| y | + | z | = 8");
});

test("a Hindi full stop typed as a pipe does not make rows", () => {
  untouched("राम घर गया | वह खाना खाया |\nसीता आई | वह गई |\nमोहन आया | वह गया |");
  untouched("निम्नलिखित कथनों पर विचार कीजिए |\nकथन सही है |");
});

test("too few rows with no dashed line is a coincidence, not a table", () => {
  untouched("Speed | 40\nTime | 3"); //         two rows of two
  untouched("Year | 2015 | 2016"); //          one row of three
  untouched("Pen | 5\nSome sentence.\nInk | 7\nCap | 9"); // never three in a row
});

test("rows that do not agree with each other are not a table", () => {
  untouched("a | b | c\nd | e\nf | g | h | i");
  untouched("a|b|c\nd|e|f\ng|h|i"); // no dashed line and nothing stands clear of the pipes
  untouched("| a | b\n| c | d\n| e | f"); // opens with a pipe, never closes: absolute values, not edges
});

test("a dashed line alone, or under a line with no pipe, is not a table", () => {
  untouched("Section A\n---------\nAnswer all questions.");
  untouched("Heading\n---|---\nnot | rows");
  untouched("---|---\n1 | 2");
});

test("plain text, an empty string and a non-string pass straight through", () => {
  untouched("What is the capital of India?");
  untouched("Line one\nLine two\n\nLine three");
  same(convert(""), { text: "", tables: 0 });
  same(convert(undefined), { tables: 0 });
  same(convert(null), { text: null, tables: 0 });
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n3. Every cell keeps what the reply wrote");

test("an empty cell is a blank cell, and a printed dash stays a dash", () => {
  const r = convert("Sport | A | B\n---|---|---\nHockey |  | 30\nCricket | - | 35");
  same(
    r.text,
    table([
      ["Sport", "A", "B"],
      ["Hockey", "", "30"],
      ["Cricket", "-", "35"],
    ]),
  );
});

test("a short row is padded and a long row widens the table — no cell dropped", () => {
  same(gridsOf(convert("A | B | C\n---|---|---\n1 | 2\n3 | 4 | 5 | 6").text), [
    [
      ["A", "B", "C", ""],
      ["1", "2", "", ""],
      ["3", "4", "5", "6"],
    ],
  ]);
});

test("pipes at the edges of a row are edges; an empty corner cell is a cell", () => {
  same(gridsOf(convert("| Name | Age |\n|------|-----|\n| Asha | 21 |\n| Ravi | 23 |").text), [
    [["Name", "Age"], ["Asha", "21"], ["Ravi", "23"]],
  ]);
  same(gridsOf(convert(" | 2015 | 2016\n---|---|---\nA | 1 | 2\n| B | 3 | 4 |").text), [
    [["", "2015", "2016"], ["A", "1", "2"], ["B", "3", "4"]],
  ]);
});

test("a formula with a pipe in it is one cell", () => {
  const r = convert("Condition | Holds\n---|---\n$|x| < 2$ | yes\n$\\left|\\frac{a}{b}\\right| = 1$ | no\n\\(|y| > 0\\) | yes");
  same(gridsOf(r.text), [
    [
      ["Condition", "Holds"],
      ["$|x| < 2$", "yes"],
      ["$\\left|\\frac{a}{b}\\right| = 1$", "no"],
      ["\\(|y| > 0\\)", "yes"],
    ],
  ]);
});

test("money is not maths: $20 | $30 is two cells", () => {
  same(gridsOf(convert("Item | Old | New\n---|---|---\nPen | $20 | $30\nBook | $5 | $7").text), [
    [["Item", "Old", "New"], ["Pen", "$20", "$30"], ["Book", "$5", "$7"]],
  ]);
});

test("an unspaced |y| inside a cell survives when the dashed line gives the width", () => {
  same(gridsOf(convert("Expr | Value\n---|---\n|y| | 5\nf(|x|) | 2").text), [
    [["Expr", "Value"], ["|y|", "5"], ["f(|x|)", "2"]],
  ]);
});

test("\\| is a pipe the writer wanted printed", () => {
  same(gridsOf(convert("Symbol | Meaning\n---|---\na \\| b | a divides b").text), [
    [["Symbol", "Meaning"], ["a | b", "a divides b"]],
  ]);
});

test("the header row is bold once, even when the reply already starred it", () => {
  const r = convert("**Year** | **Sales**\n---|---\n2015 | 20");
  same(r.text, table([["Year", "Sales"], ["2015", "20"]]));
  ok(!r.text.includes("**"), "the stars would print, or bold twice");
});

test("rules between rows, + joints, alignment colons and long dashes are all the dashed line", () => {
  const want = [[["A", "B"], ["1", "2"], ["3", "4"]]];
  same(gridsOf(convert("A | B\n---|---\n1 | 2\n---|---\n3 | 4\n---|---").text), want);
  same(gridsOf(convert("A | B\n----+----\n1 | 2\n3 | 4").text), want);
  same(gridsOf(convert("A | B\n:---|---:\n1 | 2\n3 | 4").text), want);
  same(gridsOf(convert("A | B\n—— | ——\n1 | 2\n3 | 4").text), want);
});

test("Windows line ends and a <br> at the end of a row do not break it", () => {
  same(gridsOf(convert("A | B\r\n---|---\r\n1 | 2\r\n3 | 4").text), [[["A", "B"], ["1", "2"], ["3", "4"]]]);
  same(gridsOf(convert("A | B<br>\n---|---<br>\n1 | 2<br/>\n3 | 4").text), [[["A", "B"], ["1", "2"], ["3", "4"]]]);
});

test("a header with nothing under it is not a table: a table needs a row", () => {
  untouched("Intro\n\nA | B\n---|---\n\nOutro");
  // Rows that come after a blank line are not its rows; one bold row with
  // loose rows under it would read worse than the text did.
  untouched("A | B\n---|---\n\n1 | 2\n\n3 | 4\n\nTail");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n4. A table with no dashed line — only when the rows cannot be anything else");

test("three rows of two (a match-the-following list) convert, with no bold row", () => {
  const r = convert("Match the following.\n\nList I | List II\nA. Iron | 1. Fe\nB. Gold | 2. Au\nC. Silver | 3. Ag\n\nChoose the correct code.");
  same(
    r.text,
    "Match the following." +
      table([["List I", "List II"], ["A. Iron", "1. Fe"], ["B. Gold", "2. Au"], ["C. Silver", "3. Ag"]], false) +
      "Choose the correct code.",
  );
});

test("two rows of three or more convert", () => {
  same(gridsOf(convert("Year | 2015 | 2016\nSales | 20 | 30").text), [[["Year", "2015", "2016"], ["Sales", "20", "30"]]]);
  same(gridsOf(convert("| Year | 2015 | 2016 |\n| Sales | 20 | 30 |").text), [[["Year", "2015", "2016"], ["Sales", "20", "30"]]]);
});

test("the run stops where the rows stop agreeing; the rest stays text", () => {
  const r = convert("a | b | c\nd | e | f\nnot a row\ng | h");
  same(gridsOf(r.text), [[["a", "b", "c"], ["d", "e", "f"]]]);
  ok(r.text.endsWith(`${T_CLOSE}not a row\ng | h`), JSON.stringify(r.text));
});

test("rows above a headed table do not swallow its header", () => {
  const r = convert("Units | in | lakh\nYear | 2015 | 2016\n---|---|---\nSales | 20 | 30");
  same(gridsOf(r.text), [[["Year", "2015", "2016"], ["Sales", "20", "30"]]]);
  ok(r.text.startsWith("Units | in | lakh"), "the line above the header must stay text");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n5. An HTML table in the reply gets the editor's look");

test("bare <table>/<td>/<th> tags gain the editor's styles; the line breaks round the table go", () => {
  const r = convert("Intro\n\n<table>\n  <tr>\n    <th>A</th>\n    <td>B <b>x</b> <i>y</i></td>\n  </tr>\n</table>\n\nAfter");
  same(r.tables, 1);
  // White space between the table's own tags is not drawn, so it may stay.
  same(
    r.text,
    `Intro<table style="${TABLE_STYLE}">\n  <tr>\n    <th style="${TABLE_CELL_STYLE}">A</th>\n<td style="${TABLE_CELL_STYLE}">B <b>x</b> <i>y</i></td>\n  </tr>\n</table>After`,
  );
});

test("an HTML table written on one line gets a line per cell; breaks at a cell's edges go", () => {
  const C = `style="${TABLE_CELL_STYLE}"`;
  same(
    convert("<table><tr><td>*</td><td>*</td></tr><tr><td>\n1</td><td> 2 <b>x</b>\n</td></tr></table>").text,
    `<table style="${TABLE_STYLE}">\n<tr><td ${C}>*</td>\n<td ${C}>*</td></tr>\n<tr><td ${C}>1</td>\n<td ${C}>2 <b>x</b></td></tr>\n</table>`,
  );
});

test("a tag that already has a style keeps it", () => {
  const own = '<table style="width: 50%;"><tbody><tr><td style="color: red;">A</td></tr></tbody></table>';
  same(convert(own).text.replace(/\n/g, ""), own); // only the line breaks just inside its two ends are added
  const mixed = convert('<table border="1"><tr><td style="color: red;">A</td><td>B</td></tr></table>').text;
  ok(mixed.startsWith(`<table border="1" style="${TABLE_STYLE}">`), mixed);
  ok(mixed.includes('<td style="color: red;">A</td>') && mixed.includes(`<td style="${TABLE_CELL_STYLE}">B</td>`), mixed);
});

test("<thead> and <tbody> are not mistaken for cells", () => {
  const r = convert("<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>").text;
  ok(r.includes("<thead><tr>") && r.includes("</thead><tbody>"), r);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n6. Through the real import: question text, passage, both languages");

test("a table in a question's text is stored as a table", () => {
  const { sec } = parse([mcq(1, { text: SSC })]);
  const q = sec.accepted[0];
  same(gridsOf(q.text), [[["Year", "2015", "2016", "2017"], ["L", "1421", "1230", "1652"], ["M", "1459", "1825", "1740"], ["N", "1620", "1125", "1235"]]]);
  ok(q.text.startsWith("Study the table") && q.text.endsWith("N in 2017?"), "the words round the table moved");
  same(sec.warnings, [], "a table must not warn");
});

test("a table in a passage is stored as a table inside the passage", () => {
  const { sec } = parse([mcq(1, { passage: CAT, text: "Who has the highest mean rating?" })]);
  const text = sec.accepted[0].text;
  ok(text.startsWith('<div class="passage-section">Some statistics'), text.slice(0, 80));
  ok(text.endsWith(`${T_CLOSE}</div><div class="question-section">Who has the highest mean rating?</div>`), text.slice(-120));
  same(gridsOf(text)[0][0], ["Worker", "Ullas", "Vasu", "Waman", "Xavier", "Yusuf"]);
});

test("every question of a set gets the same passage, table and all", () => {
  const { sec } = parse([mcq(1, { passage: CAT }), mcq(2, { passage: CAT }), mcq(3, { passage: CAT })]);
  const passages = sec.accepted.map((q) => q.text.slice(0, q.text.indexOf('<div class="question-section">')));
  ok(passages[0] === passages[1] && passages[1] === passages[2], "the set's passages differ");
  ok(passages[0].includes("<table"), "no table in the passage");
});

test("a passage picture still goes in above a passage that holds a table", () => {
  const { sec } = parse([mcq(1, { passage: CAT, text: "Q?" })]);
  const withPicture = insertPassageImage(sec.accepted[0].text, "https://x.test/p.png");
  ok(withPicture.startsWith('<div class="passage-section"><img src="https://x.test/p.png"'), withPicture.slice(0, 90));
  same(gridsOf(withPicture).length, 1, "the table was lost when the picture went in");
});

test("the second language converts the same way", () => {
  const hi =
    "तालिका का अध्ययन कीजिए।\n\nवर्ष | 2015 | 2016\n---- | ---- | ----\nबिक्री | 20 | 35\n\nप्रश्न: कुल बिक्री कितनी है?";
  const { sec } = parse([mcq(1, { text: hi })], { language: "hi", selectedLanguage: "hi", isPrimary: false });
  same(gridsOf(sec.accepted[0].text), [[["वर्ष", "2015", "2016"], ["बिक्री", "20", "35"]]]);
});

test("options are never turned into tables", () => {
  const options = ["A | B\n--|--\n1 | 2", "x | y", "|x| + |y|", "none"];
  const { sec } = parse([mcq(1, { options })]);
  same(sec.accepted[0].options, options);
});

test("a question with no table is stored exactly as the reply wrote it", () => {
  const texts = [
    "If $2|x|(x^{2}+1) = 5x^{2}$, find x.\nGiven |x| > 0.",
    "Passage:\n\nA long passage.\n\nQuestion: Which is true?\n\n(A) one\n(B) two",
    "Time: 60 min | Marks: 100",
  ];
  const { sec } = parse(texts.map((text, i) => mcq(i + 1, { text })));
  same(sec.accepted.map((q) => q.text), texts);
  const p = parse([mcq(1, { passage: "<p>Para one.</p>\nPara two | still prose.", text: "Q?" })]).sec.accepted[0].text;
  same(p, '<div class="passage-section"><p>Para one.</p>\nPara two | still prose.</div><div class="question-section">Q?</div>');
});

test("a question that is only a table still counts as having text", () => {
  const { sec } = parse([mcq(1, { text: "A | B\n--|--\n1 | 2" })]);
  same(sec.accepted.length, 1);
  same(sec.rejected ?? [], []);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n7. It is the editor's table");

test("same tags and styles as Insert Table in both editors", () => {
  for (const file of ["src/components/RichTextEditor.tsx", "src/components/QuestionForm.tsx"]) {
    const src = read(file);
    ok(src.includes(`let tableHtml = \`<table style="${TABLE_STYLE}"><tbody>\`;`), `${file}: the editor's <table> changed — update TABLE_STYLE`);
    ok(src.includes(`tableHtml += \`<td style="${TABLE_CELL_STYLE}">&nbsp;</td>\`;`), `${file}: the editor's <td> changed — update TABLE_CELL_STYLE`);
  }
  // Ours adds one thing: a line break between cells and rows (not drawn).
  const { text } = convert("A | B\n--|--\n | 2");
  same(text.replace(/\n/g, ""), `<table style="${TABLE_STYLE}"><tbody><tr><td style="${TABLE_CELL_STYLE}"><b>A</b></td><td style="${TABLE_CELL_STYLE}"><b>B</b></td></tr><tr><td style="${TABLE_CELL_STYLE}">&nbsp;</td><td style="${TABLE_CELL_STYLE}">2</td></tr></tbody></table>`);
});

test("the editor's row and column tools can find an imported table", () => {
  // handleTableAction walks up to a TD, then row.parentElement.parentElement.
  const dom = new JSDOM(`<div id="e">${convert(SSC).text}</div>`);
  const cell = dom.window.document.querySelector("#e td b");
  let node = cell;
  while (node && node.nodeName !== "TD") node = node.parentNode;
  ok(node, "no TD above the header's bold text");
  const tableEl = node.parentElement.parentElement.parentElement;
  same(tableEl.nodeName, "TABLE", "the editor expects table > tbody > tr > td");
  same(tableEl.rows.length, 4);
  same(tableEl.rows[0].cells.length, 4);
});

test("the table survives the sanitiser the exam screen uses, untouched", () => {
  for (const src of [SSC, CAT, "A | B\n--|--\n | 2"]) {
    const { text } = convert(src);
    same(sanitize(text), text);
  }
});

test("question lists already know it as a table", () => {
  const { sec } = parse([mcq(1, { text: SSC })]);
  same(extractTables(sec.accepted[0].text).length, 1);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n8. The prompt and the converter agree");

const P = EXTRACTION_PROMPT;
const at = (needle) => {
  const i = P.indexOf(needle);
  ok(i >= 0, `prompt no longer contains ${JSON.stringify(needle)}`);
  return i;
};
function exampleAfter(heading) {
  const from = at(heading);
  const open = P.indexOf("\n{", from) + 1;
  ok(open > from, `no JSON object after ${heading}`);
  let depth = 0;
  for (let i = open; i < P.length; i++) {
    if (P[i] === "{") depth++;
    else if (P[i] === "}" && --depth === 0) return JSON.parse(P.slice(open, i + 1));
  }
  throw new Error(`unterminated example after ${heading}`);
}

test("nothing was taken out: every old sentence about tables is still there", () => {
  for (const old of [
    "Do not use HTML for layout (no <table>,",
    "no <img>); use Markdown-style tables / Unicode arrows like",
    "A table you can READ is not a figure — transcribe it",
    'into "passage" as a pipe-delimited table.',
    "• Tables: convert to a pipe-delimited table inside the text.",
    "Each row on its own line, header row, separator row.",
    "(ii)  FULLY TRANSCRIBABLE (table with readable cells, simple bar",
    'a pipe-delimited table or "Data:" list. No image_region',
    "EXAMPLE 6 — Data interpretation with an embedded table",
  ]) {
    at(old);
  }
});

test("EXAMPLE 6 imports as a real table", () => {
  const ex = exampleAfter("EXAMPLE 6 — ");
  const q = parse([ex]).sec.accepted[0];
  same(gridsOf(q.text), [[["Sport", "A", "B"], ["Cricket", "20", "35"], ["Hockey", "25", "30"], ["Football", "24", "36"]]]);
  ok(q.text.startsWith("The table below shows") && q.text.includes(`${T_CLOSE}Question: What is the ratio`), q.text.slice(0, 60));
  same(q.correct_answer, "0");
});

test("EXAMPLE 6b — a match-the-following list imports as a two-column table", () => {
  const ex = exampleAfter("EXAMPLE 6b — ");
  const { sec } = parse([ex]);
  const q = sec.accepted[0];
  same(gridsOf(q.text), [
    [
      ["List-I (Vitamin)", "List-II (Deficiency disease)"],
      ["A. Vitamin A", "1. Scurvy"],
      ["B. Vitamin C", "2. Rickets"],
      ["C. Vitamin D", "3. Night blindness"],
    ],
  ]);
  same(q.options, ["A-3, B-1, C-2", "A-1, B-2, C-3", "A-2, B-3, C-1", "A-3, B-2, C-1"]);
  same(q.correct_answer, "0");
  same(sec.warnings, []);
});

test("case D's sample rows convert, and TABLE FORMAT sits right under them", () => {
  const from = at("• Tables: convert to a pipe-delimited table inside the text.");
  const open = P.indexOf('"Sport', from);
  const close = P.indexOf('"', open + 1);
  ok(open > from && close > open, "case D lost its sample");
  const rows = P.slice(open + 1, close).split("\n").map((l) => l.trim()).join("\n");
  same(gridsOf(convert(rows).text), [[["Sport", "A", "B"], ["Cricket", "20", "35"], ["Hockey", "25", "30"], ["Football", "24", "36"]]]);
  const format = at("TABLE FORMAT — MockSetu turns these rows into a REAL table");
  ok(format > close && format < at("• Line / bar charts: extract the visible numeric values"), "TABLE FORMAT moved out of case D");
  same(P.split("TABLE FORMAT — MockSetu turns").length - 1, 1, "TABLE FORMAT must be written once");
});

test("the rows TABLE FORMAT quotes behave the way it says", () => {
  const format = P.slice(at("TABLE FORMAT — "), at("• Line / bar charts: extract"));
  for (const quoted of ['("---- | ---- | ----")', '("Hockey |  | 30")', '("$|x| < 2$")', 'printed dash stays "-"']) {
    ok(format.includes(quoted), `TABLE FORMAT no longer quotes ${quoted} — re-check this test`);
  }
  same(gridsOf(convert("Sport | A | B\n---- | ---- | ----\nHockey |  | 30\n$|x| < 2$ | - | 1").text), [
    [["Sport", "A", "B"], ["Hockey", "", "30"], ["$|x| < 2$", "-", "1"]],
  ]);
});

test("the prompt says where a table goes, what is not one, and never asks for HTML", () => {
  const format = P.slice(at("TABLE FORMAT — "), at("• Line / bar charts: extract"));
  for (const must of [
    "Never leave it out.",
    "EVERY row has the SAME number of cells as the header.",
    "Match the following",
    "See EXAMPLE 6b.",
    'in\n     "passage" when a set shares it',
    "NOT tables",
    "No HTML (<table>, <tr>, <td>)",
    // From the hostile review of the first wording — each closes a way a
    // model could follow the format into a worse JSON.
    "Copy each row AS PRINTED, side by side: never move an", //   no solved pairs (answer leak)
    'The list items are never the options. A "Codes: A B C D"', // the codes grid is the options
    "still the PLACEHOLDER (rule 2)", //                           no options printed
    "Also NOT tables: a matrix, a determinant or a system of", //  LaTeX, not a grid
    "below the grid is NOT a row", //                              a title is not the header
    "INSIDE a table.", //                                          no blank line inside
    "never with <br>", //                                          passage rows end with \n
    "Never box a table you can read.",
    '(A setup written inline in "text" keeps its table there.)',
  ]) {
    ok(format.includes(must), `TABLE FORMAT lost: ${JSON.stringify(must)}`);
  }
  at("TABLES are the one layout you DO write");
  at("□ TABLES: every table is text rows in TABLE FORMAT");
  at("• Any table with no dashed separator row under its header");
});

test("no worked example anywhere in the prompt writes an HTML table", () => {
  const examples = P.slice(at("EXAMPLE 1 — "), at("SELF-CHECK — verify ALL of these"));
  ok(!/<table|<tr>|<td>/i.test(examples), "an example shows the model HTML table tags");
});

test("the prompt still fills its context block", () => {
  const filled = fillExtractionPromptContext({ language: "hi", sectionNames: ["Quant", "Reasoning"] });
  ok(filled.includes("Language code:   hi") && filled.includes("1. Quant\n    2. Reasoning"), "context block broke");
  ok(!P.includes("`") && !P.includes("${"), "a backtick or ${ would end the String.raw template");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n9. Wiring");

test("the parser converts the question text and the passage, last of all", () => {
  const parser = read("src/services/jsonImportParser.ts");
  ok(parser.includes('import { convertImportTables } from "@/lib/importTables.js";'));
  ok(parser.includes("const tabledText = convertImportTables(text).text;"), "question text is no longer converted");
  ok(parser.includes("convertImportTables(passageText).text"), "the passage is no longer converted");
  // "missing question text" must be judged on what the reply wrote.
  ok(
    parser.indexOf("const strippedText = text.replace") < parser.indexOf("const tabledText = convertImportTables(text).text;"),
    "conversion moved above the checks that read the raw text",
  );
});

test("the converter asks the renderer's own maths rule where a formula is", () => {
  const lib = read("src/lib/importTables.js");
  ok(lib.includes('import { MATH_TOKEN_SOURCE, looksLikeMath } from "./mathSegments.js";'), "a second maths rule would drift from the exam screen");
});

// ─────────────────────────────────────────────────────────────────────────────
// Sections 10–13 came out of two hostile reviews. Several of
// them can only be judged on what the student SEES, so the app's own display
// chain (cloze blanks → inline markdown → maths → sanitiser) is bundled and
// run for real, on a jsdom page.
const OUT_RENDER = resolve(ROOT, ".import-tables-test-render.mjs");
await build({
  entryPoints: [resolve(ROOT, "src/lib/questionContent.ts")],
  bundle: true,
  format: "esm",
  platform: "browser",
  outfile: OUT_RENDER,
  alias: { "@": resolve(ROOT, "src") },
  loader: { ".css": "empty", ".woff": "empty", ".woff2": "empty", ".ttf": "empty" },
  logLevel: "error",
});
const page = new JSDOM("<!doctype html><html><body></body></html>").window;
globalThis.window = page;
globalThis.document = page.document;
const { renderQuestionHtml } = await import(pathToFileURL(OUT_RENDER).href);

/**
 * What a student would see: every formula that typeset is shown as ⟦its
 * LaTeX⟧, a formula that did NOT typeset keeps its dollars.
 */
function seen(stored) {
  const box = page.document.createElement("div");
  box.innerHTML = renderQuestionHtml(stored);
  box.querySelectorAll(".katex").forEach((k) => k.replaceWith(`⟦${k.querySelector("annotation")?.textContent ?? ""}⟧`));
  const grids = [...box.querySelectorAll("table")].map((t) =>
    [...t.rows].map((r) => [...r.cells].map((c) => c.textContent.replace(/\u00a0/g, "").trim())),
  );
  const italics = box.querySelectorAll("em, i").length;
  const bolds = box.querySelectorAll("strong").length; // markdown bold; the header's own is <b>
  const struck = box.querySelectorAll("del").length;
  box.querySelectorAll("table").forEach((t) => t.replaceWith(" [table] "));
  return { grids, italics, bolds, struck, text: box.textContent.replace(/\s+/g, " ").trim() };
}
const importedText = (text, extra = {}) => parse([mcq(1, { text, ...extra })]).sec.accepted[0].text;

console.log("\n10. What a table changes round it: a stray \"<\" and a lone \"*\"");

test("$a<b$ before a table still typesets, and the table survives", () => {
  const src = "If $a<b$ then study the table.\n\nX | Y\n---|---\n1 | 2\n3 | 4\n\nFind a.";
  const s = seen(importedText(src));
  same(s.grids, [[["X", "Y"], ["1", "2"], ["3", "4"]]]);
  same(s.text, "If ⟦a<b⟧ then study the table. [table] Find a.");
});

test("$a<b$ inside a cell typesets in its cell", () => {
  const s = seen(importedText("Condition | Result\n---|---\n$a<b$ | yes\n$a>b$ | no"));
  same(s.grids, [[["Condition", "Result"], ["⟦a<b⟧", "yes"], ["⟦a>b⟧", "no"]]]);
});

test("a plain x<y next to a table is shown, not eaten as a tag", () => {
  const s = seen(importedText("Given x<y, study the table.\n\nX | Y\n---|---\n1 | 2"));
  same(s.text, "Given x<y, study the table. [table]");
  same(s.grids, [[["X", "Y"], ["1", "2"]]]);
});

test("real tags are left alone; only a \"<\" that opens nothing is rewritten", () => {
  const r = convert("<b>Note</b>: use <i>all</i> rows where x < 5 and y<z.<br>\n\nA | B\n--|--\n1 | 2");
  ok(r.text.startsWith("<b>Note</b>: use <i>all</i> rows where x < 5 and y&lt;z.<br>"), r.text.slice(0, 90));
  const img = convert('See <img src="https://x.test/a.png" alt="a"> and <font color="red">this</font>.\n\nA | B\n--|--\n1 | 2').text;
  ok(img.includes('<img src="https://x.test/a.png" alt="a">') && img.includes('<font color="red">this</font>'), img.slice(0, 120));
  ok(convert("A formula <x, y> here.\n\nA | B\n--|--\n1 | 2").text.startsWith("A formula &lt;x, y> here."), "an unknown tag name is not a tag");
});

test("a text with no table keeps its \"<\" exactly as written", () => {
  untouched("If $a<b$ and x<y then find z.\nGiven |z| > 0.");
});

test("cells that are just * keep their star (coded-operations questions)", () => {
  const s = seen(importedText("Symbol | Meaning\n---|---\n+ | *\n- | ÷\n* | -\n÷ | +"));
  same(s.grids, [[["Symbol", "Meaning"], ["+", "*"], ["-", "÷"], ["*", "-"], ["÷", "+"]]]);
  same(s.italics, 0, "two stars in two cells were paired into italics");
  const wide = seen(importedText("The symbols are coded.\n\nSymbol | @ | * | #\n---|---|---|---\nCode | 1 | 2 | 3\nNew | * | # | @"));
  same(wide.grids[0][0], ["Symbol", "@", "*", "#"]);
  same(wide.grids[0][2], ["New", "*", "#", "@"]);
});

test("emphasis that sits inside ONE cell is still emphasis", () => {
  const stored = importedText("Item | Note\n---|---\n**Total** | *approx.* value\n2 * 3 | a*b");
  ok(stored.includes(`${TD}**Total**</td>`) && stored.includes(`${TD}*approx.* value</td>`), "the marks are stored as the reply wrote them");
  const s = seen(stored);
  same(s.grids, [[["Item", "Note"], ["Total", "approx. value"], ["2 * 3", "a*b"]]]);
  same([s.bolds, s.italics], [1, 1]);
});

test("a star inside a formula is the formula's own, cell by cell", () => {
  const s = seen(importedText("Number | Value\n---|---\n$z^*$ | 2\n$w^*$ | 3"));
  same(s.grids, [[["Number", "Value"], ["⟦z^*⟧", "2"], ["⟦w^*⟧", "3"]]]);
  const p = seen(importedText("Op | Means\n---|---\n\\(*\\) | add\n\\(+\\) | \\(*\\)\n* | $y^*$"));
  same(p.grids, [[["Op", "Means"], ["⟦*⟧", "add"], ["⟦+⟧", "⟦*⟧"], ["*", "⟦y^*⟧"]]]);
  const q = seen(importedText("Let $z^*$ be the conjugate.\n\nX | Y\n---|---\n$w^*$ | 2\n\nFind $u^*$."));
  same(q.grids, [[["X", "Y"], ["⟦w^*⟧", "2"]]]);
  same(q.text, "Let ⟦z^*⟧ be the conjugate. [table] Find ⟦u^*⟧.");
  same(s.italics + p.italics + q.italics, 0);
});

test("a star in the sentence above a table cannot pair with one inside or below it", () => {
  const s = seen(importedText("Sales (*provisional) are given.\n\nX* | Y\n---|---\n1 | 2*\n\nFigures for 2016 are projected*."));
  same(s.italics, 0);
  same(s.grids, [[["X*", "Y"], ["1", "2*"]]]);
  same(s.text, "Sales (*provisional) are given. [table] Figures for 2016 are projected*.");
  same(seen(importedText("a ~~ b\n\nX | Y\n---|---\n1 | 2\n\nc ~~ d")).struck, 0);
});

test("star cells of an HTML table keep their stars", () => {
  const s = seen(importedText("<table>\n<tr>\n<td>*</td>\n<td>*</td>\n</tr>\n<tr>\n<td>+*</td>\n<td>**</td>\n</tr>\n</table>"));
  same(s.grids, [[["*", "*"], ["+*", "**"]]]);
  const one = seen(importedText("<table><tr><td>Sales*</td><td>(*)</td><td>*P</td><td>Q*</td></tr></table>"));
  same(one.grids, [[["Sales*", "(*)", "*P", "Q*"]]]);
  same(s.italics + one.italics, 0);
});

test("an HTML table and a text table side by side both stay whole", () => {
  const a = seen(importedText("Read:\n<table><tr><th>X</th></tr><tr><td>1</td></tr></table>\nA | B\n---|---\n1 | 2\n3 | 4"));
  same(a.grids, [[["X"], ["1"]], [["A", "B"], ["1", "2"], ["3", "4"]]]);
  // On one line and holding a pipe, the HTML table once became a row of the table above it.
  const b = seen(importedText("A | B\n---|---\n1 | 2\n<table><tr><td>a | b</td><td>c</td></tr></table>\nEnd"));
  same(b.grids, [[["A", "B"], ["1", "2"]], [["a | b", "c"]]]);
  same(b.text, "[table] [table] End");
  // The rows of an HTML table are never read as pipe rows, however regular they look.
  const own = "<table>\n<tr><td>a | b</td><td>c | d</td></tr>\n<tr><td>e | f</td><td>g | h</td></tr>\n</table>";
  same(seen(importedText(own)).grids, [[["a | b", "c | d"], ["e | f", "g | h"]]]);
});

test("$a<b$ beside or inside an HTML table still typesets", () => {
  const s = seen(importedText("If $a<b$, study the table.\n<table>\n<tr><td>$p<q$</td><td>2</td></tr>\n</table>\nFind a."));
  same(s.grids, [[["⟦p<q⟧", "2"]]]);
  same(s.text, "If ⟦a<b⟧, study the table. [table] Find a.");
});

test("a < in one cell and a > in the next are not one tag", () => {
  const s = seen(importedText("I | II\n---|---\na<b | b>a\nx<a | y>b\nm < n | n > m"));
  same(s.grids, [[["I", "II"], ["a<b", "b>a"], ["x<a", "y>b"], ["m < n", "n > m"]]]);
});

test("markup a browser quietly accepts is not printed as text", () => {
  const leads = [
    "<center>Table 1</center>",
    "Study.<!-- note -->",
    "<a href=https://x.test/z?id=5>link</a>",
    '<span title="a>b" style="color:red">hi</span>',
    '<span title="x<y">hi</span>', // a "<" inside a quoted attribute is the tag's own
    "<o:p>x</o:p>",
    "<B>hi</B><BR/>",
  ];
  for (const lead of leads) {
    const r = convert(`${lead}\nX | Y\n---|---\n1 | 2`);
    ok(r.text.startsWith(`${lead}<table`), `${lead} was rewritten: ${r.text.slice(0, 80)}`);
  }
});

test("~~ in two cells is not struck through", () => {
  const s = seen(importedText("Statement | Negation\n---|---\np | ~p\n~~p | ~~q"));
  same(s.struck, 0);
  same(s.grids[0][2], ["~~p", "~~q"]);
});

test("a row wrapped in one pair of bold marks loses the marks, not the bold", () => {
  same(convert("**Year | Sales**\n---|---\n2015 | 20").text, table([["Year", "Sales"], ["2015", "20"]]));
  const r = convert("A | B | C\n---|---|---\n1 | 2 | 3\n**Total | 5 | 6**\n** | 5 | x**\n**x | 5 | **").text;
  ok(r.includes(`${TD}<b>Total</b></td>\n${TD}<b>5</b></td>\n${TD}<b>6</b></td>`), r);
  // The marks must hug a word at both ends, or they are a cell's own stars.
  ok(r.includes(`${TD}**</td>\n${TD}5</td>\n${TD}x**</td>`) && r.includes(`${TD}**x</td>\n${TD}5</td>\n${TD}**</td>`), "cells that are only stars keep them");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n11. Pipes that are notation, not cell edges");

test("a formula that runs over several lines is never cut into rows", () => {
  untouched("Given\n\\[\\begin{aligned}\nP(A | B) &= 0.2 \\\\\nP(B | C) &= 0.3 \\\\\nP(C | A) &= 0.5\n\\end{aligned}\\]\nfind P(A).");
  untouched("$$\\begin{aligned}\nP(A | B) &= 0.2 \\\\\nP(B | C) &= 0.3 \\\\\nP(C | A) &= 0.5\n\\end{aligned}$$");
  untouched("Solve\n\\begin{array}{c|c|c}\na | b | c \\\\\nd | e | f\n\\end{array}\nfor x.");
  untouched("\\(\na | b | c\nd | e | f\n\\)");
});

test("…and a table after such a formula still converts", () => {
  const r = convert("Given\n\\[\nP(A | B) = 0.2 \\\\[4pt]\nP(B | A) = 0.3\n\\]\n\nEvent | Value\n---|---\nA | 1\nB | 2");
  same(r.tables, 1);
  ok(r.text.startsWith("Given\n\\[\nP(A | B) = 0.2 \\\\[4pt]\nP(B | A) = 0.3\n\\]<table"), JSON.stringify(r.text.slice(0, 80)));
  same(gridsOf(r.text), [[["Event", "Value"], ["A", "1"], ["B", "2"]]]);
});

test("P(A | B) and {x | x > 0} are one cell each", () => {
  same(gridsOf(convert("Event | Probability\n---|---\nP(A | B) | 0.5\nP(B | A) | 0.4").text), [
    [["Event", "Probability"], ["P(A | B)", "0.5"], ["P(B | A)", "0.4"]],
  ]);
  same(gridsOf(convert("Set | Name\n---|---\n{x | x > 0} | A\n[a | b] | B").text), [
    [["Set", "Name"], ["{x | x > 0}", "A"], ["[a | b]", "B"]],
  ]);
});

test("a short row with a bracketed pipe keeps its bracket", () => {
  same(gridsOf(convert("A | B | C\n---|---|---\nP(X | Y) | 0.2\n1 | 2 | 3").text), [
    [["A", "B", "C"], ["P(X | Y)", "0.2", ""], ["1", "2", "3"]],
  ]);
});

test("a formula sign that never closes does not hide the tables after it", () => {
  const T = "\n\nX | Y\n---|---\n1 | 2\n\nEnd.";
  const leads = [
    "Interval \\[0,1) is given.",
    "Set \\(a, b] given.",
    "Budget was US$$ 500 crore.",
    "Prices: $$, $$$ and $",
    "Solve \\[ x = 1 \\\\\\]",
    "\\begin{matrix} a \\\\ b",
  ];
  for (const lead of leads) {
    const r = convert(lead + T);
    same(r.tables, 1, lead);
    ok(r.text.startsWith(`${lead}<table`) && r.text.endsWith("</table>End."), lead);
  }
  same(gridsOf(convert("Hotel | Price\n---|---\nA | $\nB | $$\nC | $$$\nD | $").text), [
    [["Hotel", "Price"], ["A", "$"], ["B", "$$"], ["C", "$$$"], ["D", "$"]],
  ]);
});

test("lines of notation with no dashed line are not rows", () => {
  untouched("Let\nA = {x | x > 0}\nB = {x | x < 5}\nC = {x | x = 2}\nFind A.");
  untouched("P(A | B) = 0.2\nP(B | C) = 0.3\nP(C | A) = 0.5\nFind P(A).");
  untouched("P(A | B = 0.2\nP(B | C = 0.3\nP(C | A = 0.5"); // a bracket that never closes
  untouched("a | b\nb | c\nc | d\nWhich is true?"); //          a divides b
});

test("…but a grid of digits with no dashed line is still a table", () => {
  same(gridsOf(convert("3 | 5 | 8\n2 | 4 | 6\n1 | 7 | ?").text), [[["3", "5", "8"], ["2", "4", "6"], ["1", "7", "?"]]]);
  same(gridsOf(convert("3 | 5\n2 | 4\n1 | 7").text), [[["3", "5"], ["2", "4"], ["1", "7"]]]);
});

test("a header with two ($) columns and no dashed line keeps its header", () => {
  same(gridsOf(convert("Item | Cost ($) | Tax | Price ($)\nPen | 5 | 1 | 6\nInk | 7 | 1 | 8").text), [
    [["Item", "Cost ($)", "Tax", "Price ($)"], ["Pen", "5", "1", "6"], ["Ink", "7", "1", "8"]],
  ]);
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n12. Where a table starts and stops");

test("a sentence right under the last row is not a row", () => {
  const a = convert("X | Y\n---|---\n1 | 2\n3 | 4\nIf |x| = 2, find |y|.");
  same(gridsOf(a.text), [[["X", "Y"], ["1", "2"], ["3", "4"]]]);
  ok(a.text.endsWith(`${T_CLOSE}If |x| = 2, find |y|.`), a.text.slice(-60));
  const b = convert("X | Y\n---|---\n1 | 2\nFind P(A | B) from the table.");
  same(gridsOf(b.text), [[["X", "Y"], ["1", "2"]]]);
  ok(b.text.endsWith(`${T_CLOSE}Find P(A | B) from the table.`), b.text.slice(-60));
  const c = convert("X | Y\n---|---\n1 | 2\n(a) 1 | (b) 2 | (c) 3 | (d) 4");
  same(gridsOf(c.text), [[["X", "Y"], ["1", "2"]]]);
  ok(c.text.endsWith(`${T_CLOSE}(a) 1 | (b) 2 | (c) 3 | (d) 4`), c.text.slice(-60));
  // A short one, given away by its pipes alone: they hug the x, the table's stand clear.
  const e = convert("X | Y\n---|---\n1 | 2\n3 | 4\nFind |x|.");
  same(gridsOf(e.text), [[["X", "Y"], ["1", "2"], ["3", "4"]]]);
  ok(e.text.endsWith(`${T_CLOSE}Find |x|.`), e.text.slice(-40));
});

test("a short row does not cut the table short — in the middle or at the end", () => {
  same(gridsOf(convert("Item|Qty|Rate\n---|---|---\nPen|5|10\nInk|2|20\nTotal|90").text), [
    [["Item", "Qty", "Rate"], ["Pen", "5", "10"], ["Ink", "2", "20"], ["Total", "90", ""]],
  ]);
  same(gridsOf(convert("Item | Qty | Amount\n---|---|---\nPen | 5 | 10\nTotal | Rs. 90 approx.\nTax | 5 | 10").text), [
    [["Item", "Qty", "Amount"], ["Pen", "5", "10"], ["Total", "Rs. 90 approx.", ""], ["Tax", "5", "10"]],
  ]);
  const compact = convert("Name|A|B|C\n---|---|---|---\nP|1|2|3\nQ|4|5\nR|6|7|8");
  same(gridsOf(compact.text), [[["Name", "A", "B", "C"], ["P", "1", "2", "3"], ["Q", "4", "5", ""], ["R", "6", "7", "8"]]]);
  ok(compact.text.endsWith(T_CLOSE), "rows were left behind as text");
});

test("rows wider than the header stay in the table", () => {
  same(gridsOf(convert("Year | Sales\n---|---\n2015 | 20 | 30 | 40\n2016 | 21 | 31 | 41").text), [
    [["Year", "Sales", "", ""], ["2015", "20", "30", "40"], ["2016", "21", "31", "41"]],
  ]);
  // The only row under a header is always its row: a table needs one.
  const lone = convert("Year | Sales\n---|---\n2015 | 20 | 30 | 40");
  same(gridsOf(lone.text), [[["Year", "Sales", "", ""], ["2015", "20", "30", "40"]]]);
});

test("a corner cell the header wrote is kept; one it did not write is not guessed", () => {
  // The dashed line came out one short, but the header's own pipes and every row agree.
  same(gridsOf(convert(" | Boys | Girls\n---|---\nA | 5 | 3\nB | 6 | 3").text), [
    [["", "Boys", "Girls"], ["A", "5", "3"], ["B", "6", "3"]],
  ]);
  same(gridsOf(convert(" | Boys | Girls\n---|---|---\nA | 5 | 3").text), [[["", "Boys", "Girls"], ["A", "5", "3"]]]);
  // "| A | B" opens with an edge pipe, not with a corner.
  same(gridsOf(convert("| A | B\n|---|---\n| 1 | 2").text), [[["A", "B"], ["1", "2"]]]);
  // A header that is simply short: nothing is moved, no word is lost.
  same(gridsOf(convert("2015 | 2016 | 2017\n---|---|---\nSales | 20 | 35 | 41\nCost | 12 | 18 | 30").text), [
    [["2015", "2016", "2017", ""], ["Sales", "20", "35", "41"], ["Cost", "12", "18", "30"]],
  ]);
});

test("a drawn box (+---+ borders) leaves no border behind", () => {
  const r = convert("Refer to the table.\n+---+---+\n| A | B |\n+---+---+\n| 1 | 2 |\n+---+---+\nAnswer below.");
  same(r.text, `Refer to the table.${table([["A", "B"], ["1", "2"]])}Answer below.`);
  same(convert("|---|---|\n| A | B |\n|---|---|\n| 1 | 2 |\n|---|---|").text, table([["A", "B"], ["1", "2"]]));
});

test("two tables with no blank line between them stay two tables", () => {
  const r = convert("X | Y\n---|---\n1 | 2\nP | Q | R\n---|---|---\n3 | 4 | 5");
  same(r.tables, 2);
  same(gridsOf(r.text), [
    [["X", "Y"], ["1", "2"]],
    [["P", "Q", "R"], ["3", "4", "5"]],
  ]);
});

test("blank rows left to be filled in are kept", () => {
  same(gridsOf(convert("| Name | Marks |\n|---|---|\n| Asha | 40 |\n| | |\n| | |").text), [
    [["Name", "Marks"], ["Asha", "40"], ["", ""], ["", ""]],
  ]);
});

test("a passage that joins its rows with <br> converts, and loses the wrapper <p>", () => {
  const r = convert("<p>Study the table.</p><p>A | B<br>---|---<br>1 | 2<br>3 | 4</p><p>After.</p>");
  same(r.text, `<p>Study the table.</p>${table([["A", "B"], ["1", "2"], ["3", "4"]])}<p>After.</p>`);
  const plain = convert("Intro<br><br>A | B<br>---|---<br>1 | 2<br><br>Outro<br>last line");
  same(plain.text, `Intro${table([["A", "B"], ["1", "2"]])}Outro<br>last line`);
  const glued = convert("<p>Table.</p>A | B<br>---- | ----<br>1 | 2<br>3 | 4");
  same(glued.text, `<p>Table.</p>${table([["A", "B"], ["1", "2"], ["3", "4"]])}`);
  const s = seen(importedText("Q?", { passage: "<p>Study the table.</p><p>A | B<br>---|---<br>1 | 2</p>" }));
  same(s.grids, [[["A", "B"], ["1", "2"]]]);
});

test("a <br> inside a cell stays a line break inside that cell", () => {
  const r = convert("Name | Address\n---|---\nAsha | 12 MG Road<br>Pune\nRavi | 4 Park St<br>Kolkata");
  same(gridsOf(r.text), [[["Name", "Address"], ["Asha", "12 MG Road<br>Pune"], ["Ravi", "4 Park St<br>Kolkata"]]]);
  untouched("Line one | still prose<br>line two | more prose<br>and a third.");
});

test("rows each wrapped in their own <p> convert without the <p>", () => {
  same(convert("<p>A | B</p>\n<p>---|---</p>\n<p>1 | 2</p>").text, table([["A", "B"], ["1", "2"]]));
});

test("a <p> round a table written over several lines leaves no half paragraph behind", () => {
  const t = table([["A", "B"], ["1", "2"]]);
  same(convert("<p>A | B\n---|---\n1 | 2</p>").text, t);
  // A lone </p> closed the paragraph above the table; a lone <p> opened the one below.
  same(convert("<p>Intro\nA | B\n---|---\n1 | 2</p>\nTail").text, `<p>Intro</p>${t}Tail`);
  same(convert('<p class="x">A | B\n---|---\n1 | 2\n\nTail one\nTail two</p>').text, `${t}<p class="x">Tail one\nTail two</p>`);
  same(convert("<p>Intro\n\nA | B\n---|---\n1 | 2</p>\n<p>Tail</p>").text, `<p>Intro</p>${t}<p>Tail</p>`);
});

test("HTML tables: data-style is not a style, <tablet> is not a table, an unclosed one is left", () => {
  ok(convert('<table><tr><td data-style="x">1</td></tr></table>').text.includes(`<td data-style="x" style="${TABLE_CELL_STYLE}">1</td>`));
  untouched("Use a <tablet> or <tables> here.\nNothing else.");
  untouched("<table><tr><td>never closed");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n13. A damaged reply cannot make the import crawl");

test("degenerate text is handled in a moment, and oversized text is passed through", () => {
  const K = 1000;
  const inputs = {
    "dashes then spaces": `a | b\n--|${" ".repeat(20 * K)}x`,
    "unclosed \\( on one line": `a | b\n---|---\n1 | 2\nx<y ${"\\(".repeat(14 * K)}`,
    "unclosed <table": "<table ".repeat(3 * K),
    "newlines after a table": `<table><tr><td>1</td></tr></table>x${"\n".repeat(20 * K)}`,
    "spaces in a row": `a | b${" ".repeat(20 * K)}x\nc | d\ne | f`,
    "whitespace in a table": `<table>${" \n".repeat(14 * K)}</table>`,
    "dollars": `a | b\n---|---\n${"$1 | $2\n".repeat(3500)}`,
    "brackets": `a | b\n---|---\n${"(".repeat(1900)} | x\n${"((a | b) ".repeat(2500)}`,
    // Runs that are looked at and turned down must be stepped over whole,
    // not looked at again from every line inside them.
    "rows that are not a table": "a | b\n".repeat(4800),
    "empty rows under dashed lines": "| |\n|---|---|\n".repeat(2100),
    "a table at every other line": "A | B\n---|---\n".repeat(2100),
    "paragraph tags that never close": `x | y <br>${"<p".repeat(14900)}`,
  };
  for (const [name, input] of Object.entries(inputs)) {
    const t = performance.now();
    convert(input);
    const ms = performance.now() - t;
    ok(ms < 2000, `${name}: ${Math.round(ms)} ms for ${input.length} characters`);
  }
  const huge = `a | b\n---|---\n${"1 | 2\n".repeat(30000)}`;
  ok(convert(huge).text === huge, "a text past the size cap must come back untouched");
});

// ─────────────────────────────────────────────────────────────────────────────
console.log("\n14. Found by a third hostile review");

const twice = (src) => {
  const once = convert(src).text;
  same(convert(once).text, once, "converting twice changed more");
  return once;
};

test("a < at the end of one row and a > in the next row are not one tag", () => {
  const coded = "Statement | Conclusion\n---|---\nP>Q | Q<R\nR>S | S<T\nT>U | U>P";
  same(seen(importedText(coded)).grids, [
    [["Statement", "Conclusion"], ["P>Q", "Q<R"], ["R>S", "S<T"], ["T>U", "U>P"]],
  ]);
  twice(coded);
  const under = seen(importedText("I | II\n---|---\n1 | a<b\n2 | 3\nHere c>d holds."));
  same(under.grids, [[["I", "II"], ["1", "a<b"], ["2", "3"]]]);
  same(under.text, "[table] Here c>d holds.");
  // A bare word is not an attribute — on one line either.
  same(seen(importedText("If x<a and y>b then study.\n\nX | Y\n---|---\n1 | 2")).text, "If x<a and y>b then study. [table]");
});

test("a formula with a pipe is never cut to make a short row fit", () => {
  const s = seen(importedText("Statement | Truth | Reason\n---|---|---\n$3|12$ | True\n$5|12$ | False | remainder 2"));
  same(s.grids, [[["Statement", "Truth", "Reason"], ["⟦3|12⟧", "True", ""], ["⟦5|12⟧", "False", "remainder 2"]]]);
  const abs = seen(importedText("P | Q | R | S\n---|---|---|---\n$|x| < 2$ | yes\n1 | 2 | 3 | 4"));
  same(abs.grids[0][1], ["⟦|x| < 2⟧", "yes", "", ""]);
  // …but two dollars with a tag between them are not a formula (the renderer
  // only scans the text between tags), so a pipe there is a cell edge. (The
  // grid lists what a reader sees, so the tag itself is not in it.)
  same(gridsOf(convert("W | X | Y | Z\n---|---|---|---\np | $a<b>c | d$ | q").text)[0][1], ["p", "$ac", "d$", "q"]);
});

test("a tag written sloppily is still a tag: the picture is not printed as text", () => {
  const leads = [
    '<img src="https://x.test/a.png" alt="6" rod">',
    '<img src="https://x.test/a.png" alt="the "best" fig">',
    "<img src='https://x.test/a.png' alt='Ram's pen'>",
    '<img src="https://x.test/a.png", width="50">',
    '<span style="color:red";>Note</span>',
    // A formula never spans a tag (the renderer scans between tags), so a tag
    // between two dollars is left to the browser, as it was before.
    'Let $x = 5 <img src="https://x.test/a.png"> and y = 6$ now',
    "Price ($) = 5 <b>only</b> and tax ($) = 6",
  ];
  for (const lead of leads) {
    const r = convert(`${lead}\n\nX | Y\n---|---\n1 | 2`);
    ok(r.text.startsWith(`${lead}<table`), `rewritten: ${r.text.slice(0, 90)}`);
  }
});

test("a pipe inside a tag or a comment is not a cell edge", () => {
  const img = '<img src="https://x.test/a.png" alt="circle | square">';
  same(gridsOf(twice(`Shape | Fig\n---|---\nA | ${img}\nB | none`)), [[["Shape", "Fig"], ["A", img], ["B", "none"]]]);
  same(gridsOf(convert("A | B\n---|---\n1 | 2 <!-- a | b -->\n3 | 4").text), [[["A", "B"], ["1", "2 <!-- a | b -->"], ["3", "4"]]]);
});

test("markdown's one-dash rule with a colon is a dashed line", () => {
  for (const rule of ["| :-: | :-: |", "|:-:|:-:|", "| :- | -: |"]) {
    const r = convert(`| A | B |\n${rule}\n| 1 | 2 |\n| 3 | 4 |`);
    same(gridsOf(r.text), [[["A", "B"], ["1", "2"], ["3", "4"]]], rule);
    ok(r.text.includes("<b>A</b>"), `${rule}: the header is not bold`);
  }
  // Without a colon, a line of single dashes is a row of "nil" cells.
  same(gridsOf(convert("Shop | Sale\n---|---\nA | 5\n- | -\nC | 6").text)[0][2], ["-", "-"]);
});

test("an HTML table that shares a line with its own ends cannot pair stars across them", () => {
  const s = seen(importedText("Figures (*approx) follow.\n<table><tr><td>Sales*</td><td>*P</td></tr></table>\nThey are projected*."));
  same(s.italics, 0);
  same(s.grids, [[["Sales*", "*P"]]]);
  same(s.text, "Figures (*approx) follow. [table] They are projected*.");
  twice("Figures (*approx) follow.\n<table><tr><td>Sales*</td><td>*P</td></tr></table>\nThey are projected*.");
});

test("a paragraph that shares a line with a row stays outside the table", () => {
  const t = table([["A", "B"], ["1", "2"], ["3", "4"]]);
  same(
    twice("<p>Study the table.</p><p>A | B\n---|---\n1 | 2\n3 | 4</p><p>Find the total.</p>"),
    `<p>Study the table.</p>${t}<p>Find the total.</p>`,
  );
  same(twice("Study the table:<br><br>A | B\n---|---\n1 | 2\n3 | 4<br><br>Find the total."), `Study the table:${t}Find the total.`);
  // One <br> may be a break inside a cell, so it does not cut the line.
  same(gridsOf(convert("Name | Address\n---|---\nAsha | 12 MG Road<br>Pune").text)[0][1], ["Asha", "12 MG Road<br>Pune"]);
  // …also on a line that IS cut, at the two breaks that end its paragraph.
  const cut = twice("Name | Address\n---|---\nAsha | 12 MG Road<br>Pune<br><br>Find the city.");
  same(gridsOf(cut)[0][1], ["Asha", "12 MG Road<br>Pune"]);
  ok(cut.endsWith(`${T_CLOSE}Find the city.`), cut);
});

test("a tag that only LOOKS like part of the last row goes back outside the table", () => {
  const t = table([["A", "B"], ["1", "2"]]);
  // Opened above the table, closed at the end of its last row.
  same(twice("<b>Title\nA | B\n---|---\n1 | 2</b>\nTail"), `<b>Title${t}</b>Tail`);
  // Opened on the header, closed below the table.
  same(twice("<i>A | B\n---|---\n1 | 2\nTail</i>"), `<i>${t}Tail</i>`);
  // The two together: the table's wrapper.
  same(twice('<div class="x">A | B\n---|---\n1 | 2</div>\nTail'), `<div class="x">${t}</div>Tail`);
  same(seen(importedText("Q?", { passage: "<div>A | B\n---|---\n1 | 2</div>" })).grids, [[["A", "B"], ["1", "2"]]]);
  // A tag that opens and closes inside the rows is that cell's own.
  const own = convert("A | B\n---|---\n<b>x</b> | 2\n3 | <u>4</u>").text;
  ok(own.includes(`${TD}<b>x</b></td>`) && own.includes(`${TD}<u>4</u></td>`) && own.endsWith(T_CLOSE), own);
  // Several pairs in the rows: each is its own cell's, none wraps the table.
  const pairs = twice("<b>A</b> | <b>B</b>\n---|---\n1 | <b>2</b>");
  ok(pairs.startsWith(T_OPEN) && pairs.endsWith(`${TD}<b>2</b></td></tr>${T_CLOSE}`), pairs);
  // The same rules for a table with no dashed line.
  same(
    twice("<b>Scores\nA | 1 | 2\nB | 3 | 4</b>\nTail"),
    `<b>Scores${table([["A", "1", "2"], ["B", "3", "4"]], false)}</b>Tail`,
  );
  same(
    twice("<i>P | 1 | 2\nQ | 3 | 4\nTail</i>"),
    `<i>${table([["P", "1", "2"], ["Q", "3", "4"]], false)}Tail</i>`,
  );
});

test("a row wrapped in one tag keeps it in every cell", () => {
  const r = convert("A | B\n---|---\n1 | 2\n<i>Total | 6</i>").text;
  ok(r.includes(`${TD}<i>Total</i></td>\n${TD}<i>6</i></td>`), r);
  same(convert("<b>Year | Sales</b>\n---|---\n2015 | 20").text, table([["Year", "Sales"], ["2015", "20"]]));
});

test("grammar rules, divisibility and determinants with no dashed line are not tables", () => {
  untouched("S → aS | bS | ε\nA → a | b | c");
  untouched("Consider the grammar\nS -> aB | bA\nA -> a | aS | bAA\nB -> b | bS | aBB\nWhich string is generated?");
  untouched("5 | n\n7 | n\n35 | n");
  untouched("Which relation always holds?\na | b\nb | c\na | bc");
  untouched("If a, b, c are integers:\na | b\na | c\na | (b+c)");
  untouched("| 1 2 | | 5 6 |\n| 3 4 | | 7 8 |");
  // …but the same shapes with a header of words, or under a dashed line, are tables.
  same(convert("Name | Marks\nA | 40\nB | 35").tables, 1);
  same(convert("x | y\n---|---\na | b\nb | c").tables, 1);
});

test("an HTML cell whose attribute holds a > is styled in the right place", () => {
  const r = twice('<table><tr><td title="a>b">x</td></tr></table>');
  ok(r.includes(`<td title="a>b" style="${TABLE_CELL_STYLE}">x</td>`), r);
});

rmSync(OUT_RENDER, { force: true });
rmSync(OUT, { force: true });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
