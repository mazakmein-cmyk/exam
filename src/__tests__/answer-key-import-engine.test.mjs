/**
 * ANSWER KEY UPLOAD — the engine that reads an uploaded key and lays it over
 * the paper.
 *
 * Run with: node src/__tests__/answer-key-import-engine.test.mjs
 *
 * A creator uploads a screenshot of the printed key (Gemini transcribes it) or
 * JSON from ChatGPT, and presses Save. What gets saved is decided here, so a
 * mistake here is a wrong answer key on a published paper: every candidate who
 * picked the right option loses the mark. The cases below are the shapes real
 * keys come in: a JEE grid numbered 1-75 straight through, a paper whose
 * numbering restarts in each section, "(4)" meaning option 4 on a choice
 * question and the number 4 on a numeric one.
 *
 * Imports the real files (plain JS), never a copy.
 */

import {
  parseAnswerValue,
  makeEntry,
  parseAnswerKeyJson,
  keyDocFromExtract,
  compactRanges,
  nameKey,
  countEntries,
} from "../lib/answerKeyImport/keyDoc.js";
import {
  isChoice,
  isPlaceholder,
  storedLabel,
  valueFor,
  planAnswerKey,
  summaryLine,
  problemLines,
  retypeLine,
  RESTART_NO_HEADINGS_ERROR,
} from "../lib/answerKeyImport/keyMatch.js";
import { ANSWER_KEY_JSON_PROMPT, ANSWER_KEY_SAMPLE_JSON } from "../lib/answerKeyImport/jsonPrompt.js";

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}\n      ${err.message}`);
  }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${msg || ""}\n      expected: ${e}\n      actual:   ${a}`);
  }
}
function ok(value, msg) {
  if (!value) throw new Error(msg || "expected truthy");
}

// ── Fixtures ─────────────────────────────────────────────────────────────

const OPTS4 = ["<p>first</p>", "<p>second</p>", "<p>third</p>", "<p>fourth</p>"];

function q(id, section_id, q_no, answer_type, extra = {}) {
  return {
    id,
    section_id,
    q_no,
    text: `<p>Question ${q_no}</p>`,
    options: answer_type === "single" || answer_type === "multi" ? OPTS4 : [],
    option_image_urls: null,
    answer_type,
    correct_answer: null,
    question_group_id: null,
    is_excluded: false,
    ...extra,
  };
}

/** JEE paper: Maths 1-25, Physics 26-50 (46-50 numeric), Chemistry 51-75; Q60 multi, Q70 excluded. */
function jeePaper() {
  const sections = [
    { id: "sM", name: "Mathematics" },
    { id: "sP", name: "Physics" },
    { id: "sC", name: "Chemistry" },
  ];
  const questions = [];
  for (let n = 1; n <= 75; n++) {
    const sec = n <= 25 ? "sM" : n <= 50 ? "sP" : "sC";
    let type = "single";
    if (n >= 46 && n <= 50) type = "numeric";
    if (n === 60) type = "multi";
    questions.push(q(`j${n}`, sec, n, type, n === 70 ? { is_excluded: true } : {}));
  }
  return { sections, questions };
}

/** Restart paper: Physics, Chemistry, Biology each numbered 1-30; Q25-30 of Physics numeric. */
function restartPaper() {
  const sections = [
    { id: "rP", name: "Physics" },
    { id: "rC", name: "Chemistry" },
    { id: "rB", name: "Biology" },
  ];
  const questions = [];
  for (const s of sections) {
    for (let n = 1; n <= 30; n++) {
      const type = s.id === "rP" && n >= 25 ? "numeric" : "single";
      questions.push(q(`${s.id}-${n}`, s.id, n, type));
    }
  }
  return { sections, questions };
}

/** A KeyDoc built straight from entries. */
function doc(groups, source = "json") {
  return {
    groups: groups.map(([label, list]) => ({ label, entries: list.map(([n, raw, hint]) => makeEntry(n, raw, hint ?? null)) })),
    source,
    notes: [],
  };
}

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const byId = (plan, id) => plan.rows.find((r) => r.question.id === id);

// ── 1. parseAnswerValue ──────────────────────────────────────────────────
console.log("\n--- 1. parseAnswerValue: what a printed answer looks like ---");

const VALUE_ROWS = [
  ["(4)", ["4"], "option"],
  ["4.", ["4"], "option"],
  ["4", ["4"], "option"],
  ["b", ["B"], "option"],
  ["(b)", ["B"], "option"],
  ["[c]", ["C"], "option"],
  ["BD", ["B", "D"], "option"],
  ["A, C", ["A", "C"], "option"],
  ["b & d", ["B", "D"], "option"],
  ["A and C", ["A", "C"], "option"],
  ["1,3", ["1", "3"], "option"],
  ["1 & 3", ["1", "3"], "option"],
  ["(1), (3)", ["1", "3"], "option"],
  ["2035", ["2035"], "number"],
  ["(2035)", ["2035"], "number"],
  ["0.5", ["0.5"], "number"],
  ["-3", ["-3"], "number"],
  ["3/4", ["3/4"], "number"],
  ["0", ["0"], "number"],
  ["10", ["10"], "number"],
  ["(34)", ["34"], "number"],
  ["Bonus", ["Bonus"], "text"],
  ["Dropped", ["Dropped"], "text"],
  ["-", [], "blank"],
  ["–", [], "blank"],
  ["—", [], "blank"],
  ["", [], "blank"],
  ["NA", [], "blank"],
  ["N/A", [], "blank"],
  ["nil", [], "blank"],
  ["null", [], "blank"],
  ["?", [], "blank"],
  ["*", [], "blank"],
  ["क", ["A"], "option"],
  ["घ", ["D"], "option"],
  ["Paris", ["Paris"], "text"],
  ["10, 12", ["10, 12"], "text"],
  ["bad", ["bad"], "text"],
];
for (const [raw, values, kind] of VALUE_ROWS) {
  test(`parseAnswerValue(${JSON.stringify(raw)}) → ${kind} ${JSON.stringify(values)}`, () => {
    eq(parseAnswerValue(raw), { values, kind });
  });
}

test("null and undefined read as blank", () => {
  eq(parseAnswerValue(null), { values: [], kind: "blank" });
  eq(parseAnswerValue(undefined), { values: [], kind: "blank" });
});

test("makeEntry keeps the raw text trimmed and drops an unknown hint", () => {
  eq(makeEntry(7, "  (4) ", "option"), { n: 7, raw: "(4)", values: ["4"], kind: "option", hint: "option" });
  eq(makeEntry(7, "4", "weird").hint, null);
});

// ── 2. parseAnswerKeyJson ────────────────────────────────────────────────
console.log("\n--- 2. parseAnswerKeyJson: the JSON road ---");

test("shape 1: sections with names", () => {
  const r = parseAnswerKeyJson(
    JSON.stringify({ sections: [{ name: "Physics", answers: { 1: 4, 2: "b" } }, { name: "Chemistry", answers: { 1: 2 } }] }),
  );
  ok(r.ok, JSON.stringify(r));
  eq(r.doc.groups.map((g) => [g.label, g.entries.length]), [["Physics", 2], ["Chemistry", 1]]);
  eq(r.doc.source, "json");
  eq(r.doc.groups[0].entries[1], { n: 2, raw: "b", values: ["B"], kind: "option", hint: null });
});

test("shape 1 also as \"groups\" with \"label\", and a section with no name", () => {
  const r = parseAnswerKeyJson(JSON.stringify({ groups: [{ label: "Part A", answers: { 1: 1 } }, { answers: { 2: 2 } }] }));
  ok(r.ok);
  eq(r.doc.groups.map((g) => g.label), ["Part A", null]);
});

test("shape 2: { answers: map }", () => {
  const r = parseAnswerKeyJson('{"answers": {"1": 4, "2": "b", "22": "2035"}}');
  ok(r.ok);
  eq(r.doc.groups.length, 1);
  eq(r.doc.groups[0].label, null);
  eq(r.doc.groups[0].entries.map((e) => [e.n, e.kind]), [[1, "option"], [2, "option"], [22, "number"]]);
});

test("shape 3: a bare map of question numbers", () => {
  const r = parseAnswerKeyJson('{"1": 4, "2": "b"}');
  ok(r.ok);
  eq(r.doc.groups[0].entries.map((e) => e.values), [["4"], ["B"]]);
});

test("shape 4: a bare list of { q, answer } objects (every number/answer key name)", () => {
  const r = parseAnswerKeyJson(
    JSON.stringify([
      { q: 1, answer: 4 },
      { q_no: 2, ans: "b" },
      { n: 3, a: "c" },
      { number: 4, correct: 1 },
      { question: 5, value: "2035" },
    ]),
  );
  ok(r.ok);
  eq(r.doc.groups[0].entries.map((e) => [e.n, e.values[0]]), [[1, "4"], [2, "B"], [3, "C"], [4, "1"], [5, "2035"]]);
});

test("shape 5: a list of [n, value] pairs, also inside \"answers\"", () => {
  const r = parseAnswerKeyJson('[[1, 4], [2, "b"]]');
  ok(r.ok);
  eq(r.doc.groups[0].entries.map((e) => e.n), [1, 2]);
  const r2 = parseAnswerKeyJson('{"answers": [[7, 3]]}');
  ok(r2.ok);
  eq(r2.doc.groups[0].entries[0].n, 7);
});

test("also read: sections keyed by name, a bare list of sections, one wrapper level", () => {
  const a = parseAnswerKeyJson('{"sections": {"Physics": {"1": 4}, "Chemistry": {"answers": {"1": 2}}}}');
  ok(a.ok, JSON.stringify(a));
  eq(a.doc.groups.map((g) => [g.label, g.entries[0].values]), [["Physics", ["4"]], ["Chemistry", ["2"]]]);
  const b = parseAnswerKeyJson('{"Physics": {"1": 4}, "Chemistry": {"1": 2}}');
  ok(b.ok);
  eq(b.doc.groups.map((g) => g.label), ["Physics", "Chemistry"]);
  const c = parseAnswerKeyJson('[{"name": "Physics", "answers": {"1": 4}}]');
  ok(c.ok);
  eq(c.doc.groups[0].label, "Physics");
  const d = parseAnswerKeyJson('{"answer_key": {"1": 4, "2": 1}}');
  ok(d.ok);
  eq(d.doc.groups.map((g) => [g.label, g.entries.length]), [[null, 2]]);
});

test("prose, a code fence and our markers around the JSON", () => {
  const fenced = 'Sure! Here is the key:\n```json\n{"answers": {"1": 4}}\n```\nHope this helps.';
  ok(parseAnswerKeyJson(fenced).ok, "fence");
  const marked = 'Here you go\n<<<ANSWER_KEY_START>>>\n{"answers": {"1": 4, "2": 3}}\n<<<ANSWER_KEY_END>>>\nDone.';
  const r = parseAnswerKeyJson(marked);
  ok(r.ok, "markers");
  eq(countEntries(r.doc), 2);
  const bare = 'The answers are {"answers": {"5": "c"}} as requested.';
  ok(parseAnswerKeyJson(bare).ok, "bare prose");
});

test("a trailing comma and a cut-off reply are repaired", () => {
  const r = parseAnswerKeyJson('{"answers": {"1": 4, "2": "b",}}');
  ok(r.ok);
  eq(countEntries(r.doc), 2);
  const cut = parseAnswerKeyJson('{"answers": {"1": 4, "2": 3');
  ok(cut.ok);
  eq(countEntries(cut.doc), 2);
});

test("not JSON → invalid_json with the creator's message", () => {
  const r = parseAnswerKeyJson("I could not read the key, sorry.");
  eq(r, {
    ok: false,
    code: "invalid_json",
    message: "This is not valid JSON. Copy the whole reply, from the first { to the last }.",
  });
  eq(parseAnswerKeyJson("{ answers: 1: 4 }").code, "invalid_json");
});

test("an object with no answers → unknown_shape", () => {
  const r = parseAnswerKeyJson('{"title": "JEE", "questions": 75}');
  eq(r.ok, false);
  eq(r.code, "unknown_shape");
  eq(
    r.message,
    'Could not find the answers. The JSON needs "answers": { "1": 4, … } or "sections": [ { "name": …, "answers": { … } } ].',
  );
});

test("empty text or no entries → empty", () => {
  eq(parseAnswerKeyJson("   "), { ok: false, code: "empty", message: "The JSON has no answers in it." });
  eq(parseAnswerKeyJson('{"answers": {}}').code, "empty");
  eq(parseAnswerKeyJson('{"sections": []}').code, "empty");
  eq(parseAnswerKeyJson(undefined).code, "empty");
});

test("arrays as values are joined and read as several options", () => {
  const r = parseAnswerKeyJson('{"answers": {"1": [1, 3], "2": ["A", "C"], "3": [4]}}');
  ok(r.ok);
  const [a, b, c] = r.doc.groups[0].entries;
  eq([a.raw, a.values, a.kind], ["1,3", ["1", "3"], "option"]);
  eq([b.raw, b.values], ["A,C", ["A", "C"]]);
  eq([c.raw, c.values, c.kind], ["4", ["4"], "option"]);
});

test("null values are blank entries, not dropped", () => {
  const r = parseAnswerKeyJson('{"answers": {"1": null, "2": 4}}');
  ok(r.ok);
  eq(r.doc.groups[0].entries[0], { n: 1, raw: "", values: [], kind: "blank", hint: null });
});

test("a duplicate question number: the last one wins, in the first one's place, with a note", () => {
  const r = parseAnswerKeyJson('[[7, 1], [8, 2], [7, 3]]');
  ok(r.ok);
  eq(r.doc.groups[0].entries.map((e) => [e.n, e.raw]), [[7, "3"], [8, "2"]]);
  eq(r.doc.notes, ["Q7 appears twice in the key; the last one was used"]);
});

test("caps: 2000 entries, 100 groups, 80 characters, numbers 1..9999", () => {
  const many = {};
  for (let i = 1; i <= 2001; i++) many[i] = 1;
  const r = parseAnswerKeyJson(JSON.stringify({ answers: many }));
  ok(r.ok);
  eq(countEntries(r.doc), 2000);
  ok(r.doc.notes.some((x) => x.includes("more than 2000 answers")), r.doc.notes.join(" | "));

  const groups = range(1, 101).map((i) => ({ name: `S${i}`, answers: { 1: 1 } }));
  const g = parseAnswerKeyJson(JSON.stringify({ sections: groups }));
  ok(g.ok);
  eq(g.doc.groups.length, 100);
  ok(g.doc.notes.some((x) => x.includes("more than 100 sections")));

  const long = parseAnswerKeyJson(JSON.stringify({ answers: { 3: "x".repeat(90) } }));
  ok(long.ok);
  eq(long.doc.groups[0].entries[0].raw.length, 80);
  ok(long.doc.notes.some((x) => x.includes("cut: Q3")), long.doc.notes.join(" | "));

  const bad = parseAnswerKeyJson('[[0, 1], [10000, 2], [1.5, 3], ["x", 4], [5, 4]]');
  ok(bad.ok);
  eq(bad.doc.groups[0].entries.map((e) => e.n), [5]);
  ok(bad.doc.notes.includes("4 answers had no usable question number and were skipped."), bad.doc.notes.join(" | "));
});

test("\"Q7\"-style keys and an answer that is not a number or text", () => {
  const r = parseAnswerKeyJson('{"answers": {"Q7": 2, "8": true}}');
  ok(r.ok);
  eq(r.doc.groups[0].entries.map((e) => e.n), [7]);
  ok(r.doc.notes.includes("1 answer was not a number or text and was skipped."));
});

test("the sample JSON parses: 3 groups × 5 entries", () => {
  const r = parseAnswerKeyJson(ANSWER_KEY_SAMPLE_JSON);
  ok(r.ok);
  eq(r.doc.groups.map((g) => [g.label, g.entries.length]), [["Mathematics", 5], ["Physics", 5], ["Chemistry", 5]]);
  const kinds = new Set(r.doc.groups.flatMap((g) => g.entries.map((e) => e.kind)));
  eq([...kinds].sort(), ["blank", "number", "option", "text"]);
});

test("the prompt's own example block parses", () => {
  const r = parseAnswerKeyJson(ANSWER_KEY_JSON_PROMPT);
  ok(r.ok, JSON.stringify(r));
  eq(r.doc.groups[0].label, "Physics");
  eq(countEntries(r.doc), 6);
});

test("the prompt says what matters", () => {
  for (const must of ["never solve", "<<<ANSWER_KEY_START>>>", "<<<ANSWER_KEY_END>>>", '"sections"', '"(3)" is 3', "null", "ask me which set"]) {
    ok(ANSWER_KEY_JSON_PROMPT.includes(must), `prompt lacks ${must}`);
  }
});

// ── 3. keyDocFromExtract ─────────────────────────────────────────────────
console.log("\n--- 3. keyDocFromExtract: the screenshot road ---");

test("Gemini's kind is kept as hint; kind comes from the value's shape", () => {
  const d = keyDocFromExtract({
    ok: true,
    version: "v",
    model: "m",
    key: {
      found: true,
      groups: [
        {
          label: "Physics",
          entries: [
            { n: 1, value: "4", kind: "number" },
            { n: 2, value: "2035", kind: "option" },
            { n: 3, value: "Bonus", kind: "text" },
          ],
        },
      ],
      notes: "Two sets printed; used Set A.",
    },
  });
  eq(d.source, "image");
  eq(d.groups[0].label, "Physics");
  eq(d.groups[0].entries.map((e) => [e.kind, e.hint]), [["option", "number"], ["number", "option"], ["text", "text"]]);
  eq(d.notes, ["Note from the AI: Two sets printed; used Set A."]);
});

test("found:false, no groups, or junk → a doc with nothing in it", () => {
  eq(countEntries(keyDocFromExtract({ ok: true, key: { found: false, groups: [], notes: "" } })), 0);
  eq(countEntries(keyDocFromExtract(null)), 0);
  eq(countEntries(keyDocFromExtract({ key: { found: true, groups: "x" } })), 0);
  eq(keyDocFromExtract({ key: { found: true, groups: [], notes: "  " } }).notes, []);
});

test("accepts the bare key too, and drops entries with a bad n or value", () => {
  const d = keyDocFromExtract({
    found: true,
    groups: [{ label: null, entries: [{ n: 1, value: "3" }, { n: 0, value: "1" }, { n: 2, value: { x: 1 } }, { n: "3", value: "b" }] }],
    notes: "",
  });
  eq(d.groups[0].entries.map((e) => e.n), [1, 3]);
});

// ── 4. planAnswerKey strategies ──────────────────────────────────────────
console.log("\n--- 4. planAnswerKey: pairing the key with the paper ---");

/** The JEE screenshot: 1-75, choice answers as option numbers, numeric as values. */
function jeeKey() {
  const list = range(1, 75).map((n) => {
    if (n >= 46 && n <= 50) return [n, ["2035", "34", "0.5", "-3", "7"][n - 46], n === 50 ? "option" : "number"];
    if (n === 60) return [n, "1,3", "option"];
    return [n, String(((n - 1) % 4) + 1), "option"];
  });
  return doc([[null, list]], "image");
}

test("global: the 1-75 paper with one unlabelled group pairs by q_no", () => {
  const { sections, questions } = jeePaper();
  const plan = planAnswerKey(questions, sections, jeeKey());
  eq(plan.strategy, "global");
  eq(plan.error, null);
  eq(byId(plan, "j1").value, "0");
  eq(byId(plan, "j4").value, "3");
  eq(byId(plan, "j46").value, "2035");
  eq(byId(plan, "j49").value, "-3");
  eq(byId(plan, "j50").value, "7");
  eq(byId(plan, "j50").note, "the key printed it like an option number; this is a numeric question");
  eq(byId(plan, "j60").value, ["0", "2"]);
  eq(byId(plan, "j70").status, "excluded");
  eq(plan.counts, { set: 74, same: 0, conflict: 0, blank: 0, missing: 0, excluded: 1, unmatched: 0, matched: 75, retyped: 0 });
  eq(plan.rows.map((r) => r.question.q_no), range(1, 75), "rows in paper order");
});

test("global: answers beyond the paper are unmatched; questions the key skips are missing", () => {
  const { sections, questions } = jeePaper();
  const d = doc([[null, range(1, 90).filter((n) => n !== 40 && n !== 41).map((n) => [n, n >= 46 && n <= 50 ? "12" : "1"])]]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.unmatched.map((u) => u.n), range(76, 90));
  eq(plan.rows.filter((r) => r.status === "missing").map((r) => r.question.q_no), [40, 41]);
  eq(byId(plan, "j40").reason, "not in the key");
});

test("sections: the restart paper with labelled groups, matched by name", () => {
  const { sections, questions } = restartPaper();
  const d = doc([
    ["PHYSICS", range(1, 30).map((n) => [n, n >= 25 ? "12" : "1"])],
    ["Part B - Chemistry", range(1, 30).map((n) => [n, "2"])],
    ["Biology", range(1, 30).map((n) => [n, "3"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "sections");
  eq(plan.counts.set, 90);
  eq(byId(plan, "rP-1").value, "0");
  eq(byId(plan, "rP-25").value, "12");
  eq(byId(plan, "rC-7").value, "1", "label that only contains the section name");
  eq(byId(plan, "rB-30").value, "2");
  eq(plan.unmatched, []);
});

test("sections: labels that match nothing are paired by order when the counts are equal", () => {
  const { sections, questions } = restartPaper();
  const d = doc([
    ["Part I", range(1, 30).map((n) => [n, n >= 25 ? "5.5" : "4"])],
    ["Part II", range(1, 30).map((n) => [n, "3"])],
    ["Part III", range(1, 30).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "sections");
  eq(byId(plan, "rP-1").value, "3");
  eq(byId(plan, "rP-26").value, "5.5");
  eq(byId(plan, "rC-1").value, "2");
  eq(byId(plan, "rB-1").value, "1");
  eq(plan.counts.set, 90);
});

test("sections: a group that matches nothing → unmatched + note", () => {
  const { sections, questions } = restartPaper();
  const d = doc([
    ["Physics", range(1, 30).map((n) => [n, n >= 25 ? "12" : "1"])],
    ["Chemistry", range(1, 30).map((n) => [n, "2"])],
    ["Biology", range(1, 30).map((n) => [n, "3"])],
    ["Set B", range(1, 5).map((n) => [n, "4"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "sections");
  eq(plan.counts.set, 90);
  eq(plan.unmatched, range(1, 5).map((n) => ({ n, raw: "4", label: "Set B" })));
  ok(plan.notes.includes('Section "Set B" in the key does not match any section of this paper'), plan.notes.join(" | "));
  ok(problemLines(plan).includes('In the key under "Set B" but not in this paper: 1–5'), problemLines(plan).join(" | "));
});

test("sections: numbered 1..count inside a section of a global paper → by position", () => {
  const { sections, questions } = jeePaper();
  const d = doc([
    ["Physics", range(1, 25).map((n) => [n, n >= 21 ? "99" : "2"])],
    ["Chemistry", range(1, 25).map((n) => [n, "4"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "sections");
  eq(byId(plan, "j26").value, "1", "Physics 1 is paper Q26");
  eq(byId(plan, "j46").value, "99", "Physics 21 is paper Q46 (numeric)");
  eq(byId(plan, "j51").value, "3", "Chemistry 1 is paper Q51");
  eq(byId(plan, "j1").status, "missing", "Maths untouched");
});

test("sections: one labelled group naming a section of a global paper, by q_no", () => {
  const { sections, questions } = jeePaper();
  const d = doc([["Physics", range(26, 45).map((n) => [n, "2"])]]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "sections");
  eq(plan.counts.set, 20);
  eq(byId(plan, "j26").value, "1");
});

test("sections: \"Maths\" finds \"Mathematics\", \"GK\" finds \"General Knowledge\", \"Part C\" finds nothing", () => {
  const sections = [
    { id: "a", name: "Mathematics" },
    { id: "b", name: "General Knowledge" },
    { id: "c", name: "Part A" },
    { id: "d", name: "Part B" },
  ];
  const questions = sections.flatMap((s) => range(1, 3).map((n) => q(`${s.id}${n}`, s.id, n, "single")));
  const d = doc([
    ["Maths", [[1, "1"]]],
    ["GK", [[1, "2"]]],
    ["Part C", [[1, "3"]]],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "a1").value, "0");
  eq(byId(plan, "b1").value, "1");
  eq(byId(plan, "c1").status, "missing", "Part C is not Part A");
  eq(byId(plan, "d1").status, "missing", "Part C is not Part B");
  eq(plan.unmatched, [{ n: 1, raw: "3", label: "Part C" }]);
});

test("sections: one heading that covers two paper sections (Physics → Physics A + Physics B)", () => {
  const sections = [
    { id: "pa", name: "Physics Section A" },
    { id: "pb", name: "Physics Section B" },
    { id: "ca", name: "Chemistry Section A" },
  ];
  const questions = [
    ...range(1, 20).map((n) => q(`pa${n}`, "pa", n, "single")),
    ...range(21, 25).map((n) => q(`pb${n}`, "pb", n, "numeric")),
    ...range(1, 20).map((n) => q(`ca${n}`, "ca", n, "single")),
  ];
  const d = doc([
    ["Physics", range(1, 25).map((n) => [n, n > 20 ? "42" : "2"])],
    ["Chemistry", range(1, 20).map((n) => [n, "3"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "sections");
  eq(byId(plan, "pa1").value, "1");
  eq(byId(plan, "pb21").value, "42");
  eq(byId(plan, "ca20").value, "2");
  eq(plan.counts.set, 45);
  eq(plan.unmatched, []);
});

test("sections: two sets on a paper numbered straight through: the first set is read, the second is listed", () => {
  const { sections, questions } = jeePaper();
  const d = doc([
    ["Set A", range(1, 75).map((n) => [n, n >= 46 && n <= 50 ? "11" : "1"])],
    ["Set B", range(1, 75).map((n) => [n, n >= 46 && n <= 50 ? "22" : "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "j1").value, "0", "Set A used");
  eq(byId(plan, "j46").value, "11");
  eq(plan.unmatched.length, 75);
  ok(problemLines(plan).includes('In the key under "Set B" but not in this paper: 1–75'), problemLines(plan).join(" | "));
});

test("positional: restart paper, one group numbered 1-90", () => {
  const { sections, questions } = restartPaper();
  const d = doc([[null, range(1, 90).map((n) => [n, n >= 25 && n <= 30 ? "15" : "2"])]]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "positional");
  eq(byId(plan, "rP-1").entry.n, 1);
  eq(byId(plan, "rC-1").entry.n, 31);
  eq(byId(plan, "rB-30").entry.n, 90);
  eq(byId(plan, "rP-25").value, "15");
  eq(plan.counts.set, 90);
  ok(plan.notes.includes("Numbered the questions 1 to 90 straight through the sections"));
});

test("none: restart paper, one unlabelled group 1-30 → error, nothing set", () => {
  const { sections, questions } = restartPaper();
  const d = doc([[null, range(1, 30).map((n) => [n, "2"])]]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "none");
  eq(plan.error, RESTART_NO_HEADINGS_ERROR);
  eq(
    plan.error,
    'This paper restarts the numbering in each section, but the key has no section headings. Upload a key that shows the headings (or add "sections" to the JSON).',
  );
  eq(plan.rows.filter((r) => r.status === "set").length, 0);
  eq(plan.counts.set, 0);
});

test("an empty key or an empty paper is an error, not a plan", () => {
  const { sections, questions } = jeePaper();
  ok(planAnswerKey(questions, sections, { groups: [], source: "image", notes: [] }).error);
  ok(planAnswerKey([], sections, jeeKey()).error);
});

test("two unlabelled groups giving the same question: the last wins, noted", () => {
  const { sections, questions } = jeePaper();
  const d = doc([[null, [[1, "1"]]], [null, [[1, "2"]]]]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "j1").value, "1");
  ok(plan.notes.includes("Q1 appears twice in the key; the last one was used"), plan.notes.join(" | "));
});

// ── 5. valueFor ──────────────────────────────────────────────────────────
console.log("\n--- 5. valueFor: reading an answer through the question's type ---");

const single = q("s", "x", 1, "single");
const multi = q("m", "x", 2, "multi");
const numeric = q("n", "x", 3, "numeric");
const text = q("t", "x", 4, "text");
const E = (raw, hint) => makeEntry(1, raw, hint);

test("choice: a number no option has makes it a numeric question (the options go)", () => {
  const numericNow = { from: "single", to: "numeric", clearOptions: true };
  eq(valueFor(single, E("(2035)")), {
    ok: true,
    value: "2035",
    label: "2035",
    note: "becomes a numeric question; its 4 options are removed",
    retype: numericNow,
  });
  eq(valueFor(single, E("5")).value, "5", "a digit past the last option is the number 5");
  eq(valueFor(single, E("5")).retype, numericNow);
  eq(valueFor(single, E("0")).value, "0");
  eq(valueFor(single, E("0.5")).value, "0.5");
  eq(valueFor(single, E("-3")).value, "-3");
  eq(valueFor(single, E("3/4")).reason, 'key says "3/4", but this question has 4 options', "a fraction is no number the exam's box takes (see 14)");
  eq(valueFor({ ...single, answer_type: "multi" }, E("2035")).retype, { from: "multi", to: "numeric", clearOptions: true });
  eq(valueFor(single, E("1,5")), { ok: false, reason: 'key says "5", but this question has 4 options' }, "a list is not one number");
  eq(valueFor(single, E("4")).retype, undefined, "in range stays an option");
});

test("choice: letter beyond the options", () => {
  eq(valueFor(single, E("F")), { ok: false, reason: 'key says "F", but this question has 4 options' });
  eq(valueFor(single, E("d")).value, "3");
});

test("choice: a word on a choice question", () => {
  eq(valueFor(single, E("Bonus")), { ok: false, reason: 'key says "Bonus"' });
});

test("choice: two values on a single-choice question make it a multiple-answer question", () => {
  eq(valueFor(single, E("1,3")), {
    ok: true,
    value: ["0", "2"],
    label: "1, 3",
    note: "becomes a multiple-answer question; the key gives options 1 and 3",
    retype: { from: "single", to: "multi", clearOptions: false },
  });
  eq(valueFor(single, E("A, B, D")).value, ["0", "1", "3"]);
  eq(valueFor(single, E("A, B, D")).note, "becomes a multiple-answer question; the key gives options 1, 2 and 4");
  eq(valueFor(multi, E("1,3")).retype, undefined, "a multi question keeps its type");
  eq(valueFor(single, E("2 & 2")).value, "1", "the same option twice is one option");
});

test("choice: multi with \"1,3\" → [\"0\",\"2\"], sorted and de-duplicated", () => {
  eq(valueFor(multi, E("1,3")), { ok: true, value: ["0", "2"], label: "1, 3" });
  eq(valueFor(multi, E("3, 1, C")).value, ["0", "2"]);
  eq(valueFor(multi, E("2")).value, ["1"]);
});

test("choice: a Gemini 'number' hint in range is still an option, with no note", () => {
  eq(valueFor(single, E("4", "number")), { ok: true, value: "3", label: "4" });
  const ten = { ...single, options: range(1, 12).map((i) => `opt ${i}`) };
  eq(valueFor(ten, E("10")).value, "9", "a two-digit option number on a 12-option question");
});

test("numeric: \"(4)\" → \"4\" with a note; real numbers as printed", () => {
  eq(valueFor(numeric, E("(4)")), {
    ok: true,
    value: "4",
    label: "4",
    note: "the key printed it like an option number; this is a numeric question",
  });
  for (const v of ["2035", "0.5", "-3", "0", "10"]) eq(valueFor(numeric, E(v)), { ok: true, value: v, label: v });
  eq(
    valueFor(numeric, E("3/4")),
    { ok: false, reason: 'key says "3/4", but a numeric question cannot take a fraction' },
    "the exam screen's number box takes no slash, so a fraction is never written here (see 14)",
  );
});

test("numeric: a letter or a word is a conflict", () => {
  eq(valueFor(numeric, E("b")), { ok: false, reason: 'key says "b", but this is a numeric question with no options' });
  eq(valueFor(numeric, E("(b)")).reason, 'key says "b", but this is a numeric question with no options');
  eq(valueFor(numeric, E("Bonus")).reason, 'key says "Bonus", but this is a numeric question');
  eq(valueFor(numeric, E("Photosynthesis")).reason, 'key says "Photosynthesis", but this is a numeric question', "never a text question");
});

test("numeric: two values is a conflict", () => {
  eq(valueFor(numeric, E("1,3")), { ok: false, reason: "key gives two answers for a numeric question" });
});

test("text question stores the printed answer", () => {
  eq(valueFor(text, E("  Photosynthesis ")), { ok: true, value: "Photosynthesis", label: "Photosynthesis" });
  eq(valueFor(text, E("(2035)")).value, "2035", "a bracketed number loses its brackets");
  eq(valueFor(text, E("A, C")).value, "A, C");
});

test("choice question with no options yet", () => {
  const empty = { ...single, options: ["", "<p></p>", "<p>&nbsp;</p>", null] };
  eq(isChoice(empty), false);
  eq(valueFor(empty, E("2")), { ok: false, reason: "this question has no options yet" });
  eq(valueFor({ ...multi, options: [] }, E("2")).reason, "this question has no options yet");
});

test("the chosen option is empty", () => {
  const holes = { ...single, options: ["<p>a</p>", "<p>b</p>", "<p>c</p>", ""] };
  eq(valueFor(holes, E("4")), { ok: false, reason: "option 4 of this question is empty" });
});

test("an option that is only a picture counts as filled", () => {
  const pics = { ...single, options: ["", "", "", ""], option_image_urls: ["", "https://x/b.png", "", ""] };
  eq(isChoice(pics), true);
  eq(valueFor(pics, E("2")).value, "1");
  eq(valueFor(pics, E("1")).reason, "option 1 of this question is empty");
  const tag = { ...single, options: ['<img src="a.png">', "<p>b</p>"] };
  eq(valueFor(tag, E("1")).value, "0");
});

test("blank → status blank with \"key gives no answer\"", () => {
  eq(valueFor(single, E("-")), { ok: false, reason: "key gives no answer", blank: true });
  const { sections, questions } = jeePaper();
  const plan = planAnswerKey(questions, sections, doc([[null, [[12, "-"], [30, ""], [1, "2"]]]]));
  eq(byId(plan, "j12").status, "blank");
  eq(byId(plan, "j12").reason, "key gives no answer");
  eq(byId(plan, "j30").status, "blank");
  eq(byId(plan, "j12").value, undefined, "nothing to write");
});

test("an unknown answer type is a conflict, never a write", () => {
  eq(valueFor({ ...single, answer_type: "matrix" }, E("2")).ok, false);
});

// ── 6. same ──────────────────────────────────────────────────────────────
console.log("\n--- 6. same: the stored key already says this ---");

function planOne(question, raw) {
  return planAnswerKey([question], [{ id: question.section_id, name: "S" }], doc([[null, [[question.q_no, raw]]]])).rows[0];
}

test("stored \"3\" (index) vs key \"4\" on a choice question → same", () => {
  const r = planOne({ ...single, correct_answer: "3" }, "4");
  eq([r.status, r.oldLabel, r.newLabel], ["same", "4", "4"]);
});

test("stored legacy letter \"C\" vs key \"3\" → same", () => {
  eq(planOne({ ...single, correct_answer: "C" }, "3").status, "same");
});

test("stored option text vs key number → same when it resolves", () => {
  eq(planOne({ ...single, correct_answer: "third" }, "3").status, "same");
  eq(planOne({ ...single, correct_answer: "<b>third</b>" }, "3").status, "same");
  eq(planOne({ ...single, correct_answer: "third" }, "2").status, "set");
});

test("numeric \"5.0\" vs \"5\" → same; \"5\" vs \"6\" → set", () => {
  eq(planOne({ ...numeric, correct_answer: "5.0" }, "5").status, "same");
  eq(planOne({ ...numeric, correct_answer: ["5"] }, "(5)").status, "same", "array of one");
  const r = planOne({ ...numeric, correct_answer: "5" }, "6");
  eq([r.status, r.oldLabel, r.newLabel, r.value], ["set", "5", "6", "6"]);
});

test("multi [\"0\",\"2\"] vs \"3,1\" → same; vs \"1\" → set", () => {
  eq(planOne({ ...multi, correct_answer: ["0", "2"] }, "3,1").status, "same");
  eq(planOne({ ...multi, correct_answer: ["0", "2"] }, "1").status, "set");
});

test("no stored key → set, oldLabel null", () => {
  const r = planOne(single, "2");
  eq([r.status, r.oldLabel, r.value, r.newLabel], ["set", null, "1", "2"]);
});

test("text question compares the way the grader does", () => {
  eq(planOne({ ...text, correct_answer: "paris" }, "Paris").status, "same");
});

test("storedLabel: option numbers for choice, the value for typed questions", () => {
  eq(storedLabel({ ...multi, correct_answer: ["2", "0"] }), "1, 3");
  eq(storedLabel({ ...numeric, correct_answer: "2", options: OPTS4 }), "2", "stale options do not turn 2 into option 3");
  eq(storedLabel(single), null);
});

// ── 7. idempotence ───────────────────────────────────────────────────────
console.log("\n--- 7. planning a saved plan again sets nothing ---");

function applyPlan(questions, plan) {
  const byQ = new Map(plan.rows.filter((r) => r.status === "set").map((r) => [r.question.id, r.value]));
  return questions.map((x) => (byQ.has(x.id) ? { ...x, correct_answer: byQ.get(x.id) } : x));
}

test("global JEE paper", () => {
  const { sections, questions } = jeePaper();
  const key = jeeKey();
  const first = planAnswerKey(questions, sections, key);
  ok(first.counts.set > 0);
  const again = planAnswerKey(applyPlan(questions, first), sections, key);
  eq(again.counts.set, 0);
  eq(again.counts.same, first.counts.set);
});

test("restart paper, positional", () => {
  const { sections, questions } = restartPaper();
  const d = doc([[null, range(1, 90).map((n) => [n, n >= 25 && n <= 30 ? "1.50" : String((n % 4) + 1)])]]);
  const first = planAnswerKey(questions, sections, d);
  const again = planAnswerKey(applyPlan(questions, first), sections, d);
  eq(again.counts.set, 0);
  eq(again.counts.same, 90);
});

// ── 8. excluded ──────────────────────────────────────────────────────────
console.log("\n--- 8. excluded questions are never written ---");

test("an excluded question named by the key is 'excluded', counted as matched, never set", () => {
  const { sections, questions } = jeePaper();
  const plan = planAnswerKey(questions, sections, doc([[null, [[70, "2"], [71, "3"]]]]));
  const r = byId(plan, "j70");
  eq(r.status, "excluded");
  eq(r.value, undefined);
  eq(plan.counts.excluded, 1);
  eq(plan.counts.matched, 2);
  ok(!plan.rows.some((x) => x.status === "set" && x.question.is_excluded));
});

test("an excluded question the key does not name is not listed as missing", () => {
  const { sections, questions } = jeePaper();
  const plan = planAnswerKey(questions, sections, doc([[null, [[1, "2"]]]]));
  eq(byId(plan, "j70"), undefined);
  eq(plan.counts.missing, 73);
});

// ── 9. the words the creator reads ───────────────────────────────────────
console.log("\n--- 9. summaryLine and problemLines ---");

test("a plan with every status present", () => {
  const { sections, questions } = jeePaper();
  const qs = questions.map((x) => (x.id === "j2" ? { ...x, correct_answer: "1" } : x));
  const list = range(1, 75)
    .filter((n) => n !== 40 && n !== 41)
    .map((n) => {
      if (n === 22) return [n, "(2035)"];
      if (n === 12 || n === 30) return [n, "-"];
      if (n >= 46 && n <= 50) return [n, "12"];
      return [n, "2"];
    });
  const d = doc([[null, [...list, ...range(76, 90).map((n) => [n, "1"])]]], "image");
  d.notes = ["Note from the AI: the last row was cut off."];
  const plan = planAnswerKey(qs, sections, d);
  eq(plan.counts, { set: 69, same: 1, conflict: 0, blank: 2, missing: 2, excluded: 1, unmatched: 15, matched: 73, retyped: 1 });
  eq(summaryLine(plan), "Found 88 answers. 69 will change, 1 already the same, 4 need a look.");
  eq(retypeLine(plan), "1 of these also changes the question's type or options to match the key; its note says how.");
  eq(byId(plan, "j22").retype, { from: "single", to: "numeric", clearOptions: true }, "2035 on a four-option question");
  eq(problemLines(plan), [
    "Key gives no answer: Q12, Q30",
    "Not in the key: Q40, Q41",
    "In the key but not in this paper: 76–90",
    "Excluded from scoring, left as is: Q70",
    "Note from the AI: the last row was cut off.",
  ]);
});

test("zero parts are dropped; one is singular", () => {
  const { sections, questions } = jeePaper();
  const one = planAnswerKey(questions, sections, doc([[null, [[1, "2"]]]]));
  eq(summaryLine(one), "Found 1 answer. 1 will change, 73 need a look.");
  const same = planAnswerKey(
    questions.map((x) => (x.id === "j1" ? { ...x, correct_answer: "1" } : x)).filter((x) => x.id === "j1"),
    sections,
    doc([[null, [[1, "2"]]]]),
  );
  eq(summaryLine(same), "Found 1 answer. 1 already the same.");
  const conflictOnly = planAnswerKey(questions.filter((x) => x.id === "j1"), sections, doc([[null, [[1, "F"]]]]));
  eq(summaryLine(conflictOnly), "Found 1 answer. 1 needs a look.");
  eq(problemLines(conflictOnly), ['Q1: key says "F", but this question has 4 options.'], "one section: no section name");
  eq(retypeLine(conflictOnly), null, "no type changes: no line");
});

test("restart paper: grouped lines name the section", () => {
  const { sections, questions } = restartPaper();
  const d = doc([
    ["Physics", range(1, 30).filter((n) => n > 5).map((n) => [n, n >= 25 ? "12" : "1"])],
    ["Chemistry", range(1, 30).map((n) => [n, n === 3 ? "-" : "2"])],
    ["Biology", range(1, 30).map((n) => [n, "3"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  const lines = problemLines(plan);
  ok(lines.includes("Key gives no answer: Chemistry Q3"), lines.join(" | "));
  ok(lines.includes("Not in the key: Physics Q1–Q5"), lines.join(" | "));
});

// ── 10. compactRanges and nameKey ────────────────────────────────────────
console.log("\n--- 10. compactRanges and nameKey ---");

test("compactRanges([1,2,3,7,10,11,12]) === \"1–3, 7, 10–12\"", () => {
  eq(compactRanges([1, 2, 3, 7, 10, 11, 12]), "1–3, 7, 10–12");
});

test("compactRanges: unsorted, duplicates, pairs, prefix, empty", () => {
  eq(compactRanges([12, 11, 10, 3, 3, 1, 2]), "1–3, 10–12");
  eq(compactRanges([40, 41], "Q"), "Q40, Q41");
  eq(compactRanges([1, 2, 3], "Q"), "Q1–Q3");
  eq(compactRanges([]), "");
});

test("nameKey: case, punctuation and spacing do not matter", () => {
  eq(nameKey("PART A — Physics"), "partaphysics");
  eq(nameKey(" Physics "), nameKey("physics"));
});

// ── 11. hostile review (2026-12-17) ──────────────────────────────────────
console.log("\n--- 11. cases a hostile review found ---");

test("a section with a deleted question and a cut-off key pairs by q_no, never shifted by one", () => {
  // Physics 1-30 with Q5 deleted (29 questions), the key stops at 25. Reading
  // it "by position" would give key 6 to Q7, key 7 to Q8… every one wrong.
  const sections = [
    { id: "P", name: "Physics" },
    { id: "C", name: "Chemistry" },
  ];
  const questions = [
    ...range(1, 30).filter((n) => n !== 5).map((n) => q(`P${n}`, "P", n, "single")),
    ...range(1, 30).map((n) => q(`C${n}`, "C", n, "single")),
  ];
  const d = doc([
    ["Physics", range(1, 25).map((n) => [n, String((n % 4) + 1)])],
    ["Chemistry", range(1, 30).map((n) => [n, "1"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "P6").entry.n, 6);
  eq(byId(plan, "P25").entry.n, 25);
  eq(byId(plan, "P26").status, "missing");
  eq(plan.unmatched, [{ n: 5, raw: "2", label: "Physics" }]);
});

test("a typographic minus or dash before a number is a minus sign", () => {
  eq(parseAnswerValue("−3"), { values: ["-3"], kind: "number" });
  eq(parseAnswerValue("(–0.5)"), { values: ["-0.5"], kind: "number" });
  eq(parseAnswerValue("−"), { values: [], kind: "blank" });
  eq(valueFor(numeric, E("−3")), { ok: true, value: "-3", label: "-3" });
});

test("Bonus / Dropped on a text question is a conflict, never stored as the answer", () => {
  eq(valueFor(text, E("Bonus")), { ok: false, reason: 'key says "Bonus"' });
  eq(valueFor(text, E("(Dropped)")).ok, false);
  eq(valueFor(text, E("None")).value, "None", "a real word answer is still stored");
});

test("the prompt's own \"All\" section is no heading (never matched into a section by name)", () => {
  const sections = [
    { id: "a", name: "Mathematics" },
    { id: "b", name: "General Awareness (All India)" },
  ];
  const questions = [...range(1, 5).map((n) => q(`a${n}`, "a", n, "single")), ...range(6, 10).map((n) => q(`b${n}`, "b", n, "single"))];
  const plan = planAnswerKey(questions, sections, doc([["All", range(1, 10).map((n) => [n, "2"])]]));
  eq(plan.strategy, "global");
  eq(plan.counts.set, 10);
  eq(plan.unmatched, []);
});

test("a numeric question whose key came as an option-looking digit is SET with the note (image road)", () => {
  const { sections, questions } = jeePaper();
  const d = keyDocFromExtract({ key: { found: true, groups: [{ label: null, entries: [{ n: 47, value: "4", kind: "option" }] }], notes: "" } });
  const r = byId(planAnswerKey(questions, sections, d), "j47");
  eq([r.status, r.value, r.note], ["set", "4", "the key printed it like an option number; this is a numeric question"]);
});

test("JSON after prose that has brackets of its own", () => {
  const a = parseAnswerKeyJson('I read it as {"answers": {"1": 4, "2": 3}}, though {x} was odd.');
  ok(a.ok, JSON.stringify(a));
  eq(countEntries(a.doc), 2);
  const b = parseAnswerKeyJson('Answers for [1] below: {"answers": {"1": 4, "2": 3, "3": 1}}');
  ok(b.ok, JSON.stringify(b));
  eq(b.doc.groups[0].entries.map((e) => [e.n, e.raw]), [[1, "4"], [2, "3"], [3, "1"]]);
});

test("a cut-off reply keeps the sections after the last closing bracket", () => {
  const r = parseAnswerKeyJson('{"sections":[{"name":"P","answers":{"1":4}},{"name":"C","answers":{"1":2,"2":3');
  ok(r.ok, JSON.stringify(r));
  eq(r.doc.groups.map((g) => [g.label, g.entries.length]), [["P", 1], ["C", 2]]);
});

test("two sets on a TWO-section paper are never paired by order (no Set A for Maths + Set B for Physics)", () => {
  const sections = [
    { id: "M", name: "Mathematics" },
    { id: "P", name: "Physics" },
  ];
  const questions = [...range(1, 30).map((n) => q(`M${n}`, "M", n, "single")), ...range(31, 60).map((n) => q(`P${n}`, "P", n, "single"))];
  const d = doc([
    ["Set A", range(1, 60).map((n) => [n, "1"])],
    ["Set B", range(1, 60).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "M1").value, "0", "Set A");
  eq(byId(plan, "P40").value, "0", "Set A too, never Set B");
  eq(plan.unmatched.length, 60);
  ok(problemLines(plan).includes('In the key under "Set B" but not in this paper: 1–60'), problemLines(plan).join(" | "));
  // Part I / Part II that DO fit their sections are still paired by order.
  const parts = doc([
    ["Part I", range(1, 30).map((n) => [n, "3"])],
    ["Part II", range(1, 30).map((n) => [n, "4"])],
  ]);
  const p2 = planAnswerKey(questions, sections, parts);
  eq([byId(p2, "M1").value, byId(p2, "P31").value], ["2", "3"]);
});

test("prose after a broken reply is never read as answers", () => {
  const r = parseAnswerKeyJson('{"answers": {"1": 4, "2": 3,}}\nHope this helps.\nAsk me {anything.\nBye now.');
  ok(r.ok, JSON.stringify(r));
  eq(r.doc.groups[0].entries.map((e) => [e.n, e.raw]), [[1, "4"], [2, "3"]]);
});

test("stray brackets on both sides of the JSON: the real block wins", () => {
  const r = parseAnswerKeyJson('Set [1]: {"answers": {"1": 4, "2": 3}} (see {x})');
  ok(r.ok, JSON.stringify(r));
  eq(r.doc.groups[0].entries.map((e) => [e.n, e.raw]), [[1, "4"], [2, "3"]]);
});

test("a cut-off [n, value] list: the half pair is not read as an answer", () => {
  const r = parseAnswerKeyJson("[[1,4],[2,3],[3");
  ok(r.ok, JSON.stringify(r));
  eq(r.doc.groups[0].entries.map((e) => [e.n, e.raw]), [[1, "4"], [2, "3"]]);
  const c = parseAnswerKeyJson('Key [Set A]: {"sections":[{"name":"P","answers":{"1":4}},{"name":"C","answers":{"1":2,"2":3');
  ok(c.ok, JSON.stringify(c));
  eq(c.doc.groups.map((g) => [g.label, g.entries.length]), [["P", 1], ["C", 2]]);
});

test("question numbers as \" 12 \", \"12.\" and \"Q12\" are read as 12", () => {
  const r = parseAnswerKeyJson('{"answers": {" 12 ": 1, "13.": 2, "Q14": 3, "Q. 15": 4}}');
  ok(r.ok);
  eq(r.doc.groups[0].entries.map((e) => e.n), [12, 13, 14, 15]);
});

// ── 12. the key changes the type ─────────────────────────────────────────
// The owner's 2026-12-17 report: a JEE paper imported through "Paste from
// ChatGPT" holds every numeric question as a PLACEHOLDER MCQ (answer_type
// "single", the two sentinel options, no answer). The uploaded key said "34"
// and the review listed 14 rows as 'key says "34", but this question has 2
// options', saving nothing. Ruled: the key overrides the type.
console.log("\n--- 12. the key changes the question's type ---");

const SENTINELS = ["[Manual entry needed — unsupported type in v1]", "[See PDF Q21 for the actual answer]"];
const placeholder = q("ph", "x", 21, "single", { options: SENTINELS });
const NUMERIC_NOW = { from: "single", to: "numeric", clearOptions: true };
const TEXT_NOW = { from: "single", to: "text", clearOptions: true };

test("isPlaceholder: the import's two sentinel options, in any dress", () => {
  ok(isPlaceholder(placeholder));
  ok(isPlaceholder({ ...placeholder, answer_type: "multi" }));
  ok(isPlaceholder({ ...placeholder, options: SENTINELS.map((s) => `<p>${s}</p>`) }), "rich-text wrapped");
  ok(isPlaceholder({ ...placeholder, options: ["[Manual entry needed &mdash; unsupported type in v1]", "[See PDF Q7 for the actual answer]"] }), "entity dash");
  ok(isPlaceholder({ ...placeholder, options: ["[manual entry needed - unsupported type in v1]", "[SEE PDF Q 7 FOR THE ACTUAL ANSWER]"] }), "case, hyphen, space");
  ok(isPlaceholder({ ...placeholder, options: [SENTINELS[1], SENTINELS[0]] }), "either order");
  eq(isPlaceholder({ ...placeholder, options: [SENTINELS[0], "<p>b</p>"] }), false, "one sentinel is a real option list");
  eq(isPlaceholder({ ...placeholder, options: ["<p>a</p>", "<p>b</p>"] }), false);
  eq(isPlaceholder({ ...placeholder, answer_type: "numeric" }), false, "a typed question is not a placeholder");
  eq(isPlaceholder(null), false);
  eq(isChoice(placeholder), true, "to the grid it still looks like a choice question");
});

test("placeholder: a number is the answer to type, never an option number", () => {
  eq(valueFor(placeholder, E("34")), {
    ok: true,
    value: "34",
    label: "34",
    note: "becomes a numeric question; its 2 placeholder options are removed",
    retype: NUMERIC_NOW,
  });
  eq(valueFor(placeholder, E("(4)")).value, "4", '"(4)" on a placeholder is the number 4');
  eq(valueFor(placeholder, E("(4)")).retype, NUMERIC_NOW);
  eq(valueFor(placeholder, E("2")).value, "2", "a key of 2 never ticks the second sentinel");
  for (const v of ["2035", "0.5", "-3", "0", "216"]) eq(valueFor(placeholder, E(v)).value, v, v);
  eq(valueFor(placeholder, E("3/4")).retype, TEXT_NOW, "a fraction makes a text question (see 14)");
  eq(valueFor(placeholder, E("4", "option")).retype, NUMERIC_NOW, "whatever Gemini's hint says");
});

test("placeholder: anything else is a text answer, as a candidate types it", () => {
  eq(valueFor(placeholder, E("True")), {
    ok: true,
    value: "True",
    label: "True",
    note: "becomes a text question; its 2 placeholder options are removed",
    retype: TEXT_NOW,
  });
  eq(valueFor(placeholder, E("(b)")).value, "b", "brackets off");
  eq(valueFor(placeholder, E("A-PS, B-Q, C-PR")).value, "A-PS, B-Q, C-PR", "a match answer as printed");
  eq(valueFor(placeholder, E("1,3")).value, "1,3", "two numbers as printed");
  eq(valueFor(placeholder, E("Bonus")), { ok: false, reason: 'key says "Bonus"' }, "a verdict word is never an answer");
  eq(valueFor(placeholder, E("-")).blank, true);
});

test("a choice question with no options yet: a plain number is typed, labels wait for the options", () => {
  const empty = { ...single, options: ["", "", "", ""] };
  eq(valueFor(empty, E("2035")), {
    ok: true,
    value: "2035",
    label: "2035",
    note: "becomes a numeric question",
    retype: NUMERIC_NOW,
  });
  eq(valueFor(empty, E("0.5")).retype, NUMERIC_NOW);
  eq(valueFor(empty, E("2")).reason, "this question has no options yet");
  eq(valueFor(empty, E("b")).reason, "this question has no options yet");
  eq(valueFor(empty, E("1,3")).reason, "this question has no options yet");
  eq(valueFor(empty, E("Photosynthesis")).reason, "this question has no options yet");
  eq(valueFor(empty, E("Bonus")).reason, 'key says "Bonus"');
});

test("a word on a choice question with real options is still a conflict", () => {
  eq(valueFor(single, E("Photosynthesis")), { ok: false, reason: 'key says "Photosynthesis"' });
  eq(valueFor(single, E("10, 12")).reason, 'key says "10, 12"');
});

test("numeric or text question WITH options: an option label makes it a choice question", () => {
  const numericWithOptions = { ...numeric, options: OPTS4 };
  eq(valueFor(numericWithOptions, E("(4)")), {
    ok: true,
    value: "3",
    label: "4",
    note: "becomes a single-choice question; the key gives option 4",
    retype: { from: "numeric", to: "single", clearOptions: false },
  });
  eq(valueFor(numericWithOptions, E("b")).value, "1");
  eq(valueFor(numericWithOptions, E("1,3")), {
    ok: true,
    value: ["0", "2"],
    label: "1, 3",
    note: "becomes a multiple-answer question; the key gives options 1 and 3",
    retype: { from: "numeric", to: "multi", clearOptions: false },
  });
  eq(
    valueFor(numericWithOptions, E("5")).retype,
    { from: "numeric", to: "numeric", clearOptions: true },
    'a number past the options is the answer, as "5" is on a choice question; the leftover options go (see 15)',
  );
  eq(valueFor(numericWithOptions, E("1,5")).reason, 'key says "5", but this question has 4 options', "a list naming an option past the last is still a conflict");
  eq(
    valueFor(numericWithOptions, E("2035")),
    {
      ok: true,
      value: "2035",
      label: "2035",
      note: "its 4 options are removed; a numeric question has no options",
      retype: { from: "numeric", to: "numeric", clearOptions: true },
    },
    "a real number stays numeric, and the leftover options go (see 14)",
  );
  eq(valueFor(numericWithOptions, E("Bonus")).reason, 'key says "Bonus", but this is a numeric question');
  const holes = { ...numeric, options: ["<p>a</p>", "", "", ""] };
  eq(valueFor(holes, E("2")).reason, "option 2 of this question is empty");
  const textWithOptions = { ...text, options: OPTS4 };
  eq(valueFor(textWithOptions, E("b")).retype, { from: "text", to: "single", clearOptions: false });
  eq(valueFor(textWithOptions, E("2035")), {
    ok: true,
    value: "2035",
    label: "2035",
    note: "its 4 options are removed; a text question has no options",
    retype: { from: "text", to: "text", clearOptions: true },
  });
  eq(valueFor(textWithOptions, E("Photosynthesis")).value, "Photosynthesis");
  eq(valueFor(textWithOptions, E("Photosynthesis")).retype, { from: "text", to: "text", clearOptions: true }, "the leftover options go (see 14)");
});

test("numeric or text question WITHOUT options keeps today's reading", () => {
  eq(valueFor(numeric, E("(4)")).retype, undefined);
  eq(valueFor(numeric, E("(4)")).note, "the key printed it like an option number; this is a numeric question");
  eq(valueFor(numeric, E("1,3")).reason, "key gives two answers for a numeric question");
  eq(valueFor(text, E("b")), { ok: true, value: "b", label: "b" });
  eq(valueFor(text, E("A, C")).value, "A, C");
});

test("a change of type is always a change, never 'already the same'", () => {
  const ticked = { ...placeholder, correct_answer: "0" };
  const r = planOne(ticked, "1");
  eq([r.status, r.value, r.oldLabel, r.newLabel], ["set", "1", "1", "1"]);
  eq(r.retype, NUMERIC_NOW);
  const numericStoringIndex = { ...numeric, options: OPTS4, correct_answer: "3" };
  eq(planOne(numericStoringIndex, "4").status, "set");
  eq(planOne({ ...single, correct_answer: ["0", "2"] }, "1,3").status, "set", "single storing two indexes, key gives both");
});

test("retypeLine counts the rows that change type", () => {
  const paper = [placeholder, { ...placeholder, id: "ph2", q_no: 22 }, { ...single, q_no: 1 }];
  const secs = [{ id: "x", name: "S" }];
  const two = planAnswerKey(paper, secs, doc([[null, [[21, "34"], [22, "2035"], [1, "3"]]]]));
  eq(two.counts.retyped, 2);
  eq(two.counts.set, 3);
  eq(retypeLine(two), "2 of these also change the question's type or options to match the key; their notes say how.");
  const one = planAnswerKey(paper, secs, doc([[null, [[21, "34"], [1, "3"]]]]));
  eq(retypeLine(one), "1 of these also changes the question's type or options to match the key; its note says how.");
  const none = planAnswerKey(paper, secs, doc([[null, [[1, "3"]]]]));
  eq(none.counts.retyped, 0);
  eq(retypeLine(none), null);
  eq(summaryLine(two), "Found 3 answers. 3 will change.", "the summary line is unchanged");
});

/** The owner's paper: three sections numbered 1-25 each; the printed key 1-75 straight through. */
function ownerPaper() {
  const sections = [
    { id: "oM", name: "Mathematics" },
    { id: "oP", name: "Physics" },
    { id: "oC", name: "Chemistry" },
  ];
  // MathonGo, JEE Main 2025 (22 Jan Shift 1), as the screenshot printed it.
  const printed = (
    "4 3 2 1 4 2 3 1 1 1 2 1 2 4 2 4 2 2 2 2 34 2035 16 34 216 " +
    "3 2 4 1 4 2 4 4 4 1 4 3 4 3 3 2 4 2 1 4 8 4 90 40 5 " +
    "2 2 3 4 3 3 2 4 2 2 1 1 3 3 1 2 3 4 4 3 6 69 154 45 20"
  ).split(" ");
  const questions = [];
  for (let n = 1; n <= 75; n++) {
    const sec = n <= 25 ? "oM" : n <= 50 ? "oP" : "oC";
    const qNo = ((n - 1) % 25) + 1;
    const key = printed[n - 1];
    if (n === 25) {
      // The one numeric question the creator had already fixed by hand.
      questions.push(q(`o${n}`, sec, qNo, "numeric", { correct_answer: "216" }));
    } else if (qNo >= 21) {
      questions.push(q(`o${n}`, sec, qNo, "single", { options: [SENTINELS[0], `[See PDF Q${qNo} for the actual answer]`] }));
    } else {
      questions.push(q(`o${n}`, sec, qNo, "single", { correct_answer: String(Number(key) - 1) }));
    }
  }
  const key = doc([[null, printed.map((v, i) => [i + 1, `(${v})`])]], "image");
  return { sections, questions, key };
}

test("the owner's paper: 14 placeholders become numeric questions, 61 already the same, nothing to look at", () => {
  const { sections, questions, key } = ownerPaper();
  const plan = planAnswerKey(questions, sections, key);
  eq(plan.strategy, "positional");
  eq(plan.error, null);
  eq(plan.counts, { set: 14, same: 61, conflict: 0, blank: 0, missing: 0, excluded: 0, unmatched: 0, matched: 75, retyped: 14 });
  eq(summaryLine(plan), "Found 75 answers. 14 will change, 61 already the same.");
  eq(retypeLine(plan), "14 of these also change the question's type or options to match the key; their notes say how.");
  eq(problemLines(plan), ["Numbered the questions 1 to 75 straight through the sections"]);
  const changed = plan.rows.filter((r) => r.status === "set");
  eq(changed.map((r) => `${r.sectionName} Q${r.question.q_no}=${r.value}`), [
    "Mathematics Q21=34", "Mathematics Q22=2035", "Mathematics Q23=16", "Mathematics Q24=34",
    "Physics Q21=8", "Physics Q22=4", "Physics Q23=90", "Physics Q24=40", "Physics Q25=5",
    "Chemistry Q21=6", "Chemistry Q22=69", "Chemistry Q23=154", "Chemistry Q24=45", "Chemistry Q25=20",
  ]);
  ok(changed.every((r) => r.retype && r.retype.to === "numeric" && r.retype.clearOptions && r.oldLabel === null));
  ok(changed.every((r) => r.note === "becomes a numeric question; its 2 placeholder options are removed"));
  eq(byId(plan, "o25").status, "same", "Maths Q25 was already numeric 216");
  eq(byId(plan, "o47").value, "4", 'Physics Q22 "(4)" is the number 4 on a placeholder, not option 4');
});

test("the owner's paper, saved, then the same key again: nothing to save", () => {
  const { sections, questions, key } = ownerPaper();
  const first = planAnswerKey(questions, sections, key);
  const saved = questions.map((x) => {
    const r = byId(first, x.id);
    if (!r || r.status !== "set") return x;
    return r.retype
      ? { ...x, answer_type: r.retype.to, correct_answer: r.value, options: null, option_image_urls: null }
      : { ...x, correct_answer: r.value };
  });
  const again = planAnswerKey(saved, sections, key);
  eq(again.counts, { set: 0, same: 75, conflict: 0, blank: 0, missing: 0, excluded: 0, unmatched: 0, matched: 75, retyped: 0 });
  eq(summaryLine(again), "Found 75 answers. 75 already the same.");
  eq(retypeLine(again), null);
});

// ── 13. hostile review of the type change (2026-12-17) ──────────────────
console.log("\n--- 13. hostile review: the key changes the type ---");

test("a placeholder becoming a text question keeps a value's inner brackets", () => {
  // "(x+1)(x-1)" is one answer, not "(" + "x+1)(x-1" + ")": stripping the
  // first and last character saved "x+1)(x-1", which no candidate types.
  eq(valueFor(placeholder, E("(x+1)(x-1)")).value, "(x+1)(x-1)");
  eq(valueFor(placeholder, E("(1)(3)")).value, "(1)(3)");
  eq(valueFor(placeholder, E("(a) or (b)")).value, "(a) or (b)");
  eq(valueFor(placeholder, E("((b))")).value, "(b)", "one outer pair comes off, not two");
  eq(valueFor(placeholder, E("[b]")).value, "b");
  eq(valueFor(placeholder, E("(True).")).value, "True");
  eq(valueFor(single, E("(x+1)(x-1)")).reason, 'key says "(x+1)(x-1)"', "the conflict quotes the whole answer");
  eq(valueFor(numeric, E("(1)(3)")).reason, 'key says "(1)(3)", but this is a numeric question');
});

test("a placeholder saved as a text question, then the same key again: already the same", () => {
  const secs = [{ id: "x", name: "S" }];
  for (const raw of ["(b)", "(True)", "True.", "[b]", "(x+1)(x-1)", "Ans: True", "क"]) {
    const first = planAnswerKey([placeholder], secs, doc([[null, [[21, raw]]]]));
    const r = first.rows[0];
    eq([r.status, r.retype && r.retype.to], ["set", "text"], raw);
    const saved = { ...placeholder, answer_type: "text", correct_answer: r.value, options: null };
    const again = planAnswerKey([saved], secs, doc([[null, [[21, raw]]]])).rows[0];
    eq([again.status, again.value], ["same", r.value], `${raw} planned twice`);
  }
  eq(valueFor(placeholder, E("Ans: True")).value, "True", "the printed label in front is not the answer");
  eq(valueFor(text, E("(b)")).value, "b", "a text question reads one value the same way");
  eq(valueFor(text, E("(True)")).value, "True");
});

test("placeholders in other dress: no space round the dash, a double hyphen, mojibake, full-width brackets", () => {
  const hint = "[See PDF Q7 for the actual answer]";
  for (const primary of [
    "[Manual entry needed—unsupported type in v1]",
    "[Manual entry needed -- unsupported type in v1]",
    "[Manual entry needed â€” unsupported type in v1]",
    "<p>[Manual entry needed&nbsp;—&nbsp;unsupported type in v1]</p>",
    "［Manual entry needed — unsupported type in v1］",
  ]) {
    const ph = { ...placeholder, options: [primary, hint] };
    ok(isPlaceholder(ph), primary);
    // Unrecognised, a key of "2" ticked the second sentinel as the answer.
    eq(valueFor(ph, E("2")).retype, NUMERIC_NOW, primary);
  }
  eq(isPlaceholder({ ...placeholder, options: ["[Manual entry needed for this reaction]", hint] }), false, "a real option that only starts the same");
  eq(isPlaceholder({ ...placeholder, options: ["Manual entry needed — unsupported type in v1", "See PDF Q7 for the actual answer"] }), false, "no brackets, not the sentinel");
});

// ── 14. after the review: fractions and leftover options ─────────────────
// The readers' review (2026-12-17): the exam screen's number box is an
// <input type="number">, which takes no slash, and it shows a row's options
// whenever it has any, whatever the type says.
console.log("\n--- 14. fractions and leftover options ---");

test("a fraction makes a text question, never a numeric one: the number box cannot take a slash", () => {
  eq(valueFor(placeholder, E("3/4")), {
    ok: true,
    value: "3/4",
    label: "3/4",
    note: "becomes a text question; its 2 placeholder options are removed",
    retype: TEXT_NOW,
  });
  const empty = { ...single, options: ["", "", "", ""] };
  eq(valueFor(empty, E("3/4")).retype, TEXT_NOW, "options still to come: the same");
  eq(valueFor(empty, E("3/4")).note, "becomes a text question");
  eq(valueFor(single, E("3/4")), { ok: false, reason: 'key says "3/4", but this question has 4 options' }, "on real options it settles nothing");
  const noFraction = 'key says "3/4", but a numeric question cannot take a fraction';
  eq(valueFor(numeric, E("3/4")), { ok: false, reason: noFraction }, "a numeric question does not take a fraction: Need a look, not a key no student can give");
  eq(valueFor({ ...numeric, options: OPTS4 }, E("3/4")).reason, noFraction, "leftover options or not");
  eq(valueFor({ ...numeric, options: SENTINELS }, E("3/4")).reason, noFraction, "sentinel options or not");
  eq(valueFor(numeric, E("(3/4)")).reason, noFraction, "with the key's brackets");
  for (const v of ["2035", "0.5", "-3", "0", "216", ".5", "+7"]) eq(valueFor(placeholder, E(v)).retype, NUMERIC_NOW, v);
  const secs = [{ id: "x", name: "S" }];
  const saved = { ...placeholder, answer_type: "text", correct_answer: "3/4", options: null };
  eq(planAnswerKey([saved], secs, doc([[null, [[21, "3/4"]]]])).rows[0].status, "same", "the same key after the save");
});

test("a numeric or text question that still has options: the key's answer removes them", () => {
  // The question editor keeps the options when a type is switched by hand.
  const leftovers = { ...numeric, options: ["<p>a</p>", "<p>b</p>", "<p>c</p>", "<p>d</p>"], correct_answer: "34" };
  eq(valueFor(leftovers, E("34")), {
    ok: true,
    value: "34",
    label: "34",
    note: "its 4 options are removed; a numeric question has no options",
    retype: { from: "numeric", to: "numeric", clearOptions: true },
  });
  eq(valueFor(leftovers, E("2035")).retype, { from: "numeric", to: "numeric", clearOptions: true });
  eq(valueFor(leftovers, E("(3)")).retype, { from: "numeric", to: "single", clearOptions: false }, "an option label still picks an option");
  eq(
    valueFor(leftovers, E("b")),
    { ok: true, value: "1", label: "2", note: "becomes a single-choice question; the key gives option 2", retype: { from: "numeric", to: "single", clearOptions: false } },
    "a letter in range picks that option (was only 'no reason', which any ok result passes)",
  );
  eq(valueFor(leftovers, E("F")).reason, 'key says "F", but this question has 4 options', "a letter past the options is still a conflict");
  eq(valueFor(leftovers, E("Bonus")).reason, 'key says "Bonus", but this is a numeric question');
  const byHand = { ...numeric, options: SENTINELS, correct_answer: "34" };
  eq(valueFor(byHand, E("34")).note, "its 2 placeholder options are removed; a numeric question has no options", "a placeholder switched to numeric by hand");
  const textLeft = { ...text, options: ["<p>a</p>", "<p>b</p>"], correct_answer: "Delhi" };
  eq(valueFor(textLeft, E("Delhi")), {
    ok: true,
    value: "Delhi",
    label: "Delhi",
    note: "its 2 options are removed; a text question has no options",
    retype: { from: "text", to: "text", clearOptions: true },
  });
  eq(valueFor(textLeft, E("34")).retype, { from: "text", to: "text", clearOptions: true }, "a number on a text question is text");
  eq(
    valueFor({ ...numeric, options: ["", "", "", ""] }, E("34")),
    {
      ok: true,
      value: "34",
      label: "34",
      note: "its 4 empty options are removed; a numeric question has no options",
      retype: { from: "numeric", to: "numeric", clearOptions: true },
    },
    "blank option slots are removed too: the exam screen draws any slot as a choice (ExamSimulator hasOptions = options.length > 0)",
  );
  eq(valueFor({ ...text, options: ["", ""] }, E("Delhi")).note, "its 2 empty options are removed; a text question has no options");
  eq(valueFor({ ...numeric, options: ["<p>a</p>", "", "", ""] }, E("34")).note, "its 4 options are removed; a numeric question has no options", "one filled slot: plain options");
  eq(valueFor({ ...numeric, options: null }, E("34")).retype, undefined);
  eq(valueFor({ ...numeric, options: [], option_image_urls: ["x.png"] }, E("34")).retype, undefined, "a picture with no option slot is not an option");
  eq(valueFor({ ...numeric, options: ["", ""], option_image_urls: ["x.png", null] }, E("34")).note, "its 2 options are removed; a numeric question has no options", "an option that is only a picture is one");
});

test("leftover options: planned as a change even when the answer is the same, and the same after the save", () => {
  const secs = [{ id: "x", name: "S" }];
  const leftovers = { ...numeric, options: ["<p>a</p>", "<p>b</p>", "<p>c</p>", "<p>d</p>"], correct_answer: "34" };
  const first = planAnswerKey([leftovers], secs, doc([[null, [[3, "34"]]]]));
  eq([first.rows[0].status, first.rows[0].oldLabel, first.rows[0].newLabel, first.counts.retyped], ["set", "34", "34", 1]);
  eq(summaryLine(first), "Found 1 answer. 1 will change.");
  eq(retypeLine(first), "1 of these also changes the question's type or options to match the key; its note says how.");
  const saved = { ...leftovers, options: null, option_image_urls: null };
  const again = planAnswerKey([saved], secs, doc([[null, [[3, "34"]]]]));
  eq([again.rows[0].status, again.counts.retyped], ["same", 0]);
  eq(retypeLine(again), null);
});

// ── 15. second hostile pass (2026-12-17 evening) ────────────────────────
console.log("\n--- 15. second hostile pass: sentinel options on a typed question ---");

test("a placeholder switched to numeric or text by hand: an option-like key is the answer, never a sentinel ticked", () => {
  // The question editor keeps the two sentinel options when a placeholder's
  // type is switched by hand. Read as real options, "2" made the row a
  // single-choice question with "[See PDF Q21 for the actual answer]" as its
  // answer, and the same key planned again changed it once more.
  const numericByHand = { ...numeric, options: SENTINELS };
  eq(valueFor(numericByHand, E("2")), {
    ok: true,
    value: "2",
    label: "2",
    note: "its 2 placeholder options are removed; a numeric question has no options",
    retype: { from: "numeric", to: "numeric", clearOptions: true },
  });
  eq(valueFor(numericByHand, E("(4)")).value, "4", "a number past the two sentinels is still the number");
  eq(valueFor(numericByHand, E("1")).retype, { from: "numeric", to: "numeric", clearOptions: true });
  eq(valueFor(numericByHand, E("b")).reason, 'key says "b", but this is a numeric question with no options', "a letter has no real option to name");
  const textByHand = { ...text, options: SENTINELS };
  eq(valueFor(textByHand, E("(b)")), {
    ok: true,
    value: "b",
    label: "b",
    note: "its 2 placeholder options are removed; a text question has no options",
    retype: { from: "text", to: "text", clearOptions: true },
  });
  eq(valueFor(textByHand, E("2")).value, "2");
  eq(valueFor(textByHand, E("1,3")).value, "1,3", "several as printed");
  eq(valueFor({ ...numeric, options: OPTS4 }, E("2")).retype, { from: "numeric", to: "single", clearOptions: false }, "real options still pick");
});

test("a numeric or text question with leftover options: a single digit past them is the answer, like 10 or 34", () => {
  // "5" on a four-option choice question becomes a numeric question (owner's
  // ruling), and "10" or "34" on a numeric question with four leftover
  // options is saved with the options removed. "5" on that same numeric
  // question was a conflict: only the digits 1 to 9 were held back.
  const leftovers = { ...numeric, options: OPTS4 };
  for (const v of ["5", "9", "10", "34"]) {
    eq(valueFor(leftovers, E(v)), {
      ok: true,
      value: v,
      label: v,
      note: "its 4 options are removed; a numeric question has no options",
      retype: { from: "numeric", to: "numeric", clearOptions: true },
    }, v);
  }
  eq(valueFor({ ...text, options: OPTS4 }, E("(5)")), {
    ok: true,
    value: "5",
    label: "5",
    note: "its 4 options are removed; a text question has no options",
    retype: { from: "text", to: "text", clearOptions: true },
  });
  eq(valueFor(leftovers, E("F")).reason, 'key says "F", but this question has 4 options', "a letter past the options stays a conflict");
  eq(valueFor(leftovers, E("3,7")).reason, 'key says "7", but this question has 4 options', "so does a list");
  eq(valueFor({ ...numeric, options: ["<p>a</p>", "", "", ""] }, E("2")).reason, "option 2 of this question is empty", "an empty option in range stays a conflict");
});

/** Pinned walk of the sweep below: per shape, how the keys landed and which type changes they made. */
const EXPECTED_WALK = {
  single: "29 set, 0 same, 7 conflict, 1 blank | single>multi, single>numeric -options",
  multi: "29 set, 0 same, 7 conflict, 1 blank | multi>numeric -options",
  noOptionsYet: "12 set, 0 same, 24 conflict, 1 blank | single>numeric -options, single>text -options",
  placeholder: "35 set, 0 same, 1 conflict, 1 blank | single>numeric -options, single>text -options",
  placeholderMulti: "35 set, 0 same, 1 conflict, 1 blank | multi>numeric -options, multi>text -options",
  numeric: "15 set, 0 same, 21 conflict, 1 blank | ",
  numericWithOptions: "29 set, 0 same, 7 conflict, 1 blank | numeric>multi, numeric>numeric -options, numeric>single",
  numericWithSentinels: "15 set, 0 same, 21 conflict, 1 blank | numeric>numeric -options",
  text: "35 set, 0 same, 1 conflict, 1 blank | ",
  textWithOptions: "34 set, 0 same, 2 conflict, 1 blank | text>multi, text>single, text>text -options",
  textWithSentinels: "35 set, 0 same, 1 conflict, 1 blank | text>text -options",
  ticked: "28 set, 1 same, 7 conflict, 1 blank | single>multi, single>numeric -options",
  multiNoOptionsYet: "12 set, 0 same, 24 conflict, 1 blank | multi>numeric -options, multi>text -options",
  numericBlankSlots: "15 set, 0 same, 21 conflict, 1 blank | numeric>numeric -options",
  textBlankSlots: "35 set, 0 same, 1 conflict, 1 blank | text>text -options",
  numericPictures: "29 set, 0 same, 7 conflict, 1 blank | numeric>multi, numeric>numeric -options, numeric>single",
  textPictures: "34 set, 0 same, 2 conflict, 1 blank | text>multi, text>single, text>text -options",
  tickedPlaceholder: "35 set, 0 same, 1 conflict, 1 blank | single>numeric -options, single>text -options",
};

test("every change the key plans, saved the way the page saves it, is 'already the same' the next time", () => {
  const SECS = [{ id: "x", name: "S" }];
  const rows = {
    single,
    multi,
    noOptionsYet: { ...single, options: ["", "", "", ""] },
    placeholder,
    placeholderMulti: { ...placeholder, answer_type: "multi" },
    numeric,
    numericWithOptions: { ...numeric, options: OPTS4 },
    numericWithSentinels: { ...numeric, options: SENTINELS },
    text,
    textWithOptions: { ...text, options: OPTS4 },
    textWithSentinels: { ...text, options: SENTINELS },
    ticked: { ...single, correct_answer: "0" },
    // Shapes the leftover-slot rule (delta d) added: blank slots and
    // picture-only options on typed rows, a multi row with no options yet,
    // and a placeholder whose sentinel was ticked by hand.
    multiNoOptionsYet: { ...multi, options: [] },
    numericBlankSlots: { ...numeric, options: ["", "", "", ""] },
    textBlankSlots: { ...text, options: ["", "", "", ""] },
    numericPictures: { ...numeric, options: ["", "", "", ""], option_image_urls: ["a.png", "b.png", "c.png", "d.png"] },
    textPictures: { ...text, options: ["", "", "", ""], option_image_urls: ["a.png", "b.png", "c.png", "d.png"] },
    // Sentinel 1 ticked by hand: a key of "0" is the number 0, never "already the same".
    tickedPlaceholder: { ...placeholder, correct_answer: "0" },
  };
  const keys = [
    "2", "(4)", "5", "34", "2035", "0", "0.5", ".5", "+7", "-3", "3.", "3/4", "1/2/3", "b", "(b)", "B.", "F",
    "1,3", "A, C", "BD", "True", "(True).", "Ans: (b)", "Ans:(b)", "(a)(b).", "(x+1)(x-1)", "((b))", "[2035]",
    "क", "(ग)", "5.0", "05", "Ans: 34", "Option (b)", "b, d", "Bonus", "-",
  ];
  const notSame = [];
  let retypes = 0;
  // What every shape did with the keys: a regression that turns a change
  // into a conflict (or drops a path) is skipped by the "same again" check
  // below, so the walk itself is pinned, shape by shape.
  const walked = {};
  for (const [name, row] of Object.entries(rows)) {
    const tally = { set: 0, same: 0, conflict: 0, blank: 0, paths: new Set() };
    walked[name] = tally;
    for (const raw of keys) {
      const key = doc([[null, [[row.q_no, raw]]]]);
      const r = planAnswerKey([row], SECS, key).rows[0];
      tally[r.status] += 1;
      if (r.retype) tally.paths.add(`${r.retype.from}>${r.retype.to}${r.retype.clearOptions ? " -options" : ""}`);
      if (r.status !== "set") continue;
      const saved = { ...row, correct_answer: r.value };
      if (r.retype) {
        retypes++;
        saved.answer_type = r.retype.to;
        if (r.retype.clearOptions) {
          saved.options = null;
          saved.option_image_urls = null;
        }
      }
      const again = planAnswerKey([saved], SECS, key);
      if (again.rows[0].status !== "same" || again.counts.retyped !== 0) notSame.push(`${name} ${raw} -> ${again.rows[0].status}`);
    }
  }
  const table = Object.fromEntries(
    Object.entries(walked).map(([name, t]) => [name, `${t.set} set, ${t.same} same, ${t.conflict} conflict, ${t.blank} blank | ${[...t.paths].sort().join(", ")}`]),
  );
  eq(table, EXPECTED_WALK, "what each shape does with the keys");
  ok(retypes > 100, `every retype path is walked (${retypes})`);
  eq(notSame, []);
});

// ── 16. last pass (2026-12-17 night) ─────────────────────────────────────
console.log("\n--- 16. last pass: quoting the key, labels in front of a mark ---");

test("one mark of several is quoted as the key printed it, never as the letter it was read as", () => {
  // keyDoc reads "ख, घ" as options B and D, and "b, d" as B and D. The
  // message used to quote the label it read ("B"), a value the key never
  // printed (and, for a Hindi key, in a script the creator never saw there).
  const noOpts = (v) => `key says "${v}", but this is a numeric question with no options`;
  eq(valueFor(numeric, E("ख, घ")).reason, noOpts("ख"));
  eq(valueFor(numeric, E("b, d")).reason, noOpts("b"));
  eq(valueFor(numeric, E("1, (b)")).reason, noOpts("b"), "the mark without its brackets");
  eq(valueFor(numeric, E("BD")).reason, noOpts("BD"), "two letters printed as one mark: the mark");
  eq(valueFor({ ...numeric, options: ["", ""] }, E("क, ङ")).reason, noOpts("क"), "blank slots are no options either");
  eq(valueFor(single, E("क, ङ")).reason, 'key says "ङ", but this question has 4 options');
  eq(valueFor(single, E("a, f")).reason, 'key says "f", but this question has 4 options');
  eq(valueFor({ ...numeric, options: OPTS4 }, E("ख, ङ")).reason, 'key says "ङ", but this question has 4 options', "leftover options: the same");
  eq(valueFor(single, E("BF")).reason, 'key says "BF", but this question has 4 options', "two letters printed as one mark: the mark");
  // Unchanged where the label is what the key printed.
  eq(valueFor(single, E("1,5")).reason, 'key says "5", but this question has 4 options');
  eq(valueFor(single, E("3, 7")).reason, 'key says "7", but this question has 4 options');
  eq(valueFor(single, E("F")).reason, 'key says "F", but this question has 4 options');
  eq(valueFor(numeric, E("(b)")).reason, noOpts("b"));
});

test("a label in front of an option mark is not part of a typed answer", () => {
  // keyDoc reads "Option (b)", "Opt. c", "Ans b" and "Answer (b)" as the
  // option mark alone, as it reads "Ans: (b)". The typed answer kept the
  // label, so a placeholder saved "Option (b)" as the text a candidate must
  // type, while "Ans: (b)" saved "b".
  for (const [raw, want] of [
    ["Option (b)", "b"],
    ["Option b", "b"],
    ["Opt. c", "c"],
    ["Ans b", "b"],
    ["Answer (b)", "b"],
    ["(Ans: b)", "b"],
    ["Option (ख)", "ख"],
    ["Ans: (b)", "b"],
  ]) {
    eq(valueFor(placeholder, E(raw)).value, want, `placeholder ${raw}`);
    eq(valueFor(placeholder, E(raw)).retype, TEXT_NOW, `placeholder ${raw}`);
    eq(valueFor(text, E(raw)).value, want, `text ${raw}`);
    eq(valueFor(numeric, E(raw)).reason, `key says "${want}", but this is a numeric question with no options`, `numeric ${raw}`);
  }
  // A word answer keeps its first word: only an option mark has a label.
  eq(valueFor(text, E("Option to buy")).value, "Option to buy");
  eq(valueFor(text, E("Answer is 5")).value, "Answer is 5");
  eq(valueFor(placeholder, E("Ans - b")).value, "Ans - b");
  eq(valueFor(text, E("Option 3")).value, "3");
  eq(valueFor(placeholder, E("(b.)")).value, "b", "a dot inside the brackets is notation too");
  eq(valueFor(text, E("(Ans: True)")).value, "True", 'the "Ans:" label inside the brackets, as "Ans: True" is');
  eq(valueFor(placeholder, E("[Ans. Delhi]")).value, "Delhi");
  eq(valueFor(text, E("२")).value, "2", "a Devanagari digit is stored as the digit keyDoc read");
  const secs = [{ id: "x", name: "S" }];
  for (const raw of ["Option (b)", "Ans b", "(Ans: b)", "(Ans: True)", "(b.)"]) {
    const first = planAnswerKey([placeholder], secs, doc([[null, [[21, raw]]]])).rows[0];
    const saved = { ...placeholder, answer_type: "text", correct_answer: first.value, options: null };
    eq(planAnswerKey([saved], secs, doc([[null, [[21, raw]]]])).rows[0].status, "same", `${raw} planned twice`);
  }
});

test("isChoice and storedLabel on the shapes the type change leaves", () => {
  eq(isChoice({ ...numeric, options: OPTS4 }), false, "a typed question with leftover options is not a choice question");
  eq(isChoice({ ...text, options: SENTINELS }), false);
  eq(storedLabel({ ...single, correct_answer: "Paris" }), "Paris", "a stored value no option resolves is shown as stored");
  eq(storedLabel({ ...numeric, correct_answer: [null, "", " 5 "] }), "5", "empty parts are no answer");
  eq(storedLabel({ ...numeric, correct_answer: "4", options: SENTINELS }), "4", "sentinels left on a numeric row do not make 4 an option");
});

// ── 17. verdict words, roman labels, a sub-section that restarts (2026-12-18) ──
console.log("\n--- 17. verdict words, roman labels, a sub-section that restarts ---");

// E3. The screenshot prompt asks Gemini to write exactly "Bonus" / "Dropped",
// and the JSON road has no such rule; these words are what slips through. On a
// text question or an import's placeholder a word is otherwise SAVED as the
// answer (candidates would have to type "MTA"), so each must be a conflict.
const NEW_VERDICTS = ["Drop", "MTA", "Marks to all", "Marks to all candidates", "Withdrawn", "Question dropped", "Bonus marks", "Deleted question"];

test("E3: every new verdict word is a conflict on single, multi, numeric, text and placeholder rows", () => {
  for (const word of NEW_VERDICTS) {
    eq(parseAnswerValue(word), { values: [word], kind: "text" }, `${word} reads as text`);
    for (const [name, row] of [["single", single], ["multi", multi], ["numeric", numeric], ["text", text], ["placeholder", placeholder]]) {
      const r = valueFor(row, E(word));
      eq(r.ok, false, `${word} on ${name} is never saved`);
      eq(r.blank, undefined, `${word} on ${name} is a conflict, not a blank`);
      ok(r.reason.startsWith(`key says "${word}"`), `${word} on ${name}: ${r.reason}`);
    }
    eq(valueFor(text, E(word)), { ok: false, reason: `key says "${word}"` }, `${word} on a text question`);
    eq(valueFor(placeholder, E(word)), { ok: false, reason: `key says "${word}"` }, `${word} on a placeholder`);
  }
});

test("E3: a verdict in brackets, with a dot, in capitals or with extra spaces is still a verdict", () => {
  // keyDoc cleans these words before the matcher looks them up; the raw text
  // ("(drop)", "mta.") would miss the set and be saved on a text row.
  for (const [raw, clean] of [["(Drop)", "Drop"], ["MTA.", "MTA"], ["Marks  to  all", "Marks to all"], ["MARKS TO ALL CANDIDATES", "MARKS TO ALL CANDIDATES"], ["[Withdrawn]", "Withdrawn"]]) {
    eq(parseAnswerValue(raw), { values: [clean], kind: "text" }, raw);
    eq(valueFor(text, E(raw)).ok, false, `${raw} on a text question`);
    eq(valueFor(placeholder, E(raw)).ok, false, `${raw} on a placeholder`);
  }
  const row = planOne(text, "Marks to all");
  eq([row.status, row.value], ["conflict", undefined], "the plan lists it as a conflict and writes nothing");
});

test("E3: words that only contain a verdict are still answers", () => {
  for (const word of ["Dropout", "Marks", "Drop shipping", "MTAs"]) {
    eq(valueFor(text, E(word)), { ok: true, value: word, label: word }, `${word} is a text answer`);
  }
});

// The lookup ignores punctuation and knows the common longer phrasings: each
// of these was SAVED as the answer on a text row or a placeholder before
// (verify pass E3-1, 2026-12-18).
const MORE_VERDICTS = [
  "Bonus*", "bonus?", "Bonus!", "Bonus mark", "Bonus to all", "Bonus for all", "Bonus (marks to all)", "Dropped*",
  "Dropped question", "Question deleted", "Question cancelled", "Full marks to all", "Marks awarded to all",
  "All options correct", "Bonus (MTA)",
  // verify pass V2E-5 (2026-12-18): saved as the answer before; "बोनस" needs
  // its vowel signs kept in the lookup key.
  "M.T.A", "Q. dropped", "Bonus marks awarded", "Dropped (marks to all)", "बोनस",
  // verify pass V3E-4 (2026-12-18): the only set key no test reached.
  "Ques. dropped",
  // verify pass V3E-1 (2026-12-18): keeping \p{M} also kept the emoji
  // selector after the tick (U+FE0F, as ChatGPT writes it), so "Bonus ✔️"
  // became "bonus ️" in the lookup and was SAVED as the answer.
  "Bonus ✔️", "Bonus ⭐️", "✔️ Bonus",
];

test("E3: a verdict with a star, a question mark or a longer phrasing is a conflict quoting the printed word", () => {
  for (const word of MORE_VERDICTS) {
    eq(valueFor(text, E(word)), { ok: false, reason: `key says "${word}"` }, `${word} on a text question`);
    eq(valueFor(placeholder, E(word)), { ok: false, reason: `key says "${word}"` }, `${word} on a placeholder`);
  }
});

test("E3: words near a verdict are still saved on text and placeholder rows", () => {
  for (const word of ["Drop shipping", "Dropout", "MTAs", "Marks", "x^2"]) {
    eq(valueFor(text, E(word)), { ok: true, value: word, label: word }, `${word} on a text question`);
    const r = valueFor(placeholder, E(word));
    eq([r.ok, r.value, r.retype], [true, word, TEXT_NOW], `${word} on a placeholder`);
  }
});

test("E3: the conflict quotes a verdict with its extra spaces collapsed", () => {
  // printed() unwraps the raw text; "Marks  to all" was quoted with both spaces.
  eq(valueFor(text, E("Marks  to all")), { ok: false, reason: 'key says "Marks to all"' }, "on a text question");
  eq(valueFor(placeholder, E("Marks  to all")), { ok: false, reason: 'key says "Marks to all"' }, "on a placeholder");
});

test("E3: \"M.T.A.\" with its dots is a verdict, quoted without the last dot", () => {
  eq(valueFor(text, E("M.T.A.")), { ok: false, reason: 'key says "M.T.A"' }, "on a text question");
  eq(valueFor(placeholder, E("M.T.A.")), { ok: false, reason: 'key says "M.T.A"' }, "on a placeholder");
});

test("E3: words with combining marks are still saved (the verdict key keeps \\p{M})", () => {
  for (const word of ["café", "मोबाइल"]) {
    eq(valueFor(text, E(word)), { ok: true, value: word, label: word }, `${word} on a text question`);
    const r = valueFor(placeholder, E(word));
    eq([r.ok, r.value, r.retype], [true, word, TEXT_NOW], `${word} on a placeholder`);
  }
});

test("a single text answer is stored with its spaces as printed (only the conflict quote collapses them)", () => {
  // verify pass V2E-4 (2026-12-18): the collapse once reached the stored value
  // too, so "New  Delhi" saved "New Delhi" and a stored hand-typed
  // "New  Delhi" showed "will change".
  eq(valueFor(text, E("New  Delhi")), { ok: true, value: "New  Delhi", label: "New  Delhi" });
  eq(planOne({ ...text, correct_answer: "New  Delhi" }, "New  Delhi").status, "same", "the same key planned again");
});

test("a line break inside a single text answer is stored as one space (the answer box is one line)", () => {
  // verify pass V3E-5 (2026-12-18): a wrapped cell was stored with its line
  // break, which no candidate can type into the single-line answer box, so
  // nobody could ever get the mark. Only line breaks collapse: "New  Delhi"
  // above is still stored as printed.
  for (const raw of ["Jawaharlal\nNehru", "Jawaharlal \r\n Nehru"]) {
    eq(valueFor(text, E(raw)), { ok: true, value: "Jawaharlal Nehru", label: "Jawaharlal Nehru" }, JSON.stringify(raw));
    const r = valueFor(placeholder, E(raw));
    eq([r.ok, r.value, r.retype], [true, "Jawaharlal Nehru", TEXT_NOW], `${JSON.stringify(raw)} on a placeholder`);
  }
  eq(planOne({ ...text, correct_answer: "Jawaharlal Nehru" }, "Jawaharlal\nNehru").status, "same", "saved, then the same key again");
});

test("V4: a tab, no-break or wide space in a single text answer is stored as a plain space", () => {
  // The answer box is one line (ExamSimulator and LiveExamStudent use an <Input>) and the grader
  // (normalizeAnswerText: NFC, trim, lower case) never collapses whitespace, so a key value holding
  // a tab, a no-break space, U+3000, U+2009 or U+2028 could never match a typed answer. Each becomes
  // one plain space; two plain spaces stay as printed (the "New  Delhi" pin above). (verify-4 V4E-1)
  for (const raw of ["New\u00A0Delhi", "New\tDelhi", "New\u3000Delhi", "New\u2009Delhi", "New\u2028Delhi"]) {
    eq(valueFor(text, E(raw)).value, "New Delhi", JSON.stringify(raw));
    eq(planOne({ ...text, correct_answer: "New Delhi" }, raw).status, "same", JSON.stringify(raw) + " vs a stored New Delhi");
  }
  eq(valueFor(text, E("New  Delhi")).value, "New  Delhi", "two plain spaces still kept");
});
// E4. Roman option labels: "(ii)" is option 2. They are read as the letters
// A-E (the road क ख ग घ already take), never as the digits 1-5: a digit would
// make "ii" the NUMBER 2 on a numeric question or an import's placeholder.
test("E4: roman i-v are option labels 1-5, in any case, brackets and a dot off", () => {
  for (const [raw, values] of [
    ["(ii)", ["B"]],
    ["i, iii", ["A", "C"]],
    ["IV.", ["D"]],
    ["(v)", ["E"]],
    ["i", ["A"]],
    ["I", ["A"]],
    ["iii & iv", ["C", "D"]],
  ]) {
    eq(parseAnswerValue(raw), { values, kind: "option" }, raw);
  }
  eq(parseAnswerValue("bad"), { values: ["bad"], kind: "text" }, "a word is still no option");
  eq(parseAnswerValue("vi"), { values: ["vi"], kind: "text" }, "only i-v");
  eq(parseAnswerValue("HI"), { values: ["H", "I"], kind: "option" }, "a run of letters is still letters");
});

test("E4: \"(ii)\" → option 2, \"i, iii\" → options 1 and 3", () => {
  eq(valueFor(single, E("(ii)")), { ok: true, value: "1", label: "2" });
  eq(valueFor(multi, E("i, iii")), { ok: true, value: ["0", "2"], label: "1, 3" });
  eq(valueFor(single, E("i, iii")).note, "becomes a multiple-answer question; the key gives options 1 and 3");
  eq(valueFor(single, E("ii, v")), { ok: false, reason: 'key says "v", but this question has 4 options' }, "the message quotes the printed mark");
  const r = planOne({ ...single, correct_answer: "1" }, "(ii)");
  eq([r.status, r.oldLabel, r.newLabel], ["same", "2", "2"]);
});

test("E4: a roman label on a typed row is read like a letter there, never as a number", () => {
  eq(parseAnswerValue("iv").kind, "option", "iv is an option mark");
  eq(valueFor(numeric, E("iv")), { ok: false, reason: 'key says "iv", but this is a numeric question with no options' });
  eq(valueFor(placeholder, E("ii")), { ok: true, value: "ii", label: "ii", note: "becomes a text question; its 2 placeholder options are removed", retype: TEXT_NOW }, "never the number 2");
  eq(valueFor(text, E("iv")), { ok: true, value: "iv", label: "iv" }, "stored as printed, as \"d\" is; never \"4\"");
  eq(valueFor({ ...text, options: OPTS4 }, E("iv")).retype, { from: "text", to: "single", clearOptions: false }, "real options: it names option 4");
  eq(valueFor({ ...text, options: OPTS4 }, E("iv")).value, "3");
});

const trueFalse = q("tf", "x", 5, "single", { options: ["True", "False"] });

test("E4: a lone \"i\" in a key that prints no ii, iii or iv is the letter I, never option 1", () => {
  // "I" for Incorrect (a C/I key) must not save True on a True/False row.
  for (const mark of ["i", "I", "(i)"]) {
    const r = parseAnswerKeyJson(JSON.stringify({ 1: mark, 2: "b" }));
    ok(r.ok, JSON.stringify(r));
    const e = r.doc.groups[0].entries[0];
    eq(e.values, ["I"], `${mark} stays the ninth letter`);
    const shown = mark.replace(/[()]/g, ""); // the message quotes the mark without its brackets
    eq(valueFor(single, e), { ok: false, reason: `key says "${shown}", but this question has 4 options` }, `${mark} on a 4-option row`);
    eq(valueFor(trueFalse, e), { ok: false, reason: `key says "${shown}", but this question has 2 options` }, `${mark} on a True/False row`);
  }
});

test("E4: a key that prints iii reads its lone \"(i)\" as roman", () => {
  const r = parseAnswerKeyJson(JSON.stringify({ 1: "(i)", 2: "(iii)" }));
  ok(r.ok, JSON.stringify(r));
  eq(r.doc.groups[0].entries.map((e) => e.values), [["A"], ["C"]]);
});

test("E4: \"ii\" or \"iv\" inside a word or a text answer does not make a key roman", () => {
  // verify pass V2E-2/V2E-3 (2026-12-18): the anchoring keeps "radii" and
  // "Hawaii" out, and only option marks count, so a text answer such as
  // "Type II error" cannot turn a lone I back into option 1.
  for (const other of ["radii", "Hawaii", "Type II error", "Henry IV"]) {
    const r = parseAnswerKeyJson(JSON.stringify({ 1: "I", 2: other }));
    ok(r.ok, JSON.stringify(r));
    eq(r.doc.groups[0].entries[0].values, ["I"], `${other} leaves a lone I the ninth letter`);
  }
});

test("E4: \"Ans:ii\" (a colon, also full-width) makes the key roman, so a lone I is option 1", () => {
  // verify pass V3E-3 (2026-12-18): ":" was not an anchor and the raw was not
  // NFKC-folded, so these option marks left a lone I the ninth letter (a
  // conflict on any 4-option row). Text such as "Note:iv" still does not count.
  for (const other of ["Ans:ii", "Answer:iv", "ANS:III", "(Ans:ii)", "Ans\uFF1Aii", "Ans:IV."]) {
    const r = parseAnswerKeyJson(JSON.stringify({ 1: "I", 2: other }));
    ok(r.ok, JSON.stringify(r));
    eq(r.doc.groups[0].entries[0].values, ["A"], `${other} reads the lone I as option 1`);
  }
  for (const other of ["Note:iv", "Ratio 1:ii", "Ans:radii"]) {
    const r = parseAnswerKeyJson(JSON.stringify({ 1: "I", 2: other }));
    eq(r.doc.groups[0].entries[0].values, ["I"], `${other} leaves a lone I the ninth letter`);
  }
});

test("E4: \"ii\" on a True/False row saves False, on purpose (the cost of reading roman at all)", () => {
  eq(valueFor(trueFalse, E("ii")), { ok: true, value: "1", label: "2" });
});

// E5. A sub-section that restarts at 1 inside one paper section.
function physicsChemistry() {
  const sections = [
    { id: "P", name: "Physics" },
    { id: "C", name: "Chemistry" },
  ];
  const questions = [...range(1, 25).map((n) => q(`P${n}`, "P", n, "single")), ...range(1, 25).map((n) => q(`C${n}`, "C", n, "single"))];
  return { sections, questions };
}
const RESTART_NOTE = "Physics Section B restarts at 1; its answers were placed after Physics Section A's";

test("E5: \"Physics Section A\" 1-20 + \"Physics Section B\" 1-5 on Physics 1-25 → A to Q1-20, B to Q21-25, noted", () => {
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Section A", range(1, 20).map((n) => [n, "1"])],
    ["Physics Section B", range(1, 5).map((n) => [n, "2"])],
    ["Chemistry", range(1, 25).map((n) => [n, "3"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(plan.strategy, "sections");
  eq(byId(plan, "P1").value, "0", "Q1 keeps Section A's answer (read by number it was overwritten by B's 1)");
  eq(byId(plan, "P20").value, "0");
  eq(range(21, 25).map((n) => byId(plan, `P${n}`).entry.n), range(1, 5), "B's 1-5 are Q21-25");
  eq(byId(plan, "P21").value, "1");
  eq(byId(plan, "C25").value, "2", "the other subject is untouched");
  eq(plan.counts.set, 50);
  eq(plan.unmatched, []);
  ok(plan.notes.includes(RESTART_NOTE), plan.notes.join(" | "));
  ok(!plan.notes.some((x) => /twice/.test(x)), "nothing is read twice");
});

test("E5: the same on a paper numbered straight through (Physics is Q26-50)", () => {
  const { sections, questions } = jeePaper();
  const d = doc([
    ["Physics Section A", range(1, 20).map((n) => [n, "2"])],
    ["Physics Section B", range(1, 5).map((n) => [n, "42"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "j26").value, "1");
  eq(byId(plan, "j45").value, "1");
  eq(range(46, 50).map((n) => byId(plan, `j${n}`).value), range(46, 50).map(() => "42"), "B lands on the numeric Q46-50");
  ok(plan.notes.includes(RESTART_NOTE), plan.notes.join(" | "));
  eq(plan.unmatched, []);
});

test("E5: a gap inside Section A or Section B shifts nothing", () => {
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Section A", range(1, 20).filter((n) => n !== 19).map((n) => [n, "1"])],
    ["Physics Section B", [1, 2, 5].map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "P19").status, "missing");
  eq(byId(plan, "P20").entry.n, 20);
  eq([21, 22, 25].map((n) => byId(plan, `P${n}`).entry.n), [1, 2, 5]);
  eq([23, 24].map((n) => byId(plan, `P${n}`).status), ["missing", "missing"]);
  ok(plan.notes.includes(RESTART_NOTE), plan.notes.join(" | "));
});

/** One Physics section of `n` questions, plus a short Chemistry. */
function physicsOf(n) {
  const sections = [
    { id: "P", name: "Physics" },
    { id: "C", name: "Chemistry" },
  ];
  const questions = [...range(1, n).map((k) => q(`P${k}`, "P", k, "single")), ...range(1, 5).map((k) => q(`C${k}`, "C", k, "single"))];
  return { sections, questions };
}
const TWICE = /appear twice in the key; the last one was used each time/;

test("E5: sub-headings that are words (Single Correct, then Integer Type) keep printed order", () => {
  // verify pass V2E-1 (2026-12-18): an alphabetical guard sent these to the
  // by-number road, where Integer Type overwrote Q1-Q5.
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Single Correct", range(1, 20).map((n) => [n, "1"])],
    ["Physics Integer Type", range(1, 5).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(range(1, 25).map((n) => byId(plan, `P${n}`).value), [...range(1, 20).map(() => "0"), ...range(21, 25).map(() => "1")]);
});

test("E5: Section VIII then Section IX rises (roman read as numbers)", () => {
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Section VIII", range(1, 20).map((n) => [n, "1"])],
    ["Physics Section IX", range(1, 5).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "P21").value, "1");
  eq(byId(plan, "P1").value, "0");
});

test("E5: Section H then Section I rises (two single letters go by alphabet, not as roman)", () => {
  // verify pass V3E-2 (2026-12-18): the roman map read the letter I as 1, so
  // H -> I looked like a fall and the unit went by number ("Q1-Q5 appear
  // twice", Q21-25 missing). U -> V and W -> X were the same.
  const { sections, questions } = physicsChemistry();
  for (const [first, second] of [["H", "I"], ["U", "V"], ["W", "X"]]) {
    const d = doc([
      [`Physics Section ${first}`, range(1, 20).map((n) => [n, "1"])],
      [`Physics Section ${second}`, range(1, 5).map((n) => [n, "2"])],
    ]);
    const plan = planAnswerKey(questions, sections, d);
    eq(byId(plan, "P21").value, "1", `${first} then ${second}: Q21 is ${second}'s 1`);
    eq(byId(plan, "P1").value, "0", `${first} then ${second}: Q1 keeps ${first}'s 1`);
    ok(!plan.notes.some((x) => TWICE.test(x)), plan.notes.join(" | "));
  }
  // The other way round (I then H, X then B) is a fall now, so it is read by
  // number like B then A; the roman map had read it as a rise.
  for (const [first, second] of [["I", "H"], ["X", "B"]]) {
    const d = doc([
      [`Physics Section ${first}`, range(1, 5).map((n) => [n, "2"])],
      [`Physics Section ${second}`, range(1, 20).map((n) => [n, "1"])],
    ]);
    const plan = planAnswerKey(questions, sections, d);
    ok(plan.notes.some((x) => TWICE.test(x)), `${first} then ${second}: ${plan.notes.join(" | ")}`);
    eq(byId(plan, "P21").status, "missing", `${first} then ${second}: nothing placed after Q20`);
  }
});

test("E5: groups in reverse order (B, then A) are read by number, with \"appear twice\"", () => {
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Section B", range(1, 5).map((n) => [n, "2"])],
    ["Physics Section A", range(1, 20).map((n) => [n, "1"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  ok(!plan.notes.some((x) => /restarts at/.test(x)), plan.notes.join(" | "));
  ok(plan.notes.some((x) => TWICE.test(x)), plan.notes.join(" | "));
  eq(range(1, 20).map((n) => byId(plan, `P${n}`).value), range(1, 20).map(() => "0"), "Q1-20 keep Section A's answers");
  eq(range(21, 25).map((n) => byId(plan, `P${n}`).status), range(21, 25).map(() => "missing"), "nothing is placed one stretch off");
});

test("E5: the same label twice (a repeated block) is read by number", () => {
  const { sections, questions } = physicsOf(30);
  const d = doc([
    ["Physics", range(1, 20).map((n) => [n, "1"])],
    ["Physics", range(1, 10).map((n) => [n, "4"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  ok(!plan.notes.some((x) => /restarts at/.test(x)), plan.notes.join(" | "));
  ok(plan.notes.some((x) => TWICE.test(x)), plan.notes.join(" | "));
  eq(byId(plan, "P1").value, "3", "the later block wins, as it always has");
  eq(range(21, 30).map((n) => byId(plan, `P${n}`).status), range(21, 30).map(() => "missing"), "never moved to Q21-30");
});

test("E5: Section A missing its last row (1-19) + B 1-5 on 25 questions is read by number", () => {
  // A's width would be 19, so B would land on Q20-24, one question early.
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Section A", range(1, 19).map((n) => [n, "1"])],
    ["Physics Section B", range(1, 5).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  ok(!plan.notes.some((x) => /restarts at/.test(x)), plan.notes.join(" | "));
  ok(plan.notes.some((x) => TWICE.test(x)), plan.notes.join(" | "));
  eq(range(20, 25).map((n) => byId(plan, `P${n}`).status), range(20, 25).map(() => "missing"), "nothing saved on Q20-24");
});

test("E5: A 1-5 + B 1-10 on 15 questions puts B1 on Q6 and B10 on Q15", () => {
  const { sections, questions } = physicsOf(15);
  const d = doc([
    ["Physics Section A", range(1, 5).map((n) => [n, "1"])],
    ["Physics Section B", range(1, 10).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(range(1, 5).map((n) => byId(plan, `P${n}`).entry.n), range(1, 5));
  eq(range(6, 15).map((n) => byId(plan, `P${n}`).entry.n), range(1, 10), "B by position in its stretch, never by q_no");
  eq(byId(plan, "P6").value, "1");
  eq(byId(plan, "P15").value, "1");
  eq(plan.unmatched, []);
  ok(plan.notes.includes(RESTART_NOTE), plan.notes.join(" | "));
});

test("E5: a correction list after the key (\"3, 7\", no 1) is read by number, as before", () => {
  const sections = [
    { id: "P", name: "Physics" },
    { id: "C", name: "Chemistry" },
  ];
  const questions = [...range(1, 30).map((n) => q(`P${n}`, "P", n, "single")), ...range(1, 5).map((n) => q(`C${n}`, "C", n, "single"))];
  const d = doc([
    ["Physics", range(1, 20).map((n) => [n, "1"])],
    ["Physics (revised)", [[3, "4"], [7, "4"]]],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq([byId(plan, "P3").value, byId(plan, "P7").value], ["3", "3"], "the revision replaces Q3 and Q7");
  eq(byId(plan, "P24").status, "missing", "never moved to the end of the section");
  ok(!plan.notes.some((x) => /restarts at/.test(x)), plan.notes.join(" | "));
});

test("E5: no overlap (\"Physics Section B\" printed 21-25) pairs by number, as before, with no note", () => {
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Section A", range(1, 20).map((n) => [n, "1"])],
    ["Physics Section B", range(21, 25).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(range(1, 25).map((n) => byId(plan, `P${n}`).entry.n), range(1, 25));
  eq(byId(plan, "P21").value, "1");
  ok(!plan.notes.some((x) => /restarts at/.test(x)), plan.notes.join(" | "));
  eq(plan.unmatched, []);
});

test("E5: more answers than the section has questions → as before (by number, last one wins, noted)", () => {
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Set A", range(1, 25).map((n) => [n, "1"])],
    ["Physics Set B", range(1, 25).map((n) => [n, "2"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq(byId(plan, "P1").value, "1", "Set B, the later one, wins as it always has");
  eq(byId(plan, "P25").value, "1");
  ok(!plan.notes.some((x) => /restarts at/.test(x)), plan.notes.join(" | "));
  ok(plan.notes.some((x) => /appear twice in the key; the last one was used each time/.test(x)), plan.notes.join(" | "));
});

test("E5: a later group that does not go back keeps the whole unit on today's pairing", () => {
  const { sections, questions } = physicsChemistry();
  // C carries on from B (6-10 after 1-5) or runs on (11-15): no restart at 1
  // of its own, so nothing in the unit is moved by position.
  for (const cFrom of [6, 11]) {
    const d = doc([
      ["Physics Section A", range(1, 10).map((n) => [n, "1"])],
      ["Physics Section B", range(1, 5).map((n) => [n, "2"])],
      ["Physics Section C", range(cFrom, cFrom + 4).map((n) => [n, "3"])],
    ]);
    const plan = planAnswerKey(questions, sections, d);
    ok(!plan.notes.some((x) => /restarts at/.test(x)), plan.notes.join(" | "));
    eq(byId(plan, "P1").value, "1", `C from ${cFrom}: read by number, B's 1 is Q1, as before`);
  }
});

test("E5: three sub-sections that each restart at 1 fill the section in printed order", () => {
  const { sections, questions } = physicsChemistry();
  const d = doc([
    ["Physics Section A", range(1, 10).map((n) => [n, "1"])],
    ["Physics Section B", range(1, 10).map((n) => [n, "2"])],
    ["Physics Section C", range(1, 5).map((n) => [n, "3"])],
  ]);
  const plan = planAnswerKey(questions, sections, d);
  eq([1, 10, 11, 20, 21, 25].map((n) => byId(plan, `P${n}`).value), ["0", "0", "1", "1", "2", "2"]);
  ok(plan.notes.includes("Physics Section C restarts at 1; its answers were placed after Physics Section B's"), plan.notes.join(" | "));
  eq(plan.notes.filter((x) => /restarts at/.test(x)).length, 2, "one line per sub-section that restarts");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
