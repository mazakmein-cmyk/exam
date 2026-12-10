/**
 * custom-tests-provider.test.mjs — THE BUILDER'S DRAFT IN CONTEXT, AGAINST THE REAL SQL
 *
 * BuilderProvider (src/components/customTests/builder/BuilderProvider.tsx)
 * mounted in jsdom over the world (PGlite + the real migration), with a probe
 * that reads useBuilder() the way every step component does:
 *
 *   [1] a tick costs no request; the tree is asked again only when the exams,
 *       the language or the filters change (and a filter set seen before is
 *       cached)
 *   [2] the thin state's "without this filter" trees: only in the thin state,
 *       at most one per active filter, never asked twice
 *   [3] after a refetch the cross-step rule runs: a ticked node a filter
 *       emptied stays ticked and counts 0; all subjects ticked collapses to
 *       everything
 *   [4] the draft is kept on the phone, and discarded on a new day
 *   [5] a Start fast or "same recipe" draft replaces it — undoable when the
 *       old one had changes, with the recipe's messages
 *   [6] pins are not called "outside your picks" before the tree for the
 *       current choices has arrived
 *   [7] the context value: no dependency list that changes size (React warns),
 *       and a provider re-render that changed nothing re-renders no consumer
 *   [8] a change made in the last 300 ms before leaving is still written; the
 *       draft a test was just built from is not
 *   [9] a tap between a render and its cross-step re-check is not undone by
 *       the re-check
 *  [10] sections shaped by hand (UX 11, one verb: Move) into the owner's
 *  [11] examples through the provider's actions (addSection, moveLine,
 *       moveSection, renameSection), created by the real SQL: each section's
 *       questions lie inside its own topics (and that check is shown to
 *       bite), none twice, in the student's order; Undo puts things back
 *  [12] a pin in a moved topic lands in the section that now holds it; a
 *       chapter with no-topic questions moves whole and takes them along
 *  [13] "New questions" gives the same sections back
 *  [14] no sections action makes a request; Remove down to one switches
 *       sections off, and Undo restores sections, N and nTouched exactly
 *  [21] had before (ct_had_before, the second file): never asked without a
 *  [25] history filter or without questions of hers; with both, asked once and
 *       "of n available" is the database's number; asked again after a
 *       sitting, and nothing is counted from one new answer and one old while
 *       the two arrive ([24]); a database without the second file is "cannot
 *       say", quietly
 *
 * Needs PGlite, esbuild and jsdom; prints SKIP and exits 0 without them.
 * Run: node src/__tests__/custom-tests-provider.test.mjs
 */

import { createWorld } from "./helpers/customTestsWorld.mjs";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";

let passed = 0;
let failed = 0;
const failures = [];
let ui = null;
/** CT_ONLY="[23]" runs only the steps whose name holds that text (for looking at one step; the full run sets nothing). */
const ONLY = process.env.CT_ONLY || "";
async function step(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 30 s")), 30000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  } finally {
    clearTimeout(timer);
    ui?.unmount();
    ui = null;
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The probe: a memoised consumer (so only the context can re-render it) that
// hands the builder value to the test, and a host the test can re-render.
const HOST = `
  import { memo, useLayoutEffect, useState } from "react";
  import { BuilderProvider, useBuilder } from "@/components/customTests/builder/BuilderProvider";
  const probe = (globalThis.__ctProbe ??= { renders: 0, value: null, rerender: null });
  const Consumer = memo(function Consumer() {
    const b = useBuilder();
    probe.renders++;
    probe.value = b;
    // Runs in the commit, before the provider's passive effects: what a tap
    // landing between a render and its effects does.
    useLayoutEffect(() => {
      probe.onLayout?.(b);
    });
    return <p data-receipt="">{b.bar.receipt}</p>;
  });
  export default function Host({ initialDraft, step = "choose" }) {
    const [, setTick] = useState(0);
    probe.rerender = () => setTick((t) => t + 1);
    return (
      <BuilderProvider step={step} initialDraft={initialDraft ?? null}>
        <Consumer />
      </BuilderProvider>
    );
  }
`;

const bundle = await bundleScreens({
  name: "provider",
  entries: {
    Host: { code: HOST },
    Draft: "src/lib/customTests/draft.ts#*",
    Quick: "src/lib/customTests/quick.ts#*",
    Tree: "src/lib/customTests/tree.ts#*",
    Api: "src/lib/customTests/api.ts#*",
  },
});
const world = bundle ? await createWorld({ settings: { max_tests_per_day: 200, max_saved: 500 } }) : null;
if (!bundle || !world) {
  console.log(`\n  ⏭  SKIP — this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)\n`);
  process.exit(0);
}
const { Draft, Quick, Tree, Api } = bundle.entries;
const MTS = world.ids.categories.mts;
const CGL = world.ids.categories.cgl;
const probe = () => globalThis.__ctProbe;
const b = () => probe().value;

// React's own warnings, collected: a dependency list that changes size is one.
const reactWarnings = [];
const realError = console.error;
console.error = (...args) => {
  const text = args.map(String).join(" ");
  if (/changed size between renders|Maximum update depth|Cannot update a component/.test(text)) reactWarnings.push(text.slice(0, 200));
  realError(...args);
};

function mountHost({ client, initialDraft = null, step = "choose", storage = {} } = {}) {
  // One builder at a time. A host left mounted keeps its queries: it reads the tree again after every
  // sitting, renders, and writes its own value over the probe — the test then reads another draft.
  ui?.unmount();
  // The bundle holds on to this object: reset it, never replace it.
  Object.assign(globalThis.__ctProbe, { renders: 0, value: null, rerender: null, onLayout: null });
  ui = mountScreen(bundle, { supabase: client, url: "/b", routes: { "/b": { entry: "Host", props: { initialDraft, step } } }, storage });
  return ui;
}
const draftFor = (over = {}) => ({ ...Draft.newDraft(Draft.makeClientToken(), { categories: [MTS], language: "en" }), ...over });
const treeCalls = (c) => c.calls.filter((x) => x.name === "custom_test_tree");
/** A tree request's cache identity: the scope without its ticks. */
const keyOf = (call) => {
  const s = { ...call.args.p_scope };
  delete s.nodes;
  for (const k of Object.keys(s)) if (Array.isArray(s[k])) s[k] = [...s[k]].sort();
  return JSON.stringify(Object.keys(s).sort().map((k) => [k, s[k]]));
};
const ready = (label = "the tree for the current choices") => ui.waitFor(() => b()?.ready, { label });
const rowNamed = (name) => {
  const row = [...b().index.rows.values()].find((r) => r.name === name);
  if (!row) throw new Error(`no row ${name}; rows: ${[...b().index.rows.values()].map((r) => r.name).join(", ")}`);
  return row.mkey;
};
/** Let the 300 ms debounce and any fetch it starts settle. */
const settle = () => sleep(700);

console.log("\ncustom-tests-provider.test.mjs");

await step("[1] ticks cost no request; filters and exams do, once each; a filter set seen before is cached", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor() });
  await ready();
  await settle();
  const before = c.calls.length;
  eq(treeCalls(c).length, 1, "one tree for SSC MTS");
  for (const name of ["Reasoning Ability and Problem Solving", "General Awareness", "Analogy", "General Awareness", "Time and Work"]) {
    b().tickNode(rowNamed(name));
    await sleep(40);
  }
  await settle();
  eq(c.calls.length, before, `no request on a tick (calls: ${c.calls.slice(before).map((x) => x.name).join(", ")})`);
  assert(b().draft.nodes.length > 0 && b().ready, "ticked, and still ready");

  b().setFilter("answer_types", ["single"]);
  await settle();
  await ready("the filtered tree");
  eq(treeCalls(c).length, 2, "a filter asks once");
  eq(treeCalls(c)[1].args.p_scope.answer_types, ["single"]);
  b().clearFilters();
  await settle();
  await ready();
  eq(treeCalls(c).length, 2, "back to no filters: the cached tree, no request");
  b().setCategories([MTS, CGL]);
  await settle();
  await ready("the two-exam tree");
  eq(treeCalls(c).length, 3, "another exam asks once");
  eq([...treeCalls(c)[2].args.p_scope.categories].sort(), [MTS, CGL].sort());
  const keys = treeCalls(c).map(keyOf);
  eq(new Set(keys).size, keys.length, "no tree asked for twice");
});

await step("[2] 'without this filter' trees: none outside the thin state, at most one per active filter in it, none twice", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor() });
  await ready();
  b().setFilter("answer_types", ["single"]);
  await settle();
  await ready();
  assert(!b().derived.thin, `not thin: ${b().derived.drawable}`);
  await settle();
  eq(treeCalls(c).length, 2, "filters on but not thin: the main tree only");

  // Time and Work holds 4: thin.
  b().tickNode(rowNamed("Time and Work"));
  await ui.waitFor(() => b().derived.thin, { label: "thin" });
  await settle();
  // Without answer_types is the unfiltered tree, already cached: no request.
  eq(treeCalls(c).length, 2, "the one alt tree was in the cache");
  b().setFilter("history", "unseen");
  await settle();
  await ready();
  await ui.waitFor(() => b().derived.thin, { label: "still thin" });
  await settle();
  const calls = treeCalls(c);
  const keys = calls.map(keyOf);
  eq(new Set(keys).size, keys.length, `no tree asked for twice: ${keys.join("\n")}`);
  // Main (single + unseen), plus "without answer_types" (unseen alone); "without history" (single) was cached.
  eq(calls.length, 4, "one main and at most one per active filter");
  const scopes = calls.slice(2).map((x) => [x.args.p_scope.answer_types, x.args.p_scope.history]);
  assert(scopes.some(([a, h]) => a === null && h === "unseen"), `the "without the question type" tree: ${JSON.stringify(scopes)}`);
  assert(b().widenings.length >= 1, "a widening is offered");
  // Untick: no longer thin, and nothing more is asked.
  b().tickNode(rowNamed("Time and Work"));
  await settle();
  eq(treeCalls(c).length, 4, "leaving the thin state asks nothing");
});

await step("[3] after a refetch: a ticked node a filter emptied stays and counts 0; all subjects ticked collapses", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor() });
  await ready();
  const mirror = b().index.rows.get(rowNamed("Mirror Images")).ids[0];
  b().tickNode(rowNamed("Mirror Images"));
  await ui.waitFor(() => b().draft.nodes.includes(mirror), { label: "Mirror Images ticked" });
  // Only maths has numeric questions: Mirror Images empties.
  b().setFilter("answer_types", ["numeric"]);
  await settle();
  await ready("the numeric tree");
  await settle();
  assert(b().draft.nodes.includes(mirror), `still ticked: ${JSON.stringify(b().draft.nodes)}`);
  eq(b().derived.drawable, 0, "counts 0");
  eq(b().derived.zero, true, "nothing matches");
  eq(Tree.emptiedPicks(b().index, b().draft.nodes, b().draft.nodeInfo).map((p) => p.name), ["Mirror Images"], "named as emptied");
  eq(b().bar.receipt, "No questions match these filters");
  b().clearFilters();
  await settle();
  await ready();
  eq(b().derived.drawable, 6, "Mirror Images back with its 6");

  // Reasoning and English ticked; only they hold multiple-choice questions.
  b().tickNode(rowNamed("Mirror Images"));
  b().tickNode(rowNamed("Reasoning Ability and Problem Solving"));
  await sleep(30);
  b().tickNode(rowNamed("English Language and Comprehension"));
  await ui.waitFor(() => b().draft.nodes.length === 2, { label: "two subjects ticked" });
  b().setFilter("answer_types", ["multi"]);
  await settle();
  await ready("the multiple-choice tree");
  await ui.waitFor(() => b().draft.nodes.length === 0, { label: "every subject left is ticked: everything", timeout: 3000 });
  eq(b().derived.drawable, 2, "both multiple-choice questions");
});

await step("[4] the draft is kept on the phone for the day; yesterday's is discarded", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor() });
  await ready();
  b().tickNode(rowNamed("General Awareness"));
  await ui.waitFor(() => {
    const raw = ui.window.localStorage.getItem("ct-draft-v1");
    return raw && JSON.parse(raw).draft.nodes.length === 1;
  }, { label: "saved 300 ms after the change" });
  const saved = JSON.parse(ui.window.localStorage.getItem("ct-draft-v1"));
  ui.unmount();
  // Today: picked up again, and said so.
  mountHost({ client: c, storage: { "ct-draft-v1": saved } });
  await ready();
  eq(b().draft.nodes.length, 1, "restored");
  eq(b().restoredLine, "Picked up where you left off: GA.", "the restored line names what was picked, with no count of its own");
  ui.unmount();
  // Yesterday's: gone, and removed.
  mountHost({ client: c, storage: { "ct-draft-v1": { ...saved, day: "2020-01-01" } } });
  await ui.waitFor(() => b(), { label: "mounted" });
  eq(b().draft.nodes, [], "not restored");
  eq(b().restoredLine, null);
  eq(ui.window.localStorage.getItem("ct-draft-v1"), null, "removed on read");
});

await step("[5] a Start fast or recipe draft replaces the draft: undoable with 'Started a new test', its messages posted", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor() });
  await ready();
  // Pristine: replaced without an undo.
  const quick = Quick.quickDraft("quick10", { bank: b().bank, tree: b().tree, category: MTS, token: Draft.makeClientToken() });
  let r = b().replaceDraft(quick.draft);
  eq(r, { replacedChanges: false });
  await ui.waitFor(() => b().draft.quick === "quick10", { label: "Quick 10 in" });
  eq(b().draft.lastChange, null, "nothing to undo");
  // With changes: replaced, undoable, and the recipe's message posted.
  b().tickNode(rowNamed("General Awareness"));
  await ui.waitFor(() => b().draft.nodes.length === 1, { label: "a change" });
  const subject = Quick.quickDraft(`subject:${rowNamed("Reasoning Ability and Problem Solving")}`, { bank: b().bank, tree: b().tree, category: MTS, token: Draft.makeClientToken() });
  r = b().replaceDraft(subject.draft, ["Some topics in this recipe no longer exist."]);
  eq(r, { replacedChanges: true });
  await ui.waitFor(() => b().draft.quick?.startsWith("subject:"), { label: "the subject draft" });
  eq(b().draft.lastChange?.label, "Started a new test");
  assert(b().messages.some((m) => m.text === "Some topics in this recipe no longer exist."), JSON.stringify(b().messages));
  b().undo();
  await ui.waitFor(() => b().draft.quick === "quick10" && b().draft.nodes.length === 1, { label: "undone: the earlier choices back" });
});

await step("[6] pins outside the picks are not reported until the tree for the current choices is in", async () => {
  const c = world.supabase("studentA");
  const held = c.hold("custom_test_tree");
  const mathsQ = world.questions.find((q) => q.category === "mts" && q.subject === "maths" && q.topic === "Percentage");
  const tree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
  const reasoning = tree.nodes.find((n) => n.level === 2 && n.name === "Reasoning Ability and Problem Solving");
  const pct = tree.nodes.find((n) => n.level === 4 && n.name === "Percentage" && n.category === MTS);
  const draft = draftFor({
    nodes: [reasoning.id],
    nodeInfo: { [reasoning.id]: { name: reasoning.name, level: 2, mkey: reasoning.key, category: MTS, ancestors: [], pathNames: [] } },
    pins: [{ id: mathsQ.id, node_id: pct.id, type: "pyq", year: 2024, exam_id: world.ids.papers.mts1, answer_type: "single" }],
  });
  mountHost({ client: c, initialDraft: draft });
  await ui.waitFor(() => b(), { label: "mounted" });
  await sleep(500);
  eq(b().ready, false, "the tree is held");
  eq(b().derived.pinsOut, [], "no 'outside your picks' while the tree is not in");
  held.release();
  await ready();
  await ui.waitFor(() => b().derived.pinsOut.length === 1, { label: "then the Maths pin is outside a Reasoning pick" });
});

await step("[7] no dependency list changes size, and a provider re-render that changed nothing re-renders no consumer", async () => {
  reactWarnings.length = 0;
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor() });
  await ready();
  // Thin, then filters toggled while thin: the alt-tree list grows and shrinks.
  b().tickNode(rowNamed("Time and Work"));
  await ui.waitFor(() => b().derived.thin, { label: "thin" });
  b().setFilter("answer_types", ["single"]);
  await settle();
  b().setFilter("history", "unseen");
  await settle();
  b().clearFilters();
  await settle();
  await ready();
  eq(reactWarnings, [], "React said nothing");
  await settle();
  const renders = probe().renders;
  const value = b();
  for (let i = 0; i < 3; i++) {
    probe().rerender();
    await sleep(30);
  }
  eq(probe().renders, renders, "the host re-rendered three times; the consumer did not");
  assert(b() === value, "the same context value");
  // A real change still reaches it.
  b().setMode("practice");
  await ui.waitFor(() => b().draft.mode === "practice", { label: "the change arrives" });
  assert(probe().renders > renders, "and re-renders the consumer");
});

await step("[8] a tick made in the last 300 ms before leaving is still kept; the draft a test was built from never comes back", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor() });
  await ready();
  const storage = ui.window.localStorage;
  b().tickNode(rowNamed("General Awareness"));
  await ui.waitFor(() => b().draft.nodes.length === 1, { label: "the tick is in the draft" });
  // ✕ → Leave, well inside the 300 ms the write waits.
  ui.unmount();
  const raw = storage.getItem("ct-draft-v1");
  assert(raw, "the draft was written on the way out");
  eq(JSON.parse(raw).draft.nodes.length, 1, "with the last tick");

  // Built: StartButton calls markCreated and navigates in the same tick.
  mountHost({ client: c, storage: { "ct-draft-v1": JSON.parse(raw) } });
  await ready();
  eq(b().draft.nodes.length, 1, "restored");
  b().tickNode(rowNamed("English Language and Comprehension"));
  await ui.waitFor(() => b().draft.nodes.length === 2, { label: "a second tick" });
  b().markCreated();
  ui.unmount();
  eq(storage.getItem("ct-draft-v1"), null, "nothing of the built test's draft is kept");
});

await step("[9] a tap that lands between a render and its re-check (Practice mode) is not undone by the re-check", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor({ n: 50, nTouched: true }) });
  await ready();
  const paper = world.ids.papers.mts1;
  // Once to fetch (and cache) the one-paper tree; the re-check clamps N to it.
  b().setFilter("papers", [paper]);
  await settle();
  await ready("the one-paper tree");
  await ui.waitFor(() => b().draft.n < 50, { label: "N clamped to one paper" });
  b().clearFilters();
  await settle();
  await ready();
  b().setCount(50);
  await ui.waitFor(() => b().draft.n === 50, { label: "N back to 50" });
  // Again: the tree is cached, so "ready" comes from the 300 ms settle timer,
  // not from a fetch, and the re-check that clamps N waits for React's
  // passive-effect pass. The tap lands in the commit before it.
  let tapped = false;
  probe().onLayout = (v) => {
    if (tapped || !v.ready || v.draft.filters.papers.length === 0) return;
    tapped = true;
    v.setMode("practice");
  };
  b().setFilter("papers", [paper]);
  await ui.waitFor(() => tapped, { label: "ready again, and the tap" });
  await settle();
  probe().onLayout = null;
  eq(b().draft.n, b().derived.n, "N re-clamped by the re-check");
  eq(b().draft.mode, "practice", "the tap's Practice mode survived the re-check");
});

// ─── Sections shaped by hand (UX 11), against the real draw ─────────────────
// Section 11 as rewritten on 2026-12-05: one verb (Move); everything picked is always in exactly one section.
const questionOf = (id) => world.questions.find((x) => x.id === id);
const testRow = async (id) => (await world.sql("select sections, question_count from public.custom_tests where id = $1", [id]))[0];
/** Mount on Set up with these step-1 ticks (by row name), N given, and wait for the tree. */
async function onSetupWith(client, names, n) {
  mountHost({ client, initialDraft: draftFor({ n, nTouched: true }), step: "setup" });
  await ready();
  for (const name of names) {
    b().tickNode(rowNamed(name));
    await sleep(40);
  }
  await settle();
  await ready();
}
const sectionsNow = () => b().derived.sections ?? [];
/** A section's key by its name (the tree lists subjects and chapters by name: English first, Maths third). */
const sectionKey = (name) => {
  const s = sectionsNow().find((x) => x.name === name);
  if (!s) throw new Error(`no section ${name}: ${sectionsNow().map((x) => x.name).join(", ")}`);
  return s.key;
};
/** A line (at any depth) of a section's card by its name: what moveLine and addSection take. */
const lineIn = (sectionName, lineName) => {
  const s = sectionsNow().find((x) => x.name === sectionName);
  if (!s) throw new Error(`no section ${sectionName}: ${sectionsNow().map((x) => x.name).join(", ")}`);
  const flat = (lines) => lines.flatMap((l) => [l, ...flat(l.parts)]);
  const line = flat(s.lines).find((l) => l.name === lineName);
  if (!line) throw new Error(`no line ${lineName} in ${sectionName}: ${flat(s.lines).map((l) => l.name).join(", ")}`);
  return line;
};
const MATHS_NAME = "Numerical and Mathematical Ability", REASONING_NAME = "Reasoning Ability and Problem Solving";
const ENGLISH_NAME = "English Language and Comprehension", GA_NAME = "General Awareness";
const waitSections = (test, label) => ui.waitFor(() => b().derived.sections && test(b().derived.sections), { label });
/** Every question of a created section, checked against what that section may hold. */
function assertInside(ids, allowed, label) {
  for (const id of ids) {
    const q = questionOf(id);
    assert(q, `${label}: an unknown question ${id}`);
    assert(allowed(q), `${label}: ${q.label} (${q.subject} · ${q.topic}) is outside the section`);
  }
}
/** The check itself bites: a section's questions against another section's topics must fail. */
function assertBites(ids, allowed, label) {
  let threw = false;
  try {
    assertInside(ids, allowed, label);
  } catch {
    threw = true;
  }
  assert(threw, `${label}: the inside-check passed questions that are not inside — it would catch nothing`);
}
/** The invariant on what is sent: the sections' node ids never overlap, and none is empty. */
function assertDisjoint(input) {
  const ids = input.sections.flatMap((s) => s.nodes);
  eq(new Set(ids).size, ids.length, "no node id is sent by two sections");
  assert(input.sections.every((s) => s.nodes.length > 0), "no section is empty");
}
let ownTest = null;
let ownInput = null;

await step("[10] example 1: Percentage + Analogy (two subjects) in a new section, by Add — each section's questions lie inside its own topics", async () => {
  const c = world.supabase("studentA");
  await onSetupWith(c, ["Percentage", "Profit and Loss", "Analogy", "Series", ENGLISH_NAME], 13);
  const before = c.calls.length;
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 3, "three sections, one per subject");
  eq(sectionsNow().map((s) => [s.label, s.name, s.lines.map((l) => l.name)]), [
    ["Section 1", ENGLISH_NAME, [ENGLISH_NAME]],
    ["Section 2", MATHS_NAME, ["Percentage", "Profit and Loss"]],
    ["Section 3", REASONING_NAME, ["Analogy", "Series"]],
  ]);
  eq(b().derived.sectionsEditor.helper, "Each section has its own questions. Tap Move to put a topic in another section.");
  const pick = [lineIn(MATHS_NAME, "Percentage").id, lineIn(REASONING_NAME, "Analogy").id];
  let r = b().addSection(pick);
  eq([r.ok, r.message, typeof r.undo], [true, "Added Section 4", "function"]);
  await waitSections((s) => s.length === 4 && s[3].name === "Percentage + Analogy", "a fourth section, named for what it holds");
  // Undo puts it back exactly; then again, for real.
  r.undo();
  await waitSections((s) => s.length === 3 && s[1].name === MATHS_NAME, "Undo: the app's three sections again");
  eq(b().draft.sections.own, undefined, "the app's own division, as before");
  r = b().addSection([lineIn(MATHS_NAME, "Percentage").id, lineIn(REASONING_NAME, "Analogy").id]);
  await waitSections((s) => s.length === 4, "added again");
  const added = r.focus.section;
  b().renameSection(added, "Section A");
  const [english, maths, reasoning] = [ENGLISH_NAME, "Profit and Loss", "Series"].map(sectionKey);
  for (const [key, n] of [[english, 3], [maths, 3], [reasoning, 3], [added, 4]]) b().setSectionCount(key, n);
  await waitSections((s) => s.map((x) => x.count).join() === "3,3,3,4" && s[3].name === "Section A", "3 + 3 + 3 + 4, renamed");
  eq(c.calls.length, before, `no sections action made a request (${c.calls.slice(before).map((x) => x.name).join(", ")})`);

  ownInput = b().createInput();
  assertDisjoint(ownInput);
  eq(ownInput.scope.nodes.length, 5, "scope.nodes stays the picks");
  eq(ownInput.sections.map((s) => [s.name, s.nodes.length, s.count]), [[ENGLISH_NAME, 1, 3], ["Profit and Loss", 1, 3], ["Series", 1, 3], ["Section A", 2, 4]]);
  const made = await world.call("studentA", "custom_test_create", { p_test: ownInput });
  eq(made.ok, true, `created: ${JSON.stringify(made).slice(0, 200)}`);
  ownTest = made.id;
  const row = await testRow(made.id);
  eq(row.sections.map((s) => [s.name, s.question_ids.length]), [[ENGLISH_NAME, 3], ["Profit and Loss", 3], ["Series", 3], ["Section A", 4]], "in the student's order");
  const [s1, s2, s3, s4] = row.sections.map((s) => s.question_ids);
  assertInside(s1, (q) => q.subject === "english" && !!q.topic, "English");
  assertInside(s2, (q) => q.topic === "Profit and Loss", "Profit and Loss");
  assertInside(s3, (q) => q.topic === "Series", "Series");
  assertInside(s4, (q) => ["Percentage", "Analogy"].includes(q.topic), "Section A");
  assertBites(s4, (q) => q.topic === "Series", "the check against the wrong section");
  const all = row.sections.flatMap((s) => s.question_ids);
  eq(new Set(all).size, all.length, "no question twice");
});

await step("[11] examples 2 and 3: topics grouped their own way, two subjects merged and put first — by Move and Move section up", async () => {
  const c = world.supabase("studentA");
  await onSetupWith(c, ["Percentage", "Profit and Loss", "Time and Work", "Simplification"], 6);
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 2, "one section per chapter");
  eq(sectionsNow().map((s) => s.name), ["Algebra", "Arithmetic"], "Algebra sorts first");
  let r = b().moveLine(lineIn("Arithmetic", "Percentage").id, sectionKey("Algebra"));
  eq([r.ok, r.message], [true, "Moved Percentage to Section 1"]);
  await waitSections((s) => s[0].name === "Simplification + Percentage", "the name follows what it holds");
  eq(sectionsNow().map((s) => s.name), ["Simplification + Percentage", "Profit and Loss + Time and Work"]);
  eq(b().derived.sectionsEditor.startAgain, "Start again with one section per chapter");
  for (const s of sectionsNow()) b().setSectionCount(s.key, 3);
  await waitSections((s) => s[0].count === 3 && s[1].count === 3, "3 and 3");
  let input = b().createInput();
  assertDisjoint(input);
  const made = await world.call("studentA", "custom_test_create", { p_test: input });
  const [s1, s2] = (await testRow(made.id)).sections.map((s) => s.question_ids);
  assertInside(s1, (q) => ["Percentage", "Simplification"].includes(q.topic), "section 1");
  assertInside(s2, (q) => ["Profit and Loss", "Time and Work"].includes(q.topic), "section 2");
  eq([s1.length, s2.length], [3, 3]);
  ui.unmount();

  await onSetupWith(c, [MATHS_NAME, REASONING_NAME, ENGLISH_NAME], 12);
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 3, "one per subject");
  r = b().moveLine(lineIn(REASONING_NAME, REASONING_NAME).id, sectionKey(MATHS_NAME));
  eq([r.message, r.focus.section], ["Section 3 had nothing left and was removed", sectionKey(MATHS_NAME)]);
  await waitSections((s) => s.length === 2, "two sections");
  eq(sectionsNow().map((s) => [s.name, s.count]), [[ENGLISH_NAME, 4], ["Maths + Reasoning", 8]], "the merged section kept both counts");
  r = b().moveSection(sectionKey("Maths + Reasoning"), -1);
  await waitSections((s) => s[0].name === "Maths + Reasoning", "moved up");
  input = b().createInput();
  assertDisjoint(input);
  const merged = await world.call("studentA", "custom_test_create", { p_test: input });
  const rows = (await testRow(merged.id)).sections;
  eq(rows.map((s) => [s.name, s.question_ids.length]), [["Maths + Reasoning", 8], [ENGLISH_NAME, 4]], "drawn in the student's order");
  assertInside(rows[0].question_ids, (q) => ["maths", "reasoning"].includes(q.subject) && !!q.topic, "Maths + Reasoning");
  assertInside(rows[1].question_ids, (q) => q.subject === "english" && !!q.topic, "English");
  assertBites(rows[1].question_ids, (q) => q.subject === "maths", "English against Maths");
});

await step("[12] a pin in a moved topic is drawn in the section that now holds it; a chapter with no-topic questions moves whole", async () => {
  const c = world.supabase("studentA");
  await onSetupWith(c, [MATHS_NAME, ENGLISH_NAME], 6);
  const pct = world.questions.find((q) => q.category === "mts" && q.topic === "Percentage" && q.published && !q.excluded);
  const pctNode = b().index.rows.get(rowNamed("Percentage")).ids[0];
  b().pin({ id: pct.id, node_id: pctNode, type: "pyq", year: null, exam_id: world.ids.papers[pct.paper], answer_type: "single" });
  await ui.waitFor(() => b().draft.pins.length === 1, { label: "pinned" });
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 2, "two sections");
  eq(sectionsNow().map((s) => [s.name, s.pins]), [[ENGLISH_NAME, 0], [MATHS_NAME, 1]], "in Maths first");
  const r = b().moveLine(lineIn(MATHS_NAME, "Percentage").id, sectionKey(ENGLISH_NAME));
  eq(r.message, "Moved Percentage to Section 1");
  await waitSections((s) => s[0].pins === 1, "the pin follows Percentage");
  eq(sectionsNow().map((s) => [s.pins, s.min]), [[1, 1], [0, 1]]);
  let input = b().createInput();
  assertDisjoint(input);
  const made = await world.call("studentA", "custom_test_create", { p_test: input });
  const [s1, s2] = (await testRow(made.id)).sections.map((s) => s.question_ids);
  assert(s1.includes(pct.id), "the server put the pin in the English section, which holds Percentage now");
  assert(!s2.includes(pct.id), "and not in Maths");
  assertInside(s2, (q) => q.subject === "maths" && !!q.topic && q.topic !== "Percentage", "Maths without Percentage");
  ui.unmount();

  // Verbal Reasoning holds 2 questions under the pending "Coding Decoding": its topics cannot leave it one by one,
  // and moved whole it takes them along — every question of it, the 2 included, is drawn in the English section.
  await onSetupWith(c, [REASONING_NAME, ENGLISH_NAME], 10);
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 2, "two sections");
  const verbal = lineIn(REASONING_NAME, "Verbal Reasoning");
  eq([verbal.hiddenN, verbal.hiddenNote, verbal.parts.map((p) => p.canMove)], [2, "2 more here have no topic yet, so this chapter moves as a whole.", [false, false]]);
  eq(b().moveLine(lineIn(REASONING_NAME, "Analogy").id, sectionKey(ENGLISH_NAME)).ok, false, "a topic of it alone is refused");
  eq(b().moveLine(verbal.id, sectionKey(ENGLISH_NAME)).message, "Moved Verbal Reasoning to Section 1");
  await waitSections((s) => s[0].name === "English + Verbal Reasoning", "moved whole");
  const english = sectionsNow()[0];
  b().setSectionCount(english.key, english.available);
  await waitSections((s) => s[0].count === english.available, "every question it holds");
  input = b().createInput();
  assertDisjoint(input);
  const whole = await world.call("studentA", "custom_test_create", { p_test: input });
  const [w1, w2] = (await testRow(whole.id)).sections.map((s) => s.question_ids);
  for (const id of world.ids.questions.pending) assert(w1.includes(id), "the 2 with no topic yet went with their chapter");
  assertInside(w1, (q) => (q.subject === "english" && !!q.topic) || ["Analogy", "Series", "Coding Decoding"].includes(q.topic), "English + Verbal Reasoning");
  assertInside(w2, (q) => ["Mirror Images", "Paper Folding"].includes(q.topic), "Non Verbal Reasoning");
});

await step("[13] 'New questions' on the saved test gives the same sections back", async () => {
  assert(ownTest && ownInput, "step [10] made a test");
  const c = world.supabase("studentA");
  const detail = await world.call("studentA", "custom_test_get", { p_test_id: ownTest });
  const tree = await world.call("studentA", "custom_test_tree", { p_scope: detail.recipe.scope });
  const bank = await world.call("studentA", "custom_test_bank", {});
  const { draft, messages } = Quick.recipeDraft(detail, tree, bank, Draft.makeClientToken());
  eq(messages, [], "nothing vanished");
  eq(draft.sections.own, true, "the student's own division");
  mountHost({ client: c, initialDraft: draft, step: "setup" });
  await ready();
  await settle();
  eq(b().messages.map((m) => m.text), [], "the cross-step re-check had nothing to say");
  const again = b().createInput();
  eq(again.sections.map((s) => [s.name, [...s.nodes].sort(), s.count, s.seconds]), ownInput.sections.map((s) => [s.name, [...s.nodes].sort(), s.count, s.seconds]), "same names, contents, counts and clocks");
  eq([b().derived.sectionsEditor.own, b().derived.untaggedNote], [true, null], "the student's own, nothing left out");
  eq(again.prefer_not.length, 13, "last time's questions are avoided");
});

await step("[14] no sections action makes a request; Remove down to one switches sections off and Undo brings them back exactly", async () => {
  const c = world.supabase("studentA");
  await onSetupWith(c, [MATHS_NAME, REASONING_NAME, ENGLISH_NAME, GA_NAME], 12);
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 4, "four sections");
  const before = c.calls.length;
  const trees = treeCalls(c).length;
  let r = b().moveLine(lineIn(REASONING_NAME, "Mirror Images").id, "new");
  eq(r.message, "Moved Mirror Images to Section 5");
  await waitSections((s) => s.length === 5 && s[4].name === "Mirror Images", "a fifth, holding Mirror Images");
  r = b().moveSection(sectionKey(MATHS_NAME), -1);
  await waitSections((s) => s[1].name === MATHS_NAME, "Maths moved up");
  eq(b().derived.sectionsEditor.startAgain, "Start again with one section per subject");
  r = b().startSectionsAgain();
  eq(r.message, "Sections are back to one per subject");
  await waitSections((s) => s.length === 4 && !b().draft.sections.own, "the app's division again");
  r.undo();
  await waitSections((s) => s.length === 5 && b().draft.sections.own, "and undone");
  // Remove down to one: off, the size kept; Undo restores the sections, N and nTouched exactly.
  const nBefore = b().draft.n;
  for (let i = 0; i < 3; i++) {
    const first = sectionsNow()[0];
    r = b().removeSection(first.key, first.removeDefault);
    eq(r.ok, true, `removed ${first.name}`);
    await waitSections((s) => s.length === 4 - i, `${4 - i} left`);
  }
  const last = sectionsNow()[0];
  eq(last.removeTargets.length, 1, "with two sections, one place to go");
  const exactly = JSON.stringify([b().draft.sections, b().draft.n, b().draft.nTouched]);
  r = b().removeSection(last.key);
  eq([r.off, r.message], [true, "Everything is in one test again, so sections are off"]);
  await ui.waitFor(() => !b().draft.sections, { label: "sections off" });
  eq(b().derived.n, nBefore, "the test kept its size");
  const undoOff = r.undo;
  undoOff();
  await waitSections((s) => s.length === 2, "Undo: two sections again");
  eq(JSON.stringify([b().draft.sections, b().draft.n, b().draft.nTouched]), exactly, "exactly as before: sections, N and whether N was set by hand");
  await settle();
  eq(c.calls.length, before, `no request (${c.calls.slice(before).map((x) => x.name).join(", ")})`);
  eq(treeCalls(c).length, trees, "the tree was not asked again");
});

await step("[15] a submitted sitting reads the tree again: what was seen and got wrong moved (history filters count differently)", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor(), step: "choose" });
  await ready();
  b().tickNode(rowNamed("Mirror Images"));
  await settle();
  const trees = treeCalls(c).length;
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3 }) });
  const s = await world.call("studentA", "custom_test_start", { p_test_id: t.id });
  const done = await Api.ctSubmit(s.attempt.id, {});
  eq(done.ok, true, "submitted");
  await ui.waitFor(() => treeCalls(c).length > trees, { label: "the tree asked again after the submit", timeout: 5000 });
});

await step("[16] unticking an exam takes out the questions always included from it, says so, and Undo brings them back (R9); a question left out from it stays left out", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor({ categories: [MTS, CGL] }), step: "choose" });
  await ready();
  const cglIds = world.questions.filter((q) => q.category === "cgl" && !q.excluded).map((q) => q.id);
  const [cglId, cglLeftId] = cglIds;
  const mtsId = world.questions.find((q) => q.category === "mts" && !q.excluded && q.paper === "mts2").id;
  const cards = await world.call("studentA", "custom_test_questions", { p_scope: { categories: [MTS, CGL], language: "en" }, p_ids: [cglId, mtsId, cglLeftId] });
  eq(cards.questions.length, 3, "three cards");
  for (const q of cards.questions) {
    if (q.id === cglLeftId) b().remove(q);
    else b().pin(q);
  }
  await ui.waitFor(() => b().draft.pins.length === 2 && b().draft.removed.length === 1, { label: "two always included, one left out" });
  const r = b().setCategories([MTS]);
  eq(r.message, "Your Always include choices from SSC CGL were cleared");
  await ui.waitFor(() => b().draft.categories.length === 1, { label: "CGL unticked" });
  eq(b().draft.pins.map((p) => p.id), [mtsId], "the CGL one left the test; the MTS one stayed");
  // A left-out question is not thrown away with no word: while CGL is unticked it leaves nothing out,
  // and ticking CGL again keeps it out, as the student chose.
  eq(b().draft.removed.map((x) => x.id), [cglLeftId], "the CGL question left out is still left out");
  b().undo();
  await ui.waitFor(() => b().draft.categories.length === 2, { label: "undone" });
  eq(b().draft.pins.map((p) => p.id).sort(), [cglId, mtsId].sort(), "Undo brought it back");
});

await step("[17] a notice a change raised goes when Undo takes that change back", async () => {
  const c = world.supabase("studentA");
  await onSetupWith(c, [MATHS_NAME, REASONING_NAME], 12);
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 2, "two sections");
  await settle();
  const said = b().messages.length;
  // Unticking a topic: an undoable change of picks, as the topic list sends it.
  const next = Tree.toggleRow(b().index, rowNamed(REASONING_NAME), b().draft.nodes, b().draft.nodeInfo);
  b().dispatch({ type: "setNodes", nodes: next.nodes, nodeInfo: next.nodeInfo, label: REASONING_NAME });
  await ui.waitFor(() => b().messages.length > said, { label: "a notice for the picks change" });
  const raised = b().messages.slice(said).map((m) => m.text);
  b().undo();
  await ui.waitFor(() => b().draft.sections?.list.length === 2, { label: "sections back" });
  await settle();
  const left = b().messages.map((m) => m.text).filter((t) => raised.includes(t));
  eq(left, [], `the notice of the undone change is gone (raised: ${raised.join(" | ")})`);
});

await step("[18] with two exams ticked, a card always included or left out keeps the exam it came from (R9 after a filter forgets its topic)", async () => {
  const c = world.supabase("studentA");
  mountHost({ client: c, initialDraft: draftFor({ categories: [MTS, CGL] }), step: "choose" });
  await ready();
  const cgl = world.questions.filter((q) => q.category === "cgl" && !q.excluded).map((q) => q.id);
  const cards = await world.call("studentA", "custom_test_questions", { p_scope: { categories: [MTS, CGL], language: "en" }, p_ids: cgl.slice(0, 2) });
  eq(cards.questions.length, 2, "two CGL cards");
  b().pin(cards.questions[0]);
  b().remove(cards.questions[1]);
  await ui.waitFor(() => b().draft.pins.length === 1 && b().draft.removed.length === 1, { label: "one in, one out" });
  eq(b().draft.pins[0].category, CGL, "the always-included ref says SSC CGL, so unticking CGL finds it even once the tree no longer holds its topic");
  eq(b().draft.removed[0].category, CGL, "the left-out ref says SSC CGL too");
});

await step("[19] a Practice answer checked (no Submit) reads the tree again the next time the builder opens, and fetches nothing while it is away", async () => {
  const c = world.supabase("studentA");
  Object.assign(globalThis.__ctProbe, { renders: 0, value: null, rerender: null, onLayout: null });
  ui = mountScreen(bundle, { supabase: c, url: "/b", routes: { "/b": { entry: "Host", props: { initialDraft: draftFor({ filters: { ...Draft.EMPTY_FILTERS, history: "unseen" } }), step: "choose" } } } });
  await ready();
  await settle();
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, mode: "practice" }) });
  const s = await world.call("studentA", "custom_test_start", { p_test_id: t.id });
  // The runner: the builder is not on screen (same cache, as in the app).
  ui.navigate("/runner");
  await ui.waitFor(() => ui.route(), { label: "away from the builder" });
  const away = treeCalls(c).length;
  const q = s.sections[0].questions[0];
  const r = await Api.ctCheck(s.attempt.id, q.id, world.keyOf(q.id), 5);
  eq(r.ok, true, "checked");
  await settle();
  eq(treeCalls(c).length, away, "nothing fetched while the runner is on screen");
  // Left without Submit (Practice shows the answers as it goes); back to the builder within five minutes.
  ui.navigate("/b");
  await ready();
  await ui.waitFor(() => treeCalls(c).length === away + 1, { label: "the tree asked again once", timeout: 5000 });
  const fresh = await world.call("studentA", "custom_test_tree", { p_scope: treeCalls(c).at(-1).args.p_scope });
  await ui.waitFor(() => b().tree?.total === fresh.total, { label: `the tree on screen is the server's (${fresh.total})` });
});

/** Percentage + Analogy, sections on, Maths 2 and Reasoning 7 typed, then 5 Analogy questions left out: the cards show 2 + 2. */
async function cutDownCard(c) {
  await onSetupWith(c, ["Percentage", "Analogy"], 9);
  b().setSectionsOn(true);
  await waitSections((s) => s.length === 2, "two sections");
  b().setSectionCount(sectionKey(MATHS_NAME), 2);
  b().setSectionCount(sectionKey(REASONING_NAME), 7);
  await waitSections((s) => s[0].count === 2 && s[1].count === 7, "2 + 7 typed");
  const analogy = world.questions.filter((q) => q.category === "mts" && q.topic === "Analogy" && !q.excluded).map((q) => q.id).slice(0, 5);
  const cards = await world.call("studentA", "custom_test_questions", { p_scope: { categories: [MTS], language: "en" }, p_ids: analogy });
  eq(cards.questions.length, 5, "five Analogy cards");
  for (const q of cards.questions) b().remove(q);
  await waitSections((s) => s[0].count === 2 && s[1].count === 2, "the cards show 2 + 2");
  await settle();
  eq(b().derived.n, 4, "Total 4");
  return b().draft.sections.list.map((x) => x.count);
}

await step("[20] sections go off by the switch, Remove, a Move into one, or a change of picks: the test keeps the size the cards showed (R1)", async () => {
  const c = world.supabase("studentA");
  eq(await cutDownCard(c), [2, 7], "the stored counts are still the typed ones");
  b().setSectionsOn(false);
  await ui.waitFor(() => !b().draft.sections, { label: "off by the switch" });
  eq(b().derived.n, 4, "the switch keeps 4 (the stored counts make 9)");

  await cutDownCard(c);
  const removed = b().removeSection(sectionKey(REASONING_NAME));
  eq(removed.off, true, "Remove left one section");
  await ui.waitFor(() => !b().draft.sections, { label: "off by Remove" });
  eq(b().derived.n, 4, "Remove keeps 4");

  await cutDownCard(c);
  const moved = b().moveLine(lineIn(REASONING_NAME, "Analogy").id, sectionKey(MATHS_NAME));
  eq(moved.off, true, "the Move left one section");
  await ui.waitFor(() => !b().draft.sections, { label: "off by a Move" });
  eq(b().derived.n, 4, "the Move keeps 4");

  await cutDownCard(c);
  const said = b().messages.length;
  b().tickNode(rowNamed("Analogy")); // "Your test": Remove Analogy — Percentage alone is one topic
  await ui.waitFor(() => !b().draft.sections, { label: "off by the picks" });
  await settle();
  eq(b().derived.n, 4, "a change of picks keeps 4 (the stored counts make 9, cut to Percentage's 7)");
  eq(b().messages.slice(said).map((m) => m.text), ["Sections are off — your picks now hold one topic."], "and says no 'Only 7 questions now'");
});

// ── Had before (the owner's decision of 2026-12-09): with a history filter on, "of n available" is the database's number ──
const hadCalls = (c) => c.calls.filter((x) => x.name === "ct_had_before");
/**
 * What the database can draw for the builder's choices: the scope's questions with every filter applied
 * (custom_test__match, as custom_test__draw reads it), minus the left-out ones, plus the always-included
 * ones that are not among them. Worked out in SQL as the owner — nothing of the client's is used.
 */
async function databaseCanDraw(w, user, scopeNow, removed, pins) {
  const rows = await w.sql(
    `with s as (select public.custom_test__scope($2::jsonb) as scope)
     select m.id from s, public.custom_test__match($1::uuid, s.scope) m
     where m.f_type and m.f_year and m.f_paper and m.f_family and m.f_history and m.f_nodes`,
    [w.ids.users[user], JSON.stringify(scopeNow)]
  );
  const pool = new Set(rows.map((r) => r.id));
  for (const id of removed) pool.delete(id);
  for (const id of pins) pool.add(id);
  return pool.size;
}
/** Analogy ticked; Asha has had a[0..2] (a[2] wrongly); a[0] and a[4] left out, a[1] and a[5] always included. */
async function hadScene(w, c) {
  await w.resetCustomTests();
  const mts = w.ids.categories.mts;
  const a = w.questions.filter((q) => q.category === "mts" && q.topic === "Analogy" && q.published && !q.excluded).map((q) => q.id);
  assert(a.length >= 7, `enough Analogy questions to tell the numbers apart (${a.length})`);
  const made = await w.call("studentA", "custom_test_create", { p_test: w.createInput({ count: 4, pinned: a.slice(0, 4), start: true }) });
  const attemptId = made.attempt.attempt.id;
  await w.call("studentA", "custom_test_save", {
    p_attempt_id: attemptId,
    p_patch: { [a[0]]: { a: w.keyOf(a[0]) }, [a[1]]: { a: w.keyOf(a[1]) }, [a[2]]: { a: w.wrongAnswerFor(a[2]) } },
  });
  eq((await w.call("studentA", "custom_test_submit", { p_attempt_id: attemptId })).ok, true, "her earlier test is graded");
  mountHost({ client: c, initialDraft: { ...Draft.newDraft(Draft.makeClientToken(), { categories: [mts], language: "en" }), n: 5, nTouched: true }, step: "setup" });
  await ready();
  b().tickNode(rowNamed("Analogy"));
  await ui.waitFor(() => b().draft.nodes.length > 0, { label: "Analogy ticked" });
  // Every Analogy question the bank holds, as the screen counts them with no filter and nothing marked.
  const total = b().derived.drawable;
  assert(total >= 7 && total <= a.length, `Analogy on screen: ${total} (seeded: ${a.length})`);
  const cards = await w.call("studentA", "custom_test_questions", { p_scope: { categories: [mts], language: "en" }, p_ids: [a[0], a[4], a[1], a[5], a[6]] });
  const card = (id) => cards.questions.find((q) => q.id === id);
  b().remove(card(a[0]));
  b().remove(card(a[4]));
  b().pin(card(a[1]));
  b().pin(card(a[5]));
  await ui.waitFor(() => b().draft.removed.length === 2 && b().draft.pins.length === 2, { label: "two left out, two always included" });
  await settle();
  return { a, card, total };
}
const truthNow = (w) => databaseCanDraw(w, "studentA", b().scope, b().draft.removed.map((r) => r.id), b().draft.pins.map((p) => p.id));

await step("[21] no history filter: the server is never asked what she has had — with questions always included and left out, or with the filter on and none of hers", async () => {
  const c = world.supabase("studentA");
  const { total } = await hadScene(world, c);
  eq(hadCalls(c).length, 0, "questions always included and left out, no history filter: not asked");
  eq(b().derived.drawable, total - 2, "every Analogy question but the two left out");
  eq(b().derived.drawable, await truthNow(world), "the database's number");
  // The filter on, nothing of hers marked: the tree's own count is the whole answer.
  ui.unmount();
  const c2 = world.supabase("studentA");
  mountHost({ client: c2, initialDraft: draftFor({ filters: { ...Draft.EMPTY_FILTERS, history: "unseen" } }), step: "setup" });
  await ready();
  b().tickNode(rowNamed("Analogy"));
  await settle();
  await ready();
  eq(hadCalls(c2).length, 0, "'Not seen before' with nothing always included or left out: not asked");
  eq(b().derived.drawable, total - 3, "the 3 she has had are not offered");
});

await step("[22] 'Not seen before' or 'Got wrong before' with questions of hers: asked once, and 'of n available' is the database's number", async () => {
  const c = world.supabase("studentA");
  const { a, card, total } = await hadScene(world, c);
  b().setFilter("history", "unseen");
  await settle();
  await ready("the tree read with 'Not seen before', and the server's word");
  eq(hadCalls(c).length, 1, "asked once");
  eq(hadCalls(c)[0].args.p_ids, [a[0], a[1], a[4], a[5]].sort(), "about her four questions, and nothing else");
  // She has had 3 of them. Not seen: total − 3. Left out among those: a[4] only (a[0] she has had). Always
  // included from outside them: a[1] only (a[5] is one of them). So total − 3 − 1 + 1.
  eq(b().derived.drawable, total - 3, "total − 3 (counted without the server's word it was total − 5)");
  eq(b().derived.drawable, await truthNow(world), "the database's number");
  eq(b().derived.bounds.max, total - 3, "and it is the most she can ask for");

  b().setFilter("history", "wrong");
  await settle();
  await ready("the tree read with 'Got wrong before'");
  eq(hadCalls(c).length, 1, "the other history filter: the same four questions, not asked again");
  // Got wrong: a[2] alone. Neither left-out question is it; both always-included ones are outside it: 1 + 2.
  eq(b().derived.drawable, 3, "1 got wrong + her 2 always included (without the server's word: 2)");
  eq(b().derived.drawable, await truthNow(world), "the database's number");

  b().setFilter("history", "unseen");
  await settle();
  await ready();
  // One more question of hers. The last answer stays on screen while its own is fetched: no "counting…" for a pin.
  const word = c.hold("ct_had_before");
  b().pin(card(a[6]));
  await ui.waitFor(() => hadCalls(c).length === 2, { label: "one more question of hers: asked again", timeout: 5000 });
  eq(hadCalls(c)[1].args.p_ids, [a[0], a[1], a[4], a[5], a[6]].sort());
  await settle();
  eq(b().ready, true, "the count stays up while the server is asked about one more");
  word.release();
  await ui.waitFor(() => hadCalls(c)[1].data !== undefined, { label: "the answer about the five", timeout: 5000 });
  await settle();
  eq(b().derived.drawable, total - 3, "a[6] was already among the ones not seen: the number does not move");
  eq(b().derived.drawable, await truthNow(world), "the database's number");
});

await step("[23] after a sitting the server is asked again: what she has had moved", async () => {
  const c = world.supabase("studentA");
  const { a, total } = await hadScene(world, c);
  b().setFilter("history", "unseen");
  await settle();
  await ready();
  eq(hadCalls(c).length, 1);
  eq(b().derived.drawable, total - 3);
  // She now answers a[5] — one she always includes — in another test.
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 1, pinned: [a[5]], start: true }) });
  await world.call("studentA", "custom_test_save", { p_attempt_id: t.attempt.attempt.id, p_patch: { [a[5]]: { a: world.keyOf(a[5]) } } });
  eq((await Api.ctSubmit(t.attempt.attempt.id, {})).ok, true, "submitted");
  await ui.waitFor(() => hadCalls(c).length === 2, { label: "asked again after the submit", timeout: 5000 });
  await settle();
  await ready();
  // Not seen is one fewer (a[5]); it is always included all the same, now from outside: the number stays.
  eq(b().derived.drawable, total - 3, "4 had; a[4] left out among the rest; a[1] and a[5] on top");
  eq(b().derived.drawable, await truthNow(world), "the database's number");
});

await step("[24] after a sitting the tree and the server's word are both read again: nothing is counted from one new answer and one old, whichever comes first", async () => {
  const c = world.supabase("studentA");
  const { a, total } = await hadScene(world, c);
  b().setFilter("history", "unseen");
  await settle();
  await ready();
  eq([b().derived.drawable, b().draft.n], [total - 3, total - 3], "she asks for every question there is");
  const said = () => b().messages.map((m) => m.text);
  const before = said();
  const sit = async (id) => {
    const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 1, pinned: [id], start: true }) });
    await world.call("studentA", "custom_test_save", { p_attempt_id: t.attempt.attempt.id, p_patch: { [id]: { a: world.keyOf(id) } } });
    eq((await Api.ctSubmit(t.attempt.attempt.id, {})).ok, true, "submitted");
  };
  const analogyOnScreen = () => [...b().index.rows.values()].find((r) => r.name === "Analogy")?.n;

  // The tree first. She answers a[5], one she always includes: the new tree no longer counts it and the old
  // word still calls it "not seen" — one question short of the truth, and she had asked for them all.
  const word = c.hold("ct_had_before");
  await sit(a[5]);
  await ui.waitFor(() => analogyOnScreen() === total - 4, { label: "the new tree is in; the word is still on its way", timeout: 5000 });
  await settle();
  eq(b().draft.n, total - 3, "her size is not cut to the number in between");
  eq(b().ready, false, "still counting: the word on her questions is not in");
  word.release();
  await ui.waitFor(() => hadCalls(c).length === 2 && hadCalls(c)[1].data !== undefined, { label: "the word is in", timeout: 5000 });
  await ready();
  await settle();
  eq([b().derived.drawable, b().draft.n], [total - 3, total - 3], "the same number as before, and her size with it");
  eq(said(), before, "nothing was said: nothing changed for her");
  eq(b().derived.drawable, await truthNow(world), "the database's number");

  // The word first. She answers a[4], one she leaves out: the new word no longer takes it off the count and
  // the old tree still counts it — one question too many on screen.
  const trees = c.hold("custom_test_tree");
  await sit(a[4]);
  await ui.waitFor(() => b().index.had?.seen.has(a[4]), { label: "the new word is in; the tree is still on its way", timeout: 5000 });
  await settle();
  eq(b().ready, false, "still counting: the tree is not in");
  trees.release();
  await ui.waitFor(() => analogyOnScreen() === total - 5, { label: "the new tree is in", timeout: 5000 });
  await ready();
  await settle();
  eq([b().derived.drawable, b().draft.n], [total - 3, total - 3], "the same number again");
  eq(said(), before, "and nothing said");
  eq(b().derived.drawable, await truthNow(world), "the database's number");
});

// LAST: api.ts remembers for five minutes that the function is not there.
// A database with the first file only, made outside the step (a second PGlite takes its time).
const older = await createWorld({ firstFileOnly: true, settings: { max_tests_per_day: 200, max_saved: 500 } });
await step("[25] the second file not pasted yet: asked once, 'cannot say', the builder counts as it did before — no error, and not asked again", async () => {
  try {
    const c = older.supabase("studentA");
    const { a, card, total } = await hadScene(older, c);
    b().setFilter("history", "unseen");
    await settle();
    await ready("ready without the function");
    eq(hadCalls(c).length, 1, "asked once");
    eq(b().derived.drawable, total - 5, "as before the function existed: both left-out and both always-included questions counted as inside");
    eq(b().error ?? null, null, "nothing is wrong on screen");
    b().pin(card(a[6]));
    await ui.waitFor(() => b().draft.pins.length === 3, { label: "one more always included" });
    await settle();
    eq(hadCalls(c).length, 1, "not asked again: the answer was 'no such function'");
    eq(b().ready, true, "and the builder is not left waiting");
  } finally {
    ui?.unmount?.();
    await older.close();
  }
});

await world.close();
console.error = realError;
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) for (const f of failures) console.log(`  - ${f.name}: ${f.error}`);
// The house toast keeps a timer; exit rather than wait for it.
process.exit(failed ? 1 : 0);
