/**
 * importTables.js — a table in an imported question becomes a real table.
 *
 * WHY THIS EXISTS
 * The extraction prompt has always told the model to write a table as text:
 * one row per line, cells split by "|", a dashed line under the header.
 *
 *     Year | 2015 | 2016 | 2017
 *     ---- | ---- | ---- | ----
 *     Sales | 20 | 35 | 41
 *
 * The import stored that text as it came, so the student saw pipes and dashes
 * (reported 2026-12-24: "tables … are coming like text"). MockSetu's editors
 * already have "Insert Table", which writes a plain HTML table with inline
 * styles. This module turns the text form into that markup, so an imported
 * table looks like — and is edited like — one the creator made by hand. The
 * parser (services/jsonImportParser.ts) calls it on a question's text and on
 * its passage, in every language.
 *
 * THE MARKUP IS THE EDITOR'S — PLUS LINE BREAKS BETWEEN THE CELLS
 * TABLE_STYLE and TABLE_CELL_STYLE are copied from handleInsertTable in
 * RichTextEditor.tsx and QuestionForm.tsx; import-tables.test.mjs fails if
 * the three ever drift apart. Only <td> is used (the editor has no <th>); the
 * header row is bold, the way the editor's Bold button would make it.
 *
 * One thing differs on purpose: there is a "\n" after every cell and row.
 * The display reads light markdown a line at a time (lib/inlineMarkdown.js):
 * while the rows were text, a "*" in one cell could never pair with a "*" in
 * another, because a line break stood between them. Markup on ONE line takes
 * that away — two cells holding "*" (a coded-operations question) became
 * italics and vanished; "$z^*$" and "$w^*$" broke each other. The breaks put
 * the line boundaries back. They sit between table tags, where a browser
 * draws no white space even under `white-space: pre-wrap` (CSS 2.1 §17.2.1),
 * so they cost nothing on screen; snip-preview.local/shoot-tables.mjs
 * measures that in a real browser.
 *
 * WHAT COUNTS AS A TABLE — deliberately shy
 * A wrong "yes" puts ordinary text in a grid, so:
 *
 *   • A header row followed by a dashed line (`---|---`) is a table. That is
 *     the form the prompt asks for and the only one real replies have used.
 *   • Without the dashed line, a run of rows is a table only when every row
 *     has the same number of cells, every "|" stands clear of the words
 *     round it, and there are enough rows that it cannot be a coincidence
 *     (two rows of three or more cells, or three rows of two).
 *   • One line is never a table. "f(x) = |x| + |y|" stays a sentence.
 *   • A "|" inside maths is not a cell edge. The test is the renderer's own
 *     (lib/mathSegments.js), so "$|x| < 2$" is one cell here for the same
 *     reason it is one formula on the exam screen. Nor is a "|" inside
 *     brackets — P(A | B), {x | x > 0} — or anywhere in a formula that runs
 *     over several lines.
 *
 * A question with no table comes back the very same string.
 *
 * ONE THING A TABLE CHANGES ROUND IT
 * Tags put ">" into a text that may never have had one. "$a<b$" was harmless
 * until then; with a ">" further on, "<b$ … >" reads as one tag — to the
 * maths renderer and to the browser — and takes the table with it. So in a
 * text that holds a table, a "<" that could open a tag but does not open a
 * well-formed one is written "&lt;" (the maths renderer reads that back).
 * A bare word is not an attribute: "Q<R" at the end of one row and "R>S" at
 * the start of the next are two inequalities, not a tag.
 */
import { MATH_TOKEN_SOURCE, looksLikeMath } from "./mathSegments.js";

/** `<table>` and cell styles — the editor's "Insert Table", character for character. */
export const TABLE_STYLE = "border-collapse: collapse; width: 100%; margin: 10px 0;";
export const TABLE_CELL_STYLE = "border: 1px solid #3b82f6; padding: 8px; min-width: 50px;";

// Nothing a paper prints comes near these. They keep a damaged or hostile
// reply from costing more than a moment: past them the text is left as it is.
const MAX_FIELD = 30000; // characters in one text / passage
const MAX_ROW = 2000; //    characters in one row

// The dashed line under a header: `---|---`, `| --- | --- |`, `:--|--:`, and
// the `----+----` joints some models draw. Two or more dashed cells.
const DASHES = "[-\\u2013\\u2014]";
const SEPARATOR_LINE = new RegExp(
  `^[|+]?\\s*:?${DASHES}+:?\\s*(?:[|+]\\s*:?${DASHES}+:?\\s*)+[|+]?$`,
);
const DASH_RUN = new RegExp(`${DASHES}+`, "g");
// What makes a line of dashes a rule and not a row of "nil" cells ("- | -"):
// two dashes together somewhere, or markdown's alignment colon (":-:").
const TWO_DASHES = new RegExp(`${DASHES}{2}`);
const COLON_DASH = new RegExp(`:${DASHES}|${DASHES}:`);

// A cell that is only an operator is a sum written with spaces ("| x | + | y |"),
// not a table. A lone dash is left out on purpose: tables print it for "nil".
const OPERATOR_ONLY = /^[+=<>×÷*/±]+$/;

const BREAK_AT_END = /<br\s*\/?>$/i;
const PARAGRAPH_TAG = /<\/?p\b/i;
const DOUBLE_BREAK = /(?:<br\s*\/?>\s*){2}/i;

// ─── What is a tag ─────────────────────────────────────────────────────────
// One whole tag (or comment) that starts exactly at lastIndex. Two shapes:
//
//   • well-formed — every attribute is name=value (a quoted value may hold
//     ">"), or one of the few attributes HTML writes bare. Any other bare
//     word is NOT an attribute, so "a<b and c>d", and "Q<R" at the end of one
//     row with "R>S" at the start of the next, are not tags. Attribute names
//     are held to what attribute names look like: "<b | b>", "<x, y>" are not
//     tags either;
//   • sloppy but plainly meant — a first attribute written name= and then
//     anything up to the next ">" on the line (alt="6" rod", a stray comma).
//     A browser takes these as tags, so they must go on being tags.
//
// Any element name is accepted: a tag the browser quietly drops (<center>,
// <o:p>) must go on being dropped, not shown.
const BARE_ATTRIBUTE =
  "(?:nowrap|noshade|hidden|open|controls|disabled|checked|readonly|selected|reversed|compact|ismap|download|autoplay|loop|muted|required|multiple|border)(?![-a-zA-Z0-9_:.@=])";
const ATTRIBUTE_NAME = "[a-zA-Z_:@][-a-zA-Z0-9_:.@]*";
const ATTRIBUTE_VALUE = "(?:\"[^\"]*\"|'[^']*'|[^\\s\"'<>`]+)";
const TAG_AT = new RegExp(
  "<(?:!--[\\s\\S]*?-->" +
    `|\\/?[a-zA-Z][a-zA-Z0-9:-]*(?:(?:\\s+|(?<=["']))(?:${ATTRIBUTE_NAME}\\s*=\\s*${ATTRIBUTE_VALUE}|${BARE_ATTRIBUTE}))*[^\\S\\n]*\\/?>` +
    `|[a-zA-Z][a-zA-Z0-9:-]*\\s+${ATTRIBUTE_NAME}\\s*=[^<>\\n]*>)`,
  "iy",
);
/** Where the tag that starts at `at` ends (exclusive), or -1 when no tag starts there. */
function tagEndAt(text, at) {
  TAG_AT.lastIndex = at;
  return TAG_AT.test(text) ? TAG_AT.lastIndex : -1;
}

function decodeBasicEntities(s) {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

/** Do the brackets close what they open? Counted by depth, not by kind ("[0, 1)"). */
function bracketsBalance(s) {
  let depth = 0;
  for (const ch of s) {
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

/**
 * Where the maths is — the same decision the renderer makes, so a formula the
 * exam screen typesets is never cut in two here. Works on one line or on a
 * whole text (the display forms may run over several lines).
 *
 * One rule is added to the renderer's: a pair of dollars that holds a "|" and
 * brackets that do not balance is two prices, not a formula
 * ("Cost ($) | Tax | Price ($)"). And one of its habits is copied: it only
 * ever scans the text BETWEEN tags, so nothing that holds a tag is a formula
 * ("Price ($) = 5 <b>only</b>, tax ($) = 6").
 *
 * @param {string} s
 * @returns {[number, number][]} start (inclusive) and end (exclusive) of each formula
 */
function mathRanges(s) {
  if (!s.includes("$") && !s.includes("\\(") && !s.includes("\\[")) return [];
  const re = new RegExp(MATH_TOKEN_SOURCE, "g");
  const ranges = [];
  const holdsTag = (from, to) => {
    for (let i = s.indexOf("<", from); i !== -1 && i < to; i = s.indexOf("<", i + 1)) {
      if (tagEndAt(s, i) !== -1) return true;
    }
    return false;
  };
  let m;
  while ((m = re.exec(s)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (holdsTag(start, end)) {
      re.lastIndex = start + 1;
      continue;
    }
    const isDollarForm = m[1] !== undefined || m[4] !== undefined;
    if (isDollarForm) {
      const inner = m[1] ?? m[4] ?? "";
      const before = s.slice(Math.max(0, start - 1), start);
      const after = decodeBasicEntities(s.slice(end, end + 12));
      const maths =
        looksLikeMath(decodeBasicEntities(inner), m[1] !== undefined, before, after) &&
        (!inner.includes("|") || bracketsBalance(inner));
      if (!maths) {
        // Money, not maths ("$20 | $30"): look again from just past this dollar.
        re.lastIndex = start + 1;
        continue;
      }
    }
    ranges.push([start, end]);
  }
  return ranges;
}

/**
 * Which characters of a line a "|" may NOT split at: inside a formula, inside
 * a tag or a comment (alt="circle | square"), and inside a pair of brackets
 * that opens and closes on this line.
 *
 * @returns {Uint8Array} 1 where a pipe is part of the content
 */
function protectedMask(line) {
  const mask = new Uint8Array(line.length);
  for (const [a, b] of mathRanges(line)) mask.fill(1, a, b);
  for (let i = line.indexOf("<"); i !== -1; i = line.indexOf("<", i + 1)) {
    const end = tagEndAt(line, i);
    if (end === -1) continue;
    mask.fill(1, i, end);
    i = end - 1;
  }
  if (/[([{]/.test(line)) {
    const open = [];
    for (let i = 0; i < line.length; i += 1) {
      if (mask[i]) continue;
      const ch = line[i];
      if (ch === "(" || ch === "[" || ch === "{") open.push(i);
      else if ((ch === ")" || ch === "]" || ch === "}") && open.length > 0) {
        const from = open[open.length - 1];
        const wants = line[from] === "(" ? ")" : line[from] === "[" ? "]" : "}";
        if (wants === ch) {
          open.pop();
          mask.fill(1, from, i + 1);
        }
      }
    }
  }
  return mask;
}

/**
 * Cut one trimmed line at its pipes.
 *
 *   spacedOnly  true  → cut only at pipes with a space (or the line's edge) on
 *               both sides, so "|x|" inside a cell survives
 *
 * The default is the trusted reading; the other is tried only when a dashed
 * line says a row should have a different number of cells. A pipe inside a
 * formula, a tag or brackets is never an edge — not even to make a short row
 * come out the right width: "$3|12$ | True" under three columns is a short
 * row, not three cells. `\|` outside maths is a pipe the writer wanted
 * printed.
 *
 * @param {string} line
 * @param {{ spacedOnly?: boolean }} [how]
 * @returns {{ cells: string[], allSpaced: boolean }}
 */
function splitAtPipes(line, { spacedOnly = false } = {}) {
  const mask = protectedMask(line);
  const cells = [];
  let current = "";
  let allSpaced = true;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (!mask[i] && ch === "\\" && line[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (!mask[i] && ch === "|") {
      const spaced =
        (i === 0 || /\s/.test(line[i - 1])) && (i === line.length - 1 || /\s/.test(line[i + 1]));
      if (spacedOnly && !spaced) {
        current += ch;
        continue;
      }
      if (!spaced) allSpaced = false;
      cells.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current);
  return { cells: cells.map((c) => c.trim()), allSpaced };
}

/**
 * A line as a row would be read: trimmed, without the <br> a model put at its
 * end and without a <p> / </p> that only wraps the row (or the whole table).
 * `open` / `close` say which paragraph tags came off, so the text round the
 * table can be given back the ones that were not a pair (see layout).
 *
 * @returns {{ line: string, open: string, close: boolean }}
 */
function unwrapLine(rawLine) {
  const raw = String(rawLine);
  if (raw.length > MAX_ROW) return { line: "", open: "", close: false };
  const withoutBreaks = (s) => {
    let out = s;
    while (BREAK_AT_END.test(out)) out = out.replace(BREAK_AT_END, "").trimEnd();
    return out;
  };
  let line = withoutBreaks(raw.trim());
  let open = "";
  let close = false;
  const opens = line.match(/^<p\b[^>]*>/i);
  if (opens && !PARAGRAPH_TAG.test(line.slice(opens[0].length).replace(/<\/p>$/i, ""))) {
    open = opens[0];
    line = line.slice(open.length).trimStart();
  }
  if (/<\/p>$/i.test(line) && !PARAGRAPH_TAG.test(line.slice(0, -4))) {
    close = true;
    line = withoutBreaks(line.slice(0, -4).trimEnd());
  }
  return { line, open, close };
}
const rowText = (rawLine) => unwrapLine(rawLine).line;

/**
 * @typedef {{ line: string, cells: string[], allSpaced: boolean, lead: boolean, trail: boolean }} Row
 *   lead / trail — the line opens / closes with a pipe ("| a | b |").
 */

/** @returns {Row | null} null when the line has no pipe that could split it. */
function readRow(rawLine) {
  const line = rowText(rawLine);
  if (line === "" || !line.includes("|")) return null;
  const { cells, allSpaced } = splitAtPipes(line);
  if (cells.length < 2) return null; // every pipe was inside a formula or brackets
  return { line, cells, allSpaced, lead: cells[0] === "", trail: cells[cells.length - 1] === "" };
}

/** @returns {{ n: number, lead: boolean, trail: boolean } | null} the dashed line's shape, or null */
function readSeparator(rawLine) {
  const line = rowText(rawLine);
  if (!TWO_DASHES.test(line) && !COLON_DASH.test(line)) return null;
  if (!SEPARATOR_LINE.test(line)) return null;
  return { n: line.match(DASH_RUN).length, lead: /^[|+]/.test(line), trail: /[|+]$/.test(line) };
}

/**
 * Drop the empty cells an opening / closing pipe leaves behind — but only the
 * ones that are edges. " | 2015 | 2016" under "---|---|---" has a real empty
 * corner cell; "| a | b |" under the same line does not. The dashed line's
 * width settles it.
 */
function trimEdges(cells, n, style) {
  const lead = cells.length > 1 && cells[0] === "";
  const trail = cells.length > 1 && cells[cells.length - 1] === "";
  const cut = (l, t) => cells.slice(l ? 1 : 0, t ? cells.length - 1 : cells.length);
  const tries = [
    [lead && style.lead, trail && style.trail],
    [lead, trail],
    [lead, false],
    [false, trail],
    [false, false],
  ];
  for (const [l, t] of tries) {
    const fitted = cut(l, t);
    if (fitted.length === n) return fitted;
  }
  // A ragged row: no reading has n cells. Edges go when the table uses them,
  // or when this row plainly wraps itself in pipes.
  return cut(lead && (style.lead || trail), trail && (style.trail || lead));
}

/**
 * One row of a table whose dashed line says it has `n` cells. Tries the
 * readings of its pipes in order of trust and keeps the first that fits.
 *
 * @returns {{ cells: string[], fits: boolean }}
 */
function fitRow(row, n, style) {
  const readings = [row.cells, splitAtPipes(row.line, { spacedOnly: true }).cells];
  for (const cells of readings) {
    const fitted = trimEdges(cells, n, style);
    if (fitted.length === n) return { cells: fitted, fits: true };
  }
  return { cells: trimEdges(row.cells, n, style), fits: false };
}

/** A row of a table that has NO dashed line — every doubt is a "no". */
function plainRow(row) {
  if (!row.allSpaced || row.lead !== row.trail) return null;
  const cells = row.lead ? row.cells.slice(1, -1) : row.cells;
  if (cells.length < 2) return null;
  // An empty cell is "| 1 2 | | 5 6 |" — two determinants side by side.
  if (cells.some((c) => c === "" || OPERATOR_ONLY.test(c))) return null;
  // "P(A | B" — the pipe sat inside a bracket that never closed on this line.
  if (cells.some((c) => !bracketsBalance(c))) return null;
  return cells;
}

/**
 * "**Total | 5 | 6**" — one pair of bold marks round a whole row. As text the
 * row was bold; cell by cell the two halves can no longer find each other,
 * so the marks come off here and every cell of the row is made bold.
 *
 * "<i>Total | 5 | 6</i>" is the same thing written as a tag: it comes off
 * the row's two ends and goes round every cell (`wrap`).
 *
 * @returns {{ cells: string[], bold: boolean, wrap?: string }}
 */
function unstarRow(cells) {
  const last = cells.length - 1;
  const tagged = last >= 1 ? cells[0].match(/^<(b|i|u|strong|em)>(?=\S)/i) : null;
  if (tagged) {
    const name = tagged[1];
    const closer = `</${name}>`;
    const row = cells.join("|").toLowerCase();
    const once = (needle) => row.split(needle.toLowerCase()).length === 2;
    if (cells[last].toLowerCase().endsWith(closer.toLowerCase()) && once(`<${name}>`) && once(closer)) {
      const out = cells.slice();
      out[0] = out[0].slice(tagged[0].length).trim();
      out[last] = out[last].slice(0, -closer.length).trim();
      return { cells: out, bold: false, wrap: name };
    }
  }
  // The marks must hug a word at both ends: "** | **" is two cells of stars.
  const whole =
    last >= 1 &&
    /^\*\*[^\s*]/.test(cells[0]) &&
    /[^\s*]\*\*$/.test(cells[last]) &&
    cells.join("").split("**").length === 3;
  if (!whole) return { cells, bold: false };
  const out = cells.slice();
  out[0] = out[0].slice(2).trim();
  out[last] = out[last].slice(0, -2).trim();
  return { cells: out, bold: true };
}

function cellHtml(content, bold, wrap) {
  if (content === "") return `<td style="${TABLE_CELL_STYLE}">&nbsp;</td>`;
  // "**Year**" in a header would be bold twice over.
  const marked = bold ? content.match(/^\*\*([^*]+)\*\*$/) : null;
  let inner = marked ? marked[1] : content;
  if (wrap && !(bold && /^(?:b|strong)$/i.test(wrap))) inner = `<${wrap}>${inner}</${wrap}>`;
  return `<td style="${TABLE_CELL_STYLE}">${bold ? `<b>${inner}</b>` : inner}</td>`;
}

// Tags that are never moved off a row's edge: they are the row's own content,
// the table's own structure, or (<p>) handled as paragraphs in layout.
const STAYS_IN_ITS_CELL = /^(?:p|br|hr|img|input|table|caption|colgroup|col|thead|tbody|tfoot|tr|td|th)$/i;

/**
 * "<b>Title" above the table and "1 | 2</b>" as its last row: the closing tag
 * sits in the last cell, where the browser ignores it — and everything after
 * the table stays bold. Tags that only LOOK like part of a row are moved to
 * the table's outside, where the reply's nesting is kept:
 *
 *   • a closing tag at the end of the last row whose opener is not in the
 *     table at all (it is above it) → after the table;
 *   • an opening tag at the start of the header whose closer is not in the
 *     table at all (it is below it, or missing) → before the table;
 *   • the two together, when they are the table's only such pair → round it.
 *
 * A tag that opens and closes inside the rows is left exactly where it is.
 *
 * @param {string[][]} rows changed in place
 * @param {string} blockText the lines the table was read from
 * @returns {{ before: string, after: string }}
 */
function liftEdgeTags(rows, blockText) {
  let before = "";
  let after = "";
  if (!blockText.includes("<")) return { before, after };
  const lower = blockText.toLowerCase();
  const count = (re) => (lower.match(re) ?? []).length;
  const opens = (name) => count(new RegExp(`<${name}(?![a-z0-9:-])`, "g"));
  const closes = (name) => count(new RegExp(`</${name}\\s*>`, "g"));
  const head = rows[0];
  const tail = rows[rows.length - 1];
  for (let turn = 0; turn < 6; turn += 1) {
    const lead = head[0].match(/^<([a-zA-Z][a-zA-Z0-9]*)(?=[\s>])[^<>]*>/);
    const trail = tail[tail.length - 1].match(/<\/([a-zA-Z][a-zA-Z0-9]*)\s*>$/);
    const leadName = lead && !STAYS_IN_ITS_CELL.test(lead[1]) ? lead[1].toLowerCase() : "";
    const trailName = trail && !STAYS_IN_ITS_CELL.test(trail[1]) ? trail[1].toLowerCase() : "";
    const takeLead = () => {
      head[0] = head[0].slice(lead[0].length).trimStart();
      before += lead[0];
    };
    const takeTrail = () => {
      const cell = tail[tail.length - 1];
      tail[tail.length - 1] = cell.slice(0, cell.length - trail[0].length).trimEnd();
      after = trail[0] + after;
    };
    if (leadName && leadName === trailName && opens(leadName) === 1 && closes(leadName) === 1) {
      takeLead();
      takeTrail();
    } else if (trailName && opens(trailName) === 0) {
      takeTrail();
    } else if (leadName && closes(leadName) === 0) {
      takeLead();
    } else {
      break;
    }
  }
  return { before, after };
}

/**
 * @param {string[][]} rows
 * @param {boolean} hasHeader row 0 is the header (bold)
 * @returns {string | null} null when there is nothing to show
 */
function tableHtml(rows, hasHeader) {
  const kept = rows
    .map((cells, k) => ({ ...unstarRow(cells), header: hasHeader && k === 0 }))
    .filter((row) => row.header || row.cells.length > 0);
  if (!kept.some((row) => row.cells.some((c) => c !== ""))) return null;
  const width = Math.max(...kept.map((row) => row.cells.length));
  // "\n" after every cell and row — see the header of this file.
  const body = kept
    .map((row) => {
      const padded = row.cells.concat(Array(width - row.cells.length).fill(""));
      return `<tr>${padded.map((c) => cellHtml(c, row.header || row.bold, row.wrap)).join("\n")}</tr>`;
    })
    .join("\n");
  return `<table style="${TABLE_STYLE}"><tbody>\n${body}\n</tbody></table>`;
}

/**
 * @typedef {{ text: string, join: string, blocked?: boolean, paragraph?: "open" | "close",
 *             row?: Row | null, separator?: ReturnType<typeof readSeparator> }} Item
 *   One line of the text and what followed it in the source ("\n", a <br>, or
 *   nothing). `blocked` lines can never be rows: they sit inside a formula
 *   that runs over several lines or inside an HTML table, or they are a <p>
 *   tag standing on its own. `row` / `separator` remember the reading.
 */

function rowOf(item) {
  if (!item || item.blocked) return null;
  if (item.row === undefined) item.row = readRow(item.text);
  return item.row;
}
function separatorOf(item) {
  if (!item || item.blocked) return null;
  if (item.separator === undefined) item.separator = readSeparator(item.text);
  return item.separator;
}

/**
 * Is there a table starting at item `i`?
 *
 * @param {Item[]} items
 * @param {number} i
 * @returns {{ html: string | null, end: number, before?: string, after?: string } | null}
 *   `end` is the first item after it. `html: null` means "items i … end-1
 *   were looked at as one run and are NOT a table" — no start inside that run
 *   can do better, so the caller steps over all of it. `before` / `after`
 *   are tags lifted off the table's edges (see liftEdgeTags).
 */
function tableAt(items, i) {
  const first = rowOf(items[i]);
  if (!first || separatorOf(items[i])) return null;

  // ── With a dashed line: the header is item i, the line is i + 1. ──
  const separator = separatorOf(items[i + 1]);
  if (separator) {
    let n = separator.n;
    /** @type {{ at: number, row: Row }[]} */
    const found = [];
    let j = i + 2;
    for (; j < items.length; j += 1) {
      if (separatorOf(items[j])) continue; // a rule drawn between rows, or the bottom border
      const row = rowOf(items[j]);
      if (!row) break;
      // The line above a dashed line of ANOTHER width is the next table's header.
      const next = separatorOf(items[j + 1]);
      if (next && next.n !== n) break;
      found.push({ at: j, row });
    }
    // A header with nothing under it is not a table (and when the rows come
    // after a blank line, one bold row followed by loose rows reads worse
    // than the text did).
    if (found.length === 0) return null;
    // " | Boys | Girls" over "---|---" over "A | 5 | 3": the header wrote its
    // empty corner cell and the dashed line came out one short. The header's
    // own pipes and every row agree, so the corner is a cell, not an edge.
    const corner =
      first.lead && !first.trail && !separator.lead && first.cells.length === n + 1 &&
      found.every(({ row }) => !row.lead && row.cells.length === n + 1);
    if (corner) n += 1;
    /** @type {{ at: number, row: Row, cells: string[], fits: boolean }[]} */
    const body = found.map((b) => ({ ...b, ...fitRow(b.row, n, separator) }));
    // The sentence under a table. It can only be at the END of the rows (a
    // ragged row with good rows after it is a ragged row), it fits no reading
    // of its pipes, and it gives itself away: "|x|" under a table whose pipes
    // all stand clear, or far more "cells" than any other row has. The only
    // row under a header is never taken for one: a table needs a row.
    const widths = new Map();
    for (const b of body) widths.set(b.cells.length, (widths.get(b.cells.length) ?? 0) + 1);
    let keep = body.length;
    while (keep > 1) {
      const last = body[keep - 1];
      if (last.fits) break;
      const otherPipes = first.allSpaced && !last.row.allSpaced;
      const loneAndWide = last.cells.length > n + 1 && widths.get(last.cells.length) === 1;
      if (!otherPipes && !loneAndWide) break;
      keep -= 1;
    }
    const end = keep < body.length ? body[keep].at : j;
    const rows = [fitRow(first, n, separator).cells, ...body.slice(0, keep).map((b) => b.cells)];
    const lifted = liftEdgeTags(rows, blockText(items, i, end));
    // No html = every cell was empty; so is every run that starts inside it.
    return { html: tableHtml(rows, true), end, ...lifted };
  }

  // ── Without one: only a run of rows that agree with each other. ──
  const rows = [];
  let width = 0;
  let j = i;
  for (; j < items.length; j += 1) {
    // The line above a dashed line is that table's header, not our last row.
    if (separatorOf(items[j + 1])) break;
    const row = j === i ? first : rowOf(items[j]);
    const cells = row ? plainRow(row) : null;
    if (!cells) break;
    if (rows.length === 0) width = cells.length;
    else if (cells.length !== width || row.lead !== first.lead) break;
    rows.push(cells.slice()); // a copy: liftEdgeTags may change it, the reading is kept
  }
  if (rows.length === 0) return null;
  const enough = width >= 3 ? rows.length >= 2 : rows.length >= 3;
  // "a | b", "5 | n", "a | bc", "a | (b+c)" three times over is "divides",
  // not a grid: two bare terms, one of them a single letter. (Digits alone
  // stay a grid; so does anything with a header of words.)
  const divides =
    width === 2 &&
    rows.every((cells) => cells.every((c) => BARE_TERM.test(c)) && cells.some((c) => /^\p{L}$/u.test(c)));
  // "S → aS | bS | ε": the alternatives of a grammar rule.
  const grammar = rows.every((cells) => PRODUCTION_ARROW.test(cells[0]));
  if (!enough || divides || grammar) return { html: null, end: j };
  const lifted = liftEdgeTags(rows, blockText(items, i, j));
  return { html: tableHtml(rows, false), end: j, ...lifted };
}

const BARE_TERM = /^(?:[\p{L}\d^+*/.-]{1,6}|\([^()]*\))$/u;
const PRODUCTION_ARROW = /→|->|::=|⇒|=>/;
const blockText = (items, from, to) => {
  let text = "";
  for (let k = from; k < to; k += 1) text += `${items[k].text}\n`;
  return text;
};

// ─── Lines ─────────────────────────────────────────────────────────────────

/**
 * Lines that cannot hold rows because they are inside something bigger:
 *
 *   • a formula that runs over more than one line — "\[ \begin{aligned}
 *     P(A | B) &= 0.2 \\ … \]". Found with the renderer's own tokeniser on the
 *     whole text, so an unclosed "\[" or a "$$" that is really a price range
 *     blocks nothing;
 *   • a bare \begin{…} … \end{…} (the renderer leaves it raw, but its pipes
 *     are still not cell edges). A blank line ends it, so a slip cannot block
 *     the rest of the text;
 *   • an HTML table the reply wrote itself.
 *
 * @param {string} text
 * @param {string[]} lines `text` split on "\n"
 * @returns {boolean[]}
 */
function blockedLines(text, lines) {
  const blocked = new Array(lines.length).fill(false);
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  const lineAt = (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  for (const [a, b] of mathRanges(text)) {
    const from = lineAt(a);
    const to = lineAt(b - 1);
    if (to > from) blocked.fill(true, from, to + 1);
  }

  let env = 0;
  let table = 0;
  lines.forEach((line, k) => {
    if (line.trim() === "") env = 0;
    const before = env > 0 || table > 0;
    if (line.includes("\\begin{") || line.includes("\\end{")) {
      for (const m of line.matchAll(/\\begin\{|\\end\{/g)) env = m[0] === "\\begin{" ? env + 1 : Math.max(0, env - 1);
    }
    let touched = false;
    if (line.includes("<")) {
      const lower = line.toLowerCase();
      for (const m of lower.matchAll(/<table(?=[\s>])|<\/table/g)) {
        touched = true;
        table = m[0] === "<table" ? table + 1 : Math.max(0, table - 1);
      }
    }
    if (before || env > 0 || table > 0 || touched) blocked[k] = true;
  });
  return blocked;
}

const BREAK_OR_PARAGRAPH = /(<br\s*\/?>|<\/?p\b[^<>]*>)/gi;
const PARAGRAPH_EDGE = /((?:<br\s*\/?>\s*){2,}|<\/?p\b[^<>]*>)/gi;

/** The pieces of one line, cut at breaks and paragraph tags, as items. */
function piecesOf(tokens) {
  /** @type {Item[]} */
  const items = [];
  for (let k = 0; k < tokens.length; k += 2) {
    const content = tokens[k]; // even: content, odd: the tag after it
    const tag = tokens[k + 1];
    if (tag === undefined) {
      if (content !== "" || items.length === 0) items.push({ text: content, join: "" });
    } else if (/^<br/i.test(tag)) {
      items.push({ text: content, join: tag });
    } else {
      if (content !== "") items.push({ text: content, join: "" });
      items.push({ text: tag, join: "", blocked: true, paragraph: tag[1] === "/" ? "close" : "open" });
    }
  }
  return items;
}

/**
 * "<p>Study the table.</p><p>A | B" — a row that shares its line with the
 * paragraph before it (or after it). The line is cut where a paragraph ends:
 * at <p>, at </p>, and at two or more <br> together. One <br> is left alone —
 * it may be a break inside a cell. A line whose only paragraph tags wrap it
 * whole ("<p>A | B</p>") needs no cutting: unwrapLine deals with those.
 *
 * @param {string} line
 * @returns {Item[] | null}
 */
function paragraphPieces(line) {
  if (!line.includes("|") || !/<\/?p\b|<br\b/i.test(line)) return null;
  const inner = unwrapLine(line).line;
  if (!PARAGRAPH_TAG.test(inner) && !DOUBLE_BREAK.test(inner)) return null;
  return piecesOf(line.split(PARAGRAPH_EDGE));
}

/**
 * A passage may be written with <br> and <p>, and a model that does so joins
 * its table rows with <br> too: "A | B<br>---|---<br>1 | 2". Such a line is
 * opened up into one item per row — but only when a dashed line sits between
 * two breaks right under a row. A <br> inside a cell ("Name<br>Address")
 * never meets that test, so it stays a break inside its cell.
 *
 * @param {string} line
 * @returns {Item[] | null}
 */
function brokenRows(line) {
  if (!line.includes("|") || !/<br\b/i.test(line)) return null;
  const tokens = line.split(BREAK_OR_PARAGRAPH); // even: content, odd: the tag after it
  let headed = false;
  for (let k = 2; k < tokens.length && !headed; k += 2) {
    headed =
      /^<br/i.test(tokens[k - 1]) &&
      readSeparator(tokens[k]) !== null &&
      readRow(tokens[k - 2]) !== null &&
      readSeparator(tokens[k - 2]) === null;
  }
  return headed ? piecesOf(tokens) : null;
}

/**
 * Find the tables in a text and write it out again with each one as markup.
 *
 * @param {string} text
 * @returns {{ text: string, found: number }}
 */
function layout(text) {
  const lines = text.split("\n");
  const blocked = blockedLines(text, lines);
  /** @type {Item[]} */
  const items = [];
  lines.forEach((line, k) => {
    const join = k < lines.length - 1 ? "\n" : "";
    const opened = blocked[k] ? null : (brokenRows(line) ?? paragraphPieces(line));
    if (!opened) {
      items.push({ text: line, join, blocked: blocked[k] });
      return;
    }
    opened[opened.length - 1].join += join;
    items.push(...opened);
  });

  /** @type {{ text: string, join: string, table?: boolean, paragraph?: string }[]} */
  const out = [];
  const keepItem = (item) => out.push({ text: item.text, join: item.join, paragraph: item.paragraph });
  const isSpacing = (piece) => !piece.table && !piece.paragraph && piece.text.trim() === "";
  // The blank lines and line breaks round a table are the reply's spacing;
  // the table brings its own margin, and a kept "\n" would show as an empty
  // line (the exam screen draws a question with white-space: pre-wrap).
  const closeUp = () => {
    while (out.length > 0 && isSpacing(out[out.length - 1])) out.pop();
    if (out.length > 0) out[out.length - 1].join = "";
  };

  let found = 0;
  let i = 0;
  while (i < items.length) {
    const block = tableAt(items, i);
    if (!block) {
      keepItem(items[i]);
      i += 1;
      continue;
    }
    if (block.html === null) {
      for (; i < block.end; i += 1) keepItem(items[i]);
      continue;
    }
    // A drawn top border ("+----+----+" above the header) is not text.
    const above = out[out.length - 1];
    if (above && !above.table && !above.paragraph && readSeparator(above.text)) out.pop();
    closeUp();
    // The rows gave up the <p> / </p> at their edges. A pair was only the
    // table's wrapper and is gone. A lone </p> closed the paragraph ABOVE the
    // table ("<p>Intro" … "3 | 4</p>"), a lone <p> opened the one BELOW it —
    // each goes back on its own side, or the browser makes up an empty
    // paragraph for the half that is left.
    let closesAbove = false;
    let opensBelow = "";
    for (let k = i; k < block.end; k += 1) {
      const edges = unwrapLine(items[k].text);
      if (edges.open) opensBelow = edges.open;
      if (edges.close) {
        if (opensBelow) opensBelow = "";
        else closesAbove = true;
      }
    }
    if (closesAbove) out.push({ text: "</p>", join: "" });
    if (block.before) out.push({ text: block.before, join: "" });
    i = block.end;
    const skipSpacing = () => {
      while (i < items.length && !items[i].paragraph && items[i].text.trim() === "") i += 1;
    };
    skipSpacing();
    // "<p>" + rows + "</p>": the paragraph was only ever the table's wrapper.
    if (out.length > 0 && out[out.length - 1].paragraph === "open" && items[i]?.paragraph === "close") {
      out.pop();
      i += 1;
      closeUp();
      skipSpacing();
    }
    out.push({ table: true, text: block.html, join: "" });
    if (block.after) out.push({ text: block.after, join: "" });
    if (opensBelow) out.push({ text: opensBelow, join: "" });
    found += 1;
  }
  if (found === 0) return { text, found };
  return { text: out.map((piece) => piece.text + piece.join).join(""), found };
}

// ─── "<" that is not a tag ─────────────────────────────────────────────────
/**
 * See "ONE THING A TABLE CHANGES ROUND IT" in the header. A "<" followed by a
 * letter, "/", "!" or "?" becomes "&lt;" unless a whole tag begins there (see
 * TAG_AT). A tag is stepped over whole, so a "<" inside a quoted attribute is
 * left as it is. Formulas need no rule of their own: the renderer never looks
 * for one across a tag, and a "<" that is not a tag is safe as "&lt;" inside
 * a formula and outside it.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeStrayAngles(text) {
  if (!text.includes("<")) return text;
  let out = "";
  let last = 0;
  for (let i = text.indexOf("<"); i !== -1; i = text.indexOf("<", i + 1)) {
    if (!/[A-Za-z/!?]/.test(text[i + 1] ?? "")) continue; // "x < 5" opens nothing
    const end = tagEndAt(text, i);
    if (end !== -1) {
      i = end - 1;
      continue;
    }
    out += `${text.slice(last, i)}&lt;`;
    last = i + 1;
  }
  return out + text.slice(last);
}

// ─── HTML tables ───────────────────────────────────────────────────────────
// The prompt asks for the text form, but a model that writes <table> anyway
// should not be punished with a table that has no borders. Tags that carry no
// style of their own get the editor's; anything already styled is left alone.
const HAS_STYLE = /(?:^|\s)style\s*=/i;
const CELL_OPENS_HERE = /<(?:td|th)\b/iy;
const CELL_CLOSES_HERE = /<\/(?:td|th)\s*>/iy;
const ROW_OPENS_HERE = /<tr\b/iy;
const CELL_OPENED_BEFORE = /<(?:td|th)\b[^<>]*>$/i;
const nextIs = (sticky, whole, at) => {
  sticky.lastIndex = at;
  return sticky.test(whole);
};

/** Where the tag that starts at `at` ends — past a ">" inside a quoted attribute. */
function tagEnd(text, at) {
  const whole = tagEndAt(text, at);
  if (whole !== -1) return whole;
  const close = text.indexOf(">", at);
  return close === -1 ? text.length : close + 1;
}

/** The editor's style on every <table>, <td> and <th> that has none. */
function restyleTags(block) {
  const opener = /<(table|td|th)(?=[\s>/])/gi;
  let out = "";
  let last = 0;
  let m;
  while ((m = opener.exec(block)) !== null) {
    const end = tagEnd(block, m.index);
    const tag = block.slice(m.index, end);
    opener.lastIndex = end;
    if (!tag.endsWith(">")) continue;
    const attrs = tag.slice(m[0].length, -1).replace(/\s*\/$/, "");
    if (HAS_STYLE.test(attrs)) continue;
    const style = m[1].toLowerCase() === "table" ? TABLE_STYLE : TABLE_CELL_STYLE;
    out += `${block.slice(last, m.index)}<${m[1]}${attrs} style="${style}">`;
    last = end;
  }
  return out + block.slice(last);
}

/**
 * A line break just inside the table's two ends, as tableHtml writes them:
 * without them a "*" in the sentence above could pair with one in the first
 * cell. Only between two tags — next to text it would be drawn.
 */
function breakInsideEnds(block) {
  const lower = block.toLowerCase();
  let out = block;
  // The far end first, so the places found for the near end still hold.
  const close = lower.lastIndexOf("</table");
  const lastCell = Math.max(lower.lastIndexOf("</td"), lower.lastIndexOf("</th"));
  if (lastCell !== -1 && lastCell < close && lower[close - 1] === ">" && !lower.slice(lastCell, close).includes("\n")) {
    out = `${out.slice(0, close)}\n${out.slice(close)}`;
  }
  const openEnd = tagEnd(block, 0);
  const firstCell = lower.search(/<t[dh](?=[\s>/])/);
  if (firstCell >= openEnd && lower[openEnd] === "<" && !lower.slice(openEnd, firstCell).includes("\n")) {
    out = `${out.slice(0, openEnd)}\n${out.slice(openEnd)}`;
  }
  return out;
}

function styleTableBlock(block) {
  return (
    breakInsideEnds(restyleTags(block))
      // A cell written over several lines: the breaks at its two ends would be
      // drawn (white-space: pre-wrap) as empty lines inside the cell.
      .replace(/\s+/g, (gap, at, whole) => {
        if (nextIs(CELL_CLOSES_HERE, whole, at + gap.length)) return "";
        return CELL_OPENED_BEFORE.test(whole.slice(Math.max(0, at - 300), at)) ? "" : gap;
      })
      // One line per cell and per row, as in the tables built here.
      .replace(/(<\/(?:td|th)\s*>)(\s*)/gi, (whole, tag, gap, at, all) =>
        nextIs(CELL_OPENS_HERE, all, at + whole.length) ? `${tag}\n` : whole,
      )
      .replace(/(<\/tr\s*>)(\s*)/gi, (whole, tag, gap, at, all) =>
        nextIs(ROW_OPENS_HERE, all, at + whole.length) ? `${tag}\n` : whole,
      )
  );
}

/** Whitespace that holds a line break, at the end / start of a string, removed. */
const withoutTrailingBreak = (s) => {
  const trimmed = s.trimEnd();
  return s.slice(trimmed.length).includes("\n") ? trimmed : s;
};
const withoutLeadingBreak = (s) => {
  const trimmed = s.trimStart();
  return s.slice(0, s.length - trimmed.length).includes("\n") ? trimmed : s;
};

/** Every `<table> … </table>` in a text: [start, end) of each. */
function htmlTableBlocks(text) {
  const lower = text.toLowerCase();
  const blocks = [];
  let at = 0;
  for (;;) {
    const open = lower.indexOf("<table", at);
    if (open === -1) break;
    if (!/[\s>]/.test(lower[open + 6] ?? "")) {
      at = open + 6; // "<tablet", not a table
      continue;
    }
    const close = lower.indexOf("</table", open);
    const end = close === -1 ? -1 : lower.indexOf(">", close);
    if (end === -1) break;
    blocks.push([open, end + 1]);
    at = end + 1;
  }
  return blocks;
}

function styleHtmlTables(text) {
  const blocks = htmlTableBlocks(text);
  if (blocks.length === 0) return text;
  let out = "";
  let at = 0;
  blocks.forEach(([open, end], k) => {
    const before = text.slice(at, open);
    out += withoutTrailingBreak(k === 0 ? before : withoutLeadingBreak(before)) + styleTableBlock(text.slice(open, end));
    at = end;
  });
  return out + withoutLeadingBreak(text.slice(at));
}

/**
 * Turn every table in an imported text into the editor's table.
 *
 * @param {string} input a question's text, or its passage
 * @returns {{ text: string, tables: number }} the text (the SAME string when
 *   it holds no table) and how many tables it now carries
 */
export function convertImportTables(input) {
  if (typeof input !== "string" || input === "" || input.length > MAX_FIELD) {
    return { text: input, tables: 0 };
  }
  const ownTables = /<table[\s>]/i.test(input) ? htmlTableBlocks(input).length : 0;
  // A text table needs a pipe and at least two rows.
  const mayHaveRows = input.includes("|") && (input.includes("\n") || /<br\b/i.test(input));
  const found = mayHaveRows ? layout(input).found : 0;
  if (found === 0 && ownTables === 0) return { text: input, tables: 0 };

  // Tags are about to share (or already share) a string with whatever "<" the
  // text holds — see escapeStrayAngles. The rows are then laid out from the
  // safe text, so the cells are safe too.
  let text = escapeStrayAngles(input);
  let tables = ownTables;
  if (found > 0) {
    const laid = layout(text);
    text = laid.text;
    tables += laid.found;
  }
  if (ownTables > 0) text = styleHtmlTables(text);
  return { text, tables };
}
