/**
 * STARTER SYLLABUS: "LOADED" MEANS THE FILE IS IN THE DATABASE, NOT THAT THE NAME IS
 *
 * Run with: node src/__tests__/starter-syllabus-standing.test.mjs
 *
 * The admin Topics panel used to tick an exam as loaded whenever an exam entry
 * with the file's name existed. The tagger creates exactly such an entry —
 * empty — for the first paper of every category, so the tick went green with
 * none of the file loaded and the AI went on inventing that exam's syllabus.
 *
 * The panel now loads a missing file by itself, so "is it missing, and may it
 * be loaded without anyone asking?" decides what gets WRITTEN. What this file
 * pins (src/lib/starterSyllabus.js and src/lib/syllabusKey.js, executed):
 *
 *   1. THE KEY — a file is matched to its exam the way the database matches
 *      it. The SQL function is held to this same module by
 *      question-topics-db.test.mjs; a fixed table is repeated here so the
 *      check runs without PGlite too.
 *   2. LOADED — only when the exam's entry holds entries a starter load made.
 *   3. LOADED BY ITSELF — an entry the tagger or an admin made with nothing
 *      from a starter in it, and an exam category that has no entry yet.
 *   4. NEVER BY ITSELF — a pruned exam keeps its gaps; an exam nobody uses is
 *      neither created nor refilled; a renamed or merged exam is never loaded
 *      into whatever its name now leads to.
 *   5. THE COST — one count per exam whose entry does not answer by itself;
 *      every exam's tree only when a category has no entry at all, and then
 *      remembered.
 *   6. STILL TRUE? — the re-check made right before an automatic load.
 */

import { readdirSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

import { readStarterStanding, sameDestination, starterSummary, stillStands } from "../lib/starterSyllabus.js";
import { syllabusKey } from "../lib/syllabusKey.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e.message}`);
    failed++;
    failures.push({ name, error: e.message });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

function eq(actual, expected, message) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message || "Mismatch"}: expected ${b}, got ${a}`);
}

// ─── Fixtures ───────────────────────────────────────────────────────────────
const file = (exam) => ({ exam, subjects: [], counts: { subjects: 3, chapters: 50, topics: 214 } });
const root = (id, name, origin, topics = 0, extra = {}) => ({
  id, name, origin, review_status: "approved",
  subjects: topics ? 1 : 0, chapters: topics ? 1 : 0, topics, pending: 0, questions: 0, ...extra,
});
const alias = (name, parent_id = null) => ({ id: `a-${name}`, parent_id, name, node_id: "x" });
/**
 * A fake database: `starter` says how many starter entries each exam holds,
 * `trees` what admin_syllabus_tree returns. Records what was asked.
 */
function db({ starter = {}, trees = {}, categories = [], elsewhere = new Map() } = {}) {
  const counted = [];
  const swept = [];
  return {
    counted,
    swept,
    elsewhere,
    reads: {
      countStarter: async (id) => { counted.push(id); return starter[id] ?? 0; },
      fetchTree: async (id) => { swept.push(id); return trees[id] ?? { nodes: [], aliases: [] }; },
      categories,
      elsewhere,
    },
  };
}
const standing = (rows) => rows.map((r) => [r.seed.exam, r.status === "missing" ? `missing:${r.reason}` : r.status, r.root?.id ?? null]);
const loadedByItself = (rows) => rows.filter((r) => r.status === "missing" && r.auto).map((r) => r.seed.exam);

console.log("\nstarter-syllabus-standing.test.mjs");

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[1] The key a file is matched by");

await test("the fixed table — the same names the SQL function is held to", () => {
  const TABLE = [
    ["JEE Main", "jee main"],
    ["JEE Mains", "jee main"],
    ["SSC MTS", "mts ssc"],
    ["Laws of Motion", "law motion"],
    ["Time, Speed and Distance", "distanc speed tim"],
    ["Speed, Time & Distance", "distanc speed tim"],
    ["Vitamin A", "a vitamin"],
    ["Newton's Laws of Motion", "law motion newton"],
    ["Newton’s Laws", "law newton"],
    ["A.C. Circuits", "ac circuit"],
    ["Matrices & Determinants", "determinant matrix"],
    ["Maths", "mathematic"],
    ["Physics", "physic"],
    ["The Solid State", "solid stat"],
    ["An Apple a Day", "appl day"],
    ["Others", "other"],
    ["The", ""],
    ["", ""],
    ["गति के नियम", ""],
    ["İstanbul Kelvin", "i kelvin stanbul"],
  ];
  const wrong = TABLE.filter(([name, key]) => syllabusKey(name) !== key).map(([name, key]) => `"${name}" -> "${syllabusKey(name)}", expected "${key}"`);
  assert(wrong.length === 0, wrong.join("; "));
  eq([syllabusKey(null), syllabusKey(undefined)], ["", ""], "nothing has the empty key");
});

await test("every bundled starter file names an exam with a key of its own", () => {
  const dir = resolve(ROOT, "src/data/syllabusSeed");
  const exams = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(resolve(dir, f), "utf8")).exam);
  assert(exams.length > 0, "no starter files found");
  const keys = exams.map(syllabusKey);
  assert(keys.every(Boolean), `a file's exam has no key: ${exams.filter((e) => !syllabusKey(e)).join(", ")}`);
  eq(new Set(keys).size, keys.length, "two files would load into the same exam");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] Loaded: the exam's entry holds entries a starter load made");

await test("an exam whose entry holds starter entries is loaded, whoever made the entry", async () => {
  for (const origin of ["seed", "system", "admin"]) {
    const d = db({ starter: { "r-cat": 264 } });
    const rows = await readStarterStanding([file("CAT")], [root("r-cat", "CAT", origin, 270)], d.reads);
    eq(standing(rows), [["CAT", "loaded", "r-cat"]], `entry made by '${origin}'`);
    eq(d.counted, ["r-cat"], "one count, no tree");
    eq(d.swept, []);
  }
});

await test("a differently spelled entry with the same key is the file's own exam", async () => {
  const d = db({ starter: { "r-jee": 429 } });
  eq(standing(await readStarterStanding([file("JEE Main")], [root("r-jee", "JEE Mains", "seed", 429)], d.reads)), [["JEE Main", "loaded", "r-jee"]]);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] Loaded by itself: the name is there, the file is not");

await test("the tagger's empty entry is missing and loaded by itself — the case the tick used to get wrong — with nothing counted", async () => {
  const d = db();
  const rows = await readStarterStanding([file("CAT")], [root("r-cat", "CAT", "system", 0)], d.reads);
  eq(standing(rows), [["CAT", "missing:unloaded", "r-cat"]]);
  eq(loadedByItself(rows), ["CAT"]);
  eq([d.counted, d.swept], [[], []], "an empty entry has nothing to count");
});

await test("an entry the AI filled is missing however many topics it has", async () => {
  const d = db({ starter: { "r-cat": 0 } });
  const rows = await readStarterStanding([file("CAT")], [root("r-cat", "CAT", "system", 250)], d.reads);
  eq(standing(rows), [["CAT", "missing:unloaded", "r-cat"]], "250 topics, none from a starter file");
  eq(loadedByItself(rows), ["CAT"]);
  eq(d.counted, ["r-cat"], "decided by the count, not by the number of topics");
});

await test("an exam added by hand counts the same way as one the tagger made", async () => {
  const d = db();
  const rows = await readStarterStanding([file("CAT")], [root("r-cat", "CAT", "admin", 3)], d.reads);
  eq([standing(rows), loadedByItself(rows)], [[["CAT", "missing:unloaded", "r-cat"]], ["CAT"]]);
});

await test("an exam category with no entry yet is loaded before its first paper arrives", async () => {
  const d = db({ categories: ["JEE Main", "comedk"] });
  const rows = await readStarterStanding([file("COMEDK")], [root("r-jee", "JEE Main", "seed", 429)], d.reads);
  eq(standing(rows), [["COMEDK", "missing:new", null]], "the category is matched by key, not by spelling");
  eq(loadedByItself(rows), ["COMEDK"]);
  eq(d.swept, ["r-jee"], "after checking that the name is not a retired spelling of another exam");
});

await test("a new database with its categories: every category's file is loaded by itself, and nothing is read to decide", async () => {
  const d = db({ categories: ["CAT", "XAT"] });
  const rows = await readStarterStanding([file("CAT"), file("XAT"), file("UPSC")], [], d.reads);
  eq(standing(rows), [["CAT", "missing:new", null], ["XAT", "missing:new", null], ["UPSC", "missing:unused", null]]);
  eq(loadedByItself(rows), ["CAT", "XAT"], "UPSC is no category here: left for the button");
  eq([d.counted, d.swept], [[], []]);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] Never by itself: deletions, unused exams, renamed and merged exams");

await test("an exam the admin pruned keeps its gaps: one starter entry left is enough to leave it alone", async () => {
  const d = db({ categories: ["UPSC"], starter: { "r-upsc": 1 } });
  const rows = await readStarterStanding([file("UPSC")], [root("r-upsc", "UPSC", "seed", 1)], d.reads);
  eq(standing(rows), [["UPSC", "loaded", "r-upsc"]], "735 entries in the file, 1 left in the database");
  eq(loadedByItself(rows), [], "the 734 deleted ones are not put back");
});

await test("pruned down to a subject and a chapter with no topic left, it is still counted — and still left alone", async () => {
  // "Holds anything at all" is subjects OR chapters OR topics: an exam with no topic is not an empty exam.
  const d = db({ categories: ["UPSC"], starter: { "r-upsc": 2 } });
  const rows = await readStarterStanding([file("UPSC")], [root("r-upsc", "UPSC", "seed", 0, { subjects: 1, chapters: 1 })], d.reads);
  eq(standing(rows), [["UPSC", "loaded", "r-upsc"]], "two starter entries are left");
  eq(d.counted, ["r-upsc"], "found by the count");
  eq(loadedByItself(rows), [], "so the rest is not put back");
});

await test("what a load put under an exam no category uses, and someone deleted, stays deleted", async () => {
  const emptied = db({ categories: ["CAT"] });
  let rows = await readStarterStanding([file("UPSC")], [root("r-upsc", "UPSC", "seed", 0)], emptied.reads);
  eq(standing(rows), [["UPSC", "missing:deleted", "r-upsc"]], "every entry under it deleted");
  eq(loadedByItself(rows), [], "not put back");

  const gutted = db({ categories: ["CAT"], starter: { "r-upsc": 0 } });
  rows = await readStarterStanding([file("UPSC")], [root("r-upsc", "UPSC", "seed", 12)], gutted.reads);
  eq(standing(rows), [["UPSC", "missing:deleted", "r-upsc"]], "its starter entries deleted, the AI's left");
  eq(loadedByItself(rows), []);
});

await test("an exam CATEGORY's list, though, is loaded again once the exam holds none of it", async () => {
  const d = db({ categories: ["upsc"] });
  const rows = await readStarterStanding([file("UPSC")], [root("r-upsc", "UPSC", "seed", 0)], d.reads);
  eq(standing(rows), [["UPSC", "missing:unloaded", "r-upsc"]], "papers of that category would need it");
  eq(loadedByItself(rows), ["UPSC"]);
});

await test("a deleted exam that no category uses is not created again", async () => {
  const d = db({ categories: ["CAT"] });
  const rows = await readStarterStanding([file("UPSC")], [root("r-cat", "CAT", "seed", 214)], d.reads);
  eq(standing(rows), [["UPSC", "missing:unused", null]]);
  eq(loadedByItself(rows), []);
  eq([d.counted, d.swept], [[], []], "and nothing is read to find that out");
});

await test("when the categories could not be read, no exam is created — and the row does not claim there is no such category", async () => {
  const d = db({ categories: null });
  const rows = await readStarterStanding([file("CAT")], [], d.reads);
  eq([standing(rows), loadedByItself(rows)], [[["CAT", "missing:unknown", null]], []]);
});

await test("before a load the admin pressed, every name is looked up — a merged exam no category vouches for is found too", async () => {
  // Opening the panel does not read a tree for a name nobody uses; a button that would load it does.
  const trees = { "r-cgl": { nodes: [], aliases: [alias("SSC")] } };
  const d = db({ categories: ["SSC CGL"], starter: { "r-cgl": 600 }, trees });
  const roots = [root("r-cgl", "SSC CGL", "system", 610)];
  const seeds = [file("SSC"), file("UPSC")];

  let rows = await readStarterStanding(seeds, roots, d.reads);
  eq(standing(rows), [["SSC", "missing:unused", null], ["UPSC", "missing:unused", null]], "at the opening check both read as unused");
  eq(d.swept, [], "and no tree is read");

  rows = await readStarterStanding(seeds, roots, { ...d.reads, everyName: true });
  eq(standing(rows), [["SSC", "elsewhere", "r-cgl"], ["UPSC", "missing:unused", null]], "SSC was merged into SSC CGL; UPSC really is nowhere");
  eq(d.swept, ["r-cgl"], "one look at the trees serves both");
  eq(loadedByItself(rows), [], "neither is loaded by itself");

  rows = await readStarterStanding(seeds, roots, d.reads);
  eq(standing(rows), [["SSC", "elsewhere", "r-cgl"], ["UPSC", "missing:unused", null]], "what was found is honoured afterwards");
  eq(d.swept, ["r-cgl"], "without reading the trees again");
});

await test("an exam merged into another is filed under it — not missing, not loaded by itself — and that is remembered", async () => {
  const d = db({ categories: ["CAT", "XAT"], starter: { "r-xat": 341 }, trees: { "r-xat": { nodes: [], aliases: [alias("CAT")] } } });
  const roots = [root("r-xat", "XAT", "seed", 341)];
  let rows = await readStarterStanding([file("CAT"), file("XAT")], roots, d.reads);
  eq(standing(rows), [["CAT", "elsewhere", "r-xat"], ["XAT", "loaded", "r-xat"]]);
  eq(loadedByItself(rows), [], "loading CAT would pour its syllabus into XAT's");
  eq(starterSummary(rows), { files: 2, loaded: 1, due: 0, idle: 0, unsure: 0, elsewhere: 1 }, "counted as filed elsewhere — not as loaded, and not as something still to do");
  eq(d.swept, ["r-xat"], "found by reading the trees once");
  eq([...d.elsewhere], [[syllabusKey("CAT"), "r-xat"]], "and kept");

  rows = await readStarterStanding([file("CAT"), file("XAT")], roots, d.reads);
  eq(standing(rows), [["CAT", "elsewhere", "r-xat"], ["XAT", "loaded", "r-xat"]]);
  eq(d.swept, ["r-xat"], "so the trees are not read again on the next check");
});

await test("what was remembered is dropped when the exam it pointed at is gone", async () => {
  const d = db({ categories: ["CAT"], elsewhere: new Map([[syllabusKey("CAT"), "r-gone"]]) });
  const rows = await readStarterStanding([file("CAT")], [root("r-gate", "GATE", "seed", 1125)], d.reads);
  eq(standing(rows), [["CAT", "missing:new", null]], "the trees were read afresh, and nothing leads anywhere now");
  eq(d.swept, ["r-gate"]);
  eq([...d.elsewhere], []);
});

await test("a retired spelling is matched by key; one of a chapter is not an exam's", async () => {
  const d = db({
    categories: ["SSC MTS", "CAT"],
    trees: {
      "r-new": { nodes: [], aliases: [alias("The S.S.C. MTS")] },
      "r-xat": { nodes: [], aliases: [alias("CAT", "c-1")] },
    },
  });
  const roots = [root("r-new", "Multi Tasking Staff", "system", 0), root("r-xat", "XAT", "seed", 341)];
  const rows = await readStarterStanding([file("SSC MTS"), file("CAT")], roots, d.reads);
  eq(standing(rows), [["SSC MTS", "elsewhere", "r-new"], ["CAT", "missing:new", null]]);
  eq(d.swept, ["r-new", "r-xat"], "one sweep serves both files");
});

await test("a tree answer with no lists in it reads as empty, not as a crash", async () => {
  const d = db({ categories: ["CAT"] });
  d.reads.fetchTree = async () => ({});
  eq(standing(await readStarterStanding([file("CAT")], [root("r-xat", "XAT", "seed", 341)], d.reads)), [["CAT", "missing:new", null]]);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] Shape and failure");

await test("the counts are asked for together, not one after another", async () => {
  let inFlight = 0;
  let most = 0;
  const d = db();
  d.reads.countStarter = async () => {
    inFlight += 1;
    most = Math.max(most, inFlight);
    await new Promise((r) => setTimeout(r, 20));
    inFlight -= 1;
    return 5;
  };
  const exams = ["CAT", "XAT", "GATE", "UPSC"];
  const rows = await readStarterStanding(exams.map(file), exams.map((e) => root(`r-${e}`, e, "system", 9)), d.reads);
  eq(rows.map((r) => r.status), ["loaded", "loaded", "loaded", "loaded"]);
  eq(most, 4, "four exams, four counts in flight at once");
});

await test("rows come back in the files' order, each with its file; the summary counts what is due", async () => {
  const d = db({ categories: ["XAT"], starter: { "r-gate": 1457 } });
  const seeds = [file("XAT"), file("CAT"), file("GATE"), file("UPSC"), file("NEET")];
  const roots = [root("r-gate", "GATE", "seed", 1125), root("r-cat", "CAT", "system", 0), root("r-upsc", "UPSC", "seed", 0)];
  const rows = await readStarterStanding(seeds, roots, d.reads);
  eq(rows.map((r) => r.seed), seeds, "the same objects, in order");
  eq(standing(rows), [["XAT", "missing:new", null], ["CAT", "missing:unloaded", "r-cat"], ["GATE", "loaded", "r-gate"], ["UPSC", "missing:deleted", "r-upsc"], ["NEET", "missing:unused", null]]);
  eq(starterSummary(rows), { files: 5, loaded: 1, due: 2, idle: 2, unsure: 0, elsewhere: 0 });
  eq(starterSummary([]), { files: 0, loaded: 0, due: 0, idle: 0, unsure: 0, elsewhere: 0 });
});

await test("with the categories unreadable, what cannot be judged is counted as unsure — never as left alone on purpose", async () => {
  const d = db({ categories: null });
  const roots = [root("r-upsc", "UPSC", "seed", 0), root("r-cat", "CAT", "system", 0)];
  const rows = await readStarterStanding([file("UPSC"), file("CAT"), file("XAT")], roots, d.reads);
  eq(standing(rows), [["UPSC", "missing:unknown", "r-upsc"], ["CAT", "missing:unloaded", "r-cat"], ["XAT", "missing:unknown", null]], "an emptied load-made exam and a name with no entry both hang on the categories; the tagger's exam does not");
  eq(loadedByItself(rows), ["CAT"]);
  eq(starterSummary(rows), { files: 3, loaded: 0, due: 1, idle: 0, unsure: 2, elsewhere: 0 });
});

await test("a name that has an entry of its own again is no longer remembered as filed elsewhere", async () => {
  const d = db({ categories: ["CAT"], starter: { "r-cat": 214 }, elsewhere: new Map([[syllabusKey("CAT"), "r-xat"]]) });
  const roots = [root("r-xat", "XAT", "seed", 341), root("r-cat", "CAT", "admin", 214)];
  eq(standing(await readStarterStanding([file("CAT")], roots, d.reads)), [["CAT", "loaded", "r-cat"]], "added again by hand, and loaded");
  eq([...d.elsewhere], [], "the retired spelling is gone with the re-adding: forgotten, so a later delete is judged afresh");
});

await test("asked afresh, nothing remembered is trusted: the trees decide, and correct what was remembered", async () => {
  // Remembered: CAT leads to XAT. Since then CAT was added again and deleted — no entry, no retired spelling.
  const d = db({ categories: ["CAT"], elsewhere: new Map([[syllabusKey("CAT"), "r-xat"]]) });
  const roots = [root("r-xat", "XAT", "seed", 341)];
  eq(standing(await readStarterStanding([file("CAT")], roots, d.reads)), [["CAT", "elsewhere", "r-xat"]], "the remembered verdict still stops an automatic load");
  eq(d.swept, [], "and costs no read");
  eq(standing(await readStarterStanding([file("CAT")], roots, { ...d.reads, afresh: true })), [["CAT", "missing:new", null]], "a pressed load is aimed by what the trees say now");
  eq(d.swept, ["r-xat"]);
  eq([...d.elsewhere], [], "and the stale memory is dropped");
});

await test("sameDestination: a pressed load goes ahead only if the file would still go where its row said", async () => {
  const xat = root("r-xat", "XAT", "seed", 341);
  const cat = root("r-cat", "CAT", "seed", 214);
  const seed = file("CAT");
  const loaded = { seed, root: cat, status: "loaded" };
  assert(sameDestination(loaded, { seed, root: cat, status: "missing", reason: "unloaded", auto: true }), "same exam, pruned to nothing meanwhile: Load again still means that exam");
  assert(!sameDestination(loaded, { seed, root: xat, status: "elsewhere" }), "merged into XAT since the row was read");
  assert(!sameDestination(loaded, { seed, root: { ...cat, name: "Common Admission Test" }, status: "elsewhere" }), "renamed since: the same entry under another name — the row says so before anything is loaded into it");
  assert(!sameDestination(loaded, { seed, root: root("r-cat-2", "CAT", "admin", 0), status: "missing", reason: "unloaded", auto: true }), "deleted and added again: another entry");
  assert(!sameDestination(loaded, { seed, root: null, status: "missing", reason: "unused", auto: false }), "deleted: a load would now create an exam");
  const filed = { seed, root: xat, status: "elsewhere" };
  assert(sameDestination(filed, { seed, root: xat, status: "elsewhere" }), "still filed where the row said");
  assert(!sameDestination(filed, { seed, root: null, status: "missing", reason: "new", auto: true }), "the retired spelling is gone: a load would create CAT, not fill XAT");
  const none = { seed, root: null, status: "missing", reason: "unused", auto: false };
  assert(sameDestination(none, { seed, root: null, status: "missing", reason: "new", auto: true }), "still no entry anywhere");
  assert(!sameDestination(none, { seed, root: xat, status: "elsewhere" }), "the name turns out to lead to XAT");
});

await test("a count or a tree that cannot be read fails the whole answer — 'missing' is never a guess", async () => {
  const failing = async () => { throw new Error("network down"); };
  const tryIt = async (roots, reads) => {
    try {
      await readStarterStanding([file("CAT")], roots, reads);
      return "no error";
    } catch (e) {
      return e.message;
    }
  };
  const a = db();
  a.reads.countStarter = failing;
  eq(await tryIt([root("r-cat", "CAT", "system", 12)], a.reads), "network down", "the count");
  const b = db({ categories: ["CAT"] });
  b.reads.fetchTree = failing;
  eq(await tryIt([root("r-xat", "XAT", "seed", 341)], b.reads), "network down", "the trees");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] Still true? — asked right before an automatic load");

await test("an exam renamed, merged away or deleted since the check no longer stands; one that appeared does not either", async () => {
  const unloaded = { seed: file("SSC"), root: root("r-ssc", "SSC", "system", 40), status: "missing", reason: "unloaded", auto: true };
  assert(stillStands(unloaded, [root("r-ssc", "SSC", "system", 40)]), "unchanged");
  assert(stillStands(unloaded, [root("r-ssc", "S.S.C.", "system", 40)]), "respelled under the same key: still the same exam");
  assert(!stillStands(unloaded, [root("r-mts", "SSC MTS", "system", 9)]), "merged into SSC MTS: 'SSC' now leads there");
  assert(!stillStands(unloaded, [root("r-ssc", "Staff Selection", "system", 40)]), "renamed to another key");
  assert(!stillStands(unloaded, [root("r-other", "SSC", "admin", 0)]), "deleted and added again: another entry");
  assert(!stillStands(unloaded, []), "deleted");

  const fresh = { seed: file("COMEDK"), root: null, status: "missing", reason: "new", auto: true };
  assert(stillStands(fresh, [root("r-jee", "JEE Main", "seed", 429)]), "still no entry");
  assert(!stillStands(fresh, [root("r-c", "COMEDK", "system", 0)]), "the tagger made one meanwhile: judge it again next time");

  // A file filed under another exam, loaded there by its own button.
  const filed = { seed: file("CAT"), root: root("r-xat", "XAT", "seed", 341), status: "elsewhere" };
  assert(stillStands(filed, [root("r-xat", "XAT", "seed", 341)]), "CAT still has no entry of its own, and XAT is still there");
  assert(!stillStands(filed, [root("r-xat", "XAT", "seed", 341), root("r-cat", "CAT", "admin", 0)]), "CAT was added again: its name no longer leads to XAT");
  assert(!stillStands(filed, [root("r-gate", "GATE", "seed", 1125)]), "XAT is gone");
});

console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
