/**
 * syllabusKey.js — the JavaScript twin of the database's canonical key,
 * public.syllabus_norm_key (20261129000000_question_topics.sql, section 1):
 * two syllabus names with the same key are the same entry.
 *
 *   1. lower-case
 *   2. "&" becomes " and "
 *   3. apostrophes and dots vanish     Newton's -> newtons, A.C. -> ac
 *   4. anything else outside [a-z0-9] is a space
 *   5. stop-words go; "a"/"an" go unless they are the last word ("Vitamin A")
 *   6. each word is stemmed            irregular map first, then -ies -> -y or a
 *                                      plain plural -s, then a trailing -e
 *   7. words are sorted and joined
 *
 * The SQL is the definition; this must agree with it byte for byte.
 * src/__tests__/question-topics-db.test.mjs holds the SQL function to this one
 * (through the test harness, which re-exports it) on a fixed table and on a
 * few hundred generated names. The starter-syllabus validator
 * (scripts/validate-syllabus-seed.cjs) keeps its own copy: a change here is a
 * change in the SQL, in the validator, and a rewrite of every stored key.
 *
 * No imports, so the node tests can load it without a build step.
 */

export const SYLLABUS_KEY_STOP_WORDS = ["the", "of", "and", "in", "on", "for", "to", "with", "by", "from", "into", "at", "as", "its", "their", "or"];
const STOP = new Set(SYLLABUS_KEY_STOP_WORDS);
const ARTICLES = new Set(["a", "an"]);
export const SYLLABUS_KEY_IRREGULARS = {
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
const IRR = SYLLABUS_KEY_IRREGULARS;

function stem(t) {
  if (Object.prototype.hasOwnProperty.call(IRR, t)) return IRR[t];
  let s = t;
  if (s.length > 4 && s.endsWith("ies")) s = s.slice(0, -3) + "y";
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss") && !s.endsWith("us") && !s.endsWith("is")) s = s.slice(0, -1);
  if (s.length > 3 && s.endsWith("e")) s = s.slice(0, -1);
  return s;
}

/** The canonical key of a syllabus name ("" when nothing of it survives, e.g. Devanagari). */
export function syllabusKey(name) {
  let s = String(name ?? "").toLowerCase();
  s = s.replace(/&/g, " and ");
  s = s.replace(/['’‘`.]/g, "");
  s = s.replace(/[^a-z0-9]+/g, " ").trim();
  if (!s) return "";
  let toks = s.split(" ").filter(Boolean);
  toks = toks.filter((t, i) => !STOP.has(t) && !(ARTICLES.has(t) && i < toks.length - 1));
  toks = toks.map(stem).filter(Boolean);
  toks.sort();
  return toks.join(" ");
}
