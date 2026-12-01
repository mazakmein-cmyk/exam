#!/usr/bin/env node
/**
 * Validate starter-syllabus seed files (src/data/syllabusSeed/*.json). Run it after writing
 * a file for a new exam category — the admin's Starter syllabus list is exactly these files.
 *
 *   node scripts/validate-syllabus-seed.cjs src/data/syllabusSeed            schema + naming + sibling-collision checks (exit 1 on any ERROR)
 *   node scripts/validate-syllabus-seed.cjs src/data/syllabusSeed --cross    also the cross-file report: the same concept spelled
 *                                                                            differently in different files, and suspiciously similar names
 *   node scripts/validate-syllabus-seed.cjs src/data/syllabusSeed --stats    per-file counts
 *
 * Then: node src/__tests__/syllabus-seed-loads.test.mjs (loads every file into an in-process Postgres).
 *
 * File shape (one file per exam, <kebab-exam-name>.json):
 *   { "exam": "JEE Main", "version": 1,
 *     "subjects": [ { "name": "Physics",
 *                     "chapters": [ { "name": "Laws of Motion", "topics": ["Friction", "..."] } ] } ] }
 *
 * normKey() below is a JavaScript port of the database's canonical key (public.syllabus_norm_key).
 * Two sibling names with the same key CANNOT both be stored, so a collision here is an ERROR.
 */
const fs = require("fs");
const path = require("path");

const STOP = new Set(["the", "of", "and", "in", "on", "for", "to", "with", "by", "from", "into", "at", "as", "its", "their", "or"]);
const ARTICLES = new Set(["a", "an"]);
const IRR = {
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

function stem(t) {
  if (Object.prototype.hasOwnProperty.call(IRR, t)) return IRR[t];
  let s = t;
  if (s.length > 4 && s.endsWith("ies")) s = s.slice(0, -3) + "y";
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss") && !s.endsWith("us") && !s.endsWith("is")) s = s.slice(0, -1);
  if (s.length > 3 && s.endsWith("e")) s = s.slice(0, -1);
  return s;
}

function normKey(name) {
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

const GENERIC = new Set(["miscellaneous", "misc", "other", "others", "general", "unknown", "na", "n a", "none", "etc", "topic", "chapter", "subject", "basics", "introduction"]);
const MINOR = new Set(["of", "and", "in", "the", "to", "for", "with", "on", "a", "an", "by", "from", "at", "as", "or", "into", "vs", "under", "between", "about", "over", "per", "via"]);

function checkName(name, where, errors, warnings, level) {
  if (typeof name !== "string") return errors.push(`${where}: name is not a string`);
  if (name !== name.trim() || /\s{2,}/.test(name)) errors.push(`${where}: "${name}" has stray whitespace`);
  if (name.length < 2 || name.length > 70) errors.push(`${where}: "${name}" length ${name.length} is outside 2..70`);
  if (/[^\x20-\x7E]/.test(name)) errors.push(`${where}: "${name}" has non-ASCII characters (use plain ASCII; "and" not "&"; straight apostrophe)`);
  if (/&/.test(name)) errors.push(`${where}: "${name}" uses "&" — write "and"`);
  if (/[.;:!?]$/.test(name)) errors.push(`${where}: "${name}" ends with punctuation`);
  if (/^\d+[.)]\s/.test(name)) errors.push(`${where}: "${name}" starts with numbering`);
  const key = normKey(name);
  if (!key) errors.push(`${where}: "${name}" has an empty canonical key`);
  if (level > 1 && GENERIC.has(name.toLowerCase())) errors.push(`${where}: "${name}" is a catch-all, not a syllabus entry`);
  const words = name.split(" ");
  words.forEach((w, i) => {
    if (!/^[a-z]/.test(w)) return; // starts with capital, digit or symbol: fine
    const bare = w.replace(/[^a-z-]/gi, "").toLowerCase();
    if (i > 0 && MINOR.has(bare)) return;
    if (/^[a-z]-[A-Z]/.test(w)) return; // p-Block, d-Block, n-Type
    if (/^[a-z]{1,2}$/.test(w)) return; // units / symbols such as pH handled below
    if (/^(pH|pOH|mRNA|tRNA|rRNA|eV|iOS|n-th|nth|x|y|z|sp|sp2|sp3)$/.test(w)) return;
    warnings.push(`${where}: "${name}" — word "${w}" is not Title Case`);
  });
  return key;
}

function validateFile(file, errors, warnings) {
  const rel = path.basename(file);
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    errors.push(`${rel}: not valid JSON — ${e.message}`);
    return null;
  }
  if (typeof doc.exam !== "string" || !doc.exam.trim()) errors.push(`${rel}: missing "exam"`);
  if (doc.version !== 1) errors.push(`${rel}: "version" must be 1`);
  if (!Array.isArray(doc.subjects) || doc.subjects.length === 0) {
    errors.push(`${rel}: "subjects" must be a non-empty array`);
    return doc;
  }
  const extra = Object.keys(doc).filter((k) => !["exam", "version", "subjects"].includes(k));
  if (extra.length) errors.push(`${rel}: unexpected top-level keys ${extra.join(", ")}`);
  const expectedSlug = String(doc.exam).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".json";
  if (rel !== expectedSlug) errors.push(`${rel}: file name should be ${expectedSlug} for exam "${doc.exam}"`);

  const subjKeys = new Map();
  let nCh = 0, nT = 0;
  doc.subjects.forEach((s, si) => {
    const sw = `${rel} > subject[${si}]`;
    if (!s || typeof s !== "object") return errors.push(`${sw}: not an object`);
    const sk = checkName(s.name, sw, errors, warnings, 2);
    const sExtra = Object.keys(s).filter((k) => !["name", "chapters"].includes(k));
    if (sExtra.length) errors.push(`${sw}: unexpected keys ${sExtra.join(", ")}`);
    if (sk) {
      if (subjKeys.has(sk)) errors.push(`${sw}: "${s.name}" collides with sibling "${subjKeys.get(sk)}" (same canonical key "${sk}")`);
      else subjKeys.set(sk, s.name);
    }
    if (!Array.isArray(s.chapters) || s.chapters.length === 0) return errors.push(`${sw} "${s.name}": needs at least one chapter`);
    if (s.chapters.length > 40) errors.push(`${sw} "${s.name}": ${s.chapters.length} chapters (max 40)`);
    const chKeys = new Map();
    s.chapters.forEach((c, ci) => {
      const cw = `${rel} > ${s.name} > chapter[${ci}]`;
      if (!c || typeof c !== "object") return errors.push(`${cw}: not an object`);
      const ck = checkName(c.name, cw, errors, warnings, 3);
      const cExtra = Object.keys(c).filter((k) => !["name", "topics"].includes(k));
      if (cExtra.length) errors.push(`${cw}: unexpected keys ${cExtra.join(", ")}`);
      if (ck) {
        if (chKeys.has(ck)) errors.push(`${cw}: "${c.name}" collides with sibling "${chKeys.get(ck)}" (key "${ck}")`);
        else chKeys.set(ck, c.name);
      }
      nCh++;
      if (!Array.isArray(c.topics) || c.topics.length === 0) return errors.push(`${cw} "${c.name}": needs at least one topic`);
      if (c.topics.length > 12) errors.push(`${cw} "${c.name}": ${c.topics.length} topics (max 12)`);
      if (c.topics.length < 2) warnings.push(`${cw} "${c.name}": only one topic`);
      const tKeys = new Map();
      c.topics.forEach((t, ti) => {
        const tw = `${rel} > ${s.name} > ${c.name} > topic[${ti}]`;
        const tk = checkName(t, tw, errors, warnings, 4);
        if (tk) {
          if (tKeys.has(tk)) errors.push(`${tw}: "${t}" collides with sibling "${tKeys.get(tk)}" (key "${tk}")`);
          else tKeys.set(tk, t);
        }
        nT++;
      });
    });
  });
  return { doc, rel, counts: { subjects: doc.subjects.length, chapters: nCh, topics: nT } };
}

function jaccard(a, b) {
  const A = new Set(a.split(" ")), B = new Set(b.split(" "));
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

function main() {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: node scripts/validate-syllabus-seed.cjs <dir> [--cross] [--stats]");
    process.exit(2);
  }
  const cross = process.argv.includes("--cross");
  const stats = process.argv.includes("--stats");
  const only = process.argv.filter((a) => a.endsWith(".json")).map((a) => path.basename(a));
  let files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  if (only.length) files = files.filter((f) => only.includes(f));
  const errors = [], warnings = [], loaded = [];
  for (const f of files) {
    const r = validateFile(path.join(dir, f), errors, warnings);
    if (r && r.doc) loaded.push(r);
  }

  // Sibling near-duplicates inside one parent: different keys but one key's token set contains the other's
  for (const r of loaded) {
    for (const s of r.doc.subjects || []) {
      const scan = (names, where) => {
        const ks = names.map((n) => [n, normKey(n)]);
        for (let i = 0; i < ks.length; i++)
          for (let j = i + 1; j < ks.length; j++) {
            const [a, ka] = ks[i], [b, kb] = ks[j];
            if (!ka || !kb || ka === kb) continue;
            if (jaccard(ka, kb) >= 0.75) warnings.push(`${where}: "${a}" and "${b}" look like the same thing`);
          }
      };
      scan((s.chapters || []).map((c) => c.name), `${r.rel} > ${s.name} (chapters)`);
      for (const c of s.chapters || []) scan((c.topics || []).filter((t) => typeof t === "string"), `${r.rel} > ${s.name} > ${c.name} (topics)`);
    }
  }

  if (stats || true) {
    let S = 0, C = 0, T = 0;
    for (const r of loaded) {
      S += r.counts.subjects; C += r.counts.chapters; T += r.counts.topics;
      if (stats) console.log(`STATS ${r.rel.padEnd(22)} subjects ${String(r.counts.subjects).padStart(3)}  chapters ${String(r.counts.chapters).padStart(4)}  topics ${String(r.counts.topics).padStart(5)}`);
    }
    console.log(`TOTAL files ${loaded.length}  subjects ${S}  chapters ${C}  topics ${T}`);
  }

  if (cross) {
    // 1. same canonical key, different spelling, anywhere (any level) across all files
    const byKey = new Map();
    const add = (name, where) => {
      const k = normKey(name);
      if (!k) return;
      if (!byKey.has(k)) byKey.set(k, new Map());
      const m = byKey.get(k);
      if (!m.has(name)) m.set(name, []);
      m.get(name).push(where);
    };
    for (const r of loaded)
      for (const s of r.doc.subjects || []) {
        add(s.name, `${r.rel}:subject`);
        for (const c of s.chapters || []) {
          add(c.name, `${r.rel}:${s.name}:chapter`);
          for (const t of c.topics || []) if (typeof t === "string") add(t, `${r.rel}:${s.name}>${c.name}:topic`);
        }
      }
    console.log("\n=== CROSS-FILE: one concept, several spellings (pick ONE spelling everywhere) ===");
    let n = 0;
    for (const [k, m] of byKey) {
      if (m.size < 2) continue;
      n++;
      console.log(`- key "${k}":`);
      for (const [name, wheres] of m) console.log(`    "${name}"  ×${wheres.length}  e.g. ${wheres.slice(0, 3).join(" | ")}`);
    }
    if (!n) console.log("(none)");

    // 2. chapter names that are near-identical across files (different key, high token overlap)
    console.log("\n=== CROSS-FILE: chapter names that are nearly the same (decide: same concept -> same name) ===");
    const chap = new Map();
    for (const r of loaded) for (const s of r.doc.subjects || []) for (const c of s.chapters || []) {
      const k = normKey(c.name);
      if (!chap.has(k)) chap.set(k, { name: c.name, where: new Set() });
      chap.get(k).where.add(r.rel.replace(".json", ""));
    }
    const ck = [...chap.entries()];
    let m2 = 0;
    for (let i = 0; i < ck.length; i++)
      for (let j = i + 1; j < ck.length; j++) {
        const sim = jaccard(ck[i][0], ck[j][0]);
        if (sim >= 0.6 && sim < 1) {
          m2++;
          if (m2 <= 400) console.log(`- "${ck[i][1].name}" [${[...ck[i][1].where].join(",")}]  ~  "${ck[j][1].name}" [${[...ck[j][1].where].join(",")}]`);
        }
      }
    if (!m2) console.log("(none)");
    else if (m2 > 400) console.log(`… ${m2 - 400} more`);

    // 3. subject names across files
    console.log("\n=== SUBJECT NAMES BY FILE ===");
    for (const r of loaded) console.log(`- ${r.doc.exam}: ${(r.doc.subjects || []).map((s) => s.name).join(" | ")}`);
  }

  if (warnings.length) {
    console.log(`\nWARNINGS (${warnings.length}):`);
    for (const w of warnings.slice(0, 300)) console.log("  ~ " + w);
    if (warnings.length > 300) console.log(`  … ${warnings.length - 300} more`);
  }
  if (errors.length) {
    console.log(`\nERRORS (${errors.length}):`);
    for (const e of errors.slice(0, 300)) console.log("  ! " + e);
    if (errors.length > 300) console.log(`  … ${errors.length - 300} more`);
    process.exit(1);
  }
  console.log("\nOK — no errors");
}

module.exports = { normKey, stem };
if (require.main === module) main();
