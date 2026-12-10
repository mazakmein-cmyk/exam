/**
 * custom-tests-builder-choose.test.mjs — the builder's first half, as a student
 * uses it: the frame and its bar, the exam step, the tree, filters and the way
 * on to "Your test" (docs/custom-tests-ux.md 3.3–3.6, 3.8, 4.1–4.5, 4.9, 4.12, 8).
 *
 * The builder is two steps, Topics → Your test. The bar's receipt is a line to
 * read (no "Details", no drawer, no side rail): everything it names is changed
 * on the step itself — a topic where it was ticked, a filter by its chip — and
 * "Start over" sits under the step. The question list is a side trip from Your
 * test, and its one button, "Done", goes back there.
 *
 * The REAL page (src/pages/CustomTestBuilder.tsx) is bundled with esbuild and
 * mounted in jsdom (helpers/customTestsScreen.mjs); every request it makes runs
 * the REAL custom-test SQL in PGlite as studentA (helpers/customTestsWorld.mjs).
 * Expected counts are read from custom_test_tree itself, never typed in.
 *
 *   [1]  the first step is the exam step, with its heading and an empty bar;
 *        the frame counts two steps
 *   [2]  ticking an exam; on to "What do you want to practise?"
 *   [3]  one subject: the receipt says that subject's count, the button stays
 *        "Continue"; no request per tick; the name ticks, "Show 2 chapters" opens
 *   [4]  two topics in one subject: ▣ and "13 of 28"
 *   [5]  every subject ticked collapses to Everything and the full total
 *   [6]  search finds a topic and ticks it
 *   [7]  a year filter: counts, "Filters · 1", its chip, the receipt's suffix
 *   [7b] the chip takes its filter off without the panel; Undo puts it back
 *   [8]  the thin topic (4 questions) and its widening action
 *   [9]  a filter that leaves nothing: the zero state and "Undo that"
 *   [10] the receipt is a line, not a button: a topic leaves where it was ticked
 *   [11] a reload restores the draft: "Picked up where you left off"
 *   [11b] Start over, under the step: asks first, clears, Undo brings it back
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
// One button, beside the search field: "Filters" (named "Filters: year, paper and more") or "Filters · 2" ("Filters, 2 on").
const FILTERS = /^Filters(:|,) /;
const filtersButton = () => ui.getByRole("button", { name: FILTERS });
async function openFilters() {
  ui.click(filtersButton());
  return ui.waitFor(() => (dialog()?.textContent.includes("Where the questions come from") ? dialog() : null), { label: "the filter panel" });
}
/** The filters that are on, as chips under the search row: each names one and takes it off. */
const chips = () => [...ui.document.querySelectorAll('ul[aria-label="Filters that are on"] button')];
const chipNames = () => chips().map((c) => c.textContent.trim());
const linkNamed = (name) => [...ui.document.querySelectorAll("a")].find((a) => (name instanceof RegExp ? name.test(a.textContent.trim()) : a.textContent.trim() === name));
/** A block of "Your test": topics, more. */
const block = (name) => ui.document.querySelector(`[data-block="${name}"]`);
const SETUP = "/custom-tests/new?step=setup";
const LIST = "/custom-tests/new?step=questions";
/** Step 1's button leads straight to "Your test". */
async function toSetup() {
  ui.click(primary());
  await ui.waitFor(() => ui.location() === SETUP && heading()?.textContent === "Your test is ready", { label: `Your test (is ${ui.location()})` });
}
/** The question list is a side trip from Your test: "See the 28 questions". */
async function openList() {
  ui.click(await ui.waitFor(() => linkNamed(/^See the [\d,]+ questions?/), { label: "See the N questions" }));
  await ui.waitFor(() => ui.location() === LIST && (heading()?.textContent ?? "").startsWith("Here "), { label: `the question list (is ${ui.location()})` });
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
  assert(ui.text().includes("Step 1 of 2"), `Step 1 of 2 in the frame: ${ui.text().slice(0, 120)}`);
  const nav = ui.getByRole("navigation", { name: "Steps" });
  eq([...nav.querySelectorAll("li")].map((li) => li.textContent.trim()), ["Topics", "Your test"], "two steps: Topics, then Your test");
  eq(nav.querySelectorAll('[aria-current="step"]').length, 1, "one current step in the progress nav");
  eq(nav.querySelector('[aria-current="step"]').textContent.trim(), "Topics", "the exam screen is the first screen of step 1");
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
  // The button only moves on: the count is in the receipt above it, said once.
  eq(primaryText(), "Continue →");
  assert(ui.text().includes("Tick what you want, or keep Everything."), "the one line under the heading");
  assert(!ui.text().includes("New here?") && !ui.text().includes("Tap a name"), "no second line, and no instructions for the rows");
  // A row is two plain targets: the name ticks, and a worded line under it opens.
  assert(tickZone(item(REASONING)).textContent.includes(REASONING), "the name is the tick target");
  eq(openZone(item(REASONING)).textContent.trim(), "Show 2 chapters", "the opener says what it opens");
  assert(!tickZone(item(REASONING)).contains(openZone(item(REASONING))), "and is not inside the tick target");
  assert(ui.text().includes("Step 1 of 2"), "still step 1: the exam screen and the topics are one step");
  assert(ui.text().includes(`Everything includes ${qs(world.counts.untagged)} that have no topic yet.`), "the untagged note");
  eq(item(`Everything in SSC MTS`)?.getAttribute("aria-checked"), "true", "Everything is ticked with nothing narrowed");
  assert(ui.getByRole("button", { name: "Back" }), "Back leads to the exam step now");
});

await step("[3] one subject ticked: the receipt says that subject's count and the button stays 'Continue', with no request for the tick", async () => {
  const before = treeCalls().length;
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  eq(primaryText(), "Continue →", "the button does not change with the count");
  eq(item(REASONING).getAttribute("aria-expanded"), "false", "a tap on the name ticks; it does not open");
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
  eq(item(REASONING).getAttribute("aria-checked"), "false", "opening does not tick");
  eq(openZone(item(REASONING)).textContent.trim(), "Hide chapters", "the opener now says it closes");
  eq(openZone(item("Verbal Reasoning")).textContent.trim().replace(/\d+/, "N"), "Show N topics", "a chapter's opener counts its topics");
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
  eq(primaryText(), "Continue →");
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
  eq(primaryText(), "Continue →");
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

await step("[7] a year filter changes the counts, the Filters button, its chip and the receipt", async () => {
  ui.click(tickZone(item("Everything in SSC MTS")));
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  await ui.waitFor(() => ui.text().includes("Cleared your picks"), { label: "the 'Cleared your picks' stub" });
  // No filter on: the button says what it offers, and there are no chips.
  eq(filtersButton().textContent.trim(), "Filters", "the button's word");
  eq(filtersButton().getAttribute("aria-label"), "Filters: year, paper and more", "and what it holds, for a reader");
  eq(chipNames(), [], "no chip while no filter is on");
  // Search and Filters are one row: the two ways to narrow what is on screen.
  assert(filtersButton().parentElement.contains(ui.getByRole("searchbox", { name: "Search topics" })), "Filters sits beside the search field");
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
  // "Done", not "Show": the button closes the panel, it does not open the questions ("See the N questions" on Your test does).
  await ui.waitFor(() => within(panel, "button", `Done · ${qs(year2024)}`), { label: "the panel button's live count" });
  ui.click(within(panel, "button", `Done · ${qs(year2024)}`));
  await waitClosed("the panel closes");
  eq(filtersButton().textContent.trim(), "Filters · 1", "the button counts the filters that are on");
  eq(filtersButton().getAttribute("aria-label"), "Filters, 1 on");
  eq(chipNames(), ["Year 2024"], "and the one that is on is named under it, as a chip");
  eq(chips()[0].getAttribute("aria-label"), "Remove filter: Year 2024", "the chip says what a tap does");
});

await step("[7b] the chip takes its filter off without opening the panel, and its Undo puts it back", async () => {
  ui.click(chips()[0]);
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  eq(chipNames(), [], "the chip is gone with its filter");
  eq(filtersButton().textContent.trim(), "Filters", "and the button counts none");
  assert(!dialog(), "no panel was opened for it");
  await ui.waitFor(() => ui.text().includes("Removed Year 2024"), { label: "the stub says what went" });
  // The chip that held focus is gone: focus goes to the nearest thing still there.
  await ui.waitFor(() => ui.document.activeElement === filtersButton(), { label: `focus on Filters (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})` });
  await ui.sleep(700); // a deliberate tap: a stub's Undo ignores one within 400 ms of it being drawn (R3)
  ui.click(ui.getByRole("button", { name: "Undo" }));
  await waitReceipt(`Everything in SSC MTS · ${qs(year2024)} · 1 filter`);
  eq(chipNames(), ["Year 2024"], "Undo brings the filter and its chip back");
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
  eq(filtersButton().getAttribute("aria-label"), "Filters: year, paper and more", "the filter is gone again: the button says what it offers");
  eq(chipNames(), [], "and its chip with it");
});

await step("[10] the receipt is a line to read, not a button: no 'Details', no drawer, no rail; a topic leaves where it was ticked", async () => {
  // Everything the receipt names is changed on the step itself, so no second place edits the same choices.
  eq(receiptEl().closest("button"), null, "the receipt is not a button");
  assert(!ui.queryByRole("button", { name: /^Your test:/ }), "no button opens a 'Your test' drawer");
  assert(!/\bDetails\b/.test(ui.text()), "no 'Details' on the bar");
  assert(!ui.document.querySelector("aside"), "no side rail");
  assert(!dialog(), "and nothing is open");
  // The exam is the header's chip; the topic is the row that was ticked.
  assert(ui.getByRole("button", { name: "SSC MTS" }), "the exam chip in the header");
  eq(item("Arithmetic").getAttribute("aria-checked"), "true", "the ticked chapter, in the tree");
  ui.click(tickZone(item("Arithmetic")));
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  eq(item("Arithmetic").getAttribute("aria-checked"), "false", "unticked where it was ticked");
  // The row is still there: the same tap puts it back.
  ui.click(tickZone(item("Arithmetic")));
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
});

await step("[11] a reload restores the draft: 'Picked up where you left off', ticks and all; its Start over clears at once and Undo brings it back", async () => {
  await ui.sleep(450); // the draft is written 300 ms after the last change
  const saved = ui.window.localStorage.getItem("ct-draft-v1");
  assert(saved && JSON.parse(saved).draft.nodes.length === 1, "the draft is on the phone");
  mount("/custom-tests/new?step=choose", { "ct-draft-v1": saved, "ct-seen-choose": "1" });
  // The notice names what was picked; the one count on the screen is the bar's.
  await ui.waitFor(() => ui.text().includes("Picked up where you left off: Arithmetic."), { label: "the restored line" });
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
  assert(!ui.text().includes("New here?") && ui.text().includes("Tick what you want, or keep Everything."), "the same one line on a later visit");
  // One verb for it (UX 12 rule 2): the notice says "Start over", the same words as the link at the foot of the step.
  assert(!ui.text().includes("Start fresh"), "no second name for starting over");
  const restoredNotice = [...ui.document.querySelectorAll('[role="status"]')].find((el) => el.textContent.includes("Picked up where you left off"));
  assert(restoredNotice, "the restored line is a notice");
  ui.click(within(restoredNotice, "button", "Start over"));
  // The notice's own button does not ask: the choices are one Undo away.
  assert(!ui.document.querySelector('[role="alertdialog"]'), "no question from the notice's Start over");
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  await ui.waitFor(() => ui.text().includes("Started a new test"), { label: "the stub" });
  await ui.sleep(700); // a deliberate tap: a stub's Undo ignores one within 400 ms of it being drawn (R3); 700, not 450: on a busy machine the frame it counts from comes late
  ui.click(ui.getByRole("button", { name: "Undo" }));
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
});

await step("[11b] Start over sits under the step once something is chosen: it asks first, clears everything, and Undo brings it back", async () => {
  const over = () => ui.queryByRole("button", { name: "Start over" });
  assert(over(), "Start over shows while a topic is ticked");
  assert(heading().compareDocumentPosition(over()) & 4, "under the step, after everything it would clear");
  ui.click(over());
  const ask = await ui.waitFor(() => ui.document.querySelector('[role="alertdialog"]'), { label: "the question" });
  assert(ask.textContent.includes("Start over?") && ask.textContent.includes("Everything you picked and set for this test will be cleared."), `what it asks: ${ask.textContent}`);
  ui.click(within(ask, "button", "Cancel"));
  await waitClosed("Cancel closes it");
  eq(receipt(), `Arithmetic · ${qs(N.arithmetic)}`, "Cancel changed nothing");
  ui.click(over());
  ui.click(within(await ui.waitFor(() => ui.document.querySelector('[role="alertdialog"]'), { label: "the question again" }), "button", "Start over"));
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  await waitClosed("the question closed");
  await ui.waitFor(() => ui.text().includes("Started a new test"), { label: "the stub, with its Undo" });
  assert(!over(), "nothing left to start over from: the button goes");
  // The button that opened the question is gone: focus goes to the step's heading, not to the page body.
  await ui.waitFor(() => ui.document.activeElement === heading(), { label: `focus on the heading (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})` });
  await ui.sleep(700); // a deliberate tap, past the stub's tap guard (R3)
  ui.click(ui.getByRole("button", { name: "Undo" }));
  await waitReceipt(`Arithmetic · ${qs(N.arithmetic)}`);
  assert(over(), "and Start over is offered again");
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

await step("[16] the question list's 'Done' goes to Your test, which counts what was done there; the list's own switch opens Always included, and a reload keeps it there", async () => {
  mount(`/custom-tests/new?step=questions&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => /^\d+ questions$/.test(receipt()), { label: "the list ready" });
  // The list is a side trip: one button, and it says the trip is over. No Back of its own.
  eq(primaryText(), "Done", "the list's one button");
  assert(!ui.queryByRole("button", { name: "Back" }), "no Back beside Done: Done is the way back");
  assert(ui.text().includes("Step 2 of 2"), "the list belongs to step 2");
  await pinRow();
  await waitReceipt(/· 1 always included$/);
  ui.click(primary());
  await ui.waitFor(() => ui.location() === SETUP && heading()?.textContent === "Your test is ready", { label: `Done → Your test (is ${ui.location()})` });
  // Your test says what the student did in the list, in the two places it matters.
  const topics = await ui.waitFor(() => block("topics"), { label: "the Topics card" });
  const seeList = linkNamed(/^See the [\d,]+ questions?/);
  assert(seeList && topics.contains(seeList), "the way to the list sits in the Topics card");
  eq(seeList.textContent.replace(/\s+/g, " ").trim(), `See the ${qs(TOTAL)}1 always included`, "the link counts the list and says what was done there");
  // Said once: the Topics card (the link above) carries what was done in the list; the size only says what it is out of.
  eq(ui.document.querySelector("[data-count-of]").textContent.replace(/\s+/g, " ").trim(), `of ${fmt(TOTAL)} available`, "and the size says what it is out of");
  await openList();
  ui.click(await ui.waitFor(() => segment("Always included"), { label: "the list's switch, once something is always included" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=pinned", { label: `?view=pinned (is ${ui.location()})` });
  await ui.waitFor(() => segment("Always included")?.getAttribute("aria-pressed") === "true", { label: "the Always included list chosen" });
  await ui.waitFor(() => ui.text().includes("These are always in your test."), { label: "the Always included list's line" });
  // Choosing All replaces the entry; a reload on the Always included list stays on it.
  ui.click(segment("All"));
  await ui.waitFor(() => ui.location() === LIST, { label: "All drops ?view" });
  ui.click(segment("Always included"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=pinned", { label: "Always included sets ?view" });
  await ui.sleep(450);
  const saved = ui.window.localStorage.getItem("ct-draft-v1");
  mount("/custom-tests/new?step=questions&view=pinned", { "ct-draft-v1": saved, "ct-seen-choose": "1" });
  await ui.waitFor(() => segment("Always included")?.getAttribute("aria-pressed") === "true", { label: "still the Always included list after a reload" });
});

await step("[17] Your test never says an always-included question is outside the topics before the tree is in", async () => {
  // Reasoning ticked and one of its questions always included: it is inside the topics.
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  await toSetup();
  await openList();
  await pinRow();
  await waitReceipt(/· 1 always included$/);
  await ui.sleep(450);
  const stored = ui.window.localStorage.getItem("ct-draft-v1");
  ui.unmount();
  const hold = A.hold("custom_test_tree");
  try {
    ui = mountScreen(bundle, { supabase: A, url: SETUP, routes: { "/custom-tests/new": "Builder" }, storage: { "ct-draft-v1": stored, "ct-seen-choose": "1" }, width: 1280 });
    await ui.waitFor(() => ui.document.querySelector("[data-builder-body] .animate-pulse"), { label: "the frame, waiting for the tree" });
    await ui.sleep(500);
    assert(!ui.text().includes("outside your topics"), `before the tree, no claim about the question: ${ui.text().slice(0, 300)}`);
    assert(!primary(), "before the tree the bar offers nothing to go on with");
    assert(!ui.document.querySelector("aside"), "and at 1280 px there is no side rail to make a claim either");
  } finally {
    hold.release();
  }
  const topics = await ui.waitFor(() => (/1 always included/.test(block("topics")?.textContent ?? "") ? block("topics") : null), { label: "the Topics card, the tree in" });
  await ui.sleep(300);
  assert(!topics.textContent.includes("outside your topics"), `the question is inside the topics: ${topics.textContent}`);
  assert(topics.textContent.includes(REASONING), "and the card names the topic");
});

await step("[18] the question list opened straight from a link waits for the tree: Always include never shrinks the test to 1", async () => {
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
  await ui.waitFor(() => primaryText() === "Done" && /^\d+ questions/.test(receipt()), { label: "the list settled" });
  if (!early) await pinRow();
  await waitReceipt(/· 1 always included$/);
  assert(ui.text().includes("We'll pick 25 at random."), `the size is still the default 25: ${ui.text().slice(0, 240)}`);
  assert(!ui.text().includes("Test size raised"), "no 'Test size raised to 1'");
  // And Your test agrees: 25 questions, not 1.
  ui.click(primary());
  await ui.waitFor(() => ui.location() === SETUP, { label: "Done → Your test" });
  await waitReceipt(/^25 questions · /, "Your test's receipt");
});

await step("[19] before the first tree the bar shimmers: no button, no receipt, and never a count of 0", async () => {
  const hold = A.hold("custom_test_tree");
  try {
    mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
    await ui.waitFor(() => heading()?.textContent === "What do you want to practise?", { label: "the choose heading" });
    await ui.sleep(500);
    assert(!/\b0 questions/.test(ui.text()), `no zero on offer: ${ui.text().slice(-120)}`);
    assert(!primary() && !receiptEl(), "no live button and no receipt until the counts exist");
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
    assert(!/\b0 questions/.test(ui.text()), "no zero left on screen");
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

await step("[25] keyboard: a step change puts focus on the new heading; the list's Done and the dialogs give focus back", async () => {
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  await waitReceipt(`Everything in SSC MTS · ${qs(TOTAL)}`);
  const focusOn = (text, label) =>
    ui.waitFor(() => ui.document.activeElement === heading() && (text instanceof RegExp ? text.test(heading()?.textContent ?? "") : heading()?.textContent === text), {
      label: `${label} (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})`,
    });
  primary().focus();
  ui.keyClick(primary());
  await ui.waitFor(() => ui.location() === SETUP, { label: "Your test" });
  await focusOn("Your test is ready", "focus on Your test's heading");
  // The side trip to the list and back, all from the keyboard.
  const seeList = await ui.waitFor(() => linkNamed(/^See the [\d,]+ questions?/), { label: "See the N questions" });
  seeList.focus();
  ui.keyClick(seeList);
  await ui.waitFor(() => ui.location() === LIST, { label: "the question list" });
  await focusOn(/^Here are your/, "focus on the list's heading");
  primary().focus();
  ui.keyClick(primary());
  await ui.waitFor(() => ui.location() === SETUP, { label: "Done → Your test" });
  await focusOn("Your test is ready", "focus back on Your test's heading");
  ui.keyClick(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=choose", { label: "Back to step 1" });
  await focusOn("What do you want to practise?", "focus on step 1's heading");
  // The filter panel, from the keyboard: Esc gives focus back to its button.
  const filters = filtersButton();
  filters.focus();
  ui.keyClick(filters);
  const panel = await ui.waitFor(() => (dialog()?.textContent.includes("Where the questions come from") ? dialog() : null), { label: "the filter panel" });
  await ui.waitFor(() => panel.contains(ui.document.activeElement), { label: "focus moved into the panel" });
  // Radix counts the new layer as topmost one render after it mounts; a person is never that quick.
  await ui.sleep(50);
  ui.press("Escape");
  await waitClosed("Esc closes the panel");
  await ui.waitFor(() => ui.document.activeElement === filtersButton(), { label: `focus back on Filters (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})` });
  // Start over's question, the same way: Esc leaves everything as it was and gives focus back to Start over.
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  const over = await ui.waitFor(() => ui.queryByRole("button", { name: "Start over" }), { label: "Start over" });
  over.focus();
  ui.keyClick(over);
  const ask = await ui.waitFor(() => ui.document.querySelector('[role="alertdialog"]'), { label: "the Start over question" });
  await ui.waitFor(() => ask.contains(ui.document.activeElement), { label: "focus moved into the question" });
  await ui.sleep(50);
  ui.press("Escape");
  await waitClosed("Esc closes the question");
  eq(receipt(), `Reasoning · ${qs(N.reasoning)}`, "nothing was cleared");
  await ui.waitFor(() => ui.document.activeElement === ui.getByRole("button", { name: "Start over" }), { label: `focus back on Start over (is ${ui.document.activeElement?.outerHTML.slice(0, 80)})` });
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

await step("[27] an always-included question outside the topics: Your test says so and its 'See them' opens the Always included list, which labels it; so does the list's own notice", async () => {
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`);
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  await toSetup();
  await openList();
  await pinRow();
  await waitReceipt(/· 1 always included$/);
  ui.click(primary());
  await ui.waitFor(() => ui.location() === SETUP && heading()?.textContent === "Your test is ready", { label: "Done → Your test" });
  assert(!ui.text().includes("outside your topics"), "inside the topics: nothing to say");
  // Swap the subject: the question stays in the test, outside the topics (UX 4.3, 4.8).
  ui.click(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => item(MATHS), { label: "step 1's tree" });
  // Two taps are two tasks in a browser (React renders between them); here they wait for each other.
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(/^Everything in SSC MTS · /);
  ui.click(tickZone(item(MATHS)));
  await waitReceipt(/^Maths · /);
  await toSetup();
  const line = "1 question you chose to always include is outside your topics. It's still in your test.";
  const topics = await ui.waitFor(() => (block("topics")?.textContent.includes(line) ? block("topics") : null), { label: "Your test's outside-your-topics line" });
  const seeThem = [...topics.querySelectorAll("a")].find((a) => a.textContent.trim() === "See them");
  assert(seeThem, "its way to them");
  ui.click(seeThem);
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=pinned", { label: `?view=pinned (is ${ui.location()})` });
  await ui.waitFor(() => ui.text().includes("Outside your topics — still in your test"), { label: "the row's label" });
  // The list's own notice, from the All list, goes to the same place.
  ui.click(segment("All"));
  await ui.waitFor(() => ui.location() === LIST, { label: "the All list" });
  const notice = await ui.waitFor(() => within(ui.document, "button", "See them"), { label: "the list's notice" });
  ui.click(notice);
  await ui.waitFor(() => segment("Always included")?.getAttribute("aria-pressed") === "true" && ui.location().endsWith("&view=pinned"), { label: "the Always included list again" });
  // Done from there is still the way back to Your test.
  ui.click(primary());
  await ui.waitFor(() => ui.location() === SETUP && heading()?.textContent === "Your test is ready", { label: `Done → Your test (is ${ui.location()})` });
});

await step("[28] a topic a filter empties is named once, at the foot of the tree, '0 with these filters'; a tap takes only it out, and its Undo — right there — brings it back", async () => {
  const numeric = await world.call("studentA", "custom_test_tree", { p_scope: world.scope({ answer_types: ["numeric"] }) });
  const kept = numeric.nodes.find((x) => x.level === 4 && x.n > 0);
  const keptPath = mtsTree.nodes.find((x) => x.id === kept.id);
  const subjectOf = (node) => {
    let at = node;
    while (at && at.level > 2) at = mtsTree.nodes.find((x) => x.id === at.parent);
    return at?.name;
  };
  assert(keptPath && subjectOf(keptPath) !== REASONING, `a numeric topic outside Reasoning: ${kept.name}`);
  // And a topic of the same subject the filter empties: taking one emptied topic out must leave the other alone.
  const sibling = mtsTree.nodes.find(
    (x) => x.level === 4 && x.n > 0 && subjectOf(x) === subjectOf(keptPath) && !numeric.nodes.some((y) => y.id === x.id && y.n > 0),
  );
  assert(sibling, "an emptied topic beside the kept one");
  const keptChapter = mtsTree.nodes.find((x) => x.id === keptPath.parent)?.name;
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
  await ui.waitFor(() => chipNames().includes("Numeric"), { label: "Numeric on, as a chip" });
  await closeDialog();
  // The tree the server sends no longer holds the two emptied topics: they sit at its foot, greyed.
  const emptied = () => items().filter((el) => / 0 with these filters$/.test(el.getAttribute("aria-label") ?? "")).map((el) => el.getAttribute("aria-label").split(",")[0]);
  await ui.waitFor(() => emptied().length === 2, { label: `the two emptied topics (${emptied().join(" | ")})` });
  eq([...emptied()].sort(), ["Analogy", sibling.name].sort(), "each emptied topic is named once");
  // The topic that still has questions is an ordinary row, ticked, in its chapter.
  ui.click(openZone(item(subjectOf(keptPath))));
  ui.click(openZone(await ui.waitFor(() => item(keptChapter), { label: `the chapter ${keptChapter}` })));
  await ui.waitFor(() => item(kept.name), { label: `the row for ${kept.name}` });
  const keptTicked = () => item(kept.name)?.getAttribute("aria-checked");
  eq(keptTicked(), "true", `${kept.name} is ticked`);
  // Each emptied topic: a tap takes it alone; its Undo, in the place the row was, puts it back.
  const tree = ui.getByRole("tree");
  for (const name of ["Analogy", sibling.name]) {
    ui.click(tickZone(item(name)));
    await ui.waitFor(() => !emptied().includes(name), { label: `${name} taken out` });
    eq(emptied().length, 1, `${name} took only itself (left: ${emptied().join(" | ")})`);
    eq(keptTicked(), "true", `and ${kept.name} stays ticked`);
    const stub = await ui.waitFor(() => [...ui.document.querySelectorAll("[data-paused]")].find((s) => s.textContent.includes(`Removed ${name}`)), { label: `the stub 'Removed ${name}'` });
    assert(tree.compareDocumentPosition(stub) & 4, "the Undo sits under the tree, where the row was");
    await ui.sleep(700); // a deliberate tap: a stub's Undo ignores one within 400 ms of it being drawn (R3)
    ui.click([...stub.querySelectorAll("button")].find((x) => x.textContent.trim() === "Undo"));
    await ui.waitFor(() => emptied().length === 2, { label: `Undo puts back ${name}` });
  }
  // The filter's chip takes the filter off, and the two topics are ordinary rows again.
  ui.click(chips().find((c) => c.textContent.trim() === "Numeric"));
  await ui.waitFor(() => emptied().length === 0 && chipNames().length === 0, { label: "no filter, nothing emptied" });
  eq(keptTicked(), "true", "the three topics are still ticked");
  for (const name of ["Analogy", sibling.name]) {
    ui.type(box, name);
    const hit = await ui.waitFor(() => ui.document.querySelector(`[role="checkbox"][aria-label^="${name},"]`), { label: `the ${name} hit` });
    eq(hit.getAttribute("aria-checked"), "true", `${name} is ticked`);
  }
  ui.type(box, "");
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
await step("[30] Done and the bar's ‹ step back through history: the phone's own back after them never lands on a screen just left", async () => {
  mount(`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`, { "ct-seen-choose": "1" });
  await ui.waitFor(() => item(REASONING), { label: "the tree" });
  ui.click(tickZone(item(REASONING)));
  await waitReceipt(`Reasoning · ${qs(N.reasoning)}`);
  await toSetup();
  await openList();
  await ui.waitFor(() => /^\d+ questions$/.test(receipt()), { label: "the list ready" });
  // Looking at another list replaces the entry; Done must still know where the list was opened from. The lists are
  // offered once something is in them (UX 12 rule 1), so leave one question out first.
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Leave out question 1" }), { label: "row 1" }));
  await ui.waitFor(() => segment("Left out"), { label: "the lists, once one is left out" });
  ui.click(segment("Left out"));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=questions&view=removed", { label: "?view=removed" });
  ui.click(segment("All"));
  await ui.waitFor(() => ui.location() === LIST, { label: "All again" });
  // Done, then ‹: the list → Your test → Topics.
  ui.click(primary());
  await ui.waitFor(() => ui.location() === SETUP, { label: "Done to Your test" });
  await ui.waitFor(() => primaryText() === "Start test", { label: "Your test ready" });
  await ui.waitFor(() => /1 left out/.test(block("topics")?.textContent ?? ""), { label: "Your test counts the question left out" });
  ui.click(ui.getByRole("button", { name: "Back" }));
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=choose", { label: "‹ to step 1" });
  // The phone's back now leaves the builder's start, not a screen already left behind.
  ui.navigate(-1);
  await ui.sleep(300);
  assert(ui.location() !== SETUP && !ui.location().startsWith(LIST), `the phone's back after Done and ‹ went forward to ${ui.location()}`);
  eq(ui.location(), "/custom-tests/new?step=choose", "the builder's first entry (nothing behind it in this router)");
  // And Forward retraces the steps, choices intact.
  ui.navigate(1);
  await ui.waitFor(() => ui.location() === SETUP, { label: `forward to Your test (is ${ui.location()})` });
  await ui.waitFor(() => /1 left out/.test(block("topics")?.textContent ?? ""), { label: "the choices survived" });
  ui.navigate(1);
  await ui.waitFor(() => ui.location() === LIST, { label: `forward to the list (is ${ui.location()})` });
  await waitReceipt(/^\d+ questions · 1 left out$/, "and the list still has it left out");
});

await step("[31] one column at every width (no side rail), and before the first tree neither step claims the picks or a count of 0", async () => {
  // A fresh draft on step 1, then a ticked one restored on Your test, each at 1280 px with the tree held.
  for (const [url, storage] of [
    [`/custom-tests/new?step=choose&category=${encodeURIComponent(MTS)}`, { "ct-seen-choose": "1" }],
    [SETUP, null],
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
    try {
      // One screen at a time: the bar looked up below must be this mount's, not the last step's.
      ui?.unmount();
      ui = mountScreen(bundle, { supabase: A, url, routes: { "/custom-tests/new": "Builder" }, storage: stored, width: 1280 });
      const body = await ui.waitFor(() => (ui.document.querySelector("[data-builder-body] .animate-pulse") ? ui.document.querySelector("[data-builder-body]") : null), { label: "the step's skeleton at 1280" });
      await ui.sleep(300);
      assert(!ui.document.querySelector("aside"), "no side rail: the step is one column at every width");
      assert(!/· 0\b/.test(body.textContent) && !/\b0 Q\b/.test(body.textContent) && !/\b0 questions/.test(body.textContent), `no zero before the tree: ${body.textContent}`);
      assert(!body.textContent.includes("Everything in"), `no claim about the picks before the tree: ${body.textContent}`);
      assert(!primary() && !receiptEl(), "and the bar shimmers: no receipt, no button");
    } finally {
      hold.release();
    }
    await ui.waitFor(() => receiptEl(), { label: "the bar, once the tree is in" });
  }
  // Your test, the tree in: the Topics card names the pick, in one column, with no rail beside it.
  await ui.waitFor(() => block("topics")?.textContent.includes(REASONING), { label: "the Topics card names the pick" });
  assert(!ui.document.querySelector("aside"), "still no rail at 1280 px");
  const column = ui.document.querySelector("[data-builder-body] > div");
  assert(/max-w-\[720px\]/.test(column.className), `the step is one readable column: ${column.className}`);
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
