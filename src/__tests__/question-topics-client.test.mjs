/**
 * QUESTION TOPICS, CREATOR SIDE: THE CHIP SAYS ONLY WHAT IS KNOWN
 *
 * Run with: node src/__tests__/question-topics-client.test.mjs
 *
 * Every question is tagged with a syllabus topic by a background worker, some
 * time after it is saved; a creator the admin has granted sees the result as a
 * chip on each question row of the Edit Exam page and may change it from the
 * existing list. The columns, the functions and the grant all arrive by
 * hand-pasted migration (20261129000000_question_topics.sql), so the editor
 * has to be exactly what it was until that happens — and honest afterwards
 * about a tag that has not landed yet.
 *
 * What this file pins:
 *
 *   1. THE INDEX AND ITS SEARCH (lib/questionTopicTree.js, executed) — tree
 *      order, numeric-aware sorting, every-word matching, topic-name matches
 *      first, a hard cap on results, and no throw on garbage.
 *   2. "HAS CONTENT" IS THE SERVER'S RULE — the same table the SQL's claim
 *      step implements: stripped text, OR image_url, OR image_urls, OR <img.
 *   3. EVERY BRANCH OF THE CHIP'S STATE — above all that a row with NO
 *      `topic_id` key is "unknown" (a database without the migration), never
 *      "untagged", and that a topic id the tree cannot place is not a tag yet.
 *   4. THE POLL'S CLOCK — 20 s, 60 s after ten minutes, stop after twenty
 *      quiet minutes; and the list key that decides when it starts over.
 *   5. THE WIRING, as source text — the lib never toasts and never probes the
 *      profile, the hook never touches the page's `setQuestions` and only
 *      polls a visible tab, the picker is usable from the admin console, and
 *      the Edit Exam page gained exactly an import pair, one hook call above
 *      its early return and one chip — with every constraint other tests pin
 *      on that file still true.
 *
 * The chip and picker are DRIVEN (jsdom) in question-topic-chip.test.mjs.
 */

import { existsSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

import {
  TOPIC_POLL_TIMING,
  buildTopicIndex,
  effectiveTopic,
  friendlyTopicError,
  isTopicBackendMissing,
  nextTopicPollDelay,
  normalizeSetTopicResult,
  normalizeTopicContext,
  questionHasContent,
  sameTopicContext,
  searchTopics,
  topicErrorCode,
  topicListKey,
  topicPath,
  topicSourceOf,
  topicStateOf,
} from "../lib/questionTopicTree.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");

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

const has = (text, needle, msg) => {
  if (!text.includes(needle)) throw new Error(msg ?? `missing: ${needle}`);
};
const lacks = (text, needle, msg) => {
  if (text.includes(needle)) throw new Error(msg ?? `must not contain: ${needle}`);
};
const count = (src, needle) => src.split(needle).length - 1;

// Sources are CRLF or LF per file on this checkout; normalise once on read.
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

// ─── Fixture ────────────────────────────────────────────────────────────────
// Deliberately out of order, the way a flat `nodes` array may arrive.
const NODES = [
  { id: "t-wet", parent_id: "c-work", level: 4, name: "Work-Energy Theorem" },
  { id: "s-phy", parent_id: "root", level: 2, name: "Physics" },
  { id: "c-work", parent_id: "s-phy", level: 3, name: "Work, Energy and Power" },
  { id: "c-laws", parent_id: "s-phy", level: 3, name: "Laws of Motion" },
  { id: "t-newton", parent_id: "c-laws", level: 4, name: "Newton's Laws of Motion" },
  { id: "t-friction", parent_id: "c-laws", level: 4, name: "Friction" },
  { id: "s-chem", parent_id: "root", level: 2, name: "Chemistry" },
  { id: "c-10", parent_id: "s-chem", level: 3, name: "Chapter 10" },
  { id: "c-2", parent_id: "s-chem", level: 3, name: "Chapter 2" },
  { id: "t-intro-10", parent_id: "c-10", level: 4, name: "Introduction" },
  { id: "t-intro-2", parent_id: "c-2", level: 4, name: "Introduction" },
  { id: "t-motion", parent_id: "c-2", level: 4, name: "Motion" },
  { id: "t-motion-mol", parent_id: "c-2", level: 4, name: "Motion of Molecules" },
];
const INDEX = buildTopicIndex(NODES);
const names = (list) => list.map((n) => n.name);
const topicIds = (paths) => paths.map((p) => p.topic.id);

/** ~2,000 topics: 4 subjects × 25 chapters × 20 topics. */
function bigNodes() {
  const nodes = [];
  for (let s = 1; s <= 4; s++) {
    nodes.push({ id: `S${s}`, parent_id: "root", level: 2, name: `Subject ${s}` });
    for (let c = 1; c <= 25; c++) {
      nodes.push({ id: `S${s}C${c}`, parent_id: `S${s}`, level: 3, name: `Chapter ${c}` });
      for (let t = 1; t <= 20; t++) {
        nodes.push({ id: `S${s}C${c}T${t}`, parent_id: `S${s}C${c}`, level: 4, name: `Topic ${s}-${c}-${t}` });
      }
    }
  }
  return nodes;
}

console.log("\nQUESTION TOPICS, CREATOR SIDE: THE CHIP SAYS ONLY WHAT IS KNOWN\n");

// ════════════════════════════════════════════════════════════════════════════
console.log("1. The index");

test("subjects are the level-2 nodes, sorted by name", () => {
  eq(names(INDEX.subjects), ["Chemistry", "Physics"]);
  assert(INDEX.byId instanceof Map && INDEX.children instanceof Map, "byId and children must be Maps");
  eq(INDEX.byId.size, NODES.length, "every node must be reachable by id");
});

test("children are sorted by name, numbers as numbers (Chapter 2 before Chapter 10)", () => {
  eq(names(INDEX.children.get("s-chem")), ["Chapter 2", "Chapter 10"]);
  eq(names(INDEX.children.get("s-phy")), ["Laws of Motion", "Work, Energy and Power"]);
  eq(names(INDEX.children.get("c-laws")), ["Friction", "Newton's Laws of Motion"]);
  eq(names(INDEX.children.get("root")), ["Chemistry", "Physics"], "the root's children are the subjects");
});

test("anything that is not a list of nodes gives an empty index, never a throw", () => {
  for (const junk of [null, undefined, "nodes", 7, {}, [null, 5, "x", {}, { id: "" }, { id: null }]]) {
    const idx = buildTopicIndex(junk);
    eq(idx.byId.size, 0, `${JSON.stringify(junk)} must index to nothing`);
    eq(idx.subjects.length, 0);
    eq(searchTopics(idx, "anything"), []);
    eq(topicPath(idx, "x"), null);
  }
});

test("a repeated id keeps its first row; ids are strings whatever came in", () => {
  const idx = buildTopicIndex([
    { id: 1, parent_id: null, level: 2, name: "First" },
    { id: 1, parent_id: null, level: 2, name: "Second" },
    { id: 2, parent_id: 1, level: 3, name: "Ch" },
    { id: 3, parent_id: 2, level: 4, name: "Tp" },
  ]);
  eq(names(idx.subjects), ["First"]);
  eq(topicPath(idx, 3).subject.name, "First", "a numeric id must resolve like its string form");
  eq(topicPath(idx, "3").topic.id, "3");
});

test("extra fields on a node survive (the admin tree carries review_status)", () => {
  const idx = buildTopicIndex([{ id: "s", parent_id: "r", level: 2, name: "S", review_status: "pending" }]);
  eq(idx.byId.get("s").review_status, "pending");
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n2. Paths");

test("a topic resolves to its subject, chapter and topic", () => {
  const path = topicPath(INDEX, "t-friction");
  eq([path.subject.name, path.chapter.name, path.topic.name], ["Physics", "Laws of Motion", "Friction"]);
});

test("only a placeable level-4 node has a path", () => {
  for (const id of ["c-laws", "s-phy", "root", "nope", "", null, undefined]) {
    eq(topicPath(INDEX, id), null, `${JSON.stringify(id)} is not a topic`);
  }
  eq(topicPath(null, "t-friction"), null, "no index, no path");
  // A topic whose chapter is missing, and one hung directly under a subject.
  const broken = buildTopicIndex([
    { id: "s", parent_id: "r", level: 2, name: "S" },
    { id: "t-orphan", parent_id: "c-gone", level: 4, name: "Orphan" },
    { id: "t-skip", parent_id: "s", level: 4, name: "Skipped a level" },
  ]);
  eq(topicPath(broken, "t-orphan"), null, "an orphan must not render as a tag");
  eq(topicPath(broken, "t-skip"), null, "a topic under a subject is not Subject > Chapter > Topic");
  eq(searchTopics(broken, "orphan"), [], "and search must not offer what cannot be placed");
});

test("repeat calls return the same object (React compares it by reference)", () => {
  assert(topicPath(INDEX, "t-wet") === topicPath(INDEX, "t-wet"), "the path must be cached per index");
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n3. Search");

test("case-insensitive, and blank matches nothing", () => {
  eq(topicIds(searchTopics(INDEX, "FRICTION")), ["t-friction"]);
  for (const blank of ["", "   ", null, undefined]) eq(searchTopics(INDEX, blank), [], "a blank query shows the tree, not results");
});

test("every word must occur somewhere in topic + chapter + subject", () => {
  eq(topicIds(searchTopics(INDEX, "friction physics")), ["t-friction"], "a word may be found in the subject");
  eq(topicIds(searchTopics(INDEX, "friction chemistry")), [], "one word missing means no match");
  eq(topicIds(searchTopics(INDEX, "  intro   chapter 10 ")), ["t-intro-10"], "extra spaces must not matter");
});

test("apostrophes and dots do not stop a natural query", () => {
  eq(topicIds(searchTopics(INDEX, "newtons laws")), ["t-newton"], "Newton's ~ newtons");
  eq(topicIds(searchTopics(INDEX, "newton's")), ["t-newton"], "the typed apostrophe still works");
  const extra = buildTopicIndex([
    { id: "s", parent_id: "root", level: 2, name: "Physics" },
    { id: "c", parent_id: "s", level: 3, name: "Electricity" },
    { id: "t-ac", parent_id: "c", level: 4, name: "A.C. Circuits" },
    { id: "t-p", parent_id: "c", level: 4, name: "p-Block Elements" },
  ]);
  eq(topicIds(searchTopics(extra, "ac circuits")), ["t-ac"]);
  eq(topicIds(searchTopics(extra, "p-block")), ["t-p"]);
});

test("the same topic name in two chapters comes back twice, in tree order", () => {
  const found = searchTopics(INDEX, "introduction");
  eq(topicIds(found), ["t-intro-2", "t-intro-10"]);
  eq(found.map((p) => p.chapter.name), ["Chapter 2", "Chapter 10"], "the chapter is what tells them apart");
});

test("topic-name matches rank first: exact, then starts-with, then contains, then chapter/subject only", () => {
  eq(topicIds(searchTopics(INDEX, "motion")), ["t-motion", "t-motion-mol", "t-newton", "t-friction"]);
  eq(topicIds(searchTopics(INDEX, "laws")), ["t-newton", "t-friction"], "Friction matches only through its chapter");
});

test("never more than the limit — 50 by default — over a 2,000-topic syllabus", () => {
  const big = buildTopicIndex(bigNodes());
  eq(big.byId.size, 4 + 100 + 2000);
  eq(searchTopics(big, "topic").length, 50, "the default cap is 50");
  eq(searchTopics(big, "topic", 7).length, 7);
  eq(searchTopics(big, "topic", 0).length, 50, "a nonsense limit falls back to the default");
  eq(topicIds(searchTopics(big, "topic 3-12-7")), ["S3C12T7"]);
  eq(topicIds(searchTopics(big, "subject 2 chapter 25 topic 2-25-20")), ["S2C25T20"]);
});

test("a keystroke over 2,000 topics is cheap (500 searches well inside a second)", () => {
  const big = buildTopicIndex(bigNodes());
  searchTopics(big, "warm up");
  const t0 = Date.now();
  for (let i = 0; i < 500; i++) searchTopics(big, i % 2 ? "topic 4-2" : "chapter 19 subject");
  const ms = Date.now() - t0;
  assert(ms < 1500, `500 searches took ${ms} ms — the picker would stutter while typing`);
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n4. \"Has content\" is the server's rule");

test("text counts only once tags and &nbsp; are stripped", () => {
  const cases = [
    ["What is friction?", true],
    ["<p>What is <b>friction</b>?</p>", true],
    ["$x^2 + y^2$", true],
    ["&amp;", true],
    ["", false],
    ["   \n\t ", false],
    ["<p></p>", false],
    ["<p><br></p>", false],
    ["<p>&nbsp;</p>", false],
    ["&nbsp; &NBSP;&nbsp;", false],
    ["<div><span> &nbsp; </span></div>", false],
  ];
  for (const [text, expected] of cases) {
    eq(questionHasContent({ id: "q", text }), expected, `text ${JSON.stringify(text)}`);
  }
});

test("an image is content: image_url, image_urls, or an <img> in the text", () => {
  eq(questionHasContent({ text: "", image_url: "https://x/a.png" }), true);
  eq(questionHasContent({ text: "", image_urls: ["https://x/a.png"] }), true);
  eq(questionHasContent({ text: '<p><img src="https://x/a.png"></p>' }), true);
  eq(questionHasContent({ text: "", image_url: "", image_urls: [] }), false, "empty holders are not images");
  eq(questionHasContent({ text: null, image_url: null, image_urls: null }), false);
});

test("byte-for-byte the SQL rule: '<img' is case-sensitive, invisible spaces are blank", () => {
  // question_has_topic_content uses position('<img' IN text) and translates
  // chr(160) / chr(8203) / chr(65279) to spaces before trimming.
  eq(questionHasContent({ text: '<IMG src="x.png">' }), false, "position('<img') does not match <IMG");
  eq(questionHasContent({ text: "<p>​</p>" }), false, "a zero-width space from a paste is blank");
  eq(questionHasContent({ text: "​﻿ " }), false, "plain invisible characters are blank too");
  eq(questionHasContent({ text: "​F = ma" }), true);
});

test("a blank twin placeholder has nothing to classify, and garbage is not content", () => {
  // createTwinPlaceholders: text "", blank options, no image.
  eq(questionHasContent({ id: "twin", text: "", options: ["", "", "", ""], correct_answer: 1 }), false);
  for (const junk of [null, undefined, 3, "text", {}]) eq(questionHasContent(junk), false);
});

test("the migration, when it is on disk, builds the rule from the same ingredients", () => {
  const file = resolve(ROOT, "supabase/migrations/20261129000000_question_topics.sql");
  if (!existsSync(file)) {
    console.log("     ⏭  migration not on disk yet — cross-check skipped");
    return;
  }
  const sql = readFileSync(file, "utf8");
  has(sql, "&nbsp;", "the SQL must strip &nbsp; too, or the two sides disagree on blank rows");
  has(sql, "<img", "the SQL must count an inline <img> as content");
  has(sql, "image_urls", "the SQL must count image_urls as content");
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n5. What the chip says");

const ctx = (extra = {}) => ({ overlay: new Map(), index: INDEX, stuck: new Set(), gaveUp: false, ...extra });
const Q_TEXT = "A block rests on a rough plane.";

test("no topic_id KEY is 'unknown' — a database without the migration renders nothing", () => {
  eq(topicStateOf({ id: "q1", text: Q_TEXT }, ctx()), "unknown");
  eq(topicStateOf({ id: "q1", text: Q_TEXT, topic_source: "ai" }, ctx()), "unknown", "topic_source alone proves nothing");
  for (const junk of [null, undefined, "q1", 4]) eq(topicStateOf(junk, ctx()), "unknown");
  // …and never because the VALUE is null: the key is there, so the column is.
  eq(topicStateOf({ id: "q1", text: Q_TEXT, topic_id: null }, ctx()), "pending");
  eq(topicStateOf({ id: "q1", text: Q_TEXT, topic_id: undefined }, ctx()), "pending");
});

test("a topic the index can place is 'tagged' — from the row, or from the overlay over it", () => {
  eq(topicStateOf({ id: "q1", text: Q_TEXT, topic_id: "t-friction", topic_source: "ai" }, ctx()), "tagged");
  const overlay = new Map([["q1", { topic_id: "t-wet", topic_source: "ai" }]]);
  eq(topicStateOf({ id: "q1", text: Q_TEXT, topic_id: null }, ctx({ overlay })), "tagged", "a poll result must show without touching the row");
  eq(topicStateOf({ id: "q1", text: Q_TEXT }, ctx({ overlay })), "tagged", "an overlay entry is knowledge even when the row has no key");
  eq(topicStateOf({ id: "q1", text: "", topic_id: "t-friction" }, ctx()), "tagged", "a blank twin that inherited a topic shows it");
  eq(topicStateOf({ id: "q1", text: Q_TEXT, topic_id: "t-friction" }, ctx({ gaveUp: true, stuck: new Set(["q1"]) })), "tagged", "a tag outranks stuck / gave-up");
});

test("the overlay wins over the row in BOTH directions", () => {
  const cleared = new Map([["q1", { topic_id: null, topic_source: null }]]);
  const row = { id: "q1", text: Q_TEXT, topic_id: "t-friction", topic_source: "manual" };
  eq(topicStateOf(row, ctx({ overlay: cleared })), "pending", "'decide again' must read as pending at once");
  eq(effectiveTopic(row, cleared), { known: true, topic_id: null, topic_source: null });
  eq(effectiveTopic(row, new Map()), { known: true, topic_id: "t-friction", topic_source: "manual" });
  eq(effectiveTopic({ id: "q1" }, new Map()).known, false);
});

test("no topic and no content is 'empty' — nothing to classify, nothing promised", () => {
  eq(topicStateOf({ id: "q1", text: "", topic_id: null }, ctx()), "empty");
  eq(topicStateOf({ id: "q1", text: "<p>&nbsp;</p>", topic_id: null }, ctx()), "empty");
  eq(topicStateOf({ id: "q1", text: "", topic_id: null }, ctx({ gaveUp: true, stuck: ["q1"] })), "empty", "an empty row is not 'stalled'");
  eq(topicStateOf({ id: "q1", text: "", image_urls: ["a.png"], topic_id: null }, ctx()), "pending", "an image-only question IS classifiable");
});

test("no topic, has content: 'pending' until the server is stuck on it or the poll gave up", () => {
  const row = { id: "q1", text: Q_TEXT, topic_id: null };
  eq(topicStateOf(row, ctx()), "pending");
  eq(topicStateOf(row, ctx({ stuck: new Set(["q1"]) })), "stalled");
  eq(topicStateOf(row, ctx({ stuck: ["q1"] })), "stalled", "stuck may be the raw array from the context");
  eq(topicStateOf(row, ctx({ stuck: new Set(["q2"]) })), "pending", "someone else's stuck id is not ours");
  eq(topicStateOf(row, ctx({ gaveUp: true })), "stalled");
  eq(topicStateOf(row), "pending", "no context at all must not throw");
});

test("a topic id the index does not know is not a tag yet", () => {
  const row = { id: "q1", text: Q_TEXT, topic_id: "t-made-a-minute-ago", topic_source: "ai" };
  eq(topicStateOf(row, ctx()), "pending", "the tagger may have created the node after the tree loaded");
  eq(topicStateOf(row, ctx({ gaveUp: true })), "stalled");
  eq(topicStateOf({ ...row, text: "" }, ctx()), "pending", "it has a topic on its way to a name, content or not");
  eq(topicStateOf({ ...row, topic_id: "c-laws" }, ctx()), "pending", "a chapter id is not a topic");
  eq(topicStateOf({ ...row, topic_id: "t-friction" }, ctx({ index: null })), "pending", "no index, no tag");
});

test("the source is who set the topic, and only when there is one", () => {
  eq(topicSourceOf({ id: "q", topic_id: "t-friction", topic_source: "manual" }, new Map()), "manual");
  eq(topicSourceOf({ id: "q", topic_id: "t-friction", topic_source: "ai" }, new Map()), "ai");
  eq(topicSourceOf({ id: "q", topic_id: "t-friction", topic_source: null }, new Map()), null);
  eq(topicSourceOf({ id: "q", topic_id: null, topic_source: "manual" }, new Map()), null, "no topic, no author");
  eq(topicSourceOf({ id: "q" }, new Map()), null);
  const overlay = new Map([["q", { topic_id: "t-wet", topic_source: "manual" }]]);
  eq(topicSourceOf({ id: "q", topic_id: "t-friction", topic_source: "ai" }, overlay), "manual", "the overlay wins here too");
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n6. Errors a creator can act on");

test("each refusal of set_question_topic gets its own sentence, without the code", () => {
  const forbidden = friendlyTopicError("QUESTION_TOPIC_FORBIDDEN: not the owner of this exam");
  const notGranted = friendlyTopicError("QUESTION_TOPICS_NOT_GRANTED");
  const wrongRoot = friendlyTopicError("TOPIC_NOT_IN_EXAM_SYLLABUS: node is under another root");
  has(forbidden, "your own exams");
  has(notGranted, "not switched on for your account");
  has(wrongRoot, "no longer part of this exam's syllabus");
  for (const sentence of [forbidden, notGranted, wrongRoot]) {
    assert(!/[A-Z]{4,}_[A-Z_]+/.test(sentence), `a creator must not be shown a raw code: ${sentence}`);
  }
  eq(topicErrorCode("TOPIC_NOT_IN_EXAM_SYLLABUS: x"), "TOPIC_NOT_IN_EXAM_SYLLABUS");
  eq(topicErrorCode("something else"), null);
  eq(topicErrorCode(undefined), null);
});

test("a missing function names the migration; anything else is the server's own words", () => {
  const cacheMiss = "Could not find the function public.set_question_topic(p_question_id, p_topic_id) in the schema cache";
  has(friendlyTopicError(cacheMiss), "20261129000000_question_topics.sql");
  has(friendlyTopicError("function public.set_question_topic(uuid, uuid) does not exist"), "20261129000000_question_topics.sql");
  eq(friendlyTopicError("canceling statement due to statement timeout"), "canceling statement due to statement timeout");
  for (const nothing of ["", "   ", null, undefined, 42]) {
    assert(friendlyTopicError(nothing).length > 10, "an empty error still has to say something");
  }
});

test("'missing backend' is the house test, on the code as well as the message", () => {
  eq(isTopicBackendMissing({ code: "PGRST202", message: "x" }), true);
  eq(isTopicBackendMissing({ message: "Could not find the function … in the schema cache" }), true);
  eq(isTopicBackendMissing({ code: "42883", message: "function get_question_topic_context(uuid) does not exist" }), true);
  eq(isTopicBackendMissing("PGRST205"), true);
  eq(isTopicBackendMissing({ code: "42501", message: "permission denied for function set_question_topic" }), false);
  eq(isTopicBackendMissing({ message: "Failed to fetch" }), false, "a network drop must not be remembered as 'not migrated'");
  eq(isTopicBackendMissing(null), false);
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n7. Server payloads");

const RAW_CONTEXT = {
  granted: true,
  root: { id: "root", name: "JEE Main" },
  nodes: NODES,
  pending: 3,
  stuck: ["q9", "q2"],
};

test("the context is normalised: canonical node order, sorted stuck ids, a numeric pending", () => {
  const c = normalizeTopicContext(RAW_CONTEXT);
  eq(c.granted, true);
  eq(c.root, { id: "root", name: "JEE Main" });
  eq(c.nodes.length, NODES.length);
  eq(c.nodes.map((n) => n.id), NODES.map((n) => n.id).sort(), "nodes sorted by id so two answers can be compared");
  eq(Object.keys(c.nodes[0]).sort(), ["id", "level", "name", "parent_id"]);
  eq(c.stuck, ["q2", "q9"]);
  eq(c.pending, 3);
  eq(normalizeTopicContext(JSON.stringify(RAW_CONTEXT)).nodes.length, NODES.length, "a JSON string is read too");
  eq(normalizeTopicContext([RAW_CONTEXT]).granted, true, "and a one-row array");
});

test("granted is a GRANT: anything but true is no, and a 'no' carries no tree", () => {
  for (const granted of [undefined, null, false, "true", 1]) {
    const c = normalizeTopicContext({ ...RAW_CONTEXT, granted });
    eq(c.granted, false, `granted: ${JSON.stringify(granted)}`);
    eq([c.root, c.nodes, c.stuck], [null, [], []], "nothing about the syllabus may ride on a refusal");
  }
  for (const junk of [null, undefined, 5, "not json", []]) eq(normalizeTopicContext(junk), null);
});

test("two contexts are 'the same' when nothing the page shows differs", () => {
  const a = normalizeTopicContext(RAW_CONTEXT);
  const shuffled = normalizeTopicContext({ ...RAW_CONTEXT, nodes: [...NODES].reverse(), stuck: ["q2", "q9"], pending: 0 });
  eq(sameTopicContext(a, shuffled), true, "order and the pending count are not news");
  const renamed = normalizeTopicContext({ ...RAW_CONTEXT, nodes: NODES.map((n) => (n.id === "t-wet" ? { ...n, name: "Work–Energy" } : n)) });
  eq(sameTopicContext(a, renamed), false, "a renamed topic is");
  eq(sameTopicContext(a, normalizeTopicContext({ ...RAW_CONTEXT, nodes: NODES.slice(1) })), false);
  eq(sameTopicContext(a, normalizeTopicContext({ ...RAW_CONTEXT, stuck: ["q2"] })), false);
  eq(sameTopicContext(a, normalizeTopicContext({ ...RAW_CONTEXT, root: { id: "other", name: "SSC" } })), false);
  eq(sameTopicContext(a, normalizeTopicContext({ ...RAW_CONTEXT, granted: false })), false);
  eq(sameTopicContext(a, null), false);
  eq(sameTopicContext(a, a), true);
});

test("a write's reply always covers the question that was clicked", () => {
  eq(
    normalizeSetTopicResult({ question_ids: ["q1", "q1-hi"], topic_id: "t-wet", topic_source: "manual" }, "q1", "t-wet"),
    { question_ids: ["q1", "q1-hi"], topic_id: "t-wet", topic_source: "manual" },
  );
  eq(normalizeSetTopicResult({ question_ids: ["q1-hi"], topic_id: "t-wet" }, "q1", "t-wet").question_ids, ["q1", "q1-hi"]);
  eq(
    normalizeSetTopicResult({ question_ids: ["q1"], topic_id: null, topic_source: null }, "q1", null),
    { question_ids: ["q1"], topic_id: null, topic_source: null },
    "'decide again' clears both columns",
  );
  eq(normalizeSetTopicResult(null, "q1", "t-wet"), { question_ids: ["q1"], topic_id: "t-wet", topic_source: "manual" }, "an unreadable reply still describes the write that succeeded");
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n8. The poll's clock");

test("the real timings: 20 s, 60 s after 10 min, stop after 20 quiet min, tree re-read ≤ once per 30 s", () => {
  eq(TOPIC_POLL_TIMING.fastMs, 20000);
  eq(TOPIC_POLL_TIMING.slowMs, 60000);
  eq(TOPIC_POLL_TIMING.slowAfterMs, 600000);
  eq(TOPIC_POLL_TIMING.giveUpAfterMs, 1200000);
  eq(TOPIC_POLL_TIMING.contextRefetchMs, 30000);
  assert(Object.isFrozen(TOPIC_POLL_TIMING), "nobody may retune the shipped clock at runtime");
});

test("next delay: fast, then slow, then null", () => {
  eq(nextTopicPollDelay({ elapsedMs: 0, quietMs: 0 }), 20000);
  eq(nextTopicPollDelay(undefined), 20000);
  eq(nextTopicPollDelay({ elapsedMs: 599999, quietMs: 599999 }), 20000);
  eq(nextTopicPollDelay({ elapsedMs: 600000, quietMs: 600000 }), 60000);
  eq(nextTopicPollDelay({ elapsedMs: 5000000, quietMs: 1199999 }), 60000);
  eq(nextTopicPollDelay({ elapsedMs: 5000000, quietMs: 1200000 }), null);
  eq(nextTopicPollDelay({ elapsedMs: 900000, quietMs: 0 }), 60000, "a change resets the quiet clock, not the back-off");
  eq(nextTopicPollDelay({ elapsedMs: 0, quietMs: 0 }, { fastMs: 5, slowMs: 9, slowAfterMs: 10, giveUpAfterMs: 20 }), 5, "timings are injectable");
});

test("a run with no change at all is 40 requests over 20 minutes, then silence", () => {
  const clock = { elapsedMs: 0, quietMs: 0 };
  let fast = 0;
  let slow = 0;
  for (let guard = 0; guard < 1000; guard++) {
    const delay = nextTopicPollDelay(clock);
    if (delay === null) break;
    if (delay === 20000) fast++;
    else slow++;
    clock.elapsedMs += delay;
    clock.quietMs += delay;
  }
  eq([fast, slow, clock.elapsedMs], [30, 10, 1200000]);
});

test("the list key changes exactly when the poll has a reason to start over", () => {
  const a = { id: "a", text: "one", topic_id: null, correct_answer: 1 };
  const b = { id: "b", text: "two", topic_id: "t-wet", correct_answer: 2 };
  const key = topicListKey([a, b]);
  eq(topicListKey([b, a]), key, "a reorder is not news");
  eq(topicListKey([{ ...a, correct_answer: 3 }, { ...b, correct_answer: 4 }]), key, "nor is an answer-key edit");
  eq(topicListKey([a, { ...b, text: "two, reworded" }]), key, "nor an edit to a question that is already tagged");
  assert(topicListKey([{ ...a, text: "one, reworded" }, b]) !== key, "editing an UNTAGGED question re-queues it on the server");
  assert(topicListKey([{ ...a, image_urls: ["x.png"] }, b]) !== key, "so does giving it an image");
  assert(topicListKey([a]) !== key, "a question left");
  assert(topicListKey([a, b, { id: "c", text: "", topic_id: null }]) !== key, "a question joined");
  eq(topicListKey(null), "");
  eq(topicListKey([null, {}, a]), topicListKey([a]), "rows without an id are ignored");
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n9. The wiring (source text)");

const TREE = read("src/lib/questionTopicTree.js");
const LIB = read("src/lib/questionTopics.ts");
const HOOK = read("src/hooks/use-question-topics.ts");
const PICKER = read("src/components/topics/SyllabusTopicPicker.tsx");
const CHIP = read("src/components/topics/QuestionTopicChip.tsx");
const PAGE = read("src/pages/ExamDetail.tsx");
const TYPES = read("src/integrations/supabase/types.ts");
const LIB_CODE = stripComments(LIB);
const HOOK_CODE = stripComments(HOOK);
const PICKER_CODE = stripComments(PICKER);
const CHIP_CODE = stripComments(CHIP);
const PAGE_CODE = stripComments(PAGE);

test("the pure half imports nothing and touches no DOM", () => {
  const code = stripComments(TREE);
  assert(!/^\s*import\s/m.test(code), "questionTopicTree.js must stay importable by a bare node test");
  for (const global of ["document", "window", "supabase", "localStorage"]) lacks(code, global);
  has(TREE, "/does not exist|schema cache|PGRST202|PGRST205/i", "the house missing-RPC regex");
});

test("the lib names the contract exactly: constants, functions, argument names", () => {
  has(LIB, 'export const QUESTION_TOPICS_MIGRATION = "20261129000000_question_topics.sql";');
  has(LIB, 'export const QUESTION_TOPICS_ACCESS_COLUMN = "can_view_question_topics";');
  has(TREE, 'const MIGRATION_FILE = "20261129000000_question_topics.sql";', "the friendly error must name the same file");
  has(LIB_CODE, '(supabase.rpc as any)("get_question_topic_context", {');
  has(LIB_CODE, "p_exam_id: examId");
  has(LIB_CODE, '(supabase.rpc as any)("set_question_topic", {');
  has(LIB_CODE, "p_question_id: questionId");
  has(LIB_CODE, "p_topic_id: topicId");
  has(LIB_CODE, '.select("id, topic_id, topic_source")');
  has(LIB_CODE, "const TOPIC_ROWS_CHUNK = 200;");
  for (const name of ["fetchQuestionTopicContext", "setQuestionTopic", "fetchQuestionTopicRows"]) {
    assert(new RegExp(`export (async )?function ${name}\\(`).test(LIB_CODE), `${name} must be exported`);
  }
});

test("the lib never toasts and never probes the profile for the grant", () => {
  for (const banned of ["use-toast", "sonner", 'from("profiles")', "auth.getUser", "tableHasColumn"]) {
    lacks(LIB_CODE, banned, `lib/questionTopics.ts must not contain ${banned}`);
  }
  // A browser may not write the two columns directly — the RPC is the only door.
  assert(!/\.update\(|\.upsert\(|\.insert\(/.test(LIB_CODE), "no direct write to parsed_questions");
});

test("'function missing' is remembered for the session; every read fails closed", () => {
  has(LIB_CODE, "let contextFunctionMissing = false;");
  has(LIB_CODE, "if (!examId || contextFunctionMissing) return Promise.resolve(null);", "a database without the migration must cost ONE failed request, not one per call");
  has(LIB_CODE, "if (isTopicBackendMissing(error)) contextFunctionMissing = true;");
  has(LIB_CODE, "if (error) return new Map();", "a failed poll must read as 'nothing changed'");
  assert(count(LIB_CODE, "} catch") >= 3, "each of the three calls must swallow a thrown fetch");
  has(LIB_CODE, 'reason: "missing-migration"');
});

test("the hook starts invisible and takes the grant from the context, not from a third probe", () => {
  has(HOOK_CODE, "const visible = !!context && context.granted === true;");
  has(HOOK_CODE, 'import { useToast } from "@/hooks/use-toast";', "creator pages use useToast");
  for (const banned of ["sonner", 'from("profiles")', "auth.getUser", "tableHasColumn", "onAuthStateChange"]) {
    lacks(HOOK_CODE, banned, `the hook must not contain ${banned}`);
  }
  has(HOOK_CODE, '"topic_id" in q', "absent key = unknown: nothing is asked until a row carries the column");
  has(HOOK_CODE, "if (!examId || !columnPresent) return;");
});

test("the hook keeps its own overlay and never reaches for the page's setQuestions", () => {
  lacks(HOOK_CODE, "setQuestions", "every setQuestions re-arms the page's fact collection and re-renders every row");
  has(HOOK_CODE, "useState<Map<string, QuestionTopicRow>>(NO_OVERLAY)");
  // The args are exactly the contract's three.
  has(HOOK_CODE, "export function useQuestionTopics({ examId, examCategory, questions, saving }: Args)");
  for (const key of ["visible,", "index: visible ? index : null,", "stateOf,", "pathOf,", "sourceOf,", "setTopic,", "busyId,"]) {
    has(HOOK_CODE.slice(HOOK_CODE.lastIndexOf("return {")), key, `the hook must return ${key}`);
  }
});

test("the poll runs only while pending, only in a visible tab, and cleans up after itself", () => {
  has(HOOK_CODE, "if (!hasPending) return;", "no polling at all when nothing is pending");
  has(HOOK_CODE, 'if (document.visibilityState !== "visible") {');
  has(HOOK_CODE, 'document.addEventListener("visibilitychange", onVisibilityChange);');
  has(HOOK_CODE, 'document.removeEventListener("visibilitychange", onVisibilityChange);');
  has(HOOK_CODE, "if (timer !== null) window.clearTimeout(timer);");
  has(HOOK_CODE, "nextTopicPollDelay(clockRef.current, timing)");
  has(HOOK_CODE, "setGaveUp(true);");
  has(HOOK_CODE, "let timing: PollTiming = TOPIC_POLL_TIMING;", "the shipped clock is the tested one");
  lacks(HOOK_CODE, "setInterval", "a setTimeout chain, so a slow request can never stack polls");
  has(HOOK_CODE, "timing.contextRefetchMs", "the tree re-read is throttled");
});

test("a failed pick rolls back and says so; success is silent", () => {
  has(HOOK_CODE, 'variant: "destructive"');
  has(HOOK_CODE, "commitOverlay([[id, confirmedRef.current.get(id) ?? null]]);", "the chip must go back to what was confirmed");
  eq(count(HOOK_CODE, "toast({"), 2, "one toast for a missing migration, one for any other refusal — none on success");
  has(HOOK_CODE, "QUESTION_TOPICS_MIGRATION");
});

test("the picker is usable from the admin console: no toast, no client, no creator hook", () => {
  for (const banned of ["use-toast", "sonner", "@/integrations/supabase", "@/hooks/", "ui/badge"]) {
    lacks(PICKER_CODE, banned, `SyllabusTopicPicker must not import ${banned}`);
  }
  has(PICKER_CODE, 'import type { TopicIndex, TopicNode, TopicPath } from "@/lib/questionTopics";', "types only — a value import would drag the Supabase client along");
  has(PICKER_CODE, "<Command shouldFilter={false}", "cmdk's own filter matches ids and scrambles the tree");
  has(PICKER_CODE, "group-data-[selected=true]:", "muted text must stay readable on the purple highlighted row");
  has(PICKER_CODE, "const SEARCH_MIN_CHARS = 2;");
  has(PICKER_CODE, "const SEARCH_LIMIT = 50;");
  has(PICKER_CODE, "searchTopics(index, trimmed, SEARCH_LIMIT)");
  has(PICKER_CODE, "BROWSE_TOPIC_BUDGET", "the tree view must not mount a whole subject at once");
  has(PICKER_CODE, "value={topic.id}", "cmdk highlights by value: ids, because names repeat");
  for (const prop of ["index: TopicIndex;", "value: string | null;", "onSelect: (topicId: string) => void;", "footer?: React.ReactNode;", "emptyText?: string;"]) {
    has(PICKER_CODE, prop, `picker prop ${prop}`);
  }
});

test("the chip is a button like the row's other chips, and keeps its click to itself", () => {
  has(CHIP_CODE, 'type="button"');
  has(CHIP_CODE, "rounded-md px-1.5 py-0.5 text-[10px] font-semibold");
  has(CHIP_CODE, 'className="h-3 w-3');
  has(CHIP_CODE, "e.stopPropagation();");
  has(CHIP_CODE, "modal={true}", "portaled and modal, like CategoryCombobox");
  has(CHIP_CODE, 'if (state === "unknown" || state === "empty") return null;');
  for (const banned of ["line-clamp", "ui/badge", "<Badge", "sonner", "use-toast", "dark:"]) lacks(CHIP_CODE, banned);
  assert(
    !/\b(?:bg|text|ring|border)-(?:red|amber|emerald|green|blue|violet|purple|yellow|slate|gray|zinc)-\d/.test(CHIP_CODE + PICKER_CODE),
    "semantic colour tokens only",
  );
  has(CHIP_CODE, "truncate");
});

test("the chip's words are the agreed ones", () => {
  has(CHIP, '"MockSetu is assigning a topic. This usually takes a minute or two. Click to choose one yourself."');
  has(CHIP, '"MockSetu could not classify this question yet and will keep trying. Click to choose a topic."');
  has(CHIP_CODE, "Tagging…");
  has(CHIP_CODE, "No topic yet");
  has(CHIP_CODE, 'title="Set by you"');
  has(CHIP_CODE, "Let MockSetu decide again");
  has(CHIP_CODE, "onChange(null);");
  const footer = CHIP_CODE.indexOf("footer={");
  has(CHIP_CODE.slice(footer, footer + 40).replace(/\s+/g, " "), "manual ? (", "'decide again' is offered only for a topic the creator set");
});

test("Edit Exam: two imports, ONE hook call above the early return, ONE chip after the type chip", () => {
  has(PAGE, 'import { useQuestionTopics } from "@/hooks/use-question-topics";');
  has(PAGE, 'import QuestionTopicChip from "@/components/topics/QuestionTopicChip";');
  eq(count(PAGE_CODE, "useQuestionTopics({"), 1);
  eq(count(PAGE_CODE, "<QuestionTopicChip"), 1);
  // `saving` (declared above, untouched) tells the hook when a save has landed.
  const call = PAGE.indexOf("const topics = useQuestionTopics({ examId, examCategory, questions, saving });");
  assert(call > 0, "the hook is given the page's LIVE category and the open section's rows");
  assert(call > PAGE.indexOf("const { canUseAiImport } = useAiImportAccess();"), "next to the other access hooks");
  assert(call < PAGE.indexOf("if (loading) return ("), "hooks must sit above the page's early return");

  const chip = PAGE.indexOf("{topics.visible && <QuestionTopicChip ");
  assert(chip > 0, "the chip renders only behind topics.visible");
  const typeChip = PAGE.lastIndexOf("{q.answer_type}</span>", chip);
  assert(typeChip > 0 && chip - typeChip < 80, "right after the answer-type chip");
  assert(chip < PAGE.indexOf("{preview.hasTable && (", chip) && PAGE.indexOf("{preview.hasTable && (", chip) - chip < 900, "and before the Table / Image chips");
  const line = PAGE.slice(chip, PAGE.indexOf("\n", chip));
  for (const prop of ["state={topics.stateOf(q)}", "path={topics.pathOf(q)}", "source={topics.sourceOf(q)}", "index={topics.index}", "busy={topics.busyId === q.id}", "onChange={(topicId) => topics.setTopic(q, topicId)}"]) {
    has(line, prop);
  }
});

test("Edit Exam: the page itself never names the topic columns", () => {
  // select("*") brings them; an embed or a named column would empty the list
  // on an un-migrated database (fetchQuestions swallows its error), and a
  // topic column in the reorder upsert would wipe every tag on every drag.
  lacks(PAGE_CODE, "topic_id");
  lacks(PAGE_CODE, "topic_source");
  const fetchQuestions = PAGE.indexOf("const fetchQuestions = async");
  has(PAGE.slice(fetchQuestions, fetchQuestions + 300), '.select("*")');
  const reorder = PAGE.indexOf("const saveQuestionOrder");
  lacks(PAGE.slice(reorder, PAGE.indexOf("const handleDragEnd", reorder)), "...q", "the reorder upsert must keep its explicit column list");
});

test("Edit Exam: everything other tests pin on this file is still true", () => {
  lacks(PAGE, "line-clamp");
  has(PAGE, "const { canSetPaperType, canSetPaperYear } = usePaperTypeAccess();");
  has(PAGE, "const { canUseAiImport } = useAiImportAccess();");
  const sibling = PAGE_CODE.indexOf("const siblingUpdate");
  eq(count(PAGE_CODE.slice(sibling, sibling + 1400), '.from("parsed_questions")'), 1);
  const counts = PAGE.slice(PAGE.indexOf("const refreshQuestionCounts"), PAGE.indexOf("const handleSaveExam"));
  lacks(counts, "useQuestionTopics", "nothing new between refreshQuestionCounts and handleSaveExam");
  lacks(counts, "QuestionTopicChip");
  const load = PAGE.indexOf("const fetchExamData = async");
  lacks(PAGE.slice(load, load + 4000), "supabase.auth.getUser()");
  // CRLF on disk, like the rest of the file: no bare LF slipped in with the edit.
  const raw = readFileSync(resolve(ROOT, "src/pages/ExamDetail.tsx"), "utf8");
  if (raw.includes("\r\n")) assert(!/[^\r]\n/.test(raw), "ExamDetail.tsx is a CRLF file; the edit must not mix line endings");
});

test("the generated types know the three columns, and nothing else was added", () => {
  eq(count(TYPES, "\n          topic_id: string | null\n"), 1, "parsed_questions Row");
  eq(count(TYPES, "\n          topic_id?: string | null\n"), 2, "parsed_questions Insert + Update");
  eq(count(TYPES, "\n          topic_source: string | null\n"), 1);
  eq(count(TYPES, "\n          topic_source?: string | null\n"), 2);
  eq(count(TYPES, "\n          can_view_question_topics: boolean\n"), 1, "profiles Row");
  eq(count(TYPES, "\n          can_view_question_topics?: boolean\n"), 2, "profiles Insert + Update");
  const pq = TYPES.slice(TYPES.indexOf("      parsed_questions: {"), TYPES.indexOf("      responses: {"));
  eq(count(pq, "topic_id"), 3, "the topic columns belong to parsed_questions only");
  for (const absent of ["syllabus_nodes", "question_topic_queue", "set_question_topic", "get_question_topic_context"]) {
    lacks(TYPES, absent, `${absent} goes through \`as any\`, like the other hand-pasted tables and RPCs`);
  }
  has(TYPES, "can_use_ai_import: boolean", "the neighbouring grant must survive the edit");
});

// ─── Results ────────────────────────────────────────────────────────────────
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
