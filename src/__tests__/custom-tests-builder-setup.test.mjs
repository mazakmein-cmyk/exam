/**
 * custom-tests-builder-setup.test.mjs — the builder's second step, "Your test"
 * (with its question list, a side trip from it) and its Start, mounted for real
 * against the real SQL (docs/custom-tests-ux.md 3.7, 3.9, 4.6, 4.7, 4.10 and
 * the state table).
 *
 * Your test shows what everyone decides — the topics, how many, how long, which
 * mode. What few change (Split into sections, the name) is under "More options":
 * closed until asked for, open by itself once it holds something of the
 * student's, and then open until they close it.
 *
 * The two step components run inside the REAL BuilderProvider, in a small
 * frame of this test's own (the builder page is another slice's): a receipt
 * line, the Start button wired to useStartFlow, its error line and dialogs,
 * and two buttons that tick a subject the way the tree would. Everything below
 * the frame — the hooks, api.ts, the SQL functions — is the shipped code;
 * the database is PGlite running the migrations, seeded by customTestsWorld.
 *
 *   [1] the list: 20 rows in the server's order, page 2 numbered 21–40, the
 *       page change scrolls and focuses; a row opens with its options and no
 *       answer, one at a time; ↑/↓ and X from the keyboard
 *   [2] Pin marks the row and the Pinned view lists it; pinning when the pins
 *       fill the test raises N and says so
 *   [3] Remove leaves a stub, Undo restores it, the Removed view puts it back
 *   [4] set-up: 500 clamps to the limit with its reason; 12 minutes under
 *       "Set my own" sticks; the chips never pass what can be drawn
 *   [5] sections for two subjects share N; a section count clamps at what it
 *       can draw; "Each section" brings the minute fields
 *   [6] Start: a dropped connection keeps the choices and Try again (same
 *       token) builds once and lands on the runner; the test holds the pins
 *       and not the removed question; the same token again builds nothing new
 *   [7] daily limit: the dialog, and nothing is created
 *   [8] saved limit: the ticked tests are deleted, then the test is created
 *   [9] a paper taken down between the list and Start: "We could draw…",
 *       then "Start with n" works
 *   [17]–[26] sections shaped by hand (UX 11), by tapping as a student would:
 *       the owner's four examples, each started and read back from the
 *       database (sections in order, every question inside its section's
 *       topics); the Move surface and its choices, Escape and focus; stubs and
 *       Undo; a section emptied by Move; one section left → off, and Undo;
 *       "Add a section" with nothing ticked; the remove confirmation and its
 *       target; Move section up/down; "Start again …"; the 8-section limit;
 *       keyboard only; a reload; picks changed (11.5); the popover from 768 px
 *  [27]–[28] found in the hostile review: a stub whose Undo could no longer
 *       work (the picks changed) leaves the screen; a section whose every
 *       question is left out says it is skipped, and Start builds the rest
 *
 * Prints SKIP and exits 0 without esbuild, jsdom or PGlite.
 * Run: node src/__tests__/custom-tests-builder-setup.test.mjs
 */

import { createWorld } from "./helpers/customTestsWorld.mjs";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";

// ─── The frame: the real provider and steps, a stand-in bar ─────────────────
const FRAME = `
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BuilderProvider, useBuilder } from "@/components/customTests/builder/BuilderProvider";
import { StepQuestions } from "@/components/customTests/builder/StepQuestions";
import { StepSetup } from "@/components/customTests/builder/StepSetup";
import { useStartFlow } from "@/components/customTests/builder/StartButton";
import { makeClientToken, newDraft } from "@/lib/customTests/draft";

function Bar() {
    const b = useBuilder();
    const flow = useStartFlow();
    // What the tree's subject row does when ticked, found by the subject's name.
    const tick = (name: string) => {
        const mkey = b.index.subjects.find((k) => b.index.rows.get(k)?.name === name);
        if (mkey) b.tickNode(mkey);
    };
    // What the tree does for any row (a chapter or a topic too), found by its name: the sections cases tick topics.
    const tickRow = (name: string) => {
        const mkey = [...b.index.rows.keys()].find((k) => b.index.rows.get(k)?.name === name);
        if (mkey) b.tickNode(mkey);
        return !!mkey;
    };
    useEffect(() => {
        (window as unknown as { __tickRow?: (name: string) => boolean }).__tickRow = tickRow;
        // What step 2's "Leave out" does, for questions as the server lists them.
        (window as unknown as { __leaveOut?: (qs: Parameters<typeof b.remove>[0][]) => void }).__leaveOut = (qs) => qs.forEach((q) => b.remove(q));
    });
    return (
        <div data-test-bar="">
            <p data-receipt="">{b.bar.receipt}</p>
            <button type="button" onClick={() => tick("Numerical and Mathematical Ability")}>Tick Maths</button>
            <button type="button" onClick={() => tick("Reasoning Ability and Problem Solving")}>Tick Reasoning</button>
            <button type="button" onClick={flow.start} disabled={flow.pending}>
                {flow.pending ? "Building your test…" : "Start test"}
            </button>
            {flow.errorLine && (
                <p data-error-line="">
                    {flow.errorLine}
                    <button type="button" onClick={flow.retry}>Try again</button>
                </p>
            )}
            {flow.overlays}
        </div>
    );
}

export default function Frame({ category, n, answerTypes, reload }: { category: string; n?: number; answerTypes?: ("single" | "multi" | "numeric")[]; reload?: boolean }) {
    const [params] = useSearchParams();
    const step = params.get("step") === "setup" ? "setup" : "questions";
    const [draft] = useState(() => {
        // A reload: the builder starts from the draft saved on the phone, as the real page does.
        if (reload) return undefined;
        const d = newDraft(makeClientToken(), { categories: [category], language: "en" });
        const f = answerTypes ? { ...d, filters: { ...d.filters, answer_types: answerTypes } } : d;
        return n ? { ...f, n, nTouched: true } : f;
    });
    return (
        <BuilderProvider step={step} initialDraft={draft}>
            {step === "questions" ? <StepQuestions /> : <StepSetup />}
            <Bar />
        </BuilderProvider>
    );
}
`;

const bundle = await bundleScreens({ name: "builder-setup", entries: { Frame: { code: FRAME } } });
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log("  ⏭  SKIP — this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  process.exit(0);
}

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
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
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m || "mismatch"}: expected ${y}, got ${x}`);
};

const ROUTES = { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts } } };
const ATTEMPT = bundle.CT_ROUTE_PATTERNS.attempt;
const studentA = world.ids.users.studentA;
const client = world.supabase("studentA");

let ui = null;
function mount(url, props = {}) {
  ui?.unmount();
  client.calls.length = 0;
  ui = mountScreen(bundle, {
    supabase: client,
    url,
    routes: { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts, ...props } } },
  });
  return ui;
}

const rows = () => [...ui.document.querySelectorAll('ol[aria-label="Questions"] > li[data-qid]')];
const rowNumber = (li) => Number(li.textContent.trim().match(/^\d+/)?.[0]);
const rowOf = (id) => ui.document.querySelector(`li[data-qid="${id}"]`);
const receipt = () => ui.document.querySelector("[data-receipt]")?.textContent ?? "";
const myTests = () => world.sql("select id, name, sections, question_count, timing, total_seconds, client_token from public.custom_tests where user_id = $1 order by created_at", [studentA]);
async function commit(field, value) {
  field.focus();
  ui.type(field, value);
  field.blur();
}
const spin = (name) => ui.getByRole("spinbutton", { name });
// "More options" on Your test: Split into sections, and the name. Role queries here also find what a closed
// block holds (jsdom lays nothing out), so every step opens it first, as a student must.
const moreButton = () => ui.document.querySelector('[data-block="more"] button[aria-expanded]');
const moreBody = () => ui.document.getElementById(moreButton()?.getAttribute("aria-controls") ?? "-");
const moreOpen = () => moreButton()?.getAttribute("aria-expanded") === "true" && moreBody()?.hidden === false;
const moreWords = () => (moreButton()?.textContent ?? "").replace(/\s+/g, " ").trim();
async function openMore() {
  await ui.waitFor(() => moreButton(), { label: "More options" });
  if (!moreOpen()) ui.click(moreButton());
  await ui.waitFor(() => moreOpen(), { label: "More options open" });
}
/** The Time control's one row of choices, as words. */
const timeRow = () => [...ui.document.querySelectorAll("[data-time-choices] label")].map((l) => l.textContent.replace(/\s+/g, " ").trim());

const serverPage = async (page) =>
  (await world.call("studentA", "custom_test_questions", { p_scope: world.scope(), p_page: page, p_page_size: 20 })).questions;

const page1 = await serverPage(1);
const page2 = await serverPage(2);
const pinA = page1[0].id;
const pinB = page1[1].id;
const removedId = page1[2].id;
/**
 * A finger's deliberate tap on something that has just appeared: after the kit's tap guard (R3, 400 ms).
 * 700, not 450: the guard counts from the first frame after the surface is in the page, and on a busy
 * machine that frame comes late — with 50 ms to spare the tap was swallowed and the step timed out
 * (seen in the journey suite, 2026-12-06, while other work was running).
 */
const SETTLED = 700;

console.log("\ncustom-tests-builder-setup\n");

// ─── [1] The list ───────────────────────────────────────────────────────────
await step("[1] 20 rows in the server's order; page 2 numbered from 21, scrolled to and focused", async () => {
  mount("/custom-tests/new?step=questions", { n: 1 });
  await ui.waitFor(() => /Here are your 120 questions/.test(ui.text()), { label: "the heading with the count" });
  await ui.waitFor(() => rows().length === 20, { label: "20 rows" });
  eq(rows().map((li) => li.dataset.qid), page1.map((q) => q.id), "page 1 in the server's order");
  eq(rows().map(rowNumber), Array.from({ length: 20 }, (_, i) => i + 1), "numbers 1–20");
  assert(/We'll pick 1 at random\. To be sure of a question, tap Always include; to skip one, tap Leave out\./.test(ui.text()), "the pick line");
  // The lists to choose between appear only once something is in them (UX 12 rule 1): never "Always included 0".
  assert(!ui.document.querySelector('[role="group"][aria-label="Show"]') && !/Always included\s0|Left out\s0/.test(ui.text()), "no empty lists offered");
  // …but their row's place is kept from the start (R3, H4): the first Always include must not push the list
  // down under the finger. The same row, not shown, not read, not reachable.
  const space = ui.document.querySelector("[data-views-space]");
  assert(space && space.getAttribute("aria-hidden") === "true" && /\binvisible\b/.test(space.className), "the views row's place is kept, unseen");
  eq(space.querySelectorAll("button, [tabindex]").length, 0, "nothing in it can be reached");
  const list = ui.document.querySelector('ol[aria-label="Questions"]');
  assert(space.compareDocumentPosition(list) & 4, "above the list, where the row will be");

  const before = ui.scrolls.length;
  ui.click(ui.getByRole("button", { name: "Next page" }));
  await ui.waitFor(() => rows()[0]?.dataset.qid === page2[0].id, { label: "page 2" });
  eq(rows().map((li) => li.dataset.qid), page2.map((q) => q.id), "page 2 in the server's order");
  eq(rowNumber(rows()[0]), 21, "page 2 starts at 21");
  eq(rowNumber(rows()[19]), 40, "and ends at 40");
  assert(ui.scrolls.length > before, "a page change scrolls to the list");
  await ui.waitFor(() => rows()[0].contains(ui.document.activeElement), { label: "focus on the first row of the new page" });
  assert(/Page 2 of 6/.test(ui.text()), "Page 2 of 6");

  ui.click(ui.getByRole("button", { name: "Previous page" }));
  await ui.waitFor(() => rows()[0]?.dataset.qid === page1[0].id, { label: "back on page 1" });
});

await step("[1] a row opens in place: options, path, source, the pair — and never an answer; one open at a time", async () => {
  const fourth = rowOf(page1[3].id);
  ui.click(fourth.querySelector("button[data-row-focus]"));
  await ui.waitFor(() => rowOf(page1[3].id).querySelector('[role="group"]'), { label: "row 4 open" });
  const open = rowOf(page1[3].id);
  assert(open.querySelector('ol[aria-label="Options"] li'), "options are listed");
  const source = page1[3].source;
  // The paper's number is held to its name by a no-break space (display only): compare words, not space characters.
  assert(open.textContent.replace(/\s+/g, " ").includes(`From ${source.name}`), "From {paper}");
  if (source.number != null) assert(open.textContent.includes(`Q ${source.number}`), "and its number");
  assert(/Always include/.test(open.textContent) && /Leave out/.test(open.textContent) && /Close/.test(open.textContent), "the pair and Close");
  assert(!/\bAnswer\b/.test(ui.allText()), "no answer on the page");
  const listCalls = client.calls.filter((c) => c.name === "custom_test_questions" && c.data);
  assert(listCalls.length > 0, "the list came from custom_test_questions");
  for (const c of listCalls) {
    for (const q of c.data.questions ?? []) {
      assert(!("correct_answer" in q) && !("answer_hint" in q), "a listed question carries no key");
    }
  }

  ui.click(rowOf(page1[4].id).querySelector("button[data-row-focus]"));
  await ui.waitFor(() => rowOf(page1[4].id).querySelector('[role="group"]'), { label: "row 5 open" });
  assert(!rowOf(page1[3].id).querySelector('[role="group"]'), "row 4 closed when row 5 opened");
  ui.click(ui.getByRole("button", { name: /^Close/ }));
  await ui.waitFor(() => !rowOf(page1[4].id).querySelector('[role="group"]'), { label: "row 5 closed" });
});

await step("[1] keyboard: ↓ moves to the next row, X removes it", async () => {
  const sixth = rowOf(page1[5].id).querySelector("button[data-row-focus]");
  sixth.focus();
  ui.press("ArrowDown");
  await ui.waitFor(() => rowOf(page1[6].id).contains(ui.document.activeElement), { label: "focus on row 7" });
  ui.press("x");
  await ui.waitFor(() => /Left out/.test(rowOf(page1[6].id).textContent) && rowOf(page1[6].id).querySelector('button[aria-label^="Undo"]'), { label: "row 7 a stub" });
  ui.keyClick(rowOf(page1[6].id).querySelector('button[aria-label^="Undo"]'));
  await ui.waitFor(() => rowOf(page1[6].id).querySelector('button[aria-label="Always include question 7"]'), { label: "row 7 back" });
});

// ─── [2] Pins ───────────────────────────────────────────────────────────────
await step("[2] Always include marks the row; its list shows it; including one more when they fill the test raises N and says so", async () => {
  const pin1 = ui.getByRole("button", { name: "Always include question 1" });
  const kept = ui.document.querySelector("[data-views-space]");
  ui.click(pin1);
  await ui.waitFor(() => ui.getByRole("button", { name: "Always include question 1" }).getAttribute("aria-pressed") === "true", { label: "row 1 pinned" });
  assert(/Always included/.test(ui.getByRole("button", { name: "Always include question 1" }).textContent), "the words Always included");
  assert(!/Your test is now/.test(ui.text()), "one always-included question fits a test of one");

  ui.click(ui.getByRole("button", { name: "Always include question 2" }));
  await ui.waitFor(() => /Your test is now 2 questions, to fit every question you always include\./.test(ui.text()), { label: "the raise message" });
  const real = ui.document.querySelector('[role="group"][aria-label="Show"]');
  assert(real && !ui.document.querySelector("[data-views-space]"), "the real row replaces its kept place");
  eq(real.className, kept.className.replace(/\s*\binvisible\b/, ""), "the same box as the place kept for it, so nothing below moved");
  eq([...real.children].map((c) => c.className.replace(/\s*\btext-center\b/, "")), [...kept.children].map((c) => c.className.replace(/\s*\btext-center\b/, "")), "segment for segment");
  await ui.waitFor(() => /We'll pick 2 at random/.test(ui.text()), { label: "N is now 2" });

  ui.click(ui.getByRole("button", { name: /^Always included\s2$/ }));
  await ui.waitFor(() => /These are always in your test\./.test(ui.text()) && rows().length === 2, { label: "the Pinned view" });
  eq(rows().map((li) => li.dataset.qid), [pinA, pinB], "pins in pin order");
  // The same toggle as on the All list (UX 12 rule 2), shown pressed: tapping it again lets the question be picked at random.
  eq(ui.queryByRole("button", { name: "Always include question 1" })?.getAttribute("aria-pressed"), "true", "rows offer the same pressed toggle");
  ui.click(ui.getByRole("button", { name: "All 120" }));
  await ui.waitFor(() => rows().length === 20, { label: "back to All" });
});

// ─── [3] Removals ───────────────────────────────────────────────────────────
await step("[3] Leave out leaves a stub, Undo restores it, the Left out list puts it back", async () => {
  // jsdom lays nothing out: give row 3 the height a phone gives it, as the row draws again.
  Object.defineProperty(rowOf(removedId), "offsetHeight", { configurable: true, get: () => 98 });
  // Any render measures it: open row 5 and close it again.
  ui.click(rowOf(page1[4].id).querySelector("button[data-row-focus]"));
  await ui.waitFor(() => rowOf(page1[4].id).querySelector('[role="group"]'), { label: "row 5 open" });
  ui.click(ui.getByRole("button", { name: /^Close/ }));
  await ui.waitFor(() => !rowOf(page1[4].id).querySelector('[role="group"]'), { label: "row 5 closed" });
  ui.click(ui.getByRole("button", { name: "Leave out question 3" }));
  await ui.waitFor(() => rowOf(removedId).querySelector('button[aria-label="Undo leaving out question 3"]'), { label: "the stub" });
  assert(rowOf(removedId).textContent.includes("Left out ·"), "it says Left out");
  eq(rows().length, 20, "the stub keeps its place");
  // As tall as the row it replaced: nothing below moves under a double tap's second half (R3, H3).
  eq(rowOf(removedId).style.minHeight, "98px", "the stub keeps the row's height");
  // The stub's Undo comes up where Leave out was: a pointer press in its first 400 ms is the double tap, not a choice.
  const undo3 = () => rowOf(removedId).querySelector('button[aria-label="Undo leaving out question 3"]');
  ui.click(undo3());
  await ui.sleep(60);
  assert(undo3(), "a tap at once does not undo (the second half of a double tap)");
  await ui.sleep(SETTLED);
  ui.click(undo3());
  await ui.waitFor(() => ui.queryByRole("button", { name: "Leave out question 3" }), { label: "row 3 back" });

  ui.click(ui.getByRole("button", { name: "Leave out question 3" }));
  await ui.waitFor(() => /Left out\s1/.test(ui.text()), { label: "Left out 1" });
  ui.click(ui.getByRole("button", { name: /^Left out\s1$/ }));
  await ui.waitFor(() => /These won't be in your test\./.test(ui.text()) && rows().length === 1, { label: "the Removed view" });
  // The Removed view calls it by its number in the All list (3), not its place in this list (1).
  assert(!ui.queryByRole("button", { name: "Put back question 1" }), "no second number for the same question");
  ui.click(ui.getByRole("button", { name: "Put back question 3" }));
  await ui.waitFor(() => /None left out\./.test(ui.text()), { label: "none left out" });

  ui.click(ui.getByRole("button", { name: /^All/ }));
  await ui.waitFor(() => rows().length === 20, { label: "All again" });
  ui.click(ui.getByRole("button", { name: "Leave out question 3" }));
  await ui.waitFor(() => /Left out\s1/.test(ui.text()), { label: "left out for good" });
  assert(/119 questions · 2 always included · 1 left out/.test(receipt()), `the receipt counts it: ${receipt()}`);
});

// ─── [4] Set up ─────────────────────────────────────────────────────────────
const chipValues = () =>
  ui.getAllByRole("button").filter((b) => b.closest('[aria-label="Quick sizes"]')).map((b) => Number(b.textContent.replace(/[^\d]/g, "")));
const drawableShown = () => Number(ui.text().match(/of ([\d,]+)\savailable/)?.[1].replace(/,/g, ""));

await step("[4] 500 clamps to the limit with its reason; the chips stay inside what can be drawn", async () => {
  ui.navigate("/custom-tests/new?step=setup");
  await ui.waitFor(() => /Your test is ready/.test(ui.text()), { label: "step 3" });
  // Said once: the size says what it is out of, the Topics card right above says what was done in the list.
  eq(ui.document.querySelector("[data-count-of]").textContent.replace(/\s+/g, " ").trim(), "of 119 available", "the size says what it is out of, and nothing twice");
  const topicsCard = ui.document.querySelector('[data-block="topics"]').textContent.replace(/\s+/g, " ");
  assert(/See the 119 questions\s?2 always included · 1 left out/.test(topicsCard), `the Topics card says what was done in the list: ${topicsCard}`);
  await commit(spin("How many questions"), "500");
  await ui.waitFor(() => spin("How many questions").value === "100", { label: "clamped to 100" });
  assert(/100 is the most in one test\./.test(ui.text()), "the reason");
  const chips = chipValues();
  assert(chips.length > 0 && chips.every((v) => v <= Math.min(drawableShown(), 100) && v >= 2), `chips inside the bounds: ${chips}`);
  eq(chips, [10, 25, 50, 100], "10, 25, 50, 100");
});

await step("[4] 12 minutes under Set my own sticks", async () => {
  ui.click(ui.getByRole("radio", { name: /Set my own/ }));
  await ui.waitFor(() => ui.queryByRole("spinbutton", { name: "Minutes" }), { label: "the minute field" });
  await commit(spin("Minutes"), "12");
  await ui.waitFor(() => spin("Minutes").value === "12", { label: "12 min" });
  await ui.waitFor(() => /100 questions · 12 min · Exam mode/.test(receipt()), { label: `receipt with 12 min (${receipt()})` });
  await ui.sleep(400);
  eq(spin("Minutes").value, "12", "still 12");
});

// ─── [5] Sections ───────────────────────────────────────────────────────────
await step("[5] two subjects: N re-clamps; sections share N; a count clamps at its availability; Each section shows minutes", async () => {
  ui.click(ui.getByRole("button", { name: "Tick Maths" }));
  await ui.waitFor(() => /Topics Numerical and Mathematical Ability Change/.test(ui.text()), { label: "Maths ticked" });
  // Maths alone can draw fewer than the 100 asked: N follows, and step 3 says so.
  const mathsOnly = drawableShown();
  await ui.waitFor(() => new RegExp(`Only ${mathsOnly} questions now — set to ${mathsOnly}\\.`).test(ui.text()), { label: "the re-clamp notice" });
  eq(spin("How many questions").value, String(mathsOnly), "N re-clamped");
  ui.click(ui.getByRole("button", { name: "Tick Reasoning" }));
  await ui.waitFor(() => /Topics Numerical and Mathematical Ability, Reasoning Ability and Problem Solving Change/.test(ui.text()), { label: "both ticked" });
  const drawable = drawableShown();
  assert(drawable > mathsOnly && drawable < 100, `drawable for two subjects: ${drawable}`);
  const chips = chipValues();
  assert(chips.every((v) => v <= drawable), `chips never pass ${drawable}: ${chips}`);
  assert(chips.includes(drawable), `"All ${drawable}" is offered`);

  await commit(spin("How many questions"), "20");
  await ui.waitFor(() => spin("How many questions").value === "20", { label: "N = 20" });

  // Sections and the name are under "More options": closed, and saying what is inside, until asked for.
  eq(moreButton().getAttribute("aria-expanded"), "false", "More options starts closed");
  assert(moreBody().hidden, "what it holds is not on screen");
  eq(moreWords(), "More optionsSplit into sections · Name your testShow", "the row says what is inside, and what a tap does");
  assert(!/Like the real exam: each section has its own questions\./.test(ui.text()) && !/\bRename\b/.test(ui.text()), "neither the sections switch nor the name is shown yet");
  await openMore();
  assert(moreWords().endsWith("Hide"), `open, it offers to hide: ${moreWords()}`);
  const toggle = ui.getByRole("switch");
  assert(moreBody().contains(toggle) && moreBody().contains(ui.getByRole("button", { name: /^Rename test, / })), "it holds the sections switch and the name");
  assert(!toggle.disabled, "the switch is offered for two subjects");
  // Off, the line says what sections are; Move is named only once there is a Move on screen (UX 12 rule 8).
  assert(/Like the real exam: each section has its own questions\./.test(ui.text()) && !/Tap Move/.test(ui.text()), "the off line under the switch");
  ui.click(toggle);
  await ui.waitFor(() => /Each section has its own questions\. Tap Move to put a topic in another section\./.test(ui.text()), { label: "the helper line once on" });
  await ui.waitFor(() => ui.getAllByRole("spinbutton").filter((s) => /^Questions in /.test(s.getAttribute("aria-label"))).length === 2, { label: "two section cards" });
  const counts = ui.getAllByRole("spinbutton").filter((s) => /^Questions in /.test(s.getAttribute("aria-label")));
  eq(counts.map((s) => s.value), ["10", "10"], "N shared evenly");
  assert(moreWords().startsWith("More optionsSplit into 2 sections · Name your test"), `the row now counts the sections: ${moreWords()}`);
  assert(/20 · set by your sections/.test(ui.text()), "How many is set by the sections");
  assert(!ui.queryByRole("spinbutton", { name: "How many questions" }), "and read-only");

  const first = counts[0];
  const available = Number(first.closest("li").textContent.match(/of (\d+)/)[1]);
  await commit(first, "999");
  await ui.waitFor(() => counts[0].isConnected && ui.getAllByRole("spinbutton").find((s) => s.getAttribute("aria-label") === first.getAttribute("aria-label")).value === String(available), { label: `clamped to ${available}` });
  assert(new RegExp(`Only ${available} questions — set to ${available}\\.`).test(ui.text()), "the section's reason");
  await commit(ui.getByRole("spinbutton", { name: first.getAttribute("aria-label") }), "10");
  await ui.waitFor(() => /Total: 20 questions/.test(ui.text()), { label: "Total: 20 questions" });

  ui.click(ui.getByRole("radio", { name: "One for each section" }));
  await ui.waitFor(() => ui.getAllByRole("spinbutton").filter((s) => /^Minutes for /.test(s.getAttribute("aria-label"))).length === 2, { label: "minute fields" });
  assert(/Sections run in order\. You can't go back to a finished section\./.test(ui.text()), "the in-order line");
  // The Time block follows: the total of the section clocks, or no timer — and no time of the student's own.
  await ui.waitFor(() => timeRow().length === 2, { label: `the Time row for section clocks (${timeRow()})` });
  assert(/^\d+ minin total$/.test(timeRow()[0]) && timeRow()[1] === "No timer", `the Time row: ${timeRow()}`);
  assert(/Each section has its own timer\./.test(ui.text()), "and it says why");
});

// ─── [6] Start ──────────────────────────────────────────────────────────────
let created = null;
await step("[6] a dropped connection keeps the choices; Try again builds once and lands on the runner", async () => {
  client.failNext("custom_test_create");
  ui.click(ui.getByRole("button", { name: "Start test" }));
  await ui.waitFor(() => /Couldn't reach the server\. Your choices are kept\./.test(ui.text()), { label: "the error line" });
  eq((await myTests()).length, 0, "nothing built");
  assert(/Your test is ready/.test(ui.text()) && /Total: 20 questions/.test(ui.text()), "the choices are still there");

  ui.click(ui.getByRole("button", { name: "Try again" }));
  await ui.waitFor(() => ui.route()?.pattern === ATTEMPT, { label: "the runner route" });
  const tests = await myTests();
  eq(tests.length, 1, "one test");
  created = tests[0];
  assert(ui.route().path.includes(created.id), "the runner of that test");
  const creates = client.calls.filter((c) => c.name === "custom_test_create");
  eq(creates.length, 2, "two calls");
  eq(creates[0].args.p_test.client_token, creates[1].args.p_test.client_token, "the retry kept the token");

  const sections = created.sections;
  eq(sections.length, 2, "two sections");
  eq(created.timing, "sections", "a clock per section");
  eq(created.question_count, 20, "20 questions");
  const ids = sections.flatMap((s) => s.question_ids);
  assert(ids.includes(pinA) && ids.includes(pinB), "the pinned questions are in it");
  assert(!ids.includes(removedId), "the removed one is not");
  const attempts = await world.sql("select count(*)::int as n from public.custom_test_attempts where test_id = $1", [created.id]);
  eq(attempts[0].n, 1, "and it was started");
});

await step("[6] the same token again builds nothing new", async () => {
  const last = client.calls.filter((c) => c.name === "custom_test_create").pop();
  const again = await world.call("studentA", "custom_test_create", { p_test: last.args.p_test });
  eq(again.ok, true, "answered");
  eq(again.id, created.id, "the first test");
  eq((await myTests()).length, 1, "still one test");
});

// ─── [7] Daily limit ────────────────────────────────────────────────────────
await step("[7] daily limit reached: the dialog, the step-3 notice, nothing created", async () => {
  // The server reads max_tests_per_day in 1..200 (a 0 falls back to 20): one built today is the limit.
  await world.setSettings({ max_tests_per_day: 1 });
  mount("/custom-tests/new?step=setup");
  await ui.waitFor(() => /Your test is ready/.test(ui.text()), { label: "step 3" });
  await ui.waitFor(() => /You've built 1 test today, the daily limit\./.test(ui.text()), { label: "the notice before Start" });
  ui.click(ui.getByRole("button", { name: "Start test" }));
  await ui.waitFor(() => ui.queryByRole("alertdialog"), { label: "the dialog" });
  const dialog = ui.getByRole("alertdialog");
  assert(/the daily limit/.test(dialog.textContent) && /New tests open again at midnight\./.test(dialog.textContent), "its words");
  assert([...dialog.querySelectorAll("button")].some((b) => b.textContent.trim() === "Go to my tests"), "Go to my tests");
  eq((await myTests()).length, 1, "nothing created");
  ui.click([...dialog.querySelectorAll("button")].find((b) => b.textContent.trim() === "Close"));
  await ui.waitFor(() => !ui.queryByRole("alertdialog"), { label: "closed" });
  await world.setSettings({ max_tests_per_day: 20 });
});

// ─── [8] Saved limit ────────────────────────────────────────────────────────
await step("[8] saved limit: the ticked tests are deleted, then the test is created", async () => {
  const extra = [];
  for (let i = 0; i < 4; i++) {
    const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5 }) });
    assert(t.ok, "seeded a saved test");
    extra.push(t.id);
  }
  await world.setSettings({ max_saved: 5 });
  mount("/custom-tests/new?step=setup");
  await ui.waitFor(() => /Your test is ready/.test(ui.text()), { label: "step 3" });
  ui.click(ui.getByRole("button", { name: "Start test" }));
  await ui.waitFor(() => /You have 5 saved tests, the most you can keep\./.test(ui.text()), { label: "the saved-limit dialog" });
  const dialog = ui.getByRole("alertdialog");
  assert(/To make room, delete the ticked tests: the ones you have used least\. Their results are deleted too\./.test(dialog.textContent), "why these are ticked, and the warning");
  const boxes = [...dialog.querySelectorAll('input[type="checkbox"]')];
  eq(boxes.length, 4, "four candidates (the started test is not offered)");
  assert(boxes.every((b) => b.checked), "pre-ticked");
  // Each candidate is its name over a quieter usage line, never run together with a dash.
  const usage = [...dialog.querySelectorAll("label span.text-xs")].map((el) => el.textContent);
  assert(usage.length === 4 && usage.every((t) => t === "never taken"), `never taken, on its own line: ${JSON.stringify(usage)}`);
  assert(!/— never taken/.test(dialog.textContent), "no dash between the name and its usage");
  ui.click(ui.getByRole("button", { name: "Delete 4 tests and continue" }));
  await ui.waitFor(() => ui.route()?.pattern === ATTEMPT, { label: "on to the runner" });
  const tests = await myTests();
  eq(tests.length, 2, "the first test and the new one");
  assert(extra.every((id) => !tests.some((t) => t.id === id)), "the ticked tests are gone");
  assert(tests.some((t) => t.id === created.id), "the started test stayed");
});

// ─── [9] Fewer than asked ───────────────────────────────────────────────────
await step("[9] a paper taken down after the choice: We could only find…, then Start with n questions", async () => {
  mount("/custom-tests/new?step=setup");
  await ui.waitFor(() => /Your test is ready/.test(ui.text()) && /of 120\savailable/.test(ui.text()), { label: "step 3, all 120" });
  await commit(spin("How many questions"), "100");
  await ui.waitFor(() => spin("How many questions").value === "100", { label: "N = 100" });
  await world.unpublish("mts1");
  try {
    ui.click(ui.getByRole("button", { name: "Start test" }));
    await ui.waitFor(() => /We could only find 80 of your 100\./.test(ui.text()), { label: "the short-draw dialog" });
    assert(/You can start with these 80, or change your test\./.test(ui.text()), "the two ways forward");
    assert(!/taken down|no longer available/.test(ui.text()), "no guessed cause (R5)");
    eq((await myTests()).length, 2, "nothing exists yet");
    ui.click(ui.getByRole("button", { name: "Start with 80 questions" }));
    await ui.waitFor(() => ui.route()?.pattern === ATTEMPT, { label: "on to the runner" });
    const tests = await myTests();
    eq(tests.length, 3, "built");
    eq(tests[tests.length - 1].question_count, 80, "with 80 questions");
    // The auto name carries the size: it says 80, not the 100 first asked for.
    assert(/ · 80 Q$/.test(tests[tests.length - 1].name), `named for 80: ${tests[tests.length - 1].name}`);
  } finally {
    await world.publish("mts1");
  }
});

// ─── [10]– review, run 2 ────────────────────────────────────────────────────
await step("[10] an own time outlives the step: after step 2 and back, 'At 10 questions… (Use 10 min)' is still offered", async () => {
  mount("/custom-tests/new?step=setup");
  await ui.waitFor(() => /Your test is ready/.test(ui.text()) && /of 120\savailable/.test(ui.text()), { label: "step 3" });
  ui.click(ui.getByRole("radio", { name: /Set my own/ }));
  await ui.waitFor(() => ui.queryByRole("spinbutton", { name: "Minutes" }), { label: "the minute field" });
  await commit(spin("Minutes"), "12");
  await ui.waitFor(() => / · 12 min · /.test(receipt()), { label: `12 min (${receipt()})` });
  await commit(spin("How many questions"), "10");
  const hint = "At 10 questions the suggested time is 10 min.";
  await ui.waitFor(() => ui.text().includes(hint), { label: "the hint after N changed" });
  // Away to step 2 and back: Set up mounts again, the draft is the same.
  ui.navigate("/custom-tests/new?step=questions");
  await ui.waitFor(() => /Here are your/.test(ui.text()), { label: "step 2" });
  ui.navigate("/custom-tests/new?step=setup");
  await ui.waitFor(() => ui.queryByRole("spinbutton", { name: "Minutes" })?.value === "12", { label: "back on step 3, still 12 min" });
  await ui.waitFor(() => ui.text().includes(hint), { label: "the hint is still there" });
  ui.click(ui.getByRole("button", { name: "Use 10 min" }));
  await ui.waitFor(() => / · 10 min · /.test(receipt()), { label: `Use 10 min (${receipt()})` });
});

await step("[11] one question gone since the choice: built at once with the rest, a toast says so, the name says 27", async () => {
  mount("/custom-tests/new?step=setup");
  await ui.waitFor(() => /Your test is ready/.test(ui.text()), { label: "step 3" });
  ui.click(ui.getByRole("button", { name: "Tick Reasoning" }));
  await ui.waitFor(() => /Topics Reasoning Ability and Problem Solving Change/.test(ui.text()), { label: "Reasoning ticked" });
  const all = drawableShown();
  ui.click(ui.getByRole("button", { name: `All ${all}` }));
  await ui.waitFor(() => spin("How many questions").value === String(all), { label: `N = ${all}` });
  const before = (await myTests()).length;
  const gone = world.ids.bySubject.reasoning.find((id) => !world.ids.questions.untagged.includes(id));
  await world.sql("update public.parsed_questions set is_excluded = true where id = $1", [gone]);
  try {
    ui.click(ui.getByRole("button", { name: "Start test" }));
    await ui.waitFor(() => ui.route()?.pattern === ATTEMPT, { label: "straight on to the runner, no dialog" });
    await ui.waitFor(() => ui.allText().includes(`We could only find ${all - 1} of your ${all} questions, so your test has ${all - 1}.`), { label: "the toast" });
    const tests = await myTests();
    eq(tests.length, before + 1, "one test");
    const made = tests[tests.length - 1];
    eq(made.question_count, all - 1, "the questions that were left");
    assert(made.name.endsWith(` · ${all - 1} Q`), `named for ${all - 1}: ${made.name}`);
  } finally {
    await world.sql("update public.parsed_questions set is_excluded = false where id = $1", [gone]);
  }
});

await step("[12] sections at their bounds: a section of 1 says 'Only 1 question — set to 1.'", async () => {
  // Numeric and multiple-choice only: Maths 2, Reasoning 1, English 1 (the seed's families).
  mount("/custom-tests/new?step=setup", { answerTypes: ["numeric", "multi"] });
  await ui.waitFor(() => /Your test is ready/.test(ui.text()) && /of 4\savailable/.test(ui.text()), { label: `step 3, 4 questions (${ui.text().slice(0, 200)})` });
  await openMore();
  ui.click(ui.getByRole("switch"));
  const REASONING_COUNT = /^Questions in Section \d, Reasoning Ability and Problem Solving$/;
  const one = await ui.waitFor(() => ui.queryByRole("spinbutton", { name: REASONING_COUNT }), { label: "Reasoning's count" });
  await commit(one, "5");
  await ui.waitFor(() => ui.text().includes("Only 1 question — set to 1."), { label: `the singular clamp (${ui.text().match(/Only \d+ question[^.]*\./)?.[0]})` });
  eq(ui.getByRole("spinbutton", { name: REASONING_COUNT }).value, "1", "held at 1");
});

await step("[12] one question to draw: 'See the 1 question', 'of 1 available'", async () => {
  // Multiple choice only, Reasoning ticked: one question in the bank.
  mount("/custom-tests/new?step=setup", { answerTypes: ["multi"] });
  await ui.waitFor(() => /Your test is ready/.test(ui.text()), { label: "step 3" });
  ui.click(ui.getByRole("button", { name: "Tick Reasoning" }));
  // Topics names the filter too (UX principle 4: every line one tap from its control).
  await ui.waitFor(() => /Topics Reasoning Ability and Problem Solving · Multiple choice Change/.test(ui.text()), { label: "Reasoning ticked, the filter named" });
  await ui.waitFor(() => ui.text().includes("See the 1 question") && /of 1\savailable/.test(ui.text()), { label: `singular words (${ui.text().match(/See the \d+ \w+|of \d+\s\w+/g)})` });
  assert(!/\b1 questions\b/.test(ui.text()), `never '1 questions': ${ui.text()}`);
});

await step("[13] keyboard: P on the Always included list and Put back on Left out keep focus in the list, never on the page body", async () => {
  mount("/custom-tests/new?step=questions", { n: 25 });
  await ui.waitFor(() => rows().length === 20, { label: "page 1" });
  // Three pins and two removals, by keyboard: P and X on the focused row.
  for (const i of [0, 1, 2]) {
    rowOf(page1[i].id).querySelector("[data-row-focus]").focus();
    ui.press("p");
    await ui.waitFor(() => new RegExp(`Always included\\s${i + 1}`).test(ui.text()), { label: `pin ${i + 1}` });
  }
  for (const i of [3, 4]) {
    rowOf(page1[i].id).querySelector("[data-row-focus]").focus();
    ui.press("x");
    await ui.waitFor(() => new RegExp(`Left out\\s${i - 2}`).test(ui.text()), { label: `remove ${i - 2}` });
  }
  const segment = (name) => [...ui.document.querySelectorAll('[role="group"][aria-label="Show"] button')].find((x) => x.textContent.startsWith(name));
  const focusedRow = () => ui.document.activeElement?.closest("li[data-qid]")?.dataset.qid ?? null;

  ui.click(segment("Always included"));
  await ui.waitFor(() => rows().length === 3 && rows().every((li) => li.querySelector("[data-row-focus]")), { label: "the Pinned list" });
  // Unpin the middle one: focus moves to the one that takes its place.
  rowOf(page1[1].id).querySelector("[data-row-focus]").focus();
  ui.press("p");
  await ui.waitFor(() => rows().length === 2, { label: "unpinned" });
  await ui.waitFor(() => focusedRow() === page1[2].id, { label: `focus on the next pin (is ${ui.document.activeElement?.tagName} ${focusedRow()})` });
  // Unpin the last one: focus goes to the one before it.
  ui.press("p");
  await ui.waitFor(() => rows().length === 1, { label: "unpinned again" });
  await ui.waitFor(() => focusedRow() === page1[0].id, { label: `focus on the pin before (is ${ui.document.activeElement?.tagName})` });
  // And the last of all: the list is empty, focus rests on its own segment.
  ui.press("p");
  await ui.waitFor(() => /None yet\. Tap Always include/.test(ui.text()), { label: "none always included" });
  await ui.waitFor(() => ui.document.activeElement === segment("Always included"), { label: `focus on 'Always included 0' (is ${ui.document.activeElement?.tagName} ${ui.document.activeElement?.textContent?.slice(0, 30)})` });

  ui.click(segment("Left out"));
  await ui.waitFor(() => rows().length === 2 && rows().every((li) => li.querySelector("[data-row-focus]")), { label: "the Removed list" });
  rowOf(page1[3].id).querySelector("[data-row-focus]").focus();
  ui.press("x");
  await ui.waitFor(() => rows().length === 1, { label: "put back" });
  await ui.waitFor(() => focusedRow() === page1[4].id, { label: `focus on the next removed (is ${ui.document.activeElement?.tagName})` });
});

await step("[14] another tab built from the same draft: this tab's Start builds its own test, never that tab's", async () => {
  // [8] left the saved-tests limit at 5; the limit is not what this is about.
  await world.setSettings({ max_saved: 100 });
  // A phone with nothing on it yet (an earlier step's draft would carry another token).
  ui?.unmount();
  client.calls.length = 0;
  ui = mountScreen(bundle, {
    supabase: client,
    url: "/custom-tests/new?step=setup",
    routes: { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts, n: 3 } } },
    storage: {},
  });
  await ui.waitFor(() => /Your test is ready/.test(ui.text()), { label: "step 3" });
  const store = ui.window.localStorage;
  const saved = await ui.waitFor(() => store.getItem("ct-draft-v1"), { label: "this tab's draft on the phone" });
  const token = JSON.parse(saved).draft.clientToken;
  // The other tab (same phone, same draft, same token) builds a test and clears the draft.
  const other = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2, client_token: token }) });
  assert(other.ok, `the other tab built: ${JSON.stringify(other)}`);
  store.removeItem("ct-draft-v1");
  ui.window.dispatchEvent(new ui.window.StorageEvent("storage", { key: "ct-draft-v1", oldValue: saved, newValue: null, storageArea: store }));
  // The event lands long before a person's next tap: this tab's draft is saved again, with a token of its own.
  const mine = await ui.waitFor(() => JSON.parse(store.getItem("ct-draft-v1") ?? "null")?.draft?.clientToken, { label: "this tab's draft saved again" });
  assert(mine !== token, "this tab took a new token");
  const before = (await myTests()).length;
  ui.click(ui.getByRole("button", { name: "Start test" }));
  await ui.waitFor(() => ui.route()?.pattern === ATTEMPT, { label: "the runner route" });
  const sent = client.calls.filter((c) => c.name === "custom_test_create").pop().args.p_test.client_token;
  assert(sent !== token, "this tab sent a token of its own");
  eq((await myTests()).length, before + 1, "a test of its own was built");
  assert(!ui.route().path.includes(other.id), "and the runner is not the other tab's test");
});

await step("[16] section rows fit by construction: no label column beside a stepper on a phone, no three-column squeeze", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/components/customTests/builder/SectionsEditor.tsx", "utf8").replace(/\r\n/g, "\n");
  // At 320 a 72 px label column + 184 px stepper + "of 29" overflowed a 264 px card; the label now sits above.
  assert(!/w-\[4\.5rem\] shrink-0 pt-3\.5 text-sm text-muted-foreground md:hidden/.test(src), "no inline label column below 768 px");
  // At 1280 two steppers beside the name squeezed it to 80 px and broke words.
  assert(!/lg:grid-cols-\[minmax\(0,1fr\)_auto_auto\]/.test(src), "no three-column row at 1280");
  // Clipping hid the overflow instead of showing it.
  assert(!/overflow-hidden rounded-xl border border-border\/60 bg-card/.test(src), "the sections card does not clip its controls");
  const setup = readFileSync("src/components/customTests/builder/StepSetup.tsx", "utf8");
  assert(/<ThinNotice \/>/.test(setup), "set up shows the thin notice in its body");
});

// ─── [17]– Sections shaped by hand (UX 11): one verb, Move ───────────────────
const qById = new Map(world.questions.map((q) => [q.id, q]));
const MATHS_N = "Numerical and Mathematical Ability";
const REASONING_N = "Reasoning Ability and Problem Solving";
const ENGLISH_N = "English Language and Comprehension";
const cards = () => [...ui.document.querySelectorAll('ol[aria-label="Sections"] > li[data-card]')];
const cardName = (c) => c.querySelector("h3 button")?.textContent.trim() ?? null;
const cardNames = () => cards().map(cardName);
const linesOf = (c) =>
  [...(c.querySelector('ul[aria-label^="What is in"]')?.children ?? [])].filter((li) => li.dataset.line).map((li) => li.querySelector("[data-line-name]").textContent.trim());
const stubs = () => [...ui.document.querySelectorAll("[data-paused] [data-stub-text]")].map((e) => e.textContent.trim());
/** The sections editor's one live region (H9): on the page before any action, it says each action's sentence. */
const said = () => ui.document.querySelector("[data-sections-said]");
const stubUndo = () => ui.document.querySelector("[data-paused] button");
const surfaceOpen = () => !!ui.document.querySelector("[data-move-to]");
const moveButton = (name) => ui.getByRole("button", { name: `Move ${name}` });
const focused = () => ui.document.activeElement;
const sectionCounts = () => ui.getAllByRole("spinbutton").filter((x) => /^Questions in Section/.test(x.getAttribute("aria-label"))).map((x) => x.value);
const buttonIn = (root, text) => [...root.querySelectorAll("button")].find((x) => x.textContent.trim() === text);
const inside = (sec, allowed, by = "topic") => sec.qs.length > 0 && sec.qs.every((q) => q && allowed.includes(by === "subject" ? q.subject : q.topic));

async function openMove(name, how = "click") {
  ui[how](moveButton(name));
  await ui.waitFor(() => surfaceOpen() && ui.allText().includes(`Move ${name} to`), { label: `"Move ${name} to"` });
  return [...ui.document.querySelectorAll("[data-move-to]")];
}
async function moveTo(name, choice, how = "click") {
  const choices = await openMove(name, how);
  const c = choices.find((x) => (choice instanceof RegExp ? choice.test(x.textContent.trim()) : x.textContent.trim() === choice));
  assert(c, `no choice ${choice} among ${JSON.stringify(choices.map((x) => x.textContent.trim()))}`);
  if (how === "click") await ui.sleep(SETTLED);
  ui[how](c);
  await ui.waitFor(() => !surfaceOpen(), { label: "the Move surface closed" });
}
async function setupWith(names, { n = 30, width } = {}) {
  ui?.unmount();
  client.calls.length = 0;
  ui = mountScreen(bundle, {
    supabase: client,
    url: "/custom-tests/new?step=setup",
    routes: { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts, n } } },
    ...(width ? { width } : {}),
  });
  await ui.waitFor(() => /Your test is ready/.test(ui.text()) && /of [\d,]+\savailable/.test(ui.text()) && ui.window.__tickRow, { label: "step 3 with its tree" });
  // One tick at a time, as fingers do: each waits for the page to show it.
  for (const name of names) await tickAndWait(name);
  await openMore();
  await ui.waitFor(() => !ui.getByRole("switch").disabled, { label: "the switch is offered" });
  ui.click(ui.getByRole("switch"));
  await ui.waitFor(() => cards().length >= 2, { label: "the sections" });
}
/** Tick (or untick) a row the way the tree does, and wait until the page has drawn it. */
// The receipt no longer carries "of 120" (UX 12: "24 questions · …"), so a tick is seen in the receipt or in "of n available".
const tickSeen = () => `${ui.document.querySelector("[data-receipt]")?.textContent}|${ui.text().match(/of [\d,]+\savailable/)?.[0]}`;
async function tickAndWait(name) {
  const before = tickSeen();
  assert(ui.window.__tickRow(name), `a row named ${name}`);
  await ui.waitFor(() => tickSeen() !== before, { label: `${name} ticked` });
}
async function startAndRead() {
  const before = (await myTests()).length;
  ui.click(ui.getByRole("button", { name: "Start test" }));
  await ui.waitFor(() => ui.route()?.pattern === ATTEMPT, { label: "on to the runner", timeout: 8000 });
  const tests = await myTests();
  eq(tests.length, before + 1, "one test built");
  return tests[tests.length - 1].sections.map((s) => ({ name: s.name, wanted: s.wanted, qs: s.question_ids.map((id) => qById.get(id)) }));
}
async function menuItem(sectionLabel, item) {
  ui.click(ui.getByRole("button", { name: `More for ${sectionLabel}` }));
  await ui.waitFor(() => ui.queryByRole("menuitem", { name: item }), { label: `the menu with ${item}` });
  return ui.getByRole("menuitem", { name: item });
}

await world.resetCustomTests();
await world.setSettings({ max_saved: 100, max_tests_per_day: 50 });

await step("[17] owner's example 3 by tapping: Maths and Reasoning merged, English apart — the Move surface, its stub and Undo, focus, Start", async () => {
  // 24: fits every subject alone, so ticking them one by one never clamps it.
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N], { n: 24 });
  eq(cardNames(), [ENGLISH_N, MATHS_N, REASONING_N], "one section per subject, in the tree's order");
  eq(sectionCounts(), ["8", "8", "8"], "24 shared out");
  eq(cards().map((c) => c.querySelector("p").textContent.trim()), ["SECTION 1", "SECTION 2", "SECTION 3"], "the small labels");
  assert(cards().every((c) => /of [\d,]+\savailable/.test(c.textContent)), "every count says what it is out of");
  // The surface: the other sections by number and name; a card's whole contents cannot go to a new section.
  const choices = await openMove(REASONING_N);
  eq(choices.map((c) => c.textContent.trim()), [`Section 1 · ${ENGLISH_N}`, `Section 2 · ${MATHS_N}`], "Move to?");
  assert(choices.every((c) => /min-h-\[52px\]/.test(c.className)), "rows at least 52 px on a phone");
  // The drawer rises under the finger that tapped Move: a press on a choice in its first 400 ms is the
  // double tap's second half (R3, H1). Nothing moves and the drawer stays.
  ui.click(choices[0]);
  await ui.sleep(60);
  assert(surfaceOpen() && cards().length === 3, "a tap at once chooses nothing");
  eq(cardNames(), [ENGLISH_N, MATHS_N, REASONING_N], "every line where it was");
  eq(stubs(), [], "and nothing to undo");
  await ui.sleep(50);
  ui.press("Escape");
  await ui.waitFor(() => !surfaceOpen(), { label: "Escape closes it" });
  await ui.waitFor(() => focused() === moveButton(REASONING_N), { label: `Escape gives focus back to Move (is ${focused()?.tagName} ${focused()?.textContent?.slice(0, 30)})` });
  // One tap moves it and closes.
  await moveTo(REASONING_N, `Section 2 · ${MATHS_N}`);
  await ui.waitFor(() => cards().length === 2, { label: "two sections" });
  eq(cardNames(), [ENGLISH_N, "Maths + Reasoning"], "the name follows what the section holds");
  eq(linesOf(cards()[1]), [MATHS_N, REASONING_N], "both subjects, one line each");
  eq(sectionCounts(), ["8", "16"], "merging keeps the size: Maths took Reasoning's 8");
  eq(stubs(), ["Section 3 had nothing left and was removed"], "the emptied section's stub");
  eq(stubUndo()?.textContent.trim(), "Undo", "with Undo");
  await ui.waitFor(() => focused()?.getAttribute("aria-label") === `Move ${REASONING_N}` && cards()[1].contains(focused()), { label: "focus on the moved line in its new section" });
  eq((await myTests()).length, 0, "nothing was sent: Move makes no request");
  // Undo puts the three back, focus on the line where it was.
  await ui.sleep(SETTLED); // a deliberate tap: a stub's Undo ignores one within 400 ms of it appearing (R3)
  ui.click(stubUndo());
  await ui.waitFor(() => cards().length === 3, { label: "Undo: three sections again" });
  eq(cardNames(), [ENGLISH_N, MATHS_N, REASONING_N]);
  eq(sectionCounts(), ["8", "8", "8"], "and their counts");
  await ui.waitFor(() => focused()?.getAttribute("aria-label") === `Move ${REASONING_N}` && cards()[2].contains(focused()), { label: "focus back where the line was" });
  // Again, and Start: the database holds the two sections in that order, each drawn from its own subjects.
  await moveTo(REASONING_N, /^Section 2 · /);
  await ui.waitFor(() => cards().length === 2, { label: "merged again" });
  eq(sectionCounts(), ["8", "16"], "the same again");
  const sent = await startAndRead();
  eq(sent.map((s) => s.name), [ENGLISH_N, "Maths + Reasoning"], "the sections in that order");
  assert(inside(sent[0], ["english"], "subject"), "section 1 is English only");
  assert(inside(sent[1], ["maths", "reasoning"], "subject"), "section 2 is Maths and Reasoning only");
  assert(sent[1].qs.some((q) => q.subject === "maths") && sent[1].qs.some((q) => q.subject === "reasoning"), "and draws from both");
  const asked = client.calls.filter((c) => c.name === "custom_test_create").pop().args.p_test;
  eq(asked.sections.map((x) => [x.name, x.count]), [[ENGLISH_N, 8], ["Maths + Reasoning", 16]], `the test's 24 as two sections (${JSON.stringify(sent.map((x) => x.qs.length))} drawn; the created test: ${JSON.stringify(client.calls.filter((c) => c.name === "custom_test_create").pop().data).slice(0, 400)})`);
});

await step("[18] owner's example 1 by keyboard only: Percentage and Mirror Images in one section (Move to a new section, Move into it, Rename from the menu)", async () => {
  await setupWith(["Percentage", "Profit and Loss", "Mirror Images", "Paper Folding"]);
  eq(cardNames(), [MATHS_N, REASONING_N], "by subject");
  eq(linesOf(cards()[0]), ["Percentage", "Profit and Loss"], "a chapter not held whole: one line a topic");
  eq(linesOf(cards()[1]), ["Non Verbal Reasoning"], "a chapter held whole: one line");
  // Move, from the keyboard: the surface takes focus, its rows are buttons.
  moveButton("Percentage").focus();
  const choices = await openMove("Percentage", "keyClick");
  eq(choices.map((c) => c.textContent.trim()), [`Section 2 · ${REASONING_N}`, "A new section"], "the other section, then A new section");
  await ui.waitFor(() => focused()?.closest("[role=dialog]") && focused().hasAttribute("data-move-to"), { label: `focus on the first choice (is ${focused()?.outerHTML.slice(0, 120)})` });
  ui.keyClick(choices[1]);
  await ui.waitFor(() => cards().length === 3 && !surfaceOpen(), { label: "a third section" });
  eq(stubs(), ["Moved Percentage to Section 3"], "the stub where the line was");
  await ui.waitFor(() => focused() === moveButton("Percentage") && cards()[2].contains(focused()), { label: "focus on Percentage in Section 3" });
  // A chapter line opens in place; one topic of it moves.
  const open = buttonIn(cards()[1], "Show 2 topics");
  assert(open && open.getAttribute("aria-expanded") === "false", "Show 2 topics, closed");
  ui.keyClick(open);
  await ui.waitFor(() => buttonIn(cards()[1], "Hide topics")?.getAttribute("aria-expanded") === "true", { label: "opened" });
  moveButton("Mirror Images").focus();
  await moveTo("Mirror Images", /^Section 3 · /, "keyClick");
  await ui.waitFor(() => linesOf(cards()[2]).join() === "Percentage,Mirror Images", { label: `Section 3 holds both (${linesOf(cards()[2] ?? ui.document.body)})` });
  eq(cardNames(), ["Profit and Loss", "Paper Folding", "Percentage + Mirror Images"], "every untyped name follows its section");
  eq(stubs(), ["Moved Mirror Images to Section 3"], "one stub at a time: the latest change");
  // Rename from the card's menu, by keyboard.
  const more = ui.getByRole("button", { name: "More for Section 3" });
  more.focus();
  ui.press("Enter");
  await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Rename" }), { label: "the menu by keyboard" });
  eq(ui.getAllByRole("menuitem").map((m) => m.textContent.trim()), ["Rename", "Move section up", "Move section down", "Remove section"], "each named in full");
  await ui.waitFor(() => focused()?.getAttribute("role") === "menuitem", { label: "focus in the menu" });
  ui.keyClick(ui.getByRole("menuitem", { name: "Rename" }));
  const field = await ui.waitFor(() => ui.document.querySelector('input[maxlength="40"]'), { label: "the name field" });
  eq(ui.document.querySelector(`label[for="${field.id}"]`)?.textContent.trim(), "Name of Section 3", "named for its section");
  await ui.waitFor(() => focused() === field, { label: "focus in the field" });
  ui.type(field, "Section A");
  ui.press("Enter", field);
  await ui.waitFor(() => cardNames()[2] === "Section A", { label: "renamed" });
  const sent = await startAndRead();
  eq(sent.map((s) => s.name), ["Profit and Loss", "Paper Folding", "Section A"]);
  assert(inside(sent[0], ["Profit and Loss"]) && inside(sent[1], ["Paper Folding"]), "the first two hold what is left");
  assert(inside(sent[2], ["Percentage", "Mirror Images"]), `Section A is Percentage and Mirror Images only: ${sent[2].qs.map((q) => q.topic)}`);
  assert(sent[2].qs.some((q) => q.topic === "Percentage") && sent[2].qs.some((q) => q.topic === "Mirror Images"), "and draws from both subjects");
});

await step("[19] owner's example 2 by tapping: Percentage with Linear Equations, Profit and Loss with Time and Work", async () => {
  await setupWith(["Percentage", "Profit and Loss", "Time and Work", "Linear Equations"]);
  eq(cardNames(), ["Algebra", "Arithmetic"], "one subject's topics: by chapter, in the tree's order");
  eq(linesOf(cards()[1]), ["Arithmetic"], "a chapter held whole is one line");
  ui.click(buttonIn(cards()[1], "Show 3 topics"));
  await ui.waitFor(() => ui.queryByRole("button", { name: "Move Percentage" }), { label: "the chapter opened to its topics" });
  await moveTo("Percentage", /^Section 1 · /);
  await ui.waitFor(() => linesOf(cards()[1]).join() === "Profit and Loss,Time and Work", { label: `what stays is redrawn as what it is (${linesOf(cards()[1])})` });
  eq(linesOf(cards()[0]), ["Linear Equations", "Percentage"], "in tree order");
  eq(cardNames(), ["Linear Equations + Percentage", "Profit and Loss + Time and Work"]);
  const sent = await startAndRead();
  eq(sent.map((s) => s.name), ["Linear Equations + Percentage", "Profit and Loss + Time and Work"]);
  assert(inside(sent[0], ["Percentage", "Linear Equations"]), `section 1: ${sent[0].qs.map((q) => q.topic)}`);
  assert(inside(sent[1], ["Profit and Loss", "Time and Work"]), `section 2: ${sent[1].qs.map((q) => q.topic)}`);
});

await step("[20] owner's example 4 by tapping: add a section (nothing ticked cannot be confirmed), remove one into the chosen section, move one up", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N]);
  ui.click(ui.getByRole("button", { name: "Add a section" }));
  await ui.waitFor(() => ui.allText().includes("New section — what goes in it?"), { label: "the Add surface" });
  const surface = ui.document.querySelector("[role=dialog]");
  const add = () => buttonIn(surface, "Add section");
  assert(add()?.disabled, "Add section is disabled with nothing ticked");
  assert(surface.textContent.includes("Tick at least one thing"), "and says why");
  eq([...surface.querySelectorAll("h3")].map((h) => h.textContent.trim()), [`Section 1 · ${ENGLISH_N}`, `Section 2 · ${MATHS_N}`, `Section 3 · ${REASONING_N}`], "every line under the section it is in now");
  ui.click([...surface.querySelectorAll("button")].filter((x) => x.textContent.trim() === "Show 2 chapters")[1]);
  await ui.waitFor(() => buttonIn(surface, "Show 3 topics"), { label: "Maths open" });
  ui.click(buttonIn(surface, "Show 3 topics"));
  const pct = await ui.waitFor(() => [...surface.querySelectorAll("label")].find((l) => l.textContent.startsWith("Percentage"))?.querySelector("input"), { label: "Percentage's tick box" });
  ui.click(pct);
  await ui.waitFor(() => !add().disabled, { label: "something ticked: Add section works" });
  assert(!surface.textContent.includes("Tick at least one thing"), "the hint goes");
  ui.click(add());
  await ui.waitFor(() => cards().length === 4 && !ui.document.querySelector("[role=dialog]"), { label: "a fourth section, the surface closed" });
  eq(cardNames()[3], "Percentage", "the new section goes last");
  eq(stubs(), ["Added Section 4"], "with its stub");
  await ui.waitFor(() => focused() === cards()[3], { label: "focus on the new section" });
  // Remove Section 2: the confirmation says where its topics go; with more than two others, the student chooses.
  ui.click(await menuItem("Section 2", "Remove section"));
  const dialog = await ui.waitFor(() => ui.queryByRole("alertdialog"), { label: "the confirmation" });
  // It opens with focus inside it, on Cancel: a keyboard or screen reader is in the dialog, not on the page behind (H8).
  await ui.waitFor(() => focused() === buttonIn(dialog, "Cancel"), { label: `focus on Cancel (is ${focused()?.tagName} ${focused()?.textContent?.slice(0, 30)})` });
  // A double tap on the menu item: the second tap lands on "Remove section" as the dialog appears. In its first
  // 400 ms a pointer press there does nothing (R3, H2); the dialog stays until a button is tapped on purpose.
  ui.click(buttonIn(dialog, "Remove section"));
  await ui.sleep(60);
  assert(ui.queryByRole("alertdialog") && cards().length === 4, "a tap at once does not remove (the second half of a double tap)");
  const title = () => dialog.querySelector("h2")?.textContent.trim();
  eq(title(), `Remove Section 2? Its 4 topics move to Section 1 · ${ENGLISH_N}.`, "the section above to begin with");
  assert(dialog.textContent.includes("Move its topics to"), "the choice is offered");
  const radios = [...dialog.querySelectorAll('input[type="radio"]')];
  eq(radios.map((r) => r.closest("label").textContent.trim()), [`Section 1 · ${ENGLISH_N}`, `Section 3 · ${REASONING_N}`, "Section 4 · Percentage"]);
  ui.click(radios[1]);
  await ui.waitFor(() => title() === `Remove Section 2? Its 4 topics move to Section 3 · ${REASONING_N}.`, { label: "the question follows the choice" });
  await ui.sleep(SETTLED);
  ui.click(buttonIn(dialog, "Remove section"));
  await ui.waitFor(() => cards().length === 3 && !ui.queryByRole("alertdialog"), { label: "removed" });
  // The section it went to took the removed one's number, so the stub names it (never "… are in Section 2 now" about Section 2).
  assert(stubs().length === 1 && /^Removed Section 2\. Its topics are in .+, now Section 2$/.test(stubs()[0]), `its stub names where they went: ${stubs()}`);
  await ui.waitFor(() => focused() === cards()[1], { label: "focus where its topics went" });
  eq(linesOf(cards()[1]), ["Algebra", "Profit and Loss", "Time and Work", REASONING_N], "Maths without Percentage, with Reasoning");
  // Move section up / down: the one that cannot apply is disabled; the card keeps focus.
  assert((await menuItem("Section 1", "Move section up")).hasAttribute("data-disabled"), "Section 1 cannot move up");
  assert(!ui.getByRole("menuitem", { name: "Move section down" }).hasAttribute("data-disabled"), "but can move down");
  await ui.sleep(50);
  ui.press("Escape");
  await ui.waitFor(() => !ui.queryByRole("menuitem"), { label: "menu closed" });
  ui.click(await menuItem("Section 3", "Move section up"));
  await ui.waitFor(() => cardNames()[1] === "Percentage", { label: `Percentage is Section 2 (${cardNames()})` });
  await ui.waitFor(() => focused()?.getAttribute("aria-label") === "More for Section 2" && cards()[1].contains(focused()), { label: "the moved card keeps focus" });
  const sent = await startAndRead();
  eq(sent.length, 3);
  eq(sent[0].name, ENGLISH_N);
  eq(sent[1].name, "Percentage");
  assert(inside(sent[0], ["english"], "subject"), "1: English");
  assert(inside(sent[1], ["Percentage"]), "2: Percentage only");
  assert(inside(sent[2], ["maths", "reasoning"], "subject") && !sent[2].qs.some((q) => q.topic === "Percentage"), "3: Maths without Percentage, and Reasoning");
});

await step("[21] one section left switches sections off, said under the switch; Undo brings them back", async () => {
  await setupWith([MATHS_N, REASONING_N]);
  await moveTo(REASONING_N, `Section 1 · ${MATHS_N}`);
  await ui.waitFor(() => ui.getByRole("switch").getAttribute("aria-checked") === "false", { label: "sections off" });
  eq(cards().length, 0, "no cards");
  eq(stubs(), ["Everything is in one test again, so sections are off"], "the sentence");
  assert(ui.getByRole("switch").closest("label").nextElementSibling?.querySelector("[data-stub-text]"), "right under the switch");
  await ui.waitFor(() => focused() === ui.getByRole("switch"), { label: "focus on the switch" });
  await ui.sleep(SETTLED); // a deliberate tap: a stub's Undo ignores one within 400 ms of it appearing (R3)
  ui.click(stubUndo());
  await ui.waitFor(() => cards().length === 2 && ui.getByRole("switch").getAttribute("aria-checked") === "true", { label: "Undo: two sections again" });
  eq(cardNames(), [MATHS_N, REASONING_N]);
});

await step("[22] Start again with one section per subject, with its stub; Undo puts the student's own back", async () => {
  assert(!ui.queryByRole("button", { name: "Start again with one section per subject" }), "not offered while the division is the app's");
  ui.click(buttonIn(cards()[0], "Show 2 chapters"));
  await ui.waitFor(() => ui.queryByRole("button", { name: "Move Algebra" }), { label: "Maths opened" });
  await moveTo("Algebra", /^Section 2 · /);
  const again = await ui.waitFor(() => ui.queryByRole("button", { name: "Start again with one section per subject" }), { label: "offered once changed" });
  eq(cardNames(), ["Arithmetic", "Algebra + Reasoning"]);
  ui.click(again);
  await ui.waitFor(() => cardNames().join() === `${MATHS_N},${REASONING_N}`, { label: "back to one per subject" });
  eq(stubs(), ["Sections are back to one per subject"]);
  assert(!ui.queryByRole("button", { name: "Start again with one section per subject" }), "nothing to start again from");
  await ui.sleep(SETTLED); // a deliberate tap: a stub's Undo ignores one within 400 ms of it appearing (R3)
  ui.click(stubUndo());
  await ui.waitFor(() => cardNames().join() === "Arithmetic,Algebra + Reasoning", { label: "Undo: the student's own again" });
  assert(ui.queryByRole("button", { name: "Start again with one section per subject" }), "and the link is back");
});

await step("[23] the eight-section limit: Add a section disabled with its sentence, no 'A new section' in Move", async () => {
  ui?.unmount();
  client.calls.length = 0;
  ui = mountScreen(bundle, { supabase: client, url: "/custom-tests/new?step=setup", routes: { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts, n: 40 } } } });
  await ui.waitFor(() => /of [\d,]+\savailable/.test(ui.text()), { label: "step 3, Everything" });
  await openMore();
  ui.click(ui.getByRole("switch"));
  await ui.waitFor(() => cards().length === 4, { label: "one per subject" });
  // A chapter of each subject to a new section: open the subject's line, Move the chapter.
  for (const [subject, chapter] of [[ENGLISH_N, "Grammar"], ["General Awareness", "History"], [MATHS_N, "Algebra"], [REASONING_N, "Non Verbal Reasoning"]]) {
    ui.click(buttonIn(cards().find((c) => cardName(c) === subject), "Show 2 chapters"));
    await ui.waitFor(() => ui.queryByRole("button", { name: `Move ${chapter}` }), { label: `${chapter} shown` });
    await moveTo(chapter, "A new section");
  }
  await ui.waitFor(() => cards().length === 8, { label: "eight sections" });
  const addButton = ui.getByRole("button", { name: "Add a section" });
  assert(addButton.disabled, "Add a section is disabled");
  assert(ui.text().includes("8 sections is the most."), "with its sentence");
  const choices = await openMove("Grammar");
  assert(choices.length === 7 && !choices.some((c) => c.textContent.trim() === "A new section"), `seven sections, no new one: ${choices.map((c) => c.textContent.trim())}`);
  await ui.sleep(50);
  ui.press("Escape");
  await ui.waitFor(() => !surfaceOpen(), { label: "closed" });
});

await step("[24] a reload on step 3 keeps the sections as the student shaped them", async () => {
  const names = cardNames();
  // The draft is written 300 ms after its last change: wait for the one that holds every section on screen.
  const saved = await ui.waitFor(() => { const v = ui.window.localStorage.getItem("ct-draft-v1"); return v && JSON.parse(v).draft.sections?.list?.length === names.length ? v : null; }, { label: "the draft on the phone" });
  assert(JSON.parse(saved).draft.sections.own, "the student's own division is saved");
  ui.unmount();
  ui = mountScreen(bundle, {
    supabase: client,
    url: "/custom-tests/new?step=setup",
    routes: { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts, reload: true } } },
    storage: { "ct-draft-v1": saved },
  });
  await ui.waitFor(() => cards().length === 8, { label: "eight sections after the reload" });
  eq(cardNames(), names, "the same sections, in the same order");
  // Nobody tapped "More options" on this visit: a test that already has sections shows them.
  assert(moreOpen(), "More options is open by itself when the test has sections");
  assert(moreWords().startsWith("More optionsSplit into 8 sections · Name your test"), `and its row counts them: ${moreWords()}`);
});

await step("[24b] More options that opened by itself stays open when sections switch themselves off: the sentence that says so, and its Undo, stay on screen", async () => {
  await setupWith([MATHS_N, REASONING_N]);
  const saved = await ui.waitFor(() => { const v = ui.window.localStorage.getItem("ct-draft-v1"); return v && JSON.parse(v).draft.sections?.list?.length === 2 ? v : null; }, { label: "the draft on the phone" });
  ui.unmount();
  ui = mountScreen(bundle, {
    supabase: client,
    url: "/custom-tests/new?step=setup",
    routes: { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts, reload: true } } },
    storage: { "ct-draft-v1": saved },
  });
  await ui.waitFor(() => cards().length === 2, { label: "two sections after the reload" });
  assert(moreOpen(), "open by itself: nobody tapped it");
  // One section left: sections switch themselves off (UX 11). The block must not fold away under the thumb.
  await moveTo(REASONING_N, `Section 1 · ${MATHS_N}`);
  await ui.waitFor(() => ui.getByRole("switch").getAttribute("aria-checked") === "false", { label: "sections off" });
  assert(moreOpen(), "More options is still open");
  assert(ui.text().includes("Everything is in one test again, so sections are off"), `the sentence is on screen: ${ui.text().slice(-300)}`);
  eq(moreWords(), "More optionsSplit into sections · Name your testHide", "the row no longer counts sections");
  // Closing it is the student's choice, and it holds: the row still says what is inside.
  ui.click(moreButton());
  await ui.waitFor(() => !moreOpen() && moreBody().hidden, { label: "closed by hand" });
  assert(!ui.text().includes("Everything is in one test again"), "what it holds is off screen");
  eq(moreWords(), "More optionsSplit into sections · Name your testShow", "and the row offers to show it");
  await openMore();
  await ui.sleep(SETTLED); // a deliberate tap: a stub's Undo ignores one within 400 ms of it appearing (R3)
  ui.click(stubUndo());
  await ui.waitFor(() => cards().length === 2 && ui.getByRole("switch").getAttribute("aria-checked") === "true", { label: "Undo: two sections again" });
});

await step("[25] picks changed in step 1 under the student's own sections: each change said (UX 11.5)", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N]);
  await moveTo(REASONING_N, /^Section 2 · /);
  await ui.waitFor(() => cards().length === 2, { label: "Maths + Reasoning, English" });
  // A topic of a subject no section holds goes to the last section. (All four subjects ticked would be Everything.)
  await tickAndWait("Ancient History");
  await ui.waitFor(() => ui.text().includes("Ancient History was added to Section 2."), { label: "a new pick goes to the last section, and says so" });
  eq(cards().length, 2, "still two sections");
  assert(linesOf(cards()[1]).includes("Ancient History"), "Ancient History is in Section 2");
  await tickAndWait(ENGLISH_N);
  await ui.waitFor(() => ui.text().includes("Sections are off — your picks changed."), { label: "one section left: off, and said" });
  eq(cards().length, 0, "no sections");
  assert(ui.text().includes("Section 1 was removed — nothing in it is in your picks now."), `the emptied section is named: ${ui.text().slice(0, 600)}`);
});

await step("[26] from 768 px Move is a popover beside its button: Escape gives focus back, a choice moves the line", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N], { width: 1280 });
  const button = moveButton(ENGLISH_N);
  ui.click(button);
  await ui.waitFor(() => surfaceOpen(), { label: "the popover" });
  const pop = ui.document.querySelector("[data-move-to]").closest("[role=dialog]");
  assert(pop && !pop.closest("[vaul-drawer]") && pop.closest("[data-radix-popper-content-wrapper]"), "a popover beside the button, not a drawer");
  assert([...ui.document.querySelectorAll("[data-move-to]")].every((c) => /min-h-11/.test(c.className)), "44 px rows");
  await ui.sleep(50);
  ui.press("Escape");
  await ui.waitFor(() => !surfaceOpen() && focused() === moveButton(ENGLISH_N), { label: "Escape: focus back on Move" });
  await moveTo(ENGLISH_N, /^Section 3 · /);
  await ui.waitFor(() => cards().length === 2 && cardNames()[1] === "English + Reasoning", { label: `merged (${cardNames()})` });
  await ui.waitFor(() => focused()?.getAttribute("aria-label") === `Move ${ENGLISH_N}`, { label: "focus on the moved line" });
});

await step("[27] a Move's stub goes when the picks change under it: its Undo could no longer put anything back", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N]);
  await moveTo(REASONING_N, /^Section 2 · /);
  await ui.waitFor(() => stubs().length === 1, { label: "the stub with Undo" });
  // The picks change while it shows (a part removed in "Your test", a filter, a tick).
  await tickAndWait("Ancient History");
  await ui.waitFor(() => ui.text().includes("Ancient History was added to Section 2."), { label: "the new pick placed" });
  await ui.waitFor(() => stubs().length === 0, { label: `no stub whose Undo does nothing (still: ${stubs()})` });
});

await step("[28] every question of a section left out: the card says it is skipped, and Start builds the others (the server refuses a section of 0)", async () => {
  await setupWith(["Percentage", "Time and Work", "Mirror Images"]);
  ui.click(buttonIn(cards()[0], "Show 2 topics") ?? buttonIn(cards()[0], "Show 2 chapters") ?? cards()[0]);
  await moveTo("Time and Work", "A new section");
  await ui.waitFor(() => cards().length === 3, { label: "Time and Work on its own" });
  const all = [];
  for (let page = 1; page <= 6; page++) all.push(...(await serverPage(page)));
  const thin = all.filter((q) => q.topic === "Time and Work" || qById.get(q.id)?.topic === "Time and Work");
  eq(thin.length, world.counts.topics["Time and Work"], "every Time and Work question");
  ui.window.__leaveOut(thin);
  const skipped = "Every question here is left out, so this section is skipped.";
  await ui.waitFor(() => cards()[2]?.textContent.includes(skipped), { label: "the card says so" });
  assert(/of 0\savailable/.test(cards()[2].textContent), "of 0 available");
  eq(cards().filter((c) => c.textContent.includes(skipped)).length, 1, "only that card");
  // The bar counts the sections that will be sent (R2): two, not the three cards.
  const bar = ui.document.querySelector("[data-receipt]")?.textContent ?? "";
  assert(/ · 2 sections/.test(bar) && !/3 sections/.test(bar), `the bar: ${bar}`);
  // "More options" says the same (R2): its line counts the sections that will be sent, as the bar does.
  const more = ui.document.querySelector('[data-block="more"] button[aria-expanded]');
  eq(more.getAttribute("aria-expanded"), "true", "More options is open: it holds the sections");
  const moreLine = more.textContent.replace(/\s+/g, " ");
  assert(/Split into 2 sections · Name your test/.test(moreLine) && !/3 sections/.test(moreLine), `More options: ${moreLine}`);
  const sent = await startAndRead();
  eq(sent.length, 2, "two sections built");
  assert(inside(sent[0], ["Percentage"]) && inside(sent[1], ["Mirror Images"]), `each from its own topics: ${sent.map((s) => s.qs.map((q) => q.topic))}`);
});

await step("[29] an edit made while a Move's stub shows takes the stub away: its Undo would throw the edit away (R6)", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N]);
  await moveTo(REASONING_N, /^Section 2 · /);
  await ui.waitFor(() => stubs().length === 1, { label: "the stub with Undo" });
  const field = ui.getAllByRole("spinbutton").find((x) => /^Questions in Section 1/.test(x.getAttribute("aria-label")));
  const typed = String(Number(field.value) - 1);
  await commit(field, typed);
  await ui.waitFor(() => stubs().length === 0, { label: `the stub went (still: ${stubs()})` });
  eq(sectionCounts()[0], typed, "and the count typed stays");
});

await step("[29b] choosing a timer while a Move's stub shows takes the stub away too (R6)", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N]);
  await moveTo(REASONING_N, /^Section 2 · /);
  await ui.waitFor(() => stubs().length === 1, { label: "the stub with Undo" });
  ui.click(ui.getByRole("radio", { name: "One for each section" }));
  await ui.waitFor(() => stubs().length === 0, { label: `the stub went (still: ${stubs()})` });
  assert(ui.getByRole("radio", { name: "One for each section" }).checked, "and the timer choice stays");
});

// ─── [30]– Found by real fingers, a keyboard and a screen reader (verify run, H-findings) ─────
await step("[30] after a Move the stub stands under the moved line in its new section, where focus is (R10) — also when the section it left is gone", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N], { n: 24 });
  const stubCard = () => ui.document.querySelector("[data-paused]")?.closest("li[data-card]") ?? null;
  const lineBefore = () => ui.document.querySelector("[data-paused]")?.closest("li")?.previousElementSibling ?? null;
  // A whole subject into another section: its section has nothing left and goes.
  await moveTo(REASONING_N, `Section 2 · ${MATHS_N}`);
  await ui.waitFor(() => stubs().length === 1 && cards().length === 2, { label: "merged, one stub" });
  eq(stubs(), ["Section 3 had nothing left and was removed"]);
  assert(stubCard() === cards()[1], "the stub is in the section the line went to");
  eq(lineBefore()?.dataset.line && lineBefore().querySelector("[data-line-name]")?.textContent.trim(), REASONING_N, "right under the moved line");
  await ui.waitFor(() => stubCard()?.contains(focused()), { label: "focus and the stub in the same card" });
  await ui.sleep(SETTLED);
  ui.click(stubUndo());
  await ui.waitFor(() => cards().length === 3 && stubs().length === 0, { label: "undone" });
  // A topic out of a section that keeps the rest: the stub goes with the line, not where it was.
  ui.click(buttonIn(cards()[1], "Show 2 chapters"));
  await ui.waitFor(() => ui.queryByRole("button", { name: "Move Algebra" }), { label: "Maths opened" });
  await moveTo("Algebra", `Section 1 · ${ENGLISH_N}`);
  await ui.waitFor(() => stubs().length === 1, { label: "the Move's stub" });
  eq(stubs(), ["Moved Algebra to Section 1"]);
  assert(stubCard() === cards()[0], "in Section 1, where Algebra went");
  eq(lineBefore()?.querySelector("[data-line-name]")?.textContent.trim(), "Algebra", "under Algebra");
});

await step("[31] one live region speaks for the sections editor: on the page before the action, it says the stub's sentence; the stub itself is plain text (H9)", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N], { n: 24 });
  const region = said();
  assert(region && region.getAttribute("role") === "status" && /\bsr-only\b/.test(region.className), "a polite region, there before anything happens");
  eq(region.textContent, "", "saying nothing yet");
  await moveTo(REASONING_N, `Section 2 · ${MATHS_N}`);
  await ui.waitFor(() => said() === region && region.textContent === "Section 3 had nothing left and was removed", { label: `the same region says it (is "${region.textContent}")` });
  eq([...ui.document.querySelectorAll("[data-paused] [role=status]")].length, 0, "the stub is not a region of its own (one created with its words is often not read)");
  eq([...ui.document.querySelectorAll("[data-count-line][role=status]")].length, 0, "nor is a card's count line");
  await ui.sleep(SETTLED);
  ui.click(stubUndo());
  await ui.waitFor(() => cards().length === 3, { label: "undone" });
  await ui.waitFor(() => region.textContent === "", { label: "and the region no longer says what Undo took back" });
  // The same action again is said again (the region is emptied first, then given the words).
  await moveTo(REASONING_N, `Section 2 · ${MATHS_N}`);
  await ui.waitFor(() => region.textContent === "Section 3 had nothing left and was removed", { label: "said again" });
});

await step("[32] keyboard: Tab out of a section's name keeps focus where it went; Enter and Escape go back to the name (H5)", async () => {
  await setupWith([MATHS_N, REASONING_N], { n: 20 });
  const nameButton = () => ui.getByRole("button", { name: /^Section 1, .*\. Rename$/ });
  ui.keyClick(nameButton());
  const field = await ui.waitFor(() => ui.getByLabel(/^Name of Section 1/), { label: "the name field" });
  ui.type(field, "Maths part");
  const more = ui.getByRole("button", { name: "More for Section 1" });
  more.focus(); // Tab: the field blurs and focus is on ⋯
  await ui.waitFor(() => /^Section 1, Maths part\. Rename$/.test(nameButton()?.getAttribute("aria-label") ?? ""), { label: "the name is kept" });
  await ui.sleep(80); // past the frame in which the name button used to take focus back
  assert(focused() === more, `focus stays on More for Section 1 (is ${focused()?.tagName} "${focused()?.textContent.trim().slice(0, 30)}")`);
  // Enter: back on the name.
  ui.keyClick(nameButton());
  const again = await ui.waitFor(() => ui.getByLabel(/^Name of Section 1/), { label: "the field again" });
  ui.type(again, "Maths");
  ui.press("Enter", again);
  await ui.waitFor(() => focused() === nameButton() && /Section 1, Maths\. Rename/.test(focused().getAttribute("aria-label")), { label: "Enter: focus on the name" });
});

await step("[33] below 768 px the Add drawer opens with focus inside it, not on the page behind (H7)", async () => {
  await setupWith([MATHS_N, REASONING_N], { n: 20 });
  ui.keyClick(ui.getByRole("button", { name: "Add a section" }));
  const drawer = await ui.waitFor(() => ui.document.querySelector("[role=dialog]"), { label: "the drawer" });
  await ui.waitFor(() => drawer.contains(focused()), { label: `focus inside the drawer (is ${focused()?.tagName} ${focused()?.textContent?.slice(0, 30)})` });
});

await step("[34] the Move drawer: a visible Close, choices that scroll inside a drawer no taller than the screen, still under reduced motion (H15, H17)", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N], { n: 24 });
  await openMove(REASONING_N);
  const drawer = ui.document.querySelector("[data-move-to]").closest("[role=dialog]");
  assert(/max-h-\[85dvh\]/.test(drawer.className) && /\bflex-col\b/.test(drawer.className), "never taller than the screen");
  const list = ui.document.querySelector("[data-move-to]").closest("ul").parentElement;
  assert(/overflow-y-auto/.test(list.className) && /min-h-0/.test(list.className), "its choices scroll");
  assert(/motion-reduce:!animate-none/.test(drawer.className) && /motion-reduce:\[\[data-vaul-overlay\]:has\(\+&\)\]:!animate-none/.test(drawer.className), "no slide or slow fade under reduced motion");
  const close = [...drawer.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Close");
  assert(close && !list.contains(close), "a Close outside the scrolling list");
  ui.click(close);
  await ui.waitFor(() => !surfaceOpen(), { label: "Close closes it" });
  await ui.waitFor(() => focused() === moveButton(REASONING_N), { label: "focus back on Move" });
  eq(cards().length, 3, "nothing moved");
});

await step("[35] the phone turned with the Move drawer open: it closes, focus on that line's Move, and it never comes back by itself (H21)", async () => {
  await setupWith([MATHS_N, REASONING_N, ENGLISH_N], { n: 24 });
  await openMove(REASONING_N);
  ui.setViewport(800);
  await ui.waitFor(() => !surfaceOpen(), { label: "the drawer closes on the turn" });
  await ui.waitFor(() => focused()?.getAttribute("aria-label") === `Move ${REASONING_N}`, { label: `focus on the line's Move (is ${focused()?.tagName})` });
  ui.setViewport(360);
  await ui.sleep(300);
  assert(!surfaceOpen(), "turned back: no drawer opens by itself");
  eq(cards().length, 3, "nothing moved");
});

await step("[36] the Remove confirmation keeps a long unbroken name inside the screen (H13)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/components/customTests/builder/SectionRemove.tsx", "utf8");
  assert(/<AlertDialogTitle className="[^"]*\[overflow-wrap:anywhere\]/.test(src), "the title breaks a 40-letter word rather than widening the dialog");
  assert(/\[overflow-wrap:anywhere\][^"]*">\{t\.label\}/.test(src), "and so do the choices");
});

await step("[38] with large system text (200 %) the bar's button and the exam chip wrap their words instead of cutting them to 'Star…' and 'S…' (H16)", async () => {
  const { readFileSync } = await import("node:fs");
  const bar = readFileSync("src/components/customTests/builder/TestBar.tsx", "utf8");
  assert(!/<span className="truncate">/.test(bar), "no label of the bar is cut");
  assert(/"flex min-h-12 min-w-0 flex-1 items-center/.test(bar) && !/"flex h-12 min-w-0 flex-1/.test(bar), "48 px at least, taller when the words wrap");
  const frame = readFileSync("src/components/customTests/builder/BuilderFrame.tsx", "utf8");
  assert(!/\btruncate\b[^"]*">\{examChip\.label\}/.test(frame) && !/<span className="truncate">\{examChip\.label\}/.test(frame), "the exam chip's name is never cut");
  assert(/inline-flex min-h-11 /.test(frame) && /flex min-h-14 w-full max-w-7xl flex-wrap/.test(frame), "the chip and the header row grow with the words");
});

await step("[37] the test's name: Escape puts focus back on Rename and keeps the name; Tab out leaves focus where it went (H6)", async () => {
  await setupWith([MATHS_N, REASONING_N], { n: 20 });
  const rename = () => ui.getByRole("button", { name: /^Rename test, / });
  const before = rename().getAttribute("aria-label");
  ui.keyClick(rename());
  const field = await ui.waitFor(() => ui.getByLabel("Name"), { label: "the name field" });
  ui.type(field, "Thrown away");
  ui.press("Escape", field);
  await ui.waitFor(() => focused() === rename(), { label: `focus back on Rename (is ${focused()?.tagName})` });
  eq(rename().getAttribute("aria-label"), before, "Escape keeps the name it had");
  ui.keyClick(rename());
  const again = await ui.waitFor(() => ui.getByLabel("Name"), { label: "the field again" });
  ui.type(again, "My drill");
  const next = ui.getByRole("button", { name: /^Section 1, / });
  next.focus();
  await ui.waitFor(() => rename()?.getAttribute("aria-label") === "Rename test, My drill", { label: "the name kept on Tab" });
  await ui.sleep(80);
  assert(focused() === next, `focus stays where Tab took it (is ${focused()?.tagName} "${focused()?.textContent.trim().slice(0, 30)}")`);
});

await step("[38] the name lives under More options: closed, the screen does not show it; a name of the student's own opens the block by itself on the next visit", async () => {
  mount("/custom-tests/new?step=setup");
  await ui.waitFor(() => /Your test is ready/.test(ui.text()) && /of 120\savailable/.test(ui.text()), { label: "Your test" });
  assert(!moreOpen() && moreBody().hidden, "More options starts closed for a test with no sections and the app's name");
  assert(!/\bRename\b/.test(ui.text()), "the name is not on screen");
  await openMore();
  const rename = () => ui.getByRole("button", { name: /^Rename test, / });
  const auto = rename().getAttribute("aria-label");
  assert(/^Rename test, SSC MTS · /.test(auto), `the app's name: ${auto}`);
  ui.click(rename());
  const field = await ui.waitFor(() => ui.getByLabel("Name"), { label: "the name field" });
  ui.type(field, "Sunday drill");
  // React renders the typed name before Enter reads it, as between two real keystrokes.
  await ui.waitFor(() => field.value === "Sunday drill", { label: "the typed name" });
  ui.press("Enter", field);
  await ui.waitFor(() => rename()?.getAttribute("aria-label") === "Rename test, Sunday drill", { label: "the name kept" });
  const saved = await ui.waitFor(() => { const v = ui.window.localStorage.getItem("ct-draft-v1"); return v && JSON.parse(v).draft.name === "Sunday drill" ? v : null; }, { label: "the draft on the phone" });
  ui.unmount();
  ui = mountScreen(bundle, {
    supabase: client,
    url: "/custom-tests/new?step=setup",
    routes: { "/custom-tests/new": { entry: "Frame", props: { category: world.ids.categories.mts, reload: true } } },
    storage: { "ct-draft-v1": saved },
  });
  await ui.waitFor(() => /Your test is ready/.test(ui.text()) && moreButton(), { label: "Your test again" });
  assert(moreOpen(), "a name of the student's own: More options is open by itself");
  assert(ui.text().includes("Sunday drill"), "and the name is on screen");
});

ui?.unmount();
await world.close();
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
