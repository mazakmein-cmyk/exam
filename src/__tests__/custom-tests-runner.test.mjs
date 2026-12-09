/**
 * custom-tests-runner.test.mjs — the custom-test runner
 * (/custom-tests/:testId/attempt/:attemptId), driven as a student would,
 * against the REAL SQL.
 *
 *   [1] exam mode: answer, mark, clear, Save & Next, the palette (names,
 *       legend, a jump); the answers reach the database in the simulator's
 *       shapes after the 3 s debounce; a failed save shows the offline chip and
 *       keeps the answer on the phone; a reload resumes on the same question
 *       with the same order and re-sends what was kept; the submit dialog's
 *       counts and "Go to it"; submit lands on the result, and the database
 *       holds the graded sitting
 *   [2] practice mode: Skip › / Check answer / Checking… (options locked) /
 *       Next question ›; a right and a wrong verdict with their words, the
 *       question locked; a failed check shows the amber band and Try again
 *       works ("Saved" and its tick after the offline spell); an unchecked answer is
 *       graded at submit
 *   [3] a timed sitting backdated past its deadline goes to the result,
 *       filed by the clock
 *   [4] the clock reaching zero: "Time's up. Submitting your answers…", then
 *       the result; offline at that moment, the state table's words and
 *       Try again
 *   [5] sectional timing: Save & Next at a section's end asks Finish section;
 *       the section screen names the next section with its running clock; the
 *       finished tab is locked; a backdated section moves on by the clock
 *   [6] a question whose paper is unpublished before the start is not asked;
 *       at 1280 px the palette is a column; offline at submit the dialog says
 *       so and keeps the answers
 *   [7]–[14] the hostile review's attacks: never losing an answer (reload
 *       inside the debounce, hidden page, storage full, offline reloads), the
 *       clock (skew, hidden, the 5- and 1-minute words, time up mid-save or
 *       offline), submit (double tap, another tab), sectional (clocks run out
 *       while away or offline, a lost Finish section, an empty section),
 *       practice (lost replies, timeouts, refusals, multi and numeric,
 *       another tab), leaving (useBlocker under a data router), focus coming
 *       back from every dialog and the sheet, and the 320 px thumb bar
 *   [10] also: with a timer for each section the palette holds "Submit whole
 *       test" before the last section (owner's ruling, 2026-12-09); its dialog
 *       names the sections not opened yet, the server grades them as skipped,
 *       the section's timer running out closes it, and the last section and a
 *       test with one timer or none keep the one "Submit test"
 *
 * Harness: helpers/customTestsWorld.mjs (the real migrations in PGlite, a
 * seeded bank, a supabase-js shaped client per user) and
 * helpers/customTestsScreen.mjs (the real sources bundled with esbuild,
 * mounted in jsdom). Prints SKIP and exits 0 without PGlite, jsdom or esbuild.
 * Run: node src/__tests__/custom-tests-runner.test.mjs
 */

import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld, NETWORK_ERROR } from "./helpers/customTestsWorld.mjs";

// The real app routes with createBrowserRouter, so the runner's LeaveGuard
// (useBlocker) only works under a data router. mountScreen's MemoryRouter is
// not one: this entry mounts the runner the way App.tsx does, in memory.
const DATA_ROUTER_APP = `
import { useState } from "react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import CustomTestRunner from "@/pages/CustomTestRunner";
import { CT_ROUTE_PATTERNS } from "@/lib/customTests/routes";
const Marker = () => {
  const loc = useLocation();
  return <div data-ct-route="*" data-ct-path={loc.pathname}>Route {loc.pathname}</div>;
};
export default function DataRouterApp({ url, onRouter }: { url: string; onRouter: (r: unknown) => void }) {
  const [router] = useState(() => {
    const r = createMemoryRouter(
      [{ path: CT_ROUTE_PATTERNS.attempt, element: <CustomTestRunner /> }, { path: "*", element: <Marker /> }],
      { initialEntries: ["/custom-tests", url], initialIndex: 1 },
    );
    onRouter(r);
    return r;
  });
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
`;

let bundle;
try {
  bundle = await bundleScreens({
    name: "runner",
    entries: {
      Runner: "src/pages/CustomTestRunner.tsx",
      DataRouterApp: { code: DATA_ROUTER_APP },
      Blank: { code: "export default function Blank() { return null; }" },
      runnerText: "src/components/customTests/runner/runnerText.ts#*",
    },
  });
} catch (e) {
  console.log(`\n  ❌ the runner did not bundle: ${e?.message ?? e}`);
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log("\n  ⏭  SKIP — this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  process.exit(0);
}
// Every step builds its own tests: lift the daily and saved limits out of the way.
await world.setSettings({ max_tests_per_day: 200, max_saved: 500 });

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
let ui = null;
/** CT_RUNNER_ONLY="text" runs only the steps whose name contains it (while working on one). */
const ONLY = process.env.CT_RUNNER_ONLY ?? "";
/** Undone after every step, pass or fail: a shifted clock, a patched prototype, a second React root. */
const cleanups = [];
async function step(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 60 s")), 60000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
  } finally {
    clearTimeout(timer);
    // TanStack Query's onlineManager heard any "offline" a step sent, and only
    // listens while a QueryClient is mounted: say "online" before unmounting, or
    // every later screen's queries stay paused.
    try {
      ui?.setOnline(true);
    } catch {}
    while (cleanups.length) {
      try {
        await cleanups.pop()();
      } catch (e) {
        console.log(`     (cleanup: ${e?.message ?? e})`);
      }
    }
    ui?.unmount();
    ui = null;
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

// customTestsScreen's accessibleName reaches for CSS.escape on any element
// with an id (Radix and useId give them out); jsdom has no CSS global.
globalThis.CSS ??= { escape: (v) => String(v).replace(/[^\w-]/g, (c) => `\\${c}`) };

const { ctRoutes, CT_ROUTE_PATTERNS } = bundle;
const ROUTES = { [CT_ROUTE_PATTERNS.attempt]: "Runner" };
const N = world.ids.nodes;
const MATHS = "Numerical and Mathematical Ability";
const REASONING = "Reasoning Ability and Problem Solving";
const GA = "General Awareness";

/** The header's "Saved" chip: the word and a Check icon (decision 3: marks are icons, never a typed ✓). */
const savedChip = () => [...ui.document.querySelectorAll("[role=status]")].some((el) => el.textContent.trim() === "Saved" && el.querySelector("svg"));

function mountRunner(testId, attemptId, { client, storage, width = 360 } = {}) {
  ui = mountScreen(bundle, {
    supabase: client ?? world.supabase("studentA"),
    url: ctRoutes.attempt(testId, attemptId),
    routes: ROUTES,
    width,
    storage,
  });
  return ui;
}

async function create(client, input) {
  const { data, error } = await client.rpc("custom_test_create", { p_test: world.createInput(input) });
  assert(!error && data?.ok, `custom_test_create: ${JSON.stringify(error ?? data)}`);
  return data;
}

const attemptRow = async (id) =>
  (await world.sql(
    "select answers, submitted_at, correct, wrong, skipped, total, unavailable, section_index, filed_by from public.custom_test_attempts where id = $1",
    [id],
  ))[0];

const qOf = (k, n) => ui.waitFor(() => ui.text().includes(`Q ${k} of ${n}`), { label: `"Q ${k} of ${n}"`, timeout: 8000 });
const strip = (html) => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const snippet = (q) => strip(q.text).slice(0, 24);
const letter = (i) => String.fromCharCode(65 + Number(i));

/** The answer control of "Question n": its option inputs, or its typed field. */
function controls(n) {
  const field = ui.document.querySelector(`input[aria-label="Question ${n}, your answer"]`);
  if (field) return { field };
  const group = ui.document.querySelector(`[aria-label="Question ${n}"]`);
  assert(group, `no answer control for Question ${n}; page: ${ui.text().slice(0, 300)}`);
  return { inputs: [...group.querySelectorAll("input")] };
}
/** Answer "Question n" with a value in the simulator's shape. */
function answerWith(n, value) {
  const { field, inputs } = controls(n);
  if (field) return ui.type(field, String(value));
  const want = (Array.isArray(value) ? value : [value]).map(String);
  inputs.forEach((input, i) => {
    if (input.checked !== want.includes(String(i))) ui.click(input);
  });
}
/** What "Question n" shows as chosen, in the simulator's shape. */
function shownAnswer(n) {
  const { field, inputs } = controls(n);
  if (field) return field.value;
  const on = inputs.map((input, i) => (input.checked ? String(i) : null)).filter((v) => v !== null);
  return inputs[0]?.type === "checkbox" ? on : on[0] ?? null;
}
const button = (name) => ui.getByRole("button", { name });
const tile = (name) => ui.getByRole("button", { name });
/** The dialog's own button (the palette may hold one with the same name). */
const inDialog = (name) => ui.getAllByRole("button", { name }).find((b) => b.closest("[role=alertdialog]"));

// ─── Attack helpers ─────────────────────────────────────────────────────────

/** A seeded single-choice question with a topic, from one paper and subject. */
const singleFrom = (paper, subject, skip = 0) =>
  world.questions.filter((q) => q.paper === paper && q.subject === subject && q.family === "single" && !q.excluded && q.topic)[skip];

/** Seconds on the header's clock, or null when it shows none. */
function clockSeconds() {
  const t = ui.document.querySelector("[role=timer]");
  const m = /(\d+):(\d\d)/.exec(t?.textContent ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** The request reaches the server and runs, but its reply is lost on the way back. */
function dropReplies(client, name, times = 1) {
  const real = client.rpc;
  let left = times;
  client.rpc = async (fn, args) => {
    const result = await real.call(client, fn, args);
    if (fn === name && left > 0) {
      left--;
      return { data: null, error: NETWORK_ERROR, status: 400, statusText: "Bad Request" };
    }
    return result;
  };
}

/** The server's clock runs `ms` ahead of the phone's: every time it hands back moves by that much. */
function skewServer(client, ms) {
  const real = client.rpc;
  const move = (v) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v) + ms).toISOString() : v);
  const fix = (o) => {
    if (!o || typeof o !== "object") return;
    for (const k of ["server_now", "deadline_at", "section_deadline_at", "started_at"]) if (k in o) o[k] = move(o[k]);
  };
  client.rpc = async (fn, args) => {
    const result = await real.call(client, fn, args);
    if (result.data && typeof result.data === "object") {
      fix(result.data);
      fix(result.data.attempt);
    }
    return result;
  };
}

/**
 * Time passes for the phone and the database alike (PGlite reads Date.now).
 * Undone after the step.
 */
function advanceClocks(ms) {
  const real = Date.now;
  const before = globalThis.__ctShift ?? 0;
  globalThis.__ctShift = before + ms;
  if (!globalThis.__ctRealNow) {
    globalThis.__ctRealNow = real;
    Date.now = () => globalThis.__ctRealNow() + (globalThis.__ctShift ?? 0);
  }
  if (!cleanups.includes(resetClocks)) cleanups.push(resetClocks);
}
function resetClocks() {
  if (globalThis.__ctRealNow) Date.now = globalThis.__ctRealNow;
  delete globalThis.__ctRealNow;
  delete globalThis.__ctShift;
}

/** The verdict rows: which option is "Your answer" and which is "Answer". */
function verdictRows() {
  const ol = ui.document.querySelector('ol[aria-label="Options"]');
  if (!ol) return null;
  // Each tag is a span of its own; the row's run-on text ("…ga.1Answer") has no
  // word boundary before the tag to find it by.
  return [...ol.children].map((li) => {
    const tags = [...li.querySelectorAll("span")].map((el) => el.textContent.trim());
    // A right pick carries one tag, "Your answer", on a green row (review finding 8:
    // "Your answer" and "Answer" side by side said the same thing twice). So a row
    // is the key when it says "Answer" or is drawn green (the success hue, 152 69% 31%).
    const green = /152_69%_31%/.test(li.className);
    return { mine: tags.includes("Your answer"), key: tags.includes("Answer") || green };
  });
}

/** Everything said through the runner's polite live regions, in order. */
function listenToLiveRegions() {
  const said = [];
  const seen = new WeakSet();
  const read = () => {
    for (const region of ui.document.querySelectorAll('[aria-live="polite"]')) {
      for (const node of region.querySelectorAll("*")) {
        if (seen.has(node) || !node.textContent.trim() || node.children.length) continue;
        seen.add(node);
        said.push(node.textContent.trim());
      }
    }
  };
  const observer = new ui.window.MutationObserver(read);
  observer.observe(ui.document.body, { childList: true, subtree: true, characterData: true });
  read();
  cleanups.push(() => observer.disconnect());
  return said;
}

const submitCalls = (client) => client.calls.filter((c) => c.name === "custom_test_submit").length;

// ─── [1] exam mode ──────────────────────────────────────────────────────────
console.log("\n[1] exam mode");
await step("answer, mark, clear, Save & Next, the palette; saved in the simulator's shapes; reload resumes; submit grades", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 6, start: true, timing: { kind: "total", seconds: 1200 } });
  const testId = made.id;
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  eq(qs.length, 6, "six questions drawn");
  const key = (i) => world.keyOf(qs[i].id);
  const wrong = (i) => world.wrongAnswerFor(qs[i].id);

  const client = world.supabase("studentA");
  mountRunner(testId, attemptId, { client });
  await qOf(1, 6);
  const page = ui.text();
  assert(page.includes("SSC MTS · Practice"), "the test's name in the header");
  assert(/(19:\d\d|20:00)/.test(page), `the clock in the header, mm:ss; page: ${page.slice(0, 200)}`);
  // UX 12 rule 5: a number says what it counts — the clock reads "19:59 left".
  assert(/(19:\d\d|20:00)\s*left/.test(page), `the clock says "left"; page: ${page.slice(0, 200)}`);
  // The flag says why (rule 5), in the submit dialog's words (rule 2).
  assert(ui.queryByRole("button", { name: "Mark for review" }), "Mark for review, not a bare Mark");
  assert(page.includes(snippet(qs[0])), "Q1 is the first question of the sitting");
  assert(ui.queryByRole("navigation", { name: "Sections" }) === null, "one section: no tab row");

  // Q1: right, and marked for review.
  answerWith(1, key(0));
  await ui.waitFor(() => JSON.stringify(shownAnswer(1)) === JSON.stringify(key(0)), { label: "Q1 shows the answer" });
  const leave = new ui.window.Event("beforeunload", { cancelable: true });
  ui.window.dispatchEvent(leave);
  assert(leave.defaultPrevented, "an unsaved answer arms the beforeunload guard");
  ui.click("Mark for review");
  await ui.waitFor(() => ui.queryByRole("button", { name: "Marked for review" })?.getAttribute("aria-pressed") === "true", { label: "Mark → Marked, pressed" });

  // Q2: answered, then cleared.
  ui.click("Save & Next");
  await qOf(2, 6);
  answerWith(2, wrong(1));
  await ui.waitFor(() => !button("Clear").disabled, { label: "Clear on once answered" });
  ui.click("Clear");
  await ui.waitFor(() => button("Clear").disabled && (shownAnswer(2) === null || shownAnswer(2) === "" || (Array.isArray(shownAnswer(2)) && shownAnswer(2).length === 0)), { label: "Q2 cleared" });

  // Q3 wrong, Q4 right.
  ui.click("Save & Next");
  await qOf(3, 6);
  answerWith(3, wrong(2));
  ui.click("Save & Next");
  await qOf(4, 6);
  answerWith(4, key(3));

  // The palette: names, legend counts, then a jump to Q6.
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "the palette sheet" });
  tile("Question 1, answered, marked for review");
  tile("Question 2, skipped");
  tile("Question 3, answered");
  tile("Question 5, not visited");
  // Answered counts every answered question, marked or not (Q1, Q3, Q4): the
  // number the submit dialog gives ([9] pins the two agreeing).
  const legend = ui.getByRole("list", { name: "Legend" }).textContent.replace(/\s+/g, " ");
  for (const part of ["Answered3", "Marked1", "Skipped1", "Not visited2"]) assert(legend.replace(/ /g, "").includes(part.replace(/ /g, "")), `legend has ${part}: ${legend}`);
  assert(ui.text().includes("Submit test"), "the palette's foot is Submit test");
  ui.click(tile("Question 6, not visited"));
  await qOf(6, 6);
  await ui.waitFor(() => !ui.text().includes("Question palette"), { label: "the sheet closes on a jump" });

  // Everything so far went on the question changes; Q6 waits for the debounce.
  answerWith(6, key(5));
  const early = await attemptRow(attemptId);
  assert(!early.answers[qs[5].id], "Q6 is not sent before the 3 s debounce");
  await ui.waitFor(async () => {
    const row = await attemptRow(attemptId);
    return JSON.stringify(row.answers[qs[5].id]?.a) === JSON.stringify(key(5));
  }, { label: "Q6 saved after the debounce", timeout: 8000 });
  const row = await attemptRow(attemptId);
  eq(row.answers[qs[0].id].a, key(0), "Q1 in the simulator's shape");
  eq(row.answers[qs[0].id].m, true, "Q1 marked");
  eq(row.answers[qs[1].id].a ?? null, null, "Q2 cleared (sent as null)");
  eq(row.answers[qs[1].id].v, true, "Q2 visited");
  eq(row.answers[qs[2].id].a, wrong(2), "Q3 wrong answer as given");
  eq(row.answers[qs[3].id].a, key(3), "Q4");
  assert(!row.answers[qs[4].id], "Q5 untouched");

  // Saves now fail: Q5 is answered on the phone only, and the chip says so.
  client.failNext("custom_test_save", NETWORK_ERROR, 50);
  ui.click("Prev");
  await qOf(5, 6);
  answerWith(5, key(4));
  ui.click("Save & Next");
  await qOf(6, 6);
  await ui.waitFor(() => ui.text().includes("Offline · answers kept on this phone"), { label: "the offline chip" });
  // At 360 the chip is a strip of its own under the header: the test's name stays on screen.
  {
    const h1 = ui.document.querySelector("header h1");
    const shown = ui.text();
    const headerText = (h1?.textContent ?? "").trim();
    assert(h1 && !/\bsr-only\b/.test(h1.className), "the name is not hidden while offline");
    assert(headerText && shown.indexOf(headerText.split(" ")[0]) < shown.indexOf("Offline · answers kept"), "the name, then the chip under it");
    const strip = [...ui.document.querySelectorAll("header [role=status] p")].find((p) => p.textContent.includes("Offline"));
    assert(strip && /\bwhitespace-nowrap\b/.test(strip.className) && /\bh-8\b/.test(strip.className), "one line, 32 px, under the name");
  }
  const kept = ui.window.localStorage.getItem(`ct-att-${attemptId}`);
  assert(kept && JSON.parse(kept).pending[qs[4].id], "Q5 is kept on the phone");
  assert(!(await attemptRow(attemptId)).answers[qs[4].id], "Q5 has not reached the database");

  // A reload: same question, same order, the kept answer re-sent.
  ui.unmount();
  mountRunner(testId, attemptId, { storage: { [`ct-att-${attemptId}`]: kept } });
  await qOf(6, 6);
  eq(shownAnswer(6), key(5), "Q6 shows its saved answer after the reload");
  await ui.waitFor(async () => JSON.stringify((await attemptRow(attemptId)).answers[qs[4].id]?.a) === JSON.stringify(key(4)), {
    label: "the kept Q5 re-sent on resume",
    timeout: 8000,
  });
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette after reload" });
  ui.click(tile("Question 1, answered, marked for review"));
  await qOf(1, 6);
  assert(ui.text().includes(snippet(qs[0])), "the same question order after the reload");
  eq(shownAnswer(1), key(0), "Q1's answer is back");
  assert(ui.queryByRole("button", { name: "Marked for review" }), "Q1 still marked");

  // Submit from the last question: the dialog's counts, then "Go to it".
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette, back to Q6" });
  ui.click(tile("Question 6, answered"));
  await qOf(6, 6);
  // UX 12 rules 5 and 11: on the last question the primary says what it does.
  assert(!ui.queryByRole("button", { name: "Save & Next" }), "no Save & Next on the last question");
  ui.click("Submit test");
  await ui.waitFor(() => ui.text().includes("Submit your test?"), { label: "Submit test on the last question opens Submit" });
  const dialog = ui.text();
  for (const line of ["Answered 5", "Not answered 1 Go to it", "Marked for review 1 Go to it", "You can't change answers after this."]) {
    assert(dialog.includes(line), `dialog has "${line}"; dialog: ${dialog.slice(dialog.indexOf("Submit your test?"), dialog.indexOf("Submit your test?") + 300)}`);
  }
  assert(/You have \d+:\d\d left\./.test(dialog), "the time left line");
  ui.click(ui.getAllByRole("button", { name: "Go to it" })[0]);
  await qOf(2, 6);
  assert(!ui.text().includes("Submit your test?"), "Go to it closes the dialog");

  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette for Submit" });
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => ui.text().includes("Submit your test?") && !ui.text().includes("Question palette"), { label: "the sheet's Submit opens the dialog" });
  const submit = ui.getAllByRole("button", { name: "Submit test" }).find((b) => b.closest("[role=alertdialog]"));
  ui.click(submit);
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result route", timeout: 8000 });
  eq(ui.route().path, ctRoutes.result(attemptId), "the result of this sitting");
  const graded = await attemptRow(attemptId);
  assert(graded.submitted_at, "submitted");
  eq([graded.correct, graded.wrong, graded.skipped, graded.total], [4, 1, 1, 6], "right Q1 Q4 Q5 Q6, wrong Q3, skipped Q2");
  eq(graded.filed_by, "student", "filed by the student");
  eq(ui.window.localStorage.getItem(`ct-att-${attemptId}`), null, "nothing of the sitting stays on the phone");
});

// ─── [2] practice mode ──────────────────────────────────────────────────────
console.log("\n[2] practice mode");
await step("Skip › → Check answer → Checking… → Next question ›; right, wrong, a failed check; unchecked graded at submit", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 4, mode: "practice", start: true });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const key = (i) => world.keyOf(qs[i].id);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 4);
  assert(ui.queryByRole("button", { name: "Skip ›" }), `nothing picked: Skip ›; buttons ${JSON.stringify(ui.buttons())}`);
  assert(!ui.text().includes("19:") && !ui.text().includes("20:00"), "no timer on an untimed test");
  // UX 12 rule 8: until the first check, one line says that picking does not commit and Check answer does.
  assert(ui.text().includes("Tap an answer, then Check answer to see if you're right."), "the practice line before the first check");

  // Q1 right, through Checking….
  answerWith(1, key(0));
  await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" }), { label: "an answer: Check answer" });
  const held = client.hold("custom_test_check");
  ui.click("Check answer");
  // aria-disabled, not disabled: a disabled button would drop a keyboard
  // student's focus (UX 8); [11] pins that. Presses do nothing either way.
  await ui.waitFor(() => ui.queryByRole("button", { name: "Checking…" })?.getAttribute("aria-disabled") === "true", { label: "Checking…, aria-disabled" });
  if (qs[0].family === "single") {
    const other = controls(1).inputs.findIndex((_, i) => String(i) !== String(key(0)));
    ui.click(controls(1).inputs[other]);
    await ui.sleep(30);
    eq(shownAnswer(1), key(0), "options are locked while checking");
  }
  held.release();
  await ui.waitFor(() => ui.text().includes("Correct. 1 of 1 right so far."), { label: "the right verdict" });
  assert(ui.queryByRole("button", { name: "Next question ›" }), "after the verdict: Next question ›");
  assert(!ui.text().includes("Tap an answer, then Check answer"), "the line is said once: gone after the first check");
  assert(!ui.document.querySelector('[aria-label="Question 1"] input') && !ui.document.querySelector('input[aria-label="Question 1, your answer"]'), "the options are swapped for the verdict rows");
  assert(button("Clear").disabled, "Clear is off once checked");
  assert(button("Mark for review").disabled, "a checked question is final");
  assert(ui.text().includes("SSC MTS Paper"), "the band names the source paper");

  // Q2 wrong.
  ui.click("Next question ›");
  await qOf(2, 4);
  answerWith(2, world.wrongAnswerFor(qs[1].id));
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  const k2 = key(1);
  const expected =
    qs[1].family === "numeric" || qs[1].family === "text"
      ? `Not this time — the answer is ${k2}.`
      : `Not this time — the answer is (${letter(Array.isArray(k2) ? k2[0] : k2)})`;
  await ui.waitFor(() => ui.text().includes(expected), { label: `the wrong verdict "${expected}"` });

  // Q3: the check fails once (no connection), then Try again.
  ui.click("Next question ›");
  await qOf(3, 4);
  answerWith(3, key(2));
  client.failNext("custom_test_check", NETWORK_ERROR, 1);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.text().includes("Couldn't check — no connection. Your answer is saved."), { label: "the amber band" });
  // Never a bare "Next" (UX 12 rule 5): the band's way on is named as the primary names it.
  assert(ui.queryByRole("button", { name: "Next question ›" }), "the band offers Next question ›");
  assert(!ui.queryByRole("button", { name: "Next ›" }), "no bare Next ›");
  eq(shownAnswer(3), key(2), "the answer stays");
  // One primary: the purple button itself reads Try again; the band keeps only Next question ›.
  eq(ui.getAllByRole("button", { name: "Try again" }).length, 1, "one Try again, and it is the primary");
  assert(!ui.queryByRole("button", { name: "Check answer" }), "no Check answer beside a band's Try again");
  // One check with no reply while the browser is online is not "offline": the band says so, the chip stays away.
  assert(!ui.text().includes("Offline · answers kept on this phone"), "no offline chip for one failed check");
  ui.click("Try again");
  await ui.waitFor(() => ui.text().includes("Correct. 2 of 3 right so far."), { label: "Try again checks" });
  assert(!savedChip(), "no Saved flash either: there was no offline spell");

  // Q4 answered, never checked; submit from the palette.
  ui.click("Next question ›");
  await qOf(4, 4);
  answerWith(4, key(3));
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette" });
  tile("Question 1, answered, right");
  tile("Question 2, answered, wrong");
  tile("Question 3, answered, right");
  tile("Question 4, answered");
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => ui.text().includes("Submit your test?"), { label: "the dialog" });
  assert(ui.text().includes("Answered 4"), "four answered");
  assert(!/You have \d+:\d\d left/.test(ui.text()), "no time line without a timer");
  ui.click(ui.getAllByRole("button", { name: "Submit test" }).find((b) => b.closest("[role=alertdialog]")));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result", timeout: 8000 });
  const graded = await attemptRow(attemptId);
  eq([graded.correct, graded.wrong, graded.skipped], [3, 1, 0], "Q4 graded at submit");
  eq(graded.answers[qs[0].id].x, true, "Q1 locked by its check");
});

// ─── [3] graded while away ──────────────────────────────────────────────────
console.log("\n[3] graded while away");
await step("a timed sitting backdated past its deadline goes to the result, filed by the clock", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  const attemptId = made.attempt.attempt.id;
  await world.backdate(attemptId, 700);
  mountRunner(made.id, attemptId);
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result route", timeout: 8000 });
  eq(ui.route().path, ctRoutes.result(attemptId));
  const row = await attemptRow(attemptId);
  assert(row.submitted_at, "graded");
  eq(row.filed_by, "clock", "filed by the clock: the result shows the away banner");
});

// ─── [4] time up ────────────────────────────────────────────────────────────
console.log("\n[4] time up");
await step("at zero: \"Time's up. Submitting your answers…\", then the result", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  const attemptId = made.attempt.attempt.id;
  await world.backdate(attemptId, 597);
  const client = world.supabase("studentA");
  const held = client.hold("custom_test_submit");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  await ui.waitFor(() => ui.text().includes("Time's up. Submitting your answers…"), { label: "the time-up screen", timeout: 8000 });
  assert(!ui.queryByRole("button", { name: "Save & Next" }), "nothing left to answer");
  held.release();
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result", timeout: 8000 });
  assert((await attemptRow(attemptId)).submitted_at, "graded");
});
await step("offline at zero: the state table's words, then Try again", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  const attemptId = made.attempt.attempt.id;
  await world.backdate(attemptId, 597);
  const client = world.supabase("studentA");
  client.failNext("custom_test_submit", NETWORK_ERROR, 1);
  mountRunner(made.id, attemptId, { client });
  await ui.waitFor(
    () => ui.text().includes("Time's up. Answers saved before you lost connection will count. We'll finish as soon as you're back online."),
    { label: "offline at time up", timeout: 8000 },
  );
  ui.click("Try again");
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result after Try again", timeout: 8000 });
  assert((await attemptRow(attemptId)).submitted_at, "graded");
});

// ─── [5] sectional timing ───────────────────────────────────────────────────
console.log("\n[5] sectional timing");
await step("Finish section asks; the section screen and its running clock; the finished tab locks; the clock moves a section on", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, {
    start: true,
    timing: { kind: "sections" },
    scope: world.scope({ nodes: [N[MATHS], N[REASONING], N[GA]] }),
    sections: [
      { name: MATHS, nodes: [N[MATHS]], count: 3, seconds: 120 },
      { name: REASONING, nodes: [N[REASONING]], count: 3, seconds: 120 },
      { name: GA, nodes: [N[GA]], count: 2, seconds: 120 },
    ],
  });
  const attemptId = made.attempt.attempt.id;
  const secs = made.attempt.sections.map((s) => s.questions);
  eq(secs.map((s) => s.length), [3, 3, 2], "three sections drawn");
  mountRunner(made.id, attemptId);
  await qOf(1, 8);
  // A navigation of buttons, the current one marked: never a tabs pattern with no panel and no arrow keys.
  assert(!ui.document.querySelector('[role="tab"], [role="tablist"]'), "no half-built tabs pattern");
  ui.getByRole("navigation", { name: "Sections" });
  const mathsTab = ui.getByRole("button", { name: `${MATHS}, 0 of 3 answered` });
  eq(mathsTab.getAttribute("aria-current"), "true", "the first section is the current one");
  const later = ui.getByRole("button", { name: `${REASONING}, 0 of 3 answered, not open yet` });
  assert(later.disabled, "a later section is disabled");
  assert(/(1:\d\d|2:00)/.test(ui.text()), "the section's clock");
  // Whose time it is, said where the clock is (UX 12 rule 5).
  assert(/(1:\d\d|2:00)\s*left\s*in this section/.test(ui.text()), `"left in this section" under a timer per section: ${ui.text().slice(0, 120)}`);

  answerWith(1, world.keyOf(secs[0][0].id));
  ui.click("Save & Next");
  await qOf(2, 8);
  ui.click("Save & Next");
  await qOf(3, 8);
  // The section's last question: the primary reads Finish section, not Save & Next (UX 12 rule 5).
  assert(!ui.queryByRole("button", { name: "Save & Next" }), "no Save & Next at the section's end");
  ui.click("Finish section");
  await ui.waitFor(() => ui.text().includes(`Finish ${MATHS}?`), { label: "Finish section at the section's end asks" });
  assert(ui.text().includes("You answered 1 of 3. You can't come back to this section."), "the dialog's sentence");
  ui.click("Keep going");
  await ui.waitFor(() => !ui.text().includes(`Finish ${MATHS}?`), { label: "Keep going closes it" });
  await qOf(3, 8);

  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette" });
  ui.click(ui.getAllByRole("button", { name: "Finish section" })[0]);
  await ui.waitFor(() => ui.text().includes(`Finish ${MATHS}?`), { label: "the palette's Finish section asks too" });
  ui.click(ui.getAllByRole("button", { name: "Finish section" }).find((b) => b.closest("[role=alertdialog]")));
  await ui.waitFor(() => ui.text().includes(`${MATHS} is done and locked.`), { label: "the section screen", timeout: 8000 });
  const screen = ui.text();
  // Every count said with its word (a bare "– 2" read as minus two marks), each an item of its own.
  const tally = [...ui.document.querySelectorAll('ul[aria-label="This section"] li')].map((li) => li.textContent.replace(/\s+/g, " ").trim());
  eq(tally, ["1 answered", "0 marked", "2 not answered"], `the tally; page: ${screen.slice(0, 300)}`);
  assert(!/–\s*\d/.test(screen), "no bare dash before a number");
  assert(screen.includes(`Next: section 2 of 3 · 3 questions ${REASONING}`), "the next section: its place on one line, its full name on the next");
  await ui.waitFor(() => /Its timer has started: (1:\d\d|2:00) left/.test(ui.text()), { label: "the next section's running clock" });
  const afterFinish = await attemptRow(attemptId);
  eq(afterFinish.section_index, 1, "the server moved on");
  eq(afterFinish.answers[secs[0][0].id].a, world.keyOf(secs[0][0].id), "the section's answer saved");

  ui.click("Go to Reasoning");
  await qOf(4, 8);
  const locked = ui.getByRole("button", { name: `${MATHS}, 1 of 3 answered, finished and locked` });
  assert(locked.disabled, "the finished tab is locked");
  ui.getByRole("button", { name: `${GA}, 0 of 2 answered, not open yet` });

  // The section's clock runs out while the student is away.
  await world.backdate(attemptId, 125);
  answerWith(4, world.keyOf(secs[1][0].id));
  await ui.waitFor(() => ui.text().includes(`Time's up for ${REASONING}.`), { label: "the clock moved the section on", timeout: 12000 });
  assert(ui.text().includes(`Next: section 3 of 3 · 2 questions ${GA}`), "the next section");
  await ui.waitFor(() => /Its timer has started: 1:\d\d left/.test(ui.text()), { label: "GA's clock" });
  ui.click("Go to GA");
  await qOf(7, 8);
  const row = await attemptRow(attemptId);
  eq(row.section_index, 2);
  eq(row.answers[secs[1][0].id]?.a, world.keyOf(secs[1][0].id), "the late answer made it inside the 15 s grace");
});

// ─── [6] a paper removed before the start; 1280 px; offline at submit ──────
console.log("\n[6] paper removed, wide screen, offline at submit");
await step("a question of an unpublished paper is not asked; the palette is a column at 1280; offline at submit keeps the dialog", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 10 });
  const [{ sections }] = await world.sql("select sections from public.custom_tests where id = $1", [made.id]);
  const ids = sections.flatMap((s) => s.question_ids);
  const paperOf = new Map(world.questions.map((q) => [q.id, q.paper]));
  const byPaper = {};
  for (const id of ids) byPaper[paperOf.get(id)] = (byPaper[paperOf.get(id)] ?? 0) + 1;
  const gonePaper = Object.keys(byPaper).sort((a, b) => byPaper[b] - byPaper[a])[0];
  const asked = ids.length - byPaper[gonePaper];
  await world.unpublish(gonePaper);
  try {
    const started = await world.call("studentA", "custom_test_start", { p_test_id: made.id });
    const attemptId = started.attempt.id;
    eq(started.missing, byPaper[gonePaper], "the start counts the missing questions");
    mountRunner(made.id, attemptId, { width: 1280 });
    await qOf(1, asked);
    assert(!ui.queryByRole("button", { name: "Questions" }), "no Palette button at 1280");
    const aside = ui.document.querySelector('aside[aria-label="Question palette"]');
    assert(aside, "the palette is a column");
    const tiles = aside.querySelectorAll("ol[aria-label=Questions] button");
    eq(tiles.length, asked, "only the questions still in the bank");
    const shown = started.sections.flatMap((s) => s.questions.map((q) => q.id));
    assert(shown.every((id) => paperOf.get(id) !== gonePaper), "none from the unpublished paper");

    answerWith(1, world.keyOf(shown[0]));
    ui.click(ui.getAllByRole("button", { name: "Submit test" }).find((b) => aside.contains(b)));
    await ui.waitFor(() => ui.text().includes("Submit your test?"), { label: "the dialog" });
    ui.setOnline(false);
    await ui.waitFor(() => ui.text().includes("Offline · answers kept on this phone"), { label: "the chip" });
    ui.click(ui.getAllByRole("button", { name: "Submit test" }).find((b) => b.closest("[role=alertdialog]")));
    await ui.waitFor(() => ui.text().includes("You're offline. Your answers are safe here — tap Submit again when you're back online."), { label: "offline at submit" });
    assert(ui.text().includes("Submit your test?"), "the dialog stays open");
    assert(!(await attemptRow(attemptId)).submitted_at, "nothing submitted");
    ui.setOnline(true);
    ui.click(ui.getAllByRole("button", { name: "Submit test" }).find((b) => b.closest("[role=alertdialog]")));
    await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result once back online", timeout: 8000 });
    const graded = await attemptRow(attemptId);
    eq([graded.correct, graded.total, graded.unavailable], [1, asked, byPaper[gonePaper]], "graded over the questions asked");
  } finally {
    await world.publish(gonePaper);
  }
});

// ─── [7] never lose an answer ───────────────────────────────────────────────
console.log("\n[7] never lose an answer");
await step("an answer kept on the phone when the tab closed inside the debounce reaches the server after a reload", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  answerWith(1, world.keyOf(qs[0].id));
  // The tab goes away inside the 3 s debounce and the last save it tries fails.
  client.failNext("custom_test_save", NETWORK_ERROR, 5);
  ui.setVisibility(true);
  ui.window.dispatchEvent(new ui.window.Event("pagehide"));
  const kept = ui.window.localStorage.getItem(`ct-att-${attemptId}`);
  assert(kept && JSON.parse(kept).pending[qs[0].id], "the answer is on the phone the moment it was given");
  ui.unmount();
  assert(!(await attemptRow(attemptId)).answers[qs[0].id], "nothing reached the server");
  mountRunner(made.id, attemptId, { storage: { [`ct-att-${attemptId}`]: kept } });
  await qOf(1, 3);
  eq(shownAnswer(1), world.keyOf(qs[0].id), "the answer is back on screen");
  await ui.waitFor(async () => JSON.stringify((await attemptRow(attemptId)).answers[qs[0].id]?.a) === JSON.stringify(world.keyOf(qs[0].id)), {
    label: "the kept answer saved after the reload",
    timeout: 8000,
  });
});

await step("the page hidden with a save that fails once: tried again, saved, and Saved", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  answerWith(1, world.keyOf(qs[0].id));
  client.failNext("custom_test_save", NETWORK_ERROR, 1);
  ui.setVisibility(true);
  await ui.waitFor(() => ui.text().includes("Offline · answers kept on this phone"), { label: "the failed save shows the chip" });
  ui.setVisibility(false);
  await ui.waitFor(async () => JSON.stringify((await attemptRow(attemptId)).answers[qs[0].id]?.a) === JSON.stringify(world.keyOf(qs[0].id)), {
    label: "the retry saves it",
    timeout: 9000,
  });
  await ui.waitFor(() => savedChip(), { label: "Saved, with its tick, after the offline spell" });
  const leave = new ui.window.Event("beforeunload", { cancelable: true });
  ui.window.dispatchEvent(leave);
  assert(!leave.defaultPrevented, "nothing unsaved: leaving is not stopped");
});

await step("two answers to one question while a save is on its way: the later one wins", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const q = qs[0];
  const first = world.wrongAnswerFor(q.id);
  const last = world.keyOf(q.id);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  const held = client.hold("custom_test_save");
  answerWith(1, first);
  ui.click("Save & Next"); // the question change sends at once: held
  await qOf(2, 3);
  await ui.waitFor(() => client.calls.some((c) => c.name === "custom_test_save"), { label: "the first save on its way" });
  ui.click("Prev");
  await qOf(1, 3);
  answerWith(1, last);
  ui.click("Save & Next"); // a second batch cannot go while the first is out
  await qOf(2, 3);
  held.release();
  await ui.waitFor(async () => JSON.stringify((await attemptRow(attemptId)).answers[q.id]?.a) === JSON.stringify(last), {
    label: "the later answer reaches the server",
    timeout: 8000,
  });
  await ui.sleep(300);
  eq((await attemptRow(attemptId)).answers[q.id].a, last, "and stays");
});

await step("with no room on the phone (storage full) the sitting still saves to the server", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const Storage = bundle.window.Storage;
  const realSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (String(k).startsWith("ct-att-")) throw new bundle.window.DOMException("full", "QuotaExceededError");
    return realSet.call(this, k, v);
  };
  cleanups.push(() => {
    Storage.prototype.setItem = realSet;
  });
  mountRunner(made.id, attemptId);
  await qOf(1, 3);
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Save & Next");
  await qOf(2, 3);
  await ui.waitFor(async () => JSON.stringify((await attemptRow(attemptId)).answers[qs[0].id]?.a) === JSON.stringify(world.keyOf(qs[0].id)), {
    label: "saved to the server",
    timeout: 6000,
  });
  eq(ui.window.localStorage.getItem(`ct-att-${attemptId}`), null, "nothing could be kept on the phone");
});

await step("offline: answers kept, a reload while still offline, then back online: the page comes back by itself and sends them", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  ui.setOnline(false);
  client.failNext("*", NETWORK_ERROR, 100);
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Save & Next");
  await qOf(2, 3);
  answerWith(2, world.keyOf(qs[1].id));
  await ui.waitFor(() => ui.text().includes("Offline · answers kept on this phone"), { label: "the chip" });
  const kept = ui.window.localStorage.getItem(`ct-att-${attemptId}`);
  assert(kept && JSON.parse(kept).pending[qs[1].id], "both answers on the phone");
  // A reloaded page starts with TanStack Query believing it is online.
  ui.setOnline(true);
  ui.unmount();

  // The reload: the page is there, but the line is still down for its first
  // request (the browser has no idea). Nobody taps anything.
  const again = world.supabase("studentA");
  again.failNext("custom_test_start", NETWORK_ERROR, 1);
  mountRunner(made.id, attemptId, { client: again, storage: { [`ct-att-${attemptId}`]: kept } });
  await ui.waitFor(() => again.calls.some((c) => c.name === "custom_test_start" && c.error), { label: "the reload's start failed" });
  assert(!ui.text().includes("Something went wrong"), "a dropped line is not 'Something went wrong'");
  await qOf(2, 3);
  await ui.waitFor(async () => {
    const row = await attemptRow(attemptId);
    return JSON.stringify(row.answers[qs[0].id]?.a) === JSON.stringify(world.keyOf(qs[0].id)) && JSON.stringify(row.answers[qs[1].id]?.a) === JSON.stringify(world.keyOf(qs[1].id));
  }, { label: "both answers saved once back online", timeout: 8000 });
});

// ─── [8] the clock ──────────────────────────────────────────────────────────
console.log("\n[8] the clock");
await step("the server's clock five minutes ahead of the phone's, or behind: the timer shows the server's time left", async () => {
  for (const skew of [5 * 60000, -5 * 60000]) {
    const A = world.supabase("studentA");
    const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
    const attemptId = made.attempt.attempt.id;
    await world.backdate(attemptId, 100);
    const client = world.supabase("studentA");
    skewServer(client, skew);
    mountRunner(made.id, attemptId, { client });
    await qOf(1, 3);
    await ui.waitFor(() => clockSeconds() !== null, { label: "the clock" });
    const shown = clockSeconds();
    assert(shown <= 1100 && shown >= 1095, `skew ${skew / 60000} min: the clock shows ${shown} s, the server has 1100 s left`);
    ui.unmount();
  }
  // Time up on the server's zero, not the phone's.
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  const attemptId = made.attempt.attempt.id;
  await world.backdate(attemptId, 597);
  const client = world.supabase("studentA");
  skewServer(client, 5 * 60000);
  mountRunner(made.id, attemptId, { client });
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "time up at the server's zero", timeout: 8000 });
});

await step("a test opened from create + start a few seconds after the reply: the clock still shows the server's time left", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
  const receivedAt = Date.now();
  const attemptId = made.attempt.attempt.id;
  await new Promise((r) => setTimeout(r, 4000)); // the runner's chunk and the role check on a slow phone
  mountRunner(made.id, attemptId);
  ui.queryClient.setQueryData(["custom-tests", "start", attemptId], made.attempt, { updatedAt: receivedAt });
  await qOf(1, 3);
  assert(!ui.queryClient.getQueryData(["custom-tests", "start", attemptId]), "the seeded payload was used (and taken)");
  await ui.waitFor(() => clockSeconds() !== null, { label: "the clock" });
  const shown = clockSeconds();
  assert(shown <= 1196, `the clock shows ${shown} s; 4 s have gone since the server started the sitting`);
});

await step("hidden for ten minutes: the clock is right the moment the page is back; past the deadline, time up files it", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  mountRunner(made.id, attemptId);
  await qOf(1, 3);
  answerWith(1, world.keyOf(qs[0].id));
  ui.setVisibility(true);
  await ui.waitFor(async () => (await attemptRow(attemptId)).answers[qs[0].id], { label: "hidden: the answer goes at once" });
  advanceClocks(600000);
  ui.setVisibility(false);
  await ui.sleep(50);
  const shown = clockSeconds();
  assert(shown <= 600 && shown >= 595, `ten minutes later the clock shows ${shown} s`);
  ui.setVisibility(true);
  advanceClocks(700000);
  ui.setVisibility(false);
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "past the deadline: the result", timeout: 8000 });
  const row = await attemptRow(attemptId);
  eq(row.filed_by, "clock", "the server had filed it by its clock");
  eq(row.correct, 1, "the answer saved before counts");
});

await step("amber under 5:00, red under 1:00; 5 minutes and 1 minute said once each, and never on a resume already past the mark", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  await world.backdate(attemptId, 298); // 302 s left
  mountRunner(made.id, attemptId);
  await qOf(1, 3);
  const said = listenToLiveRegions();
  const timer = () => ui.document.querySelector("[role=timer]");
  assert(!timer().className.includes("38_92%"), "5:02 is not amber yet");
  await ui.waitFor(() => timer().className.includes("38_92%_30%"), { label: "amber under 5:00", timeout: 6000 });
  await ui.waitFor(() => said.includes("5 minutes left."), { label: '"5 minutes left." said' });
  // A save brings the server's clock: 240 s more have gone.
  await world.backdate(attemptId, 240);
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Save & Next");
  await ui.waitFor(() => timer().className.includes("0_72%_42%"), { label: "red under 1:00", timeout: 6000 });
  await ui.waitFor(() => said.includes("1 minute left."), { label: '"1 minute left." said' });
  await ui.sleep(2500);
  eq(said.filter((s) => s === "5 minutes left.").length, 1, `5 minutes said once (said: ${JSON.stringify(said)})`);
  eq(said.filter((s) => s === "1 minute left.").length, 1, "1 minute said once");
  ui.unmount();

  const later = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  await world.backdate(later.attempt.attempt.id, 400); // 200 s left
  mountRunner(later.id, later.attempt.attempt.id);
  const heard = listenToLiveRegions();
  await qOf(1, 3);
  await ui.sleep(1500);
  assert(!heard.includes("5 minutes left."), `a resume at 3:20 is not told "5 minutes left." (said: ${JSON.stringify(heard)})`);
});

await step("time up with a save on its way: the submit carries the answer; offline at zero with the line down but the browser 'online', it finishes by itself", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  await world.backdate(attemptId, 594);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  const held = client.hold("custom_test_save");
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Save & Next");
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "time up submits", timeout: 10000 });
  held.release();
  eq((await attemptRow(attemptId)).correct, 1, "the answer the held save carried counted, through the submit");
  ui.unmount();

  const B = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  await world.backdate(B.attempt.attempt.id, 597);
  const flaky = world.supabase("studentA");
  flaky.failNext("custom_test_submit", NETWORK_ERROR, 1);
  mountRunner(B.id, B.attempt.attempt.id, { client: flaky });
  await ui.waitFor(() => ui.text().includes("We'll finish as soon as you're back online."), { label: "offline at time up", timeout: 8000 });
  // Nobody taps Try again, and the browser never says "online": it must still finish.
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "finished without a tap", timeout: 12000 });
});

await step("offline at time up, then the browser comes back online: submitted without a tap", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 600 } });
  const attemptId = made.attempt.attempt.id;
  await world.backdate(attemptId, 597);
  mountRunner(made.id, attemptId);
  await qOf(1, 3);
  ui.setOnline(false);
  await ui.waitFor(() => ui.text().includes("We'll finish as soon as you're back online."), { label: "offline at time up", timeout: 8000 });
  ui.setOnline(true);
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "online: submitted", timeout: 8000 });
});

// ─── [9] submit ─────────────────────────────────────────────────────────────
console.log("\n[9] submit");
await step("a double tap submits once; a save on its way rides along; refused 'submitted' (another tab) goes to the result", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  const held = client.hold("custom_test_save");
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Save & Next");
  await qOf(2, 3);
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette" });
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => inDialog("Submit test"), { label: "the dialog" });
  const submit = inDialog("Submit test");
  ui.keyClick(submit);
  ui.keyClick(submit);
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result", timeout: 8000 });
  held.release();
  eq(submitCalls(client), 1, "one submit for two taps");
  eq((await attemptRow(attemptId)).correct, 1, "the held save's answer counted");
  ui.unmount();

  const other = await create(A, { count: 3, start: true });
  const otherId = other.attempt.attempt.id;
  mountRunner(other.id, otherId);
  await qOf(1, 3);
  await world.call("studentA", "custom_test_submit", { p_attempt_id: otherId, p_patch: {} }); // another tab
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette" });
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => inDialog("Submit test"), { label: "the dialog" });
  ui.click(inDialog("Submit test"));
  await ui.waitFor(() => ui.route()?.path === ctRoutes.result(otherId), { label: "refused submitted: the result", timeout: 8000 });
});

await step("the palette's legend counts what the submit dialog counts", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 4, start: true });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  mountRunner(made.id, attemptId);
  await qOf(1, 4);
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Mark for review");
  ui.click("Save & Next");
  await qOf(2, 4);
  answerWith(2, world.keyOf(qs[1].id));
  ui.click("Save & Next");
  await qOf(3, 4);
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette" });
  const legend = ui.getByRole("list", { name: "Legend" }).textContent.replace(/\s+/g, "");
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => ui.text().includes("Submit your test?"), { label: "the dialog" });
  const dialog = ui.text();
  assert(dialog.includes("Answered 2") && dialog.includes("Marked for review 1"), "the dialog: 2 answered, 1 marked");
  assert(legend.includes("Answered2"), `the legend agrees: 2 answered (legend: ${legend})`);
  assert(legend.includes("Marked1"), `the legend: 1 marked (legend: ${legend})`);
});

await step("the palette sheet has one Close, 44 px, and nothing hidden behind a class selector", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  mountRunner(made.id, made.attempt.attempt.id);
  await qOf(1, 3);
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette" });
  const sheet = ui.document.querySelector("[role=dialog]");
  const closes = [...sheet.querySelectorAll("button")].filter((b) => /^Close$/.test((b.getAttribute("aria-label") ?? b.textContent).trim()));
  eq(closes.length, 1, "one Close button in the sheet");
  assert(closes[0].className.includes("h-11") && closes[0].className.includes("w-11"), "44 × 44");
  ui.click(closes[0]);
  await ui.waitFor(() => !ui.text().includes("Question palette"), { label: "Close closes" });
});

// ─── [10] sectional timing ──────────────────────────────────────────────────
console.log("\n[10] sectional timing");
const sectionalInput = (over = {}) => ({
  start: true,
  timing: { kind: "sections" },
  scope: world.scope({ nodes: [N[MATHS], N[REASONING], N[GA]] }),
  sections: [
    { name: MATHS, nodes: [N[MATHS]], count: 3, seconds: 120 },
    { name: REASONING, nodes: [N[REASONING]], count: 3, seconds: 120 },
    { name: GA, nodes: [N[GA]], count: 2, seconds: 120 },
  ],
  ...over,
});

await step("two sections' clocks ran out with the page hidden: the section screen names the section the clock is in, with its live clock", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, sectionalInput());
  const attemptId = made.attempt.attempt.id;
  mountRunner(made.id, attemptId);
  await qOf(1, 8);
  ui.setVisibility(true);
  advanceClocks(300000); // 2 × 120 s and a minute into GA
  ui.setVisibility(false);
  await ui.waitFor(() => ui.text().includes(`Next: section 3 of 3 · 2 questions ${GA}`), { label: "the section screen names GA", timeout: 8000 });
  await ui.waitFor(() => /Its timer has started: 0:[0-6]\d left/.test(ui.text()), { label: "GA's clock, a minute gone" });
  ui.click("Go to GA");
  await qOf(7, 8);
  eq((await attemptRow(attemptId)).section_index, 2, "the server's clock is in GA");
});

await step("a Finish section whose reply was lost is never sent again: the sitting is read back and moved on once", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, sectionalInput());
  const attemptId = made.attempt.attempt.id;
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 8);
  dropReplies(client, "custom_test_next_section", 1);
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "palette" });
  ui.click(ui.getAllByRole("button", { name: "Finish section" })[0]);
  await ui.waitFor(() => inDialog("Finish section"), { label: "the dialog" });
  ui.click(inDialog("Finish section"));
  await ui.waitFor(() => ui.text().includes(`${MATHS} is done and locked.`), { label: "the section screen", timeout: 8000 });
  await ui.waitFor(() => ui.text().includes(`Next: section 2 of 3 · 3 questions ${REASONING}`), { label: "next is Reasoning" });
  eq(client.calls.filter((c) => c.name === "custom_test_next_section").length, 1, "next_section sent once");
  // The call names the section it leaves, so the server itself can refuse to
  // move twice if a retry ever reaches it (custom-tests-sql-correct pins that side).
  eq(client.calls.find((c) => c.name === "custom_test_next_section").args.p_from_index, 0, "next_section names the section it leaves");
  eq((await attemptRow(attemptId)).section_index, 1, "moved on once");
  ui.click("Go to Reasoning");
  await qOf(4, 8);
  // A repeat of that call, as a lost reply's retry would send it, moves nothing.
  const again = await client.rpc("custom_test_next_section", { p_attempt_id: attemptId, p_patch: {}, p_from_index: 0 });
  eq(again.error ?? null, null, "the repeat is answered");
  eq((await attemptRow(attemptId)).section_index, 1, "a repeat naming Maths does not skip Reasoning");
});

await step("a section whose papers were all removed: the runner opens on the first question there is, never on 'none left'", async () => {
  const mathsQ = singleFrom("mts1", "maths");
  const r1 = singleFrom("mts2", "reasoning");
  const r2 = singleFrom("mts3", "reasoning");
  for (const timing of [{ kind: "total", seconds: 1200 }, { kind: "sections" }]) {
    const A = world.supabase("studentA");
    const made = await create(A, {
      start: true,
      timing,
      scope: world.scope({ nodes: [N[MATHS], N[REASONING]] }),
      pinned: [mathsQ.id, r1.id, r2.id],
      sections: [
        { name: MATHS, nodes: [N[MATHS]], count: 1, seconds: timing.kind === "sections" ? 120 : null },
        { name: REASONING, nodes: [N[REASONING]], count: 2, seconds: timing.kind === "sections" ? 120 : null },
      ],
    });
    const attemptId = made.attempt.attempt.id;
    eq(made.attempt.sections.map((s) => s.questions.length), [1, 2], "Maths 1, Reasoning 2");
    await world.unpublish("mts1");
    try {
      mountRunner(made.id, attemptId);
      await qOf(1, 2);
      assert(!ui.text().includes("None of this test's questions are available any more"), `${timing.kind}: not told nothing is left`);
      assert(controls(1).inputs?.length || controls(1).field, `${timing.kind}: a question to answer`);
      if (timing.kind === "sections") {
        await ui.waitFor(async () => (await attemptRow(attemptId)).section_index === 1, { label: "the empty section skipped on the server" });
        await ui.waitFor(() => clockSeconds() !== null && clockSeconds() <= 120, { label: "Reasoning's clock" });
      }
      ui.unmount();
    } finally {
      await world.publish("mts1");
    }
  }
});

// Handing in the whole test before the last section (owner's ruling, 2026-12-09).
const WHOLE = "Submit whole test";
const WHOLE_TITLE = "Submit the whole test?";
/** The open dialog's visible words, each piece of text apart, spaces collapsed (no screen-reader-only text). */
const dialogSays = () => {
  const dialog = ui.document.querySelector("[role=alertdialog]");
  if (!dialog) return "";
  const walker = ui.document.createTreeWalker(dialog, ui.window.NodeFilter.SHOW_TEXT);
  const parts = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement.closest(".sr-only")) parts.push(node.textContent);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
};
/** What a screen reader is given with the dialog's title. */
const dialogDescription = () => {
  const dialog = ui.document.querySelector("[role=alertdialog]");
  return (ui.document.getElementById(dialog?.getAttribute("aria-describedby") ?? "")?.textContent ?? "").replace(/\s+/g, " ");
};
const openSheet = async () => {
  ui.click("Questions");
  await ui.waitFor(() => ui.text().includes("Question palette"), { label: "the palette" });
};

await step("the words for the sections a whole-test submit leaves unopened: one, two, many; the tabs' short names; one question", async () => {
  const T = bundle.entries.runnerText;
  eq(T.unopenedLine({ names: [], questions: 0 }), null, "nothing unopened: no line");
  eq(T.unopenedLine({ names: [GA], questions: 0 }), null, "no questions: no line");
  const flat = (s) => s.replace(/\s/g, " ");
  eq(flat(T.unopenedLine({ names: [GA], questions: 2 })), "You haven't opened GA yet. Its 2 questions will count as skipped.");
  eq(flat(T.unopenedLine({ names: [GA], questions: 1 })), "You haven't opened GA yet. Its 1 question will count as skipped.");
  eq(flat(T.unopenedLine({ names: [REASONING, GA], questions: 5 })), "You haven't opened Reasoning or GA yet. Their 5 questions will count as skipped.");
  eq(
    flat(T.unopenedLine({ names: [REASONING, GA, "English Language and Comprehension"], questions: 12 })),
    "You haven't opened the 3 sections after this one yet. Their 12 questions will count as skipped.",
  );
  // The count never leaves its word alone at a line's end.
  assert(T.unopenedLine({ names: [GA], questions: 2 }).includes("2 questions"), "the count and its word hold together");
  eq(T.timeLeftLine(227), "You have 3:47 left.");
  eq(T.timeLeftLine(227, true), "You have 3:47 left in this section.");
  eq(T.RUNNER_COPY.submitWholeTest, WHOLE);
});

await step("a timer for each section: the palette also holds Submit whole test; the dialog names the sections not opened yet; they are graded as skipped", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, sectionalInput());
  const attemptId = made.attempt.attempt.id;
  const secs = made.attempt.sections.map((s) => s.questions);
  mountRunner(made.id, attemptId, { client: A });
  await qOf(1, 8);
  answerWith(1, world.keyOf(secs[0][0].id));
  await openSheet();
  // Finish section stays the foot's button; the whole test's way out is the second one, under it.
  const finish = ui.getByRole("button", { name: "Finish section" });
  const whole = ui.getByRole("button", { name: WHOLE });
  assert(finish.compareDocumentPosition(whole) & ui.window.Node.DOCUMENT_POSITION_FOLLOWING, "Submit whole test comes after Finish section");
  assert(/\bh-11\b/.test(whole.className), "a 44 px target");
  assert(!ui.queryByRole("button", { name: "Submit test" }), "one name for it here: no 'Submit test' beside 'Submit whole test'");

  ui.click(whole);
  await ui.waitFor(() => ui.text().includes(WHOLE_TITLE) && !ui.text().includes("Question palette"), { label: "the dialog, the sheet gone" });
  const said = dialogSays();
  assert(!said.includes("Submit your test?"), "the title asks about the whole test");
  for (const line of [
    "You haven't opened Reasoning or GA yet. Their 5 questions will count as skipped.",
    "Answered 1",
    "Not answered 7 Go to them",
    "Marked for review 0",
    "You can't change answers after this.",
  ]) {
    assert(said.includes(line), `the dialog says "${line}"; it says: ${said}`);
  }
  assert(/You have (1:\d\d|2:00) left in this section\./.test(said), `whose time it is: ${said}`);
  // What it costs is said before the counts, and to a screen reader once.
  assert(said.indexOf("You haven't opened") < said.indexOf("Answered 1"), "the cost comes first");
  assert(dialogDescription().startsWith("You haven't opened Reasoning or GA yet. Their 5 questions will count as skipped. Answered 1, not answered 7"), `the description: ${dialogDescription()}`);
  const dialog = ui.document.querySelector("[role=alertdialog]");
  const copies = [...dialog.querySelectorAll("*")].filter((el) => !el.children.length && el.textContent.includes("You haven't opened"));
  eq(copies.length, 2, "the sentence is on screen and in the description");
  eq(copies.filter((el) => !el.closest('[aria-hidden="true"]')).length, 1, "and a screen reader meets it once");
  assert(inDialog(WHOLE) && !inDialog("Submit test"), "the button keeps the word that opened it");

  ui.click(inDialog("Keep going"));
  await ui.waitFor(() => !ui.text().includes(WHOLE_TITLE), { label: "Keep going closes it" });
  await qOf(1, 8);
  eq(submitCalls(A), 0, "nothing was sent");

  await openSheet();
  ui.click(ui.getByRole("button", { name: WHOLE }));
  await ui.waitFor(() => inDialog(WHOLE), { label: "the dialog again" });
  ui.click(inDialog(WHOLE));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result route", timeout: 8000 });
  eq(ui.route().path, ctRoutes.result(attemptId), "the result of this sitting");
  const graded = await attemptRow(attemptId);
  assert(graded.submitted_at, "submitted");
  eq([graded.correct, graded.wrong, graded.skipped, graded.total], [1, 0, 7, 8], "Q1 right; the rest of Maths and both unopened sections skipped");
  eq(graded.filed_by, "student", "filed by the student, not by the clock");
  eq(graded.section_index, 0, "no section was finished on the way");
  eq(submitCalls(A), 1, "one submit");
});

await step("one section on, Submit whole test names only what is still unopened and gives focus back; in the last section there is one Submit test, as before", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, sectionalInput());
  const attemptId = made.attempt.attempt.id;
  const secs = made.attempt.sections.map((s) => s.questions);
  mountRunner(made.id, attemptId, { client: A });
  await qOf(1, 8);
  const finishFromSheet = async (name, goTo) => {
    await openSheet();
    ui.click(ui.getAllByRole("button", { name: "Finish section" })[0]);
    await ui.waitFor(() => ui.text().includes(`Finish ${name}?`), { label: `Finish ${name}?` });
    ui.click(inDialog("Finish section"));
    await ui.waitFor(() => ui.text().includes(`${name} is done and locked.`), { label: `${name} locked`, timeout: 8000 });
    await ui.waitFor(() => /Its timer has started: (1:\d\d|2:00) left/.test(ui.text()), { label: "the next section's timer" });
    ui.click(goTo);
  };
  await finishFromSheet(MATHS, "Go to Reasoning");
  await qOf(4, 8);
  answerWith(4, world.keyOf(secs[1][0].id));

  await openSheet();
  ui.keyClick(ui.getByRole("button", { name: WHOLE }));
  await ui.waitFor(() => inDialog(WHOLE) && !ui.text().includes("Question palette"), { label: "the dialog, the sheet gone" });
  const said = dialogSays();
  assert(said.includes("You haven't opened GA yet. Its 2 questions will count as skipped."), `only GA is unopened now: ${said}`);
  assert(!said.includes("Reasoning or"), "the section she is in is not called unopened");
  assert(said.includes("Answered 1") && said.includes("Not answered 7"), `the whole test's counts: ${said}`);
  const focused = () => ui.document.activeElement;
  await ui.waitFor(() => focused()?.closest("[role=alertdialog]"), { label: "focus in the dialog" });
  ui.keyClick(inDialog("Keep going"));
  await ui.waitFor(() => !ui.text().includes(WHOLE_TITLE), { label: "Keep going closes it" });
  await ui.waitFor(() => focused() === button("Questions"), { label: `focus back on Questions (is ${focused()?.tagName} "${focused()?.textContent?.trim().slice(0, 30)}")` });

  await finishFromSheet(REASONING, "Go to GA");
  await qOf(7, 8);
  await openSheet();
  // The last section: nothing is left to open, so the test has one way out and its old name.
  assert(!ui.queryByRole("button", { name: WHOLE }), "no Submit whole test in the last section");
  assert(!ui.queryByRole("button", { name: "Finish section" }), "no Finish section in the last section");
  ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => ui.text().includes("Submit your test?") && !ui.text().includes("Question palette"), { label: "the usual dialog" });
  const last = dialogSays();
  assert(!last.includes("haven't opened") && !last.includes(WHOLE_TITLE), `nothing about unopened sections: ${last}`);
  assert(/You have (1:\d\d|2:00) left\./.test(last) && !last.includes("left in this section"), `the last section's time is the test's: ${last}`);
  assert(!dialogDescription().includes("haven't opened"), "nor in the description");
  ui.click(inDialog("Submit test"));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "the result route", timeout: 8000 });
  const graded = await attemptRow(attemptId);
  eq([graded.correct, graded.wrong, graded.skipped, graded.total], [1, 0, 7, 8], "Reasoning's answer graded");
});

await step("practice at 1280: the palette column holds both; the section's timer running out closes the dialog for the section screen, and the next one names what is left", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, sectionalInput({ mode: "practice" }));
  const attemptId = made.attempt.attempt.id;
  mountRunner(made.id, attemptId, { client: A, width: 1280 });
  await qOf(1, 8);
  const aside = ui.document.querySelector("aside");
  assert(aside, "the palette is a column at 1280");
  const inColumn = (name) => ui.getAllByRole("button", { name }).find((b) => aside.contains(b));
  assert(inColumn("Finish section") && inColumn(WHOLE), "both ways out in the column's foot");
  const opener = inColumn(WHOLE);
  ui.keyClick(opener);
  await ui.waitFor(() => inDialog(WHOLE), { label: "the dialog" });
  assert(dialogSays().includes("You haven't opened Reasoning or GA yet. Their 5 questions will count as skipped."), `practice says it too: ${dialogSays()}`);
  // Keep going: focus goes back to the button that opened it.
  ui.keyClick(inDialog("Keep going"));
  await ui.waitFor(() => !ui.text().includes(WHOLE_TITLE), { label: "closed" });
  await ui.waitFor(() => ui.document.activeElement === opener, { label: "focus back on Submit whole test" });

  ui.keyClick(opener);
  await ui.waitFor(() => inDialog(WHOLE), { label: "the dialog again" });
  // Maths' two minutes end with the dialog open: it would now be naming a section the timer has opened.
  advanceClocks(121000);
  await ui.waitFor(() => ui.text().includes(`Time's up for ${MATHS}.`), { label: "the section screen", timeout: 8000 });
  await ui.waitFor(() => !ui.text().includes(WHOLE_TITLE) && !inDialog(WHOLE), { label: "the dialog has gone" });
  eq(submitCalls(A), 0, "and nothing was handed in");
  ui.click("Go to Reasoning");
  await qOf(4, 8);
  const column = ui.document.querySelector("aside");
  ui.click(ui.getAllByRole("button", { name: WHOLE }).find((b) => column.contains(b)));
  await ui.waitFor(() => inDialog(WHOLE), { label: "the dialog in Reasoning" });
  assert(dialogSays().includes("You haven't opened GA yet. Its 2 questions will count as skipped."), `GA alone: ${dialogSays()}`);
});

await step("one timer for the whole test, or none: every section is open, so the palette has one Submit test and the dialog its usual words", async () => {
  for (const timing of [{ kind: "total", seconds: 1200 }, { kind: "none" }]) {
    const A = world.supabase("studentA");
    const made = await create(A, {
      start: true,
      timing,
      scope: world.scope({ nodes: [N[MATHS], N[REASONING], N[GA]] }),
      sections: [
        { name: MATHS, nodes: [N[MATHS]], count: 3, seconds: null },
        { name: REASONING, nodes: [N[REASONING]], count: 3, seconds: null },
        { name: GA, nodes: [N[GA]], count: 2, seconds: null },
      ],
    });
    mountRunner(made.id, made.attempt.attempt.id, { client: A });
    await qOf(1, 8);
    await openSheet();
    assert(!ui.queryByRole("button", { name: WHOLE }), `${timing.kind}: no Submit whole test`);
    assert(!ui.queryByRole("button", { name: "Finish section" }), `${timing.kind}: no Finish section`);
    ui.click(ui.getAllByRole("button", { name: "Submit test" })[0]);
    await ui.waitFor(() => ui.text().includes("Submit your test?") && !ui.text().includes("Question palette"), { label: `${timing.kind}: the usual dialog` });
    const said = dialogSays();
    assert(!said.includes("haven't opened") && !said.includes("in this section"), `${timing.kind}: the usual words: ${said}`);
    eq(/You have \d+:\d\d left\./.test(said), timing.kind === "total", `${timing.kind}: the time line only with a timer`);
    ui.unmount();
  }
});

// ─── [11] practice mode, attacked ───────────────────────────────────────────
console.log("\n[11] practice mode, attacked");
const practiceOne = async (client) => {
  const q = singleFrom("mts2", "ga");
  const other = singleFrom("mts3", "ga");
  const A = world.supabase("studentA");
  const made = await create(A, {
    mode: "practice",
    start: true,
    scope: world.scope({ nodes: [N[GA]] }),
    pinned: [q.id, other.id],
    sections: [{ name: GA, nodes: [N[GA]], count: 2, seconds: null }],
  });
  const attemptId = made.attempt.attempt.id;
  const first = made.attempt.sections[0].questions[0];
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 2);
  return { made, attemptId, first, qs: made.attempt.sections[0].questions };
};

await step("a check that reached the server but lost its reply, then the answer changed: the screen ends on the answer the server graded", async () => {
  const client = world.supabase("studentA");
  const { attemptId, first } = await practiceOne(client);
  const wrong = world.wrongAnswerFor(first.id);
  const right = world.keyOf(first.id);
  answerWith(1, wrong);
  dropReplies(client, "custom_test_check", 1);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.text().includes("Couldn't check — no connection. Your answer is saved."), { label: "the amber band" });
  const stored = (await attemptRow(attemptId)).answers[first.id];
  eq([stored.a, stored.x, stored.k], [wrong, true, false], "the server graded and locked the first answer");
  answerWith(1, right);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" }) ?? ui.queryByRole("button", { name: "Try again" })));
  await ui.waitFor(() => verdictRows(), { label: "the verdict rows" });
  await ui.waitFor(() => ui.text().includes("Not this time"), { label: "the server's verdict: wrong" });
  const rows = verdictRows();
  assert(rows[Number(wrong)].mine, `"Your answer" is the answer the server graded (${letter(wrong)}); rows ${JSON.stringify(rows)}`);
  assert(!rows[Number(right)].mine, "never the answer it did not grade");
  assert(rows[Number(right)].key, `the key is marked Answer; rows ${JSON.stringify(rows)}`);
});

await step("a check with no reply in 8 s, Try again; and a late reply after the answer changed is taken with its own answer", async () => {
  const client = world.supabase("studentA");
  const { attemptId, first, qs } = await practiceOne(client);
  const wrong = world.wrongAnswerFor(first.id);
  const right = world.keyOf(first.id);
  answerWith(1, wrong);
  const held = client.hold("custom_test_check");
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.text().includes("Couldn't check — no connection. Your answer is saved."), { label: "8 s without a reply: the band", timeout: 11000 });
  eq(shownAnswer(1), wrong, "the answer stays");
  answerWith(1, right); // changed while the first check is still out there
  held.release(); // the first check lands and its reply arrives late
  await ui.waitFor(() => verdictRows(), { label: "the late verdict is shown", timeout: 6000 });
  const rows = verdictRows();
  assert(rows[Number(wrong)].mine, `the late verdict is shown with the answer it graded; rows ${JSON.stringify(rows)}`);
  const stored = (await attemptRow(attemptId)).answers[first.id];
  eq(stored.a, wrong, "the server holds that answer");

  // Q2: a timeout, then Try again with the same answer.
  ui.click("Next question ›");
  await qOf(2, 2);
  answerWith(2, world.keyOf(qs[1].id));
  const held2 = client.hold("custom_test_check");
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.queryByRole("button", { name: "Try again" }), { label: "the band", timeout: 11000 });
  ui.click("Try again");
  held2.release();
  await ui.waitFor(() => ui.text().includes("Correct."), { label: "Try again checks", timeout: 6000 });
});

await step("the primary keeps focus through Checking… and the verdict is said by a live region that was already there", async () => {
  const client = world.supabase("studentA");
  const { first } = await practiceOne(client);
  answerWith(1, world.keyOf(first.id));
  const said = listenToLiveRegions();
  const primary = await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" }));
  const held = client.hold("custom_test_check");
  ui.keyClick(primary);
  await ui.waitFor(() => ui.queryByRole("button", { name: "Checking…" }), { label: "Checking…" });
  const busy = ui.queryByRole("button", { name: "Checking…" });
  assert(!busy.disabled, "not disabled (a disabled button drops the keyboard's focus)");
  eq(busy.getAttribute("aria-disabled"), "true", "aria-disabled while checking");
  ui.keyClick(busy); // a second press while checking does nothing
  held.release();
  await ui.waitFor(() => ui.text().includes("Correct. 1 of 1 right so far."), { label: "the verdict" });
  eq(client.calls.filter((c) => c.name === "custom_test_check").length, 1, "one check for two presses");
  const next = ui.queryByRole("button", { name: "Next question ›" });
  const focused = ui.document.activeElement;
  assert(focused === next, `focus stayed on the primary; it is on ${focused?.tagName} "${focused?.textContent?.trim().slice(0, 40)}"`);
  await ui.waitFor(() => said.some((s) => s.includes("Correct. 1 of 1 right so far.")), { label: `the verdict said (said: ${JSON.stringify(said)})` });
});

await step("check refused: gone (its paper removed mid-test), time_up, submitted", async () => {
  const client = world.supabase("studentA");
  const { first, attemptId } = await practiceOne(client);
  const paper = world.questions.find((q) => q.id === first.id).paper;
  answerWith(1, world.keyOf(first.id));
  await world.unpublish(paper);
  try {
    ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
    await ui.waitFor(() => ui.text().includes("This question's paper was removed by its creator, so it can't be checked. It won't count."), { label: "gone" });
    assert(ui.queryByRole("button", { name: "Next question ›" }), "the primary moves on");
  } finally {
    await world.publish(paper);
  }
  ui.unmount();

  const timed = await create(world.supabase("studentA"), { count: 2, mode: "practice", start: true, timing: { kind: "total", seconds: 600 } });
  const timedId = timed.attempt.attempt.id;
  const tq = timed.attempt.sections[0].questions[0];
  mountRunner(timed.id, timedId);
  await qOf(1, 2);
  answerWith(1, world.keyOf(tq.id));
  await world.backdate(timedId, 700);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.result, { label: "time_up: the result", timeout: 8000 });
  ui.unmount();

  const done = await create(world.supabase("studentA"), { count: 2, mode: "practice", start: true });
  const doneId = done.attempt.attempt.id;
  const dq = done.attempt.sections[0].questions[0];
  mountRunner(done.id, doneId);
  await qOf(1, 2);
  answerWith(1, world.keyOf(dq.id));
  await world.call("studentA", "custom_test_submit", { p_attempt_id: doneId, p_patch: {} });
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.route()?.path === ctRoutes.result(doneId), { label: "submitted: the result", timeout: 8000 });
  void attemptId;
});

await step("practice with a clock per section: on a section's last question the primary reads Finish section, and asks", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, sectionalInput({ mode: "practice" }));
  mountRunner(made.id, made.attempt.attempt.id);
  await qOf(1, 8);
  ui.click("Skip ›");
  await qOf(2, 8);
  ui.click("Skip ›");
  await qOf(3, 8);
  assert(!ui.queryByRole("button", { name: "Skip ›" }), "no Skip › on the section's last question");
  ui.click("Finish section");
  await ui.waitFor(() => ui.text().includes(`Finish ${MATHS}?`), { label: "Finish section asked" });
});

// ─── [12] leaving ───────────────────────────────────────────────────────────
console.log("\n[12] leaving");
await step("under a data router (as in the app): Back on a timed sitting asks; Stay stays, Leave leaves; submit is never stopped", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 2, start: true, timing: { kind: "total", seconds: 1200 } });
  const attemptId = made.attempt.attempt.id;
  ui = mountScreen(bundle, { supabase: world.supabase("studentA"), url: "/blank", routes: { "/blank": "Blank" } });
  let router = null;
  const host = ui.document.createElement("div");
  ui.document.body.appendChild(host);
  const root = bundle.createRoot(host);
  cleanups.push(() => root.unmount());
  root.render(bundle.React.createElement(bundle.entries.DataRouterApp, { url: ctRoutes.attempt(made.id, attemptId), onRouter: (r) => (router = r) }));
  await qOf(1, 2);
  // useBlocker registers over two effect passes after the screen shows; a
  // student's thumb is slower than that, a scripted Back is not.
  await ui.sleep(300);
  button("Save & Next").focus(); // where a keyboard student was when Back went
  router.navigate(-1);
  await ui.waitFor(() => ui.text().includes("Leave this test?"), { label: "Back asks first" });
  await ui.sleep(50);
  ui.keyClick(ui.getByRole("button", { name: "Stay" }));
  await ui.waitFor(() => !ui.text().includes("Leave this test?"), { label: "Stay closes it" });
  eq(router.state.location.pathname, ctRoutes.attempt(made.id, attemptId), "still on the sitting");
  await ui.waitFor(() => ui.document.activeElement === button("Save & Next"), {
    label: `Stay gives focus back (is ${ui.document.activeElement?.tagName} "${ui.document.activeElement?.textContent?.slice(0, 20)}")`,
  });
  router.navigate(-1);
  await ui.waitFor(() => ui.text().includes("Leave this test?"), { label: "asks again" });
  ui.click(ui.getAllByRole("button", { name: "Leave" })[0]);
  await ui.waitFor(() => router.state.location.pathname === "/custom-tests", { label: "Leave leaves" });

  // Back to it, then submit: the step to the result is never asked about.
  router.navigate(ctRoutes.attempt(made.id, attemptId));
  await qOf(1, 2);
  ui.click("Save & Next");
  await qOf(2, 2);
  ui.click("Submit test");
  await ui.waitFor(() => inDialog("Submit test"), { label: "the submit dialog" });
  ui.click(inDialog("Submit test"));
  await ui.waitFor(() => router.state.location.pathname === ctRoutes.result(attemptId), { label: "the result, without a question", timeout: 8000 });
  assert(!ui.text().includes("Leave this test?"), "not asked");
});

// ─── [13] small screens, words ──────────────────────────────────────────────
console.log("\n[13] small screens and words");
await step("no Tailwind class that the build reports as ambiguous in the runner", async () => {
  const { readFileSync, readdirSync } = await import("fs");
  const { resolve } = await import("path");
  const dir = resolve(process.cwd(), "src/components/customTests/runner");
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx")).map((f) => resolve(dir, f));
  files.push(resolve(process.cwd(), "src/pages/CustomTestRunner.tsx"));
  for (const file of files) {
    const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    // duration-[…] matches both transition-duration and tailwindcss-animate's animation-duration.
    assert(!/\bduration-\[/.test(text), `${file}: duration-[…] is ambiguous; use [animation-duration:…] or [transition-duration:…]`);
  }
});

await step("the runner's look draws what it says: colour, numbers, marks, names (design review, 2026-12-05)", async () => {
  const { readFileSync, readdirSync } = await import("fs");
  const { resolve, basename } = await import("path");
  const dir = resolve(process.cwd(), "src/components/customTests/runner");
  const files = readdirSync(dir).filter((f) => /\.(tsx|ts)$/.test(f)).map((f) => resolve(dir, f));
  files.push(resolve(process.cwd(), "src/pages/CustomTestRunner.tsx"));
  // Comments may quote the old forms; only code counts.
  const code = (file) =>
    readFileSync(file, "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  for (const file of files) {
    const text = code(file);
    const name = basename(file);
    // Tailwind 3.4 writes NO rule for an opacity modifier on an arbitrary hsl()
    // (bg-[hsl(152_69%_31%)]/[0.07]): the practice band's green and red were
    // never drawn. The alpha goes inside the colour: bg-[hsl(152_69%_31%/0.07)].
    const dead = text.match(/\b[\w:-]*-\[hsl\([^\]]*\)\]\/[\w.[\]]+/g);
    assert(!dead, `${name}: a colour class that draws nothing: ${dead?.join(", ")}`);
    // JetBrains Mono is not loaded by this app: font-mono falls back to the system's code font.
    assert(!/\bfont-mono\b/.test(text), `${name}: font-mono (numbers are Inter with tabular-nums)`);
    // Right / wrong / skipped are lucide icons with a word, never typed glyphs.
    assert(!/[✓✗✔✘]/.test(text), `${name}: a typed ✓ or ✗ (use lucide Check / X beside the word)`);
    // Names are cut in JS at a word ("…"); a CSS truncate or clamp cuts mid-word.
    assert(!/\b(truncate|line-clamp-\d)\b/.test(text), `${name}: truncate / line-clamp would cut a name or a label mid-word`);
  }
});

await step("a sitting that is not there: the kit's one NotFoundCard, with its one way back", async () => {
  mountRunner("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002");
  await ui.waitFor(() => ui.text().includes("We couldn't find this test."), { label: "the not-found card" });
  const back = ui.getByRole("link", { name: "Go to my tests" });
  eq(back.getAttribute("href"), ctRoutes.hub(), "the way back is the hub");
  eq(ui.getAllByRole("heading", { level: 1 }).length, 1, "one heading");
});

await step("the thumb bar's Clear and Questions are never icons alone (UX 12 rule 4): a word under the icon below 640 px, beside it from 640", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  mountRunner(made.id, made.attempt.attempt.id, { width: 320 });
  await qOf(1, 3);
  for (const name of ["Clear", "Questions"]) {
    const b = button(name);
    // Named by the word the student sees, not an aria-label only a screen reader hears.
    assert(!b.hasAttribute("aria-label"), `${name}: no aria-label standing in for a word`);
    const word = [...b.querySelectorAll("span")].find((el) => el.textContent.trim() === name);
    assert(word && !/\b(sr-only|hidden)\b/.test(word.className), `${name}: its word is drawn at 320`);
    assert(b.querySelector("svg"), `${name}: its icon`);
    // A 56 × 48 target, the word under the icon, so the primary keeps its whole label.
    assert(/\bh-12\b/.test(b.className) && /\bw-14\b/.test(b.className) && /\bflex-col\b/.test(b.className), `${name}: 56 × 48, stacked, at 320: ${b.className}`);
  }
  assert(!ui.queryByRole("button", { name: "Palette" }), "no button called Palette: the word is Questions");
  // The bar is the last thing on the page: both words, then the whole primary.
  const tail = () => ui.text().slice(-40);
  assert(/Clear Questions Save & Next$/.test(tail()), `the words and the whole primary at 320: "…${tail()}"`);
  ui.setViewport(768);
  await ui.waitFor(() => /Clear Questions Save & Next$/.test(tail()), { label: `the words at 768 ("…${tail()}")` });
  assert(/\bsm:flex-row\b/.test(button("Questions").className), "from 640 px the word sits beside its icon");
});

// ─── [14] attacked, second pass ─────────────────────────────────────────────
console.log("\n[14] attacked, second pass");

/** The line drops for every request (nothing reaches the server) until up(). */
function lineDown(client) {
  const real = client.rpc;
  let down = true;
  client.rpc = async (fn, args) => {
    if (down) {
      client.calls.push({ name: fn, args: args ?? {}, data: null, error: NETWORK_ERROR });
      return { data: null, error: NETWORK_ERROR, status: 400, statusText: "Bad Request" };
    }
    return real.call(client, fn, args);
  };
  return { up: () => (down = false) };
}

const qid = (label) => world.ids.questions[label];

await step("practice: a multiple-choice right and a numeric wrong, each with its verdict and rows", async () => {
  const SUBJECT = { maths: MATHS, reasoning: REASONING, ga: GA, english: "English Language and Comprehension" };
  const pick = (family) => world.questions.find((q) => q.family === family && q.paper.startsWith("mts") && q.topic && !q.excluded);
  const [mq, nq] = [pick("multi"), pick("numeric")];
  const multi = mq.id;
  const numeric = nq.id;
  const A = world.supabase("studentA");
  const made = await create(A, {
    mode: "practice",
    start: true,
    count: 2,
    scope: world.scope({ nodes: [...new Set([SUBJECT[mq.subject], SUBJECT[nq.subject]])].map((n) => N[n]) }),
    pinned: [multi, numeric],
  });
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  eq(qs.map((q) => q.id).sort(), [multi, numeric].sort(), "the two pinned questions");
  mountRunner(made.id, made.attempt.attempt.id);
  for (let i = 0; i < 2; i++) {
    await qOf(i + 1, 2);
    const q = qs[i];
    if (q.id === multi) {
      answerWith(i + 1, world.keyOf(q.id));
      ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
      await ui.waitFor(() => /Correct\. \d of \d right so far\./.test(ui.text()), { label: "the multiple-choice verdict" });
      const rows = verdictRows();
      for (const k of world.keyOf(q.id)) assert(rows[Number(k)].mine && rows[Number(k)].key, `option ${letter(k)}: yours and the answer; rows ${JSON.stringify(rows)}`);
    } else {
      const wrong = world.wrongAnswerFor(q.id);
      answerWith(i + 1, wrong);
      ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
      await ui.waitFor(() => ui.text().includes(`Not this time — the answer is ${world.keyOf(q.id)}.`), { label: "the numeric verdict" });
      assert(ui.text().includes(String(wrong)), "the typed answer stays on screen");
      assert(!ui.document.querySelector(`input[aria-label="Question ${i + 1}, your answer"]`), "the field is gone: the question is final");
    }
    if (i === 0) ui.click("Next question ›");
  }
});

await step("practice: Clear after a failed check is a skip again; a new answer is checked as new", async () => {
  const client = world.supabase("studentA");
  const { first } = await practiceOne(client);
  answerWith(1, world.keyOf(first.id));
  client.failNext("custom_test_check", NETWORK_ERROR, 1);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.text().includes("Couldn't check — no connection."), { label: "the amber band" });
  assert(!button("Mark for review").disabled, "Mark works on an unchecked answer");
  ui.click("Clear");
  await ui.waitFor(() => ui.queryByRole("button", { name: "Skip ›" }), { label: "Clear: Skip ›" });
  assert(!ui.text().includes("Couldn't check"), "no band beside nothing");
  answerWith(1, world.wrongAnswerFor(first.id));
  await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" }), { label: "a new answer: Check answer" });
  assert(!ui.text().includes("Couldn't check"), "the old failure is not shown beside the new answer");
  ui.click("Check answer");
  await ui.waitFor(() => ui.text().includes("Not this time"), { label: "the new answer checked" });
});

await step("practice: a check already made in another tab: the reply's graded answer is the one shown", async () => {
  // The SQL's reply names the answer it graded (types.ts CtChecked.answer); no
  // wrapper adds it here, so this also pins the server side of that key.
  const client = world.supabase("studentA");
  const { attemptId, first } = await practiceOne(client);
  const wrong = world.wrongAnswerFor(first.id);
  const right = world.keyOf(first.id);
  await world.call("studentA", "custom_test_check", { p_attempt_id: attemptId, p_question_id: first.id, p_answer: wrong, p_seconds: 3 });
  answerWith(1, right);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.text().includes("Not this time"), { label: "the first verdict, repeated" });
  const reply = client.calls.filter((c) => c.name === "custom_test_check").pop();
  eq(reply?.data?.answer, wrong, "the server's repeat reply carries the first, graded answer");
  const rows = verdictRows();
  assert(rows[Number(wrong)].mine && !rows[Number(right)].mine, `"Your answer" is the graded one; rows ${JSON.stringify(rows)}`);
});

await step("practice: a check the server refuses (bad_request) is not offered again for that answer; a changed answer is checked as new", async () => {
  const client = world.supabase("studentA");
  const real = client.rpc;
  let refuse = 1;
  client.rpc = async (fn, args) => {
    if (fn === "custom_test_check" && refuse > 0) {
      refuse--;
      const data = { ok: false, reason: "bad_request" };
      client.calls.push({ name: fn, args, data, error: null });
      return { data, error: null, count: null, status: 200, statusText: "OK" };
    }
    return real.call(client, fn, args);
  };
  const { first } = await practiceOne(client);
  const wrong = world.wrongAnswerFor(first.id);
  answerWith(1, wrong);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" })));
  await ui.waitFor(() => ui.text().includes("Something went wrong. Your choices are kept."), { label: "the refused line" });
  assert(!ui.text().includes("Couldn't check — no connection."), "never called a lost connection");
  assert(!ui.queryByRole("button", { name: "Try again" }), "no Try again: it would be refused again");
  assert(!ui.queryByRole("button", { name: "Check answer" }), "and no Check answer for the same answer");
  ui.getByRole("button", { name: "Next question ›" });
  eq(client.calls.filter((c) => c.name === "custom_test_check").length, 1, "one check sent");
  answerWith(1, world.keyOf(first.id));
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Check answer" }), { label: "a new answer: Check answer" }));
  await ui.waitFor(() => ui.text().includes("Correct."), { label: "the new answer checked" });
});

await step("a save refused 'submitted' (another tab) and one refused 'time_up' both go to the result", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  mountRunner(made.id, attemptId);
  await qOf(1, 3);
  await world.call("studentA", "custom_test_submit", { p_attempt_id: attemptId, p_patch: {} });
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Save & Next");
  await ui.waitFor(() => ui.route()?.path === ctRoutes.result(attemptId), { label: "refused submitted: the result", timeout: 8000 });
  eq(ui.window.localStorage.getItem(`ct-att-${attemptId}`), null, "nothing of it stays on the phone");
  ui.unmount();

  const timed = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
  const timedId = timed.attempt.attempt.id;
  mountRunner(timed.id, timedId);
  await qOf(1, 3);
  await world.backdate(timedId, 1300); // past the deadline and its 15 s grace
  answerWith(1, world.keyOf(timed.attempt.sections[0].questions[0].id));
  ui.click("Save & Next");
  await ui.waitFor(() => ui.route()?.path === ctRoutes.result(timedId), { label: "refused time_up: the result", timeout: 8000 });
  eq((await attemptRow(timedId)).filed_by, "clock", "filed by the clock");
});

await step("a page hidden while a save is out: what changed meanwhile goes the moment that save lands, not after the 3 s pause", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  const attemptId = made.attempt.attempt.id;
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 3);
  const held = client.hold("custom_test_save");
  answerWith(1, world.keyOf(qs[0].id));
  ui.click("Save & Next"); // Q1 goes, and waits
  await qOf(2, 3);
  answerWith(2, world.keyOf(qs[1].id));
  ui.setVisibility(true); // the phone is put away: Q2 cannot go while Q1 is out
  await ui.sleep(50);
  held.release();
  await ui.waitFor(async () => JSON.stringify((await attemptRow(attemptId)).answers[qs[1].id]?.a) === JSON.stringify(world.keyOf(qs[1].id)), {
    label: "Q2 saved well inside the debounce",
    timeout: 1500,
  });
  ui.setVisibility(false);
});

await step("offline when a section's clock ends: the section screen with the next section's live clock, then everything saved once back", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, sectionalInput());
  const attemptId = made.attempt.attempt.id;
  const secs = made.attempt.sections.map((s) => s.questions);
  const client = world.supabase("studentA");
  mountRunner(made.id, attemptId, { client });
  await qOf(1, 8);
  const line = lineDown(client);
  ui.setOnline(false);
  answerWith(1, world.keyOf(secs[0][0].id)); // inside Maths' last moments
  advanceClocks(121000);
  await ui.waitFor(() => ui.text().includes(`Time's up for ${MATHS}.`), { label: "the section screen", timeout: 8000 });
  await ui.waitFor(() => ui.text().includes(`Next: section 2 of 3 · 3 questions ${REASONING}`), { label: "next is Reasoning", timeout: 8000 });
  await ui.waitFor(() => /Its timer has started: 1:5\d left/.test(ui.text()), { label: "Reasoning's clock, from the server's last deadline" });
  ui.click("Go to Reasoning");
  await qOf(4, 8);
  answerWith(4, world.keyOf(secs[1][0].id));
  assert(clockSeconds() <= 120 && clockSeconds() >= 110, `the header shows Reasoning's clock (${clockSeconds()} s)`);
  line.up();
  ui.setOnline(true);
  await ui.waitFor(async () => JSON.stringify((await attemptRow(attemptId)).answers[secs[1][0].id]?.a) === JSON.stringify(world.keyOf(secs[1][0].id)), {
    label: "the Reasoning answer saved once back",
    timeout: 8000,
  });
  eq((await attemptRow(attemptId)).section_index, 1, "the server is in Reasoning too");
  await ui.waitFor(() => !ui.text().includes("Offline · answers kept on this phone"), { label: "the chip goes" });
});

await step("a render between two ticks (an answer) prints the clock as it is now, never as at the last tick", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true, timing: { kind: "total", seconds: 1200 } });
  const qs = made.attempt.sections.flatMap((s) => s.questions);
  mountRunner(made.id, made.attempt.attempt.id);
  await qOf(1, 3);
  await ui.waitFor(() => clockSeconds() !== null, { label: "the clock" });
  // Time moves on (both clocks) and the student answers before the next tick:
  // the answer re-renders the header at once, in the same task.
  advanceClocks(90000);
  answerWith(1, world.keyOf(qs[0].id));
  const shown = clockSeconds();
  assert(shown <= 1111 && shown >= 1105, `the clock shows ${shown} s; 90 s have gone`);
});

await step("focus comes back (UX 8): Keep going, Esc on the sheet, a tile, the sheet's Submit then Keep going, Go to them", async () => {
  const A = world.supabase("studentA");
  const made = await create(A, { count: 3, start: true });
  mountRunner(made.id, made.attempt.attempt.id);
  await qOf(1, 3);
  const focused = () => ui.document.activeElement;
  const where = () => `${focused()?.tagName} "${focused()?.textContent?.trim().slice(0, 30)}"`;
  const openSheet = async () => {
    ui.keyClick(button("Questions"));
    const sheet = await ui.waitFor(() => ui.document.querySelector("[role=dialog]"), { label: "the sheet" });
    await ui.waitFor(() => sheet.contains(focused()), { label: "focus moved into the sheet" });
    // Radix counts the new layer as topmost one render after it mounts; a person is never that quick.
    await ui.sleep(50);
    return sheet;
  };
  ui.keyClick(button("Save & Next"));
  await qOf(2, 3);
  ui.keyClick(button("Save & Next"));
  await qOf(3, 3);
  // The last question's primary reads Submit test and opens it; Keep going gives focus back to it.
  const primary = button("Submit test");
  ui.keyClick(primary);
  await ui.waitFor(() => inDialog("Submit test"), { label: "the dialog" });
  await ui.sleep(50);
  ui.keyClick(inDialog("Keep going"));
  await ui.waitFor(() => !ui.text().includes("Submit your test?"), { label: "Keep going closes it" });
  await ui.waitFor(() => focused() === primary, { label: `focus back on Submit test (is ${where()})` });

  // Esc on the sheet: back on Palette.
  await openSheet();
  ui.press("Escape");
  await ui.waitFor(() => !ui.text().includes("Question palette"), { label: "Esc closes the sheet" });
  await ui.waitFor(() => focused() === button("Questions"), { label: `focus back on Palette (is ${where()})` });

  // A tile: on the question it went to.
  await openSheet();
  ui.keyClick(tile("Question 2, skipped"));
  await qOf(2, 3);
  await ui.waitFor(() => focused()?.tagName === "H2" && focused().textContent.includes("Q 2 of 3"), { label: `focus on Q 2's heading (is ${where()})` });

  // The sheet's Submit test: the dialog takes focus; Keep going gives it back to Palette.
  await openSheet();
  ui.keyClick(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => inDialog("Submit test") && !ui.text().includes("Question palette"), { label: "the dialog, the sheet gone" });
  await ui.waitFor(() => focused()?.closest("[role=alertdialog]"), { label: `focus in the dialog (is ${where()})` });
  await ui.sleep(50);
  assert(focused()?.closest("[role=alertdialog]"), `focus stays in the dialog once the sheet has gone (is ${where()})`);
  ui.keyClick(inDialog("Keep going"));
  await ui.waitFor(() => !ui.text().includes("Submit your test?"), { label: "Keep going closes it" });
  await ui.waitFor(() => focused() === button("Questions"), { label: `focus back on Palette (is ${where()})` });

  // Go to them: on the question it went to, not on what opened the dialog.
  ui.keyClick(button("Prev"));
  await qOf(1, 3);
  await openSheet();
  ui.keyClick(ui.getAllByRole("button", { name: "Submit test" })[0]);
  await ui.waitFor(() => inDialog("Submit test"), { label: "the dialog" });
  await ui.sleep(50);
  ui.keyClick(ui.getAllByRole("button", { name: "Go to them" })[0]);
  await ui.waitFor(() => !ui.text().includes("Submit your test?"), { label: "Go to them closes it" });
  await ui.waitFor(() => focused()?.tagName === "H2" && /Q \d of 3/.test(focused().textContent), { label: `focus on the question's heading (is ${where()})` });
});

console.log(`\n  ${passed} passed, ${failed} failed\n`);
await world.close();
process.exit(failed ? 1 : 0);
