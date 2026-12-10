/**
 * custom-tests-kit.test.mjs — the custom-test UI kit (src/components/customTests/kit).
 *
 *   [1]  NumberField: typing 12, the clamp and its reason (4 s), digits only,
 *        "Whole numbers only." for a dot or a minus sign (it stays, no timer),
 *        an empty field keeps the number, press-and-hold (one step, then the
 *        repeat after 400 ms, stopping on pointerup, pointercancel, blur and
 *        at a bound), keyboard activation, arrow keys
 *   [2]  Pager: label, bounds, the max cap, go-to-page and its clamp, hidden
 *        for one page
 *   [3]  UndoStub: expiry, Undo, paused while hovered and while focused
 *   [4]  AnswerInput: the simulator's value shapes for all four families
 *        ("1", ["0","2"], "12", "Paris"), the whole row as target, refusals
 *        when locked or disabled
 *   [5]  VerdictOptions: right and chosen options from a letter key, an index
 *        key, an array key and an option-text key; numeric and text variants
 *   [6]  ResultTiles: numbers, the compact line, the accuracy tile
 *   [7]  LibraryTabs: today's row exactly without the third tab; labels,
 *        aria-current, the join line with it
 *   [8]  ShareButton: popover fallback without navigator.share (WhatsApp link,
 *        Copy link, "Link copied"), the share sheet when present, AbortError,
 *        NotAllowedError, a link made on first tap
 *   [9]  StudentOnly: absent (replace to the library), loading, off, creator,
 *        guest (login round trip), allowGuest, student
 *   [10] TestCard: buttons per state, badges, the meta and last lines, the menu
 *   [11] ExamPickerList: single, multi, the one-group rule, search over 12
 *   [12] QuestionBody: passage collapsed with its word count, maths, read-only
 *        options, no key anywhere
 *   [13] TimeControl, ModeCards, SlowHint, Notice
 *   [14] found in review
 *   [15] seen in a browser: no colour class Tailwind drops and no font-mono in any
 *        custom-test file, lucide marks, outline card buttons, hover only where it
 *        exists, NotFoundCard, the gate pages in the site chrome, 44 px targets
 *
 * Harness: the one from exam-groups-marketplace.test.mjs — an esbuild bundle
 * of the REAL kit sources (CSS imports stubbed), jsdom globals installed
 * before React DOM loads, React 18 roots without act(), so every assertion
 * waits for the DOM. Nothing here touches Supabase: the kit never imports it.
 * Skips with exit 0 when esbuild or jsdom is missing.
 * Run: node src/__tests__/custom-tests-kit.test.mjs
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
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild and jsdom)`);
  process.exit(0);
}

const BUNDLE = resolve(ROOT, ".custom-tests-kit-test-bundle.mjs");
const cleanBundle = () => {
  try { rmSync(BUNDLE, { force: true }); } catch {}
};
process.on("exit", cleanBundle);

// ─── Runner ─────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mounted = [];
let afterStep = async () => {};
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 20 s")), 20000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  } finally {
    clearTimeout(timer);
    await afterStep();
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m || "mismatch"}: expected ${y}, got ${x}`);
};

// ─── jsdom, before React DOM loads ──────────────────────────────────────────
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const { window } = dom;
for (const key of Object.getOwnPropertyNames(window)) {
  if (key in globalThis) continue;
  try {
    globalThis[key] = window[key];
  } catch {}
}
const FORCE = [
  "Event", "CustomEvent", "EventTarget", "UIEvent", "FocusEvent", "KeyboardEvent",
  "MouseEvent", "PointerEvent", "InputEvent", "CompositionEvent", "ClipboardEvent",
  "DragEvent", "WheelEvent", "AnimationEvent", "TransitionEvent", "MutationObserver",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Blob", "File",
  "FileReader", "FormData", "Node", "Element", "HTMLElement", "Text", "Document",
  "DocumentFragment", "Range", "Selection",
];
const forced = { window, document: window.document, navigator: window.navigator, localStorage: window.localStorage };
for (const k of FORCE) if (window[k] !== undefined) forced[k] = window[k];
for (const [k, v] of Object.entries(forced)) {
  Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
}
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
window.ResizeObserver ??= globalThis.ResizeObserver;
window.HTMLElement.prototype.scrollIntoView ??= function () {};
window.HTMLElement.prototype.hasPointerCapture ??= function () { return false; };
window.HTMLElement.prototype.releasePointerCapture ??= function () {};
// OptimizedImage passes fetchPriority, which React 18.3 does not know yet; that is not this suite's business.
const realError = console.error;
console.error = (...args) => {
  if (typeof args[0] === "string" && args[0].includes("React does not recognize") && args.includes("fetchPriority")) return;
  realError(...args);
};
const realWarn = console.warn;
console.warn = (...args) => {
  if (typeof args[0] === "string" && args[0].includes("React Router Future Flag Warning")) return;
  realWarn(...args);
};

// ─── Bundle: the real kit ───────────────────────────────────────────────────
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { createMemoryRouter, RouterProvider } from "react-router-dom";
      export * from "@/components/customTests/kit";
      export { React, createRoot, createMemoryRouter, RouterProvider };`,
    resolveDir: ROOT,
    loader: "tsx",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  outfile: BUNDLE,
  alias: { "@": resolve(ROOT, "src") },
  define: { "process.env.NODE_ENV": '"development"' },
  logLevel: "error",
  plugins: [
    {
      name: "no-css",
      setup(b) {
        b.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "no-css" }));
        b.onLoad({ filter: /.*/, namespace: "no-css" }, () => ({ contents: "", loader: "js" }));
      },
    },
    {
      // StudentOnly draws its pages in the site chrome (hub/PageShell). The site's
      // Navbar reads the session through Supabase and SEO writes <head>: neither is
      // the kit's business, so both are stand-ins that only say they were drawn.
      name: "site-chrome-stub",
      setup(b) {
        b.onResolve({ filter: /^@\/components\/(Navbar|SEO)$/ }, (args) => ({ path: args.path, namespace: "chrome-stub" }));
        b.onLoad({ filter: /Navbar$/, namespace: "chrome-stub" }, () => ({
          contents: `import { createElement } from "react"; export default function Navbar() { return createElement("nav", { "data-site-navbar": "" }); }`,
          loader: "js",
          resolveDir: ROOT,
        }));
        b.onLoad({ filter: /SEO$/, namespace: "chrome-stub" }, () => ({ contents: `export default function SEO() { return null; }`, loader: "js" }));
      },
    },
  ],
});
const K = await import(pathToFileURL(BUNDLE).href);
const { React, createRoot, createMemoryRouter, RouterProvider } = K;
const h = React.createElement;

afterStep = async () => {
  while (mounted.length) {
    const m = mounted.pop();
    try { m.root.unmount(); } catch {}
    try { m.dispose?.(); } catch {}
    m.container.remove();
  }
  await sleep(20);
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
};

// ─── DOM helpers ────────────────────────────────────────────────────────────
async function waitFor(pred, label, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v;
    try { v = pred(); } catch {}
    if (v) return v;
    await sleep(10);
  }
  throw new Error(`timed out waiting for: ${label}`);
}
const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const body = () => text(document.body);
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const button = (label) => $$("button").find((b) => text(b) === label || b.getAttribute("aria-label") === label);
function type(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
const pointer = (target, kind, init = {}) =>
  target.dispatchEvent(new window.PointerEvent(kind, { bubbles: true, cancelable: true, button: 0, pointerType: "touch", ...init }));
const keydown = (target, key) => target.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
/** A click as a keyboard or screen reader makes it: no pointer press before it. */
const keyClick = (target) => target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));

function mount(element) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(element);
  mounted.push({ container, root });
  return container;
}

/**
 * A controlled component in a parent that keeps its value, the way a screen
 * would. `changes` records every onChange; `api.set` changes props from outside.
 */
function controlled(Component, { initial, props = {}, valueProp = "value" }) {
  const changes = [];
  const api = {};
  function Harness() {
    const [value, setValue] = React.useState(initial);
    const [extra, setExtra] = React.useState(props);
    api.set = (next) => setExtra((p) => ({ ...p, ...next }));
    api.value = value;
    return h(Component, {
      ...extra,
      [valueProp]: value,
      onChange: (next) => {
        changes.push(next);
        setValue(next);
      },
    });
  }
  const container = mount(h(Harness));
  return { changes, api, container };
}

console.log("\ncustom-tests-kit.test.mjs");

// ─── [1] NumberField ────────────────────────────────────────────────────────
console.log("\n[1] NumberField");

const OVER = "Only 48 questions — set to 48.";
const UNDER = "You pinned 3, so at least 3.";
const mountNumber = (initial = 25, extra = {}) =>
  controlled(K.NumberField, {
    initial,
    props: { min: 3, max: 48, label: "How many questions", overMessage: OVER, underMessage: UNDER, ...extra },
  });
const field = () => $('input[role="spinbutton"]');
const plus = () => button("Increase How many questions");
const minus = () => button("Decrease How many questions");
const why = () => text($('p[role="status"]'));

await step("typing 12 sets 12 on blur, with no message; the field is a numeric text field, 48 px buttons either side", async () => {
  const { changes } = mountNumber();
  const input = await waitFor(field, "the field");
  eq([input.type, input.getAttribute("inputmode"), input.getAttribute("pattern")], ["text", "numeric", "[0-9]*"]);
  assert(/\bh-12\b/.test(plus().className) && /\bw-12\b/.test(plus().className), `48 px + button: ${plus().className}`);
  assert(/\bh-12\b/.test(minus().className), "48 px − button");
  assert(/tabular-nums/.test(input.className), "tabular digits");
  input.focus();
  type(input, "12");
  eq(changes, [], "nothing is committed while typing");
  input.blur();
  await waitFor(() => changes.length === 1, "the commit on blur");
  eq(changes, [12]);
  await waitFor(() => field().value === "12", "the field shows 12");
  eq(why(), "", "an in-bounds number says nothing");
  eq(field().getAttribute("aria-valuenow"), "12");
});

await step("over the max: clamped on Enter, the reason under it, gone after 4 s", async () => {
  const { changes } = mountNumber();
  const input = await waitFor(field, "the field");
  input.focus();
  type(input, "80");
  keydown(input, "Enter");
  await waitFor(() => changes.length === 1, "the commit on Enter");
  eq(changes, [48]);
  await waitFor(() => why() === OVER, `the reason (got “${why()}”)`);
  eq(field().value, "48", "the field shows what it was set to while still focused");
  await sleep(3500);
  eq(why(), OVER, "still there at 3.5 s");
  await waitFor(() => why() === "", "gone after 4 s", 1500);
});

// A Hindi keyboard's number pad can type Devanagari digits (H10): २५ is 25, not nothing.
await step("digits typed in Devanagari or Arabic-Indic are read as numbers", async () => {
  const { changes } = mountNumber(10);
  const input = await waitFor(field, "the field");
  input.focus();
  type(input, "२५");
  await waitFor(() => field().value === "25", `shown as 25 while typing (got “${field().value}”)`);
  input.blur();
  await waitFor(() => changes.length === 1, "the commit on blur");
  eq(changes, [25]);
  input.focus();
  type(input, "٣٠");
  input.blur();
  await waitFor(() => changes.length === 2, "the second commit");
  eq(changes, [25, 30], "Arabic-Indic digits too");
});

await step("under the min: clamped on blur with its own reason; letters never get in; an emptied field keeps the number", async () => {
  const { changes } = mountNumber();
  const input = await waitFor(field, "the field");
  input.focus();
  type(input, "1");
  input.blur();
  await waitFor(() => changes.length === 1, "commit");
  eq(changes, [3]);
  await waitFor(() => why() === UNDER, "the under reason");

  input.focus();
  type(input, "4a5");
  await waitFor(() => field().value === "45", `digits only (got “${field().value}”)`);
  type(input, "");
  input.blur();
  await sleep(30);
  eq(changes, [3], "an empty field is not a request for anything");
  await waitFor(() => field().value === "3", "the number it had");
});

// Typing 7.5 used to leave 75 with no word (H20). The owner's ruling, 2026-12-06: say it, and the line stays there.
const WHOLE = "Whole numbers only.";

await step("a dot is dropped but said — “Whole numbers only.” — and that line stays: through a clamp's 4 s, and after", async () => {
  const { changes } = mountNumber(25);
  const input = await waitFor(field, "the field");
  input.focus();
  type(input, "7");
  await sleep(30);
  eq(why(), "", "a digit says nothing");
  type(input, "4a");
  await sleep(30);
  eq([field().value, why()], ["4", ""], "a letter is dropped without a word, as before");
  type(input, "7.");
  await waitFor(() => why() === WHOLE, `the line (got “${why()}”)`);
  eq(field().value, "7", "the dot itself does not get in");
  eq(field().getAttribute("aria-describedby"), $('p[role="status"]').id, "the field is described by the line");
  type(input, "75"); // the 5 of 7.5 lands after the 7
  await sleep(30);
  eq([field().value, why()], ["75", WHOLE], "typing on keeps the line");
  input.blur();
  await waitFor(() => changes.length === 1, "the commit on blur");
  eq(changes, [48], "75 is over the most");
  await waitFor(() => why() === OVER, `the clamp's reason shows over it (got “${why()}”)`);
  // By now the line is itself more than 4 s old: a timer on it would have taken it with the clamp's reason.
  await waitFor(() => why() === WHOLE, "the line again once the clamp's 4 s are over", 6000);
  await sleep(300);
  eq(why(), WHOLE, "and it stays");
});

await step("the line goes when the number is corrected: typed over, deleted, Escape, an arrow key, + — and a minus sign says it too", async () => {
  const { api } = mountNumber(25, { max: 300 });
  const input = await waitFor(field, "the field");
  input.focus();
  type(input, "7.");
  type(input, "75");
  input.blur();
  await waitFor(() => api.value === 75, "75 kept");
  eq(why(), WHOLE, "the line is under the 75 she did not mean");
  input.focus();
  await sleep(30);
  eq(why(), WHOLE, "coming back to the field does not take it away");
  type(input, "7"); // the field selects itself on focus: this types over the 75
  await waitFor(() => why() === "", "gone when she types over it");
  input.blur();
  await waitFor(() => api.value === 7, "7 kept");

  input.focus();
  type(input, "-3");
  await waitFor(() => why() === WHOLE, "a minus sign says it too");
  eq(field().value, "3", "the minus sign does not get in");
  type(input, "");
  await waitFor(() => why() === "", "gone when she deletes what was left");

  type(input, "1.");
  await waitFor(() => why() === WHOLE, "said again");
  keydown(input, "Escape");
  await waitFor(() => why() === "", "gone on Escape");
  eq(field().value, "7", "Escape puts back the number there was");

  type(input, "9.");
  await waitFor(() => why() === WHOLE, "said again");
  keydown(input, "ArrowUp");
  await waitFor(() => why() === "", "gone on an arrow key");
  await waitFor(() => api.value === 8, "one up from the number there was");
  input.blur();

  input.focus();
  type(input, "4.");
  type(input, "45");
  input.blur();
  await waitFor(() => api.value === 45, "45 kept");
  eq(why(), WHOLE);
  keyClick(plus());
  await waitFor(() => api.value === 46, "+ steps");
  await waitFor(() => why() === "", "gone when + changes the number");
});

await step("the line also goes when the page changes the number; a parent with no reason to give does not blank it", async () => {
  let setValue;
  function Harness() {
    const [value, set] = React.useState(25);
    setValue = set;
    return h(K.NumberField, { value, min: 1, max: 300, label: "How many questions", onChange: set });
  }
  mount(h(Harness));
  const input = await waitFor(field, "the field");
  input.focus();
  type(input, "7.");
  type(input, "75");
  input.blur();
  await waitFor(() => field().value === "75", "75 kept");
  eq(why(), WHOLE);
  setValue(75);
  await sleep(40);
  eq(why(), WHOLE, "the same number again changes nothing");
  setValue(40);
  await waitFor(() => why() === "", "gone when the page sets another number");
  await afterStep();

  // The section rows pass underMessage="" (no reason to give): that must not hide the line for 4 s.
  const { changes } = mountNumber(25, { underMessage: "" });
  const second = await waitFor(field, "the field");
  second.focus();
  type(second, "-1");
  second.blur();
  await waitFor(() => changes.length === 1, "the commit");
  eq(changes, [3], "1 is under the least");
  await sleep(60);
  eq(why(), WHOLE, "still said");
});

await step("press-and-hold with a mouse: one step at once, nothing more before 400 ms, then a repeat every 120 ms until pointerup", async () => {
  const { changes } = mountNumber(10);
  await waitFor(plus, "the + button");
  pointer(plus(), "pointerdown", { pointerType: "mouse" });
  await waitFor(() => changes.length === 1, "the first step");
  eq(changes, [11], "one step on press");
  await sleep(250);
  eq(changes.length, 1, "no repeat before 400 ms");
  await sleep(500); // ~750 ms in: the repeat has run a few times
  // A loaded machine runs timers late, never early: wait for the repeats rather
  // than count them at a fixed moment (the "nothing before 400 ms" check above
  // is the one a slow timer cannot fake).
  await waitFor(() => changes.length >= 3, `repeating after 400 ms (${changes.length} steps: ${JSON.stringify(changes)})`);
  window.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true }));
  const atRelease = changes.length;
  await sleep(400);
  eq(changes.length, atRelease, "stopped on pointerup");
  eq(changes, Array.from({ length: atRelease }, (_, i) => 11 + i), "each step is one up from the last, never from a stale value");
  // The click a browser sends after a pointer press must not step a second time.
  plus().dispatchEvent(new window.MouseEvent("click", { bubbles: true, detail: 1 }));
  await sleep(30);
  eq(changes.length, atRelease, "the click after a press is not a second step");
});

// A finger on − or + may be the start of a scroll; the browser only says so later, with pointercancel (H11).
await step("a finger: a still tap steps once, on the lift; a scroll that starts on − or + changes nothing", async () => {
  const { changes } = mountNumber(10);
  await waitFor(plus, "the + button");
  pointer(plus(), "pointerdown", { clientX: 100, clientY: 300 });
  await sleep(80);
  eq(changes, [], "nothing on the press itself: it may be a scroll");
  pointer(plus(), "pointerup", { clientX: 101, clientY: 302 });
  await waitFor(() => changes.length === 1, "the step on the lift");
  eq(changes, [11], "one step");
  plus().dispatchEvent(new window.MouseEvent("click", { bubbles: true, detail: 1 }));
  await sleep(30);
  eq(changes, [11], "the click after the tap is not a second step");
  // The thumb goes down on −, then the page scrolls: the browser cancels the pointer.
  pointer(minus(), "pointerdown", { clientX: 40, clientY: 300 });
  await sleep(120);
  pointer(minus(), "pointercancel");
  await sleep(500);
  eq(changes, [11], "a cancelled press (a scroll) changes nothing, even past the hold delay");
  // A thumb that moves on the button before the browser decides is scrolling too.
  pointer(minus(), "pointerdown", { clientX: 40, clientY: 300 });
  pointer(minus(), "pointermove", { clientX: 40, clientY: 260 });
  pointer(minus(), "pointerup", { clientX: 40, clientY: 80 });
  await sleep(500);
  eq(changes, [11], "a moved press changes nothing");
});

await step("a finger held still: the first step at 400 ms, then the repeat, until it lifts", async () => {
  const { changes } = mountNumber(10);
  await waitFor(plus, "the + button");
  pointer(plus(), "pointerdown", { clientX: 100, clientY: 300 });
  await sleep(250);
  eq(changes, [], "nothing before 400 ms");
  await waitFor(() => changes.length >= 3, `the hold steps, then repeats (${changes.length})`);
  pointer(plus(), "pointerup", { clientX: 100, clientY: 300 });
  const atRelease = changes.length;
  await sleep(400);
  eq(changes.length, atRelease, "stopped on the lift, with no extra step for it");
  eq(changes, Array.from({ length: atRelease }, (_, i) => 11 + i), "one up from the last each time");
});

await step("the hold also stops on pointercancel and on blur", async () => {
  const { changes } = mountNumber(10);
  await waitFor(minus, "the − button");
  pointer(minus(), "pointerdown");
  await sleep(700);
  pointer(minus(), "pointercancel");
  let n = changes.length;
  assert(n >= 2, `it was repeating (${n})`);
  await sleep(350);
  eq(changes.length, n, "stopped on pointercancel");

  plus().focus();
  pointer(plus(), "pointerdown");
  await sleep(700);
  plus().blur();
  n = changes.length;
  await sleep(350);
  eq(changes.length, n, "stopped on blur");
});

await step("the hold stops at a bound and says why; the bound button stays focusable (aria-disabled)", async () => {
  const { changes } = mountNumber(45);
  await waitFor(plus, "the + button");
  pointer(plus(), "pointerdown");
  await sleep(1000);
  window.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true }));
  eq(changes, [46, 47, 48], "up to the max and no further");
  await waitFor(() => why() === OVER, "the reason at the bound");
  await waitFor(() => plus().getAttribute("aria-disabled") === "true", "+ marked unavailable");
  assert(!plus().disabled, "not disabled: focus would drop to the page");
});

await step("keyboard: a click with no pointer press steps once; arrows, Home and End on the field", async () => {
  const { changes } = mountNumber(20);
  await waitFor(plus, "the + button");
  keyClick(plus());
  await waitFor(() => changes.length === 1, "one step");
  keyClick(minus());
  await waitFor(() => changes.length === 2, "and back");
  eq(changes, [21, 20]);
  const input = field();
  input.focus();
  keydown(input, "ArrowUp");
  keydown(input, "End");
  await waitFor(() => changes.length === 4, "arrow and End");
  eq(changes.slice(2), [21, 48]);
  keydown(input, "Home");
  await waitFor(() => changes.length === 5, "Home");
  eq(changes[4], 3);
});

// ─── [2] Pager ──────────────────────────────────────────────────────────────
console.log("\n[2] Pager");

function mountPager(props) {
  const pages = [];
  const api = {};
  function Harness() {
    const [page, setPage] = React.useState(props.page ?? 1);
    api.page = page;
    return h(K.Pager, { label: "Question pages", ...props, page, onPage: (p) => { pages.push(p); setPage(p); } });
  }
  mount(h(Harness));
  return { pages, api };
}
const pageLabel = () => text($$("nav button")[1]);

await step("a labelled nav: Prev / Page x of y / Next; Prev off on page 1, Next off on the last", async () => {
  const { pages } = mountPager({ page: 1, pages: 3 });
  const nav = await waitFor(() => $('nav[aria-label="Question pages"]'), "the nav");
  eq(pageLabel(), "Page 1 of 3");
  assert(button("Previous page").disabled, "Prev off on page 1");
  button("Next page").click();
  await waitFor(() => pageLabel() === "Page 2 of 3", "page 2");
  button("Next page").click();
  await waitFor(() => pageLabel() === "Page 3 of 3", "page 3");
  assert(button("Next page").disabled, "Next off on the last page");
  button("Previous page").click();
  await waitFor(() => pageLabel() === "Page 2 of 3", "back to 2");
  eq(pages, [2, 3, 2]);
  assert(nav.contains(button("Previous page")), "inside the nav");
});

await step("the cap: 150 pages with max 100 count to 100 and stop there", async () => {
  mountPager({ page: 100, pages: 150, max: 100 });
  await waitFor(() => pageLabel() === "Page 100 of 100", `capped label (got ${pageLabel()})`);
  assert(button("Next page").disabled, "no page 101");
});

await step("go to page: the label opens a box; 5 goes to 5, 999 to the last page, nothing typed goes nowhere", async () => {
  const { pages } = mountPager({ page: 2, pages: 7 });
  await waitFor(() => pageLabel() === "Page 2 of 7", "the label");
  $$("nav button")[1].click();
  const input = await waitFor(() => $('input[inputmode="numeric"]'), "the go-to box");
  eq(text($(`label[for="${input.id}"]`)), "Go to page");
  eq(input.value, "2", "opens on the current page");
  type(input, "5");
  button("Go").click();
  await waitFor(() => pageLabel() === "Page 5 of 7", "page 5");
  await waitFor(() => !$('input[inputmode="numeric"]'), "the box closed");

  $$("nav button")[1].click();
  type(await waitFor(() => $('input[inputmode="numeric"]'), "the box again"), "999");
  button("Go").click();
  await waitFor(() => pageLabel() === "Page 7 of 7", "clamped to the last page");

  $$("nav button")[1].click();
  type(await waitFor(() => $('input[inputmode="numeric"]'), "the box a third time"), "");
  button("Go").click();
  await sleep(30);
  eq(pages, [5, 7], "an empty box changes nothing");
});

await step("one page: no pager at all", async () => {
  mountPager({ page: 1, pages: 1 });
  await sleep(30);
  assert(!$("nav"), "nothing to page through");
});

// ─── [3] UndoStub ───────────────────────────────────────────────────────────
console.log("\n[3] UndoStub");

function mountStub(ttl) {
  const log = [];
  mount(h(K.UndoStub, { label: "Removed Year 2024", ttl, onUndo: () => log.push("undo"), onExpire: () => log.push("expire") }));
  return log;
}
const stub = () => $("[data-paused]");

await step("it says what went, offers Undo, and goes by itself after its time", async () => {
  const log = mountStub(250);
  await waitFor(stub, "the stub");
  assert(/\bh-8\b/.test(stub().className), "32 px tall");
  assert(body().includes("Removed Year 2024"), "the label");
  assert(button("Undo"), "Undo");
  await waitFor(() => !stub(), "gone after the ttl", 1500);
  eq(log, ["expire"]);
});

await step("Undo restores (onUndo once) and the stub never expires afterwards", async () => {
  const log = mountStub(200);
  (await waitFor(() => button("Undo"), "Undo")).click();
  await waitFor(() => !stub(), "gone");
  await sleep(350);
  eq(log, ["undo"]);
});

await step("hovered, the clock stops; let go, it finishes what was left", async () => {
  const log = mountStub(300);
  const el = await waitFor(stub, "the stub");
  await sleep(100);
  el.dispatchEvent(new window.PointerEvent("pointerover", { bubbles: true, relatedTarget: document.body }));
  await waitFor(() => stub()?.dataset.paused === "true", "paused");
  await sleep(500);
  assert(stub(), "still there well past its time");
  eq(log, []);
  el.dispatchEvent(new window.PointerEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
  await waitFor(() => stub()?.dataset.paused === "false", "running again");
  const t0 = Date.now();
  await waitFor(() => !stub(), "gone after the rest", 1500);
  const rest = Date.now() - t0;
  assert(rest < 300, `only the remainder ran (${rest} ms), not a fresh 300 ms`);
  eq(log, ["expire"]);
});

await step("focused (a keyboard or screen-reader user on Undo), the clock stops", async () => {
  const log = mountStub(200);
  const undo = await waitFor(() => button("Undo"), "Undo");
  undo.focus();
  await waitFor(() => stub()?.dataset.paused === "true", "paused on focus");
  await sleep(400);
  assert(stub(), "still there");
  undo.blur();
  await waitFor(() => !stub(), "gone after blur", 1500);
  eq(log, ["expire"]);
});

/** A finger's tap: down, then the click a browser sends for it (detail 1). */
const tap = (target) => {
  pointer(target, "pointerdown");
  target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
};

await step("Undo ignores a tap that came down within 400 ms of the stub appearing (a double tap's second half, R3); the keyboard is never held back", async () => {
  // Every stub appears where the finger just was: "Put all back" turns into "Put all back · Undo" in place.
  const log = mountStub(5000);
  const undo = await waitFor(() => button("Undo"), "Undo");
  tap(undo);
  await sleep(30);
  eq(log, [], "the second tap of a double tap does not undo what the first did");
  assert(stub(), "the stub stays");
  keyClick(undo);
  await waitFor(() => !stub(), "Enter or a screen reader's tap undoes at once");
  eq(log, ["undo"]);
  const later = mountStub(5000);
  const undo2 = await waitFor(() => button("Undo"), "Undo");
  await sleep(K.SETTLE_MS + 50);
  tap(undo2);
  await waitFor(() => later.length === 1, "a deliberate tap after 400 ms undoes");
});

await step("the tap guard starts when the guarded thing is put on the screen, not when the state that opens it changed (R3)", async () => {
  // A drawer's choices are drawn a frame or more after "open" on a slow phone (64-69 ms in Chrome at 360).
  const log = [];
  function Late() {
    const guard = K.useTapGuard("open");
    const [shown, setShown] = React.useState(false);
    React.useEffect(() => {
      const t = setTimeout(() => setShown(true), 250);
      return () => clearTimeout(t);
    }, []);
    return shown ? h("button", { ...guard, type: "button", onClick: () => log.push("chose") }, "Section 2") : null;
  }
  mount(h(Late));
  const choice = await waitFor(() => button("Section 2"), "drawn 250 ms after open");
  await sleep(200); // 450 ms after "open", 200 ms after it was drawn
  tap(choice);
  await sleep(20);
  eq(log, [], "a tap 200 ms after the choice appeared does nothing");
  await sleep(K.SETTLE_MS);
  tap(choice);
  await waitFor(() => log.length === 1, "a tap once it has settled chooses");
});

await step("a surface still sliding in holds pointer taps until it stops, then nothing more (R3, vaul's 500 ms slide)", async () => {
  const log = [];
  let land = () => {};
  const finished = new Promise((r) => (land = r));
  const real = window.HTMLElement.prototype.getAnimations;
  window.HTMLElement.prototype.getAnimations = function () {
    return this.hasAttribute("data-vaul-drawer") ? [{ playState: "running", finished }] : [];
  };
  try {
    function Drawer() {
      const guard = K.useTapGuard("open");
      return h("div", { "data-vaul-drawer": "" }, h("button", { ...guard, type: "button", onClick: () => log.push("chose") }, "Section 3"));
    }
    mount(h(Drawer));
    const choice = await waitFor(() => button("Section 3"), "the choice");
    await sleep(K.SETTLE_MS + 100);
    tap(choice);
    await sleep(20);
    eq(log, [], "past 400 ms, but the drawer is still moving under the finger");
    land();
    await sleep(20);
    tap(choice);
    await waitFor(() => log.length === 1, "once it has stopped, a tap chooses at once");
    keyClick(choice);
    eq(log.length, 2, "the keyboard is never held back");
  } finally {
    if (real) window.HTMLElement.prototype.getAnimations = real;
    else delete window.HTMLElement.prototype.getAnimations;
  }
});

// ─── [4] AnswerInput ────────────────────────────────────────────────────────
console.log("\n[4] AnswerInput");

const Q = (family, extra = {}) => ({
  id: `q-${family}`,
  family,
  options: family === "single" || family === "multi" ? ["KRWUH", "KRXVH", "JRXUH", "KRWVH"] : null,
  option_image_urls: null,
  ...extra,
});
const mountAnswer = (family, initial, props = {}) =>
  controlled(K.AnswerInput, { initial, props: { question: Q(family), label: "Question 13", ...props } });
const optionInputs = () => $$('input[type="radio"], input[type="checkbox"]');

await step("single: radio rows; a pick is the option index as a string, exactly the simulator's shape", async () => {
  const { changes } = mountAnswer("single", undefined);
  await waitFor(() => optionInputs().length === 4, "four rows");
  const group = $('[role="radiogroup"]');
  eq(group.getAttribute("aria-label"), "Question 13");
  const rows = $$("label");
  assert(rows.every((r) => /min-h-\[52px\]/.test(r.className)), "every row at least 52 px");
  rows[1].click(); // the whole row is the target, not the hidden input
  await waitFor(() => changes.length === 1, "a pick");
  eq(changes, ["1"]);
  optionInputs()[3].click();
  await waitFor(() => changes.length === 2, "a second pick");
  eq(changes, ["1", "3"]);
  await waitFor(() => optionInputs()[3].checked && !optionInputs()[1].checked, "one at a time");
  assert(text(rows[1]).startsWith("B"), `rows carry their letter: ${text(rows[1])}`);
});

await step("multi: tick rows; an array of index strings in tick order, an untick removes one", async () => {
  const { changes } = mountAnswer("multi", undefined);
  await waitFor(() => optionInputs().length === 4, "four rows");
  assert($('[role="group"]'), "a group, not a radiogroup");
  $$("label")[2].click();
  await waitFor(() => changes.length === 1, "first tick");
  $$("label")[0].click();
  await waitFor(() => changes.length === 2, "second tick");
  $$("label")[2].click();
  await waitFor(() => changes.length === 3, "untick");
  eq(changes, [["2"], ["2", "0"], ["0"]]);
});

await step("numeric: a string as typed, letters kept out, ± for the keypad with no minus", async () => {
  const { changes } = mountAnswer("numeric", "");
  const input = await waitFor(() => $('input[inputmode="decimal"]'), "the number field");
  type(input, "12");
  await waitFor(() => changes.length === 1, "typed");
  type(input, "1a2.5");
  await waitFor(() => changes.length === 2, "typed again");
  button("Switch between positive and negative").click();
  await waitFor(() => changes.length === 3, "sign");
  eq(changes, ["12", "12.5", "-12.5"]);
  type(input, "");
  await waitFor(() => changes.length === 4, "cleared");
  eq(changes[3], "", "a cleared field is an empty string, which hasAnswer treats as no answer");
});

await step("text: a string, as typed", async () => {
  const { changes } = mountAnswer("text", null);
  const input = await waitFor(() => $('input[type="text"]'), "the text field");
  eq(input.getAttribute("inputmode"), "text");
  type(input, "Paris");
  await waitFor(() => changes.length === 1, "typed");
  eq(changes, ["Paris"]);
  // Under the server's 2,000-character limit even fully escaped: a longer answer would be dropped from a save unseen.
  eq(input.maxLength, 500, "the field takes at most 500 characters");
});

await step("locked: the answer stays on show and nothing changes it, in any family", async () => {
  const single = mountAnswer("single", "1", { locked: true });
  await waitFor(() => optionInputs().length === 4, "rows");
  $$("label")[2].click();
  await sleep(40);
  eq(single.changes, [], "no pick while locked");
  assert(optionInputs()[1].checked && !optionInputs()[2].checked, "the locked answer still shown");
  eq($('[role="radiogroup"]').getAttribute("aria-readonly"), "true");
  await afterStep();

  const multi = mountAnswer("multi", ["0"], { locked: true });
  await waitFor(() => optionInputs().length === 4, "rows");
  $$("label")[3].click();
  await sleep(40);
  eq(multi.changes, []);
  assert(optionInputs()[0].checked && !optionInputs()[3].checked, "unchanged");
  await afterStep();

  const numeric = mountAnswer("numeric", "7", { locked: true });
  const input = await waitFor(() => $('input[inputmode="decimal"]'), "field");
  assert(input.readOnly, "read-only");
  type(input, "9");
  button("Switch between positive and negative").click();
  await sleep(40);
  eq(numeric.changes, []);
});

await step("disabled: greyed, inert", async () => {
  const { changes } = mountAnswer("single", undefined, { disabled: true });
  await waitFor(() => optionInputs().length === 4, "rows");
  assert(optionInputs().every((i) => i.disabled), "inputs disabled");
  $$("label")[0].click();
  await sleep(40);
  eq(changes, []);
});

// ─── [5] VerdictOptions ─────────────────────────────────────────────────────
console.log("\n[5] VerdictOptions");

/** Each row as [its words, "right" | "wrong" | null for the "Your answer" tag's tone]. */
function verdictRows() {
  return $$("ol > li").map((li) => {
    // A tag is the span that carries its own glyph.
    const tags = [...li.querySelectorAll("span")].filter((s) => s.querySelector(":scope > svg"));
    const words = tags.map(text);
    const mine = tags.find((s) => text(s) === "Your answer");
    const tone = mine ? (/152_69%/.test(mine.className) ? "right" : /0_72%/.test(mine.className) ? "wrong" : "?") : null;
    return [words, tone];
  });
}

await step("a LETTER key (\"B\") and a wrong pick (\"2\"): B is the Answer, C is Your answer in red", async () => {
  mount(h(K.VerdictOptions, { question: Q("single"), answer: "2", correct: "B" }));
  await waitFor(() => $$("ol > li").length === 4, "rows");
  eq(verdictRows(), [[[], null], [["Answer"], null], [["Your answer"], "wrong"], [[], null]]);
  const rows = $$("ol > li");
  assert(/ring-\[hsl\(152_69%_31%\)\]/.test(rows[1].className), `the answer row is green: ${rows[1].className}`);
  assert(/ring-\[hsl\(0_84%_60%\)\]/.test(rows[2].className), `the wrong pick has a red border: ${rows[2].className}`);
  assert($$("svg", rows[1]).length >= 1 && $$("svg", rows[2]).length >= 1, "glyphs, not colour alone");
});

await step("an INDEX key (1, a number) and the same pick (\"1\"): one row, ONE tag (it is the answer), green", async () => {
  mount(h(K.VerdictOptions, { question: Q("single"), answer: "1", correct: 1 }));
  await waitFor(() => $$("ol > li").length === 4, "rows");
  // "Your answer" over "Answer" on one row said the same thing twice and squeezed the option text.
  eq(verdictRows(), [[[], null], [["Your answer"], "right"], [[], null], [[], null]]);
});

await step("the tag sits under the option text below 640 px and beside it from 640 (a long option keeps the row)", async () => {
  mount(h(K.VerdictOptions, { question: Q("single"), answer: "2", correct: "B" }));
  await waitFor(() => $$("ol > li").length === 4, "rows");
  const row = $$("ol > li")[2];
  const column = [...row.children].find((c) => c.querySelector("svg") && /flex-col/.test(c.className));
  assert(column, `the option text and its tag share one column: ${row.innerHTML.slice(0, 300)}`);
  assert(/\bflex-1\b/.test(column.className) && /\bmin-w-0\b/.test(column.className) && /sm:flex-row/.test(column.className), `stacked below sm, side by side from sm: ${column.className}`);
  assert(/0_84%_60%\/0\.06/.test(row.className), `the wrong pick is tinted red, not plain white: ${row.className}`);
});

await step("an ARRAY key ([0, \"C\"]) on a multi question with picks [\"0\",\"3\"]: A both, C Answer, D Your answer", async () => {
  mount(h(K.VerdictOptions, { question: Q("multi"), answer: ["0", "3"], correct: [0, "C"] }));
  await waitFor(() => $$("ol > li").length === 4, "rows");
  eq(verdictRows(), [[["Your answer"], "right"], [[], null], [["Answer"], null], [["Your answer"], "wrong"]]);
});

await step("an option-TEXT key (\"KRXVH\") and no answer: B is the Answer, nothing is Your answer", async () => {
  mount(h(K.VerdictOptions, { question: Q("single"), answer: undefined, correct: "KRXVH" }));
  await waitFor(() => $$("ol > li").length === 4, "rows");
  eq(verdictRows(), [[[], null], [["Answer"], null], [[], null], [[], null]]);
});

await step("numeric and text: \"Your answer 12 · Answer 15\", the server's verdict decides the colour, a skip says so", async () => {
  mount(h(K.VerdictOptions, { question: Q("numeric"), answer: "12", correct: "15", verdict: "wrong" }));
  await waitFor(() => body().includes("Your answer 12"), "your answer");
  assert(body().includes("Answer 15"), body());
  await afterStep();

  // No verdict: normalizeAnswerText, so 15.0 is 15.
  mount(h(K.VerdictOptions, { question: Q("numeric"), answer: "15.0", correct: ["15"] }));
  await waitFor(() => body().includes("Your answer 15.0"), "your answer");
  const mine = $$("span").find((s) => text(s) === "Your answer");
  assert(/152_69%/.test(mine.className), `15.0 is right against 15: ${mine.className}`);
  await afterStep();

  mount(h(K.VerdictOptions, { question: Q("text"), answer: "", correct: "Paris", verdict: "skipped" }));
  await waitFor(() => body().includes("Not answered"), "a skip");
  assert(body().includes("Answer Paris"), body());
});

// ─── [6] ResultTiles ────────────────────────────────────────────────────────
console.log("\n[6] ResultTiles");

await step("three tiles: a lucide mark on the numeral's centre, the number in Inter 36 bold, the word; green, red, grey", async () => {
  mount(h(K.ResultTiles, { correct: 17, wrong: 5, skipped: 3 }));
  await waitFor(() => body().includes("Correct"), "tiles");
  const tiles = $$(".grid > div");
  eq(tiles.map(text), ["17Correct", "5Wrong", "3Skipped"], "number + word (the mark is an icon, not a typed ✓ ✗ –)");
  eq(tiles.map((t) => [...t.querySelectorAll("svg")].map((g) => (g.getAttribute("class") || "").match(/lucide-(check|x|minus)\b/)?.[1])), [["check"], ["x"], ["minus"]], "Check, X, Minus");
  assert(!/[✓✗]/.test(body()), "no typed marks: no loaded font has them");
  const numbers = $$(".grid > div > p:first-child");
  assert(numbers.every((p) => !/font-(display|mono)/.test(p.className) && /text-\[36px\]/.test(p.className) && /font-bold/.test(p.className) && /tabular-nums/.test(p.className)), "Inter 36 bold, tabular");
  assert(numbers.every((p) => /\bitems-center\b/.test(p.className) && /leading-none/.test(p.className)), "the mark sits on the numeral's optical centre, not its baseline");
  assert(/hsl\(152_69%_31%\/0\.07\)/.test(tiles[0].className) && /hsl\(0_84%_60%\/0\.06\)/.test(tiles[1].className), `tints with the alpha inside the colour: ${tiles[0].className}`);
  assert(!/bg-muted/.test(tiles[2].className), "Skipped is the quietest tile: no tint");
  assert(/152_69%/.test(numbers[0].className) && /0_72%/.test(numbers[1].className) && /muted-foreground/.test(numbers[2].className), "green, red, grey");
  assert(!body().includes("Accuracy"), "no accuracy tile unless asked");
});

await step("compact: ✓17 ✗5 –3 on one line as icons, read as words, never in the code font", async () => {
  mount(h(K.ResultTiles, { correct: 17, wrong: 5, skipped: 3, compact: true }));
  await waitFor(() => body().includes("17 correct"), "compact");
  eq(text($(".sr-only")), "17 correct, 5 wrong, 3 skipped");
  const marks = $$("span[aria-hidden='true']");
  eq(marks.map(text), ["17", "5", "3"]);
  eq(marks.map((m) => (m.querySelector("svg")?.getAttribute("class") || "").match(/lucide-(check|x|minus)\b/)?.[1]), ["check", "x", "minus"]);
  const line = marks[0].parentElement;
  assert(!/font-mono/.test(line.className) && /tabular-nums/.test(line.className) && /whitespace-nowrap/.test(line.className), line.className);
});

await step("accuracy: a fourth tile from 768 px; none answered shows a dash", async () => {
  mount(h(K.ResultTiles, { correct: 17, wrong: 5, skipped: 3, accuracy: 77 }));
  await waitFor(() => body().includes("Accuracy"), "the tile");
  const tile = $$(".grid > div")[3];
  eq(text(tile), "77%Accuracy");
  assert(/hidden/.test(tile.className) && /md:flex/.test(tile.className), "hidden below 768");
  await afterStep();
  mount(h(K.ResultTiles, { correct: 0, wrong: 0, skipped: 3, accuracy: null }));
  await waitFor(() => body().includes("Accuracy"), "the tile");
  assert(text($$(".grid > div")[3]).startsWith("–"), "a dash, not 0% or NaN%");
});

// ─── [7] LibraryTabs ────────────────────────────────────────────────────────
console.log("\n[7] LibraryTabs");

// The row as Marketplace.tsx drew it before custom tests (b016acd, lines 739-763).
const TODAY_ROW = "flex flex-wrap items-center justify-between gap-3 mb-6";
const TODAY_TRACK = "flex items-center gap-1 p-1 bg-muted/50 rounded-xl w-fit border border-border/50";
const TODAY_TAB = "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200";
const TODAY_ON = "bg-background text-foreground shadow-sm border border-border/60";
const TODAY_OFF = "text-muted-foreground hover:text-foreground";
const squash = (s) => s.replace(/\s+/g, " ").trim();

await step("showCustom false: today's two tabs, class for class, with the join button on the same line", async () => {
  const picks = [];
  const container = mount(h(K.LibraryTabs, { active: "mock", onSelect: (t) => picks.push(t), showCustom: false, joinSlot: h("button", { type: "button" }, "Join with code") }));
  await waitFor(() => $$("button", container).length === 3, "two tabs and join");
  const row = container.firstElementChild;
  eq(squash(row.className), TODAY_ROW);
  eq(squash(row.firstElementChild.className), TODAY_TRACK);
  const tabs = $$("button", row.firstElementChild);
  eq(tabs.map(text), ["Mock Exams", "My Live Exams"]);
  eq(squash(tabs[0].className), `${TODAY_TAB} ${TODAY_ON}`);
  eq(squash(tabs[1].className), `${TODAY_TAB} ${TODAY_OFF}`);
  eq(text(row.lastElementChild), "Join with code", "join is a direct child of the row, as today");
  tabs[1].click();
  await waitFor(() => picks.length === 1, "select");
  eq(picks, ["live"]);
});

await step("showCustom true: three tabs; short labels until the full row fits (696 px with Join); 44 px equal thirds; the current one marked", async () => {
  const picks = [];
  const container = mount(h(K.LibraryTabs, { active: "custom", onSelect: (t) => picks.push(t), showCustom: true, joinSlot: h("button", { type: "button" }, "Join with code") }));
  await waitFor(() => $$("button", container).length === 4, "three tabs and join");
  const track = container.firstElementChild.firstElementChild;
  const tabs = $$("button", track);
  eq(tabs.length, 3);
  // The full row measured 465 px of tabs + 12 + 155 px of Join in Chrome: with the library's 24 px
  // gutters it fits from 680 px. At 400 (the first version) the library scrolled sideways at 412.
  const short = (b) => [...b.querySelectorAll("span")].find((s) => /min-\[696px\]:hidden/.test(s.className));
  const long = (b) => [...b.querySelectorAll("span")].find((s) => /\bhidden\b/.test(s.className) && /min-\[696px\]:inline/.test(s.className));
  eq([text(short(tabs[1])), text(long(tabs[1]))], ["Live Exams", "My Live Exams"]);
  eq([text(short(tabs[2])), text(long(tabs[2]))], ["Custom", "Custom Tests"]);
  eq(text(tabs[0]), "Mock Exams");
  assert(tabs.every((b) => /\bh-11\b/.test(b.className) && /\bflex-1\b/.test(b.className) && /min-\[696px\]:flex-none/.test(b.className)), "44 px, equal thirds below 696");
  assert(/w-full/.test(track.className) && /min-\[696px\]:w-fit/.test(track.className), "full width below 696, today's width above");
  assert(!/min-\[400px\]/.test(container.innerHTML), "nothing switches at 400 px any more");
  eq(tabs.map((b) => b.getAttribute("aria-current")), [null, null, "page"]);
  const join = $$("button", container).find((b) => text(b) === "Join with code");
  assert(/w-full/.test(join.parentElement.className) && /justify-end/.test(join.parentElement.className) && /min-\[696px\]:w-auto/.test(join.parentElement.className), `join on its own right-aligned line only while the compact form shows: ${join.parentElement.className}`);
  tabs[0].click();
  await waitFor(() => picks.length === 1, "select");
  eq(picks, ["mock"]);
});

await step("showCustom true without a join button: the full row from 528 px (465 px of tabs + 2 × 24 px gutters)", async () => {
  const container = mount(h(K.LibraryTabs, { active: "custom", onSelect: () => {}, showCustom: true }));
  const tabs = await waitFor(() => { const t = $$("button", container); return t.length === 3 && t; }, "three tabs");
  assert(tabs.every((b) => /min-\[528px\]:flex-none/.test(b.className) && !/min-\[696px\]/.test(b.className)), tabs[0].className);
  // Each breakpoint must leave room for what it shows: 465 px of tabs (+ 12 + 155 px of Join) and the 48 px of gutters.
  const bp = (cls) => Number(cls.match(/min-\[(\d+)px\]:flex-none/)[1]);
  assert(bp(tabs[0].className) >= 465 + 48, "the plain row fits beside the gutters");
  const withJoin = mount(h(K.LibraryTabs, { active: "custom", onSelect: () => {}, showCustom: true, joinSlot: h("button", { type: "button" }, "Join with code") }));
  const tab = await waitFor(() => $$("button", withJoin)[0], "tabs");
  assert(bp(tab.className) >= 465 + 12 + 155 + 48, "the row and Join fit beside the gutters");
});

// ─── [8] ShareButton ────────────────────────────────────────────────────────
console.log("\n[8] ShareButton");

const SHARE_URL = "https://mocksetu.in/custom-tests/s/AB23CD45EF";
const SHARE_TEXT = "Try this SSC MTS test I made on MockSetu: 25 questions, 25 min.";
function setNavigator(key, value) {
  if (value === undefined) {
    try { delete window.navigator[key]; } catch {}
    Object.defineProperty(window.navigator, key, { value: undefined, configurable: true, writable: true });
  } else {
    Object.defineProperty(window.navigator, key, { value, configurable: true, writable: true });
  }
}
const whatsapp = () => $('a[href^="https://wa.me/"]');

await step("no navigator.share: a popover with WhatsApp (wa.me, message + link) and Copy link, which says Link copied", async () => {
  setNavigator("share", undefined);
  const copied = [];
  setNavigator("clipboard", { writeText: async (t) => { copied.push(t); } });
  const shared = [];
  mount(h(K.ShareButton, { url: SHARE_URL, text: SHARE_TEXT, onShared: (c) => shared.push(c) }));
  (await waitFor(() => button("Share"), "the button")).click();
  const link = await waitFor(whatsapp, "the WhatsApp link");
  eq(link.getAttribute("href"), `https://wa.me/?text=${encodeURIComponent(`${SHARE_TEXT} ${SHARE_URL}`)}`);
  eq(link.getAttribute("target"), "_blank");
  assert(/noopener/.test(link.getAttribute("rel")), "noopener");
  button("Copy link").click();
  await waitFor(() => button("Link copied"), "the feedback");
  eq(copied, [SHARE_URL]);
  eq(shared, ["copy"]);
  assert($$('[role="status"]').some((s) => text(s) === "Link copied"), "announced");
  eq($("input[readonly]").value, SHARE_URL, "the link is on show for a by-hand copy");
  // The review's pictures measured it at 36 px: a field a thumb taps to select is a 44 px target like every other.
  assert(/\bh-11\b/.test($("input[readonly]").className) && !/\bh-9\b/.test($("input[readonly]").className), `the link field is 44 px tall: ${$("input[readonly]").className}`);
});

await step("navigator.share present: the share sheet gets title, text and url, and no popover opens", async () => {
  const calls = [];
  setNavigator("share", async (data) => { calls.push(data); });
  const shared = [];
  mount(h(K.ShareButton, { url: SHARE_URL, text: SHARE_TEXT, title: "SSC MTS · Reasoning · 25 Q", onShared: (c) => shared.push(c) }));
  (await waitFor(() => button("Share"), "the button")).click();
  await waitFor(() => calls.length === 1, "the sheet");
  eq(calls[0], { title: "SSC MTS · Reasoning · 25 Q", text: SHARE_TEXT, url: SHARE_URL });
  await sleep(50);
  assert(!whatsapp(), "no fallback");
  eq(shared, ["native"]);
  setNavigator("share", undefined);
});

await step("the sheet closed by the student (AbortError) is the end; a refused sheet (NotAllowedError) falls back to the popover", async () => {
  setNavigator("share", async () => { throw Object.assign(new Error("cancelled"), { name: "AbortError" }); });
  mount(h(K.ShareButton, { url: SHARE_URL, text: SHARE_TEXT }));
  (await waitFor(() => button("Share"), "the button")).click();
  await sleep(80);
  assert(!whatsapp(), "no popover after a cancel");
  await afterStep();

  setNavigator("share", async () => { throw Object.assign(new Error("no activation"), { name: "NotAllowedError" }); });
  mount(h(K.ShareButton, { url: SHARE_URL, text: SHARE_TEXT }));
  (await waitFor(() => button("Share"), "the button")).click();
  await waitFor(whatsapp, "the popover after a refusal");
  setNavigator("share", undefined);
});

await step("no link yet: the first tap makes one (onPrepare, once), then shares it; null from onPrepare stops quietly", async () => {
  setNavigator("share", undefined);
  let prepared = 0;
  mount(h(K.ShareButton, { url: null, text: SHARE_TEXT, onPrepare: async () => { prepared++; await sleep(30); return SHARE_URL; } }));
  (await waitFor(() => button("Share"), "the button")).click();
  const link = await waitFor(whatsapp, "the popover");
  assert(link.getAttribute("href").endsWith(encodeURIComponent(SHARE_URL)), "the made link");
  eq(prepared, 1);
  await afterStep();

  mount(h(K.ShareButton, { url: null, text: SHARE_TEXT, onPrepare: async () => null }));
  (await waitFor(() => button("Share"), "the button")).click();
  await sleep(80);
  assert(!whatsapp(), "nothing to share, nothing opened");
});

await step("while the link is being made Share keeps focus (aria-disabled, not disabled) and a second tap makes nothing more (H19)", async () => {
  setNavigator("share", undefined);
  let prepared = 0;
  let release;
  mount(h(K.ShareButton, { url: null, text: SHARE_TEXT, onPrepare: () => { prepared++; return new Promise((r) => { release = r; }); } }));
  const share = await waitFor(() => button("Share"), "the button");
  share.focus();
  share.click();
  await waitFor(() => share.getAttribute("aria-disabled") === "true", "Share says it is busy");
  assert(!share.disabled, "not disabled: a disabled button drops focus to the page body");
  assert(document.activeElement === share, "focus stays on Share");
  share.click();
  await sleep(30);
  eq(prepared, 1, "the second tap is ignored");
  release(SHARE_URL);
  await waitFor(whatsapp, "the popover once the link is made");
  eq(prepared, 1);
});

// ─── [9] StudentOnly ────────────────────────────────────────────────────────
console.log("\n[9] StudentOnly");

function mountGate(props, url = "/custom-tests/new?step=setup") {
  const router = createMemoryRouter(
    [
      { path: "/custom-tests/*", element: h(K.StudentOnly, props, h("p", null, "the builder")) },
      { path: "/marketplace", element: h("p", null, "library page") },
      { path: "/student-auth", element: h("p", null, "login page") },
      { path: "/dashboard", element: h("p", null, "dashboard") },
    ],
    { initialEntries: ["/marketplace", url], initialIndex: 1 }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(h(RouterProvider, { router }));
  mounted.push({ container, root, dispose: () => router.dispose() });
  return router;
}

await step("feature absent: straight to the library, replacing the entry, no message", async () => {
  const router = mountGate({ gate: { state: "absent" }, role: "student" });
  await waitFor(() => body() === "library page", `the library (got “${body()}”)`);
  eq(router.state.location.pathname, "/marketplace");
  eq(router.state.historyAction, "REPLACE", "Back must not bounce into the redirect again");
});

await step("still finding out (gate loading, or the role unknown): the fallback, nothing else", async () => {
  mountGate({ gate: { state: "loading" }, role: "student", fallback: h("p", null, "skeleton") });
  await waitFor(() => body() === "skeleton", "the fallback");
  await afterStep();
  mountGate({ gate: { state: "on" }, role: null, fallback: h("p", null, "skeleton") });
  await waitFor(() => body() === "skeleton", "the fallback while the role loads");
});

await step("switched off: the paused page and the way back to the library", async () => {
  mountGate({ gate: { state: "off" }, role: "student" });
  await waitFor(() => body().includes("Custom tests are paused right now."), "the paused page");
  assert(body().includes("Your saved tests and results are safe and will be back."), body());
  eq($('a[href="/marketplace"]') && text($('a[href="/marketplace"]')), "Back to the Exam Library");
  assert(!body().includes("the builder"), "the screen is not drawn");
});

await step("a creator: the student-accounts page, and not the screen", async () => {
  mountGate({ gate: { state: "on" }, role: "creator" });
  await waitFor(() => body().includes("Custom tests are for student accounts."), "the creator page");
  assert(body().includes("Your creator account can't take tests."), body());
  assert(!body().includes("the builder"), "the screen is not drawn");
});

await step("a guest: Log in to build a test, and the login returns to this very URL", async () => {
  const router = mountGate({ gate: { state: "on" }, role: "guest" });
  const link = await waitFor(() => $$("a").find((a) => text(a) === "Log in to build a test"), "the login button");
  eq(link.getAttribute("href"), `/student-auth?returnTo=${encodeURIComponent("/custom-tests/new?step=setup")}`);
  link.click();
  await waitFor(() => body() === "login page", "on the login page");
  eq(new URLSearchParams(router.state.location.search).get("returnTo"), "/custom-tests/new?step=setup", "what StudentAuth will read back");
});

await step("a guest on a screen with its own guest view (allowGuest), and a student: the screen", async () => {
  mountGate({ gate: { state: "on" }, role: "guest", allowGuest: true });
  await waitFor(() => body() === "the builder", "the screen for a guest");
  await afterStep();
  mountGate({ gate: { state: "on" }, role: "student" });
  await waitFor(() => body() === "the builder", "the screen for a student");
});

await step("a crafted returnTo never leaves the site", async () => {
  mountGate({ gate: { state: "on" }, role: "guest", returnTo: "//evil.example/x" });
  const link = await waitFor(() => $$("a").find((a) => text(a) === "Log in to build a test"), "the login button");
  eq(link.getAttribute("href"), `/student-auth?returnTo=${encodeURIComponent("/custom-tests")}`);
});

// ─── [10] TestCard ──────────────────────────────────────────────────────────
console.log("\n[10] TestCard");

const TEST = (over = {}) => ({
  id: "t1", name: "SSC MTS · Percentage, Ratio · 25 Q", name_auto: true, mode: "exam", timing: "total",
  total_seconds: 1500, question_count: 25, sections: [{ name: "Maths", count: 25, seconds: null }],
  categories: ["SSC MTS"], group_name: "SSC", language: "English", created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-02T10:00:00Z", share_code: null, shared_by: null, from_attempt: null,
  attempts: 0, missing: 0, last: null, active: null, ...over,
});
function mountCard(test, props = {}) {
  const actions = [];
  const container = mount(h(K.TestCard, { test, onAction: (a) => actions.push(a), ...props }));
  return { actions, container };
}
const LAST = { attempt_id: "a1", correct: 17, wrong: 5, skipped: 3, total: 25, unavailable: 0, submitted_at: "2026-12-01T12:00:00" };

await step("never taken: Start test; the name opens the test; meta reads Exam mode · 25 min · Not taken (the test page's words)", async () => {
  const { actions } = mountCard(TEST());
  await waitFor(() => button("Start test"), "Start test");
  assert(body().includes("Exam mode · 25 min · Not taken"), body());
  button("Start test").click();
  button("SSC MTS · Percentage, Ratio · 25 Q").click();
  await sleep(20);
  eq(actions, ["start", "open"]);
});

await step("taken: the last result line and the two same-size buttons; New questions off at the daily limit", async () => {
  const { actions } = mountCard(TEST({ attempts: 2, last: LAST, mode: "practice", timing: "none", total_seconds: null }), { newTestsBlocked: true });
  await waitFor(() => button("Same questions again"), "the buttons");
  assert(body().includes("Practice mode · No timer · taken 2 times"), body());
  // One sentence with its unit (section 12 rule 5), not three bare numbers behind marks.
  assert(/Last try: 17 of 25[ \u00a0]correct/.test(body()) && body().includes("Tue 1 Dec"), `the last line: ${body()}`);
  assert(!/recipe/i.test(body()), "section 12: never 'recipe'");
  assert(button("New questions").disabled, "new questions need a new test, and there are none left today");
  button("Same questions again").click();
  await sleep(20);
  eq(actions, ["again"]);
});

await step("an open sitting: Resume with how far it got", async () => {
  mountCard(TEST({ attempts: 1, active: { attempt_id: "a2", answered: 12, total: 25, deadline_at: null, section_index: 0, section_deadline_at: null } }));
  await waitFor(() => button("Resume"), "Resume");
  assert(body().includes("12 of 25 answered"), body());
  // Three of its questions' papers taken down since: the runner asks 22, and the card says so.
  mountCard(TEST({ attempts: 1, missing: 3, active: { attempt_id: "a2", answered: 12, total: 25, deadline_at: null, section_index: 0, section_deadline_at: null } }));
  await waitFor(() => body().includes("12 of 22 answered"), "the questions it will ask");
  // An older test of a long list has no missing count: nothing is taken away.
  mountCard(TEST({ attempts: 1, missing: null, active: { attempt_id: "a2", answered: 12, total: 25, deadline_at: null, section_index: 0, section_deadline_at: null } }));
  await waitFor(() => body().includes("12 of 25 answered"), "unknown is not none");
});

await step("badges: 23 of 25 available; No questions left with only New questions and Delete; none when unknown", async () => {
  mountCard(TEST({ missing: 2 }));
  await waitFor(() => body().includes("23 of 25 available"), "the some-gone badge");
  await afterStep();
  const { actions } = mountCard(TEST({ missing: 25, attempts: 1, last: LAST }));
  await waitFor(() => body().includes("No questions left"), "the all-gone badge");
  assert(!button("Same questions again") && !button("Start test"), "nothing to take");
  assert(!body().includes("Build one like this"), "one name for one action (section 12 rule 2)");
  button("New questions").click();
  button("Delete").click();
  await sleep(20);
  eq(actions, ["buildLike", "delete"]);
  await afterStep();
  mountCard(TEST({ missing: null }));
  await waitFor(() => button("Start test"), "the card");
  assert(!/available|No questions left/.test(body()), "no badge when the list did not count");
});

await step("a shared copy's name starts From Rahul ·; the menu has Share, Rename, Delete (no Share when sharing is off)", async () => {
  const { actions } = mountCard(TEST({ shared_by: "Rahul" }));
  const name = "From Rahul · SSC MTS · Percentage, Ratio · 25 Q";
  await waitFor(() => button(name), "the prefixed name");
  const trigger = button(`More actions for ${name}`);
  assert(/\bh-11\b/.test(trigger.className) && /\bw-11\b/.test(trigger.className), "a 44 px menu button");
  keydown(trigger, "Enter");
  await waitFor(() => $$('[role="menuitem"]').length === 3, "the menu");
  eq($$('[role="menuitem"]').map(text), ["Share", "Rename", "Delete"]);
  $$('[role="menuitem"]')[1].click();
  await waitFor(() => actions.length === 1, "rename");
  eq(actions, ["rename"]);
  await afterStep();
  mountCard(TEST(), { sharing: false });
  keydown(await waitFor(() => $('button[aria-label^="More actions"]'), "the menu button"), "Enter");
  await waitFor(() => $$('[role="menuitem"]').length === 2, "the menu");
  eq($$('[role="menuitem"]').map(text), ["Rename", "Delete"]);
});

// ─── [11] ExamPickerList ────────────────────────────────────────────────────
console.log("\n[11] ExamPickerList");

const CAT = (key, name, questions, papers = 2) => ({ key, name, questions, papers, languages: [{ code: "en", questions, papers }], seconds_per_question: 60 });
const SSC = { id: "g-ssc", name: "SSC", slug: "ssc", sort_order: 1, categories: [CAT("ssc-mts", "SSC MTS", 630, 7), CAT("ssc-cgl", "SSC CGL", 502, 1)] };
const BANKING = {
  id: "g-bank", name: "Banking", slug: "banking", sort_order: 2,
  categories: Array.from({ length: 13 }, (_, i) => CAT(`bank-${i}`, i === 4 ? "SBI PO Prélims" : `Bank exam ${i}`, 100 + i)),
};
const GROUPS = [SSC, BANKING];
function mountPicker(mode, selected, extra = {}) {
  const conflicts = [];
  const r = controlled(K.ExamPickerList, { initial: selected, valueProp: "selected", props: { groups: GROUPS, mode, ...extra, onGroupConflict: extra.conflicts ? (p) => conflicts.push(p) : undefined } });
  return { ...r, conflicts };
}
const pickerRow = (name) => $$("label").find((l) => text(l).startsWith(name));

await step("group chips with totals; the chosen group's exams as rows with papers and counts", async () => {
  mountPicker("single", ["ssc-mts"]);
  await waitFor(() => pickerRow("SSC MTS"), "rows");
  eq($$("button[aria-pressed]").map((b) => text(b).replace(/\s+/g, " ")), ["SSC1,132 Q questions", "Banking1,378 Q questions"], "a chip per group with its total, en-IN, and what it counts (Q on screen, questions read out)");
  eq($$("button[aria-pressed]").map((b) => b.getAttribute("aria-pressed")), ["true", "false"]);
  assert(text(pickerRow("SSC MTS")).includes("7 papers") && /630\s+Q/.test(text(pickerRow("SSC MTS"))), `the count carries its unit (UX 12 rule 5): ${text(pickerRow("SSC MTS"))}`);
  assert(text(pickerRow("SSC CGL")).includes("1 paper"), "singular");
  assert(/min-h-14/.test(pickerRow("SSC MTS").className), "56 px rows");
  assert(!$('input[type="search"]'), "no search for two exams");
  // A name on a plain div is never announced: the chip row is a named group.
  eq($('[aria-label="Exam groups"]')?.getAttribute("role"), "group", "the chip row is a group");
});

await step("single: a tap picks that one exam", async () => {
  const { changes } = mountPicker("single", ["ssc-mts"]);
  await waitFor(() => pickerRow("SSC CGL"), "rows");
  assert($('[role="radiogroup"]'), "a radio list");
  pickerRow("SSC CGL").click();
  await waitFor(() => changes.length === 1, "a pick");
  eq(changes, [["ssc-cgl"]]);
});

await step("multi: ticks add and remove inside a group; a tick in another group asks first (or replaces without a handler)", async () => {
  const { changes, conflicts } = mountPicker("multi", ["ssc-mts"], { conflicts: true });
  await waitFor(() => pickerRow("SSC CGL"), "rows");
  pickerRow("SSC CGL").click();
  await waitFor(() => changes.length === 1, "tick");
  pickerRow("SSC MTS").click();
  await waitFor(() => changes.length === 2, "untick");
  eq(changes, [["ssc-mts", "ssc-cgl"], ["ssc-cgl"]]);
  $$("button[aria-pressed]")[1].click();
  await waitFor(() => pickerRow("Bank exam 0"), "Banking's rows");
  assert($$("button[aria-pressed]")[0].querySelector(".sr-only"), "the SSC chip shows it holds picks");
  pickerRow("Bank exam 0").click();
  await waitFor(() => conflicts.length === 1, "the conflict");
  eq([conflicts[0].key, conflicts[0].group.name], ["bank-0", "Banking"]);
  eq(changes.length, 2, "nothing changed before the student answers");
  await afterStep();

  const plain = mountPicker("multi", ["ssc-mts"]);
  await waitFor(() => $$("button[aria-pressed]").length === 2, "chips");
  $$("button[aria-pressed]")[1].click();
  (await waitFor(() => pickerRow("Bank exam 1"), "rows")).click();
  await waitFor(() => plain.changes.length === 1, "replace");
  eq(plain.changes, [["bank-1"]]);
});

await step("a group of more than 12: Search exams, accent-blind, with a plain line when nothing matches", async () => {
  mountPicker("single", ["bank-0"]);
  const search = await waitFor(() => $('input[type="search"]'), "the search field");
  eq(search.getAttribute("placeholder"), "Search exams");
  type(search, "prelims");
  await waitFor(() => $$("label").length === 1, "one match");
  assert(text($$("label")[0]).startsWith("SBI PO Prélims"), "é matched by e");
  type(search, "zzz");
  await waitFor(() => body().includes('No exam called "zzz". Try a shorter word.'), "the empty line");
});

// ─── [12] QuestionBody ──────────────────────────────────────────────────────
console.log("\n[12] QuestionBody");

const PASSAGE_Q = {
  id: "qp", family: "single", answer_type: "single",
  text: '<div class="passage-section"><p>One two three four five six seven.</p></div><div class="question-section"><p>What is $x^2$ when x = 3?</p></div>',
  options: ["6", "9", "12", "3"], option_image_urls: null, image_url: null, image_urls: null,
  node_id: null, topic: null, source: { exam_id: "e1", name: "SSC MTS 2024", type: "pyq", year: 2024, number: 31 },
  // Never on a CtQuestion; here to prove nothing could print it if it were.
  correct_answer: "SECRET-KEY-7731",
};

await step("collapsed passage: “Passage · 7 words (Show)”, opening in place; maths rendered; no key", async () => {
  mount(h(K.QuestionBody, { question: PASSAGE_Q, passage: "collapsed", showOptions: true, showType: true }));
  await waitFor(() => body().includes("Passage · 7 words"), `the passage line (${body().slice(0, 120)})`);
  const toggle = button("Show");
  eq(toggle.getAttribute("aria-expanded"), "false");
  assert(!body().includes("One two three"), "the passage is folded away");
  assert($(".katex"), "x^2 went through KaTeX");
  toggle.click();
  await waitFor(() => body().includes("One two three four five six seven."), "the passage opened");
  eq(button("Hide").getAttribute("aria-expanded"), "true");
  eq($$('ol[aria-label="Options"] > li').length, 4, "the options, read-only");
  assert(text($$('ol[aria-label="Options"] > li')[1]).includes("B"), "lettered");
  assert(body().includes("Single choice"), "the type chip");
  assert(!document.body.innerHTML.includes("SECRET-KEY-7731"), "no key, anywhere in the markup");
  assert(!$("input"), "nothing to answer with in a read-only body");
});

await step("full passage (the runner's layout): Passage and Question side by side from 1024 px, the answer area where the simulator puts it", async () => {
  mount(h(K.QuestionBody, { question: PASSAGE_Q, passage: "full" }, h("div", { id: "answer-slot" }, "answer here")));
  await waitFor(() => body().includes("One two three"), "the passage, open");
  assert($(".lg\\:flex-row"), "the simulator's split");
  const slot = $("#answer-slot");
  assert(slot.parentElement.className.includes("border-t"), "the answer area under the question, as in the simulator");
});

await step("figures go through OptimizedImage: lazy unless priority", async () => {
  mount(h(K.QuestionBody, { question: { ...PASSAGE_Q, text: "<p>Look.</p>", image_urls: ["https://x.test/a.png", "https://x.test/b.png"] } }));
  await waitFor(() => $$("img").length === 2, "two figures");
  eq($$("img").map((i) => i.getAttribute("loading")), ["lazy", "lazy"]);
  await afterStep();
  mount(h(K.QuestionBody, { question: { ...PASSAGE_Q, text: "<p>Look.</p>", image_url: "https://x.test/a.png" }, priority: true }));
  await waitFor(() => $$("img").length === 1, "one figure");
  eq($("img").getAttribute("loading"), "eager");
});

// ─── [13] TimeControl, ModeCards, SlowHint, Notice ──────────────────────────
console.log("\n[13] TimeControl, ModeCards, SlowHint, Notice");

await step("TimeControl: Set my own opens minutes at the suggestion; a later change of N offers the new suggestion; Use goes back to it", async () => {
  const { changes, api } = controlled(K.TimeControl, {
    initial: { kind: "suggested", minutes: 25 },
    props: { n: 25, suggestedMinutes: 25, paceText: "About 1 min a question, the pace of the real SSC MTS.", maxMinutes: 300 },
  });
  // One row, three choices seen at once; the one that is on carries data-on.
  const choices = () => $$("[data-time-choices] label");
  const radios = () => $$('[data-time-choices] input[type="radio"]');
  await waitFor(() => choices().length === 3, "the row of choices");
  eq(choices().map(text), ["25 minsuggested", "Set my own", "No timer"], "the suggestion, a time of my own, no timer");
  eq(choices().map((l) => l.hasAttribute("data-on")), [true, false, false], "the suggestion is on");
  eq(radios().map((r) => r.checked), [true, false, false], "and it is the checked radio");
  eq(new Set(radios().map((r) => r.name)).size, 1, "one radio group: one Tab stop, arrows move the choice");
  // Only the choice that is on explains itself, and its radio points at that line.
  const reason = document.getElementById(radios()[0].getAttribute("aria-describedby"));
  eq(text(reason), "About 1 min a question, the pace of the real SSC MTS.", "the reason line, tied to the suggestion");
  $$("label").find((l) => text(l) === "Set my own").click();
  await waitFor(() => changes.length === 1, "own");
  eq(changes[0], { kind: "own", minutes: 25 });
  await waitFor(() => button("Increase Minutes"), "the minute field");
  eq(choices().map((l) => l.hasAttribute("data-on")), [false, true, false], "Set my own is on");
  assert(!body().includes("the pace of the real SSC MTS"), "the suggestion's reason goes with the suggestion");
  assert(!body().includes("suggested time is"), "no hint for a time just chosen");
  api.set({ n: 50, suggestedMinutes: 50 });
  await waitFor(() => body().includes("At 50 questions the suggested time is 50 min."), "the hint");
  button("Use 50 min").click();
  await waitFor(() => changes.length === 2, "use");
  eq(changes[1], { kind: "suggested", minutes: 50 });
  await waitFor(() => text(choices()[0]) === "50 minsuggested", "the row shows the new suggestion");
  assert(!button("Increase Minutes"), "the minute field closes with the choice");
  $$("label").find((l) => text(l) === "No timer").click();
  await waitFor(() => changes.length === 3, "none");
  eq(changes[2].kind, "none");
  await waitFor(() => choices()[2].hasAttribute("data-on"), "No timer is on");
  assert(!body().includes("the pace of the real SSC MTS") && !button("Increase Minutes"), "no timer: nothing under the row");
});

await step("TimeControl with a clock per section: one line for the total, No timer still there, no Set my own", async () => {
  const { changes } = controlled(K.TimeControl, {
    initial: { kind: "suggested", minutes: 40 },
    props: { n: 40, suggestedMinutes: 40, paceText: "x", maxMinutes: 300, sectionTotalMinutes: 40 },
  });
  const choices = () => $$("[data-time-choices] label");
  await waitFor(() => choices().length === 2, "the two choices");
  eq(choices().map(text), ["40 minin total", "No timer"], "the total of the section clocks, or no timer");
  eq(choices().map((l) => l.hasAttribute("data-on")), [true, false], "the total is on");
  const line = document.getElementById($('[data-time-choices] input[type="radio"]').getAttribute("aria-describedby"));
  eq(text(line), "Each section has its own timer.", "the sectional line, tied to the total");
  assert(!body().includes("Set my own"), body());
  choices()[1].click();
  await waitFor(() => changes.length === 1, "no timer");
  eq(changes[0].kind, "none");
  await waitFor(() => !body().includes("Each section has its own timer."), "no timer: the sectional line goes");
  choices()[0].click();
  await waitFor(() => changes.length === 2, "back to the section clocks");
  eq(changes[1], { kind: "suggested", minutes: 40 });
});

await step("ModeCards: two radio cards at least 88 px with the exact words; a tap or a key picks", async () => {
  const { changes } = controlled(K.ModeCards, { initial: "exam" });
  await waitFor(() => $$('input[type="radio"]').length === 2, "two cards");
  const cards = $$("label");
  eq(cards.map(text), ["Exam modeAnswers at the end, like the real exam.", "Practice modeSee the answer right after each question."]);
  assert(cards.every((c) => /min-h-\[88px\]/.test(c.className)), "88 px");
  cards[1].click();
  await waitFor(() => changes.length === 1, "pick");
  eq(changes, ["practice"]);
  eq($$('input[type="radio"]')[0].name, $$('input[type="radio"]')[1].name, "one radio group: arrows move between them");
});

await step("SlowHint: nothing before the delay, the line after it, Try again restarts the wait", async () => {
  let retries = 0;
  const api = {};
  function Harness() {
    const [loading, setLoading] = React.useState(true);
    api.stop = () => setLoading(false);
    return h(K.SlowHint, { loading, delay: 120, onRetry: () => retries++ });
  }
  mount(h(Harness));
  await sleep(60);
  assert(!body().includes("Still loading"), "too early");
  await waitFor(() => body().includes("Still loading — your connection seems slow."), "the line");
  button("Try again").click();
  await waitFor(() => !body().includes("Still loading"), "hidden on retry");
  eq(retries, 1);
  await waitFor(() => body().includes("Still loading"), "back after another wait");
  api.stop();
  await waitFor(() => !body().includes("Still loading"), "gone once loaded");
});

await step("Notice: amber is a status with the AA colours, error an alert; at most two actions", async () => {
  const hits = [];
  mount(h(K.Notice, {
    tone: "amber",
    text: "Only 4 questions with Year 2024. Without the year: 31.",
    actions: [{ label: "Drop Year 2024", onClick: () => hits.push(1) }, { label: "Add chapter", onClick: () => hits.push(2) }, { label: "Third", onClick: () => hits.push(3) }],
  }));
  const box = await waitFor(() => $('[role="status"]'), "the notice");
  assert(/bg-\[hsl\(38_92%_95%\)\]/.test(box.className) && /text-\[hsl\(38_92%_30%\)\]/.test(box.className), box.className);
  eq($$("button").map(text), ["Drop Year 2024", "Add chapter"]);
  assert($$("button").every((b) => /\bh-11\b/.test(b.className)), "44 px actions");
  button("Add chapter").click();
  eq(hits, [2]);
  await afterStep();
  mount(h(K.Notice, { tone: "error", text: "Couldn't reach the server. Your choices are kept." }));
  await waitFor(() => $('[role="alert"]'), "an alert");
});

// ─── [14] found in review ───────────────────────────────────────────────────
console.log("\n[14] found in review");

await step("ExamPickerList with nothing ticked opens on the group with the most questions, not the first listed; initialGroup overrides", async () => {
  // SSC (1,132) is listed first; Banking (1,378) holds more.
  mountPicker("multi", []);
  await waitFor(() => $$("button[aria-pressed]").length === 2, "chips");
  eq($$("button[aria-pressed]").map((b) => b.getAttribute("aria-pressed")), ["false", "true"], "Banking open");
  assert(pickerRow("Bank exam 0"), "Banking's exams listed");
  await afterStep();
  mountPicker("multi", [], { initialGroup: "g-ssc" });
  await waitFor(() => pickerRow("SSC MTS"), "SSC's exams");
  eq($$("button[aria-pressed]").map((b) => b.getAttribute("aria-pressed")), ["true", "false"], "the asked-for group");
  await afterStep();
  // A tie keeps the admin's order.
  const TIE = [{ ...SSC, categories: [CAT("a", "A exam", 100)] }, { ...BANKING, categories: [CAT("b", "B exam", 100)] }];
  controlled(K.ExamPickerList, { initial: [], valueProp: "selected", props: { groups: TIE, mode: "single" } });
  await waitFor(() => pickerRow("A exam"), "the first group on a tie");
});

await step("TimeControl takes the 'Use N min' hint from the screen, so it is still there after the step is left and opened again", async () => {
  const hint = { text: "At 50 questions the suggested time is 50 min.", action: "Use 50 min", minutes: 50 };
  // A fresh mount (the student came back to Set up) with an own time set at 25 Q.
  const { changes } = controlled(K.TimeControl, {
    initial: { kind: "own", minutes: 25 },
    props: { n: 50, suggestedMinutes: 50, paceText: "x", maxMinutes: 300, hint },
  });
  await waitFor(() => body().includes("At 50 questions the suggested time is 50 min."), "the hint on the first render");
  button("Use 50 min").click();
  await waitFor(() => changes.length === 1, "use");
  eq(changes[0], { kind: "suggested", minutes: 50 });
  await afterStep();
  // The screen says there is no hint: none shows, whatever N did here.
  const quiet = controlled(K.TimeControl, {
    initial: { kind: "own", minutes: 25 },
    props: { n: 25, suggestedMinutes: 25, paceText: "x", maxMinutes: 300, hint: null },
  });
  await waitFor(() => button("Increase Minutes"), "the minute field");
  quiet.api.set({ n: 50, suggestedMinutes: 50 });
  await sleep(30);
  assert(!body().includes("suggested time is"), "hint null: nothing of the control's own");
});

await step("QuestionBody: a one-word passage is 'Passage · 1 word'", async () => {
  mount(h(K.QuestionBody, { question: { ...PASSAGE_Q, text: '<div class="passage-section"><p>Read.</p></div><div class="question-section"><p>Q?</p></div>' }, passage: "collapsed" }));
  await waitFor(() => body().includes("Passage · 1 word"), `the passage line (${body().slice(0, 80)})`);
  assert(!body().includes("1 words"), body());
});

// jsdom has no layout, so this pins the classes that keep a 320 px screen from
// scrolling sideways. Each was measured in headless Chrome at 320 px over the
// real Tailwind build (review, 2026-12-04): an option or exam name holding one
// long unbroken string ("C6H12O6…", a long number) set the min-content width of
// the whole answer grid and pushed the page to 757 px; "Page 100 of 100" put
// Next 26 px past the edge; "Mock Exams" at 14 px broke onto two lines that do
// not fit the 44 px tab.
await step("320 px: a long unbroken option or exam name wraps, the pager fits, the three tabs stay on one line", async () => {
  const LONG = "Pneumonoultramicroscopicsilicovolcanoconiosis_and_more_text_without_spaces";
  const answer = mount(h(K.AnswerInput, { question: { id: "q", family: "single", options: [LONG, "b"], option_image_urls: null }, value: "", onChange: () => {} }));
  const optionSpan = await waitFor(() => $$("label span", answer).find((s) => /\bflex-1\b/.test(s.className) && text(s) === LONG), "the option text");
  assert(/\[overflow-wrap:anywhere\]/.test(optionSpan.className), `an unbroken option must be allowed to break anywhere: ${optionSpan.className}`);

  const picker = mount(h(K.ExamPickerList, { groups: [{ id: "g", name: "SSC", slug: "ssc", sort_order: 1, categories: [{ key: "k", name: LONG, questions: 5, papers: 1, languages: [], seconds_per_question: null }] }], mode: "single", selected: [], onChange: () => {} }));
  const nameSpan = await waitFor(() => $$("label span", picker).find((s) => text(s) === LONG && /text-\[15px\]/.test(s.className)), "the exam name");
  // break-word, not anywhere: it still wraps an unbroken name in its min-w-0 column, and never lets a
  // column shrink below a word (which broke "Comprehen / sion" in the first pictures).
  assert(/\bbreak-words\b/.test(nameSpan.className) && !/overflow-wrap:anywhere/.test(nameSpan.className) && /\bmin-w-0\b/.test(nameSpan.parentElement.className), `an unbroken exam name wraps instead of being clipped: ${nameSpan.className}`);

  mountPager({ page: 100, pages: 100 });
  await waitFor(() => pageLabel() === "Page 100 of 100", "the pager");
  const [prev, label, next] = $$("nav button");
  assert([prev, next].every((b) => /\bpx-2\.5\b/.test(b.className) && /\bgap-1\b/.test(b.className)), `Prev/Next are 2.5/1 padded: ${prev.className}`);
  assert(/\bpx-2\b/.test(label.className), `the page label is 2 padded: ${label.className}`);

  const row = mount(h(K.LibraryTabs, { active: "custom", onSelect: () => {}, showCustom: true }));
  const tabs = await waitFor(() => { const t = $$("button", row).filter((b) => /\bflex-1\b/.test(b.className)); return t.length === 3 && t; }, "three tabs");
  assert(tabs.every((b) => /\bwhitespace-nowrap\b/.test(b.className) && /text-\[13px\]/.test(b.className) && /min-\[528px\]:text-sm/.test(b.className)), `one line at 13 px until the full row fits: ${tabs[0].className}`);
});

// ─── [15] seen in a browser (the visual review, 2026-12-05) ─────────────────
console.log("\n[15] seen in a browser");

/** Every custom-test source file: the kit, the screens' folders, the pages. Comments stripped. */
async function customTestSources() {
  const { readdirSync, readFileSync, statSync } = await import("fs");
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = resolve(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(name)) files.push(p);
    }
  };
  walk(resolve(ROOT, "src/components/customTests"));
  for (const name of readdirSync(resolve(ROOT, "src/pages"))) if (/^CustomTest.*\.tsx$/.test(name)) files.push(resolve(ROOT, "src/pages", name));
  return files.map((p) => ({
    file: p.slice(ROOT.length + 1).replace(/\\/g, "/"),
    code: readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`])\/\/.*$/gm, "$1"),
  }));
}

await step("no custom-test file uses a colour class Tailwind drops: bg-/border-/ring-/text-[hsl(…)]/N writes NO CSS", async () => {
  // Tailwind 3.4 puts no opacity modifier on an arbitrary hsl()/rgb(): the first pictures showed the green and red
  // tints as grey. Write the alpha inside the colour (bg-[hsl(152_69%_31%/0.1)]) or use a hex with a modifier.
  const DEAD = /[\w:-]*-\[(?:hsla?|rgba?)\(\d[^\]]*\)\]\/[\w.[\]]+/g;
  const hits = [];
  for (const { file, code } of await customTestSources()) for (const m of code.match(DEAD) ?? []) hits.push(`${file}: ${m}`);
  assert(hits.length === 0, `classes that generate no CSS:\n       ${hits.join("\n       ")}`);
});

await step("no custom-test file sets text in font-mono: JetBrains Mono is not loaded, so it is the phone's code font", async () => {
  const hits = [];
  for (const { file, code } of await customTestSources()) if (/\bfont-mono\b/.test(code)) hits.push(file);
  assert(hits.length === 0, `font-mono in: ${hits.join(", ")} (numbers are Inter with tabular-nums)`);
});

/** The opening tag that starts at `at`, up to its own ">" (braces in attributes skipped). */
function openingTag(code, at) {
  let depth = 0;
  for (let j = at; j < code.length; j++) {
    const c = code[j];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0 && code[j - 1] !== "=") return code.slice(at, j + 1);
  }
  return code.slice(at);
}

await step("every outline or ghost button in a custom-test file hovers quietly: the house --accent is the brand purple", async () => {
  // shadcn's outline and ghost variants (and AlertDialogCancel) hover to bg-accent, and --accent is #6C3EF4. A phone keeps
  // :hover on the button just tapped, so a tapped Prev, Cancel or Share stayed a second filled purple button. Each needs a
  // hover:bg-… of its own (the kit's OUTLINE_HOVER / GHOST_HOVER), directly or through a constant of its file.
  const hits = [];
  for (const { file, code } of await customTestSources()) {
    const consts = {};
    for (const m of code.matchAll(/(?<=^|\n)(?:export )?const ([A-Z_0-9]+)\s*=\s*([\s\S]*?);\r?\n/g)) consts[m[1]] = m[2];
    for (const m of code.matchAll(/<(Button|AlertDialogCancel)\b/g)) {
      const tag = openingTag(code, m.index);
      const variant = /variant="(outline|ghost)"/.exec(tag)?.[1];
      if (m[1] === "Button" && !variant) continue;
      let seen = tag;
      for (const [name, value] of Object.entries(consts)) if (new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`).test(tag)) seen += value;
      if (!/hover:bg-|_HOVER\b/.test(seen)) hits.push(`${file}:${code.slice(0, m.index).split("\n").length} ${m[1]} ${variant ?? ""}`.trim());
    }
  }
  assert(hits.length === 0, `buttons whose hover is the purple accent:\n       ${hits.join("\n       ")}`);
});

await step("no custom-test file holds a literal no-break space: written as an escape, it can be seen in review", async () => {
  const NBSP = String.fromCharCode(160);
  const hits = [];
  for (const { file, code } of await customTestSources()) if (code.includes(NBSP)) hits.push(file);
  assert(hits.length === 0, `a literal no-break space in: ${hits.join(", ")}`);
});

/**
 * The words UX 12 rule 3 keeps off the screen, found where a student reads them: JSX text, and string literals
 * that read as words (a space in them, starting with a capital, a placeholder or two lowercase words). Identifiers,
 * imports, test ids, class lists, view keys ("pinned") and comments are not looked at.
 */
const BANNED_WORDS = /\b(recipes?|pins?|pinned|unpin(?:ned)?|scopes?|banks?|sittings?|draw|draws|drawn|facets?|nodes?|unassigned|attempts?)\b/i;
function bannedWordsIn(source, tsx) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const line = (i) => code.slice(0, i).split("\n").length;
  const out = [];
  for (const m of code.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    const s = m[2];
    if (!/ /.test(s) || !/^(?:[A-Z]|\$\{|[a-z]+ [a-z])/.test(s)) continue;
    if (/^[a-z0-9:[\]_./%-]+( [a-z0-9:[\]_./%()#&>*=,-]+)+$/.test(s)) continue; // a class list
    const w = BANNED_WORDS.exec(s.replace(/\$\{[^}]*\}/g, ""));
    if (w) out.push(`${line(m.index)} "${w[0]}" in ${JSON.stringify(s.slice(0, 90))}`);
  }
  if (tsx) {
    for (const m of code.matchAll(/>([^<>{};=()[\]]*[A-Za-z][^<>{};=()[\]]*)</g)) {
      const w = BANNED_WORDS.exec(m[1]);
      if (w) out.push(`${line(m.index)} "${w[0]}" in ${JSON.stringify(m[1].trim().slice(0, 90))}`);
    }
  }
  return out;
}

await step("no word a student would not use reaches the screen: recipe, pin, scope, bank, sitting, draw, facet, node, unassigned, attempt (UX 12 rule 3)", async () => {
  // The matcher itself: it must catch each way a word reaches the screen, and leave code alone.
  const caught = [
    ['const t = "New questions, same recipe";', false],
    ["const t = `We'll draw ${n} at random.`;", false],
    ["<p>Nothing pinned. Tap Pin on a question.</p>", true],
    ['<button aria-label={`Pin ${called}`}>x</button>', true],
    ["toast: `Your test has ${a} — ${k} left the bank a moment ago.`,", false],
  ];
  for (const [src, tsx] of caught) assert(bannedWordsIn(src, tsx).length === 1, `the check must catch: ${src}`);
  const ignored = [
    ['type View = "all" | "pinned" | "removed";', true],
    ['const pinQuery = useCtQuestionsByIds(scope, pinSlice, view === "pinned");', true],
    ['<span data-testid="recipe-topics-loading" className="h-4 w-44" />', true],
    ["// We'll draw 25 at random (a comment)", true],
    ['import { Pin } from "lucide-react";', true],
  ];
  for (const [src, tsx] of ignored) assert(bannedWordsIn(src, tsx).length === 0, `the check must leave code alone: ${src} → ${bannedWordsIn(src, tsx)}`);

  const { readdirSync, readFileSync, statSync } = await import("fs");
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = resolve(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(name)) files.push(p);
    }
  };
  walk(resolve(ROOT, "src/components/customTests"));
  walk(resolve(ROOT, "src/lib/customTests"));
  for (const name of readdirSync(resolve(ROOT, "src/pages"))) if (/^CustomTest.*\.tsx$/.test(name)) files.push(resolve(ROOT, "src/pages", name));
  files.push(resolve(ROOT, "src/hooks/use-custom-tests.ts"));
  const hits = [];
  for (const p of files) {
    const file = p.slice(ROOT.length + 1).replace(/\\/g, "/");
    for (const h of bannedWordsIn(readFileSync(p, "utf8"), /\.tsx$/.test(p))) hits.push(`${file}:${h}`);
  }
  assert(hits.length === 0, `words a student would not use, on screen:\n       ${hits.join("\n       ")}`);
});

await step("the kit's marks are lucide icons, never the typed ✓ ✗ (no font the app loads has them)", async () => {
  const hits = [];
  for (const { file, code } of await customTestSources()) {
    if (!file.includes("/kit/")) continue;
    if (/[✓✗]/.test(code)) hits.push(file);
  }
  assert(hits.length === 0, `typed marks in: ${hits.join(", ")}`);
});

await step("TestCard: every button an outline (one purple primary per screen is the hub's), the menu in the corner, the name balanced", async () => {
  mountCard(TEST());
  const start = await waitFor(() => button("Start test"), "Start test");
  const filled = (b) => b.className.split(/\s+/).includes("bg-[#6C3EF4]");
  assert(!filled(start), `Start is an outline on a card: ${start.className}`);
  assert(/border-\[#6C3EF4\]\/40/.test(start.className), "in the brand colour");
  const trigger = $('button[aria-label^="More actions"]');
  assert(/\babsolute\b/.test(trigger.className), "the 44 px menu no longer sets the title row's height");
  // An 80-letter unbroken name widened the hub to 1374 px at 320 (H14): the card may shrink below
  // its longest word, so break-words can wrap it.
  assert(/\bmin-w-0\b/.test(trigger.closest("article").className), `the card can shrink: ${trigger.closest("article").className}`);
  const name = button("SSC MTS · Percentage, Ratio · 25 Q");
  assert(/\[text-wrap:balance\]/.test(name.className) && !/overflow-wrap:anywhere/.test(name.className), name.className);
  assert(name.textContent.includes("25\u00A0Q"), "the Q never sits alone on a line");
  await afterStep();
  mountCard(TEST({ attempts: 1, active: { attempt_id: "a2", answered: 12, total: 25, deadline_at: null, section_index: 0, section_deadline_at: null } }));
  const resume = await waitFor(() => button("Resume"), "Resume");
  assert(!resume.className.split(/\s+/).includes("bg-[#6C3EF4]"), "Resume is an outline on a card");
  assert(!/font-mono/.test(document.body.innerHTML), "no code font");
  await afterStep();
  mountCard(TEST({ attempts: 2, last: LAST }));
  const again = await waitFor(() => button("Same questions again"), "the pair");
  assert(/grid-cols-1/.test(again.parentElement.className) && /min-\[360px\]:grid-cols-2/.test(again.parentElement.className), "stacked on a 320 px phone");
});

await step("AnswerInput: hover only where a pointer hovers, and never on the chosen row (touch kept it half-selected)", async () => {
  mount(h(K.AnswerInput, { question: Q("single"), value: "1", onChange: () => {} }));
  const rows = await waitFor(() => { const l = $$("label"); return l.length === 4 && l; }, "rows");
  for (const row of rows) {
    const plainHover = row.className.split(/\s+/).filter((c) => /^hover:/.test(c));
    eq(plainHover, [], `no bare hover: on a row: ${row.className}`);
  }
  assert(!/hover:/.test(rows[1].className), `the chosen row has no hover style at all: ${rows[1].className}`);
  assert(/\[@media\(hover:hover\)\]:hover:/.test(rows[0].className), `an unchosen row hovers on a mouse: ${rows[0].className}`);
});

await step("NotFoundCard: icon, heading, reason, one way forward (Go to my tests by default)", async () => {
  const routed = (el) => {
    const router = createMemoryRouter([{ path: "*", element: el }], { initialEntries: ["/custom-tests/x"] });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(h(RouterProvider, { router }));
    mounted.push({ container, root, dispose: () => router.dispose() });
  };
  routed(h(K.NotFoundCard, { title: "We couldn't find this test", line: "It may have been deleted, or the link is from another account." }));
  const h1 = await waitFor(() => $("h1"), "the heading");
  eq(text(h1), "We couldn't find this test");
  assert(/\[text-wrap:balance\]/.test(h1.className), h1.className);
  assert(body().includes("It may have been deleted, or the link is from another account."), body());
  const link = $("a");
  eq([text(link), link.getAttribute("href")], ["Go to my tests", "/custom-tests"]);
  assert(!/mx-auto/.test(link.closest("section").className), "the card never centres itself: its page decides");
  await afterStep();
  routed(h(K.NotFoundCard, { title: "This link doesn't work any more", action: { label: "Build your own test", to: "/custom-tests/new" } }));
  const other = await waitFor(() => $("a"), "the link");
  eq([text(other), other.getAttribute("href")], ["Build your own test", "/custom-tests/new"]);
});

await step("StudentOnly: the paused and creator pages keep the site's header and page container", async () => {
  mountGate({ gate: { state: "off" }, role: "student" });
  await waitFor(() => body().includes("Custom tests are paused right now."), "the paused page");
  assert($("nav[data-site-navbar]"), "the site Navbar is drawn");
  assert($("main") && $("main").contains($("h1")), "the card sits in the page container");
  await afterStep();
  mountGate({ gate: { state: "on" }, role: "creator" });
  await waitFor(() => body().includes("Custom tests are for student accounts."), "the creator page");
  assert($("nav[data-site-navbar]"), "the site Navbar is drawn");
});

await step("44 px targets: Undo, a dialog's ✕ (CtDialogContent), the SwitchRow", async () => {
  mount(h(K.UndoStub, { label: "Removed · Analogy", onUndo: () => {} }));
  const undo = await waitFor(() => button("Undo"), "Undo");
  assert(/\bh-11\b/.test(undo.className), `Undo is 44 px tall: ${undo.className}`);
  assert(!/overflow-hidden/.test(undo.closest("[data-paused]").className), "the stub does not clip its own Undo");
  assert(/\bh-8\b/.test(undo.closest("[data-paused]").className), "the stub stays 32 px");
  await afterStep();

  assert(/\[&>button:last-child\]:h-11/.test(K.CLOSE_TARGET_44) && /\[&>button:last-child\]:w-11/.test(K.CLOSE_TARGET_44), K.CLOSE_TARGET_44);
  assert(/right-0\.5/.test(K.CLOSE_TARGET_44) && /top-0\.5/.test(K.CLOSE_TARGET_44), "centred where the 16 px icon was (24 px in)");

  let flips = 0;
  let on = false;
  const Row = () => {
    const [checked, set] = React.useState(false);
    on = checked;
    return h(K.SwitchRow, { checked, onCheckedChange: (v) => { flips++; set(v); }, label: "Split into sections", description: "One section per subject." });
  };
  mount(h(Row));
  const label = await waitFor(() => $("label"), "the row");
  assert(/\bmin-h-11\b/.test(label.className), `the whole row is a 44 px target: ${label.className}`);
  $$("span", label).find((s) => text(s) === "Split into sections").click();
  await waitFor(() => on === true, "flipped by a tap on the words");
  $('[role="switch"]').click();
  await waitFor(() => on === false, "flipped back by the switch");
  eq(flips, 2, "each tap flips once");
});

await step("ModeCards one column below 400 px (\"Exam / mode\" wrapped at 360); TimeControl minutes in Inter, kept with min", async () => {
  mount(h(K.ModeCards, { value: "exam", onChange: () => {} }));
  const grid = await waitFor(() => $("fieldset > div"), "the cards");
  assert(/grid-cols-1/.test(grid.className) && /min-\[400px\]:grid-cols-2/.test(grid.className), grid.className);
  assert($$("label span").filter((s) => s.children.length === 0 && /^(Exam|Practice) mode$/.test(text(s))).every((s) => /whitespace-nowrap/.test(s.className)), "titles never wrap");
  await afterStep();
  // The builder's "Your test" step shows the pair side by side from 340 px (a full-width
  // column there, measured at 360): both modes are read in one glance. Still one column below it.
  mount(h(K.ModeCards, { value: "exam", onChange: () => {}, twoUp: true }));
  const twoUp = await waitFor(() => $("fieldset > div"), "the cards, two up");
  assert(/\bgrid-cols-1\b/.test(twoUp.className) && /min-\[340px\]:grid-cols-2/.test(twoUp.className), twoUp.className);
  assert(!/min-\[400px\]:grid-cols-2/.test(twoUp.className), "one breakpoint, not two: " + twoUp.className);
  eq($$("label").map(text), ["Exam modeAnswers at the end, like the real exam.", "Practice modeSee the answer right after each question."], "the same words");
  assert($$("label span").filter((s) => s.children.length === 0 && /^(Exam|Practice) mode$/.test(text(s))).every((s) => /whitespace-nowrap/.test(s.className)), "titles never wrap, two up");
  await afterStep();
  mount(h(K.TimeControl, { value: { kind: "suggested", minutes: 12 }, onChange: () => {}, n: 12, suggestedMinutes: 12, paceText: "About 1 min a question.", maxMinutes: 300 }));
  await waitFor(() => $("[data-time-choices]"), "the time");
  assert(/tabular-nums/.test($("[data-time-choices] label span span").className), "the minutes keep their width");
  assert($$("[data-time-choices] label > span:first-of-type").every((s) => /whitespace-nowrap/.test(s.className)), "no choice wraps inside its segment");
  assert(!/font-mono/.test(document.body.innerHTML), "no code font in a sentence");
  assert(document.body.textContent.includes("12\u00A0min"), "12 and min stay together");
});

finish();

function finish() {
  console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
  if (failures.length > 0) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
  }
  console.log("─".repeat(60) + "\n");
  cleanBundle();
  try { globalThis.window?.close?.(); } catch {}
  process.exit(failed > 0 ? 1 : 0);
}
