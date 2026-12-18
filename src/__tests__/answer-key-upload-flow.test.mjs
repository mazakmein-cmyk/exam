/**
 * ANSWER KEY — "UPLOAD KEY", DRIVEN FOR REAL
 *
 * Run with: node src/__tests__/answer-key-upload-flow.test.mjs
 *
 * The static pins (answer-key-upload-dialog.test.mjs) catch a deleted guard or
 * a renamed label; they cannot catch a Read JSON button that never reaches the
 * review, a Save that writes the excluded question, a cancelled screenshot
 * whose late reply still drags the creator into a review, or a close that
 * leaves the review behind. This mounts the real AnswerKeyDialog in jsdom on a
 * 75-question JEE paper (Mathematics 1-25, Physics 26-50 with 46-50 numeric,
 * Chemistry 51-75, Q60 multi, Q70 excluded) and walks what a creator walks:
 *
 *   1. grid → Upload key → both cards → paste a whole ChatGPT reply (prose +
 *      fence) → Read JSON → review (summary, Need a look, Will change) → Save →
 *      onSaveAnswer gets index strings / typed strings / sorted arrays, never
 *      the excluded, same or conflict rows → toast → grid shows the new key.
 *      Two rows cannot hold their answer in their type — Q22 says "2035" on a
 *      four-option question, Q23 is an import's placeholder MCQ (two sentinel
 *      options) — so they change type: a note under the chip, a line under
 *      Will change, and onSaveAnswerWithType("numeric", clearOptions true).
 *   2. a screenshot through the file input → Reading… → Cancel ignores the
 *      late reply → again → review from the function's reply → Save. Then a
 *      pasted screenshot (Ctrl+V) and a GIF that must be re-encoded as JPEG.
 *   3. the function's refusals show the §7.4 line and stay on the upload view.
 *   4. onSaveAnswer fails on the 3rd call → "Saved 3 of 63, then it stopped"
 *      (four writes run at once, so the in-flight ones finish and count) →
 *      "Save the remaining 60" finishes the job.
 *   5. canEdit false → no Upload key; either saver missing → no Upload key;
 *      no AI grant → no screenshot card + Tip.
 *   6. Escape / close drops the review; it opens on the grid again.
 *   plus client.ts units: prepareImage (resize, re-encode, unreadable, too
 *   large), applyAnswerKeyPlan (order, concurrency, stop), examHints.
 *
 * Supabase and the toast hook are stubbed in memory; nothing touches the
 * network. jsdom has no image decoder or canvas, so createImageBitmap and the
 * canvas methods are stubbed the way a browser would answer.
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
  console.log(`\n  SKIP  ${e?.message?.split("\n")[0] ?? e} (this suite needs esbuild + jsdom)`);
  process.exit(0);
}

// ─── jsdom globals — must exist before React DOM is evaluated ────────────────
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
const FORCE = [
  "Event", "CustomEvent", "EventTarget", "UIEvent", "FocusEvent", "KeyboardEvent",
  "MouseEvent", "PointerEvent", "InputEvent", "CompositionEvent", "ClipboardEvent",
  "DragEvent", "WheelEvent", "AnimationEvent", "TransitionEvent", "MutationObserver",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Blob", "File",
  "FileReader", "FormData", "Node", "Element", "HTMLElement", "Text", "Document",
  "DocumentFragment", "Range", "Selection", "Image",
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
window.HTMLElement.prototype.scrollIntoView ??= function () {};

// The dialog logs every refusal it shows (console.error). Those are expected
// here; keep them out of the output, let anything else through.
const consoleError = console.error;
const loggedByDialog = [];
console.error = (...args) => {
  if (typeof args[0] === "string" && args[0].startsWith("AnswerKeyDialog ")) loggedByDialog.push(args);
  else consoleError(...args);
};

// ─── The browser's image tools, as a browser would answer ────────────────────
const imageStub = { width: 1, height: 1, fail: false };
globalThis.createImageBitmap = async () => {
  if (imageStub.fail) throw new Error("The source image could not be decoded.");
  return { width: imageStub.width, height: imageStub.height, close() {} };
};
const canvasLog = [];
const canvasStub = { jpegBase64: "/9j/4AAQSkZJRgABAQ", pngBase64: "iVBORw0KGgoAAAANSUhEUg" };
window.HTMLCanvasElement.prototype.getContext = function () {
  return {
    fillStyle: "",
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "low",
    fillRect() {},
    drawImage: (_src, _x, _y, w, h) => canvasLog.push({ op: "draw", w, h }),
  };
};
const canvasesUsed = [];
window.HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
  canvasLog.push({ op: "encode", type, quality, w: this.width, h: this.height });
  canvasesUsed.push(this);
  if (type === "image/jpeg") return `data:image/jpeg;base64,${canvasStub.jpegBase64}`;
  return `data:image/png;base64,${canvasStub.pngBase64}`;
};
window.HTMLCanvasElement.prototype.toBlob = function (cb, type, quality) {
  cb(new window.Blob([this.toDataURL(type, quality)], { type: type || "image/png" }));
};

// ─── Bundle the real dialog, stubbing its I/O edges in memory ────────────────
const STUBS = {
  "@/integrations/supabase/client": `
    export const supabase = {
      from: (table) => {
        if (table !== "parsed_questions") throw new Error("test: unexpected table " + table);
        const b = {
          select() { return b; },
          in() { return b; },
          order() { return b; },
          range: async (from, to) => ({
            data: globalThis.__akRows().slice(from, to + 1).map((r) => JSON.parse(JSON.stringify(r))),
            error: null,
          }),
        };
        return b;
      },
      functions: { invoke: (name, opts) => globalThis.__akInvoke(name, opts) },
    };`,
  "@/hooks/use-toast": `
    export function useToast() { return { toast: (t) => { globalThis.__akToasts.push(t); return { id: "t" }; } }; }
    export const toast = (t) => { globalThis.__akToasts.push(t); return { id: "t" }; };`,
};
const OUT = resolve(ROOT, ".answer-key-upload-flow-test-bundle.mjs");
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { flushSync } from "react-dom";
      import AnswerKeyDialog from "@/components/AnswerKeyDialog";
      import * as client from "@/lib/answerKeyImport";
      export { React, createRoot, flushSync, AnswerKeyDialog, client };`,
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
  // renderMath pulls in KaTeX's stylesheet; jsdom has no use for it.
  loader: { ".css": "empty" },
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
let mod;
try {
  mod = await import(pathToFileURL(OUT).href);
} finally {
  try {
    rmSync(OUT);
  } catch {}
}
const { React, createRoot, AnswerKeyDialog, client } = mod;

// ─── Runner + DOM helpers ────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function step(name, fn) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
    passed++;
  } catch (e) {
    console.log(`FAIL  ${name}\n      ${e?.message ?? e}`);
    failed++;
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
async function waitFor(pred, label, timeout = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v;
    try {
      v = pred();
    } catch {}
    if (v) return v;
    await sleep(15);
  }
  throw new Error(`timed out waiting for: ${label}`);
}
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const buttons = () => [...document.querySelectorAll("button")];
const exactButton = (text) => buttons().find((b) => norm(b.textContent) === text);
const buttonStarting = (text) => buttons().find((b) => norm(b.textContent).startsWith(text));
const bodyText = () => norm(document.body.textContent);
const jsonBox = () => document.querySelector('textarea[aria-label="Answer key JSON"]');
const imageInput = () => document.querySelector('input[type="file"][accept^="image/"]');
const jsonInput = () => document.querySelector('input[type="file"][accept^=".json"]');
const summary = () => norm(document.querySelector('[data-testid="answer-key-summary"]')?.textContent);
const lookLines = () =>
  [...document.querySelectorAll('[data-testid="answer-key-need-a-look"] li')].map((li) => norm(li.textContent));
const chip = (n) => document.querySelector(`[data-testid="answer-key-will-change"] li[data-q="${n}"]`);
/** The grid chip for question n, e.g. "11.(4)". */
const gridChip = (n) =>
  [...document.querySelectorAll("button, div")].find((el) => new RegExp(`^${n}\\.\\(`).test(norm(el.textContent)) && el.children.length <= 3);
function setTextarea(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
function chooseFile(input, file) {
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
}
const keydown = (target, init) =>
  target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));

const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const pngFile = (name = "key.png") =>
  new window.File([Buffer.from(PNG_1x1, "base64")], name, { type: "image/png" });

// ─── The paper ───────────────────────────────────────────────────────────────
const OPTS4 = ["<p>first</p>", "<p>second</p>", "<p>third</p>", "<p>fourth</p>"];
const SECTIONS = [
  { id: "sM", name: "Mathematics" },
  { id: "sP", name: "Physics" },
  { id: "sC", name: "Chemistry" },
];
/** What every import writes for a numeric question it cannot encode: a "single" row with these two options and no answer. */
const PLACEHOLDER_OPTIONS = ["[Manual entry needed — unsupported type in v1]", "[See PDF Q23 for the actual answer]"];
/** 75 questions; Q1-Q10 already hold option ((n % 4) + 1), the rest no key. Q23 is an import's placeholder MCQ. */
function jeeRows() {
  const rows = [];
  for (let n = 1; n <= 75; n++) {
    const section_id = n <= 25 ? "sM" : n <= 50 ? "sP" : "sC";
    let answer_type = "single";
    if (n >= 46 && n <= 50) answer_type = "numeric";
    if (n === 60) answer_type = "multi";
    rows.push({
      id: `q${n}`,
      section_id,
      q_no: n,
      text: `<p>Question ${n}</p>`,
      options: n === 23 ? PLACEHOLDER_OPTIONS : answer_type === "numeric" ? [] : OPTS4,
      option_image_urls: null,
      answer_type,
      correct_answer: n <= 10 ? String(n % 4) : null,
      question_group_id: n === 11 ? "g11" : null,
      is_excluded: n === 70,
    });
  }
  return rows;
}

/** The ChatGPT key: option (n % 4) + 1 everywhere, a few planted rows. */
const NUMERIC = { 46: "2035", 47: "0.5", 48: "-3", 49: "12", 50: "7" };
function chatGptAnswers() {
  const answers = {};
  for (let n = 1; n <= 75; n++) {
    if (n === 40) continue; // missing from the key
    if (n === 22) answers[n] = "2035"; // a numeric answer on a four-option question
    else if (NUMERIC[n]) answers[n] = NUMERIC[n];
    else if (n === 60) answers[n] = [3, 1];
    else answers[n] = (n % 4) + 1;
  }
  answers[76] = 2; // not in this paper
  return answers;
}
const chatGptReply = [
  "Sure! Here is the answer key as JSON:",
  "",
  "```json",
  JSON.stringify({ schema: "mocksetu-answer-key-1", answers: chatGptAnswers() }, null, 2),
  "```",
  "",
  "Let me know if anything looks off.",
].join("\n");

// ─── Mounting ────────────────────────────────────────────────────────────────
let store = jeeRows();
/** Set before a mount to change the paper that mount loads; cleared by the next mount. */
let rowsTweak = null;
globalThis.__akRows = () => store;
globalThis.__akToasts = [];
globalThis.__akInvoke = async () => {
  throw new Error("test: functions.invoke was not scripted");
};

let root = null;
let container = null;
let props = null;
/** onSaveAnswer calls, onSaveAnswerWithType calls, and every call's id in the order they started. */
const saves = [];
const typedSaves = [];
const calls = [];
let saveBehaviour = async () => {};

function render(next) {
  props = { ...props, ...next };
  root.render(React.createElement(AnswerKeyDialog, props));
}
async function mount(extra = {}) {
  if (root) {
    root.unmount();
    container.remove();
    await sleep(30);
  }
  store = rowsTweak ? rowsTweak(jeeRows()) : jeeRows();
  rowsTweak = null;
  saves.length = 0;
  typedSaves.length = 0;
  calls.length = 0;
  globalThis.__akToasts.length = 0;
  saveBehaviour = async () => {};
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  props = {
    open: true,
    onOpenChange: (o) => render({ open: o }),
    examId: "e1",
    examName: "JEE Main mock",
    sections: SECTIONS,
    canEdit: true,
    canUploadScreenshot: true,
    onSaveAnswer: async (id, groupId, value) => {
      saves.push({ id, groupId, value });
      calls.push(id);
      await saveBehaviour(calls.length, id);
      const row = store.find((r) => r.id === id);
      if (row) row.correct_answer = value;
      return { correct_answer: value };
    },
    // The page's typed saver: the type changes with the answer; the options go
    // when the answer is typed now (ExamDetail.saveAnswerKeyAnswerWithType).
    onSaveAnswerWithType: async (id, groupId, value, answerType, clearOptions) => {
      typedSaves.push({ id, groupId, value, answerType, clearOptions });
      calls.push(id);
      await saveBehaviour(calls.length, id);
      const row = store.find((r) => r.id === id);
      if (row) {
        row.correct_answer = value;
        row.answer_type = answerType;
        if (clearOptions) {
          row.options = null;
          row.option_image_urls = null;
        }
      }
      return { ...(row ?? {}), correct_answer: value, answer_type: answerType };
    },
    ...extra,
  };
  root.render(React.createElement(AnswerKeyDialog, props));
  await waitFor(() => /74 questions/.test(bodyText()), "the grid loaded (Q70 is excluded from the count)");
}
const byId = (id) => saves.find((s) => s.id === id);
const typedById = (id) => typedSaves.find((s) => s.id === id);

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- 1. JSON from ChatGPT, end to end ---");

await mount();

await step("the grid offers Upload key next to Copy", async () => {
  const up = exactButton("Upload key");
  assert(up, "Upload key button");
  assert(up.getAttribute("title") === "Replace the answers with a screenshot of the key or a JSON file", "title");
  const toolbarButtons = [...up.parentElement.querySelectorAll("button")].map((b) => norm(b.textContent));
  assert(toolbarButtons.indexOf("Copy") >= 0 && toolbarButtons.indexOf("Copy") < toolbarButtons.indexOf("Upload key"), "after Copy");
});

await step("Upload key shows both cards, the guide link and a disabled Read JSON", async () => {
  exactButton("Upload key").click();
  await waitFor(jsonBox, "JSON box");
  const t = bodyText();
  assert(/Upload the answer key/.test(t), "heading");
  assert(t.includes("The answers you upload replace the ones in this paper. You check a summary first; nothing is saved until you press Save."), "lede");
  assert(t.includes("Screenshot or photo") && t.includes("JSON from ChatGPT"), "both cards");
  assert(t.includes("or drop it here · or press Ctrl+V to paste a screenshot"), "drop zone line");
  assert(!t.includes("Tip: ChatGPT can read a screenshot"), "no Tip line when the screenshot card shows");
  const link = [...document.querySelectorAll("a")].find((a) => norm(a.textContent) === "Get the prompt and the steps");
  assert(link && link.getAttribute("href") === "/answer-key-json-guide", "guide link");
  assert(link.getAttribute("target") === "_blank" && /noopener/.test(link.getAttribute("rel")), "new tab");
  assert(exactButton("Read JSON").disabled, "Read JSON disabled while empty");
  assert(imageInput() && jsonInput(), "both file inputs");
  const zone = document.querySelector('[data-testid="answer-key-drop-zone"]');
  assert(zone.getAttribute("role") === "button" && zone.tabIndex === 0, "drop zone is a focusable button");
  assert(!exactButton("Upload key"), "toolbar hidden in the upload view");
});

await step("text that is not JSON shows the message under the box and keeps the text", async () => {
  setTextarea(jsonBox(), "the answers are 1 b 2 c");
  exactButton("Read JSON").click();
  await waitFor(() => document.querySelector('[role="alert"]'), "error line");
  assert(norm(document.querySelector('[role="alert"]').textContent) ===
    "This is not valid JSON. Copy the whole reply, from the first { to the last }.", "invalid_json message");
  assert(jsonBox().value === "the answers are 1 b 2 c", "text stays");
  assert(!/Check before saving/.test(bodyText()), "no review");
});

await step("a whole ChatGPT reply (prose + fence) → Read JSON → the review's summary", async () => {
  setTextarea(jsonBox(), chatGptReply);
  assert(!document.querySelector('[role="alert"]'), "editing clears the old error");
  exactButton("Read JSON").click();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  assert(summary() === "Found 75 answers. 63 will change, 10 already the same, 1 needs a look.", `summary: ${summary()}`);
});

await step("Need a look names the missing question and the stray key row, not the rows that change type", async () => {
  const lines = lookLines();
  assert(!lines.some((l) => /Q22|Q23|2035/.test(l)), `no conflict for a number on a choice question: ${JSON.stringify(lines)}`);
  assert(lines.includes("Not in the key: Q40"), "missing line");
  assert(lines.includes("In the key but not in this paper: 76"), "unmatched line");
  assert(lines.includes("Excluded from scoring, left as is: Q70"), "excluded line");
});

await step("the Need a look box ends with: Only the answers under Will change are saved.", async () => {
  const box = document.querySelector('[data-testid="answer-key-need-a-look"]')?.closest("section");
  assert(box, "the box");
  const last = norm(box.lastElementChild?.textContent);
  assert(last === "Only the answers under Will change are saved.", `footer: ${last}`);
});

await step("Will change shows old → new chips with the arrow icon, notes, and section headings", async () => {
  const c11 = chip(11);
  assert(c11 && norm(c11.textContent) === "11.—4", `Q11 chip: ${norm(c11?.textContent)}`);
  assert(c11.querySelector("svg"), "lucide arrow icon, not a typed arrow");
  assert(!/→/.test(c11.textContent), "no typed arrow");
  assert(norm(chip(46).textContent) === "46.—2035", "numeric chip");
  assert(norm(chip(60).textContent) === "60.—1, 3", "multi chip");
  assert(/the key printed it like an option number; this is a numeric question/.test(chip(50).textContent), "note under Q50");
  for (const n of [1, 10, 40, 70]) assert(!chip(n), `Q${n} must not be a change`);
  assert(/Will change \(63\)/.test(bodyText()), "heading count");
  assert(/Already the same \(10\)/.test(bodyText()), "same heading");
  assert(bodyText().includes("10 answers already match the key and are left as they are."), "same line");
  const headings = [...document.querySelectorAll("h5")].map((h) => norm(h.textContent));
  assert(headings.join("|") === "Mathematics|Physics|Chemistry", `section headings: ${headings}`);
  assert(exactButton("Save 63 answers") && exactButton("Back"), "footer buttons");
});

await step("a number on a choice question and a placeholder change type: the chip's note and the line under Will change", async () => {
  const c22 = chip(22);
  assert(c22 && norm(c22.textContent).startsWith("22.—2035"), `Q22 chip: ${norm(c22?.textContent)}`);
  assert(/becomes a numeric question; its 4 options are removed/.test(c22.textContent), "note under Q22");
  const c23 = chip(23);
  assert(c23 && norm(c23.textContent).startsWith("23.—4"), `Q23 chip: ${norm(c23?.textContent)}`);
  assert(/becomes a numeric question; its 2 placeholder options are removed/.test(c23.textContent), 'the placeholder\'s "4" is the number 4');
  const line = document.querySelector('[data-testid="answer-key-retype-line"]');
  assert(line && norm(line.textContent) === "2 of these also change the question's type or options to match the key; their notes say how.", `retype line: ${norm(line?.textContent)}`);
  assert(/Will change \(63\)/.test(bodyText()) && line.compareDocumentPosition(c22) & Node.DOCUMENT_POSITION_FOLLOWING, "the line sits above the chips");
});

await step("Back keeps the pasted text; Read JSON again returns to the same review", async () => {
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");
  assert(jsonBox().value === chatGptReply, "text kept");
  exactButton("Read JSON").click();
  await waitFor(() => exactButton("Save 63 answers"), "review again");
});

await step("Save writes 63 answers with the stored shapes, four at a time, the two type changes through the typed saver, and never the others", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  saveBehaviour = async () => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await sleep(15);
    inFlight--;
  };
  exactButton("Save 63 answers").click();
  await waitFor(() => /^Saving \d+ of 63…$/.test(norm(buttonStarting("Saving")?.textContent)), "Saving N of 63…");
  assert(exactButton("Back").disabled, "Back disabled while saving");
  await waitFor(() => !/Check before saving/.test(bodyText()), "back on the grid");
  assert(saves.length === 61 && typedSaves.length === 2, `61 + 2 calls, got ${saves.length} + ${typedSaves.length}`);
  assert(maxInFlight === 4, `four at a time, saw ${maxInFlight}`);
  assert(new Set(calls).size === 63, "each question once");
  assert(JSON.stringify(byId("q11")) === JSON.stringify({ id: "q11", groupId: "g11", value: "3" }), `Q11: ${JSON.stringify(byId("q11"))}`);
  assert(byId("q12").value === "0" && byId("q12").groupId === null, "Q12 option 1 → index 0");
  assert(byId("q46").value === "2035" && byId("q47").value === "0.5" && byId("q48").value === "-3", "numeric strings");
  assert(byId("q50").value === "7", "Q50 numeric from a single digit");
  assert(JSON.stringify(byId("q60").value) === JSON.stringify(["0", "2"]), `multi sorted: ${JSON.stringify(byId("q60").value)}`);
  assert(
    JSON.stringify(typedById("q22")) === JSON.stringify({ id: "q22", groupId: null, value: "2035", answerType: "numeric", clearOptions: true }),
    `Q22 typed save: ${JSON.stringify(typedById("q22"))}`,
  );
  assert(
    JSON.stringify(typedById("q23")) === JSON.stringify({ id: "q23", groupId: null, value: "4", answerType: "numeric", clearOptions: true }),
    `Q23 typed save: ${JSON.stringify(typedById("q23"))}`,
  );
  for (const n of [1, 4, 10, 22, 23, 40, 70]) assert(!byId(`q${n}`), `Q${n} must not go through onSaveAnswer`);
  for (const n of [1, 4, 10, 11, 40, 46, 60, 70]) assert(!typedById(`q${n}`), `Q${n} must not go through the typed saver`);
  // In row order: the first four launched are the first four "set" rows.
  assert(calls.slice(0, 4).join(",") === "q11,q12,q13,q14", `order: ${calls.slice(0, 4)}`);
});

await step("the toast says how many were saved and the grid shows the new key, typed answers included", async () => {
  const t = globalThis.__akToasts.at(-1);
  assert(t && t.title === "Answer key updated" && t.description === "63 answers saved.", `toast: ${JSON.stringify(t)}`);
  await waitFor(() => exactButton("Upload key"), "grid toolbar");
  assert(norm(gridChip(11)?.textContent) === "11.(4)", `Q11 in the grid: ${norm(gridChip(11)?.textContent)}`);
  assert(norm(gridChip(46)?.textContent) === "46.(2035)", "Q46 in the grid");
  assert(norm(gridChip(60)?.textContent) === "60.(1, 3)", "Q60 in the grid");
  assert(norm(gridChip(22)?.textContent) === "22.(2035)", `Q22 is a numeric question now: ${norm(gridChip(22)?.textContent)}`);
  assert(norm(gridChip(23)?.textContent) === "23.(4)", `Q23 is the number 4, not option 4: ${norm(gridChip(23)?.textContent)}`);
});

await step("uploading the same key again finds nothing to save", async () => {
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  assert(jsonBox().value === chatGptReply, "the text is still there while the dialog stays open");
  exactButton("Read JSON").click();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  assert(summary() === "Found 75 answers. 73 already the same, 1 needs a look.", `summary: ${summary()}`);
  assert(!document.querySelector('[data-testid="answer-key-retype-line"]'), "no type changes left");
  const b = exactButton("Nothing to save");
  assert(b && b.disabled, "Nothing to save, disabled");
});

await step("a .json file from Choose file fills the box and goes straight to the review", async () => {
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");
  setTextarea(jsonBox(), "");
  const text = JSON.stringify({ sections: [{ name: "Physics", answers: { 26: "b" } }, { name: "Chemistry", answers: { 51: "c" } }] });
  chooseFile(jsonInput(), new window.File([text], "key.json", { type: "application/json" }));
  await waitFor(() => /Check before saving/.test(bodyText()), "review from the file");
  assert(/Found 2 answers\. 2 will change/.test(summary()), `summary: ${summary()}`);
  assert(norm(chip(26).textContent) === "26.32", `Q26 chip: ${norm(chip(26).textContent)}`);
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");
  assert(jsonBox().value === text, "the file's text is in the box");
});

await step("a restart-numbered paper with an unheaded key shows the reason and no review", async () => {
  // Same dialog, a different paper: two sections both numbered 1-3.
  store = [
    ...[1, 2, 3].map((n) => ({ ...jeeRows()[n - 1], id: `a${n}`, section_id: "sA", q_no: n, correct_answer: null })),
    ...[1, 2, 3].map((n) => ({ ...jeeRows()[n - 1], id: `b${n}`, section_id: "sB", q_no: n, correct_answer: null })),
  ];
  render({ open: false });
  await sleep(30);
  render({ open: true, examId: "e2", sections: [{ id: "sA", name: "Part A" }, { id: "sB", name: "Part B" }] });
  await waitFor(() => /6 questions/.test(bodyText()), "restart paper loaded");
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  assert(jsonBox().value === "", "closing emptied the box");
  setTextarea(jsonBox(), '{ "answers": { "1": 1, "2": 2, "3": 3 } }');
  exactButton("Read JSON").click();
  await waitFor(() => document.querySelector('[role="alert"]'), "error line");
  assert(/This paper restarts the numbering in each section, but the key has no section headings/.test(
    document.querySelector('[role="alert"]').textContent), "the plan error is the red line");
  assert(!/Check before saving/.test(bodyText()), "review not entered");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- 2. A screenshot, read by the function ---");

function extractReply() {
  const entries = (a, b) =>
    Array.from({ length: b - a + 1 }, (_, i) => a + i).map((n) => {
      if (NUMERIC[n]) return { n, value: NUMERIC[n], kind: NUMERIC[n].length > 1 ? "number" : "option" };
      if (n === 60) return { n, value: "1,3", kind: "option" };
      return { n, value: "1", kind: "option" };
    });
  return {
    ok: true,
    version: "2026-12-17.extract-1",
    model: "gemini-3.5-flash",
    key: {
      found: true,
      groups: [
        { label: "MATHEMATICS", entries: entries(1, 25) },
        { label: "PHYSICS", entries: entries(26, 50) },
        { label: "CHEMISTRY", entries: entries(51, 75) },
      ],
      notes: "Two sets were printed; Set A was used.",
    },
  };
}
const invokes = [];
let releaseInvoke = null;
function scriptInvoke(result) {
  releaseInvoke = null;
  globalThis.__akInvoke = (name, opts) => {
    invokes.push({ name, opts });
    return new Promise((r) => {
      releaseInvoke = () => r(result);
    });
  };
}

await mount();

await step("a PNG through the file input → Reading the answer key… with Cancel", async () => {
  scriptInvoke({ data: extractReply(), error: null });
  exactButton("Upload key").click();
  await waitFor(imageInput, "image input");
  chooseFile(imageInput(), pngFile());
  await waitFor(() => /Reading the answer key…/.test(bodyText()), "reading view");
  assert(bodyText().includes("AI usually takes 5 to 20 seconds."), "time line");
  assert(exactButton("Cancel"), "Cancel");
  await waitFor(() => invokes.length === 1, "function called");
  const { name, opts } = invokes[0];
  assert(name === "answer-key-extract", `function name ${name}`);
  assert(opts.body.image === PNG_1x1 && opts.body.mime === "image/png", "the file's own bytes and type, untouched");
  // The paper's name rides with the sections (it picks or checks a version
  // of a key that prints several): the dialog's own examName.
  assert(JSON.stringify(opts.body.exam) === JSON.stringify({ title: "JEE Main mock", sections: [
    { name: "Mathematics", count: 25, first: 1, last: 25 },
    { name: "Physics", count: 25, first: 26, last: 50 },
    { name: "Chemistry", count: 25, first: 51, last: 75 },
  ] }), `exam hints: ${JSON.stringify(opts.body.exam)}`);
});

await step("Cancel returns to the upload view and the late reply is ignored", async () => {
  exactButton("Cancel").click();
  await waitFor(jsonBox, "upload view");
  releaseInvoke();
  await sleep(80);
  assert(!/Check before saving/.test(bodyText()), "a cancelled read must not open the review");
  assert(jsonBox(), "still on the upload view");
});

await step("the same picture again → the review from the function's reply", async () => {
  chooseFile(imageInput(), pngFile());
  await waitFor(() => invokes.length === 2, "second call");
  releaseInvoke();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  // Q4 and Q8 already hold option 1; Q70 is excluded; the rest change.
  assert(summary() === "Found 75 answers. 72 will change, 2 already the same.", `summary: ${summary()}`);
  const lines = lookLines();
  assert(lines.includes("Note from the AI: Two sets were printed; Set A was used."), `AI note: ${JSON.stringify(lines)}`);
  assert(norm(chip(1).textContent) === "1.21", `Q1 chip: ${norm(chip(1).textContent)}`);
  assert(norm(chip(49).textContent) === "49.—12", "numeric from the picture");
  // The picture says "1" for the placeholder Q23: the number 1, with a type change.
  assert(norm(chip(23).textContent).startsWith("23.—1") && /its 2 placeholder options are removed/.test(chip(23).textContent), `Q23: ${norm(chip(23).textContent)}`);
  assert(norm(document.querySelector('[data-testid="answer-key-retype-line"]')?.textContent) ===
    "1 of these also changes the question's type or options to match the key; its note says how.", "singular retype line");
});

await step("Save writes the picture's key", async () => {
  exactButton("Save 72 answers").click();
  await waitFor(() => exactButton("Upload key"), "grid");
  assert(saves.length === 71 && typedSaves.length === 1, `71 + 1 calls, got ${saves.length} + ${typedSaves.length}`);
  assert(byId("q1").value === "0" && byId("q49").value === "12" && JSON.stringify(byId("q60").value) === '["0","2"]', "shapes");
  assert(typedById("q23")?.value === "1" && typedById("q23").answerType === "numeric" && typedById("q23").clearOptions === true, "Q23 typed");
  assert(!byId("q70") && !byId("q4") && !byId("q8"), "excluded and same rows untouched");
  assert(globalThis.__akToasts.at(-1)?.description === "72 answers saved.", "toast");
});

await step("Ctrl+V of a screenshot in the upload view reads it", async () => {
  scriptInvoke({ data: extractReply(), error: null });
  exactButton("Upload key").click();
  const zone = await waitFor(() => document.querySelector('[data-testid="answer-key-drop-zone"]'), "drop zone");
  const file = pngFile("pasted.png");
  const ev = new window.Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "clipboardData", {
    value: { items: [{ kind: "file", type: "image/png", getAsFile: () => file }], files: [file], types: ["Files"] },
  });
  zone.dispatchEvent(ev);
  await waitFor(() => invokes.length === 3, "pasted picture sent");
  assert(ev.defaultPrevented, "the paste is taken");
  releaseInvoke();
  await waitFor(() => /Check before saving/.test(bodyText()), "review from the pasted picture");
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");
});

await step("text pasted into the JSON box is left to the box", async () => {
  const before = invokes.length;
  const ev = new window.Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "clipboardData", {
    value: { items: [{ kind: "string", type: "text/plain", getAsFile: () => null }], files: [], types: ["text/plain"] },
  });
  jsonBox().dispatchEvent(ev);
  await sleep(50);
  assert(!ev.defaultPrevented && invokes.length === before && jsonBox(), "no read, no preventDefault");
});

await step("a GIF is re-encoded as JPEG before it is sent; a 4400 px picture is scaled to 2200", async () => {
  canvasLog.length = 0;
  chooseFile(imageInput(), new window.File([Buffer.from("GIF89a-fake")], "key.gif", { type: "image/gif" }));
  await waitFor(() => invokes.length === 4, "GIF sent");
  const gif = invokes[3].opts.body;
  assert(gif.mime === "image/jpeg" && gif.image === canvasStub.jpegBase64, `GIF → JPEG: ${gif.mime}`);
  assert(canvasLog.some((c) => c.op === "encode" && c.type === "image/jpeg" && c.quality === 0.9), "JPEG at 0.9");
  releaseInvoke();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");

  canvasLog.length = 0;
  imageStub.width = 4400;
  imageStub.height = 3300;
  chooseFile(imageInput(), pngFile("big.png"));
  await waitFor(() => invokes.length === 5, "big PNG sent").finally(() => {
    imageStub.width = 1;
    imageStub.height = 1;
  });
  const big = invokes[4].opts.body;
  assert(big.mime === "image/png" && big.image === canvasStub.pngBase64, "a scaled PNG stays PNG");
  const enc = canvasLog.find((c) => c.op === "encode");
  assert(enc && enc.w === 2200 && enc.h === 1650, `scaled to ${enc?.w}×${enc?.h}`);
  releaseInvoke();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");
});

/** A drag event carrying `files` (types "Files"), or text when files is null. */
function dragEvent(type, files, init = {}) {
  const ev = new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(ev, "dataTransfer", {
    value: files
      ? { types: ["Files"], files, items: files.map((f) => ({ kind: "file", type: f.type, getAsFile: () => f })) }
      : { types: ["text/plain"], files: [], items: [] },
  });
  return ev;
}

await step("the drop zone keeps its highlight while the pointer crosses its own text", async () => {
  const zone = document.querySelector('[data-testid="answer-key-drop-zone"]');
  const lit = () => document.querySelector('[data-testid="answer-key-drop-zone"]').className.includes("bg-primary/[0.04]");
  zone.dispatchEvent(dragEvent("dragover", [pngFile()]));
  await waitFor(lit, "highlight on dragover");
  zone.dispatchEvent(dragEvent("dragleave", [pngFile()], { relatedTarget: zone.firstElementChild }));
  await sleep(30);
  assert(lit(), "moving onto the zone's own text must not drop the highlight");
  zone.dispatchEvent(dragEvent("dragleave", [pngFile()], { relatedTarget: null }));
  await waitFor(() => !lit(), "leaving the zone drops the highlight");
});

await step("a file dropped off the drop zone is taken, not opened by the browser", async () => {
  const card = jsonBox().closest("section");
  // dragover must be cancelled or the browser will not even fire drop here
  // (it opens the file in the tab instead).
  const over = dragEvent("dragover", [pngFile()]);
  card.dispatchEvent(over);
  assert(over.defaultPrevented, "dragover with files over the JSON card is accepted");
  // A .json file dropped on the JSON card is read like Choose file.
  const text = JSON.stringify({ answers: { 26: 2, 27: 3 } });
  const drop = dragEvent("drop", [new window.File([text], "key.json", { type: "application/json" })]);
  jsonBox().dispatchEvent(drop);
  assert(drop.defaultPrevented, "the drop is taken");
  await waitFor(() => /Check before saving/.test(bodyText()), "review from the dropped JSON file");
  assert(/^Found 2 answers\./.test(summary()), `summary: ${summary()}`);
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");
  assert(jsonBox().value === text, "the dropped file's text is in the box");
  // A picture dropped next to the zone is read like one dropped on it.
  const before = invokes.length;
  jsonBox().closest("section").dispatchEvent(dragEvent("drop", [pngFile("beside.png")]));
  await waitFor(() => invokes.length === before + 1, "picture dropped beside the zone is sent");
  releaseInvoke();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  exactButton("Back").click();
  await waitFor(jsonBox, "upload view");
  // Text dragged into the box is left to the box.
  const textDrop = dragEvent("drop", null);
  jsonBox().dispatchEvent(textDrop);
  assert(!textDrop.defaultPrevented, "a text drop is not taken");
  // Off the upload view nothing is listened for.
  exactButton("Back to the key").click();
  await waitFor(() => exactButton("Upload key"), "grid");
  const gridDrop = dragEvent("drop", [pngFile()]);
  document.body.dispatchEvent(gridDrop);
  assert(!gridDrop.defaultPrevented && invokes.length === before + 1, "the grid view does not take drops");
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- 3. The function's refusals ---");

const refusal = (status, body) => ({
  data: null,
  error: Object.assign(new Error("Edge Function returned a non-2xx status code"), {
    context: { status, json: async () => body },
  }),
});
const REFUSALS = [
  [
    "not_enabled (403)",
    refusal(403, { error: { code: "not_enabled", message: "AI reading is not switched on for this account." } }),
    "AI reading is not switched on for your account. Use the JSON way instead.",
  ],
  [
    "not_enabled in a 200 envelope",
    { data: { error: { code: "not_enabled" } }, error: null },
    "AI reading is not switched on for your account. Use the JSON way instead.",
  ],
  [
    "a gateway 404 (not deployed)",
    { data: null, error: Object.assign(new Error("not found"), { context: { status: 404, json: async () => { throw new Error("html"); } } }) },
    "The screenshot reader is not set up on this site yet. Use the JSON way, or tell the MockSetu admin (function answer-key-extract).",
  ],
  [
    "empty_reply",
    refusal(502, { error: { code: "empty_reply", message: "No answer key was found in this picture." } }),
    "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers.",
  ],
  [
    "empty_reply carrying the reply's note (what the picture is, what to upload)",
    refusal(502, { error: { code: "empty_reply", message: "This key lists question IDs, not question numbers. Upload a key with question numbers, like a coaching key." } }),
    "This key lists question IDs, not question numbers. Upload a key with question numbers, like a coaching key.",
  ],
  [
    "empty_reply with no message of its own",
    refusal(502, { error: { code: "empty_reply" } }),
    "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers.",
  ],
  [
    "empty_reply in a 200 envelope with no message",
    { data: { error: { code: "empty_reply" } }, error: null },
    "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers.",
  ],
  [
    "found:false in a 200",
    { data: { ok: true, key: { found: false, groups: [], notes: "" } }, error: null },
    "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers.",
  ],
  [
    "gemini_failed keeps the function's message",
    refusal(502, { error: { code: "gemini_failed", message: "Gemini is busy on every key. Try again in a minute." } }),
    "Gemini is busy on every key. Try again in a minute.",
  ],
  [
    "sign_in_required",
    refusal(401, { error: { code: "sign_in_required", message: "Sign in first." } }),
    "Your session has expired. Sign in again.",
  ],
  [
    "a gateway 401 with no envelope (expired session, verify_jwt)",
    { data: null, error: Object.assign(new Error("non-2xx"), { context: { status: 401, json: async () => ({ code: 401, message: "Invalid JWT" }) } }) },
    "Your session has expired. Sign in again.",
  ],
  [
    "anything else",
    refusal(500, { error: { code: "boom", message: "stack trace here" } }),
    "Could not read the picture. Try again in a moment.",
  ],
];
for (const [label, result, line] of REFUSALS) {
  await step(`${label} → the §7.4 line, still on the upload view`, async () => {
    globalThis.__akInvoke = async () => result;
    chooseFile(imageInput(), pngFile());
    await waitFor(() => norm(document.querySelector('[role="alert"]')?.textContent) === line, `red line "${line}"`)
      .catch(() => {
        throw new Error(`line: ${norm(document.querySelector('[role="alert"]')?.textContent)}`);
      });
    assert(jsonBox() && !/Check before saving/.test(bodyText()), "upload view stays");
  });
}

await step("a picture the browser cannot open says so without calling the function", async () => {
  let called = false;
  globalThis.__akInvoke = async () => {
    called = true;
    return { data: extractReply(), error: null };
  };
  imageStub.fail = true;
  const savedCreateObjectURL = URL.createObjectURL;
  URL.createObjectURL = undefined; // no <img> fallback in jsdom
  try {
    chooseFile(imageInput(), new window.File([Buffer.from("not an image")], "key.heic", { type: "image/heic" }));
    await waitFor(() => /Could not read this image/.test(document.querySelector('[role="alert"]')?.textContent ?? ""), "unreadable line");
  } finally {
    imageStub.fail = false;
    URL.createObjectURL = savedCreateObjectURL;
  }
  assert(norm(document.querySelector('[role="alert"]').textContent) === "Could not read this image. Use a PNG or JPG screenshot.", "message");
  assert(!called, "the function is not called");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- 4. A save that stops half way ---");

await mount();

await step("the 3rd write fails → Saved 3 of 63, then it stopped, and Save the remaining 60", async () => {
  saveBehaviour = async (callNo) => {
    await sleep(callNo === 3 ? 2 : 20);
    if (callNo === 3) throw new Error("network down.");
  };
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  setTextarea(jsonBox(), chatGptReply);
  exactButton("Read JSON").click();
  await waitFor(() => exactButton("Save 63 answers"), "review");
  exactButton("Save 63 answers").click();
  await waitFor(() => /then it stopped/.test(bodyText()), "failure line");
  // Writes 1-4 start together; 3 fails, 1, 2 and 4 were already running and land.
  assert(calls.length === 4, `no write starts after the failure (got ${calls.length})`);
  const line = norm(document.querySelector('[role="alert"]').textContent);
  assert(line === "Saved 3 of 63, then it stopped: network down. The saved answers stay. Press Save again for the rest.", `line: ${line}`);
  assert(exactButton("Save the remaining 60"), "retry button");
  assert(!exactButton("Back").disabled, "Back enabled again");
  assert(chip(11).getAttribute("title") === "Saved" && chip(13).getAttribute("title") !== "Saved", "saved chips are marked");
  assert(!globalThis.__akToasts.some((t) => t.title === "Answer key updated"), "no success toast yet");
});

await step("Save the remaining 60 writes the rest (the failed one again), then the success toast", async () => {
  saveBehaviour = async () => {};
  exactButton("Save the remaining 60").click();
  await waitFor(() => exactButton("Upload key"), "grid");
  assert(calls.length === 4 + 60, `64 calls, got ${calls.length}`);
  const ids = calls.slice(4);
  assert(!ids.includes("q11") && !ids.includes("q12") && !ids.includes("q14") && ids.includes("q13"), "only the unsaved rows");
  assert(ids.includes("q22") && ids.includes("q23") && typedSaves.length === 2, "the type changes were among the rest");
  assert(globalThis.__akToasts.at(-1)?.description === "63 answers saved.", `toast: ${JSON.stringify(globalThis.__akToasts.at(-1))}`);
  assert(norm(gridChip(13)?.textContent) === "13.(2)", "Q13 saved on the retry");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- 5. Who sees what ---");

await step("canEdit false → no Upload key", async () => {
  await mount({ canEdit: false, editDisabledReason: "Unpublish the exam to edit answers." });
  assert(exactButton("Copy"), "Copy still there");
  assert(!exactButton("Upload key"), "no Upload key on a read-only key");
});

await step("no onSaveAnswer → no Upload key (a Save that cannot write is never offered)", async () => {
  await mount({ onSaveAnswer: undefined });
  assert(exactButton("Copy"), "Copy still there");
  assert(!exactButton("Upload key"), "no Upload key without a way to save");
});

await step("no onSaveAnswerWithType → no Upload key (a Save that cannot write a type change is never offered)", async () => {
  await mount({ onSaveAnswerWithType: undefined });
  assert(exactButton("Copy"), "Copy still there");
  assert(!exactButton("Upload key"), "no Upload key without the typed saver");
});

await step("no AI grant → JSON card only, with the Tip line; a pasted picture is ignored", async () => {
  await mount({ canUploadScreenshot: false });
  let called = false;
  globalThis.__akInvoke = async () => {
    called = true;
    return { data: extractReply(), error: null };
  };
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  const t = bodyText();
  assert(!t.includes("Screenshot or photo") && !imageInput(), "no screenshot card");
  assert(t.includes("Tip: ChatGPT can read a screenshot of the key too; the steps show how."), "Tip line");
  assert(t.includes("JSON from ChatGPT"), "JSON card");
  const file = pngFile();
  const ev = new window.Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "clipboardData", { value: { items: [{ kind: "file", type: "image/png", getAsFile: () => file }] } });
  jsonBox().parentElement.dispatchEvent(ev);
  await sleep(50);
  assert(!called && !ev.defaultPrevented && !/Reading the answer key/.test(bodyText()), "paste ignored");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- 6. Closing drops the review ---");

await step("Escape in the review closes; reopening shows the grid, empty box, no review", async () => {
  await mount();
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  setTextarea(jsonBox(), chatGptReply);
  exactButton("Read JSON").click();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  keydown(document.activeElement || document.body, { key: "Escape" });
  await waitFor(() => props.open === false, "Escape asked to close");
  await sleep(50);
  render({ open: true });
  await waitFor(() => exactButton("Upload key"), "grid on reopen");
  assert(!/Check before saving/.test(bodyText()), "no review left behind");
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  assert(jsonBox().value === "", "box emptied");
  assert(saves.length === 0, "nothing was saved");
});

await step("closing while a picture is being read: the late reply opens nothing", async () => {
  scriptInvoke({ data: extractReply(), error: null });
  chooseFile(imageInput(), pngFile());
  await waitFor(() => /Reading the answer key…/.test(bodyText()), "reading");
  await waitFor(() => releaseInvoke, "invoke pending");
  render({ open: false });
  await sleep(30);
  render({ open: true });
  await waitFor(() => exactButton("Upload key"), "grid");
  releaseInvoke();
  await sleep(80);
  assert(exactButton("Upload key") && !/Check before saving/.test(bodyText()), "still the grid");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- 7. Leftover options and single to multi ---");

// Q47 and Q49 are numeric questions that still carry four options (the
// question editor keeps them when a type is switched by hand); Q49 already
// holds the key's 12. Q12 is single-choice and the key gives two options.
const leftoverKey = JSON.stringify({ schema: "mocksetu-answer-key-1", answers: { ...chatGptAnswers(), 12: [1, 3] } });

await step("leftover options on numeric rows and two options on a single-choice row: chips, notes and the line under Will change", async () => {
  rowsTweak = (rows) => {
    for (const r of rows) {
      if (r.q_no === 47 || r.q_no === 49) r.options = [...OPTS4];
      if (r.q_no === 49) r.correct_answer = "12";
    }
    return rows;
  };
  await mount();
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  setTextarea(jsonBox(), leftoverKey);
  exactButton("Read JSON").click();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  const c49 = chip(49);
  assert(c49, "Q49 will change although its answer is the same: its options go");
  assert(norm(c49.textContent).startsWith("49.1212"), `Q49 chip: ${norm(c49.textContent)}`);
  assert(/its 4 options are removed; a numeric question has no options/.test(c49.textContent), `Q49 note: ${norm(c49.textContent)}`);
  assert(/its 4 options are removed; a numeric question has no options/.test(chip(47)?.textContent ?? ""), "Q47 note");
  assert(/becomes a multiple-answer question; the key gives options 1 and 3/.test(chip(12)?.textContent ?? ""), "Q12 note");
  const line = norm(document.querySelector('[data-testid="answer-key-retype-line"]')?.textContent);
  assert(line === "5 of these also change the question's type or options to match the key; their notes say how.", `retype line: ${line}`);
});

await step("Save sends them through the typed saver: same type with the options dropped, or multi with the options kept", async () => {
  const btn = buttonStarting("Save ");
  assert(btn && !btn.disabled, "a Save button");
  btn.click();
  await waitFor(() => exactButton("Upload key"), "back on the grid");
  assert(
    JSON.stringify(typedById("q49")) === JSON.stringify({ id: "q49", groupId: null, value: "12", answerType: "numeric", clearOptions: true }),
    `Q49: ${JSON.stringify(typedById("q49"))}`,
  );
  assert(
    JSON.stringify(typedById("q47")) === JSON.stringify({ id: "q47", groupId: null, value: "0.5", answerType: "numeric", clearOptions: true }),
    `Q47: ${JSON.stringify(typedById("q47"))}`,
  );
  assert(
    JSON.stringify(typedById("q12")) === JSON.stringify({ id: "q12", groupId: null, value: ["0", "2"], answerType: "multi", clearOptions: false }),
    `Q12: ${JSON.stringify(typedById("q12"))}`,
  );
  assert(!byId("q12") && !byId("q47") && !byId("q49"), "none through the chip saver");
  assert(JSON.stringify(store.find((r) => r.id === "q12").options) === JSON.stringify(OPTS4), "Q12 keeps its options");
  assert(norm(gridChip(12)?.textContent) === "12.(1, 3)", `Q12 in the grid: ${norm(gridChip(12)?.textContent)}`);
  assert(norm(gridChip(49)?.textContent) === "49.(12)", `Q49 in the grid: ${norm(gridChip(49)?.textContent)}`);
});

await step("the same key again: the rows that changed type or lost their options are already the same", async () => {
  exactButton("Upload key").click();
  await waitFor(jsonBox, "upload view");
  exactButton("Read JSON").click();
  await waitFor(() => /Check before saving/.test(bodyText()), "review");
  for (const n of [12, 47, 49]) assert(!chip(n), `Q${n} must not change again`);
  assert(!document.querySelector('[data-testid="answer-key-retype-line"]'), "no type changes left");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n--- client.ts units ---");

await step("applyAnswerKeyPlan: only set rows, in order, ≤ 4 at once, stops at the first failure", async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ status: i === 1 ? "same" : "set", question: { id: `r${i}` }, value: String(i) }));
  const seen = [];
  let live = 0;
  let peak = 0;
  const progress = [];
  const r1 = await client.applyAnswerKeyPlan(rows, async (row) => {
    seen.push(row.question.id);
    live++;
    peak = Math.max(peak, live);
    await sleep(5);
    live--;
  }, { onProgress: (d, t) => progress.push(`${d}/${t}`) });
  assert(r1.saved === 9 && r1.failed === null, JSON.stringify(r1));
  assert(seen.join(",") === "r0,r2,r3,r4,r5,r6,r7,r8,r9", `order ${seen}`);
  assert(peak === 4, `peak ${peak}`);
  assert(progress.at(-1) === "9/9", `progress ${progress}`);

  // Two at once: r2 fails while r0 is still running. No new write starts, r0
  // is awaited and counted.
  const started = [];
  const r2 = await client.applyAnswerKeyPlan(rows, async (row) => {
    started.push(row.question.id);
    await sleep(row.question.id === "r2" ? 1 : 30);
    if (row.question.id === "r2") throw new Error("denied");
  }, { concurrency: 2 });
  assert(r2.failed && r2.failed.row.question.id === "r2" && r2.failed.message === "denied", JSON.stringify(r2.failed));
  assert(r2.saved === 1 && started.join(",") === "r0,r2", `saved ${r2.saved}, started ${started}`);
  const empty = await client.applyAnswerKeyPlan([], async () => {});
  assert(empty.saved === 0 && empty.failed === null, "no rows");
});

await step("examHints: counts include excluded questions, empty sections give nulls, caps hold", async () => {
  const h = client.examHints(
    [{ id: "a", name: "  Physics   Part  " }, { id: "b", name: "Empty" }],
    [{ section_id: "a", q_no: 3 }, { section_id: "a", q_no: 1, is_excluded: true }, { section_id: "x", q_no: 9 }],
  );
  assert(JSON.stringify(h) === JSON.stringify({ sections: [
    { name: "Physics Part", count: 2, first: 1, last: 3 },
    { name: "Empty", count: 0, first: null, last: null },
  ] }), JSON.stringify(h));
  const many = client.examHints(Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, name: "x".repeat(100) })), []);
  assert(many.sections.length === 50 && many.sections[0].name.length === 80, "≤ 50 sections, names ≤ 80");
});

await step("examHints: the paper's name rides as title (tidied, ≤ 120); none, blank or not a string leaves it out", async () => {
  const secs = [{ id: "a", name: "Physics" }];
  const qs = [{ section_id: "a", q_no: 1 }];
  const withTitle = client.examHints(secs, qs, "  JEE Main 2025\n(22 Jan  Shift 1) ");
  assert(JSON.stringify(withTitle) === JSON.stringify({ title: "JEE Main 2025 (22 Jan Shift 1)", sections: [{ name: "Physics", count: 1, first: 1, last: 1 }] }), JSON.stringify(withTitle));
  for (const [label, title] of [["no title", undefined], ["null", null], ["empty", ""], ["blank", "  \n "], ["a number", 42]]) {
    const h = client.examHints(secs, qs, title);
    assert(JSON.stringify(h) === JSON.stringify({ sections: [{ name: "Physics", count: 1, first: 1, last: 1 }] }), `${label}: ${JSON.stringify(h)}`);
  }
  assert(client.examHints(secs, qs, "T".repeat(200)).title === "T".repeat(120), "cut at 120");
  const emoji = client.examHints(secs, qs, "x" + "🎓".repeat(80)).title;
  assert(emoji.length <= 120 && !/[\uD800-\uDBFF]$/.test(emoji), "never half an emoji");
});

await step("uploadErrorMessage: an empty_reply shows the server's own message when it says more than the fixed line", async () => {
  const note = "Sets A, B, C and D are shown. Upload your set only.";
  assert(client.uploadErrorMessage(new client.AnswerKeyUploadError("empty_reply", note, 502)) === note, "the note as it is");
  for (const message of ["", "   ", client.EMPTY_REPLY_MESSAGE]) {
    assert(client.uploadErrorMessage(new client.AnswerKeyUploadError("empty_reply", message, 502)) ===
      "No answer key was found in this picture. Try a clearer screenshot that shows the question numbers and the answers.", `fixed line for ${JSON.stringify(message)}`);
  }
});

await step("prepareImage: too large even as JPEG → image_too_large; empty file → unreadable_image", async () => {
  const saved = canvasStub.jpegBase64;
  canvasStub.jpegBase64 = "A".repeat(Math.ceil((5 * 1024 * 1024 * 4) / 3));
  let err = null;
  try {
    await client.prepareImage(new window.File([Buffer.from("x")], "k.bmp", { type: "image/bmp" }));
  } catch (e) {
    err = e;
  }
  canvasStub.jpegBase64 = saved;
  assert(err && err.code === "image_too_large", `code ${err?.code}`);
  let err2 = null;
  try {
    await client.prepareImage(new window.File([], "empty.png", { type: "image/png" }));
  } catch (e) {
    err2 = e;
  }
  assert(err2 && err2.code === "unreadable_image", `code ${err2?.code}`);
  let err3 = null;
  try {
    await client.prepareImage(new window.File([Buffer.from("%PDF")], "key.pdf", { type: "application/pdf" }));
  } catch (e) {
    err3 = e;
  }
  assert(err3 && err3.code === "unreadable_image", "a PDF is not a picture");
  assert(client.base64Bytes(PNG_1x1) === Buffer.from(PNG_1x1, "base64").length, "base64Bytes");
});

await step("prepareImage lets every canvas go once it is encoded (iOS caps total canvas memory)", async () => {
  canvasesUsed.length = 0;
  imageStub.width = 4400;
  imageStub.height = 3300;
  try {
    const out = await client.prepareImage(new window.File([Buffer.from("x")], "k.gif", { type: "image/gif" }));
    assert(out.width === 2200 && out.height === 1650 && out.mime === "image/jpeg", JSON.stringify({ ...out, base64: undefined }));
  } finally {
    imageStub.width = 1;
    imageStub.height = 1;
  }
  assert(canvasesUsed.length >= 1, "a canvas was used");
  for (const c of canvasesUsed) assert(c.width === 0 && c.height === 0, `canvas left at ${c.width}×${c.height}`);
});

// ─── Summary ─────────────────────────────────────────────────────────────────
console.log(`\n${"-".repeat(60)}\n  ${passed} passed, ${failed} failed`);
try {
  root?.unmount();
} catch {}
window.close();
process.exit(failed > 0 ? 1 : 0);
