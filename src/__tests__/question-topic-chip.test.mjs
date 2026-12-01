/**
 * THE TOPIC CHIP, ITS PICKER AND THE HOOK BEHIND THEM — DRIVEN, NOT GREPPED
 *
 * Run with: node src/__tests__/question-topic-chip.test.mjs
 *
 * question-topics-client.test.mjs pins the rules as pure functions and source
 * text. That cannot catch a chip whose click also toggles the row behind it, a
 * picker that mounts 2,000 rows, an Enter on a subject tab that silently picks
 * a topic, or a poll that keeps asking from a hidden tab. So this file mounts
 * the real components in jsdom and walks what a creator does:
 *
 *   1. THE CHIP — nothing for "unknown" / "empty"; "Tagging…" and "No topic
 *      yet" with their explanations; "Chapter › Topic" with the subject in the
 *      title; the "Set by you" marker; a click that opens the picker and never
 *      reaches the row.
 *   2. THE PICKER — tree by subject, search across subjects from two
 *      characters, keyboard pick, the footer only for a topic the creator set,
 *      and a bounded list over a 2,000-topic syllabus.
 *   3. THE HOOK (use-question-topics, against a fake Supabase client) —
 *      no request without the column, ONE failed request when the function is
 *      missing, invisible when not granted, an overlay instead of the page's
 *      rows, a poll that is visibility-gated, backs off, gives up, restarts
 *      and stops on unmount, and an optimistic pick that rolls back.
 *
 * Harness: the one from json-upload-paste-flow.test.mjs (esbuild bundle of the
 * real sources, the Supabase client and the toast hook stubbed in memory).
 * Skips with exit 0 when esbuild or jsdom cannot be loaded.
 */

import { rmSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));

let build;
let JSDOM;
try {
  ({ build } = require("esbuild"));
  ({ JSDOM } = require("jsdom"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild + jsdom)`);
  process.exit(0);
}

// ─── DOM globals (must exist before React DOM is evaluated) ─────────────────
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const { window } = dom;
for (const key of Object.getOwnPropertyNames(window)) {
  if (key in globalThis) continue;
  try {
    globalThis[key] = window[key];
  } catch {}
}
// Node ships its own Event/CustomEvent/…; jsdom's dispatchEvent rejects foreign
// instances (it surfaces inside Radix's DismissableLayer). The DOM side must win.
const FORCE = [
  "Event", "CustomEvent", "EventTarget", "UIEvent", "FocusEvent", "KeyboardEvent",
  "MouseEvent", "PointerEvent", "InputEvent", "CompositionEvent", "ClipboardEvent",
  "DragEvent", "WheelEvent", "AnimationEvent", "TransitionEvent", "MutationObserver",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Blob", "File",
  "FileReader", "FormData", "Node", "Element", "HTMLElement", "Text", "Document",
  "DocumentFragment", "Range", "Selection",
];
const forced = {
  window,
  document: window.document,
  navigator: window.navigator,
  localStorage: window.localStorage,
};
for (const k of FORCE) if (window[k] !== undefined) forced[k] = window[k];
for (const [k, v] of Object.entries(forced)) {
  Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.ResizeObserver ??= globalThis.ResizeObserver;
window.HTMLElement.prototype.scrollIntoView ??= function () {};

// The tab's visibility, switchable by the hook scenarios.
let visibility = "visible";
Object.defineProperty(window.document, "visibilityState", { configurable: true, get: () => visibility });
function setVisibility(next) {
  visibility = next;
  window.document.dispatchEvent(new window.Event("visibilitychange"));
}

// ─── The fake backend the stubbed Supabase client talks to ──────────────────
const backend = {
  calls: [],
  /** What get_question_topic_context answers: `{ data, error }`, or a function of the args. */
  context: { data: null, error: null },
  /** The "database": question id → { topic_id, topic_source }. */
  rows: new Map(),
  rowsError: null,
  /** What set_question_topic answers, as a function of the args. */
  setTopic: () => ({ data: null, error: { message: "set_question_topic not scripted" } }),
  reset() {
    this.calls = [];
    this.context = { data: null, error: null };
    this.rows = new Map();
    this.rowsError = null;
    this.setTopic = () => ({ data: null, error: { message: "set_question_topic not scripted" } });
  },
  rpc(name, args) {
    this.calls.push({ kind: "rpc", name, args });
    if (name === "get_question_topic_context") {
      return Promise.resolve(typeof this.context === "function" ? this.context(args) : this.context);
    }
    if (name === "set_question_topic") return Promise.resolve(this.setTopic(args));
    return Promise.resolve({ data: null, error: { message: `unexpected rpc ${name}` } });
  },
  from(table) {
    const self = this;
    return {
      select(columns) {
        return {
          in(column, ids) {
            self.calls.push({ kind: "rows", table, columns, column, ids: [...ids] });
            if (self.rowsError) return Promise.resolve({ data: null, error: self.rowsError });
            const data = ids.filter((id) => self.rows.has(id)).map((id) => ({ id, ...self.rows.get(id) }));
            return Promise.resolve({ data, error: null });
          },
        };
      },
    };
  },
};
globalThis.__topicsBackend = backend;
globalThis.__topicsToasts = [];
const toasts = globalThis.__topicsToasts;
const contextCalls = () => backend.calls.filter((c) => c.name === "get_question_topic_context").length;
const rowCalls = () => backend.calls.filter((c) => c.kind === "rows");
const writeCalls = () => backend.calls.filter((c) => c.name === "set_question_topic");

// ─── Bundle the real sources, stub the two I/O edges ────────────────────────
const STUBS = {
  "@/integrations/supabase/client": `
    export const supabase = {
      rpc: (name, args) => globalThis.__topicsBackend.rpc(name, args),
      from: (table) => globalThis.__topicsBackend.from(table),
    };`,
  "@/hooks/use-toast": `
    const toast = (t) => { globalThis.__topicsToasts.push(t); };
    export function useToast() { return { toast }; }`,
};
const OUT = resolve(ROOT, ".question-topic-chip-test-bundle.mjs");
process.on("exit", () => {
  try {
    rmSync(OUT, { force: true });
  } catch {}
});
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { QuestionTopicChip } from "@/components/topics/QuestionTopicChip";
      import DefaultChip from "@/components/topics/QuestionTopicChip";
      import { SyllabusTopicPicker } from "@/components/topics/SyllabusTopicPicker";
      import DefaultPicker from "@/components/topics/SyllabusTopicPicker";
      import { useQuestionTopics, __setQuestionTopicsTiming } from "@/hooks/use-question-topics";
      import { __resetQuestionTopicsMemo } from "@/lib/questionTopics";
      import { buildTopicIndex, topicPath } from "@/lib/questionTopicTree.js";
      export {
        React, createRoot, QuestionTopicChip, DefaultChip, SyllabusTopicPicker, DefaultPicker,
        useQuestionTopics, __setQuestionTopicsTiming, __resetQuestionTopicsMemo, buildTopicIndex, topicPath,
      };`,
    resolveDir: ROOT,
    loader: "tsx",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  outfile: OUT,
  alias: { "@": resolve(ROOT, "src") },
  define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"development"' },
  logLevel: "error",
  plugins: [
    {
      name: "in-memory-stubs",
      setup(b) {
        b.onResolve({ filter: /^@\// }, (args) =>
          STUBS[args.path] ? { path: args.path, namespace: "stub" } : undefined
        );
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
          contents: STUBS[args.path],
          loader: "tsx",
        }));
      },
    },
  ],
});
const {
  React, createRoot, QuestionTopicChip, DefaultChip, SyllabusTopicPicker, DefaultPicker,
  useQuestionTopics, __setQuestionTopicsTiming, __resetQuestionTopicsMemo, buildTopicIndex, topicPath,
} = await import(pathToFileURL(OUT).href);
const h = React.createElement;

// ─── Runner and DOM helpers ─────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A step that waits on something that never comes must fail, not hang the file
// (an unsettled top-level await makes Node exit 13 with no summary at all).
const STEP_TIMEOUT_MS = 20000;
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`step still running after ${STEP_TIMEOUT_MS / 1000} s`)), STEP_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(timer);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    clearTimeout(timer);
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  } finally {
    // A step that threw must not leave its components mounted for the next one.
    try {
      await unmountAll();
    } catch {}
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
async function waitFor(pred, label, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v;
    try {
      v = pred();
    } catch {}
    if (v) return v;
    await sleep(10);
  }
  throw new Error(`timed out waiting for: ${label}`);
}
const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const chipButton = (scope = document) => scope.querySelector("button[data-topic-state]");
const pickerInput = () => document.querySelector("input[cmdk-input]");
const items = () => [...document.querySelectorAll("[cmdk-item]")];
const itemWithText = (needle) => items().find((el) => text(el).includes(needle));
const highlighted = () => document.querySelector('[cmdk-item][aria-selected="true"]');
const tabs = () => [...document.querySelectorAll('[role="tab"]')];
const tab = (name) => tabs().find((el) => text(el) === name);
const activeTab = () => text(document.querySelector('[role="tab"][aria-selected="true"]'));
const buttonWithText = (needle) => [...document.querySelectorAll("button")].find((b) => text(b).includes(needle));
// React swallows a plain `.value =`; go through the native setter + an input event.
function type(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
// Real keydowns are cancelable; without it preventDefault() is a silent no-op.
const keydown = (target, init) =>
  target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));

const mounted = [];
function mount(element) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(element);
  const handle = {
    container,
    root,
    render: (next) => root.render(next),
    async unmount() {
      root.unmount();
      await sleep(30);
      container.remove();
    },
  };
  mounted.push(handle);
  return handle;
}
async function unmountAll() {
  while (mounted.length) await mounted.pop().unmount();
  await waitFor(() => !pickerInput(), "every popover gone");
}

// ─── Fixtures ───────────────────────────────────────────────────────────────
const NODES = [
  { id: "s-phy", parent_id: "root", level: 2, name: "Physics" },
  { id: "c-laws", parent_id: "s-phy", level: 3, name: "Laws of Motion" },
  { id: "t-newton", parent_id: "c-laws", level: 4, name: "Newton's Laws of Motion" },
  { id: "t-friction", parent_id: "c-laws", level: 4, name: "Friction" },
  { id: "c-work", parent_id: "s-phy", level: 3, name: "Work, Energy and Power" },
  { id: "t-wet", parent_id: "c-work", level: 4, name: "Work-Energy Theorem" },
  { id: "s-chem", parent_id: "root", level: 2, name: "Chemistry" },
  { id: "c-2", parent_id: "s-chem", level: 3, name: "Chapter 2" },
  { id: "t-intro-2", parent_id: "c-2", level: 4, name: "Introduction" },
  { id: "t-motion", parent_id: "c-2", level: 4, name: "Motion" },
  { id: "t-motion-mol", parent_id: "c-2", level: 4, name: "Motion of Molecules" },
];
const INDEX = buildTopicIndex(NODES);
const FRICTION = topicPath(INDEX, "t-friction");

function bigNodes() {
  const nodes = [];
  for (let s = 1; s <= 4; s++) {
    nodes.push({ id: `S${s}`, parent_id: "root", level: 2, name: `Subject ${s}` });
    for (let c = 1; c <= 25; c++) {
      nodes.push({ id: `S${s}C${c}`, parent_id: `S${s}`, level: 3, name: `Chapter ${String(c).padStart(2, "0")}` });
      for (let t = 1; t <= 20; t++) {
        nodes.push({ id: `S${s}C${c}T${t}`, parent_id: `S${s}C${c}`, level: 4, name: `Topic ${s}-${c}-${t}` });
      }
    }
  }
  return nodes;
}

/** A chip inside a clickable "row", the way the Edit Exam page hosts it. */
function chipInRow(props) {
  const seen = { rowClicks: 0, changes: [] };
  const handle = mount(
    h(
      "div",
      { "data-row": "", onClick: () => (seen.rowClicks += 1) },
      h(QuestionTopicChip, { index: INDEX, path: null, source: null, onChange: (id) => seen.changes.push(id), ...props })
    )
  );
  return { ...handle, seen };
}
async function openPicker(scope) {
  const button = await waitFor(() => chipButton(scope), "the chip");
  button.click();
  return waitFor(pickerInput, "the picker's search box");
}

console.log("\nTHE TOPIC CHIP, ITS PICKER AND THE HOOK BEHIND THEM\n");

// ════════════════════════════════════════════════════════════════════════════
console.log("1. The chip");

await step("both export styles resolve to the same components", async () => {
  assert(DefaultChip === QuestionTopicChip, "QuestionTopicChip: default and named export must match");
  assert(DefaultPicker === SyllabusTopicPicker, "SyllabusTopicPicker: default and named export must match");
});

await step("'unknown' and 'empty' render nothing at all", async () => {
  for (const state of ["unknown", "empty"]) {
    const { container } = chipInRow({ state });
    await sleep(40);
    eq(container.querySelector("[data-row]").innerHTML, "", `state "${state}" must leave the row untouched`);
  }
  await unmountAll();
});

await step("'pending' says Tagging… and explains itself", async () => {
  const { container } = chipInRow({ state: "pending" });
  const button = await waitFor(() => chipButton(container), "the chip");
  eq(text(button), "Tagging…");
  eq(button.getAttribute("type"), "button");
  eq(
    button.getAttribute("title"),
    "MockSetu is assigning a topic. This usually takes a minute or two. Click to choose one yourself."
  );
  await unmountAll();
});

await step("'stalled' says No topic yet and that the server keeps trying", async () => {
  const { container } = chipInRow({ state: "stalled" });
  const button = await waitFor(() => chipButton(container), "the chip");
  eq(text(button), "No topic yet");
  eq(
    button.getAttribute("title"),
    "MockSetu could not classify this question yet and will keep trying. Click to choose a topic."
  );
  await unmountAll();
});

await step("'tagged' shows Chapter › Topic, with the subject in the title and no marker for an AI tag", async () => {
  const { container } = chipInRow({ state: "tagged", path: FRICTION, source: "ai" });
  const button = await waitFor(() => chipButton(container), "the chip");
  eq(text(button), "Laws of Motion›Friction");
  eq(button.getAttribute("title"), "Physics › Laws of Motion › Friction");
  assert(!button.querySelector("[data-topic-manual]"), "an AI tag carries no 'Set by you' marker");
  assert(button.querySelector(".truncate"), "long names are cut with `truncate`, inside the chip");
  assert(!button.querySelector("div"), "a <div> (e.g. Badge) is not legal inside a <button>");
  await unmountAll();
});

await step("a topic the creator set carries the 'Set by you' marker", async () => {
  const { container } = chipInRow({ state: "tagged", path: FRICTION, source: "manual" });
  const marker = await waitFor(() => container.querySelector("[data-topic-manual]"), "the manual marker");
  eq(marker.getAttribute("title"), "Set by you");
  await unmountAll();
});

await step("clicking opens the picker and never reaches the row behind", async () => {
  const { container, seen } = chipInRow({ state: "pending" });
  const input = await openPicker(container);
  eq(seen.rowClicks, 0, "the chip must stop its click (the row behind is clickable)");
  assert(!container.contains(input), "the picker is portaled out of the row (rows are stacking contexts in a scroll box)");
  eq(input.getAttribute("placeholder"), "Search topics…");
  await unmountAll();
});

await step("picking a topic calls onChange with its id, closes, and still does not click the row", async () => {
  const { container, seen } = chipInRow({ state: "pending" });
  await openPicker(container);
  // No current value: the tree opens on the first subject.
  eq(activeTab(), "Chemistry");
  const item = await waitFor(() => itemWithText("Motion of Molecules"), "a topic row");
  item.click();
  await waitFor(() => !pickerInput(), "the picker to close");
  eq(seen.changes, ["t-motion-mol"]);
  eq(seen.rowClicks, 0, "a click inside the portaled picker still bubbles through React — it must be stopped too");
  await unmountAll();
});

await step("an AI tag: the picker opens on its subject with the topic ticked, and offers no way 'back'", async () => {
  const { container, seen } = chipInRow({ state: "tagged", path: FRICTION, source: "ai" });
  await openPicker(container);
  eq(activeTab(), "Physics", "the tree must open where the current topic lives");
  const current = await waitFor(() => itemWithText("Friction"), "the current topic's row");
  await waitFor(() => highlighted() === current, "the keyboard to start on the current topic");
  assert(current.querySelector("svg").getAttribute("class").includes("opacity-100"), "the current topic is ticked");
  assert(!buttonWithText("Let MockSetu decide again"), "'decide again' is only for a topic the creator set");
  // Picking what the TAGGER chose is a real act: it makes the topic the creator's.
  current.click();
  await waitFor(() => !pickerInput(), "the picker to close");
  eq(seen.changes, ["t-friction"]);
  await unmountAll();
});

await step("a manual tag: 'Let MockSetu decide again' calls onChange(null); re-picking it changes nothing", async () => {
  const { container, seen } = chipInRow({ state: "tagged", path: FRICTION, source: "manual" });
  await openPicker(container);
  const again = await waitFor(() => buttonWithText("Let MockSetu decide again"), "the footer action");
  again.click();
  await waitFor(() => !pickerInput(), "the picker to close");
  eq(seen.changes, [null]);

  await openPicker(container);
  (await waitFor(() => itemWithText("Friction"), "the current topic's row")).click();
  await waitFor(() => !pickerInput(), "the picker to close");
  eq(seen.changes, [null], "choosing the topic that is already theirs must not write again");
  eq(seen.rowClicks, 0);
  await unmountAll();
});

await step("while a change is saving the chip is aria-disabled, keeps focus, and cannot open", async () => {
  const props = { index: INDEX, path: FRICTION, source: "ai", state: "tagged", onChange: () => {} };
  const handle = mount(h(QuestionTopicChip, props));
  const button = await waitFor(() => chipButton(handle.container), "the chip");
  button.focus();
  handle.render(h(QuestionTopicChip, { ...props, busy: true }));
  await waitFor(() => button.getAttribute("aria-busy") === "true", "busy");
  eq(button.getAttribute("aria-disabled"), "true", "busy is announced as disabled");
  assert(!button.disabled, "the `disabled` attribute would drop keyboard focus to <body>");
  assert(document.activeElement === button, "focus stays on the chip while its change saves");
  button.click();
  await sleep(60);
  assert(!pickerInput(), "a busy chip must not open the picker");
  handle.render(h(QuestionTopicChip, { ...props, busy: false }));
  await sleep(60);
  assert(!pickerInput(), "and a click made while busy must not open it later");
  await unmountAll();
});

await step("the keyboard works end to end: type, arrow, Enter — and Escape changes nothing", async () => {
  const { container, seen } = chipInRow({ state: "pending" });
  let input = await openPicker(container);
  type(input, "motion");
  await waitFor(() => text(highlighted()).startsWith("Motion"), "the first match to be highlighted");
  eq(items().map((el) => text(el).split("Chemistry")[0].split("Physics")[0].trim()), [
    "Motion",
    "Motion of Molecules",
    "Newton's Laws of Motion",
    "Friction",
  ]);
  keydown(input, { key: "ArrowDown" });
  await waitFor(() => text(highlighted()).startsWith("Motion of Molecules"), "ArrowDown to move the highlight");
  keydown(input, { key: "Enter" });
  await waitFor(() => !pickerInput(), "Enter to pick and close");
  eq(seen.changes, ["t-motion-mol"]);

  input = await openPicker(container);
  type(input, "fric");
  await waitFor(() => itemWithText("Friction"), "a match");
  keydown(document, { key: "Escape" });
  await waitFor(() => !pickerInput(), "Escape to close");
  eq(seen.changes, ["t-motion-mol"], "Escape must not pick anything");
  eq(seen.rowClicks, 0);
  await unmountAll();
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n2. The picker");

function barePicker(props) {
  const seen = { picks: [] };
  const handle = mount(h(SyllabusTopicPicker, { index: INDEX, value: null, onSelect: (id) => seen.picks.push(id), ...props }));
  return { ...handle, seen };
}

await step("the tree: one subject at a time, chapters with their topics, tabs to switch", async () => {
  const { seen } = barePicker({});
  await waitFor(() => itemWithText("Introduction"), "the first subject's topics");
  eq(tabs().map(text), ["Chemistry", "Physics"]);
  assert(!itemWithText("Friction"), "another subject's topics are not mounted");
  tab("Physics").click();
  await waitFor(() => itemWithText("Friction"), "Physics to be listed");
  assert(!itemWithText("Introduction"), "the previous subject's rows are gone");
  eq(
    items().map(text),
    ["Laws of Motion2", "Friction", "Newton's Laws of Motion", "Work, Energy and Power1", "Work-Energy Theorem"],
    "chapters in name order, each followed by its topics"
  );
  eq(seen.picks, [], "switching subjects picks nothing");
  await unmountAll();
});

await step("switching the subject tab puts the highlight on that subject's first topic", async () => {
  const { seen } = barePicker({ value: "t-friction" });
  await waitFor(() => highlighted() && text(highlighted()) === "Friction", "the highlight on the current topic");
  tab("Chemistry").click();
  await waitFor(() => highlighted() && text(highlighted()) === "Introduction", "the highlight to move to Chemistry's first topic");
  keydown(pickerInput(), { key: "Enter" });
  await waitFor(() => seen.picks.length === 1, "Enter to pick it");
  eq(seen.picks, ["t-intro-2"]);
  await unmountAll();
});

await step("a chapter row folds and unfolds; it is never a pick", async () => {
  const { seen } = barePicker({ value: "t-friction" });
  const chapter = await waitFor(() => itemWithText("Laws of Motion2"), "the chapter row");
  eq(chapter.getAttribute("data-chapter-open"), "true");
  chapter.click();
  await waitFor(() => !itemWithText("Friction"), "the chapter to fold");
  itemWithText("Laws of Motion2").click();
  await waitFor(() => itemWithText("Friction"), "the chapter to unfold");
  eq(seen.picks, []);
  await unmountAll();
});

await step("subject tabs by keyboard: arrows switch, and Enter on a tab does NOT pick the highlighted topic", async () => {
  const { seen } = barePicker({});
  await waitFor(() => itemWithText("Introduction"), "the tree");
  const first = tab("Chemistry");
  first.focus();
  eq(first.getAttribute("tabindex"), "0", "the active tab is the one in the tab order");
  eq(tab("Physics").getAttribute("tabindex"), "-1");
  keydown(first, { key: "ArrowRight" });
  await waitFor(() => activeTab() === "Physics", "ArrowRight to move to Physics");
  await waitFor(() => itemWithText("Friction"), "Physics to be listed");
  // Up / Down still drive the list from a tab. Put the highlight on a TOPIC,
  // so that an Enter leaking through to cmdk would be a pick we can see.
  for (let press = 0; press < 4 && !(highlighted() && !highlighted().hasAttribute("data-chapter-open")); press++) {
    keydown(tab("Physics"), { key: "ArrowDown" });
    await sleep(40);
  }
  assert(highlighted() && !highlighted().hasAttribute("data-chapter-open"), "ArrowDown from a tab must reach a topic row");
  keydown(tab("Physics"), { key: "Enter" });
  await sleep(60);
  eq(seen.picks, [], "cmdk listens on the whole Command; a tab's Enter must not reach it");
  keydown(tab("Physics"), { key: "ArrowRight" });
  await waitFor(() => activeTab() === "Chemistry", "the tabs to wrap around");
  await unmountAll();
});

await step("search starts at two characters, crosses subjects, and shows Subject › Chapter under each topic", async () => {
  barePicker({});
  const input = await waitFor(pickerInput, "the search box");
  type(input, "m");
  await sleep(60);
  assert(tabs().length === 2, "one character is not a search yet — the tree stays");
  type(input, "mo");
  await waitFor(() => tabs().length === 0, "the subject tabs to step aside for results");
  const rows = items().map(text);
  eq(rows, [
    "MotionChemistry › Chapter 2",
    "Motion of MoleculesChemistry › Chapter 2",
    "Newton's Laws of MotionPhysics › Laws of Motion",
    "FrictionPhysics › Laws of Motion",
  ]);
  const trail = itemWithText("Friction").querySelector("span span:last-child");
  assert(
    trail.getAttribute("class").includes("group-data-[selected=true]:"),
    "the muted trail must change colour with the highlighted (purple) row"
  );
  type(input, "");
  await waitFor(() => tabs().length === 2, "clearing the box to bring the tree back");
  await unmountAll();
});

await step("nothing to list says so — with the caller's words when given", async () => {
  barePicker({});
  type(await waitFor(pickerInput, "the search box"), "zzzz");
  await waitFor(() => document.body.textContent.includes("No topic matches “zzzz”."), "the no-match line");
  eq(items().length, 0);
  await unmountAll();

  barePicker({ emptyText: "Nothing here." });
  type(await waitFor(pickerInput, "the search box"), "zzzz");
  await waitFor(() => document.body.textContent.includes("Nothing here."), "the caller's empty text");
  await unmountAll();

  barePicker({ index: buildTopicIndex([]) });
  await waitFor(() => document.body.textContent.includes("This exam's syllabus has no topics yet."), "the empty-syllabus line");
  eq(tabs().length, 0);
  await unmountAll();
});

await step("the footer is rendered under the list, outside the Command", async () => {
  barePicker({ footer: h("button", { type: "button", id: "footer-action" }, "Footer action") });
  const footer = await waitFor(() => document.getElementById("footer-action"), "the footer");
  assert(!footer.closest("[cmdk-root]"), "a footer button inside the Command would have its Enter eaten by cmdk");
  await unmountAll();
});

await step("a 2,000-topic syllabus never mounts more than a couple of hundred rows", async () => {
  const big = buildTopicIndex(bigNodes());
  const { seen } = barePicker({ index: big, value: "S3C24T5" });
  const current = await waitFor(() => items().find((el) => text(el) === "Topic 3-24-5"), "the current topic, deep in the tree");
  eq(activeTab(), "Subject 3");
  await waitFor(() => highlighted() === current, "the highlight to start on the current topic");
  const mountedRows = items().length;
  assert(mountedRows < 250, `${mountedRows} rows mounted for one subject — the tree must start folded past its budget`);
  // 25 chapter rows are always there; the first chapters and the current one are open.
  eq(items().filter((el) => el.hasAttribute("data-chapter-open")).length, 25);
  const folded = items().find((el) => el.getAttribute("data-chapter-open") === "false");
  assert(folded, "chapters beyond the budget start as one-line rows");
  folded.click();
  await waitFor(() => items().length === mountedRows + 20, "a folded chapter to open on select");

  const input = pickerInput();
  type(input, "topic 4-2");
  await waitFor(() => items().length === 50, "search results capped at 50");
  assert(document.body.textContent.includes("Showing the first 50 matches"), "the cap must be said out loud");
  type(input, "topic 4-21-7");
  await waitFor(() => items().length === 1, "a narrowed search");
  items()[0].click();
  eq(seen.picks, ["S4C21T7"]);
  await unmountAll();
});

// ════════════════════════════════════════════════════════════════════════════
console.log("\n3. The hook");

// Short clocks: fast 40 ms, slow 120 ms once a run is 200 ms old, give up after
// 400 quiet ms, tree re-read at most every 150 ms, category re-checks at 50/110 ms.
const TIMING = { fastMs: 40, slowMs: 120, slowAfterMs: 200, giveUpAfterMs: 400, contextRefetchMs: 150, categoryRecheckMs: [50, 110] };

function Probe({ sink, examId, examCategory, questions, saving }) {
  const topics = useQuestionTopics({ examId, examCategory, questions, saving });
  sink.topics = topics;
  sink.renders += 1;
  return null;
}
function mountHook(props) {
  const sink = { topics: null, renders: 0 };
  let current = { examId: "exam-1", examCategory: "JEE Main", ...props };
  const handle = mount(h(Probe, { sink, ...current }));
  return {
    ...handle,
    sink,
    update(next) {
      current = { ...current, ...next };
      handle.render(h(Probe, { sink, ...current }));
    },
  };
}
const granted = (extra = {}) => ({
  data: { granted: true, root: { id: "root", name: "JEE Main" }, nodes: NODES, pending: 0, stuck: [], ...extra },
  error: null,
});
const Q = (id, extra = {}) => ({ id, text: `Question ${id}`, topic_id: null, topic_source: null, ...extra });

async function freshHookScenario() {
  await unmountAll();
  backend.reset();
  toasts.length = 0;
  __resetQuestionTopicsMemo();
  __setQuestionTopicsTiming(TIMING);
  setVisibility("visible");
}

await step("rows without a topic_id key: not one request, nothing visible", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q = { id: "q1", text: "A question from a database without the column" };
  const { sink } = mountHook({ questions: [q] });
  await sleep(150);
  eq(backend.calls.length, 0, "a database without the migration must cost nothing — not even one failed request");
  eq(sink.renders, 1, "and the hook must not re-render the editor on its own");
  eq(sink.topics.visible, false);
  eq(sink.topics.index, null);
  eq(sink.topics.stateOf(q), "unknown");
  eq(toasts.length, 0);
});

await step("function missing: ONE failed request for the whole session, no chip, no toast", async () => {
  await freshHookScenario();
  backend.context = {
    data: null,
    error: { code: "PGRST202", message: "Could not find the function public.get_question_topic_context(p_exam_id) in the schema cache" },
  };
  const first = mountHook({ questions: [Q("q1")] });
  await waitFor(() => contextCalls() === 1, "the one context request");
  await sleep(120);
  eq(first.sink.topics.visible, false);
  eq(first.sink.topics.stateOf(Q("q1")), "unknown", "nothing may render while the hook is invisible");
  // A category change, a new question list, another exam, a remount: still one.
  first.update({ examCategory: "SSC" });
  first.update({ questions: [Q("q1"), Q("q2")] });
  mountHook({ examId: "exam-2", questions: [Q("q9")] });
  await sleep(200);
  eq(contextCalls(), 1, "'function missing' must be remembered, not re-asked per exam / category / poll");
  eq(rowCalls().length, 0, "and nothing polls");
  eq(toasts.length, 0, "an un-migrated database is not the creator's problem to read about");
});

await step("not granted: one request, invisible, no polling, and a category change asks nothing more", async () => {
  await freshHookScenario();
  backend.context = { data: { granted: false, root: null, nodes: [], pending: 0, stuck: [] }, error: null };
  const hook = mountHook({ questions: [Q("q1")] });
  await waitFor(() => contextCalls() === 1, "the context request");
  await sleep(80);
  eq(hook.sink.topics.visible, false);
  eq(hook.sink.renders, 1, "for a creator without the grant the answer must not even re-render the editor");
  hook.update({ examCategory: "SSC" });
  await sleep(200);
  eq(contextCalls(), 1, "'not granted' is settled for this page load");
  eq(rowCalls().length, 0);
  eq(toasts.length, 0);
});

await step("granted: every row reads its state; only the pending one is polled, by id", async () => {
  await freshHookScenario();
  backend.context = granted({ stuck: ["q4"] });
  const questions = [
    Q("q1", { topic_id: "t-friction", topic_source: "ai" }),
    Q("q2"),
    Q("q3", { text: "" }),
    Q("q4"),
    Q("q5", { topic_id: "t-wet", topic_source: "manual" }),
  ];
  const { sink } = mountHook({ questions });
  await waitFor(() => sink.topics.visible, "the hook to become visible");
  eq(questions.map((q) => sink.topics.stateOf(q)), ["tagged", "pending", "empty", "stalled", "tagged"]);
  eq(sink.topics.pathOf(questions[0]).topic.name, "Friction");
  eq(sink.topics.pathOf(questions[1]), null);
  eq([sink.topics.sourceOf(questions[0]), sink.topics.sourceOf(questions[4]), sink.topics.sourceOf(questions[1])], ["ai", "manual", null]);
  eq(sink.topics.index.subjects.map((s) => s.name), ["Chemistry", "Physics"]);
  eq(contextCalls(), 1, "one context request per editor load");

  await waitFor(() => rowCalls().length >= 1, "the first poll");
  const call = rowCalls()[0];
  eq([call.table, call.columns, call.column, call.ids], ["parsed_questions", "id, topic_id, topic_source", "id", ["q2"]]);
});

await step("a poll that finds nothing new does not re-render the page", async () => {
  await freshHookScenario();
  backend.context = granted();
  backend.rows.set("q2", { topic_id: null, topic_source: null });
  const { sink } = mountHook({ questions: [Q("q2")] });
  await waitFor(() => rowCalls().length >= 1, "the first poll");
  const renders = sink.renders;
  const polls = rowCalls().length;
  await waitFor(() => rowCalls().length >= polls + 2, "two more polls");
  eq(sink.renders, renders, "state must be set only when a row actually changed");
});

await step("a hidden tab does not poll; coming back polls at once", async () => {
  await freshHookScenario();
  backend.context = granted();
  const { sink } = mountHook({ questions: [Q("q2")] });
  await waitFor(() => rowCalls().length >= 1, "polling to start");
  setVisibility("hidden");
  await sleep(100); // let a request that was already out come home
  const whileHidden = rowCalls().length;
  await sleep(260);
  eq(rowCalls().length, whileHidden, "no request may leave a tab nobody is looking at");
  eq(sink.topics.stateOf(Q("q2")), "pending", "and hidden time does not count towards giving up");
  setVisibility("visible");
  await waitFor(() => rowCalls().length > whileHidden, "a poll right after the tab is shown again", 300);
});

await step("a tag that lands shows through the overlay — the page's rows are never written", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q2 = Q("q2");
  const questions = [q2];
  const { sink } = mountHook({ questions });
  await waitFor(() => sink.topics.visible && sink.topics.stateOf(q2) === "pending", "pending");
  backend.rows.set("q2", { topic_id: "t-wet", topic_source: "ai" });
  await waitFor(() => sink.topics.stateOf(q2) === "tagged", "the tag to show");
  eq(sink.topics.pathOf(q2).topic.name, "Work-Energy Theorem");
  eq(sink.topics.sourceOf(q2), "ai");
  eq([q2.topic_id, q2.topic_source, questions.length], [null, null, 1], "the row object the page owns must be untouched");

  // Nothing is pending any more: the poll stops by itself.
  await sleep(60);
  const settled = rowCalls().length;
  await sleep(250);
  eq(rowCalls().length, settled, "no polling at all when nothing is pending");
});

await step("backs off, gives up after the quiet limit, restarts when the list changes, stops on unmount", async () => {
  await freshHookScenario();
  backend.context = granted();
  const hook = mountHook({ questions: [Q("q2")] });
  await waitFor(() => hook.sink.topics.visible && hook.sink.topics.stateOf(Q("q2")) === "stalled", "the poll to give up", 4000);
  // 40-ms polls until the run is 200 ms old (5), then 120-ms ones until 400
  // quiet ms have passed (2 more): 7 requests, then silence.
  eq(rowCalls().length, 7, "fast polls, slow polls, then stop");
  await sleep(300);
  eq(rowCalls().length, 7, "a poll that gave up must stay stopped");
  eq(toasts.length, 0, "giving up is a chip state, not an alarm");

  // A question joins the list: both read pending again and the poll is back.
  hook.update({ questions: [Q("q2"), Q("q6")] });
  await waitFor(() => rowCalls().length >= 8, "the poll to restart");
  eq(hook.sink.topics.stateOf(Q("q2")), "pending");
  eq(rowCalls()[7].ids, ["q2", "q6"]);

  await hook.unmount();
  mounted.length = 0;
  const atUnmount = rowCalls().length;
  await sleep(300);
  eq(rowCalls().length, atUnmount, "timers must be cleared on unmount");
});

await step("a manual pick is optimistic, covers the twins, and is silent on success", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q1 = Q("q1", { topic_id: "t-friction", topic_source: "ai" });
  const { sink } = mountHook({ questions: [q1] });
  await waitFor(() => sink.topics.visible, "visible");

  let release;
  backend.setTopic = (args) =>
    new Promise((r) => {
      release = () => r({ data: { question_ids: ["q1", "q1-hi"], topic_id: args.p_topic_id, topic_source: "manual" }, error: null });
    });
  const done = sink.topics.setTopic(q1, "t-wet");
  await waitFor(() => sink.topics.busyId === "q1", "the chip to be marked busy");
  eq(sink.topics.pathOf(q1).topic.name, "Work-Energy Theorem", "the chip must change before the server answers");
  eq(sink.topics.sourceOf(q1), "manual");
  eq(writeCalls()[0].args, { p_question_id: "q1", p_topic_id: "t-wet" });
  release();
  await done;
  await waitFor(() => sink.topics.busyId === null, "busy to clear");
  eq(sink.topics.pathOf(q1).topic.name, "Work-Energy Theorem");
  eq(sink.topics.stateOf({ id: "q1-hi", text: "", topic_id: null }), "tagged", "the twin in the other language carries the topic too");
  eq(toasts.length, 0);
  eq(q1.topic_id, "t-friction", "the page's row is still the page's");
});

await step("a refused pick rolls back to what was confirmed, says why, and re-reads a stale syllabus", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q1 = Q("q1", { topic_id: "t-friction", topic_source: "ai" });
  const { sink } = mountHook({ questions: [q1] });
  await waitFor(() => sink.topics.visible, "visible");
  const before = contextCalls();

  // Each answer is held back until the optimistic chip has been SEEN — a
  // rollback can only be told from "never changed" if the change showed first.
  let answer;
  const held = (reply) => () => new Promise((r) => (answer = () => r(reply)));
  const shown = (name, label) => waitFor(() => sink.topics.pathOf(q1)?.topic.name === name, label);

  backend.setTopic = held({ data: null, error: { message: "TOPIC_NOT_IN_EXAM_SYLLABUS: node is under another root" } });
  let done = sink.topics.setTopic(q1, "t-newton");
  await shown("Newton's Laws of Motion", "the optimistic chip");
  eq(sink.topics.sourceOf(q1), "manual");
  await waitFor(() => writeCalls().length === 1, "the write to go out");
  answer();
  await done;
  await waitFor(() => toasts.length === 1, "the refusal to be reported");
  await shown("Friction", "the chip to go back to what was confirmed");
  eq(sink.topics.sourceOf(q1), "ai");
  eq(toasts[0].variant, "destructive");
  eq(toasts[0].title, "Couldn't change the topic");
  assert(/no longer part of this exam's syllabus/.test(toasts[0].description), `a sentence, not a code: ${toasts[0].description}`);
  await waitFor(() => contextCalls() === before + 1, "the syllabus to be re-read after 'not in this exam's syllabus'");

  // The function vanished (schema cache): the toast names the migration.
  backend.setTopic = held({ data: null, error: { code: "PGRST202", message: "Could not find the function public.set_question_topic in the schema cache" } });
  done = sink.topics.setTopic(q1, "t-wet");
  await shown("Work-Energy Theorem", "the optimistic chip");
  await waitFor(() => writeCalls().length === 2, "the second write to go out");
  answer();
  await done;
  await waitFor(() => toasts.length === 2, "the second refusal");
  eq(toasts[1].title, "Topics need a migration");
  assert(toasts[1].description.includes("20261129000000_question_topics.sql"), "the toast must name the file to paste");
  await shown("Friction", "the chip to go back again");
  await waitFor(() => sink.topics.busyId === null, "busy to clear");
});

await step("a row the page re-reads with news of its own beats the overlay; an unrelated edit does not", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q1 = Q("q1");
  const hook = mountHook({ questions: [q1] });
  await waitFor(() => hook.sink.topics.visible && hook.sink.topics.stateOf(q1) === "pending", "pending");
  backend.rows.set("q1", { topic_id: "t-wet", topic_source: "ai" });
  await waitFor(() => hook.sink.topics.pathOf(q1)?.topic.name === "Work-Energy Theorem", "the poll's answer");
  // From here a second poll would find nothing, so the tag can only come from
  // what the overlay remembers — a dropped entry cannot quietly heal itself.
  backend.rows.delete("q1");

  // An answer-key edit: the page swaps in a new array whose row still carries
  // the topic columns it was loaded with. What the poll learned must survive.
  const edited = { ...q1, correct_answer: 2 };
  hook.update({ questions: [edited] });
  await sleep(120);
  eq(hook.sink.topics.pathOf(edited)?.topic.name, "Work-Energy Theorem", "a stale copy of the row must not lose the tag");

  // A real re-read (section switch, full edit): the row's own columns CHANGED,
  // so it is newer than anything the overlay remembered.
  const fresh = Q("q1", { topic_id: "t-motion", topic_source: "manual" });
  hook.update({ questions: [fresh] });
  await waitFor(() => hook.sink.topics.pathOf(fresh)?.topic.name === "Motion", "the fresher row to win");
  eq(hook.sink.topics.sourceOf(fresh), "manual");
});

await step("'decide again' makes the row pending and wakes the poll; two quick picks land in order", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q1 = Q("q1", { topic_id: "t-friction", topic_source: "manual" });
  const { sink } = mountHook({ questions: [q1] });
  await waitFor(() => sink.topics.visible, "visible");
  eq(rowCalls().length, 0, "a fully tagged list does not poll");

  const order = [];
  backend.setTopic = (args) => {
    order.push(args.p_topic_id);
    return { data: { question_ids: ["q1"], topic_id: args.p_topic_id, topic_source: args.p_topic_id ? "manual" : null }, error: null };
  };
  const a = sink.topics.setTopic(q1, "t-wet");
  const b = sink.topics.setTopic(q1, "t-newton");
  await Promise.all([a, b]);
  eq(order, ["t-wet", "t-newton"], "writes are serialised in the order they were asked for");
  await waitFor(() => sink.topics.pathOf(q1)?.topic.name === "Newton's Laws of Motion", "the later pick to win");

  await sink.topics.setTopic(q1, null);
  await waitFor(() => sink.topics.stateOf(q1) === "pending", "the row to read pending");
  eq(sink.topics.sourceOf(q1), null);
  await waitFor(() => rowCalls().length >= 1, "the poll to wake for the re-tag");
  backend.rows.set("q1", { topic_id: "t-motion", topic_source: "ai" });
  await waitFor(() => sink.topics.pathOf(q1)?.topic.name === "Motion", "the tagger's new answer to show");
});

await step("a topic the tree does not know: pending, ONE throttled re-read of the syllabus, then tagged", async () => {
  await freshHookScenario();
  let withNewNode = false;
  const NEW = { id: "t-new", parent_id: "c-work", level: 4, name: "Power" };
  backend.context = () => granted({ nodes: withNewNode ? [...NODES, NEW] : NODES });
  const q1 = Q("q1", { topic_id: "t-new", topic_source: "ai" });
  backend.rows.set("q1", { topic_id: "t-new", topic_source: "ai" });
  const { sink } = mountHook({ questions: [q1] });
  await waitFor(() => sink.topics.visible, "visible");
  eq(sink.topics.stateOf(q1), "pending", "an id with no name is not a tag yet");
  eq(contextCalls(), 1, "the re-read is throttled — not fired straight after the first load");
  withNewNode = true;
  await waitFor(() => contextCalls() === 2, "the throttled re-read");
  await waitFor(() => sink.topics.stateOf(q1) === "tagged", "the new node to give the row its name");
  eq(sink.topics.pathOf(q1).topic.name, "Power");
  await sleep(250);
  eq(contextCalls(), 2, "one re-read was enough");
});

await step("a topic under ANOTHER exam's syllabus is asked about once, not every 30 seconds", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q1 = Q("q1", { topic_id: "t-from-the-old-category", topic_source: "ai" });
  backend.rows.set("q1", { topic_id: "t-from-the-old-category", topic_source: "ai" });
  const { sink } = mountHook({ questions: [q1] });
  await waitFor(() => sink.topics.visible && sink.topics.stateOf(q1) === "stalled", "the poll to give up", 4000);
  eq(contextCalls(), 2, "the first load, then one re-read for the unknown id — never a loop");
});

await step("changing the category re-reads the syllabus, then looks again until the save has landed", async () => {
  await freshHookScenario();
  let saved = false;
  const SSC = [
    { id: "s-ga", parent_id: "root-ssc", level: 2, name: "General Awareness" },
    { id: "c-hist", parent_id: "s-ga", level: 3, name: "History" },
    { id: "t-mughal", parent_id: "c-hist", level: 4, name: "Mughal Empire" },
  ];
  backend.context = () => (saved ? granted({ root: { id: "root-ssc", name: "SSC" }, nodes: SSC }) : granted());
  const q1 = Q("q1", { topic_id: "t-friction", topic_source: "ai" });
  backend.rows.set("q1", { topic_id: "t-friction", topic_source: "ai" });
  const hook = mountHook({ questions: [q1] });
  await waitFor(() => hook.sink.topics.visible, "visible");
  eq(contextCalls(), 1);

  // The creator picks another category in the form — nothing is saved yet.
  hook.update({ examCategory: "SSC" });
  await waitFor(() => contextCalls() === 2, "the refetch the category change asks for");
  eq(hook.sink.topics.stateOf(q1), "tagged", "unsaved: the old syllabus still applies");
  saved = true; // …and now they press Save, which the hook cannot see.
  await waitFor(() => hook.sink.topics.index.subjects[0].name === "General Awareness", "a re-check to find the new syllabus");
  eq(hook.sink.topics.stateOf(q1), "pending", "a topic from the old exam is not a tag under the new one");
  const settled = contextCalls();
  assert(settled <= 4, `at most the refetch and the spaced re-checks — got ${settled} context requests`);
  await sleep(200);
  assert(contextCalls() <= settled + 1, "once the root has moved the re-checks stop (one re-read for the unknown id is allowed)");
});

await step("a poll answer read BEFORE a manual pick but arriving after it cannot overwrite the pick", async () => {
  await freshHookScenario();
  backend.context = granted();
  const q1 = Q("q1");
  const { sink } = mountHook({ questions: [q1] });
  await waitFor(() => sink.topics.visible && sink.topics.stateOf(q1) === "pending", "pending");
  // The AI tag lands and the next row read sees it — but its answer is held.
  backend.rows.set("q1", { topic_id: "t-newton", topic_source: "ai" });
  const realFrom = backend.from;
  let release = null;
  backend.from = function (table) {
    const inner = realFrom.call(this, table);
    return { select: (cols) => ({ in: (col, ids) => { const p = inner.select(cols).in(col, ids); return new Promise((r) => { release = () => r(p); }); } }) };
  };
  try {
    await waitFor(() => release, "a row read in flight");
    backend.setTopic = (args) => ({ data: { question_ids: ["q1"], topic_id: args.p_topic_id, topic_source: "manual" }, error: null });
    await sink.topics.setTopic(q1, "t-friction");
    backend.rows.set("q1", { topic_id: "t-friction", topic_source: "manual" });
    await waitFor(() => sink.topics.busyId === null, "the pick to be confirmed");
    release();
    await sleep(80);
    eq(sink.topics.pathOf(q1)?.topic.name, "Friction", "the stale poll answer must not replace the confirmed pick");
    eq(sink.topics.sourceOf(q1), "manual");
  } finally {
    backend.from = realFrom;
  }
});

await step("a question stuck at load reads pending again once handed back, or once its text is fixed", async () => {
  await freshHookScenario();
  backend.context = granted({ stuck: ["q1", "q2"] });
  const q1 = Q("q1");
  const q2 = Q("q2");
  const hook = mountHook({ questions: [q1, q2] });
  await waitFor(() => hook.sink.topics.visible, "visible");
  eq([hook.sink.topics.stateOf(q1), hook.sink.topics.stateOf(q2)], ["stalled", "stalled"]);
  backend.setTopic = (args) => ({ data: { question_ids: ["q1"], topic_id: args.p_topic_id, topic_source: args.p_topic_id ? "manual" : null }, error: null });
  await hook.sink.topics.setTopic(q1, "t-friction");
  await hook.sink.topics.setTopic(q1, null);
  await waitFor(() => hook.sink.topics.stateOf(q1) === "pending", "'decide again' to make the stuck row pending");
  await waitFor(() => rowCalls().some((c) => c.ids.includes("q1")), "and polled");

  const fixed = { ...q2, text: "Question q2, now readable" };
  hook.update({ questions: [q1, fixed] });
  await waitFor(() => hook.sink.topics.stateOf(fixed) === "pending", "an edited stuck question to read pending");
});

await step("a dropped syllabus re-read for an unknown topic is tried again later", async () => {
  await freshHookScenario();
  let call = 0;
  const NEW = { id: "t-new", parent_id: "c-work", level: 4, name: "Power" };
  backend.context = () => {
    call += 1;
    if (call === 1) return granted();
    if (call === 2) return { data: null, error: { message: "canceling statement due to statement timeout" } };
    return granted({ nodes: [...NODES, NEW] });
  };
  const q1 = Q("q1", { topic_id: "t-new", topic_source: "ai" });
  backend.rows.set("q1", { topic_id: "t-new", topic_source: "ai" });
  const { sink } = mountHook({ questions: [q1] });
  await waitFor(() => sink.topics.visible, "visible");
  await waitFor(() => sink.topics.stateOf(q1) === "tagged", "a later re-read after the failed one", 2000);
});

await step("no category re-checks without a granted syllabus on screen", async () => {
  await freshHookScenario();
  backend.context = { data: null, error: { message: "Failed to fetch" } };
  const hook = mountHook({ questions: [Q("q1")] });
  await waitFor(() => contextCalls() === 1, "the first (failed) context request");
  hook.update({ examCategory: "SSC" });
  await sleep(250);
  eq(contextCalls(), 2, "the refetch the category change asks for, and no timed re-checks");
});

await step("a save that lands after the re-checks ran out still brings the new syllabus", async () => {
  await freshHookScenario();
  let saved = false;
  const SSC = [
    { id: "s-ga", parent_id: "root-ssc", level: 2, name: "General Awareness" },
    { id: "c-hist", parent_id: "s-ga", level: 3, name: "History" },
    { id: "t-mughal", parent_id: "c-hist", level: 4, name: "Mughal Empire" },
  ];
  backend.context = () => (saved ? granted({ root: { id: "root-ssc", name: "SSC" }, nodes: SSC }) : granted());
  const q1 = Q("q1", { topic_id: "t-friction", topic_source: "ai" });
  const hook = mountHook({ questions: [q1], saving: false });
  await waitFor(() => hook.sink.topics.visible, "visible");
  hook.update({ examCategory: "SSC" });
  await sleep(250); // every re-check has run and found the old root
  const before = contextCalls();
  hook.update({ saving: true });
  await sleep(30);
  eq(contextCalls(), before, "starting a save asks nothing");
  saved = true;
  hook.update({ saving: false });
  await waitFor(() => hook.sink.topics.index?.subjects[0]?.name === "General Awareness", "the save to bring the new syllabus");
  assert(contextCalls() <= before + 2, `one re-read for the save (plus one for the now-unknown id) — got ${contextCalls() - before}`);
});

// ─── Results ────────────────────────────────────────────────────────────────
await unmountAll();
__setQuestionTopicsTiming();
console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
try {
  rmSync(OUT, { force: true });
} catch {}
window.close();
// Timers armed by the components under test would keep Node alive; exit explicitly.
process.exit(failed > 0 ? 1 : 0);
