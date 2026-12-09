/**
 * custom-tests-builder-choose.test.mjs — the builder's first half, as a student
 * uses it: the frame and its bar, the exam step, the tree, filters and the
 * recipe (docs/custom-tests-ux.md 3.3–3.6, 3.8, 4.1–4.5, 4.9, 4.12, 8).
 *
 * The REAL page (src/pages/CustomTestBuilder.tsx) is bundled with esbuild and
 * mounted in jsdom (helpers/customTestsScreen.mjs); every request it makes runs
 * the REAL custom-test SQL in PGlite as studentA (helpers/customTestsWorld.mjs).
 * Expected counts are read from custom_test_tree itself, never typed in.
 *
 *   [1]  the first step is the exam step, with its heading and an empty bar
 *   [2]  ticking an exam; on to "What do you want to practise?"
 *   [3]  one subject: receipt and button to that subject's count; no request per tick
 *   [4]  two topics in one subject: ▣ and "13 of 28"
 *   [5]  every subject ticked collapses to Everything and the full total
 *   [6]  search finds a topic and ticks it
 *   [7]  a year filter: counts, "Filters · 1 on", the receipt's filter suffix
 *   [8]  the thin topic (4 questions) and its widening action
 *   [9]  a filter that leaves nothing: the zero state and "Undo that"
 *   [10] the recipe drawer removes a part; Undo brings it back
 *   [11] a reload restores the draft: "Picked up where you left off"
 *   [12] a second exam of the group merges subjects; another group asks first
 *   [13] the tree's keys: arrows, Space, Home/End, type-ahead
 *   [14] ?step=setup with an empty draft is replaced by the first step
 *   [15] what the database holds: nothing built, no tree request carried ticks
 *
 * Prints SKIP and exits 0 without esbuild, jsdom or PGlite.
 * Run: node src/__tests__/custom-tests-builder-choose.test.mjs
 */

import { createWorld } from "./helpers/customTestsWorld.mjs";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";

let bundle = null;
try {
  bundle = await bundleScreens({ name: "builder-choose", entries: { Builder: "src/pages/CustomTestBuilder.tsx" } });
} catch (e) {
  console.log(`\n  ❌ the builder did not bundle: ${e?.message ?? e}`);
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log("\n  ⏭  SKIP — custom-tests-builder-choose needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  process.exit(0);
}

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => (timer = setTimeout(() => rej(new Error("step still running after 30 s")), 30000)))]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
  } finally {
    clearTimeout(timer);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
const eq = (a, b, m) => {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m || "mismatch"}: expected ${y}, got ${x}`);
};

const fmt = (n) => new Intl.NumberFormat("en-IN").format(n);
const qs = (n) => `${fmt(n)} ${n === 1 ? "question" : "questions"}`;

// ─── Expected numbers, from the real tree ───────────────────────────────────
const MTS = world.ids.categories.mts;
const CGL = world.ids.categories.cgl;
const mtsTree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
const bothTree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope({ categories: [MTS, CGL] }) });
const nOf = (tree, name, level) => tree.nodes.filter((x) => x.name === name && (!level || x.level === level)).reduce((t, x) => t + x.n, 0);
const TOTAL = mtsTree.total;
const REASONING = "Reasoning Ability and Problem Solving";
const MATHS = "Numerical and Mathematical Ability";
const N = {
  reasoning: nOf(mtsTree, REASONING, 2),
  analogy: nOf(mtsTree, "Analogy", 4),
  mirror: nOf(mtsTree, "Mirror Images", 4),
  percentage: nOf(mtsTree, "Percentage", 4),
  timeWork: nOf(mtsTree, "Time and Work", 4),
  arithmetic: nOf(mtsTree, "Arithmetic", 3),
  mathsBoth: nOf(bothTree, MATHS, 2),
};
const year2024 = (await world.call("studentA", "custom_test_tree", { p_scope: world.scope({ years: [2024] }) })).total;

const A = world.supabase("studentA");
const treeCalls = () => A.calls.filter((c) => c.name === "custom_test_tree");

// ─── Page helpers ───────────────────────────────────────────────────────────
let ui = null;
const mount = (url, storage = {}) => {
  ui?.unmount();
  ui = mountScreen(bundle, { supabase: A, url, routes: { "/custom-tests/new": "Builder" }, storage });
  return ui;
};
const receiptEl = () => ui.document.querySelector('[data-testid="receipt"]');
// The bar holds counts to their units with no-break spaces (display only): read them back as plain spaces.
const receipt = () => (receiptEl()?.textContent ?? "").replace(/\u00a0/g, " ").trim();
const primary = () => ui.document.querySelector('[data-testid="bar-primary"]');
// The bar draws its arrow as lucide's ArrowRight (an icon, not a typed "→"): read it back as the label's "→".
const primaryText = () => {
  const el = primary();
  const text = (el?.textContent ?? "").trim();
  return el?.querySelector("[data-arrow]") ? `${text} →` : text;
};
const items = () => ui.getAllByRole("treeitem");
const item = (name) => items().find((el) => (el.getAttribute("aria-label") ?? "").startsWith(`${name},`));
const tickZone = (el) => el.querySelector('[data-part="tick"]');
const openZone = (el) => el.querySelector('[data-part="open"]');
const waitReceipt = (want, label) =>
  ui.waitFor(() => (want instanceof RegExp ? want.test(receipt()) : receipt() === want), { label: `${label ?? "receipt"} = ${want} (is "${receipt()}")` });
const heading = () => ui.document.querySelector("[data-step-heading]");
const dialog = () => [...ui.document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].pop() ?? null;
const within = (root, role, name) =>
  [...root.querySelectorAll("*")].find(
    (el) => (el.getAttribute("role") ?? (el.tagName === "BUTTON" ? "button" : "")) === role && (name instanceof RegExp ? name.test((el.getAttribute("aria-label") ?? el.textContent).trim()) : (el.getAttribute("aria-label") ?? el.textContent).trim() === name),
  );
async function openFilters() {
  ui.click(ui.getByRole("button", { name: /^Filter(s · | by )/ }));
  return ui.waitFor(() => (dialog()?.textContent.includes("Where the questions come from") ? dialog() : null), { label: "the filter panel" });
}
/**
 * jsdom applies vaul's injected stylesheet, so a closing drawer has an exit
 * animation that jsdom never runs: Radix waits for its animationend. Fire it,
 * as a browser would 500 ms later.
 */
function finishExitAnimations() {
  for (const el of ui.document.querySelectorAll('[data-state="closed"]')) {
    const name = ui.window.getComputedStyle(el).animationName;
    if (!name || name === "none") continue;
    const end = new ui.window.Event("animationend", { bubbles: false });
    Object.defineProperty(end, "animationName", { value: name });
    el.dispatchEvent(end);
  }
}
const waitClosed = (label) =>
  ui.waitFor(() => {
    finishExitAnimations();
    return !dialog();
  }, { label });
async function closeDialog() {
  const d = dialog();
  ui.click(within(d, "button", "Close"));
  await waitClosed("the panel closed");
}

console.log("\ncustom-tests-builder-choose.test.mjs");

await step("[1] the bank has three exams, so the first step is 'Which exam?' — URL, heading, frame and an empty bar", async () => {
  mount("/custom-tests/new");
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=exam", { label: "replaced to ?step=exam" });
  await ui.waitFor(() => heading()?.textContent === "Which exam are you preparing for?", { label: "the exam heading" });
  assert(ui.text().includes("Step 1 of 3"), "Step 1 of 3 in the frame");
  const nav = ui.getByRole("navigation", { name: "Steps" });
  eq(nav.querySelectorAll('[aria-current="step"]').length, 1, "one current step in the progress nav");
  eq(receipt(), "Tick an exam to begin");
  eq(primaryText(), "Choose topics →");
  assert(primary().disabled, "the primary is disabled with nothing ticked");
  assert(!ui.queryByRole("button", { name: "Back" }), "no Back on the first screen of step 1");
  assert(ui.text().includes("Tick more than one to mix them."), "the hint under the list");
});

await step("[2] ticking SSC MTS fills the bar; the primary goes on to 'What do you want to practise?'", async () => {
  // The admin's order puts Banking first; SSC is its group chip away.
  ui.click(ui.getByRole("button", { name: /^SSC[\d,]+\s*Q questions$/ }));
  ui.click(await ui.waitFor(() => ui.queryByRole("checkbox", { name: /^SSC MTS/ }), { label: "the SSC exams" }));
  await waitReceipt(`SSC MTS · ${qs(TOTAL)}`);
  assert(!primary().disabled, "the primary works once an exam is ticked");
  ui.click(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=choose", { label: "?step=choose" });
  await ui.waitFor(() => heading()?.textContent === "What do you want to practise?", { label: "the choose heading" });
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  eq(primaryText(), `See ${qs(TOTAL)} →`);
  assert(ui.text().includes("Leave Everything ticked, or tick what you want. Tap a name to see its chapters and topics."), "the one line under the heading");
  assert(!ui.text().includes("New here?"), "no second line that contradicts the default");
  assert(/Show 2 chapters/.test(item(REASONING).textContent), "a subject says what tapping its name does");
  assert(ui.text().includes(`Everything includes ${qs(world.counts.untagged)} that have no topic yet.`), "the untagged note");
  eq(item(`Everything in SSC MTS`)?.getAttribute("aria-checked"), "true", "Everything is ticked with nothing narrowed");
  assert(ui.getByRole("button", { name: "Back" }), "Back leads to the exam step now");
});

await step("[3] one subject ticked: the receipt and the button say that subject's count, with no request for the tick", async () => {
  const before = treeCalls().length;
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  eq(primaryText(), `See ${qs(N.reasoning)} →`);
  eq(item(REASONING).getAttribute("aria-checked"), "true");
  eq(item("Everything in SSC MTS").getAttribute("aria-checked"), "false");
  assert(item(REASONING).getAttribute("aria-label").includes(qs(N.reasoning)), "the subject's name carries its count");
  await ui.sleep(400);
  eq(treeCalls().length, before, "a tick never asks the server for the tree");
});

await step("[4] opening it and ticking two topics shows ▣ and the mixed count", async () => {
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  ui.click(openZone(item(REASONING)));
  await ui.waitFor(() => item("Verbal Reasoning"), { label: "its chapters" });
  eq(item(REASONING).getAttribute("aria-expanded"), "true");
  ui.click(openZone(item("Verbal Reasoning")));
  ui.click(openZone(item("Non Verbal Reasoning")));
  await ui.waitFor(() => item("Analogy") && item("Mirror Images"), { label: "the topics" });
  ui.click(tickZone(item("Analogy")));
  ui.click(tickZone(item("Mirror Images")));
  const mixed = N.analogy + N.mirror;
  await waitReceipt(`Reasoning (2 topics) · ${qs(mixed)}`);
  eq(item(REASONING).getAttribute("aria-checked"), "mixed", "the subject is part-ticked");
  assert(item(REASONING).textContent.includes(`${fmt(mixed)} of ${fmt(N.reasoning)}`), `"${mixed} of ${N.reasoning}" on the subject row`);
  assert(item(REASONING).getAttribute("aria-label").startsWith(`${REASONING}, ${fmt(mixed)} of ${qs(N.reasoning)}`), "and in its name");
  eq(item("Analogy").getAttribute("aria-checked"), "true");
  eq(item("Series").getAttribute("aria-checked"), "false");
  eq(primaryText(), `See ${qs(mixed)} →`);
});

await step("[5] ticking every subject collapses to Everything and the full total", async () => {
  for (const s of mtsTree.nodes.filter((x) => x.level === 2)) {
    if (item(s.name).getAttribute("aria-checked") === "true") continue;
    ui.click(tickZone(item(s.name)));
    // A separate tap: the next one lands on the page this one produced.
    await ui.waitFor(() => item(s.name)?.getAttribute("aria-checked") === "true" || item("Everything in SSC MTS").getAttribute("aria-checked") === "true", { label: `${s.name} ticked` });
  }
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  eq(item("Everything in SSC MTS").getAttribute("aria-checked"), "true", "Everything is ticked again");
  eq(item(REASONING).getAttribute("aria-checked"), "false", "the subjects read unticked: the selection is everything");
  eq(primaryText(), `See ${qs(TOTAL)} →`);
});

await step("[6] search finds a topic, ticks it from the flat list, and clearing brings the tree back", async () => {
  const box = ui.getByRole("searchbox", { name: "Search topics" });
  ui.type(box, "percent");
  await ui.waitFor(() => ui.text().includes("1 match"), { label: "1 match" });
  const hit = ui.getByRole("checkbox", { name: /^Percentage,/ });
  assert(hit.getAttribute("aria-label").includes("Arithmetic"), "the hit names its path");
  assert(ui.text().includes(`${MATHS} › Arithmetic`), "the path is shown under it");
  ui.click(hit);
  await waitReceipt(`Percentage · only ${qs(N.percentage)}`); // under 10: the thin wording
  eq(hit.getAttribute("aria-checked"), "true");
  ui.type(box, "percnt");
  await ui.waitFor(() => ui.text().includes("No topic called “percnt”. Try a shorter word."), { label: "the no-match line" });
  ui.type(box, "");
  await ui.waitFor(() => !ui.text().includes("match") && item(REASONING)?.closest("[hidden]") == null, { label: "the tree back" });
});

await step("[7] a year filter changes the counts, the Filters row and the receipt", async () => {
  ui.click(tickZone(item("Everything in SSC MTS")));
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  await ui.waitFor(() => ui.text().includes("Cleared your picks"), { label: "the 'Cleared your picks' stub" });
  const panel = await openFilters();
  assert(panel.textContent.includes(`All ${fmt(TOTAL)} are from previous-year papers.`), "one paper type → a sentence");
  assert(panel.textContent.includes("Picking a year leaves out 2 papers that have no year on them."), "the no-year line");
  const chip = within(panel, "button", new RegExp(`^2024\\s*· ${fmt(year2024)}\\sQ$`));
  assert(chip, `a 2024 chip with its yield (${year2024}): ${panel.textContent.slice(0, 300)}`);
  ui.click(chip);
  await ui.waitFor(() => chip.getAttribute("aria-pressed") === "true", { label: "the chip on" });
  // Never colour alone (UX 8): a chip that is on carries a check mark.
  assert(chip.querySelector('[data-mark="check"]'), "the pressed chip shows its check mark");
  assert(!chip.querySelector('[class*="font-mono"]'), "its count is Inter, not the code font");
  await waitReceipt(`Everything in SSC MTS · ${qs(year2024)} · 1 filter`);
  await ui.waitFor(() => within(panel, "button", `Show ${qs(year2024)}`), { label: "the panel button's live count" });
  ui.click(within(panel, "button", `Show ${qs(year2024)}`));
  await waitClosed("the panel closes");
  assert(ui.getByRole("button", { name: /^Filters · Year 2024$/ }), "the row names the one filter that is on: 'Filters · Year 2024'");
});

await step("[8] the 4-question topic is thin: amber bar, the notice names it and widens to its chapter", async () => {
  const panel = await openFilters();
  ui.click(within(panel, "button", "Clear all"));
  await closeDialog();
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  ui.click(openZone(item(MATHS)));
  await ui.waitFor(() => item("Arithmetic"), { label: "Maths' chapters" });
  ui.click(openZone(item("Arithmetic")));
  await ui.waitFor(() => item("Time and Work"), { label: "Arithmetic's topics" });
  ui.click(tickZone(item("Time and Work")));
  await waitReceipt(`Time and Work · only ${qs(N.timeWork)}`);
  eq(receiptEl().getAttribute("data-tone"), "thin", "the receipt turns amber");
  const line = `Only ${qs(N.timeWork)} on Time and Work so far. Add its chapter, Arithmetic (${fmt(N.arithmetic)}), for a fuller test.`;
  await ui.waitFor(() => ui.text().includes(line), { label: "the thin notice" });
  ui.click(ui.getByRole("button", { name: "Add chapter" }));
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
  await ui.waitFor(() => !ui.text().includes("so far. Add its chapter"), { label: "the notice gone" });
});

await step("[9] a filter that leaves nothing: the zero state, its words, and 'Undo that'", async () => {
  const panel = await openFilters();
  const multi = within(panel, "button", /^Multiple choice\s*· /);
  assert(multi, "a Multiple choice chip");
  ui.click(multi);
  await waitReceipt("No questions match these filters");
  eq(primaryText(), "Clear filters", "the primary becomes Clear filters");
  assert(/border-2/.test(primary().className), "as an outline button");
  await closeDialog();
  await ui.waitFor(() => ui.text().includes("No questions match. Your last change — Multiple choice — left nothing."), { label: "the zero notice" });
  assert(ui.text().includes("Arithmetic") && ui.text().includes("0 with these filters"), "the ticked chapter stays, greyed, 0 with these filters");
  ui.click(ui.getByRole("button", { name: "Undo that" }));
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
  assert(ui.getByRole("button", { name: /^Filter by year, paper and more$/ }), "the filter is gone again: the row says what it offers");
});

await step("[10] the recipe drawer: ✕ removes a part, its stub's Undo brings it back", async () => {
  ui.click(ui.getByRole("button", { name: /^Your test:/ }));
  const d = await ui.waitFor(() => (dialog()?.textContent.includes("Your test") ? dialog() : null), { label: "the recipe drawer" });
  assert(d.textContent.includes("SSC MTS"), "the exam row");
  assert(d.textContent.includes(`${MATHS}`) || d.textContent.includes("Arithmetic"), "the topics row");
  ui.click(within(d, "button", /^Remove .*Arithmetic/));
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  await ui.waitFor(() => /Removed .*Arithmetic/.test(dialog()?.textContent ?? ""), { label: "the stub in its place" });
  await ui.sleep(700); // a deliberate tap: a stub's Undo ignores one within 400 ms of it being drawn (R3); 700, not 450: on a busy machine the frame it counts from comes late
  ui.click(within(dialog(), "button", "Undo"));
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
  await ui.waitFor(() => within(dialog(), "button", /^Remove .*Arithmetic/), { label: "the part back in the recipe" });
  await closeDialog();
});

await step("[11] a reload restores the draft: 'Picked up where you left off', ticks and all; Start fresh undoes", async () => {
  await ui.sleep(450); // the draft is written 300 ms after the last change
  const saved = ui.window.localStorage.getItem("ct-draft-v1");
  assert(saved && JSON.parse(saved).draft.nodes.length === 1, "the draft is on the phone");
  mount("/custom-tests/new?step=choose", { "ct-draft-v1": saved, "ct-seen-choose": "1" });
  await ui.waitFor(() => ui.text().includes(`Picked up where you left off: Arithmetic, ${fmt(N.arithmetic)} Q.`), { label: "the restored line" });
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
  assert(!ui.text().includes("New here?") && ui.text().includes("Leave Everything ticked"), "the same one line on a later visit");
  ui.click(ui.getByRole("button", { name: "Start fresh" }));
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  await ui.waitFor(() => ui.text().includes("Started a new test"), { label: "the stub" });
  await ui.sleep(700); // a deliberate tap: a stub's Undo ignores one within 400 ms of it being drawn (R3); 700, not 450: on a busy machine the frame it counts from comes late
  ui.click(ui.getByRole("button", { name: "Undo" }));
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
});

await step("[12] a second exam of the same group merges its subjects; one from another group asks first", async () => {
  ui.click(ui.getByRole("button", { name: "SSC MTS" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=exam", { label: "the chip leads to the exam step" });
  ui.click(ui.getByRole("checkbox", { name: /^SSC CGL/ }));
  await waitReceipt(`SSC MTS + CGL · ${qs(world.counts.categories[MTS] + world.counts.categories[CGL])}`);
  ui.click(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=choose" && item(MATHS), { label: "the merged tree" });
  const subjects = items().filter((el) => el.getAttribute("aria-level") === "1" && !el.getAttribute("aria-label").startsWith("Everything"));
  eq(subjects.length, 4, "the two exams' same-named subjects show once");
  await ui.waitFor(() => item(MATHS).getAttribute("aria-label").includes(`of ${qs(N.mathsBoth)}`) || item(MATHS).getAttribute("aria-label").includes(`, ${qs(N.mathsBoth)}`), {
    label: `Maths counts both exams (${N.mathsBoth})`,
  });
  ui.click(openZone(item(MATHS)));
  await ui.waitFor(() => item("Geometry"), { label: "the CGL-only chapter" });
  assert(item("Geometry").getAttribute("aria-label").includes("SSC CGL only") && item("Geometry").textContent.includes("SSC CGL only"), "tagged 'SSC CGL only'");

  ui.click(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=exam", { label: "Back to the exam step" });
  ui.click(ui.getByRole("button", { name: /^Banking & Insurance/ }));
  ui.click(await ui.waitFor(() => ui.queryByRole("checkbox", { name: /^Bank PO/ }), { label: "Bank PO" }));
  const ask = await ui.waitFor(() => dialog(), { label: "the switch dialog" });
  assert(ask.textContent.includes("One exam group per test. Switch to Banking & Insurance?"), `the question: ${ask.textContent}`);
  assert(ask.textContent.includes("Your SSC choices will be cleared."), "what a switch costs");
  ui.click(within(ask, "button", "Keep SSC"));
  await ui.waitFor(() => !dialog(), { label: "the dialog closed" });
  assert(receipt().startsWith("SSC MTS + CGL"), `nothing changed: ${receipt()}`);
});

await step("[12b] unticking an exam that holds an always-included question: the stub says so, and its Undo brings both back (R9)", async () => {
  mount("/custom-tests/new?step=exam", { "ct-seen-choose": "1" });
  ui.click(await ui.waitFor(() => ui.queryByRole("checkbox", { name: /^SSC MTS/ }), { label: "SSC MTS" }));
  ui.click(await ui.waitFor(() => ui.queryByRole("checkbox", { name: /^SSC CGL/ }), { label: "SSC CGL" }));
  await waitReceipt(`SSC MTS + CGL · ${qs(world.counts.categories[MTS] + world.counts.categories[CGL])}`);
  // A tick, so the draft is kept on the phone (exams alone are a fresh draft).
  ui.click(primary());
  await ui.waitFor(() => item(MATHS), { label: "the merged tree" });
  ui.click(tickZone(item(MATHS)));
  await waitReceipt(/^Maths · /);
  await ui.sleep(450);
  const saved = JSON.parse(ui.window.localStorage.getItem("ct-draft-v1"));
  const cglQ = world.questions.find((q) => q.category === "cgl" && !q.excluded);
  saved.draft.pins = [{ id: cglQ.id, node_id: null, type: "pyq", year: null, exam_id: null, answer_type: "single", category: CGL }];
  mount("/custom-tests/new?step=exam", { "ct-draft-v1": JSON.stringify(saved), "ct-seen-choose": "1" });
  // The exam step's bar does not count them; the phone's copy does.
  const kept = () => JSON.parse(ui.window.localStorage.getItem("ct-draft-v1") ?? "null")?.draft ?? null;
  await waitReceipt(/^SSC MTS \+ CGL · /);
  ui.click(await ui.waitFor(() => ui.queryByRole("checkbox", { name: /^SSC CGL/ }), { label: "SSC CGL" }));
  const stub = await ui.waitFor(() => ui.document.querySelector("[data-paused]"), { label: "the stub" });
  assert(stub.textContent.includes("Your Always include choices from SSC CGL were cleared"), `the stub: ${stub.textContent}`);
  await waitReceipt(/^SSC MTS · /);
  await ui.waitFor(() => kept()?.pins.length === 0 && !kept().categories.includes(CGL), { label: `the question left the test with its exam (${JSON.stringify(kept()?.pins)})` });
  await ui.sleep(700); // a deliberate tap, past the stub's tap guard (R3) with room for a late frame
  ui.click([...stub.querySelectorAll("button")].find((x) => x.textContent.trim() === "Undo"));
  await waitReceipt(/^SSC MTS \+ CGL · /);
  await ui.waitFor(() => kept()?.pins.length === 1 && kept().pins[0].id === cglQ.id, { label: `Undo brought the question back (${JSON.stringify(kept()?.pins)})` });
});

await step("[13] the tree is keyboard-driven: ↓, Space, → and ←, End/Home, type-ahead", async () => {
  ui.click(primary());
  await ui.waitFor(() => item(MATHS), { label: "the tree" });
  const all = item("Everything in SSC MTS + CGL");
  assert(all, "the Everything row names both exams");
  eq(all.getAttribute("tabindex"), "0", "one tab stop, on the first row");
  // The first subject in the server's order, whatever it is.
  const FIRST = items()[1].getAttribute("aria-label").split(",")[0];
  all.focus();
  const active = () => ui.document.activeElement;
  ui.press("ArrowDown");
  await ui.waitFor(() => active()?.getAttribute("aria-label")?.startsWith(`${FIRST},`), { label: "↓ to the first subject" });
  eq(active().getAttribute("tabindex"), "0", "the tab stop roves with focus");
  eq(all.getAttribute("tabindex"), "-1");
  const wasChecked = active().getAttribute("aria-checked");
  ui.press(" ");
  await ui.waitFor(() => item(FIRST).getAttribute("aria-checked") !== wasChecked, { label: "Space ticks" });
  eq(item(FIRST).getAttribute("aria-checked"), "true");
  if (item(FIRST).getAttribute("aria-expanded") === "true") {
    ui.press("ArrowLeft", item(FIRST));
    await ui.waitFor(() => item(FIRST).getAttribute("aria-expanded") === "false", { label: "← closes" });
  }
  ui.press("ArrowRight", item(FIRST));
  await ui.waitFor(() => item(FIRST).getAttribute("aria-expanded") === "true", { label: "→ opens" });
  ui.press("ArrowRight", item(FIRST));
  await ui.waitFor(() => active()?.getAttribute("aria-level") === "2", { label: "→ enters the first chapter" });
  ui.press("ArrowLeft");
  await ui.waitFor(() => active()?.getAttribute("aria-label")?.startsWith(`${FIRST},`), { label: "← goes up" });
  ui.press("ArrowLeft");
  await ui.waitFor(() => item(FIRST).getAttribute("aria-expanded") === "false", { label: "← again closes" });
  ui.press("End");
  await ui.waitFor(() => active() === items()[items().length - 1], { label: "End" });
  ui.press("Home");
  await ui.waitFor(() => active()?.getAttribute("aria-label")?.startsWith("Everything"), { label: "Home" });
  ui.press("r");
  await ui.waitFor(() => active()?.getAttribute("aria-label")?.startsWith(`${REASONING},`), { label: "type-ahead 'r'" });
  ui.press("Enter");
  await ui.waitFor(() => item(REASONING).getAttribute("aria-expanded") === "true", { label: "Enter opens a parent" });
  ui.press(" ");
  await ui.waitFor(() => item(REASONING).getAttribute("aria-checked") === "true", { label: "Space on the second subject" });
});

await step("[14] ?step=setup with an empty draft is replaced by the first step", async () => {
  mount("/custom-tests/new?step=setup");
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=exam", { label: "replaced to ?step=exam" });
  await ui.waitFor(() => heading()?.textContent === "Which exam are you preparing for?", { label: "the exam heading" });
  mount("/custom-tests/new?step=questions&category=" + encodeURIComponent(MTS));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "?category= ticks the hub's exam and is removed" });
  await waitReceipt(/questions$/, "step 2's receipt");
});

await step("[15] the database: browsing built nothing, and no tree request ever carried the ticks", async () => {
  const rows = await world.sql("select count(*)::int as n from public.custom_tests where user_id = $1", [world.ids.users.studentA]);
  eq(rows[0].n, 0, "no test was created");
  const calls = treeCalls();
  assert(calls.length > 0, "the tree was fetched");
  assert(calls.every((c) => c.args.p_scope.nodes == null), "every custom_test_tree call had nodes null");
  assert(calls.every((c) => c.error == null), `every tree call succeeded: ${JSON.stringify(calls.find((c) => c.error)?.error)}`);
  assert(A.calls.every((c) => c.name !== "custom_test_create"), "no create call");
});

// ─── Review fixes (wave 3): each step below failed before its fix ───────────
console.log("\n[16]–[25] review");
const pinRow = async () => {
  const pin = await ui.waitFor(() => ui.document.querySelector('li[data-qid] button[aria-label^="Always include question"]'), { label: "an Always include button" });
  ui.click(pin);
  return pin.closest("li[data-qid]").getAttribute("data-qid");
};
const segment = (name) => [...ui.document.querySelectorAll('[role="group"][aria-label="Show"] button')].find((x) => x.textContent.startsWith(name));

await step("[16] the recipe's (View) opens step 2 on the Pinned list, and a reload keeps it there", async () => {
  mount(`/custom-tests/new?step=questions&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => /^\d+ questions$/.test(receipt()), { label: "step 2 ready" });
  await pinRow();
  await waitReceipt(/· 1 always included$/);
  ui.click(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=setup", { label: "step 3" });
  ui.click(ui.getByRole("button", { name: /^Your test:/ }));
  const d = await ui.waitFor(() => (/1\salways included/.test(dialog()?.textContent ?? "") ? dialog() : null), { label: "the recipe's pins line" });
  ui.click(within(d, "button", "View"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=pinned", { label: `?view=pinned (is ${ui.location()})` });
  await waitClosed("the drawer closed first");
  await ui.waitFor(() => segment("Always included")?.getAttribute("aria-pressed") === "true", { label: "the Pinned list chosen" });
  await ui.waitFor(() => ui.text().includes("These are always in your test."), { label: "the Pinned list's line" });
  // Choosing All replaces the entry; a reload on the Pinned list stays on it.
  ui.click(segment("All"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "All drops ?view" });
  ui.click(segment("Always included"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=pinned", { label: "Pinned sets ?view" });
  await ui.sleep(450);
  const saved = ui.window.localStorage.getItem("ct-draft-v1");
  mount("/custom-tests/new?step=questions&view=pinned", { "ct-draft-v1": saved, "ct-seen-choose": "1" });
  await ui.waitFor(() => segment("Always included")?.getAttribute("aria-pressed") === "true", { label: "still the Pinned list after a reload" });
});

await step("[17] the rail never says a pin is outside the picks before the tree is in", async () => {
  // Reasoning ticked and one of its questions pinned: the pin is inside the picks.
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  ui.click(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "step 2" });
  await pinRow();
  await waitReceipt(/· 1 always included$/);
  await ui.sleep(450);
  const stored = ui.window.localStorage.getItem("ct-draft-v1");
  ui.unmount();
  const hold = A.hold("custom_test_tree");
  let rail = null;
  try {
    ui = mountScreen(bundle, { supabase: A, url: "/custom-tests/new?step=choose", routes: { "/custom-tests/new": "Builder" }, storage: { "ct-draft-v1": stored, "ct-seen-choose": "1" }, width: 1280 });
    rail = await ui.waitFor(() => ui.document.querySelector('aside[aria-label="Your test"]'), { label: "the 1280 rail" });
    await ui.waitFor(() => /1\salways included/.test(rail.textContent), { label: "the rail's pins line" });
    await ui.sleep(300);
    assert(!rail.textContent.includes("outside your picks"), `before the tree, no claim about the pin: ${rail.textContent}`);
    assert(!rail.querySelector('[data-testid="bar-primary"]'), `before the tree the rail offers no count to go on with: ${rail.textContent}`);
  } finally {
    hold.release();
  }
  await ui.waitFor(() => item(REASONING)?.getAttribute("aria-checked") === "true", { label: "the tree in" });
  await ui.sleep(300);
  assert(!rail.textContent.includes("outside your picks"), "the pin is inside the picks");
});

await step("[18] step 2 opened straight from a link waits for the tree: a Pin never shrinks the test to 1", async () => {
  const hold = A.hold("custom_test_tree");
  let early = null;
  try {
    mount(`/custom-tests/new?step=questions&category=${encodeURIComponent(MTS)}`);
    await ui.waitFor(() => A.calls.some((c) => c.name === "custom_test_questions" && c.data), { label: "the list arrived before the tree" });
    await ui.sleep(200);
    early = ui.document.querySelector('li[data-qid] button[aria-label^="Always include question"]');
    if (early) ui.click(early); // what a quick thumb does while the tree is out
    await ui.sleep(200);
    assert(!ui.text().includes("We'll pick 0"), "never 'We'll pick 0'");
  } finally {
    hold.release();
  }
  await ui.waitFor(() => /^Set up /.test(primaryText()) && /^\d+ questions/.test(receipt()), { label: "step 2 settled" });
  if (!early) await pinRow();
  await waitReceipt(/· 1 always included$/);
  eq(primaryText(), `Set up ${qs(25)} →`, "the size is still the default 25");
  assert(!ui.text().includes("Test size raised"), "no 'Test size raised to 1'");
});

await step("[19] before the first tree the bar shimmers; it never offers 'See 0 questions'", async () => {
  const hold = A.hold("custom_test_tree");
  try {
    mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
    await ui.waitFor(() => heading()?.textContent === "What do you want to practise?", { label: "the choose heading" });
    await ui.sleep(500);
    assert(!/See 0 questions/.test(ui.text()), `no zero on offer: ${ui.text().slice(-120)}`);
    assert(!primary(), "no live primary until the counts exist");
  } finally {
    hold.release();
  }
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
});

await step("[20] switched off mid-build: the next refused read turns the builder into the paused screen", async () => {
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  await world.setSettings({ enabled: false });
  try {
    const panel = await openFilters();
    ui.click(within(panel, "button", new RegExp(`^2024\\s*· `)));
    await ui.waitFor(() => ui.text().includes("Custom tests are paused right now."), { label: "the paused screen" });
    assert(ui.text().includes("Your saved tests and results are safe and will be back."), "its reassurance");
    assert(!/See 0 questions/.test(ui.text()), "no zero left on screen");
  } finally {
    await world.setSettings({ enabled: true });
  }
});

await step("[21] ?from= a test that is not yours (or gone, or mangled) says so and keeps the draft", async () => {
  const other = await world.call("studentB", "custom_test_create", { p_test: world.createInput({ count: 5 }) });
  for (const id of [other.id, "00000000-0000-4000-8000-000000000000", "not-a-test"]) {
    mount(`/custom-tests/new?step=setup&from=${encodeURIComponent(id)}`);
    await ui.waitFor(() => ui.text().includes("We couldn't find that test."), { label: `the notice for ${id}` });
    assert(!/from=/.test(ui.location()), "the parameter is gone from the URL");
  }
});

await step("[22] ?quick= for a subject the bank does not have opens the picking step on that exam", async () => {
  mount(`/custom-tests/new?step=setup&quick=${encodeURIComponent("subject:no-such-subject")}&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=choose", { label: `?step=choose (is ${ui.location()})` });
  await ui.waitFor(() => heading()?.textContent === "What do you want to practise?", { label: "the choose heading" });
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
});

await step("[23] a Start the bank can no longer fill refreshes the counts: Go back lands on today's numbers", async () => {
  const reasoning = mtsTree.nodes.find((x) => x.level === 2 && x.name === REASONING);
  mount(`/custom-tests/new?step=setup&quick=${encodeURIComponent(`subject:${reasoning.key}`)}&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => heading()?.textContent === "Your test is ready", { label: "Set up" });
  await waitReceipt(/^25 questions · /);
  for (const p of ["mts1", "mts2", "mts3"]) await world.unpublish(p);
  const bankReads = () => A.calls.filter((c) => c.name === "custom_test_bank").length;
  try {
    const before = bankReads();
    ui.click(primary());
    const d = await ui.waitFor(() => (dialog()?.textContent.includes("We couldn't find any of your") ? dialog() : null), { label: "the nothing-left dialog" });
    // Nothing at all left: the exam itself may have left the bank, so its counts are asked again too.
    await ui.waitFor(() => bankReads() > before, { label: "the bank asked again" });
    ui.click(within(d, "button", "Change my test"));
    // The bank and the tree are asked again: SSC MTS has left the bank (every paper
    // taken down), so step 3 gives way to the exam step, which no longer offers it —
    // never "Everything in SSC MTS · 0" from the counts read before.
    await ui.waitFor(() => ui.location() === "/custom-tests/new?step=exam", { label: `back on the exam step (is ${ui.location()}, ${receipt()})`, timeout: 6000 });
    await ui.waitFor(() => heading()?.textContent === "Which exam are you preparing for?", { label: "the exam heading" });
    assert(!ui.queryByRole("checkbox", { name: /^SSC MTS/ }) && !ui.text().includes("SSC MTS"), `SSC MTS is not offered: ${ui.text().slice(0, 300)}`);
    assert(!ui.text().includes("Everything in SSC MTS"), "never the old zero state");
  } finally {
    for (const p of ["mts1", "mts2", "mts3"]) await world.publish(p);
  }
  const rows = await world.sql("select count(*)::int as n from public.custom_tests where user_id = $1", [world.ids.users.studentA]);
  eq(rows[0].n, 0, "nothing was built");
});

await step("[24] the exam step leaves the kit's list alone (no selectors into its markup)", async () => {
  const { readFileSync } = await import("fs");
  const src = readFileSync(new URL("../components/customTests/builder/StepExam.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const call = src.slice(src.indexOf("<ExamPickerList"), src.indexOf("/>", src.indexOf("<ExamPickerList")));
  assert(!/className=/.test(call), `ExamPickerList is given no className reaching into it: ${call}`);
});

await step("[25] keyboard: a step change puts focus on the new heading; the recipe drawer gives focus back", async () => {
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  primary().focus();
  ui.keyClick(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "step 2" });
  await ui.waitFor(() => ui.document.activeElement === heading() && heading()?.textContent.startsWith("Here are your"), { label: `focus on step 2's heading (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})` });
  const opener = ui.getByRole("button", { name: /^Your test:/ });
  opener.focus();
  ui.keyClick(opener);
  const d = await ui.waitFor(() => (dialog()?.textContent.includes("Your test") ? dialog() : null), { label: "the recipe drawer" });
  await ui.waitFor(() => d.contains(ui.document.activeElement), { label: "focus moved into the drawer" });
  // Radix counts the new layer as topmost one render after it mounts; a person is never that quick.
  await ui.sleep(50);
  ui.press("Escape");
  await waitClosed("Esc closes it");
  await ui.waitFor(() => ui.document.activeElement === ui.getByRole("button", { name: /^Your test:/ }), { label: `focus back on the receipt (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})` });
  // The filter panel, from the keyboard, the same way.
  ui.keyClick(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=choose", { label: "Back to step 1" });
  await ui.waitFor(() => ui.document.activeElement === heading() && heading()?.textContent === "What do you want to practise?", { label: "focus on step 1's heading" });
  const filters = ui.getByRole("button", { name: /^Filter(s · | by )/ });
  filters.focus();
  ui.keyClick(filters);
  const panel = await ui.waitFor(() => (dialog()?.textContent.includes("Where the questions come from") ? dialog() : null), { label: "the filter panel" });
  await ui.waitFor(() => panel.contains(ui.document.activeElement), { label: "focus moved into the panel" });
  await ui.sleep(50);
  ui.press("Escape");
  await waitClosed("Esc closes the panel");
  await ui.waitFor(() => ui.document.activeElement === ui.getByRole("button", { name: /^Filter(s · | by )/ }), { label: `focus back on Filters (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})` });
});

console.log("\n[26]– review, run 2");

await step("[26] a Quick 10 link whose first read fails: Try again still builds Quick 10, not an empty step 1", async () => {
  // A fresh phone: nothing drafted, so the step guard moves the page to step 1
  // (and the URL loses ?quick=) while the failure waits for Try again.
  A.failNext("custom_test_tree", undefined, 1);
  mount(`/custom-tests/new?step=setup&quick=quick10&category=${encodeURIComponent(MTS)}`);
  const retry = await ui.waitFor(() => within(ui.document, "button", "Try again"), { label: "the failure's Try again" });
  ui.click(retry);
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=setup", { label: `Set up (is ${ui.location()})` });
  await waitReceipt(/^10 questions · /, "Quick 10's receipt");
  assert(!ui.text().includes("Something went wrong"), "the failure line is gone");
});

await step("[27] a pin outside the picks: the recipe's and step 2's 'Review pins' both open the Pinned list, which labels it", async () => {
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  ui.click(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "step 2" });
  await pinRow();
  await waitReceipt(/· 1 always included$/);
  // Swap the subject: the pin stays in the test, outside the picks (UX 4.3, 4.8).
  ui.click(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => item(MATHS), { label: "step 1's tree" });
  // Two taps are two tasks in a browser (React renders between them); here they wait for each other.
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(/^Everything in SSC MTS · /);
  ui.click(tickZone(item(MATHS)));
  await waitReceipt(/^Maths · /);
  ui.click(ui.getByRole("button", { name: /^Your test:/ }));
  const d = await ui.waitFor(() => (dialog()?.textContent.includes("1 question you chose to always include is outside your topics. It's still in your test.") ? dialog() : null), {
    label: "the recipe's pins-outside line",
  });
  ui.click(within(d, "button", "See them"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=pinned", { label: `?view=pinned (is ${ui.location()})` });
  await waitClosed("the drawer closed first");
  await ui.waitFor(() => ui.text().includes("Outside your topics — still in your test"), { label: "the pinned row's label" });
  // Step 2's own notice, from the All list, goes to the same place.
  ui.click(segment("All"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "the All list" });
  const notice = await ui.waitFor(() => within(ui.document, "button", "See them"), { label: "step 2's notice" });
  ui.click(notice);
  await ui.waitFor(() => segment("Always included")?.getAttribute("aria-pressed") === "true" && ui.location().endsWith("&view=pinned"), { label: "the Pinned list again" });
});

await step("[28] a topic a filter empties is named once in the recipe, '— none with these filters', each ✕ takes only its own part, and each Undo brings it back", async () => {
  const numeric = await world.call("studentA", "custom_test_tree", { p_scope: world.scope({ answer_types: ["numeric"] }) });
  const kept = numeric.nodes.find((x) => x.level === 4 && x.n > 0);
  const keptPath = mtsTree.nodes.find((x) => x.id === kept.id);
  const subjectOf = (node) => {
    let at = node;
    while (at && at.level > 2) at = mtsTree.nodes.find((x) => x.id === at.parent);
    return at?.name;
  };
  assert(keptPath && subjectOf(keptPath) !== REASONING, `a numeric topic outside Reasoning: ${kept.name}`);
  // And a topic of the same subject the filter empties: that subject's ✕ must leave it to its own ✕.
  const sibling = mtsTree.nodes.find(
    (x) => x.level === 4 && x.n > 0 && subjectOf(x) === subjectOf(keptPath) && !numeric.nodes.some((y) => y.id === x.id && y.n > 0),
  );
  assert(sibling, "an emptied topic beside the kept one");
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  const box = await ui.waitFor(() => ui.queryByRole("searchbox", { name: "Search topics" }), { label: "search" });
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  for (const name of ["Analogy", kept.name, sibling.name]) {
    ui.type(box, name);
    const hit = await ui.waitFor(() => ui.document.querySelector(`[role="checkbox"][aria-label^="${name},"]`), { label: `the ${name} hit` });
    ui.click(hit);
    await ui.waitFor(() => hit.getAttribute("aria-checked") === "true", { label: `${name} ticked` });
  }
  ui.type(box, "");
  const panel = await openFilters();
  ui.click(within(panel, "button", /^Numeric\s*·/));
  await ui.waitFor(() => /Filters · Numeric/.test(ui.text()), { label: "Numeric on" });
  await closeDialog();
  ui.click(ui.getByRole("button", { name: /^Your test:/ }));
  let d = await ui.waitFor(() => (dialog()?.textContent.includes("Analogy — none with these filters") ? dialog() : null), { label: "the emptied line" });
  assert(!/›\s*Analogy/.test(d.textContent), `Analogy is not also listed as a part: ${d.textContent}`);
  const removers = () => [...dialog().querySelectorAll('button[aria-label^="Remove "]')].map((x) => x.getAttribute("aria-label"));
  eq(removers().filter((l) => l.includes("Analogy")), ["Remove Analogy"], "one ✕ for Analogy");
  // Each kind of part: its ✕ takes it alone; the stub's Undo puts it back.
  for (const label of removers()) {
    d = dialog();
    const before = removers();
    ui.click(within(d, "button", label));
    const stubText = `Removed ${label.slice("Remove ".length)}`;
    await ui.waitFor(() => dialog()?.textContent.includes(stubText), { label: `the stub '${stubText}'` });
    eq(removers().length, before.length - 1, `${label} took only itself (left: ${removers().join(" | ")})`);
    await ui.sleep(700); // a deliberate tap: a stub's Undo ignores one within 400 ms of it being drawn (R3); 700, not 450: on a busy machine the frame it counts from comes late
    ui.click(within(dialog(), "button", /^Undo/));
    await ui.waitFor(() => removers().length === before.length, { label: `Undo puts back ${label}` });
  }
  ui.press("Escape");
  await waitClosed("the recipe closed");
});

await step("[29] one question with no topic: 'Everything includes 1 question that has no topic yet.'", async () => {
  const hide = world.ids.questions.untagged.slice(1);
  await world.sql("update public.parsed_questions set is_excluded = true where id = any($1::uuid[])", [hide]);
  try {
    mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
    await ui.waitFor(() => ui.text().includes("Everything includes 1 question that has no topic yet."), {
      label: `the singular line (${ui.text().match(/Everything includes[^.]*\./)?.[0]})`,
    });
  } finally {
    await world.sql("update public.parsed_questions set is_excluded = false where id = any($1::uuid[])", [hide]);
  }
});

console.log("\n[30]– review, run 3");
await step("[30] the bar's ‹ steps back through history: the phone's own back after it never lands on the step just left", async () => {
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`, { "ct-seen-choose": "1" });
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  ui.click(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "step 2" });
  await ui.waitFor(() => /^\d+ questions$/.test(receipt()), { label: "step 2 ready" });
  // Looking at another list on step 2 replaces its entry; ‹ must still know where it came from. The lists are
  // offered once something is in them (UX 12 rule 1), so leave one question out first.
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Leave out question 1" }), { label: "row 1" }));
  await ui.waitFor(() => segment("Left out"), { label: "the lists, once one is left out" });
  ui.click(segment("Left out"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=removed", { label: "?view=removed" });
  ui.click(segment("All"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "All again" });
  ui.click(primary());
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=setup", { label: "step 3" });
  await ui.waitFor(() => primaryText() === "Start test", { label: "step 3 ready" });
  // ‹ twice: Set up → Questions → Choose.
  ui.click(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: "‹ to step 2" });
  await ui.waitFor(() => heading()?.textContent.startsWith("Here are your"), { label: "step 2's heading" });
  ui.click(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=choose", { label: "‹ to step 1" });
  // The phone's back now leaves the builder's start, not a step already left behind.
  ui.navigate(-1);
  await ui.sleep(300);
  assert(ui.location() !== "/custom-tests/new?step=setup" && ui.location() !== "/custom-tests/new?step=questions", `the phone's back after ‹ ‹ went forward to ${ui.location()}`);
  eq(ui.location(), "/custom-tests/new?step=choose", "the builder's first entry (nothing behind it in this router)");
  // And Forward retraces the steps, ticks intact.
  ui.navigate(1);
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions", { label: `forward to step 2 (is ${ui.location()})` });
  await waitReceipt(/^\d+ questions · 1 left out$/, "the picks survived");
  ui.navigate(1);
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=setup", { label: `forward to step 3 (is ${ui.location()})` });
});

await step("[31] before the first tree the rail's recipe holds its place: never 'Everything in SSC MTS · 0' or '0 Q'", async () => {
  // A fresh draft on step 1, then a ticked one restored on step 3, each with the tree held.
  const seen = [];
  for (const [url, storage] of [
    [`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`, { "ct-seen-choose": "1" }],
    ["/custom-tests/new?step=setup", null],
  ]) {
    let stored = storage;
    if (!stored) {
      mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`, { "ct-seen-choose": "1" });
      await ui.waitFor(() => item(REASONING), { label: "the tree" });
      ui.click(tickZone(item(REASONING)));
      await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
      await ui.sleep(450);
      stored = { "ct-draft-v1": ui.window.localStorage.getItem("ct-draft-v1"), "ct-seen-choose": "1" };
      ui.unmount();
      // A fresh client cache, so the tree is not already there.
    }
    const hold = A.hold("custom_test_tree");
    let rail;
    try {
      ui = mountScreen(bundle, { supabase: A, url, routes: { "/custom-tests/new": "Builder" }, storage: stored, width: 1280 });
      rail = await ui.waitFor(() => ui.document.querySelector('aside[aria-label="Your test"]'), { label: "the 1280 rail" });
      await ui.waitFor(() => rail.querySelector('[data-testid="recipe-topics-loading"]'), { label: `the Topics placeholder (${rail.textContent})` });
      await ui.sleep(300);
      seen.push(rail.textContent);
      assert(!/· 0\b/.test(rail.textContent) && !/\b0 Q\b/.test(rail.textContent), `no zero before the tree: ${rail.textContent}`);
      assert(!rail.textContent.includes("Everything in"), `no claim about the picks before the tree: ${rail.textContent}`);
    } finally {
      hold.release();
    }
    await ui.waitFor(() => !rail.querySelector('[data-testid="recipe-topics-loading"]'), { label: "the placeholder goes" });
  }
  // The count on its own muted line under the name (lead (a)): a long subject no longer wraps as
  // "… Problem / Solving · 28 questions".
  const countUnder = (name) => {
    const p = [...ui.document.querySelectorAll('aside[aria-label="Your test"] p')].find((e) => e.textContent.trim() === name);
    const count = p?.nextElementSibling;
    return count && count.tagName === "P" && /^\d+ questions?$/.test(count.textContent.trim()) && /text-muted-foreground/.test(count.className) ? count : null;
  };
  await ui.waitFor(() => countUnder("Reasoning Ability and Problem Solving"), { label: "the pick, and its count on its own line once the tree is in" });
  ui.unmount();
  ui = mountScreen(bundle, { supabase: A, url: `/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`, routes: { "/custom-tests/new": "Builder" }, storage: { "ct-seen-choose": "1" }, width: 1280 });
  await ui.waitFor(() => countUnder("Everything in SSC MTS"), { label: "and so is the whole exam's" });
});

await step("[16] the surfaces the first pictures showed broken, held by the source", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
  const frame = read("src/pages/CustomTestBuilder.tsx");
  // The pinned bar holds the receipt and the buttons: the thin notice is the steps' (BodyNotices), never the footer's.
  assert(!/widenings\.map/.test(frame), "no thin notice built in the page for the bar");
  const choose = read("src/components/customTests/builder/StepChoose.tsx");
  assert(/<ThinNotice \/>/.test(choose) && /<ZeroNotice \/>/.test(choose), "choose puts the thin and zero notices in its body");
  assert(/overflow-clip rounded-xl border/.test(choose), "the tree's card clips its corners without becoming a scroller");
  assert(/spellCheck=\{false\}/.test(choose) && /webkit-search-cancel-button/.test(choose), "the search field: no spell-check squiggle, no browser clear button");
  const bar = read("src/components/customTests/builder/TestBar.tsx");
  assert(!/h-12 w-12 shrink-0">\s*\{showBack/.test(bar), "no empty Back slot beside the primary on the first screen");
  // The receipt wraps (two balanced lines) rather than ellipsising: at 360 px Quick 10's "… · 1 filter" was cut to "1 fil…".
  const receiptTag = /data-testid="receipt"[\s\S]*?className=\{cn\(\s*"([^"]*)"/.exec(bar)?.[1] ?? "";
  assert(!/\btruncate\b/.test(receiptTag) && /text-wrap:balance/.test(receiptTag), `the receipt wraps balanced, never cut: ${receiptTag}`);
  // A step's cards from 768 px (UX 3.4): the exam step asks the kit's list for its card layout.
  assert(/layout="cards"/.test(read("src/components/customTests/builder/StepExam.tsx")), "the exam step draws its exams as cards from 768 px");
  // A list of section steppers does not carry an empty message line under every row.
  assert((read("src/components/customTests/builder/SectionsEditor.tsx").match(/reserveMessage=\{false\}/g) ?? []).length === 2, "section rows reserve no empty message line");
});

await step("[R4] New questions on a small topic: Set up says how many can be new, and promises nothing else (R4)", async () => {
  const pct = world.questions.filter((q) => q.topic === "Percentage" && q.category === "mts" && !q.excluded).length;
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: pct, scope: world.scope({ nodes: [world.ids.nodes["Percentage"]] }) }) });
  assert(t.ok, `create: ${JSON.stringify(t)}`);
  mount(`/custom-tests/new?step=setup&from=${t.id}`);
  const line = `None of these ${pct} will be new — your topics hold ${pct}.`;
  await ui.waitFor(() => ui.text().includes(line), { label: line, timeout: 10000 });
  assert(!ui.text().includes("We'll avoid"), "said once, in place of the avoid line");
});

await step("[R4b] New questions of a test that was itself New questions: Set up counts the questions of both tests as had (CHAIN)", async () => {
  const pct = world.questions.filter((q) => q.topic === "Percentage" && q.category === "mts" && !q.excluded).length;
  assert(pct >= 4, `Percentage holds ${pct}`);
  const scope = world.scope({ nodes: [world.ids.nodes["Percentage"]] });
  const ids = async (id) => (await world.call("studentA", "custom_test_get", { p_test_id: id })).section_question_ids.flat();
  // The first test takes all but 2; the second, built again from it, takes the 2 it never had.
  const first = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: pct - 2, scope }) });
  assert(first.ok, `create: ${JSON.stringify(first)}`);
  const had = await ids(first.id);
  const second = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2, scope, from_test: first.id, prefer_not: had }) });
  assert(second.ok, `create: ${JSON.stringify(second)}`);
  const two = await ids(second.id);
  assert(two.every((id) => !had.includes(id)), "the second test is the 2 the first never had");
  // Its New questions: every Percentage question is in one of the two, so none can be new.
  mount(`/custom-tests/new?step=setup&from=${second.id}`);
  const line = `None of these 2 will be new — your topics hold ${pct}.`;
  await ui.waitFor(() => ui.text().includes(line), { label: `${line} (page: ${(ui.text().match(/(We'll avoid|Only [0-9]+ of these|None of these)[^.]*\./) ?? ["none"])[0]})`, timeout: 10000 });
  assert(!ui.text().includes("We'll avoid"), "no promise of questions the line already had");
});

await step("[R4c] New questions on a test with sections: Set up counts what each section can give, and does not blame the topics' total (R4)", async () => {
  const pct = world.questions.filter((q) => q.topic === "Percentage" && q.category === "mts" && !q.excluded).length;
  const ENG = "English Language and Comprehension";
  const nodes = [world.ids.nodes["Percentage"], world.ids.nodes[ENG]];
  // Every Percentage question in its own section, 5 of English in the other.
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({
    scope: world.scope({ nodes }),
    sections: [
      { name: "Numerical and Mathematical Ability", nodes: [nodes[0]], count: pct, seconds: null },
      { name: ENG, nodes: [nodes[1]], count: 5, seconds: null },
    ],
  }) });
  assert(t.ok, `create: ${JSON.stringify(t)}`);
  mount(`/custom-tests/new?step=setup&from=${t.id}`);
  // The Maths section can give nothing new however big English is: 5 of the ${pct + 5}.
  const line = `Only 5 of these ${pct + 5} will be new.`;
  await ui.waitFor(() => ui.text().includes(line), { label: `${line} (page: ${(ui.text().match(/(We'll avoid|Only [0-9]+ of these|None of these)[^.]*\./) ?? ["none"])[0]})`, timeout: 10000 });
  assert(!/your topics hold/.test(ui.text()), "the topics' total is not the reason with sections");
});

ui?.unmount();
await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
