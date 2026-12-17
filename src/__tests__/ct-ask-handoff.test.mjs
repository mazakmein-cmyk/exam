/**
 * ct-ask-handoff.test.mjs — "Create custom test with AI": the builder's side of
 * the hand-off (docs/custom-tests-ask.md 9.3, plan 13 and 8.5).
 *
 * The REAL builder page (src/pages/CustomTestBuilder.tsx) with the REAL
 * BuilderProvider is bundled with esbuild and mounted in jsdom
 * (helpers/customTestsScreen.mjs); every request runs the REAL custom-test SQL
 * in PGlite as studentA (helpers/customTestsWorld.mjs). Specs are written with
 * ask/handoff.ts writeHandoff, exactly as the window writes them. The window
 * itself is another builder's: [8] stands a small hub in for it that does what
 * contract 9.3 says the window does (write the spec, navigate with replace).
 *
 *   [1] a spec lands on Your test with its lines, number, own time, mode and
 *       topics (the draft as stored on the phone); the boot's tree read has no
 *       filters and no nodes; the spec and ask=1 are gone together; no
 *       "replaced" toast on a fresh phone, no "did not come through"; Start
 *       creates the test with recipe.quick "ask-ai" (read from the database)
 *   [2] over a saved draft with picks: the "replaced" toast; its Undo (held
 *       from the render before the replace) brings the earlier draft back AND
 *       takes the hand-off's lines away
 *   [3] quick "ask" stays on the draft while it is edited: a new number, then
 *       Start creates the test with recipe.quick "ask" and that number
 *   [4] topics the library no longer has are dropped with their line ("Some
 *       topics in this test no longer exist: Old Topic."), the rest kept; a
 *       filter in the spec is on the draft and not on the boot's tree read;
 *       "no timer" comes through; every row gone = the notice
 *   [5] a failed tree read: Try again fills Your test; while it waits, the
 *       spec and ask=1 are both still there and nothing was drafted
 *   [6] a failed tree read, then a reload (the spec kept in sessionStorage, as
 *       a browser keeps it): Your test is filled
 *   [7] no spec lands where ?step=setup without ask=1 lands (plan 13 step 4),
 *       with the notice: several exams and no saved draft → the exam step; one
 *       exam and no saved draft → Your test, the whole exam; a saved draft
 *       with nothing to draw → Topics; a saved draft with questions → Your
 *       test; each saved draft untouched
 *   [8] unusable specs, each with a saved draft that stays untouched: v 2,
 *       not JSON, an exam the library no longer has
 *   [9] Back from Your test after a hand-off returns to the hub, not to a
 *       window: the hand-off replaced the window's entry and the boot pushes
 *       nothing; Forward is Your test without ask=1
 *  (review) a hostile second pass:
 *  [R1] ?ask=1 with no step or another step lands where ?step=setup lands
 *       (no spec: Your test with the saved draft and the notice; a spec: filled)
 *  [R2] the "replaced" toast's Undo: after a typed number it still brings the
 *       whole earlier draft back; after Start over the toast goes and its Undo
 *       never undoes Start over (it used to undo whatever came last)
 *  [R3] under StrictMode the spec is applied once (each line once), Undo works
 *  [R4] a spec for another exam over this exam's draft: Undo brings it back
 *       exactly; a language the exam lacks: the notice, no tree read
 *  [R5] hand-written specs: n past the limit (an own time is for the limit), an
 *       exam named twice, a flood of lines, a lost topic twice, a split past
 *       the limit, prototype keys, wrong types; a refused write removes an
 *       older spec
 *  [R6] n past the limit on screen: the limit, and no stray "Use N min"
 *  [10] the checks bite: each mutant below is run in a child process that
 *       must FAIL (and no-op controls that must pass, proving the mutated
 *       bundles work at all)
 *
 * CT_MUTATE: a JSON list of {"file": "builder" | "provider" | "quick" |
 * "handoff", "find": "...", "replace": "..."} rewrites of CustomTestBuilder.tsx,
 * BuilderProvider.tsx, quick.ts or ask/handoff.ts, applied in memory as stubs
 * for the specifiers they are imported by; each "find" must be there.
 * CT_ONLY="[2]" runs only the steps whose name holds that text.
 *
 * Prints SKIP and exits 0 without esbuild, jsdom or PGlite.
 * Run: node src/__tests__/ct-ask-handoff.test.mjs
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createWorld } from "./helpers/customTestsWorld.mjs";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";

const HERE = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(HERE), "../..");
const MUTATIONS = process.env.CT_MUTATE ? JSON.parse(process.env.CT_MUTATE) : [];
const ONLY = process.env.CT_ONLY || "";
const CHILD = MUTATIONS.length > 0 || !!ONLY;

// ─── The sources, mutated in memory when asked ──────────────────────────────
const FILES = {
  builder: "src/pages/CustomTestBuilder.tsx",
  provider: "src/components/customTests/builder/BuilderProvider.tsx",
  quick: "src/lib/customTests/quick.ts",
  handoff: "src/lib/customTests/ask/handoff.ts",
};
const PROVIDER_SPEC = "@/components/customTests/builder/BuilderProvider";
const PAGE_SPEC = "@/pages/CustomTestBuilder";
const QUICK_SPEC = "@/lib/customTests/quick";
const HANDOFF_SPEC = "@/lib/customTests/ask/handoff";
/** A stub is resolved from the repo root: its relative imports are spelled from "@/" instead. */
const REL = {
  quick: [['from "./ask/', 'from "@/lib/customTests/ask/'], ['from "./', 'from "@/lib/customTests/']],
  handoff: [['from "../', 'from "@/lib/customTests/'], ['from "./', 'from "@/lib/customTests/ask/']],
};
function mutated(key) {
  let text = readFileSync(resolve(ROOT, FILES[key]), "utf8");
  for (const m of MUTATIONS) {
    if (m.file !== key) continue;
    if (!text.includes(m.find)) throw new Error(`CT_MUTATE: "${m.find}" is not in ${FILES[key]}`);
    text = text.split(m.find).join(m.replace);
  }
  for (const [a, b] of REL[key] ?? []) text = text.split(a).join(b);
  return text;
}
const touches = (key) => MUTATIONS.some((m) => m.file === key);
// The page, quick.ts and handoff.ts are reached through their "@/" specifiers, so a
// mutated copy stands in for the one module every importer (and the test) sees.
const STUBS = {
  ...(touches("builder") ? { [PAGE_SPEC]: mutated("builder") } : {}),
  // The provider is imported as "@/…" by the page and as "./BuilderProvider" by the
  // steps: both must reach ONE module, or the steps would read another context.
  ...(touches("provider") ? { [PROVIDER_SPEC]: mutated("provider"), "./BuilderProvider": `export * from "${PROVIDER_SPEC}";` } : {}),
  ...(touches("quick") ? { [QUICK_SPEC]: mutated("quick") } : {}),
  // quick.ts imports it as "./ask/handoff".
  ...(touches("handoff") ? { [HANDOFF_SPEC]: mutated("handoff"), "./ask/handoff": `export * from "${HANDOFF_SPEC}";` } : {}),
};

let bundle = null;
try {
  bundle = await bundleScreens({
    name: CHILD ? `ask-handoff-${process.pid}` : "ask-handoff",
    entries: {
      Builder: { code: `import Page from "${PAGE_SPEC}"; export default Page;` },
      // (review) The same page under React's StrictMode: effects run twice on mount. The
      // bank is already in the cache (as when the hub opened the window), so the boot
      // effect's first run is a mount run, and StrictMode runs it twice.
      BuilderStrict: {
        code: `import { StrictMode } from "react"; import { useQueryClient } from "@tanstack/react-query";
          import { ctKeys } from "@/hooks/use-custom-tests"; import Page from "${PAGE_SPEC}";
          export default function BuilderStrict() {
            const qc = useQueryClient();
            if (globalThis.__ctBankSeed && !qc.getQueryData(ctKeys.bank())) qc.setQueryData(ctKeys.bank(), globalThis.__ctBankSeed);
            return <StrictMode><Page /></StrictMode>;
          }`,
      },
      // What the window does on "See your test" (contract 9.3): the spec is written
      // by the test; this button navigates with replace.
      Hub: {
        code: `
          import { useLocation, useNavigate } from "react-router-dom";
          import { ctRoutes } from "@/lib/customTests/routes";
          export default function Hub() {
            const navigate = useNavigate();
            const open = new URLSearchParams(useLocation().search).get("ask") === "1";
            return (
              <div data-fake-hub="">
                <p>The hub</p>
                {open && (
                  <button type="button" onClick={() => navigate(ctRoutes.builder({ step: "setup", ask: true }), { replace: true })}>
                    See your test
                  </button>
                )}
              </div>
            );
          }`,
      },
      Handoff: { code: `import * as M from "${HANDOFF_SPEC}"; export default M;` },
      Quick: { code: `import * as M from "${QUICK_SPEC}"; export default M;` },
      Copy: "src/lib/customTests/ask/copy.ts#*",
      Types: "src/lib/customTests/ask/types.ts#*",
      Tree: "src/lib/customTests/tree.ts#*",
      Draft: "src/lib/customTests/draft.ts#*",
    },
    stubs: STUBS,
  });
} catch (e) {
  console.log(`\n  ❌ the builder did not bundle: ${e?.message ?? e}`);
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log("\n  ⏭  SKIP — ct-ask-handoff needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)");
  process.exit(0);
}
const { Handoff, Quick, Copy, Types, Tree, Draft } = bundle.entries;

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
let ui = null;
async function step(name, fn, ms = 60000) {
  if (ONLY && !name.includes(ONLY)) return;
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => (timer = setTimeout(() => rej(new Error(`step still running after ${ms / 1000} s`)), ms)))]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    if (ui) console.log(`     at ${ui.location()}`);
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
/** Screen waits get room: other suites run on this machine at the same time. */
const WAIT = 15000;

// ─── The world's numbers and rows, read from the real tree ──────────────────
const MTS = world.ids.categories.mts;
const CGL = world.ids.categories.cgl;
const A = world.supabase("studentA");
const mtsTree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
const index = Tree.buildTreeIndex(mtsTree);
const rowNamed = (name, level) => {
  const row = [...index.rows.values()].find((r) => r.name === name && (!level || r.level === level));
  if (!row) throw new Error(`no row ${name} in the SSC MTS tree`);
  return row;
};
const PERCENTAGE = rowNamed("Percentage", 4);
const ANALOGY = rowNamed("Analogy", 4);
const REASONING = rowNamed("Reasoning Ability and Problem Solving", 2);
const GA = rowNamed("General Awareness", 2);
const ref = (row) => ({ mkey: row.mkey, name: row.name });
const GONE = { mkey: "gone-subject/gone-chapter", name: "Old Topic" };
const sorted = (a) => [...a].sort();

const { ASK_SPEC_STORAGE_KEY, ASK_QUICK, ASK_QUICK_AI } = Types;
const SETUP = "/custom-tests/new?step=setup";
const ASK_URL = "/custom-tests/new?step=setup&ask=1";
const REPLACED = "Started a new test. Your earlier choices were replaced.";

/** A hand-off spec in the window's shape (contract 9.3), overridden. */
const specOf = (over = {}) => ({
  v: 1,
  categories: [MTS],
  language: "en",
  rows: [],
  except: [],
  filters: { paper_types: [], years: [], papers: [], answer_types: [], history: "any" },
  n: 10,
  time: { kind: "suggested" },
  mode: "exam",
  split: [],
  lines: [Copy.handoffMade, Copy.handoffExamMode],
  ai: false,
  ...over,
});

/** A draft saved on the phone today, as the provider saves it. */
function savedDraft(over = {}) {
  const draft = { ...Draft.newDraft(Draft.makeClientToken(), { categories: [MTS], language: "en" }), ...over };
  let raw = null;
  Draft.saveDraft({ setItem: (_k, v) => (raw = v), getItem: () => null, removeItem: () => {} }, draft);
  return { draft, raw };
}
const ticked = (...rows) => {
  let sel = { nodes: [], nodeInfo: {} };
  for (const r of rows) sel = Tree.toggleRow(index, r.mkey, sel.nodes, sel.nodeInfo);
  return sel;
};

// ─── Page helpers ───────────────────────────────────────────────────────────
function mount(url, { saved = null, spec, width = 360, page = "Builder" } = {}) {
  ui?.unmount();
  A.calls.length = 0;
  ui = mountScreen(bundle, {
    supabase: A,
    url,
    routes: { "/custom-tests/new": page, "/custom-tests": "Hub" },
    storage: saved ? { "ct-draft-v1": saved.raw } : {},
    width,
  });
  // mountScreen empties sessionStorage; the page reads the spec only once the bank is in.
  if (spec !== undefined) {
    if (typeof spec === "string") ui.window.sessionStorage.setItem(ASK_SPEC_STORAGE_KEY, spec);
    else assert(Handoff.writeHandoff(ui.window.sessionStorage, spec), "writeHandoff stored the spec");
  }
  return ui;
}
const specLeft = () => ui.window.sessionStorage.getItem(ASK_SPEC_STORAGE_KEY);
const stored = () => {
  const raw = ui.window.localStorage.getItem("ct-draft-v1");
  return raw ? JSON.parse(raw).draft : null;
};
const heading = () => ui.document.querySelector("[data-step-heading]")?.textContent ?? "";
const block = (name) => ui.document.querySelector(`[data-block="${name}"]`);
/** The Topics card's words, no-break spaces read as spaces (display only). */
const NBSP = String.fromCharCode(160);
const topicsText = () => (block("topics")?.textContent ?? "").split(NBSP).join(" ");
const primary = () => ui.document.querySelector('[data-testid="bar-primary"]');
const primaryText = () => (primary()?.textContent ?? "").split(NBSP).join(" ").trim();
const toastUndo = () =>
  [...ui.document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Undo" && (b.closest("li")?.textContent ?? "").includes(REPLACED));
const treeScopes = () => A.calls.filter((c) => c.name === "custom_test_tree").map((c) => c.args?.p_scope);
const UNFILTERED = { nodes: null, paper_types: null, years: null, papers: null, answer_types: null, history: "any" };
const one = async (text, params) => (await world.sql(text, params))[0];

/** Your test, settled: the URL, the heading, and the draft saved with what the page shows. */
async function onYourTest(label, want = () => true) {
  await ui.waitFor(() => ui.location() === SETUP && heading() === "Your test is ready", { label: `${label}: Your test (is ${ui.location()})`, timeout: WAIT });
  // The provider saves 300 ms after a change.
  await ui.waitFor(() => stored() && want(stored()), { label: `${label}: the draft saved (${JSON.stringify(stored())?.slice(0, 300)})`, timeout: WAIT });
  return stored();
}
async function startAndRead(label) {
  const button = await ui.waitFor(() => (primaryText() === "Start test" && !primary().disabled ? primary() : null), { label: `${label}: Start test (is "${primaryText()}")`, timeout: WAIT });
  ui.click(button);
  const m = await ui.waitFor(() => /^\/custom-tests\/([0-9a-f-]{36})\/attempt\/([0-9a-f-]{36})$/.exec(ui.location()), { label: `${label}: the runner`, timeout: WAIT });
  return one("select * from public.custom_tests where id = $1", [m[1]]);
}
/** The fields of a draft the student chose (what "untouched" compares). */
const choices = (d) => d && { categories: d.categories, nodes: sorted(d.nodes), filters: d.filters, n: d.n, nTouched: d.nTouched, time: d.time, mode: d.mode, quick: d.quick, clientToken: d.clientToken };
/**
 * Where the builder itself lands for ?step=setup WITHOUT ask=1 with this saved
 * draft, and what the draft is once it has settled there (the provider's own
 * re-check may change a count): what "no spec" must equal exactly.
 */
async function baseline(saved) {
  mount(SETUP, { saved });
  await ui.waitFor(() => heading() && ui.location() !== SETUP + "&ask=1", { label: "the plain builder settled", timeout: WAIT });
  await ui.sleep(700);
  return { at: ui.location(), heading: heading(), draft: choices(stored()) };
}
/** A "no spec" landing: the same place and the same draft as the baseline, and the notice. */
async function landsLikeBaseline(label, base) {
  await ui.waitFor(() => ui.location() === base.at && heading() === base.heading && ui.text().includes(Copy.handoffNoSpec), {
    label: `${label}: ${base.at} with the notice (is ${ui.location()})`,
    timeout: WAIT,
  });
  await ui.sleep(700);
  eq(choices(stored()), base.draft, `${label}: the saved draft is exactly what the builder makes of it without ask=1`);
  assert(!ui.text().includes(REPLACED), `${label}: nothing was replaced`);
}

console.log("\nct-ask-handoff.test.mjs\n");

// ─── [1] ────────────────────────────────────────────────────────────────────
await step("[1] a spec lands on Your test with its lines, number, own time, mode and topics; spec and ask=1 gone together; Start → recipe.quick 'ask-ai'", async () => {
  const held = PERCENTAGE.n + ANALOGY.n;
  assert(held >= 2, `Percentage + Analogy hold ${held}`);
  const n = Math.min(6, held);
  mount(ASK_URL, { spec: specOf({ rows: [ref(PERCENTAGE), ref(ANALOGY)], n, time: { kind: "own", minutes: 15 }, mode: "practice", lines: [Copy.handoffMade], ai: true }) });
  const d = await onYourTest("[1]", (x) => x.quick === ASK_QUICK_AI);
  eq(d.categories, [MTS], "the exam");
  eq(d.language, "en", "the language");
  eq(sorted(d.nodes), sorted([...PERCENTAGE.ids, ...ANALOGY.ids]), "the two topics, ticked as addRow ticks them");
  eq([d.n, d.nTouched], [n, true], "the number, as typed");
  eq(d.time, { kind: "own", minutes: 15, forN: n }, "the own time, for that number");
  eq(d.mode, "practice", "the mode");
  // What the page shows.
  const page = ui.text();
  assert(page.includes(Copy.handoffMade), "the hand-off's line on Your test");
  assert(!page.includes(Copy.handoffExamMode), "no 'Exam mode' line: the mode was said");
  assert(!page.includes(Copy.handoffNoSpec), "no 'did not come through'");
  assert(!page.includes(REPLACED), "no 'replaced' toast on a fresh phone");
  assert(/Percentage/.test(topicsText()) && /Analogy/.test(topicsText()), `the Topics card names both: ${block("topics")?.textContent}`);
  eq(ui.getByRole("spinbutton", { name: "How many questions" }).value, String(n), "the number field");
  // Spec and ask=1 left together.
  eq(specLeft(), null, "the spec is removed");
  eq(ui.location(), SETUP, "ask=1 is gone");
  // The tree the boot read: the exam, no filters, no nodes.
  const first = treeScopes()[0];
  eq({ ...first, categories: undefined, language: undefined }, { ...UNFILTERED, categories: undefined, language: undefined }, "the boot's tree read has no filters and no nodes");
  eq([first.categories, first.language], [[MTS], "en"], "for the spec's exam and language");
  // Start: the test remembers it came from the window, with the AI's help.
  const test = await startAndRead("[1]");
  eq(test.recipe.quick, ASK_QUICK_AI, "recipe.quick");
  eq([test.question_count, test.mode, test.timing, test.total_seconds], [n, "practice", "total", 900], "the test as handed over");
  eq(sorted(test.recipe.scope.nodes), sorted(d.nodes), "the test's topics are the draft's");
});

// ─── [2] ────────────────────────────────────────────────────────────────────
await step("[2] over a saved draft with picks: the 'replaced' toast; its Undo brings the earlier draft back and takes the hand-off's lines away", async () => {
  const saved = savedDraft(ticked(GA));
  mount(ASK_URL, { saved, spec: specOf({ rows: [ref(REASONING)], n: 8 }) });
  const d = await onYourTest("[2]", (x) => x.quick === ASK_QUICK);
  eq(sorted(d.nodes), sorted(REASONING.ids), "the hand-off's topics");
  eq([d.n, d.time.kind, d.mode], [8, "suggested", "exam"], "its number, the suggested time, exam mode");
  await ui.waitFor(() => ui.text().includes(Copy.handoffMade) && ui.text().includes(Copy.handoffExamMode), { label: "both hand-off lines", timeout: WAIT });
  const undo = await ui.waitFor(() => toastUndo(), { label: "the 'replaced' toast with Undo", timeout: WAIT });
  ui.click(undo);
  await ui.waitFor(() => stored() && !stored().quick && sorted(stored().nodes).join() === sorted(saved.draft.nodes).join(), { label: `the earlier draft back (${JSON.stringify(choices(stored()))})`, timeout: WAIT });
  // Undo keeps the token of the draft on screen (draft.ts "undo"): everything else is the earlier draft's.
  const back = choices(stored());
  eq({ ...back, clientToken: null }, { ...choices(saved.draft), clientToken: null }, "exactly the earlier draft");
  eq(back.clientToken, d.clientToken, "with the token of the draft it replaced on screen (the reducer's own rule)");
  await ui.waitFor(() => !ui.text().includes(Copy.handoffMade) && !ui.text().includes(Copy.handoffExamMode), { label: `the hand-off's lines gone (page: ${ui.text().slice(0, 300)})`, timeout: WAIT });
  eq(ui.location(), SETUP, "still on Your test");
  assert(/General Awareness/.test(topicsText()), `the Topics card is the earlier one: ${block("topics")?.textContent}`);
});

// ─── [3] ────────────────────────────────────────────────────────────────────
await step("[3] quick 'ask' stays on the draft while it is edited: a new number, then Start → recipe.quick 'ask'", async () => {
  mount(ASK_URL, { spec: specOf({ rows: [ref(REASONING)], n: 8 }) });
  await onYourTest("[3]", (x) => x.quick === ASK_QUICK && x.n === 8);
  const field = ui.getByRole("spinbutton", { name: "How many questions" });
  field.focus();
  ui.type(field, "5");
  field.blur();
  const d = await ui.waitFor(() => (stored()?.n === 5 ? stored() : null), { label: `the number edited (${stored()?.n})`, timeout: WAIT });
  eq(d.quick, ASK_QUICK, "quick is still 'ask' after an edit");
  const test = await startAndRead("[3]");
  eq([test.recipe.quick, test.question_count], [ASK_QUICK, 5], "the test: begun from the window, 5 questions");
});

// ─── [4] ────────────────────────────────────────────────────────────────────
await step("[4] a topic the library no longer has is dropped with its line; the spec's filter is on the draft, not on the boot's read; 'no timer'; every row gone → the notice", async () => {
  mount(ASK_URL, { spec: specOf({ rows: [ref(PERCENTAGE), GONE], n: 3, time: { kind: "none" }, filters: { paper_types: [], years: [2024], papers: [], answer_types: [], history: "any" } }) });
  const d = await onYourTest("[4]", (x) => x.quick === ASK_QUICK);
  eq(sorted(d.nodes), sorted(PERCENTAGE.ids), "only the topic that exists");
  eq(d.filters.years, [2024], "the spec's year filter");
  eq(d.time.kind, "none", "no timer");
  const gone = Copy.handoffTopicsGoneNamed(["Old Topic"]);
  eq(gone, "Some topics in this test no longer exist: Old Topic.", "the named line");
  await ui.waitFor(() => ui.text().includes(gone), { label: "the 'no longer exist' line on Your test", timeout: WAIT });
  assert(ui.text().includes(Copy.handoffMade), "with the hand-off's own lines");
  const first = treeScopes()[0];
  eq([first.years, first.nodes, first.paper_types, first.answer_types, first.history], [null, null, null, null, "any"], "the boot read the tree with no filters");

  // Every row gone: nothing to hand over — the notice, the address without ask=1, the spec removed.
  const saved = savedDraft(ticked(GA));
  const base = await baseline(saved);
  eq(base.at, SETUP, "the plain builder keeps this draft on Your test");
  mount(ASK_URL, { saved, spec: specOf({ rows: [GONE] }) });
  await landsLikeBaseline("every row gone", base);
  eq(specLeft(), null, "the spec is removed with ask=1");
});

// ─── [5] ────────────────────────────────────────────────────────────────────
await step("[5] a failed tree read keeps the spec and ask=1; Try again fills Your test and then removes both", async () => {
  const spec = specOf({ rows: [ref(ANALOGY)], n: 4, ai: true });
  A.failNext("custom_test_tree", undefined, 1);
  mount(ASK_URL, { spec });
  const retry = await ui.waitFor(() => [...ui.document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Try again"), { label: "the failure's Try again", timeout: WAIT });
  // While it waits: a fresh phone with several exams moves to the exam step — keeping ask=1 and the spec.
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=exam&ask=1", { label: `the exam step, ask=1 kept (is ${ui.location()})`, timeout: WAIT });
  assert(specLeft(), "the spec is still there");
  eq(Handoff.readHandoff(ui.window.sessionStorage), spec, "and still reads as the spec");
  assert(!stored() || !stored().quick, "nothing was drafted from it");
  ui.click(retry);
  const d = await onYourTest("[5]", (x) => x.quick === ASK_QUICK_AI);
  eq([sorted(d.nodes), d.n], [sorted(ANALOGY.ids), 4], "Your test is filled");
  assert(!ui.text().includes("Something went wrong"), "the failure line is gone");
  eq(specLeft(), null, "the spec is removed after the success");
  eq(ui.location(), SETUP, "and ask=1 with it");
});

// ─── [6] ────────────────────────────────────────────────────────────────────
await step("[6] a failed tree read, then a reload: the spec is found again and Your test is filled", async () => {
  const spec = specOf({ rows: [ref(PERCENTAGE)], n: 2, mode: "practice", lines: [Copy.handoffMade] });
  A.failNext("custom_test_tree", undefined, 1);
  mount(ASK_URL, { spec });
  await ui.waitFor(() => ui.text().includes("Something went wrong"), { label: "the failure", timeout: WAIT });
  await ui.waitFor(() => ui.location() === "/custom-tests/new?step=exam&ask=1", { label: `ask=1 kept (is ${ui.location()})`, timeout: WAIT });
  const url = ui.location();
  const raw = specLeft();
  assert(raw, "the spec survives the failure");
  // A reload: the same address; the browser keeps sessionStorage across it (mountScreen empties it, so put it back).
  mount(url, { spec: raw });
  const d = await onYourTest("[6]", (x) => x.quick === ASK_QUICK);
  eq([sorted(d.nodes), d.n, d.mode], [sorted(PERCENTAGE.ids), 2, "practice"], "Your test is filled after the reload");
  assert(ui.text().includes(Copy.handoffMade), "with its line");
  eq(specLeft(), null, "the spec is removed");
});

// ─── [7] ────────────────────────────────────────────────────────────────────
await step("[7] no spec: several exams and no saved draft → the exam step, with the notice", async () => {
  const base = await baseline(null);
  eq(base.at, "/custom-tests/new?step=exam", "the plain builder asks for the exam");
  mount(ASK_URL);
  await landsLikeBaseline("several exams", base);
  eq(heading(), "Which exam are you preparing for?", "the exam step");
  assert(!stored() || Draft.isPristine(stored()), "nothing drafted");
  eq(treeScopes().length, 0, "no tree read for a spec that is not there");
});

await step("[7] no spec: one exam and no saved draft → Your test with the whole exam, with the notice", async () => {
  await world.unpublish("cgl");
  await world.unpublish("bank");
  try {
    const base = await baseline(null);
    eq(base.at, SETUP, "the plain builder opens Your test on the only exam");
    mount(ASK_URL);
    await ui.waitFor(() => topicsText().includes("Everything in SSC MTS"), { label: `the whole exam (is ${ui.location()})`, timeout: WAIT });
    // A fresh draft's token is new on each visit: compare the rest.
    await ui.waitFor(() => ui.location() === base.at && ui.text().includes(Copy.handoffNoSpec), { label: "Your test with the notice", timeout: WAIT });
    await ui.sleep(700);
    eq({ ...choices(stored()), clientToken: null }, { ...base.draft, clientToken: null }, "the builder's own fresh draft of the whole exam");
    assert(!stored()?.quick, "not a hand-off");
  } finally {
    await world.publish("cgl");
    await world.publish("bank");
  }
});

await step("[7] no spec: a saved draft with nothing to draw → Topics, with the notice; the draft untouched", async () => {
  // A year no paper has: the picks match nothing.
  const saved = savedDraft({ ...ticked(GA), filters: { paper_types: [], years: [2019], papers: [], answer_types: [], history: "any" } });
  const base = await baseline(saved);
  eq(base.at, "/custom-tests/new?step=choose", "the plain builder sends it to Topics");
  mount(ASK_URL, { saved });
  await landsLikeBaseline("nothing to draw", base);
  eq([base.draft.nodes, base.draft.filters], [sorted(saved.draft.nodes), saved.draft.filters], "its picks and filter kept");
});

await step("[7] no spec: a saved draft with questions → Your test with that draft, with the notice; the draft untouched", async () => {
  const saved = savedDraft({ ...ticked(GA), n: 7, nTouched: true, mode: "practice" });
  const base = await baseline(saved);
  eq(base.at, SETUP, "the plain builder keeps it on Your test");
  eq(base.draft, choices(saved.draft), "and changes nothing in it");
  mount(ASK_URL, { saved });
  await landsLikeBaseline("a draft with questions", base);
  assert(/General Awareness/.test(topicsText()), "the saved picks");
});

// ─── [8] ────────────────────────────────────────────────────────────────────
await step("[8] unusable specs — v 2, not JSON, an exam the library no longer has: the notice, the saved draft untouched, spec and ask=1 gone", async () => {
  await world.unpublish("cgl");
  try {
    const cases = [
      ["v 2", JSON.stringify({ ...specOf({ rows: [ref(PERCENTAGE)] }), v: 2 })],
      ["not JSON", "{ this is not json"],
      ["an exam the library no longer has", specOf({ categories: [CGL], rows: [] })],
    ];
    const saved = savedDraft({ ...ticked(GA), n: 6, nTouched: true });
    const base = await baseline(saved);
    eq([base.at, base.draft], [SETUP, choices(saved.draft)], "the plain builder keeps the saved draft as it is, on Your test");
    for (const [label, spec] of cases) {
      mount(ASK_URL, { saved, spec });
      await landsLikeBaseline(label, base);
      eq(specLeft(), null, `${label}: the spec is removed with ask=1`);
      eq(treeScopes().filter((s) => s?.categories?.includes(CGL)).length, 0, `${label}: no tree read for an exam that is gone`);
    }
  } finally {
    await world.publish("cgl");
  }
});

// ─── [9] ────────────────────────────────────────────────────────────────────
await step("[9] Back from Your test after a hand-off returns to the hub, not to a window; Forward is Your test without ask=1", async () => {
  mount("/custom-tests");
  await ui.waitFor(() => ui.document.querySelector("[data-fake-hub]"), { label: "the hub", timeout: WAIT });
  ui.navigate("/custom-tests?ask=1"); // the window opens: a pushed entry
  const see = await ui.waitFor(() => ui.queryByRole("button", { name: "See your test" }), { label: "the window's See your test", timeout: WAIT });
  assert(Handoff.writeHandoff(ui.window.sessionStorage, specOf({ rows: [ref(REASONING)], n: 9 })), "the window writes the spec");
  ui.click(see);
  await onYourTest("[9]", (x) => x.quick === ASK_QUICK && x.n === 9);
  ui.navigate(-1);
  await ui.waitFor(() => ui.location() === "/custom-tests", { label: `Back lands on the hub (is ${ui.location()})`, timeout: WAIT });
  assert(!ui.queryByRole("button", { name: "See your test" }), "no window over it");
  ui.navigate(1);
  await ui.waitFor(() => ui.location() === SETUP, { label: `Forward is Your test, without ask=1 (is ${ui.location()})`, timeout: WAIT });
  await ui.waitFor(() => heading() === "Your test is ready", { label: "Your test again", timeout: WAIT });
  assert(!ui.text().includes(Copy.handoffNoSpec), "and the hand-off is not run again");
});

// ─── (review) A hostile second pass ─────────────────────────────────────────
// Cases the first pass did not try: the student's saved draft, the spec and the
// toast's Undo under every path found; specs written by hand in the console.
const BANK = await world.call("studentA", "custom_test_bank", undefined);
const MAX_Q = BANK.limits.max_questions;
const count = (text, part) => text.split(part).length - 1;
const buttonNamed = (name, within) => [...(within ?? ui.document).querySelectorAll("button")].find((b) => b.textContent.trim() === name);
/** A Storage-like slice holding one raw spec (what readHandoff reads). */
const holding = (raw) => ({ getItem: (k) => (k === ASK_SPEC_STORAGE_KEY ? raw : null), setItem: () => {}, removeItem: () => {} });

await step("[R1] (review) ?ask=1 with no step, or another step, lands where ?step=setup lands: no spec → Your test, the saved draft and the notice; a spec → Your test, filled", async () => {
  const saved = savedDraft({ ...ticked(GA), n: 7, nTouched: true });
  const base = await baseline(saved);
  eq(base.at, SETUP, "the plain builder keeps this draft on Your test");
  for (const url of ["/custom-tests/new?ask=1", "/custom-tests/new?step=exam&ask=1", "/custom-tests/new?step=questions&ask=1"]) {
    mount(url, { saved });
    await landsLikeBaseline(`no spec at ${url}`, base);
  }
  mount("/custom-tests/new?step=exam&ask=1", { saved, spec: specOf({ rows: [ref(ANALOGY)], n: 3 }) });
  const d = await onYourTest("a spec at step=exam", (x) => x.quick === ASK_QUICK);
  eq([sorted(d.nodes), d.n], [sorted(ANALOGY.ids), 3], "Your test is the hand-off's");
  eq(specLeft(), null, "the spec is removed");
});

await step("[R2] (review) the 'replaced' toast's Undo: after a typed number it still brings the whole earlier draft back; after Start over the toast goes, and its Undo never undoes Start over", async () => {
  const saved = savedDraft({ ...ticked(GA), n: 6, nTouched: true });
  // (a) A number is not an undoable change: the replace is still the last change.
  mount(ASK_URL, { saved, spec: specOf({ rows: [ref(REASONING)], n: 8 }) });
  await ui.waitFor(() => toastUndo() && heading() === "Your test is ready" && ui.text().includes(Copy.handoffMade), { label: "Your test with the toast", timeout: WAIT });
  const field = ui.getByRole("spinbutton", { name: "How many questions" });
  field.focus();
  ui.type(field, "5");
  field.blur();
  const undo = toastUndo();
  assert(undo, "the toast is still up (else this check would mean nothing)");
  ui.click(undo);
  await ui.waitFor(() => stored() && !stored().quick && sorted(stored().nodes).join() === sorted(saved.draft.nodes).join() && stored().n === 6, { label: `the earlier draft back, its own number (${JSON.stringify(choices(stored()))})`, timeout: WAIT });
  await ui.waitFor(() => !ui.text().includes(Copy.handoffMade), { label: "the hand-off's lines gone", timeout: WAIT });

  // (b) Start over is an undoable change of its own: the toast's Undo would undo IT, not the replace.
  mount(ASK_URL, { saved, spec: specOf({ rows: [ref(REASONING)], n: 8 }) });
  await ui.waitFor(() => toastUndo() && heading() === "Your test is ready", { label: "Your test with the toast", timeout: WAIT });
  const foot = await ui.waitFor(() => [...ui.document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Start over" && !b.closest('[role="alertdialog"]')), { label: "Start over at the foot", timeout: WAIT });
  ui.click(foot);
  const confirm = await ui.waitFor(() => {
    const dialog = ui.document.querySelector('[role="alertdialog"]');
    return dialog && buttonNamed("Start over", dialog);
  }, { label: "the Start over dialog", timeout: WAIT });
  assert(toastUndo(), "the toast is still up when Start over is confirmed");
  ui.click(confirm);
  const late = toastUndo();
  if (late) ui.click(late); // a tap on it while it goes
  await ui.sleep(700);
  const d = stored();
  assert(!d || (d.nodes.length === 0 && !d.quick), `Start over stands: ${JSON.stringify(choices(d))}`);
  assert(ui.text().includes("Started a new test") && buttonNamed("Undo"), "Start over's own stub, with its Undo, is still there");
  await ui.waitFor(() => !toastUndo(), { label: "the toast went with the replace", timeout: 3000 });
});

await step("[R3] (review) under StrictMode (effects run twice on mount) the spec is applied once: each line once, the spec removed, Undo brings the earlier draft back and takes the lines away", async () => {
  const saved = savedDraft(ticked(GA));
  globalThis.__ctBankSeed = BANK; // read by BuilderStrict only
  mount(ASK_URL, { saved, spec: specOf({ rows: [ref(REASONING)], n: 8 }), page: "BuilderStrict" });
  await onYourTest("[R3]", (x) => x.quick === ASK_QUICK && x.n === 8);
  await ui.waitFor(() => ui.text().includes(Copy.handoffMade), { label: "the hand-off's lines", timeout: WAIT });
  await ui.sleep(700);
  eq([count(ui.text(), Copy.handoffMade), count(ui.text(), Copy.handoffExamMode)], [1, 1], "each hand-off line exactly once");
  eq(specLeft(), null, "the spec is removed");
  eq(ui.location(), SETUP, "ask=1 is gone");
  const undo = await ui.waitFor(() => toastUndo(), { label: "the toast", timeout: WAIT });
  ui.click(undo);
  await ui.waitFor(() => stored() && !stored().quick && sorted(stored().nodes).join() === sorted(saved.draft.nodes).join(), { label: "the earlier draft back", timeout: WAIT });
  await ui.waitFor(() => count(ui.text(), Copy.handoffMade) === 0 && count(ui.text(), Copy.handoffExamMode) === 0, { label: "no hand-off line left", timeout: WAIT });
  delete globalThis.__ctBankSeed;
});

await step("[R4] (review) a spec for another exam replaces this exam's saved draft (toast; Undo brings this exam's draft back exactly); a language the exam does not have → the notice, no tree read, the draft untouched", async () => {
  const saved = savedDraft({ ...ticked(GA), n: 6, nTouched: true });
  mount(ASK_URL, { saved, spec: specOf({ categories: [CGL], rows: [], n: 5 }) });
  const d = await onYourTest("[R4] another exam", (x) => x.quick === ASK_QUICK && x.categories[0] === CGL);
  eq([d.categories, d.nodes, d.n], [[CGL], [], 5], "the other exam, whole, 5 questions");
  // (The provider read the saved draft's tree first.)
  assert(treeScopes().some((s) => JSON.stringify(s?.categories) === JSON.stringify([CGL]) && s.nodes === null && s.years === null), "the boot read that exam's tree, unfiltered");
  const undo = await ui.waitFor(() => toastUndo(), { label: "the toast", timeout: WAIT });
  ui.click(undo);
  await ui.waitFor(() => stored()?.categories?.[0] === MTS && !stored().quick, { label: "this exam's draft back", timeout: WAIT });
  await ui.sleep(700);
  eq({ ...choices(stored()), clientToken: null }, { ...choices(saved.draft), clientToken: null }, "exactly the earlier draft");

  const base = await baseline(saved);
  mount(ASK_URL, { saved, spec: specOf({ language: "zz", rows: [ref(PERCENTAGE)] }) });
  await landsLikeBaseline("a language the exam does not have", base);
  eq(treeScopes().filter((s) => s?.language === "zz").length, 0, "no tree read for it");
  eq(specLeft(), null, "the spec is removed with ask=1");
});

await step("[R5] (review) specs written by hand: a number past the limit, an exam twice, a flood of lines, a lost topic twice, a split past the limit, prototype keys, wrong types; a refused write leaves no older spec", async () => {
  const input = { bank: BANK, tree: mtsTree, token: "tok" };
  const base = specOf({ rows: [ref(PERCENTAGE)], lines: [] });
  // A number past the limit: Your test shows the limit, so an own time is for the limit (the builder clamps n itself).
  let r = Quick.askDraft({ ...base, rows: [], n: 100000, time: { kind: "own", minutes: 30 } }, input);
  eq(r.draft.time, { kind: "own", minutes: 30, forN: MAX_Q }, "forN is the limit");
  eq(Quick.askDraft({ ...base, rows: [], n: 7, time: { kind: "own", minutes: 30 } }, input).draft.time.forN, 7, "a number under the limit: forN is that number");
  // An exam named twice is one exam (in the draft and as read).
  r = Quick.askDraft({ ...base, categories: [MTS, MTS] }, input);
  eq(r.draft.categories, [MTS], "askDraft: one exam");
  eq(Handoff.readHandoff(holding(JSON.stringify({ ...base, categories: [MTS, MTS] })))?.categories, [MTS], "readHandoff: one exam");
  // A flood of lines: a few, each once, none empty or huge.
  const flood = [Copy.handoffMade, Copy.handoffMade, "x".repeat(5000), "  ", ...Array.from({ length: 200 }, (_, i) => `line ${i}`)];
  r = Quick.askDraft({ ...base, lines: flood }, input);
  assert(r.messages.length <= 4 && r.messages[0] === Copy.handoffMade, `a few lines, the first kept: ${JSON.stringify(r.messages).slice(0, 200)}`);
  eq(count(r.messages.join("\n"), Copy.handoffMade), 1, "a line once");
  assert(r.messages.every((m) => m.trim() && m.length <= 300), "none empty, none huge");
  eq(Quick.askDraft({ ...base, lines: [Copy.handoffMade, Copy.handoffExamMode] }, input).messages, [Copy.handoffMade, Copy.handoffExamMode], "the window's own lines pass as they are");
  // A lost topic asked for twice is named once; the same lost topic twice and nothing else is still nothing left.
  r = Quick.askDraft({ ...base, rows: [ref(PERCENTAGE), GONE, GONE] }, input);
  eq([r.messages, sorted(r.draft.nodes)], [[Copy.handoffTopicsGoneNamed(["Old Topic"])], sorted(PERCENTAGE.ids)], "one lost topic named once, the topic that exists kept");
  eq(Quick.askDraft({ ...base, rows: [GONE, GONE] }, input), null, "two copies of one lost topic: nothing left → null");
  // A split past the limit: not applied (it would make a test bigger than one may be).
  const split = index.subjects.map((s) => ({ row: { mkey: s, name: index.rows.get(s).name }, questions: 3 }));
  const whole = { ...base, rows: [], n: 3 * split.length, split };
  assert(split.length >= 2 && Quick.askDraft(whole, input).draft.sections, "control: this split is applied under the real limit");
  const small = { ...BANK, limits: { ...BANK.limits, max_questions: 5 } };
  r = Quick.askDraft(whole, { ...input, bank: small });
  eq(r.draft.sections, null, `a split of ${3 * split.length} under a limit of 5: no sections`);
  // Prototype keys: nothing polluted, nothing odd read.
  const proto = `{"__proto__":{"polluted":1},"v":1,"categories":["${MTS}"],"language":"en","rows":[{"mkey":"__proto__","name":"x","__proto__":{"polluted":2}}],"except":[],"filters":{"__proto__":{"polluted":3},"paper_types":[],"years":[],"papers":[],"answer_types":[],"history":"any"},"n":5,"time":{"kind":"suggested"},"mode":"exam","split":[],"lines":[],"ai":false}`;
  const p = Handoff.readHandoff(holding(proto));
  eq(({}).polluted, undefined, "Object.prototype untouched");
  assert(p && Object.getPrototypeOf(p) === Object.prototype && !("polluted" in p) && !("polluted" in p.filters) && !("polluted" in p.rows[0]), "a plain spec read");
  eq(Quick.askDraft(p, input), null, "a row named __proto__ is no row: nothing left → null");
  for (const key of ["__proto__", "constructor", "toString"]) eq(Quick.askDraft({ ...base, categories: [key] }, input), null, `an exam "${key}" → null`);
  // Wrong types: each reads as no spec.
  const wrong = [
    ["n as text", { n: "10" }], ["n 0", { n: 0 }], ["n 1.5", { n: 1.5 }], ["own time 0", { time: { kind: "own", minutes: 0 } }],
    ["a time kind not known", { time: { kind: "later" } }], ["mode Exam", { mode: "Exam" }], ["ai as text", { ai: "yes" }],
    ["rows as text", { rows: "Percentage" }], ["a row without a key", { rows: [{ mkey: 5, name: "x" }] }], ["a line not text", { lines: [1] }],
    ["no exam", { categories: [] }], ["a history not known", { filters: { ...base.filters, history: "never" } }],
    ["a year out of range", { filters: { ...base.filters, years: [1800] } }], ["a split part of 0", { split: [{ row: ref(GA), questions: 0 }] }],
    ["an array", null],
  ];
  for (const [label, over] of wrong) {
    const raw = over === null ? JSON.stringify([base]) : JSON.stringify({ ...base, ...over });
    eq(Handoff.readHandoff(holding(raw)), null, `${label} → no spec`);
  }
  // A write the storage refuses: an older spec (a failed hand-off never tried again) must not stand in for it.
  const box = new Map([[ASK_SPEC_STORAGE_KEY, JSON.stringify(specOf({ rows: [ref(GA)] }))]]);
  const full = { getItem: (k) => box.get(k) ?? null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: (k) => box.delete(k) };
  eq(Handoff.writeHandoff(full, specOf({ rows: [ref(ANALOGY)] })), false, "the write is refused");
  eq(Handoff.readHandoff(full), null, "and the older spec is gone");
});

await step("[R6] (review) a number past the limit, written by hand: Your test shows the limit, and no stray 'Use N min'", async () => {
  mount(ASK_URL, { spec: specOf({ rows: [], n: 100000, time: { kind: "own", minutes: 30 } }) });
  // The builder's own re-check holds n to the limit; the time must already be for it.
  const d = await onYourTest("[R6]", (x) => x.quick === ASK_QUICK && x.n === MAX_Q);
  eq(d.time, { kind: "own", minutes: 30, forN: MAX_Q }, "the draft's own time is for the limit");
  eq(ui.getByRole("spinbutton", { name: "How many questions" }).value, String(MAX_Q), "the number field");
  await ui.sleep(700);
  assert(!/Use \d+ min/.test(ui.text()), `no "Use N min" hint: ${ui.text().match(/.{0,60}Use \d+ min.{0,20}/)?.[0]}`);
});

// ─── [10] The checks bite ───────────────────────────────────────────────────
const MUTANTS = [
  { only: "[2]", why: "replaceDraft does not tie its lines to the replace", file: "provider", find: "notify(extra, change);", replace: "notify(extra);" },
  { only: "[2]", why: "undo reads the last change of the render it was made in", file: "provider", find: "const undone = currentDraft.current.lastChange;", replace: "const undone = draft.lastChange;" },
  { only: "[1]", why: "the spec is not removed with ask=1", file: "builder", find: "if (ask) removeHandoff(sessionStore());", replace: "" },
  { only: "[5]", why: "the step guard drops ask=1 while a failed hand-off waits", file: "builder", find: "ask: ask && bootFailed", replace: "ask: false" },
  { only: "[5]", why: "a failed read removes the spec", file: "builder", find: ".catch(() => setBootFailed(true))", replace: ".catch(() => { removeHandoff(sessionStore()); setBootFailed(true); })" },
  { only: "[7]", why: "no notice when the spec is missing", file: "builder", find: "{askMissed && <Notice tone=\"amber\" text={handoffNoSpec} />}", replace: "" },
  { only: "[8]", why: "an exam the library no longer has is not checked before the read", file: "builder", find: "if (!spec || !known) {", replace: "if (!spec) {" },
  // (review)
  { only: "[R1]", why: "the hand-off lands on the step the address named", file: "builder", find: 'landOn = "setup";', replace: "" },
  {
    only: "[R2]",
    why: "the toast's Undo undoes whatever the last change is, and the toast stays",
    edits: [
      { file: "builder", find: "if (lastChange.current?.label === REPLACE_LABEL) undo();", replace: "undo();" },
      { file: "builder", find: "replacedToast.current.dismiss();", replace: "" },
    ],
  },
  { only: "[R3]", why: "the boot runs once per effect run, not once per round", file: "builder", find: "if (!bank || bootDone.current === bootRound) return;", replace: "if (!bank) return;" },
  { only: "[R5]", why: "an own time is for a number past the limit", file: "quick", find: "forN: Math.min(n, limits.max_questions) };", replace: "forN: n };" },
  { only: "[R6]", why: "an own time is for a number past the limit (on screen)", file: "quick", find: "forN: Math.min(n, limits.max_questions) };", replace: "forN: n };" },
  { only: "[R5]", why: "askDraft keeps every line", file: "quick", find: ".slice(0, ASK_HANDOFF_LINES_MAX)", replace: "" },
  { only: "[R5]", why: "askDraft keeps an exam named twice", file: "quick", find: "const categories = [...new Set(spec.categories)];", replace: "const categories = spec.categories;" },
  { only: "[R5]", why: "a lost topic asked twice is named twice", file: "handoff", find: "if (!missing.includes(r.name)) missing.push(r.name);", replace: "missing.push(r.name);" },
  { only: "[R5]", why: "askDraft applies a split past the limit", file: "quick", find: "total <= limits.max_questions &&", replace: "" },
  { only: "[R5]", why: "a refused write leaves the older spec", file: "handoff", find: "if (safeSet(storage, ASK_SPEC_STORAGE_KEY, JSON.stringify(spec))) return true;", replace: "return safeSet(storage, ASK_SPEC_STORAGE_KEY, JSON.stringify(spec));" },
];
const editsOf = (m) => m.edits ?? [{ file: m.file, find: m.find, replace: m.replace }];

function runChild(mutations, only) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [HERE], {
      cwd: ROOT,
      env: { ...process.env, CT_MUTATE: JSON.stringify(mutations), CT_ONLY: only },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (out += b));
    const timer = setTimeout(() => child.kill(), 600000);
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, out });
    });
  });
}

if (!CHILD) {
  await step(
    "[10] the checks bite: every mutant makes its step fail; a no-op mutation of every mutated file passes",
    async () => {
      for (const m of MUTANTS) {
        for (const e of editsOf(m)) {
          const text = readFileSync(resolve(ROOT, FILES[e.file]), "utf8");
          assert(text.includes(e.find), `the mutant's text is in ${FILES[e.file]}: ${e.find}`);
        }
      }
      // The controls: the same in-memory route for each file, changing nothing, must pass.
      const control = await runChild(
        [
          { file: "provider", find: "notify(extra, change);", replace: "notify(extra, change);" },
          { file: "builder", find: "if (ask) removeHandoff(sessionStore());", replace: "if (ask) removeHandoff(sessionStore());" },
        ],
        "[2]",
      );
      assert(control.code === 0 && /1 passed, 0 failed/.test(control.out), `the control run passes:\n${control.out.slice(-800)}`);
      // (review) quick.ts and handoff.ts as stubs, with the page: the screen and the library steps still pass.
      const noop = (file, find) => ({ file, find, replace: find });
      const control2 = await runChild(
        [noop("builder", 'landOn = "setup";'), noop("quick", ".slice(0, ASK_HANDOFF_LINES_MAX)"), noop("handoff", "safeRemove(storage, ASK_SPEC_STORAGE_KEY);")],
        "(review)",
      );
      assert(control2.code === 0 && /6 passed, 0 failed/.test(control2.out), `the review control run passes:\n${control2.out.slice(-800)}`);
      // Three at a time: each child boots its own PGlite.
      const results = [];
      for (let i = 0; i < MUTANTS.length; i += 3) {
        const batch = MUTANTS.slice(i, i + 3);
        results.push(...(await Promise.all(batch.map((m) => runChild(editsOf(m), m.only).then((r) => ({ m, r }))))));
      }
      const survived = results.filter(({ r }) => !(r.code === 1 && /❌ \[/.test(r.out) && /\d+ passed, [1-9]\d* failed/.test(r.out)));
      assert(survived.length === 0, `mutants that survived: ${survived.map(({ m, r }) => `${m.why} (exit ${r.code}): ${r.out.slice(-400)}`).join(" | ")}`);
    },
    1800000,
  );
}

ui?.unmount();
await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
// Exit explicitly: the toast's timer would otherwise hold the process open.
process.exit(failed ? 1 : 0);
