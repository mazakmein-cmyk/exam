/**
 * custom-tests-result.test.mjs — the result and the review of a custom test
 * (/custom-tests/result/:attemptId), against the REAL SQL.
 *
 *   [1]  a 10-question sitting, 6 right, 3 wrong, 1 left: the tiles read 6, 3
 *        and 1, the accuracy line 67 %, the untimed time line, "Try 1", and no
 *        rank, marks or percentile anywhere
 *   [2]  the topic bars are most wrong first and add up to the database's
 *        breakdown
 *   [3]  the Wrong chip shows the 3 wrong rows; an opened row marks the
 *        student's answer and the right one and links to its source paper
 *   [4]  a sitting with nothing right: no Right chip, "Try 2", 0 % accuracy
 *   [5]  "Practise my 3 wrong" opens the drawer; Start builds a 3-question test
 *        from that attempt in the database and lands on the runner, its sitting
 *        already in the query cache
 *   [6]  the drawer after a dropped connection: "Couldn't reach the server.",
 *        Try again with the same token builds ONE test
 *   [7]  the drawer at the daily limit: the limit's words and Go to my tests
 *   [8]  the drawer at the saved limit: the shared dialog, delete, the same
 *        call again, the runner
 *   [9]  nothing wrong, 2 skipped: "Practise my 2 skipped", the drawer offers
 *        the skipped ones
 *   [10] nothing wrong or skipped: the bar's (Share) [+ Build another test],
 *        and Build another is not also in the page
 *   [11] sharing switched off: no Share, the purple button alone in the bar
 *   [12] a paper unpublished after the submit: its questions say so, the
 *        numbers do not move
 *   [13] filed by the clock while away: the banner, "of 5:00"
 *   [14] an attempt still open, another student's attempt, a malformed id:
 *        the not-found view (the malformed one asks the database nothing)
 *   [15] loading: the skeleton until the result arrives
 *   [16] 1280 px: the bar is a row in the page, the accuracy a fourth tile
 *
 * Added in review (each fails without its fix, or pins a rule no step held):
 *   [17] static: no rank, marks, score, percentile, "out of" or comparison in
 *        any file of src/components/customTests or src/pages/CustomTest*
 *   [18] the same words kept out of a rendered result: tab title, hidden text,
 *        aria-labels, titles, alt text
 *   [19] all wrong, only skipped, one question: tiles, chips and accuracy are
 *        the database's; the bar offers the right thing
 *   [20] 100 questions in 6 sections: By section is the database's, 5 pages
 *   [21] the review of numeric, multiple-choice, passage and image-option
 *        questions; the source link opens a new tab with rel=noopener
 *   [22] a key corrected after the test: the stored verdict stands and the row
 *        says why it disagrees with today's key
 *   [23] a paper unpublished before the submit: not asked, said so, and the
 *        rows are only the questions asked
 *   [24] the saved-limit offer never holds the test the mistakes come from,
 *        even when the server offers it (result page, and the hub's drawer)
 *   [25] a dropped connection, the drawer closed and reopened: one test
 *   [26] a link stopped since the result was read: Share hands out the live
 *        link; Copy link and WhatsApp carry it
 *   [27] renamed or deleted on the test page in the same visit: the result
 *        follows (this pins use-custom-tests.ts's invalidation)
 *   [28] switched off: the result page says paused; the result is kept
 *   [29] the drawer's choices reach the database: wrong and skipped, skipped
 *        only, a typed name tidied, a blank name the default
 *   [30] the drawer's other refusals: nothing left to practise (too_few), and
 *        the feature paused while it was open
 *   [31] static: the mistakes drawer (which the hub loads on its own) reaches
 *        no maths renderer through its static imports
 *   [32] at the daily limit, known from the bank this visit already read:
 *        "New questions" (same topics and settings) and Build another are off under the
 *        line, "Same questions again" stays; the page never reads the bank
 *   [33] short-text answers: reviewed as typed beside the key; an answer the
 *        two graders trim differently is never called a corrected key
 *   [34] slow settings: the slow line's Try again asks for them again
 *
 * Harness: helpers/customTestsWorld.mjs (the real migrations in PGlite, a
 * seeded bank, a supabase-js shaped client per user) and
 * helpers/customTestsScreen.mjs (the real sources bundled with esbuild,
 * mounted in jsdom). Prints SKIP and exits 0 without PGlite, jsdom or esbuild.
 * Run: node src/__tests__/custom-tests-result.test.mjs
 */

import { randomUUID } from "crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld } from "./helpers/customTestsWorld.mjs";

let bundle;
try {
  bundle = await bundleScreens({
    name: "result",
    entries: {
      Result: "src/pages/CustomTestResult.tsx",
      TestPage: "src/pages/CustomTestPage.tsx",
      Names: "src/lib/customTests/names.ts#*",
      // The drawer as the hub's card mounts it: no test id passed, nothing cached.
      Drawer: {
        code: `import { useState } from "react";
import { useParams } from "react-router-dom";
import { MistakesDrawer } from "@/components/customTests/result/MistakesDrawer";
export default function DrawerAlone() {
  const { attemptId } = useParams();
  const [open, setOpen] = useState(true);
  return <MistakesDrawer open={open} onOpenChange={setOpen} attemptId={attemptId ?? ""} testName="SSC MTS · Practice" wrong={3} skipped={1} />;
}`,
      },
    },
  });
} catch (e) {
  console.log(`\n  ❌ the result page did not bundle: ${e?.message ?? e}`);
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

const { ctRoutes, CT_ROUTE_PATTERNS } = bundle;
const { mistakesName } = bundle.entries.Names;
globalThis.CSS ??= { escape: (v) => String(v).replace(/[^\w-]/g, (c) => `\\${c}`) };

const REMOVED = "This question's paper was removed by its creator. Your answer counted at the time.";
// A 1×1 PNG, for options drawn as pictures.
const IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const CLOCK = "Your time ran out while you were away. Here's your result.";
const NOT_FOUND = "This result isn't here";
const ROUTES = { [CT_ROUTE_PATTERNS.result]: "Result", [CT_ROUTE_PATTERNS.test]: "TestPage", "/alone/:attemptId": "Drawer" };
const byId = new Map(world.questions.map((q) => [q.id, q]));

function mount(user, attemptId, opts = {}) {
  ui = mountScreen(bundle, {
    supabase: opts.client ?? world.supabase(user),
    url: opts.url ?? ctRoutes.result(attemptId),
    routes: ROUTES,
    width: opts.width ?? 360,
  });
  return ui;
}

/**
 * One sitting of a fresh test, answered by plan: for each question in the
 * order asked, "right", "wrong" or "skip". Sent through the student's own
 * client, as the runner would, then submitted.
 */
async function sit(user, plan, { timing, testId } = {}) {
  const client = world.supabase(user);
  let id = testId;
  if (!id) {
    const created = await world.call(user, "custom_test_create", { p_test: world.createInput({ count: plan.length, timing }) });
    assert(created.ok, `the test was built: ${JSON.stringify(created)}`);
    id = created.id;
  }
  const { data: start, error } = await client.rpc("custom_test_start", { p_test_id: id });
  assert(!error && start?.ok, `the sitting started: ${JSON.stringify(error ?? start)}`);
  const qs = start.sections.flatMap((s) => s.questions);
  eq(qs.length, plan.length, "questions asked");
  const patch = {};
  qs.forEach((q, i) => {
    if (plan[i] === "right") patch[q.id] = { a: world.keyOf(q.id), t: 20 + i, v: true };
    else if (plan[i] === "wrong") patch[q.id] = { a: world.wrongAnswerFor(q.id), t: 30 + i, v: true };
    else patch[q.id] = { t: 5, v: true };
  });
  const sub = await client.rpc("custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: patch });
  assert(!sub.error && sub.data?.ok, `submitted: ${JSON.stringify(sub.error ?? sub.data)}`);
  return { testId: id, attemptId: start.attempt.id, qs, result: sub.data.result };
}

const PLAN_6_3_1 = [...Array(6).fill("right"), ...Array(3).fill("wrong"), "skip"];

const ready = () => ui.waitFor(() => ui.text().includes("Every question"), { label: "the result", timeout: 8000 });
const main = () => ui.document.querySelector("main");
/** The number on the tile that says `word`. */
function tile(word) {
  const label = [...ui.document.querySelectorAll("p")].find((p) => p.textContent.trim() === word);
  assert(label, `a tile labelled ${word}`);
  // The glyph (✓ ✗ –) is drawn beside the number and hidden from readers; the number is the rest.
  return [...label.previousElementSibling.childNodes]
    .filter((n) => !(n.nodeType === 1 && n.getAttribute("aria-hidden") === "true"))
    .map((n) => n.textContent)
    .join("")
    .trim();
}
const reviewItems = () => [...ui.document.querySelectorAll("li[data-qid]")];
const chip = (re) => ui.getAllByRole("button").find((b) => b.hasAttribute("aria-pressed") && re.test(b.textContent.replace(/\s+/g, " ").trim()));
const fixedBar = () => [...ui.document.querySelectorAll("div")].find((d) => d.classList.contains("fixed") && d.classList.contains("bottom-0"));
const dialog = () => [...ui.document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].pop() ?? null;
const within = (root, name) =>
  [...root.querySelectorAll("button, a")].find((el) => (name instanceof RegExp ? name.test(el.textContent.trim()) : el.textContent.trim() === name));

async function openDrawer(label) {
  ui.click(ui.getByRole("button", { name: label }));
  return ui.waitFor(() => (dialog()?.textContent.includes("Practise your mistakes") ? dialog() : null), { label: "the mistakes drawer" });
}

await world.resetCustomTests();
const base = await sit("studentA", PLAN_6_3_1);

console.log("\ncustom-tests-result.test.mjs");

await step("[1] 6 right, 3 wrong, 1 left: the tiles, 67 %, the time line, Try 1 — and no rank, marks or percentile", async () => {
  mount("studentA", base.attemptId);
  await ready();
  eq([tile("Correct"), tile("Wrong"), tile("Skipped")], ["6", "3", "1"], "the three tiles");
  const text = ui.text();
  assert(text.includes("67% accuracy on the 9 you answered"), `the accuracy line; page: ${text.slice(0, 500)}`);
  // The pace is left out when it would say "about 0 s" (a sitting handed in at once, as here).
  const timed = /Took \d+:\d\d( · about ([1-9]\d*) s a question)?/.exec(text);
  assert(timed, "the untimed time line");
  assert(!/about 0 s a question/.test(text), "never about 0 s a question");
  // The heading is the test's name alone (balanced); the try is a quiet label above it, never wrapped under it.
  const h1 = main().querySelector("h1");
  // Display only: the name's pieces are held by no-break spaces ("SSC MTS", a dot never starting a line); compare words.
  const h1Words = h1.textContent.replace(/\s+/g, " ");
  assert(h1Words.includes("SSC MTS · Practice") && !h1Words.includes("Try #"), `the heading names the test: ${h1.textContent}`);
  assert([...main().querySelectorAll("p")].some((p) => p.textContent.trim() === "Try 1"), "Try 1 beside the heading (the test page's word, never Try #1)");
  assert(ui.getByRole("link", { name: "My custom tests" }).getAttribute("href") === ctRoutes.hub(), "the back link goes to the hub");
  const words = main().textContent.toLowerCase();
  for (const bad of [/\brank/, /\bmarks?\b/, /percentile/, /\bscore\b/]) assert(!bad.test(words), `no ${bad} on the page`);
  assert(!text.includes(CLOCK), "no clock banner for a sitting the student submitted");
  assert(ui.getByRole("button", { name: "Same questions again The exact questions you had, in a new order." }), "Same questions again, with its line");
  eq(
    ui.getByRole("link", { name: "New questions Same topics and settings, questions you haven't had first." }).getAttribute("href"),
    ctRoutes.builder({ step: "setup", from: base.testId }),
    "New questions, with its line, opens the builder on the same topics and settings",
  );
  assert(!/recipe/i.test(ui.text()), "no \"recipe\" anywhere on the page (UX 12 rule 3)");
  // UX 12 rules 4, 5 and 8: what each list is, how to see an answer, and every number with its unit.
  assert(text.includes("Each topic in your test, most wrong first."), "the topic list says what it is");
  assert(text.includes("Tap a question to see the right answer."), "the review says how to see an answer");
  const times = [...main().querySelectorAll("[data-review-row]")].map((b) => b.textContent.replace(/\s+/g, " "));
  assert(times.length > 0 && times.every((t) => /Time spent: \d+ (s|min)/.test(t)), `each row's time has its unit: ${times[0]}`);
  assert(!times.some((t) => /\b\d+:\d\d\b/.test(t)), `no bare m:ss on a row: ${times.find((t) => /\b\d+:\d\d\b/.test(t))}`);
  const chips = [...main().querySelectorAll('[role="group"][aria-label="Show"] button')].map((b) => b.textContent.replace(/\s+/g, " ").trim());
  assert(!chips.some((c) => /^Right\b/.test(c)), `the chips say Correct, as the tiles do: ${chips.join(" | ")}`);
  eq(ui.getAllByRole("link", { name: /Build another test/ }).length, 1, "Build another in the actions");
  assert(fixedBar()?.textContent.includes("Practise my 3 wrong"), "the pinned bar's purple button");
});

await step("[2] the topic bars are most wrong first and match the database's breakdown", async () => {
  mount("studentA", base.attemptId);
  await ready();
  const [row] = await world.sql("select breakdown from public.custom_test_attempts where id = $1", [base.attemptId]);
  const topics = row.breakdown.topics;
  const section = ui.getByRole("heading", { name: "Where it went wrong" }).closest("section");
  const more = within(section, /^Show all \d+ topics/);
  assert(topics.length > 5, `this sitting spans more than five topics (${topics.length}), so Show all is exercised`);
  if (topics.length > 5) {
    assert(more, "Show all after five");
    eq(section.querySelectorAll("li").length, 5, "five shown first");
    more.focus();
    ui.click(more);
    await ui.waitFor(() => section.querySelectorAll("li").length === topics.length, { label: "every topic" });
    // The button is gone: focus goes to the first topic it showed, not to the page's top (review).
    await ui.waitFor(() => ui.document.activeElement === section.querySelectorAll("li")[5], { label: "focus on the sixth topic" });
  } else {
    assert(!more, "no Show all for five or fewer");
  }
  const parsed = [...section.querySelectorAll("li .sr-only")].map((s) => {
    const m = /^(.*): (\d+) correct, (\d+) wrong, (\d+) skipped$/.exec(s.textContent.trim());
    assert(m, `a spoken row: ${s.textContent}`);
    return { name: m[1], right: +m[2], wrong: +m[3], skipped: +m[4] };
  });
  eq(parsed.length, topics.length, "one row per topic");
  for (let i = 1; i < parsed.length; i++) assert(parsed[i - 1].wrong >= parsed[i].wrong, `most wrong first: ${JSON.stringify(parsed)}`);
  eq(parsed.reduce((t, r) => t + r.wrong, 0), 3, "wrongs add up");
  eq(parsed.reduce((t, r) => t + r.right, 0), 6, "rights add up");
  const name = (t) => t.topic ?? t.chapter ?? t.subject ?? "No topic yet";
  eq(parsed.map((r) => `${r.name}:${r.wrong}`).sort(), topics.map((t) => `${name(t)}:${t.wrong}`).sort(), "the database's topics");
  assert(!ui.queryByRole("heading", { name: "By section" }), "no By section for a one-section test");
});

await step("[3] the Wrong chip shows 3 rows; an opened row marks both answers and links to its paper", async () => {
  mount("studentA", base.attemptId);
  await ready();
  for (const [re, n] of [[/^All 10$/, 10], [/^Wrong 3$/, 3], [/^Skipped 1$/, 1], [/^Correct 6$/, 6]]) assert(chip(re), `chip ${re} (${n})`);
  eq(reviewItems().length, 10, "every question under All");
  ui.click(chip(/^Wrong 3$/));
  await ui.waitFor(() => reviewItems().length === 3, { label: "three wrong rows" });
  const wrongIds = base.qs.slice(6, 9).map((q) => q.id);
  eq(reviewItems().map((li) => li.getAttribute("data-qid")).sort(), [...wrongIds].sort(), "the wrong ones");
  const first = reviewItems()[0];
  assert(/^Q \d+ Wrong/.test(first.textContent.replace(/\s+/g, " ").trim()), `collapsed header: ${first.textContent}`);
  // The verdict is an icon and a word: a drawn icon (never a typed ✗ in a fallback font).
  assert(first.querySelector("[data-review-row] svg.lucide-x") && !/[✓✗]/.test(first.textContent), "the wrong mark is a lucide X");
  const btn = first.querySelector("[data-review-row]");
  eq(btn.getAttribute("aria-expanded"), "false", "closed at first");
  ui.click(btn);
  await ui.waitFor(() => btn.getAttribute("aria-expanded") === "true", { label: "the row opened" });
  const q = base.qs.find((x) => x.id === first.getAttribute("data-qid"));
  const rowText = first.textContent;
  // The two tags, each a word of its own beside what it marks.
  const said = (root, word) => [...root.querySelectorAll("span")].some((el) => el.textContent.trim() === word);
  assert(said(first, "Your answer"), `the student's answer is marked: ${rowText}`);
  assert(said(first, "Answer"), `the right answer is marked: ${rowText}`);
  const options = [...first.querySelectorAll('ol[aria-label="Options"] > li')];
  if (options.length) {
    const mine = options.findIndex((li) => said(li, "Your answer"));
    const key = options.findIndex((li) => said(li, "Answer"));
    assert(mine >= 0 && key >= 0 && mine !== key, `a wrong pick and the key mark different options (${mine}, ${key})`);
  }
  const link = [...first.querySelectorAll("a")].find((a) => a.getAttribute("href") === ctRoutes.paper(q.source.exam_id));
  assert(link, `a link to the source paper ${ctRoutes.paper(q.source.exam_id)}`);
  assert(link.textContent.includes(q.source.name), `the link names the paper: ${link.textContent}`);
  eq(link.getAttribute("target"), "_blank", "opens in a new tab");
  if (q.source.number != null) assert(link.textContent.includes(`Q ${q.source.number}`), "and its number there");
});

await step("[4] a sitting with nothing right: no Right chip, Try 2, 0 % accuracy", async () => {
  const second = await sit("studentA", [...Array(8).fill("wrong"), "skip", "skip"], { testId: base.testId });
  mount("studentA", second.attemptId);
  await ready();
  assert([...main().querySelectorAll("p")].some((p) => p.textContent.trim() === "Try 2"), "Try 2");
  eq([tile("Correct"), tile("Wrong"), tile("Skipped")], ["0", "8", "2"], "tiles");
  assert(chip(/^All 10$/) && chip(/^Wrong 8$/) && chip(/^Skipped 2$/), "the chips with something in them");
  assert(!chip(/^Correct/), "no Correct chip with nothing right");
  assert(ui.text().includes("0% accuracy on the 8 you answered"), "0 %");
});

await step("[5] Practise my 3 wrong → the drawer → Start builds a 3-question test from the attempt and lands on the runner", async () => {
  mount("studentA", base.attemptId);
  await ready();
  const d = await openDrawer("Practise my 3 wrong");
  const text = d.textContent;
  assert(text.includes("The 3 I got wrong"), "the wrong ones");
  assert(text.includes("The 4 I got wrong or skipped"), "wrong and skipped, with the 1 skipped");
  const radios = [...d.querySelectorAll('input[type="radio"]')];
  const practice = radios.find((r) => r.closest("label").textContent.trim() === "Practice");
  const exam = radios.find((r) => r.closest("label").textContent.trim() === "Exam");
  assert(practice?.checked && !exam?.checked, "Practice is chosen");
  assert(radios.indexOf(practice) < radios.indexOf(exam), "Practice first");
  // The chosen mode is said in one line under the switch (UX 12 rule 8).
  assert(text.includes("See the answer right after each question."), "the practice line");
  ui.click(exam);
  await ui.waitFor(() => dialog().textContent.includes("Answers at the end, like the real exam."), { label: "the exam line follows the switch" });
  ui.click(practice);
  await ui.waitFor(() => dialog().textContent.includes("See the answer right after each question."), { label: "back to practice" });
  // It asks only what it must (rule 6): no name to type; the default is used, and Rename is on the test page.
  assert(!d.querySelector('input:not([type]), input[type="text"]'), "no name field in the drawer");
  ui.click(within(d, "Start test"));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.attempt, { label: "the runner", timeout: 8000 });
  const rows = await world.sql("select id, name, question_count, mode, user_id from public.custom_tests where from_attempt = $1", [base.attemptId]);
  eq(rows[0]?.name, mistakesName("SSC MTS · Practice"), "the default Mistakes name");
  eq(rows.length, 1, "one test built from the attempt");
  eq(rows[0].question_count, 3, "of the 3 wrong");
  eq(rows[0].mode, "practice", "in practice mode");
  eq(rows[0].user_id, world.ids.users.studentA, "for the student");
  const [, , testId, , attemptId] = ui.route().path.split("/");
  eq(testId, rows[0].id, "the runner of that test");
  const [sitting] = await world.sql("select id, submitted_at from public.custom_test_attempts where test_id = $1", [rows[0].id]);
  eq(sitting.id, attemptId, "its open sitting");
  assert(ui.queryClient.getQueryData(["custom-tests", "start", attemptId]), "the sitting is handed to the runner through the cache");
});

await step("[6] a dropped connection keeps the drawer open; Try again with the same token builds one test", async () => {
  await world.sql("delete from public.custom_tests where from_attempt = $1", [base.attemptId]);
  const client = world.supabase("studentA");
  client.failNext("custom_test_create_from_attempt");
  mount("studentA", base.attemptId, { client });
  await ready();
  const d = await openDrawer("Practise my 3 wrong");
  ui.click(within(d, "Start test"));
  await ui.waitFor(() => dialog()?.textContent.includes("Couldn't reach the server."), { label: "the network line" });
  assert(dialog().textContent.includes("Practise your mistakes"), "the drawer stays open");
  const sent = client.calls.filter((c) => c.name === "custom_test_create_from_attempt");
  eq(sent.length, 1, "one try so far");
  ui.click(within(dialog(), "Try again"));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.attempt, { label: "the runner after Try again", timeout: 8000 });
  const tries = client.calls.filter((c) => c.name === "custom_test_create_from_attempt");
  eq(tries.length, 2, "two tries");
  eq(tries[1].args.p_client_token, tries[0].args.p_client_token, "the same token");
  const rows = await world.sql("select id from public.custom_tests where from_attempt = $1", [base.attemptId]);
  eq(rows.length, 1, "one test");
});

await step("[7] at the daily limit the drawer says so and offers Go to my tests", async () => {
  await world.setSettings({ max_tests_per_day: 1 });
  try {
    mount("studentA", base.attemptId);
    await ready();
    const d = await openDrawer("Practise my 3 wrong");
    ui.click(within(d, "Start test"));
    await ui.waitFor(() => dialog()?.textContent.includes("You've built 1 test today, the daily limit."), { label: "the daily limit" });
    const text = dialog().textContent;
    assert(text.includes("You can still take any saved test again. New tests open again at midnight."), "the rest of it");
    assert(within(dialog(), "Start test").disabled, "Start is off");
    ui.click(within(dialog(), "Go to my tests"));
    await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.hub, { label: "the hub" });
  } finally {
    await world.setSettings({ max_tests_per_day: 20 });
  }
});

await step("[8] at the saved limit: the dialog, delete, the same call again, the runner", async () => {
  await world.sql("delete from public.custom_tests where from_attempt = $1", [base.attemptId]);
  // Saved: the base test and four never taken = 5, the lowest limit an admin can set.
  for (let i = 0; i < 3; i++) await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, name: `Spare ${i}`, name_auto: false }) });
  await world.sql("delete from public.custom_test_quota");
  await world.setSettings({ max_saved: 5 });
  await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, name: "Spare 3", name_auto: false }) });
  try {
    const client = world.supabase("studentA");
    mount("studentA", base.attemptId, { client });
    await ready();
    const d = await openDrawer("Practise my 3 wrong");
    ui.click(within(d, "Start test"));
    const limit = await ui.waitFor(() => [...ui.document.querySelectorAll('[role="alertdialog"]')].find((x) => x.textContent.includes("saved tests, the most you can keep")), { label: "the saved-limit dialog" });
    assert(limit.textContent.includes("You have 5 saved tests"), `the limit: ${limit.textContent}`);
    assert(limit.textContent.includes("never taken"), "never-taken tests offered");
    // The server also offers the test this attempt belongs to (it is auto-named
    // and taken); deleting it would take the attempt with it. Keep it.
    const own = [...limit.querySelectorAll("label")].find((l) => l.textContent.startsWith("SSC MTS · Practice —"));
    if (own) {
      const box = own.querySelector('input[type="checkbox"]');
      if (box.checked) ui.click(box);
      await ui.waitFor(() => !box.checked, { label: "the base test unticked" });
    }
    ui.click(within(limit, /^Delete \d+ tests? and continue$/));
    await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.attempt, { label: "the runner after making room", timeout: 8000 });
    const tries = client.calls.filter((c) => c.name === "custom_test_create_from_attempt");
    eq(tries.length, 2, "asked twice");
    eq(tries[1].args.p_client_token, tries[0].args.p_client_token, "with the same token");
    const rows = await world.sql("select id from public.custom_tests where from_attempt = $1", [base.attemptId]);
    eq(rows.length, 1, "the mistakes test exists");
    const [{ n }] = await world.sql("select count(*)::int as n from public.custom_tests where name like 'Spare %'");
    assert(n < 4, "spares were deleted to make room");
  } finally {
    await world.setSettings({ max_saved: 100 });
    await world.sql("delete from public.custom_tests where name like 'Spare %' or from_attempt is not null");
  }
});

await step("[9] nothing wrong, 2 skipped: Practise my 2 skipped, and the drawer offers the skipped ones", async () => {
  const s = await sit("studentA", [...Array(8).fill("right"), "skip", "skip"]);
  mount("studentA", s.attemptId);
  await ready();
  const d = await openDrawer("Practise my 2 skipped");
  assert(d.textContent.includes("The 2 I skipped"), "the skipped ones");
  assert(!d.textContent.includes("I got wrong"), "no wrong ones to offer");
});

await step("[10] nothing to practise: the bar's (Share) [+ Build another test]; Build another is not also in the page", async () => {
  const s = await sit("studentA", Array(5).fill("right"));
  mount("studentA", s.attemptId);
  await ready();
  const bar = fixedBar();
  assert(bar, "the pinned bar");
  assert(within(bar, /Build another test/), "Build another in the bar");
  assert(within(bar, "Share"), "Share in the bar");
  eq(ui.getAllByRole("link", { name: /Build another test/ }).length, 1, "only once on the page");
  assert(!ui.queryByRole("button", { name: /^Practise my/ }), "nothing to practise");
  assert(ui.text().includes("100% accuracy on the 5 you answered"), "100 %");
});

await step("[11] sharing off: no Share; the purple button alone in the bar", async () => {
  await world.setSettings({ sharing: false });
  try {
    mount("studentA", base.attemptId);
    await ready();
    const bar = fixedBar();
    assert(!within(bar, "Share") && !ui.queryByRole("button", { name: "Share" }), "no Share");
    eq(bar.querySelectorAll("button, a").length, 1, "one button in the bar");
  } finally {
    await world.setSettings({ sharing: true });
  }
});

await step("[12] a paper unpublished after the submit: its questions say so; the numbers stay", async () => {
  const paper = byId.get(base.qs[0].id).paper;
  const gone = base.qs.filter((q) => byId.get(q.id).paper === paper).map((q) => q.id);
  await world.unpublish(paper);
  try {
    mount("studentA", base.attemptId);
    await ready();
    eq([tile("Correct"), tile("Wrong"), tile("Skipped")], ["6", "3", "1"], "the tiles do not move");
    assert(ui.text().includes("67% accuracy on the 9 you answered"), "nor the accuracy");
    assert(!ui.text().includes("weren't asked"), "they were asked");
    eq(reviewItems().length, 10, "every question is still a row");
    // Taking it again asks only what is still there: the line says so, as the test page does.
    const again = ui.getAllByRole("button").find((b) => b.textContent.startsWith("Same questions again"));
    assert(again && again.textContent.includes(`The ${10 - gone.length} you still have, in a new order.`), `the retake's line: ${again?.textContent}`);
    assert(!ui.text().includes("different questions"), "New questions promises nothing it cannot keep (R4)");
    for (const id of gone) {
      const li = ui.document.querySelector(`li[data-qid="${id}"]`);
      assert(li.textContent.includes("Paper removed"), `the removed line on ${id}`);
      assert(!li.querySelector("[data-review-row]"), "nothing to open");
    }
    const kept = reviewItems().find((li) => !gone.includes(li.getAttribute("data-qid")));
    assert(!kept || !kept.textContent.includes("Paper removed"), "the others keep their content");
    // Why, said once above the rows rather than ten times in them.
    const said = main().textContent.split(gone.length === 1 ? REMOVED : `${gone.length} questions' papers were removed by their creator. Your answers counted at the time.`).length - 1;
    eq(said, 1, "the reason, once");
    const first = ui.document.querySelector(`li[data-qid="${gone[0]}"]`);
    const verdict = { right: "Correct", wrong: "Wrong", skip: "Skipped" }[PLAN_6_3_1[base.qs.findIndex((q) => q.id === gone[0])]];
    assert(first.textContent.includes(verdict), `its verdict stays (${verdict})`);
    // The offer follows what can still be drawn, not the tiles: a wrong answer
    // whose paper is gone cannot be practised, and offering it builds nothing.
    const stays = (kind) => base.qs.filter((q, i) => PLAN_6_3_1[i] === kind && !gone.includes(q.id)).length;
    const want = stays("wrong") > 0 ? `Practise my ${stays("wrong")} wrong` : stays("skip") > 0 ? `Practise my ${stays("skip")} skipped` : null;
    const barText = fixedBar()?.textContent ?? "";
    if (want) assert(barText.includes(want), `the bar offers "${want}", got "${barText}"`);
    else assert(!/Practise my/.test(barText), `nothing left to practise, got "${barText}"`);
    if (stays("wrong") !== 3) assert(!barText.includes("Practise my 3 wrong"), "not the tile's own number once part of it is gone");
  } finally {
    await world.publish(paper);
  }
});

await step("[13] filed by the clock while away: the banner and the timed line", async () => {
  const created = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, timing: { kind: "total", seconds: 300 } }) });
  const start = await world.call("studentA", "custom_test_start", { p_test_id: created.id });
  await world.backdate(start.attempt.id, 400);
  mount("studentA", start.attempt.id);
  await ready();
  assert(ui.text().includes(CLOCK), "the banner");
  assert(/Took \d+:\d\d of 5:00/.test(ui.text()), `the timed line: ${ui.text().slice(0, 400)}`);
  const [row] = await world.sql("select filed_by from public.custom_test_attempts where id = $1", [start.attempt.id]);
  eq(row.filed_by, "clock", "the database filed it");
});

await step("[14] an open sitting, another student's sitting, a malformed id: not found", async () => {
  const created = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5 }) });
  const open = await world.call("studentA", "custom_test_start", { p_test_id: created.id });
  mount("studentA", open.attempt.id);
  await ui.waitFor(() => ui.text().includes(NOT_FOUND), { label: "not found for an open sitting" });
  eq(ui.getByRole("link", { name: "Go to my tests" }).getAttribute("href"), ctRoutes.hub(), "the way back");
  ui.unmount();

  mount("studentB", base.attemptId);
  await ui.waitFor(() => ui.text().includes(NOT_FOUND), { label: "not found for another student" });
  assert(!ui.text().includes("Every question"), "nothing of A's result");
  ui.unmount();

  const client = world.supabase("studentA");
  mount("studentA", null, { client, url: "/custom-tests/result/not-a-uuid" });
  await ui.waitFor(() => ui.text().includes(NOT_FOUND), { label: "not found for a malformed id" });
  await ui.sleep(50);
  assert(!client.calls.some((c) => c.name === "custom_test_result"), "the database was not asked");
});

await step("[15] loading: the skeleton until the result arrives", async () => {
  const client = world.supabase("studentA");
  const held = client.hold("custom_test_result");
  mount("studentA", base.attemptId, { client });
  await ui.waitFor(() => ui.document.querySelector('[role="status"][aria-busy="true"]'), { label: "the skeleton" });
  assert(!ui.text().includes("Every question"), "no content yet");
  held.release();
  await ready();
  assert(!ui.document.querySelector('[aria-busy="true"][role="status"]'), "the skeleton is gone");
});

await step("[16] 1280 px: the bar is a row in the page; accuracy is a fourth tile", async () => {
  mount("studentA", base.attemptId, { width: 1280 });
  await ready();
  assert(!fixedBar(), "no pinned bar");
  assert(ui.getByRole("button", { name: "Practise my 3 wrong" }), "the purple button in the page");
  eq(tile("Accuracy"), "67%", "the accuracy tile");
  assert(!ui.text().includes("67% accuracy on the 9 you answered"), "the sentence gives way to the tile");
});

// ─── Review: attacks ────────────────────────────────────────────────────────

console.log("\nattacks");
// Many tests are built below; the daily limit is not what they are about.
await world.sql("delete from public.custom_test_quota");
await world.setSettings({ max_tests_per_day: 200 });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FORBIDDEN = [
  /\branks?\b|\branked\b|\branking/i,
  /\bmarks\b|\bmarking\b/i,
  /\bscor(?:e|es|ed|ing)\b/i,
  /percentile/i,
  /\bout of\b/i,
  /\btoppers?\b|leaderboard/i,
  /\b(?:other|fellow) students\b|\bcompared? (?:to|with)\b|\baverage\b|\bbetter than\b|\bbeat\b/i,
  /\bcut-?offs?\b|\bmerit\b|\ball[- ]india\b|\bpoints?\b|%ile\b/i,
];
// The copy deck's one sentence that names them, to say there are none.
const SANCTIONED = "No ranks, no marks — just right and wrong.";
const forbiddenIn = (text) => FORBIDDEN.filter((re) => re.test(text.split(SANCTIONED).join(" "))).map(String);

await step("[17] no rank, marks, score, percentile or comparison in any custom-test screen's source", async () => {
  const files = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(f)) files.push(p);
    }
  };
  walk(resolve(ROOT, "src/components/customTests"));
  for (const f of readdirSync(resolve(ROOT, "src/pages"))) if (/^CustomTest.*\.tsx$/.test(f)) files.push(resolve(ROOT, "src/pages", f));
  assert(files.length > 40, `the screens' files were found (${files.length})`);
  const hits = [];
  for (const file of files) {
    // Comments may explain the rule; strings, JSX text, titles, labels and toasts may not break it.
    const code = readFileSync(file, "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\w])\/\/.*$/gm, "$1");
    for (const re of FORBIDDEN) {
      const m = re.exec(code.split(SANCTIONED).join(" "));
      if (m) hits.push(`${file.slice(ROOT.length + 1)}: "${m[0]}"`);
    }
  }
  // Words the screens draw also come from the feature's library and hooks
  // (names, format, quick, setup, the toasts in use-custom-tests). Those files
  // may name a variable "rank" for sorting, so only what they say is read:
  // their string and template literals.
  const libs = [];
  for (const f of readdirSync(resolve(ROOT, "src/lib/customTests"))) if (/\.tsx?$/.test(f)) libs.push(resolve(ROOT, "src/lib/customTests", f));
  libs.push(resolve(ROOT, "src/hooks/use-custom-tests.ts"));
  for (const file of libs) {
    const code = readFileSync(file, "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\w])\/\/.*$/gm, "$1");
    const said = (code.match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? []).join("\n");
    for (const re of FORBIDDEN) {
      const m = re.exec(said.split(SANCTIONED).join(" "));
      if (m) hits.push(`${file.slice(ROOT.length + 1)}: "${m[0]}"`);
    }
  }
  assert(libs.length > 10, `the library's files were found (${libs.length})`);
  eq(hits, [], "forbidden words in the screens, their library and their hooks");
});

await step("[18] what a result says, read in full (titles, labels, hidden text): only right, wrong and skipped", async () => {
  const none = await sit("studentA", ["skip", "skip", "skip"]);
  for (const attemptId of [base.attemptId, none.attemptId]) {
    mount("studentA", attemptId);
    await ready();
    const labels = [...ui.document.querySelectorAll("[aria-label], [title], [alt]")]
      .map((el) => [el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("alt")].filter(Boolean).join(" "))
      .join(" | ");
    const everything = `${ui.document.title} | ${ui.allText()} | ${labels}`;
    eq(forbiddenIn(everything), [], `the words of result ${attemptId}`);
    // Nor a score "out of" anything written as a fraction: "17/25", "6 / 10".
    // (No \b: textContent runs "Accuracy" straight into the number after it.)
    eq(everything.match(/\d+\s*\/\s*\d+/g) ?? [], [], `no n/m on result ${attemptId}`);
    ui.unmount();
    ui = null;
  }
});

/** The database's own numbers for a sitting, and the page's, side by side. */
async function sameAsDatabase(attemptId) {
  const [row] = await world.sql("select correct, wrong, skipped, total, unavailable from public.custom_test_attempts where id = $1", [attemptId]);
  eq([tile("Correct"), tile("Wrong"), tile("Skipped")], [String(row.correct), String(row.wrong), String(row.skipped)], "the tiles are the database's");
  eq(row.correct + row.wrong + row.skipped, row.total, "the three add up to the questions asked");
  assert(chip(new RegExp(`^All ${row.total}$`)), `All ${row.total}`);
  for (const [word, n] of [["Wrong", row.wrong], ["Skipped", row.skipped], ["Correct", row.correct]]) {
    if (n > 0) assert(chip(new RegExp(`^${word} ${n}$`)), `${word} ${n}`);
    else assert(!chip(new RegExp(`^${word}\\b`)), `no ${word} chip at 0`);
  }
  const answered = row.correct + row.wrong;
  const line = answered ? `${Math.round((row.correct / answered) * 100)}% accuracy on the ${answered} you answered` : "You didn't answer any questions.";
  assert(ui.text().includes(line), `the accuracy line "${line}"`);
  return row;
}

await step("[19] all wrong, only skipped, one question: the numbers are the database's, and the bar offers the right thing", async () => {
  const cases = [
    { plan: Array(4).fill("wrong"), bar: "Practise my 4 wrong" },
    { plan: Array(3).fill("skip"), bar: "Practise my 3 skipped" },
    { plan: ["right"], bar: "Build another test" },
    { plan: ["wrong"], bar: "Practise my 1 wrong" },
  ];
  for (const c of cases) {
    const s = await sit("studentA", c.plan);
    mount("studentA", s.attemptId);
    await ready();
    await sameAsDatabase(s.attemptId);
    assert(fixedBar()?.textContent.includes(c.bar), `the bar for ${c.plan.join(",")}: ${fixedBar()?.textContent}`);
    ui.unmount();
    ui = null;
  }
});

await step("[20] 100 questions in 6 sections: By section matches the database, 5 pages of 20, the chips add up", async () => {
  const n = world.ids.nodes;
  const sections = [
    ["Arithmetic", 16], ["Algebra", 10], ["Verbal Reasoning", 15], ["Non Verbal Reasoning", 12], ["General Awareness", 25], ["English Language and Comprehension", 22],
  ].map(([name, count]) => ({ name, nodes: [n[name]], count, seconds: null }));
  const created = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 100, sections }) });
  assert(created.ok, `built: ${JSON.stringify(created).slice(0, 300)}`);
  const plan = Array.from({ length: 100 }, (_, i) => (i % 3 === 0 ? "right" : i % 3 === 1 ? "wrong" : "skip"));
  const s = await sit("studentA", plan, { testId: created.id });
  mount("studentA", s.attemptId);
  await ready();
  await sameAsDatabase(s.attemptId);
  const [row] = await world.sql("select breakdown from public.custom_test_attempts where id = $1", [s.attemptId]);
  const section = ui.getByRole("heading", { name: "By section" }).closest("section");
  const spoken = [...section.querySelectorAll("li .sr-only")].map((x) => x.textContent.trim());
  eq(spoken, row.breakdown.sections.map((x) => `${x.name}: ${x.correct} correct, ${x.wrong} wrong, ${x.skipped} skipped`), "one bar per section, in order, the database's numbers");
  assert(ui.text().includes("Page 1 of 5"), "five pages");
  eq(reviewItems().length, 20, "20 a page");
  ui.click(ui.getByRole("button", { name: /^Next/ }));
  await ui.waitFor(() => ui.text().includes("Page 2 of 5"), { label: "page 2" });
  assert(reviewItems()[0].textContent.includes("Q 21"), `page 2 starts at Q 21: ${reviewItems()[0].textContent.slice(0, 30)}`);
  ui.click(chip(/^Wrong \d+$/));
  await ui.waitFor(() => ui.text().includes("Page 1 of 2"), { label: "the wrong ones, from page 1" });
});

await step("[21] the review of numeric, multiple-choice, passage and image-option questions", async () => {
  const pick = (family) => world.questions.find((q) => q.family === family && q.paper.startsWith("mts") && !q.excluded && q.published !== false).id;
  const numeric = pick("numeric");
  const multi = pick("multi");
  const passage = world.ids.questions.passage;
  const image = world.ids.questions.image;
  const created = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 4, pinned: [numeric, multi, passage, image] }) });
  assert(created.ok, JSON.stringify(created));
  const client = world.supabase("studentA");
  const start = await world.call("studentA", "custom_test_start", { p_test_id: created.id });
  const patch = {
    [numeric]: { a: world.wrongAnswerFor(numeric), t: 10 },
    [multi]: { a: world.keyOf(multi), t: 10 },
    [passage]: { a: world.wrongAnswerFor(passage), t: 10 },
    [image]: { a: world.keyOf(image), t: 10 },
  };
  const sub = await client.rpc("custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: patch });
  assert(sub.data?.ok, JSON.stringify(sub));
  // Options drawn as pictures, on the image question.
  await world.sql("update public.parsed_questions set option_image_urls = $2::jsonb where id = $1", [image, JSON.stringify([IMAGE, IMAGE, IMAGE, IMAGE])]);
  mount("studentA", start.attempt.id);
  await ready();
  const open = async (id) => {
    const li = ui.document.querySelector(`li[data-qid="${id}"]`);
    ui.click(li.querySelector("[data-review-row]"));
    await ui.waitFor(() => li.querySelector("[data-review-row]").getAttribute("aria-expanded") === "true");
    return li;
  };
  const num = await open(numeric);
  const numText = num.textContent.replace(/\s+/g, " ");
  assert(numText.includes(`Your answer ${world.wrongAnswerFor(numeric)}`) && numText.includes(`Answer ${world.keyOf(numeric)}`), `numeric: ${numText}`);
  const mul = await open(multi);
  const keyed = world.keyOf(multi).map(Number);
  const opts = [...mul.querySelectorAll('ol[aria-label="Options"] > li')];
  // A right pick carries one tag, "Your answer", in the green of the answer (it IS the answer).
  for (const i of keyed) assert(/Your answer/.test(opts[i].textContent) && opts[i].innerHTML.includes("hsl(152"), `multi: option ${i} is both picked and right`);
  const pas = await open(passage);
  assert(/Passage · \d+ words/.test(pas.textContent), "the passage is folded away with its length");
  assert(!pas.textContent.includes("The monsoon reached the coast"), "and not spread over the review");
  const img = await open(image);
  assert(img.querySelectorAll('ol[aria-label="Options"] img').length === 4, "the options are pictures");
  const link = [...img.querySelectorAll("a")].find((a) => a.getAttribute("href")?.startsWith("/exam/"));
  eq(link.getAttribute("target"), "_blank", "the source opens in a new tab");
  assert(/noopener/.test(link.getAttribute("rel") ?? ""), "without handing the review page to it");
  await world.sql("update public.parsed_questions set option_image_urls = null where id = $1", [image]);
});

await step("[22] a key corrected after the test: the verdict stands and the row says why it disagrees with the key", async () => {
  const s = await sit("studentA", ["right", "wrong", "right"]);
  const id = s.qs.find((q) => q.family === "single").id;
  const [{ correct_answer: before }] = await world.sql("select correct_answer from public.parsed_questions where id = $1", [id]);
  await world.sql("update public.parsed_questions set correct_answer = to_jsonb($2::text) where id = $1", [id, world.wrongAnswerFor(id)]);
  try {
    mount("studentA", s.attemptId);
    await ready();
    await sameAsDatabase(s.attemptId);
    const li = ui.document.querySelector(`li[data-qid="${id}"]`);
    const verdict = s.qs.findIndex((q) => q.id === id) === 1 ? "Wrong" : "Correct";
    assert(li.textContent.includes(verdict), `the stored verdict stays (${verdict})`);
    ui.click(li.querySelector("[data-review-row]"));
    await ui.waitFor(() => li.textContent.includes("answer was corrected after your test"), { label: "the row explains" });
    assert(li.textContent.includes(`Your answer counted as ${verdict.toLowerCase()} at the time`), li.textContent);
    // A row whose key did not change says nothing of the sort.
    const other = s.qs.find((q) => q.id !== id);
    const li2 = ui.document.querySelector(`li[data-qid="${other.id}"]`);
    ui.click(li2.querySelector("[data-review-row]"));
    await ui.waitFor(() => li2.querySelector("[data-review-row]").getAttribute("aria-expanded") === "true");
    assert(!li2.textContent.includes("was corrected"), "no note where the key stands");
  } finally {
    await world.sql("update public.parsed_questions set correct_answer = $2::jsonb where id = $1", [id, JSON.stringify(before)]);
  }
});

await step("[23] a paper unpublished before the submit: those questions were not asked, and the page and the database agree", async () => {
  const created = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 10 }) });
  const start = await world.call("studentA", "custom_test_start", { p_test_id: created.id });
  const qs = start.sections.flatMap((x) => x.questions);
  const paper = byId.get(qs[0].id).paper;
  const gone = qs.filter((q) => byId.get(q.id).paper === paper).length;
  const patch = Object.fromEntries(qs.map((q) => [q.id, { a: world.keyOf(q.id), t: 5 }]));
  await world.unpublish(paper);
  try {
    const sub = await world.call("studentA", "custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: patch });
    eq(sub.result.unavailable, gone, "the database counts them as not asked");
    mount("studentA", start.attempt.id);
    await ready();
    const row = await sameAsDatabase(start.attempt.id);
    eq(reviewItems().length, row.total, "only the questions asked are rows");
    const line = gone === 1 ? "1 question wasn't asked — its paper was removed." : `${gone} questions weren't asked — their paper was removed.`;
    assert(ui.text().includes(line), `the sentence under the tiles: ${line}`);
    const sameAgain = () => ui.getAllByRole("button").find((b) => b.textContent.startsWith("Same questions again"))?.textContent ?? "(none)";
    assert(sameAgain().includes("The exact questions you had, in a new order."), `still down: it asks the ones the student had: ${sameAgain()}`);
  } finally {
    await world.publish(paper);
  }
  // Republished since: "Same questions again" asks all 10. Its line must not count the questions the
  // sitting could not ask as gone now ("The 9 you still have" was false: it starts Q 1 of 10).
  mount("studentA", start.attempt.id);
  await ready();
  const again = ui.getAllByRole("button").find((b) => b.textContent.startsWith("Same questions again"));
  assert(again && again.textContent.includes("The exact questions you had, in a new order."), `back now: ${again?.textContent}`);
});

await step("[24] the saved-limit offer never holds the test the mistakes come from (result page and the hub's drawer)", async () => {
  await world.resetCustomTests();
  const src = await sit("studentA", PLAN_6_3_1);
  for (let i = 0; i < 4; i++) await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, name: `Spare ${i}`, name_auto: false }) });
  await world.sql("delete from public.custom_test_quota");
  await world.setSettings({ max_saved: 5 });
  try {
    const offer = await world.call("studentA", "custom_test_create_from_attempt", { p_attempt_id: src.attemptId, p_which: "wrong", p_client_token: crypto.randomUUID() });
    eq(offer.reason, "saved_limit", "at the limit");
    for (const url of [ctRoutes.result(src.attemptId), `/alone/${src.attemptId}`]) {
      // The drawer must be safe on its own, whatever the server offers: here
      // the offer names the source test (auto-named and taken), as the SQL did
      // before it learned to keep it out.
      const client = world.supabase("studentA");
      const real = client.rpc.bind(client);
      client.rpc = async (name, args) => {
        const out = await real(name, args);
        if (name === "custom_test_create_from_attempt" && out.data?.reason === "saved_limit" && !out.data.candidates.some((c) => c.id === src.testId)) {
          out.data.candidates = [{ id: src.testId, name: "SSC MTS · Practice", attempts: 1, last_at: new Date().toISOString() }, ...out.data.candidates].slice(0, 5);
        }
        return out;
      };
      mount("studentA", null, { url, client });
      const d = url.startsWith("/alone") ? await ui.waitFor(() => (dialog()?.textContent.includes("Practise your mistakes") ? dialog() : null), { label: "the drawer" }) : (await ready(), await openDrawer("Practise my 3 wrong"));
      ui.click(within(d, "Start test"));
      const limit = await ui.waitFor(() => [...ui.document.querySelectorAll('[role="alertdialog"]')].find((x) => x.textContent.includes("the most you can keep")), { label: `the saved-limit dialog (${url})` });
      // …but the drawer never offers it, ticked or not.
      assert(!limit.textContent.includes("SSC MTS · Practice —"), `the source test is not offered: ${limit.textContent}`);
      assert(/Delete [1-9]\d* tests? and continue/.test(limit.textContent), "the spares are");
      ui.unmount();
      ui = null;
    }
    assert((await world.sql("select id from public.custom_tests where id = $1", [src.testId])).length === 1, "the source test is untouched");
  } finally {
    await world.setSettings({ max_saved: 100 });
    await world.sql("delete from public.custom_tests where name like 'Spare %'");
  }
});

await step("[25] a dropped connection, the drawer closed and opened again, Start: still one test", async () => {
  const src = await sit("studentA", PLAN_6_3_1);
  const client = world.supabase("studentA");
  // The request reaches the database and builds the test; only the answer is lost.
  const real = client.rpc.bind(client);
  let dropped = false;
  client.rpc = async (name, args) => {
    const out = await real(name, args);
    if (name === "custom_test_create_from_attempt" && !dropped) {
      dropped = true;
      return { data: null, error: { message: "TypeError: Failed to fetch", details: "", hint: "", code: "" } };
    }
    return out;
  };
  mount("studentA", src.attemptId, { client });
  await ready();
  let d = await openDrawer("Practise my 3 wrong");
  ui.click(within(d, "Start test"));
  await ui.waitFor(() => dialog()?.textContent.includes("Couldn't reach the server."), { label: "the network line" });
  ui.click(within(dialog(), "Close") ?? dialog().querySelector('button[aria-label="Close"]'));
  await ui.waitFor(() => !dialog(), { label: "the drawer closed" });
  d = await openDrawer("Practise my 3 wrong");
  ui.click(within(d, "Start test"));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.attempt, { label: "the runner", timeout: 8000 });
  const rows = await world.sql("select id from public.custom_tests where from_attempt = $1", [src.attemptId]);
  eq(rows.length, 1, "one test, not two");
});

await step("[26] a link stopped since the result was read: Share hands out the live link, never the dead one", async () => {
  const src = await sit("studentA", PLAN_6_3_1);
  const dead = (await world.call("studentA", "custom_test_share", { p_test_id: src.testId, p_enable: true })).share_code;
  mount("studentA", src.attemptId);
  await ready();
  // Another device stops the link, then the student comes back to this result in the same visit.
  await world.call("studentA", "custom_test_share", { p_test_id: src.testId, p_enable: false });
  ui.navigate(ctRoutes.hub());
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.hub);
  ui.navigate(ctRoutes.result(src.attemptId));
  await ready();
  ui.click(within(fixedBar(), "Share"));
  const copy = await ui.waitFor(() => ui.queryByRole("button", { name: "Copy link" }), { label: "the share popover" });
  ui.click(copy);
  await ui.waitFor(() => ui.clipboard.length > 0, { label: "copied" });
  const copied = ui.clipboard.at(-1);
  assert(!copied.endsWith(`/s/${dead}`), `not the stopped link: ${copied}`);
  const live = copied.split("/s/")[1];
  const shared = await world.call("guest", "custom_test_shared", { p_code: live });
  assert(shared.alive, `the copied link works: ${copied}`);
  eq(copied, `http://localhost/custom-tests/s/${live}`, "Copy link copies the link alone");
  // WhatsApp gets the copy deck's message, then the same live link.
  const wa = [...ui.document.querySelectorAll("a")].find((a) => a.textContent.trim() === "WhatsApp");
  eq(decodeURIComponent(new URL(wa.href).searchParams.get("text") ?? ""), `Try this SSC MTS test I made on MockSetu: 10 questions. ${copied}`, "the WhatsApp message");
});

await step("[27] renamed or deleted on the test page in the same visit: the result follows", async () => {
  const src = await sit("studentA", PLAN_6_3_1);
  mount("studentA", src.attemptId);
  await ready();
  ui.navigate(ctRoutes.test(src.testId));
  // The test page keeps Rename in its ⋯ menu (UX 12 rule 4: a named item there).
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "More actions" }), { label: "the test page" }));
  ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Rename" }), { label: "Rename in the menu" }));
  const input = await ui.waitFor(() => ui.getByLabel("Name"));
  ui.type(input, "Renamed in this visit");
  ui.click(within(dialog(), "Save"));
  await ui.waitFor(() => !dialog() && ui.text().includes("Renamed in this visit"), { label: "renamed" });
  ui.navigate(ctRoutes.result(src.attemptId));
  await ui.waitFor(() => (main()?.querySelector("h1")?.textContent.trim() === "Renamed in this visit" ? main().querySelector("h1") : null), { label: "the result carries the new name" });
  ui.navigate(ctRoutes.test(src.testId));
  await ui.waitFor(() => ui.queryByRole("button", { name: "More actions" }));
  ui.click(ui.getByRole("button", { name: "More actions" }));
  ui.click(await ui.waitFor(() => ui.queryByRole("menuitem", { name: "Delete" })));
  const confirm = await ui.waitFor(() => (dialog()?.textContent.includes("Delete this test?") ? dialog() : null));
  ui.click(within(confirm, "Delete"));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.hub, { label: "deleted" });
  ui.navigate(ctRoutes.result(src.attemptId));
  await ui.waitFor(() => ui.text().includes(NOT_FOUND), { label: "the deleted test's result is gone" });
});

await step("[28] the feature switched off: the result page says paused, and the result is kept", async () => {
  const src = await sit("studentA", ["right", "wrong"]);
  await world.setSettings({ enabled: false });
  try {
    mount("studentA", src.attemptId);
    await ui.waitFor(() => ui.text().includes("Custom tests are paused right now."), { label: "paused" });
    assert(!ui.text().includes("Every question"), "nothing of the result shows");
  } finally {
    await world.setSettings({ enabled: true });
  }
  eq((await world.sql("select count(*)::int as n from public.custom_test_attempts where id = $1 and submitted_at is not null", [src.attemptId]))[0].n, 1, "the result is still there");
});

/** The question ids a test was drawn with, in order. */
async function drawnIds(testId) {
  const [row] = await world.sql("select sections from public.custom_tests where id = $1", [testId]);
  return row.sections.flatMap((s) => s.question_ids);
}

await step("[29] the drawer's choices reach the database: wrong and skipped, skipped only, each under the default Mistakes name", async () => {
  // 2 right, 2 wrong, 2 skipped.
  const src = await sit("studentA", ["right", "wrong", "skip", "right", "wrong", "skip"]);
  const wrongIds = src.qs.filter((_, i) => i === 1 || i === 4).map((q) => q.id).sort();
  const skippedIds = src.qs.filter((_, i) => i === 2 || i === 5).map((q) => q.id).sort();
  mount("studentA", src.attemptId);
  await ready();
  let d = await openDrawer("Practise my 2 wrong");
  const both = [...d.querySelectorAll('input[type="radio"]')].find((r) => r.closest("label").textContent.trim() === "The 4 I got wrong or skipped");
  assert(both, "the wrong-or-skipped choice");
  ui.click(both);
  await ui.waitFor(() => both.checked, { label: "chosen" });
  ui.click(within(d, "Start test"));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.attempt, { label: "the runner", timeout: 8000 });
  let [row] = await world.sql("select id, name, name_auto, question_count, mode, timing from public.custom_tests where from_attempt = $1", [src.attemptId]);
  eq(row.question_count, 4, "wrong and skipped: 4 questions");
  eq((await drawnIds(row.id)).sort(), [...wrongIds, ...skippedIds].sort(), "exactly the wrong and the skipped ones");
  assert(/^Mistakes · /.test(row.name), `the default Mistakes name: ${row.name}`);
  eq([row.mode, row.timing], ["practice", "none"], "practice, no timer");
  ui.unmount();
  ui = null;

  // Nothing wrong, two skipped: the skipped ones, and a blank name falls back to the default.
  const skips = await sit("studentA", ["right", "skip", "right", "skip"]);
  mount("studentA", skips.attemptId);
  await ready();
  d = await openDrawer("Practise my 2 skipped");
  ui.click(within(d, "Start test"));
  await ui.waitFor(() => ui.route()?.pattern === CT_ROUTE_PATTERNS.attempt, { label: "the runner", timeout: 8000 });
  [row] = await world.sql("select id, name, question_count from public.custom_tests where from_attempt = $1", [skips.attemptId]);
  eq(row.question_count, 2, "skipped only: 2 questions");
  eq((await drawnIds(row.id)).sort(), skips.qs.filter((_, i) => i === 1 || i === 3).map((q) => q.id).sort(), "the two skipped ones");
  assert(/^Mistakes · /.test(row.name), `the default is a Mistakes name: ${row.name}`);
});

await step("[30] the drawer's other refusals: nothing left to practise, and the feature paused while it was open", async () => {
  const src = await sit("studentA", ["right", "wrong", "wrong"]);
  const papers = [...new Set(src.qs.filter((_, i) => i > 0).map((q) => byId.get(q.id).paper))];
  mount("studentA", src.attemptId);
  await ready();
  let d = await openDrawer("Practise my 2 wrong");
  for (const p of papers) await world.unpublish(p);
  try {
    ui.click(within(d, "Start test"));
    await ui.waitFor(() => dialog()?.textContent.includes("None of those questions are available any more."), { label: "too_few" });
    assert(dialog().textContent.includes("Practise your mistakes"), "said in the drawer, which stays open");
  } finally {
    for (const p of papers) await world.publish(p);
  }
  eq((await world.sql("select count(*)::int as n from public.custom_tests where from_attempt = $1", [src.attemptId]))[0].n, 0, "no test built");
  ui.unmount();
  ui = null;

  mount("studentA", src.attemptId);
  await ready();
  d = await openDrawer("Practise my 2 wrong");
  await world.setSettings({ enabled: false });
  try {
    ui.click(within(d, "Start test"));
    // The refusal tells the page too: it becomes the paused page (UX 5, Feature
    // off: "any /custom-tests* route"), drawer and all — nothing left to press.
    await ui.waitFor(() => ui.text().includes("Custom tests are paused right now. Your saved tests and results are safe and will be back."), { label: "paused" });
    const start = dialog() && within(dialog(), "Start test");
    assert(!start || start.disabled, "no Start to press while paused");
    assert(!ui.queryByRole("button", { name: "Try again" }), "no Try again that could only fail again");
  } finally {
    await world.setSettings({ enabled: true });
  }
  eq((await world.sql("select count(*)::int as n from public.custom_tests where from_attempt = $1", [src.attemptId]))[0].n, 0, "no test built");
});

// The hub's "Your mistakes" card loads the drawer on its own (lazy, by file).
// The drawer shows no question, so neither it nor anything it imports may
// pull in the maths renderer: through the kit's index it brought KaTeX
// (88 kB gzipped with renderMath) to the hub the moment the card was opened.
await step("[31] the mistakes drawer reaches no maths renderer through its static imports", async () => {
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
  const entry = resolve(ROOT, "src/components/customTests/result/MistakesDrawer.tsx");
  const seen = new Map([[entry, null]]);
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop();
    const src = readFileSync(file, "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\w])\/\/.*$/gm, "$1");
    // Static imports only (`import … from "x"`, `import "x"`, `export … from "x"`); import() loads on demand.
    for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^"'();]*?\sfrom\s*)?["']([^"']+)["']/gm)) {
      const to = resolveSpec(file, m[1]);
      if (!to || seen.has(to)) continue;
      seen.set(to, file);
      if (!to.startsWith("pkg:")) stack.push(to);
    }
  }
  assert(seen.size > 10, `the drawer's imports were followed (${seen.size})`);
  const banned = [...seen.keys()].filter((f) => f === "pkg:katex" || /renderMath\.\w+$/.test(f) || /customTests[\\/]kit[\\/]index\.ts$/.test(f));
  const chain = (f) => { const out = []; for (let x = f; x; x = seen.get(x)) out.unshift(x.replace(ROOT, "").replace(/\\/g, "/")); return out.join(" → "); };
  eq(banned.map(chain).join("\n"), "", "the drawer reaches the maths renderer");
});

// UX 4.11: at daily limit 0, "New questions" (the same topics and settings) and building a test
// are off under the line; "Same questions again" stays. The result page used
// to offer both regardless, and the builder then said no. It learns the limit
// only from what this visit already read (the test page's bank): it never asks.
await step("[32] at the daily limit, known from this visit: building is off under the line, Same questions again stays, and nothing is fetched to learn it", async () => {
  const src = await sit("studentA", ["right", "right"]);
  await world.setSettings({ max_tests_per_day: 1 });
  const LINE = "You've built 1 test today, the daily limit. You can still take any saved test again. New tests open again at midnight.";
  // A retake is its name and, under it, its line: matched by the name it leads with.
  const control = (name) => [...ui.document.querySelectorAll("button, a")].filter((el) => el.textContent.trim() === name || el.firstElementChild?.textContent.trim() === name);
  try {
    // Straight in: nothing known, nothing asked, everything offered as before.
    const direct = world.supabase("studentA");
    mount("studentA", src.attemptId, { client: direct });
    await ready();
    assert(!direct.calls.some((c) => c.name === "custom_test_bank"), "the result page never reads the bank itself");
    assert(!ui.text().includes(LINE), "no limit line it cannot know");
    assert(control("New questions").every((el) => el.tagName === "A"), "New questions is a link");
    assert(control("Build another test").every((el) => el.tagName === "A"), "Build another is a link");
    ui.unmount();

    // From the test page, which read the bank: the result knows.
    mount("studentA", null, { url: ctRoutes.test(src.testId) });
    await ui.waitFor(() => ui.queryByRole("button", { name: "Same questions again" }), { label: "the test page" });
    await ui.waitFor(() => ui.text().includes(LINE), { label: "the test page knows the limit" });
    ui.navigate(ctRoutes.result(src.attemptId));
    await ready();
    await ui.waitFor(() => ui.text().includes(LINE), { label: "the limit line on the result" });
    const recipe = control("New questions");
    assert(recipe.length === 1 && recipe[0].tagName === "BUTTON" && recipe[0].disabled, "New questions is off");
    const another = control("Build another test");
    assert(another.length >= 1 && another.every((el) => el.tagName === "BUTTON" && el.disabled), "Build another is off");
    const again = control("Same questions again");
    assert(again.length === 1 && !again[0].disabled, "Same questions again stays");
  } finally {
    await world.setSettings({ max_tests_per_day: 200 });
  }
});

// Short-text answers: the review shows what was typed and today's key, and
// the "corrected after your test" line is said only when the key really
// changed. The page re-grades on the client to find that out, and the two
// graders trim differently: the database's btrim keeps a no-break space at
// the end of a typed answer, JavaScript's trim does not. Without care the row
// told a student marked wrong for "Paris " + NBSP that the key had been
// corrected — it had not.
await step("[33] short-text answers: reviewed as typed, a no-break space at the end trimmed before grading, never said to be a corrected key when the key is the same", async () => {
  const singles = world.questions.filter((q) => q.family === "single" && q.paper.startsWith("mts") && !q.excluded && q.published !== false);
  const special = new Set([world.ids.questions.passage, world.ids.questions.image]);
  const [plain, spaced] = singles.filter((q) => !special.has(q.id)).slice(-2).map((q) => q.id);
  const before = await world.sql("select id, answer_type, options, correct_answer from public.parsed_questions where id = any($1::uuid[])", [[plain, spaced]]);
  await world.sql("update public.parsed_questions set answer_type = 'text', options = '[]'::jsonb, correct_answer = to_jsonb('Paris'::text) where id = any($1::uuid[])", [[plain, spaced]]);
  try {
    const created = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2, pinned: [plain, spaced] }) });
    assert(created.ok, JSON.stringify(created));
    const start = await world.call("studentA", "custom_test_start", { p_test_id: created.id });
    const sub = await world.supabase("studentA").rpc("custom_test_submit", {
      p_attempt_id: start.attempt.id,
      p_patch: { [plain]: { a: "  paris ", t: 12 }, [spaced]: { a: "Paris ", t: 14 } },
    });
    assert(sub.data?.ok, JSON.stringify(sub));
    const [att] = await world.sql("select answers from public.custom_test_attempts where id = $1", [start.attempt.id]);
    eq([att.answers[plain].k, att.answers[spaced].k], [true, true], "the database's verdicts (a no-break space at the end is trimmed, as a typed space is)");
    eq(att.answers[spaced].a, "Paris", "the answer is stored with its ends trimmed");

    mount("studentA", start.attempt.id);
    await ready();
    const open = async (id) => {
      const li = ui.document.querySelector(`li[data-qid="${id}"]`);
      ui.click(li.querySelector("[data-review-row]"));
      await ui.waitFor(() => li.querySelector("[data-review-row]").getAttribute("aria-expanded") === "true");
      return li;
    };
    const right = await open(plain);
    const rightText = right.textContent.replace(/\s+/g, " ");
    assert(/Correct/.test(rightText) && /Your answer paris/.test(rightText) && /Answer Paris/.test(rightText), `the right one, as typed beside the key: ${rightText}`);
    assert(!rightText.includes("corrected after your test"), "no key change on the right one");
    const trimmed = await open(spaced);
    const trimmedText = trimmed.textContent.replace(/\s+/g, " ");
    assert(/Correct/.test(trimmedText), `the stored verdict: ${trimmedText}`);
    assert(!trimmedText.includes("corrected after your test"), `the key never changed, so the row must not say it did: ${trimmedText}`);
  } finally {
    for (const q of before) {
      await world.sql("update public.parsed_questions set answer_type = $2, options = $3::jsonb, correct_answer = $4::jsonb where id = $1", [q.id, q.answer_type, JSON.stringify(q.options), JSON.stringify(q.correct_answer)]);
    }
  }
});

// UX 5, "Slow": before the result can be asked for, the settings are what is
// slow. The slow line's Try again did nothing at all then (there was nothing
// "ready" to refetch); it now asks for the settings again.
await step("[34] slow settings: the slow line's Try again asks for them again, and the result follows", async () => {
  // A sitting of its own: earlier steps may have deleted the first one's test.
  const src = await sit("studentA", ["right", "wrong"]);
  const client = world.supabase("studentA");
  const held = client.hold("from:app_settings");
  const settingsReads = () => client.reads.filter((r) => r.table === "app_settings").length;
  try {
    mount("studentA", src.attemptId, { client });
    const retry = await ui.waitFor(
      () => ui.text().includes("Still loading — your connection seems slow.") && ui.queryByRole("button", { name: "Try again" }),
      { label: "the slow line", timeout: 12000 },
    );
    const before = settingsReads();
    ui.click(retry);
    await ui.waitFor(() => settingsReads() > before, { label: "the settings asked for again" });
  } finally {
    held.release();
  }
  try {
    await ready();
  } catch (e) {
    throw new Error(`${e.message}; the page says: ${ui.text().slice(0, 300)}; settings reads: ${settingsReads()}`);
  }
});

await step("[35] section clocks changed after the sitting: the time line is 'of' the sitting's own clocks, never the test's new ones", async () => {
  const made = await world.call("studentA", "custom_test_create", {
    p_test: world.createInput({
      count: 4,
      timing: { kind: "sections" },
      sections: [
        { name: "Part A", nodes: null, count: 2, seconds: 120 },
        { name: "Part B", nodes: null, count: 2, seconds: 120 },
      ],
    }),
  });
  assert(made.ok, `built: ${JSON.stringify(made)}`);
  const src = await sit("studentA", ["skip", "skip", "skip", "skip"], { testId: made.id });
  const changed = await world.call("studentA", "custom_test_update", {
    p_test_id: made.id,
    p_patch: { timing: { kind: "sections", section_seconds: [300, 300] } },
  });
  assert(changed.ok, `the test's clocks changed: ${JSON.stringify(changed)}`);
  mount("studentA", src.attemptId);
  await ready();
  assert(/Took \d+:\d\d of 4:00/.test(ui.text()), `of 4:00 (2 × 2:00, the sitting's); page: ${ui.text().slice(0, 400)}`);
  assert(!/ of 10:00/.test(ui.text()), "never the test's new 10:00");
});

await step("[36] a practice check trims a tab and a line break off a typed answer; a mistakes test named with nothing visible is a Mistakes test", async () => {
  const singles = world.questions.filter((q) => q.family === "single" && q.paper.startsWith("mts") && !q.excluded && q.published !== false);
  const special = new Set([world.ids.questions.passage, world.ids.questions.image]);
  const [one, two] = singles.filter((q) => !special.has(q.id)).slice(-2).map((q) => q.id);
  const before = await world.sql("select id, answer_type, options, correct_answer from public.parsed_questions where id = any($1::uuid[])", [[one, two]]);
  await world.sql("update public.parsed_questions set answer_type = 'text', options = '[]'::jsonb, correct_answer = to_jsonb('Paris'::text) where id = any($1::uuid[])", [[one, two]]);
  try {
    const created = await world.call("studentA", "custom_test_create", {
      p_test: world.createInput({ name: "SSC MTS \u00b7 Capitals \u00b7 2 Q", name_auto: false, count: 2, mode: "practice", pinned: [one, two] }),
    });
    assert(created.ok, JSON.stringify(created));
    const start = await world.call("studentA", "custom_test_start", { p_test_id: created.id });
    const checked = await world.call("studentA", "custom_test_check", { p_attempt_id: start.attempt.id, p_question_id: one, p_answer: "\tParis\n", p_seconds: 4 });
    eq([checked.ok, checked.correct, checked.answer], [true, true, "Paris"], "graded right, and the answer it graded is the trimmed one");
    const sub = await world.call("studentA", "custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: { [two]: { a: "London" } } });
    eq([sub.result.correct, sub.result.wrong], [1, 1], "one right, one wrong");
    const made = await world.call("studentA", "custom_test_create_from_attempt", {
      p_attempt_id: start.attempt.id, p_which: "wrong", p_name: "\u200B\u200B", p_mode: "practice", p_client_token: randomUUID(), p_start: false,
    });
    assert(made.ok, JSON.stringify(made));
    const [row] = await world.sql("select name from public.custom_tests where id = $1", [made.id]);
    eq(row.name, "Mistakes \u00b7 SSC MTS \u00b7 Capitals \u00b7 2 Q", "a Mistakes name, never the source test's own");
  } finally {
    for (const q of before) {
      await world.sql("update public.parsed_questions set answer_type = $2, options = $3::jsonb, correct_answer = $4::jsonb where id = $1", [q.id, q.answer_type, JSON.stringify(q.options), JSON.stringify(q.correct_answer)]);
    }
  }
});

// Added after the first pictures (2026-12-05): each of these was seen broken
// in a real browser, and each can be caught here.
await step("[37] the look: classes that make CSS, numbers in Inter, drawn marks, whole labels, aligned topic columns", async () => {
  const MINE = [
    "src/pages/CustomTestResult.tsx",
    "src/pages/CustomTestPage.tsx",
    "src/pages/CustomTestShare.tsx",
    "src/components/customTests/hub/PageShell.tsx",
    "src/components/admin/CustomTestsSettings.tsx",
    ...["result", "test"].flatMap((d) => readdirSync(resolve(ROOT, "src/components/customTests", d)).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/components/customTests/${d}/${f}`)),
  ];
  const hits = [];
  for (const file of MINE) {
    const code = readFileSync(resolve(ROOT, file), "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\w])\/\/.*$/gm, "$1");
    // Tailwind makes no rule for an opacity modifier on an arbitrary hsl() (the tints never showed): alpha goes inside.
    const dropped = /[a-z-]+-\[hsl\([^\]]*\)\]\/[\w.[\]]+/.exec(code);
    if (dropped) hits.push(`${file}: ${dropped[0]} generates no CSS`);
    // JetBrains Mono is not loaded: font-mono falls back to the system's code font.
    if (/\bfont-mono\b/.test(code)) hits.push(`${file}: font-mono`);
    // Right and wrong are lucide icons, never typed glyphs in a fallback symbol font.
    const glyph = /["'>`][^"'<`\n]*[✓✗][^"'<`\n]*["'<`]/.exec(code);
    if (glyph) hits.push(`${file}: typed mark ${glyph[0]}`);
    // A primary's label is never cut short.
    if (/\btruncate\b/.test(code) && /bg-\[#6C3EF4\][^"]*truncate|truncate[^"]*bg-\[#6C3EF4\]/.test(code)) hits.push(`${file}: a truncated purple button`);
  }
  assert(hits.length === 0, `the look rules:\n    ${hits.join("\n    ")}`);

  const fresh = await sit("studentA", PLAN_6_3_1);
  mount("studentA", fresh.attemptId);
  await ready();
  // The pinned bar's purple button holds its label on one line, whole; Share beside it turns into an icon square on a narrow phone.
  const bar = fixedBar();
  const primary = within(bar, /^Practise my 3 wrong$/);
  assert(primary && /\bwhitespace-nowrap\b/.test(primary.className) && !primary.querySelector(".truncate"), `the bar's primary never cuts its label: ${primary?.className}`);
  const share = within(bar, /Share$/);
  assert(share && /max-\[399px\]:aspect-square/.test(share.className) && /max-\[399px\]:sr-only/.test(share.querySelector("span")?.className ?? "") && share.textContent.trim() === "Share", "Share keeps its name and becomes a square below 400 px");
  // Every topic row draws all three counts (a 0 too) so the columns line up from row to row.
  const section = ui.getByRole("heading", { name: "Where it went wrong" }).closest("section");
  for (const li of section.querySelectorAll("li")) {
    eq(li.querySelectorAll("svg").length, 3, `three count cells on "${li.querySelector(".sr-only")?.textContent}"`);
    assert(/\bgrid\b/.test(li.className), "a grid row");
  }
  // The name is the heading; the try is a quiet line, never "· Try #1" wrapped alone under it.
  assert(/text-wrap:balance/.test(main().querySelector("h1").className), "the heading wraps balanced");
});

await step("[38] nothing wrong: the topics are \"Topic by topic\", not \"Where it went wrong\"", async () => {
  const clean = await sit("studentA", ["right", "right", "skip"]);
  mount("studentA", clean.attemptId);
  await ready();
  assert(ui.queryByRole("heading", { name: "Topic by topic" }), "Topic by topic");
  assert(!ui.queryByRole("heading", { name: "Where it went wrong" }), "no Where it went wrong over all-green rows");
});

await step("[39] every paper of the test gone since the submit: nothing to ask again, so no Same questions again; New questions stays", async () => {
  const own = await sit("studentA", ["right", "wrong", "skip"]);
  const papers = [...new Set(own.qs.map((q) => byId.get(q.id).paper))];
  for (const paper of papers) await world.unpublish(paper);
  try {
    mount("studentA", own.attemptId);
    // Every row is a removed paper now, so there is no "Every question" list to wait for.
    await ui.waitFor(() => ui.getAllByRole("link").some((l) => l.textContent.startsWith("New questions")), { label: "the result", timeout: 8000 });
    assert(!ui.getAllByRole("button").some((b) => b.textContent.startsWith("Same questions again")), "no Same questions again with nothing left to ask");
    assert(ui.getAllByRole("link").some((l) => l.textContent.startsWith("New questions")), "New questions is still offered");
  } finally {
    for (const paper of papers) await world.publish(paper);
  }
});

await world.setSettings({ max_tests_per_day: 20 });
await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
