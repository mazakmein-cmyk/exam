/**
 * custom-tests-hub.test.mjs — the custom-test hub (/custom-tests) and the way
 * into it from the Exam Library, against the REAL SQL.
 *
 *   [1]  first visit, several exams: one heading, one line and the bank's
 *        numbers as a quiet fact (no badge, no boxed card, no numbered steps to
 *        read first); Build a test asks "which exam?" once — an exam already
 *        said (the chip, or the one remembered) goes straight to its topics;
 *        Quick 10 and the subject rows are the tree's and link to the builder
 *        on Set up; the block's order is heading → the fact → Build a test →
 *        Create custom test with AI (only when the "ask" part says so; its
 *        states and history are ct-ask-hub's) → ready-made tests
 *   [2]  one exam: "{q} questions from {p} SSC MTS papers", "READY-MADE TESTS ·
 *        SSC MTS", Build a test goes straight to choose
 *   [3]  a saved, untaken test: its card, "My custom tests · 1", Start opens a
 *        sitting (the database then holds it)
 *   [4]  an open timed sitting: Continue with the answered count and the time left
 *   [5]  a submitted sitting with wrong answers: Your mistakes ABOVE the start
 *        block, the card's two buttons, "New questions, same recipe" and the
 *        card itself go where they should
 *   [6]  the daily limit: Build, Start fast and "same recipe" off under the
 *        line; "Same questions again" still on
 *   [7]  sharing off: no Share in the card's menu
 *   [8]  all papers removed: "No questions left", New questions, Delete
 *   [9]  loading (the skeleton, the slow line after 8 s) and a failed read
 *        (the error line, Try again)
 *   [10] guest: numbers, "Log in to build a test", Quick 10 → login, no
 *        subject rows, and nothing asked of the database but the bank
 *   [11] creator: the student-accounts screen
 *   [12] switched off: the paused screen
 *   [13] migration not pasted (settings row deleted): replaced to /marketplace
 *   [14] the library's tab row: the third tab with the gate on, today's two
 *        tabs with it absent, Custom → the hub, ?tab=live opens the live tab
 *
 * Harness: helpers/customTestsWorld.mjs (the real migrations in PGlite, a
 * seeded bank, a supabase-js shaped client per user) and
 * helpers/customTestsScreen.mjs (the real sources bundled with esbuild,
 * mounted in jsdom). Prints SKIP and exits 0 without PGlite, jsdom or esbuild.
 * Run: node src/__tests__/custom-tests-hub.test.mjs
 */

import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld } from "./helpers/customTestsWorld.mjs";

let bundle;
try {
  bundle = await bundleScreens({
    name: "hub",
    entries: { Hub: "src/pages/CustomTests.tsx", Library: "src/pages/Marketplace.tsx" },
  });
} catch (e) {
  console.log(`\n  ❌ the hub did not bundle: ${e?.message ?? e}`);
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log("\n  ⏭  SKIP — this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  process.exit(0);
}

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
let ui = null;
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 30 s")), 30000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
  } finally {
    clearTimeout(timer);
    ui?.unmount();
    ui = null;
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

const { ctRoutes } = bundle;

// customTestsScreen's accessibleName reaches for CSS.escape on any element
// with an id (Radix gives triggers and items one); jsdom has no CSS global.
globalThis.CSS ??= { escape: (v) => String(v).replace(/[^\w-]/g, (c) => `\\${c}`) };

/**
 * The library page also files abandoned mock attempts on mount, through query
 * chains (.not, …) the world's from() does not implement. Not this suite's
 * business: a method it lacks returns the same chain, which still resolves.
 */
function tolerant(builder) {
  return new Proxy(builder, {
    get(target, key) {
      if (typeof key === "symbol") return target[key];
      if (!(key in target)) return () => tolerant(target);
      const value = target[key];
      if (typeof value !== "function") return value;
      return (...args) => {
        const out = value.apply(target, args);
        return out === target ? tolerant(target) : out;
      };
    },
  });
}
function libraryClient(user) {
  const client = world.supabase(user);
  const from = client.from.bind(client);
  client.from = (table) => tolerant(from(table));
  return client;
}
const MTS = world.ids.categories.mts;
const fmt = (n) => n.toLocaleString("en-IN");
const HUB_ROUTES = { "/custom-tests": "Hub" };

function mountHub(user, opts = {}) {
  ui = mountScreen(bundle, { supabase: opts.client ?? world.supabase(user), url: opts.url ?? "/custom-tests", routes: opts.routes ?? HUB_ROUTES, width: opts.width ?? 360, storage: opts.storage });
  return ui;
}
const hrefOf = (el) => el.getAttribute("href");
/** Section 12's words a student must never meet on the hub (rule 3), and our old name for its shortcuts. */
const BANNED = /\b(recipe|pinned?|scope|bank|sitting|draw|facet|node|unassigned|attempts?)\b|start fast/i;
const banned = () => ui.text().match(BANNED)?.[0];
const linkNamed = (name) => ui.getAllByRole("link").find((a) => (name instanceof RegExp ? name.test(a.textContent) : a.textContent.includes(name)));
const before = (a, b) => !!(a.compareDocumentPosition(b) & 4); // b follows a
const ready = () => ui.waitFor(() => ui.text().includes("Start a new test"), { label: "the start block", timeout: 8000 });
/** The AI button's words (src/lib/customTests/ask/copy.ts buttonLabel, buttonHint). */
const AI_BUTTON = "Create custom test with AI";
const AI_HINT = "Type what you want. The AI finds questions from papers already on MockSetu.";
/** What the old start block made a student read before the button; none of it comes back. */
const OLD_START = ["Practise exactly what you need", "BUILD YOUR OWN", "Build your own", "Choose what to practise", "See the questions", "Set it up and start"];

// The settings row as the migration left it, to put back after [13] and [14].
const [settingsRow] = await world.sql("select value from public.app_settings where key = 'custom_tests'");
assert(settingsRow, "the migration inserts the custom_tests settings row");

console.log("\n[1] first visit, several exams");
await step("the start block: one heading, one line, the bank's numbers, the button; Build a test → the exam step; nothing to read first", async () => {
  mountHub("studentA");
  await ready();
  const q = Object.values(world.counts.categories).reduce((t, n) => t + n, 0);
  const bank = await world.call("studentA", "custom_test_bank", {});
  const cats = bank.groups.flatMap((g) => g.categories);
  const p = cats.reduce((t, c) => t + c.papers, 0);
  eq(cats.length, 3, "the seeded bank has three exams");
  const fact = `${fmt(q)} questions from ${p} papers in 3 exams`;
  const factLine = ui.document.querySelector("[data-hub-fact]");
  eq(factLine?.textContent.replace(/\s+/g, " ").trim(), fact, "the fact line reads the bank's numbers");
  eq(factLine.tagName, "P", "a line to read, not a card to look at");
  const heading = ui.getByRole("heading", { name: "Start a new test" });
  eq(heading.id, "ct-hub-heading", "the block is named by its heading");
  assert(ui.text().includes("Pick the topics, how many questions and how long."), "the one line that says what building is");
  const build = linkNamed("Build a test");
  eq(hrefOf(build), ctRoutes.builder({ step: "exam", category: MTS }), "Build a test link: several exams and none said yet, so the exam is asked");
  // Top to bottom: heading, the fact, the button, then the ready-made tests.
  await ui.waitFor(() => linkNamed("Quick 10"), { label: "Quick 10" });
  assert(before(heading, factLine) && before(factLine, build) && before(build, linkNamed("Quick 10")), "heading → fact → Build a test → ready-made tests");
  for (const s of OLD_START) assert(!ui.text().includes(s), `nothing to read before the button: "${s}"`);
  assert(!/[①②③]/.test(ui.text()), "no numbered steps");
  assert(ui.text().includes("No ranks, no marks — just right and wrong."), "the closing line");
  assert(!ui.text().includes("My custom tests"), "no list on a first visit");
  // The world's "ask" part is off: no second button, and nothing under Build a test but the ready-made tests.
  assert(!ui.queryByRole("button", { name: AI_BUTTON }), "the ask part off: no Create custom test with AI");
});

await step("the order with the AI button on: heading → fact → Build a test → Create custom test with AI → ready-made tests", async () => {
  await world.setAsk({ mode: "on" });
  try {
    mountHub("studentA");
    await ready();
    const ask = await ui.waitFor(() => ui.queryByRole("button", { name: AI_BUTTON }), { label: "the AI button", timeout: 8000 });
    await ui.waitFor(() => linkNamed("Quick 10"), { label: "Quick 10" });
    const heading = ui.getByRole("heading", { name: "Start a new test" });
    const factLine = ui.document.querySelector("[data-hub-fact]");
    const build = linkNamed("Build a test");
    const hint = ui.getByText(AI_HINT);
    assert(before(heading, factLine) && before(factLine, build) && before(build, ask) && before(ask, hint) && before(hint, linkNamed("Quick 10")), "heading → fact → Build a test → Create custom test with AI (its line under it) → ready-made tests");
    // The same column as Build a test (the 5/12 one from 1024 px), not the ready-made tests' column.
    const column = (el) => el.closest(".lg\\:col-span-5");
    assert(column(ask) && column(ask) === column(build), "beside Build a test, in its column");
    for (const s of OLD_START) assert(!ui.text().includes(s), `still nothing to read first: "${s}"`);
  } finally {
    await world.setAsk({ mode: "off" });
  }
});

await step("Ready-made tests: the exam chip, Quick 10 and the tree's subject rows, linking to Set up, each saying the test it opens", async () => {
  mountHub("studentA");
  await ready();
  await ui.waitFor(() => linkNamed("Quick 10"), { label: "Quick 10" });
  // Section 12: the shortcuts read as ready-made tests, in the student's words, not "Start fast".
  assert(ui.text().includes("READY-MADE TESTS IN"), "several exams: READY-MADE TESTS IN");
  ui.getByRole("button", { name: /Exam: SSC MTS/ });
  eq(hrefOf(linkNamed("Quick 10")), ctRoutes.builder({ step: "setup", quick: "quick10", category: MTS }), "Quick 10 link");
  assert(ui.text().includes("10 mixed questions · see each answer as you go"), "Quick 10's line");
  assert(!banned(), `no word of ours on a first visit: "${banned()}"`);
  const bankRead = await world.call("studentA", "custom_test_bank", {});
  const mtsCat = bankRead.groups.flatMap((g) => g.categories).find((c) => c.key === MTS);
  const pace = Number(mtsCat?.seconds_per_question) > 0 ? Number(mtsCat.seconds_per_question) : 60;

  const tree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
  const subjects = tree.nodes.filter((n) => n.level === 2 && n.n >= 10).slice(0, 4);
  assert(subjects.length === 4, `the seeded MTS tree has four subjects of 10+ (got ${subjects.length})`);
  await ui.waitFor(() => linkNamed(subjects[0].name), { label: "subject rows" });
  for (const s of subjects) {
    const link = linkNamed(s.name);
    assert(link, `a row for ${s.name}`);
    eq(hrefOf(link), ctRoutes.builder({ step: "setup", quick: `subject:${s.key}`, category: MTS }), `${s.name} link`);
    // Section 12 rule 5: the row says the test it opens (25 questions, or all of a
    // smaller subject, at the exam's pace), not the subject's count in the bank:
    // "29 questions" over a row that builds 25 counted the wrong thing. Units held.
    const n = Math.min(25, s.n);
    const minutes = Math.max(1, Math.ceil((n * pace) / 60));
    assert(link.textContent.includes(`${fmt(n)}\u00a0questions · ${fmt(minutes)}\u00a0min`), `${s.name} says the test it opens (${n} questions, ${minutes} min): "${link.textContent}"`);
    if (s.n > 25) assert(!link.textContent.includes(`${fmt(s.n)}\u00a0questions`), `${s.name}: not the bank's ${s.n}`);
  }
  // Tree order, never sorted.
  const rows = subjects.map((s) => linkNamed(s.name));
  for (let i = 1; i < rows.length; i++) assert(before(rows[i - 1], rows[i]), "rows in the tree's order");
  assert(!ui.text().includes("subjects"), "four subjects: no 'All n subjects' row");

  ui.click(linkNamed("Quick 10"));
  await ui.waitFor(() => ui.location() === ctRoutes.builder({ step: "setup", quick: "quick10", category: MTS }), { label: "Quick 10 navigates" });
});

await step("a remembered exam (ct-hub-cat) drives the chip and the rows", async () => {
  mountHub("studentA", { storage: { "ct-hub-cat": world.ids.categories.cgl } });
  await ready();
  await ui.waitFor(() => ui.queryByRole("button", { name: /Exam: SSC CGL/ }), { label: "CGL chip" });
  eq(hrefOf(linkNamed("Quick 10")), ctRoutes.builder({ step: "setup", quick: "quick10", category: world.ids.categories.cgl }), "Quick 10 for CGL");
  // "Which exam?" is asked once: this student has said, so Build goes straight to that exam's topics.
  eq(hrefOf(linkNamed("Build a test")), ctRoutes.builder({ step: "choose", category: world.ids.categories.cgl }), "Build goes straight to the remembered exam's topics");
});

await step("an exam that is no longer in the bank is not 'already said': Build asks again", async () => {
  mountHub("studentA", { storage: { "ct-hub-cat": "an-exam-that-was-removed" } });
  await ready();
  await ui.waitFor(() => ui.queryByRole("button", { name: /Exam: SSC MTS/ }), { label: "the default exam's chip" });
  eq(hrefOf(linkNamed("Build a test")), ctRoutes.builder({ step: "exam", category: MTS }), "Build asks which exam");
});

await step("the exam said in the chip is remembered, and Build then skips the exam step", async () => {
  mountHub("studentA", { width: 1280 });
  await ready();
  const chip = await ui.waitFor(() => ui.queryByRole("button", { name: /Exam: SSC MTS/ }), { label: "the chip" });
  eq(hrefOf(linkNamed("Build a test")), ctRoutes.builder({ step: "exam", category: MTS }), "before: the exam is asked");
  ui.click(chip);
  const dialog = await ui.waitFor(() => ui.document.querySelector('[role="dialog"]'), { label: "Which exam?" });
  assert(dialog.textContent.includes("Which exam?"), "the picker's title");
  const row = await ui.waitFor(() => [...dialog.querySelectorAll("label")].find((l) => l.textContent.trim().startsWith("SSC CGL")), { label: "the SSC CGL row" });
  ui.click(row);
  await ui.waitFor(() => ui.queryByRole("button", { name: /Exam: SSC CGL/ }), { label: "the chip follows" });
  eq(hrefOf(linkNamed("Build a test")), ctRoutes.builder({ step: "choose", category: world.ids.categories.cgl }), "after: straight to SSC CGL's topics");
  eq(ui.document.defaultView.localStorage.getItem("ct-hub-cat"), world.ids.categories.cgl, "and the next visit remembers it");
});

console.log("\n[2] one exam");
await step("one exam: its own fact line and label; Build a test → choose", async () => {
  await world.unpublish("cgl");
  await world.unpublish("bank");
  try {
    mountHub("studentA");
    await ready();
    const mtsPapers = 3;
    const fact = `${fmt(world.counts.categories[MTS])} questions from ${mtsPapers} SSC MTS papers`;
    await ui.waitFor(() => ui.text().includes(fact), { label: fact });
    assert(ui.text().includes("READY-MADE TESTS · SSC MTS"), "READY-MADE TESTS · SSC MTS");
    assert(!ui.queryByRole("button", { name: /Exam:/ }), "no chip with one exam");
    eq(hrefOf(linkNamed("Build a test")), ctRoutes.builder({ step: "choose", category: MTS }), "Build a test link");
  } finally {
    await world.publish("cgl");
    await world.publish("bank");
  }
});

console.log("\n[3]–[5] returning");
const t1 = await world.call("studentA", "custom_test_create", {
  p_test: world.createInput({ count: 5, name: "SSC MTS · Hub check · 5 Q", timing: { kind: "total", seconds: 300 } }),
});
assert(t1.ok, `create: ${JSON.stringify(t1)}`);

await step("a saved test: its card, the count, the same start block as a first visit; Start opens a sitting", async () => {
  mountHub("studentA");
  await ready();
  await ui.waitFor(() => ui.text().includes("My custom tests · 1"), { label: "My custom tests · 1" });
  assert(ui.text().includes("SSC MTS · Hub check · 5 Q"), "the card's name");
  // The test page's own words (section 12 rule 2): "Exam mode", "Start test".
  assert(ui.text().includes("Exam mode · 5 min · Not taken"), `the meta line; page: ${ui.text()}`);
  assert(!banned(), `no word of ours with a saved test: "${banned()}"`);
  // The start block does not change between a first visit and a later one.
  assert(ui.text().includes("Pick the topics, how many questions and how long."), "the same one line");
  for (const s of OLD_START) assert(!ui.text().includes(s), `still nothing to read first: "${s}"`);
  const startBlock = ui.getByRole("heading", { name: "Start a new test" });
  const list = ui.getByRole("heading", { name: /My custom tests/ });
  assert(before(startBlock, list), "the list comes after the start block");

  ui.click(ui.getByRole("button", { name: "Start test" }));
  await ui.waitFor(() => /^\/custom-tests\/[0-9a-f-]+\/attempt\/[0-9a-f-]+$/.test(ui.location() ?? ""), { label: "the runner route", timeout: 8000 });
  const attemptId = ui.location().split("/").pop();
  const rows = await world.sql("select test_id, submitted_at from public.custom_test_attempts where id = $1", [attemptId]);
  eq(rows.length, 1, "the sitting exists");
  eq(rows[0].test_id, t1.id, "for that test");
  eq(rows[0].submitted_at, null, "and is open");
});

// (final review) The site's top bar is fixed and 60 px tall (Navbar h-[60px]). A jump to "My custom tests" (the
// limit line's button, and the AI window's "Open My tests") left the heading 24 px from the top, under the bar:
// the student saw cards with no heading and no focus ring. The heading's scroll margin must clear the bar.
await step("'My custom tests' lands below the site's fixed top bar: the heading's scroll margin clears the bar", async () => {
  const { readFileSync } = await import("node:fs");
  const bar = /fixed top-0[\s\S]*?\bh-\[(\d+)px\]/.exec(readFileSync("src/components/Navbar.tsx", "utf8").replace(/\r\n/g, "\n"));
  assert(bar, "the Navbar is fixed with a set height");
  mountHub("studentA");
  await ready();
  const heading = await ui.waitFor(() => ui.document.getElementById("ct-my-tests"), { label: "My custom tests" });
  const mt = (heading.getAttribute("class") ?? "").split(/\s+/).map((c) => /^scroll-mt-(\d+)$/.exec(c)).find(Boolean);
  assert(mt, `a scroll margin on the heading: ${heading.getAttribute("class")}`);
  assert(Number(mt[1]) * 4 >= Number(bar[1]) + 16, `scroll-mt-${mt[1]} = ${Number(mt[1]) * 4} px: the heading lands under the ${bar[1]} px top bar`);
});

await step("an open timed sitting: Continue with how far it got and the time left", async () => {
  mountHub("studentA");
  await ready();
  await ui.waitFor(() => ui.text().includes("CONTINUE"), { label: "CONTINUE" });
  // The time left is the card's own line (its strongest), how far it got the quieter one under it.
  assert(ui.getByText(/^0 of 5 answered$/), "the progress line");
  const clock = () => ui.getByText(/^[45]:\d\d left$/).textContent;
  const first = clock();
  await ui.waitFor(() => clock() !== first, { label: "the clock ticks", timeout: 3000 });
  assert(before(ui.getByText(/^[45]:\d\d left$/), ui.getByText(/^0 of 5 answered$/)), "time left comes before the progress");
  assert(ui.getByRole("button", { name: "Resume" }), "Resume");
  const cont = ui.getByText("CONTINUE");
  assert(before(cont, ui.getByRole("heading", { name: "Start a new test" })), "Continue sits above the start block");
});

await step("Continue on a phone whose clock is 5 minutes behind the server's: the time left is the server's", async () => {
  // Every time the server hands back, at any depth, reads 5 minutes later than the phone's clock.
  const client = world.supabase("studentA");
  const real = client.rpc;
  const move = (v) => new Date(Date.parse(v) + 5 * 60000).toISOString();
  const fix = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(fix);
    for (const [k, v] of Object.entries(o)) {
      if (["server_now", "deadline_at", "section_deadline_at"].includes(k) && typeof v === "string") o[k] = move(v);
      else fix(v);
    }
  };
  client.rpc = async (fn, args) => {
    const result = await real.call(client, fn, args);
    fix(result.data);
    return result;
  };
  mountHub("studentA", { client });
  await ready();
  await ui.waitFor(() => ui.text().includes("CONTINUE"), { label: "CONTINUE" });
  // The phone's clock alone would say 9 or 10 minutes.
  const line = ui.queryByText(/^\d+:\d\d left$/)?.textContent.trim();
  assert(line && /^[45]:\d\d left$/.test(line), `the server's time left: "${line}"`);
});

await step("a submitted sitting with wrong answers: Your mistakes above the start block; the card's buttons", async () => {
  const start = await world.call("studentA", "custom_test_start", { p_test_id: t1.id });
  const qs = start.sections.flatMap((s) => s.questions);
  const patch = { [qs[0].id]: { a: world.wrongAnswerFor(qs[0].id) }, [qs[1].id]: { a: world.wrongAnswerFor(qs[1].id) }, [qs[2].id]: { a: world.keyOf(qs[2].id) } };
  const sub = await world.call("studentA", "custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: patch });
  eq([sub.result.correct, sub.result.wrong], [1, 2], "graded by the database");

  mountHub("studentA");
  await ready();
  await ui.waitFor(() => ui.text().includes("YOUR MISTAKES"), { label: "YOUR MISTAKES" });
  assert(ui.text().includes("2 wrong in SSC MTS · Hub check · 5 Q ("), "the mistakes line");
  const practise = ui.getByRole("button", { name: "Practise my 2 wrong" });
  assert(before(practise, ui.getByRole("heading", { name: "Start a new test" })), "Your mistakes sits above the start block");
  assert(!ui.text().includes("CONTINUE"), "no open sitting, no Continue");
  // One sentence with its unit, not three bare numbers behind marks (section 12 rule 5).
  assert(/Last try: 1 of 5[ \u00a0]correct · (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}/.test(ui.text()) && ui.text().includes("taken once"), `the card's last line: ${ui.text()}`);
  assert(!banned(), `no word of ours once taken: "${banned()}"`);
  ui.getByRole("button", { name: "Same questions again" });
  ui.click(ui.getByRole("button", { name: "New questions" }));
  await ui.waitFor(() => ui.location() === ctRoutes.builder({ step: "setup", from: t1.id }), { label: "New questions → builder" });
});

// (fix round 8, W-9) The shared Button's base is whitespace-nowrap and the card's button had a fixed h-11: with
// larger system text its label could not wrap, and a returning student's whole hub was laid out wider than the
// phone (344 px at 320 px with 150 % text, 457 px at 360 px with 200 %). jsdom has no layout: the classes the
// button really renders with are pinned here, the widths on the hub-returning-320-150 / -360-200 shots.
await step("larger text: a returning student's 'Practise my N wrong' wraps inside the screen; at normal size one line of at least 44 px", async () => {
  mountHub("studentA");
  await ready();
  await ui.waitFor(() => ui.queryByRole("button", { name: "Practise my 2 wrong" }), { label: "Practise my 2 wrong" });
  const cls = (ui.getByRole("button", { name: "Practise my 2 wrong" }).getAttribute("class") ?? "").split(/\s+/);
  for (const c of ["whitespace-normal", "h-auto", "min-h-11", "text-center"]) assert(cls.includes(c), `"Practise my 2 wrong" has ${c}: ${cls.join(" ")}`);
  for (const c of ["whitespace-nowrap", "h-11", "h-10"]) assert(!cls.includes(c), `"Practise my 2 wrong" has no ${c}: ${cls.join(" ")}`);
});

// (fix round 8, W-10) Resume had h-11 px-5 on the shared Button (gap-2, an icon of 1rem): its side padding, gap and
// arrow grew with the text, and at 360 px with 200 % text it was 237 px in a 198 px card, past the card's left edge.
// The padding and the gap now stop at their normal 20 px and 8 px, and the button keeps to its card (wrapping the
// arrow under the word only when the spinner also stands in it). jsdom has no layout: the classes are pinned here,
// the rectangle on the hub-returning-360-200-resume shot.
await step("larger text: Resume stays inside its Continue card; at normal size one line of at least 44 px", async () => {
  const [{ updated_at: was }] = await world.sql("select updated_at from public.custom_tests where id = $1", [t1.id]);
  const start = await world.call("studentA", "custom_test_start", { p_test_id: t1.id });
  try {
    assert(start?.attempt?.id, `custom_test_start opened a sitting: ${JSON.stringify(start)}`);
    mountHub("studentA");
    await ready();
    await ui.waitFor(() => ui.queryByRole("button", { name: "Resume" }), { label: "Resume" });
    const cls = (ui.getByRole("button", { name: "Resume" }).getAttribute("class") ?? "").split(/\s+/);
    for (const c of ["max-w-full", "flex-wrap", "h-auto", "min-h-11", "px-[min(1.25rem,20px)]", "gap-[min(0.5rem,8px)]"]) assert(cls.includes(c), `Resume has ${c}: ${cls.join(" ")}`);
    for (const c of ["h-11", "px-5", "h-10", "px-4", "gap-2"]) assert(!cls.includes(c), `Resume has no ${c}: ${cls.join(" ")}`);
  } finally {
    // The cleanup never hides the step's own failure: with no sitting opened there is none to delete.
    if (start?.attempt?.id) await world.sql("delete from public.custom_test_attempts where id = $1", [start.attempt.id]);
    await world.sql("update public.custom_tests set updated_at = $2 where id = $1", [t1.id, was]);
  }
});

await step("tapping the card opens the test page", async () => {
  mountHub("studentA");
  await ready();
  await ui.waitFor(() => ui.queryByRole("button", { name: "SSC MTS · Hub check · 5 Q" }), { label: "the card" });
  ui.click(ui.getByRole("button", { name: "SSC MTS · Hub check · 5 Q" }));
  await ui.waitFor(() => ui.location() === ctRoutes.test(t1.id), { label: "→ the test page" });
});

console.log("\n[6]–[8] limits and gone papers");
await step("the daily limit: Build, the ready-made tests and New questions off under the line; Same questions again on", async () => {
  await world.setSettings({ max_tests_per_day: 1 });
  try {
    mountHub("studentA");
    await ready();
    // Singular at a limit of 1 (quick.ts dailyLimitLine now pluralises; this read "1 tests").
    const line = "You've built 1 test today, the daily limit. You can still take any saved test again. New tests open again at midnight.";
    await ui.waitFor(() => ui.text().includes(line), { label: "the daily-limit line" });
    const build = ui.getByRole("button", { name: "Build a test" });
    assert(build.disabled, "Build a test is disabled");
    assert(!linkNamed("Build a test"), "and is not a link");
    await ui.waitFor(() => ui.queryByRole("button", { name: /Quick 10/ }), { label: "Quick 10 row" });
    assert(ui.getByRole("button", { name: /Quick 10/ }).disabled, "Quick 10 is disabled");
    assert(!linkNamed("Quick 10"), "Quick 10 is not a link");
    assert(ui.getByRole("button", { name: "New questions" }).disabled, "New questions is disabled");
    assert(!ui.getByRole("button", { name: "Same questions again" }).disabled, "Same questions again still works");
  } finally {
    await world.setSettings({ max_tests_per_day: 20 });
  }
});

await step("sharing off: the card's menu has no Share", async () => {
  await world.setSettings({ sharing: false });
  try {
    mountHub("studentA");
    await ready();
    await ui.waitFor(() => ui.queryByRole("button", { name: /More actions for/ }), { label: "the ⋯ menu" });
    ui.click(ui.getByRole("button", { name: /More actions for/ }));
    await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Rename" }), { label: "the menu opens" });
    assert(!ui.queryByRole("menuitem", { name: "Share" }), "no Share while sharing is off");
  } finally {
    await world.setSettings({ sharing: true });
  }
  ui.unmount();
  mountHub("studentA");
  await ready();
  await ui.waitFor(() => ui.queryByRole("button", { name: /More actions for/ }), { label: "the ⋯ menu" });
  ui.click(ui.getByRole("button", { name: /More actions for/ }));
  await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Share" }), { label: "Share is back with sharing on" });
});

await step("a dialog opened from a card's ⋯ gives focus back to that ⋯ when it closes; Delete opens on Cancel (H18)", async () => {
  mountHub("studentA");
  await ready();
  const menu = await ui.waitFor(() => ui.queryByRole("button", { name: /More actions for/ }), { label: "the ⋯ menu" });
  const focused = () => ui.document.activeElement;
  for (const item of ["Rename", "Share", "Delete"]) {
    ui.click(menu);
    await ui.waitFor(() => ui.queryByRole("menuitem", { name: item }), { label: `${item} in the menu` });
    ui.click(ui.getByRole("menuitem", { name: item }));
    const dialog = await ui.waitFor(() => ui.document.querySelector("[role=dialog], [role=alertdialog]"), { label: `the ${item} dialog` });
    if (item === "Delete") {
      await ui.waitFor(() => focused()?.textContent.trim() === "Cancel", { label: `focus on Cancel (is ${focused()?.tagName} "${focused()?.textContent.trim().slice(0, 30)}")` });
    } else {
      await ui.waitFor(() => dialog.contains(focused()), { label: `focus inside the ${item} dialog` });
    }
    // Closed by keyboard on Cancel (or the dialog's Close).
    const buttons = [...dialog.querySelectorAll("button")];
    ui.keyClick(buttons.find((b) => b.textContent.trim() === "Cancel") ?? buttons.find((b) => b.getAttribute("aria-label") === "Close" || b.textContent.trim() === "Close"));
    await ui.waitFor(() => !ui.document.querySelector("[role=dialog], [role=alertdialog]"), { label: `the ${item} dialog closes` });
    await ui.waitFor(() => focused() === menu, { label: `after ${item}, focus back on ⋯ (is ${focused()?.tagName} "${focused()?.textContent.trim().slice(0, 30)}")` });
  }
  // jsdom closes Radix's menu before the dialog takes focus, so focus comes back here even without the fix; in Chrome the
  // dialog remembered the menu item (gone by then) and focus fell to the page body. The wiring that fixes it, by source:
  const { readFileSync: read } = await import("node:fs");
  const hub = read("src/components/customTests/hub/MyTests.tsx", "utf8");
  for (const d of ["RenameTestDialog", "DeleteTestDialog", "ShareTestDialog"]) {
    assert(new RegExp(`<${d} [^\n]*returnFocus={backToMenu}`).test(hub), `${d} gives focus back to the card's ⋯`);
  }
  const share = read("src/components/customTests/hub/ShareTestDialog.tsx", "utf8");
  assert(/onCloseAutoFocus={focusBack\(returnFocus\)}/.test(share), "the Share dialog uses it");
  // An 80-letter unbroken name widened the hub to 1374 px at 320 (H14): the list item and the Continue card may shrink.
  assert(/\bmin-w-0\b/.test(menu.closest("li").className), `the list item can shrink: ${menu.closest("li").className}`);
  const { readFileSync } = await import("node:fs");
  assert(/<section[\s\S]{0,200}?"flex min-w-0 flex-col/.test(readFileSync("src/components/customTests/hub/ContinueCard.tsx", "utf8")), "so can the Continue card");
});

await step("all papers removed: 'No questions left', New questions (one name for one action), Delete", async () => {
  for (const p of ["mts1", "mts2", "mts3"]) await world.unpublish(p);
  try {
    mountHub("studentA");
    await ready();
    await ui.waitFor(() => ui.text().includes("No questions left"), { label: "the badge" });
    ui.getByRole("button", { name: "Delete" });
    assert(!ui.text().includes("Build one like this"), "one name for one action");
    ui.click(ui.getByRole("button", { name: "New questions" }));
    await ui.waitFor(() => ui.location() === ctRoutes.builder({ step: "setup", from: t1.id }), { label: "New questions → builder" });
    assert(!ui.queryByRole("button", { name: "Same questions again" }), "no Same questions again");
  } finally {
    for (const p of ["mts1", "mts2", "mts3"]) await world.publish(p);
  }
});

console.log("\n[9] loading, slow, failed");
await step("loading is the hub skeleton; past 8 s the slow line; the page lands when the bank does", async () => {
  const client = world.supabase("studentA");
  const held = client.hold("custom_test_bank");
  mountHub("studentA", { client });
  await ui.waitFor(() => ui.document.querySelector('[role="status"][aria-busy="true"]'), { label: "the skeleton" });
  assert(!ui.document.querySelector(".animate-spin"), "no spinner while loading");
  assert(!ui.text().includes("Still loading"), "no apology before 8 s");
  await ui.waitFor(() => ui.text().includes("Still loading — your connection seems slow."), { label: "the slow line", timeout: 10000 });
  ui.getByRole("button", { name: "Try again" });
  held.release();
  await ready();
});

await step("a failed bank read: the unexpected-error line, and Try again recovers", async () => {
  const client = world.supabase("studentA");
  client.failNext("custom_test_bank", undefined, 2);
  mountHub("studentA", { client });
  await ui.waitFor(() => ui.text().includes("Something went wrong. Your choices are kept."), { label: "the error line", timeout: 8000 });
  ui.click(ui.getByRole("button", { name: "Try again" }));
  await ready();
});

console.log("\n[10]–[13] who and whether");
await step("guest: numbers, Log in to build a test, Quick 10 → login and back to Quick 10, no subject rows, only the bank asked", async () => {
  const client = world.supabase("guest");
  mountHub("guest", { client });
  await ready();
  await ui.waitFor(() => /\d+ questions from \d+ papers in 3 exams/.test(ui.text()), { label: "the fact card" });
  // The login round trip carries the tap's intent (review fix): it comes back to
  // the builder link the guest chose, not to the hub, where the same tap would
  // be needed a second time. (This step used to assert the hub as the return.)
  const loginTo = (path) => `/student-auth?returnTo=${encodeURIComponent(path)}`;
  eq(hrefOf(linkNamed("Log in to build a test")), loginTo(ctRoutes.builder({ step: "exam", category: MTS })), "Log in to build a test returns to the builder");
  eq(hrefOf(linkNamed("Quick 10")), loginTo(ctRoutes.builder({ step: "setup", quick: "quick10", category: MTS })), "Quick 10 returns to the Quick 10 link");
  ui.click(linkNamed("Quick 10"));
  await ui.waitFor(() => ui.route()?.pattern === "/student-auth", { label: "Quick 10 leads to login" });
  eq(new URLSearchParams(ui.location().split("?")[1]).get("returnTo"), ctRoutes.builder({ step: "setup", quick: "quick10", category: MTS }), "login is told where to come back to");
  assert(!linkNamed("Build a test"), "no Build a test for a guest");
  assert(!ui.text().includes("Numerical and Mathematical Ability"), "no subject rows");
  assert(!ui.text().includes("My custom tests"), "no list");
  const names = [...new Set(client.calls.map((c) => c.name))];
  eq(names, ["custom_test_bank"], "a guest's hub asks only the bank");
});

await step("creator: the student-accounts screen", async () => {
  mountHub("creator");
  await ui.waitFor(() => ui.text().includes("Custom tests are for student accounts."), { label: "creator message", timeout: 8000 });
  assert(ui.text().includes("Your creator account can't take tests."), "its second line");
  assert(!ui.text().includes("Build a test"), "no way in");
});

await step("switched off: the paused screen", async () => {
  await world.setSettings({ enabled: false });
  try {
    mountHub("studentA");
    await ui.waitFor(() => ui.text().includes("Custom tests are paused right now."), { label: "paused", timeout: 8000 });
    assert(ui.text().includes("Your saved tests and results are safe and will be back."), "the reassurance");
    eq(hrefOf(linkNamed("Back to the Exam Library")), "/marketplace", "the way back");
  } finally {
    await world.setSettings({ enabled: true });
  }
});

await step("migration not pasted (no settings row): replaced to the library, silently", async () => {
  await world.sql("delete from public.app_settings where key = 'custom_tests'");
  try {
    const client = world.supabase("studentA");
    mountHub("studentA", { client });
    await ui.waitFor(() => ui.route()?.pattern === "/marketplace", { label: "the library", timeout: 8000 });
    eq(ui.location(), "/marketplace", "replaced to /marketplace");
    eq(client.calls.length, 0, "no custom_test_* call was made");
  } finally {
    await world.sql("insert into public.app_settings (key, value) values ('custom_tests', $1::jsonb)", [JSON.stringify(settingsRow.value)]);
  }
});

console.log("\n[14] the library's tab row");
const LIB_ROUTES = { "/marketplace": "Library", "/custom-tests": "Hub" };
// The library tab row is the segmented box; its buttons carry both labels (< 400 px and ≥ 400 px).
const tabButton = (word) => ui.getAllByRole("button").find((b) => b.textContent.includes(word) && b.closest(".bg-muted\\/50"));

await step("gate on: the third tab shows; Custom → the hub", async () => {
  mountHub("studentA", { client: libraryClient("studentA"), url: "/marketplace", routes: LIB_ROUTES, width: 1280 });
  await ui.waitFor(() => tabButton("Mock Exams"), { label: "the library's tabs", timeout: 8000 });
  await ui.waitFor(() => tabButton("Custom"), { label: "the Custom tab" });
  eq(tabButton("Mock Exams").getAttribute("aria-current"), "page", "Mock is current");
  ui.click(tabButton("Custom"));
  await ui.waitFor(() => ui.location() === "/custom-tests", { label: "→ /custom-tests" });
  await ready();
  eq(tabButton("Custom").getAttribute("aria-current"), "page", "the hub's tab row has Custom current");
  ui.click(tabButton("Live Exams"));
  await ui.waitFor(() => ui.location() === "/marketplace?tab=live", { label: "Live → the library's live tab" });
  await ui.waitFor(() => tabButton("Live Exams")?.getAttribute("aria-current") === "page", { label: "?tab=live opens the live tab" });
});

await step("gate absent: today's two tabs, no third", async () => {
  await world.sql("delete from public.app_settings where key = 'custom_tests'");
  try {
    mountHub("studentA", { client: libraryClient("studentA"), url: "/marketplace", routes: LIB_ROUTES, width: 1280 });
    await ui.waitFor(() => tabButton("Mock Exams"), { label: "the library's tabs", timeout: 8000 });
    await ui.sleep(300);
    assert(tabButton("My Live Exams"), "the live tab");
    assert(!tabButton("Custom"), "no Custom tab without the settings row");
  } finally {
    await world.sql("insert into public.app_settings (key, value) values ('custom_tests', $1::jsonb)", [JSON.stringify(settingsRow.value)]);
  }
});

console.log("\n[15] weight");
/**
 * The hub and the library's tab row never show a question, so their static
 * imports must never reach the maths renderer (katex, ~77 kB gzipped). The kit's
 * index re-exports the question pieces, so importing anything through it drags
 * katex in: these pages import kit pieces by file, and the mistakes drawer
 * (built from the index) loads on its first tap. esbuild's metafile tells a
 * static import from a dynamic one; the walk follows only the static ones.
 */
await step("the hub and the library statically reach neither katex nor renderMath", async () => {
  const { createRequire } = await import("module");
  const { resolve, dirname } = await import("path");
  const { fileURLToPath } = await import("url");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const { build } = createRequire(resolve(root, "package.json"))("esbuild");
  for (const page of ["src/pages/CustomTests.tsx", "src/pages/Marketplace.tsx"]) {
    const out = await build({
      entryPoints: [resolve(root, page)],
      bundle: true,
      write: false,
      metafile: true,
      format: "esm",
      outdir: resolve(root, ".ct-weight-out"),
      packages: "external",
      alias: { "@": resolve(root, "src") },
      loader: { ".png": "file", ".jpg": "file", ".jpeg": "file", ".webp": "file", ".svg": "file", ".gif": "file", ".css": "empty" },
      logLevel: "silent",
    });
    const inputs = out.metafile.inputs;
    const start = Object.keys(inputs).find((k) => k.endsWith(page));
    const seen = new Set();
    const path = new Map([[start, [start]]]);
    const stack = [start];
    let offender = null;
    while (stack.length && !offender) {
      const at = stack.pop();
      if (seen.has(at)) continue;
      seen.add(at);
      for (const imp of inputs[at]?.imports ?? []) {
        if (imp.kind === "dynamic-import") continue;
        const trail = [...path.get(at), imp.path];
        if (imp.path === "katex" || imp.path.startsWith("katex/") || /src\/lib\/renderMath\.[jt]sx?$/.test(imp.path)) {
          offender = trail;
          break;
        }
        if (!imp.external && !path.has(imp.path)) path.set(imp.path, trail);
        if (!imp.external) stack.push(imp.path);
      }
    }
    assert(!offender, `${page} reaches the maths renderer by static imports: ${offender?.join(" → ")}`);
    assert(seen.size > 10, `${page}: the import walk ran (${seen.size} files)`);
  }
});

// ─── [16] What the first pictures showed broken, held by the source ───────────
console.log("\n[16] the surface: classes that draw, faces that load, one header");
await step("hub and builder sources: no tint class that generates no CSS, no code font, no typed arrow in a label", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const files = [
    "src/pages/CustomTests.tsx",
    "src/pages/CustomTestBuilder.tsx",
    ...readdirSync("src/components/customTests/hub").map((f) => `src/components/customTests/hub/${f}`),
    ...readdirSync("src/components/customTests/builder").map((f) => `src/components/customTests/builder/${f}`),
  ];
  for (const file of files) {
    // CRLF on a Windows checkout: normalise before matching.
    const src = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    // Tailwind 3 drops an opacity modifier on an arbitrary hsl()/rgb() colour: bg-[hsl(…)]/10 makes no rule at all.
    const dropped = src.match(/\b[a-z:-]*-\[(?:hsl|rgb)a?\([^\]]*\)\]\/[\[\d]/g);
    assert(!dropped, `${file}: ${dropped?.join(", ")} generates no CSS (put the alpha inside: bg-[hsl(38_92%_30%/0.1)])`);
    // JetBrains Mono is not loaded by the app: font-mono falls back to the system's code font.
    assert(!/\bfont-mono\b/.test(src), `${file}: font-mono (numbers are Inter with tabular-nums)`);
    // A literal no-break space is invisible in review: write it as \u00a0.
    assert(!src.includes("\u00a0"), `${file}: a literal no-break space`);
  }
});

await step("the hub wears the library's header and container, so the tab row does not move between tabs", async () => {
  const { readFileSync } = await import("node:fs");
  const market = readFileSync("src/pages/Marketplace.tsx", "utf8");
  const hub = readFileSync("src/pages/CustomTests.tsx", "utf8");
  assert(/<LibraryHeader \/>/.test(market) && /<main className=\{LIBRARY_MAIN\}>/.test(market), "the library renders the shared header in LIBRARY_MAIN");
  assert((hub.match(/<LibraryHeader \/>/g) ?? []).length >= 2 && /PageShell title=\{PAGE_TITLE\} library>/.test(hub), "the hub renders the same header in the library's container");
  mountHub("studentA");
  await ready();
  assert(ui.text().includes("Public Library") && ui.getByRole("heading", { name: "Exam Library" }), "pill and h1 on the hub");
});

await world.resetCustomTests();
await world.close();
console.log(`\n  ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
