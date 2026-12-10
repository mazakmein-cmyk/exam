/**
 * custom-tests-journey.test.mjs — ONE CONTINUOUS DAY WITH CUSTOM TESTS, END TO END
 *
 * All six custom-test pages are bundled together and mounted under the real
 * route patterns (CT_ROUTE_PATTERNS, as src/App.tsx registers them), against
 * the real migration in PGlite. The run never calls navigate(): every move
 * from one screen to the next is a click on that screen's own link or button.
 * The only fresh mounts are where a real person opens a page from outside the
 * app: studentA opening /custom-tests, and studentB opening the link studentA
 * copied (on another phone).
 *
 *   [1] studentA, Start fast: the hub's Reasoning row → Set up → Start test →
 *       the exam runner: 3 right, 2 wrong, the rest skipped → Submit → the
 *       result's three numbers
 *   [2] "Practise my 2 wrong" → the drawer → Start → the practice runner: one
 *       checked right, one checked wrong → Submit → the result
 *   [3] My custom tests → the hub lists both tests with their last results
 *   [4] the full builder, two steps: Build a test → SSC MTS → tick Analogy and
 *       Percentage → a year filter (its chip) → Continue → Your test → the
 *       question list, a side trip: one always included, one left out → Done →
 *       More options: a section per subject, a clock per section → Start →
 *       finish section 1 → section 2 → Submit → the result
 *   [5] Share on that result → Copy link
 *   [6] studentB opens the link → Add to my tests & start → takes the copy →
 *       the result
 *   [7] the database holds exactly what the day implies: three tests and three
 *       graded sittings for A, one copy and one sitting for B, every number as
 *       shown; the mock tables (attempts, responses) untouched; and B can
 *       read nothing of A's, through any function or table
 *   [8] sections shaped by hand (UX 11): three subjects ticked → Continue →
 *       Your test → More options → sections on →
 *       Reasoning moved into Maths → Synonyms moved to a new section → that
 *       section moved up → a timer each → Start → the runner's sections in that
 *       order → finish sections 1 and 2 → Submit → By section names them in the
 *       student's order; the database holds the same names, counts and topics
 *
 * A failed leg stops the run: every later leg stands on it.
 * Prints SKIP and exits 0 without esbuild, jsdom or PGlite.
 * Run: node src/__tests__/custom-tests-journey.test.mjs
 */

import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld } from "./helpers/customTestsWorld.mjs";

let bundle;
try {
  bundle = await bundleScreens({
    name: "journey",
    entries: {
      Hub: "src/pages/CustomTests.tsx",
      Builder: "src/pages/CustomTestBuilder.tsx",
      TestPage: "src/pages/CustomTestPage.tsx",
      Runner: "src/pages/CustomTestRunner.tsx",
      Result: "src/pages/CustomTestResult.tsx",
      Share: "src/pages/CustomTestShare.tsx",
    },
  });
} catch (e) {
  console.log(`\n  ❌ the six pages did not bundle: ${e?.message ?? e}`);
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log("\n  ⏭  SKIP — the journey needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  process.exit(0);
}

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
let broken = null;
let ui = null;
async function leg(name, fn) {
  if (broken) {
    console.log(`  ⏭  ${name} (not run: "${broken}" failed)`);
    failed++;
    return;
  }
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("leg still running after 120 s")), 120000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    if (ui) console.log(`     at ${ui.location()} · buttons ${JSON.stringify(ui.buttons()).slice(0, 400)}`);
    failed++;
    broken = name;
  } finally {
    clearTimeout(timer);
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

globalThis.CSS ??= { escape: (v) => String(v).replace(/[^\w-]/g, (c) => `\\${c}`) };

const { ctRoutes, CT_ROUTE_PATTERNS: P } = bundle;
// The real six patterns, every one mounted: no marker stands in for a page.
const ROUTES = { [P.hub]: "Hub", [P.builder]: "Builder", [P.share]: "Share", [P.result]: "Result", [P.attempt]: "Runner", [P.test]: "TestPage" };

const A_ID = world.ids.users.studentA;
const B_ID = world.ids.users.studentB;
const MTS = world.ids.categories.mts;
const REASONING = "Reasoning Ability and Problem Solving";
const MATHS = "Numerical and Mathematical Ability";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const RUNNER_PATH = new RegExp(`^/custom-tests/(${UUID})/attempt/(${UUID})$`);
const fmt = (n) => new Intl.NumberFormat("en-IN").format(n);
const qs = (n) => `${fmt(n)} ${n === 1 ? "question" : "questions"}`;

// ─── Screen helpers ─────────────────────────────────────────────────────────
const one = async (text, params) => (await world.sql(text, params))[0];
const testRow = (id) => one("select * from public.custom_tests where id = $1", [id]);
const attemptRow = (id) => one("select * from public.custom_test_attempts where id = $1", [id]);
/** The question ids of a test in the order its first sitting asks them (seed 0: as drawn). */
const askedOrder = async (testId) => (await testRow(testId)).sections.flatMap((s) => s.question_ids);

const linkNamed = (name) => ui.getAllByRole("link").find((a) => (name instanceof RegExp ? name.test(a.textContent) : a.textContent.includes(name)));
const primary = () => ui.document.querySelector('[data-testid="bar-primary"]');
// The bar draws its arrow as lucide's ArrowRight (an icon, not a typed "→"): read it back as the label's "→".
const primaryText = () => {
  const el = primary();
  const text = (el?.textContent ?? "").split(String.fromCharCode(160)).join(" ").trim();
  return el?.querySelector("[data-arrow]") ? `${text} →` : text;
};
// The bar holds counts to their units with no-break spaces (display only): read them back as plain spaces.
const receipt = () => (ui.document.querySelector('[data-testid="receipt"]')?.textContent ?? "").replace(/\u00a0/g, " ").trim();
const heading = () => ui.document.querySelector("[data-step-heading]")?.textContent ?? "";
const dialog = () => [...ui.document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].pop() ?? null;
const within = (root, name) =>
  [...root.querySelectorAll("button, a")].find((el) => (name instanceof RegExp ? name.test(el.textContent.trim()) : el.textContent.trim() === name));
const inDialog = (name) => ui.getAllByRole("button", { name }).find((b) => b.closest("[role=alertdialog]"));
const fixedBar = () => [...ui.document.querySelectorAll("div")].find((d) => d.classList.contains("fixed") && d.classList.contains("bottom-0"));
const items = () => ui.getAllByRole("treeitem");
const item = (name) => items().find((el) => (el.getAttribute("aria-label") ?? "").startsWith(`${name},`));
const tickZone = (el) => el.querySelector('[data-part="tick"]');
const openZone = (el) => el.querySelector('[data-part="open"]');
const listRows = () => [...ui.document.querySelectorAll('ol[aria-label="Questions"] > li[data-qid]')];
/** Your test keeps what few change (sections, the name) under "More options": a student opens it first. */
async function openMoreOptions() {
  const more = await ui.waitFor(() => ui.document.querySelector('[data-block="more"] button[aria-expanded]'), { label: "More options" });
  if (more.getAttribute("aria-expanded") !== "true") ui.click(more);
  await ui.waitFor(() => more.getAttribute("aria-expanded") === "true", { label: "More options open" });
}

async function waitPrimary(text, label) {
  return ui.waitFor(() => (primaryText() === text && !primary().disabled ? primary() : null), { label: `${label}: the bar's "${text}" (is "${primaryText()}")`, timeout: 10000 });
}
async function onRunner() {
  const m = await ui.waitFor(() => RUNNER_PATH.exec(ui.location() ?? ""), { label: "the runner's URL", timeout: 10000 });
  return { testId: m[1], attemptId: m[2] };
}
const qOf = (k, n) => ui.waitFor(() => ui.text().includes(`Q ${k} of ${n}`), { label: `"Q ${k} of ${n}"`, timeout: 10000 });

/** The answer control of "Question n": its option inputs, or its typed field. */
function controls(n) {
  const field = ui.document.querySelector(`input[aria-label="Question ${n}, your answer"]`);
  if (field) return { field };
  const group = ui.document.querySelector(`[aria-label="Question ${n}"]`);
  assert(group, `no answer control for Question ${n}; page: ${ui.text().slice(0, 300)}`);
  return { inputs: [...group.querySelectorAll("input")] };
}
function answerWith(n, value) {
  const { field, inputs } = controls(n);
  if (field) return ui.type(field, String(value));
  const want = (Array.isArray(value) ? value : [value]).map(String);
  inputs.forEach((input, i) => {
    if (input.checked !== want.includes(String(i))) ui.click(input);
  });
}

/** The number on the result's tile that says `word` (the glyph beside it is hidden from readers). */
function tile(word) {
  const label = [...ui.document.querySelectorAll("p")].find((p) => p.textContent.trim() === word);
  assert(label, `a tile labelled ${word}`);
  return Number(
    [...label.previousElementSibling.childNodes]
      .filter((n) => !(n.nodeType === 1 && n.getAttribute("aria-hidden") === "true"))
      .map((n) => n.textContent)
      .join("")
      .trim(),
  );
}
async function resultShows(attemptId, [correct, wrong, skipped], label) {
  await ui.waitFor(() => ui.location() === ctRoutes.result(attemptId), { label: `${label}: the result's URL`, timeout: 10000 });
  await ui.waitFor(() => ui.text().includes("Every question"), { label: `${label}: the result`, timeout: 10000 });
  eq([tile("Correct"), tile("Wrong"), tile("Skipped")], [correct, wrong, skipped], `${label}: the three numbers`);
}
async function submitFromPalette(label) {
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: `${label}: the palette` });
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => inDialog("Submit test"), { label: `${label}: Submit your test?` });
  ui.click(inDialog("Submit test"));
}
async function finishSectionFromPalette(label) {
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: `${label}: the palette` });
  ui.click(ui.getAllByRole("button", { name: "Finish section" })[0]);
  await ui.waitFor(() => inDialog("Finish section"), { label: `${label}: Finish section?` });
  ui.click(inDialog("Finish section"));
  await ui.waitFor(() => / is done and locked\./.test(ui.text()), { label: `${label}: the section screen`, timeout: 10000 });
  ui.click(/^Go to .+$/);
}

// ─── Before the day: a mock sitting the day must never touch ────────────────
const mockQuestion = world.questions.find((q) => q.paper === "mts1" && q.family === "single" && !q.excluded);
const [mockSection] = await world.sql("select section_id from public.parsed_questions where id = $1", [mockQuestion.id]);
const [mockAttempt] = await world.sql(
  "insert into public.attempts (user_id, section_id, submitted_at) values ($1, $2, now()) returning id",
  [A_ID, mockSection.section_id],
);
await world.sql("insert into public.responses (attempt_id, question_id, selected_answer, is_correct) values ($1, $2, to_jsonb('1'::text), false)", [
  mockAttempt.id,
  mockQuestion.id,
]);
const mockTables = async () => ({
  attempts: await world.sql("select * from public.attempts order by id"),
  responses: await world.sql("select * from public.responses order by id"),
});
const mockBefore = JSON.stringify(await mockTables());
const quotaBefore = await world.sql("select * from public.custom_test_quota");
eq((await world.sql("select count(*)::int as n from public.custom_tests"))[0].n, 0, "the day starts with no custom tests");

// What the counts must say, read from the real tree (never typed in).
const mtsTree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
const nOf = (tree, name, level) => tree.nodes.filter((x) => x.name === name && x.level === level).reduce((t, x) => t + x.n, 0);
const REASONING_N = nOf(mtsTree, REASONING, 2);
const year2024 = await world.call("studentA", "custom_test_tree", { p_scope: world.scope({ years: [2024] }) });
const PICKED_2024 = nOf(year2024, "Analogy", 4) + nOf(year2024, "Percentage", 4);
assert(PICKED_2024 >= 4, `the seed has ${PICKED_2024} Analogy + Percentage questions in 2024: need 4 for a pin, a removal and two sections`);

const A = world.supabase("studentA");
const B = world.supabase("studentB");
const day = {};

console.log("\ncustom-tests-journey.test.mjs\n");

// ─── [1] Start fast ─────────────────────────────────────────────────────────
await leg("[1] studentA: the hub's Reasoning row, Set up, Start test, 3 right and 2 wrong, Submit, the result's three numbers", async () => {
  ui = mountScreen(bundle, { supabase: A, url: ctRoutes.hub(), routes: ROUTES, width: 360 });
  await ui.waitFor(() => ui.text().includes("Start a new test"), { label: "the hub", timeout: 10000 });
  const row = await ui.waitFor(() => linkNamed(REASONING), { label: "the Reasoning row", timeout: 10000 });
  // The row says the test it makes (easy-hub, UX 12 rule 5): 25 questions, or all there are.
  assert(row.textContent.replace(/\s/g, " ").includes(qs(Math.min(25, REASONING_N))), `the row says its ${Math.min(25, REASONING_N)}-question test: ${row.textContent}`);
  ui.click(row);
  await ui.waitFor(() => ui.location().startsWith("/custom-tests/new") && heading() === "Your test is ready", { label: "Set up", timeout: 10000 });
  ui.click(await waitPrimary("Start test", "Set up"));

  const { testId, attemptId } = await onRunner();
  const test = await testRow(testId);
  const n = test.question_count;
  eq(n, Math.min(25, REASONING_N), "a Start fast row asks for 25, or all there are");
  eq(test.recipe.quick?.startsWith("subject:"), true, "the recipe remembers it was a Start fast row");
  eq([test.mode, test.timing], ["exam", "total"], "exam mode, one clock");
  const order = await askedOrder(testId);
  await qOf(1, n);

  const plan = ["right", "wrong", "right", "wrong", "right"];
  for (let i = 0; i < plan.length; i++) {
    answerWith(i + 1, plan[i] === "right" ? world.keyOf(order[i]) : world.wrongAnswerFor(order[i]));
    ui.click("Save & Next");
    await qOf(i + 2, n);
  }
  await submitFromPalette("the Start fast test");
  await resultShows(attemptId, [3, 2, n - 5], "the Start fast test");
  assert(ui.text().includes("60% accuracy on the 5 you answered"), "the accuracy line");
  Object.assign(day, { quickTest: testId, quickAttempt: attemptId, quickN: n, quickOrder: order });
});

// ─── [2] Practise the mistakes ──────────────────────────────────────────────
await leg("[2] Practise my 2 wrong: the drawer, Start, the practice runner checks one right and one wrong, Submit, the result", async () => {
  ui.click(ui.getByRole("button", { name: "Practise my 2 wrong" }));
  const d = await ui.waitFor(() => (dialog()?.textContent.includes("Practise your mistakes") ? dialog() : null), { label: "the mistakes drawer" });
  ui.click(within(d, "Start test"));
  const { testId, attemptId } = await onRunner();
  const test = await testRow(testId);
  eq([test.question_count, test.mode, test.from_attempt], [2, "practice", day.quickAttempt], "a practice test of the 2 wrong, from that sitting");
  const order = await askedOrder(testId);
  eq([...order].sort(), [day.quickOrder[1], day.quickOrder[3]].sort(), "exactly the two answered wrong");
  await qOf(1, 2);

  answerWith(1, world.keyOf(order[0]));
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" }), { label: "Check answer" }));
  // The verdict is a drawn icon beside its words (design decision 3), never a typed ✓.
  const band = (kind) => ui.document.querySelector(`[data-verdict="${kind}"]`);
  await ui.waitFor(() => band("right")?.querySelector("svg") && band("right").textContent.includes("Correct. 1 of 1 right so far."), { label: "the right verdict" });
  assert(!ui.text().includes("✓ Correct"), "no typed tick before the verdict");
  ui.click("Next question ›");
  await qOf(2, 2);
  answerWith(2, world.wrongAnswerFor(order[1]));
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" }), { label: "Check answer, Q2" }));
  await ui.waitFor(() => band("wrong")?.querySelector("svg") && band("wrong").textContent.includes("Not this time"), { label: "the wrong verdict" });
  assert(!ui.text().includes("✗ Not this time"), "no typed cross before the verdict");
  // On the last question the primary says what it does (easy-runner, UX 12 rule 5): "Submit test", which asks first.
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => inDialog("Submit test"), { label: "the last question's Submit test opens Submit" });
  ui.click(inDialog("Submit test"));
  await resultShows(attemptId, [1, 1, 0], "the mistakes test");
  Object.assign(day, { mistakesTest: testId, mistakesAttempt: attemptId });
});

// ─── [3] Back to the hub ────────────────────────────────────────────────────
await leg("[3] My custom tests: the hub lists both new tests, each with its last result", async () => {
  ui.click(ui.getByRole("link", { name: "My custom tests" }));
  await ui.waitFor(() => ui.location() === ctRoutes.hub(), { label: "the hub's URL" });
  await ui.waitFor(() => ui.text().includes("My custom tests · 2"), { label: "My custom tests · 2", timeout: 10000 });
  for (const [id, last] of [
    [day.quickTest, `Last try: 3 of ${day.quickN} correct`],
    [day.mistakesTest, "Last try: 1 of 2 correct"],
  ]) {
    const { name } = await testRow(id);
    const card = await ui.waitFor(() => [...ui.document.querySelectorAll("article")].find((a) => a.querySelector("h3")?.textContent.replace(/\s+/g, " ").includes(name)), { label: `the card of ${name}` });
    assert(card.textContent.replace(/\s+/g, " ").includes(last), `${name}: "${last}" (card: ${card.textContent})`);
  }
});

// ─── [4] The full wizard ────────────────────────────────────────────────────
await leg("[4] the wizard: two topics, a year filter, one pin, one removal, a section per subject with its own clock; finish a section, Submit", async () => {
  ui.click(linkNamed("Build a test"));
  await ui.waitFor(() => heading() === "Which exam are you preparing for?", { label: "the exam step", timeout: 10000 });
  if (receipt() === "Tick an exam to begin") {
    ui.click(ui.getByRole("button", { name: /^SSC[\d,]+\s*Q questions$/ }));
    ui.click(await ui.waitFor(() => ui.queryByRole("checkbox", { name: /^SSC MTS/ }), { label: "the SSC exams" }));
  }
  ui.click(await waitPrimary("Choose topics →", "the exam step"));
  await ui.waitFor(() => heading() === "What do you want to practise?" && item(REASONING), { label: "the tree", timeout: 10000 });

  ui.click(openZone(item(REASONING)));
  ui.click(openZone(await ui.waitFor(() => item("Verbal Reasoning"), { label: "Reasoning's chapters" })));
  ui.click(tickZone(await ui.waitFor(() => item("Analogy"), { label: "Analogy" })));
  ui.click(openZone(item(MATHS)));
  ui.click(openZone(await ui.waitFor(() => item("Arithmetic"), { label: "Maths' chapters" })));
  ui.click(tickZone(await ui.waitFor(() => item("Percentage"), { label: "Percentage" })));
  const picked = nOf(mtsTree, "Analogy", 4) + nOf(mtsTree, "Percentage", 4);
  // The receipt carries the count; the button only moves on.
  await ui.waitFor(() => new RegExp(` · (only )?${qs(picked)}$`).test(receipt()) && primaryText() === "Continue →", { label: `the receipt counts the two topics: ${picked} (is "${receipt()}", "${primaryText()}")` });

  ui.click(ui.getByRole("button", { name: /^Filters(:|,) / }));
  const panel = await ui.waitFor(() => (dialog()?.textContent.includes("Where the questions come from") ? dialog() : null), { label: "the filter panel" });
  ui.click(await ui.waitFor(() => within(panel, /^2024\s*·/), { label: "the 2024 chip" }));
  ui.click(await ui.waitFor(() => within(panel, `Done · ${qs(PICKED_2024)}`), { label: `Done · ${PICKED_2024}` }));
  await ui.waitFor(() => {
    ui.finishExitAnimations();
    return !dialog();
  }, { label: "the panel closed" });
  // A count this small is called out ("only 6 questions") and the page names the filter beside it.
  await ui.waitFor(() => new RegExp(` · (only ${qs(PICKED_2024)}|${qs(PICKED_2024)} · 1 filter)$`).test(receipt()), { label: `the receipt with 2024 (is "${receipt()}")` });
  // The filter that is on is named under the search row, as a chip.
  eq([...ui.document.querySelectorAll('ul[aria-label="Filters that are on"] button')].map((c) => c.textContent.trim()), ["Year 2024"], "the filter's chip");
  // Two steps: Topics, then Your test — already set up, nothing in between.
  ui.click(await waitPrimary("Continue →", "the picks with 2024"));
  await ui.waitFor(() => heading() === "Your test is ready", { label: "Your test", timeout: 10000 });
  await ui.waitFor(() => new RegExp(`of ${PICKED_2024}\\savailable`).test(ui.text()), { label: `of ${PICKED_2024} available` });

  // The question list is a side trip from Your test: look, always include one, leave one out, Done.
  ui.click(await ui.waitFor(() => linkNamed(new RegExp(`^See the ${PICKED_2024} questions?`)), { label: `See the ${PICKED_2024} questions` }));
  await ui.waitFor(() => listRows().length === PICKED_2024, { label: `the list of ${PICKED_2024}`, timeout: 10000 });
  const pinned = listRows()[0].dataset.qid;
  const removed = listRows()[1].dataset.qid;
  ui.click(ui.getByRole("button", { name: "Always include question 1" }));
  await ui.waitFor(() => ui.getByRole("button", { name: "Always include question 1" }).getAttribute("aria-pressed") === "true", { label: "always included" });
  ui.click(ui.getByRole("button", { name: "Leave out question 2" }));
  await ui.waitFor(() => /Left out\s1/.test(ui.text()), { label: "left out" });
  const drawable = PICKED_2024 - 1;
  ui.click(await waitPrimary("Done", "the list"));

  await ui.waitFor(() => heading() === "Your test is ready", { label: "back on Your test", timeout: 10000 });
  await ui.waitFor(() => new RegExp(`of ${drawable}\\savailable`).test(ui.text()), { label: `of ${drawable} available` });
  assert(/1 always included · 1 left out/.test(ui.text()), `Your test counts what was done in the list: ${ui.text().slice(0, 500)}`);
  await openMoreOptions();
  ui.click(await ui.waitFor(() => ui.queryByRole("switch"), { label: "the sections switch" }));
  await ui.waitFor(() => ui.getAllByRole("spinbutton").filter((s) => /^Questions in /.test(s.getAttribute("aria-label"))).length === 2, { label: "a section per subject" });
  ui.click(ui.getByRole("radio", { name: "One for each section" }));
  await ui.waitFor(() => ui.getAllByRole("spinbutton").filter((s) => /^Minutes for /.test(s.getAttribute("aria-label"))).length === 2, { label: "a clock per section" });
  ui.click(await waitPrimary("Start test", "Set up with sections"));

  const { testId, attemptId } = await onRunner();
  const test = await testRow(testId);
  eq(test.timing, "sections", "a clock per section");
  eq(test.sections.length, 2, "two sections");
  assert(test.sections.every((s) => s.seconds >= 60), `each section has its own clock: ${JSON.stringify(test.sections.map((s) => s.seconds))}`);
  const ids = test.sections.flatMap((s) => s.question_ids);
  eq(ids.length, drawable, "every question the picks and the filter leave, but the removed one");
  assert(ids.includes(pinned), "the pinned question is in it");
  assert(!ids.includes(removed), "the removed one is not");
  eq(test.recipe.scope.years, [2024], "the recipe keeps the filter");
  eq([...test.recipe.scope.nodes].sort(), [world.ids.nodes.Analogy, world.ids.nodes.Percentage].sort(), "and the two topics");
  eq(test.recipe.removed, [removed], "and the removal (never the pin)");

  const first = test.sections[0].question_ids;
  const second = test.sections[1].question_ids;
  await qOf(1, drawable);
  answerWith(1, world.keyOf(first[0]));
  await finishSectionFromPalette("section 1");
  await qOf(first.length + 1, drawable);
  eq((await attemptRow(attemptId)).section_index, 1, "the server's clock is in section 2");
  answerWith(first.length + 1, world.wrongAnswerFor(second[0]));
  await submitFromPalette("the wizard's test");
  await resultShows(attemptId, [1, 1, drawable - 2], "the wizard's test");
  Object.assign(day, { wizardTest: testId, wizardAttempt: attemptId, wizardN: drawable, wizardSections: test.sections });
});

// ─── [5] Share ──────────────────────────────────────────────────────────────
await leg("[5] Share on the result: Copy link hands out the test's live link", async () => {
  ui.click(within(fixedBar(), "Share"));
  const copy = await ui.waitFor(() => ui.queryByRole("button", { name: "Copy link" }), { label: "the share popover" });
  ui.click(copy);
  await ui.waitFor(() => ui.clipboard.length > 0, { label: "copied" });
  const link = ui.clipboard.at(-1);
  const { share_code: code } = await testRow(day.wizardTest);
  assert(code, "the test now has a share code");
  eq(link, `http://localhost${ctRoutes.share(code)}`, "the link is the test's own");
  Object.assign(day, { link, code });
  ui.unmount();
  ui = null;
});

// ─── [6] studentB takes it ──────────────────────────────────────────────────
await leg("[6] studentB opens the link, adds it, takes it: one right, a section finished, Submit, the result", async () => {
  ui = mountScreen(bundle, { supabase: B, url: new URL(day.link).pathname, routes: ROUTES, width: 360 });
  await ui.waitFor(() => ui.text().includes("Asha shared a test with you"), { label: "the landing", timeout: 10000 });
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Add to my tests & start" }), { label: "Add to my tests & start" }));
  const { testId, attemptId } = await onRunner();
  const copy = await testRow(testId);
  eq([copy.user_id, copy.shared_from, copy.shared_by], [B_ID, day.wizardTest, "Asha"], "B's own copy of A's test");
  eq(copy.sections.map((s) => s.question_ids), day.wizardSections.map((s) => s.question_ids), "the same questions");
  const first = copy.sections[0].question_ids;
  await qOf(1, day.wizardN);
  answerWith(1, world.keyOf(first[0]));
  await finishSectionFromPalette("B's section 1");
  await qOf(first.length + 1, day.wizardN);
  await submitFromPalette("B's copy");
  await resultShows(attemptId, [1, 0, day.wizardN - 1], "B's copy");
  Object.assign(day, { copyTest: testId, copyAttempt: attemptId });
  ui.unmount();
  ui = null;
});

// ─── [7] What the database holds ────────────────────────────────────────────
await leg("[7] the database holds exactly the day: tests, sittings, numbers, quota; the mock tables untouched; B reads nothing of A's", async () => {
  const tests = await world.sql("select id, user_id, question_count, mode, timing, from_attempt, shared_from from public.custom_tests order by created_at");
  eq(tests.map((t) => [t.id, t.user_id]), [
    [day.quickTest, A_ID],
    [day.mistakesTest, A_ID],
    [day.wizardTest, A_ID],
    [day.copyTest, B_ID],
  ], "three tests for A, one copy for B, nothing else");

  const sittings = await world.sql(
    "select id, test_id, user_id, attempt_no, filed_by, submitted_at is not null as done, correct, wrong, skipped, total, unavailable from public.custom_test_attempts order by started_at",
  );
  eq(
    sittings.map((s) => [s.id, s.test_id, s.user_id, s.attempt_no, s.filed_by, s.done, s.correct, s.wrong, s.skipped, s.total, s.unavailable]),
    [
      [day.quickAttempt, day.quickTest, A_ID, 1, "student", true, 3, 2, day.quickN - 5, day.quickN, 0],
      [day.mistakesAttempt, day.mistakesTest, A_ID, 1, "student", true, 1, 1, 0, 2, 0],
      [day.wizardAttempt, day.wizardTest, A_ID, 1, "student", true, 1, 1, day.wizardN - 2, day.wizardN, 0],
      [day.copyAttempt, day.copyTest, B_ID, 1, "student", true, 1, 0, day.wizardN - 1, day.wizardN, 0],
    ],
    "one graded sitting per test, with the numbers the result pages showed",
  );

  const quota = await world.sql("select user_id, created from public.custom_test_quota order by user_id");
  eq(quotaBefore.length, 0, "no quota before the day");
  eq(quota.map((q) => [q.user_id, q.created]), [[A_ID, 3]], "A built three today; B's copy is not counted");

  eq(JSON.stringify(await mockTables()), mockBefore, "attempts and responses (the mock tables) are exactly as before the day");

  // B, through every function and both tables, sees only B's own.
  const list = (await B.rpc("custom_test_list")).data;
  eq(list.tests.map((t) => t.id), [day.copyTest], "B's list holds only B's copy");
  for (const [fn, args] of [
    ["custom_test_get", { p_test_id: day.wizardTest }],
    ["custom_test_start", { p_test_id: day.quickTest, p_attempt_id: null }],
    ["custom_test_result", { p_attempt_id: day.quickAttempt }],
    ["custom_test_result", { p_attempt_id: day.wizardAttempt }],
    ["custom_test_share", { p_test_id: day.quickTest, p_enable: true }],
  ]) {
    const { data, error } = await B.rpc(fn, args);
    assert(!error && data?.ok === false && data.reason === "not_found", `${fn} on A's: ${JSON.stringify(error ?? data)}`);
  }
  // Delete answers with how many of the caller's OWN tests went (contract 3.2): none.
  eq((await B.rpc("custom_test_delete", { p_test_id: day.mistakesTest })).data, { ok: true, deleted: 0 }, "custom_test_delete on A's deletes nothing");
  eq((await B.rpc("custom_test_delete_many", { p_test_ids: [day.quickTest, day.wizardTest] })).data, { ok: true, deleted: 0 }, "nor does delete_many");
  const { data: rows } = await B.from("custom_tests").select("id, user_id");
  eq((rows ?? []).map((r) => r.id), [day.copyTest], "custom_tests, read as B, under RLS");
  const { data: sits } = await B.from("custom_test_attempts").select("id, user_id");
  eq((sits ?? []).map((r) => r.id), [day.copyAttempt], "custom_test_attempts, read as B, under RLS");
  eq((await testRow(day.mistakesTest))?.id, day.mistakesTest, "and B's attempt to delete A's test changed nothing");
  const copy = await testRow(day.copyTest);
  eq([copy.recipe.from_test ?? null, copy.recipe.from_attempt ?? null], [null, null], "B's copy carries nothing of A's own tests or sittings");
});

// ─── [8] Sections shaped by hand, from the tree to the result ───────────────
await leg("[8] sections shaped by hand: three subjects, two merged by Move, a topic of the third to a new section, moved up, a timer each; finish sections 1 and 2, Submit in 3, By section in the student's order", async () => {
  const ENGLISH = "English Language and Comprehension";
  ui = mountScreen(bundle, { supabase: A, url: ctRoutes.hub(), routes: ROUTES, width: 360 });
  ui.click(await ui.waitFor(() => linkNamed("Build a test"), { label: "the hub's Build a test", timeout: 10000 }));
  await ui.waitFor(() => heading() === "Which exam are you preparing for?", { label: "the exam step", timeout: 10000 });
  if (receipt() === "Tick an exam to begin") {
    ui.click(ui.getByRole("button", { name: /^SSC[\d,]+\s*Q questions$/ }));
    ui.click(await ui.waitFor(() => ui.queryByRole("checkbox", { name: /^SSC MTS/ }), { label: "the SSC exams" }));
  }
  ui.click(await waitPrimary("Choose topics →", "the exam step"));
  await ui.waitFor(() => heading() === "What do you want to practise?" && item(ENGLISH), { label: "the tree", timeout: 10000 });
  // A filter from earlier in the day would narrow this test: none is on.
  assert(!/Filters · /.test(ui.text()), `no filter carried over: ${ui.text().match(/Filters · [^ ]+/)?.[0]}`);
  // One tick at a time, as fingers do: each waits for the receipt to show it.
  for (const name of [MATHS, REASONING, ENGLISH]) {
    const before = receipt();
    ui.click(tickZone(item(name)));
    await ui.waitFor(() => receipt() !== before, { label: `${name} ticked` });
  }
  const picked = [MATHS, REASONING, ENGLISH].reduce((t, name) => t + nOf(mtsTree, name, 2), 0);
  await ui.waitFor(() => receipt().endsWith(` · ${qs(picked)}`), { label: `the receipt counts the three subjects: ${picked} (is "${receipt()}")` });
  // Two steps: Topics, then Your test. No screen in between.
  ui.click(await waitPrimary("Continue →", "three subjects"));
  await ui.waitFor(() => heading() === "Your test is ready", { label: "Your test", timeout: 10000 });
  assert(ui.text().includes("Step 2 of 2"), "Your test is step 2 of 2");

  // The editor, read as the student reads it.
  const cards = () => [...ui.document.querySelectorAll('ol[aria-label="Sections"] > li[data-card]')];
  const cardNames = () => cards().map((c) => c.querySelector("h3 button")?.textContent.trim() ?? null);
  const counts = () => ui.getAllByRole("spinbutton").filter((x) => /^Questions in Section/.test(x.getAttribute("aria-label"))).map((x) => Number(x.value));
  const surfaceOpen = () => !!ui.document.querySelector("[data-move-to]");
  const moveTo = async (name, choice) => {
    ui.click(ui.getByRole("button", { name: `Move ${name}` }));
    await ui.waitFor(() => surfaceOpen() && ui.allText().includes(`Move ${name} to`), { label: `"Move ${name} to"` });
    const c = [...ui.document.querySelectorAll("[data-move-to]")].find((x) => (choice instanceof RegExp ? choice.test(x.textContent.trim()) : x.textContent.trim() === choice));
    assert(c, `no "${choice}" among ${[...ui.document.querySelectorAll("[data-move-to]")].map((x) => x.textContent.trim())}`);
    // A finger's deliberate tap, after the drawer's tap guard (R3: its first 400 ms ignore a pointer).
    // 700, not 450: the guard counts from the first frame after the drawer is in the page, and on a
    // busy machine that frame comes late (this step timed out once with 50 ms to spare).
    await ui.sleep(700);
    ui.click(c);
    await ui.waitFor(() => !surfaceOpen(), { label: "the Move surface closed" });
  };
  const open = (card, words) => {
    const b = [...card.querySelectorAll("button")].find((x) => x.textContent.trim() === words);
    assert(b, `"${words}" in ${card.textContent.slice(0, 120)}`);
    ui.click(b);
  };

  await openMoreOptions();
  ui.click(await ui.waitFor(() => (ui.queryByRole("switch") && !ui.getByRole("switch").disabled ? ui.getByRole("switch") : null), { label: "the sections switch" }));
  await ui.waitFor(() => cards().length === 3, { label: "one section per subject" });
  eq(cardNames(), [ENGLISH, MATHS, REASONING], "the app's division first, in the tree's order");
  const n = counts().reduce((t, c) => t + c, 0);
  // Merge: Reasoning into Maths.
  await moveTo(REASONING, `Section 2 · ${MATHS}`);
  await ui.waitFor(() => cards().length === 2, { label: "Maths and Reasoning merged" });
  eq(cardNames(), [ENGLISH, "Maths + Reasoning"], "the merged section's name follows what it holds");
  // One topic of the third into a new section: English → Vocabulary → Synonyms.
  open(cards()[0], "Show 2 chapters");
  await ui.waitFor(() => ui.queryByRole("button", { name: "Move Vocabulary" }), { label: "English's chapters" });
  open(cards()[0], "Show 2 topics");
  await ui.waitFor(() => ui.queryByRole("button", { name: "Move Synonyms" }), { label: "Vocabulary's topics" });
  await moveTo("Synonyms", "A new section");
  await ui.waitFor(() => cards().length === 3, { label: "Synonyms on its own" });
  // English only gave Synonyms away: it keeps its name (UX 12 rule 11); the new section is named after what it holds.
  eq(cardNames(), [ENGLISH, "Maths + Reasoning", "Synonyms"]);
  // Move the new section up.
  ui.click(ui.getByRole("button", { name: "More for Section 3" }));
  ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Move section up" }), { label: "the card's menu" }));
  await ui.waitFor(() => cardNames().join() === `${ENGLISH},Synonyms,Maths + Reasoning`, { label: `Synonyms is Section 2 (${cardNames()})` });
  eq(counts().reduce((t, c) => t + c, 0), n, `every change kept the test at ${n} questions`);
  assert(ui.text().includes(`Total: ${qs(n)}`), "and the total says so");
  // A timer for each section.
  ui.click(ui.getByRole("radio", { name: "One for each section" }));
  await ui.waitFor(() => ui.getAllByRole("spinbutton").filter((s) => /^Minutes for Section/.test(s.getAttribute("aria-label"))).length === 3, { label: "a timer per section" });
  assert(ui.text().includes("Sections run in order. You can't go back to a finished section."), "the order line");
  const want = cardNames();
  const wantCounts = counts();
  ui.click(await waitPrimary("Start test", "Set up with the student's sections"));

  // The database: the sections as shaped, in that order, each drawn from what it holds.
  const { testId, attemptId } = await onRunner();
  const test = await testRow(testId);
  eq(test.timing, "sections", "a timer per section");
  eq(test.sections.map((s) => s.name), want, "the student's names, in the student's order");
  eq(test.sections.map((s) => s.question_ids.length), wantCounts, "each section's count as set");
  assert(test.sections.every((s) => s.seconds >= 60), `a clock each: ${test.sections.map((s) => s.seconds)}`);
  const byId = new Map(world.questions.map((q) => [q.id, q]));
  const holds = (i, ok) => test.sections[i].question_ids.every((id) => ok(byId.get(id)));
  assert(holds(0, (q) => ["Tenses", "Articles", "Prepositions", "Antonyms"].includes(q.topic)), "section 1: Grammar and Antonyms only");
  assert(holds(1, (q) => q.topic === "Synonyms"), "section 2: Synonyms only");
  assert(holds(2, (q) => q.subject === "maths" || q.subject === "reasoning"), "section 3: Maths and Reasoning only");
  const ids = test.sections.flatMap((s) => s.question_ids);
  eq(new Set(ids).size, ids.length, "no question twice");

  // The runner: the sections in that order, the first one's own clock running.
  await qOf(1, n);
  const nav = () => [...(ui.document.querySelector('nav[aria-label="Sections"]')?.querySelectorAll("button") ?? [])].map((b) => b.textContent.replace(/\s+/g, " ").trim());
  await ui.waitFor(() => nav().length === 3, { label: "the runner's section row" });
  // The row names each section by its short name ("English"), in the student's order.
  ["English", "Synonyms", "Maths + Reasoning"].forEach((short, i) => assert(nav()[i]?.replace(/ /g, "").startsWith(`${i + 1}${short.replace(/ /g, "")}0/`), `runner section ${i + 1} is ${short}: ${nav()}`));
  assert(/left/.test(ui.text()) && /in this section/.test(ui.text()), "the header's clock is this section's");
  answerWith(1, world.keyOf(test.sections[0].question_ids[0]));
  await finishSectionFromPalette("section 1 of the student's sections");
  await qOf(wantCounts[0] + 1, n);
  eq((await attemptRow(attemptId)).section_index, 1, "the server is in section 2");
  // Sections run in order: Submit is on the last one.
  await finishSectionFromPalette("section 2 of the student's sections");
  await qOf(wantCounts[0] + wantCounts[1] + 1, n);
  eq((await attemptRow(attemptId)).section_index, 2, "the server is in section 3");
  await submitFromPalette("the student's sections");
  await resultShows(attemptId, [1, 0, n - 1], "the student's sections");

  // By section: the student's sections, the student's order, the numbers the database holds.
  const by = [...ui.document.querySelectorAll("h2")].find((h) => h.textContent.trim() === "By section")?.closest("section");
  assert(by, "a By section list");
  const rows = [...by.querySelectorAll("li .sr-only")].map((s) => s.textContent.trim());
  eq(rows, [
    `${want[0]}: 1 correct, 0 wrong, ${wantCounts[0] - 1} skipped`,
    `${want[1]}: 0 correct, 0 wrong, ${wantCounts[1]} skipped`,
    `${want[2]}: 0 correct, 0 wrong, ${wantCounts[2]} skipped`,
  ], "By section");
  const sitting = await attemptRow(attemptId);
  eq([sitting.correct, sitting.wrong, sitting.skipped, sitting.total], [1, 0, n - 1, n], "the database agrees");

  // "New questions" on that result: the builder on Set up with the student's sections back — names, order, counts, a timer each.
  ui.click(await ui.waitFor(() => ui.getAllByRole("link").find((l) => l.textContent.startsWith("New questions")), { label: "New questions on the result" }));
  await ui.waitFor(() => heading() === "Your test is ready" && cards().length === 3, { label: "Set up with the sections", timeout: 10000 });
  eq(cardNames(), want, "the same sections, in the same order");
  eq(counts(), wantCounts, "with their counts");
  eq(ui.getByRole("radio", { name: "One for each section" }).checked, true, "and a timer each");
  // How many of the new test can be new (R4): the topics hold `total`, and the n it had are among them.
  const total = cards().reduce((t, c) => t + Number((c.textContent.match(/of ([0-9,]+)\savailable/) ?? [])[1]?.replace(/,/g, "") ?? NaN), 0);
  const fresh = total - n;
  const newLine =
    fresh >= n
      ? `We'll avoid the ${n} questions you have had before where we can.`
      : fresh <= 0
        ? `None of these ${n} will be new — your topics hold ${total}.`
        : `Only ${fresh} of these ${n} will be new — your topics hold ${total}.`;
  await ui.waitFor(() => ui.text().includes(newLine), { label: `Set up says: ${newLine}` });
  ui.unmount();
  ui = null;
});

await world.close();
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
