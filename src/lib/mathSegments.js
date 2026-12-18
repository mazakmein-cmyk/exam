/**
 * mathSegments.js — which parts of a stored string are maths at all.
 *
 * Two decisions live here, and both are pure string work, so they sit in a
 * plain-JS module the node tests can import directly. (renderMath.ts is
 * TypeScript and imports KaTeX's stylesheet, so nothing in the suite can load
 * it; before this split the currency guard below — the single most
 * regression-prone rule in the renderer — was pinned by nothing at all.)
 *
 *   1. MATH_TOKEN_SOURCE  — where a candidate segment starts and ends.
 *   2. looksLikeMath      — whether a bare-dollar candidate is maths or money.
 *
 * KaTeX, caching, sanitisation and the HTML/text split stay in renderMath.ts.
 */

// ─── Tokeniser ─────────────────────────────────────────────────────────────
// Order matters: $$...$$ must be tried before $...$. Inline $...$ stays on a
// single line.
//
// Both dollar forms used to refuse raw < / > in their bodies as well, so that
// a pair of dollars could never swallow an HTML tag or pair up across a tag
// boundary. That cost us every inequality a paper actually asks about —
// "$(k > 0)$", "$a < b$" — which could not be tokenised at all, no matter
// what they contained. The protection was also redundant: in HTML mode the
// scanner is only ever handed the text BETWEEN tags (renderMathImpl splits on
// TAG_SOURCE first), so a complete tag can never be inside a candidate; and in
// text mode every non-math character is escaped on the way out and KaTeX
// escapes its own output, so no markup can be produced either way.
// (Entity-encoded &lt;/&gt; keep working too — they are decoded before the
// content reaches KaTeX.)
export const MATH_TOKEN_SOURCE =
  "(?<!\\\\)\\$\\$([^$]+?)(?<!\\\\)\\$\\$" + //   1: $$display$$
  "|\\\\\\[([\\s\\S]+?)\\\\\\]" + //              2: \[display\]
  "|\\\\\\(([\\s\\S]+?)\\\\\\)" + //              3: \(inline\)
  "|(?<!\\\\)\\$([^$\\n]+?)(?<!\\\\)\\$"; //      4: $inline$

// HTML tags and comments — segments the HTML-mode scanner must never enter.
// Requires a letter (or /) after "<" so a bare "x < 5" in text is not
// mistaken for a tag.
export const TAG_SOURCE = "<\\/?[a-zA-Z][^>]*>|<!--[\\s\\S]*?-->";

// ─── Bare expressions ──────────────────────────────────────────────────────
// What a formula looks like when it carries no LaTeX at all — nothing to
// typeset, just symbols a paper sets in italics: "P, Q", "(-1, -1)", "x + y",
// "2x + 3y = 6", "1 : 2". The extraction prompt wraps those in dollars like
// any other maths, and for a long time none of them could render, because
// they have no backslash, no script and often no relation either. The reader
// got the dollar signs: "at the points $P, Q$ and R" (reported 2026-12-17).
//
// The test is the SHAPE of the whole segment, and it is strict on purpose —
// every line below is one way prose gives itself away:
//
//   alphabet      letters, digits and plain operators only. A "%" (a LaTeX
//                 comment: KaTeX would silently drop the rest), a "?", a quote
//                 or a currency sign means this is a sentence.
//   opens/closes  like an expression. Prose caught between two prices ends
//                 in a space or a separator ("500; ", "5-", "5, B=").
//   side by side  two operands with only a space between them. KaTeX throws
//                 that space away, so "P or Q" would print "PorQ" — if the
//                 space matters to the reader, it is not maths. This is what
//                 rejects every run of ordinary words.
//   sentence stop a "." that is not a decimal point.
//   long word     four letters in a row ending in lowercase: "then", "Then".
//                 "ABCD" (a quadrilateral) and "abc" (a product) pass.
//   brackets      close what they open. Counted by depth, not by kind, so the
//                 half-open interval "[0, 1)" still passes.
const BARE_ALPHABET = /^[A-Za-z0-9\s+\-−*/=<>()[\]|,.:!']+$/;
const BARE_OPENS = /^[A-Za-z0-9([|+\-−.]/;
const BARE_CLOSES = /[A-Za-z0-9)\]|!']$/;
const SIDE_BY_SIDE = /[A-Za-z0-9)\]!']\s+[A-Za-z0-9([]/;
const SENTENCE_STOP = /\.(?!\d)/;
const LONG_WORD = /[A-Za-z][a-z]{3}/;

/**
 * Is this a complete expression written in plain symbols, with no prose in it?
 *
 * @param {string} content the text between the delimiters, entities decoded
 * @returns {boolean}
 */
export function isBareExpression(content) {
  if (!BARE_ALPHABET.test(content) || !/[A-Za-z0-9]/.test(content)) return false;
  if (!BARE_OPENS.test(content) || !BARE_CLOSES.test(content)) return false;
  if (SIDE_BY_SIDE.test(content) || SENTENCE_STOP.test(content) || LONG_WORD.test(content)) return false;
  let depth = 0;
  for (const ch of content) {
    if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

// ─── Currency guard ────────────────────────────────────────────────────────
/**
 * Is a bare-dollar candidate maths, or is it prose about money?
 *
 * `\(...\)` and `\[...\]` are explicit and never come here; only `$...$` and
 * `$$...$$` are ambiguous, because a rupee/dollar amount uses the same
 * character. Getting this wrong in the permissive direction is loud and ugly
 * — "Pay $500; $200 now" turns into italic gibberish — so the rules below
 * stay deliberately shy of anything that could be a price.
 *
 * `before` and `after` are what sits right outside the two delimiters. They
 * are only consulted for a bare expression (see isBareExpression), the one
 * rule here that has no LaTeX or relation to lean on, and they are optional:
 * a caller that passes neither gets a guard that is merely a little less shy.
 *
 * @param {string} content the text between the delimiters, entities decoded
 * @param {boolean} isDisplay true for the `$$...$$` form
 * @param {string} [before] the text just before the opening delimiter
 * @param {string} [after] the text just after the closing delimiter
 * @returns {boolean}
 */
export function looksLikeMath(content, isDisplay, before = "", after = "") {
  // LaTeX structural characters — a backslash command, grouping, or scripts.
  if (/[\\^_{}]/.test(content)) return true;
  // An eaten backslash-escape (TAB+"imes", FF+"rac", ...) about to be repaired.
  if (/[\t\r\f\b\v][A-Za-z]/.test(content)) return true;
  // Unicode math symbols.
  if (/[×÷±≤≥≠√∑∏∫∞°πθΔαβγλμσΩ]/.test(content)) return true;
  // "$$...$$" is a deliberate display-math authoring choice, so a bare "="
  // is trusted there ($$v = u + at$$). It is NOT trusted for single-$ —
  // "Get $5 off when x = 2, so $p$..." would swallow the prose between two
  // ordinary prices.
  if (isDisplay && content.includes("=")) return true;
  // Compact token that contains at least one letter ($x$, $3x+2$, $a=b$).
  // The letter requirement rejects digit/punctuation-only currency fragments
  // like "5-", "500;", "5." that arise from "$5-$10" style prose.
  if (!/\s/.test(content) && /[A-Za-z]/.test(content)) return true;
  // Spaced content used to stop here, which made every airy inline formula
  // unrenderable — "$h(x) = f(|x|) + |f(x)|$" and "$(k > 0)$" both printed
  // raw, dollar signs and all, because they carry no backslash and no ^_{}.
  //
  // What lets us go further is the shape of the thing we are guarding
  // against: a price is ALWAYS "$" followed by a digit. So the fragments the
  // renderer's header warns about — "5-", "10 per unit", "500; ", "200 now",
  // "5 off when x = 2, so " — all open with a digit, and a segment that does
  // not can be asked for an ordinary mathematical signal instead of a LaTeX
  // one.
  if (/^\s/.test(content)) return false;
  // A number glued to the outside of either dollar is a price, written
  // suffix-style ("5$-3$") or with a currency code ("$5, A$7").
  const pricedOutside = /\d$/.test(before) || /^\d/.test(after);
  if (/^\d/.test(content)) {
    // Digit-led: this could be a price, so a relation is not enough ("$5 = 10
    // for x" is prose) and only a complete bare expression gets through —
    // "$2x + 3y = 6$", "$0 < x < 1$", "$1 : 2$". A capital right before the
    // closing dollar with a number after it is a currency code and the NEXT
    // price ("$5, A$ 7"), so that dollar is not ours to close on.
    const nextPrice = /[A-Z]$/.test(content) && /^\s*\d/.test(after);
    return !pricedOutside && !nextPrice && isBareExpression(content);
  }
  return (
    /[A-Za-z]\(/.test(content) || // function application: f(x), h(x)
    /[=<>]/.test(content) || //      a relation: (k > 0), v = u + at
    /\|[^|]+\|/.test(content) || //  absolute value: |x|
    // a list of names or points: "P, Q", "(-1, -1)", "x + y"
    (!pricedOutside && isBareExpression(content))
  );
}
