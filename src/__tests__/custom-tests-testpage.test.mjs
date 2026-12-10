/**
 * custom-tests-testpage.test.mjs — the test page (/custom-tests/:testId) and
 * the share landing (/custom-tests/s/:code), mounted for real in jsdom and
 * talking to the REAL custom-test SQL running in PGlite
 * (helpers/customTestsWorld.mjs, helpers/customTestsScreen.mjs).
 *
 *   [1] the test page: name, meta and Start; Start opens the runner with a
 *       sitting in the database; an open sitting reads "Resume" over "a of t
 *       answered · m:ss left"; after a submitted sitting, the result row and
 *       "Same questions again"
 *   [2] rename, and "Change mode or time" (one clock; a clock per section on a
 *       test of two sections) — each checked in the database
 *   [3] Share makes a code (database) and the link is copied; Stop sharing
 *       clears it; sharing switched off hides Share
 *   [4] papers removed: the amber notice with the right numbers, then the
 *       all-gone state with the results still listed
 *   [5] Delete removes the test and leaves for the hub; a malformed id is "not
 *       found" with no request reaching the database; another student's test
 *       too; the feature switched off is "paused"
 *   [6] the landing: a guest sees the summary and "Log in to take it", never a
 *       question; another student's accept makes their own copy and lands on
 *       the runner; the link again offers "Open my copy"; the owner is told
 *       "This is your test."; a stopped link and sharing switched off say so;
 *       a creator gets the student-accounts page; the saved limit at accept
 *       asks to delete, then accepts
 *
 * Added in review:
 *   [0] static: neither page reaches renderMath, KaTeX or the kit's index
 *       through its static imports (the measured build: docs in the review)
 *   [7] the owner's Open it never calls custom_test_accept (works while
 *       sharing is paused; another account in the same browser gets no copy);
 *       a session that ran out goes to login and back to #take; two tabs and
 *       a second device get one copy; the copy is independent; names of 80
 *       characters, emoji and HTML stay text (page, tab title, landing); a
 *       clock over a lowered most-minutes is held to it; the Resume clock at
 *       zero gives way to "Same questions again"; switched off, the landing is
 *       paused and nothing is deleted; a name is counted in characters as
 *       the database counts it (an emoji is one) and a blank-looking one
 *       cannot be saved
 *
 * Prints SKIP and exits 0 without PGlite, esbuild or jsdom.
 * Run: node src/__tests__/custom-tests-testpage.test.mjs
 */

import { existsSync, readFileSync, statSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { createWorld } from "./helpers/customTestsWorld.mjs";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";

let passed = 0;
let failed = 0;
const failures = [];
const mounted = [];
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 45 s")), 45000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  } finally {
    clearTimeout(timer);
    while (mounted.length) mounted.pop().unmount();
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || "not equal"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

// ─── Static: the two pages that never show a question never load KaTeX ─────

console.log("\n[0] weight");

/**
 * The Resume block: a button that only ever says "Resume" (a primary never
 * changes size) and, under it, the line it is described by — "0 of 10
 * answered · 9:58 left", ticking. Null until both are there and the line
 * matches `re`.
 */
function resumeBlock(ui, re) {
  const btn = ui.queryByRole("button", { name: "Resume" });
  if (!btn) return null;
  const line = ui.document.getElementById(btn.getAttribute("aria-describedby") ?? "");
  return line && re.test(line.textContent.trim()) ? { btn, line } : null;
}

await step("the test page and the share landing reach no maths renderer through their static imports", async () => {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const exts = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js"];
  const resolveSpec = (from, spec) => {
    let base;
    if (spec.startsWith("@/")) base = resolve(ROOT, "src", spec.slice(2));
    else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
    else return spec === "katex" || spec.startsWith("katex/") ? "pkg:katex" : null;
    for (const e of exts) {
      const p = base + e;
      if (existsSync(p) && statSync(p).isFile()) return p;
    }
    return null;
  };
  for (const page of ["src/pages/CustomTestPage.tsx", "src/pages/CustomTestShare.tsx"]) {
    const seen = new Map([[resolve(ROOT, page), null]]);
    const stack = [resolve(ROOT, page)];
    while (stack.length) {
      const file = stack.pop();
      const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\w])\/\/.*$/gm, "$1");
      // Static imports only (`import … from "x"`, `import "x"`, `export … from "x"`); import() loads on demand.
      for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^"'();]*?\sfrom\s*)?["']([^"']+)["']/gm)) {
        const to = resolveSpec(file, m[1]);
        if (!to || seen.has(to)) continue;
        seen.set(to, file);
        if (!to.startsWith("pkg:")) stack.push(to);
      }
    }
    const banned = [...seen.keys()].filter((f) => f === "pkg:katex" || /renderMath\.\w+$/.test(f) || /customTests[\\/]kit[\\/]index\.ts$/.test(f));
    const chain = (f) => { const out = []; for (let x = f; x; x = seen.get(x)) out.unshift(x.replace(ROOT, "").replace(/\\/g, "/")); return out.join(" → "); };
    eq(banned.map(chain).join("\n"), "", `${page} reaches the maths renderer`);
  }
});

const bundle = await bundleScreens({
  name: "testpage",
  entries: {
    TestPage: "src/pages/CustomTestPage.tsx",
    Share: "src/pages/CustomTestShare.tsx",
  },
});
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log(`\n  ⏭  SKIP — this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)\n`);
  process.exit(0);
}

// jsdom has no CSS global, and the screen helper's getByLabel reaches for
// CSS.escape on any control with an id (customTestsScreen.mjs, accessibleName).
globalThis.CSS ??= { escape: (s) => String(s).replace(/["\\]/g, "\\$&") };

const P = bundle.CT_ROUTE_PATTERNS;
const ROUTES = { [P.test]: "TestPage", [P.share]: "Share" };
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

function mountAs(user, url, extra = {}) {
  const client = extra.client ?? world.supabase(user);
  const ui = mountScreen(bundle, { supabase: client, url, routes: ROUTES, ...extra });
  mounted.push(ui);
  return Object.assign(ui, { client });
}
const one = async (text, params) => (await world.sql(text, params))[0];
const testRow = (id) => one("select * from public.custom_tests where id = $1", [id]);

/** The visible dialog (Radix portals it to the body). */
const dialog = (ui) => ui.document.querySelector('[role="dialog"], [role="alertdialog"]');
/** The Time control's one row of choices in the open dialog, the one that is on in [brackets]. */
const timeRow = (ui) =>
  [...dialog(ui).querySelectorAll("[data-time-choices] label")]
    .map((l) => {
      const words = l.textContent.replace(/\s+/g, " ").trim();
      return l.hasAttribute("data-on") ? `[${words}]` : words;
    })
    .join(" | ");
function within(ui, root, role, name) {
  const hit = ui.getAllByRole(role, { name }).find((el) => root.contains(el));
  if (!hit) throw new Error(`no ${role} named ${name} inside the dialog; buttons: ${JSON.stringify(ui.buttons())}`);
  return hit;
}

// Questions of SSC MTS Paper 1, kept out of the draw by the scope and pinned
// in, so a test holds exactly two of them: unpublishing that paper takes
// exactly two away.
const mts1 = world.questions.filter((q) => q.paper === "mts1" && q.category === "mts" && !q.excluded).map((q) => q.id);
const PINNED = mts1.slice(0, 2);
const NAME = "SSC MTS · Reasoning drill · 10 Q";

async function createMain() {
  const created = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({
      name: NAME,
      name_auto: false,
      count: 10,
      timing: { kind: "total", seconds: 600 },
      scope: world.scope({ papers: [world.ids.papers.mts2, world.ids.papers.mts3] }),
      pinned: PINNED,
    }),
  });
  assert(created.ok, `create: ${JSON.stringify(created)}`);
  return created.id;
}

/** Sit a test as `user` and submit: the first `right` answered right, the next `wrong` wrong, the rest skipped. */
async function sitAndSubmit(user, testId, right, wrong) {
  const start = await world.call(user, "custom_test_start", { p_test_id: testId });
  assert(start.ok, `start: ${JSON.stringify(start)}`);
  const ids = start.sections.flatMap((s) => s.questions.map((q) => q.id));
  const patch = {};
  ids.slice(0, right).forEach((id) => (patch[id] = { a: world.keyOf(id), t: 30 }));
  ids.slice(right, right + wrong).forEach((id) => (patch[id] = { a: world.wrongAnswerFor(id), t: 30 }));
  const done = await world.call(user, "custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: patch });
  assert(done.ok, `submit: ${JSON.stringify(done)}`);
  return start.attempt.id;
}

let mainId;
let firstAttempt;

/** Section 12's words a student must never meet on these pages (rule 3). */
const BANNED = /\b(recipe|pinned?|scope|bank|sitting|draw|facet|node|unassigned|attempts?)\b/i;
const bannedIn = (text) => text.match(BANNED)?.[0];

/** Rename is a named item in ⋯ (section 12 rule 4: no unlabelled acting icon; rule 2: the hub's cards rename the same way). */
async function openRename(ui) {
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "More actions" }), { label: "the ⋯ menu" }));
  ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Rename" }), { label: "Rename in the menu" }));
}

console.log("\n[1] the test page");

await step("an untaken test: its name, the meta lines and Start test; no results yet", async () => {
  mainId = await createMain();
  const row = await testRow(mainId);
  const fromMts1 = row.sections.flatMap((s) => s.question_ids).filter((id) => mts1.includes(id));
  eq(fromMts1.length, 2, "the test holds exactly the two pinned questions of paper 1");

  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.text().includes(NAME), { label: "the test's name" });
  const text = ui.text();
  assert(text.includes("10 questions · 10 min · Exam mode"), `meta line: ${text.slice(0, 400)}`);
  // What the mode means, said once under it (section 12 rule 8), so "Change mode or time" is understood.
  assert(text.includes("Answers at the end, like the real exam."), "the mode's meaning");
  assert(!ui.queryByRole("button", { name: "Rename" }), "no bare pencil beside the title");
  assert(!bannedIn(text), `no word of ours: "${bannedIn(text)}"`);
  assert(/Built (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2} · English/.test(text), "the built line");
  assert(ui.queryByRole("link", { name: "My custom tests" }), "the back link to the hub");
  assert(ui.queryByRole("button", { name: "Start test" }), "Start test");
  assert(!text.includes("Your results"), "no results before the first sitting");
  assert(!text.includes("Same questions again"), "nothing to sit again yet");
  assert(text.includes("What's in it"), "the contents");
  assert(!text.includes("no longer available"), "nothing is missing");
});

await step("Start test opens the runner: a sitting in the database, its payload seeded for the runner", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "Start test" }), { label: "Start test" });
  ui.click("Start test");
  const path = await ui.waitFor(() => new RegExp(`^/custom-tests/${mainId}/attempt/(${UUID})$`).exec(ui.location() ?? ""), { label: "the runner's URL" });
  firstAttempt = path[1];
  eq(ui.route()?.pattern, P.attempt, "the runner route");
  const att = await one("select submitted_at, test_id from public.custom_test_attempts where id = $1", [firstAttempt]);
  assert(att && att.test_id === mainId && att.submitted_at === null, "an open sitting of this test");
  assert(ui.queryClient.getQueryData(["custom-tests", "start", firstAttempt]), "the start payload is seeded for the runner");
});

await step("an open sitting: Resume · 0 of 10 answered · m:ss left, ticking", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  const { btn, line } = await ui.waitFor(() => resumeBlock(ui, /^0 of 10 answered · \d+:\d\d left$/), { label: "Resume" });
  const first = line.textContent;
  await ui.waitFor(() => line.textContent !== first, { timeout: 2500, label: "the clock ticks" });
  assert(/^0 of 10 answered · (9:5\d|10:00) left$/.test(line.textContent.trim()), `a ten-minute clock: ${line.textContent}`);
  // The button itself never changes: one line, the one word, while the clock under it ticks.
  eq(btn.textContent.trim(), "Resume", "the button says Resume and nothing that ticks");
  assert(!/whitespace-normal|h-auto/.test(btn.className), `the primary keeps its 48 px line: ${btn.className}`);
  // The row under it: every label on one line (the first pictures had "Change mode or time" wrapped to 116 × 53 px).
  assert(/\bwhitespace-nowrap\b/.test(ui.getByRole("button", { name: "Change mode or time" }).className), "Change mode or time never wraps");
  assert(ui.text().includes("In progress"), "the open sitting in Your results");
  assert(!ui.queryByRole("link", { name: /^Try 1/ }), "an open sitting is not a link to a result");
  assert(/Try 1 · In progress · Today/.test(ui.text()), "the open sitting reads as one line, a try and not a #");
});

await step("after a submitted sitting: the result row and Same questions again", async () => {
  // Finish the open sitting the page started: 3 right, 2 wrong, 5 skipped.
  const start = await world.call("studentA", "custom_test_start", { p_test_id: mainId });
  eq(start.attempt.id, firstAttempt, "the same open sitting resumes");
  const ids = start.sections.flatMap((s) => s.questions.map((q) => q.id));
  const patch = {};
  ids.slice(0, 3).forEach((id) => (patch[id] = { a: world.keyOf(id), t: 30 }));
  ids.slice(3, 5).forEach((id) => (patch[id] = { a: world.wrongAnswerFor(id), t: 30 }));
  const done = await world.call("studentA", "custom_test_submit", { p_attempt_id: firstAttempt, p_patch: patch });
  assert(done.ok, "submitted");

  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.text().includes("Your results"), { label: "Your results" });
  const text = ui.text();
  assert(ui.queryByRole("button", { name: "Same questions again" }), "Same questions again");
  // Section 12's table: each retake says what it does, in the student's words.
  assert(text.includes("The exact questions you had, in a new order."), "its line");
  // A destination, so a link (Cmd+click, copy), as on the result page.
  eq(ui.getByRole("link", { name: "New questions" }).getAttribute("href"), `/custom-tests/new?step=setup&from=${mainId}`, "New questions");
  assert(text.includes("Same topics and settings, questions you haven't had first."), "its line");
  assert(!bannedIn(text), `no word of ours: "${bannedIn(text)}"`);
  const row = ui.getByRole("link", { name: /^Try 1 · Today · 3 correct, 2 wrong, 5 skipped · took \d+:\d\d$/ });
  // Every number says what it counts: drawn icons beside "3 right", "2 wrong", "5 skipped" (never bare digits, never typed ✓ ✗ –),
  // and the time spent says "took" (a bare "21:40" read as the time of day).
  const rowText = row.textContent.replace(/\u00a0/g, " ");
  assert(/3 correct/.test(rowText) && /2 wrong/.test(rowText) && /5 skipped/.test(rowText) && /took \d+:\d\d/.test(rowText), `the counts with their words: ${rowText}`);
  assert(!/[✓✗]/.test(row.textContent) && row.querySelectorAll("svg").length >= 3, `drawn marks: ${row.textContent}`);
  assert(!/#\d/.test(rowText), "a try, not a #");
  ui.click(row);
  await ui.waitFor(() => ui.location() === `/custom-tests/result/${firstAttempt}`, { label: "the result route" });
});

await step("a start that cannot reach the server says so and keeps Try again; the retry sits it again in a new order", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "Same questions again" }));
  ui.client.failNext("custom_test_start");
  ui.click("Same questions again");
  await ui.waitFor(() => ui.text().includes("Couldn't reach the server. Your choices are kept."), { label: "the network line" });
  eq(ui.location(), `/custom-tests/${mainId}`, "still on the test page");
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Try again" }), { label: "Try again in the toast" }));
  const path = await ui.waitFor(() => new RegExp(`^/custom-tests/${mainId}/attempt/(${UUID})$`).exec(ui.location() ?? ""), { label: "the runner after the retry" });
  const att = await one("select attempt_no, seed from public.custom_test_attempts where id = $1", [path[1]]);
  eq(att.attempt_no, 2, "the second sitting");
  assert(att.seed !== 0, "a sitting after the first is shuffled (UX amendment 2)");
  // Leave the test as the later steps expect it: taken once, nothing open.
  await world.sql("delete from public.custom_test_attempts where id = $1", [path[1]]);
});

await step("New questions goes to the builder on Set up with the test's topics and settings", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  ui.click(await ui.waitFor(() => ui.queryByRole("link", { name: "New questions" })));
  await ui.waitFor(() => ui.location() === `/custom-tests/new?step=setup&from=${mainId}`, { label: "the builder link" });
});

console.log("\n[2] rename, change mode or time");

await step("Rename: the new name in the database and on the page", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await openRename(ui);
  const input = await ui.waitFor(() => ui.getByLabel("Name"), { label: "the name field" });
  eq(input.value, NAME, "the field starts from the saved name");
  ui.type(input, "   ");
  await ui.waitFor(() => within(ui, dialog(ui), "button", "Save").disabled, { label: "an empty name cannot be saved" });
  ui.type(input, "  My   reasoning drill ");
  ui.click(within(ui, dialog(ui), "button", "Save"));
  await ui.waitFor(async () => (await testRow(mainId)).name === "My reasoning drill", { label: "the name saved, spaces tidied" });
  eq((await testRow(mainId)).name_auto, false, "a typed name is no longer automatic");
  await ui.waitFor(() => !dialog(ui) && ui.text().includes("My reasoning drill"), { label: "the page shows the new name" });
});

await step("Rename and Delete, opened from ⋯, give focus back to ⋯ when they close; Delete opens on Cancel (H18)", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  const more = await ui.waitFor(() => ui.queryByRole("button", { name: "More actions" }), { label: "the ⋯ menu" });
  const focused = () => ui.document.activeElement;
  const what = () => `${focused()?.tagName} "${focused()?.textContent.trim().slice(0, 30)}"`;
  await openRename(ui);
  await ui.waitFor(() => dialog(ui)?.contains(focused()), { label: "focus in the Rename dialog" });
  ui.keyClick(within(ui, dialog(ui), "button", "Cancel"));
  await ui.waitFor(() => !dialog(ui), { label: "Rename closes" });
  await ui.waitFor(() => focused() === more, { label: `focus back on ⋯ (is ${what()})` });
  ui.click(more);
  ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Delete" }), { label: "Delete in the menu" }));
  await ui.waitFor(() => ui.document.querySelector("[role=alertdialog]"), { label: "the Delete question" });
  await ui.waitFor(() => focused()?.textContent.trim() === "Cancel", { label: `focus on Cancel, the safe answer (is ${what()})` });
  ui.keyClick(focused());
  await ui.waitFor(() => !ui.document.querySelector("[role=alertdialog]"), { label: "Delete closes" });
  await ui.waitFor(() => focused() === more, { label: `focus back on ⋯ (is ${what()})` });
  assert(await testRow(mainId), "nothing was deleted");
  // jsdom closes Radix's menu before the dialog takes focus, so the focus checks above pass even without the fix (in Chrome
  // focus fell to the page body). The wiring, by source:
  const { readFileSync: read } = await import("node:fs");
  const actions = read("src/components/customTests/test/TestActions.tsx", "utf8");
  eq((actions.match(/onCloseAutoFocus={focusBack\(returnFocus\)}/g) ?? []).length, 2, "Rename and Delete give focus back");
  const page = read("src/pages/CustomTestPage.tsx", "utf8");
  eq((page.match(/returnFocus={\(\) => moreButton\.current}/g) ?? []).length, 2, "to the page's ⋯");
});

await step("Change mode or time: Practice and no timer, then a clock of the student's own", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "Change mode or time" }));
  ui.click("Change mode or time");
  await ui.waitFor(() => dialog(ui)?.textContent.includes("Exam mode"), { label: "the dialog" });
  assert(!dialog(ui).textContent.includes("Timer"), "one section: no clock per section to offer");
  assert(!dialog(ui).textContent.includes("Section timing"), "and never the old words");
  eq(timeRow(ui), "[10 minsuggested] | Set my own | No timer", "a whole-test clock that matches the suggestion: one row of three, the suggestion on");
  assert(dialog(ui).textContent.includes("About 1 min a question"), `the reason under the row: ${JSON.stringify(dialog(ui).textContent)}`);
  ui.click(ui.getByText("Practice mode"));
  ui.click(ui.getByText("No timer"));
  ui.click(within(ui, dialog(ui), "button", "Save"));
  await ui.waitFor(async () => {
    const t = await testRow(mainId);
    return t.mode === "practice" && t.timing === "none" && t.total_seconds === null;
  }, { label: "practice, untimed, in the database" });
  await ui.waitFor(() => !dialog(ui) && ui.text().includes("10 questions · No timer · Practice mode"), { label: "the meta line follows" });
  assert(ui.text().includes("See the answer right after each question."), "and the mode's meaning with it");

  ui.click("Change mode or time");
  await ui.waitFor(() => dialog(ui)?.textContent.includes("Set my own"));
  ui.click(ui.getByText("Exam mode"));
  ui.click(ui.getByText("Set my own"));
  const minutes = await ui.waitFor(() => ui.getByLabel("Minutes"), { label: "the minute field" });
  minutes.focus();
  ui.type(minutes, "15");
  // React renders the typed draft before Enter reads it, as between two real keystrokes.
  await ui.waitFor(() => minutes.value === "15", { label: "the typed minutes" });
  ui.press("Enter", minutes);
  await ui.waitFor(() => ui.getByRole("spinbutton", { name: "Minutes" }).getAttribute("aria-valuenow") === "15", { label: "15 committed" });
  ui.click(within(ui, dialog(ui), "button", "Save"));
  await ui.waitFor(async () => {
    const t = await testRow(mainId);
    return t.mode === "exam" && t.timing === "total" && t.total_seconds === 900;
  }, { label: "exam, 15 minutes, in the database" });
  await ui.waitFor(() => ui.text().includes("10 questions · 15 min · Exam mode"));
});

await step("a test of two sections: its parts, and a clock per section that can become one clock", async () => {
  const maths = world.ids.nodes["Numerical and Mathematical Ability"];
  const reasoning = world.ids.nodes["Reasoning Ability and Problem Solving"];
  const created = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({
      name: "SSC MTS · Maths, Reasoning · 6 Q",
      timing: { kind: "sections" },
      sections: [
        { name: "Numerical and Mathematical Ability", nodes: [maths], count: 3, seconds: 180 },
        { name: "Reasoning Ability and Problem Solving", nodes: [reasoning], count: 3, seconds: 240 },
      ],
    }),
  });
  assert(created.ok, JSON.stringify(created));
  const ui = mountAs("studentA", `/custom-tests/${created.id}`);
  await ui.waitFor(() => ui.text().includes("6 questions · 7 min · Exam mode"), { label: "the meta line" });
  assert(ui.text().replace(/\u00a0/g, " ").includes("Maths 3 Q · Reasoning 3 Q"), "the sections with their sizes");
  ui.click("Change mode or time");
  // Section 12's table: "Timer: One for the whole test / One for each section" (was "Section timing: One clock / Each section").
  await ui.waitFor(() => dialog(ui)?.textContent.includes("Timer"), { label: "the timer choice" });
  assert(!dialog(ui).textContent.includes("Section timing"), "not the old words");
  eq(within(ui, dialog(ui), "radio", "One for each section").getAttribute("aria-checked"), "true", "it runs a clock per section");
  eq(timeRow(ui), "[7 minin total] | No timer", "the total of the section clocks, or no timer");
  assert(dialog(ui).textContent.includes("Each section has its own timer."), `what the total means: ${JSON.stringify(dialog(ui).textContent)}`);
  ui.click(within(ui, dialog(ui), "radio", "One for the whole test"));
  await ui.waitFor(() => timeRow(ui).includes("Set my own"), { label: "one clock: the three choices again" });
  eq(timeRow(ui), "[6 minsuggested] | Set my own | No timer", "the suggested 6 minutes for 6 questions");
  assert(!dialog(ui).textContent.includes("Each section has its own timer."), "and the sectional line is gone");
  ui.click(within(ui, dialog(ui), "button", "Save"));
  await ui.waitFor(async () => {
    const t = await testRow(created.id);
    return t.timing === "total" && t.total_seconds === 360;
  }, { label: "one clock of the suggested 6 minutes" });
  await world.call("studentA", "custom_test_delete", { p_test_id: created.id });
});

console.log("\n[3] sharing");

await step("Share makes the link (the database has its code) and Copy link copies it", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "Share" }));
  eq((await testRow(mainId)).share_code, null, "no code before the first share");
  ui.click("Share");
  const copy = await ui.waitFor(() => ui.queryByRole("button", { name: "Copy link" }), { label: "the share popover" });
  const code = (await testRow(mainId)).share_code;
  assert(/^[2-9a-hjkmnp-z]{10}$/.test(code ?? ""), `a share code in the database: ${code}`);
  ui.click(copy);
  await ui.waitFor(() => ui.text().includes("Link copied"), { label: "Link copied" });
  eq(ui.clipboard.at(-1), `http://localhost/custom-tests/s/${code}`, "the link copied");
});

await step("Stop sharing clears the code", async () => {
  const ui = mountAs("studentA", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "More actions" }));
  ui.click(ui.getByRole("button", { name: "More actions" }));
  const item = await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Stop sharing" }), { label: "Stop sharing in the menu" });
  ui.click(item);
  await ui.waitFor(async () => (await testRow(mainId)).share_code === null, { label: "the code cleared" });
  ui.click(ui.getByRole("button", { name: "More actions" }));
  await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Delete" }));
  assert(!ui.queryByRole("menuitem", { name: "Stop sharing" }), "nothing left to stop");
});

await step("sharing switched off by the admin: no Share on the test page", async () => {
  await world.setSettings({ sharing: false });
  try {
    const ui = mountAs("studentA", `/custom-tests/${mainId}`);
    await ui.waitFor(() => ui.queryByRole("button", { name: "Change mode or time" }));
    assert(!ui.queryByRole("button", { name: "Share" }), "Share is hidden");
  } finally {
    await world.setSettings({ sharing: true });
  }
});

console.log("\n[4] papers removed");

await step("one paper unpublished: the amber notice with the right numbers", async () => {
  await world.unpublish("mts1");
  try {
    const ui = mountAs("studentA", `/custom-tests/${mainId}`);
    await ui.waitFor(() => ui.text().includes("no longer available"), { label: "the notice" });
    assert(ui.text().includes("2 of 10 questions are no longer available — their paper was removed. You'll get 8."), ui.text().slice(0, 500));
    assert(ui.text().includes("The 8 you still have, in a new order."), "the next sitting asks the 8 left");
  } finally {
    await world.publish("mts1");
  }
});

await step("every paper unpublished: only the sentence, New questions and Delete; results stay", async () => {
  for (const p of ["mts1", "mts2", "mts3"]) await world.unpublish(p);
  try {
    const ui = mountAs("studentA", `/custom-tests/${mainId}`);
    await ui.waitFor(() => ui.text().includes("None of this test's questions are available any more — their papers were removed."), { label: "the all-gone sentence" });
    // The same link under the same name as everywhere else (section 12 rule 2; it was "Build one like this"), with its line.
    eq(ui.getByRole("link", { name: "New questions" }).getAttribute("href"), `/custom-tests/new?step=setup&from=${mainId}`, "New questions");
    assert(ui.text().includes("Same topics and settings, questions you haven't had first."), "its line");
    assert(!ui.text().includes("Build one like this"), "one name for one action");
    // The page's one filled purple button is New questions; Delete is the quiet way out (first pictures: no primary at all).
    assert(/bg-\[#6C3EF4\]/.test(ui.getByRole("link", { name: "New questions" }).className), "New questions is the filled primary");
    assert(ui.queryByRole("button", { name: "Delete" }), "Delete");
    assert(!/bg-\[#6C3EF4\]/.test(ui.getByRole("button", { name: "Delete" }).className), "Delete is not a second primary");
    for (const gone of ["Start test", "Same questions again", "Share", "Change mode or time"]) {
      assert(!ui.queryByRole("button", { name: gone }) && !ui.queryByRole("link", { name: gone }), `no ${gone}`);
    }
    assert(!ui.text().includes("What's in it"), "nothing is in it any more");
    assert(ui.queryByRole("link", { name: /^Try 1 · Today · 3 correct/ }), "the result stays listed");
    ui.click("New questions");
    await ui.waitFor(() => ui.location() === `/custom-tests/new?step=setup&from=${mainId}`);
  } finally {
    for (const p of ["mts1", "mts2", "mts3"]) await world.publish(p);
  }
});

console.log("\n[5] delete, not found, paused");

await step("Delete: the test and its results leave the database, the page leaves for the hub", async () => {
  const id = await createMain();
  await sitAndSubmit("studentA", id, 1, 1);
  const ui = mountAs("studentA", `/custom-tests/${id}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "More actions" }));
  ui.click(ui.getByRole("button", { name: "More actions" }));
  ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Delete" })));
  await ui.waitFor(() => dialog(ui)?.textContent.includes("Delete this test? Its results go too."), { label: "the confirmation" });
  assert(dialog(ui).textContent.includes("taken once"), "it says what goes");
  ui.click(within(ui, dialog(ui), "button", "Delete"));
  await ui.waitFor(() => ui.location() === "/custom-tests", { label: "back to the hub" });
  eq(await testRow(id), undefined, "the test is gone");
  eq((await world.sql("select count(*)::int as n from public.custom_test_attempts where test_id = $1", [id]))[0].n, 0, "its sittings went with it");
});

await step("a malformed id: We couldn't find that test, and no request reached the database", async () => {
  const ui = mountAs("studentA", "/custom-tests/not-a-test-id");
  await ui.waitFor(() => ui.text().includes("We couldn't find that test"), { label: "not found" });
  assert(ui.queryByRole("link", { name: "Go to my tests" })?.getAttribute("href") === "/custom-tests", "a way to the hub");
  await ui.sleep(100);
  eq(ui.client.calls.length, 0, `no rpc at all (got ${ui.client.calls.map((c) => c.name).join(", ")})`);
});

await step("another student's test is not found either", async () => {
  const ui = mountAs("studentB", `/custom-tests/${mainId}`);
  await ui.waitFor(() => ui.text().includes("We couldn't find that test"), { label: "not found" });
  assert(!ui.text().includes("My reasoning drill"), "nothing of A's test shows");
});

await step("the feature switched off: the paused page", async () => {
  await world.setSettings({ enabled: false });
  try {
    const ui = mountAs("studentA", `/custom-tests/${mainId}`);
    await ui.waitFor(() => ui.text().includes("Custom tests are paused right now."), { label: "paused" });
    assert(ui.text().includes("Your saved tests and results are safe and will be back."), "the second sentence");
  } finally {
    await world.setSettings({ enabled: true });
  }
});

console.log("\n[6] the share landing");

let shareId;
let code;
let copyId;
const QUESTION_WORDS = ["Which option is right", "Select every correct statement", "Find the value", "Option A ", "The monsoon reached"];

await step("as a guest: the summary and Log in to take it, never a question", async () => {
  const created = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Mixed · 8 Q", count: 8, timing: { kind: "total", seconds: 480 } }),
  });
  shareId = created.id;
  code = (await world.call("studentA", "custom_test_share", { p_test_id: shareId, p_enable: true })).share_code;
  const ui = mountAs("guest", `/custom-tests/s/${code}`);
  await ui.waitFor(() => ui.text().includes("Asha shared a test with you"), { label: "the heading" });
  const text = ui.text();
  assert(text.includes("SSC MTS · Mixed · 8 Q"), "the name");
  assert(text.includes("8 questions · 8 min · Exam mode"), "the size, clock and mode");
  assert(text.includes("Answers at the end, like the real exam."), "what the mode means, for someone who has never been here");
  assert(text.includes("From real SSC MTS papers"), "where it comes from");
  // One idea a friend wonders about before tapping (section 12 rule 1), not "your own copy" and who sees whose result.
  assert(text.includes("Asha won't see your answers or your result."), "the privacy sentence");
  assert(!bannedIn(text), `no word of ours: "${bannedIn(text)}"`);
  const login = ui.getByRole("link", { name: "Log in to take it" });
  eq(login.getAttribute("href"), `/student-auth?returnTo=${encodeURIComponent(`/custom-tests/s/${code}#take`)}`, "login, then back here");
  assert(ui.queryByRole("link", { name: "Build your own test instead" }), "the other way");
  for (const w of QUESTION_WORDS) assert(!ui.allText().includes(w), `no question text (${w})`);
  assert(!ui.client.calls.some((c) => c.name === "custom_test_accept"), "nothing accepted for a guest");
});

await step("a test of the student's own sections, shared: the landing lists them in order, and says a timer for each section", async () => {
  const n = world.ids.nodes;
  const created = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({
      name: "My English split",
      timing: { kind: "sections" },
      sections: [
        { name: "Grammar + Antonyms", nodes: [n.Grammar, n.Antonyms], count: 3, seconds: 180 },
        { name: "Synonyms", nodes: [n.Synonyms], count: 2, seconds: 120 },
      ],
    }),
  });
  assert(created.ok, JSON.stringify(created));
  const shared = (await world.call("studentA", "custom_test_share", { p_test_id: created.id, p_enable: true })).share_code;
  const ui = mountAs("guest", `/custom-tests/s/${shared}`);
  await ui.waitFor(() => ui.text().includes("Asha shared a test with you"), { label: "the landing" });
  const text = ui.text().split(String.fromCharCode(160)).join(" ");
  // The words of Set up's "One for each section" (UX 12 rule 2), never "a clock per section".
  assert(text.includes("5 questions · a timer for each section · Exam mode"), `the meta line: ${text.slice(0, 300)}`);
  assert(text.includes("Grammar + Antonyms 3 Q · Synonyms 2 Q"), "the student's sections, in the student's order");
  await world.call("studentA", "custom_test_delete", { p_test_id: created.id });
});

await step("as another student: accept makes B's own copy and lands on its runner", async () => {
  const ui = mountAs("studentB", `/custom-tests/s/${code}`);
  const take = await ui.waitFor(() => ui.queryByRole("button", { name: "Add to my tests & start" }), { label: "the primary" });
  ui.click(take);
  const path = await ui.waitFor(() => new RegExp(`^/custom-tests/(${UUID})/attempt/(${UUID})$`).exec(ui.location() ?? ""), { label: "the runner" });
  const copy = await one("select * from public.custom_tests where shared_from = $1", [shareId]);
  assert(copy, "a copy exists");
  eq(copy.user_id, world.ids.users.studentB, "owned by B");
  eq(copy.shared_by, "Asha", "it remembers who shared it");
  eq(path[1], copy.id, "the runner of B's copy");
  copyId = copy.id;
  const att = await one("select user_id, submitted_at from public.custom_test_attempts where id = $1", [path[2]]);
  assert(att.user_id === world.ids.users.studentB && att.submitted_at === null, "B's open sitting");
  for (const w of QUESTION_WORDS) assert(!ui.allText().includes(w), `the landing showed no question (${w})`);
});

await step("the same link again: Open my copy", async () => {
  const ui = mountAs("studentB", `/custom-tests/s/${code}`);
  const open = await ui.waitFor(() => ui.queryByRole("link", { name: "Open my copy" }), { label: "Open my copy" });
  eq(open.getAttribute("href"), `/custom-tests/${copyId}`, "to B's copy");
  assert(!ui.queryByRole("button", { name: "Add to my tests & start" }), "no second copy offered");
});

await step("back from login (#take): the button is in view and focused, and nothing was pressed", async () => {
  const fresh = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ name: "SSC MTS · Login trip · 3 Q", count: 3 }) });
  const freshCode = (await world.call("studentA", "custom_test_share", { p_test_id: fresh.id, p_enable: true })).share_code;
  const ui = mountAs("studentB", `/custom-tests/s/${freshCode}#take`);
  const take = await ui.waitFor(() => ui.queryByRole("button", { name: "Add to my tests & start" }), { label: "the primary" });
  await ui.waitFor(() => ui.document.activeElement === take, { label: "focus on the primary" });
  assert(ui.scrolls.some((s) => s.target.id === "take"), "scrolled into view");
  await ui.sleep(100);
  assert(!ui.client.calls.some((c) => c.name === "custom_test_accept"), "no automatic accept");
  eq(await one("select id from public.custom_tests where shared_from = $1", [fresh.id]), undefined, "no copy made");
});

await step("the owner opening their own link: This is your test.", async () => {
  const ui = mountAs("studentA", `/custom-tests/s/${code}`);
  await ui.waitFor(() => ui.text().includes("This is your test."), { label: "the owner's line" });
  ui.click("Open it");
  await ui.waitFor(() => ui.location() === `/custom-tests/${shareId}`, { label: "to the test page" });
  await ui.waitFor(() => ui.text().includes("SSC MTS · Mixed · 8 Q") && ui.text().includes("8 questions · 8 min · Exam mode"));
  eq((await world.sql("select count(*)::int as n from public.custom_tests where user_id = $1 and shared_from is not null", [world.ids.users.studentA]))[0].n, 0, "no copy for the owner");
});

await step("a stopped link: the dead-link words and Build your own test", async () => {
  await world.call("studentA", "custom_test_share", { p_test_id: shareId, p_enable: false });
  const ui = mountAs("studentB", `/custom-tests/s/${code}`);
  await ui.waitFor(() => ui.text().includes("This link doesn't work any more."), { label: "dead link" });
  assert(
    ui.text().includes("This link doesn't work any more. The person who shared it may have stopped sharing it, or it was copied wrong."),
    ui.text().slice(0, 400),
  );
  eq(ui.getByRole("link", { name: "Build your own test" }).getAttribute("href"), "/custom-tests/new", "to the builder");
  assert(!ui.queryByRole("button", { name: "Add to my tests & start" }), "nothing to take");
});

await step("sharing switched off: Sharing is paused right now.", async () => {
  code = (await world.call("studentA", "custom_test_share", { p_test_id: shareId, p_enable: true })).share_code;
  await world.setSettings({ sharing: false });
  try {
    const ui = mountAs("studentB", `/custom-tests/s/${code}`);
    await ui.waitFor(() => ui.text().includes("Sharing is paused right now."), { label: "paused sharing" });
    // A stranger is told what that means and what the button does (it was the heading alone).
    assert(ui.text().includes("Shared tests can't be opened for now. You can still build your own from real exam papers."), "the line under it");
    assert(ui.queryByRole("link", { name: "Build your own test" }), "Build your own test");
    assert(!ui.text().includes("shared a test with you"), "no offer");
  } finally {
    await world.setSettings({ sharing: true });
  }
});

await step("a creator account: the student-accounts page", async () => {
  const ui = mountAs("creator", `/custom-tests/s/${code}`);
  await ui.waitFor(() => ui.text().includes("Custom tests are for student accounts."), { label: "creator" });
  assert(ui.text().includes("Your creator account can't take tests."), "the second sentence");
});

await step("the saved limit at accept: delete the offered tests, then the copy is made and started", async () => {
  await world.setSettings({ max_saved: 5 });
  try {
    // B already has one copy (with an open sitting, so never offered for deletion); four more fill the five.
    for (let i = 1; i <= 4; i++) {
      const r = await world.call("studentB", "custom_test_create", { p_test: world.createInput({ name: `B's test ${i}`, name_auto: false, count: 3 }) });
      assert(r.ok, JSON.stringify(r));
    }
    const third = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ name: "SSC MTS · Third · 4 Q", count: 4 }) });
    const thirdCode = (await world.call("studentA", "custom_test_share", { p_test_id: third.id, p_enable: true })).share_code;

    const ui = mountAs("studentB", `/custom-tests/s/${thirdCode}`);
    ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Add to my tests & start" })));
    await ui.waitFor(() => dialog(ui)?.textContent.includes("You have 5 saved tests, the most you can keep."), { label: "the saved-limit dialog" });
    assert(/B's test 1\s*(— )?never taken/.test(dialog(ui).textContent), `the candidates, worded: ${JSON.stringify(dialog(ui).textContent)}`);
    const del = within(ui, dialog(ui), "button", /^Delete \d+ tests? and continue$/);
    const k = Number(/Delete (\d+)/.exec(del.textContent)[1]);
    assert(k >= 1 && k <= 4, `pre-ticked candidates: ${k}`);
    ui.click(del);
    const path = await ui.waitFor(() => new RegExp(`^/custom-tests/(${UUID})/attempt/(${UUID})$`).exec(ui.location() ?? ""), { label: "the runner after making room" });
    const copy = await one("select id, user_id from public.custom_tests where shared_from = $1", [third.id]);
    assert(copy && copy.user_id === world.ids.users.studentB && copy.id === path[1], "B's copy of the third test, started");
    eq((await world.sql("select count(*)::int as n from public.custom_tests where user_id = $1", [world.ids.users.studentB]))[0].n, 5 - k + 1, "the ticked tests deleted, the copy added");
    assert(await one("select id from public.custom_tests where id = $1", [copyId]), "the copy with an open sitting was kept");
  } finally {
    await world.setSettings({ max_saved: 100 });
  }
});

console.log("\n[7] attacks: the owner, the session, names, limits, the clock, the switch");

/** A fresh test of A's, shared: its id and its code. */
async function sharedTest(name, opts = {}) {
  const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ name, name_auto: false, count: 3, ...opts }) });
  assert(t.ok, JSON.stringify(t));
  const c = (await world.call("studentA", "custom_test_share", { p_test_id: t.id, p_enable: true })).share_code;
  return { id: t.id, code: c };
}
const testsOf = async (user) => (await one("select count(*)::int as n from public.custom_tests where user_id = $1", [world.ids.users[user]])).n;

await step("the owner's Open it never calls accept: it opens their test while sharing is paused, and makes no copy", async () => {
  const own = await sharedTest("SSC MTS · Owner paused · 3 Q");
  const ui = mountAs("studentA", `/custom-tests/s/${own.code}`);
  await ui.waitFor(() => ui.text().includes("This is your test."), { label: "the owner's line" });
  const before = await testsOf("studentA");
  // The admin pauses sharing after the page was read: the owner still gets to their own test.
  await world.setSettings({ sharing: false });
  try {
    ui.click("Open it");
    await ui.waitFor(() => ui.location() === `/custom-tests/${own.id}`, { label: "the owner's test page, sharing paused" });
    assert(!ui.client.calls.some((c) => c.name === "custom_test_accept"), "custom_test_accept was never called");
    eq(await testsOf("studentA"), before, "no copy, nothing counted");
  } finally {
    await world.setSettings({ sharing: true });
  }
});

await step("the owner's page, then another account signs in in the same browser: Open it makes that account no copy", async () => {
  const own = await sharedTest("SSC MTS · Owner switch · 3 Q");
  const ui = mountAs("studentA", `/custom-tests/s/${own.code}`);
  await ui.waitFor(() => ui.text().includes("This is your test."), { label: "the owner's line" });
  const before = await testsOf("studentB");
  const B = world.supabase("studentB");
  ui.setSupabase(B);
  ui.click("Open it");
  // The link is read again as B, and offered to B as anyone else's link is.
  await ui.waitFor(() => ui.queryByRole("button", { name: "Add to my tests & start" }), { label: "B is offered the link, not handed a copy" });
  assert(!B.calls.some((c) => c.name === "custom_test_accept"), "accept was never called as B");
  eq(await testsOf("studentB"), before, "B has no new test");
  assert(ui.location() === `/custom-tests/s/${own.code}`, "still on the landing");
});

await step("a session that ran out: Add to my tests sends to login and back to this link at the button", async () => {
  const t = await sharedTest("SSC MTS · Expired · 3 Q");
  const ui = mountAs("studentB", `/custom-tests/s/${t.code}`);
  const take = await ui.waitFor(() => ui.queryByRole("button", { name: "Add to my tests & start" }), { label: "the primary" });
  ui.client.failNext("custom_test_accept", { code: "28000", message: "Sign in to use custom tests.", details: "", hint: "" });
  ui.click(take);
  await ui.waitFor(() => (ui.location() ?? "").startsWith("/student-auth"), { label: "the login page" });
  eq(ui.location(), `/student-auth?returnTo=${encodeURIComponent(`/custom-tests/s/${t.code}#take`)}`, "login, then back to the button");
  assert(!ui.text().includes("Something went wrong"), "not the unexpected-error words");
});

await step("a second device: the link offers B's existing copy, and accepting twice on two tabs makes one copy", async () => {
  const t = await sharedTest("SSC MTS · Two tabs · 3 Q");
  // Two tabs press at the same moment.
  const [a, b] = await Promise.all([
    world.call("studentB", "custom_test_accept", { p_code: t.code }),
    world.call("studentB", "custom_test_accept", { p_code: t.code }),
  ]);
  assert(a.ok && b.ok && a.id === b.id, `one copy for both tabs: ${JSON.stringify([a, b])}`);
  eq((await one("select count(*)::int as n from public.custom_tests where shared_from = $1", [t.id])).n, 1, "one copy in the database");
  const ui = mountAs("studentB", `/custom-tests/s/${t.code}`);
  const open = await ui.waitFor(() => ui.queryByRole("link", { name: "Open my copy" }), { label: "the second device's Open my copy" });
  eq(open.getAttribute("href"), `/custom-tests/${a.id}`, "to that copy");
});

await step("the copy is independent: renames and deletes on either side leave the other alone", async () => {
  const t = await sharedTest("SSC MTS · Independent · 3 Q");
  const copy = await world.call("studentB", "custom_test_accept", { p_code: t.code });
  await world.call("studentA", "custom_test_update", { p_test_id: t.id, p_patch: { name: "A renamed it" } });
  eq((await testRow(copy.id)).name, "SSC MTS · Independent · 3 Q", "B's copy keeps its name");
  await world.call("studentB", "custom_test_update", { p_test_id: copy.id, p_patch: { name: "B renamed it" } });
  eq((await testRow(t.id)).name, "A renamed it", "A's test keeps its own");
  await world.call("studentA", "custom_test_delete", { p_test_id: t.id });
  const kept = await testRow(copy.id);
  assert(kept && kept.shared_from === null, "B's copy stays when A deletes theirs");
  const ui = mountAs("studentB", `/custom-tests/${copy.id}`);
  await ui.waitFor(() => ui.text().includes("B renamed it"), { label: "B's copy still opens" });
  assert(ui.queryByRole("button", { name: "Start test" }), "and can be taken");
});

await step("rename: 81 characters cannot be saved, 80 can; emoji and HTML stay text on the page, in the tab title and on the landing", async () => {
  const t = await sharedTest("SSC MTS · Rename me · 3 Q");
  const ui = mountAs("studentA", `/custom-tests/${t.id}`);
  await openRename(ui);
  const input = await ui.waitFor(() => ui.getByLabel("Name"), { label: "the name field" });
  ui.type(input, "x".repeat(81));
  await ui.waitFor(() => within(ui, dialog(ui), "button", "Save").disabled, { label: "81 characters cannot be saved" });
  ui.type(input, "y".repeat(80));
  await ui.waitFor(() => !within(ui, dialog(ui), "button", "Save").disabled, { label: "80 can" });
  const HOSTILE = `<img src=x onerror="window.__ctPwned=1"> Maths 😀 <b>drill</b>`;
  ui.type(input, HOSTILE);
  ui.click(within(ui, dialog(ui), "button", "Save"));
  await ui.waitFor(async () => (await testRow(t.id)).name === HOSTILE, { label: "saved exactly as typed" });
  const h1 = await ui.waitFor(() => [...ui.document.querySelectorAll("h1")].find((h) => h.textContent.includes("Maths 😀")), { label: "the heading" });
  assert(h1.textContent.includes(HOSTILE), `the heading shows the name as text: ${h1.textContent}`);
  assert(!h1.querySelector("img, b"), "no element was made from the name");
  await ui.waitFor(() => ui.document.title.includes(HOSTILE), { label: "the tab title carries the name as text" });
  assert(!ui.window.__ctPwned, "nothing in the name ran");

  const landing = mountAs("studentB", `/custom-tests/s/${t.code}`);
  const card = await landing.waitFor(() => [...landing.document.querySelectorAll("article h2")].find((h) => h.textContent.includes("Maths 😀")), { label: "the landing's card" });
  eq(card.textContent, HOSTILE, "the landing shows the name as text");
  assert(!card.querySelector("img, b"), "no element on the landing either");
  assert(!landing.document.title.includes("<img"), "the landing's tab title never carries the name");
});

await step("Change mode or time after the admin lowered the most minutes: the saved clock is held to it and Save works", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Long clock · 5 Q", name_auto: false, count: 5, timing: { kind: "total", seconds: 1800 } }),
  });
  await world.setSettings({ max_minutes: 10 });
  try {
    const ui = mountAs("studentA", `/custom-tests/${t.id}`);
    await ui.waitFor(() => ui.queryByRole("button", { name: "Change mode or time" }));
    ui.click("Change mode or time");
    await ui.waitFor(() => dialog(ui)?.textContent.includes("Exam mode"), { label: "the dialog" });
    ui.click(ui.getByText("Practice mode"));
    ui.click(within(ui, dialog(ui), "button", "Save"));
    await ui.waitFor(async () => (await testRow(t.id)).mode === "practice", { label: "the change saved" });
    const row = await testRow(t.id);
    assert(row.timing === "total" && row.total_seconds <= 600, `the clock is within today's 10 minutes: ${row.total_seconds}`);
    assert(!ui.text().includes("Something went wrong"), "no failure to explain");
  } finally {
    await world.setSettings({ max_minutes: 300 });
  }
});

// The suite builds more than 20 tests today; the daily limit is not what the steps below are about.
await world.sql("delete from public.custom_test_quota");

/** The server's clock runs `ms` ahead of the phone's: every time it hands back, at any depth, moves by that much. */
function skewServer(client, ms) {
  const real = client.rpc;
  const move = (v) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v) + ms).toISOString() : v);
  const fix = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(fix);
    for (const [k, v] of Object.entries(o)) {
      if (["server_now", "deadline_at", "section_deadline_at"].includes(k)) o[k] = move(v);
      else fix(v);
    }
  };
  client.rpc = async (fn, args) => {
    const result = await real.call(client, fn, args);
    fix(result.data);
    return result;
  };
}

await step("the Resume clock on a phone whose clock is 5 minutes behind the server's counts the server's time (UX 4.13)", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Skewed clock · 3 Q", name_auto: false, count: 3, timing: { kind: "total", seconds: 600 } }),
  });
  await world.call("studentA", "custom_test_start", { p_test_id: t.id });
  const client = world.supabase("studentA");
  skewServer(client, 5 * 60000);
  const ui = mountAs("studentA", `/custom-tests/${t.id}`, { client });
  const { line } = await ui.waitFor(() => resumeBlock(ui, /^0 of 3 answered · \d+:\d\d left$/), { label: "Resume with a clock" });
  const [, m, s] = line.textContent.match(/(\d+):(\d\d) left/);
  const left = Number(m) * 60 + Number(s);
  assert(left <= 600 && left >= 590, `the server has about 10:00 left, the button says ${m}:${s} (the phone's clock alone would say about 15:00)`);
});

await step("the Resume clock at zero while the page is open: the sitting is filed and the button becomes Same questions again", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · One minute · 3 Q", name_auto: false, count: 3, timing: { kind: "total", seconds: 60 } }),
  });
  const s = await world.call("studentA", "custom_test_start", { p_test_id: t.id });
  // The deadline passed 3 s ago; the server files it once its 15 s late window has gone too.
  await world.backdate(s.attempt.id, 63);
  const ui = mountAs("studentA", `/custom-tests/${t.id}`);
  await ui.waitFor(() => resumeBlock(ui, /^0 of 3 answered · 0:00 left$/), { label: "Resume at 0:00" });
  await ui.waitFor(() => ui.queryByRole("button", { name: "Same questions again" }), { label: "filed, and offered again", timeout: 25000 });
  const row = await one("select submitted_at, filed_by from public.custom_test_attempts where id = $1", [s.attempt.id]);
  assert(row.submitted_at && row.filed_by === "clock", "the clock filed it");
  assert(ui.queryByRole("link", { name: /^Try 1 · Today · 0 correct, 0 wrong, 3 skipped/ }), "its result is listed");
});

await step("the feature switched off: the landing says paused to a guest and a student; nothing is deleted", async () => {
  const t = await sharedTest("SSC MTS · Paused landing · 3 Q");
  const before = (await one("select count(*)::int as n from public.custom_tests")).n;
  await world.setSettings({ enabled: false });
  try {
    for (const who of ["guest", "studentB"]) {
      const ui = mountAs(who, `/custom-tests/s/${t.code}`);
      await ui.waitFor(() => ui.text().includes("Custom tests are paused right now."), { label: `paused for ${who}` });
      assert(ui.text().includes("Your saved tests and results are safe and will be back."), "the second sentence");
      assert(!ui.queryByRole("button", { name: "Add to my tests & start" }), "nothing to take");
    }
    eq((await one("select count(*)::int as n from public.custom_tests")).n, before, "every saved test is still there");
    eq((await testRow(t.id)).share_code, t.code, "and its link is kept for when it is back");
  } finally {
    await world.setSettings({ enabled: true });
  }
});

await step("the feature switched off after the settings were read: the link's own read says paused, never 'Sharing is paused'", async () => {
  const t = await sharedTest("SSC MTS · Paused late · 3 Q");
  const client = world.supabase("studentB");
  const held = client.hold("custom_test_shared");
  const ui = mountAs("studentB", `/custom-tests/s/${t.code}`, { client });
  try {
    // The settings say on; the link's read is still on its way.
    await ui.waitFor(() => client.calls.some((c) => c.name === "custom_test_shared"), { label: "the link is being read" });
    await world.setSettings({ enabled: false });
    held.release();
    await ui.waitFor(() => ui.text().includes("Custom tests are paused right now."), { label: "the feature-paused page" });
    assert(!ui.text().includes("Sharing is paused right now."), "not the sharing-paused words");
    assert(ui.queryByRole("link", { name: "Back to the Exam Library" }), "the way back to the library");
  } finally {
    held.release();
    await world.setSettings({ enabled: true });
  }
});

await step("Share on the test page: WhatsApp carries the copy deck's message and the link, Copy link the link alone", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Share words · 4 Q", name_auto: false, count: 4, timing: { kind: "total", seconds: 240 } }),
  });
  const ui = mountAs("studentA", `/custom-tests/${t.id}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "Share" }));
  ui.click("Share");
  const copy = await ui.waitFor(() => ui.queryByRole("button", { name: "Copy link" }), { label: "the share popover" });
  const code = (await testRow(t.id)).share_code;
  const link = `http://localhost/custom-tests/s/${code}`;
  const wa = [...ui.document.querySelectorAll("a")].find((a) => a.textContent.trim() === "WhatsApp");
  eq(decodeURIComponent(new URL(wa.href).searchParams.get("text") ?? ""), `Try this SSC MTS test I made on MockSetu: 4 questions, 4 min. ${link}`, "the WhatsApp message");
  assert(wa.getAttribute("target") === "_blank" && /noopener/.test(wa.getAttribute("rel") ?? ""), "WhatsApp opens apart from the page");
  ui.click(copy);
  await ui.waitFor(() => ui.clipboard.length > 0, { label: "copied" });
  eq(ui.clipboard.at(-1), link, "Copy link copies the link alone");
  await world.call("studentA", "custom_test_delete", { p_test_id: t.id });
});

await step("Delete with a sitting still open: the test and the open sitting both go, and the page leaves for the hub", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Open then deleted · 3 Q", name_auto: false, count: 3, timing: { kind: "total", seconds: 600 } }),
  });
  const s = await world.call("studentA", "custom_test_start", { p_test_id: t.id });
  const ui = mountAs("studentA", `/custom-tests/${t.id}`);
  await ui.waitFor(() => resumeBlock(ui, /^0 of 3 answered/), { label: "Resume" });
  ui.click(ui.getByRole("button", { name: "More actions" }));
  ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Delete" })));
  await ui.waitFor(() => dialog(ui)?.textContent.includes("Delete this test? Its results go too."), { label: "the confirmation" });
  ui.click(within(ui, dialog(ui), "button", "Delete"));
  await ui.waitFor(() => ui.location() === "/custom-tests", { label: "back to the hub" });
  eq(await testRow(t.id), undefined, "the test is gone");
  eq(await one("select id from public.custom_test_attempts where id = $1", [s.attempt.id]), undefined, "the open sitting went with it");
  const again = await world.call("studentA", "custom_test_start", { p_test_id: t.id });
  eq(again.reason, "not_found", "and cannot be resumed from anywhere");
});

await step("Change mode or time at the bounds: over the most is held to it and saved; under one minute is one minute", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Bounds · 5 Q", name_auto: false, count: 5, timing: { kind: "total", seconds: 300 } }),
  });
  try {
    for (const [typed, want] of [["301", 300], ["0", 1]]) {
      const ui = mountAs("studentA", `/custom-tests/${t.id}`);
      await ui.waitFor(() => ui.queryByRole("button", { name: "Change mode or time" }));
      ui.click("Change mode or time");
      await ui.waitFor(() => dialog(ui)?.textContent.includes("Set my own"), { label: "the dialog" });
      ui.click(ui.getByText("Set my own"));
      const minutes = await ui.waitFor(() => ui.getByLabel("Minutes"), { label: "the minute field" });
      minutes.focus();
      ui.type(minutes, typed);
      await ui.waitFor(() => minutes.value === typed, { label: `typed ${typed}` });
      ui.press("Enter", minutes);
      await ui.waitFor(() => ui.getByRole("spinbutton", { name: "Minutes" }).getAttribute("aria-valuenow") === String(want), { label: `${typed} held to ${want}` });
      if (want === 300) assert(dialog(ui).textContent.includes("300 min is the most."), "it says why");
      ui.click(within(ui, dialog(ui), "button", "Save"));
      await ui.waitFor(async () => (await testRow(t.id)).total_seconds === want * 60, { label: `${want} min saved` });
      await ui.waitFor(() => !dialog(ui), { label: "the dialog closes" });
      assert(!ui.text().includes("Something went wrong"), "no failure");
      ui.unmount();
    }
  } finally {
    await world.call("studentA", "custom_test_delete", { p_test_id: t.id });
  }
});

await step("What's in it: six topics, then +k more shows the rest and puts focus on the first one it showed", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Many topics · 40 Q", name_auto: false, count: 40 }),
  });
  try {
    const detail = await world.call("studentA", "custom_test_get", { p_test_id: t.id });
    assert(detail.contents.length > 6, `the test spans more than six topics (${detail.contents.length})`);
    const ui = mountAs("studentA", `/custom-tests/${t.id}`);
    const section = await ui.waitFor(() => ui.queryByRole("heading", { name: "What's in it" })?.closest("section"), { label: "What's in it" });
    const chips = () => [...section.querySelectorAll("li")].filter((li) => !li.querySelector("button"));
    eq(chips().length, 6, "six first");
    const more = within(ui, section, "button", `+${detail.contents.length - 6} more`);
    more.focus();
    ui.click(more);
    await ui.waitFor(() => chips().length === detail.contents.length, { label: "every topic" });
    await ui.waitFor(() => ui.document.activeElement === chips()[6], { label: "focus on the seventh topic" });
  } finally {
    await world.call("studentA", "custom_test_delete", { p_test_id: t.id });
  }
});

await step("Stop sharing after the feature was paused: the paused words, never 'Something went wrong'; the link is left as it was", async () => {
  const t = await sharedTest("SSC MTS · Stop while paused · 3 Q");
  const ui = mountAs("studentA", `/custom-tests/${t.id}`);
  await ui.waitFor(() => ui.queryByRole("button", { name: "More actions" }));
  await world.setSettings({ enabled: false });
  try {
    ui.click(ui.getByRole("button", { name: "More actions" }));
    ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Stop sharing" }), { label: "Stop sharing" }));
    await ui.waitFor(() => ui.text().includes("Custom tests are paused right now."), { label: "the paused words" });
    assert(!ui.text().includes("Something went wrong"), "no unexplained failure");
    eq((await testRow(t.id)).share_code, t.code, "the link is as it was");
  } finally {
    await world.setSettings({ enabled: true });
  }
});

// The database counts a name in characters (code points) and drops invisible
// marks before it judges a name blank (custom_test__clean_name). The dialog
// counted UTF-16 units, so 79 letters and an emoji (80 characters) could not
// be saved, and a name of zero-width spaces could, only to be refused with
// "Something went wrong".
// The suite has built 20 tests today by now; the daily limit is not what this is about.
await world.sql("delete from public.custom_test_quota");

await step("rename: blank and invisible-only names cannot be saved; 80 characters with an emoji can, 81 cannot", async () => {
  const t = await sharedTest("SSC MTS · Count me · 3 Q");
  const ui = mountAs("studentA", `/custom-tests/${t.id}`);
  await openRename(ui);
  const input = await ui.waitFor(() => ui.getByLabel("Name"), { label: "the name field" });
  const save = () => within(ui, dialog(ui), "button", "Save");
  for (const [label, typed] of [["blank", ""], ["spaces", "   "], ["zero-width spaces", "​​​"], ["a Hangul filler", "ㅤ"]]) {
    ui.type(input, typed);
    await ui.waitFor(() => save().disabled, { label: `${label} cannot be saved` });
  }
  ui.type(input, `${"x".repeat(80)}😀`);
  await ui.waitFor(() => save().disabled, { label: "81 characters with an emoji cannot be saved" });
  const EIGHTY = `${"y".repeat(79)}😀`;
  ui.type(input, EIGHTY);
  await ui.waitFor(() => !save().disabled, { label: "80 characters with an emoji can" });
  assert(dialog(ui).textContent.includes("80/80"), `the count says 80: ${dialog(ui).textContent}`);
  ui.click(save());
  await ui.waitFor(async () => (await testRow(t.id)).name === EIGHTY, { label: "saved as typed" });
  await ui.waitFor(() => !dialog(ui), { label: "the dialog closes" });
});

// UX 5, "Slow (> 8 s) | Under any skeleton". Until the settings and the
// account are known both pages show only a skeleton, and it never said
// anything however long the wait: now the slow line, and a Try again that
// asks for the settings again.
await step("slow settings: the test page's and the landing's skeletons say so after 8 s, and Try again asks again", async () => {
  const t = await sharedTest("SSC MTS · Slow start · 3 Q");
  const settingsReads = (c) => c.reads.filter((r) => r.table === "app_settings").length;
  // One page at a time: the mounts share one document, and a Try again found
  // on the page would otherwise be the other page's.
  for (const [user, url, label, arrived] of [
    ["studentA", `/custom-tests/${t.id}`, "the test page", (ui) => ui.text().includes("SSC MTS · Slow start · 3 Q") && ui.queryByRole("button", { name: "Start test" })],
    ["studentB", `/custom-tests/s/${t.code}`, "the landing", (ui) => ui.text().includes("Add to my tests & start")],
  ]) {
    const c = world.supabase(user);
    const held = c.hold("from:app_settings");
    const ui = mountAs(user, url, { client: c });
    try {
      const retry = await ui.waitFor(
        () => ui.text().includes("Still loading — your connection seems slow.") && ui.queryByRole("button", { name: "Try again" }),
        { label: `${label}: the slow line`, timeout: 12000 },
      );
      const before = settingsReads(c);
      ui.click(retry);
      await ui.waitFor(() => settingsReads(c) > before, { label: `${label}: the settings asked for again` });
    } finally {
      held.release();
    }
    await ui.waitFor(() => arrived(ui), { label: `${label}, once the settings arrive` });
    while (mounted.length) mounted.pop().unmount();
  }
});

await step("an open sitting after a paper was taken down: Resume counts the questions it will ask, as the runner does", async () => {
  const t = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({ name: "SSC MTS · Open, paper gone · 4 Q", name_auto: false, count: 4, timing: { kind: "none" }, scope: world.scope({ papers: [world.ids.papers.mts2, world.ids.papers.mts3] }), pinned: PINNED }),
  });
  assert(t.ok, `create: ${JSON.stringify(t)}`);
  await world.call("studentA", "custom_test_start", { p_test_id: t.id });
  await world.unpublish("mts1");
  try {
    const ui = mountAs("studentA", `/custom-tests/${t.id}`);
    const { line } = await ui.waitFor(() => resumeBlock(ui, /answered/), { label: "Resume" });
    eq(line.textContent.trim(), "0 of 2 answered", "the 2 of mts1 are not asked: 0 of 2, not 0 of 4");
    while (mounted.length) mounted.pop().unmount();
  } finally {
    await world.publish("mts1");
    await world.call("studentA", "custom_test_delete", { p_test_id: t.id });
  }
});

console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed) {
  console.log("\n  Failures:");
  for (const f of failures) console.log(`   • ${f.name}\n     ${f.error}`);
}
await world.close();
process.exit(failed ? 1 : 0);
